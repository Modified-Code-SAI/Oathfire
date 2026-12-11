// Reading a clip on the skeleton it was made on, key by key, for the changes made to the shared clips as their file
// is loaded (sideRun.ts, backRun.ts).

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
