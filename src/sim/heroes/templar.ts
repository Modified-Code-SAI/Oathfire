// The templar. Bulwark: bolts of light, a wall of light, blessed ground, an
// untouchable dash and a dome of safety. (Display names live in data.ts.)
//
// Each button has more than one form, and the hero's build says which is in
// play. The standard forms come first; the others follow them.

import { type AbilitySlot, type Build, DT, TEMPLAR as T, formOf, ticks } from '../data';
import type { Sim } from '../sim';
import { BTN, type Barrier, type BarrierKind, type CooldownSlot, type InputCmd, type Unit } from '../types';
import { addScaled, clone, levelDir, v3 } from '../vec';
import type { HeroLogic } from './index';
import {
  moveDir,
  pressedNow,
  queuePresses,
  shoot,
  startCooldown,
  takeQueued,
  ultFromDamage,
  ultFromHealing,
} from './kit';

const OWN_ULT = ['aegis', 'suncrowned', 'curtainOfDay'];
/** Seconds between the dome's checks of who is inside. Short, so stepping out ends the safety at once. */
const AEGIS_PULSE = 2 / 60;
const AEGIS_LINGER = 4 / 60;

interface TemplarKit {
  /** Rolling Dawn: the id of the wall on the move, or 0. */
  rolling: number;
  /** Pilgrim's Halo: the id of the circle that goes with her, or 0. */
  halo: number;
  /** Steadfast Light: the tick it ends, or 0 when she is not standing fast. */
  steadfastUntil: number;
  /** Suncrowned: the tick the crown fades, or 0 when she wears none. */
  crownedUntil: number;
}

const kitOf = (u: Unit): TemplarKit => u.hero!.kit as TemplarKit;
const formIn = (build: Readonly<Build>, slot: AbilitySlot): string => formOf('templar', slot, build);
const form = (u: Unit, slot: AbilitySlot): string => formIn(u.hero!.build, slot);
/** The wait of whichever form a build puts on a button. Every form of her three waiting buttons has one. */
const waitIn = (build: Readonly<Build>, slot: CooldownSlot): number =>
  (T as unknown as Record<string, { cooldown: number }>)[formIn(build, slot)]!.cooldown;

/** How much harder her left mouse hits right now: more under the crown, otherwise as written. */
const might = (u: Unit): number => (kitOf(u).crownedUntil > 0 ? T.suncrowned.damageBonus : 1);

// ------------------------------------------------------------ left mouse

/** Tolling Mace: no bolt at all. The mace is swung, and everyone in the arc is struck. */
const swingMace = (sim: Sim, u: Unit): void => {
  const M = T.tollingMace;
  sim.meleeArc(u, M.reach, M.arcDegrees, M.damage * might(u), 'tollingMace');
  u.hero!.fireTimer = ticks(M.interval);
};

// ----------------------------------------------------------- right mouse

interface WallSpec {
  placeDistance: number;
  halfWidth: number;
  halfHeight: number;
  hp: number;
  duration: number;
}

/** Stands a wall of light on the ground ahead of her, facing the way she faces. */
const plantWall = (sim: Sim, u: Unit, kind: BarrierKind, L: WallSpec): Barrier => {
  const fwd = levelDir(u.yaw);
  const eye = sim.eye(u);
  // Never plant it inside a wall: pull it back to just in front of whatever is there.
  const wall = sim.collision.raycast(eye, fwd, L.placeDistance + 0.5);
  const ahead = wall ? Math.max(0.8, wall.distance - 0.5) : L.placeDistance;
  const x = u.pos.x + fwd.x * ahead, z = u.pos.z + fwd.z * ahead;
  const down = sim.collision.raycast(v3(x, eye.y, z), v3(0, -1, 0), 12);
  const groundY = down ? eye.y - down.distance : u.pos.y;
  return sim.addBarrier(u, kind, v3(x, groundY + L.halfHeight, z), u.yaw, L.halfWidth, L.halfHeight, L.hp, L.duration);
};

