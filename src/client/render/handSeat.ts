// Where a held weapon sits in a hero's hand.
//
// Every hero body has a place in each palm that a weapon hangs from (`hand_r_attach`, `hand_l_attach`), set where
// the palm of a plain hand would be. The bodies' own hands are not all plain: each was shaped from a painting, and
// some came out smaller, turned or open, so that on those bodies the place lies beside the hand that is drawn, and
// a staff hung from it stands in the air next to an empty hand. So a body's weapon hand is looked at once as it is
// made: where the shaft's line would run clear of the hand, the place is moved across to the hand's middle. A
// body whose hand already holds its shaft is left exactly as it was.

import * as THREE from 'three';

export const SEAT = {
  /** How far a shaft's line may run from the middle of the hand before it is moved there, in metres. A grip is 3.5 to 5 cm thick. */
  slack: 0.03,
  /** How much of a vertex must follow the hand's bone for it to count as part of the hand. */
  share: 0.6,
  /** The furthest a place is ever moved, in metres, so that a body made wrongly cannot send its weapon off. */
  most: 0.15,
} as const;

const v = new THREE.Vector3();

/**
 * The middle of the part of a body that follows `bone`, in the bone's own space, as the body was made. Null where
 * nothing follows it closely enough. A body may carry several meshes (a full one and a lighter copy): the one with
 * the most vertices is read.
 */
export const handMiddle = (root: THREE.Object3D, bone: THREE.Object3D): THREE.Vector3 | null => {
  let most = 0;
  let middle: THREE.Vector3 | null = null;
  root.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const index = mesh.skeleton.bones.indexOf(bone as THREE.Bone);
    const inverse = mesh.skeleton.boneInverses[index];
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    if (!inverse || !position || !skinIndex || !skinWeight || position.count <= most) return;
    const sum = new THREE.Vector3();
    let count = 0;
    for (let i = 0; i < position.count; i++) {
      let share = 0;
      for (let k = 0; k < 4; k++) if (skinIndex.getComponent(i, k) === index) share += skinWeight.getComponent(i, k);
      if (share < SEAT.share) continue;
      sum.add(v.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix).applyMatrix4(inverse));
      count++;
    }
    if (!count) return;
    most = position.count;
    middle = sum.divideScalar(count);
  });
  return middle;
};

/**
 * How far to move a place at `at`, whose shaft runs `along`, so that the shaft's line passes through `middle`: the
 * shortest way across, never along the shaft, so the hand stays as far up the shaft as it was. Null where the line
 * already runs within `SEAT.slack` of the middle.
 */
export const seatShift = (middle: THREE.Vector3, at: THREE.Vector3, along: THREE.Vector3): THREE.Vector3 | null => {
  const across = middle.clone().sub(at);
  across.addScaledVector(along, -across.dot(along));
  const far = across.length();
  if (far <= SEAT.slack) return null;
  return far > SEAT.most ? across.multiplyScalar(SEAT.most / far) : across;
};

/**
 * Seats the weapon place `attach` of the body under `root` in the hand that is drawn there. True if it was moved.
 * The place's own up is the way a held shaft runs.
 */
export const seatHand = (root: THREE.Object3D, attach: THREE.Object3D): boolean => {
  const bone = attach.parent;
  if (!bone) return false;
  const middle = handMiddle(root, bone);
  if (!middle) return false;
  const along = new THREE.Vector3(0, 1, 0).applyQuaternion(attach.quaternion).normalize();
  const shift = seatShift(middle, attach.position, along);
  if (!shift) return false;
  attach.position.add(shift);
  return true;
};
