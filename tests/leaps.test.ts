// Aimed leaps: the warrior's Avalanche and the druid's Bounding Cat come down on the spot the player aimed at.
// Their arc used to be the low one that lands there in the leap's time whatever stood in the way, so a parapet,
// a low wall, a prop or an arch on the way stopped the hero short, by 2.4 to 16 m at the places below. Now a
// higher arc is used over such things, or a flatter one under an arch, and on open ground the low one as before.

import { beforeAll, describe, expect, it } from 'vitest';
import { DRUID, WARRIOR } from '../src/sim/data';
import { MATCH_MAPS } from '../src/sim/maps';
import { initPhysics } from '../src/sim/physics';
import { BTN } from '../src/sim/types';
import { clamp } from '../src/sim/vec';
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
