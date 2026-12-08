// Checks the daily and weekly challenges: the same ones for everyone on a day, a day's never asking the same thing
// twice, counting a match toward them, paying once when one is done, and starting afresh each day and week.

import { describe, expect, it } from 'vitest';
import { Builds } from '../builds/store';
import {
  CHALLENGE_REWARD,
  type Challenge,
  DAILY,
  DAILY_COUNT,
  type MatchRecord,
  WEEKLY,
  counted,
  dailyFor,
  dayEnds,
  dayKey,
  timeLeft,
  weekEnds,
  weekKey,
  weeklyFor,
} from './challenges';
import { Challenges, OLD_KEY } from './store';
import { challengeSaveFrom } from '../../sim/challengeSave';
import { mergeProgress } from '../../sim/progress';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};

/** The settings' line for the counts, as the store keeps them. */
const place = (text = '') => ({ text, read() { return this.text; }, write(t: string) { this.text = t; } });

const match = (over: Partial<MatchRecord> = {}): MatchRecord => ({
  hero: 'warrior', role: 'bulwark', game: 'emberRun', won: true, defeats: 9, assists: 14, damage: 30_000, mended: 4_000, ...over,
});

const byId = (id: string): Challenge => [...DAILY, ...WEEKLY].find((c) => c.id === id)!;

describe('the challenges of a day and a week', () => {
  it('are the same for everyone on the same day, never two of a family, and change from day to day', () => {
    expect(dailyFor('2026-12-04')).toEqual(dailyFor('2026-12-04'));
    const sets = new Set<string>();
    const seen = new Set<string>();
    for (let d = 0; d < 365; d++) {
      const day = dayKey(new Date(2026, 0, 1 + d));
      const picks = dailyFor(day);
      expect(picks).toHaveLength(DAILY_COUNT);
      expect(new Set(picks.map((c) => c.family)).size).toBe(DAILY_COUNT);
      sets.add(picks.map((c) => c.id).join());
      for (const c of picks) seen.add(c.id);
    }
    // Over a year every daily challenge comes up, and few days are alike.
    expect([...seen].sort()).toEqual(DAILY.map((c) => c.id).sort());
    expect(sets.size).toBeGreaterThan(100);
    const weeks = new Set<string>();
    for (let w = 0; w < 52; w++) weeks.add(weeklyFor(weekKey(new Date(2026, 0, 5 + 7 * w))).id);
    expect(weeks.size).toBe(WEEKLY.length);
  });

  it('start at midnight where the player is, and a week on Monday', () => {
    const sat = new Date(2026, 11, 5, 23, 59);
    expect(dayKey(sat)).toBe('2026-12-05');
    expect(weekKey(sat)).toBe('2026-11-30');
    expect(weekKey(new Date(2026, 11, 6, 12))).toBe('2026-11-30');
    expect(weekKey(new Date(2026, 11, 7, 0, 1))).toBe('2026-12-07');
    expect(dayEnds(sat)).toEqual(new Date(2026, 11, 6));
    expect(weekEnds(sat)).toEqual(new Date(2026, 11, 7));
    expect(weekEnds(new Date(2026, 11, 7, 9))).toEqual(new Date(2026, 11, 14));
    expect(timeLeft(60_000 * 312)).toBe('5 h 12 min');
    expect(timeLeft(30_000)).toBe('1 min');
    expect(timeLeft(3600_000 * 30)).toBe('1 day 6 h');
    expect(timeLeft(3600_000 * 80)).toBe('3 days');
  });

  it('count what a match did, up to the goal', () => {
    const zero = (c: Challenge) => ({ id: c.id, count: 0, seen: [] });
    expect(counted(byId('defeats15'), zero(byId('defeats15')), match()).count).toBe(9);
    expect(counted(byId('defeats15'), { id: 'defeats15', count: 9, seen: [] }, match()).count).toBe(15);
    expect(counted(byId('win2'), zero(byId('win2')), match({ won: false })).count).toBe(0);
    expect(counted(byId('finish3'), zero(byId('finish3')), match({ won: false })).count).toBe(1);
    expect(counted(byId('mend30k'), zero(byId('mend30k')), match({ mended: 12_345.6 })).count).toBe(12_346);
    expect(counted(byId('role-mender'), zero(byId('role-mender')), match()).count).toBe(0);
    expect(counted(byId('role-bulwark'), zero(byId('role-bulwark')), match()).count).toBe(1);
    expect(counted(byId('game-stronghold'), zero(byId('game-stronghold')), match()).count).toBe(0);
    // Different heroes: the same one twice counts once.
    let s = counted(byId('heroes2'), zero(byId('heroes2')), match());
    s = counted(byId('heroes2'), s, match());
    expect(s).toEqual({ id: 'heroes2', count: 1, seen: ['warrior'] });
    s = counted(byId('heroes2'), s, match({ hero: 'cleric', role: 'mender' }));
    expect(s.count).toBe(2);
    // Every objective: a skirmish is not one.
    expect(counted(byId('games3'), zero(byId('games3')), match({ game: 'skirmish' })).count).toBe(0);
  });
});

