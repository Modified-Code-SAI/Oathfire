// The player's own view from over their hero's shoulder, for those who would rather see their hero than look out
// of its eyes. The mouse wheel moves the eye out behind the hero and back in (VIEWS); out, it rides over the right
// shoulder, turns exactly as the first-person view does, and is kept out of walls, slopes, roofs and the ground.
//
// The rules still loose every shot from the hero's own eyes, which are no longer where the picture is drawn from.
// So that a shot goes where the crosshair points all the same, the hero is turned to look at whatever the crosshair
// rests on (`crossAim`), and the keys held are turned back by as much (`turnedMove`), so that forward stays the way
// the picture looks. All of it is worked out here in the player's own game: the server is sent an ordinary input.

import { BODY, type Role } from '../../sim/data';
import type { InputCmd, Unit } from '../../sim/types';
import { type V3, aimDir, rayCapsule } from '../../sim/vec';
import { turnGap } from '../num';
import type { WorldView } from '../world';

/** The views the wheel steps through, nearest first: the hero's own eyes, then over the shoulder from farther and farther back. */
export const VIEWS = ['eye', 'near', 'mid', 'far'] as const;
export type View = (typeof VIEWS)[number];
/** Each view as the Settings page names it. */
export const VIEW_NAMES: Readonly<Record<View, string>> = {
  eye: 'First person',
  near: 'Over the shoulder, close',
  mid: 'Over the shoulder',
  far: 'Over the shoulder, far',
};
/** True for the name of a view. */
export const isView = (name: unknown): name is View => VIEWS.includes(name as View);
/** The view one step of the wheel out (1) or in (-1) from `view`, which stops at either end. */
export const viewStep = (view: View, by: number): View => VIEWS[Math.max(0, Math.min(VIEWS.length - 1, VIEWS.indexOf(view) + Math.sign(by)))]!;

export const SHOULDER_VIEW = {
  /** How far behind the hero the eye rides in each view, in metres. */
  back: { eye: 0, near: 2.5, mid: 3.3, far: 4.3 } as Readonly<Record<View, number>>,
  /** How far to the hero's right of their head the eye rides, and how far above their eyes, in metres. */
  side: 0.75,
  up: 0.32,
  /** The room kept from a wall at the eye's side. Where there is less, the eye moves in over the hero. */
  clear: 0.34,
  /** For each metre the eye has had to move in over the hero, it rises this much, to see past their head. */
  rise: 0.85,
  /** How far short of a wall, a slope or the ground behind it the eye stops, in metres. */
  gap: 0.24,
  /**
   * Brought in by what is behind, the eye keeps more of its place at the hero's side than of its place behind them:
   * the share of the way out it has, raised to this power. The hero is larger in the picture the nearer the eye is,
   * and would otherwise come to stand, weapon and all, on the crosshair. Only as far as there is room at that side.
   */
  keep: 0.25,
  /**
   * A post, a pole or a slim trunk between the hero and the eye is looked past, as anything else in the foreground
   * is: the eye does not jump in front of it and back each time one goes by. Looked past is whatever is less than
   * this deep along the line of sight and has this much room at both its sides, in metres, unless it stands where
   * the eye itself would be.
   */
  thin: 0.75,
  /** Half the width and half the height of what the eye needs clear about it, so that no wall cuts into the picture's edge. */
  pane: [0.27, 0.15] as const,
  /** How quickly the eye moves from one view to the next (per second). */
  zoom: 8,
  /** Held in by a wall, the eye waits this long after it is free, then comes back out this quickly (per second). */
  hold: 0.14,
  ease: 4.5,
  /** Brief corner hold after a lateral wall pinch before easing back out, eliminating doorway micro-stutter. */
  sideHold: 0.08,
  /** Smooth lateral clearance recovery rate (per second). */
  sideEase: 6,
  /** Smooth vertical roof-clearance recovery rate (per second). */
  liftEase: 7,
  /** Critically damped spring angular frequency (rad/s) for dynamic back/FOV framing pulls. */
  impulseRate: 12,
  /** Critically damped spring angular frequency (rad/s) for dynamic lateral/vertical framing shifts. */
  impulseSideRate: 10,
  /** The hero's body fades from whole to nothing as the eye comes from the first of these distances to the second, metres from their head. */
  fade: [1.2, 0.65] as const,
  /** The eye this near the hero's own eyes, and on its way to them, has the first-person hands back. */
  hands: 0.3,
  /** In a bear's great shape the eye rides this much farther out every way. */
  bear: 1.38,
  /** While the hero lies fallen the picture tips down this far, in radians, to where they lie. */
  fallen: 0.24,
  /**
   * The crosshair is taken to rest at least this far ahead of the hero, and on nothing farther than this. A wall at
   * the hero's nose would otherwise spin them toward it as they walk along it.
   */
  nearest: 2.6,
  farthest: 70,
  /** The most the hero is turned from where the picture looks, each way, in radians. */
  mostTurn: 0.34,
  /**
   * On an enemy the crosshair may rest nearer, and the hero turn farther: a foe at arm's length is faced and struck
   * where the crosshair lies on them.
   */
  nearestBody: 1.5,
  mostTurnBody: 0.5,
} as const;

