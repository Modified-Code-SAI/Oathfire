import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { SIDE_RUN, runAllSideways, runSideways } from './sideRun';

/** The shared clips as the file has them, read afresh. */
const shared = async (): Promise<GLTF> => {
  const file = readFileSync('public/assets/heroes/shared/anims.glb');
  await MeshoptDecoder.ready;
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '');
};

interface Step { speed: number; heading: number; toes: number }

/**
 * How the ball of each foot travels while it is down in `clip`, on the file's own skeleton: its speed in metres a
 * second, the way it goes in degrees round from straight ahead (+z) toward the body's left (+x), and the way the
 * toes point.
 */
const steps = (file: GLTF, clip: THREE.AnimationClip): Record<'l' | 'r', Step> => {
  const mixer = new THREE.AnimationMixer(file.scene);
  mixer.clipAction(clip).play();
  const n = 56;
  const none = (): THREE.Vector3[] => [];
  const balls = { l: none(), r: none() }, ankles = { l: none(), r: none() };
  for (let i = 0; i < n; i++) {
    mixer.setTime((i / n) * clip.duration);
    file.scene.updateMatrixWorld(true);
    for (const side of ['l', 'r'] as const) {
      balls[side].push(file.scene.getObjectByName(`ball_${side}`)!.getWorldPosition(new THREE.Vector3()));
      ankles[side].push(file.scene.getObjectByName(`foot_${side}`)!.getWorldPosition(new THREE.Vector3()));
    }
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(file.scene);
  const out = {} as Record<'l' | 'r', Step>;
  for (const side of ['l', 'r'] as const) {
    const ball = balls[side], low = Math.min(...ball.map((p) => p.y));
    const travel = new THREE.Vector3(), toes = new THREE.Vector3();
    let down = 0;
    for (let i = 0; i < n; i++) {
      const next = ball[(i + 1) % n]!, before = ball[(i + n - 1) % n]!;
      if (ball[i]!.y > low + 0.02 || next.y > low + 0.02 || before.y > low + 0.02) continue;
      travel.add(next).sub(before);
      toes.add(ball[i]!).sub(ankles[side][i]!);
      down++;
    }
    expect(down, `${clip.name} ${side} down`).toBeGreaterThan(2);
    travel.multiplyScalar(n / (2 * down * clip.duration));
    out[side] = { speed: Math.hypot(travel.x, travel.z), heading: THREE.MathUtils.radToDeg(Math.atan2(travel.x, travel.z)), toes: THREE.MathUtils.radToDeg(Math.atan2(toes.x, toes.z)) };
  }
  return out;
};

/** A pelvis turned and tipped, with a thigh, a shin and a foot hanging from it, under a root laid on its back as the file's is. */
const leg = (): THREE.Object3D => {
  const scene = new THREE.Group();
  const bone = (name: string, parent: THREE.Object3D, y: number): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(0, y, 0);
    parent.add(b);
    return b;
  };
  const root = bone('root', scene, 0);
  root.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  const pelvis = bone('pelvis', root, 0.9);
  for (const side of ['l', 'r']) bone(`foot_${side}`, bone(`calf_${side}`, bone(`thigh_${side}`, pelvis, 0), 0.4), 0.43);
  return scene;
};

const q = (x: number, y: number, z: number): number[] => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ')).toArray();

/** A clip that tips and turns the hips differently on each of three keys, and swings both thighs. */
const striding = (name: string): THREE.AnimationClip => new THREE.AnimationClip(name, 1, [
  new THREE.QuaternionKeyframeTrack('pelvis.quaternion', [0, 0.5, 1], [...q(1.4, 0.2, 0.1), ...q(1.7, -0.3, 0.2), ...q(1.5, 0.1, -0.2)]),
  new THREE.QuaternionKeyframeTrack('thigh_l.quaternion', [0, 0.5, 1], [...q(2.6, 0, 0.1), ...q(3.3, 0.1, 0), ...q(2.9, 0, 0)]),
  new THREE.QuaternionKeyframeTrack('thigh_r.quaternion', [0, 0.25, 1], [...q(3.3, 0, 0), ...q(2.7, 0, -0.1), ...q(3.1, 0.2, 0)]),
  new THREE.QuaternionKeyframeTrack('calf_l.quaternion', [0, 1], [...q(0.4, 0, 0), ...q(0.9, 0, 0)]),
  new THREE.VectorKeyframeTrack('pelvis.position', [0, 1], [0, 0.9, 0, 0, 0.8, 0]),
]);

/** Where the bone `name` points in the world (along its own y, toward its child) at `time` into `clip`. */
const pointing = (rig: THREE.Object3D, clip: THREE.AnimationClip, name: string, time: number): THREE.Vector3 => {
  const mixer = new THREE.AnimationMixer(rig);
  mixer.clipAction(clip).play();
  mixer.setTime(time);
  rig.updateMatrixWorld(true);
  const way = new THREE.Vector3(0, 1, 0).transformDirection(rig.getObjectByName(name)!.matrixWorld);
  mixer.stopAllAction();
  mixer.uncacheRoot(rig);
  return way;
};

