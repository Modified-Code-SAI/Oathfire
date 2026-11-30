// The warrior. Bulwark: a thrown axe, a tower shield, a roar, a charge and a
// stunning leap. (Display names live in data.ts.)
//
// Each button has more than one form, and the hero's build says which is in
// play. The standard forms come first; the others follow them.

import { type AbilitySlot, type Build, DT, MOVE, WARRIOR as W, formOf, ticks } from '../data';
import type { Sim } from '../sim';
import { BTN, type Barrier, type InputCmd, type Projectile, type Unit } from '../types';
import { type V3, addScaled, clamp, clone, levelDir, pointSegmentDistance2D, turned, v3 } from '../vec';
import type { HeroLogic } from './index';
import { pressedNow, queuePresses, setStance, shoot, startCooldown, takeQueued, ultFromDamage } from './kit';

const OWN_ULT = ['avalanche', 'riftcleave', 'unbroken'];

interface WarriorKit {
  /** Health left in the tower shield, raised or not. */
  shieldHp: number;
  /** Id of the raised shield's barrier, or 0 while it is lowered. */
  barrier: number;
  /** The last tick the shield was up, for the wait before it mends. */
  lastShieldTick: number;
  /** True from the start of an Avalanche leap until the landing. */
  leaping: boolean;
  /** Returning Axe: the id of the axe in the air, or 0 with the axe in hand. */
  axeOut: number;
  /** The tick by which an axe that has not come back is given up for lost. */
  axeDue: number;
  /** Breakthrough: the enemies this charge has already knocked aside. */
  runOver: number[];
  /** Riftcleave: the tick the swing ends. Until then the warrior is all but rooted in it. */
  swingUntil: number;
  /** Ironhide: the tick the bracing ends, or 0 when he is not braced. */
  bracedUntil: number;
  /** True from the start of a Vaulting Rush until the landing. */
  vaulting: boolean;
}

const kitOf = (u: Unit): WarriorKit => u.hero!.kit as WarriorKit;
const formIn = (build: Readonly<Build>, slot: AbilitySlot): string => formOf('warrior', slot, build);
const form = (u: Unit, slot: AbilitySlot): string => formIn(u.hero!.build, slot);

const shieldCenter = (u: Unit) => {
  const S = W.raiseShield;
  const fwd = levelDir(u.yaw);
  return v3(u.pos.x + fwd.x * S.offset, u.pos.y + S.halfHeight, u.pos.z + fwd.z * S.offset);
};

/** Brings down the shield on the warrior's arm. One planted in the ground is left standing. */
const lowerShield = (sim: Sim, u: Unit): void => {
  const shield = sim.barrier(kitOf(u).barrier);
  if (shield?.kind === 'towerShield') sim.removeBarrier(shield, 'dropped');
};

const throwAxe = (sim: Sim, u: Unit): void => {
  const axe = W.hurledAxe;
  shoot(sim, u, 'hurledAxe', turned(u.yaw, u.pitch + (axe.loftDegrees * Math.PI) / 180, 0), axe, axe.damage);
  u.hero!.fireTimer = ticks(axe.interval);
};

/** Twin Hatchets: a light hatchet, thrown flat. The next follows almost at once. */
const throwHatchet = (sim: Sim, u: Unit): void => {
  const T = W.twinHatchets;
  shoot(sim, u, 'hatchet', turned(u.yaw, u.pitch + (T.loftDegrees * Math.PI) / 180, 0), T, T.damage);
  u.hero!.fireTimer = ticks(T.interval);
};

/** Returning Axe: thrown dead straight, through everyone, out to its reach. */
const throwReturningAxe = (sim: Sim, u: Unit): void => {
  const A = W.returningAxe;
  const k = kitOf(u);
  const origin = sim.eye(u);
  const p = sim.spawnProjectile(u, 'returningAxe', origin, sim.aim(u), { speed: A.speed, radius: A.radius, lifetime: A.reach / A.speed, pierce: true }, A.damage);
  sim.events.push({ type: 'fire', unit: u.id, ability: 'returningAxe', origin, dir: p.dir, projectile: p.id });
  k.axeOut = p.id;
  k.axeDue = sim.tick + ticks(A.maxFlight);
};

