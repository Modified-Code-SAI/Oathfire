// Out-of-Combat (OOC) Health Regeneration — Paladins-inspired tactical reset.
//
// Pure deterministic simulation helpers: zero DOM or renderer dependencies.
// Heroes who avoid taking damage, dealing damage, or attacking for `delaySeconds`
// begin rapidly regenerating health until combat resumes or they reach full HP.

import { TICK_RATE, ticks } from './data';

export const OOC_REGEN = {
  /** Seconds without taking damage, dealing damage, or firing before regeneration starts. */
  delaySeconds: 5.0,
  /** Fraction of maxHp restored per second once out of combat (12.5%/s = full heal in 8s). */
  ratePerSecond: 0.125,
  /** Number of discrete heal ticks per second (4 Hz = every 15 sim ticks). */
  pulsesPerSecond: 4,
  /** Ability tag recorded on emitted heal events. */
  ability: 'oocRegen',
} as const;

export const OOC_DELAY_TICKS = ticks(OOC_REGEN.delaySeconds);
export const OOC_PULSE_INTERVAL = Math.max(1, Math.round(TICK_RATE / OOC_REGEN.pulsesPerSecond));

/** True when a hero is eligible for out-of-combat health regeneration on `tick`. */
export const isOutOfCombat = (tick: number, lastCombatTick: number, lastDamagedTick: number): boolean => {
  const latest = Math.max(lastCombatTick, lastDamagedTick);
  return tick - latest >= OOC_DELAY_TICKS;
};

/** Whole HP restored by a single out-of-combat regeneration pulse. */
export const oocPulseHeal = (maxHp: number): number =>
  Math.max(1, Math.round((maxHp * OOC_REGEN.ratePerSecond) / OOC_REGEN.pulsesPerSecond));
