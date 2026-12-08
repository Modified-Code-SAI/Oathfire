import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { HERO_IDS } from '../../sim/data';
import { CARRY } from './actors';
import { Hands, KNOT, handTurn, knotHands } from './handGraft';
import { ARMS_WORN } from './heldArms';

const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'].flatMap((f) => [1, 2, 3].map((i) => `${f}_0${i}`));

/** The description inside a packed model file (its JSON part), without unpacking anything else. */
const described = (path: string): { nodes: Array<{ name?: string; extras?: Record<string, unknown> }>; skins: Array<{ joints: number[] }> } => {
  const bytes = readFileSync(path);
  const length = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + length).toString('utf8'));
};

describe('the hands files', () => {
  it('has hands for every hero body, the armoured ones where their own view wears them, with fifteen finger bones a hand and their poses', () => {
    for (const hero of HERO_IDS) {
      for (const body of ['male', 'female'] as const) {
        const file = join('public/assets/heroes', hero, `hands_${ARMS_WORN[hero]?.[body] ?? body}.glb`);
        const json = described(file);
        const names = new Set(json.nodes.map((n) => n.name));
        for (const side of ['r', 'l']) {
          for (const name of [`hand_${side}`, `hand_${side}_attach`, ...FINGERS.map((f) => `${f}_${side}`)]) expect(names, `${file} ${name}`).toContain(name);
        }
        expect(json.skins[0]!.joints).toHaveLength(32);
        const poses = json.nodes.find((n) => n.extras?.poses)?.extras?.poses as Record<string, Record<string, number[]>>;
        for (const [pose, side] of [['hold_r', 'r'], ['hold_l', 'l'], ['cast_l', 'l']] as const) {
          for (const f of FINGERS) {
            const turn = poses[pose]![`${f}_${side}`]!;
            expect(Math.hypot(...turn), `${file} ${pose} ${f}`).toBeCloseTo(1, 3);
          }
        }
      }
    }
  });

  it('leaves no hands file that no hero wears', () => {
    for (const [hero, swaps] of Object.entries(ARMS_WORN)) {
      for (const body of Object.keys(swaps ?? {})) expect(() => readFileSync(join('public/assets/heroes', hero, `hands_${body}.glb`))).toThrow();
    }
  });
});

const Y = new THREE.Vector3(0, 1, 0);
const rnd = (seed: number): (() => number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

describe('turning a hand onto a body', () => {
  it('lays a holding fist along the line the weapon hangs on, and the hand as near the forearm as that allows', () => {
    const r = rnd(11);
    for (let i = 0; i < 50; i++) {
      const body = new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 6, r() * 6, r() * 6));
      const hand = new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 6, r() * 6, r() * 6));
      const turn = handTurn(body, hand, true);
      // The new hand's own shaft line, turned into the body, is the body's.
      const shaft = Y.clone().applyQuaternion(hand).applyQuaternion(turn);
      expect(shaft.distanceTo(Y.clone().applyQuaternion(body))).toBeLessThan(1e-5);
      // No turn about that line brings the hand nearer the forearm.
      const straight = Y.clone().applyQuaternion(turn).dot(Y);
      const axis = Y.clone().applyQuaternion(body);
      for (let k = 0; k < 24; k++) {
        const other = new THREE.Quaternion().setFromAxisAngle(axis, (k / 24) * Math.PI * 2).multiply(turn);
        expect(Y.clone().applyQuaternion(other).dot(Y)).toBeLessThanOrEqual(straight + 1e-6);
      }
    }
  });

  it('keeps a free hand turned as the two weapon places say', () => {
    const body = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 1.2, -0.4));
    const hand = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.8, 0.1, 0.9));
    const turn = handTurn(body, hand, false);
    expect(turn.clone().multiply(hand).angleTo(body)).toBeLessThan(1e-6);
  });
});

