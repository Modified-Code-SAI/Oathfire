// Spell effects. The art rule: bold, simple shapes, and one dominant colour per
// ability, so you can always tell what hit you. Fire is orange, frost is cyan.
// They sit in a world of photographed stone under a low sun, so what is solid is lit
// like the world (ice is clear, faceted crystal), what is smoke is soft, and what is
// drawn on the ground is a ring of light and not a flat disc.

import * as THREE from 'three';
import type { Ground as FootGround } from '../audio/ground';
import type { WorldView } from '../world';
import type { Projectile } from '../../sim/types';
import type { V3 } from '../../sim/vec';
import { drawnAt } from '../num';
import { BILLOW_FRAG, BILLOW_VERT, type BillowLook, billowBlend, billowMap } from './billow';
import { blobGeo } from './geo';
import { crystalGeo, iceMaterial } from './ice';
import { blastMaterial, boltMaterial } from './lightShapes';
import { glowMap } from './viewmodel';
import { SUN_DIR } from './yard';
import { FOE_FX, FOE_GLOW } from '../teamColors';
import { rng } from '../rng';
import type { DecalKind, Decals } from './decals';
import { RibbonTrail } from './ribbon';
import { ShardParticles, StreakParticles } from './streaks';
import {
  ZONE_STYLE,
  createShockTorusGeo,
  energyBeamMaterial,
  shockRingMaterial,
  tickVfx,
  zoneSurfaceMaterial,
} from './vfxShaders';

export const canvasMap = (size: number, draw: (g: CanvasRenderingContext2D, mid: number) => void): THREE.CanvasTexture => {
  if (typeof document === 'undefined') return new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1) as unknown as THREE.CanvasTexture;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size / 2);
  const texture = new THREE.CanvasTexture(c);
  texture.anisotropy = 8;
  return texture;
};

let sigilTexture: THREE.Texture | null = null;
/** A circle of power drawn on the ground in light: a bright rim, measured marks, and finer rings within. */
export const sigilMap = (): THREE.Texture =>
  (sigilTexture ??= canvasMap(512, (g, mid) => {
    const glow = g.createRadialGradient(mid, mid, 0, mid, mid, mid);
    glow.addColorStop(0, 'rgba(255,255,255,0)');
    glow.addColorStop(0.82, 'rgba(255,255,255,0)');
    glow.addColorStop(0.95, 'rgba(255,255,255,0.14)');
    glow.addColorStop(0.975, 'rgba(255,255,255,0.6)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, mid * 2, mid * 2);
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    for (const [r, w] of [[0.975, 6], [0.8, 2], [0.56, 1.5], [0.52, 1.5]] as const) {
      g.lineWidth = w;
      g.beginPath();
      g.arc(mid, mid, mid * r, 0, Math.PI * 2);
      g.stroke();
    }
    // Marks between the two outer rings: every third one long.
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2, long = i % 3 === 0;
      g.lineWidth = long ? 4 : 2;
      g.beginPath();
      g.moveTo(mid + Math.cos(a) * mid * (long ? 0.8 : 0.87), mid + Math.sin(a) * mid * (long ? 0.8 : 0.87));
      g.lineTo(mid + Math.cos(a) * mid * 0.975, mid + Math.sin(a) * mid * 0.975);
      g.stroke();
    }
    // Four darts pointing in from the inner ring, in outline so the ground shows through them.
    g.fillStyle = 'rgba(255,255,255,0.14)';
    g.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const at = (r: number, turn: number): [number, number] => [mid + Math.cos(a + turn) * mid * r, mid + Math.sin(a + turn) * mid * r];
      g.beginPath();
      g.moveTo(...at(0.52, -0.065));
      g.lineTo(...at(0.34, 0));
      g.lineTo(...at(0.52, 0.065));
      g.fill();
      g.stroke();
    }
  }));

let shockTexture: THREE.Texture | null = null;
/** A shockwave seen from above: a sharp leading edge with heat trailing off behind it. */
export const shockMap = (): THREE.Texture =>
  (shockTexture ??= canvasMap(256, (g, mid) => {
    const wave = g.createRadialGradient(mid, mid, 0, mid, mid, mid);
    wave.addColorStop(0, 'rgba(255,255,255,0)');
    wave.addColorStop(0.62, 'rgba(255,255,255,0)');
    wave.addColorStop(0.86, 'rgba(255,255,255,0.42)');
    wave.addColorStop(0.95, 'rgba(255,255,255,1)');
    wave.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = wave;
    g.fillRect(0, 0, mid * 2, mid * 2);
  }));

let crustTexture: THREE.Texture | null = null;
/** The glow of a burning rock: a dark crust split by bright veins. */
const crustMap = (): THREE.Texture =>
  (crustTexture ??= canvasMap(256, (g, mid) => {
    const size = mid * 2;
    g.fillStyle = 'rgb(46,12,3)';
    g.fillRect(0, 0, size, size);
    const random = rng(7);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const veins: [number, number][][] = [];
    for (let i = 0; i < 22; i++) {
      let x = random() * size, y = random() * size, turn = random() * Math.PI * 2;
      const vein: [number, number][] = [[x, y]];
      for (let k = 0; k < 6; k++) {
        turn += (random() - 0.5) * 1.9;
        x += Math.cos(turn) * size * 0.07;
        y += Math.sin(turn) * size * 0.07;
        vein.push([x, y]);
      }
      veins.push(vein);
    }
    // A wide dull glow under each vein, then its bright heart.
    for (const [style, width] of [['rgba(255,84,18,0.55)', 11], ['rgb(255,206,120)', 3.2]] as const) {
      g.strokeStyle = style;
      g.lineWidth = width;
      for (const vein of veins) {
        g.beginPath();
        vein.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.stroke();
      }
    }
  }));

let heatTexture: THREE.Texture | null = null;
/** A pool of heat on the ground: faint in the middle and strongest toward its edge. */
export const heatMap = (): THREE.Texture =>
  (heatTexture ??= canvasMap(256, (g, mid) => {
    const heat = g.createRadialGradient(mid, mid, 0, mid, mid, mid);
    heat.addColorStop(0, 'rgba(255,255,255,0.05)');
    heat.addColorStop(0.6, 'rgba(255,255,255,0.12)');
    heat.addColorStop(0.86, 'rgba(255,255,255,0.34)');
    heat.addColorStop(0.95, 'rgba(255,255,255,0.9)');
    heat.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = heat;
    g.fillRect(0, 0, mid * 2, mid * 2);
  }));

/** The outline of one lick of flame: rooted at (`x`, `y`), `long` high, its tip leaning `lean` to one side. */
const lickPath = (g: CanvasRenderingContext2D, x: number, y: number, wide: number, long: number, lean: number): void => {
  g.beginPath();
  g.moveTo(x - wide / 2, y);
  // Up one side to the tip and down the other, with a belly a third of the way up.
  g.bezierCurveTo(x - wide * 0.75, y - long * 0.35, x + lean * 0.2 - wide * 0.3, y - long * 0.7, x + lean, y - long);
  g.bezierCurveTo(x + lean * 0.6 + wide * 0.35, y - long * 0.6, x + wide * 0.75, y - long * 0.3, x + wide / 2, y);
  g.quadraticCurveTo(x, y + wide * 0.5, x - wide / 2, y);
};

/** The colours of holy fire up one lick, from root to tip, as the screen shows them: `[place, red, green, blue, strength]`. */
type Flame = ReadonlyArray<readonly [number, number, number, number, number]>;
const HOLY_BODY: Flame = [[0, 255, 176, 52, 0], [0.12, 255, 176, 52, 0.5], [0.5, 246, 140, 34, 0.42], [0.82, 226, 104, 18, 0.22], [1, 206, 84, 10, 0]];
const HOLY_LICK: Flame = [[0, 255, 222, 120, 0], [0.1, 255, 222, 120, 0.95], [0.42, 255, 190, 62, 0.9], [0.78, 242, 136, 30, 0.55], [1, 214, 96, 14, 0]];
const HOLY_HEART: Flame = [[0, 255, 246, 200, 0], [0.1, 255, 246, 200, 0.95], [0.5, 255, 224, 130, 0.8], [0.85, 255, 190, 70, 0.3], [1, 250, 160, 40, 0]];

const lick = (g: CanvasRenderingContext2D, x: number, y: number, wide: number, long: number, lean: number, flame: Flame): void => {
  const shade = g.createLinearGradient(x, y, x + lean, y - long);
  for (const [at, red, green, blue, strength] of flame) shade.addColorStop(at, `rgba(${red},${green},${blue},${strength})`);
  g.fillStyle = shade;
  lickPath(g, x, y, wide, long, lean);
  g.fill();
};

const holyFire: THREE.Texture[] = [];
/**
 * Holy fire: flame in its own colours, pale gold at the root and amber at the tip. Each picture runs off one
 * edge and on at the other, so it can be laid end to end and slid upward for ever, which is how the fire
 * climbs. There are two: the body of a fire, wide soft flames with brighter licks over them, and its pale heart.
 */
export const holyFireMap = (heart = false): THREE.Texture => {
  const at = heart ? 1 : 0;
  let texture = holyFire[at];
  if (texture) return texture;
  texture = canvasMap(512, (g, mid) => {
    const size = mid * 2;
    const random = rng(heart ? 23 : 11);
    const strew = (count: number, wide: [number, number], long: [number, number], flame: Flame): void => {
      for (let i = 0; i < count; i++) {
        const x = random() * size, y = random() * size;
        const w = size * (wide[0] + random() * (wide[1] - wide[0])), l = size * (long[0] + random() * (long[1] - long[0]));
        const lean = (random() - 0.5) * w * 2.4;
        for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) lick(g, x + dx, y + dy, w, l, lean, flame);
      }
    };
    if (heart) {
      strew(30, [0.03, 0.07], [0.2, 0.42], HOLY_HEART);
    } else {
      strew(16, [0.2, 0.34], [0.5, 0.85], HOLY_BODY);
      strew(26, [0.07, 0.15], [0.3, 0.62], HOLY_LICK);
      strew(12, [0.03, 0.06], [0.18, 0.36], HOLY_HEART);
    }
  });
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  holyFire[at] = texture;
  return texture;
};

// ------------------------------------------------------------- particles

const PARTICLE_VERT = /* glsl */ `
attribute float size;
attribute vec4 tint;
uniform float pixelsPerMetre;
varying vec4 vTint;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(size * pixelsPerMetre / max(-mv.z, 0.05), 0.0, 420.0);
  vTint = vec4(tint.rgb, tint.a * smoothstep(0.18, 0.65, -mv.z));
}
`;
const PARTICLE_FRAG = /* glsl */ `
uniform float softness;
varying vec4 vTint;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p);
  float a = smoothstep(0.5, 0.5 - softness, d);
  if (a * vTint.a < 0.004) discard;
  // Crisp HDR hot center for soft glowing motes/embers so they shimmer softly into bloom.
  float hot = smoothstep(0.32, 0.48, softness) * exp(-d * d * 24.0);
  vec3 col = vTint.rgb + vec3(0.45, 0.42, 0.36) * hot;
  gl_FragColor = vec4(col, vTint.a * a);
}
`;
/** For particles that are each a picture, standing upright on the screen: a lick of flame. */
const PICTURE_FRAG = /* glsl */ `
uniform sampler2D map;
varying vec4 vTint;
void main() {
  float a = texture2D(map, vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y)).a * vTint.a;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vTint.rgb, a);
}
`;

