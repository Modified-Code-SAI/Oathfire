import { describe, expect, it } from 'vitest';
import { TICK_RATE } from '../src/sim/data';
import { LAST_STAND, LastStand, type LastStandEvent, lastStandFrom, lastStandText, mergeLastStand, recordRun, waveOf } from '../src/sim/laststand';
import { emptyProgress, mergeProgress } from '../src/sim/progress';

/** Steps a run `ticks` times with the same count standing on each side, and returns what it said. */
const run = (stand: LastStand, ticks: number, ours: number, theirs: number): LastStandEvent[] => {
  const out: LastStandEvent[] = [];
  for (let i = 0; i < ticks; i++) out.push(...stand.step(ours, theirs));
  return out;
};

describe('Last Stand', () => {
  it('brings more foes in the first waves, then sharper ones each wave, up to Extreme', () => {
    expect([1, 2, 3, 4, 9].map((n) => waveOf(n).foes)).toEqual([3, 4, 5, 5, 5]);
    expect(waveOf(1).level).toBe(0);
    expect(waveOf(5).level).toBe(2);
    expect(waveOf(11).level).toBe(5);
    expect(waveOf(30).level).toBe(5);
    for (let n = 2; n < 15; n++) expect(waveOf(n).level).toBeGreaterThanOrEqual(waveOf(n - 1).level);
  });

  it('starts the first wave after a moment to get ready', () => {
    const stand = new LastStand();
    expect(stand.view.phase).toBe('ready');
    expect(run(stand, LAST_STAND.first * TICK_RATE - 1, 5, 0)).toEqual([]);
    const said = run(stand, 1, 5, 0);
    expect(said).toEqual([{ type: 'waveStart', wave: waveOf(1) }]);
    expect(stand.fighting).toBe(true);
    expect(stand.view.clock).toBe(LAST_STAND.waveSeconds * TICK_RATE);
  });

  it('holds a wave once all its foes are down, then breathes before the next', () => {
    const stand = new LastStand();
    run(stand, LAST_STAND.first * TICK_RATE, 5, 0);
    expect(run(stand, 60, 4, 2)).toEqual([]);
    const said = run(stand, 1, 4, 0);
    expect(said).toEqual([{ type: 'waveHeld', wave: waveOf(1), byTime: false, held: 1 }]);
    expect(stand.view.phase).toBe('rest');
    expect(stand.view.wave).toEqual(waveOf(2));
    expect(run(stand, LAST_STAND.rest * TICK_RATE - 1, 5, 0)).toEqual([]);
    expect(run(stand, 1, 5, 0)).toEqual([{ type: 'waveStart', wave: waveOf(2) }]);
  });

  it('holds a wave on time with any of the side standing', () => {
    const stand = new LastStand();
    run(stand, LAST_STAND.first * TICK_RATE, 5, 0);
    const said = run(stand, LAST_STAND.waveSeconds * TICK_RATE, 2, 3);
    expect(said).toEqual([{ type: 'waveHeld', wave: waveOf(1), byTime: true, held: 1 }]);
  });

  it('calls the last one standing once a wave, and ends the run when the whole side is down', () => {
    const stand = new LastStand();
    run(stand, LAST_STAND.first * TICK_RATE, 5, 0);
    expect(run(stand, 10, 1, 2)).toEqual([{ type: 'lastStanding' }]);
    // Down together with the wave's last foe, the run is still over.
    expect(run(stand, 1, 0, 0)).toEqual([{ type: 'runOver', held: 0 }]);
    expect(stand.view.phase).toBe('over');
    expect(run(stand, 100, 5, 0)).toEqual([]);
  });

  it('keeps the most waves held and as whom, and how many runs, and puts two computers\' records together', () => {
    const none = lastStandFrom('')!;
    expect(none).toEqual({ best: 0, hero: '', runs: 0 });
    let { after, best } = recordRun(none, 4, 'warrior:male');
    expect(best).toBe(true);
    expect(after).toEqual({ best: 4, hero: 'warrior:male', runs: 1 });
    ({ after, best } = recordRun(after, 2, 'cleric:female'));
    expect(best).toBe(false);
    expect(after).toEqual({ best: 4, hero: 'warrior:male', runs: 2 });
    expect(lastStandFrom(lastStandText(after))).toEqual(after);
    for (const bad of ['{', '[]', '{"b":-1,"h":"","n":0}', '{"b":1.5,"h":"","n":0}', '{"b":1,"h":3,"n":0}', 7, null]) expect(lastStandFrom(bad)).toBeNull();
    expect(mergeLastStand({ best: 3, hero: 'a', runs: 9 }, { best: 6, hero: 'b', runs: 4 })).toEqual({ best: 6, hero: 'b', runs: 9 });
    // Saved progress from two computers keeps the better record.
    const mine = { ...emptyProgress(), settings: { lastStand: lastStandText({ best: 3, hero: 'rogue:male', runs: 5 }) } };
    const theirs = { ...emptyProgress(), settings: { lastStand: lastStandText({ best: 7, hero: 'druid:female', runs: 2 }) } };
    const merged = mergeProgress(mine, theirs);
    expect(lastStandFrom(merged.settings.lastStand)).toEqual({ best: 7, hero: 'druid:female', runs: 5 });
  });
});
