// Bots that match the player: a bot setting beside the six, for casual matches against bots, that starts where
// the player's last matches left it and, as a match is played, eases the bots off a player who is being run over
// and sharpens them against one who is running away with it, so that matches stay close.
//
// The bots' strength is a level on a line from 0 (Super easy) to 5 (Extreme), in between the settings as well as
// on them: see `levelsAt`. Within a match it moves a quarter of a setting at a time, every so often, by how the
// fights of the last minute and a half have gone (since the last change, if it was nearer), and how the score
// stands (`Matcher`). After the match the next
// one starts from where this one ended, a little sharper for a win and a little easier for a loss (`matchedAfter`).

import type { BotEase } from '../../../server/bots/brain';
import { type BotLevel, BOT_SKILLS } from '../../../server/bots/levels';
import { TICK_RATE } from '../../sim/data';
import { BOT_LEVELS, type BotLevelId } from '../../sim/net/arena';

export const MATCHED = {
  /** The top of the line: Extreme. Super easy is 0. */
  top: BOT_LEVELS.length - 1,
  /** Where a player who has never had the bots matched starts, if their chosen setting says nothing: Normal. */
  first: 2,
  /** Seconds into a match before the bots are first changed, so that a slow start says nothing. */
  settle: 45,
  /** Seconds between looks at how the match is going. */
  every: 20,
  /**
   * Seconds after a change before the next look, which weighs only the fights since the change: so the bots are
   * judged as they play now, and are not pushed on and on past where the match is even by fights already answered.
   */
  after: 40,
  /** Seconds of play each look weighs: the fights of the last minute and a half. */
  window: 90,
  /** How far one look moves the bots, in settings. */
  step: 0.25,
  /** The most a match moves the bots from where it started, in settings, either way. */
  reach: 1.5,
  /**
   * How one-sided the match must be going for the bots to change, from -1 (the player's side losing every fight
   * and well behind) to 1. Easing comes a little sooner than sharpening: a player being run over is having a worse
   * time than one winning easily.
   */
  ease: -0.25,
  sharpen: 0.3,
  /** How much each part weighs in how the match is going: the side's fights, the player's own, and the score. */
  weigh: { side: 0.45, own: 0.35, score: 0.2 },
  /** Fewer falls than this in the window count as fewer fights than tell anything: the balance is scaled down. */
  sideFew: 6,
  ownFew: 3,
  /** How far the next match's start moves on a win or a loss, in settings, and again as much for a one-sided one. */
  carry: 0.25,
} as const;

/** The bots' strength between the settings: no holding back. */
const NO_EASE: Required<BotEase> = { aim: 1, react: 0, trigger: 1, abilities: 0 };

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** A level on the line, kept to it: a number from 0 to `MATCHED.top`. */
export const onLine = (level: number): number => (Number.isFinite(level) ? Math.min(MATCHED.top, Math.max(0, level)) : MATCHED.first);

/** Where a bot setting stands on the line. */
export const levelOf = (id: BotLevelId): number => BOT_LEVELS.indexOf(id);

/** The bot setting nearest a level on the line, by which it is named. */
export const nearestSetting = (level: number): BotLevelId => BOT_LEVELS[Math.round(onLine(level))]!;

/**
 * How well the bots play at a level on the line, for the player's own team and for the other: on a setting, just
 * as that setting has it (BOT_SKILLS); between two, part of the way from one to the next, the holding back too.
 */
export const levelsAt = (level: number): { friends: BotLevel; foes: BotLevel } => {
  const at = onLine(level);
  const lo = Math.floor(at);
  const hi = Math.min(MATCHED.top, lo + 1);
  const t = at - lo;
  const a = BOT_SKILLS[BOT_LEVELS[lo]!];
  const b = BOT_SKILLS[BOT_LEVELS[hi]!];
  const easeA: Required<BotEase> = { ...NO_EASE, ...('ease' in a.foes ? a.foes.ease : {}) };
  const easeB: Required<BotEase> = { ...NO_EASE, ...('ease' in b.foes ? b.foes.ease : {}) };
  const ease: Required<BotEase> = {
    aim: lerp(easeA.aim, easeB.aim, t),
    react: lerp(easeA.react, easeB.react, t),
    trigger: lerp(easeA.trigger, easeB.trigger, t),
    abilities: lerp(easeA.abilities, easeB.abilities, t),
  };
  const holds = ease.aim !== 1 || ease.react !== 0 || ease.trigger !== 1 || ease.abilities !== 0;
  return {
    friends: { skill: lerp(a.friends.skill, b.friends.skill, t) },
    foes: { skill: lerp(a.foes.skill, b.foes.skill, t), ...(holds ? { ease } : {}) },
  };
};

