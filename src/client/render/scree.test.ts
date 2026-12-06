import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { box, type Piece } from '../../sim/map';
import { QUARRY } from '../../sim/maps/quarry';
import { ANKLE, CHIP, REACH, SHED_FROM, STONE_SHAPES, chipShapesOf, screeOf, stoneShapes } from './scree';

const v = (x: number, y: number, z: number) => ({ x, y, z });

/** A pit cut 4 m down into flat land: one floor, and a block of stone left standing in the middle of it. */
const pit = (): Piece[] => [
  box(v(0, -4.5, 0), v(10, 0.5, 10), 'stone', 'cut'),
  box(v(0, -2, 0), v(2, 2, 3), 'stone', 'cut'),
];
/** A face of stone 4 m tall standing on the land. */
const block = (): Piece[] => [box(v(0, 2, 0), v(2, 2, 3), 'stone', 'cut')];

describe('a quarry\'s waste stone', () => {
  it('lies heaped at the foot of a cut face, on its floor and clear of the stone', () => {
    const stones = screeOf(block());
    const heaped = stones;
    expect(heaped.length).toBeGreaterThan(20);
    for (const s of heaped) {
      // Out in front of one of the block's faces, not inside it, and within a couple of metres of it.
      const outX = Math.abs(s.x) - 2, outZ = Math.abs(s.z) - 3;
      expect(Math.max(outX, outZ)).toBeGreaterThan(0);
      expect(Math.max(outX, outZ)).toBeLessThan(2.2);
      // Bedded in the floor, and no higher than an ankle anywhere a hero brushing the face could stand in it: the
      // stones are drawn only, and a knee-high one would stand up through a leg.
      expect(s.y).toBeGreaterThan(-s.size[1] * 0.5);
      if (Math.max(outX, outZ) - s.size[0] * 0.6 < REACH) expect(s.y + s.size[1] * 0.45).toBeLessThanOrEqual(ANKLE + 1e-6);
    }
    // Big spalls in against the face, small chips further out: on average the far ones are the smaller.
    const out = (s: (typeof stones)[number]) => Math.max(Math.abs(s.x) - 2, Math.abs(s.z) - 3);
    const near = heaped.filter((s) => out(s) < 0.5), far = heaped.filter((s) => out(s) > 0.9);
    const mean = (l: typeof stones) => l.reduce((t, s) => t + s.size[0], 0) / l.length;
    expect(near.length).toBeGreaterThan(0);
    expect(far.length).toBeGreaterThan(0);
    expect(mean(near)).toBeGreaterThan(mean(far));
  });

  it('is strewn as chips over a floor cut lower than the land', () => {
    const stones = screeOf(pit());
    // The block in the middle of the pit sheds as one on the land does, onto the pit's floor.
    expect(stones.filter((s) => Math.max(Math.abs(s.x) - 2, Math.abs(s.z) - 3) < 2.2).length).toBeGreaterThan(20);
    const chips = stones.filter((s) => Math.max(Math.abs(s.x) - 2, Math.abs(s.z) - 3) > 2.5);
    expect(chips.length).toBeGreaterThan(5);
    for (const c of chips) {
      expect(c.size[0]).toBeLessThan(0.2);
      expect(Math.abs(c.y + 4)).toBeLessThan(0.05);
      expect(Math.max(Math.abs(c.x), Math.abs(c.z))).toBeLessThan(10);
    }
    // None on the land, or on a block's top.
    expect(stones.every((s) => s.y < -3.5)).toBe(true);
  });

  it('is shed only by an open face tall enough to have been worked', () => {
    // A face lower than a step sheds nothing.
    expect(screeOf([box(v(0, 0.5 * SHED_FROM - 0.05, 0), v(2, 0.5 * SHED_FROM - 0.05, 2), 'stone', 'cut')])).toHaveLength(0);
    // Nor does a face standing on nothing, nor one backed against another piece.
    expect(screeOf([box(v(0, 3, 0), v(2, 2, 2), 'stone', 'cut')])).toHaveLength(0);
    const backed = screeOf([box(v(0, 2, 0), v(2, 2, 2), 'stone', 'cut'), box(v(0, 2, 0), v(3, 2, 3), 'stone', 'wall')]);
    expect(backed).toHaveLength(0);
    // And only cut stone sheds: a wall built of laid blocks does not.
    expect(screeOf([box(v(0, 2, 0), v(2, 2, 2), 'stone', 'wall')])).toHaveLength(0);
  });

  it('follows a face that is turned', () => {
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 4);
    const block = box(v(0, 2, 0), v(2, 2, 2), 'stone', 'cut', { x: turn.x, y: turn.y, z: turn.z, w: turn.w });
    const stones = screeOf([block]);
    expect(stones.length).toBeGreaterThan(10);
    const inverse = turn.clone().invert();
    for (const s of stones) {
      const at = new THREE.Vector3(s.x, 0, s.z).applyQuaternion(inverse);
      expect(Math.max(Math.abs(at.x), Math.abs(at.z))).toBeGreaterThan(2);
    }
  });

  it('is the same every time for the same quarry, and never inside its stone', () => {
    const a = screeOf(QUARRY.pieces), b = screeOf(QUARRY.pieces);
    expect(a).toEqual(b);
    // Enough to read along every face, few enough to cost nothing (each stone is 20 triangles in one batch).
    expect(a.length).toBeGreaterThan(600);
    expect(a.length).toBeLessThan(2500);
    const solid = QUARRY.pieces.filter((p) => p.style !== 'barrier' && p.shape === 'box');
    const at = new THREE.Vector3(), q = new THREE.Quaternion();
    for (const s of a) {
      for (const p of solid) {
        if (p.shape !== 'box') continue;
        at.set(s.x - p.pos.x, s.y + s.size[1] * 0.3 - p.pos.y, s.z - p.pos.z).applyQuaternion(q.set(p.rot.x, p.rot.y, p.rot.z, p.rot.w).invert());
        // A chip may tuck a hair under the toe of a ramp, no more.
        const inside = Math.abs(at.x) < p.half.x - 0.02 && Math.abs(at.y) < p.half.y - 0.02 && Math.abs(at.z) < p.half.z - 0.02;
        expect(inside).toBe(false);
      }
      expect(s.shape).toBeGreaterThanOrEqual(0);
      expect(s.shape).toBeLessThan(STONE_SHAPES);
    }
  });

  it('is drawn from a few shapes of broken stone, a unit across and lying flatter than they are wide', () => {
    const shapes = stoneShapes();
    expect(shapes).toHaveLength(STONE_SHAPES);
    expect(stoneShapes()).toBe(shapes);
    for (const geo of shapes) {
      geo.computeBoundingBox();
      const size = geo.boundingBox!.getSize(new THREE.Vector3());
      expect(size.x).toBeGreaterThan(0.75);
      expect(size.x).toBeLessThan(1.25);
      expect(size.y).toBeLessThan(size.x);
      // Few faces: a stone is a handful of broken planes, and there are a great many of them.
      expect(geo.getAttribute('position').count / 3).toBeLessThanOrEqual(20);
    }
    // Chips are fewer-sided still.
    const chips = chipShapesOf();
    expect(chips).toHaveLength(STONE_SHAPES);
    for (const geo of chips) expect(geo.getAttribute('position').count / 3).toBeLessThanOrEqual(8);
    expect(CHIP).toBeGreaterThan(0.15);
    // No two alike.
    const first = (g: THREE.BufferGeometry) => Array.from((g.getAttribute('position') as THREE.BufferAttribute).array.slice(0, 9));
    expect(first(shapes[0]!)).not.toEqual(first(shapes[1]!));
  });

  it("stands no higher than an ankle within a hero's reach of any face in Hewnhollow", () => {
    const stones = screeOf(QUARRY.pieces);
    expect(stones.length).toBeGreaterThan(800);
    // Measured as the stone's top over its floor: its middle less the share of it bedded in the floor.
    const tall = stones.filter((s) => s.size[0] >= CHIP && s.y + s.size[1] * 0.45 > ANKLE + 1e-6);
    // Every spall and slab lies within reach of its face, so none stands taller.
    expect(tall.length).toBe(0);
  });
});
