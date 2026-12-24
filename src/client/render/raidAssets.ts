// Mode-lazy 3D asset loader and articulated PBR procedural fallback rigs for
// Oathfire's Siege of the Ashen Crown (Raid / Crownfall) and Ember Surge Shrines.
//
// Title-boot and standard PvP arenas NEVER fetch anything under `assets/raid/`.
// Both `DRACOLoader` and `GLTFLoader` are instantiated lazily on the first Raid
// or Codex asset request and cached for subsequent spawns. When a Colab `.glb`
// is not yet pulled (or unavailable offline), a multi-part sculpted PBR rig
// with Oathfire's Fresnel silhouette rim, contact shadow, and articulated joints
// stands in seamlessly.

import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { castAsBody } from './bodyShadow';
import { hasPbrMaps, sharpenMaps } from './heroModel';
import { Skin } from './rig';

export type RaidAssetKind =
  | 'ashenSovereign'
  | 'cinderThrall'
  | 'ashguardBulwark'
  | 'pyreWarden'
  | 'oathHound'
  | 'emberShrine';

export type RaidAssetSource = 'glb' | 'procedural';

export interface RaidAssetSpec {
  readonly id: string;
  readonly kind: RaidAssetKind;
  readonly displayName: string;
  readonly colabBasename: string;
  readonly assetType: 'creature' | 'character' | 'prop';
  readonly riggingBackend: 'unirig' | 'mia' | 'static';
  readonly expectedRigged: boolean;
  readonly targetTris: number;
  readonly targetHeight: number;
  readonly maxBytes: number;
  readonly publicUrl: string;
}

/**
 * Authoritative client registry matching `tools/colab/manifest.json`.
 * All paths remain relative so builds work under `./` and GitHub Pages subpaths.
 */
export const RAID_ASSET_MANIFEST: Readonly<Record<RaidAssetKind, RaidAssetSpec>> = {
  ashenSovereign: {
    id: 'ashen_sovereign',
    kind: 'ashenSovereign',
    displayName: 'Malrik, The Ashen Sovereign',
    colabBasename: 'creature_ashen_sovereign',
    assetType: 'creature',
    riggingBackend: 'unirig',
    expectedRigged: true,
    targetTris: 28000,
    targetHeight: 4.4,
    maxBytes: 8_388_608,
    publicUrl: 'assets/raid/ashen_sovereign.glb',
  },
  cinderThrall: {
    id: 'cinder_thrall',
    kind: 'cinderThrall',
    displayName: 'Cinder Thrall',
    colabBasename: 'creature_cinder_thrall',
    assetType: 'creature',
    riggingBackend: 'unirig',
    expectedRigged: true,
    targetTris: 12000,
    targetHeight: 1.65,
    maxBytes: 2_097_152,
    publicUrl: 'assets/raid/cinder_thrall.glb',
  },
  ashguardBulwark: {
    id: 'ashguard_bulwark',
    kind: 'ashguardBulwark',
    displayName: 'Ashguard Bulwark',
    colabBasename: 'char_ashguard_bulwark',
    assetType: 'character',
    riggingBackend: 'mia',
    expectedRigged: true,
    targetTris: 15000,
    targetHeight: 2.15,
    maxBytes: 2_621_440,
    publicUrl: 'assets/raid/ashguard_bulwark.glb',
  },
  pyreWarden: {
    id: 'pyre_warden',
    kind: 'pyreWarden',
    displayName: 'Pyre Warden',
    colabBasename: 'char_pyre_warden',
    assetType: 'character',
    riggingBackend: 'mia',
    expectedRigged: true,
    targetTris: 15000,
    targetHeight: 1.95,
    maxBytes: 2_621_440,
    publicUrl: 'assets/raid/pyre_warden.glb',
  },
  oathHound: {
    id: 'oath_hound',
    kind: 'oathHound',
    displayName: 'Oath Hound',
    colabBasename: 'creature_oath_hound',
    assetType: 'creature',
    riggingBackend: 'unirig',
    expectedRigged: true,
    targetTris: 14000,
    targetHeight: 1.15,
    maxBytes: 2_097_152,
    publicUrl: 'assets/raid/oath_hound.glb',
  },
  emberShrine: {
    id: 'ember_shrine',
    kind: 'emberShrine',
    displayName: 'Ember Surge Shrine',
    colabBasename: 'prop_ember_shrine',
    assetType: 'prop',
    riggingBackend: 'static',
    expectedRigged: false,
    targetTris: 9000,
    targetHeight: 3.2,
    maxBytes: 1_887_437,
    publicUrl: 'assets/raid/ember_shrine.glb',
  },
};

export const RAID_ASSET_KINDS: readonly RaidAssetKind[] = Object.keys(RAID_ASSET_MANIFEST) as RaidAssetKind[];

/** Articulated joint handles exposed uniformly on procedural rigs (and discovered on GLBs when present). */
export interface RaidRigParts {
  root: THREE.Group;
  bodyPivot: THREE.Object3D;
  headPivot?: THREE.Object3D;
  crownPivot?: THREE.Object3D;
  armLeft?: THREE.Object3D;
  armRight?: THREE.Object3D;
  weaponPivot?: THREE.Object3D;
  shieldPivot?: THREE.Object3D;
  legLeft?: THREE.Object3D;
  legRight?: THREE.Object3D;
  hindLegLeft?: THREE.Object3D;
  hindLegRight?: THREE.Object3D;
  tailPivot?: THREE.Object3D;
  weakpointCore?: THREE.Mesh;
  weakpointHalo?: THREE.Mesh;
  auraNodes: THREE.Mesh[];
  emissiveMaterials: THREE.MeshStandardMaterial[];
  contactShadow: THREE.Mesh;
  skin: Skin;
}

export interface RaidInstanceOptions {
  /** Silhouette Fresnel rim color (defaults to Oathfire warm ember-foe tone). */
  rimColor?: THREE.ColorRepresentation;
  /** Silhouette Fresnel rim intensity (0 disables rim). */
  rimStrength?: number;
  /** Fraction of rim kept close to camera (`0..1`). */
  rimNear?: number;
}

export interface RaidRigInstance {
  readonly kind: RaidAssetKind;
  readonly source: RaidAssetSource;
  readonly root: THREE.Group;
  readonly parts: RaidRigParts;
  readonly mixer: THREE.AnimationMixer | null;
  readonly clips: readonly THREE.AnimationClip[];
  readonly skin: Skin;
  readonly height: number;
  dispose(): void;
}

export interface LoadedRaidAsset {
  readonly kind: RaidAssetKind;
  readonly spec: RaidAssetSpec;
  readonly source: RaidAssetSource;
  readonly template: THREE.Group;
  readonly clips: readonly THREE.AnimationClip[];
  createInstance(options?: RaidInstanceOptions): RaidRigInstance;
}

export type RaidGltfFetcher = (url: string) => Promise<GLTF>;

const baseUrl = (): string => {
  const raw = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
  return raw.endsWith('/') ? raw : `${raw}/`;
};

/** Resolves the lazy URL for a Raid GLB (`./assets/raid/<id>.glb` in built game). */
export const raidAssetUrl = (kind: RaidAssetKind, base = baseUrl()): string => {
  const prefix = base.endsWith('/') ? base : `${base}/`;
  return `${prefix}${RAID_ASSET_MANIFEST[kind].publicUrl}`;
};

// Lazy loader singletons — intentionally null until `loadRaidAsset()` is first called.
let gltfLoader: GLTFLoader | null = null;
let dracoLoader: DRACOLoader | null = null;
let dracoDecoderPath: string | null = null;
let customFetcher: RaidGltfFetcher | null = null;

const cache = new Map<RaidAssetKind, Promise<LoadedRaidAsset>>();
const settledCache = new Map<RaidAssetKind, LoadedRaidAsset>();

/** Overrides the Draco decoder path (`three/examples/jsm/libs/draco/gltf/`). */
export const setRaidDracoDecoderPath = (path: string): void => {
  dracoDecoderPath = path.endsWith('/') ? path : `${path}/`;
  if (dracoLoader) dracoLoader.setDecoderPath(dracoDecoderPath);
};

/** Test / custom-host hook to supply or mock GLTF loading without touching network or WebGL. */
export const setRaidGltfLoaderOverride = (fetcher: RaidGltfFetcher | null): void => {
  customFetcher = fetcher;
};

/** True when the lazy loader has been initialized (used in tests to verify zero title-boot work). */
export const isRaidLoaderInitialized = (): boolean => gltfLoader !== null || dracoLoader !== null;

/** True when `kind` already has an in-flight or settled cache entry. */
export const isRaidAssetCached = (kind: RaidAssetKind): boolean => cache.has(kind);

/** Returns a synchronously cached loaded asset if already resolved, else `null`. */
export const getCachedRaidAsset = (kind: RaidAssetKind): LoadedRaidAsset | null => settledCache.get(kind) ?? null;

const ensureLoaders = (): GLTFLoader => {
  if (!dracoLoader) {
    dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath(dracoDecoderPath ?? `${baseUrl()}draco/`);
  }
  if (!gltfLoader) {
    gltfLoader = new GLTFLoader();
    gltfLoader.setDRACOLoader(dracoLoader);
    gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  return gltfLoader;
};

/** Releases Three.js GLTFLoader parser buffers after unpacking (matches `heroModel.ts`). */
const releaseParserBuffers = (gltf: GLTF): GLTF => {
  const parser = gltf.parser as unknown as
    | { cache?: { removeAll?: () => void }; extensions?: { KHR_binary_glTF?: { body: ArrayBuffer | null } } }
    | undefined;
  parser?.cache?.removeAll?.();
  if (parser?.extensions?.KHR_binary_glTF) parser.extensions.KHR_binary_glTF.body = null;
  return gltf;
};

/** Disposes geometries and materials owned by a cached template hierarchy. */
const disposeObjectTree = (root: THREE.Object3D): void => {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry) geometries.add(mesh.geometry);
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (mat) materials.add(mat);
    }
  });
  for (const g of geometries) g.dispose();
  for (const m of materials) m.dispose();
};

/** Clears cached Raid assets and releases Draco decoder workers cleanly. */
export const clearRaidAssetCache = (): void => {
  for (const entry of settledCache.values()) {
    disposeObjectTree(entry.template);
  }
  settledCache.clear();
  cache.clear();
  if (dracoLoader) {
    dracoLoader.dispose();
    dracoLoader = null;
  }
  gltfLoader = null;
};

// ---------------------------------------------------------------------------
// High-Craft Oathfire PBR Procedural Fallback Rigs
// ---------------------------------------------------------------------------

interface RigBuilderCtx {
  skin: Skin;
  ownedGeometries: THREE.BufferGeometry[];
  ownedMaterials: THREE.Material[];
  emissiveMaterials: THREE.MeshStandardMaterial[];
  auraNodes: THREE.Mesh[];
}

