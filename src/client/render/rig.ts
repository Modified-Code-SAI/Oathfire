// A body that moves: a hero, a skeleton the necromancer raised, or one of the druid's beasts.
//
// Heroes and skeletons share one 23-bone skeleton and one set of clips, played here in layers
// so a hero can run with the legs, cast with the chest and arms, and keep a weapon held upright
// in the right hand, all at once:
//   legs      root, pelvis and both legs
//   chest     spine, neck, head, and any arm that is not holding something
//   held arm  the right arm of a hero with a weapon, the left arm of one with a shield
// The beasts have their own skeletons and clips and play them whole.

import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { castAsBody } from './bodyShadow';
import { Blow, blowPace } from './blow';
import { CARRY_ARM, addSwing, aheadTurn, armSwing, leanOf, sideOf, turnOf, uprightTurn } from './carry';
import { castLegs } from './castLegs';
import { Stagger } from './stagger';
import { Cloth } from './clothSwing';
import { Feet, type Ground } from './footIk';
import { BeastLife, type BeastMove } from './beastLife';
import { wearHollows } from './hollows';
import { type MetalKey, metalOf, shineMetal } from './heroMetal';
import { type Side, Hands, knotHands } from './handGraft';
import { seatHand } from './handSeat';
import { bodyHasPbrMaps, findExtra, hasPbrMaps, scaleHipTravel, sharpenMaps } from './heroModel';
import { heroSurface } from './heroSurface';
import type { DazeTurns } from './daze';
import type { DropTurns } from './drop';
import type { PullUpTurns } from './pullUp';
import type { ThrownTurns } from './thrown';
import { IdleLife } from './idleLife';
import { HEAD_AIM, headAim } from './headAim';
import type { HeroId } from '../../sim/data';
import { movesFor } from './moves';
import { addBackLight } from './backLight';
import './safeShading';
import { type Outline, addOutline } from './xray';

const LEGS = /^(root|pelvis|thigh_[lr]|calf_[lr]|foot_[lr]|ball_[lr])\./;
const ARM_R = /^(clavicle|upperarm|lowerarm|hand)_r\./;
const ARM_L = /^(clavicle|upperarm|lowerarm|hand)_l\./;
/** How far into the `victory` clip the right arm is fully up, in seconds. */
const RAISED_FROM = 0.5;
/** Clips made for one arm alone. */
const ARM_ONLY = new Set(['hold_staff', 'staff_fire', 'hold_shield', 'raise_shield', 'shield_up']);

/**
 * How the light on a body's edge falls off from its outline inward: the power of the slant it is raised to.
 * Shared by every body, and found by pictures and tests on a skin's materials (`userData.heroRim`).
 */
const rimPower = { value: 3.4 };

/** Where a body's edge light is weakest up close and where it is at full strength, in metres from the eye. */
const RIM_NEAR = 3.5;
const RIM_FAR = 18;
/** Global multiplier on team/hero silhouette rim strength (default 1; dusk maps can boost cleanly in M2). */
const rimScale = { value: 1 };
/** Shared shader clock for subtle animated Fresnel shimmers (updated once per frame in Actors.update). */
const skinTime = { value: 0 };

export const setHeroRimScale = (scale: number): void => {
  rimScale.value = Math.max(0.5, scale);
};

export const setSkinTime = (seconds: number): void => {
  skinTime.value = seconds;
};

/** The light on a body's edge that tells friend from foe, and its see-through fade. Shared by a body's materials. */
export class Skin {
  readonly materials: THREE.MeshStandardMaterial[] = [];
  private readonly rimColor = { value: new THREE.Color(0xffffff) };
  private readonly rimStrength = { value: 0 };
  /** How much of the edge light is kept on a body near the eye, as a share; then where that is so, and where it is full. */
  private readonly rimNear = { value: new THREE.Vector3(1, RIM_NEAR, RIM_FAR) };
  private readonly flash = { value: 0 };
  private readonly flashTint = { value: new THREE.Color(0xfff4d4) };
  private readonly shield = { value: 0 };
  private opacity = 1;
  /** The body's outline through walls (see xray.ts), at full strength; 0 when it has none. */
  private outlineFull = 0;
  private outlineShare = 1;
  readonly outline: Outline = { color: { value: new THREE.Color() }, strength: { value: 0 } };

