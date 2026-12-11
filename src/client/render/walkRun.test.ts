import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { HERO_DATA, HERO_IDS } from '../../sim/data';
import { runAllBackward } from './backRun';
import { scaleHipTravel } from './heroModel';
import { standAllTall } from './posture';
import { Biped } from './rig';
import { runAllSideways } from './sideRun';
import { SIDE_WALK, WALKS, WALK_OF, WALK_STEP, reversed, walkAllWays } from './walks';
import { type Legs, ORDINARY, TRAVEL, WALK_RUN, runShare, stepLength, strides, travel } from './walkRun';

type Clips = { scene: THREE.Object3D; animations: THREE.AnimationClip[] };

/** The shared clips read afresh from their file, put right as the game puts them right when it loads them. */
const shared = async (): Promise<GLTF> => {
  const file = readFileSync('public/assets/heroes/shared/anims.glb');
  await MeshoptDecoder.ready;
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '');
  return runAllBackward(runAllSideways(walkAllWays(standAllTall(gltf))));
};

type Node = { name?: string; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[]; extras?: Record<string, unknown> };

/** A hero's own skeleton from its file, standing as it was made, with the shared clips fitted to it as the game fits them. */
const onBody = (clips: GLTF, hero: string, body: string): Clips & { legs: Legs } => {
  const file = readFileSync(`public/assets/heroes/${hero}/${body}.glb`);
  const json = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString('utf8')) as { nodes: Node[]; scenes: Array<{ nodes: number[] }> };
  let hip = 0;
  const bones = json.nodes.map((node) => {
    const bone = new THREE.Object3D();
    bone.name = THREE.PropertyBinding.sanitizeNodeName(node.name ?? '');
    if (node.translation) bone.position.fromArray(node.translation);
    if (node.rotation) bone.quaternion.fromArray(node.rotation);
    if (node.scale) bone.scale.fromArray(node.scale);
    if (typeof node.extras?.hip_height === 'number') hip = node.extras.hip_height;
    bone.userData = { ...node.extras };
    return bone;
  });
  json.nodes.forEach((node, i) => (node.children ?? []).forEach((child) => bones[i]!.add(bones[child]!)));
  const scene = new THREE.Group();
  for (const i of json.scenes[0]!.nodes) scene.add(bones[i]!);
  scene.updateMatrixWorld(true);
  let made = 0;
  clips.scene.traverse((node) => {
    const value = (node.userData as Record<string, unknown>).ref_hip_height;
    if (typeof value === 'number') made = value;
  });
  expect(hip, `${hero} ${body} hip height`).toBeGreaterThan(0.5);
  expect(made).toBeGreaterThan(0.5);
  const stride = hip / made;
  const animations = clips.animations.map((source) => {
    const clip = source.clone();
    scaleHipTravel(clip, stride);
    return clip;
  });
  const run = animations.find((clip) => clip.name === 'run_fwd')!;
  const leg = scene.getObjectByName('calf_l')!.position.length() + scene.getObjectByName('foot_l')!.position.length();
  // The run's own stride as the rig has it: 4.9 metres a second for the body the clips were made on.
  return { scene, animations, legs: { leg, run: 4.9 * run.duration * stride } };
};

/** Where in its cycle each run has the left foot just coming down (rig.ts plays them in step so). */
const RUN_STEP: Record<string, number> = { run_fwd: 0, run_back: 13 / 16, strafe_l: 0, strafe_r: 0 };
/** The way each run goes, across (to the body's left) and ahead. */
const WAY: Record<keyof typeof WALK_OF, [number, number]> = { run_fwd: [0, 1], run_back: [0, -1], strafe_l: [1, 0], strafe_r: [-1, 0] };

interface Foot { travel: number; heading: number; toes: number; lands: number; leaves: number; path: THREE.Vector3[]; down: boolean[] }

/**
 * The balls of the feet through one stride of a mix of clips, each given as its name, its share and how far ahead
 * in its cycle it is played: how far each travels in a stride while it is down and which way, in degrees round from
 * straight ahead toward the body's left, which way its toes point, and when it comes down and leaves.
 */
