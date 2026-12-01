// The cleric. Mender: bolts of light, an aimed heal, a healing circle, a shield of
// holy light for an ally and herself, and a team-wide rescue. (Display names live in data.ts.)
//
// Each button has more than one form, and the hero's build says which is in
// play. The standard forms come first in every section; the others follow.

import { type AbilitySlot, type Build, CLERIC as C, formOf, ticks } from '../data';
import type { Sim } from '../sim';
import { BTN, type CooldownSlot, type InputCmd, type Unit } from '../types';
import { type V3, addScaled, clone, len, levelDir, scale, sub, v3 } from '../vec';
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

const OWN_ULT = ['chorusOfDawn', 'dirgeOfDusk', 'anoint'];

interface ClericKit {
  /** Unit id of the ally being flown to, or 0. */
  flyTo: number;
  /** Reproach: 1 while the beam is on, else 0. */
  beam: number;
  /** Carried Vigil: the id of the circle on the move and of whoever carries it, or 0. */
  carriedZone: number;
  carriedBy: number;
}

const kitOf = (u: Unit): ClericKit => u.hero!.kit as ClericKit;
const formIn = (build: Readonly<Build>, slot: AbilitySlot): string => formOf('cleric', slot, build);
const form = (u: Unit, slot: AbilitySlot): string => formIn(u.hero!.build, slot);
/** The wait of whichever form a build puts on a button. Every form of her three waiting buttons has one. */
const waitIn = (build: Readonly<Build>, slot: CooldownSlot): number =>
  (C as unknown as Record<string, { cooldown: number }>)[formIn(build, slot)]!.cooldown;

// ------------------------------------------------------------ left mouse

/** Reproach: one pulse of the held beam, into the first enemy it meets. */
const beamPulse = (sim: Sim, u: Unit): void => {
  const R = C.reproach;
  const eye = sim.eye(u);
  const dir = sim.aim(u);
  const stop = sim.shotReach(u.team, eye, dir, R.range);
  let first: Unit | null = null;
  let reach = stop.distance;
  for (const t of sim.units) {
    if (!sim.canBeHit(t) || !sim.isEnemy(u, t)) continue;
    const d = sim.rayUnit(eye, dir, t, R.beamRadius);
    if (d < 0 || d > stop.distance || (first && d >= reach)) continue;
    first = t;
    reach = d;
  }
  const end = addScaled(eye, dir, reach);
  if (first) sim.damage(first, R.damage, u, 'reproach', end);
  else if (stop.barrier) sim.damageBarrier(stop.barrier, R.damage, u, 'reproach', end);
  sim.events.push({ type: 'ray', unit: u.id, ability: 'reproach', from: eye, to: end, hits: first ? 1 : 0 });
};

const endBeam = (sim: Sim, u: Unit): void => {
  const k = kitOf(u);
  if (k.beam === 0) return;
  k.beam = 0;
  sim.events.push({ type: 'channelEnd', unit: u.id, ability: 'reproach' });
};

/** Tithing Light: the most hurt ally near her, herself included, or null if all are whole. */
const mostHurtNear = (sim: Sim, u: Unit, range: number): Unit | null => {
  const from = sim.center(u);
  let best: Unit | null = null;
  let bestShare = 1;
  for (const t of sim.units) {
    if (!t.alive || t.removed || !sim.isAllyHero(u, t)) continue;
    const share = t.hp / t.maxHp;
    if (share >= bestShare || (t !== u && sim.distanceToUnit(from, t) > range)) continue;
    best = t;
    bestShare = share;
  }
  return best;
};

// ----------------------------------------------------------- right mouse

const mendingLight = (sim: Sim, u: Unit): void => {
  const M = C.mendingLight;
  // With no ally under the crosshair the light is for herself, if she is hurt.
  const ally = sim.pickAlly(u, M.range, M.coneDegrees) ?? u;
  if (ally === u && u.hp >= u.maxHp) return; // Nobody to heal: nothing is spent, and holding the button keeps looking.
  sim.heal(ally, M.heal, u, 'mendingLight');
  sim.events.push({ type: 'cast', unit: u.id, ability: 'mendingLight', pos: sim.center(ally), dir: sim.aim(u), target: ally.id });
  startCooldown(u, 'alt');
};

