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

import type * as THREE from 'three';
import { turnUpright } from './clipRig';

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
  if (!rig.getObjectByName('pelvis')) return clip;
  done.add(clip);
  // The knee, the shin and the foot go round with each thigh.
  for (const name of THIGHS) turnUpright(clip, rig, name, degrees);
  return clip;
};

/** Turns the legs of every sideways run of the shared file. */
export const runAllSideways = <T extends { scene: THREE.Object3D; animations: THREE.AnimationClip[] }>(file: T): T => {
  for (const clip of file.animations) runSideways(clip, file.scene);
  return file;
};
