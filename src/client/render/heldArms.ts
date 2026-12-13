// A hero's own two arms for the first-person view: hands with fingers, what they hold, and every motion they make.
//
// The arms come with the hero art (assets/heroes/<class>/fp_<male|female>.glb), and the contract is the section
// "First-person arms with fingers" in public/assets/heroes/README.md. In short: the file is in the eye's own
// space (its `fp_root` node is the eye, looking down -Z), so it goes into the view scene just as it is. Every
// clip is named for the button that plays it, and `fp_root.userData` says what the game needs to know about
// each clip and which weapon goes in which hand.
//
// This file loads a pair of arms, puts their weapons in their fists and plays their clips. Each arm plays on
// its own, so a right-hand shot can go over a left-hand spell. Nothing here knows about the rules of the game:
// the view (viewmodel.ts) says what to play and when. In a beast's shape the druid's arms are put away and the
// player sees the back of the beast's own head instead (beastHead.ts).

import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { graftPbrBodyArms } from './fpBodyArms';
import { type Body, hasPbrMaps, loadFile, loadWeaponFile, sharpenMaps, weaponScale } from './heroModel';
import { type MetalKey, armsMetalOf, shineMetal } from './heroMetal';
import { closeDetail } from './real';

export type Side = 'r' | 'l';
/** Where a spell leaves the arms: the head of the weapon in the right hand or in the left, or an open palm. */
export type From = 'tip' | 'tip_l' | 'palm_l' | 'palm_r';

/** Infers the hero body gender for first-person weapon selection, preferring `bodyPath` over `path` so `ARMS_WORN` overrides still pick the hero's own gendered weapon. */
export const bodyFromPaths = (path: string, bodyPath?: string): Body | undefined => {
  const source = bodyPath ?? path;
  if (/(?:^|[/_])female\.glb$/i.test(source)) return 'female';
  if (/(?:^|[/_])male\.glb$/i.test(source)) return 'male';
  return undefined;
};

/**
 * Per-weapon first-person hand seating offset in `attach`-bone local space.
 * PBR-grafted hands can shift palm thickness slightly relative to the original FP rig's `hand_*_attach` socket;
 * Rogue's knives need to sit deeper inside the curled palm so the grip never floats outside the fist.
 */
export const fpWeaponSeat = (
  weaponPath: string,
  body: Body | undefined,
  side: Side,
): readonly [number, number, number] | undefined => {
  if (!/^heroes\/rogue\/knife(?:_[^/.]+)?\.glb$/i.test(weaponPath)) return undefined;
  const sign = side === 'r' ? 1 : -1;
  if (body === 'female') return [sign * 0.012, -0.004, -0.005];
  return [sign * 0.024, 0.004, 0.008];
};

/** What the art says about one clip (`fp_root.userData.clips`). Times are seconds into the clip. */
export interface ClipFacts {
  length: number;
  loop: boolean;
  /** The arms the clip really moves. */
  arms: Side | 'both';
  /** When the thing leaves the hand. Every one-shot reaches this pose within 0.08 s of starting. */
  fire?: number;
  from?: From;
  /** A thrown weapon is out of the hand from `gone` until `back`, or for good where there is no `back`. */
  gone?: number;
  back?: number;
}

interface WeaponFacts {
  file: string;
  /** How far above the weapon's own grip node the hand holds it, in metres. */
  choke: number;
  attach: string;
}

export interface ShotOptions {
  /** Seconds over which the arm eases from what it was doing into the clip. */
  fade?: number;
  /** Stop at this moment of the clip and wait there for `release`: an axe held high until a leap lands. */
  pauseAt?: number;
  /** Keep the weapon in the hand through a clip that throws it: the same move, made as a cut. */
  keep?: boolean;
  /** Start this many seconds into the clip: a weapon already raised is not brought up from the hip again. */
  from?: number;
}

/** A one-shot eases in fast, because the game has already fired by the time the arm moves. */
const SHOT_IN = 0.04;
/** Back to rest after a one-shot. The clips end on the standing pose; a running arm is somewhere else. */
const SHOT_OUT = 0.16;
/** Into and out of a held pose that has no clip of its own for the way there. */
const HOLD_IN = 0.16, HOLD_OUT = 0.2;
/** From a clip that raises a held pose into the held loop, which starts where the clip ends. */
const START_OUT = 0.06;
/** How long a paused clip waits to be released before it carries on by itself. */
const PATIENCE = 1.6;

