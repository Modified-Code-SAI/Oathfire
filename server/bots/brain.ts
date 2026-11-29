// A bot: a player the server plays for an empty seat.
//
// A bot gets no special powers. Each tick it produces the same thing a person's
// keyboard and mouse would (move keys, where it is looking, which buttons are
// down) and the rules treat it exactly like anyone else. It only reacts to
// enemies it has a clear line of sight to, it takes a moment to notice them,
// and its aim wanders the way a hand does.

import { BODY, TICK_RATE } from '../../src/sim/data';
import { blendAngle } from '../../src/sim/net/interp';
import type { Sim } from '../../src/sim/sim';
import { BTN, type InputCmd, type Unit } from '../../src/sim/types';
import { type V3, v3 } from '../../src/sim/vec';
import type { NavGrid } from './nav';
import { type BotProfile, profileFor } from './profiles';

export interface BotWorld {
  sim: Sim;
  nav: NavGrid;
  /** A random number from 0 up to 1. */
  rng: () => number;
  /** 0 (slow and wild) to 1 (quick and steady). */
  skill: number;
}

const DT = 1 / TICK_RATE;
const SIGHT_RANGE = 70;
const MEMORY_TICKS = TICK_RATE * 4;

/** The state the rules keep for a hero, read loosely so any hero's layout works. */
interface LooseHero {
  heroId?: string;
  cooldown?: Record<string, number>;
  ult?: number;
  targeting?: boolean;
  charging?: boolean;
}

const angleGap = (from: number, to: number): number => blendAngle(from, to, 1) - from;

export class Bot {
  unit: Unit;
  private profile: BotProfile;
  private readonly phase: number;
  private yaw = 0;
  private pitch = 0;

  private target: Unit | null = null;
  private targetSeen = false;
  private seenAt = v3();
  private seenTick = -100000;
  private reactTick = 0;

  private path: number[] = [];
  private pathStep = 0;
  private goal = -1;
  private repathTick = 0;

  private strafe = 1;
  private strafeUntil = 0;
  private wobbleYaw = 0;
  private wobblePitch = 0;

  private altUntil = 0;
  private altGiveUp = 0;
  private altNext = 0;
  private fireHold = 0;
  private ultSteady = 0;
  private ultSince = 0;
  private jumpTick = -1;

  private checkTick = 0;
  private checkPos = v3();
  private stuck = 0;
  private wasAlive = false;

  constructor(
    private readonly world: BotWorld,
    unit: Unit,
  ) {
    this.unit = unit;
    this.profile = profileFor(unit.hero?.heroId ?? '');
    this.phase = Math.floor(world.rng() * 60);
    this.yaw = unit.yaw;
  }

  /** Points the bot at a different unit, for when its seat is given a new hero. */
  control(unit: Unit): void {
    this.unit = unit;
    this.profile = profileFor(unit.hero?.heroId ?? '');
    this.yaw = unit.yaw;
    this.pitch = 0;
    this.forget();
  }

  private forget(): void {
    this.target = null;
    this.targetSeen = false;
    this.path = [];
    this.goal = -1;
    this.altUntil = 0;
    this.ultSteady = 0;
    this.stuck = 0;
  }

