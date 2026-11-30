// The player's view of a match answers the screen's questions as the rules world would.

import { beforeAll, describe, expect, it } from 'vitest';
import { MAPS } from '../../sim/net/arena';
import { MapCollision, initPhysics } from '../../sim/physics';
import { Sim } from '../../sim/sim';
import type { Barrier, Unit } from '../../sim/types';
import { aimDir, v3 } from '../../sim/vec';
import type { WorldView } from '../world';
import { NetWorld } from './client';

beforeAll(async () => {
  await initPhysics();
});

const map = MAPS['proving-yard-skirmish']!;

const wall = (team: number, z: number): Barrier => ({
  id: 900,
  kind: 'lightwall',
  owner: 1,
  team,
  pos: v3(0, 1.5, z),
  yaw: 0,
  halfWidth: 3,
  halfHeight: 1.5,
  hp: 500,
  maxHp: 500,
  endTick: -1,
});

describe("the player's view of a match", () => {
  it('is something the screen can draw', () => {
    const collision = new MapCollision(map);
    const views: WorldView[] = [new NetWorld(map, collision), new Sim(collision, map)];
    expect(views).toHaveLength(2);
  });

  it("stops a shot where the rules world stops it: at the map, and at the other team's barrier but not its own", () => {
    const collision = new MapCollision(map);
    const sim = new Sim(collision, map);
    const world = new NetWorld(map, collision);
    const origin = v3(0, 1.6, 0);
    for (const [yaw, pitch] of [[0, 0], [0.7, -0.1], [2.4, 0.05], [-1.3, -0.4]] as const) {
      const dir = aimDir(yaw, pitch);
      expect(world.shotReach(0, origin, dir, 60).distance).toBeCloseTo(sim.shotReach(0, origin, dir, 60).distance, 6);
    }
    const dir = aimDir(0, 0);
    const open = world.shotReach(0, origin, dir, 60).distance;
    const theirs = wall(1, origin.z + dir.z * 4);
    sim.barriers.push(theirs);
    world.barriers.push(theirs);
    const stopped = world.shotReach(0, origin, dir, 60);
    expect(stopped.barrier).toBe(theirs);
    expect(stopped.distance).toBeCloseTo(4, 6);
    expect(stopped.distance).toBeCloseTo(sim.shotReach(0, origin, dir, 60).distance, 6);
    // Its own team's shots pass through.
    expect(world.shotReach(1, origin, dir, 60).distance).toBeCloseTo(open, 6);
    expect(world.shotReach(1, origin, dir, 60).barrier).toBeNull();
  });

  it('says which way a unit looks, and what it is under, as the rules world does', () => {
    const collision = new MapCollision(map);
    const sim = new Sim(collision, map);
    const world = new NetWorld(map, collision);
    const hero: Unit = sim.addHero('pyromancer', 0, 0, { body: 'female' });
    hero.yaw = 0.9;
    hero.pitch = -0.2;
    expect(world.aim(hero)).toEqual(sim.aim(hero));
    hero.effects.push({ kind: 'phased', ability: 'emberstep', source: hero.id, until: 30, value: 0, interval: 0, nextPulse: 0 });
    world.tick = sim.tick;
    expect(world.hasEffect(hero, 'phased')).toBe(true);
    expect(world.hasEffect(hero, 'phased', 'emberstep')).toBe(true);
    expect(world.hasEffect(hero, 'phased', 'somethingElse')).toBe(false);
    expect(world.hasEffect(hero, 'stealth')).toBe(false);
    world.tick = 30;
    expect(world.hasEffect(hero, 'phased')).toBe(false);
  });
});
