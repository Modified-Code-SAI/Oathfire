// Blinks over uneven ground. A blink stopped by a stair, a kerb or a slope that could be walked up takes the rest
// of its way over the ground, up it and on, as far across the map as it would have gone on the level. A wall met
// at a slant is slid along; one met near enough head on, or anything too high to step up, still stops it.

import { beforeAll, describe, expect, it } from 'vitest';
import { PYROMANCER as P, ROGUE as R } from '../src/sim/data';
import { type MapDef, type Piece, box, ramp } from '../src/sim/map';
import { initPhysics } from '../src/sim/physics';
import { BTN, type Unit } from '../src/sim/types';
import { v3 } from '../src/sim/vec';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

const GROUND = box(v3(0, -1, -10), v3(20, 1, 30), 'grass', 'ground');
const course = (...pieces: Piece[]): MapDef => ({ id: 'course', name: 'Course', pieces: [GROUND, ...pieces], spawns: [{ pos: v3(0, 0, 10), yaw: 0 }], dummies: [], killY: -20 });

/** Ten stairs 0.2 m high and 0.4 m deep, from z = -1 up to a landing 2 m up that runs on to z = `end`. */
const STAIRS = 10;
const stairs = (end: number): Piece[] =>
  Array.from({ length: STAIRS }, (_, i) => {
    const near = -1 - 0.4 * i;
    return box(v3(0, 0.1 * (i + 1), (near + end) / 2), v3(2, 0.1 * (i + 1), (near - end) / 2), 'stone', 'step');
  });
/** The height of the stairs' top at `z`. */
const stairTop = (z: number): number => (z > -1 ? 0 : 0.2 * Math.min(STAIRS, Math.floor((-1 - z) / 0.4) + 1));
const SLOPE = (30 * Math.PI) / 180;

/** A pyromancer (or another hero) at the origin facing north, settled on the ground, with her F ready. */
const standing = (map: MapDef, hero: 'pyromancer' | 'rogue' = 'pyromancer', f = 0): { m: Match; u: Unit } => {
  const m = new Match(map);
  const u = m.add(hero, 0, 0, 0, undefined, { f });
  m.ready();
  m.face(u, 0, 0);
  return { m, u };
};

