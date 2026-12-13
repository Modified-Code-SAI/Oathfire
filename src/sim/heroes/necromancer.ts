// The necromancer. Striker: piercing bone shards, a draining grasp, raised
// skeletons, a mist form and a marching giant. (Display names live in data.ts.)
//
// Each button has more than one form, and the hero's build says which is in
// play. The standard forms come first in every section; the others follow.

import { DT, MOVE, NECROMANCER as N, ticks } from '../data';
import type { Sim } from '../sim';
import { BTN, type InputCmd, type SummonKind, type Unit } from '../types';
import { type V3, aimDir, clamp, clone, dot, levelDir, normalize, sub, v3, yawOf } from '../vec';
import type { HeroLogic } from './index';
import { groundAim, moveDir, pressedNow, queuePresses, setStance, shoot, startCooldown, takeQueued, ultFromDamage, readers } from './kit';

const OWN_ULT = ['ossuaryGiant', 'bonetide', 'paleAcre'];

interface GiantMarch {
  /** Original heading the giant was summoned along. */
  marchYaw: number;
  /** Active heading while detouring around an obstacle. */
  steerYaw: number;
  /** Preferred detour turn direction (+1 left, -1 right, 0 undecided) to avoid oscillation. */
  steerSide: number;
  /** Tick until which the current detour heading is held unless marchYaw clears sooner. */
  steerUntil: number;
  /** Target top-of-obstacle position while smoothly climbing over a low/medium obstacle. */
  climbTo: V3 | null;
  climbTicks: number;
  /** Enemy id the giant has paused to strike, or 0. */
  engageTarget: number;
  /** Smashes remaining on the engaged enemy before moving onward. */
  strikesLeft: number;
  /** Per-enemy tick until which we skip re-engaging them so the giant advances onward. */
  ignored: Record<number, number>;
}

interface NecromancerKit {
  /** Unit id being drained, or 0. */
  grasp: number;
  /** Ticks the current drain has run. */
  graspTicks: number;
  /** Corpse-Candle: each flame in the air, and whom it follows. */
  candles: { id: number; target: number }[];
  /** Barrow Sleep: the tick he rises, or 0 when he is not in the earth. */
  asleepUntil: number;
  /** Cold Passage: the enemies this rush has already passed through. */
  passed: number[];
  /** Per-giant navigation and nearby-enemy engagement state, keyed by giant unit id. */
  giants: Record<number, GiantMarch>;
}

const { kitOf, form, cooldownsFor } = readers<NecromancerKit>('necromancer', N);

// ------------------------------------------------------------ left mouse

/** Knucklebones: one bone dead on the crosshair and the rest in a ring around it. */
const throwBones = (sim: Sim, u: Unit): void => {
  const K = N.knucklebones;
  const spread = (K.spreadDegrees * Math.PI) / 180;
  for (let i = 0; i < K.count; i++) {
    let yaw = u.yaw, pitch = u.pitch;
    if (i > 0) {
      const around = ((i - 1) / (K.count - 1)) * Math.PI * 2 + Math.PI / 2;
      yaw += Math.cos(around) * spread;
      pitch += Math.sin(around) * spread;
    }
    shoot(sim, u, 'knucklebone', aimDir(yaw, pitch), K, K.damage);
  }
  u.hero!.fireTimer = ticks(K.interval);
};

/** Corpse-Candle: a slow flame. If he was aiming at someone, it follows them. */
const looseCandle = (sim: Sim, u: Unit): void => {
  const C = N.corpseCandle;
  const quarry = sim.pickEnemy(u, C.range, C.coneDegrees);
  const origin = sim.eye(u);
  const p = sim.spawnProjectile(u, 'corpseCandle', origin, sim.aim(u), C, C.damage);
  sim.events.push({ type: 'fire', unit: u.id, ability: 'corpseCandle', origin, dir: p.dir, projectile: p.id });
  if (quarry) kitOf(u).candles.push({ id: p.id, target: quarry.id });
  u.hero!.fireTimer = ticks(C.interval);
};

