// Real surfaces: stone, timber, tile and earth from photographed materials, lit by the same
// sun and sky as the heroes. This is the drawing style that starts from the hero models.
//
// The world's shapes carry no texture coordinates, so every surface is wrapped from three
// sides by where it sits in the world ("triplanar"): a wall gets its stones upright, a floor
// gets them flat, and nothing stretches. Each material is three small pictures in
// assets/world/<name>/: colour, relief (normal) and one that packs crevice shadow, roughness
// and metal (arm).

import * as THREE from 'three';
import { againByCallback } from '../again';
import { liftLawn, lightAtCorners } from './grassLight';
import { glowThroughLeaves } from './leafGlow';
import { takeShade } from './worldShade';
import { type WeatherUniforms, weatherFragment, weatherPars } from './weather';

const loader = new THREE.ImageLoader();
const textures = new Map<string, THREE.Texture>();
const pendingPictures = new Set<Promise<void>>();

/**
 * Whether pictures can be unpacked away from the page's own thread. A picture loaded the usual way is unpacked
 * at the moment it is sent to the graphics card, on the thread that runs the game: about half a second, all
 * told, for the sixty pictures of a world on a fast laptop, with the page standing still meanwhile. Unpacked as
 * an image bitmap, it is ready before it is needed. Older Safari and Firefox cannot turn the picture as it is
 * unpacked, and keep the usual way (the same test as three's own model loader).
 */
const unpackAside = ((): boolean => {
  if (typeof createImageBitmap === 'undefined' || typeof navigator === 'undefined') return false;
  const agent = navigator.userAgent;
  const safari = /^((?!chrome|android).)*safari/i.test(agent) ? Number(/Version\/(\d+)/.exec(agent)?.[1] ?? -1) : null;
  const firefox = agent.includes('Firefox') ? Number(/Firefox\/(\d+)\./.exec(agent)?.[1] ?? -1) : null;
  return !(safari !== null && safari < 17) && !(firefox !== null && firefox < 98);
})();
/** Turned up the other way as they are unpacked, as the usual way turns them as they go to the card (`flipY`). */
const bitmaps = (color: boolean): THREE.ImageBitmapLoader =>
  new THREE.ImageBitmapLoader().setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: color ? 'default' : 'none' });
const unpackers = unpackAside ? { color: bitmaps(true), data: bitmaps(false) } : null;

/**
 * A picture, unpacked aside where the browser can. The texture is left unset until the decoded image arrives
 * so WebGL2 allocates immutable `texStorage2D` once at full native resolution with mipmaps/alpha intact; callers
 * await `whenWorldTexturesReady()` behind the loading curtain so no realm reveals pitch-black stone on first visit.
 */
const loadPicture = (url: string, color: boolean): THREE.Texture => {
  const texture = new THREE.Texture();
  let settle!: () => void;
  const inflight = new Promise<void>((resolve) => {
    settle = resolve;
  });
  pendingPictures.add(inflight);
  const done = (): void => {
    pendingPictures.delete(inflight);
    settle();
  };
  const fill = (image: ImageBitmap | HTMLImageElement): void => {
    texture.image = image;
    texture.needsUpdate = true;
    done();
  };
  const lost = (): void => {
    console.warn(`Oathfire could not load the picture ${url}.`);
    done();
  };
  if (!unpackers) {
    againByCallback((failed) => loader.load(url, fill, undefined, failed), lost);
    return texture;
  }
  texture.flipY = false;
  const unpacker = color ? unpackers.color : unpackers.data;
  againByCallback((failed) => unpacker.load(url, fill, undefined, failed), lost);
  return texture;
};

/** Number of world textures currently downloading or decoding off-thread. */
export const pendingWorldTextureCount = (): number => pendingPictures.size;

/**
 * Resolves once all queued `worldTexture()` fetches have decoded and uploaded (or after `timeoutMs` so a
 * slow/offline connection can never hang a loading screen). Eliminates first-visit black texture pop-in.
 */
export const whenWorldTexturesReady = async (timeoutMs = 2400): Promise<void> => {
  if (pendingPictures.size === 0) return;
  const deadline = Date.now() + Math.max(50, timeoutMs);
  while (pendingPictures.size > 0) {
    const left = deadline - Date.now();
    if (left <= 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.all([...pendingPictures]),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, left);
      }),
    ]);
    if (timer !== undefined) clearTimeout(timer);
  }
};

/** A picture from assets/world, loaded once. Colour pictures are sRGB; the rest are plain numbers. */
export const worldTexture = (path: string, color: boolean, repeat = true): THREE.Texture => {
  let texture = textures.get(path);
  if (!texture) {
    texture = loadPicture(`${import.meta.env.BASE_URL}assets/world/${path}`, color);
    if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.anisotropy = 8;
    textures.set(path, texture);
  }
  return texture;
};

/** Shared by every real material, so one clock moves all the cloth and leaves. */
export const realGlobals = {
  time: { value: 0 },
  noise: { value: null as THREE.Texture | null },
  /** Along the ground, in metres: the way the eye is going, and how far a paved floor is smeared for it. */
  travel: { value: new THREE.Vector2() },
  /** How strong the strongest gusts of wind are, 0 to 1; 0 is the steady breeze alone (see `GUST`). */
  gust: { value: 0 },
  /** How hard grass is trodden down by whoever walks through it, and how long it lies flat, 0 to 1; 0 is not at all (see trample.ts). */
  push: { value: 0 },
  /** The trodden ground around the eye, and where its middle is (x, z) and how many metres across it is (see trample.ts). */
  trail: { value: null as THREE.Texture | null },
  trailAt: { value: new THREE.Vector3(0, 0, 1) },
};

