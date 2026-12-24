// Checks the replays against real play: a bot match recorded tick by tick, cut, and shown again, with the
// world as shown compared to the world as it was. Also the judging of the moment of the match, and that a
// defeat's replay fits in the wait before the player comes back.

import { beforeAll, describe, expect, it } from 'vitest';
import { MATCH, TICK_RATE } from '../../sim/data';
import { cloneState } from '../../sim/net/state';
import { initPhysics } from '../../sim/physics';
import type { ObjectiveView } from '../../sim/modes/types';
import { NO_INPUT, type SimEvent, type Unit } from '../../sim/types';
import { Session } from '../match/session';
import type { WorldView } from '../world';
import { type Credit, Judge, MOMENTS, momentWords } from './moments';
import { REPLAYS } from './replays';
import { Frames, Reel, TAPE, Tape } from './tape';
import { HIGHLIGHT_SPLASH, THEATRE, gateAudio, pace, runningTime, slowFactor, theatreFov } from './theatre';

beforeAll(async () => {
  await initPhysics();
});

/** What is drawn of a unit, as a plain record to compare. */
const drawn = (u: Unit) => ({
  id: u.id,
  pos: [u.pos.x, u.pos.y, u.pos.z],
  prev: [u.prevPos.x, u.prevPos.y, u.prevPos.z],
  yaw: u.yaw,
  pitch: u.pitch,
  hp: u.hp,
  maxHp: u.maxHp,
  shield: u.shield,
  alive: u.alive,
  removed: u.removed,
  grounded: u.grounded,
  team: u.team,
  frozen: u.frozenUntil,
  stunned: u.stunnedUntil,
  effects: u.effects.map((e) => `${e.kind} ${e.ability} ${e.source} ${e.until} ${e.value ?? ''}`),
  shields: u.shields.map((s) => `${s.ability} ${s.source} ${s.amount} ${s.until}`),
  stance: u.hero?.stance ?? null,
  charging: u.hero?.charging ?? null,
  charge: u.hero?.charge ?? null,
  ult: u.hero?.ult ?? null,
  dash: u.hero?.dash?.ability ?? null,
  climbing: u.hero ? u.hero.climb !== null : null,
  target: u.hero?.targetPos ? [u.hero.targetPos.x, u.hero.targetPos.y, u.hero.targetPos.z] : null,
});

/** Numbers as a 32-bit float keeps them. */
const f32 = (v: unknown): unknown => {
  if (typeof v === 'number') return Math.fround(v);
  if (Array.isArray(v)) return v.map(f32);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, f32(x)]));
  return v;
};

