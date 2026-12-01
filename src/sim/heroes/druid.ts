// The druid. Prowler: thorn darts on two legs, claws as a great cat, a bark
// shield, snaring roots, and an ultimate that turns them into a huge bear.
// (Display names live in data.ts.)
//
// Each button has more than one form, and the hero's build says which is in
// play. The standard forms come first in every section; the others follow.
// "Form" here means a build's choice for a button; the body he is in at the
// moment (two legs, cat or bear) is his "shape".

import { type AbilitySlot, BODY, type Build, DRUID as D, DT, MOVE, formOf, ticks } from '../data';
import type { Sim } from '../sim';
import { BTN, type CooldownSlot, type InputCmd, type Unit } from '../types';
import { clamp, clone, levelDir, pointSegmentDistance2D, turned, v3 } from '../vec';
import type { HeroLogic } from './index';
import { groundAim, pressedNow, queuePresses, setStance, shoot, startCooldown, takeQueued, ultFromDamage } from './kit';

const OWN_ULT = ['elderbear', 'denkeeper', 'redmaw'];
/** Seconds between the Denkeeper's checks of who is near, and how long each check shelters them. */
const DEN_PULSE = 0.25;
const DEN_LINGER = 0.4;

type Shape = '' | 'cat' | 'bear';

interface DruidKit {
  /** '' on two legs. */
  form: Shape;
  formUntil: number;
  /** The tick the current shape began, for the HUD meter. */
  formSince: number;
  /** Rootfast: ticks he has stood rooted, this one included, or 0 while he is not. */
  fast: number;
  /** Bounding Cat: true from the leap until the landing. */
  bounding: boolean;
}

const kitOf = (u: Unit): DruidKit => u.hero!.kit as DruidKit;
const formIn = (build: Readonly<Build>, slot: AbilitySlot): string => formOf('druid', slot, build);
const form = (u: Unit, slot: AbilitySlot): string => formIn(u.hero!.build, slot);
/** The wait of whichever form a build puts on a button. Every form of his three waiting buttons has one. */
const waitIn = (build: Readonly<Build>, slot: CooldownSlot): number =>
  (D as unknown as Record<string, { cooldown: number }>)[formIn(build, slot)]!.cooldown;

const CATS = { direCat: D.direCat, stalkingCat: D.stalkingCat, boundingCat: D.boundingCat };
const BEARS = { elderbear: D.elderbear, denkeeper: D.denkeeper, redmaw: D.redmaw };
type BearName = keyof typeof BEARS;
/** Which bear his build makes of him. */
const bearName = (u: Unit): BearName => {
  const name = form(u, 'ult');
  return name in BEARS ? (name as BearName) : 'elderbear';
};

/** Back to two legs. Leaving the cat starts its cooldown. */
const revert = (sim: Sim, u: Unit): void => {
  const k = kitOf(u);
  const h = u.hero!;
  if (k.form === 'cat') {
    startCooldown(u, 'f');
    sim.removeEffects(u, 'stalkingCat', 'stealth');
    k.bounding = false;
  }
  if (k.form === 'bear') {
    sim.removeShield(u, bearName(u));
    u.radius = BODY.radius;
    u.height = BODY.height;
    h.ultLocked = false;
  }
  k.form = '';
  h.gauge = 0;
  setStance(sim, u, '');
};

// --------------------------------------------------------------------- F

/** Bounding Cat: leaps him to the spot he aims at, on the arc that lands there as the rules step it. False if there is nowhere to land. */
const boundTo = (sim: Sim, u: Unit): boolean => {
  const B = D.boundingCat;
  const target = sim.aimLandingPoint(u, B.range, B.climb, B.ledgeInset);
  if (!target) return false;
  const dx = target.x - u.pos.x, dy = target.y - u.pos.y, dz = target.z - u.pos.z;
  const flat = Math.hypot(dx, dz);
  let time = B.leapTimeMin + (B.leapTimeMax - B.leapTimeMin) * clamp(flat / B.range, 0, 1);
  if (dy > B.climbFrom) {
    // Landing on something higher: stay in the air long enough to clear its edge.
    const s = clamp(1 - B.edgeRoom / Math.max(flat, 0.01), 0.25, 0.9);
    time = Math.max(time, Math.sqrt((2 * (dy * (1 - s) + B.edgeClearance)) / (MOVE.gravity * s * (1 - s))));
  }
  sim.launch(u, v3(dx / time, (dy + 0.5 * MOVE.gravity * time * (time + DT)) / time, dz / time), true);
  return true;
};

