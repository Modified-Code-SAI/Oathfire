import { describe, expect, it } from 'vitest';
import { BACKDROPS, CHAMPION_RANK, type CardInfo, backdropEarned, cleanCard, rankAt, sameCard } from '../../sim/card';
import { HERO_IDS, type HeroId } from '../../sim/data';
import { pointsFor, titleName } from '../../sim/mastery';
import { TIERS, rankName, rankOf } from '../ladder/ladder';
import { cardHtml, cardRank, rankChip } from './card';
import { type CardChoice, type CardSources, DEFAULT_CHOICE, cardInfo, cardOf, choiceFrom, choiceText, mostPlayed, myCard } from './choice';
import { choiceAfter } from './editor';
import { crestCode } from '../../sim/season';

const sources = (o: Partial<CardSources> = {}): CardSources => ({
  name: 'Austin',
  menuHero: 'pyromancer',
  menuBody: 'female',
  seconds: () => 0,
  level: () => 1,
  titles: () => 0,
  worn: () => -1,
  ladder: { rating: 0, peak: 0, played: 0 },
  season: null,
  ...o,
});

describe('a card\'s rank', () => {
  it('stands where the ladder says a rating stands, step by step, Champion last', () => {
    for (let rating = 0; rating <= 2200; rating += 25) {
      const ladder = rankOf(rating);
      const card = cardRank(rankAt(rating));
      expect([card.tier, card.step], `rating ${rating}`).toEqual([ladder.tier, ladder.step]);
    }
    expect(rankAt(5000)).toBe(CHAMPION_RANK);
    expect(rankName(cardRank(CHAMPION_RANK))).toBe('Champion');
    expect(rankName(cardRank(0))).toBe('Bronze III');
    expect((TIERS.length - 1) * 3).toBe(CHAMPION_RANK);
  });
});

describe('a card from anyone', () => {
  it('is cut down to one the game can show, and nothing else is a card', () => {
    expect(cleanCard(null)).toBeNull();
    expect(cleanCard('card')).toBeNull();
    expect(cleanCard({ hero: 'dragon' })).toBeNull();
    expect(cleanCard({ hero: 'rogue', body: 'robot', backdrop: 'moon', titleHero: 'x', title: 9, rank: 99, level: -4 })).toEqual({
      hero: 'rogue', body: 'female', backdrop: 'bellgarth', titleHero: 'rogue', title: -1, seasonTitle: '', crest: -1, rank: -1, level: 1,
    });
    const card: CardInfo = { hero: 'cleric', body: 'male', backdrop: 'starlit', titleHero: 'warrior', title: 2, seasonTitle: 'frostbound', crest: 6, rank: 11, level: 30 };
    expect(cleanCard(JSON.parse(JSON.stringify(card)))).toEqual(card);
    expect(sameCard(card, { ...card })).toBe(true);
    expect(sameCard(card, { ...card, level: 31 })).toBe(false);
    expect(sameCard(card, { ...card, crest: 7 })).toBe(false);
    expect(cleanCard({ ...card, seasonTitle: 'Lord of All', crest: 1e9 })).toMatchObject({ seasonTitle: '', crest: -1 });
  });

  it('opens the painted backdrops by climbing the ladder', () => {
    const open = (peak: number): string[] => BACKDROPS.filter((b) => backdropEarned(b.id, peak)).map((b) => b.id);
    expect(open(0)).toEqual(['bellgarth', 'vowbridge', 'harrowmill', 'fanewood', 'hewnhollow', 'crucible', 'colours']);
    expect(open(rankOf(600).index * 300)).toContain('gilded');
    expect(open(1199)).not.toContain('starlit');
    expect(open(1200)).toContain('starlit');
    expect(open(1499)).not.toContain('oathfire');
    expect(open(1500)).toContain('oathfire');
  });
});

