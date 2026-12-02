// Standing on things. A hero who gets their feet onto the top of anything stays there, on any part of
// it: the edge of a crate, the rim of a barrel, a rail thinner than they are. A jump that all but clears
// something ends on top of it. And nothing that cannot be stood on holds a hero up.

import { beforeAll, describe, expect, it } from 'vitest';
import { HERO_DATA, MOVE } from '../src/sim/data';
import { type MapDef, type Piece, box, cylinder } from '../src/sim/map';
import { YARD } from '../src/sim/maps/yard';
import { initPhysics } from '../src/sim/physics';
import { BTN, type Unit } from '../src/sim/types';
import { v3 } from '../src/sim/vec';
import { ARENA } from './arena';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

/** How far above a surface a standing hero's feet rest. */
const GAP = 0.03;
const NEAR = 0.012;

// Things to stand on, set out on the flat test arena well apart from one another.
const CRATE = { x: 0, z: 0, half: 0.6, top: 1.2 };
const BARREL = { x: 6, z: 0, radius: 0.48, top: 1.2 };
/** A rail running east to west, thinner than a hero. */
const RAIL = { x: -8, z: 0, halfLength: 3, halfThick: 0.15, top: 1.4 };
/** As tall as the hay cart in the yard: too tall to clear with a jump, low enough to get onto. */
const CART = { x: 0, z: -12, half: 1, top: 1.45 };
/** As the shrine on Vowbridge: round, and too tall to clear. */
const SHRINE = { x: 9, z: -12, radius: 1.3, top: 1.5 };
/** Out of reach of any jump, and of a climb from the top of one. */
const TALL = { x: -9, z: -12, half: 1, top: 2.6 };

const pieces: Piece[] = [
  ...ARENA.pieces,
  box(v3(CRATE.x, CRATE.top / 2, CRATE.z), v3(CRATE.half, CRATE.top / 2, CRATE.half), 'wood', 'crate'),
  cylinder(v3(BARREL.x, BARREL.top / 2, BARREL.z), BARREL.top / 2, BARREL.radius, 'wood', 'barrel'),
  box(v3(RAIL.x, RAIL.top / 2, RAIL.z), v3(RAIL.halfLength, RAIL.top / 2, RAIL.halfThick), 'wood', 'rail'),
  box(v3(CART.x, CART.top / 2, CART.z), v3(CART.half, CART.top / 2, CART.half), 'hay', 'crate'),
  cylinder(v3(SHRINE.x, SHRINE.top / 2, SHRINE.z), SHRINE.top / 2, SHRINE.radius, 'stone', 'shrine'),
  box(v3(TALL.x, TALL.top / 2, TALL.z), v3(TALL.half, TALL.top / 2, TALL.half), 'stone', 'wall'),
];
const MAP: MapDef = { ...ARENA, id: 'footing-test', pieces };

const setUp = (map: MapDef = MAP): { m: Match; u: Unit } => {
  const m = new Match(map, true);
  const u = m.add('warrior', 0, 20, 20);
  m.ready();
  return { m, u };
};

/** Lets a hero fall from just above a spot and come to rest. */
const dropAt = (m: Match, u: Unit, x: number, z: number, from: number): void => {
  m.place(u, x, z, from);
  m.run(1.5);
};

const standsAt = (u: Unit, top: number): void => {
  expect(u.grounded).toBe(true);
  expect(Math.abs(u.pos.y - (top + GAP))).toBeLessThan(NEAR);
};

/**
 * Runs north at something and jumps `lead` metres short of touching it, as a player does: forward held
 * all the way, and let go once they are standing on it. Returns the fastest the hero went along the ground.
 */
