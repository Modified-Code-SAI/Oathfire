// Moves made for the heroes in code, on the shared skeleton: a thrown axe, a knife flicked from either hand,
// a weapon swung down across the body and back again.
//
// Each move is a handful of poses. A pose says where things point, in the body's own space (+x to its left,
// +y up, +z ahead): which way the spine turns and bends, where each upper arm and forearm points, and where
// the weapon in the hand points. Anything a pose leaves out stays as the hero stands at rest with weapon in
// hand. The poses are laid on a copy of the hero's skeleton, read back as bone turns, and eased between at
// thirty frames a second into an ordinary clip, which the body plays over its chest and arms like any other.

import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

/** A direction in the body's own space: x to its left, y up, z ahead. It need not be of length one. */
export type Dir = readonly [number, number, number];

export interface Pose {
  /** The spine turned about the up axis, to the left for positive, in radians, spread from the waist to the chest. */
  twist?: number;
  /** The spine bent forward (positive) or back, in radians. */
  bend?: number;
  /** The spine leaned to the left (positive) or right, in radians. */
  tilt?: number;
  /** Where the right upper arm points (shoulder to elbow), and the right forearm (elbow to wrist). */
  armR?: readonly [Dir, Dir];
  armL?: readonly [Dir, Dir];
  /** Where the weapon in the right hand points, from the grip along the haft. */
  gripR?: Dir;
  /** The head turned left (positive) and nodded down (positive), in radians, on top of the spine. */
  look?: readonly [number, number];
}

/** How a stretch between two poses is timed: speeding up into the next pose, slowing into it, or both. */
export type Ease = 'in' | 'out' | 'inOut';

export interface Key {
  /** Seconds from the start of the move. */
  at: number;
  pose: Pose;
  /** How the stretch that ends at this pose is timed. `inOut` if left out. */
  ease?: Ease;
}

export interface Move {
  /** Keys in order of time. The first is at 0 and the last is the move's length; both are usually the rest pose. */
  keys: readonly Key[];
}

const AHEAD: Dir = [0, 0, 1];

/** The moves, by name. Every one starts and ends at rest, so it can be laid over anything and let go. */
export const MOVES: Readonly<Record<string, Move>> = {
  /** An axe hurled overhand: drawn back behind the head, whipped forward with the whole body, followed through. */
  throw_over: {
    keys: [
      { at: 0, pose: {} },
      {
        at: 0.08,
        ease: 'out',
        pose: { twist: -0.5, bend: -0.12, armR: [[-0.85, 0.4, -0.35], [-0.1, 0.8, -0.6]], gripR: [0.1, 0.15, -1], armL: [[0.35, 0.1, 0.93], [0, 0.25, 1]], look: [0.3, 0] },
      },
      {
        at: 0.15,
        ease: 'in',
        pose: { twist: 0.25, bend: 0.2, armR: [[-0.35, 0.45, 0.82], [-0.1, 0.25, 0.96]], gripR: [0, 0.5, 0.86], armL: [[0.6, -0.5, -0.2], [0.4, -0.6, 0.4]], look: [-0.2, 0] },
      },
      {
        at: 0.26,
        ease: 'out',
        pose: { twist: 0.42, bend: 0.3, armR: [[0.1, -0.35, 0.93], [0.45, -0.6, 0.66]], gripR: [0.5, -0.7, 0.5], armL: [[0.55, -0.75, -0.3], [0.3, -0.9, 0.2]], look: [-0.35, -0.1] },
      },
      { at: 0.56, pose: {} },
    ],
  },
  /** A knife flicked from beside the right ear, quick and short. */
  flick_r: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.05, ease: 'out', pose: { twist: -0.25, armR: [[-0.75, 0.25, -0.2], [-0.25, 0.9, -0.2]], gripR: [0, 1, -0.4] } },
      { at: 0.1, ease: 'in', pose: { twist: 0.18, bend: 0.1, armR: [[-0.3, 0.3, 0.9], [-0.05, 0.08, 1]], gripR: AHEAD } },
      { at: 0.17, ease: 'out', pose: { twist: 0.25, bend: 0.12, armR: [[-0.1, 0, 1], [0.25, -0.35, 0.9]], gripR: [0.3, -0.4, 0.85] } },
      { at: 0.36, pose: {} },
    ],
  },
  /** The same from the left hand. */
  flick_l: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.05, ease: 'out', pose: { twist: 0.25, armL: [[0.75, 0.25, -0.2], [0.25, 0.9, -0.2]] } },
      { at: 0.1, ease: 'in', pose: { twist: -0.18, bend: 0.1, armL: [[0.3, 0.3, 0.9], [0.05, 0.08, 1]] } },
      { at: 0.17, ease: 'out', pose: { twist: -0.25, bend: 0.12, armL: [[0.1, 0, 1], [-0.25, -0.35, 0.9]] } },
      { at: 0.36, pose: {} },
    ],
  },
  /** A weapon brought down from over the right shoulder, across the body to the left hip. */
  swing_down: {
    keys: [
      { at: 0, pose: {} },
      {
        at: 0.08,
        ease: 'out',
        pose: { twist: -0.45, bend: -0.1, armR: [[-0.6, 0.75, -0.25], [-0.1, 0.9, -0.35]], gripR: [0.1, 0.6, -0.8], armL: [[0.3, -0.75, 0.45], [0.15, -0.1, 1]], look: [0.25, 0] },
      },
      {
        at: 0.16,
        ease: 'in',
        pose: { twist: 0.2, bend: 0.25, armR: [[-0.2, 0.3, 0.93], [0.1, -0.1, 1]], gripR: [0.2, -0.35, 0.9], armL: [[0.5, -0.6, -0.1], [0.3, -0.7, 0.3]], look: [-0.15, 0.1] },
      },
      {
        at: 0.27,
        ease: 'out',
        pose: { twist: 0.45, bend: 0.35, armR: [[0.25, -0.45, 0.85], [0.6, -0.6, 0.5]], gripR: [0.7, -0.6, 0.3], armL: [[0.5, -0.8, -0.3], [0.3, -0.9, 0.2]], look: [-0.3, 0.15] },
      },
      { at: 0.56, pose: {} },
    ],
  },
  /** A backhand: wound across to the left, swept out flat to the right. */
  swing_back: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.08, ease: 'out', pose: { twist: 0.45, armR: [[0.35, 0.2, 0.9], [0.85, 0.3, 0.3]], gripR: [0.8, 0.5, -0.2], armL: [[0.6, -0.6, -0.2], [0.3, -0.8, 0.3]], look: [-0.25, 0] } },
      { at: 0.16, ease: 'in', pose: { twist: -0.15, bend: 0.15, armR: [[-0.25, 0.15, 0.95], [-0.3, 0.05, 0.95]], gripR: [-0.3, 0.1, 0.95], armL: [[0.6, -0.5, 0.1], [0.3, -0.6, 0.6]], look: [0.1, 0] } },
      { at: 0.27, ease: 'out', pose: { twist: -0.45, bend: 0.15, armR: [[-0.8, 0, 0.6], [-0.9, -0.1, 0.2]], gripR: [-0.9, 0.1, -0.3], armL: [[0.5, -0.7, 0.3], [0.2, -0.6, 0.7]], look: [0.3, 0] } },
      { at: 0.56, pose: {} },
    ],
  },
};

