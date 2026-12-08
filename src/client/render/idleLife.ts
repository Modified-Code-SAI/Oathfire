// A hero who is standing still is still alive.
//
// Every body plays the same borrowed `idle`, so a line-up stood and swayed as one, and no hero stood as their own.
// Laid over it, each a small turn of the bones the clip already moves:
//   - breath: the chest lifts and the shoulders rise with it, slowly at rest, quicker and deeper after a run, and
//     settling again over some seconds;
//   - bearing: each hero stands their own way at rest, the warrior's head down over a forward chest, the templar
//     upright and proud, the necromancer hunched, the cleric serene (`BEARING`);
//   - glances: a hero on show (the menus, the line-ups) looks about now and then, and at times at the onlooker.
// A hero in a match does not glance, so the head always shows where they aim.

import * as THREE from 'three';
import type { HeroId } from '../../sim/data';

/** How a hero stands at rest, in degrees: chest leaned forward, head bowed, head tilted to their right, shoulders up. */
export interface Bearing {
  chest: number;
  head: number;
  tilt: number;
  shrug: number;
}

export const BEARING: Readonly<Record<HeroId, Bearing>> = {
  // Heavy and ready: the chest over the feet, the head down under the horns.
  warrior: { chest: 6, head: 6, tilt: 0, shrug: 3 },
  // Upright, chest out, chin up.
  templar: { chest: -4, head: -5, tilt: 0, shrug: 0 },
  // At ease with her own fire: the head a little to one side.
  pyromancer: { chest: -1, head: 1, tilt: 4, shrug: -1 },
  // Bent over the staff, peering out from under the hood.
  necromancer: { chest: 7, head: 3, tilt: -2, shrug: 2 },
  // Low and watchful.
  rogue: { chest: 7, head: 4, tilt: -3, shrug: 1 },
  // Grounded and listening.
  druid: { chest: 3, head: 0, tilt: 4, shrug: 0 },
  // Serene, the head lifted.
  cleric: { chest: -2, head: -4, tilt: 0, shrug: -1 },
  // Broad and proud.
  shaman: { chest: -3, head: -1, tilt: 0, shrug: 2 },
};

const DEG = Math.PI / 180;

/** Breaths a minute at rest and just after a hard run, and how deep (degrees the chest lifts), as a share of the most. */
const BREATH = { rest: 14, hard: 38, lift: 1.1, hardLift: 2.6 };
/** Seconds of running at full pace to be wholly out of breath, and to get it back. */
const WIND = { lose: 3, regain: 9 };

/** Seconds between glances, how long one is held, and how far, in degrees. */
const GLANCE = { between: [2.5, 6], hold: [0.9, 2.4], yaw: [12, 34], down: 10, up: 4, toOnlooker: 0.45, quick: 9 };

/** The turns to lay over the clip this frame, in radians. */
export interface Turns {
  /** The chest leaned forward (the breath lifts it back). */
  chest: number;
  /** Shoulders up. */
  shrug: number;
  /** The head turned to its left, bowed, tilted to its right. */
  headYaw: number;
  headPitch: number;
  headTilt: number;
}

/** One body's breath, bearing and glances. */
export class IdleLife {
  /** How winded the body is, 0 to 1. */
  wind = 0;
  /** How much it is simply standing, 0 to 1, eased. */
  calm = 0;
  private breath: number;
  /** Glances: whether this body is on show, what it may look at, and where it looks now. */
  private shown = false;
  private onlooker: THREE.Vector3 | null = null;
  private glanceIn: number;
  private goal = { yaw: 0, pitch: 0 };
  private look = { yaw: 0, pitch: 0, yawSpeed: 0, pitchSpeed: 0 };
  private holding = false;
  readonly turns: Turns = { chest: 0, shrug: 0, headYaw: 0, headPitch: 0, headTilt: 0 };
  private readonly bearing: Bearing;

  constructor(hero: HeroId | undefined, private readonly random: () => number = Math.random) {
    this.bearing = hero ? BEARING[hero] : { chest: 0, head: 0, tilt: 0, shrug: 0 };
    this.breath = random();
    this.glanceIn = this.between();
  }