describe('the tape', () => {
  it('shows every tick of a bot match again just as it was', () => {
    const session = new Session({ mode: 'skirmish', hero: 'pyromancer', body: 'female' }, 5);
    const tape = new Tape(6);
    const kept = new Map<number, { units: Unit[]; shots: { id: number; pos: number[] }[]; zones: number[]; barriers: number[]; strikes: number[] }>();
    const seconds = 40;
    for (let i = 0; i < seconds * TICK_RATE && !session.over; i++) {
      const events = session.step(NO_INPUT);
      tape.take(session.sim, events, session.objective, session);
      // The last few seconds, kept whole to compare against.
      if (i >= (seconds - 5) * TICK_RATE) {
        const sim = session.sim;
        kept.set(sim.tick, {
          units: sim.units.slice(0, TAPE.units).map((u) => cloneState(u)),
          shots: sim.projectiles.slice(0, TAPE.shots).map((p) => ({ id: p.id, pos: [p.pos.x, p.pos.y, p.pos.z] })),
          zones: sim.zones.map((z) => z.id),
          barriers: sim.barriers.map((b) => b.id),
          strikes: sim.strikes.map((s) => s.id),
        });
      }
    }
    const clip = tape.cut(tape.tick - 4 * TICK_RATE, tape.tick);
    expect(clip).not.toBeNull();
    const c = clip!;
    expect(c.last).toBe(tape.tick);
    expect(c.first).toBe(tape.tick - 4 * TICK_RATE);
    expect(c.length).toBe(4 * TICK_RATE + 1);
    // Every hero in the match is named.
    expect(c.who.size).toBe(session.seats.length);

    const reel = new Reel(c, session.map, session.sim.collision, session.me.unit.id);
    let compared = 0, shots = 0;
    for (let k = 0; k < c.length; k++) {
      reel.show(k);
      const tick = c.frames.ticks[k]!;
      const was = kept.get(tick)!;
      expect(reel.world.tick).toBe(tick);
      expect(reel.world.units.map((u) => u.id)).toEqual(was.units.map((u) => u.id));
      for (const u of was.units) {
        const shown = reel.unit(u.id)!;
        expect(drawn(shown), `unit ${u.id} on tick ${tick}`).toEqual(f32(drawn(u)));
        compared++;
      }
      expect(reel.world.projectiles.map((p) => ({ id: p.id, pos: [p.pos.x, p.pos.y, p.pos.z] }))).toEqual(f32(was.shots));
      shots += was.shots.length;
      expect(reel.world.zones.map((z) => z.id)).toEqual(was.zones);
      expect(reel.world.barriers.map((b) => b.id)).toEqual(was.barriers);
      expect(reel.world.strikes.map((s) => s.id)).toEqual(was.strikes);
      // The world answers questions about a unit as the game's own does.
      for (const u of reel.world.units) expect(reel.world.unit(u.id)).toBe(u);
    }
    expect(compared).toBeGreaterThan(c.length * 5);
    // The stretch had shots flying in it, so the comparison means something.
    expect(shots).toBeGreaterThan(0);
  });

  it('records an online match, where the others come without their private workings', () => {
    // Online the server keeps a hero's cooldowns and other private workings to its owner, and the player's own
    // hero is drawn over the real one, which it inherits from, rather than being a plain record.
    const session = new Session({ mode: 'skirmish', hero: 'pyromancer', body: 'female' }, 3);
    const mine = session.me.unit.id;
    const PRIVATE = ['cooldown', 'cooldownMax', 'charges', 'chargesMax', 'recharge', 'kit', 'dash'] as const;
    const asOnline = (u: Unit): Unit => {
      if (u.id === mine) {
        const view = Object.create(u) as Unit;
        view.pos = { ...u.pos };
        view.prevPos = { ...u.prevPos };
        return view;
      }
      const copy = cloneState(u);
      if (copy.hero) for (const key of PRIVATE) delete (copy.hero as unknown as Record<string, unknown>)[key];
      return copy;
    };
    const tape = new Tape(2);
    const kept = new Map<number, Unit[]>();
    for (let i = 0; i < 4 * TICK_RATE; i++) {
      const events = session.step(NO_INPUT);
      const sim = session.sim;
      const units = sim.units.map(asOnline);
      const world = new Proxy(sim, {
        get: (target, key) => {
          if (key === 'units') return units;
          const v = (target as unknown as Record<PropertyKey, unknown>)[key];
          return typeof v === 'function' ? v.bind(target) : v;
        },
      }) as unknown as WorldView;
      tape.take(world, events, session.objective, session);
      kept.set(sim.tick, units.slice(0, TAPE.units).map((u) => {
        const whole: Record<string, unknown> = {};
        for (const key in u) whole[key] = (u as unknown as Record<string, unknown>)[key];
        return cloneState(whole) as unknown as Unit;
      }));
    }
    const clip = tape.cut(tape.tick - TICK_RATE, tape.tick)!;
    const reel = new Reel(clip, session.map, session.sim.collision, mine);
    for (let k = 0; k < clip.length; k++) {
      reel.show(k);
      for (const u of kept.get(clip.frames.ticks[k]!)!) expect(drawn(reel.unit(u.id)!)).toEqual(f32(drawn(u)));
    }
    // The player's own hero is copied whole, its looks and all.
    expect(reel.unit(mine)!.hero?.heroId).toBe('pyromancer');
  });

  it('keeps only the last seconds it was made for, and cuts what it has of a stretch partly gone', () => {
    const session = new Session({ mode: 'skirmish', hero: 'warrior', body: 'male' }, 9);
    const tape = new Tape(2);
    for (let i = 0; i < 5 * TICK_RATE; i++) tape.take(session.sim, session.step(NO_INPUT), session.objective, session);
    expect(tape.oldest).toBe(tape.tick - 2 * TICK_RATE + 1);
    const clip = tape.cut(0, tape.tick)!;
    expect(clip.first).toBe(tape.oldest);
    expect(clip.last).toBe(tape.tick);
    expect(tape.cut(0, tape.oldest - 1)).toBeNull();
    tape.reset();
    expect(tape.tick).toBe(-1);
    expect(tape.cut(0, 1e9)).toBeNull();
  });

  it('writes a second look at the same tick over the first, and adds its events', () => {
    const tape = new Tape(1);
    const world = (tick: number) => ({ tick, units: [], projectiles: [], strikes: [], zones: [], barriers: [], draughts: [] }) as unknown as WorldView;
    const seating = { seatOf: () => undefined };
    const a: SimEvent = { type: 'zoneEnd', zone: 1, kind: 'sunward' };
    const b: SimEvent = { type: 'zoneEnd', zone: 2, kind: 'sunward' };
    tape.take(world(10), [a], null, seating);
    tape.take(world(10), [b], null, seating);
    tape.take(world(11), [], null, seating);
    const clip = tape.cut(10, 11)!;
    expect(clip.length).toBe(2);
    expect(clip.eventsOf(0)).toEqual([a, b]);
    expect(clip.eventsOf(1)).toEqual([]);
  });

  it('tells what was already going as a stretch begins, and not what had ended', () => {
    const tape = new Tape(4);
    const world = (tick: number) => ({ tick, units: [], projectiles: [], strikes: [], zones: [], barriers: [], draughts: [] }) as unknown as WorldView;
    const seating = { seatOf: () => undefined };
    const at = (tick: number, ...events: object[]) => tape.take(world(tick), events as SimEvent[], null, seating);
    const burning = { type: 'zone', zone: 1, kind: 'flame', owner: 3, team: 0, pos: { x: 0, y: 0, z: 0 }, radius: 3, duration: 5 };
    const out = { type: 'zone', zone: 2, kind: 'flame', owner: 3, team: 0, pos: { x: 0, y: 0, z: 0 }, radius: 3, duration: 1 };
    const beast = { type: 'stance', unit: 4, stance: 'bear' };
    const back = { type: 'stance', unit: 5, stance: 'wolf' };
    const slowed = { type: 'effect', unit: 6, kind: 'slow', ability: 'frostRing', source: 3, duration: 3 };
    at(1, burning, out, back);
    at(2, beast, slowed);
    at(3, { type: 'zoneEnd', zone: 2, kind: 'flame' }, { type: 'stance', unit: 5, stance: '' });
    at(4);
    at(5, { type: 'effectEnd', unit: 6, kind: 'slow', ability: 'frostRing' });
    const clip = tape.cut(4, 5)!;
    expect(clip.before).toEqual([burning, beast, slowed]);
    // Cut later, the slow has ended before the stretch: it is not told.
    tape.take(world(6), [], null, seating);
    expect(tape.cut(6, 6)!.before).toEqual([burning, beast]);
  });

  it('keeps the objective as it stood, the fires of Signal Fires too, though the rules change them in place', () => {
    const session = new Session({ mode: 'skirmish', game: 'signalFires', map: 'harrowmill', hero: 'warrior', body: 'male' }, 3);
    const tape = new Tape(20);
    const kept = new Map<number, unknown>();
    for (let i = 0; i < 90 * TICK_RATE && !session.over; i++) {
      tape.take(session.sim, session.step(NO_INPUT), session.objective, session);
      kept.set(session.sim.tick, cloneState(session.objective));
    }
    const clip = tape.cut(tape.tick - 15 * TICK_RATE, tape.tick)!;
    const reel = new Reel(clip, session.map, session.sim.collision, session.me.unit.id);
    let changed = 0;
    let last = '';
    for (let f = 0; f < clip.length; f++) {
      const shown = reel.objective(f)!;
      expect(shown.fires).toHaveLength(3);
      expect(shown).toEqual(kept.get(clip.frames.ticks[f]!));
      const fires = JSON.stringify(shown.fires);
      if (fires !== last) changed++;
      last = fires;
    }
    // The fires burned up or down within the stretch, so there was something to get wrong.
    expect(changed).toBeGreaterThan(1);
  });
});

