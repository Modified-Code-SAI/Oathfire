// The warrior. Bulwark: a thrown axe, a tower shield, a roar, a charge and a
// stunning leap. (Display names live in data.ts.)

import { DT, MOVE, WARRIOR as W, ticks } from '../data';
import type { Sim } from '../sim';
import { BTN, type Barrier, type InputCmd, type Unit } from '../types';
import { clamp, levelDir, turned, v3 } from '../vec';
import type { HeroLogic } from './index';
import { pressedNow, queuePresses, setStance, shoot, startCooldown, takeQueued, ultFromDamage } from './kit';

const OWN_ULT = ['avalanche'];

interface WarriorKit {
  /** Health left in the tower shield, raised or not. */
  shieldHp: number;
  /** Id of the raised shield's barrier, or 0 while it is lowered. */
  barrier: number;
  /** The last tick the shield was up, for the wait before it mends. */
  lastShieldTick: number;
  /** True from the start of an Avalanche leap until the landing. */
  leaping: boolean;
}

const kitOf = (u: Unit): WarriorKit => u.hero!.kit as WarriorKit;

const shieldCenter = (u: Unit) => {
  const S = W.raiseShield;
  const fwd = levelDir(u.yaw);
  return v3(u.pos.x + fwd.x * S.offset, u.pos.y + S.halfHeight, u.pos.z + fwd.z * S.offset);
};

const lowerShield = (sim: Sim, u: Unit): void => {
  const shield = sim.barrier(kitOf(u).barrier);
  if (shield) sim.removeBarrier(shield, 'dropped');
};

const throwAxe = (sim: Sim, u: Unit): void => {
  const axe = W.hurledAxe;
  shoot(sim, u, 'hurledAxe', turned(u.yaw, u.pitch + (axe.loftDegrees * Math.PI) / 180, 0), axe, axe.damage);
  u.hero!.fireTimer = ticks(axe.interval);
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

  createKit(): WarriorKit {
    return { shieldHp: W.raiseShield.maxHp, barrier: 0, lastShieldTick: -100000, leaping: false };
  },

  moveSpeedFactor(u) {
    return kitOf(u).barrier ? W.raiseShield.moveSpeedWhileRaised : 1;
  },

  tick(sim: Sim, u: Unit, cmd: InputCmd) {
    const h = u.hero!;
    const k = kitOf(u);
    const S = W.raiseShield;
    const held = cmd.buttons;
    const pressed = pressedNow(u, cmd);
    queuePresses(u, pressed);

    if (h.dash?.ability === 'bullRush') rushContact(sim, u);
    const busy = h.dash !== null || k.leaping;

    // Raise Shield: up for as long as right mouse is held and the shield has health.
    let shield: Barrier | undefined = k.barrier ? sim.barrier(k.barrier) : undefined;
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

    // Hurled Axe.
    if (held & BTN.FIRE && !shield && !busy && h.fireTimer === 0) throwAxe(sim, u);

    if (takeQueued(u, 'q')) roar(sim, u);

    if (h.buffer.f > 0 && h.cooldown.f === 0 && !busy && !sim.isFrozen(u)) {
      h.buffer.f = 0;
      startRush(sim, u);
    }

    if (pressed & BTN.ULT && h.ult >= 100 && !busy && !sim.isFrozen(u)) startLeap(sim, u);
  },

  onProjectileHit(sim, p, at, normal, hitUnit) {
    const owner = sim.unit(p.owner);
    if (!owner) return;
    sim.events.push({ type: 'impact', kind: p.kind, pos: at, normal, hitUnit: hitUnit?.id ?? null, projectile: p.id });
    if (hitUnit) sim.damage(hitUnit, W.hurledAxe.damage, owner, 'hurledAxe', at);
  },

  onStrikeLand() {},

  onDamageDealt(sim, u, amount, ability, target) {
    ultFromDamage(sim, u, amount, ability, target, W, OWN_ULT);
  },

  onBarrierEnd(sim, barrier, reason) {
    const u = sim.unit(barrier.owner);
    if (!u) return;
    const k = kitOf(u);
    if (k.barrier !== barrier.id) return;
    k.barrier = 0;
    k.shieldHp = Math.max(0, barrier.hp);
    k.lastShieldTick = sim.tick;
    setStance(sim, u, '');
    const S = W.raiseShield;
    startCooldown(u, 'alt', reason === 'broken' ? S.breakCooldown : S.lowerCooldown);
  },

  onLand(sim, u) {
    const k = kitOf(u);
    if (!k.leaping) return;
    k.leaping = false;
    // Stick the landing: no sliding on past the spot.
    u.vel.x = 0;
    u.vel.z = 0;
    slam(sim, u);
  },

  onInterrupt(sim, u) {
    kitOf(u).leaping = false;
    lowerShield(sim, u);
  },

  onRespawn(_sim, u) {
    const k = kitOf(u);
    k.shieldHp = W.raiseShield.maxHp;
    k.leaping = false;
  },
};
