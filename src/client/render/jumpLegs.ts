// Keeping the knees clean in mid-air. The shared file's `jump` and `fall` clips splay the thighs sharply outward
// (up to 57 degrees sideways) while twisting the shins 60–80 degrees about their own length and flexing the knees
// past 130 degrees inward across the centerline. On robed heroes that distortion is mostly hidden, but on fitted
// armor and kneepads like the Rogue it twists the knee sideways and pushes the upper shin out of shape.
//
// As the shared file is loaded, each key of `jump` and `fall` brings both thighs back into a clean forward-facing
// athletic stance (preserving each leg's lift and lead/trail asymmetry while capping sideways splay and axial roll)
// and re-solves `calf_l` and `calf_r` as pure anatomical hinges about the knee's side-to-side line (+X) within a
// natural flexion limit so the knees bend cleanly backward with zero sideways twist.

import * as THREE from 'three';
import { atKeys } from './clipRig';

/**
 * Tuning bounds for mid-air leg cleanup:
 * - `maxOutward` / `maxInward`: caps on the thigh's world lateral component (`±x`).
 * - `maxY`: keeps the thigh from tucking above horizontal into the waist/belt.
 * - `bendScale` / `minBend` / `maxBend`: remaps raw knee flexion into a natural athletic range (radians).
 */
export const JUMP_LEGS = {
  maxOutward: 0.16,
  maxInward: 0.04,
  maxY: -0.25,
  bendScale: 0.62,
  minBend: THREE.MathUtils.degToRad(10),
  maxBend: THREE.MathUtils.degToRad(72),
} as const;

const CLIPS: ReadonlySet<string> = new Set(['jump', 'fall']);
const SIDES = ['l', 'r'] as const;
const X_AXIS = new THREE.Vector3(1, 0, 0);
const done = new WeakSet<THREE.AnimationClip>();

/** Keeps consecutive quaternion keyframes in the same hemisphere so the mixer always interpolates the short way. */
const alignHemisphere = (q: THREE.Quaternion, values: Float32Array, index: number): void => {
  if (index <= 0) return;
  const prev = (index - 1) * 4;
  if (q.x * values[prev]! + q.y * values[prev + 1]! + q.z * values[prev + 2]! + q.w * values[prev + 3]! < 0) {
    q.set(-q.x, -q.y, -q.z, -q.w);
  }
};

/**
 * Cleans the thigh and knee tracks of one mid-air clip (`jump` or `fall` by default), changing it in place, and
 * hands it back. `rig` is the skeleton the clip was made on, standing as it was made.
 */
export const fixJumpLegs = <T extends THREE.AnimationClip>(clip: T, rig: THREE.Object3D, force = false): T => {
  if ((!force && !CLIPS.has(clip.name)) || done.has(clip)) return clip;
  const pelvis = rig.getObjectByName('pelvis');
  if (!pelvis) return clip;
  done.add(clip);

  const qPelvisW = new THREE.Quaternion();
  const invPelvisW = new THREE.Quaternion();
  const qThW = new THREE.Quaternion();
  const qCaW = new THREE.Quaternion();
  const qLocal = new THREE.Quaternion();
  const dTh = new THREE.Vector3();
  const dCa = new THREE.Vector3();
  const xAxis = new THREE.Vector3();
  const zAxis = new THREE.Vector3();
  const basis = new THREE.Matrix4();

  for (const side of SIDES) {
    const thigh = rig.getObjectByName(`thigh_${side}`);
    const calf = rig.getObjectByName(`calf_${side}`);
    const thTrack = clip.tracks.find((t) => t.name === `thigh_${side}.quaternion`);
    const caTrack = clip.tracks.find((t) => t.name === `calf_${side}.quaternion`);
    if (!thigh || !calf || !thTrack || !caTrack) continue;

    // Sample the original clip's raw knee bend angle at each calf keyframe before modifying the thigh.
    const rawBends: number[] = [];
    atKeys(clip, rig, caTrack.times, () => {
      thigh.getWorldQuaternion(qThW);
      calf.getWorldQuaternion(qCaW);
      dTh.set(0, 1, 0).applyQuaternion(qThW).normalize();
      dCa.set(0, 1, 0).applyQuaternion(qCaW).normalize();
      rawBends.push(Math.acos(THREE.MathUtils.clamp(dTh.dot(dCa), -1, 1)));
    });

    // Pass 1: clean the thigh direction and remove sideways axial roll so the knee hinge axis (+X) stays level.
    const thVals = new Float32Array(thTrack.values);
    const minX = side === 'l' ? -JUMP_LEGS.maxInward : -JUMP_LEGS.maxOutward;
    const maxX = side === 'l' ? JUMP_LEGS.maxOutward : JUMP_LEGS.maxInward;
    atKeys(clip, rig, thTrack.times, (i) => {
      pelvis.getWorldQuaternion(qPelvisW);
      thigh.getWorldQuaternion(qThW);
      dTh.set(0, 1, 0).applyQuaternion(qThW).normalize();

      // Clamp lateral splay and excessive upward tuck while keeping the leg's forward/backward swing.
      const clampedX = THREE.MathUtils.clamp(dTh.x, minX, maxX);
      const y = Math.min(dTh.y, JUMP_LEGS.maxY);
      const yzLen = Math.hypot(y, dTh.z) || 1;
      const yzScale = Math.sqrt(Math.max(0, 1 - clampedX * clampedX)) / yzLen;
      dTh.set(clampedX, y * yzScale, dTh.z * yzScale).normalize();

      // Build a zero-twist orthonormal frame matching the skeleton's rest convention (+X left, +Y down leg, +Z back).
      zAxis.crossVectors(X_AXIS, dTh).normalize();
      xAxis.crossVectors(dTh, zAxis).normalize();
      basis.makeBasis(xAxis, dTh, zAxis);
      qThW.setFromRotationMatrix(basis);

      invPelvisW.copy(qPelvisW).invert();
      qLocal.copy(invPelvisW).multiply(qThW).normalize();
      alignHemisphere(qLocal, thVals, i);
      qLocal.toArray(thVals, i * 4);
    });
    thTrack.values.set(thVals);

    // Pass 2: replace the calf track with a pure anatomical knee hinge about local +X (backward flexion only).
    const caVals = new Float32Array(caTrack.values);
    for (let i = 0; i < rawBends.length; i++) {
      const bend = THREE.MathUtils.clamp(rawBends[i]! * JUMP_LEGS.bendScale, JUMP_LEGS.minBend, JUMP_LEGS.maxBend);
      qLocal.setFromAxisAngle(X_AXIS, bend);
      alignHemisphere(qLocal, caVals, i);
      qLocal.toArray(caVals, i * 4);
    }
    caTrack.values.set(caVals);
  }

  return clip;
};

/** Cleans mid-air knee tracks on all `jump` and `fall` clips of the shared file. */
export const fixAllJumpLegs = <T extends { scene: THREE.Object3D; animations: THREE.AnimationClip[] }>(file: T): T => {
  for (const clip of file.animations) fixJumpLegs(clip, file.scene);
  return file;
};
