// A few in a burst, then one more every so often (src/sim/limiter.ts): what keeps calls, emotes and chat in bounds.

import { describe, expect, it } from 'vitest';
import { CHAT, ChatLimiter } from '../src/sim/chat';
import { EMOTES, EmoteLimiter } from '../src/sim/emotes';
import { Limiter } from '../src/sim/limiter';

describe('a limit on what one player sends', () => {
  it('lets a burst through at once, then nothing until the wait has come round', () => {
    const limit = new Limiter({ burst: 3, refill: 2 });
    expect([1, 2, 3, 4, 5].map(() => limit.allow(10))).toEqual([true, true, true, false, false]);
    expect(limit.allow(11)).toBe(false);
    expect(limit.allow(12.1)).toBe(true);
    expect(limit.allow(12.2)).toBe(false);
  });

  it('never saves up more than a burst, however long nothing is sent', () => {
    const limit = new Limiter({ burst: 2, refill: 1 });
    expect(limit.allow(0)).toBe(true);
    expect([1, 2, 3].map(() => limit.allow(1000))).toEqual([true, true, false]);
  });

  it('can be asked whether anything is left without spending it', () => {
    const limit = new Limiter({ burst: 1, refill: 4 });
    expect(limit.spent(0)).toBe(false);
    expect(limit.spent(0)).toBe(false);
    limit.take();
    expect(limit.spent(0)).toBe(true);
    expect(limit.spent(4)).toBe(false);
  });

  it('holds chat and emotes to their own numbers', () => {
    const chat = new ChatLimiter();
    const lines = Array.from({ length: CHAT.burst + 1 }, () => chat.allow(5));
    expect(lines).toEqual([...new Array(CHAT.burst).fill(true), false]);
    expect(chat.allow(5 + CHAT.refill * 1.01)).toBe(true);
    const emotes = new EmoteLimiter();
    const waves = Array.from({ length: EMOTES.burst + 1 }, () => emotes.allow(5));
    expect(waves).toEqual([...new Array(EMOTES.burst).fill(true), false]);
    expect(emotes.allow(5 + EMOTES.refill * 0.5)).toBe(false);
    expect(emotes.allow(5 + EMOTES.refill * 1.6)).toBe(true);
  });
});