/** The finest joints of a paved floor are about this far apart, in metres: one row of cobbles. */
const TREAD = 0.2;
const eyeBefore = new THREE.Vector3();
const eyeSpeed = new THREE.Vector2();
let eyeSeen = false;
let frameTime = 1 / 60;

/**
 * Tells paved floors how the eye moved over the ground in this frame, so they can stop flickering.
 *
 * Cobbles lie in rows a hand apart. At a run the eye covers about half a row between one frame and the
 * next on a screen drawing sixty a second, so each dot of paving swaps between stone and dark joint from
 * frame to frame: a flicker, not a floor sliding by. No screen can show detail finer than twice what it
 * steps over per frame, so that detail is smeared out along the way the eye is going (and only that way).
 * Standing still, or on a screen fast enough to show the rows moving, nothing is smeared at all.
 */
export const realEyeMoved = (eye: THREE.Vector3, dt: number): void => {
  if (!(dt > 0)) return;
  const dx = eye.x - eyeBefore.x, dz = eye.z - eyeBefore.z;
  const jumped = !eyeSeen || dx * dx + dz * dz > 4;
  eyeBefore.copy(eye);
  eyeSeen = true;
  const step = Math.min(dt, 0.1);
  // A fall back to the start, or a blink across the map, is not travel.
  const ease = 1 - Math.exp(-step / 0.08);
  eyeSpeed.x += ((jumped ? 0 : dx / dt) - eyeSpeed.x) * ease;
  eyeSpeed.y += ((jumped ? 0 : dz / dt) - eyeSpeed.y) * ease;
  frameTime += (step - frameTime) * (1 - Math.exp(-step / 0.25));
  const speed = eyeSpeed.length();
  const perFrame = speed * frameTime;
  // Nothing until a frame covers a good part of a row; from a third of a row, twice what the frame covers.
  // Two whole rows is the most it is ever worth: that still takes the rows out, at any speed.
  const smear = Math.min(2 * perFrame * THREE.MathUtils.smoothstep(perFrame, TREAD * 0.15, TREAD * 0.35), TREAD * 2);
  if (smear < 0.004) realGlobals.travel.value.set(0, 0);
  else realGlobals.travel.value.copy(eyeSpeed).multiplyScalar(smear / speed);
};

/** Soft blotches, used to vary a surface over a few metres so the repeat of its picture does not show. */
const blotches = (): THREE.Texture => {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  let seed = 1234567;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed >>> 24;
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
};

export interface RealOptions {
  /** Folder in assets/world. */
  set: string;
  /** Metres that one repeat of the picture covers. */
  size: number;
  color?: THREE.ColorRepresentation;
  /** Depth of the relief. 1 is as photographed. */
  relief?: number;
  /** Scales the photographed roughness. Below 1 is glossier. */
  roughness?: number;
  /** 1 for bare metal. */
  metalness?: number;
  /** Strength of the blotchy variation over a few metres. */
  blotch?: number;
  side?: THREE.Side;
  /** How far the surface moves in the wind, for cloth. Grows with distance from `swayPivot`. */
  sway?: number;
  swayPivot?: number;
  /** Turns the picture a quarter on level surfaces, so boards photographed running across can run along. */
  turn?: boolean;
  /** Wraps the picture by the shape's own space, not the world's, so it stays put on a thing that moves. */
  objectSpace?: boolean;
  /**
   * Drawn as many copies of one shape (a `THREE.InstancedMesh`), each turned its own way. With `objectSpace`,
   * the relief of the picture is turned with each copy, so the sun lights every copy from the right side.
   */
  instanced?: boolean;
  /** A floor of fine, even stones that is run over: its level faces are smeared along the eye's travel. See `realEyeMoved`. */
  walked?: boolean;
  /** Turf: in shade it takes the light through the grass the way the open ground does. See `liftLawn`. */
  lawn?: boolean;
  /** How damp the foot of an upright face is, where it meets the ground, 0 to 1. Left out, not at all (see weather.ts). */
  weather?: number;
  /** Its vertex colours darken its reflections too, as soot does on metal: dark parts do not mirror the sky. */
  sooted?: boolean;
}

export interface GroundOptions {
  /** The open ground and the paving laid over it. */
  field: { set: string; size: number };
  path: { set: string; size: number };
  /** Bare earth that shows in a fringe where the two meet. */
  fringe: { set: string; size: number };
  segments: THREE.Vector4[];
  widths: number[];
  color?: THREE.ColorRepresentation;
  /** A tint for the open ground alone, so grass can be greener than it was photographed without tinting the paving. */
  fieldColor?: THREE.ColorRepresentation;
}

const VERT_PARS = /* glsl */ `
#ifdef REAL_INSTANCED
varying mat3 vRealInstance;
#endif
varying vec3 vRealPos;
varying vec3 vRealNormal;
uniform float realTime;
uniform float realSway;
uniform float realSwayPivot;
`;

const VERT_NORMAL = /* glsl */ `
#ifdef REAL_OBJECT
  vRealNormal = objectNormal;
  #ifdef REAL_INSTANCED
    vRealInstance = mat3(instanceMatrix);
  #endif
#else
  vRealNormal = normalize(mat3(modelMatrix) * objectNormal);
#endif
`;

const VERT_POSITION = /* glsl */ `
#ifdef REAL_SWAY
  {
    // Wind: parts further from the pivot move more. Phase comes from world position.
    vec4 swayWorld = modelMatrix * vec4(transformed, 1.0);
    float swayAmount = realSway * abs(position.y - realSwayPivot);
    transformed.x += sin(realTime * 1.7 + swayWorld.x * 0.6 + swayWorld.z * 0.4) * swayAmount * 0.06;
    transformed.z += cos(realTime * 1.3 + swayWorld.x * 0.3 - swayWorld.z * 0.5) * swayAmount * 0.045;
  }
#endif
#ifdef REAL_OBJECT
  vRealPos = position;
#else
  vRealPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif
`;

