import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_RATE } from '../../sim/data';
import { MATCH_MAPS } from '../../sim/maps';
import type { ObjectiveEvent } from '../../sim/modes';
import { initPhysics } from '../../sim/physics';
import { NO_INPUT } from '../../sim/types';
import type { Game } from '../settings';
import { MATCH_YARD } from '../../sim/net/arena';
import { FIRST_MAP, Session } from './session';

beforeAll(async () => {
  await initPhysics();
});

const MAPS = Object.keys(MATCH_MAPS);

/** Plays a match with the player's seat standing still, so that what happens is the bots' own doing. */
const play = (game: Game, map: string, seconds: number, seed = 3) => {
  const s = new Session({ mode: 'skirmish', game, map, hero: 'warrior', body: 'male' }, seed);
  const news: ObjectiveEvent[] = [];
  let walkedOff = 0, farthest = 0, defeats = 0;
  for (let i = 0; i < TICK_RATE * seconds && !s.over; i++) {
    for (const ev of s.step(NO_INPUT)) {
      if (ev.type !== 'death' || !s.seatOf(ev.unit)) continue;
      defeats++;
      // A fall that nobody is credited with is a hero who walked off the edge by themselves.
      if (ev.killer === null) walkedOff++;
    }
    news.push(...s.takeNews());
    farthest = Math.max(farthest, s.objective?.cart?.along ?? 0);
  }
  return { s, news, walkedOff, farthest, defeats };
};

describe('a match with an objective', () => {
  it('is played on the map that was chosen, by the rules that were chosen', () => {
    for (const map of MAPS) {
      const ember = new Session({ mode: 'skirmish', game: 'emberRun', map, hero: 'cleric', body: 'female' }, 5);
      expect(ember.map.id).toBe(map);
      expect(ember.game).toBe('emberRun');
      expect(ember.objective?.mode).toBe('emberRun');
      expect(ember.seats).toHaveLength(10);
    }
    const hold = new Session({ mode: 'skirmish', game: 'stronghold', map: 'harrowmill', hero: 'rogue', body: 'male' }, 5);
    expect(hold.objective?.mode).toBe('stronghold');
    // With no map named, the first one is played.
    expect(new Session({ mode: 'skirmish', game: 'emberRun', hero: 'rogue', body: 'male' }, 5).map.id).toBe(FIRST_MAP);
  });

  it('leaves a skirmish as it was: the yard, and a score of defeats', () => {
    for (const s of [
      new Session({ mode: 'skirmish', hero: 'rogue', body: 'male' }, 5),
      new Session({ mode: 'skirmish', game: 'skirmish', map: 'bellgarth', hero: 'rogue', body: 'male' }, 5),
    ]) {
      expect(s.map).toBe(MATCH_YARD);
      expect(s.objective).toBeNull();
      expect(s.takeNews()).toEqual([]);
    }
  });

  it('starts each team in its own court, out of sight of the other', () => {
    for (const map of MAPS) {
      const s = new Session({ mode: 'skirmish', game: 'emberRun', map, hero: 'druid', body: 'female' }, 9);
      const eye = (p: { x: number; y: number; z: number }) => ({ x: p.x, y: p.y + 1.6, z: p.z });
      const teams = [0, 1].map((team) => s.seats.filter((x) => x.team === team));
      expect(teams[0]).toHaveLength(5);
      expect(teams[1]).toHaveLength(5);
      for (const a of teams[0]!) {
        for (const b of teams[1]!) expect(s.sim.collision.lineOfSight(eye(a.unit.pos), eye(b.unit.pos))).toBe(false);
      }
    }
  });

  for (const map of MAPS) {
    it(`Ember Run on ${map}: the bots light the shrine and march the cart`, () => {
      // Five minutes: two even teams can fight over the cold shrine for minutes before either lights it.
      const { s, news, walkedOff, farthest } = play('emberRun', map, 300);
      expect(news.some((n) => n.type === 'ringTaken')).toBe(true);
      expect(news.some((n) => n.type === 'cartOut')).toBe(true);
      // Somebody pushed it a fair way, whoever won the round. Now and then the defenders win every fight at the
      // cart and it hardly moves (in 6 of 144 matches with bots that see only ahead, 2 with bots that saw all
      // round, the cart going 39 m on average with both): such a match gets a second, so this stays about the bots.
      expect(Math.max(farthest, farthest > 8 ? 0 : play('emberRun', map, 150, 4).farthest)).toBeGreaterThan(8);
      expect(s.score[0] + s.score[1]).toBeGreaterThan(0);
      expect(s.score).toEqual(s.objective!.score);
      expect(walkedOff).toBe(0);
    }, 60_000);

    it(`Stronghold on ${map}: the bots hold the ring, and follow it when it moves`, () => {
      const { s, news, walkedOff, defeats } = play('stronghold', map, 150);
      expect(news.some((n) => n.type === 'ringMoved')).toBe(true);
      // More was scored than the defeats alone are worth, so the ring was held.
      expect(s.score[0] + s.score[1]).toBeGreaterThan(defeats + 30);
      expect(walkedOff).toBe(0);
    }, 60_000);
  }

  it('is over when a team reaches the target, and says who won', () => {
    const s = new Session({ mode: 'skirmish', game: 'stronghold', map: 'harrowmill', hero: 'shaman', body: 'female' }, 3);
    const news: ObjectiveEvent[] = [];
    const limit = 10 * 60 * TICK_RATE;
    for (let i = 0; i < limit && !s.over; i++) {
      s.step(NO_INPUT);
      news.push(...s.takeNews());
    }
    expect(s.over).toBe(true);
    expect(s.winner).toBe(s.objective!.winner);
    expect(news.at(-1)).toEqual({ type: 'matchOver', winner: s.winner });
    expect(s.step(NO_INPUT)).toEqual([]);
    expect(s.ticksPlayed).toBeLessThan(limit);
  }, 120_000);
});
