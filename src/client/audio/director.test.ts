// Checks the sound director against real play: whole matches fought by bots, with a stand-in
// for the sound engine that writes down everything it is asked to play. Nobody can listen in a
// test, so these check the decisions: that every kind of thing that happens gets a sound, that
// the ground underfoot is read correctly, and that every recording the book names is on disk.

import { existsSync, readdirSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY, PYROMANCER, TEMPLAR, TICK_RATE } from '../../sim/data';
import { YARD } from '../../sim/maps/yard';
import { initPhysics } from '../../sim/physics';
import { BTN, type InputCmd, NO_INPUT, type Projectile, type SimEvent, type Unit } from '../../sim/types';
import type { V3 } from '../../sim/vec';
import { type Cmd, Match } from '../../../tests/helpers';
import { Session } from '../match/session';
import type { GameAudio, Tread } from './audio';
import { SETS, type SetName } from './bank';
import { FLYBY, type SoundContext, SoundDirector } from './director';
import type { Spot } from './ambience';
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

/** As `stage`, with the player clicking left mouse every `every` seconds: the Sunhammer comes down once a click. */
const clicking = (m: Match, me: Unit, director: SoundDirector, seconds: number, every = 0.3): void => {
  const ctx = { sim: m.sim, me };
  const gap = Math.round(every * TICK_RATE);
  for (let i = 0; i < TICK_RATE * seconds; i++) {
    const from = m.events.length;
    m.ticks(1, i % gap === 0 ? [[me, { buttons: BTN.FIRE }]] : []);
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
        // Cooling off an oath, non-player bounties/boons, and ending a shrine surge need no sound of their own.
        if (ev.type === 'oathLit' && !ev.lit) return;
        if (ev.type === 'oathBounty' && ev.killer !== session.me.unit.id) return;
        if (ev.type === 'shrineSurge' && !ev.active) return;
        if (ev.type === 'boonPick' && ev.unit !== session.me.unit.id) return;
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
    // Nor do bots always beat a light wall down before it fades: whether they do turns on where they walk.
    const yard = new Match();
    const keeper = yard.add('templar', 0, 0, 10);
    const shooters = [-4, -2, 0, 2, 4].map((x) => yard.add('pyromancer', 1, x, 0));
    yard.ready();
    yard.face(keeper, 0);
    for (const foe of shooters) yard.look(foe, keeper);
    yard.hold(keeper, { buttons: BTN.ALT });
    stage(yard, keeper, ears, 6, shooters.map((foe) => [foe, { buttons: BTN.FIRE }] as const));
    // A bot seldom stands rooted for long enough to be heard at it.
    const grove = new Match();
    const druid = grove.add('druid', 0, 0, 0, undefined, { alt: 2 });
    grove.add('warrior', 1, 0, -20);
    grove.ready();
    grove.hold(druid, { buttons: BTN.ALT });
    stage(grove, druid, ears, 2.5);
    // A bot only calls the hammer down with someone under its crosshair, so its misses are rare.
    const forge = new Match();
    const smith = forge.add('templar', 0, 0, 0);
    forge.add('warrior', 1, 0, -30);
    forge.ready();
    forge.look(smith, { x: 6, y: 0, z: -6 });
    stage(forge, smith, ears, 0.8, [[smith, { buttons: BTN.FIRE }]]);
    // Moonless Hour requires a full team-stealth ultimate window that tactical-paced bots may not always pop in 60s.
    const dusk = new Match();
    const shade = dusk.add('rogue', 0, 0, 0, undefined, { ult: 2 });
    dusk.add('warrior', 0, 2, 0);
    dusk.ready();
    dusk.charge(shade);
    stage(dusk, shade, ears, 0.3, [[shade, { buttons: BTN.ULT }]]);
    const staged = new Set(bench.calls.map((c) => (c.name === 'play' ? String(c.args[0]) : c.name)));
    for (const name of ['melee.knifework', 'melee.tollingMace', 'barrierBreak.towerShield', 'barrierBreak.plantedShield', 'barrierBreak.lightwall', 'pulse.rootfast', 'strikeMiss.sunhammer', 'cast.moonlessHour', 'burst.moonlessHour']) expect(staged.has(name), name).toBe(true);
    for (const name of staged) heard.add(name);
    // Between the matches and the bench the kits really were exercised: the whole book was asked for.
    const never = Object.keys(RECIPES).filter((name) => !heard.has(name) && /^(fire|impact|flesh|cast|burst|melee|arc|zone|barrier|strike|summon|channel|pulse)/.test(name));
    expect(never).toEqual([]);
    expect(seen.size).toBeGreaterThan(60);
  }, 120_000);
});

/** Every time a named sound was asked for. */
const plays = (calls: Call[], name: string): Call[] => calls.filter((c) => c.name === 'play' && c.args[0] === name);
const pitchOf = (c: Call): number | undefined => (c.args[2] as { pitch?: number } | undefined)?.pitch;
const flat = (from: V3, to: V3): number => Math.hypot(to.x - from.x, to.z - from.z);

