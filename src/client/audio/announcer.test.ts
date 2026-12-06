// The match announcer (announcer.ts): it never talks over itself, a waiting line is said in its turn or let go
// once stale, a more important line takes a waiting one's place, lines that could come often rest between
// times; every turn of every mode has its line from the player's side; the state of a match calls a change of
// lead, a team close to victory and the last minute once each; and every line has its recording.

import { existsSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, takeSynced } from '../settings';
import { SYNCED_SETTINGS } from '../../sim/progress';
import { announcerHtml } from '../hud/subtitles';
import { ANNOUNCER, ANNOUNCER_IDS, ANNOUNCER_LINES, Announcer, type AnnouncerLine, MatchWatch, announcerPath, newsLine, streakLine } from './announcer';

/** An announcer whose lines each last `seconds`, and the lines it said, with when. */
const rig = (seconds = 2) => {
  const said: Array<[AnnouncerLine, number]> = [];
  let now = 0;
  const a = new Announcer((line) => {
    said.push([line, now]);
    return seconds;
  });
  return {
    a,
    said,
    at(t: number) {
      now = t;
      a.update(t);
    },
    ask(line: AnnouncerLine, t: number) {
      now = t;
      a.ask(line, t);
    },
  };
};

describe('the announcer', () => {
  it('says a line at once, and waits for it to end before the next', () => {
    const r = rig(2);
    r.ask('open.emberRun', 0);
    r.ask('shrine.ours', 0.5);
    r.at(1);
    expect(r.said.map(([l]) => l)).toEqual(['open.emberRun']);
    r.at(2 + ANNOUNCER.gap + 0.01);
    expect(r.said.map(([l]) => l)).toEqual(['open.emberRun', 'shrine.ours']);
  });

  it('lets a waiting line go once it is stale: a run of defeats called late is worse than none', () => {
    const r = rig(3);
    r.ask('victory', 0);
    r.ask('streak2', 0.1);
    r.at(3.5);
    expect(r.said.map(([l]) => l)).toEqual(['victory']);
  });

  it('puts a more important line in the place of a waiting one, and not a less important one', () => {
    const r = rig(2);
    r.ask('open.stronghold', 0);
    r.ask('lead.ours', 0.2);
    r.ask('ring.theirs', 0.3);
    r.ask('oneMinute', 0.4);
    r.at(2.5);
    expect(r.said.map(([l]) => l)).toEqual(['open.stronghold', 'ring.theirs']);
  });

  it('rests lines that could come often, such as the ring changing hands', () => {
    const r = rig(1);
    r.ask('ring.ours', 0);
    r.at(2);
    r.ask('ring.theirs', 3);
    r.at(ANNOUNCER.rest.ring! + 0.5);
    r.ask('ring.theirs', ANNOUNCER.rest.ring! + 0.5);
    expect(r.said.map(([l]) => l)).toEqual(['ring.ours', 'ring.theirs']);
  });

  it('calls an enemy\'s oath catching fire at most once a minute, and never holds back the player\'s own', () => {
    const r = rig(1);
    r.ask('oath.foe', 0);
    r.at(5);
    r.ask('oath.foe', 5);
    r.at(6);
    r.ask('oath.mine', 6);
    r.at(8);
    r.ask('oath.again', 8);
    r.at(ANNOUNCER.rest['oath.foe']! + 1);
    r.ask('oath.foe', ANNOUNCER.rest['oath.foe']! + 1);
    expect(r.said.map(([l]) => l)).toEqual(['oath.foe', 'oath.mine', 'oath.again', 'oath.foe']);
  });

  it('keeps the player\'s own oath waiting when an enemy\'s catches fire at the same moment', () => {
    const r = rig(1);
    r.ask('ring.ours', 0);
    r.ask('oath.mine', 0.2);
    r.ask('oath.foe', 0.2);
    r.at(1.5);
    expect(r.said.map(([l]) => l)).toEqual(['ring.ours', 'oath.mine']);
  });

  it('keeps a line whose recording is still on its way, until it comes or the line is stale', () => {
    const said: AnnouncerLine[] = [];
    let loaded = false;
    const a = new Announcer((line) => {
      if (!loaded) return -1;
      said.push(line);
      return 1;
    });
    a.ask('open.stronghold', 0);
    a.update(0.5);
    loaded = true;
    a.update(0.6);
    expect(said).toEqual(['open.stronghold']);
    loaded = false;
    a.ask('ringMoved', 5);
    loaded = true;
    a.update(5 + ANNOUNCER.stale.turn + 0.1);
    expect(said).toEqual(['open.stronghold']);
  });

  it('lets a line go that could not be said, and is free for the next', () => {
    const said: AnnouncerLine[] = [];
    let loaded = false;
    const a = new Announcer((line) => {
      if (!loaded) return 0;
      said.push(line);
      return 1;
    });
    a.ask('overtime', 0);
    loaded = true;
    a.ask('victory', 0.1);
    expect(said).toEqual(['victory']);
  });
});

