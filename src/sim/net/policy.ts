// How each piece of state travels to players other than its owner.
//
// A player's own hero is always sent exactly, because their game re-runs the
// rules from it. Everyone else's state is only drawn, so it can be rounded to
// save data, and private bookkeeping can be left out.
//
// Anything not listed here is sent exactly to everyone. So a new field added by
// the rules always arrives; listing it here later only makes it cheaper.

import { isOpaque, statesEqual } from './state';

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
    lastDamagedTick: { ownerOnly: true },
    lastCombatTick: { ownerOnly: true },
    'hero.spawn': { ownerOnly: true },
    'hero.lastButtons': { ownerOnly: true },
    'hero.jumpBuffer': { ownerOnly: true },
    'hero.coyote': { ownerOnly: true },
    'hero.airJumps': { ownerOnly: true },
    'hero.charges': { ownerOnly: true },
    'hero.chargesMax': { ownerOnly: true },
    'hero.recharge': { ownerOnly: true },
    'hero.cooldown': { ownerOnly: true },
    'hero.cooldownMax': { ownerOnly: true },
    'hero.buffer': { ownerOnly: true },
    'hero.fireTimer': { ownerOnly: true },
    'hero.dash': { ownerOnly: true },
    'hero.climb': { ownerOnly: true },
    'hero.lip': { ownerOnly: true },
    'hero.airLock': { ownerOnly: true },
    'hero.ultLocked': { ownerOnly: true },
    // A hero's private workings. What others need for drawing is in `stance` and `gauge`.
    'hero.kit': { ownerOnly: true },
    'hero.charge': { quant: 64 },
    'hero.gauge': { quant: 128 },
    'hero.ult': { quant: 1 },
    'hero.targetPos': { quant: 64 },
    'dummy.railT': { ownerOnly: true },
    // Where a dummy stands and the rail it rides never change, so they cost a few bytes once. The game needs them to
    // stand the dummy's model on its trolley, in free play online.
    'dummy.lastHurtTick': { ownerOnly: true },
    'dummy.lastMendTick': { ownerOnly: true },
    // A summon's next act is sent to everyone: a player's game runs the pulses of others' totems that change speed
    // on its own hero, on the same ticks as the server (`SPEED_TOTEMS` in src/client/net/predict.ts).
  },
  projectiles: {
    id: { skip: true },
    prevPos: { skip: true },
    pos: { quant: 256 },
    dir: { quant: 16384 },
    speed: { quant: 64 },
    origin: { quant: 64 },
  },
  strikes: {
    id: { skip: true },
    pos: { quant: 256 },
  },
  zones: {
    id: { skip: true },
    pos: { quant: 256 },
  },
  barriers: {
    id: { skip: true },
    pos: { quant: 256 },
    yaw: { quant: 512 },
  },
  // The objective of an online match (`objective.ts`). The cart's place is only drawn; its `along` is
  // what a player's game stands it by, and is sent exactly.
  objectives: {
    id: { skip: true },
    prevPos: { skip: true },
    pos: { quant: 512 },
    yaw: { quant: 512 },
    pitch: { quant: 512 },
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

/**
 * How far a rounded number in a player's own game may sit from the server's
 * rounded word and still agree, in rounding steps. More than one step, because
 * a thing taken over from the server starts from rounded numbers and drifts a
 * little as it flies. Everything not rounded (health, timers, what it has hit)
 * must match exactly.
 */
const ROUNDING_SLACK = 16;

/**
 * True if `mine`, a thing in a player's own game, agrees with `sent`, the
 * server's word on the same thing. Only what the server sends is compared.
 */
export const matchesSent = (list: string, mine: unknown, sent: unknown, path: string[] = []): boolean => {
  if (sent === null || typeof sent !== 'object' || Array.isArray(sent) || sent instanceof Set || sent instanceof Map) {
    if (typeof sent === 'number' && typeof mine === 'number') {
      const quant = policyFor(list, path).quant ?? 0;
      return quant > 0 ? Math.abs(mine - sent) <= ROUNDING_SLACK / quant : statesEqual(mine, sent, 1e-9);
    }
    return statesEqual(mine, sent, 1e-9);
  }
  if (mine === null || typeof mine !== 'object') return false;
  const a = mine as Record<string, unknown>;
  const b = sent as Record<string, unknown>;
  for (const key in b) {
    if (path.length === 0 && KEPT_ON_RESTORE.has(key)) continue;
    path.push(key);
    const same = matchesSent(list, a[key], b[key], path);
    path.pop();
    if (!same) return false;
  }
  for (const key in a) {
    if (key in b || a[key] === undefined || isOpaque(a[key])) continue;
    if (path.length === 0 && KEPT_ON_RESTORE.has(key)) continue;
    path.push(key);
    const policy = policyFor(list, path);
    path.pop();
    // Something the server never sends cannot be checked; anything else the server would have sent.
    if (!policy.skip && !policy.ownerOnly) return false;
  }
  return true;
};
