import { describe, expect, it } from 'vitest';
import { riverSplash } from './actors';

describe('a body falling into the river', () => {
  const KILL = -0.6;

  it('splashes as it goes in, harder the faster it fell', () => {
    const slow = riverSplash(-0.4, -0.7, KILL, 4)!;
    const fast = riverSplash(-0.2, -0.9, KILL, 12)!;
    expect(slow).toBeGreaterThan(0);
    expect(fast).toBeGreaterThan(slow);
  });

  it('splashes once: not while it stays in, nor coming back out, nor at its first sight', () => {
    expect(riverSplash(-0.8, -0.9, KILL, 0)).toBeNull();
    expect(riverSplash(-0.9, 8, KILL, 0)).toBeNull();
    expect(riverSplash(NaN, -0.9, KILL, 10)).toBeNull();
    expect(riverSplash(1, 0.5, KILL, 6)).toBeNull();
  });
});
