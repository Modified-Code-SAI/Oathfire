import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { CALL_IDS } from '../../sim/calls';
import { HERO_IDS } from '../../sim/data';
import { CALL_GESTURE, CALL_MOVES, callMoveOf } from './callMoves';
import { movesFor } from './moves';

/** A bare skeleton with the shared bone names, facing +z, arms hanging out to the sides (+x its left). */
const skeleton = (): GLTF => {
  const scene = new THREE.Group();
  const bone = (name: string, parent: THREE.Object3D, x: number, y: number, z = 0): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const pelvis = bone('pelvis', scene, 0, 1);
  const s1 = bone('spine_01', pelvis, 0, 0.1);
  const s2 = bone('spine_02', s1, 0, 0.15);
  const s3 = bone('spine_03', s2, 0, 0.15);
  const neck = bone('neck_01', s3, 0, 0.2);
  bone('Head', neck, 0, 0.1);
  for (const [side, sign] of [['r', -1], ['l', 1]] as const) {
    const thigh = bone(`thigh_${side}`, pelvis, 0.1 * sign, -0.05);
    const calf = bone(`calf_${side}`, thigh, 0, -0.45);
    bone(`foot_${side}`, calf, 0, -0.42);
    const clavicle = bone(`clavicle_${side}`, s3, 0.05 * sign, 0.15);
    const upper = bone(`upperarm_${side}`, clavicle, 0.15 * sign, 0);
    const lower = bone(`lowerarm_${side}`, upper, 0.28 * sign, 0);
    const hand = bone(`hand_${side}`, lower, 0.25 * sign, 0);
    bone(`hand_${side}_attach`, hand, 0.05 * sign, 0);
  }
  return { scene, animations: [] } as unknown as GLTF;
};

/** Which way a forearm points `at` seconds into a built move, in the body's space. */
const forearmAt = (body: GLTF, clip: THREE.AnimationClip, side: 'l' | 'r', at: number): THREE.Vector3 => {
  const mixer = new THREE.AnimationMixer(body.scene);
  mixer.clipAction(clip).play();
  mixer.setTime(at);
  body.scene.updateMatrixWorld(true);
  const elbow = body.scene.getObjectByName(`lowerarm_${side}`)!.getWorldPosition(new THREE.Vector3());
  const wrist = body.scene.getObjectByName(`hand_${side}`)!.getWorldPosition(new THREE.Vector3());
  mixer.stopAllAction();
  return wrist.sub(elbow).normalize();
};

describe('calls made with the body', () => {
  it('has a gesture for every call, for either arm, each starting and ending at rest within a second and a half', () => {
    for (const call of CALL_IDS) {
      const name = CALL_GESTURE[call];
      for (const move of [CALL_MOVES[name], CALL_MOVES[`${name}_r`]]) {
        expect(move).toBeDefined();
        const keys = move!.keys;
        expect(keys[0]!.at).toBe(0);
        expect(keys[0]!.pose).toEqual({});
        expect(keys[keys.length - 1]!.pose).toEqual({});
        expect(keys[keys.length - 1]!.at).toBeLessThanOrEqual(1.5);
        for (let i = 1; i < keys.length; i++) expect(keys[i]!.at).toBeGreaterThan(keys[i - 1]!.at);
      }
    }
  });

  it('gestures with the free left hand, the warrior with his axe hand as his shield stays up', () => {
    for (const hero of HERO_IDS) {
      const { move, weaponArm } = callMoveOf(hero, 'enemy');
      expect(move).toBe(hero === 'warrior' ? 'call_point_r' : 'call_point');
      expect(weaponArm).toBe(hero === 'warrior');
    }
  });

  it('points along the way the hero looks, with either arm', () => {
    const body = skeleton(), shared = { scene: new THREE.Group(), animations: [new THREE.AnimationClip('idle', 1, [])] } as unknown as GLTF;
    const clips = movesFor(body, shared, ['idle'], 1, 'pyromancer');
    for (const [name, side] of [['call_point', 'l'], ['call_point_r', 'r']] as const) {
      const clip = clips.find((c) => c.name === name)!;
      expect(clip).toBeDefined();
      const ahead = forearmAt(body, clip, side, 0.5);
      expect(ahead.z).toBeGreaterThan(0.9);
    }
    // And the fist goes up for a rally.
    const rally = clips.find((c) => c.name === 'call_rally')!;
    expect(forearmAt(body, rally, 'l', 0.7).y).toBeGreaterThan(0.9);
  });
});
