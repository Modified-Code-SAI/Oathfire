// Mastery levels, frames and titles (src/sim/mastery.ts).

import { describe, expect, it } from 'vitest';
import { HERO_IDS } from '../src/sim/data';
import { MASTERY, TITLES, TITLE_LEVELS, TIERS, levelCost, masteryOf, pointsFor, tierOf, titleEarned, titleName, titlesAt } from '../src/sim/mastery';

describe('mastery levels', () => {
  it('start at level 1 and cost a little more each, up to a most', () => {
    expect(masteryOf(0)).toEqual({ level: 1, into: 0, need: 100 });
    expect(masteryOf(99).level).toBe(1);
    expect(masteryOf(100)).toEqual({ level: 2, into: 0, need: 110 });
    expect(masteryOf(210)).toEqual({ level: 3, into: 0, need: 120 });
    expect(levelCost(21)).toBe(MASTERY.most);
    expect(levelCost(60)).toBe(MASTERY.most);
    // Nonsense reads as nothing.
    expect(masteryOf(-5).level).toBe(1);
    expect(masteryOf(Number.NaN).level).toBe(1);
    for (const level of [1, 2, 3, 8, 15, 25, 40]) {
      expect(masteryOf(pointsFor(level)).level).toBe(level);
      expect(masteryOf(pointsFor(level) - 1).level).toBe(level - 1 || 1);
    }
  });

  it('are the same as counting them up one at a time', () => {
    const counted = (points: number): { level: number; into: number; need: number } => {
      let level = 1, left = points;
      while (left >= levelCost(level)) {
        left -= levelCost(level);
        level++;
      }
      return { level, into: left, need: levelCost(level) };
    };
    // Every count through the levels that cost more each time and well past them, then some far beyond.
    for (let points = 0; points <= 30000; points++) expect(masteryOf(points)).toEqual(counted(points));
    for (const points of [123456, 1e6 + 1, 2999999, 3e6, 12345678]) expect(masteryOf(points)).toEqual(counted(points));
  });

  it('answer at once for a count of points beyond all sense', () => {
    // A save can claim anything. Counted a level at a time these took for ever, or as good as.
    const started = Date.now();
    for (const points of [1e12, 1e15, 2 ** 53, 1e18, 1e300, Number.MAX_VALUE]) {
      const at = masteryOf(points);
      expect(Number.isFinite(at.level)).toBe(true);
      expect(at.level).toBeGreaterThan(1e9);
      expect(at.into).toBeGreaterThanOrEqual(0);
      expect(at.into).toBeLessThan(MASTERY.most);
      expect(titleEarned(points, TITLE_LEVELS.length - 1)).toBe(true);
    }
    expect(masteryOf(Infinity).level).toBe(1);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('take a few matches to the first title and many to the last', () => {
    // A match against bots is worth about 60.
    const matches = (level: number): number => Math.ceil(pointsFor(level) / 60);
    expect(matches(TITLE_LEVELS[0])).toBeLessThanOrEqual(4);
    expect(matches(TITLE_LEVELS[1])).toBeGreaterThan(10);
    expect(matches(TITLE_LEVELS[3])).toBeGreaterThan(70);
    expect(matches(TITLE_LEVELS[3])).toBeLessThan(100);
  });
});

describe('frames and titles', () => {
  it('give a new frame with every title after the first', () => {
    expect(tierOf(1).id).toBe('bronze');
    expect(tierOf(7).id).toBe('bronze');
    expect(tierOf(8).id).toBe('silver');
    expect(tierOf(15).id).toBe('gold');
    expect(tierOf(99).id).toBe('ember');
    expect(TIERS.slice(1).map((t) => t.from)).toEqual(TITLE_LEVELS.slice(1));
  });

  it('are four for every hero, all different, earned in order', () => {
    const all = HERO_IDS.flatMap((hero) => TITLES[hero]);
    expect(all).toHaveLength(HERO_IDS.length * TITLE_LEVELS.length);
    expect(new Set(all).size).toBe(all.length);
    expect(titlesAt(2)).toBe(0);
    expect(titlesAt(3)).toBe(1);
    expect(titlesAt(30)).toBe(4);
    expect(titleName('warrior', 3)).toBe('the Avalanche');
    expect(titleName('warrior', 4)).toBeNull();
    expect(titleEarned(pointsFor(3), 0)).toBe(true);
    expect(titleEarned(pointsFor(3), 1)).toBe(false);
    expect(titleEarned(0, -1)).toBe(true);
    expect(titleEarned(1e6, 1.5)).toBe(false);
  });
});
