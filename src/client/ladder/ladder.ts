// The ranked ladder against bots: six ranks, Bronze to Champion, each played against bots of one of the six levels
// (settings.ts DIFFICULTIES), so the bots grow tougher as the player climbs. Every rank below Champion has three
// steps, III to I, of 100 points each; a win is worth points, more on a run of wins, a loss takes some away, and a
// new rank holds for a few matches before a loss can take the player out of it. Champion has no steps: its points
// count on.
//
// The whole ladder is one number, the rating: 300 points to a rank and 100 to a step, Champion from 1500 up. It is
// kept with the settings as a short line of text, so that an account carries it to any computer without its
// database being changed (firebase/firestore.rules lets a save hold only the keys it has).
//
// Which objective and map each ranked match is played on is the ladder's to say: the twelve of them in turn, so
// that no two matches in a row share either.

import type { Difficulty, Game } from '../settings';

export const TIERS = ['bronze', 'silver', 'gold', 'platinum', 'diamond', 'champion'] as const;
export type Tier = (typeof TIERS)[number];

export const TIER_NAMES: Readonly<Record<Tier, string>> = {
  bronze: 'Bronze',
  silver: 'Silver',
  gold: 'Gold',
  platinum: 'Platinum',
  diamond: 'Diamond',
  champion: 'Champion',
};

/** The bots each rank is played against: one level of the six for each. */
export const TIER_BOTS: Readonly<Record<Tier, Difficulty>> = {
  bronze: 'superEasy',
  silver: 'easy',
  gold: 'normal',
  platinum: 'tough',
  diamond: 'hard',
  champion: 'extreme',
};

export const LADDER = {
  /** Points to a step of a rank, and steps to a rank below Champion. */
  step: 100,
  steps: 3,
  /** Where Champion starts. */
  champion: 1500,
  /** Points for a win, and the more for each win from the third in a row on. */
  win: 35,
  run: 10,
  runFrom: 3,
  /** Points a loss takes away, and a draw gives. */
  loss: 20,
  draw: 5,
  /** Matches after reaching a rank in which a loss cannot take the player out of it again. */
  hold: 3,
} as const;

/** Where a player stands on the ladder, and what they have done on it. */
export interface Ladder {
  /** Every point won and lost, as one number: see `rankOf`. */
  rating: number;
  /** The highest rating ever reached. */
  peak: number;
  wins: number;
  losses: number;
  draws: number;
  /** Wins in a row so far as a number above 0, or losses in a row below it. */
  run: number;
  /** Matches left in which the rank just reached holds against a loss. */
  hold: number;
  /** Ranked matches played: which of the objectives and maps is next. */
  played: number;
}

export const newLadder = (): Ladder => ({ rating: 0, peak: 0, wins: 0, losses: 0, draws: 0, run: 0, hold: 0, played: 0 });

/** A rank as it is shown. */
export interface Rank {
  tier: Tier;
  /** The rank's place among the six, from 0. */
  index: number;
  /** The step within the rank, 0 the lowest (shown as III) to 2 the highest (I). Always 0 at Champion. */
  step: number;
  /** Points into the step, 0 to 99; at Champion, every point above where it starts. */
  points: number;
}

/** Where a rating stands. */
export const rankOf = (rating: number): Rank => {
  const r = Math.max(0, Math.floor(rating));
  if (r >= LADDER.champion) return { tier: 'champion', index: TIERS.length - 1, step: 0, points: r - LADDER.champion };
  const index = Math.floor(r / (LADDER.step * LADDER.steps));
  const into = r - index * LADDER.step * LADDER.steps;
  return { tier: TIERS[index]!, index, step: Math.floor(into / LADDER.step), points: into % LADDER.step };
};

/** Where a rank starts, as a rating. */
export const rankStart = (index: number): number => (index >= TIERS.length - 1 ? LADDER.champion : index * LADDER.step * LADDER.steps);

const STEP_NAMES = ['III', 'II', 'I'] as const;
/** "Gold II", or "Champion". */
export const rankName = (rank: Rank): string => (rank.tier === 'champion' ? TIER_NAMES.champion : `${TIER_NAMES[rank.tier]} ${STEP_NAMES[rank.step]}`);

/** How a ranked match came out for the player. Leaving one before its end is a loss. */
export type LadderOutcome = 'won' | 'lost' | 'draw';