/** Action-driven dynamic framing offsets applied smoothly in over-the-shoulder views (ignored in first-person). */
export interface ShoulderImpulse {
  /** Extra distance behind the hero in metres (+ pulls back on dash/ult, - tightens while aiming). */
  back: number;
  /** Extra lateral shift to the hero's right in metres (+ shifts right, - shifts toward center). */
  side: number;
  /** Extra vertical shift in metres (+ raises, - drops into a heroic low-angle frame). */
  up: number;
  /** Extra field-of-view kick in degrees for dashes, leaps, and ultimates. */
  fov: number;
}

/** Role-specific baseline framing clearance so bulky Bulwarks stay unobstructed and agile Prowlers feel tight. */
export const ROLE_FRAME: Readonly<Record<Role, { back: number; side: number; up: number }>> = {
  bulwark: { back: 0.35, side: 0.14, up: 0.08 },
  striker: { back: 0, side: 0, up: 0 },
  prowler: { back: -0.22, side: -0.06, up: -0.04 },
  mender: { back: 0, side: 0, up: 0 },
};

/** What the eye asks of the map: the first solid thing along a ray. */
export interface Solid {
  raycast(origin: V3, dir: V3, maxDistance: number): { distance: number } | null;
}

const smooth = (t: number): number => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};

const UP: V3 = { x: 0, y: 1, z: 0 };
const ray: V3 = { x: 0, y: 0, z: 0 };
const probe: V3 = { x: 0, y: 0, z: 0 };
const past: V3 = { x: 0, y: 0, z: 0 };
const spine: V3 = { x: 0, y: 0, z: 0 };

/**
 * How far along a line from `from` the eye's way is stopped, within `far`, or Infinity where it is clear. A post or
 * a pole on the way is looked past (SHOULDER_VIEW.thin): something with clear air close behind it and at both its
 * sides. `ends` says the eye itself would stand at the line's far end, where nothing is looked past. `dir` is unit
 * length, and is kept.
 */
const stopped = (solid: Solid, from: V3, dir: V3, far: number, ends: boolean): number => {
  const hit = solid.raycast(from, dir, far);
  if (!hit) return Infinity;
  const at = hit.distance, thin = SHOULDER_VIEW.thin;
  // Where the eye would stand, or all but, it is in the way whatever it is.
  if (ends && at + thin >= far) return at;
  // Deep: a line taken up again a little way behind where it was struck is still inside it, or meets something more.
  past.x = from.x + dir.x * (at + thin);
  past.y = from.y + dir.y * (at + thin);
  past.z = from.z + dir.z * (at + thin);
  if (solid.raycast(past, dir, Math.max(0.05, far - at - thin))) return at;
  // Wide: a line to either side of where it was struck, level and across the first, is stopped too.
  const flat = Math.hypot(dir.x, dir.z);
  const ax = flat > 1e-4 ? -dir.z / flat : 1, az = flat > 1e-4 ? dir.x / flat : 0;
  for (const way of [-thin, thin]) {
    const wx = dir.x * at + ax * way, wy = dir.y * at, wz = dir.z * at + az * way;
    const length = Math.sqrt(wx * wx + wy * wy + wz * wz);
    probe.x = wx / length;
    probe.y = wy / length;
    probe.z = wz / length;
    if (solid.raycast(from, probe, length + 0.25)) return at;
  }
  return Infinity;
};