const stride = (file: Clips, parts: Array<[string, number, number]>, n = 96): Record<'l' | 'r', Foot> => {
  const mixer = new THREE.AnimationMixer(file.scene);
  const playing = parts.filter(([, share]) => share > 0).map(([name, share, ahead]) => {
    const clip = file.animations.find((c) => c.name === name)!;
    const action = mixer.clipAction(clip);
    action.setEffectiveWeight(share).setEffectiveTimeScale(0).play();
    return { action, ahead, duration: clip.duration };
  });
  const none = (): THREE.Vector3[] => [];
  const balls = { l: none(), r: none() }, ankles = { l: none(), r: none() };
  for (let i = 0; i < n; i++) {
    for (const { action, ahead, duration } of playing) action.time = ((i / n + ahead) % 1) * duration;
    mixer.update(0);
    file.scene.updateMatrixWorld(true);
    for (const side of ['l', 'r'] as const) {
      balls[side].push(file.scene.getObjectByName(`ball_${side}`)!.getWorldPosition(new THREE.Vector3()));
      ankles[side].push(file.scene.getObjectByName(`foot_${side}`)!.getWorldPosition(new THREE.Vector3()));
    }
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(file.scene);
  const out = {} as Record<'l' | 'r', Foot>;
  for (const side of ['l', 'r'] as const) {
    const path = balls[side], low = Math.min(...path.map((p) => p.y));
    const down = path.map((p) => p.y < low + 0.02);
    const gone = new THREE.Vector3(), toes = new THREE.Vector3();
    let count = 0, lands = -1, leaves = -1;
    for (let i = 0; i < n; i++) {
      const before = (i + n - 1) % n, next = (i + 1) % n;
      if (down[i] && !down[before]) lands = i / n;
      if (!down[i] && down[before]) leaves = i / n;
      if (!down[i] || !down[before] || !down[next]) continue;
      gone.add(path[next]!).sub(path[before]!);
      toes.add(path[i]!).sub(ankles[side][i]!);
      count++;
    }
    expect(count, `${parts.map((p) => p[0]).join('+')} ${side} down`).toBeGreaterThan(2);
    gone.multiplyScalar(n / (2 * count));
    // The foot goes back under the body; the body goes the other way.
    out[side] = { travel: Math.hypot(gone.x, gone.z), heading: THREE.MathUtils.radToDeg(Math.atan2(-gone.x, -gone.z)), toes: THREE.MathUtils.radToDeg(Math.atan2(toes.x, toes.z)), lands, leaves, path, down };
  }
  return out;
};

/** The furthest a planted foot is carried over the ground while it is down, when the body covers `gone` metres a stride along `way`. */
const slide = (feet: Record<'l' | 'r', Foot>, gone: number, way: [number, number]): number => {
  let worst = 0;
  for (const side of ['l', 'r'] as const) {
    const { path, down, lands } = feet[side], n = path.length, from = Math.round(lands * n);
    const on: Array<[number, number]> = [];
    for (let k = 0; k < n && down[(from + k) % n]; k++) {
      const p = path[(from + k) % n]!;
      on.push([p.x + (way[0] * gone * k) / n, p.z + (way[1] * gone * k) / n]);
    }
    for (const a of on) for (const b of on) worst = Math.max(worst, Math.hypot(a[0] - b[0], a[1] - b[1]));
  }
  return worst;
};

/** The gap between two places in a cycle, the short way round. */
const apart = (a: number, b: number): number => Math.abs(((a - b + 1.5) % 1) - 0.5);
/** The middle of the time a foot is down, as a share of the cycle. */
const middle = (foot: Foot): number => (foot.lands + (((foot.leaves - foot.lands + 1) % 1) / 2)) % 1;
/** How far a bone is turned about the upright line in the world, in degrees to the body's left. */
const yaw = (bone: THREE.Object3D, ahead: THREE.Vector3): number => {
  const way = ahead.clone().applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion()));
  return THREE.MathUtils.radToDeg(Math.atan2(way.x, way.z));
};