/** Turns each flame a little toward whoever it follows. One that has lost sight of them flies straight on. */
const steerCandles = (sim: Sim, u: Unit): void => {
  const k = kitOf(u);
  if (k.candles.length === 0) return;
  const turn = ((N.corpseCandle.turnDegrees * Math.PI) / 180) * DT;
  for (let i = k.candles.length - 1; i >= 0; i--) {
    const candle = k.candles[i]!;
    const p = sim.projectiles.find((q) => q.id === candle.id);
    if (!p) {
      k.candles.splice(i, 1);
      continue;
    }
    const quarry = sim.unit(candle.target);
    if (!quarry || !sim.canBeTargeted(quarry)) continue;
    const want = normalize(sub(sim.center(quarry), p.pos));
    const angle = Math.acos(clamp(dot(p.dir, want), -1, 1));
    if (angle <= turn) {
      p.dir = want;
      continue;
    }
    const sin = Math.sin(angle);
    if (sin < 1e-4) continue;
    const keep = Math.sin(angle - turn) / sin, lean = Math.sin(turn) / sin;
    p.dir = normalize(v3(p.dir.x * keep + want.x * lean, p.dir.y * keep + want.y * lean, p.dir.z * keep + want.z * lean));
  }
};

// ----------------------------------------------------------- right mouse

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

/** Ribcage: ribs come up around the enemy he aims at. It hurts them and holds them there. */
const castRibcage = (sim: Sim, u: Unit): void => {
  const R = N.ribcage;
  const target = sim.pickEnemy(u, R.range, R.coneDegrees);
  if (!target) {
    sim.events.push({ type: 'noTarget', unit: u.id, ability: 'ribcage' });
    return;
  }
  sim.events.push({ type: 'cast', unit: u.id, ability: 'ribcage', pos: clone(target.pos), dir: sim.aim(u), target: target.id });
  sim.damage(target, R.damage, u, 'ribcage', sim.center(target));
  sim.applyRoot(target, R.rootDuration, 'ribcage');
  startCooldown(u, 'alt');
};

/** Brittle Hex: for a while, whatever hits the enemy he aims at hurts them more. It does no harm of its own. */
const castBrittleHex = (sim: Sim, u: Unit): void => {
  const H = N.brittleHex;
  const target = sim.pickEnemy(u, H.range, H.coneDegrees);
  if (!target) {
    sim.events.push({ type: 'noTarget', unit: u.id, ability: 'brittleHex' });
    return;
  }
  sim.events.push({ type: 'cast', unit: u.id, ability: 'brittleHex', pos: clone(target.pos), dir: sim.aim(u), target: target.id });
  sim.addEffect(target, 'brittle', u, 'brittleHex', H.duration, H.damageTaken);
  startCooldown(u, 'alt');
};

// --------------------------------------------------------------------- Q

interface Bones {
  hp: number;
  radius: number;
  height: number;
  duration: number;
}

/** Calls up one skeleton at `spot`, or at his own feet if a wall stands between. */
const raise = (sim: Sim, u: Unit, kind: SummonKind, spot: V3, bones: Bones, quarry: Unit | null, firstAct: number): Unit => {
  const eye = sim.eye(u);
  const pos = sim.collision.lineOfSight(eye, v3(spot.x, eye.y, spot.z)) ? spot : v3(u.pos.x, u.pos.y + 0.1, u.pos.z);
  const risen = sim.addSummon(u, kind, pos, u.yaw, {
    hp: bones.hp,
    radius: bones.radius,
    height: bones.height,
    duration: bones.duration,
    walk: { radius: bones.radius, height: bones.height },
  });
  risen.summon!.target = quarry ? quarry.id : 0;
  risen.summon!.nextActTick = sim.tick + ticks(firstAct);
  return risen;
};

/** Place `i` of `count` in a row a step ahead of him, spread to either side. */
const rowSpot = (u: Unit, ahead: number, apart: number, i: number, count: number): V3 => {
  const fwd = levelDir(u.yaw);
  const side = (i - (count - 1) / 2) * 2 * apart;
  return v3(u.pos.x + fwd.x * ahead + fwd.z * -side, u.pos.y + 0.1, u.pos.z + fwd.z * ahead + fwd.x * side);
};

const raiseThralls = (sim: Sim, u: Unit): void => {
  const R = N.raiseThralls;
  const quarry = sim.pickEnemy(u, R.sightRange, R.coneDegrees);
  for (let i = 0; i < R.count; i++) raise(sim, u, 'thrall', rowSpot(u, R.spawnAhead, R.spawnApart, i, R.count), R, quarry, R.attackInterval / 2);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'raiseThralls', pos: clone(u.pos), dir: levelDir(u.yaw), target: quarry ? quarry.id : null });
  startCooldown(u, 'q');
};