describe('the Sunhammer', () => {
  /** A templar with one enemy thirty metres off, under her crosshair. */
  const duel = (): { m: Match; templar: Unit; foe: Unit } => {
    const m = new Match();
    const templar = m.add('templar', 0, 0, 12);
    const foe = m.add('warrior', 1, 0, -18);
    m.ready();
    m.look(templar, foe);
    return { m, templar, foe };
  };

  it('lands a second, deeper blow and the ring of the anvil close by for the player who called it, the blow lower and the ring higher with each hit in a run, however far off it fell', () => {
    const { m, templar } = duel();
    const { audio, calls } = listener();
    clicking(m, templar, new SoundDirector(audio), 1.6);
    // Each one is heard coming down for as long as it falls.
    const falls = calls.filter((c) => c.name === 'hammerFall');
    expect(falls.length).toBeGreaterThanOrEqual(3);
    expect(falls[0]!.args[1]).toBeCloseTo(TEMPLAR.sunhammer.fallTime);
    // It was sent at someone, so it is called and falls with its whistle.
    for (const c of falls) expect(c.args[3]).toBe(true);
    expect(plays(calls, 'strikeCall.sunhammerAimed').length).toBe(falls.length);
    expect(plays(calls, 'strikeCall.sunhammer')).toEqual([]);
    // The blow is thirty metres off and is heard as if eight.
    const lands = plays(calls, 'strikeLand.sunhammer');
    expect(lands.length).toBeGreaterThanOrEqual(3);
    for (const c of [...lands, ...falls]) expect(flat(templar.pos, c.args[c.name === 'play' ? 1 : 0] as V3)).toBeLessThan(8.1);
    // The reward has no place at all: it is the player's own, and each one in a run lands lower.
    const rings = plays(calls, 'confirm.sunhammer');
    expect(rings.length).toBe(lands.length);
    expect(rings[0]!.args[1]).toBeNull();
    expect(rings.slice(0, 3).map(pitchOf)).toEqual([1, 0.94, 0.89]);
    // The ring of the anvil goes the other way, a note higher each time.
    const chimes = plays(calls, 'confirm.sunhammerRing');
    expect(chimes.length).toBe(lands.length);
    expect(chimes[0]!.args[1]).toBeNull();
    expect(chimes.slice(0, 3).map(pitchOf)).toEqual([1, 9 / 8, 5 / 4]);
    // The ring is the hammer's own, so the general "that landed" keeps only half of its bright tick, and there is no clatter of armour.
    const told = calls.filter((c) => c.name === 'confirm');
    expect(told.length).toBe(lands.length);
    for (const c of told) expect(c.args[3]).toBe(0.5);
    expect(plays(calls, 'struck.sunhammer').length).toBe(lands.length);
    expect(plays(calls, 'struck.plate')).toEqual([]);
    expect(plays(calls, 'strikeMiss.sunhammer')).toEqual([]);
  });

  it('only cracks the ground when it finds no one, and a miss ends the run', () => {
    const { m, templar, foe } = duel();
    const { audio, calls } = listener();
    const ears = new SoundDirector(audio);
    clicking(m, templar, ears, 0.9);
    expect(plays(calls, 'confirm.sunhammer').length).toBeGreaterThanOrEqual(2);
    // She looks away at bare ground and keeps swinging.
    calls.length = 0;
    m.look(templar, { x: 7, y: 0, z: 6 });
    clicking(m, templar, ears, 1);
    expect(plays(calls, 'strikeMiss.sunhammer').length).toBeGreaterThanOrEqual(1);
    expect(calls.some((c) => c.name === 'play' && String(c.args[0]).startsWith('ground.'))).toBe(true);
    // One sent at no one has nothing bright in it from the start: a plain call and no whistle as it falls.
    expect(plays(calls, 'strikeCall.sunhammer').length).toBeGreaterThanOrEqual(1);
    expect(calls.filter((c) => c.name === 'hammerFall').some((c) => c.args[3] === false)).toBe(true);
    // The last of the hits may still land in the first moment of looking away.
    const stray = plays(calls, 'confirm.sunhammer').length;
    expect(stray).toBeLessThanOrEqual(1);
    // Back on target, the run starts again from its first blow.
    calls.length = 0;
    m.look(templar, foe);
    clicking(m, templar, ears, 0.7);
    expect(plays(calls, 'confirm.sunhammer').map(pitchOf)[0]).toBe(1);
  });

  it('is heard from where it truly falls by everyone else, and in full by the one it falls on', () => {
    const { m, templar, foe } = duel();
    const watcher = m.add('rogue', 1, 20, -18);
    const { audio, calls } = listener();
    stage(m, watcher, new SoundDirector(audio), 0.8, [[templar, { buttons: BTN.FIRE }]]);
    const seen = plays(calls, 'strikeLand.sunhammer');
    expect(seen.length).toBeGreaterThanOrEqual(1);
    expect(flat(foe.pos, seen[0]!.args[1] as V3)).toBeLessThan(0.5);
    // An enemy's hammer is softer than the player's own, and the reward is not theirs to hear.
    expect((seen[0]!.args[2] as { gain: number }).gain).toBe(0.6);
    expect(plays(calls, 'confirm.sunhammer')).toEqual([]);

    const again = duel();
    const struck = listener();
    stage(again.m, again.foe, new SoundDirector(struck.audio), 0.8, [[again.templar, { buttons: BTN.FIRE }]]);
    const felt = plays(struck.calls, 'strikeLand.sunhammer');
    expect(felt.length).toBeGreaterThanOrEqual(1);
    expect(felt[0]!.args[1]).toBeNull();
    expect((felt[0]!.args[2] as { gain: number }).gain).toBe(1);
  });
});