describe('the walks made from the one walk', () => {
  it('are a walk backward and one to each side, made once', async () => {
    const file = await shared();
    const walk = file.animations.find((clip) => clip.name === 'walk')!;
    for (const name of WALKS) {
      const clip = file.animations.find((c) => c.name === name)!;
      expect(clip, name).toBeDefined();
      expect(clip.duration).toBeCloseTo(walk.duration, 6);
      expect(clip.tracks.map((t) => t.name)).toEqual(walk.tracks.map((t) => t.name));
    }
    expect(Object.values(WALK_OF)).toEqual([...WALKS]);
    const count = file.animations.length;
    walkAllWays(file);
    expect(file.animations.length).toBe(count);
  });

  it('play the walk in reverse for the walk backward', () => {
    const track = new THREE.VectorKeyframeTrack('pelvis.position', [0, 0.25, 1], [0, 0, 0, 1, 2, 3, 4, 5, 6]);
    const turn = new THREE.QuaternionKeyframeTrack('thigh_l.quaternion', [0, 1], [0, 0, 0, 1, 0, 1, 0, 0]);
    const clip = new THREE.AnimationClip('walk', 1, [track, turn]);
    const back = reversed(clip, 'walk_back');
    expect(back.name).toBe('walk_back');
    expect(Array.from(back.tracks[0]!.times)).toEqual([0, 0.75, 1]);
    expect(Array.from(back.tracks[0]!.values)).toEqual([4, 5, 6, 1, 2, 3, 0, 0, 0]);
    expect(Array.from(back.tracks[1]!.values)).toEqual([0, 1, 0, 0, 0, 0, 0, 1]);
    // The walk it was made from is as it was.
    expect(Array.from(track.values)).toEqual([0, 0, 0, 1, 2, 3, 4, 5, 6]);
  });

  it('go the way of their runs, as far in a stride as the walk ahead, feet pointing along the way', async () => {
    const file = await shared();
    const ahead = stride(file, [['walk', 1, 0]]);
    const reach = (ahead.l.travel + ahead.r.travel) / 2;
    for (const [run, walk] of Object.entries(WALK_OF) as Array<[keyof typeof WALK_OF, string]>) {
      const feet = stride(file, [[walk, 1, 0]]);
      const way = THREE.MathUtils.radToDeg(Math.atan2(WAY[run][0], WAY[run][1]));
      for (const side of ['l', 'r'] as const) {
        expect(apart(feet[side].heading / 360, way / 360) * 360, `${walk} ${side} heading`).toBeLessThan(2);
        expect(feet[side].travel / reach, `${walk} ${side} travel`).toBeCloseTo(1, 1);
        // Walking backward the toes still point ahead; to a side they point along the walk.
        const toes = run === 'run_back' ? 0 : way;
        expect(apart(feet[side].toes / 360, toes / 360) * 360, `${walk} ${side} toes`).toBeLessThan(4);
      }
    }
  });

  it('turn the hips to the side they walk to and keep the chest to the front', async () => {
    const file = await shared();
    const pelvis = file.scene.getObjectByName('pelvis')!, chest = file.scene.getObjectByName('spine_03')!;
    // The way each bone faces while the walk ahead is at a moment, to compare the sideways walks with.
    const pose = (name: string, at: number): [number, number] => {
      const clip = file.animations.find((c) => c.name === name)!;
      const mixer = new THREE.AnimationMixer(file.scene);
      mixer.clipAction(clip).play();
      mixer.setTime(at * clip.duration);
      file.scene.updateMatrixWorld(true);
      // Both bones stand along the body, so what faces ahead in them is found from the walk ahead itself.
      const out: [number, number] = [yaw(pelvis, new THREE.Vector3(0, 0, 1)), yaw(chest, new THREE.Vector3(0, 0, 1))];
      mixer.stopAllAction();
      mixer.uncacheRoot(file.scene);
      return out;
    };
    for (const [name, by] of Object.entries(SIDE_WALK)) {
      for (const at of [0.1, 0.35, 0.6, 0.85]) {
        const [hips, front] = pose('walk', at), [turnedHips, turnedFront] = pose(name, at);
        expect(apart(turnedHips / 360, (hips + by.hips) / 360) * 360, `${name} hips at ${at}`).toBeLessThan(1);
        expect(apart(turnedFront / 360, front / 360) * 360, `${name} chest at ${at}`).toBeLessThan(1);
      }
    }
  });

  it('are in step with their runs: the middle of a walking foot\'s time down falls on the middle of a running foot\'s', async () => {
    const file = await shared();
    for (const [run, walk] of Object.entries(WALK_OF) as Array<[keyof typeof WALK_OF, (typeof WALKS)[number]]>) {
      const running = stride(file, [[run, 1, RUN_STEP[run]!]]), walking = stride(file, [[walk, 1, WALK_STEP[walk]]]);
      for (const side of ['l', 'r'] as const) expect(apart(middle(running[side]), middle(walking[side])), `${walk} ${side}`).toBeLessThan(0.06);
    }
  });
});

