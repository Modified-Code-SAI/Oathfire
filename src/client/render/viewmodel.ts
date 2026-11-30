// What you see of your own hero: the pyromancer's gloved hand and her ember staff.
// It lives in its own scene with its own lens so it never clips into a wall,
// and all of its motion (sway, bob, recoil, casting poses) is springs, not
// canned animation, so it always answers the mouse and the keys immediately.

import * as THREE from 'three';
import { type HeldArms, type Hold, loadHeldArms } from './heldArms';
import { BeastPaws, type Form } from './beastPaws';
import type { AbilitySlot, HeroId } from '../../sim/data';
import { type Body, loadModel } from './heroModel';
import type { Mood } from './mood';
import { Batcher, blobGeo, chunkyBox, coneGeo, cylinderGeo, flat, trianglesGeo } from './geo';
import { paintMaterial } from './paint';

/** A value that chases a target with a damped spring. */
class Spring {
  x = 0;
  v = 0;
  constructor(
    private readonly stiffness: number,
    private readonly damping: number,
  ) {}
  step(dt: number, target = 0): number {
    // Two half steps keep it stable when a frame runs long.
    const h = dt / 2;
    for (let i = 0; i < 2; i++) {
      this.v += ((target - this.x) * this.stiffness - this.v * this.damping) * h;
      this.x += this.v * h;
    }
    return this.x;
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
}

export const REST_POS = new THREE.Vector3(0.365, -0.177, -0.56);
export const REST_ROT = new THREE.Euler(-1.3, 0.29, 0.14, 'YXZ');
/** The left hand's turn once it is fully raised for a cast. */
const LEFT_RAISED = new THREE.Euler(-0.75, 0.5, 0.2, 'YXZ');
/** Turn of the hand around the staff, so the back of the glove faces up and out. */
export const REST_ROLL = { value: 0 };
const STAFF_HEAD = 0.3;
/** How a hero's own arms and weapon sit in the hand rigs. Found by eye, with pictures. */
export const HOLD: Hold = {
  choke: 0.8,
  spin: 0,
  weaponScale: 0.65,
  wrist: 2.27,
  rightArm: new THREE.Vector3(0.5, -0.75, 0.45),
  leftArm: new THREE.Vector3(-0.2, -0.75, 0.6),
  leftRoll: 0,
  leftAt: new THREE.Vector3(0, 0.22, 0),
};
/**
 * Where a hero's weapon differs from the pyromancer's long staff: how far up it the fist closes, and its size.
 * A plain hold for now. Each hero gets arms and motions of their own when the remade hands arrive.
 */
const HOLDS: Partial<Record<HeroId, Partial<Hold>>> = {
  warrior: { choke: 0, weaponScale: 0.9, wrist: 2.05 },
  templar: { choke: 0.1, weaponScale: 0.75, wrist: 2.1 },
  necromancer: { choke: 0.25, weaponScale: 0.7 },
  rogue: { choke: 0, weaponScale: 1, wrist: 2.0 },
  druid: { choke: 0.22, weaponScale: 0.7 },
  cleric: { choke: 0.05, weaponScale: 0.75 },
  shaman: { choke: 0.15, weaponScale: 0.72 },
};
/** How each hero's weapon hand rests, as a shift and a turn from the pyromancer's. A short weapon is held more upright. */
export const RESTS: Partial<Record<HeroId, { pos: [number, number, number]; rot: [number, number, number] }>> = {
  warrior: { pos: [0.05, -0.09, 0], rot: [0.75, 0, 0] },
  templar: { pos: [0.03, -0.07, 0], rot: [0.7, 0, 0] },
  rogue: { pos: [0, -0.03, 0.02], rot: [0.95, 0, 0] },
  druid: { pos: [0, 0, 0], rot: [0.3, 0, 0] },
  cleric: { pos: [0, -0.02, 0], rot: [0.5, 0, 0] },
  shaman: { pos: [0.02, -0.06, 0], rot: [0.75, 0, 0] },
};
const NO_SHIFT = { pos: [0, 0, 0], rot: [0, 0, 0] } as const;
/** The light in the left palm as it casts, in each hero's own colour. */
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
const Y_AXIS = new THREE.Vector3(0, 1, 0);

export class ViewModel {
  readonly root = new THREE.Group();
  private readonly rig = new THREE.Group();
  private readonly leftRig = new THREE.Group();
  /** The hand and staff drawn in code. They stand in until the hero's own arms have loaded. */
  private readonly handMade: THREE.Object3D[] = [];
  private arms: HeldArms | null = null;
  private hold: Hold = HOLD;
  private heroId: HeroId = 'pyromancer';
  /** Something carried in the left hand: a shield, a second knife. */
  private leftItem: THREE.Object3D | null = null;
  /** The weapon's size beside its usual one. A hatchet is a smaller axe. */
  private weaponSize = 1;
  /** Counts changes of hero, so arms that arrive late for an earlier choice are dropped. */
  private wearing = 0;
  private readonly ember: THREE.Mesh;
  private readonly emberCore: THREE.Mesh;
  private readonly emberGlow: THREE.Sprite;
  private readonly frostGlow: THREE.Sprite;
  private readonly feather: THREE.Mesh;
  private readonly flame = new THREE.Group();
  private tongues: THREE.Mesh[] = [];
  private readonly sun = new THREE.DirectionalLight(0xffdfae, 3.2);
  private readonly hemi = new THREE.HemisphereLight(0x9fb8ff, 0xe7c79a, 2.3);

