// The rogue. Prowler: fast knives, a fan of poisoned blades, invisibility, a
// teleport with a way back, and a mark that sets up a kill. (Display names live in data.ts.)
//
// Each button has more than one form, and the hero's build says which is in
// play. The standard forms come first in every section; the others follow.

import { type AbilitySlot, type Build, ROGUE as R, formOf, ticks } from '../data';
import type { Sim } from '../sim';
import { BTN, type CooldownSlot, type Effect, type InputCmd, type Unit } from '../types';
import { type V3, addScaled, clone, dist, levelDir, normalize, turned, v3 } from '../vec';
import type { HeroLogic } from './index';
import { groundAim, pressedNow, queuePresses, setStance, shoot, startCooldown, takeQueued, ultFromDamage } from './kit';

const OWN_ULT = ['killingMark', 'hundredKnives', 'moonlessHour'];
/** The hits that count as "your next hit" for a Killing Mark. Poison, bleeding and ground that stings do not. */
const DIRECT_HITS = ['throwingKnives', 'venomFan', 'knifework', 'barbedKnives', 'hemlockFlask', 'runThrough', 'partingGift'];

interface RogueKit {
  /** Where Duskstep was cast from, while a second press can still go back there. */
  back: V3 | null;
  backUntil: number;
  /** Unit id carrying this rogue's Killing Mark, or 0. */
  marked: number;
  markUntil: number;
  /** Blood Up: the tick it wears off, or 0. */
  bloodUntil: number;
  /** Run Through: the enemies this dash has already cut. */
  cut: number[];
}

const kitOf = (u: Unit): RogueKit => u.hero!.kit as RogueKit;
const formIn = (build: Readonly<Build>, slot: AbilitySlot): string => formOf('rogue', slot, build);
const form = (u: Unit, slot: AbilitySlot): string => formIn(u.hero!.build, slot);
/** The wait of whichever form a build puts on a button. Every form of her three waiting buttons has one. */
const waitIn = (build: Readonly<Build>, slot: CooldownSlot): number =>
  (R as unknown as Record<string, { cooldown: number }>)[formIn(build, slot)]!.cooldown;

/** Attacking ends Nightshroud, and the vanishing of a Slip Away. */
const unveil = (sim: Sim, u: Unit): void => {
  if (sim.hasEffect(u, 'stealth', 'nightshroud')) sim.removeEffects(u, 'nightshroud');
  if (sim.hasEffect(u, 'stealth', 'slipAway')) sim.removeEffects(u, 'slipAway', 'stealth');
};

// ------------------------------------------------------------ left mouse

/** The wait before her next left mouse attack: shorter while her blood is up. */
const beat = (u: Unit, interval: number): number => ticks(interval * (kitOf(u).bloodUntil > 0 ? R.bloodUp.fireShare : 1));

/** True if `t` has its back to `u`: the blow comes from somewhere it is not looking. */
const fromBehind = (u: Unit, t: Unit): boolean => {
  const dx = u.pos.x - t.pos.x, dz = u.pos.z - t.pos.z;
  const flat = Math.hypot(dx, dz);
  if (flat < 1e-3) return false;
  const facing = levelDir(t.yaw);
  return (dx * facing.x + dz * facing.z) / flat < -0.3;
};

/** Knifework: a slash at whoever is in front of her. Into a back, it cuts deeper. */
const slash = (sim: Sim, u: Unit): void => {
  const K = R.knifework;
  sim.meleeArc(u, K.reach, K.arcDegrees, K.damage, 'knifework', (t) => {
    if (t.alive && fromBehind(u, t)) sim.damage(t, K.damage * (K.backShare - 1), u, 'knifework', sim.center(t));
  });
  u.hero!.fireTimer = beat(u, K.interval);
};

// ----------------------------------------------------------- right mouse

const throwFan = (sim: Sim, u: Unit): void => {
  const F = R.venomFan;
  const middle = (F.blades - 1) / 2;
  for (let i = 0; i < F.blades; i++) {
    shoot(sim, u, 'venomBlade', turned(u.yaw, u.pitch, (i - middle) * F.spreadDegrees), F, F.damage);
  }
  startCooldown(u, 'alt');
};

