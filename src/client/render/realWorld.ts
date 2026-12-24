// The yard built to sit with the hero models: photographed stone, timber and tile, trees with real
// leaves, and a real sky that also lights everything under it. The layout and every solid shape are
// the same as the painted yard's, so what you see is still what you bump into.

import * as THREE from 'three';
import type { BoxPiece, CylinderPiece, MapDef, Piece } from '../../sim/map';
import { againByCallback } from '../again';
import { type FireBowl, fireBowlsOf, merlonsOf, roofOf } from '../../sim/maps/shapes';
import { CRUCIBLE_LAYOUT } from '../../sim/maps/crucible';
import type { EmberSurgeShrine } from '../../sim/hazards';
import type { RaidSnapshot } from '../../sim/raid/types';
import { Batcher, type Shade, blobGeo, chunkyBox, cragGeo, hash2, rockGeo, roofGeo, trianglesGeo, wedgeGeo } from './geo';
import { FIRE_COLOURS, type FlameSpot, Flames } from './flame';
import { bowlGeo, bowlParts, charMaterial, fuelGeo, setCharHeat } from './braziers';
import { hazeAir, hazeShine, setHaze } from './haze';
import {
  type DetonationShockwaveMesh,
  type DetonationVisualKind,
  type TelegraphShape,
  createDetonationShockwaveMesh,
  createLavaSurfaceMaterial,
  createTelegraphDecalMesh,
  createUpdraftRibbonMesh,
  updateDetonationShockwave,
  updateLavaSurfaceMaterial,
  updateTelegraphDecal,
  updateUpdraftRibbonMaterial,
} from './hazardShaders';
import { setGrassGlow, setGrassShadeLift } from './grassLight';
import { ROCK_BY, ROCK_FROM, SNOW_BY, SNOW_FROM, driftClouds, farLandMaterial, withoutClouds } from './farLand';
import { driftWater, mirrorWater, waterMaterial } from './water';
import { setLeafGlow } from './leafGlow';
import { setSunRays } from './sunRays';
import { type WorldShade, bakeWorldShade, showWorldShade } from './worldShade';
import { setHeroDarks, setHeroRelief } from './heroSurface';
import { DEFAULT_MOOD, type Mood } from './mood';
import {
  type BossVisualStyle,
  RaidActors,
  type RaidSceneState,
  type RaidSealRenderState,
  type RaidShrineRenderState,
  type Vec3Like,
} from './raidActors';
import { grassMaterial, leafMaterial, realGlobals, realGround, realMaterial, worldTexture, wrappedMaterial } from './real';
import { setHeroRimScale } from './rig';
import { type Site, YARD_SITE, blockedAt, cornerCut, earthOnGround, flooredOver, insideRamps, rampFloor, roofRunsOn } from './site';
import { makeMotes } from './motes';
import { CHIP, chipShapesOf, screeOf, stoneShapes } from './scree';
import { makeSmoke } from './smoke';
import { type LeafTree, makeLeaves } from './leaves';
import { makeBirds } from './birds';
import { pitchedRoof, ridgeRoll, thatchCourses, thatchRidge } from './roofs';
import { windowMaterial, windowPane } from './windows';
import { type FoeColor, foeColor } from '../teamColors';
import { SUN_DIR, type WorldVisuals, blockedForGrass, distanceToPaths } from './yard';
import { plainRng, rng } from '../rng';

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** Elevation of the animated volcanic magma moat surface rendered inside The Ashen Crucible. */
export const CRUCIBLE_MOAT_LAVA_Y = -2.2;

/** Bespoke site framing for The Ashen Crucible (~205 m volcanic-cathedral sanctuary). */
const CRUCIBLE_SITE: Site = {
  paths: [
    [0, 86, 0, 145, 4.2],
    [0, -86, 0, -145, 4.2],
  ],
  banners: [
    [-10, 86, Math.PI, 1, 6.2, 0],
    [-4.5, 86, Math.PI, 1, 6.2, 0],
    [4.5, 86, Math.PI, 1, 6.2, 0],
    [10, 86, Math.PI, 1, 6.2, 0],
    // Inner south gatehouse courtyard banners framing both central and wing arches (inner face z = +88.0)
    [-10.4, 88.2, 0, 0, 5.4, 0],
    [-5.8, 88.2, 0, 0, 5.4, 0],
    [5.8, 88.2, 0, 0, 5.4, 0],
    [10.4, 88.2, 0, 0, 5.4, 0],
    [-10, -86, 0, 0, 6.2, 1],
    [-4.5, -86, 0, 0, 6.2, 1],
    [4.5, -86, 0, 0, 6.2, 1],
    [10, -86, 0, 0, 6.2, 1],
    // Inner north gatehouse courtyard banners
    [-10.4, -88.2, Math.PI, 1, 5.4, 1],
    [-5.8, -88.2, Math.PI, 1, 5.4, 1],
    [5.8, -88.2, Math.PI, 1, 5.4, 1],
    [10.4, -88.2, Math.PI, 1, 5.4, 1],
  ],
  houses: [],
  trees: [],
  keep: false,
  spawnRing: false,
  wood: (x, z) => Math.abs(x) > 54 || Math.abs(z) > 116,
  woodRing: { from: 118, to: 165, count: 36 },
  lawns: [],
  bare: [],
  hollow: { x: 40, z: 106 },
  earthFace: 'wall',
  sunDir: [-0.34, 0.56, 0.75],
  shadow: { halfX: 52, halfZ: 108 },
};

/** Ground telegraph input accepted by `RaidOverlay.sync()` (accepts both Raid `Telegraph` and `HazardTelegraph`). */
export interface RaidTelegraphInput {
  readonly id: string | number;
  readonly shape: TelegraphShape | 'column';
  readonly pos: Vec3Like;
  readonly yaw?: number;
  /** Outer radius for circle/cone/ring, or length for line. */
  readonly radius: number;
  readonly innerRadius?: number;
  /** Full cone span in radians (e.g. 140 deg). */
  readonly angle?: number;
  /** Full line width in metres (for `line` shape). */
  readonly width?: number;
  /** Normalized fill progress in `0..1`. */
  readonly progress: number;
  readonly severity?: 'medium' | 'high';
}

/** Dynamic thermal/gale updraft volume input accepted by `RaidOverlay.sync()`. */
export interface RaidUpdraftInput {
  readonly id: string | number;
  readonly pos: Vec3Like;
  readonly radius: number;
  readonly height: number;
  readonly active: boolean;
}

/** New Oath Detonation burst event spawned into `RaidOverlay.sync()`. */
export interface RaidDetonationInput {
  readonly id?: string | number;
  readonly kind: DetonationVisualKind;
  readonly pos: Vec3Like;
  readonly radius?: number;
  readonly duration?: number;
}

/** Per-frame input bundle for `RealWorldVisuals.syncRaidVisuals()`. */
export interface RaidVisualsFrame {
  readonly raid?: RaidSceneState | RaidSnapshot | null;
  readonly bossStyle?: BossVisualStyle | null;
  readonly shrines?: readonly (RaidShrineRenderState | EmberSurgeShrine)[];
  readonly telegraphs?: readonly RaidTelegraphInput[];
  readonly updrafts?: readonly RaidUpdraftInput[];
  readonly detonations?: readonly RaidDetonationInput[];
  readonly foeColor?: FoeColor;
  readonly friendTeam?: number;
  readonly alpha?: number;
  readonly dt: number;
}

interface ActiveTelegraphEntry {
  shape: TelegraphShape;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
}

interface ActiveUpdraftEntry {
  radius: number;
  height: number;
  mesh: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
}

interface ActiveDetonationEntry {
  mesh: DetonationShockwaveMesh;
  age: number;
  duration: number;
  maxRadius: number;
}

const isEmberSurgeShrine = (s: RaidShrineRenderState | EmberSurgeShrine): s is EmberSurgeShrine =>
  'status' in s && 'spawnIndex' in s;

const toRaidSceneState = (
  raid: RaidSceneState | RaidSnapshot | null | undefined,
  extraShrines: readonly (RaidShrineRenderState | EmberSurgeShrine)[] | undefined,
  friendTeam: number,
  bossStyle?: BossVisualStyle | null,
): RaidSceneState | null => {
  const shrines: RaidShrineRenderState[] = [];
  if (extraShrines) {
    for (const s of extraShrines) {
      if (isEmberSurgeShrine(s)) {
        if (s.status === 'dormant' || s.status === 'expired') continue;
        shrines.push({
          id: `ember_shrine_${s.spawnIndex}`,
          pos: s.pos,
          active: s.status === 'open',
          captured: s.status === 'captured',
          progress: s.progress,
          ownerTeam: s.capturedByTeam ?? s.capturingTeam,
          radius: s.radius,
        });
      } else {
        shrines.push(s);
      }
    }
  }
  if (!raid) {
    return shrines.length > 0 ? { shrines, friendTeam } : null;
  }
  if ('seals' in raid && Array.isArray(raid.seals) && raid.seals.length > 0 && 'completed' in raid.seals[0]!) {
    const snap = raid as RaidSnapshot;
    const seals: RaidSealRenderState[] = snap.seals.map((seal) => ({
      id: seal.id,
      pos: seal.pos,
      radius: seal.radius,
      progress: seal.progress,
      broken: seal.completed,
      captured: seal.completed,
      contested: seal.contested,
      ownerTeam: seal.owner >= 0 ? seal.owner : seal.leader >= 0 ? seal.leader : null,
    }));
    const showBoss = snap.stage === 'boss' || snap.stage === 'extraction' || snap.stage === 'victory' || snap.stage === 'defeat';
    return {
      boss: showBoss ? snap.boss : null,
      bossStyle: bossStyle ?? null,
      mobs: snap.mobs,
      shrines,
      seals,
      friendTeam,
    };
  }
  const sceneState = raid as RaidSceneState;
  return {
    ...sceneState,
    bossStyle: bossStyle ?? sceneState.bossStyle ?? null,
    shrines: shrines.length > 0 ? [...(sceneState.shrines ?? []), ...shrines] : sceneState.shrines,
    friendTeam: sceneState.friendTeam ?? friendTeam,
  };
};

/**
 * Mode-lazy Raid & Hazard visual overlay owned by `RealWorldVisuals`.
 * Allocates zero Raid actors, Draco loaders, or telegraph shaders until `sync()` is actually
 * called with live Raid / telegraph / updraft / detonation inputs.
 */
export class RaidOverlay {
  readonly root = new THREE.Group();
  private actors: RaidActors | null = null;
  private readonly telegraphs = new Map<string, ActiveTelegraphEntry>();
  private readonly updrafts = new Map<string, ActiveUpdraftEntry>();
  private readonly detonations: ActiveDetonationEntry[] = [];
  private clock = 0;
  private disposed = false;

  constructor() {
    this.root.name = 'raid_overlay';
  }

  private ensureActors(): RaidActors {
    if (!this.actors) {
      this.actors = new RaidActors();
      this.root.add(this.actors.root);
    }
    return this.actors;
  }

  /** Explicitly warms lazy Raid 3D assets when entering Raid / Crownfall mode. */
  async warmAssets(): Promise<void> {
    if (this.disposed) return;
    await this.ensureActors().warm();
  }

  /** Spawns an expanding elemental Oath Detonation shockwave at `det.pos`. */
  spawnDetonation(det: RaidDetonationInput): void {
    if (this.disposed) return;
    const mesh = createDetonationShockwaveMesh(det.kind);
    mesh.position.set(det.pos.x, det.pos.y + 0.15, det.pos.z);
    const maxRadius = det.radius ?? 5.5;
    const duration = Math.max(0.15, det.duration ?? 0.55);
    updateDetonationShockwave(mesh, 0, maxRadius, this.clock);
    this.root.add(mesh);
    this.detonations.push({ mesh, age: 0, duration, maxRadius });
  }

  /** Synchronizes Raid actors, colorblind-safe ground telegraphs, updraft ribbons, and detonation shockwaves. */
  sync(frame: RaidVisualsFrame): void {
    if (this.disposed) return;
    const dt = Number.isFinite(frame.dt) && frame.dt >= 0 ? frame.dt : 0;
    this.clock += dt;
    const activeFoeColor: FoeColor = frame.foeColor ?? foeColor;
    const friendTeam = frame.friendTeam ?? 0;

    // 1. Raid Actors (Boss, up to 16 Mobs, Shrines, Seals) — strictly lazy!
    const sceneState = toRaidSceneState(frame.raid, frame.shrines, friendTeam, frame.bossStyle);
    if (sceneState) {
      this.ensureActors().sync(sceneState, frame.alpha ?? 1, dt);
    } else if (this.actors) {
      this.actors.sync({ boss: null, mobs: [], shrines: [], seals: [], friendTeam }, frame.alpha ?? 1, dt);
    }

    // 2. Ground Telegraph Decals (respecting foeColor + diagonal hazard stripes)
    const incomingTelegraphs = frame.telegraphs ?? (frame.raid && 'telegraphs' in frame.raid ? frame.raid.telegraphs : undefined) ?? [];
    const seenTelegraphs = new Set<string>();
    for (const tg of incomingTelegraphs) {
      const key = String(tg.id);
      seenTelegraphs.add(key);
      const shape: TelegraphShape = tg.shape === 'column' ? 'circle' : tg.shape;
      let entry = this.telegraphs.get(key);
      if (entry && entry.shape !== shape) {
        entry.mesh.geometry.dispose();
        entry.mesh.material.dispose();
        entry.mesh.removeFromParent();
        this.telegraphs.delete(key);
        entry = undefined;
      }
      if (!entry) {
        const mesh = createTelegraphDecalMesh(shape, activeFoeColor);
        this.root.add(mesh);
        entry = { shape, mesh };
        this.telegraphs.set(key, entry);
      }

      const mesh = entry.mesh;
      const mat = mesh.material;
      const yaw = tg.yaw ?? 0;
      const radius = Math.max(0.25, tg.radius);
      mesh.rotation.set(0, yaw, 0);

      if (shape === 'line') {
        const width = Math.max(0.5, tg.width ?? 2.4);
        mesh.scale.set(width * 0.5, 1, radius * 0.5);
        // Line UV fills from vUv.y = 0 (+Z) to vUv.y = 1 (-Z); offset forward along aimDir(yaw, 0).
        mesh.position.set(
          tg.pos.x - Math.sin(yaw) * (radius * 0.5),
          tg.pos.y + 0.08,
          tg.pos.z - Math.cos(yaw) * (radius * 0.5),
        );
      } else {
        mesh.scale.set(radius, 1, radius);
        mesh.position.set(tg.pos.x, tg.pos.y + 0.08, tg.pos.z);
      }

      if (shape === 'cone' && mat.uniforms.uConeHalfAngle) {
        mat.uniforms.uConeHalfAngle.value = (tg.angle ?? (140 * Math.PI) / 180) * 0.5;
      }
      if (shape === 'ring' && mat.uniforms.uRingInner) {
        const innerNorm = tg.innerRadius !== undefined ? Math.max(0.05, Math.min(0.88, tg.innerRadius / radius)) : 0.42;
        mat.uniforms.uRingInner.value = innerNorm;
      }

      const colorArg: FoeColor | number =
        tg.severity === 'medium' && activeFoeColor === 'red' ? 0xf5a623 : activeFoeColor;
      updateTelegraphDecal(mat, tg.progress, this.clock, colorArg);
    }
    for (const [key, entry] of this.telegraphs) {
      if (!seenTelegraphs.has(key)) {
        entry.mesh.geometry.dispose();
        entry.mesh.material.dispose();
        entry.mesh.removeFromParent();
        this.telegraphs.delete(key);
      }
    }

    // 3. Dynamic Updraft Wind Ribbons (e.g., Harrowmill Gale Updrafts or dynamic Surge updrafts)
    const seenUpdrafts = new Set<string>();
    for (const up of frame.updrafts ?? []) {
      const key = String(up.id);
      seenUpdrafts.add(key);
      let entry = this.updrafts.get(key);
      if (entry && (Math.abs(entry.radius - up.radius) > 0.25 || Math.abs(entry.height - up.height) > 0.25)) {
        entry.mesh.geometry.dispose();
        entry.mesh.material.dispose();
        entry.mesh.removeFromParent();
        this.updrafts.delete(key);
        entry = undefined;
      }
      if (!entry) {
        const mesh = createUpdraftRibbonMesh(Math.max(0.5, up.radius), Math.max(1, up.height));
        this.root.add(mesh);
        entry = { radius: up.radius, height: up.height, mesh };
        this.updrafts.set(key, entry);
      }
      entry.mesh.position.set(up.pos.x, up.pos.y, up.pos.z);
      entry.mesh.visible = up.active;
      updateUpdraftRibbonMaterial(entry.mesh.material, this.clock, up.active ? 0.8 : 0);
    }
    for (const [key, entry] of this.updrafts) {
      if (!seenUpdrafts.has(key)) {
        entry.mesh.geometry.dispose();
        entry.mesh.material.dispose();
        entry.mesh.removeFromParent();
        this.updrafts.delete(key);
      }
    }

    // 4. Expanding Oath Detonation Shockwave Bursts
    if (frame.detonations) {
      for (const det of frame.detonations) this.spawnDetonation(det);
    }
    for (let i = this.detonations.length - 1; i >= 0; i--) {
      const item = this.detonations[i]!;
      item.age += dt;
      const progress = item.age / item.duration;
      if (progress >= 1) {
        item.mesh.removeFromParent();
        item.mesh.dispose();
        this.detonations.splice(i, 1);
      } else {
        updateDetonationShockwave(item.mesh, progress, item.maxRadius, this.clock);
      }
    }
  }

  hitFlash(entityId: number, amount = 1.0, color = 0xfff4d4): void {
    this.actors?.hitFlash(entityId, amount, color);
  }

  getBossWeakpointWorldPos(out = new THREE.Vector3()): THREE.Vector3 | null {
    return this.actors ? this.actors.getBossWeakpointWorldPos(out) : null;
  }

  get counts(): {
    boss: number;
    mobs: number;
    shrines: number;
    seals: number;
    telegraphs: number;
    updrafts: number;
    detonations: number;
  } {
    const c = this.actors?.counts ?? { boss: 0, mobs: 0, shrines: 0, seals: 0 };
    return {
      ...c,
      telegraphs: this.telegraphs.size,
      updrafts: this.updrafts.size,
      detonations: this.detonations.length,
    };
  }

  /** Releases active Raid actors, telegraphs, updrafts, and detonations while keeping the overlay reusable on cached worlds. */
  clear(): void {
    this.actors?.dispose();
    this.actors = null;
    for (const entry of this.telegraphs.values()) {
      entry.mesh.geometry.dispose();
      entry.mesh.material.dispose();
      entry.mesh.removeFromParent();
    }
    this.telegraphs.clear();
    for (const entry of this.updrafts.values()) {
      entry.mesh.geometry.dispose();
      entry.mesh.material.dispose();
      entry.mesh.removeFromParent();
    }
    this.updrafts.clear();
    for (const item of this.detonations) {
      item.mesh.removeFromParent();
      item.mesh.dispose();
    }
    this.detonations.length = 0;
    this.clock = 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clear();
    this.root.removeFromParent();
  }
}

/**
 * Builds The Ashen Crucible's animated volcanic lava moat (`y = -2.2`), glowing gilded-ember
 * shrine/seal/throne/vent anchors, and four thermal updraft wind ribbons.
 */
