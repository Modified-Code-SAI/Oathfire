// Feet that stand on what is under them.
//
// Every clip was made on flat ground, and the rules hold a body up by its middle: on a step one foot hung in the
// air over the lower side or sank into the upper one, and on a slope the downhill foot floated and the uphill one
// sank to the ankle. Here, after the clips have posed the legs, each foot looks down at the ground under it: the
// body is lowered as far as its lower foot's ground is below where it stands (a little way at most), and each leg
// bends at the knee to bring its foot onto its own ground (two-bone reach, the knee kept on the side it bends to
// in the clip). A planted foot is turned to lie along a slope. A foot raised in a stride stays as high above its
// own ground as the clip had it. In the air, down or with no ground near, the feet are left as the clips have them.

import * as THREE from 'three';

/**
 * The height of the ground under a place, in metres in the world, within a step of `near` (where the body stands),
 * and which way it faces, into `normal`; or null where there is none there.
 */
export type Ground = (x: number, z: number, near: number, normal: THREE.Vector3) => number | null;

/** Level ground just where the body stands, for a body shown with no map under it (the menus). */
export const LEVEL: Ground = (_x, _z, near, normal) => {
  normal.set(0, 1, 0);
  return near;
};

/** How far below where the body stands, and above it, a foot still finds its ground, in metres. */
export const REACH = { down: 0.45, up: 0.35 };
/**
 * The most the whole body is lowered, in metres. A foot over a deeper drop reaches down with a straight leg; the
 * body does not follow it further, so that it is drawn where it is struck.
 */
export const DROP_MOST = 0.25;
/** How quickly the feet and body follow the ground, a second, and how quickly the feet take hold or let go. */
const FOLLOW = 14;
const HOLD = 8;
/** The most a planted foot is turned to lie along a slope, and how high above its rest a foot still counts as planted. */
const TIP_MOST = (25 * Math.PI) / 180;
const PLANTED = 0.12;
/**
 * Resting on one leg: how far the body moves over it and sinks, in metres for each radian the hip is raised, and
 * how far the shoulders lean back the other way, as a share of the hip's turn.
 */
const WEIGHT = { shift: 0.45, settle: 0.06, shoulders: 1.5 };
/**
 * A foot comes down in a stride where the clip stops lowering it, once it has been lifted at least `rise` since it
 * last came down and is within `near` of its rest, in metres; the middle of its sole is then `toe` ahead of the ankle.
 * `still` is how little a frame's lowering counts as stopped.
 */
const STRIDE = { rise: 0.07, near: 0.08, toe: 0.06, still: 0.002 };
/** Ground steeper than this (the up of its face, 1 flat, 0 a wall) is not lain along: the side of a step. */
const FLAT_ENOUGH = 0.6;
const SIDES = ['l', 'r'] as const;

interface Leg {
  thigh: THREE.Object3D;
  calf: THREE.Object3D;
  foot: THREE.Object3D;
  /** The ankle's height above the soles when the body stands as made, in metres. */
  rest: number;
  /** How far the ground under this foot is above where the body stands, eased, in metres. */
  lift: number;
  /** Which way the ground under the foot faces, whether it found any this frame, and how high it is in the world. */
  normal: THREE.Vector3;
  found: boolean;
  under: number;
  /** Where the clip put the ankle this frame, in the world, before the body was lowered or moved. */
  clip: THREE.Vector3;
  /** When the clip sets this foot down out of a stride. */
  stride: Stride;
}

/**
 * Tells when a foot comes down out of a stride, from how high above its rest a clip has it frame by frame: where the
 * clip stops lowering it, low enough and after a lift high enough to be a step, not a shuffle in place. Running
 * clips never quite set a foot down at its rest.
 */
export class Stride {
  /** How high it was last frame, the highest since it last came down, and whether it is being lowered. */
  private was = 0;
  private top = 0;
  private lowering = false;

