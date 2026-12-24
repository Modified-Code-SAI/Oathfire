// The frame pipeline: the world, then the first-person hands drawn over it with
// their own lens, both into one picture with smoothed edges. The glow is spread
// from that picture at half size, and rays of sunlight are drawn from it at a quarter
// size. Then one pass to the screen adds the glow and the rays, tone maps and grades the colour. Only the world
// and the hands are drawn with smoothed edges: the after-effects read the smoothed picture once and write each
// screen dot once.

import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { type QualityProfile, fittedFov, verticalFov } from '../settings';
import './darkLights';
import { setHaze } from './haze';
import { setHeroDarks, setHeroRelief } from './heroSurface';
import { keepShaders, setWarmer } from './keepShaders';
import { DEFAULT_MOOD, type Mood } from './mood';
import { type PhasePresetName, blendMood } from './phaseMood';
import { setHeroRimScale } from './rig';
import './safeShading';
import { ContactAO } from './ssao';
import { SunRays, setSunRays } from './sunRays';
import { trailMaterials } from './trample';
import { SUN_DIR } from './yard';

export type RendererPhaseMood = 'base' | PhasePresetName;

/** Desktop Ultra shadow map resolution target (matches QUALITY.ultra.shadowMap to avoid 8192->4096 reallocation thrash). */
export const ULTRA_SHADOW_MAP_SIZE = 4096;
/** Dynamic DPR resolution scale bounds for lower quality tiers & tablets. */
export const DYNAMIC_DPR_BOUNDS = { min: 0.65, max: 1.0 } as const;
/** Flash softening factors applied when Reduced Motion accessibility mode is active. */
export const REDUCED_MOTION_FLASH_SCALE = 0.35;
export const REDUCED_MOTION_FLASH_CAP = 0.25;

/**
 * Resolves the effective directional shadow map size for `profile`:
 * Desktop Ultra (`ultraPost: true`) upgrades to up to 8192px (clamped to GPU `maxTextureSize`),
 * while lower tiers keep their budget-friendly map sizes.
 */
export const effectiveShadowMapSize = (profile: QualityProfile, maxTextureSize = ULTRA_SHADOW_MAP_SIZE): number => {
  const cap = Number.isFinite(maxTextureSize) && maxTextureSize >= 512 ? maxTextureSize : ULTRA_SHADOW_MAP_SIZE;
  const target = profile.ultraPost ? Math.max(profile.shadowMap, ULTRA_SHADOW_MAP_SIZE) : profile.shadowMap;
  return Math.min(cap, Math.max(512, target));
};

/**
 * Resolves effective pixel ratio with dynamic DPR scaling support for lower tiers & tablets
 * while keeping crisp native/capped DPR on Desktop High/Ultra.
 */
export const effectivePixelRatio = (
  devicePixelRatio: number,
  profile: QualityProfile,
  dynamicScale = 1,
): number => {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const clampedScale = Number.isFinite(dynamicScale)
    ? Math.max(DYNAMIC_DPR_BOUNDS.min, Math.min(DYNAMIC_DPR_BOUNDS.max, dynamicScale))
    : 1;
  const base = Math.min(dpr, profile.pixelRatioCap);
  return Math.max(0.5, base * clampedScale);
};

const phaseSunGlow = new THREE.Color();
const phaseSunOffset = new THREE.Vector3();

