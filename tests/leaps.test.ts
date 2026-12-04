// Aimed leaps: the warrior's Avalanche and the druid's Bounding Cat come down on the spot the player aimed at.
// Their arc used to be the low one that lands there in the leap's time whatever stood in the way, so a parapet,
// a low wall, a prop or an arch on the way stopped the hero short, by 2.4 to 16 m at the places below. Now a
// higher arc is used over such things, or a flatter one under an arch, and on open ground the low one as before.
// The druid's Reeling Vine throws the enemy it catches onto the spot in front of him the same way.

import { beforeAll, describe, expect, it } from 'vitest';
import { DRUID, WARRIOR } from '../src/sim/data';
import { MATCH_MAPS } from '../src/sim/maps';
import { initPhysics } from '../src/sim/physics';
import { BTN } from '../src/sim/types';
import { clamp, v3 } from '../src/sim/vec';
import { ARENA } from './arena';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

const LEAPS = {
  avalanche: { hero: 'warrior', build: { ult: 0 }, btn: BTN.ULT, spec: WARRIOR.avalanche },
  boundingCat: { hero: 'druid', build: { f: 2 }, btn: BTN.F, spec: DRUID.boundingCat },
} as const;
type LeapName = keyof typeof LEAPS;

/**
 * Leaps from (x, y, z) on the map, looking `yaw` and `pitch`. Returns how far across the ground from the aimed
 * spot the hero came down, the ticks spent in the air, and the leap's own time in the air for that distance.
 */
const leap = (name: LeapName, m: Match, at: readonly [number, number, number], yaw: number, pitch: number): { miss: number; air: number; plain: number } => {
  const L = LEAPS[name];
  const [x, y, z] = at;
  const u = m.add(L.hero, 0, x, z, undefined, L.build);
  m.place(u, x, z, y);
  m.ready();
  m.face(u, yaw, pitch);
  m.run(0.05);
  const target = m.sim.aimLandingPoint(u, L.spec.range, L.spec.climb, L.spec.ledgeInset)!;
  expect(target).not.toBeNull();
  const flat = Math.hypot(target.x - u.pos.x, target.z - u.pos.z);
  const plain = L.spec.leapTimeMin + (L.spec.leapTimeMax - L.spec.leapTimeMin) * clamp(flat / L.spec.range, 0, 1);
  u.hero!.ult = 100;
  u.hero!.cooldown.f = 0;
  m.tap(u, L.btn);
  let air = 0;
  for (let k = 0; k < 300; k++) {
    m.ticks(1);
    if (!u.grounded) air++;
    else if (air > 0) break;
  }
  expect(air).toBeGreaterThan(0);
  expect(u.grounded).toBe(true);
  return { miss: Math.hypot(u.pos.x - target.x, u.pos.z - target.z), air, plain };
};

/** Places where the low arc came down short: map, where the hero stands, and where they look (yaw, pitch). */
const SHORT: [LeapName, string, [number, number, number], number, number][] = [
  ['avalanche', 'vowbridge', [14.3721, 5.6297, 29.3024], 0.02965, -0.08125],
  ['avalanche', 'bellgarth', [-3.1287, 9.73, 7.4107], 5.61814, -0.25918],
  ['avalanche', 'bellgarth', [-17.2776, 0.3451, -39.2375], 1.53784, -0.35483],
  ['avalanche', 'bellgarth', [-4.803, 3.03, -31.7846], 1.12939, -0.4539],
  ['avalanche', 'bellgarth', [-3.8807, 0.03, 42.3787], 0.74167, -0.17505],
  ['avalanche', 'bellgarth', [-17.7105, 3.6563, 20.4079], 3.27017, -0.13196],
  ['avalanche', 'harrowmill', [13.5902, 10.4274, 15.3725], 6.15429, -0.09812],
  ['avalanche', 'harrowmill', [18.4333, 3.43, 6.9477], 5.36505, -0.36611],
  ['avalanche', 'harrowmill', [22.2983, 0.03, 9.034], 1.14238, -0.23041],
  ['avalanche', 'harrowmill', [13.7396, 2.63, 9.4174], 4.97067, -0.17457],
  ['boundingCat', 'vowbridge', [-13.845, 11.03, 20.5573], 4.00411, -0.19562],
  ['boundingCat', 'vowbridge', [-8.7334, 8.0299, 47.2069], 4.23126, -0.30798],
  ['boundingCat', 'vowbridge', [7.0641, 12.63, 18.6312], 2.49406, -0.27084],
  ['boundingCat', 'vowbridge', [-15.8924, 12.43, 13.2017], 3.20858, -0.24367],
  ['boundingCat', 'vowbridge', [0.1292, 8.03, -55.2885], 1.31263, -0.06482],
  ['boundingCat', 'bellgarth', [-16.2166, 0.03, -44.2214], 4.72678, -0.05914],
  ['boundingCat', 'bellgarth', [14.399, 3.03, 24.3225], 1.02602, -0.30266],
  ['boundingCat', 'bellgarth', [-12.6233, 9.0328, 27.5474], 5.41702, -0.10958],
  ['boundingCat', 'bellgarth', [-5.1777, 0.03, -48.9509], 3.53056, -0.11975],
  ['boundingCat', 'bellgarth', [-18.7207, 3.03, 30.5726], 4.4525, -0.0847],
  ['boundingCat', 'bellgarth', [12.5258, 9.73, -6.484], 1.92085, -0.19319],
  ['boundingCat', 'harrowmill', [24.1871, 2.73, 21.5068], 2.84182, -0.05208],
];