  constructor(
    private readonly rise = STRIDE.rise,
    private readonly near = STRIDE.near,
  ) {}

  /** Takes this frame's height above rest, in metres; true when the foot has just come down. */
  step(high: number): boolean {
    let down = false;
    this.top = Math.max(this.top, high);
    if (high < this.was - STRIDE.still) this.lowering = true;
    else if (this.lowering) {
      this.lowering = false;
      if (high < this.near && this.top - high > this.rise) {
        this.top = high;
        down = true;
      }
    }
    this.was = high;
    return down;
  }
}

const v = new THREE.Vector3(), w = new THREE.Vector3(), hipAt = new THREE.Vector3(), knee = new THREE.Vector3(), ankle = new THREE.Vector3();
const goal = new THREE.Vector3(), along = new THREE.Vector3(), bend = new THREE.Vector3(), kneeTo = new THREE.Vector3();
const shin = new THREE.Vector3(), shinTo = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), forward = new THREE.Vector3();
const turn = new THREE.Quaternion(), calfTurn = new THREE.Quaternion(), footTurn = new THREE.Quaternion(), tip = new THREE.Quaternion();
const still = new THREE.Quaternion();

/** A body's two legs, set on the ground under them after the clips. */
export class Feet {
  private readonly legs: Leg[];
  private ground: Ground | null = null;
  /** How much the feet are set on the ground now, 0 to 1, and how much they are meant to be. */
  private hold = 0;
  private holdTo = 0;
  /** How far the whole body is lowered, in metres. */
  drop = 0;
  /** Where a foot came down on the ground this frame, in the world: none, one or both. */
  readonly footfalls: THREE.Vector3[] = [];
  private readonly fallen = [new THREE.Vector3(), new THREE.Vector3()];

  /** The legs of a body standing as it was made, or null for a body without them. */
  static on(root: THREE.Object3D): Feet | null {
    const legs: Leg[] = [];
    root.updateMatrixWorld(true);
    const base = root.getWorldPosition(v).y;
    for (const side of SIDES) {
      const [thigh, calf, foot] = ['thigh', 'calf', 'foot'].map((n) => root.getObjectByName(`${n}_${side}`));
      if (!thigh || !calf || !foot) return null;
      const rest = Math.max(0, foot.getWorldPosition(w).y - base);
      legs.push({ thigh, calf, foot, rest, lift: 0, normal: new THREE.Vector3(0, 1, 0), found: false, under: 0, clip: new THREE.Vector3(), stride: new Stride() });
    }
    return new Feet(root, legs, root.getObjectByName('pelvis') ?? legs[0]!.thigh.parent, root.getObjectByName('spine_01') ?? null);
  }

  /** Each foot's bone and how high its ankle stands above the sole as made: where the body meets the ground. */
  readonly soles: ReadonlyArray<{ bone: THREE.Object3D; rest: number }>;

  /** Where the body stands in its parent, as made, and whether it is moved off that over one leg. */
  private readonly baseX: number;
  private readonly baseY: number;
  private readonly baseZ: number;
  private shifted = false;

  private constructor(
    private readonly root: THREE.Object3D,
    legs: Leg[],
    /** The bone the legs hang from, tipped as the weight goes onto one leg, and the bone above it, tipped back. */
    private readonly pelvis: THREE.Object3D | null,
    private readonly spine: THREE.Object3D | null,
  ) {
    this.legs = legs;
    this.soles = legs.map((leg) => ({ bone: leg.foot, rest: leg.rest }));
    this.baseX = root.position.x;
    this.baseY = root.position.y;
    this.baseZ = root.position.z;
  }

  /** Sets the feet on `ground`, or takes them off it (null, or `on` false, as in the air), easing in and out. */
  standOn(ground: Ground | null, on: boolean): void {
    this.ground = ground;
    this.holdTo = ground && on ? 1 : 0;
  }

