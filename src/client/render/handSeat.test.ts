import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SEAT, handMiddle, seatHand, seatShift } from './handSeat';

/**
 * A body of two bones, an arm and a hand at its end, with a block of vertices that follows the hand, `off` from
 * the hand bone in the bone's own space, and a weapon place in the palm of a plain hand.
 */
const body = (off: [number, number, number], vertices = 8, armVertices = 4): { root: THREE.Group; attach: THREE.Object3D; hand: THREE.Bone } => {
  const arm = new THREE.Bone(), hand = new THREE.Bone();
  arm.name = 'lowerarm_r';
  hand.name = 'hand_r';
  arm.position.set(0.4, 1.2, 0);
  hand.position.set(0.25, 0, 0);
  hand.rotation.set(0.3, 0.2, -0.4);
  arm.add(hand);
  const attach = new THREE.Object3D();
  attach.name = 'hand_r_attach';
  attach.position.set(0.02, 0.09, 0);
  // A held shaft runs along the place's own up, which is turned to lie along the hand bone's z.
  attach.rotation.set(Math.PI / 2, 0, 0);
  hand.add(attach);
  const root = new THREE.Group();
  root.add(arm);
  root.updateMatrixWorld(true);

  const positions: number[] = [], indices: number[] = [], weights: number[] = [];
  const corner = new THREE.Vector3();
  for (let i = 0; i < vertices; i++) {
    // The corners of a block 4 cm across around `off`, given in the world as the body stands.
    corner.set(off[0] + (i & 1 ? 0.02 : -0.02), off[1] + (i & 2 ? 0.02 : -0.02), off[2] + (i & 4 ? 0.02 : -0.02));
    hand.localToWorld(corner);
    positions.push(corner.x, corner.y, corner.z);
    indices.push(1, 0, 0, 0);
    weights.push(0.9, 0.1, 0, 0);
  }
  for (let i = 0; i < armVertices; i++) {
    positions.push(0.4 + i * 0.05, 1.2, 0);
    indices.push(0, 1, 0, 0);
    weights.push(0.7, 0.3, 0, 0);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  root.add(mesh);
  mesh.bind(new THREE.Skeleton([arm, hand]));
  return { root, attach, hand };
};

/** How far the shaft's line through a place runs from a point, both in the hand bone's space. */
const clear = (attach: THREE.Object3D, point: THREE.Vector3): number => {
  const along = new THREE.Vector3(0, 1, 0).applyQuaternion(attach.quaternion).normalize();
  const across = point.clone().sub(attach.position);
  return across.addScaledVector(along, -across.dot(along)).length();
};

describe('the hand a weapon sits in', () => {
  it('finds the middle of what follows the hand bone, in the bone\'s own space', () => {
    const { root, hand } = body([-0.05, 0.01, -0.04]);
    const middle = handMiddle(root, hand)!;
    expect(middle.x).toBeCloseTo(-0.05, 4);
    expect(middle.y).toBeCloseTo(0.01, 4);
    expect(middle.z).toBeCloseTo(-0.04, 4);
  });

  it('leaves a weapon alone where its shaft already runs through the hand', () => {
    const { root, attach } = body([0.03, 0.075, 0.02]);
    const before = attach.position.clone();
    expect(seatHand(root, attach)).toBe(false);
    expect(attach.position.equals(before)).toBe(true);
  });

  it('moves a weapon that stands beside the hand across into it, and no way along its shaft', () => {
    const { root, attach, hand } = body([-0.052, 0.007, -0.043]);
    const before = attach.position.clone();
    const middle = handMiddle(root, hand)!;
    expect(clear(attach, middle)).toBeGreaterThan(0.1);
    expect(seatHand(root, attach)).toBe(true);
    expect(clear(attach, middle)).toBeLessThan(1e-6);
    // The shaft lies along the bone's z here, so the hand is as far up it as before.
    expect(attach.position.z).toBeCloseTo(before.z, 6);
    // A second look finds it seated.
    expect(seatHand(root, attach)).toBe(false);
  });

  it('never moves a weapon further than the most allowed', () => {
    const { root, attach } = body([-0.4, -0.3, 0]);
    const before = attach.position.clone();
    expect(seatHand(root, attach)).toBe(true);
    expect(attach.position.distanceTo(before)).toBeCloseTo(SEAT.most, 6);
  });

  it('leaves a weapon alone on a body with nothing that follows the hand', () => {
    const { root, attach } = body([0.2, 0.2, 0.2], 0);
    const before = attach.position.clone();
    expect(seatHand(root, attach)).toBe(false);
    expect(attach.position.equals(before)).toBe(true);
  });

  it('reads the fullest mesh where a body carries a lighter copy too', () => {
    const { root, attach, hand } = body([-0.05, 0, 0], 8, 4);
    // A lighter copy whose hand is somewhere else: it has fewer vertices, so it is not the one read.
    const lighter = body([0.3, 0.3, 0.3], 4, 0);
    const copy = lighter.root.children.find((c) => (c as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh;
    const mesh = root.children.find((c) => (c as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh;
    const second = new THREE.SkinnedMesh(copy.geometry, copy.material);
    root.add(second);
    second.bind(mesh.skeleton, mesh.bindMatrix);
    expect(handMiddle(root, hand)!.x).toBeCloseTo(-0.05, 4);
    expect(seatHand(root, attach)).toBe(true);
  });

  it('asks for no move within the slack, and the shortest way across beyond it', () => {
    const along = new THREE.Vector3(0, 0, 1);
    expect(seatShift(new THREE.Vector3(0.02, 0, 0.5), new THREE.Vector3(), along)).toBeNull();
    const shift = seatShift(new THREE.Vector3(0.06, -0.08, 0.5), new THREE.Vector3(), along)!;
    expect(shift.x).toBeCloseTo(0.06, 6);
    expect(shift.y).toBeCloseTo(-0.08, 6);
    expect(shift.z).toBeCloseTo(0, 6);
  });
});
