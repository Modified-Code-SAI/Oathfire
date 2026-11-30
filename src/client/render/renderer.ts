// The frame pipeline: the world, then the first-person hands drawn over it with
// their own lens, then glow, tone mapping, and a final painterly pass that
// turns fine detail into brush dabs and grades the colour.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { type QualityProfile, verticalFov } from '../settings';
import { DEFAULT_MOOD, type Mood } from './mood';

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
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

    #if PAINT_RADIUS > 0
    // Kuwahara filter: each pixel takes the average of whichever neighbouring
    // quarter is the most even. Edges stay crisp; texture becomes flat dabs.
    vec3 painterly(vec2 uv) {
      vec3 mean[4];
      vec3 sq[4];
      for (int k = 0; k < 4; k++) { mean[k] = vec3(0.0); sq[k] = vec3(0.0); }
      for (int j = -PAINT_RADIUS; j <= PAINT_RADIUS; j++) {
        for (int i = -PAINT_RADIUS; i <= PAINT_RADIUS; i++) {
          vec3 c = texture2D(tDiffuse, uv + vec2(float(i), float(j)) * texel).rgb;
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
        vec3 col = texture2D(tDiffuse, vUv).rgb;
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

export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  /** The first-person hands live in their own scene so they never clip into walls. */
  readonly viewScene = new THREE.Scene();
  readonly viewCamera: THREE.PerspectiveCamera;
  private composer!: EffectComposer;
  private finalPass!: ShaderPass;
  private bloom: UnrealBloomPass | null = null;
  private baseFov = 71;
  /** Extra degrees of field of view, for teleport kicks and charge focus. */
  fovOffset = 0;
  private mood: Mood = DEFAULT_MOOD;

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
    this.buildPipeline();
    this.resize();
  }

  private buildPipeline(): void {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(Math.max(size.x, 1), Math.max(size.y, 1), {
      type: THREE.HalfFloatType,
      samples: this.profile.msaa,
    });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    const viewPass = new RenderPass(this.viewScene, this.viewCamera);
    viewPass.clear = false;
    viewPass.clearDepth = true;
    this.composer.addPass(viewPass);
    if (this.profile.bloom) {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.42, 0.55, 1.15);
      this.composer.addPass(this.bloom);
    } else {
      this.bloom = null;
    }
    this.composer.addPass(new OutputPass());
    this.finalPass = new ShaderPass({
      ...FinalShader,
      uniforms: THREE.UniformsUtils.clone(FinalShader.uniforms),
      defines: { PAINT_RADIUS: Math.min(this.profile.painterly, this.mood.style.painterly) },
    } as unknown as THREE.ShaderMaterialParameters & { uniforms: Record<string, THREE.IUniform> });
    this.composer.addPass(this.finalPass);
    this.applyGrade();
  }

  private applyGrade(): void {
    const g = this.mood.grade, u = this.finalPass.uniforms;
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
    this.composer.dispose();
    this.buildPipeline();
    this.resize();
  }

  setFov(horizontalFov: number): void {
    this.baseFov = verticalFov(horizontalFov);
  }

  resize(): void {
    const w = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, this.profile.pixelRatioCap);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.camera.aspect = this.viewCamera.aspect = w / h;
    this.viewCamera.updateProjectionMatrix();
    (this.finalPass.uniforms.texel!.value as THREE.Vector2).set(1 / (w * ratio), 1 / (h * ratio));
  }

  /** Screen-edge tint, 0 to 1. Fades on its own in `render`. */
  flash(color: THREE.ColorRepresentation, amount: number): void {
    (this.finalPass.uniforms.flashColor!.value as THREE.Color).set(color);
    this.finalPass.uniforms.flash!.value = Math.max(this.finalPass.uniforms.flash!.value as number, amount);
  }

  setFrost(amount: number): void {
    this.finalPass.uniforms.frost!.value = amount;
  }

  render(dt: number): void {
    // Wider screens see more to the sides rather than less up and down.
    this.camera.fov = this.baseFov + this.fovOffset;
    this.camera.updateProjectionMatrix();
    this.fade(dt);
    this.composer.render(dt);
  }

  /** Lets the screen-edge tint die away. `render` does this itself; it is for time that passes undrawn. */
  fade(dt: number): void {
    const flash = this.finalPass.uniforms.flash!;
    flash.value = Math.max(0, (flash.value as number) - dt * 2.4);
  }
}