/** An arm of two bones (forearm and hand) with a block of vertices on the hand and a few up the forearm. */
const arm = (): { root: THREE.Group; mesh: THREE.SkinnedMesh; hand: THREE.Bone } => {
  const forearm = new THREE.Bone(), hand = new THREE.Bone();
  forearm.name = 'lowerarm_r';
  hand.name = 'hand_r';
  forearm.position.set(0.3, 1.3, 0);
  hand.position.set(0, 0.25, 0);
  forearm.add(hand);
  const attach = new THREE.Object3D();
  attach.name = 'hand_r_attach';
  attach.position.set(0, 0.09, 0);
  attach.rotation.set(Math.PI / 2, 0, 0);
  hand.add(attach);
  const root = new THREE.Group();
  root.add(forearm);
  root.updateMatrixWorld(true);
  const positions: number[] = [], indices: number[] = [], weights: number[] = [];
  for (let i = 0; i < 8; i++) {
    const p = new THREE.Vector3((i & 1 ? 0.03 : -0.03), 0.05 + (i & 2 ? 0.1 : 0), (i & 4 ? 0.02 : -0.02));
    hand.localToWorld(p);
    positions.push(p.x, p.y, p.z);
    indices.push(1, 0, 0, 0);
    weights.push(1, 0, 0, 0);
  }
  // The wrist, half hand and half forearm, and the forearm itself.
  positions.push(0.34, 1.55, 0, 0.3, 1.4, 0);
  indices.push(1, 0, 0, 0, 0, 1, 0, 0);
  weights.push(0.5, 0.5, 0, 0, 1, 0, 0, 0);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  root.add(mesh);
  mesh.bind(new THREE.Skeleton([forearm, hand]));
  return { root, mesh, hand };
};

describe('the body\'s own hand', () => {
  it('is drawn in to a small knot at the wrist, the wrist by half as much, the forearm not at all', () => {
    const { mesh, hand } = arm();
    const before = (mesh.geometry.attributes.position as THREE.BufferAttribute).clone();
    knotHands(mesh);
    const after = mesh.geometry.attributes.position as THREE.BufferAttribute;
    const wrist = hand.getWorldPosition(new THREE.Vector3());
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      a.fromBufferAttribute(before, i);
      b.fromBufferAttribute(after, i);
      expect(b.distanceTo(wrist)).toBeCloseTo(a.distanceTo(wrist) * KNOT, 5);
    }
    a.fromBufferAttribute(before, 8);
    b.fromBufferAttribute(after, 8);
    expect(b.distanceTo(wrist)).toBeCloseTo(a.distanceTo(wrist) * (1 - 0.5 * (1 - KNOT)), 5);
    a.fromBufferAttribute(before, 9);
    b.fromBufferAttribute(after, 9);
    expect(b.distanceTo(a)).toBe(0);
  });

  it('is drawn in once for every copy of a body, and the file\'s own shape is left alone', () => {
    const one = arm(), source = one.mesh.geometry;
    const two = one.mesh.clone();
    knotHands(one.mesh);
    knotHands(two);
    expect(one.mesh.geometry).toBe(two.geometry);
    expect(one.mesh.geometry).not.toBe(source);
  });
});

/** A hands file as the game reads it: two hands of a wrist, a weapon place and fifteen fingers each, one mesh, and the poses. */
const handsFile = (): GLTF => {
  const scene = new THREE.Group();
  const top = new THREE.Group();
  scene.add(top);
  const bones: THREE.Bone[] = [];
  const turn = (x: number): [number, number, number, number] => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), x).toArray() as [number, number, number, number];
  const poses: Record<string, Record<string, [number, number, number, number]>> = { hold_r: {}, hold_l: {}, cast_l: {} };
  for (const side of ['r', 'l'] as const) {
    const hand = new THREE.Bone();
    hand.name = `hand_${side}`;
    top.add(hand);
    bones.push(hand);
    const place = new THREE.Object3D();
    place.name = `hand_${side}_attach`;
    place.position.set(0, 0.07, 0.03);
    place.rotation.set(0.4, 0.2, 0.9);
    hand.add(place);
    for (const f of FINGERS) {
      const bone = new THREE.Bone();
      bone.name = `${f}_${side}`;
      bone.position.set(0, 0.09, 0);
      hand.add(bone);
      bones.push(bone);
      poses[`hold_${side}`]![bone.name] = turn(1.2);
      if (side === 'l') poses.cast_l![bone.name] = turn(0.1);
    }
  }
  top.userData.poses = poses;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.01, 0, 0, 0, 0.01, 0], 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 16, 0, 0, 0], 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
  top.add(mesh);
  scene.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  return { scene, animations: [] } as unknown as GLTF;
};

