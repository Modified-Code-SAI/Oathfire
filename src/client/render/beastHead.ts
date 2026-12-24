// The druid's own beast in the first-person view, for as long as they wear the cat's or the bear's shape.
//
// The eye stays where it always is. What changes is what is under it: the top and back of the beast's own
// head and neck, at the foot of the picture, so that the player can see at a glance what they have become.
// It is the same body everyone else sees them wear (assets/heroes/druid/<cat|bear>.glb), set in the eye's
// space so that the eye rides just above and behind its head, and it plays that body's own clips: it stands,
// runs, flinches, and lunges with each blow of its claws.

import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { hasPbrMaps, loadFile, sharpenMaps } from './heroModel';

export type Form = 'cat' | 'bear';

/**
 * Where each beast rides under the eye. `head` is where the joint of its head sits in the eye's space (x to
 * the right, y up, z toward the viewer) and `size` draws the body smaller or larger about that joint. `nod`
 * tips the whole body about the same joint, in radians: nose-down shows more of the crown, and nose-up (less
 * than nothing) rears the beast. `turn` swings the body about the same joint, as seen from above. The bear
 * carries its head low under a great hump of shoulder, so on all fours the eye would see only the hump. It
 * rides reared up, as a bear stands to fight, and then its head and ears are the highest thing in front of
 * the eye. Both sit high enough for the ears to stand clear of the dial in the middle of the foot of the
 * screen, and low enough to leave the crosshair alone. `bright` lifts the fur, which is painted dark to be
 * seen in daylight from across a yard, and `rim` lights its edges so that the shape of the head reads against
 * the ground. `lunge` is how far a blow drives the body forward.
 */
interface Seat { head: [number, number, number]; size: number; nod: number; turn: number; bright: number; rim: number; lunge: number }
const SEATS: Record<Form, Seat> = {
  cat: { head: [0, -0.3, -0.78], size: 1, nod: 0.05, turn: 0, bright: 2.4, rim: 1.1, lunge: 0.5 },
  bear: { head: [0, -0.36, -1.1], size: 0.62, nod: -0.9, turn: 0, bright: 1.5, rim: 0.7, lunge: 0.5 },
};

/** How strongly the green markings painted in the fur glow. The fur itself does not. */
const VEINS = 1.1;
/** The run clip is never played slower or faster than this many times its own rate. */
const SLOWEST = 0.55, FASTEST = 1.4;
/** Seconds for the beast to rise into the picture as the shape is taken, and how far below it starts. */
const RISE = 0.28, RISE_FROM = 0.55;
/**
 * How much of the head's own travel within a clip is taken back out, to the side, up and down, and to and fro.
 * The clips were made to be watched from across a yard: a bear throws its head up a whole head's height into
 * each blow, which from here would put the back of its skull over the crosshair at the moment of the strike.
 */
const STEADY = [0.5, 0.85, 0.3] as const;

export class BeastHead {
  /** Goes into the view scene as it is. */
  readonly scene = new THREE.Group();
  /** The eye. The view lays its springs on this node as small offsets. */
  readonly root = new THREE.Group();
  /** Holds the body where the seat says, and moves with the rise and each lunge. */
  private readonly seat = new THREE.Group();
  /** The body hangs from here by the joint of its head, tipped and turned as the seat says. */
  private readonly hang = new THREE.Group();
  /** The joint of the head, if the body has one by that name. */
  private readonly joint: THREE.Object3D | null;
  private readonly spot = new THREE.Vector3();
  private readonly mixer: THREE.AnimationMixer;
  private readonly idle: THREE.AnimationAction | null;
  private readonly run: THREE.AnimationAction | null;
  private readonly attack: THREE.AnimationAction | null;
  private readonly hit: THREE.AnimationAction | null;
  /** The one-shot clip playing now, and how long it has left. */
  private shot: THREE.AnimationAction | null = null;
  private shotLeft = 0;
  /** How much of the run shows over standing still, 0 to 1. */
  private running = 0;
  /** Metres a second the run clip was made for. */
  private readonly pace: number;
  /** How far the beast has risen into the picture, 0 to 1. */
  private risen = 1;
  /** Seconds since the last blow, for the lunge that goes with it. */
  private sinceBlow = 9;
  /** Blows lean to one side and then the other. */
  private left = false;
  private readonly home = new THREE.Vector3();