/** Applies an effective blended `Mood` directly to live scene lights, sky tint, fog, and hero shading globals. */
export const applyScenePhaseMood = (
  scene: THREE.Scene,
  mood: Mood,
  fogRelief = false,
): void => {
  const realm = mood.realm;
  if (scene.fog instanceof THREE.FogExp2) {
    scene.fog.color.setHex(mood.fogColor);
    scene.fog.density = mood.fogDensity;
  } else {
    scene.fog = new THREE.FogExp2(mood.fogColor, mood.fogDensity);
  }

  SUN_DIR.set(mood.sunDir[0], mood.sunDir[1], mood.sunDir[2]).normalize();
  const [hazeHex, hazeStrength, hazeReach] = realm.sunHaze ?? [0x000000, 0, 100];
  phaseSunGlow.setHex(hazeHex).multiplyScalar(hazeStrength);
  setHaze(SUN_DIR, phaseSunGlow, hazeReach);
  setSunRays(SUN_DIR, ...(realm.sunRays ?? [0, 0]), hazeHex);
  setHeroRelief(realm.heroRelief ?? 0);
  const [most = 0, knee, toe] = realm.heroDarks ?? [];
  setHeroDarks(most, knee, toe);
  setHeroRimScale(realm.rimBoost ?? 1);

  if (scene.environment) {
    scene.environmentIntensity = realm.skyLight;
  }

  const [skyR, skyG, skyB] = realm.skyTint ?? [1, 1, 1];
  const skyBright = realm.skyBright;

  scene.traverse((node) => {
    if ((node as THREE.DirectionalLight).isDirectionalLight) {
      const sun = node as THREE.DirectionalLight;
      sun.color.setHex(mood.sunColor);
      sun.intensity = mood.sunIntensity;
      const dist = phaseSunOffset.subVectors(sun.position, sun.target.position).length();
      if (dist > 1) {
        sun.position.copy(SUN_DIR).multiplyScalar(dist).add(sun.target.position);
      }
      return;
    }
    if ((node as THREE.HemisphereLight).isHemisphereLight) {
      const fill = node as THREE.HemisphereLight;
      fill.color.setHex(mood.skyLight);
      fill.groundColor.setHex(mood.groundLight);
      // Once IBL environment lighting is active, keep fill at 0 normally, or raise a soft floor under Fog Relief.
      fill.intensity = scene.environment
        ? fogRelief
          ? Math.max(0.35, mood.skyLightIntensity * 0.25)
          : 0
        : mood.skyLightIntensity;
      return;
    }
    if (node.name === 'sky' && (node as THREE.Mesh).isMesh) {
      const mat = (node as THREE.Mesh).material;
      if (mat instanceof THREE.MeshBasicMaterial) {
        mat.color.setRGB(skyR * skyBright, skyG * skyBright, skyB * skyBright);
      }
    }
  });
};

/**
 * NaN / Infinity-safe bloom high-pass fragment shader.
 * Replaces Three's stock `LuminosityHighPassShader` fragment, where `mix(vec4(0.0), texel, alpha)` evaluates
 * `0.0 * NaN = NaN` (or passes HalfFloat `+Infinity` through 5 separable X/Y Gaussian blur mips into a large
 * axis-aligned square that tone mapping turns into `Inf / Inf = NaN` -> solid pitch-black).
 */
export const SAFE_HIGH_PASS_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D tDiffuse;
  uniform vec3 defaultColor;
  uniform float defaultOpacity;
  uniform float luminosityThreshold;
  uniform float smoothWidth;
  varying vec2 vUv;

  float cleanBloomChannel(float x) {
    if (isnan(x) || !(x >= 0.0)) return 0.0;
    if (isinf(x)) return 64.0;
    return min(x, 64.0);
  }

  void main() {
    vec4 raw = texture2D(tDiffuse, vUv);
    vec3 safeRgb = vec3(cleanBloomChannel(raw.r), cleanBloomChannel(raw.g), cleanBloomChannel(raw.b));
    float safeA = (isnan(raw.a) || isinf(raw.a)) ? 1.0 : clamp(raw.a, 0.0, 1.0);
    float v = dot(safeRgb, vec3(0.2125, 0.7154, 0.0721));
    float alpha = smoothstep(luminosityThreshold, luminosityThreshold + smoothWidth, v);
    gl_FragColor = mix(vec4(defaultColor.rgb, defaultOpacity), vec4(safeRgb, safeA), alpha);
  }
