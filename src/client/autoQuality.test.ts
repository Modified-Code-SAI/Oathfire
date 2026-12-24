import { describe, expect, it } from 'vitest';
import { AUTO, AutoQuality } from './autoQuality';
import { QUALITIES, QUALITY, type Quality, isQuality, lighter } from './settings';

/** Plays `seconds` of half-second counts at `fps`, and returns every step down that was asked for, in order. */
const play = (auto: AutoQuality, from: Quality, fps: number, seconds: number): Quality[] => {
  const steps: Quality[] = [];
  let quality = from;
  for (let t = 0; t < seconds; t += 0.5) {
    const next = auto.judge(quality, fps, 0.5);
    if (next) steps.push((quality = next));
  }
  return steps;
};

describe('the picture qualities', () => {
  it('run from Lowest to Ultra, each step down lighter than the one above', () => {
    expect(QUALITIES).toEqual(['lowest', 'low', 'medium', 'high', 'ultra']);
    expect(lighter('ultra')).toBe('high');
    expect(lighter('high')).toBe('medium');
    expect(lighter('medium')).toBe('low');
    expect(lighter('low')).toBe('lowest');
    expect(lighter('lowest')).toBeNull();
    for (const quality of QUALITIES) {
      const below = lighter(quality);
      if (!below) continue;
      expect(QUALITY[below].pixelRatioCap).toBeLessThan(QUALITY[quality].pixelRatioCap);
      expect(QUALITY[below].grass).toBeLessThan(QUALITY[quality].grass);
      expect(QUALITY[below].shadowMap).toBeLessThanOrEqual(QUALITY[quality].shadowMap);
      expect(QUALITY[below].msaa).toBeLessThanOrEqual(QUALITY[quality].msaa);
      expect(QUALITY[below].spellLights).toBeLessThanOrEqual(QUALITY[quality].spellLights);
      expect(QUALITY[below].decals).toBeLessThanOrEqual(QUALITY[quality].decals);
      expect(QUALITY[below].particles).toBeLessThan(QUALITY[quality].particles);
    }
  });

  it('leave Low, Medium and High drawing as they always have, and define Ultra showcase profile', () => {
    expect(QUALITY.low).toEqual({ pixelRatioCap: 1, msaa: 0, shadowMap: 1024, bloom: false, grass: 0.4, spellLights: 0, decals: 0, particles: 0.65, ultraPost: false });
    expect(QUALITY.medium).toEqual({ pixelRatioCap: 1.25, msaa: 2, shadowMap: 2048, bloom: true, grass: 0.7, spellLights: 2, decals: 12, particles: 0.85, ultraPost: false });
    expect(QUALITY.high).toEqual({ pixelRatioCap: 1.75, msaa: 4, shadowMap: 4096, bloom: true, grass: 1, spellLights: 4, decals: 18, particles: 1.0, ultraPost: false });
    expect(QUALITY.ultra).toEqual({ pixelRatioCap: 2.0, msaa: 4, shadowMap: 4096, bloom: true, grass: 1.25, spellLights: 4, decals: 24, particles: 1.25, ultraPost: true });
  });

  it('draw half the dots of Low on Lowest, and no fewer than half', () => {
    const share = QUALITY.lowest.pixelRatioCap ** 2;
    expect(share).toBeGreaterThanOrEqual(0.45);
    expect(share).toBeLessThanOrEqual(0.55);
    expect(QUALITY.lowest.bloom).toBe(false);
    expect(QUALITY.lowest.msaa).toBe(0);
  });

  it('know their own names and no others', () => {
    for (const quality of QUALITIES) expect(isQuality(quality)).toBe(true);
    for (const other of ['', 'insane', 'Low', null, undefined, 3]) expect(isQuality(other)).toBe(false);
  });
});

describe('the picture quality stepping down by itself', () => {
  it('judges nothing while the world is still arriving', () => {
    const auto = new AutoQuality();
    expect(play(auto, 'high', 5, AUTO.settle)).toEqual([]);
  });

  it('steps down once after three seconds of slow frames, then rests before it judges again', () => {
    const auto = new AutoQuality();
    play(auto, 'high', 60, AUTO.settle);
    expect(play(auto, 'high', 30, 2.5)).toEqual([]);
    expect(auto.judge('high', 30, 0.5)).toBe('medium');
    // Five seconds for the lighter picture to be built, however slow they are, then three more of slow frames.
    expect(play(auto, 'medium', 5, AUTO.rest + 2.5)).toEqual([]);
    expect(auto.judge('medium', 30, 0.5)).toBe('low');
  });

  it('stays where frames come well', () => {
    for (const quality of QUALITIES) {
      const auto = new AutoQuality();
      expect(play(auto, quality, 60, 120)).toEqual([]);
      expect(play(auto, quality, 42, 120)).toEqual([]);
    }
  });

  it('forgives slow frames at half the rate good ones come', () => {
    const auto = new AutoQuality();
    play(auto, 'high', 60, AUTO.settle);
    // Two and a half slow seconds, five good ones, then two and a half slow again: never three on end.
    expect(play(auto, 'high', 30, 2.5)).toEqual([]);
    expect(play(auto, 'high', 60, 5)).toEqual([]);
    expect(play(auto, 'high', 30, 2.5)).toEqual([]);
    expect(auto.judge('high', 30, 0.5)).toBe('medium');
  });

  it('takes the last step, to Lowest, only where Low is truly struggling', () => {
    // Under a screen or a browser held to 30 frames a second, Low stays: a lighter picture would draw no more frames.
    for (const fps of [41, 35, 30, 29, 28, 26, AUTO.struggling]) {
      const auto = new AutoQuality();
      expect(play(auto, 'low', fps, 120)).toEqual([]);
    }
    for (const fps of [24, 20, 12, 3]) {
      const auto = new AutoQuality();
      play(auto, 'low', fps, AUTO.settle);
      expect(play(auto, 'low', fps, 3)).toEqual(['lowest']);
    }
  });

  it('comes down from High to Lowest one step at a time on a computer that struggles with them all, and no further', () => {
    const auto = new AutoQuality();
    expect(play(auto, 'high', 10, 600)).toEqual(['medium', 'low', 'lowest']);
    expect(play(auto, 'lowest', 1, 600)).toEqual([]);
  });

  it('comes down from Ultra through High to Lowest smoothly when frames struggle', () => {
    const auto = new AutoQuality();
    expect(play(auto, 'ultra', 10, 600)).toEqual(['high', 'medium', 'low', 'lowest']);
    const capped = new AutoQuality();
    expect(play(capped, 'ultra', 30, 600)).toEqual(['high', 'medium', 'low']);
  });

  it('stops at Low on a computer that draws Low at thirty frames a second', () => {
    const auto = new AutoQuality();
    expect(play(auto, 'high', 30, 600)).toEqual(['medium', 'low']);
  });
});
