// Feet that stand on what is under them.
//
// Every clip was made on flat ground, and the rules hold a body up by its middle: on a step one foot hung in the
// air over the lower side or sank into the upper one, and on a slope the downhill foot floated and the uphill one
// sank to the ankle. Here, after the clips have posed the legs, each foot looks down at the ground under it: the
// body is lowered as far as its lower foot's ground is below where it stands (a little way at most), and each leg
// bends at the knee to bring its foot onto its own ground (two-bone reach, the knee kept on the side it bends to
// in the clip). A planted foot is turned to lie along a slope. A foot raised in a stride stays as high above its
// own ground as the clip had it. In the air, down or with no ground near, the feet are left as the clips have them.
//
// Turning on the spot, the body turned round its feet and they slid round with it, flat on the ground. Now each foot
// stays where it stands until it steps: lifted, carried round to where the clip has it under the turned body, and
// set down, the foot on the side of the turn first, then the other, and on in turn for as long as the turn lasts.
//
// Putting the body into a swing or a throw (blow.ts), the hips drop, go forward and turn while both feet stay where
// they stand and point the way they did: the legs bend to keep them there. Rocked by a heavy blow (stagger.ts), the
// hips are pushed away from it and dip the same way.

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
/**
 * Reaching down for the ground in the air: how far below the hip the ankle goes, as a share of the leg's length; how
 * far ahead of it, the same way; and how much of the way the clip has the foot out from under the hip it keeps.
 */
export const REACH_DOWN = { straight: 0.94, ahead: 0.08, apart: 0.3 };
const SIDES = ['l', 'r'] as const;
/**
 * Turning on the spot: a step takes `time` seconds and lifts the foot `lift` metres at the top, for a step of `full`
 * metres or more and for every step while the body is still turning. A foot standing more than `settle` metres from
 * where the clip would have it, counting `perRadian` metres for each radian it is turned from it, steps once more
 * when the turn is over. Let go of (the body moves off, jumps, falls), the feet ease back to the clips at `letGo`.
 */
export const TURN_STEP = { time: 0.15, lift: 0.1, full: 0.12, settle: 0.03, perRadian: 0.12, letGo: 12 };
/**
 * Coming to a stop out of a run (`Feet.settle`), the foot that waits for the other to step first is held no further
 * than `reach` metres across the ground from the body's middle: out of a long stride it comes down that near, where
 * the leg can still reach the ground.
 */
export const SETTLE = { reach: 0.3 };

/**
 * Which foot steps when, turning on the spot: the foot on the side of the turn first (the left, 0, into a turn to
 * the left), then the other, and so on while the turn lasts; then each foot still out of place steps into it.
 */
export class TurnSteps {
  /** The foot in the air, 0 the left and 1 the right, or -1 for none; and how far through its step it is, 0 to 1. */
  swing = -1;
  t = 0;
  /** Whether a turn is under way: each foot is held where it stands until it steps. */
  active = false;
  private next = 0;
  /** How high this step lifts the foot, as a share of the most. */
  private size = 0;

  /**
   * One frame: `turning` while the body turns on the spot, `left` if to its own left, `off` how far each foot stands
   * from where the clip would have it (`TURN_STEP.perRadian` for each radian it is turned from it). Returns the foot
   * that has just come down, 0 or 1, or -1.
   */
  step(dt: number, turning: boolean, left: boolean, off: readonly [number, number]): number {
    if (!this.active) {
      if (!turning) return -1;
      this.active = true;
      this.next = left ? 0 : 1;
    }
    if (this.swing >= 0) {
      this.t += dt / TURN_STEP.time;
      if (this.t < 1) return -1;
      const landed = this.swing;
      this.swing = -1;
      this.t = 0;
      this.next = 1 - landed;
      return landed;
    }
    const other = 1 - this.next;
    const go = turning || off[this.next]! > TURN_STEP.settle ? this.next : off[other]! > TURN_STEP.settle ? other : -1;
    if (go < 0) {
      this.active = false;
      return -1;
    }
    this.swing = go;
    this.t = 0;
    this.size = turning ? 1 : Math.min(1, off[go]! / TURN_STEP.full);
    return -1;
  }

  /**
   * Coming to a stop out of a run: each foot is held where it stands, then steps into place, `first` (0 the left, 1
   * the right) first: the one still in the air out of the stride.
   */
  settle(first: number): void {
    this.active = true;
    this.next = first;
    this.swing = -1;
    this.t = 0;
  }