const FRAG_PARS = /* glsl */ `
#ifdef REAL_OBJECT
  uniform mat4 modelMatrix;
#endif
#ifdef REAL_INSTANCED
varying mat3 vRealInstance;
#endif
varying vec3 vRealPos;
varying vec3 vRealNormal;
uniform sampler2D realColor;
uniform sampler2D realNormal;
uniform sampler2D realArm;
uniform sampler2D realNoise;
uniform float realScale;
uniform float realRelief;
uniform float realBlotch;
vec3 gRealArm = vec3(1.0);
vec3 gRealWeights = vec3(0.0, 1.0, 0.0);

/** Slow light-and-dark drift across a surface, from two sizes of blotch. */
float realDrift(vec3 p) {
  float a = texture2D(realNoise, p.xz * 0.013 + p.y * 0.021).r;
  float b = texture2D(realNoise, p.zx * 0.047 + p.y * 0.039 + 0.37).g;
  return (a * 0.65 + b * 0.35) - 0.5;
}

#ifndef REAL_GROUND
// A surface wrapped from three sides reads each side's picture only where that side shows: a wall that
// faces east is drawn from the east picture alone. The steepness of each reading is taken outside any
// branch (x and y of a gradient are its steps across and down the screen), so all three agree at corners.
vec4 gRealStepX = vec4(0.0), gRealStepY = vec4(0.0), gRealStepZ = vec4(0.0);
void realSteps(vec2 uvX, vec2 uvY, vec2 uvZ) {
  gRealStepX = vec4(dFdx(uvX), dFdy(uvX));
  gRealStepY = vec4(dFdx(uvY), dFdy(uvY));
  gRealStepZ = vec4(dFdx(uvZ), dFdy(uvZ));
}
/** One side's picture, or a flat stand-in (it is weighted to nothing) where that side has almost no share of the surface. */
vec4 realSide(sampler2D map, vec2 uv, vec4 steps, float share) {
  if (share < 0.0005) return vec4(0.5, 0.5, 1.0, 1.0);
  return textureGrad(map, uv, steps.xy, steps.zw);
}
#endif

#if defined(REAL_GROUND) || defined(REAL_WALKED)
// A paved floor read with a footprint drawn out along the eye's travel, so the graphics card itself averages
// the picture along that line. With no travel this is the plain reading the card would have made anyway.
uniform vec2 realTravel;
vec2 gRealLong = vec2(0.0);
vec2 gRealShort = vec2(0.0);
void realTread(vec2 uv, vec2 smear) {
  // The footprint of one screen dot on the picture, as an ellipse.
  vec2 a = dFdx(uv), b = dFdy(uv);
  float xx = a.x * a.x + b.x * b.x, yy = a.y * a.y + b.y * b.y, xy = a.x * a.y + b.x * b.y;
  float mid = 0.5 * (xx + yy), spread = length(vec2(0.5 * (xx - yy), xy));
  // Seen at a low angle it is never taken as more than eight times longer than wide, as it was before the smear existed.
  float pad = max((mid + spread) / 64.0 - (mid - spread), 0.0);
  xx += pad + smear.x * smear.x;
  yy += pad + smear.y * smear.y;
  xy += smear.x * smear.y;
  // Its long and short axes once the smear is added.
  mid = 0.5 * (xx + yy);
  spread = length(vec2(0.5 * (xx - yy), xy));
  float turn = spread > 0.0 ? 0.5 * atan(2.0 * xy, xx - yy) : 0.0;
  vec2 along = vec2(cos(turn), sin(turn));
  gRealLong = along * sqrt(mid + spread);
  gRealShort = vec2(-along.y, along.x) * sqrt(max(mid - spread, 0.0));
}
vec4 realTrodden(sampler2D map, vec2 uv) {
  return textureGrad(map, uv, gRealLong, gRealShort);
}
#endif

#ifdef REAL_GROUND
uniform sampler2D realColor2;
uniform sampler2D realNormal2;
uniform sampler2D realArm2;
uniform sampler2D realColor3;
uniform float realScale2;
uniform float realScale3;
uniform vec3 realFieldTint;
#if GROUND_SEGMENTS > 0
uniform vec4 groundSegments[GROUND_SEGMENTS];
uniform float groundWidths[GROUND_SEGMENTS];
#endif
float gRealPath = 0.0;
float groundPathDistance(vec2 p) {
  float best = 1e5;
#if GROUND_SEGMENTS > 0
  for (int i = 0; i < GROUND_SEGMENTS; i++) {
    vec2 a = groundSegments[i].xy;
    vec2 b = groundSegments[i].zw;
    vec2 pa = p - a;
    vec2 ba = b - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
    best = min(best, length(pa - ba * h) - groundWidths[i]);
  }
#endif
  return best;
}
#endif
`;

