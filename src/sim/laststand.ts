// Last Stand: the player and four bot team mates hold the Proving Yard against wave after wave of enemy heroes.
//
// Each wave brings more foes, then sharper ones: three at Super easy, four, then five, and from there a half step
// along the bot settings each wave (match/matched.ts `levelsAt`) until they come at Extreme, wave after wave.
// Everyone has one life a wave: a hero who falls stays down until the wave is over. A wave is held when every foe
// in it is down, or when its clock runs out with any of the player's side still standing; then, after a short
// breath, everyone goes home whole, the fallen with them, and the next wave comes. The run ends the moment the
// whole of the player's side is down at once. How many waves were held is the score, and the best is kept.
//
// The rules here only count and decide. The match against bots (src/client/match/session.ts) brings the foes in
// and out and plays them.

import { TICK_RATE } from './data';

export const LAST_STAND = {
  /** Foes in each of the first waves, then as many as the last of these, for every wave after. */
  foes: [3, 4, 5],
  /** Where on the line from Super easy (0) to Extreme (5) the first wave's foes play, and how far each wave moves them. */
  firstLevel: 0,
  levelStep: 0.5,
  /**
   * How well the player's team mates play, every wave: a little under team mates at any bot setting, so that the
   * player's own play decides how far a run goes. Measured with a bot in the player's seat, 8 runs each: a weak one
   * held 3 to 7 waves (most 6), a sharp one 5 to 11 (most 7). With team mates as sharp as Tough's, both held 6 to 9.
   */
  mates: 0.3,
  /** Seconds a wave may last. Run out with any of the player's side standing, it is held. */
  waveSeconds: 150,
  /** Seconds of breath between one wave and the next, with the fallen still down. */
  rest: 6,
  /** Seconds before the first wave comes, to get ready at the gate. */
  first: 4,
  /** Waves a run must hold to count as won: for the day's and the week's challenges, and the season's track. */
  win: 5,
} as const;

const secs = (seconds: number): number => Math.round(seconds * TICK_RATE);

/** One wave: how many foes come, and how well they play. */
export interface Wave {
  number: number;
  foes: number;
  level: number;
}

/** The wave numbered `n`, from 1. */
export const waveOf = (n: number): Wave => {
  const { foes } = LAST_STAND;
  return {
    number: n,
    foes: foes[Math.min(n, foes.length) - 1]!,
    level: Math.min(5, LAST_STAND.firstLevel + (n - 1) * LAST_STAND.levelStep),
  };
};

/** What Last Stand tells the match and the screen, as it happens. */
export type LastStandEvent =
  | { type: 'waveStart'; wave: Wave }
  | { type: 'waveHeld'; wave: Wave; byTime: boolean; held: number }
  | { type: 'lastStanding' }
  | { type: 'runOver'; held: number };

/** How the run stands, for the screen. */
export interface LastStandView {
  /** The wave being fought, or about to come. */
  wave: Wave;
  /** 'ready' before the first wave, 'fight' during one, 'rest' between two, 'over' once the run has ended. */
  phase: 'ready' | 'fight' | 'rest' | 'over';
  /** Ticks left on the wave's clock, or on the breath before the next. */
  clock: number;
  /** Waves held so far. */
  held: number;
  /** Heroes standing, the player's side first, and the foes of this wave. */
  standing: [number, number];
}

/**
 * Keeps the count of a run of Last Stand. Told each tick how many stand on each side; says when a wave starts, is
 * held, when the player's side is down to its last, and when the run is over.
 */
export class LastStand {
  readonly view: LastStandView = { wave: waveOf(1), phase: 'ready', clock: secs(LAST_STAND.first), held: 0, standing: [0, 0] };
  private lastCalled = false;

  /** True while a wave is being fought: the fallen stay down. */
  get fighting(): boolean {
    return this.view.phase === 'fight';
  }

  /** One tick, with how many of the player's side and of the wave's foes stand. */
  step(ours: number, theirs: number): LastStandEvent[] {
    const out: LastStandEvent[] = [];
    const view = this.view;
    view.standing = [ours, theirs];
    if (view.phase === 'over') return out;
    if (view.phase === 'ready' || view.phase === 'rest') {
      if (--view.clock <= 0) {
        view.phase = 'fight';
        view.clock = secs(LAST_STAND.waveSeconds);
        this.lastCalled = false;
        out.push({ type: 'waveStart', wave: view.wave });
      }
      return out;
    }
    // The whole side down at once ends the run, even with the wave down too.
    if (ours <= 0) {
      view.phase = 'over';
      view.clock = 0;
      out.push({ type: 'runOver', held: view.held });
      return out;
    }
    if (ours === 1 && theirs > 0 && !this.lastCalled) {
      this.lastCalled = true;
      out.push({ type: 'lastStanding' });
    }
    const timeUp = --view.clock <= 0;
    if (theirs <= 0 || timeUp) {
      view.held++;
      out.push({ type: 'waveHeld', wave: view.wave, byTime: theirs > 0, held: view.held });
      view.wave = waveOf(view.wave.number + 1);
      view.phase = 'rest';
      view.clock = secs(LAST_STAND.rest);
    }
    return out;
  }
}

/** What the player has done in Last Stand: the most waves held in a run, as whom, and how many runs. */
export interface LastStandSave {
  best: number;
  hero: string;
  runs: number;
}

/** A saved Last Stand record, or null if the text is not one. Empty text is no runs yet. */
export const lastStandFrom = (text: unknown): LastStandSave | null => {
  if (text === '') return { best: 0, hero: '', runs: 0 };
  if (typeof text !== 'string' || text.length > 200) return null;
  try {
    const raw: unknown = JSON.parse(text);
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
    const { b, h, n } = raw as Record<string, unknown>;
    const whole = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < 1e6;
    if (!whole(b) || !whole(n) || typeof h !== 'string' || h.length > 40) return null;
    return { best: b, hero: h, runs: n };
  } catch {
    return null;
  }
};

export const lastStandText = (save: LastStandSave): string => JSON.stringify({ b: save.best, h: save.hero, n: save.runs });

/** A run ended with `held` waves held as `hero`: the record after it, and whether it was the best yet. */
export const recordRun = (save: LastStandSave, held: number, hero: string): { after: LastStandSave; best: boolean } => {
  const best = held > save.best;
  return { after: { best: best ? held : save.best, hero: best ? hero : save.hero, runs: save.runs + 1 }, best };
};

/** Two records of the same player, from two computers: the longer best, and the more runs. */
export const mergeLastStand = (a: LastStandSave, b: LastStandSave): LastStandSave => {
  const top = b.best > a.best ? b : a;
  return { best: top.best, hero: top.hero, runs: Math.max(a.runs, b.runs) };
};
