// Climbing. A hero who jumps at a wall a little too high to jump onto, and keeps pushing at it, takes hold of
// its top and pulls themselves up onto it. Only a wall whose top is within reach is climbed, and only by one
// pushing at it: a hero brushing along it, or jumping on the spot beside it, stays on the ground.

import { beforeAll, describe, expect, it } from 'vitest';
import { CLIMB, DT, MOVE, ticks } from '../src/sim/data';
import { type MapDef, type Piece, box, ramp } from '../src/sim/map';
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

// Ramps rising east, their sides along z = FACE, each 1.8 m high where the hero meets it: out of a jump's reach,
// within a pull-up's. The last is too steep to stand on.
/** Blocks with tops from a little over what a jump reaches to near the most a pull-up reaches, 8 m apart. */
const TOPS = [1.55, 1.75, 1.9, 2.15];
const topX = (i: number): number => -12 + i * 8;
const TOPS_MAP: MapDef = {
  id: 'tops',
  name: 'Tops',
  pieces: [box(v3(0, -1, 0), v3(40, 1, 40), 'grass', 'ground'), ...TOPS.map((h, i) => box(v3(topX(i), h / 2, FACE - 6), v3(1.5, h / 2, 6), 'stone', 'dais'))],
  spawns: [{ pos: v3(0, 0, 20), yaw: 0 }],
  dummies: [],
  killY: -20,
};

describe('the step in over the top of a pull-up', () => {
  it('goes no quicker than a run, and runs straight on into one without a catch', () => {
    TOPS.forEach((top, i) => {
      const m = new Match(TOPS_MAP);
      const u = m.add('warrior', 0, topX(i), FACE + 5);
      m.ready();
      m.face(u, 0);
      m.hold(u, { moveZ: 1 });
      let run = 0;
      for (let k = 0; k < 120 && u.pos.z > FACE + u.radius + 0.9; k++) {
        m.ticks(1);
        run = Math.hypot(u.vel.x, u.vel.z);
      }
      m.tap(u, BTN.JUMP, { moveZ: 1 });
      // How far the hero goes across the ground each tick, from the first tick of the step in over the top until
      // half a second after: what the eye sees.
      const paces: number[] = [];
      let on = 0;
      for (let t = 0; t < 120 && on < 30; t++) {
        const was = { x: u.pos.x, z: u.pos.z };
        m.ticks(1);
        const pace = Math.hypot(u.pos.x - was.x, u.pos.z - was.z) / DT;
        if (u.hero!.climb ? pace > 0.1 : paces.length > 0) paces.push(pace);
        if (!u.hero!.climb && paces.length > 0) on++;
      }
      const at = `${top} m`;
      expect(m.count('climb'), at).toBe(1);
      expect(u.pos.y, at).toBeCloseTo(top, 1);
      expect(Math.max(...paces), at).toBeLessThan(run * 1.02);
      // Never more than a little slower than the tick before: it used to end at half a run, every time.
      for (let k = 1; k < paces.length; k++) expect(paces[k]!, `${at}, tick ${k} of ${paces.map((p) => p.toFixed(2)).join(' ')}`).toBeGreaterThan(paces[k - 1]! * 0.9);
      expect(paces[paces.length - 1], at).toBeCloseTo(run, 1);
    });
  });
});

const SIDE_PITCHES = [20, 35, 56];
const SIDE_HIGH = 1.8;
const sideX = (i: number): number => -12 + i * 12;
const sidePieces: Piece[] = [box(v3(0, -1, 0), v3(40, 1, 40), 'grass', 'ground')];
SIDE_PITCHES.forEach((deg, i) => {
  const rise = Math.tan((deg * Math.PI) / 180) * 3;
  sidePieces.push(ramp(v3(sideX(i) - 3, SIDE_HIGH - rise, FACE - 2), v3(sideX(i) + 3, SIDE_HIGH + rise, FACE - 2), 4, 'stone', 0.6));
});
const SIDES: MapDef = { id: 'sides', name: 'Sides', pieces: sidePieces, spawns: [{ pos: v3(0, 0, 20), yaw: 0 }], dummies: [], killY: -20 };

