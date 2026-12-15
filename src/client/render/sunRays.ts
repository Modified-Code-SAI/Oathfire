// Rays of sunlight. Looking toward a low sun, its light shows in the hazy air as rays fanning out from the gaps
// between leaves, roofs and walls. Each dot of a small copy of the picture gathers the open sky that lies
// between it and the sun, as the air along a gap's line is lit by what comes through the gap. The sky is drawn
// with nothing in its alpha and everything in front of it fills it, which is how open sky is told from the
// rest. The rays lie in the air between the eye and what it sees, so they are kept off the hero's own hands.
// Four short passes on a picture a quarter of the screen's width and height do the work, with the hands drawn
// once more in plain white to say where they are, and all of it is skipped while the sun is well off to the
// side or behind.

import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const WHITE = new THREE.Color(1, 1, 1);

/** Toward the sun, how bright its rays are, how far toward the eye they reach (0 to 1 of the way), and their colour. */
const settings = { toSun: new THREE.Vector3(0, 1, 0), strength: 0, reach: 0, tint: new THREE.Color(1, 1, 1) };

/** `tint` is the colour of the sunlit air; the rays take part of it on top of the sky's own colour. */
export const setSunRays = (toSun: THREE.Vector3, strength: number, reach: number, tint: THREE.ColorRepresentation = 0xffffff): void => {
  settings.toSun.copy(toSun).normalize();
  settings.strength = strength;
  settings.reach = reach;
  const c = settings.tint.set(tint);
  c.multiplyScalar(1 / Math.max(c.r, c.g, c.b, 1e-6)).lerp(WHITE, 0.4);
};

/** The rays picture is this many times smaller than the screen each way. */
const SCALE = 4;
/** Reads for each dot in each pass that draws the rays out. Three passes make TAPS³ steps toward the sun. */
const TAPS = 8;
/** The rays are full while the sun is this close to the middle of the view (cosine of the angle)... */
const FULL = Math.cos(THREE.MathUtils.degToRad(30));
/** ...and gone once it is this far off. */
const GONE = Math.cos(THREE.MathUtils.degToRad(62));

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Open sky around the sun, at a quarter of the size: the sun and its glow, in the sun's colour, wherever nothing
// stands in front of them. The sky picture's own sun is soft and often behind cloud, so the glow is laid on here
// by how far each dot is from where the sun is. Each of the four reads is smoothed over two by two dots, so
// together they cover the four by four that one dot here stands for.
const OPEN_SKY = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 texel;
  uniform vec2 sun;
  uniform float aspect;
  uniform float spread;
  uniform vec3 tint;
  varying vec2 vUv;
  float open(vec2 at) {
    float a = texture2D(tDiffuse, at).a;
    return (isnan(a) || isinf(a)) ? 0.0 : 1.0 - clamp(a, 0.0, 1.0);
  }
  void main() {
    float sky = open(vUv + texel * vec2(-1.0, -1.0)) + open(vUv + texel * vec2(1.0, -1.0))
      + open(vUv + texel * vec2(-1.0, 1.0)) + open(vUv + texel * vec2(1.0, 1.0));
    vec2 d = (vUv - sun) * vec2(aspect, 1.0);
    float near = 1.0 - smoothstep(0.0, spread, length(d));
    gl_FragColor = vec4(tint * (sky * 0.25 * near * near), 1.0);
  }
`;

// Each dot takes the mean of what lies on its way toward the sun, `stride` of the way apart. The last pass
// also leaves out the hands.
const TOWARD_SUN = /* glsl */ `
  uniform sampler2D tInput;
  uniform sampler2D tHands;
  uniform float hands;
  uniform vec2 sun;
  uniform float stride;
  varying vec2 vUv;
  void main() {
    vec2 by = (sun - vUv) * stride;
    vec3 sum = vec3(0.0);
    for (int i = 0; i < ${TAPS}; i++) sum += texture2D(tInput, vUv + by * float(i)).rgb;
    gl_FragColor = vec4(sum / ${TAPS}.0 * (1.0 - hands * texture2D(tHands, vUv).r), 1.0);
  }