/** Where the eye stands behind a hero, moved on a frame at a time. */
export class ShoulderView {
  /** The view the player has chosen. */
  view: View = 'eye';
  /** Where the eye stands. In the first-person view, the hero's own eyes. */
  readonly eye: V3 = { x: 0, y: 0, z: 0 };
  /** How far the eye stands from the hero's own eyes, in metres. */
  apart = 0;
  /** Current damped dynamic FOV kick in degrees (0 in first-person). */
  fov = 0;
  /** How far behind the hero the eye would ride now with nothing in its way, eased from view to view, in metres. */
  private back = 0;
  /** Effective back distance including damped dynamic framing pull, read by `at()`. */
  private far = 0;
  /** How far to the hero's right the eye rides, and how far above, as the walls about allow; and the size it was last asked for. */
  private side = 0;
  private lift = 0;
  private size = 1;
  /** True on the first update after `settle()`, snapping clearances and impulses immediately. */
  private fresh = false;
  /** The share of its way out that what is behind the hero allows the eye, eased back out once it is free; and how long it has been free. */
  private held = 1;
  private freeFor = 0;
  /** Corner-hold state for lateral shoulder clearance (`side`) and wall-compression keep-out (`aside`). */
  private sidePinched = false;
  private sideFreeFor = 0;
  private asidePinched = false;
  private asideFreeFor = 0;
  /** How much farther to the hero's right the eye stands than its share of the way out would have it, in metres (SHOULDER_VIEW.keep). */
  private aside = 0;
  /** Critically damped dynamic framing offsets and velocities (zero per-frame allocations). */
  private impBack = 0;
  private impBackV = 0;
  private impSide = 0;
  private impSideV = 0;
  private impUp = 0;
  private impUpV = 0;
  private impFov = 0;
  private impFovV = 0;

  /** True while the eye is out of the hero's head at all: the picture is then not drawn from where shots are loosed. */
  get out(): boolean {
    return this.apart > 0.02;
  }

  /** How much of the hero's own body is drawn, 0 to 1: none of it while the eye is in or nearly in their head. */
  get bodyShown(): number {
    const [whole, none] = SHOULDER_VIEW.fade;
    return Math.max(0, Math.min(1, (this.apart - none) / (whole - none)));
  }

  /** True while the first-person hands belong in the picture: in the first-person view, once the eye is nearly home. */
  get hands(): boolean {
    return this.view === 'eye' && this.back < SHOULDER_VIEW.hands;
  }

  private clearImpulses(): void {
    this.impBack = this.impBackV = 0;
    this.impSide = this.impSideV = 0;
    this.impUp = this.impUpV = 0;
    this.impFov = this.impFovV = 0;
    this.fov = 0;
  }

