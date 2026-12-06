// The books between matches against bots (books.ts): each says what its next match plays, takes a match played to
// its end down once, and counts one given up part way only once it has been played in at all.

import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_RATE } from '../../sim/data';
import { gauntletFrom } from '../../sim/gauntlet';
import { initPhysics } from '../../sim/physics';
import { seasonFrom } from '../../sim/season';
import { NO_INPUT } from '../../sim/types';
import { ladderFrom, newLadder } from '../ladder/ladder';
import { DEFAULT_SETTINGS, type Settings } from '../settings';
import { Books, type BooksHost } from './books';
import { Session, type SessionConfig, type Sitting } from './session';

beforeAll(async () => {
  await initPhysics();
});

/** The books of a player who has chosen a match against bots, the game around them, and what they told it. */
const make = (chosen: Partial<Settings> = {}) => {
  const settings: Settings = { ...DEFAULT_SETTINGS, mode: 'skirmish', hero: 'warrior', body: 'male', ...chosen };
  const told: string[] = [];
  const game = { session: null as unknown as Sitting, resultShown: false };
  const host: BooksHost = {
    get session() {
      return game.session;
    },
    get resultShown() {
      return game.resultShown;
    },
    changed: (key) => told.push(key),
    showSettings: () => told.push('shown'),
  };
  const books = new Books(settings, host);
  /** Begins the match the books say is next, as main.ts does. */
  const begin = (seed = 7): Session => {
    const config: SessionConfig = { mode: 'skirmish', hero: settings.hero, body: settings.body, ...books.nextMatch() };
    books.left();
    const next = new Session(config, seed);
    books.opened(next, config);
    game.session = next;
    game.resultShown = false;
    return next;
  };
  return { settings, told, game, books, begin };
};

const play = (s: Session, ticks: number): void => {
  for (let i = 0; i < ticks; i++) s.step(NO_INPUT);
};

describe('what the books say of the next match', () => {
  it('is nothing for a casual match with bots of a setting', () => {
    const { books } = make();
    expect(books.rankedChosen() || books.gauntletChosen() || books.matchedChosen()).toBe(false);
    expect(books.nextMatch()).toEqual({});
  });

  it('is the ladder\'s for a ranked match, and never outside a match against bots', () => {
    const { books, settings } = make({ ranked: true });
    expect(books.rankedChosen()).toBe(true);
    const next = books.nextMatch();
    expect(next.ranked).toBe(true);
    expect(next.game).toBeDefined();
    expect(next.difficulty).toBeDefined();
    settings.mode = 'practice';
    expect(books.rankedChosen()).toBe(false);
    expect(books.nextMatch()).toEqual({});
  });

  it('is the Gauntlet\'s first bout, one against one, and the Gauntlet comes before the ladder', () => {
    const { books, settings } = make({ ranked: true, gauntletOn: true });
    expect(books.gauntletChosen()).toBe(true);
    expect(books.rankedChosen()).toBe(false);
    const next = books.nextMatch();
    expect(next).toMatchObject({ game: 'duel', duelSize: 1, gauntlet: { bout: 1 } });
    // The run drawn for it is kept, so the foe shown is the foe fought.
    expect(gauntletFrom(settings.gauntlet)).not.toBeNull();
    expect(books.nextMatch().gauntlet).toEqual(next.gauntlet);
  });

  it('is where bots that match the player start, in a casual match', () => {
    const { books } = make({ matchBots: true, difficulty: 'tough' });
    expect(books.matchedChosen()).toBe(true);
    const next = books.nextMatch();
    expect(typeof next.matched).toBe('number');
    expect(next.difficulty).toBe('tough');
    expect(make({ matchBots: true, ranked: true }).books.matchedChosen()).toBe(false);
  });
});

