// Moves made for the heroes in code, on the shared skeleton: a thrown axe, a knife flicked from either hand,
// a weapon swung down across the body and back again, and the emotes (emoteMoves.ts), which move the legs too.
//
// Each move is a handful of poses. A pose says where things point, in the body's own space (+x to its left,
// +y up, +z ahead): which way the spine turns and bends, where each upper arm and forearm points, where the
// weapon in the hand points, and for a move of the whole body where each thigh and shin points and how the hips
// are moved. Anything a pose leaves out stays as the hero stands at rest with weapon in hand. The poses are laid
// on a copy of the hero's skeleton, read back as bone turns, and eased between at thirty frames a second into an
// ordinary clip, which the body plays over its chest and arms like any other, or over the whole of it.
//
// A pose that bends the knees keeps the feet flat and the lower foot on the ground: the hips come down by as
// much as the bent legs drew the feet up.

import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { HERO_IDS, type HeroId } from '../../sim/data';
import { CALL_MOVES } from './callMoves';
import { CAST_MOVE_KEYS } from './castMoves';
import { EMOTE_MOVES } from './emoteMoves';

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
  /** Where the right thigh points (hip to knee), and the shin (knee to ankle). The foot stays flat. A move of the whole body only. */
  legR?: readonly [Dir, Dir];
  legL?: readonly [Dir, Dir];
  /** The hips moved by so much, in metres (x to the left, y up, z ahead), after they come down to keep the feet on the ground. */
  hips?: Dir;
}

/** How a stretch between two poses is timed: speeding up into the next pose, slowing into it, or both. */
type Ease = 'in' | 'out' | 'inOut';

interface Key {
  /** Seconds from the start of the move. */
  at: number;
  pose: Pose;
  /** How the stretch that ends at this pose is timed. `inOut` if left out. */
  ease?: Ease;
}

export interface Move {
  /** Keys in order of time. The first is at 0 and the last is the move's length; both are usually the rest pose. */
  keys: readonly Key[];
  /** True for a move of the whole body, legs and hips too, played over everything the body was doing: an emote. */
  whole?: boolean;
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
  /** A knife flicked cleanly at chest/torso height from the right hand. */
  flick_r: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.05, ease: 'out', pose: { twist: -0.26, bend: 0.05, armR: [[-0.85, -0.05, 0.4], [-0.1, 0.32, 0.94]], gripR: [0, 0.35, 0.94] } },
      { at: 0.11, ease: 'in', pose: { twist: 0.2, bend: 0.08, armR: [[-0.25, 0.08, 0.96], [-0.04, 0.06, 1]], gripR: AHEAD } },
      { at: 0.2, ease: 'out', pose: { twist: 0.28, bend: 0.08, armR: [[0.14, 0.02, 0.98], [0.34, -0.04, 0.94]], gripR: [0.25, -0.05, 0.96] } },
      { at: 0.38, pose: {} },
    ],
  },
  /** The same torso-level flick from the left hand. */
  flick_l: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.05, ease: 'out', pose: { twist: 0.26, bend: 0.05, armL: [[0.85, -0.05, 0.4], [0.1, 0.32, 0.94]] } },
      { at: 0.11, ease: 'in', pose: { twist: -0.2, bend: 0.08, armL: [[0.25, 0.08, 0.96], [0.04, 0.06, 1]] } },
      { at: 0.2, ease: 'out', pose: { twist: -0.28, bend: 0.08, armL: [[-0.14, 0.02, 0.98], [-0.34, -0.04, 0.94]] } },
      { at: 0.38, pose: {} },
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
/** The bones a move of the whole body turns besides: the hips and the legs, which carry the body's weight. */
const LOWER = ['pelvis', 'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r'];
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

/** How the feet stand at rest: each foot's turn in the world (right, then left), and how high the lower ankle is. */
interface Ground {
  flat: THREE.Quaternion[];
  low: number;
}

