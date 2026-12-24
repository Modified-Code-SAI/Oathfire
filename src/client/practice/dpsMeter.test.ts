import { describe, expect, it } from 'vitest';
import { YardDpsTracker } from './dpsMeter';

describe('YardDpsTracker (Practice Yard Combat Telemetry)', () => {
  it('computes rolling 5s DPS, Peak DPS, Max Hit, Crit%, and sparkline buckets accurately', () => {
    const tracker = new YardDpsTracker();
    tracker.tick(10.0);

    tracker.recordDamage(120, false, 10.0);
    tracker.recordDamage(240, true, 10.5);
    tracker.recordDamage(140, false, 11.0);
    tracker.recordDamage(300, true, 12.0);
    tracker.tick(12.0);

    const snap = tracker.snapshot(12.0);
    expect(snap.totalDamage).toBe(800);
    expect(snap.hits).toBe(4);
    expect(snap.crits).toBe(2);
    expect(snap.critPct).toBe(50);
    expect(snap.maxHit).toBe(300);
    expect(snap.maxHitCrit).toBe(true);
    // Elapsed is 2.0s (10.0 -> 12.0), so 800 / 2.0 = 400 DPS
    expect(snap.dps).toBe(400);
    expect(snap.peakDps).toBeGreaterThanOrEqual(400);
    expect(snap.active).toBe(true);
    expect(snap.buckets.length).toBe(12);
    expect(snap.buckets.reduce((a, b) => a + b, 0)).toBe(800);
  });

  it('tracks healing HPS when healing allied dummies and freezes burst cleanly after 6s idle', () => {
    const tracker = new YardDpsTracker();
    tracker.recordHeal(150, 20.0);
    tracker.recordHeal(250, 22.0);
    tracker.tick(22.0);

    const active = tracker.snapshot(22.0);
    expect(active.totalHeal).toBe(400);
    expect(active.hps).toBe(200);

    // Idle for 6.5s freezes burst cleanly so last readout remains readable
    tracker.tick(28.5);
    const frozen = tracker.snapshot(28.5);
    expect(frozen.active).toBe(false);
    expect(frozen.hps).toBe(200);

    // Next hit begins a fresh rolling burst while retaining cumulative totals & peak
    tracker.recordDamage(500, true, 30.0);
    tracker.tick(30.0);
    const fresh = tracker.snapshot(30.0);
    expect(fresh.active).toBe(true);
    expect(fresh.dps).toBe(500);
    expect(fresh.totalDamage).toBe(500);
    expect(fresh.maxHit).toBe(500);
  });

  it('resets all counters cleanly via reset() and ignores invalid non-positive samples', () => {
    const tracker = new YardDpsTracker();
    tracker.recordDamage(-50, false, 1.0);
    tracker.recordDamage(Number.NaN, true, 1.5);
    expect(tracker.snapshot(2.0).hits).toBe(0);

    tracker.recordDamage(420, true, 5.0);
    tracker.recordDefeat();
    tracker.recordDefeat();
    tracker.tick(5.0);
    expect(tracker.snapshot(5.0).totalDamage).toBe(420);
    expect(tracker.snapshot(5.0).defeated).toBe(2);

    tracker.reset();
    const cleared = tracker.snapshot(5.0);
    expect(cleared.totalDamage).toBe(0);
    expect(cleared.dps).toBe(0);
    expect(cleared.peakDps).toBe(0);
    expect(cleared.hits).toBe(0);
    expect(cleared.defeated).toBe(0);
    expect(cleared.active).toBe(false);
  });
});
