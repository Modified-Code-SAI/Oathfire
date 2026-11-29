// The druid. Prowler: thorn darts on two legs, claws as a great cat, a bark
// shield, snaring roots, and an ultimate that turns them into a huge bear.
// (Display names live in data.ts.)

import { BODY, DRUID as D, ticks } from '../data';
import type { Sim } from '../sim';
import { BTN, type InputCmd, type Unit } from '../types';
import { levelDir, pointSegmentDistance2D, turned, v3 } from '../vec';
import type { HeroLogic } from './index';
import { pressedNow, queuePresses, setStance, shoot, startCooldown, takeQueued, ultFromDamage } from './kit';

const OWN_ULT = ['elderbear'];

type Form = '' | 'cat' | 'bear';

interface DruidKit {
  /** '' on two legs. */
  form: Form;
  formUntil: number;
  /** The tick the current form began, for the HUD meter. */
  formSince: number;
}

const kitOf = (u: Unit): DruidKit => u.hero!.kit as DruidKit;

/** Back to two legs. Leaving the cat starts Dire Cat's cooldown. */
const revert = (sim: Sim, u: Unit): void => {
  const k = kitOf(u);
  const h = u.hero!;
  if (k.form === 'cat') startCooldown(u, 'f');
  if (k.form === 'bear') {
    sim.removeShield(u, 'elderbear');
    u.radius = BODY.radius;
    u.height = BODY.height;
    h.ultLocked = false;
  }
  k.form = '';
  h.gauge = 0;
  setStance(sim, u, '');
};

const becomeCat = (sim: Sim, u: Unit): void => {
  const C = D.direCat;
  const k = kitOf(u);
  const h = u.hero!;
  k.form = 'cat';
  k.formSince = sim.tick;
  k.formUntil = sim.tick + ticks(C.duration);
  setStance(sim, u, 'cat');
  // The change comes with a pounce: a long, low leap the way the druid is facing.
  const fwd = levelDir(u.yaw);
  sim.launch(u, v3(fwd.x * C.pounceSpeed, C.pounceUp, fwd.z * C.pounceSpeed), true);
  h.fireTimer = Math.max(h.fireTimer, ticks(0.15));
  sim.events.push({ type: 'cast', unit: u.id, ability: 'direCat', pos: v3(u.pos.x, u.pos.y, u.pos.z), dir: fwd, target: null });
};

const becomeBear = (sim: Sim, u: Unit): void => {
  const B = D.elderbear;
  const k = kitOf(u);
  const h = u.hero!;
  if (k.form === 'cat') startCooldown(u, 'f');
  k.form = 'bear';
  k.formSince = sim.tick;
  k.formUntil = sim.tick + ticks(B.duration);
  h.ult = 0;
  h.ultLocked = true;
  u.radius = B.radius;
  u.height = B.height;
  sim.addShield(u, B.bonusHealth, B.duration, u, 'elderbear');
  setStance(sim, u, 'bear');
  sim.events.push({ type: 'cast', unit: u.id, ability: 'elderbear', pos: v3(u.pos.x, u.pos.y, u.pos.z), dir: levelDir(u.yaw), target: null });
};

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

export const druid: HeroLogic = {
  numbers: D,
  cooldowns: { alt: D.brambleHide.cooldown, q: D.snaringRoots.cooldown, f: D.direCat.cooldown },

  createKit(): DruidKit {
    return { form: '', formUntil: 0, formSince: 0 };
  },

  moveSpeedFactor(u) {
    const form = kitOf(u).form;
    return form === 'cat' ? D.direCat.moveSpeed : form === 'bear' ? D.elderbear.moveSpeed : 1;
  },

  jumpFactor(u) {
    return kitOf(u).form === 'cat' ? D.direCat.jump : 1;
  },

  tick(sim: Sim, u: Unit, cmd: InputCmd) {
    const h = u.hero!;
    const k = kitOf(u);
    const held = cmd.buttons;
    const pressed = pressedNow(u, cmd);
    queuePresses(u, pressed, true);

    if (k.form && sim.tick >= k.formUntil) revert(sim, u);
    if (k.form) h.gauge = (k.formUntil - sim.tick) / (k.formUntil - k.formSince);

    // Left mouse: thorns on two legs, claws on four.
    if (held & BTN.FIRE && h.fireTimer === 0) {
      if (k.form === 'cat') {
        const C = D.direCat;
        sim.meleeArc(u, C.clawReach, C.clawArcDegrees, C.clawDamage, 'direCat');
        h.fireTimer = ticks(C.clawInterval);
      } else if (k.form === 'bear') {
        const B = D.elderbear;
        sim.meleeArc(u, B.swipeReach, B.swipeArcDegrees, B.swipeDamage, 'elderbear');
        h.fireTimer = ticks(B.swipeInterval);
      } else {
        const V = D.thornVolley;
        const middle = (V.darts - 1) / 2;
        for (let i = 0; i < V.darts; i++) {
          shoot(sim, u, 'thorn', turned(u.yaw, u.pitch, (i - middle) * V.spreadDegrees), V, V.damage);
        }
        h.fireTimer = ticks(V.interval);
      }
    }

    // Bramble Hide, in any form.
    if (takeQueued(u, 'alt')) {
      const H = D.brambleHide;
      sim.addShield(u, H.shield, H.duration, u, 'brambleHide');
      sim.addEffect(u, 'hot', u, 'brambleHide', H.duration, H.mend, H.mendInterval);
      sim.events.push({ type: 'cast', unit: u.id, ability: 'brambleHide', pos: v3(u.pos.x, u.pos.y, u.pos.z), dir: sim.aim(u), target: null });
      startCooldown(u, 'alt');
    }

    if (takeQueued(u, 'q')) castRoots(sim, u);

    // Dire Cat: F shifts and pounces; F again shifts back early.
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
    if (hitUnit) sim.damage(hitUnit, D.thornVolley.damage, owner, 'thornVolley', at);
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

  onDamageDealt(sim, u, amount, ability, target) {
    ultFromDamage(sim, u, amount, ability, target, D, OWN_ULT);
  },

  onDeath(sim, u) {
    if (kitOf(u).form) revert(sim, u);
  },
};