  /**
   * Makes a body's own copy of a material, so one hero can fade or flash without the others. Where the hero's
   * picture has metal on it (`metal`), that shines as metal, as their arms do in their own view.
   */
  wear(source: THREE.MeshStandardMaterial, metal?: MetalKey): THREE.MeshStandardMaterial {
    const mat = source.clone();
    const pbr = hasPbrMaps(mat);
    if (pbr) {
      // Respect authored PBR maps (delit BaseColor + tangent-space Normal + ORM + optional Emissive).
      sharpenMaps(mat);
    } else {
      // The texture carries the whole look. Plain, rough shading lets the world's light do the rest.
      mat.metalness = 0;
      mat.roughness = 0.82;
    }
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.rimColor = this.rimColor;
      shader.uniforms.rimStrength = this.rimStrength;
      shader.uniforms.rimNear = this.rimNear;
      shader.uniforms.rimPower = rimPower;
      shader.uniforms.rimScale = rimScale;
      shader.uniforms.hitFlash = this.flash;
      shader.uniforms.hitTint = this.flashTint;
      shader.uniforms.shieldGlow = this.shield;
      shader.uniforms.skinTime = skinTime;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform vec3 rimColor;\nuniform float rimStrength;\nuniform vec3 rimNear;\nuniform float rimPower;\nuniform float rimScale;\nuniform float hitFlash;\nuniform vec3 hitTint;\nuniform float shieldGlow;\nuniform float skinTime;',
        )
        // The edge is found from the body's own shape, before the painted relief and the normal map tip it, so
        // it lights the outline and not every engraved line and plate edge on the armour.
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nvec3 rimNormal = normal;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          float rimDot = dot(vViewPosition, vViewPosition) > 1e-12 ? saturate(dot(normalize(rimNormal), normalize(vViewPosition))) : 1.0;
          float rimBase = max(1.0 - rimDot, 0.0);
          float rimEdge = pow(rimBase, max(rimPower, 0.01));
          float rimWide = rimBase * rimBase;
          // Weaker near the eye, where the body is plain to see, and full far off, where it is small.
          float rimShare = mix(rimNear.x, 1.0, smoothstep(rimNear.y, rimNear.z, length(vViewPosition)));
          totalEmissiveRadiance += rimColor * rimStrength * rimShare * rimEdge * rimScale;
          totalEmissiveRadiance += hitTint * hitFlash * (0.14 + 0.95 * rimWide + 0.65 * rimEdge);
          if (shieldGlow > 0.001) {
            float wardWave = 0.72 + 0.28 * sin(vViewPosition.y * 12.0 - skinTime * 6.5);
            totalEmissiveRadiance += vec3(0.46, 0.84, 1.0) * shieldGlow * (0.06 + 0.88 * rimWide * wardWave + 0.45 * rimEdge);
          }`,
        );
      // The low sun from behind lights a bright edge round the body (backLight.ts).
      addBackLight(shader);
    };
    mat.userData.heroRim = rimPower;
    mat.customProgramCacheKey = () => (pbr ? 'oathfire-skin-pbr' : 'oathfire-skin');
    if (!pbr) {
      heroSurface(mat);
      if (metal) shineMetal(mat, metal);
    }
    this.materials.push(mat);
    return mat;
  }

  /** The edge light's colour and strength, and the share of it kept on the body near the eye (1 keeps it all). */
  setRim(color: THREE.ColorRepresentation, strength: number, near = 1): void {
    this.rimColor.value.set(color);
    this.rimStrength.value = strength;
    this.rimNear.value.x = near;
  }

  /** Shows the body through walls as an outline in a colour, as strong as asked and faded with the body. */
  showThroughWalls(root: THREE.Object3D, color: THREE.ColorRepresentation, strength: number): void {
    this.outline.color.value.set(color);
    this.outlineFull = strength;
    this.outline.strength.value = strength * this.opacity * this.outlineShare;
    addOutline(root, this.outline);
  }

  /** How much of its outline through walls a body keeps, 0 to 1: none for one gone under water. */
  keepOutline(share: number): void {
    if (share === this.outlineShare) return;
    this.outlineShare = share;
    this.outline.strength.value = this.outlineFull * this.opacity * share;
  }

  setFlash(amount: number, color?: THREE.ColorRepresentation): void {
    this.flash.value = amount;
    if (color !== undefined) this.flashTint.value.set(color);
  }

  /** Active shield / arcane ward Fresnel aura shimmer, 0 to 1. */
  setShield(amount: number): void {
    this.shield.value = Math.max(0, Math.min(1, amount));
  }

  /** 1 is solid. Below that the body is drawn see-through. */
  setOpacity(opacity: number): void {
    if (opacity === this.opacity) return;
    const wasSolid = this.opacity >= 1, solid = opacity >= 1;
    this.opacity = opacity;
    this.outline.strength.value = this.outlineFull * opacity * this.outlineShare;
    for (const mat of this.materials) {
      mat.opacity = opacity;
      if (wasSolid !== solid) {
        mat.transparent = !solid;
        mat.depthWrite = solid;
      }
    }
  }

  dispose(): void {
    for (const mat of this.materials) mat.dispose();
  }
}

/** Copies a model so it can stand in the world, shows its full or its lighter mesh, and gives it its own skin. */
const stand = (gltf: GLTF, light: boolean, skin: Skin, hero?: HeroId): THREE.Group => {
  const root = cloneSkinned(gltf.scene) as THREE.Group;
  root.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    mesh.visible = mesh.name.endsWith('_lod1') === light;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // Bones move the mesh well outside its resting bounds, so never cull it by them.
    mesh.frustumCulled = false;
    mesh.material = skin.wear(mesh.material as THREE.MeshStandardMaterial, metalOf(hero, mesh.name));
    castAsBody(mesh);
  });
  return root;
};

export interface BipedOptions {
  /** Draw the lighter mesh. */
  light: boolean;
  /** The right arm holds a weapon upright, whatever the rest of the body does. */
  holdRight: boolean;
  /** The left arm carries a shield. */
  holdLeft: boolean;
  /** Whose body this is, for a hero's: it has the emotes, that hero's own among them. A raised skeleton has none. */
  hero?: HeroId;
  /**
   * The hero's hands with fingers (`heroes/<class>/hands_<body>.glb`, see handGraft.ts), put on in place of the
   * body's own, and which of them hold something. Without them the body keeps its own hands.
   */
  hands?: { file: GLTF; holds: Record<Side, boolean>; metal?: MetalKey } | null;
}

/** Moves made with the weapon or a fist, in which a free hand stays closed. Every other move opens it as the spell leaves. */
const CLOSED_HAND = new Set(['throw_over', 'swing_down', 'swing_back', 'flick_r', 'flick_l', 'cast_ability', 'victory', 'ab_roar', 'ab_slam', 'ab_charge', 'ab_brace', 'ab_leap', 'ab_spring', 'call_rally', 'call_rally_r']);

/**
 * How fast the ground goes by under each running clip played at its own pace, in metres a second, for the
 * reference body: the distance the planted foot travels while it is down, over the time it is down.
 */
const CLIP_SPEED: Readonly<Record<string, number>> = { run_fwd: 4.9, run_back: 4.9, strafe_l: 4.9, strafe_r: 4.9, sprint: 5.8, walk: 0.8 };
/** The four runs the legs blend between, by the way the body is going. */
export const RUNS = ['run_fwd', 'run_back', 'strafe_l', 'strafe_r'] as const;
/**
 * Where in its cycle each run has the left foot just coming down, as a share of the cycle. The runs are played
 * in step, so that a run between two of them puts each foot down once, not twice. Running back is running
 * forward played in reverse, so its left foot lands near the end of the cycle instead of the start.
 */
const RUN_STEP: Readonly<Record<string, number>> = { run_fwd: 0, run_back: 13 / 16, strafe_l: 0, strafe_r: 0 };

/**
 * How much of each of the four runs to play for a body going `ahead` metres a second along the way it faces and
 * `across` metres a second to its right. The shares add up to one: straight on is all one run, a diagonal is
 * half of each of its two neighbours.
 */
export const runShares = (ahead: number, across: number): Record<(typeof RUNS)[number], number> => {
  const f = Math.max(0, ahead), b = Math.max(0, -ahead), r = Math.max(0, across), l = Math.max(0, -across);
  const sum = f + b + r + l;
  if (sum < 1e-6) return { run_fwd: 1, run_back: 0, strafe_l: 0, strafe_r: 0 };
  return { run_fwd: f / sum, run_back: b / sum, strafe_l: l / sum, strafe_r: r / sum };
};

/** A spring that settles on zero with a little give, for a body knocked by a blow. */
class Sway {
  x = 0;
  z = 0;
  private vx = 0;
  private vz = 0;
  /** A push, in radians a second, toward (dx, dz). */
  kick(dx: number, dz: number, speed: number): void {
    this.vx += dx * speed;
    this.vz += dz * speed;
  }
  step(dt: number): void {
    // About three swings a second, damped so it settles after one small overshoot.
    const k = 360, c = 22;
    for (let left = dt; left > 0; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      this.vx += (-k * this.x - c * this.vx) * h;
      this.vz += (-k * this.z - c * this.vz) * h;
      this.x += this.vx * h;
      this.z += this.vz * h;
    }
    const most = 0.42;
    const size = Math.hypot(this.x, this.z);
    if (size > most) {
      this.x *= most / size;
      this.z *= most / size;
    }
  }
}

/** A clip laid over the legs (and the chest, unless a cast holds it) for a moment: the spring of a jump, the give of a landing. */
interface Overlay {
  legs: THREE.AnimationAction;
  chest: THREE.AnimationAction;
  /** Seconds since it began. */
  t: number;
  /** How strongly it shows at its height, 0 to 1. */
  peak: number;
  /** Seconds to rise, to hold, and to fade. */
  rise: number;
  hold: number;
  fade: number;
}

/** What the legs and chest come back to between casts: one loop played at a pace, or the runs blended by the way the body goes. */
type Base = { kind: 'one'; name: string; speed: number } | { kind: 'run'; ahead: number; across: number; speed: number };

/** A hero or a raised skeleton, on the shared skeleton and clips. */
export class Biped {
  readonly root: THREE.Group;
  readonly skin = new Skin();
  private readonly mixer: THREE.AnimationMixer;
  private readonly legs = new Map<string, THREE.AnimationAction>();
  private readonly chest = new Map<string, THREE.AnimationAction>();
  /** The chest layer with both arms in it, for a swing that needs the weapon arm. */
  private readonly chestAll = new Map<string, THREE.AnimationAction>();
  private readonly arm = new Map<string, THREE.AnimationAction>();
  private readonly spine: THREE.Object3D | undefined;
  /** The bones that turn the upper body toward where the eyes look while the feet stay put, and each one's share of the turn. */
  private readonly twisters: Array<[THREE.Object3D, number]> = [];
  private readonly upper: THREE.Object3D | undefined;
  private readonly neck: THREE.Object3D | undefined;
  /** This body's stride against the reference body's: longer legs cover more ground a step. */
  private readonly stride: number;

  /** What the legs and chest are playing between casts, and how fast a change of it is blended in, per second. */
  private base: Base = { kind: 'one', name: 'idle', speed: 1 };
  private blend = 1 / 0.18;
  /** How much of each loop is playing on legs and chest, by clip name. */
  private readonly weights = new Map<string, number>();
  /** How far through a running step the legs are, 0 to 1, shared by every run so that they stay in step. */
  private phase = 0;
  /** Clips played once over the chest (casts, swings, the arm raised) and over the legs (falling down), fading by themselves. */
  private readonly chestShots = new Set<THREE.AnimationAction>();
  private readonly legShots = new Set<THREE.AnimationAction>();
  private readonly overlays: Overlay[] = [];
  /** Secondary ping-pong actions created lazily when a chest/weapon shot re-triggers itself mid-play. */
  private readonly altAction = new Map<THREE.AnimationAction, THREE.AnimationAction>();
  /** Smoothstep weight ramps driven from each action's actual current effective weight (fixes Three.js fadeIn/fadeOut snap). */
  private readonly fades = new Map<THREE.AnimationAction, { from: number; to: number; t: number; dur: number; stopAtZero: boolean }>();

  private shotNow: THREE.AnimationAction | null = null;
  private shotLeft = 0;
  private shotFade = 0.16;
  /** How long the move over the chest that began last takes, in seconds. */
  private shotLength = 0;
  private shotTookArms = false;
  private rightNow: THREE.AnimationAction | null = null;
  private rightShotLeft = 0;
  private leftNow: THREE.AnimationAction | null = null;
  private down = false;
  private up = false;
  /** The emote playing over the whole body, and how long it has left (forever, for one held or going round). */
  private emoteNow: { legs: THREE.AnimationAction; chest: THREE.AnimationAction; left: number } | null = null;

  private readonly sway = new Sway();
  /** How far the upper body was last turned from the hips toward where the eyes look, in radians. */
  private twistNow = 0;
  /** The hands with fingers, where this body wears them, and seconds left of a free hand held open by a spell. */
  readonly hands: Hands | null = null;
  private handOpen = 0;
  /** The swing of what hangs below the belt, for a body with anything loose there. */
  readonly cloth: Cloth | null;
  /** The feet, set on the ground under them where there is ground to set them on. */
  readonly feet: Feet | null;
  /** Breath, bearing and glances laid over the clips. */
  private readonly life: IdleLife;
  /** The head, and this body's own pace for the shared `idle`, so that no two stand in step. */
  private readonly head: THREE.Object3D | undefined;
  private readonly clavicles: THREE.Object3D[];
  /** The forearm that holds the weapon, which sags while dazed. */
  private readonly foreR: THREE.Object3D | undefined;
  /** How a stun has the body reel this frame (daze.ts), or null. */
  private reeling: DazeTurns | null = null;
  /** The upper arms, left and right, flung out while thrown. */
  private readonly upperArms: [THREE.Object3D | undefined, THREE.Object3D | undefined];
  /** How a blow has the body thrown about this frame (thrown.ts), or null. */
  private flying: ThrownTurns | null = null;
  /** The thighs and shins, left and right, brought up in a pull-up. */
  private readonly legBones: Array<[THREE.Object3D, THREE.Object3D]>;
  /** How the body climbs onto a ledge this frame (pullUp.ts), or null. */
  private climbing: PullUpTurns | null = null;
  /** How a drop from a height poses the body this frame (drop.ts), or null. */
  private dropping: DropTurns | null = null;
  /** A swing or a throw carried by the whole body (blow.ts). */
  private readonly blowing = new Blow();
  /** The hips rocked by a heavy blow (stagger.ts). */
  private readonly staggering = new Stagger();
  /**
   * The arms that hold something (carry.ts): the upper arm and forearm, the clips that pose them and what share of a
   * free arm's swing each keeps; the shared clips by name, for that swing; and the chest's own up and the way it faces
   * as the body was made.
   */
  private readonly held: Array<{ side: Side; upper: THREE.Object3D; fore: THREE.Object3D | undefined; poses: THREE.AnimationAction[]; swing: number }> = [];
  private readonly sources = new Map<string, THREE.AnimationClip>();
  private readonly chestUp = new THREE.Vector3(0, 1, 0);
  private readonly chestAhead = new THREE.Vector3(0, 0, 1);
  private readonly idlePace = 0.94 + Math.random() * 0.12;
  /**
   * The bones the breath, bearing and glances turned last frame, and how each stood before: put back before the
   * clips play again, so a bone no clip is moving now (a held arm's shoulder) does not keep turning further.
   */
  private readonly lived = new Map<THREE.Object3D, THREE.Quaternion>();
  private readonly livedNow = new Set<THREE.Object3D>();
  private readonly baseTurn: THREE.Quaternion;
  private leanAhead = 0;
  private leanSide = 0;

  private readonly q = new THREE.Quaternion();
  private readonly parentQ = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly by = new THREE.Quaternion();
  private readonly side = new THREE.Vector3();
  private readonly away = new THREE.Vector3();
  private readonly tilt = new THREE.Vector3();
  private readonly chestQ = new THREE.Quaternion();
  private readonly swingBy = new THREE.Vector3();
  private readonly elbowBy = new THREE.Vector3();
  private readonly leanAngles = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(body: GLTF, clips: GLTF, private readonly options: BipedOptions) {
    this.root = stand(body, options.light, this.skin, options.hero);
    this.baseTurn = this.root.quaternion.clone();
    // PBR hero bodies already carry sculpted 5-finger hands and QA-verified weapon sockets; keep them native.
    const pbrBody = bodyHasPbrMaps(body.scene);
    // A shaft held upright goes in the hand that is drawn, where this body's hand is not where a plain one would be.
    const palm = !pbrBody && options.holdRight ? this.root.getObjectByName('hand_r_attach') : undefined;
    if (palm) seatHand(this.root, palm);
    if (!pbrBody && options.hands && options.hero) {
      this.root.traverse((node) => {
        if ((node as THREE.SkinnedMesh).isSkinnedMesh) knotHands(node as THREE.SkinnedMesh);
      });
      // As their own view shows them (heroMetal.ts `armsMetalOf`).
      const metal = options.hands.metal;
      this.hands = new Hands(options.hands.file, this.root, options.hands.holds, (mat) => this.skin.wear(mat, metal));
    }
    // Found with the body as it stands in the file, before any clip moves it.
    wearHollows(this.root);
    this.cloth = Cloth.on(this.root);
    this.feet = Feet.on(this.root);
    this.spine = this.root.getObjectByName('spine_02');
    this.upper = this.root.getObjectByName('spine_03');
    this.neck = this.root.getObjectByName('neck_01');
    this.head = this.root.getObjectByName('Head');
    this.clavicles = ['clavicle_l', 'clavicle_r'].map((n) => this.root.getObjectByName(n)).filter((b): b is THREE.Object3D => !!b);
    this.foreR = this.root.getObjectByName('lowerarm_r');
    this.upperArms = [this.root.getObjectByName('upperarm_l'), this.root.getObjectByName('upperarm_r')];
    this.legBones = (['l', 'r'] as const).flatMap((side) => {
      const thigh = this.root.getObjectByName(`thigh_${side}`), calf = this.root.getObjectByName(`calf_${side}`);
      return thigh && calf ? [[thigh, calf] as [THREE.Object3D, THREE.Object3D]] : [];
    });
    this.life = new IdleLife(options.hero);
    // Which way is up and which is ahead for the chest, in the chest's own frame, while the body stands as the file has it.
    if (this.upper) {
      this.root.getWorldQuaternion(this.turn);
      this.upper.getWorldQuaternion(this.chestQ).invert();
      this.chestUp.applyQuaternion(this.turn).applyQuaternion(this.chestQ);
      this.chestAhead.applyQuaternion(this.turn).applyQuaternion(this.chestQ);
    }
    for (const [name, share] of [['spine_01', 0.3], ['spine_02', 0.3], ['spine_03', 0.25], ['neck_01', 0.15]] as const) {
      const bone = this.root.getObjectByName(name);
      if (bone) this.twisters.push([bone, share]);
    }
    this.mixer = new THREE.AnimationMixer(this.root);

    // Hip travel in the clips is for the reference body; rescale it for this one.
    const hip = findExtra(body, 'hip_height'), refHip = findExtra(clips, 'ref_hip_height');
    this.stride = hip && refHip ? hip / refHip : 1;
    const stride = this.stride;
    const part = (source: THREE.AnimationClip, keep: (track: string) => boolean, tag: string): THREE.AnimationAction => {
      const clip = source.clone();
      clip.name = `${source.name}:${tag}`;
      clip.tracks = clip.tracks.filter((track) => keep(track.name));
      scaleHipTravel(clip, stride);
      return this.mixer.clipAction(clip);
    };
    const held = (track: string): boolean => (options.holdRight && ARM_R.test(track)) || (options.holdLeft && ARM_L.test(track));
    for (const source of clips.animations) {
      if (ARM_ONLY.has(source.name)) {
        this.arm.set(source.name, part(source, () => true, 'arm'));
        continue;
      }
      this.sources.set(source.name, source);
      this.legs.set(source.name, part(source, (t) => LEGS.test(t), 'legs'));
      this.chest.set(source.name, part(source, (t) => !LEGS.test(t) && !held(t), 'chest'));
      this.chestAll.set(source.name, part(source, (t) => !LEGS.test(t), 'all'));
    }
    // The moves made in code (a hurled axe, a flicked knife, a swing and a backhand) start and end in this body's
    // own way of standing, weapon in hand, so they lay over it without a jolt.
    const rest = ['idle', ...(options.holdRight ? ['hold_staff'] : []), ...(options.holdLeft ? ['hold_shield'] : [])];
    for (const move of movesFor(body, clips, rest, stride, options.hero)) {
      this.chest.set(move.name, part(move, (t) => !LEGS.test(t) && !held(t), 'chest'));
      this.chestAll.set(move.name, part(move, (t) => !LEGS.test(t), 'all'));
      // An emote moves the legs and the hips too.
      if (move.tracks.some((t) => LEGS.test(t.name))) this.legs.set(move.name, part(move, (t) => LEGS.test(t), 'legs'));
    }
    if (options.holdRight) this.rightNow = this.begin(this.arm.get('hold_staff'), 0);
    if (options.holdLeft) this.leftNow = this.begin(this.arm.get('hold_shield'), 0);
    // The arms that hold something are carried (carry.ts). A raised shield is not: it is held square to the chest.
    for (const [side, on, poses, swing] of [['r', options.holdRight, ['hold_staff', 'staff_fire'], CARRY_ARM.swing], ['l', options.holdLeft, ['hold_shield'], CARRY_ARM.shield]] as const) {
      const upper = this.root.getObjectByName(`upperarm_${side}`);
      const found = poses.map((name) => this.arm.get(name)).filter((a): a is THREE.AnimationAction => !!a);
      if (on && upper && found.length) this.held.push({ side, upper, fore: this.root.getObjectByName(`lowerarm_${side}`), poses: found, swing });
    }
    this.setLoop('idle', 1, 0);
  }

  /** Lazily returns a twin action on a cloned clip so re-triggering the same clip crossfades smoothly instead of snapping. */
  private twinOf(action: THREE.AnimationAction): THREE.AnimationAction {
    let alt = this.altAction.get(action);
    if (!alt) {
      const clip = action.getClip().clone();
      clip.name = `${clip.name}:alt`;
      alt = this.mixer.clipAction(clip);
      this.altAction.set(action, alt);
      this.altAction.set(alt, action);
    }
    return alt;
  }

  /** Smoothly fades an action from its current effective weight to `to` over `dur` seconds (no 0/1 snap). */
  private fadeTo(action: THREE.AnimationAction, to: number, dur: number, stopAtZero = false): void {
    action.stopFading();
    const from = action.enabled ? action.getEffectiveWeight() : 0;
    if (dur <= 0 || Math.abs(to - from) < 1e-4) {
      this.fades.delete(action);
      if (to <= 0) {
        action.setEffectiveWeight(0);
        if (stopAtZero) action.stop();
        action.enabled = false;
      } else {
        action.enabled = true;
        action.setEffectiveWeight(to);
        if (!action.isRunning()) action.play();
      }
      return;
    }
    action.enabled = true;
    action.setEffectiveWeight(from);
    if (!action.isRunning()) action.play();
    this.fades.set(action, { from, to, t: 0, dur, stopAtZero });
  }

  /** Advances all active smoothstep weight ramps before `chestOver`/`legOver` are summed in `mix()`. */
  private stepFades(dt: number): void {
    for (const [action, f] of this.fades) {
      f.t += dt;
      const u = Math.min(1, f.t / f.dur);
      const s = u * u * (3 - 2 * u);
      const w = f.from + (f.to - f.from) * s;
      action.setEffectiveWeight(w);
      if (u >= 1) {
        this.fades.delete(action);
        if (f.to <= 0) {
          if (f.stopAtZero) action.stop();
          action.enabled = false;
        }
      }
    }
  }

  private begin(action: THREE.AnimationAction | undefined, fade: number, once = false, speed = 1): THREE.AnimationAction | null {
    if (!action) return null;
    this.fades.delete(action);
    action.reset();
    action.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    action.clampWhenFinished = once;
    action.setEffectiveTimeScale(speed);
    if (fade > 0) {
      action.setEffectiveWeight(0);
      action.play();
      this.fadeTo(action, 1, fade);
    } else {
      action.setEffectiveWeight(1);
      action.play();
    }
    return action;
  }

  /** Sets what the body comes back to, blending it in over `fade` seconds (at once for 0). */
  private setBase(base: Base, fade: number): void {
    this.base = base;
    this.blend = fade > 0 ? 1 / fade : Infinity;
  }

  /** The clip the body keeps returning to: standing, running one way or another, falling. */
  setLoop(name: string, speed = 1, fade = 0.18): void {
    if (this.down || !this.legs.has(name)) return;
    const was = this.base;
    if (was.kind === 'one' && was.name === name) {
      was.speed = speed;
      return;
    }
    this.setBase({ kind: 'one', name, speed }, fade);
  }

  /**
   * Runs the way the body is going: `ahead` metres a second along the way it faces and `across` to its right.
   * The four runs are blended by that direction and played at the pace that keeps the planted foot still on the ground.
   */
  run(ahead: number, across: number, fade = 0.15): void {
    if (this.down) return;
    const speed = Math.hypot(ahead, across);
    if (this.base.kind === 'run') {
      Object.assign(this.base, { ahead, across, speed });
      return;
    }
    this.setBase({ kind: 'run', ahead, across, speed }, fade);
  }

  /**
   * Plays a clip once on the chest and arms while the legs carry on. With `arms`, the weapon arm
   * joins in (a swing or a throw) and takes up its hold again afterwards.
   */
  shot(name: string, arms = false, speed = 1, fade = 0.08): void {
    if (this.down) return;
    const action = (arms ? this.chestAll : this.chest).get(name);
    if (!action) return;
    this.endEmote(fade);
    const play = this.shotNow === action ? this.twinOf(action) : action;
    if (this.shotNow && this.shotNow !== play) this.fadeTo(this.shotNow, 0, fade, true);
    if (this.shotTookArms && !arms) this.holds(true, fade);
    this.up = false;
    this.shotNow = this.begin(play, fade, true, speed);
    this.chestShots.add(play);
    // A short, quick move is let go of a little later, so that most of it is seen before it fades.
    const length = play.getClip().duration / speed;
    this.shotLength = length;
    this.shotLeft = Math.max(0.6 * length, length - 0.16);
    this.shotFade = Math.max(0.05, Math.min(0.16, length - this.shotLeft));
    this.shotTookArms = arms;
    if (arms) this.holds(false, fade);
    // A spell leaves the free hand open; a blow or a throw keeps it a fist.
    this.handOpen = CLOSED_HAND.has(name) ? 0 : Math.max(0.25, this.shotLeft);
  }

  private holds(on: boolean, fade: number): void {
    for (const action of [this.rightNow, this.leftNow]) {
      if (!action) continue;
      // Never reset() held-arm clips or slam weight to 0/1: blend smoothly from current weight.
      this.fadeTo(action, on ? 1 : 0, fade, false);
    }
  }

  private endShot(fade: number): void {
    if (!this.shotNow) return;
    this.up = false;
    this.fadeTo(this.shotNow, 0, fade, true);
    this.shotNow = null;
    if (this.shotTookArms) this.holds(true, fade);
    this.shotTookArms = false;
  }

  /**
   * Makes a call's gesture (callMoves.ts): the move `name` over the chest and the free arm, or with the weapon arm too.
   * Not while a shot or an ability's move is under way, an emote is played, or the body is down: those come first.
   */
  gesture(name: string, weaponArm: boolean): void {
    if (this.down || this.shotNow || this.emoteNow || this.up) return;
    this.shot(name, weaponArm, 1, 0.12);
  }

  /**
   * Throws the weapon arm up to the sky and holds it there for `hold` seconds: a call to something overhead.
   * It is the arm of the `victory` clip, taken from the moment it is up, over whatever the rest of the body does.
   */
  raise(hold: number): void {
    const up = this.chestAll.get('victory');
    if (this.down || !up) return;
    this.endEmote(0.1);
    const again = this.shotNow === up;
    if (this.shotNow && !again) this.fadeTo(this.shotNow, 0, 0.1, true);
    if (!again) {
      this.shotNow = this.begin(up, 0.1, true, 0.6);
      this.chestShots.add(up);
      up.time = RAISED_FROM;
    }
    // Called again while it is still up, the arm stays where it is, and stays longer.
    this.shotLeft = hold;
    this.shotFade = 0.16;
    this.shotTookArms = true;
    this.up = true;
    this.holds(false, 0.1);
  }

  /**
   * Plays an emote over the whole body, legs and all: a clip from the shared file (`victory`, `dance`) or a move
   * made in code (emoteMoves.ts). `once` plays it and lets go; `hold` keeps its last pose and `loop` goes round
   * until `endEmote`. Returns how long it is, in seconds, or 0 if this body has no such emote or is down.
   */
  emote(name: string, how: 'once' | 'hold' | 'loop' = 'once', fade = 0.25): number {
    const legs = this.legs.get(name), chest = this.chestAll.get(name);
    if (this.down || !legs || !chest) return 0;
    this.endShot(fade);
    this.endEmote(fade);
    this.overlays.length = 0;
    for (const action of [legs, chest]) this.begin(action, fade, how !== 'loop');
    this.legShots.add(legs);
    this.chestShots.add(chest);
    this.holds(false, fade);
    const length = legs.getClip().duration;
    this.emoteNow = { legs, chest, left: how === 'once' ? length : Infinity };
    return length;
  }

  /** Lets go of the emote playing, if any, and the body goes back to what it was doing over `fade` seconds. */
  endEmote(fade = 0.3): void {
    const now = this.emoteNow;
    if (!now) return;
    this.emoteNow = null;
    this.fadeTo(now.legs, 0, fade, true);
    this.fadeTo(now.chest, 0, fade, true);
    if (!this.down) this.holds(true, fade);
  }

  /** True while an emote plays. */
  get emoting(): boolean {
    return this.emoteNow !== null;
  }

  /** True while the weapon arm is held up to the sky. The clip raises the arm; whoever hung a weapon in the hand turns it to point up. */
  get raised(): boolean {
    return this.up && !this.down;
  }

  /** A quick thrust of the held weapon, as a bolt leaves it. */
  thrust(): void {
    const fire = this.arm.get('staff_fire'), hold = this.arm.get('hold_staff');
    if (this.down || !this.options.holdRight || !fire || !hold || this.shotTookArms) return;
    const play = this.rightNow === fire ? this.twinOf(fire) : fire;
    if (play !== fire) {
      const rightHeld = this.held.find((h) => h.side === 'r');
      if (rightHeld && !rightHeld.poses.includes(play)) rightHeld.poses.push(play);
    }
    if (this.rightNow && this.rightNow !== play) this.fadeTo(this.rightNow, 0, 0.05, false);
    this.rightNow = this.begin(play, 0.05, true);
    this.rightShotLeft = play.getClip().duration;
  }

  /** Raises or lowers the shield on the left arm. */
  shield(up: boolean): void {
    if (!this.options.holdLeft) return;
    const next = this.arm.get(up ? 'shield_up' : 'hold_shield');
    if (!next || next === this.leftNow) return;
    if (this.leftNow) this.fadeTo(this.leftNow, 0, 0.2, false);
    this.leftNow = this.begin(next, 0.2);
    if (this.shotTookArms || this.down) this.fadeTo(next, 0, 0, false);
  }

  /** Lays a clip over the legs and chest for a moment, starting `from` seconds into it. */
  private overlay(name: string, from: number, speed: number, peak: number, rise: number, hold: number, fade: number): void {
    const legs = this.legs.get(name), chest = this.chest.get(name);
    if (this.down || !legs || !chest) return;
    for (let i = this.overlays.length - 1; i >= 0; i--) {
      const o = this.overlays[i]!;
      if (o.legs === legs) this.overlays.splice(i, 1);
    }
    for (const action of [legs, chest]) {
      action.reset().setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      action.setEffectiveTimeScale(speed).setEffectiveWeight(0).play();
      action.time = from;
    }
    this.overlays.push({ legs, chest, t: 0, peak, rise, hold, fade });
  }

  /** Springs off the ground: the legs tuck up under the body. A jump made in the air tucks harder and sooner. */
  jump(air = false): void {
    if (air) this.overlay('jump', 0.2, 1.4, 0.85, 0.05, 0.12, 0.3);
    else this.overlay('jump', 0.09, 1.2, 0.9, 0.06, 0.2, 0.3);
  }

  /** Comes down to the ground: knees give and the chest dips, deeper the harder the landing, `strength` 0 to 1. */
  land(strength: number): void {
    const s = Math.max(0, Math.min(1, strength));
    if (s <= 0) return;
    // The deepest part of the landing clip is a fifth of a second in; it is played from just before it, quickly.
    this.overlay('land', 0.1, 1.5, 0.35 + 0.5 * s, 0.05, 0.03 + 0.08 * s, 0.22 + 0.2 * s);
  }

  /**
   * A blow lands from the direction (dx, dz) in the world, pointing from the body toward where the blow came from.
   * The upper body is knocked away from it and springs back; `strength` 0 to 1.
   */
  flinch(dx: number, dz: number, strength: number, heft = 1): void {
    if (this.down) return;
    const size = Math.hypot(dx, dz);
    if (size < 1e-4) return;
    const s = Math.max(0, Math.min(1, strength));
    this.sway.kick(-dx / size, -dz / size, 2.2 + 5.5 * s);
    // A heavy one rocks the hips too, a heavy hero less (stagger.ts).
    this.staggering.kick(-dx / size, -dz / size, s, heft);
  }

  /**
   * A shot kicks the chest back from where it aims and it springs forward again (recoil.ts): `kick` in radians a
   * second on the chest's spring.
   */
  recoil(kick: number): void {
    if (this.down || kick <= 0) return;
    this.root.getWorldQuaternion(this.turn);
    const ahead = this.away.set(0, 0, 1).applyQuaternion(this.turn).applyAxisAngle(this.axis.set(0, 1, 0), this.twistNow);
    const flat = Math.hypot(ahead.x, ahead.z);
    if (flat < 1e-4) return;
    this.sway.kick(-ahead.x / flat, -ahead.z / flat, kick);
  }

  /** Leans the whole body: forward (positive) or back as it speeds up or slows, and to its right (positive) or left into a turn. In radians. */
  lean(ahead: number, side: number): void {
    this.leanAhead = ahead;
    this.leanSide = side;
  }

  /** Falls and stays down until `rise`. */
  fall(): void {
    if (this.down) return;
    this.endShot(0.1);
    this.endEmote(0.1);
    this.down = true;
    this.overlays.length = 0;
    this.setBase({ kind: 'one', name: '', speed: 1 }, 0.12);
    this.holds(false, 0.12);
    const legs = this.begin(this.legs.get('death'), 0.12, true), chest = this.begin(this.chestAll.get('death'), 0.12, true);
    if (legs) this.legShots.add(legs);
    if (chest) this.chestShots.add(chest);
  }

  rise(): void {
    if (!this.down) return;
    this.down = false;
    this.fades.clear();
    for (const action of [...this.legShots, ...this.chestShots]) action.stop();
    this.legShots.clear();
    this.chestShots.clear();
    this.shotNow = null;
    this.emoteNow = null;
    this.holds(true, 0);
    this.weights.clear();
    this.setBase({ kind: 'one', name: 'idle', speed: 1 }, 0);
  }

  node(name: string): THREE.Object3D | undefined {
    return this.root.getObjectByName(name);
  }

  private readonly wantScratch = new Map<string, number>();

  /** The loops and their shares that the base asks for now. */
  private wanted(): Map<string, number> {
    const want = this.wantScratch;
    want.clear();
    const base = this.base;
    if (this.down) return want;
    if (base.kind === 'one') {
      if (base.name) want.set(base.name, 1);
      return want;
    }
    const shares = runShares(base.ahead, base.across);
    for (const name of RUNS) if (shares[name] > 0) want.set(name, shares[name]);
    return want;
  }

  /** Plays the loops by their shares, with the runs kept in step, and lays any cast or overlay over them. */
  private mix(dt: number): void {
    this.stepFades(dt);
    const want = this.wanted();
    const share = this.blend === Infinity ? 1 : 1 - Math.exp(-dt * this.blend);
    for (const name of want.keys()) if (!this.weights.has(name)) this.weights.set(name, 0);
    for (const [name, w] of this.weights) {
      const next = w + ((want.get(name) ?? 0) - w) * share;
      if (next < 0.002 && !want.has(name)) {
        this.weights.delete(name);
        this.legs.get(name)?.stop();
        this.chest.get(name)?.stop();
        continue;
      }
      if (w === 0) {
        // A loop coming in from nothing starts at its beginning; standing about starts anywhere in it, so that
        // bodies that came in together do not sway as one.
        const from = name === 'idle' ? Math.random() : 0;
        for (const action of [this.legs.get(name), this.chest.get(name)]) {
          action?.reset().setLoop(THREE.LoopRepeat, Infinity).play();
          if (action && from > 0) action.time = from * action.getClip().duration;
        }
      }
      this.weights.set(name, next);
    }

    // The runs share one step, at the pace that keeps the planted foot still for how fast the body really goes.
    const base = this.base;
    const cycle = this.legs.get('run_fwd')?.getClip().duration ?? 0.93;
    if (base.kind === 'run') {
      const shares = runShares(base.ahead, base.across);
      let ground = 0;
      for (const name of RUNS) ground += shares[name] * (CLIP_SPEED[name] ?? 4.9);
      const pace = Math.max(0.55, Math.min(1.7, base.speed / (ground * this.stride)));
      this.phase = (this.phase + (dt * pace) / cycle) % 1;
    } else if ((RUNS as readonly string[]).includes(base.name)) {
      // One run asked for by name, at a pace of its own.
      this.phase = (this.phase + (dt * base.speed) / cycle) % 1;
    }
    for (const name of RUNS) {
      if (!this.weights.has(name)) continue;
      for (const action of [this.legs.get(name), this.chest.get(name)]) {
        if (!action) continue;
        action.setEffectiveTimeScale(0);
        action.time = ((this.phase + RUN_STEP[name]!) % 1) * action.getClip().duration;
      }
    }
    if (base.kind === 'one' && base.name && !(RUNS as readonly string[]).includes(base.name)) {
      const pace = base.speed * (base.name === 'idle' ? this.idlePace : 1);
      this.legs.get(base.name)?.setEffectiveTimeScale(pace);
      this.chest.get(base.name)?.setEffectiveTimeScale(pace);
    }

    // What lies over the loops: the overlays' own envelopes, and the casts' and the fall's fades.
    let legOver = 0, chestOver = 0;
    for (const action of this.legShots) {
      if (!action.enabled) this.legShots.delete(action);
      else legOver += action.getEffectiveWeight();
    }
    for (const action of this.chestShots) {
      if (!action.enabled && action !== this.shotNow) this.chestShots.delete(action);
      else chestOver += action.getEffectiveWeight();
    }
    legOver = Math.min(1, legOver);
    chestOver = Math.min(1, chestOver);
    let overlay = 0;
    for (let i = this.overlays.length - 1; i >= 0; i--) {
      const o = this.overlays[i]!;
      o.t += dt;
      const { t, rise, hold, fade, peak } = o;
      const env = t < rise ? t / rise : t < rise + hold ? 1 : t < rise + hold + fade ? 1 - (t - rise - hold) / fade : 0;
      if (env <= 0 && t > rise) {
        o.legs.stop();
        o.chest.stop();
        this.overlays.splice(i, 1);
        continue;
      }
      // Eased in and out, so the knees do not snap.
      const w = peak * env * env * (3 - 2 * env);
      o.legs.setEffectiveWeight(w * (1 - legOver));
      o.chest.setEffectiveWeight(w * (1 - chestOver));
      overlay = Math.max(overlay, w);
    }
    for (const [name, w] of this.weights) {
      this.legs.get(name)?.setEffectiveWeight(w * (1 - legOver) * (1 - overlay));
      this.chest.get(name)?.setEffectiveWeight(w * (1 - chestOver) * (1 - overlay));
    }
  }

  /**
   * `pitch` leans the chest back or forward to look up or down, in radians. `twist` turns the upper body to the
   * left (positive) of where the hips face, for a body whose feet have not yet turned to where it looks.
   */
  update(dt: number, pitch = 0, twist = 0): void {
    if (this.emoteNow) {
      this.emoteNow.left -= dt;
      if (this.emoteNow.left <= 0) this.endEmote(0.3);
    }
    if (this.shotNow) {
      this.shotLeft -= dt;
      if (this.shotLeft <= 0) this.endShot(this.shotFade);
    }
    if (this.rightShotLeft > 0) {
      this.rightShotLeft -= dt;
      if (this.rightShotLeft <= 0) {
        const hold = this.arm.get('hold_staff');
        if (this.rightNow) this.fadeTo(this.rightNow, 0, 0.1, false);
        this.rightNow = this.begin(hold, 0.1);
        if ((this.shotTookArms || this.down) && hold) this.fadeTo(hold, 0, 0, false);
      }
    }
    for (const bone of this.livedNow) bone.quaternion.copy(this.lived.get(bone)!);
    this.livedNow.clear();
    this.mix(dt);
    this.mixer.update(dt);
    if (this.hands) {
      this.handOpen = Math.max(0, this.handOpen - dt);
      this.hands.cast('l', this.handOpen > 0 && !this.down ? 1 : 0);
      this.hands.update(dt);
    }

    // The whole body leans from the feet: into a turn, forward as it sets off, back as it stops; and sways, dazed.
    // Thrown by a blow, it tips the way it flies.
    const reel = this.down ? null : this.reeling, fly = this.down ? null : this.flying;
    const leanAhead = this.down ? 0 : this.leanAhead + (reel?.bodyAhead ?? 0) + (fly?.bodyAhead ?? 0);
    const leanSide = this.down ? 0 : this.leanSide + (reel?.bodySide ?? 0) + (fly?.bodySide ?? 0);
    this.root.quaternion.copy(this.baseTurn);
    if (leanAhead !== 0 || leanSide !== 0) this.root.quaternion.multiply(this.q.setFromEuler(this.leanAngles.set(leanAhead, 0, leanSide)));
    this.twistNow = twist;
    if (!this.down) this.carry();
    if (!this.down) this.turnUpper(pitch, twist, dt);
    this.liveIdle(dt);
    if (reel && reel.amount > 0) this.reel(reel);
    if (fly && fly.amount > 0) this.fling(fly);
    const climb = this.down ? null : this.climbing;
    if (climb && climb.amount > 0) this.climbPose(climb);
    const drop = this.down ? null : this.dropping;
    if (drop && drop.amount > 0) this.dropPose(drop);
    this.feet?.reachDown(drop?.reach ?? 0);
    // A swing or a throw from the ground up: given up once the body is down, thrown, climbing or in an emote.
    if (this.down || this.emoteNow || (fly && fly.amount > 0) || (climb && climb.amount > 0)) this.blowing.stop();
    const blow = this.blowing.step(dt);
    if (this.blowing.active) this.blowPose(blow.chest);
    this.feet?.lunge(blow.down, blow.ahead, blow.hips);
    if (this.down || (fly && fly.amount > 0) || (climb && climb.amount > 0)) this.staggering.stop();
    const rock = this.staggering.step(dt);
    this.feet?.rock(rock.x, rock.z, rock.down);
    // The feet onto the ground under them, once the clips and the lean have put them where they would be.
    this.feet?.update(dt, (bone, turn) => this.live(bone, turn), this.life.turns.hip);
    // Last, once every bone is where it will be drawn.
    this.cloth?.update(dt);
  }

  /**
   * Turning on the spot (`turning`, to its own left if `left`): the feet step round instead of sliding round with the
   * body (footIk.ts `TurnSteps`). Any turn under way is given up once it is no longer `standing` where it is.
   */
  turnOnSpot(turning: boolean, left: boolean, standing: boolean): void {
    this.feet?.turning(turning, left, standing && !this.down);
  }

  /** Coming to a stop out of a run: the feet plant where they are and step into the stance (footIk.ts `Feet.settle`). */
  settleFeet(): void {
    if (!this.down) this.feet?.settle();
  }

  /** How badly hurt the hero is, 0 to 1: badly hurt, it stands bowed and breathes hard (idleLife.ts `HURT`). */
  wounded(share: number): void {
    this.life.wounded(share);
  }

  /** Sets the feet on `ground` while `on` (standing or walking on it), and lifts them off it otherwise. */
  standOn(ground: Ground | null, on: boolean): void {
    this.feet?.standOn(ground, on && !this.down);
  }

  /**
   * Carries what the hands hold (carry.ts): each held arm hangs from its shoulder whatever the chest leans, points
   * the way the body goes while the shoulders swing, and keeps a share of the swing the clips give a free arm. By how much the holding pose shows: not at all
   * while a swing or a throw has the arm.
   */
  private carry(): void {
    const chest = this.upper;
    if (!chest || !this.held.length) return;
    this.root.getWorldQuaternion(this.turn);
    chest.getWorldQuaternion(this.chestQ);
    const back = this.by.copy(this.turn).invert();
    const upright = uprightTurn(leanOf(this.away.copy(this.chestUp).applyQuaternion(this.chestQ).applyQuaternion(back)));
    const square = aheadTurn(sideOf(this.away.copy(this.chestAhead).applyQuaternion(this.chestQ).applyQuaternion(back)));
    const side = this.side.set(1, 0, 0).applyQuaternion(this.turn);
    const upward = this.axis.set(0, 1, 0).applyQuaternion(this.turn);
    for (const held of this.held) {
      let shown = 0;
      for (const pose of held.poses) shown += pose.getEffectiveWeight();
      shown = Math.min(1, shown);
      if (shown < 0.001) continue;
      const swing = this.swingBy.set(0, 0, 0), elbow = this.elbowBy.set(0, 0, 0);
      // Only the resting hold swings: a thrust goes where it is sent.
      const resting = Math.min(1, held.poses[0]!.getEffectiveWeight());
      for (const [name, share] of this.weights) {
        const clip = this.sources.get(name), action = this.chest.get(name);
        if (!clip || !action || resting < 0.001) continue;
        const atShoulder = armSwing(clip, `upperarm_${held.side}`), atElbow = armSwing(clip, `lowerarm_${held.side}`);
        if (atShoulder) addSwing(atShoulder, action.time, share * held.swing * resting, swing);
        if (atElbow) addSwing(atElbow, action.time, share * held.swing * (CARRY_ARM.elbow / CARRY_ARM.swing) * resting, elbow);
      }
      this.live(held.upper, this.by.setFromAxisAngle(side, upright * shown));
      this.live(held.upper, this.by.setFromAxisAngle(upward, square * shown));
      this.liveOwn(held.upper, turnOf(swing, this.by));
      if (held.fore) this.liveOwn(held.fore, turnOf(elbow, this.by));
    }
  }

  /** Turns the upper body to where the eyes look, and knocks it back from a blow. */
  private turnUpper(pitch: number, twist: number, dt: number): void {
    this.root.getWorldQuaternion(this.turn);
    const up = this.axis.set(0, 1, 0);

    // The upper body turns to where the eyes look, from the hips up, while the feet stay where they are.
    if (Math.abs(twist) > 0.001) {
      for (const [bone, part] of this.twisters) this.live(bone, this.by.setFromAxisAngle(up, twist * part));
    }
    // Then leans back or forward to look up or down, about the side-to-side line of where it now faces, and the neck
    // and head take the rest of the look, so the face is turned to where it aims (headAim.ts).
    if (this.spine && Math.abs(pitch) > 0.01) {
      const side = this.side.set(1, 0, 0).applyQuaternion(this.turn).applyAxisAngle(up, twist);
      this.live(this.spine, this.by.setFromAxisAngle(side, -pitch * HEAD_AIM.chest));
      const look = headAim(pitch);
      if (this.neck) this.live(this.neck, this.by.setFromAxisAngle(side, -look.neck));
      if (this.head) this.live(this.head, this.by.setFromAxisAngle(side, -look.head));
    }
    // A blow knocks the chest away from it, and the head a little more.
    this.sway.step(dt);
    const sx = this.sway.x, sz = this.sway.z;
    const amount = Math.hypot(sx, sz);
    if (amount > 0.002 && this.upper) {
      // Turning about (up x away) tips the top of the body toward `away`.
      const away = this.away.set(sx / amount, 0, sz / amount);
      const tilt = this.tilt.crossVectors(up, away).normalize();
      this.live(this.upper, this.by.setFromAxisAngle(tilt, amount * 0.7));
      if (this.spine) this.live(this.spine, this.by.setFromAxisAngle(tilt, amount * 0.3));
      if (this.neck) this.live(this.neck, this.by.setFromAxisAngle(tilt, amount * 0.35));
    }
  }

  /**
   * Lets a body on show (a menu, a line-up) look about now and then, and at times at `onlooker`, a point in the
   * world. A body in a match keeps its head where it aims.
   */
  onShow(on: boolean, onlooker: THREE.Vector3 | null = null): void {
    this.life.show(on, onlooker);
  }

  /** Turns a bone about the world's axes over the clips, keeping how it stood before the first such turn this frame. */
  private live(bone: THREE.Object3D, turn: THREE.Quaternion): void {
    if (!this.livedNow.has(bone)) {
      let was = this.lived.get(bone);
      if (!was) this.lived.set(bone, (was = new THREE.Quaternion()));
      was.copy(bone.quaternion);
      this.livedNow.add(bone);
    }
    bone.parent!.getWorldQuaternion(this.parentQ);
    bone.quaternion.premultiply(this.q.copy(this.parentQ).invert().multiply(turn).multiply(this.parentQ));
  }

  /** The same for a turn about the axes of the bone's parent. */
  private liveOwn(bone: THREE.Object3D, turn: THREE.Quaternion): void {
    if (!this.livedNow.has(bone)) {
      let was = this.lived.get(bone);
      if (!was) this.lived.set(bone, (was = new THREE.Quaternion()));
      was.copy(bone.quaternion);
      this.livedNow.add(bone);
    }
    bone.quaternion.premultiply(turn);
  }

  /** Breath, bearing and glances, over whatever the clips did: weakest while it runs or casts, none while it is down. */
  private liveIdle(dt: number): void {
    const base = this.base;
    const speed = this.down ? 0 : base.kind === 'run' ? base.speed : 0;
    const standing = this.down || this.emoteNow || this.shotNow ? 0 : base.kind === 'one' && base.name === 'idle' ? 1 : 0;
    const t = this.life.step(dt, speed, standing, (at) => this.toward(at));
    if (this.down) return;
    this.root.getWorldQuaternion(this.turn);
    const up = this.axis.set(0, 1, 0);
    const side = this.side.set(1, 0, 0).applyQuaternion(this.turn);
    const ahead = this.away.set(0, 0, 1).applyQuaternion(this.turn);
    // The chest: shared by the two upper spine bones.
    if (Math.abs(t.chest) > 1e-5) {
      if (this.spine) this.live(this.spine, this.by.setFromAxisAngle(side, t.chest * 0.45));
      if (this.upper) this.live(this.upper, this.by.setFromAxisAngle(side, t.chest * 0.55));
    }
    // Shoulders: the left one up about the way the body faces, the right one the other way.
    if (Math.abs(t.shrug) > 1e-5) {
      for (const bone of this.clavicles) this.live(bone, this.by.setFromAxisAngle(ahead, bone.name.endsWith('_l') ? t.shrug : -t.shrug));
    }
    // The head: turned, bowed and tilted, a third of it at the neck.
    if (this.head && (Math.abs(t.headYaw) + Math.abs(t.headPitch) + Math.abs(t.headTilt) > 1e-5)) {
      for (const [bone, share] of [[this.neck, 0.35], [this.head, 0.65]] as const) {
        if (!bone) continue;
        this.live(bone, this.by.setFromAxisAngle(up, t.headYaw * share));
        this.live(bone, this.by.setFromAxisAngle(side, t.headPitch * share));
        this.live(bone, this.by.setFromAxisAngle(ahead, t.headTilt * share));
      }
    }
  }

  /**
   * Reels while stunned: `turns` (daze.ts) for each frame until it is null again. A body that is down does not reel.
   */
  daze(turns: DazeTurns | null): void {
    this.reeling = turns;
  }

  /** The head hung and lolling, the chest slumped, the shoulders dropped and the weapon sagging, over the clips. */
  private reel(t: DazeTurns): void {
    this.root.getWorldQuaternion(this.turn);
    const up = this.axis.set(0, 1, 0);
    const side = this.side.set(1, 0, 0).applyQuaternion(this.turn);
    const ahead = this.away.set(0, 0, 1).applyQuaternion(this.turn);
    if (this.spine) this.live(this.spine, this.by.setFromAxisAngle(side, t.chest * 0.5));
    if (this.upper) this.live(this.upper, this.by.setFromAxisAngle(side, t.chest * 0.5));
    for (const bone of this.clavicles) this.live(bone, this.by.setFromAxisAngle(ahead, bone.name.endsWith('_l') ? t.shrug : -t.shrug));
    for (const [bone, share] of [[this.neck, 0.4], [this.head, 0.6]] as const) {
      if (!bone) continue;
      this.live(bone, this.by.setFromAxisAngle(up, t.headYaw * share));
      this.live(bone, this.by.setFromAxisAngle(side, t.headPitch * share));
      this.live(bone, this.by.setFromAxisAngle(ahead, t.headTilt * share));
    }
    if (this.foreR) this.live(this.foreR, this.by.setFromAxisAngle(side, t.sag));
  }

  /** Thrown about by a blow: `turns` (thrown.ts) for each frame until it is null again. */
  thrown(turns: ThrownTurns | null): void {
    this.flying = turns;
  }

  /** The chest arched and the head snapped the way the body flies, and the arms flung out wide and trailing. */
  private fling(t: ThrownTurns): void {
    this.root.getWorldQuaternion(this.turn);
    const side = this.side.set(1, 0, 0).applyQuaternion(this.turn);
    const ahead = this.away.set(0, 0, 1).applyQuaternion(this.turn);
    if (this.spine) this.live(this.spine, this.by.setFromAxisAngle(side, t.chest * 0.5));
    if (this.upper) this.live(this.upper, this.by.setFromAxisAngle(side, t.chest * 0.5));
    if (this.neck) this.live(this.neck, this.by.setFromAxisAngle(side, t.headPitch * 0.4));
    if (this.head) this.live(this.head, this.by.setFromAxisAngle(side, t.headPitch * 0.6));
    // Out from the side about the way the body faces (the left arm one way, the right the other), then back or forward.
    const [left, right] = this.upperArms;
    if (left) {
      this.live(left, this.by.setFromAxisAngle(ahead, t.outLeft));
      this.live(left, this.by.setFromAxisAngle(side, t.armsBack));
    }
    if (right) {
      this.live(right, this.by.setFromAxisAngle(ahead, -t.outRight));
      this.live(right, this.by.setFromAxisAngle(side, t.armsBack));
    }
  }

  /** Climbs onto a ledge: `turns` (pullUp.ts) for each frame until it is null again. */
  pullUp(turns: PullUpTurns | null): void {
    this.climbing = turns;
  }

  /** The arms up over the head and pressing down, the chest in over the top, a knee and then the other brought up. */
  private climbPose(t: PullUpTurns): void {
    this.root.getWorldQuaternion(this.turn);
    const side = this.side.set(1, 0, 0).applyQuaternion(this.turn);
    const ahead = this.away.set(0, 0, 1).applyQuaternion(this.turn);
    if (this.spine) this.live(this.spine, this.by.setFromAxisAngle(side, t.chest * 0.5));
    if (this.upper) this.live(this.upper, this.by.setFromAxisAngle(side, t.chest * 0.5));
    // Turning about the side line by a negative angle swings what hangs forward and up.
    const [left, right] = this.upperArms;
    if (left) {
      this.live(left, this.by.setFromAxisAngle(side, -t.armsUp));
      this.live(left, this.by.setFromAxisAngle(ahead, t.armsOut));
    }
    if (right) {
      this.live(right, this.by.setFromAxisAngle(side, -t.armsUp));
      this.live(right, this.by.setFromAxisAngle(ahead, -t.armsOut));
    }
    // A knee up: the thigh swung forward and the shin folded back under it.
    for (const [i, [thigh, calf]] of this.legBones.entries()) {
      const knee = i === 0 ? t.kneeLeft : t.kneeRight;
      if (knee < 1e-4) continue;
      this.live(thigh, this.by.setFromAxisAngle(side, -knee));
      this.live(calf, this.by.setFromAxisAngle(side, knee * 1.4));
    }
  }

  /**
   * Puts the whole body into the swing or throw just begun with `shot` (blow.ts): struck across to the left (`side`
   * 1) or the right (-1), with `strength` of the body in it (`blowStrength`).
   */
  blow(side: 1 | -1, strength: number): void {
    // A blow too quick to throw the body into is thrown from the arm alone (`blowPace`).
    const share = strength * blowPace(this.shotLength);
    if (this.down || !this.shotNow || share <= 0) return;
    this.blowing.start(this.shotLength, side, share);
  }

  /**
   * Has the hips and legs go with the ability's move `move` just begun with `shot` (castLegs.ts), with `strength`
   * of it (`blowStrength`).
   */
  castLegs(move: string, strength: number): void {
    if (this.down || !this.shotNow || strength <= 0) return;
    const keys = castLegs(move);
    if (keys) this.blowing.play(this.shotLength, keys, strength);
  }

  /** The chest bent over a blow as it lands; the hips and legs go in footIk.ts. */
  private blowPose(chest: number): void {
    if (Math.abs(chest) < 1e-4) return;
    this.root.getWorldQuaternion(this.turn);
    const side = this.side.set(1, 0, 0).applyQuaternion(this.turn);
    if (this.spine) this.live(this.spine, this.by.setFromAxisAngle(side, chest * 0.5));
    if (this.upper) this.live(this.upper, this.by.setFromAxisAngle(side, chest * 0.5));
  }

  /** Drops from a height: `turns` (drop.ts) for each frame until it is null again. */
  drop(turns: DropTurns | null): void {
    this.dropping = turns;
  }

  /** The arms up and out to balance and the chest back; the legs reach down in footIk.ts. */
  private dropPose(t: DropTurns): void {
    this.root.getWorldQuaternion(this.turn);
    const side = this.side.set(1, 0, 0).applyQuaternion(this.turn);
    const ahead = this.away.set(0, 0, 1).applyQuaternion(this.turn);
    if (this.spine) this.live(this.spine, this.by.setFromAxisAngle(side, t.chest * 0.5));
    if (this.upper) this.live(this.upper, this.by.setFromAxisAngle(side, t.chest * 0.5));
    // Turning about the side line by a negative angle swings what hangs forward and up.
    const [left, right] = this.upperArms;
    if (left) {
      this.live(left, this.by.setFromAxisAngle(side, -t.armsUp));
      this.live(left, this.by.setFromAxisAngle(ahead, t.outLeft));
    }
    if (right) {
      this.live(right, this.by.setFromAxisAngle(side, -t.armsUp));
      this.live(right, this.by.setFromAxisAngle(ahead, -t.outRight));
    }
  }

  /** Where a point is from the head, as a turn to the body's left and a bow down, in radians. */
  private toward(at: THREE.Vector3): { yaw: number; pitch: number } {
    const head = this.head ?? this.root;
    const from = head.getWorldPosition(this.tilt);
    this.root.getWorldQuaternion(this.turn);
    const ahead = this.away.set(0, 0, 1).applyQuaternion(this.turn);
    const dx = at.x - from.x, dy = at.y - from.y, dz = at.z - from.z;
    const yaw = Math.atan2(dx, dz) - Math.atan2(ahead.x, ahead.z);
    return { yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)), pitch: -Math.atan2(dy, Math.hypot(dx, dz)) };
  }

  /** Opens the hand on `side` while what it holds is out of it (a thrown axe), and closes it again. */
  emptyHand(side: Side, empty: boolean): void {
    this.hands?.empty(side, empty);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    this.skin.dispose();
    this.cloth?.dispose();
    disposeSkeletons(this.root);
  }
}

/** Lets go of the pictures each skinned body keeps of its bones on the graphics card. */
const disposeSkeletons = (root: THREE.Object3D): void => {
  root.traverse((node) => (node as THREE.SkinnedMesh).skeleton?.dispose());
};

/** One of the druid's beasts: its own skeleton, its own clips, played whole. */
export class Beast {
  readonly root: THREE.Group;
  readonly skin = new Skin();
  /** Metres a second the run clip was made for. */
  readonly runSpeed: number;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private loop = '';
  private now: THREE.AnimationAction | null = null;
  private shotNow: THREE.AnimationAction | null = null;
  private shotLeft = 0;
  private airborne = false;
  /** The head that looks, the bank into turns, the tail and the paws (beastLife.ts). */
  readonly life: BeastLife | null;
  /** Bones turned over the clips, each as it stood before the first such turn this frame. */
  private readonly lived = new Map<THREE.Object3D, THREE.Quaternion>();
  private readonly livedNow = new Set<THREE.Object3D>();
  private readonly parentQ = new THREE.Quaternion();
  private readonly q = new THREE.Quaternion();

  constructor(body: GLTF, light: boolean) {
    this.root = stand(body, light, this.skin);
    wearHollows(this.root);
    this.runSpeed = findExtra(body, 'run_speed') ?? 6;
    this.mixer = new THREE.AnimationMixer(this.root);
    for (const clip of body.animations) this.actions.set(clip.name, this.mixer.clipAction(clip));
    this.setLoop('idle');
    this.life = BeastLife.on(this.root);
  }

  /** Whether the beast is currently holding a mid-air pose instead of ground locomotion. */
  get isAirborne(): boolean {
    return this.airborne;
  }

  /** Triggered on jump take-off: immediately switches out of running into a still mid-air leap pose. */
  jump(): void {
    this.setAirborne(true, 0.08);
  }

  /**
   * Stops the legs from cycling a ground run while airborne. Beasts with a `jump` clip (Cat) play into and
   * clamp its tucked leap pose; beasts without one (Bear) hold a still neutral stance (`idle` paused at 0x)
   * until landing, then resume normal ground locomotion.
   */
  setAirborne(inAir: boolean, fade = 0.1): void {
    if (inAir === this.airborne) return;
    this.airborne = inAir;
    if (inAir) {
      const leap = this.actions.get('jump');
      if (leap) {
        this.loop = 'jump';
        leap.reset().setLoop(THREE.LoopOnce, 1);
        leap.clampWhenFinished = true;
        leap.time = Math.min(0.14, leap.getClip().duration * 0.35);
        leap.setEffectiveTimeScale(1.3).setEffectiveWeight(1).fadeIn(fade).play();
        if (this.shotNow) leap.setEffectiveWeight(0);
        if (this.now && this.now !== leap) this.now.fadeOut(fade);
        this.now = leap;
      } else {
        const still = this.actions.get('idle');
        if (still) {
          this.loop = 'air_still';
          if (this.now !== still) {
            still.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1).fadeIn(fade).play();
            this.now?.fadeOut(fade);
            this.now = still;
          }
          still.setEffectiveTimeScale(0);
          if (this.shotNow) still.setEffectiveWeight(0);
        }
      }
      return;
    }
    // Landed: allow the immediately following setLoop('run' | 'idle') to resume ground locomotion cleanly.
    this.loop = '';
  }

  setLoop(name: string, speed = 1, fade = 0.15): void {
    if (this.airborne) return;
    if (name === this.loop) {
      this.now?.setEffectiveTimeScale(speed);
      return;
    }
    const next = this.actions.get(name);
    if (!next) return;
    this.loop = name;
    next.setLoop(THREE.LoopRepeat, Infinity);
    next.clampWhenFinished = false;
    if (this.now === next) {
      next.enabled = true;
      next.setEffectiveTimeScale(speed).setEffectiveWeight(this.shotNow ? 0 : 1).play();
      return;
    }
    next.reset().setEffectiveTimeScale(speed).setEffectiveWeight(1).fadeIn(fade).play();
    if (this.shotNow) next.setEffectiveWeight(0);
    this.now?.fadeOut(fade);
    this.now = next;
  }

  shot(name: string, fade = 0.06): void {
    const action = this.actions.get(name);
    if (!action) return;
    if (this.shotNow && this.shotNow !== action) this.shotNow.fadeOut(fade);
    else if (!this.shotNow) this.now?.fadeOut(fade);
    action.reset().setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.setEffectiveWeight(1).fadeIn(fade).play();
    this.shotNow = action;
    this.shotLeft = action.getClip().duration - 0.12;
  }

  /** `move` says how it moves, for what is laid over the clips; without it (down, say) the clips alone pose it. */
  update(dt: number, move?: BeastMove): void {
    if (this.shotNow) {
      this.shotLeft -= dt;
      if (this.shotLeft <= 0) {
        this.shotNow.fadeOut(0.12);
        this.shotNow = null;
        if (this.now) {
          if (this.airborne) {
            this.now.enabled = true;
            this.now.setEffectiveWeight(1).fadeIn(0.12).play();
          } else {
            this.now.reset().setEffectiveWeight(1).fadeIn(0.12).play();
          }
        }
      }
    }
    for (const bone of this.livedNow) bone.quaternion.copy(this.lived.get(bone)!);
    this.livedNow.clear();
    this.mixer.update(dt);
    if (move) this.life?.update(dt, move, (bone, turn) => this.live(bone, turn));
    else this.life?.rest();
  }

  /** Turns a bone about the world's axes over the clips, keeping how it stood before the first such turn this frame. */
  private live(bone: THREE.Object3D, turn: THREE.Quaternion): void {
    if (!this.livedNow.has(bone)) {
      let was = this.lived.get(bone);
      if (!was) this.lived.set(bone, (was = new THREE.Quaternion()));
      was.copy(bone.quaternion);
      this.livedNow.add(bone);
    }
    bone.parent!.getWorldQuaternion(this.parentQ);
    bone.quaternion.premultiply(this.q.copy(this.parentQ).invert().multiply(turn).multiply(this.parentQ));
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    this.skin.dispose();
    disposeSkeletons(this.root);
  }
}