/** Turns an axe for home from `from`. It is the same axe, so it keeps its id, and it can cut the same enemies again. */
const turnAxeHome = (sim: Sim, owner: Unit, p: Projectile, from: V3): void => {
  p.pos = clone(from);
  p.prevPos = clone(from);
  p.seek = owner.id;
  p.struck = [];
  p.dieTick = sim.tick + ticks(W.returningAxe.maxFlight);
  if (!sim.projectiles.includes(p)) sim.projectiles.push(p);
};

/** The axe is in hand again, caught or replaced. */
const axeInHand = (owner: Unit, p: Projectile): void => {
  const k = kitOf(owner);
  if (k.axeOut === p.id) k.axeOut = 0;
};

/** Planted Shield: the shield stands where it is put, for a while, and the warrior's hands are free. */
const plantShield = (sim: Sim, u: Unit): void => {
  const S = W.plantedShield;
  const fwd = levelDir(u.yaw);
  const pos = v3(u.pos.x + fwd.x * S.placeDistance, u.pos.y + S.halfHeight, u.pos.z + fwd.z * S.placeDistance);
  const shield = sim.addBarrier(u, 'plantedShield', pos, u.yaw, S.halfWidth, S.halfHeight, S.hp, S.duration);
  kitOf(u).barrier = shield.id;
  sim.events.push({ type: 'cast', unit: u.id, ability: 'plantedShield', pos, dir: fwd, target: null });
  startCooldown(u, 'alt');
};

/** Ironhide: no shield at all. For a while every blow lands softer, whichever side it comes from. */
const brace = (sim: Sim, u: Unit): void => {
  const I = W.ironhide;
  sim.addEffect(u, 'guard', u, 'ironhide', I.duration, I.damageTaken);
  kitOf(u).bracedUntil = sim.tick + ticks(I.duration);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'ironhide', pos: clone(u.pos), dir: levelDir(u.yaw), target: null });
  startCooldown(u, 'alt');
};

const roar = (sim: Sim, u: Unit): void => {
  const R = W.rallyingRoar;
  const center = sim.center(u);
  let hits = 0;
  for (const t of sim.units) {
    if (!t.alive || t.removed || sim.distanceToUnit(center, t) > R.radius) continue;
    if (sim.isAllyHero(u, t)) {
      sim.addEffect(t, 'guard', u, 'rallyingRoar', R.allyDuration, R.allyDamageTaken);
    } else if (sim.isEnemy(u, t) && sim.canBeHit(t) && sim.canSee(center, t)) {
      if (sim.addEffect(t, 'slow', u, 'rallyingRoar', R.enemyDuration, R.enemySpeed)) hits++;
    }
  }
  sim.events.push({ type: 'burst', unit: u.id, ability: 'rallyingRoar', pos: v3(u.pos.x, u.pos.y, u.pos.z), radius: R.radius, hits });
  startCooldown(u, 'q');
};

/** Dread Roar: nothing for allies. Enemies near are hurt a little, thrown back and slowed. */
const dreadRoar = (sim: Sim, u: Unit): void => {
  const R = W.dreadRoar;
  const facing = levelDir(u.yaw);
  const hits = sim.radialDamage(u, sim.center(u), R.radius, () => R.damage, 'dreadRoar', null, (t) => {
    let dx = t.pos.x - u.pos.x, dz = t.pos.z - u.pos.z;
    const flat = Math.hypot(dx, dz);
    // Someone standing on the very same spot goes the way the warrior faces.
    if (flat < 0.05) (dx = facing.x), (dz = facing.z);
    else (dx /= flat), (dz /= flat);
    sim.knock(t, v3(dx * R.knockback, R.knockUp, dz * R.knockback));
    sim.addEffect(t, 'slow', u, 'dreadRoar', R.enemyDuration, R.enemySpeed);
  });
  sim.events.push({ type: 'burst', unit: u.id, ability: 'dreadRoar', pos: v3(u.pos.x, u.pos.y, u.pos.z), radius: R.radius, hits });
  startCooldown(u, 'q');
};

