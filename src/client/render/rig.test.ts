import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { LEVEL } from './footIk';
import { Beast, Biped } from './rig';

/** A bare hero skeleton facing +z, with legs so foot IK and weight shifting run as in play. */
const skeleton = (): GLTF => {
  const scene = new THREE.Group();
  const bone = (name: string, parent: THREE.Object3D, x: number, y: number, z = 0): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const root = bone('root', scene, 0, 0);
  const pelvis = bone('pelvis', root, 0, 1);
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

/** Constant quaternion track (matching `spine_01.quaternion` in `shared/anims.glb`). */
const constantTrack = (name: string, q = new THREE.Quaternion()): THREE.QuaternionKeyframeTrack =>
  new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, [0, 1], [...q.toArray(), ...q.toArray()]);

/** Slightly moving quaternion track so `spine_02`/`spine_03`/`neck_01` animate as in real clips. */
const gentleTrack = (name: string, axis: THREE.Vector3, angle: number): THREE.QuaternionKeyframeTrack => {
  const a = new THREE.Quaternion();
  const b = new THREE.Quaternion().setFromAxisAngle(axis, angle);
  return new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, [0, 0.5, 1], [...a.toArray(), ...b.toArray(), ...a.toArray()]);
};

/** Clips mirroring `shared/anims.glb`: constant `spine_01`, gentle motion on upper spine, plus attacks and held arm. */
const clips = (): GLTF => {
  const X = new THREE.Vector3(1, 0, 0);
  const Y = new THREE.Vector3(0, 1, 0);
  const idle = new THREE.AnimationClip('idle', 1, [
    constantTrack('pelvis'),
    constantTrack('spine_01'),
    gentleTrack('spine_02', X, 0.03),
    gentleTrack('spine_03', X, 0.04),
    gentleTrack('neck_01', X, 0.02),
    gentleTrack('Head', X, 0.02),
  ]);
  const runFwd = new THREE.AnimationClip('run_fwd', 0.8, [
    constantTrack('pelvis'),
    constantTrack('spine_01', new THREE.Quaternion().setFromAxisAngle(X, -0.05)),
    gentleTrack('spine_02', Y, 0.08),
    gentleTrack('spine_03', Y, 0.1),
    gentleTrack('neck_01', Y, -0.05),
    gentleTrack('Head', Y, -0.05),
  ]);
  const castPrimary = new THREE.AnimationClip('cast_primary', 0.5, [
    constantTrack('pelvis'),
    constantTrack('spine_01'),
    gentleTrack('spine_02', Y, 0.12),
    gentleTrack('spine_03', Y, 0.15),
    gentleTrack('neck_01', Y, -0.08),
    gentleTrack('Head', Y, -0.08),
  ]);
  const holdStaff = new THREE.AnimationClip('hold_staff', 0.5, [constantTrack('upperarm_r')]);
  const staffFire = new THREE.AnimationClip('staff_fire', 0.25, [gentleTrack('upperarm_r', X, -0.2)]);
  return { scene: new THREE.Group(), animations: [idle, runFwd, castPrimary, holdStaff, staffFire] } as unknown as GLTF;
};

/** World yaw of a bone's +z facing vector, in radians. */
const worldYaw = (bone: THREE.Object3D): number => {
  const q = bone.getWorldQuaternion(new THREE.Quaternion());
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  return Math.atan2(fwd.x, fwd.z);
};

