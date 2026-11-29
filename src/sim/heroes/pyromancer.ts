// The pyromancer. Striker: area damage and a quick escape. (Display names live in data.ts.)

import { DT, MOVE, PYROMANCER as P, ticks } from '../data';
import type { Sim } from '../sim';
import { BTN, type InputCmd, type Unit } from '../types';
import { addScaled, normalize, v3 } from '../vec';
import type { HeroLogic } from './index';
import { pressedNow, queuePresses, shoot, startCooldown, takeQueued, ultFromDamage } from './kit';

const OWN_ULT = ['cinderfall'];

const fireBolt = (sim: Sim, u: Unit): void => {
  shoot(sim, u, 'cinderBolt', sim.aim(u), P.cinderBolt, P.cinderBolt.directDamage);
  u.hero!.fireTimer = ticks(P.cinderBolt.interval);
};

const fireLance = (sim: Sim, u: Unit): void => {
  const h = u.hero!;
  const lance = P.flameLance;
  const eye = sim.eye(u);
  const dir = sim.aim(u);
  const stop = sim.shotReach(u.team, eye, dir, lance.range);
  const damage = lance.minDamage + (lance.maxDamage - lance.minDamage) * h.charge;
  let hits = 0;
  for (const target of sim.units) {
    if (!sim.canBeHit(target) || !sim.isEnemy(u, target)) continue;
    const t = sim.rayUnit(eye, dir, target, lance.beamRadius);
    if (t < 0 || t > stop.distance) continue;
    sim.damage(target, damage, u, 'flameLance', addScaled(eye, dir, t));
    hits++;
  }
  const end = addScaled(eye, dir, stop.distance);
  if (stop.barrier) sim.damageBarrier(stop.barrier, damage, u, 'flameLance', end);
  sim.events.push({ type: 'beam', unit: u.id, from: eye, to: end, charge: h.charge, hits });
  h.charging = false;
  h.charge = 0;
  h.fireTimer = Math.max(h.fireTimer, ticks(0.25));
  startCooldown(u, 'alt');
};

const castFrostRing = (sim: Sim, u: Unit): void => {
  const ring = P.frostRing;
  const center = sim.center(u);
  const hits = sim.radialDamage(u, center, ring.radius, () => ring.damage, 'frostRing', null, (target) =>
    sim.applyRoot(target, ring.rootDuration, 'frostRing'),
  );
  sim.events.push({ type: 'frostRing', unit: u.id, pos: v3(u.pos.x, u.pos.y, u.pos.z), radius: ring.radius, hits });
  startCooldown(u, 'q');
};

const castEmberstep = (sim: Sim, u: Unit): void => {
  let dir = sim.aim(u);
  // Looking at the floor while standing on it would go nowhere, so stay level instead.
  if (dir.y < 0 && u.grounded) dir = normalize(v3(dir.x, 0, dir.z));
  if (Math.hypot(dir.x, dir.y, dir.z) < 0.5) dir = normalize(v3(-Math.sin(u.yaw), 0, -Math.cos(u.yaw)));
  sim.blink(u, dir, P.emberstep.distance);
  startCooldown(u, 'f');
};

