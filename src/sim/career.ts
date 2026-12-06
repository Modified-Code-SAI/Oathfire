// A player's career with each hero: what all their matches add up to, the most they have done in any one match,
// and the last few matches played. It is kept with the hero's progress (progress.ts), so a signed-in player's
// account carries it from one computer to another, and it is put together with another copy the same way:
// every count is the larger of the two, and the recent matches are both lists in one.

import type { Tally } from './tally';

/** The counts a match adds to a career, as the scoreboard keeps them (tally.ts). */
export const CAREER_STATS = ['defeats', 'assists', 'falls', 'damage', 'healing', 'shielded'] as const satisfies ReadonlyArray<keyof Tally>;
export type CareerStat = (typeof CAREER_STATS)[number];

/** The counts a personal best is kept for. Fewest falls is no feat in a match cut short, so falls have none. */
export const BEST_STATS = ['defeats', 'assists', 'damage', 'healing', 'shielded'] as const satisfies readonly CareerStat[];
export type BestStat = (typeof BEST_STATS)[number];

export interface Career {
  /** Matches played to their end. */
  matches: number;
  wins: number;
  /** Seconds played in them. */
  seconds: number;
  /** Every count, over all of them. */
  totals: Record<CareerStat, number>;
  /** The most of each done in one match. */
  best: Record<BestStat, number>;
}

/** One match, as the list of recent ones keeps it. */
export interface RecentMatch {
  /** When it ended, in milliseconds since 1970: also what tells two matches apart. */
  at: number;
  outcome: 'won' | 'lost' | 'draw';
  /** What it was played for, as a room names it (net/arena.ts): 'emberRun', 'skirmish', 'duel' and so on. */
  game: string;
  /** The map's id for an objective match, or '' for one in the Proving Yard. */
  map: string;
  online: boolean;
  seconds: number;
  stats: Record<CareerStat, number>;
}

/** How many recent matches are kept for each hero. */
export const RECENT_KEPT = 10;

const zeros = <K extends string>(keys: readonly K[]): Record<K, number> => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;

export const emptyCareer = (): Career => ({ matches: 0, wins: 0, seconds: 0, totals: zeros(CAREER_STATS), best: zeros(BEST_STATS) });

/**
 * A match added to a career. Says which personal bests it beat: none for the first match, which has nothing to
 * beat.
 */
export const withMatch = (career: Career, match: RecentMatch): { career: Career; beaten: BestStat[] } => {
  const totals = { ...career.totals };
  for (const k of CAREER_STATS) totals[k] += match.stats[k];
  const best = { ...career.best };
  const beaten: BestStat[] = [];
  for (const k of BEST_STATS) {
    if (match.stats[k] <= best[k]) continue;
    if (career.matches > 0) beaten.push(k);
    best[k] = match.stats[k];
  }
  return {
    career: { matches: career.matches + 1, wins: career.wins + (match.outcome === 'won' ? 1 : 0), seconds: career.seconds + match.seconds, totals, best },
    beaten,
  };
};

/** The newest matches of both lists, each once, newest first. */
export const mergeRecent = (a: readonly RecentMatch[], b: readonly RecentMatch[], keep = RECENT_KEPT): RecentMatch[] => {
  const byTime = new Map<number, RecentMatch>();
  for (const m of [...a, ...b]) if (!byTime.has(m.at)) byTime.set(m.at, m);
  return [...byTime.values()].sort((x, y) => y.at - x.at).slice(0, keep);
};

/** Two copies of a career put together: every count the larger. */
export const mergeCareer = (a: Career | undefined, b: Career | undefined): Career | undefined => {
  if (!a || !b) return a ?? b;
  const out = emptyCareer();
  out.matches = Math.max(a.matches, b.matches);
  out.wins = Math.max(a.wins, b.wins);
  out.seconds = Math.max(a.seconds, b.seconds);
  for (const k of CAREER_STATS) out.totals[k] = Math.max(a.totals[k], b.totals[k]);
  for (const k of BEST_STATS) out.best[k] = Math.max(a.best[k], b.best[k]);
  return out;
};

// ---------------------------------------------------------------------------------------------- reading a save

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
/** A count as a whole number, 0 for anything that is not one. */
const whole = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.min(Math.floor(x), 1e12) : 0);
const counts = <K extends string>(raw: unknown, keys: readonly K[]): Record<K, number> => {
  const out = zeros(keys);
  if (isObject(raw)) for (const k of keys) out[k] = whole(raw[k]);
  return out;
};

/** A career from a save, keeping only what makes sense, or undefined for none. */
export const cleanCareer = (raw: unknown): Career | undefined => {
  if (!isObject(raw)) return undefined;
  const matches = whole(raw.matches);
  return { matches, wins: Math.min(matches, whole(raw.wins)), seconds: whole(raw.seconds), totals: counts(raw.totals, CAREER_STATS), best: counts(raw.best, BEST_STATS) };
};

const OUTCOMES = new Set(['won', 'lost', 'draw']);
/**
 * What a match can be played for: the same as ROOM_GAMES in net/arena.ts, and Last Stand (laststand.ts), played only
 * against bots. The tests check.
 */
const GAMES = new Set(['emberRun', 'stronghold', 'signalFires', 'skirmish', 'duel', 'freeplay', 'lastStand']);

/** The recent matches from a save, each sound one once, newest first. */
export const cleanRecent = (raw: unknown): RecentMatch[] => {
  if (!Array.isArray(raw)) return [];
  const out: RecentMatch[] = [];
  for (const m of raw) {
    if (!isObject(m) || !whole(m.at) || !OUTCOMES.has(m.outcome as string) || !GAMES.has(m.game as string)) continue;
    out.push({
      at: whole(m.at),
      outcome: m.outcome as RecentMatch['outcome'],
      game: m.game as string,
      map: typeof m.map === 'string' && m.map.length < 32 ? m.map : '',
      online: m.online === true,
      seconds: whole(m.seconds),
      stats: counts(m.stats, CAREER_STATS),
    });
  }
  return mergeRecent(out, []);
};
