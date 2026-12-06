import { describe, expect, it } from 'vitest';
import { HERO_DATA, type HeroId } from '../../sim/data';
import { GAIT, Gait, TREAD } from './gait';

const FRAME = 1 / 120;

/** Runs a hero flat out for so many seconds, frame by frame, writing down the eye and every footfall. */
const run = (hero: HeroId, seconds: number, weight = TREAD[hero]) => {
  const gait = new Gait();
  const top = HERO_DATA[hero].moveSpeed;
  const lifts: number[] = [], rolls: number[] = [], falls: number[] = [];
  for (let i = 0; i < seconds / FRAME; i++) {
    if (gait.step(FRAME, top, top, true, weight)) falls.push(i);
    lifts.push(gait.lift);
    rolls.push(gait.roll);
  }
  return { gait, lifts, rolls, falls };
};

describe("the player's own stride", () => {
  it('is taken in long heavy strides in plate, quick light ones by the rogue', () => {
    const rate = (hero: HeroId): number => run(hero, 10).falls.length / 10;
    // An ordinary hero at a run puts a foot down a little over three times a second.
    expect(rate('pyromancer')).toBeGreaterThan(3);
    expect(rate('pyromancer')).toBeLessThan(3.6);
    expect(rate('warrior')).toBeLessThan(rate('pyromancer') * 0.92);
    expect(rate('templar')).toBeLessThan(rate('pyromancer'));
    expect(rate('rogue')).toBeGreaterThan(rate('pyromancer') * 1.1);
  });

  it('dips deeper for a heavy tread, and a bear deepest of all', () => {
    const deepest = (hero: HeroId, weight?: number): number => -Math.min(...run(hero, 4, weight).lifts.slice(240));
    expect(deepest('warrior')).toBeGreaterThan(deepest('pyromancer') * 1.25);
    expect(deepest('rogue')).toBeLessThan(deepest('pyromancer') * 0.8);
    expect(deepest('druid', 1.8)).toBeGreaterThan(deepest('warrior') * 1.4);
    // Still only a couple of centimetres for a hero on two feet.
    expect(deepest('warrior')).toBeLessThan(0.025);
  });

  it('puts every footfall at the bottom of the dip', () => {
    for (const hero of ['warrior', 'pyromancer', 'rogue'] as const) {
      const { lifts, falls } = run(hero, 4);
      const settled = falls.filter((i) => i > 240);
      expect(settled.length).toBeGreaterThanOrEqual(5);
      const low = Math.min(...lifts.slice(240));
      // Each footfall is within a frame of the lowest the eye goes.
      for (const i of settled) expect(lifts[i]).toBeLessThan(low * 0.9);
    }
  });

  it('leans onto each foot in turn, and more under a heavy tread', () => {
    const { rolls, falls } = run('warrior', 4);
    const at = falls.filter((i) => i > 240).map((i) => Math.sign(rolls[i]!));
    for (let k = 1; k < at.length; k++) expect(at[k]).toBe(-at[k - 1]!);
    const most = (hero: HeroId): number => Math.max(...run(hero, 4).rolls.slice(240).map(Math.abs));
    expect(most('warrior')).toBeGreaterThan(most('rogue') * 2);
    // Under half a degree on two feet.
    expect(most('warrior')).toBeLessThan((0.5 * Math.PI) / 180);
  });

  it('starts afresh from a standstill, with the first foot down soon after setting off', () => {
    const gait = new Gait();
    for (let i = 0; i < 120; i++) expect(gait.step(FRAME, 0, 6, true, 1)).toBe(false);
    expect(gait.lift).toBe(0);
    let first = -1;
    for (let i = 0; i < 120 && first < 0; i++) if (gait.step(FRAME, 6, 6, true, 1)) first = i;
    expect(first * FRAME).toBeGreaterThan(0.1);
    expect(first * FRAME).toBeLessThan(0.3);
  });

  it('puts no foot down in the air', () => {
    const gait = new Gait();
    for (let i = 0; i < 240; i++) expect(gait.step(FRAME, 6, 6, false, 1)).toBe(false);
  });
});

describe('a landing', () => {
  const lowest = (weight: number, speed: number): number => {
    const gait = new Gait();
    gait.land(speed, weight);
    let low = 0;
    for (let i = 0; i < 60; i++) {
      gait.step(FRAME, 0, 6, true, weight);
      low = Math.min(low, gait.lift);
    }
    return -low;
  };

  it('comes down harder in plate than on light feet', () => {
    expect(lowest(TREAD.warrior, 9)).toBeGreaterThan(lowest(1, 9) * 1.15);
    expect(lowest(TREAD.rogue, 9)).toBeLessThan(lowest(1, 9) * 0.88);
  });

  it('jolts the view only for a heavy tread coming down hard', () => {
    expect(new Gait().land(12, TREAD.warrior)).toBeGreaterThan(0.05);
    expect(new Gait().land(12, 1.8)).toBe(GAIT.thudMost);
    expect(new Gait().land(5, TREAD.warrior)).toBe(0);
    expect(new Gait().land(14, TREAD.pyromancer)).toBe(0);
    expect(new Gait().land(14, TREAD.rogue)).toBe(0);
  });
});