/** One clip, cut down to the bones of one arm. */
interface ArmClip {
  name: string;
  facts: ClipFacts;
  action: THREE.AnimationAction;
  length: number;
}

interface Shot {
  clip: ArmClip;
  t: number;
  pauseAt: number;
  patience: number;
  /** Seconds to ease back to rest once it has played out. */
  out: number;
  /** The weapon stays in the hand even where the clip lets it go. */
  keep: boolean;
}

/** Position, turn and size of a bone: ten numbers. */
const STRIDE = 10;
const Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion();

/**
 * One arm. It shows, in order of preference: a one-shot clip, a held loop, or standing and running. Whenever
 * that changes, the arm remembers the pose it was in and eases from it, so a clip can be cut short or started
 * again at any moment without a jump.
 */
class Arm {
  readonly clips = new Map<string, ArmClip>();
  shot: Shot | null = null;
  /** The loop the arm rests in while something is held, or null for standing and running. */
  rest: ArmClip | null = null;
  private restTime = 0;
  private bones: THREE.Object3D[] = [];
  /** What the clips last made of each bone, before any easing. */
  private posed = new Float32Array(0);
  /** The pose the arm was in when it last changed what it was doing. */
  private frozen = new Float32Array(0);
  private ease = 1;
  private easeTime = 0;
  private lit: THREE.AnimationAction[] = [];

  constructor(readonly side: Side) {}

  setBones(bones: THREE.Object3D[]): void {
    this.bones = bones;
    this.posed = new Float32Array(bones.length * STRIDE);
    this.frozen = new Float32Array(bones.length * STRIDE);
    this.read(this.posed);
  }

  private read(into: Float32Array): void {
    for (let i = 0; i < this.bones.length; i++) {
      const bone = this.bones[i]!, o = i * STRIDE;
      bone.position.toArray(into, o);
      bone.quaternion.toArray(into, o + 3);
      bone.scale.toArray(into, o + 7);
    }
  }

  /** Remembers the pose the arm shows now, to ease away from over `time` seconds. */
  freeze(time: number): void {
    this.read(this.frozen);
    this.easeTime = time;
    this.ease = time > 0 ? 0 : 1;
  }

  begin(name: string, fade: number, pauseAt = -1, out = SHOT_OUT, keep = false, from = 0): boolean {
    const clip = this.clips.get(name);
    if (!clip) return false;
    this.freeze(fade);
    this.shot = { clip, t: Math.min(from, clip.length), pauseAt, patience: PATIENCE, out, keep };
    return true;
  }

  /** Sets the loop the arm rests in. A change shows at once unless a one-shot is playing over it. */
  setRest(clip: ArmClip | null, fade: number): void {
    if (clip === this.rest) return;
    this.rest = clip;
    this.restTime = 0;
    if (!this.shot) this.freeze(fade);
  }

  /** Drops everything and stands still, with no easing. */
  clear(): void {
    this.shot = null;
    this.rest = null;
    this.ease = 1;
  }

  /** Moves time on and chooses what the arm shows this frame. */
  advance(dt: number, idleTime: number, moveTime: number, moving: number): void {
    const shot = this.shot;
    if (shot) {
      if (shot.pauseAt >= 0 && shot.t + dt >= shot.pauseAt) {
        shot.t = shot.pauseAt;
        shot.patience -= dt;
        if (shot.patience <= 0) shot.pauseAt = -1;
      } else {
        shot.t += dt;
      }
      if (shot.t >= shot.clip.length) {
        this.shot = null;
        this.freeze(shot.out);
      }
    }
    for (const action of this.lit) action.setEffectiveWeight(0);
    this.lit.length = 0;
    if (this.shot) {
      this.light(this.shot.clip, 1, this.shot.t);
    } else if (this.rest) {
      this.restTime += dt;
      this.light(this.rest, 1, this.restTime % this.rest.length);
    } else {
      const idle = this.clips.get('idle'), move = this.clips.get('move');
      const run = move ? moving : 0;
      if (idle) this.light(idle, 1 - run, idleTime % idle.length);
      if (move && run > 0) this.light(move, run, moveTime * move.length);
    }
  }

