import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { CARRY_ARM, addSwing, aheadTurn, armSwing, leanOf, sideOf, turnOf, uprightTurn } from './carry';
import { Biped } from './rig';

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const about = (axis: THREE.Vector3, angle: number): THREE.Quaternion => new THREE.Quaternion().setFromAxisAngle(axis, angle);

describe('what a held arm is turned by', () => {
  it('reads a chest that stands straight as no lean and no turn, and a bowed or turned one by its angle', () => {
    expect(leanOf(Y.clone())).toBeCloseTo(0, 9);
    expect(sideOf(new THREE.Vector3(0, 0, 1))).toBeCloseTo(0, 9);
    // About the side-to-side line, a positive turn tips the top forward; about the upright line, it faces the chest left.
    expect(leanOf(Y.clone().applyQuaternion(about(X, 0.4)))).toBeCloseTo(0.4, 6);
    expect(sideOf(new THREE.Vector3(0, 0, 1).applyQuaternion(about(Y, 0.3)))).toBeCloseTo(0.3, 6);
    expect(leanOf(Y.clone().applyQuaternion(about(X, -0.2)))).toBeCloseTo(-0.2, 6);
  });

  it('leaves the arm alone while the body stands, and turns it back by most of a lean or a turn of the chest', () => {
    expect(uprightTurn(CARRY_ARM.standing)).toBeCloseTo(0, 9);
    expect(aheadTurn(0)).toBeCloseTo(0, 9);
    expect(uprightTurn(CARRY_ARM.standing + 0.5)).toBeCloseTo(-0.5 * CARRY_ARM.upright, 9);
    expect(aheadTurn(0.5)).toBeCloseTo(-0.5 * CARRY_ARM.ahead, 9);
    expect(aheadTurn(-0.5)).toBeCloseTo(0.5 * CARRY_ARM.ahead, 9);
    // Some of the chest's lean stays in what is held: nobody carries a staff bolt upright at a run.
    expect(CARRY_ARM.upright).toBeGreaterThan(0.5);
    expect(CARRY_ARM.upright).toBeLessThan(1);
    expect(CARRY_ARM.ahead).toBeGreaterThan(0.4);
    expect(CARRY_ARM.ahead).toBeLessThan(1);
  });

  it('never turns an arm past what a shoulder allows, however the chest is thrown about', () => {
    for (const lean of [-3, -1.5, 1.5, 3]) {
      expect(Math.abs(uprightTurn(lean))).toBeLessThanOrEqual(CARRY_ARM.most);
      expect(Math.abs(aheadTurn(lean))).toBeLessThanOrEqual(CARRY_ARM.most);
    }
    expect(CARRY_ARM.most).toBeLessThan(Math.PI / 2);
  });

  it('writes a turn as the quaternion of its axis and angle', () => {
    const q = turnOf(new THREE.Vector3(0.3, -0.4, 0.2), new THREE.Quaternion());
    const axis = new THREE.Vector3(0.3, -0.4, 0.2);
    expect(q.angleTo(about(axis.clone().normalize(), axis.length()))).toBeLessThan(1e-6);
    expect(turnOf(new THREE.Vector3(), new THREE.Quaternion(1, 0, 0, 0)).angleTo(new THREE.Quaternion())).toBeLessThan(1e-9);
  });
});

/** A clip a second long that swings the right upper arm forward and back about x by `reach` each way of a mean of `mean`. */
const swinging = (reach: number, mean = 0.7, keys = 9): THREE.AnimationClip => {
  const times: number[] = [], values: number[] = [];
  for (let i = 0; i < keys; i++) {
    times.push(i / (keys - 1));
    values.push(...about(X, mean + reach * Math.sin((i / (keys - 1)) * Math.PI * 2)).toArray());
  }
  return new THREE.AnimationClip('run_fwd', 1, [new THREE.QuaternionKeyframeTrack('upperarm_r.quaternion', times, values)]);
};

describe('the swing a clip gives a free arm', () => {
  it('is the arm\'s turn away from where it is on average, so an arm held still has none', () => {
    const swing = armSwing(swinging(0.6, 0.7, 33), 'upperarm_r')!;
    const at = (t: number): THREE.Vector3 => addSwing(swing, t, 1, new THREE.Vector3());
    // A quarter of the way round it is furthest forward, three quarters furthest back, and half way at its mean.
    expect(at(0.25).x).toBeCloseTo(0.6, 2);
    expect(at(0.75).x).toBeCloseTo(-0.6, 2);
    expect(at(0.5).length()).toBeLessThan(0.02);
    expect(Math.abs(at(0.25).y) + Math.abs(at(0.25).z)).toBeLessThan(1e-3);
    // The mean pose itself, however far from the rest pose, is not part of it.
    const still = armSwing(swinging(0, 1.1), 'upperarm_r')!;
    for (const t of [0, 0.3, 0.8]) expect(addSwing(still, t, 1, new THREE.Vector3()).length()).toBeLessThan(1e-6);
  });

  it('goes round with the clip, takes a share, and adds to what is there', () => {
    const swing = armSwing(swinging(0.5), 'upperarm_r')!;
    const once = addSwing(swing, 0.2, 1, new THREE.Vector3());
    expect(addSwing(swing, 3.2, 1, new THREE.Vector3()).distanceTo(once)).toBeLessThan(1e-6);
    expect(addSwing(swing, -0.8, 1, new THREE.Vector3()).distanceTo(once)).toBeLessThan(1e-6);
    expect(addSwing(swing, 0.2, 0.25, new THREE.Vector3()).distanceTo(once.clone().multiplyScalar(0.25))).toBeLessThan(1e-9);
    expect(addSwing(swing, 0.2, 1, new THREE.Vector3(1, 2, 3)).sub(once).distanceTo(new THREE.Vector3(1, 2, 3))).toBeLessThan(1e-9);
  });

  it('has none for a bone the clip does not move, and is worked out once for a clip', () => {
    const clip = swinging(0.5);
    expect(armSwing(clip, 'upperarm_l')).toBeNull();
    expect(armSwing(clip, 'upperarm_r')).toBe(armSwing(clip, 'upperarm_r'));
  });

  it('reads the same turn written either way round as one turn', () => {
    const clip = swinging(0.5);
    const flipped = clip.clone();
    const values = flipped.tracks[0]!.values;
    for (let i = 8; i < 12; i++) values[i] = -values[i]!;
    const a = armSwing(clip, 'upperarm_r')!, b = armSwing(flipped, 'upperarm_r')!;
    for (const t of [0.1, 0.25, 0.6]) expect(addSwing(a, t, 1, new THREE.Vector3()).distanceTo(addSwing(b, t, 1, new THREE.Vector3()))).toBeLessThan(1e-4);
  });
});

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
    bone(`hand_${side}_attach`, hand, 0.05 * sign, 0);
  }
  return { scene, animations: [] } as unknown as GLTF;
};

