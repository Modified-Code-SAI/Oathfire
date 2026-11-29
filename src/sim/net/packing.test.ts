// The message packing shared by the match server and a player's game: bytes,
// values, inputs, and the state that travels in snapshots.

import { beforeAll, describe, expect, it } from 'vitest';
import { HERO_IDS } from '../data';
import { MapCollision, initPhysics } from '../physics';
import { Sim } from '../sim';
import { BTN, type InputCmd } from '../types';
import { SKIRMISH_YARD } from './arena';
import { SERVER_DECIDES, isServerDecided } from './events';
import { OWN_ID_SPAN, nextIdOf, ownIdBase, setNextId, stepOnly } from './internals';
import { blendAngle, blendUnitPos, isTeleport } from './interp';
import { matchesSent, policyFor } from './policy';
import {
  GAP_NEVER,
  MAX_INPUTS_PER_MESSAGE,
  MSG,
  cleanName,
  openMessage,
  peekType,
  quantizeInput,
  readInputs,
  readSnapshotHeader,
  writeInputs,
  writeSnapshotHeader,
} from './protocol';
import { SnapshotDecoder, SnapshotEncoder, SnapshotTables } from './snapshot';
import { type Plain, captureCounters, cloneState, entityLists, restoreCounters, restoreState, statesEqual } from './state';
import { ValueReader, ValueWriter } from './value';
import { ByteReader, ByteWriter } from './wire';

beforeAll(async () => {
  await initPhysics();
});

const idle = (yaw = 0): InputCmd => ({ moveX: 0, moveZ: 0, yaw, pitch: 0, buttons: 0 });

describe('bytes', () => {
  it('reads back every kind of number it writes', () => {
    const w = new ByteWriter(4);
    const whole = [0, 1, 127, 128, 300, 65535, 2 ** 31, 2 ** 40 + 5];
    const signed = [0, -1, 1, -64, 64, -100000, 2 ** 40, -(2 ** 40)];
    for (const v of whole) w.varint(v);
    for (const v of signed) w.zigzag(v);
    w.u8(255);
    w.u32(0xdeadbeef);
    w.f32(1.5);
    w.f64(Math.PI);
    w.string('Oathfire ✦ fire');
    const r = new ByteReader(w.finish());
    for (const v of whole) expect(r.varint()).toBe(v);
    for (const v of signed) expect(r.zigzag()).toBe(v);
    expect(r.u8()).toBe(255);
    expect(r.u32()).toBe(0xdeadbeef);
    expect(r.f32()).toBe(1.5);
    expect(r.f64()).toBe(Math.PI);
    expect(r.string()).toBe('Oathfire ✦ fire');
    expect(r.remaining).toBe(0);
  });

  it('refuses to read past the end', () => {
    const r = new ByteReader(new Uint8Array([1, 2]));
    r.u8();
    expect(() => r.u32()).toThrow();
    expect(() => new ByteReader(new Uint8Array([0xff, 0xff])).varint()).toThrow();
  });
});

describe('values', () => {
  const roundTrip = (values: unknown[], lossy = false): unknown[] => {
    const writer = new ValueWriter();
    const reader = new ValueReader();
    const w = new ByteWriter();
    for (const v of values) writer.value(w, v, lossy);
    const r = new ByteReader(w.finish());
    const out = values.map(() => reader.value(r));
    expect(r.remaining).toBe(0);
    return out;
  };

  it('carries plain data of every shape exactly', () => {
    const values: unknown[] = [
      0, 7, 191, 192, -3, 1e9, 0.1, -0, 1.5, Number.MAX_SAFE_INTEGER, Infinity, null, undefined, true, false,
      'cast', '', [1, 'two', [3]],
      { type: 'damage', amount: 12.25, pos: { x: 1.1, y: 2.2, z: 3.3 }, tags: ['a', 'b'] },
      new Set([4, 5, 6]),
      new Map<unknown, unknown>([['q', 12], [3, { on: true }]]),
      {},
    ];
    const out = roundTrip(values);
    for (let i = 0; i < values.length; i++) expect(out[i]).toEqual(values[i]);
    expect(Object.is(out[7], -0)).toBe(true);
  });

  it('sends a repeated event far more cheaply the second time', () => {
    const writer = new ValueWriter();
    const event = { type: 'fire', unit: 3, ability: 'cinderBolt', origin: { x: 1, y: 2, z: 3 } };
    const first = new ByteWriter();
    writer.value(first, event, true);
    const second = new ByteWriter();
    writer.value(second, event, true);
    expect(second.finish().length).toBeLessThan(first.finish().length / 2);
  });

  it('rounds only when told it may', () => {
    const [exact] = roundTrip([{ x: 0.1, y: 0.2, z: 0.3 }]);
    expect(exact).toEqual({ x: 0.1, y: 0.2, z: 0.3 });
    const [rough] = roundTrip([{ x: 0.1, y: 0.2, z: 0.3 }], true) as [{ x: number }];
    expect(rough.x).toBeCloseTo(0.1, 6);
  });
});

