// A bot: a player the server plays for an empty seat.
//
// A bot gets no special powers. Each tick it produces the same thing a person's
// keyboard and mouse would (move keys, where it is looking, which buttons are
// down) and the rules treat it exactly like anyone else. It only reacts to
// enemies it has a clear line of sight to, it takes a moment to notice them,
// and its aim wanders the way a hand does.

import { BODY, type Build, TICK_RATE } from '../../src/sim/data';
import { blendAngle } from '../../src/sim/net/interp';
import type { Sim } from '../../src/sim/sim';
import { BTN, type InputCmd, type Unit } from '../../src/sim/types';
import { type V3, v3 } from '../../src/sim/vec';
import type { NavGrid } from './nav';
import type { BotGoal, BotObjective } from './objective';
import { type AbilityUse, type BotProfile, type BotSlot, profileFor } from './profiles';

export interface BotWorld {
  sim: Sim;
  nav: NavGrid;
  /** A random number from 0 up to 1. */
  rng: () => number;
  /** 0 (slow and wild) to 1 (quick and steady). */
  skill: number;
  /** What is being fought over, in a match that has an objective. Without one, bots simply hunt each other. */
  objective?: BotObjective;
}

const DT = 1 / TICK_RATE;
const SIGHT_RANGE = 70;
const MEMORY_TICKS = TICK_RATE * 4;
/** How far away a bot notices that a teammate is hurt. */
const ALLY_RANGE = 45;
/** How long after the last blow a bot still counts itself as in a fight. */
const FIGHT_MEMORY_TICKS = TICK_RATE * 5;
/** How long ago counts as "just been hit". */
const UNDER_FIRE_TICKS = Math.round(TICK_RATE * 0.6);
/** How close the aim must be to a spot on the ground or a teammate before pressing, in radians. */
const POINT_AIM = 0.1;
/** Further than this from where it ought to be, a bot keeps walking there even with an enemy in sight. */
const GOAL_FAR = 10;
/** ...unless the enemy is this close, when it turns and fights. */
const GOAL_FIGHT_NEAR = 8;
/** How far ahead a bot looks for ground to stand on, where a fall is the end of a hero. */
const LEDGE_LOOK = 1.4;
/** The furthest down a bot will step off an edge while it fights. */
const LEDGE_DROP = 3.6;
/** The furthest down a bot will step off an edge it was carried up onto, where the walk never goes. */
const STRANDED_DROP = 30;
/**
 * How fast, as a share of a run, a bot goes while up where the walk never goes. A hero who runs off the
 * eave of a roof flies on a long way before landing, over the walk below and on into the river.
 */
const CAREFUL = 0.35;
/**
 * At a cart that someone out of sight is holding up, most likely from behind it, a bot goes round it to find
 * them: this long at each place, then this far round to the next.
 */
const CIRCLE_TICKS = Math.round(TICK_RATE * 1.5);
const CIRCLE_STEP = 2.2;
const SLOTS: readonly BotSlot[] = ['ult', 'alt', 'q', 'f'];
const BUTTON: Record<BotSlot, number> = { alt: BTN.ALT, q: BTN.Q, f: BTN.F, ult: BTN.ULT };

/** The state the rules keep for a hero, read loosely so any hero's layout works. */
interface LooseHero {
  heroId?: string;
  cooldown?: Record<string, number>;
  ult?: number;
  ultLocked?: boolean;
  targeting?: boolean;
  stance?: string;
  build?: Build;
}

/** An ability the bot has decided to use and is in the middle of using. */
interface Task {
  slot: BotSlot;
  use: AbilityUse;
  /** The teammate it is for, if any. */
  ally: Unit | null;
  /** True once the button has gone down. */
  pressed: boolean;
  /** Ticks left to keep the button down. */
  holdLeft: number;
  /** Give up lining it up after this tick. */
  deadline: number;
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