// Colour. Runs in place of three's own texture lookup.
const FRAG_COLOR = /* glsl */ `
#ifdef REAL_GROUND
  {
    vec2 at = vRealPos.xz;
    float ragged = (texture2D(realNoise, at * 0.11).b - 0.5) * 0.9 + (texture2D(realNoise, at * 0.43).r - 0.5) * 0.35;
    float d = groundPathDistance(at) + ragged;
    // 1 on the paving, 0 on open ground, with bare earth showing in between.
    gRealPath = 1.0 - smoothstep(-0.25, 0.3, d);
    float bare = (1.0 - smoothstep(0.1, 1.5, abs(d - 0.35))) * 0.75;
    vec3 field = texture2D(realColor, at * realScale).rgb;
    // The same picture again, larger and turned, hides the repeat of the open ground.
    field = mix(field, texture2D(realColor, at.yx * realScale * 0.23 + 0.31).rgb, 0.4) * realFieldTint;
    vec3 earth = texture2D(realColor3, at * realScale3).rgb;
    field = mix(field, earth, bare);
    realTread(at * realScale2, realTravel * realScale2);
    vec3 paved = realTrodden(realColor2, at * realScale2).rgb;
    diffuseColor.rgb *= mix(field, paved, gRealPath) * (1.0 + realDrift(vRealPos) * realBlotch);
    gRealArm = mix(texture2D(realArm, at * realScale).rgb, realTrodden(realArm2, at * realScale2).rgb, gRealPath);
  }
#else
  {
    vec3 w = pow(abs(vRealNormal), vec3(6.0));
    gRealWeights = w / (w.x + w.y + w.z + 1e-5);
    #ifdef REAL_TURN
      vec2 uvY = vRealPos.zx * realScale;
    #else
      vec2 uvY = vRealPos.xz * realScale;
    #endif
    vec2 uvX = vRealPos.zy * realScale, uvZ = vRealPos.xy * realScale;
    realSteps(uvX, uvY, uvZ);
    #ifdef REAL_WALKED
      #ifdef REAL_TURN
        realTread(uvY, realTravel.yx * realScale);
      #else
        realTread(uvY, realTravel * realScale);
      #endif
      vec3 cY = vec3(0.5), armY = vec3(0.5);
      if (gRealWeights.y >= 0.0005) {
        cY = realTrodden(realColor, uvY).rgb;
        armY = realTrodden(realArm, uvY).rgb;
      }
    #else
      vec3 cY = realSide(realColor, uvY, gRealStepY, gRealWeights.y).rgb, armY = realSide(realArm, uvY, gRealStepY, gRealWeights.y).rgb;
    #endif
    vec3 c = realSide(realColor, uvX, gRealStepX, gRealWeights.x).rgb * gRealWeights.x + cY * gRealWeights.y + realSide(realColor, uvZ, gRealStepZ, gRealWeights.z).rgb * gRealWeights.z;
    gRealArm = realSide(realArm, uvX, gRealStepX, gRealWeights.x).rgb * gRealWeights.x + armY * gRealWeights.y + realSide(realArm, uvZ, gRealStepZ, gRealWeights.z).rgb * gRealWeights.z;
    float drift = realDrift(vRealPos);
    // Subtle warm/cool artisanal stonework chroma drift breaks large-wall & cobblestone repetition.
    vec3 stoneTint = vec3(1.0 + drift * 0.045, 1.0 + drift * 0.01, 1.0 - drift * 0.05);
    diffuseColor.rgb *= c * (1.0 + drift * realBlotch) * stoneTint;
  }
#endif
#ifdef REAL_WEATHER
${weatherFragment('gRealArm.r')}
#endif
// Crevices hold a little shadow even in full sun.
diffuseColor.rgb *= mix(1.0, gRealArm.r, 0.45);
`;

// Relief. Runs after three has worked out the smooth surface normal.
const FRAG_NORMAL = /* glsl */ `
{
  vec3 n = normalize(vRealNormal);
  #ifdef REAL_GROUND
    vec2 at = vRealPos.xz;
    vec3 t = mix(texture2D(realNormal, at * realScale).xyz, realTrodden(realNormal2, at * realScale2).xyz, gRealPath) * 2.0 - 1.0;
    vec3 worldN = normalize(vec3(t.x * realRelief, t.z, t.y * realRelief));
  #else
    #ifdef REAL_TURN
      vec2 uvY = vRealPos.zx * realScale;
    #else
      vec2 uvY = vRealPos.xz * realScale;
    #endif
    vec2 uvX = vRealPos.zy * realScale, uvZ = vRealPos.xy * realScale;
    vec3 tX = realSide(realNormal, uvX, gRealStepX, gRealWeights.x).xyz * 2.0 - 1.0;
    #ifdef REAL_WALKED
      vec3 tY = vec3(0.0, 0.0, 1.0);
      if (gRealWeights.y >= 0.0005) tY = realTrodden(realNormal, uvY).xyz * 2.0 - 1.0;
    #else
      vec3 tY = realSide(realNormal, uvY, gRealStepY, gRealWeights.y).xyz * 2.0 - 1.0;
    #endif
    #ifdef REAL_TURN
      tY.xy = tY.yx;
    #endif
    vec3 tZ = realSide(realNormal, uvZ, gRealStepZ, gRealWeights.z).xyz * 2.0 - 1.0;
    // Each picture's relief is leaned onto the real surface before the three are mixed.
    tX = vec3(tX.xy * realRelief + n.zy, abs(tX.z) * n.x);
    tY = vec3(tY.xy * realRelief + n.xz, abs(tY.z) * n.y);
    tZ = vec3(tZ.xy * realRelief + n.xy, abs(tZ.z) * n.z);
    vec3 worldN = normalize(tX.zyx * gRealWeights.x + tY.xzy * gRealWeights.y + tZ.xyz * gRealWeights.z);
  #endif
  #ifdef REAL_OBJECT
    #ifdef REAL_INSTANCED
      worldN = vRealInstance * worldN;
    #endif
    normal = normalize((viewMatrix * modelMatrix * vec4(worldN, 0.0)).xyz);
  #else
    normal = normalize((viewMatrix * vec4(worldN, 0.0)).xyz);
  #endif
  #ifdef DOUBLE_SIDED
    normal *= faceDirection;
  #endif
}
`;

