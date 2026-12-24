// Live 3D actor manager for Oathfire's Siege of the Ashen Crown (Raid / Crownfall)
// and Ember Surge Shrines.
//
// Drives:
// - Malrik, The Ashen Sovereign (Phase 1 bronze/ember -> Phase 2 cracked magma aura ->
//   Phase 3 eclipse crown flames, attack animations, Stagger kneel + weakpoint pulse)
// - Up to 16 concurrent Crucible Mob actors (Cinder Thrall, Ashguard Bulwark, Pyre Warden, Oath Hound)
// - Ember Surge Shrines (levitating ember crystal, capture progress glow, team alignment)
// - Oath Seals (carved obsidian seal monoliths, ground capture rings, vertical beacon beams)
//
// All Raid 3D models stream strictly on demand via `loadRaidAsset()` when Raid entities appear
// or `warm()` is explicitly called on Raid mode entry — never at title boot.

import * as THREE from 'three';
import type { BossVisualArchetype } from '../../sim/campaign';
import { turnGap } from '../num';
import { TEAM_COLORS } from '../teamColors';
import { createCampaignBossRig } from './bossArchetypes';
import {
  type LoadedRaidAsset,
  RAID_ASSET_KINDS,
  type RaidAssetKind,
  type RaidRigInstance,
  createProceduralRaidRig,
  getCachedRaidAsset,
  loadRaidAsset,
  preloadRaidAssets,
} from './raidAssets';

/** Hard cap on simultaneous 3D mob actor instances in Raid / Crownfall encounters. */
export const MAX_RAID_MOBS = 16;

export type BossPhase = 1 | 2 | 3;

export type BossAttackKind =
  | 'idle'
  | 'cleave'
  | 'craterSlam'
  | 'cinderBarrage'
  | 'solarBeam'
  | 'aegisShield'
  | 'cataclysmNova';

export type RaidMobKind = 'cinderThrall' | 'ashguardBulwark' | 'pyreWarden' | 'oathHound';

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Structural match for `BossState` from `src/sim/raid/types.ts`. */
export interface RaidBossRenderState {
  readonly id: number;
  readonly pos: Vec3Like;
  readonly prevPos?: Vec3Like;
  readonly yaw: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly shield: number;
  readonly stagger: number;
  readonly staggerMax: number;
  readonly staggeredTicks: number;
  readonly phase: BossPhase;
  readonly attack: BossAttackKind;
  readonly attackTick: number;
  readonly attackDuration: number;
  readonly weakpointPos?: Vec3Like;
  readonly alive: boolean;
  readonly invulnTicks?: number;
}

/** Structural match for `MobState` from `src/sim/raid/types.ts`. */
export interface RaidMobRenderState {
  readonly id: number;
  readonly kind: RaidMobKind;
  readonly pos: Vec3Like;
  readonly prevPos?: Vec3Like;
  readonly yaw: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly shield: number;
  readonly stagger?: number;
  readonly staggeredTicks: number;
  readonly attackTick: number;
  readonly alive: boolean;
}

/** Structural match for `EmberSurgeShrine` from `src/sim/hazards.ts`. */
export interface RaidShrineRenderState {
  readonly id: string | number;
  readonly pos: Vec3Like;
  readonly active?: boolean;
  readonly captured?: boolean;
  /** Capture progress from 0 to 1. */
  readonly progress?: number;
  /** Owning or capturing team index (0 = Sunsworn friend blue, 1 = Cinderbound foe, undefined/null = neutral). */
  readonly ownerTeam?: number | null;
  readonly radius?: number;
}

/** Structural match for `RaidSeal` from `src/sim/raid/types.ts`. */
export interface RaidSealRenderState {
  readonly id: string | number;
  readonly pos: Vec3Like;
  readonly radius?: number;
  /** Capture / break progress from 0 to 1. */
  readonly progress: number;
  readonly broken?: boolean;
  readonly captured?: boolean;
  readonly contested?: boolean;
  readonly ownerTeam?: number | null;
}

export interface BossVisualStyle {
  readonly archetype?: BossVisualArchetype;
  readonly accentHex: number;
  readonly armorHex?: number;
  readonly scale: number;
}

export interface RaidSceneState {
  readonly boss?: RaidBossRenderState | null;
  readonly bossStyle?: BossVisualStyle | null;
  readonly mobs?: readonly RaidMobRenderState[];
  readonly shrines?: readonly RaidShrineRenderState[];
  readonly seals?: readonly RaidSealRenderState[];
  /** Local player's team index (0 default) for ally/foe shrine & seal coloring. */
  readonly friendTeam?: number;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOutCubic = (t: number): number => 1 - (1 - clamp01(t)) ** 3;

const BOSS_PHASE_STYLE: Readonly<
  Record<
    BossPhase,
    {
      coreHex: number;
      runeHex: number;
      coreIntensity: number;
      runeIntensity: number;
      rimStrength: number;
      crownSpeed: number;
      crownScale: number;
      auraOpacity: number;
    }
  >
> = {
  1: {
    coreHex: 0xff7b1c,
    runeHex: 0xffa63d,
    coreIntensity: 1.65,
    runeIntensity: 1.05,
    rimStrength: 1.05,
    crownSpeed: 0.35,
    crownScale: 1.0,
    auraOpacity: 0.0,
  },
  2: {
    coreHex: 0xff4c16,
    runeHex: 0xff8028,
    coreIntensity: 2.15,
    runeIntensity: 1.45,
    rimStrength: 1.22,
    crownSpeed: 1.05,
    crownScale: 1.06,
    auraOpacity: 0.56,
  },
  3: {
    coreHex: 0xff3018,
    runeHex: 0xffb848,
    coreIntensity: 2.6,
    runeIntensity: 1.8,
    rimStrength: 1.35,
    crownSpeed: 2.0,
    crownScale: 1.12,
    auraOpacity: 0.86,
  },
};

const tmpColorA = new THREE.Color();
const tmpColorB = new THREE.Color();

/** Plays a named clip on a GLB `AnimationMixer` if available, matching case-insensitively. */
const playMatchingClip = (
  rig: RaidRigInstance,
  current: THREE.AnimationAction | null,
  preferredNames: readonly string[],
): THREE.AnimationAction | null => {
  if (!rig.mixer || rig.clips.length === 0) return null;
  let clip: THREE.AnimationClip | undefined;
  for (const name of preferredNames) {
    const lower = name.toLowerCase();
    clip = rig.clips.find((c) => c.name.toLowerCase().includes(lower));
    if (clip) break;
  }
  clip ??= rig.clips[0];
  if (!clip) return null;
  const next = rig.mixer.clipAction(clip);
  if (next === current) return current;
  next.reset().fadeIn(current ? 0.16 : 0).play();
  current?.fadeOut(0.16);
  return next;
};

/** Live 3D controller for Malrik, The Ashen Sovereign. */
class BossActor {
  readonly group = new THREE.Group();
  private rig: RaidRigInstance;
  private activeAction: THREE.AnimationAction | null = null;
  private disposed = false;

  // Auxiliary Boss VFX meshes owned by BossActor
  private readonly magmaRing: THREE.Mesh;
  private readonly magmaRingMat: THREE.ShaderMaterial;
  private readonly eclipseCrownFlames: THREE.Group;
  private readonly eclipseFlameMat: THREE.ShaderMaterial;
  private readonly solarBeamMesh: THREE.Mesh;
  private readonly solarBeamCore: THREE.Mesh;
  private readonly solarOriginOrb: THREE.Mesh;
  private readonly solarBeamMat: THREE.ShaderMaterial;
  private readonly solarOriginMat: THREE.MeshBasicMaterial;
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];

  private yaw = 0;
  private clock = 0;
  private phaseBlend = 1;
  private staggerBlend = 0;
  private deathAge = -1;
  private flash = 0;
  private flashColor = 0xfff3d1;
  private baseBodyY = 1.85;
  private lastX = 0;
  private lastZ = 0;
  private groundY = 0;
  private initializedPos = false;
  private activeArchetype: BossVisualArchetype = 'sovereign';
  private activeArmorHex: number | undefined;