describe('the turns of a match', () => {
  const place = (i: number) => (['middle', 'near', 'far'] as const)[i]!;
  it('opens each mode, and each later round of Ember Run', () => {
    expect(newsLine({ type: 'roundStart', round: 1 }, { mode: 'emberRun' }, 0, place)).toBe('open.emberRun');
    expect(newsLine({ type: 'roundStart', round: 2 }, { mode: 'emberRun' }, 0, place)).toBe('round');
    expect(newsLine({ type: 'roundStart', round: 1 }, { mode: 'stronghold' }, 0, place)).toBe('open.stronghold');
    expect(newsLine({ type: 'roundStart', round: 1 }, { mode: 'signalFires' }, 0, place)).toBe('open.signalFires');
  });

  it('tells each turn from the player\'s side', () => {
    expect(newsLine({ type: 'ringTaken', team: 1 }, { mode: 'emberRun' }, 1, place)).toBe('shrine.ours');
    expect(newsLine({ type: 'ringTaken', team: 0 }, { mode: 'emberRun' }, 1, place)).toBe('shrine.theirs');
    expect(newsLine({ type: 'ringTaken', team: 0 }, { mode: 'stronghold' }, 0, place)).toBe('ring.ours');
    expect(newsLine({ type: 'cartHome', team: 0 }, { mode: 'emberRun' }, 1, place)).toBe('cartHome.theirs');
    expect(newsLine({ type: 'cartHeld', team: 1, scored: true }, { mode: 'emberRun' }, 1, place)).toBe('cartHeld.ours');
    expect(newsLine({ type: 'campOpen', team: 0 }, { mode: 'emberRun' }, 0, place)).toBe('camp.ours');
    expect(newsLine({ type: 'campClosed', team: 0 }, { mode: 'emberRun' }, 1, place)).toBe('campLost.theirs');
    expect(newsLine({ type: 'overtime' }, { mode: 'emberRun' }, 0, place)).toBe('overtime');
    expect(newsLine({ type: 'ringMoved', index: 2 }, { mode: 'stronghold' }, 0, place)).toBe('ringMoved');
    expect(newsLine({ type: 'fireLit', team: 0, index: 1 }, { mode: 'signalFires' }, 0, place)).toBe('fire.ours.near');
    expect(newsLine({ type: 'fireLit', team: 1, index: 2 }, { mode: 'signalFires' }, 0, place)).toBe('fire.theirs.far');
    expect(newsLine({ type: 'fireOut', team: 0, index: 0 }, { mode: 'signalFires' }, 0, place)).toBe('fireOut.middle');
    expect(newsLine({ type: 'fireOut', team: 1, index: 0 }, { mode: 'signalFires' }, 0, place)).toBeNull();
    expect(newsLine({ type: 'blaze', team: 1 }, { mode: 'signalFires' }, 0, place)).toBe('blaze.theirs');
    expect(newsLine({ type: 'point', team: 0, score: [1, 0] }, { mode: 'emberRun' }, 0, place)).toBeNull();
  });

  it('calls Elimination\'s rounds: each start, who took it, and a side down to its last hero', () => {
    const e = { mode: 'elimination' } as const;
    expect(newsLine({ type: 'roundStart', round: 1 }, e, 0, place)).toBe('open.elimination');
    expect(newsLine({ type: 'roundStart', round: 3 }, e, 0, place)).toBe('round.fight');
    expect(newsLine({ type: 'roundWon', team: 1, byTime: false, score: [0, 1] }, e, 1, place)).toBe('roundWon.ours');
    expect(newsLine({ type: 'roundWon', team: 1, byTime: true, score: [0, 1] }, e, 0, place)).toBe('roundWon.theirs');
    expect(newsLine({ type: 'roundLevel', byTime: true }, e, 0, place)).toBe('roundLevel');
    // The player's side down to one: theirs to win if it is them still standing.
    expect(newsLine({ type: 'lastStanding', team: 0 }, e, 0, place, true)).toBe('last.you');
    expect(newsLine({ type: 'lastStanding', team: 0 }, e, 0, place, false)).toBe('last.ours');
    expect(newsLine({ type: 'lastStanding', team: 1 }, e, 0, place, true)).toBe('last.theirs');
  });

  it('names runs of defeats as the screen does', () => {
    expect([1, 2, 3, 4, 5, 9].map(streakLine)).toEqual([null, 'streak2', 'streak3', 'streak4', 'streak5', 'streak5']);
  });
});