describe('Radiant Rebuff', () => {
  /** A templar with one enemy four metres in front of her. */
  const close = (): { m: Match; templar: Unit; foe: Unit } => {
    const m = new Match();
    const templar = m.add('templar', 0, 0, 12);
    const foe = m.add('warrior', 1, 0, 8);
    m.ready();
    m.look(templar, foe);
    return { m, templar, foe };
  };

  it('clears a space for itself when it is the player\'s own, and each enemy it throws is a blow of its own', () => {
    const { m, templar, foe } = close();
    const { audio, calls } = listener();
    stage(m, templar, new SoundDirector(audio), 0.2, [[templar, { buttons: BTN.F }]]);
    const casts = plays(calls, 'cast.radiantRebuff');
    expect(casts.length).toBe(1);
    expect(casts[0]!.args[1]).toBeNull();
    expect(casts[0]!.args[2]).toEqual({ great: true, hush: 0.4 });
    const thrown = plays(calls, 'struck.radiantRebuff');
    expect(thrown.length).toBe(1);
    // Heard from where the enemy stood when the fire reached them, not from where they were thrown to.
    expect(flat({ x: 0, y: 0, z: 8 }, thrown[0]!.args[1] as V3)).toBeLessThan(1);
    expect(flat({ x: 0, y: 0, z: 8 }, foe.pos)).toBeGreaterThan(1);
    // The general "that landed" keeps its punch and leaves off its bright tick.
    const told = calls.filter((c) => c.name === 'confirm');
    expect(told.length).toBe(1);
    expect(told[0]!.args[3]).toBe(0);
  });

  it('is an ordinary sound, from where she stands, for everyone else', () => {
    const { m, templar, foe } = close();
    const { audio, calls } = listener();
    stage(m, foe, new SoundDirector(audio), 0.2, [[templar, { buttons: BTN.F }]]);
    const casts = plays(calls, 'cast.radiantRebuff');
    expect(casts.length).toBe(1);
    expect(flat(templar.pos, casts[0]!.args[1] as V3)).toBeLessThan(0.5);
    expect(casts[0]!.args[2]).toEqual({ gain: 0.6 });
  });
});

describe('the Aegis', () => {
  it('lets the templar hear each blow her dome turns aside from a friend, from where it was struck', () => {
    const m = new Match();
    const templar = m.add('templar', 0, 0, 12);
    const friend = m.add('cleric', 0, 2, 12);
    const foe = m.add('pyromancer', 1, 2, 2);
    m.ready();
    m.look(foe, friend);
    templar.hero!.ult = 100;
    const { audio, calls } = listener();
    const ears = new SoundDirector(audio);
    stage(m, templar, ears, 0.1, [[templar, { buttons: BTN.ULT }]]);
    stage(m, templar, ears, 1.2, [[foe, { buttons: BTN.FIRE }]]);
    const turned = m.events.filter((ev) => ev.type === 'immune' && ev.target === friend.id);
    expect(turned.length).toBeGreaterThan(0);
    const heard = plays(calls, 'immune');
    expect(heard.length).toBeGreaterThan(0);
    expect(flat(friend.pos, heard[0]!.args[1] as V3)).toBeLessThan(1.5);
    // A bystander on the same side hears none of it.
    const other = listener();
    const m2 = new Match();
    const t2 = m2.add('templar', 0, 0, 12);
    const f2 = m2.add('cleric', 0, 2, 12);
    const by = m2.add('warrior', 0, -8, 20);
    const p2 = m2.add('pyromancer', 1, 2, 2);
    m2.ready();
    m2.look(p2, f2);
    t2.hero!.ult = 100;
    const ears2 = new SoundDirector(other.audio);
    stage(m2, by, ears2, 0.1, [[t2, { buttons: BTN.ULT }]]);
    stage(m2, by, ears2, 1.2, [[p2, { buttons: BTN.FIRE }]]);
    expect(m2.events.some((ev) => ev.type === 'immune' && ev.target === f2.id)).toBe(true);
    expect(plays(other.calls, 'immune')).toHaveLength(0);
  });
});

describe('the Skyfork', () => {
  it('cracks once for each jump of the chain, each a beat after the last and a step higher', () => {
    const m = new Match();
    const shaman = m.add('shaman', 0, 0, 20);
    const mid = m.add('warrior', 1, 0, 6);
    m.add('warrior', 1, -1.7, 6.6);
    m.add('warrior', 1, 1.7, 6.6);
    m.ready();
    m.look(shaman, mid);
    const { audio, calls } = listener();
    stage(m, shaman, new SoundDirector(audio), 0.6, [[shaman, { buttons: BTN.FIRE }]]);
    const cracks = plays(calls, 'arc.skyfork').map((c) => c.args[2] as { rate: number; delay: number });
    expect(cracks.length).toBe(2);
    expect(cracks[1]!.delay).toBeGreaterThan(cracks[0]!.delay);
    expect(cracks[1]!.rate).toBeGreaterThan(cracks[0]!.rate);
  });
});

