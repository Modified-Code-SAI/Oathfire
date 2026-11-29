// The one place the netcode reaches past the public surface of the rules.
//
// A player's game builds a small rules world holding just their own hero, and
// that hero must carry the same id it has on the match server. The rules hand
// out ids from a private counter, so this sets the counter. If the rules gain
// an official way to do this, switch to it here and nothing else changes.

import type { Sim } from '../sim';

const COUNTER = 'nextId';

const counterBag = (sim: Sim): Record<string, unknown> => {
  const bag = sim as unknown as Record<string, unknown>;
  if (typeof bag[COUNTER] !== 'number') {
    throw new Error(`The rules no longer keep their id counter in "${COUNTER}". Update src/sim/net/internals.ts.`);
  }
  return bag;
};

/** The id the next unit, projectile or strike made by `sim` will get. */
export const nextIdOf = (sim: Sim): number => counterBag(sim)[COUNTER] as number;

export const setNextId = (sim: Sim, id: number): void => {
  counterBag(sim)[COUNTER] = id;
};

/**
 * Ids at or above this belong to things a player's game made up ahead of the
 * server (its own bolt in flight, say). Server ids never get this high.
 */
export const PREDICTED_ID_BASE = 1_000_000_000;