/** Daymantle: a shield of light on the ally she aims at, or on herself when there is none to aim at. */
const castDaymantle = (sim: Sim, u: Unit): void => {
  const D = T.daymantle;
  const ally = sim.pickAlly(u, D.range, D.coneDegrees);
  const target = ally ?? u;
  sim.addShield(target, ally ? D.shield : D.selfShield, D.duration, u, 'daymantle');
  sim.events.push({ type: 'cast', unit: u.id, ability: 'daymantle', pos: clone(target.pos), dir: sim.aim(u), target: target.id });
  startCooldown(u, 'alt');
};

/** Rolling Dawn: slides the wall on its way for one tick. It stops at anything solid, and follows the ground over a step. */
const rollWall = (sim: Sim, wall: Barrier): void => {
  const R = T.rollingDawn;
  const fwd = levelDir(wall.yaw);
  const step = R.speed * DT;
  if (sim.collision.raycast(wall.pos, fwd, step + 0.6)) return;
  const next = addScaled(wall.pos, fwd, step);
  const floor = sim.collision.raycast(v3(next.x, next.y + 0.5, next.z), v3(0, -1, 0), wall.halfHeight + 0.5 + R.stepHeight);
  if (floor) {
    const y = next.y + 0.5 - floor.distance + wall.halfHeight;
    if (Math.abs(y - next.y) <= R.stepHeight) next.y = y;
  }
  wall.pos = next;
};

// --------------------------------------------------------------------- F

const radiantStep = (sim: Sim, u: Unit, cmd: InputCmd): void => {
  const R = T.radiantStep;
  const dir = moveDir(u, cmd);
  sim.startDash(u, 'radiantStep', v3(dir.x * R.speed, 0, dir.z * R.speed), R.duration);
  sim.addEffect(u, 'immune', u, 'radiantStep', R.immuneDuration);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'radiantStep', pos: v3(u.pos.x, u.pos.y, u.pos.z), dir, target: null });
  startCooldown(u, 'f');
};

/** Steadfast Light: she goes nowhere. For a moment nothing can hurt her, and she can do nothing but walk slowly. */
const standFast = (sim: Sim, u: Unit): void => {
  const S = T.steadfastLight;
  sim.addEffect(u, 'immune', u, 'steadfastLight', S.duration);
  kitOf(u).steadfastUntil = sim.tick + ticks(S.duration);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'steadfastLight', pos: clone(u.pos), dir: levelDir(u.yaw), target: null });
  startCooldown(u, 'f');
};

/** Gilded Wake: a dash that can be hurt. She and the allies near where she set off run faster for a while. */
const gildedWake = (sim: Sim, u: Unit, cmd: InputCmd): void => {
  const G = T.gildedWake;
  const dir = moveDir(u, cmd);
  const from = clone(u.pos);
  const center = sim.center(u);
  let hits = 0;
  for (const t of sim.units) {
    if (!t.alive || t.removed || !sim.isAllyHero(u, t) || sim.distanceToUnit(center, t) > G.radius) continue;
    sim.addEffect(t, 'haste', u, 'gildedWake', G.allyDuration, G.allySpeed);
    if (t !== u) hits++;
  }
  sim.startDash(u, 'gildedWake', v3(dir.x * G.speed, 0, dir.z * G.speed), G.duration);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'gildedWake', pos: from, dir, target: null });
  sim.events.push({ type: 'burst', unit: u.id, ability: 'gildedWake', pos: from, radius: G.radius, hits });
  startCooldown(u, 'f');
};

// --------------------------------------------------------------------- E

/** Suncrowned: a great shield, sure feet and a heavier hand, for herself alone. */
const crownHerself = (sim: Sim, u: Unit): void => {
  const C = T.suncrowned;
  const h = u.hero!;
  sim.addEffect(u, 'steady', u, 'suncrowned', C.duration);
  sim.addShield(u, C.shield, C.duration, u, 'suncrowned');
  kitOf(u).crownedUntil = sim.tick + ticks(C.duration);
  h.ult = 0;
  h.gauge = 1;
  // Her own harder blows must not fill the next crown while this one lasts.
  h.ultLocked = true;
  sim.events.push({ type: 'cast', unit: u.id, ability: 'suncrowned', pos: clone(u.pos), dir: levelDir(u.yaw), target: null });
};