describe('the Cinder Bolt', () => {
  it('lands with a burst of flame of its own for the player who loosed it, and no bright tick', () => {
    const m = new Match();
    const pyro = m.add('pyromancer', 0, 0, 12);
    const foe = m.add('warrior', 1, 0, 2);
    m.ready();
    m.look(pyro, foe);
    const { audio, calls } = listener();
    stage(m, pyro, new SoundDirector(audio), 1.2, [[pyro, { buttons: BTN.FIRE }]]);
    expect(calls.filter((c) => c.name === 'bolt').length).toBeGreaterThanOrEqual(2);
    const bursts = calls.filter((c) => c.name === 'boltImpact');
    expect(bursts.length).toBeGreaterThanOrEqual(2);
    const landed = plays(calls, 'confirm.cinderBolt');
    expect(landed.length).toBe(bursts.length);
    expect(landed[0]!.args[1]).toBeNull();
    const told = calls.filter((c) => c.name === 'confirm');
    expect(told.length).toBe(bursts.length);
    for (const c of told) expect(c.args[3]).toBe(0);
    expect(plays(calls, 'struck.cinderBolt').length).toBe(bursts.length);
    expect(plays(calls, 'struck.plate')).toEqual([]);
  });

  it('keeps the bright tick for every other kind of hit', () => {
    const m = new Match();
    const rogue = m.add('rogue', 0, 0, 12);
    const foe = m.add('warrior', 1, 0, 2);
    m.ready();
    m.look(rogue, foe);
    const { audio, calls } = listener();
    stage(m, rogue, new SoundDirector(audio), 1.2, [[rogue, { buttons: BTN.FIRE }]]);
    const told = calls.filter((c) => c.name === 'confirm');
    expect(told.length).toBeGreaterThanOrEqual(1);
    for (const c of told) expect(c.args[3]).toBe(1);
  });
});

describe('the meteor', () => {
  /** A pyromancer with her ultimate ready and three enemies in a knot twenty-five metres off. */
  const siege = (): { m: Match; pyro: Unit; foes: Unit[] } => {
    const m = new Match();
    const pyro = m.add('pyromancer', 0, 0, 14);
    const foes = [-2, 0, 2].map((x) => m.add('warrior', 1, x, -11));
    m.ready();
    m.charge(pyro);
    m.look(pyro, { x: 0, y: 0, z: -11 });
    return { m, pyro, foes };
  };
  const call = (m: Match, pyro: Unit, me: Unit, ears: SoundDirector): void => {
    stage(m, me, ears, 1 / TICK_RATE, [[pyro, { buttons: BTN.ULT }]]);
    stage(m, me, ears, 0.2);
    stage(m, me, ears, 1 / TICK_RATE, [[pyro, { buttons: BTN.FIRE }]]);
    stage(m, me, ears, 1.5);
  };

  it('lands close for the player who called it, and counts off everyone it caught', () => {
    const { m, pyro } = siege();
    const { audio, calls } = listener();
    call(m, pyro, pyro, new SoundDirector(audio));
    const fall = calls.find((c) => c.name === 'meteorCall')!;
    const blast = calls.find((c) => c.name === 'meteorImpact')!;
    expect(fall.args[1]).toBeCloseTo(PYROMANCER.cinderfall.delay);
    // Twenty-five metres off, heard as if nine.
    for (const c of [fall, blast]) expect(flat(pyro.pos, c.args[0] as V3)).toBeLessThan(9.1);
    expect(plays(calls, 'confirm.cinderfall').length).toBe(1);
    const ticks = plays(calls, 'confirm.seared');
    expect(ticks.map(pitchOf)).toEqual([1, 9 / 8, 5 / 4]);
    const waits = ticks.map((c) => (c.args[2] as { delay: number }).delay);
    expect(waits[0]).toBeLessThan(waits[1]!);
    expect(waits[1]).toBeLessThan(waits[2]!);
  });

  it('lands where it truly fell for everyone else, with no count', () => {
    const { m, pyro, foes } = siege();
    const { audio, calls } = listener();
    call(m, pyro, foes[1]!, new SoundDirector(audio));
    const blast = calls.find((c) => c.name === 'meteorImpact')!;
    expect(flat(foes[1]!.pos, blast.args[0] as V3)).toBeLessThan(1);
    expect(plays(calls, 'confirm.cinderfall')).toEqual([]);
    expect(plays(calls, 'confirm.seared')).toEqual([]);
  });
});