/** Hemlock Flask: lobbed. What it does to the ground is settled where it lands. */
const lobFlask = (sim: Sim, u: Unit): void => {
  const H = R.hemlockFlask;
  shoot(sim, u, 'hemlockFlask', turned(u.yaw, u.pitch + (H.loftDegrees * Math.PI) / 180, 0), H, H.damage);
  startCooldown(u, 'alt');
};

/** Strewn Caltrops: scattered on the ground where she aims. */
const strewCaltrops = (sim: Sim, u: Unit): void => {
  const C = R.strewnCaltrops;
  const at = groundAim(sim, u, C.range);
  sim.addZone(u, 'caltrops', at, C.radius, C.duration, C.interval);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'strewnCaltrops', pos: at, dir: sim.aim(u), target: null });
  startCooldown(u, 'alt');
};

// --------------------------------------------------------------------- Q

const castNightshroud = (sim: Sim, u: Unit): void => {
  const N = R.nightshroud;
  sim.addEffect(u, 'stealth', u, 'nightshroud', N.duration);
  sim.addEffect(u, 'haste', u, 'nightshroud', N.duration, N.moveSpeed);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'nightshroud', pos: clone(u.pos), dir: sim.aim(u), target: null });
};

/** Slip Away: free of whatever held her, out of sight for a moment, and mending. */
const castSlipAway = (sim: Sim, u: Unit): void => {
  const S = R.slipAway;
  sim.cleanse(u);
  sim.addEffect(u, 'stealth', u, 'slipAway', S.duration);
  sim.addEffect(u, 'hot', u, 'slipAway', S.mendDuration, S.mend, S.mendInterval);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'slipAway', pos: clone(u.pos), dir: sim.aim(u), target: null });
};

/** Blood Up: in plain sight, and quicker of foot and of hand. */
const castBloodUp = (sim: Sim, u: Unit): void => {
  const B = R.bloodUp;
  sim.addEffect(u, 'haste', u, 'bloodUp', B.duration, B.moveSpeed);
  kitOf(u).bloodUntil = sim.tick + ticks(B.duration);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'bloodUp', pos: clone(u.pos), dir: sim.aim(u), target: null });
};

// --------------------------------------------------------------------- F

const duskstep = (sim: Sim, u: Unit): void => {
  const D = R.duskstep;
  const k = kitOf(u);
  const from = clone(u.pos);
  const eye = sim.eye(u);
  let dir = sim.aim(u);
  // Go as far as the spot under the crosshair, and no farther than the range.
  const hit = sim.collision.raycast(eye, dir, D.range);
  let travel = hit ? hit.distance : D.range;
  if (dir.y < 0 && u.grounded) {
    // Aiming at the floor ahead: cross the ground to that spot rather than diving into it.
    travel *= Math.hypot(dir.x, dir.z);
    dir = normalize(v3(dir.x, 0, dir.z));
  }
  if (Math.hypot(dir.x, dir.y, dir.z) < 0.5) return;
  sim.blink(u, dir, travel);
  k.back = from;
  k.backUntil = sim.tick + ticks(D.returnWindow);
  startCooldown(u, 'f');
};

/** Run Through: a dash the way she faces. It does not stop for anyone. */
const startRunThrough = (sim: Sim, u: Unit): void => {
  const T = R.runThrough;
  const fwd = levelDir(u.yaw);
  kitOf(u).cut = [];
  sim.startDash(u, 'runThrough', v3(fwd.x * T.speed, 0, fwd.z * T.speed), T.duration);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'runThrough', pos: clone(u.pos), dir: fwd, target: null });
  startCooldown(u, 'f');
};

