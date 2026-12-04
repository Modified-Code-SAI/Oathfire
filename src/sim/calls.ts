// Team calls: the few things a player can tell their team without typing, from the call wheel (hold C) or by
// pinging a spot or a foe (middle mouse). A call is heard and seen by the caller's own team only.
//
// The game shows and says them (src/client/calls); the match server passes a player's calls on to their team
// and keeps anyone from flooding it. This file is what both agree on: which calls there are, and how often.

/** Everything that can be called. */
export const CALL_IDS = ['heal', 'group', 'push', 'hold', 'ult', 'back', 'omw', 'thanks', 'hello', 'enemy', 'here'] as const;
export type CallId = (typeof CALL_IDS)[number];

/** Calls made by pointing at something: they carry the spot pointed at, and for `enemy`, who. */
export const PING_CALLS: ReadonlySet<CallId> = new Set<CallId>(['enemy', 'here']);

export const isCallId = (x: unknown): x is CallId => typeof x === 'string' && (CALL_IDS as readonly string[]).includes(x);

/** How often a player may call. */
export const CALLS = {
  /** Calls in a burst, before the next has to wait. */
  burst: 3,
  /** Seconds for one more call to come back, once the burst is spent. */
  refill: 1.6,
  /** Seconds before the same call again counts: pressing it twice says it once. */
  repeat: 1.5,
  /** The farthest a ping may be from the middle of the map, in metres, as a check on anything sent. */
  reach: 400,
} as const;

/**
 * Keeps one player's calls within `CALLS`. Times are in seconds on any clock that only goes forward. True if
 * the call may go ahead, and then it is counted.
 */
export class CallLimiter {
  private tokens: number = CALLS.burst;
  private at = -Infinity;
  private readonly last = new Map<CallId, number>();

  allow(call: CallId, now: number): boolean {
    if (this.at > -Infinity) this.tokens = Math.min(CALLS.burst, this.tokens + (now - this.at) / CALLS.refill);
    this.at = now;
    if (this.tokens < 1) return false;
    const before = this.last.get(call);
    if (before !== undefined && now - before < CALLS.repeat) return false;
    this.tokens -= 1;
    this.last.set(call, now);
    return true;
  }
}

/** A spot as sent over the wire, made sound: three finite numbers within reach of the map, or null. */
export const cleanSpot = (raw: unknown): { x: number; y: number; z: number } | null => {
  if (typeof raw !== 'object' || raw === null) return null;
  const { x, y, z } = raw as Record<string, unknown>;
  if (typeof x !== 'number' || typeof y !== 'number' || typeof z !== 'number') return null;
  if (![x, y, z].every((n) => Number.isFinite(n) && Math.abs(n) <= CALLS.reach)) return null;
  return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, z: Math.round(z * 100) / 100 };
};
