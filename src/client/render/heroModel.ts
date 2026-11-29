// Loads a hero's body and the animation clips every hero shares.
//
// Files follow the layout agreed with the hero art:
//   assets/heroes/<class>/<male|female>.glb   the body, with a lighter "_lod1" copy inside
//   assets/heroes/shared/anims.glb            the clips, on the same 23-bone skeleton
// Clips are recorded for a reference body, so hip travel is rescaled to each hero's own hip height.

import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export type Body = 'male' | 'female';

export interface HeroModel {
  root: THREE.Group;
  clips: string[];
  /** Switches to a clip by name, blending over a moment. */
  play(clip: string, fade?: number): void;
  update(dt: number): void;
}

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

let sharedClips: Promise<GLTF> | null = null;

const findExtra = (gltf: GLTF, key: string): number | undefined => {
  let found: number | undefined;
  gltf.scene.traverse((node) => {
    const value = (node.userData as Record<string, unknown>)[key];
    if (typeof value === 'number') found = value;
  });
  return found;
};

/** Two flat tones of light, for drawing a hero as a cel. */
const celRamp = ((): THREE.DataTexture => {
  const ramp = new THREE.DataTexture(new Uint8Array([150, 150, 255, 255]), 4, 1, THREE.RedFormat);
  ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
  ramp.needsUpdate = true;
  return ramp;
})();

/** `cel` draws the body in flat tones of light instead of smooth shading, to sit in a cel-shaded world. */
export const loadHero = async (classId: string, body: Body, detail: 'full' | 'light' = 'full', cel = false): Promise<HeroModel> => {
  const base = `${import.meta.env.BASE_URL}assets/heroes/`;
  sharedClips ??= loader.loadAsync(`${base}shared/anims.glb`);
  const [gltf, anims] = await Promise.all([loader.loadAsync(`${base}${classId}/${body}.glb`), sharedClips]);

  const root = gltf.scene;
  root.name = `hero:${classId}:${body}`;
  root.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    const light = mesh.name.endsWith('_lod1');
    mesh.visible = light === (detail === 'light');
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // Bones move the mesh well outside its resting bounds, so never cull it by them.
    mesh.frustumCulled = false;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (cel) {
      mesh.material = new THREE.MeshToonMaterial({ map: mat.map, gradientMap: celRamp });
      return;
    }
    // The texture carries the whole look. Plain, rough shading lets the world's light do the rest.
    mat.metalness = 0;
    mat.roughness = 0.82;
  });

  // Hip travel in the clips is for the reference body; rescale it for this one.
  const hip = findExtra(gltf, 'hip_height'), refHip = findExtra(anims, 'ref_hip_height');
  const stride = hip && refHip ? hip / refHip : 1;
  const mixer = new THREE.AnimationMixer(root);
  const actions = new Map<string, THREE.AnimationAction>();
  for (const source of anims.animations) {
    const clip = source.clone();
    for (const track of clip.tracks) {
      if (stride !== 1 && /^(pelvis|root)\.position$/.test(track.name)) {
        for (let i = 0; i < track.values.length; i++) track.values[i]! *= stride;
      }
    }
    actions.set(clip.name, mixer.clipAction(clip));
  }

  let current: THREE.AnimationAction | null = null;
  return {
    root,
    clips: [...actions.keys()],
    play(name, fade = 0.2) {
      const next = actions.get(name);
      if (!next || next === current) return;
      next.reset().fadeIn(current ? fade : 0).play();
      current?.fadeOut(fade);
      current = next;
    },
    update(dt) {
      mixer.update(dt);
    },
  };
};