  private readonly kickBack = new Spring(260, 18);
  private readonly kickTilt = new Spring(230, 16);
  private readonly swayX = new Spring(120, 16);
  private readonly swayY = new Spring(120, 16);
  private readonly landing = new Spring(170, 13);
  private chargePose = 0;
  private ultPose = 0;
  private blinkPose = 0;
  private castPose = 0;
  private leftPose = 0;
  private leftHold = 0;
  private bobPhase = 0;
  private bobAmount = 0;
  private time = 0;
  private hidden = false;
  /** The druid's front legs as a cat and as a bear, kept once fetched. */
  private readonly paws = new Map<Form, BeastPaws>();
  /** The beast's shape the hero wears just now, if any. */
  private form: Form | '' = '';
  private pawRise = 0;
  private readonly tmp = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();

  /**
   * Lights the hands and staff from the world's own sky, in place of the plain light from above and below
   * that stands in for it. This view is drawn in the eye's own space, so `update` keeps the sky turned
   * to match the world as the eye turns.
   */
  lightFromSky(sky: THREE.Texture, strength: number): void {
    this.scene.environment = sky;
    this.scene.environmentIntensity = strength;
    this.hemi.intensity = 0;
  }

  /** Lights the hands and staff the same way as the world around them. */
  setMood(mood: Mood): void {
    SUN_VIEW.set(...mood.sunDir).normalize();
    this.sun.color.set(mood.sunColor);
    this.sun.intensity = mood.sunIntensity;
    this.hemi.color.set(mood.skyLight);
    this.hemi.groundColor.set(mood.groundLight);
    this.hemi.intensity = mood.skyLightIntensity;
  }