describe('Biped upper-torso stability', () => {
  it('does not accumulate twist or pitch on constant-track spine bones while standing still past weight convergence', () => {
    const biped = new Biped(skeleton(), clips(), { light: false, holdRight: true, holdLeft: false, hero: 'warrior' });
    const holder = new THREE.Group();
    holder.rotation.y = 0.9;
    holder.add(biped.root);
    biped.standOn(LEVEL, true);

    const s1 = biped.node('spine_01')!;
    const s3 = biped.node('spine_03')!;
    const neck = biped.node('neck_01')!;
    const twist = 0.45;
    const pitch = 0.25;

    // 500 frames (~8.3s at 60 FPS) pushes `idle` past its IEEE-754 weight fixed point (~376 frames),
    // where Three.js PropertyMixer stops writing constant tracks such as `spine_01.quaternion`.
    for (let i = 0; i < 500; i++) {
      biped.update(1 / 60, pitch, twist);
      holder.updateMatrixWorld(true);
      const s1Yaw = Math.atan2(Math.sin(worldYaw(s1) - holder.rotation.y), Math.cos(worldYaw(s1) - holder.rotation.y));
      const neckYaw = Math.atan2(Math.sin(worldYaw(neck) - holder.rotation.y), Math.cos(worldYaw(neck) - holder.rotation.y));
      expect(s1Yaw).toBeCloseTo(twist * 0.3, 1);
      expect(neckYaw).toBeCloseTo(twist, 1);
      const s3LocalY = new THREE.Euler().setFromQuaternion(s3.quaternion, 'YXZ').y;
      expect(Math.abs(s3LocalY)).toBeLessThan(0.35);
    }

    // Returning twist and pitch to 0 cleanly untwists on the very next frame even when tracks are unchanged.
    biped.update(1 / 60, 0, 0);
    holder.updateMatrixWorld(true);
    const s1Rest = Math.atan2(Math.sin(worldYaw(s1) - holder.rotation.y), Math.cos(worldYaw(s1) - holder.rotation.y));
    expect(Math.abs(s1Rest)).toBeLessThan(0.05);
    biped.dispose();
  });

  it('keeps the upper torso completely stable when paused (dt = 0) with active twist, pitch, and recoil sway', () => {
    const biped = new Biped(skeleton(), clips(), { light: false, holdRight: true, holdLeft: false, hero: 'pyromancer' });
    const holder = new THREE.Group();
    holder.rotation.y = -0.6;
    holder.add(biped.root);
    biped.standOn(LEVEL, true);

    // Warm up into a standing pose with active recoil sway, then pause (dt = 0) as in the Esc pause menu.
    biped.recoil(4.5);
    for (let i = 0; i < 15; i++) biped.update(1 / 60, 0.3, 0.35);

    const bones = ['spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head'].map((n) => biped.node(n)!);
    biped.update(0, 0.3, 0.35);
    const frozen = bones.map((b) => b.quaternion.clone());

    for (let i = 0; i < 120; i++) {
      biped.update(0, 0.3, 0.35);
      for (let k = 0; k < bones.length; k++) {
        expect(bones[k]!.quaternion.angleTo(frozen[k]!)).toBeLessThan(1e-5);
      }
    }
    biped.dispose();
  });

  it('never spins the upper torso during repeated shots, thrusts, and recoil while standing with waist twist', () => {
    const biped = new Biped(skeleton(), clips(), { light: false, holdRight: true, holdLeft: false, hero: 'warrior' });
    const holder = new THREE.Group();
    holder.rotation.y = 1.2;
    holder.add(biped.root);
    biped.standOn(LEVEL, true);

    const s1 = biped.node('spine_01')!;
    const twist = 0.5;

    // Repeated thrusts + recoil past idle weight convergence.
    for (let i = 0; i < 450; i++) {
      if (i % 10 === 0) {
        biped.recoil(3.5);
        biped.thrust();
      }
      biped.update(1 / 60, 0.15, twist);
      const localY = Math.abs(new THREE.Euler().setFromQuaternion(s1.quaternion, 'YXZ').y);
      expect(localY).toBeLessThan(0.45);
    }

    // Repeated constant-spine_01 casts (`cast_primary`), then running forward and back to idle.
    for (let i = 0; i < 180; i++) {
      if (i % 12 === 0) biped.shot('cast_primary', false, 1.2);
      biped.update(1 / 60, 0.15, twist);
      const localY = Math.abs(new THREE.Euler().setFromQuaternion(s1.quaternion, 'YXZ').y);
      expect(localY).toBeLessThan(0.45);
    }

    biped.run(5, 0);
    for (let i = 0; i < 30; i++) biped.update(1 / 60, 0, 0);
    biped.setLoop('idle', 1, 0.18);
    for (let i = 0; i < 60; i++) biped.update(1 / 60, 0, 0);
    expect(Math.abs(new THREE.Euler().setFromQuaternion(s1.quaternion, 'YXZ').y)).toBeLessThan(0.1);
    biped.dispose();
  });

  it('evicts completed one-shot actions from chestShots after they fade out', () => {
    const biped = new Biped(skeleton(), clips(), { light: false, holdRight: true, holdLeft: false, hero: 'warrior' });
    biped.shot('cast_primary', false, 1.5, 0.06);
    for (let i = 0; i < 90; i++) biped.update(1 / 60);
    const chestShots = (biped as unknown as { chestShots: Set<THREE.AnimationAction> }).chestShots;
    expect(chestShots.size).toBe(0);
    biped.dispose();
  });
});