const runAndJumpAt = (m: Match, u: Unit, x: number, nearFace: number, top: number, lead: number): number => {
  m.place(u, x, nearFace + 0.4 + 4, GAP);
  m.face(u, 0);
  m.hold(u, { moveZ: 1 });
  let pressed = false, fastest = 0;
  for (let k = 0; k < 240; k++) {
    const gap = u.pos.z - nearFace - 0.4;
    const press = !pressed && gap <= lead;
    if (press) pressed = true;
    m.ticks(1, press ? [[u, { buttons: BTN.JUMP }]] : []);
    fastest = Math.max(fastest, m.speed(u));
    if (u.grounded && u.pos.y > top - 0.02) m.release(u);
  }
  m.release(u);
  return fastest;
};

describe('feet on any part of a level top hold a hero up', () => {
  it('stands level on the edge of a crate with most of the body out over the drop', () => {
    const { m, u } = setUp();
    dropAt(m, u, CRATE.x + CRATE.half + 0.3, CRATE.z, CRATE.top + 0.5);
    standsAt(u, CRATE.top);
    expect(Math.abs(u.pos.x - (CRATE.x + CRATE.half + 0.3))).toBeLessThan(0.02);
    // And goes on standing there.
    m.run(2);
    standsAt(u, CRATE.top);
  });

  it('falls past a crate when no part of the feet is over it', () => {
    const { m, u } = setUp();
    dropAt(m, u, CRATE.x + CRATE.half + 0.45, CRATE.z, CRATE.top + 0.5);
    standsAt(u, 0);
  });

  it('stands on the rim of a barrel', () => {
    const { m, u } = setUp();
    dropAt(m, u, BARREL.x + BARREL.radius + 0.25, BARREL.z, BARREL.top + 0.5);
    standsAt(u, BARREL.top);
  });

  it('stands on a rail thinner than the body, from beside its middle line', () => {
    const { m, u } = setUp();
    dropAt(m, u, RAIL.x, RAIL.z + 0.4, RAIL.top + 0.5);
    standsAt(u, RAIL.top);
    m.run(2);
    standsAt(u, RAIL.top);
  });

  it('walks off an edge level and then falls: it never sinks down the side while standing', () => {
    const { m, u } = setUp();
    dropAt(m, u, CRATE.x, CRATE.z, CRATE.top + 0.2);
    standsAt(u, CRATE.top);
    m.face(u, 0);
    m.hold(u, { moveX: 0.2 }); // A slow walk east, so that every part of the way off is seen.
    let sunk = 0, fell = false;
    for (let k = 0; k < 240; k++) {
      m.ticks(1);
      if (u.grounded && u.pos.y > 0.1 && u.pos.y < CRATE.top + GAP - NEAR) sunk++;
      if (!u.grounded) fell = true;
    }
    expect(fell).toBe(true);
    expect(sunk).toBe(0);
    standsAt(u, 0);
  });
});

