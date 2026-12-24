// The top plays of a match (plays.ts): the hero who did the most of each kind, if it is worth praising, each hero
// on one card at most, a hero who leads two kinds given the one they lead by more, at most four, in a set order;
// and the cards and the small list say who, what and how much, from the player's side.

import { describe, expect, it } from 'vitest';
import type { ResultRow } from '../hud/hud';
import { PLAYS, playsHtml, playsList, topPlays } from './plays';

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

describe('the top plays', () => {
  it('give each kind to the hero who did the most of it, in a set order', () => {
    const slayer = row({ defeats: 12, damage: 3000 });
    const bruiser = row({ defeats: 4, damage: 14000 });
    const healer = row({ hero: 'cleric', healing: 9000 });
    const helper = row({ assists: 15, damage: 2000 });
    const plays = topPlays([helper, healer, bruiser, slayer, row()]);
    expect(plays.map((p) => [p.kind, p.row.name, p.value])).toEqual([
      ['defeats', slayer.name, 12],
      ['damage', bruiser.name, 14000],
      ['healing', healer.name, 9000],
      ['assists', helper.name, 15],
    ]);
  });

  it('put a hero on one card only: the kind they lead by more', () => {
    // Most of the match's defeats, and only a little more damage than the next.
    const star = row({ defeats: 14, damage: 9000 });
    const other = row({ defeats: 2, damage: 8800 });
    const plays = topPlays([star, other, row({ defeats: 1 })]);
    expect(plays.map((p) => [p.kind, p.row.name])).toEqual([['defeats', star.name]]);
  });

  it('give no card for a count too small to praise, and none at all when nobody did much', () => {
    expect(topPlays([row({ defeats: PLAYS.least.defeats - 1, damage: PLAYS.least.damage - 1 }), row()])).toEqual([]);
    expect(topPlays([row({ defeats: PLAYS.least.defeats })]).map((p) => p.kind)).toEqual(['defeats']);
  });

  it('are at most four, and can come from either team', () => {
    const rows = [
      row({ defeats: 10 }),
      row({ friend: false, damage: 20000 }),
      row({ friend: false, hero: 'cleric', healing: 12000 }),
      row({ hero: 'templar', shielded: 6000 }),
      row({ assists: 20 }),
    ];
    const plays = topPlays(rows);
    expect(plays).toHaveLength(PLAYS.most);
    expect(new Set(plays.map((p) => p.row)).size).toBe(PLAYS.most);
    expect(plays.some((p) => !p.row.friend)).toBe(true);
  });

  it('settle a tie on fewer falls', () => {
    const steady = row({ defeats: 6, falls: 1 });
    const reckless = row({ defeats: 6, falls: 7 });
    expect(topPlays([reckless, steady])[0]!.row).toBe(steady);
  });

  it('leave out a line with no hero to show', () => {
    expect(topPlays([row({ hero: undefined, defeats: 20 })])).toEqual([]);
  });

  it('show who, what and how much, from the player\'s side', () => {
    const plays = topPlays([row({ name: 'Ragnor', you: true, defeats: 9, title: 'the Unbroken' }), row({ name: 'Sorcha', friend: false, hero: 'pyromancer', body: 'female', damage: 15400 })]);
    const html = playsHtml(plays);
    expect(html).toContain('Best in Class');
    expect(html).toContain('Match MVP · Eliminations');
    expect(html).toContain('<b>Ragnor</b><em>the Unbroken</em>');
    expect(html).toContain('tp-card you');
    expect(html).toContain('tp-card foe');
    expect(html).toContain('15,400');
    expect(html).toContain('portraits/pyromancer_female.webp');
    expect(playsHtml([])).toBe('');
    expect(playsList(plays)).toContain('tp-line you');
    expect(playsList([])).toContain('Nobody stood out');
  });

  it('keep a name safe to put in the page', () => {
    const html = playsHtml(topPlays([row({ name: '<b>x</b>', defeats: 5 })]));
    expect(html).not.toContain('<b>x</b>');
  });
});
