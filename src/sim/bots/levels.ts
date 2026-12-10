// How well bots play at each bot setting (BOT_LEVELS in src/sim/net/arena.ts): in a match against bots in the
// browser (src/client/match/session.ts), and in an online room, whose opener picks the setting too.

import { DUEL_TUNING, type HeroId } from '../data';
import { BOT_LEVELS, type BotLevelId } from '../net/arena';
import type { BotEase } from './brain';

/** How well one team's bots play: see BOT_SKILLS. */
export interface BotLevel {
  skill: number;
  ease?: BotEase;
}

/**
 * How well the bots play at each setting, for the player's own team and for the other: a skill from 0
 * (slow and wild) to 1 (quick and steady), and below Tough the other team also holds back (see BotEase),
 * since even a skill of 0 hits about three quarters as hard as Tough. The player's own team plays the
 * same up to Tough, and less sharply above it: sharper team mates on the easy settings only took the
 * player's defeats, and the matches were no longer. Against a stand-in for the player, strafing 10 to
 * 22 m off, a lone bot of the other team does about this much damage a second, over the eight heroes:
 * Super easy 120, Easy 180, Normal 280, Tough 385, Hard 475, Extreme 550. Tough and Hard are what
 * Normal and Hard were until 2026-12-04.
 *
 * Online, the bots on a side with people on it play as `friends`, and on a side with nobody on it as `foes`.
 */
export const BOT_SKILLS = {
  superEasy: { friends: { skill: 0.45 }, foes: { skill: 0, ease: { aim: 2.5, react: 0.5, trigger: 0.45, abilities: 6 } } },
  easy: { friends: { skill: 0.45 }, foes: { skill: 0.05, ease: { aim: 1.7, react: 0.25, trigger: 0.65, abilities: 3 } } },
  normal: { friends: { skill: 0.45 }, foes: { skill: 0.15, ease: { aim: 1.3, react: 0.1, trigger: 0.85, abilities: 1.5 } } },
  tough: { friends: { skill: 0.45 }, foes: { skill: 0.35 } },
  hard: { friends: { skill: 0.4 }, foes: { skill: 0.75 } },
  extreme: { friends: { skill: 0.35 }, foes: { skill: 1 } },
} as const satisfies Record<BotLevelId, { friends: BotLevel; foes: BotLevel }>;

/** No holding back. */
const NO_EASE: Required<BotEase> = { aim: 1, react: 0, trigger: 1, abilities: 0 };
/** The top of the line of settings: Extreme. Super easy is 0. */
const TOP = BOT_LEVELS.length - 1;
/** How far below Super easy the line goes, in settings, for a duel's bots that hold back more than it (`foesAt`). */
const BOTTOM = -1;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const easeOf = (level: BotLevel): Required<BotEase> => ({ ...NO_EASE, ...level.ease });

/**
 * How the other team's bots play at a level on the line of settings, from 0 (Super easy) to 5 (Extreme): on a
 * setting just as BOT_SKILLS has it, between two part of the way from one to the next, the holding back too. Below
 * Super easy, down to -1, they hold back further, by as much again as Super easy holds back beyond Easy.
 */
export const foesAt = (level: number): BotLevel => {
  const at = Number.isFinite(level) ? Math.min(TOP, Math.max(BOTTOM, level)) : 0;
  const lo = Math.max(0, Math.min(TOP - 1, Math.floor(at)));
  const t = at - lo;
  const a = BOT_SKILLS[BOT_LEVELS[lo]!].foes as BotLevel;
  const b = BOT_SKILLS[BOT_LEVELS[lo + 1]!].foes as BotLevel;
  const ea = easeOf(a);
  const eb = easeOf(b);
  const ease: Required<BotEase> = {
    aim: lerp(ea.aim, eb.aim, t),
    react: Math.max(0, lerp(ea.react, eb.react, t)),
    trigger: Math.min(1, lerp(ea.trigger, eb.trigger, t)),
    abilities: Math.max(0, lerp(ea.abilities, eb.abilities, t)),
  };
  const holds = ease.aim !== 1 || ease.react !== 0 || ease.trigger !== 1 || ease.abilities !== 0;
  return { skill: Math.max(0, lerp(a.skill, b.skill, t)), ...(holds ? { ease } : {}) };
};

/** How far DUEL_TUNING.bots moves a hero's bot at a level on the line, in settings: between two settings, part of the way. */
export const duelShift = (hero: HeroId, level: number): number => {
  const shifts = DUEL_TUNING.bots[hero];
  if (!shifts) return 0;
  const at = Number.isFinite(level) ? Math.min(TOP, Math.max(0, level)) : 0;
  const lo = Math.min(TOP - 1, Math.floor(at));
  return lerp(shifts[BOT_LEVELS[lo]!] ?? 0, shifts[BOT_LEVELS[lo + 1]!] ?? 0, at - lo);
};

/**
 * How the other team's bot of `hero` plays in a duel or the Gauntlet at a level on the line of settings (0 Super
 * easy to 5 Extreme; a setting is its place in BOT_LEVELS): as `foesAt` that level, moved by DUEL_TUNING.bots, so that
 * at any setting each hero's bot is about as hard to beat as any other's.
 */
export const duelFoeAt = (hero: HeroId, level: number): BotLevel => foesAt(level + duelShift(hero, level));