describe('a jump that all but clears something ends on top of it', () => {
  it('gets onto a cart too tall to clear, from a run, a standing start and off its middle', () => {
    const { m, u } = setUp();
    for (const lead of [0.05, 0.6, 1.2]) {
      for (const off of [0, 0.7, -0.9]) {
        const fastest = runAndJumpAt(m, u, CART.x + off, CART.z + CART.half, CART.top, lead);
        standsAt(u, CART.top);
        // Being put up onto the ledge is a change of place and not a push.
        expect(fastest).toBeLessThan(HERO_DATA.warrior.moveSpeed + 0.05);
      }
    }
  });

  it('gets onto a round shrine met well off its middle', () => {
    const { m, u } = setUp();
    for (const off of [0, 0.7, -0.7]) {
      // The near face of a round thing is further off the further from its middle it is met.
      const nearFace = SHRINE.z + Math.sqrt(SHRINE.radius ** 2 - off ** 2);
      runAndJumpAt(m, u, SHRINE.x + off, nearFace, SHRINE.top, 0.5);
      standsAt(u, SHRINE.top);
    }
  });

  it('goes the full height of a jump however it meets a wall on the way up', () => {
    const { m, u } = setUp();
    // A wall brushed while rising used to end the jump there, about one time in ten.
    let seed = 7;
    const random = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const face = TALL.z + TALL.half;
    for (let i = 0; i < 120; i++) {
      const yaw = (random() * 2 - 1) * 0.5, lead = 0.03 + random() * 1.3, off = (random() * 2 - 1) * 0.6;
      m.place(u, TALL.x + off + Math.sin(yaw) * 3, face + 0.4 + Math.cos(yaw) * 3, GAP);
      m.face(u, yaw);
      m.hold(u, { moveZ: 1 });
      let pressed = false, apex = 0;
      for (let k = 0; k < 110; k++) {
        const press = !pressed && u.pos.z - face - 0.4 <= lead;
        if (press) pressed = true;
        m.ticks(1, press ? [[u, { buttons: BTN.JUMP }]] : []);
        apex = Math.max(apex, u.pos.y);
      }
      expect(pressed).toBe(true);
      expect(apex).toBeGreaterThan(1.2);
    }
  });

  it('does not hang on the rim of something out of reach', () => {
    const { m, u } = setUp();
    m.place(u, TALL.x, TALL.z + TALL.half + 0.4 + 2, GAP);
    m.face(u, 0);
    m.hold(u, { moveZ: 1 });
    let hung = 0;
    for (let k = 0; k < 300; k++) {
      // Jumping at it over and over, pushing into it all the while.
      m.ticks(1, k % 50 === 20 ? [[u, { buttons: BTN.JUMP }]] : []);
      if (u.grounded && u.pos.y > 0.1) hung++;
    }
    expect(hung).toBe(0);
    m.release(u);
    m.run(1);
    standsAt(u, 0);
  });

  it('lets a hero who came down on a corner too steep to stand on slide off it at once', () => {
    const { m, u } = setUp();
    // The body is over the corner and the feet are not: 0.38 past the edge, where the feet reach 0.36.
    m.place(u, CRATE.x + CRATE.half + 0.38, CRATE.z, CRATE.top + 0.5);
    let landing = 0;
    for (let k = 0; k < 90; k++) {
      m.ticks(1);
      if (u.grounded && u.pos.y > 0.1) throw new Error(`Stood at height ${u.pos.y} beside the crate`);
    }
    for (const e of m.of('land')) landing = Math.max(landing, e.speed);
    standsAt(u, 0);
    // No faster than a clean fall from where they started.
    expect(landing).toBeLessThan(Math.sqrt(2 * MOVE.gravity * (CRATE.top + 0.5)) + 0.5);
  });
});

describe('the ways up and down that worked before still do', () => {
  it('walks down the stairs of the dais in the yard without ever leaving the ground', () => {
    const { m, u } = setUp(YARD);
    dropAt(m, u, 0, -4, 1.3);
    standsAt(u, 1.2);
    m.face(u, -Math.PI / 2); // East, down the steps.
    m.hold(u, { moveZ: 1 });
    for (let k = 0; k < 110; k++) {
      m.ticks(1);
      expect(u.grounded).toBe(true);
    }
    standsAt(u, 0);
    expect(u.pos.x).toBeGreaterThan(9);
  });

  it('walks up them again', () => {
    const { m, u } = setUp(YARD);
    dropAt(m, u, 10, -4, 0.1);
    m.face(u, Math.PI / 2);
    m.hold(u, { moveZ: 1 });
    for (let k = 0; k < 110; k++) {
      m.ticks(1);
      expect(u.grounded).toBe(true);
    }
    standsAt(u, 1.2);
  });

  it('is not lifted by leaning on something overhead: the side of the plank ramp in the yard', () => {
    const { m, u } = setUp(YARD);
    dropAt(m, u, 12, -13.96, 0.1);
    m.face(u, 0);
    m.hold(u, { moveX: 1 }); // East, into the side of the ramp where it is head high.
    for (let k = 0; k < 240; k++) {
      m.ticks(1);
      expect(u.pos.y).toBeLessThan(0.1);
    }
  });
});