  /** How much the feet are set on the ground now, 0 to 1. */
  get holding(): number {
    return this.hold;
  }

  /**
   * After the clips have posed the legs: lowers the body and bends each leg to bring its foot to its ground.
   * `turnBone` turns a bone by a turn about the world's axes (the body puts it back before the next clips).
   * `hip` puts the weight on one leg, raising the hip on the body's right by so many radians (negative: its left):
   * the body moves over that leg and the other knee eases, while both feet stay where the clips put them.
   */
  update(dt: number, turnBone: (bone: THREE.Object3D, turn: THREE.Quaternion) => void, hip = 0): void {
    const root = this.root;
    this.footfalls.length = 0;
    this.hold += (this.holdTo - this.hold) * Math.min(1, dt * HOLD);
    if (this.hold < 0.002 && this.holdTo === 0) this.hold = 0;
    const ease = Math.min(1, dt * FOLLOW);
    // Where the body stands, as the clips have it.
    root.position.y = this.baseY;
    if (this.shifted) {
      root.position.x = this.baseX;
      root.position.z = this.baseZ;
      this.shifted = false;
    }
    const base = root.getWorldPosition(v).y;
    const ground = this.ground;
    let lowest = Infinity;
    for (const leg of this.legs) {
      let lift = 0;
      leg.found = false;
      leg.foot.getWorldPosition(leg.clip);
      if (ground && this.hold > 0) {
        const y = ground(leg.clip.x, leg.clip.z, base, leg.normal);
        // Ground beyond a step's reach either way is no ground for this foot: it is over a drop, or against a wall.
        if (y !== null && y - base >= -REACH.down && y - base <= REACH.up) {
          lift = y - base;
          leg.found = true;
          leg.under = y;
        }
      }
      leg.lift += (lift - leg.lift) * ease;
      lowest = Math.min(lowest, leg.lift);
    }
    // The body goes down as far as the lower foot's ground, never up: the rules already stand it on the highest.
    const drop = Math.max(-DROP_MOST, Math.min(0, lowest)) * this.hold;
    this.drop = drop;
    if (this.hold === 0) return;
    // In the parent's own units, in case it is scaled.
    const scale = root.parent ? root.parent.getWorldScale(v).y : 1;
    const roll = hip * this.hold;
    root.position.y = this.baseY + (drop - Math.abs(roll) * WEIGHT.settle) / scale;
    if (Math.abs(roll) > 1e-5) this.shiftOnto(roll, scale, turnBone);
    root.getWorldQuaternion(turn);
    forward.set(0, 0, 1).applyQuaternion(turn);

    for (const leg of this.legs) {
      leg.calf.getWorldPosition(knee);
      leg.thigh.getWorldPosition(hipAt);
      leg.foot.getWorldPosition(ankle);
      // How near the clip has this foot to resting on the ground, 1 planted to 0 lifted in a stride.
      const high = leg.clip.y - base - leg.rest;
      const planted = 1 - Math.min(1, Math.max(0, high) / PLANTED);
      this.stride(leg, high, base);
      goal.copy(leg.clip).y += leg.lift * this.hold;
      if (goal.distanceToSquared(ankle) > 1e-8) this.reach(leg, goal, turnBone);
      // A planted foot lies along a slope, as far as it can turn.
      if (leg.found && planted > 0 && leg.normal.y > FLAT_ENOUGH) {
        tip.setFromUnitVectors(up, leg.normal);
        const angle = 2 * Math.acos(Math.min(1, Math.abs(tip.w)));
        if (angle > 1e-3) {
          const share = (Math.min(angle, TIP_MOST) / angle) * planted * this.hold;
          turnBone(leg.foot, still.identity().slerp(tip, share));
        }
      }
    }
  }