const FRAG_OCCLUSION = /* glsl */ `
reflectedLight.indirectDiffuse *= gRealArm.r;
reflectedLight.indirectSpecular *= gRealArm.r;
#ifdef REAL_SOOT
  // Soot dulls the shine as well as the colour: a sooted foot would otherwise mirror the blue sky at a slant,
  // where a metal's reflection no longer takes its own colour.
  reflectedLight.indirectSpecular *= smoothstep(0.08, 0.7, dot(vColor.rgb, vec3(0.3333)));
#endif
`;

const hook = (mat: THREE.MeshStandardMaterial, uniforms: Record<string, THREE.IUniform>, defines: string[], key: string): void => {
  const head = defines.join('\n') + '\n';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = head + shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + VERT_NORMAL)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_POSITION);
    shader.fragmentShader = head + shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <map_fragment>', FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(roughness * gRealArm.g, 0.05, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * gRealArm.b;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FRAG_NORMAL)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + FRAG_OCCLUSION);
    if (!shader.fragmentShader.includes('gRealArm.g')) throw new Error('Real surface hook missing: three.js standard shader changed');
    takeShade(shader);
    // Open ground and turf take the light through the grass on them in shade, and paving does not.
    if (defines.includes('#define REAL_GROUND')) liftLawn(shader, '1.0 - gRealPath');
    else if (defines.includes('#define REAL_LAWN')) liftLawn(shader, '1.0');
    if (defines.includes('#define REAL_WEATHER')) weatherPars(shader, uniforms as unknown as WeatherUniforms);
  };
  // Materials with different options must not share a compiled program.
  mat.customProgramCacheKey = () => key;
};

const shared = (set: string, size: number, relief: number, blotch: number): Record<string, THREE.IUniform> => {
  realGlobals.noise.value ??= blotches();
  return {
    realColor: { value: worldTexture(`${set}/color.webp`, true) },
    realNormal: { value: worldTexture(`${set}/normal.webp`, false) },
    realArm: { value: worldTexture(`${set}/arm.webp`, false) },
    realNoise: realGlobals.noise,
    realScale: { value: 1 / size },
    realRelief: { value: relief },
    realBlotch: { value: blotch },
    realTime: realGlobals.time,
    realTravel: realGlobals.travel,
  };
};

/** The noise picture every surface shares (64 dots across, a random value in each channel of each), made the first time it is asked for. */
export const realNoise = (): { value: THREE.Texture | null } => {
  realGlobals.noise.value ??= blotches();
  return realGlobals.noise;
};

/** The weather's settings for one material: its own strength, and the noise every surface shares. */
const weatherUniforms = (strength: number): WeatherUniforms & Record<string, THREE.IUniform> => {
  realGlobals.noise.value ??= blotches();
  return { weatherStrength: { value: strength }, weatherNoise: realGlobals.noise };
};

/** Lets the graphics card average a picture along a longer line than usual, which the smear of a walked floor needs. */
const drawnOut = (...maps: Array<{ value: THREE.Texture }>): void => {
  for (const map of maps) map.value.anisotropy = 16;
};

/** A photographed surface wrapped onto any shape. Pieces are tinted through their vertex colours. */
export const realMaterial = (opts: RealOptions): THREE.MeshStandardMaterial => {
  const mat = new THREE.MeshStandardMaterial({
    color: opts.color ?? 0xffffff,
    vertexColors: true,
    roughness: opts.roughness ?? 1,
    metalness: opts.metalness ?? 0,
    side: opts.side ?? THREE.FrontSide,
  });
  const uniforms = shared(opts.set, opts.size, opts.relief ?? 1, opts.blotch ?? 0.22);
  uniforms.realSway = { value: opts.sway ?? 0 };
  uniforms.realSwayPivot = { value: opts.swayPivot ?? 0 };
  const walked = !!opts.walked && !opts.objectSpace;
  if (walked) drawnOut(uniforms.realColor as { value: THREE.Texture }, uniforms.realNormal as { value: THREE.Texture }, uniforms.realArm as { value: THREE.Texture });
  const instanced = !!opts.instanced && !!opts.objectSpace;
  const weather = (opts.weather ?? 0) > 0;
  if (weather) Object.assign(uniforms, weatherUniforms(opts.weather!));
  const defines = [...(opts.sway ? ['#define REAL_SWAY'] : []), ...(opts.turn ? ['#define REAL_TURN'] : []), ...(opts.objectSpace ? ['#define REAL_OBJECT'] : []), ...(walked ? ['#define REAL_WALKED'] : []), ...(instanced ? ['#define REAL_INSTANCED'] : []), ...(opts.lawn ? ['#define REAL_LAWN'] : []), ...(weather ? ['#define REAL_WEATHER'] : []), ...(opts.sooted ? ['#define REAL_SOOT'] : [])];
  hook(mat, uniforms, defines, `real-${opts.sway ? 's' : ''}${opts.turn ? 't' : ''}${opts.objectSpace ? 'o' : ''}${walked ? 'w' : ''}${instanced ? 'i' : ''}${opts.lawn ? 'l' : ''}${weather ? 'W' : ''}${opts.sooted ? 'k' : ''}`);
  mat.name = `real:${opts.set}`;
  return mat;
};

