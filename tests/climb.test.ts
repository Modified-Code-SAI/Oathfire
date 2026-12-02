// Climbing. A hero who jumps at a wall a little too high to jump onto, and keeps pushing at it, takes hold of
// its top and pulls themselves up onto it. Only a wall whose top is within reach is climbed, and only by one
// pushing at it: a hero brushing along it, or jumping on the spot beside it, stays on the ground.

import { beforeAll, describe, expect, it } from 'vitest';
import { CLIMB, MOVE } from '../src/sim/data';
import { type MapDef, type Piece, box } from '../src/sim/map';
import { initPhysics } from '../src/sim/physics';
import { BTN, type Unit } from '../src/sim/types';
import { v3 } from '../src/sim/vec';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

/** Blocks of these heights, each 3 m wide and 12 m deep, with their south faces on z = FACE. */
const HEIGHTS = [1.0, 1.9, 2.15, 2.6];
const FACE = 4;
const xOf = (i: number): number => -15 + i * 6;

const pieces: Piece[] = [box(v3(0, -1, 0), v3(40, 1, 40), 'grass', 'ground')];
HEIGHTS.forEach((h, i) => pieces.push(box(v3(xOf(i), h / 2, FACE - 6), v3(1.5, h / 2, 6), 'stone', 'dais')));
const BLOCKS: MapDef = { id: 'blocks', name: 'Blocks', pieces, spawns: [{ pos: v3(0, 0, 20), yaw: 0 }], dummies: [], killY: -20 };

/** Standing just clear of a block's face. */
const NEAR = 0.45;
const highest = MOVE.jumpSpeed ** 2 / (2 * MOVE.gravity);

/** A hero who runs north at block `i`, jumps a stride short of it, and keeps pushing. */
const runAndJump = (m: Match, u: Unit, seconds = 1.5): void => {
  m.face(u, 0);
  m.hold(u, { moveZ: 1 });
  // Run up until a stride short of the face, then jump.
  for (let k = 0; k < 120 && u.pos.z > FACE + u.radius + 0.9; k++) m.ticks(1);
  m.tap(u, BTN.JUMP, { moveZ: 1 });
  m.run(seconds);
};

describe('a wall', () => {
  it('a little higher than a jump reaches is climbed by a hero who jumps at it and keeps pushing', () => {
    for (const i of [1, 2]) {
      const m = new Match(BLOCKS);
      const u = m.add('warrior', 0, xOf(i), FACE + 5);
      m.ready();
      runAndJump(m, u);
      expect(m.count('climb')).toBe(1);
      // Up on top, well onto it, and walking on.
      expect(u.pos.y).toBeCloseTo(HEIGHTS[i]!, 1);
      expect(u.pos.z).toBeLessThan(FACE - 0.3);
      expect(u.grounded).toBe(true);
    }
  });

  it('within a jump is jumped onto, not climbed', () => {
    const m = new Match(BLOCKS);
    const u = m.add('warrior', 0, xOf(0), FACE + 5);
    m.ready();
    runAndJump(m, u);
    expect(m.count('climb')).toBe(0);
    expect(u.pos.y).toBeCloseTo(HEIGHTS[0]!, 1);
  });

  it('out of reach is not climbed', () => {
    expect(HEIGHTS[3]!).toBeGreaterThan(highest + CLIMB.reach);
    const m = new Match(BLOCKS);
    const u = m.add('warrior', 0, xOf(3), FACE + 5);
    m.ready();
    runAndJump(m, u);
    expect(m.count('climb')).toBe(0);
    expect(u.pos.y).toBeLessThan(0.1);
  });

  it('is not climbed by a hero who jumps beside it without pushing at it', () => {
    const m = new Match(BLOCKS);
    const u = m.add('warrior', 0, xOf(1), FACE + NEAR);
    m.ready();
    m.tap(u, BTN.JUMP);
    m.run(1.2);
    expect(m.count('climb')).toBe(0);
    expect(u.pos.y).toBeLessThan(0.1);
  });

  it('is not climbed by a hero running along it', () => {
    const m = new Match(BLOCKS);
    const u = m.add('warrior', 0, xOf(1) - 3, FACE + NEAR);
    m.ready();
    m.face(u, -Math.PI / 2); // East, along the face.
    m.hold(u, { moveZ: 1 });
    m.run(0.3);
    m.tap(u, BTN.JUMP, { moveZ: 1 });
    m.run(1.2);
    expect(m.count('climb')).toBe(0);
    expect(u.pos.y).toBeLessThan(0.1);
  });

  it('is pulled up quickly: under half a second', () => {
    const m = new Match(BLOCKS);
    const u = m.add('rogue', 0, xOf(2), FACE + 5);
    m.ready();
    runAndJump(m, u, 0);
    let held = 0;
    for (let k = 0; k < 120; k++) {
      m.ticks(1);
      if (u.hero!.climb) held++;
    }
    expect(m.count('climb')).toBe(1);
    expect(held / 60).toBeLessThan(0.5);
    expect(u.pos.y).toBeCloseTo(HEIGHTS[2]!, 1);
  });

  it('is let go of by a hero knocked away mid-climb', () => {
    const m = new Match(BLOCKS);
    const u = m.add('warrior', 0, xOf(2), FACE + 5);
    m.ready();
    m.face(u, 0);
    m.hold(u, { moveZ: 1 });
    for (let k = 0; k < 120 && u.pos.z > FACE + u.radius + 0.9; k++) m.ticks(1);
    m.tap(u, BTN.JUMP, { moveZ: 1 });
    for (let k = 0; k < 60 && !u.hero!.climb; k++) m.ticks(1);
    expect(u.hero!.climb).not.toBeNull();
    m.sim.knock(u, { x: 0, y: 1, z: 8 });
    expect(u.hero!.climb).toBeNull();
    m.release(u);
    m.run(1.5);
    expect(u.pos.y).toBeLessThan(0.1);
    expect(u.pos.z).toBeGreaterThan(FACE);
  });

  it('is held against a climber by an enemy standing at its top', () => {
    const m = new Match(BLOCKS);
    const u = m.add('warrior', 0, xOf(1), FACE + 5);
    const guard = m.add('templar', 1, xOf(1), FACE - 0.5);
    m.place(guard, xOf(1), FACE - 0.5, HEIGHTS[1]! + 0.02);
    m.ready();
    runAndJump(m, u);
    expect(m.count('climb')).toBe(0);
    expect(u.pos.y).toBeLessThan(0.1);
    expect(guard.pos.y).toBeCloseTo(HEIGHTS[1]!, 1);
  });
});
