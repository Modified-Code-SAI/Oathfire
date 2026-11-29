// How each piece of state travels to players other than its owner.
//
// A player's own hero is always sent exactly, because their game re-runs the
// rules from it. Everyone else's state is only drawn, so it can be rounded to
// save data, and private bookkeeping can be left out.
//
// Anything not listed here is sent exactly to everyone. So a new field added by
// the rules always arrives; listing it here later only makes it cheaper.

export interface Policy {
  /** Never sent to anyone. */
  skip?: boolean;
  /** Sent only to the player who controls this unit. */
  ownerOnly?: boolean;
  /** For other players, rounded to this many steps per unit (512 is about 2 mm). */
  quant?: number;
}

const NONE: Policy = {};

const RULES: Record<string, Record<string, Policy>> = {
  units: {
    id: { skip: true }, // Carried once in the entry's header.
    prevPos: { skip: true }, // Rebuilt on arrival.
    pos: { quant: 512 },
    vel: { quant: 32 },
    yaw: { quant: 512 },
    pitch: { quant: 512 },
    lastControlTick: { ownerOnly: true },
    controlChain: { ownerOnly: true },
    'hero.spawn': { ownerOnly: true },
    'hero.lastButtons': { ownerOnly: true },
    'hero.jumpBuffer': { ownerOnly: true },
    'hero.coyote': { ownerOnly: true },
    'hero.cooldown': { ownerOnly: true },
    'hero.cooldownMax': { ownerOnly: true },
    'hero.buffer': { ownerOnly: true },
    'hero.fireTimer': { ownerOnly: true },
    'hero.charge': { quant: 64 },
    'hero.ult': { quant: 1 },
    'hero.targetPos': { quant: 64 },
    'dummy.railT': { ownerOnly: true },
  },
  projectiles: {
    id: { skip: true },
    prevPos: { skip: true },
    pos: { quant: 256 },
    dir: { quant: 16384 },
  },
  strikes: {
    id: { skip: true },
    pos: { quant: 256 },
  },
};

const FALLBACK: Record<string, Policy> = {
  id: { skip: true },
  prevPos: { skip: true },
};

/**
 * The policy for one value, found by its path inside an entry (for example
 * `['hero', 'cooldown', 'q']`). A rule on a parent covers everything under it.
 */
export const policyFor = (list: string, path: readonly string[]): Policy => {
  const rules = RULES[list] ?? FALLBACK;
  let key = '';
  for (let i = 0; i < path.length; i++) {
    key = i === 0 ? path[0]! : `${key}.${path[i]}`;
    const found = rules[key];
    if (found) return found;
  }
  return NONE;
};

/** Top-level keys left alone when a player's game is put back in step with the server. */
export const KEPT_ON_RESTORE: ReadonlySet<string> = new Set(['id', 'prevPos']);
