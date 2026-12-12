// ImpactHud pure choreography helpers, reactive crosshair bloom, trailing drain, telemetry pill, and strict
// no-CSS-keyframes invariant verification.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CROSS_BLOOM, addCrossBloom, crossLineScale, crossRadius, stepCrossBloom } from './crosshair';
import { drainStep, edgeAngle, telemetryState } from './cues';
import {
  TICKER_LIFE,
  bannerFrame,
  burstFrame,
  easeOutBack,
  easeOutCubic,
  stepTicker,
  streakName,
  tickerLayout,
  type ElimEntry,
} from './impact';

describe('ImpactHud pure choreography', () => {
  it('names streaks cleanly from double defeat up to rout', () => {
    expect(streakName(0)).toBe('');
    expect(streakName(1)).toBe('');
    expect(streakName(2)).toBe('Double defeat');
    expect(streakName(3)).toBe('Triple defeat');
    expect(streakName(4)).toBe('Fourfold defeat');
    expect(streakName(5)).toBe('Rout');
    expect(streakName(9)).toBe('Rout');
  });

  it('eases burst out cleanly and hides after 0.5s', () => {
    const start = burstFrame(0);
    expect(start.opacity).toBe(1);
    expect(start.ringOpacity).toBe(1);
    expect(start.ringRadius).toBeCloseTo(16, 4);

    const mid = burstFrame(0.2);
    expect(mid.scale).toBeGreaterThan(start.scale);
    expect(mid.ringRadius).toBeGreaterThan(start.ringRadius);
    expect(mid.rotate).toBeGreaterThan(0);

    const tail = burstFrame(0.45);
    expect(tail.opacity).toBeGreaterThan(0);
    expect(tail.opacity).toBeLessThan(1);

    const gone = burstFrame(0.5);
    expect(gone.opacity).toBe(0);
  });

  it('slams ultimate banner in, holds, lifts out, and hides after 1.25s', () => {
    const hit = bannerFrame(0.02);
    expect(hit.scale).toBeGreaterThan(1.2);
    expect(hit.opacity).toBeGreaterThan(0);
    expect(hit.flareScale).toBeGreaterThan(0);

    const hold = bannerFrame(0.4);
    expect(hold.opacity).toBe(1);
    expect(hold.rise).toBe(0);

    const exit = bannerFrame(1.05);
    expect(exit.rise).toBeGreaterThan(0);
    expect(exit.opacity).toBeLessThan(1);

    expect(bannerFrame(1.25).opacity).toBe(0);
  });

  it('advances and expires centered elimination ticker entries strictly via dt', () => {
    const entries: ElimEntry[] = [
      { id: 1, name: 'Aldric', kind: 'defeat', share: 100, age: 0, life: TICKER_LIFE },
      { id: 2, name: 'Sorcha', kind: 'assist', share: 42, age: TICKER_LIFE - 0.1, life: TICKER_LIFE },
    ];
    const after = stepTicker(entries, 0.15);
    expect(after).toHaveLength(1);
    expect(after[0]!.id).toBe(1);
    expect(after[0]!.age).toBeCloseTo(0.15, 5);

    const fresh = tickerLayout(after[0]!, 0);
    expect(fresh.opacity).toBe(1);
    expect(fresh.scale).toBeGreaterThan(0.95);

    const stacked = tickerLayout({ ...after[0]!, age: 0.5 }, 2);
    expect(stacked.y).toBeGreaterThan(fresh.y);
    expect(stacked.opacity).toBe(1);

    const fading = tickerLayout({ ...after[0]!, age: TICKER_LIFE - 0.1 }, 0);
    expect(fading.opacity).toBeGreaterThan(0);
    expect(fading.opacity).toBeLessThan(0.5);
  });

  it('overshoots gently on easeOutBack and stays bounded on easeOutCubic', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutBack(0)).toBeCloseTo(0, 5);
    expect(easeOutBack(0.65)).toBeGreaterThan(1);
    expect(easeOutBack(1)).toBeCloseTo(1, 5);
  });

  it('enforces the strict no-CSS-@keyframes invariant in impact.css', () => {
    const css = readFileSync(resolve(__dirname, 'impact.css'), 'utf8');
    expect(css).not.toMatch(/@keyframes\b/i);
    expect(css).not.toMatch(/\banimation\s*:/i);
  });
});

