// The mark where a shot stops short: it waits a moment, so that a corner passed in a turn does not flash it, then
// comes and goes quickly.

import { describe, expect, it } from 'vitest';
import { markShown } from './stopMark';

describe('the mark where a shot stops short', () => {
  it('does not show until the shot has stopped short for a moment', () => {
    expect(markShown(0, 0, 1 / 60)).toBe(0);
    expect(markShown(0, 0.05, 1 / 60)).toBe(0);
    expect(markShown(0, 0.1, 1 / 60)).toBeGreaterThan(0);
  });

  it('is whole within a quarter of a second, and gone as soon after the way is clear', () => {
    let shown = 0;
    for (let t = 0; t < 0.25; t += 1 / 60) shown = markShown(shown, 0.1 + t, 1 / 60);
    expect(shown).toBeGreaterThan(0.9);
    for (let t = 0; t < 0.4; t += 1 / 60) shown = markShown(shown, 0, 1 / 60);
    expect(shown).toBe(0);
  });

  it('never goes past whole or under nothing, however long the frame', () => {
    expect(markShown(0.5, 1, 5)).toBe(1);
    expect(markShown(0.5, 0, 5)).toBe(0);
  });
});