/** What one ranked match did to the ladder. */
export interface LadderChange {
  before: Ladder;
  after: Ladder;
  outcome: LadderOutcome;
  /** Points won (above 0) or lost (below). */
  points: number;
  /** Of those, what the run of wins added. */
  run: number;
  /** True if a loss was held at the start of a rank just reached. */
  held: boolean;
  /** Up or down a step, or a whole rank, or neither. */
  moved: 'rankUp' | 'stepUp' | 'stepDown' | 'rankDown' | null;
  /** True if the match was left before its end. */
  left: boolean;
}

/** Puts one ranked match on the ladder. */
export const recordMatch = (ladder: Ladder, outcome: LadderOutcome, left = false): LadderChange => {
  const before = { ...ladder };
  const was = rankOf(before.rating);
  let points = 0, run = 0, held = false;
  let rating = before.rating;
  let streak = before.run;
  if (outcome === 'won') {
    streak = Math.max(0, streak) + 1;
    run = streak >= LADDER.runFrom ? LADDER.run : 0;
    points = LADDER.win + run;
    rating += points;
  } else if (outcome === 'lost') {
    streak = Math.min(0, streak) - 1;
    const floor = before.hold > 0 ? rankStart(was.index) : 0;
    const to = Math.max(floor, rating - LADDER.loss);
    held = before.hold > 0 && to === floor && rating - LADDER.loss < floor;
    points = to - rating;
    rating = to;
  } else {
    streak = 0;
    points = LADDER.draw;
    rating += points;
  }
  const now = rankOf(rating);
  const moved = now.index > was.index ? 'rankUp' : now.index < was.index ? 'rankDown' : now.step > was.step ? 'stepUp' : now.step < was.step ? 'stepDown' : null;
  const after: Ladder = {
    rating,
    peak: Math.max(before.peak, rating),
    wins: before.wins + (outcome === 'won' ? 1 : 0),
    losses: before.losses + (outcome === 'lost' ? 1 : 0),
    draws: before.draws + (outcome === 'draw' ? 1 : 0),
    run: streak,
    // A rank just reached holds for the next few matches; each match after that uses one up.
    hold: moved === 'rankUp' ? LADDER.hold : Math.max(0, before.hold - 1),
    played: before.played + 1,
  };
  return { before, after, outcome, points, run, held, moved, left };
};

/** The objectives a ranked match is played for, and the maps, in the turn they come round. */
const RANKED_GAMES: readonly Game[] = ['emberRun', 'stronghold', 'signalFires'];
const RANKED_MAPS: readonly string[] = ['vowbridge', 'bellgarth', 'harrowmill', 'fanewood', 'hewnhollow'];

/** What the next ranked match is: its objective and map in turn, against the bots of the player's rank. */
export const nextMatch = (ladder: Ladder): { game: Game; map: string; difficulty: Difficulty; tier: Tier } => {
  const n = ladder.played;
  const tier = rankOf(ladder.rating).tier;
  return { game: RANKED_GAMES[n % RANKED_GAMES.length]!, map: RANKED_MAPS[n % RANKED_MAPS.length]!, difficulty: TIER_BOTS[tier], tier };
};

const count = (x: unknown, most = 1e7): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.min(Math.floor(x), most) : 0);

/** The ladder as a short line of text, as the settings keep it. */
export const ladderText = (ladder: Ladder): string =>
  JSON.stringify({ r: ladder.rating, p: ladder.peak, w: ladder.wins, l: ladder.losses, d: ladder.draws, s: ladder.run, h: ladder.hold, n: ladder.played });

/** The ladder kept in a line of text, or a new one for an empty line; null for a line that is not one. */
export const ladderFrom = (text: unknown): Ladder | null => {
  if (text === '') return newLadder();
  if (typeof text !== 'string' || text.length > 400) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.r !== 'number' || !Number.isFinite(o.r)) return null;
  const rating = count(o.r);
  const run = typeof o.s === 'number' && Number.isFinite(o.s) ? Math.max(-1000, Math.min(1000, Math.trunc(o.s))) : 0;
  return {
    rating,
    peak: Math.max(rating, count(o.p)),
    wins: count(o.w),
    losses: count(o.l),
    draws: count(o.d),
    run,
    hold: Math.min(LADDER.hold, count(o.h)),
    played: count(o.n),
  };
};