/** Lays a pose on the skeleton, which stands at rest when this is called. `ground` is given for a move of the whole body. */
const lay = (scene: THREE.Object3D, pose: Pose, haft: THREE.Vector3 | null, shield: boolean, ground: Ground | null): void => {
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
  if (!ground || (!pose.legR && !pose.legL && !pose.hips)) return;
  for (const [leg, side] of [[pose.legR, 'r'], [pose.legL, 'l']] as const) {
    if (!leg) continue;
    const thigh = bone(`thigh_${side}`), calf = bone(`calf_${side}`), foot = bone(`foot_${side}`);
    if (!thigh || !calf || !foot) continue;
    point(thigh, calf, leg[0]);
    point(calf, foot, leg[1]);
    // The foot stays as flat as it stood, whatever the knee did.
    foot.parent!.getWorldQuaternion(q1);
    foot.quaternion.copy(q1.invert().multiply(ground.flat[side === 'r' ? 0 : 1]!));
    foot.updateMatrixWorld(true);
  }
  // The hips come down until the lower foot is back on the ground, then move as the pose says.
  const pelvis = bone('pelvis');
  if (!pelvis?.parent) return;
  let low = Infinity;
  for (const name of ['foot_l', 'foot_r']) {
    const foot = bone(name);
    if (foot) low = Math.min(low, foot.getWorldPosition(v1).y);
  }
  const at = pelvis.getWorldPosition(v2);
  if (low < Infinity) at.y -= low - ground.low;
  if (pose.hips) at.add(v3.set(pose.hips[0], pose.hips[1], pose.hips[2]));
  pelvis.position.copy(pelvis.parent.worldToLocal(at));
  pelvis.updateMatrixWorld(true);
};

/** A copy of a body's skeleton standing at rest, to lay poses on, and how it stands. */
interface Rig {
  scene: THREE.Object3D;
  /** The line along the haft of a weapon in the right hand, in the hand's own space. */
  haft: THREE.Vector3 | null;
  shield: boolean;
  ground: Ground;
  /** Each bone a move may turn, with its turn at rest. */
  rest: Array<[THREE.Object3D, THREE.Quaternion]>;
  pelvis: THREE.Object3D | undefined;
  /** Where the hips are at rest, in their parent's space. */
  hips: THREE.Vector3;
}

/** Stands a copy of the body at rest: `rest` names the clips that make the rest pose, later ones laid over earlier ones. */
const rigOf = (body: GLTF, clips: GLTF, rest: readonly string[]): Rig => {
  const scene = cloneSkinned(body.scene);
  scene.position.set(0, 0, 0);
  scene.quaternion.identity();
  for (const clipName of rest) {
    const clip = clips.animations.find((c) => c.name === clipName);
    if (clip) sample(scene, clip, 0);
  }
  scene.updateMatrixWorld(true);
  // The weapon hangs from a place in the palm, with its haft along that place's own up.
  const attach = scene.getObjectByName('hand_r_attach'), hand = scene.getObjectByName('hand_r');
  let haft: THREE.Vector3 | null = null;
  if (attach && hand) {
    const along = new THREE.Vector3(0, 1, 0).applyQuaternion(attach.getWorldQuaternion(new THREE.Quaternion()));
    haft = along.applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
  }
  const ground: Ground = { flat: [], low: Infinity };
  for (const name of ['foot_r', 'foot_l']) {
    const foot = scene.getObjectByName(name);
    ground.flat.push(foot ? foot.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion());
    if (foot) ground.low = Math.min(ground.low, foot.getWorldPosition(v1).y);
  }
  const turned = [...UPPER, ...LOWER].map((n) => scene.getObjectByName(n)).filter((b): b is THREE.Object3D => !!b);
  const pelvis = scene.getObjectByName('pelvis');
  return {
    scene,
    haft,
    shield: rest.includes('hold_shield'),
    ground,
    rest: turned.map((b) => [b, b.quaternion.clone()]),
    pelvis,
    hips: pelvis ? pelvis.position.clone() : new THREE.Vector3(),
  };
};

/** Puts the copy back as it stands at rest. */
const stand = (rig: Rig): void => {
  for (const [bone, turn] of rig.rest) bone.quaternion.copy(turn);
  rig.pelvis?.position.copy(rig.hips);
  rig.scene.updateMatrixWorld(true);
};

/**
 * Makes a move into a clip for one body. `rest` names the clips that make the rest pose, later ones laid over
 * earlier ones: the standing pose, then the hold of the weapon in the hand and of a shield on the arm. `stride`
 * is how much longer this body's legs are than those the shared clips were made for: the body scales the hips'
 * travel in every clip by it, so the hips' travel in a move made for this very body is given back divided by it.
 */
