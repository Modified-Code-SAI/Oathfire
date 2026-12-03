// The pyromancer. Striker: area damage and a quick escape. (Display names live in data.ts.)
//
// Each button has more than one form, and the hero's build says which is in
// play. The standard forms come first in every section; the others follow.

import { type AbilitySlot, type Build, DT, MOVE, PYROMANCER as P, formOf, ticks } from '../data';
import type { Sim } from '../sim';
import { BTN, type CooldownSlot, type InputCmd, type Unit, type Zone } from '../types';
import { type V3, addScaled, clone, dot, levelDir, normalize, turned, v3 } from '../vec';
import type { HeroLogic } from './index';
import { pressedNow, queuePresses, shoot, startCooldown, takeQueued, ultFromDamage } from './kit';

const OWN_ULT = ['cinderfall', 'emberRain', 'starfallRide'];

interface PyromancerKit {
  /** Kilnbreath: true while the flame is pouring. */
  pouring: boolean;
  /** Kilnbreath: how much fuel is left, in ticks of flame. */
  fuel: number;
  /** Kilnbreath: the tick of the next pulse of damage, so that letting go and pressing again burns no faster. */
  nextPulse: number;
  /** Kilnbreath: the tick from which fuel left unburned starts to come back. */
  refillAt: number;
  /** Kilnbreath: true from the moment the fuel runs dry until its rest is over. */
  dry: boolean;
  /** Double Step: the tick by which the second step must be taken, or 0 when none is owed. */
  stepAgainBy: number;
  /** Starfall Ride: the tick she comes down, or 0 when she is not in the sky. */
  rideUntil: number;
}

const kitOf = (u: Unit): PyromancerKit => u.hero!.kit as PyromancerKit;
const formIn = (build: Readonly<Build>, slot: AbilitySlot): string => formOf('pyromancer', slot, build);
const form = (u: Unit, slot: AbilitySlot): string => formIn(u.hero!.build, slot);
/** The wait of whichever form a build puts on a button. Every form of her three waiting buttons has one. */
const waitIn = (build: Readonly<Build>, slot: CooldownSlot): number =>
  (P as unknown as Record<string, { cooldown: number }>)[formIn(build, slot)]!.cooldown;

// ------------------------------------------------------------ left mouse

const fireBolt = (sim: Sim, u: Unit): void => {
  shoot(sim, u, 'cinderBolt', sim.aim(u), P.cinderBolt, P.cinderBolt.directDamage);
  u.hero!.fireTimer = ticks(P.cinderBolt.interval);
};

/** Spark Fan: a level fan of small bolts, the middle one dead on the crosshair. */
const fireFan = (sim: Sim, u: Unit): void => {
  const S = P.sparkFan;
  const middle = (S.count - 1) / 2;
  for (let i = 0; i < S.count; i++) {
    shoot(sim, u, 'sparkFan', turned(u.yaw, u.pitch, (i - middle) * S.spreadDegrees), S, S.directDamage);
  }
  u.hero!.fireTimer = ticks(S.interval);
};

/** Lingering Cinder: a slower bolt. What it does to the ground is settled where it lands. */
const fireCinder = (sim: Sim, u: Unit): void => {
  const L = P.lingeringCinder;
  shoot(sim, u, 'lingeringCinder', sim.aim(u), L, L.directDamage);
  u.hero!.fireTimer = ticks(L.interval);
};

// ----------------------------------------------------------- right mouse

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