/** One fall the matcher counts: when, on which side, and whether it was the player's own or by the player. */
interface Fall {
  tick: number;
  /** True for the player's side. */
  ours: boolean;
  me: boolean;
  byMe: boolean;
}

/** How the match is going, from -1 (the player's side losing everything) to 1, and its parts. */
export interface Going {
  side: number;
  own: number;
  score: number;
  all: number;
}

/**
 * Watches a match as it is played and moves the bots' strength to keep it close. It is told each fall and, each
 * tick, how the score stands; every so often it looks back over the last minute and a half and, if the match is
 * going one way, moves the bots a quarter of a setting the other.
 */
export class Matcher {
  /** Where the bots were when the match started. */
  readonly start: number;
  /** Where the bots are now. */
  level: number;
  /** How the match was going at the last look. */
  going: Going = { side: 0, own: 0, score: 0, all: 0 };
  /** Every change made, in order: the tick and the level it moved to. */
  readonly moves: Array<{ tick: number; level: number }> = [];
  private falls: Fall[] = [];
  private nextLook = Math.round(MATCHED.settle * TICK_RATE);
  /** The tick of the last change: fights before it were against the bots as they were, and are not weighed. */
  private changed = -1;

  constructor(start: number) {
    this.start = onLine(start);
    this.level = this.start;
  }

  /** A hero has fallen: on the player's side or not, and the player themselves or by the player's hand. */
  fell(tick: number, ours: boolean, me: boolean, byMe: boolean): void {
    this.falls.push({ tick, ours, me, byMe });
  }

  /**
   * One tick of the match. `lead` is how far the player's side leads on the score, from -1 to 1: the difference
   * as a share of what wins.
   * @returns true if the bots' strength changed.
   */
  step(tick: number, lead: number): boolean {
    if (tick < this.nextLook) return false;
    this.nextLook = tick + Math.round(MATCHED.every * TICK_RATE);
    const since = Math.max(this.changed, tick - Math.round(MATCHED.window * TICK_RATE));
    this.falls = this.falls.filter((f) => f.tick > since);
    this.going = goingOf(this.falls, lead);
    const lowest = Math.max(0, this.start - MATCHED.reach);
    const highest = Math.min(MATCHED.top, this.start + MATCHED.reach);
    let to = this.level;
    if (this.going.all >= MATCHED.sharpen) to = Math.min(highest, this.level + MATCHED.step);
    else if (this.going.all <= MATCHED.ease) to = Math.max(lowest, this.level - MATCHED.step);
    if (to === this.level) return false;
    this.level = to;
    this.changed = tick;
    this.nextLook = tick + Math.round(MATCHED.after * TICK_RATE);
    this.moves.push({ tick, level: to });
    return true;
  }
}

/** How a match is going, by the falls of the last minute and a half and the score. */
export const goingOf = (falls: readonly Fall[], lead: number): Going => {
  let ours = 0, theirs = 0, mine = 0, byMe = 0;
  for (const f of falls) {
    if (f.ours) ours++;
    else theirs++;
    if (f.me) mine++;
    if (f.byMe) byMe++;
  }
  const side = (theirs - ours) / Math.max(MATCHED.sideFew, ours + theirs);
  const own = (byMe - mine) / Math.max(MATCHED.ownFew, byMe + mine);
  const score = Math.max(-1, Math.min(1, lead));
  const all = MATCHED.weigh.side * side + MATCHED.weigh.own * own + MATCHED.weigh.score * score;
  return { side, own, score, all };
};

/**
 * Where the bots start the next match: where this one left them, a little sharper after a win and a little easier
 * after a loss, and again as much again for a one-sided result. `margin` is how far the player's side won or lost
 * by, from 0 (level) to 1 (the other side scored nothing). A match left before its end moves them only as far as
 * it had.
 */
export const matchedAfter = (ended: number, outcome: 'won' | 'lost' | 'draw' | 'left', margin: number): number => {
  const by = MATCHED.carry * (1 + Math.max(0, Math.min(1, margin)));
  const nudge = outcome === 'won' ? by : outcome === 'lost' ? -by : 0;
  return Math.round(onLine(ended + nudge) * 100) / 100;
};

/** Where a match left the bots that match the player: where they started it, where they ended it, and where the next starts. */
export interface MatchedChange {
  start: number;
  ended: number;
  next: number;
}

/**
 * Where the next match's bots start, for a player who has chosen bots that match them: where the last matches left
 * them or, before the first, at the bot setting the player had chosen.
 */
export const matchedStart = (settings: { matched: number; difficulty: BotLevelId }): number =>
  matchedFrom(settings.matched) ?? levelOf(settings.difficulty);

/** A saved level, if it is one: a number on the line. Anything else is not, and the player's own setting stands. */
export const matchedFrom = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MATCHED.top ? value : null;