  private stance = '';
  private ally: Unit | null = null;
  private task: Task | null = null;
  private readonly nextTry: Record<BotSlot, number> = { alt: 0, q: 0, f: 0, ult: 0 };
  private fireHold = 0;
  /** The tick of the bot's last click of a main attack that goes off once a click. */
  private lastClick = -1e9;
  private ultSteady = 0;
  private ultSince = 0;
  private jumpTick = -1;

  private checkTick = 0;
  private checkPos = v3();
  private stuck = 0;
  /** Up on a roof or the like, or falling from one: going at a careful walk. */
  private careful = false;
  private wasAlive = false;

  /** A spot to pass through on the way to the objective this life: a way round. Null for the main road. */
  private via: V3 | null = null;
  /** Where in the ring, or beside the cart, this bot likes to stand: an angle, and a share of the way out from the middle. */
  private spotAngle = 0;
  private spotShare = 0.5;
  /** When to move on round the cart to look for whoever is holding it up out of sight. 0 while nobody is. */
  private circleTick = 0;

  constructor(
    private readonly world: BotWorld,
    unit: Unit,
  ) {
    this.unit = unit;
    this.profile = profileFor(unit.hero?.heroId ?? '', '', unit.hero?.build);
    this.phase = Math.floor(world.rng() * 60);
    this.yaw = unit.yaw;
  }

  /** Points the bot at a different unit, for when its seat is given a new hero. */
  control(unit: Unit): void {
    this.unit = unit;
    this.profile = profileFor(unit.hero?.heroId ?? '', '', unit.hero?.build);
    this.stance = '';
    this.yaw = unit.yaw;
    this.pitch = 0;
    this.forget();
  }

  private forget(): void {
    this.target = null;
    this.targetSeen = false;
    this.ally = null;
    this.task = null;
    this.path = [];
    this.goal = -1;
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
      this.setOut();
    }