export interface ParticleSpec {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  size: [number, number];
  color: [number, number, number];
  colorEnd?: [number, number, number];
  gravity?: number;
  drag?: number;
  alpha?: number;
}

export class Particles {
  readonly points: THREE.Points;
  private readonly max: number;
  private readonly pos: Float32Array;
  private readonly tint: Float32Array;
  private readonly size: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly sizes: Float32Array;
  private readonly colors: Float32Array;
  private readonly physics: Float32Array;
  /** How far through its life each is, 0 to 1, for those drawn as lumpy puffs (`billow`). */
  private readonly age: Float32Array | null;
  private cursor = 0;
  readonly material: THREE.ShaderMaterial;

  /**
   * With a `map`, every particle is that picture, upright on the screen and tinted, in place of a round dot.
   * With a `billow` look, every one is a lumpy puff of smoke or flame that frays as it ages (billow.ts).
   */
  constructor(max: number, additive: boolean, softness = additive ? 0.5 : 0.12, map: THREE.Texture | null = null, billow: BillowLook | null = null) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.tint = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.sizes = new Float32Array(max * 2);
    this.colors = new Float32Array(max * 7);
    this.physics = new Float32Array(max * 2);
    this.age = billow ? new Float32Array(max) : null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('tint', new THREE.BufferAttribute(this.tint, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    if (this.age) {
      // Each place in the pool has its own lie of lumps and its own turn, whoever is drawn in it.
      const seed = new Float32Array(max * 3);
      const random = rng(4211 + max);
      for (let i = 0; i < seed.length; i++) seed[i] = random();
      geo.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
      geo.setAttribute('age', new THREE.BufferAttribute(this.age, 1).setUsage(THREE.DynamicDrawUsage));
    }
    this.material = new THREE.ShaderMaterial({
      vertexShader: billow ? BILLOW_VERT(billow) : PARTICLE_VERT,
      fragmentShader: billow ? BILLOW_FRAG(billow) : map ? PICTURE_FRAG : PARTICLE_FRAG,
      uniforms: {
        pixelsPerMetre: { value: 800 },
        softness: { value: softness },
        map: { value: map },
        ...(billow ? { billowMap: { value: billowMap() }, sunWay: { value: SUN_DIR } } : {}),
      },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      ...(billow && !additive ? billowBlend(billow) : {}),
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 20 : 10;
  }

  spawn(s: ParticleSpec): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    this.pos.set([s.pos.x, s.pos.y, s.pos.z], i * 3);
    this.vel.set([s.vel.x, s.vel.y, s.vel.z], i * 3);
    this.life[i] = this.maxLife[i] = s.life;
    this.sizes.set(s.size, i * 2);
    const end = s.colorEnd ?? s.color;
    this.colors.set([s.color[0], s.color[1], s.color[2], end[0], end[1], end[2], s.alpha ?? 1], i * 7);
    this.physics.set([s.gravity ?? 0, s.drag ?? 0], i * 2);
  }

  update(dt: number): void {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i]! <= 0) {
        this.size[i] = 0;
        continue;
      }
      this.life[i]! -= dt;
      const t = 1 - Math.max(0, this.life[i]!) / this.maxLife[i]!;
      const drag = Math.max(0, 1 - this.physics[i * 2 + 1]! * dt);
      this.vel[i * 3]! *= drag;
      this.vel[i * 3 + 1]! = this.vel[i * 3 + 1]! * drag - this.physics[i * 2]! * dt;
      this.vel[i * 3 + 2]! *= drag;
      this.pos[i * 3]! += this.vel[i * 3]! * dt;
      this.pos[i * 3 + 1]! += this.vel[i * 3 + 1]! * dt;
      this.pos[i * 3 + 2]! += this.vel[i * 3 + 2]! * dt;
      this.size[i] = this.sizes[i * 2]! + (this.sizes[i * 2 + 1]! - this.sizes[i * 2]!) * t;
      const c = i * 7;
      this.tint[i * 4] = this.colors[c]! + (this.colors[c + 3]! - this.colors[c]!) * t;
      this.tint[i * 4 + 1] = this.colors[c + 1]! + (this.colors[c + 4]! - this.colors[c + 1]!) * t;
      this.tint[i * 4 + 2] = this.colors[c + 2]! + (this.colors[c + 5]! - this.colors[c + 2]!) * t;
      // Hold, then fade over the last 40% of life.
      this.tint[i * 4 + 3] = this.colors[c + 6]! * Math.min(1, (1 - t) / 0.4);
      if (this.age) this.age[i] = t;
    }
    const g = this.points.geometry;
    g.getAttribute('position').needsUpdate = true;
    g.getAttribute('tint').needsUpdate = true;
    g.getAttribute('size').needsUpdate = true;
    if (this.age) g.getAttribute('age').needsUpdate = true;
  }
}

// ------------------------------------------------------------- palettes

export type RGB = [number, number, number];

/**
 * One ability colour, in two forms. `hot / mid / cool` are for things that
 * glow and add light to what is behind them (sparks, halos). `paint*` are for
 * solid shapes (rings, beams, fireballs), which have to stay bold and
 * saturated against a bright daytime scene. All values are linear light.
 */
export interface Palette {
  hot: RGB;
  mid: RGB;
  cool: RGB;
  paintHot: RGB;
  paintMid: RGB;
  paintCool: RGB;
  light: number;
}
/** The dust a foot kicks up from each kind of ground: how much, and its colour in the low sun. */
export const FOOT_DUST: Readonly<Record<FootGround, { amount: number; color: [number, number, number] }>> = {
  earth: { amount: 1, color: [0.62, 0.52, 0.4] },
  stone: { amount: 0.55, color: [0.66, 0.62, 0.55] },
  hay: { amount: 0.8, color: [0.8, 0.7, 0.46] },
  grass: { amount: 0.25, color: [0.56, 0.52, 0.4] },
  wood: { amount: 0.2, color: [0.6, 0.55, 0.47] },
};

/** A splash's colours: its drops, its white water and spray, and the rings that run out over the water. */
const SPLASH = { drop: [0.74, 0.8, 0.8] as RGB, white: [0.92, 0.95, 0.94] as RGB, ring: [0.85, 0.92, 0.92] as RGB };

export const FIRE: Palette = {
  hot: [1.6, 0.75, 0.16], mid: [1.3, 0.3, 0.03], cool: [0.6, 0.06, 0.01],
  paintHot: [1.0, 0.72, 0.2], paintMid: [1.0, 0.27, 0.02], paintCool: [0.72, 0.08, 0.01],
  light: 0xff8a3c,
};
export const FROST: Palette = {
  hot: [0.7, 1.3, 1.7], mid: [0.1, 0.6, 1.4], cool: [0.03, 0.2, 0.8],
  paintHot: [0.82, 0.96, 1.0], paintMid: [0.25, 0.72, 1.0], paintCool: [0.06, 0.32, 0.85],
  light: 0x6fd0ff,
};
/** A tongue of fire: yellow at its heart, orange, red at its tip (as the flames of the world's fires are). */
export const TONGUE_HEART: [number, number, number] = [1.0, 0.82, 0.3];
export const TONGUE: [number, number, number] = [1.0, 0.5, 0.07];
export const TONGUE_TIP: [number, number, number] = [0.86, 0.14, 0.01];
export const SMOKE: [number, number, number] = [0.2, 0.17, 0.16];
export const SMOKE_END: [number, number, number] = [0.5, 0.46, 0.43];

interface Transient {
  /** Returns false when finished. */
  update(dt: number): boolean;
  dispose(): void;
}

interface BoltView {
  group: THREE.Group;
  ribbon: RibbonTrail;
  /** Where the true bolt started (the eye) and the way it flies. */
  origin: THREE.Vector3;
  dir: THREE.Vector3;
  /** How far along that line the staff tip is, and how far to its side. */
  lead: number;
  side: THREE.Vector3;
  age: number;
  last: THREE.Vector3;
}

export const UP = new THREE.Vector3(0, 1, 0);

/** The height of the ground under a point, given a height to look near. */
export type Ground = (x: number, z: number, near: number) => number;

const SHEET_RINGS = [0.12, 0.26, 0.4, 0.52, 0.64, 0.75, 0.84, 0.91, 0.96, 1];
const SHEET_SPOKES = 40;
const SHEET_CORNERS = 1 + SHEET_RINGS.length * SHEET_SPOKES;
/** A drop taller than this between two corners of the sheet is a step, not a slope. */
const SHEET_STEP = 0.35;
/** A drop lower than this is not worth telling apart. */
const SHEET_EVEN = 0.08;

/**
 * A round sheet that lies on the ground whatever its shape, so a mark drawn on it follows
 * steps and slopes and never hangs in the air where the ground drops away. Its picture can
 * turn, and can grow from the middle, without the sheet itself moving.
 */
export class GroundSheet {
  readonly mesh: THREE.Mesh;
  private readonly position: THREE.BufferAttribute;
  private readonly uv: THREE.BufferAttribute;
  private radius = 1;
  /** Where each corner would sit on flat ground (x, z from the middle), and the ground height found there. */
  private readonly flat = new Float32Array(SHEET_CORNERS * 2);
  private readonly height = new Float32Array(SHEET_CORNERS);

