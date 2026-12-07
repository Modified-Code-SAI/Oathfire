// Bots finding their way up a stair that stands proud of the floor beside it.

import { beforeAll, describe, expect, it } from 'vitest';
import type { MapDef } from '../../src/sim/map';
import { block, slope } from '../../src/sim/maps/kit';
import { initPhysics } from '../../src/sim/physics';
import { type V3, v3 } from '../../src/sim/vec';
import { ARENA } from '../../tests/arena';
import { Match } from '../../tests/helpers';
import { Bot, type BotWorld } from '../../src/sim/bots/brain';
import { NavGrid } from '../../src/sim/bots/nav';
import type { BotObjective } from '../../src/sim/bots/objective';
import { seeded } from './harness';

beforeAll(async () => {
  await initPhysics();
});

/**
 * A raised floor 2.4 m up, as high as a river walk below a town square, and a stair 2 m wide up to it from
 * the ground, running from z 16.5 up to z 10 between x 18 and 20. Its east side is open to the ground
 * beside it and lies on a whole metre, as the walking map's points do.
 */
const TOP = 2.4;
const STAIR_YARD: MapDef = {
  ...ARENA,
  id: 'stair-yard',
  pieces: [...ARENA.pieces, block(8, 18, 0, TOP, 4, 10, 'stone', 'slab'), slope(19, TOP, 10, 19, 0, 16.5, 2)],
};

let nav: NavGrid;
beforeAll(() => {
  nav = NavGrid.build(new Match(STAIR_YARD).sim.collision, STAIR_YARD);
});

/**
 * Seconds a lone warrior bot takes to walk from `from` to within `radius` of `to`, or -1 if it has not got
 * there in `limit` seconds. Nobody else is about, so nothing but the way itself holds it up.
 */
const walk = (from: V3, to: V3, radius: number, limit: number): number => {
  const m = new Match(STAIR_YARD);
  const objective: BotObjective = { goal: () => ({ pos: to, radius }), flanks: [[], []], flankChance: () => 0 };
  const world: BotWorld = { sim: m.sim, nav, rng: seeded(3), skill: 0.5, objective };
  const u = m.add('warrior', 0, from.x, from.z);
  m.place(u, from.x, from.z, from.y + 0.05);
  const bot = new Bot(world, u);
  for (let i = 0; i < limit * 60; i++) {
    m.ticks(1, [[u, bot.think()] as const]);
    if (Math.hypot(u.pos.x - to.x, u.pos.z - to.z) < radius + 0.5 && Math.abs(u.pos.y - to.y) < 1) return i / 60;
  }
  return -1;
};

describe('finding the way', () => {
  it('counts the open side of a stair as the stair, a step in from its edge, not the floor beside it', () => {
    // Points on the ground and on the stair; the arena's lid, far overhead, has its own.
    const at = (x: number, z: number) => nav.nodes.filter((n) => Math.round(n.x) === x && Math.round(n.z) === z && n.y < 5);
    const onSide = at(20, 13).filter((n) => n.y > 0.5);
    expect(onSide.length).toBe(1);
    expect(onSide[0]!.x).toBeLessThan(19.7);
    // The ground beside it, and the middle of the stair, stay where the grid puts them.
    expect(at(21, 13).map((n) => n.x)).toEqual([21]);
    expect(at(19, 13).map((n) => n.x)).toEqual([19]);
  });

  it('goes up a stair from the ground beside it, rather than pacing to and fro below it', () => {
    // Bots used to stand beside the stair's upper half and pace below it for good. Now about five seconds.
    for (const z of [12, 13, 14, 15]) {
      expect(walk(v3(21, 0, z), v3(12, TOP, 7), 2, 12), `from beside the stair at z ${z}`).toBeGreaterThan(0);
    }
  });
});
