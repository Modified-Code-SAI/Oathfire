// The druid's own paws in the first-person view, for as long as they wear the cat's or the bear's shape.
//
// The paws come with the hero art (assets/heroes/druid/fp_<cat|bear>.glb), and the contract is the section
// "First-person paws made for the eye" in public/assets/heroes/README.md. They are made the way the heroes'
// arms are: the file is in the eye's own space (its `fp_root` node is the eye), so it goes into the view just
// as it is, with no seat, tilt or scale, and the same code plays its clips (heldArms.ts).
//
// Not in the view at present: the back of the beast's own head took the paws' place (beastHead.ts). This file
// and the two models are kept until the owner has played that view, in case the paws should come back into it.

import * as THREE from 'three';
import { FpArms } from './heldArms';

export type Form = 'cat' | 'bear';

/** How strongly the green markings painted in the fur glow. The fur itself does not. */
const VEINS = 1.1;
/** A strike comes in this fast, in seconds: the blow has landed by the time the paw moves. */
const STRIKE_IN = 0.03;
/** The run clip is never played slower or faster than this many times its own rate. */
const SLOWEST = 0.55, FASTEST = 1.4;

export class BeastPaws {
  /** Which paw strikes next. Blows alternate, right first. */
  private left = false;
  /** How much of the run shows over standing still, 0 to 1. */
  private running = 0;
  /** The ground speed at which the run clip plays at its own rate, in metres a second. */
  private readonly pace: number;
  private readonly stride: number;

  private constructor(readonly form: Form, private readonly legs: FpArms) {
    const run = legs.facts.run;
    this.pace = run?.pace ?? (form === 'cat' ? 8.6 : 6.3);
    this.stride = run?.length ?? 0.5;
    const seen = new Set<THREE.Material>();
    legs.scene.traverse((node) => {
      const mesh = node as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      const fur = mesh.material as THREE.MeshStandardMaterial;
      if (seen.has(fur)) return;
      seen.add(fur);
      fur.roughness = 0.9;
      // The green markings are painted in the fur's own picture. That picture glows, but only where it is green.
      fur.emissiveMap = fur.map;
      fur.emissive.setScalar(VEINS);
      fur.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
#ifdef USE_EMISSIVEMAP
  totalEmissiveRadiance *= smoothstep(0.04, 0.22, emissiveColor.g - max(emissiveColor.r, emissiveColor.b));
#endif`);
      };
      fur.customProgramCacheKey = () => 'beast-veins';
      fur.needsUpdate = true;
    });
  }

  static async load(form: Form): Promise<BeastPaws> {
    return new BeastPaws(form, await FpArms.open(`heroes/druid/fp_${form}.glb`));
  }

  /** Goes into the view scene as it is. */
  get scene(): THREE.Group {
    return this.legs.scene;
  }

  /** The eye. The view lays its springs on this node as small offsets. */
  get root(): THREE.Object3D {
    return this.legs.root;
  }

  /** The paws come up into view from below, as the shape is taken. */
  enter(): void {
    this.left = false;
    this.running = 0;
    this.legs.reset();
    this.legs.shot('equip', { fade: 0 });
  }

  /** One blow of the claws. The other paw dips out of its way. */
  strike(): void {
    this.legs.shot(this.left ? 'strike_l' : 'strike', { fade: STRIKE_IN, both: true });
    this.left = !this.left;
  }

  /** A flinch at a hit taken, unless the claws are busy. */
  flinch(): void {
    if (this.legs.resting) this.legs.shot('hit', { fade: 0.05 });
  }

  /** `speed` is how fast the druid runs over the ground, in metres a second; 0 in the air. */
  update(dt: number, speed: number): void {
    const target = Math.min(1, speed / (this.pace * 0.5));
    this.running += (target - this.running) * Math.min(1, dt * 8);
    const rate = speed > 0.1 ? THREE.MathUtils.clamp(speed / this.pace, SLOWEST, FASTEST) : 0;
    this.legs.update(dt, (dt * rate) / this.stride, this.running);
  }
}
