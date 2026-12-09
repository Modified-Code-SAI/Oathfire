import { describe, expect, it } from 'vitest';
import { PULL_UP, PullUp } from './pullUp';

const run = (climb: PullUp, seconds: number, grounded: boolean, each?: (t: ReturnType<PullUp['step']>, at: number) => void) => {
  let at = 0;
  for (; at < seconds; at += 1 / 60) {
    const t = climb.step(1 / 60, grounded);
    each?.(t, at);
  }
  return climb.turns;
};

describe('PullUp', () => {
  it('lays nothing over a body that is not climbing', () => {
    const t = run(new PullUp(), 1, false);
    expect(t.amount + t.armsUp + t.chest + t.kneeLeft + t.kneeRight).toBe(0);
  });

  it('throws the arms up over the head to take hold, then brings them down and presses as the body comes over', () => {
    const climb = new PullUp();
    climb.start(1.6, 0.4);
    let first = 0, highest = 0, lowest = Infinity, kneeLeft = 0, kneeRight = 0, leanMost = 0;
    run(climb, 0.95, false, (t, at) => {
      if (at < 0.1) first = Math.max(first, t.armsUp);
      highest = Math.max(highest, t.armsUp);
      lowest = Math.min(lowest, t.armsUp);
      kneeLeft = Math.max(kneeLeft, t.kneeLeft);
      kneeRight = Math.max(kneeRight, t.kneeRight);
      leanMost = Math.max(leanMost, t.chest);
    });
    // Up over the head: most of the way to the top of the reach.
    expect(first).toBeGreaterThan(PULL_UP.up * 0.8);
    expect(highest).toBeGreaterThan(PULL_UP.up * 0.95);
    // Pressed back by the sides at the end.
    expect(lowest).toBeLessThan(0);
    expect(kneeLeft).toBeGreaterThan(PULL_UP.knee * 0.9);
    expect(kneeRight).toBeGreaterThan(PULL_UP.knee * 0.5);
    expect(leanMost).toBeGreaterThan(PULL_UP.lean * 0.6);
  });

  it('takes less of it over a low top', () => {
    const high = new PullUp(), low = new PullUp();
    high.start(1.6, 0.3);
    low.start(0.4, 0.15);
    run(high, 0.1, false);
    run(low, 0.1, false);
    expect(low.turns.amount).toBeCloseTo(PULL_UP.least, 2);
    expect(high.turns.amount).toBeCloseTo(1, 2);
  });

  it('ends once it stands on top, and eases away', () => {
    const climb = new PullUp();
    climb.start(1.2, 0.3);
    run(climb, 0.32, false);
    expect(climb.climbing).toBe(true);
    run(climb, 0.1, true);
    expect(climb.climbing).toBe(false);
    run(climb, PULL_UP.recover + 0.02, true);
    expect(climb.turns.amount).toBe(0);
  });

  it('lets go at once when stopped', () => {
    const climb = new PullUp();
    climb.start(1.2, 0.3);
    run(climb, 0.1, false);
    climb.stop();
    expect(climb.climbing).toBe(false);
    run(climb, PULL_UP.recover + 0.02, false);
    expect(climb.turns.amount).toBe(0);
  });
});
