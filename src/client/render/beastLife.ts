// What makes the druid's beasts move like animals, laid over their clips each frame.
//
// The beasts were made with a handful of clips (idle, run, attack, hit, jump, death) and nothing else, so on their own
// they run as stiff as a toy: the head stares ahead whatever the druid looks at, a turn at a run is taken bolt
// upright, and the cat's tail is a rod. Here, after the clips:
//   - the head, and a little of the neck and shoulders, turn to where the druid looks, up and down as well as about;
//   - the body banks into a turn at a run, and dips forward as it sets off and back as it pulls up;
//   - a tail swings as a chain of springs: it lags a turn and swings past, and sways at rest;
//   - each paw tells where it comes down in a stride, for the dust it kicks up;
//   - the body lies along the ground under its paws, nose up a ramp or a flight of steps and down the other way.

import * as THREE from 'three';
import type { DazeTurns } from './daze';
import type { ThrownTurns } from './thrown';
import { type Ground, Stride } from './footIk';

/** How the beast is moving this frame, in its own terms. */
export interface BeastMove {
  /** Metres a second over the ground. */
  speed: number;
  /** How quickly the body is turning, radians a second, positive to its left. */
  turn: number;
  /** How quickly it is gaining speed, metres a second each second (negative pulling up). */
  speeding: number;
  /** How far to its left the druid looks of where the body faces, and how far up, in radians. */
  look: number;
  pitch: number;
  /** Whether it is on its feet: in the air or down, the body neither banks nor kicks up dust. */
  grounded: boolean;
  /** The ground under a point near the beast's own footing, to lie along; without it the beast stands level. */
  ground?: Ground | null;
  /** How a stun has it reel (daze.ts): the head hung and lolling, the body swaying. */
  daze?: DazeTurns | null;
  /** How a blow has it thrown (thrown.ts): the body tipped the way it flies. */
  thrown?: ThrownTurns | null;
}

/** How far the head turns to look, at most, and how the turn is shared from the shoulders up. */
const LOOK = { most: 1.1, pitchMost: 0.6, spine: 0.2, neck: 0.35, head: 0.45, pitchNeck: 0.4, pitchHead: 0.6 };
/** Banking into a turn: radians for each metre a second times radian a second of turn, and the most; dipping at a start or a stop. */
const BANK = { per: 0.018, most: 0.22, dip: 0.012, dipMost: 0.12, ease: 7 };
/**
 * The tail: swings a second at its root, slowing toward its tip, how quickly a swing dies away, how far it lags a
 * turn (radians of swing per radian a second), how far and how often it sways at rest, the most a link swings,
 * and how much of a link's swing the next one chases.
 */
const TAIL = { hz: 1.7, tipHz: 1.0, damping: 0.3, drag: 0.11, sway: 0.16, swayHz: 0.45, most: 0.7, follow: 0.85 };
/** The quickest turn and change of speed taken as real, radians a second and metres a second each second. */
const TURN_MOST = 10;
const SPEEDING_MOST = 40;
/** A paw has come down once lifted this far since it last came down, and within this of its rest, in metres. */
const PAW = { rise: 0.05, near: 0.07 };
/**
 * Lying along the ground: the most it tips nose up or down and rolls, radians, how much of a slope across it the body
 * rolls with (an animal keeps its back nearer level than the ground), the most it is raised or lowered to meet a step,
 * metres, and how quickly it follows, a second.
 */
const LIE = { pitchMost: 0.5, rollMost: 0.2, roll: 0.6, liftMost: 0.35, ease: 10 };

const up = new THREE.Vector3(0, 1, 0);
const side = new THREE.Vector3(), ahead = new THREE.Vector3(), at = new THREE.Vector3(), mid = new THREE.Vector3(), lifted = new THREE.Vector3();
const normal = new THREE.Vector3();
const turnQ = new THREE.Quaternion(), by = new THREE.Quaternion(), tilt = new THREE.Euler(0, 0, 0, 'YXZ');

interface Paw {
  bone: THREE.Object3D;
  /** How high it stands above the ground at rest, how far ahead of the middle of the body and how far to one side, metres. */
  rest: number;
  ahead: number;
  across: number;
  stride: Stride;
}

