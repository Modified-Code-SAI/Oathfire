import { describe, expect, it } from 'vitest';
import { plainRng, rng } from './rng';

describe('the plain maker of numbers the drifting scenery is laid out with', () => {
  it('gives the numbers each piece of scenery worked out for itself before it was shared', () => {
    for (const seed of [0, 1, 7, 11, 13, 17, 1234567, 0xffffffff, -5]) {
      const rand = plainRng(seed);
      // As the leaves, the motes, the smoke, the birds and the flames each wrote it.
      let s = seed >>> 0;
      // As the billows wrote it.
      let b = seed >>> 0;
      for (let i = 0; i < 5000; i++) {
        s = (s * 1664525 + 1013904223) >>> 0;
        b = (Math.imul(b, 1664525) + 1013904223) >>> 0;
        const got = rand();
        expect(got).toBe(s / 4294967296);
        expect(got).toBe(b / 4294967296);
      }
    }
  });

  it('stays from 0 up to, but not reaching, 1, and is the same for the same seed', () => {
    const a = plainRng(42), b = plainRng(42);
    for (let i = 0; i < 2000; i++) {
      const n = a();
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(1);
      expect(b()).toBe(n);
    }
  });

  it('is not the newer maker, which other things are laid out with', () => {
    expect(plainRng(7)()).not.toBe(rng(7)());
  });
});
