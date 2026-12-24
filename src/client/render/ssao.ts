// Half-resolution depth-based Screen-Space Contact AO pass with separable bilateral blur for the Ultra tier.
//
// Designed for Three.js 0.187.0 WebGL2 MSAA pipelines: reads the resolved world depth texture directly
// (never after clearDepth()), reconstructs smooth minimum-difference view-space normals to avoid dark edge
// halos, accumulates 8 rotated contact-shadow taps, and runs a 2-pass depth-aware bilateral blur.
//
// Per keepShaders.ts, the two ShaderMaterials are created once at module scope and reused across quality
// switches so toggling Ultra never leaks retained WebGLPrograms.

import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// 8-tap view-space horizon/contact AO using minimum-difference depth normals so silhouette edges never halo.
// Outputs R = AO factor (0.42..1.0), G = normalized linear depth (0..1) for the bilateral blur.
const CONTACT_AO_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D tDepth;
  uniform vec2 texel;
  uniform vec2 tanHalfFov;
  uniform float cameraNear;
  uniform float cameraFar;
  uniform float radius;
  uniform float bias;
  uniform float intensity;
  varying vec2 vUv;

  const float MAX_DIST = 115.0;

  float linearDepth(float d) {
    float z = d * 2.0 - 1.0;
    return (2.0 * cameraNear * cameraFar) / max(cameraFar + cameraNear - z * (cameraFar - cameraNear), 1e-4);
  }

  vec3 viewPos(vec2 uv, float vz) {
    vec2 ndc = uv * 2.0 - 1.0;
    return vec3(ndc * tanHalfFov * vz, -vz);
  }

  // Minimum-difference view-space normal from adjacent depth samples avoids dark silhouettes at object edges.
  vec3 reconstructNormal(vec2 uv, float cz, vec3 cPos) {
    float lz = linearDepth(texture2D(tDepth, uv - vec2(texel.x, 0.0)).r);
    float rz = linearDepth(texture2D(tDepth, uv + vec2(texel.x, 0.0)).r);
    float dz = linearDepth(texture2D(tDepth, uv - vec2(0.0, texel.y)).r);
    float uz = linearDepth(texture2D(tDepth, uv + vec2(0.0, texel.y)).r);

    vec3 dx = abs(rz - cz) < abs(cz - lz)
      ? viewPos(uv + vec2(texel.x, 0.0), rz) - cPos
      : cPos - viewPos(uv - vec2(texel.x, 0.0), lz);
    vec3 dy = abs(uz - cz) < abs(cz - dz)
      ? viewPos(uv + vec2(0.0, texel.y), uz) - cPos
      : cPos - viewPos(uv - vec2(0.0, texel.y), dz);
    return normalize(cross(dx, dy));
  }

  void main() {
    float raw = texture2D(tDepth, vUv).r;
    if (raw >= 0.9999) {
      gl_FragColor = vec4(1.0, 1.0, 0.0, 1.0);
      return;
    }
    float cz = linearDepth(raw);
    float packedZ = clamp(cz / MAX_DIST, 0.0, 1.0);
    if (cz >= MAX_DIST) {
      gl_FragColor = vec4(1.0, 1.0, 0.0, 1.0);
      return;
    }

    vec3 P = viewPos(vUv, cz);
    vec3 N = reconstructNormal(vUv, cz, P);

    // Interleaved gradient noise rotates the 8-tap spiral per pixel so banding turns into fine blurrable grain.
    float angle = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
    float s = sin(angle), c = cos(angle);
    mat2 rot = mat2(c, -s, s, c);

    // Screen-space sample radius projected from world metres, clamped for cache locality and distance clarity.
    vec2 screenR = clamp(vec2(radius / max(cz * tanHalfFov.x, 0.25), radius / max(cz * tanHalfFov.y, 0.25)) * 0.5, texel * 2.0, vec2(0.055));

    // 8 well-distributed Poisson/spiral directions inside the unit disk.
    vec2 taps[8];
    taps[0] = vec2( 0.28,  0.14);
    taps[1] = vec2(-0.18,  0.34);
    taps[2] = vec2(-0.44, -0.16);
    taps[3] = vec2( 0.16, -0.52);
    taps[4] = vec2( 0.62, -0.12);
    taps[5] = vec2( 0.42,  0.64);
    taps[6] = vec2(-0.56,  0.58);
    taps[7] = vec2(-0.78, -0.46);

    float occ = 0.0;
    for (int i = 0; i < 8; i++) {
      vec2 suv = clamp(vUv + (rot * taps[i]) * screenR, vec2(0.001), vec2(0.999));
      float sraw = texture2D(tDepth, suv).r;
      if (sraw >= 0.9999) continue;
      float sz = linearDepth(sraw);
      if (abs(sz - cz) > radius * 1.4) continue;
      vec3 Q = viewPos(suv, sz);
      vec3 v = Q - P;
      float dist = length(v);
      if (dist < 1e-4) continue;
      float ndotv = dot(N, v / dist);
      float rangeFalloff = 1.0 - smoothstep(radius * 0.22, radius * 1.45, dist);
      occ += max(0.0, ndotv - bias) * rangeFalloff;
    }

    float fadeFar = 1.0 - smoothstep(MAX_DIST * 0.65, MAX_DIST, cz);
    float ao = clamp(1.0 - (occ / 8.0) * intensity * fadeFar, 0.42, 1.0);
    gl_FragColor = vec4(ao, packedZ, 0.0, 1.0);
  }
