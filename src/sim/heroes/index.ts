// Hero rules. Each hero is a small script built from the shared helpers on Sim
// (projectiles, beams, area damage, roots, blinks, delayed strikes), with every
// number read from data.ts.

import type { HeroNumbers } from '../data';
import type { Sim } from '../sim';
import type { CooldownSlot, InputCmd, Projectile, Strike, Unit } from '../types';
import type { V3 } from '../vec';
import { pyromancer } from './pyromancer';

export interface HeroLogic {
  numbers: HeroNumbers;
  /** Cooldown lengths in seconds. */
  cooldowns: Record<CooldownSlot, number>;
  /** Runs once a tick for a living hero, before movement. */
  tick(sim: Sim, u: Unit, cmd: InputCmd): void;
  /** Multiplier on walking speed, for slows such as charging a shot. */
  moveSpeedFactor(u: Unit): number;
  onProjectileHit(sim: Sim, p: Projectile, at: V3, normal: V3, hitUnit: Unit | null): void;
  onStrikeLand(sim: Sim, s: Strike): void;
  onDamageDealt(sim: Sim, u: Unit, amount: number, ability: string): void;
}

export const HEROES: Record<string, HeroLogic> = {
  pyromancer,
};
