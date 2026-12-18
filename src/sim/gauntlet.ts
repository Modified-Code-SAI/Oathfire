// The Gauntlet: one against one in the Proving Yard, against a bot hero, then another, each bout against tougher bots,
// until one of them beats the player. The first eight bouts are one against each hero, in an order drawn for the run;
// past them the bouts go on, at the bots' very best, round the heroes again. A run is counted in bouts won, and the
// longest is kept.
//
// What the player has done in the Gauntlet is kept with the settings as a short line of text, so that an account
// carries it to any computer. Shared by the game and the server, which puts two copies of a save together.

import { type BoonDef, type BoonId, draftBoons, isBoonId } from './boons';
import { HERO_IDS, type Body, type HeroId } from './data';
import { objectFrom, wholeUpTo } from './checks';

/** The bots' levels as the game names them (src/client/settings.ts DIFFICULTIES). */
export type GauntletLevel = 'superEasy' | 'easy' | 'normal' | 'tough' | 'hard' | 'extreme';

/** Special boss encounters at milestone Gauntlet bouts. */
export type GauntletBossKind = 'warden' | 'sovereign' | null;

export const GAUNTLET = {
  /** The first to defeat the other this many times wins the bout. */
  target: 3,
  /** If neither gets there, the one ahead when the time runs out wins it; level, and the bout is fought again. */
  minutes: 4,
  /** The bots of each bout, from the first; every bout past the last of these is at the last. */
  levels: ['superEasy', 'easy', 'normal', 'normal', 'tough', 'tough', 'hard', 'hard', 'extreme'] as const satisfies readonly GauntletLevel[],
  /** Bouts to face every hero once: winning them all clears the Gauntlet. */
  round: HERO_IDS.length,
} as const;

/** The run under way, or the one to come: the order of its foes, drawn from `seed`, and how many bouts it has won. */
export interface GauntletRun {
  seed: number;
  won: number;
  /** Oath Boons collected during the current roguelite run. */
  boons?: BoonId[];
  /** Pending draft choices awaiting selection between bouts. */
  pendingChoices?: BoonId[];
}

/** What the player has done in the Gauntlet. */
export interface GauntletSave {
  /** The run under way, or the next to start if `won` is 0. */
  run: GauntletRun;
  /** The most bouts won in one run, and the hero who won the last of them. */
  best: number;
  bestHero: HeroId | null;
  /** Runs ended, and of those (and the one under way) how many won all eight. */
  runs: number;
  cleared: number;
}

/** A bout as it is fought: its number from 1, the foe and the bots' level. */
export interface Bout {
  bout: number;
  foe: HeroId;
  body: Body;
  level: GauntletLevel;
}

/** The order of the run's foes: all eight heroes, shuffled from the seed. */
export const foeOrder = (seed: number): HeroId[] => {
  let s = seed >>> 0 || 1;
  // A small, fast spread of the seed (xorshift), enough to shuffle eight.
  const next = (): number => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
  const order: HeroId[] = [...HERO_IDS];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
};

/** The bots' level of a bout, by its number from 1. */
export const levelOf = (bout: number): GauntletLevel => GAUNTLET.levels[Math.min(Math.max(1, bout), GAUNTLET.levels.length) - 1]!;

/** Special boss encounter kind for a Gauntlet bout number (`warden` at bout 4, `sovereign` at bout 8). */
export const gauntletBossKind = (bout: number): GauntletBossKind => {
  if (bout === 4) return 'warden';
  if (bout === 8) return 'sovereign';
  return null;
};

/** Three deterministic Oath Boon definitions offered for the current run's next draft. */
export const gauntletBoutBoonDefs = (run: Readonly<GauntletRun>): BoonDef[] => {
  const draftSeed = ((run.seed >>> 0) ^ Math.imul((run.won + 1) >>> 0, 2654435761)) >>> 0 || 1;
  return draftBoons(draftSeed, 3, run.boons ?? []);
};

/** Three deterministic Oath Boon IDs offered for the current run's next draft. */
export const gauntletBoutChoices = (run: Readonly<GauntletRun>): BoonId[] =>
  gauntletBoutBoonDefs(run).map((b) => b.id);

/** Applies a chosen Oath Boon to the current Gauntlet run and clears pending choices. */
export const pickGauntletBoon = (save: GauntletSave, boonId: BoonId): GauntletSave => {
  if (!isBoonId(boonId)) return save;
  const choices = save.run.pendingChoices ?? gauntletBoutChoices(save.run);
  if (choices.length > 0 && !choices.includes(boonId)) return save;
  const existing = save.run.boons ?? [];
  const nextBoons = existing.includes(boonId) ? [...existing] : [...existing, boonId];
  const nextRun: GauntletRun = {
    seed: save.run.seed,
    won: save.run.won,
    boons: nextBoons,
  };
  return { ...save, run: nextRun };
};

/** The `n`th bout of a run, from 1. Each foe is a man or a woman by the seed, and the other the next time round. */
export const boutOf = (run: GauntletRun, n: number): Bout => {
  const order = foeOrder(run.seed);
  const i = (n - 1) % order.length;
  const round = Math.floor((n - 1) / order.length);
  const body: Body = ((run.seed >>> i) & 1) ^ (round & 1) ? 'female' : 'male';
  return { bout: n, foe: order[i]!, body, level: levelOf(n) };
};

/** The bout to be fought next. */
export const nextBout = (save: GauntletSave): Bout => boutOf(save.run, save.run.won + 1);

/** Who the player is, so that a foe of their own hero can be told apart. */
export interface Fighter {
  hero: HeroId;
  body: Body;
}

