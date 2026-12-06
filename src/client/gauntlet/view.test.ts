import { describe, expect, it } from 'vitest';
import { heroName } from '../../sim/data';
import { GAUNTLET, boutOf, newGauntlet, recordBout } from '../../sim/gauntlet';
import { gauntletCareer, gauntletNews, gauntletPanel, gauntletWhat } from './view';

describe('the Gauntlet in the menu', () => {
  it('names each bout where it is pointed at or reached, not in a slow tooltip', () => {
    const save = newGauntlet(31);
    const panel = gauntletPanel(save);
    const fifth = boutOf(save.run, 5);
    expect(panel).not.toContain('title=');
    expect(panel.match(/<button type="button" class="gt-tile /g)).toHaveLength(GAUNTLET.round);
    expect(panel).toContain(`data-gt-bout="5" data-gt-foe="${fifth.foe}" data-gt-body="${fifth.body}" data-gt-level="${fifth.level}"`);
    expect(panel).toContain(`aria-label="Bout 5: ${heroName(fifth.foe, fifth.body)},`);
    // A menu-wide selector picks out the hero version buttons by data-body: the tiles must not answer to it.
    expect(panel).not.toMatch(/data-(body|foe|level|bout)=/);
    const news = gauntletNews(recordBout(save, 'won', 'warrior'));
    expect(news).not.toContain('title=');
    expect(news).not.toContain('<button');
  });
  it('shows the bout to come, its foe and bots, and the eight of the round', () => {
    const save = recordBout(recordBout(newGauntlet(31), 'won', 'warrior').after, 'won', 'warrior').after;
    const html = gauntletPanel(save);
    const third = boutOf(save.run, 3);
    expect(html).toContain('Bout 3 <small>of 8</small>');
    expect(html).toContain(heroName(third.foe, third.body));
    expect(html).toContain('Normal bots');
    expect(html.match(/class="gt-tile /g)).toHaveLength(GAUNTLET.round);
    expect(html.match(/class="gt-tile won"/g)).toHaveLength(2);
    expect(html.match(/class="gt-tile next"/g)).toHaveLength(1);
    expect(html).toContain('Longest run: <b>2 bouts</b> as Ragnor');
    expect(html).toContain('data-gauntlet="restart"');
    expect(gauntletPanel(newGauntlet(31))).not.toContain('data-gauntlet="restart"');
    expect(gauntletWhat(save)).toBe('Gauntlet · Bout 3');
  });

  it('says in the summary what a bout did: won and the next foe, level, or the run ended', () => {
    const won = recordBout(newGauntlet(8), 'won', 'rogue');
    const next = boutOf(won.after.run, 2);
    expect(gauntletNews(won)).toContain(`Bout 1 won against`);
    expect(gauntletNews(won)).toContain(`Next: bout 2 against <b>${heroName(next.foe, next.body).split(' ')[0]}</b>, Easy bots`);
    expect(gauntletNews(recordBout(won.after, 'draw', 'rogue'))).toContain('Bout 2 is fought again');
    const lost = recordBout(won.after, 'lost', 'rogue');
    expect(gauntletNews(lost)).toContain('ended your run at bout 2');
    expect(gauntletNews(lost)).toContain('1 bout won, your longest run');
    expect(gauntletNews(lost)).toContain('class="gt-tile lost"');
    expect(gauntletNews(recordBout(newGauntlet(8), 'lost', 'rogue'))).toContain('No bouts won this run');
  });

  it('names a foe of the player\'s own hero as the other version, as the bout is fought', () => {
    const save = newGauntlet(31);
    const b = boutOf(save.run, 1);
    const other = b.body === 'male' ? ('female' as const) : ('male' as const);
    const me = { hero: b.foe, body: b.body };
    expect(gauntletPanel(save, me)).toContain(heroName(b.foe, other));
    expect(gauntletPanel(save, me)).not.toContain(heroName(b.foe, b.body));
    // The summary names the bout's foe as it was met, and the next one as it will be.
    const won = recordBout(save, 'won', b.foe);
    const met = { ...won, bout: { ...won.bout, body: other } };
    expect(gauntletNews(met, me)).toContain(`Bout 1 won against ${heroName(b.foe, other).split(' ')[0]}`);
  });

  it('puts the longest run on the Career page once there is one', () => {
    expect(gauntletCareer(null)).toBe('');
    expect(gauntletCareer(newGauntlet(3))).toBe('');
    const save = recordBout(newGauntlet(3), 'won', 'druid').after;
    expect(gauntletCareer(save)).toContain('<b>1</b><span>bout won in your longest run, as Ulvar</span>');
    expect(gauntletCareer(save)).toContain('1 run &middot; now on bout 2');
  });
});