  private dampImpulses(dt: number, tBack: number, tSide: number, tUp: number, tFov: number): void {
    const w = SHOULDER_VIEW.impulseRate;
    const e = Math.exp(-w * dt);
    let d = this.impBack - tBack;
    let b = this.impBackV + w * d;
    let nx = tBack + (d + b * dt) * e;
    let nv = (this.impBackV - w * b * dt) * e;
    if (Math.abs(nx - tBack) < 1e-5 && Math.abs(nv) < 1e-4) {
      this.impBack = tBack;
      this.impBackV = 0;
    } else {
      this.impBack = nx;
      this.impBackV = nv;
    }

    d = this.impFov - tFov;
    b = this.impFovV + w * d;
    nx = tFov + (d + b * dt) * e;
    nv = (this.impFovV - w * b * dt) * e;
    if (Math.abs(nx - tFov) < 1e-5 && Math.abs(nv) < 1e-4) {
      this.impFov = tFov;
      this.impFovV = 0;
    } else {
      this.impFov = nx;
      this.impFovV = nv;
    }

    const ws = SHOULDER_VIEW.impulseSideRate;
    const es = Math.exp(-ws * dt);
    d = this.impSide - tSide;
    b = this.impSideV + ws * d;
    nx = tSide + (d + b * dt) * es;
    nv = (this.impSideV - ws * b * dt) * es;
    if (Math.abs(nx - tSide) < 1e-5 && Math.abs(nv) < 1e-4) {
      this.impSide = tSide;
      this.impSideV = 0;
    } else {
      this.impSide = nx;
      this.impSideV = nv;
    }

    d = this.impUp - tUp;
    b = this.impUpV + ws * d;
    nx = tUp + (d + b * dt) * es;
    nv = (this.impUpV - ws * b * dt) * es;
    if (Math.abs(nx - tUp) < 1e-5 && Math.abs(nv) < 1e-4) {
      this.impUp = tUp;
      this.impUpV = 0;
    } else {
      this.impUp = nx;
      this.impUpV = nv;
    }
  }

  /** Puts the eye straight where its view has it, with no easing: a new match, or a hero come back somewhere else. */
  settle(size = 1): void {
    this.size = size;
    this.back = SHOULDER_VIEW.back[this.view];
    this.far = this.back * size;
    this.held = 1;
    this.freeFor = SHOULDER_VIEW.hold;
    this.fresh = this.back > 0;
    this.side = this.lift = this.aside = 0;
    this.sidePinched = this.asidePinched = false;
    this.sideFreeFor = this.asideFreeFor = 0;
    this.clearImpulses();
  }

