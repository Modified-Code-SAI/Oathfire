import { describe, expect, it } from 'vitest';
import { LINK_WATCH, type LinkReading, LinkWatch } from './linkWatch';

/** Reads the watch every 16 ms from `from` to `to`, with the link as `link` says at each moment, and keeps what it said. */
const watchOver = (watch: LinkWatch, from: number, to: number, link: (t: number) => LinkReading): (string | null)[] => {
  const said: (string | null)[] = [];
  for (let t = from; t < to; t += 16) said.push(watch.read(t, link(t))?.trouble ?? null);
  return said;
};

const sound = (): LinkReading => ({ pingLowMs: 40, quietMs: 10, lateInputs: 0 });

describe('the connection warning', () => {
  it('says nothing on a sound link', () => {
    const watch = new LinkWatch();
    expect(watchOver(watch, 0, 60_000, sound).every((x) => x === null)).toBe(true);
  });

  it('says the link has stalled as soon as the server has been quiet a moment, and lets it go soon after', () => {
    const watch = new LinkWatch();
    // Quiet from 1 s to 1.6 s.
    const link = (t: number): LinkReading => ({ ...sound(), quietMs: t >= 1000 && t < 1600 ? t - 1000 : 10 });
    const said = watchOver(watch, 0, 6000, link);
    const at = (t: number): string | null => said[Math.floor(t / 16)]!;
    expect(at(1300)).toBeNull();
    expect(at(1450)).toBe('stalled');
    expect(at(1600 + LINK_WATCH.holdMs - 100)).toBe('stalled');
    expect(at(1600 + LINK_WATCH.holdMs + 100)).toBeNull();
    expect(watch.read(1450, link(1450))?.text).toBe('Connection stalled');
  });

  it('calls a link unsteady that keeps hiccuping, and not one that hiccups now and then', () => {
    const every = (gapEvery: number) => (t: number): LinkReading => ({ ...sound(), quietMs: t % gapEvery < 300 ? t % gapEvery : 10 });
    // A 300 ms gap every 2 s: five in ten seconds.
    const often = watchOver(new LinkWatch(), 0, 20_000, every(2000));
    expect(often.slice(-100).every((x) => x === 'unsteady')).toBe(true);
    // One every 6 s: never more than two in ten.
    const seldom = watchOver(new LinkWatch(), 0, 30_000, every(6000));
    expect(seldom.every((x) => x === null)).toBe(true);
  });

  it('calls it unsteady when the server keeps saying inputs came too late', () => {
    const lateEvery = (ms: number) => (t: number): LinkReading => ({ ...sound(), lateInputs: Math.floor(t / ms) });
    expect(watchOver(new LinkWatch(), 0, 20_000, lateEvery(1000)).slice(-10)).toEqual(Array(10).fill('unsteady'));
    expect(watchOver(new LinkWatch(), 0, 20_000, lateEvery(2500)).every((x) => x === null)).toBe(true);
  });

  it('tells a long round trip with its length, until it is well back down', () => {
    const watch = new LinkWatch();
    expect(watch.read(0, { ...sound(), pingLowMs: 140 })).toBeNull();
    expect(watch.read(16, { ...sound(), pingLowMs: 180 })).toEqual({ trouble: 'slow', text: 'High ping · 180 ms' });
    // Just under the mark it is still told: a ping hovering round it does not blink on and off.
    expect(watch.read(5000, { ...sound(), pingLowMs: 135 })?.trouble).toBe('slow');
    expect(watch.read(5016, { ...sound(), pingLowMs: 110 })?.trouble).toBe('slow');
    expect(watch.read(5016 + LINK_WATCH.holdMs + 16, { ...sound(), pingLowMs: 110 })).toBeNull();
  });

  it('puts a stall before a long round trip', () => {
    const watch = new LinkWatch();
    watch.read(0, { ...sound(), pingLowMs: 200 });
    expect(watch.read(16, { pingLowMs: 200, quietMs: 500, lateInputs: 0 })?.trouble).toBe('stalled');
  });
});