/** Marching Roar: nothing for enemies. Allies near, and the warrior, are freed of slows and roots and move faster. */
const marchingRoar = (sim: Sim, u: Unit): void => {
  const R = W.marchingRoar;
  const center = sim.center(u);
  let hits = 0;
  for (const t of sim.units) {
    if (!t.alive || t.removed || !sim.isAllyHero(u, t) || sim.distanceToUnit(center, t) > R.radius) continue;
    sim.freeFeet(t);
    sim.addEffect(t, 'haste', u, 'marchingRoar', R.allyDuration, R.allySpeed);
    if (t !== u) hits++;
  }
  sim.events.push({ type: 'burst', unit: u.id, ability: 'marchingRoar', pos: clone(u.pos), radius: R.radius, hits });
  startCooldown(u, 'q');
};

const startRush = (sim: Sim, u: Unit): void => {
  const R = W.bullRush;
  lowerShield(sim, u);
  const fwd = levelDir(u.yaw);
  sim.startDash(u, 'bullRush', v3(fwd.x * R.speed, 0, fwd.z * R.speed), R.duration);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'bullRush', pos: v3(u.pos.x, u.pos.y, u.pos.z), dir: fwd, target: null });
  startCooldown(u, 'f');
};

/** While charging: the first enemy run into takes the hit and is thrown back. */
const rushContact = (sim: Sim, u: Unit): void => {
  const R = W.bullRush;
  const dash = u.hero!.dash!;
  const speed = Math.hypot(dash.vel.x, dash.vel.z);
  const fx = dash.vel.x / speed, fz = dash.vel.z / speed;
  let first: Unit | null = null;
  let firstGap: number = R.contactGap;
  for (const t of sim.units) {
    if (!sim.canBeHit(t) || !sim.isEnemy(u, t)) continue;
    if (t.pos.y >= u.pos.y + u.height || t.pos.y + t.height <= u.pos.y) continue;
    const dx = t.pos.x - u.pos.x, dz = t.pos.z - u.pos.z;
    if (dx * fx + dz * fz <= 0) continue;
    const gap = Math.hypot(dx, dz) - u.radius - t.radius;
    if (gap <= firstGap) {
      first = t;
      firstGap = gap;
    }
  }
  if (!first) return;
  const at = sim.center(first);
  const guard = sim.barrierBetween(sim.center(u), at, u.team);
  if (guard) {
    sim.damageBarrier(guard, R.damage, u, 'bullRush', at);
  } else {
    sim.damage(first, R.damage, u, 'bullRush', at);
    sim.knock(first, v3(fx * R.knockback, R.knockUp, fz * R.knockback));
  }
  sim.endDash(u, 'done');
};

/** Breakthrough: a charge that carries on through whoever is in the way. */
const startBreakthrough = (sim: Sim, u: Unit): void => {
  const B = W.breakthrough;
  lowerShield(sim, u);
  const fwd = levelDir(u.yaw);
  kitOf(u).runOver = [];
  sim.startDash(u, 'breakthrough', v3(fwd.x * B.speed, 0, fwd.z * B.speed), B.duration);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'breakthrough', pos: v3(u.pos.x, u.pos.y, u.pos.z), dir: fwd, target: null });
  startCooldown(u, 'f');
};

/** While breaking through: each enemy touched is hit once and thrown out to their own side of the charge. */
const breakthroughContact = (sim: Sim, u: Unit): void => {
  const B = W.breakthrough;
  const k = kitOf(u);
  const dash = u.hero!.dash!;
  const speed = Math.hypot(dash.vel.x, dash.vel.z);
  const fx = dash.vel.x / speed, fz = dash.vel.z / speed;
  for (const t of sim.units) {
    if (!sim.canBeHit(t) || !sim.isEnemy(u, t) || k.runOver.includes(t.id)) continue;
    if (t.pos.y >= u.pos.y + u.height || t.pos.y + t.height <= u.pos.y) continue;
    const dx = t.pos.x - u.pos.x, dz = t.pos.z - u.pos.z;
    if (Math.hypot(dx, dz) - u.radius - t.radius > B.contactGap) continue;
    k.runOver.push(t.id);
    const at = sim.center(t);
    const guard = sim.barrierBetween(sim.center(u), at, u.team);
    if (guard) {
      sim.damageBarrier(guard, B.damage, u, 'breakthrough', at);
      continue;
    }
    sim.damage(t, B.damage, u, 'breakthrough', at);
    // Left of the charge goes left, right goes right, and everyone a little onward.
    const side = dx * -fz + dz * fx >= 0 ? 1 : -1;
    sim.knock(t, v3(-fz * side * B.knockSide + fx * 3, B.knockUp, fx * side * B.knockSide + fz * 3));
  }
};