/** Charnel Rush: three that are frail and fast, and good for one thing. */
const raiseRush = (sim: Sim, u: Unit): void => {
  const C = N.charnelRush;
  const quarry = sim.pickEnemy(u, C.sightRange, C.coneDegrees);
  for (let i = 0; i < C.count; i++) raise(sim, u, 'rusher', rowSpot(u, C.spawnAhead, C.spawnApart, i, C.count), C, quarry, 0);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'charnelRush', pos: clone(u.pos), dir: levelDir(u.yaw), target: quarry ? quarry.id : null });
  startCooldown(u, 'q');
};

/** Bone Thane: one that is tough, and stays by him. */
const raiseThane = (sim: Sim, u: Unit): void => {
  const B = N.boneThane;
  raise(sim, u, 'boneThane', rowSpot(u, B.spawnAhead, 0, 0, 1), B, null, B.attackInterval / 2);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'boneThane', pos: clone(u.pos), dir: levelDir(u.yaw), target: null });
  startCooldown(u, 'q');
};

/** The nearest enemy a skeleton can see that passes `accept`. Heroes come before dummies and other summons. */
const findQuarry = (sim: Sim, bones: Unit, range: number, accept?: (t: Unit) => boolean): Unit | null => {
  const from = sim.center(bones);
  let best: Unit | null = null;
  let bestScore = Infinity;
  for (const t of sim.units) {
    if (!sim.isEnemy(bones, t) || !sim.canBeTargeted(t) || (accept && !accept(t))) continue;
    const d = Math.hypot(t.pos.x - bones.pos.x, t.pos.y - bones.pos.y, t.pos.z - bones.pos.z);
    if (d > range || !sim.canSee(from, t)) continue;
    const score = d + (t.hero ? 0 : 1000);
    if (score < bestScore) {
      best = t;
      bestScore = score;
    }
  }
  return best;
};

interface Fighter {
  speed: number;
  attackReach: number;
  attackInterval: number;
  damage: number;
}

/** Walks a skeleton at its quarry and strikes once it is in reach. `ability` is what its blows are counted as. */
const fight = (sim: Sim, bones: Unit, owner: Unit, quarry: Unit, F: Fighter, ability: string): void => {
  const s = bones.summon!;
  const dx = quarry.pos.x - bones.pos.x, dz = quarry.pos.z - bones.pos.z;
  const flat = Math.hypot(dx, dz);
  if (flat > 1e-3) bones.yaw = yawOf(dx, dz);
  const gap = flat - bones.radius - quarry.radius;
  if (gap > F.attackReach) {
    sim.moveSummon(bones, (dx / flat) * F.speed, (dz / flat) * F.speed);
    return;
  }
  sim.moveSummon(bones, 0, 0);
  if (sim.tick < s.nextActTick || sim.isFrozen(bones) || sim.isStunned(bones)) return;
  if (Math.abs(quarry.pos.y - bones.pos.y) > 2) return;
  s.nextActTick = sim.tick + ticks(F.attackInterval);
  const at = sim.center(quarry);
  const guard = sim.barrierBetween(sim.center(bones), at, bones.team);
  if (guard) sim.damageBarrier(guard, F.damage, owner, ability, at);
  else sim.damage(quarry, F.damage, owner, ability, at);
  sim.events.push({ type: 'melee', unit: bones.id, ability: 'thrall', hits: guard ? 0 : 1 });
};

/** A thrall chases whoever it was set on, then whoever is nearest. Those of a Bonetide are counted as the ultimate's work. */
const tickThrall = (sim: Sim, thrall: Unit, owner: Unit): void => {
  const R = N.raiseThralls;
  const s = thrall.summon!;
  let quarry = s.target ? sim.unit(s.target) : undefined;
  if (!quarry || !sim.canBeTargeted(quarry)) {
    quarry = findQuarry(sim, thrall, R.sightRange) ?? undefined;
    s.target = quarry ? quarry.id : 0;
  }
  if (!quarry) {
    sim.moveSummon(thrall, 0, 0);
    return;
  }
  fight(sim, thrall, owner, quarry, R, s.kind === 'tideThrall' ? 'bonetide' : 'thrall');
};

