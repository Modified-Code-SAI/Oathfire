import { describe, expect, it } from 'vitest';
import { FALL_AWAY, fallFacing, fallTurned } from './fallAway';

/** The way a yaw faces on the ground: yaw 0 faces -z. */
const facing = (yaw: number): { x: number; z: number } => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });

describe('felled heroes falling away from the blow', () => {
  it('turns the body to face whoever felled it, so the fall onto the back goes away from them', () => {
    const at = { x: 2, z: 5 };
    for (const from of [{ x: 2, z: 2 }, { x: 2, z: 9 }, { x: 6, z: 5 }, { x: -1, z: 1 }]) {
      const yaw = fallFacing(at, from)!;
      const way = facing(yaw), to = { x: from.x - at.x, z: from.z - at.z };
      const length = Math.hypot(to.x, to.z);
      expect(way.x).toBeCloseTo(to.x / length, 6);
      expect(way.z).toBeCloseTo(to.z / length, 6);
    }
    // A blow from straight in front of a body facing -z needs no turn at all.
    expect(fallFacing({ x: 0, z: 0 }, { x: 0, z: -3 })).toBeCloseTo(0, 6);
  });

  it('leaves the body as it was with no one to face, or with them standing right on it', () => {
    expect(fallFacing({ x: 0, z: 0 })).toBeUndefined();
    expect(fallFacing({ x: 0, z: 0 }, { x: 0.01, z: -0.02 })).toBeUndefined();
  });

  it('eases the turn in over the start of the fall, done before the body goes down', () => {
    expect(fallTurned(0)).toBe(0);
    expect(fallTurned(FALL_AWAY.turn)).toBe(1);
    expect(fallTurned(5)).toBe(1);
    let was = 0;
    for (let t = 0.01; t <= FALL_AWAY.turn; t += 0.01) {
      const now = fallTurned(t);
      expect(now).toBeGreaterThanOrEqual(was);
      was = now;
    }
    // Slow at the start and the end, not a snap.
    expect(fallTurned(FALL_AWAY.turn * 0.1)).toBeLessThan(0.05);
    expect(FALL_AWAY.turn).toBeLessThanOrEqual(0.5);
  });
});