describe('inputs', () => {
  it('rounds an input to exactly what the server reads', () => {
    const raw: InputCmd = { moveX: 0.3337, moveZ: -2, yaw: 7.5, pitch: -9, buttons: BTN.FIRE | BTN.JUMP };
    const rounded = quantizeInput(raw);
    expect(quantizeInput(rounded)).toEqual(rounded);
    expect(rounded.moveZ).toBe(-1);
    expect(Math.abs(rounded.yaw)).toBeLessThanOrEqual(Math.PI);

    const w = new ByteWriter();
    writeInputs(w, 4321, 4300.5, [rounded, quantizeInput(idle(1))]);
    const data = w.finish();
    expect(peekType(data)).toBe(MSG.INPUT);
    const msg = readInputs(openMessage(data));
    expect(msg.firstTick).toBe(4321);
    expect(msg.viewTick).toBe(4300.5);
    expect(msg.cmds).toEqual([rounded, quantizeInput(idle(1))]);
  });

  it('survives nonsense from a player', () => {
    const rounded = quantizeInput({ moveX: NaN, moveZ: Infinity, yaw: NaN, pitch: Infinity, buttons: -1 });
    expect(Number.isFinite(rounded.moveX + rounded.moveZ + rounded.yaw + rounded.pitch)).toBe(true);

    const none = new ByteWriter();
    none.u8(MSG.INPUT);
    none.varint(10);
    none.u32(0);
    none.u8(0);
    expect(() => readInputs(openMessage(none.finish()))).toThrow();

    const many = new ByteWriter();
    writeInputs(many, 1, 1, new Array<InputCmd>(MAX_INPUTS_PER_MESSAGE + 1).fill(quantizeInput(idle())));
    expect(() => readInputs(openMessage(many.finish()))).toThrow();

    const cut = new ByteWriter();
    writeInputs(cut, 1, 1, [quantizeInput(idle())]);
    expect(() => readInputs(openMessage(cut.finish().slice(0, 9)))).toThrow();
  });

  it('carries the snapshot header', () => {
    const w = new ByteWriter();
    const header = { tick: 123456, gap: GAP_NEVER, inputAge: 17, late: 3, unit: 9, ids: 300 };
    writeSnapshotHeader(w, header);
    expect(readSnapshotHeader(openMessage(w.finish()))).toEqual(header);
  });

  it('cleans a player name for showing to others', () => {
    expect(cleanName('  Austin  ')).toBe('Austin');
    expect(cleanName('<b>Zed</b>')).toBe('bZedb');
    expect(cleanName('')).toBe('Player');
    expect(cleanName(42)).toBe('Player');
    expect(cleanName('x'.repeat(80)).length).toBeLessThanOrEqual(16);
  });
});

describe('state copies', () => {
  it('copies, compares and restores plain state', () => {
    const state: Plain = {
      id: 5,
      pos: { x: 1, y: 2, z: 3 },
      effects: [{ kind: 'slow', until: 90 }],
      seen: new Set([1, 2]),
      cool: new Map([['q', 30]]),
      hero: { ult: 40, kit: { charges: [1, 2] } },
    };
    const copy = cloneState(state);
    expect(statesEqual(copy, state)).toBe(true);
    (copy.hero as Plain).ult = 41;
    (copy.effects as Plain[]).push({ kind: 'haste', until: 5 });
    (copy.seen as Set<number>).add(3);
    expect(statesEqual(copy, state)).toBe(false);
    expect((state.effects as Plain[]).length).toBe(1);

    restoreState(copy, state);
    expect(statesEqual(copy, state)).toBe(true);
    // The restored copy shares nothing with what it was restored from.
    expect(copy.pos).not.toBe(state.pos);
    expect(copy.seen).not.toBe(state.seen);
  });

  it('leaves named keys alone when restoring', () => {
    const mine: Plain = { id: 1, prevPos: { x: 9, y: 9, z: 9 }, hp: 5 };
    restoreState(mine, { id: 2, prevPos: { x: 0, y: 0, z: 0 }, hp: 80 }, new Set(['id', 'prevPos']));
    expect(mine).toEqual({ id: 1, prevPos: { x: 9, y: 9, z: 9 }, hp: 80 });
  });

  it('saves and restores a world\'s plain counters', () => {
    const sim = new Sim(new MapCollision(SKIRMISH_YARD), SKIRMISH_YARD, { practice: false });
    sim.addHero('pyromancer', 0);
    const saved = captureCounters(sim);
    expect(saved.tick).toBe(0);
    for (let i = 0; i < 5; i++) sim.step(new Map());
    expect(sim.tick).toBe(5);
    restoreCounters(sim, saved);
    expect(sim.tick).toBe(0);
  });
});

