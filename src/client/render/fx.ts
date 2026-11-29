// Spell effects. The art rule: bold, simple shapes, and one dominant colour per
// ability, so you can always tell what hit you. Fire is orange, frost is cyan.
// They sit in a world of photographed stone under a low sun, so what is solid is lit
// like the world (ice is clear, faceted crystal), what is smoke is soft, and what is
// drawn on the ground is a ring of light and not a flat disc.

import * as THREE from 'three';
import type { Sim } from '../../sim/sim';
import type { Projectile } from '../../sim/types';
import type { V3 } from '../../sim/vec';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { blobGeo } from './geo';
import { rng } from './paint';
import { glowMap } from './viewmodel';

/** A six-sided crystal standing on its base, one unit tall. */
const crystalGeo = (): THREE.BufferGeometry => {
  const shaft = new THREE.CylinderGeometry(0.11, 0.2, 0.6, 6, 1).translate(0, 0.3, 0);
  const tip = new THREE.ConeGeometry(0.11, 0.4, 6, 1).translate(0, 0.8, 0);
  const geo = mergeGeometries([shaft.toNonIndexed(), tip.toNonIndexed()]);
  geo.computeVertexNormals();
  return geo;
};

const canvasMap = (size: number, draw: (g: CanvasRenderingContext2D, mid: number) => void): THREE.CanvasTexture => {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size / 2);
  const texture = new THREE.CanvasTexture(c);
  texture.anisotropy = 8;
  return texture;
};

let sigilTexture: THREE.Texture | null = null;
/** A circle of power drawn on the ground in light: a bright rim, measured marks, and finer rings within. */
const sigilMap = (): THREE.Texture =>
  (sigilTexture ??= canvasMap(512, (g, mid) => {
    const glow = g.createRadialGradient(mid, mid, 0, mid, mid, mid);
    glow.addColorStop(0, 'rgba(255,255,255,0)');
    glow.addColorStop(0.6, 'rgba(255,255,255,0.05)');
    glow.addColorStop(0.9, 'rgba(255,255,255,0.3)');
    glow.addColorStop(0.955, 'rgba(255,255,255,0.75)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, mid * 2, mid * 2);
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    for (const [r, w] of [[0.95, 5], [0.8, 2], [0.56, 1.5], [0.52, 1.5]] as const) {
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
      g.lineTo(mid + Math.cos(a) * mid * 0.95, mid + Math.sin(a) * mid * 0.95);
      g.stroke();
    }
    // Four tongues of flame pointing in from the inner ring.
    g.fillStyle = 'rgba(255,255,255,0.8)';
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const at = (r: number, turn: number): [number, number] => [mid + Math.cos(a + turn) * mid * r, mid + Math.sin(a + turn) * mid * r];
      g.beginPath();
      g.moveTo(...at(0.52, -0.09));
      g.lineTo(...at(0.3, 0));
      g.lineTo(...at(0.52, 0.09));
      g.closePath();
      g.fill();
    }
  }));

