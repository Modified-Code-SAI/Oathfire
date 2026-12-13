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
import { again, shared } from '../again';
import { raiseAllClean } from './armRaise';
import { runAllBackward } from './backRun';
import { castAsBody } from './bodyShadow';
import { heroSurface } from './heroSurface';
import { fixAllJumpLegs } from './jumpLegs';
import { standAllTall } from './posture';
import { runAllSideways } from './sideRun';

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

/**
 * Body files already fetched, so every copy of a hero and their first-person arms share one download. One that
 * will not come is asked for again, and is not kept as a failure: the next match asks afresh (see again.ts).
 */
const bodies = new Map<string, Promise<GLTF>>();

/** Loads any packed model from the assets folder: a weapon, a prop, a pair of arms. */
export const loadModel = async (path: string): Promise<THREE.Group> => (await again(() => loader.loadAsync(`${import.meta.env.BASE_URL}assets/${path}`))).scene;

/**
 * A file, once made, lets go of what three's reader kept of it: the whole download and every piece unpacked from
 * it, which nothing reads again. Kept with the file, they came to about 16 MB in a match.
 */
const letGo = (gltf: GLTF): GLTF => {
  // Neither is in three's own description of its reader, though both are there (GLTFLoader.js).
  const reader = gltf.parser as unknown as { cache: { removeAll(): void }; extensions: { KHR_binary_glTF?: { body: ArrayBuffer | null } } };
  reader.cache.removeAll();
  if (reader.extensions.KHR_binary_glTF) reader.extensions.KHR_binary_glTF.body = null;
  return gltf;
};

/** Fetches a packed model once, however many copies of it are wanted. `path` is inside the assets folder. */
export const loadFile = (path: string): Promise<GLTF> => {
  const url = `${import.meta.env.BASE_URL}assets/${path}`;
  return shared(bodies, url, () => loader.loadAsync(url).then(letGo));
};

/**
 * A hero's hands with fingers, to wear in place of their body's own (handGraft.ts), or null where they will not
 * come: the body then keeps its own hands rather than wait or fail.
 */
export const loadHands = (classId: string, body: Body): Promise<GLTF | null> =>
  loadFile(`heroes/${classId}/hands_${body}.glb`).catch((error: unknown) => {
    console.warn(`Oathfire: the ${classId}'s hands did not load; the body keeps its own.`, error);
    return null;
  });

/** The clips every hero shares, loaded once, and straightened as they come (posture.ts). */
export const loadClips = (): Promise<GLTF> =>
  loadFile('heroes/shared/anims.glb').then(standAllTall).then(runAllSideways).then(runAllBackward).then(raiseAllClean).then(fixAllJumpLegs);

const loadBody = (classId: string, body: Body): Promise<GLTF> => loadFile(`heroes/${classId}/${body}.glb`);

/** Resolves a hero weapon GLB path to its gendered variant (e.g. `axe.glb` -> `axe_female.glb`) when a body is given. */
export const weaponFile = (basePath: string, body?: Body): string => {
  if (!body || !basePath.endsWith('.glb')) return basePath;
  if (basePath.endsWith(`_${body}.glb`)) return basePath;
  return `${basePath.slice(0, -4)}_${body}.glb`;
};

/** Loads a gendered weapon GLB when `body` is given, falling back cleanly to the ungendered path if unavailable. */
export const loadWeaponFile = (basePath: string, body?: Body): Promise<GLTF> => {
  const gendered = weaponFile(basePath, body);
  if (gendered === basePath) return loadFile(basePath);
  return loadFile(gendered).catch(() => loadFile(basePath));
};

/** Per-weapon visual scale override applied uniformly across third-person, first-person, and studio views. */
export const weaponScale = (file: string): number => (/heroes\/pyromancer\/staff(?:_(?:male|female))?\.glb$/i.test(file) ? 0.72 : 1);

/**
 * A weapon or shield from its file, ready to hang in a hand: placed so that its grip sits at the hand, `size` times
 * as large, casting a shadow, preserving embedded PBR/emissive maps or falling back to legacy matte hero surface.
 */
export const heldItem = async (file: string, size = 1, body?: Body): Promise<THREE.Object3D> => {
  const item = (await loadWeaponFile(file, body)).scene.clone(true);
  const grip = item.getObjectByName('grip');
  const scale = size * weaponScale(file);
  item.scale.multiplyScalar(scale);
  if (grip) item.position.copy(grip.position).multiplyScalar(-scale);
  item.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (hasPbrMaps(mat)) {
      sharpenMaps(mat);
    } else {
      mat.metalness = 0;
      mat.roughness = 0.7;
      // The same surface as the body that carries it: its engraving read in the light, its black paint showing its shape.
      heroSurface(mat);
    }
  });
  return item;
};

/**
 * Hip travel in the clips is for the reference body. This rescales it in `clip` for a body whose hips stand
 * `stride` times as high, so that its feet cover the ground they seem to.
 */
export const scaleHipTravel = (clip: THREE.AnimationClip, stride: number): void => {
  if (stride === 1) return;
  for (const track of clip.tracks) {
    if (/^(pelvis|root)\.position$/.test(track.name)) for (let i = 0; i < track.values.length; i++) track.values[i]! *= stride;
  }
};

/** True when a material carries embedded PBR maps (normal, metallic, or roughness) rather than a single painted sheet. */
export const hasPbrMaps = (mat: THREE.MeshStandardMaterial): boolean =>
  Boolean(mat.normalMap || mat.metalnessMap || mat.roughnessMap);

/** Raises anisotropic filtering on every texture map a material carries so grazing surfaces stay crisp. */
export const sharpenMaps = (mat: THREE.MeshStandardMaterial, anisotropy = 16): void => {
  for (const map of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.aoMap, mat.emissiveMap]) {
    if (map) map.anisotropy = anisotropy;
  }
};

/** True when any mesh in `root` carries embedded PBR maps. */
export const bodyHasPbrMaps = (root: THREE.Object3D): boolean => {
  let found = false;
  root.traverse((node) => {
    if (found) return;
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (mat && hasPbrMaps(mat as THREE.MeshStandardMaterial)) {
        found = true;
        return;
      }
    }
  });
  return found;
};

/** A number a model file carries with it under `key` (its hip height, its run speed), if it has one. */
export const findExtra = (gltf: GLTF, key: string): number | undefined => {
  let found: number | undefined;
  gltf.scene.traverse((node) => {
    const value = (node.userData as Record<string, unknown>)[key];
    if (typeof value === 'number') found = value;
  });
  return found;
};

export const loadHero = async (classId: string, body: Body, detail: 'full' | 'light' = 'full'): Promise<HeroModel> => {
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
    castAsBody(mesh);
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (hasPbrMaps(mat)) {
      sharpenMaps(mat);
    } else {
      // The texture carries the whole look. Plain, rough shading lets the world's light do the rest.
      mat.metalness = 0;
      mat.roughness = 0.82;
      heroSurface(mat);
    }
  });

  // Hip travel in the clips is for the reference body; rescale it for this one.
  const hip = findExtra(gltf, 'hip_height'), refHip = findExtra(anims, 'ref_hip_height');
  const stride = hip && refHip ? hip / refHip : 1;
  const mixer = new THREE.AnimationMixer(root);
  const actions = new Map<string, THREE.AnimationAction>();
  for (const source of anims.animations) {
    const clip = source.clone();
    scaleHipTravel(clip, stride);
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
