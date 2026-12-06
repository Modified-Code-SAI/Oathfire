// Signal Fires: light the three fires, and keep them burning.
//
// Three fires stand on the map at once, in the places a stronghold can stand: one in the middle and one by
// each team's gate. A team lights a fire by standing in its ring with nobody of the other team there, and
// then it is theirs: it scores for them every second it burns, whether or not anyone stays with it. To take
// an enemy's fire, a team first stands in its ring until it goes out, and then lights it for themselves: the
// embers of a fire just put out catch quickly, so it is already a third lit for the team that put it out.
// Holding every fire at once is a blaze, and scores twice as fast.
//
// Nothing moves and nothing is sent home: the fight simply flows from fire to fire until a team reaches the
// target, or the time runs out and the team ahead wins. The clock does not cut short a team fighting its way
// back: while the team behind, if still within reach of the lead, is at a fire that is not theirs when it runs
// out, the match goes on in overtime, and ends once none of them has been at one for a moment. Level on time,
// the next point wins.

import { TICK_RATE } from '../data';
import type { ObjectiveDef } from '../map';
import type { Sim } from '../sim';
import type { V3 } from '../vec';
import { headcount } from './heroes';
import type { Objective, ObjectiveEvent, ObjectiveView, RingView } from './types';

export const SIGNAL_FIRES = {
  /** Points to win. */
  target: 400,
  /** If nobody gets there, the team ahead when the time runs out wins, after any overtime. */
  minutes: 10,
  /** Points a second for each fire a team holds. */
  perSecond: 0.5,
  /** How many times faster a team scores while it holds every fire. */
  blaze: 2,
  /** Seconds to light a fire nobody holds, with one, two, and three or more of a team in its ring. */
  lightSeconds: [6, 4.5, 3.75],
  /** Seconds to put out the other team's fire, likewise. A full turn from theirs to yours is the two together. */
  douseSeconds: [4, 3, 2.5],
  /** A team's own fire, half put out, burns back up to full in this many seconds once nobody puts it out. */
  mendSeconds: 3,
  /** A fire half lit by a team who then left goes cold again in this many seconds. */
  coolSeconds: 10,
  /** The other team's part of a half-lit fire is undone this many times faster than one's own is made. */
  undo: 2,
  /**
   * How far lit a fire already is for the team that has just put it out. Without it, a raid on a fire by the
   * other team's gate had to hold the ring for the whole of putting it out and then lighting it, so close to
   * where they come back that it was taken under once a match (64 even bot matches); with it, 1.5 times.
   */
  embers: 1 / 3,
  /** Once the time is out, overtime ends when nobody of the team behind has been at a fire not theirs for this long. */
  overtimeFuse: 2.5,
  /** Seconds overtime and sudden death may last between them. Then the team ahead wins, or level, it is a draw. */
  overtimeSeconds: 60,
  /**
   * Overtime is only for a team still in reach of the lead: this many points behind or fewer (a minute of one fire more than theirs).
   * Further behind, the clock ends the match as it always did.
   */
  overtimeWithin: 30,
} as const;

const secs = (seconds: number): number => Math.round(seconds * TICK_RATE);

/** How many a second of a table that runs by heads, for `heads` heroes (at least one). */
const perTick = (table: readonly number[], heads: number): number => 1 / secs(table[Math.min(heads, table.length) - 1]!);

/**
 * Which of the map's places for a ring is by each team's gate: `[team 0's, team 1's]`, as indices into
 * `def.holds`. A team's gate is where the other team's cart road ends. The first place, the middle one, is
 * never a team's own.
 */