describe('the state of a match', () => {
  const state = (score: [number, number], left = 300, o: { target?: number; leads?: boolean; mine?: number } = {}) => ({
    mine: o.mine ?? 0, score, target: o.target ?? 50, left, leads: o.leads ?? true,
  });

  it('calls the first lead past the first blows and each change of lead after, not a tie, and not the same lead again', () => {
    const w = new MatchWatch();
    expect(w.step(state([1, 0]))).toEqual([]);
    expect(w.step(state([3, 1]))).toEqual(['lead.ours']);
    expect(w.step(state([4, 1]))).toEqual([]);
    expect(w.step(state([3, 3]))).toEqual([]);
    expect(w.step(state([3, 4]))).toEqual(['lead.theirs']);
    expect(w.step(state([5, 5]))).toEqual([]);
    expect(w.step(state([5, 6]))).toEqual([]);
    expect(w.step(state([8, 6]))).toEqual(['lead.ours']);
    expect(new MatchWatch().step(state([0, 9], 300, { leads: false }))).toEqual([]);
  });

  it('calls a team close to victory once, a tenth of the target away, or one point in Ember Run', () => {
    const w = new MatchWatch();
    const at = (score: [number, number]) => w.step(state(score, 300, { leads: false }));
    expect(at([44, 30])).toEqual([]);
    expect(at([45, 30])).toEqual(['close.ours']);
    expect(at([46, 30])).toEqual([]);
    expect(at([46, 46])).toEqual(['close.theirs']);
    const run = new MatchWatch();
    expect(run.step(state([2, 0], 300, { target: 4, leads: false }))).toEqual([]);
    expect(run.step(state([3, 0], 300, { target: 4, leads: false }))).toEqual(['close.ours']);
  });

  it('calls the last minute once', () => {
    const w = new MatchWatch();
    expect(w.step(state([0, 0], 61))).toEqual([]);
    expect(w.step(state([0, 0], 59.9))).toEqual(['oneMinute']);
    expect(w.step(state([0, 0], 30))).toEqual([]);
  });
});

describe('the lines', () => {
  it('each has words and a recording', () => {
    expect(ANNOUNCER_IDS.length).toBe(Object.keys(ANNOUNCER_LINES).length);
    for (const line of ANNOUNCER_IDS) {
      expect(ANNOUNCER_LINES[line].text.length, line).toBeGreaterThan(2);
      const file = `public/assets/${announcerPath(line)}`;
      expect(existsSync(file), file).toBe(true);
      expect(statSync(file).size, file).toBeGreaterThan(2000);
    }
  });

  it('are written in the subtitles under the announcer\'s name', () => {
    expect(announcerHtml('Overtime!')).toBe('<p class="sub announcer"><b>Announcer</b><span>Overtime!</span></p>');
  });

  it('has its own volume, kept with the account', () => {
    expect(DEFAULT_SETTINGS.announcer).toBe(1);
    expect(SYNCED_SETTINGS).toContain('announcer');
    const mine = { ...DEFAULT_SETTINGS };
    expect(takeSynced(mine, { announcer: 7 })).toEqual([]);
    expect(takeSynced(mine, { announcer: 0.4 })).toEqual(['announcer']);
    expect(mine.announcer).toBe(0.4);
  });
});