describe('HUD reactive crosshair, trailing drain, edge indicator, and telemetry pill', () => {
  it('accumulates crosshair bloom on rapid fire and decays smoothly back to 0', () => {
    let bloom = 0;
    bloom = addCrossBloom(bloom);
    expect(bloom).toBeCloseTo(CROSS_BLOOM.kick, 5);
    for (let i = 0; i < 10; i++) bloom = addCrossBloom(bloom);
    expect(bloom).toBeLessThanOrEqual(CROSS_BLOOM.max);
    expect(crossRadius(bloom)).toBeGreaterThan(CROSS_BLOOM.ringBase);
    expect(crossLineScale(bloom)).toBeGreaterThan(1);

    const decayed = stepCrossBloom(bloom, 0.25);
    expect(decayed).toBeLessThan(bloom);
    expect(stepCrossBloom(bloom, 2)).toBe(0);
  });

  it('snaps trailing drain upward immediately on heal and holds then decays on damage', () => {
    // Heal: snaps immediately upward with no lag
    const healed = drainStep(0.9, 0.5, 0, 1 / 60);
    expect(healed.drain).toBe(0.9);
    expect(healed.hold).toBe(0);

    // Damage: holds briefly before draining down toward current
    const hit = drainStep(0.4, 0.9, 0.18, 0.05);
    expect(hit.drain).toBe(0.9);
    expect(hit.hold).toBeCloseTo(0.13, 5);

    const draining = drainStep(0.4, 0.9, 0, 0.25);
    expect(draining.drain).toBeLessThan(0.9);
    expect(draining.drain).toBeGreaterThan(0.4);
  });

  it('computes off-screen waymark edge indicator angles accurately', () => {
    expect(edgeAngle(1200, 360, 1280, 720)).toBeCloseTo(0, 3);
    expect(edgeAngle(640, 680, 1280, 720)).toBeCloseTo(Math.PI / 2, 3);
    expect(edgeAngle(640, 40, 1280, 720)).toBeCloseTo(-Math.PI / 2, 3);
  });

  it('formats AAA telemetry pill and triggers amber/red warning visibility thresholds', () => {
    // Hidden when showFps is off (fps === null) and network is healthy
    const hidden = telemetryState(null, 40, { lossPct: 0, jitterMs: 5 });
    expect(hidden.show).toBe(false);
    expect(hidden.level).toBe('ok');

    // Backward-compatible 1-arg and 2-arg display when showFps is on
    const fpsOnly = telemetryState(60);
    expect(fpsOnly.show).toBe(true);
    expect(fpsOnly.level).toBe('ok');
    expect(fpsOnly.text).toContain('60 FPS');

    const withPing = telemetryState(120, 45);
    expect(withPing.show).toBe(true);
    expect(withPing.level).toBe('ok');
    expect(withPing.text).toContain('120 FPS');
    expect(withPing.text).toContain('45 MS');

    // Amber warning forces pill visible even when showFps is off (fps === null)
    const warnPing = telemetryState(null, 115, { lossPct: 0.5, jitterMs: 10 });
    expect(warnPing.show).toBe(true);
    expect(warnPing.level).toBe('warn');

    const warnLoss = telemetryState(60, 42, { lossPct: 2.5, jitterMs: 8 });
    expect(warnLoss.level).toBe('warn');
    expect(warnLoss.text).toContain('PKT');

    const warnJitter = telemetryState(60, 42, { lossPct: 0, jitterMs: 28 });
    expect(warnJitter.level).toBe('warn');

    // Red critical thresholds: ping >= 180, loss >= 5, jitter >= 50
    expect(telemetryState(null, 185).level).toBe('bad');
    expect(telemetryState(60, 40, { lossPct: 5.5 }).level).toBe('bad');
    expect(telemetryState(60, 40, { jitterMs: 52 }).level).toBe('bad');

    // Non-finite or negative fps must never emit "NaN FPS" or force pill visible on healthy link
    const nanFps = telemetryState(Number.NaN, 30, { lossPct: 0, jitterMs: 5 });
    expect(nanFps.show).toBe(false);
    expect(nanFps.fpsText).toBe('');
    expect(nanFps.text).not.toContain('NaN');
    const negFpsWarn = telemetryState(-10, 130);
    expect(negFpsWarn.show).toBe(true);
    expect(negFpsWarn.fpsText).toBe('');
  });
});