/** Ricochet Lance: the charged beam glances off the first wall it meets and stops at the first enemy. */
const fireRicochet = (sim: Sim, u: Unit): void => {
  const h = u.hero!;
  const L = P.ricochetLance;
  const eye = sim.eye(u);
  const damage = L.minDamage + (L.maxDamage - L.minDamage) * h.charge;
  let from = eye;
  let dir = sim.aim(u);
  let left: number = L.range;
  let end = eye;
  let bounce: V3 | null = null;
  let hits = 0;
  for (let leg = 0; leg < 2; leg++) {
    const stop = sim.shotReach(u.team, from, dir, left);
    // The first enemy standing on this leg, short of whatever ends it.
    let first: Unit | null = null;
    let reach = stop.distance;
    for (const target of sim.units) {
      if (!sim.canBeHit(target) || !sim.isEnemy(u, target)) continue;
      const t = sim.rayUnit(from, dir, target, L.beamRadius);
      if (t < 0 || t > stop.distance || (first && t >= reach)) continue;
      first = target;
      reach = t;
    }
    end = addScaled(from, dir, reach);
    if (first) {
      sim.damage(first, damage, u, 'ricochetLance', end);
      hits = 1;
      break;
    }
    if (stop.barrier) {
      sim.damageBarrier(stop.barrier, damage, u, 'ricochetLance', end);
      break;
    }
    left -= stop.distance;
    if (!stop.wall || leg === 1 || left < 1) break;
    // Off the wall, as light leaves a mirror, with whatever reach is left.
    const n = stop.wall.normal;
    const into = dot(dir, n);
    dir = normalize(v3(dir.x - 2 * into * n.x, dir.y - 2 * into * n.y, dir.z - 2 * into * n.z));
    from = addScaled(end, n, 0.05);
    bounce = end;
  }
  sim.events.push({ type: 'beam', unit: u.id, from: eye, to: end, charge: h.charge, hits, ...(bounce ? { bounce } : {}) });
  h.charging = false;
  h.charge = 0;
  h.fireTimer = Math.max(h.fireTimer, ticks(0.25));
  startCooldown(u, 'alt');
};

/** A full store of Kilnbreath's fuel, in ticks of flame. */
const FULL = ticks(P.kilnbreath.maxDuration);
/** What one pulse of Kilnbreath burns, in ticks of flame. */
const PULSE = ticks(P.kilnbreath.interval);

/**
 * Kilnbreath: one pulse of the flame. It widens as it goes, and burns every enemy inside it that it can
 * reach. A wall ends it, and an enemy wall of light takes the pulse and shelters whoever is behind it.
 */
const flamePulse = (sim: Sim, u: Unit): void => {
  const K = P.kilnbreath;
  const eye = sim.eye(u);
  const dir = sim.aim(u);
  const stop = sim.shotReach(u.team, eye, dir, K.range);
  let hits = 0;
  for (const target of sim.units) {
    if (!sim.canBeHit(target) || !sim.isEnemy(u, target)) continue;
    // Tried at the width the flame has where this one stands.
    const c = sim.center(target);
    const along = (c.x - eye.x) * dir.x + (c.y - eye.y) * dir.y + (c.z - eye.z) * dir.z;
    const t = sim.rayUnit(eye, dir, target, K.startRadius + Math.max(0, along) * K.spread);
    if (t < 0 || t > stop.distance) continue;
    if (!sim.clearShot(eye, target, u.team)) continue;
    sim.damage(target, K.damage, u, 'kilnbreath', c);
    hits++;
  }
  const end = addScaled(eye, dir, stop.distance);
  if (stop.barrier) sim.damageBarrier(stop.barrier, K.damage, u, 'kilnbreath', end);
  sim.events.push({ type: 'ray', unit: u.id, ability: 'kilnbreath', from: eye, to: end, hits });
};

/**
 * Puts the flame out. Fuel left unburned comes back by itself after a pause. A store burned dry needs its
 * whole rest, which is the button's wait.
 */
const endFlame = (sim: Sim, u: Unit): void => {
  const K = P.kilnbreath;
  const k = kitOf(u);
  if (!k.pouring) return;
  k.pouring = false;
  const h = u.hero!;
  h.fireTimer = Math.max(h.fireTimer, ticks(0.2));
  if (k.fuel < PULSE) {
    k.fuel = 0;
    k.dry = true;
    startCooldown(u, 'alt');
  } else {
    k.refillAt = sim.tick + ticks(K.refillPause);
  }
  sim.events.push({ type: 'channelEnd', unit: u.id, ability: 'kilnbreath' });
};

/** Kilnbreath's fuel, at rest: it fills over the button's wait after running dry, and by itself otherwise. */
const restFlame = (sim: Sim, u: Unit): void => {
  const h = u.hero!;
  const k = kitOf(u);
  if (k.dry) {
    if (h.cooldown.alt > 0) {
      k.fuel = h.cooldownMax.alt > 0 ? FULL * (1 - h.cooldown.alt / h.cooldownMax.alt) : 0;
    } else {
      k.fuel = FULL;
      k.dry = false;
    }
  } else if (k.fuel < FULL && sim.tick >= k.refillAt) {
    k.fuel = Math.min(FULL, k.fuel + P.kilnbreath.refillRate);
  }
};

