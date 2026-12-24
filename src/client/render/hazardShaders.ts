// Custom WebGL2 Three.js ShaderMaterial factories and mesh updaters for Oathfire hazards,
// colorblind-safe combat telegraphs, thermal updrafts, and Oath Detonation shockwaves.
//
// Follows keepShaders.ts invariants: exposes `keptHazardMaterials()` marked `userData.shared = true`
// for prewarm compilation, reuses Oathfire's seamless procedural `billowMap()` (0 KB network cost),
// and runs cleanly in headless Node/Vitest without a WebGL context.

import * as THREE from 'three';
import { FOE_TONES, type FoeColor } from '../teamColors';
import { billowMap } from './billow';
import { hazeUniforms } from './haze';

export type TelegraphShape = 'circle' | 'cone' | 'ring' | 'line';
export type DetonationVisualKind = 'solarOverload' | 'shatterWard' | 'soulRend' | 'cinderBloom';

const SHAPE_INDEX: Readonly<Record<TelegraphShape, number>> = {
  circle: 0,
  cone: 1,
  ring: 2,
  line: 3,
};

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

const resolveFoeColor = (input?: FoeColor | number | THREE.Color): THREE.Color => {
  if (input instanceof THREE.Color) return input.clone();
  if (typeof input === 'number') return new THREE.Color(input);
  const tone = input && FOE_TONES[input] ? FOE_TONES[input] : FOE_TONES.red;
  return new THREE.Color(tone.fx[0], tone.fx[1], tone.fx[2]);
};

// ------------------------------------------------------------------ 1. Lava Surface Shader

export interface LavaSurfaceOptions {
  /** World-space scale of magma crust plates (default 0.085). */
  crustScale?: number;
  /** Scroll rate of molten fissures (default 0.055). */
  flowSpeed?: number;
  /** Normalized shoreline glow width along UV bounds / moat edges (default 0.14). */
  shoreWidth?: number;
  /** Master HDR emissive boost for bloom peaks (default 1.35). */
  emissiveBoost?: number;
}

const LAVA_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  vec4 mvPosition = viewMatrix * worldPos;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const LAVA_FRAG = /* glsl */ `
uniform sampler2D billowMap;
uniform float uTime;
uniform float uFlowSpeed;
uniform float uCrustScale;
uniform float uShoreWidth;
uniform float uEmissiveBoost;
uniform vec3 uCoolCrust;
uniform vec3 uMoltenMid;
uniform vec3 uMoltenHot;
uniform vec3 uShoreColor;
varying vec2 vUv;
varying vec3 vWorldPos;
#include <fog_pars_fragment>

void main() {
  vec2 wp = vWorldPos.xz * uCrustScale;
  float t = uTime * uFlowSpeed;

  // Domain-warped two-layer noise creates drifting volcanic basalt plates & glowing magma cracks.
  vec4 warp = texture2D(billowMap, wp * 0.52 + vec2(t * 0.45, -t * 0.32));
  vec2 warped = wp + (warp.rg - 0.5) * 0.65;
  vec4 nA = texture2D(billowMap, warped + vec2(t, t * 0.42));
  vec4 nB = texture2D(billowMap, warped * 1.95 - vec2(t * 0.72, -t * 0.91));

  // Ridge-folded fissures shine hottest where plates split apart.
  float ridgeA = 1.0 - abs(nA.r * 2.0 - 1.0);
  float ridgeB = 1.0 - abs(nB.g * 2.0 - 1.0);
  float cracks = pow(clamp(ridgeA * 0.64 + ridgeB * 0.46, 0.0, 1.0), 4.2);
  float magmaPool = smoothstep(0.56, 0.92, nA.b * 0.55 + nB.r * 0.45);
  float heatPulse = 0.86 + 0.14 * sin(uTime * 2.1 + warp.b * 6.2832);

  // Depth-aware glowing orange-gold shoreline along UV boundaries & stone abutment edges.
  float edgeDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
  float shoreNoise = (nB.r - 0.5) * uShoreWidth * 0.45;
  float shore = 1.0 - smoothstep(0.0, max(0.02, uShoreWidth), edgeDist + shoreNoise);
  float shoreRim = pow(max(0.0, shore), 1.85) * (0.85 + 0.25 * sin(uTime * 3.2 + wp.x * 5.0));

  float heat = clamp((cracks * 1.28 + magmaPool * 0.56) * heatPulse, 0.0, 1.0);
  vec3 warmCrust = uCoolCrust + vec3(0.18, 0.04, 0.01) * pow(clamp(nA.b, 0.0, 1.0), 2.2);
  vec3 col = mix(warmCrust, uMoltenMid, smoothstep(0.12, 0.60, heat));
  col = mix(col, uMoltenHot * uEmissiveBoost, smoothstep(0.56, 0.96, heat));
  col = mix(col, uShoreColor * (uEmissiveBoost * 1.15), clamp(shoreRim * 0.92, 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);
  #include <fog_fragment>
}
`;

