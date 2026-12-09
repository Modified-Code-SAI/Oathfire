import { describe, expect, it } from 'vitest';
import { THROWN, Thrown } from './thrown';

const run = (thrown: Thrown, seconds: number, ahead: number, side: number, grounded: boolean, up = true) => {
  for (let s = 0; s < seconds; s += 1 / 60) thrown.step(1 / 60, ahead, side, grounded, up);
  return thrown.turns;
};

describe('Thrown', () => {
  it('lays nothing over a body no blow has thrown', () => {
    const t = run(new Thrown(), 1, -6, 0, false);
    expect(t.amount).toBe(0);
    expect(t.outLeft + t.bodyAhead + t.chest).toBe(0);
  });

  it('thrown back, tips the body and arches the chest back, chin up, the arms flung out and left in front', () => {
    const thrown = new Thrown();
    thrown.throw();
    const t = run(thrown, 0.3, -6, 0, false);
    expect(t.amount).toBe(1);
    expect(t.bodyAhead).toBeCloseTo(-THROWN.tip, 6);
    expect(t.bodySide).toBeCloseTo(0, 6);
    expect(t.chest).toBeLessThan(0);
    expect(t.headPitch).toBeLessThan(0);
    expect(t.armsBack).toBeLessThan(0);
    expect(t.outLeft).toBeGreaterThan(THROWN.fling - THROWN.wave - 1e-6);
    expect(t.outRight).toBeGreaterThan(THROWN.fling - THROWN.wave - 1e-6);
  });

  it('thrown to its right, tips that way', () => {
    const thrown = new Thrown();
    thrown.throw();
    const t = run(thrown, 0.3, 0, 5, false);
    expect(t.bodySide).toBeCloseTo(THROWN.tip, 6);
    expect(t.bodyAhead).toBeCloseTo(0, 6);
  });

  it('keeps on in the air, and goes once it lands', () => {
    const thrown = new Thrown();
    thrown.throw();
    run(thrown, 0.8, -4, 0, false);
    expect(thrown.thrown).toBe(true);
    run(thrown, 0.05, 0, 0, true);
    expect(thrown.thrown).toBe(false);
    expect(thrown.turns.amount).toBeGreaterThan(0);
    run(thrown, THROWN.recover, 0, 0, true);
    expect(thrown.turns.amount).toBe(0);
  });

  it('a blow that leaves it on the ground passes quickly, and a long flight ends in time', () => {
    const slid = new Thrown();
    slid.throw();
    run(slid, THROWN.least + 0.05, -3, 0, true);
    expect(slid.thrown).toBe(false);
    const long = new Thrown();
    long.throw();
    run(long, THROWN.most + 0.05, -3, 0, false);
    expect(long.thrown).toBe(false);
  });
});
