// The shaman. Mender: forking lightning, a healing totem, a hardening totem, a
// wind-borne leap and a great storm totem. (Display names live in data.ts.)
//
// Each button has more than one form, and the hero's build says which is in
// play. The standard forms come first in every section; the others follow.

import { type AbilitySlot, type Build, SHAMAN as S, formOf, ticks } from '../data';
import type { Sim } from '../sim';
import { BTN, type Barrier, type CooldownSlot, type InputCmd, type SummonKind, type Unit } from '../types';
import { type V3, clamp, clone, dist, levelDir, v3 } from '../vec';
import type { HeroLogic } from './index';
import {
  groundAim,
  moveDir,
  pressedNow,
  queuePresses,
  shoot,
  startCooldown,
  takeQueued,
  ultFromDamage,
  ultFromHealing,
} from './kit';

const OWN_ULT = ['thunderhead', 'walkingStorm', 'deepwellTotem'];

interface ShamanKit {
  /** Stormleash: the unit id the lightning holds, or 0. */
  leash: number;
  /** Cloudstride: the tick it ends on, or 0. */
  strideUntil: number;
  /** Walking Storm: the tick it ends on, or 0, and the tick of its next strike. */
  stormUntil: number;
  stormNext: number;
}

const kitOf = (u: Unit): ShamanKit => u.hero!.kit as ShamanKit;
const formIn = (build: Readonly<Build>, slot: AbilitySlot): string => formOf('shaman', slot, build);
const form = (u: Unit, slot: AbilitySlot): string => formIn(u.hero!.build, slot);
/** The wait of whichever form a build puts on a button. Every form of his three waiting buttons has one. */
const waitIn = (build: Readonly<Build>, slot: CooldownSlot): number =>
  (S as unknown as Record<string, { cooldown: number }>)[formIn(build, slot)]!.cooldown;

interface TotemNumbers {
  range: number;
  duration: number;
  hp: number;
  radius: number;
  height: number;
}

const standTotem = (sim: Sim, u: Unit, kind: SummonKind, pos: V3, T: TotemNumbers): Unit => {
  const totem = sim.addSummon(u, kind, pos, u.yaw, { hp: T.hp, radius: T.radius, height: T.height, duration: T.duration });
  totem.grounded = true;
  return totem;
};

const plantTotem = (sim: Sim, u: Unit, kind: SummonKind, ability: string, T: TotemNumbers): Unit => {
  const pos = groundAim(sim, u, T.range);
  const totem = standTotem(sim, u, kind, pos, T);
  sim.events.push({ type: 'cast', unit: u.id, ability, pos, dir: sim.aim(u), target: totem.id });
  return totem;
};

/** The point a totem's power comes from: its head. */
const crown = (totem: Unit): V3 => v3(totem.pos.x, totem.pos.y + totem.height * 0.85, totem.pos.z);

/** True if a unit is close enough to a totem, and in its sight, to be touched by it. */
const inAura = (sim: Sim, totem: Unit, t: Unit, radius: number): boolean => {
  const from = crown(totem);
  return sim.distanceToUnit(from, t) <= radius && sim.canSee(from, t);
};

// ------------------------------------------------------------ left mouse

const dropLeash = (sim: Sim, u: Unit): void => {
  const k = kitOf(u);
  if (!k.leash) return;
  k.leash = 0;
  sim.events.push({ type: 'channelEnd', unit: u.id, ability: 'stormleash' });
};

/**
 * Stormleash: held, lightning takes hold of the enemy in front of him and
 * stays on them, wherever he looks, until they are out of reach or out of sight.
 */
const tickLeash = (sim: Sim, u: Unit, held: number): void => {
  const L = S.stormleash;
  const k = kitOf(u);
  const h = u.hero!;
  if (!(held & BTN.FIRE)) {
    dropLeash(sim, u);
    return;
  }
  const eye = sim.eye(u);
  let target = k.leash ? sim.unit(k.leash) : undefined;
  if (target && !(sim.canBeTargeted(target) && sim.distanceToUnit(eye, target) <= L.breakRange && sim.clearShot(eye, target, u.team))) {
    dropLeash(sim, u);
    target = undefined;
  }
  if (!target) {
    target = sim.pickEnemy(u, L.range, L.coneDegrees) ?? undefined;
    if (!target) return;
    k.leash = target.id;
    sim.events.push({ type: 'channelStart', unit: u.id, ability: 'stormleash', target: target.id });
  }
  // The rhythm is kept by the same clock as his bolts, so letting go and pressing again is never faster.
  if (h.fireTimer > 0) return;
  const at = sim.center(target);
  sim.damage(target, L.damage, u, 'stormleash', at);
  sim.events.push({ type: 'arc', unit: u.id, ability: 'stormleash', from: eye, to: at });
  h.fireTimer = ticks(L.interval);
};

