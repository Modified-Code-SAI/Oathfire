// The necromancer. Striker: piercing bone shards, a draining grasp, raised
// skeletons, a mist form and a marching giant. (Display names live in data.ts.)

import { NECROMANCER as N, ticks } from '../data';
import type { Sim } from '../sim';
import { BTN, type InputCmd, type Unit } from '../types';
import { levelDir, v3, yawOf } from '../vec';
import type { HeroLogic } from './index';
import { pressedNow, queuePresses, setStance, shoot, startCooldown, takeQueued, ultFromDamage } from './kit';

const OWN_ULT = ['ossuaryGiant'];

interface NecromancerKit {
  /** Unit id being drained, or 0. */
  grasp: number;
  /** Ticks the current drain has run. */
  graspTicks: number;
}

const kitOf = (u: Unit): NecromancerKit => u.hero!.kit as NecromancerKit;

const endGrasp = (sim: Sim, u: Unit): void => {
  const k = kitOf(u);
  if (!k.grasp) return;
  k.grasp = 0;
  k.graspTicks = 0;
  startCooldown(u, 'alt');
  sim.events.push({ type: 'channelEnd', unit: u.id, ability: 'witheringGrasp' });
};

/** Withering Grasp: held on an enemy, it pulses damage and sends most of it back as health. */
const tickGrasp = (sim: Sim, u: Unit, held: number): void => {
  const G = N.witheringGrasp;
  const k = kitOf(u);
  const h = u.hero!;
  const eye = sim.eye(u);
  if (!k.grasp) {
    if (!(held & BTN.ALT) || h.cooldown.alt > 0) return;
    const target = sim.pickEnemy(u, G.range, G.coneDegrees);
    if (!target) return;
    k.grasp = target.id;
    k.graspTicks = 0;
    sim.events.push({ type: 'channelStart', unit: u.id, ability: 'witheringGrasp', target: target.id });
    return;
  }
  const target = sim.unit(k.grasp);
  const holds =
    target !== undefined &&
    (held & BTN.ALT) !== 0 &&
    k.graspTicks < ticks(G.maxDuration) &&
    sim.canBeTargeted(target) &&
    sim.distanceToUnit(eye, target) <= G.breakRange &&
    sim.clearShot(eye, target, u.team);
  if (!holds) {
    endGrasp(sim, u);
    return;
  }
  k.graspTicks++;
  if (k.graspTicks % ticks(G.interval) === 0) {
    const dealt = sim.damage(target, G.damage, u, 'witheringGrasp', sim.center(target));
    if (dealt > 0) sim.heal(u, dealt * G.healShare, u, 'witheringGrasp');
  }
};

const raiseThralls = (sim: Sim, u: Unit): void => {
  const R = N.raiseThralls;
  const fwd = levelDir(u.yaw);
  const eye = sim.eye(u);
  const quarry = sim.pickEnemy(u, R.sightRange, R.coneDegrees);
  for (let i = 0; i < R.count; i++) {
    // Spread the pair to either side, a step ahead; if a wall is in the way, rise at the caster's feet.
    const side = (i - (R.count - 1) / 2) * 2 * R.spawnApart;
    let pos = v3(
      u.pos.x + fwd.x * R.spawnAhead + fwd.z * -side,
      u.pos.y + 0.1,
      u.pos.z + fwd.z * R.spawnAhead + fwd.x * side,
    );
    if (!sim.collision.lineOfSight(eye, v3(pos.x, eye.y, pos.z))) pos = v3(u.pos.x, u.pos.y + 0.1, u.pos.z);
    const thrall = sim.addSummon(u, 'thrall', pos, u.yaw, {
      hp: R.hp,
      radius: R.radius,
      height: R.height,
      duration: R.duration,
      walk: { radius: R.radius, height: R.height },
    });
    thrall.summon!.target = quarry ? quarry.id : 0;
    thrall.summon!.nextActTick = sim.tick + ticks(R.attackInterval / 2);
  }
  sim.events.push({ type: 'cast', unit: u.id, ability: 'raiseThralls', pos: v3(u.pos.x, u.pos.y, u.pos.z), dir: fwd, target: quarry ? quarry.id : null });
  startCooldown(u, 'q');
};

