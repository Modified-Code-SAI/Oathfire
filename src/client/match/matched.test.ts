import { beforeAll, describe, expect, it } from 'vitest';
import type { BotWorld } from '../../../server/bots/brain';
import { BOT_SKILLS } from '../../../server/bots/levels';
import { TICK_RATE } from '../../sim/data';
import { BOT_LEVELS } from '../../sim/net/arena';
import { initPhysics } from '../../sim/physics';
import type { Sim } from '../../sim/sim';
import { NO_INPUT, type Unit } from '../../sim/types';
import { MATCHED, Matcher, levelOf, levelsAt, matchedAfter, matchedFrom, matchedStart, nearestSetting } from './matched';
import { Session } from './session';
import { levelWords, matchedLine, matchedNews } from '../matched/view';

beforeAll(async () => {
  await initPhysics();
});

const tick = (seconds: number): number => Math.round(seconds * TICK_RATE);

describe('the bots on the line from Super easy to Extreme', () => {
  it('play just as each setting has them, on a setting', () => {
    BOT_LEVELS.forEach((id, i) => {
      expect(levelOf(id)).toBe(i);
      expect(nearestSetting(i)).toBe(id);
      expect(levelsAt(i)).toEqual(BOT_SKILLS[id]);
    });
  });

  it('play part of the way from one setting to the next, in between, holding back less as they sharpen', () => {
    const lo = levelsAt(2.25);
    const hi = levelsAt(2.75);
    const normal = BOT_SKILLS.normal.foes;
    const tough = BOT_SKILLS.tough.foes;
    for (const at of [lo, hi]) {
      expect(at.foes.skill).toBeGreaterThan(normal.skill);
      expect(at.foes.skill).toBeLessThan(tough.skill);
    }
    expect(hi.foes.skill).toBeGreaterThan(lo.foes.skill);
    expect(lo.foes.ease!.aim!).toBeGreaterThan(hi.foes.ease!.aim!);
    expect(hi.foes.ease!.aim!).toBeGreaterThan(1);
    expect(lo.foes.ease!.abilities!).toBeGreaterThan(hi.foes.ease!.abilities!);
    // From Tough up they hold nothing back, as the settings there do not.
    expect(levelsAt(3.5).foes.ease).toBeUndefined();
    expect(levelsAt(4.5).friends.skill).toBeCloseTo((BOT_SKILLS.hard.friends.skill + BOT_SKILLS.extreme.friends.skill) / 2);
  });

  it('stay on the line, whatever level is asked for', () => {
    expect(levelsAt(-3)).toEqual(BOT_SKILLS.superEasy);
    expect(levelsAt(99)).toEqual(BOT_SKILLS.extreme);
    expect(levelsAt(Number.NaN)).toEqual(BOT_SKILLS.normal);
  });

  it('are told by the nearest setting, and how far off it they are', () => {
    expect(levelWords(3)).toBe('Tough');
    expect(levelWords(3.25)).toBe('Tough, a touch sharper');
    expect(levelWords(2.75)).toBe('Tough, a touch easier');
    expect(levelWords(0)).toBe('Super easy');
    expect(levelWords(5)).toBe('Extreme');
  });
});

describe('bots that match the player in a match', () => {
  it('leave the bots be through a slow start', () => {
    const m = new Matcher(2);
    for (let t = 0; t < tick(MATCHED.settle); t++) {
      m.fell(t, false, false, true);
      expect(m.step(t, 1)).toBe(false);
    }
    expect(m.level).toBe(2);
  });

  it('sharpen the bots a step at a time while the player runs away with it, as far as the reach', () => {
    const m = new Matcher(2);
    for (let t = 0; t <= tick(600); t++) {
      if (t % tick(5) === 0) m.fell(t, false, false, t % tick(10) === 0);
      m.step(t, 0.5);
    }
    expect(m.level).toBe(2 + MATCHED.reach);
    expect(m.moves[0]!.level).toBe(2 + MATCHED.step);
    expect(m.moves[0]!.tick).toBe(tick(MATCHED.settle));
    // Each change is given time to tell before the next.
    for (let i = 1; i < m.moves.length; i++) expect(m.moves[i]!.tick - m.moves[i - 1]!.tick).toBeGreaterThanOrEqual(tick(MATCHED.after));
  });

  it('ease the bots off a player being run over, but never below Super easy', () => {
    const m = new Matcher(0.5);
    for (let t = 0; t <= tick(600); t++) {
      if (t % tick(5) === 0) m.fell(t, true, t % tick(10) === 0, false);
      m.step(t, -0.4);
    }
    expect(m.level).toBe(0);
  });

  it('leave a close match as it is', () => {
    const m = new Matcher(3);
    for (let t = 0; t <= tick(600); t++) {
      if (t % tick(4) === 0) m.fell(t, (t / tick(4)) % 2 === 0, false, false);
      m.step(t, 0.05);
    }
    expect(m.level).toBe(3);
  });

  it('look only at the last minute and a half of fights', () => {
    const m = new Matcher(2);
    // A run of fights won early on, then even ones: only the first looks see the run.
    for (let t = 0; t <= tick(300); t++) {
      if (t % tick(3) === 0) m.fell(t, t > tick(40) && (t / tick(3)) % 2 === 0, false, false);
      m.step(t, 0);
    }
    const last = m.moves.at(-1)!;
    expect(last.tick).toBeLessThan(tick(40 + MATCHED.window + MATCHED.every));
  });
});