  constructor(private readonly scene: THREE.Scene) {
    const mats = {
      wood: paintMaterial({ paint: 'wood', scale: 5, objectSpace: true }),
      gold: paintMaterial({ paint: 'gold', scale: 6, objectSpace: true }),
      iron: paintMaterial({ paint: 'metal', scale: 7, objectSpace: true }),
      glove: paintMaterial({ paint: 'burlap', scale: 7, objectSpace: true, color: 0x8a5a44 }),
      cloth: paintMaterial({ paint: 'cloth', scale: 4, objectSpace: true, side: THREE.DoubleSide }),
    };
    const GOLD = { tint: 0xfff0c0, gradient: [0.8, 1.08] as [number, number] };
    const GLOVE = { tint: 0xffffff, gradient: [0.85, 1.08] as [number, number] };
    const IRON = { tint: 0x8d889c, gradient: [0.7, 1.12] as [number, number] };
    const IRON_TIP = { tint: 0xff9a52 };

    // ---- staff, built along +Y with the grip at the origin
    const b = new Batcher(41);
    /** A bar between two points. */
    const strut = (key: string, from: THREE.Vector3, to: THREE.Vector3, width: number, shade: object): void => {
      const dir = to.clone().sub(from);
      const length = dir.length();
      const q = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, dir.normalize());
      b.add(key, chunkyBox(width, length + width * 0.5, width * 1.25, width * 0.3), from.clone().add(to).multiplyScalar(0.5), shade, q);
    };
    const top = STAFF_HEAD - 0.06;
    b.add('wood', cylinderGeo(0.02, 0.025, top + 0.15, 8, 2), [0, (top - 0.15) / 2, 0], { tint: 0x8d7468, gradient: [0.8, 1.05] });
    for (const y of [0.09, 0.165]) b.add('gold', cylinderGeo(0.029, 0.029, 0.022, 10), [0, y, 0], GOLD);
    b.add('gold', blobGeo(0.032, 1, 0.04, 2), [0, -0.155, 0], GOLD);
    // The head: a collar, then three claws that cradle the ember.
    b.add('gold', cylinderGeo(0.04, 0.026, 0.05, 10), [0, top + 0.005, 0], GOLD);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      const at = (r: number, y: number): THREE.Vector3 => new THREE.Vector3(Math.cos(a) * r, STAFF_HEAD + y, Math.sin(a) * r);
      // Blackened iron talons, hooked in over the ember.
      strut('iron', at(0.03, -0.04), at(0.076, 0.004), 0.027, IRON);
      strut('iron', at(0.076, 0.004), at(0.066, 0.066), 0.024, IRON);
      strut('iron', at(0.066, 0.066), at(0.03, 0.118), 0.019, IRON);
      strut('iron', at(0.03, 0.118), at(0.012, 0.15), 0.012, IRON_TIP);
      // A spur on the back of each talon.
      strut('iron', at(0.076, 0.004), at(0.1, -0.022), 0.015, IRON);
    }

