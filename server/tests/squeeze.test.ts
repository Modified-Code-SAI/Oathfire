// Gaps that catch a hero's shoulders (`tools/maps/squeeze.ts`): the finder finds one where one is built, and the
// one it found on Vowbridge, between a statue's plinth and a market stall's awning, has not come back.

import { beforeAll, describe, expect, it } from 'vitest';
import { type MapDef, box } from '../../src/sim/map';
import { MATCH_MAPS } from '../../src/sim/maps';
import { initPhysics } from '../../src/sim/physics';
import { v3 } from '../../src/sim/vec';
import { ARENA } from '../../tests/arena';
import { squeezes } from '../../tools/maps/squeeze';

beforeAll(async () => {
  await initPhysics();
});

describe('gaps that catch the shoulders', () => {
  it('finds a gap legs fit through and a body does not, between a plinth and an awning', () => {
    // Vowbridge's stall as it stood: its awning's corner 79 cm from the plinth's, a body being 80 across.
    const built: MapDef = {
      ...ARENA,
      id: 'test-bar',
      pieces: [
        ...ARENA.pieces,
        box(v3(6.5, 1.1, 5.5), v3(0.6, 1.1, 0.6), 'stone', 'plinth'),
        box(v3(8.93, 0.54, 7.71), v3(1.23, 0.54, 0.6), 'wood', 'crate'),
        box(v3(8.8, 1.66, 7.85), v3(1.46, 0.24, 1), 'wood', 'crate'),
      ],
    };
    const bars = squeezes(built, { minX: 3, maxX: 13, minZ: 2, maxZ: 12 }).filter((f) => f.kind === 'bar');
    expect(bars.length).toBe(1);
    const [a, b] = bars[0]!.sides!;
    // One side of it against the plinth's north face, the other past its east corner, a step apart.
    for (const [x, z] of [a, b]) expect(Math.hypot(x - 7.2, z - 6.5)).toBeLessThan(0.5);
    // Moved as the real one was, 90 cm along the wall, there is none.
    const moved: MapDef = { ...built, pieces: [...built.pieces.slice(0, -2), box(v3(9.83, 0.54, 7.71), v3(1.23, 0.54, 0.6), 'wood', 'crate'), box(v3(9.7, 1.66, 7.85), v3(1.46, 0.24, 1), 'wood', 'crate')] };
    expect(squeezes(moved, { minX: 3, maxX: 13, minZ: 2, maxZ: 12 }).filter((f) => f.kind === 'bar')).toEqual([]);
  });

  it("has none round Vowbridge's stalls and plinths, at either end of the square or by the market", () => {
    const map = MATCH_MAPS.vowbridge!;
    for (const area of [
      { minX: 4, maxX: 12.5, minZ: 3, maxZ: 10 },
      { minX: 4, maxX: 12.5, minZ: -10, maxZ: -3 },
      { minX: -11, maxX: 12, minZ: 23.5, maxZ: 29 },
      { minX: -11, maxX: 12, minZ: -29, maxZ: -23.5 },
    ]) {
      expect(squeezes(map, area).filter((f) => f.kind === 'bar'), JSON.stringify(area)).toEqual([]);
    }
  });
});
