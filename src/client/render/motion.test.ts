import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { HERO_IDS } from '../../sim/data';
import { EMOTE_MOVES, HELD_MOVES, LOOPED_MOVES, SIGNATURES, VICTORY_POSES } from './emoteMoves';
import { MOVES, buildMove, movesFor } from './moves';
import { runShares } from './rig';
import { turnGap } from './actors';

/** A bare skeleton with the shared bone names, arms out to the sides, legs straight down, facing +z. */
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
    const foot = bone(`foot_${side}`, calf, 0, -0.42);
    bone(`ball_${side}`, foot, 0, -0.06, 0.12);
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

describe('emotes and victory poses', () => {
  const lowestFoot = (scene: THREE.Object3D): number =>
    Math.min(...['foot_l', 'foot_r'].map((n) => scene.getObjectByName(n)!.getWorldPosition(new THREE.Vector3()).y));

  it('start at rest with keys in order; those played once end at rest, and the dance ends where it began', () => {
    for (const [name, move] of Object.entries(EMOTE_MOVES)) {
      expect(move.whole, name).toBe(true);
      expect(move.keys[0]!.at).toBe(0);
      for (let i = 1; i < move.keys.length; i++) expect(move.keys[i]!.at).toBeGreaterThan(move.keys[i - 1]!.at);
      if (LOOPED_MOVES.has(name)) expect(move.keys.at(-1)!.pose, name).toEqual(move.keys[0]!.pose);
      else expect(move.keys[0]!.pose, name).toEqual({});
      if (!HELD_MOVES.has(name) && !LOOPED_MOVES.has(name)) expect(move.keys.at(-1)!.pose, name).toEqual({});
    }
    // Every hero has a gesture of their own and a victory pose, and each pose is held.
    for (const hero of HERO_IDS) {
      expect(EMOTE_MOVES[`emote_${hero}`], hero).toBe(SIGNATURES[hero].move);
      expect(EMOTE_MOVES[`pose_${hero}`]!.keys.at(-1)!.pose).toBe(VICTORY_POSES[hero]);
      expect(HELD_MOVES.has(`pose_${hero}`)).toBe(true);
    }
  });

  it('gives a hero the shared emotes, their own gesture and their own pose, and nobody else\'s', () => {
    const body = skeleton(), shared = clips();
    const names = movesFor(body, shared, ['idle'], 1, 'cleric').map((c) => c.name);
    for (const name of ['emote_wave', 'emote_bow', 'emote_dance', 'emote_sit', 'emote_cleric', 'pose_cleric']) expect(names).toContain(name);
    expect(names).not.toContain('emote_warrior');
    expect(names).not.toContain('pose_rogue');
    // A body made for no hero in particular, as in the studio's old use, has none of them.
    expect(movesFor(body, shared, ['idle']).some((c) => c.name.startsWith('emote_'))).toBe(false);
  });

  it('turns the legs and moves the hips in a move of the whole body, and leaves them alone in the others', () => {
    const body = skeleton(), shared = clips();
    const sit = buildMove('emote_sit', EMOTE_MOVES.emote_sit!, body, shared, ['idle']);
    for (const name of ['thigh_l.quaternion', 'calf_r.quaternion', 'foot_l.quaternion', 'pelvis.position']) expect(sit.tracks.map((t) => t.name)).toContain(name);
    const throwOver = buildMove('throw_over', MOVES.throw_over!, body, shared, ['idle']);
    expect(throwOver.tracks.some((t) => /^(thigh|calf|foot|pelvis)/.test(t.name))).toBe(false);
  });

  it('bends the knees with the feet kept flat and on the ground', () => {
    const body = skeleton(), shared = clips();
    const rest = posed(body, buildMove('pose_druid', EMOTE_MOVES.pose_druid!, body, shared, ['idle']), 0);
    const clip = buildMove('pose_druid', EMOTE_MOVES.pose_druid!, body, shared, ['idle']);
    // Just short of the end, which a clip played round would take for its start.
    const crouched = posed(body, clip, clip.duration - 1e-3);
    // The hips came down, and the lower foot is still on the ground.
    const hips = (scene: THREE.Object3D) => scene.getObjectByName('pelvis')!.getWorldPosition(new THREE.Vector3()).y;
    expect(hips(crouched)).toBeLessThan(hips(rest) - 0.1);
    expect(Math.abs(lowestFoot(crouched) - lowestFoot(rest))).toBeLessThan(0.01);
    for (const name of ['foot_l', 'foot_r']) {
      const flat = rest.getObjectByName(name)!.getWorldQuaternion(new THREE.Quaternion());
      expect(crouched.getObjectByName(name)!.getWorldQuaternion(new THREE.Quaternion()).angleTo(flat)).toBeLessThan(0.02);
    }
  });

  it('gives back the hips\' travel divided by the stride, which the body multiplies it by again', () => {
    const body = skeleton(), shared = clips();
    const at = (clip: THREE.AnimationClip) => {
      const track = clip.tracks.find((t) => t.name === 'pelvis.position')!;
      return track.values.slice(-3);
    };
    const one = at(buildMove('pose_druid', EMOTE_MOVES.pose_druid!, body, shared, ['idle'], 1));
    const two = at(buildMove('pose_druid', EMOTE_MOVES.pose_druid!, body, shared, ['idle'], 2));
    const restY = 1;
    expect(two[1]! - restY).toBeCloseTo((one[1]! - restY) / 2, 4);
  });
});
