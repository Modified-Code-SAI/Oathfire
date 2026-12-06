// Your oath burns: a meter beside each hero's portrait that fills as they play well, and sets them alight at
// the top. Defeats, assists, damage done to the enemy, healing and shields given, and time spent at the thing
// fought over (the shrine, the cart, a ring, a signal fire) all feed it. Left idle it cools; a fall puts the
// fire out and leaves only embers. While it burns, the hero's portrait and the hero themselves are wreathed in
// flame in their own colours, for everyone to see, and the announcer calls it.
//
// It is only for show: it changes nothing in the rules. Every hero's meter is kept here in the browser from what
// the screen already knows, each hero's tally (src/sim/tally.ts, sent by the match server about once a second
// online) and where they stand, so the same meters are kept in a match against bots and online, with nothing
// new sent over the wire.

import { standsAt } from '../../sim/modes/heroes';
import { EMBER_RUN } from '../../sim/modes/emberRun';
import type { ObjectiveView } from '../../sim/modes/types';
import { type Tally, TALLY_KEYS } from '../../sim/tally';
import type { Unit } from '../../sim/types';

export const OATH = {
  /** A full meter: the oath catches fire. */
  full: 100,
  /** Points for each hero of the other team defeated, and for each defeat helped with. */
  defeat: 15,
  assist: 6,
  /**
   * Points for each point of damage done to the enemy, of health given back, and of damage a given shield soaked.
   * Set so that each role fills it about as fast in bot matches: a striker's damage, a mender's healing.
   */
  damage: 1 / 250,
  healing: 1 / 300,
  shielded: 1 / 150,
  /** Points a second while at the thing fought over, and while the other team is at it too. */
  objective: 1,
  contested: 2,
  /** Seconds after the last point gained before the meter starts to cool. */
  quiet: 2,
  /**
   * The share of the meter lost each second it cools: the hotter, the quicker. A hero playing as well as most
   * settles about two thirds full, so it takes a run of play better than that to set it alight, and a lit oath
   * left alone goes out after about twenty-five seconds.
   */
  cool: 1 / 30,
  /** Once alight, the oath burns on until the meter has cooled below this. */
  outBelow: 45,
  /** The share of the meter a fall leaves, as embers. */
  keptOnFall: 0.25,
} as const;

/** What the meters need to know of a hero: who they are and what they have done. */
export interface Sworn extends Tally {
  index: number;
  team: number;
  hero: string;
  unit: Pick<Unit, 'id' | 'alive'>;
}

/** One hero's oath. */
export interface OathState {
  /** How full the meter is, 0 to `OATH.full`. */
  meter: number;
  /** True while it burns. */
  lit: boolean;
  /** Seconds since the meter last rose. */
  quiet: number;
  /** Times the oath has caught fire this match, seconds it has burned all told, and the longest it has burned at once. */
  times: number;
  burned: number;
  longest: number;
  /** Seconds it has burned this time. */
  now: number;
}

/** Something that happened to an oath this frame. */
export type OathNews =
  /** A hero's oath caught fire. `again` when it has burned before this match. */
  | { type: 'lit'; seat: number; again: boolean }
  /** A hero's oath went out: they fell, or let it cool. */
  | { type: 'out'; seat: number; fell: boolean };

/** Where a hero stands as the meters see it: away from the objective (0), at it (1), or at it while it is fought over (2). */
export type Presence = 0 | 1 | 2;

/**
 * Whether a hero stands at what an objective mode is fought over, as its rules count them (on its level, within
 * its reach), and whether the other team is at it too. Nothing between rounds.
 */
export const presence = (view: ObjectiveView | null, u: Unit): Presence => {
  if (!view || view.winner !== null || view.phase === 'rest') return 0;
  if (view.fires) {
    for (const f of view.fires) if (standsAt(u, f.pos, f.radius)) return f.contested ? 2 : 1;
    return 0;
  }
  const cart = view.cart;
  if (view.phase === 'march' && cart) return standsAt(u, cart.pos, EMBER_RUN.cartReach) ? (cart.blocked && cart.pushers > 0 ? 2 : 1) : 0;
  const ring = view.ring;
  if (ring) return standsAt(u, ring.pos, ring.radius) ? (ring.contested ? 2 : 1) : 0;
  return 0;
};

const blank = (): OathState => ({ meter: 0, lit: false, quiet: 0, times: 0, burned: 0, longest: 0, now: 0 });

