// Walking every way. The shared file has one walk, straight ahead. A hero going slower than a run (walkRun.ts) walks
// the way they are going, so three more walks are made from that one as the file is loaded, each the walk's own
// answer to one of the runs:
//
//   backward   the walk played in reverse. A walk keeps its feet low, so in reverse it is a walk backward: each
//              foot reaches back, comes down toe first and rolls onto the heel.
//   sideways   the walk with the hips turned 62 degrees toward the way the hero goes, as the sideways runs have
//              them, the legs turned the rest of the way so that the feet step straight along it, and the back
//              turned the other way in three equal parts so that the chest, the arms and the head stay on the aim.
//
// Each is made on the file's own skeleton, about the upright line of the world, so it holds whatever way the walk
// tips the hips at each key.

import * as THREE from 'three';
import { turnUpright } from './clipRig';

/** The walk that goes the way each run goes. */
export const WALK_OF = { run_fwd: 'walk', run_back: 'walk_back', strafe_l: 'walk_l', strafe_r: 'walk_r' } as const;

/** The walks, in the order of the runs they answer to. */
export const WALKS = ['walk', 'walk_back', 'walk_l', 'walk_r'] as const;

/**
 * Where in its cycle each walk is while the run forward is at the start of its own, as a share of the cycle: what
 * puts the middle of a walking foot's long time on the ground on the middle of a running foot's short one, so that
 * a mix of the two has each foot down once and under the body when it is. The walk backward is the walk in
 * reverse, as the run backward is the run in reverse, and is set against that run the same way.
 */
export const WALK_STEP: Readonly<Record<(typeof WALKS)[number], number>> = { walk: 0.24, walk_l: 0.24, walk_r: 0.24, walk_back: 0.5725 };

/**
 * Degrees about the upright line, to the body's left as positive, that a sideways walk turns the hips and, beyond
 * them, the legs: what leaves the ball of each planted foot going straight to the side (walkRun.test.ts measures it
 * on the file).
 */
export const SIDE_WALK: Readonly<Record<string, { hips: number; legs: number }>> = {
  walk_l: { hips: 62, legs: 28 },
  walk_r: { hips: -62, legs: -28 },
};

/** The bones of the back that turn the chest to the front again, each by a third of the hips' turn. */
const BACK = ['spine_01', 'spine_02', 'spine_03'] as const;
const THIGHS = ['thigh_l', 'thigh_r'] as const;

/** A clip under a new name with every key in reverse order, so that it plays from its end to its start. */
export const reversed = (clip: THREE.AnimationClip, name: string): THREE.AnimationClip => {
  const made = clip.clone();
  made.name = name;
  for (const track of made.tracks) {
    const size = track.getValueSize(), count = track.times.length;
    const times = track.times.slice(), values = track.values.slice();
    for (let i = 0; i < count; i++) {
      const from = count - 1 - i;
      track.times[i] = clip.duration - times[from]!;
      for (let k = 0; k < size; k++) track.values[i * size + k] = values[from * size + k]!;
    }
  }
  return made;
};

/**
 * The walk to one side, made from the walk ahead: the hips turned `by.hips` degrees about the upright line, the
 * legs `by.legs` further, and the chest turned back to the front. `rig` is the skeleton the walk was made on,
 * standing as it was made.
 */
export const sideways = (walk: THREE.AnimationClip, rig: THREE.Object3D, name: string, by: { hips: number; legs: number }): THREE.AnimationClip => {
  const made = walk.clone();
  made.name = name;
  // From the hips up, each bone carries the next: the hips go round with all above them, and the back comes round
  // again a third at a time. Then the thighs, which the hips carry, with the shins and the feet.
  turnUpright(made, rig, 'pelvis', by.hips);
  for (const bone of BACK) turnUpright(made, rig, bone, -by.hips / BACK.length);
  for (const bone of THIGHS) turnUpright(made, rig, bone, by.legs);
  // The hips' own sway and surge go round with the legs, so that the body still moves over the foot it stands on.
  const travel = made.tracks.find((track) => track.name === 'pelvis.position');
  const carrier = rig.getObjectByName('pelvis')?.parent;
  if (travel && carrier) {
    const within = carrier.getWorldQuaternion(new THREE.Quaternion());
    const about = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(by.hips + by.legs));
    // The turn as it reads within what carries the hips.
    const turn = within.clone().invert().multiply(about).multiply(within);
    const v = travel.values, count = v.length / 3;
    const mean = new THREE.Vector3(), from = new THREE.Vector3();
    for (let i = 0; i < count; i++) mean.add(from.fromArray(v, i * 3));
    mean.divideScalar(count);
    for (let i = 0; i < count; i++) from.fromArray(v, i * 3).sub(mean).applyQuaternion(turn).add(mean).toArray(v, i * 3);
  }
  return made;
};

/**
 * Adds the walks backward and to each side to the shared file, made from its walk ahead as it stands (so after it
 * has been straightened, posture.ts). A file that has them already is left alone.
 */
export const walkAllWays = <T extends { scene: THREE.Object3D; animations: THREE.AnimationClip[] }>(file: T): T => {
  const walk = file.animations.find((clip) => clip.name === WALK_OF.run_fwd);
  if (!walk || file.animations.some((clip) => clip.name === WALK_OF.run_back)) return file;
  file.animations.push(reversed(walk, WALK_OF.run_back));
  for (const [name, by] of Object.entries(SIDE_WALK)) file.animations.push(sideways(walk, file.scene, name, by));
  return file;
};
