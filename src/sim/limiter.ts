// Keeping what one player sends within bounds: calls, emotes and lines of chat each allow a few in a burst, and
// then one more every so often. The game holds itself to it, so that a press it would not pass on does nothing,
// and the match server holds every player to it, so that nobody floods a room.

/** A few in a burst, then one more every so often. */
export interface Limits {
  /** How many in a burst, before the next has to wait. */
  readonly burst: number;
  /** Seconds for one more to come back, once the burst is spent. */
  readonly refill: number;
}

/**
 * Keeps one player's sendings of one kind within `limits`. Times are in seconds on any clock that only goes
 * forward.
 */
export class Limiter {
  private tokens: number;
  private at = -Infinity;

  constructor(private readonly limits: Limits) {
    this.tokens = limits.burst;
  }

  /** Brings what is left up to `now`. True if nothing is left to spend. */
  spent(now: number): boolean {
    if (this.at > -Infinity) this.tokens = Math.min(this.limits.burst, this.tokens + (now - this.at) / this.limits.refill);
    this.at = now;
    return this.tokens < 1;
  }

  /** Counts one as sent. */
  take(): void {
    this.tokens -= 1;
  }

  /** True if one more may go ahead at `now`, and then it is counted. */
  allow(now: number): boolean {
    if (this.spent(now)) return false;
    this.take();
    return true;
  }
}
