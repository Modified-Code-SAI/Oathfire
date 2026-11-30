// Checks the sound director against real play: whole matches fought by bots, with a stand-in
// for the sound engine that writes down everything it is asked to play. Nobody can listen in a
// test, so these check the decisions: that every kind of thing that happens gets a sound, that
// the ground underfoot is read correctly, and that every recording the book names is on disk.

import { existsSync, readdirSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_RATE } from '../../sim/data';
import { YARD } from '../../sim/maps/yard';
import { initPhysics } from '../../sim/physics';
import { BTN, type InputCmd, NO_INPUT, type SimEvent, type Unit } from '../../sim/types';
import { type Cmd, Match } from '../../../tests/helpers';
import { Session } from '../match/session';
import type { GameAudio, Tread } from './audio';
import { SETS, type SetName } from './bank';
import { SoundDirector } from './director';
import { groundAt, groundUnder } from './ground';
import { RECIPES, isSound } from './recipes';

beforeAll(async () => {
  await initPhysics();
});

interface Call {
  name: string;
  args: unknown[];
}

/** A sound engine that plays nothing and remembers what it was asked for. */
const listener = (): { audio: GameAudio; calls: Call[] } => {
  const calls: Call[] = [];
  const audio = new Proxy({}, {
    get: (_, name: string) => (...args: unknown[]) => {
      calls.push({ name, args });
      return true;
    },
  }) as unknown as GameAudio;
  return { audio, calls };
};

/** Plays a match for a while, handing everything to the director the way the game does. */
const play = (session: Session, director: SoundDirector, seconds: number, cmd: (tick: number) => InputCmd = () => NO_INPUT, each?: (ev: SimEvent, said: number) => void, calls?: Call[]): void => {
  const ctx = { sim: session.sim, me: session.me.unit };
  for (let i = 0; i < TICK_RATE * seconds && !session.over; i++) {
    const events = session.step(cmd(i));
    director.tick(ctx);
    for (const ev of events) {
      const before = calls?.length ?? 0;
      director.handle(ev, ctx);
      each?.(ev, (calls?.length ?? 0) - before);
    }
    director.frame(ctx, 1 / TICK_RATE, true);
  }
};

/** Plays a fight staged on the test bench, tick by tick, heard through `me`'s ears. */
const stage = (m: Match, me: Unit, director: SoundDirector, seconds: number, extra: readonly (readonly [Unit, Cmd])[] = []): void => {
  const ctx = { sim: m.sim, me };
  for (let i = 0; i < TICK_RATE * seconds; i++) {
    const from = m.events.length;
    m.ticks(1, extra);
    director.tick(ctx);
    for (const ev of m.events.slice(from)) director.handle(ev, ctx);
    director.frame(ctx, 1 / TICK_RATE, true);
  }
};

describe('the recordings', () => {
  it('are all on disk, and nothing on disk is unused', () => {
    const root = 'public/assets/audio';
    for (const [set, count] of Object.entries(SETS)) {
      for (let i = 1; i <= count; i++) expect(existsSync(`${root}/${set}/${i}.mp3`), `${set}/${i}.mp3`).toBe(true);
      expect(readdirSync(`${root}/${set}`).length, set).toBe(count);
    }
    expect(readdirSync(root).sort()).toEqual(Object.keys(SETS).sort());
  });

  it('are each used by at least one sound', () => {
    const used = new Set<SetName>();
    for (const recipe of Object.values(RECIPES)) for (const l of recipe.layers) if (l.kind === 'sample') used.add(l.set);
    expect(Object.keys(SETS).filter((set) => !used.has(set as SetName))).toEqual([]);
  });
});

