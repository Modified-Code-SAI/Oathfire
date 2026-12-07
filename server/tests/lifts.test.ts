// Bots taking the rope lifts: on every map, a bot whose way goes up to the high ground at a lift's head walks to
// the rope and jumps to take hold. If someone stands at the head and holds the rope fast, it goes another way.

import { beforeAll, describe, expect, it } from 'vitest';
import type { MapDef } from '../../src/sim/map';
import { MATCH_MAPS } from '../../src/sim/maps';
import { initPhysics } from '../../src/sim/physics';
import { type V3, v3 } from '../../src/sim/vec';
import { Match } from '../../tests/helpers';
import { Bot, type BotWorld } from '../../src/sim/bots/brain';
import { NavGrid } from '../../src/sim/bots/nav';
import type { BotObjective } from '../../src/sim/bots/objective';
import { seeded } from './harness';

beforeAll(async () => {
  await initPhysics();
});

const navs = new Map<string, NavGrid>();
const navOf = (map: MapDef, m: Match): NavGrid => {
  let nav = navs.get(map.id);
  if (!nav) navs.set(map.id, (nav = NavGrid.build(m.sim.collision, map)));
  return nav;
};

/** A lone warrior bot set down at `from` and sent to `to`; how many rides it took on the map's first lift, and whether it got there in time. */
const send = (map: MapDef, from: V3, to: V3, limit: number, holder?: V3): { rode: number; there: boolean } => {
  const m = new Match(map);
  const nav = navOf(map, m);
  const objective: BotObjective = { goal: () => ({ pos: to, radius: 0.8 }), flanks: [[], []], flankChance: () => 0 };
  const world: BotWorld = { sim: m.sim, nav, rng: seeded(5), skill: 0.5, objective };
  const u = m.add('warrior', 0, from.x, from.z);
  m.place(u, from.x, from.z, from.y + 0.05);
  if (holder) {
    const foe = m.add('warrior', 1, holder.x, holder.z);
    m.place(foe, holder.x, holder.z, holder.y + 0.02);
  }
  const bot = new Bot(world, u);
  for (const link of nav.lifts.values()) link.heldUntil = -1;
  const rode = (): number => m.of('lift').filter((e) => e.unit === u.id && e.lift === 0).length;
  for (let i = 0; i < limit * 60; i++) {
    m.ticks(1, [[u, bot.think()] as const]);
    if (Math.hypot(u.pos.x - to.x, u.pos.z - to.z) < 1.3 && Math.abs(u.pos.y - to.y) < 0.5) return { rode: rode(), there: true };
  }
  return { rode: rode(), there: false };
};

describe('bots and the rope lifts', () => {
  for (const map of Object.values(MATCH_MAPS)) {
    const lift = map.lifts?.[0];
    if (!lift) continue;
    it(`on ${map.name}, a bot sent up to the high ground rides the rope`, () => {
      // A few metres out from the foot, back along the line from the head.
      const away = v3(lift.foot.x - lift.head.x, 0, lift.foot.z - lift.head.z);
      const len = Math.hypot(away.x, away.z);
      const from = v3(lift.foot.x + (away.x / len) * 3, lift.foot.y, lift.foot.z + (away.z / len) * 3);
      const trip = send(map, from, lift.head, 8);
      expect(trip.rode).toBe(1);
      expect(trip.there).toBe(true);
    });
  }

  it('goes another way up when an enemy at the top holds the rope fast', () => {
    // Harrowmill's mill gallery also has a stair up from the west bank, and the other side's rope.
    const map = MATCH_MAPS.harrowmill!;
    const lift = map.lifts![0]!;
    const from = v3(lift.foot.x + 2, lift.foot.y, lift.foot.z);
    const trip = send(map, from, v3(lift.head.x - 3, lift.head.y, lift.head.z), 40, lift.head);
    expect(trip.rode).toBe(0);
    expect(trip.there).toBe(true);
  });
});
