// The oath meters (oath.ts): what fills them, how they cool, when an oath catches fire and goes out, that a fall
// told as it happens is not counted again when the tally catches up, and where a hero counts as at the objective.

import { describe, expect, it } from 'vitest';
import type { ObjectiveView } from '../../sim/modes/types';
import { emptyTally } from '../../sim/tally';
import type { Unit } from '../../sim/types';
import { OATH, type OathNews, Oaths, type Presence, type Sworn, presence } from './oath';

const sworn = (index = 0, more: Partial<Sworn> = {}): Sworn => ({ index, team: 0, hero: 'warrior', unit: { id: 100 + index, alive: true }, ...emptyTally(), ...more });
const away = (): Presence => 0;

/** Steps the meters for `seconds` in steps of a sixtieth, and gathers what happened. */
const run = (o: Oaths, seats: Sworn[], seconds: number, at: (s: Sworn) => Presence = away, playing = true): OathNews[] => {
  const news: OathNews[] = [];
  for (let t = 0; t < seconds * 60 - 1e-6; t++) news.push(...o.step(1 / 60, seats, at, playing));
  return news;
};

describe('the oath meters', () => {
  it('take what a hero had done before they were first seen as already counted', () => {
    const o = new Oaths();
    const s = sworn(0, { defeats: 9, damage: 20000 });
    run(o, [s], 0.1);
    expect(o.of(0).meter).toBe(0);
  });

  it('fill with defeats, assists, damage, healing and shields given', () => {
    const o = new Oaths();
    const s = sworn();
    run(o, [s], 0.1);
    s.defeats = 1;
    s.assists = 1;
    s.damage = 500;
    s.healing = 600;
    s.shielded = 300;
    run(o, [s], 1 / 60);
    expect(o.of(0).meter).toBeCloseTo(OATH.defeat + OATH.assist + 500 * OATH.damage + 600 * OATH.healing + 300 * OATH.shielded, 5);
  });

  it('fill while at the objective, faster while it is fought over, and not while down', () => {
    const o = new Oaths();
    const s = sworn();
    run(o, [s], 10, () => 1);
    expect(o.of(0).meter).toBeCloseTo(10 * OATH.objective, 3);
    run(o, [s], 10, () => 2);
    expect(o.of(0).meter).toBeCloseTo(10 * OATH.objective + 10 * OATH.contested, 3);
    s.unit.alive = false;
    const before = o.of(0).meter;
    run(o, [s], 1, () => 2);
    expect(o.of(0).meter).toBeCloseTo(before, 6);
  });

  it('stand still while the match does: its opening, and after its end', () => {
    const o = new Oaths();
    const s = sworn();
    run(o, [s], 0.1);
    s.defeats = 3;
    run(o, [s], 5, () => 2, false);
    expect(o.of(0).meter).toBe(0);
  });

  it('hold a moment after the last point, then cool, quicker the hotter they are', () => {
    const o = new Oaths();
    const s = sworn();
    run(o, [s], 0.1);
    s.defeats = 4;
    run(o, [s], OATH.quiet - 0.1);
    const full = OATH.defeat * 4;
    expect(o.of(0).meter).toBeCloseTo(full, 5);
    run(o, [s], 10);
    const after = o.of(0).meter;
    expect(after).toBeLessThan(full);
    // Ten seconds of cooling takes away a share of the meter, whatever it held.
    expect(after / full).toBeCloseTo(Math.exp(-OATH.cool * (10 - 0.1)), 2);
  });

  it('catch fire when full, burn on while hot, and go out once cooled', () => {
    const o = new Oaths();
    const s = sworn();
    run(o, [s], 0.1);
    s.defeats = 7;
    const lit = run(o, [s], 1 / 60);
    expect(lit).toEqual([{ type: 'lit', seat: 0, again: false }]);
    expect(o.lit(0)).toBe(true);
    expect(o.of(0).meter).toBe(OATH.full);
    // Left alone, it burns for a while and then goes out.
    const left = Math.log(OATH.full / OATH.outBelow) / OATH.cool + OATH.quiet;
    expect(run(o, [s], left - 2)).toEqual([]);
    expect(run(o, [s], 3)).toEqual([{ type: 'out', seat: 0, fell: false }]);
    expect(o.of(0).burned).toBeGreaterThan(left - 1);
    // Lit again later, it is told as again.
    s.defeats = 14;
    expect(run(o, [s], 1 / 60)).toEqual([{ type: 'lit', seat: 0, again: true }]);
    expect(o.of(0).times).toBe(2);
  });

  it('go out at a fall and keep only embers, and do not count that fall again when the tally catches up', () => {
    const o = new Oaths();
    const s = sworn();
    run(o, [s], 0.1);
    s.defeats = 7;
    run(o, [s], 1 / 60);
    expect(o.lit(0)).toBe(true);
    // Told the moment it happens, before the tally has it (as online).
    expect(o.fell(s)).toEqual({ type: 'out', seat: 0, fell: true });
    expect(o.of(0).meter).toBeCloseTo(OATH.full * OATH.keptOnFall, 5);
    s.falls = 1;
    s.unit.alive = false;
    expect(run(o, [s], 1)).toEqual([]);
    expect(o.of(0).meter).toBeCloseTo(OATH.full * OATH.keptOnFall, 5);
  });

  it('put out a fall the tally tells of that was not told as it happened', () => {
    const o = new Oaths();
    const s = sworn();
    run(o, [s], 0.1);
    s.defeats = 7;
    run(o, [s], 1 / 60);
    s.falls = 1;
    expect(run(o, [s], 1 / 60)).toEqual([{ type: 'out', seat: 0, fell: true }]);
  });

  it('cannot catch fire while down', () => {
    const o = new Oaths();
    const s = sworn();
    run(o, [s], 0.1);
    s.unit.alive = false;
    s.defeats = 7;
    expect(run(o, [s], 1 / 60)).toEqual([]);
    s.unit.alive = true;
    expect(run(o, [s], 1 / 60)).toEqual([{ type: 'lit', seat: 0, again: false }]);
  });

  it('start again for a seat whose hero changes, and for a new match on the same seats', () => {
    const o = new Oaths();
    const s = sworn();
    run(o, [s], 0.1);
    s.defeats = 5;
    run(o, [s], 1 / 60);
    expect(o.of(0).meter).toBeGreaterThan(0);
    s.hero = 'cleric';
    run(o, [s], 1 / 60);
    expect(o.of(0).meter).toBe(0);
    // The tallies go back to nothing: nothing is gained or lost by it, and the next defeat counts.
    s.defeats = 0;
    s.damage = 0;
    run(o, [s], 1 / 60);
    s.defeats = 1;
    run(o, [s], 1 / 60);
    expect(o.of(0).meter).toBeCloseTo(OATH.defeat, 5);
  });

  it('keep each seat apart, and forget them all for a new match', () => {
    const o = new Oaths();
    const a = sworn(0), b = sworn(1, { team: 1 });
    run(o, [a, b], 0.1);
    a.defeats = 7;
    expect(run(o, [a, b], 1 / 60)).toEqual([{ type: 'lit', seat: 0, again: false }]);
    expect(o.lit(1)).toBe(false);
    o.reset();
    expect(o.lit(0)).toBe(false);
    expect(o.of(0).meter).toBe(0);
  });
});