const becomeCat = (sim: Sim, u: Unit): void => {
  const k = kitOf(u);
  const h = u.hero!;
  const name = form(u, 'f') as keyof typeof CATS;
  const fwd = levelDir(u.yaw);
  k.form = 'cat';
  k.formSince = sim.tick;
  k.formUntil = sim.tick + ticks(CATS[name].duration);
  setStance(sim, u, 'cat');
  if (name === 'stalkingCat') {
    // No pounce: it is simply no longer there to be seen.
    sim.addEffect(u, 'stealth', u, 'stalkingCat', D.stalkingCat.stealthDuration);
  } else if (name === 'boundingCat' && boundTo(sim, u)) {
    k.bounding = true;
  } else {
    // The change comes with a pounce: a long, low leap the way the druid is facing.
    const C = D.direCat;
    sim.launch(u, v3(fwd.x * C.pounceSpeed, C.pounceUp, fwd.z * C.pounceSpeed), true);
  }
  h.fireTimer = Math.max(h.fireTimer, ticks(0.15));
  sim.events.push({ type: 'cast', unit: u.id, ability: name, pos: clone(u.pos), dir: fwd, target: null });
};

/** Where a Bounding Cat comes down, its claws rake everyone around. */
const boundLanding = (sim: Sim, u: Unit): void => {
  const B = D.boundingCat;
  const hits = sim.radialDamage(u, v3(u.pos.x, u.pos.y + 0.6, u.pos.z), B.radius, () => B.damage, 'boundingCat');
  sim.events.push({ type: 'burst', unit: u.id, ability: 'boundingCat', pos: clone(u.pos), radius: B.radius, hits });
};

// --------------------------------------------------------------------- E

const becomeBear = (sim: Sim, u: Unit): void => {
  const name = bearName(u);
  const B = BEARS[name];
  const k = kitOf(u);
  const h = u.hero!;
  if (k.form === 'cat') {
    // Straight from four legs to the bear: the cat's wait starts, and nothing of it is carried over.
    startCooldown(u, 'f');
    sim.removeEffects(u, 'stalkingCat', 'stealth');
    k.bounding = false;
  }
  k.form = 'bear';
  k.formSince = sim.tick;
  k.formUntil = sim.tick + ticks(B.duration);
  h.ult = 0;
  h.ultLocked = true;
  u.radius = B.radius;
  u.height = B.height;
  sim.addShield(u, B.bonusHealth, B.duration, u, name);
  setStance(sim, u, 'bear');
  sim.events.push({ type: 'cast', unit: u.id, ability: name, pos: clone(u.pos), dir: levelDir(u.yaw), target: null });
};

/** Denkeeper: the allies around the bear are sheltered for as long as they stay near it. */
const shelterDen = (sim: Sim, u: Unit): void => {
  const K = D.denkeeper;
  const center = sim.center(u);
  for (const t of sim.units) {
    if (t === u || !t.alive || t.removed || !sim.isAllyHero(u, t) || sim.distanceToUnit(center, t) > K.guardRadius) continue;
    sim.addEffect(t, 'guard', u, 'denkeeper', DEN_LINGER, K.allyDamageTaken);
  }
};

// ----------------------------------------------------------- right mouse

const growHide = (sim: Sim, u: Unit): void => {
  const H = D.brambleHide;
  sim.addShield(u, H.shield, H.duration, u, 'brambleHide');
  sim.addEffect(u, 'hot', u, 'brambleHide', H.duration, H.mend, H.mendInterval);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'brambleHide', pos: clone(u.pos), dir: sim.aim(u), target: null });
  startCooldown(u, 'alt');
};

