import { describe, expect, it } from 'vitest';
import { type ChallengeSave, challengeSaveFrom, challengeSaveText, emptyChallengeSave, mergeChallengeSaves } from './challengeSave';
import { cleanProgress, mergeProgress } from './progress';

const save = (over: Partial<ChallengeSave> = {}): ChallengeSave => ({
  day: '2026-12-08',
  daily: [{ id: 'defeats15', count: 6, seen: [] }, { id: 'heroes2', count: 1, seen: ['cleric'] }],
  week: '2026-12-07',
  weekly: [{ id: 'win8', count: 2, seen: [] }],
  ...over,
});

describe("a player's challenges as kept with their settings", () => {
  it('reads back as written, and an empty line as nothing done', () => {
    expect(challengeSaveFrom(challengeSaveText(save()))).toEqual(save());
    expect(challengeSaveFrom('')).toEqual(emptyChallengeSave());
  });

  it('turns away a line that is not a save', () => {
    for (const bad of ['{not json', '[]', '1', JSON.stringify({ ...save(), day: 'Monday' }), JSON.stringify({ ...save(), daily: 'all' }), 'x'.repeat(5000), 7, null]) {
      expect(challengeSaveFrom(bad)).toBeNull();
    }
  });

  it('keeps only sound counts from a save that claims odd ones', () => {
    const odd = JSON.stringify({ ...save(), daily: [{ id: 'defeats15', count: -3, seen: [1, 'cleric', 'cleric'] }, { id: 'has space', count: 1 }, 'nothing', { id: 'defeats15', count: 9 }] });
    expect(challengeSaveFrom(odd)?.daily).toEqual([{ id: 'defeats15', count: 0, seen: ['cleric'] }]);
  });

  it('puts two copies of the same day together keeping the larger count, and every thing either saw', () => {
    const other = save({ daily: [{ id: 'defeats15', count: 4, seen: [] }, { id: 'heroes2', count: 1, seen: ['warrior'] }], weekly: [{ id: 'win8', count: 5, seen: [] }] });
    expect(mergeChallengeSaves(save(), other)).toEqual({
      day: '2026-12-08',
      daily: [{ id: 'defeats15', count: 6, seen: [] }, { id: 'heroes2', count: 1, seen: ['cleric', 'warrior'] }],
      week: '2026-12-07',
      weekly: [{ id: 'win8', count: 5, seen: [] }],
    });
  });

  it("keeps the later day's and week's counts where the copies are for different ones", () => {
    const yesterday = save({ day: '2026-12-07', daily: [{ id: 'finish3', count: 2, seen: [] }], week: '2026-11-30', weekly: [{ id: 'roles4', count: 3, seen: [] }] });
    expect(mergeChallengeSaves(yesterday, save())).toEqual(save());
    expect(mergeChallengeSaves(save(), yesterday)).toEqual(save());
    expect(mergeChallengeSaves(emptyChallengeSave(), save())).toEqual(save());
  });

  it('goes with the account: kept by a save, and put together when two computers meet', () => {
    const text = challengeSaveText(save());
    expect(cleanProgress({ heroes: {}, settings: { challenges: text } }).settings.challenges).toBe(text);
    const other = challengeSaveText(save({ weekly: [{ id: 'win8', count: 5, seen: [] }] }));
    const merged = mergeProgress({ heroes: {}, settings: { challenges: text } }, { heroes: {}, settings: { challenges: other } });
    expect(challengeSaveFrom(merged.settings.challenges)?.weekly).toEqual([{ id: 'win8', count: 5, seen: [] }]);
    // Neither side has any: nothing is added.
    expect(mergeProgress({ heroes: {}, settings: {} }, { heroes: {}, settings: {} }).settings).toEqual({});
  });
});
