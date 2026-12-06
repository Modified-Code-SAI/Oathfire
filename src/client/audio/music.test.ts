// Checks when each piece of music is wanted, when a match reaches its last stretch, and that the
// player fades pieces in and out, plays the tune of a match's end once, and dips under great blows.
// Nobody can listen in a test, so a stand-in for the browser's audio element records what it is told.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TICK_RATE } from '../../sim/data';
import type { ObjectiveView } from '../../sim/modes/types';
import { MUSIC, Music, type Scene, closing, wanted } from './music';

const scene = (over: Partial<Scene> = {}): Scene => ({ menu: false, match: 'on', played: 0, closing: false, ...over });

describe('wanted', () => {
  it('plays the menu theme while the menu is up and nothing is under way', () => {
    expect(wanted(scene({ menu: true, match: 'none' }))).toEqual({ menu: 1, match: 0, final: 0, win: 0, loss: 0 });
  });

  it('plays nothing in the practice yard', () => {
    expect(wanted(scene({ match: 'none' }))).toEqual({ menu: 0, match: 0, final: 0, win: 0, loss: 0 });
  });

  it('swells at the start of a match, gives way after a minute, and plays its own piece for the last stretch', () => {
    expect(wanted(scene({ played: 5 }))).toMatchObject({ match: 1, final: 0 });
    expect(wanted(scene({ played: MUSIC.opening + 1 }))).toMatchObject({ match: 0, final: 0 });
    expect(wanted(scene({ played: 400, closing: true }))).toMatchObject({ match: 0, final: 1 });
    // A match that is close from the start goes straight to the last stretch's piece.
    expect(wanted(scene({ played: 20, closing: true }))).toMatchObject({ match: 0, final: 1 });
  });

  it('keeps the match music, not the menu theme, when the menu is opened mid-match', () => {
    const w = wanted(scene({ menu: true, played: 5 }));
    expect(w.match).toBe(1);
    expect(w.menu).toBe(0);
  });

  it('is silent between the end of a match and the next, apart from the tune `end` starts', () => {
    expect(wanted(scene({ match: 'over' }))).toEqual({ menu: 0, match: 0, final: 0, win: 0, loss: 0 });
  });
});

const cartView = (team: number, score: [number, number], along: number, overtime = false): ObjectiveView => ({
  mode: 'emberRun',
  phase: 'push',
  score,
  target: 3,
  ring: null,
  cart: { pos: [0, 0, 0], yaw: 0, team, along, length: 100, pushers: 1, blocked: false, rolling: 1 },
  clock: 600,
  overtime,
  matchClock: 9999,
  winner: null,
} as unknown as ObjectiveView);

describe('closing', () => {
  const long = 10 * 60 * TICK_RATE;

  it('is true in the last minute on the clock', () => {
    expect(closing({ ticksLeft: MUSIC.closing * TICK_RATE, score: [0, 0], target: 50, objective: null })).toBe(true);
    expect(closing({ ticksLeft: long, score: [0, 0], target: 50, objective: null })).toBe(false);
  });

  it('is true when either side is a few defeats from winning a match decided by defeats', () => {
    expect(closing({ ticksLeft: long, score: [44, 12], target: 50, objective: null })).toBe(false);
    expect(closing({ ticksLeft: long, score: [12, 45], target: 50, objective: null })).toBe(true);
  });

  it('is true in overtime at the cart', () => {
    expect(closing({ ticksLeft: long, score: [0, 0], target: 50, objective: cartView(0, [0, 0], 10, true) })).toBe(true);
  });

  it('is true when a team one point from winning has its cart nearly home, and not before', () => {
    expect(closing({ ticksLeft: long, score: [0, 0], target: 50, objective: cartView(0, [2, 0], 80) })).toBe(true);
    expect(closing({ ticksLeft: long, score: [0, 0], target: 50, objective: cartView(0, [2, 0], 50) })).toBe(false);
    expect(closing({ ticksLeft: long, score: [0, 0], target: 50, objective: cartView(0, [1, 0], 90) })).toBe(false);
    // The other team's points do not count for this cart.
    expect(closing({ ticksLeft: long, score: [0, 0], target: 50, objective: cartView(1, [2, 0], 90) })).toBe(false);
  });

  it('ignores the count of defeats in an objective match', () => {
    expect(closing({ ticksLeft: long, score: [49, 0], target: 50, objective: cartView(0, [0, 0], 10) })).toBe(false);
  });
});

/** A stand-in for the browser's audio element. */
class FakeAudio {
  static made: FakeAudio[] = [];
  volume = 1;
  paused = true;
  ended = false;
  loop = false;
  preload = '';
  currentTime = 0;
  plays = 0;
  constructor(readonly src: string) {
    FakeAudio.made.push(this);
  }
  play(): Promise<void> {
    this.plays++;
    this.paused = false;
    return Promise.resolve();
  }
  pause(): void {
    this.paused = true;
  }
}