/** Bolt from the Blue: lightning called down on the ground he aims at, landing a moment later. */
const callBolt = (sim: Sim, u: Unit): void => {
  const B = S.boltFromTheBlue;
  const strike = sim.scheduleStrike(u, 'boltFromTheBlue', groundAim(sim, u, B.range), B.radius, B.delay);
  sim.events.push({ type: 'strikeCall', unit: u.id, strike: strike.id, kind: 'boltFromTheBlue', pos: strike.pos, radius: B.radius, delay: B.delay, yaw: 0, length: 0 });
  u.hero!.fireTimer = ticks(B.interval);
};

// ----------------------------------------------------------- right mouse

/** Sudden Rain: no totem. One heal, at once, for him and every ally near him that he can see. */
const suddenRain = (sim: Sim, u: Unit): void => {
  const R = S.suddenRain;
  const eye = sim.eye(u);
  let hits = 0;
  for (const t of sim.units) {
    if (!t.alive || t.removed || !sim.isAllyHero(u, t)) continue;
    if (t !== u && (sim.distanceToUnit(eye, t) > R.radius || !sim.canSee(eye, t))) continue;
    sim.heal(t, R.heal, u, 'suddenRain');
    hits++;
  }
  sim.events.push({ type: 'cast', unit: u.id, ability: 'suddenRain', pos: clone(u.pos), dir: sim.aim(u), target: null });
  sim.events.push({ type: 'burst', unit: u.id, ability: 'suddenRain', pos: clone(u.pos), radius: R.radius, hits });
};

/** Twin Springs: two small totems, one to each side of the spot he aims at. */
const twinSprings = (sim: Sim, u: Unit): void => {
  const T = S.twinSprings;
  const mid = groundAim(sim, u, T.range);
  const fwd = levelDir(u.yaw);
  const half = T.apart / 2;
  for (const side of [-1, 1]) {
    // Each stands on whatever ground is under its own spot, so a step or a ledge does not bury one.
    const over = v3(mid.x - fwd.z * half * side, mid.y + 1.5, mid.z + fwd.x * half * side);
    const drop = sim.collision.raycast(over, v3(0, -1, 0), 4);
    const pos = drop ? v3(over.x, over.y - drop.distance, over.z) : mid;
    standTotem(sim, u, 'springTotem', pos, T);
  }
  sim.events.push({ type: 'cast', unit: u.id, ability: 'twinSprings', pos: mid, dir: sim.aim(u), target: null });
};

// --------------------------------------------------------------------- F

const galeleap = (sim: Sim, u: Unit, cmd: InputCmd): void => {
  const G = S.galeleap;
  const dir = moveDir(u, cmd);
  // Steering stays live in the air, so the landing can be picked on the way down.
  sim.launch(u, v3(dir.x * G.forward, G.up, dir.z * G.forward), false);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'galeleap', pos: v3(u.pos.x, u.pos.y, u.pos.z), dir, target: null });
  startCooldown(u, 'f');
};

/** Squall: no leap. A gust hurts every enemy close in front of him and throws them back. */
const squall = (sim: Sim, u: Unit): void => {
  const Q = S.squall;
  const chest = v3(u.pos.x, u.pos.y + u.height * 0.6, u.pos.z);
  const facing = levelDir(u.yaw);
  const halfArc = (Q.arcDegrees * Math.PI) / 360;
  let soaked: Barrier[] | null = null;
  for (const t of sim.units) {
    if (!sim.canBeHit(t) || t.team === u.team) continue;
    if (sim.distanceToUnit(chest, t) > Q.reach) continue;
    const dx = t.pos.x - u.pos.x, dz = t.pos.z - u.pos.z;
    const flat = Math.hypot(dx, dz);
    if (flat > 0.3 && Math.acos(clamp((dx * facing.x + dz * facing.z) / flat, -1, 1)) > halfArc) continue;
    if (!sim.canSee(chest, t)) continue;
    const guard = sim.barrierBetween(chest, sim.center(t), u.team);
    if (guard) {
      // A wall of light takes the gust once, and shelters whoever is behind it.
      if (!soaked?.includes(guard)) {
        (soaked ??= []).push(guard);
        sim.damageBarrier(guard, Q.damage, u, 'squall', sim.center(t));
      }
      continue;
    }
    sim.damage(t, Q.damage, u, 'squall', sim.center(t));
    // Thrown the way the gust blows: straight out from him.
    const out = flat > 0.3 ? v3(dx / flat, 0, dz / flat) : facing;
    sim.knock(t, v3(out.x * Q.knockback, Q.knockUp, out.z * Q.knockback));
  }
  sim.events.push({ type: 'cast', unit: u.id, ability: 'squall', pos: clone(u.pos), dir: facing, target: null });
  startCooldown(u, 'f');
};