`;

export const FinalShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tGlow: { value: null as THREE.Texture | null },
    tRays: { value: null as THREE.Texture | null },
    tAo: { value: null as THREE.Texture | null },
    tView: { value: null as THREE.Texture | null },
    aoStrength: { value: 0.78 },
    viewMix: { value: 0 },
    raysStrength: { value: 0 },
    vignette: { value: 0.3 },
    saturation: { value: 1.14 },
    contrast: { value: 0.18 },
    tintShadows: { value: new THREE.Vector3(0.96, 0.98, 1.06) },
    tintLights: { value: new THREE.Vector3(1.04, 1.01, 0.95) },
    flashColor: { value: new THREE.Color(1, 0.6, 0.2) },
    flash: { value: 0 },
    shockPulse: { value: 0 },
    shockPhase: { value: 0 },
    shockCenter: { value: new THREE.Vector2(0.5, 0.5) },
    aspect: { value: 16 / 9 },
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
    uniform sampler2D tAo;
    uniform sampler2D tView;
    uniform float aoStrength;
    uniform float viewMix;
    uniform float raysStrength;
    uniform float vignette;
    uniform float saturation;
    uniform float contrast;
    uniform vec3 tintShadows;
    uniform vec3 tintLights;
    uniform vec3 flashColor;
    uniform float flash;
    uniform float shockPulse;
    uniform float shockPhase;
    uniform vec2 shockCenter;
    uniform float aspect;
    varying vec2 vUv;

    float sanitizeHdrChannel(float x) {
      if (isnan(x) || !(x >= 0.0)) return 0.0;
      if (isinf(x)) return 16384.0;
      return min(x, 16384.0);
    }

    vec3 sanitizeHdr(vec3 c) {
      return vec3(sanitizeHdrChannel(c.r), sanitizeHdrChannel(c.g), sanitizeHdrChannel(c.b));
    }

    // Smooth filmic ACES-inspired highlight shoulder that preserves Oathfire midtones while rolling off
    // bright spell cores and golden-hour peaks softly without harsh channel clipping.
    vec3 filmicShoulder(vec3 x) {
      vec3 a = sanitizeHdr(x);
      vec3 aces = (a * (2.51 * a + 0.03)) / (a * (2.43 * a + 0.59) + 0.14);
      float peak = max(a.r, max(a.g, a.b));
      float shoulder = smoothstep(0.65, 1.65, peak);
      return mix(a, clamp(aces, 0.0, 1.0), shoulder * 0.55);
    }

    // One dot of the finished picture before grading: the world with Contact AO (Ultra), FPS hands composite,
    // glow and sun rays added, filmic highlight roll-off, tone mapping and screen output encoding.
    vec3 shown(vec2 uv) {
      vec2 sampleUv = uv;
      if (shockPulse > 0.001) {
        vec2 d = uv - shockCenter;
        vec2 da = d * vec2(aspect, 1.0);
        float dist = length(da);
        float ring = sin((dist - shockPhase) * 26.0) * exp(-abs(dist - shockPhase) * 7.5);
        float falloff = smoothstep(0.02, 0.14, dist) * (1.0 - smoothstep(0.55, 1.15, dist));
        vec2 dir = dist > 1e-4 ? (d / dist) : vec2(0.0);
        sampleUv = clamp(uv + dir * ring * falloff * shockPulse * 0.015, vec2(0.001), vec2(0.999));
      }

      vec3 col = sanitizeHdr(texture2D(tDiffuse, sampleUv).rgb);
      #if ULTRA_POST
        float rawAo = texture2D(tAo, sampleUv).r;
        float ao = (isnan(rawAo) || isinf(rawAo)) ? 1.0 : clamp(rawAo, 0.0, 1.0);
        // Protect bright emissive spells, beams, and glows from dark Contact AO smudging.
        float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float aoMask = 1.0 - smoothstep(0.42, 1.05, luma);
        col *= mix(1.0, ao, aoStrength * aoMask);
      #endif
      #if VIEW_COMP
        if (viewMix > 0.5) {
          vec4 vcol = texture2D(tView, sampleUv);
          float va = (isnan(vcol.a) || isinf(vcol.a)) ? 0.0 : clamp(vcol.a, 0.0, 1.0);
          col = col * (1.0 - va) + sanitizeHdr(vcol.rgb);
        }
      #endif
      #if GLOW
        col += sanitizeHdr(texture2D(tGlow, sampleUv).rgb);
      #endif
      #if RAYS
        col += sanitizeHdr(texture2D(tRays, sampleUv).rgb) * raysStrength;
      #endif
      #ifdef TONE_MAPPING
        col = toneMapping(col);
      #endif
      col = filmicShoulder(col);
      return linearToOutputTexel(vec4(col, 1.0)).rgb;
    }

    void main() {
      vec3 col = shown(vUv);

      // Grade: the mood's colour strength, a tint for the darks and one for the lights, and its contrast.
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(luma), col, saturation);
      col *= mix(tintShadows, tintLights, smoothstep(0.15, 0.85, luma));
      col = clamp(col, 0.0, 1.0);
      col = mix(col, col * col * (3.0 - 2.0 * col), contrast);

      vec2 q = vUv - 0.5;
      float edge = dot(q, q);
      col *= 1.0 - vignette * smoothstep(0.16, 0.62, edge);
      // A screen-edge tint for a hit taken or a teleport.
      col = mix(col, flashColor, flash * smoothstep(0.05, 0.55, edge));
      // Subtle tri-channel dither (+/-0.5 LSB) eliminates 8-bit sky, dusk, and volcanic fog banding.
      float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      col += dither / 255.0;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

/** Cached FinalShader materials keyed by defines so toggling quality never leaks retained programs (keepShaders.ts). */
const finalMaterialCache = new Map<string, THREE.ShaderMaterial>();
const finalMaterialFor = (glow: boolean, rays: boolean, ultraPost: boolean): THREE.ShaderMaterial => {
  const g = glow ? 1 : 0;
  const r = rays ? 1 : 0;
  const u = ultraPost ? 1 : 0;
  const key = `${g}-${r}-${u}`;
  let mat = finalMaterialCache.get(key);
  if (!mat) {
    mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(FinalShader.uniforms),
      vertexShader: FinalShader.vertexShader,
      fragmentShader: FinalShader.fragmentShader,
      defines: { GLOW: g, RAYS: r, ULTRA_POST: u, VIEW_COMP: u },
      depthTest: false,
      depthWrite: false,
    });
    mat.name = `final-${key}`;
    finalMaterialCache.set(key, mat);
  }
  return mat;
};

/** Returns true if `root` contains any visible mesh/sprite/points (skips dedicated viewTarget pass in OTS/menu). */
const hasVisibleRenderable = (root: THREE.Object3D): boolean => {
  if (!root.visible) return false;
  for (const child of root.children) {
    if (!child.visible) continue;
    const obj = child as THREE.Mesh & { isSprite?: boolean; isPoints?: boolean; isLine?: boolean };
    if (obj.isMesh || obj.isSprite || obj.isPoints || obj.isLine) return true;
    if (child.children.length > 0 && hasVisibleRenderable(child)) return true;
  }
  return false;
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

  constructor(resolution: THREE.Vector2, strength: number, radius: number, threshold: number) {
    super(resolution, strength, radius, threshold);
    this.materialHighPassFilter.fragmentShader = SAFE_HIGH_PASS_FRAG;
    this.materialHighPassFilter.needsUpdate = true;
  }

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
  /** The world (and on non-Ultra, the hands) are drawn into this, with smoothed edges, in full light (before tone mapping). */
  private target!: THREE.WebGLRenderTarget;
  /** Dedicated transparent MSAA target for first-person hands on Ultra so world depth is never cleared before SSAO. */
  private viewTarget: THREE.WebGLRenderTarget | null = null;
  private glow: Glow | null = null;
  private rays: SunRays | null = null;
  private ssao: ContactAO | null = null;
  private finalMaterial!: THREE.ShaderMaterial;
  private readonly finalQuad = new FullScreenQuad();
  private readonly oldClear = new THREE.Color();
  private baseFov = 71;
  /** The widest shape of screen (width over height) that sees more to the sides: past it, a screen sees less up and down instead. */
  private widest = Infinity;
  /** Extra degrees of field of view, for teleport kicks and charge focus. */
  fovOffset = 0;
  private mood: Mood = DEFAULT_MOOD;
  private baseMood: Mood = DEFAULT_MOOD;
  private phaseName: RendererPhaseMood = 'base';
  private phaseBlend = 0;
  private fogRelief = false;
  private lastPhaseMoodSig = '';
  private reducedMotion = false;
  private dynamicDprScale = 1;
  private shockAmount = 0;
  private shockPhase = 0;
  private readonly shockCenter = new THREE.Vector2(0.5, 0.5);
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
    for (const material of [
      ...(this.glow?.materials ?? []),
      ...(this.rays?.materials ?? []),
      ...(this.ssao?.materials ?? []),
      ...trailMaterials(),
    ]) {
      passes.add(new THREE.Mesh(square, material));
    }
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
    const w = Math.max(size.x, 1);
    const h = Math.max(size.y, 1);
    const ultra = this.profile.ultraPost;
    const targetOpts: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      samples: this.profile.msaa,
      // On Ultra, resolve world depth directly for half-res Contact AO; otherwise skip depth resolve.
      resolveDepthBuffer: ultra,
    };
    if (ultra) {
      targetOpts.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    }
    this.target = new THREE.WebGLRenderTarget(w, h, targetOpts);
    // Lazily allocated on Ultra only when first-person hands are actually visible (saves full-res MSAA target in OTS).
    this.viewTarget = null;
    this.glow = this.profile.bloom ? new Glow(new THREE.Vector2(w, h), 0.42, 0.55, 1.15) : null;
    this.rays = this.profile.bloom ? new SunRays(w, h) : null;
    this.ssao = ultra ? new ContactAO(w, h) : null;
    this.finalMaterial = finalMaterialFor(!!this.glow, !!this.rays, ultra);
    this.finalQuad.material = this.finalMaterial;
    this.applyGrade();
  }

  private disposePipeline(): void {
    this.target.depthTexture?.dispose();
    this.target.dispose();
    this.viewTarget?.dispose();
    this.viewTarget = null;
    this.glow?.dispose();
    this.glow = null;
    this.rays?.dispose();
    this.rays = null;
    this.ssao?.dispose();
    this.ssao = null;
  }

  /** Rebuilds render targets safely after a WebGL context loss/restore. */
  restore(): void {
    this.disposePipeline();
    this.buildPipeline();
    this.resize();
  }

  private applyGrade(): void {
    const g = this.mood.grade, u = this.finalMaterial.uniforms;
    u.vignette!.value = g.vignette;
    u.saturation!.value = g.saturation;
    u.contrast!.value = g.contrast;
    (u.tintShadows!.value as THREE.Vector3).set(...g.shadows);
    (u.tintLights!.value as THREE.Vector3).set(...g.lights);
  }

  /** Sets the base arena mood (haze, exposure, colour grade), preserving active phase / Fog Relief state. */
  setMood(mood: Mood): void {
    this.baseMood = mood;
    this.lastPhaseMoodSig = '';
    if (this.phaseName === 'base' && !this.fogRelief) {
      this.mood = mood;
      this.scene.fog = new THREE.FogExp2(mood.fogColor, mood.fogDensity);
      this.renderer.toneMappingExposure = mood.grade.exposure;
      this.applyGrade();
      return;
    }
    this.setPhaseMood(this.phaseName, this.phaseBlend, this.fogRelief);
  }

  /**
   * Blends the active scene mood in real time toward `'emberSurge'` or `'emberEclipse'`
   * (or back to `'base'`), dynamically updating sky tint, sun light, fog density/color,
   * colour grade, and hero silhouette rim boost. When `fogRelief === true`, clamps fog
   * density and raises the ambient floor & hero darks lift for crisp visibility.
   */
  setPhaseMood(phase: RendererPhaseMood, blend: number, fogRelief: boolean): Mood {
    const safeBlend = Number.isFinite(blend) ? Math.max(0, Math.min(1, blend)) : 0;
    const safeRelief = Boolean(fogRelief);
    const sig = `${phase}|${Math.round(safeBlend * 200)}|${safeRelief ? 1 : 0}`;
    if (sig === this.lastPhaseMoodSig) return this.mood;
    this.lastPhaseMoodSig = sig;
    this.phaseName = phase;
    this.phaseBlend = safeBlend;
    this.fogRelief = safeRelief;
    const effective = blendMood(
      this.baseMood,
      this.phaseName === 'base' ? null : this.phaseName,
      this.phaseName === 'base' ? 0 : this.phaseBlend,
      this.fogRelief,
    );
    this.mood = effective;
    applyScenePhaseMood(this.scene, effective, this.fogRelief);
    this.renderer.toneMappingExposure = effective.grade.exposure;
    this.applyGrade();
    return effective;
  }

  /** Returns the currently active blended mood (base + phase + Fog Relief). */
  getEffectiveMood(): Mood {
    return this.mood;
  }

  /** Returns the current phase mood parameters for diagnostics & tests. */
  getPhaseState(): { phase: RendererPhaseMood; blend: number; fogRelief: boolean } {
    return { phase: this.phaseName, blend: this.phaseBlend, fogRelief: this.fogRelief };
  }

  /**
   * Enables or disables Reduced Motion accessibility mode:
   * suppresses screen-space `shockPulse` distortion completely and softens impact flash pulses.
   */
  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = Boolean(reduced);
    if (this.reducedMotion) {
      this.shockAmount = 0;
      this.shockPhase = 0;
      if (this.finalMaterial?.uniforms?.shockPulse) {
        this.finalMaterial.uniforms.shockPulse.value = 0;
      }
      if (this.finalMaterial?.uniforms?.flash) {
        const cur = this.finalMaterial.uniforms.flash.value as number;
        this.finalMaterial.uniforms.flash.value = Math.min(cur, REDUCED_MOTION_FLASH_CAP);
      }
    }
  }

  get isReducedMotion(): boolean {
    return this.reducedMotion;
  }

  /** Effective directional shadow map resolution (upgrades Desktop Ultra cleanly up to GPU max texture size). */
  getShadowMapSize(): number {
    const maxTex = this.renderer?.capabilities?.maxTextureSize ?? ULTRA_SHADOW_MAP_SIZE;
    return effectiveShadowMapSize(this.profile, maxTex);
  }

  /** Applies the active shadow map resolution to a directional light (or every directional light in the scene). */
  applyShadowQuality(sun?: THREE.DirectionalLight): void {
    const size = this.getShadowMapSize();
    const updateLight = (light: THREE.DirectionalLight): void => {
      if (light.shadow.mapSize.x === size && light.shadow.mapSize.y === size) return;
      light.shadow.mapSize.set(size, size);
      light.shadow.map?.dispose();
      light.shadow.map = null;
    };
    if (sun) {
      updateLight(sun);
      return;
    }
    this.scene.traverse((node) => {
      if ((node as THREE.DirectionalLight).isDirectionalLight) {
        updateLight(node as THREE.DirectionalLight);
      }
    });
  }

  /**
   * Sets a dynamic resolution multiplier (`0.65..1.0`) for frame-paced DPR scaling on tablets
   * and lower-tier GPUs without reallocating render targets when changes are negligible.
   */
  setDynamicDprScale(scale: number): void {
    const clamped = Number.isFinite(scale)
      ? Math.max(DYNAMIC_DPR_BOUNDS.min, Math.min(DYNAMIC_DPR_BOUNDS.max, scale))
      : 1;
    if (Math.abs(clamped - this.dynamicDprScale) < 0.01) return;
    this.dynamicDprScale = clamped;
    this.resize();
  }

  /** Returns the current effective pixel ratio after quality cap and dynamic DPR scale. */
  getEffectivePixelRatio(): number {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return effectivePixelRatio(dpr, this.profile, this.dynamicDprScale);
  }

  setQuality(profile: QualityProfile): void {
    this.profile = profile;
    this.disposePipeline();
    this.buildPipeline();
    this.applyShadowQuality();
    this.resize();
  }

  setFov(horizontalFov: number): void {
    this.baseFov = verticalFov(horizontalFov);
  }

  /** How wide a screen may be and still see more to the sides: width over height, or Infinity for no end. */
  setWidest(widest: number): void {
    this.widest = widest;
  }

  /**
   * The picture's size on the page, in CSS pixels, as measured when it was last sized (`resize`). The frame goes by
   * these: asking the page for its size in the middle of a frame, after the frame has changed what is on the page,
   * makes the browser lay the whole page out again there and then.
   */
  width = 1;
  height = 1;

  resize(): void {
    const w = (this.width = Math.max(1, this.canvas.clientWidth || window.innerWidth));
    const h = (this.height = Math.max(1, this.canvas.clientHeight || window.innerHeight));
    const ratio = this.getEffectivePixelRatio();
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const bw = Math.max(1, size.x);
    const bh = Math.max(1, size.y);
    this.target.setSize(bw, bh);
    this.viewTarget?.setSize(bw, bh);
    this.glow?.setSize(bw, bh);
    this.rays?.setSize(bw, bh);
    this.ssao?.setSize(bw, bh);
    this.camera.aspect = this.viewCamera.aspect = w / h;
    this.viewCamera.updateProjectionMatrix();
    this.finalMaterial.uniforms.aspect!.value = w / h;
  }

  /**
   * Screen-edge tint, 0 to 1. Fades on its own in `render`. A weaker tint leaves a stronger one still fading as it
   * is, in its own colour, and shows once that one has faded below it. Softened when Reduced Motion is active.
   */
  flash(color: THREE.ColorRepresentation, amount: number): void {
    const scaled = this.reducedMotion
      ? Math.min(REDUCED_MOTION_FLASH_CAP, Math.max(0, amount) * REDUCED_MOTION_FLASH_SCALE)
      : amount;
    const u = this.finalMaterial.uniforms;
    if (scaled < (u.flash!.value as number)) return;
    (u.flashColor!.value as THREE.Color).set(color);
    u.flash!.value = scaled;
  }

  /**
   * Triggers a subtle radial shock/heat distortion ripple from `(centerX, centerY)` in screen UV space (0..1).
   * Suppressed completely when Reduced Motion is active.
   */
  shock(amount: number, centerX = 0.5, centerY = 0.5): void {
    if (this.reducedMotion) return;
    const clamped = Math.max(0, Math.min(1, amount));
    if (!Number.isFinite(clamped) || clamped <= 0) return;
    if (clamped >= this.shockAmount * 0.85) {
      this.shockPhase = 0.04;
      this.shockCenter.set(centerX, centerY);
    }
    this.shockAmount = Math.max(this.shockAmount, clamped);
  }

  /** Takes the screen-edge tint and shock ripple away at once: the camera has left the eye it was about. */
  calm(): void {
    this.finalMaterial.uniforms.flash!.value = 0;
    this.shockAmount = 0;
    this.shockPhase = 0;
    this.finalMaterial.uniforms.shockPulse!.value = 0;
  }

  render(dt: number): void {
    // Wider screens see more to the sides rather than less up and down, as far as the player's Wide view allows.
    this.camera.fov = fittedFov(this.baseFov, this.camera.aspect, this.widest) + this.fovOffset;
    this.camera.updateProjectionMatrix();
    this.fade(dt);
    const r = this.renderer;
    const autoClear = r.autoClear;
    r.autoClear = false;
    const u = this.finalMaterial.uniforms;

    r.setRenderTarget(this.target);
    r.clear();
    r.render(this.scene, this.camera);

    if (this.profile.ultraPost && this.ssao && this.target.depthTexture) {
      // Three.js 0.187.0 MSAA resolve hazard: resolve `this.target` color + depth immediately by switching to
      // ContactAO without calling clearDepth() or returning to `this.target`.
      u.tAo!.value = this.ssao.render(r, this.target.depthTexture, this.camera);
      if (hasVisibleRenderable(this.viewScene)) {
        if (!this.viewTarget) {
          this.viewTarget = new THREE.WebGLRenderTarget(this.target.width, this.target.height, {
            type: THREE.HalfFloatType,
            samples: this.profile.msaa,
            resolveDepthBuffer: false,
          });
        }
        r.getClearColor(this.oldClear);
        const oldAlpha = r.getClearAlpha();
        r.setRenderTarget(this.viewTarget);
        r.setClearColor(0x000000, 0);
        r.clear(true, true, false);
        r.render(this.viewScene, this.viewCamera);
        r.setClearColor(this.oldClear, oldAlpha);
        u.tView!.value = this.viewTarget.texture;
        u.viewMix!.value = 1;
      } else {
        u.viewMix!.value = 0;
      }
    } else {
      r.clearDepth();
      r.render(this.viewScene, this.viewCamera);
    }

    u.tDiffuse!.value = this.target.texture;
    u.tGlow!.value = this.glow ? this.glow.spread(r, this.target.texture) : null;
    // Rays of sunlight only while the sun is near enough the middle of the view.
    const shine = this.rays ? this.rays.strength(this.camera) : 0;
    u.raysStrength!.value = shine;
    if (shine > 0) u.tRays!.value = this.rays!.shine(r, this.target.texture, this.camera, this.viewScene, this.viewCamera);

    u.shockPulse!.value = this.reducedMotion ? 0 : this.shockAmount;
    u.shockPhase!.value = this.shockPhase;
    (u.shockCenter!.value as THREE.Vector2).copy(this.shockCenter);

    r.setRenderTarget(null);
    this.finalQuad.render(r);
    r.autoClear = autoClear;
    this.keep();
  }

  /** Lets the screen-edge tint and shock pulse die away. `render` does this itself; it is for time that passes undrawn. */
  fade(dt: number): void {
    const flash = this.finalMaterial.uniforms.flash!;
    flash.value = Math.max(0, (flash.value as number) - dt * 2.4);
    if (this.shockAmount > 0) {
      this.shockAmount = Math.max(0, this.shockAmount - dt * 2.8);
      this.shockPhase += dt * 1.9;
    }
  }
}