export const buildCrucibleHazards = (): {
  group: THREE.Group;
  lavaMaterial: THREE.ShaderMaterial;
  update(time: number): void;
  dispose(): void;
} => {
  const group = new THREE.Group();
  group.name = 'crucible_hazards';

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const updraftMats: THREE.ShaderMaterial[] = [];
  const anchorMats: Array<{ mat: THREE.ShaderMaterial; baseOpacity: number }> = [];

  const lavaMaterial = createLavaSurfaceMaterial({
    crustScale: 0.085,
    flowSpeed: 0.055,
    shoreWidth: 0.12,
    emissiveBoost: 1.52,
  });
  const lavaGeo = new THREE.PlaneGeometry(96, 108, 1, 1).rotateX(-Math.PI / 2);
  ownedGeos.push(lavaGeo);
  ownedMats.push(lavaMaterial);
  const lavaMesh = new THREE.Mesh(lavaGeo, lavaMaterial);
  lavaMesh.name = 'crucible_lava_moat';
  lavaMesh.position.set(0, CRUCIBLE_MOAT_LAVA_Y, 0);
  lavaMesh.receiveShadow = false;
  group.add(lavaMesh);

  // Organic jagged molten basalt fissure cracks pulsing beneath the Sanctum Throne floor.
  const fissureMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * vnoise(p);
          p = mat2(1.6, 1.2, -1.2, 1.6) * p;
          a *= 0.5;
        }
        return v;
      }
      void main() {
        float r = length(vUv);
        if (r > 1.0) discard;
        // Domain-warped jagged ridge veins (organic basalt fractures, zero straight geometric spokes)
        vec2 q = vUv * 4.2;
        vec2 warp = vec2(fbm(q + vec2(1.7, 9.2)), fbm(q + vec2(8.3, 2.8)));
        float n1 = abs(fbm(q + warp * 1.45) - 0.5);
        float n2 = abs(fbm(q * 2.15 - warp * 0.85) - 0.5);
        float crack = (1.0 - smoothstep(0.008, 0.055, n1)) + 0.55 * (1.0 - smoothstep(0.006, 0.042, n2));
        // Inner molten caldera ring + smooth radial outer fade
        float radialFade = (1.0 - smoothstep(0.42, 1.0, r)) * smoothstep(0.08, 0.24, r);
        float pulse = 0.78 + 0.22 * sin(uTime * 2.1 + r * 5.0 + warp.x * 4.0);
        float intensity = clamp(crack * radialFade * pulse, 0.0, 1.25);
        if (intensity < 0.02) discard;
        vec3 col = mix(vec3(0.95, 0.24, 0.04), vec3(1.0, 0.78, 0.28), smoothstep(0.35, 1.0, intensity));
        gl_FragColor = vec4(col * 0.9, clamp(intensity * 0.72, 0.0, 0.78));
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const fissureGeo = new THREE.PlaneGeometry(25.5, 25.5, 1, 1).rotateX(-Math.PI / 2);
  ownedGeos.push(fissureGeo);
  ownedMats.push(fissureMat);
  const fissureMesh = new THREE.Mesh(fissureGeo, fissureMat);
  fissureMesh.name = 'crucible_magma_fissures';
  fissureMesh.position.set(0, CRUCIBLE_LAYOUT.throneY + 0.036, 0);
  fissureMesh.renderOrder = 3;
  group.add(fissureMesh);
  updraftMats.push(fissureMat);

  const addAnchorRing = (
    name: string,
    pos: Vec3Like,
    innerR: number,
    outerR: number,
    colorHex: number,
    opacity: number,
  ): void => {
    const padOuter = outerR * 1.18;
    const innerNorm = Math.max(0.1, (innerR / padOuter) * 0.94);
    const outerNorm = outerR / padOuter;
    const midNorm = (innerNorm + outerNorm) * 0.5;
    const halfBand = Math.max(0.035, (outerNorm - innerNorm) * 0.55);
    const mat = new THREE.ShaderMaterial({
      name: 'crucible_anchor_ring_glsl',
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: opacity },
        uColor: { value: new THREE.Color(colorHex) },
        uMid: { value: midNorm },
        uBand: { value: halfBand },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        uniform vec3 uColor;
        uniform float uMid;
        uniform float uBand;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          if (r > 1.0 || r < max(0.05, uMid - uBand * 3.0)) discard;
          float ang = atan(p.y, p.x);
          float core = exp(-pow((r - uMid) / uBand, 2.0));
          float crisp = exp(-pow((r - (uMid + uBand * 0.35)) / (uBand * 0.28), 2.0)) * 0.65;
          float runes = 0.68 + 0.32 * pow(max(0.0, 0.5 + 0.5 * cos(ang * 16.0 - uTime * 1.15)), 2.5);
          float edge = (1.0 - smoothstep(0.86, 1.0, r)) * smoothstep(0.08, 0.25, r);
          float alpha = clamp((core * runes + crisp) * edge * uOpacity, 0.0, 0.85);
          if (alpha < 0.004) discard;
          vec3 col = mix(uColor, vec3(1.0, 0.94, 0.72), crisp * 0.6);
          gl_FragColor = vec4(col * alpha * 1.15, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      toneMapped: false,
    });
    const geo = new THREE.PlaneGeometry(padOuter * 2, padOuter * 2).rotateX(-Math.PI / 2);
    ownedGeos.push(geo);
    ownedMats.push(mat);
    anchorMats.push({ mat, baseOpacity: opacity });
    const ring = new THREE.Mesh(geo, mat);
    ring.name = name;
    ring.position.set(pos.x, pos.y + 0.048, pos.z);
    ring.renderOrder = 3;
    group.add(ring);
  };

  addAnchorRing('crucible_anchor_seal_west', CRUCIBLE_LAYOUT.sealWest, 3.6, 4.1, 0xffa63d, 0.55);
  addAnchorRing('crucible_anchor_seal_east', CRUCIBLE_LAYOUT.sealEast, 3.6, 4.1, 0xffa63d, 0.55);
  addAnchorRing('crucible_anchor_boon_dais', CRUCIBLE_LAYOUT.boonDais, 2.5, 2.95, 0xffd268, 0.62);
  addAnchorRing('crucible_anchor_boss_throne', CRUCIBLE_LAYOUT.bossThrone, 4.6, 5.2, 0xff5a1f, 0.48);
  CRUCIBLE_LAYOUT.lavaVents.forEach((vent, idx) => {
    addAnchorRing(`crucible_anchor_vent_${idx}`, vent, 1.35, CRUCIBLE_LAYOUT.lavaVentRadius, 0xff4a18, 0.42);
  });

  CRUCIBLE_LAYOUT.updrafts.forEach((spot, idx) => {
    const ribbon = createUpdraftRibbonMesh(CRUCIBLE_LAYOUT.updraftRadius, CRUCIBLE_LAYOUT.updraftHeight, {
      tint: 0xff9a44,
      hot: 0xffe4a8,
      speed: 1.65,
      intensity: 0.62,
    });
    ribbon.name = `crucible_updraft_${idx}`;
    ribbon.position.set(spot.x, spot.y, spot.z);
    ownedGeos.push(ribbon.geometry);
    ownedMats.push(ribbon.material);
    updraftMats.push(ribbon.material);
    group.add(ribbon);
  });

  return {
    group,
    lavaMaterial,
    update(time: number) {
      updateLavaSurfaceMaterial(lavaMaterial, time);
      for (let i = 0; i < updraftMats.length; i++) {
        updateUpdraftRibbonMaterial(updraftMats[i]!, time + i * 0.65);
      }
      const pulse = 0.85 + 0.15 * Math.sin(time * 2.6);
      for (let i = 0; i < anchorMats.length; i++) {
        const entry = anchorMats[i]!;
        entry.mat.uniforms.uTime!.value = time + i * 0.8;
        entry.mat.uniforms.uOpacity!.value = entry.baseOpacity * pulse;
      }
    },
    dispose() {
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
      group.removeFromParent();
    },
  };
};

/** Extended world visuals returned by `buildRealWorld`, exposing live Raid/Hazard sync hooks. */
export interface RealWorldVisuals extends WorldVisuals {
  readonly raidOverlay: RaidOverlay;
  /** Live animated volcanic magma surface material on `'crucible'`, or `null` on non-lava maps. */
  readonly lavaMaterial: THREE.ShaderMaterial | null;
  /** Syncs Raid actors (Boss, 16-mob pool, Shrines, Seals), ground telegraphs, updrafts, and detonations. */
  syncRaidVisuals(frame: RaidVisualsFrame): void;
  /** Disposes Raid overlay visuals cleanly when leaving a Raid or hazard match. */
  disposeRaidVisuals(): void;
}

/** Maximum grass density multiplier supported (Ultra = 1.25; High = 1.0 preserves historical tuft count). */
export const MAX_GRASS = 1.25;

/** Re-applies all module-level mood uniforms & hero shading globals for a world (safe on cached world switches). */
export const applyWorldMoodGlobals = (mood: Mood, sunDir: readonly [number, number, number]): THREE.Color => {
  const realm = mood.realm;
  SUN_DIR.set(sunDir[0], sunDir[1], sunDir[2]).normalize();
  const [hazeHex, hazeStrength, hazeReach] = realm.sunHaze ?? [0x000000, 0, 100];
  const sunGlow = new THREE.Color(hazeHex).multiplyScalar(hazeStrength);
  setHaze(SUN_DIR, sunGlow, hazeReach);
  setGrassGlow(...(realm.grassGlow ?? [0, 4]));
  setGrassShadeLift(realm.shadeGrass ?? 0);
  setLeafGlow(...(realm.leafGlow ?? [0, 4]));
  setSunRays(SUN_DIR, ...(realm.sunRays ?? [0, 0]), hazeHex);
  realGlobals.gust.value = realm.gusts ?? 0;
  realGlobals.push.value = realm.trample ?? 0;
  setHeroRelief(realm.heroRelief ?? 0);
  const [most = 0, knee, toe] = realm.heroDarks ?? [];
  setHeroDarks(most, knee, toe);
  setHeroRimScale(realm.rimBoost ?? 1);
  return sunGlow;
};

const EMBER_VERT = /* glsl */ `
attribute vec4 seed;
uniform float emberTime;
uniform float emberPixels;
uniform float emberStrength;
varying float vEmberGlow;
varying float vEmberHue;
void main() {
  const vec3 BOX = vec3(32.0, 11.0, 32.0);
  float turn = seed.w * 6.2832;
  vec3 drift = vec3(0.45, 0.32, 0.22) * emberTime
    + vec3(sin(emberTime * 0.7 + turn) * 0.55, sin(emberTime * 0.45 + turn * 1.3) * 0.25, cos(emberTime * 0.62 + turn * 1.9) * 0.55);
  vec3 low = cameraPosition - vec3(BOX.x * 0.5, 2.5, BOX.z * 0.5);
  vec3 at = low + fract((seed.xyz * BOX + drift - low) / BOX) * BOX;
  vec4 mvPosition = viewMatrix * vec4(at, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  float far = -mvPosition.z;
  vec3 into = (at - low) / BOX;
  float edge = smoothstep(0.0, 0.16, min(min(into.x, 1.0 - into.x), min(into.z, 1.0 - into.z)))
    * smoothstep(0.0, 0.12, into.y) * smoothstep(0.0, 0.22, 1.0 - into.y)
    * smoothstep(0.7, 2.2, far);
  float dots = 0.032 * (0.65 + 0.75 * fract(seed.w * 11.17)) * emberPixels / max(far, 0.1);
  gl_PointSize = max(dots, 2.2);
  float small = min(1.0, dots / 2.2);
  float pulse = 0.55 + 0.45 * sin(emberTime * (2.6 + seed.w * 3.4) + turn * 3.0);
  vEmberGlow = edge * small * pulse * emberStrength;
  vEmberHue = fract(seed.w * 5.73);
}
`;

const EMBER_FRAG = /* glsl */ `
uniform vec3 emberTint;
varying float vEmberGlow;
varying float vEmberHue;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = dot(q, q);
  if (r > 1.0 || vEmberGlow < 0.004) discard;
  float soft = exp(-4.8 * r) - 0.01;
  vec3 col = mix(vec3(1.35, 0.42, 0.08), vec3(1.85, 1.05, 0.32), vEmberHue) * emberTint;
  gl_FragColor = vec4(col * vEmberGlow * soft, 1.0);
}
`;

