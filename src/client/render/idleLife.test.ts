import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HERO_IDS } from '../../sim/data';
import { BEARING, HURT, IdleLife, woundOf } from './idleLife';

const DEG = Math.PI / 180;
const seeded = (seed: number): (() => number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** Steps a body standing (or running) for `seconds`, and gives the turns at each sixtieth. */
const watch = (life: IdleLife, seconds: number, speed = 0, calm = 1, toward?: (at: THREE.Vector3) => { yaw: number; pitch: number }) => {
  const out: Array<{ chest: number; shrug: number; headYaw: number; headPitch: number; headTilt: number; hip: number }> = [];
  for (let t = 0; t < seconds; t += 1 / 60) out.push({ ...life.step(1 / 60, speed, calm, toward) });
  return out;
};

/** Breaths a minute, from the chest's rises. */
const rate = (chest: number[]): number => {
  let rises = 0;
  const mid = (Math.max(...chest) + Math.min(...chest)) / 2;
  for (let i = 1; i < chest.length; i++) if (chest[i - 1]! > mid && chest[i]! <= mid) rises++;
  return (rises / (chest.length / 60)) * 60;
};

describe('breath', () => {
  it('lifts the chest and shoulders slowly at rest', () => {
    const life = new IdleLife(undefined, seeded(1));
    const turns = watch(life, 30);
    const chest = turns.map((t) => t.chest);
    expect(rate(chest)).toBeGreaterThan(12);
    expect(rate(chest)).toBeLessThan(16);
    expect(Math.min(...chest)).toBeCloseTo(-1.1 * DEG, 3);
    expect(Math.max(...chest)).toBeCloseTo(0, 3);
    // The shoulders rise as the chest lifts.
    const deepest = chest.indexOf(Math.min(...chest));
    expect(turns[deepest]!.shrug).toBeGreaterThan(0.8 * 1.1 * DEG * 0.99);
  });

  it('comes quicker and deeper after a hard run, and settles again', () => {
    const life = new IdleLife(undefined, seeded(2));
    watch(life, 4, 5, 0);
    expect(life.wind).toBe(1);
    const winded = watch(life, 4).map((t) => t.chest);
    expect(rate(winded)).toBeGreaterThan(24);
    expect(Math.min(...winded)).toBeLessThan(-2 * DEG);
    watch(life, 10);
    expect(life.wind).toBe(0);
    const rested = watch(life, 20).map((t) => t.chest);
    expect(rate(rested)).toBeLessThan(16);
  });
});

describe('bearing', () => {
  it('has a way of standing for every hero, a few degrees from upright', () => {
    for (const hero of HERO_IDS) {
      const b = BEARING[hero];
      for (const v of [b.chest, b.head, b.tilt, b.shrug, b.hip]) expect(Math.abs(v)).toBeLessThanOrEqual(8);
    }
  });

  it('stands the hero their own way only while they stand at rest', () => {
    const life = new IdleLife('necromancer', seeded(3));
    const standing = watch(life, 3).at(-1)!;
    expect(standing.chest).toBeGreaterThan(BEARING.necromancer.chest * DEG - 1.2 * DEG);
    expect(standing.headTilt).toBeCloseTo(BEARING.necromancer.tilt * DEG, 3);
    const running = watch(life, 2, 5, 0).at(-1)!;
    expect(Math.abs(running.headTilt)).toBeLessThan(0.01 * DEG);
    expect(running.chest).toBeLessThanOrEqual(0);
  });
});

describe('glances', () => {
  it('never looks about in a match, so the head shows where the hero aims', () => {
    const life = new IdleLife('rogue', seeded(4));
    for (const t of watch(life, 40)) expect(t.headYaw).toBe(0);
  });

  it('looks about now and then while on show, and back ahead between', () => {
    const life = new IdleLife('rogue', seeded(5));
    life.show(true);
    const yaw = watch(life, 40).map((t) => Math.abs(t.headYaw));
    expect(Math.max(...yaw)).toBeGreaterThan(10 * DEG);
    expect(Math.max(...yaw)).toBeLessThanOrEqual(34 * DEG + 1e-6);
    // Some of the time it looks straight ahead.
    expect(yaw.filter((y) => y < 1 * DEG).length).toBeGreaterThan(yaw.length / 5);
  });

  it('looks at the onlooker at times', () => {
    const life = new IdleLife('cleric', seeded(6));
    const onlooker = new THREE.Vector3(1, 2, 3);
    let asked: THREE.Vector3 | null = null;
    life.show(true, onlooker);
    const yaw = watch(life, 60, 0, 1, (at) => {
      asked = at;
      return { yaw: 0.3, pitch: -0.05 };
    }).map((t) => t.headYaw);
    expect(asked).toBe(onlooker);
    expect(yaw.some((y) => Math.abs(y - 0.3) < 0.005)).toBe(true);
  });

  it('stops looking about once taken off show', () => {
    const life = new IdleLife('druid', seeded(7));
    life.show(true);
    watch(life, 20);
    life.show(false);
    const after = watch(life, 30).map((t) => Math.abs(t.headYaw));
    expect(after.at(-1)!).toBeLessThan(0.1 * DEG);
  });
});

describe('weight', () => {
  it('rests on one leg and shifts to the other every few seconds, easing across', () => {
    const life = new IdleLife('pyromancer', seeded(8));
    // Once it has settled into standing.
    watch(life, 2);
    const hip = watch(life, 60).map((t) => t.hip);
    const most = BEARING.pyromancer.hip * DEG;
    for (const h of hip) expect(Math.abs(h)).toBeLessThanOrEqual(most + 1e-9);
    // Crossings from one leg to the other: one every 5 to 10 seconds.
    const sides = hip.map((h) => Math.sign(h)).filter((s, i, all) => s !== 0 && s !== all[i - 1]);
    expect(sides.length).toBeGreaterThanOrEqual(6);
    expect(sides.length).toBeLessThanOrEqual(13);
    // No jump between two sixtieths: the shift takes a second and a half.
    for (let i = 1; i < hip.length; i++) expect(Math.abs(hip[i]! - hip[i - 1]!)).toBeLessThan(((2 * most) / 1.5 / 60) * 1.6);
    // Most of the time the weight is well onto a leg.
    expect(hip.filter((h) => Math.abs(h) > most * 0.5).length).toBeGreaterThan(hip.length * 0.6);
  });

  it('stands square while it runs, casts or is down', () => {
    const life = new IdleLife('rogue', seeded(9));
    watch(life, 3);
    expect(Math.abs(watch(life, 2, 5, 0).at(-1)!.hip)).toBeLessThan(0.01 * DEG);
  });

  it('does not shift in step with the hero beside it', () => {
    const a = watch(new IdleLife('cleric', seeded(10)), 30).map((t) => Math.sign(t.hip));
    const b = watch(new IdleLife('cleric', seeded(11)), 30).map((t) => Math.sign(t.hip));
    const same = a.filter((s, i) => s === b[i]).length;
    expect(same).toBeLessThan(a.length * 0.9);
  });
});

describe('wounds', () => {
  /** The middle of each turn over the last `seconds`, so a breath's rise and fall is taken out. */
  const mean = (turns: ReturnType<typeof watch>, key: 'chest' | 'shrug' | 'headPitch'): number =>
    turns.reduce((sum, t) => sum + t[key], 0) / turns.length;

  it('shows nothing until the hero is down to 40%, and the most from 15%', () => {
    expect(woundOf(1000, 1000)).toBe(0);
    expect(woundOf(400, 1000)).toBe(0);
    expect(woundOf(275, 1000)).toBeCloseTo(0.5, 5);
    expect(woundOf(150, 1000)).toBe(1);
    expect(woundOf(0, 1000)).toBe(1);
  });

  it('bows a badly hurt hero over, the shoulders down and the head low, breathing hard', () => {
    const well = new IdleLife('templar', seeded(4));
    const hurt = new IdleLife('templar', seeded(4));
    hurt.wounded(1);
    watch(well, 4);
    watch(hurt, 4);
    const a = watch(well, 6), b = watch(hurt, 6);
    expect(mean(b, 'chest') - mean(a, 'chest')).toBeGreaterThan((HURT.chest - 1) * DEG);
    expect(mean(b, 'headPitch') - mean(a, 'headPitch')).toBeGreaterThan((HURT.head - 0.5) * DEG);
    expect(mean(b, 'shrug')).toBeLessThan(mean(a, 'shrug') - 2 * DEG);
    // Short of breath though resting all along.
    expect(well.wind).toBe(0);
    const slow = watch(well, 20).map((t) => t.chest), hard = watch(hurt, 20).map((t) => t.chest);
    expect(rate(slow)).toBeLessThan(16);
    expect(rate(hard)).toBeGreaterThan(26);
  });

  it('runs a little hunched while badly hurt', () => {
    const well = new IdleLife('pyromancer', seeded(5));
    const hurt = new IdleLife('pyromancer', seeded(5));
    hurt.wounded(1);
    const a = watch(well, 3, 5, 0).slice(-60), b = watch(hurt, 3, 5, 0).slice(-60);
    expect(mean(b, 'chest') - mean(a, 'chest')).toBeGreaterThan((HURT.running - 1) * DEG);
    expect(mean(b, 'chest') - mean(a, 'chest')).toBeLessThan((HURT.running + 1) * DEG);
  });

  it('comes on over a second and straightens again once healed', () => {
    const life = new IdleLife('warrior', seeded(6));
    life.wounded(1);
    watch(life, 0.25);
    expect(life.hurt).toBeGreaterThan(0.25);
    expect(life.hurt).toBeLessThan(0.75);
    watch(life, 2);
    expect(life.hurt).toBeGreaterThan(0.98);
    life.wounded(0);
    watch(life, 0.5);
    expect(life.hurt).toBeGreaterThan(0.3);
    watch(life, 4);
    expect(life.hurt).toBeLessThan(0.01);
  });
});