/** Vaulting Rush: a leap the way he faces, high enough for a low wall or a ledge. There is no steering it. */
const startVault = (sim: Sim, u: Unit): void => {
  const V = W.vaultingRush;
  lowerShield(sim, u);
  const fwd = levelDir(u.yaw);
  sim.launch(u, v3(fwd.x * V.speed, V.lift, fwd.z * V.speed), true);
  kitOf(u).vaulting = true;
  sim.events.push({ type: 'cast', unit: u.id, ability: 'vaultingRush', pos: clone(u.pos), dir: fwd, target: null });
  startCooldown(u, 'f');
};

/** Where the vault comes down, the enemies around are hurt a little and slowed. */
const vaultLanding = (sim: Sim, u: Unit): void => {
  const V = W.vaultingRush;
  const hits = sim.radialDamage(u, v3(u.pos.x, u.pos.y + 0.6, u.pos.z), V.radius, () => V.damage, 'vaultingRush', null, (t) => {
    sim.addEffect(t, 'slow', u, 'vaultingRush', V.enemyDuration, V.enemySpeed);
  });
  sim.events.push({ type: 'burst', unit: u.id, ability: 'vaultingRush', pos: clone(u.pos), radius: V.radius, hits });
};

/** Unbroken: the warrior and the allies around him are freed, shielded, and for a while cannot be slowed, rooted, stunned or thrown. */
const standUnbroken = (sim: Sim, u: Unit): void => {
  const N = W.unbroken;
  const center = sim.center(u);
  let hits = 0;
  for (const t of sim.units) {
    if (!t.alive || t.removed || !sim.isAllyHero(u, t) || sim.distanceToUnit(center, t) > N.radius) continue;
    sim.cleanse(t);
    sim.addEffect(t, 'steady', u, 'unbroken', N.duration);
    sim.addShield(t, t === u ? N.ownShield : N.allyShield, N.duration, u, 'unbroken');
    if (t !== u) hits++;
  }
  u.hero!.ult = 0;
  sim.events.push({ type: 'cast', unit: u.id, ability: 'unbroken', pos: clone(u.pos), dir: levelDir(u.yaw), target: null });
  sim.events.push({ type: 'burst', unit: u.id, ability: 'unbroken', pos: clone(u.pos), radius: N.radius, hits });
};

/** Riftcleave: the axe comes down, and a moment later the ground breaks in a line ahead. */
const startRift = (sim: Sim, u: Unit): void => {
  const C = W.riftcleave;
  const h = u.hero!;
  lowerShield(sim, u);
  const fwd = levelDir(u.yaw);
  // The line stops at the first wall.
  const wall = sim.collision.raycast(v3(u.pos.x, u.pos.y + 0.7, u.pos.z), fwd, C.length);
  const length = wall ? wall.distance : C.length;
  const start = clone(u.pos);
  const strike = sim.scheduleStrike(u, 'riftcleave', start, C.halfWidth, C.delay, u.yaw, length);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'riftcleave', pos: start, dir: fwd, target: null });
  sim.events.push({ type: 'strikeCall', unit: u.id, strike: strike.id, kind: 'riftcleave', pos: start, radius: C.halfWidth, delay: C.delay, yaw: u.yaw, length });
  h.ult = 0;
  h.fireTimer = Math.max(h.fireTimer, ticks(C.delay + 0.15));
  kitOf(u).swingUntil = sim.tick + ticks(C.delay);
};

