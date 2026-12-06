import { describe, expect, it } from 'vitest';
import { HERO_IDS } from '../src/sim/data';
import { GAUNTLET, boutOf, facing, foeOrder, gauntletFrom, gauntletText, giveUpRun, levelOf, mergeGauntlet, newGauntlet, nextBout, recordBout } from '../src/sim/gauntlet';
import { mergeProgress } from '../src/sim/progress';
import { SEASON, matchPoints } from '../src/sim/season';

describe('the Gauntlet', () => {
  it('faces every hero once in the first eight bouts, in an order drawn for the run', () => {
    const order = foeOrder(12345);
    expect([...order].sort()).toEqual([...HERO_IDS].sort());
    expect(foeOrder(12345)).toEqual(order);
    // Another run's order is another.
    const orders = new Set([1, 2, 3, 4, 5, 6].map((seed) => foeOrder(seed * 7919).join()));
    expect(orders.size).toBeGreaterThan(4);
    const run = { seed: 12345, won: 0 };
    expect(Array.from({ length: GAUNTLET.round }, (_, i) => boutOf(run, i + 1).foe)).toEqual(order);
    // Round two meets them again, each the other version of the hero.
    expect(boutOf(run, 9).foe).toBe(boutOf(run, 1).foe);
    expect(boutOf(run, 9).body).not.toBe(boutOf(run, 1).body);
  });

  it('brings tougher bots bout by bout, up to Extreme', () => {
    expect(levelOf(1)).toBe('superEasy');
    expect(levelOf(2)).toBe('easy');
    expect(levelOf(5)).toBe('tough');
    expect(levelOf(8)).toBe('hard');
    expect(levelOf(9)).toBe('extreme');
    expect(levelOf(40)).toBe('extreme');
  });

  it('moves on with a win, fights a level bout again, and ends the run with a loss', () => {
    let save = newGauntlet(99);
    const first = nextBout(save);
    let change = recordBout(save, 'won', 'rogue');
    expect(change.bout).toEqual(first);
    expect(change.after.run.won).toBe(1);
    expect(change.best).toBe(true);
    expect(change.after.bestHero).toBe('rogue');
    save = change.after;
    change = recordBout(save, 'draw', 'rogue');
    expect(change.after.run.won).toBe(1);
    expect(change.ended).toBe(false);
    save = recordBout(change.after, 'won', 'templar').after;
    expect(nextBout(save).bout).toBe(3);
    change = recordBout(save, 'lost', 'templar');
    expect(change.ended).toBe(true);
    expect(change.after.run.won).toBe(0);
    expect(change.after.run.seed).not.toBe(save.run.seed);
    expect(change.after.best).toBe(2);
    expect(change.after.bestHero).toBe('templar');
    expect(change.after.runs).toBe(1);
  });

  it('counts leaving a bout as losing it, and clears the Gauntlet on the eighth win', () => {
    let save = newGauntlet(5);
    const left = recordBout(save, 'won', 'cleric', true);
    expect(left.ended).toBe(true);
    expect(left.left).toBe(true);
    for (let i = 0; i < GAUNTLET.round - 1; i++) save = recordBout(save, 'won', 'cleric').after;
    const eighth = recordBout(save, 'won', 'cleric');
    expect(eighth.cleared).toBe(true);
    expect(eighth.after.cleared).toBe(1);
    expect(recordBout(eighth.after, 'won', 'cleric').cleared).toBe(false);
    expect(giveUpRun(eighth.after).run.won).toBe(0);
    expect(giveUpRun(eighth.after).runs).toBe(1);
    expect(giveUpRun(newGauntlet(5))).toEqual(newGauntlet(5));
  });

  it('is kept as a line of text, and reads nothing it does not understand', () => {
    const save = recordBout(recordBout(newGauntlet(77), 'won', 'shaman').after, 'won', 'shaman').after;
    expect(gauntletFrom(gauntletText(save))).toEqual(save);
    expect(gauntletFrom('')).toBeNull();
    expect(gauntletFrom('nonsense')).toBeNull();
    expect(gauntletFrom('{"s":0}')).toBeNull();
    expect(gauntletFrom('{"s":4,"w":3,"b":1,"h":"nobody"}')).toEqual({ run: { seed: 4, won: 3 }, best: 3, bestHero: null, runs: 0, cleared: 0 });
  });

  it('puts two computers\' Gauntlets together: the longest run stands, and the run further on', () => {
    const a = { run: { seed: 1, won: 2 }, best: 6, bestHero: 'druid' as const, runs: 3, cleared: 0 };
    const b = { run: { seed: 9, won: 1 }, best: 4, bestHero: 'rogue' as const, runs: 5, cleared: 1 };
    expect(mergeGauntlet(a, b)).toEqual({ run: { seed: 9, won: 1 }, best: 6, bestHero: 'druid', runs: 5, cleared: 1 });
    const merged = mergeProgress({ heroes: {}, settings: { gauntlet: gauntletText(a) } }, { heroes: {}, settings: { gauntlet: gauntletText(b) } });
    expect(gauntletFrom(String(merged.settings.gauntlet))?.best).toBe(6);
    // A computer that has never played it does not wipe out one that has.
    const fresh = mergeProgress({ heroes: {}, settings: { gauntlet: '' } }, { heroes: {}, settings: { gauntlet: gauntletText(a) } });
    expect(gauntletFrom(String(fresh.settings.gauntlet))).toEqual(a);
  });

  it('meets a foe of the player\'s own hero as the other version, so the two never share a name', () => {
    const b = boutOf({ seed: 12345, won: 0 }, 1);
    const other = b.body === 'male' ? 'female' : 'male';
    expect(facing(b, { hero: b.foe, body: b.body })).toEqual({ ...b, body: other });
    expect(facing(b, { hero: b.foe, body: other })).toEqual(b);
    const elsewhere = HERO_IDS.find((h) => h !== b.foe)!;
    expect(facing(b, { hero: elsewhere, body: b.body })).toEqual(b);
    expect(facing(b, null)).toEqual(b);
  });

  it('gives a bout won fewer season points than a match won', () => {
    expect(matchPoints(90, true, true)).toBe(30 + SEASON.boutWin);
    expect(matchPoints(90, true)).toBe(30 + SEASON.win);
  });
});
