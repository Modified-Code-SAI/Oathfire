import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { atKeys } from './clipRig';
import { JUMP_LEGS, fixAllJumpLegs } from './jumpLegs';
import { standAllTall } from './posture';

const shared = async (): Promise<GLTF> => {
  const file = readFileSync('public/assets/heroes/shared/anims.glb');
  await MeshoptDecoder.ready;
  const gltf = await new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '');
  return standAllTall(gltf);
};

const sampleLeg = (file: GLTF, clip: THREE.AnimationClip, side: 'l' | 'r', times: readonly number[]) => {
  const th = file.scene.getObjectByName(`thigh_${side}`)!;
  const ca = file.scene.getObjectByName(`calf_${side}`)!;
  const qTh = new THREE.Quaternion();
  const qCa = new THREE.Quaternion();
  const out: Array<{
    dTh: THREE.Vector3;
    dCa: THREE.Vector3;
    thZ: THREE.Vector3;
    caZ: THREE.Vector3;
    bendDeg: number;
    cross: THREE.Vector3;
    caQ: THREE.Quaternion;
  }> = [];
  atKeys(clip, file.scene, times, () => {
    th.getWorldQuaternion(qTh);
    ca.getWorldQuaternion(qCa);
    const dTh = new THREE.Vector3(0, 1, 0).applyQuaternion(qTh).normalize();
    const dCa = new THREE.Vector3(0, 1, 0).applyQuaternion(qCa).normalize();
    const thZ = new THREE.Vector3(0, 0, 1).applyQuaternion(qTh).normalize();
    const caZ = new THREE.Vector3(0, 0, 1).applyQuaternion(qCa).normalize();
    const bendDeg = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(dTh.dot(dCa), -1, 1)));
    const cross = new THREE.Vector3().crossVectors(dTh, dCa);
    out.push({ dTh, dCa, thZ, caZ, bendDeg, cross, caQ: ca.quaternion.clone() });
  });
  return out;
};

describe('clean jumping and falling knees', () => {
  it('removes sideways thigh splay, shin axial twist, and extreme over-flexion in jump and fall', async () => {
    const raw = await shared();
    const fixed = fixAllJumpLegs(await shared());

    // Confirm raw jump clip exhibits the severe sideways splay and over-flexion being fixed.
    const rawJump = raw.animations.find((c) => c.name === 'jump')!;
    const rawRight = sampleLeg(raw, rawJump, 'r', [0.33]);
    expect(Math.abs(rawRight[0]!.dTh.x)).toBeGreaterThan(0.7);
    expect(rawRight[0]!.bendDeg).toBeGreaterThan(110);

    for (const clipName of ['jump', 'fall']) {
      const clip = fixed.animations.find((c) => c.name === clipName)!;
      const times = [0, 0.2, 0.4, 0.6, 0.8, 1.0].map((f) => f * clip.duration);

      for (const side of ['l', 'r'] as const) {
        const samples = sampleLeg(fixed, clip, side, times);
        for (let i = 0; i < samples.length; i++) {
          const s = samples[i]!;
          // Thigh stays near the sagittal plane (minimal outward/inward splay).
          expect(Math.abs(s.dTh.x), `${clipName} ${side} t=${times[i]}`).toBeLessThanOrEqual(JUMP_LEGS.maxOutward + 0.02);
          // Knee bends strictly backward in the sagittal plane (cross product aligned with +X, no sideways hinge).
          const crossNorm = s.cross.clone().normalize();
          expect(crossNorm.x, `${clipName} ${side} hinge X`).toBeGreaterThan(0.95);
          expect(Math.abs(crossNorm.z), `${clipName} ${side} hinge Z`).toBeLessThan(0.22);
          // Shin stays free of sideways axial twist (calf local rotation is pure +X hinge).
          expect(s.caQ.x, `${clipName} ${side} calf q.x`).toBeGreaterThan(0);
          expect(Math.abs(s.caQ.y), `${clipName} ${side} calf q.y`).toBeLessThan(1e-4);
          expect(Math.abs(s.caQ.z), `${clipName} ${side} calf q.z`).toBeLessThan(1e-4);
          // Knee bend stays in a natural athletic range (never over-flexed past ~75°).
          expect(s.bendDeg, `${clipName} ${side} bend`).toBeGreaterThanOrEqual(8);
          expect(s.bendDeg, `${clipName} ${side} bend`).toBeLessThanOrEqual(75);
        }
      }
    }
  });

  it('keeps consecutive keyframes hemisphere-aligned, is idempotent, and leaves other clips untouched', async () => {
    const once = fixAllJumpLegs(await shared());
    const jump = once.animations.find((c) => c.name === 'jump')!;
    for (const bone of ['thigh_l', 'calf_l', 'thigh_r', 'calf_r']) {
      const track = jump.tracks.find((t) => t.name === `${bone}.quaternion`)!;
      const qa = new THREE.Quaternion();
      const qb = new THREE.Quaternion();
      for (let i = 1; i < track.times.length; i++) {
        qa.fromArray(track.values, (i - 1) * 4);
        qb.fromArray(track.values, i * 4);
        expect(qa.dot(qb), `${bone} key ${i}`).toBeGreaterThan(0);
      }
    }

    const beforeJumpTh = [...jump.tracks.find((t) => t.name === 'thigh_r.quaternion')!.values];
    const beforeRunTh = [...once.animations.find((c) => c.name === 'run_fwd')!.tracks.find((t) => t.name === 'thigh_r.quaternion')!.values];
    fixAllJumpLegs(once);
    expect([...jump.tracks.find((t) => t.name === 'thigh_r.quaternion')!.values]).toEqual(beforeJumpTh);
    expect([...once.animations.find((c) => c.name === 'run_fwd')!.tracks.find((t) => t.name === 'thigh_r.quaternion')!.values]).toEqual(beforeRunTh);
  });
});