/** A rusher sprints at its quarry and, on reaching them, bursts. */
const tickRusher = (sim: Sim, rusher: Unit, owner: Unit): void => {
  const C = N.charnelRush;
  const s = rusher.summon!;
  let quarry = s.target ? sim.unit(s.target) : undefined;
  if (!quarry || !sim.canBeTargeted(quarry)) {
    quarry = findQuarry(sim, rusher, C.sightRange) ?? undefined;
    s.target = quarry ? quarry.id : 0;
  }
  if (!quarry || sim.isStunned(rusher)) {
    sim.moveSummon(rusher, 0, 0);
    return;
  }
  const dx = quarry.pos.x - rusher.pos.x, dz = quarry.pos.z - rusher.pos.z;
  const flat = Math.hypot(dx, dz);
  if (flat > 1e-3) rusher.yaw = yawOf(dx, dz);
  const arrived = flat - rusher.radius - quarry.radius <= C.burstReach && Math.abs(quarry.pos.y - rusher.pos.y) <= 2;
  if (!arrived) {
    if (flat > 1e-3) sim.moveSummon(rusher, (dx / flat) * C.speed, (dz / flat) * C.speed);
    else sim.moveSummon(rusher, 0, 0);
    return;
  }
  const hits = sim.radialDamage(owner, sim.center(rusher), C.burstRadius, (edge) => C.centerDamage + (C.edgeDamage - C.centerDamage) * edge, 'charnelRush');
  sim.events.push({ type: 'burst', unit: rusher.id, ability: 'charnelRush', pos: clone(rusher.pos), radius: C.burstRadius, hits });
  sim.removeSummon(rusher, 'expired');
};

/** The thane fights whoever comes near the necromancer, and otherwise stands at his right hand. */
const tickThane = (sim: Sim, thane: Unit, owner: Unit): void => {
  const B = N.boneThane;
  const s = thane.summon!;
  const near = (t: Unit): boolean =>
    owner.alive && Math.hypot(t.pos.x - owner.pos.x, t.pos.z - owner.pos.z) <= B.guardRange && Math.abs(t.pos.y - owner.pos.y) < 4;
  let quarry = s.target ? sim.unit(s.target) : undefined;
  if (!quarry || !sim.canBeTargeted(quarry) || !near(quarry)) {
    quarry = findQuarry(sim, thane, B.guardRange * 2, near) ?? undefined;
    s.target = quarry ? quarry.id : 0;
  }
  if (quarry) {
    fight(sim, thane, owner, quarry, B, 'boneThane');
    return;
  }
  if (!owner.alive) {
    sim.moveSummon(thane, 0, 0);
    return;
  }
  const dx = owner.pos.x + Math.cos(owner.yaw) * B.postDistance - thane.pos.x;
  const dz = owner.pos.z - Math.sin(owner.yaw) * B.postDistance - thane.pos.z;
  const flat = Math.hypot(dx, dz);
  if (flat > 0.5) {
    thane.yaw = yawOf(dx, dz);
    sim.moveSummon(thane, (dx / flat) * B.speed, (dz / flat) * B.speed);
  } else {
    thane.yaw = owner.yaw;
    sim.moveSummon(thane, 0, 0);
  }
};

// --------------------------------------------------------------------- F

/** Gravewalk: mist form. It also slips any root or slow. */
const castGravewalk = (sim: Sim, u: Unit): void => {
  const W = N.gravewalk;
  sim.cleanse(u);
  sim.addEffect(u, 'phased', u, 'gravewalk', W.duration);
  sim.addEffect(u, 'haste', u, 'gravewalk', W.duration, W.moveSpeed);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'gravewalk', pos: clone(u.pos), dir: sim.aim(u), target: null });
};

/** Barrow Sleep: he sinks where he stands, out of everyone's reach, and mends until he rises. */
const castBarrowSleep = (sim: Sim, u: Unit): void => {
  const B = N.barrowSleep;
  sim.cleanse(u);
  sim.addEffect(u, 'phased', u, 'barrowSleep', B.duration);
  sim.addEffect(u, 'hot', u, 'barrowSleep', B.duration, B.mend, B.interval);
  // Held where he is: no walking or jumping until he rises.
  sim.startDash(u, 'barrowSleep', v3(), B.duration, true, false);
  kitOf(u).asleepUntil = sim.tick + ticks(B.duration);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'barrowSleep', pos: clone(u.pos), dir: levelDir(u.yaw), target: null });
};

