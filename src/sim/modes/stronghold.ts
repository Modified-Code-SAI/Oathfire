// Stronghold: hold the lit ring.
//
// One ring on the map is lit at a time. A team scores for every second its heroes stand in the ring with
// none of the other team's, and for every hero of the other team that falls anywhere. Every so often the
// ring goes out and another is lit, so that no team can dig in: the middle one, then one on a team's own
// side, the middle again, then the one on the other side.
//
// The ring's next place is shown for the last `warnSeconds` before it goes there, so that heroes can make for it
// ahead of time rather than all be caught out at once.
//
// The clock does not cut short a team fighting its way back. When it runs out, the match goes on in overtime
// while the team behind, if still within reach of the lead, has a hero in the ring, and ends once none of them
// has been in it for a moment, and the ring stays where it is while it does. Level on time, it is sudden death:
// the next point wins.

import { TICK_RATE } from '../data';
import type { ObjectiveDef } from '../map';
import type { Sim } from '../sim';
import { headcount } from './heroes';
import type { Objective, ObjectiveEvent, ObjectiveView, RingView } from './types';

export const STRONGHOLD = {
  /** Points to win. */
  target: 250,
  /** If nobody gets there, the team ahead when the time runs out wins, after any overtime. */
  minutes: 9,
  /** Points for each second a team holds the ring alone, and for each defeat. */
  perSecond: 1,
  perDefeat: 1,
  /** Seconds a ring stays lit, and seconds the next one takes to light. */
  ringSeconds: 60,
  lightSeconds: 4,
  /** Seconds before the ring goes out that the place of the next one is shown. */
  warnSeconds: 10,
  /** Once the time is out, overtime ends when nobody of the team behind has been in the ring for this long. */
  overtimeFuse: 2.5,
  /** Seconds overtime and sudden death may last between them. Then the team ahead wins, or level, it is a draw. */
  overtimeSeconds: 60,
  /**
   * Overtime is only for a team still in reach of the lead: this many points behind or fewer (twenty seconds in the ring alone).
   * Further behind, the clock ends the match as it always did.
   */
  overtimeWithin: 20,
} as const;

const secs = (seconds: number): number => Math.round(seconds * TICK_RATE);

export class Stronghold implements Objective {
  readonly view: ObjectiveView;
  private readonly ring: RingView;
  private readonly order: number[];
  private turn = 0;
  /** Ticks until the ring is lit, while it is going from one place to the next. */
  private lighting = 0;
  /** Parts of a point that a team has earned but that have not yet made a whole one. */
  private readonly part: [number, number] = [0, 0];
  private started = false;
  /** Ticks played since the match clock ran out. */
  private late = 0;
  /** Ticks left before overtime ends, once nobody of the team behind is in the ring. */
  private fuse = 0;

  /** `sideFirst` says which team's side the ring visits first, 0 or 1, so that a match can be made fair by the toss of a coin. */
  constructor(
    private readonly sim: Sim,
    private readonly def: ObjectiveDef,
    sideFirst = 0,
  ) {
    // The middle, one side, the middle, the other side. A map with one ring keeps to it.
    const a = def.holds.length > 1 ? 1 + (sideFirst % (def.holds.length - 1)) : 0;
    const b = def.holds.length > 2 ? 1 + ((sideFirst + 1) % (def.holds.length - 1)) : a;
    this.order = [0, a, 0, b];
    const first = def.holds[0]!;
    this.ring = { pos: first.pos, radius: first.radius, owner: -1, progress: 0, leader: -1, contested: false, inside: [0, 0] };
    this.view = {
      mode: 'stronghold',
      phase: 'hold',
      score: [0, 0],
      target: STRONGHOLD.target,
      ring: this.ring,
      cart: null,
      clock: secs(STRONGHOLD.ringSeconds),
      overtime: false,
      matchClock: secs(STRONGHOLD.minutes * 60),
      sudden: false,
      next: null,
      winner: null,
    };
  }

