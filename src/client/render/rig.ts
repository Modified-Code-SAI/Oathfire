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
import { heroSurface } from './heroSurface';

const LEGS = /^(root|pelvis|thigh_[lr]|calf_[lr]|foot_[lr]|ball_[lr])\./;
const ARM_R = /^(clavicle|upperarm|lowerarm|hand)_r\./;
const ARM_L = /^(clavicle|upperarm|lowerarm|hand)_l\./;
/** How far into the `victory` clip the right arm is fully up, in seconds. */
const RAISED_FROM = 0.5;
/** Clips made for one arm alone. */
const ARM_ONLY = new Set(['hold_staff', 'staff_fire', 'hold_shield', 'raise_shield', 'shield_up']);

const findExtra = (gltf: GLTF, key: string): number | undefined => {
  let found: number | undefined;
  gltf.scene.traverse((node) => {
    const value = (node.userData as Record<string, unknown>)[key];
    if (typeof value === 'number') found = value;
  });
  return found;
};

/** The light on a body's edge that tells friend from foe, and its see-through fade. Shared by a body's materials. */
export class Skin {
  readonly materials: THREE.MeshStandardMaterial[] = [];
  private readonly rimColor = { value: new THREE.Color(0xffffff) };
  private readonly rimStrength = { value: 0 };
  private readonly flash = { value: 0 };
  private opacity = 1;

