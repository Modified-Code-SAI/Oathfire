import { describe, expect, it } from 'vitest';
import {
  TOUCH_BUTTON_GLYPHS,
  TOUCH_DEFAULTS,
  computeLookDelta,
  computeStickVector,
  isCoarsePointerEnv,
} from './touch';

describe('TouchControls pure virtual thumbstick math', () => {
  it('returns zero movement inside the radial deadzone and for non-finite inputs', () => {
    expect(computeStickVector(0, 0)).toMatchObject({ moveX: 0, moveZ: 0, magnitude: 0, sprinting: false });
    expect(computeStickVector(5, -3, 56, 0.15)).toMatchObject({ moveX: 0, moveZ: 0, magnitude: 0, sprinting: false });
    expect(computeStickVector(Number.NaN, 10)).toMatchObject({ moveX: 0, moveZ: 0, magnitude: 0, sprinting: false });
    expect(computeStickVector(Number.POSITIVE_INFINITY, 0)).toMatchObject({ moveX: 0, moveZ: 0, magnitude: 0 });
    expect(computeStickVector(20, 20, 0)).toMatchObject({ moveX: 0, moveZ: 0, magnitude: 0 });
  });

  it('maps screen-up (-Y) to forward (+moveZ) and screen-right (+X) to strafe right (+moveX)', () => {
    const forward = computeStickVector(0, -TOUCH_DEFAULTS.stickRadius);
    expect(forward.moveX).toBeCloseTo(0, 5);
    expect(forward.moveZ).toBeCloseTo(1, 5);
    expect(forward.magnitude).toBeCloseTo(1, 5);
    expect(forward.sprinting).toBe(true);

    const back = computeStickVector(0, TOUCH_DEFAULTS.stickRadius);
    expect(back.moveZ).toBeCloseTo(-1, 5);

    const right = computeStickVector(TOUCH_DEFAULTS.stickRadius, 0);
    expect(right.moveX).toBeCloseTo(1, 5);
    expect(right.moveZ).toBeCloseTo(0, 5);

    const left = computeStickVector(-TOUCH_DEFAULTS.stickRadius, 0);
    expect(left.moveX).toBeCloseTo(-1, 5);
  });

  it('clamps oversized pulls to unit circle and triggers outer sprint ring cleanly at threshold', () => {
    const huge = computeStickVector(300, -300, 56, 0.14, 0.84);
    expect(Math.hypot(huge.moveX, huge.moveZ)).toBeCloseTo(1, 5);
    expect(Math.hypot(huge.clampedX, huge.clampedY)).toBeCloseTo(56, 5);
    expect(huge.sprinting).toBe(true);

    // Mid-deflection stays below sprint threshold while producing smooth normalized speed.
    const walk = computeStickVector(0, -30, 56, 0.14, 0.84);
    expect(walk.magnitude).toBeGreaterThan(0.35);
    expect(walk.magnitude).toBeLessThan(0.75);
    expect(walk.sprinting).toBe(false);
  });
});

describe('TouchControls drag-look math & environment detection', () => {
  it('scales look deltas smoothly with sensitivity, gentle aim-assist slow, invertY, and spike clamping', () => {
    const base = computeLookDelta(12, -6, 1.0, 1.0, false);
    expect(base.lookDeltaX).toBeGreaterThan(0);
    expect(base.lookDeltaY).toBeLessThan(0);

    // Gentle aim assist slows turning over a target.
    const assisted = computeLookDelta(12, -6, 1.0, TOUCH_DEFAULTS.aimAssistSlow, false);
    expect(assisted.lookDeltaX).toBeCloseTo(base.lookDeltaX * TOUCH_DEFAULTS.aimAssistSlow, 5);
    expect(assisted.lookDeltaY).toBeCloseTo(base.lookDeltaY * TOUCH_DEFAULTS.aimAssistSlow, 5);

    // Invert Y flips vertical sign without altering horizontal look.
    const inverted = computeLookDelta(12, -6, 1.0, 1.0, true);
    expect(inverted.lookDeltaX).toBeCloseTo(base.lookDeltaX, 5);
    expect(inverted.lookDeltaY).toBeCloseTo(-base.lookDeltaY, 5);

    // Spikes are bounded and NaN is rejected safely.
    const spike = computeLookDelta(9999, 0, 1.0, 1.0, false);
    expect(Number.isFinite(spike.lookDeltaX)).toBe(true);
    expect(spike.lookDeltaX).toBeLessThanOrEqual(TOUCH_DEFAULTS.lookMaxDelta * 1.5 + 1e-4);
    expect(computeLookDelta(Number.NaN, 5)).toEqual({ lookDeltaX: 0, lookDeltaY: 0 });
  });

  it('auto-detects coarse pointer / touch tablets and stays hidden on fine-pointer desktops', () => {
    const tablet = isCoarsePointerEnv({
      matchMedia: (q) => ({ matches: q === '(pointer: coarse)' }),
      navigator: { maxTouchPoints: 5 },
    });
    expect(tablet).toBe(true);

    const desktop = isCoarsePointerEnv({
      matchMedia: (q) => ({ matches: q === '(pointer: fine)' }),
      navigator: { maxTouchPoints: 0 },
    });
    expect(desktop).toBe(false);

    // Touch-capable laptop with mouse primary fine pointer remains desktop-first until touched.
    const hybridLaptop = isCoarsePointerEnv({
      matchMedia: (q) => ({ matches: q === '(pointer: fine)' }),
      navigator: { maxTouchPoints: 10 },
    });
    expect(hybridLaptop).toBe(false);
  });

  it('uses crisp SVG-only glyphs with zero text clutter on every button', () => {
    for (const [key, markup] of Object.entries(TOUCH_BUTTON_GLYPHS)) {
      expect(markup, key).toContain('<svg');
      expect(markup, key).toContain('aria-hidden="true"');
      expect(markup, key).not.toMatch(/<text\b/i);
    }
  });
});