  step(defeats: readonly number[]): ObjectiveEvent[] {
    const out: ObjectiveEvent[] = [];
    const view = this.view, ring = this.ring;
    if (view.winner !== null) return out;
    if (!this.started) {
      this.started = true;
      out.push({ type: 'roundStart', round: 1 });
    }
    for (const lost of defeats) this.earn(1 - lost, STRONGHOLD.perDefeat, out);
    if (view.winner !== null) return out;

    if (view.phase === 'rest') {
      // The ring is on its way to its next place.
      if (--this.lighting <= 0) {
        view.phase = 'hold';
        view.clock = secs(STRONGHOLD.ringSeconds);
      }
    } else {
      const inside = headcount(this.sim, ring.pos, ring.radius);
      ring.inside = inside;
      ring.contested = inside[0] > 0 && inside[1] > 0;
      const holder = ring.contested ? -1 : inside[0] > 0 ? 0 : inside[1] > 0 ? 1 : -1;
      if (holder >= 0 && holder !== ring.owner) out.push({ type: 'ringTaken', team: holder });
      // A ring stays a team's own while nobody else stands in it, but it only pays while they do.
      if (holder >= 0) ring.owner = holder;
      else if (ring.contested) ring.owner = -1;
      ring.leader = ring.owner;
      ring.progress = holder >= 0 ? 1 : 0;
      if (holder >= 0) this.earn(holder, STRONGHOLD.perSecond / TICK_RATE, out);
      // In overtime the ring stays put: the match is being decided in it.
      if (view.winner === null && !view.overtime) {
        if (--view.clock <= 0) this.move(out);
        else if (view.clock === secs(STRONGHOLD.warnSeconds) && view.matchClock > view.clock) this.warn(out);
      }
    }

    if (view.matchClock > 0) view.matchClock--;
    if (view.winner === null && view.matchClock <= 0) this.lateOn(out);
    return out;
  }

  /** After the match clock: overtime while the team behind is in the ring, sudden death while level. */
  private lateOn(out: ObjectiveEvent[]): void {
    const view = this.view, ring = this.ring;
    const [a, b] = view.score;
    const spent = ++this.late >= secs(STRONGHOLD.overtimeSeconds);
    if (a === b) {
      if (spent) return this.finish(-1, out);
      if (!view.sudden) {
        view.sudden = true;
        view.overtime = true;
        view.next = null;
        out.push({ type: 'suddenDeath' });
      }
      return;
    }
    const behind = a < b ? 0 : 1;
    const inReach = Math.abs(a - b) <= STRONGHOLD.overtimeWithin;
    if (!spent && inReach && view.phase === 'hold' && ring.inside[behind]! > 0) {
      this.fuse = secs(STRONGHOLD.overtimeFuse);
      if (!view.overtime) {
        view.overtime = true;
        view.next = null;
        out.push({ type: 'overtime' });
      }
      return;
    }
    if (!spent && inReach && view.overtime && --this.fuse > 0) return;
    this.finish(1 - behind, out);
  }

  /** The place the ring goes to next, by its place in the map's list. */
  private nextIndex(): number {
    return this.order[(this.turn + 1) % this.order.length]!;
  }

  /** Shows where the ring goes next, a little before it does. */
  private warn(out: ObjectiveEvent[]): void {
    const index = this.nextIndex();
    const next = this.def.holds[index]!;
    // A map with one ring has nowhere else to go.
    if (next.pos === this.ring.pos) return;
    this.view.next = { pos: next.pos, radius: next.radius };
    out.push({ type: 'ringSoon', index });
  }

  private move(out: ObjectiveEvent[]): void {
    const ring = this.ring;
    const index = this.nextIndex();
    this.turn = (this.turn + 1) % this.order.length;
    const next = this.def.holds[index]!;
    ring.pos = next.pos;
    ring.radius = next.radius;
    ring.owner = -1;
    ring.leader = -1;
    ring.progress = 0;
    ring.contested = false;
    ring.inside = [0, 0];
    this.view.phase = 'rest';
    this.view.clock = -1;
    this.view.next = null;
    this.lighting = secs(STRONGHOLD.lightSeconds);
    out.push({ type: 'ringMoved', index });
  }

  private earn(team: number, points: number, out: ObjectiveEvent[]): void {
    const view = this.view;
    const t = team as 0 | 1;
    this.part[t] += points;
    const whole = Math.floor(this.part[t] + 1e-9);
    if (whole <= 0) return;
    this.part[t] -= whole;
    view.score[t] = Math.min(view.target, view.score[t] + whole);
    out.push({ type: 'point', team, score: [view.score[0], view.score[1]] });
    if (view.score[t] >= view.target || view.sudden) this.finish(team, out);
  }

  private finish(winner: number, out: ObjectiveEvent[]): void {
    this.view.winner = winner;
    out.push({ type: 'matchOver', winner });
  }
}
