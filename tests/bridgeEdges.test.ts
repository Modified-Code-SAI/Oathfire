// Vowbridge's river takes whoever falls into it, so the deck is walled wherever a plain run could go off it. Three
// places were open: the forecourt's stair rose past the parapet beside it, the deck's edge at the head of the river
// walk's far stair had no parapet, and nor had the end of the landing by the square. A hero holding one direction
// at any of them, with no jump and no ability, went into the water. Each is walked here from many spots, every way.

import { beforeAll, describe, expect, it } from 'vitest';
import { MATCH_MAPS } from '../src/sim/maps';
import { initPhysics } from '../src/sim/physics';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

const BRIDGE = MATCH_MAPS.vowbridge!;
const DECK = 8;
/** The eight ways a hero can hold the keys, as headings. */
const WAYS = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => (i * Math.PI) / 4);

/**
 * Stands a hero at each spot in turn, at both ends of the bridge, and holds each way for two seconds. The spots
 * of the holds that ended in the river, as text; none if the place is safe.
 */
const drowned = (spots: readonly (readonly [number, number, number])[]): string[] => {
  // No gate fires: the far end's spots are by the other team's gate, which burns a hero who stands there.
  const match = new Match({ ...BRIDGE, wards: [] });
  const hero = match.add('warrior', 0, 0, 60);
  const lost: string[] = [];
  for (const end of [1, -1]) {
    for (const [x, y, z] of spots) {
      for (const way of WAYS) {
        match.place(hero, x, end * z, y + 0.02);
        hero.hp = hero.maxHp;
        match.face(hero, way);
        match.ticks(2);
        match.hold(hero, { moveZ: 1 });
        match.run(2);
        match.release(hero);
        if (!hero.alive) {
          lost.push(`(${x}, ${y}, ${end * z}) heading ${way.toFixed(2)}`);
          // Back on their feet for the next hold.
          match.run(8);
        }
      }
    }
  }
  return lost;
};

describe("Vowbridge's deck", () => {
  it('keeps a hero on the stair from the forecourt to the wall walk, all the way up its river side', () => {
    // The stair climbs from the deck at z 51 to the wall walk at z 44, three metres up, from x -15.5 to -12.5.
    const spots: [number, number, number][] = [];
    for (let z = 44.5; z <= 51; z += 0.5) {
      const up = DECK + (3 * (51 - z)) / 7;
      for (const x of [-15.1, -14.5, -13.5, -12.9]) spots.push([x, up, z]);
    }
    expect(drowned(spots)).toEqual([]);
  });

  it('keeps a hero who runs across the forecourt to the head of the river stair', () => {
    const spots: [number, number, number][] = [];
    for (const x of [10.5, 11.5, 12.5, 13.5, 14.3, 15.1]) for (const z of [44.9, 45.5, 46.5, 47.9]) spots.push([x, DECK, z]);
    expect(drowned(spots)).toEqual([]);
  });

  it('keeps a hero who runs off the landing by the square', () => {
    const spots: [number, number, number][] = [];
    for (const x of [11, 12.3, 12.9, 13.5]) for (const z of [5.5, 6, 6.6, 7]) spots.push([x, DECK, z]);
    expect(drowned(spots)).toEqual([]);
  });
});
