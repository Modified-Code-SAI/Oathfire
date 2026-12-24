// Smoke and flame that have a body. A puff drawn as a round dot reads as a bead, and a stream of them as a
// string of beads: a jet of fire looks like a necklace and a cloud of dust like a pile of coins. Here each
// one is a lumpy ball whose edge the lumps eat into, more as it ages, so it frays away rather than only
// fading, and whose lumps turn and change shape while it lives. Smoke is lit as a ball is, brighter on the
// side toward the sun; flame is hottest and palest at its heart and darkens to soot at its ragged edge.
//
// The lumps are read from one small picture of soft noise that repeats, made once: three layers, for the
// big lumps as a puff is born, the big lumps as it dies (a puff turns from one to the other as it ages), and
// the fine grain over them.

import * as THREE from 'three';
import { plainRng } from '../rng';

/**
 * How much larger a lumpy puff is drawn than a round dot of the same size, as its lumps eat into its edge. A lick
 * of flame is drawn upright in its dot, as tall as the dot and under half as wide.
 */
export const BILLOW_GROW = { smoke: 1.05, flame: 1.05, lick: 1 } as const;

export type BillowLook = keyof typeof BILLOW_GROW;

const SIZE = 128;

/** Soft noise that repeats every `cells` cells across the picture, 0 to 1. */
const layer = (cells: number, seed: number): Float32Array => {
  const lattice = new Float32Array(cells * cells);
  const rand = plainRng(seed);
  for (let i = 0; i < lattice.length; i++) lattice[i] = rand();
  const at = (i: number, j: number): number => lattice[(j % cells) * cells + (i % cells)]!;
  const out = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    const fy = (y / SIZE) * cells, iy = Math.floor(fy);
    let ty = fy - iy;
    ty = ty * ty * (3 - 2 * ty);
    for (let x = 0; x < SIZE; x++) {
      const fx = (x / SIZE) * cells, ix = Math.floor(fx);
      let tx = fx - ix;
      tx = tx * tx * (3 - 2 * tx);
      const low = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * tx;
      const high = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * tx;
      out[y * SIZE + x] = low + (high - low) * ty;
    }
  }
  return out;
};

/** Layers of soft noise, each twice as fine and half as strong as the last, stretched to fill 0 to 1. */
const fractal = (cells: number, layers: number, seed: number): Float32Array => {
  const sum = new Float32Array(SIZE * SIZE);
  for (let k = 0, weight = 1; k < layers; k++, weight *= 0.5) {
    const l = layer(cells << k, seed + k * 7919);
    for (let i = 0; i < sum.length; i++) sum[i]! += l[i]! * weight;
  }
  let lo = Infinity, hi = -Infinity;
  for (const v of sum) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  for (let i = 0; i < sum.length; i++) sum[i] = (sum[i]! - lo) / (hi - lo);
  return sum;
};

let billowTexture: THREE.DataTexture | null = null;
/**
 * The lumps of smoke and flame: in red the big lumps a puff is born with, in blue those it dies with, in green
 * the fine grain over both. It repeats, so a puff can read it anywhere.
 */
