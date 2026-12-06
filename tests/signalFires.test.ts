// Signal Fires' own rules, played out with a few heroes stood where the test wants them.

import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_RATE } from '../src/sim/data';
import { MATCH_MAPS } from '../src/sim/maps';
import { BRIDGE } from '../src/sim/maps/bridge';
import { SIGNAL_FIRES, SignalFires, homeFires, makeObjective } from '../src/sim/modes';
import type { Objective, ObjectiveEvent } from '../src/sim/modes';
import { initPhysics } from '../src/sim/physics';
import type { Unit } from '../src/sim/types';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

const DECK = BRIDGE.objective!.point.pos.y;
const FEET = DECK + 0.02;
/** Where to stand in each fire's ring on Vowbridge: the middle (beside the shrine), team 0's by the south gate, team 1's by the north. */
const AT = [
  [3, 0],
  [2, 26],
  [2, -26],
] as const;

class Fires {
  readonly m = new Match(BRIDGE);
  readonly mode: Objective = new SignalFires(this.m.sim, BRIDGE.objective!);
  events: ObjectiveEvent[] = [];

  /** A hero standing in their own team's court, out of every ring, unless told otherwise. */
  hero(team: number, x = 0, z = team === 0 ? 59 : -59): Unit {
    const u = this.m.add(team === 0 ? 'warrior' : 'templar', team, x, z);
    this.m.place(u, x, z, FEET);
    return u;
  }

  /** Stands a hero in a fire's ring, a little to one side so that several can stand there. */
  to(u: Unit, fire: number, aside = 0): void {
    const [x, z] = AT[fire]!;
    this.m.place(u, x + aside, z, FEET);
  }

  away(u: Unit): void {
    this.m.place(u, 0, u.team === 0 ? 59 : -59, FEET);
  }

  run(seconds: number): void {
    for (let i = 0; i < Math.round(seconds * TICK_RATE); i++) {
      this.m.ticks(1);
      this.events.push(...this.mode.step([]));
    }
  }

  of<T extends ObjectiveEvent['type']>(type: T): Extract<ObjectiveEvent, { type: T }>[] {
    return this.events.filter((e): e is Extract<ObjectiveEvent, { type: T }> => e.type === type);
  }

  fire(i: number) {
    return this.mode.view.fires![i]!;
  }
}