/** Creates a custom WebGL2 animated volcanic magma surface with crust cracks & glowing shoreline. */
export const createLavaSurfaceMaterial = (opts: LavaSurfaceOptions = {}): THREE.ShaderMaterial => {
  const mat = new THREE.ShaderMaterial({
    vertexShader: LAVA_VERT,
    fragmentShader: LAVA_FRAG,
    uniforms: {
      ...THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
      ...hazeUniforms(),
      billowMap: { value: billowMap() },
      uTime: { value: 0 },
      uFlowSpeed: { value: opts.flowSpeed ?? 0.055 },
      uCrustScale: { value: opts.crustScale ?? 0.085 },
      uShoreWidth: { value: opts.shoreWidth ?? 0.14 },
      uEmissiveBoost: { value: opts.emissiveBoost ?? 1.35 },
      uCoolCrust: { value: new THREE.Color(0.09, 0.06, 0.055) },
      uMoltenMid: { value: new THREE.Color(0.95, 0.26, 0.04) },
      uMoltenHot: { value: new THREE.Color(1.45, 0.78, 0.18) },
      uShoreColor: { value: new THREE.Color(1.55, 0.88, 0.24) },
    },
    toneMapped: false,
    fog: true,
  });
  mat.name = 'hazard-lava-surface';
  return mat;
};

/** Advances animated magma crust scroll and optional intensity pulse. */
export const updateLavaSurfaceMaterial = (
  mat: THREE.ShaderMaterial,
  time: number,
  emissiveBoost?: number,
): void => {
  if (mat.uniforms.uTime) mat.uniforms.uTime.value = time;
  if (emissiveBoost !== undefined && mat.uniforms.uEmissiveBoost) {
    mat.uniforms.uEmissiveBoost.value = Math.max(0.2, emissiveBoost);
  }
};

// ------------------------------------------------------------------ 2. Telegraph Decal Shader

export interface TelegraphDecalOptions {
  /** Half-angle in radians for `cone` telegraphs (default 70 deg -> 140 deg Sovereign cleave). */
  coneHalfAngle?: number;
  /** Normalized inner radius (0..0.9) for `ring` telegraphs (default 0.42). */
  ringInner?: number;
  /** Diagonal hazard stripe repeat frequency for colorblind safety (default 26). */
  stripeDensity?: number;
  /** Master opacity (default 0.92). */
  opacity?: number;
}

const TELEGRAPH_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vViewVec;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewVec = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