/** Cold Passage: a short rush as mist, the way he is moving. */
const castColdPassage = (sim: Sim, u: Unit, cmd: InputCmd): void => {
  const C = N.coldPassage;
  const dir = moveDir(u, cmd);
  sim.cleanse(u);
  kitOf(u).passed = [];
  sim.addEffect(u, 'phased', u, 'coldPassage', C.duration);
  sim.startDash(u, 'coldPassage', v3(dir.x * C.speed, 0, dir.z * C.speed), C.duration);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'coldPassage', pos: clone(u.pos), dir, target: null });
};

/** While rushing as mist: each enemy he passes through is hurt once and slowed. A shield in the way keeps them from it. */
const passThrough = (sim: Sim, u: Unit): void => {
  const C = N.coldPassage;
  const k = kitOf(u);
  for (const t of sim.units) {
    if (!sim.canBeHit(t) || !sim.isEnemy(u, t) || k.passed.includes(t.id)) continue;
    if (t.pos.y >= u.pos.y + u.height || t.pos.y + t.height <= u.pos.y) continue;
    if (Math.hypot(t.pos.x - u.pos.x, t.pos.z - u.pos.z) - u.radius - t.radius > C.contactGap) continue;
    k.passed.push(t.id);
    const at = sim.center(t);
    if (sim.barrierBetween(sim.center(u), at, u.team)) continue;
    sim.damage(t, C.damage, u, 'coldPassage', at);
    sim.addEffect(t, 'slow', u, 'coldPassage', C.enemyDuration, C.enemySpeed);
  }
};

// --------------------------------------------------------------------- E

const GIANT_CLIMB_TICKS = 6;
const GIANT_PROBE_DEGREES = [35, 65, 95, 125] as const;

const giantState = (owner: Unit, giant: Unit): GiantMarch => {
  const k = kitOf(owner);
  let g = k.giants[giant.id];
  if (!g) {
    g = {
      marchYaw: giant.yaw,
      steerYaw: giant.yaw,
      steerSide: 0,
      steerUntil: 0,
      climbTo: null,
      climbTicks: 0,
      engageTarget: 0,
      strikesLeft: 0,
      ignored: {},
    };
    k.giants[giant.id] = g;
  }
  return g;
};