describe('the player\'s choices for their card', () => {
  it('are kept as a line of text, and junk is refused', () => {
    const choice: CardChoice = { hero: 'shaman', body: 'male', backdrop: 'fanewood', title: { hero: 'rogue', index: 2 }, crest: 'none' };
    expect(choiceFrom(choiceText({ ...choice, title: { season: 'ashborn' }, crest: 7 }))).toEqual({ ...choice, title: { season: 'ashborn' }, crest: 7 });
    expect(choiceFrom(choiceText(choice))).toEqual(choice);
    expect(choiceFrom(choiceText(DEFAULT_CHOICE))).toEqual(DEFAULT_CHOICE);
    expect(choiceFrom('')).toEqual(DEFAULT_CHOICE);
    expect(choiceFrom('not json')).toBeNull();
    expect(choiceFrom(42)).toBeNull();
    expect(choiceFrom('[1]')).toBeNull();
    // Parts it does not know become the defaults.
    expect(choiceFrom('{"h":"dragon","d":"moon","t":"rogue:7"}')).toEqual(DEFAULT_CHOICE);
  });

  it('change one at a time from the Career page', () => {
    let choice = DEFAULT_CHOICE;
    choice = choiceAfter(choice, 'hero', 'warrior:male');
    choice = choiceAfter(choice, 'title', 'templar:1');
    choice = choiceAfter(choice, 'backdrop', 'harrowmill');
    expect(choice).toEqual({ hero: 'warrior', body: 'male', backdrop: 'harrowmill', title: { hero: 'templar', index: 1 }, crest: 'auto' });
    expect(choiceAfter(choice, 'title', 'season:rime').title).toEqual(choice.title);
    expect(choiceAfter(choice, 'title', 'season:frostbound').title).toEqual({ season: 'frostbound' });
    expect(choiceAfter(choice, 'crest', '6').crest).toBe(6);
    expect(choiceAfter(choice, 'crest', 'none').crest).toBe('none');
    expect(choiceAfter(choice, 'crest', 'gold')).toBe(choice);
    expect(choiceAfter(choice, 'backdrop', 'ashfall').backdrop).toBe('ashfall');
    expect(choiceAfter(choice, 'hero', 'dragon:male')).toBe(choice);
    expect(choiceAfter(choice, 'backdrop', 'moon')).toBe(choice);
    expect(choiceAfter(choice, 'title', 'none').title).toBe('none');
    expect(choiceAfter(choice, 'hero', 'auto').hero).toBe('auto');
  });
});

describe('the card the choices make', () => {
  it('shows the hero played most, or the menu\'s before any match', () => {
    expect(mostPlayed(sources())).toBe('pyromancer');
    const played: Partial<Record<HeroId, number>> = { warrior: 600, cleric: 1800, rogue: 40 };
    const src = sources({ seconds: (h) => played[h] ?? 0, menuBody: 'male' });
    const card = cardOf(DEFAULT_CHOICE, src);
    expect([card.hero, card.body]).toEqual(['cleric', 'male']);
    // A hero chosen is shown as chosen.
    expect(cardOf({ ...DEFAULT_CHOICE, hero: 'rogue', body: 'female' }, src).hero).toBe('rogue');
  });

  it('wears the title worn as its hero, or one earned on any hero, and never one not earned', () => {
    const src = sources({ menuHero: 'warrior', titles: (h) => (h === 'warrior' ? 2 : h === 'shaman' ? 4 : 0), worn: (h) => (h === 'warrior' ? 1 : -1) });
    const auto = cardOf(DEFAULT_CHOICE, src);
    expect(titleName(auto.titleHero, auto.title)).toBe('Shield of the Line');
    const other = cardOf({ ...DEFAULT_CHOICE, title: { hero: 'shaman', index: 3 } }, src);
    expect(titleName(other.titleHero, other.title)).toBe('the Thunderhead');
    expect(cardOf({ ...DEFAULT_CHOICE, title: { hero: 'rogue', index: 0 } }, src).title).toBe(-1);
    expect(cardOf({ ...DEFAULT_CHOICE, title: 'none' }, src).title).toBe(-1);
  });

  it('has no rank before a ranked match, and stands on a backdrop only once it is earned', () => {
    const fresh = cardOf({ ...DEFAULT_CHOICE, backdrop: 'oathfire' }, sources());
    expect(fresh.rank).toBe(-1);
    expect(fresh.backdrop).toBe('bellgarth');
    const climbed = cardOf({ ...DEFAULT_CHOICE, backdrop: 'gilded' }, sources({ ladder: { rating: 650, peak: 720, played: 20 } }));
    expect(climbed.rank).toBe(6);
    expect(climbed.backdrop).toBe('gilded');
    expect(cardOf(DEFAULT_CHOICE, sources({ name: '  ' })).name).toBe('Player');
  });

  it('is made from the settings and the builds as the game keeps them', () => {
    const builds = {
      career: (h: HeroId) => (h === 'druid' ? { seconds: 900 } : undefined),
      level: (h: HeroId) => ({ level: h === 'druid' ? 16 : 1 }),
      titles: (h: HeroId) => (h === 'druid' ? 3 : 0),
      title: (h: HeroId) => (h === 'druid' ? 2 : -1),
    } as unknown as Parameters<typeof myCard>[0]['builds'];
    const settings = { card: '', name: 'Austin', hero: 'pyromancer' as HeroId, body: 'male' as const, ladder: JSON.stringify({ r: 1520, p: 1600, n: 50 }), season: '' };
    const card = myCard({ settings, builds });
    expect(card).toEqual({ name: 'Austin', hero: 'druid', body: 'male', backdrop: 'bellgarth', titleHero: 'druid', title: 2, seasonTitle: '', crest: -1, rank: CHAMPION_RANK, level: 16 });
    expect('name' in cardInfo(card)).toBe(false);
    expect(pointsFor(16)).toBeGreaterThan(0);
  });
});