interface Link {
  bone: THREE.Object3D;
  swing: number;
  speed: number;
  hz: number;
}

export class BeastLife {
  /** Where a paw came down this frame, in the world. */
  readonly footfalls: THREE.Vector3[] = [];
  private readonly fallen: THREE.Vector3[];
  private bank = 0;
  private dip = 0;
  private time = Math.random() * 10;
  /** How the whole beast stands, untilted, and where. */
  private readonly baseTurn: THREE.Quaternion;
  private readonly basePlace: THREE.Vector3;
  /** How it lies along the ground now: nose up, rolled to its right, raised, in radians and metres. */
  private climb = 0;
  private roll = 0;
  private lift = 0;

  /** Finds what it can move on a beast standing as made: a head and neck, a tail, paws. Null if there is nothing. */
  static on(root: THREE.Object3D): BeastLife | null {
    root.updateMatrixWorld(true);
    const bone = (name: string): THREE.Object3D | null => root.getObjectByName(name) ?? null;
    const tail: THREE.Object3D[] = [];
    for (let i = 1; bone(`tail_0${i}`); i++) tail.push(bone(`tail_0${i}`)!);
    const centre = root.getWorldPosition(new THREE.Vector3());
    root.getWorldQuaternion(turnQ);
    ahead.set(0, 0, 1).applyQuaternion(turnQ).setY(0).normalize();
    side.crossVectors(up, ahead).normalize();
    const paws: Paw[] = [];
    for (const name of ['hand_l', 'hand_r', 'foot_l', 'foot_r']) {
      const b = bone(name);
      if (!b) continue;
      b.getWorldPosition(at).sub(centre);
      paws.push({ bone: b, rest: Math.max(0, at.y), ahead: at.dot(ahead), across: Math.abs(at.dot(side)), stride: new Stride(PAW.rise, PAW.near) });
    }
    const head = bone('Head'), neck = bone('neck_01'), spine = bone('spine_02');
    if (!head && !tail.length && !paws.length) return null;
    return new BeastLife(root, head, neck, spine, tail, paws);
  }

  private readonly tail: Link[];

  private constructor(
    private readonly root: THREE.Object3D,
    private readonly head: THREE.Object3D | null,
    private readonly neck: THREE.Object3D | null,
    private readonly spine: THREE.Object3D | null,
    tail: THREE.Object3D[],
    private readonly paws: Paw[],
  ) {
    this.tail = tail.map((bone, i) => ({ bone, swing: 0, speed: 0, hz: TAIL.hz + ((TAIL.tipHz - TAIL.hz) * i) / Math.max(1, tail.length - 1) }));
    this.fallen = paws.map(() => new THREE.Vector3());
    this.soles = paws.map((paw) => ({ bone: paw.bone, rest: paw.rest }));
    this.baseTurn = root.quaternion.clone();
    this.basePlace = root.position.clone();
    const mean = (list: Paw[], of: (p: Paw) => number): number => list.reduce((sum, p) => sum + of(p), 0) / Math.max(1, list.length);
    const fore = paws.filter((p) => p.bone.name.startsWith('hand')), hind = paws.filter((p) => p.bone.name.startsWith('foot'));
    this.fore = fore.length ? mean(fore, (p) => p.ahead) : 0;
    this.hind = hind.length ? mean(hind, (p) => p.ahead) : 0;
    this.across = Math.max(0.2, mean(paws, (p) => p.across));
  }

  /** How far ahead of the middle the fore paws stand, behind it the hind paws (negative), and to each side, metres. */
  readonly fore: number;
  readonly hind: number;
  readonly across: number;
  /** Each paw's bone and how high it stands above the ground as made: where the beast meets the ground. */
  readonly soles: ReadonlyArray<{ bone: THREE.Object3D; rest: number }>;

  /** Stands the beast upright again, for as long as nothing is laid over its clips (down, say). */
  rest(): void {
    this.bank = this.dip = this.climb = this.roll = this.lift = 0;
    this.root.quaternion.copy(this.baseTurn);
    this.root.position.copy(this.basePlace);
    this.footfalls.length = 0;
  }