const still = (name: string, bone: string, turn: THREE.Quaternion): THREE.AnimationClip =>
  new THREE.AnimationClip(name, 1, [new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, [0, 1], [...turn.toArray(), ...turn.toArray()])]);

/**
 * The shared clips, reduced: standing still; a run that bows the chest `lean` forward and holds it turned `side` to
 * the left, and swings the right arm by `reach`; and the two holds, each an elbow bent.
 */
const clips = (lean: number, side: number, reach = 0): GLTF => {
  const chest = new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, side, 0, 'YXZ'));
  const run = still('run_fwd', 'spine_02', chest);
  run.tracks.push(...swinging(reach, 0.2).tracks);
  const animations = [
    still('idle', 'spine_02', new THREE.Quaternion()), run,
    still('hold_staff', 'lowerarm_r', about(Y, 1.2)), still('hold_shield', 'lowerarm_l', about(Y, -1.2)),
  ];
  return { scene: new THREE.Group(), animations } as unknown as GLTF;
};

const turnIn = (biped: Biped, bone: string): THREE.Quaternion => {
  biped.root.updateMatrixWorld(true);
  return biped.root.getObjectByName(bone)!.getWorldQuaternion(new THREE.Quaternion());
};

/** A body that stood a while and then ran a while: how far its chest and each hand turned between the two, in radians. */
const ran = (lean: number, side: number, holds: boolean, reach = 0): { chest: number; right: number; left: number } => {
  const biped = new Biped(skeleton(), clips(lean, side, reach), { light: false, holdRight: holds, holdLeft: holds });
  for (let i = 0; i < 30; i++) biped.update(1 / 30);
  const before = ['spine_03', 'hand_r', 'hand_l'].map((bone) => turnIn(biped, bone));
  biped.run(5, 0, 0);
  // A whole number of strides on, so the arm's own swing is back where it began.
  for (let i = 0; i < 60; i++) biped.update(1 / 30);
  const after = ['spine_03', 'hand_r', 'hand_l'].map((bone) => turnIn(biped, bone));
  const [chest, right, left] = before.map((q, i) => q.angleTo(after[i]!));
  return { chest: chest!, right: right!, left: left! };
};

describe('a body that holds a weapon and a shield', () => {
  it('keeps them nearly as they stood while its chest bows into a run and turns with the stride', () => {
    for (const [lean, side] of [[0.5, 0], [0, 0.45], [0.4, -0.4], [0.8, 0.3]] as const) {
      const held = ran(lean, side, true);
      // The chest went a long way; the breath and bearing laid over it are a degree or two.
      expect(held.chest, `${lean} ${side}`).toBeGreaterThan(Math.hypot(lean, side) * 0.8);
      expect(held.right, `staff ${lean} ${side}`).toBeLessThan(held.chest * 0.42);
      expect(held.left, `shield ${lean} ${side}`).toBeLessThan(held.chest * 0.42);
    }
  });

  it('lets free hands go with the chest as the clips have them', () => {
    const free = ran(0.5, 0.3, false);
    expect(free.right).toBeGreaterThan(free.chest * 0.9);
    expect(free.left).toBeGreaterThan(free.chest * 0.9);
  });

  it('pumps the weapon arm by a share of a free arm\'s swing, in step with it', () => {
    const reach = 0.6;
    const hand = (holds: boolean, frames: number): THREE.Quaternion => {
      const biped = new Biped(skeleton(), clips(0, 0, reach), { light: false, holdRight: holds, holdLeft: false });
      biped.run(5, 0, 0);
      for (let i = 0; i < frames; i++) biped.update(1 / 60);
      return turnIn(biped, 'upperarm_r');
    };
    // The same two moments of the stride for both bodies: the clips run at one pace for one body.
    const free = hand(false, 60).angleTo(hand(false, 75)), held = hand(true, 60).angleTo(hand(true, 75));
    expect(free).toBeGreaterThan(0.3);
    expect(held).toBeGreaterThan(free * CARRY_ARM.swing * 0.6);
    expect(held).toBeLessThan(free * CARRY_ARM.swing * 1.4);
  });
});
