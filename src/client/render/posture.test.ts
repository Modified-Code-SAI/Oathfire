import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type BackBone, UPRIGHT, standAllTall, standTall } from './posture';

const BACK: readonly BackBone[] = ['spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head'];

/** A back standing straight up the y line, each bone 10 cm above the one under it, facing +z. */
const back = (): THREE.Object3D => {
  const scene = new THREE.Group();
  let parent: THREE.Object3D = scene;
  for (const name of ['pelvis', ...BACK, 'crown']) {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(0, 0.1, 0);
    parent.add(bone);
    parent = bone;
  }
  return scene;
};

/** A clip that bends each named bone forward by its degrees, and twists the waist on the way, on three keys. */
const stooped = (name: string, bends: Partial<Record<BackBone, number>>): THREE.AnimationClip => {
  const tracks = Object.entries(bends).map(([bone, degrees]) => {
    const keys = [0, 0.3, -0.3].flatMap((twist) =>
      new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(degrees), twist, 0, 'YXZ')).toArray());
    return new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, [0, 0.5, 1], keys);
  });
  return new THREE.AnimationClip(name, 1, tracks);
};

/** How far forward of straight up, in degrees, the bone `name` leans at the clip's first key. */
const lean = (clip: THREE.AnimationClip, name: string): number => {
  const scene = back();
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(clip).play();
  mixer.setTime(0);
  scene.updateMatrixWorld(true);
  const up = new THREE.Vector3(0, 1, 0).transformDirection(scene.getObjectByName(name)!.matrixWorld);
  return THREE.MathUtils.radToDeg(Math.atan2(up.z, up.y));
};

const sum = (by: Partial<Record<BackBone, number>>, bones: readonly BackBone[]): number => bones.reduce((n, b) => n + (by[b] ?? 0), 0);

describe('standing tall', () => {
  it('brings the chest and the head back by what the table says, and no more', () => {
    const bends = { spine_01: 6, spine_02: 14, spine_03: 20, neck_01: 4, Head: 10 };
    for (const [name, by] of Object.entries(UPRIGHT)) {
      const before = stooped(name, bends), after = standTall(stooped(name, bends));
      // The chest is carried by the three bones of the back; the head by those, the neck and itself.
      expect(lean(before, 'spine_03') - lean(after, 'spine_03'), name).toBeCloseTo(sum(by, BACK.slice(0, 3)), 3);
      expect(lean(before, 'Head') - lean(after, 'Head'), name).toBeCloseTo(sum(by, BACK), 3);
    }
  });

  it('never bends anyone over backwards: every clip still leans a little forward, and no face is tipped up', () => {
    // The stoops measured in the shared file, in degrees forward at the chest and at the head, the mean of each clip
    // (tools/anatomy/pitch.py).
    const measured: Record<string, [number, number]> = {
      idle: [16.6, 12.7], spell_ready: [15.2, 18.0], cast_primary: [13.0, 16.6], victory: [21.2, 24.6], dance: [7.5, 13.3],
      walk: [18.3, 14.8], run_fwd: [39.8, 20.7], run_back: [39.8, 20.7], strafe_l: [39.8, 20.7], strafe_r: [39.8, 20.7],
      sprint: [46.9, 22.6], cast_ability: [27.3, 30.6], cast_ult: [28.6, 28.5],
    };
    expect(Object.keys(UPRIGHT).sort()).toEqual(Object.keys(measured).sort());
    for (const [name, [chest, head]] of Object.entries(measured)) {
      const by = UPRIGHT[name]!;
      expect(chest - sum(by, BACK.slice(0, 3)), name).toBeGreaterThan(3);
      expect(head - sum(by, BACK), name).toBeGreaterThan(-2);
    }
  });

  it('names only clips the shared file holds', () => {
    const file = readFileSync('public/assets/heroes/shared/anims.glb');
    const json = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString('utf8')) as { animations: Array<{ name: string }> };
    const names = json.animations.map((a) => a.name);
    for (const name of Object.keys(UPRIGHT)) expect(names, name).toContain(name);
  });

  it('keeps the rest of the movement: the twist of the waist is as it was', () => {
    const before = stooped('run_fwd', { spine_02: 14 }), after = standTall(stooped('run_fwd', { spine_02: 14 }));
    const twist = (clip: THREE.AnimationClip, key: number): number =>
      new THREE.Euler().setFromQuaternion(new THREE.Quaternion().fromArray(clip.tracks[0]!.values, key * 4), 'YXZ').y;
    for (const key of [0, 1, 2]) expect(twist(after, key)).toBeCloseTo(twist(before, key), 5);
    // And every key is still a plain turn.
    for (let i = 0; i < 12; i += 4) expect(new THREE.Quaternion().fromArray(after.tracks[0]!.values, i).length()).toBeCloseTo(1, 5);
  });

  it('straightens a clip once however often it is handed over', () => {
    const clip = standTall(stooped('idle', { spine_03: 20, Head: 10 }));
    const once = clip.tracks.map((t) => [...t.values]);
    standTall(clip);
    standAllTall({ animations: [clip] });
    expect(clip.tracks.map((t) => [...t.values])).toEqual(once);
  });

  it('leaves alone the clips that are bent on purpose, and the bones below the waist', () => {
    for (const name of ['death', 'hit', 'jump', 'fall', 'land']) {
      expect(UPRIGHT[name], name).toBeUndefined();
      const clip = stooped(name, { spine_03: 20 }), was = [...clip.tracks[0]!.values];
      expect([...standTall(clip).tracks[0]!.values]).toEqual(was);
    }
    const legs = new THREE.AnimationClip('idle', 1, [
      new THREE.QuaternionKeyframeTrack('thigh_l.quaternion', [0], [0.1, 0, 0, 0.995]),
      new THREE.VectorKeyframeTrack('pelvis.position', [0], [0, 0.9, 0]),
    ]);
    const was = legs.tracks.map((t) => [...t.values]);
    expect(standTall(legs).tracks.map((t) => [...t.values])).toEqual(was);
  });

  it('names only bones of the back, by whole degrees a body can take', () => {
    for (const [name, by] of Object.entries(UPRIGHT)) {
      for (const [bone, degrees] of Object.entries(by)) {
        expect(BACK, `${name} ${bone}`).toContain(bone);
        expect(degrees, `${name} ${bone}`).toBeGreaterThan(0);
        expect(degrees, `${name} ${bone}`).toBeLessThanOrEqual(15);
      }
    }
  });
});
