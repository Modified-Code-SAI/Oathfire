// Persistent battle decals: scorch craters with cooling glowing embers, frost rime and cracked ice,
// lightning Lichtenberg arcs, necrotic blight rings, seared consecration sigils, and weapon impact gouges.
// Rendered in a single InstancedMesh draw call backed by a module-scoped singleton ShaderMaterial
// (keepShaders.ts compliant) reading billowMap() with zero per-frame allocations.

import * as THREE from 'three';
import type { V3 } from '../../sim/vec';
import { plainRng } from '../rng';
import { billowMap } from './billow';
import type { Ground } from './fx';

export type DecalKind = 'scorch' | 'frost' | 'lightning' | 'blight' | 'consecrate' | 'gouge';

export const DECAL_KINDS: readonly DecalKind[] = ['scorch', 'frost', 'lightning', 'blight', 'consecrate', 'gouge'];

const KIND_INDEX: Readonly<Record<DecalKind, number>> = {
  scorch: 0,
  frost: 1,
  lightning: 2,
  blight: 3,
  consecrate: 4,
  gouge: 5,
};

const DEFAULT_LIFE: Readonly<Record<DecalKind, number>> = {
  scorch: 4.5,
  frost: 3.5,
  lightning: 3.0,
  blight: 3.8,
  consecrate: 3.8,
  gouge: 4.0,
};

/** Cooling/glow fade durations in seconds [min, max]; trimmed to prevent arena visual clutter. */
const EMBER_RANGE: Readonly<Record<DecalKind, readonly [number, number]>> = {
  scorch: [2.2, 3.6],
  frost: [1.5, 2.4],
  lightning: [1.0, 1.8],
  blight: [1.8, 2.8],
  consecrate: [2.0, 3.0],
  gouge: [0.8, 1.4],
};

/** Pre-allocated slot ceiling covering lowest (0) through ultra (64) without GPU buffer reallocation. */
const DEFAULT_MAX_SLOTS = 64;
const LIFT = 0.025;
const SLOT_LIFT = 0.001;

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const UP_AXIS = new THREE.Vector3(0, 1, 0);
const ZERO_MAT = new THREE.Matrix4().makeScale(0, 0, 0);

const DECAL_VERT = /* glsl */ `
attribute vec4 aDecal;
varying vec2 vUv;
varying vec4 vDecal;
void main() {
  vUv = uv;
  vDecal = aDecal;
  if (aDecal.y <= 0.001) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`;