/** The bones a move turns, waist up. The legs carry on with whatever they were doing. */
const UPPER = ['spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r'];
/** How the spine's turn, bend and lean are shared between its three bones. */
const SPINE: ReadonlyArray<readonly [string, number]> = [['spine_01', 0.3], ['spine_02', 0.35], ['spine_03', 0.35]];

const FPS = 30;

const easeOf = (ease: Ease, t: number): number => {
  if (ease === 'in') return t * t;
  if (ease === 'out') return 1 - (1 - t) * (1 - t);
  return t * t * (3 - 2 * t);
};

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

/** Turns a bone by `turn`, given about the body's own axes, whatever pose it is in. */
const turnBone = (bone: THREE.Object3D, turn: THREE.Quaternion): void => {
  bone.parent!.getWorldQuaternion(q1);
  bone.quaternion.premultiply(q2.copy(q1).invert().multiply(turn).multiply(q1));
  bone.updateMatrixWorld(true);
};

/** Turns `bone` the least it takes for the line from it to `toward` (a bone further down the limb) to point along `dir`. */
const point = (bone: THREE.Object3D, toward: THREE.Object3D, dir: Dir): void => {
  const from = bone.getWorldPosition(v1), to = toward.getWorldPosition(v2);
  const now = to.sub(from).normalize();
  turnBone(bone, q3.setFromUnitVectors(now, v3.set(dir[0], dir[1], dir[2]).normalize()));
};

