import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { BACK_RUN, BACK_RUNS, runAllBackward, runBackward } from './backRun';

/** The shared clips as the file has them, read afresh. */
const shared = async (): Promise<GLTF> => {
  const file = readFileSync('public/assets/heroes/shared/anims.glb');
  await MeshoptDecoder.ready;
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '');
};

interface Key { hips: THREE.Vector3; hip: THREE.Vector3; knee: THREE.Vector3; ankle: THREE.Vector3; ball: THREE.Vector3 }

/** Where the hips and one leg's joints are in the world at every key of `clip`, on a copy of the file's skeleton. */
const keysOf = (file: GLTF, clip: THREE.AnimationClip, side: 'l' | 'r'): Key[] => {
  const rig = file.scene.clone(true);
  const mixer = new THREE.AnimationMixer(rig);
  mixer.clipAction(clip).play();
  const at = (name: string): THREE.Vector3 => rig.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
  const times = clip.tracks.find((t) => t.name === 'pelvis.position')!.times;
  return [...times].map((time) => {
    mixer.setTime(Math.min(time, clip.duration - 1e-6));
    rig.updateMatrixWorld(true);
    return { hips: at('pelvis'), hip: at(`thigh_${side}`), knee: at(`calf_${side}`), ankle: at(`foot_${side}`), ball: at(`ball_${side}`) };
  });
};

const values = (clip: THREE.AnimationClip): number[][] => clip.tracks.map((t) => [...t.values]);
const named = (file: GLTF, name: string): THREE.AnimationClip => file.animations.find((c) => c.name === name)!;
const span = (of: number[]): number => Math.max(...of) - Math.min(...of);