export const buildMove = (name: string, move: Move, body: GLTF, clips: GLTF, rest: readonly string[], stride = 1, rig = rigOf(body, clips, rest)): THREE.AnimationClip => {
  const names = move.whole ? [...UPPER, ...LOWER] : UPPER;
  const bones = names.map((n) => rig.scene.getObjectByName(n)).filter((b): b is THREE.Object3D => !!b);
  const pelvis = move.whole ? rig.pelvis : undefined;

  // Each key's pose, read back as each bone's own turn, and where the hips are.
  const keyed = move.keys.map((key) => {
    stand(rig);
    lay(rig.scene, key.pose, rig.haft, rig.shield, move.whole ? rig.ground : null);
    return { turns: bones.map((b) => b.quaternion.clone()), hips: pelvis ? pelvis.position.clone() : null };
  });
  stand(rig);

  // Thirty frames a second, and a frame at every key as well, so that each pose is reached exactly.
  const last = move.keys.at(-1)!.at;
  const steps = new Set<number>(move.keys.map((key) => key.at));
  for (let f = 0; f / FPS < last; f++) steps.add(f / FPS);
  const times = Float32Array.from([...steps].sort((a, b) => a - b).filter((t, i, all) => i === 0 || t - all[i - 1]! > 1e-4));
  const frames = times.length;
  const values = bones.map(() => new Float32Array(frames * 4));
  const hips = pelvis ? new Float32Array(frames * 3) : null;
  const q = new THREE.Quaternion(), p = new THREE.Vector3();
  for (let f = 0; f < frames; f++) {
    const t = times[f]!;
    let k = 1;
    while (k < move.keys.length - 1 && move.keys[k]!.at < t) k++;
    const a = move.keys[k - 1]!, b = move.keys[k]!;
    const span = Math.max(1e-6, b.at - a.at);
    const share = easeOf(b.ease ?? 'inOut', Math.max(0, Math.min(1, (t - a.at) / span)));
    bones.forEach((_, i) => {
      q.copy(keyed[k - 1]!.turns[i]!).slerp(keyed[k]!.turns[i]!, share);
      q.toArray(values[i]!, f * 4);
    });
    if (hips) {
      p.copy(keyed[k - 1]!.hips!).lerp(keyed[k]!.hips!, share).sub(rig.hips).divideScalar(stride).add(rig.hips);
      p.toArray(hips, f * 3);
    }
  }
  const tracks: THREE.KeyframeTrack[] = bones.map((b, i) => new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, times, values[i]!));
  if (hips && pelvis) tracks.push(new THREE.VectorKeyframeTrack(`${pelvis.name}.position`, times, hips));
  return new THREE.AnimationClip(name, last, tracks);
};

/** Clips already made, for each body and each way of standing, so a body seen twice is not made twice. */
const made = new WeakMap<GLTF, Map<string, THREE.AnimationClip[]>>();

/**
 * Every move as a clip for this body, standing at rest as `rest` says. A hero's body (`hero` given) has the
 * emotes too (those every hero has, and that hero's own gesture and victory pose) and the moves of the abilities
 * (castMoves.ts); a raised skeleton has none.
 */
export const movesFor = (body: GLTF, clips: GLTF, rest: readonly string[], stride = 1, hero?: HeroId): THREE.AnimationClip[] => {
  let byRest = made.get(body);
  if (!byRest) made.set(body, (byRest = new Map()));
  const key = `${rest.join('+')}:${hero ?? ''}`;
  let list = byRest.get(key);
  if (!list) {
    const rig = rigOf(body, clips, rest);
    const wanted = Object.entries(MOVES);
    if (hero) for (const [name, move] of Object.entries(EMOTE_MOVES)) if (emoteOf(name, hero)) wanted.push([name, move]);
    if (hero) wanted.push(...Object.entries(CAST_MOVE_KEYS));
    if (hero) wanted.push(...Object.entries(CALL_MOVES));
    list = wanted.map(([name, move]) => buildMove(name, move, body, clips, rest, stride, rig));
    byRest.set(key, list);
  }
  return list;
};

/** True for an emote move this hero has: one every hero has, or their own. */
const emoteOf = (name: string, hero: HeroId): boolean => {
  const owner = /^(?:emote|pose)_(\w+)$/.exec(name)?.[1];
  return !owner || !(HERO_IDS as readonly string[]).includes(owner) || owner === hero;
};