const TELEGRAPH_FRAG = /* glsl */ `
uniform float uTime;
uniform float uProgress;
uniform float uShape;
uniform float uConeHalfAngle;
uniform float uRingInner;
uniform float uStripeDensity;
uniform float uOpacity;
uniform vec3 uColor;
uniform vec3 uHotColor;
varying vec2 vUv;
varying vec3 vViewVec;

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float prog = clamp(uProgress, 0.0, 1.0);
  float shape = floor(uShape + 0.5);

  // Prevent 1-pixel bright horizon line artifacts when a ground telegraph is viewed edge-on from afar.
  float viewDist = length(vViewVec);
  vec3 viewDir = viewDist > 1e-4 ? (vViewVec / viewDist) : vec3(0.0, 1.0, 0.0);
  float grazingFade = smoothstep(0.035, 0.16, abs(viewDir.y));
  float distFade = 1.0 - smoothstep(42.0, 74.0, viewDist);
  float visFade = grazingFade * distFade;
  if (visFade < 0.01) discard;

  float mask = 0.0;
  float border = 0.0;
  float fillMask = 0.0;
  float waveFront = 0.0;

  if (shape < 0.5) {
    // 0: Circle — smooth fill from center (r = 0 -> 1).
    if (r > 1.0) discard;
    mask = 1.0 - smoothstep(0.97, 1.0, r);
    border = smoothstep(0.90, 0.96, r) * mask;
    fillMask = (1.0 - smoothstep(max(0.001, prog - 0.045), prog + 0.01, r)) * mask;
    waveFront = exp(-pow((r - prog) * 26.0, 2.0)) * mask * step(0.01, prog);
  } else if (shape < 1.5) {
    // 1: Cone — origin at (0, 0), pointing toward +Y in UV (-Z forward when laid flat).
    if (r > 1.0) discard;
    float ang = abs(atan(p.x, max(p.y, -1.0)));
    float halfAng = clamp(uConeHalfAngle, 0.08, 3.12);
    if (ang > halfAng + 0.03) discard;
    float angMask = 1.0 - smoothstep(halfAng - 0.03, halfAng + 0.015, ang);
    float radMask = 1.0 - smoothstep(0.97, 1.0, r);
    mask = angMask * radMask;
    float outerArc = smoothstep(0.91, 0.965, r) * angMask;
    float sideEdge = smoothstep(halfAng - 0.075, halfAng - 0.02, ang) * radMask * smoothstep(0.06, 0.14, r);
    border = clamp(outerArc + sideEdge, 0.0, 1.0) * mask;
    fillMask = (1.0 - smoothstep(max(0.001, prog - 0.045), prog + 0.01, r)) * mask;
    waveFront = exp(-pow((r - prog) * 26.0, 2.0)) * mask * step(0.01, prog);
  } else if (shape < 2.5) {
    // 2: Ring — annular zone between uRingInner and 1.0, fills outward from inner edge.
    float inner = clamp(uRingInner, 0.05, 0.88);
    if (r > 1.0 || r < inner - 0.02) discard;
    float outerM = 1.0 - smoothstep(0.97, 1.0, r);
    float innerM = smoothstep(inner - 0.015, inner + 0.02, r);
    mask = outerM * innerM;
    float outerB = smoothstep(0.91, 0.965, r) * outerM;
    float innerB = (1.0 - smoothstep(inner + 0.015, inner + 0.065, r)) * innerM;
    border = clamp(outerB + innerB, 0.0, 1.0) * mask;
    float span = clamp((r - inner) / max(0.05, 1.0 - inner), 0.0, 1.0);
    fillMask = (1.0 - smoothstep(max(0.001, prog - 0.06), prog + 0.01, span)) * mask;
    waveFront = exp(-pow((span - prog) * 22.0, 2.0)) * mask * step(0.01, prog);
  } else {
    // 3: Line — full rect box, fills smoothly from origin (vUv.y = 0) to tip (vUv.y = 1).
    vec2 edge = min(vUv, 1.0 - vUv);
    mask = smoothstep(0.0, 0.015, min(edge.x, edge.y));
    float sideB = 1.0 - smoothstep(0.025, 0.075, edge.x);
    float capB = 1.0 - smoothstep(0.018, 0.055, edge.y);
    border = clamp(sideB + capB, 0.0, 1.0) * mask;
    fillMask = (1.0 - smoothstep(max(0.001, prog - 0.05), prog + 0.01, vUv.y)) * mask;
    waveFront = exp(-pow((vUv.y - prog) * 24.0, 2.0)) * mask * step(0.01, prog);
  }

  if (mask < 0.01) discard;

  // Colorblind-safe high-contrast diagonal caution stripes (clearly readable even in monochrome).
  float diag = fract((p.x + p.y) * (uStripeDensity * 0.16) - uTime * 0.55);
  float stripe = smoothstep(0.42, 0.5, diag) - smoothstep(0.86, 0.94, diag);
  float imminent = smoothstep(0.78, 1.0, prog);

  // Dark ink backing under border & stripes keeps contrast sharp on sunlit golden stone.
  float baseAlpha = mask * (0.18 + 0.16 * stripe);
  float fillAlpha = fillMask * (0.34 + 0.24 * stripe + 0.18 * imminent);
  float alpha = clamp((baseAlpha + fillAlpha + border * 0.88 + waveFront * 0.72) * uOpacity * visFade, 0.0, 0.96);

  vec3 darkInk = vec3(0.06, 0.04, 0.03);
  vec3 fillCol = mix(darkInk, uColor * (1.05 + 0.35 * imminent), 0.42 + 0.58 * stripe);
  vec3 col = mix(uColor * (0.45 + 0.35 * stripe), fillCol, fillMask);
  col = mix(col, uHotColor * (1.25 + 0.45 * imminent), clamp(border * 0.85 + waveFront * 0.95, 0.0, 1.0));

  gl_FragColor = vec4(col, alpha);
}
`;