  /** How far foot `k` has gone from where it stood toward where the clip has it, 0 to 1. */
  shareOf(k: number): number {
    if (k !== this.swing) return 0;
    const t = Math.min(1, this.t);
    return t * t * (3 - 2 * t);
  }

  /** How high foot `k` is lifted, in metres. */
  liftOf(k: number): number {
    return k === this.swing ? TURN_STEP.lift * this.size * Math.sin(Math.PI * Math.min(1, this.t)) : 0;
  }

  /** Gives the turn up at once: no foot is held or in the air. */
  cancel(): void {
    this.active = false;
    this.swing = -1;
    this.t = 0;
  }
}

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
  /** Where the foot goes this frame, in the world: where the clip has it, or where it stands or steps in a turn. */
  at: THREE.Vector3;
  /** How high a step in a turn lifts it, in metres, and how far it is turned back about the upright, in radians. */
  raise: number;
  twist: number;
  /**
   * Turning on the spot: where it stands, from the body's middle, and which way it points, as a yaw in the world;
   * once a turn is given up, where it eases back from.
   */
  pin: THREE.Vector3;
  pinYaw: number;
  /** Where it was last frame, from the body's middle, and which way it pointed. */
  was: THREE.Vector3;
  wasYaw: number;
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
const still = new THREE.Quaternion(), yawTurn = new THREE.Quaternion();
const off: [number, number] = [0, 0];
/** The shortest way round from one yaw to another, -π to π. */
const low = new THREE.Vector3();

/**
 * Moves `to` `share` of the way to where the ankle goes reaching straight down from the hip (`hipAt`, the leg as
 * `knee` and `ankle` have it, the body facing `forward`).
 */
const reachingDown = (to: THREE.Vector3, share: number): void => {
  const length = knee.distanceTo(hipAt) + ankle.distanceTo(knee);
  low.set((ankle.x - hipAt.x) * REACH_DOWN.apart, 0, (ankle.z - hipAt.z) * REACH_DOWN.apart).add(hipAt);
  low.addScaledVector(forward, REACH_DOWN.ahead * length);
  low.y = hipAt.y - length * REACH_DOWN.straight;
  to.lerp(low, share);
};

