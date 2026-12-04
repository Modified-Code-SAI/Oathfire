// Bots finding their way about the match maps: up stairs that stand proud of the floor beside them.

import { beforeAll, describe, expect, it } from 'vitest';
import type { MapDef } from '../../src/sim/map';
import { MATCH_MAPS } from '../../src/sim/maps';
import { initPhysics } from '../../src/sim/physics';
import { type V3, v3 } from '../../src/sim/vec';
import { Match } from '../../tests/helpers';
import { Bot, type BotWorld } from '../bots/brain';
import { NavGrid } from '../bots/nav';
import type { BotObjective } from '../bots/objective';
import { seeded } from './harness';

beforeAll(async () => {
  await initPhysics();
});

const navs = new Map<string, NavGrid>();

/**
 * Seconds a lone warrior bot takes to walk from (x, y, z) on `map` to within `radius` of `to`, or -1 if it
 * has not got there in `limit` seconds. Nobody else is about, so nothing but the way itself holds it up.
 */
const walk = (map: MapDef, from: V3, to: V3, radius: number, limit: number): number => {
  const m = new Match(map);
  let nav = navs.get(map.id);
  if (!nav) navs.set(map.id, (nav = NavGrid.build(m.sim.collision, map)));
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
    // Vowbridge: the stair from the river walk up into the square runs from x 12 to 14, with the walk's
    // boards going on beside it to x 16. Its open side is on a whole metre, as the walking map's points are.
    const map = MATCH_MAPS.vowbridge!;
    const m = new Match(map);
    const nav = NavGrid.build(m.sim.collision, map);
    const onSide = nav.nodes.filter((n) => Math.round(n.x) === 14 && Math.round(n.z) === 11 && n.y > 6);
    expect(onSide.length).toBe(1);
    expect(onSide[0]!.x).toBeLessThan(13.7);
    // The boards beside it, and the middle of the stair, stay where the grid puts them.
    const beside = nav.nodes.filter((n) => Math.round(n.x) === 15 && Math.round(n.z) === 11);
    expect(beside.map((n) => n.x)).toEqual([15]);
    const middle = nav.nodes.filter((n) => Math.round(n.x) === 13 && Math.round(n.z) === 11 && n.y > 6);
    expect(middle.map((n) => n.x)).toEqual([13]);
  });

  it('goes up a stair from the floor beside it, rather than pacing to and fro below it', () => {
    // From the river walk up into Vowbridge's square, in the north half and in the south: about six seconds.
    const vow = MATCH_MAPS.vowbridge!;
    for (const z of [8, -8]) expect(walk(vow, v3(15, 5.6, z), v3(0, 8, 0), 3, 12), `Vowbridge from z ${z}`).toBeGreaterThan(0);
  });
});