const createContactShadow = (ctx: RigBuilderCtx, radiusX: number, radiusZ = radiusX, darkness = 0.56): THREE.Mesh => {
  const geo = new THREE.PlaneGeometry(radiusX * 2, radiusZ * 2);
  geo.rotateX(-Math.PI / 2);
  ctx.ownedGeometries.push(geo);

  const mat = new THREE.ShaderMaterial({
    uniforms: { uDarkness: { value: darkness } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uDarkness;
      varying vec2 vUv;
      void main() {
        float r2 = dot(vUv, vUv);
        if (r2 >= 1.0) discard;
        float a = pow(max(0.0, 1.0 - r2), 1.65) * uDarkness;
        gl_FragColor = vec4(0.0, 0.0, 0.0, a);
      }`,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  ctx.ownedMaterials.push(mat);

  const disc = new THREE.Mesh(geo, mat);
  disc.name = 'contact_shadow';
  disc.position.y = 0.03;
  disc.renderOrder = 1;
  disc.castShadow = false;
  disc.receiveShadow = false;
  return disc;
};

interface Palette {
  obsidian: THREE.MeshStandardMaterial;
  slate: THREE.MeshStandardMaterial;
  bronze: THREE.MeshStandardMaterial;
  darkBronze: THREE.MeshStandardMaterial;
  cloth: THREE.MeshStandardMaterial;
  emberCore: THREE.MeshStandardMaterial;
  emberRune: THREE.MeshStandardMaterial;
}

const createOathfirePalette = (ctx: RigBuilderCtx): Palette => {
  const make = (params: THREE.MeshStandardMaterialParameters, trackEmissive = false): THREE.MeshStandardMaterial => {
    const base = new THREE.MeshStandardMaterial(params);
    const worn = ctx.skin.wear(base);
    // `Skin.wear()` clones the source material; dispose the temporary prototype immediately.
    base.dispose();
    // Preserve sculpted PBR metalness/roughness on procedural meshes without texture maps.
    worn.metalness = params.metalness ?? 0.35;
    worn.roughness = params.roughness ?? 0.55;
    if (params.emissive !== undefined) worn.emissive.set(params.emissive);
    if (params.emissiveIntensity !== undefined) worn.emissiveIntensity = params.emissiveIntensity;
    if (params.flatShading !== undefined) worn.flatShading = params.flatShading;
    if (trackEmissive) ctx.emissiveMaterials.push(worn);
    return worn;
  };

  return {
    obsidian: make({ color: 0x262936, metalness: 0.66, roughness: 0.34, flatShading: false }),
    slate: make({ color: 0x191b23, metalness: 0.28, roughness: 0.64, flatShading: false }),
    bronze: make({ color: 0xd0a04e, metalness: 0.88, roughness: 0.24, flatShading: false }),
    darkBronze: make({ color: 0x86622f, metalness: 0.8, roughness: 0.34, flatShading: false }),
    cloth: make({ color: 0x561d1c, metalness: 0.08, roughness: 0.8 }),
    emberCore: make({ color: 0xff9434, emissive: 0xff6216, emissiveIntensity: 1.65, metalness: 0.12, roughness: 0.22 }, true),
    emberRune: make({ color: 0xffad44, emissive: 0xff701c, emissiveIntensity: 1.05, metalness: 0.25, roughness: 0.28 }, true),
  };
};

const addMesh = (
  ctx: RigBuilderCtx,
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  name: string,
  pos: readonly [number, number, number] = [0, 0, 0],
  rot: readonly [number, number, number] = [0, 0, 0],
  scale: readonly [number, number, number] = [1, 1, 1],
  aura = false,
): THREE.Mesh => {
  ctx.ownedGeometries.push(geometry);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.position.set(pos[0], pos[1], pos[2]);
  mesh.rotation.set(rot[0], rot[1], rot[2]);
  mesh.scale.set(scale[0], scale[1], scale[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  if (aura) ctx.auraNodes.push(mesh);
  return mesh;
};

/** Builds a beveled hexagonal armor breastplate / shield slab via ExtrudeGeometry. */
const hexPlateGeometry = (width: number, height: number, depth: number): THREE.ExtrudeGeometry => {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(0, hh);
  shape.lineTo(hw, hh * 0.52);
  shape.lineTo(hw * 0.86, -hh * 0.58);
  shape.lineTo(0, -hh);
  shape.lineTo(-hw * 0.86, -hh * 0.58);
  shape.lineTo(-hw, hh * 0.52);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: Math.min(width, height) * 0.08,
    bevelSize: Math.min(width, height) * 0.06,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
};

/**
 * 1. Malrik, The Ashen Sovereign (4.40 m tall raid colossus).
 * Faceted obsidian cathedral armor, gilded filigree pauldrons, recessed furnace weakpoint,
 * 9-spike sun-eclipse crown, and a 3.4 m runed obsidian greatsword.
 */
const buildAshenSovereignRig = (ctx: RigBuilderCtx): RaidRigParts => {
  const p = createOathfirePalette(ctx);
  const root = new THREE.Group();
  root.name = 'raid_ashen_sovereign';

  const contactShadow = createContactShadow(ctx, 1.55, 1.55, 0.64);
  root.add(contactShadow);

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'body_pivot';
  bodyPivot.position.set(0, 1.85, 0);
  root.add(bodyPivot);

  // Pelvis & split cathedral tassets (smooth 14-seg gothic waist + glowing furnace belt clasp)
  addMesh(ctx, bodyPivot, new THREE.CylinderGeometry(0.56, 0.48, 0.42, 14), p.obsidian, 'pelvis', [0, 0, 0]);
  addMesh(ctx, bodyPivot, new THREE.TorusGeometry(0.56, 0.065, 10, 24), p.bronze, 'belt_filigree', [0, 0.12, 0], [Math.PI / 2, 0, 0]);
  addMesh(ctx, bodyPivot, new THREE.OctahedronGeometry(0.18, 0), p.emberCore, 'belt_buckle', [0, 0.12, 0.56], [0, 0, Math.PI / 4], [1, 1.25, 0.52], true);
  for (const side of [-1, 1] as const) {
    addMesh(ctx, bodyPivot, hexPlateGeometry(0.48, 0.82, 0.09), p.obsidian, `tasset_${side}`, [side * 0.58, -0.34, 0.08], [0.1, side * 0.25, side * -0.18]);
    addMesh(ctx, bodyPivot, hexPlateGeometry(0.52, 0.14, 0.11), p.bronze, `tasset_trim_${side}`, [side * 0.6, -0.66, 0.12], [0.1, side * 0.25, side * -0.18]);
  }
  addMesh(ctx, bodyPivot, hexPlateGeometry(0.4, 0.72, 0.07), p.cloth, 'front_tabard', [0, -0.36, 0.42], [0.08, 0, 0]);
  addMesh(ctx, bodyPivot, new THREE.BoxGeometry(0.065, 0.56, 0.085), p.bronze, 'front_tabard_stripe', [0, -0.36, 0.44], [0.08, 0, 0]);

  // Articulated colossal legs grounded precisely to y = 0 (smooth 14-seg gothic cathedral greaves + thigh cuisses)
  const makeLeg = (side: -1 | 1): THREE.Group => {
    const leg = new THREE.Group();
    leg.name = side < 0 ? 'leg_left' : 'leg_right';
    leg.position.set(side * 0.44, -0.12, 0);
    bodyPivot.add(leg);
    addMesh(ctx, leg, new THREE.CylinderGeometry(0.28, 0.23, 0.82, 14), p.obsidian, 'thigh', [0, -0.44, 0]);
    addMesh(ctx, leg, hexPlateGeometry(0.36, 0.52, 0.09), p.obsidian, 'thigh_cuisse', [0, -0.42, 0.22], [0.06, 0, 0]);
    addMesh(ctx, leg, new THREE.BoxGeometry(0.05, 0.44, 0.06), p.bronze, 'thigh_ridge', [0, -0.42, 0.27], [0.06, 0, 0]);
    addMesh(ctx, leg, new THREE.SphereGeometry(0.22, 10, 8), p.darkBronze, 'knee_joint', [0, -0.84, 0.04]);
    addMesh(ctx, leg, hexPlateGeometry(0.38, 0.38, 0.14), p.bronze, 'knee_guard', [0, -0.84, 0.25], [0.15, 0, 0]);
    addMesh(ctx, leg, new THREE.ConeGeometry(0.08, 0.24, 6), p.bronze, 'knee_spur', [0, -0.82, 0.38], [Math.PI / 2 - 0.15, 0, 0]);
    addMesh(ctx, leg, new THREE.CylinderGeometry(0.24, 0.27, 0.76, 14), p.obsidian, 'greave', [0, -1.24, -0.02]);
    addMesh(ctx, leg, new THREE.BoxGeometry(0.042, 0.52, 0.05), p.emberRune, 'greave_seam', [0, -1.22, 0.24], [0, 0, 0], [1, 1, 1], true);
    // Grounded sculpted sabaton boot bottom sits at y = 1.85 - 0.12 - 1.73 = 0.0
    addMesh(ctx, leg, new THREE.BoxGeometry(0.38, 0.22, 0.64), p.obsidian, 'sabaton', [0, -1.62, 0.12]);
    addMesh(ctx, leg, new THREE.ConeGeometry(0.2, 0.28, 10), p.bronze, 'sabaton_toe', [0, -1.63, 0.48], [Math.PI / 2, 0, 0]);
    addMesh(ctx, leg, new THREE.BoxGeometry(0.4, 0.08, 0.68), p.bronze, 'sabaton_trim', [0, -1.69, 0.13]);
    return leg;
  };
  const legLeft = makeLeg(-1);
  const legRight = makeLeg(1);

  // Cathedral chestplate + high gilded collar + recessed weakpoint furnace core
  addMesh(ctx, bodyPivot, new THREE.CylinderGeometry(0.88, 0.54, 1.2, 16), p.obsidian, 'torso_core', [0, 0.78, 0]);
  addMesh(ctx, bodyPivot, hexPlateGeometry(1.48, 1.08, 0.24), p.obsidian, 'breastplate', [0, 0.88, 0.42]);
  addMesh(ctx, bodyPivot, new THREE.TorusGeometry(0.76, 0.095, 10, 24), p.bronze, 'gorget_collar', [0, 1.4, 0.06], [Math.PI / 2 + 0.18, 0, 0]);
  // Sculpted gilded chest ribs fanning out from the central furnace
  for (const side of [-1, 1] as const) {
    addMesh(ctx, bodyPivot, new THREE.BoxGeometry(0.38, 0.065, 0.12), p.bronze, `chest_rib_hi_${side}`, [side * 0.44, 1.12, 0.52], [0, side * -0.24, side * 0.28]);
    addMesh(ctx, bodyPivot, new THREE.BoxGeometry(0.34, 0.06, 0.12), p.bronze, `chest_rib_lo_${side}`, [side * 0.42, 0.72, 0.52], [0, side * -0.22, side * -0.22]);
  }

  const weakpointCore = addMesh(
    ctx,
    bodyPivot,
    new THREE.OctahedronGeometry(0.27, 1),
    p.emberCore,
    'weakpoint_core',
    [0, 0.86, 0.67],
    [0, 0, 0],
    [0.9, 1.18, 0.5],
    true,
  );
  // Sculpted obsidian furnace collar + gothic cathedral bronze mullions cleanly proud of the breastplate (zero Z-clip!)
  addMesh(ctx, bodyPivot, new THREE.TorusGeometry(0.34, 0.046, 10, 24), p.bronze, 'furnace_bezel', [0, 0.86, 0.68]);
  for (const offset of [-0.14, 0, 0.14]) {
    addMesh(ctx, bodyPivot, new THREE.BoxGeometry(0.046, 0.58, 0.08), p.obsidian, 'furnace_rib', [offset, 0.86, 0.72]);
  }
  const weakpointHalo = addMesh(
    ctx,
    bodyPivot,
    new THREE.TorusGeometry(0.37, 0.022, 8, 28),
    p.emberRune,
    'weakpoint_halo',
    [0, 0.86, 0.74],
    [0, 0, 0],
    [1, 1, 1],
    true,
  );

  // Elevated Magma Back Vents & Twin Obsidian Cathedral Wing-Spires (heroic 360° silhouette from front & rear)
  for (const side of [-1, 1] as const) {
    addMesh(ctx, bodyPivot, new THREE.CylinderGeometry(0.14, 0.22, 0.88, 12), p.darkBronze, `back_flue_${side}`, [side * 0.44, 1.38, -0.54], [-0.32, 0, side * -0.22]);
    addMesh(ctx, bodyPivot, new THREE.TorusGeometry(0.16, 0.04, 8, 18), p.bronze, `back_flue_rim_${side}`, [side * 0.52, 1.8, -0.68], [Math.PI / 2 - 0.32, side * 0.22, 0]);
    addMesh(ctx, bodyPivot, new THREE.ConeGeometry(0.14, 0.44, 10), p.emberCore, `back_vent_${side}`, [side * 0.56, 1.98, -0.74], [-0.32, 0, side * -0.22], [1, 1, 1], true);
    // Sweeping Gothic Obsidian Wing-Spires framing Malrik's shoulders & eclipse crown
    addMesh(ctx, bodyPivot, hexPlateGeometry(0.46, 1.38, 0.07), p.obsidian, `wing_spire_${side}`, [side * 0.82, 1.88, -0.44], [-0.26, side * 0.36, side * -0.46]);
    addMesh(ctx, bodyPivot, new THREE.BoxGeometry(0.07, 1.24, 0.09), p.emberRune, `wing_spire_vein_${side}`, [side * 0.88, 1.92, -0.44], [-0.26, side * 0.36, side * -0.46], [1, 1, 1], true);
  }

  // Smooth 14-seg Sovereign Cathedral Greathelm & Double-Ringed Sun-Eclipse Crown (top reaches ~4.40 m)
  const headPivot = new THREE.Group();
  headPivot.name = 'head_pivot';
  headPivot.position.set(0, 1.56, 0.04);
  bodyPivot.add(headPivot);

  addMesh(ctx, headPivot, new THREE.CylinderGeometry(0.28, 0.34, 0.56, 14), p.obsidian, 'greathelm', [0, 0.28, 0]);
  addMesh(ctx, headPivot, new THREE.SphereGeometry(0.29, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), p.bronze, 'greathelm_dome', [0, 0.52, 0]);
  addMesh(ctx, headPivot, hexPlateGeometry(0.46, 0.5, 0.16), p.obsidian, 'visor_plate', [0, 0.28, 0.24]);
  addMesh(ctx, headPivot, new THREE.BoxGeometry(0.065, 0.54, 0.14), p.bronze, 'helm_crest', [0, 0.36, 0.28]);
  addMesh(ctx, headPivot, new THREE.BoxGeometry(0.34, 0.065, 0.06), p.emberCore, 'visor_eyes', [0, 0.32, 0.35], [0, 0, 0], [1, 1, 1], true);
  for (const side of [-1, 1] as const) {
    addMesh(ctx, headPivot, new THREE.ConeGeometry(0.075, 0.44, 8), p.bronze, `helm_horn_${side}`, [side * 0.32, 0.46, 0.06], [0.22, 0, side * -0.58]);
  }

  const crownPivot = new THREE.Group();
  crownPivot.name = 'crown_pivot';
  crownPivot.position.set(0, 0.58, -0.14);
  headPivot.add(crownPivot);

  addMesh(ctx, crownPivot, new THREE.TorusGeometry(0.48, 0.052, 10, 28), p.bronze, 'eclipse_ring', [0, 0.18, 0]);
  addMesh(ctx, crownPivot, new THREE.TorusGeometry(0.56, 0.022, 8, 28), p.emberRune, 'eclipse_corona', [0, 0.18, -0.02], [0, 0, 0], [1, 1, 1], true);
  addMesh(ctx, crownPivot, new THREE.OctahedronGeometry(0.11, 1), p.emberCore, 'eclipse_apex_orb', [0, 0.74, 0], [0, 0, 0], [0.85, 1.28, 0.85], true);
  const spikeCount = 9;
  for (let i = 0; i < spikeCount; i++) {
    const a = -Math.PI * 0.62 + (i / (spikeCount - 1)) * Math.PI * 1.24;
    const isApex = i === 4;
    const len = isApex ? 0.44 : i % 2 === 0 ? 0.34 : 0.22;
    const r = 0.52 + len * 0.42;
    addMesh(
      ctx,
      crownPivot,
      new THREE.ConeGeometry(isApex ? 0.072 : 0.048, len, 6),
      i % 2 === 0 ? p.bronze : p.emberCore,
      `crown_spike_${i}`,
      [Math.sin(a) * r, 0.18 + Math.cos(a) * r, 0],
      [0, 0, -a],
      [1, 1, 1],
      i % 2 !== 0,
    );
  }

  // Arms + triple-layered smooth cathedral pauldrons + sculpted gauntlets
  const buildArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.name = side < 0 ? 'arm_left' : 'arm_right';
    arm.position.set(side * 1.06, 1.28, 0);
    bodyPivot.add(arm);

    addMesh(ctx, arm, new THREE.SphereGeometry(0.46, 16, 12), p.obsidian, 'pauldron_base', [side * 0.12, 0.12, 0], [0, 0, side * -0.25], [1.22, 0.9, 1.08]);
    addMesh(ctx, arm, new THREE.TorusGeometry(0.44, 0.055, 10, 22), p.bronze, 'pauldron_rim', [side * 0.12, -0.02, 0], [Math.PI / 2, side * 0.25, 0]);
    addMesh(ctx, arm, new THREE.ConeGeometry(0.32, 0.58, 10), p.bronze, 'pauldron_crest', [side * 0.2, 0.42, 0], [0, 0, side * -0.38]);
    addMesh(ctx, arm, new THREE.OctahedronGeometry(0.11, 0), p.emberCore, 'pauldron_gem', [side * 0.56, 0.14, 0.06], [0, 0, 0], [0.55, 1.15, 0.85], true);
    addMesh(ctx, arm, new THREE.CylinderGeometry(0.24, 0.2, 0.72, 14), p.obsidian, 'upper_arm', [side * 0.14, -0.38, 0]);
    addMesh(ctx, arm, new THREE.SphereGeometry(0.21, 10, 8), p.darkBronze, 'elbow_couter', [side * 0.15, -0.72, -0.04]);
    addMesh(ctx, arm, new THREE.ConeGeometry(0.08, 0.24, 6), p.bronze, 'elbow_spur', [side * 0.24, -0.72, -0.22], [-Math.PI / 2, 0, side * -0.35]);
    addMesh(ctx, arm, new THREE.CylinderGeometry(0.21, 0.25, 0.74, 14), p.obsidian, 'forearm', [side * 0.16, -1.04, 0.08], [-0.14, 0, 0]);
    addMesh(ctx, arm, new THREE.TorusGeometry(0.25, 0.04, 8, 18), p.bronze, 'wrist_cuff', [side * 0.16, -1.32, 0.12], [Math.PI / 2 - 0.14, 0, 0]);
    addMesh(ctx, arm, new THREE.BoxGeometry(0.05, 0.48, 0.05), p.emberRune, 'vambrace_rune', [side * 0.28, -1.04, 0.2], [-0.14, 0, 0], [1, 1, 1], true);
    addMesh(ctx, arm, new THREE.SphereGeometry(0.2, 12, 10), p.darkBronze, 'gauntlet', [side * 0.16, -1.48, 0.14], [0, 0, 0], [1.05, 1.0, 1.12]);
    return arm;
  };

  const armLeft = buildArm(-1);
  const armRight = buildArm(1);

  // Left-arm Ashen Sovereign Cathedral Tower Aegis with sculpted bronze cross-ribs, battlements & recessed core
  const shieldPivot = new THREE.Group();
  shieldPivot.name = 'shield_pivot';
  shieldPivot.position.set(-0.32, -1.04, 0.18);
  shieldPivot.rotation.set(0.08, -0.38, 0.12);
  armLeft.add(shieldPivot);
  addMesh(ctx, shieldPivot, hexPlateGeometry(0.96, 1.44, 0.12), p.obsidian, 'sovereign_aegis', [0, 0, 0]);
  addMesh(ctx, shieldPivot, hexPlateGeometry(0.8, 1.24, 0.05), p.bronze, 'sovereign_aegis_trim', [0, 0, 0.068]);
  addMesh(ctx, shieldPivot, hexPlateGeometry(0.68, 1.1, 0.045), p.obsidian, 'sovereign_aegis_field', [0, 0, 0.088]);
  addMesh(ctx, shieldPivot, new THREE.BoxGeometry(0.09, 1.24, 0.06), p.bronze, 'aegis_cross_v', [0, 0, 0.148]);
  addMesh(ctx, shieldPivot, new THREE.BoxGeometry(0.76, 0.09, 0.06), p.bronze, 'aegis_cross_h', [0, 0.12, 0.148]);
  addMesh(ctx, shieldPivot, new THREE.TorusGeometry(0.2, 0.036, 8, 20), p.bronze, 'aegis_boss_ring', [0, 0.12, 0.168]);
  addMesh(ctx, shieldPivot, new THREE.OctahedronGeometry(0.14, 1), p.emberCore, 'sovereign_aegis_core', [0, 0.12, 0.185], [0, 0, 0], [0.85, 1.2, 0.45], true);
  for (const s of [-1, 1] as const) {
    addMesh(ctx, shieldPivot, new THREE.ConeGeometry(0.06, 0.24, 6), p.bronze, `aegis_horn_${s}`, [s * 0.34, 0.72, 0.02], [0, 0, s * -0.22]);
  }

  // Massive 3.4m Runed Obsidian Embercleaver Greatsword in right hand
  const weaponPivot = new THREE.Group();
  weaponPivot.name = 'greatsword_pivot';
  weaponPivot.position.set(0.16, -1.52, 0.22);
  weaponPivot.rotation.set(Math.PI * 0.42, 0, -0.08);
  armRight.add(weaponPivot);

  addMesh(ctx, weaponPivot, new THREE.CylinderGeometry(0.055, 0.065, 0.78, 10), p.slate, 'sword_grip', [0, -0.24, 0]);
  addMesh(ctx, weaponPivot, new THREE.OctahedronGeometry(0.14, 0), p.bronze, 'sword_pommel', [0, -0.68, 0]);
  addMesh(ctx, weaponPivot, hexPlateGeometry(1.06, 0.22, 0.18), p.bronze, 'sword_crossguard', [0, 0.16, 0]);
  for (const s of [-1, 1] as const) {
    addMesh(ctx, weaponPivot, new THREE.ConeGeometry(0.08, 0.42, 6), p.bronze, `guard_horn_${s}`, [s * 0.58, 0.26, 0], [0, 0, s * -0.58]);
    addMesh(ctx, weaponPivot, new THREE.ConeGeometry(0.09, 0.48, 4), p.obsidian, `blade_barb_${s}`, [s * 0.24, 0.74, 0], [0, 0, s * -0.35]);
  }
  addMesh(ctx, weaponPivot, new THREE.OctahedronGeometry(0.16, 0), p.emberCore, 'sword_heart', [0, 0.16, 0.1], [0, 0, 0], [1, 1.1, 0.6], true);
  // Sculpted diamond-beveled obsidian greatsword blade + blazing molten fuller vein
  addMesh(ctx, weaponPivot, hexPlateGeometry(0.42, 2.38, 0.09), p.obsidian, 'sword_blade', [0, 1.4, 0]);
  addMesh(ctx, weaponPivot, new THREE.ConeGeometry(0.24, 0.62, 4), p.obsidian, 'sword_tip', [0, 2.86, 0], [0, Math.PI / 4, 0], [1, 1, 0.36]);
  addMesh(ctx, weaponPivot, new THREE.BoxGeometry(0.09, 2.22, 0.115), p.emberCore, 'sword_ember_vein', [0, 1.4, 0], [0, 0, 0], [1, 1, 1], true);

  // Regal Tapered Sovereign Mantle with Glowing Spine Sigil & Gilded Mantle Clasps (zero flat-slab look from behind!)
  const capePivot = new THREE.Group();
  capePivot.name = 'tail_pivot';
  capePivot.position.set(0, 1.32, -0.44);
  bodyPivot.add(capePivot);
  addMesh(ctx, capePivot, hexPlateGeometry(0.82, 2.08, 0.05), p.cloth, 'war_cape_center', [0, -1.04, -0.14], [0.22, 0, 0]);
  // Ornate gilded & molten Ashen Crown emblem embossed cleanly proud of the angled rear cape spine
  addMesh(ctx, capePivot, new THREE.BoxGeometry(0.075, 1.56, 0.068), p.bronze, 'cape_spine_gold', [0, -0.96, -0.22], [0.22, 0, 0]);
  addMesh(ctx, capePivot, new THREE.OctahedronGeometry(0.16, 0), p.emberCore, 'cape_crown_clasp', [0, -0.26, -0.1], [0.22, 0, 0], [1.1, 1.4, 0.45], true);
  addMesh(ctx, capePivot, new THREE.TorusGeometry(0.26, 0.032, 8, 20), p.emberRune, 'cape_sigil_ring', [0, -0.78, -0.25], [0.22, 0, 0], [1, 1, 1], true);
  for (const side of [-1, 1] as const) {
    addMesh(ctx, capePivot, hexPlateGeometry(0.44, 1.76, 0.045), p.cloth, `war_cape_wing_${side}`, [side * 0.5, -0.9, -0.06], [0.2, side * 0.34, side * -0.18]);
    addMesh(ctx, capePivot, new THREE.BoxGeometry(0.055, 1.62, 0.06), p.bronze, `war_cape_trim_${side}`, [side * 0.68, -0.88, -0.04], [0.2, side * 0.34, side * -0.18]);
    addMesh(ctx, bodyPivot, new THREE.OctahedronGeometry(0.12, 0), p.emberRune, `orbit_rune_${side}`, [side * 1.52, 1.88, -0.14], [0, 0, 0], [0.85, 1.5, 0.85], true);
  }

  return {
    root,
    bodyPivot,
    headPivot,
    crownPivot,
    armLeft,
    armRight,
    weaponPivot,
    shieldPivot,
    legLeft,
    legRight,
    tailPivot: capePivot,
    weakpointCore,
    weakpointHalo,
    auraNodes: ctx.auraNodes,
    emissiveMaterials: ctx.emissiveMaterials,
    contactShadow,
    skin: ctx.skin,
  };
};

/**
 * 2. Cinder Thrall (1.65 m tall hunched dark-fantasy obsidian reaver with armored furnace ribcage & twin scimitar claws).
 */
const buildCinderThrallRig = (ctx: RigBuilderCtx): RaidRigParts => {
  const p = createOathfirePalette(ctx);
  const root = new THREE.Group();
  root.name = 'raid_cinder_thrall';

  const contactShadow = createContactShadow(ctx, 0.62, 0.62, 0.52);
  root.add(contactShadow);

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'body_pivot';
  bodyPivot.position.set(0, 0.78, 0);
  root.add(bodyPivot);

  // Smooth hunched obsidian torso + pelvis waist joint + carved furnace rib-cage framing prominently visible molten heart
  addMesh(ctx, bodyPivot, new THREE.SphereGeometry(0.185, 10, 8), p.slate, 'thrall_pelvis', [0, 0.02, -0.01], [0, 0, 0], [1.15, 0.85, 1.0]);
  addMesh(ctx, bodyPivot, new THREE.CylinderGeometry(0.27, 0.18, 0.58, 12), p.obsidian, 'ribcage_frame', [0, 0.3, 0.05], [0.22, 0, 0]);
  const weakpointCore = addMesh(
    ctx,
    bodyPivot,
    new THREE.OctahedronGeometry(0.15, 1),
    p.emberCore,
    'rib_ember_core',
    [0, 0.32, 0.21],
    [0.22, 0, 0],
    [0.92, 1.28, 0.72],
    true,
  );
  // Sculpted obsidian-and-bronze ribs clasping the glowing ember heart (kills flat chest blob)
  for (let i = 0; i < 3; i++) {
    addMesh(
      ctx,
      bodyPivot,
      new THREE.TorusGeometry(0.22 - i * 0.02, 0.028, 8, 16, Math.PI * 1.18),
      i === 0 ? p.bronze : p.obsidian,
      `furnace_rib_${i}`,
      [0, 0.44 - i * 0.11, 0.09 + i * 0.015],
      [Math.PI / 2 + 0.24, 0, -Math.PI * 0.09],
    );
  }
  addMesh(ctx, bodyPivot, new THREE.BoxGeometry(0.05, 0.34, 0.055), p.darkBronze, 'sternum_bar', [0, 0.31, 0.29], [0.22, 0, 0]);
  // Gilded bronze collar shackle + tattered crimson ember loincloth & dorsal ember spine
  addMesh(ctx, bodyPivot, new THREE.TorusGeometry(0.23, 0.044, 8, 18), p.bronze, 'collar_shackle', [0, 0.58, 0.11], [Math.PI / 2 + 0.28, 0, 0]);
  addMesh(ctx, bodyPivot, hexPlateGeometry(0.26, 0.44, 0.04), p.cloth, 'thrall_tabard', [0, -0.14, 0.18], [0.1, 0, 0]);
  addMesh(ctx, bodyPivot, new THREE.BoxGeometry(0.036, 0.36, 0.05), p.bronze, 'thrall_tabard_trim', [0, -0.14, 0.195], [0.1, 0, 0]);
  // Dorsal obsidian spine fins + glowing magma spine nodes
  for (let i = 0; i < 3; i++) {
    addMesh(ctx, bodyPivot, new THREE.ConeGeometry(0.058, 0.26, 8), p.darkBronze, `dorsal_spike_${i}`, [0, 0.5 - i * 0.15, -0.19 + i * 0.03], [-0.92, 0, 0]);
    addMesh(ctx, bodyPivot, new THREE.OctahedronGeometry(0.042, 0), p.emberRune, `dorsal_ember_${i}`, [0, 0.46 - i * 0.15, -0.15 + i * 0.03], [0, 0, 0], [0.85, 1.15, 0.85], true);
  }

  // Smooth visored iron-ash war-skull with recessed twin glowing eyes & swept bronze-tipped horns
  const headPivot = new THREE.Group();
  headPivot.name = 'head_pivot';
  headPivot.position.set(0, 0.64, 0.19);
  bodyPivot.add(headPivot);
  addMesh(ctx, headPivot, new THREE.SphereGeometry(0.165, 12, 10), p.obsidian, 'skull', [0, 0.07, 0.02], [0, 0, 0], [0.92, 1.08, 1.12]);
  addMesh(ctx, headPivot, hexPlateGeometry(0.22, 0.22, 0.08), p.slate, 'faceplate', [0, 0.05, 0.14], [0.12, 0, 0]);
  addMesh(ctx, headPivot, new THREE.BoxGeometry(0.035, 0.26, 0.08), p.bronze, 'skull_crest', [0, 0.14, 0.12]);
  for (const side of [-1, 1] as const) {
    addMesh(ctx, headPivot, new THREE.SphereGeometry(0.026, 8, 6), p.emberCore, `eye_${side}`, [side * 0.062, 0.095, 0.175], [0, 0, 0], [1.4, 0.65, 0.6], true);
    addMesh(ctx, headPivot, new THREE.ConeGeometry(0.038, 0.26, 8), p.bronze, `horn_${side}`, [side * 0.13, 0.23, -0.02], [-0.4, 0, side * -0.42]);
  }

  // Sculpted clawed arms with armored shoulder pauldrons, elbow caps & curved obsidian blades
  const buildClawArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.name = side < 0 ? 'arm_left' : 'arm_right';
    arm.position.set(side * 0.33, 0.49, 0.08);
    bodyPivot.add(arm);
    addMesh(ctx, arm, new THREE.SphereGeometry(0.135, 10, 8), p.obsidian, 'pauldron', [side * 0.03, 0.04, 0], [0, 0, side * -0.25], [1.1, 0.85, 1.0]);
    addMesh(ctx, arm, new THREE.CylinderGeometry(0.085, 0.068, 0.4, 10), p.obsidian, 'upper_arm', [side * 0.06, -0.18, 0.04], [0, 0, side * 0.16]);
    addMesh(ctx, arm, new THREE.SphereGeometry(0.072, 8, 6), p.darkBronze, 'elbow_cap', [side * 0.1, -0.38, 0.07]);
    addMesh(ctx, arm, new THREE.CylinderGeometry(0.072, 0.058, 0.42, 10), p.slate, 'forearm', [side * 0.11, -0.54, 0.14], [-0.35, 0, 0]);
    addMesh(ctx, arm, new THREE.TorusGeometry(0.076, 0.024, 8, 14), p.bronze, 'wrist_shackle', [side * 0.11, -0.68, 0.2], [Math.PI / 2, 0, 0]);
    addMesh(ctx, arm, new THREE.ConeGeometry(0.052, 0.3, 8), p.obsidian, 'claw_blade', [side * 0.11, -0.85, 0.28], [Math.PI + 0.35, 0, 0], [0.65, 1, 1.25]);
    addMesh(ctx, arm, new THREE.BoxGeometry(0.018, 0.18, 0.022), p.emberRune, 'claw_edge', [side * 0.11, -0.82, 0.31], [Math.PI + 0.35, 0, 0], [1, 1, 1], true);
    return arm;
  };
  const armLeft = buildClawArm(-1);
  const armRight = buildClawArm(1);

  // Smooth digitigrade legs grounded to y = 0
  const buildLeg = (side: -1 | 1): THREE.Group => {
    const leg = new THREE.Group();
    leg.name = side < 0 ? 'leg_left' : 'leg_right';
    leg.position.set(side * 0.2, 0, 0);
    bodyPivot.add(leg);
    addMesh(ctx, leg, new THREE.CylinderGeometry(0.11, 0.085, 0.4, 10), p.obsidian, 'thigh', [0, -0.18, 0.05], [-0.26, 0, 0]);
    addMesh(ctx, leg, new THREE.SphereGeometry(0.082, 8, 6), p.darkBronze, 'knee_cap', [0, -0.37, 0.11]);
    addMesh(ctx, leg, new THREE.CylinderGeometry(0.08, 0.065, 0.42, 10), p.slate, 'shin', [0, -0.52, -0.02], [0.24, 0, 0]);
    addMesh(ctx, leg, new THREE.ConeGeometry(0.095, 0.28, 8), p.obsidian, 'claw_foot', [0, -0.73, 0.09], [Math.PI / 2, 0, 0], [1.0, 1.0, 0.65]);
    return leg;
  };
  const legLeft = buildLeg(-1);
  const legRight = buildLeg(1);

  const tailPivot = new THREE.Group();
  tailPivot.name = 'tail_pivot';
  tailPivot.position.set(0, 0.04, -0.16);
  bodyPivot.add(tailPivot);
  addMesh(ctx, tailPivot, new THREE.ConeGeometry(0.065, 0.56, 8), p.obsidian, 'tail', [0, -0.1, -0.26], [-1.2, 0, 0]);

  return {
    root,
    bodyPivot,
    headPivot,
    armLeft,
    armRight,
    weaponPivot: armRight,
    legLeft,
    legRight,
    tailPivot,
    weakpointCore,
    auraNodes: ctx.auraNodes,
    emissiveMaterials: ctx.emissiveMaterials,
    contactShadow,
    skin: ctx.skin,
  };
};

/**
 * 3. Ashguard Bulwark (2.15 m tall cathedral juggernaut with towering frontal bastion shield).
 */
const buildAshguardBulwarkRig = (ctx: RigBuilderCtx): RaidRigParts => {
  const p = createOathfirePalette(ctx);
  const root = new THREE.Group();
  root.name = 'raid_ashguard_bulwark';

  const contactShadow = createContactShadow(ctx, 0.85, 0.85, 0.6);
  root.add(contactShadow);

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'body_pivot';
  bodyPivot.position.set(0, 0.96, 0);
  root.add(bodyPivot);

  // Smooth 14-seg Gothic cathedral torso, sculpted cuirass ribs & clean front-mounted Oath Core (zero chest clipping!)
  addMesh(ctx, bodyPivot, new THREE.CylinderGeometry(0.46, 0.34, 0.72, 14), p.obsidian, 'cuirass_core', [0, 0.42, 0]);
  addMesh(ctx, bodyPivot, hexPlateGeometry(0.76, 0.64, 0.16), p.obsidian, 'breastplate', [0, 0.46, 0.22]);
  addMesh(ctx, bodyPivot, new THREE.TorusGeometry(0.42, 0.056, 8, 20), p.bronze, 'chest_trim', [0, 0.77, 0.04], [Math.PI / 2 + 0.16, 0, 0]);
  for (const side of [-1, 1] as const) {
    addMesh(ctx, bodyPivot, new THREE.BoxGeometry(0.22, 0.042, 0.08), p.bronze, `cuirass_rib_${side}`, [side * 0.23, 0.58, 0.36], [0, side * -0.22, side * 0.28]);
    addMesh(ctx, bodyPivot, hexPlateGeometry(0.28, 0.42, 0.07), p.obsidian, `hip_tasset_${side}`, [side * 0.34, -0.06, 0.12], [0.08, side * 0.32, side * -0.16]);
    addMesh(ctx, bodyPivot, hexPlateGeometry(0.3, 0.09, 0.08), p.bronze, `hip_tasset_trim_${side}`, [side * 0.36, -0.22, 0.14], [0.08, side * 0.32, side * -0.16]);
  }
  addMesh(ctx, bodyPivot, new THREE.TorusGeometry(0.145, 0.028, 8, 20), p.bronze, 'oath_core_collar', [0, 0.48, 0.39]);
  const weakpointCore = addMesh(
    ctx,
    bodyPivot,
    new THREE.OctahedronGeometry(0.11, 1),
    p.emberCore,
    'oath_runes',
    [0, 0.48, 0.405],
    [0, 0, 0],
    [0.88, 1.2, 0.45],
    true,
  );
  addMesh(ctx, bodyPivot, new THREE.BoxGeometry(0.032, 0.26, 0.04), p.obsidian, 'oath_core_bar', [0, 0.48, 0.43]);
  addMesh(ctx, bodyPivot, new THREE.CylinderGeometry(0.38, 0.42, 0.22, 14), p.darkBronze, 'fauld', [0, 0.02, 0]);
  addMesh(ctx, bodyPivot, hexPlateGeometry(0.24, 0.44, 0.05), p.cloth, 'front_tabard', [0, -0.14, 0.28], [0.06, 0, 0]);
  addMesh(ctx, bodyPivot, new THREE.BoxGeometry(0.04, 0.36, 0.06), p.bronze, 'front_tabard_stripe', [0, -0.14, 0.295], [0.06, 0, 0]);

  // Smooth 14-seg Domed Horned Greathelm (reaches ~2.15 m)
  const headPivot = new THREE.Group();
  headPivot.name = 'head_pivot';
  headPivot.position.set(0, 0.84, 0.02);
  bodyPivot.add(headPivot);
  addMesh(ctx, headPivot, new THREE.CylinderGeometry(0.17, 0.2, 0.32, 14), p.obsidian, 'helm', [0, 0.16, 0]);
  addMesh(ctx, headPivot, new THREE.SphereGeometry(0.175, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), p.bronze, 'helm_dome', [0, 0.3, 0]);
  addMesh(ctx, headPivot, new THREE.BoxGeometry(0.04, 0.34, 0.1), p.bronze, 'helm_ridge', [0, 0.18, 0.17]);
  addMesh(ctx, headPivot, new THREE.BoxGeometry(0.2, 0.04, 0.04), p.emberCore, 'visor_glow', [0, 0.17, 0.19], [0, 0, 0], [1, 1, 1], true);
  for (const side of [-1, 1] as const) {
    addMesh(ctx, headPivot, new THREE.ConeGeometry(0.05, 0.3, 8), p.bronze, `helm_horn_${side}`, [side * 0.2, 0.28, 0], [0, 0, side * -0.35]);
  }

  // Heavy greaves grounded to y = 0 (smooth 12-seg gothic plate)
  const buildLeg = (side: -1 | 1): THREE.Group => {
    const leg = new THREE.Group();
    leg.name = side < 0 ? 'leg_left' : 'leg_right';
    leg.position.set(side * 0.24, -0.04, 0);
    bodyPivot.add(leg);
    addMesh(ctx, leg, new THREE.CylinderGeometry(0.17, 0.14, 0.44, 12), p.obsidian, 'thigh', [0, -0.22, 0]);
    addMesh(ctx, leg, hexPlateGeometry(0.22, 0.22, 0.09), p.bronze, 'knee', [0, -0.46, 0.13]);
    addMesh(ctx, leg, new THREE.CylinderGeometry(0.14, 0.16, 0.4, 12), p.obsidian, 'greave', [0, -0.68, 0]);
    addMesh(ctx, leg, new THREE.BoxGeometry(0.035, 0.3, 0.04), p.bronze, 'greave_trim', [0, -0.68, 0.155]);
    addMesh(ctx, leg, new THREE.BoxGeometry(0.24, 0.14, 0.38), p.obsidian, 'sabaton', [0, -0.85, 0.06]);
    addMesh(ctx, leg, new THREE.ConeGeometry(0.11, 0.18, 8), p.bronze, 'sabaton_toe', [0, -0.86, 0.28], [Math.PI / 2, 0, 0]);
    return leg;
  };
  const legLeft = buildLeg(-1);
  const legRight = buildLeg(1);

  // Arms + Bastion smooth cathedral pauldrons
  const buildArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.name = side < 0 ? 'arm_left' : 'arm_right';
    arm.position.set(side * 0.58, 0.68, 0);
    bodyPivot.add(arm);
    addMesh(ctx, arm, new THREE.SphereGeometry(0.27, 12, 10), p.obsidian, 'pauldron', [side * 0.04, 0.06, 0], [0, 0, side * -0.2], [1.15, 0.88, 1.0]);
    addMesh(ctx, arm, new THREE.TorusGeometry(0.26, 0.036, 8, 16), p.bronze, 'pauldron_trim', [side * 0.06, -0.05, 0], [Math.PI / 2, side * 0.2, 0]);
    addMesh(ctx, arm, new THREE.CylinderGeometry(0.13, 0.11, 0.4, 10), p.obsidian, 'upper_arm', [side * 0.06, -0.24, 0]);
    addMesh(ctx, arm, new THREE.CylinderGeometry(0.12, 0.14, 0.42, 10), p.darkBronze, 'forearm', [side * 0.06, -0.6, 0.08], [-0.25, 0, 0]);
    return arm;
  };
  const armLeft = buildArm(-1);
  const armRight = buildArm(1);

  // Iconic frontal Cathedral Tower Shield with proud embossed bronze cross-ribs, horns & glowing Oath Boss (zero Z-clip!)
  const shieldPivot = new THREE.Group();
  shieldPivot.name = 'tower_shield_pivot';
  shieldPivot.position.set(-0.18, -0.44, 0.36);
  armLeft.add(shieldPivot);
  addMesh(ctx, shieldPivot, hexPlateGeometry(0.92, 1.62, 0.11), p.obsidian, 'tower_shield_body', [0, 0, 0]);
  addMesh(ctx, shieldPivot, hexPlateGeometry(0.98, 1.68, 0.06), p.bronze, 'tower_shield_frame', [0, 0, -0.03]);
  addMesh(ctx, shieldPivot, new THREE.BoxGeometry(0.078, 1.38, 0.055), p.bronze, 'tower_shield_vrib', [0, 0, 0.15]);
  addMesh(ctx, shieldPivot, new THREE.BoxGeometry(0.76, 0.078, 0.055), p.bronze, 'tower_shield_hrib', [0, 0.12, 0.15]);
  addMesh(ctx, shieldPivot, new THREE.TorusGeometry(0.19, 0.034, 8, 20), p.bronze, 'tower_shield_collar', [0, 0.12, 0.168]);
  addMesh(ctx, shieldPivot, new THREE.OctahedronGeometry(0.135, 1), p.emberCore, 'tower_shield_boss', [0, 0.12, 0.19], [0, 0, 0], [0.85, 1.28, 0.44], true);
  for (const s of [-1, 1] as const) {
    addMesh(ctx, shieldPivot, new THREE.ConeGeometry(0.048, 0.2, 6), p.bronze, `tower_shield_horn_${s}`, [s * 0.3, 0.78, 0.02], [0, 0, s * -0.22]);
  }

  // Flanged obsidian war-mace with ember-heated flanges + crimson bastion back-cape with cathedral cross
  const weaponPivot = new THREE.Group();
  weaponPivot.name = 'mace_pivot';
  weaponPivot.position.set(0.08, -0.82, 0.18);
  weaponPivot.rotation.set(Math.PI * 0.44, 0, 0);
  armRight.add(weaponPivot);
  addMesh(ctx, weaponPivot, new THREE.CylinderGeometry(0.038, 0.042, 1.15, 8), p.slate, 'mace_shaft', [0, 0.35, 0]);
  addMesh(ctx, weaponPivot, new THREE.OctahedronGeometry(0.2, 0), p.bronze, 'mace_head', [0, 0.98, 0]);
  addMesh(ctx, weaponPivot, new THREE.OctahedronGeometry(0.11, 0), p.emberCore, 'mace_core', [0, 0.98, 0.11], [0, 0, 0], [0.85, 1.35, 0.6], true);
  addMesh(ctx, bodyPivot, hexPlateGeometry(0.76, 1.16, 0.05), p.cloth, 'bulwark_cape', [0, 0.18, -0.34], [0.14, 0, 0]);
  addMesh(ctx, bodyPivot, new THREE.BoxGeometry(0.06, 0.94, 0.045), p.bronze, 'bulwark_cape_stripe', [0, 0.18, -0.435], [0.14, 0, 0]);
  addMesh(ctx, bodyPivot, new THREE.BoxGeometry(0.46, 0.055, 0.045), p.bronze, 'bulwark_cape_hbar', [0, 0.36, -0.41], [0.14, 0, 0]);
  addMesh(ctx, bodyPivot, new THREE.OctahedronGeometry(0.09, 0), p.emberRune, 'bulwark_cape_clasp', [0, 0.56, -0.39], [0.14, 0, 0], [1, 1.25, 0.45], true);

  return {
    root,
    bodyPivot,
    headPivot,
    armLeft,
    armRight,
    weaponPivot,
    shieldPivot,
    legLeft,
    legRight,
    weakpointCore,
    auraNodes: ctx.auraNodes,
    emissiveMaterials: ctx.emissiveMaterials,
    contactShadow,
    skin: ctx.skin,
  };
};

/**
 * 4. Pyre Warden (1.95 m tall cathedral artillery-priest with horned mitre, shoulder braziers, and artillery staff).
 */
const buildPyreWardenRig = (ctx: RigBuilderCtx): RaidRigParts => {
  const p = createOathfirePalette(ctx);
  const root = new THREE.Group();
  root.name = 'raid_pyre_warden';

  const contactShadow = createContactShadow(ctx, 0.7, 0.7, 0.54);
  root.add(contactShadow);

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'body_pivot';
  bodyPivot.position.set(0, 0.88, 0);
  root.add(bodyPivot);

  // Ceremonial obsidian & burgundy armored surcoat + sculpted cathedral mantle capelet & clean Solar Censer Medallion!
  addMesh(ctx, bodyPivot, new THREE.CylinderGeometry(0.32, 0.25, 0.62, 12), p.obsidian, 'torso', [0, 0.37, 0]);
  // Sculpted tapered shoulder mantle & high bronze gorget collar (eliminates flat bare cylinder neck cap!)
  addMesh(ctx, bodyPivot, new THREE.CylinderGeometry(0.22, 0.43, 0.22, 14), p.cloth, 'cathedral_mantle', [0, 0.66, 0]);
  addMesh(ctx, bodyPivot, new THREE.TorusGeometry(0.25, 0.044, 8, 20), p.bronze, 'cathedral_gorget', [0, 0.74, 0.01], [Math.PI / 2 + 0.1, 0, 0]);
  addMesh(ctx, bodyPivot, new THREE.TorusGeometry(0.41, 0.032, 8, 22), p.bronze, 'mantle_hem', [0, 0.56, 0], [Math.PI / 2, 0, 0]);
  addMesh(ctx, bodyPivot, hexPlateGeometry(0.54, 0.48, 0.11), p.obsidian, 'chest_plate', [0, 0.38, 0.19]);
  addMesh(ctx, bodyPivot, new THREE.TorusGeometry(0.13, 0.026, 8, 18), p.bronze, 'chest_medallion_ring', [0, 0.4, 0.295]);
  addMesh(ctx, bodyPivot, new THREE.OctahedronGeometry(0.09, 1), p.emberCore, 'chest_runes', [0, 0.4, 0.31], [0, 0, 0], [0.88, 1.2, 0.45], true);
  addMesh(ctx, bodyPivot, new THREE.BoxGeometry(0.026, 0.22, 0.036), p.obsidian, 'chest_medallion_bar', [0, 0.4, 0.33]);
  // Flared cathedral robe skirt & gilded trim hem + rear cathedral stole
  addMesh(ctx, bodyPivot, new THREE.CylinderGeometry(0.28, 0.44, 0.72, 12, 1, true), p.cloth, 'cassock_skirt', [0, -0.32, 0]);
  addMesh(ctx, bodyPivot, new THREE.TorusGeometry(0.43, 0.028, 8, 20), p.bronze, 'cassock_hem', [0, -0.66, 0], [Math.PI / 2, 0, 0]);
  addMesh(ctx, bodyPivot, hexPlateGeometry(0.26, 0.6, 0.05), p.cloth, 'tabard_front', [0, -0.24, 0.26], [0.06, 0, 0]);
  addMesh(ctx, bodyPivot, new THREE.BoxGeometry(0.042, 0.52, 0.06), p.bronze, 'tabard_stole_trim', [0, -0.24, 0.275], [0.06, 0, 0]);
  addMesh(ctx, bodyPivot, new THREE.BoxGeometry(0.048, 0.66, 0.055), p.bronze, 'tabard_back_stole', [0, -0.26, -0.36], [-0.18, 0, 0]);
  addMesh(ctx, bodyPivot, new THREE.BoxGeometry(0.044, 0.36, 0.05), p.bronze, 'back_spine_trim', [0, 0.36, -0.31]);
  addMesh(ctx, bodyPivot, new THREE.OctahedronGeometry(0.075, 0), p.emberRune, 'back_clasp_gem', [0, 0.44, -0.33], [0, 0, 0], [0.9, 1.25, 0.45], true);
  for (const side of [-1, 1] as const) {
    addMesh(ctx, bodyPivot, hexPlateGeometry(0.34, 0.72, 0.06), p.cloth, `coat_panel_${side}`, [side * 0.3, -0.32, -0.02], [0, side * 0.3, side * -0.14]);
  }
  addMesh(ctx, bodyPivot, new THREE.CylinderGeometry(0.29, 0.31, 0.1, 12), p.bronze, 'belt', [0, 0.06, 0]);

  // Tall horned cathedral mitre helm (smooth 12-seg dark-steel + gilded mitre, reaches ~1.95 m)
  const headPivot = new THREE.Group();
  headPivot.name = 'head_pivot';
  headPivot.position.set(0, 0.74, 0.02);
  bodyPivot.add(headPivot);
  addMesh(ctx, headPivot, new THREE.CylinderGeometry(0.14, 0.16, 0.26, 12), p.obsidian, 'helm_base', [0, 0.12, 0]);
  addMesh(ctx, headPivot, new THREE.BoxGeometry(0.17, 0.036, 0.04), p.emberCore, 'visor_slit', [0, 0.14, 0.15], [0, 0, 0], [1, 1, 1], true);
  const crownPivot = new THREE.Group();
  crownPivot.name = 'mitre_pivot';
  crownPivot.position.set(0, 0.24, 0);
  headPivot.add(crownPivot);
  addMesh(ctx, crownPivot, new THREE.ConeGeometry(0.17, 0.44, 8), p.obsidian, 'cathedral_mitre', [0, 0.18, 0], [0, Math.PI / 4, 0], [1.0, 1.0, 0.75]);
  addMesh(ctx, crownPivot, new THREE.TorusGeometry(0.165, 0.024, 8, 16), p.bronze, 'mitre_band', [0, 0.02, 0], [Math.PI / 2, 0, 0]);
  addMesh(ctx, crownPivot, new THREE.BoxGeometry(0.036, 0.34, 0.12), p.bronze, 'mitre_crest', [0, 0.18, 0.08]);
  for (const side of [-1, 1] as const) {
    addMesh(ctx, crownPivot, new THREE.ConeGeometry(0.038, 0.38, 8), p.darkBronze, `mitre_horn_${side}`, [side * 0.22, 0.22, 0], [0, 0, side * -0.25]);
  }

  // Greaves grounded to y = 0
  const buildLeg = (side: -1 | 1): THREE.Group => {
    const leg = new THREE.Group();
    leg.name = side < 0 ? 'leg_left' : 'leg_right';
    leg.position.set(side * 0.18, -0.02, 0);
    bodyPivot.add(leg);
    addMesh(ctx, leg, new THREE.CylinderGeometry(0.12, 0.1, 0.42, 10), p.obsidian, 'thigh', [0, -0.22, 0]);
    addMesh(ctx, leg, new THREE.CylinderGeometry(0.1, 0.11, 0.38, 10), p.obsidian, 'greave', [0, -0.62, 0]);
    addMesh(ctx, leg, new THREE.BoxGeometry(0.18, 0.12, 0.3), p.darkBronze, 'boot', [0, -0.8, 0.05]);
    return leg;
  };
  const legLeft = buildLeg(-1);
  const legRight = buildLeg(1);

  // Arms + glowing bronze brazier shoulder censers
  const buildArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.name = side < 0 ? 'arm_left' : 'arm_right';
    arm.position.set(side * 0.42, 0.62, 0);
    bodyPivot.add(arm);
    addMesh(ctx, arm, new THREE.CylinderGeometry(0.14, 0.18, 0.12, 12), p.darkBronze, 'pauldron_cup', [side * 0.08, 0.14, 0]);
    addMesh(ctx, arm, new THREE.SphereGeometry(0.085, 10, 8), p.emberRune, 'shoulder_brazier', [side * 0.08, 0.23, 0], [0, 0, 0], [1, 1.1, 1], true);
    addMesh(ctx, arm, new THREE.CylinderGeometry(0.095, 0.08, 0.36, 10), p.obsidian, 'upper_arm', [side * 0.05, -0.2, 0]);
    addMesh(ctx, arm, new THREE.SphereGeometry(0.082, 8, 6), p.darkBronze, 'elbow_couter', [side * 0.055, -0.36, -0.02]);
    addMesh(ctx, arm, new THREE.CylinderGeometry(0.085, 0.095, 0.36, 10), p.obsidian, 'forearm', [side * 0.06, -0.52, 0.06], [-0.2, 0, 0]);
    addMesh(ctx, arm, new THREE.TorusGeometry(0.096, 0.022, 8, 14), p.bronze, 'wrist_cuff', [side * 0.06, -0.66, 0.09], [Math.PI / 2 - 0.2, 0, 0]);
    return arm;
  };
  const armLeft = buildArm(-1);
  const armRight = buildArm(1);

  // 2.35 m Gilded 4-Prong War-Censer Artillery Staff cradling a radiant floating magma mortar orb
  const weaponPivot = new THREE.Group();
  weaponPivot.name = 'brazier_staff_pivot';
  weaponPivot.position.set(0.08, -0.68, 0.16);
  armRight.add(weaponPivot);
  addMesh(ctx, weaponPivot, new THREE.CylinderGeometry(0.036, 0.042, 2.05, 10), p.darkBronze, 'staff_shaft', [0, 0.45, 0]);
  addMesh(ctx, weaponPivot, new THREE.CylinderGeometry(0.11, 0.065, 0.16, 10), p.bronze, 'staff_cup', [0, 1.42, 0]);
  addMesh(ctx, weaponPivot, new THREE.TorusGeometry(0.21, 0.032, 8, 18), p.bronze, 'staff_crown', [0, 1.62, 0]);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    addMesh(ctx, weaponPivot, new THREE.ConeGeometry(0.036, 0.38, 6), p.obsidian, `staff_prong_${i}`, [Math.cos(a) * 0.18, 1.66, Math.sin(a) * 0.18], [Math.sin(a) * 0.22, 0, -Math.cos(a) * 0.22]);
  }
  const weakpointCore = addMesh(
    ctx,
    weaponPivot,
    new THREE.OctahedronGeometry(0.14, 1),
    p.emberCore,
    'staff_mortar_orb',
    [0, 1.64, 0],
    [0, 0, 0],
    [1, 1.28, 1],
    true,
  );

  return {
    root,
    bodyPivot,
    headPivot,
    crownPivot,
    armLeft,
    armRight,
    weaponPivot,
    legLeft,
    legRight,
    weakpointCore,
    auraNodes: ctx.auraNodes,
    emissiveMaterials: ctx.emissiveMaterials,
    contactShadow,
    skin: ctx.skin,
  };
};

/**
 * 5. Oath Hound (1.15 m tall sculpted volcanic armored war-hound).
 */
const buildOathHoundRig = (ctx: RigBuilderCtx): RaidRigParts => {
  const p = createOathfirePalette(ctx);
  const root = new THREE.Group();
  root.name = 'raid_oath_hound';

  const contactShadow = createContactShadow(ctx, 0.72, 1.15, 0.56);
  root.add(contactShadow);

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'body_pivot';
  bodyPivot.position.set(0, 0.64, 0);
  root.add(bodyPivot);

  // Sculpted muscular basalt torso + angled Cinderbound flank barding plates + glowing furnace chest core
  addMesh(ctx, bodyPivot, new THREE.CylinderGeometry(0.25, 0.18, 1.14, 12), p.slate, 'torso', [0, 0.08, 0], [Math.PI / 2, 0, 0]);
  addMesh(ctx, bodyPivot, new THREE.SphereGeometry(0.28, 12, 10), p.obsidian, 'chest_plate', [0, 0.11, 0.36], [0, 0, 0], [1.0, 0.94, 1.14]);
  addMesh(ctx, bodyPivot, new THREE.SphereGeometry(0.22, 10, 8), p.obsidian, 'haunch_plate', [0, 0.08, -0.44], [0, 0, 0], [0.98, 0.92, 1.08]);
  for (const side of [-1, 1] as const) {
    addMesh(ctx, bodyPivot, hexPlateGeometry(0.36, 0.44, 0.08), p.obsidian, `flank_barding_${side}`, [side * 0.27, 0.14, 0.34], [0.15, side * 1.18, side * -0.18]);
    addMesh(ctx, bodyPivot, hexPlateGeometry(0.38, 0.09, 0.09), p.bronze, `flank_trim_${side}`, [side * 0.29, 0.3, 0.34], [0.15, side * 1.18, side * -0.18]);
    addMesh(ctx, bodyPivot, new THREE.BoxGeometry(0.028, 0.042, 0.22), p.emberRune, `flank_vent_${side}`, [side * 0.23, 0.1, 0.0], [0, 0, 0], [1, 1, 1], true);
    for (const rz of [-0.08, 0.0, 0.08]) {
      addMesh(ctx, bodyPivot, new THREE.BoxGeometry(0.04, 0.11, 0.028), p.obsidian, `flank_rib_${side}_${rz}`, [side * 0.24, 0.1, rz]);
    }
  }
  const weakpointCore = addMesh(
    ctx,
    bodyPivot,
    new THREE.OctahedronGeometry(0.11, 1),
    p.emberCore,
    'chest_magma_seam',
    [0, 0.06, 0.64],
    [0, 0, 0],
    [0.85, 1.1, 0.48],
    true,
  );
  addMesh(ctx, bodyPivot, new THREE.TorusGeometry(0.14, 0.024, 8, 18), p.bronze, 'hound_chest_bezel', [0, 0.06, 0.64]);
  // Overlapping dorsal volcanic armor plates with gilded bronze spine-fins & ash-mane ruff
  for (let i = 0; i < 4; i++) {
    addMesh(ctx, bodyPivot, hexPlateGeometry(0.32 - i * 0.03, 0.28, 0.07), p.obsidian, `spine_plate_${i}`, [0, 0.34 - i * 0.02, 0.36 - i * 0.26], [-1.35, 0, 0]);
    addMesh(ctx, bodyPivot, new THREE.ConeGeometry(0.038, 0.18, 6), i % 2 === 0 ? p.bronze : p.emberRune, `spine_fin_${i}`, [0, 0.41 - i * 0.025, 0.34 - i * 0.26], [-0.45, 0, 0], [1, 1, 1], i % 2 !== 0);
  }
  // Ornate gilded bronze barding collar with glowing ash-shackle ring
  addMesh(ctx, bodyPivot, new THREE.TorusGeometry(0.26, 0.052, 8, 18), p.bronze, 'barding_collar', [0, 0.22, 0.54], [0.52, 0, 0]);

  // Sculpted armored wolf-hound helm, articulated mandible, bronze fangs & recessed magma maw (zero beak clip!)
  const headPivot = new THREE.Group();
  headPivot.name = 'head_pivot';
  headPivot.position.set(0, 0.32, 0.66);
  bodyPivot.add(headPivot);
  addMesh(ctx, headPivot, new THREE.SphereGeometry(0.175, 12, 10), p.obsidian, 'cranium', [0, 0.07, 0.08], [0, 0, 0], [0.95, 0.9, 1.15]);
  addMesh(ctx, headPivot, new THREE.ConeGeometry(0.115, 0.34, 10), p.slate, 'snout_upper', [0, 0.04, 0.3], [Math.PI / 2 - 0.06, 0, 0], [1.0, 1.0, 0.68]);
  addMesh(ctx, headPivot, new THREE.ConeGeometry(0.09, 0.26, 10), p.obsidian, 'mandible_lower', [0, -0.05, 0.26], [Math.PI / 2 + 0.16, 0, 0], [1.0, 1.0, 0.56]);
  addMesh(ctx, headPivot, hexPlateGeometry(0.24, 0.2, 0.06), p.obsidian, 'brow_crest', [0, 0.16, 0.18], [-0.45, 0, 0]);
  addMesh(ctx, headPivot, new THREE.BoxGeometry(0.036, 0.18, 0.06), p.darkBronze, 'brow_ridge', [0, 0.16, 0.21], [-0.45, 0, 0]);
  for (const side of [-1, 1] as const) {
    addMesh(ctx, headPivot, new THREE.SphereGeometry(0.028, 8, 6), p.emberCore, `hound_eye_${side}`, [side * 0.088, 0.1, 0.22], [0, 0, 0], [1.35, 0.65, 0.62], true);
    addMesh(ctx, headPivot, new THREE.ConeGeometry(0.042, 0.28, 8), p.bronze, `hound_horn_${side}`, [side * 0.14, 0.24, -0.02], [-0.55, 0, side * -0.24]);
    addMesh(ctx, headPivot, new THREE.ConeGeometry(0.022, 0.1, 6), p.bronze, `hound_fang_${side}`, [side * 0.055, -0.015, 0.36], [Math.PI, 0, 0]);
  }
  addMesh(ctx, headPivot, new THREE.SphereGeometry(0.042, 8, 6), p.emberRune, 'maw_ember', [0, -0.01, 0.24], [0, 0, 0], [1.05, 0.48, 0.88], true);

  // Four articulated muscular armored quadruped legs with bronze knee spurs & triple obsidian claws grounded to y = 0
  const buildQuadLeg = (name: string, x: number, z: number): THREE.Group => {
    const leg = new THREE.Group();
    leg.name = name;
    leg.position.set(x, -0.02, z);
    bodyPivot.add(leg);
    addMesh(ctx, leg, new THREE.SphereGeometry(0.125, 10, 8), p.obsidian, 'shoulder', [0, -0.02, 0]);
    addMesh(ctx, leg, new THREE.CylinderGeometry(0.105, 0.082, 0.34, 10), p.obsidian, 'upper_leg', [0, -0.17, 0]);
    addMesh(ctx, leg, new THREE.SphereGeometry(0.082, 8, 6), p.bronze, 'knee', [0, -0.34, 0.025]);
    addMesh(ctx, leg, new THREE.CylinderGeometry(0.078, 0.062, 0.3, 10), p.slate, 'lower_leg', [0, -0.44, 0.02]);
    addMesh(ctx, leg, new THREE.SphereGeometry(0.085, 8, 6), p.obsidian, 'paw', [0, -0.575, 0.055], [0, 0, 0], [1.0, 0.55, 1.3]);
    for (const cx of [-0.045, 0, 0.045]) {
      addMesh(ctx, leg, new THREE.ConeGeometry(0.018, 0.11, 6), p.bronze, `paw_claw_${cx}`, [cx, -0.59, 0.16], [Math.PI / 2, 0, 0]);
    }
    return leg;
  };
  const armLeft = buildQuadLeg('foreleg_left', -0.26, 0.42);
  const armRight = buildQuadLeg('foreleg_right', 0.26, 0.42);
  const hindLegLeft = buildQuadLeg('hindleg_left', -0.24, -0.46);
  const hindLegRight = buildQuadLeg('hindleg_right', 0.24, -0.46);

  const tailPivot = new THREE.Group();
  tailPivot.name = 'tail_pivot';
  tailPivot.position.set(0, 0.16, -0.58);
  bodyPivot.add(tailPivot);
  addMesh(ctx, tailPivot, new THREE.ConeGeometry(0.072, 0.62, 8), p.obsidian, 'tail_blade', [0, -0.08, -0.3], [-1.3, 0, 0]);

  return {
    root,
    bodyPivot,
    headPivot,
    armLeft,
    armRight,
    legLeft: armLeft,
    legRight: armRight,
    hindLegLeft,
    hindLegRight,
    tailPivot,
    weakpointCore,
    auraNodes: ctx.auraNodes,
    emissiveMaterials: ctx.emissiveMaterials,
    contactShadow,
    skin: ctx.skin,
  };
};

/**
 * 6. Ember Surge Shrine (3.20 m tall gothic cathedral altar obelisk cradling a faceted ember core).
 */
const buildEmberShrineRig = (ctx: RigBuilderCtx): RaidRigParts => {
  const p = createOathfirePalette(ctx);
  const root = new THREE.Group();
  root.name = 'raid_ember_shrine';

  const contactShadow = createContactShadow(ctx, 1.35, 1.35, 0.58);
  root.add(contactShadow);

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'body_pivot';
  root.add(bodyPivot);

  // Tiered smooth 16-seg carved obsidian plinth grounded cleanly at y = 0 with gilded cornice molding
  addMesh(ctx, bodyPivot, new THREE.CylinderGeometry(1.14, 1.26, 0.22, 16), p.obsidian, 'plinth_step_0', [0, 0.11, 0]);
  addMesh(ctx, bodyPivot, new THREE.CylinderGeometry(0.92, 1.04, 0.64, 16), p.obsidian, 'plinth_base', [0, 0.54, 0]);
  addMesh(ctx, bodyPivot, new THREE.TorusGeometry(0.98, 0.055, 10, 28), p.bronze, 'plinth_cornice', [0, 0.88, 0], [Math.PI / 2, 0, 0]);
  addMesh(ctx, bodyPivot, new THREE.TorusGeometry(0.97, 0.04, 8, 28), p.emberRune, 'plinth_oath_band', [0, 0.54, 0], [Math.PI / 2, 0, 0], [1, 1, 1], true);

  // Four smooth fluted gilded bronze cathedral buttress pillars with corner miniature ember braziers (reaches 3.20 m)
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const x = Math.cos(a) * 0.72;
    const z = Math.sin(a) * 0.72;
    addMesh(ctx, bodyPivot, new THREE.CylinderGeometry(0.085, 0.11, 1.26, 12), p.bronze, `pillar_${i}`, [x, 1.56, z]);
    addMesh(ctx, bodyPivot, new THREE.TorusGeometry(0.115, 0.025, 8, 16), p.bronze, `pillar_cap_${i}`, [x, 2.18, z], [Math.PI / 2, 0, 0]);
    addMesh(ctx, bodyPivot, new THREE.ConeGeometry(0.11, 0.34, 8), p.bronze, `pinnacle_${i}`, [x, 2.34, z]);
    addMesh(ctx, bodyPivot, new THREE.OctahedronGeometry(0.068, 0), p.emberCore, `pinnacle_flame_${i}`, [x, 2.54, z], [0, 0, 0], [0.85, 1.35, 0.85], true);
  }

  const crownPivot = new THREE.Group();
  crownPivot.name = 'canopy_spire';
  crownPivot.position.set(0, 2.18, 0);
  bodyPivot.add(crownPivot);
  addMesh(ctx, crownPivot, new THREE.CylinderGeometry(0.56, 0.78, 0.22, 16), p.bronze, 'canopy_ring', [0, 0.08, 0]);
  addMesh(ctx, crownPivot, new THREE.TorusGeometry(0.76, 0.038, 8, 24), p.emberRune, 'canopy_trim_rune', [0, -0.02, 0], [Math.PI / 2, 0, 0], [1, 1, 1], true);
  addMesh(ctx, crownPivot, new THREE.ConeGeometry(0.46, 0.86, 16), p.darkBronze, 'canopy_spire_cone', [0, 0.58, 0]);
  addMesh(ctx, crownPivot, new THREE.OctahedronGeometry(0.12, 0), p.emberCore, 'finial', [0, 1.0, 0], [0, 0, 0], [0.75, 1.55, 0.75], true);

  // Cradled faceted molten ember crystal core + dual angled astrolabe oath rings
  addMesh(ctx, bodyPivot, new THREE.CylinderGeometry(0.28, 0.38, 0.22, 14), p.bronze, 'brazier_cup', [0, 1.04, 0]);
  const weakpointCore = addMesh(
    ctx,
    bodyPivot,
    new THREE.OctahedronGeometry(0.36, 0),
    p.emberCore,
    'shrine_crystal_core',
    [0, 1.58, 0],
    [0, 0, 0],
    [0.82, 1.48, 0.82],
    true,
  );
  const weakpointHalo = addMesh(
    ctx,
    bodyPivot,
    new THREE.TorusGeometry(0.54, 0.024, 10, 28),
    p.emberRune,
    'shrine_rune_ring',
    [0, 1.58, 0],
    [Math.PI / 2 + 0.35, 0.25, 0],
    [1, 1, 1],
    true,
  );
  addMesh(
    ctx,
    bodyPivot,
    new THREE.TorusGeometry(0.44, 0.026, 8, 24),
    p.bronze,
    'shrine_astrolabe_inner',
    [0, 1.58, 0],
    [Math.PI / 2 - 0.52, -0.35, 0],
  );

  return {
    root,
    bodyPivot,
    crownPivot,
    weakpointCore,
    weakpointHalo,
    auraNodes: ctx.auraNodes,
    emissiveMaterials: ctx.emissiveMaterials,
    contactShadow,
    skin: ctx.skin,
  };
};

const buildProceduralRig = (kind: RaidAssetKind, options?: RaidInstanceOptions): RaidRigInstance => {
  const skin = new Skin();
  const ctx: RigBuilderCtx = {
    skin,
    ownedGeometries: [],
    ownedMaterials: [],
    emissiveMaterials: [],
    auraNodes: [],
  };

  let parts: RaidRigParts;
  switch (kind) {
    case 'ashenSovereign':
      parts = buildAshenSovereignRig(ctx);
      break;
    case 'cinderThrall':
      parts = buildCinderThrallRig(ctx);
      break;
    case 'ashguardBulwark':
      parts = buildAshguardBulwarkRig(ctx);
      break;
    case 'pyreWarden':
      parts = buildPyreWardenRig(ctx);
      break;
    case 'oathHound':
      parts = buildOathHoundRig(ctx);
      break;
    case 'emberShrine':
      parts = buildEmberShrineRig(ctx);
      break;
  }

  skin.setRim(options?.rimColor ?? 0xff5a2c, options?.rimStrength ?? 0.95, options?.rimNear ?? 0.42);

  let disposed = false;
  return {
    kind,
    source: 'procedural',
    root: parts.root,
    parts,
    mixer: null,
    clips: [],
    skin,
    height: RAID_ASSET_MANIFEST[kind].targetHeight,
    dispose() {
      if (disposed) return;
      disposed = true;
      parts.root.removeFromParent();
      skin.dispose();
      for (const m of ctx.ownedMaterials) m.dispose();
      for (const g of ctx.ownedGeometries) g.dispose();
      ctx.ownedMaterials.length = 0;
      ctx.ownedGeometries.length = 0;
    },
  };
};

/** Discovers optional named rig nodes on a loaded Colab GLB and dresses meshes with Oathfire Skin. */
const createGlbInstance = (
  kind: RaidAssetKind,
  template: THREE.Group,
  clips: readonly THREE.AnimationClip[],
  options?: RaidInstanceOptions,
): RaidRigInstance => {
  const spec = RAID_ASSET_MANIFEST[kind];
  const root = new THREE.Group();
  root.name = `raid_glb_${spec.id}`;

  const skin = new Skin();
  const ctx: RigBuilderCtx = {
    skin,
    ownedGeometries: [],
    ownedMaterials: [],
    emissiveMaterials: [],
    auraNodes: [],
  };

  const shadowRadius = kind === 'ashenSovereign' ? 1.55 : kind === 'emberShrine' ? 1.35 : kind === 'oathHound' ? 0.9 : 0.72;
  const contactShadow = createContactShadow(ctx, shadowRadius, shadowRadius, 0.58);
  root.add(contactShadow);

  const model = cloneSkinned(template) as THREE.Group;
  model.name = 'body_pivot';

  // Normalize bottom-center pivot and target height cleanly if a GLB has a tiny offset.
  const box = new THREE.Box3().setFromObject(model);
  if (!box.isEmpty()) {
    const measuredHeight = box.max.y - box.min.y;
    if (measuredHeight > 0.05 && Math.abs(measuredHeight - spec.targetHeight) / spec.targetHeight > 0.15) {
      model.scale.multiplyScalar(spec.targetHeight / measuredHeight);
      box.setFromObject(model);
    }
    if (Math.abs(box.min.y) > 0.02) {
      model.position.y -= box.min.y;
    }
  }

  model.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
      mesh.frustumCulled = false;
      castAsBody(mesh as THREE.SkinnedMesh);
    }
    const dressMat = (src: THREE.Material): THREE.Material => {
      if (!(src instanceof THREE.MeshStandardMaterial)) return src;
      if (hasPbrMaps(src)) sharpenMaps(src);
      const worn = skin.wear(src);
      if (worn.emissiveIntensity > 0.05 || worn.emissiveMap) {
        ctx.emissiveMaterials.push(worn);
        ctx.auraNodes.push(mesh);
      }
      return worn;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(dressMat) : dressMat(mesh.material);
  });

  root.add(model);
  skin.setRim(options?.rimColor ?? 0xff5a2c, options?.rimStrength ?? 0.95, options?.rimNear ?? 0.42);

  // Locate common UniRig / MIA / Blender bone names when present
  const findAny = (...names: string[]): THREE.Object3D | undefined => {
    for (const n of names) {
      const hit = model.getObjectByName(n);
      if (hit) return hit;
    }
    return undefined;
  };

  const parts: RaidRigParts = {
    root,
    bodyPivot: model,
    headPivot: findAny('Head', 'head', 'mixamorigHead'),
    armLeft: findAny('upperarm_l', 'LeftArm', 'mixamorigLeftArm'),
    armRight: findAny('upperarm_r', 'RightArm', 'mixamorigRightArm'),
    legLeft: findAny('thigh_l', 'LeftUpLeg', 'mixamorigLeftUpLeg'),
    legRight: findAny('thigh_r', 'RightUpLeg', 'mixamorigRightUpLeg'),
    auraNodes: ctx.auraNodes,
    emissiveMaterials: ctx.emissiveMaterials,
    contactShadow,
    skin,
  };

  const mixer = clips.length > 0 ? new THREE.AnimationMixer(model) : null;
  let disposed = false;

  return {
    kind,
    source: 'glb',
    root,
    parts,
    mixer,
    clips,
    skin,
    height: spec.targetHeight,
    dispose() {
      if (disposed) return;
      disposed = true;
      if (mixer) {
        mixer.stopAllAction();
        mixer.uncacheRoot(model);
      }
      root.removeFromParent();
      skin.dispose();
      for (const m of ctx.ownedMaterials) m.dispose();
      for (const g of ctx.ownedGeometries) g.dispose();
      ctx.ownedMaterials.length = 0;
      ctx.ownedGeometries.length = 0;
    },
  };
};

/**
 * Mode-lazy loader for a single Raid or Shrine 3D asset.
 * Fetches `./assets/raid/<id>.glb` ONLY on demand when called (never at title boot),
 * caches the result, and seamlessly falls back to a sculpted articulated PBR rig when
 * the Colab `.glb` is not yet downloaded or fails to load.
 */
export const loadRaidAsset = (kind: RaidAssetKind): Promise<LoadedRaidAsset> => {
  const existing = cache.get(kind);
  if (existing) return existing;

  const spec = RAID_ASSET_MANIFEST[kind];
  const promise = (async (): Promise<LoadedRaidAsset> => {
    const url = raidAssetUrl(kind);
    try {
      const gltf = customFetcher
        ? await customFetcher(url)
        : releaseParserBuffers(await ensureLoaders().loadAsync(url));
      const clips = gltf.animations ?? [];
      const loaded: LoadedRaidAsset = {
        kind,
        spec,
        source: 'glb',
        template: gltf.scene,
        clips,
        createInstance: (opts) => createGlbInstance(kind, gltf.scene, clips, opts),
      };
      settledCache.set(kind, loaded);
      return loaded;
    } catch {
      // Expected offline or while Colab GPU jobs are still in flight: construct sculpted PBR fallback.
      const templateRig = buildProceduralRig(kind);
      const loaded: LoadedRaidAsset = {
        kind,
        spec,
        source: 'procedural',
        template: templateRig.root,
        clips: [],
        createInstance: (opts) => buildProceduralRig(kind, opts),
      };
      settledCache.set(kind, loaded);
      return loaded;
    }
  })();

  cache.set(kind, promise);
  return promise;
};

/** Preloads a chosen subset (or all 6) Raid assets when entering Raid mode or the Ashen Crown Codex. */
export const preloadRaidAssets = (
  kinds: readonly RaidAssetKind[] = RAID_ASSET_KINDS,
): Promise<LoadedRaidAsset[]> => Promise.all(kinds.map((k) => loadRaidAsset(k)));

/** Synchronously builds a standalone procedural PBR rig instance (useful for instant zero-pop-in spawn or Codex). */
export const createProceduralRaidRig = (
  kind: RaidAssetKind,
  options?: RaidInstanceOptions,
): RaidRigInstance => buildProceduralRig(kind, options);