  /** Shows one clip alone at one moment, for measuring a pose. */
  pose(name: string, time: number): void {
    for (const action of this.lit) action.setEffectiveWeight(0);
    this.lit.length = 0;
    const clip = this.clips.get(name);
    if (clip) this.light(clip, 1, time);
  }

  private light(clip: ArmClip, weight: number, time: number): void {
    clip.action.time = Math.min(time, clip.length);
    clip.action.setEffectiveWeight(weight);
    this.lit.push(clip.action);
  }

  /** The mixer only writes a bone when its own answer changes, so each bone is handed back as the clips left it. */
  restore(): void {
    for (let i = 0; i < this.bones.length; i++) {
      const bone = this.bones[i]!, o = i * STRIDE;
      bone.position.fromArray(this.posed, o);
      bone.quaternion.fromArray(this.posed, o + 3);
      bone.scale.fromArray(this.posed, o + 7);
    }
  }

  /** Keeps what the clips made of the arm, then eases toward it from the remembered pose. */
  settle(dt: number): void {
    this.read(this.posed);
    if (this.ease >= 1) return;
    this.ease = Math.min(1, this.ease + dt / this.easeTime);
    if (this.ease >= 1) return;
    const k = this.ease * this.ease * (3 - 2 * this.ease);
    const f = this.frozen;
    for (let i = 0; i < this.bones.length; i++) {
      const bone = this.bones[i]!, o = i * STRIDE;
      bone.position.set(
        f[o]! + (bone.position.x - f[o]!) * k,
        f[o + 1]! + (bone.position.y - f[o + 1]!) * k,
        f[o + 2]! + (bone.position.z - f[o + 2]!) * k,
      );
      Q2.copy(bone.quaternion);
      bone.quaternion.copy(Q1.fromArray(f, o + 3)).slerp(Q2, k);
      bone.scale.set(
        f[o + 7]! + (bone.scale.x - f[o + 7]!) * k,
        f[o + 8]! + (bone.scale.y - f[o + 8]!) * k,
        f[o + 9]! + (bone.scale.z - f[o + 9]!) * k,
      );
    }
  }
}

export class FpArms {
  /** Goes into the view scene as it is. */
  readonly scene: THREE.Group;
  /** The eye. The view lays its springs on this node as small offsets. */
  readonly root: THREE.Object3D;
  readonly facts: Record<string, ClipFacts>;
  private readonly mixer: THREE.AnimationMixer;
  private readonly arms: Record<Side, Arm> = { r: new Arm('r'), l: new Arm('l') };
  private readonly weapons: Partial<Record<Side, THREE.Object3D>> = {};
  /** Where each weapon sits in its fist at its true size. */
  private readonly seats: Partial<Record<Side, THREE.Vector3>> = {};
  /** Per-weapon base visual scale (e.g. Pyromancer staff resizing). */
  private readonly baseScale: Record<Side, number> = { r: 1, l: 1 };
  /** A weapon the game says is out of its hand just now: thrown and not yet caught, or planted in the ground. */
  private readonly away: Record<Side, boolean> = { r: false, l: false };
  /** The size of the weapon in the right hand beside its true one. */
  private size = 1;
  private readonly nodes: Partial<Record<From, THREE.Object3D>> = {};
  /** Where each spell's starting point is at the moment its clip fires, in the eye's space. */
  private readonly fireAt = new Map<string, THREE.Vector3>();
  /** The name of the held loop, if something is held. */
  private held: string | null = null;
  /** The last clip that said where its spell starts, for as long as it plays. */
  private aimed: { name: string; side: Side; node: THREE.Object3D; at: THREE.Vector3 | null; fire: number } | null = null;
  /** True once a weapon has been let go for good (the druid's staff as the beast takes over), until `equip`. */
  private stowed = false;
  private idleTime = 0;
  private moveTime = 0;
  /** The clips as the art gave them, each still keying both arms, kept so that one can be mirrored later. */
  private readonly sources = new Map<string, THREE.AnimationClip>();
  /** A node over each arm's top bone that `raise` moves, made the first time that arm is raised. */
  private readonly raisers: Partial<Record<Side, THREE.Object3D>> = {};