describe('things set down', () => {
  /** A cleric who sets her Vigil down as far off as it goes, and an enemy cleric who does the same. */
  const vigils = (): { calls: Call[]; me: Unit; foe: Unit; zones: V3[] } => {
    const m = new Match();
    const me = m.add('cleric', 0, 0, 12);
    const foe = m.add('cleric', 1, 4, -12);
    m.ready();
    // Each looks out past the other, low over the ground, so the circle lands at the end of its reach.
    m.face(me, 0, -0.12);
    m.face(foe, Math.PI, -0.12);
    const { audio, calls } = listener();
    stage(m, me, new SoundDirector(audio), 0.5, [[me, { buttons: BTN.Q }]]);
    stage(m, me, new SoundDirector(audio), 0.5, [[foe, { buttons: BTN.Q }]]);
    return { calls, me, foe, zones: m.of('zone').filter((z) => z.kind === 'vigil').map((z) => z.pos) };
  };

  it('are heard close for the player who set them down, however far off, and from where they are for everyone else', () => {
    const { calls, me, zones } = vigils();
    // Both truly land well off.
    expect(zones.length).toBe(2);
    for (const at of zones) expect(flat(me.pos, at)).toBeGreaterThan(10);
    const set = plays(calls, 'zone.vigil');
    expect(set.length).toBe(2);
    const [mine, theirs] = set.map((c) => flat(me.pos, c.args[1] as V3));
    expect(mine).toBeLessThan(5.1);
    expect(theirs).toBeGreaterThan(10);
  });
});

describe("the player's own footfalls", () => {
  it('are heard only as the eye comes down onto them, once it counts them; everyone else keeps their own', () => {
    const session = new Session({ mode: 'skirmish', hero: 'warrior', body: 'male' }, 5);
    const { audio, calls } = listener();
    const director = new SoundDirector(audio);
    const ctx = { sim: session.sim, me: session.me.unit };
    // Running on, with the eye putting a foot down every half second.
    let falls = 0;
    for (let i = 0; i < TICK_RATE * 6 && !session.over; i++) {
      const events = session.step({ ...NO_INPUT, moveZ: 1 });
      director.tick(ctx);
      for (const ev of events) director.handle(ev, ctx);
      if (i % (TICK_RATE / 2) === 0 && ctx.me.grounded) {
        director.footfall(ctx);
        falls++;
      }
    }
    const steps = calls.filter((c) => c.name === 'step').map((c) => c.args[0] as Tread);
    const own = steps.filter((t) => !t.at);
    expect(falls).toBeGreaterThan(8);
    expect(own.length).toBe(falls);
    // In plate, and heavy.
    expect(own[0]!.gear).toBe('plate');
    expect(own[0]!.weight).toBe(1.25);
    expect(steps.filter((t) => t.at).length).toBeGreaterThan(20);
  });
});

describe('the place\'s own sound', () => {
  it('takes up the map\'s echo once and keeps its loops going, heard from the player or from the eye they watch through', () => {
    const session = new Session({ mode: 'skirmish', game: 'emberRun', map: 'vowbridge', hero: 'warrior', body: 'male' }, 3);
    const { audio, calls } = listener();
    const director = new SoundDirector(audio);
    const ctx: SoundContext = { sim: session.sim, me: session.me.unit };
    for (let i = 0; i < 5; i++) director.frame(ctx, 1 / 60, true);
    expect(calls.filter((c) => c.name === 'room')).toHaveLength(1);
    const kept = (): Spot[] => calls.filter((c) => c.name === 'surround').at(-1)!.args[0] as Spot[];
    expect(calls.filter((c) => c.name === 'surround')).toHaveLength(5);
    expect(kept().map((s) => s.loop)).toContain('air');
    // Watching a team mate down on the river walk, the river is heard from there: level with that eye, beside it.
    ctx.ear = { x: 14, y: 7.2, z: 20 };
    director.frame(ctx, 1 / 60, true);
    expect(kept().find((s) => s.loop === 'river' && s.at!.x > 0)!.at).toMatchObject({ y: 6.7, z: 20 });
  });

  it('hears a room as a room: going into the guildhall the room\'s echo comes up over a second, and out on the street it goes', () => {
    const session = new Session({ mode: 'skirmish', game: 'emberRun', map: 'vowbridge', hero: 'warrior', body: 'male' }, 3);
    const { audio, calls } = listener();
    const director = new SoundDirector(audio);
    const ctx: SoundContext = { sim: session.sim, me: session.me.unit };
    const within = (): number => calls.filter((c) => c.name === 'indoors').at(-1)!.args[0] as number;
    const walk = (ear: V3, seconds: number): void => {
      ctx.ear = ear;
      for (let i = 0; i < seconds * 60; i++) director.frame(ctx, 1 / 60, true);
    };
    walk({ x: 0, y: 9.62, z: 20 }, 1);
    expect(within()).toBe(0);
    walk({ x: -10, y: 9.62, z: -43 }, 0.2);
    expect(within()).toBeGreaterThan(0);
    expect(within()).toBeLessThan(0.6);
    walk({ x: -10, y: 9.62, z: -43 }, 2);
    expect(within()).toBeGreaterThan(0.9);
    walk({ x: 0, y: 9.62, z: 20 }, 3);
    expect(within()).toBe(0);
  });
});