/** The nearest enemy a thrall can see. Heroes come before dummies and other summons. */
const findQuarry = (sim: Sim, thrall: Unit): Unit | null => {
  const from = sim.center(thrall);
  let best: Unit | null = null;
  let bestScore = Infinity;
  for (const t of sim.units) {
    if (!sim.isEnemy(thrall, t) || !sim.canBeTargeted(t)) continue;
    const d = Math.hypot(t.pos.x - thrall.pos.x, t.pos.y - thrall.pos.y, t.pos.z - thrall.pos.z);
    if (d > N.raiseThralls.sightRange || !sim.canSee(from, t)) continue;
    const score = d + (t.hero ? 0 : 1000);
    if (score < bestScore) {
      best = t;
      bestScore = score;
    }
  }
  return best;
};

const tickThrall = (sim: Sim, thrall: Unit, owner: Unit): void => {
  const R = N.raiseThralls;
  const s = thrall.summon!;
  let quarry = s.target ? sim.unit(s.target) : undefined;
  if (!quarry || !sim.canBeTargeted(quarry)) {
    quarry = findQuarry(sim, thrall) ?? undefined;
    s.target = quarry ? quarry.id : 0;
  }
  if (!quarry) {
    sim.moveSummon(thrall, 0, 0);
    return;
  }
  const dx = quarry.pos.x - thrall.pos.x, dz = quarry.pos.z - thrall.pos.z;
  const flat = Math.hypot(dx, dz);
  if (flat > 1e-3) thrall.yaw = yawOf(dx, dz);
  const gap = flat - thrall.radius - quarry.radius;
  if (gap > R.attackReach) {
    sim.moveSummon(thrall, (dx / flat) * R.speed, (dz / flat) * R.speed);
    return;
  }
  sim.moveSummon(thrall, 0, 0);
  if (sim.tick < s.nextActTick || sim.isFrozen(thrall) || sim.isStunned(thrall)) return;
  if (Math.abs(quarry.pos.y - thrall.pos.y) > 2) return;
  s.nextActTick = sim.tick + ticks(R.attackInterval);
  const at = sim.center(quarry);
  const guard = sim.barrierBetween(sim.center(thrall), at, thrall.team);
  if (guard) sim.damageBarrier(guard, R.damage, owner, 'thrall', at);
  else sim.damage(quarry, R.damage, owner, 'thrall', at);
  sim.events.push({ type: 'melee', unit: thrall.id, ability: 'thrall', hits: guard ? 0 : 1 });
};

const summonGiant = (sim: Sim, u: Unit): void => {
  const G = N.ossuaryGiant;
  const fwd = levelDir(u.yaw);
  const eye = sim.eye(u);
  const wall = sim.collision.raycast(eye, fwd, G.spawnAhead + G.walkRadius + 0.2);
  const ahead = wall ? Math.max(0, wall.distance - G.walkRadius - 0.2) : G.spawnAhead;
  const giant = sim.addSummon(u, 'ossuaryGiant', v3(u.pos.x + fwd.x * ahead, u.pos.y + 0.1, u.pos.z + fwd.z * ahead), u.yaw, {
    hp: G.hp,
    radius: G.radius,
    height: G.height,
    duration: G.duration,
    walk: { radius: G.walkRadius, height: G.walkHeight },
  });
  giant.summon!.nextActTick = sim.tick + ticks(G.smashInterval);
  u.hero!.ult = 0;
};

