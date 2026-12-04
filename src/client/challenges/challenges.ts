// Daily and weekly challenges: small goals that give a reason to play today, and a bigger one for the week.
// Each pays mastery (src/sim/mastery.ts) to the hero played in the match that completes it.
//
// The challenges of a day and of a week are drawn from the date alone, so everyone has the same ones on the same
// day, on any computer. A day starts at midnight where the player is, and a week on Monday. What has been done
// toward them is kept in the browser (store.ts); what they pay goes to the hero's mastery, which an account keeps.

import { HERO_IDS, type HeroId, type Role } from '../../sim/data';
import { isObjective } from '../../sim/net/arena';
import type { ObjectiveMode } from '../../sim/modes/types';
import type { Game } from '../settings';

/** What a challenge counts. */
export type ChallengeKind =
  /** Matches seen through to their end, won or lost. */
  | 'finish'
  /** Matches won. */
  | 'win'
  /** Foes defeated. */
  | 'defeats'
  | 'assists'
  | 'damage'
  /** Healing and shielding given, together. */
  | 'mend'
  /** Matches finished as a hero of one role. */
  | 'role'
  /** Matches finished of one objective. */
  | 'game'
  /** Different heroes a match was finished as. */
  | 'heroes'
  /** Different roles a match was finished as. */
  | 'roles'
  /** Different objectives a match was finished of. */
  | 'games';

export interface Challenge {
  /** Its name in a save: never change one, so a save keeps its place. */
  id: string;
  kind: ChallengeKind;
  /** How much of what it counts is needed. */
  goal: number;
  /** For a 'role' challenge, the role. */
  role?: Role;
  /** For a 'game' challenge, the objective. */
  game?: ObjectiveMode;
  /** What it asks, as the player reads it. */
  words: string;
  /** Mastery points it pays. */
  reward: number;
  /** A day's challenges are each from a different family, so that a day never asks for the same thing twice. */
  family: string;
}

/** Mastery points a challenge pays: a daily is worth about one match, the weekly about five. */
export const CHALLENGE_REWARD = { daily: 60, weekly: 300 } as const;

/** How many challenges a day has. */
export const DAILY_COUNT = 3;

const daily = (id: string, family: string, kind: ChallengeKind, goal: number, words: string, extra: Partial<Challenge> = {}): Challenge =>
  ({ id, family, kind, goal, words, reward: CHALLENGE_REWARD.daily, ...extra });
const weekly = (id: string, kind: ChallengeKind, goal: number, words: string): Challenge =>
  ({ id, family: id, kind, goal, words, reward: CHALLENGE_REWARD.weekly });

const ROLE_WORDS: Record<Role, string> = { bulwark: 'a Bulwark', striker: 'a Striker', prowler: 'a Prowler', mender: 'a Mender' };
const GAME_WORDS: Record<ObjectiveMode, string> = { emberRun: 'Ember Run', stronghold: 'Stronghold', signalFires: 'Signal Fires' };

/**
 * The challenges a day may have. The numbers are about one and a half matches against bots of what a hero of an
 * average sort does in one (measured 2026-12-04 over six bot matches: 10 defeats, 21 assists, 37,000 damage; a
 * Mender about 37,000 healing).
 */
export const DAILY: readonly Challenge[] = [
  daily('finish3', 'play', 'finish', 3, 'Finish 3 matches'),
  daily('win2', 'play', 'win', 2, 'Win 2 matches'),
  daily('defeats15', 'fight', 'defeats', 15, 'Defeat 15 foes'),
  daily('assists25', 'fight', 'assists', 25, 'Get 25 assists'),
  daily('damage50k', 'fight', 'damage', 50_000, 'Deal 50,000 damage'),
  daily('mend30k', 'mend', 'mend', 30_000, 'Heal or shield 30,000'),
  ...(['bulwark', 'striker', 'prowler', 'mender'] as const).map((role) =>
    daily(`role-${role}`, 'role', 'role', 1, `Finish a match as ${ROLE_WORDS[role]}`, { role })),
  ...(['emberRun', 'stronghold', 'signalFires'] as const).map((game) =>
    daily(`game-${game}`, 'game', 'game', 1, `Finish a match of ${GAME_WORDS[game]}`, { game })),
  daily('heroes2', 'heroes', 'heroes', 2, 'Finish matches as 2 different heroes'),
];