  private constructor(readonly form: Form, file: GLTF) {
    const seat = SEATS[form];
    const body = cloneSkinned(file.scene) as THREE.Group;
    let pace = form === 'cat' ? 7 : 5;
    body.traverse((node) => {
      const speed = (node.userData as { run_speed?: number }).run_speed;
      if (typeof speed === 'number') pace = speed;
      const mesh = node as THREE.SkinnedMesh;
      if (!mesh.isMesh) return;
      // The body made to be seen close, never the lighter one made for across the yard.
      mesh.visible = !mesh.name.endsWith('_lod1');
      // Bones move the mesh well outside its resting bounds, so never cull it by them.
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = false;
      const fur = (mesh.material as THREE.MeshStandardMaterial).clone();
      if (hasPbrMaps(fur) || fur.emissiveMap) {
        // Respect embedded PBR maps (albedo, normal, ORM) and the dedicated emissive runic glow map.
        sharpenMaps(fur);
        fur.color.setScalar(form === 'cat' ? 1.25 : 1.1);
        fur.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
  totalEmissiveRadiance += diffuseColor.rgb * pow(max(0.0, 1.0 - saturate(dot(normal, normalize(vViewPosition)))), 2.5) * ${(seat.rim * 0.45).toFixed(2)};`);
        };
        fur.customProgramCacheKey = () => `beast-pbr-${form}`;
      } else {
        fur.metalness = 0;
        fur.roughness = 0.9;
        fur.color.setScalar(seat.bright);
        // The green markings are painted in the fur's own picture. That picture glows, but only where it is green.
        // The edges of the body, seen side-on, catch a little light of their own.
        fur.emissiveMap = fur.map;
        fur.emissive.setScalar(VEINS);
        fur.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
#ifdef USE_EMISSIVEMAP
  totalEmissiveRadiance *= smoothstep(0.04, 0.22, emissiveColor.g - max(emissiveColor.r, emissiveColor.b));
#endif
  totalEmissiveRadiance += diffuseColor.rgb * pow(max(0.0, 1.0 - saturate(dot(normal, normalize(vViewPosition)))), 2.5) * ${seat.rim.toFixed(2)};`);
        };
        fur.customProgramCacheKey = () => `beast-veins-${form}`;
      }
      mesh.material = fur;
    });
    this.pace = pace;

    this.mixer = new THREE.AnimationMixer(body);
    const action = (name: string): THREE.AnimationAction | null => {
      const clip = file.animations.find((c) => c.name === name);
      return clip ? this.mixer.clipAction(clip) : null;
    };
    this.idle = action('idle');
    this.run = action('run');
    this.attack = action('attack');
    this.hit = action('hit');
    for (const loop of [this.idle, this.run]) loop?.setEffectiveWeight(0).play();
    for (const once of [this.attack, this.hit]) {
      if (!once) continue;
      once.setLoop(THREE.LoopOnce, 1);
      once.clampWhenFinished = true;
    }
    this.idle?.setEffectiveWeight(1);
    this.mixer.update(0);

    // The body faces the way the eye looks, and is hung by the joint of its head, from where that joint is as it stands.
    body.rotation.y = Math.PI;
    body.scale.setScalar(seat.size);
    const { hang } = this;
    hang.add(body);
    hang.updateMatrixWorld(true);
    this.joint = body.getObjectByName('Head') ?? null;
    const joint = this.joint ? this.joint.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0, 1, -0.8).multiplyScalar(seat.size);
    body.position.sub(joint);
    hang.rotation.set(-seat.nod, seat.turn, 0);
    this.home.set(...seat.head);
    this.seat.position.copy(this.home);
    this.seat.add(hang);
    this.root.add(this.seat);
    this.scene.add(this.root);
  }

  static async load(form: Form): Promise<BeastHead> {
    return new BeastHead(form, await loadFile(`heroes/druid/${form}.glb`));
  }

  /** The beast comes up into view from below, as the shape is taken. */
  enter(): void {
    this.risen = 0;
    this.running = 0;
    this.sinceBlow = 9;
    this.left = false;
    this.end();
    this.update(0, 0);
  }

  private play(action: THREE.AnimationAction | null, fade: number): void {
    if (!action) return;
    if (this.shot && this.shot !== action) this.shot.fadeOut(fade);
    action.reset().setEffectiveWeight(1).fadeIn(fade).play();
    this.shot = action;
    this.shotLeft = action.getClip().duration;
  }

  private end(): void {
    this.shot?.stop();
    this.shot = null;
    this.shotLeft = 0;
  }

  /** One blow: the head and shoulders drive forward and down, to one side and then the other. */
  strike(): void {
    this.play(this.attack, 0.03);
    this.sinceBlow = 0;
    this.left = !this.left;
  }

  /** A flinch at a hit taken, unless a blow is under way. */
  flinch(): void {
    if (!this.shot) this.play(this.hit, 0.05);
  }

  /** `speed` is how fast the druid runs over the ground, in metres a second; 0 in the air. */
  update(dt: number, speed: number): void {
    const target = Math.min(1, speed / (this.pace * 0.5));
    this.running += (target - this.running) * Math.min(1, dt * 8);
    if (this.shot) {
      this.shotLeft -= dt;
      if (this.shotLeft <= 0.1) {
        this.shot.fadeOut(0.1);
        this.shot = null;
      }
    }
    // Standing and running share whatever the one-shot leaves them.
    const under = this.shot ? 0.15 : 1;
    this.idle?.setEffectiveWeight((1 - this.running) * under);
    if (this.run) {
      this.run.setEffectiveWeight(this.running * under);
      this.run.setEffectiveTimeScale(speed > 0.1 ? THREE.MathUtils.clamp(speed / this.pace, SLOWEST, FASTEST) : 0);
    }
    this.mixer.update(dt);
    // Where the clips have carried the head from its place in the seat, and most of that taken back out.
    if (this.joint) {
      const drift = this.seat.worldToLocal(this.joint.getWorldPosition(this.spot)).sub(this.hang.position);
      this.hang.position.set(-drift.x * STEADY[0], -drift.y * STEADY[1], -drift.z * STEADY[2]);
    }

    // Up from below as the shape is taken, and forward and down with each blow: out fast, back slower.
    this.risen = Math.min(1, this.risen + dt / RISE);
    const up = 1 - Math.pow(1 - this.risen, 3);
    this.sinceBlow += dt;
    const t = this.sinceBlow;
    const drive = t < 0.07 ? t / 0.07 : Math.max(0, 1 - (t - 0.07) / 0.22);
    const reach = SEATS[this.form].lunge * drive * drive * (3 - 2 * drive) * 0.22;
    const side = this.left ? -1 : 1;
    this.seat.position.set(this.home.x + side * reach * 0.35, this.home.y - (1 - up) * RISE_FROM - reach * 0.25, this.home.z - reach);
    this.seat.rotation.set(-reach * 0.5, 0, side * reach * 0.6);
  }
}