/** Bristle: the thorns go outward. Enemies close by are hurt and thrown back, and a little bark is left on him. */
const bristle = (sim: Sim, u: Unit): void => {
  const B = D.bristle;
  const facing = levelDir(u.yaw);
  const hits = sim.radialDamage(u, sim.center(u), B.radius, () => B.damage, 'bristle', null, (t) => {
    let dx = t.pos.x - u.pos.x, dz = t.pos.z - u.pos.z;
    const flat = Math.hypot(dx, dz);
    // Someone standing on the very same spot goes the way the druid faces.
    if (flat < 0.05) (dx = facing.x), (dz = facing.z);
    else (dx /= flat), (dz /= flat);
    sim.knock(t, v3(dx * B.knockback, B.knockUp, dz * B.knockback));
  });
  sim.addShield(u, B.shield, B.duration, u, 'bristle');
  sim.events.push({ type: 'cast', unit: u.id, ability: 'bristle', pos: clone(u.pos), dir: facing, target: null });
  sim.events.push({ type: 'burst', unit: u.id, ability: 'bristle', pos: clone(u.pos), radius: B.radius, hits });
  startCooldown(u, 'alt');
};

/** Rootfast: he stands like a tree for as long as right mouse is held, up to its limit. */
const startRootfast = (sim: Sim, u: Unit): void => {
  const R = D.rootfast;
  kitOf(u).fast = 1;
  sim.addEffect(u, 'guard', u, 'rootfast', R.maxDuration + 0.1, R.damageTaken);
  sim.addEffect(u, 'steady', u, 'rootfast', R.maxDuration + 0.1);
  // Held where he is: no walking or jumping until he lets go.
  sim.startDash(u, 'rootfast', v3(), R.maxDuration + 0.1, true, false);
  sim.events.push({ type: 'channelStart', unit: u.id, ability: 'rootfast', target: 0 });
};

const endRootfast = (sim: Sim, u: Unit): void => {
  const k = kitOf(u);
  if (k.fast === 0) return;
  k.fast = 0;
  if (u.hero!.dash?.ability === 'rootfast') sim.endDash(u, 'done');
  sim.removeEffects(u, 'rootfast');
  startCooldown(u, 'alt');
  sim.events.push({ type: 'channelEnd', unit: u.id, ability: 'rootfast' });
};

// --------------------------------------------------------------------- Q

const castRoots = (sim: Sim, u: Unit): void => {
  const R = D.snaringRoots;
  const fwd = levelDir(u.yaw);
  // The line stops at the first wall.
  const wall = sim.collision.raycast(v3(u.pos.x, u.pos.y + 0.7, u.pos.z), fwd, R.length);
  const length = wall ? wall.distance : R.length;
  const start = v3(u.pos.x, u.pos.y, u.pos.z);
  const strike = sim.scheduleStrike(u, 'snaringRoots', start, R.halfWidth, R.delay, u.yaw, length);
  sim.events.push({
    type: 'strikeCall',
    unit: u.id,
    strike: strike.id,
    kind: 'snaringRoots',
    pos: start,
    radius: R.halfWidth,
    delay: R.delay,
    yaw: u.yaw,
    length,
  });
  startCooldown(u, 'q');
};

/** Briar Patch: briars on the ground where he aims. */
const growBriars = (sim: Sim, u: Unit): void => {
  const P = D.briarPatch;
  const at = groundAim(sim, u, P.range);
  sim.addZone(u, 'briarPatch', at, P.radius, P.duration, P.interval);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'briarPatch', pos: at, dir: sim.aim(u), target: null });
  startCooldown(u, 'q');
};

/** Reeling Vine: the enemy he aims at is caught and hauled through the air to just in front of him. */
const reelIn = (sim: Sim, u: Unit): void => {
  const V = D.reelingVine;
  const target = sim.pickEnemy(u, V.range, V.coneDegrees);
  if (!target) {
    sim.events.push({ type: 'noTarget', unit: u.id, ability: 'reelingVine' });
    return;
  }
  sim.events.push({ type: 'cast', unit: u.id, ability: 'reelingVine', pos: sim.center(target), dir: sim.aim(u), target: target.id });
  sim.damage(target, V.damage, u, 'reelingVine', sim.center(target));
  const dx = u.pos.x - target.pos.x, dy = u.pos.y - target.pos.y, dz = u.pos.z - target.pos.z;
  const flat = Math.hypot(dx, dz);
  const travel = flat - V.stopShort;
  if (target.alive && travel > 0.5) {
    const time = clamp(travel / V.pullSpeed, V.minTime, V.maxTime);
    const share = travel / flat;
    // The arc that sets them down there after `time` seconds, as the rules step it. Only heroes can be thrown.
    sim.knock(target, v3((dx * share) / time, (dy + 0.5 * MOVE.gravity * time * (time + DT)) / time, (dz * share) / time));
  }
  startCooldown(u, 'q');
};