const yawGap = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from));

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
  /** Stepping round, turning on the spot; whether the body is turning now, which way, and whether it stands to. */
  readonly steps = new TurnSteps();
  private turnOn = false;
  private turnLeft = false;
  private standing = false;
  /** Asked to plant the feet and step them into place, coming to a stop out of a run (`settle`). */
  private settling = false;
  /** How much the feet are still where a turn left them, easing back to the clips after it was given up, 1 to 0. */
  private letGo = 0;
  /** Whether each foot's place last frame is known. */
  private hadLast = false;
  /** How far the legs reach down for the ground in the air, 0 to 1 (drop.ts). */
  private reaching = 0;
  /** Putting the body into a swing or a throw (blow.ts): metres the hips drop and go forward, radians they turn left. */
  private lungeDown = 0;
  private lungeAhead = 0;
  private lungeHips = 0;
  /** Rocked by a heavy blow (stagger.ts): metres the hips are moved across the ground in the world, and down. */
  private rockX = 0;
  private rockZ = 0;
  private rockDown = 0;

  /** The legs of a body standing as it was made, or null for a body without them. */
  static on(root: THREE.Object3D): Feet | null {
    const legs: Leg[] = [];
    root.updateMatrixWorld(true);
    const base = root.getWorldPosition(v).y;
    for (const side of SIDES) {
      const [thigh, calf, foot] = ['thigh', 'calf', 'foot'].map((n) => root.getObjectByName(`${n}_${side}`));
      if (!thigh || !calf || !foot) return null;
      const rest = Math.max(0, foot.getWorldPosition(w).y - base);
      legs.push({
        thigh, calf, foot, rest, lift: 0, normal: new THREE.Vector3(0, 1, 0), found: false, under: 0, clip: new THREE.Vector3(), stride: new Stride(),
        at: new THREE.Vector3(), raise: 0, twist: 0, pin: new THREE.Vector3(), pinYaw: 0, was: new THREE.Vector3(), wasYaw: 0,
      });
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

  /**
   * Dropping from a height, the legs reach down for the ground, `share` of the way (0 to 1) from where the clips have
   * them to straight down under the hips: only while the feet are off the ground.
   */
  reachDown(share: number): void {
    this.reaching = Math.max(0, Math.min(1, share));
  }

  /**
   * Puts the body into a swing or a throw (blow.ts): the hips `down` and `ahead` (metres, negative: back) and turned
   * `hips` radians to the left (negative: right), while both feet stay where they stand. Only on the ground.
   */
  lunge(down: number, ahead: number, hips: number): void {
    this.lungeDown = down;
    this.lungeAhead = ahead;
    this.lungeHips = hips;
  }

  /**
   * Rocked by a heavy blow (stagger.ts): the hips moved (`x`, `z`) metres across the ground in the world and `down`,
   * while both feet stay where they stand. Only on the ground.
   */
  rock(x: number, z: number, down: number): void {
    this.rockX = x;
    this.rockZ = z;
    this.rockDown = down;
  }

  /** How much the feet are set on the ground now, 0 to 1. */
  get holding(): number {
    return this.hold;
  }

  /**
   * Turning on the spot: `turning` while the body turns faster than its feet keep up, to its own left if `left`;
   * `standing` while it stays where it is (not moving off, not down), else any turn under way is given up.
   */
  turning(turning: boolean, left: boolean, standing: boolean): void {
    this.turnOn = turning && standing;
    this.turnLeft = left;
    this.standing = standing;
  }

  /**
   * Coming to a stop out of a run: the feet stop where they are instead of gliding from the run's stride into the
   * stance, and step into it one after the other, the one in the air first (`TurnSteps.settle`).
   */
  settle(): void {
    this.settling = true;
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
    const ax = v.x, az = v.z;
    root.getWorldQuaternion(turn);
    forward.set(0, 0, 1).applyQuaternion(turn);
    for (const leg of this.legs) leg.foot.getWorldPosition(leg.clip);
    this.stepRound(dt, ax, az, Math.atan2(forward.x, forward.z));
    const ground = this.ground;
    let lowest = Infinity;
    for (const leg of this.legs) {
      let lift = 0;
      leg.found = false;
      if (ground && this.hold > 0) {
        const y = ground(leg.at.x, leg.at.z, base, leg.normal);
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
    if (this.hold === 0) {
      if (this.reaching > 0) this.reachFor(this.reaching, turnBone);
      return;
    }
    // In the parent's own units, in case it is scaled.
    const scale = root.parent ? root.parent.getWorldScale(v).y : 1;
    const roll = hip * this.hold;
    root.position.y = this.baseY + (drop - Math.abs(roll) * WEIGHT.settle) / scale;
    if (Math.abs(roll) > 1e-5) this.shiftOnto(roll, scale, turnBone);
    const hips = this.lungeHips * this.hold;
    const rocked = this.rockX !== 0 || this.rockZ !== 0 || this.rockDown !== 0;
    if (this.lungeDown !== 0 || this.lungeAhead !== 0 || hips !== 0 || rocked) this.leanInto(scale, turnBone);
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
      goal.copy(leg.at).y += leg.lift * this.hold + leg.raise;
      // Coming off the ground into a drop, the feet still easing off it already reach down.
      if (this.reaching > 0) reachingDown(goal, this.reaching);
      if (goal.distanceToSquared(ankle) > 1e-8) this.reach(leg, goal, turnBone);
      // A foot standing through a turn keeps pointing the way it did; so does one under hips turned into a blow.
      const yaw = leg.twist - hips;
      if (Math.abs(yaw) > 1e-4) turnBone(leg.foot, yawTurn.setFromAxisAngle(up, yaw));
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

  /**
   * Where each foot goes this frame (`at`, `raise`, `twist`), turning on the spot: held where it stands, or stepping
   * round to where the clip has it; otherwise where the clip has it. `ax`, `az` are the body's middle in the world and
   * `yaw` the way it faces.
   */
  private stepRound(dt: number, ax: number, az: number, yaw: number): void {
    const steps = this.steps;
    const legs = this.legs;
    if (steps.active && (!this.standing || this.hold < 0.5)) {
      // Given up (moving off, in the air, down): ease from where the feet stood back to the clips.
      steps.cancel();
      this.letGo = 1;
      for (const leg of legs) {
        leg.pin.copy(leg.was);
        leg.pinYaw = leg.wasYaw;
      }
    }
    if (this.settling) {
      this.settling = false;
      if (!steps.active && this.standing && this.hold >= 0.5 && this.hadLast) {
        // Stopping out of a run: each foot stays where it was last frame, and the one higher in its stride steps first.
        for (const leg of legs) {
          leg.pin.copy(leg.was);
          leg.pinYaw = leg.wasYaw;
        }
        const first = legs[1]!.clip.y > legs[0]!.clip.y ? 1 : 0;
        // The other comes down and waits its turn where the leg can still reach the ground.
        const held = legs[1 - first]!.pin, far = Math.hypot(held.x, held.z);
        if (far > SETTLE.reach) held.multiplyScalar(SETTLE.reach / far);
        steps.settle(first);
        this.letGo = 0;
      }
    }
    if (!steps.active && this.turnOn && this.hold >= 0.5) {
      // A turn begins: each foot stays where it stood last frame.
      for (const leg of legs) {
        if (this.hadLast) leg.pin.copy(leg.was);
        else leg.pin.set(leg.clip.x - ax, 0, leg.clip.z - az);
        leg.pinYaw = this.hadLast ? leg.wasYaw : yaw;
      }
      this.letGo = 0;
    }
    if (steps.active || this.turnOn) {
      legs.forEach((leg, k) => {
        off[k] = Math.hypot(leg.clip.x - ax - leg.pin.x, leg.clip.z - az - leg.pin.z) + TURN_STEP.perRadian * Math.abs(yawGap(yaw, leg.pinYaw));
      });
      const landed = steps.step(dt, this.turnOn && this.hold >= 0.5, this.turnLeft, off);
      if (landed >= 0) {
        const leg = legs[landed]!;
        leg.pin.set(leg.clip.x - ax, 0, leg.clip.z - az);
        leg.pinYaw = yaw;
      }
    }
    this.letGo = Math.max(0, this.letGo - dt * TURN_STEP.letGo);
    legs.forEach((leg, k) => {
      if (steps.active) {
        const share = steps.shareOf(k);
        leg.at.set(ax + leg.pin.x + (leg.clip.x - ax - leg.pin.x) * share, leg.clip.y, az + leg.pin.z + (leg.clip.z - az - leg.pin.z) * share);
        leg.raise = steps.liftOf(k);
        leg.twist = yawGap(yaw, leg.pinYaw) * (1 - share);
      } else if (this.letGo > 0) {
        // Easing back from where the turn left the foot, which goes along with the body as it moves off.
        const keep = this.letGo;
        leg.at.set(leg.clip.x + (ax + leg.pin.x - leg.clip.x) * keep, leg.clip.y, leg.clip.z + (az + leg.pin.z - leg.clip.z) * keep);
        leg.raise = 0;
        leg.twist = yawGap(yaw, leg.pinYaw) * keep;
      } else {
        leg.at.copy(leg.clip);
        leg.raise = 0;
        leg.twist = 0;
      }
    });
    for (const leg of legs) {
      leg.was.set(leg.at.x - ax, 0, leg.at.z - az);
      leg.wasYaw = yaw + leg.twist;
    }
    this.hadLast = true;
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

  /**
   * Into a swing or a throw (`lunge`): the body lowered and moved forward along the way the hips face, and the hips
   * turned, from where it stands now; and rocked by a heavy blow (`rock`). The feet are brought back to where they
   * stood by the legs' reach after.
   */
  private leanInto(scale: number, turnBone: (bone: THREE.Object3D, turn: THREE.Quaternion) => void): void {
    const root = this.root, k = this.hold;
    root.position.y -= ((this.lungeDown + this.rockDown) * k) / scale;
    const flat = Math.hypot(forward.x, forward.z);
    const ahead = flat > 1e-4 ? this.lungeAhead / flat : 0;
    w.set(forward.x * ahead + this.rockX, 0, forward.z * ahead + this.rockZ);
    if (w.lengthSq() > 1e-12) {
      if (root.parent) root.parent.getWorldQuaternion(calfTurn).invert();
      else calfTurn.identity();
      v.copy(w).multiplyScalar(k / scale).applyQuaternion(calfTurn);
      root.position.x += v.x;
      root.position.z += v.z;
      this.shifted = true;
    }
    if (this.pelvis && this.lungeHips !== 0) turnBone(this.pelvis, footTurn.setFromAxisAngle(up, this.lungeHips * k));
  }

  /**
   * Straightens each leg `share` of the way to reaching straight down from its hip, a little ahead, the feet kept a
   * little of the way the clip has them apart.
   */
  private reachFor(share: number, turnBone: (bone: THREE.Object3D, turn: THREE.Quaternion) => void): void {
    this.root.getWorldQuaternion(turn);
    forward.set(0, 0, 1).applyQuaternion(turn);
    for (const leg of this.legs) {
      leg.calf.getWorldPosition(knee);
      leg.thigh.getWorldPosition(hipAt);
      leg.foot.getWorldPosition(ankle);
      goal.copy(ankle);
      reachingDown(goal, share);
      if (goal.distanceToSquared(ankle) > 1e-8) this.reach(leg, goal, turnBone);
    }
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