/** The yard floor: open ground, paving along the paths, and bare earth where they meet. */
export const realGround = (opts: GroundOptions): THREE.MeshStandardMaterial => {
  const mat = new THREE.MeshStandardMaterial({ color: opts.color ?? 0xffffff, roughness: 1, metalness: 0 });
  const uniforms = shared(opts.field.set, opts.field.size, 1, 0.3);
  Object.assign(uniforms, {
    realSway: { value: 0 },
    realSwayPivot: { value: 0 },
    realColor2: { value: worldTexture(`${opts.path.set}/color.webp`, true) },
    realNormal2: { value: worldTexture(`${opts.path.set}/normal.webp`, false) },
    realArm2: { value: worldTexture(`${opts.path.set}/arm.webp`, false) },
    realColor3: { value: worldTexture(`${opts.fringe.set}/color.webp`, true) },
    realScale2: { value: 1 / opts.path.size },
    realScale3: { value: 1 / opts.fringe.size },
    realFieldTint: { value: new THREE.Color(opts.fieldColor ?? 0xffffff) },
    groundSegments: { value: opts.segments },
    groundWidths: { value: opts.widths },
  });
  drawnOut(uniforms.realColor2!, uniforms.realNormal2!, uniforms.realArm2!);
  hook(mat, uniforms, ['#define REAL_GROUND', `#define GROUND_SEGMENTS ${opts.segments.length}`], `real-ground-${opts.segments.length}`);
  mat.name = 'real:ground';
  return mat;
};

export interface WrappedOptions {
  set: string;
  color?: THREE.ColorRepresentation;
  roughness?: number;
  metalness?: number;
  relief?: number;
  side?: THREE.Side;
  sway?: number;
  swayPivot?: number;
  /** How damp the foot of an upright face is, 0 to 1, as for `RealOptions`. */
  weather?: number;
}

// Gusts of wind. Over the steady breeze, patches of stronger wind roll across the map the way the far clouds
// drift, a little wider across the wind than along it. Where one passes, grass flattens downwind and shows the
// paler side of its blades, so a lawn or a field of wheat ripples as it goes by, and leaves and cloth stir
// harder. It is worked out for each corner from where it is and the clock, from a smooth noise that the wind
// carries along.
export const GUST = {
  /** The way the wind blows over the ground (x, z): the way the far clouds drift. */
  way: new THREE.Vector2(4.2, 1.6).normalize(),
  /** How fast a gust crosses the map, in metres a second. */
  speed: 4.5,
  /** How big a gust is along the wind and across it, in metres. */
  along: 9,
  across: 16,
};
/** How much lighter grass is where the strongest gust flattens it. */
const GUST_SHEEN = 0.3;
/** How much paler trodden grass is where it lies flattest: blades laid down show their paler sides too. */
const TROD_SHEEN = 0.15;

const SWAY_ONLY_PARS = /* glsl */ `
uniform float realTime;
uniform float realSway;
uniform float realSwayPivot;
uniform float realGust;
// How much harder a gust stirs this surface, and how far it bends it downwind, for each metre it sways.
uniform vec2 realGustBend;
varying float vRealGust;
// How hard this surface is trodden down by feet walking through it (0 for things that are not grass), the trodden
// ground around the eye, and where it lies (see trample.ts).
uniform float realPush;
uniform sampler2D realTrail;
uniform vec3 realTrailAt;
varying float vRealTrod;
float realGustHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float realGustNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(realGustHash(i), realGustHash(i + vec2(1.0, 0.0)), f.x), mix(realGustHash(i + vec2(0.0, 1.0)), realGustHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// How strong the wind is here, 0 to 1: patches carried downwind that change shape slowly as they go.
float realGustAt(vec2 p, float t) {
  const vec2 way = vec2(${GUST.way.x.toFixed(4)}, ${GUST.way.y.toFixed(4)});
  vec2 q = vec2(dot(p, way) - t * ${GUST.speed.toFixed(2)}, dot(p, vec2(-way.y, way.x)));
  float n = 0.65 * realGustNoise(vec2(q.x / ${GUST.along.toFixed(1)}, q.y / ${GUST.across.toFixed(1)} + t * 0.02))
    + 0.35 * realGustNoise(vec2(q.x / ${(GUST.along * 0.45).toFixed(2)} + 3.1, q.y / ${(GUST.across * 0.45).toFixed(2)} + 1.7 - t * 0.05));
  return smoothstep(0.5, 0.78, n);
}
`;

const SWAY_ONLY = /* glsl */ `
{
  vec4 swayLocal = vec4(transformed, 1.0);
  mat3 swayFrame = mat3(modelMatrix);
  #ifdef USE_INSTANCING
    swayLocal = instanceMatrix * swayLocal;
    swayFrame = swayFrame * mat3(instanceMatrix);
  #endif
  vec4 swayWorld = modelMatrix * swayLocal;
  float swayAmount = realSway * abs(position.y - realSwayPivot);
  float gust = realGust > 0.0 ? realGust * realGustAt(swayWorld.xz, realTime) : 0.0;
  float stir = 1.0 + realGustBend.x * gust;
  transformed.x += sin(realTime * 1.7 + swayWorld.x * 0.6 + swayWorld.z * 0.4) * swayAmount * 0.06 * stir;
  transformed.z += cos(realTime * 1.3 + swayWorld.x * 0.3 - swayWorld.z * 0.5) * swayAmount * 0.045 * stir;
  // Bent downwind: the way the wind blows, turned into this surface's own frame.
  if (gust * realGustBend.y > 0.0) {
    vec3 downwind = inverse(swayFrame) * vec3(${GUST.way.x.toFixed(4)}, 0.0, ${GUST.way.y.toFixed(4)});
    transformed += normalize(vec3(downwind.x, 0.0, downwind.z)) * swayAmount * realGustBend.y * gust;
  }
  vRealGust = gust * smoothstep(0.0, 0.5, swayAmount);
  // Trodden down by feet that walked through it, lying the way it was pushed and springing back up as the
  // trodden ground fades. Each tuft looks at the ground under its own root, so it lies down whole; feet well
  // above or below that root (on a wall walk, or a terrace below) press nothing.
  vRealTrod = 0.0;
  if (realPush > 0.0 && position.y > 0.0) {
    vec4 root = vec4(0.0, 0.0, 0.0, 1.0);
    #ifdef USE_INSTANCING
      root = instanceMatrix * root;
    #endif
    root = modelMatrix * root;
    vec2 trailUv = (root.xz - realTrailAt.xy) / realTrailAt.z + 0.5;
    if (trailUv.x > 0.0 && trailUv.x < 1.0 && trailUv.y > 0.0 && trailUv.y < 1.0) {
      vec4 trodden = texture2D(realTrail, trailUv);
      float pressed = trodden.b * (1.0 - smoothstep(0.4, 1.2, abs(trodden.a - root.y)));
      if (pressed > 0.0) {
        vec3 lie = inverse(swayFrame) * vec3(trodden.r, 0.0, trodden.g);
        float bendBy = 0.6 + 0.4 * realPush;
        transformed.xz += normalize(lie.xz + vec2(1e-6, 0.0)) * position.y * 0.9 * bendBy * pressed;
        transformed.y -= position.y * 0.5 * bendBy * pressed;
        vRealTrod = pressed * smoothstep(0.0, 0.3, position.y);
      }
    }
  }
}
`;