export const druid: HeroLogic = {
  numbers: D,
  cooldowns: { alt: D.brambleHide.cooldown, q: D.snaringRoots.cooldown, f: D.direCat.cooldown },

  cooldownsFor(build) {
    return { alt: waitIn(build, 'alt'), q: waitIn(build, 'q'), f: waitIn(build, 'f') };
  },

  createKit(): DruidKit {
    return { form: '', formUntil: 0, formSince: 0, fast: 0, bounding: false };
  },

  moveSpeedFactor(u) {
    const shape = kitOf(u).form;
    return shape === 'cat' ? D.direCat.moveSpeed : shape === 'bear' ? BEARS[bearName(u)].moveSpeed : 1;
  },

  jumpFactor(u) {
    return kitOf(u).form === 'cat' ? D.direCat.jump : 1;
  },

  airJumps(u) {
    return kitOf(u).form === 'cat' ? D.direCat.airJumps : 0;
  },

  tick(sim: Sim, u: Unit, cmd: InputCmd) {
    const h = u.hero!;
    const k = kitOf(u);
    const held = cmd.buttons;
    const pressed = pressedNow(u, cmd);
    queuePresses(u, pressed, true);

    if (k.form && sim.tick >= k.formUntil) revert(sim, u);
    if (k.form === 'bear' && bearName(u) === 'denkeeper' && (sim.tick - k.formSince) % ticks(DEN_PULSE) === 0) shelterDen(sim, u);

    // Right mouse, in any shape.
    const alt = form(u, 'alt');
    if (alt === 'rootfast') {
      const R = D.rootfast;
      if (k.fast > 0) {
        if (!(held & BTN.ALT) || k.fast >= ticks(R.maxDuration)) {
          endRootfast(sim, u);
        } else {
          k.fast++;
          if (k.fast % ticks(R.mendInterval) === 0) sim.heal(u, R.mend, u, 'rootfast');
        }
      } else if (h.buffer.alt > 0 && held & BTN.ALT && h.cooldown.alt === 0 && !k.bounding && !h.dash) {
        h.buffer.alt = 0;
        startRootfast(sim, u);
      }
    } else if (takeQueued(u, 'alt')) {
      if (alt === 'bristle') bristle(sim, u);
      else growHide(sim, u);
    }

    // The meter: time left in a shape, or else how much longer he can stand rooted.
    if (k.form) h.gauge = (k.formUntil - sim.tick) / (k.formUntil - k.formSince);
    else h.gauge = k.fast > 0 ? 1 - k.fast / ticks(D.rootfast.maxDuration) : 0;
    // Rooted, he does nothing else. Presses made meanwhile wait their turn.
    if (k.fast > 0) return;

    // Left mouse: thorns on two legs, claws on four.
    if (held & BTN.FIRE && h.fireTimer === 0) {
      if (k.form === 'cat') {
        const C = D.direCat;
        // A strike from hiding is the Stalking Cat's hard one, and ends the hiding.
        const hidden = sim.hasEffect(u, 'stealth', 'stalkingCat');
        if (hidden) sim.removeEffects(u, 'stalkingCat', 'stealth');
        sim.meleeArc(u, C.clawReach, C.clawArcDegrees, C.clawDamage * (hidden ? D.stalkingCat.firstStrike : 1), form(u, 'f'));
        h.fireTimer = ticks(C.clawInterval);
      } else if (k.form === 'bear') {
        const name = bearName(u);
        const B = BEARS[name];
        const away = levelDir(u.yaw);
        sim.meleeArc(u, B.swipeReach, B.swipeArcDegrees, B.swipeDamage, name, name !== 'redmaw' ? undefined : (t) => {
          const R = D.redmaw;
          sim.knock(t, v3(away.x * R.knockback, R.knockUp, away.z * R.knockback));
        });
        h.fireTimer = ticks(B.swipeInterval);
      } else {
        const primary = form(u, 'primary');
        if (primary === 'whipvine') {
          const W = D.whipvine;
          sim.meleeArc(u, W.reach, W.arcDegrees, W.damage, 'whipvine');
          h.fireTimer = ticks(W.interval);
        } else if (primary === 'longthorn') {
          const L = D.longthorn;
          shoot(sim, u, 'longthorn', sim.aim(u), L, L.damage);
          h.fireTimer = ticks(L.interval);
        } else {
          const V = D.thornVolley;
          const middle = (V.darts - 1) / 2;
          for (let i = 0; i < V.darts; i++) {
            shoot(sim, u, 'thorn', turned(u.yaw, u.pitch, (i - middle) * V.spreadDegrees), V, V.damage);
          }
          h.fireTimer = ticks(V.interval);
        }
      }
    }

    if (takeQueued(u, 'q')) {
      const q = form(u, 'q');
      if (q === 'briarPatch') growBriars(sim, u);
      else if (q === 'reelingVine') reelIn(sim, u);
      else castRoots(sim, u);
    }

    // The cat: F shifts; F again shifts back early.
    if (h.buffer.f > 0) {
      if (k.form === 'cat') {
        h.buffer.f = 0;
        revert(sim, u);
      } else if (k.form === '' && h.cooldown.f === 0 && !sim.isFrozen(u)) {
        h.buffer.f = 0;
        becomeCat(sim, u);
      }
    }

    if (pressed & BTN.ULT && h.ult >= 100 && k.form !== 'bear') becomeBear(sim, u);
  },

  onProjectileHit(sim, p, at, normal, hitUnit) {
    const owner = sim.unit(p.owner);
    if (!owner) return;
    sim.events.push({ type: 'impact', kind: p.kind, pos: at, normal, hitUnit: hitUnit?.id ?? null, projectile: p.id });
    if (hitUnit) sim.damage(hitUnit, p.power, owner, p.kind === 'longthorn' ? 'longthorn' : 'thornVolley', at);
  },

  onStrikeLand(sim, s) {
    const owner = sim.unit(s.owner);
    if (!owner) return;
    const R = D.snaringRoots;
    const fwd = levelDir(s.yaw);
    const endX = s.pos.x + fwd.x * s.length, endZ = s.pos.z + fwd.z * s.length;
    let hits = 0;
    for (const t of sim.units) {
      if (!sim.canBeHit(t) || !sim.isEnemy(owner, t)) continue;
      if (Math.abs(t.pos.y - s.pos.y) > R.heightReach) continue;
      if (pointSegmentDistance2D(t.pos.x, t.pos.z, s.pos.x, s.pos.z, endX, endZ) > s.radius + t.radius) continue;
      sim.damage(t, R.damage, owner, 'snaringRoots', sim.center(t));
      sim.applyRoot(t, R.rootDuration, 'snaringRoots');
      hits++;
    }
    sim.events.push({ type: 'strikeLand', strike: s.id, kind: s.kind, pos: s.pos, radius: s.radius, yaw: s.yaw, length: s.length, hits });
  },

  onZonePulse(sim, zone) {
    const owner = sim.unit(zone.owner);
    if (!owner || zone.kind !== 'briarPatch') return;
    const P = D.briarPatch;
    for (const t of sim.units) {
      if (!sim.canBeHit(t) || !sim.isEnemy(owner, t) || !sim.inCircle(zone.pos, zone.radius, t)) continue;
      sim.damage(t, P.damage, owner, 'briarPatch', sim.center(t));
      // Kept up pulse by pulse, so stepping out of the briars ends the slow almost at once.
      sim.addEffect(t, 'slow', owner, 'briarPatch', P.interval + 0.15, P.enemySpeed);
    }
  },

  onDamageDealt(sim, u, amount, ability, target) {
    ultFromDamage(sim, u, amount, ability, target, D, OWN_ULT);
  },

  onLand(sim, u) {
    const k = kitOf(u);
    if (!k.bounding) return;
    k.bounding = false;
    // Stick the landing: no sliding on past the spot.
    u.vel.x = 0;
    u.vel.z = 0;
    boundLanding(sim, u);
  },

  onInterrupt(sim, u) {
    kitOf(u).bounding = false;
    endRootfast(sim, u);
  },

  onDeath(sim, u) {
    if (kitOf(u).form) revert(sim, u);
  },

  onRespawn(_sim, u) {
    const k = kitOf(u);
    k.fast = 0;
    k.bounding = false;
  },
};
