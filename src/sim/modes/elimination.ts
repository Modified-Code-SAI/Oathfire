// Elimination: five against five in the Proving Yard, one life each round.
//
// A hero who falls stays down until the round is over. The round goes to the team with heroes still standing when
// the other has none. If the round's clock runs out first, it goes to the team with more heroes standing, then to
// the one with more health left between them; level on both, nobody takes it. After a short breath everyone goes
// home, whole, the fallen with them, and the next round begins. The first team to take four rounds wins the match.
//
// It is played against bots, in the browser, through the same seam as the objective modes (`Objective`), so that
// the screen hears its rounds the way it hears theirs, and a match server could run it as it runs them.

import { TICK_RATE } from '../data';
import type { Sim } from '../sim';
import type { Unit } from '../types';
import type { Objective, ObjectiveEvent, ObjectiveView } from './types';

export const ELIMINATION = {
  /** Rounds to win. */
  target: 4,
  /** Seconds a round may last before it is settled by who is left standing. */
  roundSeconds: 60,
  /** Seconds between the end of a round and the start of the next, while the fallen stay down. */
  rest: 4,
  /** Seconds at the start of a round in which a hero at their gate may still change hero; after that, at the next round. */
  pickSeconds: 6,
  /** The most rounds a match lasts, rounds nobody took among them. Then the team ahead wins, or level, it is a draw. */
  rounds: 9,
} as const;

const secs = (seconds: number): number => Math.round(seconds * TICK_RATE);

/** A hero in the match on one of the two teams. */
const fighter = (u: Unit): boolean => !!u.hero && !u.removed && (u.team === 0 || u.team === 1);

export class Elimination implements Objective {
  readonly view: ObjectiveView;
  private started = false;
  private round = 1;
  /** Rounds played to an end, whether or not anyone took them. */
  private played = 0;
  /** The teams whose last hero standing has been called this round. */
  private readonly lastCalled: [boolean, boolean] = [false, false];

  constructor(private readonly sim: Sim) {
    this.view = {
      mode: 'elimination',
      phase: 'fight',
      score: [0, 0],
      target: ELIMINATION.target,
      ring: null,
      cart: null,
      clock: secs(ELIMINATION.roundSeconds),
      overtime: false,
      matchClock: secs(ELIMINATION.roundSeconds),
      winner: null,
      round: 1,
      standing: [0, 0],
    };
  }

  /** True while a hero at their gate may still change hero this round. */
  get picking(): boolean {
    return this.view.phase === 'fight' && this.view.clock > secs(ELIMINATION.roundSeconds - ELIMINATION.pickSeconds);
  }

  step(_defeats: readonly number[]): ObjectiveEvent[] {
    const out: ObjectiveEvent[] = [];
    const view = this.view;
    if (view.winner !== null) return out;
    if (!this.started) {
      this.started = true;
      out.push({ type: 'roundStart', round: 1 });
    }
    // The fallen stay down for the rest of the round, and through the breath after it.
    const standing: [number, number] = [0, 0];
    const health: [number, number] = [0, 0];
    for (const u of this.sim.units) {
      if (!fighter(u)) continue;
      if (!u.alive) {
        u.respawnTick = -1;
        continue;
      }
      standing[u.team as 0 | 1]++;
      health[u.team as 0 | 1] += u.maxHp > 0 ? u.hp / u.maxHp : 0;
    }
    view.standing = standing;

    if (view.phase === 'rest') {
      if (--view.clock <= 0) this.nextRound(out);
      view.matchClock = Math.max(0, view.clock);
      return out;
    }

    // A team down to its last hero, with the other still in it, is called once a round.
    for (const team of [0, 1] as const) {
      if (standing[team] === 1 && standing[1 - team]! > 0 && !this.lastCalled[team]) {
        this.lastCalled[team] = true;
        out.push({ type: 'lastStanding', team });
      }
    }

    if (standing[0] === 0 || standing[1] === 0) {
      // Both down on the same tick: nobody takes it.
      this.endRound(standing[0] > 0 ? 0 : standing[1] > 0 ? 1 : -1, false, out);
    } else if (--view.clock <= 0) {
      const team = standing[0] !== standing[1] ? (standing[0] > standing[1] ? 0 : 1)
        : Math.abs(health[0] - health[1]) > 1e-6 ? (health[0] > health[1] ? 0 : 1)
        : -1;
      this.endRound(team, true, out);
    }
    view.matchClock = Math.max(0, view.clock);
    return out;
  }

  /** The round is over: to `team`, or to nobody with -1. `byTime` if its clock ran out. */
  private endRound(team: number, byTime: boolean, out: ObjectiveEvent[]): void {
    const view = this.view;
    this.played++;
    if (team >= 0) {
      view.score[team as 0 | 1]++;
      out.push({ type: 'roundWon', team, byTime, score: [view.score[0], view.score[1]] });
    } else out.push({ type: 'roundLevel', byTime });
    const [a, b] = view.score;
    if (a >= ELIMINATION.target || b >= ELIMINATION.target || this.played >= ELIMINATION.rounds) {
      view.winner = a === b ? -1 : a > b ? 0 : 1;
      view.clock = 0;
      out.push({ type: 'matchOver', winner: view.winner });
      return;
    }
    view.phase = 'rest';
    view.clock = secs(ELIMINATION.rest);
  }

  private nextRound(out: ObjectiveEvent[]): void {
    const view = this.view;
    view.phase = 'fight';
    view.clock = secs(ELIMINATION.roundSeconds);
    this.lastCalled[0] = this.lastCalled[1] = false;
    // Everyone goes home whole, the fallen with them, which the rules tell as each hero coming back.
    this.sim.sendHeroesHome();
    view.round = ++this.round;
    out.push({ type: 'roundStart', round: this.round });
  }
}
