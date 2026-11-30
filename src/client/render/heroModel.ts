// Loads a hero's body and the animation clips every hero shares.
//
// Files follow the layout agreed with the hero art:
//   assets/heroes/<class>/<male|female>.glb   the body, with a lighter "_lod1" copy inside
//   assets/heroes/shared/anims.glb            the clips, on the same 23-bone skeleton
// Clips are recorded for a reference body, so hip travel is rescaled to each hero's own hip height.

import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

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
/** Body files already fetched, so every copy of a hero and their first-person arms share one download. */
const bodies = new Map<string, Promise<GLTF>>();

const base = (): string => `${import.meta.env.BASE_URL}assets/heroes/`;

/** The clips every hero shares, loaded once. */
export const loadClips = (): Promise<GLTF> => (sharedClips ??= loader.loadAsync(`${base()}shared/anims.glb`));

/** Loads any packed model from the assets folder: a weapon, a prop, a pair of arms. */
export const loadModel = async (path: string): Promise<THREE.Group> => (await loader.loadAsync(`${import.meta.env.BASE_URL}assets/${path}`)).scene;

/** Fetches a packed model once, however many copies of it are wanted. `path` is inside the assets folder. */
export const loadFile = (path: string): Promise<GLTF> => {
  const url = `${import.meta.env.BASE_URL}assets/${path}`;
  let file = bodies.get(url);
  if (!file) bodies.set(url, (file = loader.loadAsync(url)));
  return file;
};

const loadBody = (classId: string, body: Body): Promise<GLTF> => loadFile(`heroes/${classId}/${body}.glb`);

/** The painted sheet a hero's body wears. Their first-person arms wear the same one. */
export const loadSheet = async (classId: string, body: Body): Promise<THREE.Texture | null> => {
  let sheet: THREE.Texture | null = null;
  (await loadBody(classId, body)).scene.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh) sheet ??= (mesh.material as THREE.MeshStandardMaterial).map;
  });
  return sheet;
};

const ARM_TRACK = /^(clavicle|upperarm|lowerarm|hand)_[lr]\./;
/** A shared clip cut down to the arm bones, for a pair of first-person arms. */
export const loadArmClip = async (name: string): Promise<THREE.AnimationClip | null> => {
  const source = (await loadClips()).animations.find((clip) => clip.name === name);
  if (!source) return null;
  const clip = source.clone();
  clip.tracks = clip.tracks.filter((track) => ARM_TRACK.test(track.name));
  return clip;
};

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
  const [gltf, anims] = await Promise.all([loadBody(classId, body), loadClips()]);

  // A copy, so the same hero can stand in the world more than once.
  const root = cloneSkinned(gltf.scene) as THREE.Group;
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