const dropCrown = (u: Unit): void => {
  kitOf(u).crownedUntil = 0;
  u.hero!.ultLocked = false;
  u.hero!.gauge = 0;
};

export const templar: HeroLogic = {
  numbers: T,
  cooldowns: { alt: T.lightwall.cooldown, q: T.sunward.cooldown, f: T.radiantStep.cooldown },

  cooldownsFor(build) {
    return { alt: waitIn(build, 'alt'), q: waitIn(build, 'q'), f: waitIn(build, 'f') };
  },

  createKit(): TemplarKit {
    return { rolling: 0, halo: 0, steadfastUntil: 0, crownedUntil: 0 };
  },

  moveSpeedFactor(u) {
    return kitOf(u).steadfastUntil > 0 ? T.steadfastLight.moveSpeed : 1;
  },

  tick(sim: Sim, u: Unit, cmd: InputCmd) {
    const h = u.hero!;
    const k = kitOf(u);
    const held = cmd.buttons;
    const pressed = pressedNow(u, cmd);
    queuePresses(u, pressed, true);

    // What she set going earlier and still tends.
    if (k.rolling) {
      const wall = sim.barrier(k.rolling);
      if (wall) rollWall(sim, wall);
      else k.rolling = 0;
    }
    if (k.halo) {
      const halo = sim.zones.find((z) => z.id === k.halo);
      if (halo) halo.pos = clone(u.pos);
      else k.halo = 0;
    }
    if (k.crownedUntil > 0) {
      if (sim.tick >= k.crownedUntil) dropCrown(u);
      else h.gauge = (k.crownedUntil - sim.tick) / ticks(T.suncrowned.duration);
    }
    if (k.steadfastUntil > 0) {
      // Standing fast: nothing else until it ends. Presses made meanwhile wait their turn.
      if (sim.tick < k.steadfastUntil) return;
      k.steadfastUntil = 0;
    }

    // Left mouse.
    if (held & BTN.FIRE && h.fireTimer === 0 && !h.dash) {
      const primary = form(u, 'primary');
      if (primary === 'tollingMace') {
        swingMace(sim, u);
      } else if (primary === 'noonstar') {
        shoot(sim, u, 'noonstar', sim.aim(u), T.noonstar, T.noonstar.damage * might(u));
        h.fireTimer = ticks(T.noonstar.interval);
      } else {
        shoot(sim, u, 'sunhammer', sim.aim(u), T.sunhammer, T.sunhammer.damage * might(u));
        h.fireTimer = ticks(T.sunhammer.interval);
      }
    }

    if (takeQueued(u, 'alt')) {
      const alt = form(u, 'alt');
      if (alt === 'daymantle') {
        castDaymantle(sim, u);
      } else if (alt === 'rollingDawn') {
        k.rolling = plantWall(sim, u, 'rollingDawn', T.rollingDawn).id;
        startCooldown(u, 'alt');
      } else {
        plantWall(sim, u, 'lightwall', T.lightwall);
        startCooldown(u, 'alt');
      }
    }

    if (takeQueued(u, 'q')) {
      const q = form(u, 'q');
      const at = clone(u.pos);
      if (q === 'pilgrimsHalo') {
        const H = T.pilgrimsHalo;
        k.halo = sim.addZone(u, 'pilgrimsHalo', at, H.radius, H.duration, H.interval).id;
      } else if (q === 'scouringLight') {
        const S = T.scouringLight;
        sim.addZone(u, 'scouringLight', at, S.radius, S.duration, S.interval);
      } else {
        const S = T.sunward;
        sim.addZone(u, 'sunward', at, S.radius, S.duration, S.interval);
      }
      startCooldown(u, 'q');
    }

    if (h.buffer.f > 0 && h.cooldown.f === 0 && !h.dash) {
      const f = form(u, 'f');
      // Standing fast needs no legs, so a root does not stop it. The dashes do.
      if (f === 'steadfastLight') {
        h.buffer.f = 0;
        standFast(sim, u);
        return;
      }
      if (!sim.isFrozen(u)) {
        h.buffer.f = 0;
        if (f === 'gildedWake') gildedWake(sim, u, cmd);
        else radiantStep(sim, u, cmd);
      }
    }

    if (pressed & BTN.ULT && h.ult >= 100) {
      const ult = form(u, 'ult');
      if (ult === 'suncrowned') {
        crownHerself(sim, u);
      } else if (ult === 'curtainOfDay') {
        const wall = plantWall(sim, u, 'curtainOfDay', T.curtainOfDay);
        sim.events.push({ type: 'cast', unit: u.id, ability: 'curtainOfDay', pos: clone(wall.pos), dir: levelDir(u.yaw), target: null });
        h.ult = 0;
      } else {
        const A = T.aegis;
        sim.addZone(u, 'aegis', v3(u.pos.x, u.pos.y, u.pos.z), A.radius, A.duration, AEGIS_PULSE);
        h.ult = 0;
      }
    }
  },

  onZonePulse(sim, zone) {
    const owner = sim.unit(zone.owner);
    if (!owner) return;
    if (zone.kind === 'sunward' || zone.kind === 'pilgrimsHalo') {
      const S = zone.kind === 'sunward' ? T.sunward : T.pilgrimsHalo;
      for (const t of sim.units) {
        if (!t.alive || t.removed || !sim.inCircle(zone.pos, zone.radius, t)) continue;
        if (sim.isAllyHero(owner, t)) sim.heal(t, S.mend, owner, zone.kind);
        else if (sim.isEnemy(owner, t) && sim.canBeHit(t)) sim.damage(t, S.burn, owner, zone.kind, sim.center(t));
      }
    } else if (zone.kind === 'scouringLight') {
      const S = T.scouringLight;
      for (const t of sim.units) {
        if (!sim.canBeHit(t) || !sim.isEnemy(owner, t) || !sim.inCircle(zone.pos, zone.radius, t)) continue;
        sim.damage(t, S.burn, owner, 'scouringLight', sim.center(t));
        // Kept up pulse by pulse, so stepping out of the circle ends the slow almost at once.
        sim.addEffect(t, 'slow', owner, 'scouringLight', S.interval + 0.15, S.enemySpeed);
      }
    } else if (zone.kind === 'aegis') {
      for (const t of sim.units) {
        if (!t.alive || t.removed || t.team !== zone.team || !sim.inCircle(zone.pos, zone.radius, t)) continue;
        sim.addEffect(t, 'immune', owner, 'aegis', AEGIS_LINGER);
      }
    }
  },

  onProjectileHit(sim, p, at, normal, hitUnit, hitBarrier) {
    const owner = sim.unit(p.owner);
    if (!owner) return;
    sim.events.push({ type: 'impact', kind: p.kind, pos: at, normal, hitUnit: hitUnit?.id ?? null, projectile: p.id });
    // A shot carries the strength it was thrown with, crown or no crown.
    if (p.kind !== 'noonstar') {
      if (hitUnit) sim.damage(hitUnit, p.power, owner, 'sunhammer', at);
      return;
    }
    const N = T.noonstar;
    if (hitUnit) sim.damage(hitUnit, p.power, owner, 'noonstar', at);
    const burst = N.burstDamage * (p.power / N.damage);
    // The burst starts a hair off the surface so walls do not shadow it.
    sim.radialDamage(
      owner,
      addScaled(at, normal, 0.08),
      N.burstRadius,
      (edge) => burst * (1 - (1 - N.burstEdgeShare) * edge),
      'noonstarBurst',
      hitUnit,
      undefined,
      hitBarrier,
    );
  },

  onStrikeLand() {},

  onDamageDealt(sim, u, amount, ability, target) {
    ultFromDamage(sim, u, amount, ability, target, T, OWN_ULT);
  },

  onHealDone(sim, u, amount, ability, target) {
    ultFromHealing(sim, u, amount, ability, target, T, OWN_ULT);
  },

  onInterrupt(_sim, u) {
    kitOf(u).steadfastUntil = 0;
  },

  onDeath(_sim, u) {
    dropCrown(u);
  },

  onRespawn(_sim, u) {
    const k = kitOf(u);
    k.steadfastUntil = 0;
    k.halo = 0;
    dropCrown(u);
  },
};