describe('the next match against bots that match the player', () => {
  it('starts where this one ended, a little sharper after a win and easier after a loss', () => {
    expect(matchedAfter(3, 'won', 0)).toBe(3 + MATCHED.carry);
    expect(matchedAfter(3, 'lost', 0)).toBe(3 - MATCHED.carry);
    expect(matchedAfter(3, 'draw', 0.5)).toBe(3);
    expect(matchedAfter(3.25, 'left', 1)).toBe(3.25);
    // A one-sided result moves them twice as far.
    expect(matchedAfter(3, 'won', 1)).toBe(3 + 2 * MATCHED.carry);
    expect(matchedAfter(3, 'lost', 5)).toBe(3 - 2 * MATCHED.carry);
    expect(matchedAfter(4.9, 'won', 1)).toBe(MATCHED.top);
    expect(matchedAfter(0.1, 'lost', 1)).toBe(0);
  });

  it('starts at the setting the player had, before the first', () => {
    expect(matchedStart({ matched: -1, difficulty: 'hard' })).toBe(4);
    expect(matchedStart({ matched: 1.75, difficulty: 'hard' })).toBe(1.75);
    expect(matchedFrom(6)).toBeNull();
    expect(matchedFrom('2')).toBeNull();
    expect(matchedFrom(0)).toBe(0);
  });

  it('is told on the Play page and the summary', () => {
    expect(matchedLine(2, true)).toContain('start at the setting you had: Normal');
    expect(matchedLine(3.25, false)).toContain('where your last matches left them: Tough, a touch sharper');
    const won = matchedNews({ start: 3, ended: 3.5, next: 4 });
    expect(won).toContain('sharpened during the match, from Tough to Hard, a touch easier');
    expect(won).toContain('starts them a little sharper, at Hard');
    const lost = matchedNews({ start: 2, ended: 2, next: 1.75 });
    expect(lost).toContain('played at Normal all match');
    expect(lost).toContain('a little easier, at Normal, a touch easier');
  });
});

describe('a match against bots that match the player', () => {
  const worldOf = (s: Session, team: number): BotWorld => (s.seats.find((x) => x.team === team && x.bot)!.bot as unknown as { world: BotWorld }).world;

  it('starts the bots where it is asked, between the settings', () => {
    const s = new Session({ mode: 'skirmish', game: 'skirmish', hero: 'warrior', body: 'male', matched: 2.5 }, 5);
    expect(s.matcher?.level).toBe(2.5);
    expect(worldOf(s, 1).skill).toBeCloseTo(levelsAt(2.5).foes.skill);
    expect(worldOf(s, 1).ease?.aim).toBeCloseTo(levelsAt(2.5).foes.ease!.aim!);
    expect(worldOf(s, 0).skill).toBeCloseTo(levelsAt(2.5).friends.skill);
    expect(new Session({ mode: 'skirmish', game: 'skirmish', hero: 'warrior', body: 'male', difficulty: 'hard' }, 5).matcher).toBeNull();
  });

  it('sharpens every bot of the other side while the player runs away with it', () => {
    const s = new Session({ mode: 'skirmish', game: 'skirmish', hero: 'warrior', body: 'male', matched: 2 }, 9);
    const defeat = (s.sim as unknown as { defeat(u: Unit, by: Unit | null): void }).defeat.bind(s.sim as Sim);
    const foes = s.seats.filter((x) => x.team === 1);
    let n = 0;
    for (let t = 0; t < tick(MATCHED.settle + 1) && !s.over; t++) {
      // A foe falls to the player every three seconds.
      if (t % tick(3) === 0) {
        const foe = foes[n++ % foes.length]!;
        if (foe.unit.alive) defeat(foe.unit, s.me.unit);
      }
      s.step(NO_INPUT);
    }
    expect(s.matcher!.level).toBe(2 + MATCHED.step);
    for (const foe of foes) expect((foe.bot as unknown as { world: BotWorld }).world.skill).toBeCloseTo(levelsAt(2 + MATCHED.step).foes.skill);
    expect(worldOf(s, 0).skill).toBeCloseTo(levelsAt(2 + MATCHED.step).friends.skill);
  });
});
