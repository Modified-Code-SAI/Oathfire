// The ranked ladder (ladder.ts): ranks and steps from one rating, points for wins, runs of wins, losses and draws,
// a new rank holding for a few matches, Champion counting on, the objectives and maps in turn, the bots of each
// rank, and the ladder kept as text and read back.

import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, syncedOf, takeSynced } from '../settings';
import { LADDER, TIERS, TIER_BOTS, type Ladder, ladderFrom, ladderText, newLadder, nextMatch, rankName, rankOf, rankStart, recordMatch } from './ladder';

const at = (rating: number, o: Partial<Ladder> = {}): Ladder => ({ ...newLadder(), rating, peak: rating, ...o });

describe('ranks', () => {
  it('reads rank, step and points from one rating', () => {
    expect(rankOf(0)).toEqual({ tier: 'bronze', index: 0, step: 0, points: 0 });
    expect(rankName(rankOf(0))).toBe('Bronze III');
    expect(rankName(rankOf(199))).toBe('Bronze II');
    expect(rankOf(199).points).toBe(99);
    expect(rankName(rankOf(299))).toBe('Bronze I');
    expect(rankName(rankOf(300))).toBe('Silver III');
    expect(rankName(rankOf(1499))).toBe('Diamond I');
    expect(rankOf(1500)).toEqual({ tier: 'champion', index: 5, step: 0, points: 0 });
    expect(rankOf(1745).points).toBe(245);
    expect(rankName(rankOf(9000))).toBe('Champion');
    expect(rankStart(2)).toBe(600);
    expect(rankStart(5)).toBe(LADDER.champion);
  });

  it('plays each rank against its own level of bots, easiest first', () => {
    expect(TIERS.map((t) => TIER_BOTS[t])).toEqual(['superEasy', 'easy', 'normal', 'tough', 'hard', 'extreme']);
  });
});

describe('a ranked match', () => {
  it('gives points for a win, more from the third win in a row', () => {
    let l = newLadder();
    const points: number[] = [];
    for (let i = 0; i < 4; i++) {
      const c = recordMatch(l, 'won');
      points.push(c.points);
      l = c.after;
    }
    expect(points).toEqual([35, 35, 45, 45]);
    expect(l.rating).toBe(160);
    expect(l.run).toBe(4);
    expect(l.wins).toBe(4);
    expect(l.played).toBe(4);
  });

  it('moves up a step, then a rank, and says so', () => {
    expect(recordMatch(at(80), 'won').moved).toBe('stepUp');
    expect(recordMatch(at(280), 'won').moved).toBe('rankUp');
    expect(recordMatch(at(150), 'won').moved).toBeNull();
    expect(recordMatch(at(1480), 'won').after.rating).toBe(1515);
  });

  it('takes points for a loss, breaks a run of wins, and moves down a step', () => {
    const c = recordMatch(at(410, { run: 5 }), 'lost');
    expect(c.points).toBe(-20);
    expect(c.after.rating).toBe(390);
    expect(c.after.run).toBe(-1);
    expect(c.moved).toBe('stepDown');
    expect(recordMatch(at(5), 'lost').after.rating).toBe(0);
  });

  it('holds a rank just reached for a few matches, then a loss can take the player out of it', () => {
    let l = recordMatch(at(290), 'won').after;
    expect(rankName(rankOf(l.rating))).toBe('Silver III');
    expect(l.hold).toBe(LADDER.hold);
    const first = recordMatch(l, 'lost');
    expect(first.after.rating).toBe(305);
    const second = recordMatch(first.after, 'lost');
    expect(second.after.rating).toBe(300);
    expect(second.held).toBe(true);
    expect(second.moved).toBeNull();
    l = recordMatch(second.after, 'lost').after;
    expect(l.rating).toBe(300);
    expect(l.hold).toBe(0);
    const out = recordMatch(l, 'lost');
    expect(out.after.rating).toBe(280);
    expect(out.moved).toBe('rankDown');
    expect(out.after.peak).toBe(325);
  });

  it('counts a draw as a few points and ends a run', () => {
    const c = recordMatch(at(100, { run: 3 }), 'draw');
    expect(c.points).toBe(LADDER.draw);
    expect(c.after.run).toBe(0);
    expect(c.after.draws).toBe(1);
  });

  it('counts a match left before its end as a loss', () => {
    const c = recordMatch(at(100), 'lost', true);
    expect(c.left).toBe(true);
    expect(c.after.losses).toBe(1);
    expect(c.after.rating).toBe(80);
  });
});

describe('the next match', () => {
  it('goes round every objective on every map, never two in a row alike', () => {
    let l = newLadder();
    const seen = new Set<string>();
    let last = nextMatch(l);
    for (let i = 0; i < 12; i++) {
      const m = nextMatch(l);
      seen.add(`${m.game} ${m.map}`);
      if (i > 0) {
        expect(m.game).not.toBe(last.game);
        expect(m.map).not.toBe(last.map);
      }
      last = m;
      l = recordMatch(l, 'draw').after;
    }
    expect(seen.size).toBe(12);
  });

  it('is played against the bots of the player\'s rank', () => {
    expect(nextMatch(at(0)).difficulty).toBe('superEasy');
    expect(nextMatch(at(700)).difficulty).toBe('normal');
    expect(nextMatch(at(1600))).toMatchObject({ difficulty: 'extreme', tier: 'champion' });
  });
});

describe('keeping the ladder', () => {
  it('reads back what it wrote, and starts afresh from nothing', () => {
    const l = recordMatch(recordMatch(at(290), 'won').after, 'lost').after;
    expect(ladderFrom(ladderText(l))).toEqual(l);
    expect(ladderFrom('')).toEqual(newLadder());
  });

  it('refuses a line that is not a ladder, and cleans one that claims too much', () => {
    expect(ladderFrom('not json')).toBeNull();
    expect(ladderFrom('[1]')).toBeNull();
    expect(ladderFrom('{"p":3}')).toBeNull();
    expect(ladderFrom(7)).toBeNull();
    const odd = ladderFrom('{"r":-50,"p":10,"w":2.7,"h":99,"s":"x"}')!;
    expect(odd).toMatchObject({ rating: 0, peak: 10, wins: 2, hold: LADDER.hold, run: 0 });
  });
});

describe('the ladder with the account', () => {
  it('goes with the settings an account carries, and a sound one is taken in from it', () => {
    const mine = { ...DEFAULT_SETTINGS };
    expect(syncedOf(mine).ladder).toBe('');
    const there = ladderText(at(640, { wins: 20 }));
    expect(takeSynced(mine, { ladder: there })).toEqual(['ladder']);
    expect(ladderFrom(mine.ladder)?.rating).toBe(640);
    expect(takeSynced(mine, { ladder: '{oops' })).toEqual([]);
    expect(mine.ladder).toBe(there);
  });
});