  private between(): number {
    return GLANCE.between[0]! + this.random() * (GLANCE.between[1]! - GLANCE.between[0]!);
  }

  /**
   * Lets the body look about, or not, and gives it something to look at now and then (the eye watching it), as
   * a point in the world.
   */
  show(on: boolean, onlooker: THREE.Vector3 | null = null): void {
    this.shown = on;
    this.onlooker = onlooker;
    if (!on) this.goal.yaw = this.goal.pitch = 0;
  }

  /**
   * Moves on by `dt` seconds for a body going `speed` metres a second, `calm` of it standing at rest (0 while it
   * runs, casts, emotes or is down). `toward` gives where the onlooker is from the head, as a turn to its left and
   * a bow, in radians, when asked.
   */
  step(dt: number, speed: number, calm: number, toward?: (at: THREE.Vector3) => { yaw: number; pitch: number }): Turns {
    // Out of breath from running, and getting it back.
    const effort = Math.min(1, speed / 5);
    if (effort > 0.4) this.wind = Math.min(1, this.wind + (dt * effort) / WIND.lose);
    else this.wind = Math.max(0, this.wind - dt / WIND.regain);
    this.calm += (calm - this.calm) * Math.min(1, dt * 4);
    const wind = this.wind;
    this.breath = (this.breath + (dt * (BREATH.rest + (BREATH.hard - BREATH.rest) * wind)) / 60) % 1;
    // In through a quicker rise, out through a slower fall.
    const s = Math.sin(this.breath * Math.PI * 2);
    const draw = 0.5 + 0.5 * Math.sign(s) * Math.pow(Math.abs(s), 0.8);
    const lift = (BREATH.lift + (BREATH.hardLift - BREATH.lift) * wind) * DEG * draw;

    const b = this.bearing, c = this.calm;
    const t = this.turns;
    t.chest = b.chest * DEG * c - lift;
    t.shrug = b.shrug * DEG * c + lift * 0.8;
    t.headPitch = b.head * DEG * c + lift * 0.3;
    t.headTilt = b.tilt * DEG * c;

    // Glances, only while on show and standing.
    this.glanceIn -= dt;
    if (this.glanceIn <= 0) {
      if (this.holding || !this.shown) {
        this.goal.yaw = this.goal.pitch = 0;
        this.holding = false;
        this.glanceIn = this.between();
      } else {
        const r = this.random;
        if (this.onlooker && toward && r() < GLANCE.toOnlooker) {
          const at = toward(this.onlooker);
          this.goal.yaw = Math.max(-40 * DEG, Math.min(40 * DEG, at.yaw));
          this.goal.pitch = Math.max(-GLANCE.up * 3 * DEG, Math.min(GLANCE.down * DEG, at.pitch));
        } else {
          const size = GLANCE.yaw[0]! + r() * (GLANCE.yaw[1]! - GLANCE.yaw[0]!);
          this.goal.yaw = (r() < 0.5 ? -1 : 1) * size * DEG;
          this.goal.pitch = (-GLANCE.up + r() * (GLANCE.up + GLANCE.down)) * DEG;
        }
        this.holding = true;
        this.glanceIn = GLANCE.hold[0]! + r() * (GLANCE.hold[1]! - GLANCE.hold[0]!);
      }
    }
    // A head turns quickly and settles without a wobble.
    const w = GLANCE.quick, l = this.look;
    for (let left = dt; left > 1e-6; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      l.yawSpeed += (w * w * (this.goal.yaw - l.yaw) - 2 * w * l.yawSpeed) * h;
      l.pitchSpeed += (w * w * (this.goal.pitch - l.pitch) - 2 * w * l.pitchSpeed) * h;
      l.yaw += l.yawSpeed * h;
      l.pitch += l.pitchSpeed * h;
    }
    t.headYaw = l.yaw * c;
    t.headPitch += l.pitch * c;
    return t;
  }
}