/** Sets every bone a clip moves to where the clip has it at `time`. */
const sample = (scene: THREE.Object3D, clip: THREE.AnimationClip, time: number): void => {
  for (const track of clip.tracks) {
    const [name, property] = track.name.split('.') as [string, string];
    const node = scene.getObjectByName(name);
    if (!node) continue;
    const sampler = (track as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant();
    const value = sampler.evaluate(Math.min(time, clip.duration)) as ArrayLike<number>;
    if (property === 'quaternion') node.quaternion.fromArray(value as number[]);
    else if (property === 'position') node.position.fromArray(value as number[]);
  }
};

/** Lays a pose on the skeleton, which stands at rest when this is called. */
const lay = (scene: THREE.Object3D, pose: Pose, haft: THREE.Vector3 | null, shield: boolean): void => {
  const bone = (name: string): THREE.Object3D | undefined => scene.getObjectByName(name);
  scene.updateMatrixWorld(true);
  for (const [name, share] of SPINE) {
    const b = bone(name);
    if (!b) continue;
    if (pose.twist) turnBone(b, q3.setFromAxisAngle(Y, pose.twist * share));
    if (pose.bend) turnBone(b, q3.setFromAxisAngle(X, pose.bend * share));
    if (pose.tilt) turnBone(b, q3.setFromAxisAngle(Z, -pose.tilt * share));
  }
  for (const [arm, side] of [[pose.armR, 'r'], [pose.armL, 'l']] as const) {
    // A shield arm keeps its shield up in front, whatever the free hand would have done.
    if (!arm || (side === 'l' && shield)) continue;
    const upper = bone(`upperarm_${side}`), lower = bone(`lowerarm_${side}`), hand = bone(`hand_${side}`);
    if (!upper || !lower || !hand) continue;
    point(upper, lower, arm[0]);
    point(lower, hand, arm[1]);
  }
  const hand = bone('hand_r');
  if (pose.gripR && hand && haft) {
    // The haft runs along the hand's own `haft` line; turn the hand until that line points where the pose asks.
    const now = v1.copy(haft).applyQuaternion(hand.getWorldQuaternion(q1)).normalize();
    turnBone(hand, q3.setFromUnitVectors(now, v2.set(...pose.gripR).normalize()));
  }
  const neck = bone('neck_01');
  if (pose.look && neck) {
    if (pose.look[0]) turnBone(neck, q3.setFromAxisAngle(Y, pose.look[0]));
    if (pose.look[1]) turnBone(neck, q3.setFromAxisAngle(X, pose.look[1]));
  }
};

/**
 * Makes a move into a clip for one body. `rest` names the clips that make the rest pose, later ones laid over
 * earlier ones: the standing pose, then the hold of the weapon in the hand and of a shield on the arm.
 */
export const buildMove = (name: string, move: Move, body: GLTF, clips: GLTF, rest: readonly string[]): THREE.AnimationClip => {
  const scene = cloneSkinned(body.scene);
  scene.position.set(0, 0, 0);
  scene.quaternion.identity();
  for (const clipName of rest) {
    const clip = clips.animations.find((c) => c.name === clipName);
    if (clip) sample(scene, clip, 0);
  }
  scene.updateMatrixWorld(true);
  const bones = UPPER.map((n) => scene.getObjectByName(n)).filter((b): b is THREE.Object3D => !!b);
  const restTurns = bones.map((b) => b.quaternion.clone());
  // The weapon hangs from a place in the palm, with its haft along that place's own up.
  const attach = scene.getObjectByName('hand_r_attach'), hand = scene.getObjectByName('hand_r');
  let haft: THREE.Vector3 | null = null;
  if (attach && hand) {
    const along = new THREE.Vector3(0, 1, 0).applyQuaternion(attach.getWorldQuaternion(new THREE.Quaternion()));
    haft = along.applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
  }

  const shield = rest.includes('hold_shield');
  // Each key's pose, read back as each bone's own turn.
  const keyed = move.keys.map((key) => {
    bones.forEach((b, i) => b.quaternion.copy(restTurns[i]!));
    lay(scene, key.pose, haft, shield);
    return bones.map((b) => b.quaternion.clone());
  });

  // Thirty frames a second, and a frame at every key as well, so that each pose is reached exactly.
  const last = move.keys.at(-1)!.at;
  const steps = new Set<number>(move.keys.map((key) => key.at));
  for (let f = 0; f / FPS < last; f++) steps.add(f / FPS);
  const times = Float32Array.from([...steps].sort((a, b) => a - b).filter((t, i, all) => i === 0 || t - all[i - 1]! > 1e-4));
  const frames = times.length;
  const values = bones.map(() => new Float32Array(frames * 4));
  const q = new THREE.Quaternion();
  for (let f = 0; f < frames; f++) {
    const t = times[f]!;
    let k = 1;
    while (k < move.keys.length - 1 && move.keys[k]!.at < t) k++;
    const a = move.keys[k - 1]!, b = move.keys[k]!;
    const span = Math.max(1e-6, b.at - a.at);
    const share = easeOf(b.ease ?? 'inOut', Math.max(0, Math.min(1, (t - a.at) / span)));
    bones.forEach((_, i) => {
      q.copy(keyed[k - 1]![i]!).slerp(keyed[k]![i]!, share);
      q.toArray(values[i]!, f * 4);
    });
  }
  const tracks = bones.map((b, i) => new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, times, values[i]!));
  return new THREE.AnimationClip(name, last, tracks);
};

/** Clips already made, for each body and each way of standing, so a body seen twice is not made twice. */
const made = new WeakMap<GLTF, Map<string, THREE.AnimationClip[]>>();

/** Every move as a clip for this body, standing at rest as `rest` says. */
export const movesFor = (body: GLTF, clips: GLTF, rest: readonly string[]): THREE.AnimationClip[] => {
  let byRest = made.get(body);
  if (!byRest) made.set(body, (byRest = new Map()));
  const key = rest.join('+');
  let list = byRest.get(key);
  if (!list) byRest.set(key, (list = Object.entries(MOVES).map(([name, move]) => buildMove(name, move, body, clips, rest))));
  return list;
};
