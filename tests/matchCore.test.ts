// What running a match comes to wherever it is run (src/sim/matchCore.ts): the seats and who is credited, a hero
// changed for another, the count that decides a plain fight, the heroes picked for a team, and the bots' answers.

import { beforeAll, describe, expect, it } from 'vitest';
import type { Bot, BotWorld } from '../src/sim/bots/brain';
import { ABILITY_SLOTS, type Body, type Build, HERO_DATA, HERO_IDS, type HeroId, cleanBuild, ticks } from '../src/sim/data';
import { REPLY_DELAY } from '../src/sim/bots/orders';
import { type CoreSeat, MatchCore, pickTeam, playAt } from '../src/sim/matchCore';
import { SEATS_PER_TEAM, SKIRMISH_YARD } from '../src/sim/net/arena';
import { MapCollision, initPhysics } from '../src/sim/physics';
import { Sim } from '../src/sim/sim';
import { type Fall, emptyTally } from '../src/sim/tally';
import type { Unit } from '../src/sim/types';

beforeAll(async () => {
  await initPhysics();
});

/** A roll that gives the same numbers every time. */
const seeded = (seed: number) => (): number => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

/** A match of two heroes a side, with the core's own workings open to the tests. */
class Bench extends MatchCore<CoreSeat> {
  constructor() {
    const collision = new MapCollision(SKIRMISH_YARD);
    super(new Sim(collision, SKIRMISH_YARD), SKIRMISH_YARD, collision);
    for (const [team, hero] of [[0, 'warrior'], [0, 'cleric'], [1, 'rogue'], [1, 'shaman']] as const) {
      const slot = this.seats.filter((s) => s.team === team).length;
      this.seat({ index: this.seats.length, team, hero, body: 'male', name: `seat ${this.seats.length}`, unit: this.sim.addHero(hero, team, slot, { body: 'male' }), ...emptyTally() });
    }
  }

  change(seat: CoreSeat, hero: HeroId, body: Body, build?: Partial<Build>): void {
    this.rehero(seat, 0, hero, body, build);
    this.tellBack(seat);
  }

  plays(seat: CoreSeat, hero: HeroId, body: Body, build: Build): boolean {
    return this.playsNow(seat, hero, body, build);
  }

  may(unit: Unit, free = false): boolean {
    return this.changeable(unit, free);
  }

  count(falls: readonly Fall<CoreSeat>[], target: number, clockOut = false): boolean {
    return this.countFight(falls, target, clockOut);
  }

  /** A call from the first seat to its team mate, as a bot that takes every call. */
  callMate(): void {
    const mate = this.seats[1]!;
    const bot = { hear: () => true } as unknown as Bot;
    this.callTo([{ ...mate, bot }], this.seats[0]!.unit, 'group', null, null);
  }

  due(): readonly CoreSeat[] {
    return this.dueAnswers();
  }

  forget(): void {
    this.dropAnswers();
  }
}

const fall = (fallen: CoreSeat): Fall<CoreSeat> => ({ fallen, by: undefined });

describe('the heroes picked for a team', () => {
  it('are one of each role, then whoever is left, and never the same hero twice', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const team = pickTeam(seeded(seed));
      expect(team).toHaveLength(Math.min(SEATS_PER_TEAM, HERO_IDS.length));
      expect(new Set(team).size).toBe(team.length);
      expect(team.slice(0, 4).map((h) => HERO_DATA[h].role)).toEqual(['bulwark', 'striker', 'mender', 'prowler']);
    }
  });

  it('start with the hero someone chose, who fills their role', () => {
    for (const first of HERO_IDS) {
      const team = pickTeam(seeded(7), first);
      expect(team[0]).toBe(first);
      expect(new Set(team).size).toBe(team.length);
      expect(new Set(team.slice(0, 4).map((h) => HERO_DATA[h].role)).size).toBe(4);
    }
  });

  it('are the same for the same roll', () => {
    expect(pickTeam(seeded(3))).toEqual(pickTeam(seeded(3)));
  });
});

describe('how well a side of bots plays', () => {
  it('is set from a level, and what holds them back goes when the level has none', () => {
    const world = { skill: 0.5 } as BotWorld;
    const ease = { aim: 2, react: 0.3, trigger: 0.5, abilities: 4 };
    playAt(world, { skill: 0.1, ease });
    expect(world.skill).toBe(0.1);
    expect(world.ease).toBe(ease);
    playAt(world, { skill: 0.8 });
    expect(world.skill).toBe(0.8);
    expect('ease' in world).toBe(false);
  });
});

