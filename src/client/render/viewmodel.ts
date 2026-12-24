// What you see of your own hero: their two arms and what they hold.
//
// The arms, their weapons and every motion come with the hero art (see heldArms.ts). They live in their own
// scene with their own lens, so they never clip into a wall. The clips are made by hand; over them the whole
// pair of arms rides a few springs (a lag behind the mouse, a trail behind a sideways run, a dip on landing, a kick
// with each shot), weighted by what the hero holds (feel/heft.ts), so the view still answers the mouse and the keys
// at once.

import * as THREE from 'three';
import { ABILITY_SLOTS, type AbilitySlot, type Build, type HeroId, STANDARD_BUILD, formOf } from '../../sim/data';
import type { SimEvent } from '../../sim/types';
import { Heft, chase, heftOf } from '../feel/heft';
import { BeastHead, type Form } from './beastHead';
import { FpArms } from './heldArms';
import { FROST } from './fx';
import { warmShaders } from './keepShaders';
import { BY_ABILITY } from './kit/palettes';
import { type Body, weaponScale } from './heroModel';
import type { Mood } from './mood';

/** A value that chases a target with a damped spring. */
class Spring {
  x = 0;
  v = 0;
  constructor(
    private readonly stiffness: number,
    private readonly damping: number,
  ) {}
  step(dt: number, target = 0): number {
    return chase(this, dt, target, this.stiffness, this.damping);
  }
}

let glowTexture: THREE.Texture | null = null;
/** A soft round glow used for the ember, muzzle flashes and spell lights. */
export const glowMap = (): THREE.Texture => {
  if (glowTexture) return glowTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  glowTexture = new THREE.CanvasTexture(c);
  return glowTexture;
};

export const glowSprite = (color: THREE.Color, size: number, depthTest = false): THREE.Sprite => {
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowMap(), color, blending: THREE.AdditiveBlending, depthWrite: false, depthTest, toneMapped: false, transparent: true }),
  );
  sprite.scale.setScalar(size);
  return sprite;
};

export interface ViewState {
  speed: number;
  /** How much quicker or slower the hero's stride is than an ordinary one, so the run keeps step with the eye. */
  pace?: number;
  /** Metres a second the hero is running to the right across the view (less than nought: to the left). */
  strafe?: number;
  grounded: boolean;
  velY: number;
  lookDx: number;
  lookDy: number;
  charging: boolean;
  charge: number;
  targeting: boolean;
  /** 0 to 1, how full the ultimate is. The ember burns brighter as it fills. */
  ult: number;
  /** True while something is held up in the left hand: the warrior's shield. */
  guard?: boolean;
  /** True while the hero is hidden from enemies. Their own hands and weapons fade, so that they can tell. */
  veiled?: boolean;
}

/** The light in an open palm as it casts, in each hero's own colour. */
const PALM_GLOW: Record<HeroId, [number, number, number]> = {
  warrior: [1.5, 0.8, 0.3],
  templar: [1.6, 1.2, 0.4],
  pyromancer: [0.3, 0.9, 1.6],
  necromancer: [0.4, 1.4, 0.5],
  rogue: [0.9, 0.4, 1.6],
  druid: [0.7, 1.4, 0.3],
  cleric: [0.5, 1.5, 1.3],
  shaman: [0.5, 0.8, 1.7],
};
/** The name the rogue's left-handed throw goes by: the right hand's `primary`, in a mirror. */
const LEFT_THROW = 'primary_l';
/**
 * The templar's call to the sky: the mace thrust straight up, as he calls a hammer of light down. It is the raise
 * of the mace from his `ult`, made quicker. Each pair is a moment of the call and the moment of `ult` shown then:
 * up in a tenth of a second, held there until after the hammer has landed, and lowered again.
 */
const SKY_CALL = 'sky_call';
const SKY_CALL_BEATS = [[0, 0], [0.1, 0.1], [0.4, 0.6], [0.7, 1]] as const;
/** While he goes on calling, the mace stays up and is pumped at each call: the call starts again from this far in. */
const SKY_CALL_AGAIN = 0.035;
/** How much of a hidden hero's hands still shows, and the dusk they take on. */
const VEIL_SHOWS = 0.3;
const VEIL_TINT = new THREE.Color(0.5, 0.36, 0.85);
const VEIL_GLOW = new THREE.Color(0.2, 0.08, 0.45);
/**
 * The warrior's tower shield, held up: the held pose keeps it low, all but its spikes out of sight. Raised, the
 * whole left arm lifts this far (in the eye's space, metres) so the rim and the top of its face stand up into the
 * bottom of the view, and the shield thins to this much so the fight behind it still shows.
 */