describe('running straight to the side', () => {
  it('turns each thigh about the upright line by the angle asked, on every key, however the hips are tipped', () => {
    const rig = leg(), before = striding('strafe_l'), after = runSideways(striding('strafe_l'), rig, 28);
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(28));
    for (const [name, times] of [['thigh_l', [0, 0.5, 1]], ['thigh_r', [0, 0.25, 1]]] as const) {
      for (const time of times) {
        const was = pointing(rig, before, name, time).applyQuaternion(turn), now = pointing(rig, after, name, time);
        expect(now.distanceTo(was), `${name} at ${time}`).toBeLessThan(1e-5);
      }
    }
    // The shin goes round with its thigh: it still hangs from it at the angle the clip gave it.
    const shin = pointing(rig, before, 'calf_l', 0.5).applyQuaternion(turn);
    expect(pointing(rig, after, 'calf_l', 0.5).distanceTo(shin)).toBeLessThan(1e-4);
  });

  it('changes only the thighs: the hips, the shins and how far the hips travel are as the clip had them', () => {
    const before = striding('strafe_r'), after = runSideways(striding('strafe_r'), leg());
    for (const name of ['pelvis.quaternion', 'calf_l.quaternion', 'pelvis.position']) {
      const track = (clip: THREE.AnimationClip): number[] => [...clip.tracks.find((t) => t.name === name)!.values];
      expect(track(after), name).toEqual(track(before));
    }
    const thigh = (clip: THREE.AnimationClip): number[] => [...clip.tracks.find((t) => t.name === 'thigh_l.quaternion')!.values];
    expect(thigh(after)).not.toEqual(thigh(before));
    // Every key is still a plain turn.
    for (let i = 0; i < 12; i += 4) expect(new THREE.Quaternion().fromArray(thigh(after), i).length()).toBeCloseTo(1, 5);
  });

  it('turns a clip once however often it is handed over, and leaves every other clip alone', () => {
    const rig = leg(), clip = runSideways(striding('strafe_l'), rig);
    const once = clip.tracks.map((t) => [...t.values]);
    runSideways(clip, rig);
    runAllSideways({ scene: rig, animations: [clip] });
    expect(clip.tracks.map((t) => [...t.values])).toEqual(once);
    for (const name of ['run_fwd', 'run_back', 'sprint', 'walk', 'idle']) {
      expect(SIDE_RUN[name], name).toBeUndefined();
      const other = striding(name), was = other.tracks.map((t) => [...t.values]);
      expect(runSideways(other, rig).tracks.map((t) => [...t.values]), name).toEqual(was);
    }
  });

  it('turns the legs toward the way each run goes: to the left in one, to the right in the other, by much the same', () => {
    expect(Object.keys(SIDE_RUN).sort()).toEqual(['strafe_l', 'strafe_r']);
    expect(SIDE_RUN.strafe_l!).toBeGreaterThan(20);
    expect(SIDE_RUN.strafe_l!).toBeLessThan(35);
    expect(Math.abs(SIDE_RUN.strafe_l! + SIDE_RUN.strafe_r!)).toBeLessThan(2);
  });

  it("in the game's own clips, drags no planted foot backward: each travels square to the aim, toes along the run", async () => {
    const file = await shared();
    for (const [name, way] of [['strafe_l', -90], ['strafe_r', 90]] as const) {
      const clip = file.animations.find((c) => c.name === name)!;
      // As the file has it: the legs run where the hips face, some 28 degrees short of the way the body goes.
      const was = steps(file, clip);
      for (const side of ['l', 'r'] as const) expect(Math.abs(was[side].heading - way), `${name} ${side} before`).toBeGreaterThan(24);
      runSideways(clip, file.scene);
      const now = steps(file, clip);
      for (const side of ['l', 'r'] as const) {
        expect(Math.abs(now[side].heading - way), `${name} ${side} heading`).toBeLessThan(2.5);
        // A foot planted goes back along the run: its toes point the other way from its travel, along the run.
        expect(Math.abs(Math.abs(now[side].toes) - 90), `${name} ${side} toes`).toBeLessThan(6);
        expect(Math.sign(now[side].toes)).toBe(-Math.sign(way));
      }
      // The two feet's leftover travel along the aim cancels: the body is carried straight to the side.
      const along = (s: Step): number => s.speed * Math.cos(THREE.MathUtils.degToRad(s.heading));
      expect(Math.abs(along(now.l) + along(now.r)) / 2, `${name} along the aim`).toBeLessThan(0.03);
    }
  });

  it('gives the sideways runs the same step over the ground as the run forward they are made from', async () => {
    const file = runAllSideways(await shared());
    const clip = (name: string): THREE.AnimationClip => file.animations.find((c) => c.name === name)!;
    const ahead = steps(file, clip('run_fwd'));
    for (const name of ['strafe_l', 'strafe_r']) {
      const side = steps(file, clip(name));
      expect((side.l.speed + side.r.speed) / (ahead.l.speed + ahead.r.speed), name).toBeCloseTo(1, 1);
    }
  });
});