export const billowMap = (): THREE.DataTexture => {
  if (billowTexture) return billowTexture;
  const born = fractal(4, 4, 31), grain = fractal(8, 3, 57), dies = fractal(4, 4, 83);
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i++) {
    data[i * 4] = Math.round(born[i]! * 255);
    data[i * 4 + 1] = Math.round(grain[i]! * 255);
    data[i * 4 + 2] = Math.round(dies[i]! * 255);
    data[i * 4 + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  // Far off, a puff is a few dots across: the lumps are averaged rather than glittering. One size of the picture
  // at a time is enough for soft noise, and costs half the reads of blending two.
  texture.minFilter = THREE.LinearMipmapNearestFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  billowTexture = texture;
  return texture;
};

export const BILLOW_VERT = (look: BillowLook): string => /* glsl */ `
attribute float size;
attribute vec4 tint;
attribute vec3 seed;
attribute float age;
uniform float pixelsPerMetre;
uniform vec3 sunWay;
varying vec4 vTint;
varying vec3 vSeed;
varying float vAge;
varying vec3 vSun;
varying vec2 vTurn;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  // The lumps eat into the edge, so the puff is drawn a little larger to keep the body it had as a dot.
  gl_PointSize = clamp(size * ${BILLOW_GROW[look].toFixed(2)} * pixelsPerMetre / max(-mv.z, 0.05), 0.0, 420.0);
  // Fade puffs smoothly as the camera backs into them so oversized point sprites never block the lens as squares.
  vTint = vec4(tint.rgb, tint.a * smoothstep(0.22, 0.85, -mv.z));
  vSeed = seed;
  vAge = age;
  vSun = normalize((viewMatrix * vec4(sunWay, 0.0)).xyz);
  // Each puff's lumps lie their own way and turn slowly, each its own way, while it lives: worked out once
  // for the puff here rather than for every dot of it.
  float turn = seed.x * 6.2832 + age * (seed.y - 0.5) * 2.5;
  vTurn = vec2(cos(turn), sin(turn));
}
`;

/**
 * One lick of flame that flies free, upright on the screen: a tongue drawn the way the fires in the world are
 * (flame.ts), a narrow body round its root pushed out and torn into licks by noise that rises through it as it
 * lives, each lick reading its own patch of the noise. Hottest and palest low in its middle, its own colour in its
 * body, and deep and dark where it is thin. Whatever throws it gives it its colour, so a lick of holy fire or of a
 * burning oath is shaped the same and coloured its own way. Drawn as the world's fires are: light added, and a
 * little of what is behind it hidden.
 */
const LICK_FRAG = /* glsl */ `
uniform sampler2D billowMap;
varying vec4 vTint;
varying vec3 vSeed;
varying float vAge;
void main() {
  // Across the tongue, -1 to 1 over its width, which is under half the dot's; up it, from a little below its root to its tip.
  vec2 uv = vec2((gl_PointCoord.x * 2.0 - 1.0) * 2.7, (1.0 - gl_PointCoord.y) * 1.08 - 0.08);
  vec2 q = vec2(uv.x * 0.19, uv.y * 1.3 - 0.12);
  // Drawn out upward, so it tears into tongues rather than puffs, and rising through the lick as it lives.
  vec4 lumps = texture2D(billowMap, (vec2(2.6, 1.15) * q + vec2(vSeed.x * 9.0, vSeed.z * 9.0 - vAge * 1.3)) * 0.25);
  // And a finer grain, read again at a slant, so a lick seen close is torn sharp and not smoothed into a blob.
  float fine = texture2D(billowMap, vec2(q.x * 1.6 + q.y * 0.5, q.y * 0.8 - vAge * 0.9) + vSeed.yx * 7.0).g;
  float n = lumps.r * 0.3 + lumps.g * 0.5 + fine * 0.2;
  // Both kept at or above nothing, as in the world's fires: a negative shape times a negative fade is a bar of fire.
  float c = max(0.0, 1.0 - 16.0 * pow(max(0.0, length(q * vec2(1.55 + q.y * 1.6, 0.75)) - n * max(0.0, q.y + 0.25)), 1.2));
  float up = max(0.0, (q.y + 0.25) * 0.5);
  float heat = clamp(n * c * (1.5 - pow(max(0.0, 1.25 * up), 4.0)), 0.0, 1.0);
  float a = min(c * max(0.0, 1.0 - pow(max(0.0, up * 1.45), 3.0)), 1.0) * smoothstep(-0.08, 0.04, uv.y) * vTint.a;
  if (!(a >= 0.004)) discard;
  // Deep and darker where it is thin (its own colour, squared, is the same hue run deeper), its own colour in its
  // body, and brighter than white low in its heart, so the glow pass haloes it.
  vec3 deep = vTint.rgb * vTint.rgb;
  vec3 color = mix(deep * 0.3, deep, smoothstep(0.0, 0.3, heat));
  color = mix(color, vTint.rgb, smoothstep(0.25, 0.65, heat));
  color = mix(color, vTint.rgb * 2.0 + vec3(0.0, 0.25, 0.05), smoothstep(0.62, 1.0, heat));
  gl_FragColor = vec4(color * a, a * 0.7);
}
`;

export const BILLOW_FRAG = (look: BillowLook): string => look === 'lick' ? LICK_FRAG : /* glsl */ `
uniform sampler2D billowMap;
uniform float softness;
varying vec4 vTint;
varying vec3 vSeed;
varying float vAge;
varying vec3 vSun;
varying vec2 vTurn;
void main() {
  // Across the puff, -1 to 1, with up the screen's up.
  vec2 p = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y) * 2.0;
  float r = dot(p, p);
  if (r > 1.0) discard;
  vec2 q = vec2(vTurn.x * p.x - vTurn.y * p.y, vTurn.y * p.x + vTurn.x * p.y);
  // One read gives the big lumps (born and dying) and, at twice their fineness, the grain over them.
  vec4 lumps = texture2D(billowMap, q * 0.34 + vSeed.zx * 9.0);
  float cloud = mix(lumps.r, lumps.b, vAge) * 0.7 + lumps.g * 0.3;
  // Thick in the middle, ragged at the edge, and eaten away more the older it is.
  float body = (1.0 - sqrt(r)) * 1.25 + (cloud - 0.5) * 1.2 - 0.12 - vAge * 0.35;
  float a = smoothstep(0.0, softness, body) * (1.0 - smoothstep(0.72, 1.0, r)) * vTint.a;
  if (a < 0.004) discard;
${
  look === 'smoke'
    ? `  // Lit as a ball: brighter on its side toward the sun, never dark on the far side, thicker lumps lighter.
  vec3 normal = normalize(vec3(p, sqrt(1.0 - r) + 0.35));
  float facing = 0.5 + 0.5 * dot(normal, vSun);
  vec3 color = vTint.rgb * (0.68 + 0.44 * facing) * (0.84 + 0.32 * cloud);`
    : `  // Hottest and palest at its heart while it is young, darkening to soot at its ragged edge.
  float heart = smoothstep(0.25, 0.95, body) * (1.0 - vAge);
  vec3 color = mix(vTint.rgb, vec3(1.0, 0.9, 0.58), heart * 0.6) * (0.62 + 0.38 * smoothstep(0.0, 0.45, body)) * (0.7 + 0.55 * cloud);`
}
${
  // A flame's heart gives light as well as covering what is behind it, so where flames crowd the jet burns
  // brighter; its sooty edge only covers. Drawn premultiplied, so one blend does both.
  look === 'flame' ? '  gl_FragColor = vec4(color * a, a * (1.0 - 0.6 * heart));' : '  gl_FragColor = vec4(color, a);'
}
}
`;

/** How each look is laid over what is behind it: flame premultiplied (its heart adds light), smoke painted over. */
export const billowBlend = (look: BillowLook): Partial<THREE.ShaderMaterialParameters> =>
  look !== 'smoke'
    ? { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation }
    : { blending: THREE.NormalBlending };

const JET_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = mv.xyz;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}
`;

const JET_FRAG = /* glsl */ `
uniform sampler2D billowMap;
uniform float jetTime;
uniform float jetStrength;
uniform vec3 jetHot;
uniform vec3 jetCool;
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;
void main() {
  // 0 at the mouth of the staff, 1 where the flame gives out.
  float along = vUv.y;
  // Soft at its sides, where the eye looks along the sheath rather than through it, so it has no hard rim.
  float facing = abs(dot(normalize(vNormalView), normalize(-vViewPos)));
  float shown = smoothstep(0.08, 0.8, facing) * smoothstep(0.0, 0.08, along) * (1.0 - smoothstep(0.5, 1.0, along));
  if (shown < 0.01) discard;
  // Heat that streams down the jet: lumps that run away from the mouth, with finer grain running faster.
  vec4 lumps = texture2D(billowMap, vec2(vUv.x * 2.0, along * 1.4 - jetTime * 2.6));
  float flow = lumps.r * 0.6 + lumps.g * 0.4;
  float a = shown * smoothstep(0.3, 0.8, flow + 0.2 - along * 0.3) * jetStrength;
  if (a < 0.003) discard;
  gl_FragColor = vec4(mix(jetHot, jetCool, smoothstep(0.1, 0.9, along)), a);
}
`;

/**
 * The glow inside a poured flame: a sheath of light from the mouth outward, soft at its sides, with heat streaming
 * down it, pale at the mouth and red where it gives out. It adds light: the flames themselves are the billows
 * poured through it. `jetTime` is set as it is drawn, `jetStrength` is how bright it is.
 */
export const jetMaterial = (hot: readonly [number, number, number], cool: readonly [number, number, number]): THREE.ShaderMaterial => {
  const mat = new THREE.ShaderMaterial({
    vertexShader: JET_VERT,
    fragmentShader: JET_FRAG,
    uniforms: {
      billowMap: { value: billowMap() },
      jetTime: { value: 0 },
      jetStrength: { value: 0 },
      jetHot: { value: new THREE.Color(...hot) },
      jetCool: { value: new THREE.Color(...cool) },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  mat.name = 'jet';
  return mat;
};

let keptJet: THREE.ShaderMaterial | null = null;
/**
 * A jet's glow that is never thrown away, drawn when the effects are warmed up: without it, three would let go of
 * the jet's code each time a pour ended, and build its program again at the start of the next (see keepShaders.ts).
 */
export const keptJetMaterial = (): THREE.ShaderMaterial => {
  if (!keptJet) {
    keptJet = jetMaterial([1, 1, 1], [1, 1, 1]);
    keptJet.userData.shared = true;
  }
  return keptJet;
};