describe("Ember Run's forward camp on the tape", () => {
  it('is kept as it stood, though an online game empties its record in place when the camp is struck', () => {
    const tape = new Tape(20);
    const nobody = { seatOf: () => undefined };
    const world = (tick: number) => ({ tick, units: [], projectiles: [], strikes: [], zones: [], barriers: [], draughts: [] }) as unknown as WorldView;
    // The view as an online game holds it: one record, written into by each word from the server.
    const camp = { team: 1, pos: { x: 4, y: 0.5, z: -12 } } as { team?: number; pos?: { x: number; y: number; z: number } };
    const view = {
      mode: 'emberRun', phase: 'march', score: [0, 0], target: 3, ring: null, cart: null, clock: 600, overtime: false, matchClock: 9000, winner: null,
      camp: camp as { team: number; pos: { x: number; y: number; z: number } } | null,
    };
    const shown = (): ObjectiveView => ({ ...view }) as unknown as ObjectiveView;
    for (let tick = 1; tick <= 30; tick++) tape.take(world(tick), [], shown(), nobody);
    // The camp is struck: the server's word takes its fields away one by one, then the camp itself.
    delete camp.team;
    delete camp.pos;
    view.camp = null;
    for (let tick = 31; tick <= 40; tick++) tape.take(world(tick), [], shown(), nobody);
    const clip = tape.cut(1, 40)!;
    for (let f = 0; f < clip.length; f++) {
      const tick = clip.frames.ticks[f]!;
      const was = clip.frames.objective[f]!;
      if (tick <= 30) expect(was.camp, `tick ${tick}`).toEqual({ team: 1, pos: { x: 4, y: 0.5, z: -12 } });
      else expect(was.camp, `tick ${tick}`).toBeNull();
    }
    // While nothing changes, the frames share one copy rather than each holding their own.
    expect(clip.frames.objective[3]!.camp).toBe(clip.frames.objective[20]!.camp);
  });
});

