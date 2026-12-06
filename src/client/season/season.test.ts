import { describe, expect, it } from 'vitest';
import { SEASON, addPoints, crestCode, newSeasonSave } from '../../sim/season';
import { challengesDock } from '../challenges/view';
import { crestHtml } from './crest';
import { rewardWords, seasonDock, seasonNews, seasonSection } from './view';

const DEC6 = new Date(Date.UTC(2026, 11, 6, 3, 0));

describe('the Season page', () => {
  it('shows the season, the time left, the step reached and the whole track', () => {
    const save = addPoints(newSeasonSave(0), 1, SEASON.stepPoints * 3 + 450).after;
    const html = seasonSection(save, DEC6);
    expect(html).toContain('Season of Embers');
    expect(html).toContain('Season 1');
    expect(html).toContain('26</b>days left');
    expect(html).toContain('Step 3 <small>of 25</small>');
    expect(html).toContain('450 / 1,200');
    expect(html.match(/class="sn-tile/g)).toHaveLength(SEASON.steps);
    expect(html.match(/class="sn-tile got/g)).toHaveLength(3);
    expect(html).toContain('Next: <b>Step 4</b>, 60 mastery, in 750 points.');
    expect(html).toContain('bd-ashfall');
  });

  it('starts a new season afresh, and says when a reward is already the player\'s', () => {
    const december = addPoints(newSeasonSave(0), 1, SEASON.stepPoints * 25).after;
    const january = seasonSection(december, new Date(Date.UTC(2027, 0, 2)));
    expect(january).toContain('Season of Frost');
    expect(january).toContain('Step 0 <small>of 25</small>');
    // Embers again a year on: its title and backdrops are already earned.
    const nextYear = seasonSection(december, new Date(Date.UTC(2027, 11, 2)));
    expect(nextYear).toContain('Season of Embers');
    expect(nextYear).toContain('already yours');
    expect(seasonSection(december, new Date(Date.UTC(2026, 11, 31, 20)))).toContain('4</b>hours left');
    expect(seasonSection(december, DEC6)).toContain('The whole track is yours.');
  });

  it('puts the step on the dock beside the day\'s challenges', () => {
    expect(seasonDock(null, DEC6)).toBe('Step 0');
    const board = { daily: [], weekly: { challenge: {} as never, count: 0, done: false }, dayLeft: 0, weekLeft: 0 };
    expect(challengesDock(board, 'Step 4')).toContain('<b>Season</b><span class="ch-step">Step 4</span>');
  });
});

describe('the summary\'s season line', () => {
  it('says the points a match gave and the rewards it reached', () => {
    const before = addPoints(newSeasonSave(0), 1, SEASON.stepPoints - 100).after;
    const change = addPoints(before, 1, 300);
    const html = seasonNews(change);
    expect(html).toContain('+300 points');
    expect(html).toContain('Step 1: <em>the title \u201cEmberheart\u201d</em>');
    expect(seasonNews(addPoints(before, 1, 0))).toBe('');
    expect(rewardWords({ kind: 'crest', crest: crestCode(1, 2), name: 'Gold crest of Season 1' })).toBe('the Gold crest of Season 1');
  });

  it('draws a crest in its metal, with its season\'s number, and none for none', () => {
    expect(crestHtml(crestCode(2, 0))).toContain('t-bronze');
    expect(crestHtml(crestCode(2, 0))).toContain('>2</text>');
    expect(crestHtml(-1)).toBe('');
  });
});
