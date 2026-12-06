// What the two modes played to a points target (Stronghold, Signal Fires) do the same way: points earned a part
// at a time, and what happens once the match clock has run out.
//
// The clock does not cut short a team fighting its way back. When it runs out, the match goes on in overtime while
// the team behind, if still within reach of the lead, is at what it needs (the ring, a fire that is not theirs),
// and ends once none of them has been there for a moment. Level on time, it is sudden death: the next point wins.

import { ticks } from '../data';
import type { ObjectiveEvent, ObjectiveView } from './types';

/** A mode's own numbers for the time after the clock, as its table in the mode's file gives them. */
export interface LateRules {
  /** Overtime ends when nobody of the team behind has been where they need to be for this many seconds. */
  overtimeFuse: number;
  /** Seconds overtime and sudden death may last between them. Then the team ahead wins, or level, it is a draw. */
  overtimeSeconds: number;
  /** Overtime is only for a team this many points behind or fewer. */
  overtimeWithin: number;
}

export class Tally {
  /** Parts of a point that a team has earned but that have not yet made a whole one. */
  private readonly part: [number, number] = [0, 0];
  /** Ticks played since the match clock ran out. */
  private late = 0;
  /** Ticks left before overtime ends, once nobody of the team behind is where they need to be. */
  private fuse = 0;

  constructor(
    private readonly view: ObjectiveView,
    private readonly rules: LateRules,
  ) {}

  /** Gives a team points, whole or in part. Reaching the target wins, and so does any point in sudden death. */
  earn(team: number, points: number, out: ObjectiveEvent[]): void {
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

  /** Ends the match: a team's, or nobody's with -1. */
  finish(winner: number, out: ObjectiveEvent[]): void {
    this.view.winner = winner;
    out.push({ type: 'matchOver', winner });
  }

  /**
   * A tick after the match clock has run out. `stillIn` says whether the team behind is where it needs to be to keep
   * the match going. True on the tick overtime or sudden death begins.
   */
  lateOn(out: ObjectiveEvent[], stillIn: (behind: 0 | 1) => boolean): boolean {
    const view = this.view, rules = this.rules;
    const [a, b] = view.score;
    const spent = ++this.late >= ticks(rules.overtimeSeconds);
    if (a === b) {
      if (spent) {
        this.finish(-1, out);
        return false;
      }
      if (view.sudden) return false;
      view.sudden = true;
      view.overtime = true;
      out.push({ type: 'suddenDeath' });
      return true;
    }
    const behind = a < b ? 0 : 1;
    const inReach = Math.abs(a - b) <= rules.overtimeWithin;
    if (!spent && inReach && stillIn(behind)) {
      this.fuse = ticks(rules.overtimeFuse);
      if (view.overtime) return false;
      view.overtime = true;
      out.push({ type: 'overtime' });
      return true;
    }
    if (!spent && inReach && view.overtime && --this.fuse > 0) return false;
    this.finish(1 - behind, out);
    return false;
  }
}