describe('cutting a stretch a few ticks at a time', () => {
  const empty = (tick: number) => ({ tick, units: [], projectiles: [], strikes: [], zones: [], barriers: [], draughts: [] }) as unknown as WorldView;
  const seating = { seatOf: () => undefined };

  it('ends with the same stretch as cutting it at once, spread over a few ticks of play', () => {
    const session = new Session({ mode: 'skirmish', hero: 'necromancer', body: 'male' }, 4);
    const tape = new Tape();
    for (let i = 0; i < 30 * TICK_RATE; i++) tape.take(session.sim, session.step(NO_INPUT), session.objective, session);
    const now = tape.tick;
    const from = now - 9 * TICK_RATE, to = now - 2 * TICK_RATE;
    const whole = tape.cut(from, to)!;
    const cut = tape.begin(from, to, new Frames(600));
    let ticks = 0;
    while (!cut.done) {
      tape.take(session.sim, session.step(NO_INPUT), session.objective, session);
      ticks++;
    }
    // Never more than a few dozen frames on one tick.
    expect(ticks).toBe(Math.ceil(whole.length / TAPE.cutPerTick));
    const c = cut.clip;
    expect(c.length).toBe(whole.length);
    expect([c.first, c.last]).toEqual([whole.first, whole.last]);
    expect([...c.cast.keys()].sort()).toEqual([...whole.cast.keys()].sort());
    expect([...c.who.keys()].sort()).toEqual([...whole.who.keys()].sort());
    expect(c.before).toEqual(whole.before);
    for (let k = 0; k < c.length; k += 17) {
      expect(c.unitIds(k)).toEqual(whole.unitIds(k));
      for (const id of c.unitIds(k)) expect(c.feetOf(id, k)).toEqual(whole.feetOf(id, k));
      expect(c.eventsOf(k)).toEqual(whole.eventsOf(k));
    }
  });

  it('copies a frame at once that the ring is about to write over', () => {
    const tape = new Tape(1);
    for (let t = 1; t <= 60; t++) tape.take(empty(t), [], null, seating);
    expect(tape.oldest).toBe(1);
    const cut = tape.begin(1, 1000, new Frames(200));
    for (let t = 61; t <= 70; t++) tape.take(empty(t), [], null, seating);
    tape.finish(cut);
    // Nothing was lost to the ring: every tick from the first is there, in order.
    expect(cut.clip.length).toBe(70);
    for (let k = 0; k < 70; k++) expect(cut.clip.frames.ticks[k]).toBe(k + 1);
  });

  it('waits for ticks still to come, and is done once one past its end is kept', () => {
    const tape = new Tape(2);
    for (let t = 1; t <= 10; t++) tape.take(empty(t), [], null, seating);
    const cut = tape.begin(5, 14, new Frames(100));
    for (let t = 11; t <= 14; t++) tape.take(empty(t), [], null, seating);
    expect(cut.done).toBe(false);
    tape.take(empty(15), [], null, seating);
    expect(cut.done).toBe(true);
    expect([cut.clip.first, cut.clip.last, cut.clip.length]).toEqual([5, 14, 10]);
  });

  it('copies again a tick it already has, when the tick is kept a second time', () => {
    const tape = new Tape(1);
    const a: SimEvent = { type: 'zoneEnd', zone: 1, kind: 'sunward' };
    const b: SimEvent = { type: 'zoneEnd', zone: 2, kind: 'sunward' };
    tape.take(empty(10), [], null, seating);
    const cut = tape.begin(10, 20, new Frames(20));
    tape.take(empty(11), [a], null, seating);
    expect(cut.clip.length).toBe(2);
    tape.take(empty(11), [b], null, seating);
    expect(cut.clip.length).toBe(2);
    expect(cut.clip.eventsOf(1)).toEqual([a, b]);
  });

  it('stops when dropped, and leaves room made for it as it found it for the next', () => {
    const tape = new Tape(1);
    const room = new Frames(20);
    for (let t = 1; t <= 5; t++) tape.take(empty(t), [], null, seating);
    const first = tape.begin(1, 100, room);
    tape.take(empty(6), [], null, seating);
    tape.drop(first);
    tape.take(empty(7), [], null, seating);
    expect(first.clip.length).toBe(6);
    const second = tape.begin(3, 4, room);
    tape.finish(second);
    expect([second.clip.first, second.clip.last, second.clip.length]).toEqual([3, 4, 2]);
  });
});

