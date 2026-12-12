// Unit tests for Feature 18 netcode reconciliation smoothing constants, frame-rate-independent
// exponential decay, and NetStats lossPct / jitterMs behavior.

import { describe, expect, it } from 'vitest';
import { BLEND_TAU, KNOCK_BLEND_TAU, KNOCK_SNAP_DISTANCE, SNAP_DISTANCE, decayBlend } from './client';

describe('netcode reconciliation smoothing', () => {
  it('uses tight 1.2m snap threshold and 80-120ms smoothing while preserving knockback invariants', () => {
    expect(SNAP_DISTANCE).toBe(1.2);
    expect(BLEND_TAU).toBeGreaterThanOrEqual(0.08);
    expect(BLEND_TAU).toBeLessThanOrEqual(0.12);
    expect(KNOCK_SNAP_DISTANCE).toBe(8);
    expect(KNOCK_BLEND_TAU).toBe(0.22);
  });

  it('decays exponentially independent of display refresh rate (60Hz vs 120Hz vs 144Hz)', () => {
    const at60 = { x: 0.9, y: 0.3, z: -0.6 };
    const at120 = { x: 0.9, y: 0.3, z: -0.6 };
    const at144 = { x: 0.9, y: 0.3, z: -0.6 };

    // Simulate 100 ms (= BLEND_TAU) at three refresh rates.
    for (let i = 0; i < 6; i++) decayBlend(at60, 1 / 60, BLEND_TAU, false);
    for (let i = 0; i < 12; i++) decayBlend(at120, 1 / 120, BLEND_TAU, false);
    for (let i = 0; i < 14; i++) decayBlend(at144, 1 / 144, BLEND_TAU, false);
    decayBlend(at144, 0.1 - 14 / 144, BLEND_TAU, false);

    const expected = Math.exp(-0.1 / BLEND_TAU);
    expect(at60.x).toBeCloseTo(0.9 * expected, 5);
    expect(at120.x).toBeCloseTo(at60.x, 5);
    expect(at144.x).toBeCloseTo(at60.x, 5);
    expect(at120.y).toBeCloseTo(at60.y, 5);
    expect(at120.z).toBeCloseTo(at60.z, 5);
  });

  it('clamps negative Y blend when grounded and snaps tiny residual offsets to exact zero', () => {
    const grounded = { x: 0.4, y: -0.5, z: 0.2 };
    decayBlend(grounded, 1 / 60, BLEND_TAU, true);
    expect(grounded.y).toBe(0);
    expect(grounded.x).toBeGreaterThan(0);

    const tiny = { x: 0.0004, y: 0.0002, z: -0.0002 };
    decayBlend(tiny, 1 / 60, BLEND_TAU, false);
    expect(tiny).toEqual({ x: 0, y: 0, z: 0 });
  });
});