/** Executes one Ossuary Giant ground smash ahead of the giant. */
const giantSmash = (sim: Sim, giant: Unit, owner: Unit): void => {
  const G = N.ossuaryGiant;
  const fwd = levelDir(giant.yaw);
  giant.summon!.nextActTick = sim.tick + ticks(G.smashInterval);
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

/** Finds the nearest unignored enemy within `engageRange` of the giant's path. Heroes take priority over dummies/summons. */
const findGiantQuarry = (sim: Sim, giant: Unit, g: GiantMarch): Unit | null => {
  const G = N.ossuaryGiant;
  const from = sim.center(giant);
  let best: Unit | null = null;
  let bestScore = Infinity;
  for (const t of sim.units) {
    if (!sim.isEnemy(giant, t) || !sim.canBeTargeted(t)) continue;
    if ((g.ignored[t.id] ?? 0) > sim.tick) continue;
    if (Math.abs(t.pos.y - giant.pos.y) > 2.5) continue;
    const flat = Math.hypot(t.pos.x - giant.pos.x, t.pos.z - giant.pos.z);
    const gap = flat - giant.radius - t.radius;
    if (gap > G.engageRange || !sim.canSee(from, t)) continue;
    const score = gap + (t.hero ? 0 : 1000);
    if (score < bestScore) {
      best = t;
      bestScore = score;
    }
  }
  return best;
};

/** Probes candidate detour angles left and right of `marchYaw` and picks the clearest steering yaw. */
const pickGiantDetour = (sim: Sim, giant: Unit, g: GiantMarch): { yaw: number; side: number } | null => {
  const mover = giant.summon?.mover;
  if (!mover) return null;
  const sides = g.steerSide === -1 ? ([-1, 1] as const) : ([1, -1] as const);
  let bestYaw: number | null = null;
  let bestSide = 0;
  let bestScore = 0.25;
  for (const deg of GIANT_PROBE_DEGREES) {
    const rad = (deg * Math.PI) / 180;
    for (const side of sides) {
      const yaw = g.marchYaw + side * rad;
      const dir = levelDir(yaw);
      const clear = sim.collision.sweep(mover, giant.pos, dir, 3.2);
      // Prefer generous clearance with minimal deviation from the intended march line, with slight stickiness to current steerSide.
      const stick = side === g.steerSide ? 0.15 : 0;
      const score = Math.min(clear, 3.2) - deg * 0.012 + stick;
      if (clear > 0.45 && score > bestScore) {
        bestScore = score;
        bestYaw = yaw;
        bestSide = side;
      }
    }
  }
  return bestYaw !== null ? { yaw: bestYaw, side: bestSide } : null;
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
  // Prune expired giant entries before registering this one.
  const k = kitOf(u);
  for (const id of Object.keys(k.giants)) if (!sim.unit(Number(id))) delete k.giants[Number(id)];
  giantState(u, giant);
  u.hero!.ult = 0;
};

const tickGiant = (sim: Sim, giant: Unit, owner: Unit): void => {
  const G = N.ossuaryGiant;
  const s = giant.summon!;
  const g = giantState(owner, giant);
  const pinned = sim.isFrozen(giant) || sim.isStunned(giant);

  // 1. Finish any in-progress smooth stride up onto a climbable obstacle.
  if (g.climbTo) {
    if (pinned) {
      giant.vel.x = giant.vel.y = giant.vel.z = 0;
      return;
    }
    g.climbTicks--;
    const frac = 1 / Math.max(1, g.climbTicks + 1);
    giant.pos.x += (g.climbTo.x - giant.pos.x) * frac;
    giant.pos.y += (g.climbTo.y - giant.pos.y) * frac;
    giant.pos.z += (g.climbTo.z - giant.pos.z) * frac;
    giant.vel.x = giant.vel.y = giant.vel.z = 0;
    giant.grounded = true;
    if (g.climbTicks <= 0) {
      giant.pos = clone(g.climbTo);
      g.climbTo = null;
    }
    return;
  }

  // 2. Engage nearby enemies within ~2 m of the giant's line, delivering a few smashes before moving onward.
  let quarry = g.engageTarget ? sim.unit(g.engageTarget) : undefined;
  if (quarry) {
    const gap = Math.hypot(quarry.pos.x - giant.pos.x, quarry.pos.z - giant.pos.z) - giant.radius - quarry.radius;
    if (!sim.canBeTargeted(quarry) || g.strikesLeft <= 0 || gap > G.engageRange + 2.5 || Math.abs(quarry.pos.y - giant.pos.y) > 2.5) {
      if (g.strikesLeft <= 0) g.ignored[quarry.id] = sim.tick + ticks(G.engageCooldown);
      g.engageTarget = 0;
      quarry = undefined;
      giant.yaw = g.marchYaw;
    }
  }
  if (!quarry) {
    const found = findGiantQuarry(sim, giant, g);
    if (found) {
      g.engageTarget = found.id;
      g.strikesLeft = G.engageStrikes;
      quarry = found;
    }
  }
  if (quarry) {
    const dx = quarry.pos.x - giant.pos.x, dz = quarry.pos.z - giant.pos.z;
    const flat = Math.hypot(dx, dz);
    if (flat > 1e-3) giant.yaw = yawOf(dx, dz);
    const gap = flat - giant.radius - quarry.radius;
    if (gap > G.smashReach * 0.75 && flat > 1e-3) sim.moveSummon(giant, (dx / flat) * G.speed, (dz / flat) * G.speed);
    else sim.moveSummon(giant, 0, 0);
    if (giant.removed || sim.tick < s.nextActTick || pinned) return;
    giantSmash(sim, giant, owner);
    g.strikesLeft--;
    if (g.strikesLeft <= 0) {
      g.ignored[quarry.id] = sim.tick + ticks(G.engageCooldown);
      g.engageTarget = 0;
      giant.yaw = g.marchYaw;
    }
    return;
  }

  // 3. March forward along marchYaw, climbing over reasonable obstacles or detouring around taller ones.
  const mover = s.mover;
  const marchDir = levelDir(g.marchYaw);
  if (sim.tick < g.steerUntil && mover) {
    if (sim.collision.sweep(mover, giant.pos, marchDir, 2.2) >= 1.8) {
      g.steerUntil = 0;
      g.steerYaw = g.marchYaw;
    }
  } else {
    g.steerYaw = g.marchYaw;
  }
  giant.yaw = g.steerYaw;
  const moveDir = levelDir(giant.yaw);
  const bx = giant.pos.x, bz = giant.pos.z;
  sim.moveSummon(giant, moveDir.x * G.speed, moveDir.z * G.speed);
  if (giant.removed) return;

  if (!pinned && giant.grounded && mover) {
    const moved = Math.hypot(giant.pos.x - bx, giant.pos.z - bz);
    if (moved < G.speed * DT * 0.45) {
      const climb =
        sim.collision.climbSpot(mover, giant.pos, moveDir.x, moveDir.z, MOVE.stepHeight, G.climbReach, 0.25) ??
        (g.steerYaw !== g.marchYaw ? sim.collision.climbSpot(mover, giant.pos, marchDir.x, marchDir.z, MOVE.stepHeight, G.climbReach, 0.25) : null);
      if (climb) {
        g.climbTo = climb;
        g.climbTicks = GIANT_CLIMB_TICKS;
        g.steerUntil = 0;
        g.steerYaw = g.marchYaw;
        giant.yaw = g.marchYaw;
      } else {
        const detour = pickGiantDetour(sim, giant, g);
        if (detour) {
          g.steerYaw = detour.yaw;
          g.steerSide = detour.side;
          g.steerUntil = sim.tick + ticks(0.55);
          giant.yaw = detour.yaw;
        }
      }
    }
  }

  if (sim.tick < s.nextActTick || pinned) return;
  giantSmash(sim, giant, owner);
};

/** Bonetide: six ordinary thralls at once, in a ring around him. */
const raiseTide = (sim: Sim, u: Unit): void => {
  const B = N.bonetide, R = N.raiseThralls;
  for (let i = 0; i < B.count; i++) {
    const around = u.yaw + ((i + 0.5) / B.count) * Math.PI * 2;
    const spot = v3(u.pos.x - Math.sin(around) * B.ring, u.pos.y + 0.1, u.pos.z - Math.cos(around) * B.ring);
    raise(sim, u, 'tideThrall', spot, { ...R, duration: B.duration }, null, R.attackInterval / 2);
  }
  u.hero!.ult = 0;
  sim.events.push({ type: 'cast', unit: u.id, ability: 'bonetide', pos: clone(u.pos), dir: levelDir(u.yaw), target: null });
};

/** Pale Acre: the ground where he aims is blighted for a while. */
const blight = (sim: Sim, u: Unit): void => {
  const P = N.paleAcre;
  const at = groundAim(sim, u, P.range);
  sim.addZone(u, 'paleAcre', at, P.radius, P.duration, P.interval);
  u.hero!.ult = 0;
  sim.events.push({ type: 'cast', unit: u.id, ability: 'paleAcre', pos: at, dir: sim.aim(u), target: null });
};

export const necromancer: HeroLogic = {
  numbers: N,
  cooldowns: { alt: N.witheringGrasp.cooldown, q: N.raiseThralls.cooldown, f: N.gravewalk.cooldown },

  cooldownsFor,

  createKit(): NecromancerKit {
    return { grasp: 0, graspTicks: 0, candles: [], asleepUntil: 0, passed: [], giants: {} };
  },

  moveSpeedFactor(u) {
    return kitOf(u).grasp ? N.witheringGrasp.moveSpeedWhileDraining : 1;
  },

  tick(sim: Sim, u: Unit, cmd: InputCmd) {
    const h = u.hero!;
    const k = kitOf(u);
    const held = cmd.buttons;
    const pressed = pressedNow(u, cmd);
    const alt = form(u, 'alt');
    // The grasp is held, so only the forms that are pressed have a press worth remembering.
    queuePresses(u, pressed, alt !== 'witheringGrasp');
    steerCandles(sim, u);
    if (k.asleepUntil > 0 && sim.tick >= k.asleepUntil) k.asleepUntil = 0;

    if (h.buffer.f > 0 && h.cooldown.f === 0 && !h.dash) {
      h.buffer.f = 0;
      endGrasp(sim, u);
      const f = form(u, 'f');
      if (f === 'barrowSleep') castBarrowSleep(sim, u);
      else if (f === 'coldPassage') castColdPassage(sim, u, cmd);
      else castGravewalk(sim, u);
      startCooldown(u, 'f');
    }
    if (h.dash?.ability === 'coldPassage') passThrough(sim, u);
    const mist = sim.isPhased(u);
    setStance(sim, u, k.asleepUntil > 0 ? 'barrow' : mist ? 'mist' : '');
    // The meter: how long he has left in the earth, or as mist.
    const phase = mist ? u.effects.find((e) => e.kind === 'phased' && e.until > sim.tick) : undefined;
    if (k.asleepUntil > 0) h.gauge = (k.asleepUntil - sim.tick) / ticks(N.barrowSleep.duration);
    else h.gauge = phase ? (phase.until - sim.tick) / ticks(phase.ability === 'coldPassage' ? N.coldPassage.duration : N.gravewalk.duration) : 0;
    if (mist) return; // Mist cannot attack, and neither can a man in the earth.

    if (alt === 'witheringGrasp') tickGrasp(sim, u, held);
    else if (takeQueued(u, 'alt')) {
      if (alt === 'ribcage') castRibcage(sim, u);
      else castBrittleHex(sim, u);
    }
    const draining = k.grasp !== 0;

    // Left mouse.
    if (held & BTN.FIRE && !draining && h.fireTimer === 0) {
      const primary = form(u, 'primary');
      if (primary === 'knucklebones') {
        throwBones(sim, u);
      } else if (primary === 'corpseCandle') {
        looseCandle(sim, u);
      } else {
        shoot(sim, u, 'marrowLance', sim.aim(u), { ...N.marrowLance, pierce: true }, N.marrowLance.damage);
        h.fireTimer = ticks(N.marrowLance.interval);
      }
    }

    if (takeQueued(u, 'q')) {
      const q = form(u, 'q');
      if (q === 'charnelRush') raiseRush(sim, u);
      else if (q === 'boneThane') raiseThane(sim, u);
      else raiseThralls(sim, u);
    }

    if (pressed & BTN.ULT && h.ult >= 100) {
      const ult = form(u, 'ult');
      if (ult === 'bonetide') raiseTide(sim, u);
      else if (ult === 'paleAcre') blight(sim, u);
      else summonGiant(sim, u);
    }
  },

  tickSummon(sim, summon) {
    const owner = sim.unit(summon.summon!.owner);
    if (!owner) return;
    const kind = summon.summon!.kind;
    if (kind === 'thrall' || kind === 'tideThrall') tickThrall(sim, summon, owner);
    else if (kind === 'rusher') tickRusher(sim, summon, owner);
    else if (kind === 'boneThane') tickThane(sim, summon, owner);
    else if (kind === 'ossuaryGiant') tickGiant(sim, summon, owner);
  },

  onZonePulse(sim, zone) {
    const owner = sim.unit(zone.owner);
    if (!owner || zone.kind !== 'paleAcre') return;
    const P = N.paleAcre;
    let taken = 0;
    for (const t of sim.units) {
      if (!sim.canBeHit(t) || !sim.isEnemy(owner, t) || !sim.inCircle(zone.pos, zone.radius, t)) continue;
      taken += sim.damage(t, P.damage, owner, 'paleAcre', sim.center(t));
      // Kept up pulse by pulse, so stepping off the ground ends the slow almost at once.
      sim.addEffect(t, 'slow', owner, 'paleAcre', P.interval + 0.15, P.enemySpeed);
    }
    if (taken > 0) sim.heal(owner, taken * P.healShare, owner, 'paleAcre');
  },

  onProjectileHit(sim, p, at, normal, hitUnit) {
    const owner = sim.unit(p.owner);
    if (!owner) return;
    sim.events.push({ type: 'impact', kind: p.kind, pos: at, normal, hitUnit: hitUnit?.id ?? null, projectile: p.id });
    if (!hitUnit) return;
    const ability = p.kind === 'knucklebone' ? 'knucklebones' : p.kind === 'corpseCandle' ? 'corpseCandle' : 'marrowLance';
    sim.damage(hitUnit, p.power, owner, ability, at);
  },

  onStrikeLand() {},

  onDamageDealt(sim, u, amount, ability, target) {
    ultFromDamage(sim, u, amount, ability, target, N, OWN_ULT);
  },

  onInterrupt(sim, u) {
    endGrasp(sim, u);
  },

  onRespawn(_sim, u) {
    const k = kitOf(u);
    k.candles = [];
    k.asleepUntil = 0;
    k.passed = [];
    k.giants = {};
  },
};