const tickGiant = (sim: Sim, giant: Unit, owner: Unit): void => {
  const G = N.ossuaryGiant;
  const s = giant.summon!;
  const fwd = levelDir(giant.yaw);
  sim.moveSummon(giant, fwd.x * G.speed, fwd.z * G.speed);
  if (giant.removed || sim.tick < s.nextActTick || sim.isFrozen(giant) || sim.isStunned(giant)) return;
  s.nextActTick = sim.tick + ticks(G.smashInterval);
  const center = v3(giant.pos.x + fwd.x * G.smashReach, giant.pos.y + 0.6, giant.pos.z + fwd.z * G.smashReach);
  const hits = sim.radialDamage(
    owner,
    center,
    G.smashRadius,
    (edge) => G.centerDamage + (G.edgeDamage - G.centerDamage) * edge,
    'ossuaryGiant',
  );
  sim.events.push({ type: 'burst', unit: giant.id, ability: 'ossuaryGiant', pos: v3(center.x, giant.pos.y, center.z), radius: G.smashRadius, hits });
};

export const necromancer: HeroLogic = {
  numbers: N,
  cooldowns: { alt: N.witheringGrasp.cooldown, q: N.raiseThralls.cooldown, f: N.gravewalk.cooldown },

  createKit(): NecromancerKit {
    return { grasp: 0, graspTicks: 0 };
  },

  moveSpeedFactor(u) {
    return kitOf(u).grasp ? N.witheringGrasp.moveSpeedWhileDraining : 1;
  },

  tick(sim: Sim, u: Unit, cmd: InputCmd) {
    const h = u.hero!;
    const held = cmd.buttons;
    const pressed = pressedNow(u, cmd);
    queuePresses(u, pressed);

    // Gravewalk: mist form. It also slips any root or slow.
    if (takeQueued(u, 'f')) {
      const W = N.gravewalk;
      endGrasp(sim, u);
      sim.cleanse(u);
      sim.addEffect(u, 'phased', u, 'gravewalk', W.duration);
      sim.addEffect(u, 'haste', u, 'gravewalk', W.duration, W.moveSpeed);
      sim.events.push({ type: 'cast', unit: u.id, ability: 'gravewalk', pos: v3(u.pos.x, u.pos.y, u.pos.z), dir: sim.aim(u), target: null });
      startCooldown(u, 'f');
    }
    const mist = sim.isPhased(u);
    setStance(sim, u, mist ? 'mist' : '');
    if (mist) return; // Mist cannot attack.

    tickGrasp(sim, u, held);
    const draining = kitOf(u).grasp !== 0;

    // Marrow Lance.
    if (held & BTN.FIRE && !draining && h.fireTimer === 0) {
      shoot(sim, u, 'marrowLance', sim.aim(u), { ...N.marrowLance, pierce: true }, N.marrowLance.damage);
      h.fireTimer = ticks(N.marrowLance.interval);
    }

    if (takeQueued(u, 'q')) raiseThralls(sim, u);

    if (pressed & BTN.ULT && h.ult >= 100) summonGiant(sim, u);
  },

  tickSummon(sim, summon) {
    const owner = sim.unit(summon.summon!.owner);
    if (!owner) return;
    if (summon.summon!.kind === 'thrall') tickThrall(sim, summon, owner);
    else if (summon.summon!.kind === 'ossuaryGiant') tickGiant(sim, summon, owner);
  },

  onProjectileHit(sim, p, at, normal, hitUnit) {
    const owner = sim.unit(p.owner);
    if (!owner) return;
    sim.events.push({ type: 'impact', kind: p.kind, pos: at, normal, hitUnit: hitUnit?.id ?? null, projectile: p.id });
    if (hitUnit) sim.damage(hitUnit, N.marrowLance.damage, owner, 'marrowLance', at);
  },

  onStrikeLand() {},

  onDamageDealt(sim, u, amount, ability, target) {
    ultFromDamage(sim, u, amount, ability, target, N, OWN_ULT);
  },

  onInterrupt(sim, u) {
    endGrasp(sim, u);
  },
};