describe('a ranked match', () => {
  it('goes on the ladder once when played to its end', () => {
    const { books, begin, settings, told } = make({ ranked: true });
    begin();
    const change = books.rankedEnded('won');
    expect(change?.outcome).toBe('won');
    expect(ladderFrom(settings.ladder)?.played).toBe(newLadder().played + 1);
    expect(told).toEqual(['ladder']);
    expect(books.rankedEnded('won')).toBeUndefined();
    books.left();
    expect(told).toEqual(['ladder']);
  });

  it('left before a tick of it was played counts for nothing', () => {
    const { books, begin, settings, told } = make({ ranked: true });
    const before = settings.ladder;
    begin();
    books.left();
    expect(settings.ladder).toBe(before);
    expect(told).toEqual([]);
  });

  it('left part way counts as a loss, and so does starting another over it', () => {
    const { books, begin, settings, told } = make({ ranked: true });
    play(begin(), 3);
    books.left();
    const after = ladderFrom(settings.ladder)!;
    expect(after.played).toBe(newLadder().played + 1);
    expect(after.rating).toBeLessThanOrEqual(newLadder().rating);
    expect(told).toEqual(['ladder']);
    // The next begun over one being played takes that one down first.
    play(begin(), 3);
    begin();
    expect(ladderFrom(settings.ladder)!.played).toBe(newLadder().played + 2);
  });

  it('is not taken down again once its summary has been shown', () => {
    const { books, begin, game, told } = make({ ranked: true });
    play(begin(), 3);
    game.resultShown = true;
    books.left();
    expect(told).toEqual([]);
  });

  it('is another sitting\'s business once a different one is under way', () => {
    const { books, begin, game, told } = make({ ranked: true });
    play(begin(), 3);
    game.session = new Session({ mode: 'practice', hero: 'warrior', body: 'male' }, 3);
    expect(books.rankedEnded('won')).toBeUndefined();
    books.left();
    expect(told).toEqual([]);
  });
});

describe('a bout of the Gauntlet', () => {
  it('won, is on the run and the next foe waits; given up once fought, ends the run', () => {
    const { books, begin, settings, told } = make({ gauntletOn: true });
    begin();
    const won = books.boutEnded('won');
    expect(won).toMatchObject({ outcome: 'won', ended: false, left: false });
    expect(told).toEqual(['gauntlet']);
    expect(books.boutEnded('won')).toBeUndefined();
    const next = books.nextMatch();
    expect(next.gauntlet?.bout).toBe(2);
    play(begin(), 3);
    books.left();
    expect(told).toEqual(['gauntlet', 'gauntlet']);
    // A new run starts from its first bout.
    expect(gauntletFrom(settings.gauntlet)).not.toBeNull();
    expect(books.nextMatch().gauntlet?.bout).toBe(1);
  });

  it('never begun to be fought is still to come', () => {
    const { books, begin, told } = make({ gauntletOn: true });
    const first = books.nextMatch().gauntlet;
    begin();
    books.left();
    expect(told).toEqual([]);
    expect(books.nextMatch().gauntlet).toEqual(first);
  });
});

describe('bots that match the player', () => {
  it('start the next match sharper after a win, and the menu is shown where they stand', () => {
    const { books, begin, settings, told } = make({ matchBots: true, difficulty: 'normal' });
    const s = begin();
    expect(s.matcher).not.toBeNull();
    const change = books.matchedEnded('won')!;
    expect(change.next).toBeGreaterThan(change.ended);
    expect(settings.matched).toBe(change.next);
    expect(told).toEqual(['matched', 'shown']);
    expect(books.matchedEnded('won')).toBeUndefined();
  });

  it('are kept where they had got to when a match is left after a minute, and not before', () => {
    const early = make({ matchBots: true });
    play(early.begin(), 5);
    early.books.left();
    expect(early.told).toEqual([]);

    const late = make({ matchBots: true });
    const s = late.begin();
    s.ticksPlayed = 60 * TICK_RATE;
    late.books.left();
    expect(late.told).toEqual(['matched', 'shown']);
    expect(late.settings.matched).toBe(s.matcher!.level);
  });
});

describe('the season\'s track', () => {
  it('takes points for the minutes played and a win, and keeps them', () => {
    const { books, settings, told } = make();
    const lost = books.playSeason(600, false, []);
    expect(lost.gained).toBeGreaterThan(0);
    const won = make().books.playSeason(600, true, []);
    expect(won.gained).toBeGreaterThan(lost.gained);
    expect(seasonFrom(settings.season)).toEqual(lost.after);
    expect(told).toEqual(['season']);
  });
});