describe('running backward', () => {
  it('puts each foot down where and when the clip did, so the pace that keeps a planted foot still is as it was', async () => {
    const before = await shared(), after = await shared();
    runBackward(named(after, 'run_back'), after.scene);
    for (const side of ['l', 'r'] as const) {
      const was = keysOf(before, named(before, 'run_back'), side), now = keysOf(after, named(after, 'run_back'), side);
      const ground = Math.min(...was.map((k) => k.ball.y));
      let stood = 0;
      for (let i = 0; i < was.length; i++) {
        if (was[i]!.ball.y >= ground + BACK_RUN.down) continue;
        stood++;
        expect(now[i]!.ball.distanceTo(was[i]!.ball), `${side} key ${i}`).toBeLessThan(0.004);
      }
      expect(stood).toBeGreaterThan(3);
      // And it never goes under the ground it stands on.
      expect(Math.min(...now.map((k) => k.ball.y))).toBeGreaterThan(ground - 0.004);
    }
  });

  it('keeps the feet low and reaches back less far: no heel flung up behind', async () => {
    const before = await shared(), after = await shared();
    runBackward(named(after, 'run_back'), after.scene);
    for (const side of ['l', 'r'] as const) {
      const was = keysOf(before, named(before, 'run_back'), side), now = keysOf(after, named(after, 'run_back'), side);
      const ground = Math.min(...was.map((k) => k.ball.y));
      const standing = was.filter((k) => k.ball.y < ground + BACK_RUN.down).map((k) => k.ankle);
      const stands = Math.max(...standing.map((a) => a.y)), lands = Math.min(...standing.map((a) => a.z));
      // As the file has it the ankle goes a third of a metre above where it stands, and a quarter beyond where it lands.
      expect(Math.max(...was.map((k) => k.ankle.y)) - stands).toBeGreaterThan(0.3);
      expect(lands - Math.min(...was.map((k) => k.ankle.z))).toBeGreaterThan(0.22);
      expect(Math.max(...now.map((k) => k.ankle.y)) - stands).toBeLessThanOrEqual(BACK_RUN.lift);
      expect(Math.max(...now.map((k) => k.ankle.y)) - stands).toBeGreaterThan(0.08);
      expect(lands - Math.min(...now.map((k) => k.ankle.z))).toBeLessThan(0.14);
      // Low lifts are as they were: nothing that was under a hand's breadth is flattened by more than a little.
      for (let i = 0; i < was.length; i++) {
        const rise = was[i]!.ankle.y - stands;
        if (rise > 0 && rise < 0.04) expect(now[i]!.ankle.y - stands, `${side} key ${i}`).toBeGreaterThan(rise * 0.85);
      }
    }
  });

  it('takes a third out of the bounce of the hips and nothing out of their travel', async () => {
    const before = await shared(), after = await shared();
    runBackward(named(after, 'run_back'), after.scene);
    const was = keysOf(before, named(before, 'run_back'), 'l'), now = keysOf(after, named(after, 'run_back'), 'l');
    expect(span(now.map((k) => k.hips.y)) / span(was.map((k) => k.hips.y))).toBeCloseTo(BACK_RUN.bounce, 2);
    const mean = (keys: Key[]): number => keys.reduce((sum, k) => sum + k.hips.y, 0) / keys.length;
    expect(mean(now)).toBeCloseTo(mean(was), 4);
    for (let i = 0; i < was.length; i++) {
      expect(now[i]!.hips.x).toBeCloseTo(was[i]!.hips.x, 5);
      expect(now[i]!.hips.z).toBeCloseTo(was[i]!.hips.z, 5);
    }
  });

  it('keeps both bones their length and the knee bending forward, and moves as smoothly from key to key as before', async () => {
    const before = await shared(), after = await shared();
    runBackward(named(after, 'run_back'), after.scene);
    for (const side of ['l', 'r'] as const) {
      const was = keysOf(before, named(before, 'run_back'), side), now = keysOf(after, named(after, 'run_back'), side);
      const jump = (keys: Key[], joint: 'knee' | 'ankle'): number => Math.max(...keys.map((k, i) => k[joint].distanceTo(keys[(i + 1) % keys.length]![joint])));
      for (let i = 0; i < now.length; i++) {
        const k = now[i]!;
        expect(k.knee.distanceTo(k.hip)).toBeCloseTo(was[i]!.knee.distanceTo(was[i]!.hip), 4);
        expect(k.ankle.distanceTo(k.knee)).toBeCloseTo(was[i]!.ankle.distanceTo(was[i]!.knee), 4);
        // The knee is ahead of the straight line from hip to ankle (the body faces +z), or the leg is straight.
        const share = (k.knee.y - k.hip.y) / Math.min(-1e-6, k.ankle.y - k.hip.y);
        expect(k.knee.z - (k.hip.z + (k.ankle.z - k.hip.z) * share), `${side} key ${i}`).toBeGreaterThan(-0.01);
      }
      // No joint goes further between two keys than the furthest it went before.
      expect(jump(now, 'ankle')).toBeLessThanOrEqual(jump(was, 'ankle') + 0.002);
      expect(jump(now, 'knee')).toBeLessThanOrEqual(jump(was, 'knee') + 0.01);
    }
  });

  it('touches the run backward only, once, and leaves the skeleton standing as it was', async () => {
    const before = await shared(), after = await shared();
    const stood = (file: GLTF): number[][] => {
      const out: number[][] = [];
      file.scene.traverse((node) => out.push([...node.position.toArray(), ...node.quaternion.toArray()]));
      return out;
    };
    const rest = stood(after);
    runAllBackward(after);
    expect(stood(after)).toEqual(rest);
    expect([...BACK_RUNS]).toEqual(['run_back']);
    for (const clip of after.animations) {
      if (clip.name === 'run_back') expect(values(clip)).not.toEqual(values(named(before, clip.name)));
      else expect(values(clip), clip.name).toEqual(values(named(before, clip.name)));
    }
    // Only the legs and the height of the hips: the back, the arms and the turn of the hips are the clip's own.
    const changed = named(after, 'run_back').tracks.filter((t, i) => String([...t.values]) !== String([...named(before, 'run_back').tracks[i]!.values])).map((t) => t.name).sort();
    expect(changed).toEqual(['calf_l.quaternion', 'calf_r.quaternion', 'foot_l.quaternion', 'foot_r.quaternion', 'pelvis.position', 'thigh_l.quaternion', 'thigh_r.quaternion']);
    const once = values(named(after, 'run_back'));
    runAllBackward(after);
    runBackward(named(after, 'run_back'), after.scene);
    expect(values(named(after, 'run_back'))).toEqual(once);
  });

  it('leaves alone a clip that lacks the keys of a leg', () => {
    const rig = new THREE.Group(), pelvis = new THREE.Bone();
    pelvis.name = 'pelvis';
    rig.add(pelvis);
    const clip = new THREE.AnimationClip('run_back', 1, [new THREE.VectorKeyframeTrack('pelvis.position', [0, 1], [0, 0.9, 0, 0, 0.8, 0])]);
    const was = values(clip);
    expect(values(runBackward(clip, rig))).toEqual(was);
  });
});
