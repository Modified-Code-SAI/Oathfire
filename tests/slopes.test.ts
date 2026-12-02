// Slopes. A hero walks up any slope they can stand on at their usual pace along it: a steep roof is not
// climbed at half speed. Walking down one keeps them on it. One too steep to stand on cannot be walked up.

import { beforeAll, describe, expect, it } from 'vitest';
import { HERO_DATA, MOVE } from '../src/sim/data';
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
