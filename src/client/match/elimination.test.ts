import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_RATE } from '../../sim/data';
import { ELIMINATION, type ObjectiveEvent } from '../../sim/modes';
import { initPhysics } from '../../sim/physics';
import { NO_INPUT } from '../../sim/types';
import { MATCH_YARD } from './arena';
import { Session } from './session';

beforeAll(async () => {
  await initPhysics();
});

describe('an Elimination match against bots', () => {
  it('is five against five in the Proving Yard, in rounds', () => {
    const s = new Session({ mode: 'skirmish', game: 'elimination', hero: 'rogue', body: 'female' }, 4);
    expect(s.map).toBe(MATCH_YARD);
    expect(s.game).toBe('elimination');
    expect(s.seats).toHaveLength(10);
    expect(s.objective?.mode).toBe('elimination');
    expect(s.objective?.target).toBe(ELIMINATION.target);
    // Nobody runs out of the gate at double speed: the yard is small.
    expect(s.me.unit.effects.some((e) => e.ability === 'homeRun')).toBe(false);
  });

  it('is played to its end by the bots, nobody coming back in the middle of a round', () => {
    const s = new Session({ mode: 'skirmish', game: 'elimination', hero: 'warrior', body: 'male' }, 7);
    const news: ObjectiveEvent[] = [];
    let backMidRound = 0, defeats = 0, rounds = 0;
    for (let i = 0; i < TICK_RATE * 60 * 12 && !s.over; i++) {
      const fighting = s.objective!.phase === 'fight';
      for (const ev of s.step(NO_INPUT)) {
        if (ev.type === 'death' && s.seatOf(ev.unit)) defeats++;
        // Heroes come back only as a round begins, when everyone goes home at once.
        if (ev.type === 'respawn' && fighting && s.objective!.phase === 'fight' && s.objective!.clock < ELIMINATION.roundSeconds * TICK_RATE) backMidRound++;
      }
      const told = s.takeNews();
      for (const n of told) if (n.type === 'roundStart') rounds++;
      news.push(...told);
      // While a round is fought, the fallen are down with no time to tell.
      if (s.objective!.phase === 'fight') for (const seat of s.seats) if (!seat.unit.alive) expect(seat.unit.respawnTick).toBe(-1);
    }
    expect(s.over).toBe(true);
    expect(backMidRound).toBe(0);
    expect(defeats).toBeGreaterThanOrEqual(ELIMINATION.target * 5);
    const won = news.filter((n) => n.type === 'roundWon');
    const [a, b] = s.score;
    expect(Math.max(a, b)).toBe(ELIMINATION.target);
    expect(won).toHaveLength(a + b);
    expect(s.winner).toBe(a > b ? 0 : 1);
    expect(rounds).toBeGreaterThanOrEqual(ELIMINATION.target);
    expect(news.at(-1)).toEqual({ type: 'matchOver', winner: s.winner });
  });
});
