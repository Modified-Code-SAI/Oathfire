// Grass that parts around whoever walks through it. A hero wading through a lawn or a field of wheat pushes the
// blades aside and treads them down, and they lie flat behind for a few seconds before springing back up, so a
// hero running across a meadow leaves a path that closes up after them. Everyone counts: heroes, summons and
// training dummies, the player's own feet included.
//
// The trodden ground is kept in a small picture of the land around the eye (`TRAIL_SPAN` metres across, in
// squares of a quarter metre), drawn again on the graphics card each frame from the last one: what was trodden
// springs back up a little, and the feet of the nearest few are pressed in. Each square holds how far down the
// grass there is trodden, which way it lies (forward the way the feet went, and out from under them), and the
// height of the feet that trod it, so feet on a wall walk above a lawn press nothing on it. Grass and wheat look
// up the square under their own root (see `SWAY_ONLY` in real.ts). The picture follows the eye in whole squares,
// so nothing it holds is smeared as it goes.

import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import type { Unit } from '../../sim/types';
import { realGlobals } from './real';

/** How many metres across the trodden ground around the eye is; past half of this, grass is not trodden. */
export const TRAIL_SPAN = 64;
/**
 * How far past a body's own edge its feet reach into the grass, in metres, when trampling is weakest and when it
 * is strongest (`realGlobals.push`, 0 to 1, picks between them).
 */
export const TRAMPLE_REACH: readonly [number, number] = [0.15, 0.5];
/** How many feet are pressed into the trodden ground each frame: the nearest this many to the eye. */
export const FEET = 16;
/** Squares across the trodden ground's picture, each way. */
export const TRAIL_CELLS = 256;
/**
 * How long trodden grass takes to spring all the way back up, in seconds, when trampling is weakest and when it
 * is strongest (`realGlobals.push`, 0 to 1, picks between them).
 */
export const SPRING_BACK: readonly [number, number] = [1.5, 5];

const PASS = /* glsl */ `
uniform sampler2D before;
// How far the picture has moved since the last frame (a fraction of it each way), and how much trodden grass
// springs back up this frame.
uniform vec2 shift;
uniform float rise;
// Where the middle of the picture is (x, z) and how many metres across it is.
uniform vec3 at;
// How far past a body's own edge its feet reach.
uniform float wide;
uniform vec4 feet[${FEET}];
uniform vec2 ways[${FEET}];
varying vec2 vUv;
void main() {
  vec2 back = vUv + shift;
  bool kept = back.x > 0.0 && back.x < 1.0 && back.y > 0.0 && back.y < 1.0;
  vec4 was = kept ? texture2D(before, back) : vec4(0.0);
  vec2 lie = was.rg;
  float trod = max(was.b - rise, 0.0);
  float height = was.a;
  vec2 here = at.xy + (vUv - 0.5) * at.z;
  for (int i = 0; i < ${FEET}; i++) {
    vec4 f = feet[i];
    if (f.w <= 0.0) continue;
    vec2 off = here - f.xz;
    float gap = length(off);
    float reach = f.w + wide;
    float press = 1.0 - smoothstep(reach * 0.45, reach, gap);
    if (press > trod) {
      // Forward the way the feet are going, and out from under them, more so toward the edge.
      vec2 outward = off / max(gap, 0.05);
      lie = normalize(ways[i] * 0.8 + outward * (0.3 + 0.7 * smoothstep(0.0, reach, gap)) + vec2(1e-4, 0.0));
      trod = press;
      height = f.y;
    }
  }
  gl_FragColor = vec4(lie, trod, height);
}
`;

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** The feet pressed in this frame (x, y, z, and the width of the body above them; 0 for none) and the way each is going. */
export const feet = Array.from({ length: FEET }, () => new THREE.Vector4());
const ways = Array.from({ length: FEET }, () => new THREE.Vector2());

const near: { at: THREE.Vector3; way: THREE.Vector2; reach: number; far: number }[] = Array.from({ length: 64 }, () => ({
  at: new THREE.Vector3(),
  way: new THREE.Vector2(),
  reach: 0,
  far: 0,
}));

/**
 * Picks the feet of the living units on the ground nearest `eye`, drawn `alpha` of the way from their last tick to
 * this one, into `feet` and `ways`. Feet in the air press nothing.
 */
