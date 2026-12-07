// Bots and the healing draughts on the match maps' side routes: a bot that is badly hurt goes and drinks one
// standing near enough, and one that is not leaves it for someone who needs it.

import { beforeAll, describe, expect, it } from 'vitest';
import { DRAUGHT_ABILITY } from '../../src/sim/data';
import type { MapDef } from '../../src/sim/map';
import { initPhysics } from '../../src/sim/physics';
import { v3 } from '../../src/sim/vec';
import { ARENA } from '../../tests/arena';
import { Match } from '../../tests/helpers';
import { Bot, type BotWorld } from '../../src/sim/bots/brain';
import { NavGrid } from '../../src/sim/bots/nav';
import { TestNet, seeded } from './harness';

beforeAll(async () => {
  await initPhysics();
});

const SPOT = v3(-8, 0, 10);
const MAP: MapDef = { ...ARENA, draughts: [SPOT] };
let nav: NavGrid | null = null;

/** A bot on the test arena with a share of its health, a draught 14 m off, and nobody else about. */
const lone = (share: number) => {
  const m = new Match(MAP);
  nav ??= NavGrid.build(m.sim.collision, MAP);
  const world: BotWorld = { sim: m.sim, nav, rng: seeded(5), skill: 0.6 };
  const me = m.add('templar', 0, 4, 4);
  const bot = new Bot(world, me);
  m.ready();
  me.hp = Math.round(me.maxHp * share);
  for (let i = 0; i < 60 * 6; i++) m.ticks(1, [[me, bot.think()]]);
  return { m, me };
};

describe('a bot and a healing draught', () => {
  it('goes and drinks one standing near when it is badly hurt', () => {
    const { m, me } = lone(0.3);
    expect(m.healingTo(me, DRAUGHT_ABILITY)).toBeGreaterThan(0);
    expect(m.sim.draughts[0]!.back).toBeGreaterThan(m.sim.tick);
  });

  it('leaves it standing when it is only scratched', () => {
    const { m, me } = lone(0.9);
    expect(m.healingTo(me, DRAUGHT_ABILITY)).toBe(0);
    expect(m.sim.draughts[0]!.back).toBeLessThanOrEqual(m.sim.tick);
  });
});

describe('the draughts in an online room', () => {
  it('are shown to each player as the server has them, drunk or standing', async () => {
    const net = new TestNet({ game: 'emberRun', mapId: 'harrowmill' });
    const ann = await net.join('Ann', { latencyMs: 60, jitterMs: 8 });
    net.run(0.5);
    const real = net.match.sim.draughts;
    const shown = ann.client.world.draughts;
    expect(real).toHaveLength(4);
    expect(shown.map((d) => d.pos)).toEqual(real.map((d) => d.pos));
    expect(shown.every((d) => d.back <= ann.client.world.tick)).toBe(true);
    // One is drunk on the server: the player sees it gone, and when the next one will stand.
    real[1]!.back = net.match.sim.tick + 900;
    net.run(0.5);
    expect(shown[1]!.back).toBe(real[1]!.back);
    expect(shown[1]!.back).toBeGreaterThan(ann.client.world.tick);
    expect(shown[0]!.back).toBeLessThanOrEqual(ann.client.world.tick);
  });

  it('heal a player who drinks one by the server\'s word, which their own game takes without a fight', async () => {
    const net = new TestNet({ game: 'emberRun', mapId: 'harrowmill' });
    const ann = await net.join('Ann', { latencyMs: 80, jitterMs: 8 });
    net.run(1);
    const me = net.unitOf(ann);
    const spot = net.match.sim.draughts.find((d) => (me.team === 0 ? d.pos.z > 0 : d.pos.z < 0))!.pos;
    // Hurt, and a few steps short of it, facing it: she walks on to it.
    me.hp = Math.round(me.maxHp * 0.3);
    me.pos = v3(spot.x, spot.y + 0.05, spot.z + (me.team === 0 ? 3 : -3));
    me.prevPos = { ...me.pos };
    me.vel = v3();
    net.run(1);
    const before = me.hp;
    ann.input = { ...ann.input, moveZ: 1 };
    net.run(1.5);
    ann.input = { ...ann.input, moveZ: 0 };
    net.run(1);
    expect(me.hp).toBeGreaterThan(before);
    expect(ann.client.world.me.hp).toBe(me.hp);
  });
});
