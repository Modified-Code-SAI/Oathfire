// The physics engine's lookup structure is built again with its pipeline's step alone when map pieces are made or
// moved, without its own World.step going over every solid afterwards (see MapCollision.refresh). That is only
// right while the engine never makes or takes away solids on its own, and while queries see a moved piece at once.

import type RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { MATCH_MAPS } from '../src/sim/maps/index';
import { CART_SOLID } from '../src/sim/modes/emberRun';
import { MapCollision, initPhysics } from '../src/sim/physics';
import { v3 } from '../src/sim/vec';
import { ARENA } from './arena';

beforeAll(async () => {
  await initPhysics();
});

const worldOf = (collision: MapCollision): RAPIER.World => (collision as unknown as { world: RAPIER.World }).world;

describe('building the physics lookup again', () => {
  it('leaves the script knowing exactly the solids the engine has, on every map, as bodies and the cart come and go', () => {
    for (const [id, map] of Object.entries({ arena: ARENA, ...MATCH_MAPS })) {
      const collision = new MapCollision(map);
      const colliders = worldOf(collision).colliders;
      const movers = [collision.createMover(0.4, 1.8), collision.createMover(0.5, 2), collision.createMover(0.35, 1.6)];
      const cart = collision.addPlatform(CART_SOLID);
      collision.placePlatform(cart, { pos: v3(0, 0, 0), yaw: 0, pitch: 0 });
      collision.removeMover(movers[1]!);
      collision.placePlatform(cart, { pos: v3(1, 0, 2), yaw: 0.4, pitch: 0.05 });
      collision.placePlatform(cart, null);
      expect(colliders.len(), id).toBe(colliders.raw.len());
      for (const collider of colliders.getAll()) expect(colliders.raw.contains(collider.handle), id).toBe(true);
    }
  });

  it('has a moved cart met where it now stands, and no longer where it stood', () => {
    const collision = new MapCollision(ARENA);
    const body = collision.createMover(0.4, 1.8);
    const cart = collision.addPlatform(CART_SOLID);
    const here = v3(30, 0, 0), there = v3(-30, 0, 0);
    collision.placePlatform(cart, { pos: here, yaw: 0, pitch: 0 });
    expect(collision.touches(body, here, cart)).toBe(true);
    expect(collision.touches(body, there, cart)).toBe(false);
    collision.placePlatform(cart, { pos: there, yaw: 0, pitch: 0 });
    expect(collision.touches(body, here, cart)).toBe(false);
    expect(collision.touches(body, there, cart)).toBe(true);
    collision.placePlatform(cart, null);
    expect(collision.touches(body, there, cart)).toBe(false);
  });
});