export const pyromancer: HeroLogic = {
  numbers: P,
  cooldowns: { alt: P.flameLance.cooldown, q: P.frostRing.cooldown, f: P.emberstep.cooldown },

  moveSpeedFactor(u) {
    return u.hero!.charging ? P.flameLance.moveSpeedWhileCharging : 1;
  },

  tick(sim: Sim, u: Unit, cmd: InputCmd) {
    const h = u.hero!;
    const held = cmd.buttons;
    const pressed = pressedNow(u, cmd);
    queuePresses(u, pressed);

    // Cinderfall: E marks a circle, left mouse confirms, right mouse or E cancels.
    let altUsed = false;
    if (h.targeting) {
      h.targetPos = sim.aimGroundPoint(u, P.cinderfall.range);
      if (pressed & BTN.FIRE && h.targetPos) {
        const fall = P.cinderfall;
        const strike = sim.scheduleStrike(u, 'cinderfall', h.targetPos, fall.radius, fall.delay);
        sim.events.push({
          type: 'meteorCall',
          unit: u.id,
          strike: strike.id,
          pos: strike.pos,
          radius: fall.radius,
          delay: fall.delay,
        });
        h.ult = 0;
        h.targeting = false;
        h.targetPos = null;
        h.fireTimer = ticks(0.45);
      } else if (pressed & (BTN.ALT | BTN.ULT)) {
        h.targeting = false;
        h.targetPos = null;
        h.fireTimer = Math.max(h.fireTimer, ticks(0.15));
        altUsed = true; // This right click cancelled; it must not also start a lance.
        sim.events.push({ type: 'ultTargetCancel', unit: u.id });
      }
    } else if (pressed & BTN.ULT && h.ult >= 100) {
      h.targeting = true;
      h.charging = false;
      h.charge = 0;
      h.buffer.alt = 0;
      h.targetPos = sim.aimGroundPoint(u, P.cinderfall.range);
      sim.events.push({ type: 'ultTargetStart', unit: u.id });
    }

    if (!h.targeting) {
      // Flame lance: hold to charge, release to fire.
      if (h.charging) {
        h.charge = Math.min(1, h.charge + DT / P.flameLance.chargeTime);
        if (!(held & BTN.ALT)) fireLance(sim, u);
      } else {
        if (pressed & BTN.ALT && !altUsed) h.buffer.alt = ticks(MOVE.abilityBufferTime);
        if (h.buffer.alt > 0 && held & BTN.ALT && h.cooldown.alt === 0) {
          h.charging = true;
          h.charge = 0;
          h.buffer.alt = 0;
          sim.events.push({ type: 'chargeStart', unit: u.id });
        }
      }

      // Cinder Bolt.
      if (held & BTN.FIRE && !h.charging && h.fireTimer === 0) fireBolt(sim, u);
    }

    if (takeQueued(u, 'q')) castFrostRing(sim, u);
    if (h.buffer.f > 0 && h.cooldown.f === 0 && !sim.isFrozen(u)) {
      h.buffer.f = 0;
      castEmberstep(sim, u);
    }
  },

  onProjectileHit(sim, p, at, normal, hitUnit, hitBarrier) {
    const owner = sim.unit(p.owner);
    if (!owner) return;
    const bolt = P.cinderBolt;
    sim.events.push({ type: 'impact', kind: p.kind, pos: at, normal, hitUnit: hitUnit?.id ?? null, projectile: p.id });
    if (hitUnit) sim.damage(hitUnit, bolt.directDamage, owner, 'cinderBolt', at);
    // The burst starts a hair off the surface so walls do not shadow it.
    const center = addScaled(at, normal, 0.08);
    sim.radialDamage(
      owner,
      center,
      bolt.burstRadius,
      (edge) => bolt.burstDamage * (1 - (1 - bolt.burstEdgeShare) * edge),
      'cinderBurst',
      hitUnit,
      undefined,
      hitBarrier,
    );
  },

  onStrikeLand(sim, s) {
    const owner = sim.unit(s.owner);
    if (!owner) return;
    const fall = P.cinderfall;
    const center = v3(s.pos.x, s.pos.y + 0.6, s.pos.z);
    const hits = sim.radialDamage(
      owner,
      center,
      s.radius,
      (edge) => fall.centerDamage + (fall.edgeDamage - fall.centerDamage) * edge,
      'cinderfall',
    );
    sim.events.push({ type: 'meteorImpact', strike: s.id, pos: s.pos, radius: s.radius, hits });
  },

  onDamageDealt(sim, u, amount, ability, target) {
    ultFromDamage(sim, u, amount, ability, target, P, OWN_ULT);
  },

  onInterrupt(_sim, u) {
    // A stun or a defeat throws away a half-charged lance and an unplaced meteor. The charge is kept.
    const h = u.hero!;
    h.charging = false;
    h.charge = 0;
    h.targeting = false;
    h.targetPos = null;
  },
};