let heatTexture: THREE.Texture | null = null;
/** A pool of heat on the ground: faint in the middle and strongest toward its edge. */
const heatMap = (): THREE.Texture =>
  (heatTexture ??= canvasMap(256, (g, mid) => {
    const heat = g.createRadialGradient(mid, mid, 0, mid, mid, mid);
    heat.addColorStop(0, 'rgba(255,255,255,0.22)');
    heat.addColorStop(0.7, 'rgba(255,255,255,0.4)');
    heat.addColorStop(0.93, 'rgba(255,255,255,0.8)');
    heat.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = heat;
    g.fillRect(0, 0, mid * 2, mid * 2);
  }));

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
  vTint = tint;
}
`;
const PARTICLE_FRAG = /* glsl */ `
uniform float softness;
varying vec4 vTint;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.5 - softness, d);
  if (a * vTint.a < 0.004) discard;
  gl_FragColor = vec4(vTint.rgb, vTint.a * a);
}
`;

interface ParticleSpec {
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

class Particles {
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
  private cursor = 0;
  readonly material: THREE.ShaderMaterial;

  constructor(max: number, additive: boolean, softness = additive ? 0.5 : 0.12) {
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
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('tint', new THREE.BufferAttribute(this.tint, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      uniforms: { pixelsPerMetre: { value: 800 }, softness: { value: softness } },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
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
    }
    const g = this.points.geometry;
    g.getAttribute('position').needsUpdate = true;
    g.getAttribute('tint').needsUpdate = true;
    g.getAttribute('size').needsUpdate = true;
  }
}

// ------------------------------------------------------------- palettes

type RGB = [number, number, number];

/**
 * One ability colour, in two forms. `hot / mid / cool` are for things that
 * glow and add light to what is behind them (sparks, halos). `paint*` are for
 * solid shapes (rings, beams, fireballs), which have to stay bold and
 * saturated against a bright daytime scene. All values are linear light.
 */
interface Palette {
  hot: RGB;
  mid: RGB;
  cool: RGB;
  paintHot: RGB;
  paintMid: RGB;
  paintCool: RGB;
  light: number;
}
const FIRE: Palette = {
  hot: [1.6, 0.75, 0.16], mid: [1.3, 0.3, 0.03], cool: [0.6, 0.06, 0.01],
  paintHot: [1.0, 0.72, 0.2], paintMid: [1.0, 0.27, 0.02], paintCool: [0.72, 0.08, 0.01],
  light: 0xff8a3c,
};
const FROST: Palette = {
  hot: [0.7, 1.3, 1.7], mid: [0.1, 0.6, 1.4], cool: [0.03, 0.2, 0.8],
  paintHot: [0.82, 0.96, 1.0], paintMid: [0.25, 0.72, 1.0], paintCool: [0.06, 0.32, 0.85],
  light: 0x6fd0ff,
};
const SMOKE: [number, number, number] = [0.2, 0.17, 0.16];
const SMOKE_END: [number, number, number] = [0.5, 0.46, 0.43];

interface Transient {
  /** Returns false when finished. */
  update(dt: number): boolean;
  dispose(): void;
}

interface BoltView {
  group: THREE.Group;
  /** Where the true bolt started (the eye) and the way it flies. */
  origin: THREE.Vector3;
  dir: THREE.Vector3;
  /** How far along that line the staff tip is, and how far to its side. */
  lead: number;
  side: THREE.Vector3;
  age: number;
  last: THREE.Vector3;
}

const UP = new THREE.Vector3(0, 1, 0);
const tv = (v: V3): THREE.Vector3 => new THREE.Vector3(v.x, v.y, v.z);

export class Effects {
  private readonly glow = new Particles(2600, true);
  /** Solid scraps: straw, cloth, chips of rock. */
  private readonly paint = new Particles(900, false, 0.2);
  /** Smoke, dust and cold mist: soft all the way to the edge. */
  private readonly mist = new Particles(500, false, 0.5);
  private readonly transients: Transient[] = [];
  private readonly bolts = new Map<number, BoltView>();
  private readonly meteors = new Map<number, { group: THREE.Group; marker: THREE.Group; from: THREE.Vector3; to: THREE.Vector3; t: number; delay: number; fill: THREE.Mesh; sigil: THREE.Mesh }>();
  private readonly lights: Array<{ light: THREE.PointLight; life: number; maxLife: number; peak: number }> = [];
  private readonly target = new THREE.Group();
  private readonly targetRing: THREE.Mesh;
  private readonly targetSpin: THREE.Mesh;
  private readonly targetSigil: THREE.Mesh;
  private readonly random = rng(99);
  private flameTimer = 0;
  private warming = false;
  private readonly scratch = new THREE.Vector3();
  private readonly scratch2 = new THREE.Vector3();

  // Shared shapes.
  private readonly ringGeo = new THREE.RingGeometry(0.88, 1, 56);
  private readonly thinRingGeo = new THREE.RingGeometry(0.955, 1, 72);
  private readonly ballGeo = new THREE.IcosahedronGeometry(1, 1);
  private readonly discGeo = new THREE.CircleGeometry(1, 40);
  /** A square two units across, for pictures drawn on the ground. */
  private readonly planeGeo = new THREE.PlaneGeometry(2, 2);
  private readonly beamGeo = new THREE.CylinderGeometry(1, 0.1, 1, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
  private readonly boltGeo = new THREE.OctahedronGeometry(1, 1).scale(0.6, 0.6, 1.6);
  private readonly shardGeo = crystalGeo();
  private readonly rockGeo = blobGeo(1, 1, 0.22, 5);
  private readonly tongueGeo = new THREE.ConeGeometry(1, 1, 6, 1, true).translate(0, 0.5, 0);
  /** Clear ice in flat facets: it mirrors the sky, and carries a little light of its own so it reads in shadow. */
  private readonly iceMat = new THREE.MeshStandardMaterial({ color: 0xc4e6ff, roughness: 0.12, metalness: 0.2, emissive: 0x2b86d6, emissiveIntensity: 0.5, flatShading: true, transparent: true, opacity: 0.92 });

  constructor(
    private readonly scene: THREE.Scene,
    private readonly flamePoints: THREE.Vector3[],
  ) {
    scene.add(this.glow.points, this.paint.points, this.mist.points);
    for (let i = 0; i < 2; i++) {
      const light = new THREE.PointLight(0xff8a3c, 0, 16, 2);
      scene.add(light);
      this.lights.push({ light, life: 0, maxLife: 1, peak: 0 });
    }
    // Ground marker shown while aiming the meteor.
    this.targetRing = new THREE.Mesh(this.thinRingGeo, this.flatMat(FIRE.paintMid, 0.95, false));
    this.targetSpin = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.535, 6, 1), this.flatMat(FIRE.paintHot, 0.9, false));
    this.targetSigil = new THREE.Mesh(this.planeGeo, this.drawnMat(sigilMap(), FIRE.paintHot, 0.7));
    for (const m of [this.targetRing, this.targetSpin, this.targetSigil]) m.rotation.x = -Math.PI / 2;
    this.target.add(this.targetRing, this.targetSpin, this.targetSigil);
    this.target.visible = false;
    scene.add(this.target);
  }

  private flatMat(color: readonly [number, number, number], opacity: number, additive = true): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({
      color: new THREE.Color(color[0], color[1], color[2]),
      transparent: true,
      opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
  }

  /** For a picture laid on the ground: a circle of light, a pool of heat, a scorch. */
  private drawnMat(map: THREE.Texture, color: readonly [number, number, number], opacity: number, additive = true): THREE.MeshBasicMaterial {
    const mat = this.flatMat(color, opacity, additive);
    mat.map = map;
    return mat;
  }

  private sprite(color: readonly [number, number, number], size: number): THREE.Sprite {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowMap(), color: new THREE.Color(color[0], color[1], color[2]), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }),
    );
    s.scale.setScalar(size);
    return s;
  }

  private rand(lo: number, hi: number): number {
    return lo + (hi - lo) * this.random();
  }

  private randomDir(out: THREE.Vector3, around?: THREE.Vector3, spread = 1): THREE.Vector3 {
    out.set(this.rand(-1, 1), this.rand(-1, 1), this.rand(-1, 1)).normalize();
    if (around) {
      if (out.dot(around) < 0) out.reflect(around);
      out.lerp(around, 1 - spread).normalize();
    }
    return out;
  }

  private addTransient(objects: THREE.Object3D[], life: number, step: (t: number, dt: number) => void): void {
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
            if (material && material !== this.iceMat) material.dispose();
          });
        }
      },
    });
  }

  flashLight(pos: THREE.Vector3, color: THREE.ColorRepresentation, peak: number, life: number): void {
    const slot = this.lights.reduce((a, b) => (a.life <= b.life ? a : b));
    slot.light.position.copy(pos);
    slot.light.color.set(color);
    slot.life = slot.maxLife = life;
    slot.peak = peak;
  }

  /** Orients a flat shape (built facing +Z) to lie on a surface. */
  private layFlat(obj: THREE.Object3D, pos: THREE.Vector3, normal: THREE.Vector3, lift = 0.04): void {
    obj.position.copy(pos).addScaledVector(normal, lift);
    obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
  }

  // --------------------------------------------------------- cinder bolt

  /** Starts drawing a bolt from the staff's ember; it eases onto its true path. */
  boltFired(p: Projectile, muzzle: THREE.Vector3, origin: THREE.Vector3): void {
    const group = new THREE.Group();
    const core = new THREE.Mesh(this.boltGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(...FIRE.paintHot), toneMapped: false }));
    core.scale.setScalar(0.19);
    const shell = new THREE.Mesh(this.boltGeo, this.flatMat(FIRE.paintMid, 0.8, false));
    shell.scale.setScalar(0.3);
    group.add(core, shell, this.sprite(FIRE.mid, 1.1));
    group.scale.setScalar(0.3);
    group.lookAt(p.dir.x, p.dir.y, p.dir.z);
    group.position.copy(muzzle);
    this.scene.add(group);
    const dir = tv(p.dir);
    const lead = muzzle.clone().sub(origin).dot(dir);
    const side = muzzle.clone().sub(origin).addScaledVector(dir, -lead);
    this.bolts.set(p.id, { group, origin: origin.clone(), dir, lead, side, age: 0, last: muzzle.clone() });
    // Muzzle puff.
    for (let i = 0; i < 6; i++) {
      this.glow.spawn({ pos: muzzle, vel: this.randomDir(this.scratch, tv(p.dir), 0.6).multiplyScalar(this.rand(1, 4)), life: this.rand(0.1, 0.2), size: [0.07, 0.01], color: FIRE.mid, colorEnd: FIRE.cool, drag: 4 });
    }
  }

  /** A burst at a point: flash, a ring that shows the blast size, sparks and smoke. */
  burst(pos: THREE.Vector3, normal: THREE.Vector3, radius: number, palette: Palette, power = 1): void {
    const flash = this.sprite(palette.hot, radius * 1.3);
    flash.position.copy(pos).addScaledVector(normal, 0.2);
    const ring = new THREE.Mesh(this.ringGeo, this.flatMat(palette.paintMid, 0.95, false));
    this.layFlat(ring, pos, normal, 0.06);
    // A two-tone fireball: a darker shell around a bright heart.
    const ball = new THREE.Mesh(this.ballGeo, this.flatMat(palette.paintMid, 0.9, false));
    const heart = new THREE.Mesh(this.ballGeo, this.flatMat(palette.paintHot, 1, false));
    ball.position.copy(pos);
    heart.position.copy(pos);
    ball.rotation.set(this.rand(0, 6), this.rand(0, 6), 0);
    ball.renderOrder = 12;
    heart.renderOrder = 13;
    this.addTransient([flash, ring, ball, heart], 0.4, (t) => {
      const out = 1 - Math.pow(1 - t, 3);
      ring.scale.setScalar(0.3 + (radius - 0.3) * out);
      (ring.material as THREE.MeshBasicMaterial).opacity = 0.95 * (1 - t) * (1 - t);
      flash.scale.setScalar(radius * (1.3 + t * 1.2));
      flash.material.opacity = Math.max(0, 0.8 - t * 2.6);
      const puff = radius * 0.4 * (0.45 + out * 0.55);
      ball.scale.setScalar(puff);
      heart.scale.setScalar(puff * 0.66 * Math.max(0.01, 1 - t * 1.5));
      (ball.material as THREE.MeshBasicMaterial).opacity = 0.9 * Math.max(0, 1 - t * 1.9);
      (heart.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t * 2.4);
    });
    const sparks = Math.round(14 * power);
    for (let i = 0; i < sparks; i++) {
      this.glow.spawn({
        pos,
        vel: this.randomDir(this.scratch, normal, 0.95).multiplyScalar(this.rand(3, 9) * Math.sqrt(power)),
        life: this.rand(0.3, 0.7),
        size: [this.rand(0.1, 0.2), 0.01],
        color: palette.hot,
        colorEnd: palette.cool,
        gravity: 11,
        drag: 1.6,
      });
    }
    if (palette === FIRE) {
      for (let i = 0; i < Math.round(4 * power); i++) {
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
    }
    this.flashLight(this.scratch2.copy(pos).addScaledVector(normal, 0.5), palette.light, 34 * power, 0.22);
  }

  /** A dark scorch that fades from the ground. */
  scorch(pos: THREE.Vector3, normal: THREE.Vector3, radius: number, life = 5): void {
    const mark = new THREE.Mesh(this.planeGeo, this.drawnMat(glowMap(), [0.05, 0.035, 0.03], 0.85, false));
    this.layFlat(mark, pos, normal, 0.025);
    mark.scale.setScalar(radius * 1.5);
    mark.rotateZ(this.rand(0, 6));
    this.addTransient([mark], life, (t) => {
      (mark.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - t * t);
    });
  }

  boltImpact(projectileId: number, pos: V3, normal: V3, burstRadius: number): void {
    const view = this.bolts.get(projectileId);
    if (view) {
      this.scene.remove(view.group);
      this.bolts.delete(projectileId);
    }
    const p = tv(pos), n = tv(normal);
    this.burst(p, n, burstRadius, FIRE);
    if (n.y > 0.5) this.scorch(p, n, 0.9);
  }

  // ---------------------------------------------------------- flame lance

  beam(from: THREE.Vector3, to: THREE.Vector3, charge: number): void {
    const length = from.distanceTo(to);
    const width = 0.07 + charge * 0.13;
    const core = new THREE.Mesh(this.beamGeo, this.flatMat([1.25, 1.0, 0.45], 1, false));
    const sheath = new THREE.Mesh(this.beamGeo, this.flatMat(FIRE.paintMid, 0.75, false));
    sheath.renderOrder = 12;
    core.renderOrder = 13;
    const muzzle = this.sprite(FIRE.hot, 0.3 + charge * 0.3);
    muzzle.position.copy(from);
    for (const m of [core, sheath]) {
      m.position.copy(from);
      m.lookAt(to);
    }
    this.addTransient([core, sheath, muzzle], 0.34, (t) => {
      const k = Math.pow(1 - t, 1.6);
      core.scale.set(width * k, width * k, length);
      sheath.scale.set(width * 2.6 * (0.5 + k * 0.5), width * 2.6 * (0.5 + k * 0.5), length);
      (sheath.material as THREE.MeshBasicMaterial).opacity = 0.75 * k;
      (core.material as THREE.MeshBasicMaterial).opacity = Math.min(1, k * 2);
      muzzle.material.opacity = Math.max(0, 1 - t * 2.5);
    });
    const dir = this.scratch2.copy(to).sub(from).normalize();
    const steps = Math.min(60, Math.floor(length / 1.1));
    for (let i = 1; i <= steps; i++) {
      const at = new THREE.Vector3().copy(from).addScaledVector(dir, (i / steps) * length);
      this.glow.spawn({ pos: at, vel: this.randomDir(this.scratch).multiplyScalar(this.rand(0.3, 1.6)), life: this.rand(0.3, 0.7), size: [0.1 + charge * 0.14, 0.01], color: FIRE.mid, colorEnd: FIRE.cool, drag: 2 });
    }
    this.burst(to.clone(), dir.clone().negate(), 0.9 + charge * 0.8, FIRE, 0.7 + charge);
    this.flashLight(from, 0xffa040, 10 + charge * 14, 0.25);
  }

  /** Embers drawn into the staff while the lance charges. */
  chargeTick(muzzle: THREE.Vector3, charge: number, dt: number): void {
    if (this.random() > dt * (30 + charge * 60)) return;
    const offset = this.randomDir(this.scratch).multiplyScalar(this.rand(0.25, 0.5));
    const start = this.scratch2.copy(muzzle).add(offset);
    this.glow.spawn({ pos: start, vel: offset.multiplyScalar(-3.4), life: 0.16, size: [0.03, 0.09 + charge * 0.08], color: FIRE.mid, colorEnd: FIRE.hot });
  }

  // ----------------------------------------------------------- frost ring

  frostRing(pos: V3, radius: number): void {
    const p = tv(pos);
    const ring = new THREE.Mesh(this.ringGeo, this.flatMat(FROST.paintHot, 1, false));
    const fill = new THREE.Mesh(this.planeGeo, this.drawnMat(heatMap(), FROST.paintMid, 0.5));
    for (const m of [ring, fill]) {
      m.rotation.x = -Math.PI / 2;
      m.position.copy(p).setY(p.y + 0.06);
    }
    const shards: THREE.Mesh[] = [];
    const count = 16;
    /** One crystal, leaning out from the middle of the ring. */
    const crystal = (a: number, out: number, lean: number, tall: number, wide: number): void => {
      const shard = new THREE.Mesh(this.shardGeo, this.iceMat);
      shard.position.set(p.x + Math.cos(a) * out, p.y - 0.04, p.z + Math.sin(a) * out);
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
    this.addTransient([ring, fill, ...shards], 1.25, (t) => {
      const grow = Math.min(1, t / 0.2);
      const out = 1 - Math.pow(1 - grow, 3);
      ring.scale.setScalar(radius * out);
      fill.scale.setScalar(radius * out);
      (ring.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t * 1.6);
      (fill.material as THREE.MeshBasicMaterial).opacity = 0.5 * Math.max(0, 1 - t * 1.6);
      const rise = Math.min(1, Math.max(0, (t - 0.12) / 0.1));
      const sink = Math.min(1, Math.max(0, (t - 0.75) / 0.25));
      for (const s of shards) s.scale.set(s.userData.w, Math.max(0.001, s.userData.h * rise * (1 - sink * sink)), s.userData.w);
    });
    for (let i = 0; i < 46; i++) {
      const a = this.rand(0, Math.PI * 2);
      const speed = radius / 0.22 * this.rand(0.5, 1);
      this.glow.spawn({ pos: this.scratch2.set(p.x, p.y + this.rand(0.1, 0.7), p.z), vel: this.scratch.set(Math.cos(a) * speed, this.rand(0, 2), Math.sin(a) * speed), life: this.rand(0.25, 0.5), size: [0.2, 0.02], color: FROST.hot, colorEnd: FROST.cool, drag: 4 });
    }
    for (let i = 0; i < 14; i++) {
      const a = this.rand(0, Math.PI * 2);
      this.mist.spawn({ pos: this.scratch2.set(p.x + Math.cos(a) * radius * 0.8, p.y + 0.3, p.z + Math.sin(a) * radius * 0.8), vel: this.scratch.set(Math.cos(a), this.rand(0.6, 1.6), Math.sin(a)), life: this.rand(0.7, 1.2), size: [0.5, 1.6], color: [0.8, 0.92, 1], colorEnd: [0.95, 0.98, 1], alpha: 0.3, drag: 1.5 });
    }
    this.flashLight(this.scratch2.copy(p).setY(p.y + 1), 0x6fd0ff, 46, 0.35);
  }

  // ------------------------------------------------------------- emberstep

  blink(from: V3, to: V3): void {
    const a = tv(from).setY(from.y + 0.95), b = tv(to).setY(to.y + 0.95);
    for (const at of [a, b]) {
      for (let i = 0; i < 26; i++) {
        this.glow.spawn({ pos: this.scratch2.copy(at).add(this.randomDir(this.scratch).multiplyScalar(this.rand(0, 0.5))), vel: this.randomDir(this.scratch).multiplyScalar(this.rand(0.5, 3.4)).setY(this.rand(0.5, 3)), life: this.rand(0.35, 0.8), size: [this.rand(0.1, 0.22), 0.01], color: FIRE.hot, colorEnd: FIRE.cool, drag: 2.4, gravity: -2 });
      }
    }
    const streak = new THREE.Mesh(this.beamGeo, this.flatMat(FIRE.paintMid, 0.6, false));
    streak.position.copy(a);
    streak.lookAt(b);
    const length = a.distanceTo(b);
    this.addTransient([streak], 0.22, (t) => {
      streak.scale.set(0.34 * (1 - t), 0.6 * (1 - t), length);
      (streak.material as THREE.MeshBasicMaterial).opacity = 0.6 * (1 - t);
    });
  }

  // ------------------------------------------------------------ cinderfall

  /** Shows or hides the aiming circle on the ground. */
  setTarget(pos: V3 | null, radius: number): void {
    this.target.visible = pos !== null;
    if (!pos) return;
    this.target.position.set(pos.x, pos.y + 0.07, pos.z);
    this.target.scale.setScalar(radius);
  }

  meteorCalled(strike: number, pos: V3, radius: number, delay: number): void {
    const to = tv(pos);
    const from = to.clone().add(new THREE.Vector3(-17, 62, 21));
    const group = new THREE.Group();
    const rock = new THREE.Mesh(this.rockGeo, new THREE.MeshStandardMaterial({ color: 0x2a1c18, roughness: 0.9, emissive: 0xff4a12, emissiveIntensity: 1.6 }));
    rock.scale.setScalar(1.15);
    const fire = new THREE.Mesh(this.rockGeo, this.flatMat(FIRE.paintMid, 0.8, false));
    fire.scale.setScalar(1.7);
    const heat = new THREE.Mesh(this.rockGeo, this.flatMat(FIRE.paintHot, 0.9, false));
    heat.scale.setScalar(1.38);
    group.add(rock, heat, fire, this.sprite(FIRE.mid, 7));
    group.position.copy(from);
    const marker = new THREE.Group();
    const ring = new THREE.Mesh(this.thinRingGeo, this.flatMat(FIRE.paintHot, 1, false));
    const fill = new THREE.Mesh(this.planeGeo, this.drawnMat(heatMap(), FIRE.paintMid, 0.6, false));
    const sigil = new THREE.Mesh(this.planeGeo, this.drawnMat(sigilMap(), FIRE.paintHot, 0.9));
    for (const m of [ring, fill, sigil]) m.rotation.x = -Math.PI / 2;
    ring.scale.setScalar(radius);
    sigil.scale.setScalar(radius);
    sigil.position.y = 0.02;
    marker.add(ring, fill, sigil);
    marker.position.copy(to).setY(to.y + 0.08);
    this.scene.add(group, marker);
    this.meteors.set(strike, { group, marker, from, to, t: 0, delay, fill, sigil });
  }

  meteorLanded(strike: number, pos: V3, radius: number): void {
    const m = this.meteors.get(strike);
    if (m) {
      this.scene.remove(m.group, m.marker);
      this.meteors.delete(strike);
    }
    const p = tv(pos);
    this.burst(p, UP, radius, FIRE, 4.5);
    this.scorch(p, UP, radius * 0.72, 8);
    // A second, slower shockwave and a crown of flame tongues that opens like a flower.
    const wave = new THREE.Mesh(this.ringGeo, this.flatMat(FIRE.paintHot, 0.9, false));
    wave.rotation.x = -Math.PI / 2;
    wave.position.copy(p).setY(p.y + 0.12);
    const tongues: { mesh: THREE.Mesh; wide: number; tall: number; glow: number }[] = [];
    for (let i = 0; i < 8; i++) {
      const middle = i === 0;
      const hot = middle || i % 3 === 0;
      const glow = hot ? 0.9 : 0.78;
      const mesh = new THREE.Mesh(this.tongueGeo, this.flatMat(hot ? FIRE.paintHot : FIRE.paintMid, glow, false));
      const a = (i / 7) * Math.PI * 2 + this.rand(-0.25, 0.25);
      const out = middle ? 0 : radius * this.rand(0.2, 0.42);
      const lean = middle ? 0 : this.rand(0.16, 0.34);
      mesh.position.set(p.x + Math.cos(a) * out, p.y, p.z + Math.sin(a) * out);
      mesh.rotation.set(Math.sin(a) * lean, 0, -Math.cos(a) * lean);
      mesh.renderOrder = hot ? 13 : 12;
      tongues.push({ mesh, wide: radius * (middle ? 0.2 : this.rand(0.1, 0.17)), tall: middle ? 7.5 : this.rand(3.2, 5.6), glow });
    }
    this.addTransient([wave, ...tongues.map((f) => f.mesh)], 0.8, (t) => {
      wave.scale.setScalar(radius * (0.2 + 1.25 * (1 - Math.pow(1 - t, 2))));
      (wave.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - t);
      const rise = 1 - Math.pow(1 - t, 3);
      const thin = 1 - t * 0.75;
      for (const f of tongues) {
        f.mesh.scale.set(f.wide * thin, Math.max(0.01, f.tall * rise), f.wide * thin);
        (f.mesh.material as THREE.MeshBasicMaterial).opacity = f.glow * Math.pow(1 - t, 1.5);
      }
    });
    for (let i = 0; i < 18; i++) {
      const a = this.rand(0, Math.PI * 2);
      this.paint.spawn({ pos: this.scratch2.copy(p).setY(p.y + 0.4), vel: this.scratch.set(Math.cos(a) * this.rand(2, 9), this.rand(5, 13), Math.sin(a) * this.rand(2, 9)), life: this.rand(0.8, 1.5), size: [this.rand(0.18, 0.4), 0.1], color: [0.3, 0.2, 0.18], gravity: 20, alpha: 1 });
    }
    this.flashLight(this.scratch2.copy(p).setY(p.y + 2), 0xff8a3c, 260, 0.6);
  }

  // ----------------------------------------------------------------- misc

  /** Straw and cloth scraps when a dummy is defeated. */
  strawBurst(pos: THREE.Vector3): void {
    for (let i = 0; i < 26; i++) {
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

  /** A small puff of sparks where a spell touches a body. */
  hitSpark(pos: V3, frost = false): void {
    const palette = frost ? FROST : FIRE;
    for (let i = 0; i < 7; i++) {
      this.glow.spawn({ pos: tv(pos), vel: this.randomDir(this.scratch).multiplyScalar(this.rand(1.5, 5)), life: this.rand(0.15, 0.35), size: [0.16, 0.01], color: palette.hot, colorEnd: palette.cool, drag: 3 });
    }
  }

  setViewport(heightPixels: number, verticalFovDegrees: number): void {
    const k = heightPixels / (2 * Math.tan((verticalFovDegrees * Math.PI) / 360));
    this.glow.material.uniforms.pixelsPerMetre!.value = k;
    this.paint.material.uniforms.pixelsPerMetre!.value = k;
    this.mist.material.uniforms.pixelsPerMetre!.value = k;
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
    this.warming = false;
  }

  update(sim: Sim, alpha: number, dt: number, time: number): void {
    // Bolts in flight.
    for (const [id, view] of this.bolts) {
      const p = sim.projectiles.find((q) => q.id === id);
      if (!p) {
        // Timed out in the air with no impact.
        this.scene.remove(view.group);
        this.bolts.delete(id);
        continue;
      }
      view.age += dt;
      const settle = Math.max(0, 1 - view.age / 0.12);
      this.scratch.set(
        p.prevPos.x + (p.pos.x - p.prevPos.x) * alpha,
        p.prevPos.y + (p.pos.y - p.prevPos.y) * alpha,
        p.prevPos.z + (p.pos.z - p.prevPos.z) * alpha,
      );
      const along = Math.max(view.lead, this.scratch.sub(view.origin).dot(view.dir));
      view.group.position.copy(view.origin).addScaledVector(view.dir, along).addScaledVector(view.side, settle * settle);
      view.group.rotation.z += dt * 14;
      // Small as it leaves the staff, so it never fills the screen, then full size.
      const grow = Math.min(1, view.age / 0.1);
      view.group.scale.setScalar(0.3 + 0.7 * grow);
      const steps = view.age > 0.03 ? 3 : 0;
      for (let i = 0; i < steps; i++) {
        this.scratch2.copy(view.last).lerp(view.group.position, (i + 1) / steps);
        this.glow.spawn({ pos: this.scratch2, vel: this.randomDir(this.scratch).multiplyScalar(0.7), life: this.rand(0.16, 0.3), size: [0.08 + 0.16 * grow, 0.02], color: FIRE.mid, colorEnd: FIRE.cool, drag: 2 });
      }
      view.last.copy(view.group.position);
    }

    // Meteors on their way down.
    for (const m of this.meteors.values()) {
      m.t = Math.min(1, m.t + dt / m.delay);
      const fall = m.t * m.t; // Speeds up as it falls.
      m.group.position.lerpVectors(m.from, m.to, fall);
      m.group.rotation.x += dt * 5;
      m.group.rotation.z += dt * 3;
      m.fill.scale.setScalar((m.marker.children[0] as THREE.Mesh).scale.x * m.t);
      m.sigil.rotation.z += dt * 0.9;
      for (let i = 0; i < 3; i++) {
        this.glow.spawn({ pos: this.scratch2.copy(m.group.position).add(this.randomDir(this.scratch).multiplyScalar(0.8)), vel: this.randomDir(this.scratch).multiplyScalar(2), life: this.rand(0.3, 0.6), size: [1.3, 0.1], color: FIRE.mid, colorEnd: FIRE.cool, drag: 1 });
      }
      this.mist.spawn({ pos: m.group.position, vel: this.randomDir(this.scratch).multiplyScalar(1.5), life: 1.1, size: [0.9, 2.4], color: SMOKE, colorEnd: SMOKE_END, alpha: 0.4, drag: 1 });
    }

    // Aiming circle pulse.
    if (this.target.visible) {
      this.targetSpin.rotation.z = time * 1.4;
      this.targetSigil.rotation.z = -time * 0.5;
      const pulse = 0.75 + Math.sin(time * 7) * 0.2;
      (this.targetRing.material as THREE.MeshBasicMaterial).opacity = pulse;
    }

    // Embers from the fire bowls.
    this.flameTimer -= dt;
    if (this.flameTimer <= 0) {
      this.flameTimer = 0.07;
      for (const at of this.flamePoints) {
        this.glow.spawn({ pos: this.scratch2.copy(at).add(this.scratch.set(this.rand(-0.2, 0.2), this.rand(0, 0.5), this.rand(-0.2, 0.2))), vel: this.scratch.set(this.rand(-0.3, 0.3), this.rand(0.8, 2.2), this.rand(-0.3, 0.3)), life: this.rand(0.5, 1.2), size: [0.12, 0.01], color: FIRE.mid, colorEnd: FIRE.cool });
      }
    }

    for (const slot of this.lights) {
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
    this.mist.update(dt);
  }
}
