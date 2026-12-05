// The two clocks that keep online play smooth: when other players are drawn,
// and how fast this player's own game runs.

import { describe, expect, it } from 'vitest';
import { TICK_MS } from '../../sim/net/protocol';
import { Pacer, SAFE_MARGIN_MS, ViewClock } from './clock';

describe('the view clock', () => {
  /** Feeds a message every tick, each arriving up to `jitterMs` late, and draws at 60 frames a second. */
  const run = (clock: ViewClock, seconds: number, jitterMs: number, from = 0): { tick: number; steps: number[] } => {
    let seed = 99;
    const random = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const steps: number[] = [];
    let last = clock.tick;
    const ticks = Math.round(seconds * 60);
    for (let i = 0; i < ticks; i++) {
      const tick = from + i;
      const at = tick * TICK_MS;
      clock.arrived(tick, at + random() * jitterMs);
      clock.advance(1, at + TICK_MS);
      if (last >= 0) steps.push(clock.tick - last);
      last = clock.tick;
    }
    return { tick: from + ticks - 1, steps };
  };

  it('sits a steady step or two behind the newest message on a good connection', () => {
    const clock = new ViewClock(1);
    const { tick, steps } = run(clock, 10, 0);
    const behind = tick - clock.tick;
    expect(behind).toBeGreaterThan(0.5);
    expect(behind).toBeLessThan(3);
    // And it moves forward evenly: a tick per tick, give or take a few percent.
    for (const step of steps.slice(-120)) expect(Math.abs(step - 1)).toBeLessThan(0.05);
  });

  it('keeps further back when messages arrive unevenly, so there is always somewhere to glide to', () => {
    const calm = new ViewClock(1);
    run(calm, 10, 0);
    const rough = new ViewClock(1);
    const { tick } = run(rough, 10, 50);
    expect(rough.delay).toBeGreaterThan(calm.delay + 1);
    expect(tick - rough.tick).toBeGreaterThan(2);
    expect(rough.delay).toBeLessThanOrEqual(14);
  });

  it('eases off when the messages stop for a moment, and catches up gently once they come', () => {
    const clock = new ViewClock(1);
    const { tick: newest } = run(clock, 5, 2);
    const steady = newest - clock.tick;
    // Nothing for fifteen ticks (a quarter of a second): a lost message holding up all behind it.
    let at = newest * TICK_MS;
    let furthestPast = 0;
    for (let i = 1; i <= 15; i++) {
      at += TICK_MS;
      const before = clock.tick;
      clock.advance(1, at + TICK_MS);
      expect(clock.tick - before).toBeGreaterThan(0.45);
      furthestPast = Math.max(furthestPast, clock.tick - newest);
    }
    // It went on, at half its pace at the most once it had no more to glide towards, rather than run far past the
    // newest word and have to jump back into line when the rest came.
    expect(furthestPast).toBeLessThan(8);
    // The held-up messages arrive together, and then on as before.
    for (let t = newest + 1; t <= newest + 15; t++) clock.arrived(t, at + 1);
    const steps: number[] = [];
    let last = clock.tick;
    for (let t = newest + 16; t < newest + 16 + 180; t++) {
      at = t * TICK_MS;
      clock.arrived(t, at + 1);
      clock.advance(1, at + TICK_MS);
      steps.push(clock.tick - last);
      last = clock.tick;
    }
    // Never a jump: a few percent quicker than usual until it is back in its place.
    for (const step of steps) expect(step).toBeLessThan(1.11);
    expect(newest + 16 + 179 - clock.tick).toBeLessThan(steady + 1.5);
  });

  it('never runs backwards, and jumps only when badly out', () => {
    const clock = new ViewClock(1);
    const first = run(clock, 3, 20);
    for (const step of first.steps) expect(step).toBeGreaterThan(0);
    // The match leaps ahead by ten seconds, as after a long freeze.
    const before = clock.tick;
    run(clock, 1, 0, first.tick + 600);
    expect(clock.tick - before).toBeGreaterThan(500);
  });
});

describe('the pacer', () => {
  const settle = (pacer: Pacer, waitMs: number, reports = 60): void => {
    for (let i = 0; i < reports; i++) pacer.report(waitMs);
  };

  it('leaves the game alone when inputs arrive with a little time to spare', () => {
    const pacer = new Pacer();
    settle(pacer, SAFE_MARGIN_MS + 1);
    expect(pacer.speed).toBe(1);
    expect(pacer.margin).toBeCloseTo(SAFE_MARGIN_MS + 1);
  });

  it('runs a touch faster when inputs are cutting it fine, and faster still when one was late', () => {
    const fine = new Pacer();
    settle(fine, 0);
    expect(fine.speed).toBeGreaterThan(1);
    expect(fine.speed).toBeLessThanOrEqual(1.02);

    const late = new Pacer();
    settle(late, 10);
    late.missed();
    expect(late.margin).toBeLessThan(0);
    expect(late.speed).toBeGreaterThan(fine.speed);
    expect(late.speed).toBeLessThanOrEqual(1.05);
  });

  it('runs a touch slower when inputs arrive much earlier than needed', () => {
    const pacer = new Pacer();
    settle(pacer, 80);
    expect(pacer.speed).toBeLessThan(1);
    expect(pacer.speed).toBeGreaterThanOrEqual(0.9);
  });

  it('does not chase timing finer than one drawn frame', () => {
    const pacer = new Pacer();
    pacer.slackMs = 1000 / 30;
    settle(pacer, SAFE_MARGIN_MS + 25);
    expect(pacer.speed).toBe(1);
  });

  it('settles instead of swinging back and forth', () => {
    const pacer = new Pacer();
    settle(pacer, 60);
    let wait = 60;
    let changes = 0;
    let lastSign = 0;
    for (let tick = 0; tick < 60 * 30; tick++) {
      // Running slow makes every later input wait less; running fast, more.
      wait += (pacer.speed - 1) * TICK_MS;
      pacer.ticked();
      pacer.report(wait);
      const sign = Math.sign(pacer.speed - 1);
      if (sign !== 0 && lastSign !== 0 && sign !== lastSign) changes++;
      if (sign !== 0) lastSign = sign;
    }
    expect(pacer.speed).toBe(1);
    expect(pacer.margin).toBeGreaterThan(SAFE_MARGIN_MS - 3);
    expect(pacer.margin).toBeLessThan(SAFE_MARGIN_MS + 6);
    expect(changes).toBeLessThanOrEqual(1);
  });
});
