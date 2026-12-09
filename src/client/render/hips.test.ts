import { describe, expect, it } from 'vitest';
import { HIPS, hipsToward } from './hips';

const DEG = Math.PI / 180;
/** A run at `deg` degrees to the left of the aim at `speed` metres a second: along the aim, and across to the right. */
const at = (deg: number, speed = 6): [number, number] => [Math.cos(deg * DEG) * speed, -Math.sin(deg * DEG) * speed];

describe('hips toward the way the hero runs', () => {
  it('leaves the hips to the aim running straight ahead, straight back, or straight to the side', () => {
    for (const deg of [0, 180, -180, 90, -90]) expect(Math.abs(hipsToward(...at(deg)))).toBeLessThan(1e-9);
  });

  it('turns them toward a run forward and to the left or right, as far as the run, up to the most', () => {
    expect(hipsToward(...at(20))).toBeCloseTo(20 * DEG, 6);
    expect(hipsToward(...at(-20))).toBeCloseTo(-20 * DEG, 6);
    expect(hipsToward(...at(45))).toBeCloseTo(HIPS.most, 6);
    expect(hipsToward(...at(-45))).toBeCloseTo(-HIPS.most, 6);
  });

  it('turns them the other way backing off at an angle, so the run back points the way they go', () => {
    // Back and to the left: the hips turn right, their back toward the run.
    expect(hipsToward(...at(135))).toBeCloseTo(-HIPS.most, 6);
    expect(hipsToward(...at(-135))).toBeCloseTo(HIPS.most, 6);
    expect(hipsToward(...at(160))).toBeCloseTo(-20 * DEG, 6);
  });

  it('turns them less toward a sidestep, never jumping as the run comes round', () => {
    let last = hipsToward(...at(0));
    for (let deg = 1; deg <= 180; deg++) {
      const now = hipsToward(...at(deg));
      expect(Math.abs(now - last)).toBeLessThan(3 * DEG);
      last = now;
    }
    expect(Math.abs(hipsToward(...at(75)))).toBeLessThan(HIPS.most * 0.5);
  });

  it('keeps them to the aim walking slowly, and turns them more as the hero picks up pace', () => {
    expect(hipsToward(...at(45, HIPS.slow))).toBe(0);
    expect(hipsToward(...at(45, 0.5))).toBe(0);
    const half = hipsToward(...at(45, (HIPS.slow + HIPS.quick) / 2));
    expect(half).toBeCloseTo(HIPS.most / 2, 6);
  });
});
