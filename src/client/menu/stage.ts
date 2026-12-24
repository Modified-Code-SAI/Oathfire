// The hero chosen in the menu, standing in the world behind it.
//
// While the menu is up the camera leaves the player's eye and stands a few steps in front of a spot picked
// on each map, where the chosen hero waits with their weapon, lit by the map's own evening sun with a light
// of their colour on their edge. The menu's panels sit to the left, so the camera turns a little to put the
// hero right of the middle, wherever the screen's edges fall. Nothing here touches the rules: the hero is a
// body to look at, and the session behind the menu does not know it is there.
//
// When a match ends, the winning team takes the chosen hero's place while the summary is up: they stand in a
// shallow V on the same spot, each strikes their hero's victory pose in turn and holds it, and the camera draws
// back to fit them all in.

import * as THREE from 'three';
import { ABILITY_SLOTS, type AbilitySlot, type Body, type HeroId } from '../../sim/data';
import { victoryPose } from '../emotes/emotes';
import { HERO_COLORS } from '../hud/icons';
import { CARRY, heroHands } from '../render/actors';
import { LEVEL } from '../render/footIk';
import { heldItem, loadClips, loadFile } from '../render/heroModel';
import { warmShaders } from '../render/keepShaders';
import { Biped } from '../render/rig';

/** Where a hero stands on a map, and from which side the camera looks at them. */
export interface StageSpot {
  /** Where the hero stands: x and z, and about how high the ground there is, for finding it. */
  at: readonly [number, number, number];
  /**
   * Where the point of the line-up's V stands at the end of a match, and the side the camera looks from, where the
   * line-up needs more room than `at` has.
   */
  line?: { at: readonly [number, number, number]; from: number };
  /** Which way from the hero the camera stands, as a turn from south (+z) in radians: a quarter turn is west. */
  from: number;
}

/**
 * Each world's spot, by the name its world goes by (a match map's id, or `yard`). The camera stands to the south
 * of the hero, with the evening sun behind it, so the hero is lit from the front. Each spot was chosen from
 * pictures: in the sun, with something worth seeing behind. The objective's ring and beam are put away while
 * the hero stands there (main.ts), so a spot may be inside the ring.
 */
export const STAGES: Readonly<Record<string, StageSpot>> = {
  // In the yard before the castle wall, by the scarecrow and the banner. The line-up stands nearer the middle of
  // the match yard, clear of the screen wall behind the camera.
  yard: { at: [0.4, 0, 8.6], from: 0.12, line: { at: [2.4, 0, 4.6], from: 0.32 } },
  // In the market square, a step south of the shrine's well, with the houses and the mountains behind.
  vowbridge: { at: [2, 8, 5.5], from: -0.35 },
  // In the cloister's court, beside the empty fire bowl, with the colonnade and the mountains behind.
  bellgarth: { at: [-3, 6, 3], from: -0.4, line: { at: [-0.5, 6, 2], from: -0.1 } },
  // On the threshing floor, with a barn, a cart and the hay bales behind.
  harrowmill: { at: [3, 0, 5], from: -0.6 },
  // In the temple's hall, among the columns, with the shrine and the beech wood behind.
  fanewood: { at: [2.5, 2.6, 5.5], from: -0.35 },
  // On the shrine's court, with the ridge, the pits and the far gate behind.
  hewnhollow: { at: [-3, 0, 6.5], from: -0.35 },
  // On the elevated East Gallery overlooking the volcanic lava moat, Sanctum Throne, and cathedral pillars.
  crucible: { at: [19.2, 4.2, 22.2], from: 0.34, line: { at: [0, 0.8, 5.5], from: -0.15 } },
};

/** How the camera frames the hero: how far away it stands, how high its eye is over the hero's feet, and its upright field of view. */
export const FRAMING = { distance: 4.1, eye: 1.28, aim: 1.0, fov: 38 } as const;

/** How far the hero is turned from facing the camera, so they stand three-quarters on. */
const TURN = -0.38;

/** A hero on the line-up at the end of a match. */
export interface Poser {
  hero: HeroId;
  body: Body;
}

/**
 * Where the heroes of a line-up stand, in the order they are given: metres to the camera's right of the spot,
 * and metres further from the camera. The first stands at the point of the V.
 */
export const LINE: ReadonlyArray<readonly [number, number]> = [[0, 0], [-1.15, 0.5], [1.15, 0.5], [-2.3, 1], [2.3, 1], [-3.45, 1.5], [3.45, 1.5]];

/**
 * How the camera frames a line-up: its eye over the heroes' feet, what it looks at, the nearest and furthest it
 * stands, how near it may come where something stands behind it, and how wide its view may then open.
 */
const LINE_FRAMING = { eye: 1.5, aim: 0.95, near: 5.2, far: 11, closest: 2.6, widest: 66 } as const;

