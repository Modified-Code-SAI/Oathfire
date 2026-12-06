// How well bots play at each bot setting (BOT_LEVELS in src/sim/net/arena.ts): in a match against bots in the
// browser (src/client/match/session.ts), and in an online room, whose opener picks the setting too.

import type { BotLevelId } from '../../src/sim/net/arena';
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