/**
 * Adds wind to a stock material. `bend` is how much harder a gust stirs it and how far it bends it downwind,
 * for each metre it sways (see `GUST`).
 */
const blow = (mat: THREE.Material, sway: number, pivot: number, key: string, fragment?: (source: string) => string, bend: readonly [number, number] = [0.8, 0.08], pushed = false): void => {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.realTime = realGlobals.time;
    shader.uniforms.realSway = { value: sway };
    shader.uniforms.realSwayPivot = { value: pivot };
    shader.uniforms.realGust = realGlobals.gust;
    shader.uniforms.realGustBend = { value: new THREE.Vector2(bend[0], bend[1]) };
    shader.uniforms.realPush = pushed ? realGlobals.push : { value: 0 };
    shader.uniforms.realTrail = realGlobals.trail;
    shader.uniforms.realTrailAt = realGlobals.trailAt;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + SWAY_ONLY_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + SWAY_ONLY);
    if (fragment) shader.fragmentShader = fragment(shader.fragmentShader);
  };
  mat.customProgramCacheKey = () => key;
};

/**
 * A photographed surface for shapes that bring their own texture coordinates: round towers, roofs,
 * trunks, cloth. The coordinates count repeats of the picture, so the shape decides the scale.
 */
export const wrappedMaterial = (opts: WrappedOptions): THREE.MeshStandardMaterial => {
  const arm = worldTexture(`${opts.set}/arm.webp`, false);
  const mat = new THREE.MeshStandardMaterial({
    color: opts.color ?? 0xffffff,
    vertexColors: true,
    map: worldTexture(`${opts.set}/color.webp`, true),
    normalMap: worldTexture(`${opts.set}/normal.webp`, false),
    normalScale: new THREE.Vector2(opts.relief ?? 1, opts.relief ?? 1),
    // One picture holds crevice shadow in red, roughness in green and metal in blue, which is how three reads them.
    aoMap: arm,
    roughnessMap: arm,
    roughness: opts.roughness ?? 1,
    metalness: opts.metalness ?? 0,
    side: opts.side ?? THREE.FrontSide,
  });
  if (opts.sway) blow(mat, opts.sway, opts.swayPivot ?? 0, 'wrapped-sway');
  else mat.customProgramCacheKey = () => 'wrapped';
  const weather = (opts.weather ?? 0) > 0 ? weatherUniforms(opts.weather!) : null;
  if (weather) {
    const key = mat.customProgramCacheKey;
    mat.customProgramCacheKey = () => `${key.call(mat)}-weather`;
  }
  // Dimmed where walls hide the sky, like the rest of the world (see worldShade.ts).
  const windOnly = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    windOnly.call(mat, shader, renderer);
    takeShade(shader);
    if (weather) {
      weatherPars(shader, weather);
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', () => '#include <color_fragment>\n' + weatherFragment('texture2D( aoMap, vAoMapUv ).r'));
    }
  };
  mat.name = `wrapped:${opts.set}`;
  return mat;
};

/**
 * Leafy branches on flat cards. The card's own normals are kept on both faces, so a crown shades as one soft mass.
 * Leaves the sun still reaches glow when it is behind them (see leafGlow.ts).
 */
export const leafMaterial = (sheet: string, sway: number): THREE.MeshStandardMaterial => {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: worldTexture(sheet, true, false),
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.78,
    metalness: 0,
  });
  // A crown stirs harder in a gust but is not bent over by it.
  blow(mat, sway, 0, 'leaves', (source) => source.replace('#include <normal_fragment_maps>', 'normal = normalize(vNormal);'), [0.5, 0]);
  const windOnly = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    windOnly.call(mat, shader, renderer);
    glowThroughLeaves(shader);
  };
  mat.name = 'leaves';
  return mat;
};

/**
 * Tufts of grass on small crossed cards, tinted one by one and moved by the wind. Short tufts are lit at the
 * corners of their cards (see grassLight.ts). Tall ones such as wheat are lit for every dot: their cards are
 * big enough near the eye for the difference to show, and lighting them at the corners saves nothing.
 */