/** While dashing: each enemy she passes through is cut once. A shield in the way takes the cut. */
const runThroughContact = (sim: Sim, u: Unit): void => {
  const T = R.runThrough;
  const k = kitOf(u);
  for (const t of sim.units) {
    if (!sim.canBeHit(t) || !sim.isEnemy(u, t) || k.cut.includes(t.id)) continue;
    if (t.pos.y >= u.pos.y + u.height || t.pos.y + t.height <= u.pos.y) continue;
    if (Math.hypot(t.pos.x - u.pos.x, t.pos.z - u.pos.z) - u.radius - t.radius > T.contactGap) continue;
    k.cut.push(t.id);
    const at = sim.center(t);
    const guard = sim.barrierBetween(sim.center(u), at, u.team);
    if (guard) sim.damageBarrier(guard, T.damage, u, 'runThrough', at);
    else sim.damage(t, T.damage, u, 'runThrough', at);
  }
};

/** Parting Gift: blades thrown where she was looking, and a leap straight back from it. */
const partingGift = (sim: Sim, u: Unit): void => {
  const G = R.partingGift;
  const middle = (G.blades - 1) / 2;
  for (let i = 0; i < G.blades; i++) {
    shoot(sim, u, 'giftBlade', turned(u.yaw, u.pitch, (i - middle) * G.spreadDegrees), R.venomFan, R.venomFan.damage);
  }
  const fwd = levelDir(u.yaw);
  sim.launch(u, v3(-fwd.x * G.back, G.lift, -fwd.z * G.back), false);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'partingGift', pos: clone(u.pos), dir: fwd, target: null });
  startCooldown(u, 'f');
};

// --------------------------------------------------------------------- E

const castMark = (sim: Sim, u: Unit): void => {
  const M = R.killingMark;
  const k = kitOf(u);
  const target = sim.pickEnemy(u, M.range, M.coneDegrees, (t) => !t.summon && !sim.isImmune(t));
  if (!target) {
    sim.events.push({ type: 'noTarget', unit: u.id, ability: 'killingMark' });
    return;
  }
  sim.addEffect(target, 'mark', u, 'killingMark', M.duration, M.bonusDamage);
  k.marked = target.id;
  k.markUntil = sim.tick + ticks(M.duration);
  u.hero!.ult = 0;
  sim.events.push({ type: 'cast', unit: u.id, ability: 'killingMark', pos: sim.center(target), dir: sim.aim(u), target: target.id });
};

/** Hundred Knives: every enemy near her that she can see is struck at once. */
const hundredKnives = (sim: Sim, u: Unit): void => {
  const H = R.hundredKnives;
  const hits = sim.radialDamage(u, sim.center(u), H.radius, (edge) => H.centerDamage + (H.edgeDamage - H.centerDamage) * edge, 'hundredKnives');
  u.hero!.ult = 0;
  sim.events.push({ type: 'cast', unit: u.id, ability: 'hundredKnives', pos: clone(u.pos), dir: levelDir(u.yaw), target: null });
  sim.events.push({ type: 'burst', unit: u.id, ability: 'hundredKnives', pos: clone(u.pos), radius: H.radius, hits });
};

/** Moonless Hour: she and the allies near her are hidden, each until they hurt someone. */
const moonlessHour = (sim: Sim, u: Unit): void => {
  const M = R.moonlessHour;
  const center = sim.center(u);
  let hits = 0;
  for (const t of sim.units) {
    if (!t.alive || t.removed || !sim.isAllyHero(u, t) || sim.distanceToUnit(center, t) > M.radius) continue;
    sim.addEffect(t, 'stealth', u, 'moonlessHour', M.duration, 1);
    if (t !== u) hits++;
  }
  u.hero!.ult = 0;
  sim.events.push({ type: 'cast', unit: u.id, ability: 'moonlessHour', pos: clone(u.pos), dir: levelDir(u.yaw), target: null });
  sim.events.push({ type: 'burst', unit: u.id, ability: 'moonlessHour', pos: clone(u.pos), radius: M.radius, hits });
};