    // ---- right hand. The palm faces left: the back of the glove is on +X,
    // the fingers wrap round the far side of the shaft and the thumb crosses the near side.
    const LEATHER = { tint: 0xffffff, gradient: [0.8, 1.1] as [number, number] };
    const KNUCKLE = { tint: 0xfff0e0, gradient: [0.9, 1.15] as [number, number] };
    b.add('glove', blobGeo(1, 2, 0.05, 3), [0.034, 0, -0.006], LEATHER, undefined, [0.05, 0.058, 0.046]);
    for (let i = 0; i < 4; i++) {
      const y = 0.039 - i * 0.026;
      const reach = i === 3 ? 0.88 : 1;
      b.add('glove', blobGeo(1, 1, 0.04, 10 + i), [0.002, y, -0.036], KNUCKLE, undefined, [0.04 * reach, 0.0135, 0.021]);
      b.add('glove', blobGeo(1, 1, 0.04, 20 + i), [-0.034, y, -0.008], LEATHER, undefined, [0.017, 0.0135, 0.03 * reach]);
    }
    b.add('glove', blobGeo(1, 1, 0.04, 31), [-0.006, 0.022, 0.034], KNUCKLE, [0, 0, 0.5], [0.042, 0.018, 0.018]);
    // Wrist, bracelet and sleeve run off the bottom right of the screen.
    const pose = new THREE.Quaternion().setFromEuler(REST_ROT).multiply(new THREE.Quaternion().setFromAxisAngle(Y_AXIS, REST_ROLL.value));
    const armDir = new THREE.Vector3(0.32, -0.74, 0.5).normalize().applyQuaternion(pose.clone().invert());
    const armQ = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), armDir);
    const along = (d: number): THREE.Vector3 => armDir.clone().multiplyScalar(d).add(new THREE.Vector3(0.04, -0.006, 0));
    b.add('glove', cylinderGeo(0.036, 0.043, 0.07, 10), along(0.06), LEATHER, armQ);
    b.add('gold', cylinderGeo(0.05, 0.054, 0.028, 12), along(0.104), GOLD, armQ);
    b.add('cloth', cylinderGeo(0.052, 0.1, 0.5, 12, 3), along(0.36), { tint: 0xd0452a, gradient: [0.82, 1.08] }, armQ);
    b.add('gold', cylinderGeo(0.058, 0.061, 0.014, 12), along(0.128), GOLD, armQ);

    const held = new THREE.Group();
    held.rotation.y = REST_ROLL.value;
    held.add(b.build(mats, { castShadow: false, receiveShadow: false }));
    this.rig.add(held);
    this.handMade.push(held);

    // The ember: a hot core inside a cut gem, with a soft glow.
    this.ember = new THREE.Mesh(new THREE.OctahedronGeometry(0.05, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 0.2, 0.02), toneMapped: false, transparent: true, opacity: 0.8, depthWrite: false }));
    this.emberCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.026, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.9, 0.2), toneMapped: false }));
    this.ember.position.y = this.emberCore.position.y = STAFF_HEAD + 0.02;
    this.emberGlow = glowSprite(new THREE.Color(0.9, 0.22, 0.03), 0.3, true);
    this.emberGlow.position.y = STAFF_HEAD + 0.02;
    this.rig.add(this.ember, this.emberCore, this.emberGlow);

    // Flames that always rise straight up, whichever way the staff leans.
    const tongue = (radius: number, height: number, color: [number, number, number], x: number, z: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(
        new THREE.ConeGeometry(radius, height, 6).translate(0, height / 2, 0),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(...color), transparent: true, opacity: 0.92, depthWrite: false, toneMapped: false }),
      );
      mesh.position.set(x, 0, z);
      this.flame.add(mesh);
      return mesh;
    };
    this.tongues = [
      tongue(0.034, 0.15, [1.0, 0.27, 0.02], 0, 0),
      tongue(0.02, 0.1, [1.0, 0.72, 0.2], 0, 0.004),
      tongue(0.016, 0.075, [1.0, 0.27, 0.02], -0.026, 0),
      tongue(0.014, 0.06, [1.0, 0.27, 0.02], 0.028, 0),
    ];
    this.flame.position.y = STAFF_HEAD + 0.03;
    this.rig.add(this.flame);

    // A phoenix feather tied below the head.
    const featherGeo = (() => {
      const pts: number[] = [];
      const cols: number[] = [];
      const n = 7;
      for (let i = 0; i < n; i++) {
        const t0 = i / n, t1 = (i + 1) / n;
        const w = (t: number): number => Math.sin(Math.pow(t, 0.7) * Math.PI) * 0.045 + 0.003;
        const y = (t: number): number => -t * 0.3;
        const quadPts = [[-w(t0), y(t0)], [w(t0), y(t0)], [w(t1), y(t1)], [-w(t0), y(t0)], [w(t1), y(t1)], [-w(t1), y(t1)]];
        for (const [px, py] of quadPts) {
          pts.push(px!, py!, 0);
          const t = -py! / 0.3;
          cols.push(1, 0.42 + t * 0.5, 0.2 + t * 0.15);
        }
      }
      const g = trianglesGeo(pts);
      g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      return g;
    })();
    this.feather = new THREE.Mesh(featherGeo, paintMaterial({ paint: 'cloth', scale: 6, objectSpace: true, side: THREE.DoubleSide, color: 0xff8a3c }));
    this.feather.position.set(-0.028, STAFF_HEAD - 0.1, 0.012);
    this.feather.rotation.set(0.25, 0.4, 0.95);
    this.rig.add(this.feather);
    this.handMade.push(this.feather);

    // ---- left hand: open palm, only raised for a cast
    const l = new Batcher(43);
    l.add('glove', chunkyBox(0.1, 0.11, 0.036, 0.016), [0, 0, 0], GLOVE);
    for (let i = 0; i < 4; i++) {
      const x = -0.036 + i * 0.024;
      l.add('glove', chunkyBox(0.021, 0.075 - Math.abs(i - 1.5) * 0.008, 0.024, 0.009), [x, 0.09, 0.004], GLOVE, [0.12, 0, (i - 1.5) * -0.09]);
    }
    l.add('glove', chunkyBox(0.024, 0.065, 0.026, 0.01), [0.064, 0.012, 0.004], GLOVE, [0, 0, -0.75]);
    l.add('glove', cylinderGeo(0.042, 0.046, 0.08, 10), [0, -0.09, 0.006], GLOVE);
    l.add('gold', cylinderGeo(0.064, 0.066, 0.026, 12), [0, -0.135, 0.008], {});
    l.add('cloth', cylinderGeo(0.06, 0.1, 0.46, 12, 3), [0, -0.37, 0.016], { tint: 0xd0452a, gradient: [0.82, 1.08] });
    const leftHand = l.build(mats, { castShadow: false, receiveShadow: false });
    this.leftRig.add(leftHand);
    this.handMade.push(leftHand);
    this.frostGlow = glowSprite(new THREE.Color(0.3, 0.9, 1.6), 0.4);
    this.frostGlow.position.set(0, 0.03, -0.06);
    this.leftRig.add(this.frostGlow);

    this.root.add(this.rig, this.leftRig, this.sun, this.sun.target, this.hemi);
    scene.add(this.root);
  }

  /**
   * Swaps the hand and staff drawn in code for a hero's own arms and weapon.
   * If the art cannot be fetched the drawn ones simply stay.
   */
  async wear(classId: string, body: Body, weapon: string, left?: string): Promise<void> {
    const turn = ++this.wearing;
    const [arms, item] = await Promise.all([
      loadHeldArms(classId, body, weapon, this.hold),
      left ? loadModel(`heroes/${classId}/${left}.glb`) : null,
    ]);
    if (turn !== this.wearing) return;
    this.strip();
    this.arms = arms;
    for (const part of this.handMade) part.visible = false;
    this.rig.add(arms.right);
    this.leftRig.add(arms.left);
    if (item) {
      // Held by its grip in the left fist, facing the way the eye looks.
      const grip = item.getObjectByName('grip');
      const held = new THREE.Group();
      if (grip) item.position.copy(grip.position).multiplyScalar(-1);
      item.traverse((node) => {
        const mat = (node as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (!mat) return;
        mat.metalness = 0;
        mat.roughness = 0.7;
      });
      held.add(item);
      held.scale.setScalar(left === 'shield' ? 0.62 : 1);
      this.leftRig.add(held);
      this.leftItem = held;
    }
    this.seat();
  }

  /** Takes off the arms and whatever they carry. */
  private strip(): void {
    if (this.arms) {
      this.rig.remove(this.arms.right);
      this.leftRig.remove(this.arms.left);
      this.arms = null;
    }
    if (this.leftItem) {
      this.leftRig.remove(this.leftItem);
      this.leftItem = null;
    }
  }

  /**
   * Shows a hero's own arms and weapon. The ember, flame and feather are the pyromancer's alone.
   * Returns once the arms are on, or have failed to load.
   */
  async setHero(heroId: HeroId, body: Body, carry: { right?: string; left?: string }): Promise<void> {
    const fire = heroId === 'pyromancer';
    this.heroId = heroId;
    this.strip();
    this.wearing++;
    for (const part of this.handMade) part.visible = false;
    for (const part of [this.ember, this.emberCore, this.emberGlow, this.flame]) part.visible = fire;
    this.frostGlow.material.color.setRGB(...PALM_GLOW[heroId]);
    this.hold = HOLDS[heroId] ? { ...HOLD, ...HOLDS[heroId] } : HOLD;
    this.chargePose = this.ultPose = this.blinkPose = this.castPose = this.leftPose = this.leftHold = 0;
    this.setShown(true);
    await Promise.all([carry.right ? this.wear(heroId, body, carry.right, carry.left) : null, heroId === 'druid' ? this.growPaws() : null]);
  }

  /** Fetches the druid's front legs for both beast shapes. A shape whose legs cannot be fetched simply has none. */
  private async growPaws(): Promise<void> {
    await Promise.all((['cat', 'bear'] as const).map(async (form) => {
      if (this.paws.has(form)) return;
      try {
        const paws = await BeastPaws.load(form);
        if (this.paws.has(form)) return;
        paws.root.visible = false;
        this.root.add(paws.root);
        this.paws.set(form, paws);
      } catch (error) {
        console.warn(`Oathfire: the ${form}'s paws did not load.`, error);
      }
    }));
  }

  /** The druid's front legs in one of their beast shapes, for placing them by eye. */
  pawsOf(form: Form): BeastPaws | undefined {
    return this.paws.get(form);
  }

  /**
   * Hides everything while the hero is down. In a beast's shape (`form`) the arms and weapon give way to
   * the beast's own front legs.
   */
  setShown(shown: boolean, form: Form | '' = ''): void {
    const arms = shown && form === '';
    this.form = this.heroId === 'druid' ? form : '';
    this.rig.visible = arms;
    this.leftRig.visible = arms && this.leftRig.visible;
    this.hidden = !arms;
    for (const [shape, paws] of this.paws) paws.root.visible = shown && shape === this.form;
  }

  /**
   * What the hands carry just now. A weapon that has been thrown and not yet caught is out of the right fist,
   * a shield planted in the ground is off the left arm, and `size` draws a lighter weapon smaller.
   */
  setCarried(right: boolean, left: boolean, size = 1): void {
    if (size !== this.weaponSize) {
      this.weaponSize = size;
      this.seat();
    }
    if (this.arms) this.arms.weapon.visible = right;
    if (this.leftItem) this.leftItem.visible = left;
  }

  /** The arms' answer to one of the hero's five buttons, for heroes without motions of their own yet. */
  cast(slot: AbilitySlot): void {
    if (this.form) {
      // A beast has claws and nothing else.
      if (slot === 'primary') {
        this.paws.get(this.form)?.strike();
        this.kickBack.v += 1.2;
      }
      return;
    }
    if (slot === 'primary') this.onFire();
    else if (slot === 'f') this.onBlink();
    else if (slot === 'ult') this.onUltCast();
    else {
      this.leftHold = 0.42;
      this.castPose = 0.6;
    }
  }

  /** Seats the arms and the spell lights again after a change to `HOLD` or to the rest pose. */
  seat(): void {
    if (!this.arms) return;
    // `HOLD` gives each forearm's line as the eye sees it; the arms want it in their own hand rig's space.
    const inRig = (line: THREE.Vector3, rest: THREE.Euler): THREE.Vector3 => line.clone().normalize().applyQuaternion(this.tmpQ.setFromEuler(rest).invert());
    const hold = this.hold;
    this.arms.seat({ ...hold, weaponScale: hold.weaponScale * this.weaponSize, rightArm: inRig(hold.rightArm, REST_ROT), leftArm: inRig(hold.leftArm, LEFT_RAISED) });
    const head = this.arms.tip.y;
    for (const part of [this.ember, this.emberCore, this.emberGlow]) part.position.y = head + 0.02;
    this.flame.position.y = head + 0.03;
  }

  onFire(): void {
    this.kickBack.v += 1.9;
    this.kickTilt.v += 6.5;
  }
  onLance(charge: number): void {
    this.kickBack.v += 2.6 + charge * 2.4;
    this.kickTilt.v += 8 + charge * 8;
    this.castPose = 1;
  }
  onFrost(): void {
    this.leftHold = 0.42;
    this.castPose = 0.6;
  }
  onBlink(): void {
    this.blinkPose = 1;
  }
  onUltCast(): void {
    this.castPose = 1.4;
    this.kickTilt.v -= 10;
  }
  onLand(speed: number): void {
    this.landing.v -= Math.min(2.2, speed * 0.16);
  }

  /**
   * Where the ember sits in the world, as seen through the main camera. Spell
   * effects start here so they line up with the staff on screen.
   */
  muzzle(main: THREE.PerspectiveCamera, view: THREE.PerspectiveCamera, out: THREE.Vector3, distance = 0.9): THREE.Vector3 {
    this.ember.getWorldPosition(this.tmp).project(view);
    out.set(this.tmp.x, this.tmp.y, 0.5).unproject(main);
    out.sub(main.position).normalize().multiplyScalar(distance).add(main.position);
    return out;
  }

  update(dt: number, s: ViewState, cameraQuaternion: THREE.Quaternion): void {
    this.time += dt;
    const t = this.time;
    const ease = (current: number, target: number, rate: number): number => current + (target - current) * Math.min(1, dt * rate);

    // Light the hands with the same sun as the world, turned into view space.
    this.tmpQ.copy(cameraQuaternion).invert();
    this.sun.position.copy(SUN_VIEW).applyQuaternion(this.tmpQ);
    this.hemi.position.set(0, 1, 0).applyQuaternion(this.tmpQ);
    this.scene.environmentRotation.setFromQuaternion(this.tmpQ);

    this.chargePose = ease(this.chargePose, s.charging ? 1 : 0, s.charging ? 9 : 16);
    this.ultPose = ease(this.ultPose, s.targeting ? 1 : 0, 10);
    this.blinkPose = Math.max(0, this.blinkPose - dt * 3.6);
    this.castPose = Math.max(0, this.castPose - dt * 3.2);
    this.leftHold = Math.max(0, this.leftHold - dt);
    this.leftPose = ease(this.leftPose, this.leftHold > 0 || s.charging || s.guard ? 1 : 0, this.leftHold > 0 ? 22 : 9);

    // Weapon lags a little behind the view, then catches up.
    const sx = this.swayX.step(dt, THREE.MathUtils.clamp(-s.lookDx * 0.00035, -0.045, 0.045));
    const sy = this.swayY.step(dt, THREE.MathUtils.clamp(s.lookDy * 0.00035, -0.04, 0.04));

    const moving = s.grounded ? Math.min(1, s.speed / 6.4) : 0;
    this.bobAmount = ease(this.bobAmount, moving, 8);
    this.bobPhase += dt * (4.2 + s.speed * 1.05) * (moving > 0.05 ? 1 : 0);
    const bobX = Math.cos(this.bobPhase) * 0.011 * this.bobAmount;
    const bobY = -Math.abs(Math.sin(this.bobPhase)) * 0.014 * this.bobAmount;

    const air = THREE.MathUtils.clamp(-s.velY * 0.006, -0.05, 0.05);
    const land = this.landing.step(dt);
    const kb = this.kickBack.step(dt);
    const kt = this.kickTilt.step(dt);
    const shake = this.chargePose * s.charge;
    const jitterX = Math.sin(t * 61) * 0.004 * shake, jitterY = Math.cos(t * 53) * 0.004 * shake;
    const breathe = Math.sin(t * 1.5) * 0.004;

    const rest = RESTS[this.heroId] ?? NO_SHIFT;
    this.rig.position.set(
      rest.pos[0] + REST_POS.x + sx + bobX + jitterX - this.chargePose * 0.05 - this.ultPose * 0.1 + this.blinkPose * 0.05,
      rest.pos[1] + REST_POS.y + sy + bobY + breathe + air + land * 0.06 + jitterY + this.chargePose * 0.05 + this.ultPose * 0.17 - this.blinkPose * 0.12 - this.castPose * 0.04,
      rest.pos[2] + REST_POS.z + kb * 0.05 + this.chargePose * 0.09 - this.castPose * 0.1 - this.ultPose * 0.02,
    );
    this.rig.rotation.set(
      rest.rot[0] + REST_ROT.x + kt * 0.05 + this.chargePose * 0.22 + this.ultPose * 0.42 - this.castPose * 0.4 + sy * 1.4 + land * 0.2,
      rest.rot[1] + REST_ROT.y + sx * 2.2 + this.blinkPose * 0.5 - this.chargePose * 0.1,
      rest.rot[2] + REST_ROT.z + sx * 1.5 + bobX * 2 - this.ultPose * 0.1 + this.blinkPose * 0.4,
      'YXZ',
    );

    // A beast's front legs come up from below as the shape is taken, then run and strike with the hero.
    const paws = this.form ? this.paws.get(this.form) : undefined;
    this.pawRise = ease(this.pawRise, paws ? 1 : 0, paws ? 9 : 30);
    if (paws) {
      const rise = this.pawRise * this.pawRise * (3 - 2 * this.pawRise);
      paws.root.position.set(sx * 0.8 + bobX * 1.5, sy * 0.8 + bobY * 1.8 + breathe + air + land * 0.07 - (1 - rise) * 0.45, kb * 0.04);
      paws.root.rotation.set(sy * 1.2 + land * 0.18 + (1 - rise) * 0.5, sx * 1.6, sx * 1.2 + bobX * 1.5, 'YXZ');
      paws.update(dt, s.grounded ? s.speed : 0);
    }

    // Left hand rises from below the screen, palm out.
    const lp = this.leftPose * this.leftPose * (3 - 2 * this.leftPose);
    const steady = s.charging ? 1 : 0;
    this.leftRig.position.set(
      -0.3 + lp * (0.06 + steady * 0.16) + sx * 0.7,
      -0.86 + lp * (0.52 + steady * 0.02) + sy * 0.7 + bobY,
      -0.5 - lp * (0.14 + steady * 0.02) + jitterX,
    );
    this.leftRig.rotation.set(-0.5 - lp * 0.25, 0.5 + steady * 0.3, 0.2 - steady * 0.5, 'YXZ');
    this.leftRig.visible = this.leftPose > 0.02 && !this.hidden;
    const frost = this.leftHold > 0 ? this.leftHold / 0.42 : 0;
    this.frostGlow.material.opacity = frost;
    this.frostGlow.scale.setScalar(0.25 + frost * 0.5);

    // The ember: turning slowly, brighter with charge, ultimate and each shot.
    const heat = 1 + this.chargePose * s.charge * 2.2 + this.ultPose * 1.5 + Math.max(0, kb) * 2 + s.ult * 0.35;
    const flicker = 1 + Math.sin(t * 17) * 0.06 + Math.sin(t * 29) * 0.04;
    this.ember.rotation.set(t * 0.7, t * 1.1, 0);
    this.emberCore.rotation.set(-t * 1.3, t * 0.9, 0);
    this.ember.scale.setScalar((1 + this.chargePose * s.charge * 0.35) * flicker);
    (this.ember.material as THREE.MeshBasicMaterial).color.setRGB(1.3 * heat, 0.2 * heat, 0.02 * heat);
    this.emberGlow.scale.setScalar(0.24 * flicker * (0.8 + heat * 0.25));
    this.emberGlow.material.opacity = Math.min(1, 0.45 + heat * 0.15);
    this.flame.quaternion.copy(this.rig.quaternion).invert();
    for (let i = 0; i < this.tongues.length; i++) {
      const lick = this.tongues[i]!;
      const wave = Math.sin(t * (9 + i * 2.3) + i * 1.7);
      lick.scale.set(1 + wave * 0.12, (0.8 + Math.abs(wave) * 0.45) * (0.75 + heat * 0.25), 1 + wave * 0.12);
      lick.rotation.z = Math.sin(t * (6 + i) + i) * 0.22 - sx * 6;
      lick.rotation.x = Math.cos(t * (5 + i * 1.3)) * 0.12 + kb * 2;
    }
    this.feather.rotation.z = 0.95 + Math.sin(t * 2.3) * 0.08 + sx * 5 - kb * 0.5;
    this.feather.rotation.x = 0.25 + Math.sin(t * 1.7) * 0.06 + this.bobAmount * Math.sin(this.bobPhase) * 0.12;
  }
}

/** Sun direction in world space, matching the world's light. Set by the game at start-up. */
export const SUN_VIEW = new THREE.Vector3(-0.44, 0.72, 0.5).normalize();