// --------------------------------------------------------------------- Q

/** A ring of frost at a spot: it hurts and roots the enemies it reaches. */
const frostBurst = (sim: Sim, u: Unit, feet: V3, radius: number, damage: number, root: number, ability: string): void => {
  const center = v3(feet.x, feet.y + u.height / 2, feet.z);
  const hits = sim.radialDamage(u, center, radius, () => damage, ability, null, (target) => sim.applyRoot(target, root, 'frostRing'));
  sim.events.push({ type: 'frostRing', unit: u.id, pos: clone(feet), radius, hits });
};

const castFrostRing = (sim: Sim, u: Unit): void => {
  const ring = P.frostRing;
  frostBurst(sim, u, u.pos, ring.radius, ring.damage, ring.rootDuration, 'frostRing');
  startCooldown(u, 'q');
};

/** Thrown Ring: the freeze leaves the hand as a lobbed shot and goes off where it comes down. */
const throwRing = (sim: Sim, u: Unit): void => {
  const T = P.thrownRing;
  shoot(sim, u, 'thrownRing', turned(u.yaw, u.pitch + (T.loftDegrees * Math.PI) / 180, 0), T, 0);
  startCooldown(u, 'q');
};

/** Rimewall: a wall of ice on the ground ahead. It stops shots and holds no one. */
const raiseRimewall = (sim: Sim, u: Unit): void => {
  const R = P.rimewall;
  const fwd = levelDir(u.yaw);
  const chest = v3(u.pos.x, u.pos.y + 0.9, u.pos.z);
  // No further off than the first wall ahead, and standing on the ground even when she is in the air.
  const wall = sim.collision.raycast(chest, fwd, R.placeDistance + 0.3);
  const out = wall ? Math.max(0.6, wall.distance - 0.3) : R.placeDistance;
  const over = addScaled(chest, fwd, out);
  const floor = sim.collision.raycast(over, v3(0, -1, 0), 8);
  const pos = v3(over.x, (floor ? over.y - floor.distance : u.pos.y) + R.halfHeight, over.z);
  sim.addBarrier(u, 'rimewall', pos, u.yaw, R.halfWidth, R.halfHeight, R.hp, R.duration);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'rimewall', pos, dir: fwd, target: null });
  startCooldown(u, 'q');
};

// --------------------------------------------------------------------- F

/** The way a teleport goes: where the hero looks, kept level when that would drive them into the floor. */
const stepDir = (sim: Sim, u: Unit): V3 => {
  let dir = sim.aim(u);
  // Looking at the floor while standing on it would go nowhere, so stay level instead.
  if (dir.y < 0 && u.grounded) dir = normalize(v3(dir.x, 0, dir.z));
  if (Math.hypot(dir.x, dir.y, dir.z) < 0.5) dir = normalize(v3(-Math.sin(u.yaw), 0, -Math.cos(u.yaw)));
  return dir;
};

const castEmberstep = (sim: Sim, u: Unit): void => {
  const E = P.emberstep;
  const path: V3[] = [];
  sim.blink(u, stepDir(sim, u), E.distance, path);
  // The ground along her way is left burning, up a stair or a slope as on the level: a row of patches, each on
  // whatever floor lies under her path.
  const legs = path.slice(1).map((to, i) => Math.hypot(to.x - path[i]!.x, to.y - path[i]!.y, to.z - path[i]!.z));
  const gone = legs.reduce((a, b) => a + b, 0);
  const patches = Math.max(1, Math.round(gone / E.trailStep));
  for (let i = 0, leg = 0, before = 0; i <= patches; i++) {
    const at = (gone * i) / patches;
    while (leg < legs.length - 1 && before + legs[leg]! < at) before += legs[leg++]!;
    const a = path[leg]!, b = path[Math.min(leg + 1, path.length - 1)]!;
    const t = legs[leg] ? Math.min(1, (at - before) / legs[leg]!) : 1;
    const over = v3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t + 0.4, a.z + (b.z - a.z) * t);
    const floor = sim.collision.raycast(over, v3(0, -1, 0), E.dropReach + 0.4);
    if (floor) sim.addZone(u, 'emberTrail', v3(over.x, over.y - floor.distance, over.z), E.trailRadius, E.trailDuration, E.burnInterval);
  }
  startCooldown(u, 'f');
};