/** Passing Grace: a smaller heal that goes on from the ally she aims at to the nearest two others, herself among them. */
const passingGrace = (sim: Sim, u: Unit): void => {
  const P = C.passingGrace;
  const first = sim.pickAlly(u, P.range, P.coneDegrees);
  if (!first) return;
  sim.events.push({ type: 'cast', unit: u.id, ability: 'passingGrace', pos: sim.center(first), dir: sim.aim(u), target: first.id });
  sim.heal(first, P.heal, u, 'passingGrace');
  const healed = [first.id];
  let from = first;
  let amount: number = P.heal;
  for (let hop = 0; hop < P.hops; hop++) {
    const at = sim.center(from);
    let next: Unit | null = null;
    let nextGap: number = P.hopRange;
    for (const t of sim.units) {
      if (!t.alive || t.removed || !sim.isAllyHero(u, t) || healed.includes(t.id)) continue;
      const gap = sim.distanceToUnit(at, t);
      if (gap > nextGap || (next && gap === nextGap && t.id > next.id)) continue;
      next = t;
      nextGap = gap;
    }
    if (!next) break;
    amount *= P.hopShare;
    sim.heal(next, amount, u, 'passingGrace');
    sim.events.push({ type: 'arc', unit: u.id, ability: 'passingGrace', from: at, to: sim.center(next) });
    healed.push(next.id);
    from = next;
  }
  startCooldown(u, 'alt');
};

/** Kept Flame: healing that stays on the ally she aims at and works over time. A second flame on the same ally renews the first. */
const keptFlame = (sim: Sim, u: Unit): void => {
  const K = C.keptFlame;
  const ally = sim.pickAlly(u, K.range, K.coneDegrees);
  if (!ally) return;
  sim.addEffect(ally, 'hot', u, 'keptFlame', K.duration, K.mend, K.mendInterval);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'keptFlame', pos: sim.center(ally), dir: sim.aim(u), target: ally.id });
  startCooldown(u, 'alt');
};

// --------------------------------------------------------------------- Q

/** Carried Vigil: a smaller circle that goes with the ally she aims at, or with her. */
const carriedVigil = (sim: Sim, u: Unit): void => {
  const V = C.carriedVigil;
  const k = kitOf(u);
  const bearer = sim.pickAlly(u, V.range, V.coneDegrees) ?? u;
  k.carriedZone = sim.addZone(u, 'carriedVigil', clone(bearer.pos), V.radius, V.duration, V.interval).id;
  k.carriedBy = bearer.id;
  sim.events.push({ type: 'cast', unit: u.id, ability: 'carriedVigil', pos: clone(bearer.pos), dir: sim.aim(u), target: bearer.id });
};

/** Arresting Light: a circle where she aims that, a moment later, holds the enemies in it. */
const arrestingLight = (sim: Sim, u: Unit): void => {
  const A = C.arrestingLight;
  const strike = sim.scheduleStrike(u, 'arrestingLight', groundAim(sim, u, A.range), A.radius, A.delay);
  sim.events.push({ type: 'strikeCall', unit: u.id, strike: strike.id, kind: 'arrestingLight', pos: strike.pos, radius: A.radius, delay: A.delay, yaw: 0, length: 0 });
};

// --------------------------------------------------------------------- F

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

/**
 * Shielding Vow: a shield of holy light on the ally she aims at, and the same on herself. With no ally in
 * her aim it is hers alone.
 */
const shieldingVow = (sim: Sim, u: Unit): void => {
  const S = C.shieldingVow;
  const ally = sim.pickAlly(u, S.range, S.coneDegrees);
  if (ally && ally !== u) sim.addShield(ally, S.shield, S.shieldDuration, u, 'shieldingVow');
  sim.addShield(u, S.shield, S.shieldDuration, u, 'shieldingVow');
  const target = ally ?? u;
  sim.events.push({ type: 'cast', unit: u.id, ability: 'shieldingVow', pos: sim.center(target), dir: sim.aim(u), target: target.id });
  startCooldown(u, 'f');
};

