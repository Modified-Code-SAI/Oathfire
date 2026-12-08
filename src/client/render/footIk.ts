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
  /** Which way the ground under the foot faces, and whether it found any this frame. */
  normal: THREE.Vector3;
  found: boolean;
}

const v = new THREE.Vector3(), w = new THREE.Vector3(), hip = new THREE.Vector3(), knee = new THREE.Vector3(), ankle = new THREE.Vector3();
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

  /** The legs of a body standing as it was made, or null for a body without them. */
  static on(root: THREE.Object3D): Feet | null {
    const legs: Leg[] = [];
    root.updateMatrixWorld(true);
    const base = root.getWorldPosition(v).y;
    for (const side of SIDES) {
      const [thigh, calf, foot] = ['thigh', 'calf', 'foot'].map((n) => root.getObjectByName(`${n}_${side}`));
      if (!thigh || !calf || !foot) return null;
      const rest = Math.max(0, foot.getWorldPosition(w).y - base);
      legs.push({ thigh, calf, foot, rest, lift: 0, normal: new THREE.Vector3(0, 1, 0), found: false });
    }
    return new Feet(root, legs);
  }

  /** Where the body stands in its parent, as made. */
  private readonly baseY: number;

  private constructor(
    private readonly root: THREE.Object3D,
    legs: Leg[],
  ) {
    this.legs = legs;
    this.baseY = root.position.y;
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
   */
  update(dt: number, turnBone: (bone: THREE.Object3D, turn: THREE.Quaternion) => void): void {
    const root = this.root;
    this.hold += (this.holdTo - this.hold) * Math.min(1, dt * HOLD);
    if (this.hold < 0.002 && this.holdTo === 0) this.hold = 0;
    const ease = Math.min(1, dt * FOLLOW);
    // Where the body stands, as the clips have it.
    root.position.y = this.baseY;
    const base = root.getWorldPosition(v).y;
    const ground = this.ground;
    let lowest = Infinity;
    for (const leg of this.legs) {
      let lift = 0;
      leg.found = false;
      if (ground && this.hold > 0) {
        leg.foot.getWorldPosition(ankle);
        const y = ground(ankle.x, ankle.z, base, leg.normal);
        // Ground beyond a step's reach either way is no ground for this foot: it is over a drop, or against a wall.
        if (y !== null && y - base >= -REACH.down && y - base <= REACH.up) {
          lift = y - base;
          leg.found = true;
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
    root.position.y = this.baseY + drop / scale;
    root.getWorldQuaternion(turn);
    forward.set(0, 0, 1).applyQuaternion(turn);

    for (const leg of this.legs) {
      const raise = leg.lift * this.hold - drop;
      leg.calf.getWorldPosition(knee);
      leg.thigh.getWorldPosition(hip);
      leg.foot.getWorldPosition(ankle);
      // How near the clip has this foot to resting on the ground, 1 planted to 0 lifted in a stride.
      const planted = 1 - Math.min(1, Math.max(0, ankle.y - (base + drop) - leg.rest) / PLANTED);
      if (Math.abs(raise) > 1e-4) {
        goal.copy(ankle).y += raise;
        this.reach(leg, goal, turnBone);
      }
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

  /** Bends a leg at the knee and turns it at the hip to bring its ankle to `to`, keeping the foot turned as it was. */
  private reach(leg: Leg, to: THREE.Vector3, turnBone: (bone: THREE.Object3D, turn: THREE.Quaternion) => void): void {
    const thighLength = knee.distanceTo(hip), shinLength = ankle.distanceTo(knee);
    along.subVectors(to, hip);
    const far = THREE.MathUtils.clamp(along.length(), Math.abs(thighLength - shinLength) + 1e-3, thighLength + shinLength - 1e-3);
    along.normalize();
    // The knee stays on the side it bends to in the clip, and a leg near straight bends forward, never back.
    bend.subVectors(knee, hip);
    bend.addScaledVector(along, -bend.dot(along));
    w.copy(forward).addScaledVector(along, -forward.dot(along));
    if (bend.dot(w) < 0) bend.set(0, 0, 0);
    bend.addScaledVector(w, 0.02 * thighLength);
    if (bend.lengthSq() < 1e-10) bend.set(0, 0, 1).applyQuaternion(turn);
    bend.normalize();
    const toKnee = (thighLength * thighLength - shinLength * shinLength + far * far) / (2 * far);
    const out = Math.sqrt(Math.max(0, thighLength * thighLength - toKnee * toKnee));
    kneeTo.copy(hip).addScaledVector(along, toKnee).addScaledVector(bend, out);
    // The thigh swings the knee to its new place.
    calfTurn.setFromUnitVectors(v.subVectors(knee, hip).normalize(), w.subVectors(kneeTo, hip).normalize());
    turnBone(leg.thigh, calfTurn);
    footTurn.copy(calfTurn);
    // Then the shin swings the ankle to the goal.
    shin.subVectors(ankle, knee).applyQuaternion(calfTurn).normalize();
    shinTo.copy(hip).addScaledVector(along, far).sub(kneeTo).normalize();
    calfTurn.setFromUnitVectors(shin, shinTo);
    turnBone(leg.calf, calfTurn);
    // The foot keeps the turn the clip gave it in the world.
    footTurn.premultiply(calfTurn).invert();
    turnBone(leg.foot, footTurn);
  }
}
