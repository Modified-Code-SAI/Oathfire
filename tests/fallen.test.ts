// A defeated hero's body. It is not left hanging where the hero fell: it keeps the speed it had, drops to the
// ground, slides to a stop and lies there, and the blow that felled them throws it. Walls stop it; the living
// pass through it; it is carried on the fire cart and never left inside it; and it costs nothing at rest.

import { beforeAll, describe, expect, it } from 'vitest';
import { FALLEN, MATCH, TICK_RATE } from '../src/sim/data';
import { type MapDef, type Piece, box } from '../src/sim/map';
import { CART_SOLID } from '../src/sim/modes/emberRun';
import { initPhysics } from '../src/sim/physics';
import { BTN, type Unit } from '../src/sim/types';
import { v3 } from '../src/sim/vec';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

/** Flat ground 30 m across, with a wall along z = WALL, a block 2 m high, and nothing past the ground's edge. */
const WALL = -6;
const pieces: Piece[] = [
  box(v3(0, -1, 0), v3(15, 1, 15), 'grass', 'ground'),
  box(v3(0, 1.5, WALL - 0.5), v3(4, 1.5, 0.5), 'stone', 'wall'),
  box(v3(10, 1, 0), v3(2, 1, 2), 'stone', 'dais'),
];
const FIELD: MapDef = { id: 'field', name: 'Field', pieces, spawns: [{ pos: v3(0, 0, 12), yaw: 0 }], dummies: [], killY: -20 };

/** Felled by `by`, with a blow of no other force. */
const fell = (m: Match, u: Unit, by: Unit): void => {
  m.sim.damage(u, 99999, by, 'test', m.sim.center(u));
  expect(u.alive).toBe(false);
};

const setUp = (x = 0, z = 8): { m: Match; u: Unit; foe: Unit } => {
  const m = new Match(FIELD);
  const u = m.add('rogue', 0, x, z);
  // Whoever fells her stands a long way off to the east, so the felling blow throws her west.
  const foe = m.add('warrior', 1, 14, z);
  m.ready();
  return { m, u, foe };
};