describe('where the player stands', () => {
  it('moves with each match, pays once when a challenge is done, and is remembered', () => {
    const keeper = place();
    let now = new Date(2026, 11, 4, 18);
    const store = new Challenges(keeper, () => now);
    const today = store.board();
    expect(today.daily.map((d) => d.challenge.id)).toEqual(dailyFor('2026-12-04').map((c) => c.id));
    expect(today.daily.every((d) => d.count === 0 && !d.done)).toBe(true);
    expect(today.dayLeft).toBe(6 * 3600_000);

    // Big enough to finish anything a single match can.
    const big = match({ defeats: 99, assists: 99, damage: 1e6, mended: 1e6 });
    const first = store.matchEnded(big);
    const finished = first.news.filter((n) => n.finished);
    expect(first.reward).toBe(finished.reduce((sum, n) => sum + n.challenge.reward, 0));
    expect(first.news.every((n) => n.to > n.from)).toBe(true);
    // A challenge already done is not counted or paid again.
    const second = store.matchEnded(big);
    for (const n of second.news) expect(finished.some((f) => f.challenge.id === n.challenge.id)).toBe(false);

    // Another visit the same day finds it as it was.
    const again = new Challenges(keeper, () => now);
    expect(again.board()).toEqual(store.board());

    // The next day brings new challenges, nothing done; the week goes on.
    const week = store.board().weekly.count;
    now = new Date(2026, 11, 5, 0, 1);
    const next = new Challenges(keeper, () => now).board();
    expect(next.daily.map((d) => d.challenge.id)).toEqual(dailyFor('2026-12-05').map((c) => c.id));
    expect(next.daily.every((d) => d.count === 0)).toBe(true);
    expect(next.weekly.count).toBe(week);
    // And a new week a new weekly challenge.
    now = new Date(2026, 11, 7, 9);
    expect(new Challenges(keeper, () => now).board().weekly.count).toBe(0);
  });

  it('pays a daily about a match and the weekly about five, and finishes a three-match daily on the third', () => {
    expect(CHALLENGE_REWARD).toEqual({ daily: 60, weekly: 300 });
    // Find a day with "Finish 3 matches".
    let day = new Date(2026, 0, 1);
    while (!dailyFor(dayKey(day)).some((c) => c.id === 'finish3')) day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
    const store = new Challenges(place(), () => day);
    const small = match({ defeats: 0, assists: 0, damage: 0, mended: 0, won: false, game: 'skirmish' });
    const paid = [store.matchEnded(small), store.matchEnded(small), store.matchEnded(small)].map((r) => r.news.find((n) => n.challenge.id === 'finish3'));
    expect(paid.map((n) => [n?.to, n?.finished])).toEqual([[1, false], [2, false], [3, true]]);
  });

  it('starts afresh from a save it cannot read, or one with counts that cannot be', () => {
    const now = () => new Date(2026, 11, 4, 12);
    expect(new Challenges(place('{not json'), now).board().daily.every((d) => d.count === 0)).toBe(true);
    const ids = dailyFor('2026-12-04').map((c) => c.id);
    const odd = JSON.stringify({ day: '2026-12-04', daily: ids.map((id) => ({ id, count: 1e9, seen: ['nobody', 'cleric'] })), week: '', weekly: [] });
    for (const d of new Challenges(place(odd), now).board().daily) {
      expect(d.count).toBeLessThanOrEqual(d.challenge.goal);
      if (d.challenge.kind === 'heroes') expect(d.count).toBe(1);
    }
  });

  it('adds what they pay to the hero\'s mastery with the match', () => {
    const builds = new Builds(null);
    const plain = builds.matchEnded('cleric', 180, true);
    const more = new Builds(null).matchEnded('cleric', 180, true, CHALLENGE_REWARD.daily);
    expect(more.mastery.to - more.mastery.from).toBe(plain.mastery.to - plain.mastery.from + CHALLENGE_REWARD.daily);
  });

  it('takes up the counts this browser kept before they went with the settings, once', () => {
    const now = () => new Date(2026, 11, 4, 12);
    const [first] = dailyFor('2026-12-04');
    const keeper = memory();
    keeper.setItem(OLD_KEY, JSON.stringify({ day: '2026-12-04', daily: [{ id: first!.id, count: 1, seen: [] }], week: '2026-11-30', weekly: [] }));
    const kept = place();
    expect(new Challenges(kept, now, keeper).board().daily[0]?.count).toBe(1);
    expect(keeper.m.has(OLD_KEY)).toBe(false);
    expect(challengeSaveFrom(kept.text)?.day).toBe('2026-12-04');
    // Settings that already hold counts (from the account) are not overwritten by an old browser's.
    const newer = place(kept.text.replace('"count":1', '"count":0'));
    keeper.setItem(OLD_KEY, JSON.stringify({ day: '2026-12-04', daily: [{ id: first!.id, count: 1, seen: [] }], week: '', weekly: [] }));
    expect(new Challenges(newer, now, keeper).board().daily[0]?.count).toBe(0);
  });

  it('follows the account: counts made on one computer are where another takes up', () => {
    const now = () => new Date(2026, 11, 4, 12);
    const laptop = place(), desk = place();
    new Challenges(laptop, now).matchEnded(match({ defeats: 4, assists: 0, damage: 0, mended: 0 }));
    // The desk signs in: the account's save (the laptop's) and the desk's own are put together.
    const merged = mergeProgress({ heroes: {}, settings: { challenges: laptop.text } }, { heroes: {}, settings: { challenges: desk.text } });
    desk.text = String(merged.settings.challenges);
    const there = new Challenges(desk, now).board(), here = new Challenges(laptop, now).board();
    expect(there).toEqual(here);
    // The desk plays on from there.
    new Challenges(desk, now).matchEnded(match({ defeats: 4, assists: 0, damage: 0, mended: 0 }));
    const defeats = new Challenges(desk, now).board().daily.find((d) => d.challenge.kind === 'defeats' || d.challenge.kind === 'finish');
    if (defeats) expect(defeats.count).toBe(Math.min(defeats.challenge.goal, defeats.challenge.kind === 'finish' ? 2 : 8));
  });
});
