// Where the player stands on today's challenges and this week's, kept with the settings as a line of text
// (src/sim/challengeSave.ts), so a signed-in player's counts follow them to any computer with the account.
// A new day brings new daily challenges and a new week a new weekly one; what was done toward the old ones goes.
// What a finished challenge pays is handed back for the hero's mastery, which the builds keep.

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
import { isObject } from '../../sim/checks';
import { type ChallengeSave, challengeSaveFrom, challengeSaveText, emptyChallengeSave } from '../../sim/challengeSave';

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

/** Where the counts are kept: the settings' line for them, which the account carries. */
export interface ChallengePlace {
  read(): string;
  write(text: string): void;
}

/** Where this browser kept the counts before they went with the settings. Taken up once, then let go. */
export const OLD_KEY = 'oathfire.challenges.v1';

/** A place of its own, for a store nothing else reads. */
const placeHere = (): ChallengePlace => {
  let text = '';
  return { read: () => text, write: (t) => void (text = t) };
};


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
  private readonly place: ChallengePlace;

  /** `keeper` is the browser's store, read once for counts kept there before they went with the settings. */
  constructor(
    place: ChallengePlace | null,
    private readonly now: () => Date = () => new Date(),
    keeper: Keeper | null = null,
  ) {
    this.place = place ?? placeHere();
    this.takeUpOld(keeper);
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
    this.place.write(challengeSaveText({ day: dayKey(now), daily: daily.map(step), week: weekKey(now), weekly: [step(weekly)] }));
    return { news, reward };
  }

  /** The day's and the week's challenges with where they stand, starting afresh where the day or week is new. */
  private current(now: Date): { daily: Array<[Challenge, ChallengeState]>; weekly: [Challenge, ChallengeState] } {
    const day = dayKey(now), week = weekKey(now);
    const saved = this.saved();
    const daily = dailyFor(day).map((c): [Challenge, ChallengeState] => [c, (saved.day === day && stateOf(c, saved.daily)) || fresh(c)]);
    const w = weeklyFor(week);
    return { daily, weekly: [w, (saved.week === week && stateOf(w, saved.weekly)) || fresh(w)] };
  }

  /** What the settings hold: nothing done, if they hold nothing that can be read. */
  private saved(): ChallengeSave {
    return challengeSaveFrom(this.place.read()) ?? emptyChallengeSave();
  }

  /** Counts this browser kept before they went with the settings, taken up if the settings have none yet. */
  private takeUpOld(keeper: Keeper | null): void {
    try {
      const old = keeper?.getItem(OLD_KEY);
      if (old == null) return;
      const raw: unknown = JSON.parse(old);
      const save = isObject(raw) ? challengeSaveFrom(JSON.stringify({ day: raw.day, daily: raw.daily, week: raw.week, weekly: raw.weekly })) : null;
      if (save && this.place.read() === '') this.place.write(challengeSaveText(save));
      keeper?.removeItem?.(OLD_KEY);
    } catch {
      // Nothing there that can be read: the counts start afresh.
    }
  }
}