/** Every hero's oath in the match being played, by seat. */
export class Oaths {
  private readonly states = new Map<number, OathState>();
  /** What each seat's tally was when last looked at, and the hero it was for: a seat whose hero changes starts again. */
  private readonly seen = new Map<number, { hero: string; tally: Tally }>();

  /** A hero's oath, or an empty one for a seat not yet seen. */
  of(seat: number): Readonly<OathState> {
    return this.states.get(seat) ?? EMPTY;
  }

  /** True while a hero's oath burns. */
  lit(seat: number): boolean {
    return this.states.get(seat)?.lit ?? false;
  }

  /** Forgets every oath: a new match. */
  reset(): void {
    this.states.clear();
    this.seen.clear();
  }

  /**
   * A hero has fallen, told the moment it happens: their fire goes out. The fall is counted, so that the tally
   * catching up with it later (online it comes up to a second after) does not put it out twice.
   */
  fell(s: Sworn): OathNews | null {
    const state = this.state(s);
    const seen = this.seen.get(s.index);
    if (seen) seen.tally.falls++;
    return this.douse(s.index, state);
  }

  /**
   * Moves every oath on by `dt` seconds. `at` says where each hero stands; `playing` is false while the match
   * stands still (its opening, the end), when nothing rises or cools. Returns what caught fire and went out.
   */
  step<S extends Sworn>(dt: number, seats: readonly S[], at: (s: S) => Presence, playing: boolean): OathNews[] {
    const news: OathNews[] = [];
    for (const s of seats) {
      const state = this.state(s);
      const seen = this.seen.get(s.index)!;
      const was = seen.tally;
      // A tally that went back is a new match on the same seats: it is taken as it now stands. (Falls alone run
      // ahead of the tally for a moment online, told as they happen.)
      if (TALLY_KEYS.some((key) => key !== 'falls' && s[key] < was[key])) for (const key of TALLY_KEYS) was[key] = s[key];
      // Falls the tally knows of that were not told as they happened.
      while (s.falls > was.falls) {
        was.falls++;
        const out = this.douse(s.index, state);
        if (out) news.push(out);
      }
      let gain = 0;
      const more = (key: Exclude<keyof Tally, 'falls'>): number => Math.max(0, s[key] - was[key]);
      gain += more('defeats') * OATH.defeat + more('assists') * OATH.assist;
      gain += more('damage') * OATH.damage + more('healing') * OATH.healing + more('shielded') * OATH.shielded;
      for (const key of TALLY_KEYS) if (key !== 'falls') was[key] = s[key];
      if (!playing) continue;
      if (s.unit.alive) {
        const where = at(s);
        gain += (where === 2 ? OATH.contested : where === 1 ? OATH.objective : 0) * dt;
      }
      if (gain > 0) {
        state.meter = Math.min(OATH.full, state.meter + gain);
        state.quiet = 0;
      } else {
        state.quiet += dt;
        if (state.quiet > OATH.quiet) state.meter *= Math.exp(-OATH.cool * dt);
      }
      if (state.lit) {
        state.now += dt;
        state.burned += dt;
        state.longest = Math.max(state.longest, state.now);
        if (state.meter < OATH.outBelow) {
          state.lit = false;
          news.push({ type: 'out', seat: s.index, fell: false });
        }
      } else if (state.meter >= OATH.full && s.unit.alive) {
        state.lit = true;
        state.now = 0;
        news.push({ type: 'lit', seat: s.index, again: state.times > 0 });
        state.times++;
      }
    }
    return news;
  }

  /** A seat's oath, made the first time it is seen, with what it had done by then taken as already counted. */
  private state(s: Sworn): OathState {
    const seen = this.seen.get(s.index);
    let state = this.states.get(s.index);
    if (!seen || seen.hero !== s.hero || !state) {
      const tally = {} as Tally;
      for (const key of TALLY_KEYS) tally[key] = s[key];
      this.seen.set(s.index, { hero: s.hero, tally });
      state = blank();
      this.states.set(s.index, state);
    }
    return state;
  }

  /** Puts out a hero's fire and leaves its embers. */
  private douse(seat: number, state: OathState): OathNews | null {
    state.meter *= OATH.keptOnFall;
    state.quiet = 0;
    if (!state.lit) return null;
    state.lit = false;
    return { type: 'out', seat, fell: true };
  }
}

const EMPTY: Readonly<OathState> = blank();