/** Minimal quadruped rig with a moving leg bone (`thigh_l`) for testing Beast airborne pose clamping. */
const beastFixture = (withJump: boolean): GLTF => {
  const scene = new THREE.Group();
  const root = new THREE.Bone();
  root.name = 'root';
  scene.add(root);
  const leg = new THREE.Bone();
  leg.name = 'thigh_l';
  root.add(leg);

  const X = new THREE.Vector3(1, 0, 0);
  const idle = new THREE.AnimationClip('idle', 1, [gentleTrack('thigh_l', X, 0.08)]);
  const run = new THREE.AnimationClip('run', 0.6, [gentleTrack('thigh_l', X, 0.9)]);
  const attack = new THREE.AnimationClip('attack', 0.3, [gentleTrack('thigh_l', X, -0.4)]);
  const animations = [idle, run, attack];
  if (withJump) {
    const q0 = new THREE.Quaternion();
    const qLeap = new THREE.Quaternion().setFromAxisAngle(X, -0.7);
    animations.push(new THREE.AnimationClip('jump', 0.4, [
      new THREE.QuaternionKeyframeTrack('thigh_l.quaternion', [0, 0.3, 0.4], [...q0.toArray(), ...qLeap.toArray(), ...qLeap.toArray()]),
    ]));
  }
  return { scene, animations } as unknown as GLTF;
};

describe('Beast airborne leg animation', () => {
  it('stops Cat legs in the clamped jump pose while midair and resumes running on landing', () => {
    const cat = new Beast(beastFixture(true), false);
    const leg = cat.root.getObjectByName('thigh_l')!;

    // Running on the ground moves the legs continuously.
    cat.setLoop('run', 1, 0);
    cat.update(0.15);
    const runA = leg.quaternion.clone();
    cat.update(0.15);
    expect(leg.quaternion.angleTo(runA)).toBeGreaterThan(0.1);

    // Jumping enters airborne state and holds the clamped leap pose still even if setLoop('run') is called.
    cat.jump();
    expect(cat.isAirborne).toBe(true);
    cat.setLoop('run', 1, 0);
    for (let i = 0; i < 30; i++) cat.update(1 / 60);
    const heldPose = leg.quaternion.clone();
    for (let i = 0; i < 30; i++) {
      cat.update(1 / 60);
      expect(leg.quaternion.angleTo(heldPose)).toBeLessThan(1e-4);
    }

    // Landing restores ground locomotion cleanly.
    cat.setAirborne(false);
    cat.setLoop('run', 1, 0);
    cat.update(0.15);
    const afterLandA = leg.quaternion.clone();
    cat.update(0.15);
    expect(leg.quaternion.angleTo(afterLandA)).toBeGreaterThan(0.1);
    cat.dispose();
  });

  it('freezes Bear legs still while midair (even after a midair swipe) and resumes running on landing', () => {
    const bear = new Beast(beastFixture(false), false);
    const leg = bear.root.getObjectByName('thigh_l')!;

    bear.setLoop('run', 1, 0);
    bear.update(0.15);
    const runA = leg.quaternion.clone();
    bear.update(0.15);
    expect(leg.quaternion.angleTo(runA)).toBeGreaterThan(0.1);

    // Entering the air stops legs still.
    bear.setAirborne(true, 0);
    for (let i = 0; i < 15; i++) bear.update(1 / 60);
    const stillPose = leg.quaternion.clone();
    for (let i = 0; i < 30; i++) {
      bear.update(1 / 60);
      expect(leg.quaternion.angleTo(stillPose)).toBeLessThan(1e-4);
    }

    // A midair attack finishes back into the frozen airborne pose rather than restarting run.
    bear.shot('attack', 0);
    for (let i = 0; i < 40; i++) bear.update(1 / 60);
    const afterShot = leg.quaternion.clone();
    for (let i = 0; i < 20; i++) {
      bear.update(1 / 60);
      expect(leg.quaternion.angleTo(afterShot)).toBeLessThan(1e-4);
    }

    // Landing resumes running immediately.
    bear.setAirborne(false);
    bear.setLoop('run', 1, 0);
    bear.update(0.15);
    const landedA = leg.quaternion.clone();
    bear.update(0.15);
    expect(leg.quaternion.angleTo(landedA)).toBeGreaterThan(0.1);
    bear.dispose();
  });
});