  /**
   * Moves the eye on by `dt` seconds for a hero whose own eyes are at `head`, looking along `yaw` and `pitch`.
   * `size` is 1 for a hero and more for a great beast. Optional `impulse` adds critically damped dynamic framing.
   */
  update(dt: number, head: V3, yaw: number, pitch: number, size: number, solid: Solid, impulse?: Readonly<ShoulderImpulse>): void {
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    const S = SHOULDER_VIEW;
    const want = S.back[this.view];
    this.back += (want - this.back) * (1 - Math.exp(-dt * S.zoom));
    if (Math.abs(want - this.back) < 0.004) this.back = want;
    // A druid's change of shape moves the eye out or in as gently as the wheel does.
    this.size += (size - this.size) * (1 - Math.exp(-dt * S.zoom));
    if (Math.abs(size - this.size) < 0.004) this.size = size;
    size = this.size;
    if (this.back <= 0) {
      this.eye.x = head.x;
      this.eye.y = head.y;
      this.eye.z = head.z;
      this.apart = 0;
      this.far = 0;
      this.side = this.lift = this.aside = 0;
      this.fresh = false;
      this.sidePinched = this.asidePinched = false;
      this.sideFreeFor = this.asideFreeFor = 0;
      this.held = 1;
      this.freeFor = S.hold;
      this.clearImpulses();
      return;
    }
    // Out of the hero's head and to their shoulder first, then back: all the way to the side by the nearest view.
    const grow = smooth(this.back / S.back.near);
    const tBack = (impulse && Number.isFinite(impulse.back) ? impulse.back : 0) * grow;
    const tSide = (impulse && Number.isFinite(impulse.side) ? impulse.side : 0) * grow;
    const tUp = (impulse && Number.isFinite(impulse.up) ? impulse.up : 0) * grow;
    const tFov = (impulse && Number.isFinite(impulse.fov) ? impulse.fov : 0) * grow;
    if (this.fresh) {
      this.impBack = tBack;
      this.impSide = tSide;
      this.impUp = tUp;
      this.impFov = tFov;
      this.impBackV = this.impSideV = this.impUpV = this.impFovV = 0;
    } else {
      this.dampImpulses(dt, tBack, tSide, tUp, tFov);
    }
    this.fov = this.impFov;

    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const ahead = aimDir(yaw, pitch);
    const far = Math.max(0.25 * grow, this.back * size + this.impBack);
    this.far = far;
    // How far straight behind the hero's head is clear before any back wall or ground.
    ray.x = -ahead.x;
    ray.y = -ahead.y;
    ray.z = -ahead.z;
    const spineHit = solid.raycast(head, ray, far + S.gap);
    const spineClear = spineHit ? Math.max(0, spineHit.distance - S.gap) : far;
    // Over the right shoulder, or nearer the middle where a wall or doorway pillar stands close at that side
    // beside the hero or along the clear camera arm behind them. It moves in at once, holds briefly after a
    // wall pinch to prevent doorway corner micro-stutter, and eases back out smoothly once the arm is clear.
    const wide = Math.max(0, S.side * size * grow + this.impSide);
    ray.x = rx;
    ray.y = 0;
    ray.z = rz;
    let wall = stopped(solid, head, ray, wide + S.clear, false);
    if (spineClear > 0.2) {
      for (let s = 1; s <= 4; s++) {
        const d = spineClear * s * 0.25;
        spine.x = head.x - ahead.x * d;
        spine.y = head.y - ahead.y * d;
        spine.z = head.z - ahead.z * d;
        const w = stopped(solid, spine, ray, wide + S.clear, false);
        if (w < wall) wall = w;
      }
    }
    const room = Math.max(0, Math.min(wide, wall - S.clear));
    const sideBlocked = wall < wide + S.clear;
    if (this.fresh || room < this.side) {
      this.side = room;
      this.sidePinched = sideBlocked;
      this.sideFreeFor = 0;
    } else if (this.sidePinched) {
      if (sideBlocked) {
        this.sideFreeFor = 0;
        this.side += (room - this.side) * (1 - Math.exp(-dt * S.sideEase));
      } else {
        this.sideFreeFor += dt;
        if (this.sideFreeFor >= S.sideHold) {
          this.side += (room - this.side) * (1 - Math.exp(-dt * S.sideEase));
          if (room - this.side < 0.002) {
            this.side = room;
            this.sidePinched = false;
            this.sideFreeFor = 0;
          }
        }
      }
    } else {
      this.side += (room - this.side) * (1 - Math.exp(-dt * S.sideEase));
    }

    // Above the hero's eyes, and higher where a wall has pushed it in over them; under a low roof, snap down at once
    // so the eye never clips a ceiling, and ease smoothly back up once clear of the lintel.
    const wallSqueeze = this.sidePinched ? Math.max(0, wide - this.side) : Math.max(0, wide - room);
    let targetLift = Math.max(0, S.up * size * grow + wallSqueeze * S.rise + this.impUp);
    const roof = solid.raycast(head, UP, Math.max(targetLift, this.lift) + S.gap);
    const roofCap = roof ? Math.max(0, roof.distance - S.gap) : Infinity;
    targetLift = Math.min(targetLift, roofCap);
    if (this.fresh) {
      this.lift = targetLift;
    } else if (this.lift > roofCap) {
      this.lift = roofCap;
    } else {
      this.lift += (targetLift - this.lift) * (1 - Math.exp(-dt * S.liftEase));
    }

    const vx = rx * this.side - ahead.x * far, vy = this.lift - ahead.y * far, vz = rz * this.side - ahead.z * far;
    // The picture's own upward way: across from its right to the way it looks.
    const ux = -rz * ahead.y, uy = rz * ahead.x - rx * ahead.z, uz = rx * ahead.y;
    // What is behind the hero brings the eye in, short of it: a wall, a slope, the ground, a roof. Looked for along
    // the line from the hero's head to the eye and to each corner of what the eye needs clear about it.
    let free = 1;
    for (let i = 0; i < 5; i++) {
      const a = i === 0 ? 0 : i < 3 ? S.pane[0] : -S.pane[0], b = i === 0 ? 0 : i % 2 ? S.pane[1] : -S.pane[1];
      const wx = vx + rx * a + ux * b, wy = vy + uy * b, wz = vz + rz * a + uz * b;
      const length = Math.sqrt(wx * wx + wy * wy + wz * wz);
      if (length < 1e-4) continue;
      ray.x = wx / length;
      ray.y = wy / length;
      ray.z = wz / length;
      const hit = stopped(solid, head, ray, length + S.gap, true);
      if (hit < Infinity) free = Math.min(free, Math.max(0, (hit - S.gap) / length));
    }
    if (free <= this.held) {
      this.held = free;
      this.freeFor = 0;
    } else {
      this.freeFor += dt;
      if (this.freeFor >= S.hold) this.held += (free - this.held) * (1 - Math.exp(-dt * S.ease));
      // As far out as it may go: the wait starts afresh the next time something lets go of it.
      if (free - this.held < 0.002) {
        this.held = free;
        this.freeFor = 0;
      }
    }
    const bx = head.x + vx * this.held, by = head.y + vy * this.held, bz = head.z + vz * this.held;
    // Brought in, it keeps more of its place at the hero's side, where there is room: looked for from the top and the
    // bottom of what the eye needs clear about it. It gives way to a wall there at once and moves back out gently.
    const more = this.side * (Math.pow(this.held, S.keep) - this.held);
    let aside = Math.max(0, more);
    let asideBlocked = false;
    if (aside > 0.005) {
      ray.x = rx;
      ray.y = 0;
      ray.z = rz;
      for (const b of [-S.pane[1], S.pane[1]]) {
        past.x = bx + ux * b;
        past.y = by + uy * b;
        past.z = bz + uz * b;
        const wall = solid.raycast(past, ray, more + S.clear);
        if (wall) {
          asideBlocked = true;
          aside = Math.min(aside, Math.max(0, wall.distance - S.clear));
        }
      }
    }
    if (this.fresh || aside < this.aside) {
      this.aside = aside;
      this.asidePinched = asideBlocked;
      this.asideFreeFor = 0;
    } else if (this.asidePinched) {
      if (asideBlocked) {
        this.asideFreeFor = 0;
        this.aside += (aside - this.aside) * (1 - Math.exp(-dt * S.sideEase));
      } else {
        this.asideFreeFor += dt;
        if (this.asideFreeFor >= S.sideHold) {
          this.aside += (aside - this.aside) * (1 - Math.exp(-dt * S.sideEase));
          if (aside - this.aside < 0.002) {
            this.aside = aside;
            this.asidePinched = false;
            this.asideFreeFor = 0;
          }
        }
      }
    } else {
      this.aside += (aside - this.aside) * (1 - Math.exp(-dt * S.sideEase));
    }
    this.eye.x = bx + rx * this.aside;
    this.eye.y = by;
    this.eye.z = bz + rz * this.aside;
    this.apart = Math.hypot(this.eye.x - head.x, this.eye.y - head.y, this.eye.z - head.z);
    this.fresh = false;
  }

