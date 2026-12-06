import { describe, expect, it } from 'vitest';
import { mergeProgress } from '../src/sim/progress';
import {
  CREST_TIERS,
  SEASON,
  SEASON_BACKDROPS,
  SEASON_TITLES,
  THEMES,
  addPoints,
  crestCode,
  crestName,
  crestsHeld,
  matchPoints,
  mergeSeason,
  newSeasonSave,
  ownsCrest,
  rewardAt,
  seasonAt,
  seasonEnds,
  seasonFrom,
  seasonName,
  seasonNow,
  seasonStarts,
  seasonText,
  stepAt,
  themeOf,
  trackOf,
} from '../src/sim/season';

describe('the seasons', () => {
  it('are calendar months by Greenwich time, the first in December 2026', () => {
    expect(seasonAt(new Date(Date.UTC(2026, 11, 6, 3)))).toBe(1);
    expect(seasonAt(new Date(Date.UTC(2026, 11, 31, 23, 59)))).toBe(1);
    expect(seasonAt(new Date(Date.UTC(2027, 0, 1)))).toBe(2);
    expect(seasonAt(new Date(Date.UTC(2027, 11, 15)))).toBe(13);
    // Before the first, it is the first.
    expect(seasonAt(new Date(Date.UTC(2026, 5, 1)))).toBe(1);
    expect(seasonStarts(1).toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(seasonEnds(1).toISOString()).toBe('2027-01-01T00:00:00.000Z');
    expect(seasonEnds(13).toISOString()).toBe('2028-01-01T00:00:00.000Z');
  });

  it('take the four themes in turn', () => {
    expect([1, 2, 3, 4, 5].map((s) => themeOf(s).id)).toEqual(['embers', 'frost', 'storm', 'bloom', 'embers']);
    expect(seasonName(2)).toBe('Season of Frost');
  });

  it('each have a track of 25 steps, with each theme\'s titles and backdrops, four crests and mastery', () => {
    for (let season = 1; season <= 4; season++) {
      const track = trackOf(season);
      expect(track).toHaveLength(SEASON.steps);
      const theme = themeOf(season).id;
      expect(track.filter((r) => r.kind === 'title').map((r) => r.kind === 'title' && r.id)).toEqual(SEASON_TITLES.filter((t) => t.theme === theme).map((t) => t.id));
      expect(track.filter((r) => r.kind === 'backdrop').map((r) => r.kind === 'backdrop' && r.id)).toEqual(SEASON_BACKDROPS.filter((b) => b.theme === theme).map((b) => b.id));
      expect(track.filter((r) => r.kind === 'crest').map((r) => r.kind === 'crest' && r.crest)).toEqual(CREST_TIERS.map((_, tier) => crestCode(season, tier)));
      // The last step is the ember crest.
      expect(track.at(-1)).toMatchObject({ kind: 'crest', crest: crestCode(season, 3) });
    }
    expect(rewardAt(1, 0)).toBeNull();
    expect(rewardAt(1, 26)).toBeNull();
    for (const theme of THEMES) {
      expect(SEASON_TITLES.filter((t) => t.theme === theme.id)).toHaveLength(3);
      expect(SEASON_BACKDROPS.filter((b) => b.theme === theme.id)).toHaveLength(2);
    }
    expect(crestName(crestCode(3, 2))).toBe('Gold crest of Season 3');
  });

  it('give points by the minutes played, up to fifteen, and a win', () => {
    expect(matchPoints(600, false)).toBe(200);
    expect(matchPoints(600, true)).toBe(300);
    expect(matchPoints(3600, true)).toBe(SEASON.mostMinutes * SEASON.perMinute + SEASON.win);
    expect(matchPoints(-5, false)).toBe(0);
    // A month of five matches a day and the daily challenges climbs the whole track.
    const day = 5 * matchPoints(600, false) + 2 * SEASON.win + 2 * SEASON.daily;
    expect(day * 30).toBeGreaterThan(SEASON.steps * SEASON.stepPoints);
    expect(stepAt(0)).toBe(0);
    expect(stepAt(SEASON.stepPoints - 1)).toBe(0);
    expect(stepAt(SEASON.stepPoints)).toBe(1);
    expect(stepAt(1e9)).toBe(SEASON.steps);
  });
});

describe('climbing a season\'s track', () => {
  it('gives each step\'s reward once, and keeps it', () => {
    const first = addPoints(newSeasonSave(0), 1, SEASON.stepPoints * 3 + 100);
    expect(first.before.season).toBe(1);
    expect(first.after).toMatchObject({ season: 1, points: SEASON.stepPoints * 3 + 100, owned: ['emberheart', 'ashfall'] });
    expect(first.given.map((g) => g.step)).toEqual([1, 2, 3]);
    expect(first.mastery).toBe(60);
    // Points short of the next step give nothing.
    const more = addPoints(first.after, 1, 200);
    expect(more.given).toEqual([]);
    expect(more.mastery).toBe(0);
    // The crests: the best of the season is kept.
    const far = addPoints(more.after, 1, SEASON.stepPoints * 12);
    expect(far.after.crests).toEqual({ 1: 2 });
    expect(ownsCrest(far.after, crestCode(1, 1))).toBe(true);
    expect(ownsCrest(far.after, crestCode(1, 3))).toBe(false);
    expect(ownsCrest(far.after, -1)).toBe(true);
    expect(crestsHeld(far.after)).toEqual([crestCode(1, 2)]);
    // Past the end of the track points still count, and give nothing more.
    const end = addPoints(far.after, 1, SEASON.stepPoints * 40);
    expect(stepAt(end.after.points)).toBe(SEASON.steps);
    expect(addPoints(end.after, 1, SEASON.stepPoints).given).toEqual([]);
  });

  it('starts afresh each season, keeping what was earned, and pays mastery for a reward already earned', () => {
    const december = addPoints(newSeasonSave(0), 1, SEASON.stepPoints * 25).after;
    expect(december.crests).toEqual({ 1: 3 });
    const january = seasonNow(december, 2);
    expect(january).toMatchObject({ season: 2, points: 0 });
    expect(january.owned).toEqual(december.owned);
    // A year on, Embers comes back: its first step's title is already earned, and pays mastery instead.
    const again = addPoints(december, 5, SEASON.stepPoints);
    expect(again.given).toEqual([{ step: 1, reward: expect.objectContaining({ id: 'emberheart' }), again: true }]);
    expect(again.mastery).toBe(SEASON.again);
    // That season's crest is its own.
    expect(addPoints(again.after, 5, SEASON.stepPoints * 4).after.crests).toEqual({ 1: 3, 5: 0 });
  });

  it('is kept as a line of text, and junk is refused or dropped', () => {
    const save = addPoints(newSeasonSave(0), 1, SEASON.stepPoints * 10).after;
    expect(seasonFrom(seasonText(save))).toEqual(save);
    expect(seasonFrom('')).toEqual(newSeasonSave(0));
    expect(seasonFrom('nope')).toBeNull();
    expect(seasonFrom('[1]')).toBeNull();
    expect(seasonFrom(7)).toBeNull();
    expect(seasonFrom(JSON.stringify({ s: 1, p: -50, o: ['ashfall', 'crown', 4], k: { 1: 9, x: 1, 2: 1 } }))).toEqual({ season: 1, points: 0, owned: ['ashfall'], crests: { 2: 1 } });
    expect(seasonFrom(JSON.stringify({ s: 1, p: 1e12 }))!.points).toBe(SEASON.steps * SEASON.stepPoints * 2);
  });

  it('put together from two computers keeps everything either earned', () => {
    const a = { season: 2, points: 3000, owned: ['ashfall'], crests: { 1: 1 } };
    const b = { season: 2, points: 5000, owned: ['rime'], crests: { 1: 3, 2: 0 } };
    expect(mergeSeason(a, b)).toEqual({ season: 2, points: 5000, owned: ['ashfall', 'rime'], crests: { 1: 3, 2: 0 } });
    // Points of an earlier season give way to the later one's.
    expect(mergeSeason({ ...a, season: 1, points: 9000 }, b).points).toBe(5000);
    // As the accounts do it.
    const mine = { heroes: {}, settings: { season: seasonText(a) } };
    const theirs = { heroes: {}, settings: { season: seasonText(b) } };
    expect(seasonFrom(mergeProgress(mine, theirs).settings.season)).toEqual(mergeSeason(a, b));
    expect(mergeProgress({ heroes: {}, settings: {} }, { heroes: {}, settings: {} }).settings.season).toBeUndefined();
  });
});