/** A point or a way in the world. */
interface Vec {
  x: number;
  y: number;
  z: number;
}

/** Seconds before the first hero of a line-up strikes their pose, and between one hero's and the next's. */
const STRIKE = { first: 0.45, each: 0.22 } as const;

/** Pure drag-rotation inertia step: coasts with momentum on release, then gently centers back to 0. */
export const stepSpin = (spin: number, spinVel: number, dt: number, dragging: boolean): { spin: number; spinVel: number } => {
  const step = Math.max(0, dt);
  if (dragging) return { spin: Math.max(-2.6, Math.min(2.6, spin)), spinVel: spinVel * Math.exp(-step * 10) };
  const nextVel = Math.abs(spinVel) < 0.01 ? 0 : spinVel * Math.exp(-step * 5.8);
  const coasted = Math.max(-2.6, Math.min(2.6, spin + nextVel * step));
  // Ease back toward neutral once angular coasting subsides.
  const calm = Math.max(0, 1 - Math.abs(nextVel) * 0.45);
  const settled = coasted * Math.exp(-step * 1.45 * calm);
  return { spin: Math.abs(settled) < 0.001 && nextVel === 0 ? 0 : settled, spinVel: nextVel };
};

/** Maps a hero + ability slot (name or index 0..4) to a showcase preview clip. */
export const flourishClip = (hero: HeroId, slot: AbilitySlot | number): string => {
  const name: AbilitySlot = typeof slot === 'number' ? (ABILITY_SLOTS[slot] ?? 'primary') : slot;
  const melee = hero === 'warrior' || hero === 'templar' || hero === 'rogue';
  if (name === 'ult') return 'cast_ult';
  if (name === 'primary') return melee ? 'swing_down' : 'cast_primary';
  if (name === 'alt') return melee ? 'swing_back' : 'throw_over';
  if (name === 'q') return 'cast_primary';
  return 'flick_r';
};

/** Creates a procedural soft radial-gradient canvas texture for the unlit victory floor spotlight (zero dynamic lights). */
const makeGlowTexture = (): THREE.Texture | null => {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, 'rgba(255, 232, 166, 0.95)');
  g.addColorStop(0.32, 'rgba(255, 178, 74, 0.58)');
  g.addColorStop(0.68, 'rgba(217, 130, 44, 0.18)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
};

/** Soft radial bokeh ember spark sprite so Stage THREE.Points particles never render as hard squares. */
const makeEmberSpriteTexture = (): THREE.Texture | null => {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 16);
  g.addColorStop(0, 'rgba(255, 252, 236, 1)');
  g.addColorStop(0.35, 'rgba(255, 224, 150, 0.85)');
  g.addColorStop(0.75, 'rgba(255, 168, 70, 0.25)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
};

const EMBER_COUNT = 28;
const BASE_RIM = 0.55;

export interface Shot {
  eye: THREE.Vector3;
  yaw: number;
  pitch: number;
}

/**
 * Where the camera stands and which way it looks to show a hero whose feet are at `feet`, seen from the side
 * `from`, so that they come out `across` of the way over a screen `aspect` times as wide as it is tall.
 * Yaw 0 looks north (-z) and turns to the left as it grows, as the game's own camera does.
 */
export const frameHero = (
  feet: { x: number; y: number; z: number },
  from: number,
  aspect: number,
  across: number,
  out: Shot,
  framing: { distance: number; eye: number; aim: number; fov: number } = FRAMING,
): Shot => {
  const { distance, eye, aim, fov } = framing;
  out.eye.set(feet.x + Math.sin(from) * distance, feet.y + eye, feet.z + Math.cos(from) * distance);
  const dx = feet.x - out.eye.x, dz = feet.z - out.eye.z;
  const toHero = Math.atan2(-dx, -dz);
  // Turning left by this much puts what was straight ahead `across` of the way over the screen.
  const half = Math.tan(((fov / 2) * Math.PI) / 180);
  out.yaw = toHero + Math.atan((2 * across - 1) * half * aspect);
  out.pitch = Math.atan2(feet.y + aim - out.eye.y, Math.hypot(dx, dz));
  return out;
};

interface Standing {
  key: string;
  hero: HeroId;
  biped: Biped;
  holder: THREE.Group;
}

/** The heroes of a line-up as they stand: where each one's feet are, and the seconds since they all arrived. */
interface Lined {
  posers: Standing[];
  feet: THREE.Vector3[];
  age: number;
  struck: number;
}

/**
 * The angles, to the right of the middle of the view, of the left and right edges of `room` of the screen's width
 * either side of `across`, on a screen `aspect` times as wide as it is tall with an upright view of `fov` degrees.
 */
const roomAngles = (across: number, room: number, aspect: number, fov: number): [number, number] => {
  const half = Math.tan(((fov / 2) * Math.PI) / 180) * aspect;
  return [Math.atan((2 * (across - room) - 1) * half), Math.atan((2 * (across + room) - 1) * half)];
};