const DECAL_FRAG = /* glsl */ `
uniform sampler2D billowMap;
varying vec2 vUv;
varying vec4 vDecal;

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;

  float k = floor(vDecal.x + 0.5);
  float fade = vDecal.y;
  float heat = vDecal.z * vDecal.z;
  float seed = vDecal.w;

  vec2 uvBase = p * 0.45 + vec2(seed * 5.7, seed * 3.1);
  vec4 nA = texture2D(billowMap, uvBase);
  vec4 nB = texture2D(billowMap, p * 0.96 + vec2(seed * 9.3, -seed * 4.7));
  float n1 = nA.r;
  float n2 = nB.g;
  float n3 = nA.b;
  float ang = atan(p.y, p.x);
  // Universal organic feather so no decal ever exhibits a hard pasted-sticker perimeter.
  float feather = 1.0 - smoothstep(0.62, 1.0, r + (n1 - 0.5) * 0.18);

  vec3 col = vec3(0.0);
  float baseAlpha = 0.0;

  if (k < 0.5) {
    // 0: Scorch & ember crater with feathered soot halo and HDR magma cracks.
    float ragged = r + (n1 - 0.5) * 0.34 + (n3 - 0.5) * 0.14;
    float edge = (1.0 - smoothstep(0.28, 0.94, ragged)) * feather;
    float radialStreak = 0.78 + 0.22 * sin(ang * 9.0 + n1 * 4.2);
    vec3 soot = vec3(0.035, 0.025, 0.02) * radialStreak;
    float ridge = pow(max(0.0, 1.0 - abs(n2 * 2.0 - 1.0)), 4.5);
    float cracks = ridge * (1.0 - smoothstep(0.08, 0.76, r)) * heat;
    float coreHot = (1.0 - smoothstep(0.0, 0.46, r)) * (0.45 + 0.55 * n1) * heat;
    vec3 emberCol = mix(vec3(1.25, 0.24, 0.02), vec3(2.15, 0.96, 0.22), clamp(heat * 0.85 + coreHot, 0.0, 1.0));
    col = soot + emberCol * (cracks * 1.65 + coreHot * 0.78);
    baseAlpha = clamp(edge * 0.74 + cracks * 0.52, 0.0, 0.92);
  } else if (k < 1.5) {
    // 1: Frost rime & delicate crystalline star web.
    float star = cos(ang * 6.0 + seed * 6.2832) * 0.14;
    float edge = (1.0 - smoothstep(0.30, 0.94, r + star + (n1 - 0.5) * 0.26)) * feather;
    float cracks = pow(max(0.0, 1.0 - abs(sin(ang * 6.0 + n1 * 2.4))), 12.0) * (1.0 - smoothstep(0.12, 0.92, r));
    float fineWeb = pow(max(0.0, 1.0 - abs(n2 * 2.0 - 1.0)), 5.0) * (1.0 - smoothstep(0.15, 0.88, r));
    vec3 ice = mix(vec3(0.50, 0.82, 1.0), vec3(0.78, 0.94, 1.0), n2);
    vec3 glint = vec3(1.35, 1.65, 1.95) * (0.45 + 0.65 * heat);
    col = mix(ice, glint, clamp(cracks * 0.9 + fineWeb * 0.65, 0.0, 1.0));
    baseAlpha = clamp(edge * (0.48 + 0.24 * n3) + (cracks + fineWeb * 0.5) * 0.42, 0.0, 0.84);
  } else if (k < 2.5) {
    // 2: Lightning char with sharp branching HDR Lichtenberg arcs.
    float charCore = (1.0 - smoothstep(0.14, 0.74, r + (n1 - 0.5) * 0.30)) * feather;
    float branch = pow(max(0.0, 1.0 - abs(sin(ang * 7.0 + n2 * 5.5 + r * 4.5))), 13.0) * (1.0 - smoothstep(0.06, 0.94, r));
    float fineBranch = pow(max(0.0, 1.0 - abs(sin(ang * 13.0 - n1 * 4.2 + r * 6.5))), 14.0) * (1.0 - smoothstep(0.18, 0.82, r));
    float arcs = clamp(branch + fineBranch * 0.7, 0.0, 1.0);
    vec3 soot = vec3(0.04, 0.05, 0.08);
    vec3 staticGlow = vec3(1.05, 1.55, 2.20) * (0.22 + 1.05 * heat);
    col = mix(soot, staticGlow, arcs);
    baseAlpha = clamp(charCore * 0.62 + arcs * (0.58 + 0.42 * heat), 0.0, 0.94);
  } else if (k < 3.5) {
    // 3: Necrotic blight mark with feathered dark earth and glowing grave-green veins.
    float edge = (1.0 - smoothstep(0.32, 0.94, r + (n1 - 0.5) * 0.28)) * feather;
    float outerRing = smoothstep(0.54, 0.68, r) * (1.0 - smoothstep(0.70, 0.88, r)) * feather;
    float veins = pow(max(0.0, 1.0 - abs(n2 * 2.0 - 1.0)), 4.8) * (1.0 - smoothstep(0.10, 0.90, r));
    vec3 earth = vec3(0.045, 0.075, 0.045);
    vec3 venom = vec3(0.48, 1.45, 0.45) * (0.28 + 0.85 * heat);
    col = earth + venom * (outerRing * 0.7 + veins * 1.35);
    baseAlpha = clamp(edge * 0.62 + outerRing * 0.32 + veins * 0.35, 0.0, 0.88);
  } else if (k < 4.5) {
    // 4: Seared consecration sigil — delicate golden etched rings without a dark circular blob.
    float base = (1.0 - smoothstep(0.28, 0.92, r + (n1 - 0.5) * 0.20)) * feather;
    float ringA = (1.0 - smoothstep(0.0, 0.055, abs(r - 0.80))) * (0.7 + 0.3 * n2);
    float ringB = (1.0 - smoothstep(0.0, 0.048, abs(r - 0.50))) * (0.7 + 0.3 * n1);
    float spokes = pow(abs(cos(ang * 4.0)), 18.0) * smoothstep(0.16, 0.28, r) * (1.0 - smoothstep(0.76, 0.88, r));
    float runes = clamp(ringA + ringB * 0.85 + spokes * 0.85, 0.0, 1.0);
    vec3 seared = vec3(0.12, 0.085, 0.04);
    vec3 gold = vec3(1.75, 1.22, 0.38) * (0.35 + 0.80 * heat);
    col = mix(seared, gold, runes);
    baseAlpha = clamp(base * 0.30 + runes * 0.78, 0.0, 0.90);
  } else {
    // 5: Weapon impact gouge — chiseled fissure with feathered stone lip & brief hot spark.
    vec2 q = vec2(p.x * 1.05, p.y * 4.2 + (n2 - 0.5) * 0.42);
    float d = length(q);
    if (d > 1.0) discard;
    float trench = 1.0 - smoothstep(0.10, 0.50, d);
    float lip = smoothstep(0.42, 0.66, d) * (1.0 - smoothstep(0.70, 0.98, d));
    float glint = (1.0 - smoothstep(0.0, 0.42, d)) * heat;
    vec3 cut = vec3(0.04, 0.032, 0.028);
    vec3 stoneLip = vec3(0.42, 0.38, 0.33);
    vec3 spark = vec3(1.65, 1.05, 0.48) * glint;
    col = mix(stoneLip, cut, trench) + spark;
    baseAlpha = clamp((trench * 0.86 + lip * 0.42) * feather, 0.0, 0.92);
  }

  float a = clamp(baseAlpha * fade, 0.0, 1.0);
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
}
`;

