// The frame pipeline: the world, then the first-person hands drawn over it with
// their own lens, both into one picture with smoothed edges. The glow is spread
// from that picture at half size, and rays of sunlight are drawn from it at a quarter
// size. Then one pass to the screen adds the glow and the rays, tone maps, grades the colour and, for the painted looks, turns fine detail into
// brush dabs. Only the world and the hands are drawn with smoothed edges: the
// after-effects read the smoothed picture once and write each screen dot once.

import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { type QualityProfile, fittedFov, verticalFov } from '../settings';
import './darkLights';
import { keepShaders, setWarmer } from './keepShaders';
import { DEFAULT_MOOD, type Mood } from './mood';
import { SunRays } from './sunRays';
import { trailMaterials } from './trample';

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tGlow: { value: null as THREE.Texture | null },
    tRays: { value: null as THREE.Texture | null },
    raysStrength: { value: 0 },
    texel: { value: new THREE.Vector2(1 / 1920, 1 / 1080) },
    vignette: { value: 0.3 },
    saturation: { value: 1.14 },
    contrast: { value: 0.18 },
    tintShadows: { value: new THREE.Vector3(0.96, 0.98, 1.06) },
    tintLights: { value: new THREE.Vector3(1.04, 1.01, 0.95) },
    flashColor: { value: new THREE.Color(1, 0.6, 0.2) },
    flash: { value: 0 },
    frost: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform sampler2D tGlow;
    uniform sampler2D tRays;
    uniform float raysStrength;
    uniform vec2 texel;
    uniform float vignette;
    uniform float saturation;
    uniform float contrast;
    uniform vec3 tintShadows;
    uniform vec3 tintLights;
    uniform vec3 flashColor;
    uniform float flash;
    uniform float frost;
    varying vec2 vUv;

    // One dot of the finished picture before grading: the world with its glow added, tone mapped
    // and in screen colours. The renderer supplies toneMapping() and linearToOutputTexel().
    vec3 shown(vec2 uv) {
      vec3 col = texture2D(tDiffuse, uv).rgb;
      #if GLOW
        col += texture2D(tGlow, uv).rgb;
      #endif
      #if RAYS
        col += texture2D(tRays, uv).rgb * raysStrength;
      #endif
      #ifdef TONE_MAPPING
        col = toneMapping(col);
      #endif
      return linearToOutputTexel(vec4(col, 1.0)).rgb;
    }

    #if PAINT_RADIUS > 0
    // Kuwahara filter: each pixel takes the average of whichever neighbouring
    // quarter is the most even. Edges stay crisp; texture becomes flat dabs.
    vec3 painterly(vec2 uv) {
      vec3 mean[4];
      vec3 sq[4];
      for (int k = 0; k < 4; k++) { mean[k] = vec3(0.0); sq[k] = vec3(0.0); }
      for (int j = -PAINT_RADIUS; j <= PAINT_RADIUS; j++) {
        for (int i = -PAINT_RADIUS; i <= PAINT_RADIUS; i++) {
          vec3 c = shown(uv + vec2(float(i), float(j)) * texel);
          vec3 c2 = c * c;
          if (i <= 0 && j <= 0) { mean[0] += c; sq[0] += c2; }
          if (i >= 0 && j <= 0) { mean[1] += c; sq[1] += c2; }
          if (i <= 0 && j >= 0) { mean[2] += c; sq[2] += c2; }
          if (i >= 0 && j >= 0) { mean[3] += c; sq[3] += c2; }
        }
      }
      float n = float((PAINT_RADIUS + 1) * (PAINT_RADIUS + 1));
      vec3 best = vec3(0.0);
      float bestVar = 1e9;
      for (int k = 0; k < 4; k++) {
        vec3 m = mean[k] / n;
        vec3 v = abs(sq[k] / n - m * m);
        float var = v.r + v.g + v.b;
        if (var < bestVar) { bestVar = var; best = m; }
      }
      return best;
    }
    #endif

    void main() {
      #if PAINT_RADIUS > 0
        vec3 col = painterly(vUv);
      #else
        vec3 col = shown(vUv);
      #endif

      // Grade: the mood's colour strength, a tint for the darks and one for the lights, and its contrast.
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(luma), col, saturation);
      col *= mix(tintShadows, tintLights, smoothstep(0.15, 0.85, luma));
      col = clamp(col, 0.0, 1.0);
      col = mix(col, col * col * (3.0 - 2.0 * col), contrast);

      vec2 q = vUv - 0.5;
      float edge = dot(q, q);
      col *= 1.0 - vignette * smoothstep(0.16, 0.62, edge);
      // Screen-edge tints for a hit taken, a teleport or being frozen.
      col = mix(col, flashColor, flash * smoothstep(0.05, 0.55, edge));
      col = mix(col, vec3(0.75, 0.92, 1.0), frost * smoothstep(0.08, 0.5, edge) * 0.8);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