`;

export class SunRays {
  private readonly a: THREE.WebGLRenderTarget;
  private readonly b: THREE.WebGLRenderTarget;
  /** Where the hands are, white on black. */
  private readonly hands: THREE.WebGLRenderTarget;
  private readonly white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  private readonly oldClear = new THREE.Color();
  private readonly openSky: THREE.ShaderMaterial;
  private readonly towardSun: THREE.ShaderMaterial;
  private readonly quad = new FullScreenQuad();
  private readonly sunAt = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();

  constructor(width: number, height: number) {
    const options = { type: THREE.HalfFloatType, depthBuffer: false };
    this.a = new THREE.WebGLRenderTarget(1, 1, options);
    this.b = new THREE.WebGLRenderTarget(1, 1, options);
    this.hands = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    this.openSky = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, texel: { value: new THREE.Vector2() }, sun: { value: new THREE.Vector2() }, aspect: { value: 1 }, spread: { value: 0.5 }, tint: { value: settings.tint } },
      vertexShader: VERTEX,
      fragmentShader: OPEN_SKY,
      depthTest: false,
      depthWrite: false,
    });
    this.towardSun = new THREE.ShaderMaterial({
      uniforms: { tInput: { value: null }, tHands: { value: this.hands.texture }, hands: { value: 0 }, sun: { value: new THREE.Vector2() }, stride: { value: 0 } },
      vertexShader: VERTEX,
      fragmentShader: TOWARD_SUN,
      depthTest: false,
      depthWrite: false,
    });
    this.setSize(width, height);
  }

  setSize(width: number, height: number): void {
    const w = Math.max(1, Math.ceil(width / SCALE)), h = Math.max(1, Math.ceil(height / SCALE));
    this.a.setSize(w, h);
    this.b.setSize(w, h);
    this.hands.setSize(w, h);
    (this.openSky.uniforms.texel!.value as THREE.Vector2).set(1 / Math.max(1, width), 1 / Math.max(1, height));
    this.openSky.uniforms.aspect!.value = width / Math.max(1, height);
  }

  /** The rays' own passes, for building their shaders ahead (GameRenderer.prepare). */
  get materials(): THREE.Material[] {
    return [this.openSky, this.towardSun];
  }

  /** How strongly the rays show from this view: 0 when the sun is too far off to the side, or there are none. */
  strength(camera: THREE.Camera): number {
    if (settings.strength <= 0 || settings.reach <= 0) return 0;
    const facing = camera.getWorldDirection(this.ahead).dot(settings.toSun);
    const t = THREE.MathUtils.clamp((facing - GONE) / (FULL - GONE), 0, 1);
    return settings.strength * t * t * (3 - 2 * t);
  }

  /**
   * Draws the rays for `input` (the picture before tone mapping) as seen by `camera`, and returns them. The
   * hands are `view` seen by `viewCamera`.
   */
  shine(renderer: THREE.WebGLRenderer, input: THREE.Texture, camera: THREE.Camera, view: THREE.Scene, viewCamera: THREE.Camera): THREE.Texture {
    // Where the sun is on the screen, from 0 to 1 each way. It may lie beyond the edges.
    this.sunAt.copy(settings.toSun).multiplyScalar(100).add(camera.getWorldPosition(this.ahead)).project(camera);
    const sun = new THREE.Vector2(this.sunAt.x * 0.5 + 0.5, this.sunAt.y * 0.5 + 0.5);
    const open = this.openSky.uniforms;
    open.tDiffuse!.value = input;
    (open.sun!.value as THREE.Vector2).copy(sun);
    this.draw(renderer, this.openSky, this.a);
    this.drawHands(renderer, view, viewCamera);
    const toward = this.towardSun.uniforms;
    (toward.sun!.value as THREE.Vector2).copy(sun);
    let from = this.a, to = this.b;
    // The first pass reaches the farthest in big steps, and each after it fills in between the steps before.
    for (let pass = 1; pass <= 3; pass++) {
      toward.tInput!.value = from.texture;
      toward.stride!.value = settings.reach / TAPS ** pass;
      toward.hands!.value = pass === 3 ? 1 : 0;
      this.draw(renderer, this.towardSun, to);
      [from, to] = [to, from];
    }
    return from.texture;
  }

  private drawHands(renderer: THREE.WebGLRenderer, view: THREE.Scene, viewCamera: THREE.Camera): void {
    renderer.getClearColor(this.oldClear);
    const oldAlpha = renderer.getClearAlpha();
    const oldOverride = view.overrideMaterial;
    renderer.setRenderTarget(this.hands);
    renderer.setClearColor(0x000000, 1);
    renderer.clear(true, false, false);
    view.overrideMaterial = this.white;
    renderer.render(view, viewCamera);
    view.overrideMaterial = oldOverride;
    renderer.setClearColor(this.oldClear, oldAlpha);
  }

  private draw(renderer: THREE.WebGLRenderer, material: THREE.Material, target: THREE.WebGLRenderTarget): void {
    this.quad.material = material;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
  }

  dispose(): void {
    this.a.dispose();
    this.b.dispose();
    this.hands.dispose();
    this.white.dispose();
    this.openSky.dispose();
    this.towardSun.dispose();
    this.quad.dispose();
  }
}
