import { describe, expect, it } from 'vitest';
import { standBest, standCareer, standHero, standHeroText, standNews, standWhat, waveWords } from './view';

const text = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

describe('Last Stand as the menu shows it', () => {
  it('keeps who a best run was held as, and reads back only a hero there is', () => {
    expect(standHero(standHeroText('druid', 'female'))).toEqual({ hero: 'druid', body: 'female' });
    expect(standHero('nobody:male')).toBeNull();
    expect(standHero('')).toBeNull();
  });

  it('names each wave by its foes and how sharp they are', () => {
    expect(waveWords(1)).toBe('3 foes at Super easy');
    expect(waveWords(5)).toBe('5 foes at Normal');
    expect(waveWords(20)).toBe('5 foes at Extreme');
  });

  it('tells the best run on the Play page and the big button, and nothing before the first', () => {
    expect(standBest(null)).toBe('');
    expect(standWhat({ best: 0, hero: '', runs: 0 })).toBe('Last Stand · Your first run');
    expect(standBest({ best: 7, hero: 'rogue:male', runs: 2 })).toBe(' Your best: 7 waves, as Kesh.');
    expect(standWhat({ best: 1, hero: 'rogue:male', runs: 1 })).toBe('Last Stand · Best 1 wave');
  });

  it('says on the summary how a run stands against the best, and where it broke', () => {
    const best = text(standNews({ held: 6, before: 4, after: { best: 6, hero: 'rogue:male', runs: 3 }, best: true, left: false }));
    expect(best).toContain('Your best run yet, up from 4 waves');
    expect(best).toContain('Wave 7 broke through');
    expect(best).toContain('counts as a win');
    const short = text(standNews({ held: 2, before: 6, after: { best: 6, hero: 'rogue:male', runs: 4 }, best: false, left: false }));
    expect(short).toContain('Your best: 6 waves, as Kesh');
    expect(short).toContain('Hold 5 waves for a win');
    const left = text(standNews({ held: 3, before: 6, after: { best: 6, hero: 'rogue:male', runs: 5 }, best: false, left: true }));
    expect(left).toContain('You left the run in wave 4');
    expect(standNews({ held: 2, before: 6, after: { best: 6, hero: '', runs: 4 }, best: false, left: false })).toContain('class="held"');
  });

  it('puts the best run on Career once there has been one', () => {
    expect(standCareer({ best: 0, hero: '', runs: 0 })).toBe('');
    expect(text(standCareer({ best: 9, hero: 'cleric:female', runs: 4 }))).toContain('9 waves held in your best run');
  });
});