describe('a blink', () => {
  it('goes on up a flight of stairs it meets, instead of stopping at the first one', () => {
    const { m, u } = standing(course(...stairs(-14)));
    m.tap(u, BTN.F);
    expect(m.count('teleport')).toBe(1);
    // As far across the map as on the level, and on the landing at the top.
    expect(-u.pos.z).toBeGreaterThan(P.emberstep.distance - 0.4);
    expect(-u.pos.z).toBeLessThan(P.emberstep.distance + 0.1);
    expect(u.pos.y).toBeCloseTo(2, 1);
    expect(u.grounded).toBe(true);
    expect(Math.abs(u.pos.x)).toBeLessThan(0.05);
  });

  it('goes on up a slope, as far across the map as on the level', () => {
    const { m, u } = standing(course(ramp(v3(0, 0, -1), v3(0, Math.tan(SLOPE) * 14, -15), 3, 'stone', 0.6)));
    m.tap(u, BTN.F);
    expect(-u.pos.z).toBeGreaterThan(P.emberstep.distance - 0.4);
    expect(-u.pos.z).toBeLessThan(P.emberstep.distance + 0.1);
    expect(u.pos.y).toBeCloseTo(Math.tan(SLOPE) * (-u.pos.z - 1), 0);
    expect(u.grounded).toBe(true);
  });

  it('goes on over a kerb', () => {
    const { m, u } = standing(course(box(v3(0, 0.15, -11), v3(2, 0.15, 10), 'stone', 'step')));
    m.tap(u, BTN.F);
    expect(-u.pos.z).toBeGreaterThan(P.emberstep.distance - 0.4);
    expect(u.pos.y).toBeCloseTo(0.3, 1);
    expect(u.grounded).toBe(true);
  });

  it('goes on up the stairs when aimed a little above them, too', () => {
    const { m, u } = standing(course(...stairs(-14)));
    m.face(u, 0, 0.15);
    m.tap(u, BTN.F);
    expect(-u.pos.z).toBeGreaterThan(7);
    expect(u.pos.y).toBeCloseTo(2, 1);
  });

  it('runs on off the top of stairs that end in a drop, and comes down beyond', () => {
    const { m, u } = standing(course(...stairs(-5)));
    m.tap(u, BTN.F);
    expect(-u.pos.z).toBeGreaterThan(P.emberstep.distance - 0.4);
    expect(u.grounded).toBe(false);
    m.run(1);
    expect(u.grounded).toBe(true);
    expect(u.pos.y).toBeLessThan(0.05);
    expect(-u.pos.z).toBeGreaterThan(P.emberstep.distance - 0.4);
  });

  it('takes the rogue up a slope to the spot she aims at, and back', () => {
    const { m, u } = standing(course(ramp(v3(0, 0, -1), v3(0, Math.tan(SLOPE) * 14, -15), 3, 'stone', 0.6)), 'rogue');
    const spot = v3(0, Math.tan(SLOPE) * 5, -6);
    m.look(u, spot);
    m.tap(u, BTN.F);
    expect(Math.hypot(u.pos.x - spot.x, u.pos.z - spot.z)).toBeLessThan(0.5);
    expect(u.pos.y).toBeCloseTo(spot.y, 0);
    expect(u.grounded).toBe(true);
    // And back down to where she set out, with a second press.
    m.run(0.5);
    expect(R.duskstep.returnWindow).toBeGreaterThan(0.5);
    m.tap(u, BTN.F);
    expect(Math.hypot(u.pos.x, u.pos.z)).toBeLessThan(0.2);
  });

  it('slides along a wall it meets at a slant, and stays on its own side of it', () => {
    // A wall that crosses her way 3 m ahead, turned 20 degrees from it.
    const turn = (20 * Math.PI) / 180;
    const d = v3(Math.sin(turn), 0, -Math.cos(turn));
    const at = v3(5 * d.x, 1, -3 + 5 * d.z);
    const wall = box(at, v3(0.2, 1, 7), 'stone', 'wall', { x: 0, y: Math.sin(-turn / 2), z: 0, w: Math.cos(-turn / 2) });
    const { m, u } = standing(course(wall));
    m.tap(u, BTN.F);
    // On along it, a good way past where the straight line met it...
    expect(u.pos.z).toBeLessThan(-6.5);
    expect(u.pos.x).toBeGreaterThan(1);
    // ...and never through it.
    const side = (u.pos.x - 0) * Math.cos(turn) + (u.pos.z + 3) * Math.sin(turn);
    expect(side).toBeGreaterThan(0.2 + u.radius - 0.05);
  });

  it('stops at a wall met near enough head on, and does not creep along it to its end', () => {
    // A crate a little off to one side of straight ahead.
    const { m, u } = standing(course(box(v3(0.4, 0.6, -1.5), v3(0.6, 0.6, 0.6), 'wood', 'crate')));
    m.face(u, 0.05, 0);
    m.tap(u, BTN.F);
    expect(u.pos.z).toBeGreaterThan(-0.6);
    expect(Math.abs(u.pos.x)).toBeLessThan(0.2);
  });

  it('stops at anything too high to step up onto', () => {
    const { m, u } = standing(course(box(v3(0, 0.4, -3.5), v3(2, 0.4, 0.5), 'stone', 'wall')));
    m.tap(u, BTN.F);
    expect(u.pos.z).toBeGreaterThan(-3 + u.radius - 0.01);
    expect(u.pos.z).toBeLessThan(-2);
  });
});

describe('the trail of an Emberstep up a flight of stairs', () => {
  it('lies on the stairs all the way up, not inside them', () => {
    const { m, u } = standing(course(...stairs(-14)));
    m.tap(u, BTN.F);
    const trail = m.of('zone').filter((z) => z.kind === 'emberTrail');
    expect(trail.length).toBeGreaterThanOrEqual(Math.floor(P.emberstep.distance / P.emberstep.trailStep));
    for (const z of trail) expect(Math.abs(z.pos.y - stairTop(z.pos.z))).toBeLessThan(0.06);
    // From where she stood to where she stands now, with no gap a foe could stand in.
    const along = trail.map((z) => -z.pos.z).sort((a, b) => a - b);
    expect(along[0]!).toBeLessThan(0.2);
    expect(along[along.length - 1]!).toBeGreaterThan(-u.pos.z - 0.2);
    for (let i = 1; i < along.length; i++) expect(along[i]! - along[i - 1]!).toBeLessThan(P.emberstep.trailRadius * 2);
  });
});
