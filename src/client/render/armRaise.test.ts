import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { raiseAllClean } from './armRaise';
import { atKeys } from './clipRig';
import { standAllTall } from './posture';

/** The shared clips as the file has them, read afresh and straightened as `loadClips` does. */
const shared = async (): Promise<GLTF> => {
  const file = readFileSync('public/assets/heroes/shared/anims.glb');
  await MeshoptDecoder.ready;
  const gltf = await new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '');
  return standAllTall(gltf);
};

/** Samples `upperarm_r` and `lowerarm_r` world axes and local elbow quaternion across `times`. */
const sampleArm = (file: GLTF, clip: THREE.AnimationClip, times: readonly number[]) => {
  const up = file.scene.getObjectByName('upperarm_r')!;
  const lo = file.scene.getObjectByName('lowerarm_r')!;
  const qUp = new THREE.Quaternion();
  const qLo = new THREE.Quaternion();
  const out: Array<{ upY: THREE.Vector3; upZ: THREE.Vector3; loY: THREE.Vector3; loZ: THREE.Vector3; loQ: THREE.Quaternion }> = [];
  atKeys(clip, file.scene, times, () => {
    up.getWorldQuaternion(qUp);
    lo.getWorldQuaternion(qLo);
    out.push({
      upY: new THREE.Vector3(0, 1, 0).applyQuaternion(qUp).normalize(),
      upZ: new THREE.Vector3(0, 0, 1).applyQuaternion(qUp).normalize(),
      loY: new THREE.Vector3(0, 1, 0).applyQuaternion(qLo).normalize(),
      loZ: new THREE.Vector3(0, 0, 1).applyQuaternion(qLo).normalize(),
      loQ: lo.quaternion.clone(),
    });
  });
  return out;
};

describe('raising the right arm cleanly in victory', () => {
  it('keeps the raised upper arm and forearm oriented forward-inward without backwards elbow bend or twist', async () => {
    const raw = await shared();
    const fixed = raiseAllClean(await shared());
    const rawVic = raw.animations.find((c) => c.name === 'victory')!;
    const fixVic = fixed.animations.find((c) => c.name === 'victory')!;

    const raisedTimes = [0.35, 0.5, 0.7, 0.85, 1.1, 1.4, 1.7, 1.9];
    const before = sampleArm(raw, rawVic, raisedTimes);
    const after = sampleArm(fixed, fixVic, raisedTimes);

    for (let i = 0; i < raisedTimes.length; i++) {
      const b = before[i]!;
      const a = after[i]!;
      // Raw clip had the inner elbow/palm twisted outward (-X) and backwards (-Z) with negative elbow X bend.
      expect(b.loZ.x).toBeLessThan(-0.7);
      // Fixed clip keeps the exact raised arm silhouette while turning front/palm forward and slightly inward.
      expect(a.upY.dot(b.upY)).toBeGreaterThan(0.999);
      expect(a.loY.dot(b.loY)).toBeGreaterThan(0.999);
      expect(a.upZ.z).toBeGreaterThan(0.75);
      expect(a.loZ.z).toBeGreaterThan(0.75);
      expect(a.loZ.x).toBeGreaterThan(0.15);
      // No backwards elbow hyperextension or backwards forearm pronation.
      expect(a.loQ.x).toBeGreaterThanOrEqual(-1e-3);
      expect(Math.abs(a.loQ.y)).toBeLessThan(0.05);
    }
  });

  it('preserves the lowered start pose, removes quaternion sign flips, and lowers cleanly out to the right on fade-out', async () => {
    const raw = await shared();
    const fixed = raiseAllClean(await shared());
    const rawVic = raw.animations.find((c) => c.name === 'victory')!;
    const fixVic = fixed.animations.find((c) => c.name === 'victory')!;
    const hold = fixed.animations.find((c) => c.name === 'hold_staff')!;

    // Lowered start frame (t = 0) is untouched.
    const [b0] = sampleArm(raw, rawVic, [0]);
    const [a0] = sampleArm(fixed, fixVic, [0]);
    expect(a0!.upZ.dot(b0!.upZ)).toBeGreaterThan(0.9999);
    expect(a0!.loZ.dot(b0!.loZ)).toBeGreaterThan(0.9999);

    // No consecutive quaternion hemisphere flips on upperarm_r or lowerarm_r.
    for (const bone of ['upperarm_r', 'lowerarm_r']) {
      const track = fixVic.tracks.find((t) => t.name === `${bone}.quaternion`)!;
      const qa = new THREE.Quaternion();
      const qb = new THREE.Quaternion();
      for (let i = 1; i < track.times.length; i++) {
        qa.fromArray(track.values, (i - 1) * 4);
        qb.fromArray(track.values, i * 4);
        expect(qa.dot(qb), `${bone} key ${i}`).toBeGreaterThan(0);
      }
    }

    // Fading back from victory[end] to hold_staff[0] lowers out to the right (-X) with front facing forward (+Z).
    const upTrack = fixVic.tracks.find((t) => t.name === 'upperarm_r.quaternion')!;
    const holdUpTrack = hold.tracks.find((t) => t.name === 'upperarm_r.quaternion')!;
    const vEnd = new THREE.Quaternion().fromArray(upTrack.values, (upTrack.times.length - 1) * 4);
    const hStart = new THREE.Quaternion().fromArray(holdUpTrack.values, 0);
    const cl = fixed.scene.getObjectByName('clavicle_r')!;
    const qClW = new THREE.Quaternion();
    atKeys(fixVic, fixed.scene, [fixVic.duration], () => cl.getWorldQuaternion(qClW));
    const midWorld = qClW.clone().multiply(vEnd.clone().slerp(hStart, 0.5));
    const midDir = new THREE.Vector3(0, 1, 0).applyQuaternion(midWorld);
    const midFront = new THREE.Vector3(0, 0, 1).applyQuaternion(midWorld);
    expect(midDir.x).toBeLessThan(-0.9);
    expect(midFront.z).toBeGreaterThan(0.85);
  });

  it('is idempotent and leaves every other clip untouched', async () => {
    const once = raiseAllClean(await shared());
    const vicOnceUp = [...once.animations.find((c) => c.name === 'victory')!.tracks.find((t) => t.name === 'upperarm_r.quaternion')!.values];
    const vicOnceLo = [...once.animations.find((c) => c.name === 'victory')!.tracks.find((t) => t.name === 'lowerarm_r.quaternion')!.values];
    const idleBefore = [...once.animations.find((c) => c.name === 'idle')!.tracks.find((t) => t.name === 'upperarm_r.quaternion')!.values];

    raiseAllClean(once);
    const vicTwiceUp = [...once.animations.find((c) => c.name === 'victory')!.tracks.find((t) => t.name === 'upperarm_r.quaternion')!.values];
    const vicTwiceLo = [...once.animations.find((c) => c.name === 'victory')!.tracks.find((t) => t.name === 'lowerarm_r.quaternion')!.values];
    expect(vicTwiceUp).toEqual(vicOnceUp);
    expect(vicTwiceLo).toEqual(vicOnceLo);

    const raw = await shared();
    const rawIdle = [...raw.animations.find((c) => c.name === 'idle')!.tracks.find((t) => t.name === 'upperarm_r.quaternion')!.values];
    expect(idleBefore).toEqual(rawIdle);
  });
});
