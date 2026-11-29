// The cleric. Mender: bolts of light, an aimed heal, a healing circle, a flight
// to an ally's side and a team-wide rescue. (Display names live in data.ts.)

import { CLERIC as C, ticks } from '../data';
import type { Sim } from '../sim';
import { BTN, type InputCmd, type Unit } from '../types';
import { type V3, len, levelDir, scale, sub, v3 } from '../vec';
import type { HeroLogic } from './index';
import {
  groundAim,
  pressedNow,
  queuePresses,
  shoot,
  startCooldown,
  takeQueued,
  ultFromDamage,
  ultFromHealing,
} from './kit';

const OWN_ULT = ['chorusOfDawn'];

interface ClericKit {
  /** Unit id of the ally being flown to, or 0. */
  flyTo: number;
}

const kitOf = (u: Unit): ClericKit => u.hero!.kit as ClericKit;

const mendingLight = (sim: Sim, u: Unit): void => {
  const M = C.mendingLight;
  const ally = sim.pickAlly(u, M.range, M.coneDegrees);
  if (!ally) return; // Nobody to heal: nothing is spent, and holding the button keeps looking.
  sim.heal(ally, M.heal, u, 'mendingLight');
  sim.events.push({ type: 'cast', unit: u.id, ability: 'mendingLight', pos: sim.center(ally), dir: sim.aim(u), target: ally.id });
  startCooldown(u, 'alt');
};

/** The velocity that carries a flying cleric toward an ally: at a point a little above them until close. */
const flightVel = (sim: Sim, u: Unit, ally: Unit): V3 => {
  const V = C.wingedVow;
  const to = sub(sim.center(ally), sim.center(u));
  to.y += Math.min(V.flightLift, Math.hypot(to.x, to.z) * 0.4);
  return scale(to, V.speed / Math.max(1e-3, len(to)));
};

const wingedVow = (sim: Sim, u: Unit): void => {
  const V = C.wingedVow;
  const k = kitOf(u);
  const ally = sim.pickAlly(u, V.range, V.coneDegrees);
  if (ally) {
    k.flyTo = ally.id;
    // A flight does not stop at the first thing it bumps: it slides up and over.
    sim.startDash(u, 'wingedVow', flightVel(sim, u, ally), V.maxTime, false, false);
  } else {
    // No ally in view: a short dash forward, and the cleric's own shield.
    const fwd = levelDir(u.yaw);
    k.flyTo = 0;
    sim.startDash(u, 'wingedVow', v3(fwd.x * V.hopSpeed, 0, fwd.z * V.hopSpeed), V.hopTime);
  }
  sim.events.push({ type: 'cast', unit: u.id, ability: 'wingedVow', pos: v3(u.pos.x, u.pos.y, u.pos.z), dir: sim.aim(u), target: ally ? ally.id : null });
  startCooldown(u, 'f');
};

/** Mid-flight: keep heading for the ally, and stop on reaching them. */
const steerFlight = (sim: Sim, u: Unit): void => {
  const V = C.wingedVow;
  const k = kitOf(u);
  const ally = sim.unit(k.flyTo);
  if (!ally || !ally.alive) {
    sim.endDash(u, 'done');
    return;
  }
  if (len(sub(sim.center(ally), sim.center(u))) <= V.arriveDistance) sim.endDash(u, 'done');
  else u.hero!.dash!.vel = flightVel(sim, u, ally);
};

const chorusOfDawn = (sim: Sim, u: Unit): void => {
  const X = C.chorusOfDawn;
  const eye = sim.eye(u);
  let hits = 0;
  for (const t of sim.units) {
    if (!t.alive || !sim.isAllyHero(u, t)) continue;
    if (t !== u && (sim.distanceToUnit(eye, t) > X.range || !sim.canSee(eye, t))) continue;
    sim.cleanse(t);
    sim.heal(t, X.heal, u, 'chorusOfDawn');
    sim.addEffect(t, 'hot', u, 'chorusOfDawn', X.mendDuration, X.mend, X.mendInterval);
    hits++;
  }
  u.hero!.ult = 0;
  sim.events.push({ type: 'burst', unit: u.id, ability: 'chorusOfDawn', pos: v3(u.pos.x, u.pos.y, u.pos.z), radius: X.range, hits });
};