describe('a card\'s season rewards', () => {
  const season = { season: 2, points: 4000, owned: ['ashfall', 'emberheart', 'unthawed'], crests: { 1: 3, 2: 1 } };
  it('show what the season tracks have given, and fall back from what they have not', () => {
    const src = sources({ season });
    const worn = cardOf({ ...DEFAULT_CHOICE, title: { season: 'emberheart' }, backdrop: 'ashfall' }, src);
    expect(worn).toMatchObject({ seasonTitle: 'emberheart', title: -1, backdrop: 'ashfall', crest: crestCode(2, 1) });
    // Not earned: no title, the first backdrop; a crest asked for and not held gives the newest.
    expect(cardOf({ ...DEFAULT_CHOICE, title: { season: 'frostbound' }, backdrop: 'rime', crest: crestCode(2, 3) }, src)).toMatchObject({ seasonTitle: '', backdrop: 'bellgarth', crest: crestCode(2, 1) });
    expect(cardOf({ ...DEFAULT_CHOICE, crest: crestCode(1, 3) }, src).crest).toBe(crestCode(1, 3));
    expect(cardOf({ ...DEFAULT_CHOICE, crest: 'none' }, src).crest).toBe(-1);
    expect(cardOf(DEFAULT_CHOICE, sources()).crest).toBe(-1);
    expect(backdropEarned('ashfall', 0, season)).toBe(true);
    expect(backdropEarned('forge', 1600, season)).toBe(false);
  });

  it('are drawn: the crest by the name, and the season\'s title in place of the hero\'s', () => {
    const card: CardInfo = { hero: 'rogue', body: 'female', backdrop: 'ashfall', titleHero: 'rogue', title: 2, seasonTitle: 'emberheart', crest: crestCode(1, 3), rank: -1, level: 4 };
    const html = cardHtml(card, { name: 'Ann' });
    expect(html).toContain('Emberheart');
    expect(html).not.toContain('the Unseen Knife');
    expect(html).toContain('sn-crest t-ember');
    expect(html).toContain('Ember crest of Season 1');
    expect(html).toContain('bd-ashfall');
    expect(cardHtml({ ...card, crest: -1, seasonTitle: '' }, { name: 'Ann' })).not.toContain('sn-crest');
  });
});

describe('a card drawn', () => {
  it('shows the name, title, hero, rank and frame, and keeps markup out of the name', () => {
    const card: CardInfo = { hero: 'templar', body: 'female', backdrop: 'vowbridge', titleHero: 'templar', title: 3, seasonTitle: '', crest: -1, rank: 13, level: 26 };
    const html = cardHtml(card, { name: '<b>Ann</b>', over: 'You' });
    expect(html).toContain('&#60;b&#62;Ann');
    expect(html).toContain('the Unfading Sun');
    expect(html).toContain('Diamond II');
    expect(html).toContain('fr-ember');
    expect(html).toContain('vowbridge-wide.webp');
    expect(html).toContain('Level 26');
    expect(cardHtml({ ...card, rank: -1, title: -1, backdrop: 'starlit' }, { name: 'Ann' })).toContain('Unranked');
    expect(rankChip(card)).toContain('rank-emblem');
    expect(rankChip({ ...card, rank: -1 })).toBe('');
    expect(rankChip(null)).toBe('');
  });

  it('draws every hero in both versions', () => {
    for (const hero of HERO_IDS) for (const body of ['male', 'female'] as const) {
      expect(cardHtml({ hero, body, backdrop: 'colours', titleHero: hero, title: 0, seasonTitle: '', crest: -1, rank: 0, level: 1 }, { name: 'A' })).toContain(`${hero}_${body}.webp`);
    }
  });
});