describe('a ramp\'s side, its top sloping', () => {
  it('is climbed onto as a level top is, where the slope can be stood on', () => {
    // A pull-up used to end only on something level: the side of a ramp, or a rock's sloping top, could not be
    // climbed however close it came to the top of a jump.
    for (const i of [0, 1]) {
      const m = new Match(SIDES);
      const u = m.add('warrior', 0, sideX(i), FACE + 5);
      m.ready();
      runAndJump(m, u, 0.6); // The ramp is 4 m across: long enough to be up on it, not to run off its far side.
      expect(m.count('climb'), `${SIDE_PITCHES[i]} degrees`).toBe(1);
      expect(u.pos.z).toBeLessThan(FACE - 0.3);
      expect(u.pos.y).toBeGreaterThan(SIDE_HIGH - 0.6);
      expect(u.grounded).toBe(true);
    }
  });

  it('is not climbed onto where the slope is too steep to stand on', () => {
    const m = new Match(SIDES);
    const u = m.add('warrior', 0, sideX(2), FACE + 5);
    m.ready();
    runAndJump(m, u);
    expect(m.count('climb')).toBe(0);
    expect(u.pos.y).toBeLessThan(0.1);
  });
});

describe('a jump pressed around a pull-up', () => {
  /** A warrior who runs at the 1.9 m block, jumps, and keeps pushing at it. */
  const start = (): { m: Match; u: Unit } => {
    const m = new Match(BLOCKS);
    const u = m.add('warrior', 0, xOf(1), FACE + 5);
    m.ready();
    m.face(u, 0);
    m.hold(u, { moveZ: 1 });
    for (let k = 0; k < 120 && u.pos.z > FACE + u.radius + 0.9; k++) m.ticks(1);
    m.tap(u, BTN.JUMP, { moveZ: 1 });
    return { m, u };
  };

  // A first go, pressing nothing more, finds the tick they take hold on and how long the pull-up takes: the same
  // every time.
  const scout = { holdAt: 0, climbTicks: 0 };
  beforeAll(() => {
    const { m, u } = start();
    for (let t = 1; t < 100; t++) {
      m.ticks(1);
      if (!scout.holdAt && u.hero!.climb) scout.holdAt = t;
      if (scout.holdAt && !scout.climbTicks && !u.hero!.climb) scout.climbTicks = t - scout.holdAt;
    }
  });

  /**
   * The same, pressing jump once more at tick `at` of the pull-up (0 is the tick they take hold on, before it is
   * in the air). How many jumps there were, and how high they went over the top once up.
   */
  const climbAndPress = (at: number): { jumps: number; over: number } => {
    const { m, u } = start();
    let over = 0;
    for (let t = 1; t < 100; t++) {
      if (t === scout.holdAt + at) m.tap(u, BTN.JUMP, { moveZ: 1 });
      else m.ticks(1);
      if (t > scout.holdAt + scout.climbTicks) over = Math.max(over, u.pos.y - HEIGHTS[1]!);
    }
    return { jumps: m.count('jump'), over };
  };

  it('just before taking hold is not saved up through the pull-up for a hop on top', () => {
    expect(scout.climbTicks).toBeGreaterThan(ticks(MOVE.jumpBufferTime) + 2);
    for (const at of [-3, -1]) {
      const { jumps, over } = climbAndPress(at);
      // The first jump only: up on top, they stand there.
      expect(jumps).toBe(1);
      expect(over).toBeLessThan(0.1);
    }
  });

  it('just before standing up on top is not lost: they jump as they stand', () => {
    for (const before of [1, 3, ticks(MOVE.jumpBufferTime) - 2]) {
      const { jumps, over } = climbAndPress(scout.climbTicks - before);
      expect(jumps).toBe(2);
      expect(over).toBeGreaterThan(1);
    }
  });

  it('early in the pull-up is let go, as a press long before landing is', () => {
    const { jumps, over } = climbAndPress(2);
    expect(jumps).toBe(1);
    expect(over).toBeLessThan(0.1);
  });
});
