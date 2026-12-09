import { describe, expect, it } from 'vitest';
import { DAZE, Daze } from './daze';

const run = (daze: Daze, seconds: number, stunned: boolean, each?: (t: ReturnType<Daze['step']>) => void) => {
  for (let s = 0; s < seconds; s += 1 / 60) {
    const t = daze.step(1 / 60, stunned);
    each?.(t);
  }
  return daze.turns;
};

describe('Daze', () => {
  it('lays nothing over a hero who is not stunned', () => {
    const t = run(new Daze(() => 0.3), 2, false);
    expect(t.amount).toBe(0);
    expect(t.headPitch + t.headTilt + t.chest + t.sag + t.bodySide).toBe(0);
  });

  it('comes on at once, bows the head and lolls it round both ways', () => {
    const daze = new Daze(() => 0.3);
    run(daze, DAZE.onset + 0.02, true);
    expect(daze.turns.amount).toBe(1);
    let left = 0, right = 0, leastBow = Infinity;
    run(daze, 3, true, (t) => {
      left = Math.min(left, t.headTilt);
      right = Math.max(right, t.headTilt);
      leastBow = Math.min(leastBow, t.headPitch);
    });
    expect(right).toBeGreaterThan(DAZE.loll * 0.9);
    expect(left).toBeLessThan(-DAZE.loll * 0.9);
    // Bowed all the way round.
    expect(leastBow).toBeGreaterThan(0);
    expect(daze.turns.shrug).toBeLessThan(0);
    expect(daze.turns.sag).toBeCloseTo(DAZE.sag, 6);
  });

  it('wears off over a moment once the stun ends', () => {
    const daze = new Daze(() => 0.3);
    run(daze, 1, true);
    run(daze, DAZE.recover / 2, false);
    expect(daze.turns.amount).toBeGreaterThan(0.2);
    expect(daze.turns.amount).toBeLessThan(0.8);
    run(daze, DAZE.recover, false);
    expect(daze.turns.amount).toBe(0);
  });
});