/** Cloudstride: no leap. Quick feet and high jumps for a few seconds. */
const cloudstride = (sim: Sim, u: Unit): void => {
  const C = S.cloudstride;
  kitOf(u).strideUntil = sim.tick + ticks(C.duration);
  sim.addEffect(u, 'haste', u, 'cloudstride', C.duration, C.moveSpeed);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'cloudstride', pos: clone(u.pos), dir: levelDir(u.yaw), target: null });
  startCooldown(u, 'f');
};

// --------------------------------------------------------------------- E

/**
 * One strike of a storm: every enemy near `from` that it can see is hit, and
 * allies near it are sped up. `caster` is the unit the lightning leaps from: a
 * totem, or the shaman himself.
 */
const stormStrike = (
  sim: Sim,
  owner: Unit,
  caster: Unit,
  from: V3,
  ability: string,
  T: { auraRadius: number; damage: number; allySpeed: number; allySpeedLinger: number },
): void => {
  const near = (t: Unit): boolean => sim.distanceToUnit(from, t) <= T.auraRadius && sim.canSee(from, t);
  let hits = 0;
  for (const t of sim.units) {
    if (!t.alive || t.removed) continue;
    if (sim.isAllyHero(owner, t)) {
      if (t === caster || near(t)) sim.addEffect(t, 'haste', owner, ability, T.allySpeedLinger, T.allySpeed);
      continue;
    }
    if (!sim.isEnemy(owner, t) || !sim.canBeTargeted(t) || !near(t)) continue;
    const at = sim.center(t);
    const guard = sim.barrierBetween(from, at, owner.team);
    if (guard) sim.damageBarrier(guard, T.damage, owner, ability, at);
    else sim.damage(t, T.damage, owner, ability, at);
    sim.events.push({ type: 'arc', unit: caster.id, ability, from, to: at });
    hits++;
  }
  sim.events.push({ type: 'burst', unit: caster.id, ability, pos: clone(caster.pos), radius: T.auraRadius, hits });
};

/** Where the storm that rides on him strikes from: a little above his head. */
const overhead = (u: Unit): V3 => v3(u.pos.x, u.pos.y + u.height + 0.6, u.pos.z);

const endStorm = (u: Unit): void => {
  const k = kitOf(u);
  if (!k.stormUntil) return;
  k.stormUntil = 0;
  u.hero!.ultLocked = false;
};

/** Washes slows and poison off a unit, and nothing else: a root or a stun still holds. */
const wash = (sim: Sim, t: Unit): void => {
  for (let i = t.effects.length - 1; i >= 0; i--) {
    const e = t.effects[i]!;
    if (e.kind !== 'slow' && e.kind !== 'dot') continue;
    t.effects.splice(i, 1);
    sim.events.push({ type: 'effectEnd', unit: t.id, kind: e.kind, ability: e.ability });
  }
};

