// Chat: lines typed to the people in an online room of friends, to their own team or to everyone in it. There is no
// chat in Quick play, where the room is shared with strangers. Bots neither say nor read anything.
//
// The game shows the lines and the box they are typed in (src/client/chat); the match server passes each line on,
// made plain and short, and keeps anyone from flooding the room. This file is what both agree on.

/** The longest line, in characters. Anything longer is cut there. */
export const CHAT_MAX = 120;

/** How often a player may say something. */
export const CHAT = {
  /** Lines in a burst, before the next has to wait. */
  burst: 4,
  /** Seconds for one more line to come back, once the burst is spent. */
  refill: 2,
} as const;

/**
 * A line as it may be shown: anything that is not text taken out (control characters, marks that turn text round
 * or hide it), runs of spaces made one, cut at `CHAT_MAX` characters, never in the middle of one. Null if nothing
 * is left, or if what was sent is not text at all.
 */
export const cleanChat = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  const text = raw
    .slice(0, CHAT_MAX * 8)
    .normalize('NFC')
    // Control characters, and the format marks that reorder text or hide it, but not the joiner that builds emoji.
    .replace(/[\p{Cc}\p{Co}]|(?!\u200d)\p{Cf}/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  if (!text) return null;
  const chars = [...text];
  return chars.length > CHAT_MAX ? chars.slice(0, CHAT_MAX).join('').trimEnd() : text;
};

/**
 * Keeps one player's lines within `CHAT`. Times are in seconds on any clock that only goes forward. True if the
 * line may be said, and then it is counted.
 */
export class ChatLimiter {
  private tokens: number = CHAT.burst;
  private at = -Infinity;

  allow(now: number): boolean {
    if (this.at > -Infinity) this.tokens = Math.min(CHAT.burst, this.tokens + (now - this.at) / CHAT.refill);
    this.at = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}