describe('Music', () => {
  const had = (globalThis as { Audio?: unknown }).Audio;
  beforeAll(() => {
    (globalThis as { Audio?: unknown }).Audio = FakeAudio;
  });
  afterAll(() => {
    (globalThis as { Audio?: unknown }).Audio = had;
  });

  const piece = (name: string): FakeAudio | undefined => FakeAudio.made.find((a) => a.src.endsWith(`/${name}.mp3`));
  const run = (m: Music, s: Scene, seconds: number): void => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      m.scene(s);
      m.frame(1 / 60);
    }
  };

  it('stays silent until a click allows it, then fades the menu theme in', () => {
    FakeAudio.made = [];
    const m = new Music('/m/');
    run(m, scene({ menu: true, match: 'none' }), 0.5);
    expect(piece('menu')?.plays ?? 0).toBe(0);
    m.start();
    run(m, scene({ menu: true, match: 'none' }), MUSIC.rise + 0.1);
    expect(m.levels.menu).toBe(1);
    expect(piece('menu')!.plays).toBe(1);
    expect(piece('menu')!.loop).toBe(true);
    expect(piece('menu')!.volume).toBeCloseTo(0.7 * 0.6 * MUSIC.level.menu, 5);
  });

  it('fades the menu theme out as a match begins, and the match music in from the top', () => {
    FakeAudio.made = [];
    const m = new Music('/m/');
    m.start();
    run(m, scene({ menu: true, match: 'none' }), 3);
    run(m, scene({ played: 0 }), 0.2);
    const match = piece('match')!;
    expect(match.currentTime).toBe(0);
    run(m, scene({ played: 1 }), MUSIC.fall + 0.1);
    expect(m.levels.menu).toBe(0);
    expect(m.levels.match).toBe(1);
    expect(piece('menu')!.paused).toBe(true);
  });

  it('follows the Volume and Music sliders', () => {
    FakeAudio.made = [];
    const m = new Music('/m/');
    m.start();
    m.setVolume(1, 0);
    run(m, scene({ menu: true, match: 'none' }), 3);
    expect(piece('menu')!.volume).toBe(0);
    m.setVolume(0.5, 1);
    run(m, scene({ menu: true, match: 'none' }), 0.1);
    expect(piece('menu')!.volume).toBeCloseTo(0.5 * MUSIC.level.menu, 5);
  });

  it('plays the winning tune once at the end, then brings the menu theme back', () => {
    FakeAudio.made = [];
    const m = new Music('/m/');
    m.start();
    run(m, scene({ played: 10 }), 3);
    m.end('won');
    const win = piece('win')!;
    expect(win.loop).toBe(false);
    expect(win.plays).toBe(1);
    run(m, scene({ menu: true, match: 'over' }), 1);
    expect(m.levels.win).toBe(1);
    expect(m.levels.match).toBe(0);
    expect(m.levels.menu).toBe(0);
    win.ended = true;
    run(m, scene({ menu: true, match: 'none' }), MUSIC.rise + 0.1);
    expect(m.levels.win).toBe(0);
    expect(m.levels.menu).toBe(1);
  });

  it('has no tune for a draw', () => {
    FakeAudio.made = [];
    const m = new Music('/m/');
    m.start();
    m.end('draw');
    expect(piece('win')).toBeUndefined();
    expect(piece('loss')).toBeUndefined();
  });

  it("fetches the last stretch's piece as a match begins and plays it from its top when the stretch comes", () => {
    FakeAudio.made = [];
    const m = new Music('/m/');
    m.start();
    run(m, scene({ played: 0 }), 0.2);
    const final = piece('final')!;
    expect(final.preload).toBe('auto');
    expect(final.loop).toBe(true);
    expect(final.plays).toBe(0);
    run(m, scene({ played: 200 }), 1);
    final.currentTime = 33;
    run(m, scene({ played: 300, closing: true }), MUSIC.fall + 0.1);
    expect(final.currentTime).toBe(0);
    expect(final.plays).toBe(1);
    expect(m.levels.final).toBe(1);
    expect(m.levels.match).toBe(0);
    expect(final.volume).toBeCloseTo(0.7 * 0.6 * MUSIC.level.final, 5);
  });

  it('crossfades from the opening piece when the last stretch comes early, and stops it for the tune of the end', () => {
    FakeAudio.made = [];
    const m = new Music('/m/');
    m.start();
    run(m, scene({ played: 10 }), 3);
    run(m, scene({ played: 13, closing: true }), MUSIC.fall + 0.1);
    expect(m.levels.match).toBe(0);
    expect(m.levels.final).toBe(1);
    expect(piece('match')!.paused).toBe(true);
    m.end('lost');
    run(m, scene({ menu: true, match: 'over' }), 1);
    expect(m.levels.final).toBe(0);
    expect(m.levels.loss).toBe(1);
  });

  it('dips under a great blow and comes back', () => {
    FakeAudio.made = [];
    const m = new Music('/m/');
    m.start();
    m.setVolume(1, 1);
    run(m, scene({ played: 10 }), 3);
    const full = piece('match')!.volume;
    m.duck(0.5, 0.2, 0.5);
    run(m, scene({ played: 10 }), 0.1);
    expect(piece('match')!.volume).toBeCloseTo(full * 0.5, 2);
    run(m, scene({ played: 10 }), 1);
    expect(piece('match')!.volume).toBeCloseTo(full, 5);
  });
});