describe('the seats of a match', () => {
  it('are found by their heroes, and a summon is credited to the seat of whoever made it', () => {
    const bench = new Bench();
    const [first, second] = bench.seats as [CoreSeat, CoreSeat];
    expect(bench.seatOf(first.unit.id)).toBe(first);
    expect(bench.creditTo(second.unit.id)).toBe(second);
    expect(bench.creditTo(null)).toBeUndefined();
    expect(bench.creditTo(99999)).toBeUndefined();
    const thrall = bench.sim.addSummon(first.unit, 'thrall', first.unit.pos, 0, { hp: 100, radius: 0.4, height: 1.6, duration: 20 });
    expect(bench.seatOf(thrall.id)).toBeUndefined();
    expect(bench.creditTo(thrall.id)).toBe(first);
  });

  it('keep their tally when their hero is changed for another, and the old hero is gone from the world', () => {
    const bench = new Bench();
    const seat = bench.seats[0]!;
    const old = seat.unit;
    seat.defeats = 3;
    seat.damage = 250;
    bench.sim.events.length = 0;
    bench.change(seat, 'pyromancer', 'female', { alt: 1 });
    expect(seat.hero).toBe('pyromancer');
    expect(seat.body).toBe('female');
    expect(seat.unit).not.toBe(old);
    expect(seat.unit.hero?.heroId).toBe('pyromancer');
    expect(seat.unit.team).toBe(0);
    expect([seat.defeats, seat.damage]).toEqual([3, 250]);
    expect(bench.seatOf(old.id)).toBeUndefined();
    expect(bench.seatOf(seat.unit.id)).toBe(seat);
    expect(bench.sim.units.includes(old)).toBe(false);
    // Told as the hero coming back, so that it runs out of the gate as everyone does.
    expect(bench.sim.events).toContainEqual({ type: 'respawn', unit: seat.unit.id });
  });

  it('know whether a seat already plays a hero, version and set of forms', () => {
    const bench = new Bench();
    const seat = bench.seats[0]!;
    const standard = cleanBuild('warrior', null);
    expect(bench.plays(seat, 'warrior', 'male', standard)).toBe(true);
    expect(bench.plays(seat, 'warrior', 'female', standard)).toBe(false);
    expect(bench.plays(seat, 'cleric', 'male', cleanBuild('cleric', null))).toBe(false);
    const other = { ...standard, [ABILITY_SLOTS[0]!]: 1 } as Build;
    expect(bench.plays(seat, 'warrior', 'male', other)).toBe(false);
  });

  it('may change hero alive at their gate, anywhere where that is free, and anywhere once the match is decided', () => {
    const bench = new Bench();
    const unit = bench.seats[0]!.unit;
    expect(bench.may(unit)).toBe(true);
    const home = { ...unit.pos };
    unit.pos.z = 0;
    unit.pos.x = 0;
    expect(bench.may(unit)).toBe(false);
    expect(bench.may(unit, true)).toBe(true);
    bench.winner = 1;
    expect(bench.may(unit)).toBe(true);
    bench.winner = null;
    // A fallen hero changes as they come back, not before.
    Object.assign(unit.pos, home);
    unit.alive = false;
    expect(bench.may(unit)).toBe(false);
  });
});

describe('the count that decides a plain fight', () => {
  it('gives each fall to the other side, and the match to the first side to reach the target', () => {
    const bench = new Bench();
    const [ours, , theirs] = bench.seats as [CoreSeat, CoreSeat, CoreSeat];
    expect(bench.count([], 3)).toBe(false);
    expect(bench.count([fall(theirs), fall(theirs)], 3)).toBe(true);
    expect(bench.score).toEqual([2, 0]);
    expect(bench.winner).toBeNull();
    expect(bench.count([fall(ours)], 3)).toBe(true);
    expect(bench.score).toEqual([2, 1]);
    expect(bench.count([fall(theirs)], 3)).toBe(true);
    expect(bench.score).toEqual([3, 1]);
    expect(bench.winner).toBe(0);
  });

  it('gives the match to the side ahead when the clock runs out, and to neither if they are level', () => {
    const ahead = new Bench();
    ahead.count([fall(ahead.seats[0]!)], 50);
    expect(ahead.count([], 50, true)).toBe(true);
    expect(ahead.winner).toBe(1);
    const level = new Bench();
    expect(level.count([], 50, true)).toBe(true);
    expect(level.winner).toBe(-1);
  });
});

describe("the bots' answers to a call", () => {
  it('come a moment after the call, once, and are forgotten when a new match starts', () => {
    const bench = new Bench();
    bench.callMate();
    expect(bench.due()).toEqual([]);
    for (let i = 0; i < ticks(REPLY_DELAY); i++) bench.sim.step(new Map());
    expect(bench.due().map((s) => s.index)).toEqual([1]);
    expect(bench.due()).toEqual([]);
    bench.callMate();
    bench.forget();
    for (let i = 0; i < ticks(REPLY_DELAY) + 1; i++) bench.sim.step(new Map());
    expect(bench.due()).toEqual([]);
  });
});
