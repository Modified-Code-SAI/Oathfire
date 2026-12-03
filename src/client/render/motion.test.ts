import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { MOVES, buildMove, movesFor } from './moves';
import { runShares } from './rig';
import { turnGap } from './actors';

/** A bare skeleton with the shared bone names, arms out to the sides, facing +z. */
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
    const clavicle = bone(`clavicle_${side}`, s3, 0.05 * sign, 0.15);
    const upper = bone(`upperarm_${side}`, clavicle, 0.15 * sign, 0);
    const lower = bone(`lowerarm_${side}`, upper, 0.28 * sign, 0);
    const hand = bone(`hand_${side}`, lower, 0.25 * sign, 0);
    const attach = bone(`hand_${side}_attach`, hand, 0.05 * sign, 0);
    attach.rotation.set(0.3, 0, 0.5);
  }
  return { scene, animations: [] } as unknown as GLTF;
};

/** The shared clips, reduced to a standing pose that bends the spine and a shield hold that bends the left elbow. */
const clips = (): GLTF => {
  const bend = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.1).toArray();
  const elbow = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -1.2).toArray();
  const idle = new THREE.AnimationClip('idle', 1, [new THREE.QuaternionKeyframeTrack('spine_02.quaternion', [0, 1], [...bend, ...bend])]);
  const shield = new THREE.AnimationClip('hold_shield', 1, [new THREE.QuaternionKeyframeTrack('lowerarm_l.quaternion', [0, 1], [...elbow, ...elbow])]);
  return { scene: new THREE.Group(), animations: [idle, shield] } as unknown as GLTF;
};

/** Poses a fresh copy of the skeleton at `time` into a clip, as the game's mixer would. */
const posed = (body: GLTF, clip: THREE.AnimationClip, time: number): THREE.Object3D => {
  const scene = body.scene.clone(true);
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(clip).play();
  mixer.setTime(time);
  scene.updateMatrixWorld(true);
  return scene;
};

const along = (scene: THREE.Object3D, from: string, to: string): THREE.Vector3 => {
  const a = scene.getObjectByName(from)!.getWorldPosition(new THREE.Vector3());
  return scene.getObjectByName(to)!.getWorldPosition(new THREE.Vector3()).sub(a).normalize();
};

describe('running in every direction', () => {
  it('runs straight ahead on the forward run alone, and the same when standing', () => {
    expect(runShares(5, 0)).toEqual({ run_fwd: 1, run_back: 0, strafe_l: 0, strafe_r: 0 });
    expect(runShares(0, 0).run_fwd).toBe(1);
  });

  it('shares a diagonal evenly between the two runs it lies between, and never anything else', () => {
    const back = runShares(-3, -3);
    expect(back.run_back).toBeCloseTo(0.5);
    expect(back.strafe_l).toBeCloseTo(0.5);
    expect(back.run_fwd + back.strafe_r).toBe(0);
    for (let a = 0; a < Math.PI * 2; a += 0.3) {
      const s = runShares(Math.cos(a) * 4, Math.sin(a) * 4);
      expect(s.run_fwd + s.run_back + s.strafe_l + s.strafe_r).toBeCloseTo(1);
    }
  });

  it('measures a turn the short way round', () => {
    expect(turnGap(0.1, -0.1)).toBeCloseTo(-0.2);
    expect(turnGap(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2);
    expect(turnGap(-3, 3)).toBeCloseTo(6 - Math.PI * 2);
  });
});

describe('moves made in code', () => {
  it('start and end every move at rest, with keys in order', () => {
    for (const move of Object.values(MOVES)) {
      expect(move.keys[0]!.at).toBe(0);
      expect(move.keys[0]!.pose).toEqual({});
      expect(move.keys.at(-1)!.pose).toEqual({});
      for (let i = 1; i < move.keys.length; i++) expect(move.keys[i]!.at).toBeGreaterThan(move.keys[i - 1]!.at);
    }
  });

  it('makes a clip as long as the move that begins and ends in the body standing at rest', () => {
    const body = skeleton(), shared = clips();
    const clip = buildMove('throw_over', MOVES.throw_over!, body, shared, ['idle']);
    expect(clip.duration).toBeCloseTo(MOVES.throw_over!.keys.at(-1)!.at);
    const spine = clip.tracks.find((t) => t.name === 'spine_02.quaternion')!;
    const rest = shared.animations[0]!.tracks[0]!.values.slice(0, 4);
    for (const at of [0, spine.values.length - 4]) {
      const q = new THREE.Quaternion().fromArray(Array.from(spine.values.slice(at, at + 4)));
      expect(q.angleTo(new THREE.Quaternion().fromArray(Array.from(rest)))).toBeLessThan(1e-4);
    }
  });

  it('points the upper arm and the weapon where each key asks', () => {
    const body = skeleton();
    const move = MOVES.throw_over!;
    const clip = buildMove('throw_over', move, body, clips(), ['idle']);
    for (const key of move.keys.slice(1, -1)) {
      const scene = posed(body, clip, key.at);
      const want = new THREE.Vector3(...key.pose.armR![0]).normalize();
      expect(along(scene, 'upperarm_r', 'lowerarm_r').dot(want)).toBeGreaterThan(0.99);
      const forearm = new THREE.Vector3(...key.pose.armR![1]).normalize();
      expect(along(scene, 'lowerarm_r', 'hand_r').dot(forearm)).toBeGreaterThan(0.99);
    }
  });

  it('leaves a shield arm in its hold', () => {
    const body = skeleton();
    const clip = buildMove('throw_over', MOVES.throw_over!, body, clips(), ['idle', 'hold_shield']);
    const elbow = clip.tracks.find((t) => t.name === 'lowerarm_l.quaternion')!;
    const first = new THREE.Quaternion().fromArray(Array.from(elbow.values.slice(0, 4)));
    for (let i = 4; i < elbow.values.length; i += 4) {
      expect(new THREE.Quaternion().fromArray(Array.from(elbow.values.slice(i, i + 4))).angleTo(first)).toBeLessThan(1e-4);
    }
  });

  it('makes each body its moves once, for each way of standing', () => {
    const body = skeleton(), shared = clips();
    const once = movesFor(body, shared, ['idle']);
    expect(movesFor(body, shared, ['idle'])).toBe(once);
    expect(movesFor(body, shared, ['idle', 'hold_shield'])).not.toBe(once);
    expect(once.map((c) => c.name).sort()).toEqual(Object.keys(MOVES).sort());
  });
});