const SHIELD_UP = new THREE.Vector3(0.03, 0.14, 0);
const SHIELD_SHOWS = 0.8;
/** Seconds the shield takes to come up into view, and to go back down. */
const SHIELD_RISE = 0.12;
const SHIELD_FALL = 0.2;
/** A blow on the raised shield makes it solid for a moment and lights it warm, and how long that takes to die away, in seconds. */
const SHIELD_FLASH = new THREE.Color(0.22, 0.12, 0.05);
const SHIELD_FLASH_TIME = 0.22;
/** How long the light in a palm lasts after a cast, in seconds. */
const PALM_TIME = 0.42;
/** How long that light takes to swell to full, in seconds. */
const PALM_SWELL = 0.07;
/** How long the necromancer's claw stays out for a curse that is cast and done. */
const CLAW_TIME = 0.45;
/** A beast's head starts up into view this long before the hands have finished dropping away, in seconds. */
const BEAST_LEAD = 0.12;
/** How far below the very top of the pyromancer's staff its ember sits, in metres. */
const EMBER_DROP = 0.1 * weaponScale('heroes/pyromancer/staff.glb');
/** The least time between two flinches, in seconds, so a burning hero's arms do not shake without end. */
const FLINCH_GAP = 0.7;
/**
 * A clip that winds up before it lands (the warrior's leap) is held this long before its `fire` moment, and
 * let go when the blow lands. Every clip reaches its `fire` pose within this time.
 */
const WIND_UP = 0.08;

export class ViewModel {
  readonly root = new THREE.Group();
  private arms: FpArms | null = null;
  private heroId: HeroId = 'pyromancer';
  /** Which of the hero's five buttons each of their abilities sits on. */
  private slots = new Map<string, AbilitySlot>();
  /** Counts changes of hero, so arms that arrive late for an earlier choice are dropped. */
  private wearing = 0;
  private readonly emberGlow: THREE.Sprite;
  private readonly palmGlow: THREE.Sprite;
  private readonly sun = new THREE.DirectionalLight(0xffdfae, 3.2);
  private readonly hemi = new THREE.HemisphereLight(0x9fb8ff, 0xe7c79a, 2.3);
  private readonly relicRim = new THREE.DirectionalLight(0xffae44, 0);
  private relicRimBase = 0;
  private relicRimFourPiece = false;
  private relicPulse = 0;
  private styleTier: 0 | 1 | 2 | 3 = 0;

  private readonly kickBack = new Spring(260, 18);
  private readonly kickTilt = new Spring(230, 16);
  /** The weight of what the hero holds: how the arms lag a turn, trail a sideways run and take a landing. */
  private readonly heft = new Heft();
  private readonly landing = new Spring(170, 13);
  private moving = 0;
  private heat = 1;
  private time = 0;
  /** False while the hero is down. */
  private alive = true;
  /** True while the necromancer's grasp has hold of someone. */
  private gripping = false;
  /** The button whose move is held at the moment it lets fly, while a beam or leash pours from it. */
  private pouring: AbilitySlot | null = null;
  /** Seconds left of a pose taken for a moment: the necromancer's claw, for a curse that is cast and done. */
  private clawLeft = 0;
  /** The rogue cuts with each knife in turn. */
  private leftCut = false;
  /** The rogue throws with each hand in turn. True when the last knife left the left hand. */
  private leftThrow = true;
  /** How far the hands have faded for a hero in hiding, 0 to 1, and what their materials were before. */
  private veil = 0;
  private veiledMats: Array<{ mat: THREE.MeshStandardMaterial; color: THREE.Color; emissive: THREE.Color; glow: number }> = [];
  /** How far the warrior's shield is up in view, 0 to 1, how bright the last blow on it left it, and its materials as they were. */
  private guardUp = 0;
  private shieldFlash = 0;
  private shieldMats: Array<{ mat: THREE.MeshStandardMaterial; emissive: THREE.Color; transparent: boolean }> = [];
  private readonly tmpColor = new THREE.Color();
  /** The clip in which the druid's hands drop away as the beast takes over, while it plays. */
  private leaving = '';
  /** The palm a spell was last cast from, and how much of its light is left. */
  private palm: THREE.Object3D | null = null;
  private palmLeft = 0;
  private palmRise = 0;
  private lastFlinch = -10;
  /** The last clip started and when, so three darts thrown in one instant start one throw. */
  private lastCast = '';
  private lastCastTime = -1;
  /** The druid's own body as a cat and as a bear, seen from behind its head, kept once fetched. */
  private readonly beasts = new Map<Form, BeastHead>();
  /** The beast's shape the hero wears just now, if any. */
  private form: Form | '' = '';
  /** True once the beast whose shape is now worn has come up into view. */
  private beastIn = false;
  /** Told when a beast's head starts up into the picture, as the shape is taken. */
  onBeast: ((form: Form) => void) | null = null;
  private readonly tmp = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();

  /**
   * Lights the arms from the world's own sky, in place of the plain light from above and below that stands
   * in for it. This view is drawn in the eye's own space, so `update` keeps the sky turned to match the
   * world as the eye turns.
   */
  lightFromSky(sky: THREE.Texture, strength: number): void {
    this.scene.environment = sky;
    this.scene.environmentIntensity = strength;
    this.hemi.intensity = 0;
  }

  /** Lights the arms the same way as the world around them. */
  setMood(mood: Mood): void {
    SUN_VIEW.set(...mood.sunDir).normalize();
    this.sun.color.set(mood.sunColor);
    this.sun.intensity = mood.sunIntensity;
    this.hemi.color.set(mood.skyLight);
    this.hemi.groundColor.set(mood.groundLight);
    this.hemi.intensity = mood.skyLightIntensity;
  }

