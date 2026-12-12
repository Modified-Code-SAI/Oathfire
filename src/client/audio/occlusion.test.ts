import { describe, expect, it } from 'vitest';
import type { V3 } from '../../sim/vec';
import type { Solid } from '../view/shoulderView';
import { AudioOcclusion, OCCLUSION, occlusionFromFactor } from './occlusion';

const ear: V3 = { x: 0, y: 1.6, z: 0 };
const target: V3 = { x: 0, y: 0, z: 12 };

const mockSolid = (fn: (origin: V3, dir: V3, maxDistance: number) => { distance: number } | null): { solid: Solid; count: () => number } => {
  let calls = 0;
  return {
    solid: {
      raycast(origin, dir, maxDistance) {
        calls++;
        return fn(origin, dir, maxDistance);
      },
    },
    count: () => calls,
  };
};

describe('occlusionFromFactor', () => {
  it('maps open line of sight to 16000 Hz and full gain, and full wall to 1400 Hz and attenuated gain', () => {
    const open = occlusionFromFactor(0);
    expect(open.factor).toBe(0);
    expect(open.cutoff).toBeCloseTo(OCCLUSION.openCutoff, 5);
    expect(open.gain).toBeCloseTo(1, 5);

    const closed = occlusionFromFactor(1);
    expect(closed.factor).toBe(1);
    expect(closed.cutoff).toBeCloseTo(OCCLUSION.closedCutoff, 5);
    expect(closed.gain).toBeCloseTo(OCCLUSION.closedGain, 5);

    const half = occlusionFromFactor(0.5);
    expect(half.cutoff).toBeGreaterThan(OCCLUSION.closedCutoff);
    expect(half.cutoff).toBeLessThan(OCCLUSION.openCutoff);
    expect(half.gain).toBeCloseTo((1 + OCCLUSION.closedGain) / 2, 5);
  });

  it('keeps semi-penetrative enemy ultimates brighter and louder through walls', () => {
    const normal = occlusionFromFactor(1, false);
    const ult = occlusionFromFactor(1, true);
    expect(ult.factor).toBe(1);
    expect(ult.cutoff).toBeCloseTo(OCCLUSION.penetrativeCutoff, 5);
    expect(ult.cutoff).toBeGreaterThan(normal.cutoff * 2.5);
    expect(ult.gain).toBeCloseTo(OCCLUSION.penetrativeGain, 5);
    expect(ult.gain).toBeGreaterThan(normal.gain);
  });

  it('clamps out-of-range and non-finite factors cleanly', () => {
    expect(occlusionFromFactor(-2)).toEqual(occlusionFromFactor(0));
    expect(occlusionFromFactor(4)).toEqual(occlusionFromFactor(1));
    expect(occlusionFromFactor(Number.NaN)).toEqual(occlusionFromFactor(0));
  });
});