/** How the camera frames a line-up: how far back it stands, how wide it sees, and where over the screen the line-up's middle is drawn. */
export interface LineFit {
  distance: number;
  fov: number;
  across: number;
}

/**
 * How far back the camera stands to fit a line-up reaching `halfSpan` metres either side of its middle into `room`
 * of the screen's width either side of `across`, on a screen `aspect` times as wide as it is tall, and where its
 * middle is then drawn. Worked out by the angles the room takes up, not by its share of the screen: a line-up drawn
 * well off the middle of a wide view is stretched towards the edge, and would run off it.
 */
export const lineFit = (halfSpan: number, across: number, room: number, aspect: number, fov: number = FRAMING.fov): LineFit => {
  const [left, right] = roomAngles(across, room, aspect, fov);
  const spread = Math.max(0.02, (right - left) / 2);
  const distance = Math.min(LINE_FRAMING.far, Math.max(LINE_FRAMING.near, halfSpan / Math.tan(spread)));
  const half = Math.tan(((fov / 2) * Math.PI) / 180) * aspect;
  return { distance, fov, across: (Math.tan((left + right) / 2) / half + 1) / 2 };
};

/** How wide the camera's upright view opens, in degrees, to fit the same line-up into the same room from `distance` metres, and where its middle is then drawn. */
export const lineFitNear = (halfSpan: number, across: number, room: number, aspect: number, distance: number): LineFit => {
  const need = Math.atan(halfSpan / Math.max(0.05, distance));
  let low: number = FRAMING.fov, high: number = LINE_FRAMING.widest;
  const spread = (fov: number): number => {
    const [left, right] = roomAngles(across, room, aspect, fov);
    return (right - left) / 2;
  };
  if (spread(low) < need) {
    for (let i = 0; i < 24; i++) {
      const mid = (low + high) / 2;
      if (spread(mid) < need) low = mid;
      else high = mid;
    }
    low = high;
  }
  return { ...lineFit(halfSpan, across, room, aspect, low), distance };
};

export class Stage {
  /** Everything the stage puts in the world. Hidden while the menu is down. */
  readonly group = new THREE.Group();
  private standing: Standing | null = null;
  /** The hero asked for last, which may still be on its way. */
  private wanted = '';
  /** The world's name the hero stands in, the spot they stand on there, and where their feet are. */
  private placedIn = '';
  private spot: StageSpot = STAGES.yard!;
  private readonly feet = new THREE.Vector3();
  private readonly shot: Shot = { eye: new THREE.Vector3(), yaw: 0, pitch: 0 };
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  /** A turn the player gave the hero by dragging, with angular momentum inertia. */
  private spin = 0;
  private spinVel = 0;
  /** Hero-switch micro-dolly spring (0..1) and temporary rim-flare boost (0..1). */
  private dolly = 0;
  private rimFlare = 0;
  /** Pooled ember swirl burst energy (0..1) and rate limit for ability flourish previews. */
  private swirlEnergy = 0;
  private lastFlourish = -9;
  private readonly embers: THREE.Points;
  private readonly emberPos: Float32Array;
  private readonly emberPhase: Float32Array;
  private readonly emberMat: THREE.PointsMaterial;
  /** Unlit emissive radial floor glow under the victory V-lineup (zero dynamic lights!). */
  private readonly victoryGlow: THREE.Mesh;
  private readonly victoryGlowMat: THREE.MeshBasicMaterial;
  /** Feathered GLSL Sacred Relic Order pedestal halo beneath the staged hero (zero dynamic lights). */
  private readonly orderHalo: THREE.Mesh;
  private readonly orderHaloUniforms: {
    uTime: { value: number };
    uColor: { value: THREE.Color };
    uStrength: { value: number };
  };
  private relicOrderHex: number | null = null;
  private relicOrderAwakened = false;
  /** Delicate vertical GLSL Celestial Crown Halo behind Sovereign Victor / Ascended heroes on the live menu stage. */
  private readonly sovereignHalo: THREE.Mesh;
  private readonly sovereignHaloUniforms: {
    uTime: { value: number };
    uStrength: { value: number };
    uAscended: { value: number };
  };
  private sovereignVictor = false;
  private ascensionTier = 0;
  private time = 0;
  /** How far over the screen the hero is drawn, gliding to where the menu wants them. */
  private across = 0.6;
  /** The line-up asked for last, which may still be on its way, and the one standing. */
  private lineWanted = '';
  private lined: Lined | null = null;
  /** How far the camera has drawn back from the one hero to the line-up, from 0 to 1. */
  private wide = 0;
  private readonly middle = new THREE.Vector3();
  private readonly lerped = new THREE.Vector3();
  private readonly framing: { distance: number; eye: number; aim: number; fov: number } = { ...FRAMING };
  /** Where the camera stands from the line-up and how wide it sees, as last worked out while it stood. */
  private lineFar: number = FRAMING.distance;
  private lineFov: number = FRAMING.fov;
  /** Where over the screen the line-up's middle is drawn, a little in from where the menu asks, as the edges of a wide view stretch. */
  private lineAcross = 0.6;
  /** Where the line-up's V has its point on the world shown, and the side the camera looks at it from. */
  private readonly linePoint = new THREE.Vector3();
  private lineFrom = 0;
  /**
   * How far a line from a point goes before something solid stops it, or null if nothing does within `max`. The
   * game gives it, so the camera drawn back for a line-up never stands behind a wall.
   */
  sight: ((from: Vec, dir: Vec, max: number) => number | null) | null = null;
  private groundAt: (x: number, z: number, near: number) => number = (_x, _z, near) => near;
  /** Settles once the first hero has arrived. */
  ready: Promise<void> = Promise.resolve();

