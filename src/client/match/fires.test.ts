// A whole match of Signal Fires against bots, with the player's seat standing still.

import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_RATE } from '../../sim/data';
import { type ObjectiveEvent, SIGNAL_FIRES } from '../../sim/modes';
import { initPhysics } from '../../sim/physics';
import { NO_INPUT } from '../../sim/types';
import { Session } from './session';

beforeAll(async () => {
  await initPhysics();
});

describe('a match of Signal Fires', () => {
  it('is played to the end, with the fires changing hands as the bots fight over them', () => {
    const s = new Session({ mode: 'skirmish', game: 'signalFires', map: 'harrowmill', hero: 'warrior', body: 'male' }, 3);
    expect(s.objective?.mode).toBe('signalFires');
    expect(s.objective?.fires).toHaveLength(3);
    const news: ObjectiveEvent[] = [];
    for (let i = 0; i < TICK_RATE * 60 * SIGNAL_FIRES.minutes + 10 && !s.over; i++) {
      s.step(NO_INPUT);
      news.push(...s.takeNews());
    }
    expect(s.over).toBe(true);
    expect(s.winner).not.toBeNull();
    // Every fire was lit at some time, and some were lost and lit again.
    const lit = news.filter((n) => n.type === 'fireLit');
    expect(new Set(lit.map((n) => n.type === 'fireLit' && n.index)).size).toBe(3);
    expect(news.some((n) => n.type === 'fireOut')).toBe(true);
    expect(s.score[0] === SIGNAL_FIRES.target || s.score[1] === SIGNAL_FIRES.target || s.ticksLeft <= 0).toBe(true);
  });
});