  private constructor(
    scene: THREE.Group,
    clips: THREE.AnimationClip[],
    weapons: Array<{ side: Side; facts: WeaponFacts; model: THREE.Group; scale?: number; seatOffset?: readonly [number, number, number] }>,
    metal?: MetalKey,
  ) {
    const root = scene.getObjectByName('fp_root');
    if (!root) throw new Error('first-person arms are missing fp_root');
    this.scene = scene;
    this.root = root;
    this.facts = (root.userData.clips ?? {}) as Record<string, ClipFacts>;

    const bones: Record<Side, THREE.Object3D[]> = { r: [], l: [] };
    scene.traverse((node) => {
      const mesh = node as THREE.SkinnedMesh;
      if (mesh.isSkinnedMesh) {
        // A hand in a clip is far from where the arm rested, so never cull by the resting bounds.
        mesh.frustumCulled = false;
        mesh.castShadow = mesh.receiveShadow = false;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (hasPbrMaps(mat)) {
          sharpenMaps(mat);
        } else {
          mat.metalness = 0;
          mat.roughness = 0.82;
          if (metal) shineMetal(mat, metal);
        }
      } else if ((node as THREE.Bone).isBone && node !== root) {
        bones[node.name.endsWith('_l') ? 'l' : 'r'].push(node);
      }
    });

    for (const { side, facts, model, scale = 1, seatOffset } of weapons) {
      const attach = root.getObjectByName(facts.attach);
      const grip = model.getObjectByName('grip');
      if (!attach || !grip) throw new Error(`${facts.file} cannot be held: no ${attach ? 'grip' : facts.attach}`);
      model.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = mesh.receiveShadow = false;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (hasPbrMaps(mat)) {
          sharpenMaps(mat);
        } else {
          mat.metalness = 0;
          mat.roughness = 0.7;
          // A weapon's own picture is made to read from across a yard. Up close it gets the grain of old wood, and its hot seams glow.
          closeDetail(mat, { grain: 'wood', size: 0.2, strength: 0.5, depth: 2, wear: 0.2, glow: 0.4 });
          if (metal) shineMetal(mat, metal);
        }
      });
      this.baseScale[side] = scale;
      model.scale.setScalar(scale);
      // True size (or scaled per weapon): the grip and choke stay locked to the fist.
      model.position.copy(grip.position).multiplyScalar(-scale);
      model.position.y -= facts.choke * scale;
      if (seatOffset) model.position.x += seatOffset[0], model.position.y += seatOffset[1], model.position.z += seatOffset[2];
      attach.add(model);
      this.weapons[side] = model;
      this.seats[side] = model.position.clone();
      const tip = model.getObjectByName('tip');
      if (tip) this.nodes[side === 'r' ? 'tip' : 'tip_l'] = tip;
    }
    for (const palm of ['palm_l', 'palm_r'] as const) {
      const node = root.getObjectByName(palm);
      if (node) this.nodes[palm] = node;
    }

    // Each clip keys every bone of both arms. Cut in two, either arm can play it alone.
    this.mixer = new THREE.AnimationMixer(scene);
    for (const clip of clips) {
      const facts = this.facts[clip.name];
      if (!facts) continue;
      this.sources.set(clip.name, clip);
      for (const side of ['r', 'l'] as const) {
        const tracks = clip.tracks.filter((track) => track.name.slice(0, track.name.lastIndexOf('.')).endsWith(`_${side}`));
        if (tracks.length) this.give(side, clip.name, facts, clip.duration, tracks);
      }
    }
    for (const arm of [this.arms.r, this.arms.l]) arm.setBones(bones[arm.side]);

    for (const name of Object.keys(this.facts)) this.measure(name);
    this.reset();
  }

  /** Hands one arm a clip made of its own bones' tracks. */
  private give(side: Side, name: string, facts: ClipFacts, length: number, tracks: THREE.KeyframeTrack[]): void {
    const action = this.mixer.clipAction(new THREE.AnimationClip(`${name}:${side}`, length, tracks));
    // Time is set by hand each frame, so a clip can start again cleanly or wait on one pose.
    action.timeScale = 0;
    action.setEffectiveWeight(0);
    action.play();
    this.arms[side].clips.set(name, { name, facts, action, length });
  }

  /**
   * Finds where a clip's spell starts at the moment it fires. An effect is made on the press, a few frames before
   * the hand gets there, and should start where the hand is going rather than where it was.
   */
  private measure(name: string): void {
    const facts = this.facts[name]!;
    const node = facts.from && this.nodes[facts.from];
    if (!node || !facts.fire) return;
    for (const side of ['r', 'l'] as const) {
      if (facts.arms === 'both' || facts.arms === side) this.arms[side].pose(name, facts.fire);
      else this.arms[side].pose('idle', 0);
    }
    this.evaluate(0);
    this.scene.updateMatrixWorld(true);
    this.fireAt.set(name, this.root.worldToLocal(node.getWorldPosition(new THREE.Vector3())));
  }

  /**
   * Gives the other arm a one-armed clip as a mirror would show it, under a name of its own: the rogue's
   * throw, made with the left hand. The two arms are built as mirror images of each other, so each bone takes
   * its twin's move with left and right exchanged. Call it before the arms are shown; asking twice is harmless.
   */
  mirror(name: string, as: string): boolean {
    if (this.has(as)) return true;
    const facts = this.facts[name], source = this.sources.get(name);
    if (!facts || !source || facts.arms === 'both') return false;
    const from = facts.arms, to: Side = from === 'r' ? 'l' : 'r';
    const tracks: THREE.KeyframeTrack[] = [];
    for (const track of source.tracks) {
      const dot = track.name.lastIndexOf('.');
      const bone = track.name.slice(0, dot), what = track.name.slice(dot + 1);
      if (!bone.endsWith(`_${from}`)) continue;
      const twin = track.clone();
      twin.name = `${bone.slice(0, -1)}${to}.${what}`;
      const v = twin.values;
      // Across the body is x. A place flips its x; a turn keeps its x part and flips the other two.
      if (what === 'position') for (let i = 0; i < v.length; i += 3) v[i] = -v[i]!;
      else if (what === 'quaternion') for (let i = 0; i < v.length; i += 4) { v[i + 1] = -v[i + 1]!; v[i + 2] = -v[i + 2]!; }
      tracks.push(twin);
    }
    if (!tracks.length) return false;
    const other: Partial<Record<From, From>> = { tip: 'tip_l', tip_l: 'tip', palm_l: 'palm_r', palm_r: 'palm_l' };
    const mirrored: ClipFacts = { ...facts, arms: to, from: facts.from && other[facts.from] };
    this.facts[as] = mirrored;
    this.give(to, as, mirrored, source.duration, tracks);
    this.measure(as);
    this.reset();
    return true;
  }

  /**
   * Gives one arm a one-shot made out of its own part of another clip, with the moments of that clip moved. Each
   * pair in `beats` is a moment of the new clip and the moment of the old one that is shown then, and between two
   * pairs the old clip runs evenly: so a slow raise that is held and lowered becomes a quick one, held for as long
   * as is wanted. Call it before the arms are shown; asking twice is harmless.
   */
  retime(name: string, as: string, side: Side, beats: ReadonlyArray<readonly [number, number]>, facts: Partial<ClipFacts> = {}): boolean {
    if (this.has(as)) return true;
    const was = this.facts[name], source = this.sources.get(name);
    if (!was || !source || beats.length < 2) return false;
    const length = beats[beats.length - 1]![0];
    const then = (t: number): number => {
      for (let i = 1; i < beats.length; i++) {
        const [t0, o0] = beats[i - 1]!, [t1, o1] = beats[i]!;
        if (t <= t1) return o0 + ((o1 - o0) * (t - t0)) / Math.max(1e-6, t1 - t0);
      }
      return beats[beats.length - 1]![1];
    };
    const steps = Math.max(2, Math.ceil(length * 60));
    const times = Float32Array.from({ length: steps + 1 }, (_, i) => (length * i) / steps);
    const tracks: THREE.KeyframeTrack[] = [];
    for (const track of source.tracks) {
      const bone = track.name.slice(0, track.name.lastIndexOf('.'));
      if (!bone.endsWith(`_${side}`)) continue;
      const size = track.getValueSize();
      const read = track.InterpolantFactoryMethodLinear(new Float32Array(size));
      const values = new Float32Array(times.length * size);
      times.forEach((t, i) => values.set(read.evaluate(then(t)) as ArrayLike<number>, i * size));
      const moved = track.clone();
      moved.times = times;
      moved.values = values;
      tracks.push(moved);
    }
    if (!tracks.length) return false;
    const made: ClipFacts = { ...was, ...facts, length, loop: false, arms: side };
    this.facts[as] = made;
    this.give(side, as, made, length, tracks);
    this.measure(as);
    this.reset();
    return true;
  }

  /** How far into a one-shot clip an arm is, in seconds, or -1 if no arm is playing it. */
  reached(name: string): number {
    for (const arm of [this.arms.r, this.arms.l]) if (arm.shot?.clip.name === name) return arm.shot.t;
    return -1;
  }

  /** Loads a hero's arms and puts their weapons in their fists. The same pair is handed back if asked for again. */
  static load(classId: string, body: Body): Promise<FpArms> {
    return FpArms.open(
      `heroes/${classId}/fp_${ARMS_WORN[classId]?.[body] ?? body}.glb`,
      `heroes/${classId}/${body}.glb`,
    );
  }

  /**
   * Loads any file of this kind by its place in the assets folder. Weapons it names are fetched from the
   * folder it is in. When `bodyPath` is given and that hero body carries embedded PBR maps, its sculpted PBR
   * arms and hands are skinned onto this rig's bones. The same pair is handed back if asked for again.
   */
  static open(path: string, bodyPath?: string): Promise<FpArms> {
    const key = bodyPath ? `${path}|${bodyPath}` : path;
    let arms = loaded.get(key);
    if (!arms) {
      arms = (async () => {
        const [file, bodyGltf] = await Promise.all([
          loadFile(path),
          bodyPath ? loadFile(bodyPath).catch(() => null) : Promise.resolve(null),
        ]);
        // Clone the FP scene when grafting body arms so male and female variants sharing one FP rig never collide.
        const scene = bodyGltf ? (cloneSkinned(file.scene) as THREE.Group) : file.scene;
        if (bodyGltf) graftPbrBodyArms(scene, bodyGltf);
        const folder = path.slice(0, path.lastIndexOf('/') + 1);
        const root = scene.getObjectByName('fp_root');
        const carried = Object.entries((root?.userData.weapon ?? {}) as Partial<Record<Side, WeaponFacts>>) as Array<[Side, WeaponFacts]>;
        const body = bodyFromPaths(path, bodyPath);
        const weapons = await Promise.all(
          carried.map(async ([side, facts]) => {
            const weaponPath = `${folder}${facts.file}`;
            return {
              side,
              facts,
              model: (await loadWeaponFile(weaponPath, body)).scene.clone(true) as THREE.Group,
              scale: weaponScale(weaponPath),
              seatOffset: fpWeaponSeat(weaponPath, body, side),
            };
          }),
        );
        // The hero is named by the folder its arms are kept in: its metal shines as metal.
        const [hero = '', name = ''] = path.replace(/\.glb$/, '').split('/').slice(-2);
        return new FpArms(scene, file.animations, weapons, armsMetalOf(hero, name));
      })();
      loaded.set(key, arms);
    }
    return arms;
  }

  private sides(arms: Side | 'both'): Arm[] {
    return arms === 'both' ? [this.arms.r, this.arms.l] : [this.arms[arms]];
  }

  has(name: string): boolean {
    return this.facts[name] !== undefined && (this.arms.r.clips.has(name) || this.arms.l.clips.has(name));
  }

  /** Plays a one-shot clip on the arms it moves, over whatever they were doing. */
  shot(name: string, opts: ShotOptions = {}): boolean {
    if (!this.has(name)) return false;
    const facts = this.facts[name]!;
    const arms = this.sides(facts.arms);
    for (const arm of arms) arm.begin(name, opts.fade ?? SHOT_IN, opts.pauseAt ?? -1, SHOT_OUT, opts.keep ?? false, opts.from ?? 0);
    this.takeAim(name);
    if (name === 'equip') this.stowed = false;
    return true;
  }

  /** From now until it ends, a clip that names where its spell starts is where spells start. */
  private takeAim(name: string): void {
    const facts = this.facts[name]!;
    const node = facts.from && this.nodes[facts.from];
    if (node) this.aimed = { name, side: facts.arms === 'both' ? 'r' : facts.arms, node, at: this.fireAt.get(name) ?? null, fire: facts.fire ?? 0 };
  }

  /** Lets a clip that is waiting on one pose carry on. */
  release(name: string): void {
    for (const arm of [this.arms.r, this.arms.l]) if (arm.shot?.clip.name === name) arm.shot.pauseAt = -1;
  }

  /** Keeps a clip that is waiting on one pose waiting: a beam poured for as long as the button is held. */
  wait(name: string): void {
    for (const arm of [this.arms.r, this.arms.l]) if (arm.shot?.clip.name === name && arm.shot.pauseAt >= 0) arm.shot.patience = PATIENCE;
  }

  /**
   * Holds a looping pose (`alt_hold`, `ult_aim`) until told otherwise with null. A `…_hold` loop is raised by
   * its `…_start` clip and lowered by its `…_end` clip where the art has them. An `…_end` clip with a `fire`
   * fact is the shot itself (the pyromancer's lance), and is left for the game to play when the shot goes.
   */
  hold(name: string | null): void {
    if (name !== null && !this.has(name)) name = null;
    if (name === this.held) return;
    const was = this.held;
    this.held = name;
    if (was) {
      const stem = was.endsWith('_hold') ? was.slice(0, -5) : null;
      const end = stem && this.has(`${stem}_end`) && this.facts[`${stem}_end`]!.fire === undefined ? `${stem}_end` : null;
      for (const arm of this.sides(this.facts[was]!.arms)) {
        // An arm busy with something else (a charge that lowers the shield) is left to it.
        const busy = arm.shot !== null && arm.shot.clip.name !== `${stem}_start`;
        arm.setRest(null, HOLD_OUT);
        if (end && !busy) arm.begin(end, SHOT_IN);
        else if (!busy && arm.shot) {
          arm.shot = null;
          arm.freeze(HOLD_OUT);
        }
      }
    }
    if (name) {
      const start = name.endsWith('_hold') && this.has(`${name.slice(0, -5)}_start`) ? `${name.slice(0, -5)}_start` : null;
      for (const arm of this.sides(this.facts[name]!.arms)) {
        arm.setRest(arm.clips.get(name) ?? null, HOLD_IN);
        if (start) arm.begin(start, SHOT_IN, -1, START_OUT);
      }
      if (start) this.takeAim(start);
    }
  }

  /** True while a one-shot clip of this name is still playing on either arm. */
  playing(name: string): boolean {
    return this.arms.r.shot?.clip.name === name || this.arms.l.shot?.clip.name === name;
  }

  /** Seconds a one-shot clip still has to run, or 0 when it is not playing. */
  left(name: string): number {
    const shot = this.arms.r.shot?.clip.name === name ? this.arms.r.shot : this.arms.l.shot?.clip.name === name ? this.arms.l.shot : null;
    return shot ? Math.max(0, shot.clip.length - shot.t) : 0;
  }

  /** True while neither arm is playing a one-shot or holding a pose. */
  get resting(): boolean {
    return !this.arms.r.shot && !this.arms.l.shot && !this.held;
  }

  /** The node a spell starts from, if these arms have it. */
  node(from: From): THREE.Object3D | undefined {
    return this.nodes[from];
  }

  /**
   * Where a spell made this instant should start, in the view scene: the place the art names for the clip that
   * is playing, or failing that the head of the weapon. The view's matrices must be up to date.
   */
  aim(out: THREE.Vector3): THREE.Vector3 {
    const aimed = this.aimed;
    if (aimed) {
      const shot = this.arms[aimed.side].shot;
      if (shot?.clip.name !== aimed.name) this.aimed = null;
      else if (aimed.at && shot.t < aimed.fire) return out.copy(aimed.at).applyMatrix4(this.root.matrixWorld);
      else return aimed.node.getWorldPosition(out);
    }
    const from = this.held ? this.facts[this.held]?.from : undefined;
    const node = (from && this.nodes[from]) ?? this.nodes.tip ?? this.nodes.palm_r;
    return node ? node.getWorldPosition(out) : out.set(0.3, -0.25, -0.6).applyMatrix4(this.root.matrixWorld);
  }

  /**
   * What the hands carry just now, whatever the clips say: `right` and `left` are false while that hand's
   * weapon is away, and `size` draws the right hand's weapon smaller or larger about the place it is held.
   */
  carry(right: boolean, left: boolean, size = 1): void {
    this.away.r = !right;
    this.away.l = !left;
    if (size === this.size) return;
    this.size = size;
    const weapon = this.weapons.r, seat = this.seats.r;
    if (!weapon || !seat) return;
    weapon.scale.setScalar(this.baseScale.r * size);
    weapon.position.copy(seat).multiplyScalar(size);
  }

  /** What one hand holds, if anything. */
  weapon(side: Side): THREE.Object3D | undefined {
    return this.weapons[side];
  }

  /**
   * Lifts the whole of one arm by (x, y, z) in the eye's space above where its clips hold it: a shield brought
   * up into sight. The clips never see the lift, so a move begun meanwhile eases from where they hold the arm.
   */
  raise(side: Side, x: number, y: number, z: number): void {
    let raiser = this.raisers[side];
    if (!raiser) {
      if (x === 0 && y === 0 && z === 0) return;
      const top = this.root.children.find((node) => (node as THREE.Bone).isBone && node.name.endsWith(`_${side}`));
      if (!top) return;
      raiser = new THREE.Object3D();
      raiser.name = `raise_${side}`;
      this.root.add(raiser);
      raiser.add(top);
      this.raisers[side] = raiser;
    }
    raiser.position.set(x, y, z);
  }

  /** Drops whatever the arms were doing and stands them still, weapons in hand. */
  reset(): void {
    this.arms.r.clear();
    this.arms.l.clear();
    this.held = null;
    this.aimed = null;
    this.stowed = false;
    this.update(0, 0, 0);
  }

  /**
   * `stride` is how much of a two-step cycle of the run to move on by, and `moving` how much of the run shows
   * over standing still, 0 to 1.
   */
  update(dt: number, stride: number, moving: number): void {
    this.idleTime += dt;
    this.moveTime = (this.moveTime + stride) % 1;
    const arms = [this.arms.r, this.arms.l];
    for (const arm of arms) arm.advance(dt, this.idleTime, this.moveTime, moving);
    this.evaluate(dt);

    // A thrown weapon leaves the hand, and a fresh one is in it when the hand comes back.
    for (const arm of arms) {
      const weapon = this.weapons[arm.side];
      const shot = arm.shot;
      const gone = shot?.clip.facts.gone;
      let thrown = false;
      if (shot && gone !== undefined && shot.t >= gone && !shot.keep) {
        const back = shot.clip.facts.back;
        if (back === undefined) this.stowed = true;
        else thrown = shot.t < back;
      }
      if (weapon) weapon.visible = !this.stowed && !thrown && !this.away[arm.side];
    }
  }

  /** Has the clips pose the bones, then eases each arm from the pose it last froze. */
  private evaluate(dt: number): void {
    const arms = [this.arms.r, this.arms.l];
    for (const arm of arms) arm.restore();
    this.mixer.update(0);
    for (const arm of arms) arm.settle(dt);
  }

  /** Frees the picture and shapes held on the graphics card. They are sent again if the arms are shown again. */
  dispose(): void {
    this.scene.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (!mesh.userData.sharedTextures) mat.map?.dispose();
      mat.dispose();
      (mesh as THREE.SkinnedMesh).skeleton?.dispose();
    });
  }
}

const loaded = new Map<string, Promise<FpArms>>();

/**
 * The arms a body wears in its own view, where they are not its own file's. The templar's and necromancer's
 * women's arms are a pale sleeve and a bare hand, while in the world both wear armour to the wrist: the
 * templar gold vambraces, the necromancer dark purple. The men's arms are those armoured forearms in a
 * gauntlet, which hides the hand, so they suit either body.
 */
export const ARMS_WORN: Readonly<Record<string, Partial<Record<Body, Body>>>> = {
  templar: { female: 'male' },
  necromancer: { female: 'male' },
};