  /**
   * Where the eye would stand for a hero whose own eyes are at `head`, looking along `yaw` and `pitch`, held as it
   * was when last moved on. For the tick of the rules that comes before the next picture is drawn.
   */
  at(head: V3, yaw: number, pitch: number, out: V3): V3 {
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const ahead = aimDir(yaw, pitch);
    const far = this.far, side = Math.max(0, this.side), aside = Math.max(0, this.aside), lift = Math.max(0, this.lift);
    out.x = head.x + (rx * side - ahead.x * far) * this.held + rx * aside;
    out.y = head.y + (lift - ahead.y * far) * this.held;
    out.z = head.z + (rz * side - ahead.z * far) * this.held + rz * aside;
    return out;
  }
}

/** What the crosshair rests on along a ray: how far along it, and whether it is an enemy's body, not the map or a wall. */
export interface Rest {
  distance: number;
  body: boolean;
}

/**
 * Where along a ray the crosshair comes to rest: on the map, an enemy's wall or an enemy, at most `far` away.
 * `dir` is unit length. The answer is read at once, so one may be given again and again.
 */
export type CrossReach = (from: V3, dir: V3, far: number) => Rest;

/**
 * Where a hero must look for a shot from their own eyes (`from`) to go where the crosshair points, when the picture
 * is drawn from `eye`, looking along `yaw` and `pitch`. The crosshair rests on the first thing along the picture's
 * line of sight that is level with the hero or beyond (what stands between the eye and the hero is behind them), at
 * least `nearest` ahead; `at` is that place. The hero is never turned more than `mostTurn` from the picture.
 */
