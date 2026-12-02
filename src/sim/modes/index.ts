// The objective modes, and how one is made for a map.

import type { MapDef } from '../map';
import type { Sim } from '../sim';
import { EmberRun } from './emberRun';
import { Stronghold } from './stronghold';
import type { Objective, ObjectiveMode } from './types';

export { AXLE, CART_SOLID, EMBER_RUN, EmberRun } from './emberRun';
export { HOME_RUN, running, startHomeRun, stepHomeRun } from './homeRun';
export { Road } from './road';
export { STRONGHOLD, Stronghold } from './stronghold';
export type { CartView, Objective, ObjectiveEvent, ObjectiveMode, ObjectiveView, Phase, RingView } from './types';

/**
 * The mode's rules for a match on `sim`. The map must be one built for objectives. `coin` is 0 or 1, for anything
 * the mode settles by a toss. `before` is the rules of the match played before this one on the same world, if
 * there was one: what it put in the world (the cart) is used again rather than made afresh.
 */
export const makeObjective = (mode: ObjectiveMode, sim: Sim, map: MapDef, coin = 0, before?: Objective): Objective => {
  if (!map.objective) throw new Error(`The map "${map.name}" has no shrine or cart road, so ${mode} cannot be played on it`);
  return mode === 'emberRun'
    ? new EmberRun(sim, map.objective, before instanceof EmberRun ? before.solid : undefined)
    : new Stronghold(sim, map.objective, coin);
};