/**
 * Creates a crisp colorblind-safe ground telegraph ShaderMaterial (`circle`, `cone`, `ring`, `line`)
 * with smooth center-out `uProgress` (0..1) fill, high-contrast border, and diagonal hazard stripes.
 */
export const createTelegraphDecalMaterial = (
  shape: TelegraphShape,
  foeColor: FoeColor | number | THREE.Color = 'red',
  opts: TelegraphDecalOptions = {},
): THREE.ShaderMaterial => {
  const baseCol = resolveFoeColor(foeColor);
  const mat = new THREE.ShaderMaterial({
    vertexShader: TELEGRAPH_VERT,
    fragmentShader: TELEGRAPH_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uShape: { value: SHAPE_INDEX[shape] },
      uConeHalfAngle: { value: opts.coneHalfAngle ?? (70 * Math.PI) / 180 },
      uRingInner: { value: opts.ringInner ?? 0.42 },
      uStripeDensity: { value: opts.stripeDensity ?? 26 },
      uOpacity: { value: opts.opacity ?? 0.92 },
      uColor: { value: baseCol },
      uHotColor: { value: new THREE.Color(1.0, 0.95, 0.78) },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    toneMapped: false,
    fog: false,
  });
  mat.name = `hazard-telegraph-${shape}`;
  return mat;
};

/** Updates a ground telegraph material's fill progress (`0..1`), clock, and optional foe color. */
export const updateTelegraphDecal = (
  mat: THREE.ShaderMaterial,
  progress: number,
  time: number,
  foeColor?: FoeColor | number | THREE.Color,
): void => {
  if (mat.uniforms.uProgress) mat.uniforms.uProgress.value = clamp01(progress);
  if (mat.uniforms.uTime) mat.uniforms.uTime.value = time;
  if (foeColor !== undefined && mat.uniforms.uColor) {
    (mat.uniforms.uColor.value as THREE.Color).copy(resolveFoeColor(foeColor));
  }
};

/** Creates a flat ground-aligned mesh using `createTelegraphDecalMaterial` (scale X/Z to radius). */
export const createTelegraphDecalMesh = (
  shape: TelegraphShape,
  foeColor: FoeColor | number | THREE.Color = 'red',
  opts: TelegraphDecalOptions = {},
): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> => {
  const geo = new THREE.PlaneGeometry(2, 2);
  geo.rotateX(-Math.PI / 2);
  const mat = createTelegraphDecalMaterial(shape, foeColor, opts);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `telegraph-${shape}`;
  mesh.renderOrder = 4;
  return mesh;
};

