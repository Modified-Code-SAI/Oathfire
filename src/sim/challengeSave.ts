// Where a player stands on the day's challenges and the week's (src/client/challenges/), as a line of text kept with
// their settings, and so with their account: the counts follow them to any computer. Two copies are put together
// without losing what either did on the same day or week.

import { isObject, wholeUpTo } from './checks';

/** Where one challenge stands: how much of it is done, and for a challenge of different things, those done. */
export interface ChallengeCount {
  id: string;
  count: number;
  seen: string[];
}

/** The day and the week the counts are for (each as its date), and the counts. */
export interface ChallengeSave {
  day: string;
  daily: ChallengeCount[];
  week: string;
  weekly: ChallengeCount[];
}

export const emptyChallengeSave = (): ChallengeSave => ({ day: '', daily: [], week: '', weekly: [] });

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const NAME = /^[A-Za-z0-9_-]{1,40}$/;
/** More than any challenge could hold: a day has three, a week one, and the most different things one counts is 13 heroes. */
const MOST = 16;

/** The counts in a save that are sound; null if it is not a list. */
const countsFrom = (raw: unknown): ChallengeCount[] | null => {
  if (!Array.isArray(raw)) return null;
  const out: ChallengeCount[] = [];
  for (const x of raw.slice(0, MOST)) {
    if (!isObject(x) || typeof x.id !== 'string' || !NAME.test(x.id) || out.some((c) => c.id === x.id)) continue;
    const count = wholeUpTo(x.count, 1e9);
    const seen = Array.isArray(x.seen) ? [...new Set(x.seen.filter((s): s is string => typeof s === 'string' && NAME.test(s)))].slice(0, MOST) : [];
    out.push({ id: x.id, count, seen });
  }
  return out;
};

/** The save a line of text holds: an empty one for an empty line, null for one that is not a save. */
export const challengeSaveFrom = (text: unknown): ChallengeSave | null => {
  if (text === '') return emptyChallengeSave();
  if (typeof text !== 'string' || text.length > 4096) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(raw)) return null;
  const dated = (x: unknown): string | null => (typeof x === 'string' && (x === '' || DATE.test(x)) ? x : null);
  const day = dated(raw.day), week = dated(raw.week);
  const daily = countsFrom(raw.daily), weekly = countsFrom(raw.weekly);
  if (day === null || week === null || !daily || !weekly) return null;
  return { day, daily, week, weekly };
};

export const challengeSaveText = (save: ChallengeSave): string => JSON.stringify(save);

/** One challenge's counts from two copies: the larger count, and every thing either saw. */
const mergeCounts = (a: readonly ChallengeCount[], b: readonly ChallengeCount[]): ChallengeCount[] => {
  const out = new Map<string, ChallengeCount>();
  for (const c of [...a, ...b]) {
    const had = out.get(c.id);
    out.set(c.id, had ? { id: c.id, count: Math.max(had.count, c.count), seen: [...new Set([...had.seen, ...c.seen])] } : { ...c, seen: [...c.seen] });
  }
  return [...out.values()];
};

/**
 * Two copies of a player's challenges put together. For the same day (or week) both counts of a challenge are
 * kept as the larger: a player plays on one computer at a time, and each takes up the other's count as it starts.
 * Where they are for different days, the later day's stand, since the earlier day's challenges are over.
 */
export const mergeChallengeSaves = (a: ChallengeSave, b: ChallengeSave): ChallengeSave => {
  const pick = (ka: string, la: ChallengeCount[], kb: string, lb: ChallengeCount[]): [string, ChallengeCount[]] =>
    ka === kb ? [ka, mergeCounts(la, lb)] : ka > kb ? [ka, mergeCounts(la, [])] : [kb, mergeCounts(lb, [])];
  const [day, daily] = pick(a.day, a.daily, b.day, b.daily);
  const [week, weekly] = pick(a.week, a.weekly, b.week, b.weekly);
  return { day, daily, week, weekly };
};
