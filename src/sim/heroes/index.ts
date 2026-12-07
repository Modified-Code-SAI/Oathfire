// Hero rules. Each hero is a small script built from the shared helpers on Sim
// (projectiles, beams, area damage, shields, barriers, zones, summons, roots,
// dashes, blinks, delayed strikes), with every number read from data.ts.

import type { Build, HeroId, HeroNumbers } from '../data';
import type { Sim } from '../sim';
import type { Barrier, CooldownSlot, Dash, InputCmd, Projectile, Strike, Unit, Zone } from '../types';
import type { V3 } from '../vec';
import { cleric } from './cleric';
import { druid } from './druid';
import { necromancer } from './necromancer';
import { pyromancer } from './pyromancer';
import { rogue } from './rogue';
import { shaman } from './shaman';
import { templar } from './templar';
import { warrior } from './warrior';

export interface HeroLogic {
  numbers: HeroNumbers;
  /** Cooldown lengths in seconds for the standard build, as shown on the HUD. */
  cooldowns: Record<CooldownSlot, number>;
  /** Cooldown lengths for a build, for a hero whose forms do not all wait the same. */
  cooldownsFor?(build: Readonly<Build>): Record<CooldownSlot, number>;
  /** A fresh copy of the state this hero's kit keeps between ticks. Plain data only. */
  createKit?(): object;
  /** Runs once a tick for a living hero, before movement. Cooldown timers have already counted down. */
  tick(sim: Sim, u: Unit, cmd: InputCmd): void;
  /** Multiplier on walking speed from the hero's own kit, such as the slow while charging a shot. */
  moveSpeedFactor(u: Unit): number;
  /** How many uses a build's buttons hold, for a hero with a button that holds more than one. Buttons left out hold one. */
  chargesFor?(build: Readonly<Build>): Partial<Record<CooldownSlot, number>>;
  /** Multiplier on jump height from the hero's own kit. */
  jumpFactor?(u: Unit): number;
  /** How many more times the hero can jump before landing, once already in the air. Nobody can unless their kit says so. */
  airJumps?(u: Unit): number;
  /**
   * One of the hero's projectiles hit a unit, or stopped on the map or a barrier (`hitUnit` null). `hitBarrier` is
   * the enemy barrier that stopped the shot, already hurt by it, if one did. Each hero tells the screen of it
   * (`impact`) from in here, and the rules world does not do it for them: online, an event is put down to whoever's
   * rules were running when it was made (`NetSim.wrap`), so told from outside, a thrall's shot would be put down
   * to its master.
   */
  onProjectileHit(sim: Sim, p: Projectile, at: V3, normal: V3, hitUnit: Unit | null, hitBarrier: Barrier | null): void;
  /** One of the hero's projectiles ended without hitting anything: its time ran out, it came home, or it had no home left to fly to. */
  onProjectileEnd?(sim: Sim, p: Projectile, reason: 'expired' | 'caught' | 'lost'): void;
  onStrikeLand(sim: Sim, s: Strike): void;
  /** The hero dealt damage to `target`. The place to fill the ultimate. */
  onDamageDealt(sim: Sim, u: Unit, amount: number, ability: string, target: Unit): void;
  /** The hero restored health to `target`. */
  onHealDone?(sim: Sim, u: Unit, amount: number, ability: string, target: Unit): void;
  /** One of the hero's zones pulsed. */
  onZonePulse?(sim: Sim, zone: Zone): void;
  /** Runs once a tick for each living summon the hero owns. */
  tickSummon?(sim: Sim, summon: Unit): void;
  /** One of the hero's barriers went away. */
  onBarrierEnd?(sim: Sim, barrier: Barrier, reason: 'expired' | 'broken' | 'dropped'): void;
  /** A dash ended, on its own or against something. */
  onDashEnd?(sim: Sim, u: Unit, dash: Dash, reason: 'done' | 'blocked'): void;
  /** The hero touched the ground after being in the air. */
  onLand?(sim: Sim, u: Unit, fallSpeed: number): void;
  /** The hero was stunned or defeated: drop whatever was being charged, channelled or aimed. */
  onInterrupt?(sim: Sim, u: Unit): void;
  onDeath?(sim: Sim, u: Unit): void;
  onRespawn?(sim: Sim, u: Unit): void;
  /** The hero landed the blow that defeated `victim`. */
  onKill?(sim: Sim, u: Unit, victim: Unit): void;
}

export const HEROES: Record<HeroId, HeroLogic> = {
  warrior,
  templar,
  pyromancer,
  necromancer,
  rogue,
  druid,
  cleric,
  shaman,
};
