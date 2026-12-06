import { describe, expect, it } from 'vitest';
import { MENU_FPS, MenuPacer } from './pace';

/** Plays `seconds` of a screen refreshing `hz` times a second (with the browser's clock a little uneven), and counts the frames drawn. */
const run = (hz: number, paced: (t: number) => boolean, seconds = 4, jitter = 0.03, seed = 7) => {
  const pacer = new MenuPacer();
  let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  let t = 1000;
  const drawn: number[] = [];
  for (let i = 0; i < hz * seconds; i++) {
    t += (1000 / hz) * (1 + (rnd() - 0.5) * 2 * jitter);
    if (pacer.due(t, paced(t))) drawn.push(t);
  }
  return { pacer, drawn, perSecond: (from: number) => drawn.filter((d) => d >= from).length / (t - from) * 1000 };
};

describe('menu frame pacing', () => {
  it('draws every refresh in play, whatever the screen', () => {
    for (const hz of [30, 60, 75, 120, 144, 240, 360]) {
      const { drawn } = run(hz, () => false);
      expect(drawn.length).toBe(hz * 4);
    }
  });

  it('draws every refresh with a menu up on a screen of 60 to about 110 Hz', () => {
    for (const hz of [30, 50, 60, 75, 90, 100]) {
      const { drawn } = run(hz, () => true);
      expect(drawn.length).toBe(hz * 4);
    }
  });

  it('draws 55 to about 80 frames a second with a menu up on fast screens, evenly', () => {
    // 165 Hz is right on a boundary (three times 55): either is right, as long as it holds to one.
    for (const [hz, choices] of [[120, [2]], [144, [2]], [165, [2, 3]], [180, [3]], [240, [4]], [360, [6]]] as const) {
      const { pacer, drawn, perSecond } = run(hz, () => true);
      const every = pacer.every;
      expect(choices).toContain(every);
      const rate = perSecond(2000);
      expect(rate).toBeGreaterThanOrEqual(MENU_FPS - 1);
      expect(rate).toBeLessThan(83);
      // Evenly: each drawn frame the same number of refreshes after the one before.
      const gaps = drawn.slice(10).map((d, i) => d - drawn[i + 9]!);
      for (const gap of gaps) expect(Math.round(gap / (1000 / hz))).toBe(every);
    }
  });

  it('holds to one pace on a screen right at a boundary, however uneven the clock', () => {
    for (const hz of [110, 165, 220]) {
      for (let seed = 1; seed <= 25; seed++) {
        const { drawn } = run(hz, () => true, 4, 0.06, seed);
        const steps = new Set(drawn.slice(20).map((d, i) => Math.round((d - drawn[i + 19]!) / (1000 / hz))));
        expect(steps.size).toBe(1);
      }
    }
  });

  it('draws at once when play starts again, and holds back only from the first refresh after the menu goes up', () => {
    // A 240 Hz screen: playing for one second, the menu up for one, playing again.
    const playing = (t: number) => t < 2000 || t >= 3000;
    const { drawn } = run(240, (t) => !playing(t), 3);
    const inMenu = drawn.filter((d) => d >= 2000 && d < 3000).length;
    expect(inMenu).toBeGreaterThanOrEqual(58);
    expect(inMenu).toBeLessThanOrEqual(62);
    const back = drawn.filter((d) => d >= 3000);
    // Every refresh from the first one back in play.
    expect(back.length).toBeGreaterThanOrEqual(238);
  });

  it('judges the screen by its usual refresh, not by a stall or a hidden tab', () => {
    const pacer = new MenuPacer();
    let t = 0;
    for (let i = 0; i < 40; i++) pacer.due((t += 1000 / 144), true);
    // A long stall, then a hidden tab coming back after five seconds.
    pacer.due((t += 180), true);
    pacer.due((t += 5000), true);
    expect(pacer.refresh).toBeCloseTo(1000 / 144, 3);
    expect(pacer.every).toBe(2);
  });

  it('draws a refresh that comes late rather than waiting for another', () => {
    const pacer = new MenuPacer();
    let t = 0;
    for (let i = 0; i < 40; i++) pacer.due((t += 1000 / 240), true);
    // The browser misses a few refreshes: the next one comes long after the last drawn frame, and is drawn.
    expect(pacer.due((t += 30), true)).toBe(true);
  });

  it('draws the very first refresh, before it knows the screen', () => {
    expect(new MenuPacer().due(123, true)).toBe(true);
  });
});