export const grassMaterial = (sheet: string, sway: number, tall = false): THREE.MeshStandardMaterial => {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: worldTexture(sheet, true, false),
    alphaTest: 0.28,
    // Where the picture is smoothed (see the quality settings), blade edges are smoothed with it.
    alphaToCoverage: true,
    side: THREE.DoubleSide,
    roughness: 0.85,
    metalness: 0,
  });
  blow(
    mat,
    sway,
    0,
    tall ? 'grass-tall' : 'grass',
    (source) =>
      source
        .replace('#include <common>', '#include <common>\nvarying float vRealGust;\nvarying float vRealTrod;')
        // Blades flattened by a gust show their paler side, so a gust crossing a lawn is seen as a lighter patch.
        .replace('#include <map_fragment>', `#include <map_fragment>\n  diffuseColor.rgb *= 1.0 + vRealGust * ${GUST_SHEEN.toFixed(2)} + vRealTrod * ${TROD_SHEEN.toFixed(2)};`)
        .replace('#include <normal_fragment_maps>', 'normal = normalize(vNormal);'),
    [1.2, 0.16],
    true,
  );
  const windOnly = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    windOnly.call(mat, shader, renderer);
    // Short grass takes the shade where walls hide the sky at its corners, with the rest of its light.
    if (tall) takeShade(shader);
    else lightAtCorners(shader);
  };
  mat.name = 'grass';
  return mat;
};

export interface CloseOptions {
  /** A grey grain picture in assets/world/detail: mid grey is flat, darker is a crease, lighter a ridge. */
  grain: string;
  /** Metres that one repeat of the grain covers. */
  size: number;
  /** How much the fine grain darkens and lightens the colour, and how deep it reads in the light. */
  strength: number;
  depth: number;
  /** How much the same grain, four times larger, mottles the colour: the scuffs and wear of a used thing. */
  wear?: number;
  /** How much folds in the shape itself are darkened and its ridges lightened, as dirt and rubbing would. */
  crease?: number;
  /** Makes the hot, orange parts of the thing's own picture glow like embers. 0 is none. */
  glow?: number;
}

/**
 * Fine grain for something held at arm's length. A model's own picture is made to read from across a
 * yard, and is a smear of flat colour when it fills a third of the screen. This lays a photographed grain
 * (old wood) over it by where each point sat when the model was made, so it stays put on fingers
 * that bend, and lets the light catch it.
 */
export const closeDetail = (mat: THREE.MeshStandardMaterial, opts: CloseOptions): void => {
  const uniforms = {
    closeGrain: { value: worldTexture(`detail/${opts.grain}.webp`, false) },
    closeScale: { value: 1 / opts.size },
    closeStrength: { value: opts.strength },
    closeDepth: { value: opts.depth },
    closeWear: { value: opts.wear ?? 0 },
    closeCrease: { value: opts.crease ?? 0 },
    closeGlow: { value: opts.glow ?? 0 },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vClosePos;\nvarying vec3 vCloseNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvClosePos = position;\nvCloseNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
varying vec3 vClosePos;
varying vec3 vCloseNormal;
uniform sampler2D closeGrain;
uniform float closeScale;
uniform float closeStrength;
uniform float closeDepth;
uniform float closeWear;
uniform float closeCrease;
uniform float closeGlow;
vec3 gCloseWeights = vec3(0.0, 1.0, 0.0);
float gCloseHere = 0.5;
float gCloseHot = 0.0;
float closeAt(vec3 p) {
  vec3 q = p * closeScale;
  return dot(vec3(texture2D(closeGrain, q.zy).r, texture2D(closeGrain, q.xz).r, texture2D(closeGrain, q.xy).r), gCloseWeights);
}
// Tips the surface by the slope of the grain, the way three's own bump mapping does.
vec3 closeBump(vec3 surfPos, vec3 surfNorm, vec2 dHdxy, float faceDirection) {
  vec3 vSigmaX = normalize(dFdx(surfPos.xyz));
  vec3 vSigmaY = normalize(dFdy(surfPos.xyz));
  vec3 R1 = cross(vSigmaY, surfNorm);
  vec3 R2 = cross(surfNorm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDirection;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surfNorm - vGrad);
}`)
      .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
  {
    vec3 w = pow(abs(normalize(vCloseNormal)), vec3(4.0));
    gCloseWeights = w / (w.x + w.y + w.z);
    gCloseHere = closeAt(vClosePos);
    float worn = closeAt(vClosePos.yzx * 0.23 + 0.37);
    // Embers: the parts of the picture that are far redder than they are blue.
    gCloseHot = smoothstep(0.22, 0.55, diffuseColor.r - diffuseColor.b * 1.6 - diffuseColor.g * 0.25) * step(0.0001, closeGlow);
    diffuseColor.rgb *= 1.0 + ((gCloseHere - 0.5) * closeStrength + (worn - 0.5) * closeWear) * 2.0 * (1.0 - gCloseHot * 0.6);
  }`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
  {
    // How sharply the shape itself bends here, per metre: folds are below zero, ridges above.
    vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
    float bend = (dot(dFdx(normal), px) + dot(dFdy(normal), py)) / max(dot(px, px) + dot(py, py), 1e-9);
    float fold = clamp(-bend / 260.0, 0.0, 1.0), ridge = clamp(bend / 420.0, 0.0, 1.0);
    diffuseColor.rgb *= (1.0 - fold * closeCrease) * (1.0 + ridge * closeCrease * 0.4);
    float hx = closeAt(vClosePos + dFdx(vClosePos)) - gCloseHere;
    float hy = closeAt(vClosePos + dFdy(vClosePos)) - gCloseHere;
    normal = closeBump(-vViewPosition, normal, vec2(hx, hy) * closeDepth, faceDirection);
  }`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
  // Ridges are rubbed smoother than the creases between them.
  roughnessFactor = clamp(roughnessFactor - (gCloseHere - 0.5) * 0.4, 0.25, 1.0);`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
  totalEmissiveRadiance += diffuseColor.rgb * gCloseHot * closeGlow;`);
  };
  mat.customProgramCacheKey = () => `close-${opts.glow ? 'g' : 'n'}`;
  mat.needsUpdate = true;
};