  /** A foot coming down out of a stride onto the ground under it. */
  private stride(leg: Leg, high: number, base: number): void {
    if (!leg.stride.step(high) || this.hold <= 0.5) return;
    const at = this.fallen[this.footfalls.length]!;
    this.footfalls.push(at.set(leg.clip.x, leg.found ? leg.under : base, leg.clip.z).addScaledVector(forward, STRIDE.toe));
  }

  /**
   * Moves the body over the leg it stands on (the right, for a positive `roll`), raises the hip on that side by
   * `roll` and lets the shoulders lean a little the other way, as someone does who rests on one leg.
   */
  private shiftOnto(roll: number, scale: number, turnBone: (bone: THREE.Object3D, turn: THREE.Quaternion) => void): void {
    const [left, right] = this.legs as [Leg, Leg];
    // From the left hip to the right, level: the way the body moves, and the line the hips tip about.
    left.thigh.getWorldPosition(v);
    right.thigh.getWorldPosition(w);
    w.sub(v).setY(0);
    if (w.lengthSq() < 1e-8) return;
    w.normalize();
    const root = this.root;
    // The move is made in the parent's own frame.
    if (root.parent) root.parent.getWorldQuaternion(calfTurn).invert();
    else calfTurn.identity();
    v.copy(w).multiplyScalar((roll * WEIGHT.shift) / scale).applyQuaternion(calfTurn);
    root.position.x = this.baseX + v.x;
    root.position.z = this.baseZ + v.z;
    this.shifted = true;
    // Turning about (right x up) lifts the right.
    v.crossVectors(w, up);
    if (this.pelvis) turnBone(this.pelvis, footTurn.setFromAxisAngle(v, roll));
    if (this.spine) turnBone(this.spine, footTurn.setFromAxisAngle(v, -roll * WEIGHT.shoulders));
  }

  /** Bends a leg at the knee and turns it at the hip to bring its ankle to `to`, keeping the foot turned as it was. */
  private reach(leg: Leg, to: THREE.Vector3, turnBone: (bone: THREE.Object3D, turn: THREE.Quaternion) => void): void {
    const thighLength = knee.distanceTo(hipAt), shinLength = ankle.distanceTo(knee);
    along.subVectors(to, hipAt);
    const far = THREE.MathUtils.clamp(along.length(), Math.abs(thighLength - shinLength) + 1e-3, thighLength + shinLength - 1e-3);
    along.normalize();
    // The knee stays on the side it bends to in the clip, and a leg near straight bends forward, never back.
    bend.subVectors(knee, hipAt);
    bend.addScaledVector(along, -bend.dot(along));
    w.copy(forward).addScaledVector(along, -forward.dot(along));
    if (bend.dot(w) < 0) bend.set(0, 0, 0);
    bend.addScaledVector(w, 0.02 * thighLength);
    if (bend.lengthSq() < 1e-10) bend.set(0, 0, 1).applyQuaternion(turn);
    bend.normalize();
    const toKnee = (thighLength * thighLength - shinLength * shinLength + far * far) / (2 * far);
    const out = Math.sqrt(Math.max(0, thighLength * thighLength - toKnee * toKnee));
    kneeTo.copy(hipAt).addScaledVector(along, toKnee).addScaledVector(bend, out);
    // The thigh swings the knee to its new place.
    calfTurn.setFromUnitVectors(v.subVectors(knee, hipAt).normalize(), w.subVectors(kneeTo, hipAt).normalize());
    turnBone(leg.thigh, calfTurn);
    footTurn.copy(calfTurn);
    // Then the shin swings the ankle to the goal.
    shin.subVectors(ankle, knee).applyQuaternion(calfTurn).normalize();
    shinTo.copy(hipAt).addScaledVector(along, far).sub(kneeTo).normalize();
    calfTurn.setFromUnitVectors(shin, shinTo);
    turnBone(leg.calf, calfTurn);
    // The foot keeps the turn the clip gave it in the world.
    footTurn.premultiply(calfTurn).invert();
    turnBone(leg.foot, footTurn);
  }
}
