// Hands with fingers on the heroes' bodies.
//
// Each hero body was shaped from one painting with no finger bones, so its hands are single lumps: open beside the
// staff they should hold, or a block a weapon passes through. Each hero's first-person arms have a far better hand,
// painted from the same hero, with fifteen finger bones a hand and closed round that hero's weapon at its true
// thickness. `heroes/<class>/hands_<body>.glb` is that hand cut off at the wrist with a short cuff, lightened for
// seeing from a few metres off (tools/hands/extract.mjs), and this puts it on the body:
//   - the body's own hand is drawn in to a small knot at the wrist, inside the new hand's cuff;
//   - the new hand hangs from the body's hand bone, wrist on wrist, so it goes wherever the arm goes;
//   - a hand that holds something is turned so that its fist closes round the line the weapon already hangs along,
//     and as little out of line with the forearm as that allows; the weapon is moved up the shaft into the fist;
//   - its fingers take the poses kept in the file: closed round the weapon, or the free hand at rest, opening as a
//     spell leaves it.

import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { castAsBody } from './bodyShadow';

export type Side = 'r' | 'l';
const SIDES: readonly Side[] = ['r', 'l'];
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'].flatMap((f) => [1, 2, 3].map((i) => `${f}_0${i}`));

/** How much of the body's own hand is left, as a share of its size, drawn in toward the wrist. */
export const KNOT = 0.12;

/** Finger turns by bone name, as kept in the file. */
type PoseData = Record<string, readonly [number, number, number, number]>;
interface Poses {
  hold_r: PoseData;
  hold_l: PoseData;
  cast_l: PoseData;
}

/** A finger pose mirrored to the other hand: the left hand is the right one mirrored across its own x. */
const mirror = (pose: PoseData, to: Side): PoseData => {
  const from = to === 'r' ? '_l' : '_r';
  const out: Record<string, readonly [number, number, number, number]> = {};
  for (const [name, [x, y, z, w]] of Object.entries(pose)) out[name.replace(new RegExp(`${from}$`), `_${to}`)] = [x, -y, -z, w];
  return out;
};

/** Bodies' geometries with their own hands drawn in, by the geometry they were made from, shared by every copy. */
const knotted = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/**
 * The body's own hands drawn in toward each wrist to `KNOT` of their size, as a copy of its geometry shared by
 * every body made from the same file. A vertex that only partly follows the hand is drawn in by as much.
 */
export const knotHands = (mesh: THREE.SkinnedMesh): void => {
  const source = mesh.geometry;
  let done = knotted.get(source);
  if (!done) {
    done = source.clone();
    const position = done.attributes.position as THREE.BufferAttribute;
    const skinIndex = done.attributes.skinIndex as THREE.BufferAttribute, skinWeight = done.attributes.skinWeight as THREE.BufferAttribute;
    const unbind = mesh.bindMatrix.clone().invert();
    const v = new THREE.Vector3();
    for (const side of SIDES) {
      const index = mesh.skeleton.bones.findIndex((b) => b.name === `hand_${side}`);
      const inverse = mesh.skeleton.boneInverses[index];
      if (index < 0 || !inverse) continue;
      // The wrist, where the geometry stands as it was bound.
      const wrist = new THREE.Vector3().applyMatrix4(inverse.clone().invert()).applyMatrix4(unbind);
      for (let i = 0; i < position.count; i++) {
        let share = 0;
        for (let k = 0; k < 4; k++) if (skinIndex.getComponent(i, k) === index) share += skinWeight.getComponent(i, k);
        if (share <= 0) continue;
        v.fromBufferAttribute(position, i).sub(wrist).multiplyScalar(1 - share * (1 - KNOT)).add(wrist);
        position.setXYZ(i, v.x, v.y, v.z);
      }
    }
    position.needsUpdate = true;
    knotted.set(source, done);
  }
  mesh.geometry = done;
};

const Y = new THREE.Vector3(0, 1, 0);

/**
 * The turn that carries the new hand's own space into the body's hand bone, given each one's weapon place (its
 * turn within the hand, whose up runs along a held shaft). A hand that holds something keeps the shaft's line
 * and then turns about it to lie as straight along the forearm as it can; a free hand keeps the places' turn.
 */
export const handTurn = (bodyPlace: THREE.Quaternion, handPlace: THREE.Quaternion, holds: boolean): THREE.Quaternion => {
  const turn = bodyPlace.clone().multiply(handPlace.clone().invert());
  if (!holds) return turn;
  // About the shaft, from where the new hand's length now points to as near the forearm's as can be.
  const shaft = Y.clone().applyQuaternion(bodyPlace).normalize();
  const along = Y.clone().applyQuaternion(turn);
  const a = along.addScaledVector(shaft, -along.dot(shaft));
  const b = Y.clone().addScaledVector(shaft, -Y.dot(shaft));
  if (a.lengthSq() < 1e-8 || b.lengthSq() < 1e-8) return turn;
  a.normalize();
  b.normalize();
  const angle = Math.atan2(new THREE.Vector3().crossVectors(a, b).dot(shaft), a.dot(b));
  return new THREE.Quaternion().setFromAxisAngle(shaft, angle).multiply(turn);
};