export const rogue: HeroLogic = {
  numbers: R,
  cooldowns: { alt: R.venomFan.cooldown, q: R.nightshroud.cooldown, f: R.duskstep.cooldown },

  cooldownsFor(build) {
    return { alt: waitIn(build, 'alt'), q: waitIn(build, 'q'), f: waitIn(build, 'f') };
  },

  createKit(): RogueKit {
    return { back: null, backUntil: 0, marked: 0, markUntil: 0, bloodUntil: 0, cut: [] };
  },

  moveSpeedFactor() {
    return 1;
  },

  tick(sim: Sim, u: Unit, cmd: InputCmd) {
    const h = u.hero!;
    const k = kitOf(u);
    const held = cmd.buttons;
    const pressed = pressedNow(u, cmd);
    queuePresses(u, pressed, true);
    if (k.bloodUntil > 0 && sim.tick >= k.bloodUntil) k.bloodUntil = 0;
    if (h.dash?.ability === 'runThrough') runThroughContact(sim, u);

    // Left mouse.
    if (held & BTN.FIRE && h.fireTimer === 0 && !h.dash) {
      unveil(sim, u);
      const primary = form(u, 'primary');
      if (primary === 'knifework') {
        slash(sim, u);
      } else if (primary === 'barbedKnives') {
        shoot(sim, u, 'barbedKnife', sim.aim(u), R.barbedKnives, R.barbedKnives.damage);
        h.fireTimer = beat(u, R.barbedKnives.interval);
      } else {
        shoot(sim, u, 'knife', sim.aim(u), R.throwingKnives, R.throwingKnives.damage);
        h.fireTimer = beat(u, R.throwingKnives.interval);
      }
    }

    if (takeQueued(u, 'alt')) {
      unveil(sim, u);
      const alt = form(u, 'alt');
      if (alt === 'hemlockFlask') lobFlask(sim, u);
      else if (alt === 'strewnCaltrops') strewCaltrops(sim, u);
      else throwFan(sim, u);
    }

    if (takeQueued(u, 'q')) {
      const q = form(u, 'q');
      if (q === 'slipAway') castSlipAway(sim, u);
      else if (q === 'bloodUp') castBloodUp(sim, u);
      else castNightshroud(sim, u);
      startCooldown(u, 'q');
    }

    // Duskstep: the first press goes, a second press soon after comes back.
    if (k.back && sim.tick >= k.backUntil) k.back = null;
    if (h.buffer.f > 0 && !sim.isFrozen(u) && !h.dash) {
      const f = form(u, 'f');
      if (k.back) {
        h.buffer.f = 0;
        sim.teleport(u, k.back);
        k.back = null;
      } else if (h.cooldown.f === 0) {
        h.buffer.f = 0;
        if (f === 'runThrough') {
          unveil(sim, u);
          startRunThrough(sim, u);
        } else if (f === 'partingGift') {
          unveil(sim, u);
          partingGift(sim, u);
        } else {
          duskstep(sim, u);
        }
      }
    }
    // The meter shows the way back while there is one, and otherwise how long her blood stays up.
    if (k.back) h.gauge = (k.backUntil - sim.tick) / ticks(R.duskstep.returnWindow);
    else h.gauge = k.bloodUntil > 0 ? (k.bloodUntil - sim.tick) / ticks(R.bloodUp.duration) : 0;

    if (pressed & BTN.ULT && h.ult >= 100) {
      const ult = form(u, 'ult');
      if (ult === 'hundredKnives') {
        unveil(sim, u);
        hundredKnives(sim, u);
      } else if (ult === 'moonlessHour') {
        moonlessHour(sim, u);
      } else {
        castMark(sim, u);
      }
    }
    setStance(sim, u, sim.isStealthed(u) ? 'veiled' : '');
    // Hidden, with no way back to mind, the meter shows how long the hiding has left.
    if (!k.back) {
      let veil: Effect | undefined;
      for (const e of u.effects) if (e.kind === 'stealth' && e.until > sim.tick && (!veil || e.until > veil.until)) veil = e;
      if (veil) h.gauge = (veil.until - sim.tick) / ticks(veil.ability === 'slipAway' ? R.slipAway.duration : veil.ability === 'moonlessHour' ? R.moonlessHour.duration : R.nightshroud.duration);
    }
  },

  onProjectileHit(sim, p, at, normal, hitUnit, hitBarrier) {
    const owner = sim.unit(p.owner);
    if (!owner) return;
    sim.events.push({ type: 'impact', kind: p.kind, pos: at, normal, hitUnit: hitUnit?.id ?? null, projectile: p.id });
    if (p.kind === 'hemlockFlask') {
      const H = R.hemlockFlask;
      if (hitUnit) sim.damage(hitUnit, H.damage, owner, 'hemlockFlask', at);
      // A shield breaks the flask harmlessly. Anywhere else, the cloud rises from the ground under where it broke.
      if (hitBarrier) return;
      const lifted = addScaled(at, normal, 0.15);
      const floor = sim.collision.raycast(lifted, v3(0, -1, 0), H.dropReach);
      if (floor) sim.addZone(owner, 'hemlockCloud', v3(lifted.x, lifted.y - floor.distance, lifted.z), H.cloudRadius, H.cloudDuration, H.poisonInterval);
      return;
    }
    if (!hitUnit) return;
    if (p.kind === 'knife') {
      const K = R.throwingKnives;
      const far = Math.min(1, Math.max(0, (dist(p.origin, at) - K.fullDamageRange) / (K.farRange - K.fullDamageRange)));
      sim.damage(hitUnit, K.damage * (1 - (1 - K.farShare) * far), owner, 'throwingKnives', at);
    } else if (p.kind === 'barbedKnife') {
      const B = R.barbedKnives;
      sim.damage(hitUnit, B.damage, owner, 'barbedKnives', at);
      sim.addEffect(hitUnit, 'dot', owner, 'bleed', B.bleedDuration, B.bleedDamage, B.bleedInterval);
    } else {
      const F = R.venomFan;
      sim.damage(hitUnit, F.damage, owner, p.kind === 'giftBlade' ? 'partingGift' : 'venomFan', at);
      sim.addEffect(hitUnit, 'dot', owner, 'venom', F.poisonDuration, F.poisonDamage, F.poisonInterval);
    }
  },

  onZonePulse(sim, zone) {
    const owner = sim.unit(zone.owner);
    if (!owner) return;
    if (zone.kind === 'hemlockCloud') {
      // The poison is one effect however many clouds someone stands in, so it never doubles.
      const H = R.hemlockFlask;
      for (const t of sim.units) {
        if (!sim.canBeHit(t) || !sim.isEnemy(owner, t) || !sim.inCircle(zone.pos, zone.radius, t)) continue;
        sim.addEffect(t, 'dot', owner, 'hemlock', H.poisonInterval + 0.1, H.poisonDamage, H.poisonInterval);
      }
    } else if (zone.kind === 'caltrops') {
      const C = R.strewnCaltrops;
      for (const t of sim.units) {
        // Caltrops lie on the ground: no one in the air above them is touched.
        if (!sim.canBeHit(t) || !sim.isEnemy(owner, t) || !t.grounded || !sim.inCircle(zone.pos, zone.radius, t)) continue;
        sim.damage(t, C.damage, owner, 'strewnCaltrops', v3(t.pos.x, t.pos.y + 0.1, t.pos.z));
        sim.addEffect(t, 'slow', owner, 'strewnCaltrops', C.interval + 0.15, C.enemySpeed);
      }
    }
  },

  onStrikeLand() {},

  onDamageDealt(sim, u, amount, ability, target) {
    ultFromDamage(sim, u, amount, ability, target, R, OWN_ULT);
    // Killing Mark: this rogue's next direct hit on the marked enemy lands the bonus.
    if (!DIRECT_HITS.includes(ability) || target.hp <= 0) return;
    const mark = target.effects.find((e) => e.kind === 'mark' && e.source === u.id && e.until > sim.tick);
    if (!mark) return;
    const bonus = mark.value;
    sim.removeEffects(target, 'killingMark', 'mark');
    sim.damage(target, bonus, u, 'killingMark', sim.center(target));
  },

  onKill(sim, u, victim) {
    const k = kitOf(u);
    if (!R.killingMark.resetOnKill || victim.id !== k.marked || sim.tick > k.markUntil) return;
    k.marked = 0;
    const h = u.hero!;
    h.cooldown.q = 0;
    h.cooldown.f = 0;
  },

  onRespawn(_sim, u) {
    const k = kitOf(u);
    k.back = null;
    k.marked = 0;
    k.bloodUntil = 0;
    k.cut = [];
  },
};
