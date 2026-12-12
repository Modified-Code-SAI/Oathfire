// Raising the right arm cleanly. The shared file's `victory` clip (used when a hero arrives on the menu stage,
// cheers, rides a rope lift, or calls down Sunhammer) raises the right arm overhead while internally twisting
// `upperarm_r` and slightly hyperextending and pronating `lowerarm_r`. That turns the inner elbow crease and palm
// outward and backward, flips the outer bracer to the front, and pinches the top of the arm under the shoulder.
//
// As the shared file is loaded, each raised key of `victory` rolls `upperarm_r` externally about its own bone axis
// so the front of the bicep and inner elbow face forward and slightly inward (matching natural overhead poses like
// `pose_shaman` and `emote_wave`), and re-solves `lowerarm_r` in that corrected parent frame so the forearm keeps
// its exact raised silhouette and wave motion with a natural forward/inward elbow bend and zero backwards twist.

import * as THREE from 'three';
import { atKeys } from './clipRig';

/**
 * How the raised right arm is oriented: the world direction (`+x` left/inward, `+y` up, `+z` ahead) that the inner
 * elbow crease and palm face when raised, and the range of `upperarm_r`'s world vertical component (`upY.y`) over
 * which the correction smoothly ramps from 0 (arm lowered) to 1 (arm raised).
 */
export const ARM_RAISE = {
  front: [0.35, 0, 0.94] as const,
  from: -0.5,
  full: 0.75,
} as const;

const CLIPS: ReadonlySet<string> = new Set(['victory']);
const Y = new THREE.Vector3(0, 1, 0);
const done = new WeakSet<THREE.AnimationClip>();

const smoothstep = (from: number, to: number, x: number): number => {
  const u = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return u * u * (3 - 2 * u);
};

/** Keeps consecutive quaternion keyframes in the same hemisphere so the mixer always interpolates the short way. */
const alignHemisphere = (q: THREE.Quaternion, values: Float32Array, index: number): void => {
  if (index <= 0) return;
  const prev = (index - 1) * 4;
  if (q.x * values[prev]! + q.y * values[prev + 1]! + q.z * values[prev + 2]! + q.w * values[prev + 3]! < 0) {
    q.set(-q.x, -q.y, -q.z, -q.w);
  }
};

/**
 * Fixes the right-arm raise of one clip (`victory` by default), changing it where it is, and hands it back. `rig` is
 * the skeleton the clip was made on, standing as it was made. A clip already fixed is left alone.
 */
export const raiseClean = <T extends THREE.AnimationClip>(clip: T, rig: THREE.Object3D, force = false): T => {
  if ((!force && !CLIPS.has(clip.name)) || done.has(clip)) return clip;
  const upper = rig.getObjectByName('upperarm_r');
  const lower = rig.getObjectByName('lowerarm_r');
  const upTrack = clip.tracks.find((t) => t.name === 'upperarm_r.quaternion');
  const loTrack = clip.tracks.find((t) => t.name === 'lowerarm_r.quaternion');
  if (!upper || !lower || !upTrack || !loTrack) return clip;
  done.add(clip);

  const want = new THREE.Vector3(...ARM_RAISE.front).normalize();
  const qUpW = new THREE.Quaternion();
  const qLoW = new THREE.Quaternion();
  const upY = new THREE.Vector3();
  const upZ = new THREE.Vector3();
  const cur = new THREE.Vector3();
  const goal = new THREE.Vector3();
  const cross = new THREE.Vector3();
  const qKey = new THREE.Quaternion();
  const qRoll = new THREE.Quaternion();

  // Pass 1: roll `upperarm_r` about its own +Y bone axis as the arm rises so its front (+Z) faces forward/inward.
  const upVals = new Float32Array(upTrack.values);
  atKeys(clip, rig, upTrack.times, (i) => {
    upper.getWorldQuaternion(qUpW);
    upY.set(0, 1, 0).applyQuaternion(qUpW).normalize();
    upZ.set(0, 0, 1).applyQuaternion(qUpW).normalize();
    const lift = smoothstep(ARM_RAISE.from, ARM_RAISE.full, upY.y);
    let roll = 0;
    if (lift > 0) {
      cur.copy(upZ).addScaledVector(upY, -upZ.dot(upY));
      goal.copy(want).addScaledVector(upY, -want.dot(upY));
      if (cur.lengthSq() > 1e-6 && goal.lengthSq() > 1e-6) {
        cur.normalize();
        goal.normalize();
        roll = Math.atan2(cross.crossVectors(cur, goal).dot(upY), cur.dot(goal)) * lift;
      }
    }
    qKey.fromArray(upTrack.values, i * 4).multiply(qRoll.setFromAxisAngle(Y, roll)).normalize();
    alignHemisphere(qKey, upVals, i);
    qKey.toArray(upVals, i * 4);
  });

  // Record each forearm key's original world direction and arm elevation before writing the rolled upper arm.
  const origLoY: THREE.Vector3[] = [];
  const origLift: number[] = [];
  atKeys(clip, rig, loTrack.times, () => {
    upper.getWorldQuaternion(qUpW);
    lower.getWorldQuaternion(qLoW);
    upY.set(0, 1, 0).applyQuaternion(qUpW).normalize();
    origLift.push(smoothstep(ARM_RAISE.from, ARM_RAISE.full, upY.y));
    origLoY.push(new THREE.Vector3(0, 1, 0).applyQuaternion(qLoW).normalize());
  });

  upTrack.values.set(upVals);

  // Pass 2: re-solve `lowerarm_r` in the corrected `upperarm_r` frame via a zero-twist swing to the original world
  // forearm line, preserving the arm's raised silhouette while removing backwards elbow bend and pronation.
  const loVals = new Float32Array(loTrack.values);
  const invUpW = new THREE.Quaternion();
  const targetLocal = new THREE.Vector3();
  const cleanQ = new THREE.Quaternion();
  atKeys(clip, rig, loTrack.times, (i) => {
    const lift = origLift[i]!;
    qKey.fromArray(loTrack.values, i * 4);
    if (lift > 0) {
      upper.getWorldQuaternion(qUpW);
      invUpW.copy(qUpW).invert();
      targetLocal.copy(origLoY[i]!).applyQuaternion(invUpW).normalize();
      cleanQ.setFromUnitVectors(Y, targetLocal);
      qKey.slerp(cleanQ, lift).normalize();
    }
    alignHemisphere(qKey, loVals, i);
    qKey.toArray(loVals, i * 4);
  });
  loTrack.values.set(loVals);
  return clip;
};

/** Fixes the right-arm raise clips of the shared file. */
export const raiseAllClean = <T extends { scene: THREE.Object3D; animations: THREE.AnimationClip[] }>(file: T): T => {
  for (const clip of file.animations) raiseClean(clip, file.scene);
  return file;
};
