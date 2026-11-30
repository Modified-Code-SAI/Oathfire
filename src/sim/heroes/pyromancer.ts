// The pyromancer. Striker: area damage and a quick escape. (Display names live in data.ts.)
//
// Each button has more than one form, and the hero's build says which is in
// play. The standard forms come first in every section; the others follow.

import { type AbilitySlot, type Build, DT, MOVE, PYROMANCER as P, formOf, ticks } from '../data';
import type { Sim } from '../sim';
import { BTN, type InputCmd, type Unit, type Zone } from '../types';
import { type V3, addScaled, clone, normalize, turned, v3 } from '../vec';
import type { HeroLogic } from './index';
import { pressedNow, queuePresses, shoot, startCooldown, takeQueued, ultFromDamage } from './kit';

const OWN_ULT = ['cinderfall', 'emberRain'];

interface PyromancerKit {
  /** Ticks the Searing Sweep has been burning, this one included, or 0 while it is off. */
  sweep: number;
}

const kitOf = (u: Unit): PyromancerKit => u.hero!.kit as PyromancerKit;
const formIn = (build: Readonly<Build>, slot: AbilitySlot): string => formOf('pyromancer', slot, build);
const form = (u: Unit, slot: AbilitySlot): string => formIn(u.hero!.build, slot);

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

/** Searing Sweep: one pulse of the held beam, burning everyone it passes through. */
const sweepPulse = (sim: Sim, u: Unit): void => {
  const S = P.searingSweep;
  const eye = sim.eye(u);
  const dir = sim.aim(u);
  const stop = sim.shotReach(u.team, eye, dir, S.range);
  let hits = 0;
  for (const target of sim.units) {
    if (!sim.canBeHit(target) || !sim.isEnemy(u, target)) continue;
    const t = sim.rayUnit(eye, dir, target, S.beamRadius);
    if (t < 0 || t > stop.distance) continue;
    // The beam is wide, so its edge can reach round a shield that its middle has struck. A shield still shelters whoever is behind it.
    if (sim.barrierBetween(eye, sim.center(target), u.team)) continue;
    sim.damage(target, S.damage, u, 'searingSweep', addScaled(eye, dir, t));
    hits++;
  }
  const end = addScaled(eye, dir, stop.distance);
  if (stop.barrier) sim.damageBarrier(stop.barrier, S.damage, u, 'searingSweep', end);
  sim.events.push({ type: 'ray', unit: u.id, ability: 'searingSweep', from: eye, to: end, hits });
};

