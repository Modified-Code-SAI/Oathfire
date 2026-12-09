import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ground } from './footIk';
import { SLOPE, gradeAlong, slopeLean } from './slope';

/** Ground rising toward +x at `rise` metres a metre past x = 0, flat before it. */
const ramp = (rise: number): Ground => (x, _z, _near, normal) => {
  normal.set(0, 1, 0);
  return Math.max(0, x) * rise;
};
/** Stairs of 0.2 m risers and 0.3 m treads toward +z. */
const stairs: Ground = (_x, z, _near, normal) => {
  normal.set(0, 1, 0);
  return Math.max(0, Math.floor(z / 0.3) + 1) * 0.2;
};
const n = new THREE.Vector3();

describe('leaning into slopes', () => {
  it('reads the rise of a ramp along the way the body runs, and its fall the other way', () => {
    expect(gradeAlong(ramp(0.5), 3, 1.5, 0, 1, 0, n)).toBeCloseTo(0.5, 5);
    expect(gradeAlong(ramp(0.5), 3, 1.5, 0, -1, 0, n)).toBeCloseTo(-0.5, 5);
    // Across it, level.
    expect(gradeAlong(ramp(0.5), 3, 1.5, 0, 0, 1, n)).toBeCloseTo(0, 5);
    expect(gradeAlong(ramp(0.5), -3, 0, 0, 1, 0, n)).toBe(0);
  });

  it('reads stairs as the slope they make, whatever step the body is on', () => {
    for (const z of [1.0, 1.1, 1.2, 1.35]) {
      const grade = gradeAlong(stairs, 0, 0, z, 0, 1, n)!;
      expect(grade).toBeGreaterThan(0.4);
      expect(grade).toBeLessThan(0.9);
    }
  });

  it('finds no slope where the ground is not found', () => {
    const edge: Ground = (x, _z, _near, normal) => (normal.set(0, 1, 0), x > 0 ? null : 0);
    expect(gradeAlong(edge, 0, 0, 0, 1, 0, n)).toBeNull();
  });

  it('leans into a climb, less back going down, and only so far', () => {
    expect(slopeLean(0)).toBe(0);
    expect(slopeLean(0.25)).toBeCloseTo(0.25 * SLOPE.up, 5);
    expect(slopeLean(-0.25)).toBeCloseTo(-0.25 * SLOPE.down, 5);
    expect(slopeLean(0.25)).toBeGreaterThan(-slopeLean(-0.25));
    expect(slopeLean(5)).toBe(SLOPE.most);
    expect(slopeLean(-5)).toBe(-SLOPE.most);
  });
});
