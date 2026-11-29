// The rogue. Prowler: fast knives, a fan of poisoned blades, invisibility, a
// teleport with a way back, and a mark that sets up a kill. (Display names live in data.ts.)

import { ROGUE as R, ticks } from '../data';
import type { Sim } from '../sim';
import { BTN, type InputCmd, type Unit } from '../types';
import { type V3, clone, dist, normalize, turned, v3 } from '../vec';
import type { HeroLogic } from './index';
import { pressedNow, queuePresses, setStance, shoot, startCooldown, takeQueued, ultFromDamage } from './kit';

const OWN_ULT = ['killingMark'];
/** The hits that count as "your next hit" for a Killing Mark. Poison ticking does not. */
const DIRECT_HITS = ['throwingKnives', 'venomFan'];

interface RogueKit {
  /** Where Duskstep was cast from, while a second press can still go back there. */
  back: V3 | null;
  backUntil: number;
  /** Unit id carrying this rogue's Killing Mark, or 0. */
  marked: number;
  markUntil: number;
}

const kitOf = (u: Unit): RogueKit => u.hero!.kit as RogueKit;

/** Attacking ends Nightshroud. */
const unveil = (sim: Sim, u: Unit): void => {
  if (sim.hasEffect(u, 'stealth', 'nightshroud')) sim.removeEffects(u, 'nightshroud');
};

const throwFan = (sim: Sim, u: Unit): void => {
  const F = R.venomFan;
  const middle = (F.blades - 1) / 2;
  for (let i = 0; i < F.blades; i++) {
    shoot(sim, u, 'venomBlade', turned(u.yaw, u.pitch, (i - middle) * F.spreadDegrees), F, F.damage);
  }
  startCooldown(u, 'alt');
};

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

export const rogue: HeroLogic = {
  numbers: R,
  cooldowns: { alt: R.venomFan.cooldown, q: R.nightshroud.cooldown, f: R.duskstep.cooldown },

  createKit(): RogueKit {
    return { back: null, backUntil: 0, marked: 0, markUntil: 0 };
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

    // Throwing Knives.
    if (held & BTN.FIRE && h.fireTimer === 0) {
      unveil(sim, u);
      shoot(sim, u, 'knife', sim.aim(u), R.throwingKnives, R.throwingKnives.damage);
      h.fireTimer = ticks(R.throwingKnives.interval);
    }

    if (takeQueued(u, 'alt')) {
      unveil(sim, u);
      throwFan(sim, u);
    }

    if (takeQueued(u, 'q')) {
      const N = R.nightshroud;
      sim.addEffect(u, 'stealth', u, 'nightshroud', N.duration);
      sim.addEffect(u, 'haste', u, 'nightshroud', N.duration, N.moveSpeed);
      sim.events.push({ type: 'cast', unit: u.id, ability: 'nightshroud', pos: v3(u.pos.x, u.pos.y, u.pos.z), dir: sim.aim(u), target: null });
      startCooldown(u, 'q');
    }
    setStance(sim, u, sim.hasEffect(u, 'stealth', 'nightshroud') ? 'veiled' : '');

    // Duskstep: the first press goes, a second press soon after comes back.
    if (k.back && sim.tick >= k.backUntil) k.back = null;
    if (h.buffer.f > 0 && !sim.isFrozen(u)) {
      if (k.back) {
        h.buffer.f = 0;
        sim.teleport(u, k.back);
        k.back = null;
      } else if (h.cooldown.f === 0) {
        h.buffer.f = 0;
        duskstep(sim, u);
      }
    }
    h.gauge = k.back ? (k.backUntil - sim.tick) / ticks(R.duskstep.returnWindow) : 0;

    if (pressed & BTN.ULT && h.ult >= 100) castMark(sim, u);
  },

  onProjectileHit(sim, p, at, normal, hitUnit) {
    const owner = sim.unit(p.owner);
    if (!owner) return;
    sim.events.push({ type: 'impact', kind: p.kind, pos: at, normal, hitUnit: hitUnit?.id ?? null, projectile: p.id });
    if (!hitUnit) return;
    if (p.kind === 'knife') {
      const K = R.throwingKnives;
      const far = Math.min(1, Math.max(0, (dist(p.origin, at) - K.fullDamageRange) / (K.farRange - K.fullDamageRange)));
      sim.damage(hitUnit, K.damage * (1 - (1 - K.farShare) * far), owner, 'throwingKnives', at);
    } else {
      const F = R.venomFan;
      sim.damage(hitUnit, F.damage, owner, 'venomFan', at);
      sim.addEffect(hitUnit, 'dot', owner, 'venom', F.poisonDuration, F.poisonDamage, F.poisonInterval);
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
  },
};
