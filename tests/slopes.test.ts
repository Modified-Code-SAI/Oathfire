// Slopes. A hero walks up any slope they can stand on at their usual pace along it: a steep roof is not
// climbed at half speed. Walking down one keeps them on it. One too steep to stand on cannot be walked up.

import { beforeAll, describe, expect, it } from 'vitest';
import { HERO_DATA, MOVE } from '../src/sim/data';
import { BTN } from '../src/sim/types';
import { type MapDef, type Piece, box, ramp } from '../src/sim/map';
import { initPhysics } from '../src/sim/physics';
import { v3 } from '../src/sim/vec';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

const PITCHES = [15, 30, 40, 45, 55];
const LENGTH = 10;
const xOf = (i: number): number => -24 + i * 10;
const riseOf = (deg: number): number => Math.tan((deg * Math.PI) / 180) * LENGTH;

// A ramp of each pitch running north from z = 10, with a platform at its top.
const pieces: Piece[] = [box(v3(0, -1, 0), v3(60, 1, 60), 'grass', 'ground')];
PITCHES.forEach((deg, i) => {
  const rise = riseOf(deg);
  pieces.push(ramp(v3(xOf(i), 0, 10), v3(xOf(i), rise, 10 - LENGTH), 4, 'stone', 0.6));
  pieces.push(box(v3(xOf(i), rise / 2 - 0.3, 10 - LENGTH - 3), v3(2, rise / 2 + 0.3, 3), 'stone', 'dais'));
});
const HILLS: MapDef = { id: 'hills', name: 'Hills', pieces, spawns: [{ pos: v3(0, 0, 30), yaw: 0 }], dummies: [], killY: -20 };

describe('a slope', () => {
  for (const [i, deg] of PITCHES.entries()) {
    if (deg > MOVE.maxSlopeDegrees) continue;
    it(`of ${deg} degrees is walked up at the usual pace along it`, () => {
      const m = new Match(HILLS);
      const u = m.add('warrior', 0, xOf(i), 11);
      m.ready();
      m.face(u, 0);
      m.hold(u, { moveZ: 1 });
      m.run(0.4);
      expect(u.pos.y).toBeGreaterThan(0.2);
      const from = { ...u.pos };
      m.run(0.8);
      const along = Math.hypot(u.pos.x - from.x, u.pos.y - from.y, u.pos.z - from.z) / 0.8;
      expect(along).toBeGreaterThan(HERO_DATA.warrior.moveSpeed * 0.97);
      expect(along).toBeLessThan(HERO_DATA.warrior.moveSpeed * 1.03);
      expect(u.grounded).toBe(true);
    });

    it(`of ${deg} degrees is walked down without leaving it`, () => {
      const m = new Match(HILLS);
      const u = m.add('warrior', 0, xOf(i), -1.5);
      m.place(u, xOf(i), -1.5, riseOf(deg) + 0.03);
      m.ready();
      m.face(u, Math.PI);
      m.hold(u, { moveZ: 1 });
      let air = 0;
      for (let k = 0; k < 150; k++) {
        m.ticks(1);
        if (!u.grounded) air++;
      }
      expect(air).toBe(0);
      expect(u.pos.y).toBeLessThan(0.1);
    });
  }

  it('too steep to stand on cannot be walked up', () => {
    const i = PITCHES.indexOf(55);
    const m = new Match(HILLS);
    const u = m.add('warrior', 0, xOf(i), 11);
    m.ready();
    m.face(u, 0);
    m.hold(u, { moveZ: 1 });
    m.run(3);
    expect(u.pos.y).toBeLessThan(1);
  });

  it('still takes away the speed of a hero walked into a wall on it', () => {
    // A wall across the 30 degree ramp, part way up.
    const i = PITCHES.indexOf(30);
    const map: MapDef = { ...HILLS, pieces: [...pieces, box(v3(xOf(i), 3, 5), v3(2, 3, 0.2), 'stone', 'wall')] };
    const m = new Match(map);
    const u = m.add('warrior', 0, xOf(i), 11);
    m.ready();
    m.face(u, 0);
    m.hold(u, { moveZ: 1 });
    m.run(2);
    expect(u.pos.z).toBeGreaterThan(5);
    expect(m.speed(u)).toBeLessThan(0.5);
  });
});