describe('what travels to whom', () => {
  it('finds the rule for a value by its path', () => {
    expect(policyFor('units', ['pos']).quant).toBe(512);
    expect(policyFor('units', ['hero', 'cooldown', 'q']).ownerOnly).toBe(true);
    expect(policyFor('units', ['hero', 'kit', 'anything', 'deep']).ownerOnly).toBe(true);
    expect(policyFor('units', ['prevPos']).skip).toBe(true);
    expect(policyFor('units', ['somethingNew'])).toEqual({});
    expect(policyFor('aListAddedLater', ['id']).skip).toBe(true);
  });

  it('judges agreement exactly, except where the server rounds', () => {
    const sent = { id: 70000, pos: { x: 1, y: 2, z: 3 }, hp: 120, owner: 1 };
    expect(matchesSent('barriers', { ...sent, pos: { x: 1.01, y: 2, z: 3 } }, sent)).toBe(true);
    expect(matchesSent('barriers', { ...sent, pos: { x: 1.5, y: 2, z: 3 } }, sent)).toBe(false);
    expect(matchesSent('barriers', { ...sent, hp: 119 }, sent)).toBe(false);
    expect(matchesSent('barriers', { ...sent, extra: 1 }, sent)).toBe(false);
    expect(matchesSent('barriers', { ...sent, prevPos: { x: 0, y: 0, z: 0 } }, sent)).toBe(true);
  });

  it('keeps outcomes for the server to announce', () => {
    for (const type of ['damage', 'heal', 'death', 'effect', 'stun']) expect(isServerDecided(type)).toBe(true);
    for (const type of ['cast', 'fire', 'jump', 'barrier', 'zone', 'summon']) expect(isServerDecided(type)).toBe(false);
    expect(isServerDecided(undefined)).toBe(false);
    expect(SERVER_DECIDES.size).toBeGreaterThan(10);
  });
});