export const crossAim = (eye: V3, from: V3, yaw: number, pitch: number, size: number, reach: CrossReach, at?: V3): { yaw: number; pitch: number } => {
  const S = SHOULDER_VIEW;
  const dir = aimDir(yaw, pitch);
  // The line of sight starts where it draws level with the hero.
  const level = Math.max(0, (from.x - eye.x) * dir.x + (from.y - eye.y) * dir.y + (from.z - eye.z) * dir.z);
  const sx = eye.x + dir.x * level, sy = eye.y + dir.y * level, sz = eye.z + dir.z * level;
  const off = Math.sqrt((sx - from.x) ** 2 + (sy - from.y) ** 2 + (sz - from.z) ** 2);
  if (off < 0.01) {
    if (at) {
      const far = Math.max(S.nearest, reach(from, dir, S.farthest).distance);
      at.x = from.x + dir.x * far;
      at.y = from.y + dir.y * far;
      at.z = from.z + dir.z * far;
    }
    return { yaw, pitch };
  }
  ray.x = sx;
  ray.y = sy;
  ray.z = sz;
  const rest = reach(ray, dir, S.farthest);
  const body = rest.body;
  const far = Math.max((body ? S.nearestBody : S.nearest) * size, Math.min(S.farthest, rest.distance));
  const px = sx + dir.x * far, py = sy + dir.y * far, pz = sz + dir.z * far;
  if (at) {
    at.x = px;
    at.y = py;
    at.z = pz;
  }
  const dx = px - from.x, dy = py - from.y, dz = pz - from.z;
  const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const flat = Math.sqrt(dx * dx + dz * dz);
  const most = body ? S.mostTurnBody : S.mostTurn;
  // Looking nearly straight up or down, the way round is not to be told from so short a level line: the picture's is kept.
  const round = flat > 0.05 ? Math.max(-most, Math.min(most, turnGap(yaw, Math.atan2(-dx, -dz)))) : 0;
  const tilt = Math.max(-most, Math.min(most, Math.asin(Math.max(-1, Math.min(1, dy / length))) - pitch));
  return { yaw: yaw + round, pitch: pitch + tilt };
};

/**
 * The keys held (`x` to the right, `z` ahead), turned so that a hero who has been turned by `turn` radians from
 * where the picture looks still walks the way the picture has it. No longer than 1.
 */
export const turnedMove = (x: number, z: number, turn: number): { x: number; z: number } => {
  const length = Math.hypot(x, z);
  if (length < 1e-6 || turn === 0) return { x, z };
  const k = length > 1 ? 1 / length : 1;
  const cos = Math.cos(turn), sin = Math.sin(turn);
  return { x: (x * cos + z * sin) * k, z: (-x * sin + z * cos) * k };
};

/** What of a match the crosshair is read against: the rules of a match played here, or the picture kept of one on a server. */
export type CrossWorld = Pick<WorldView, 'units' | 'shotReach' | 'isEnemy' | 'isPhased' | 'isStealthed'>;

const low: V3 = { x: 0, y: 0, z: 0 };
const high: V3 = { x: 0, y: 0, z: 0 };
const rested: Rest = { distance: 0, body: false };

/**
 * What `me`'s crosshair comes to rest on in `world`: the map, an enemy's wall, or an enemy in plain sight, whatever
 * would stop a shot of theirs. Friends and their walls are looked past, as a shot goes past them, and so is an enemy
 * who is hidden or cannot be struck: the hero does not turn to what the player cannot see.
 */