describe('the moment of the match', () => {
  // Seats 0 and 1 are on team 0, seats 2 and 3 on team 1; unit n belongs to seat n - 1. Seat 0 is the player's.
  // Unit 7 is a totem of seat 1's.
  const credit = (unit: number | null): Credit | undefined =>
    unit === 7 ? { seat: 1, team: 0, unit: 2, mine: false } : unit !== null && unit >= 1 && unit <= 4 ? { seat: unit - 1, team: unit <= 2 ? 0 : 1, unit, mine: unit === 1 } : undefined;
  const hero = (unit: number) => unit >= 1 && unit <= 4;
  const death = (unit: number, killer: number): SimEvent => ({ type: 'death', unit, killer, pos: { x: 0, y: 0, z: 0 } });
  const damage = (target: number, source: number, amount: number): SimEvent => ({ type: 'damage', target, source, amount, ability: 'x', pos: { x: 0, y: 0, z: 0 } }) as SimEvent;

  /** Feeds a list of (tick, events) to a judge, then a quiet stretch so every run is judged. */
  const judged = (feed: [number, SimEvent[]][], judge = new Judge(TICK_RATE)) => {
    const won = [];
    let last = 0;
    for (const [tick, events] of feed) {
      won.push(...judge.see(events, tick, credit, hero));
      last = tick;
    }
    won.push(...judge.see([], last + MOMENTS.gap * TICK_RATE + 1, credit, hero));
    return { judge, won };
  };

  it('is a quick run of defeats, which counts for more than the same defeats spread out', () => {
    const { judge } = judged([[100, [death(3, 2)]], [160, [death(4, 2)]]]);
    const quick = judge.best!;
    expect(quick.seat).toBe(1);
    expect(quick.defeats).toBe(2);
    expect(quick.score).toBe(MOMENTS.defeat * 2 + MOMENTS.climb);
    expect(quick.span).toBe(60);
    expect(quick.peak).toBe(160);
    expect(quick.victim).toBe(4);
    expect(quick.from).toBe(100 - MOMENTS.lead * TICK_RATE);
    expect(quick.to).toBe(160 + MOMENTS.tail * TICK_RATE);
    // The same two defeats ten seconds apart are two runs, neither worth showing alone.
    const slow = judged([[100, [death(3, 2)]], [700, [death(4, 2)]]]).judge;
    expect(slow.best).toBeNull();
  });

  it('counts a defeat with harm done around it, but not harm to a friend, nor the fall of something that is not a hero', () => {
    const { judge } = judged([
      [100, [damage(3, 2, 3000)]],
      [130, [damage(1, 2, 999), death(9, 2)]],
      [160, [damage(3, 2, 3000), death(3, 2)]],
    ]);
    expect(judge.best!.defeats).toBe(1);
    expect(judge.best!.harm).toBe(6000);
    expect(judge.best!.score).toBeCloseTo(MOMENTS.defeat + 6000 * MOMENTS.harm);
  });

  it('judges a long run on its best few seconds', () => {
    const run = (firstDefeat: number) => {
      const feed: [number, SimEvent[]][] = [[firstDefeat, [death(3, 2)]]];
      for (let t = 60; t <= 600; t += 60) feed.push([t, [damage(4, 2, 10)]]);
      feed.push([620, [death(4, 2)]]);
      return judged(feed.sort((x, y) => x[0] - y[0])).judge.best;
    };
    // Ten seconds apart, the two defeats are never in one stretch, and one defeat is not enough.
    expect(run(0)).toBeNull();
    // Five seconds apart, they are.
    const best = run(320)!;
    expect(best.defeats).toBe(2);
    expect(best.from).toBe(300 - MOMENTS.lead * TICK_RATE);
    expect(best.span).toBe(300);
  });

  it('ends a stretch with its last defeat, not with the play that went on after', () => {
    const feed: [number, SimEvent[]][] = [[100, [death(3, 2)]], [130, [death(4, 2)]]];
    for (let t = 160; t <= 900; t += 60) feed.push([t, [damage(4, 2, 50)]]);
    const best = judged(feed).judge.best!;
    expect(best.defeats).toBe(2);
    expect(best.peak).toBe(130);
    expect(best.from).toBe(100 - MOMENTS.lead * TICK_RATE);
    expect(best.to).toBe(130 + MOMENTS.tail * TICK_RATE);
  });

  it("gives the player's own play a little more, enough to win a tie", () => {
    const { judge, won } = judged([
      [100, [death(3, 2)]],
      [130, [death(4, 2)]],
      [400, [death(3, 1)]],
      [430, [death(4, 1)]],
    ]);
    expect(won.length).toBe(2);
    expect(judge.best!.mine).toBe(true);
    expect(judge.best!.seat).toBe(0);
    expect(judge.best!.score).toBeCloseTo((MOMENTS.defeat * 2 + MOMENTS.climb) * MOMENTS.own);
  });

  it('judges the seconds up to a defeat as it falls, and a run still going when the match ends', () => {
    const judge = new Judge(TICK_RATE);
    expect(judge.see([death(3, 2)], 100, credit, hero)).toEqual([]);
    const now = judge.see([death(4, 2)], 110, credit, hero);
    expect(now.length).toBe(1);
    expect(judge.best).toBe(now[0]);
    // Harm alone is judged only when its run is over: here, as the match ends.
    judge.see([damage(1, 3, 9000)], 200, credit, hero);
    judge.see([damage(1, 3, 9000)], 260, credit, hero);
    expect(judge.best!.seat).toBe(1);
    const won = judge.close();
    expect(won!.seat).toBe(2);
    expect(judge.best).toBe(won);
    expect(judge.close()).toBeNull();
  });

  it('counts healing, harm turned aside, and one blow that catches several', () => {
    const heal = (target: number, source: number, amount: number): SimEvent => ({ type: 'heal', target, source, amount, ability: 'x' });
    const burst = (unit: number, hits: number): SimEvent => ({ type: 'burst', unit, ability: 'x', pos: { x: 0, y: 0, z: 0 }, radius: 3, hits });
    const { judge } = judged([
      [100, [heal(1, 2, 6000)]],
      [120, [burst(2, 4)]],
      // The same blow again, catching fewer, adds nothing.
      [130, [burst(2, 3)]],
      [140, [heal(2, 2, 5000)]],
      // A totem of theirs pulsing counts for nothing.
      [150, [burst(7, 3)]],
    ], new Judge(TICK_RATE));
    expect(judge.best!.healing).toBe(6000);
    expect(judge.best!.score).toBeCloseTo(6000 * MOMENTS.healing + 3 * MOMENTS.crowd);
  });

  it('is put in a few words', () => {
    expect(momentWords({ defeats: 3, harm: 900, healing: 0, shielding: 0, span: 200 })).toBe('3 defeats in 4 seconds');
    expect(momentWords({ defeats: 2, harm: 900, healing: 0, shielding: 0, span: 20 })).toBe('2 defeats in 1 second');
    expect(momentWords({ defeats: 0, harm: 100, healing: 1240, shielding: 0, span: 0 })).toBe('1,240 healing');
    expect(momentWords({ defeats: 1, harm: 100, healing: 0, shielding: 900, span: 0 })).toBe('A defeat and 900 harm turned aside');
    expect(momentWords({ defeats: 1, harm: 412.6, healing: 0, shielding: 0, span: 0 })).toBe('A defeat, with 413 harm done');
  });

  it('is found in a real bot match, and its stretch is cut while still kept', () => {
    const session = new Session({ mode: 'skirmish', hero: 'pyromancer', body: 'female' }, 5);
    const tape = new Tape();
    const judge = new Judge(TICK_RATE);
    let kept: { score: number; first: number; last: number } | null = null;
    const creditOf = (id: number | null): Credit | undefined => {
      const seat = session.creditTo(id);
      return seat ? { seat: seat.index, team: seat.team, unit: seat.unit.id, mine: seat === session.me } : undefined;
    };
    for (let i = 0; i < 150 * TICK_RATE && !session.over; i++) {
      const events = session.step(NO_INPUT);
      tape.take(session.sim, events, session.objective, session);
      const better = judge.see(events, session.sim.tick, creditOf, (id) => session.seatOf(id) !== undefined).at(-1);
      if (better) {
        const clip = tape.cut(better.from, better.to);
        expect(clip, 'the stretch of a moment is still on the tape when it is judged').not.toBeNull();
        expect(clip!.cast.has(better.unit)).toBe(true);
        kept = { score: better.score, first: clip!.first, last: clip!.last };
      }
    }
    expect(judge.best).not.toBeNull();
    expect(kept!.score).toBe(judge.best!.score);
    expect(kept!.last - kept!.first).toBeLessThanOrEqual((MOMENTS.longest + MOMENTS.lead + MOMENTS.tail) * TICK_RATE);
  });
});

