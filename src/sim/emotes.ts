// Emotes: a hero waving, bowing, cheering, dancing, sitting down or making a gesture of their own, chosen on the
// emote wheel (hold B). They change nothing in the rules: everyone near enough sees them, friend and foe, and they
// stop the moment the hero moves or acts.
//
// The game draws them (src/client/emotes); the match server passes a player's emotes on to everyone else in the
// match and keeps anyone from flooding it. This file is what both agree on: which emotes there are, and how often.

/** Every emote, in the order the wheel shows them clockwise from the top. `own` is each hero's gesture of their own. */
export const EMOTE_IDS = ['wave', 'cheer', 'dance', 'own', 'sit', 'bow'] as const;
export type EmoteId = (typeof EMOTE_IDS)[number];

export const isEmoteId = (x: unknown): x is EmoteId => typeof x === 'string' && (EMOTE_IDS as readonly string[]).includes(x);

/** How often a player may emote, and how long one that goes on by itself (a dance, sitting) may last. */
export const EMOTES = {
  /** Emotes in a burst, before the next has to wait. */
  burst: 2,
  /** Seconds for one more emote to come back, once the burst is spent. */
  refill: 1.5,
  /** Seconds a dance or a sit goes on, at most, if the hero never moves. */
  longest: 60,
} as const;

/**
 * Keeps one player's emotes within `EMOTES`. Times are in seconds on any clock that only goes forward. True if
 * the emote may go ahead, and then it is counted.
 */
export class EmoteLimiter {
  private tokens: number = EMOTES.burst;
  private at = -Infinity;

  allow(now: number): boolean {
    if (this.at > -Infinity) this.tokens = Math.min(EMOTES.burst, this.tokens + (now - this.at) / EMOTES.refill);
    this.at = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}
