// The summary of a match as the menu draws it (summary.ts): the banner says how it went, the player's counts stand
// as tiles with the best of them marked, and each thing the match was worth gets a line only when there is one.

import { describe, expect, it } from 'vitest';
import { masteryOf, pointsFor } from '../../sim/mastery';
import { Builds } from '../builds/store';
import type { ResultRow } from '../hud/hud';
import { topPlays } from './plays';
import { summaryHtml } from './summary';
import type { MatchResult } from './types';

let n = 0;
/** A line of the scoreboard: nothing done unless said. */
const row = (o: Partial<ResultRow> = {}): ResultRow => ({
  name: `Hero ${++n}`,
  hero: 'warrior',
  body: 'male',
  role: 'bulwark',
  friend: true,
  you: false,
  defeats: 0,
  assists: 0,
  falls: 0,
  damage: 0,
  healing: 0,
  shielded: 0,
  ...o,
});

const result = (o: Partial<MatchResult> = {}): MatchResult => ({
  outcome: 'won',
  ours: 4,
  theirs: 2,
  rows: [row({ you: true, defeats: 9, assists: 3, falls: 2, damage: 5200 }), row({ defeats: 4, damage: 3100 }), row({ friend: false, defeats: 6, damage: 4000 })],
  title: 'Ember Run on Vowbridge',
  hero: 'warrior',
  body: 'male',
  ...o,
});

const CHOSEN = { hero: 'warrior', body: 'male' } as const;
const draw = (r: MatchResult, builds = new Builds(null)): string => summaryHtml(r, builds, CHOSEN, topPlays(r.rows));
const count = (html: string, what: string): number => html.split(what).length - 1;

describe('the summary of a match', () => {
  it('says how it went, the score and what was played', () => {
    expect(draw(result())).toMatch(/<h2>Victory<\/h2>\s*<p class="r-score"><b>4<\/b><span>to<\/span><b>2<\/b><\/p>\s*<p class="r-what">Ember Run on Vowbridge<\/p>/);
    expect(draw(result({ outcome: 'lost' }))).toContain('<h2>Defeat</h2>');
    expect(draw(result({ outcome: 'draw' }))).toContain('<h2>A draw</h2>');
    expect(draw(result({ outcome: 'lost' }))).toContain('class="r-card lost"');
  });

  it('never lets words from outside the game in as markup', () => {
    const html = draw(result({ title: '<img src=x>', note: '<b>soon</b>', again: '<i>Again</i>' }));
    for (const raw of ['<img src=x>', '<b>soon</b>', '<i>Again</i>']) expect(html).not.toContain(raw);
    expect(html).toMatch(/<p class="r-what">[^<]*img src=x[^<]*<\/p>/);
    expect(html).toMatch(/<p class="r-note">[^<]*soon[^<]*<\/p>/);
  });

  it('gives the player four tiles, and one more each for healing and shielding done', () => {
    expect(draw(result())).toContain('class="r-stats" data-n="4"');
    expect(count(draw(result()), 'class="r-stat')).toBe(4 + 1);
    const healer = result({ rows: [row({ you: true, healing: 900, shielded: 40 }), row({ damage: 10 })] });
    expect(draw(healer)).toContain('class="r-stats" data-n="6"');
    expect(draw(healer)).toMatch(/<b>900<\/b><span>Healing<\/span>/);
  });

  it('marks a count no one beat, but never the falls', () => {
    const html = draw(result({ rows: [row({ you: true, defeats: 9, falls: 5, damage: 100 }), row({ defeats: 4, falls: 1, damage: 3000 })] }));
    expect(html).toMatch(/class="r-stat top"><b>9<\/b><span>Defeats<\/span><i>Best in the match<\/i>/);
    expect(html).toMatch(/class="r-stat"><b>5<\/b><span>Falls<\/span><\/div>/);
    expect(html).toMatch(/class="r-stat"><b>100<\/b><span>Damage<\/span><\/div>/);
  });

  it('says a personal best before a best in the match', () => {
    const html = draw(result({ bests: { ever: ['defeats'], hero: ['damage'] } }));
    expect(html).toMatch(/<span>Defeats<\/span><i>New personal best<\/i>/);
    expect(html).toMatch(/<span>Damage<\/span><i>Best as [^<]+<\/i>/);
  });

  it('has a tab for the top plays only when there are some', () => {
    expect(draw(result())).toContain('data-r="plays"');
    const quiet = result({ rows: [row({ you: true }), row()] });
    expect(topPlays(quiet.rows)).toHaveLength(0);
    expect(draw(quiet)).not.toContain('data-r="plays"');
    expect(draw(quiet)).not.toContain('class="r-plays');
    expect(draw(quiet)).toContain('data-r="all"');
  });

  it('tells of the oath only when it burned', () => {
    expect(draw(result())).not.toContain('r-oath');
    expect(draw(result({ oath: { burned: 0, longest: 0, times: 0 } }))).not.toContain('r-oath');
    expect(draw(result({ oath: { burned: 65, longest: 65, times: 1 } }))).toMatch(/Your oath burned for <b>1:05<\/b>\. It caught fire once\./);
    expect(draw(result({ oath: { burned: 130, longest: 80, times: 3 } }))).toMatch(/<b>2:10<\/b>, 1:20 at the longest\. It caught fire 3 times\./);
  });

  it('shows what the match was worth to the hero, and nothing where it was worth nothing', () => {
    expect(draw(result())).not.toContain('r-mastery');
    expect(draw(result())).not.toContain('r-forms');
    const some = draw(result({ earned: { points: 12, picks: 0, mastery: { from: 0, to: 30 } } }));
    expect(some).toMatch(/class="r-forms"><span>Toward [^<]+’s next form<\/span>/);
    expect(some).toMatch(/<em>\+12<\/em>/);
    expect(some).toMatch(/class="r-mastery/);
    expect(some).toMatch(/<em>\+30<\/em>/);
    // Mastery that did not move says nothing.
    expect(draw(result({ earned: { points: 0, picks: 0, mastery: { from: 40, to: 40 } } }))).not.toContain('r-mastery');
  });

  it('says so when the match took the hero up a mastery level', () => {
    const from = pointsFor(2) - 1, to = pointsFor(2) + 1;
    expect(masteryOf(to).level).toBeGreaterThan(masteryOf(from).level);
    const html = draw(result({ earned: { points: 0, picks: 0, mastery: { from, to } } }));
    expect(html).toMatch(new RegExp(`class="r-mastery up">.*reached mastery level ${masteryOf(to).level}</b>`));
  });

  it('has the two buttons, with "Play again" unless told otherwise', () => {
    expect(draw(result())).toMatch(/class="play r-again">Play again<\/button>\s*<button type="button" class="r-menu">Main menu<\/button>/);
    expect(draw(result({ again: 'Next bout' }))).toContain('class="play r-again">Next bout</button>');
    expect(draw(result())).not.toContain('r-note');
    expect(draw(result({ note: 'Next match in 20 seconds' }))).toContain('<p class="r-note">Next match in 20 seconds</p>');
  });
});