describe('a fall into the river', () => {
  it('ends in a splash where the hero went in, for a foe and for the player alike', () => {
    const session = new Session({ mode: 'skirmish', game: 'emberRun', map: 'vowbridge', hero: 'warrior', body: 'male' }, 3);
    const { audio, calls } = listener();
    const director = new SoundDirector(audio);
    const sim = session.sim;
    const me = session.me.unit;
    const foe = sim.units.find((u) => u.hero && sim.isEnemy(me, u))!;
    // Just past the broken rail, already below the water's top.
    foe.pos.x = 17;
    foe.pos.y = sim.map.killY - 0.4;
    foe.pos.z = 31.5;
    play(session, director, 0.2, undefined, undefined, calls);
    const splash = plays(calls, 'splash.fall');
    expect(splash).toHaveLength(1);
    expect((splash[0]!.args[1] as V3).x).toBeCloseTo(17, 0);
    expect(calls.some((c) => c.name === 'play' && String(c.args[0]).startsWith('death.') && c.args[0] !== 'death.me')).toBe(false);
    me.pos.x = -17;
    me.pos.y = sim.map.killY - 0.4;
    me.pos.z = -31.5;
    play(session, director, 0.2, undefined, undefined, calls);
    expect(plays(calls, 'death.me')).toHaveLength(1);
    expect(plays(calls, 'splash.fall')).toHaveLength(2);
  });

  it('is a plain fall on any other map, where a defeat is a body on the ground', () => {
    const session = new Session({ mode: 'skirmish', game: 'emberRun', map: 'harrowmill', hero: 'warrior', body: 'male' }, 3);
    const { audio, calls } = listener();
    const director = new SoundDirector(audio);
    const foe = session.sim.units.find((u) => u.hero && session.sim.isEnemy(session.me.unit, u))!;
    // Out of the foes' gatehouse, where its ward would mend them, and struck down by the player.
    foe.pos.x = 0;
    foe.pos.z = 0;
    session.sim.damage(foe, foe.hp + 100, session.me.unit, 'test', foe.pos);
    play(session, director, 0.2, undefined, undefined, calls);
    expect(calls.some((c) => c.name === 'play' && String(c.args[0]).startsWith('death.'))).toBe(true);
    expect(plays(calls, 'splash.fall')).toHaveLength(0);
  });
});

describe('a foe\'s shot going past', () => {
  const setup = () => {
    const session = new Session({ mode: 'skirmish', game: 'emberRun', map: 'vowbridge', hero: 'warrior', body: 'male' }, 3);
    const { audio, calls } = listener();
    const director = new SoundDirector(audio);
    const me = session.me.unit;
    const foe = session.sim.units.find((u) => u.hero && session.sim.isEnemy(me, u))!;
    const friend = session.sim.units.find((u) => u.hero && u.id !== me.id && !session.sim.isEnemy(me, u))!;
    const ctx: SoundContext = { sim: session.sim, me };
    const ear = { x: me.pos.x, y: me.pos.y + BODY.eyeHeight, z: me.pos.z };
    const flying = session.sim.projectiles as Projectile[];
    let next = 90000;
    /** A shot `ahead` metres short of the ear along x, flying along x, `side` metres off to +z and `up` metres up. */
    const shoot = (ahead: number, side: number, up = 0, from: Unit = foe, kind: Projectile['kind'] = 'knife'): Projectile => {
      const pos = { x: ear.x - ahead, y: ear.y + up, z: ear.z + side };
      const p: Projectile = { id: next++, kind, owner: from.id, team: from.team, pos, prevPos: { ...pos }, dir: { x: 1, y: 0, z: 0 }, speed: 60, radius: 0.1, dieTick: 1e9, origin: { ...pos }, gravity: 0, pierce: false, struck: [], power: 10, seek: 0 };
      flying.push(p);
      return p;
    };
    const flybys = (): Call[] => calls.filter((c) => c.name === 'play' && String(c.args[0]).startsWith('flyby.'));
    return { session, director, ctx, me, foe, friend, ear, flying, shoot, flybys };
  };

  it('is heard once, just before it passes, from the side it passes on, louder the nearer it comes', () => {
    const { director, ctx, ear, shoot, flybys, flying } = setup();
    // Still too far off to be about to pass.
    const p = shoot(30, 1.2);
    director.tick(ctx);
    expect(flybys()).toHaveLength(0);
    p.pos.x = ear.x - 9;
    director.tick(ctx);
    director.tick(ctx);
    expect(flybys()).toHaveLength(1);
    const [name, at, o] = flybys()[0]!.args as [string, V3, { gain: number; delay: number; own: boolean }];
    expect(name).toBe('flyby.blade');
    expect(at.x).toBeCloseTo(ear.x);
    expect(at.z).toBeCloseTo(ear.z + 1.2);
    // Its rush peaks as it goes by: 9 m at 60 m/s is 0.15 s off.
    expect(o.delay).toBeCloseTo(0.15 - FLYBY.swell);
    expect(o.own).toBe(true);
    const near = o.gain;
    flying.length = 0;
    shoot(5, -2.6, 0, undefined, 'hurledAxe');
    director.tick(ctx);
    expect(flybys()[1]!.args[0]).toBe('flyby.spin');
    expect((flybys()[1]!.args[2] as { gain: number }).gain).toBeLessThan(near);
    expect((flybys()[1]!.args[1] as V3).z).toBeCloseTo(ear.z - 2.6);
  });

  it('is not heard for a shot that strikes, one that goes wide, a friend\'s, or while watching someone else', () => {
    const { director, ctx, shoot, flybys, friend } = setup();
    shoot(5, 0, -0.6);
    shoot(5, 0.3, 0.2);
    shoot(5, FLYBY.near + 0.5);
    shoot(5, 1, 0, friend);
    director.tick(ctx);
    expect(flybys()).toHaveLength(0);
    shoot(5, 1.5);
    ctx.ear = { x: 0, y: 10, z: 0 };
    director.tick(ctx);
    expect(flybys()).toHaveLength(0);
    ctx.ear = null;
    director.tick(ctx);
    expect(flybys()).toHaveLength(1);
  });

  it('has a sound for every kind of shot', () => {
    const { director, ctx, shoot, flybys, flying } = setup();
    const kinds: Projectile['kind'][] = ['cinderBolt', 'hurledAxe', 'returningAxe', 'sparkFan', 'thrownRing', 'lingeringCinder', 'hatchet', 'noonstar', 'marrowLance', 'knucklebone', 'corpseCandle', 'knife', 'venomBlade', 'barbedKnife', 'hemlockFlask', 'giftBlade', 'thorn', 'longthorn', 'rebuke', 'tithe', 'skyfork'];
    for (const kind of kinds) {
      flying.length = 0;
      shoot(5, 1.5, 0, undefined, kind);
      director.tick(ctx);
    }
    expect(flybys().map((c) => c.args[0])).toHaveLength(kinds.length);
    for (const c of flybys()) expect(isSound(String(c.args[0])), String(c.args[0])).toBe(true);
  });
});