  constructor(private readonly onAssetReady: (kind: RaidAssetKind, cb: (asset: LoadedRaidAsset) => void) => void) {
    this.group.name = 'raid_boss_actor';
    const cached = getCachedRaidAsset('ashenSovereign');
    this.rig = cached ? cached.createInstance({ rimColor: TEAM_COLORS.foe, rimStrength: 1.15 }) : createProceduralRaidRig('ashenSovereign', { rimColor: TEAM_COLORS.foe, rimStrength: 1.15 });
    this.baseBodyY = this.rig.parts.bodyPivot.position.y;
    this.group.add(this.rig.root);

    // Phase 2/3 & Stagger Break artisanal GLSL radial runic energy aura (soft feathered edges, zero hard polygons)
    const ringGeo = new THREE.PlaneGeometry(5.8, 5.8);
    ringGeo.rotateX(-Math.PI / 2);
    this.ownedGeometries.push(ringGeo);
    this.magmaRingMat = new THREE.ShaderMaterial({
      name: 'boss_magma_aura_glsl',
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uColor: { value: new THREE.Color(0xff4a12) },
        uStagger: { value: 0 },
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
        uniform float uStagger;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          if (r > 1.0 || r < 0.28 || uOpacity < 0.005) discard;
          float ang = atan(p.y, p.x);

          // Soft feathered outer & inner runic energy rings
          float outerBand = exp(-pow((r - 0.78) / 0.13, 2.0));
          float innerBand = exp(-pow((r - 0.56) / 0.055, 2.0)) * 0.72;
          float crispEdge = exp(-pow((r - 0.86) / 0.024, 2.0)) * 0.85;

          // 12 rotating runic spokes + organic flowing molten energy wave
          float spokes = pow(max(0.0, 0.5 + 0.5 * cos(ang * 12.0 + uTime * (1.4 + uStagger * 2.8))), 3.0);
          float swirl = 0.65 + 0.35 * sin(ang * 5.0 - uTime * 2.6 + r * 9.0);
          float crackle = 0.8 + 0.2 * sin(ang * 24.0 + uTime * 9.0) * uStagger;

          // Outer edge fade strictly to 0 before plane boundary
          float edgeMask = (1.0 - smoothstep(0.84, 1.0, r)) * smoothstep(0.3, 0.48, r);
          float energy = (outerBand * (0.55 + 0.65 * spokes) * swirl + innerBand + crispEdge * crackle) * edgeMask;

          vec3 hotCore = mix(vec3(1.0, 0.86, 0.48), vec3(1.0, 0.98, 0.82), uStagger);
          vec3 col = mix(uColor, hotCore, clamp(crispEdge * 0.7 + innerBand * 0.5 + uStagger * 0.35, 0.0, 1.0));
          float alpha = clamp(energy * uOpacity, 0.0, 0.92);
          if (alpha < 0.004) discard;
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
    this.ownedMaterials.push(this.magmaRingMat);
    this.magmaRing = new THREE.Mesh(ringGeo, this.magmaRingMat);
    this.magmaRing.name = 'boss_magma_aura';
    this.magmaRing.position.y = 0.06;
    this.group.add(this.magmaRing);

    // Phase 3 Eclipse Crown flickering volumetric GLSL flame shards orbiting above the sovereign's crown
    this.eclipseCrownFlames = new THREE.Group();
    this.eclipseCrownFlames.name = 'boss_eclipse_crown_flames';
    this.eclipseCrownFlames.position.set(0, 4.15, 0);
    this.eclipseCrownFlames.visible = false;
    this.eclipseFlameMat = new THREE.ShaderMaterial({
      name: 'boss_eclipse_flame_glsl',
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uColor: { value: new THREE.Color(0xff4a14) },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec3 p = position;
          // Gentle flame-tongue sway near tip
          float tip = smoothstep(0.15, 1.0, uv.y);
          p.x += sin(uTime * 11.0 + position.y * 7.0) * 0.055 * tip;
          p.z += cos(uTime * 9.5 + position.y * 6.0) * 0.055 * tip;
          vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          vViewPos = -mvPos.xyz;
          vNormalV = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        uniform vec3 uColor;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          if (uOpacity < 0.005) discard;
          float ndv = abs(dot(normalize(vNormalV), normalize(vViewPos)));
          float h = vUv.y;
          float flicker = 0.72 + 0.28 * sin(h * 16.0 - uTime * 18.0 + sin(vUv.x * 12.56) * 2.0);
          float baseFade = smoothstep(0.0, 0.16, h);
          float tipFade = 1.0 - smoothstep(0.55, 1.0, h);
          float edgeFade = pow(clamp(ndv, 0.0, 1.0), 0.7);
          vec3 whiteHot = vec3(1.0, 0.96, 0.74);
          vec3 emberTip = vec3(0.75, 0.14, 0.08);
          vec3 col = mix(whiteHot, uColor, smoothstep(0.12, 0.62, h));
          col = mix(col, emberTip, smoothstep(0.62, 0.98, h));
          float alpha = clamp(baseFade * tipFade * edgeFade * flicker * uOpacity, 0.0, 0.95);
          if (alpha < 0.005) discard;
          gl_FragColor = vec4(col * (1.2 + (1.0 - h) * 0.6) * alpha, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.ownedMaterials.push(this.eclipseFlameMat);
    const shardGeo = new THREE.ConeGeometry(0.18, 0.88, 10, 5, true);
    this.ownedGeometries.push(shardGeo);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const shard = new THREE.Mesh(shardGeo, this.eclipseFlameMat);
      shard.position.set(Math.cos(a) * 0.96, 0.18, Math.sin(a) * 0.96);
      shard.rotation.z = -Math.cos(a) * 0.24;
      shard.rotation.x = Math.sin(a) * 0.24;
      this.eclipseCrownFlames.add(shard);
    }
    this.group.add(this.eclipseCrownFlames);

    // Sweeping 360-degree dual-core volumetric Solar Beam lance erupting seamlessly from the chest furnace
    const beamGeo = new THREE.CylinderGeometry(0.24, 0.68, 25, 16, 1, true);
    beamGeo.rotateX(Math.PI / 2);
    beamGeo.translate(0, 0, 12.5);
    this.ownedGeometries.push(beamGeo);
    const coreGeo = new THREE.CylinderGeometry(0.11, 0.24, 25, 12, 1, true);
    coreGeo.rotateX(Math.PI / 2);
    coreGeo.translate(0, 0, 12.5);
    this.ownedGeometries.push(coreGeo);
    const orbGeo = new THREE.SphereGeometry(0.44, 14, 12);
    this.ownedGeometries.push(orbGeo);
    this.solarBeamMat = new THREE.ShaderMaterial({
      name: 'boss_solar_beam_glsl',
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.9 },
        uColor: { value: new THREE.Color(0xff6114) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          vNormalV = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        uniform vec3 uColor;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          float ndv = abs(dot(normalize(vNormalV), normalize(vViewPos)));
          float core = pow(max(0.0, ndv), 1.15);
          float helix = 0.72 + 0.28 * sin(vUv.y * 34.0 - uTime * 26.0 + vUv.x * 18.85);
          float endFade = smoothstep(0.0, 0.03, vUv.y) * (1.0 - smoothstep(0.84, 1.0, vUv.y));
          vec3 col = mix(uColor, vec3(1.0, 0.97, 0.86), pow(max(0.0, ndv), 1.85));
          float alpha = clamp(core * helix * endFade * uOpacity, 0.0, 0.96);
          if (alpha < 0.005) discard;
          gl_FragColor = vec4(col * (1.35 + core * 0.75) * alpha, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.ownedMaterials.push(this.solarBeamMat);
    this.solarOriginMat = new THREE.MeshBasicMaterial({
      color: 0xfff5d6,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.ownedMaterials.push(this.solarOriginMat);
    this.solarBeamMesh = new THREE.Mesh(beamGeo, this.solarBeamMat);
    this.solarBeamMesh.name = 'boss_solar_beam';
    this.solarBeamMesh.position.set(0, 2.72, 0.52);
    this.solarBeamMesh.visible = false;
    this.solarBeamCore = new THREE.Mesh(coreGeo, this.solarOriginMat);
    this.solarBeamCore.name = 'boss_solar_beam_core';
    this.solarBeamMesh.add(this.solarBeamCore);
    this.solarOriginOrb = new THREE.Mesh(orbGeo, this.solarOriginMat);
    this.solarOriginOrb.name = 'boss_solar_origin_orb';
    this.solarBeamMesh.add(this.solarOriginOrb);
    this.group.add(this.solarBeamMesh);

    if (!cached) {
      this.onAssetReady('ashenSovereign', (asset) => {
        if (this.disposed || asset.source !== 'glb') return;
        this.swapRig(asset);
      });
    }
  }

  private swapRig(asset: LoadedRaidAsset): void {
    // Preserve sculpted Campaign Boss archetypes (Warlord, Kiln Herald, Inquisitor, Forgemaster, Blightstalker)
    // instead of overwriting them with Malrik's Sovereign GLB.
    if (this.activeArchetype !== 'sovereign') return;
    const prev = this.rig;
    this.rig = asset.createInstance({ rimColor: TEAM_COLORS.foe, rimStrength: 1.15 });
    this.baseBodyY = this.rig.parts.bodyPivot.position.y;
    this.activeAction = null;
    this.group.add(this.rig.root);
    prev.dispose();
  }

  private ensureArchetype(style?: BossVisualStyle | null): void {
    const wantArchetype: BossVisualArchetype = style?.archetype ?? 'sovereign';
    const wantArmor = style?.armorHex;
    if (wantArchetype === this.activeArchetype && wantArmor === this.activeArmorHex) return;
    this.activeArchetype = wantArchetype;
    this.activeArmorHex = wantArmor;
    const prev = this.rig;
    this.rig = createCampaignBossRig(wantArchetype, {
      rimColor: TEAM_COLORS.foe,
      rimStrength: 1.15,
      armorHex: wantArmor,
      accentHex: style?.accentHex,
    });
    this.baseBodyY = this.rig.parts.bodyPivot.position.y;
    this.activeAction = null;
    this.group.add(this.rig.root);
    prev.dispose();
  }

  hitFlash(amount: number, color = 0xfff4d4): void {
    this.flash = Math.max(this.flash, amount);
    this.flashColor = color;
  }

  getWeakpointWorldPos(out: THREE.Vector3): THREE.Vector3 {
    if (this.rig.parts.weakpointCore) {
      return this.rig.parts.weakpointCore.getWorldPosition(out);
    }
    return out.set(this.group.position.x, this.group.position.y + 2.75, this.group.position.z);
  }

  get currentRig(): RaidRigInstance {
    return this.rig;
  }

  update(state: RaidBossRenderState, alpha: number, dt: number, bossStyle?: BossVisualStyle | null): void {
    this.ensureArchetype(bossStyle);
    // Stay cleanly hidden while dormant before Stage 'boss' summons the Boss (prevents pre-spawn collapse).
    const dormant = !state.alive && state.hp >= state.maxHp;
    this.group.visible = !dormant;
    if (dormant) return;
    this.clock += dt;
    const prev = state.prevPos ?? state.pos;
    const x = lerp(prev.x, state.pos.x, alpha);
    const y = lerp(prev.y, state.pos.y, alpha);
    const z = lerp(prev.z, state.pos.z, alpha);
    this.group.position.set(x, y, z);
    if (!this.initializedPos || state.attack !== 'craterSlam') {
      this.groundY = y;
    }
    const airborne = Math.max(0, y - this.groundY);
    this.magmaRing.position.y = 0.06 - airborne;
    if (this.rig.parts.contactShadow) {
      this.rig.parts.contactShadow.position.y = 0.03 - airborne;
      const shScale = 1 / (1 + airborne * 0.22);
      this.rig.parts.contactShadow.scale.set(shScale, 1, shScale);
    }

    const horizSpeed = this.initializedPos && dt > 1e-4 ? Math.hypot(x - this.lastX, z - this.lastZ) / dt : 0;
    this.lastX = x;
    this.lastZ = z;
    this.initializedPos = true;

    const turnRate = Math.min(1, dt * 10);
    this.yaw += turnGap(this.yaw, state.yaw) * turnRate;
    this.group.rotation.y = this.yaw;

    // Smooth phase transition scalar (1 -> 2 -> 3)
    const targetPhase = state.phase;
    this.phaseBlend += (targetPhase - this.phaseBlend) * Math.min(1, dt * 3.5);
    const phaseStyle = BOSS_PHASE_STYLE[state.phase];

    // Stagger state blend (kneel + rapid golden weakpoint pulse) & Execute-Range (< 35% HP) heartbeat overdrive
    const isStaggered = state.alive && state.staggeredTicks > 0;
    const isExecute = state.alive && !isStaggered && state.maxHp > 0 && state.hp / state.maxHp <= 0.35;
    const execBeat = isExecute ? Math.pow(0.5 + 0.5 * Math.sin(this.clock * 11.8), 2) : 0;
    this.staggerBlend += ((isStaggered ? 1 : 0) - this.staggerBlend) * Math.min(1, dt * 8);

    // Hit flash & Aegis shield shimmer (keep Stagger outline sculptural so dark obsidian armor stays crisp under bloom)
    this.flash = Math.max(0, this.flash - dt * 3.8);
    this.rig.skin.setFlash(this.flash, this.flashColor);
    const shieldLevel = state.shield > 0 || state.attack === 'aegisShield' ? 0.46 : 0;
    this.rig.skin.setShield(shieldLevel);
    // Warm burnished-gold rim highlight while staggered; molten crimson-ember pulse in < 35% Execute Range
    const rimHex = this.staggerBlend > 0.25 ? 0xe09624 : isExecute ? 0xff3d26 : TEAM_COLORS.foe;
    const targetRim =
      this.staggerBlend > 0.25
        ? 1.18 + 0.14 * Math.sin(this.clock * 10)
        : isExecute
          ? phaseStyle.rimStrength + 0.28 * execBeat
          : phaseStyle.rimStrength;
    this.rig.skin.setRim(rimHex, targetRim, 0.38);

    // Phase-reactive emissive color & intensity on furnace core + armor runes (tinted to Campaign Boss identity when active)
    const pulse = 0.85 + 0.15 * Math.sin(this.clock * (3.2 + state.phase * 1.4));
    tmpColorA.setHex(bossStyle ? bossStyle.accentHex : phaseStyle.coreHex);
    tmpColorB.setHex(bossStyle ? bossStyle.accentHex : phaseStyle.runeHex);
    if (bossStyle) {
      const targetScale = Math.max(0.75, Math.min(1.4, bossStyle.scale));
      this.group.scale.setScalar(targetScale);
    } else {
      this.group.scale.setScalar(1);
    }
    for (let i = 0; i < this.rig.parts.emissiveMaterials.length; i++) {
      const mat = this.rig.parts.emissiveMaterials[i]!;
      const isCore = i === 0;
      mat.emissive.copy(isCore ? tmpColorA : tmpColorB);
      if (this.staggerBlend > 0.25) {
        mat.emissive.lerp(tmpColorB.setHex(isCore ? 0xffb832 : 0xd98620), this.staggerBlend * 0.55);
      }
      const baseIntensity = isCore ? phaseStyle.coreIntensity : phaseStyle.runeIntensity;
      const staggeredIntensity = this.staggerBlend > 0.25 ? Math.min(baseIntensity, isCore ? 2.55 : 1.75) : baseIntensity;
      mat.emissiveIntensity = staggeredIntensity * pulse;
    }

    // Flowing Sovereign War-Cape wind sway (capped strictly below shoulder-inversion angle per v02-04)
    if (this.rig.parts.tailPivot) {
      const sway = 0.08 + 0.08 * Math.sin(this.clock * 2.7) + Math.min(0.28, horizSpeed * 0.05);
      this.rig.parts.tailPivot.rotation.x = Math.min(0.42, sway);
      this.rig.parts.tailPivot.rotation.z = Math.sin(this.clock * 1.9) * 0.06;
    }

    // Weakpoint core & halo pulse scale (with Execute-Range < 35% HP heartbeat overdrive)
    if (this.rig.parts.weakpointCore) {
      const wpScale = 1 + this.staggerBlend * (0.24 + 0.14 * Math.sin(this.clock * 16)) + execBeat * 0.16;
      this.rig.parts.weakpointCore.scale.set(0.95 * wpScale, 1.25 * wpScale, 0.55 * wpScale);
    }
    if (this.rig.parts.weakpointHalo) {
      const haloScale = 1 + (state.phase - 1) * 0.06 + this.staggerBlend * 0.18 + execBeat * 0.07;
      this.rig.parts.weakpointHalo.scale.setScalar(haloScale);
      this.rig.parts.weakpointHalo.rotation.z += dt * (1.2 + state.phase * 0.8 + this.staggerBlend * 3.0 + (isExecute ? 2.2 : 0));
    }

    // Phase 2/3 & Stagger Break artisanal GLSL ground runic energy aura
    const targetAura = state.alive ? Math.max(phaseStyle.auraOpacity, this.staggerBlend * 0.86) : 0;
    const uOp = this.magmaRingMat.uniforms.uOpacity!;
    uOp.value = (uOp.value as number) + (targetAura - (uOp.value as number)) * Math.min(1, dt * 4.5);
    this.magmaRingMat.uniforms.uTime!.value = this.clock;
    this.magmaRingMat.uniforms.uStagger!.value = this.staggerBlend;
    const auraCol = this.magmaRingMat.uniforms.uColor!.value as THREE.Color;
    const bossAccent = bossStyle?.accentHex ?? (state.phase === 3 ? 0xff2e14 : 0xff5a18);
    auraCol.setHex(this.staggerBlend > 0.25 ? 0xffcb45 : bossAccent);
    this.magmaRing.visible = (uOp.value as number) > 0.01;
    this.magmaRing.rotation.y -= dt * (0.45 + state.phase * 0.35 + this.staggerBlend * 1.2);
    const auraScale =
      1 + 0.06 * Math.sin(this.clock * 4.5) + (state.attack === 'cataclysmNova' ? 0.55 : 0) + this.staggerBlend * 0.18;
    this.magmaRing.scale.setScalar(auraScale);

    // Phase 3 Eclipse crown volumetric GLSL flames (anchored to each Boss Archetype's exact height!)
    const showEclipse = state.alive && (state.phase === 3 || state.attack === 'cataclysmNova');
    this.eclipseCrownFlames.visible = showEclipse;
    if (showEclipse) {
      this.eclipseFlameMat.uniforms.uTime!.value = this.clock;
      this.eclipseFlameMat.uniforms.uOpacity!.value = 0.76 + 0.2 * Math.sin(this.clock * 8);
      (this.eclipseFlameMat.uniforms.uColor!.value as THREE.Color).setHex(bossStyle ? bossStyle.accentHex : 0xff4612);
      this.eclipseCrownFlames.rotation.y += dt * phaseStyle.crownSpeed;
      const crownBaseY = Math.max(3.55, this.rig.height - 0.14);
      this.eclipseCrownFlames.position.y = crownBaseY - this.staggerBlend * 0.88 + 0.08 * Math.sin(this.clock * 3);
      const s = phaseStyle.crownScale + (state.attack === 'cataclysmNova' ? 0.3 : 0);
      this.eclipseCrownFlames.scale.setScalar(s);
    }

    // Solar Beam volumetric lance active during Phase 2/3 sweeping beam
    const beamActive = state.alive && !isStaggered && state.attack === 'solarBeam';
    this.solarBeamMesh.visible = beamActive;
    if (beamActive) {
      const widthPulse = 0.92 + 0.2 * Math.sin(this.clock * 28);
      this.solarBeamMesh.scale.set(widthPulse, widthPulse, 1);
      const orbPulse = 0.95 + 0.22 * Math.sin(this.clock * 22);
      this.solarOriginOrb.scale.setScalar(orbPulse);
      this.solarBeamMat.uniforms.uTime!.value = this.clock;
      this.solarBeamMat.uniforms.uOpacity!.value = 0.82 + 0.16 * Math.sin(this.clock * 20);
      const accentHex = bossStyle?.accentHex ?? 0xff6114;
      (this.solarBeamMat.uniforms.uColor!.value as THREE.Color).setHex(accentHex);
      this.solarOriginMat.color.setHex(accentHex).lerp(tmpColorB.setHex(0xffffff), 0.72);
    }

    // Death collapse & fade
    if (!state.alive) {
      if (this.deathAge < 0) this.deathAge = 0;
      this.deathAge += dt;
      const fall = easeOutCubic(Math.min(1, this.deathAge / 1.1));
      this.rig.parts.bodyPivot.position.y = this.baseBodyY - fall * 1.15;
      this.rig.parts.bodyPivot.rotation.x = fall * 1.15;
      this.rig.skin.setOpacity(Math.max(0.08, 1 - Math.max(0, this.deathAge - 1.4) * 0.45));
      if (this.rig.mixer) {
        this.activeAction = playMatchingClip(this.rig, this.activeAction, ['death', 'fall']);
        this.rig.mixer.update(dt);
      }
      return;
    }

    this.deathAge = -1;
    this.rig.skin.setOpacity(1);

    // GLB AnimationMixer clip selection when a rigged Colab model is active
    if (this.rig.mixer) {
      const clipNames = isStaggered
        ? ['stagger', 'stun', 'hit', 'idle']
        : state.attack !== 'idle'
          ? ['attack', 'slam', 'cast', 'swing']
          : horizSpeed > 0.6
            ? ['walk', 'run']
            : ['idle'];
      this.activeAction = playMatchingClip(this.rig, this.activeAction, clipNames);
      this.rig.mixer.update(dt);
    }

    // Articulated procedural kinematics (full motion on fallback rig; gentle overlay on GLB)
    const { bodyPivot, headPivot, crownPivot, armLeft, armRight, weaponPivot, legLeft, legRight } = this.rig.parts;
    const attackU = state.attackDuration > 0 ? clamp01(state.attackTick / state.attackDuration) : 0;

    // Reset neutral base pose before applying phase/attack/stagger offsets
    let bodyY = this.baseBodyY + Math.sin(this.clock * 2.1) * 0.05;
    let bodyPitch = 0;
    let bodyYaw = 0;
    let headPitch = 0;
    let armRX = -0.15;
    let armRY = 0;
    let armRZ = 0.08;
    let armLX = -0.1;
    let armLZ = -0.08;
    let swordPitch = Math.PI * 0.42;

    // Heavy bipedal stride when moving
    const strideAmp = Math.min(1, horizSpeed / 5.5) * (1 - this.staggerBlend);
    const stride = Math.sin(this.clock * 5.2) * 0.45 * strideAmp;
    if (legLeft) legLeft.rotation.x = stride;
    if (legRight) legRight.rotation.x = -stride;

    if (this.staggerBlend > 0.01) {
      // Dramatic stagger kneel exposing the glowing chest furnace & crown
      bodyY -= 0.78 * this.staggerBlend;
      bodyPitch += 0.36 * this.staggerBlend;
      headPitch += 0.42 * this.staggerBlend;
      armRX += 0.55 * this.staggerBlend;
      armLX += 0.48 * this.staggerBlend;
      swordPitch += 0.38 * this.staggerBlend;
    } else {
      switch (state.attack) {
        case 'cleave': {
          // 140-deg wind-up right -> wide sweeping cleave left -> recovery
          if (attackU < 0.45) {
            const k = easeOutCubic(attackU / 0.45);
            bodyYaw = -0.75 * k;
            armRX = -0.9 * k;
            armRZ = 0.7 * k;
          } else if (attackU < 0.78) {
            const k = easeOutCubic((attackU - 0.45) / 0.33);
            bodyYaw = lerp(-0.75, 0.95, k);
            bodyPitch = 0.16 * Math.sin(k * Math.PI);
            armRX = lerp(-0.9, -1.25, k);
            armRY = lerp(-0.4, 1.15, k);
            armRZ = lerp(0.7, -0.55, k);
          } else {
            const k = (attackU - 0.78) / 0.22;
            bodyYaw = lerp(0.95, 0, k);
            armRX = lerp(-1.25, -0.15, k);
          }
          break;
        }
        case 'craterSlam': {
          // Leap upward raising greatsword overhead -> crashing slam into floor
          if (attackU < 0.52) {
            const k = easeOutCubic(attackU / 0.52);
            bodyY += Math.sin(k * Math.PI * 0.5) * 1.1;
            bodyPitch = -0.22 * k;
            armRX = -2.45 * k;
            armLX = -2.1 * k;
            swordPitch = lerp(Math.PI * 0.42, Math.PI * 0.12, k);
          } else if (attackU < 0.72) {
            const k = easeOutCubic((attackU - 0.52) / 0.2);
            bodyY += lerp(1.1, -0.32, k);
            bodyPitch = lerp(-0.22, 0.48, k);
            armRX = lerp(-2.45, 0.45, k);
            armLX = lerp(-2.1, 0.25, k);
            swordPitch = lerp(Math.PI * 0.12, Math.PI * 0.62, k);
          } else {
            const k = (attackU - 0.72) / 0.28;
            bodyY += lerp(-0.32, 0, k);
            bodyPitch = lerp(0.48, 0, k);
            armRX = lerp(0.45, -0.15, k);
            armLX = lerp(0.25, -0.1, k);
          }
          break;
        }
        case 'cinderBarrage': {
          const volley = Math.sin(this.clock * 18) * 0.2;
          bodyYaw = 0.3;
          armLX = -1.45 + volley;
          armLZ = -0.25;
          armRX = -0.35;
          armRZ = 0.35;
          break;
        }
        case 'solarBeam': {
          // Chest core flared forward, arms braced wide while rotating 360 degrees
          bodyPitch = -0.14;
          armLX = -0.5;
          armLZ = -0.85;
          armRX = -0.5;
          armRZ = 0.85;
          break;
        }
        case 'aegisShield': {
          bodyPitch = 0.08;
          armRX = -0.85;
          armRY = 0.45;
          armLX = -0.95;
          armLZ = 0.35;
          swordPitch = 0.05;
          break;
        }
        case 'cataclysmNova': {
          // Dramatic levitating charge up with flaring crown and drawn arms
          const charge = easeOutCubic(attackU);
          bodyY += 0.35 + charge * 0.55 + Math.sin(this.clock * 14) * 0.04;
          bodyPitch = -0.25 * charge;
          armRX = -2.2 * charge;
          armRZ = 0.55 * charge;
          armLX = -2.2 * charge;
          armLZ = -0.55 * charge;
          break;
        }
        case 'idle':
          break;
      }
    }

    bodyPivot.position.y = bodyY;
    bodyPivot.rotation.set(bodyPitch, bodyYaw, 0);
    if (headPivot) headPivot.rotation.x = headPitch;
    if (crownPivot) {
      crownPivot.rotation.z = Math.sin(this.clock * phaseStyle.crownSpeed) * (0.06 + state.phase * 0.04);
      crownPivot.scale.setScalar(phaseStyle.crownScale);
    }
    if (this.rig.source === 'procedural') {
      if (armRight) armRight.rotation.set(armRX, armRY, armRZ);
      if (armLeft) armLeft.rotation.set(armLX, 0, armLZ);
      if (weaponPivot) weaponPivot.rotation.x = swordPitch;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.rig.dispose();
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
    this.group.removeFromParent();
  }
}

/** Live 3D controller for one of the 4 Crucible mob archetypes. */
class MobActor {
  readonly group = new THREE.Group();
  readonly kind: RaidMobKind;
  private rig: RaidRigInstance;
  private activeAction: THREE.AnimationAction | null = null;
  private disposed = false;

  private yaw = 0;
  private clock = Math.random() * 6.28;
  private baseBodyY = 0;
  private lastX = 0;
  private lastZ = 0;
  private initializedPos = false;
  private flash = 0;
  private flashColor = 0xfff4d4;
  private deathAge = -1;

  constructor(
    readonly id: number,
    kind: RaidMobKind,
    private readonly onAssetReady: (kind: RaidAssetKind, cb: (asset: LoadedRaidAsset) => void) => void,
  ) {
    this.kind = kind;
    this.group.name = `raid_mob_${kind}_${id}`;
    const cached = getCachedRaidAsset(kind);
    this.rig = cached
      ? cached.createInstance({ rimColor: TEAM_COLORS.foe, rimStrength: 1.05 })
      : createProceduralRaidRig(kind, { rimColor: TEAM_COLORS.foe, rimStrength: 1.05 });
    this.baseBodyY = this.rig.parts.bodyPivot.position.y;
    this.group.add(this.rig.root);

    if (!cached) {
      this.onAssetReady(kind, (asset) => {
        if (this.disposed || asset.source !== 'glb') return;
        const prev = this.rig;
        this.rig = asset.createInstance({ rimColor: TEAM_COLORS.foe, rimStrength: 1.05 });
        this.baseBodyY = this.rig.parts.bodyPivot.position.y;
        this.activeAction = null;
        this.group.add(this.rig.root);
        prev.dispose();
      });
    }
  }

  hitFlash(amount: number, color = 0xfff4d4): void {
    this.flash = Math.max(this.flash, amount);
    this.flashColor = color;
  }

  update(state: RaidMobRenderState, alpha: number, dt: number): void {
    this.clock += dt;
    const prev = state.prevPos ?? state.pos;
    const x = lerp(prev.x, state.pos.x, alpha);
    const y = lerp(prev.y, state.pos.y, alpha);
    const z = lerp(prev.z, state.pos.z, alpha);
    this.group.position.set(x, y, z);

    const speed = this.initializedPos && dt > 1e-4 ? Math.hypot(x - this.lastX, z - this.lastZ) / dt : 0;
    this.lastX = x;
    this.lastZ = z;
    this.initializedPos = true;

    this.yaw += turnGap(this.yaw, state.yaw) * Math.min(1, dt * 12);
    this.group.rotation.y = this.yaw;

    this.flash = Math.max(0, this.flash - dt * 4.5);
    this.rig.skin.setFlash(this.flash, this.flashColor);
    this.rig.skin.setShield(state.shield > 0 ? 0.3 : 0);
    this.rig.skin.setRim(TEAM_COLORS.foe, 1.08, 0.36);

    if (!state.alive) {
      if (this.deathAge < 0) this.deathAge = 0;
      this.deathAge += dt;
      const fall = easeOutCubic(Math.min(1, this.deathAge / 0.55));
      this.rig.parts.bodyPivot.position.y = Math.max(0.12, this.baseBodyY - fall * this.baseBodyY * 0.72);
      this.rig.parts.bodyPivot.rotation.x = fall * 1.25;
      this.rig.skin.setOpacity(Math.max(0, 1 - Math.max(0, this.deathAge - 0.5) * 1.4));
      if (this.rig.mixer) {
        this.activeAction = playMatchingClip(this.rig, this.activeAction, ['death', 'fall']);
        this.rig.mixer.update(dt);
      }
      return;
    }

    this.deathAge = -1;
    this.rig.skin.setOpacity(1);

    const staggered = state.staggeredTicks > 0;
    const attacking = state.attackTick > 0;
    if (this.rig.mixer) {
      const names = staggered
        ? ['hit', 'stagger', 'idle']
        : attacking
          ? ['attack', 'cast', 'lunge']
          : speed > 0.5
            ? ['run', 'walk']
            : ['idle'];
      this.activeAction = playMatchingClip(this.rig, this.activeAction, names);
      this.rig.mixer.update(dt);
    }

    const { bodyPivot, armLeft, armRight, shieldPivot, legLeft, legRight, hindLegLeft, hindLegRight, tailPivot, weakpointCore } =
      this.rig.parts;

    if (staggered) {
      bodyPivot.rotation.set(0.25, 0, Math.sin(this.clock * 14) * 0.16);
      bodyPivot.position.y = this.baseBodyY - 0.16;
      return;
    }

    const moveFactor = Math.min(1, speed / 5.0);
    const atkPulse = attacking ? Math.sin(this.clock * 14) : 0;

    if (this.kind === 'oathHound') {
      // Quadruped bounding gallop + predatory crouch-lunge
      const gallop = this.clock * (6.5 + moveFactor * 6.0);
      const fore = Math.sin(gallop) * 0.65 * moveFactor;
      const hind = Math.sin(gallop + Math.PI * 0.85) * 0.65 * moveFactor;
      if (armLeft) armLeft.rotation.x = fore;
      if (armRight) armRight.rotation.x = -fore * 0.85;
      if (hindLegLeft) hindLegLeft.rotation.x = hind;
      if (hindLegRight) hindLegRight.rotation.x = -hind * 0.85;
      if (tailPivot) tailPivot.rotation.y = Math.sin(this.clock * 7) * 0.25;
      bodyPivot.position.y = this.baseBodyY + (attacking ? -0.18 : Math.abs(Math.sin(gallop)) * 0.08 * moveFactor);
      bodyPivot.rotation.set(attacking ? 0.24 : -0.05 * moveFactor, 0, 0);
      return;
    }

    // Bipedal mob gait & archetype attacks
    const cadence = this.kind === 'cinderThrall' ? 11 : this.kind === 'ashguardBulwark' ? 6.2 : 7.5;
    const stride = Math.sin(this.clock * cadence) * 0.55 * moveFactor;
    if (legLeft) legLeft.rotation.x = stride;
    if (legRight) legRight.rotation.x = -stride;
    bodyPivot.position.y = this.baseBodyY + Math.abs(stride) * 0.08;
    bodyPivot.rotation.set(this.kind === 'cinderThrall' ? 0.18 + moveFactor * 0.12 : 0.04 * moveFactor, 0, 0);

    if (this.rig.source === 'procedural') {
      if (this.kind === 'cinderThrall') {
        if (armLeft) armLeft.rotation.x = attacking ? -1.4 + atkPulse * 0.5 : -0.35 - stride * 0.5;
        if (armRight) armRight.rotation.x = attacking ? -1.4 - atkPulse * 0.5 : -0.35 + stride * 0.5;
        // Rapid ribcage pulse when low HP (foreshadowing ember pop on death)
        const lowHp = state.maxHp > 0 && state.hp / state.maxHp < 0.35;
        if (weakpointCore) {
          const s = lowHp ? 1.15 + 0.25 * Math.sin(this.clock * 22) : 1.0 + 0.08 * Math.sin(this.clock * 6);
          weakpointCore.scale.set(s, 1.25 * s, 0.85 * s);
        }
      } else if (this.kind === 'ashguardBulwark') {
        // Brace frontal tower shield forward while shield > 0; swing wide when broken
        const shieldUp = state.shield > 0;
        if (armLeft) armLeft.rotation.set(shieldUp ? -0.68 : 0.12, shieldUp ? 0.45 : -0.25, shieldUp ? 0.18 : -0.35);
        if (shieldPivot) shieldPivot.rotation.y = shieldUp ? 0.38 : -0.45;
        if (armRight) armRight.rotation.x = attacking ? -1.6 + atkPulse * 0.85 : -0.2 + stride * 0.3;
      } else if (this.kind === 'pyreWarden') {
        if (armRight) armRight.rotation.x = attacking ? -1.35 + Math.sin(this.clock * 8) * 0.18 : -0.28;
        if (armLeft) armLeft.rotation.x = attacking ? -1.15 : -0.15 + stride * 0.35;
        for (const mat of this.rig.parts.emissiveMaterials) {
          mat.emissiveIntensity = attacking ? 2.0 + 0.45 * Math.sin(this.clock * 16) : 1.28;
        }
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.rig.dispose();
    this.group.removeFromParent();
  }
}

/** Live 3D controller for an Ember Surge Shrine with artisanal GLSL radial capture halo. */
class ShrineActor {
  readonly group = new THREE.Group();
  private rig: RaidRigInstance;
  private readonly captureRing: THREE.Mesh;
  private readonly captureRingMat: THREE.ShaderMaterial;
  private readonly ringGeo: THREE.PlaneGeometry;
  private clock = 0;
  private disposed = false;

  constructor(
    readonly id: string,
    private readonly onAssetReady: (kind: RaidAssetKind, cb: (asset: LoadedRaidAsset) => void) => void,
  ) {
    this.group.name = `raid_shrine_${id}`;
    const cached = getCachedRaidAsset('emberShrine');
    this.rig = cached
      ? cached.createInstance({ rimColor: 0xffb347, rimStrength: 0.72 })
      : createProceduralRaidRig('emberShrine', { rimColor: 0xffb347, rimStrength: 0.72 });
    this.group.add(this.rig.root);

    this.ringGeo = new THREE.PlaneGeometry(6.6, 6.6);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.captureRingMat = new THREE.ShaderMaterial({
      name: 'shrine_ring_glsl',
      uniforms: {
        uTime: { value: 0 },
        uProgress: { value: 0 },
        uOpacity: { value: 0.55 },
        uColor: { value: new THREE.Color(0xffa63d) },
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
        uniform float uProgress;
        uniform float uOpacity;
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          if (r > 1.0 || r < 0.25) discard;
          float ang = atan(p.x, -p.y);
          float normAng = fract(ang / 6.2831853 + 1.0);
          float rim = exp(-pow((r - 0.88) / 0.042, 2.0));
          float glow = exp(-pow((r - 0.88) / 0.11, 2.0)) * 0.4;
          float runes = 0.72 + 0.28 * pow(max(0.0, 0.5 + 0.5 * cos(ang * 12.0 + uTime * 1.1)), 3.0);
          float arc = exp(-pow((r - 0.81) / 0.048, 2.0)) * step(normAng, max(uProgress, 0.0001));
          float edge = (1.0 - smoothstep(0.92, 1.0, r)) * smoothstep(0.25, 0.42, r);
          float k = (rim * runes + glow + arc * 1.1) * edge;
          vec3 col = mix(uColor, vec3(1.0, 0.94, 0.74), clamp(arc * 0.65 + rim * 0.3, 0.0, 1.0));
          float alpha = clamp(k * uOpacity, 0.0, 0.9);
          if (alpha < 0.004) discard;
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
    this.captureRing = new THREE.Mesh(this.ringGeo, this.captureRingMat);
    this.captureRing.name = 'shrine_capture_ring';
    this.captureRing.position.y = 0.06;
    this.group.add(this.captureRing);

    if (!cached) {
      this.onAssetReady('emberShrine', (asset) => {
        if (this.disposed || asset.source !== 'glb') return;
        const prev = this.rig;
        this.rig = asset.createInstance({ rimColor: 0xffb347, rimStrength: 0.72 });
        this.group.add(this.rig.root);
        prev.dispose();
      });
    }
  }

  update(state: RaidShrineRenderState, friendTeam: number, dt: number): void {
    this.clock += dt;
    this.group.position.set(state.pos.x, state.pos.y, state.pos.z);

    const active = state.active ?? true;
    const progress = clamp01(state.progress ?? (state.captured ? 1 : 0));
    const colorHex =
      state.ownerTeam === undefined || state.ownerTeam === null
        ? 0xffa63d
        : state.ownerTeam === friendTeam
          ? TEAM_COLORS.friend
          : TEAM_COLORS.foe;

    if (this.rig.parts.weakpointCore) {
      this.rig.parts.weakpointCore.position.y = 1.58 + Math.sin(this.clock * 2.6) * 0.12;
      this.rig.parts.weakpointCore.rotation.y += dt * (0.9 + progress * 2.2);
      const scale = active ? 1 + progress * 0.25 : 0.7;
      this.rig.parts.weakpointCore.scale.set(0.82 * scale, 1.48 * scale, 0.82 * scale);
    }
    if (this.rig.parts.weakpointHalo) {
      this.rig.parts.weakpointHalo.rotation.z -= dt * (1.1 + progress * 2.5);
    }

    tmpColorA.setHex(colorHex);
    for (let i = 0; i < this.rig.parts.emissiveMaterials.length; i++) {
      const mat = this.rig.parts.emissiveMaterials[i]!;
      mat.emissive.copy(tmpColorA);
      const scale = i === 0 ? 1.0 : 0.72;
      mat.emissiveIntensity = active ? (1.1 + progress * 0.9 + 0.16 * Math.sin(this.clock * 5)) * scale : 0.32;
    }

    const ringRadius = state.radius ?? 3.0;
    this.captureRing.scale.setScalar(ringRadius / 3.0);
    this.captureRingMat.uniforms.uTime!.value = this.clock;
    this.captureRingMat.uniforms.uProgress!.value = progress;
    (this.captureRingMat.uniforms.uColor!.value as THREE.Color).setHex(colorHex);
    this.captureRingMat.uniforms.uOpacity!.value = active ? 0.45 + progress * 0.45 + 0.1 * Math.sin(this.clock * 4) : 0.14;
    this.captureRing.visible = active || progress > 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.rig.dispose();
    this.ringGeo.dispose();
    this.captureRingMat.dispose();
    this.group.removeFromParent();
  }
}

/** Sculpted 3D Oath Seal monument with artisanal GLSL radial capture ring & volumetric rune beacon. */
class SealActor {
  readonly group = new THREE.Group();
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly coreCrystal: THREE.Mesh;
  private readonly orbitRingA: THREE.Mesh;
  private readonly orbitRingB: THREE.Mesh;
  private readonly outerRing: THREE.Mesh;
  private readonly beaconMesh: THREE.Mesh;
  private readonly runeMat: THREE.MeshStandardMaterial;
  private readonly ringMat: THREE.ShaderMaterial;
  private readonly beaconMat: THREE.ShaderMaterial;
  private clock = 0;

  constructor(readonly id: string) {
    this.group.name = `raid_seal_${id}`;

    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x262936, metalness: 0.56, roughness: 0.38, flatShading: false });
    const bronzeMat = new THREE.MeshStandardMaterial({ color: 0xd0a04e, metalness: 0.88, roughness: 0.24, flatShading: false });
    this.runeMat = new THREE.MeshStandardMaterial({
      color: 0xffa83e,
      emissive: 0xff6e18,
      emissiveIntensity: 2.0,
      metalness: 0.15,
      roughness: 0.22,
    });
    this.ownedMaterials.push(stoneMat, bronzeMat, this.runeMat);

    // Tiered octagonal sacred basalt altar plinth + burnished-gold collar + 4 monolith prongs
    const plinthGeo = new THREE.CylinderGeometry(1.12, 1.38, 0.28, 8);
    const upperPlinthGeo = new THREE.CylinderGeometry(0.84, 1.04, 0.24, 8);
    const collarGeo = new THREE.TorusGeometry(0.96, 0.055, 8, 24).rotateX(Math.PI / 2);
    this.ownedGeometries.push(plinthGeo, upperPlinthGeo, collarGeo);
    const plinth = new THREE.Mesh(plinthGeo, stoneMat);
    plinth.position.y = 0.14;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    const upperPlinth = new THREE.Mesh(upperPlinthGeo, stoneMat);
    upperPlinth.position.y = 0.38;
    upperPlinth.castShadow = true;
    upperPlinth.receiveShadow = true;
    const collar = new THREE.Mesh(collarGeo, bronzeMat);
    collar.position.y = 0.29;
    this.group.add(plinth, upperPlinth, collar);

    const prongGeo = new THREE.ConeGeometry(0.18, 1.85, 6);
    this.ownedGeometries.push(prongGeo);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const prong = new THREE.Mesh(prongGeo, i % 2 === 0 ? stoneMat : bronzeMat);
      prong.position.set(Math.cos(a) * 0.92, 0.98, Math.sin(a) * 0.92);
      prong.rotation.z = -Math.cos(a) * 0.18;
      prong.rotation.x = Math.sin(a) * 0.18;
      prong.castShadow = true;
      this.group.add(prong);
    }

    // Floating Seal sigil core + obsidian equatorial cage band + twin counter-rotating gilded astrolabe rings
    const coreGeo = new THREE.OctahedronGeometry(0.36, 0);
    const cageGeo = new THREE.TorusGeometry(0.42, 0.032, 8, 22);
    const orbitGeoA = new THREE.TorusGeometry(0.68, 0.034, 8, 28);
    const orbitGeoB = new THREE.TorusGeometry(0.86, 0.02, 8, 28);
    this.ownedGeometries.push(coreGeo, cageGeo, orbitGeoA, orbitGeoB);
    this.coreCrystal = new THREE.Mesh(coreGeo, this.runeMat);
    this.coreCrystal.position.y = 1.72;
    const coreCageA = new THREE.Mesh(cageGeo, stoneMat);
    const coreCageB = new THREE.Mesh(cageGeo, bronzeMat);
    coreCageB.rotation.y = Math.PI / 2;
    this.coreCrystal.add(coreCageA, coreCageB);
    this.orbitRingA = new THREE.Mesh(orbitGeoA, bronzeMat);
    this.orbitRingA.position.y = 1.72;
    this.orbitRingB = new THREE.Mesh(orbitGeoB, this.runeMat);
    this.orbitRingB.position.y = 1.72;
    this.group.add(this.coreCrystal, this.orbitRingA, this.orbitRingB);

    // Artisanal GLSL Oath Seal Ground Capture Ring (feathered runic perimeter + live clockwise progress arc!)
    const ringGeo = new THREE.PlaneGeometry(2.14, 2.14);
    ringGeo.rotateX(-Math.PI / 2);
    this.ownedGeometries.push(ringGeo);
    this.ringMat = new THREE.ShaderMaterial({
      name: 'seal_ring_glsl',
      uniforms: {
        uTime: { value: 0 },
        uProgress: { value: 0 },
        uBroken: { value: 0 },
        uOpacity: { value: 0.72 },
        uColor: { value: new THREE.Color(0xff9429) },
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
        uniform float uProgress;
        uniform float uBroken;
        uniform float uOpacity;
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          if (r > 1.0 || r < 0.18) discard;
          // Clockwise normalized angle [0..1] starting at +Z
          float ang = atan(p.x, -p.y);
          float normAng = fract(ang / 6.2831853 + 1.0);

          // Soft feathered outer boundary band + 16 carved runic ticks
          float rim = exp(-pow((r - 0.89) / 0.036, 2.0));
          float halo = exp(-pow((r - 0.89) / 0.095, 2.0)) * 0.42;
          float ticks = 0.72 + 0.28 * pow(max(0.0, 0.5 + 0.5 * cos(ang * 16.0 - uTime * 0.65)), 4.0);

          // Live clockwise progress sweep arc + blazing leading head
          float arcMask = step(normAng, max(uProgress, 0.0001)) * (1.0 - uBroken);
          float arcBand = exp(-pow((r - 0.82) / 0.048, 2.0)) * arcMask;
          float innerFill = (1.0 - smoothstep(0.35, 0.86, r)) * 0.22 * uProgress * (1.0 - uBroken);
          float headDist = abs(normAng - uProgress);
          headDist = min(headDist, 1.0 - headDist);
          float leadSpark = exp(-pow(headDist / 0.025, 2.0)) * exp(-pow((r - 0.84) / 0.07, 2.0)) * step(0.01, uProgress) * (1.0 - uBroken);

          float edgeFade = (1.0 - smoothstep(0.93, 1.0, r)) * smoothstep(0.18, 0.32, r);
          float pulse = 0.9 + 0.1 * sin(uTime * 3.4);
          float strength = ((rim * ticks + halo) * pulse + arcBand * 1.15 + innerFill + leadSpark * 1.5) * edgeFade;

          vec3 hot = mix(uColor, vec3(1.0, 0.94, 0.72), clamp(arcBand * 0.6 + leadSpark * 0.95 + rim * 0.25, 0.0, 1.0));
          float alpha = clamp(strength * uOpacity, 0.0, 0.9);
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(hot * alpha * 1.12, alpha);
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
    this.ownedMaterials.push(this.ringMat);
    this.outerRing = new THREE.Mesh(ringGeo, this.ringMat);
    this.outerRing.position.y = 0.06;
    this.group.add(this.outerRing);

    // Volumetric feathered vertical light column marking the Seal across the arena
    const beaconGeo = new THREE.CylinderGeometry(0.22, 0.56, 13.5, 16, 1, true);
    this.ownedGeometries.push(beaconGeo);
    this.beaconMat = new THREE.ShaderMaterial({
      name: 'seal_beacon_glsl',
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.28 },
        uColor: { value: new THREE.Color(0xff9a2e) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          vNormalV = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        uniform vec3 uColor;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          float ndv = abs(dot(normalize(vNormalV), normalize(vViewPos)));
          float limb = pow(max(0.0, ndv), 1.55);
          float vFade = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.45, 1.0, vUv.y));
          float wisps = 0.68 + 0.32 * sin(vUv.y * 16.0 - uTime * 3.8 + sin(vUv.x * 18.84) * 1.4);
          vec3 col = mix(uColor, vec3(1.0, 0.92, 0.68), limb * 0.45);
          float alpha = clamp(limb * vFade * wisps * uOpacity, 0.0, 0.78);
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(col * alpha * 1.1, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.ownedMaterials.push(this.beaconMat);
    this.beaconMesh = new THREE.Mesh(beaconGeo, this.beaconMat);
    this.beaconMesh.position.y = 6.9;
    this.group.add(this.beaconMesh);
  }

  update(state: RaidSealRenderState, friendTeam: number, dt: number): void {
    this.clock += dt;
    this.group.position.set(state.pos.x, state.pos.y, state.pos.z);

    const broken = Boolean(state.broken || state.captured);
    const progress = clamp01(state.progress);
    const radius = state.radius ?? 4.5;

    const colorHex = broken
      ? state.ownerTeam === undefined || state.ownerTeam === null
        ? TEAM_COLORS.friend
        : state.ownerTeam === friendTeam
          ? TEAM_COLORS.friend
          : TEAM_COLORS.foe
      : state.contested
        ? 0xfff08a
        : 0xff9429;

    this.coreCrystal.visible = !broken;
    this.orbitRingA.visible = !broken;
    this.orbitRingB.visible = !broken;
    const hoverY = 1.72 + Math.sin(this.clock * 2.8) * 0.14;
    this.coreCrystal.position.y = hoverY;
    this.coreCrystal.rotation.y += dt * (1.2 + progress * 3.0);
    this.coreCrystal.scale.setScalar(1 + progress * 0.35);
    this.orbitRingA.position.y = hoverY;
    this.orbitRingA.rotation.x = this.clock * (0.9 + progress * 2.0);
    this.orbitRingA.rotation.y = this.clock * 1.1;
    this.orbitRingB.position.y = hoverY;
    this.orbitRingB.rotation.x = -this.clock * 0.7;
    this.orbitRingB.rotation.z = this.clock * (1.3 + progress * 2.4);

    this.runeMat.emissive.setHex(colorHex);
    this.runeMat.emissiveIntensity = broken ? 0.35 : 1.15 + progress * 0.92 + (state.contested ? 0.38 * Math.sin(this.clock * 14) : 0);

    this.outerRing.scale.setScalar(radius);
    this.ringMat.uniforms.uTime!.value = this.clock;
    this.ringMat.uniforms.uProgress!.value = progress;
    this.ringMat.uniforms.uBroken!.value = broken ? 1 : 0;
    this.ringMat.uniforms.uOpacity!.value = broken
      ? 0.36
      : 0.72 + 0.16 * Math.sin(this.clock * (state.contested ? 12 : 3.5));
    (this.ringMat.uniforms.uColor!.value as THREE.Color).setHex(colorHex);

    this.beaconMesh.visible = !broken;
    this.beaconMat.uniforms.uTime!.value = this.clock;
    this.beaconMat.uniforms.uOpacity!.value = 0.24 + progress * 0.36;
    (this.beaconMat.uniforms.uColor!.value as THREE.Color).setHex(colorHex);
  }

  dispose(): void {
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
    this.group.removeFromParent();
  }
}

/**
 * Top-level Raid & Shrine 3D actor manager.
 * Attach `raidActors.root` to the scene when entering Siege of the Ashen Crown or a Shrine match,
 * call `sync(state, alpha, dt)` each frame, and call `dispose()` when leaving the match.
 */
export class RaidActors {
  readonly root = new THREE.Group();
  private boss: BossActor | null = null;
  private bossId: number | null = null;
  private readonly mobs = new Map<number, MobActor>();
  private readonly shrines = new Map<string, ShrineActor>();
  private readonly seals = new Map<string, SealActor>();
  private readonly pendingLoads = new Set<RaidAssetKind>();
  private readonly assetCallbacks = new Map<RaidAssetKind, Array<(asset: LoadedRaidAsset) => void>>();
  private disposed = false;

  constructor() {
    this.root.name = 'raid_actors';
  }

  /** Explicitly warms all 6 Raid 3D assets on demand when entering Raid / Crownfall mode. */
  warm(kinds: readonly RaidAssetKind[] = RAID_ASSET_KINDS): Promise<LoadedRaidAsset[]> {
    return preloadRaidAssets(kinds);
  }

  private requestAsset(kind: RaidAssetKind, cb: (asset: LoadedRaidAsset) => void): void {
    const cached = getCachedRaidAsset(kind);
    if (cached) {
      cb(cached);
      return;
    }
    let list = this.assetCallbacks.get(kind);
    if (!list) {
      list = [];
      this.assetCallbacks.set(kind, list);
    }
    list.push(cb);
    if (this.pendingLoads.has(kind)) return;
    this.pendingLoads.add(kind);
    void loadRaidAsset(kind).then((asset) => {
      this.pendingLoads.delete(kind);
      const waiters = this.assetCallbacks.get(kind);
      this.assetCallbacks.delete(kind);
      if (this.disposed || !waiters) return;
      for (const fn of waiters) fn(asset);
    });
  }

  /** Synchronizes boss, mobs (up to `MAX_RAID_MOBS = 16`), shrines, and seals for the current frame. */
  sync(state: RaidSceneState, alpha = 1, dt = 1 / 60): void {
    if (this.disposed) return;
    const friendTeam = state.friendTeam ?? 0;

    // 1. The Ashen Sovereign
    if (state.boss) {
      if (!this.boss || this.bossId !== state.boss.id) {
        this.boss?.dispose();
        this.boss = new BossActor((k, cb) => this.requestAsset(k, cb));
        this.bossId = state.boss.id;
        this.root.add(this.boss.group);
      }
      this.boss.update(state.boss, alpha, dt, state.bossStyle);
    } else if (this.boss) {
      this.boss.dispose();
      this.boss = null;
      this.bossId = null;
    }

    // 2. Crucible Mobs (hard-capped at MAX_RAID_MOBS = 16)
    const activeMobIds = new Set<number>();
    const incomingMobs = state.mobs ?? [];
    for (const mobState of incomingMobs) {
      if (activeMobIds.size >= MAX_RAID_MOBS && !this.mobs.has(mobState.id)) continue;
      let actor = this.mobs.get(mobState.id);
      if (actor && actor.kind !== mobState.kind) {
        actor.dispose();
        this.mobs.delete(mobState.id);
        actor = undefined;
      }
      if (!actor) {
        if (this.mobs.size >= MAX_RAID_MOBS) continue;
        actor = new MobActor(mobState.id, mobState.kind, (k, cb) => this.requestAsset(k, cb));
        this.mobs.set(mobState.id, actor);
        this.root.add(actor.group);
      }
      activeMobIds.add(mobState.id);
      actor.update(mobState, alpha, dt);
    }
    for (const [id, actor] of this.mobs) {
      if (!activeMobIds.has(id)) {
        actor.dispose();
        this.mobs.delete(id);
      }
    }

    // 3. Ember Surge Shrines
    const activeShrineIds = new Set<string>();
    for (const shrineState of state.shrines ?? []) {
      const key = String(shrineState.id);
      activeShrineIds.add(key);
      let actor = this.shrines.get(key);
      if (!actor) {
        actor = new ShrineActor(key, (k, cb) => this.requestAsset(k, cb));
        this.shrines.set(key, actor);
        this.root.add(actor.group);
      }
      actor.update(shrineState, friendTeam, dt);
    }
    for (const [key, actor] of this.shrines) {
      if (!activeShrineIds.has(key)) {
        actor.dispose();
        this.shrines.delete(key);
      }
    }

    // 4. Oath Seals
    const activeSealIds = new Set<string>();
    for (const sealState of state.seals ?? []) {
      const key = String(sealState.id);
      activeSealIds.add(key);
      let actor = this.seals.get(key);
      if (!actor) {
        actor = new SealActor(key);
        this.seals.set(key, actor);
        this.root.add(actor.group);
      }
      actor.update(sealState, friendTeam, dt);
    }
    for (const [key, actor] of this.seals) {
      if (!activeSealIds.has(key)) {
        actor.dispose();
        this.seals.delete(key);
      }
    }
  }

  /** Triggers a hit-impact flash on the boss or a mob by simulation entity ID. */
  hitFlash(entityId: number, amount = 1.0, color = 0xfff4d4): void {
    if (this.boss && this.bossId === entityId) {
      this.boss.hitFlash(amount, color);
      return;
    }
    this.mobs.get(entityId)?.hitFlash(amount, color);
  }

  /** Writes the live world-space position of the Ashen Sovereign's weakpoint into `out`, or returns `null`. */
  getBossWeakpointWorldPos(out = new THREE.Vector3()): THREE.Vector3 | null {
    return this.boss ? this.boss.getWeakpointWorldPos(out) : null;
  }

  /** Active actor counts for HUD diagnostics & unit tests. */
  get counts(): { boss: number; mobs: number; shrines: number; seals: number } {
    return {
      boss: this.boss ? 1 : 0,
      mobs: this.mobs.size,
      shrines: this.shrines.size,
      seals: this.seals.size,
    };
  }

  /** Releases all Raid actors, GPU geometries/materials, and detaches `root`. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.boss?.dispose();
    this.boss = null;
    this.bossId = null;
    for (const m of this.mobs.values()) m.dispose();
    this.mobs.clear();
    for (const s of this.shrines.values()) s.dispose();
    this.shrines.clear();
    for (const s of this.seals.values()) s.dispose();
    this.seals.clear();
    this.assetCallbacks.clear();
    this.pendingLoads.clear();
    this.root.removeFromParent();
  }
}