  /** The tail's swing at each link, in radians, root first (for tests). */
  get swings(): number[] {
    return this.tail.map((l) => l.swing);
  }

  /** The bank into a turn now, radians, positive to the left. */
  get banked(): number {
    return this.bank;
  }

  /** How it lies along the ground now: nose up and rolled to its right in radians, raised in metres (for tests). */
  get lying(): { climb: number; roll: number; lift: number } {
    return { climb: this.climb, roll: this.roll, lift: this.lift };
  }

  /**
   * After the clips have posed the beast: turns what it moves by `turnBone`, a turn about the world's axes (the beast
   * puts each bone back before the next clips).
   */
  update(dt: number, move: BeastMove, turnBone: (bone: THREE.Object3D, turn: THREE.Quaternion) => void): void {
    this.footfalls.length = 0;
    if (dt <= 0) return;
    this.time += dt;
    // A beast seen again after a while out of sight has not spun round in a frame.
    const turn = clamp(move.turn, TURN_MOST), speeding = clamp(move.speeding, SPEEDING_MOST);
    move = { ...move, turn, speeding };

    // The whole beast banks from its feet into a turn at a run, and dips forward as it sets off and back as it pulls up.
    const ease = Math.min(1, dt * BANK.ease);
    const bankTo = move.grounded ? clamp(move.turn * move.speed * BANK.per, BANK.most) : 0;
    const dipTo = move.grounded ? clamp(move.speeding * BANK.dip, BANK.dipMost) : 0;
    this.bank += (bankTo - this.bank) * ease;
    this.dip += (dipTo - this.dip) * ease;
    this.lie(dt, move);
    // In its own frame: about its side line (x) nose down, about the way it faces (z) to its right; a left bank is a negative turn.
    const reel = move.daze && move.daze.amount > 0 ? move.daze : null, fly = move.thrown && move.thrown.amount > 0 ? move.thrown : null;
    const tipAhead = (reel ? reel.bodyAhead * 0.5 : 0) + (fly?.bodyAhead ?? 0), tipSide = (reel?.bodySide ?? 0) + (fly?.bodySide ?? 0);
    this.root.quaternion.copy(this.baseTurn).multiply(by.setFromEuler(tilt.set(this.dip - this.climb + tipAhead, 0, this.roll - this.bank + tipSide)));
    this.root.position.copy(this.basePlace);
    this.root.position.y += this.lift;

    this.root.updateWorldMatrix(true, true);
    this.root.getWorldQuaternion(turnQ);
    ahead.set(0, 0, 1).applyQuaternion(turnQ).setY(0).normalize();
    side.crossVectors(up, ahead).normalize();

    // The head to where the druid looks.
    const look = clamp(move.look, LOOK.most), pitch = clamp(move.pitch, LOOK.pitchMost);
    if (Math.abs(look) > 1e-3) {
      if (this.spine) turnBone(this.spine, by.setFromAxisAngle(up, look * LOOK.spine));
      if (this.neck) turnBone(this.neck, by.setFromAxisAngle(up, look * LOOK.neck));
      if (this.head) turnBone(this.head, by.setFromAxisAngle(up, look * LOOK.head));
    }
    if (Math.abs(pitch) > 1e-3) {
      // Turned about the side line of where the head now looks.
      side.applyAxisAngle(up, look);
      if (this.neck) turnBone(this.neck, by.setFromAxisAngle(side, -pitch * LOOK.pitchNeck));
      if (this.head) turnBone(this.head, by.setFromAxisAngle(side, -pitch * LOOK.pitchHead));
    }

    // Dazed: the head hangs and lolls round.
    if (reel) {
      side.crossVectors(up, ahead).normalize();
      for (const [bone, share] of [[this.neck, 0.4], [this.head, 0.6]] as const) {
        if (!bone) continue;
        turnBone(bone, by.setFromAxisAngle(side, reel.headPitch * share));
        turnBone(bone, by.setFromAxisAngle(ahead, reel.headTilt * share));
      }
    }

    this.swingTail(dt, move, turnBone);
    this.stride(move);
  }