export const cleric: HeroLogic = {
  numbers: C,
  cooldowns: { alt: C.mendingLight.cooldown, q: C.vigil.cooldown, f: C.wingedVow.cooldown },

  createKit(): ClericKit {
    return { flyTo: 0 };
  },

  moveSpeedFactor() {
    return 1;
  },

  tick(sim: Sim, u: Unit, cmd: InputCmd) {
    const h = u.hero!;
    const k = kitOf(u);
    const held = cmd.buttons;
    const pressed = pressedNow(u, cmd);
    queuePresses(u, pressed);

    if (h.dash?.ability === 'wingedVow' && k.flyTo) steerFlight(sim, u);

    // Rebuke.
    if (held & BTN.FIRE && h.fireTimer === 0) {
      shoot(sim, u, 'rebuke', sim.aim(u), C.rebuke, C.rebuke.damage);
      h.fireTimer = ticks(C.rebuke.interval);
    }

    // Mending Light: held, it heals again each time it comes off cooldown.
    if (held & BTN.ALT && h.cooldown.alt === 0) mendingLight(sim, u);

    if (takeQueued(u, 'q')) {
      const V = C.vigil;
      sim.addZone(u, 'vigil', groundAim(sim, u, V.range), V.radius, V.duration, V.interval);
      startCooldown(u, 'q');
    }

    if (h.buffer.f > 0 && h.cooldown.f === 0 && !h.dash && !sim.isFrozen(u)) {
      h.buffer.f = 0;
      wingedVow(sim, u);
    }

    if (pressed & BTN.ULT && h.ult >= 100) chorusOfDawn(sim, u);
  },

  onZonePulse(sim, zone) {
    const owner = sim.unit(zone.owner);
    if (!owner || zone.kind !== 'vigil') return;
    for (const t of sim.units) {
      if (t.alive && sim.isAllyHero(owner, t) && sim.inCircle(zone.pos, zone.radius, t)) {
        sim.heal(t, C.vigil.heal, owner, 'vigil');
      }
    }
  },

  onDashEnd(sim, u, dash) {
    if (dash.ability !== 'wingedVow') return;
    const V = C.wingedVow;
    const k = kitOf(u);
    const ally = k.flyTo ? sim.unit(k.flyTo) : undefined;
    k.flyTo = 0;
    if (!u.alive) return;
    if (ally && ally.alive && sim.distanceToUnit(sim.center(u), ally) <= V.shieldReach) {
      sim.addShield(ally, V.allyShield, V.shieldDuration, u, 'wingedVow');
    }
    sim.addShield(u, V.selfShield, V.shieldDuration, u, 'wingedVow');
  },

  onRespawn(_sim, u) {
    kitOf(u).flyTo = 0;
  },

  onProjectileHit(sim, p, at, normal, hitUnit) {
    const owner = sim.unit(p.owner);
    if (!owner) return;
    sim.events.push({ type: 'impact', kind: p.kind, pos: at, normal, hitUnit: hitUnit?.id ?? null, projectile: p.id });
    if (hitUnit) sim.damage(hitUnit, C.rebuke.damage, owner, 'rebuke', at);
  },

  onStrikeLand() {},

  onDamageDealt(sim, u, amount, ability, target) {
    ultFromDamage(sim, u, amount, ability, target, C, OWN_ULT);
  },

  onHealDone(sim, u, amount, ability, target) {
    ultFromHealing(sim, u, amount, ability, target, C, OWN_ULT);
  },
};