describe('AudioOcclusion', () => {
  it('returns open occlusion with zero raycasts when solid is null or source is right beside the ear', () => {
    const occ = new AudioOcclusion();
    expect(occ.sample(ear, target, null, { now: 100 })).toEqual(occlusionFromFactor(0));

    const { solid, count } = mockSolid(() => ({ distance: 0.5 }));
    const close = occ.sample(ear, { x: 0, y: 1.6, z: OCCLUSION.near - 0.2 }, solid, { now: 100 });
    expect(close.factor).toBe(0);
    expect(close.cutoff).toBeCloseTo(OCCLUSION.openCutoff, 5);
    expect(count()).toBe(0);
  });

  it('distinguishes open air, low cover (half occluded), and full solid wall', () => {
    const occ = new AudioOcclusion();
    const openSolid = mockSolid(() => null);
    const openRes = occ.sample(ear, target, openSolid.solid, { key: 1, now: 100 });
    expect(openRes.factor).toBe(0);
    expect(openRes.cutoff).toBeCloseTo(OCCLUSION.openCutoff, 5);
    expect(openRes.gain).toBe(1);

    // Waist probe aims down (dir.y < -0.05) and hits low cover; head probe aims flat (dir.y === 0) and clears.
    const lowCover = mockSolid((_, dir) => (dir.y < -0.04 ? { distance: 6 } : null));
    const coverRes = occ.sample(ear, target, lowCover.solid, { key: 2, now: 100 });
    expect(coverRes.factor).toBeCloseTo(0.5, 5);
    expect(coverRes.cutoff).toBeGreaterThan(OCCLUSION.closedCutoff);
    expect(coverRes.cutoff).toBeLessThan(OCCLUSION.openCutoff);

    const wallSolid = mockSolid(() => ({ distance: 5 }));
    const wallRes = occ.sample(ear, target, wallSolid.solid, { key: 3, now: 100 });
    expect(wallRes.factor).toBe(1);
    expect(wallRes.cutoff).toBeCloseTo(OCCLUSION.closedCutoff, 5);
    expect(wallRes.gain).toBeCloseTo(OCCLUSION.closedGain, 5);

    // Same cached unit queried in semi-penetrative mode gets elevated ult floor without extra raycasts.
    const raysBefore = wallSolid.count();
    const ultRes = occ.sample(ear, target, wallSolid.solid, { key: 3, penetrative: true, now: 110 });
    expect(wallSolid.count()).toBe(raysBefore);
    expect(ultRes.cutoff).toBeCloseTo(OCCLUSION.penetrativeCutoff, 5);
    expect(ultRes.gain).toBeCloseTo(OCCLUSION.penetrativeGain, 5);
  });

  it('caches per-unit results within TTL and refreshes after TTL expires or large movement', () => {
    const occ = new AudioOcclusion({ ttlMs: 80, budgetPerTick: 12 });
    let blocked = true;
    const { solid, count } = mockSolid(() => (blocked ? { distance: 4 } : null));

    occ.beginFrame(100);
    expect(occ.sample(ear, target, solid, { key: 42, now: 100 }).factor).toBe(1);
    expect(count()).toBe(2);

    // Within TTL (40 ms later), returns cached result with 0 extra raycasts even if geometry changed.
    blocked = false;
    expect(occ.sample(ear, target, solid, { key: 42, now: 140 }).factor).toBe(1);
    expect(count()).toBe(2);

    // After TTL (85 ms later), re-casts and observes clear line of sight.
    occ.beginFrame(185);
    expect(occ.sample(ear, target, solid, { key: 42, now: 185 }).factor).toBe(0);
    expect(count()).toBe(4);

    // Large source teleport invalidates cache immediately even within TTL.
    blocked = true;
    const movedTarget: V3 = { x: target.x + 5, y: target.y, z: target.z };
    expect(occ.sample(ear, movedTarget, solid, { key: 42, now: 195 }).factor).toBe(1);
    expect(count()).toBe(6);
  });

  it('enforces strict per-tick raycast budget and falls back gracefully until beginFrame resets it', () => {
    const occ = new AudioOcclusion({ ttlMs: 80, budgetPerTick: 6 });
    const { solid, count } = mockSolid(() => ({ distance: 4 }));

    occ.beginFrame(1000);
    // 3 unique units x 2 probes = 6 raycasts -> exact budget.
    expect(occ.sample(ear, target, solid, { key: 1, now: 1000 }).factor).toBe(1);
    expect(occ.sample(ear, target, solid, { key: 2, now: 1000 }).factor).toBe(1);
    expect(occ.sample(ear, target, solid, { key: 3, now: 1000 }).factor).toBe(1);
    expect(count()).toBe(6);
    expect(occ.budgetRemaining).toBe(0);

    // 4th uncached unit fails open with 0 additional raycasts.
    const overBudget = occ.sample(ear, target, solid, { key: 4, now: 1000 });
    expect(overBudget.factor).toBe(0);
    expect(count()).toBe(6);

    // Next tick resets budget and probes unit 4 accurately.
    occ.beginFrame(1016);
    expect(occ.budgetRemaining).toBe(6);
    expect(occ.sample(ear, target, solid, { key: 4, now: 1016 }).factor).toBe(1);
    expect(count()).toBe(8);
  });

  it('reuses stale cached occlusion when budget is exhausted instead of popping open', () => {
    const occ = new AudioOcclusion({ ttlMs: 60, budgetPerTick: 2 });
    const { solid, count } = mockSolid(() => ({ distance: 4 }));

    occ.beginFrame(100);
    expect(occ.sample(ear, target, solid, { key: 10, now: 100 }).factor).toBe(1);
    expect(count()).toBe(2);

    // New tick past TTL, another unit consumes the entire budget first.
    occ.beginFrame(200);
    expect(occ.sample(ear, target, solid, { key: 11, now: 200 }).factor).toBe(1);
    expect(count()).toBe(4);
    expect(occ.budgetRemaining).toBe(0);

    // Unit 10's cache is stale, budget is 0 -> reuses stale occluded factor (1) without popping open.
    expect(occ.sample(ear, target, solid, { key: 10, now: 200 }).factor).toBe(1);
    expect(count()).toBe(4);
  });

  it('clears cache and counters on reset() and prunes expired entries on beginFrame()', () => {
    const occ = new AudioOcclusion({ ttlMs: 50, budgetPerTick: 20 });
    const { solid } = mockSolid(() => ({ distance: 5 }));

    occ.beginFrame(100);
    occ.sample(ear, target, solid, { key: 1, now: 100 });
    occ.sample(ear, target, solid, { key: 2, now: 100 });
    expect(occ.cacheSize).toBe(2);

    // Advance well past eviction threshold (4 * ttlMs) -> stale entries pruned.
    occ.beginFrame(500);
    expect(occ.cacheSize).toBe(0);

    occ.sample(ear, target, solid, { key: 3, now: 500 });
    expect(occ.cacheSize).toBe(1);
    occ.reset();
    expect(occ.cacheSize).toBe(0);
    expect(occ.raysConsumed).toBe(0);
  });
});