`;

// 5-tap separable depth-aware bilateral blur keeping contact shadows crisp across edges.
const BILATERAL_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D tAo;
  uniform vec2 stepUv;
  varying vec2 vUv;

  void main() {
    vec2 center = texture2D(tAo, vUv).rg;
    float sum = center.r * 0.30;
    float wSum = 0.30;
    float weights[2];
    weights[0] = 0.23;
    weights[1] = 0.12;

    for (int i = 1; i <= 2; i++) {
      float wBase = weights[i - 1];
      vec2 offset = stepUv * float(i);

      vec2 sPos = texture2D(tAo, clamp(vUv + offset, vec2(0.001), vec2(0.999))).rg;
      float wp = wBase * exp(-abs(sPos.g - center.g) * 65.0);
      sum += sPos.r * wp;
      wSum += wp;

      vec2 sNeg = texture2D(tAo, clamp(vUv - offset, vec2(0.001), vec2(0.999))).rg;
      float wn = wBase * exp(-abs(sNeg.g - center.g) * 65.0);
      sum += sNeg.r * wn;
      wSum += wn;
    }

    gl_FragColor = vec4(sum / max(wSum, 1e-4), center.g, 0.0, 1.0);
  }
`;

let sharedAoMaterial: THREE.ShaderMaterial | null = null;
let sharedBlurMaterial: THREE.ShaderMaterial | null = null;

/** Singleton Contact AO shader material (kept alive per keepShaders.ts). */
export const contactAoMaterial = (): THREE.ShaderMaterial => {
  if (!sharedAoMaterial) {
    sharedAoMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tDepth: { value: null as THREE.Texture | null },
        texel: { value: new THREE.Vector2(1 / 640, 1 / 360) },
        tanHalfFov: { value: new THREE.Vector2(1, 0.7) },
        cameraNear: { value: 0.08 },
        cameraFar: { value: 900 },
        radius: { value: 0.85 },
        bias: { value: 0.045 },
        intensity: { value: 1.35 },
      },
      vertexShader: VERTEX,
      fragmentShader: CONTACT_AO_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    sharedAoMaterial.name = 'contact-ao';
  }
  return sharedAoMaterial;
};

/** Singleton bilateral blur shader material (kept alive per keepShaders.ts). */
export const contactAoBlurMaterial = (): THREE.ShaderMaterial => {
  if (!sharedBlurMaterial) {
    sharedBlurMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tAo: { value: null as THREE.Texture | null },
        stepUv: { value: new THREE.Vector2(1 / 640, 0) },
      },
      vertexShader: VERTEX,
      fragmentShader: BILATERAL_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    sharedBlurMaterial.name = 'contact-ao-blur';
  }
  return sharedBlurMaterial;
};