const startLeap = (sim: Sim, u: Unit): void => {
  const A = W.avalanche;
  const h = u.hero!;
  const target = sim.aimLandingPoint(u, A.range, A.climb, A.ledgeInset);
  if (!target) {
    sim.events.push({ type: 'noTarget', unit: u.id, ability: 'avalanche' });
    return;
  }
  lowerShield(sim, u);
  const dx = target.x - u.pos.x, dy = target.y - u.pos.y, dz = target.z - u.pos.z;
  const flat = Math.hypot(dx, dz);
  let time = A.leapTimeMin + (A.leapTimeMax - A.leapTimeMin) * clamp(flat / A.range, 0, 1);
  if (dy > A.climbFrom) {
    // Landing on something higher: stay in the air long enough to clear its edge.
    const s = clamp(1 - A.edgeRoom / Math.max(flat, 0.01), 0.25, 0.9);
    time = Math.max(time, Math.sqrt((2 * (dy * (1 - s) + A.edgeClearance)) / (MOVE.gravity * s * (1 - s))));
  }
  // The arc that lands on the target after `time` seconds, as the rules step it.
  sim.launch(u, v3(dx / time, (dy + 0.5 * MOVE.gravity * time * (time + DT)) / time, dz / time), true);
  h.ult = 0;
  kitOf(u).leaping = true;
  sim.events.push({ type: 'cast', unit: u.id, ability: 'avalanche', pos: target, dir: levelDir(u.yaw), target: null });
};

const slam = (sim: Sim, u: Unit): void => {
  const A = W.avalanche;
  const center = v3(u.pos.x, u.pos.y + 0.6, u.pos.z);
  const hits = sim.radialDamage(
    u,
    center,
    A.radius,
    (edge) => A.centerDamage + (A.edgeDamage - A.centerDamage) * edge,
    'avalanche',
    null,
    (target) => sim.applyStun(target, A.stunDuration),
  );
  sim.events.push({ type: 'burst', unit: u.id, ability: 'avalanche', pos: v3(u.pos.x, u.pos.y, u.pos.z), radius: A.radius, hits });
};