export const gatherFeet = (units: readonly Unit[], alpha: number, eye: THREE.Vector3): void => {
  let count = 0;
  for (const u of units) {
    if (!u.alive || u.removed || !u.grounded || count >= near.length) continue;
    const slot = near[count]!;
    slot.at.set(u.prevPos.x + (u.pos.x - u.prevPos.x) * alpha, u.prevPos.y + (u.pos.y - u.prevPos.y) * alpha, u.prevPos.z + (u.pos.z - u.prevPos.z) * alpha);
    const dx = u.pos.x - u.prevPos.x, dz = u.pos.z - u.prevPos.z, step = Math.hypot(dx, dz);
    // Still feet tread straight down; moving ones push the grass the way they go.
    if (step > 1e-4) slot.way.set(dx / step, dz / step);
    else slot.way.set(0, 0);
    slot.reach = u.radius;
    slot.far = slot.at.distanceToSquared(eye);
    count++;
  }
  // Only the nearest few: further off, a path the width of a pair of feet is too small to see.
  if (count > FEET) {
    const used = near.slice(0, count).sort((a, b) => a.far - b.far);
    for (let i = 0; i < count; i++) near[i] = used[i]!;
  }
  for (let i = 0; i < FEET; i++) {
    const slot = i < count ? near[i]! : null;
    if (slot) {
      feet[i]!.set(slot.at.x, slot.at.y, slot.at.z, slot.reach);
      ways[i]!.copy(slot.way);
    } else {
      feet[i]!.set(0, 0, 0, 0);
      ways[i]!.set(0, 0);
    }
  }
};

/** The trodden ground: two pictures drawn in turn, each from the other. */
class Trail {
  private from: THREE.WebGLRenderTarget;
  private to: THREE.WebGLRenderTarget;
  readonly material: THREE.ShaderMaterial;
  private readonly quad: FullScreenQuad;
  /** The middle of the picture last frame, in whole squares; null before the first. */
  private last: THREE.Vector2 | null = null;

  constructor() {
    const options = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
    this.from = new THREE.WebGLRenderTarget(TRAIL_CELLS, TRAIL_CELLS, options);
    this.to = new THREE.WebGLRenderTarget(TRAIL_CELLS, TRAIL_CELLS, options);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        before: { value: null },
        shift: { value: new THREE.Vector2() },
        rise: { value: 0 },
        at: { value: new THREE.Vector3(0, 0, TRAIL_SPAN) },
        wide: { value: 0 },
        feet: { value: feet },
        ways: { value: ways },
      },
      vertexShader: VERTEX,
      fragmentShader: PASS,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  draw(renderer: THREE.WebGLRenderer, eye: THREE.Vector3, dt: number, push: number): void {
    const cell = TRAIL_SPAN / TRAIL_CELLS;
    const cx = Math.round(eye.x / cell), cz = Math.round(eye.z / cell);
    const u = this.material.uniforms;
    // Moved further than the picture is wide (or the first frame): nothing of the last picture is kept.
    const shift = u.shift!.value as THREE.Vector2;
    if (this.last) shift.set((cx - this.last.x) / TRAIL_CELLS, (cz - this.last.y) / TRAIL_CELLS);
    else shift.set(2, 2);
    this.last = (this.last ?? new THREE.Vector2()).set(cx, cz);
    (u.at!.value as THREE.Vector3).set(cx * cell, cz * cell, TRAIL_SPAN);
    u.rise!.value = dt / THREE.MathUtils.lerp(SPRING_BACK[0], SPRING_BACK[1], push);
    u.wide!.value = THREE.MathUtils.lerp(TRAMPLE_REACH[0], TRAMPLE_REACH[1], push);
    u.before!.value = this.from.texture;
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.to);
    this.quad.render(renderer);
    renderer.setRenderTarget(before);
    [this.from, this.to] = [this.to, this.from];
    realGlobals.trail.value = this.from.texture;
    (realGlobals.trailAt.value as THREE.Vector3).copy(u.at!.value as THREE.Vector3);
  }
}

let trail: Trail | null = null;

/** The trodden ground's own pass, for building its shader ahead (GameRenderer.prepare). */
export const trailMaterials = (): THREE.Material[] => [(trail ??= new Trail()).material];

/**
 * Presses the feet of the living units nearest `eye` into the trodden ground and lets what was trodden `dt`
 * seconds ago spring back a little. Does nothing while the look has no trampling.
 */
export const trample = (renderer: THREE.WebGLRenderer, units: readonly Unit[], alpha: number, eye: THREE.Vector3, dt: number): void => {
  const push = realGlobals.push.value;
  if (push <= 0) return;
  gatherFeet(units, alpha, eye);
  (trail ??= new Trail()).draw(renderer, eye, dt, push);
};