describe('aimed leaps', () => {
  it('come down where aimed, over or under what is in the way', () => {
    for (const [name, map, at, yaw, pitch] of SHORT) {
      const { miss } = leap(name, new Match(MATCH_MAPS[map]!), at, yaw, pitch);
      expect(miss, `${name} on ${map} from ${at.join(', ')}`).toBeLessThan(0.5);
    }
  });

  it('keep their low, quick arc on open ground', () => {
    for (const name of Object.keys(LEAPS) as LeapName[]) {
      const { miss, air, plain } = leap(name, new Match(ARENA), [0, 0.02, 0], 0, -0.3);
      expect(miss, name).toBeLessThan(0.1);
      // A tick or two either way for leaving and touching down; the next higher arc is six or more ticks longer.
      expect(Math.abs(air - plain * 60), name).toBeLessThanOrEqual(3);
    }
  });
});

/**
 * A druid at `from` catches an enemy warrior at `at` with Reeling Vine. Returns how far across the ground from
 * the spot 2 m in front of the druid the enemy first came down.
 */
const reel = (map: string, from: [number, number, number], at: [number, number, number]): number => {
  const m = new Match(MATCH_MAPS[map]!);
  const d = m.add('druid', 0, from[0], from[2], undefined, { q: 2 });
  const e = m.add('warrior', 1, at[0], at[2]);
  m.place(d, from[0], from[2], from[1]);
  m.place(e, at[0], at[2], at[1]);
  m.ready();
  const eye = m.sim.eye(d), c = m.sim.center(e);
  m.face(d, Math.atan2(eye.x - c.x, eye.z - c.z), Math.atan2(c.y - eye.y, Math.hypot(c.x - eye.x, c.z - eye.z)));
  m.ticks(2);
  const flat = Math.hypot(d.pos.x - e.pos.x, d.pos.z - e.pos.z);
  const share = (flat - DRUID.reelingVine.stopShort) / flat;
  const spot = v3(e.pos.x + (d.pos.x - e.pos.x) * share, d.pos.y, e.pos.z + (d.pos.z - e.pos.z) * share);
  m.clear();
  m.tap(d, BTN.Q);
  expect(m.events.some((ev) => ev.type === 'knock' && ev.unit === e.id)).toBe(true);
  let air = 0;
  for (let k = 0; k < 240; k++) {
    m.ticks(1);
    if (!e.grounded) air++;
    else if (air > 0) break;
  }
  expect(air).toBeGreaterThan(0);
  expect(e.grounded).toBe(true);
  return Math.hypot(e.pos.x - spot.x, e.pos.z - spot.z);
};

/** Pulls that stopped short or flew past: map, where the druid stands, where the enemy stands. */
const PULLS: [string, [number, number, number], [number, number, number], string][] = [
  ['vowbridge', [-1.38, 8.03, 6.53], [-14.814, 11.03, 4.28], 'down off a ledge 3 m up'],
  ['bellgarth', [16.284, 3.905, -19.745], [9.807, 9.73, -4.496], 'down off a roof 6 m up'],
  ['harrowmill', [10.491, 1.23, 34.556], [4.003, 6.788, 28.73], 'down off a roof, not past the druid'],
  ['vowbridge', [8.119, 8.03, -4.015], [4.244, 13.63, -9.466], 'down off the gatehouse, not past the druid'],
  ['bellgarth', [-1.977, 6.03, -13.891], [-7.726, 3.03, -14.81], 'up onto a ledge 3 m up'],
  ['bellgarth', [19.98, 7.13, -8.309], [10.431, 3.03, -22.058], 'up onto a roof 4 m up'],
  ['harrowmill', [1.268, 0.03, -1.541], [-6.573, 0.03, -8.493], 'over a low wall'],
  ['bellgarth', [7.612, 0.03, 40.689], [10.233, 0.03, 51.676], 'over a low wall'],
];

describe('Reeling Vine', () => {
  it('hauls the enemy all the way in, over walls and edges, and from rooftops', () => {
    for (const [map, from, at, what] of PULLS) expect(reel(map, from, at), `${map}: ${what}`).toBeLessThan(1);
  });
});