describe('standing at the objective', () => {
  const unit = (x: number, z: number, more: Partial<Unit> = {}): Unit => ({ id: 1, team: 0, alive: true, removed: false, hero: {}, pos: { x, y: 0, z }, ...more }) as unknown as Unit;
  const ring = (more = {}) => ({ pos: { x: 0, y: 0, z: 0 }, radius: 5, owner: -1, progress: 0, leader: -1, contested: false, inside: [0, 0] as [number, number], ...more });
  const view = (more: Partial<ObjectiveView>): ObjectiveView => ({ mode: 'stronghold', phase: 'hold', score: [0, 0], target: 100, ring: null, cart: null, clock: -1, overtime: false, matchClock: 1000, winner: null, ...more });

  it('counts a hero in the ring, and fought over when both teams are in it', () => {
    expect(presence(view({ ring: ring() }), unit(1, 1))).toBe(1);
    expect(presence(view({ ring: ring({ contested: true }) }), unit(1, 1))).toBe(2);
    expect(presence(view({ ring: ring() }), unit(9, 0))).toBe(0);
    // Not a hero high above it on a roof, nor one who is down.
    expect(presence(view({ ring: ring() }), unit(1, 1, { pos: { x: 1, y: 6, z: 1 } }))).toBe(0);
    expect(presence(view({ ring: ring() }), unit(1, 1, { alive: false }))).toBe(0);
  });

  it('counts a hero at the cart while it is out, and at any of the signal fires', () => {
    const cart = { pos: { x: 10, y: 0, z: 0 }, yaw: 0, pitch: 0, team: 0, along: 5, length: 100, pushers: 1, blocked: false, rolling: 1 as const };
    expect(presence(view({ mode: 'emberRun', phase: 'march', cart }), unit(12, 0))).toBe(1);
    expect(presence(view({ mode: 'emberRun', phase: 'march', cart: { ...cart, blocked: true } }), unit(12, 0))).toBe(2);
    expect(presence(view({ mode: 'emberRun', phase: 'march', cart }), unit(20, 0))).toBe(0);
    const fires = [ring({ pos: { x: 0, y: 0, z: 0 } }), ring({ pos: { x: 30, y: 0, z: 0 }, contested: true })];
    expect(presence(view({ mode: 'signalFires', fires }), unit(31, 0))).toBe(2);
    expect(presence(view({ mode: 'signalFires', fires }), unit(15, 0))).toBe(0);
  });

  it('counts nobody between rounds, once the match is won, or where there is no objective', () => {
    expect(presence(view({ phase: 'rest', ring: ring() }), unit(1, 1))).toBe(0);
    expect(presence(view({ ring: ring(), winner: 0 }), unit(1, 1))).toBe(0);
    expect(presence(null, unit(1, 1))).toBe(0);
  });
});