describe('the ground', () => {
  it('is read from the yard: paving, bare earth beside it, grass, the dais, the deck and its ramp, and hay', () => {
    expect(groundUnder(YARD, 0, 0, 19)).toBe('stone');
    expect(groundUnder(YARD, -4, 0, 19)).toBe('earth');
    expect(groundUnder(YARD, -18, 0, 16)).toBe('grass');
    expect(groundUnder(YARD, 0, 1.2, -4)).toBe('stone');
    expect(groundUnder(YARD, 17, 3.2, -24)).toBe('wood');
    expect(groundUnder(YARD, 17, 1.6, -12.75)).toBe('wood');
    expect(groundUnder(YARD, -2.4, 0.8, 12.6)).toBe('hay');
    // Under the deck is grass, not the timber overhead.
    expect(groundUnder(YARD, 17, 0, -26)).toBe('grass');
  });

  it('knows what a shot struck, and that a shot in the open air struck nothing', () => {
    expect(groundAt(YARD, -7, 0.6, 9.45)).toBe('wood');
    expect(groundAt(YARD, 8, 0.5, 11.4)).toBe('stone');
    expect(groundAt(YARD, -18, 0.02, 16)).toBe('grass');
    expect(groundAt(YARD, 0, 23, -31.9)).toBe(null);
    expect(groundAt(YARD, -18, 3, 16)).toBe(null);
  });
});

describe('footsteps', () => {
  it('change as the player walks off the paving, over bare earth and onto grass', () => {
    const session = new Session({ mode: 'practice', hero: 'pyromancer', body: 'female' }, 1);
    const { audio, calls } = listener();
    // Face west and walk: the spawn is on a paved pad, with the lawn beyond it.
    play(session, new SoundDirector(audio), 4, () => ({ ...NO_INPUT, yaw: Math.PI / 2, moveZ: 1 }));
    const grounds = calls.filter((c) => c.name === 'step').map((c) => (c.args[0] as Tread).ground);
    expect(grounds.length).toBeGreaterThan(6);
    // The strip of bare earth is about one stride wide, so a runner may or may not put a foot in it.
    const squeezed = grounds.filter((g) => g !== 'earth').filter((g, i, all) => g !== all[i - 1]);
    expect(squeezed).toEqual(['stone', 'grass']);
    expect(grounds.indexOf('earth')).not.toBe(0);
    // The player's own steps have no place; they wear the pyromancer's robes.
    const first = calls.find((c) => c.name === 'step')!.args[0] as Tread;
    expect(first.at).toBeNull();
    expect(first.gear).toBe('cloth');
  });

  it('are heard from every other hero, from where they are, in what they wear', () => {
    const session = new Session({ mode: 'skirmish', hero: 'pyromancer', body: 'female' }, 5);
    const { audio, calls } = listener();
    play(session, new SoundDirector(audio), 20);
    const others = calls.filter((c) => c.name === 'step').map((c) => c.args[0] as Tread).filter((t) => t.at);
    expect(others.length).toBeGreaterThan(100);
    expect(new Set(others.map((t) => t.gear)).size).toBeGreaterThanOrEqual(3);
    // Friends are softer than foes.
    expect(new Set(others.map((t) => t.gain)).has(0.4)).toBe(true);
    expect(new Set(others.map((t) => t.gain)).has(0.8)).toBe(true);
  });
});