/** Scorched Exit: a shorter step, and the spot left behind goes up a moment later. */
const castScorchedExit = (sim: Sim, u: Unit): void => {
  const X = P.scorchedExit;
  const left = clone(u.pos);
  sim.blink(u, stepDir(sim, u), X.distance);
  const strike = sim.scheduleStrike(u, 'scorchedExit', left, X.radius, X.delay);
  sim.events.push({ type: 'strikeCall', unit: u.id, strike: strike.id, kind: 'scorchedExit', pos: strike.pos, radius: X.radius, delay: X.delay, yaw: 0, length: 0 });
  startCooldown(u, 'f');
};

/** Double Step: a short step now, and a second one owed for a moment after. The wait starts with the second. */
const castDoubleStep = (sim: Sim, u: Unit): void => {
  const D = P.doubleStep;
  const k = kitOf(u);
  sim.blink(u, stepDir(sim, u), D.distance);
  if (k.stepAgainBy > 0) {
    k.stepAgainBy = 0;
    startCooldown(u, 'f');
  } else {
    k.stepAgainBy = sim.tick + ticks(D.window);
  }
  if (!flameOwnsMeter(u)) u.hero!.gauge = k.stepAgainBy > 0 ? 1 : 0;
};

/** True while Kilnbreath has the meter under the crosshair: while it pours, and until its fuel is back. */
const flameOwnsMeter = (u: Unit): boolean => form(u, 'alt') === 'kilnbreath' && (kitOf(u).pouring || kitOf(u).fuel < FULL);

/** The second step was not taken in time. One step costs a shorter wait than two. */
const forfeitSecondStep = (u: Unit): void => {
  const D = P.doubleStep;
  kitOf(u).stepAgainBy = 0;
  startCooldown(u, 'f', D.cooldown * D.oneStepCooldownShare);
};

// --------------------------------------------------------------------- E

const callMeteor = (sim: Sim, u: Unit, at: V3): void => {
  const fall = P.cinderfall;
  const strike = sim.scheduleStrike(u, 'cinderfall', at, fall.radius, fall.delay);
  sim.events.push({ type: 'meteorCall', unit: u.id, strike: strike.id, pos: strike.pos, radius: fall.radius, delay: fall.delay });
};

/** Ember Rain: a circle that lets one small meteor fall at every pulse. */
const callRain = (sim: Sim, u: Unit, at: V3): void => {
  const R = P.emberRain;
  sim.addZone(u, 'emberRain', at, R.radius, R.count * R.interval, R.interval);
};

/** Starfall Ride: she is gone into the sky, out of everyone's reach, until the meteor brings her down on the circle. */
const startRide = (sim: Sim, u: Unit, at: V3): void => {
  const R = P.starfallRide;
  const strike = sim.scheduleStrike(u, 'starfallRide', sim.roomToStand(u, at), R.radius, R.delay);
  sim.addEffect(u, 'phased', u, 'starfallRide', R.delay + 0.5);
  // Held where she was: no walking, jumping or falling until the landing ends it.
  sim.startDash(u, 'starfallRide', v3(), R.delay + 0.5, false, false);
  kitOf(u).rideUntil = strike.impactTick;
  sim.events.push({ type: 'strikeCall', unit: u.id, strike: strike.id, kind: 'starfallRide', pos: strike.pos, radius: R.radius, delay: R.delay, yaw: 0, length: 0 });
};

/**
 * Where the rain's next meteor comes down. The spots fill the circle evenly,
 * in an order that jumps about, and each rain is turned a different way, so it
 * cannot be learned by heart. Nothing here is left to chance: the same rain
 * falls the same way on every machine.
 */
const emberSpot = (zone: Zone, index: number): V3 => {
  const R = P.emberRain;
  const n = (index * 7) % R.count;
  const out = (zone.radius - R.emberRadius * 0.5) * Math.sqrt((n + 0.5) / R.count);
  const angle = n * 2.399963 + zone.startTick * 0.618;
  return v3(zone.pos.x + Math.cos(angle) * out, zone.pos.y, zone.pos.z + Math.sin(angle) * out);
};

