// The druid's own front legs in the first-person view, for as long as they wear the cat's or the bear's shape.
//
// The legs come with the hero art (assets/heroes/druid/paws_<cat|bear>.glb): the form's two front legs, cut
// at the shoulder, with three clips of their own (idle, run, strike). On the animal they hang straight down
// and are out of sight from its eyes. Here they are tipped forward until the paws reach into the bottom of
// the view, the way a first-person view shows a pair of fists.

import * as THREE from 'three';
import { loadFile } from './heroModel';
import { closeDetail } from './real';

export type Form = 'cat' | 'bear';

export interface PawSeat {
  /** Where the point between the shoulders sits before the eye, in metres. */
  pos: [number, number, number];
  /** How far the hanging legs are swung forward. A quarter turn would point them straight ahead. */
  tip: number;
  /** Size in the view. Legs made to be seen across a yard are large at arm's length. */
  scale: number;
  /** How much further apart the shoulders are set than on the animal, in metres, so a paw sits each side of the view. */
  spread: number;
  /** Brightens the fur. Both animals are painted very dark, and up close dark fur is a black shape. */
  lift: number;
  /** How strongly the fur's own picture glows, which is what lights the green veins in it. */
  glow: number;
  /** A colour under the fur's own, so that the darkest fur still takes the light and shows its shape. */
  floor: [number, number, number];
  /** Light caught along the edges of the legs, as fur catches it, so they stand out from the ground behind. */
  rim: [number, number, number];
  /**
   * How much of the animal's own run the legs take on, over its standing pose. The run was made to be seen
   * from the side: in full, a running leg swings up over half the view.
   */
  run: number;
  /** How much of the animal's own strike the legs take on. In full, the paw comes up over the crosshair. */
  swing: number;
  /**
   * How far each paw is turned down at the wrist from the way the animal stands on it. Standing, the toes
   * point up the view and the paw shows its back, a round stump; turned down, it reaches ahead with its toes.
   */
  point: number;
  /** The size of the fine grain laid over the fur, in the legs' own packed units: about a third of a metre each. */
  grain: number;
  /** The speed at which the run clip plays at its own pace, in metres a second. */
  pace: number;
}

/** How each form's legs sit before the eye. Found by eye, with pictures. */
export const PAW_SEATS: Record<Form, PawSeat> = {
  cat: {
    pos: [0, -0.34, -0.087], tip: 1.92, scale: 0.8, spread: 0.3, lift: 3, glow: 0.8,
    floor: [0.022, 0.033, 0.03], rim: [0.04, 0.065, 0.05], run: 0.35, swing: 0.55, point: 1.2, grain: 0.16, pace: 8,
  },
  bear: {
    pos: [0, -0.38, 0.1], tip: 1.4, scale: 0.5, spread: 0.2, lift: 3, glow: 0.8,
    floor: [0.02, 0.016, 0.012], rim: [0.04, 0.035, 0.025], run: 0.25, swing: 0.65, point: 0, grain: 0.16, pace: 6,
  },
};

/**
 * The legs run back to shoulders that sit right at the eye, and a shoulder a hand's width from the eye would
 * fill the view. So nothing of them is drawn this close, and they thin out to nothing as they come to it.
 */
const NEAR = 0.17, NEAR_FADE = 0.1;

/** How long a strike takes to come in over the standing or running legs, and to leave again, in seconds. */
const STRIKE_IN = 0.04, STRIKE_OUT = 0.12;

const Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), Q3 = new THREE.Quaternion();
const AXIS = new THREE.Vector3();

export class BeastPaws {
  /** Moved by the view as it sways and bobs. The legs are seated inside it. */
  readonly root = new THREE.Group();
  private readonly seated = new THREE.Group();
  private readonly furs: THREE.MeshStandardMaterial[] = [];
  private readonly shade = {
    pawFloor: { value: new THREE.Color() },
    pawRim: { value: new THREE.Color() },
    /** Where the legs begin to show, and how far beyond that they are whole, in metres from the eye. */
    pawNear: { value: new THREE.Vector2(NEAR, NEAR_FADE) },
  };
  /** Each shoulder: its bone, where that rested, and the way outward from the body in the bone's parent's own space. */
  private readonly shoulders: { bone: THREE.Object3D; rest: THREE.Vector3; out: THREE.Vector3 }[] = [];
  /** Each wrist, and the turn its clips last gave it, before the paw was turned down. */
  private readonly wrists: { bone: THREE.Object3D; posed: THREE.Quaternion }[] = [];
  private readonly mixer: THREE.AnimationMixer;
  private readonly idle: THREE.AnimationAction;
  private readonly run: THREE.AnimationAction;
  private readonly swipe: THREE.AnimationAction;
  private readonly swipeLength: number;
  /** Time into the strike, or -1 when no paw is swinging. */
  private striking = -1;
  private moving = 0;

