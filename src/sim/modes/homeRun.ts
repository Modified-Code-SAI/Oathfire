// Swift Steed (Spawn Mount): Paladins-inspired mount out of spawn at match start, round start, and respawn.
//
// Grants steady mounted riding speed (`1.65x`) across the arena until the champion attacks, casts an ability,
// takes damage, or dismounts — never abruptly stripping the mount just because an enemy happens to be behind a wall.

import type { Sim } from '../sim';
import type { SimEvent, Unit } from '../types';
import type { V3 } from '../vec';

export const HOME_RUN = {
  /** Mounted speed multiplier relative to a champion's base walk speed. */
  speed: 1.65,
  /** Maximum mount duration in seconds before naturally expiring. */
  seconds: 24,
  /** Legacy fields kept for API compatibility. */
  enemyNear: 0,
  objectiveNear: 0,
} as const;

const ABILITY = 'homeRun';

/** Mounts heroes who respawned this tick and dismounts anyone who dealt or took damage. */
export const stepHomeRun = (sim: Sim, events: readonly SimEvent[], _objective: V3 | null): void => {
  for (const ev of events) {
    if (ev.type === 'respawn') {
      const u = sim.unit(ev.unit);
      if (u) giveHomeRun(sim, u);
    } else if (ev.type === 'damage') {
      for (const id of [ev.source, ev.target]) {
        const u = sim.unit(id);
        if (u?.hero) end(sim, u);
      }
    }
  }
};

/** Mounts hero `u` onto their Swift Steed when spawning or resetting for a round. */
export const giveHomeRun = (sim: Sim, u: Unit): void => {
  if (u.hero && u.alive) sim.addEffect(u, 'haste', u, ABILITY, HOME_RUN.seconds, HOME_RUN.speed);
};

/**
 * Dismounts hero `u` immediately (called when firing/casting an ability or manually dismounting).
 * Kept exported as `dismountHero` alongside `arriveHome` compatibility stub.
 */
export const dismountHero = (sim: Sim, u: Unit): void => {
  end(sim, u);
};

/** Compatibility hook — Swift Steed now stays mounted until the champion attacks, casts, or takes damage. */
export const arriveHome = (_sim: Sim, _u: Unit, _objective: V3 | null): void => {
  // Intentionally no-op: Paladins mounts remain active until combat action or damage taken.
};

/** Mounts every living hero at match start or new round start. */
export const startHomeRun = (sim: Sim): void => {
  for (const u of sim.units) if (u.hero && u.alive) sim.addEffect(u, 'haste', u, ABILITY, HOME_RUN.seconds, HOME_RUN.speed);
};

/** True while hero `u` is currently riding their Swift Steed mount. */
export const running = (u: Unit): boolean => u.effects.some((e) => e.ability === ABILITY && e.kind === 'haste');

const end = (sim: Sim, u: Unit): void => {
  if (running(u)) sim.removeEffects(u, ABILITY, 'haste');
};