  constructor(scene: THREE.Scene) {
    this.group.visible = false;
    this.group.name = 'menu-stage';

    // Pre-allocated pooled ember swirl around the featured hero (zero per-frame allocations, zero dynamic lights).
    this.emberPos = new Float32Array(EMBER_COUNT * 3);
    this.emberPhase = new Float32Array(EMBER_COUNT);
    for (let i = 0; i < EMBER_COUNT; i++) this.emberPhase[i] = (i / EMBER_COUNT) * Math.PI * 2;
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute('position', new THREE.BufferAttribute(this.emberPos, 3));
    const emberTex = makeEmberSpriteTexture();
    this.emberMat = new THREE.PointsMaterial({
      color: 0xffd27a,
      ...(emberTex ? { map: emberTex } : {}),
      size: 0.145,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.embers = new THREE.Points(emberGeo, this.emberMat);
    this.embers.frustumCulled = false;
    this.group.add(this.embers);

    // Unlit additive emissive ground spotlight for the victory V-lineup (zero Three.js lights added/removed).
    const glowTex = makeGlowTexture();
    this.victoryGlowMat = new THREE.MeshBasicMaterial({
      color: 0xffe4a0,
      ...(glowTex ? { map: glowTex } : {}),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const glowGeo = new THREE.CircleGeometry(4.6, 36);
    glowGeo.rotateX(-Math.PI / 2);
    this.victoryGlow = new THREE.Mesh(glowGeo, this.victoryGlowMat);
    this.victoryGlow.visible = false;
    this.victoryGlow.renderOrder = 1;
    this.group.add(this.victoryGlow);

    // Feathered GLSL Sacred Relic Order pedestal halo beneath the solo staged hero (2pc / 4pc aura sets).
    this.orderHaloUniforms = {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0xf2b632) },
      uStrength: { value: 0 },
    };
    const haloMat = new THREE.ShaderMaterial({
      uniforms: this.orderHaloUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uStrength;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          if (r > 1.0) discard;
          float ang = atan(p.y, p.x);
          // Feathered outer sacred ring + soft inner aura disc + 12 rotating runic cadence notches
          float outer = exp(-pow((r - 0.78) * 10.5, 2.0));
          float inner = exp(-pow((r - 0.52) * 14.0, 2.0)) * 0.55;
          float coreFill = smoothstep(0.86, 0.05, r) * 0.22;
          float runes = 0.72 + 0.28 * sin(ang * 12.0 - uTime * 1.4);
          float pulse = 0.88 + 0.12 * sin(uTime * 2.2 + r * 4.0);
          float edgeFade = smoothstep(1.0, 0.88, r);
          float alpha = (outer * runes + inner + coreFill) * pulse * edgeFade * uStrength;
          vec3 col = mix(uColor, vec3(1.0, 0.96, 0.86), outer * 0.42);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const haloGeo = new THREE.CircleGeometry(1.48, 48);
    haloGeo.rotateX(-Math.PI / 2);
    this.orderHalo = new THREE.Mesh(haloGeo, haloMat);
    this.orderHalo.name = 'stage_order_halo_glsl';
    this.orderHalo.visible = false;
    this.orderHalo.renderOrder = 1;
    this.group.add(this.orderHalo);

    // Subtle vertical GLSL Celestial Crown Halo hovering behind Sovereign Victor / Ascended heroes on Title & Menus
    this.sovereignHaloUniforms = {
      uTime: { value: 0 },
      uStrength: { value: 0 },
      uAscended: { value: 0 },
    };
    const sovMat = new THREE.ShaderMaterial({
      uniforms: this.sovereignHaloUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uStrength;
        uniform float uAscended;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          if (r > 1.0) discard;
          float ang = atan(p.y, p.x);
          // Gothic astrolabe rings with engraved filigree cadence
          float outerBevel = exp(-pow((r - 0.74) / 0.026, 2.0));
          float outerTrack = exp(-pow((r - 0.67) / 0.016, 2.0)) * (0.45 + 0.55 * smoothstep(-0.2, 0.6, sin(ang * 24.0 + uTime * 0.35)));
          float innerRing = exp(-pow((r - 0.52) / 0.018, 2.0)) * (0.62 + 0.38 * cos(ang * 16.0 - uTime * 0.45));
          // 8 primary pointed gothic sun-spears + 8 secondary alternating spires
          float spears = pow(max(0.0, 0.5 + 0.5 * cos(ang * 8.0 - uTime * 0.24)), 8.0) * smoothstep(0.48, 0.72, r) * smoothstep(0.98, 0.74, r);
          float spires = pow(max(0.0, 0.5 + 0.5 * cos(ang * 8.0 + 3.14159265 - uTime * 0.24)), 14.0) * smoothstep(0.54, 0.74, r) * smoothstep(0.90, 0.74, r) * 0.68;
          float softHalo = exp(-pow((r - 0.64) / 0.18, 2.0)) * 0.16;
          float edgeFade = smoothstep(1.0, 0.92, r);
          float alpha = (outerBevel + outerTrack * 0.72 + innerRing * 0.68 + spears * 0.92 + spires + softHalo) * edgeFade * uStrength;
          vec3 gold = vec3(1.0, 0.79, 0.35);
          vec3 coreWhite = vec3(1.0, 0.95, 0.80);
          vec3 asc = vec3(1.0, 0.38, 0.58);
          vec3 baseCol = mix(gold, mix(gold, asc, smoothstep(0.56, 0.88, r)), uAscended * 0.76);
          vec3 col = mix(baseCol, coreWhite, clamp(outerBevel * 0.45 + spears * 0.35, 0.0, 0.6));
          gl_FragColor = vec4(col * alpha, alpha);
        }
      `,
    });
    this.sovereignHalo = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 1.56), sovMat);
    this.sovereignHalo.name = 'stage_sovereign_crown_halo';
    this.sovereignHalo.visible = false;
    this.sovereignHalo.renderOrder = 2;
    this.group.add(this.sovereignHalo);

    scene.add(this.group);
  }

  /** Lights the staged hero's pedestal halo, armor rim & ambient embers with their active Sacred Relic Order (2pc/4pc). */
  setRelicOrder(accentHex: number | null, awakened4pc = false): void {
    this.relicOrderHex = accentHex;
    this.relicOrderAwakened = accentHex !== null && awakened4pc;
    if (accentHex !== null) {
      this.orderHaloUniforms.uColor.value.setHex(accentHex);
      this.emberMat.color.setHex(accentHex);
    } else if (this.standing) {
      this.emberMat.color.set(HERO_COLORS[this.standing.hero][1]);
    }
  }

  /** Illuminates a celestial vertical Crown Halo behind Sovereign Victor / Ascended heroes on the live menu stage. */
  setSovereignPrestige(sovereignVictor: boolean, ascensionRank = 0): void {
    this.sovereignVictor = sovereignVictor || ascensionRank > 0;
    this.ascensionTier = Math.max(0, Math.floor(ascensionRank));
  }

  /** Stands this hero on the stage. A hero changed to strikes a pose as they arrive; the first one just stands. */
  show(hero: HeroId, body: Body, pose = true): void {
    const key = `${hero}:${body}`;
    if (key === this.wanted) return;
    this.wanted = key;
    this.ready = this.build(hero, body).then((built) => {
      if (!built) return;
      if (this.wanted !== key) {
        built.biped.dispose();
        return;
      }
      const before = this.standing;
      this.standing = built;
      this.group.add(built.holder);
      if (this.relicOrderHex !== null) {
        this.emberMat.color.setHex(this.relicOrderHex);
      } else {
        this.emberMat.color.set(HERO_COLORS[hero][1]);
      }
      if (before) {
        this.group.remove(before.holder);
        before.biped.dispose();
        // Hero-switch choreography: micro-dolly spring, rim-light flare, ember swirl, and entrance flourish.
        this.dolly = 1;
        this.rimFlare = 1;
        this.swirlEnergy = 1;
        this.spinVel = 0;
        if (pose) built.biped.shot('victory', true, 1.15);
      } else {
        this.rimFlare = 0.55;
        this.swirlEnergy = 0.55;
      }
    });
  }

  /** Plays a rate-limited showcase flourish animation on the staged hero when previewing an ability slot. */
  flourish(slot: AbilitySlot | number): void {
    const s = this.standing;
    if (!s || this.lined) return;
    if (this.time - this.lastFlourish < 0.42) return;
    this.lastFlourish = this.time;
    s.biped.shot(flourishClip(s.hero, slot), true, 1.08);
    this.rimFlare = Math.max(this.rimFlare, 0.65);
    this.swirlEnergy = Math.max(this.swirlEnergy, 0.72);
  }

  /** Raises the hero's weapon in triumph, as a match is won. */
  cheer(): void {
    this.standing?.biped.shot('victory', true, 1);
  }

  /** The chosen hero, standing alone, strikes their own victory pose once, as they would in a line-up. */
  pose(): void {
    const s = this.standing;
    if (s) s.biped.emote(victoryPose(s.hero), 'once', 0.3);
  }

  /**
   * Puts these heroes on the stage in the chosen hero's place, the first at the point of the V, each striking
   * their victory pose in turn; or takes them away with null, and the chosen hero stands there again.
   */
  lineUp(posers: readonly Poser[] | null): void {
    const list = (posers ?? []).slice(0, LINE.length);
    const key = list.map((p) => `${p.hero}:${p.body}`).join(',');
    if (key === this.lineWanted) return;
    this.lineWanted = key;
    if (!key) {
      this.dropLine();
      return;
    }
    void Promise.all(list.map((p) => this.build(p.hero, p.body))).then((built) => {
      const posersBuilt = built.filter((b): b is Standing => b !== null);
      if (this.lineWanted !== key || !posersBuilt.length) {
        for (const b of posersBuilt) b.biped.dispose();
        return;
      }
      this.dropLine();
      this.lined = { posers: posersBuilt, feet: posersBuilt.map(() => new THREE.Vector3()), age: 0, struck: 0 };
      this.standLine();
      for (const b of posersBuilt) this.group.add(b.holder);
    });
  }

  /** True while a line-up stands on the stage. */
  get lining(): boolean {
    return this.lined !== null;
  }

  private dropLine(): void {
    if (!this.lined) return;
    for (const b of this.lined.posers) {
      this.group.remove(b.holder);
      b.biped.dispose();
    }
    this.lined = null;
  }

  /** Finds where each hero of the line-up stands on the spot, and the middle of them all. */
  private standLine(): void {
    const lined = this.lined;
    if (!lined) return;
    const from = this.lineFrom;
    // The camera's right, and the way away from it, along the ground.
    const rx = Math.cos(from), rz = -Math.sin(from);
    const bx = -Math.sin(from), bz = -Math.cos(from);
    this.middle.set(0, 0, 0);
    lined.feet.forEach((feet, i) => {
      const [right, back] = LINE[i]!;
      const x = this.linePoint.x + rx * right + bx * back, z = this.linePoint.z + rz * right + bz * back;
      feet.set(x, this.groundAt(x, z, this.linePoint.y), z);
      this.middle.add(feet);
    });
    this.middle.divideScalar(lined.feet.length);
  }

  private async build(hero: HeroId, body: Body): Promise<Standing | null> {
    try {
      const carry = CARRY[hero];
      const [file, clips, hands] = await Promise.all([loadFile(`heroes/${hero}/${body}.glb`), loadClips(), heroHands(hero, body)]);
      const biped = new Biped(file, clips, { light: false, holdRight: carry.holdRight, holdLeft: carry.holdLeft, hero, hands });
      const arm = async (hand: THREE.Object3D | undefined, item: string | undefined): Promise<void> => {
        if (hand && item) hand.add(await heldItem(`heroes/${hero}/${item}.glb`, 1, body));
      };
      await Promise.all([arm(biped.node('hand_r_attach'), carry.right), arm(biped.node('hand_l_attach'), carry.left)]);
      // A light of the hero's own colour on their edge, which lifts them off the world behind.
      biped.skin.setRim(HERO_COLORS[hero][1], BASE_RIM);
      const holder = new THREE.Group();
      holder.add(biped.root);
      await warmShaders(holder);
      return { key: `${hero}:${body}`, hero, biped, holder };
    } catch (error) {
      console.warn('The hero for the menu could not be loaded.', error);
      return null;
    }
  }

  /**
   * Puts the stage in a world, by that world's name. `groundAt` says how high the ground is under a point,
   * starting from a guess. A world with no spot of its own uses the yard's; `spot` stands the hero somewhere else.
   */
  place(world: string, groundAt: (x: number, z: number, near: number) => number, spot?: StageSpot): void {
    if (world === this.placedIn && !spot) return;
    this.placedIn = world;
    this.groundAt = groundAt;
    this.spot = spot ?? STAGES[world] ?? STAGES.yard!;
    const [x, y, z] = this.spot.at;
    this.feet.set(x, groundAt(x, z, y), z);
    const line = this.spot.line ?? this.spot;
    const [lx, ly, lz] = line.at;
    this.linePoint.set(lx, groundAt(lx, lz, ly), lz);
    this.lineFrom = line.from;
    this.standLine();
  }

  /** Turns the hero by a drag across the screen, in radians, injecting silky angular inertia. */
  turn(by: number): void {
    this.spin = Math.max(-2.6, Math.min(2.6, this.spin + by));
    this.spinVel = Math.max(-10, Math.min(10, by * 26));
  }

  /**
   * Shows or hides the stage. Shown, it moves the hero on by `dt` and stands `camera` where it frames them,
   * `across` of the way over a screen `aspect` times as wide as it is tall. Returns the upright field of view
   * the camera should have, or null when hidden.
   */
  update(shown: boolean, dt: number, camera: THREE.Camera, aspect: number, across: number, dragging: boolean): number | null {
    const lined = this.lined;
    this.group.visible = shown && (this.standing !== null || lined !== null);
    if (!shown) return null;
    this.time += dt;
    this.across += (across - this.across) * Math.min(1, dt * 5);
    const spun = stepSpin(this.spin, this.spinVel, dt, dragging);
    this.spin = spun.spin;
    this.spinVel = spun.spinVel;
    if (this.dolly > 0) this.dolly = Math.max(0, this.dolly - dt * 1.9);
    if (this.rimFlare > 0) this.rimFlare = Math.max(0, this.rimFlare - dt * 1.65);
    if (this.swirlEnergy > 0) this.swirlEnergy = Math.max(0, this.swirlEnergy - dt * 0.95);

    const spot = this.spot;
    // The camera breathes a little, so the picture is never quite still.
    const sway = Math.sin(this.time * 0.37) * 0.035;
    this.wide += ((lined ? 1 : 0) - this.wide) * Math.min(1, dt * 2.2);
    if (this.wide < 0.002) this.wide = 0;
    if (this.standing) {
      const { holder, biped, hero } = this.standing;
      holder.visible = !lined;
      holder.position.copy(this.feet);
      holder.rotation.y = spot.from + TURN + this.spin;
      const rimCol = this.relicOrderHex !== null ? this.relicOrderHex : HERO_COLORS[hero][1];
      const orderBoost = this.relicOrderHex !== null ? (this.relicOrderAwakened ? 0.34 : 0.16) : 0;
      biped.skin.setRim(rimCol, BASE_RIM + orderBoost + this.rimFlare * this.rimFlare * 0.85);
      // On show: the hero looks about now and then, and at times at whoever is looking at them.
      biped.onShow(true, camera.position);
      // Feet on level ground where the hero stands, so the weight can go from one leg to the other.
      biped.standOn(LEVEL, true);
      if (!lined) biped.update(dt);
    }

    // Feathered Sacred Relic Order pedestal halo beneath solo staged hero
    const showOrderHalo = !lined && this.standing !== null && this.relicOrderHex !== null;
    this.orderHalo.visible = showOrderHalo;
    if (showOrderHalo) {
      this.orderHalo.position.set(this.feet.x, this.feet.y + 0.032, this.feet.z);
      this.orderHaloUniforms.uTime.value = this.time;
      this.orderHaloUniforms.uStrength.value = this.relicOrderAwakened ? 0.82 : 0.48;
      const haloScale = this.relicOrderAwakened ? 1.06 + Math.sin(this.time * 2.0) * 0.03 : 0.92;
      this.orderHalo.scale.set(haloScale, 1, haloScale);
    }

    // Subtle Celestial Crown Halo visibility (positioned along live camera-to-hero ray after frameHero below)
    const showSovHalo = !lined && this.standing !== null && this.sovereignVictor;
    this.sovereignHalo.visible = showSovHalo;
    if (showSovHalo) {
      this.sovereignHaloUniforms.uTime.value = this.time;
      this.sovereignHaloUniforms.uStrength.value = this.ascensionTier > 0 ? 0.42 : 0.28;
      this.sovereignHaloUniforms.uAscended.value = this.ascensionTier > 0 ? 1 : 0;
    }

    // Update pooled ember swirl around the featured hero (hidden during V-lineup; subtle steady shimmer when Relic Order active).
    const ambientOrderSwirl = this.relicOrderHex !== null ? (this.relicOrderAwakened ? 0.46 : 0.24) : 0;
    const effectiveSwirl = Math.max(this.swirlEnergy, ambientOrderSwirl);
    const showEmbers = !lined && this.standing !== null && effectiveSwirl > 0.01;
    this.embers.visible = showEmbers;
    if (showEmbers) {
      const posAttr = this.embers.geometry.getAttribute('position') as THREE.BufferAttribute;
      const e = effectiveSwirl;
      for (let i = 0; i < EMBER_COUNT; i++) {
        const p = this.emberPhase[i]!;
        const rise = ((this.time * 0.26) + (1 - e) * 0.65 + (i / EMBER_COUNT)) % 1;
        const angle = p + this.time * (1.5 + (i % 4) * 0.28) + rise * 2.0;
        const radius = 0.58 + Math.sin(rise * Math.PI) * 0.46 + (i % 3) * 0.12;
        this.emberPos[i * 3] = this.feet.x + Math.cos(angle) * radius;
        this.emberPos[i * 3 + 1] = this.feet.y + 0.12 + rise * 2.15;
        this.emberPos[i * 3 + 2] = this.feet.z + Math.sin(angle) * radius;
      }
      posAttr.needsUpdate = true;
      this.emberMat.opacity = Math.min(0.85, e * 1.15);
    }

    if (lined) {
      lined.age += dt;
      // Each strikes their pose in turn, from the point of the V outwards, and holds it.
      while (lined.struck < lined.posers.length && lined.age >= STRIKE.first + lined.struck * STRIKE.each) {
        const poser = lined.posers[lined.struck]!;
        poser.biped.emote(victoryPose(poser.hero), 'hold', 0.3);
        lined.struck++;
      }
      lined.posers.forEach((poser, i) => {
        const feet = lined.feet[i]!;
        poser.holder.position.copy(feet);
        // Each turns to the camera, the one at the point three-quarters on as the chosen hero stands.
        poser.holder.rotation.y = Math.atan2(this.shot.eye.x - feet.x, this.shot.eye.z - feet.z) + (i === 0 ? TURN * 0.6 : 0) + (i === 0 ? this.spin : 0);
        poser.biped.update(dt);
      });
    }

    // Unlit emissive victory ground spotlight beneath the winning V-lineup.
    const w = this.wide * this.wide * (3 - 2 * this.wide);
    this.victoryGlow.visible = lined !== null && w > 0.02;
    if (this.victoryGlow.visible) {
      this.victoryGlow.position.set(this.middle.x, this.middle.y + 0.03, this.middle.z);
      const pulse = 1 + Math.sin(this.time * 1.6) * 0.04;
      this.victoryGlow.scale.set(pulse, 1, pulse);
      this.victoryGlowMat.opacity = 0.56 * w;
    }

    // The camera stands back from the one hero to the middle of the line-up, far enough to fit them all in the
    // room right of the summary, and nearer with its view opened wider where something stands behind it.
    const framing = this.framing;
    let target: Vec = this.feet;
    if (lined) {
      let reach = 0;
      for (let i = 0; i < lined.posers.length; i++) reach = Math.max(reach, Math.abs(LINE[i]![0]));
      const halfSpan = reach + 0.75;
      const room = Math.max(0.12, 1 - this.across) * 0.92;
      let fit = lineFit(halfSpan, this.across, room, aspect);
      const free = this.sight?.(
        { x: this.middle.x, y: this.middle.y + LINE_FRAMING.eye, z: this.middle.z },
        { x: Math.sin(this.lineFrom), y: 0, z: Math.cos(this.lineFrom) },
        fit.distance + 0.6,
      );
      if (free != null && free - 0.6 < fit.distance) fit = lineFitNear(halfSpan, this.across, room, aspect, Math.max(LINE_FRAMING.closest, free - 0.6));
      this.lineFar = fit.distance;
      this.lineFov = fit.fov;
      this.lineAcross = fit.across;
    }
    const dollyPull = (1 - w) * Math.sin(this.dolly * Math.PI) * -0.34;
    framing.distance = FRAMING.distance + dollyPull + (this.lineFar - FRAMING.distance) * w;
    framing.eye = FRAMING.eye + (LINE_FRAMING.eye - FRAMING.eye) * w;
    framing.aim = FRAMING.aim + (LINE_FRAMING.aim - FRAMING.aim) * w;
    framing.fov = FRAMING.fov + (this.lineFov - FRAMING.fov) * w;
    if (w > 0) target = this.lerped.lerpVectors(this.feet, this.middle, w);
    const from = spot.from + (this.lineFrom - spot.from) * w;
    frameHero(target, from + sway, aspect, this.across + (this.lineAcross - this.across) * w, this.shot, framing);
    if (showSovHalo) {
      const hdx = this.feet.x - this.shot.eye.x;
      const hdz = this.feet.z - this.shot.eye.z;
      const hLen = Math.max(0.01, Math.hypot(hdx, hdz));
      this.sovereignHalo.position.set(
        this.feet.x + (hdx / hLen) * 0.38,
        this.feet.y + 1.38 + Math.sin(this.time * 1.1) * 0.025,
        this.feet.z + (hdz / hLen) * 0.38,
      );
      this.sovereignHalo.rotation.set(0, Math.atan2(-hdx, -hdz), 0);
    }
    camera.position.copy(this.shot.eye);
    camera.position.y += Math.sin(this.time * 0.29 + 1.3) * 0.025;
    this.euler.set(this.shot.pitch, this.shot.yaw, 0);
    camera.quaternion.setFromEuler(this.euler);
    camera.updateMatrixWorld();
    return framing.fov;
  }
}
