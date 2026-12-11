// Running straight to the side. The shared file's two sideways runs are the run forward with the hips turned 62
// degrees toward the way the hero goes and the chest kept to the front, which is how a person runs sideways. But
// the legs then run where the hips face, 62 degrees off the aim, while the body travels at 90: each planted foot was
// dragged backward over the ground at half the pace of the run, all the way through its step.
//
// So each thigh is turned a further 28 degrees or so about the body's upright line, on every key, as the shared file is
// loaded. The knee, the shin and the foot go with it, so the whole leg works as it did, only along the way the body
// goes: the toes point along the run, the planted foot stays where it was put down, and the two feet pass each other
// a quarter of a metre apart, one a little ahead of the other. Head and chest face the aim, the hips are turned 62
// degrees and the feet 90, the twist a runner's body has when it looks to one side.

import * as THREE from 'three';
import { atKeys } from './clipRig';

/**
 * Degrees each thigh is turned about the upright line in each sideways run, to the body's left as positive: what
 * leaves the balls of its two planted feet, between them, no travel along the aim (sideRun.test.ts measures it on
 * the file). The two differ a little because the run they are made from does not put both feet down alike.
 */
export const SIDE_RUN: Readonly<Record<string, number>> = { strafe_l: 28.6, strafe_r: -27.4 };

const THIGHS = ['thigh_l', 'thigh_r'] as const;

const done = new WeakSet<THREE.AnimationClip>();

/**
 * Turns the legs of one sideways run by `degrees` (its own entry in `SIDE_RUN` if none is given), changing the clip
 * where it is, and hands it back. `rig` is the skeleton the clip was made on, standing as it was made: the turn is
 * about its upright line, whatever way the hips are tipped at each key. A clip already turned is left alone.
 */
export const runSideways = <T extends THREE.AnimationClip>(clip: T, rig: THREE.Object3D, degrees: number | undefined = SIDE_RUN[clip.name]): T => {
  if (!degrees || done.has(clip)) return clip;
  const pelvis = rig.getObjectByName('pelvis');
  if (!pelvis) return clip;
  done.add(clip);
  const about = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(degrees));
  const key = new THREE.Quaternion();
  for (const name of THIGHS) {
    const track = clip.tracks.find((t) => t.name === `${name}.quaternion`);
    if (!track) continue;
    // The hips as the clip has them at each of the thigh's keys, in the world: the thigh's key is a turn within them.
    const hips: THREE.Quaternion[] = [];
    atKeys(clip, rig, track.times, () => hips.push(pelvis.getWorldQuaternion(new THREE.Quaternion())));
    const v = track.values;
    for (let i = 0; i < hips.length; i++) {
      const carried = hips[i]!;
      // In the world the thigh is turned by `about`; written back as a turn within the hips.
      key.fromArray(v, i * 4).premultiply(carried).premultiply(about).premultiply(carried.invert()).normalize();
      // Neighbouring keys written the same way round, so the mixer turns the short way between them.
      if (i > 0 && key.x * v[i * 4 - 4]! + key.y * v[i * 4 - 3]! + key.z * v[i * 4 - 2]! + key.w * v[i * 4 - 1]! < 0) key.set(-key.x, -key.y, -key.z, -key.w);
      key.toArray(v, i * 4);
    }
  }
  return clip;
};

/** Turns the legs of every sideways run of the shared file. */
export const runAllSideways = <T extends { scene: THREE.Object3D; animations: THREE.AnimationClip[] }>(file: T): T => {
  for (const clip of file.animations) runSideways(clip, file.scene);
  return file;
};
