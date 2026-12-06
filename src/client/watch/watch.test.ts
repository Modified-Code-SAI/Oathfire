import { describe, expect, it } from 'vitest';
import { type Mate, WATCH, Watch, type WatchScene, pickMate } from './watch';

const mate = (id: number, x: number, alive = true): Mate => ({ id, alive, x, z: 0 });
const scene = (o: Partial<WatchScene> = {}): WatchScene => ({
  down: true,
  replay: false,
  backIn: 8,
  mates: [mate(11, 30), mate(12, 5), mate(13, -20)],
  fell: { x: 0, z: 0 },
  ...o,
});
/** Runs `w` on for `seconds` in steps of a sixtieth, and gives what it ended on. */
const run = (w: Watch, seconds: number, s: WatchScene): number | null => {
  let got: number | null = null;
  for (let t = 0; t < seconds; t += 1 / 60) got = w.update(1 / 60, s);
  return got;
};

describe('pickMate', () => {
  const mates = [mate(1, 10), mate(2, 2, false), mate(3, -4), mate(4, 40)];
  it('keeps a standing mate, or takes the living one nearest the fall', () => {
    expect(pickMate(mates, 4, 0, { x: 0, z: 0 })).toBe(4);
    expect(pickMate(mates, 2, 0, { x: 0, z: 0 })).toBe(3);
    expect(pickMate(mates, null, 0, { x: 9, z: 0 })).toBe(1);
  });
  it('steps on and back in seat order past the fallen, round the end', () => {
    expect(pickMate(mates, 1, 1, { x: 0, z: 0 })).toBe(3);
    expect(pickMate(mates, 4, 1, { x: 0, z: 0 })).toBe(1);
    expect(pickMate(mates, 3, -1, { x: 0, z: 0 })).toBe(1);
    expect(pickMate(mates, 1, -1, { x: 0, z: 0 })).toBe(4);
    expect(pickMate(mates, null, 1, { x: 0, z: 0 })).toBe(1);
    expect(pickMate(mates, null, -1, { x: 0, z: 0 })).toBe(4);
  });
  it('keeps the only one standing, and gives no one when all are down', () => {
    const one = [mate(1, 0, false), mate(2, 0)];
    expect(pickMate(one, 2, 1, { x: 0, z: 0 })).toBe(2);
    expect(pickMate([mate(1, 0, false)], 1, 1, { x: 0, z: 0 })).toBeNull();
    expect(pickMate([], null, 0, { x: 0, z: 0 })).toBeNull();
  });
});

describe('Watch', () => {
  it('waits for the fall to be seen when there is no replay, then watches the mate nearest it', () => {
    const w = new Watch();
    expect(run(w, WATCH.after - 0.1, scene())).toBeNull();
    expect(run(w, 0.2, scene())).toBe(12);
    expect(w.watching).toBe(12);
  });

  it('gives the screen to a replay, and takes up a mate as soon as it ends', () => {
    const w = new Watch();
    expect(run(w, 4, scene({ replay: true }))).toBeNull();
    expect(run(w, WATCH.handOver + 0.05, scene())).toBe(12);
  });

  it('watches a mate for as long as a hero is out until the next round (Elimination), with no time to tell', () => {
    const w = new Watch();
    expect(run(w, 3, scene({ backIn: -1 }))).toBe(12);
    expect(run(w, 30, scene({ backIn: -1 }))).toBe(12);
    expect(w.update(1 / 60, scene({ down: false, backIn: 0 }))).toBeNull();
  });

  it('does not start when the hero is nearly back, and stops the moment they are', () => {
    const w = new Watch();
    expect(run(w, 3, scene({ backIn: 1 }))).toBeNull();
    expect(run(w, 0.1, scene({ backIn: 5 }))).toBe(12);
    // Once watching, the last second or so is still shown.
    expect(run(w, 0.1, scene({ backIn: 0.5 }))).toBe(12);
    expect(w.update(1 / 60, scene({ down: false }))).toBeNull();
    expect(w.cut).toBe(true);
    expect(w.watching).toBeNull();
  });

  it('steps between mates, and jump goes to the own view and back out', () => {
    const w = new Watch();
    run(w, 3, scene());
    w.step(1);
    expect(w.update(1 / 60, scene())).toBe(13);
    expect(w.cut).toBe(true);
    expect(w.update(1 / 60, scene())).toBe(13);
    expect(w.cut).toBe(false);
    w.step(1);
    expect(w.update(1 / 60, scene())).toBe(11);
    w.step(-1);
    expect(w.update(1 / 60, scene())).toBe(13);
    w.toggle();
    expect(w.update(1 / 60, scene())).toBeNull();
    expect(w.ownByChoice).toBe(true);
    w.toggle();
    expect(w.update(1 / 60, scene())).toBe(12);
  });

  it('stays on a watched mate as they fall, then moves on, and back to the own view when none stand', () => {
    const w = new Watch();
    run(w, 3, scene());
    const fallen = scene({ mates: [mate(11, 30), mate(12, 5, false), mate(13, -20)] });
    expect(run(w, WATCH.linger - 0.1, fallen)).toBe(12);
    expect(run(w, 0.2, fallen)).toBe(13);
    expect(run(w, 0.5, scene({ mates: [mate(11, 30, false), mate(12, 5, false), mate(13, -20, false)] }))).toBe(13);
    expect(run(w, WATCH.linger, scene({ mates: [mate(11, 30, false), mate(12, 5, false), mate(13, -20, false)] }))).toBeNull();
  });

  it('starts afresh at the next fall', () => {
    const w = new Watch();
    run(w, 3, scene());
    w.toggle();
    run(w, 0.1, scene());
    w.update(1 / 60, scene({ down: false }));
    expect(run(w, 1, scene())).toBeNull();
    expect(run(w, WATCH.after, scene())).toBe(12);
  });
});