describe('going slower than a run', () => {
  const legs: Legs = { leg: 0.83, run: 4.66 };

  it('is a walk when slow, a jog with at least a third of the run in it, and the run alone at its own speed', () => {
    const walkTop = travel(0, legs) * WALK_RUN.walkMost;
    expect(walkTop).toBeGreaterThan(1.6);
    expect(walkTop).toBeLessThan(2);
    for (const speed of [0, 0.6, 1, 1.5, walkTop]) expect(runShare(speed, legs), `${speed}`).toBe(0);
    const jogLeast = travel(WALK_RUN.jog, legs) * WALK_RUN.jogSlowest;
    for (const speed of [jogLeast, 2.6, 3]) expect(runShare(speed, legs), `${speed}`).toBeCloseTo(WALK_RUN.jog, 6);
    // Behind a raised shield, on slowing ground: a jog of about half the run.
    expect(runShare(3.8, legs)).toBeGreaterThan(0.38);
    expect(runShare(3.8, legs)).toBeLessThan(0.55);
    // The run alone from where its whole stride is needed, which every hero's own speed is above.
    const runFrom = legs.run * WALK_RUN.cadence;
    expect(runFrom).toBeLessThan(5.8);
    for (const speed of [runFrom, 5.8, 7, 12]) expect(runShare(speed, legs), `${speed}`).toBe(1);
    expect(runShare(Number.NaN, legs)).toBe(0);
  });

  it('brings more of the run in steadily as the speed rises, with no jump', () => {
    let last = 0;
    for (let speed = 0; speed <= 7; speed += 0.02) {
      const share = runShare(speed, legs);
      expect(share, `${speed}`).toBeGreaterThanOrEqual(last - 1e-9);
      expect(share - last, `${speed}`).toBeLessThan(0.03);
      last = share;
    }
    expect(last).toBe(1);
  });

  it('takes the steps that keep a planted foot still, within what legs can do', () => {
    for (const speed of [0.8, 1.5, 2.2, 3, 3.8, 4.6, 5.4, 6.2, 7]) {
      const share = runShare(speed, legs);
      expect(strides(speed, share, legs) * travel(share, legs), `${speed}`).toBeCloseTo(speed, 6);
    }
    // A jog keeps an even rate of steps while its stride grows.
    for (const speed of [3.6, 4, 4.6, 5.2]) expect(strides(speed, runShare(speed, legs), legs), `${speed}`).toBeCloseTo(WALK_RUN.cadence, 2);
    // The run alone is played as it always was: its own stride, however fast.
    expect(strides(6.2, 1, legs)).toBeCloseTo(6.2 / legs.run, 6);
    expect(strides(30, 1, legs)).toBe(WALK_RUN.quickest);
    expect(strides(0.05, 0, legs)).toBe(WALK_RUN.slowest);
    // Part-way through a change the steps follow the legs as they are, not as they will be.
    expect(strides(3.8, 1, legs)).toBeLessThan(strides(3.8, 0.45, legs));
  });

  it('covers more ground a stride the more of the run is in it', () => {
    let last = 0;
    for (let share = 0; share <= 1.0001; share += 0.01) {
      const gone = travel(share, legs);
      expect(gone, `${share}`).toBeGreaterThan(last);
      last = gone;
    }
    expect(travel(0, legs)).toBeCloseTo(TRAVEL[0]! * legs.leg, 6);
    expect(travel(1, legs)).toBeCloseTo(legs.run, 6);
    expect(travel(-1, legs)).toBe(travel(0, legs));
    expect(travel(2, legs)).toBe(travel(1, legs));
  });

  it('gives the length of a step to be heard: a run\'s at a run, a walk\'s short one when slow', () => {
    expect(stepLength(6.2)).toBeCloseTo(ORDINARY.run / 2, 6);
    expect(stepLength(1.5)).toBeGreaterThan(0.5);
    expect(stepLength(1.5)).toBeLessThan(0.7);
    expect(stepLength(3.8)).toBeGreaterThan(1.3);
    expect(stepLength(3.8)).toBeLessThan(1.9);
  });

  it('is measured on the sixteen bodies: how far a planted foot travels in a stride of each mix', async () => {
    const clips = await shared();
    const sum = TRAVEL.map(() => 0);
    let bodies = 0;
    for (const hero of HERO_IDS) {
      for (const body of ['male', 'female']) {
        const file = onBody(clips, hero, body);
        bodies++;
        TRAVEL.forEach((_, i) => {
          const share = i / (TRAVEL.length - 1);
          const feet = stride(file, [['run_fwd', share, 0], ['walk', 1 - share, WALK_STEP.walk]]);
          const gone = (feet.l.travel + feet.r.travel) / 2 / file.legs.leg;
          sum[i]! += gone;
          // No body is far from the table.
          expect(gone / TRAVEL[i]!, `${hero} ${body} at ${share}`).toBeGreaterThan(share > 0.85 ? 0.88 : 0.93);
          expect(gone / TRAVEL[i]!, `${hero} ${body} at ${share}`).toBeLessThan(share > 0.85 ? 1.12 : 1.07);
        });
      }
    }
    expect(bodies).toBe(16);
    TRAVEL.forEach((listed, i) => expect(sum[i]! / bodies / listed, `at ${i / 10}`).toBeCloseTo(1, 1.5));
  });

  it('leaves every hero their own run: at their own speed the legs are the run alone, played as it was', async () => {
    const clips = await shared();
    for (const hero of HERO_IDS) {
      for (const body of ['male', 'female']) {
        const { legs: own } = onBody(clips, hero, body);
        const speed = HERO_DATA[hero].moveSpeed;
        expect(runShare(speed, own), `${hero} ${body}`).toBe(1);
        expect(strides(speed, 1, own), `${hero} ${body}`).toBeCloseTo(speed / own.run, 9);
        // Firing or draining on the move (0.85 of it) is already a little short of the whole run.
        expect(runShare(speed * 0.65, own), `${hero} ${body} slowed`).toBeLessThan(0.75);
      }
    }
  });

  it('keeps a planted foot where it was put down, on every body, every way, in a walk and in a jog', async () => {
    const clips = await shared();
    for (const hero of HERO_IDS) {
      for (const body of ['male', 'female']) {
        const file = onBody(clips, hero, body);
        for (const [run, walk] of Object.entries(WALK_OF) as Array<[keyof typeof WALK_OF, (typeof WALKS)[number]]>) {
          // The walk alone, the slowest jog, and a jog behind a raised shield or on slowing ground.
          for (const [share, most] of [[0, 0.085], [WALK_RUN.jog, 0.035], [0.5, 0.035]] as const) {
            const feet = stride(file, [[run, share, RUN_STEP[run]!], [walk, 1 - share, WALK_STEP[walk]]]);
            expect(slide(feet, travel(share, file.legs), WAY[run]), `${hero} ${body} ${run} at ${share}`).toBeLessThan(most);
          }
        }
      }
    }
  });

  it('slid a foot\'s length at every step when it was the run slowed down', async () => {
    // What this replaced: the run alone, its steps slowed no further than 0.55 of their pace, at a walk's speed.
    const clips = await shared();
    const file = onBody(clips, 'warrior', 'male');
    const feet = stride(file, [['run_fwd', 1, 0]]);
    const speed = 1.5, rate = Math.max(0.55, speed / (4.9 * (file.legs.run / (4.9 * 0.9333)))) / 0.9333;
    expect(slide(feet, speed / rate, [0, 1])).toBeGreaterThan(0.2);
    // Now, at that speed: a walk.
    const now = stride(file, [['walk', 1, WALK_STEP.walk]]);
    expect(runShare(speed, file.legs)).toBe(0);
    expect(slide(now, speed / strides(speed, 0, file.legs), [0, 1])).toBeLessThan(0.085);
  });
});