  constructor(private readonly scene: THREE.Scene) {
    // The ember in the head of the pyromancer's staff, and the light in a casting palm.
    this.emberGlow = glowSprite(new THREE.Color(0.9, 0.22, 0.03), 0.3);
    // The palm's light is drawn behind whatever is nearer the eye, so the hand stands dark against it.
    this.palmGlow = glowSprite(new THREE.Color(0.3, 0.9, 1.6), 0.4, true);
    this.emberGlow.visible = this.palmGlow.visible = false;
    this.relicRim.position.set(-1.4, 0.85, -1.6);
    this.root.add(this.emberGlow, this.palmGlow, this.sun, this.sun.target, this.hemi, this.relicRim);
    scene.add(this.root);
  }

  /** Infuses 1st-person gauntlets & weapons with a living Sacred Relic Order Set back-rim gleam. */
  setRelicAccent(colorHex: string | null, fourPiece = false): void {
    if (!colorHex) {
      this.relicRimBase = 0;
      this.relicRimFourPiece = false;
      this.relicPulse = 0;
      this.relicRim.intensity = 0;
      return;
    }
    this.relicRim.color.set(colorHex);
    this.relicRimFourPiece = fourPiece;
    this.relicRimBase = fourPiece ? 2.2 : 1.1;
    this.relicRim.intensity = this.relicRimBase;
  }

  /** Briefly flares the 1st-person Relic rim glow on Execute, Oathstep Ward, or Ignition procs. */
  pulseRelicAura(strength = 1): void {
    if (this.relicRimBase <= 0 && this.styleTier === 0) return;
    this.relicPulse = Math.max(this.relicPulse, Math.min(2.2, Math.max(0.4, strength)));
  }

  /** Scales 1st-person weapon rim resonance with live Campaign Style Rank (0 = D..A, 1 = S, 2 = SS, 3 = OATHBOUND). */
  setStyleTier(tier: 0 | 1 | 2 | 3): void {
    if (tier > this.styleTier && tier > 0) {
      if (this.relicRimBase <= 0) this.relicRim.color.set('#ffbe54');
      this.relicPulse = Math.max(this.relicPulse, 0.75 + tier * 0.32);
    }
    this.styleTier = tier;
    if (this.relicRimBase <= 0 && tier === 0) {
      this.relicRim.intensity = 0;
    }
  }

