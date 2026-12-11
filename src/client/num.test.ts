// The small sums several parts of the game share.

import { describe, expect, it } from 'vitest';
import { eyeInside, lerp, turnGap, wrap } from './num';

describe('plain sums', () => {
  it('finds a share of the way between two numbers', () => {
    expect(lerp(2, 6, 0.25)).toBe(3);
  });

  it('brings an angle within half a turn, and finds the short way round', () => {
    expect(wrap(Math.PI * 2 + 0.3)).toBeCloseTo(0.3, 9);
    expect(turnGap(0.1, Math.PI * 2 - 0.1)).toBeCloseTo(-0.2, 9);
    expect(turnGap(-3, 3)).toBeCloseTo(-(Math.PI * 2 - 6), 9);
  });
});

describe('the eye in a body', () => {
  // A dummy at (-4, 0, 9), 0.45 m round and 1.9 m tall.
  const inDummy = (x: number, y: number, z: number): boolean => eyeInside({ x, y, z }, -4, 0, 9, 0.45, 1.9);

  it('is in it at its middle, and at its skin with a little to spare', () => {
    expect(inDummy(-4, 1.2, 9)).toBe(true);
    expect(inDummy(-4 + 0.7, 1.2, 9)).toBe(true);
    // Over a shoulder the eye is above the hero's head: just over the top of a body it is still all but in it.
    expect(inDummy(-4, 2.1, 9)).toBe(true);
  });

  it('is not in it a step to the side, well above it, or under the ground it stands on', () => {
    expect(inDummy(-4 + 0.8, 1.2, 9)).toBe(false);
    expect(inDummy(-4, 1.2, 9 - 0.8)).toBe(false);
    expect(inDummy(-4, 2.3, 9)).toBe(false);
    expect(inDummy(-4, -0.3, 9)).toBe(false);
  });
});