// ------------------------------------------------------------------ 3. Updraft Ribbon Shader

export interface UpdraftRibbonOptions {
  /** Base translucent wind/thermal color (default warm silver-gold thermal). */
  tint?: number | THREE.Color;
  /** Rising highlight shimmer color (default pale ember-gold). */
  hot?: number | THREE.Color;
  /** Upward scroll speed (default 1.45). */
  speed?: number;
  /** Master visibility multiplier (default 0.78). */
  intensity?: number;
}

const UPDRAFT_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = -mv.xyz;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}
`;

const UPDRAFT_FRAG = /* glsl */ `
uniform sampler2D billowMap;
uniform float uTime;
uniform float uSpeed;
uniform float uIntensity;
uniform vec3 uTint;
uniform vec3 uHot;
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;

void main() {
  float y = clamp(vUv.y, 0.0, 1.0);
  float rise = uTime * uSpeed;

  // Sleek helical rising thermal wind ribbons & rising ember motes (zero solid curtain blowout).
  float strandA = pow(max(0.0, 0.5 + 0.5 * sin(vUv.x * 18.84956 + y * 11.0 - rise * 4.4)), 9.5);
  float strandB = pow(max(0.0, 0.5 + 0.5 * sin(vUv.x * 31.4159 - y * 8.0 - rise * 5.8)), 13.0);
  vec4 n = texture2D(billowMap, vec2(vUv.x * 3.0 + y * 0.35, y * 1.9 - rise * 0.85));
  float spark = smoothstep(0.76, 0.96, n.r * n.g * 1.65);
  float airVeil = smoothstep(0.42, 0.88, n.b) * 0.12;

  // Soft silhouette fade on cylinder walls + smooth ground/crest taper so no hard cylinder edge shows.
  float facing = abs(dot(normalize(vNormalView), normalize(vViewPos)));
  float edgeSoft = pow(max(0.0, smoothstep(0.14, 0.76, facing)), 1.35);
  float verticalFade = smoothstep(0.0, 0.2, y) * (1.0 - smoothstep(0.68, 1.0, y));

  float body = (strandA * 0.62 + strandB * 0.44 + spark * 0.78 + airVeil) * edgeSoft * verticalFade;
  float alpha = clamp(body * uIntensity * 0.58, 0.0, 0.55);
  if (alpha < 0.004) discard;

  vec3 col = mix(uTint, uHot, clamp(strandA * 0.55 + spark * 0.85 + y * 0.25, 0.0, 1.0));
  // Premultiply by alpha for clean AdditiveBlending without blowing out into solid white X-blobs.
  gl_FragColor = vec4(col * alpha * (0.95 + spark * 0.65), alpha);
}
`;

/** Creates a rising translucent wind-thermal updraft ribbon ShaderMaterial. */
export const createUpdraftRibbonMaterial = (opts: UpdraftRibbonOptions = {}): THREE.ShaderMaterial => {
  const tint = opts.tint instanceof THREE.Color ? opts.tint.clone() : new THREE.Color(opts.tint ?? 0xffe4b2);
  const hot = opts.hot instanceof THREE.Color ? opts.hot.clone() : new THREE.Color(opts.hot ?? 0xfff8e6);
  const mat = new THREE.ShaderMaterial({
    vertexShader: UPDRAFT_VERT,
    fragmentShader: UPDRAFT_FRAG,
    uniforms: {
      billowMap: { value: billowMap() },
      uTime: { value: 0 },
      uSpeed: { value: opts.speed ?? 1.45 },
      uIntensity: { value: opts.intensity ?? 0.78 },
      uTint: { value: tint },
      uHot: { value: hot },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    fog: false,
  });
  mat.name = 'hazard-updraft-ribbon';
  return mat;
};

/** Advances thermal updraft ribbon scroll time and optional intensity. */
export const updateUpdraftRibbonMaterial = (
  mat: THREE.ShaderMaterial,
  time: number,
  intensity?: number,
): void => {
  if (mat.uniforms.uTime) mat.uniforms.uTime.value = time;
  if (intensity !== undefined && mat.uniforms.uIntensity) {
    mat.uniforms.uIntensity.value = Math.max(0, intensity);
  }
};

/** Creates an open-ended vertical thermal updraft cylinder mesh ready to position at an updraft base. */
export const createUpdraftRibbonMesh = (
  radius = 2.2,
  height = 8.5,
  opts: UpdraftRibbonOptions = {},
): THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial> => {
  const geo = new THREE.CylinderGeometry(radius * 1.12, radius * 0.85, height, 24, 1, true);
  geo.translate(0, height * 0.5, 0);
  const mat = createUpdraftRibbonMaterial(opts);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'hazard-updraft-column';
  mesh.renderOrder = 3;
  return mesh;
};

// ------------------------------------------------------------------ 4. Oath Detonation Shockwave Mesh

export const DETONATION_PALETTES: Readonly<Record<DetonationVisualKind, { core: number; edge: number }>> = {
  solarOverload: { core: 0xfff0b2, edge: 0xff7a2a },
  shatterWard: { core: 0xe6fbff, edge: 0x4fc3ff },
  soulRend: { core: 0xd4ffd8, edge: 0x48c978 },
  cinderBloom: { core: 0xffd27a, edge: 0xe83b22 },
};

const DETONATION_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = -mv.xyz;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}
`;