let sharedMaterial: THREE.ShaderMaterial | null = null;

/** Singleton ShaderMaterial shared across all Decals instances (never disposed; keepShaders.ts compliant). */
export const decalMaterial = (): THREE.ShaderMaterial => {
  if (!sharedMaterial) {
    sharedMaterial = new THREE.ShaderMaterial({
      vertexShader: DECAL_VERT,
      fragmentShader: DECAL_FRAG,
      uniforms: {
        billowMap: { value: billowMap() },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      blending: THREE.NormalBlending,
      toneMapped: false,
    });
    sharedMaterial.name = 'battle-decals';
    sharedMaterial.userData.shared = true;
  }
  return sharedMaterial;
};

export interface SurfaceHit {
  pos: V3;
  normal: V3;
  radius: number;
}

/** Validates that a decal rests on continuous static map geometry, returning snapped pos/normal/clamped radius or null. */
export type SurfaceProbe = (pos: V3, normal: V3, radius: number) => SurfaceHit | null;

export interface ProbeRayHit {
  distance: number;
  normal: V3;
}

export interface ProbeBarrier {
  pos: V3;
  yaw: number;
  halfWidth: number;
  halfHeight: number;
}

const MIN_SURFACE_RADIUS = 0.22;
const SPOKE_ANGLES = Array.from({ length: 8 }, (_, k) => [Math.cos((k / 8) * Math.PI * 2), Math.sin((k / 8) * Math.PI * 2)] as const);

/**
 * Builds a zero-allocation SurfaceProbe backed by static map collision raycasts.
 * - Rejects mid-air, unit-body, and temporary-barrier positions.
 * - Snaps position & normal to true surface geometry (tilting flush on sloped ramps and angled walls).
 * - Probes 8 tangent spokes around the contact point and binary-clamps `radius` so decals never overhang ledges,
 *   stairs, pillars, or wall corners.
 */
export const createMapSurfaceProbe = (
  raycast: (origin: V3, dir: V3, maxDist: number) => ProbeRayHit | null,
  barriers?: () => readonly ProbeBarrier[],
): SurfaceProbe => {
  const n = new THREE.Vector3();
  const sn = new THREE.Vector3();
  const t1 = new THREE.Vector3();
  const t2 = new THREE.Vector3();
  const refUp = new THREE.Vector3(0, 1, 0);
  const refX = new THREE.Vector3(1, 0, 0);
  const origin: V3 = { x: 0, y: 0, z: 0 };
  const dir: V3 = { x: 0, y: -1, z: 0 };
  const outPos: V3 = { x: 0, y: 0, z: 0 };
  const outNorm: V3 = { x: 0, y: 1, z: 0 };
  const result: SurfaceHit = { pos: outPos, normal: outNorm, radius: 0 };

  const insideBarrier = (p: V3): boolean => {
    const list = barriers?.();
    if (!list || list.length === 0) return false;
    for (const b of list) {
      const dx = p.x - b.pos.x;
      const dy = p.y - b.pos.y;
      const dz = p.z - b.pos.z;
      if (Math.abs(dy) > b.halfHeight + 0.35) continue;
      const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
      const localX = dx * c - dz * s;
      const localZ = dx * s + dz * c;
      if (Math.abs(localX) <= b.halfWidth + 0.35 && Math.abs(localZ) <= 0.42) return true;
    }
    return false;
  };

  return (pos, normal, radius) => {
    if (radius < MIN_SURFACE_RADIUS || insideBarrier(pos)) return null;
    n.set(normal.x, normal.y, normal.z);
    if (n.lengthSq() < 1e-8) n.set(0, 1, 0);
    else n.normalize();

    const backing = 0.28;
    origin.x = pos.x + n.x * backing;
    origin.y = pos.y + n.y * backing;
    origin.z = pos.z + n.z * backing;
    dir.x = -n.x;
    dir.y = -n.y;
    dir.z = -n.z;
    const centerHit = raycast(origin, dir, backing + 0.55);
    if (!centerHit || centerHit.distance < 0.005) return null;

    sn.set(centerHit.normal.x, centerHit.normal.y, centerHit.normal.z);
    if (sn.lengthSq() < 1e-8) sn.copy(n);
    else sn.normalize();
    if (sn.dot(n) < 0.25) return null;

    const cx = origin.x + dir.x * centerHit.distance;
    const cy = origin.y + dir.y * centerHit.distance;
    const cz = origin.z + dir.z * centerHit.distance;

    // Orthonormal tangent basis lying in the hit surface plane.
    t1.crossVectors(Math.abs(sn.y) < 0.9 ? refUp : refX, sn).normalize();
    t2.crossVectors(sn, t1).normalize();

    dir.x = -sn.x;
    dir.y = -sn.y;
    dir.z = -sn.z;

    const probeLift = 0.24;
    const probeMax = 0.52;
    const supported = (tx: number, ty: number, tz: number, dist: number): boolean => {
      origin.x = cx + tx * dist + sn.x * probeLift;
      origin.y = cy + ty * dist + sn.y * probeLift;
      origin.z = cz + tz * dist + sn.z * probeLift;
      const h = raycast(origin, dir, probeMax);
      if (!h) return false;
      if (Math.abs(h.distance - probeLift) > 0.20) return false;
      const dot = h.normal.x * sn.x + h.normal.y * sn.y + h.normal.z * sn.z;
      return dot >= 0.72;
    };

    let fit = radius;
    for (let s = 0; s < SPOKE_ANGLES.length; s++) {
      const [ca, sa] = SPOKE_ANGLES[s]!;
      const tx = t1.x * ca + t2.x * sa;
      const ty = t1.y * ca + t2.y * sa;
      const tz = t1.z * ca + t2.z * sa;
      const checkDist = fit * 0.85;
      if (supported(tx, ty, tz, checkDist)) continue;
      // Binary-clamp along this spoke to stay cleanly inside the surface edge/ledge.
      let lo = 0, hi = checkDist;
      for (let step = 0; step < 3; step++) {
        const mid = (lo + hi) * 0.5;
        if (supported(tx, ty, tz, mid)) lo = mid;
        else hi = mid;
      }
      fit = Math.min(fit, lo / 0.85);
      if (fit < MIN_SURFACE_RADIUS) return null;
    }

    outPos.x = cx;
    outPos.y = cy;
    outPos.z = cz;
    outNorm.x = sn.x;
    outNorm.y = sn.y;
    outNorm.z = sn.z;
    result.radius = fit;
    return result;
  };
};

export class Decals {
  readonly group = new THREE.Group();
  mesh: THREE.InstancedMesh;

  private maxSlots: number;
  private cap: number;
  private cursor = 0;
  private _activeCount = 0;
  private readonly rand = plainRng(7331);

  private kind: Uint8Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private emberLife: Float32Array;
  private seed: Float32Array;
  private decalData: Float32Array;
  private decalAttr: THREE.InstancedBufferAttribute;

  /** Pre-allocated scratch buffers so spawn(), update(), and setCapacity() allocate zero heap objects. */
  private compactOrder: Uint16Array;
  private compactKind: Uint8Array;
  private compactLife: Float32Array;
  private compactMaxLife: Float32Array;
  private compactEmberLife: Float32Array;
  private compactSeed: Float32Array;
  private compactDecal: Float32Array;
  private compactMats: Float32Array;

  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchNorm = new THREE.Vector3();
  private readonly scratchQuat = new THREE.Quaternion();
  private readonly scratchSpin = new THREE.Quaternion();
  private readonly scratchScale = new THREE.Vector3();
  private readonly scratchMat = new THREE.Matrix4();

  constructor(
    scene: THREE.Object3D,
    private readonly ground: Ground,
    capacity: number,
    private readonly probe?: SurfaceProbe,
  ) {
    this.cap = Math.max(0, Math.floor(capacity));
    this.maxSlots = Math.max(DEFAULT_MAX_SLOTS, this.cap);

    this.kind = new Uint8Array(this.maxSlots);
    this.life = new Float32Array(this.maxSlots);
    this.maxLife = new Float32Array(this.maxSlots);
    this.emberLife = new Float32Array(this.maxSlots);
    this.seed = new Float32Array(this.maxSlots);
    this.decalData = new Float32Array(this.maxSlots * 4);
    this.decalAttr = new THREE.InstancedBufferAttribute(this.decalData, 4);
    this.decalAttr.setUsage(THREE.DynamicDrawUsage);

    this.compactOrder = new Uint16Array(this.maxSlots);
    this.compactKind = new Uint8Array(this.maxSlots);
    this.compactLife = new Float32Array(this.maxSlots);
    this.compactMaxLife = new Float32Array(this.maxSlots);
    this.compactEmberLife = new Float32Array(this.maxSlots);
    this.compactSeed = new Float32Array(this.maxSlots);
    this.compactDecal = new Float32Array(this.maxSlots * 4);
    this.compactMats = new Float32Array(this.maxSlots * 16);

    const geo = new THREE.PlaneGeometry(2, 2);
    geo.setAttribute('aDecal', this.decalAttr);
    this.mesh = new THREE.InstancedMesh(geo, decalMaterial(), this.maxSlots);
    this.mesh.name = 'battle-decals-mesh';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    for (let i = 0; i < this.maxSlots; i++) this.mesh.setMatrixAt(i, ZERO_MAT);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.count = 0;
    this.mesh.visible = false;

    this.group.name = 'decals';
    this.group.add(this.mesh);
    scene.add(this.group);
  }

  get capacity(): number {
    return this.cap;
  }

  get activeCount(): number {
    return this._activeCount;
  }

  private grow(newMax: number): void {
    const oldMax = this.maxSlots;
    const oldMats = this.mesh.instanceMatrix.array as Float32Array;
    const nextKind = new Uint8Array(newMax);
    const nextLife = new Float32Array(newMax);
    const nextMaxLife = new Float32Array(newMax);
    const nextEmberLife = new Float32Array(newMax);
    const nextSeed = new Float32Array(newMax);
    const nextDecalData = new Float32Array(newMax * 4);

    nextKind.set(this.kind);
    nextLife.set(this.life);
    nextMaxLife.set(this.maxLife);
    nextEmberLife.set(this.emberLife);
    nextSeed.set(this.seed);
    nextDecalData.set(this.decalData);

    const nextAttr = new THREE.InstancedBufferAttribute(nextDecalData, 4);
    nextAttr.setUsage(THREE.DynamicDrawUsage);

    const oldMesh = this.mesh;
    const geo = new THREE.PlaneGeometry(2, 2);
    geo.setAttribute('aDecal', nextAttr);
    const nextMesh = new THREE.InstancedMesh(geo, decalMaterial(), newMax);
    nextMesh.name = 'battle-decals-mesh';
    nextMesh.frustumCulled = false;
    nextMesh.renderOrder = 1;
    nextMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    (nextMesh.instanceMatrix.array as Float32Array).set(oldMats);
    for (let i = oldMax; i < newMax; i++) nextMesh.setMatrixAt(i, ZERO_MAT);
    nextMesh.instanceMatrix.needsUpdate = true;
    nextMesh.count = oldMesh.count;
    nextMesh.visible = oldMesh.visible;

    this.group.remove(oldMesh);
    oldMesh.geometry.dispose();
    this.group.add(nextMesh);

    this.mesh = nextMesh;
    this.maxSlots = newMax;
    this.kind = nextKind;
    this.life = nextLife;
    this.maxLife = nextMaxLife;
    this.emberLife = nextEmberLife;
    this.seed = nextSeed;
    this.decalData = nextDecalData;
    this.decalAttr = nextAttr;

    this.compactOrder = new Uint16Array(newMax);
    this.compactKind = new Uint8Array(newMax);
    this.compactLife = new Float32Array(newMax);
    this.compactMaxLife = new Float32Array(newMax);
    this.compactEmberLife = new Float32Array(newMax);
    this.compactSeed = new Float32Array(newMax);
    this.compactDecal = new Float32Array(newMax * 4);
    this.compactMats = new Float32Array(newMax * 16);
  }

  setCapacity(capacity: number): void {
    const next = Math.max(0, Math.floor(capacity));
    if (next === this.cap) return;

    if (next > this.maxSlots) this.grow(next);

    if (next === 0) {
      for (let i = 0; i < this.cap; i++) {
        this.life[i] = 0;
        this.decalData[i * 4 + 1] = 0;
        this.mesh.setMatrixAt(i, ZERO_MAT);
      }
      this.cap = 0;
      this.cursor = 0;
      this._activeCount = 0;
      this.mesh.count = 0;
      this.mesh.visible = false;
      this.mesh.instanceMatrix.needsUpdate = true;
      this.decalAttr.needsUpdate = true;
      return;
    }

    if (next < this.cap) {
      // Collect active slots in chronological order (oldest -> newest) starting at cursor.
      let totalActive = 0;
      for (let step = 0; step < this.cap; step++) {
        const idx = (this.cursor + step) % this.cap;
        if (this.life[idx]! > 0) this.compactOrder[totalActive++] = idx;
      }
      const skip = Math.max(0, totalActive - next);
      const kept = totalActive - skip;
      const matArr = this.mesh.instanceMatrix.array as Float32Array;

      for (let dst = 0; dst < kept; dst++) {
        const src = this.compactOrder[skip + dst]!;
        this.compactKind[dst] = this.kind[src]!;
        this.compactLife[dst] = this.life[src]!;
        this.compactMaxLife[dst] = this.maxLife[src]!;
        this.compactEmberLife[dst] = this.emberLife[src]!;
        this.compactSeed[dst] = this.seed[src]!;
        const s4 = src * 4, d4 = dst * 4;
        this.compactDecal[d4] = this.decalData[s4]!;
        this.compactDecal[d4 + 1] = this.decalData[s4 + 1]!;
        this.compactDecal[d4 + 2] = this.decalData[s4 + 2]!;
        this.compactDecal[d4 + 3] = this.decalData[s4 + 3]!;
        const s16 = src * 16, d16 = dst * 16;
        for (let m = 0; m < 16; m++) this.compactMats[d16 + m] = matArr[s16 + m]!;
      }

      for (let dst = 0; dst < kept; dst++) {
        this.kind[dst] = this.compactKind[dst]!;
        this.life[dst] = this.compactLife[dst]!;
        this.maxLife[dst] = this.compactMaxLife[dst]!;
        this.emberLife[dst] = this.compactEmberLife[dst]!;
        this.seed[dst] = this.compactSeed[dst]!;
        const d4 = dst * 4;
        this.decalData[d4] = this.compactDecal[d4]!;
        this.decalData[d4 + 1] = this.compactDecal[d4 + 1]!;
        this.decalData[d4 + 2] = this.compactDecal[d4 + 2]!;
        this.decalData[d4 + 3] = this.compactDecal[d4 + 3]!;
        const d16 = dst * 16;
        for (let m = 0; m < 16; m++) matArr[d16 + m] = this.compactMats[d16 + m]!;
      }

      for (let i = kept; i < this.cap; i++) {
        this.life[i] = 0;
        this.decalData[i * 4 + 1] = 0;
        this.mesh.setMatrixAt(i, ZERO_MAT);
      }

      this.cap = next;
      this._activeCount = kept;
      this.cursor = kept % next;
      this.mesh.count = kept > 0 ? next : 0;
      this.mesh.visible = kept > 0;
      this.mesh.instanceMatrix.needsUpdate = true;
      this.decalAttr.needsUpdate = true;
      return;
    }

    // Growing capacity within existing maxSlots: fill newly exposed slots before overwriting slot 0.
    if (this._activeCount === this.cap && this.cap > 0) this.cursor = this.cap;
    this.cap = next;
    if (this._activeCount > 0) {
      this.mesh.count = next;
      this.mesh.visible = true;
    }
  }

  spawn(kind: DecalKind, pos: V3, normal: V3, radius: number, life?: number): void {
    if (this.cap <= 0 || radius <= 0) return;

    let usePos = pos;
    let useNormal = normal;
    let useRadius = radius;
    if (this.probe) {
      const verified = this.probe(pos, normal, radius);
      if (!verified || verified.radius <= 0) return;
      usePos = verified.pos;
      useNormal = verified.normal;
      useRadius = verified.radius;
    }

    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.cap;
    if (this.life[i]! <= 0) this._activeCount++;

    const kindIdx = KIND_INDEX[kind];
    const totalLife = Math.max(0.05, life ?? DEFAULT_LIFE[kind]);
    const [emberLo, emberHi] = EMBER_RANGE[kind];
    const rawEmber = emberLo + this.rand() * (emberHi - emberLo);
    const ember = Math.min(totalLife, rawEmber);
    const slotSeed = this.rand();

    this.kind[i] = kindIdx;
    this.life[i] = totalLife;
    this.maxLife[i] = totalLife;
    this.emberLife[i] = ember;
    this.seed[i] = slotSeed;

    this.scratchNorm.set(useNormal.x, useNormal.y, useNormal.z);
    if (this.scratchNorm.lengthSq() < 1e-8) this.scratchNorm.copy(UP_AXIS);
    else this.scratchNorm.normalize();

    this.scratchPos.set(usePos.x, usePos.y, usePos.z);
    if (!this.probe && this.scratchNorm.y > 0.75) {
      const gy = this.ground(usePos.x, usePos.z, usePos.y);
      if (Math.abs(gy - usePos.y) <= 1.0) this.scratchPos.y = gy;
    }
    this.scratchPos.addScaledVector(this.scratchNorm, LIFT + (i % 7) * SLOT_LIFT);

    this.scratchQuat.setFromUnitVectors(Z_AXIS, this.scratchNorm);
    this.scratchSpin.setFromAxisAngle(Z_AXIS, this.rand() * Math.PI * 2);
    this.scratchQuat.multiply(this.scratchSpin);

    this.scratchScale.set(useRadius, useRadius, 1);
    this.scratchMat.compose(this.scratchPos, this.scratchQuat, this.scratchScale);
    this.mesh.setMatrixAt(i, this.scratchMat);

    const o = i * 4;
    this.decalData[o] = kindIdx;
    this.decalData[o + 1] = 1;
    this.decalData[o + 2] = ember > 0 ? 1 : 0;
    this.decalData[o + 3] = slotSeed;

    this.mesh.count = this.cap;
    this.mesh.visible = true;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.decalAttr.needsUpdate = true;
  }

  update(dt: number): void {
    if (dt <= 0 || this._activeCount === 0) return;

    let matrixDirty = false;
    for (let i = 0; i < this.cap; i++) {
      const rem = this.life[i]!;
      if (rem <= 0) continue;
      const next = rem - dt;
      const o = i * 4;
      if (next <= 0) {
        this.life[i] = 0;
        this._activeCount--;
        this.decalData[o + 1] = 0;
        this.decalData[o + 2] = 0;
        this.mesh.setMatrixAt(i, ZERO_MAT);
        matrixDirty = true;
      } else {
        this.life[i] = next;
        const total = this.maxLife[i]!;
        const ember = this.emberLife[i]!;
        const alpha = Math.min(1, (next / total) / 0.3);
        const age = total - next;
        const heat = ember > 0 ? Math.max(0, 1 - age / ember) : 0;
        this.decalData[o + 1] = alpha;
        this.decalData[o + 2] = heat;
      }
    }

    this.decalAttr.needsUpdate = true;
    if (matrixDirty) this.mesh.instanceMatrix.needsUpdate = true;
    if (this._activeCount <= 0) {
      this._activeCount = 0;
      this.mesh.count = 0;
      this.mesh.visible = false;
    }
  }

  reset(): void {
    for (let i = 0; i < this.cap; i++) {
      this.life[i] = 0;
      this.decalData[i * 4 + 1] = 0;
      this.decalData[i * 4 + 2] = 0;
      this.mesh.setMatrixAt(i, ZERO_MAT);
    }
    this._activeCount = 0;
    this.cursor = 0;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.decalAttr.needsUpdate = true;
  }

  dispose(): void {
    this.reset();
    this.group.removeFromParent();
    this.mesh.geometry.dispose();
    // Do NOT dispose sharedMaterial (keepShaders.ts singleton invariant).
  }
}