/** A body with two hands at the ends of its arms, and a weapon place in each. */
const twoHanded = (): THREE.Group => {
  const root = new THREE.Group();
  for (const [side, x] of [['r', -0.4], ['l', 0.4]] as const) {
    const fore = new THREE.Bone(), hand = new THREE.Bone(), place = new THREE.Object3D();
    fore.name = `lowerarm_${side}`;
    hand.name = `hand_${side}`;
    place.name = `hand_${side}_attach`;
    fore.position.set(x, 1.2, 0);
    hand.position.set(0, 0.25, 0);
    place.position.set(0, 0.1, 0);
    place.rotation.set(Math.PI / 2, 0, 0.3);
    fore.add(hand);
    hand.add(place);
    root.add(fore);
  }
  return root;
};

const angleOf = (node: THREE.Object3D | undefined, x: number): number => node!.quaternion.angleTo(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), x));

describe('hands on a body', () => {
  it('hangs each hand wrist on wrist, and moves what it holds into the fist', () => {
    const body = twoHanded();
    const wore: THREE.Material[] = [];
    const hands = new Hands(handsFile(), body, { r: true, l: false }, (m) => (wore.push(m), m));
    expect(wore).toHaveLength(1);
    body.updateMatrixWorld(true);
    for (const side of ['r', 'l']) {
      const bodyHand = body.getObjectByName(`hand_${side}`)!;
      const grafted = bodyHand.children.find((c) => c.name === `hand_${side}`)!;
      expect(grafted.position.length()).toBe(0);
      // The place a weapon hangs from is where the new hand's own place is, and still turned as it was.
      const place = bodyHand.children.find((c) => c.name === `hand_${side}_attach`)!;
      const fist = grafted.getObjectByName(`hand_${side}_attach`)!;
      expect(place.getWorldPosition(new THREE.Vector3()).distanceTo(fist.getWorldPosition(new THREE.Vector3()))).toBeLessThan(1e-6);
      expect(place.quaternion.angleTo(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0.3)))).toBeLessThan(1e-6);
    }
    expect(body.getObjectByName('hands_mesh') ?? hands.mesh.parent).toBeTruthy();
  });

  it('closes a holding hand round its weapon, opens it while the weapon is thrown, and opens a free hand as a spell leaves it', () => {
    const body = twoHanded();
    const hands = new Hands(handsFile(), body, { r: true, l: false }, (m) => m);
    const right = body.getObjectByName('hand_r')!.getObjectByName('index_02_r');
    const left = body.getObjectByName('hand_l')!.getObjectByName('index_02_l');
    for (let i = 0; i < 30; i++) hands.update(1 / 60);
    expect(angleOf(right, 1.2)).toBeLessThan(1e-4);
    // A free hand at rest eases only a little open and shut.
    expect(angleOf(left, 1.2)).toBeLessThan(0.08);
    hands.cast('r', 1);
    hands.cast('l', 1);
    for (let i = 0; i < 30; i++) hands.update(1 / 60);
    expect(angleOf(right, 1.2)).toBeLessThan(1e-4);
    expect(angleOf(left, 0.1)).toBeLessThan(0.02);
    hands.empty('r', true);
    for (let i = 0; i < 60; i++) hands.update(1 / 60);
    // The right hand opens as the left one does, mirrored.
    expect(angleOf(right, 0.1)).toBeLessThan(0.02);
  });

  it('closes on whatever each hero carries', () => {
    expect(CARRY.warrior.left).toBe('shield');
    expect(CARRY.rogue.left).toBe('knife');
    for (const hero of HERO_IDS) expect(CARRY[hero].right, hero).toBeTruthy();
  });
});