/** The challenges a week may have: one of them. */
export const WEEKLY: readonly Challenge[] = [
  weekly('win8', 'win', 8, 'Win 8 matches'),
  weekly('finish12', 'finish', 12, 'Finish 12 matches'),
  weekly('defeats100', 'defeats', 100, 'Defeat 100 foes'),
  weekly('damage400k', 'damage', 400_000, 'Deal 400,000 damage'),
  weekly('roles4', 'roles', 4, 'Finish a match in every role'),
  weekly('games3', 'games', 3, 'Finish a match of every objective'),
  weekly('heroes5', 'heroes', 5, 'Finish matches as 5 different heroes'),
];

const BY_ID = new Map([...DAILY, ...WEEKLY].map((c) => [c.id, c]));
export const challengeById = (id: string): Challenge | undefined => BY_ID.get(id);

// ------------------------------------------------------------------------------------------------------ dates

const pad = (n: number): string => String(n).padStart(2, '0');
/** A day by its date where the player is, such as "2026-12-04". */
export const dayKey = (now: Date): string => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
/** A week by the date of its Monday. */
export const weekKey = (now: Date): string => {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  return dayKey(monday);
};
/** When the day of `now` ends, at the next midnight. */
export const dayEnds = (now: Date): Date => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
/** When the week of `now` ends, at the midnight starting the next Monday. */
export const weekEnds = (now: Date): Date => new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) + 7);

/** A time left, as a player reads it: "5 h 12 min", "3 days". */
export const timeLeft = (ms: number): string => {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ${minutes % 60} min`;
  const days = Math.floor(hours / 24);
  return days === 1 ? `1 day ${hours % 24} h` : `${days} days`;
};

// ---------------------------------------------------------------------------------------------------- drawing

/** A number from a string that is the same everywhere: FNV-1a. */
const hash = (s: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
};
const mulberry = (seed: number) => (): number => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** The day's challenges: DAILY_COUNT of them, each from a different family. */
export const dailyFor = (day: string): Challenge[] => {
  const random = mulberry(hash(`daily ${day}`));
  const left = [...DAILY];
  const out: Challenge[] = [];
  while (out.length < DAILY_COUNT && left.length) {
    const pick = left[Math.floor(random() * left.length)]!;
    out.push(pick);
    for (let i = left.length - 1; i >= 0; i--) if (left[i]!.family === pick.family) left.splice(i, 1);
  }
  return out;
};

/** The week's challenge. */
export const weeklyFor = (week: string): Challenge => WEEKLY[hash(`weekly ${week}`) % WEEKLY.length]!;

// ----------------------------------------------------------------------------------------------------- counting

/** A match as the challenges see it, played to its end. */
export interface MatchRecord {
  hero: HeroId;
  role: Role;
  /** What it was played for. */
  game: Game;
  won: boolean;
  defeats: number;
  assists: number;
  damage: number;
  /** Healing and shielding given, together. */
  mended: number;
}

/** Where a challenge stands. */
export interface ChallengeState {
  id: string;
  /** How much of its goal is done, never more than the goal. */
  count: number;
  /** For a challenge of different things (heroes, roles, objectives), those done so far. */
  seen: string[];
}

/** What a challenge adds for a match, before the goal caps it. Null for a challenge of different things. */
const amount = (c: Challenge, m: MatchRecord): number | null => {
  switch (c.kind) {
    case 'finish':
      return 1;
    case 'win':
      return m.won ? 1 : 0;
    case 'defeats':
      return m.defeats;
    case 'assists':
      return m.assists;
    case 'damage':
      return Math.round(m.damage);
    case 'mend':
      return Math.round(m.mended);
    case 'role':
      return m.role === c.role ? 1 : 0;
    case 'game':
      return m.game === c.game ? 1 : 0;
    default:
      return null;
  }
};

/** The thing a challenge of different things counts in a match, or null if the match has none of it. */
const thing = (c: Challenge, m: MatchRecord): string | null => {
  if (c.kind === 'heroes') return m.hero;
  if (c.kind === 'roles') return m.role;
  // A duel or free play with friends is no objective.
  if (c.kind === 'games') return isObjective(m.game) ? m.game : null;
  return null;
};

/** A challenge's state after a match. The one given is left as it was. */
export const counted = (c: Challenge, state: ChallengeState, m: MatchRecord): ChallengeState => {
  const add = amount(c, m);
  if (add !== null) return { ...state, count: Math.min(c.goal, state.count + Math.max(0, add)) };
  const t = thing(c, m);
  const seen = t !== null && !state.seen.includes(t) ? [...state.seen, t] : state.seen;
  return { ...state, seen, count: Math.min(c.goal, seen.length) };
};

/** Everything a challenge of different things can count, so a save naming anything else is put right. */
export const KNOWN_THINGS = new Set<string>([...HERO_IDS, 'bulwark', 'striker', 'prowler', 'mender', 'emberRun', 'stronghold', 'signalFires']);