describe('a jump up a slope', () => {
  // From a run, jumped at its foot from before it, at it, or a way up it, at places all through a tick.
  const jumps = (i: number, check: (m: Match, u: ReturnType<Match['add']>, at: string) => void): void => {
    for (const before of [1.8, 1, 0.3, -1, -2.5]) {
      for (let k = 0; k < 4; k++) {
        const m = new Match(HILLS);
        const u = m.add('warrior', 0, xOf(i), 16 + k * 0.025);
        m.ready();
        m.face(u, 0);
        m.hold(u, { moveZ: 1 });
        while (u.pos.z > 10 + before) m.ticks(1);
        m.tap(u, BTN.JUMP);
        check(m, u, `jumped ${before} m before its foot, phase ${k}`);
      }
    }
  };

  for (const [i, deg] of PITCHES.entries()) {
    if (deg > MOVE.maxSlopeDegrees) continue;
    it(`of ${deg} degrees comes down on it and runs on up at the pace it came at`, () => {
      const run = HERO_DATA.warrior.moveSpeed;
      jumps(i, (m, u, at) => {
        let slowest = Infinity;
        let landed = -1;
        for (let t = 0; t < 70 && (landed < 0 || t <= landed + 3); t++) {
          m.ticks(1);
          if (landed < 0 && u.grounded) landed = t;
          if (landed >= 0) slowest = Math.min(slowest, m.speed(u));
        }
        expect(landed, at).toBeGreaterThan(0);
        // It used to take half the run or more off a hero touching down on a slope of 30 degrees or more.
        expect(slowest, at).toBeGreaterThan(run * 0.95);
        // And from 40 degrees on, the hero took hold of the slope in the air and pulled up it at a standstill.
        expect(m.count('climb'), at).toBe(0);
      });
    });
  }
});

// Slopes a little too steep to stand on, between the steepest that can be walked (50.5 degrees) and 55: the physics
// engine's walker would not let a body slide down one of these, so a hero who jumped at one and kept pushing into
// it was held up in the air against it, for as long as they pushed, unable to stand or fall.
const STEEP = [51, 53, 55];
const steepX = (i: number): number => -8 + i * 8;
const steepPieces: Piece[] = [box(v3(0, -1, 0), v3(30, 1, 30), 'grass', 'ground')];
STEEP.forEach((deg, i) => steepPieces.push(ramp(v3(steepX(i), 0, 10), v3(steepX(i), Math.tan((deg * Math.PI) / 180) * 4, 6), 4, 'stone', 0.6)));
const CRAGS: MapDef = { id: 'crags', name: 'Crags', pieces: steepPieces, spawns: [{ pos: v3(0, 0, 20), yaw: 0 }], dummies: [], killY: -20 };

describe('a slope too steep to stand on', () => {
  for (const [i, deg] of STEEP.entries()) {
    it(`of ${deg} degrees lets a hero who jumps at it and pushes on slide down it, never holding them in the air`, () => {
      for (const yaw of [0, 0.4, -0.8]) {
        for (let jumpAt = 0; jumpAt < 24; jumpAt += 4) {
          const m = new Match(CRAGS);
          const u = m.add('warrior', 0, steepX(i), 11.5);
          m.ready();
          m.face(u, yaw);
          m.hold(u, { moveZ: 1 });
          let held = 0;
          let longest = 0;
          for (let k = 0; k < 150; k++) {
            const { x, z } = u.pos;
            m.ticks(1, k === jumpAt ? [[u, { buttons: BTN.JUMP, moveZ: 1 }]] : []);
            held = !u.grounded && Math.hypot(u.pos.x - x, u.pos.z - z) < 0.02 && Math.abs(u.vel.y) < 0.4 ? held + 1 : 0;
            longest = Math.max(longest, held);
          }
          expect(longest, `turned ${yaw}, jumped on tick ${jumpAt}`).toBeLessThan(6);
          expect(u.pos.y).toBeLessThan(1);
        }
      }
    });
  }
});