const DETONATION_FRAG = /* glsl */ `
uniform sampler2D billowMap;
uniform float uProgress;
uniform float uTime;
uniform float uIsRing;
uniform vec3 uCoreColor;
uniform vec3 uEdgeColor;
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;

void main() {
  float prog = clamp(uProgress, 0.0, 1.0);
  float facing = abs(dot(normalize(vNormalView), normalize(vViewPos)));
  float fresnel = pow(max(0.0, 1.0 - facing), mix(2.2, 1.25, uIsRing));
  vec4 n = texture2D(billowMap, vec2(vUv.x * 3.2 + uTime * 0.6, vUv.y * 2.4 - prog * 1.8));
  float crackle = n.r * 0.6 + n.g * 0.4;
  float dissolve = smoothstep(prog * 1.15 - 0.18, prog * 1.15 + 0.22, crackle + (1.0 - prog) * 0.48);
  float fade = pow(max(0.0, 1.0 - prog), mix(1.55, 1.25, uIsRing));
  float shell = mix(0.22 + 1.15 * fresnel, 0.55 + 0.85 * fresnel, uIsRing);
  float alpha = clamp(shell * dissolve * fade, 0.0, 1.0);
  if (alpha < 0.004) discard;

  vec3 col = mix(uEdgeColor, uCoreColor, clamp((1.0 - prog) * 0.65 + fresnel * 0.5 + crackle * 0.25, 0.0, 1.0));
  gl_FragColor = vec4(col * (1.45 + 0.6 * (1.0 - prog)) * alpha, alpha);
}
`;

