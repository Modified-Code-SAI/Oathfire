// Small pieces every hero's rules share: cooldowns, queued presses, how an
// ultimate fills, and a few ways of reading where a hero is pointing.

import { type AbilitySlot, type Build, type HeroId, type HeroNumbers, MOVE, formOf, ticks } from '../data';
import type { ProjectileSpec, Sim } from '../sim';
import { BTN, type CooldownSlot, type InputCmd, type ProjectileKind, type Unit } from '../types';
import { type V3, levelDir, normalize, v3 } from '../vec';

/**
 * The small readers every hero's rules begin with: the hero's own state, the form a build puts on a button (asked of
 * a build, or of the hero who carries it), and the waits of whichever forms a build puts on its three waiting buttons.
 * `numbers` is the hero's own table in data.ts, where every form of a waiting button has a cooldown.
 */
export const readers = <Kit>(hero: HeroId, numbers: object) => {
  const formIn = (build: Readonly<Build>, slot: AbilitySlot): string => formOf(hero, slot, build);
  const wait = (build: Readonly<Build>, slot: CooldownSlot): number => (numbers as Record<string, { cooldown: number }>)[formIn(build, slot)]!.cooldown;
  return {
    kitOf: (u: Unit): Kit => u.hero!.kit as Kit,
    formIn,
    form: (u: Unit, slot: AbilitySlot): string => formIn(u.hero!.build, slot),
    cooldownsFor: (build: Readonly<Build>): Record<CooldownSlot, number> => ({ alt: wait(build, 'alt'), q: wait(build, 'q'), f: wait(build, 'f') }),
  };
};

/**
 * Starts a cooldown at its full length, or at `seconds` if given. On a button that holds several charges it
 * spends one instead: the button stays ready while any is left, and the spent ones come back one at a time.
 */
export const startCooldown = (u: Unit, slot: CooldownSlot, seconds?: number): void => {
  const h = u.hero!;
  if (h.chargesMax[slot] > 1 && seconds === undefined) {
    h.charges[slot] = Math.max(0, h.charges[slot] - 1);
    if (h.recharge[slot] === 0) h.recharge[slot] = h.cooldownMax[slot];
    h.cooldown[slot] = h.charges[slot] > 0 ? 0 : h.recharge[slot];
    return;
  }
  h.cooldown[slot] = seconds === undefined ? h.cooldownMax[slot] : ticks(seconds);
};

/** The buttons that went down this tick. */
export const pressedNow = (u: Unit, cmd: InputCmd): number => cmd.buttons & ~u.hero!.lastButtons;

/**
 * Remembers a press of Q and F (and right mouse, if asked) for a moment, so an
 * ability pressed a hair before its cooldown ends still fires.
 */
export const queuePresses = (u: Unit, pressed: number, alt = false): void => {
  const h = u.hero!;
  const hold = ticks(MOVE.abilityBufferTime);
  if (pressed & BTN.Q) h.buffer.q = hold;
  if (pressed & BTN.F) h.buffer.f = hold;
  if (alt && pressed & BTN.ALT) h.buffer.alt = hold;
};

/** True once when a queued ability is off cooldown. It uses up the queued press. */
export const takeQueued = (u: Unit, slot: CooldownSlot): boolean => {
  const h = u.hero!;
  if (h.buffer[slot] === 0 || h.cooldown[slot] > 0) return false;
  h.buffer[slot] = 0;
  return true;
};

/**
 * The usual way an ultimate fills from damage: hurting heroes and practice
 * dummies counts, hurting summons does not, and the ultimate's own damage
 * never refills it.
 */
export const ultFromDamage = (
  sim: Sim,
  u: Unit,
  amount: number,
  ability: string,
  target: Unit,
  numbers: HeroNumbers,
  ownUlt: readonly string[],
): void => {
  if (target.summon || ownUlt.includes(ability)) return;
  sim.addUlt(u, (amount / numbers.ultDamageToFill) * 100);
};

/** The usual way an ultimate fills from healing: only healing other heroes counts, and the yard's friendly dummies, as hurting dummies does. */
export const ultFromHealing = (
  sim: Sim,
  u: Unit,
  amount: number,
  ability: string,
  target: Unit,
  numbers: HeroNumbers,
  ownUlt: readonly string[],
): void => {
  if (!numbers.ultHealToFill || target === u || !(target.hero || target.dummy?.friendly) || ownUlt.includes(ability)) return;
  sim.addUlt(u, (amount / numbers.ultHealToFill) * 100);
};

/** The level direction of a hero's movement keys, or straight ahead when none are held. */
export const moveDir = (u: Unit, cmd: InputCmd): V3 => {
  const x = cmd.moveX, z = cmd.moveZ;
  if (Math.hypot(x, z) < 0.2) return levelDir(u.yaw);
  const sin = Math.sin(u.yaw), cos = Math.cos(u.yaw);
  return normalize(v3(x * cos - z * sin, 0, -x * sin - z * cos));
};

/** Fires one projectile from the hero's eye along `dir` and reports it. */
export const shoot = (
  sim: Sim,
  u: Unit,
  kind: ProjectileKind,
  dir: V3,
  spec: ProjectileSpec,
  power: number,
): void => {
  const origin = sim.eye(u);
  const p = sim.spawnProjectile(u, kind, origin, dir, spec, power);
  sim.events.push({ type: 'fire', unit: u.id, ability: kind, origin, dir: p.dir, projectile: p.id });
};

/** Changes a hero's stance (form or pose) and reports it, if it is not already that. */
export const setStance = (sim: Sim, u: Unit, stance: string): void => {
  const h = u.hero!;
  if (h.stance === stance) return;
  h.stance = stance;
  sim.events.push({ type: 'stance', unit: u.id, stance });
};

/** The spot on the ground a hero is pointing at within `range`, or their own feet. */
export const groundAim = (sim: Sim, u: Unit, range: number): V3 => sim.aimGroundPoint(u, range) ?? v3(u.pos.x, u.pos.y, u.pos.z);