export const warrior: HeroLogic = {
  numbers: W,
  cooldowns: { alt: W.raiseShield.breakCooldown, q: W.rallyingRoar.cooldown, f: W.bullRush.cooldown },

  cooldownsFor(build) {
    const alt = formIn(build, 'alt'), q = formIn(build, 'q'), f = formIn(build, 'f');
    return {
      alt: alt === 'plantedShield' ? W.plantedShield.cooldown : alt === 'ironhide' ? W.ironhide.cooldown : W.raiseShield.breakCooldown,
      q: q === 'dreadRoar' ? W.dreadRoar.cooldown : q === 'marchingRoar' ? W.marchingRoar.cooldown : W.rallyingRoar.cooldown,
      f: f === 'breakthrough' ? W.breakthrough.cooldown : f === 'vaultingRush' ? W.vaultingRush.cooldown : W.bullRush.cooldown,
    };
  },

  createKit(): WarriorKit {
    return {
      shieldHp: W.raiseShield.maxHp,
      barrier: 0,
      lastShieldTick: -100000,
      leaping: false,
      axeOut: 0,
      axeDue: 0,
      runOver: [],
      swingUntil: 0,
      bracedUntil: 0,
      vaulting: false,
    };
  },

  moveSpeedFactor(u) {
    const k = kitOf(u);
    if (u.hero!.stance === 'shield') return W.raiseShield.moveSpeedWhileRaised;
    return k.swingUntil > 0 ? W.riftcleave.moveSpeedWhileSwinging : 1;
  },

  tick(sim: Sim, u: Unit, cmd: InputCmd) {
    const h = u.hero!;
    const k = kitOf(u);
    const S = W.raiseShield;
    const held = cmd.buttons;
    const pressed = pressedNow(u, cmd);
    const alt = form(u, 'alt');
    const planted = alt === 'plantedShield';
    const ironhide = alt === 'ironhide';
    // The raised shield is held, so only the forms that are pressed have a press worth remembering.
    queuePresses(u, pressed, planted || ironhide);

    if (h.dash?.ability === 'bullRush') rushContact(sim, u);
    else if (h.dash?.ability === 'breakthrough') breakthroughContact(sim, u);
    if (k.swingUntil > 0 && sim.tick >= k.swingUntil) k.swingUntil = 0;
    const busy = h.dash !== null || k.leaping || k.vaulting || k.swingUntil > 0;

    let shield: Barrier | undefined;
    if (planted) {
      // Planted Shield: a press stands it up. The warrior's hands stay free, so nothing below waits on it.
      if (!busy && takeQueued(u, 'alt')) plantShield(sim, u);
      const standing = k.barrier ? sim.barrier(k.barrier) : undefined;
      h.gauge = standing ? standing.hp / standing.maxHp : 0;
    } else if (ironhide) {
      // Ironhide: a press braces him. Nothing is raised, so nothing below waits on it either.
      if (takeQueued(u, 'alt')) brace(sim, u);
      if (k.bracedUntil > 0 && sim.tick >= k.bracedUntil) k.bracedUntil = 0;
      h.gauge = k.bracedUntil > 0 ? (k.bracedUntil - sim.tick) / ticks(W.ironhide.duration) : 0;
    } else {
      // Raise Shield: up for as long as right mouse is held and the shield has health.
      shield = k.barrier ? sim.barrier(k.barrier) : undefined;
      if (shield && (!(held & BTN.ALT) || busy)) {
        sim.removeBarrier(shield, 'dropped');
        shield = undefined;
      }
      if (shield) {
        shield.pos = shieldCenter(u);
        shield.yaw = u.yaw;
        k.shieldHp = shield.hp;
        k.lastShieldTick = sim.tick;
      } else {
        if (k.shieldHp < S.maxHp && sim.tick - k.lastShieldTick >= ticks(S.regenDelay)) {
          k.shieldHp = Math.min(S.maxHp, k.shieldHp + S.regenPerSecond * DT);
        }
        if (held & BTN.ALT && h.cooldown.alt === 0 && !busy && k.shieldHp >= 1) {
          shield = sim.addBarrier(u, 'towerShield', shieldCenter(u), u.yaw, S.halfWidth, S.halfHeight, Math.round(k.shieldHp), 0);
          shield.maxHp = S.maxHp;
          k.barrier = shield.id;
          k.lastShieldTick = sim.tick;
          setStance(sim, u, 'shield');
        }
      }
      h.gauge = k.shieldHp / S.maxHp;
    }

    // Left mouse.
    if (held & BTN.FIRE && !shield && !busy && h.fireTimer === 0) {
      const primary = form(u, 'primary');
      if (primary === 'twinHatchets') throwHatchet(sim, u);
      else if (primary !== 'returningAxe') throwAxe(sim, u);
      else if (k.axeOut === 0 || sim.tick >= k.axeDue) throwReturningAxe(sim, u);
    }

    if (takeQueued(u, 'q')) {
      const q = form(u, 'q');
      if (q === 'dreadRoar') dreadRoar(sim, u);
      else if (q === 'marchingRoar') marchingRoar(sim, u);
      else roar(sim, u);
    }

    if (h.buffer.f > 0 && h.cooldown.f === 0 && !busy && !sim.isFrozen(u)) {
      h.buffer.f = 0;
      const f = form(u, 'f');
      if (f === 'breakthrough') startBreakthrough(sim, u);
      else if (f === 'vaultingRush') startVault(sim, u);
      else startRush(sim, u);
    }

    if (pressed & BTN.ULT && h.ult >= 100 && !busy) {
      // The leap needs free legs. The cleave and the shout are made standing, so a root does not stop them.
      const ult = form(u, 'ult');
      if (ult === 'riftcleave') startRift(sim, u);
      else if (ult === 'unbroken') standUnbroken(sim, u);
      else if (!sim.isFrozen(u)) startLeap(sim, u);
    }
  },

  onProjectileHit(sim, p, at, normal, hitUnit) {
    const owner = sim.unit(p.owner);
    if (!owner) return;
    sim.events.push({ type: 'impact', kind: p.kind, pos: at, normal, hitUnit: hitUnit?.id ?? null, projectile: p.id });
    if (p.kind === 'hatchet') {
      if (hitUnit) sim.damage(hitUnit, W.twinHatchets.damage, owner, 'twinHatchets', at);
      return;
    }
    if (p.kind !== 'returningAxe') {
      if (hitUnit) sim.damage(hitUnit, W.hurledAxe.damage, owner, 'hurledAxe', at);
      return;
    }
    if (hitUnit) sim.damage(hitUnit, W.returningAxe.damage, owner, 'returningAxe', at);
    // Something solid stopped it. On the way out it turns for home there; on the way home it is lost, and a new axe is in hand.
    else if (p.seek) axeInHand(owner, p);
    else turnAxeHome(sim, owner, p, addScaled(at, normal, 0.2));
  },

  onProjectileEnd(sim, p, reason) {
    const owner = sim.unit(p.owner);
    if (!owner || p.kind !== 'returningAxe') return;
    if (reason === 'expired' && !p.seek) {
      turnAxeHome(sim, owner, p, p.pos);
      return;
    }
    axeInHand(owner, p);
    if (reason !== 'caught') return;
    owner.hero!.fireTimer = Math.max(owner.hero!.fireTimer, ticks(W.returningAxe.recover));
    sim.events.push({ type: 'catch', unit: owner.id, ability: 'returningAxe', projectile: p.id });
  },

  onStrikeLand(sim, s) {
    const owner = sim.unit(s.owner);
    if (!owner || s.kind !== 'riftcleave') return;
    const C = W.riftcleave;
    const fwd = levelDir(s.yaw);
    const endX = s.pos.x + fwd.x * s.length, endZ = s.pos.z + fwd.z * s.length;
    let hits = 0;
    for (const t of sim.units) {
      if (!sim.canBeHit(t) || !sim.isEnemy(owner, t)) continue;
      if (Math.abs(t.pos.y - s.pos.y) > C.heightReach) continue;
      if (pointSegmentDistance2D(t.pos.x, t.pos.z, s.pos.x, s.pos.z, endX, endZ) > s.radius + t.radius) continue;
      sim.damage(t, C.damage, owner, 'riftcleave', sim.center(t));
      sim.applyStun(t, C.stunDuration);
      hits++;
    }
    sim.events.push({ type: 'strikeLand', strike: s.id, kind: s.kind, pos: s.pos, radius: s.radius, yaw: s.yaw, length: s.length, hits });
  },

  onDamageDealt(sim, u, amount, ability, target) {
    ultFromDamage(sim, u, amount, ability, target, W, OWN_ULT);
  },

  onBarrierEnd(sim, barrier, reason) {
    const u = sim.unit(barrier.owner);
    if (!u) return;
    const k = kitOf(u);
    if (k.barrier !== barrier.id) return;
    k.barrier = 0;
    // A planted shield has had its time or been broken. Its wait started when it went up.
    if (barrier.kind === 'plantedShield') return;
    k.shieldHp = Math.max(0, barrier.hp);
    k.lastShieldTick = sim.tick;
    setStance(sim, u, '');
    const S = W.raiseShield;
    startCooldown(u, 'alt', reason === 'broken' ? S.breakCooldown : S.lowerCooldown);
  },

  onLand(sim, u) {
    const k = kitOf(u);
    if (k.vaulting) {
      k.vaulting = false;
      vaultLanding(sim, u);
      return;
    }
    if (!k.leaping) return;
    k.leaping = false;
    // Stick the landing: no sliding on past the spot.
    u.vel.x = 0;
    u.vel.z = 0;
    slam(sim, u);
  },

  onInterrupt(sim, u) {
    const k = kitOf(u);
    k.leaping = false;
    k.vaulting = false;
    lowerShield(sim, u);
  },

  onRespawn(_sim, u) {
    const k = kitOf(u);
    k.shieldHp = W.raiseShield.maxHp;
    k.leaping = false;
    k.vaulting = false;
    k.axeOut = 0;
    k.swingUntil = 0;
    k.bracedUntil = 0;
  },
};