/** Puts the beam out. The longer it burned, the longer the wait for the next. */
const endSweep = (sim: Sim, u: Unit): void => {
  const S = P.searingSweep;
  const k = kitOf(u);
  if (k.sweep === 0) return;
  const used = Math.min(1, k.sweep / ticks(S.maxDuration));
  k.sweep = 0;
  const h = u.hero!;
  h.gauge = 0;
  h.fireTimer = Math.max(h.fireTimer, ticks(0.2));
  startCooldown(u, 'alt', S.cooldown * Math.max(S.shortestCooldownShare, used));
  sim.events.push({ type: 'channelEnd', unit: u.id, ability: 'searingSweep' });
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
  sim.blink(u, stepDir(sim, u), P.emberstep.distance);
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
  cooldowns: { alt: P.flameLance.cooldown, q: P.frostRing.cooldown, f: P.emberstep.cooldown },

  cooldownsFor(build) {
    return {
      alt: formIn(build, 'alt') === 'searingSweep' ? P.searingSweep.cooldown : P.flameLance.cooldown,
      q: formIn(build, 'q') === 'thrownRing' ? P.thrownRing.cooldown : P.frostRing.cooldown,
      f: formIn(build, 'f') === 'scorchedExit' ? P.scorchedExit.cooldown : P.emberstep.cooldown,
    };
  },

  createKit(): PyromancerKit {
    return { sweep: 0 };
  },

  moveSpeedFactor(u) {
    if (u.hero!.charging) return P.flameLance.moveSpeedWhileCharging;
    return kitOf(u).sweep > 0 ? P.searingSweep.moveSpeedWhileFiring : 1;
  },

  tick(sim: Sim, u: Unit, cmd: InputCmd) {
    const h = u.hero!;
    const k = kitOf(u);
    const held = cmd.buttons;
    const pressed = pressedNow(u, cmd);
    queuePresses(u, pressed);
    const rain = form(u, 'ult') === 'emberRain';
    const ultRange = rain ? P.emberRain.range : P.cinderfall.range;

    // The ultimate: E marks a circle, left mouse confirms, right mouse or E cancels.
    let altUsed = false;
    if (h.targeting) {
      h.targetPos = sim.aimGroundPoint(u, ultRange);
      if (pressed & BTN.FIRE && h.targetPos) {
        if (rain) callRain(sim, u, h.targetPos);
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
      endSweep(sim, u);
      h.targetPos = sim.aimGroundPoint(u, ultRange);
      sim.events.push({ type: 'ultTargetStart', unit: u.id });
    }

    if (!h.targeting) {
      if (form(u, 'alt') === 'searingSweep') {
        // Searing Sweep: burns for as long as right mouse is held, up to its limit.
        const S = P.searingSweep;
        if (k.sweep > 0) {
          if (!(held & BTN.ALT) || k.sweep >= ticks(S.maxDuration)) {
            endSweep(sim, u);
          } else {
            // The first pulse came with the press; the rest follow at an even beat.
            k.sweep++;
            if ((k.sweep - 1) % ticks(S.interval) === 0) sweepPulse(sim, u);
            h.gauge = 1 - k.sweep / ticks(S.maxDuration);
          }
        } else {
          if (pressed & BTN.ALT && !altUsed) h.buffer.alt = ticks(MOVE.abilityBufferTime);
          if (h.buffer.alt > 0 && held & BTN.ALT && h.cooldown.alt === 0) {
            h.buffer.alt = 0;
            k.sweep = 1;
            h.gauge = 1;
            sim.events.push({ type: 'channelStart', unit: u.id, ability: 'searingSweep', target: 0 });
            sweepPulse(sim, u);
          }
        }
      } else if (h.charging) {
        // Scorchlance: hold to charge, release to fire.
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

      // Left mouse, unless the right is busy.
      if (held & BTN.FIRE && !h.charging && k.sweep === 0 && h.fireTimer === 0) {
        if (form(u, 'primary') === 'sparkFan') fireFan(sim, u);
        else fireBolt(sim, u);
      }
    }

    if (takeQueued(u, 'q')) {
      if (form(u, 'q') === 'thrownRing') throwRing(sim, u);
      else castFrostRing(sim, u);
    }
    if (h.buffer.f > 0 && h.cooldown.f === 0 && !sim.isFrozen(u)) {
      h.buffer.f = 0;
      if (form(u, 'f') === 'scorchedExit') castScorchedExit(sim, u);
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
    const hits =
      s.kind === 'ember'
        ? groundBlast(sim, owner, s.pos, s.radius, P.emberRain.centerDamage, P.emberRain.edgeDamage, 'emberRain')
        : groundBlast(sim, owner, s.pos, s.radius, P.scorchedExit.centerDamage, P.scorchedExit.edgeDamage, 'scorchedExit');
    sim.events.push({ type: 'strikeLand', strike: s.id, kind: s.kind, pos: s.pos, radius: s.radius, yaw: 0, length: 0, hits });
  },

  onZonePulse(sim, zone) {
    const owner = sim.unit(zone.owner);
    if (!owner || zone.kind !== 'emberRain') return;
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
    // A stun or a defeat throws away a half-charged lance and an unplaced meteor, and puts the beam out. The charge is kept.
    const h = u.hero!;
    h.charging = false;
    h.charge = 0;
    h.targeting = false;
    h.targetPos = null;
    endSweep(sim, u);
  },
};
