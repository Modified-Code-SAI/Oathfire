import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_RATE } from '../../sim/data';
import { initPhysics } from '../../sim/physics';
import { NO_INPUT } from '../../sim/types';
import { MATCH_YARD } from './arena';
import { SKIRMISH, Session } from './session';

beforeAll(async () => {
  await initPhysics();
});

describe('a match against bots', () => {
  it('seats the player and nine bots, two teams of five, with no hero twice on a team', () => {
    const s = new Session({ mode: 'skirmish', hero: 'druid', body: 'female' }, 7);
    expect(s.seats).toHaveLength(10);
    expect(s.me.hero).toBe('druid');
    expect(s.me.body).toBe('female');
    expect(s.me.bot).toBeNull();
    expect(s.seats.filter((x) => x.bot).length).toBe(9);
    for (const team of [0, 1]) {
      const heroes = s.seats.filter((x) => x.team === team).map((x) => x.hero);
      expect(heroes).toHaveLength(5);
      expect(new Set(heroes).size).toBe(5);
    }
    expect(new Set(s.seats.map((x) => x.name)).size).toBe(10);
  });

  it('seats the player with the build they chose, and gives each bot a build of its own', () => {
    const s = new Session({ mode: 'skirmish', hero: 'warrior', body: 'male', build: { primary: 1, ult: 1 } }, 7);
    expect(s.me.unit.hero!.build).toEqual({ primary: 1, alt: 0, q: 0, f: 0, ult: 1 });
    // The same seed seats the same heroes whatever the player carries, and rolls the same builds for the bots.
    const plain = new Session({ mode: 'skirmish', hero: 'warrior', body: 'male' }, 7);
    expect(plain.me.unit.hero!.build).toEqual({ primary: 0, alt: 0, q: 0, f: 0, ult: 0 });
    expect(plain.seats.map((x) => `${x.hero} ${x.body}`)).toEqual(s.seats.map((x) => `${x.hero} ${x.body}`));
    expect(plain.seats.slice(1).map((x) => x.unit.hero!.build)).toEqual(s.seats.slice(1).map((x) => x.unit.hero!.build));
    // Across a few matches, some bot somewhere carries something other than the standard forms.
    let other = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const match = new Session({ mode: 'skirmish', hero: 'cleric', body: 'female' }, seed);
      for (const seat of match.seats) if (seat.bot && Object.values(seat.unit.hero!.build).some((n) => n > 0)) other++;
    }
    expect(other).toBeGreaterThan(0);
    // In the practice yard the player's build is carried too.
    const yard = new Session({ mode: 'practice', hero: 'pyromancer', body: 'female', build: { q: 1 } }, 1);
    expect(yard.me.unit.hero!.build.q).toBe(1);
  });

  it('hides each end of the yard from the other', () => {
    const s = new Session({ mode: 'skirmish', hero: 'rogue', body: 'male' }, 5);
    const eye = (p: { x: number; y: number; z: number }) => ({ x: p.x, y: p.y + 1.6, z: p.z });
    const ends = [0, 1].map((team) => MATCH_YARD.spawns.filter((x) => x.team === team));
    expect(ends[0]).toHaveLength(5);
    expect(ends[1]).toHaveLength(5);
    for (const a of ends[0]!) {
      for (const b of ends[1]!) expect(s.sim.collision.lineOfSight(eye(a.pos), eye(b.pos))).toBe(false);
    }
  });

  it('gives the north end the cover the south end has, turned about the middle of the yard', () => {
    const cover = MATCH_YARD.pieces.filter((p) => p.style === 'crate' || p.style === 'barrel' || p.style === 'haybale');
    const north = cover.filter((p) => p.pos.z < -4);
    expect(north.length).toBeGreaterThanOrEqual(7);
    for (const p of north) {
      const twin = cover.find((o) => o.style === p.style && Math.abs(o.pos.x + p.pos.x) < 1e-6 && Math.abs(o.pos.z - (-8 - p.pos.z)) < 1e-6 && o.pos.y === p.pos.y);
      expect(twin, `the ${p.style} at ${p.pos.x}, ${p.pos.z}`).toBeDefined();
      // Out of the way of the north team's start.
      for (const spawn of MATCH_YARD.spawns) expect(Math.hypot(p.pos.x - spawn.pos.x, p.pos.z - spawn.pos.z), `the ${p.style} at ${p.pos.x}, ${p.pos.z}`).toBeGreaterThan(5);
    }
  });

  it('is fought by the bots and keeps the score', () => {
    const s = new Session({ mode: 'skirmish', hero: 'warrior', body: 'male' }, 11);
    let damage = 0;
    for (let i = 0; i < TICK_RATE * 90 && !s.over; i++) {
      for (const ev of s.step(NO_INPUT)) if (ev.type === 'damage') damage += ev.amount;
    }
    expect(damage).toBeGreaterThan(5000);
    const falls = s.seats.reduce((n, x) => n + x.falls, 0);
    expect(s.score[0] + s.score[1]).toBe(falls);
    expect(falls).toBeGreaterThan(0);
  });

  it('ends with a winner when a team reaches the target', () => {
    const s = new Session({ mode: 'skirmish', hero: 'cleric', body: 'female' }, 3);
    let ticks = 0;
    while (!s.over && ticks < SKIRMISH.minutes * 60 * TICK_RATE + 10) {
      s.step(NO_INPUT);
      ticks++;
    }
    expect(s.over).toBe(true);
    expect(s.step(NO_INPUT)).toEqual([]);
    console.log(`match over after ${(ticks / TICK_RATE).toFixed(0)} s, score ${s.score.join(' to ')}, winner ${s.winner}`);
  });

  it('gives the other team a better match the harder the setting', () => {
    // The player's seat stands still, so each match is the bots' own. Two minutes of each, on the same four seeds:
    // with the bots rolling their own builds, two matches were too few to tell the settings apart every time.
    const share = (difficulty: 'easy' | 'hard'): number => {
      let ours = 0, theirs = 0;
      for (const seed of [3, 7, 11, 13]) {
        const s = new Session({ mode: 'skirmish', hero: 'warrior', body: 'male', difficulty }, seed);
        for (let i = 0; i < TICK_RATE * 120 && !s.over; i++) s.step(NO_INPUT);
        ours += s.score[0];
        theirs += s.score[1];
      }
      return theirs / (ours + theirs);
    };
    const easy = share('easy'), hard = share('hard');
    expect(hard).toBeGreaterThan(easy + 0.1);
  }, 90_000);

  it('keeps practice as it was: one hero, the yard and its dummies', () => {
    const s = new Session({ mode: 'practice', hero: 'pyromancer', body: 'female' });
    expect(s.seats).toHaveLength(1);
    expect(s.sim.units.some((u) => u.dummy)).toBe(true);
    s.step(NO_INPUT);
    expect(s.over).toBe(false);
  });
});