  private constructor(readonly form: Form, legs: THREE.Group, clips: THREE.AnimationClip[], sheet: THREE.Texture | null) {
    legs.traverse((node) => {
      const mesh = node as THREE.SkinnedMesh;
      if (!mesh.isMesh) return;
      // A swinging paw goes far from where the leg rested, so never cull by the resting bounds.
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = false;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      // The legs wear the animal's own sheet, which is kept in the body's file.
      mat.map = sheet;
      mat.emissiveMap = sheet;
      mat.metalness = 0;
      mat.roughness = 0.8;
      // The sheet is flat colour this close, so the fur gets a fine grain that takes the light.
      closeDetail(mat, { grain: 'leather', size: PAW_SEATS[form].grain, strength: 0.55, depth: 2.4, wear: 0.3, crease: 0.5 });
      const grained = mat.onBeforeCompile;
      mat.onBeforeCompile = (shader, renderer) => {
        grained.call(mat, shader, renderer);
        Object.assign(shader.uniforms, this.shade);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 pawFloor;\nuniform vec3 pawRim;\nuniform vec2 pawNear;')
          .replace('#include <clipping_planes_fragment>', /* glsl */ `#include <clipping_planes_fragment>
{
  float pawGrain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (vViewPosition.z < pawNear.x + pawNear.y * pawGrain) discard;
}`)
          .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb += pawFloor;')
          .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
{
  float pawEdge = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
  totalEmissiveRadiance += pawRim * pawEdge * pawEdge * pawEdge;
}`);
      };
      mat.customProgramCacheKey = () => 'beast-paws';
      mat.needsUpdate = true;
      if (!this.furs.includes(mat)) this.furs.push(mat);
    });
    // The shoulders, and which way is outward for each, measured while the legs still stand as they were made.
    legs.updateMatrixWorld(true);
    const here = new THREE.Vector3(), origin = new THREE.Vector3(), inverse = new THREE.Matrix4();
    for (const side of ['l', 'r']) {
      const bone = legs.getObjectByName(`clavicle_${side}`);
      if (!bone?.parent) continue;
      const outward = Math.sign(here.setFromMatrixPosition(bone.matrixWorld).x) || 1;
      inverse.copy(bone.parent.matrixWorld).invert();
      const out = new THREE.Vector3(outward, 0, 0).applyMatrix4(inverse).sub(origin.set(0, 0, 0).applyMatrix4(inverse));
      this.shoulders.push({ bone, rest: bone.position.clone(), out });
      const wrist = legs.getObjectByName(`hand_${side}`);
      if (wrist) this.wrists.push({ bone: wrist, posed: wrist.quaternion.clone() });
    }
    this.seated.add(legs);
    this.root.add(this.seated);
    this.seat();

    this.mixer = new THREE.AnimationMixer(legs);
    const action = (name: string): THREE.AnimationAction => {
      const clip = clips.find((c) => c.name === name);
      if (!clip) throw new Error(`the ${form}'s paws are missing their ${name} clip`);
      return this.mixer.clipAction(clip);
    };
    this.idle = action('idle');
    this.run = action('run');
    this.swipe = action('strike');
    this.swipeLength = this.swipe.getClip().duration;
    // The strike is stepped by hand, so that it starts again cleanly however fast the claws fall.
    this.swipe.timeScale = 0;
    for (const a of [this.idle, this.run, this.swipe]) a.play();
    this.update(0, 0);
  }

  static async load(form: Form): Promise<BeastPaws> {
    const [file, body] = await Promise.all([loadFile(`heroes/druid/paws_${form}.glb`), loadFile(`heroes/druid/${form}.glb`)]);
    let sheet: THREE.Texture | null = null;
    body.scene.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) sheet ??= (mesh.material as THREE.MeshStandardMaterial).map;
    });
    return new BeastPaws(form, file.scene, file.animations, sheet);
  }

  /** Seats the legs again after a change to `PAW_SEATS`. */
  seat(): void {
    const s = PAW_SEATS[this.form];
    this.seated.position.set(...s.pos);
    // Turned to face the way the eye looks, then swung forward at the shoulders.
    this.seated.rotation.set(s.tip, Math.PI, 0, 'XYZ');
    this.seated.scale.setScalar(s.scale);
    for (const { bone, rest, out } of this.shoulders) bone.position.copy(rest).addScaledVector(out, s.spread / 2);
    for (const fur of this.furs) {
      fur.color.setScalar(s.lift);
      fur.emissive.setScalar(s.glow);
    }
    this.shade.pawFloor.value.setRGB(...s.floor);
    this.shade.pawRim.value.setRGB(...s.rim);
  }

  /** One swipe of the claws. */
  strike(): void {
    this.striking = 0;
  }

  /** `speed` is how fast the druid runs over the ground, in metres a second; 0 in the air. */
  update(dt: number, speed: number): void {
    const seat = PAW_SEATS[this.form];
    const pace = seat.pace;
    const target = Math.min(1, speed / (pace * 0.5));
    this.moving += (target - this.moving) * Math.min(1, dt * 8);
    this.run.timeScale = THREE.MathUtils.clamp(speed / pace, 0.55, 1.4);

    let hit = 0;
    if (this.striking >= 0) {
      this.striking += dt;
      if (this.striking >= this.swipeLength) this.striking = -1;
      else hit = Math.min(1, this.striking / STRIKE_IN, (this.swipeLength - this.striking) / STRIKE_OUT);
    }
    this.swipe.time = Math.max(0, this.striking);
    const swung = hit * seat.swing, running = this.moving * seat.run;
    this.swipe.setEffectiveWeight(swung);
    this.run.setEffectiveWeight(running * (1 - swung));
    this.idle.setEffectiveWeight((1 - running) * (1 - swung));
    // The clips only write a bone when its turn changes, so each wrist is handed back as they left it first.
    for (const { bone, posed } of this.wrists) bone.quaternion.copy(posed);
    this.mixer.update(dt);
    for (const { bone, posed } of this.wrists) {
      posed.copy(bone.quaternion);
      if (!seat.point || !bone.parent) continue;
      // A turn about the line through both shoulders, worked out in the world and handed to the bone in its parent's terms.
      bone.parent.getWorldQuaternion(Q1);
      AXIS.set(1, 0, 0).applyQuaternion(this.seated.getWorldQuaternion(Q2));
      Q2.setFromAxisAngle(AXIS, seat.point);
      bone.quaternion.premultiply(Q3.copy(Q1).invert().multiply(Q2).multiply(Q1));
    }
  }
}
