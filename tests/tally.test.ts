// The scoreboard's tally: defeats, assists, falls, damage, healing and shielding, counted from the rules' events.

import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_RATE } from '../src/sim/data';
import { initPhysics } from '../src/sim/physics';
import { type Counted, SCORING, Scorekeeper, type Tally, TALLY_KEYS, emptyTally, packTally, unpackTally } from '../src/sim/tally';
import type { SimEvent } from '../src/sim/types';
import { v3 } from '../src/sim/vec';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

interface Hero extends Counted {
  name: string;
}

/** Two teams of heroes on units 1 to 4 (team 0: 1 and 2, team 1: 3 and 4), and unit 9 summoned by hero 1. */
const bench = () => {
  const heroes = new Map<number, Hero>();
  for (const [unit, team] of [[1, 0], [2, 0], [3, 1], [4, 1]] as const) heroes.set(unit, { name: `h${unit}`, team, ...emptyTally() });
  const keeper = new Scorekeeper<Hero>(
    (unit) => heroes.get(unit),
    (unit) => (unit === null ? undefined : heroes.get(unit === 9 ? 1 : unit)),
  );
  const h = (unit: number): Hero => heroes.get(unit)!;
  return { keeper, h };
};

const at = v3();
const hit = (source: number, target: number, amount: number, extra: Partial<Extract<SimEvent, { type: 'damage' }>> = {}): SimEvent => ({
  type: 'damage', target, source, amount, absorbed: 0, pos: at, ability: 'test', killed: false, ...extra,
});
const heal = (source: number, target: number, amount: number): SimEvent => ({ type: 'heal', target, source, amount, ability: 'test' });
const shield = (source: number, target: number): SimEvent => ({ type: 'shield', target, source, amount: 100, duration: 4, ability: 'test' });
const death = (unit: number, killer: number | null): SimEvent => ({ type: 'death', unit, pos: at, killer });
const numbers = (t: Tally): number[] => TALLY_KEYS.map((k) => t[k]);

describe('the tally', () => {
  it('counts damage done to the other team, and healing done to your own', () => {
    const { keeper, h } = bench();
    keeper.take([hit(1, 3, 80), hit(1, 2, 50), hit(3, 1, 40), heal(2, 1, 30), heal(2, 2, 10)], 1);
    expect(h(1).damage).toBe(80);
    expect(h(3).damage).toBe(40);
    // Healing counts, the healer's own included.
    expect(h(2).healing).toBe(40);
    expect(h(2).damage).toBe(0);
  });

  it('credits a summoned unit\'s work to whoever summoned it', () => {
    const { keeper, h } = bench();
    keeper.take([hit(9, 3, 60), death(3, 9)], 1);
    expect(h(1).damage).toBe(60);
    expect(h(1).defeats).toBe(1);
    expect(h(3).falls).toBe(1);
  });

  it('counts shielding as the shield soaks up damage, for whoever gave the shield', () => {
    const { keeper, h } = bench();
    keeper.take([shield(2, 1), hit(3, 1, 90, { absorbed: 70, soaked: [{ source: 2, amount: 50 }, { source: 1, amount: 20 }] })], 1);
    expect(h(2).shielded).toBe(50);
    expect(h(1).shielded).toBe(20);
    // The hit counts in full as damage done, shield and all.
    expect(h(3).damage).toBe(90);
  });

  it('gives an assist to whoever hurt the fallen hero lately, and to whoever helped the one who defeated them', () => {
    const { keeper, h } = bench();
    const window = SCORING.assistWindow * TICK_RATE;
    // Hero 2 hurts hero 3, and hero 1 lands the defeat as long after as still counts.
    keeper.take([hit(2, 3, 30)], 100);
    keeper.take([hit(1, 3, 500), death(3, 1)], 100 + window);
    expect(numbers(h(1))).toEqual([1, 0, 0, 500, 0, 0]);
    expect(h(2).assists).toBe(1);
    expect(h(3).falls).toBe(1);

    // Too long ago counts for nothing; healing the hero who lands the defeat counts.
    keeper.take([hit(2, 4, 30)], 1000);
    keeper.take([heal(2, 1, 25)], 1000 + window);
    keeper.take([hit(1, 4, 500), death(4, 1)], 1001 + window);
    expect(h(2).assists).toBe(2);
    expect(h(1).assists).toBe(0);

    // Shielding the one who lands it counts too, and nobody gets two for one defeat.
    keeper.take([shield(2, 1), hit(2, 3, 10)], 2000);
    keeper.take([hit(1, 3, 500), death(3, 1)], 2001);
    expect(h(2).assists).toBe(3);
  });

  it('gives no defeat for a fall nobody caused, or a hero of your own team', () => {
    const { keeper, h } = bench();
    const falls = keeper.take([hit(3, 1, 20), death(1, null), death(2, 1)], 5);
    expect(falls.map((f) => [f.fallen.name, f.by?.name])).toEqual([['h1', undefined], ['h2', undefined]]);
    expect(h(1).defeats).toBe(0);
    // Hurting a hero who then falls off the map is still an assist.
    expect(h(3).assists).toBe(1);
    expect(h(3).defeats).toBe(0);
  });

  it('travels as whole numbers, and reads a shorter list from an older server', () => {
    const t = { ...emptyTally(), defeats: 3, damage: 1234.6, shielded: 9 };
    expect(packTally(t)).toEqual([3, 0, 0, 1235, 0, 9]);
    const read = emptyTally();
    unpackTally(read, [2, 5]);
    expect(numbers(read)).toEqual([2, 5, 0, 0, 0, 0]);
  });

  it('is fed by the rules: a shield that soaks a hit says whose it was', () => {
    const m = new Match();
    const cleric = m.add('cleric', 0, 0, 4);
    const warrior = m.add('warrior', 0, 1, 4);
    const foe = m.add('pyromancer', 1, 0, -4);
    m.ready();
    m.sim.addShield(warrior, 100, 5, cleric, 'testWard');
    m.sim.damage(warrior, 160, foe, 'test', warrior.pos);
    m.flush();
    const hitEv = m.events.find((e): e is Extract<SimEvent, { type: 'damage' }> => e.type === 'damage')!;
    expect(hitEv.absorbed).toBe(100);
    expect(hitEv.soaked).toEqual([{ source: cleric.id, amount: 100 }]);

    const seats = new Map([cleric, warrior, foe].map((u) => [u.id, { team: u.team, ...emptyTally() }]));
    const keeper = new Scorekeeper((unit) => seats.get(unit), (unit) => (unit === null ? undefined : seats.get(unit)));
    keeper.take(m.events, m.sim.tick);
    expect(seats.get(cleric.id)!.shielded).toBe(100);
    expect(seats.get(foe.id)!.damage).toBe(160);
  });
});
