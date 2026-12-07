// Bots and the gatehouses as home ground (`GATE_WARD`): a bot sent into the other team's gatehouse stops at its
// gateway, one that finds itself just inside walks out, and a badly hurt one near its own gate goes in and mends.

import { beforeAll, describe, expect, it } from 'vitest';
import type { MapDef } from '../../src/sim/map';
import { MATCH_MAPS } from '../../src/sim/maps';
import { initPhysics } from '../../src/sim/physics';
import type { Unit } from '../../src/sim/types';
import { type V3, v3 } from '../../src/sim/vec';
import { foeWardAt, wardAt } from '../../src/sim/wards';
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

/** A lone bot of team 0 set down at `from`, sent toward `to`. Runs `seconds` and reports what happened. */
const send = (map: MapDef, from: V3, to: V3 | null, seconds: number, hurt = 1): { u: Unit; m: Match; deepest: number; mended: number } => {
  const m = new Match(map);
  const nav = navOf(map, m);
  const objective: BotObjective = { goal: () => (to ? { pos: to, radius: 0.8 } : null), flanks: [[], []], flankChance: () => 0 };
  const world: BotWorld = { sim: m.sim, nav, rng: seeded(9), skill: 0.6, objective };
  const u = m.add('warrior', 0, from.x, from.z);
  m.place(u, from.x, from.z, from.y + 0.05);
  u.hp = Math.round(u.maxHp * hurt);
  const bot = new Bot(world, u);
  const foe = map.wards!.find((w) => w.team === 1)!;
  let deepest = 0, mended = 0;
  for (let i = 0; i < seconds * 60 && u.alive; i++) {
    m.ticks(1, [[u, bot.think()] as const]);
    if (foeWardAt(map.wards, u.pos, 0)) deepest = Math.max(deepest, Math.abs(u.pos.z - foe.face));
    if (wardAt(map.wards, u.pos)?.team === 0) mended = Math.max(mended, u.hp / u.maxHp);
  }
  return { u, m, deepest, mended };
};

describe('bots and the gatehouses', () => {
  for (const map of Object.values(MATCH_MAPS)) {
    it(`on ${map.name}, a bot sent into the other team's gatehouse stops at its gateway`, () => {
      const foe = map.wards!.find((w) => w.team === 1)!;
      const spawn = map.spawns.find((s) => s.team === 1)!;
      // From a few metres out in front of the gate, toward the other team's starting place.
      const from = v3(foe.door.x, foe.floor, foe.door.z + foe.out * 4);
      const { u, deepest } = send(map, from, spawn.pos, 8);
      expect(u.alive).toBe(true);
      expect(u.hp).toBe(u.maxHp);
      expect(deepest).toBeLessThan(0.5);
    });
  }

  it('walks out of the gateway of the other team, if it finds itself there', () => {
    const map = MATCH_MAPS.bellgarth!;
    const foe = map.wards!.find((w) => w.team === 1)!;
    const from = v3(foe.door.x, foe.floor, foe.face - foe.out * 1);
    const { u } = send(map, from, null, 3);
    expect(u.alive).toBe(true);
    expect(foeWardAt(map.wards, u.pos, 0)).toBeNull();
  });

  it('goes home to mend when badly hurt near its own gate, and stays until whole', () => {
    const map = MATCH_MAPS.harrowmill!;
    const home = map.wards!.find((w) => w.team === 0)!;
    const from = v3(home.door.x + 2, home.floor, home.door.z + home.out * 6);
    const { mended } = send(map, from, v3(0, 0, 0), 8, 0.3);
    expect(mended).toBeGreaterThanOrEqual(0.95);
  });
});
