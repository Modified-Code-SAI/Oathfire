// Picking the moment of the match: the best few seconds of play by anyone in it, to be shown again at its end.
//
// Each hero's deeds are gathered into runs: a run goes on while one deed follows another within a few seconds
// of the last. A few seconds of it are judged as each defeat in it falls, ending with that defeat, and again
// once it has gone quiet, ending with its last deed. Defeats count most, and a quick run of them counts for
// more than the same defeats spread out; harm done, healing given and harm turned aside by a shield add a
// little (a whole hero's health of any of them about half a defeat); a hero's own blow that catches several at
// once adds a little more, the best of each kind of blow in a run (a storm that strikes again and again is
// counted once). The best run of the match, by anyone,
// is the moment of the match. The player's own deeds count a little extra, so that their play wins a near tie.

import type { SimEvent } from '../../sim/types';

export const MOMENTS = {
  /** Seconds without a deed after which a run is over and judged. */
  gap: 3,
  /** The longest stretch of a run that is judged and shown: its best few seconds, ending with a defeat or its last deed. */
  longest: 6,
  /** Seconds shown before a run's first deed, and after its last. */
  lead: 2,
  tail: 1.4,
  /** Points for the first defeat in a run, and how much more each one after it is worth than the one before. */
  defeat: 100,
  climb: 50,
  /** Points for each point of harm to a foe, of health given to a friend and of harm a shield of theirs took. */
  harm: 0.02,
  healing: 0.02,
  shielding: 0.02,
  /** Points for each one past the first caught by one blow or cry of a hero's own, the best of each kind in a run. */
  crowd: 20,
  /** How much more the player's own deeds count. */
  own: 1.15,
  /** The least a run must be worth to be shown at all: two quick defeats, or one with a deal of play around it. */
  least: 170,
} as const;

/** The best few seconds of someone's play. */
export interface Moment {
  /** The seat that played it, and the unit the camera follows. */
  seat: number;
  unit: number;
  /** The stretch of the match to show, in ticks. */
  from: number;
  to: number;
  /** The tick of the run's last defeat (or last deed), where the picture slows, and the unit brought down then. */
  peak: number;
  victim: number | null;
  score: number;
  defeats: number;
  harm: number;
  healing: number;
  shielding: number;
  /** Ticks between the first and the last defeat. */
  span: number;
  mine: boolean;
}

/** Who did something in the match, as the screen's own sitting says. */
export interface Credit {
  seat: number;
  team: number;
  /** The hero unit who should be followed: the necromancer, for what a thrall of theirs did. */
  unit: number;
  mine: boolean;
}

interface Deed {
  tick: number;
  points: number;
  /** For a blow that caught several: how many past the first, and what it was. */
  crowd: number;
  ability: string;
  defeat: boolean;
  /** The unit brought down, for a defeat. */
  fallen: number | null;
  harm: number;
  healing: number;
  shielding: number;
}

interface Run {
  seat: number;
  unit: number;
  mine: boolean;
  first: number;
  last: number;
  /** Its deeds of the last few seconds: older ones can be in no stretch still to be judged. */
  deeds: Deed[];
  /** True if it brought a defeat on this tick. */
  felled: boolean;
}

/** Judges the play of a match as it goes, and keeps the best moment so far. */
export class Judge {
  private readonly runs = new Map<number, Run>();
  best: Moment | null = null;

  constructor(readonly tickRate = 60) {}

  reset(): void {
    this.runs.clear();
    this.best = null;
  }

  /**
   * Takes one tick's events. `credit` names the seat a unit's deeds count for, and `hero` says whether a unit is
   * a hero (a defeat of a skeleton or a dummy counts for nothing). Returns the moments judged on this tick that
   * beat the best so far, the newest last, so the caller can keep the stretch while it is still recorded.
   */
  see(events: readonly SimEvent[], tick: number, credit: (unit: number | null) => Credit | undefined, hero: (unit: number) => boolean): Moment[] {
    for (const ev of events) {
      switch (ev.type) {
        case 'death': {
          if (!hero(ev.unit)) break;
          const by = credit(ev.killer), fallen = credit(ev.unit);
          if (!by || !fallen || by.team === fallen.team) break;
          this.deed(by, tick, { defeat: true, fallen: ev.unit });
          break;
        }
        case 'damage': {
          const by = credit(ev.source), to = credit(ev.target);
          if (by && to && by.team !== to.team && hero(ev.target) && ev.amount > 0) this.deed(by, tick, { harm: ev.amount });
          // Harm a friend's shield took for them.
          for (const soak of ev.soaked ?? []) {
            const keeper = credit(soak.source);
            if (keeper && to && keeper.team === to.team && soak.amount > 0) this.deed(keeper, tick, { shielding: soak.amount });
          }
          break;
        }
        case 'heal': {
          const by = credit(ev.source), to = credit(ev.target);
          if (by && to && by.team === to.team && by.seat !== to.seat && ev.amount > 0) this.deed(by, tick, { healing: ev.amount });
          break;
        }
        case 'burst': {
          // A hero's own blow or cry: a totem's or a thrall's steady pulse is not one.
          const by = ev.hits >= 2 ? credit(ev.unit) : undefined;
          if (by && by.unit === ev.unit) this.deed(by, tick, { crowd: ev.hits - 1, ability: ev.ability });
          break;
        }
        default:
          break;
      }
    }
    const done: Moment[] = [];
    for (const [seat, run] of this.runs) {
      // A defeat: the seconds up to it are judged now, with the whole tick seen.
      if (run.felled) {
        run.felled = false;
        this.weigh(this.stretch(run, tick), done);
      }
      if (tick - run.last <= MOMENTS.gap * this.tickRate) continue;
      // Gone quiet: the seconds up to its last deed.
      this.runs.delete(seat);
      this.weigh(this.stretch(run, run.last), done);
    }
    return done;
  }