/**
 * A bout as the player meets it: a foe of the player's own hero and version is the other version, as in any match
 * against bots, so that the two never share a name.
 */
export const facing = (b: Bout, me?: Fighter | null): Bout =>
  me && b.foe === me.hero && b.body === me.body ? { ...b, body: me.body === 'male' ? 'female' : 'male' } : b;

/** The seed of the run after one: spread, so that one run's order says nothing of the next's. */
const nextSeed = (seed: number): number => (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0 || 1;

export const newGauntlet = (seed: number): GauntletSave => ({ run: { seed: seed >>> 0 || 1, won: 0 }, best: 0, bestHero: null, runs: 0, cleared: 0 });

/** How a bout came out. Leaving one before its end loses it. */
export type BoutOutcome = 'won' | 'lost' | 'draw';

/** What a bout did to the Gauntlet. */
export interface GauntletChange {
  before: GauntletSave;
  after: GauntletSave;
  /** The bout fought. */
  bout: Bout;
  outcome: BoutOutcome;
  /** True if the run ended with it: lost, or left. */
  ended: boolean;
  /** True if it was left before its end. */
  left: boolean;
  /** True if the run's bouts won are now more than any run's before. */
  best: boolean;
  /** True if it was the eighth won, every hero beaten. */
  cleared: boolean;
}

const cloneRun = (run: Readonly<GauntletRun>): GauntletRun => ({
  seed: run.seed,
  won: run.won,
  ...(run.boons && run.boons.length > 0 ? { boons: [...run.boons] } : {}),
  ...(run.pendingChoices && run.pendingChoices.length > 0 ? { pendingChoices: [...run.pendingChoices] } : {}),
});

/**
 * Puts a bout on the Gauntlet. A win moves the run on to the next bout, a draw has it fought again, and a loss ends
 * the run: the next one starts from the first bout, against foes in a new order.
 */
export const recordBout = (save: GauntletSave, outcome: BoutOutcome, hero: HeroId, left = false): GauntletChange => {
  const bout = nextBout(save);
  const lost = outcome === 'lost' || left;
  const after: GauntletSave = { ...save, run: cloneRun(save.run) };
  let best = false, cleared = false;
  if (lost) {
    after.runs = save.runs + 1;
    after.run = { seed: nextSeed(save.run.seed), won: 0 };
  } else if (outcome === 'won') {
    after.run.won = save.run.won + 1;
    if (after.run.won > save.best) {
      after.best = after.run.won;
      after.bestHero = hero;
      best = true;
    }
    if (after.run.won === GAUNTLET.round) {
      after.cleared = save.cleared + 1;
      cleared = true;
    }
  }
  return { before: save, after, bout, outcome: lost ? 'lost' : outcome, ended: lost, left: left && outcome !== 'lost', best, cleared };
};

/** A run given up by the player, before its next bout: it ends where it stands, and the next starts afresh. */
export const giveUpRun = (save: GauntletSave): GauntletSave =>
  save.run.won === 0 ? save : { ...save, runs: save.runs + 1, run: { seed: nextSeed(save.run.seed), won: 0 } };

const whole = (x: unknown, most = 1e6): number => wholeUpTo(x, most);

const cleanBoonList = (raw: unknown): BoonId[] => {
  if (!Array.isArray(raw)) return [];
  const out: BoonId[] = [];
  for (const item of raw) {
    if (isBoonId(item) && !out.includes(item)) out.push(item);
    if (out.length >= 12) break;
  }
  return out;
};

/** Reads the Gauntlet from its line of text, or null for anything that is not one. */
export const gauntletFrom = (text: string): GauntletSave | null => {
  if (!text || text.length > 1200) return null;
  const r = objectFrom(text);
  if (!r) return null;
  const seed = whole(r.s, 0xffffffff);
  if (seed === 0) return null;
  const won = whole(r.w);
  const best = Math.max(won, whole(r.b));
  const hero = HERO_IDS.includes(r.h as HeroId) ? (r.h as HeroId) : null;
  const boons = cleanBoonList(r.bn);
  const pendingChoices = cleanBoonList(r.pc);
  const run: GauntletRun = {
    seed,
    won,
    ...(boons.length > 0 ? { boons } : {}),
    ...(pendingChoices.length > 0 ? { pendingChoices } : {}),
  };
  return { run, best, bestHero: best > 0 ? hero : null, runs: whole(r.n), cleared: whole(r.c) };
};

/** The Gauntlet as a line of text, as the settings keep it. */
export const gauntletText = (save: GauntletSave): string =>
  JSON.stringify({
    s: save.run.seed,
    w: save.run.won,
    b: save.best,
    ...(save.bestHero ? { h: save.bestHero } : {}),
    n: save.runs,
    c: save.cleared,
    ...(save.run.boons && save.run.boons.length > 0 ? { bn: save.run.boons } : {}),
    ...(save.run.pendingChoices && save.run.pendingChoices.length > 0 ? { pc: save.run.pendingChoices } : {}),
  });

/**
 * Puts two copies of the Gauntlet together, from two computers: the longest run and the most runs and clears stand.
 * Of the two runs, the one further on stands: the later, by runs ended, and then the one with more bouts won.
 */
export const mergeGauntlet = (mine: GauntletSave, theirs: GauntletSave): GauntletSave => {
  const later = theirs.runs > mine.runs || (theirs.runs === mine.runs && theirs.run.won > mine.run.won) ? theirs : mine;
  const bestOf = theirs.best > mine.best ? theirs : mine;
  return {
    run: cloneRun(later.run),
    best: bestOf.best,
    bestHero: bestOf.bestHero,
    runs: Math.max(mine.runs, theirs.runs),
    cleared: Math.max(mine.cleared, theirs.cleared),
  };
};
