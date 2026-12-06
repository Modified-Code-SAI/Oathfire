// A player's career: what their matches add up to, their personal bests, the recent matches, and how a career
// is kept with a hero's progress and put together with another copy.

import { describe, expect, it } from 'vitest';
import { type RecentMatch, RECENT_KEPT, cleanCareer, cleanRecent, emptyCareer, mergeCareer, mergeRecent, withMatch } from '../../sim/career';
import { ROOM_GAMES } from '../../sim/net/arena';
import { cleanProgress, emptyProgress, mergeProgress } from '../../sim/progress';
import { Builds } from '../builds/store';
import { ago, careerPage, playTime } from './view';

const match = (m: Partial<Omit<RecentMatch, 'stats'>> & { stats?: Partial<RecentMatch['stats']> } = {}): RecentMatch => ({
  at: 1_000_000,
  outcome: 'won',
  game: 'emberRun',
  map: 'vowbridge',
  online: false,
  seconds: 600,
  ...m,
  stats: { defeats: 10, assists: 20, falls: 5, damage: 30_000, healing: 0, shielded: 0, ...m.stats },
});

describe('a career', () => {
  it('adds a match to every count, and keeps the most done in one', () => {
    let c = withMatch(emptyCareer(), match()).career;
    c = withMatch(c, match({ at: 2, outcome: 'lost', seconds: 300, stats: { defeats: 4, damage: 50_000 } })).career;
    expect(c.matches).toBe(2);
    expect(c.wins).toBe(1);
    expect(c.seconds).toBe(900);
    expect(c.totals).toEqual({ defeats: 14, assists: 40, falls: 10, damage: 80_000, healing: 0, shielded: 0 });
    expect(c.best).toEqual({ defeats: 10, assists: 20, damage: 50_000, healing: 0, shielded: 0 });
  });

  it('says which bests a match beat, but not for the first match, which has nothing to beat', () => {
    const first = withMatch(emptyCareer(), match());
    expect(first.beaten).toEqual([]);
    const second = withMatch(first.career, match({ at: 2, stats: { defeats: 11, assists: 20, damage: 10, healing: 5 } }));
    // An equal count is no new best.
    expect(second.beaten).toEqual(['defeats', 'healing']);
  });

  it('put together with another copy takes the larger of every count', () => {
    const a = withMatch(emptyCareer(), match()).career;
    const b = withMatch(withMatch(emptyCareer(), match({ stats: { defeats: 3 } })).career, match({ at: 2, stats: { damage: 90_000 } })).career;
    const m = mergeCareer(a, b)!;
    expect(m.matches).toBe(2);
    expect(m.best.defeats).toBe(10);
    expect(m.best.damage).toBe(90_000);
    expect(mergeCareer(a, undefined)).toBe(a);
    expect(mergeCareer(undefined, undefined)).toBeUndefined();
  });

  it('keeps the newest recent matches of both lists, each once', () => {
    const a = [match({ at: 5 }), match({ at: 3 })];
    const b = [match({ at: 4 }), match({ at: 3 }), match({ at: 1 })];
    expect(mergeRecent(a, b).map((m) => m.at)).toEqual([5, 4, 3, 1]);
    const many = Array.from({ length: 30 }, (_, i) => match({ at: i + 1 }));
    expect(mergeRecent(many, [])).toHaveLength(RECENT_KEPT);
    expect(mergeRecent(many, [])[0]!.at).toBe(30);
  });

  it('read from a save keeps only what makes sense', () => {
    expect(cleanCareer('nonsense')).toBeUndefined();
    const c = cleanCareer({ matches: 3, wins: 9, seconds: -4, totals: { defeats: 7.8, damage: 'lots' }, best: { assists: Infinity } })!;
    // No more wins than matches, no negative or broken counts.
    expect(c.wins).toBe(3);
    expect(c.seconds).toBe(0);
    expect(c.totals.defeats).toBe(7);
    expect(c.totals.damage).toBe(0);
    expect(c.best.assists).toBe(0);
    const recent = cleanRecent([match({ at: 2 }), { ...match({ at: 3 }), outcome: 'surrender' }, { ...match({ at: 4 }), game: 'chess' }, null, match({ at: 9, map: 'x'.repeat(40) })]);
    expect(recent.map((m) => m.at)).toEqual([9, 2]);
    expect(recent[0]!.map).toBe('');
    // Every game a room can be played for is kept, and Last Stand, played only against bots.
    const games = [...ROOM_GAMES, 'lastStand'];
    expect(cleanRecent(games.map((game, i) => match({ at: i + 1, game }))).length).toBe(games.length);
  });

  it('travels with the hero\'s progress, and two copies of progress put their careers together', () => {
    const career = withMatch(emptyCareer(), match()).career;
    const here = { ...emptyProgress(), heroes: { cleric: { earned: [], total: 0, chosen: {}, career, recent: [match({ at: 7 })] } } };
    const clean = cleanProgress(JSON.parse(JSON.stringify(here)));
    expect(clean.heroes.cleric!.career).toEqual(career);
    expect(clean.heroes.cleric!.recent!.map((m) => m.at)).toEqual([7]);
    const there = { ...emptyProgress(), heroes: { cleric: { earned: [], total: 0, chosen: {}, career: withMatch(career, match({ at: 8, stats: { defeats: 30 } })).career, recent: [match({ at: 8 })] } } };
    const merged = mergeProgress(here, there);
    expect(merged.heroes.cleric!.career!.matches).toBe(2);
    expect(merged.heroes.cleric!.career!.best.defeats).toBe(30);
    expect(merged.heroes.cleric!.recent!.map((m) => m.at)).toEqual([8, 7]);
  });
});