describe('gliding between ticks', () => {
  it('glides a walk and holds still across a blink', () => {
    const out = { x: 0, y: 0, z: 0 };
    blendUnitPos({ x: 0, y: 0, z: 0 }, { x: 0.1, y: 0, z: 0 }, 0.5, out);
    expect(out.x).toBeCloseTo(0.05);
    blendUnitPos({ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, 0.5, out);
    expect(out.x).toBe(0);
    expect(isTeleport({ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 })).toBe(true);
  });

  it('turns the short way round', () => {
    expect(blendAngle(3.1, -3.1, 0.5)).toBeCloseTo(Math.PI, 1);
    expect(blendAngle(0, 1, 0.25)).toBeCloseTo(0.25);
  });
});

describe('snapshots', () => {
  const world = () => {
    const sim = new Sim(new MapCollision(SKIRMISH_YARD), SKIRMISH_YARD, { practice: false });
    const a = sim.addHero('pyromancer', 0, 0);
    const b = sim.addHero('templar', 1, 0);
    return { sim, a, b };
  };

  const send = (
    sim: Sim,
    tables: SnapshotTables,
    known: Set<string>,
    encoder: SnapshotEncoder,
    decoder: SnapshotDecoder,
    own: number,
  ): number => {
    const w = new ByteWriter();
    tables.beginTick();
    encoder.writeLists(w, tables, entityLists(sim, known), own);
    const data = w.finish();
    const r = new ByteReader(data);
    decoder.readLists(r);
    expect(r.remaining).toBe(0);
    return data.length;
  };

  it('sends a player their own hero exactly and everyone else closely', () => {
    const { sim, a, b } = world();
    const tables = new SnapshotTables();
    const known = new Set<string>();
    const encoder = new SnapshotEncoder();
    const decoder = new SnapshotDecoder();
    const inputs = new Map<number, InputCmd>([
      [a.id, { moveX: 1, moveZ: 0.5, yaw: 0.3, pitch: 0.1, buttons: BTN.FIRE }],
      [b.id, { moveX: -1, moveZ: 1, yaw: 2, pitch: 0, buttons: BTN.FIRE | BTN.JUMP }],
    ]);
    for (let i = 0; i < 90; i++) {
      sim.step(inputs);
      send(sim, tables, known, encoder, decoder, a.id);
    }
    const mine = decoder.items('units').get(a.id)!;
    expect(statesEqual(mine, a, 0, new Set(['prevPos']))).toBe(true);

    const theirs = decoder.items('units').get(b.id) as unknown as typeof b;
    expect(Math.abs(theirs.pos.x - b.pos.x)).toBeLessThan(0.002);
    expect(Math.abs(theirs.pos.z - b.pos.z)).toBeLessThan(0.002);
    expect(theirs.hp).toBe(b.hp);
    expect((theirs.hero as unknown as Plain).cooldown).toBeUndefined();
    expect((theirs.hero as unknown as Plain).heroId).toBe('templar');

    expect(decoder.items('projectiles').size).toBe(sim.projectiles.length);
    expect(sim.projectiles.length).toBeGreaterThan(0);
  });

  it('costs almost nothing when nothing changes, and removes what has gone', () => {
    const { sim, a } = world();
    const tables = new SnapshotTables();
    const known = new Set<string>();
    const encoder = new SnapshotEncoder();
    const decoder = new SnapshotDecoder();
    const still = new Map<number, InputCmd>();
    for (let i = 0; i < 60; i++) sim.step(still);
    const first = send(sim, tables, known, encoder, decoder, a.id);
    // Nothing is stepped in between, so nothing has changed.
    const again = send(sim, tables, known, encoder, decoder, a.id);
    expect(again).toBeLessThan(first / 10);

    for (let i = 0; i < 20; i++) {
      sim.step(new Map([[a.id, { moveX: 0, moveZ: 0, yaw: 0, pitch: 0.2, buttons: BTN.FIRE }]]));
      send(sim, tables, known, encoder, decoder, a.id);
    }
    expect(decoder.items('projectiles').size).toBeGreaterThan(0);
    for (let i = 0; i < 600 && sim.projectiles.length > 0; i++) {
      sim.step(still);
      send(sim, tables, known, encoder, decoder, a.id);
    }
    expect(sim.projectiles.length).toBe(0);
    expect(decoder.items('projectiles').size).toBe(0);
  });

  it('sends events with who caused them', () => {
    const encoder = new SnapshotEncoder();
    const decoder = new SnapshotDecoder();
    const w = new ByteWriter();
    const events = [
      { cause: 3, back: 0, ev: { type: 'cast', unit: 3, ability: 'frostRing', pos: { x: 1, y: 0, z: 2 } } },
      { cause: 0, back: 2, ev: { type: 'zoneEnd', zone: 70001, kind: 'vigil' } },
    ];
    encoder.writeEvents(w, events);
    expect(decoder.readEvents(new ByteReader(w.finish()))).toEqual(events);
  });
});

describe('the rules\' private workings this code leans on', () => {
  it('reads and sets the id counter, and gives each hero its own range', () => {
    const sim = new Sim(new MapCollision(SKIRMISH_YARD), SKIRMISH_YARD, { practice: false });
    const first = sim.addHero('pyromancer', 0);
    expect(nextIdOf(sim)).toBe(first.id + 1);
    setNextId(sim, ownIdBase(first.id));
    const second = sim.addHero('templar', 1);
    expect(second.id).toBe(first.id * OWN_ID_SPAN);
    expect(Math.floor(second.id / OWN_ID_SPAN)).toBe(first.id);
  });

  it('can step one hero and hold every other unit still', () => {
    const sim = new Sim(new MapCollision(SKIRMISH_YARD), SKIRMISH_YARD, { practice: false });
    const mine = sim.addHero('rogue', 0);
    const other = sim.addHero('warrior', 1);
    stepOnly(sim, (u) => u === mine);
    const before = cloneState(other) as unknown as Plain;
    // Both are told to run, jump and use an ability. Only the first one does.
    const run: InputCmd = { moveX: 0, moveZ: 1, yaw: 0, pitch: 0, buttons: BTN.JUMP | BTN.Q };
    const startZ = mine.pos.z;
    for (let i = 0; i < 60; i++) sim.step(new Map([[mine.id, run], [other.id, run]]));
    expect(Math.abs(mine.pos.z - startZ)).toBeGreaterThan(2);
    expect(mine.hero!.cooldown.q).toBeGreaterThan(0);
    expect(statesEqual(other, before)).toBe(true);
  });

  it('knows every hero in the roster', () => {
    const sim = new Sim(new MapCollision(SKIRMISH_YARD), SKIRMISH_YARD, { practice: false });
    for (const hero of HERO_IDS) expect(sim.addHero(hero, 0).hero!.heroId).toBe(hero);
  });
});