/** The two ways the glow is blurred. */
const ACROSS = new THREE.Vector2(1, 0);
const DOWN = new THREE.Vector2(0, 1);

/**
 * The bloom's own steps without its last one, which adds the glow onto the full-size picture. Here
 * the glow stays in its own half-size picture, and the final pass adds it as it reads each dot.
 */
class Glow extends UnrealBloomPass {
  private readonly quad = new FullScreenQuad();
  private readonly oldClear = new THREE.Color();

  /** Spreads the bright parts of `input` and returns the glow, at half the size of the screen. */
  spread(renderer: THREE.WebGLRenderer, input: THREE.Texture): THREE.Texture {
    renderer.getClearColor(this.oldClear);
    const oldAlpha = renderer.getClearAlpha();
    renderer.setClearColor(this.clearColor, 0);
    const bright = this.highPassUniforms as Record<string, THREE.IUniform>;
    bright.tDiffuse!.value = input;
    bright.luminosityThreshold!.value = this.threshold;
    this.draw(renderer, this.materialHighPassFilter, this.renderTargetBright);
    let from = this.renderTargetBright;
    for (let i = 0; i < this.nMips; i++) {
      const blur = this.separableBlurMaterials[i]!;
      const across = this.renderTargetsHorizontal[i]!, down = this.renderTargetsVertical[i]!;
      blur.uniforms.colorTexture!.value = from.texture;
      blur.uniforms.direction!.value = ACROSS;
      this.draw(renderer, blur, across);
      blur.uniforms.colorTexture!.value = across.texture;
      blur.uniforms.direction!.value = DOWN;
      this.draw(renderer, blur, down);
      from = down;
    }
    const mix = this.compositeMaterial.uniforms;
    mix.bloomStrength!.value = this.strength;
    mix.bloomRadius!.value = this.radius;
    mix.bloomTintColors!.value = this.bloomTintColors;
    const out = this.renderTargetsHorizontal[0]!;
    this.draw(renderer, this.compositeMaterial, out);
    renderer.setClearColor(this.oldClear, oldAlpha);
    return out.texture;
  }

  private draw(renderer: THREE.WebGLRenderer, material: THREE.Material, target: THREE.WebGLRenderTarget): void {
    this.quad.material = material;
    renderer.setRenderTarget(target);
    renderer.clear();
    this.quad.render(renderer);
  }

  /** Every material the glow is drawn with. */
  get materials(): THREE.Material[] {
    return [this.materialHighPassFilter, ...this.separableBlurMaterials, this.compositeMaterial];
  }

  override dispose(): void {
    super.dispose();
    this.quad.dispose();
  }
}