describe('the builds keeping a career', () => {
  it('say which bests a match beat, as this hero and over every hero', () => {
    const builds = new Builds(null);
    // The first match ever beats nothing.
    expect(builds.record('cleric', match({ at: 1, stats: { defeats: 5, healing: 9_000 } }))).toEqual({ hero: [], ever: [] });
    // The first match as another hero beats none of its own bests, but can beat the best over every hero.
    expect(builds.record('warrior', match({ at: 2, stats: { defeats: 12, healing: 0 } }))).toEqual({ hero: [], ever: ['defeats'] });
    // Back as the cleric: more defeats than before as the cleric, fewer than the warrior's.
    const third = builds.record('cleric', match({ at: 3, stats: { defeats: 8, healing: 12_000 } }));
    expect(third.hero).toEqual(['defeats', 'healing']);
    expect(third.ever).toEqual(['healing']);
    expect(builds.career('cleric')!.matches).toBe(2);
    expect(builds.allRecent().map((m) => [m.hero, m.at])).toEqual([['cleric', 3], ['warrior', 2], ['cleric', 1]]);
  });
});

describe('the career page', () => {
  it('asks for a first match when there is nothing to show', () => {
    expect(careerPage(new Builds(null), 'male', (g) => g)).toContain('first match');
  });

  it('shows the totals, the bests and the recent matches', () => {
    const builds = new Builds(null);
    builds.record('pyromancer', match({ at: 1_000, stats: { damage: 41_234 } }));
    builds.record('pyromancer', match({ at: 2_000, outcome: 'lost', online: true }));
    const page = careerPage(builds, 'male', (g, m) => `${g} on ${m}`, 2_000 + 3 * 3_600_000);
    expect(page).toContain('41,234');
    expect(page).toContain('50%');
    expect(page).toContain('emberRun on vowbridge &middot; online');
    expect(page).toContain('3 h ago');
  });

  it('tells time as a player reads it', () => {
    expect(playTime(59)).toBe('0m');
    expect(playTime(38 * 60)).toBe('38m');
    expect(playTime(2 * 3600 + 14 * 60)).toBe('2h 14m');
    expect(ago(10_000)).toBe('just now');
    expect(ago(5 * 60_000)).toBe('5 min ago');
    expect(ago(30 * 3_600_000)).toBe('yesterday');
    expect(ago(4 * 86_400_000)).toBe('4 days ago');
  });
});