/** A blast on the ground that is strongest in the middle. */
const groundBlast = (sim: Sim, owner: Unit, pos: V3, radius: number, center: number, edge: number, ability: string): number =>
  sim.radialDamage(owner, v3(pos.x, pos.y + 0.6, pos.z), radius, (share) => center + (edge - center) * share, ability);

export const pyromancer: HeroLogic = {
  numbers: P,
  cooldowns: { alt: P.kilnbreath.cooldown, q: P.frostRing.cooldown, f: P.emberstep.cooldown },

  cooldownsFor(build) {
    return { alt: waitIn(build, 'alt'), q: waitIn(build, 'q'), f: waitIn(build, 'f') };
  },

  createKit(): PyromancerKit {
    return { pouring: false, fuel: FULL, nextPulse: 0, refillAt: 0, dry: false, stepAgainBy: 0, rideUntil: 0 };
  },

  moveSpeedFactor(u) {
    if (u.hero!.charging) return form(u, 'alt') === 'ricochetLance' ? P.ricochetLance.moveSpeedWhileCharging : P.flameLance.moveSpeedWhileCharging;
    return kitOf(u).pouring ? P.kilnbreath.moveSpeedWhileFiring : 1;
  },

  tick(sim: Sim, u: Unit, cmd: InputCmd) {
    const h = u.hero!;
    const k = kitOf(u);
    const held = cmd.buttons;
    // In the sky on a Starfall Ride there is nothing to press: the landing ends it.
    if (k.rideUntil > 0) return;
    const pressed = pressedNow(u, cmd);
    queuePresses(u, pressed);
    const ult = form(u, 'ult');
    const ultRange = ult === 'emberRain' ? P.emberRain.range : ult === 'starfallRide' ? P.starfallRide.range : P.cinderfall.range;
    const lance = form(u, 'alt') === 'ricochetLance' ? P.ricochetLance : P.flameLance;
    if (k.stepAgainBy > 0 && sim.tick >= k.stepAgainBy) forfeitSecondStep(u);
    // The meter shows how long the second step is still owed. A flame not yet back to full keeps the meter for itself.
    if (form(u, 'f') === 'doubleStep' && !flameOwnsMeter(u)) h.gauge = k.stepAgainBy > 0 ? (k.stepAgainBy - sim.tick) / ticks(P.doubleStep.window) : 0;

    // The ultimate: E marks a circle, left mouse confirms, right mouse or E cancels.
    let altUsed = false;
    if (h.targeting) {
      h.targetPos = sim.aimGroundPoint(u, ultRange);
      if (pressed & BTN.FIRE && h.targetPos) {
        if (ult === 'emberRain') callRain(sim, u, h.targetPos);
        else if (ult === 'starfallRide') startRide(sim, u, h.targetPos);
        else callMeteor(sim, u, h.targetPos);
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
      endFlame(sim, u);
      h.targetPos = sim.aimGroundPoint(u, ultRange);
      sim.events.push({ type: 'ultTargetStart', unit: u.id });
    }

    const flame = form(u, 'alt') === 'kilnbreath';
    if (!h.targeting) {
      if (flame) {
        // Kilnbreath: burns for as long as right mouse is held and there is fuel to burn.
        if (k.pouring) {
          if (!(held & BTN.ALT)) {
            endFlame(sim, u);
          } else if (sim.tick >= k.nextPulse) {
            k.fuel -= PULSE;
            k.nextPulse = sim.tick + PULSE;
            flamePulse(sim, u);
            if (k.fuel < PULSE) endFlame(sim, u);
          }
        } else {
          restFlame(sim, u);
          if (pressed & BTN.ALT && !altUsed) h.buffer.alt = ticks(MOVE.abilityBufferTime);
          if (h.buffer.alt > 0 && held & BTN.ALT && !k.dry && k.fuel >= PULSE) {
            h.buffer.alt = 0;
            k.pouring = true;
            // A flame lit again at once waits for the beat of the last one.
            k.nextPulse = Math.max(k.nextPulse, sim.tick);
            sim.events.push({ type: 'channelStart', unit: u.id, ability: 'kilnbreath', target: 0 });
            if (sim.tick >= k.nextPulse) {
              k.fuel -= PULSE;
              k.nextPulse = sim.tick + PULSE;
              flamePulse(sim, u);
              if (k.fuel < PULSE) endFlame(sim, u);
            }
          }
        }
      } else if (h.charging) {
        // Scorchlance and Ricochet Lance: hold to charge, release to fire.
        h.charge = Math.min(1, h.charge + DT / lance.chargeTime);
        if (!(held & BTN.ALT)) {
          if (lance === P.ricochetLance) fireRicochet(sim, u);
          else fireLance(sim, u);
        }
      } else {
        if (pressed & BTN.ALT && !altUsed) h.buffer.alt = ticks(MOVE.abilityBufferTime);
        if (h.buffer.alt > 0 && held & BTN.ALT && h.cooldown.alt === 0) {
          h.charging = true;
          h.charge = 0;
          h.buffer.alt = 0;
          sim.events.push({ type: 'chargeStart', unit: u.id });
        }
      }

      // Left mouse, unless the right is busy.
      if (held & BTN.FIRE && !h.charging && !k.pouring && h.fireTimer === 0) {
        const primary = form(u, 'primary');
        if (primary === 'sparkFan') fireFan(sim, u);
        else if (primary === 'lingeringCinder') fireCinder(sim, u);
        else fireBolt(sim, u);
      }
    }

    if (flame) {
      // The meter under the crosshair is the fuel: it empties as she pours and is put away once it is full again.
      // While she marks a spot for her ultimate the fuel still comes back.
      if (h.targeting) restFlame(sim, u);
      if (k.pouring || k.fuel < FULL) h.gauge = Math.max(0.001, k.fuel / FULL);
      else if (form(u, 'f') !== 'doubleStep') h.gauge = 0;
    }

    // A ride that began this tick has taken her out of the fight already.
    if (k.rideUntil > 0) return;

    if (takeQueued(u, 'q')) {
      const q = form(u, 'q');
      if (q === 'thrownRing') throwRing(sim, u);
      else if (q === 'rimewall') raiseRimewall(sim, u);
      else castFrostRing(sim, u);
    }
    if (h.buffer.f > 0 && h.cooldown.f === 0 && !sim.isFrozen(u)) {
      h.buffer.f = 0;
      const f = form(u, 'f');
      if (f === 'scorchedExit') castScorchedExit(sim, u);
      else if (f === 'doubleStep') castDoubleStep(sim, u);
      else castEmberstep(sim, u);
    }
  },

  onProjectileHit(sim, p, at, normal, hitUnit, hitBarrier) {
    const owner = sim.unit(p.owner);
    if (!owner) return;
    sim.events.push({ type: 'impact', kind: p.kind, pos: at, normal, hitUnit: hitUnit?.id ?? null, projectile: p.id });

    if (p.kind === 'thrownRing') {
      // The ring goes off on the ground under wherever the shot stopped.
      const T = P.thrownRing;
      const lifted = addScaled(at, normal, 0.15);
      const floor = sim.collision.raycast(lifted, v3(0, -1, 0), 6);
      const feet = floor ? v3(lifted.x, lifted.y - floor.distance, lifted.z) : lifted;
      frostBurst(sim, owner, feet, T.ringRadius, T.damage, T.rootDuration, 'thrownRing');
      return;
    }

    if (p.kind === 'lingeringCinder') {
      const L = P.lingeringCinder;
      if (hitUnit) sim.damage(hitUnit, L.directDamage, owner, 'lingeringCinder', at);
      // A shield puts the bolt out. Anywhere else, the ground under where it stopped is set alight.
      if (hitBarrier) return;
      const lifted = addScaled(at, normal, 0.15);
      const floor = sim.collision.raycast(lifted, v3(0, -1, 0), L.dropReach);
      if (floor) sim.addZone(owner, 'cinderPatch', v3(lifted.x, lifted.y - floor.distance, lifted.z), L.patchRadius, L.patchDuration, L.burnInterval);
      return;
    }

    const fan = p.kind === 'sparkFan';
    const bolt = fan ? P.sparkFan : P.cinderBolt;
    if (hitUnit) sim.damage(hitUnit, bolt.directDamage, owner, fan ? 'sparkFan' : 'cinderBolt', at);
    // The burst starts a hair off the surface so walls do not shadow it.
    const center = addScaled(at, normal, 0.08);
    sim.radialDamage(
      owner,
      center,
      bolt.burstRadius,
      (edge) => bolt.burstDamage * (1 - (1 - bolt.burstEdgeShare) * edge),
      fan ? 'sparkBurst' : 'cinderBurst',
      hitUnit,
      undefined,
      hitBarrier,
    );
  },

  onStrikeLand(sim, s) {
    const owner = sim.unit(s.owner);
    if (!owner) return;
    if (s.kind === 'cinderfall') {
      const fall = P.cinderfall;
      const hits = groundBlast(sim, owner, s.pos, s.radius, fall.centerDamage, fall.edgeDamage, 'cinderfall');
      sim.events.push({ type: 'meteorImpact', strike: s.id, pos: s.pos, radius: s.radius, hits });
      return;
    }
    if (s.kind === 'starfallRide' && owner.alive) {
      // She comes down with it, on the spot, and is back in the fight.
      if (owner.hero!.dash?.ability === 'starfallRide') sim.endDash(owner, 'done');
      sim.removeEffects(owner, 'starfallRide', 'phased');
      sim.teleport(owner, v3(s.pos.x, s.pos.y + 0.05, s.pos.z));
      kitOf(owner).rideUntil = 0;
      owner.hero!.fireTimer = Math.max(owner.hero!.fireTimer, ticks(0.3));
    }
    const blast = s.kind === 'ember' ? P.emberRain : s.kind === 'starfallRide' ? P.starfallRide : P.scorchedExit;
    const hits = groundBlast(sim, owner, s.pos, s.radius, blast.centerDamage, blast.edgeDamage, s.kind === 'ember' ? 'emberRain' : s.kind);
    sim.events.push({ type: 'strikeLand', strike: s.id, kind: s.kind, pos: s.pos, radius: s.radius, yaw: 0, length: 0, hits });
  },

  onZonePulse(sim, zone) {
    const owner = sim.unit(zone.owner);
    if (!owner) return;
    if (zone.kind === 'cinderPatch') {
      // Burning ground. The burn is one effect however many patches someone stands in, so it never doubles.
      const L = P.lingeringCinder;
      for (const t of sim.units) {
        if (!sim.canBeHit(t) || !sim.isEnemy(owner, t) || !sim.inCircle(zone.pos, zone.radius, t)) continue;
        sim.addEffect(t, 'dot', owner, 'lingeringCinder', L.burnInterval + 0.1, L.burnDamage, L.burnInterval);
      }
      return;
    }
    if (zone.kind === 'emberTrail') {
      // The trail of an Emberstep. Like burning ground, it is one burn however many of its patches someone stands in.
      const E = P.emberstep;
      for (const t of sim.units) {
        if (!sim.canBeHit(t) || !sim.isEnemy(owner, t) || !sim.inCircle(zone.pos, zone.radius, t)) continue;
        sim.addEffect(t, 'dot', owner, 'emberstep', E.burnInterval + 0.1, E.burnDamage, E.burnInterval);
      }
      return;
    }
    if (zone.kind !== 'emberRain') return;
    const R = P.emberRain;
    const spot = emberSpot(zone, Math.round((sim.tick - zone.startTick) / zone.interval));
    // Each meteor lands on whatever ground lies under its spot: a step up, a ledge, the yard below.
    const floor = sim.collision.raycast(v3(spot.x, zone.pos.y + 5, spot.z), v3(0, -1, 0), 12);
    if (!floor) return;
    const at = v3(spot.x, zone.pos.y + 5 - floor.distance, spot.z);
    const strike = sim.scheduleStrike(owner, 'ember', at, R.emberRadius, R.fallTime);
    sim.events.push({ type: 'strikeCall', unit: owner.id, strike: strike.id, kind: 'ember', pos: strike.pos, radius: R.emberRadius, delay: R.fallTime, yaw: 0, length: 0 });
  },

  onDamageDealt(sim, u, amount, ability, target) {
    ultFromDamage(sim, u, amount, ability, target, P, OWN_ULT);
  },

  onInterrupt(sim, u) {
    // A stun or a defeat throws away a half-charged lance and an unplaced meteor, and puts the flame out. The charge is kept.
    const h = u.hero!;
    h.charging = false;
    h.charge = 0;
    h.targeting = false;
    h.targetPos = null;
    endFlame(sim, u);
  },

  onRespawn(_sim, u) {
    const k = kitOf(u);
    k.stepAgainBy = 0;
    k.rideUntil = 0;
    k.pouring = false;
    k.fuel = FULL;
    k.refillAt = 0;
    k.dry = false;
  },
};