export const crossReachIn = (world: CrossWorld, me: Unit): CrossReach => (from, dir, far) => {
  let reach = world.shotReach(me.team, from, dir, far).distance;
  let body = false;
  for (const u of world.units) {
    if (u === me || !u.alive || u.removed || !world.isEnemy(me, u) || world.isPhased(u) || world.isStealthed(u)) continue;
    low.x = high.x = u.pos.x;
    low.z = high.z = u.pos.z;
    low.y = u.pos.y + u.radius;
    high.y = u.pos.y + u.height - u.radius;
    const t = rayCapsule(from, dir, low, high, u.radius);
    if (t < 0 || t >= reach) continue;
    // On a body the crosshair rests at its middle, not its skin: where the line of sight passes nearest the body's
    // upright middle line. A crosshair laid on the middle of a foe then has the hero aim at the middle of them too,
    // from wherever the eye stands, and not at the side of them that is turned to the eye.
    const flat = dir.x * dir.x + dir.z * dir.z;
    const mid = flat > 1e-6 ? ((u.pos.x - from.x) * dir.x + (u.pos.z - from.z) * dir.z) / flat : t;
    const y = from.y + dir.y * mid;
    const off = Math.hypot(from.x + dir.x * mid - u.pos.x, y - Math.max(low.y, Math.min(high.y, y)), from.z + dir.z * mid - u.pos.z);
    reach = mid > t && off <= u.radius ? Math.min(mid, reach) : t;
    body = true;
  }
  rested.distance = reach;
  rested.body = body;
  return rested;
};

/** A shot is said to stop short when it stops at least this far short of what the crosshair rests on, in metres. */
export const STOPS_SHORT = 0.6;

/**
 * Where a shot from `me`'s own eyes stops short of what the crosshair rests on (`rests`), or null when nothing is
 * in its way. The eye over the hero's shoulder sees round a corner, or over a wall, that the hero does not: the
 * picture then marks this place, so that the player sees what their shot will strike instead. `out` is given the place.
 */
export const shotStop = (world: CrossWorld, me: Unit, rests: V3, out: V3): V3 | null => {
  const x = me.pos.x, y = me.pos.y + BODY.eyeHeight, z = me.pos.z;
  const dx = rests.x - x, dy = rests.y - y, dz = rests.z - z;
  const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (length <= STOPS_SHORT) return null;
  headAt.x = x;
  headAt.y = y;
  headAt.z = z;
  ray.x = dx / length;
  ray.y = dy / length;
  ray.z = dz / length;
  const reach = world.shotReach(me.team, headAt, ray, length).distance;
  if (reach >= length - STOPS_SHORT) return null;
  out.x = x + ray.x * reach;
  out.y = y + ray.y * reach;
  out.z = z + ray.z * reach;
  return out;
};

const headAt: V3 = { x: 0, y: 0, z: 0 };
const eyeAt: V3 = { x: 0, y: 0, z: 0 };

/**
 * The player's input for a tick of the rules as their hero `me` must be given it with the eye over their shoulder:
 * looking at what the crosshair rests on, and walking the way the picture has it. In the first-person view it is
 * the input as it came. `size` is as for `ShoulderView.update`; `at` is given the place the crosshair rests on.
 */
export const shoulderCmd = (cmd: InputCmd, view: ShoulderView, world: CrossWorld, me: Unit, size: number, at?: V3): InputCmd => {
  if (!view.out) return cmd;
  // The rules loose a shot from here: see Sim.eye.
  headAt.x = me.pos.x;
  headAt.y = me.pos.y + BODY.eyeHeight;
  headAt.z = me.pos.z;
  view.at(headAt, cmd.yaw, cmd.pitch, eyeAt);
  const aim = crossAim(eyeAt, headAt, cmd.yaw, cmd.pitch, size, crossReachIn(world, me), at);
  const move = turnedMove(cmd.moveX, cmd.moveZ, aim.yaw - cmd.yaw);
  return { ...cmd, yaw: aim.yaw, pitch: aim.pitch, moveX: move.x, moveZ: move.z };
};
