// Who did what in a match, for the scoreboard: defeats, assists, falls, damage, healing and shielding.
//
// A match played in the browser and a match on the server count the same way, from the rules' own events,
// so the board reads the same in both. Work done by a summoned unit counts for the hero who summoned it.

import { DRAUGHT_ABILITY, TICK_RATE } from './data';
import { OOC_REGEN } from './oocRegen';
import type { SimEvent } from './types';

/** What one hero has done in the match being played. */
export interface Tally {
  /** Heroes of the other team this hero finished off. */
  defeats: number;
  /** Defeats this hero helped with, without landing the last blow. */
  assists: number;
  /** Times this hero has fallen. */
  falls: number;
  /** Damage done to heroes of the other team, shields included. */
  damage: number;
  /** Health given back to heroes of this hero's own team, themselves included. */
  healing: number;
  /** Damage soaked by the shields this hero put on their own team, themselves included. */
  shielded: number;
}

/** The tally's numbers in the order they travel and are shown. */
export const TALLY_KEYS = ['defeats', 'assists', 'falls', 'damage', 'healing', 'shielded'] as const satisfies readonly (keyof Tally)[];

export const SCORING = {
  /**
   * Seconds before a defeat in which helping counts as an assist: hurting the hero who fell, or healing or
   * shielding the one who defeated them. Whoever lands the defeat gets that, not an assist as well.
   */
  assistWindow: 8,
} as const;

export const emptyTally = (): Tally => ({ defeats: 0, assists: 0, falls: 0, damage: 0, healing: 0, shielded: 0 });

export const clearTally = (t: Tally): void => {
  for (const key of TALLY_KEYS) t[key] = 0;
};

/** The tally as numbers in `TALLY_KEYS` order, whole. */
export const packTally = (t: Tally): number[] => TALLY_KEYS.map((key) => Math.round(t[key]));

/** Fills a tally from numbers in `TALLY_KEYS` order. Numbers left out (from an older server) count as 0. */
export const unpackTally = (into: Tally, packed: readonly number[]): void => {
  TALLY_KEYS.forEach((key, i) => {
    const n = packed[i];
    into[key] = typeof n === 'number' && Number.isFinite(n) ? n : 0;
  });
};

/** A hero that is counted: their tally, and their team. */
export interface Counted extends Tally {
  team: number;
}

/** A hero who fell this tick, and the one credited with the defeat, if anyone was. */
export interface Fall<S> {
  fallen: S;
  by: S | undefined;
  assisted?: readonly S[];
}

/** Keeps every hero's tally from the rules' events, tick by tick. */
export class Scorekeeper<S extends Counted> {
  /** For each hero: who of the other team hurt them, and the last tick they did. */
  private readonly hurt = new Map<S, Map<S, number>>();
  /** For each hero: who of their own team healed or shielded them, and the last tick they did. */
  private readonly helped = new Map<S, Map<S, number>>();
  private readonly window = SCORING.assistWindow * TICK_RATE;

  /**
   * @param seatOf the hero a unit is, if it is one.
   * @param creditTo the hero to credit for what a unit did: the unit itself, or whoever summoned it.
   */
  constructor(
    private readonly seatOf: (unit: number) => S | undefined,
    private readonly creditTo: (unit: number | null) => S | undefined,
  ) {}

  /** Counts one tick's events, which happened on `tick`. Returns the heroes who fell, in order. */
  take(events: Iterable<SimEvent>, tick: number): Fall<S>[] {
    const falls: Fall<S>[] = [];
    for (const ev of events) {
      switch (ev.type) {
        case 'damage': {
          const target = this.seatOf(ev.target);
          const by = this.creditTo(ev.source);
          if (target && by && by.team !== target.team) {
            by.damage += ev.amount;
            this.mark(this.hurt, target, by, tick);
          }
          if (target && ev.soaked) {
            for (const s of ev.soaked) {
              const giver = this.creditTo(s.source);
              if (giver && giver.team === target.team) giver.shielded += s.amount;
            }
          }
          break;
        }
        case 'heal': {
          // A draught off the map or passive Out-of-Combat regen is nobody's healing stat.
          if (ev.ability === DRAUGHT_ABILITY || ev.ability === OOC_REGEN.ability) break;
          const target = this.seatOf(ev.target);
          const by = this.creditTo(ev.source);
          if (target && by && by.team === target.team) {
            by.healing += ev.amount;
            if (by !== target) this.mark(this.helped, target, by, tick);
          }
          break;
        }
        case 'shield': {
          // Shields count toward the tally as they soak damage, above. Giving one is help all the same.
          const target = this.seatOf(ev.target);
          const by = this.creditTo(ev.source);
          if (target && by && by !== target && by.team === target.team) this.mark(this.helped, target, by, tick);
          break;
        }
        case 'death': {
          const fallen = this.seatOf(ev.unit);
          if (!fallen) break;
          fallen.falls++;
          const credited = this.creditTo(ev.killer);
          const by = credited && credited.team !== fallen.team ? credited : undefined;
          if (by) by.defeats++;
          const assisted = new Set<S>();
          for (const [who, at] of this.hurt.get(fallen) ?? []) {
            if (who !== by && tick - at <= this.window) assisted.add(who);
          }
          if (by) {
            for (const [who, at] of this.helped.get(by) ?? []) {
              if (who !== by && tick - at <= this.window) assisted.add(who);
            }
          }
          for (const who of assisted) who.assists++;
          this.hurt.delete(fallen);
          this.helped.delete(fallen);
          falls.push({ fallen, by, assisted: [...assisted] });
          break;
        }
        default:
          break;
      }
    }
    return falls;
  }

  /** Forgets who helped whom, for a new match. The tallies themselves are cleared by their owner. */
  reset(): void {
    this.hurt.clear();
    this.helped.clear();
  }

  private mark(book: Map<S, Map<S, number>>, about: S, by: S, tick: number): void {
    let entry = book.get(about);
    if (!entry) {
      entry = new Map();
      book.set(about, entry);
    }
    entry.set(by, tick);
  }
}