    const goal = this.world.objective?.goal(u) ?? null;
    if (!goal?.contested) this.circleTick = 0;
    if ((tick + this.phase) % 6 === 0) this.look(tick);
    const stranded = this.world.nav.stranded(u.pos);
    this.careful = u.grounded ? stranded : this.careful || stranded;
    const hero = (u.hero ?? {}) as LooseHero;
    // A hero that has changed shape fights differently.
    const stance = hero.stance ?? '';
    if (stance !== this.stance) {
      this.stance = stance;
      this.profile = profileFor(hero.heroId ?? '', stance, hero.build);
      this.task = null;
    }
    const profile = this.profile;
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
      const keep = profile.keepAt;
      let along = 0;
      let sideways = 0.9;
      if (profile.melee) {
        // A swing has to connect: stay on top of the target and circle only a little.
        along = dist > keep ? 1 : 0;
        sideways = dist > keep + 2 ? 0.15 : 0.5;
      } else if (dist > keep + 4) along = 1;
      else if (dist < keep - 5) along = -0.8;
      if (tick >= this.strafeUntil) {
        this.strafe = rng() < 0.5 ? -1 : 1;
        this.strafeUntil = tick + Math.round((0.5 + rng() * 1.2) * TICK_RATE);
      }
      if (along > 0 && dist > keep + 12 && !goal) {
        // A long way off: take the proper route rather than a straight line into a wall.
        const steer = this.follow(target.pos, tick);
        wantX = steer.x;
        wantZ = steer.z;
      } else {
        wantX = nx * along + -nz * this.strafe * sideways;
        wantZ = nz * along + nx * this.strafe * sideways;
      }
      if (goal) {
        // The fight is over a place, so it is fought from that place.
        const away = Math.hypot(goal.pos.x - u.pos.x, goal.pos.z - u.pos.z);
        const targetOut = Math.hypot(target.pos.x - goal.pos.x, target.pos.z - goal.pos.z) - goal.radius;
        if (away > goal.radius + GOAL_FAR) {
          // A long way off: keep walking there, shooting on the way, unless the enemy is in the bot's face.
          if (dist > GOAL_FIGHT_NEAR) {
            const steer = this.toGoal(goal, tick);
            wantX = steer.x;
            wantZ = steer.z;
          }
        } else if (away > goal.radius * 0.8) {
          // At its edge or just outside: drift back in. Someone who fights hand to hand may stay on an enemy who is in it too.
          if (!(profile.melee && targetOut < 2 && dist < keep + 6)) {
            const steer = this.toGoal(goal, tick);
            wantX = wantX * 0.45 + steer.x;
            wantZ = wantZ * 0.45 + steer.z;
          }
        } else if (profile.melee && targetOut > 4) {
          // Inside, with the enemy well outside: hold the ground rather than be drawn off it.
          wantX = -nz * this.strafe * 0.5;
          wantZ = nx * this.strafe * 0.5;
        }
      }
      if (sim.map.deadlyFall && !this.groundAhead(wantX, wantZ)) {
        // That way lies a drop into the river. Try the other way next.
        this.strafe = -this.strafe;
        this.strafeUntil = tick + Math.round(0.6 * TICK_RATE);
        wantX = wantZ = 0;
      }
      if (rng() < 0.004 && !this.careful) this.jumpTick = tick;
    } else if (goal) {
      // Nobody in plain sight: be where the match is decided, not off after someone who slipped away.
      if (target && tick - this.seenTick >= MEMORY_TICKS) this.target = null;
      if (goal.contested) {
        // But somebody is there, out of sight on the cart's far side: go round it to find them.
        if (this.circleTick === 0) this.circleTick = tick + CIRCLE_TICKS;
        else if (tick >= this.circleTick) {
          this.spotAngle += CIRCLE_STEP;
          this.circleTick = tick + CIRCLE_TICKS;
        }
      }
      const steer = this.toGoal(goal, tick);
      wantX = steer.x;
      wantZ = steer.z;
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

    // ------------------------------------------------------- which ability
    const cool = hero.cooldown ?? {};
    let task = this.task;
    if (task && (tick > task.deadline || (task.ally && !task.ally.alive))) {
      this.rest(task, tick, 0.5);
      task = this.task = null;
    }
    if (!task && !hero.targeting) {
      for (const slot of SLOTS) {
        if (tick < this.nextTry[slot]) continue;
        const ready = slot === 'ult' ? (hero.ult ?? 0) >= 100 && !hero.ultLocked : cool[slot] === 0;
        if (!ready) continue;
        const use = profile.uses[slot]?.find((w) => this.isTimeFor(w, reacted, dist, tick));
        if (!use) continue;
        if (use.chance !== undefined && rng() >= use.chance) continue;
        task = this.task = {
          slot,
          use,
          ally: use.when === 'allyHurt' || use.aim === 'ally' || use.aim === 'allyFeet' ? this.ally : null,
          pressed: false,
          holdLeft: Math.max(1, Math.round((use.hold ?? 0) * TICK_RATE)),
          deadline: tick + Math.round(1.5 * TICK_RATE),
        };
        break;
      }
    }

    // ---------------------------------------------------------- where to look
    let aimYaw = this.yaw, aimPitch = 0;
    let aimError = Math.PI;
    let quick = reacted;
    // What the hands are busy pointing at: the task's spot, or else the enemy.
    let point: V3 | null = null;
    let pointIsEnemy = false;
    const aim = task?.use.aim ?? 'none';
    if (task && aim === 'ownFeet') {
      // A step ahead on the ground, the way the bot is already facing.
      point = v3(u.pos.x - Math.sin(this.yaw) * 1.5, u.pos.y, u.pos.z - Math.cos(this.yaw) * 1.5);
    } else if (task && task.ally && aim === 'ally') {
      point = v3(task.ally.pos.x, task.ally.pos.y + task.ally.height * 0.55, task.ally.pos.z);
    } else if (task && task.ally && aim === 'allyFeet') {
      point = v3(task.ally.pos.x, task.ally.pos.y, task.ally.pos.z);
    } else if (fighting && target) {
      const feet = hero.targeting || aim === 'enemyFeet' || (aim === 'none' && profile.groundShot === true);
      const flight = Number.isFinite(profile.shotSpeed) ? dist / profile.shotSpeed : 0;
      const lead = feet ? 0.6 : flight;
      // A lobbed shot drops on the way: aim that much higher.
      const drop = feet || !profile.shotGravity
        ? 0
        : 0.5 * profile.shotGravity * flight * flight - Math.tan(((profile.shotLoftDegrees ?? 0) * Math.PI) / 180) * dist;
      point = v3(
        target.pos.x + target.vel.x * lead,
        target.pos.y + (feet ? 0 : target.height * 0.55) + Math.max(0, drop),
        target.pos.z + target.vel.z * lead,
      );
      pointIsEnemy = true;
    }
    if (point) {
      const ax = point.x - eye.x, ay = point.y - eye.y, az = point.z - eye.z;
      aimYaw = Math.atan2(-ax, -az);
      aimPitch = Math.atan2(ay, Math.hypot(ax, az));
      aimError = Math.hypot(angleGap(this.yaw, aimYaw), aimPitch - this.pitch);
      if (!pointIsEnemy) quick = true;
      // A hand never holds perfectly still: the aim point drifts around the target.
      const spread = 0.012 + (1 - skill) * 0.045;
      this.wobbleYaw += -this.wobbleYaw * 2.2 * DT + (rng() - 0.5) * spread * 0.9;
      this.wobblePitch += -this.wobblePitch * 2.2 * DT + (rng() - 0.5) * spread * 0.5;
    } else if (Math.hypot(wantX, wantZ) > 0.1) {
      aimYaw = Math.atan2(-wantX, -wantZ);
      this.wobbleYaw *= 0.9;
      this.wobblePitch *= 0.9;
    } else if (goal) {
      // Standing where it should be with nobody about: watch the way the other team comes from.
      const from = this.enemyHome();
      if (from) aimYaw = Math.atan2(-(from.x - u.pos.x), -(from.z - u.pos.z));
      this.wobbleYaw *= 0.9;
      this.wobblePitch *= 0.9;
    }
    const turnLimit = (4.5 + skill * 6) * DT;
    const follow = Math.min(1, (quick || !fighting ? 9 + skill * 9 : 2) * DT);
    const dYaw = angleGap(this.yaw, aimYaw + this.wobbleYaw) * follow;
    const dPitch = (aimPitch + this.wobblePitch - this.pitch) * follow;
    this.yaw += Math.max(-turnLimit, Math.min(turnLimit, dYaw));
    this.pitch += Math.max(-turnLimit, Math.min(turnLimit, dPitch));
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch));

    // ------------------------------------------------------------- what to press
    let buttons = 0;
    const sure = profile.melee ? 0.5 : Math.max(0.03, Math.atan2(0.9, Math.max(1, dist)));
    const onEnemy = pointIsEnemy && aimError < sure;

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
      let busy = false;
      if (task) {
        const use = task.use;
        // Abilities aimed at an enemy wait for the bot to have noticed them; the rest only need the aim.
        const lined =
          aim === 'none' ||
          (aim === 'enemy' || aim === 'enemyFeet' ? reacted && (use.hold !== undefined || aimError < Math.max(sure, 0.2)) : aimError < POINT_AIM);
        if (!task.pressed && lined) task.pressed = true;
        if (task.pressed) {
          busy = true;
          task.holdLeft--;
          // A charged shot goes off on release, so keep it in until the aim is true (but not for ever).
          const steadying = use.releaseOnTarget === true && fighting && !onEnemy && task.holdLeft > -TICK_RATE;
          if (task.holdLeft >= 0 || steadying) buttons |= BUTTON[task.slot];
          else {
            this.rest(task, tick);
            this.task = null;
          }
          // Let go of the trigger, so that a click the ability then asks for counts as a new press.
          if (task.slot === 'ult') this.fireHold = 4;
        } else if (!pointIsEnemy) busy = true; // Looking somewhere else to line it up.
      }

      if (!busy && reacted) {
        if (this.fireHold > 0) this.fireHold--;
        else if (dist < profile.range && onEnemy) {
          // A main attack that goes off once a click is clicked at a steady pace, not held down.
          if (!profile.clickEvery) buttons |= BTN.FIRE;
          else if (tick - this.lastClick >= Math.round(profile.clickEvery * TICK_RATE)) {
            buttons |= BTN.FIRE;
            this.lastClick = tick;
          }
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
    if (this.careful) {
      wantX *= CAREFUL;
      wantZ *= CAREFUL;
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

  /** True if now is the moment an ability is for. */
  private isTimeFor(use: AbilityUse, reacted: boolean, dist: number, tick: number): boolean {
    const u = this.unit;
    const near = use.near ?? 0, far = use.far ?? Infinity;
    const hitLately = tick - u.lastDamagedTick;
    switch (use.when) {
      case 'enemy':
        return reacted && dist >= near && dist <= far;
      case 'underFire':
        return reacted && dist >= near && dist <= far && hitLately < UNDER_FIRE_TICKS;
      case 'hurt':
        return (
          u.hp < u.maxHp * (use.below ?? 0.5) &&
          (hitLately < FIGHT_MEMORY_TICKS || tick - this.seenTick < FIGHT_MEMORY_TICKS)
        );
      case 'allyHurt': {
        const ally = this.ally;
        if (!ally || !ally.alive || ally.hp >= ally.maxHp * (use.below ?? 0.5)) return false;
        const d = Math.hypot(ally.pos.x - u.pos.x, ally.pos.y - u.pos.y, ally.pos.z - u.pos.z);
        return d >= near && d <= far;
      }
    }
  }

  /** Puts a button aside for a while after using it (or after failing to line it up). */
  private rest(task: Task, tick: number, seconds?: number): void {
    const [low, high] = task.use.rest ?? [0.5, 1.5];
    const wait = seconds ?? low + this.world.rng() * (high - low);
    this.nextTry[task.slot] = tick + Math.round(wait * TICK_RATE);
  }

  /** Picks whom to fight: the nearest enemy in plain view, with some loyalty to the current one. */
  private look(tick: number): void {
    const { sim, skill, rng } = this.world;
    const u = this.unit;
    const eye = v3(u.pos.x, u.pos.y + BODY.eyeHeight, u.pos.z);
    let best: Unit | null = null;
    let bestScore = Infinity;
    let hurt: Unit | null = null;
    let hurtShare = 1;
    for (const other of sim.units) {
      if (other === u || !other.alive || other.removed) continue;
      const d = Math.hypot(other.pos.x - u.pos.x, other.pos.y - u.pos.y, other.pos.z - u.pos.z);
      if (d > SIGHT_RANGE) continue;
      const chest = v3(other.pos.x, other.pos.y + other.height * 0.6, other.pos.z);
      if (other.team === u.team) {
        // A teammate: remember the one worst hurt, for heroes who can help.
        const share = other.hp / other.maxHp;
        if (other.hero && d <= ALLY_RANGE && share < hurtShare && sim.collision.lineOfSight(eye, chest)) {
          hurt = other;
          hurtShare = share;
        }
        continue;
      }
      // Nobody can fight what they cannot see: the hidden and the untouchable are passed over.
      if (!sim.canBeTargeted(other)) continue;
      if (!sim.collision.lineOfSight(eye, chest)) continue;
      // Heroes first: a skeleton or a totem is only worth it when nobody else is about.
      let score = other.hero || other.dummy ? d : d * 1.6 + 6;
      if (other === this.target) score *= 0.7;
      if (score < bestScore) {
        bestScore = score;
        best = other;
      }
    }
    this.ally = hurt;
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

  /** Setting out from the starting place: choose the main road or a way round, and a place of its own to stand. */
  private setOut(): void {
    const objective = this.world.objective;
    this.via = null;
    if (!objective) return;
    const { rng } = this.world;
    this.spotAngle = rng() * Math.PI * 2;
    this.spotShare = 0.3 + rng() * 0.5;
    const ways = objective.flanks[this.unit.team] ?? [];
    if (ways.length > 0 && rng() < objective.flankChance(this.unit)) this.via = ways[Math.floor(rng() * ways.length)]!;
  }

  /** A unit direction toward this bot's own place at the objective, by its way round if it chose one. Nothing once it is there. */
  private toGoal(goal: BotGoal, tick: number): { x: number; z: number } {
    const { nav } = this.world;
    const u = this.unit;
    if (this.via) {
      const reached = Math.hypot(this.via.x - u.pos.x, this.via.z - u.pos.z) < 3 && Math.abs(this.via.y - u.pos.y) < 2;
      // A way round is for getting there. Once near, or once past it, the bot goes straight in.
      if (reached || Math.hypot(goal.pos.x - u.pos.x, goal.pos.z - u.pos.z) < goal.radius + 7) this.via = null;
      else return this.follow(this.via, tick);
    }
    // Each bot has its own place, so a team spreads over a ring instead of standing in a heap. Beside the
    // cart that ring starts outside the cart, or a bot would spend the push walking into its side.
    const inner = goal.clear ?? 0;
    const out = inner + (goal.radius - inner) * this.spotShare;
    let spot = v3(goal.pos.x + Math.sin(this.spotAngle) * out, goal.pos.y, goal.pos.z + Math.cos(this.spotAngle) * out);
    const id = nav.nearest(spot);
    const node = id >= 0 ? nav.nodes[id]! : null;
    // Somewhere that can be stood on, or else the middle.
    if (node && node.reached && Math.hypot(node.x - goal.pos.x, node.z - goal.pos.z) <= goal.radius) spot = v3(node.x, node.y, node.z);
    else spot = goal.pos;
    if (Math.hypot(spot.x - u.pos.x, spot.z - u.pos.z) < 0.8 && Math.abs(spot.y - u.pos.y) < 1.6) return { x: 0, z: 0 };
    return this.follow(spot, tick);
  }

  /**
   * True if there is ground to stand on a step that way: level, or a drop a hero walks away from. Up on a
   * roof, where every way down is a long drop, more will do: on along the roof, which is too steep for the
   * walk to know, and off its edge onto anything the walk reaches from, however far down.
   */
  private groundAhead(dx: number, dz: number): boolean {
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return true;
    const u = this.unit;
    const { nav, sim } = this.world;
    const x = u.pos.x + (dx / len) * LEDGE_LOOK, z = u.pos.z + (dz / len) * LEDGE_LOOK;
    if (!nav.stranded(u.pos)) return nav.standable(x, u.pos.y, z, LEDGE_DROP);
    const from = u.pos.y + 0.5;
    const hit = sim.collision.raycast(v3(x, from, z), v3(0, -1, 0), STRANDED_DROP);
    if (!hit) return false;
    const floor = from - hit.distance;
    if (floor < sim.map.killY + 1) return false;
    return u.pos.y - floor <= LEDGE_DROP || nav.reachedNear(x, floor, z);
  }

  /** Where the other team starts from. */
  private enemyHome(): V3 | null {
    const u = this.unit;
    const enemy = this.world.sim.units.find((o) => o.hero && o.team !== u.team && o.team >= 0);
    return enemy?.hero?.spawn.pos ?? null;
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