let sharedEmberMat: THREE.ShaderMaterial | null = null;
const emberMoteMaterial = (): THREE.ShaderMaterial => {
  if (!sharedEmberMat) {
    sharedEmberMat = new THREE.ShaderMaterial({
      vertexShader: EMBER_VERT,
      fragmentShader: EMBER_FRAG,
      uniforms: {
        emberTime: realGlobals.time,
        emberPixels: { value: 800 },
        emberStrength: { value: 1 },
        emberTint: { value: new THREE.Vector3(1, 1, 1) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    sharedEmberMat.name = 'ember-motes';
  }
  return sharedEmberMat;
};

/** Drifting glowing ember/firefly motes visible across twilight, misty woods, and volcanic sanctums. */
const makeEmberMotes = (
  strength: number,
  tint: readonly [number, number, number] = [1, 1, 1],
  count = 720,
  seed = 41,
): { points: THREE.Points; thin(share: number): void } => {
  const rand = plainRng(seed);
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = rand();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
  const mat = emberMoteMaterial();
  const points = new THREE.Points(geo, mat);
  points.name = 'ember-motes';
  points.frustumCulled = false;
  points.renderOrder = 19;
  const size = new THREE.Vector2();
  points.onBeforeRender = (renderer, _scene, camera) => {
    const fov = (camera as THREE.PerspectiveCamera).fov ?? 70;
    renderer.getDrawingBufferSize(size);
    const target = renderer.getRenderTarget();
    const high = target ? target.height : size.y;
    mat.uniforms.emberPixels!.value = high / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    mat.uniforms.emberStrength!.value = strength;
    (mat.uniforms.emberTint!.value as THREE.Vector3).set(tint[0], tint[1], tint[2]);
  };
  return {
    points,
    thin(share) {
      geo.setDrawRange(0, Math.round(count * Math.min(1, Math.max(0, share))));
    },
  };
};

let sharedBrazierHaloMat: THREE.ShaderMaterial | null = null;
/**
 * Custom GLSL Gaussian light-pool shader (`lightPoolFalloff(r, sigma = 0.42)` from v02-02)
 * with exact zero value & zero slope at `r = 1.0`, eliminating hard glowing circle edges
 * while carrying warm firelight atmosphere even on Low quality tiers.
 */
const brazierHaloMaterial = (): THREE.ShaderMaterial => {
  if (!sharedBrazierHaloMat) {
    sharedBrazierHaloMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(1.0, 0.56, 0.2) },
        uStrength: { value: 0.52 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          #ifdef USE_INSTANCING
            vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          #else
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          #endif
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uStrength;
        varying vec2 vUv;
        void main() {
          float r = length(vUv * 2.0 - 1.0);
          if (r >= 1.0) discard;
          float gauss = exp(-(r * r) / (2.0 * 0.42 * 0.42));
          float taper = 1.0 - smoothstep(0.5, 1.0, r);
          float k = gauss * taper * uStrength;
          if (k < 0.003) discard;
          gl_FragColor = vec4(uColor * k, k);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      toneMapped: false,
    });
    sharedBrazierHaloMat.name = 'brazier-bounce';
  }
  return sharedBrazierHaloMat;
};

/** The fire in a fire bowl: its coals a little down inside the bowl's lip (see braziers.ts), and a flame of the size given. */
const bowlFire = (b: FireBowl, width: number, height: number): FlameSpot => {
  const { coals } = bowlParts(b.rim, b.foot, b.height);
  return { x: b.x, y: b.y + coals.y, z: b.z, width, height, bed: coals.radius };
};
const UP = V(0, 1, 0);
/**
 * How far short of a piece's top its body stops where a cap, a course or a floor of another stone or timber is drawn
 * over it at that height. Two faces drawn in one plane flicker in stripes as the eye moves, each winning some dots;
 * a hair's gap between them still does from across a map, where the graphics card cannot tell the two depths apart.
 */
const UNDER = 0.05;
/** How far the stone edge of a river bank stands over the ground behind it. */
const KERB = 0.03;
const TAU = Math.PI * 2;
/** The enemy's gate banners for a player who has chosen yellow for the enemy: a deep gold, as cloth dyed it would be. */
const FOE_BANNER = 0x9c7414;

type Turn = [number, number, number] | THREE.Quaternion;

interface Pile {
  position: number[];
  normal: number[];
  uv: number[];
  color: number[];
}

/** How thick a roof of tile or slate is, and one of thatch, in metres, as the solid roofs are (see shapes.ts). */
const ROOF_THICK = 0.16, THATCH_THICK = 0.3;
/** How many metres of thatch one repeat of its picture covers, and how high each course of it is. */
const THATCH_SIZE = 1.6, THATCH_COURSE = 0.42;

/** Collects shapes that bring their own texture coordinates, and makes one mesh per material. */
class Wrapped {
  private readonly piles = new Map<string, Pile>();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();

  pile(key: string): Pile {
    let pile = this.piles.get(key);
    if (!pile) {
      pile = { position: [], normal: [], uv: [], color: [] };
      this.piles.set(key, pile);
    }
    return pile;
  }

  /** Adds a shape. `gradient` darkens its foot and lightens its head, as on the painted pieces. */
  add(key: string, geo: THREE.BufferGeometry, pos: THREE.Vector3, tint: THREE.ColorRepresentation = 0xffffff, rot?: Turn, gradient: [number, number] = [1, 1]): void {
    if (rot instanceof THREE.Quaternion) this.q.copy(rot);
    else if (rot) this.q.setFromEuler(this.e.set(rot[0], rot[1], rot[2], 'YXZ'));
    else this.q.identity();
    this.m.compose(pos, this.q, V(1, 1, 1));
    const source = geo.index ? geo.toNonIndexed() : geo;
    const position = source.getAttribute('position'), normal = source.getAttribute('normal'), uv = source.getAttribute('uv');
    // A shape may shade its own parts, as a roof does its underside and its cut edges.
    const own = source.getAttribute('color');
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(this.m);
    const pile = this.pile(key);
    const color = new THREE.Color(tint);
    const v = V(0, 0, 0), n = V(0, 0, 0);
    const start = pile.position.length;
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(this.m);
      n.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize();
      pile.position.push(v.x, v.y, v.z);
      pile.normal.push(n.x, n.y, n.z);
      pile.uv.push(uv.getX(i), uv.getY(i));
      low = Math.min(low, v.y);
      high = Math.max(high, v.y);
    }
    const span = Math.max(high - low, 1e-4);
    for (let i = start + 1, j = 0; i < pile.position.length; i += 3, j++) {
      const k = gradient[0] + (gradient[1] - gradient[0]) * ((pile.position[i]! - low) / span);
      const r = own ? own.getX(j) : 1, g = own ? own.getY(j) : 1, b = own ? own.getZ(j) : 1;
      pile.color.push(color.r * k * r, color.g * k * g, color.b * k * b);
    }
  }

  /** One mesh per material. Hands over what was gathered, as `Batcher.build` does: the piles are let go. */
  build(materials: Record<string, THREE.Material>): THREE.Group {
    const group = new THREE.Group();
    for (const [key, pile] of this.piles) {
      const material = materials[key];
      if (!material) throw new Error(`No material named "${key}"`);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pile.position, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(pile.normal, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(pile.uv, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(pile.color, 3));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.name = `wrapped:${key}`;
      group.add(mesh);
    }
    this.piles.clear();
    return group;
  }
}

/** Makes a shape's texture coordinates count repeats of its picture. */
const repeats = (geo: THREE.BufferGeometry, u: number, v: number): THREE.BufferGeometry => {
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v);
  return geo;
};

/** A round wall or trunk. The picture goes a whole number of times around, so it has no seam. */
const roundWall = (rTop: number, rBottom: number, h: number, size: number, radial = 28): THREE.BufferGeometry =>
  repeats(new THREE.CylinderGeometry(rTop, rBottom, h, radial, 1, true), Math.max(1, Math.round((Math.PI * (rTop + rBottom)) / size)), h / size);

/** A pointed round roof. */
const roundRoof = (r: number, h: number, size: number, radial = 28): THREE.BufferGeometry =>
  repeats(new THREE.ConeGeometry(r, h, radial, 4, true), Math.max(2, Math.round((TAU * r * 0.6) / size)), Math.hypot(r, h) / size);

/** Gives a flat shape texture coordinates from its own X and Y, in repeats per metre. */
const planar = (geo: THREE.BufferGeometry, perMetre: number): THREE.BufferGeometry => {
  const position = geo.getAttribute('position') as THREE.BufferAttribute;
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uv[i * 2] = position.getX(i) * perMetre;
    uv[i * 2 + 1] = position.getY(i) * perMetre;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
};

/**
 * Part of a ball seen from inside, with a panorama laid on it so that the sun in the picture stands
 * where the world's sun does. `lowest` is how far below the horizon the picture reaches, in degrees.
 */
const panoramaGeo = (radius: number, sunAcross: number, lowest: number): THREE.BufferGeometry => {
  const cols = 72, rows = 18;
  const sunTurn = Math.atan2(SUN_DIR.x, SUN_DIR.z);
  const position: number[] = [], uv: number[] = [], index: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const elevation = THREE.MathUtils.degToRad(90 - (90 + lowest) * (j / rows));
    for (let i = 0; i <= cols; i++) {
      // Seen from inside, a panorama reads left to right as you turn to the right.
      const turn = sunTurn - TAU * (i / cols - sunAcross);
      position.push(Math.sin(turn) * Math.cos(elevation) * radius, Math.sin(elevation) * radius, Math.cos(turn) * Math.cos(elevation) * radius);
      uv.push(i / cols, 1 - j / rows);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i, b = a + cols + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  return geo;
};

const smoothNoise = (x: number, y: number): number => {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
/** Layered noise from 0 to 1. `ridged` folds each layer into sharp crests, as on mountains. */
const layered = (x: number, y: number, octaves: number, ridged = false): number => {
  let sum = 0, weight = 0, amp = 0.5, freq = 1;
  for (let o = 0; o < octaves; o++) {
    const n = smoothNoise(x * freq + o * 17.3, y * freq - o * 9.1);
    sum += amp * (ridged ? 1 - Math.abs(2 * n - 1) : n);
    weight += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / weight;
};

/** How many trees stand along a river's banks past the towns, and how far from the middle of the map, east and west, they start and end. */
const RIVER_TREES = 110;
const RIVER_FROM = 108;
const RIVER_TO = 160;

/** The sky's fill on the far land, in linear light. */
const LAND_SKY = new THREE.Color(0.3, 0.38, 0.5);

/**
 * The land beyond the trees: meadow that rolls up into wooded hills and then bare mountains with snow
 * on the tallest. It is too far to need real light, so its colours, the haze of distance and the sunlit
 * air are worked out once here for each corner and kept with it; the sun on it is worked out for each dot
 * by its material (see farLand.ts).
 */
/** Where the far land begins and ends, in metres from the middle of the map. */
const LAND_INNER = 124, LAND_OUTER = 600;
/** How far a river valley's floor lies above the map's flat ground, past the map, in metres. */
const VALLEY_FLOOR = 1.2;

/** How far east and west of the middle of the map a river runs straight, past the towns and the woods on its banks, in metres. */
export const BEND_FROM = 175;

/**
 * How far north or south of the map's middle line a river's valley has wound at `x`, in metres: none by the map,
 * and beyond it away round the hills, one way downstream and the other way up, so from the bridge the river
 * is lost to sight behind a hill instead of running on to the end of sight as straight as a canal.
 */
export const riverBend = (x: number): number => {
  const k = THREE.MathUtils.smoothstep(Math.abs(x), BEND_FROM, BEND_FROM + 260);
  return x > 0 ? 150 * k : -130 * k;
};

/**
 * The height of the far land at a spot, from its gentle hills near the map to the mountains; with a river
 * `valley` wide running east and west through the middle, the land opens into a valley for it, which winds
 * away out of sight past the map (see `riverBend`).
 */
export const landHeight = (x: number, z: number, valley = 0): number => {
  const r = Math.hypot(x, z);
  const t = (r - LAND_INNER) / (LAND_OUTER - LAND_INNER);
  const hills = THREE.MathUtils.smoothstep(t, 0, 0.14) * (5 + 26 * layered(x * 0.011, z * 0.011, 5));
  // The range is tallest to the north, behind the keep.
  const north = 0.5 + 0.5 * Math.max(0, -z / Math.max(r, 1));
  const peaks = THREE.MathUtils.smoothstep(t, 0.3, 0.72) * (20 + 165 * Math.pow(layered(x * 0.0042 + 3.1, z * 0.0042 + 1.7, 7, true), 1.6)) * north;
  if (!valley) return hills + peaks - 1;
  // Its bed lies under the water.
  const across = Math.abs(z - riverBend(x));
  const open = THREE.MathUtils.smoothstep(across, valley, valley * 2.8);
  const sides = (hills + peaks) * open - 1 - (1 - open) * 2.5;
  // Past the map, the valley's floor lies a little above the flat ground the map stands on, so it is drawn
  // as land in the far land's own haze, not as ground lost in the map's, and falls away into the river at its banks.
  // By the map it stays under the map's ground, never level with it, so the two never fight to be seen.
  const above = THREE.MathUtils.lerp(-1, VALLEY_FLOOR, THREE.MathUtils.smoothstep(r, LAND_INNER + 6, LAND_INNER + 46));
  const floor = THREE.MathUtils.lerp(-3.5, above, THREE.MathUtils.smoothstep(across, valley, valley + 4));
  return Math.max(sides, floor);
};

export const landGeo = (nearHaze: THREE.Color, farHaze: THREE.Color, rock: THREE.Color, snow: THREE.Color, fogDensity: number, valley = 0, sunGlow = new THREE.Color(0, 0, 0)): THREE.BufferGeometry => {
  const around = 640, rings = 96;
  const inner = LAND_INNER, outer = LAND_OUTER;
  const heightAt = (x: number, z: number): number => landHeight(x, z, valley);
  const position: number[] = [], index: number[] = [];
  for (let j = 0; j <= rings; j++) {
    const r = inner + (outer - inner) * Math.pow(j / rings, 1.25);
    for (let i = 0; i < around; i++) {
      const a = (i / around) * TAU;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      position.push(x, heightAt(x, z), z);
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < around; i++) {
      const a = j * around + i, b = j * around + ((i + 1) % around), c = a + around, d = b + around;
      index.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const normal = geo.getAttribute('normal') as THREE.BufferAttribute;
  const count = position.length / 3;
  const colors = new Float32Array(count * 3), hazes = new Float32Array(count * 4), airs = new Float32Array(count * 3), woods = new Float32Array(count);
  const meadow = new THREE.Color(0.1, 0.15, 0.045), wood = new THREE.Color(0.035, 0.07, 0.028);
  const c = new THREE.Color(), haze = new THREE.Color(), n = V(0, 0, 0), ray = V(0, 0, 0);
  for (let i = 0; i < count; i++) {
    const x = position[i * 3]!, y = position[i * 3 + 1]!, z = position[i * 3 + 2]!;
    n.fromBufferAttribute(normal, i);
    if (n.y < 0) {
      n.negate();
      normal.setXYZ(i, n.x, n.y, n.z);
    }
    const patch = layered(x * 0.02 + 40, z * 0.02 - 12, 3);
    // Woods in patches on the lower slopes, bare rock where it is high or steep, snow on the tops.
    const trees = Math.max(THREE.MathUtils.smoothstep(patch, 0.4, 0.58), THREE.MathUtils.smoothstep(y, 18, 40));
    const bare = THREE.MathUtils.smoothstep(y + (1 - n.y) * 110 + patch * 30, ROCK_FROM, ROCK_BY);
    c.copy(meadow).lerp(wood, trees);
    c.lerp(rock, bare);
    c.lerp(snow, THREE.MathUtils.smoothstep(y + patch * 24 - (1 - n.y) * 80, SNOW_FROM, SNOW_BY));
    // How much of the corner is woodland, for the trees drawn dot by dot (see farLand.ts). Not on the river's bed.
    woods[i] = y > -0.5 ? trees * (1 - bare) : 0;
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
    // The same haze as the ground wears, but never so thick that the mountains are lost in it.
    const far = Math.hypot(x, z);
    const fog = 1 - Math.exp(-Math.pow(fogDensity * far, 2));
    haze.copy(nearHaze).lerp(farHaze, THREE.MathUtils.smoothstep(far, 150, 420));
    // Warmer and brighter where it lies toward the sun, as the haze over the yard is (see haze.ts).
    ray.set(x, y - 1.6, z).normalize();
    const shine = hazeShine(ray.dot(SUN_DIR));
    hazes[i * 4] = haze.r + sunGlow.r * shine;
    hazes[i * 4 + 1] = haze.g + sunGlow.g * shine;
    hazes[i * 4 + 2] = haze.b + sunGlow.b * shine;
    hazes[i * 4 + 3] = Math.min(fog, 0.46 + far * 0.0005);
    const air = shine * hazeAir(far);
    airs[i * 3] = sunGlow.r * air;
    airs[i * 3 + 1] = sunGlow.g * air;
    airs[i * 3 + 2] = sunGlow.b * air;
  }
  normal.needsUpdate = true;
  // Hollows and crests: how far each corner lies below or above the ones round it, for the far land's light.
  const hollows = new Float32Array(count);
  for (let j = 0; j <= rings; j++) {
    for (let i = 0; i < around; i++) {
      const at = j * around + i;
      const near = [j * around + ((i + 1) % around), j * around + ((i + around - 1) % around)];
      if (j > 0) near.push(at - around);
      if (j < rings) near.push(at + around);
      let sum = 0, gap = 0;
      for (const k of near) {
        sum += position[k * 3 + 1]!;
        gap += Math.hypot(position[k * 3]! - position[at * 3]!, position[k * 3 + 2]! - position[at * 3 + 2]!);
      }
      const rise = position[at * 3 + 1]! - sum / near.length;
      hollows[at] = THREE.MathUtils.clamp(1 + (rise / (gap / near.length)) * 1.5, 0.55, 1.2);
    }
  }
  geo.setAttribute('landHollow', new THREE.BufferAttribute(hollows, 1));
  geo.setAttribute('landWood', new THREE.BufferAttribute(woods, 1));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('landHaze', new THREE.BufferAttribute(hazes, 4));
  geo.setAttribute('landAir', new THREE.BufferAttribute(airs, 3));
  return geo;
};

/** How far down the tall sky picture reaches below the horizon, in degrees (it keeps the top 1152 of 2048 rows). */
const SKY_LOWEST = (1152 / 2048) * 180 - 90;

const STONE: Shade = { vary: 0.05, gradient: [0.84, 1.02] };
const TIMBER: Shade = { vary: 0.1, hueVary: 0.01, gradient: [0.88, 1.03] };

/**
 * `matchOnly` are pieces that are only stood up for a match. `keepClear` says where something else stands
 * (a prop's model, say), so that no grass or flowers are grown through it.
 */
export const buildRealWorld = (
  map: MapDef,
  shadowMapSize: number,
  mood: Mood,
  matchOnly: Piece[] = [],
  keepClear: (x: number, z: number) => boolean = () => false,
  siteArg: Site = YARD_SITE,
): RealWorldVisuals => {
  const site = map.id === 'crucible' && siteArg === YARD_SITE ? CRUCIBLE_SITE : siteArg;
  const realm = mood.realm;
  const group = new THREE.Group();
  group.name = 'world';
  const effectiveSunDir: readonly [number, number, number] = mood === DEFAULT_MOOD && site.sunDir ? site.sunDir : mood.sunDir;
  const sunGlow = applyWorldMoodGlobals(mood, effectiveSunDir);
  const yard = site === YARD_SITE;
  const random = rng(20261130);
  const rand = (lo: number, hi: number): number => lo + (hi - lo) * random();
  /** A surface's tint, which may also lift a stone that was photographed darker than it is wanted. */
  const tint = (key: string): THREE.Color => new THREE.Color(realm.tint[key] ?? 0xffffff).multiplyScalar(realm.lift?.[key] ?? 1);

  // ----------------------------------------------------------- materials
  const [wallSet, wallSize] = realm.wall;
  const [dressedSet, dressedSize] = realm.dressed;
  const [pavingSet, pavingSize] = realm.paving;
  const [roofSet, roofSize] = realm.roof;
  const [slateSet, slateSize] = realm.towerRoof;
  const mats: Record<string, THREE.Material> = {
    wall: realMaterial({ set: wallSet, size: wallSize, color: tint('wall'), relief: 1.3, weather: 1 }),
    dressed: realMaterial({ set: dressedSet, size: dressedSize, color: tint('dressed'), weather: 1 }),
    plank: realMaterial({ set: 'weathered_brown_planks', size: 1.9, color: tint('timber'), relief: 1.2 }),
    deck: realMaterial({ set: 'weathered_brown_planks', size: 1.9, color: tint('timber'), relief: 1.2, turn: true }),
    post: realMaterial({ set: 'rough_wood', size: 1.5, color: 0xcbb9a2, relief: 1.2 }),
    beam: realMaterial({ set: 'rough_wood', size: 1.5, color: 0x7d6b5c, relief: 1.2 }),
    plaster: realMaterial({ set: 'white_rough_plaster', size: 3.2, color: tint('plaster'), blotch: 0.15, weather: 0.7 }),
    hay: realMaterial({ set: 'thatch_roof_angled', size: 1.1, blotch: 0.15 }),
    sack: realMaterial({ set: 'hessian_380', size: 0.7, color: 0xb5a58a }),
    iron: realMaterial({ set: 'rusty_metal_04', size: 1.3, color: 0x77726c, metalness: 1, roughness: 0.9 }),
    // The fire bowls: wrought iron, and the shrine's great bowl in old bronze; the fuel in them (see braziers.ts).
    brazier: realMaterial({ set: 'rusty_metal_04', size: 0.8, color: 0x7e7972, metalness: 0.85, roughness: 0.78, sooted: true }),
    bronze: realMaterial({ set: 'rusty_metal_04', size: 1.1, color: 0xc29c64, metalness: 1, roughness: 0.5, sooted: true }),
    char: charMaterial(1),
    shrineChar: charMaterial(1),
    inlay: new THREE.MeshStandardMaterial({ color: 0x9c7a3c, roughness: 0.42, metalness: 0.85, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xb08a3e, roughness: 0.35, metalness: 0.9, vertexColors: true }),
    // What the match maps add: paving on a built floor, turf on raised ground, field walls, and things in shade.
    // The cobbles were photographed dark; a street between houses wants them light, or it is a gloomy one.
    paving: realMaterial({ set: pavingSet, size: pavingSize, color: new THREE.Color(1.5, 1.42, 1.3), walked: true }),
    turf: realMaterial({ set: 'forrest_ground_01', size: 3.2, color: tint('field'), blotch: 0.3, lawn: true }),
    rubble: realMaterial({ set: wallSet, size: 1.5, color: 0xc9c2b4, relief: 1.6, weather: 1 }),
    // The wood's own stone: rocks and boulders, grey and gone green.
    mossy: realMaterial({ set: 'mossy_rock', size: 3.2, color: 0xe2ddd0, relief: 1.5 }),
    // A quarry's pale stone, scored by the picks that cut it, and the chips and dust they left on its floor. Only
    // asked for where there is a quarry, so that no other map waits for their pictures.
    ...(map.pieces.some((p) => p.style === 'cut' || p.style === 'hewn')
      ? {
          // Weathered as the walls are: damp at the foot, streaked where rain runs off the top (see weather.ts).
          quarry: realMaterial({ set: 'quarry_wall', size: 1.8, color: new THREE.Color(1.16, 1.12, 1.06), relief: 0.9, blotch: 0.28, weather: 1 }),
          // Stone lately cut or split off, clean of the weather: the dressed blocks and the waste at the faces' feet.
          hewn: realMaterial({ set: 'quarry_wall', size: 1.8, color: new THREE.Color(1.16, 1.12, 1.06), relief: 0.9, blotch: 0.28 }),
          spalls: realMaterial({ set: 'rock_ground', size: 1.5, relief: 1.2, blotch: 0.3, walked: true }),
        }
      : {}),
    rooftile: realMaterial({ set: roofSet, size: roofSize, color: tint('roof') }),
    dark: new THREE.MeshStandardMaterial({ color: 0x15110d, roughness: 1, metalness: 0, vertexColors: true }),
    vine: new THREE.MeshStandardMaterial({ color: 0x2c3a1a, roughness: 1, metalness: 0, vertexColors: true }),
    // Glass with a lit room behind it.
    glass: windowMaterial(realm.windowGlow),
  };
  // A quarry's waste is its split stone, only drawn apart (see the scree below).
  if (mats.hewn) mats.scree = mats.hewn;
  const wraps: Record<string, THREE.Material> = {
    towerWall: wrappedMaterial({ set: wallSet, color: tint('wall'), relief: 1.3, weather: 1 }),
    tiles: wrappedMaterial({ set: roofSet, color: tint('roof'), side: THREE.DoubleSide }),
    slate: wrappedMaterial({ set: slateSet, color: tint('slate'), side: THREE.DoubleSide }),
    bark: wrappedMaterial({ set: 'bark_brown_02', color: 0xb8ada0 }),
    // Straw weathered a season or two, laid in courses (see roofs.ts).
    thatch: thatchCourses(wrappedMaterial({ set: 'thatch_roof_angled', color: 0xe4dacb, side: THREE.DoubleSide }), THATCH_COURSE / THATCH_SIZE),
    sail: wrappedMaterial({ set: 'rough_linen', side: THREE.DoubleSide, roughness: 0.95 }),
    cloth: wrappedMaterial({ set: 'rough_linen', side: THREE.DoubleSide, sway: 0.5, swayPivot: 4.3, roughness: 0.95 }),
    pennant: wrappedMaterial({ set: 'rough_linen', side: THREE.DoubleSide, sway: 0.6, swayPivot: 16.5, roughness: 0.95 }),
    leaves: leafMaterial('leaves/green.webp', 0.5),
    leavesAutumn: leafMaterial('leaves/autumn.webp', 0.5),
  };

  let solid = new Batcher(11);
  const scenery = new Batcher(23);
  // Each window looks into a room of its own.
  let rooms = 0;
  const room = (): number => (rooms++ * 0.618034) % 1;
  const wrapped = new Wrapped();
  const flamePoints: THREE.Vector3[] = [];
  /** The fire in each fire bowl, and in each shrine's great bowl. */
  const bowlFires: FlameSpot[] = [];
  const shrineFires: FlameSpot[] = [];
  /** Where a shrine's fire burns, and where a windmill stands. */
  const shrinePoints: THREE.Vector3[] = [];
  const mills: THREE.Vector3[] = [];

  // --------------------------------------------------------------- ground
  const groundMaterial = realGround({
    field: { set: 'forrest_ground_01', size: 3.2 },
    path: { set: pavingSet, size: pavingSize },
    fringe: { set: 'grass_path_2', size: 2.4 },
    segments: site.paths.map(([x1, z1, x2, z2]) => new THREE.Vector4(x1, z1, x2, z2)),
    widths: site.paths.map((p) => p[4]),
    fieldColor: tint('field'),
  });
  const lay = (width: number, depth: number, z: number, x = 0): void => {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(width, depth, 1, 1).rotateX(-Math.PI / 2), groundMaterial);
    ground.position.set(x, 0, z);
    ground.receiveShadow = true;
    ground.name = 'ground';
    group.add(ground);
  };
  /** The river's ripples, which drift, and its mirroring material where the look has one. */
  let ripples: THREE.Texture | null = null;
  let river: THREE.MeshStandardMaterial | null = null;
  if (site.water) {
    // A river runs under the map: water from hill to hill, and the ground only on its two banks.
    const { level, bank } = site.water;
    // Only as far east and west as the river runs straight: past that the far land lays its own banks, round its bends.
    const far = 900;
    for (const s of [-1, 1]) lay(2 * BEND_FROM, far - bank, s * (bank + (far - bank) / 2));
    // The ripples are many small waves of different lengths, most of them running with the stream, summed
    // into one picture that repeats without a seam. No two are alike enough for the eye to find the repeat.
    const SIZE = 512;
    const tile = document.createElement('canvas');
    tile.width = tile.height = SIZE;
    const pen = tile.getContext('2d')!;
    const picture = pen.createImageData(SIZE, SIZE);
    const dice = rng(4471);
    const waves: Array<[number, number, number, number]> = [];
    for (let i = 0; i < 30; i++) {
      const fx = Math.round((dice() * 2 - 1) * 14), fy = Math.round((dice() < 0.5 ? -1 : 1) * (3 + dice() * 34));
      waves.push([fx, fy, 1 / Math.pow(Math.hypot(fx, fy), 1.15), dice() * TAU]);
    }
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      let dx = 0, dy = 0;
      for (const [fx, fy, a, ph] of waves) {
        const lean = a * Math.cos(((x * fx + y * fy) / SIZE) * TAU + ph);
        dx += lean * fx;
        dy += lean * fy;
      }
      const n = V(-dx * 0.11, -dy * 0.11, 1).normalize();
      const i = (y * SIZE + x) * 4;
      picture.data[i] = (n.x * 0.5 + 0.5) * 255;
      picture.data[i + 1] = (n.y * 0.5 + 0.5) * 255;
      picture.data[i + 2] = (n.z * 0.5 + 0.5) * 255;
      picture.data[i + 3] = 255;
    }
    pen.putImageData(picture, 0, 0);
    ripples = new THREE.CanvasTexture(tile);
    ripples.wrapS = ripples.wrapT = THREE.RepeatWrapping;
    ripples.anisotropy = 8;
    ripples.repeat.set(44, 44);
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(1800, 1800, 1, 1).rotateX(-Math.PI / 2),
      realm.water
        ? (river = waterMaterial(ripples, { ripple: realm.water[0], calm: realm.water[1], blur: realm.water[2] }))
        : new THREE.MeshStandardMaterial({ color: 0x33524d, roughness: 0.2, metalness: 0, normalMap: ripples, normalScale: new THREE.Vector2(0.5, 0.5), envMapIntensity: 0.85 }),
    );
    water.position.y = level;
    water.receiveShadow = true;
    water.name = 'water';
    group.add(water);
  } else if (site.hollow) {
    // A quarry cut into the land: the ground all round it, and none over it, where the map's own floors are drawn.
    const { x: hx, z: hz } = site.hollow;
    const far = 900;
    for (const s of [-1, 1]) {
      lay(2 * far, far - hz, s * (hz + (far - hz) / 2));
      lay(far - hx, 2 * hz, 0, s * (hx + (far - hx) / 2));
    }
  } else lay(1800, 1800, 0);

  // ----------------------------------------------------- the solid pieces
  const quat = (piece: BoxPiece): THREE.Quaternion => new THREE.Quaternion(piece.rot.x, piece.rot.y, piece.rot.z, piece.rot.w);
  const local = (piece: BoxPiece, x: number, y: number, z: number): THREE.Vector3 => V(x, y, z).applyQuaternion(quat(piece)).add(V(piece.pos.x, piece.pos.y, piece.pos.z));
  const box = (w: number, h: number, d: number): THREE.BufferGeometry => chunkyBox(w, h, d, 0.04);

  const dressWall = (piece: BoxPiece): void => {
    const alongX = piece.half.x > piece.half.z;
    const length = 2 * (alongX ? piece.half.x : piece.half.z);
    const thick = 2 * (alongX ? piece.half.z : piece.half.x);
    const height = 2 * piece.half.y;
    const foot = piece.pos.y - piece.half.y;
    const course = (key: string, len: number, h: number, depth: number, along: number, y: number, shade: Shade): void =>
      solid.add(key, alongX ? box(len, h, depth) : box(depth, h, len), alongX ? V(piece.pos.x + along, y, piece.pos.z) : V(piece.pos.x, y, piece.pos.z + along), shade);
    // The wall stops inside its top course: ending level with it, the two fought over every dot of the walk along the top.
    course('wall', length, height - UNDER, thick, 0, foot + (height - UNDER) / 2, { gradient: [0.8, 1.02] });
    // A footing that the damp has darkened, and a dressed course along the walk.
    course('wall', length + 0.06, 0.6, thick + 0.24, 0, foot + 0.3, { tint: 0xcfc8bd, gradient: [0.74, 0.92] });
    course('dressed', length + 0.08, 0.2, thick + 0.26, 0, foot + height - 0.1, { gradient: [0.96, 1.04] });
    // The merlons stand where the rules have them (see `merlonsOf`), as solid as they look.
    for (const m of merlonsOf(piece)) {
      const [mw, md] = [2 * m.half.x, 2 * m.half.z];
      solid.add('wall', box(mw, 0.8, md), V(m.pos.x, foot + height + 0.4, m.pos.z), { vary: 0.06, gradient: [0.98, 1.06] });
      solid.add('dressed', box(mw + 0.1, 0.09, md + 0.1), V(m.pos.x, foot + height + 0.845, m.pos.z), {});
    }
  };

  const dressTower = (piece: CylinderPiece): void => {
    const { x, z } = piece.pos;
    const h = 8.8, r = piece.radius;
    wrapped.add('towerWall', roundWall(r, r + 0.22, h, wallSize), V(x, h / 2, z), 0xffffff, undefined, [0.78, 1.03]);
    // The crown of the tower steps out on a ring, with battlements round it.
    wrapped.add('towerWall', roundWall(r + 0.36, r + 0.08, 0.7, wallSize), V(x, h - 0.1, z));
    scenery.add('dressed', new THREE.CylinderGeometry(r + 0.42, r + 0.4, 0.16, 28), V(x, h + 0.33, z), {});
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      solid.add('wall', box(0.9, 0.8, 0.5), V(x + Math.cos(a) * (r + 0.12), h + 0.8, z + Math.sin(a) * (r + 0.12)), STONE, [0, -a + Math.PI / 2, 0]);
    }
    wrapped.add('slate', roundRoof(r + 0.3, 5.4, slateSize), V(x, h + 0.55 + 2.7, z), 0xffffff, undefined, [0.86, 1.06]);
    scenery.add('beam', new THREE.CylinderGeometry(0.05, 0.06, 3, 8), V(x, h + 6.8, z), {});
    scenery.add('brass', new THREE.SphereGeometry(0.14, 12, 8), V(x, h + 8.35, z), {});
    wrapped.add('pennant', planar(trianglesGeo([0, 0.45, 0, 0, -0.45, 0, 1.7, 0, 0]), 2), V(x, h + 7.7, z), mood.banners[0], [0, rand(0, 6), 0]);
  };

  // The top of every chimney, for the smoke, and every tree's crown, for the falling leaves.
  const chimneys: THREE.Vector3[] = [];
  const leafTrees: LeafTree[] = [];
  // A timber-framed house. Those beyond the walls are only looked at; those of a town are also solid pieces.
  const house = (x: number, z: number, yaw: number, w: number, d: number, wallH: number, roofH: number, roof: 'roofRed' | 'roofTeal', baseY = 0, footing = 'wall', chimney?: { x: number; z: number }): void => {
    const origin = V(x, baseY, z);
    const at = (lx: number, ly: number, lz: number): THREE.Vector3 => V(lx, ly, lz).applyAxisAngle(UP, yaw).add(origin);
    const rot: [number, number, number] = [0, yaw, 0];
    scenery.add(footing, box(w + 0.4, 1.1, d + 0.4), at(0, 0.55, 0), { gradient: [0.8, 0.98] }, rot);
    scenery.add('plaster', box(w, wallH, d), at(0, 1.1 + wallH / 2, 0), { vary: 0.04, gradient: [0.86, 1.03] }, rot);
    const top = 1.1 + wallH;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      scenery.add('beam', box(0.3, wallH + 0.1, 0.3), at(sx * (w / 2 - 0.09), 1.1 + wallH / 2, sz * (d / 2 - 0.09)), {}, rot);
    }
    const window = (lx: number, lz: number, facing: number): void => {
      const y = 1.1 + wallH * 0.32;
      const turn: [number, number, number] = [0, yaw + facing, 0];
      scenery.add('glass', windowPane(0.8, 1.05, room()), at(lx, y, lz), {}, turn);
      const outward = V(Math.sin(facing), 0, Math.cos(facing)).multiplyScalar(0.03);
      const frame = (fw: number, fh: number, ox: number, oy: number): void => {
        const across = V(Math.cos(facing), 0, -Math.sin(facing)).multiplyScalar(ox);
        scenery.add('beam', box(fw, fh, 0.1), at(lx + outward.x + across.x, y + oy, lz + outward.z + across.z), {}, turn);
      };
      frame(1.0, 0.11, 0, -0.58);
      frame(1.0, 0.11, 0, 0.58);
      frame(0.1, 1.2, -0.45, 0);
      frame(0.1, 1.2, 0.45, 0);
      frame(0.06, 1.1, 0, 0);
      frame(0.84, 0.05, 0, 0.05);
    };
    for (const sz of [-1, 1]) {
      for (const y of [1.25, 1.1 + wallH * 0.58, top - 0.12]) scenery.add('beam', box(w + 0.1, 0.24, 0.18), at(0, y, sz * (d / 2 + 0.02)), {}, rot);
      for (const lx of [-w / 4, w / 4]) window(lx, sz * (d / 2 + 0.03), sz > 0 ? 0 : Math.PI);
      // A brace in each upper bay, as on a timber frame.
      for (const sx of [-1, 1]) {
        scenery.add('beam', box(0.16, wallH * 0.5, 0.14), at(sx * (w / 2 - 0.75), 1.1 + wallH * 0.79, sz * (d / 2 + 0.02)), {}, [0, yaw, sx * 0.5]);
      }
    }
    for (const sx of [-1, 1]) {
      for (const y of [1.25, 1.1 + wallH * 0.58, top - 0.12]) scenery.add('beam', box(0.18, 0.24, d + 0.1), at(sx * (w / 2 + 0.02), y, 0), {}, rot);
      window(sx * (w / 2 + 0.03), 0, sx > 0 ? Math.PI / 2 : -Math.PI / 2);
      for (const lz of [-d / 4, d / 4]) scenery.add('beam', box(0.14, wallH * 0.42, 0.16), at(sx * (w / 2 + 0.02), 1.1 + wallH * 0.79, lz), {}, rot);
    }
    // The gables, the roof over them, a ridge and a chimney.
    scenery.add('plaster', roofGeo(w, roofH * (w / (w + 1.4)), d - 0.05, 0), at(0, top, 0), { gradient: [0.9, 1.03] }, rot);
    const rw = w + 1.4, rd = d + 1.5;
    const tiled = roof === 'roofRed';
    wrapped.add(tiled ? 'tiles' : 'slate', pitchedRoof(rw, roofH, rd, tiled ? roofSize : slateSize, ROOF_THICK), at(0, top - 0.15, 0), 0xffffff, rot, [0.9, 1.05]);
    wrapped.add(tiled ? 'tiles' : 'slate', ridgeRoll(rw, roofH, rd + 0.1, tiled ? roofSize : slateSize), at(0, top - 0.15, 0), 0xffffff, rot, [1, 1]);
    const pitch = Math.atan2(roofH, rw / 2), slope = Math.hypot(rw / 2, roofH);
    for (const sz of [-1, 1]) for (const sx of [-1, 1]) {
      scenery.add('beam', box(slope + 0.1, 0.22, 0.09), at(sx * (rw / 4), top - 0.15 + roofH / 2 - 0.09, sz * (rd / 2)), {}, [0, yaw, -sx * pitch]);
    }
    const stack = chimney ? V(chimney.x, 0, chimney.z) : at(w * 0.22, 0, d * 0.2);
    scenery.add('wall', box(0.8, roofH * 0.8, 0.8), V(stack.x, baseY + top + roofH * 0.55, stack.z), STONE, rot);
    scenery.add('dressed', box(0.95, 0.12, 0.95), V(stack.x, baseY + top + roofH * 0.95, stack.z), {}, rot);
    chimneys.push(V(stack.x, baseY + top + roofH * 0.95 + 0.06, stack.z));
  };

  // Trees: a trunk and limbs in bark, and a crown of leafy branches on crossed cards.
  const leafCard = (key: string, root: THREE.Vector3, out: THREE.Vector3, size: number, centre: THREE.Vector3, radii: THREE.Vector3, shade: number, tone: THREE.Color): void => {
    const pile = wrapped.pile(key);
    const side = V(rand(-1, 1), rand(-1, 1), rand(-1, 1)).cross(out).normalize().multiplyScalar(size / 2);
    const tip = out.clone().multiplyScalar(size);
    const corners = [root.clone().sub(side), root.clone().add(side), root.clone().add(side).add(tip), root.clone().sub(side).add(tip)];
    const cell = Math.floor(rand(0, 4));
    const u0 = (cell % 2) * 0.5 + 0.004, v0 = Math.floor(cell / 2) * 0.5 + 0.004;
    const coords = [[u0, v0], [u0 + 0.492, v0], [u0 + 0.492, v0 + 0.492], [u0, v0 + 0.492]];
    const n = V(0, 0, 0);
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const c = corners[i]!;
      // Every card is shaded as part of one round crown, so the tree is lit as a mass, not as flat cards.
      n.copy(c).sub(centre).divide(radii).normalize().lerp(UP, 0.3).normalize();
      const k = shade * (i >= 2 && i !== 3 ? 1.12 : 1) * (i < 2 ? 0.86 : 1);
      pile.position.push(c.x, c.y, c.z);
      pile.normal.push(n.x, n.y, n.z);
      pile.uv.push(coords[i]![0]!, coords[i]![1]!);
      pile.color.push(tone.r * k, tone.g * k, tone.b * k);
    }
  };
  const tone = new THREE.Color();
  const crown = (key: string, centre: THREE.Vector3, radii: THREE.Vector3, cards: number, size: number): void => {
    for (let i = 0; i < cards; i++) {
      const y = rand(-0.35, 1), a = rand(0, TAU), r = Math.sqrt(1 - y * y);
      const dir = V(Math.cos(a) * r, y, Math.sin(a) * r);
      const depth = Math.pow(random(), 0.55);
      const root = dir.clone().multiply(radii).multiplyScalar(0.15 + 0.62 * depth).add(centre);
      const out = dir.clone().add(V(rand(-0.4, 0.4), rand(0.1, 0.6), rand(-0.4, 0.4))).normalize();
      tone.setHSL(0, 0, rand(0.82, 1), THREE.SRGBColorSpace);
      // Branches in the heart of the crown sit in the shade of the ones outside them.
      leafCard(key, root, out, size * rand(0.8, 1.25), centre, radii, 0.42 + 0.62 * depth, tone);
    }
  };
  /** A tree; one `far` off is drawn plainer, with no limbs under its crown and no falling leaves, too far to see either. */
  const tree = (x: number, z: number, s: number, autumn: boolean, cards: number, baseY = 0, far = false): void => {
    const trunkH = rand(3.4, 4.6) * s;
    const r0 = 0.36 * s;
    const profile = [[1.7, 0], [1.2, 0.25], [1.02, 0.7], [0.92, trunkH * 0.5], [0.78, trunkH], [0.5, trunkH + 1.2 * s]].map(([k, y]) => new THREE.Vector2(r0 * k!, y!));
    const trunk = repeats(new THREE.LatheGeometry(profile, far ? 7 : 12), 2, (trunkH + 1.2 * s) / 1.8);
    wrapped.add('bark', trunk, V(x, baseY - 0.05, z), 0xffffff, [rand(-0.05, 0.05), rand(0, 6), rand(-0.05, 0.05)], [0.8, 1]);
    const centre = V(x + rand(-0.3, 0.3) * s, baseY + trunkH + rand(1.5, 2.0) * s, z + rand(-0.3, 0.3) * s);
    const radii = V(rand(2.7, 3.3) * s, rand(2.1, 2.6) * s, rand(2.7, 3.3) * s);
    const limbs = far ? 0 : 4 + Math.floor(rand(0, 3));
    for (let i = 0; i < limbs; i++) {
      const a = (i / limbs) * TAU + rand(-0.4, 0.4);
      const from = V(x, baseY + trunkH * rand(0.72, 0.98), z);
      const to = V(Math.cos(a), rand(0.5, 1.1), Math.sin(a)).normalize().multiplyScalar(rand(1.8, 2.8) * s).add(from);
      const length = from.distanceTo(to);
      const limb = repeats(new THREE.CylinderGeometry(0.05 * s, 0.14 * s, length, 7, 1, true), 1, length / 1.8);
      wrapped.add('bark', limb, from.clone().lerp(to, 0.5), 0xffffff, new THREE.Quaternion().setFromUnitVectors(UP, to.clone().sub(from).normalize()), [0.85, 1]);
    }
    crown(autumn ? 'leavesAutumn' : 'leaves', centre, radii, cards, 2.5 * s);
    if (!far) leafTrees.push({ centre, radii, ground: baseY, turned: autumn });
  };

  /** A wrought-iron fire bowl, burning: its coals and their logs on top of its fuel (see braziers.ts). */
  const brazier = (b: FireBowl): void => {
    const { coals } = bowlParts(b.rim, b.foot, b.height);
    scenery.add('brazier', bowlGeo(b.rim, b.foot, b.height), V(b.x, b.y, b.z), { gradient: [0.6, 1.05] });
    scenery.add('char', fuelGeo(coals.radius, 3, Math.round(b.x * 7 + b.z * 13)), V(b.x, b.y + coals.y, b.z), {});
  };

  const filling = insideRamps(map.pieces, yard);
  const dressPiece = (piece: Piece): void => {
    // Part of the solid shape of something drawn with another piece: nothing of its own to draw. Nor has the solid
    // ground inside a ramp, which the ramp's own body is drawn over.
    if (piece.style === 'part' || filling.has(piece)) return;
    if (piece.shape === 'cylinder') {
      const p = V(piece.pos.x, piece.pos.y, piece.pos.z);
      const h = piece.halfHeight * 2;
      if (piece.style === 'tower') dressTower(piece);
      else if (piece.style === 'shrine') {
        // The shrine: a round plinth on a step, and a great iron bowl for the fire.
        const foot = p.y - h / 2;
        solid.add('dressed', new THREE.CylinderGeometry(piece.radius + 0.35, piece.radius + 0.4, 0.28, 28), V(p.x, foot + 0.14, p.z), { tint: 0xd6cfc3 });
        solid.add('wall', new THREE.CylinderGeometry(piece.radius, piece.radius + 0.06, h - 0.5, 28), V(p.x, p.y + 0.03, p.z), { gradient: [0.84, 1.02] });
        solid.add('dressed', new THREE.CylinderGeometry(piece.radius + 0.14, piece.radius + 0.1, 0.22, 28), V(p.x, foot + h - 0.11, p.z), {});
        // The bowl is solid (see `fireBowlsOf`): a hero who gets up on the shrine stands on its rim, not in it.
        for (const b of fireBowlsOf(piece)) {
          const { lip, rib, coals } = bowlParts(b.rim, b.foot, b.height);
          // Darker low down, where it sees the ground and not the sky.
          scenery.add('bronze', bowlGeo(b.rim, b.foot, b.height, 32), V(b.x, b.y, b.z), { gradient: [0.6, 1.05] });
          // Its lip and the rib round its belly bound in brass.
          scenery.add('brass', new THREE.TorusGeometry(lip.radius, lip.tube * 1.08, 6, 32).rotateX(Math.PI / 2), V(b.x, b.y + lip.y, b.z), {});
          scenery.add('brass', new THREE.TorusGeometry(rib.radius, lip.tube * 0.5, 5, 32).rotateX(Math.PI / 2), V(b.x, b.y + rib.y, b.z), {});
          scenery.add('shrineChar', fuelGeo(coals.radius, 4, Math.round(b.x * 7 + b.z * 13)), V(b.x, b.y + coals.y, b.z), {});
          shrinePoints.push(V(b.x, b.y + 0.75, b.z));
          shrineFires.push(bowlFire(b, 1.5, 2.5));
        }
      } else if (piece.style === 'plinth') {
        // A round stone kerb: a well, or the foot of a statue.
        solid.add('rubble', new THREE.CylinderGeometry(piece.radius + (0.05 * UNDER) / h, piece.radius + 0.05, h - UNDER, 20), V(p.x, p.y - UNDER / 2, p.z), { gradient: [0.84, 1.02] });
        solid.add('dressed', new THREE.CylinderGeometry(piece.radius + 0.08, piece.radius + 0.08, 0.14, 20), V(p.x, p.y + h / 2 - 0.07, p.z), {});
      } else if (piece.style === 'tree') {
        tree(p.x, p.z, 1.05 + 0.3 * hash2(p.x, p.z), hash2(p.z, p.x) < realm.autumn, 80, p.y - h / 2);
      } else if (piece.style === 'mill') {
        mills.push(V(p.x, p.y - h / 2, p.z));
        const tall = 14, r = piece.radius;
        const foot = p.y - h / 2;
        wrapped.add('towerWall', roundWall(r * 0.7, r, tall, wallSize, 32), V(p.x, foot + tall / 2, p.z), 0xf3ead8, undefined, [0.76, 1.04]);
        scenery.add('dressed', new THREE.CylinderGeometry(r * 0.74, r * 0.72, 0.3, 32), V(p.x, foot + tall + 0.1, p.z), {});
        // The cap, which turns to face the wind, and its timber boards.
        wrapped.add('slate', roundRoof(r * 0.86, 3.4, slateSize, 32), V(p.x, foot + tall + 0.2 + 1.7, p.z), 0xffffff, undefined, [0.86, 1.06]);
        scenery.add('brass', new THREE.SphereGeometry(0.16, 12, 8), V(p.x, foot + tall + 3.75, p.z), {});
        // A door, and a window above it.
        scenery.add('beam', box(0.2, 2.3, 1.3), V(p.x + r * 0.99, foot + 1.15, p.z), {});
        scenery.add('glass', windowPane(0.7, 1.0, room()), V(p.x + r * 0.86, foot + 7, p.z), {}, [0, Math.PI / 2, 0]);
      } else if (piece.style === 'column') {
        // A temple's column on its base. A whole one carries its capital; a broken one ends in a slanted break.
        const r = piece.radius, foot = p.y - h / 2;
        const whole = h >= 4;
        solid.add('dressed', new THREE.CylinderGeometry(r + 0.14, r + 0.2, 0.3, 20), V(p.x, foot + 0.15, p.z), { tint: 0xd8d0c2 });
        const shaft = h - 0.3 - (whole ? 0.45 : 0.12);
        solid.add('dressed', new THREE.CylinderGeometry(r * 0.88, r, shaft, 20), V(p.x, foot + 0.3 + shaft / 2, p.z), { tint: 0xeae2d4, vary: 0.04, gradient: [0.82, 1.03] });
        if (whole) {
          solid.add('dressed', new THREE.CylinderGeometry(r + 0.12, r * 0.88, 0.2, 20), V(p.x, foot + h - 0.35, p.z), { tint: 0xe2dacb });
          solid.add('dressed', box(2 * r + 0.42, 0.25, 2 * r + 0.42), V(p.x, foot + h - 0.125, p.z), { tint: 0xd8d0c2 });
        } else {
          const lean = hash2(p.x * 1.3, p.z * 0.7) * TAU;
          solid.add('dressed', new THREE.CylinderGeometry(r * 0.86, r * 0.88, 0.22, 20), V(p.x, foot + h - 0.13, p.z), { tint: 0xe6ddcf }, [0.22 * Math.cos(lean), lean, 0.22 * Math.sin(lean)]);
        }
      } else if (piece.style === 'barrel') {
        // Staves bowed out at the middle, bound with iron hoops.
        const profile = [0, 0.12, 0.3, 0.5, 0.7, 0.88, 1].map((t) => new THREE.Vector2(piece.radius * (0.84 + 0.16 * Math.sin(t * Math.PI)), (t - 0.5) * h));
        solid.add('post', new THREE.LatheGeometry([new THREE.Vector2(0, -h / 2), ...profile, new THREE.Vector2(0, h / 2)], 18), p, TIMBER);
        for (const t of [-0.36, -0.2, 0.2, 0.36]) {
          const hoop = piece.radius * (0.84 + 0.16 * Math.sin((t + 0.5) * Math.PI)) + 0.012;
          solid.add('iron', new THREE.CylinderGeometry(hoop, hoop, 0.06, 18, 1, true), V(p.x, p.y + t * h, p.z), {});
        }
      } else {
        solid.add('post', new THREE.CylinderGeometry(piece.radius * 0.94, piece.radius * 1.04, h, 12), p, TIMBER);
      }
      return;
    }

    const p = V(piece.pos.x, piece.pos.y, piece.pos.z);
    const w = piece.half.x * 2, h = piece.half.y * 2, d = piece.half.z * 2;
    const top = p.y + h / 2;
    switch (piece.style) {
      case 'ground':
      case 'barrier':
        break;
      case 'wall':
        dressWall(piece);
        break;
      case 'dais': {
        solid.add('dressed', box(w, h - 0.14, d), V(p.x, (h - 0.14) / 2, p.z), { tint: 0xd9d2c6, gradient: [0.8, 0.98] });
        solid.add('dressed', box(w + 0.26, 0.16, d + 0.26), V(p.x, h - 0.08, p.z), {});
        const top = h + 0.008;
        solid.add('inlay', new THREE.RingGeometry(2.78, 3.02, 64).rotateX(-Math.PI / 2), V(p.x, top, p.z), {});
        solid.add('inlay', new THREE.RingGeometry(1.52, 1.62, 48).rotateX(-Math.PI / 2), V(p.x, top, p.z), {});
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU;
          solid.add('inlay', new THREE.CircleGeometry(0.17, 4).rotateX(-Math.PI / 2), V(p.x + Math.cos(a) * 2.2, top, p.z + Math.sin(a) * 2.2), {}, [0, -a, 0]);
        }
        break;
      }
      case 'step':
        solid.add('dressed', box(w, h, d), p, { tint: 0xe6dfd3, vary: 0.04 });
        break;
      case 'ramp': {
        const r = piece.ramp!;
        const from = V(r.from.x, r.from.y, r.from.z), to = V(r.to.x, r.to.y, r.to.z);
        const floor = rampFloor(piece, yard);
        if (piece.surface === 'grass') {
          // A bank of earth.
          solid.add('turf', wedgeGeo(from, to, r.width, floor!), V(0, 0, 0), {});
        } else if (piece.surface === 'stone') {
          solid.add(yard ? 'dressed' : 'paving', wedgeGeo(from, to, r.width, floor!), V(0, 0, 0), yard ? { tint: 0xdcd5c9, gradient: [0.82, 1] } : {});
        } else {
          // Boards laid across the climb, on two stringers, with battens for grip.
          const q = quat(piece);
          const climbsAlongZ = Math.abs(to.z - from.z) > Math.abs(to.x - from.x);
          solid.add(climbsAlongZ ? 'plank' : 'deck', box(w, 0.1, d), local(piece, 0, piece.half.y - 0.05, 0), TIMBER, q);
          for (const lx of [-w / 2 + 0.3, w / 2 - 0.3]) solid.add('beam', box(0.22, 0.3, d + 0.2), local(piece, lx, piece.half.y - 0.25, 0), {}, q);
          const battens = Math.round(d / 0.7);
          for (let i = 1; i < battens; i++) {
            solid.add('beam', box(w - 0.1, 0.035, 0.07), local(piece, 0, piece.half.y + 0.012, -d / 2 + (i * d) / battens), { tint: 0xd6cabb }, q);
          }
        }
        break;
      }
      case 'deck': {
        solid.add(w > d ? 'deck' : 'plank', box(w, 0.12, d), V(p.x, p.y + piece.half.y - 0.06, p.z), TIMBER);
        for (const lz of [-d / 2 + 0.6, 0, d / 2 - 0.6]) solid.add('beam', box(w + 0.3, 0.3, 0.3), V(p.x, p.y + piece.half.y - 0.27, p.z + lz), {});
        for (const lx of [-w / 2 + 0.12, w / 2 - 0.12]) solid.add('beam', box(0.2, 0.2, d + 0.1), V(p.x + lx, p.y + piece.half.y - 0.22, p.z), {});
        break;
      }
      case 'crate': {
        solid.add('plank', box(w - 0.07, h - 0.07, d - 0.07), p, { ...TIMBER, tint: 0xe8dccb });
        // A frame along every edge. Each is set in from the face it runs along by half its own thickness, in
        // the crate's own size that way: a long low crate, a table, keeps its frame on its edges.
        const e = 0.13, ox = w / 2 - e / 2, oy = h / 2 - e / 2, oz = d / 2 - e / 2;
        for (const [ax, ay, az] of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const) {
          for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) {
            const size: [number, number, number] = [ax ? w + 0.01 : e, ay ? h + 0.01 : e, az ? d + 0.01 : e];
            const off = ax ? V(0, s1 * oy, s2 * oz) : ay ? V(s1 * ox, 0, s2 * oz) : V(s1 * ox, s2 * oy, 0);
            solid.add('post', chunkyBox(size[0], size[1], size[2], 0.03), off.add(p), { tint: 0xbfae98, vary: 0.08 });
          }
        }
        break;
      }
      case 'lowwall':
        // Grounded base plinth dado kills naked 90-degree wall-to-cobblestone joins.
        solid.add('dressed', box(w + 0.14, 0.22, d + 0.14), V(p.x, p.y - h / 2 + 0.11, p.z), { tint: 0xc2b8aa });
        solid.add('wall', box(w, h - 0.14, d), V(p.x, p.y - 0.07, p.z), { gradient: [0.84, 1] });
        solid.add('dressed', box(w + 0.14, 0.16, d + 0.16), V(p.x, p.y + piece.half.y - 0.08, p.z), {});
        break;
      case 'pillar': {
        const foot = p.y - h / 2;
        // Tiered gothic pedestal skirt + chamfer collar + cornice capital eliminate boxy rectangle silhouettes.
        solid.add('dressed', box(w + 0.44, 0.22, d + 0.44), V(p.x, foot + 0.11, p.z), { tint: 0xc0b6a8 });
        solid.add('dressed', box(w + 0.24, 0.34, d + 0.24), V(p.x, foot + 0.36, p.z), { tint: 0xd4ccbe });
        solid.add('wall', box(w, Math.max(0.2, h - 0.72), d), V(p.x, foot + 0.46 + Math.max(0.2, h - 0.72) / 2, p.z), { gradient: [0.80, 1.03] });
        if (h >= 4.0) {
          // Sculpted mid-shaft stone band & corner pilaster ribs add architectural rhythm & shadow ribs.
          solid.add('dressed', box(w + 0.14, 0.2, d + 0.14), V(p.x, foot + h * 0.52, p.z), { tint: 0xcbc2b4 });
          solid.add('dressed', box(w + 0.1, Math.max(0.2, h - 1.2), Math.max(0.2, d * 0.28)), V(p.x, foot + h * 0.52, p.z), { tint: 0xd8d0c2 });
          solid.add('dressed', box(Math.max(0.2, w * 0.28), Math.max(0.2, h - 1.2), d + 0.1), V(p.x, foot + h * 0.52, p.z), { tint: 0xd8d0c2 });
        }
        solid.add('dressed', box(w + 0.2, 0.2, d + 0.2), V(p.x, foot + h - 0.28, p.z), { tint: 0xd2c9ba });
        solid.add('dressed', box(w + 0.36, 0.22, d + 0.36), V(p.x, foot + h - 0.11, p.z), { tint: 0xded6c8 });
        break;
      }
      case 'lintel': {
        // Sculpted archway lintel with upper cornice lip, beveled keystone, and twin corbel shoulders.
        solid.add('dressed', box(w, h, d), p, { tint: 0xe6dfd3, gradient: [0.86, 1.04] });
        solid.add('dressed', box(w + 0.18, 0.18, d + 0.24), V(p.x, top - 0.09, p.z), { tint: 0xede6d8 });
        solid.add('dressed', box(0.95, h + 0.44, d + 0.22), V(p.x, p.y + 0.08, p.z), { tint: 0xc8beae });
        const corbelSpan = Math.max(0.8, (w > d ? w : d) * 0.42);
        if (w >= d && w > 2.4) {
          for (const sx of [-1, 1]) {
            solid.add('dressed', box(0.48, h * 0.62, d + 0.18), V(p.x + sx * corbelSpan, p.y - h * 0.18, p.z), { tint: 0xc6bcac });
          }
        }
        // Fire bowls on the ends, as solid as they look (see `fireBowlsOf`).
        for (const b of fireBowlsOf(piece)) {
          brazier(b);
          flamePoints.push(V(b.x, b.y + 0.5, b.z));
          bowlFires.push(bowlFire(b, 0.82, 1.2));
        }
        break;
      }
      case 'haybale':
        solid.add('hay', chunkyBox(w, h, d, 0.5, 3), p, { vary: 0.05, gradient: [0.8, 1.05] });
        for (const lx of [-w / 4, w / 4]) solid.add('sack', box(0.045, h + 0.012, d + 0.012), V(p.x + lx, p.y, p.z), { tint: 0x8a7a60 });
        break;
      case 'slab':
      case 'rampart':
        // A built floor: masonry with paving laid on it. A rampart has a string course under its walk.
        solid.add('wall', box(w, h - 0.08, d), V(p.x, p.y - 0.04, p.z), { gradient: [0.78, 1.0] });
        solid.add('paving', box(w, 0.08, d), V(p.x, top - 0.04, p.z), {});
        if (piece.style === 'rampart') solid.add('dressed', box(w + 0.14, 0.22, d + 0.14), V(p.x, top - 0.7, p.z), {});
        break;
      case 'parapet':
        solid.add('wall', box(w, h - 0.14, d), V(p.x, p.y - 0.07, p.z), { gradient: [0.86, 1] });
        solid.add('dressed', box(w + 0.12, 0.15, d + 0.12), V(p.x, top - 0.075, p.z), {});
        break;
      case 'boardwalk': {
        // Boards on joists, held off the bridge's side by struts.
        const alongZ = d > w;
        const length = alongZ ? d : w, across = alongZ ? w : d;
        solid.add(alongZ ? 'plank' : 'deck', box(w, 0.12, d), V(p.x, top - 0.06, p.z), TIMBER);
        const joists = Math.max(2, Math.round(length / 2.4));
        const inward = Math.sign(-p.x) || 1;
        for (let i = 0; i <= joists; i++) {
          const t = -length / 2 + 0.3 + (i * (length - 0.6)) / joists;
          solid.add('beam', alongZ ? box(across + 0.3, 0.26, 0.24) : box(0.24, 0.26, across + 0.3), alongZ ? V(p.x, top - 0.25, p.z + t) : V(p.x + t, top - 0.25, p.z), {});
          if (alongZ) solid.add('beam', box(across * 1.12, 0.2, 0.2), V(p.x, top - 0.38 - across * 0.24, p.z + t), {}, [0, 0, inward * 0.46]);
        }
        break;
      }
      case 'rail': {
        // A boarded rail: boards, a top rail and posts.
        const alongZ = d > w;
        const length = alongZ ? d : w, thick = alongZ ? w : d;
        solid.add('plank', alongZ ? box(thick * 0.35, h - 0.2, length) : box(length, h - 0.2, thick * 0.35), V(p.x, p.y - 0.1, p.z), TIMBER);
        solid.add('beam', alongZ ? box(thick + 0.08, 0.12, length + 0.1) : box(length + 0.1, 0.12, thick + 0.08), V(p.x, top - 0.06, p.z), {});
        const posts = Math.max(1, Math.round(length / 2.2));
        for (let i = 0; i <= posts; i++) {
          const t = -length / 2 + (i * length) / posts;
          solid.add('post', box(0.18, h + 0.1, 0.18), alongZ ? V(p.x, p.y + 0.05, p.z + t) : V(p.x + t, p.y + 0.05, p.z), {});
        }
        break;
      }
      case 'house':
      case 'archroom': {
        // A house of the town: the piece is its walls, and the roof stands on top of it, as solid as it looks (see `roofOf`).
        const roof = roofOf(piece)!;
        const width = 2 * (roof.alongZ ? piece.half.x : piece.half.z), depth = 2 * (roof.alongZ ? piece.half.z : piece.half.x);
        const tone = hash2(p.z * 0.29, p.x * 0.53) < 0.58 ? 'roofRed' : 'roofTeal';
        house(p.x, p.z, roof.alongZ ? 0 : Math.PI / 2, width, depth, h - 1.1, roof.rise, tone, p.y - h / 2, piece.style === 'archroom' ? 'beam' : 'wall', roof.chimney);
        break;
      }
      case 'archside':
        // Under a doorway the map has a sill of no height at all, level with the floor: nothing stands there.
        if (h < 0.02) break;
        solid.add('wall', box(w, h - UNDER, d), V(p.x, p.y - UNDER / 2, p.z), { gradient: [0.8, 1.02] });
        solid.add('dressed', box(w + 0.1, 0.3, d + 0.16), V(p.x, top - 0.15, p.z), {});
        break;
      case 'plinth':
        solid.add('dressed', box(w + 0.3, 0.3, d + 0.3), V(p.x, p.y - h / 2 + 0.15, p.z), { tint: 0xd6cfc3 });
        solid.add('wall', box(w, h - 0.5, d), V(p.x, p.y + 0.05, p.z), { gradient: [0.84, 1.02] });
        solid.add('dressed', box(w + 0.24, 0.2, d + 0.24), V(p.x, top - 0.1, p.z), {});
        for (const b of fireBowlsOf(piece)) {
          brazier(b);
          flamePoints.push(V(b.x, b.y + 0.46, b.z));
          bowlFires.push(bowlFire(b, 0.78, 1.15));
        }
        break;
      case 'gatewall':
        dressWall(piece);
        break;
      case 'pier': {
        // A pier of the bridge: over a flowing river (`site.water`), add pointed upstream/downstream cutwaters.
        // Over volcanic moats or cathedral galleries (`!site.water`), dress as a clean architectural basalt pier
        // with a cornice collar and magma-line plinth so cutwater prisms never poke into open lava moats or flumes.
        solid.add('wall', box(w, h, d), p, { gradient: [0.66, 1.0] });
        if (site.water) {
          const r = d / Math.sqrt(3);
          for (const sx of [-1, 1]) solid.add('wall', new THREE.CylinderGeometry(r, r, h, 3), V(p.x + sx * (w / 2 + r / 2 - 0.02), p.y, p.z), { gradient: [0.66, 1.0] }, [0, sx * Math.PI / 2, 0]);
        } else {
          solid.add('dressed', box(w + 0.16, 0.22, d + 0.16), V(p.x, top - 0.14, p.z), { tint: 0xc2b8a8 });
          if (p.y - h / 2 < CRUCIBLE_MOAT_LAVA_Y && top > CRUCIBLE_MOAT_LAVA_Y + 0.4) {
            solid.add('dressed', box(w + 0.24, 0.32, d + 0.24), V(p.x, CRUCIBLE_MOAT_LAVA_Y + 0.08, p.z), { tint: 0x8f7a68 });
          }
        }
        break;
      }
      case 'earth': {
        // A floor at the height of the low ground is left to the ground, which draws its walkways too.
        if (earthOnGround(site, piece)) break;
        // Raised ground: turf on top, and either a retaining wall or more turf down its sides.
        solid.add(site.earthFace === 'turf' ? 'turf' : 'wall', box(w, h - 0.1, d), V(p.x, p.y - 0.05, p.z), { gradient: [0.8, 1.0] });
        solid.add('turf', box(w, 0.1, d), V(p.x, top - 0.05, p.z), {});
        break;
      }
      case 'drystone': {
        // A field wall of rough stone, with a row of stones stood on edge along its top.
        const alongZ = d > w;
        const length = alongZ ? d : w, thick = alongZ ? w : d;
        // Where it meets another field wall at a corner, one of the two stops at the other's face (see `cornerCut`).
        const [lo, hi] = cornerCut(map.pieces, piece);
        solid.add('rubble', alongZ ? box(w, h - 0.18, d - lo - hi) : box(w - lo - hi, h - 0.18, d), alongZ ? V(p.x, p.y - 0.09, p.z + (lo - hi) / 2) : V(p.x + (lo - hi) / 2, p.y - 0.09, p.z), { vary: 0.06, gradient: [0.8, 1.02] });
        const stones = Math.max(1, Math.round(length / 0.42));
        for (let i = 0; i < stones; i++) {
          const t = -length / 2 + ((i + 0.5) * length) / stones;
          const tall = 0.18 + 0.1 * hash2(p.x + i * 1.7, p.z - i * 0.9);
          solid.add('rubble', chunkyBox(alongZ ? thick * 0.82 : 0.36, tall, alongZ ? 0.36 : thick * 0.82, 0.05), alongZ ? V(p.x, top - 0.18 + tall / 2, p.z + t) : V(p.x + t, top - 0.18 + tall / 2, p.z), { vary: 0.12 }, [0, (hash2(i, p.z) - 0.5) * 0.3, 0]);
        }
        break;
      }
      case 'hedge': {
        // A row of vines on stakes: a dark heart, leaves all over it, and a stake at each end.
        const alongZ = d > w;
        const length = alongZ ? d : w;
        solid.add('vine', chunkyBox(w * 0.7, h * 0.86, d * 0.7, 0.2), V(p.x, p.y - h * 0.07, p.z), { vary: 0.1 });
        const clumps = Math.max(1, Math.round(length / 1.2));
        for (let i = 0; i < clumps; i++) {
          const t = -length / 2 + ((i + 0.5) * length) / clumps;
          crown('leaves', alongZ ? V(p.x, p.y + 0.1, p.z + t) : V(p.x + t, p.y + 0.1, p.z), alongZ ? V(0.62, h * 0.62, 0.9) : V(0.9, h * 0.62, 0.62), 26, 0.95);
        }
        for (const s of [-1, 1]) solid.add('post', box(0.12, h + 0.3, 0.12), alongZ ? V(p.x, p.y + 0.15, p.z + s * (length / 2 - 0.1)) : V(p.x + s * (length / 2 - 0.1), p.y + 0.15, p.z), {});
        break;
      }
      case 'barn': {
        // A barn's wall: upright boards between sills.
        const alongZ = d > w;
        // Where a deck is laid across the wall, level with its top, the wall stops under the boards.
        const sunk = flooredOver(map.pieces, piece) ? UNDER : 0;
        // The boards stop inside the sills, top and bottom, and at the face of a wall they meet at a corner.
        const [lo, hi] = cornerCut(map.pieces, piece);
        const boards = alongZ ? box(w, h - sunk - 2 * UNDER, d - lo - hi) : box(w - lo - hi, h - sunk - 2 * UNDER, d);
        solid.add('plank', boards, alongZ ? V(p.x, p.y - sunk / 2, p.z + (lo - hi) / 2) : V(p.x + (lo - hi) / 2, p.y - sunk / 2, p.z), { ...TIMBER, tint: 0xd9cbb8 });
        solid.add('beam', alongZ ? box(w + 0.08, 0.24, d + 0.02) : box(w + 0.02, 0.24, d + 0.08), V(p.x, p.y - h / 2 + 0.12, p.z), {});
        solid.add('beam', alongZ ? box(w + 0.08, 0.22, d + 0.02) : box(w + 0.02, 0.22, d + 0.08), V(p.x, top - sunk - 0.11, p.z), {});
        break;
      }
      case 'roof': {
        // The piece is the ceiling. The roof over it is thatch on a barn and tile on a hall, as solid as it looks (see `roofOf`).
        const roof = roofOf(piece)!;
        const alongZ = roof.alongZ;
        const width = alongZ ? w : d, depth = alongZ ? d : w;
        const rise = roof.rise;
        const turn: [number, number, number] = [0, alongZ ? 0 : Math.PI / 2, 0];
        const thatched = roof.thatched;
        solid.add('beam', box(w, h, d), p, {});
        const size = thatched ? THATCH_SIZE : roofSize;
        // The roof stands out past the wall at each end, but not at an end where another piece carries the same roof
        // on: there the two meet end to end. Each overhanging the other, they lay in one plane and flickered.
        const [lo, hi] = [roofRunsOn(map.pieces, piece, -1) ? 0 : 1, roofRunsOn(map.pieces, piece, 1) ? 0 : 1];
        const over = (each: number): number => each * (lo + hi);
        const shift = (each: number): number => each * (hi - lo);
        const at = (each: number, y: number): THREE.Vector3 => (alongZ ? V(p.x, y, p.z + shift(each)) : V(p.x + shift(each), y, p.z));
        wrapped.add(thatched ? 'thatch' : 'tiles', pitchedRoof(width + 1.3, rise, depth + over(0.65), size, thatched ? THATCH_THICK : ROOF_THICK), at(0.325, top - 0.12), 0xffffff, turn, [0.88, 1.05]);
        scenery.add(thatched ? 'plank' : 'plaster', roofGeo(width, rise * (width / (width + 1.3)), depth - 0.05, 0), V(p.x, top, p.z), { gradient: [0.9, 1.03] }, turn);
        // Thatch is finished along its ridge in straw, tile in half-round ridge tiles.
        if (thatched) wrapped.add('thatch', thatchRidge(width + 1.3, rise, depth + over(0.65), THATCH_SIZE), at(0.325, top - 0.12), 0xffffff, turn, [1, 1]);
        else wrapped.add('tiles', ridgeRoll(width + 1.3, rise, depth + over(0.7), roofSize), at(0.35, top - 0.12), 0xffffff, turn, [1, 1]);
        break;
      }
      case 'arcade':
        // The roof of a covered walk: rafters, and tiles laid on them.
        solid.add('beam', box(w, h * 0.5, d), V(p.x, p.y - h * 0.25, p.z), {});
        solid.add('rooftile', box(w + 0.3, h * 0.5, d + 0.3), V(p.x, p.y + h * 0.25, p.z), {});
        break;
      case 'belltower': {
        // A square tower with a belfry open on four sides and a pointed roof.
        solid.add('wall', box(w, h - UNDER, d), V(p.x, p.y - UNDER / 2, p.z), { gradient: [0.74, 1.03] });
        const foot = p.y - h / 2;
        for (const up of [0.3, 0.62, 0.8, 1]) solid.add('dressed', box(w + 0.24, 0.26, d + 0.24), V(p.x, foot + h * up - 0.13, p.z), {});
        for (const [ax, az, turn] of [[0, 1, 0], [0, -1, Math.PI], [1, 0, Math.PI / 2], [-1, 0, -Math.PI / 2]] as const) {
          scenery.add('dark', new THREE.PlaneGeometry(1.5, 2.6), V(p.x + ax * (w / 2 + 0.02), foot + h * 0.89, p.z + az * (d / 2 + 0.02)), {}, [0, turn, 0]);
          scenery.add('dressed', box(ax ? 0.14 : 1.9, 0.2, ax ? 1.9 : 0.14), V(p.x + ax * (w / 2 + 0.04), foot + h * 0.89 - 1.4, p.z + az * (d / 2 + 0.04)), {});
        }
        wrapped.add('slate', repeats(new THREE.ConeGeometry(w * 0.82, 6.5, 4, 3, true), 6, 3).rotateY(Math.PI / 4), V(p.x, top + 3.25, p.z), 0xffffff, undefined, [0.86, 1.06]);
        scenery.add('brass', new THREE.SphereGeometry(0.2, 12, 8), V(p.x, top + 6.6, p.z), {});
        break;
      }
      case 'ruin': {
        // What is left of a wall: rough courses, and along the top a ragged line of stones, some gone green.
        const alongZ = d > w;
        const length = alongZ ? d : w, thick = alongZ ? w : d;
        solid.add('wall', box(w, h - 0.3, d), V(p.x, p.y - 0.15, p.z), { vary: 0.05, gradient: [0.74, 1.0] });
        const stones = Math.max(1, Math.round(length / 0.62));
        for (let i = 0; i < stones; i++) {
          const k = hash2(p.x * 0.7 + i * 1.3, p.z * 0.9 - i * 0.7);
          // Here and there a stone has gone altogether.
          if (k < 0.14) continue;
          const t = -length / 2 + ((i + 0.5) * length) / stones;
          const tall = 0.06 + 0.3 * k * k;
          const mossy = hash2(i * 2.1 + p.z, p.x) < 0.25;
          const stone = chunkyBox(alongZ ? thick * (0.78 + 0.2 * k) : length / stones - 0.03, tall + 0.08, alongZ ? length / stones - 0.03 : thick * (0.78 + 0.2 * k), 0.06);
          solid.add('rubble', stone, alongZ ? V(p.x, top - 0.34 + tall / 2 + 0.04, p.z + t) : V(p.x + t, top - 0.34 + tall / 2 + 0.04, p.z), { tint: mossy ? 0xc9cba8 : 0xeae1d0, vary: 0.1 }, [0, (k - 0.5) * 0.16, 0]);
        }
        break;
      }
      case 'platform': {
        // A built floor of great flags on a footing of courses: a temple's, or what is left of a tower.
        solid.add('wall', box(w, h - 0.1, d), V(p.x, p.y - 0.05, p.z), { gradient: [0.76, 1.0] });
        solid.add('dressed', box(w + 0.12, 0.12, d + 0.12), V(p.x, top - 0.06, p.z), { tint: 0xeee5d6 });
        break;
      }
      case 'rock': {
        // A boulder of the wood, its top gone green with moss.
        // A lumpy stone a little sunk into the ground, filling the piece, with a smaller one leaning on it.
        const seed = Math.round(hash2(p.x, p.z) * 1000);
        solid.add('mossy', rockGeo(w, h, d, seed), V(p.x, p.y - h * 0.12, p.z), { tint: 0xf2eee6, vary: 0.08, gradient: [0.66, 1.08] });
        const stone = blobGeo(0.5, 1, 0.2, seed + 7).scale(w * 0.42, h * 0.5, d * 0.46);
        solid.add('mossy', stone, V(p.x - w * 0.42, p.y - h * 0.32, p.z + d * 0.38), { tint: 0xe2ddd2, vary: 0.08, gradient: [0.7, 1.05] });
        break;
      }
      case 'crag': {
        // A great outcrop of the wood, flat enough on top to stand on, with broken stones heaped at its foot.
        const seed = Math.round(hash2(p.x, p.z) * 1000);
        solid.add('mossy', cragGeo(w, h, d, seed), p, { tint: 0xf2eee6, vary: 0.08, gradient: [0.62, 1.06] });
        for (let i = 0; i < 4; i++) {
          // Half sunk into the rock's foot, so they stand out no further than a hand's width or two.
          const a = hash2(seed + i, i * 3.1) * TAU, s = 0.3 + 0.25 * hash2(i, seed);
          const stone = blobGeo(0.5, 1, 0.2, seed + 11 + i).scale(s * 1.4, s, s * 1.2);
          solid.add('mossy', stone, V(p.x + Math.cos(a) * (w / 2 - 0.15), p.y - h / 2 + s * 0.3, p.z + Math.sin(a) * (d / 2 - 0.15)), { tint: 0xe2ddd2, vary: 0.08, gradient: [0.7, 1.05] });
        }
        break;
      }
      case 'fallen': {
        // A temple column lying where it fell, leaning on what stopped it: drums of stone along the ramp, whose
        // tops are the way up, and a broken end where it hit the ground.
        const r = piece.ramp!;
        const q = quat(piece);
        const radius = Math.min(w, h) / 2;
        const length = d + 0.3;
        const drums = Math.max(2, Math.round(length / 1.6));
        for (let i = 0; i < drums; i++) {
          const lz = -length / 2 + ((i + 0.5) * length) / drums;
          const drum = new THREE.CylinderGeometry(radius * 0.97, radius, length / drums - 0.05, 20).rotateX(Math.PI / 2);
          solid.add('dressed', drum, local(piece, 0, piece.half.y - radius, lz), { tint: 0xeae2d4, vary: 0.04, gradient: [0.82, 1.03] }, q);
        }
        // The capital at the top, caught on the edge.
        const head = r.to.y > r.from.y ? 1 : -1;
        solid.add('dressed', box(2 * radius + 0.3, 2 * radius + 0.3, 0.3), local(piece, 0, piece.half.y - radius, head * (length / 2 - 0.15)), { tint: 0xd8d0c2 }, q);
        break;
      }
      case 'log': {
        // A beech that fell long ago, lying on its side, the length of the piece.
        const alongZ = d > w;
        const length = alongZ ? d : w, r = h / 2;
        const trunk = repeats(new THREE.CylinderGeometry(r * 0.92, r, length, 14, 1, false), 2, length / 1.8);
        wrapped.add('bark', trunk, p, 0xffffff, alongZ ? [Math.PI / 2, 0, 0] : [0, 0, Math.PI / 2], [0.8, 1]);
        break;
      }
      case 'cut': {
        // Rock as the quarrymen left it. Its faces are cut a bed of stone at a time, each course a little in or out of
        // the one above where the beds split. At the land's own height a band of soil and the turf lie on top; lower
        // down the top is a cut floor of the same stone.
        const land = Math.abs(top) < 0.05;
        const bottom = p.y - h / 2;
        let y = land ? top - 0.42 : top;
        for (let i = 0; y > bottom + 0.02; i++) {
          const k = hash2(p.x * 0.37 + i * 1.7, p.z * 0.53 - i * 0.9);
          const tall = y - bottom < 1.5 ? y - bottom : 0.75 + 0.45 * k;
          // Each bed stands a hand's breadth in or out of the one above, its edges broken off round, so the courses
          // read from across the quarry and not only from up close.
          const out = i === 0 ? 0 : (k - 0.5) * 0.36;
          // Most beds pale, some a little greyer, now and then one stained ochre by the iron in it.
          const bed = k < 0.42 ? 0xfffaf0 : k < 0.78 ? 0xe4dacb : k < 0.9 ? 0xf0d9b2 : 0xd2c5ae;
          // Under a cut floor the top bed stops short of it, inside the floor's own thickness.
          const under = !land && i === 0 ? Math.min(0.03, tall / 2) : 0;
          solid.add('quarry', chunkyBox(w + out, tall - under, d + out, 0.1), V(p.x, y - under - (tall - under) / 2, p.z), { tint: bed, vary: 0.03, gradient: [0.84, 1.04] });
          y -= tall;
        }
        if (land) {
          solid.add('rubble', box(w - 0.02, 0.34, d - 0.02), V(p.x, top - 0.25, p.z), { tint: 0xa58f74, vary: 0.05 });
          solid.add('turf', box(w + 0.04, 0.1, d + 0.04), V(p.x, top - 0.05, p.z), {});
        } else solid.add('spalls', box(w, 0.06, d), V(p.x, top - 0.028, p.z), {});
        break;
      }
      case 'hewn': {
        // Dressed blocks, cut square and waiting to be hauled away: a long low wall of them is several, end to end.
        const alongZ = d > w;
        const length = alongZ ? d : w;
        const count = Math.max(1, Math.round(length / 1.4));
        for (let i = 0; i < count; i++) {
          const t = -length / 2 + ((i + 0.5) * length) / count;
          const k = hash2(p.x * 1.3 + i * 2.3, p.z * 0.7 - i);
          // A hair lower here and there, never higher than the stone a hero stands on.
          const tall = h - 0.035 * k;
          const size = alongZ ? box(w - 0.02, tall, length / count - 0.04) : box(length / count - 0.04, tall, d - 0.02);
          solid.add('hewn', size, alongZ ? V(p.x, p.y - h / 2 + tall / 2, p.z + t) : V(p.x + t, p.y - h / 2 + tall / 2, p.z), { tint: k < 0.4 ? 0xfffaf0 : 0xf3ebdd, vary: 0.04, gradient: [0.86, 1.04] });
        }
        break;
      }
      case 'crib': {
        // Cribbing: square timbers laid in courses, each course crosswise to the one under it, their ends standing out
        // past the corners where they cross, with boards on top.
        const courses = Math.max(1, Math.round((h - 0.1) / 0.26));
        const rise = (h - 0.1) / courses;
        const bottom = p.y - h / 2;
        for (let i = 0; i < courses; i++) {
          const y = bottom + (i + 0.5) * rise;
          const k = hash2(p.x * 0.8 + i * 0.9, p.z - i * 1.3);
          const shade = { tint: k < 0.5 ? 0xffffff : 0xf3e8d6, vary: 0.1 };
          // The course's long timbers run one way, out past the ends; the short ones across, inside them.
          if (i % 2 === 0) {
            solid.add('post', box(w + 0.14, rise - 0.015, 0.26), V(p.x, y, p.z - d / 2 + 0.13), shade);
            solid.add('post', box(w + 0.14, rise - 0.015, 0.26), V(p.x, y, p.z + d / 2 - 0.13), shade);
            solid.add('post', box(0.26, rise - 0.015, d - 0.52), V(p.x - w / 2 + 0.13, y, p.z), shade);
            solid.add('post', box(0.26, rise - 0.015, d - 0.52), V(p.x + w / 2 - 0.13, y, p.z), shade);
          } else {
            solid.add('post', box(0.26, rise - 0.015, d + 0.14), V(p.x - w / 2 + 0.13, y, p.z), shade);
            solid.add('post', box(0.26, rise - 0.015, d + 0.14), V(p.x + w / 2 - 0.13, y, p.z), shade);
            solid.add('post', box(w - 0.52, rise - 0.015, 0.26), V(p.x, y, p.z - d / 2 + 0.13), shade);
            solid.add('post', box(w - 0.52, rise - 0.015, 0.26), V(p.x, y, p.z + d / 2 - 0.13), shade);
          }
        }
        solid.add(w > d ? 'deck' : 'plank', box(w, 0.1, d), V(p.x, top - 0.05, p.z), TIMBER);
        break;
      }
      default:
        solid.add('wall', box(w, h, d), p, STONE, quat(piece));
    }
  };
  for (const piece of map.pieces) dressPiece(piece);
  // A quarry's waste, heaped at the foot of its faces and strewn over its floors (see scree.ts).
  if (map.pieces.some((p) => p.style === 'cut')) {
    const shapes = stoneShapes(), chips = chipShapesOf();
    // Drawn apart from the dressed blocks, so that they throw no shadow: in close at the foot of a face, the shadows
    // of so many small stones cost more than they show, lying as most of them do in the face's own shade.
    for (const s of screeOf(map.pieces)) solid.add('scree', (s.size[0] < CHIP ? chips : shapes)[s.shape]!, V(s.x, s.y, s.z), { tint: s.tint, vary: 0.06 }, [s.lean[0], s.yaw, s.lean[1]], s.size);
  }

  for (const { x1, x2, z1, z2, y } of site.paved ?? []) solid.add('paving', box(x2 - x1, 0.05, z2 - z1), V((x1 + x2) / 2, y + 0.01, (z1 + z2) / 2), {});

  // The river's banks are faced with stone, as a town's are, as far as it runs straight: past that it runs on between the far land's own banks.
  // Laid in runs of 25 m: drawn as one face hundreds of metres long, it showed bright sparks along its top in the sun.
  if (site.water) {
    const runs = 14, run = (2 * BEND_FROM) / runs;
    // Its top course stands a little proud of the bank: level with the ground laid over it, the two flickered all along the water's edge.
    for (const s of [-1, 1]) for (let i = 0; i < runs; i++) scenery.add('wall', box(run, 2.6 + KERB, 0.9), V(-BEND_FROM + (i + 0.5) * run, -1.3 + KERB / 2, s * (site.water.bank + 0.45)), { gradient: [0.7, 1.0] });
  }

  // Arches under a bridge, from pier to pier: the stone between the street and the water, with the water showing through.
  if (site.arches) {
    const { x1, x2, top, foot, spans } = site.arches;
    for (const [a, b] of spans) {
      const z1 = Math.min(a, b), z2 = Math.max(a, b);
      const outline = new THREE.Shape();
      outline.moveTo(z1, foot);
      outline.lineTo(z2, foot);
      outline.lineTo(z2, top);
      outline.lineTo(z1, top);
      outline.closePath();
      const opening = new THREE.Path();
      const mid = (z1 + z2) / 2, half = (z2 - z1) / 2 - 0.05, rise = top - foot - 1.0;
      opening.moveTo(mid + half, foot);
      opening.absellipse(mid, foot, half, rise, 0, Math.PI, false);
      opening.closePath();
      outline.holes.push(opening);
      const vault = new THREE.ExtrudeGeometry(outline, { depth: x2 - x1, bevelEnabled: false, curveSegments: 20 }).rotateY(-Math.PI / 2).translate(x2, 0, 0);
      solid.add('wall', vault, V(0, 0, 0), { gradient: [0.7, 1.0] });
    }
  }

  // Rails under the moving targets, and a ring to mark the spawn.
  for (const dummy of map.dummies) {
    if (!dummy.rail) continue;
    const a = V(dummy.pos.x, 0, dummy.pos.z), b = V(dummy.rail.to.x, 0, dummy.rail.to.z);
    const dir = b.clone().sub(a);
    const length = dir.length() + 1.6;
    const yaw = Math.atan2(dir.x, dir.z);
    const side = V(dir.z, 0, -dir.x).normalize().multiplyScalar(0.36);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    for (const s of [-1, 1]) solid.add('iron', box(0.07, 0.07, length), mid.clone().addScaledVector(side, s).setY(0.05), {}, [0, yaw, 0]);
    const ties = Math.floor(length / 0.9);
    for (let i = 0; i < ties; i++) {
      const t = (i + 0.5) / ties - 0.5;
      solid.add('beam', box(1.05, 0.05, 0.2), mid.clone().addScaledVector(dir.clone().normalize(), t * length).setY(0.025), { vary: 0.12 }, [0, yaw, 0]);
    }
  }
  if (site.spawnRing) {
    const spawn = map.spawns[0]!;
    solid.add('inlay', new THREE.RingGeometry(2.36, 2.56, 64).rotateX(-Math.PI / 2), V(spawn.pos.x, 0.01, spawn.pos.z), {});
  }

  // -------------------------------------------------------------- banners
  const bannerGeo = (): THREE.BufferGeometry => {
    const geo = new THREE.PlaneGeometry(1.25, 2.6, 4, 8).translate(0, -1.3, 0);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      // Swallowtail: lift the middle of the bottom edge.
      if (pos.getY(i) < -2.55) pos.setY(i, pos.getY(i) + (1 - Math.abs(pos.getX(i)) / 0.625) * 0.55);
    }
    return planar(geo, 2);
  };
  const emblemGeo = (): THREE.BufferGeometry => planar(trianglesGeo([
    // A flame-shaped teardrop over a diamond: the Oathfire mark.
    0, 0.42, 0, -0.2, 0.05, 0, 0.2, 0.05, 0,
    -0.2, 0.05, 0, 0, -0.2, 0, 0.2, 0.05, 0,
    0, -0.3, 0, -0.12, -0.44, 0, 0.12, -0.44, 0,
    -0.12, -0.44, 0, 0, -0.58, 0, 0.12, -0.44, 0,
  ]), 2);
  /** Cloth sways about the rod it hangs from, so banners hung at another height have a cloth of their own. */
  const clothAt = (rod: number): string => {
    if (rod === 4.3) return 'cloth';
    const key = `cloth@${rod}`;
    wraps[key] ??= wrappedMaterial({ set: 'rough_linen', side: THREE.DoubleSide, sway: 0.5, swayPivot: rod, roughness: 0.95 });
    return key;
  };
  /**
   * A team's gate banners are cloth of their own, white, coloured by their material for whoever is watching
   * (`setSide`): the watcher's own team's in the mood's blue, the other team's in its red, or the enemy's
   * colour of the player's choosing. One material for each team and rod height.
   */
  const teamCloths: [THREE.MeshStandardMaterial[], THREE.MeshStandardMaterial[]] = [[], []];
  const teamClothAt = (rod: number, team: 0 | 1): string => {
    const key = `cloth@${rod}#${team}`;
    if (!wraps[key]) {
      const material = wrappedMaterial({ set: 'rough_linen', side: THREE.DoubleSide, sway: 0.5, swayPivot: rod, roughness: 0.95 });
      wraps[key] = material;
      teamCloths[team].push(material);
    }
    return key;
  };
  for (const [x, z, yaw, which, height, team] of site.banners) {
    const rod = height ?? 4.3;
    const cloth = clothAt(rod);
    const out = V(Math.sin(yaw), 0, Math.cos(yaw));
    const at = V(x, rod, z).addScaledVector(out, 0.16);
    scenery.add('beam', new THREE.CylinderGeometry(0.04, 0.04, 1.6, 8).rotateZ(Math.PI / 2), at, {}, [0, yaw, 0]);
    for (const s of [-1, 1]) scenery.add('brass', new THREE.SphereGeometry(0.06, 8, 6), at.clone().addScaledVector(V(Math.cos(yaw), 0, -Math.sin(yaw)), s * 0.8), {});
    if (team === undefined) wrapped.add(cloth, bannerGeo(), at, mood.banners[which], [0, yaw, 0], [0.86, 1.04]);
    else wrapped.add(teamClothAt(rod, team), bannerGeo(), at, 0xffffff, [0, yaw, 0], [0.86, 1.04]);
    wrapped.add(cloth, planar(new THREE.PlaneGeometry(1.25, 0.14), 2), at.clone().addScaledVector(out, 0.012).setY(rod - 0.2), mood.trim, [0, yaw, 0]);
    wrapped.add(cloth, emblemGeo(), at.clone().addScaledVector(out, 0.014).setY(rod - 1.2), mood.trim, [0, yaw, 0]);
  }

  // ---------------------------------------------------- beyond the walls
  for (const [x, z, yaw, w, d, wallH, roofH, roof, baseY] of site.houses) house(x, z, yaw, w, d, wallH, roofH, roof, baseY ?? 0);

  // The keep: the landmark you face from the spawn.
  const keep = (x: number, z: number, radius: number, height: number, roofH: number): void => {
    wrapped.add('towerWall', roundWall(radius, radius * 1.08, height, wallSize, 36), V(x, height / 2, z), 0xffffff, undefined, [0.74, 1.03]);
    wrapped.add('towerWall', roundWall(radius * 1.14, radius * 1.02, 1.6, wallSize, 36), V(x, height - 0.4, z));
    scenery.add('dressed', new THREE.CylinderGeometry(radius * 1.16, radius * 1.15, 0.3, 36), V(x, height + 0.55, z), {});
    wrapped.add('slate', roundRoof(radius * 1.26, roofH, slateSize, 36), V(x, height + 0.5 + roofH / 2, z), 0xffffff, undefined, [0.84, 1.06]);
    scenery.add('brass', new THREE.SphereGeometry(radius * 0.07, 12, 8), V(x, height + roofH + 0.7, z), {});
    for (let i = 0; i < 5; i++) {
      const a = -1.2 + i * 0.6;
      scenery.add('glass', windowPane(0.6, 1.7, room()), V(x + Math.sin(a) * (radius * 1.045), height * (0.45 + 0.1 * (i % 2)), z + Math.cos(a) * (radius * 1.045)), {}, [0, a, 0]);
    }
  };
  if (site.keep) {
    keep(3, -84, 7.5, 27, 13);
    keep(-13, -76, 4, 18, 8);
    keep(19, -80, 4.4, 21, 9);
    scenery.add('wall', box(40, 11, 4), V(3, 5.5, -76), { gradient: [0.74, 1.02] });
    scenery.add('dressed', box(40.2, 0.25, 4.3), V(3, 11, -76), {});
    for (let i = 0; i < 15; i++) scenery.add('wall', box(1.5, 1.1, 1.2), V(3 - 19 + i * (38 / 14), 11.65, -74.6), STONE);
  }

  const nudge = yard ? 1.5 : 0.5;
  for (const [x, z, y, scale] of site.trees) tree(x + rand(-nudge, nudge), z + rand(-nudge, nudge), scale ?? rand(0.95, 1.5), random() < realm.autumn, yard ? 90 : 70, y ?? 0);
  // A looser wood further out, so the yard sits among trees and not on a bare plain.
  const ring = site.woodRing ?? { from: 52, to: 118, count: 70 };
  for (let i = 0; i < ring.count; i++) {
    const a = rand(0, TAU), r = rand(ring.from, ring.to);
    const x = Math.cos(a) * r, z = Math.sin(a) * r - (yard ? 6 : 0);
    if (!site.wood(x, z)) continue;
    if (!yard && site.houses.some((h) => Math.hypot(h[0] - x, h[1] - z) < 8)) continue;
    tree(x, z, rand(1.1, 1.9), random() < realm.autumn, 46);
  }
  // Up and down the river past the towns, its banks are wooded in copses with meadow between, out to where
  // the valley's hills begin: the river does not run on between bare fields to the end of sight.
  if (site.water) {
    const { bank } = site.water;
    const copses = rng(5153);
    for (let i = 0, planted = 0; planted < RIVER_TREES && i < RIVER_TREES * 6; i++) {
      const x = (copses() < 0.5 ? -1 : 1) * (RIVER_FROM + (RIVER_TO - RIVER_FROM) * Math.pow(copses(), 1.3));
      const z = (copses() < 0.5 ? -1 : 1) * (bank + 4 + 50 * Math.pow(copses(), 1.4));
      // In copses: a tree stands where the copses' noise is high.
      if (layered(x * 0.018 + 7.7, z * 0.018 - 3.1, 2) < 0.5) continue;
      const y = Math.max(0, landHeight(x, z, bank)) - 0.4;
      tree(x, z, 1.25 + 0.75 * copses(), copses() < realm.autumn, 22, y, true);
      planted++;
    }
  }

  // Low hills that rise into mountains, as one sheet of land round the yard.
  const [landDetail, landClear] = realm.farLand ?? [0, 0];
  const land = new THREE.Mesh(
    landGeo(new THREE.Color(mood.fogColor), new THREE.Color(mood.mountains.haze), new THREE.Color(mood.mountains.rock), new THREE.Color(mood.mountains.snow), mood.fogDensity, site.water?.bank ?? 0, sunGlow),
    farLandMaterial({
      toSun: SUN_DIR,
      sun: new THREE.Color(mood.sunColor).multiplyScalar(mood.sunIntensity / Math.PI),
      sky: LAND_SKY,
      detail: landDetail,
      clear: landClear,
      ...(realm.clouds ? { clouds: realm.clouds } : {}),
      rock: new THREE.Color(mood.mountains.rock),
      snow: new THREE.Color(mood.mountains.snow),
      woods: { autumn: realm.autumn },
    }),
  );
  land.name = 'land';
  group.add(land);

  // -------------------------------------------------------- grass, flowers
  const tuftGeo = (() => {
    // Three small cards crossed through one root, each with a tuft drawn on it.
    const position: number[] = [], uv: number[] = [], color: number[] = [], normal: number[] = [];
    const half = 0.2, tall = 0.26;
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI + 0.3;
      const cx = Math.cos(a) * half, cz = Math.sin(a) * half;
      const u0 = (k % 2) * 0.5 + 0.006, u1 = u0 + 0.488;
      const corners = [[-cx, 0, -cz, u0, 0.01, 0.5], [cx, 0, cz, u1, 0.01, 0.5], [cx, tall, cz, u1, 0.99, 1.1], [-cx, tall, -cz, u0, 0.99, 1.1]];
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const [x, y, z, u, v, shade] = corners[i] as [number, number, number, number, number, number];
        position.push(x, y, z);
        uv.push(u, v);
        // Dark at the root where blades shade one another, and lit like the ground beneath them.
        color.push(shade, shade, shade);
        normal.push(0, 1, 0);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    return geo;
  })();
  const dummy = new THREE.Object3D();
  const tuftColor = new THREE.Color();
  const grassTint = new THREE.Color(tint('grass'));
  const onPath = (x: number, y: number, z: number, margin: number): boolean => y < 0.2 && distanceToPaths(site.paths, x, z) < margin;
  const covered = (x: number, y: number, z: number): boolean =>
    (yard
      ? blockedForGrass(map, x, z)
      : blockedAt(map.pieces, x, y, z) ||
        site.bare.some(([x1, x2, z1, z2]) => x > x1 && x < x2 && z > z1 && z < z2) ||
        (site.paved ?? []).some((p) => Math.abs(p.y - y) < 0.3 && x > p.x1 - 0.2 && x < p.x2 + 0.2 && z > p.z1 - 0.2 && z < p.z2 + 0.2)) || keepClear(x, z) ||
    // The stones the healing draughts stand over are kept clear, so the ring round each can be seen filling.
    (map.draughts ?? []).some((d) => Math.abs(d.y - y) < 0.5 && Math.hypot(d.x - x, d.z - z) < 0.85);
  const areaOf = (l: { x1: number; x2: number; z1: number; z2: number }): number => (l.x2 - l.x1) * (l.z2 - l.z1);
  /** Grows one kind of tuft over the lawns of that kind, as thick as each asks, up to `most` in all (scaled by MAX_GRASS for Ultra). */
  const sow = (kind: 'grass' | 'wheat', picture: string, most: number): { mesh: THREE.InstancedMesh; placed: number } => {
    const lawns = site.lawns.filter((l) => (l.kind ?? 'grass') === kind);
    const asked = lawns.map((l) => areaOf(l) * (l.thick ?? 13));
    const all = asked.reduce((sum, n) => sum + n, 0);
    // High (1.0) draws the historical tuft count; Ultra (1.25) draws 1.25x.
    const baseTotal = yard ? 34000 : Math.min(most, Math.round(all));
    const total = Math.round(baseTotal * MAX_GRASS);
    const mesh = new THREE.InstancedMesh(tuftGeo, grassMaterial(picture, 2.4, kind === 'wheat'), Math.max(1, total));
    let placed = 0;
    lawns.forEach((lawn, i) => {
      const share = Math.round((asked[i]! / Math.max(all, 1)) * total);
      for (let grown = 0, tries = 0; grown < share && placed < total && tries < share * 6; tries++) {
        const x = rand(lawn.x1, lawn.x2), z = rand(lawn.z1, lawn.z2);
        if (onPath(x, lawn.y, z, 0.7)) continue;
        if (covered(x, lawn.y, z)) continue;
        dummy.position.set(x, lawn.y, z);
        dummy.rotation.set(0, rand(0, TAU), 0);
        const s = rand(0.7, 1.25);
        if (kind === 'wheat') dummy.scale.set(s * 2.6, s * rand(3.3, 4.1), s * 2.6);
        else dummy.scale.set(s, s * rand(0.6, 1.5), s);
        dummy.updateMatrix();
        mesh.setMatrixAt(placed, dummy.matrix);
        // Each tuft is toned a little differently, so a lawn is not one flat colour.
        if (kind === 'wheat') tuftColor.setHSL(rand(0.11, 0.14), rand(0.1, 0.3), rand(0.74, 0.96), THREE.SRGBColorSpace);
        else tuftColor.setHSL(rand(0.14, 0.3), rand(0.08, 0.24), rand(0.56, 0.8), THREE.SRGBColorSpace).multiply(grassTint);
        mesh.setColorAt(placed, tuftColor);
        placed++;
        grown++;
      }
    });
    mesh.count = Math.round(placed / MAX_GRASS);
    mesh.receiveShadow = true;
    mesh.name = kind;
    group.add(mesh);
    return { mesh, placed };
  };
  const grass = sow('grass', 'grass/tuft.webp', 46000);
  const wheat = site.lawns.some((l) => l.kind === 'wheat') ? sow('wheat', 'grass/wheat.webp', 42000) : null;

  const flowerLawns = site.lawns.filter((l) => (l.kind ?? 'grass') === 'grass' && l.x2 - l.x1 > 2 && l.z2 - l.z1 > 2);
  const flowerGround = flowerLawns.reduce((sum, l) => sum + areaOf(l), 0);
  const FLOWERS = yard ? 360 : Math.min(900, Math.round(flowerGround * 0.14));
  const flowers = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.022, 0), new THREE.MeshStandardMaterial({ roughness: 0.7 }), Math.max(1, FLOWERS));
  const flowerColors = [0xf4f0e2, 0xe9c84a, 0xc9a7d8, 0xf4f0e2, 0xe9c84a];
  let flowerCount = 0;
  for (let tries = 0; flowerLawns.length > 0 && flowerCount < FLOWERS && tries < FLOWERS * 8; tries++) {
    // Flowers come in drifts rather than evenly.
    let lawn = flowerLawns[0]!;
    if (flowerLawns.length > 1) {
      let pick = rand(0, flowerGround);
      for (const l of flowerLawns) {
        lawn = l;
        pick -= areaOf(l);
        if (pick <= 0) break;
      }
    }
    const cx = rand(lawn.x1 + 0.6, lawn.x2 - 0.6), cz = rand(lawn.z1 + 0.6, lawn.z2 - 0.6);
    const colour = flowerColors[Math.floor(rand(0, flowerColors.length))]!;
    for (let k = 0; k < 7 && flowerCount < FLOWERS; k++) {
      const x = cx + rand(-1.4, 1.4), z = cz + rand(-1.4, 1.4);
      if (x < lawn.x1 || x > lawn.x2 || z < lawn.z1 || z > lawn.z2 || onPath(x, lawn.y, z, 1) || covered(x, lawn.y, z)) continue;
      dummy.position.set(x, lawn.y + rand(0.16, 0.26), z);
      dummy.rotation.set(rand(0, 3), rand(0, 3), 0);
      dummy.scale.set(rand(0.8, 1.4), 0.5, rand(0.8, 1.4));
      dummy.updateMatrix();
      flowers.setMatrixAt(flowerCount, dummy.matrix);
      flowers.setColorAt(flowerCount, tuftColor.set(colour));
      flowerCount++;
    }
  }
  flowers.count = flowerCount;
  flowers.name = 'flowers';
  group.add(flowers);

  // ------------------------------------------------------------- assemble
  const solidGroup = solid.build(mats);
  for (const mesh of solidGroup.children) if (mesh.name === 'batch:scree') mesh.castShadow = false;
  const sceneryGroup = scenery.build(mats);
  for (const mesh of sceneryGroup.children as THREE.Mesh[]) {
    // Far scenery does not need to throw shadows into the yard.
    if (/glass/.test(mesh.name)) mesh.castShadow = false;
  }
  group.add(solidGroup, sceneryGroup, wrapped.build(wraps));

  // The pieces that are only there for a match are built apart, so the practice yard can put them away.
  solid = new Batcher(12);
  for (const piece of matchOnly) dressPiece(piece);
  // Shade where walls meet the ground and in corners, worked out once for this map's solid pieces. With the
  // pieces that are only there for a match it is worked out again, the first time a match stands them up.
  const openShade = bakeWorldShade(map.pieces, realm.shade ?? 0);
  let matchShade: WorldShade | null | undefined = matchOnly.length ? undefined : openShade;
  let wallShade = openShade;
  showWorldShade(wallShade);
  const matchGroup = solid.build(mats);
  matchGroup.name = 'match';
  matchGroup.visible = false;
  group.add(matchGroup);

  // Bespoke architectural fire-sconces & stone-plinth hearth braziers across all 6 Campaign/Arena realms so
  // every realm radiates warm, floor-grounded firelight pools (zero floating halos, zero extra dynamic lights).
  const sconceFloorY = new Map<number, number>();
  if (
    map.id === 'crucible' ||
    map.id === 'bellgarth' ||
    map.id === 'vowbridge' ||
    map.id === 'harrowmill' ||
    map.id === 'fanewood' ||
    map.id === 'hewnhollow'
  ) {
    const sconceMetal = new THREE.MeshStandardMaterial({
      color:
        map.id === 'bellgarth' || map.id === 'fanewood'
          ? 0x5c4632
          : map.id === 'vowbridge' || map.id === 'harrowmill'
            ? 0x4e3c2c
            : 0x3b2c26,
      metalness: 0.74,
      roughness: 0.36,
    });
    const sconceCupGeo = new THREE.CylinderGeometry(0.46, 0.24, 0.42, 8);
    const sconceRimGeo = new THREE.TorusGeometry(0.45, 0.055, 6, 12).rotateX(Math.PI / 2);
    const sconceBracketGeo = new THREE.BoxGeometry(0.22, 0.28, 0.65);
    const addSconce = (bx: number, by: number, bz: number, backDx: number, backDz: number, floorY: number, flameH = 1.05): void => {
      const cup = new THREE.Mesh(sconceCupGeo, sconceMetal);
      cup.position.set(bx, by, bz);
      cup.castShadow = true;
      const rim = new THREE.Mesh(sconceRimGeo, sconceMetal);
      rim.position.set(bx, by + 0.19, bz);
      const bracket = new THREE.Mesh(sconceBracketGeo, sconceMetal);
      bracket.position.set(bx + backDx, by - 0.14, bz + backDz);
      if (Math.abs(backDx) > Math.abs(backDz)) bracket.rotation.y = Math.PI / 2;
      group.add(cup, rim, bracket);
      const idx = bowlFires.length;
      bowlFires.push({ x: bx, y: by + 0.16, z: bz, width: 0.42, height: flameH, bed: 0.35 });
      sconceFloorY.set(idx, floorY + 0.04);
      flamePoints.push(V(bx, by + 0.5, bz));
    };
    const addPedestalBrazier = (bx: number, by: number, bz: number, floorY: number, flameH = 0.96): void => {
      const cup = new THREE.Mesh(sconceCupGeo, sconceMetal);
      cup.position.set(bx, by, bz);
      cup.castShadow = true;
      const rim = new THREE.Mesh(sconceRimGeo, sconceMetal);
      rim.position.set(bx, by + 0.19, bz);
      group.add(cup, rim);
      const idx = bowlFires.length;
      bowlFires.push({ x: bx, y: by + 0.16, z: bz, width: 0.44, height: flameH, bed: 0.36 });
      sconceFloorY.set(idx, floorY + 0.04);
      flamePoints.push(V(bx, by + 0.48, bz));
    };

    if (map.id === 'crucible') {
      for (const sz of [-1, 1] as const) {
        for (const bx of [-9.4, -3.85, 3.85, 9.4] as const) {
          addSconce(bx, 2.65, sz * 88.55, 0, -sz * 0.34, 0, 1.08);
        }
      }
    } else if (map.id === 'bellgarth') {
      // Eight warm candlelight wall sconces ringing Bellgarth's twilight hilltop cloister court (TOP = 6.0 m).
      for (const s of [-1, 1] as const) {
        addSconce(s * 6.55, 8.2, -3.5, s * 0.3, 0, 6.0, 0.88);
        addSconce(s * 6.55, 8.2, 3.5, s * 0.3, 0, 6.0, 0.88);
        addSconce(-3.5, 8.2, s * 6.55, 0, s * 0.3, 6.0, 0.88);
        addSconce(3.5, 8.2, s * 6.55, 0, s * 0.3, 6.0, 0.88);
      }
    } else if (map.id === 'vowbridge') {
      // Four river-square parapet hearth bowls + two west rampart Market Square wall sconces (DECK = 8.0 m).
      for (const sz of [-1, 1] as const) {
        addPedestalBrazier(11.8, 9.6, sz * 4.6, 8.0, 0.88);
        addPedestalBrazier(11.8, 9.6, sz * 8.6, 8.0, 0.88);
        addSconce(-11.55, 10.25, sz * 26.0, -0.35, 0, 8.0, 0.94);
      }
    } else if (map.id === 'harrowmill') {
      // Four harvest hearth braziers perched directly atop the Farm Gate stone pillars (top y = 2.8 m, LANE = 0).
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          addPedestalBrazier(sx * 3.55, 3.0, sz * 12.5, 0, 0.9);
        }
      }
    } else if (map.id === 'fanewood') {
      // Four ancient grove sanctuary braziers perched atop the broken temple column stumps (PLATFORM = 2.6 m).
      for (const sz of [-1, 1] as const) {
        addPedestalBrazier(6.5, 5.0, sz * 3.0, 2.6, 0.95);
        addPedestalBrazier(-6.5, 4.2, sz * 8.0, 2.6, 0.95);
      }
    } else if (map.id === 'hewnhollow') {
      // Four quarry-pit foundry cliff sconces (FLOOR = -4.5 m) + four ridge-court smelter bowls (RIM = 0).
      for (const sz of [-1, 1] as const) {
        for (const sx of [-1, 1] as const) {
          addSconce(sx * 10.45, -1.6, sz * 3.2, -sx * 0.35, 0, -4.5, 1.05);
        }
        addPedestalBrazier(-9.55, 1.3, sz * 6.75, 0, 0.96);
        addPedestalBrazier(9.55, 1.3, sz * 10.2, 0, 0.96);
      }
    }
  }

  // Fire in the bowls, every one drawn in one go.
  const bowlFlames = new Flames(bowlFires, FIRE_COLOURS, 3);
  const bounce = realm.brazierBounce ?? 0;
  if (bounce > 0) {
    bowlFlames.material.uniforms.flameStrength!.value = 1 + 0.45 * bounce;
    bowlFlames.size(1 + 0.12 * bounce, 1 + 0.18 * bounce);
  }
  // Soft Gaussian warm firelight bounce pools under braziers across every map (carries hearth mood on Low tier too).
  const poolPower = Math.max(0.36, bounce);
  if (bowlFires.length > 0) {
    const haloGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const haloMat = brazierHaloMaterial();
    haloMat.uniforms.uStrength!.value = 0.26 + 0.26 * poolPower;
    const halos = new THREE.InstancedMesh(haloGeo, haloMat, bowlFires.length);
    const hm = new THREE.Matrix4();
    const hs = new THREE.Vector3();
    const hq = new THREE.Quaternion();
    const hp = new THREE.Vector3();
    bowlFires.forEach((spot, i) => {
      const radius = (4.0 + spot.width * 2.2) * (0.85 + 0.3 * poolPower);
      const haloY = sconceFloorY.get(i) ?? Math.max(0.04, spot.y - 0.52);
      hp.set(spot.x, haloY, spot.z);
      hs.set(radius, 1, radius);
      hm.compose(hp, hq, hs);
      halos.setMatrixAt(i, hm);
    });
    halos.count = bowlFires.length;
    halos.name = 'brazier-bounce';
    halos.renderOrder = 4;
    group.add(halos);
  }
  group.add(bowlFlames.mesh);

  // The shrine's fire is the biggest on the map. A mode can put it out and light it again (see `setShrine`).
  const shrineFlames = new Flames(shrineFires, FIRE_COLOURS, 5);
  group.add(shrineFlames.mesh);
  const shrineSparks: THREE.Vector3[] = [];
  let shrineLit = 1;
  for (const at of shrinePoints) {
    const sparks = at.clone().setY(at.y + 0.3);
    shrineSparks.push(sparks);
    flamePoints.push(sparks);
  }

  // A windmill's sails: four stocks through a hub, each with a lattice and a cloth, turning in the wind.
  const sails: THREE.Group[] = [];
  const dyed = (geo: THREE.BufferGeometry, colour: THREE.ColorRepresentation): THREE.BufferGeometry => {
    const c = new THREE.Color(colour);
    const count = geo.getAttribute('position').count;
    const colours = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) colours.set([c.r, c.g, c.b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    return geo;
  };
  for (const foot of mills) {
    // The cap faces the threshing floor, so the sails turn over it.
    const hub = new THREE.Group();
    hub.position.set(foot.x + 3.7, foot.y + 13.4, foot.z);
    const timber = new THREE.MeshStandardMaterial({ color: 0x5a4a3a, roughness: 0.9, vertexColors: true });
    const axle = new THREE.Mesh(dyed(new THREE.CylinderGeometry(0.28, 0.34, 2.6, 10).rotateZ(Math.PI / 2), 0xffffff), timber);
    axle.position.x = -0.9;
    hub.add(axle);
    const wheel = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.rotation.x = (i / 4) * TAU;
      const stock = new THREE.Mesh(dyed(new THREE.BoxGeometry(0.16, 8.6, 0.2).translate(0, 4.3, 0), 0xffffff), timber);
      arm.add(stock);
      // The lattice lies to one side of the stock, and a little turned to catch the wind.
      const frame = new THREE.Group();
      frame.position.set(0.02, 0, 0);
      frame.rotation.y = 0.16;
      for (const z of [0.5, 1.0, 1.5]) frame.add(new THREE.Mesh(dyed(new THREE.BoxGeometry(0.05, 6.4, 0.06).translate(0, 5.3, z), 0xffffff), timber));
      for (let k = 0; k <= 8; k++) frame.add(new THREE.Mesh(dyed(new THREE.BoxGeometry(0.05, 0.06, 1.56).translate(0, 2.1 + k * 0.8, 0.76), 0xffffff), timber));
      const cloth = new THREE.Mesh(dyed(repeats(new THREE.PlaneGeometry(1.5, 6.3).rotateY(Math.PI / 2).translate(0.04, 5.3, 0.76), 1, 4), 0xeadfc6), wraps.sail);
      frame.add(cloth);
      arm.add(frame);
      wheel.add(arm);
    }
    hub.add(wheel);
    hub.traverse((part) => {
      if ((part as THREE.Mesh).isMesh) part.castShadow = part.receiveShadow = true;
    });
    group.add(hub);
    sails.push(wheel);
  }

  // ------------------------------------------------------------ the sky
  const skyPicture = worldTexture(`sky/${realm.sky}.webp`, true);
  skyPicture.wrapT = THREE.ClampToEdgeWrapping;
  const [skyR, skyG, skyB] = realm.skyTint ?? [1, 1, 1];
  const skyColor = new THREE.Color(skyR, skyG, skyB).multiplyScalar(realm.skyBright);
  const sky = new THREE.Mesh(
    panoramaGeo(860, realm.skySun, SKY_LOWEST),
    new THREE.MeshBasicMaterial({ map: skyPicture, color: skyColor, side: THREE.DoubleSide, fog: false, depthWrite: false }),
  );
  // The sky leaves its alpha empty and everything drawn in front of it fills it, so the rays of sunlight can
  // tell open sky from the rest (see sunRays.ts).
  const skyMaterial = sky.material as THREE.MeshBasicMaterial;
  skyMaterial.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n\tgl_FragColor.a = 0.0;');
  };
  skyMaterial.customProgramCacheKey = () => 'sky-open';
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  sky.name = 'sky';
  // The sky goes wherever the eye goes, as a real one does. Left in the middle of the map, part of it lies
  // beyond the farthest the eye draws (900 metres) from the edges of the larger maps, and shows as a black hole.
  sky.onBeforeRender = (_renderer, _scene, camera) => {
    sky.position.setFromMatrixPosition(camera.matrixWorld);
    sky.updateMatrixWorld();
  };
  group.add(sky);

  // --------------------------------------------------------------- lights
  const sun = new THREE.DirectionalLight(mood.sunColor, mood.sunIntensity);
  const sunAim = yard ? V(0, 0, -4) : V(0, 0, 0);
  sun.position.copy(SUN_DIR).multiplyScalar(yard ? 90 : 150).add(sunAim);
  sun.target.position.copy(sunAim);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  const cam = sun.shadow.camera;
  if (yard) {
    cam.left = -44;
    cam.right = 44;
    cam.top = 46;
    cam.bottom = -46;
    cam.near = 10;
    cam.far = 190;
  } else {
    // The shadows must cover the whole map, from its lowest ground to its tallest roof, as the sun sees it.
    const seen = new THREE.Matrix4().lookAt(sun.position, sunAim, UP).invert();
    const corner = V(0, 0, 0);
    let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity, near = Infinity, far = -Infinity;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [-5, 32]) {
      corner.set(sx * site.shadow.halfX, y, sz * site.shadow.halfZ).sub(sun.position).applyMatrix4(seen);
      left = Math.min(left, corner.x);
      right = Math.max(right, corner.x);
      bottom = Math.min(bottom, corner.y);
      top = Math.max(top, corner.y);
      near = Math.min(near, -corner.z);
      far = Math.max(far, -corner.z);
    }
    cam.left = left;
    cam.right = right;
    cam.top = top;
    cam.bottom = bottom;
    cam.near = Math.max(1, near - 5);
    cam.far = far + 5;
  }
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = 2.5;
  group.add(sun, sun.target);
  // Dust and pollen in the air near the eye, glinting where the sun reaches it (see motes.ts).
  const motes = realm.motes ? makeMotes(sun, SUN_DIR, realm.motes) : null;
  if (motes) group.add(motes.points);
  // Drifting realm-tinted ember/firefly/chaff motes across twilight, misty woods, quarry, and Crucible.
  const emberMotes = realm.emberMotes ? makeEmberMotes(realm.emberMotes, realm.emberMoteTint ?? [1, 1, 1]) : null;
  if (emberMotes) group.add(emberMotes.points);
  // A wisp of smoke from every chimney, leaning on the breeze (see smoke.ts).
  if (realm.smoke && chimneys.length) group.add(makeSmoke(chimneys, sun, SUN_DIR, LAND_SKY, realm.smoke).mesh);
  // Now and then a leaf comes down from a tree, most of all from those that have turned (see leaves.ts).
  const leaves = realm.leaves && leafTrees.length ? makeLeaves(leafTrees, sun, SUN_DIR, LAND_SKY, realm.leaves) : null;
  if (leaves) group.add(leaves.mesh);
  // A flock or two of birds wheeling high over the map, above its tallest roof (see birds.ts).
  if (realm.birds) group.add(makeBirds(realm.birds, new THREE.Vector2(sunAim.x, sunAim.z), 38, sun, SUN_DIR, LAND_SKY).mesh);
  // Stands in for the sky's own light until its picture has arrived.
  const fill = new THREE.HemisphereLight(mood.skyLight, mood.groundLight, mood.skyLightIntensity);
  group.add(fill);

  // ----------------------------------------- The Ashen Crucible hazard surfaces & anchors
  const crucibleHazards = map.id === 'crucible' ? buildCrucibleHazards() : null;
  if (crucibleHazards) group.add(crucibleHazards.group);
  const lavaMaterial = crucibleHazards?.lavaMaterial ?? null;

  // Mode-lazy Raid / Hazard overlay (0 allocations & 0 GLB fetches until syncRaidVisuals is called).
  const raidOverlay = new RaidOverlay();
  group.add(raidOverlay.root);

  return {
    group,
    sun,
    flamePoints,
    raidOverlay,
    lavaMaterial,
    syncRaidVisuals(frame) {
      raidOverlay.sync(frame);
    },
    disposeRaidVisuals() {
      raidOverlay.clear();
    },
    update(time) {
      realGlobals.time.value = time;
      // The flames flicker by themselves; the shrine's burns as high as the mode has it lit.
      shrineFlames.mesh.visible = shrineFires.length > 0 && shrineLit > 0.02;
      shrineFlames.size(0.45 + 0.55 * shrineLit, shrineLit);
      // Being kindled, its logs glow first, then its coals catch, then it burns up.
      shrineFlames.bed(THREE.MathUtils.smoothstep(shrineLit, 0.04, 0.4));
      setCharHeat(mats.shrineChar!, Math.min(1, shrineLit * 2.5));
      for (let i = 0; i < sails.length; i++) sails[i]!.rotation.x = time * 0.5 + i * 0.7;
      driftClouds(land.material, time);
      if (river) driftWater(river, time);
      else if (ripples) ripples.offset.set(time * 0.012, time * 0.002);
      crucibleHazards?.update(time);
    },
    thin(share) {
      const clamped = Math.max(0, share);
      const kGrass = Math.min(1, clamped / MAX_GRASS);
      grass.mesh.count = Math.round(grass.placed * kGrass);
      // Wheat is the look of its map, so it is thinned less below High while scaling cleanly to 1.25x on Ultra.
      const kWheat = Math.min(1, (clamped > 1 ? clamped : 0.5 + 0.5 * clamped) / MAX_GRASS);
      if (wheat) wheat.mesh.count = Math.round(wheat.placed * kWheat);
      const k = Math.min(1, clamped);
      motes?.thin(0.4 + 0.6 * k);
      emberMotes?.thin(0.4 + 0.6 * k);
      leaves?.thin(0.4 + 0.6 * k);
    },
    setMatch(on) {
      matchGroup.visible = on;
      if (on && matchShade === undefined) matchShade = bakeWorldShade([...map.pieces, ...matchOnly], realm.shade ?? 0);
      wallShade = on ? (matchShade ?? null) : openShade;
      showWorldShade(wallShade);
    },
    setSide(mine) {
      const foe = foeColor === 'yellow' ? FOE_BANNER : mood.banners[0];
      for (const team of [0, 1] as const) for (const m of teamCloths[team]) m.color.setHex(team === mine ? mood.banners[1] : foe);
    },
    setShrine(level) {
      shrineLit = Math.min(1, Math.max(0, level));
      // Sparks only rise from a fire that is burning.
      for (const sparks of shrineSparks) {
        const at = flamePoints.indexOf(sparks);
        if (shrineLit > 0.5 && at < 0) flamePoints.push(sparks);
        else if (shrineLit <= 0.5 && at >= 0) flamePoints.splice(at, 1);
      }
    },
    dress(renderer, scene, lit, again) {
      // Restore ALL module-level mood uniforms on every map switch, including cached world hits.
      applyWorldMoodGlobals(mood, effectiveSunDir);
      showWorldShade(wallShade);
      // A reset graphics card has lost the river's mirror with everything else made on it.
      if (again && river?.envMap) {
        river.envMap.dispose();
        river.envMap = null;
      }
      // The river mirrors the sky and the far land, from a picture made once the sky's own has come in.
      if (river && !river.envMap) {
        const water = river, level = site.water!.level;
        const mirror = (tries: number): void => {
          if (water.envMap) return;
          const image = skyPicture.image as { width?: number } | undefined;
          if (!image?.width) {
            if (tries > 0) setTimeout(() => mirror(tries - 1), 250);
            return;
          }
          const skyAgain = new THREE.Mesh(sky.geometry, sky.material);
          skyAgain.renderOrder = -10;
          // The mirror is made once, so the clouds' shadows, which move on, are left out of it.
          withoutClouds(land.material, () => mirrorWater(renderer, water, [skyAgain, new THREE.Mesh(land.geometry, land.material)], level, realm.skyBright));
        };
        mirror(80);
      }
      // The sky lights the world: the whole panorama, tinted by the map's skyTint with ground bounce below,
      // becomes the IBL environment filling every shadow and polished surface.
      // Asked for again if it fails to come: without it the world keeps only its fill light until the page is reloaded.
      const lightFrom = (picture: THREE.Texture): void => {
        picture.colorSpace = THREE.SRGBColorSpace;
        const around = new THREE.Scene();
        const above = new THREE.Mesh(
          panoramaGeo(60, realm.skySun, 90),
          new THREE.MeshBasicMaterial({ map: picture, color: new THREE.Color(skyR, skyG, skyB), side: THREE.DoubleSide }),
        );
        const groundBounce = new THREE.Color(mood.groundLight).multiplyScalar(0.55);
        if (bounce > 0) groundBounce.lerp(new THREE.Color(0.52, 0.28, 0.14), Math.min(0.6, 0.45 * bounce));
        const below = new THREE.Mesh(new THREE.CircleGeometry(59, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: groundBounce }));
        below.position.y = -1.5;
        around.add(above, below);
        const generator = new THREE.PMREMGenerator(renderer);
        const light = generator.fromScene(around, 0, 0.1, 200);
        // The world's light is known by its picture alone, and letting go of that alone frees nothing on the graphics
        // card: what holds it there is what it was drawn into. So the two go together, when the next world's light comes in.
        light.texture.addEventListener('dispose', () => light.dispose());
        scene.environment = light.texture;
        scene.environmentIntensity = realm.skyLight;
        generator.dispose();
        picture.dispose();
        // What the picture was hung on is done with too: this runs each time the world is put up, and they were never let go.
        for (const hung of [above, below]) {
          hung.geometry.dispose();
          hung.material.dispose();
        }
        fill.intensity = 0;
        lit?.(scene.environment, realm.skyLight);
      };
      const skyLight = `${import.meta.env.BASE_URL}assets/world/sky/${realm.sky}-light.webp`;
      againByCallback((failed) => new THREE.TextureLoader().load(skyLight, lightFrom, undefined, failed), () => console.warn(`Oathfire could not load the sky's light ${skyLight}.`));
    },
  };
};