describe('Signal Fires', () => {
  it('starts with every fire cold, in the places a stronghold can stand', () => {
    const f = new Fires();
    const fires = f.mode.view.fires!;
    expect(fires).toHaveLength(3);
    expect(fires.map((x) => x.pos)).toEqual(BRIDGE.objective!.holds.map((h) => h.pos));
    expect(fires.every((x) => x.owner === -1 && x.progress === 0)).toBe(true);
    expect(f.mode.view.ring).toBeNull();
    expect(f.mode.view.target).toBe(SIGNAL_FIRES.target);
    f.run(0.1);
    expect(f.of('roundStart')).toEqual([{ type: 'roundStart', round: 1 }]);
  });

  it('knows which fire is by which gate on every map', () => {
    for (const map of Object.values(MATCH_MAPS)) {
      if (!map.objective) continue;
      const [ours, theirs] = homeFires(map.objective);
      // Team 0 starts at the south end (+z), team 1 at the north.
      expect(map.objective.holds[ours]!.pos.z).toBeGreaterThan(10);
      expect(map.objective.holds[theirs]!.pos.z).toBeLessThan(-10);
    }
  });

  it('is lit by one hero standing alone in its ring, and then scores for their team', () => {
    const f = new Fires();
    const u = f.hero(0);
    f.hero(1);
    f.to(u, 0);
    f.run(SIGNAL_FIRES.lightSeconds[0] - 0.5);
    expect(f.fire(0).owner).toBe(-1);
    expect(f.fire(0).leader).toBe(0);
    expect(f.fire(0).progress).toBeGreaterThan(0.85);
    f.run(0.6);
    expect(f.fire(0).owner).toBe(0);
    expect(f.of('fireLit')).toEqual([{ type: 'fireLit', team: 0, index: 0 }]);
    // It burns for them with nobody left at it.
    f.away(u);
    const before = f.mode.view.score[0];
    f.run(10);
    expect(f.mode.view.score[0] - before).toBe(Math.round(10 * SIGNAL_FIRES.perSecond));
    expect(f.fire(0).owner).toBe(0);
    expect(f.mode.view.score[1]).toBe(0);
  });

  it('is lit faster by more heroes', () => {
    const f = new Fires();
    const team = [f.hero(1), f.hero(1, 2), f.hero(1, -2)];
    f.hero(0);
    team.forEach((u, i) => f.to(u, 2, i - 1));
    f.run(SIGNAL_FIRES.lightSeconds[2] + 0.1);
    expect(f.fire(2).owner).toBe(1);
  });

  it('stands still while both teams are in its ring', () => {
    const f = new Fires();
    const a = f.hero(0), b = f.hero(1);
    f.to(a, 0, -1);
    f.run(2);
    const made = f.fire(0).progress;
    f.to(b, 0, 1);
    f.run(3);
    expect(f.fire(0).contested).toBe(true);
    expect(f.fire(0).progress).toBeCloseTo(made, 5);
    expect(f.fire(0).inside).toEqual([1, 1]);
  });

  it('must be put out before the other team can light it for themselves', () => {
    const f = new Fires();
    const a = f.hero(0), b = f.hero(1);
    f.to(a, 0);
    f.run(SIGNAL_FIRES.lightSeconds[0] + 0.1);
    f.away(a);
    f.to(b, 0);
    f.run(SIGNAL_FIRES.douseSeconds[0] - 0.3);
    // Half out, it is still team 0's, and still scores for them.
    expect(f.fire(0).owner).toBe(0);
    expect(f.fire(0).progress).toBeLessThan(0.2);
    f.run(0.4);
    expect(f.fire(0).owner).toBe(-1);
    expect(f.of('fireOut')).toEqual([{ type: 'fireOut', team: 0, index: 0 }]);
    // Its embers catch quickly: a third lit already for the team that put it out.
    expect(f.fire(0)).toMatchObject({ leader: 1 });
    expect(f.fire(0).progress).toBeCloseTo(SIGNAL_FIRES.embers, 1);
    const rest = SIGNAL_FIRES.lightSeconds[0] * (1 - SIGNAL_FIRES.embers);
    f.run(rest - 0.5);
    expect(f.fire(0).owner).toBe(-1);
    f.run(0.6);
    expect(f.fire(0).owner).toBe(1);
  });

  it('lets a team scatter the embers of its own fire, put out, before lighting it again', () => {
    const f = new Fires();
    const a = f.hero(0), b = f.hero(1);
    f.to(a, 0);
    f.run(SIGNAL_FIRES.lightSeconds[0] + 0.1);
    f.away(a);
    f.to(b, 0);
    f.run(SIGNAL_FIRES.douseSeconds[0] + 0.1);
    expect(f.fire(0)).toMatchObject({ owner: -1, leader: 1 });
    f.away(b);
    f.to(a, 0);
    // A third, undone twice as fast as it is made: a third of the time it takes to light one.
    f.run((SIGNAL_FIRES.lightSeconds[0] * SIGNAL_FIRES.embers) / SIGNAL_FIRES.undo + 0.1);
    expect(f.fire(0).leader).toBe(0);
    f.run(SIGNAL_FIRES.lightSeconds[0]);
    expect(f.fire(0).owner).toBe(0);
  });

  it('burns back up when the other team leaves it half put out', () => {
    const f = new Fires();
    const a = f.hero(0), b = f.hero(1);
    f.to(a, 1);
    f.run(SIGNAL_FIRES.lightSeconds[0] + 0.1);
    f.away(a);
    f.to(b, 1);
    f.run(2);
    expect(f.fire(1).progress).toBeLessThan(0.6);
    f.away(b);
    f.run(SIGNAL_FIRES.mendSeconds);
    expect(f.fire(1).progress).toBe(1);
    expect(f.fire(1).owner).toBe(0);
  });

  it('lets a half-lit fire go cold, and undoes the other team\'s lighting first', () => {
    const f = new Fires();
    const a = f.hero(0), b = f.hero(1);
    f.to(a, 0);
    f.run(3);
    f.away(a);
    f.run(SIGNAL_FIRES.coolSeconds);
    expect(f.fire(0).progress).toBe(0);
    expect(f.fire(0).leader).toBe(-1);
    f.to(a, 0);
    f.run(3);
    f.away(a);
    f.to(b, 0);
    f.run(1);
    // The other team's half is scattered twice as fast as one's own is made, and only then begun again.
    expect(f.fire(0).leader).toBe(0);
    f.run(1.5);
    expect(f.fire(0).leader).toBe(1);
  });

  it('blazes when a team holds every fire, and scores twice as fast', () => {
    const f = new Fires();
    const team = [f.hero(0), f.hero(0, 2), f.hero(0, -2)];
    f.hero(1);
    team.forEach((u, i) => f.to(u, i));
    f.run(SIGNAL_FIRES.lightSeconds[0] + 0.1);
    expect(f.of('blaze')).toEqual([{ type: 'blaze', team: 0 }]);
    for (const u of team) f.away(u);
    const before = f.mode.view.score[0];
    f.run(10);
    expect(f.mode.view.score[0] - before).toBe(Math.round(10 * 3 * SIGNAL_FIRES.perSecond * SIGNAL_FIRES.blaze));
  });

  it('is won by the first team to the target, or by the team ahead when time runs out', () => {
    const f = new Fires();
    const u = f.hero(0);
    f.hero(1);
    f.to(u, 0);
    f.mode.view.score[0] = SIGNAL_FIRES.target - 2;
    f.run(SIGNAL_FIRES.lightSeconds[0] + 6);
    expect(f.mode.view.winner).toBe(0);
    expect(f.of('matchOver')).toEqual([{ type: 'matchOver', winner: 0 }]);
    expect(f.mode.view.score[0]).toBe(SIGNAL_FIRES.target);

    const g = new Fires();
    g.hero(0);
    g.hero(1);
    g.mode.view.score[1] = 5;
    g.mode.view.matchClock = 3;
    g.run(0.1);
    expect(g.mode.view.winner).toBe(1);
  });

  it('plays on in overtime while the team behind is at a fire not theirs, and ends soon after they leave', () => {
    const f = new Fires();
    const a = f.hero(0), b = f.hero(1);
    const view = f.mode.view;
    view.score = [60, 50];
    // Team 0 holds the middle; team 1 is at it, putting it out, as the time runs out.
    f.to(a, 0);
    f.run(SIGNAL_FIRES.lightSeconds[0] + 0.2);
    expect(f.fire(0).owner).toBe(0);
    f.away(a);
    f.to(b, 0);
    view.matchClock = 2;
    f.run(1);
    expect(view.winner).toBeNull();
    expect(view.overtime).toBe(true);
    expect(f.of('overtime')).toHaveLength(1);
    f.away(b);
    f.run(SIGNAL_FIRES.overtimeFuse - 0.5);
    expect(view.winner).toBeNull();
    f.run(0.6);
    expect(view.winner).toBe(0);
  });

  it('does not wait for the team behind at its own fire, and goes to sudden death when level', () => {
    const f = new Fires();
    f.hero(0);
    const b = f.hero(1);
    const view = f.mode.view;
    f.to(b, 2);
    f.run(SIGNAL_FIRES.lightSeconds[0] + 0.2);
    expect(f.fire(2).owner).toBe(1);
    view.score = [60, 50];
    view.matchClock = 2;
    f.run(0.5);
    expect(view.overtime).toBe(false);
    expect(view.winner).toBe(0);

    // Nor for a team too far behind to catch up, at the other team's fire or not.
    const h = new Fires();
    h.hero(0);
    const d = h.hero(1);
    h.to(d, 1);
    h.mode.view.score = [50 + SIGNAL_FIRES.overtimeWithin + 1, 50];
    h.mode.view.matchClock = 2;
    h.run(0.5);
    expect(h.of('overtime')).toHaveLength(0);
    expect(h.mode.view.winner).toBe(0);

    const g = new Fires();
    const c = g.hero(0);
    g.hero(1);
    g.mode.view.score = [70, 70];
    g.mode.view.matchClock = 2;
    g.run(0.5);
    expect(g.mode.view.sudden).toBe(true);
    expect(g.of('suddenDeath')).toHaveLength(1);
    expect(g.mode.view.winner).toBeNull();
    // The first fire lit scores the next point, and that wins.
    g.to(c, 0);
    g.run(SIGNAL_FIRES.lightSeconds[0] + 2.5);
    expect(g.mode.view.winner).toBe(0);
    expect(g.mode.view.score).toEqual([71, 70]);
  });

  it('is made by the usual maker, on every map built for objectives', () => {
    for (const map of Object.values(MATCH_MAPS)) {
      if (!map.objective) continue;
      const m = new Match(map);
      const mode = makeObjective('signalFires', m.sim, map);
      expect(mode.view.mode).toBe('signalFires');
      expect(mode.view.fires).toHaveLength(map.objective.holds.length);
    }
  });
});