describe('a felled hero', () => {
  it('felled at the top of a jump falls to the ground, and does not hang where she was', () => {
    const { m, u, foe } = setUp();
    m.tap(u, BTN.JUMP);
    m.run(0.3);
    expect(u.pos.y).toBeGreaterThan(1);
    fell(m, u, foe);
    m.clear();
    m.run(1);
    expect(u.grounded).toBe(true);
    expect(u.pos.y).toBeLessThan(0.05);
    // Coming down is heard, as a landing is.
    expect(m.of('land').some((e) => e.unit === u.id)).toBe(true);
  });

  it('felled at a run goes on a little way and stops, the way she was going', () => {
    const { m, u, foe } = setUp(-4, 10);
    m.face(u, 0);
    m.hold(u, { moveZ: 1 });
    m.run(0.6);
    m.release(u);
    const at = { ...u.pos };
    fell(m, u, foe);
    m.run(1);
    const on = at.z - u.pos.z;
    expect(on).toBeGreaterThan(0.4);
    expect(on).toBeLessThan(1.5);
    expect(u.vel).toEqual(v3());
  });

  it('is thrown back by the blow that fells her, away from whoever dealt it', () => {
    const { m, u, foe } = setUp(0, 8);
    const at = { ...u.pos };
    fell(m, u, foe);
    m.run(1);
    // Thrown west, away from the warrior in the east, a little way.
    expect(u.pos.x).toBeLessThan(at.x - 0.05);
    expect(u.pos.x).toBeGreaterThan(at.x - (FALLEN.push * FALLEN.push) / FALLEN.friction);
  });

  it('is thrown by a knock that comes with the felling blow', () => {
    const { m, u, foe } = setUp(0, 8);
    fell(m, u, foe);
    m.sim.knock(u, v3(0, 5, -10));
    m.run(0.2);
    expect(u.grounded).toBe(false);
    m.run(2);
    // Up, over and down, and slid on a little: a good way off to the north, short of the wall.
    expect(u.pos.z).toBeLessThan(4);
    expect(u.pos.z).toBeGreaterThan(WALL + u.radius - 0.01);
    expect(u.grounded).toBe(true);
    expect(u.vel).toEqual(v3());
    // A body is thrown without a word: there is nobody left to feel it.
    expect(m.count('knock')).toBe(0);
  });

  it('is stopped by a wall', () => {
    const { m, u, foe } = setUp(0, WALL + 2);
    fell(m, u, foe);
    m.sim.knock(u, v3(0, 3, -16));
    m.run(2);
    expect(u.pos.z).toBeGreaterThan(WALL + u.radius - 0.01);
    expect(u.pos.y).toBeLessThan(0.05);
  });

  it('falls off a ledge she is thrown from', () => {
    const { m, u, foe } = setUp(10, 1);
    m.place(u, 10, 1, 2.05);
    m.run(0.3);
    expect(u.pos.y).toBeGreaterThan(1.9);
    fell(m, u, foe);
    m.sim.knock(u, v3(0, 2, 6));
    m.run(1.5);
    expect(u.pos.z).toBeGreaterThan(2 + u.radius);
    expect(u.pos.y).toBeLessThan(0.05);
  });

  it('is passed through by the living', () => {
    const { m, u, foe } = setUp(0, 8);
    fell(m, u, foe);
    m.run(1);
    // The warrior walks west straight through where she lies.
    m.place(foe, 3, u.pos.z);
    m.face(foe, Math.PI / 2);
    m.hold(foe, { moveZ: 1 });
    m.run(1.5);
    expect(foe.pos.x).toBeLessThan(u.pos.x - 2);
    expect(Math.abs(foe.pos.z - u.pos.z)).toBeLessThan(0.05);
  });

  it('lies still at no cost once at rest, and comes back where she starts, as before', () => {
    const { m, u, foe } = setUp(0, 8);
    m.tap(u, BTN.JUMP);
    m.run(0.3);
    fell(m, u, foe);
    m.run(1);
    const lying = { ...u.pos };
    let moves = 0;
    const move = (m.sim as unknown as { collision: { move: (...a: unknown[]) => unknown } }).collision;
    const real = move.move.bind(move);
    move.move = (...a: unknown[]) => ((a[0] === u.hero!.mover && moves++), real(...a));
    m.run(1);
    move.move = real;
    expect(moves).toBe(0);
    expect(u.pos).toEqual(lying);
    m.clear();
    m.run(MATCH.respawnTime);
    expect(u.alive).toBe(true);
    expect(m.count('respawn')).toBe(1);
    expect(u.vel).toEqual(v3());
    expect(Math.hypot(u.pos.x - 0, u.pos.z - 12)).toBeLessThan(0.5);
  });

  it('thrown off the world falls no further, and is not felled again', () => {
    const { m, u, foe } = setUp(0, 13);
    fell(m, u, foe);
    m.clear();
    m.sim.knock(u, v3(0, 4, 12));
    m.run(3);
    expect(u.pos.y).toBeLessThan(FIELD.killY);
    expect(u.vel).toEqual(v3());
    expect(m.count('death')).toBe(0);
  });

  it('is carried on the fire cart, and never left inside it', () => {
    // She stands on the tail of a cart facing north.
    const m = new Match(FIELD);
    const u = m.add('rogue', 0, 0.5, 9);
    const foe = m.add('warrior', 1, 14, 0);
    m.ready();
    const cart = m.sim.addPlatform(CART_SOLID);
    m.sim.placePlatform(cart, { pos: v3(0, 0, 4), yaw: 0, pitch: 0 });
    m.place(u, 0.45, 4 + 1.05, 1.4);
    m.run(0.3);
    expect(u.pos.y).toBeGreaterThan(1);
    fell(m, u, foe);
    m.run(1);
    const behind = u.pos.z - cart.pose!.pos.z;
    for (let k = 0; k < 3 * TICK_RATE; k++) {
      m.ticks(1);
      const at = cart.pose!;
      m.sim.placePlatform(cart, { pos: v3(at.pos.x, 0, at.pos.z - 1.35 / TICK_RATE), yaw: 0, pitch: 0 });
      expect(m.sim.collision.touches(u.hero!.mover, u.pos, cart)).toBe(false);
    }
    expect(u.pos.y).toBeGreaterThan(1);
    expect(Math.abs(u.pos.z - cart.pose!.pos.z - behind)).toBeLessThan(0.05);
    // And one lying in its road is pushed along, never rolled over.
    const { m: m2, u: v, foe: foe2 } = setUp(0.3, 0);
    fell(m2, v, foe2);
    m2.run(1);
    const cart2 = m2.sim.addPlatform(CART_SOLID);
    m2.sim.placePlatform(cart2, { pos: v3(0, 0, v.pos.z + 1.255 + 0.45), yaw: 0, pitch: 0 });
    for (let k = 0; k < 3 * TICK_RATE; k++) {
      m2.ticks(1);
      const at = cart2.pose!;
      m2.sim.placePlatform(cart2, { pos: v3(at.pos.x, 0, at.pos.z - 1.35 / TICK_RATE), yaw: 0, pitch: 0 });
      expect(m2.sim.collision.touches(v.hero!.mover, v.pos, cart2)).toBe(false);
    }
    expect(v.pos.z).toBeLessThan(cart2.pose!.pos.z - 1.255);
  });
});