describe('a whole body going slower than a run', () => {
  /**
   * A hero's body really travelling over the ground at each of `speeds` in turn, metres a second ahead and across,
   * `seconds` at each: the furthest a planted foot was carried over the ground during any one time down in the last
   * `watch` seconds, and how many strides a second it took then.
   */
  const travelling = async (hero: string, body: string, speeds: Array<[number, number]>, seconds = 2.5, watch = 2): Promise<{ slide: number; rate: number }> => {
    const clips = await shared();
    const biped = new Biped(onBody(clips, hero, body) as unknown as GLTF, clips, { light: true, holdRight: false, holdLeft: false });
    const holder = new THREE.Group();
    holder.add(biped.root);
    const dt = 1 / 60, at = new THREE.Vector3();
    const seen = { l: [] as THREE.Vector3[], r: [] as THREE.Vector3[] };
    speeds.forEach(([ahead, across], which) => {
      biped.run(ahead, across);
      for (let t = 0; t < seconds - 1e-9; t += dt) {
        // The body faces +z, and its right is -x.
        holder.position.x -= across * dt;
        holder.position.z += ahead * dt;
        biped.update(dt);
        if (which < speeds.length - 1 || t < seconds - watch) continue;
        holder.updateMatrixWorld(true);
        for (const side of ['l', 'r'] as const) seen[side].push(biped.node(`ball_${side}`)!.getWorldPosition(at).clone());
      }
    });
    let slide = 0, rate = 0;
    for (const side of ['l', 'r'] as const) {
      const path = seen[side], low = Math.min(...path.map((p) => p.y));
      const landings: number[] = [];
      let on: THREE.Vector3[] = [];
      for (let i = 0; i <= path.length; i++) {
        if (i < path.length && path[i]!.y < low + 0.02) {
          if (!on.length && i > 0) landings.push(i);
          on.push(path[i]!);
          continue;
        }
        // Whole times down only: not one cut short by where the watching began or ended.
        if (on.length && i < path.length && i - on.length > 0) {
          for (const a of on) for (const b of on) slide = Math.max(slide, Math.hypot(a.x - b.x, a.z - b.z));
        }
        on = [];
      }
      // From one landing of this foot to its next is one stride.
      if (landings.length > 1) rate += (landings.length - 1) / ((landings[landings.length - 1]! - landings[0]!) * dt) / 2;
    }
    return { slide, rate };
  };

  it('walks at a walk and jogs behind a raised shield, each way, with its planted feet still', async () => {
    for (const [hero, body] of [['warrior', 'male'], ['rogue', 'female']] as const) {
      for (const [ahead, across] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const walk = await travelling(hero, body, [[1.5 * ahead, 1.5 * across]]);
        expect(walk.slide, `${hero} walking ${ahead} ${across}`).toBeLessThan(0.075);
        const jog = await travelling(hero, body, [[3.8 * ahead, 3.8 * across]]);
        expect(jog.slide, `${hero} jogging ${ahead} ${across}`).toBeLessThan(0.03);
        // About two and a half steps a second, where the run slowed down took one and a half.
        expect(jog.rate, `${hero} jogging ${ahead} ${across}`).toBeGreaterThan(1);
        expect(jog.rate).toBeLessThan(1.4);
      }
    }
  });

  it('keeps its feet still through the change when it is slowed in the middle of a run', async () => {
    // Watched from the moment the slowing starts, while the legs are still on their way from the run to the jog.
    const slowed = await travelling('warrior', 'male', [[6.2, 0], [3.8, 0]], 1.5, 1.5);
    expect(slowed.slide).toBeLessThan(0.08);
  });

  it('runs at its own speed exactly as it did', async () => {
    const run = await travelling('warrior', 'male', [[6.2, 0]]);
    // The run alone, its steps a sixth quicker than its feet ask: the slide it has always had, and no more.
    expect(run.slide).toBeGreaterThan(0.03);
    expect(run.slide).toBeLessThan(0.12);
    expect(run.rate).toBeCloseTo(6.2 / (4.9 * 0.9333 * 1.019), 0);
  });
});
