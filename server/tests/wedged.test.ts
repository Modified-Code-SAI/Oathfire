// A bot wedged where its legs fit and its shoulders do not: a stall's awning beside a statue's plinth, as on
// Vowbridge before the stall was moved. The gap looks open at the knee, and the nearest point of the bot's route
// lies beyond it, so pushing on, jumping and side-stepping all lead nowhere. It has to walk back out.

import { beforeAll, describe, expect, it } from 'vitest';
import type { HeroId } from '../../src/sim/data';
import { type MapDef, box } from '../../src/sim/map';
import { initPhysics } from '../../src/sim/physics';
import type { Unit } from '../../src/sim/types';
import { v3 } from '../../src/sim/vec';
import { ARENA } from '../../tests/arena';
import { Match } from '../../tests/helpers';
import { Bot, type BotWorld, ORDERS } from '../../src/sim/bots/brain';
import { NavGrid } from '../../src/sim/bots/nav';
import { callBots } from '../../src/sim/bots/orders';
import { seeded } from './harness';

beforeAll(async () => {
  await initPhysics();
});

/** The test arena with a plinth, and a stall whose awning comes within 79 cm of the plinth's corner at head height. */
const PINCH: MapDef = {
  ...ARENA,
  id: 'test-pinch',
  pieces: [
    ...ARENA.pieces,
    // The plinth: x 5.9 to 7.1, z 4.9 to 6.1.
    box(v3(6.5, 1.1, 5.5), v3(0.6, 1.1, 0.6), 'stone', 'plinth'),
    // The stall's counter, and its awning over it: the awning from 1.42 m up, x 7.34 to 10.26, z 6.85 to 8.85.
    box(v3(8.93, 0.54, 7.71), v3(1.23, 0.54, 0.6), 'wood', 'crate'),
    box(v3(8.8, 1.66, 7.85), v3(1.46, 0.24, 1), 'wood', 'crate'),
  ],
};
/** Where a hero carried in against the awning and the plinth comes to rest. */
const WEDGE = { x: 7.08, z: 6.52 };

const scene = () => {
  const m = new Match(PINCH);
  const nav = NavGrid.build(m.sim.collision, PINCH);
  const world: BotWorld = { sim: m.sim, nav, rng: seeded(11), skill: 1 };
  const bots: Bot[] = [];
  const add = (hero: HeroId, team: number, x: number, z: number, thinking: boolean): Unit => {
    const u = m.add(hero, team, x, z);
    if (thinking) bots.push(new Bot(world, u));
    return u;
  };
  const run = (seconds: number, each?: () => void): void => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      m.ticks(1, bots.map((b) => [b.unit, b.think()] as const));
      each?.();
    }
  };
  return { m, nav, add, run, bots };
};

describe('a bot wedged in a gap too narrow for its shoulders', () => {
  it('stands where the nearest point of its route is on the far side of the gap', () => {
    const { m, nav } = scene();
    const near = nav.nodes[nav.nearest(v3(WEDGE.x, 0, WEDGE.z))]!;
    expect([near.x, near.z]).toEqual([8, 6]);
    m.sim.collision.dispose();
  });

  it('walks back out and goes round, where pushing on would hold it there for good', () => {
    const { m, add, run, bots } = scene();
    // A team mate beyond the stall calls the bot over: its way to them begins at the point beyond the gap.
    const mate = add('warrior', 1, 14, 5, false);
    const me = add('cleric', 1, WEDGE.x, WEDGE.z, true);
    m.ready();
    expect(Math.hypot(me.pos.x - WEDGE.x, me.pos.z - WEDGE.z)).toBeLessThan(0.3);
    expect(callBots([{ bot: bots[0]!, unit: me }], mate, 'group', null, null)).toBeGreaterThanOrEqual(0);
    let held = 0, longest = 0;
    run(8, () => {
      held = Math.hypot(me.pos.x - WEDGE.x, me.pos.z - WEDGE.z) < 0.4 ? held + 1 : 0;
      longest = Math.max(longest, held);
    });
    // Caught for a second, to be sure of it, then out, round the plinth and at its team mate's side.
    expect(longest).toBeGreaterThan(0.9 * 60);
    expect(longest).toBeLessThan(2 * 60);
    expect(Math.hypot(me.pos.x - mate.pos.x, me.pos.z - mate.pos.z)).toBeLessThan(ORDERS.near + 1);
    m.sim.collision.dispose();
  });
});