  /** This tick's input. */
  think(): InputCmd {
    const { sim, rng, skill } = this.world;
    const u = this.unit;
    const tick = sim.tick;
    if (!u.alive) {
      if (this.wasAlive) this.forget();
      this.wasAlive = false;
      return { moveX: 0, moveZ: 0, yaw: this.yaw, pitch: this.pitch, buttons: 0 };
    }
    if (!this.wasAlive) {
      // Fresh from the spawn point: face the way the spawn faces.
      this.wasAlive = true;
      this.yaw = u.yaw;
      this.pitch = 0;
      this.checkTick = tick;
      this.checkPos = v3(u.pos.x, u.pos.y, u.pos.z);
    }

    if ((tick + this.phase) % 6 === 0) this.look(tick);
    const hero = (u.hero ?? {}) as LooseHero;
    const eye = v3(u.pos.x, u.pos.y + BODY.eyeHeight, u.pos.z);
    const target = this.target;
    const fighting = target !== null && this.targetSeen && target.alive;
    const reacted = fighting && tick >= this.reactTick;

    // ------------------------------------------------------------ where to go
    let wantX = 0, wantZ = 0;
    let dist = Infinity;
    if (target) dist = Math.hypot(target.pos.x - u.pos.x, target.pos.y - u.pos.y, target.pos.z - u.pos.z);

    if (fighting && target) {
      const toX = target.pos.x - u.pos.x, toZ = target.pos.z - u.pos.z;
      const flat = Math.hypot(toX, toZ) || 1;
      const nx = toX / flat, nz = toZ / flat;
      const keep = this.profile.keepAt;
      let along = 0;
      if (dist > keep + 4) along = 1;
      else if (dist < keep - 5) along = -0.8;
      if (tick >= this.strafeUntil) {
        this.strafe = rng() < 0.5 ? -1 : 1;
        this.strafeUntil = tick + Math.round((0.5 + rng() * 1.2) * TICK_RATE);
      }
      if (along > 0 && dist > keep + 12) {
        // A long way off: take the proper route rather than a straight line into a wall.
        const steer = this.follow(target.pos, tick);
        wantX = steer.x;
        wantZ = steer.z;
      } else {
        wantX = nx * along + -nz * this.strafe * 0.9;
        wantZ = nz * along + nx * this.strafe * 0.9;
      }
      if (rng() < 0.004) this.jumpTick = tick;
    } else if (target && tick - this.seenTick < MEMORY_TICKS) {
      // Lost sight: head for where the enemy was last seen.
      const steer = this.follow(this.seenAt, tick);
      wantX = steer.x;
      wantZ = steer.z;
      if (Math.hypot(this.seenAt.x - u.pos.x, this.seenAt.z - u.pos.z) < 1.5) this.target = null;
    } else {
      this.target = null;
      const steer = this.roam(tick);
      wantX = steer.x;
      wantZ = steer.z;
    }

    // ---------------------------------------------------------- where to look
    let aimYaw = this.yaw, aimPitch = 0;
    let aimError = Math.PI;
    if (fighting && target) {
      const lead = hero.targeting ? 0.6 : Number.isFinite(this.profile.shotSpeed) ? dist / this.profile.shotSpeed : 0;
      const height = hero.targeting ? 0 : target.height * 0.55;
      const ax = target.pos.x + target.vel.x * lead - eye.x;
      const ay = target.pos.y + height - eye.y;
      const az = target.pos.z + target.vel.z * lead - eye.z;
      aimYaw = Math.atan2(-ax, -az);
      aimPitch = Math.atan2(ay, Math.hypot(ax, az));
      aimError = Math.hypot(angleGap(this.yaw, aimYaw), aimPitch - this.pitch);
      // A hand never holds perfectly still: the aim point drifts around the target.
      const spread = 0.012 + (1 - skill) * 0.045;
      this.wobbleYaw += -this.wobbleYaw * 2.2 * DT + (rng() - 0.5) * spread * 0.9;
      this.wobblePitch += -this.wobblePitch * 2.2 * DT + (rng() - 0.5) * spread * 0.5;
    } else if (Math.hypot(wantX, wantZ) > 0.1) {
      aimYaw = Math.atan2(-wantX, -wantZ);
      this.wobbleYaw *= 0.9;
      this.wobblePitch *= 0.9;
    }
    const turnLimit = (4.5 + skill * 6) * DT;
    const follow = Math.min(1, (reacted || !fighting ? 9 + skill * 9 : 2) * DT);
    const dYaw = angleGap(this.yaw, aimYaw + this.wobbleYaw) * follow;
    const dPitch = (aimPitch + this.wobblePitch - this.pitch) * follow;
    this.yaw += Math.max(-turnLimit, Math.min(turnLimit, dYaw));
    this.pitch += Math.max(-turnLimit, Math.min(turnLimit, dPitch));
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch));

    // ------------------------------------------------------------- what to press
    let buttons = 0;
    const cool = hero.cooldown ?? {};
    const sure = Math.max(0.03, Math.atan2(0.9, Math.max(1, dist)));

    if (hero.targeting) {
      // The ultimate is waiting for a spot: steady the aim on the ground, then confirm.
      if (this.ultSince === 0) this.ultSince = tick;
      this.ultSteady = fighting && aimError < sure * 1.5 ? this.ultSteady + 1 : 0;
      const waited = tick - this.ultSince;
      if (this.fireHold > 0) this.fireHold--;
      else if (this.ultSteady > 8 || waited > TICK_RATE * 2.5) {
        buttons |= BTN.FIRE;
        this.fireHold = 6;
      }
    } else {
      this.ultSince = 0;
      this.ultSteady = 0;
      const holdingAlt = tick < this.altUntil || (this.altUntil > 0 && tick < this.altGiveUp && aimError > sure);
      if (holdingAlt && fighting) buttons |= BTN.ALT;
      else if (this.altUntil > 0) {
        this.altUntil = 0;
        this.altNext = tick + Math.round((1 + rng() * 3) * TICK_RATE);
      }

      if (reacted && target && !(buttons & BTN.ALT)) {
        if (this.fireHold > 0) this.fireHold--;
        else if (dist < this.profile.range && aimError < sure) buttons |= BTN.FIRE;

        const [altNear, altFar] = this.profile.altRange;
        if (cool.alt === 0 && tick >= this.altNext && dist > altNear && dist < altFar && !hero.charging) {
          buttons = (buttons & ~BTN.FIRE) | BTN.ALT;
          this.altUntil = tick + Math.max(1, Math.round(this.profile.altHold * TICK_RATE));
          this.altGiveUp = this.altUntil + TICK_RATE;
        }
        if (this.profile.qWithin > 0 && cool.q === 0 && dist < this.profile.qWithin) buttons |= BTN.Q;
        if (this.profile.fBeyond > 0 && cool.f === 0 && dist > this.profile.fBeyond && aimError < 0.25 && rng() < 0.03) {
          buttons |= BTN.F;
        }
        if ((hero.ult ?? 0) >= 100 && dist < this.profile.ultRange && rng() < 0.05) {
          buttons = (buttons & ~BTN.FIRE) | BTN.ULT;
          this.fireHold = 4; // Let go of the trigger so the confirming click counts as a new press.
        }
      }
    }

    // ------------------------------------------------------------- unsticking
    const wantsToMove = Math.hypot(wantX, wantZ) > 0.3;
    if (tick - this.checkTick >= TICK_RATE / 2) {
      const moved = Math.hypot(u.pos.x - this.checkPos.x, u.pos.z - this.checkPos.z);
      if (wantsToMove && moved < 0.35 && tick >= u.frozenUntil) {
        this.stuck++;
        this.jumpTick = tick;
        this.strafe = -this.strafe;
        this.repathTick = 0;
        if (this.stuck >= 3) {
          this.goal = -1;
          this.path = [];
          this.stuck = 0;
        }
      } else this.stuck = 0;
      this.checkTick = tick;
      this.checkPos = v3(u.pos.x, u.pos.y, u.pos.z);
    }
    if (this.jumpTick === tick) buttons |= BTN.JUMP;

    // Movement keys are relative to the view, so turn the wanted direction into them.
    const len = Math.hypot(wantX, wantZ);
    if (len > 1) {
      wantX /= len;
      wantZ /= len;
    }
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    return {
      moveX: wantX * cos - wantZ * sin,
      moveZ: -wantX * sin - wantZ * cos,
      yaw: this.yaw,
      pitch: this.pitch,
      buttons,
    };
  }

  /** Picks whom to fight: the nearest enemy in plain view, with some loyalty to the current one. */
  private look(tick: number): void {
    const { sim, skill, rng } = this.world;
    const u = this.unit;
    const eye = v3(u.pos.x, u.pos.y + BODY.eyeHeight, u.pos.z);
    let best: Unit | null = null;
    let bestScore = Infinity;
    for (const other of sim.units) {
      if (other === u || !other.alive || other.team === u.team || other.team < 0) continue;
      const d = Math.hypot(other.pos.x - u.pos.x, other.pos.y - u.pos.y, other.pos.z - u.pos.z);
      if (d > SIGHT_RANGE) continue;
      const chest = v3(other.pos.x, other.pos.y + other.height * 0.6, other.pos.z);
      if (!sim.collision.lineOfSight(eye, chest)) continue;
      const score = other === this.target ? d * 0.7 : d;
      if (score < bestScore) {
        bestScore = score;
        best = other;
      }
    }
    if (best) {
      if (best !== this.target || !this.targetSeen) {
        // Noticing someone takes a moment, longer for a clumsier bot.
        this.reactTick = tick + Math.round((0.14 + (1 - skill) * 0.35 + rng() * 0.12) * TICK_RATE);
      }
      this.target = best;
      this.targetSeen = true;
      this.seenAt = v3(best.pos.x, best.pos.y, best.pos.z);
      this.seenTick = tick;
    } else {
      this.targetSeen = false;
      if (this.target && !this.target.alive) this.target = null;
    }
  }

  /** A unit direction along the route to `to`. */
  private follow(to: V3, tick: number): { x: number; z: number } {
    const { nav } = this.world;
    const u = this.unit;
    const goal = nav.nearest(to);
    if (goal !== this.goal || tick >= this.repathTick || this.pathStep >= this.path.length) {
      this.goal = goal;
      this.repathTick = tick + TICK_RATE;
      this.path = nav.path(nav.nearest(u.pos), goal) ?? [];
      this.pathStep = this.path.length > 1 ? 1 : 0;
    }
    while (this.pathStep < this.path.length) {
      const n = nav.nodes[this.path[this.pathStep]!]!;
      const near = Math.hypot(n.x - u.pos.x, n.z - u.pos.z);
      if (near < 0.55 && Math.abs(n.y - u.pos.y) < 1.4) this.pathStep++;
      else {
        return { x: (n.x - u.pos.x) / (near || 1), z: (n.z - u.pos.z) / (near || 1) };
      }
    }
    // No route, or at the end of it: go straight there.
    const dx = to.x - u.pos.x, dz = to.z - u.pos.z;
    const d = Math.hypot(dx, dz);
    return d > 0.6 ? { x: dx / d, z: dz / d } : { x: 0, z: 0 };
  }

  /** With nobody in sight, wander: mostly towards the other team's end of the map. */
  private roam(tick: number): { x: number; z: number } {
    const { nav, rng, sim } = this.world;
    const u = this.unit;
    const here = nav.nearest(u.pos);
    const arrived = this.goal >= 0 && this.pathStep >= this.path.length;
    if (this.goal < 0 || arrived || this.path.length === 0) {
      let pick = -1;
      if (rng() < 0.7) {
        const enemy = sim.units.find((o) => o.hero && o.team !== u.team && o.team >= 0);
        const home = enemy?.hero?.spawn.pos;
        if (home) {
          const spot = v3(home.x + (rng() - 0.5) * 24, home.y, home.z + (rng() - 0.5) * 24);
          pick = nav.nearest(spot);
          if (pick >= 0 && !nav.nodes[pick]!.reached) pick = -1;
        }
      }
      if (pick < 0 && nav.reachable.length > 0) pick = nav.reachable[Math.floor(rng() * nav.reachable.length)]!;
      this.goal = pick;
      this.path = nav.path(here, pick) ?? [];
      this.pathStep = this.path.length > 1 ? 1 : 0;
      this.repathTick = tick + TICK_RATE * 30;
      if (this.path.length === 0) this.goal = -1;
    }
    while (this.pathStep < this.path.length) {
      const n = nav.nodes[this.path[this.pathStep]!]!;
      const near = Math.hypot(n.x - u.pos.x, n.z - u.pos.z);
      if (near < 0.55 && Math.abs(n.y - u.pos.y) < 1.4) this.pathStep++;
      else return { x: (n.x - u.pos.x) / (near || 1), z: (n.z - u.pos.z) / (near || 1) };
    }
    return { x: 0, z: 0 };
  }
}
