// The one place the netcode reaches past the public surface of the rules.
//
// Two things need it, and both fail loudly here if the rules change shape:
//
// 1. Ids. A thing a player's game makes ahead of the server (a bolt, a shield,
//    a zone) must get the very id the server gives it, or the two could never
//    be matched up. The rules hand out ids from one private counter, so each
//    hero is given a range of ids of its own, and the counter is pointed at
//    that range while that hero's rules run.
//
// 2. Stepping. A player's game holds stand-ins for everyone else: they can be
//    aimed at and hit, but only the match server moves them. The rules step
//    every unit in the world, so the stand-ins are fenced off.
//
// If the rules gain official ways to do these, switch to them here and nothing
// else changes.

import type { Sim } from '../sim';
import type { Unit } from '../types';

const COUNTER = 'nextId';

const bagOf = (sim: Sim): Record<string, unknown> => sim as unknown as Record<string, unknown>;

const counterBag = (sim: Sim): Record<string, unknown> => {
  const bag = bagOf(sim);
  if (typeof bag[COUNTER] !== 'number') {
    throw new Error(`The rules no longer keep their id counter in "${COUNTER}". Update src/sim/net/internals.ts.`);
  }
  return bag;
};

/** The id the next thing made by `sim` will get. */
export const nextIdOf = (sim: Sim): number => counterBag(sim)[COUNTER] as number;

export const setNextId = (sim: Sim, id: number): void => {
  counterBag(sim)[COUNTER] = id;
};

/** How many ids each hero has for the things it makes. They are reused once the count runs out. */
export const OWN_ID_SPAN = 65536;

/** The first id in the range belonging to the hero with unit id `hero`. Ids below one span are the match's own. */
export const ownIdBase = (hero: number): number => hero * OWN_ID_SPAN;

/** The steps the rules take for one unit at a time, by the names the rules give them. */
const UNIT_STEPS = ['stepEffects', 'stepHero', 'stepFallen', 'stepDummy', 'stepSummon', 'respawn'] as const;
/** The same, for steps that are handed a hero's state rather than its unit. */
const HERO_STEPS = ['tickHeroTimers'] as const;

/**
 * Makes `sim` step only the units `mine` accepts. Every other unit stays in
 * the world, to be seen and hit, and is otherwise left exactly as it is.
 */
export const stepOnly = (sim: Sim, mine: (u: Unit) => boolean): void => {
  const bag = bagOf(sim);
  const original = (name: string): ((...args: unknown[]) => unknown) => {
    const fn = bag[name];
    if (typeof fn !== 'function') {
      throw new Error(`The rules no longer step units with "${name}". Update src/sim/net/internals.ts.`);
    }
    return fn as (...args: unknown[]) => unknown;
  };
  for (const name of UNIT_STEPS) {
    const step = original(name);
    bag[name] = function (this: Sim, u: Unit, ...rest: unknown[]): unknown {
      return mine(u) ? step.call(this, u, ...rest) : undefined;
    };
  }
  for (const name of HERO_STEPS) {
    const step = original(name);
    bag[name] = function (this: Sim, hero: object, ...rest: unknown[]): unknown {
      for (const u of this.units) {
        if (u.hero === hero) return mine(u) ? step.call(this, hero, ...rest) : undefined;
      }
      return undefined;
    };
  }
};