  /** Makes a body's own copy of a material, so one hero can fade or flash without the others. */
  wear(source: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
    const mat = source.clone();
    // The texture carries the whole look. Plain, rough shading lets the world's light do the rest.
    mat.metalness = 0;
    mat.roughness = 0.82;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.rimColor = this.rimColor;
      shader.uniforms.rimStrength = this.rimStrength;
      shader.uniforms.hitFlash = this.flash;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 rimColor;\nuniform float rimStrength;\nuniform float hitFlash;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          float rimEdge = pow(1.0 - saturate(dot(normalize(normal), normalize(vViewPosition))), 2.6);
          totalEmissiveRadiance += rimColor * rimStrength * rimEdge + vec3(1.0, 0.92, 0.8) * hitFlash * (0.1 + 0.6 * rimEdge);`,
        );
    };
    mat.customProgramCacheKey = () => 'oathfire-skin';
    heroSurface(mat);
    this.materials.push(mat);
    return mat;
  }

  setRim(color: THREE.ColorRepresentation, strength: number): void {
    this.rimColor.value.set(color);
    this.rimStrength.value = strength;
  }

  setFlash(amount: number): void {
    this.flash.value = amount;
  }

  /** 1 is solid. Below that the body is drawn see-through. */
  setOpacity(opacity: number): void {
    if (opacity === this.opacity) return;
    const wasSolid = this.opacity >= 1, solid = opacity >= 1;
    this.opacity = opacity;
    for (const mat of this.materials) {
      mat.opacity = opacity;
      if (wasSolid !== solid) {
        mat.transparent = !solid;
        mat.depthWrite = solid;
        mat.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    for (const mat of this.materials) mat.dispose();
  }
}

/** Copies a model so it can stand in the world, shows its full or its lighter mesh, and gives it its own skin. */
const stand = (gltf: GLTF, light: boolean, skin: Skin): THREE.Group => {
  const root = cloneSkinned(gltf.scene) as THREE.Group;
  root.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    mesh.visible = mesh.name.endsWith('_lod1') === light;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // Bones move the mesh well outside its resting bounds, so never cull it by them.
    mesh.frustumCulled = false;
    mesh.material = skin.wear(mesh.material as THREE.MeshStandardMaterial);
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
}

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

  private loop = '';
  private legsNow: THREE.AnimationAction | null = null;
  private chestNow: THREE.AnimationAction | null = null;
  private shotNow: THREE.AnimationAction | null = null;
  private shotLeft = 0;
  private shotTookArms = false;
  private rightNow: THREE.AnimationAction | null = null;
  private rightShotLeft = 0;
  private leftNow: THREE.AnimationAction | null = null;
  private down = false;
  private up = false;

  private readonly q = new THREE.Quaternion();
  private readonly parentQ = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();

  constructor(body: GLTF, clips: GLTF, private readonly options: BipedOptions) {
    this.root = stand(body, options.light, this.skin);
    this.spine = this.root.getObjectByName('spine_02');
    this.mixer = new THREE.AnimationMixer(this.root);

    // Hip travel in the clips is for the reference body; rescale it for this one.
    const hip = findExtra(body, 'hip_height'), refHip = findExtra(clips, 'ref_hip_height');
    const stride = hip && refHip ? hip / refHip : 1;
    const part = (source: THREE.AnimationClip, keep: (track: string) => boolean, tag: string): THREE.AnimationAction => {
      const clip = source.clone();
      clip.name = `${source.name}:${tag}`;
      clip.tracks = clip.tracks.filter((track) => keep(track.name));
      for (const track of clip.tracks) {
        if (stride !== 1 && /^(pelvis|root)\.position$/.test(track.name)) {
          for (let i = 0; i < track.values.length; i++) track.values[i]! *= stride;
        }
      }
      return this.mixer.clipAction(clip);
    };
    const held = (track: string): boolean => (options.holdRight && ARM_R.test(track)) || (options.holdLeft && ARM_L.test(track));
    for (const source of clips.animations) {
      if (ARM_ONLY.has(source.name)) {
        this.arm.set(source.name, part(source, () => true, 'arm'));
        continue;
      }
      this.legs.set(source.name, part(source, (t) => LEGS.test(t), 'legs'));
      this.chest.set(source.name, part(source, (t) => !LEGS.test(t) && !held(t), 'chest'));
      this.chestAll.set(source.name, part(source, (t) => !LEGS.test(t), 'all'));
    }
    if (options.holdRight) this.rightNow = this.begin(this.arm.get('hold_staff'), 0);
    if (options.holdLeft) this.leftNow = this.begin(this.arm.get('hold_shield'), 0);
    this.setLoop('idle', 1, 0);
  }

  private begin(action: THREE.AnimationAction | undefined, fade: number, once = false, speed = 1): THREE.AnimationAction | null {
    if (!action) return null;
    action.reset();
    action.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    action.clampWhenFinished = once;
    action.setEffectiveTimeScale(speed);
    action.setEffectiveWeight(1);
    if (fade > 0) action.fadeIn(fade);
    return action.play();
  }

  /** The clip the body keeps returning to: standing, running one way or another, falling. */
  setLoop(name: string, speed = 1, fade = 0.18): void {
    if (this.down) return;
    if (name === this.loop) {
      this.legsNow?.setEffectiveTimeScale(speed);
      if (!this.shotNow) this.chestNow?.setEffectiveTimeScale(speed);
      return;
    }
    const legs = this.legs.get(name), chest = this.chest.get(name);
    if (!legs || !chest) return;
    this.loop = name;
    this.legsNow?.fadeOut(fade);
    this.legsNow = this.begin(legs, fade, false, speed);
    if (this.shotNow) {
      // The chest is busy with a cast; the new loop's chest takes over when that ends.
      this.chestNow?.stop();
      this.chestNow = chest;
    } else {
      this.chestNow?.fadeOut(fade);
      this.chestNow = this.begin(chest, fade, false, speed);
    }
  }

  /**
   * Plays a clip once on the chest and arms while the legs carry on. With `arms`, the weapon arm
   * joins in (a swing or a throw) and takes up its hold again afterwards.
   */
  shot(name: string, arms = false, speed = 1, fade = 0.08): void {
    if (this.down) return;
    const action = (arms ? this.chestAll : this.chest).get(name);
    if (!action) return;
    if (this.shotNow && this.shotNow !== action) this.shotNow.fadeOut(fade);
    else if (!this.shotNow) this.chestNow?.fadeOut(fade);
    if (this.shotTookArms && !arms) this.holds(true, fade);
    this.up = false;
    this.shotNow = this.begin(action, fade, true, speed);
    this.shotLeft = action.getClip().duration / speed - 0.16;
    this.shotTookArms = arms;
    if (arms) this.holds(false, fade);
  }

  private holds(on: boolean, fade: number): void {
    for (const action of [this.rightNow, this.leftNow]) {
      if (!action) continue;
      if (on) action.reset().setEffectiveWeight(1).fadeIn(fade).play();
      else action.fadeOut(fade);
    }
  }

  private endShot(fade: number): void {
    if (!this.shotNow) return;
    this.up = false;
    this.shotNow.fadeOut(fade);
    this.shotNow = null;
    if (this.chestNow && this.legsNow) {
      this.begin(this.chestNow, fade, false, this.legsNow.getEffectiveTimeScale());
      this.chestNow.time = this.legsNow.time;
    }
    if (this.shotTookArms) this.holds(true, fade);
    this.shotTookArms = false;
  }

  /**
   * Throws the weapon arm up to the sky and holds it there for `hold` seconds: a call to something overhead.
   * It is the arm of the `victory` clip, taken from the moment it is up, over whatever the rest of the body does.
   */
  raise(hold: number): void {
    const up = this.chestAll.get('victory');
    if (this.down || !up) return;
    const again = this.shotNow === up;
    if (this.shotNow && !again) this.shotNow.fadeOut(0.1);
    else if (!this.shotNow) this.chestNow?.fadeOut(0.1);
    if (!again) {
      this.shotNow = this.begin(up, 0.1, true, 0.6);
      up.time = RAISED_FROM;
    }
    // Called again while it is still up, the arm stays where it is, and stays longer.
    this.shotLeft = hold;
    this.shotTookArms = true;
    this.up = true;
    this.holds(false, 0.1);
  }

  /** True while the weapon arm is held up to the sky. The clip raises the arm; whoever hung a weapon in the hand turns it to point up. */
  get raised(): boolean {
    return this.up && !this.down;
  }

  /** A quick thrust of the held weapon, as a bolt leaves it. */
  thrust(): void {
    const fire = this.arm.get('staff_fire'), hold = this.arm.get('hold_staff');
    if (this.down || !this.options.holdRight || !fire || !hold || this.shotTookArms) return;
    if (this.rightNow && this.rightNow !== fire) this.rightNow.fadeOut(0.04);
    this.rightNow = this.begin(fire, 0.04, true);
    this.rightShotLeft = fire.getClip().duration;
  }

  /** Raises or lowers the shield on the left arm. */
  shield(up: boolean): void {
    if (!this.options.holdLeft) return;
    const next = this.arm.get(up ? 'shield_up' : 'hold_shield');
    if (!next || next === this.leftNow) return;
    this.leftNow?.fadeOut(0.2);
    this.leftNow = this.begin(next, 0.2);
    if (this.shotTookArms || this.down) next.setEffectiveWeight(0);
  }

  /** Falls and stays down until `rise`. */
  fall(): void {
    if (this.down) return;
    this.endShot(0.1);
    this.down = true;
    this.loop = '';
    this.legsNow?.fadeOut(0.12);
    this.chestNow?.fadeOut(0.12);
    this.holds(false, 0.12);
    this.legsNow = this.begin(this.legs.get('death'), 0.12, true);
    this.chestNow = this.begin(this.chestAll.get('death'), 0.12, true);
  }

  rise(): void {
    if (!this.down) return;
    this.down = false;
    this.legsNow?.stop();
    this.chestNow?.stop();
    this.legsNow = this.chestNow = null;
    this.holds(true, 0);
    this.setLoop('idle', 1, 0);
  }

  node(name: string): THREE.Object3D | undefined {
    return this.root.getObjectByName(name);
  }

  /** `pitch` leans the chest back or forward to look up or down, in radians. */
  update(dt: number, pitch = 0): void {
    if (this.shotNow) {
      this.shotLeft -= dt;
      if (this.shotLeft <= 0) this.endShot(0.16);
    }
    if (this.rightShotLeft > 0) {
      this.rightShotLeft -= dt;
      if (this.rightShotLeft <= 0) {
        const hold = this.arm.get('hold_staff');
        this.rightNow?.fadeOut(0.1);
        this.rightNow = this.begin(hold, 0.1);
        if (this.shotTookArms || this.down) hold?.setEffectiveWeight(0);
      }
    }
    this.mixer.update(dt);
    if (this.spine && !this.down && Math.abs(pitch) > 0.01) {
      // Turn the chest about the body's own side-to-side line, whatever pose the clip left it in.
      this.root.getWorldQuaternion(this.q);
      this.axis.set(1, 0, 0).applyQuaternion(this.q);
      this.spine.parent!.getWorldQuaternion(this.parentQ);
      this.q.setFromAxisAngle(this.axis, -pitch * 0.55);
      this.spine.quaternion.premultiply(this.parentQ.clone().invert().multiply(this.q).multiply(this.parentQ));
    }
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    this.skin.dispose();
  }
}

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

  constructor(body: GLTF, light: boolean) {
    this.root = stand(body, light, this.skin);
    this.runSpeed = findExtra(body, 'run_speed') ?? 6;
    this.mixer = new THREE.AnimationMixer(this.root);
    for (const clip of body.animations) this.actions.set(clip.name, this.mixer.clipAction(clip));
    this.setLoop('idle');
  }

  setLoop(name: string, speed = 1, fade = 0.15): void {
    if (name === this.loop) {
      this.now?.setEffectiveTimeScale(speed);
      return;
    }
    const next = this.actions.get(name);
    if (!next) return;
    this.loop = name;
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

  update(dt: number): void {
    if (this.shotNow) {
      this.shotLeft -= dt;
      if (this.shotLeft <= 0) {
        this.shotNow.fadeOut(0.12);
        this.shotNow = null;
        this.now?.reset().setEffectiveWeight(1).fadeIn(0.12).play();
      }
    }
    this.mixer.update(dt);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    this.skin.dispose();
  }
}
