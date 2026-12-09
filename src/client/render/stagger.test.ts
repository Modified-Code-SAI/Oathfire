import { describe, expect, it } from 'vitest';
import { HEFT } from '../feel/heft';
import { STAGGER, Stagger } from './stagger';

/** Runs it for `seconds` in sixtieths: how far the hips are along x each frame, and how far down. */
const run = (stagger: Stagger, seconds: number): Array<{ x: number; z: number; down: number }> => {
  const out = [];
  for (let t = 0; t < seconds; t += 1 / 60) out.push({ ...stagger.step(1 / 60) });
  return out;
};

describe('rocked by a heavy blow', () => {
  it('pushes the hips away from the blow and down, swings back a little past and settles', () => {
    const stagger = new Stagger();
    stagger.kick(1, 0, 1);
    const frames = run(stagger, 1.5);
    const most = Math.max(...frames.map((f) => f.x));
    expect(most).toBeGreaterThan(0.05);
    expect(most).toBeLessThanOrEqual(STAGGER.most + 1e-9);
    const top = frames.find((f) => f.x === most)!;
    expect(top.down).toBeCloseTo(most * STAGGER.dip, 6);
    expect(Math.abs(top.z)).toBeLessThan(1e-9);
    // Soon after, past where it stood the other way, by a little.
    const back = Math.min(...frames.map((f) => f.x));
    expect(back).toBeLessThan(0);
    expect(back).toBeGreaterThan(-0.3 * most);
    // At rest by the end, and gone at once.
    expect(frames.at(-1)).toEqual({ x: 0, z: 0, down: 0 });
    // Quickly out: the furthest within a sixth of a second.
    expect(frames.indexOf(top)).toBeLessThan(10);
  });

  it('rocks only the chest for a light blow, and a heavy hero less than a light one', () => {
    const light = new Stagger();
    light.kick(1, 0, STAGGER.from * 0.9);
    expect(run(light, 0.5).every((f) => f.x === 0)).toBe(true);
    const far = (heft: number): number => {
      const s = new Stagger();
      s.kick(0, -1, 0.5, heft);
      return Math.max(...run(s, 0.5).map((f) => -f.z));
    };
    expect(far(HEFT.templar)).toBeLessThan(far(HEFT.rogue) * 0.7);
    expect(far(1)).toBeGreaterThan(0.015);
  });

  it('goes no further than the most for blow after blow, and lets go when stopped', () => {
    const stagger = new Stagger();
    let most = 0;
    for (let i = 0; i < 6; i++) {
      stagger.kick(0.6, 0.8, 1, HEFT.rogue);
      for (const f of run(stagger, 0.05)) most = Math.max(most, Math.hypot(f.x, f.z));
    }
    expect(most).toBeLessThanOrEqual(STAGGER.most + 1e-9);
    expect(most).toBeGreaterThan(0.9 * STAGGER.most);
    stagger.stop();
    expect(stagger.step(1 / 60)).toEqual({ x: 0, z: 0, down: 0 });
  });
});