const createDetonationMaterial = (kind: DetonationVisualKind, isRing: boolean): THREE.ShaderMaterial => {
  const pal = DETONATION_PALETTES[kind];
  const mat = new THREE.ShaderMaterial({
    vertexShader: DETONATION_VERT,
    fragmentShader: DETONATION_FRAG,
    uniforms: {
      billowMap: { value: billowMap() },
      uProgress: { value: 0 },
      uTime: { value: 0 },
      uIsRing: { value: isRing ? 1 : 0 },
      uCoreColor: { value: new THREE.Color(pal.core) },
      uEdgeColor: { value: new THREE.Color(pal.edge) },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    fog: false,
  });
  mat.name = isRing ? 'hazard-detonation-ring' : 'hazard-detonation-sphere';
  return mat;
};

/** Expanding elemental ring + energy sphere mesh for Oath Detonations (`solarOverload`, `shatterWard`, etc.). */
export class DetonationShockwaveMesh extends THREE.Group {
  readonly ring: THREE.Mesh<THREE.TorusGeometry, THREE.ShaderMaterial>;
  readonly sphere: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  readonly ringMaterial: THREE.ShaderMaterial;
  readonly sphereMaterial: THREE.ShaderMaterial;

  constructor(kind: DetonationVisualKind = 'solarOverload') {
    super();
    this.name = `detonation-${kind}`;

    const ringGeo = new THREE.TorusGeometry(1, 0.13, 12, 36);
    ringGeo.rotateX(Math.PI / 2);
    this.ringMaterial = createDetonationMaterial(kind, true);
    this.ring = new THREE.Mesh(ringGeo, this.ringMaterial);
    this.ring.renderOrder = 6;

    const sphereGeo = new THREE.SphereGeometry(0.92, 24, 18);
    this.sphereMaterial = createDetonationMaterial(kind, false);
    this.sphere = new THREE.Mesh(sphereGeo, this.sphereMaterial);
    this.sphere.renderOrder = 5;

    this.add(this.sphere, this.ring);
  }

  /** Re-skins the expanding shockwave to another Oath Detonation elemental palette. */
  setKind(kind: DetonationVisualKind): void {
    const pal = DETONATION_PALETTES[kind];
    this.name = `detonation-${kind}`;
    for (const mat of [this.ringMaterial, this.sphereMaterial]) {
      (mat.uniforms.uCoreColor!.value as THREE.Color).setHex(pal.core);
      (mat.uniforms.uEdgeColor!.value as THREE.Color).setHex(pal.edge);
    }
  }

  /** Updates expansion radius, fade progress (`0..1`), and shader noise clock. */
  update(progress: number, maxRadius = 5.5, time = 0): void {
    const p = clamp01(progress);
    const eased = 1 - Math.pow(1 - p, 2.6);
    const radius = Math.max(0.25, maxRadius * (0.14 + 0.86 * eased));

    this.ring.scale.set(radius, Math.max(0.3, radius * (0.75 - 0.35 * p)), radius);
    this.sphere.scale.setScalar(radius * (0.84 + 0.12 * eased));
    this.visible = p < 1;

    this.ringMaterial.uniforms.uProgress!.value = p;
    this.ringMaterial.uniforms.uTime!.value = time;
    this.sphereMaterial.uniforms.uProgress!.value = p;
    this.sphereMaterial.uniforms.uTime!.value = time;
  }

  override dispose(): void {
    this.ring.geometry.dispose();
    this.sphere.geometry.dispose();
    this.ringMaterial.dispose();
    this.sphereMaterial.dispose();
    super.dispose();
  }
}

/** Factory creating an expanding elemental ring + sphere mesh for Oath Detonations. */
export const createDetonationShockwaveMesh = (
  kind: DetonationVisualKind = 'solarOverload',
): DetonationShockwaveMesh => new DetonationShockwaveMesh(kind);

/** Functional updater matching the material updater helpers above. */
export const updateDetonationShockwave = (
  mesh: DetonationShockwaveMesh,
  progress: number,
  maxRadius = 5.5,
  time = 0,
): void => {
  mesh.update(progress, maxRadius, time);
};

// ------------------------------------------------------------------ 5. Prewarm Reference Pool

let keptPool: readonly THREE.ShaderMaterial[] | null = null;

/**
 * Shared reference materials marked `userData.shared = true` for `keepShaders.ts` prewarm
 * so WebGL2 hazard & telegraph programs compile once and never stall mid-fight.
 */
export const keptHazardMaterials = (): readonly THREE.ShaderMaterial[] => {
  if (!keptPool) {
    const mats = [
      createLavaSurfaceMaterial(),
      createTelegraphDecalMaterial('circle', 'red'),
      createUpdraftRibbonMaterial(),
      createDetonationMaterial('solarOverload', true),
    ];
    for (const m of mats) m.userData.shared = true;
    keptPool = mats;
  }
  return keptPool;
};