describe('a stunned player', () => {
  it('hears the world dazed for as long as the stun holds, and not after a defeat or a new match', () => {
    const session = new Session({ mode: 'skirmish', game: 'emberRun', map: 'vowbridge', hero: 'warrior', body: 'male' }, 3);
    const { audio, calls } = listener();
    const director = new SoundDirector(audio);
    const me = session.me.unit;
    const ctx: SoundContext = { sim: session.sim, me };
    const dazes = (): unknown[] => calls.filter((c) => c.name === 'daze').map((c) => c.args[0]);
    director.tick(ctx);
    expect(dazes()).toEqual([]);
    session.sim.applyStun(me, 1);
    // Told once as it begins, not every tick it holds.
    director.tick(ctx);
    director.tick(ctx);
    expect(dazes()).toEqual([true]);
    me.stunnedUntil = session.sim.tick;
    director.tick(ctx);
    expect(dazes()).toEqual([true, false]);
    // A stun cut short by a defeat brings the world back too.
    session.sim.applyStun(me, 1);
    director.tick(ctx);
    me.alive = false;
    director.tick(ctx);
    expect(dazes()).toEqual([true, false, true, false]);
    me.alive = true;
    director.tick(ctx);
    director.reset();
    expect(dazes()).toEqual([true, false, true, false, true, false]);
  });
});