export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  /** The first-person hands live in their own scene so they never clip into walls. */
  readonly viewScene = new THREE.Scene();
  readonly viewCamera: THREE.PerspectiveCamera;
  /** The world and the hands are drawn into this, with smoothed edges, in full light (before tone mapping). */
  private target!: THREE.WebGLRenderTarget;
  private glow: Glow | null = null;
  private rays: SunRays | null = null;
  private finalMaterial!: THREE.ShaderMaterial;
  private readonly finalQuad = new FullScreenQuad();
  private baseFov = 71;
  /** The widest shape of screen (width over height) that sees more to the sides: past it, a screen sees less up and down instead. */
  private widest = Infinity;
  /** Extra degrees of field of view, for teleport kicks and charge focus. */
  fovOffset = 0;
  private mood: Mood = DEFAULT_MOOD;
  /** Keeps every shader program once built (see keepShaders.ts). */
  private readonly keep: () => void;

  constructor(
    readonly canvas: HTMLCanvasElement,
    private profile: QualityProfile,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera = new THREE.PerspectiveCamera(this.baseFov, 16 / 9, 0.08, 900);
    this.camera.rotation.order = 'YXZ';
    this.viewCamera = new THREE.PerspectiveCamera(54, 16 / 9, 0.01, 10);
    this.scene.fog = new THREE.FogExp2(0xc4dcf2, 0.0062);
    this.keep = keepShaders(this.renderer);
    setWarmer((object, inView) => this.warm(object, inView));
    this.buildPipeline();
    this.resize();
  }

  /**
   * Builds the shader of everything in the world, the hands and the after-effects before they are first drawn.
   *
   * Drawn without this, the first picture of a world asks for some fifty shaders one after another, and the page
   * stands still until the graphics card has built each in turn: 0.7 s on a laptop with an RTX 4090, 1.9 s the
   * first time a version of the game is played, when the card has none of them stored. Here they are all asked for
   * at once, and built side by side where the browser can (most can), while the page carries on.
   * What is out of sight is built too, so it must already be in the scene to count.
   */
  async prepare(): Promise<void> {
    const r = this.renderer;
    const before = r.getRenderTarget();
    // The after-effects, each on a square of its own as they are drawn.
    const square = new THREE.PlaneGeometry(2, 2);
    const passes = new THREE.Scene(), screen = new THREE.Scene();
    for (const material of [...(this.glow?.materials ?? []), ...(this.rays?.materials ?? []), ...trailMaterials()]) passes.add(new THREE.Mesh(square, material));
    screen.add(new THREE.Mesh(square, this.finalMaterial));
    // A shader is made for where it is drawn: the world, the hands and the after-effects into a picture of the
    // game's own, and only the last pass onto the screen.
    r.setRenderTarget(this.target);
    const jobs = [r.compileAsync(this.scene, this.camera), r.compileAsync(this.viewScene, this.viewCamera), r.compileAsync(passes, this.camera)];
    r.setRenderTarget(null);
    jobs.push(r.compileAsync(screen, this.camera));
    r.setRenderTarget(before);
    this.keep();
    try {
      await Promise.all(jobs);
    } finally {
      square.dispose();
    }
  }

  /**
   * Builds the shaders of something about to be shown, side by side and away from the frame, as `prepare` does for
   * the first picture: for the hands' own scene if `inView`, otherwise for the world. Settles when they are built,
   * or after a second and a half at most, so whatever waits on it is never held back for long.
   */
  private warm(object: THREE.Object3D, inView: boolean): Promise<void> {
    const r = this.renderer;
    const before = r.getRenderTarget();
    r.setRenderTarget(this.target);
    const job = inView ? r.compileAsync(object, this.viewCamera, this.viewScene) : r.compileAsync(object, this.camera, this.scene);
    r.setRenderTarget(before);
    this.keep();
    return Promise.race([job.then(() => undefined), new Promise<void>((resolve) => setTimeout(resolve, 1500))]);
  }

  private buildPipeline(): void {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.target = new THREE.WebGLRenderTarget(Math.max(size.x, 1), Math.max(size.y, 1), {
      type: THREE.HalfFloatType,
      samples: this.profile.msaa,
      // Nothing reads the depth afterwards, so only the colours are carried over from the smoothed samples.
      resolveDepthBuffer: false,
    });
    this.glow = this.profile.bloom ? new Glow(new THREE.Vector2(size.x, size.y), 0.42, 0.55, 1.15) : null;
    this.rays = this.profile.bloom ? new SunRays(size.x, size.y) : null;
    this.finalMaterial = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(FinalShader.uniforms),
      vertexShader: FinalShader.vertexShader,
      fragmentShader: FinalShader.fragmentShader,
      defines: { PAINT_RADIUS: Math.min(this.profile.painterly, this.mood.style.painterly), GLOW: this.glow ? 1 : 0, RAYS: this.rays ? 1 : 0 },
      depthTest: false,
      depthWrite: false,
    });
    this.finalQuad.material = this.finalMaterial;
    this.applyGrade();
  }

  private disposePipeline(): void {
    this.target.dispose();
    this.glow?.dispose();
    this.rays?.dispose();
    this.finalMaterial.dispose();
  }

  private applyGrade(): void {
    const g = this.mood.grade, u = this.finalMaterial.uniforms;
    u.vignette!.value = g.vignette;
    u.saturation!.value = g.saturation;
    u.contrast!.value = g.contrast;
    (u.tintShadows!.value as THREE.Vector3).set(...g.shadows);
    (u.tintLights!.value as THREE.Vector3).set(...g.lights);
  }

  /** Sets the haze, exposure and colour grade that go with a mood. */
  setMood(mood: Mood): void {
    const refilter = mood.style.painterly !== this.mood.style.painterly;
    this.mood = mood;
    if (refilter) this.setQuality(this.profile);
    this.scene.fog = new THREE.FogExp2(mood.fogColor, mood.fogDensity);
    this.renderer.toneMappingExposure = mood.grade.exposure;
    this.applyGrade();
  }

  setQuality(profile: QualityProfile): void {
    this.profile = profile;
    this.disposePipeline();
    this.buildPipeline();
    this.resize();
  }

  setFov(horizontalFov: number): void {
    this.baseFov = verticalFov(horizontalFov);
  }

  /** How wide a screen may be and still see more to the sides: width over height, or Infinity for no end. */
  setWidest(widest: number): void {
    this.widest = widest;
  }

  resize(): void {
    const w = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, this.profile.pixelRatioCap);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.target.setSize(size.x, size.y);
    this.glow?.setSize(size.x, size.y);
    this.rays?.setSize(size.x, size.y);
    this.camera.aspect = this.viewCamera.aspect = w / h;
    this.viewCamera.updateProjectionMatrix();
    (this.finalMaterial.uniforms.texel!.value as THREE.Vector2).set(1 / size.x, 1 / size.y);
  }

  /**
   * Screen-edge tint, 0 to 1. Fades on its own in `render`. A weaker tint leaves a stronger one still fading as it
   * is, in its own colour, and shows once that one has faded below it.
   */
  flash(color: THREE.ColorRepresentation, amount: number): void {
    const u = this.finalMaterial.uniforms;
    if (amount < (u.flash!.value as number)) return;
    (u.flashColor!.value as THREE.Color).set(color);
    u.flash!.value = amount;
  }

  /** Takes the screen-edge tint away at once: the camera has left the eye it was about. */
  calm(): void {
    this.finalMaterial.uniforms.flash!.value = 0;
  }

  setFrost(amount: number): void {
    this.finalMaterial.uniforms.frost!.value = amount;
  }

  render(dt: number): void {
    // Wider screens see more to the sides rather than less up and down, as far as the player's Wide view allows.
    this.camera.fov = fittedFov(this.baseFov, this.camera.aspect, this.widest) + this.fovOffset;
    this.camera.updateProjectionMatrix();
    this.fade(dt);
    const r = this.renderer;
    const autoClear = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(this.target);
    r.clear();
    r.render(this.scene, this.camera);
    r.clearDepth();
    r.render(this.viewScene, this.viewCamera);
    const u = this.finalMaterial.uniforms;
    u.tDiffuse!.value = this.target.texture;
    u.tGlow!.value = this.glow ? this.glow.spread(r, this.target.texture) : null;
    // Rays of sunlight only while the sun is near enough the middle of the view.
    const shine = this.rays ? this.rays.strength(this.camera) : 0;
    u.raysStrength!.value = shine;
    if (shine > 0) u.tRays!.value = this.rays!.shine(r, this.target.texture, this.camera, this.viewScene, this.viewCamera);
    r.setRenderTarget(null);
    this.finalQuad.render(r);
    r.autoClear = autoClear;
    this.keep();
  }

  /** Lets the screen-edge tint die away. `render` does this itself; it is for time that passes undrawn. */
  fade(dt: number): void {
    const flash = this.finalMaterial.uniforms.flash!;
    flash.value = Math.max(0, (flash.value as number) - dt * 2.4);
  }
}
