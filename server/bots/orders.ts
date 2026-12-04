// A person's call to their team, passed on to the bots on it: which of them take it, and which one says so.
// What each call asks of a bot is in brain.ts (ORDERS); this is shared by the match here in the browser and
// the match server.

import type { CallId } from '../../src/sim/calls';
import type { Unit } from '../../src/sim/types';
import type { V3 } from '../../src/sim/vec';
import type { Bot } from './brain';

/** How many of the bots nearest a spot pinged with "Over here" go there. */
export const HERE_BOTS = 2;
/** Seconds before a bot that takes a call says it is on its way, as a person would after a moment. */
export const REPLY_DELAY = 0.9;
/** Calls a bot that takes them answers aloud. */
const ANSWERED: ReadonlySet<CallId> = new Set<CallId>(['group', 'push', 'hold', 'back', 'here', 'heal']);

/** A bot that might hear a call: its brain and the hero it plays. */
export interface Hearer {
  bot: Bot;
  unit: Unit;
}

/**
 * Passes `call`, made by `from`, to the bots on `from`'s team among `bots`. For "Over here", only the few
 * nearest the spot. Returns the place in `bots` of the bot that should say it is on its way, or -1: the one
 * nearest the caller (or the spot) of those that took it.
 */
export const callBots = (bots: readonly Hearer[], from: Unit, call: CallId, at: V3 | null, foe: Unit | null): number => {
  const mates = bots.map((b, i) => ({ ...b, i })).filter((b) => b.unit !== from && b.unit.team === from.team && b.unit.alive);
  const spot = at ?? from.pos;
  const far = (u: Unit): number => Math.hypot(u.pos.x - spot.x, u.pos.z - spot.z);
  mates.sort((a, b) => far(a.unit) - far(b.unit));
  const hearing = call === 'here' ? mates.slice(0, HERE_BOTS) : mates;
  let answer = -1;
  for (const b of hearing) {
    if (b.bot.hear(call, from, at, foe) && answer < 0 && ANSWERED.has(call)) answer = b.i;
  }
  return answer;
};