/** Lone Wing: a short flight the way she looks, up or down as well as along. */
const loneWing = (sim: Sim, u: Unit): void => {
  const L = C.loneWing;
  const dir = sim.aim(u);
  kitOf(u).flyTo = 0;
  sim.startDash(u, 'loneWing', scale(dir, L.speed), L.duration, false, false);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'loneWing', pos: clone(u.pos), dir, target: null });
  startCooldown(u, 'f');
};

// --------------------------------------------------------------------- E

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

/** Dirge of Dusk: nothing for her allies. Every enemy she can see is struck and slowed. */
const dirgeOfDusk = (sim: Sim, u: Unit): void => {
  const X = C.dirgeOfDusk;
  const eye = sim.eye(u);
  let hits = 0;
  for (const t of sim.units) {
    if (!sim.canBeTargeted(t) || !sim.isEnemy(u, t)) continue;
    if (sim.distanceToUnit(eye, t) > X.range || !sim.clearShot(eye, t, u.team)) continue;
    sim.damage(t, X.damage, u, 'dirgeOfDusk', sim.center(t));
    sim.addEffect(t, 'slow', u, 'dirgeOfDusk', X.enemyDuration, X.enemySpeed);
    hits++;
  }
  u.hero!.ult = 0;
  sim.events.push({ type: 'burst', unit: u.id, ability: 'dirgeOfDusk', pos: clone(u.pos), radius: X.range, hits });
};

/** Anoint: everything on one ally, or on herself with none to aim at. */
const anoint = (sim: Sim, u: Unit): void => {
  const A = C.anoint;
  const target = sim.pickAlly(u, A.range, A.coneDegrees) ?? u;
  sim.addEffect(target, 'hot', u, 'anoint', A.duration, A.mend, A.mendInterval);
  sim.addEffect(target, 'guard', u, 'anoint', A.duration, A.damageTaken);
  sim.addEffect(target, 'haste', u, 'anoint', A.duration, A.moveSpeed);
  u.hero!.ult = 0;
  sim.events.push({ type: 'cast', unit: u.id, ability: 'anoint', pos: sim.center(target), dir: sim.aim(u), target: target.id });
};

