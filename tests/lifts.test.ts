// Rope lifts. A hero standing by a lift's rope who jumps takes hold of it and is hauled up to stand on the high
// ground at its head, in about a second. Further from the rope a jump is only a jump. An enemy standing where the
// ride ends holds the rope fast, and a knock on the way up pulls the rider off.

import { beforeAll, describe, expect, it } from 'vitest';
import { LIFT, ticks } from '../src/sim/data';
import { type MapDef, type Piece, box } from '../src/sim/map';
import { MATCH_MAPS } from '../src/sim/maps';
import { initPhysics } from '../src/sim/physics';
import { BTN } from '../src/sim/types';
import { v3 } from '../src/sim/vec';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

/** A tower 5 m high, 6 m across, its south face on z = 0, and a rope hung a metre out from that face. */
const TALL = 5;
const pieces: Piece[] = [box(v3(0, -1, 0), v3(40, 1, 40), 'grass', 'ground'), box(v3(0, TALL / 2, -3), v3(3, TALL / 2, 3), 'stone', 'dais')];
const FOOT = v3(0, 0, 1);
const HEAD = v3(0, TALL, -1.4);
const TOWER: MapDef = { id: 'tower', name: 'Tower', pieces, spawns: [{ pos: v3(0, 0, 20), yaw: 0 }], dummies: [], killY: -20, lifts: [{ foot: FOOT, head: HEAD, arm: v3(1.2, TALL + 3, -0.2), post: true }] };
/** How long the ride up this rope takes, and a little over. */
const RIDE = LIFT.baseTime + TALL * LIFT.timePerMetre;

describe('a rope lift', () => {
  it('hauls a hero who jumps by its rope up to stand at its head, in about a second', () => {
    const m = new Match(TOWER);
    const u = m.add('warrior', 0, FOOT.x + 0.6, FOOT.z + 0.4);
    m.ready();
    m.tap(u, BTN.JUMP);
    expect(m.count('lift')).toBe(1);
    // Partway up, under the rope and off the ground.
    m.ticks(ticks(RIDE * 0.4));
    expect(u.pos.y).toBeGreaterThan(1.5);
    expect(Math.hypot(u.pos.x - FOOT.x, u.pos.z - FOOT.z)).toBeLessThan(0.2);
    m.run(RIDE * 0.6 + 0.3);
    expect(RIDE).toBeLessThan(1.2);
    expect(u.pos.y).toBeCloseTo(TALL, 1);
    expect(u.pos.z).toBeLessThan(-0.6);
    expect(u.grounded).toBe(true);
    // Up there, a jump is a jump.
    m.tap(u, BTN.JUMP);
    m.run(0.2);
    expect(u.pos.y).toBeGreaterThan(TALL + 0.3);
    expect(m.count('lift')).toBe(1);
  });

  it('is not taken by a jump further from the rope', () => {
    const m = new Match(TOWER);
    const u = m.add('warrior', 0, FOOT.x + LIFT.reach + 0.4, FOOT.z + 0.5);
    m.ready();
    m.tap(u, BTN.JUMP);
    m.run(1.5);
    expect(m.count('lift')).toBe(0);
    expect(u.pos.y).toBeLessThan(0.1);
  });

  it('is held fast by an enemy standing where the ride ends', () => {
    const m = new Match(TOWER);
    const u = m.add('warrior', 0, FOOT.x, FOOT.z + 0.3);
    const foe = m.add('warrior', 1, HEAD.x, HEAD.z);
    m.place(foe, HEAD.x, HEAD.z, TALL + 0.02);
    m.ready();
    m.run(0.3);
    m.tap(u, BTN.JUMP);
    m.run(RIDE + 0.3);
    expect(m.count('lift')).toBe(0);
    expect(u.pos.y).toBeLessThan(0.1);
  });

  it('lets go of a rider who is knocked on the way up', () => {
    const m = new Match(TOWER);
    const u = m.add('warrior', 0, FOOT.x, FOOT.z + 0.3);
    m.ready();
    m.tap(u, BTN.JUMP);
    m.ticks(ticks(RIDE * 0.5));
    u.knockUntil = m.sim.tick + 3;
    m.run(2);
    expect(u.hero!.climb).toBeNull();
    expect(u.pos.y).toBeLessThan(0.1);
  });
});

describe("every map's rope lifts", () => {
  for (const map of Object.values(MATCH_MAPS)) {
    for (const [i, lift] of (map.lifts ?? []).entries()) {
      it(`on ${map.name}, lift ${i + 1} takes a hero from its foot to its head`, () => {
        const m = new Match(map);
        const u = m.add('warrior', 0, lift.foot.x, lift.foot.z);
        m.place(u, lift.foot.x, lift.foot.z, lift.foot.y + 0.02);
        m.ready();
        m.run(0.3);
        // Standing at the foot, on the ground there.
        expect(u.grounded).toBe(true);
        expect(u.pos.y).toBeCloseTo(lift.foot.y, 1);
        m.tap(u, BTN.JUMP);
        expect(m.count('lift')).toBe(1);
        m.run(LIFT.baseTime + (lift.head.y - lift.foot.y) * LIFT.timePerMetre + 0.4);
        // Standing on the high ground at the head, and staying there.
        expect(u.grounded).toBe(true);
        expect(u.pos.y).toBeCloseTo(lift.head.y, 1);
        expect(Math.hypot(u.pos.x - lift.head.x, u.pos.z - lift.head.z)).toBeLessThan(1.2);
      });
    }
  }
});