export const shaman: HeroLogic = {
  numbers: S,
  cooldowns: { alt: S.wellspringTotem.cooldown, q: S.graniteTotem.cooldown, f: S.galeleap.cooldown },

  cooldownsFor(build) {
    return { alt: waitIn(build, 'alt'), q: waitIn(build, 'q'), f: waitIn(build, 'f') };
  },

  chargesFor(build) {
    return formIn(build, 'alt') === 'wellspringTotem' ? { alt: S.wellspringTotem.charges } : {};
  },

  createKit(): ShamanKit {
    return { leash: 0, strideUntil: 0, stormUntil: 0, stormNext: 0 };
  },

  moveSpeedFactor() {
    return 1;
  },

  jumpFactor(u) {
    return kitOf(u).strideUntil > 0 ? S.cloudstride.jump : 1;
  },

  tick(sim: Sim, u: Unit, cmd: InputCmd) {
    const h = u.hero!;
    const k = kitOf(u);
    const held = cmd.buttons;
    const pressed = pressedNow(u, cmd);
    queuePresses(u, pressed, true);

    if (k.strideUntil && sim.tick >= k.strideUntil) k.strideUntil = 0;
    if (k.stormUntil) {
      if (sim.tick >= k.stormUntil) {
        endStorm(u);
      } else if (sim.tick >= k.stormNext) {
        k.stormNext = sim.tick + ticks(S.walkingStorm.interval);
        stormStrike(sim, u, u, overhead(u), 'walkingStorm', S.walkingStorm);
      }
    }
    // The meter shows the storm he carries while it lasts, else how long his quick feet have left.
    h.gauge = k.stormUntil
      ? (k.stormUntil - sim.tick) / ticks(S.walkingStorm.duration)
      : k.strideUntil
        ? (k.strideUntil - sim.tick) / ticks(S.cloudstride.duration)
        : 0;

    // Left mouse.
    const primary = form(u, 'primary');
    if (primary === 'stormleash') {
      tickLeash(sim, u, held);
    } else if (held & BTN.FIRE && h.fireTimer === 0) {
      if (primary === 'boltFromTheBlue') {
        callBolt(sim, u);
      } else {
        shoot(sim, u, 'skyfork', sim.aim(u), S.skyfork, S.skyfork.damage);
        h.fireTimer = ticks(S.skyfork.interval);
      }
    }

    if (takeQueued(u, 'alt')) {
      const alt = form(u, 'alt');
      if (alt === 'suddenRain') suddenRain(sim, u);
      else if (alt === 'twinSprings') twinSprings(sim, u);
      else plantTotem(sim, u, 'wellspringTotem', 'wellspringTotem', S.wellspringTotem);
      startCooldown(u, 'alt');
    }

    if (takeQueued(u, 'q')) {
      const q = form(u, 'q');
      if (q === 'mireTotem') {
        plantTotem(sim, u, 'mireTotem', 'mireTotem', S.mireTotem);
      } else if (q === 'shudderstoneTotem') {
        const totem = plantTotem(sim, u, 'shudderstoneTotem', 'shudderstoneTotem', S.shudderstoneTotem);
        totem.summon!.nextActTick = sim.tick + ticks(S.shudderstoneTotem.firstPulse);
      } else {
        plantTotem(sim, u, 'graniteTotem', 'graniteTotem', S.graniteTotem);
      }
      startCooldown(u, 'q');
    }

    if (h.buffer.f > 0 && h.cooldown.f === 0) {
      const f = form(u, 'f');
      // The gust and the quick feet need no leap, so a root does not stop them. The leap it does.
      if (f === 'squall') {
        h.buffer.f = 0;
        squall(sim, u);
      } else if (f === 'cloudstride') {
        h.buffer.f = 0;
        cloudstride(sim, u);
      } else if (!sim.isFrozen(u)) {
        h.buffer.f = 0;
        galeleap(sim, u, cmd);
      }
    }

    if (pressed & BTN.ULT && h.ult >= 100) {
      const ult = form(u, 'ult');
      if (ult === 'walkingStorm') {
        const W = S.walkingStorm;
        k.stormUntil = sim.tick + ticks(W.duration);
        k.stormNext = sim.tick + ticks(W.interval / 2);
        h.ultLocked = true;
        h.gauge = 1;
        sim.events.push({ type: 'cast', unit: u.id, ability: 'walkingStorm', pos: clone(u.pos), dir: levelDir(u.yaw), target: null });
      } else if (ult === 'deepwellTotem') {
        plantTotem(sim, u, 'deepwellTotem', 'deepwellTotem', S.deepwellTotem);
      } else {
        const totem = plantTotem(sim, u, 'thunderheadTotem', 'thunderhead', S.thunderhead);
        totem.summon!.nextActTick = sim.tick + ticks(S.thunderhead.interval / 2);
      }
      h.ult = 0;
    }
  },

  tickSummon(sim, totem) {
    const s = totem.summon!;
    const owner = sim.unit(s.owner);
    if (!owner || sim.tick < s.nextActTick) return;

    if (s.kind === 'wellspringTotem' || s.kind === 'springTotem' || s.kind === 'deepwellTotem') {
      const W = s.kind === 'wellspringTotem' ? S.wellspringTotem : s.kind === 'springTotem' ? S.twinSprings : S.deepwellTotem;
      const ability = s.kind === 'springTotem' ? 'twinSprings' : s.kind;
      s.nextActTick = sim.tick + ticks(W.interval);
      for (const t of sim.units) {
        if (!t.alive || !sim.isAllyHero(owner, t) || !inAura(sim, totem, t, W.auraRadius)) continue;
        if (s.kind === 'deepwellTotem') wash(sim, t);
        // A Wellspring Totem does more for the shaman who planted it than for anyone else.
        sim.heal(t, s.kind === 'wellspringTotem' && t === owner ? W.heal * S.wellspringTotem.ownShare : W.heal, owner, ability);
      }
    } else if (s.kind === 'graniteTotem') {
      const G = S.graniteTotem;
      s.nextActTick = sim.tick + ticks(G.interval);
      for (const t of sim.units) {
        if (t.alive && sim.isAllyHero(owner, t) && inAura(sim, totem, t, G.auraRadius)) {
          sim.addEffect(t, 'guard', owner, 'graniteTotem', G.linger, G.damageTaken);
        }
      }
    } else if (s.kind === 'mireTotem') {
      const M = S.mireTotem;
      s.nextActTick = sim.tick + ticks(M.interval);
      for (const t of sim.units) {
        if (sim.canBeHit(t) && sim.isEnemy(owner, t) && inAura(sim, totem, t, M.auraRadius)) {
          sim.addEffect(t, 'slow', owner, 'mireTotem', M.linger, M.enemySpeed);
        }
      }
    } else if (s.kind === 'shudderstoneTotem') {
      const T = S.shudderstoneTotem;
      s.nextActTick = sim.tick + ticks(T.interval);
      const from = crown(totem);
      const hits = sim.radialDamage(owner, from, T.auraRadius, () => T.damage, 'shudderstoneTotem', null, (t) => {
        const dx = t.pos.x - totem.pos.x, dz = t.pos.z - totem.pos.z;
        const flat = Math.hypot(dx, dz);
        // Someone standing right on it has no way that is "back": north will do.
        const out = flat > 0.05 ? v3(dx / flat, 0, dz / flat) : v3(0, 0, -1);
        sim.knock(t, v3(out.x * T.knockback, T.knockUp, out.z * T.knockback));
      });
      sim.events.push({ type: 'burst', unit: totem.id, ability: 'shudderstoneTotem', pos: clone(totem.pos), radius: T.auraRadius, hits });
    } else if (s.kind === 'thunderheadTotem') {
      const T = S.thunderhead;
      s.nextActTick = sim.tick + ticks(T.interval);
      stormStrike(sim, owner, totem, crown(totem), 'thunderhead', T);
    }
  },

  onProjectileHit(sim, p, at, normal, hitUnit) {
    const owner = sim.unit(p.owner);
    if (!owner) return;
    const F = S.skyfork;
    sim.events.push({ type: 'impact', kind: p.kind, pos: at, normal, hitUnit: hitUnit?.id ?? null, projectile: p.id });
    if (!hitUnit) return;
    sim.damage(hitUnit, F.damage, owner, 'skyfork', at);

    // Fork to the nearest few enemies around the one that was hit.
    const from = sim.center(hitUnit);
    const near: { unit: Unit; d: number }[] = [];
    for (const t of sim.units) {
      if (t === hitUnit || !sim.isEnemy(owner, t) || !sim.canBeTargeted(t)) continue;
      const d = dist(from, sim.center(t));
      if (d > F.forkRange || !sim.clearShot(from, t, owner.team)) continue;
      near.push({ unit: t, d });
    }
    near.sort((a, b) => a.d - b.d || a.unit.id - b.unit.id);
    for (const { unit } of near.slice(0, F.forks)) {
      const to = sim.center(unit);
      sim.damage(unit, F.damage * F.forkShare, owner, 'skyforkArc', to);
      sim.events.push({ type: 'arc', unit: owner.id, ability: 'skyfork', from, to });
    }
  },

  onStrikeLand(sim, s) {
    const owner = sim.unit(s.owner);
    if (!owner || s.kind !== 'boltFromTheBlue') return;
    const hits = sim.radialDamage(owner, v3(s.pos.x, s.pos.y + 0.6, s.pos.z), s.radius, () => S.boltFromTheBlue.damage, 'boltFromTheBlue');
    sim.events.push({ type: 'strikeLand', strike: s.id, kind: s.kind, pos: s.pos, radius: s.radius, yaw: 0, length: 0, hits });
  },

  onInterrupt(sim, u) {
    dropLeash(sim, u);
  },

  onDeath(_sim, u) {
    // The storm he carries dies with him.
    endStorm(u);
    kitOf(u).strideUntil = 0;
  },

  onRespawn(_sim, u) {
    const k = kitOf(u);
    k.leash = 0;
    k.strideUntil = 0;
    endStorm(u);
  },

  onDamageDealt(sim, u, amount, ability, target) {
    ultFromDamage(sim, u, amount, ability, target, S, OWN_ULT);
  },

  onHealDone(sim, u, amount, ability, target) {
    ultFromHealing(sim, u, amount, ability, target, S, OWN_ULT);
  },
};