export const cleric: HeroLogic = {
  numbers: C,
  cooldowns: { alt: C.mendingLight.cooldown, q: C.vigil.cooldown, f: C.shieldingVow.cooldown },

  cooldownsFor(build) {
    return { alt: waitIn(build, 'alt'), q: waitIn(build, 'q'), f: waitIn(build, 'f') };
  },

  createKit(): ClericKit {
    return { flyTo: 0, beam: 0, carriedZone: 0, carriedBy: 0 };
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
    if (k.carriedZone) {
      const circle = sim.zones.find((z) => z.id === k.carriedZone);
      const bearer = sim.unit(k.carriedBy);
      if (!circle) k.carriedZone = 0;
      else if (bearer?.alive) circle.pos = clone(bearer.pos);
    }

    // Left mouse.
    const primary = form(u, 'primary');
    if (primary === 'reproach') {
      // Reproach: the beam burns for as long as left mouse is held.
      if (held & BTN.FIRE) {
        if (k.beam === 0) sim.events.push({ type: 'channelStart', unit: u.id, ability: 'reproach', target: 0 });
        k.beam = 1;
        // The rhythm is kept by the same clock as her bolts, so letting go and pressing again is never faster.
        if (h.fireTimer === 0) {
          beamPulse(sim, u);
          h.fireTimer = ticks(C.reproach.interval);
        }
      } else {
        endBeam(sim, u);
      }
    } else if (held & BTN.FIRE && h.fireTimer === 0) {
      if (primary === 'tithingLight') {
        shoot(sim, u, 'tithe', sim.aim(u), C.tithingLight, C.tithingLight.damage);
        h.fireTimer = ticks(C.tithingLight.interval);
      } else {
        shoot(sim, u, 'rebuke', sim.aim(u), C.rebuke, C.rebuke.damage);
        h.fireTimer = ticks(C.rebuke.interval);
      }
    }

    // Right mouse: held, it heals again each time it comes off cooldown.
    if (held & BTN.ALT && h.cooldown.alt === 0) {
      const alt = form(u, 'alt');
      if (alt === 'passingGrace') passingGrace(sim, u);
      else if (alt === 'keptFlame') keptFlame(sim, u);
      else mendingLight(sim, u);
    }

    if (takeQueued(u, 'q')) {
      const q = form(u, 'q');
      if (q === 'carriedVigil') {
        carriedVigil(sim, u);
      } else if (q === 'arrestingLight') {
        arrestingLight(sim, u);
      } else {
        const V = C.vigil;
        sim.addZone(u, 'vigil', groundAim(sim, u, V.range), V.radius, V.duration, V.interval);
      }
      startCooldown(u, 'q');
    }

    if (h.buffer.f > 0 && h.cooldown.f === 0 && !h.dash) {
      const f = form(u, 'f');
      // The shield needs no legs, so a root does not stop it. The flights it does.
      if (f === 'wingedVow' || f === 'loneWing') {
        if (!sim.isFrozen(u)) {
          h.buffer.f = 0;
          if (f === 'loneWing') loneWing(sim, u);
          else wingedVow(sim, u);
        }
      } else {
        h.buffer.f = 0;
        shieldingVow(sim, u);
      }
    }

    if (pressed & BTN.ULT && h.ult >= 100) {
      const ult = form(u, 'ult');
      if (ult === 'dirgeOfDusk') dirgeOfDusk(sim, u);
      else if (ult === 'anoint') anoint(sim, u);
      else chorusOfDawn(sim, u);
    }
  },

  onZonePulse(sim, zone) {
    const owner = sim.unit(zone.owner);
    if (!owner || (zone.kind !== 'vigil' && zone.kind !== 'carriedVigil')) return;
    const heal = zone.kind === 'vigil' ? C.vigil.heal : C.carriedVigil.heal;
    for (const t of sim.units) {
      if (t.alive && sim.isAllyHero(owner, t) && sim.inCircle(zone.pos, zone.radius, t)) {
        sim.heal(t, heal, owner, zone.kind);
      }
    }
  },

  onDashEnd(sim, u, dash) {
    if (dash.ability === 'loneWing') {
      if (u.alive) sim.addShield(u, C.loneWing.selfShield, C.loneWing.shieldDuration, u, 'loneWing');
      return;
    }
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

  onInterrupt(sim, u) {
    endBeam(sim, u);
  },

  onRespawn(_sim, u) {
    const k = kitOf(u);
    k.flyTo = 0;
    k.beam = 0;
    k.carriedZone = 0;
  },

  onProjectileHit(sim, p, at, normal, hitUnit) {
    const owner = sim.unit(p.owner);
    if (!owner) return;
    sim.events.push({ type: 'impact', kind: p.kind, pos: at, normal, hitUnit: hitUnit?.id ?? null, projectile: p.id });
    if (!hitUnit) return;
    if (p.kind !== 'tithe') {
      sim.damage(hitUnit, C.rebuke.damage, owner, 'rebuke', at);
      return;
    }
    const T = C.tithingLight;
    sim.damage(hitUnit, T.damage, owner, 'tithingLight', at);
    const hurt = owner.alive ? mostHurtNear(sim, owner, T.mendRange) : null;
    if (hurt) sim.heal(hurt, T.mend, owner, 'tithingLight');
  },

  onStrikeLand(sim, s) {
    const owner = sim.unit(s.owner);
    if (!owner || s.kind !== 'arrestingLight') return;
    const A = C.arrestingLight;
    let hits = 0;
    for (const t of sim.units) {
      if (!sim.canBeHit(t) || !sim.isEnemy(owner, t) || !sim.inCircle(s.pos, s.radius, t)) continue;
      sim.damage(t, A.damage, owner, 'arrestingLight', sim.center(t));
      sim.applyRoot(t, A.rootDuration, 'arrestingLight');
      hits++;
    }
    sim.events.push({ type: 'strikeLand', strike: s.id, kind: s.kind, pos: s.pos, radius: s.radius, yaw: 0, length: 0, hits });
  },

  onDamageDealt(sim, u, amount, ability, target) {
    ultFromDamage(sim, u, amount, ability, target, C, OWN_ULT);
  },

  onHealDone(sim, u, amount, ability, target) {
    ultFromHealing(sim, u, amount, ability, target, C, OWN_ULT);
  },
};