  /**
   * Fades the hands and what they hold while the hero is hidden, and brings them back after. They thin to a
   * dusk-coloured ghost of themselves, which is how the player knows that nobody else can see them either.
   */
  private fade(arms: FpArms, hidden: boolean, dt: number): void {
    const veil = hidden ? Math.min(1, this.veil + dt / 0.25) : Math.max(0, this.veil - dt / 0.35);
    if (veil === this.veil) return;
    if (this.veil === 0) {
      // Going under: remember what every material was.
      this.veiledMats = [];
      arms.scene.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (!mat.isMeshStandardMaterial || this.veiledMats.some((kept) => kept.mat === mat)) return;
        this.veiledMats.push({ mat, color: mat.color.clone(), emissive: mat.emissive.clone(), glow: mat.emissiveIntensity });
        mat.transparent = true;
        mat.needsUpdate = true;
      });
    }
    this.veil = veil;
    const k = veil * veil * (3 - 2 * veil);
    for (const kept of this.veiledMats) {
      kept.mat.opacity = 1 - (1 - VEIL_SHOWS) * k;
      kept.mat.color.copy(kept.color).lerp(this.tmpColor.copy(kept.color).multiply(VEIL_TINT), k);
      kept.mat.emissive.copy(kept.emissive).lerp(VEIL_GLOW, k * 0.8);
      kept.mat.emissiveIntensity = kept.glow + (1 - kept.glow) * k;
    }
    if (veil === 0) this.unveil();
  }

  /**
   * Brings the warrior's tower shield up into sight while he holds it raised: the whole left arm lifts over its
   * held pose, and the shield thins so the fight behind it still shows. A blow on it lights it for a moment.
   * It leaves the shield's materials alone while the hero is hidden, as `fade` thins them then.
   */
  private guardView(arms: FpArms, up: boolean, hidden: boolean, dt: number): void {
    this.guardUp = up ? Math.min(1, this.guardUp + dt / SHIELD_RISE) : Math.max(0, this.guardUp - dt / SHIELD_FALL);
    this.shieldFlash = Math.max(0, this.shieldFlash - dt / SHIELD_FLASH_TIME);
    const k = this.guardUp * this.guardUp * (3 - 2 * this.guardUp);
    arms.raise('l', SHIELD_UP.x * k, SHIELD_UP.y * k, SHIELD_UP.z * k);
    const shield = arms.weapon('l');
    if (!shield || k === 0 || hidden || this.veil > 0) {
      this.unguard();
      return;
    }
    if (!this.shieldMats.length) {
      shield.traverse((node) => {
        const mat = (node as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (!mat?.isMeshStandardMaterial || this.shieldMats.some((kept) => kept.mat === mat)) return;
        this.shieldMats.push({ mat, emissive: mat.emissive.clone(), transparent: mat.transparent });
        mat.transparent = true;
        mat.needsUpdate = true;
      });
    }
    const flash = this.shieldFlash * this.shieldFlash;
    for (const kept of this.shieldMats) {
      kept.mat.opacity = 1 - (1 - SHIELD_SHOWS) * k * (1 - flash);
      kept.mat.emissive.copy(kept.emissive).add(this.tmpColor.copy(SHIELD_FLASH).multiplyScalar(flash));
    }
  }

  /** Hands the shield's materials back as they were. */
  private unguard(): void {
    for (const kept of this.shieldMats) {
      kept.mat.opacity = 1;
      kept.mat.transparent = kept.transparent;
      kept.mat.emissive.copy(kept.emissive);
      kept.mat.needsUpdate = true;
    }
    this.shieldMats = [];
  }

  /** Hands every faded material back as it was. */
  private unveil(): void {
    for (const kept of this.veiledMats) {
      kept.mat.opacity = 1;
      kept.mat.transparent = false;
      kept.mat.color.copy(kept.color);
      kept.mat.emissive.copy(kept.emissive);
      kept.mat.emissiveIntensity = kept.glow;
      kept.mat.needsUpdate = true;
    }
    this.veiledMats = [];
    this.veil = 0;
  }

  /** Takes off the arms and whatever they carry. */
  private strip(): void {
    if (!this.arms) return;
    this.unveil();
    this.unguard();
    this.guardUp = this.shieldFlash = 0;
    this.root.remove(this.arms.scene);
    this.arms.dispose();
    this.arms = null;
  }

  /**
   * Shows a hero's own arms and weapons, which rise into view as they arrive. `build` says which form of each
   * button the hero carries, so that every form moves the hand of its own button.
   * Returns once the arms are on, or throws if they could not be fetched.
   */
  async setHero(heroId: HeroId, body: Body, build: Readonly<Build> = STANDARD_BUILD): Promise<void> {
    const turn = ++this.wearing;
    this.heroId = heroId;
    this.slots = new Map(ABILITY_SLOTS.map((slot) => [formOf(heroId, slot, build), slot]));
    this.strip();
    this.palmGlow.material.color.setRGB(...PALM_GLOW[heroId]);
    this.palmLeft = 0;
    this.palm = null;
    this.gripping = false;
    this.pouring = null;
    this.clawLeft = 0;
    this.leaving = '';
    this.form = '';
    this.alive = true;
    for (const beast of this.beasts.values()) beast.scene.visible = false;
    this.beastIn = false;

    const [arms] = await Promise.all([FpArms.load(heroId, body), heroId === 'druid' ? this.growBeasts() : null]);
    if (turn !== this.wearing) return;
    await this.warm(arms);
    if (turn !== this.wearing) return;
    this.arms = arms;
    // The rogue's throw is drawn for the right hand. The left hand is given the same throw in a mirror.
    if (heroId === 'rogue') arms.mirror('primary', LEFT_THROW);
    // The templar's mace goes up to the sky for a hammer: his right arm's part of the raise in his `ult`.
    if (heroId === 'templar') arms.retime('ult', SKY_CALL, 'r', SKY_CALL_BEATS);
    this.leftThrow = true;
    arms.carry(true, true, 1);
    arms.root.position.set(0, 0, 0);
    arms.root.rotation.set(0, 0, 0);
    arms.reset();
    arms.shot('equip', { fade: 0 });
    arms.scene.visible = this.alive && (this.form === '' || this.leaving !== '');
    this.root.add(arms.scene);
  }

  /**
   * Builds the shaders of the arms before they are first drawn: solid, and thinned as they are while the hero is
   * hidden (see `fade`), which would otherwise halt the game the first time the hero went into hiding.
   */
  private async warm(arms: FpArms): Promise<void> {
    await warmShaders(arms.scene, true);
    const solid: THREE.Material[] = [];
    arms.scene.traverse((node) => {
      const mat = (node as THREE.Mesh).material as THREE.Material | undefined;
      if (mat && (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial && !mat.transparent && !solid.includes(mat)) solid.push(mat);
    });
    const thin = (on: boolean): void => {
      for (const mat of solid) {
        mat.transparent = on;
        mat.needsUpdate = true;
      }
    };
    thin(true);
    await warmShaders(arms.scene, true);
    thin(false);
  }

  /** Fetches the druid's body for both beast shapes. A shape whose body cannot be fetched simply shows nothing. */
  private async growBeasts(): Promise<void> {
    await Promise.all((['cat', 'bear'] as const).map(async (form) => {
      if (this.beasts.has(form)) return;
      try {
        const beast = await BeastHead.load(form);
        await warmShaders(beast.scene, true);
        if (this.beasts.has(form)) return;
        beast.scene.visible = false;
        this.root.add(beast.scene);
        this.beasts.set(form, beast);
      } catch (error) {
        console.warn(`Oathfire: the ${form}'s body did not load for the first-person view.`, error);
      }
    }));
  }

  /**
   * Hides everything while the hero is down. In a beast's shape (`form`) the arms and weapon give way to the
   * beast's own head and neck, seen from just above and behind: the hands drop away as claws, the head comes
   * up as they go, and the hands rise again with the weapon when the shape is left.
   */
  setShown(shown: boolean, form: Form | '' = ''): void {
    const was = this.form, wasAlive = this.alive;
    this.form = this.heroId === 'druid' && shown ? form : '';
    this.alive = shown;
    // The beast of a shape just taken waits, out of sight, for the hands to leave (see `update`).
    if (this.form !== was || !shown) this.beastIn = false;
    for (const [shape, beast] of this.beasts) beast.scene.visible = this.beastIn && shape === this.form;
    const arms = this.arms;
    if (!arms) return;
    if (!shown) {
      if (wasAlive) arms.reset();
      this.gripping = false;
      this.pouring = null;
      this.clawLeft = 0;
      this.leaving = '';
      this.palmLeft = 0;
    } else if (this.form && !was) {
      // The cat is taken with F and the bear with the ultimate; each has its own way of letting the staff go.
      const clip = this.form === 'cat' ? 'f' : 'ult';
      this.leaving = wasAlive && arms.shot(clip) ? clip : '';
    } else if ((!this.form && was) || !wasAlive) {
      this.leaving = '';
      arms.reset();
      arms.shot('equip', { fade: 0 });
    }
    arms.scene.visible = shown && (this.form === '' || this.leaving !== '');
  }

  /**
   * What the hands carry just now. A weapon that has been thrown and not yet caught is out of the right fist,
   * a shield planted in the ground is off the left arm, and `size` draws a lighter weapon smaller.
   */
  setCarried(right: boolean, left: boolean, size = 1): void {
    this.arms?.carry(right, left, size);
  }

  /** Starts the clip for one of the hero's five buttons, if they have one for it. */
  private cast(slot: AbilitySlot | undefined, opts?: { pauseAt?: number }): void {
    const arms = this.arms;
    // A beast has claws and nothing else.
    if (!arms || !slot || this.form || !this.alive) return;
    if (slot === this.lastCast && this.time === this.lastCastTime) return;
    if (!arms.shot(slot, opts)) {
      // The necromancer's right mouse has only a held pose, the claw. A curse that is cast and done takes it for a moment.
      if (this.heroId === 'necromancer' && slot === 'alt' && arms.has('alt_hold')) {
        this.clawLeft = CLAW_TIME;
        this.palm = this.palmOf(arms, 'alt_hold') ?? this.palm;
        this.palmLeft = PALM_TIME;
      }
      return;
    }
    this.lastCast = slot;
    this.lastCastTime = this.time;
    if (slot === 'primary') this.kick(0.9, 2.5);
    const palm = this.palmOf(arms, slot);
    if (palm) {
      this.palm = palm;
      this.palmLeft = PALM_TIME;
    }
  }

  /** The rogue's main attack: a knife from each hand in turn, the right first. */
  private throwKnife(): void {
    const arms = this.arms;
    if (!arms || this.form || !this.alive) return;
    // Several knives let go in the same instant are one throw.
    if (this.lastCast === 'primary' && this.time === this.lastCastTime) return;
    this.leftThrow = !this.leftThrow;
    if (!this.leftThrow || !arms.shot(LEFT_THROW)) {
      this.cast('primary');
      return;
    }
    this.lastCast = 'primary';
    this.lastCastTime = this.time;
    this.kick(0.9, 2.5);
  }

  /** The templar calls a hammer down: the mace goes up to the sky, and stays there while he goes on calling. */
  private skyCall(): boolean {
    const arms = this.arms;
    if (!arms || this.form || !this.alive || !arms.has(SKY_CALL)) return false;
    // Already up from the call before: a pump of the arm, not the whole way up from his side again.
    const up = arms.reached(SKY_CALL) >= SKY_CALL_BEATS[1][0];
    if (!arms.shot(SKY_CALL, up ? { from: SKY_CALL_AGAIN } : undefined)) return false;
    this.lastCast = 'primary';
    this.lastCastTime = this.time;
    // The arm jolts upward with the call, where a throw would kick it back.
    this.kick(-0.5, -1.6);
    return true;
  }

  /** Takes, and waits in, the pose from which the held button pours. */
  private pour(): void {
    const arms = this.arms, slot = this.pouring;
    if (!arms || !slot || this.form || !this.alive) return;
    if (arms.shot(slot, { pauseAt: arms.facts[slot]?.fire ?? 0.08 })) {
      const palm = this.palmOf(arms, slot);
      if (palm) this.palm = palm;
    }
  }

  /** A blow struck with what the hands hold: the chop of the mace, a cut of a knife, a flick of the whip. */
  private strike(ability: string): void {
    const arms = this.arms;
    if (!arms || !this.alive) return;
    let slot: AbilitySlot = this.slots.get(ability) ?? 'primary';
    if (this.heroId === 'rogue' && slot === 'primary') {
      // Right knife, left knife, and neither leaves the hand.
      this.leftCut = !this.leftCut;
      if (this.leftCut) slot = 'alt';
    }
    if (!arms.shot(slot, { keep: true })) return;
    // The arm goes out with the blow, where a throw would kick it back.
    this.kick(-0.7, -2);
  }

  /** The open palm a clip casts from, if it casts from one. */
  private palmOf(arms: FpArms, clip: string): THREE.Object3D | undefined {
    const from = arms.facts[clip]?.from;
    return from === 'palm_l' || from === 'palm_r' ? arms.node(from) : undefined;
  }

  /** A shove back toward the eye and a tip upward, both of which spring back. */
  /** The warrior's own tower shield while he holds it up, or 0. */
  private shield = 0;

  private kick(back: number, tilt: number): void {
    this.kickBack.v += back;
    this.kickTilt.v += tilt;
  }

  /** Tints the casting palm glow to match the cast ability's element, falling back to the hero's default hue. */
  private tintPalm(ability?: string): void {
    const rgb = ability === 'frostRing' ? FROST.hot : (ability ? BY_ABILITY[ability]?.hot : undefined) ?? PALM_GLOW[this.heroId];
    this.palmGlow.material.color.setRGB(rgb[0], rgb[1], rgb[2]);
  }

  /**
   * Hears everything that happens in the rules and moves the arms for what the player's own hero (`me`) does.
   * Call it before the spell effects hear the same thing, so that `muzzle` already answers for the new clip.
   */
  handle(ev: SimEvent, me: number): void {
    switch (ev.type) {
      case 'fire':
        // The rogue's fan of venom blades is thrown with the left hand. A shot that is a form of another button
        // moves that button's hand; every other shot is the main attack.
        // The blades of the Parting Gift are thrown by its own button, F.
        if (ev.unit === me) {
          this.tintPalm(ev.ability);
          const slot = ev.ability === 'venomBlade' ? 'alt' : ev.ability === 'giftBlade' ? 'f' : (this.slots.get(ev.ability) ?? 'primary');
          if (slot === 'primary' && this.heroId === 'rogue') this.throwKnife();
          else this.cast(slot);
        }
        break;
      case 'beam':
        // The pyromancer's lance: the release of the held charge is a clip of its own.
        if (ev.unit !== me || !this.arms?.shot('alt_end')) break;
        this.kick(1.6 + ev.charge * 2.4, 5 + ev.charge * 8);
        break;
      case 'frostRing':
        if (ev.unit === me) {
          this.tintPalm('frostRing');
          this.cast('q');
        }
        break;
      case 'teleport':
        if (ev.unit === me) {
          this.tintPalm();
          this.cast('f');
        }
        break;
      case 'meteorCall':
        if (ev.unit === me) {
          this.tintPalm('cinderfall');
          this.cast('ult');
        }
        break;
      case 'cast': {
        if (ev.unit !== me) break;
        this.tintPalm(ev.ability);
        const slot = this.slots.get(ev.ability);
        // The warrior's leap: the axe goes up as they jump, and comes down when they land.
        const fire = ev.ability === 'avalanche' ? this.arms?.facts.ult?.fire : undefined;
        this.cast(slot, fire !== undefined && fire > WIND_UP ? { pauseAt: fire - WIND_UP } : undefined);
        break;
      }
      case 'burst':
        if (ev.unit !== me) break;
        if (ev.ability === 'avalanche') {
          this.arms?.release('ult');
          this.kick(1.5, -6);
        } else if (ev.ability !== 'walkingStorm') {
          // The Walking Storm strikes again and again on its own: only its calling moves the hands.
          this.tintPalm(ev.ability);
          this.cast(this.slots.get(ev.ability));
        }
        break;
      case 'melee':
        if (ev.unit !== me) break;
        if (this.form) {
          this.beasts.get(this.form)?.strike();
          this.kickBack.v += 1.2;
        } else this.strike(ev.ability);
        break;
      case 'channelStart':
        if (ev.unit !== me) break;
        this.tintPalm(ev.ability);
        if (this.arms && !this.arms.has('alt_hold')) {
          // No held pose of their own (a beam, a leash, a stand held): the button's own move goes as far as
          // the moment it lets fly, and waits there for as long as it pours.
          this.pouring = this.slots.get(ev.ability) ?? null;
          this.pour();
          break;
        }
        // The grasp reaches out at once, so the drain drawn this same instant runs to where the hand will be.
        this.gripping = true;
        if (this.form || !this.alive || !this.arms) break;
        this.arms.hold('alt_hold');
        // The hand that has hold glows for as long as it holds.
        this.palm = this.palmOf(this.arms, 'alt_hold') ?? this.palm;
        break;
      case 'channelEnd':
        if (ev.unit !== me) break;
        this.gripping = false;
        if (this.pouring) this.arms?.release(this.pouring);
        this.pouring = null;
        break;
      case 'ray':
      case 'arc':
        // Each pulse of a beam or a leash jolts the hand that pours it.
        if (ev.unit === me && this.pouring) this.kick(0.3, 0.8);
        break;
      case 'strikeCall':
        // Each small meteor of the Ember Rain is called by the rain, not by a move of the hand.
        if (ev.unit !== me || ev.kind === 'ember') break;
        this.tintPalm(ev.kind);
        // A hammer of light is called down with the mace held up to the sky.
        if (ev.kind === 'sunhammer' && this.skyCall()) break;
        this.cast(this.slots.get(ev.kind));
        break;
      case 'zone':
      case 'barrier':
        if (ev.type === 'barrier' && ev.owner === me && ev.kind === 'towerShield') this.shield = ev.barrier;
        // The warrior's own shield is a held pose, raised and lowered with the stance. A patch of burning
        // ground is the work of a bolt already thrown, not a new move of the hand.
        if (ev.owner === me && ev.kind !== 'towerShield' && ev.kind !== 'cinderPatch' && ev.kind !== 'emberTrail') {
          this.tintPalm(ev.kind);
          this.cast(this.slots.get(ev.kind));
        }
        break;
      case 'barrierHit': {
        // A blow on the shield the warrior holds up drives it back against him, a heavy one further.
        if (ev.barrier !== this.shield) break;
        const weight = Math.min(1, 0.35 + ev.amount / 500);
        this.kick(ev.broken ? 3.4 : 1 + 1.6 * weight, ev.broken ? 9 : 3 + 4 * weight);
        this.shieldFlash = Math.max(this.shieldFlash, ev.broken ? 1 : weight);
        break;
      }
      case 'barrierEnd':
        if (ev.barrier === this.shield) this.shield = 0;
        break;
      case 'summon':
        // The necromancer's giant is the only thing called up without a cast of its own.
        if (ev.owner === me && ev.kind === 'ossuaryGiant') this.cast('ult');
        break;
      case 'damage':
        // A flinch, but never over a spell, a raised shield or a blow of the claws.
        if (ev.target !== me || ev.killed || this.time - this.lastFlinch < FLINCH_GAP) break;
        if (this.form) {
          if (!this.beastIn) break;
          this.beasts.get(this.form)?.flinch();
        } else if (this.arms?.resting) this.arms.shot('hit', { fade: 0.05 });
        else break;
        this.lastFlinch = this.time;
        break;
      case 'land':
        if (ev.unit === me) this.landing.v -= this.heft.land(ev.speed);
        break;
      default:
        break;
    }
  }

  /**
   * Where a spell made this instant leaves the arms, as a place in the world seen through the main camera, so
   * that effects line up with the hand or weapon on screen. Each clip names its own place: the head of the
   * weapon, the other hand's weapon, or an open palm.
   */
  muzzle(main: THREE.PerspectiveCamera, view: THREE.PerspectiveCamera, out: THREE.Vector3, distance = 0.9): THREE.Vector3 {
    if (this.arms) this.arms.aim(this.tmp);
    else this.tmp.set(0.3, -0.25, -0.6);
    this.tmp.project(view);
    out.set(this.tmp.x, this.tmp.y, 0.5).unproject(main);
    out.sub(main.position).normalize().multiplyScalar(distance).add(main.position);
    return out;
  }

  update(dt: number, s: ViewState, cameraQuaternion: THREE.Quaternion): void {
    this.time += dt;
    const t = this.time;
    const ease = (current: number, target: number, rate: number): number => current + (target - current) * Math.min(1, dt * rate);

    // Light the arms with the same sun as the world, turned into view space.
    this.tmpQ.copy(cameraQuaternion).invert();
    this.sun.position.copy(SUN_VIEW).applyQuaternion(this.tmpQ);
    this.hemi.position.set(0, 1, 0).applyQuaternion(this.tmpQ);
    this.scene.environmentRotation.setFromQuaternion(this.tmpQ);

    // Living Sacred Relic Order / Hearth Rune & Style-Rank Overdrive breathing gleam on 1st-person weapon/gauntlets.
    const styleBase = this.styleTier === 3 ? 1.65 : this.styleTier === 2 ? 1.05 : this.styleTier === 1 ? 0.55 : 0;
    const totalBase = this.relicRimBase + styleBase;
    if (totalBase > 0 || this.relicPulse > 0) {
      this.relicPulse = Math.max(0, this.relicPulse - dt * 3.2);
      const fast = this.relicRimFourPiece || this.styleTier >= 2;
      const breathe = fast ? 0.86 + 0.22 * Math.sin(t * 3.8) : 0.94 + 0.08 * Math.sin(t * 2.2);
      this.relicRim.intensity = totalBase * breathe + this.relicPulse * 1.65;
    } else {
      this.relicRim.intensity = 0;
    }

    // The arms lag a little behind the view, then catch up, and trail a sideways run: each by the weight of what
    // the hero holds.
    this.heft.step(dt, heftOf(this.heroId, this.form), s.lookDx, s.lookDy, s.strafe ?? 0);
    const sx = this.heft.swayX, sy = this.heft.swayY;
    const slide = this.heft.slide, lean = this.heft.lean;
    const air = THREE.MathUtils.clamp(-s.velY * 0.006, -0.05, 0.05);
    const land = this.landing.step(dt);
    const kb = this.kickBack.step(dt);
    const kt = this.kickTilt.step(dt);

    // The run keeps step with the bob of the eye: one dip of the eye to each footfall, two footfalls to a cycle.
    const walking = s.grounded ? Math.min(1, s.speed / 6.4) : 0;
    this.moving = ease(this.moving, walking, 8);
    const stride = walking > 0.05 ? (dt * (4.2 + s.speed * 1.05) * (s.pace ?? 1)) / (Math.PI * 2) : 0;

    const arms = this.arms;
    if (arms) {
      // Held poses follow the hero's state: a lance being charged, a shield raised, a grasp that has hold, a meteor being placed.
      const held = this.alive && !this.form;
      this.clawLeft = Math.max(0, this.clawLeft - dt);
      arms.hold(!held ? null : s.targeting ? 'ult_aim' : s.charging || s.guard || this.gripping || this.clawLeft > 0 ? 'alt_hold' : null);
      if (this.pouring && held) {
        // Another move made meanwhile is let play out, and then the pose is taken again.
        if (arms.resting) this.pour();
        arms.wait(this.pouring);
      }

      // A charging lance shakes harder the fuller it is.
      const shake = s.charging ? s.charge : 0;
      const jitterX = Math.sin(t * 61) * 0.004 * shake, jitterY = Math.cos(t * 53) * 0.004 * shake;
      // `fp_root` is the eye, so a turn of it swings both arms about the eye. Small turns, then.
      arms.root.position.set(sx + slide + jitterX, sy + air + land * 0.07 + jitterY, kb * 0.045);
      arms.root.rotation.set(kt * 0.012 + sy * 0.5 + land * 0.05, -sx * 0.5, sx * 0.7 + lean, 'YXZ');
      arms.update(dt, stride, this.moving);
      const hidden = s.veiled === true && held;
      this.guardView(arms, held && s.guard === true, hidden, dt);
      this.fade(arms, hidden, dt);
      if (this.leaving && !arms.playing(this.leaving)) {
        // The hands have dropped out of the picture; the beast has it from here.
        this.leaving = '';
        arms.scene.visible = false;
      }
    }

    // A beast's head comes up from below as the shape is taken, then runs and strikes with the hero. It waits
    // for the hands to have all but left, so that hands and beast are never in the picture together.
    const beast = this.form ? this.beasts.get(this.form) : undefined;
    if (beast) {
      if (!this.beastIn && (!arms || !this.leaving || arms.left(this.leaving) < BEAST_LEAD)) {
        this.beastIn = true;
        beast.scene.visible = true;
        beast.enter();
        if (this.form) this.onBeast?.(this.form);
      }
      if (this.beastIn) {
        // The same springs as the arms: the beast's `root` is the eye too.
        beast.root.position.set(sx + slide, sy + air + land * 0.07, kb * 0.045);
        beast.root.rotation.set(kt * 0.012 + sy * 0.5 + land * 0.05, -sx * 0.5, sx * 0.7 + lean, 'YXZ');
        beast.update(dt, s.grounded ? s.speed : 0);
      }
    }

    // The lights follow the hands, so everything must be where it will be drawn first.
    this.root.updateMatrixWorld(true);
    const showing = arms !== null && arms.scene.visible;

    // The light in a casting palm, a little out from the skin. It stays lit for as long as a grasp holds.
    this.palmLeft = Math.max(0, this.palmLeft - dt);
    // It swells over a few frames instead of popping on while the hand is still on its way up.
    const gripped = this.gripping || this.clawLeft > 0;
    this.palmRise = this.palmLeft > 0 || gripped ? Math.min(1, this.palmRise + dt / PALM_SWELL) : 0;
    const lit = (gripped ? Math.max(0.6, this.palmLeft / PALM_TIME) : this.palmLeft / PALM_TIME) * this.palmRise;
    this.palmGlow.visible = showing && lit > 0 && this.palm !== null;
    if (this.palmGlow.visible && this.palm) {
      this.palm.getWorldPosition(this.palmGlow.position);
      this.palmGlow.position.add(this.tmp.setFromMatrixColumn(this.palm.matrixWorld, 1).normalize().multiplyScalar(0.07));
      this.palmGlow.material.opacity = lit * 0.85;
      this.palmGlow.scale.setScalar(0.14 + lit * 0.2);
    }

    // The pyromancer's ember: brighter with a charge, a meteor in hand, each shot, and a full ultimate.
    const tip = this.heroId === 'pyromancer' && showing ? arms.node('tip') : undefined;
    this.emberGlow.visible = tip !== undefined;
    if (tip) {
      this.heat = ease(this.heat, 1 + (s.charging ? s.charge * 2.2 : 0) + (s.targeting ? 1.5 : 0) + s.ult * 0.35, 10);
      const heat = this.heat + Math.max(0, kb) * 2;
      const flicker = 1 + Math.sin(t * 17) * 0.06 + Math.sin(t * 29) * 0.04;
      tip.getWorldPosition(this.emberGlow.position);
      this.emberGlow.position.addScaledVector(this.tmp.setFromMatrixColumn(tip.matrixWorld, 1).normalize(), -EMBER_DROP);
      this.emberGlow.scale.setScalar(0.24 * flicker * (0.8 + heat * 0.25));
      this.emberGlow.material.opacity = Math.min(1, 0.45 + heat * 0.15);
    }
  }
}

/** Sun direction in world space, matching the world's light. Set by the game at start-up. */
const SUN_VIEW = new THREE.Vector3(-0.44, 0.72, 0.5).normalize();
