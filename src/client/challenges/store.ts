// Where the player stands on today's challenges and this week's, kept in the browser like the builds.
// A new day brings new daily challenges and a new week a new weekly one; what was done toward the old ones goes.
// What a finished challenge pays is handed back for the hero's mastery, which the builds keep (and an account
// with them), so it is never lost, though the count toward a challenge is this computer's alone.

import type { Keeper } from '../builds/store';
import {
  type Challenge,
  type ChallengeState,
  KNOWN_THINGS,
  type MatchRecord,
  counted,
  dailyFor,
  dayEnds,
  dayKey,
  weekEnds,
  weekKey,
  weeklyFor,
} from './challenges';

/** A challenge as the player sees it. */
export interface ChallengeView {
  challenge: Challenge;
  count: number;
  done: boolean;
}

/** Today's challenges and the week's, and how long each has left in milliseconds. */
export interface ChallengeBoard {
  daily: ChallengeView[];
  weekly: ChallengeView;
  dayLeft: number;
  weekLeft: number;
}

/** What a match did toward a challenge. */
export interface ChallengeNews {
  challenge: Challenge;
  from: number;
  to: number;
  /** True if this match finished it. */
  finished: boolean;
}

interface Saved {
  day: string;
  daily: ChallengeState[];
  week: string;
  weekly: ChallengeState[];
}

const KEY = 'oathfire.challenges.v1';

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** A saved state for a challenge, if the save has a sound one for it. */
const stateOf = (c: Challenge, raw: unknown): ChallengeState | null => {
  if (!Array.isArray(raw)) return null;
  const found = raw.find((x) => isObject(x) && x.id === c.id);
  if (!isObject(found)) return null;
  const seen = Array.isArray(found.seen) ? [...new Set(found.seen.filter((x): x is string => typeof x === 'string' && KNOWN_THINGS.has(x)))] : [];
  const n = typeof found.count === 'number' && Number.isFinite(found.count) ? Math.floor(found.count) : 0;
  const count = c.kind === 'heroes' || c.kind === 'roles' || c.kind === 'games' ? seen.length : n;
  return { id: c.id, count: Math.max(0, Math.min(c.goal, count)), seen };
};

const fresh = (c: Challenge): ChallengeState => ({ id: c.id, count: 0, seen: [] });

export class Challenges {
  private saved: Saved;

  constructor(
    private readonly keeper: Keeper | null,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.saved = this.load();
  }

  /** Where the player stands now. */
  board(): ChallengeBoard {
    const now = this.now();
    const { daily, weekly } = this.current(now);
    const view = (c: Challenge, s: ChallengeState): ChallengeView => ({ challenge: c, count: s.count, done: s.count >= c.goal });
    return {
      daily: daily.map(([c, s]) => view(c, s)),
      weekly: view(...weekly),
      dayLeft: dayEnds(now).getTime() - now.getTime(),
      weekLeft: weekEnds(now).getTime() - now.getTime(),
    };
  }

  /**
   * A match was played to its end: counts it toward every challenge not yet done. Says what moved, and the mastery
   * points the challenges it finished pay, which go to the hero it was played as.
   */
  matchEnded(match: MatchRecord): { news: ChallengeNews[]; reward: number } {
    const now = this.now();
    const { daily, weekly } = this.current(now);
    const news: ChallengeNews[] = [];
    let reward = 0;
    const step = ([c, s]: [Challenge, ChallengeState]): ChallengeState => {
      if (s.count >= c.goal) return s;
      const after = counted(c, s, match);
      if (after.count > s.count) {
        const finished = after.count >= c.goal;
        news.push({ challenge: c, from: s.count, to: after.count, finished });
        if (finished) reward += c.reward;
      }
      return after;
    };
    this.saved = { day: dayKey(now), daily: daily.map(step), week: weekKey(now), weekly: [step(weekly)] };
    this.save();
    return { news, reward };
  }

  /** The day's and the week's challenges with where they stand, starting afresh where the day or week is new. */
  private current(now: Date): { daily: Array<[Challenge, ChallengeState]>; weekly: [Challenge, ChallengeState] } {
    const day = dayKey(now), week = weekKey(now);
    const { saved } = this;
    const daily = dailyFor(day).map((c): [Challenge, ChallengeState] => [c, (saved.day === day && stateOf(c, saved.daily)) || fresh(c)]);
    const w = weeklyFor(week);
    return { daily, weekly: [w, (saved.week === week && stateOf(w, saved.weekly)) || fresh(w)] };
  }

  private load(): Saved {
    const empty: Saved = { day: '', daily: [], week: '', weekly: [] };
    try {
      const raw: unknown = JSON.parse(this.keeper?.getItem(KEY) ?? 'null');
      if (!isObject(raw)) return empty;
      return {
        day: typeof raw.day === 'string' ? raw.day : '',
        daily: Array.isArray(raw.daily) ? (raw.daily as ChallengeState[]) : [],
        week: typeof raw.week === 'string' ? raw.week : '',
        weekly: Array.isArray(raw.weekly) ? (raw.weekly as ChallengeState[]) : [],
      };
    } catch {
      return empty;
    }
  }

  private save(): void {
    try {
      this.keeper?.setItem(KEY, JSON.stringify(this.saved));
    } catch {
      // A full or refused store only means the count is not remembered past this visit.
    }
  }
}