describe('threat-priority director cues (M4)', () => {
  it('ducks ally/ambient buses and marks enemy ultimate calls semi-penetrative, but not ally ultimates', () => {
    const m = new Match();
    const me = m.add('warrior', 0, 0, 10);
    const ally = m.add('cleric', 0, 4, 10);
    const foe = m.add('pyromancer', 1, 0, -4);
    m.ready();
    m.charge(ally);
    m.charge(foe);
    const { audio, calls } = listener();
    const director = new SoundDirector(audio);
    const ctx: SoundContext = { sim: m.sim, me };

    // Seed ult meter tracking at 100%.
    director.tick(ctx);

    // Ally uses ult -> speak with side='ally', penetrative=false, NO duckForThreat.
    ally.hero!.ult = 0;
    director.tick(ctx);
    const allyUlt = calls.find((c) => c.name === 'speak' && c.args[0] === ally.id);
    expect(allyUlt).toBeDefined();
    expect((allyUlt!.args[5] as { side: string; penetrative: boolean })).toMatchObject({ side: 'ally', penetrative: false });
    expect(calls.filter((c) => c.name === 'duckForThreat')).toHaveLength(0);

    // Enemy uses ult -> speak with side='enemy', penetrative=true, AND duckForThreat(-5 dB, 1.2 s).
    foe.hero!.ult = 0;
    director.tick(ctx);
    const foeUlt = calls.find((c) => c.name === 'speak' && c.args[0] === foe.id);
    expect(foeUlt).toBeDefined();
    expect((foeUlt!.args[5] as { side: string; penetrative: boolean })).toMatchObject({ side: 'enemy', penetrative: true });
    const ducks = calls.filter((c) => c.name === 'duckForThreat');
    expect(ducks).toHaveLength(1);
    expect(ducks[0]!.args).toEqual([1.2, -5]);
  });

  it('tags footsteps with threat side & unit key while preserving enemy/ally gains, and fires shieldBreak, healSwell, and multikill streaks', () => {
    const m = new Match();
    const me = m.add('cleric', 0, 0, 10);
    const ally = m.add('warrior', 0, 3, 10);
    const foeA = m.add('rogue', 1, 0, 0);
    const foeB = m.add('rogue', 1, 2, 0);
    m.ready();
    const { audio, calls } = listener();
    const director = new SoundDirector(audio);
    const ctx: SoundContext = { sim: m.sim, me };

    // Footsteps carry side and key.
    stage(m, me, director, 1.5, [
      [ally, { moveZ: 1 }],
      [foeA, { moveZ: 1 }],
    ]);
    const steps = calls.filter((c) => c.name === 'step').map((c) => c.args[0] as Tread);
    const enemyStep = steps.find((t) => t.key === foeA.id);
    const allyStep = steps.find((t) => t.key === ally.id);
    expect(enemyStep).toMatchObject({ side: 'enemy', gain: 0.8 });
    expect(allyStep).toMatchObject({ side: 'ally', gain: 0.4 });

    // Personal shield break fires shieldBreak chime.
    foeA.shield = 0;
    director.handle({ type: 'damage', source: me.id, target: foeA.id, amount: 250, absorbed: 120, killed: false, ability: 'rebuke', pos: foeA.pos }, ctx);
    expect(calls.some((c) => c.name === 'shieldBreak')).toBe(true);

    // Healing ally triggers healSwell alongside heal sound.
    director.handle({ type: 'heal', source: me.id, target: ally.id, amount: 260, ability: 'mendingLight' }, ctx);
    expect(calls.some((c) => c.name === 'healSwell')).toBe(true);

    // Consecutive player eliminations pass ascending streak counts (1, 2) to confirm().
    calls.length = 0;
    director.handle({ type: 'damage', source: me.id, target: foeA.id, amount: 500, absorbed: 0, killed: true, ability: 'rebuke', pos: foeA.pos }, ctx);
    director.handle({ type: 'damage', source: me.id, target: foeB.id, amount: 500, absorbed: 0, killed: true, ability: 'rebuke', pos: foeB.pos }, ctx);
    const confirms = calls.filter((c) => c.name === 'confirm');
    expect(confirms).toHaveLength(2);
    expect((confirms[0]!.args[4] as { streak: number; crit: boolean })).toEqual({ streak: 1, crit: true });
    expect((confirms[1]!.args[4] as { streak: number; crit: boolean })).toEqual({ streak: 2, crit: true });
  });

  it('dispatches stereo HRTF playDopplerWhizby from SoundDirector.frame when a fast hostile projectile passes the ear', () => {
    const m = new Match();
    const me = m.add('warrior', 0, 0, 0);
    const foe = m.add('rogue', 1, 1.4, -10);
    m.ready();
    me.yaw = 0;
    me.pitch = 0;
    const { audio, calls } = listener();
    const director = new SoundDirector(audio);
    const ctx: SoundContext = { sim: m.sim, me };
    const earY = me.pos.y + BODY.eyeHeight;

    const proj: Projectile = {
      id: 777,
      kind: 'knife',
      owner: foe.id,
      team: foe.team,
      pos: { x: 1.4, y: earY, z: -2.0 },
      prevPos: { x: 1.4, y: earY, z: -4.0 },
      dir: { x: 0, y: 0, z: 1 },
      speed: 40,
      radius: 0.15,
      dieTick: 9999,
      origin: { x: 1.4, y: earY, z: -10 },
      gravity: 0,
      pierce: false,
      struck: [],
      power: 0,
      seek: 0,
    };
    m.sim.projectiles.push(proj);

    // Frame 1 seeds tracking while approaching.
    director.frame(ctx, 0.05, true);
    expect(calls.filter((c) => c.name === 'playDopplerWhizby')).toHaveLength(0);

    // Frame 2 crosses z = 0 (at 40 m/s, 1.4 m to the right of the player's ear).
    proj.prevPos = { ...proj.pos };
    proj.pos = { x: 1.4, y: earY, z: 1.0 };
    director.frame(ctx, 0.05, true);

    const whiz = calls.filter((c) => c.name === 'playDopplerWhizby');
    expect(whiz).toHaveLength(1);
    const cue = whiz[0]!.args[0] as { pan: number; startRate: number; endRate: number; distance: number; gain: number };
    expect(cue.pan).toBeCloseTo(1, 3);
    expect(cue.distance).toBeCloseTo(1.4, 3);
    expect(cue.startRate).toBeGreaterThan(1.05);
    expect(cue.endRate).toBeLessThan(0.95);
    expect(cue.gain).toBeGreaterThan(0.3);

    // Receding frame does not re-trigger the same projectile.
    proj.prevPos = { ...proj.pos };
    proj.pos = { x: 1.4, y: earY, z: 4.0 };
    director.frame(ctx, 0.05, true);
    expect(calls.filter((c) => c.name === 'playDopplerWhizby')).toHaveLength(1);
  });
});