describe('the showing', () => {
  it('slows around the moment that matters, and runs at speed away from it', () => {
    expect(pace(0)).toBe(THEATRE.slow);
    expect(pace(-2 * TICK_RATE)).toBe(1);
    expect(pace(2 * TICK_RATE)).toBe(1);
    // It eases in and out, never jumping.
    let last = pace(-TICK_RATE);
    for (let t = -TICK_RATE + 1; t <= TICK_RATE; t++) {
      const p = pace(t);
      expect(Math.abs(p - last)).toBeLessThan(0.15);
      last = p;
    }
  });

  it('shows a defeat in full before the player comes back', () => {
    const fell = 10_000;
    const seconds = runningTime(fell - REPLAYS.before * TICK_RATE, fell + REPLAYS.after * TICK_RATE, fell);
    expect(seconds).toBeGreaterThan(REPLAYS.before + REPLAYS.after);
    // With the wait before it and a moment to make the bodies, it is over before the player is back.
    expect(REPLAYS.delay + seconds + 0.3).toBeLessThan(MATCH.respawnTime);
  });

  it("holds back the match's own sound while shut, but lets a sound already going end", () => {
    const calls: string[] = [];
    const audio = new Proxy({}, { get: (_, name: string) => (...args: unknown[]) => (calls.push([name, ...args.filter((a) => a !== null)].join(' ')), true) });
    let open = true;
    const gated = gateAudio(audio as never, () => open);
    expect(gated.play('heal', null)).toBe(true);
    open = false;
    expect(gated.play('heal', null)).toBeFalsy();
    gated.ultReady();
    gated.chargeSet(0.5);
    gated.chargeStop();
    gated.targetCancel();
    open = true;
    gated.ultReady();
    expect(calls).toEqual(['play heal', 'chargeStop', 'chargeStop', 'targetCancel', 'ultReady']);
    // Each way in is made once.
    expect(gated.play).toBe(gated.play);
  });

  it('never leaves the player dazed behind a replay, nor hears the replay dazed', () => {
    const calls: string[] = [];
    const audio = new Proxy({}, { get: (_, name: string) => (...args: unknown[]) => calls.push([name, ...args].join(' ')) });
    let open = true;
    const gated = gateAudio(audio as never, () => open);
    gated.daze(true);
    open = false;
    gated.daze(false);
    gated.daze(true);
    expect(calls).toEqual(['daze true', 'daze false', 'daze false']);
  });

  it('computes normalized slow-mo intensity and dynamic FOV punch cleanly while keeping splash at 1.4s', () => {
    expect(HIGHLIGHT_SPLASH).toBe(1.4);
    expect(slowFactor(1)).toBe(0);
    expect(slowFactor(THEATRE.slow)).toBe(1);
    expect(slowFactor((1 + THEATRE.slow) / 2)).toBeCloseTo(0.5, 4);
    expect(theatreFov(0)).toBe(THEATRE.fov);
    expect(theatreFov(1)).toBeCloseTo(THEATRE.fov - THEATRE.slowFovPunch, 4);
    expect(theatreFov(1)).toBeLessThan(THEATRE.fov);
  });
});
