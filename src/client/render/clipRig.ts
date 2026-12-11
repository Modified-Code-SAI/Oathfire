// Reading a clip on the skeleton it was made on, key by key, for the changes made to the shared clips as their file
// is loaded (sideRun.ts, backRun.ts, walks.ts).

import * as THREE from 'three';

/**
 * Poses `rig` as `clip` has it at each of `times` (seconds) in turn and calls `read` with the key's number while it
 * stands so, its world places worked out. Afterwards the skeleton stands as it stood before.
 */
export const atKeys = (clip: THREE.AnimationClip, rig: THREE.Object3D, times: ArrayLike<number>, read: (key: number) => void): void => {
  const stood: Array<[THREE.Object3D, THREE.Vector3, THREE.Quaternion]> = [];
  rig.traverse((node) => stood.push([node, node.position.clone(), node.quaternion.clone()]));
  const mixer = new THREE.AnimationMixer(rig);
  mixer.clipAction(clip).play();
  for (let i = 0; i < times.length; i++) {
    // A looping clip's last moment is its first again; read it just short of the end.
    mixer.setTime(Math.min(times[i]!, clip.duration - 1e-6));
    rig.updateMatrixWorld(true);
    read(i);
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(rig);
  for (const [node, position, turned] of stood) {
    node.position.copy(position);
    node.quaternion.copy(turned);
  }
  rig.updateMatrixWorld(true);
};

/**
 * Turns one bone of `clip` by `degrees` about the upright line of the world, to the body's left as positive, on
 * every one of its keys, whatever way the bones that carry it are tipped at each key. All that hangs from the bone
 * goes round with it. `rig` is the skeleton the clip was made on, standing as it was made. Says whether the bone
 * had keys to turn.
 */
export const turnUpright = (clip: THREE.AnimationClip, rig: THREE.Object3D, bone: string, degrees: number): boolean => {
  const track = clip.tracks.find((t) => t.name === `${bone}.quaternion`);
  const carrier = rig.getObjectByName(bone)?.parent;
  if (!track || !carrier) return false;
  const about = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(degrees));
  // What carries the bone as the clip has it at each of the bone's keys, in the world: the key is a turn within it.
  const carried: THREE.Quaternion[] = [];
  atKeys(clip, rig, track.times, () => carried.push(carrier.getWorldQuaternion(new THREE.Quaternion())));
  const v = track.values, key = new THREE.Quaternion();
  for (let i = 0; i < carried.length; i++) {
    const within = carried[i]!;
    // In the world the bone is turned by `about`; written back as a turn within what carries it.
    key.fromArray(v, i * 4).premultiply(within).premultiply(about).premultiply(within.invert()).normalize();
    // Neighbouring keys written the same way round, so the mixer turns the short way between them.
    if (i > 0 && key.x * v[i * 4 - 4]! + key.y * v[i * 4 - 3]! + key.z * v[i * 4 - 2]! + key.w * v[i * 4 - 1]! < 0) key.set(-key.x, -key.y, -key.z, -key.w);
    key.toArray(v, i * 4);
  }
  return true;
};