  constructor(material: THREE.Material) {
    this.position = new THREE.BufferAttribute(new Float32Array(SHEET_CORNERS * 3), 3);
    this.uv = new THREE.BufferAttribute(new Float32Array(SHEET_CORNERS * 2), 2);
    const index: number[] = [];
    for (let j = 0; j < SHEET_SPOKES; j++) index.push(0, 1 + ((j + 1) % SHEET_SPOKES), 1 + j);
    for (let i = 0; i < SHEET_RINGS.length - 1; i++) {
      for (let j = 0; j < SHEET_SPOKES; j++) {
        const a = 1 + i * SHEET_SPOKES + j, b = 1 + i * SHEET_SPOKES + ((j + 1) % SHEET_SPOKES);
        index.push(a, b, a + SHEET_SPOKES, b, b + SHEET_SPOKES, a + SHEET_SPOKES);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', this.position);
    geo.setAttribute('uv', this.uv);
    geo.setIndex(index);
    geo.userData.own = true;
    this.mesh = new THREE.Mesh(geo, material);
    // Its corners move, and it is only ever made where it is in view.
    this.mesh.frustumCulled = false;
    let k = 1;
    for (const r of SHEET_RINGS) {
      for (let j = 0; j < SHEET_SPOKES; j++, k++) {
        const a = (j / SHEET_SPOKES) * Math.PI * 2;
        this.flat[k * 2] = Math.cos(a) * r;
        this.flat[k * 2 + 1] = Math.sin(a) * r;
      }
    }
  }

  /** Lays the sheet over the ground around a point. */
  drape(centre: THREE.Vector3, radius: number, ground: Ground, lift = 0.07): void {
    const { flat, height, position: at } = this;
    // The sheet follows a slope, a step or the top of a crate. Anything taller it runs straight through:
    // climbing a stack of crates or a wall, it would stand up off the ground like a tent.
    const groundAt = (x: number, z: number): number => {
      const rise = ground(centre.x + x * radius, centre.z + z * radius, centre.y) - centre.y;
      return Math.abs(rise) > 1.3 ? 0 : rise;
    };
    // Corners are kept relative to the middle, so the sheet is sorted among other see-through things by where it is.
    this.mesh.position.copy(centre);
    this.radius = radius;
    for (let k = 0; k < SHEET_CORNERS; k++) height[k] = groundAt(flat[k * 2]!, flat[k * 2 + 1]!);
    at.setXYZ(0, 0, height[0]! + lift, 0);
    for (let i = 0, k = 1; i < SHEET_RINGS.length; i++) {
      for (let j = 0; j < SHEET_SPOKES; j++, k++) {
        let x = flat[k * 2]!, z = flat[k * 2 + 1]!;
        const level = height[k]!;
        // A corner beside a step, above it or below, is slid up to the step's edge, so the sheet
        // runs down the step's face in place of slanting across the gap between the two corners.
        // Beside two steps it is slid to each in turn, and ends at the corner where they meet.
        // Its neighbours are every corner it shares a triangle with: along its ring, along its
        // spoke, and across the slant that splits each four-sided patch in two.
        const row = 1 + i * SHEET_SPOKES;
        const next = (j + 1) % SHEET_SPOKES, last = (j + SHEET_SPOKES - 1) % SHEET_SPOKES;
        const around = [row + next, row + last];
        if (i > 0) around.push(k - SHEET_SPOKES, row - SHEET_SPOKES + next);
        else around.push(0);
        if (i < SHEET_RINGS.length - 1) around.push(k + SHEET_SPOKES, row + SHEET_SPOKES + last);
        let moved = false;
        for (const n of around) {
          const drop = Math.abs(height[n]! - level);
          if (drop < SHEET_EVEN) continue;
          const tx = flat[n * 2]! - x, tz = flat[n * 2 + 1]! - z;
          // A low drop may be a slope or a low step, such as the side of a ramp near its foot.
          // On a slope the ground half way across is half way up; at a step it is not.
          if (drop <= SHEET_STEP && Math.abs(groundAt(x + tx / 2, z + tz / 2) - (level + height[n]!) / 2) < drop * 0.3) continue;
          // Find how far toward the other corner the ground stays at this corner's level.
          const edge = Math.min(drop, SHEET_STEP) / 2;
          let near = 0, far = 1;
          for (let step = 0; step < 4; step++) {
            const mid = (near + far) / 2;
            if (Math.abs(groundAt(x + tx * mid, z + tz * mid) - level) > edge) far = mid;
            else near = mid;
          }
          x += tx * near;
          z += tz * near;
          moved = moved || near > 0;
        }
        at.setXYZ(k, x * radius, (moved ? groundAt(x, z) : level) + lift, z * radius);
      }
    }
    at.needsUpdate = true;
    this.picture();
  }

  /** Takes the shape of another sheet that is already lying on the ground. */
  like(other: GroundSheet): void {
    (this.position.array as Float32Array).set(other.position.array as Float32Array);
    this.position.needsUpdate = true;
    this.mesh.position.copy(other.mesh.position);
    this.radius = other.radius;
    this.picture();
  }

  /** Sets how far the picture has grown from the middle (1 fills the sheet) and how far it has turned. */
  picture(grow = 1, turn = 0): void {
    // The picture is laid straight down onto the sheet, so it keeps its shape wherever the corners are.
    const at = this.position, uv = this.uv;
    const scale = 0.5 / (this.radius * Math.max(grow, 0.001));
    const cos = Math.cos(turn) * scale, sin = Math.sin(turn) * scale;
    for (let k = 0; k < SHEET_CORNERS; k++) {
      const x = at.getX(k), z = at.getZ(k);
      uv.setXY(k, 0.5 + x * cos - z * sin, 0.5 + x * sin + z * cos);
    }
    uv.needsUpdate = true;
  }

  get material(): THREE.MeshBasicMaterial {
    return this.mesh.material as THREE.MeshBasicMaterial;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

export const tv = (v: V3): THREE.Vector3 => new THREE.Vector3(v.x, v.y, v.z);

/**
 * The path of a Starfall Ride: up and over, from where she stood to where she comes down. `t` runs
 * from 0 to 1. The fireball others see and the rider's own view both follow it, so they agree.
 */
export const ridePath = (from: V3, to: V3, t: number, out: THREE.Vector3): THREE.Vector3 => {
  const along = t * t * (3 - 2 * t);
  const peak = 7 + Math.hypot(to.x - from.x, to.z - from.z) * 0.22;
  return out.set(from.x + (to.x - from.x) * along, from.y + (to.y - from.y) * along + Math.sin(Math.PI * t) * peak, from.z + (to.z - from.z) * along);
};

/** No lights: what effects whose lights are lent to a replay look after meanwhile. */
const NO_LIGHTS: readonly { light: THREE.PointLight; life: number; maxLife: number; peak: number; holder: number; hold: number }[] = [];

export class Effects {
  readonly glow = new Particles(2600, true);
  /** Solid scraps: straw, cloth, chips of rock. */
  readonly paint = new Particles(900, false, 0.2);
  /** Velocity-stretched glowing sparks, lightning crackles, rain drops, and razor dagger streaks. */
  readonly streaks = new StreakParticles(1200);
  /** Spinning sun-lit faceted micro-shards: leaves, feathers, bone chips, stone chunks, ice splinters. */
  readonly shards = new ShardParticles(500);
  /** Licks of flame that fly free: each is drawn as a flame standing upright, as tall as its size. */
  readonly licks = new Particles(1000, false, 0.2, null, 'lick');
  /** Smoke, dust and cold mist: lumpy, lit by the sun, fraying away as they thin. */
  readonly mist = new Particles(500, false, 0.5, null, 'smoke');
  /** Bodies of flame that pour and billow: a Kilnbreath's jet, and what it sets alight. */
  readonly fire = new Particles(500, false, 0.3, null, 'flame');
  /** Dust kicked up by feet: a pool of its own, so a crowd running about never takes the smoke of the spells. */
  readonly dust = new Particles(320, false, 0.5, null, 'smoke');
  private readonly transients: Transient[] = [];
  private readonly bolts = new Map<number, BoltView>();
  private readonly meteors = new Map<number, { group: THREE.Group; ribbon: RibbonTrail; from: THREE.Vector3; to: THREE.Vector3; t: number; delay: number; fill: GroundSheet; sigil: GroundSheet; sweep: GroundSheet | null; turn: number; ride: boolean; enemy: boolean }>();
  /** `holder` is 0 for a flash. A light that something holds lit stays level for `hold` seconds before it fades. */
  private readonly lights: Array<{ light: THREE.PointLight; life: number; maxLife: number; peak: number; holder: number; hold: number }> = [];
  private readonly world: THREE.Object3D;
  private readonly ownsLights: boolean;
  private readonly lightsHost: Effects | null;
  private particleScale = 1;
  private decals: Decals | null = null;

  /** Shows or puts away the sparks, flames and smoke, which lie outside `scene` (a replay is on in their place). */
  setSparksShown(on: boolean): void {
    for (const p of [this.glow, this.paint, this.licks, this.mist, this.fire, this.dust]) p.points.visible = on;
    this.streaks.mesh.visible = on;
    this.shards.mesh.visible = on;
    // The lights go with them, to the replay that borrows them, put out for it and again when they come back.
    this.lent = !on;
    for (const slot of this.lights) {
      slot.life = slot.holder = 0;
      slot.light.intensity = 0;
    }
  }
  /** True while a replay has the lights: these effects leave them alone. */
  private lent = false;
  private readonly target: GroundSheet;
  /** Where the aiming circle was last laid on the ground (x, y, z, radius). */
  private readonly targetAt = new THREE.Vector4(NaN, 0, 0, 0);
  private readonly random = rng(99);
  private flameTimer = 0;
  private warming = false;
  private readonly scratch = new THREE.Vector3();
  private readonly scratch2 = new THREE.Vector3();

  // Shared shapes.
  readonly ballGeo = new THREE.IcosahedronGeometry(1, 1);
  /** A square two units across, for pictures drawn on the ground. */
  readonly planeGeo = new THREE.PlaneGeometry(2, 2);
  readonly beamGeo = new THREE.CylinderGeometry(1, 0.1, 1, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
  /** Slender life-drain siphon: narrow at the caster's hand (z = 1) so it never obstructs first-person sight, gently tapered at the victim (z = 0). */
  readonly drainGeo = new THREE.CylinderGeometry(0.28, 0.72, 1, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
  readonly boltGeo = new THREE.OctahedronGeometry(1, 1).scale(0.6, 0.6, 1.6);
  /** A smooth egg the size of `boltGeo`, long along +z: a shot drawn as light, soft at its edges. */
  readonly glowBoltGeo = new THREE.SphereGeometry(1, 14, 9).rotateX(Math.PI / 2).scale(0.6, 0.6, 1.6);
  /** A smooth ball, for a blast of fire or light. */
  readonly glowBallGeo = new THREE.SphereGeometry(1, 20, 12);
  /** A 3D volumetric shockwave torus, replacing flat floating mid-air rings. */
  readonly shockTorusGeo = createShockTorusGeo();
  readonly shardGeo = crystalGeo();
  readonly rockGeo = blobGeo(1, 1, 0.22, 5);
  readonly iceMat = iceMaterial();

  /**
   * Where the effects of play are put: bolts, marks on the ground, walls, domes. A group of its own, so that it
   * can be put away with the match while the hero stands behind the menu.
   */
  readonly scene = new THREE.Group();

  constructor(
    world: THREE.Object3D,
    private flamePoints: THREE.Vector3[],
    /** Where the ground is, so marks on it can follow steps and slopes. Flat if not given. */
    readonly ground: Ground = (_x, _z, near) => near,
    /**
     * Other effects whose lights these use, rather than adding lights of their own: a replay's, drawn while the
     * match's own are put away. A change in the number of lights in the picture would stall it.
     */
    lightsOf?: Effects,
  ) {
    this.world = world;
    this.ownsLights = !lightsOf;
    this.lightsHost = lightsOf ?? null;
    this.scene.name = 'effects';
    world.add(this.scene);
    // The sparks and smoke also rise from the world's own fires, and the lights must stay, as a change in the
    // number of lights the picture is drawn with costs a stall, so these stay out of the group.
    world.add(
      this.glow.points,
      this.paint.points,
      this.streaks.mesh,
      this.shards.mesh,
      this.licks.points,
      this.mist.points,
      this.fire.points,
      this.dust.points,
    );
    if (lightsOf) this.lights = lightsOf.lights;
    else this.resizeLights(2);
    // The circle of light shown on the ground while aiming the meteor.
    this.target = new GroundSheet(this.drawnMat(sigilMap(), FIRE.paintHot, 0.7));
    this.target.mesh.visible = false;
    this.scene.add(this.target.mesh);
  }

  /** Mutates `this.lights` in place so shared replay references (`Theatre`) always stay in sync. */
  private resizeLights(target: number): void {
    const want = Math.max(0, Math.floor(target));
    while (this.lights.length > want) {
      const slot = this.lights.pop()!;
      slot.light.intensity = 0;
      this.world.remove(slot.light);
    }
    while (this.lights.length < want) {
      const light = new THREE.PointLight(0xff8a3c, 0, 16, 2);
      this.world.add(light);
      this.lights.push({ light, life: 0, maxLife: 1, peak: 0, holder: 0, hold: 0 });
    }
  }

  /** Applies quality-tier spell light count and particle density multiplier. Call at startup or in `applyQuality`. */
  setQuality(profile: { spellLights: number; particles: number }): void {
    this.particleScale = Math.max(0.1, profile.particles);
    if (this.ownsLights) this.resizeLights(profile.spellLights);
  }

  /** Scales a transient particle count by the active quality tier's density multiplier. */
  scaleCount(n: number, min = 1): number {
    if (n <= 0) return 0;
    const s = this.lightsHost ? this.lightsHost.particleScale : this.particleScale;
    return Math.max(min, Math.round(n * s));
  }

  /** Connects the persistent battle decals ring-buffer (live match only; replays keep `null`). */
  setDecals(decals: Decals | null): void {
    this.decals = decals;
  }

  /** Spawns a persistent battle decal when enabled on the active quality tier. */
  decal(kind: DecalKind, pos: V3, normal: V3, radius: number, life?: number): void {
    this.decals?.spawn(kind, pos, normal, radius, life);
  }

  /** The fires embers rise from, when the map being played changes. The list is read each time, so its owner may add to it and take from it. */
  setFlamePoints(points: THREE.Vector3[]): void {
    this.flamePoints = points;
  }

  /**
   * One flat colour, seen from both sides. It is drawn in one go: three would otherwise draw every see-through
   * two-sided mesh twice a frame, far faces then near, and look its shader up again for each. Where every dot of
   * a mesh is the one colour, or is added as light, the order its faces are drawn in changes nothing.
   */
  flatMat(color: readonly [number, number, number], opacity: number, additive = true): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({
      color: new THREE.Color(color[0], color[1], color[2]),
      transparent: true,
      opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
  }

  /**
   * For a picture laid on the ground: a circle of light, a pool of heat, a scorch. A picture that is painted over
   * what is behind it, on a shape that can be seen through itself, must take back the two goes (see `flatMat`).
   */
  drawnMat(map: THREE.Texture, color: readonly [number, number, number], opacity: number, additive = true): THREE.MeshBasicMaterial {
    const mat = this.flatMat(color, opacity, additive);
    mat.map = map;
    return mat;
  }

  sprite(color: readonly [number, number, number], size: number): THREE.Sprite {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowMap(), color: new THREE.Color(color[0], color[1], color[2]), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }),
    );
    s.scale.setScalar(size);
    return s;
  }

  rand(lo: number, hi: number): number {
    return lo + (hi - lo) * this.random();
  }

  randomDir(out: THREE.Vector3, around?: THREE.Vector3, spread = 1): THREE.Vector3 {
    out.set(this.rand(-1, 1), this.rand(-1, 1), this.rand(-1, 1)).normalize();
    if (around) {
      if (out.dot(around) < 0) out.reflect(around);
      out.lerp(around, 1 - spread).normalize();
    }
    return out;
  }

  addTransient(objects: THREE.Object3D[], life: number, step: (t: number, dt: number) => void): void {
    for (const o of objects) {
      // While warming up, draw even what is out of sight, so its shader gets built now.
      if (this.warming) o.traverse((child) => (child.frustumCulled = false));
      this.scene.add(o);
    }
    let age = 0;
    this.transients.push({
      update: (dt) => {
        age += dt;
        step(Math.min(1, age / life), dt);
        return age < life;
      },
      dispose: () => {
        for (const o of objects) {
          this.scene.remove(o);
          o.traverse((child) => {
            const material = (child as THREE.Mesh).material as THREE.Material | undefined;
            if (material && material !== this.iceMat && !material.userData.shared) material.dispose();
            const shape = (child as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
            if (shape?.userData.own) shape.dispose();
          });
        }
      },
    });
  }

  /** The light with the least left to give. One that is being held lit is taken only when there is no other. */
  private spareLight(): (typeof this.lights)[number] | null {
    if (this.lights.length === 0) return null;
    return this.lights.reduce((a, b) => (a.life + (a.holder ? 100 : 0) <= b.life + (b.holder ? 100 : 0) ? a : b));
  }

  flashLight(pos: THREE.Vector3, color: THREE.ColorRepresentation, peak: number, life: number): void {
    if (this.lent || this.lights.length === 0) return;
    const slot = this.spareLight();
    if (!slot) return;
    slot.light.position.copy(pos);
    slot.light.color.set(color);
    slot.life = slot.maxLife = life;
    slot.peak = peak;
    slot.holder = 0;
  }

  /**
   * Light from something that burns on, such as a poured flame. Call it again while the thing lasts, every
   * `every` seconds or sooner, with a `holder` (not 0) that is its own each time. The light comes up, stays
   * level with a slow waver, and dies away once the calls stop. A flash for each call made the ground under
   * a flame throb ten times a second, which on pale paving was a flicker.
   */
  glowLight(holder: number, pos: THREE.Vector3, color: THREE.ColorRepresentation, level: number, every: number): void {
    if (this.lent || this.lights.length === 0) return;
    let slot = this.lights.find((s) => s.holder === holder);
    if (slot) slot.light.position.lerp(pos, 0.5);
    else {
      slot = this.spareLight() ?? undefined;
      if (!slot) return;
      slot.light.position.copy(pos);
      slot.holder = holder;
    }
    slot.light.color.set(color);
    slot.peak = level;
    slot.life = slot.maxLife = 0.2;
    slot.hold = every * 1.6;
  }

  /**
   * Soft travel light for in-flight fireballs, meteors and active spell channels. Always reserves at least half
   * of the dynamic light pool (minimum 1 slot) for high-impact explosion and ultimate flashes.
   */
  ambientLight(holder: number, pos: THREE.Vector3, color: THREE.ColorRepresentation, level: number, every: number): void {
    if (this.lent || this.lights.length < 2) return;
    const held = this.lights.find((s) => s.holder === holder);
    if (held) {
      this.glowLight(holder, pos, color, level, every);
      return;
    }
    const maxAmbient = Math.max(1, Math.floor(this.lights.length * 0.5));
    let usedAmbient = 0;
    let free: (typeof this.lights)[number] | undefined;
    for (const s of this.lights) {
      if (s.holder >= 10000) usedAmbient++;
      else if (!free && s.life <= 0 && !s.holder) free = s;
    }
    if (usedAmbient >= maxAmbient || !free) return;
    free.light.position.copy(pos);
    free.holder = holder;
    free.light.color.set(color);
    free.peak = level;
    free.life = free.maxLife = 0.2;
    free.hold = every * 1.6;
  }

  /** Orients a flat shape (built facing +Z) to lie on a surface. */
  layFlat(obj: THREE.Object3D, pos: THREE.Vector3, normal: THREE.Vector3, lift = 0.04): void {
    obj.position.copy(pos).addScaledVector(normal, lift);
    obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
  }

  // --------------------------------------------------------- cinder bolt

  /** Starts drawing a bolt from the staff's ember; it eases onto its true path. */
  boltFired(p: Projectile, muzzle: THREE.Vector3, origin: THREE.Vector3): void {
    const group = new THREE.Group();
    // An egg of fire lit from within, pale at its heart: no hard edge to it from any side.
    const body = new THREE.Mesh(this.glowBoltGeo, boltMaterial(FIRE.paintMid, FIRE.paintHot));
    body.scale.setScalar(0.34);
    group.add(body, this.sprite(FIRE.mid, 1.2));
    group.scale.setScalar(0.3);
    group.lookAt(p.dir.x, p.dir.y, p.dir.z);
    group.position.copy(muzzle);
    const ribbon = new RibbonTrail(0.24, 0.14, FIRE.hot, FIRE.cool, 0.85, 14);
    ribbon.step(muzzle, 0);
    this.scene.add(group, ribbon.mesh);
    const dir = tv(p.dir);
    const lead = muzzle.clone().sub(origin).dot(dir);
    const side = muzzle.clone().sub(origin).addScaledVector(dir, -lead);
    this.bolts.set(p.id, { group, ribbon, origin: origin.clone(), dir, lead, side, age: 0, last: muzzle.clone() });
    // Crisp velocity-stretched muzzle sparks.
    for (let i = 0, n = this.scaleCount(7); i < n; i++) {
      const vel = this.randomDir(this.scratch, dir, 0.55).multiplyScalar(this.rand(2.5, 6.5));
      this.streaks.spawn({ pos: muzzle, vel, life: this.rand(0.1, 0.2), width: 0.045, stretch: 0.045, color: FIRE.hot, colorEnd: FIRE.cool, drag: 5 });
    }
  }

  /**
   * Tongues of fire torn off a bolt of fire as it flies, between where it was and where it is, which climb as they
   * burn out: so it trails flame, not only sparks. None near the eye, where they would only be in the way.
   */
  tongues(at: THREE.Vector3, last: THREE.Vector3, size: number, dt: number): void {
    if (this.eye.distanceToSquared(at) < 6.25) return;
    for (let n = dt * 60; n > 0; n--) {
      if (n < 1 && this.random() > n) break;
      this.licks.spawn({
        pos: this.scratch2.copy(last).lerp(at, this.random()),
        vel: this.scratch.set(this.rand(-0.3, 0.3), this.rand(0.5, 1.2), this.rand(-0.3, 0.3)),
        life: this.rand(0.12, 0.22),
        size: [0.1 + 0.26 * size, 0.08],
        color: this.random() < 0.3 ? TONGUE_HEART : TONGUE,
        colorEnd: TONGUE_TIP,
        gravity: -2,
        drag: 2,
        alpha: 0.9,
      });
    }
  }

  /** A burst at a point: flash, a ring that shows the blast size, sparks and smoke. */
  /**
   * Where the player's eye is. The game keeps it up to date, so that a blast which goes off around
   * the player's own head is drawn thin enough to see through.
   */
  readonly eye = new THREE.Vector3(0, -999, 0);

  /** How much of a ball of fire to draw: all of it from outside, less the deeper inside it the eye is. */
  private seenFrom(pos: THREE.Vector3, reach: number): number {
    const away = this.eye.distanceTo(pos) / reach;
    return away >= 1 ? 1 : 0.25 + 0.75 * away * away;
  }

  burst(pos: THREE.Vector3, normal: THREE.Vector3, radius: number, palette: Palette, power = 1): void {
    const flash = this.sprite(palette.hot, radius * 1.35);
    flash.position.copy(pos).addScaledVector(normal, 0.2);
    if (power > 2 && normal.y > 0.9) {
      // A big blast on the ground: terrain-draped shockwaves + a rising 3D volumetric shock torus + billowing fire knot.
      const wave = this.drawnMat(shockMap(), palette.paintMid, 0.95, false);
      const innerWave = this.drawnMat(shockMap(), palette.paintHot, 0.9, true);
      const ring = new GroundSheet(wave);
      ring.drape(pos, radius, this.ground, 0.06);
      const inner = new GroundSheet(innerWave);
      inner.like(ring);
      inner.mesh.renderOrder = 2;
      const shock = shockRingMaterial(palette.paintMid, palette.paintHot, 0.85);
      const torus = new THREE.Mesh(this.shockTorusGeo, shock.material);
      torus.position.copy(pos).setY(pos.y + 0.35);
      torus.rotation.x = Math.PI / 2;
      torus.renderOrder = 13;
      this.addTransient([flash, ring.mesh, inner.mesh, torus], 0.45, (t) => {
        const out = 1 - Math.pow(1 - t, 3);
        const fast = Math.min(1, t / 0.65);
        ring.picture((0.3 + (radius - 0.3) * out) / radius);
        wave.opacity = 0.95 * (1 - t) * (1 - t);
        inner.picture(0.1 + 0.52 * (1 - Math.pow(1 - fast, 3)));
        innerWave.opacity = 0.9 * (1 - fast) * (1 - fast);
        torus.scale.set(radius * (0.25 + 0.85 * out), radius * (0.25 + 0.85 * out), 0.7 + t * 0.9);
        torus.position.y = pos.y + 0.35 + t * radius * 0.16;
        shock.age.value = t;
        flash.scale.setScalar(radius * (1.35 + t * 1.25));
        flash.material.opacity = Math.max(0, 0.85 - t * 2.5);
      });
      for (let i = 0, n = this.scaleCount(16); i < n; i++) {
        const dir = this.randomDir(this.scratch, normal, 1);
        this.mist.spawn({
          pos: this.scratch2.copy(pos).addScaledVector(dir, radius * 0.1),
          vel: dir.multiplyScalar(radius * this.rand(0.5, 1.1)),
          life: this.rand(0.26, 0.42),
          size: [radius * 0.28, radius * 0.52],
          color: i % 3 === 0 ? palette.paintHot : palette.paintMid,
          colorEnd: palette.paintCool,
          alpha: 0.9,
          drag: 5,
        });
      }
    } else {
      // Mid-air or wall burst: 3D volumetric shock torus (never a flat cardboard disc) + boiling fireball core.
      const shock = shockRingMaterial(palette.paintMid, palette.paintHot, 0.9);
      const torus = new THREE.Mesh(this.shockTorusGeo, shock.material);
      this.layFlat(torus, pos, normal, 0.05);
      torus.renderOrder = 13;
      const blast = blastMaterial(palette.paintMid, palette.paintHot, this.rand(0, 1));
      const ball = new THREE.Mesh(this.glowBallGeo, blast.material);
      ball.position.copy(pos);
      ball.rotation.set(this.rand(0, 6), this.rand(0, 6), 0);
      ball.renderOrder = 12;
      const show = this.seenFrom(pos, radius * 0.4 + 0.6);
      this.addTransient([flash, torus, ball], 0.38, (t) => {
        const out = 1 - Math.pow(1 - t, 3);
        const s = 0.22 + (radius * 0.78) * out;
        torus.scale.set(s, s, s * (0.45 + 0.35 * (1 - t)));
        shock.age.value = t;
        shock.material.opacity = 0.9 * show;
        flash.scale.setScalar(radius * (1.25 + t * 1.15));
        flash.material.opacity = Math.max(0, 0.82 - t * 2.6) * show;
        ball.scale.setScalar(radius * 0.44 * (0.45 + out * 0.65));
        blast.age.value = t;
        blast.material.opacity = show;
      });
    }
    // Velocity-stretched sparks for crisp directional impact energy + glowing embers.
    const streakCount = this.scaleCount(Math.round(11 * power));
    for (let i = 0; i < streakCount; i++) {
      const vel = this.randomDir(this.scratch, normal, 0.95).multiplyScalar(this.rand(4.5, 11.5) * Math.sqrt(power));
      this.streaks.spawn({
        pos,
        vel,
        life: this.rand(0.22, 0.52),
        width: this.rand(0.045, 0.09),
        stretch: 0.055,
        color: palette.hot,
        colorEnd: palette.cool,
        gravity: 12,
        drag: 2.1,
      });
    }
    const sparks = this.scaleCount(Math.round(8 * power));
    for (let i = 0; i < sparks; i++) {
      this.glow.spawn({
        pos,
        vel: this.randomDir(this.scratch, normal, 0.95).multiplyScalar(this.rand(2.5, 7.5) * Math.sqrt(power)),
        life: this.rand(0.32, 0.72),
        size: [this.rand(0.09, 0.18), 0.01],
        color: palette.hot,
        colorEnd: palette.cool,
        gravity: 10,
        drag: 1.6,
      });
    }
    if (palette === FIRE) {
      for (let i = 0, n = this.scaleCount(Math.round(4 * power)); i < n; i++) {
        this.mist.spawn({
          pos: this.scratch2.copy(pos).addScaledVector(normal, 0.2),
          vel: this.randomDir(this.scratch, normal, 0.8).multiplyScalar(this.rand(0.5, 1.8)).setY(this.rand(0.6, 1.8)),
          life: this.rand(0.6, 1.1),
          size: [this.rand(0.3, 0.5) * Math.sqrt(power), this.rand(0.9, 1.4) * Math.sqrt(power)],
          color: SMOKE,
          colorEnd: SMOKE_END,
          alpha: 0.5,
          drag: 1.5,
        });
      }
      // Lingering rising embers that drift upward after fire impacts.
      for (let i = 0, n = this.scaleCount(Math.round(5 * power)); i < n; i++) {
        this.glow.spawn({
          pos: this.scratch2.copy(pos).add(this.randomDir(this.scratch, normal, 0.9).multiplyScalar(this.rand(0.1, radius * 0.45))),
          vel: this.randomDir(this.scratch, normal, 0.9).multiplyScalar(this.rand(0.6, 2.4)).setY(this.rand(1.0, 2.8)),
          life: this.rand(0.9, 1.7),
          size: [this.rand(0.06, 0.12), 0.01],
          color: FIRE.hot,
          colorEnd: FIRE.cool,
          gravity: -1.4,
          drag: 1.1,
        });
      }
    } else if (palette === FROST) {
      // Shimmering crystalline frost shards & motes suspended after ice impacts.
      for (let i = 0, n = this.scaleCount(Math.round(6 * power)); i < n; i++) {
        this.shards.spawn({
          pos: this.scratch2.copy(pos).add(this.randomDir(this.scratch, normal, 0.9).multiplyScalar(this.rand(0.05, radius * 0.4))),
          vel: this.randomDir(this.scratch, normal, 0.9).multiplyScalar(this.rand(1.8, 5.2)).setY(this.rand(1.2, 3.8)),
          life: this.rand(0.5, 0.95),
          size: [this.rand(0.07, 0.13), 0.02],
          color: FROST.paintHot,
          gravity: 11,
          drag: 1.2,
        });
      }
    } else if (power >= 1.4) {
      for (let i = 0, n = this.scaleCount(Math.round(4 * power)); i < n; i++) {
        this.glow.spawn({
          pos: this.scratch2.copy(pos).add(this.randomDir(this.scratch, normal, 0.9).multiplyScalar(this.rand(0.1, radius * 0.45))),
          vel: this.randomDir(this.scratch, normal, 0.9).multiplyScalar(this.rand(0.5, 2.2)).setY(this.rand(0.6, 2.2)),
          life: this.rand(0.75, 1.35),
          size: [this.rand(0.06, 0.12), 0.01],
          color: palette.hot,
          colorEnd: palette.cool,
          gravity: -0.6,
          drag: 1.2,
        });
      }
    }
    this.flashLight(this.scratch2.copy(pos).addScaledVector(normal, 0.5), palette.light, 38 * power, 0.24);
  }

  /** A dark scorch that fades from the ground or a wall. Routed to persistent Decals when attached. */
  scorch(pos: THREE.Vector3, normal: THREE.Vector3, radius: number, life = 5): void {
    if (this.decals) {
      this.decals.spawn('scorch', pos, normal, radius * 1.45, Math.max(life, 12));
      return;
    }
    const soot = this.drawnMat(glowMap(), [0.05, 0.035, 0.03], 0.85, false);
    let mark: THREE.Mesh;
    if (radius > 2 && normal.y > 0.9) {
      // A wide mark on the ground follows the ground.
      const sheet = new GroundSheet(soot);
      sheet.drape(pos, radius * 1.5, this.ground, 0.03);
      mark = sheet.mesh;
    } else {
      mark = new THREE.Mesh(this.planeGeo, soot);
      this.layFlat(mark, pos, normal, 0.025);
      mark.scale.setScalar(radius * 1.5);
      mark.rotateZ(this.rand(0, 6));
    }
    this.addTransient([mark], life, (t) => {
      soot.opacity = 0.85 * (1 - t * t);
    });
  }

  boltImpact(projectileId: number, pos: V3, normal: V3, burstRadius: number, solid = true): void {
    const view = this.bolts.get(projectileId);
    if (view) {
      this.scene.remove(view.group);
      view.ribbon.dispose();
      this.bolts.delete(projectileId);
    }
    const p = tv(pos), n = tv(normal);
    this.burst(p, n, burstRadius, FIRE);
    // Only stamp a scorch crater on solid map surfaces — never float a scorch sticker on an enemy in mid-air.
    if (solid && (this.decals || n.y > 0.5)) this.scorch(p, n, 0.95);
  }

  // ---------------------------------------------------------- flame lance

  beam(from: THREE.Vector3, to: THREE.Vector3, charge: number, hitNormal: THREE.Vector3 | null = null): void {
    const length = Math.max(0.05, from.distanceTo(to));
    const width = 0.085 + charge * 0.145;
    const coreBeam = energyBeamMaterial([1.5, 1.15, 0.5], [1.9, 1.75, 1.3], 1, 2.8);
    const sheathBeam = energyBeamMaterial(FIRE.paintMid, FIRE.paintHot, 0.85, -1.9);
    coreBeam.length.value = sheathBeam.length.value = length;
    const core = new THREE.Mesh(this.beamGeo, coreBeam.material);
    const sheath = new THREE.Mesh(this.beamGeo, sheathBeam.material);
    sheath.renderOrder = 12;
    core.renderOrder = 13;
    const muzzle = this.sprite(FIRE.hot, 0.45 + charge * 0.45);
    muzzle.position.copy(from);
    for (const m of [core, sheath]) {
      m.position.copy(from);
      m.lookAt(to);
      m.onBeforeRender = tickVfx;
    }
    // Expanding muzzle shock torus around the staff release.
    const muzzleShock = shockRingMaterial(FIRE.paintMid, FIRE.paintHot, 0.8);
    const muzzleRing = new THREE.Mesh(this.shockTorusGeo, muzzleShock.material);
    muzzleRing.position.copy(from);
    muzzleRing.lookAt(to);
    muzzleRing.renderOrder = 14;
    this.addTransient([core, sheath, muzzle, muzzleRing], 0.36, (t) => {
      const k = Math.pow(1 - t, 1.5);
      core.scale.set(width * k, width * k, length);
      sheath.scale.set(width * 2.5 * (0.45 + k * 0.55), width * 2.5 * (0.45 + k * 0.55), length);
      sheathBeam.material.opacity = 0.85 * k;
      coreBeam.material.opacity = Math.min(1, k * 1.9);
      muzzle.material.opacity = Math.max(0, 1 - t * 2.4);
      const mr = (0.22 + charge * 0.35) * (0.35 + t * 1.5);
      muzzleRing.scale.set(mr, mr, mr * 0.5);
      muzzleShock.age.value = Math.min(1, t * 1.8);
    });
    const dir = this.scratch2.copy(to).sub(from).normalize();
    const steps = this.scaleCount(Math.min(48, Math.floor(length / 1.1)));
    for (let i = 1; i <= steps; i++) {
      const at = this.scratch.copy(from).addScaledVector(dir, (i / steps) * length).clone();
      const vel = this.randomDir(this.scratch, dir, 0.65).multiplyScalar(this.rand(1.5, 4.5));
      this.streaks.spawn({ pos: at, vel, life: this.rand(0.18, 0.42), width: 0.04 + charge * 0.04, stretch: 0.05, color: FIRE.hot, colorEnd: FIRE.cool, drag: 3 });
    }
    const burstNormal = hitNormal ? hitNormal.clone() : dir.clone().negate();
    this.burst(to.clone(), burstNormal, 0.95 + charge * 0.85, FIRE, 0.75 + charge);
    // Only stamp a scorch decal when the lance actually struck static map geometry (never mid-air/enemy).
    if (hitNormal) this.decal('scorch', to, hitNormal, 1.05 + charge * 0.65);
    this.flashLight(from, 0xffa040, 14 + charge * 18, 0.26);
  }

  /** Embers drawn into the staff while the lance charges. */
  chargeTick(muzzle: THREE.Vector3, charge: number, dt: number): void {
    if (this.random() > dt * (36 + charge * 68)) return;
    const offset = this.randomDir(this.scratch).multiplyScalar(this.rand(0.28, 0.62));
    const start = this.scratch2.copy(muzzle).add(offset);
    const pull = offset.clone().multiplyScalar(-3.8);
    this.streaks.spawn({
      pos: start,
      vel: pull,
      life: 0.16,
      width: 0.025 + charge * 0.03,
      stretch: 0.04,
      color: FIRE.hot,
      colorEnd: [1.9, 1.6, 1.0],
    });
  }

  // ----------------------------------------------------------- frost ring

  frostRing(pos: V3, radius: number): void {
    const p = tv(pos);
    const ring = new GroundSheet(this.drawnMat(shockMap(), FROST.paintHot, 1, false));
    const frostZone = zoneSurfaceMaterial(FROST.paintMid, FROST.paintHot, FROST.paintHot, ZONE_STYLE.frost, false, 0.88);
    const fill = new GroundSheet(frostZone.material);
    ring.drape(p, radius, this.ground, 0.06);
    fill.like(ring);
    const shards: THREE.Mesh[] = [];
    const count = 16;
    /** One crystal, leaning out from the middle of the ring. */
    const crystal = (a: number, out: number, lean: number, tall: number, wide: number): void => {
      const shard = new THREE.Mesh(this.shardGeo, this.iceMat);
      const x = p.x + Math.cos(a) * out, z = p.z + Math.sin(a) * out;
      shard.position.set(x, this.ground(x, z, p.y) - 0.04, z);
      shard.rotation.set(Math.sin(a) * lean, this.rand(0, 6), -Math.cos(a) * lean);
      shard.userData.h = tall;
      shard.userData.w = wide;
      shard.castShadow = true;
      shards.push(shard);
    };
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + this.rand(-0.1, 0.1);
      const out = radius * this.rand(0.9, 1);
      // A tall crystal with two lesser ones grown against its foot.
      crystal(a, out, 0.3, this.rand(0.75, 1.5), this.rand(0.85, 1.15));
      crystal(a + this.rand(0.03, 0.07), out + this.rand(0.08, 0.2), this.rand(0.5, 0.8), this.rand(0.35, 0.65), this.rand(0.6, 0.8));
      crystal(a - this.rand(0.03, 0.07), out - this.rand(0.08, 0.2), this.rand(-0.1, 0.2), this.rand(0.3, 0.55), this.rand(0.55, 0.75));
    }
    this.addTransient([ring.mesh, fill.mesh, ...shards], 1.25, (t) => {
      const grow = Math.min(1, t / 0.2);
      const out = 1 - Math.pow(1 - grow, 3);
      ring.picture(out);
      fill.picture(out, t * 0.25);
      ring.material.opacity = Math.max(0, 1 - t * 1.6);
      frostZone.material.opacity = 0.88 * Math.max(0, 1 - t * 1.25);
      const rise = Math.min(1, Math.max(0, (t - 0.12) / 0.1));
      const sink = Math.min(1, Math.max(0, (t - 0.75) / 0.25));
      for (const s of shards) s.scale.set(s.userData.w, Math.max(0.001, s.userData.h * rise * (1 - sink * sink)), s.userData.w);
    });
    for (let i = 0, n = this.scaleCount(36); i < n; i++) {
      const a = this.rand(0, Math.PI * 2);
      const speed = (radius / 0.22) * this.rand(0.5, 1.05);
      this.streaks.spawn({
        pos: this.scratch2.set(p.x, p.y + this.rand(0.1, 0.7), p.z),
        vel: this.scratch.set(Math.cos(a) * speed, this.rand(0.5, 2.8), Math.sin(a) * speed),
        life: this.rand(0.22, 0.48),
        width: 0.06,
        stretch: 0.045,
        color: FROST.hot,
        colorEnd: FROST.cool,
        drag: 4.5,
      });
    }
    for (let i = 0, n = this.scaleCount(18); i < n; i++) {
      const a = this.rand(0, Math.PI * 2);
      const out = radius * this.rand(0.55, 1.05);
      this.shards.spawn({
        pos: this.scratch2.set(p.x + Math.cos(a) * out, p.y + 0.3, p.z + Math.sin(a) * out),
        vel: this.scratch.set(Math.cos(a) * this.rand(1.5, 4.5), this.rand(2.5, 6.5), Math.sin(a) * this.rand(1.5, 4.5)),
        life: this.rand(0.55, 1.0),
        size: [this.rand(0.08, 0.14), 0.02],
        color: FROST.paintHot,
        gravity: 13,
        drag: 1.2,
      });
    }
    for (let i = 0, n = this.scaleCount(14); i < n; i++) {
      const a = this.rand(0, Math.PI * 2);
      this.mist.spawn({ pos: this.scratch2.set(p.x + Math.cos(a) * radius * 0.8, p.y + 0.3, p.z + Math.sin(a) * radius * 0.8), vel: this.scratch.set(Math.cos(a), this.rand(0.6, 1.6), Math.sin(a)), life: this.rand(0.7, 1.2), size: [0.5, 1.6], color: [0.8, 0.92, 1], colorEnd: [0.95, 0.98, 1], alpha: 0.3, drag: 1.5 });
    }
    this.decal('frost', p, UP, radius * 1.05, 10);
    this.flashLight(this.scratch2.copy(p).setY(p.y + 1), 0x6fd0ff, 54, 0.38);
  }

  // ------------------------------------------------------------- emberstep

  blink(from: V3, to: V3): void {
    const a = tv(from).setY(from.y + 0.95), b = tv(to).setY(to.y + 0.95);
    for (const at of [a, b]) {
      for (let i = 0, n = this.scaleCount(20); i < n; i++) {
        const ang = (i / n) * Math.PI * 2;
        const vel = this.scratch.set(-Math.sin(ang) * this.rand(2, 4.5), this.rand(1.2, 4.2), Math.cos(ang) * this.rand(2, 4.5));
        this.streaks.spawn({
          pos: this.scratch2.copy(at).add(this.randomDir(new THREE.Vector3()).multiplyScalar(this.rand(0.1, 0.45))),
          vel,
          life: this.rand(0.28, 0.62),
          width: 0.055,
          stretch: 0.05,
          color: FIRE.hot,
          colorEnd: FIRE.cool,
          drag: 2.8,
          gravity: -2.2,
        });
      }
      for (let i = 0, n = this.scaleCount(10); i < n; i++) {
        this.glow.spawn({ pos: this.scratch2.copy(at).add(this.randomDir(this.scratch).multiplyScalar(this.rand(0, 0.45))), vel: this.randomDir(this.scratch).multiplyScalar(this.rand(0.5, 3)).setY(this.rand(0.8, 3.2)), life: this.rand(0.35, 0.8), size: [this.rand(0.09, 0.2), 0.01], color: FIRE.hot, colorEnd: FIRE.cool, drag: 2.2, gravity: -2 });
      }
    }
    const length = Math.max(0.05, a.distanceTo(b));
    const beam = energyBeamMaterial(FIRE.paintMid, FIRE.paintHot, 0.78, 2.4);
    beam.length.value = length;
    const streak = new THREE.Mesh(this.beamGeo, beam.material);
    streak.position.copy(a);
    streak.lookAt(b);
    streak.onBeforeRender = tickVfx;
    this.addTransient([streak], 0.26, (t) => {
      streak.scale.set(0.32 * (1 - t * 0.7), 0.52 * (1 - t * 0.7), length);
      beam.material.opacity = 0.78 * (1 - t) * (1 - t);
    });
    this.flashLight(b, FIRE.light, 28, 0.24);
  }

  // ------------------------------------------------------------ cinderfall

  /** Shows or hides the aiming circle on the ground. */
  setTarget(pos: V3 | null, radius: number): void {
    this.target.mesh.visible = pos !== null;
    if (!pos) return;
    // Asking where the ground is costs a few hundred checks, so only when the circle has moved.
    const at = this.targetAt;
    if (Math.abs(pos.x - at.x) + Math.abs(pos.y - at.y) + Math.abs(pos.z - at.z) < 0.02 && radius === at.w) return;
    at.set(pos.x, pos.y, pos.z, radius);
    this.target.drape(this.scratch2.set(pos.x, pos.y, pos.z), radius, this.ground);
  }

  /**
   * A meteor on its way down to `pos`. Given `ride`, it is a hero riding there as fire: it leaves from
   * where she stood and goes up and over. `unseen` is for her own eyes, which are inside it.
   */
  meteorCalled(strike: number, pos: V3, radius: number, delay: number, ride?: { from: V3; unseen: boolean }, enemy = false): void {
    const to = tv(pos);
    const from = ride ? tv(ride.from) : to.clone().add(new THREE.Vector3(-17, 62, 21));
    const group = new THREE.Group();
    // A dark rock veined with fire. Its halo is two soft lights behind it, so the rock itself stays in view.
    const rock = new THREE.Mesh(this.rockGeo, new THREE.MeshStandardMaterial({ color: 0x33241f, roughness: 0.9, emissive: 0xffffff, emissiveMap: crustMap(), emissiveIntensity: 2.1, flatShading: true }));
    rock.scale.setScalar(ride ? 0.75 : 1.4);
    group.add(rock, this.sprite(FIRE.hot, ride ? 3.2 : 4.5), this.sprite(FIRE.mid, ride ? 5.8 : 8.5));
    group.position.copy(from);
    group.visible = !ride?.unseen;
    const ribbon = new RibbonTrail(0.45, ride ? 0.55 : 1.05, FIRE.hot, FIRE.cool, 0.92, 18);
    ribbon.mesh.visible = !ride?.unseen;
    if (!ride?.unseen) ribbon.step(from, 0);
    // On the ground: a circle of light at the edge of the blast, a rim of heat that grows out to meet it,
    // and for enemy meteors an animated inward-contracting countdown danger ring in colorblind-safe foe tint.
    const fill = new GroundSheet(this.drawnMat(heatMap(), enemy ? FOE_FX : FIRE.paintMid, enemy ? 0.68 : 0.6, false));
    const sigil = new GroundSheet(this.drawnMat(sigilMap(), enemy ? FOE_FX : FIRE.paintHot, 0.95));
    fill.drape(to, radius, this.ground, 0.08);
    sigil.like(fill);
    fill.picture(0);
    sigil.mesh.renderOrder = 1;
    let sweep: GroundSheet | null = null;
    if (enemy) {
      sweep = new GroundSheet(this.drawnMat(shockMap(), FOE_GLOW, 0.95, true));
      sweep.like(fill);
      sweep.mesh.renderOrder = 2;
      this.scene.add(sweep.mesh);
    }
    this.scene.add(group, ribbon.mesh, fill.mesh, sigil.mesh);
    this.meteors.set(strike, { group, ribbon, from, to, t: 0, delay, fill, sigil, sweep, turn: 0, ride: !!ride, enemy });
  }

  /** Takes a falling meteor and its marks on the ground out of the world. */
  private clearMeteor(strike: number): void {
    const m = this.meteors.get(strike);
    if (!m) return;
    this.scene.remove(m.group, m.fill.mesh, m.sigil.mesh);
    m.ribbon.dispose();
    m.fill.dispose();
    m.sigil.dispose();
    if (m.sweep) {
      this.scene.remove(m.sweep.mesh);
      m.sweep.dispose();
    }
    m.group.traverse((child) => ((child as THREE.Mesh).material as THREE.Material | undefined)?.dispose());
    this.meteors.delete(strike);
  }

  meteorLanded(strike: number, pos: V3, radius: number): void {
    this.clearMeteor(strike);
    const p = tv(pos);
    this.burst(p, UP, radius, FIRE, 4.5);
    this.scorch(p, UP, radius * 0.72, 14);
    // A second, slower shockwave that runs out over the ground, past the edge of the blast.
    const reach = radius * 1.45;
    const wave = new GroundSheet(this.drawnMat(shockMap(), FIRE.paintHot, 0.9, false));
    wave.drape(p, reach, this.ground, 0.12);
    this.addTransient([wave.mesh], 0.85, (t) => {
      wave.picture((radius * (0.2 + 1.25 * (1 - Math.pow(1 - t, 2)))) / reach);
      wave.material.opacity = 0.9 * (1 - t);
    });
    // Incandescent slag streaks blasted high into the air.
    for (let i = 0, n = this.scaleCount(34); i < n; i++) {
      const a = this.rand(0, Math.PI * 2);
      const out = this.rand(3.5, 13);
      this.streaks.spawn({
        pos: this.scratch2.copy(p).setY(p.y + 0.5),
        vel: this.scratch.set(Math.cos(a) * out, this.rand(7, 17), Math.sin(a) * out),
        life: this.rand(0.5, 1.15),
        width: this.rand(0.08, 0.15),
        stretch: 0.06,
        color: [1.85, 1.15, 0.35],
        colorEnd: FIRE.cool,
        gravity: 19,
        drag: 0.9,
      });
    }
    // A crown of fire that opens like a flower: a tall pillar in the middle and lesser ones leaning out
    // around it. Each is a column of soft flame, hottest at its foot, that reddens as it climbs.
    for (let i = 0; i < 8; i++) {
      const middle = i === 0;
      const a = (i / 7) * Math.PI * 2 + this.rand(-0.25, 0.25);
      const out = middle ? 0 : radius * this.rand(0.2, 0.42);
      const lean = middle ? 0 : this.rand(1.4, 3.2);
      const climb = middle ? 16 : this.rand(7.5, 12);
      const wide = radius * (middle ? 0.36 : this.rand(0.2, 0.28));
      const puffs = this.scaleCount(middle ? 12 : 8, 3);
      for (let k = 0; k < puffs; k++) {
        const f = (k + 1) / puffs;
        this.mist.spawn({
          pos: this.scratch2.set(p.x + Math.cos(a) * out, p.y + 0.3, p.z + Math.sin(a) * out),
          vel: this.scratch.set(Math.cos(a) * lean * f, climb * f * this.rand(0.85, 1.1), Math.sin(a) * lean * f),
          life: this.rand(0.5, 0.85) * (1.08 - f * 0.4),
          size: [wide * (1.15 - f * 0.6), wide * 0.12],
          color: f < 0.55 ? FIRE.paintHot : FIRE.paintMid,
          colorEnd: FIRE.paintCool,
          alpha: 0.85,
          drag: 2.2,
        });
      }
    }
    for (let i = 0, n = this.scaleCount(22); i < n; i++) {
      const a = this.rand(0, Math.PI * 2);
      this.shards.spawn({ pos: this.scratch2.copy(p).setY(p.y + 0.4), vel: this.scratch.set(Math.cos(a) * this.rand(2.5, 10), this.rand(6, 15), Math.sin(a) * this.rand(2.5, 10)), life: this.rand(0.8, 1.5), size: [this.rand(0.16, 0.34), 0.08], color: [0.34, 0.22, 0.18], gravity: 21 });
    }
    this.flashLight(this.scratch2.copy(p).setY(p.y + 2), 0xff8a3c, 280, 0.65);
  }

  // ----------------------------------------------------------------- misc

  /** Straw and cloth scraps when a dummy is defeated. */
  strawBurst(pos: THREE.Vector3): void {
    for (let i = 0, n = this.scaleCount(26); i < n; i++) {
      const hay = this.random() < 0.75;
      this.paint.spawn({
        pos: this.scratch2.copy(pos).add(this.randomDir(this.scratch).multiplyScalar(0.3)),
        vel: this.randomDir(this.scratch).multiplyScalar(this.rand(2, 6)).setY(this.rand(2, 7)),
        life: this.rand(0.6, 1.2),
        size: [this.rand(0.09, 0.2), 0.05],
        color: hay ? [0.95, 0.78, 0.3] : [0.72, 0.58, 0.4],
        gravity: 14,
        drag: 1.2,
      });
    }
    this.mist.spawn({ pos, vel: this.scratch.set(0, 1, 0), life: 0.6, size: [0.8, 2.2], color: [0.9, 0.82, 0.62], alpha: 0.4 });
  }

  /**
   * A foot coming down at `pos` (the ground under the sole), `strength` 0 to 1 (a walk to a hard run; more for a
   * heavy landing, which throws it out in a ring), on `ground`: a low puff of its dust, rolling out along the
   * ground and thinning. Bare earth gives the most, grass and boards hardly any.
   */
  footDust(pos: THREE.Vector3, strength: number, ground: FootGround, landing = false): void {
    const kind = FOOT_DUST[ground];
    const s = Math.min(1.6, strength) * kind.amount;
    if (s < 0.04) return;
    const n = this.scaleCount(landing ? 7 : 3);
    for (let i = 0; i < n; i++) {
      const out = landing ? this.scratch.set(Math.cos((i / n) * Math.PI * 2), 0, Math.sin((i / n) * Math.PI * 2)) : this.randomDir(this.scratch).setY(0);
      out.multiplyScalar(this.rand(0.25, 0.6) * (landing ? 1.8 : 1) * (0.5 + s)).setY(this.rand(0.08, 0.22));
      this.dust.spawn({
        pos: this.scratch2.set(pos.x + this.rand(-0.06, 0.06), pos.y + 0.05, pos.z + this.rand(-0.06, 0.06)),
        vel: out,
        life: this.rand(0.7, 1.1) * (landing ? 1.3 : 1),
        size: [0.15 + 0.1 * s, (0.5 + 0.4 * s) * (landing ? 1.4 : 1)],
        color: kind.color,
        alpha: Math.min(0.42, 0.2 * s + 0.06),
        drag: 2.4,
      });
    }
  }

  /** A pot, crate or keg bursting (breakables.ts): a spray of grit in its own colour and a puff of its dust. The
   * scraps are drawn unlit, so they are kept dark and few, or in shade they shine like embers; the lit pieces
   * themselves carry the burst. */
  breakDust(pos: THREE.Vector3, color: THREE.Color, power = 1): void {
    const n = this.scaleCount(Math.round(6 + 5 * Math.min(power, 1.5)));
    for (let i = 0; i < n; i++) {
      const k = this.rand(0.32, 0.48);
      this.paint.spawn({
        pos: this.scratch2.copy(pos).add(this.randomDir(this.scratch).multiplyScalar(0.2)),
        vel: this.randomDir(this.scratch).multiplyScalar(this.rand(1.5, 4) * power).setY(this.rand(1.5, 4)),
        life: this.rand(0.35, 0.7),
        size: [this.rand(0.03, 0.06), 0.025],
        color: [color.r * k, color.g * k, color.b * k],
        gravity: 15,
        drag: 1,
      });
    }
    const dust: [number, number, number] = [0.4 + color.r * 0.16, 0.37 + color.g * 0.16, 0.33 + color.b * 0.16];
    this.mist.spawn({ pos, vel: this.scratch.set(0, 0.5, 0), life: 0.9, size: [0.5, 1.5], color: dust, alpha: 0.2 });
    this.mist.spawn({ pos: this.scratch2.copy(pos).setY(pos.y - 0.15), vel: this.randomDir(this.scratch).setY(0.2).multiplyScalar(0.8), life: 1.2, size: [0.4, 1.2], color: dust, alpha: 0.14 });
  }

  /**
   * A body falling into water at `pos`, on the water's face, `strength` 0.4 to 1.4 by how fast it came down: a crown
   * of drops thrown up and out that fall back, white water heaving up in the middle and a breath of spray drifting
   * off, and rings running out over the face of the water.
   */
  splash(pos: THREE.Vector3, strength: number): void {
    const s = Math.max(0.3, Math.min(1.4, strength));
    for (let i = 0, n = this.scaleCount(Math.round(40 * s)); i < n; i++) {
      const a = this.rand(0, Math.PI * 2), r = this.rand(0.15, 0.45), out = this.rand(0.8, 3.2) * s;
      this.paint.spawn({
        pos: this.scratch2.set(pos.x + Math.cos(a) * r, pos.y + 0.05, pos.z + Math.sin(a) * r),
        vel: this.scratch.set(Math.cos(a) * out, this.rand(2.5, 7.5) * s, Math.sin(a) * out),
        life: this.rand(0.6, 1.1),
        size: [this.rand(0.05, 0.12), 0.03],
        color: SPLASH.drop,
        gravity: 13,
        drag: 0.5,
      });
    }
    for (let i = 0; i < 5; i++) {
      this.mist.spawn({
        pos: this.scratch2.set(pos.x + this.rand(-0.3, 0.3), pos.y + 0.15, pos.z + this.rand(-0.3, 0.3)),
        vel: this.scratch.set(this.rand(-0.4, 0.4), this.rand(2.2, 4.6) * s, this.rand(-0.4, 0.4)),
        life: this.rand(0.7, 1.05),
        size: [0.4, 1.1 * s],
        color: SPLASH.white,
        alpha: 0.6,
        gravity: 6,
        drag: 1.4,
      });
    }
    // Kept small: a puff drawn much wider than this is cut square on some screens.
    for (let i = 0; i < 2; i++) {
      this.mist.spawn({
        pos: this.scratch2.set(pos.x + this.rand(-0.3, 0.3), pos.y + 0.9, pos.z + this.rand(-0.3, 0.3)),
        vel: this.randomDir(this.scratch).setY(0).multiplyScalar(0.4).setY(0.3),
        life: 1.4,
        size: [0.6, 1.4],
        color: SPLASH.white,
        alpha: 0.18,
      });
    }
    // Rings over the water: a bright quick one, and a broad slow one after it.
    for (const [radius, life, opacity] of [[1.6, 0.9, 0.75], [3.4, 1.8, 0.45]] as const) {
      const mat = this.drawnMat(shockMap(), SPLASH.ring, opacity, false);
      const mesh = new THREE.Mesh(this.planeGeo, mat);
      this.layFlat(mesh, pos, UP, 0.03);
      const most = radius * (0.6 + 0.4 * s);
      this.addTransient([mesh], life, (t) => {
        mesh.scale.setScalar(most * (0.15 + 0.85 * (1 - Math.pow(1 - t, 2.4))));
        mat.opacity = opacity * (1 - t) * (1 - t);
      });
    }
  }

  /**
   * A foe the player has put down: the fire of their oath goes out of them. Embers burst from the chest, a few
   * rise slowly like sparks off a dying fire, and a breath of ash hangs where they stood. `pos` is where they stood.
   */
  heroFall(pos: V3, strong = true): void {
    const chest = this.scratch2.set(pos.x, pos.y + 1.15, pos.z);
    const n = this.scaleCount(strong ? 30 : 18);
    for (let i = 0; i < n; i++) {
      this.glow.spawn({
        pos: chest,
        vel: this.randomDir(this.scratch).multiplyScalar(this.rand(2.5, 7.5)).setY(this.rand(1, 6)),
        life: this.rand(0.35, 0.8),
        size: [this.rand(0.1, 0.2), 0.02],
        color: [1, 0.62, 0.24],
        colorEnd: [0.55, 0.12, 0.04],
        gravity: 5,
        drag: 2.6,
      });
    }
    for (let i = 0, m = this.scaleCount(strong ? 14 : 8); i < m; i++) {
      this.glow.spawn({
        pos: this.scratch2.set(pos.x + this.rand(-0.35, 0.35), pos.y + this.rand(0.4, 1.6), pos.z + this.rand(-0.35, 0.35)),
        vel: this.scratch.set(this.rand(-0.3, 0.3), this.rand(1.2, 2.8), this.rand(-0.3, 0.3)),
        life: this.rand(1, 1.9),
        size: [this.rand(0.07, 0.13), 0.01],
        color: [1, 0.7, 0.3],
        colorEnd: [0.7, 0.2, 0.05],
        drag: 0.6,
      });
    }
    this.mist.spawn({ pos: this.scratch2.set(pos.x, pos.y + 0.9, pos.z), vel: this.scratch.set(0, 0.7, 0), life: 1.1, size: [0.9, 2.6], color: [0.42, 0.36, 0.32], alpha: 0.5 });
    this.flashLight(this.scratch2.set(pos.x, pos.y + 1.4, pos.z), 0xff9a4a, strong ? 46 : 28, 0.4);
  }

  /** Clears away everything in flight or fading, for a new sitting of play. */
  reset(): void {
    for (const view of this.bolts.values()) {
      this.scene.remove(view.group);
      view.ribbon.dispose();
    }
    this.bolts.clear();
    for (const strike of [...this.meteors.keys()]) this.clearMeteor(strike);
    for (const t of this.transients) t.dispose();
    this.transients.length = 0;
    for (const slot of this.lights) slot.life = slot.holder = 0;
    this.setTarget(null, 0);
    this.streaks.reset();
    this.shards.reset();
    this.decals?.reset();
  }

  setViewport(heightPixels: number, verticalFovDegrees: number): void {
    const k = heightPixels / (2 * Math.tan((verticalFovDegrees * Math.PI) / 360));
    this.glow.material.uniforms.pixelsPerMetre!.value = k;
    this.paint.material.uniforms.pixelsPerMetre!.value = k;
    this.mist.material.uniforms.pixelsPerMetre!.value = k;
    this.licks.material.uniforms.pixelsPerMetre!.value = k;
    this.fire.material.uniforms.pixelsPerMetre!.value = k;
    this.dust.material.uniforms.pixelsPerMetre!.value = k;
  }

  /** Runs effects so that even those out of sight are drawn once, which builds their shaders ahead of need. */
  warm(play: () => void): void {
    this.warming = true;
    play();
    this.warming = false;
  }

  /** Makes sure every effect's shader is compiled before the first shot, to avoid a hitch. */
  prewarm(): void {
    this.warming = true;
    const far = new THREE.Vector3(0, -200, 0);
    this.burst(far, UP, 1, FIRE);
    this.burst(far, UP, 1, FROST);
    this.scorch(far, UP, 1, 0.1);
    this.beam(far, far.clone().add(new THREE.Vector3(0, 0, 1)), 0);
    this.frostRing({ x: 0, y: -200, z: 0 }, 1);
    this.strawBurst(far);
    this.blink({ x: 0, y: -200, z: 0 }, { x: 0, y: -200, z: 2 });
    // The meteor's rock and comet ribbon have shaders of their own. Build them now, not on first cast.
    this.meteorCalled(-1, { x: 0, y: -200, z: 0 }, 1, 0.1, undefined, true);
    const warm = this.meteors.get(-1);
    const warmMeshes = warm ? [warm.group, warm.ribbon.mesh, warm.fill.mesh, warm.sigil.mesh, ...(warm.sweep ? [warm.sweep.mesh] : [])] : [];
    for (const o of warmMeshes) o.traverse((child) => (child.frustumCulled = false));
    this.warming = false;
  }

  update(sim: WorldView, alpha: number, dt: number, time: number): void {
    // Bolts in flight.
    for (const [id, view] of this.bolts) {
      const p = sim.projectiles.find((q) => q.id === id);
      if (!p) {
        // Timed out in the air with no impact.
        this.scene.remove(view.group);
        view.ribbon.dispose();
        this.bolts.delete(id);
        continue;
      }
      view.age += dt;
      const settle = Math.max(0, 1 - view.age / 0.12);
      drawnAt(p, alpha, this.scratch);
      const along = Math.max(view.lead, this.scratch.sub(view.origin).dot(view.dir));
      view.group.position.copy(view.origin).addScaledVector(view.dir, along).addScaledVector(view.side, settle * settle);
      view.group.rotation.z += dt * 14;
      // Small as it leaves the staff, so it never fills the screen, then full size.
      const grow = Math.min(1, view.age / 0.1);
      view.group.scale.setScalar(0.3 + 0.7 * grow);
      view.ribbon.step(view.group.position, dt, grow);
      const steps = view.age > 0.03 ? 2 : 0;
      for (let i = 0; i < steps; i++) {
        this.scratch2.copy(view.last).lerp(view.group.position, (i + 1) / steps);
        this.glow.spawn({ pos: this.scratch2, vel: this.randomDir(this.scratch).multiplyScalar(0.7), life: this.rand(0.16, 0.3), size: [0.08 + 0.16 * grow, 0.02], color: FIRE.mid, colorEnd: FIRE.cool, drag: 2 });
      }
      if (view.age > 0.04 && Math.random() < dt * 28) {
        this.streaks.spawn({
          pos: view.group.position,
          vel: this.randomDir(this.scratch).multiplyScalar(this.rand(1.2, 3.2)).addScaledVector(view.dir, -2),
          life: this.rand(0.12, 0.24),
          width: 0.035,
          stretch: 0.045,
          color: FIRE.hot,
          colorEnd: FIRE.cool,
          drag: 3,
        });
      }
      this.tongues(view.group.position, view.last, grow, dt);
      this.ambientLight(10000 + id, view.group.position, FIRE.light, 9, 0.08);
      view.last.copy(view.group.position);
    }

    // Meteors on their way down.
    for (const [strike, m] of this.meteors) {
      m.t = Math.min(1, m.t + dt / m.delay);
      const fall = m.t * m.t; // Speeds up as it falls.
      if (m.ride) ridePath(m.from, m.to, m.t, m.group.position);
      else m.group.position.lerpVectors(m.from, m.to, fall);
      m.group.rotation.x += dt * 5;
      m.group.rotation.z += dt * 3;
      m.fill.picture(m.t);
      m.turn += dt * (0.9 + m.t * 1.4);
      m.sigil.picture(1, m.turn);
      if (m.sweep) {
        m.sweep.picture(Math.max(0.06, 1 - m.t));
        const pulse = m.t > 0.7 ? 0.82 + 0.18 * Math.sin(time * 28) : 1;
        m.sweep.material.opacity = (0.65 + 0.35 * m.t) * pulse;
      }
      // Its fire and smoke would fill the eyes of whoever is riding it.
      if (!m.group.visible) continue;
      m.ribbon.step(m.group.position, dt);
      this.ambientLight(20000 + Math.abs(strike), m.group.position, FIRE.light, 28, 0.08);
      for (let i = 0; i < 3; i++) {
        this.glow.spawn({ pos: this.scratch2.copy(m.group.position).add(this.randomDir(this.scratch).multiplyScalar(0.8)), vel: this.randomDir(this.scratch).multiplyScalar(2), life: this.rand(0.3, 0.6), size: [1.3, 0.1], color: FIRE.mid, colorEnd: FIRE.cool, drag: 1 });
      }
      this.streaks.spawn({
        pos: this.scratch2.copy(m.group.position).add(this.randomDir(this.scratch).multiplyScalar(0.7)),
        vel: this.randomDir(this.scratch).multiplyScalar(4.5),
        life: this.rand(0.2, 0.4),
        width: 0.08,
        stretch: 0.05,
        color: FIRE.hot,
        colorEnd: FIRE.cool,
        drag: 1.5,
      });
      this.mist.spawn({ pos: m.group.position, vel: this.randomDir(this.scratch).multiplyScalar(1.5), life: 1.1, size: [0.9, 2.4], color: SMOKE, colorEnd: SMOKE_END, alpha: 0.4, drag: 1 });
      // The one `prewarm` makes has no impact to clear it away.
      if (strike < 0 && m.t >= 1) this.clearMeteor(strike);
    }

    // Aiming circle pulse.
    if (this.target.mesh.visible) {
      this.target.picture(1, time * 0.5);
      this.target.material.opacity = 0.7 + Math.sin(time * 7) * 0.14;
    }

    // Embers from the fire bowls.
    this.flameTimer -= dt;
    if (this.flameTimer <= 0) {
      this.flameTimer = 0.07;
      for (const at of this.flamePoints) {
        this.glow.spawn({ pos: this.scratch2.copy(at).add(this.scratch.set(this.rand(-0.2, 0.2), this.rand(0, 0.5), this.rand(-0.2, 0.2))), vel: this.scratch.set(this.rand(-0.3, 0.3), this.rand(0.8, 2.2), this.rand(-0.3, 0.3)), life: this.rand(0.5, 1.2), size: [0.12, 0.01], color: FIRE.mid, colorEnd: FIRE.cool });
      }
    }

    for (const slot of this.lent ? NO_LIGHTS : this.lights) {
      if (slot.holder) {
        // A held light never jumps: it eases to its level, and from it once it is let go.
        slot.hold -= dt;
        if (slot.hold <= 0) slot.life = Math.max(0, slot.life - dt);
        const waver = 1 + Math.sin(time * 13 + slot.holder) * 0.07 + Math.sin(time * 29 + slot.holder * 2.3) * 0.04;
        const aim = slot.peak * (slot.life / slot.maxLife) * waver;
        slot.light.intensity += (aim - slot.light.intensity) * (1 - Math.exp(-dt / 0.06));
        if (slot.life <= 0 && slot.light.intensity < 0.05) slot.holder = 0;
        continue;
      }
      slot.life = Math.max(0, slot.life - dt);
      slot.light.intensity = slot.peak * Math.pow(slot.life / slot.maxLife, 2);
    }
    for (let i = this.transients.length - 1; i >= 0; i--) {
      if (!this.transients[i]!.update(dt)) {
        this.transients[i]!.dispose();
        this.transients.splice(i, 1);
      }
    }
    this.glow.update(dt);
    this.paint.update(dt);
    this.streaks.update(dt);
    this.shards.update(dt);
    this.licks.update(dt);
    this.mist.update(dt);
    this.fire.update(dt);
    this.dust.update(dt);
    this.decals?.update(dt);
  }
}
