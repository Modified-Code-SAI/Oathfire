// Team calls: how often a player may call, and what a ping's spot may be.

import { describe, expect, it } from 'vitest';
import { CALLS, CALL_IDS, CallLimiter, PING_CALLS, cleanSpot, isCallId } from '../src/sim/calls';

describe('calling to the team', () => {
  it('lets a few calls through at once, then one each time the wait comes round', () => {
    const limit = new CallLimiter();
    const ids = CALL_IDS.filter((c) => !PING_CALLS.has(c));
    const through = ids.slice(0, CALLS.burst + 2).map((call) => limit.allow(call, 10));
    expect(through).toEqual([...new Array(CALLS.burst).fill(true), false, false]);
    expect(limit.allow(ids[CALLS.burst]!, 10 + CALLS.refill * 0.5)).toBe(false);
    expect(limit.allow(ids[CALLS.burst]!, 10 + CALLS.refill * 1.01)).toBe(true);
  });

  it('says a call pressed twice in a row once, but again after a moment', () => {
    const limit = new CallLimiter();
    expect(limit.allow('thanks', 0)).toBe(true);
    expect(limit.allow('thanks', CALLS.repeat * 0.5)).toBe(false);
    expect(limit.allow('heal', CALLS.repeat * 0.5)).toBe(true);
    expect(limit.allow('thanks', CALLS.repeat * 1.1)).toBe(true);
  });

  it('knows its calls, and takes a spot only if it is one', () => {
    expect(isCallId('heal')).toBe(true);
    expect(isCallId('sing')).toBe(false);
    expect(isCallId(3)).toBe(false);
    expect(cleanSpot({ x: 1.234, y: 0, z: -5.678 })).toEqual({ x: 1.23, y: 0, z: -5.68 });
    expect(cleanSpot({ x: 1, y: 0 })).toBeNull();
    expect(cleanSpot({ x: Number.NaN, y: 0, z: 0 })).toBeNull();
    expect(cleanSpot({ x: CALLS.reach + 1, y: 0, z: 0 })).toBeNull();
    expect(cleanSpot('here')).toBeNull();
    expect(cleanSpot(null)).toBeNull();
  });
});