export const homeFires = (def: ObjectiveDef): [number, number] => {
  const nearest = (to: V3): number => {
    let best = -1, bestD = Infinity;
    for (let i = 1; i < def.holds.length; i++) {
      const p = def.holds[i]!.pos;
      const d = Math.hypot(p.x - to.x, p.z - to.z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  };
  const gate = (team: number): V3 => {
    const road = def.tracks[1 - team]!;
    return road[road.length - 1]!;
  };
  return [nearest(gate(0)), nearest(gate(1))];
};

export class SignalFires implements Objective {
  readonly view: ObjectiveView;
  private readonly fires: RingView[];
  /** Parts of a point that a team has earned but that have not yet made a whole one. */
  private readonly part: [number, number] = [0, 0];
  /** The team whose blaze is burning, or -1. */
  private blazing = -1;
  private started = false;
  /** Ticks played since the match clock ran out. */
  private late = 0;
  /** Ticks left before overtime ends, once nobody of the team behind is at a fire not theirs. */
  private fuse = 0;

  constructor(
    private readonly sim: Sim,
    def: ObjectiveDef,
  ) {
    this.fires = def.holds.map((h) => ({ pos: h.pos, radius: h.radius, owner: -1, progress: 0, leader: -1, contested: false, inside: [0, 0] }));
    this.view = {
      mode: 'signalFires',
      phase: 'hold',
      score: [0, 0],
      target: SIGNAL_FIRES.target,
      ring: null,
      cart: null,
      clock: -1,
      overtime: false,
      matchClock: secs(SIGNAL_FIRES.minutes * 60),
      sudden: false,
      winner: null,
      fires: this.fires,
    };
  }

  step(): ObjectiveEvent[] {
    const out: ObjectiveEvent[] = [];
    const view = this.view;
    if (view.winner !== null) return out;
    if (!this.started) {
      this.started = true;
      out.push({ type: 'roundStart', round: 1 });
    }

    for (let i = 0; i < this.fires.length; i++) this.tend(i, out);

    // Each team scores for what it holds. A fire still scores for its team while the other is putting it out.
    const held: [number, number] = [0, 0];
    for (const f of this.fires) if (f.owner === 0 || f.owner === 1) held[f.owner]++;
    const all = this.fires.length;
    const blaze = held[0] === all ? 0 : held[1] === all ? 1 : -1;
    if (blaze !== this.blazing) {
      this.blazing = blaze;
      if (blaze >= 0) out.push({ type: 'blaze', team: blaze });
    }
    for (const team of [0, 1] as const) {
      if (held[team] === 0 || view.winner !== null) continue;
      const rate = held[team] * SIGNAL_FIRES.perSecond * (team === blaze ? SIGNAL_FIRES.blaze : 1);
      this.earn(team, rate / TICK_RATE, out);
    }

    if (view.matchClock > 0) view.matchClock--;
    if (view.winner === null && view.matchClock <= 0) this.lateOn(out);
    return out;
  }

  /** After the match clock: overtime while the team behind is at a fire not theirs, sudden death while level. */
  private lateOn(out: ObjectiveEvent[]): void {
    const view = this.view;
    const [a, b] = view.score;
    const spent = ++this.late >= secs(SIGNAL_FIRES.overtimeSeconds);
    if (a === b) {
      if (spent) return this.finish(-1, out);
      if (!view.sudden) {
        view.sudden = true;
        view.overtime = true;
        out.push({ type: 'suddenDeath' });
      }
      return;
    }
    const behind = a < b ? 0 : 1;
    const inReach = Math.abs(a - b) <= SIGNAL_FIRES.overtimeWithin;
    if (!spent && inReach && this.fires.some((f) => f.owner !== behind && f.inside[behind]! > 0)) {
      this.fuse = secs(SIGNAL_FIRES.overtimeFuse);
      if (!view.overtime) {
        view.overtime = true;
        out.push({ type: 'overtime' });
      }
      return;
    }
    if (!spent && inReach && view.overtime && --this.fuse > 0) return;
    this.finish(1 - behind, out);
  }

  /** Who stands at one fire this tick, and what that does to it. */
  private tend(index: number, out: ObjectiveEvent[]): void {
    const fire = this.fires[index]!;
    const inside = headcount(this.sim, fire.pos, fire.radius);
    fire.inside = inside;
    fire.contested = inside[0] > 0 && inside[1] > 0;
    if (fire.contested) return;
    const team: 0 | 1 | null = inside[0] > 0 ? 0 : inside[1] > 0 ? 1 : null;

    if (fire.owner >= 0) {
      // A fire that is someone's: its own team, or nobody, lets it burn back up; the other team puts it out.
      if (team === null || team === fire.owner) {
        fire.progress = Math.min(1, fire.progress + 1 / secs(SIGNAL_FIRES.mendSeconds));
        return;
      }
      fire.progress = Math.max(0, fire.progress - perTick(SIGNAL_FIRES.douseSeconds, inside[team]));
      if (fire.progress > 0) return;
      out.push({ type: 'fireOut', team: fire.owner, index });
      fire.owner = -1;
      fire.leader = team;
      fire.progress = SIGNAL_FIRES.embers;
      return;
    }

    // A fire that is nobody's.
    if (team === null) {
      fire.progress = Math.max(0, fire.progress - 1 / secs(SIGNAL_FIRES.coolSeconds));
      if (fire.progress === 0) fire.leader = -1;
      return;
    }
    const rate = perTick(SIGNAL_FIRES.lightSeconds, inside[team]);
    if (fire.leader !== team && fire.progress > 0) {
      // The other team's half-made fire is scattered first.
      fire.progress = Math.max(0, fire.progress - rate * SIGNAL_FIRES.undo);
      return;
    }
    fire.leader = team;
    fire.progress = Math.min(1, fire.progress + rate);
    if (fire.progress < 1) return;
    fire.owner = team;
    out.push({ type: 'fireLit', team, index });
  }

  private earn(team: 0 | 1, points: number, out: ObjectiveEvent[]): void {
    const view = this.view;
    this.part[team] += points;
    const whole = Math.floor(this.part[team] + 1e-9);
    if (whole <= 0) return;
    this.part[team] -= whole;
    view.score[team] = Math.min(view.target, view.score[team] + whole);
    out.push({ type: 'point', team, score: [view.score[0], view.score[1]] });
    if (view.score[team] >= view.target || view.sudden) this.finish(team, out);
  }

  private finish(winner: number, out: ObjectiveEvent[]): void {
    this.view.winner = winner;
    out.push({ type: 'matchOver', winner });
  }
}