/**
 * Half-resolution depth-based Screen-Space Contact AO pass + 2-pass separable bilateral blur.
 * Owned by GameRenderer when `profile.ultraPost` is enabled.
 */
export class ContactAO {
  private readonly rawTarget: THREE.WebGLRenderTarget;
  private readonly blurH: THREE.WebGLRenderTarget;
  private readonly blurV: THREE.WebGLRenderTarget;
  private readonly aoMaterial: THREE.ShaderMaterial;
  private readonly blurMaterial: THREE.ShaderMaterial;
  private readonly quad = new FullScreenQuad();
  private halfWidth = 1;
  private halfHeight = 1;

  constructor(width: number, height: number) {
    const opts: THREE.RenderTargetOptions = {
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    };
    this.rawTarget = new THREE.WebGLRenderTarget(1, 1, opts);
    this.blurH = new THREE.WebGLRenderTarget(1, 1, opts);
    this.blurV = new THREE.WebGLRenderTarget(1, 1, opts);
    this.aoMaterial = contactAoMaterial();
    this.blurMaterial = contactAoBlurMaterial();
    this.setSize(width, height);
  }

  /** Materials exposed for `GameRenderer.prepare()` shader precompilation. */
  get materials(): THREE.Material[] {
    return [this.aoMaterial, this.blurMaterial];
  }

  /** Resizes the half-resolution AO and bilateral blur render targets. */
  setSize(width: number, height: number): void {
    this.halfWidth = Math.max(1, Math.ceil(width / 2));
    this.halfHeight = Math.max(1, Math.ceil(height / 2));
    this.rawTarget.setSize(this.halfWidth, this.halfHeight);
    this.blurH.setSize(this.halfWidth, this.halfHeight);
    this.blurV.setSize(this.halfWidth, this.halfHeight);
    (this.aoMaterial.uniforms.texel!.value as THREE.Vector2).set(1 / Math.max(1, width), 1 / Math.max(1, height));
  }

  /** Alias matching the resize(w, h) convention. */
  resize(width: number, height: number): void {
    this.setSize(width, height);
  }

  /** Computes half-res contact AO from `depth` and returns the bilaterally blurred AO texture. */
  render(renderer: THREE.WebGLRenderer, depth: THREE.DepthTexture, camera: THREE.PerspectiveCamera): THREE.Texture {
    const u = this.aoMaterial.uniforms;
    const tanY = Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5);
    const tanX = tanY * Math.max(camera.aspect, 1e-3);
    u.tDepth!.value = depth;
    (u.tanHalfFov!.value as THREE.Vector2).set(tanX, tanY);
    u.cameraNear!.value = camera.near;
    u.cameraFar!.value = camera.far;

    this.draw(renderer, this.aoMaterial, this.rawTarget);

    const bu = this.blurMaterial.uniforms;
    bu.tAo!.value = this.rawTarget.texture;
    (bu.stepUv!.value as THREE.Vector2).set(1 / this.halfWidth, 0);
    this.draw(renderer, this.blurMaterial, this.blurH);

    bu.tAo!.value = this.blurH.texture;
    (bu.stepUv!.value as THREE.Vector2).set(0, 1 / this.halfHeight);
    this.draw(renderer, this.blurMaterial, this.blurV);

    return this.blurV.texture;
  }

  private draw(renderer: THREE.WebGLRenderer, material: THREE.Material, target: THREE.WebGLRenderTarget): void {
    this.quad.material = material;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
  }

  /** Disposes render targets and quad; singleton ShaderMaterials stay alive per keepShaders.ts. */
  dispose(): void {
    this.rawTarget.dispose();
    this.blurH.dispose();
    this.blurV.dispose();
    this.quad.dispose();
  }
}