  /** Keeps a moment that is worth showing and beats the best so far. */
  private weigh(moment: Moment, into: Moment[]): void {
    if (moment.score < MOMENTS.least || (this.best && moment.score <= this.best.score)) return;
    this.best = moment;
    into.push(moment);
  }

  /** Judges every run still going, as the match ends. Returns the moment that became the best, if one did. */
  close(): Moment | null {
    const won: Moment[] = [];
    for (const run of this.runs.values()) this.weigh(this.stretch(run, run.last), won);
    this.runs.clear();
    return won.at(-1) ?? null;
  }

  private deed(by: Credit, tick: number, d: { defeat?: boolean; fallen?: number; harm?: number; healing?: number; shielding?: number; crowd?: number; ability?: string }): void {
    let run = this.runs.get(by.seat);
    if (!run) {
      run = { seat: by.seat, unit: by.unit, mine: by.mine, first: tick, last: tick, deeds: [], felled: false };
      this.runs.set(by.seat, run);
    }
    run.last = tick;
    run.unit = by.unit;
    if (d.defeat) run.felled = true;
    // Deeds too old to be in any stretch still to be judged are let go.
    const oldest = tick - MOMENTS.longest * this.tickRate;
    while (run.deeds.length > 0 && run.deeds[0]!.tick < oldest) run.deeds.shift();
    const harm = d.harm ?? 0, healing = d.healing ?? 0, shielding = d.shielding ?? 0;
    const points = harm * MOMENTS.harm + healing * MOMENTS.healing + shielding * MOMENTS.shielding;
    run.deeds.push({ tick, points, crowd: d.crowd ?? 0, ability: d.ability ?? '', defeat: d.defeat === true, fallen: d.fallen ?? null, harm, healing, shielding });
  }

  /** What the few seconds of a run up to `end` are worth. */
  private stretch(run: Run, end: number): Moment {
    const start = end - MOMENTS.longest * this.tickRate;
    let score = 0, defeats = 0, harm = 0, healing = 0, shielding = 0, first = -1, firstDefeat = -1, lastDefeat = -1;
    let victim: number | null = null;
    const crowds = new Map<string, number>();
    for (const deed of run.deeds) {
      if (deed.tick < start || deed.tick > end) continue;
      if (first < 0) first = deed.tick;
      score += deed.points;
      if (deed.crowd > 0) crowds.set(deed.ability, Math.max(crowds.get(deed.ability) ?? 0, deed.crowd));
      harm += deed.harm;
      healing += deed.healing;
      shielding += deed.shielding;
      if (deed.defeat) {
        score += MOMENTS.defeat + MOMENTS.climb * defeats;
        defeats++;
        if (firstDefeat < 0) firstDefeat = deed.tick;
        lastDefeat = deed.tick;
        victim = deed.fallen;
      }
    }
    for (const crowd of crowds.values()) score += crowd * MOMENTS.crowd;
    if (run.mine) score *= MOMENTS.own;
    return {
      seat: run.seat,
      unit: run.unit,
      from: first - Math.round(MOMENTS.lead * this.tickRate),
      to: end + Math.round(MOMENTS.tail * this.tickRate),
      peak: lastDefeat >= 0 ? lastDefeat : end,
      victim,
      score,
      defeats,
      harm,
      healing,
      shielding,
      span: lastDefeat >= 0 ? lastDefeat - firstDefeat : 0,
      mine: run.mine,
    };
  }
}

/** A few words on what a moment was, for the title over it. */
export const momentWords = (m: Pick<Moment, 'defeats' | 'harm' | 'healing' | 'shielding' | 'span'>, tickRate = 60): string => {
  const n = (x: number): string => Math.round(x).toLocaleString('en-GB');
  if (m.defeats >= 2) {
    const seconds = Math.max(1, Math.ceil(m.span / tickRate));
    return `${m.defeats} defeats in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  }
  if (m.healing >= 500 && m.healing >= m.harm) return m.defeats === 1 ? `A defeat and ${n(m.healing)} healing` : `${n(m.healing)} healing`;
  if (m.shielding >= 500 && m.shielding >= m.harm) return m.defeats === 1 ? `A defeat and ${n(m.shielding)} harm turned aside` : `${n(m.shielding)} harm turned aside`;
  if (m.defeats === 1) return `A defeat, with ${n(m.harm)} harm done`;
  return `${n(m.harm)} harm done`;
};