describe('a match', () => {
  it('gives a sound to everything worth hearing, for every hero', () => {
    const quiet = new Map<string, number>();
    const heard = new Set<string>();
    const seen = new Set<string>();
    // Things that are told by another event in the same moment, or need no sound of their own.
    const silent = new Set(['effect', 'effectEnd', 'mend', 'stance', 'zoneEnd', 'ultReady', 'chargeStart', 'ultTargetStart', 'ultTargetCancel', 'noTarget']);
    const heroes = ['warrior', 'templar', 'pyromancer', 'necromancer', 'rogue', 'druid', 'cleric', 'shaman'] as const;
    // The shaman's small totems, each told by his planting it.
    const plantedSmall = new Set(['wellspringTotem', 'graniteTotem', 'springTotem', 'mireTotem', 'shudderstoneTotem']);
    // Every hero has three forms for every button, so each is given two matches to show them all.
    const matches = [...heroes, ...heroes] as const;
    matches.forEach((hero, i) => {
      const session = new Session({ mode: 'skirmish', hero, body: 'male' }, 100 + i);
      const { audio, calls } = listener();
      const riding = new Set<number>();
      play(session, new SoundDirector(audio), 75, undefined, (ev, said) => {
        const key = 'ability' in ev ? `${ev.type}.${ev.ability}` : 'kind' in ev ? `${ev.type}.${ev.kind}` : ev.type;
        seen.add(key);
        if (ev.type === 'strikeCall' && ev.kind === 'starfallRide') riding.add(ev.unit);
        if (said > 0 || silent.has(ev.type)) return;
        // A Starfall Ride's landing is told by its blast in the same moment, not by a blink.
        if (ev.type === 'teleport' && riding.delete(ev.unit)) return;
        // A shot that ran out in the open air strikes nothing. A totem being planted is told by its cast.
        if (ev.type === 'impact' && ev.hitUnit === null && groundAt(session.sim.map, ev.pos.x, ev.pos.y, ev.pos.z) === null) return;
        if (ev.type === 'summon' && plantedSmall.has(ev.kind)) return;
        if (ev.type === 'channelEnd' || ev.type === 'barrierHit' || ev.type === 'barrierEnd' || ev.type === 'summonEnd') return;
        // A summoned thing's end is told when it leaves, and the grasp's own sound tells of the life it steals.
        if (ev.type === 'death' && !session.sim.unit(ev.unit)?.hero) return;
        if (ev.type === 'heal' && ev.ability === 'witheringGrasp') return;
        // Mending, wards and shrugged-off hits are told only when they are the player's own business.
        const mine = (id: number): boolean => id === session.me.unit.id || session.sim.unit(id)?.summon?.owner === session.me.unit.id;
        if ((ev.type === 'heal' || ev.type === 'shield' || ev.type === 'immune') && ev.target !== session.me.unit.id && !mine(ev.source)) return;
        quiet.set(key, (quiet.get(key) ?? 0) + 1);
      }, calls);
      for (const c of calls) heard.add(c.name === 'play' ? String(c.args[0]) : c.name);
    }, 0);
    expect([...quiet.entries()]).toEqual([]);
    // Every name asked for is in the book.
    for (const name of heard) if (name.includes('.')) expect(isSound(name), name).toBe(true);
    // What bots seldom show in so short a match is staged on the bench instead: the two weapons they
    // carry least, because they fight clumsily up close, a shield of each kind beaten down, and a long stand.
    const bench = listener();
    const ears = new SoundDirector(bench.audio);
    const blades = new Match();
    const rogue = blades.add('rogue', 0, 0, 2.4, undefined, { primary: 1 });
    const templar = blades.add('templar', 0, 6, 2.4, undefined, { primary: 2 });
    blades.add('warrior', 1, 0, 0);
    blades.add('warrior', 1, 6, 0);
    blades.ready();
    stage(blades, rogue, ears, 1.5, [[rogue, { buttons: BTN.FIRE }], [templar, { buttons: BTN.FIRE }]]);
    for (const alt of [0, 1]) {
      const m = new Match();
      const warrior = m.add('warrior', 0, 0, 10, undefined, { alt });
      const line = [-4, -2, 0, 2, 4].map((x) => m.add('pyromancer', 1, x, 0));
      m.ready();
      m.face(warrior, 0);
      for (const foe of line) m.look(foe, warrior);
      m.hold(warrior, { buttons: BTN.ALT });
      stage(m, warrior, ears, 6, line.map((foe) => [foe, { buttons: BTN.FIRE }] as const));
    }
    // A bot seldom stands rooted for long enough to be heard at it.
    const grove = new Match();
    const druid = grove.add('druid', 0, 0, 0, undefined, { alt: 2 });
    grove.add('warrior', 1, 0, -20);
    grove.ready();
    grove.hold(druid, { buttons: BTN.ALT });
    stage(grove, druid, ears, 2.5);
    const staged = new Set(bench.calls.map((c) => (c.name === 'play' ? String(c.args[0]) : c.name)));
    for (const name of ['melee.knifework', 'melee.tollingMace', 'barrierBreak.towerShield', 'barrierBreak.plantedShield', 'pulse.rootfast']) expect(staged.has(name), name).toBe(true);
    for (const name of staged) heard.add(name);
    // Between the matches and the bench the kits really were exercised: the whole book was asked for.
    const never = Object.keys(RECIPES).filter((name) => !heard.has(name) && /^(fire|impact|flesh|cast|burst|melee|arc|zone|barrier|strike|summon|channel|pulse)/.test(name));
    expect(never).toEqual([]);
    expect(seen.size).toBeGreaterThan(60);
  }, 120_000);
});