interface Hand {
  side: Side;
  bone: THREE.Object3D;
  fingers: Array<{ bone: THREE.Object3D; rest: THREE.Quaternion; open: THREE.Quaternion }>;
  /** Whether it holds something, and how open it is now, 0 to 1, and is asked to be. */
  holds: boolean;
  open: number;
  want: number;
}

const q = new THREE.Quaternion();

/** Both hands of one body, hung from its hand bones. */
export class Hands {
  readonly mesh: THREE.SkinnedMesh;
  private readonly hands: Hand[] = [];
  private time = Math.random() * 10;

  /**
   * Puts the hands in `file` on the body under `body`. `holds` says which hands hold something: those close round
   * it, and the weapon place in that hand is moved into the fist. `wear` gives the hands the body's own skin.
   */
  constructor(file: GLTF, body: THREE.Object3D, holds: Record<Side, boolean>, wear: (mat: THREE.MeshStandardMaterial) => THREE.MeshStandardMaterial) {
    const copy = cloneSkinned(file.scene);
    let mesh: THREE.SkinnedMesh | null = null;
    copy.traverse((node) => {
      if ((node as THREE.SkinnedMesh).isSkinnedMesh) mesh = node as THREE.SkinnedMesh;
    });
    if (!mesh) throw new Error('A hands file without its hands.');
    this.mesh = mesh;
    const found = mesh as THREE.SkinnedMesh;
    found.frustumCulled = false;
    found.castShadow = true;
    found.receiveShadow = true;
    found.material = wear(found.material as THREE.MeshStandardMaterial);
    castAsBody(found);

    let source: THREE.Object3D | null = null;
    file.scene.traverse((node) => {
      if ((node.userData as { poses?: unknown }).poses) source = node;
    });
    const poses = (source as THREE.Object3D | null)?.userData.poses as Poses | undefined;

    for (const side of SIDES) {
      const bone = copy.getObjectByName(`hand_${side}`);
      const place = bone?.getObjectByName(`hand_${side}_attach`);
      const bodyHand = body.getObjectByName(`hand_${side}`);
      const bodyPlace = bodyHand?.getObjectByName(`hand_${side}_attach`);
      if (!bone || !place || !bodyHand || !bodyPlace) continue;
      const turn = handTurn(bodyPlace.quaternion, place.quaternion, holds[side]);
      bodyHand.add(bone);
      bone.position.set(0, 0, 0);
      bone.quaternion.copy(turn);
      bone.scale.setScalar(1);
      // What the hand holds goes where the new fist closes, along the line it already hung along.
      bodyPlace.position.copy(place.position).applyQuaternion(turn);

      const hold = side === 'r' ? poses?.hold_r : poses?.hold_l;
      const cast = poses ? (side === 'l' ? poses.cast_l : mirror(poses.cast_l, 'r')) : undefined;
      const fingers: Hand['fingers'] = [];
      for (const name of FINGERS) {
        const finger = bone.getObjectByName(`${name}_${side}`);
        if (!finger) continue;
        const rest = hold?.[`${name}_${side}`], open = cast?.[`${name}_${side}`];
        const r = rest ? new THREE.Quaternion(...rest) : finger.quaternion.clone();
        fingers.push({ bone: finger, rest: r, open: open ? new THREE.Quaternion(...open) : r.clone() });
        finger.quaternion.copy(r);
      }
      this.hands.push({ side, bone, fingers, holds: holds[side], open: 0, want: 0 });
    }
    body.add(copy);
  }

  /** Opens a free hand as a spell leaves it (`open` 1), or lets it close again (0). A hand that holds something stays closed. */
  cast(side: Side, open: number): void {
    for (const hand of this.hands) if (hand.side === side && !hand.holds) hand.want = open;
  }

  /** Opens a hand whose weapon has left it (thrown), and closes it again when the weapon is back. */
  empty(side: Side, empty: boolean): void {
    for (const hand of this.hands) if (hand.side === side && hand.holds) hand.want = empty ? 1 : 0;
  }

  update(dt: number): void {
    this.time += dt;
    for (const hand of this.hands) {
      const ease = Math.min(1, dt * (hand.want > hand.open ? 18 : 7));
      hand.open += (hand.want - hand.open) * ease;
      // A free hand is never quite still: the fingers ease a little open and shut, as a hand at rest does.
      const drift = hand.holds ? 0 : 0.06 * (0.5 + 0.5 * Math.sin(this.time * 1.3 + (hand.side === 'r' ? 0 : 1.7)));
      const t = Math.min(1, hand.open + drift);
      for (const f of hand.fingers) f.bone.quaternion.copy(q.copy(f.rest).slerp(f.open, t));
    }
  }

  dispose(): void {
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.skeleton.dispose();
  }
}
