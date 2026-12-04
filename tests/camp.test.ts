// Ember Run's forward camp on every match map: each place a hero comes back at is clear ground to stand on, by the
// shrine, and out of the cart's way.

import { beforeAll, describe, expect, it } from 'vitest';
import { MATCH_MAPS } from '../src/sim/maps';
import { CART_SOLID, EMBER_RUN, Road, campOn } from '../src/sim/modes';
import { initPhysics } from '../src/sim/physics';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

/** Half the cart's length, from its middle to the end of its body. */
const HALF_CART = (CART_SOLID[0]!.shape === 'box' ? CART_SOLID[0]!.half.z : 1.25) + 0.1;

describe("Ember Run's forward camp", () => {
  for (const map of Object.values(MATCH_MAPS)) {
    it(`stands every hero of either team on clear ground by the shrine on ${map.name}`, () => {
      const def = map.objective!;
      const m = new Match(map);
      for (const team of [0, 1]) {
        const road = new Road(def.tracks[team as 0 | 1]);
        const count = map.spawns.filter((s) => s.team === team).length;
        const spots = campOn(road, count);
        expect(spots).toHaveLength(count);
        // Far enough apart that nobody comes back inside anyone else.
        for (let i = 0; i < spots.length; i++) {
          for (let j = i + 1; j < spots.length; j++) {
            expect(Math.hypot(spots[i]!.pos.x - spots[j]!.pos.x, spots[i]!.pos.z - spots[j]!.pos.z)).toBeGreaterThan(1.2);
          }
        }
        // Out of the way of the cart at the furthest back it can be with the camp open.
        const cart = road.at(road.length * EMBER_RUN.campCloses).pos;
        const shrine = def.point.pos;
        for (const spot of spots) {
          expect(Math.hypot(spot.pos.x - cart.x, spot.pos.z - cart.z)).toBeGreaterThan(HALF_CART + 6);
          expect(Math.hypot(spot.pos.x - shrine.x, spot.pos.z - shrine.z)).toBeLessThan(9);
        }
        // The two teams' camps are mirror images, as the maps are.
        if (team === 1) {
          const south = campOn(new Road(def.tracks[0]), count);
          spots.forEach((spot, i) => {
            expect(spot.pos.x).toBeCloseTo(south[i]!.pos.x, 5);
            expect(spot.pos.z).toBeCloseTo(-south[i]!.pos.z, 5);
          });
        }
        const heroes = spots.map((spot) => {
          const u = m.add('warrior', team, spot.pos.x, spot.pos.z);
          m.place(u, spot.pos.x, spot.pos.z, spot.pos.y + 0.02);
          return u;
        });
        m.run(1);
        heroes.forEach((u, i) => {
          const spot = spots[i]!;
          expect(u.grounded, `${map.name} team ${team} place ${i} stands on the ground`).toBe(true);
          expect(Math.hypot(u.pos.x - spot.pos.x, u.pos.z - spot.pos.z), `${map.name} team ${team} place ${i} stays put`).toBeLessThan(0.2);
          expect(Math.abs(u.pos.y - spot.pos.y), `${map.name} team ${team} place ${i} is at the road's height`).toBeLessThan(0.3);
        });
      }
    });
  }
});