  /** Each link chases the one before it, the first the pull of the turn: so a swing runs down the tail to its tip. */
  private swingTail(dt: number, move: BeastMove, turnBone: (bone: THREE.Object3D, turn: THREE.Quaternion) => void): void {
    if (!this.tail.length) return;
    const calm = Math.max(0, 1 - move.speed / 3);
    const sway = Math.sin(this.time * Math.PI * 2 * TAIL.swayHz) * TAIL.sway * calm;
    let lead = -move.turn * TAIL.drag + sway;
    for (const link of this.tail) {
      const w = 2 * Math.PI * link.hz, k = w * w, c = 2 * TAIL.damping * w;
      for (let left = dt; left > 1e-6; left -= 1 / 120) {
        const h = Math.min(left, 1 / 120);
        link.speed += (k * (lead - link.swing) - c * link.speed) * h;
        link.swing += link.speed * h;
      }
      if (Math.abs(link.swing) > TAIL.most) {
        link.swing = Math.sign(link.swing) * TAIL.most;
        link.speed *= 0.5;
      }
      turnBone(link.bone, by.setFromAxisAngle(up, link.swing));
      lead = link.swing * TAIL.follow;
    }
  }

  /**
   * Lies the body along the ground under its paws: tipped from the ground under its hind paws to that under its fore
   * paws, rolled a little with the ground from side to side, and raised or lowered to meet them (on a flight of steps
   * the middle of the body can be over a lower step than either end). Level in the air.
   */
  private lie(dt: number, move: BeastMove): void {
    let climbTo = 0, rollTo = 0, liftTo = 0;
    const ground = move.ground;
    if (ground && move.grounded && this.fore > this.hind) {
      // Where it stands and the way it faces, untilted.
      const parent = this.root.parent;
      parent?.updateWorldMatrix(true, false);
      mid.copy(this.basePlace);
      if (parent) parent.localToWorld(mid);
      if (parent) parent.getWorldQuaternion(turnQ).multiply(this.baseTurn);
      else turnQ.copy(this.baseTurn);
      ahead.set(0, 0, 1).applyQuaternion(turnQ).setY(0).normalize();
      side.crossVectors(up, ahead).normalize();
      const under = (along: number, across: number): number =>
        ground(mid.x + ahead.x * along + side.x * across, mid.z + ahead.z * along + side.z * across, mid.y, normal) ?? mid.y;
      const fore = under(this.fore, 0), hind = under(this.hind, 0);
      const span = this.fore - this.hind;
      climbTo = clamp(Math.atan2(fore - hind, span), LIE.pitchMost);
      // Left higher than right rolls it to its right.
      rollTo = clamp(Math.atan2(under(0, this.across) - under(0, -this.across), 2 * this.across) * LIE.roll, LIE.rollMost);
      // The body's line through both ends, at its middle.
      const slope = Math.tan(climbTo);
      liftTo = clamp((fore - this.fore * slope + hind - this.hind * slope) / 2 - mid.y, LIE.liftMost);
    }
    const ease = Math.min(1, dt * LIE.ease);
    this.climb += (climbTo - this.climb) * ease;
    this.roll += (rollTo - this.roll) * ease;
    this.lift += (liftTo - this.lift) * ease;
  }

  /** Where each paw comes down, on the ground the beast stands on: its height measured up from its own belly, tilted as it lies. */
  private stride(move: BeastMove): void {
    this.root.getWorldPosition(mid);
    lifted.set(0, 1, 0).applyQuaternion(this.root.getWorldQuaternion(turnQ));
    this.paws.forEach((paw, i) => {
      const high = paw.bone.getWorldPosition(at).sub(mid).dot(lifted) - paw.rest;
      if (paw.stride.step(high) && move.grounded) this.footfalls.push(this.fallen[i]!.copy(at).add(mid).addScaledVector(lifted, -(high + paw.rest)));
    });
  }
}

const clamp = (x: number, most: number): number => Math.max(-most, Math.min(most, x));
