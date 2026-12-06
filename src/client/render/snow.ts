// Snow for the Winter festival: snow lying on everything that faces the sky, and snow falling round the eye.
//
// Lying snow is worked out for each dot of a world surface as it is drawn. It lies on what faces up, thickest on
// flat ground and thinner, in patches, on steeper slopes; not at all on walls. It keeps off anything with a roof or
// a floor above it, which the map's baked heights tell (worldShade.ts: the height of the top of what stands in each
// half-metre cell): a dot well below the top of its cell is under something. It is drawn over the surface's own
// colour, after the tints of its pieces, so snow on a red roof is white and not pink, and it smooths the surface's
// relief, as snow fills the joints between cobbles. Paths that are walked are trodden half bare.
//
// Falling snow is a box of flakes that goes with the eye, as the motes do (motes.ts): each flake has its own place
// in the world and comes down on the breeze, swaying, and the box wraps them round. None falls under a roof.
//
// All of it is turned on and off by one number, `realGlobals.snow`, so the festival can come and go without the
// world being built again.

import * as THREE from 'three';
import { realGlobals } from './real';
import { worldShade } from './worldShade';

/** The colour of lying snow, in linear light: white with a touch of blue, kept below full white so the low sun does not burn it out. */
export const SNOW_WHITE = [0.6, 0.62, 0.66] as const;
/** How rough snow is, and how much of the surface's own relief still shows through it. */
const SNOW_ROUGH = 0.78;
const SNOW_RELIEF_KEPT = 0.2;

/**
 * GLSL for working out how much snow lies on a dot. Needs `realSnow` (realGlobals.snow) and `snowNoise`
 * (realGlobals.noise); with `SNOW_SHADE` defined it also reads the shade's heights, which the shader must take
 * first (see `takeShade`), to keep snow out from under roofs.
 */
export const SNOW_PARS = /* glsl */ `
uniform float realSnow;
uniform sampler2D snowNoise;
float gSnow = 0.0;
// How much snow lies on a dot of the world at \`at\` facing \`n\`, both in world space, 0 to 1. \`bare\` is how much
// of it has been trodden or swept away, 0 to 1: it lies in fewer patches, each as thick.
float snowLies( vec3 at, vec3 n, float bare ) {
  if ( realSnow <= 0.0 ) return 0.0;
  // A roof as steep as most here still holds its snow; only steeper than that does it slide off.
  float up = smoothstep( 0.4, 0.68, n.y );
  if ( up <= 0.0 ) return 0.0;
  float open = 1.0;
  #ifdef SNOW_SHADE
    vec2 uv = ( at.xz - worldShadeBox.xy ) * worldShadeBox.zw;
    if ( uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0 ) {
      float top = texture2D( worldShadeHigh, uv ).x;
      open = smoothstep( - 0.9, - 0.3, at.y - top );
    }
  #endif
  if ( open <= 0.0 ) return 0.0;
  // Drifts a few metres across, ragged at their edges. On the flat it covers all but the odd bare patch;
  // on a slope it thins to patches.
  float drift = texture2D( snowNoise, at.xz * 0.061 + 0.17 ).g * 0.7 + texture2D( snowNoise, at.xz * 0.37 + 0.53 ).r * 0.3;
  // Patches trodden bare have softer edges, as trodden snow does.
  float lie = smoothstep( 0.0, 0.12 + 0.12 * bare, drift - 0.52 + 0.4 * up - 0.42 * bare );
  return open * lie * realSnow;
}
`;

/** GLSL, run after the surface's colour and its tints: lays the snow worked out in `gSnow` over it. */
export const SNOW_COLOR = /* glsl */ `
if ( gSnow > 0.0 ) {
  // A little unevenness, as snow lies thicker and thinner.
  float grain = texture2D( snowNoise, vSnowAt.xz * 1.9 + 0.29 ).b;
  vec3 snow = vec3( ${SNOW_WHITE.map((v) => v.toFixed(3)).join(', ')} ) * ( 0.93 + 0.14 * grain );
  diffuseColor.rgb = mix( diffuseColor.rgb, snow, gSnow );
}
`;

/** GLSL, run after the surface's roughness and metal are worked out. */
export const SNOW_SURFACE = /* glsl */ `
roughnessFactor = mix( roughnessFactor, ${SNOW_ROUGH.toFixed(2)}, gSnow );
metalnessFactor *= 1.0 - gSnow;
`;

/** GLSL, run after the surface's relief: snow fills it in. `smooth` is the surface without its relief, in view space. */
export const snowSmooths = (smooth: string): string => /* glsl */ `
if ( gSnow > 0.0 ) normal = normalize( mix( normal, ${smooth}, gSnow * ${(1 - SNOW_RELIEF_KEPT).toFixed(2)} ) );
`;

/** Hands a shader the snow's settings. */
export const snowUniforms = (shader: THREE.WebGLProgramParametersWithUniforms): void => {
  realGlobals.noise.value ??= blankNoise();
  shader.uniforms.realSnow = realGlobals.snow;
  shader.uniforms.snowNoise = realGlobals.noise;
};

let blank: THREE.DataTexture | null = null;
/** A mid-grey stand-in until the world's own noise is made. */
const blankNoise = (): THREE.Texture => {
  blank ??= Object.assign(new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1), { needsUpdate: true });
  return blank;
};

/**
 * Lays snow on a stock standard material that has taken the shade (see `takeShade`), as round towers, roofs and
 * trunks are: where each dot is comes from the shade's own reading of it.
 */
export const snowOnStock = (shader: THREE.WebGLProgramParametersWithUniforms): void => {
  for (const part of ['#include <color_fragment>', '#include <roughnessmap_fragment>', '#include <metalnessmap_fragment>', '#include <normal_fragment_maps>']) {
    if (!shader.fragmentShader.includes(part)) throw new Error('three has changed its standard shader; see snow.ts');
  }
  if (!shader.fragmentShader.includes('varying vec3 vShadeAt;')) throw new Error('snow needs the shade: call takeShade first');
  if (!shader.fragmentShader.includes('void main() {')) throw new Error('three has changed its standard shader; see snow.ts');
  snowUniforms(shader);
  // After everything else the shader declares, the shade's heights among them.
  shader.fragmentShader = shader.fragmentShader
    .replace('void main() {', () => '#define SNOW_SHADE\n' + SNOW_PARS + 'void main() {')
    .replace(
      '#include <color_fragment>',
      () =>
        '#include <color_fragment>\n' +
        // The shade is read three quarters of a metre out from a surface, along the level; the dot itself is back from there.
        'vec3 snowNormal = normalize( vShadeNormal );\nvec3 vSnowAt = vShadeAt - vec3( snowNormal.x, 0.0, snowNormal.z ) * 0.75;\ngSnow = snowLies( vSnowAt, snowNormal, 0.0 );\n' +
        SNOW_COLOR,
    )
    .replace('#include <metalnessmap_fragment>', () => '#include <metalnessmap_fragment>\n' + SNOW_SURFACE)
    .replace('#include <normal_fragment_maps>', () => '#include <normal_fragment_maps>\n' + snowSmooths('nonPerturbedNormal'));
};

/**
 * Snow on leaves: the tops of crowns, which face the sky. A leaf card keeps the crown's own normals (leafMaterial),
 * so the upper half of every crown is white. Crowns stand in the open, so the shade is not read.
 */
export const snowOnLeaves = (shader: THREE.WebGLProgramParametersWithUniforms): void => {
  if (!shader.fragmentShader.includes('#include <color_fragment>')) throw new Error('three has changed its standard shader; see snow.ts');
  snowUniforms(shader);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', () => '#include <common>\nvarying vec3 vSnowAt;\nvarying vec3 vSnowNormal;')
    .replace(
      '#include <fog_vertex>',
      () =>
        '{\n  vec4 snowWorld = vec4( transformed, 1.0 );\n  #ifdef USE_INSTANCING\n    snowWorld = instanceMatrix * snowWorld;\n  #endif\n  vSnowAt = ( modelMatrix * snowWorld ).xyz;\n  vSnowNormal = normalize( inverseTransformDirection( transformedNormal, viewMatrix ) );\n}\n#include <fog_vertex>',
    );
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', () => '#include <common>\nvarying vec3 vSnowAt;\nvarying vec3 vSnowNormal;\n' + SNOW_PARS)
    // A crown holds less than the ground does, and its leaves show through.
    .replace('#include <color_fragment>', () => '#include <color_fragment>\ngSnow = 0.8 * snowLies( vSnowAt, normalize( vSnowNormal ), 0.0 );\n' + SNOW_COLOR);
};

/** The colour of winter grass, dry and pale as straw, in linear light. */
const WINTER_GRASS = [0.36, 0.33, 0.24] as const;
/** GLSL for grass: blades poking through snow are winter's, dry and pale, with frost on them. */
export const SNOW_GRASS = /* glsl */ `
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( ${WINTER_GRASS.map((v) => v.toFixed(3)).join(', ')} ), 0.7 * realSnow );
`;

// ------------------------------------------------------------------------------------------ falling snow

/** The box of air round the eye that snow falls through: its width and depth, its height, and how far below the eye it starts. */
export const FALL_BOX = { wide: 30, high: 14, below: 3 };
/** How many flakes fill the box at full quality. */
export const FLAKE_COUNT = 5000;
/** How fast flakes come down, slowest and fastest, in metres a second. */
export const FALL_SPEED = [0.55, 1.05] as const;
/** The breeze that carries them, in metres a second: the way the clouds drift. */
const BREEZE = [0.42, 0.16] as const;
/** A flake's size, in metres across; it is never drawn smaller than `MIN_DOTS` across. */
const FLAKE_SIZE = 0.028;
const MIN_DOTS = 1.6;

const FALL_VERTEX = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
attribute vec4 seed;
uniform float snowTime;
uniform float snowPixels;
uniform float realSnow;
uniform sampler2D worldShadeHigh;
uniform vec4 worldShadeBox;
varying float vFlake;
void main() {
  const vec3 BOX = vec3( ${FALL_BOX.wide.toFixed(1)}, ${FALL_BOX.high.toFixed(1)}, ${FALL_BOX.wide.toFixed(1)} );
  float turn = seed.w * 6.2832;
  float speed = mix( ${FALL_SPEED[0].toFixed(2)}, ${FALL_SPEED[1].toFixed(2)}, fract( seed.w * 13.7 ) );
  vec3 drift = vec3( ${BREEZE[0].toFixed(3)}, - speed, ${BREEZE[1].toFixed(3)} ) * snowTime
    + vec3( sin( snowTime * 0.9 + turn ), 0.0, cos( snowTime * 0.7 + turn * 1.3 ) ) * 0.4;
  vec3 low = cameraPosition - vec3( BOX.x * 0.5, ${FALL_BOX.below.toFixed(1)}, BOX.z * 0.5 );
  vec3 at = low + fract( ( seed.xyz * BOX + drift - low ) / BOX ) * BOX;
  vec4 worldPosition = vec4( at, 1.0 );
  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;
  float far = - mvPosition.z;
  // Faded in at the box's edges, and kept out of the eye itself.
  vec3 into = ( at - low ) / BOX;
  float edge = smoothstep( 0.0, 0.15, min( min( into.x, 1.0 - into.x ), min( into.z, 1.0 - into.z ) ) )
    * smoothstep( 0.0, 0.1, into.y ) * smoothstep( 0.0, 0.2, 1.0 - into.y )
    * smoothstep( 0.35, 1.2, far );
  // None falls under a roof or an arch.
  vec2 uv = ( at.xz - worldShadeBox.xy ) * worldShadeBox.zw;
  if ( uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0 ) {
    float top = texture2D( worldShadeHigh, uv ).x;
    edge *= smoothstep( - 0.6, 0.0, at.y - top );
  }
  float dots = ${FLAKE_SIZE.toFixed(4)} * ( 0.55 + 0.9 * fract( seed.w * 5.13 ) ) * snowPixels / max( far, 0.1 );
  // Near the eye a flake is a soft speck, not a ball.
  gl_PointSize = clamp( dots, ${MIN_DOTS.toFixed(1)}, snowPixels * 0.006 );
  // A flake smaller than the dot it is drawn on is fainter instead, so the far ones do not glitter.
  float small = min( 1.0, dots / ${MIN_DOTS.toFixed(1)} );
  vFlake = edge * small * realSnow;
  #include <shadowmap_vertex>
}
`;

const FALL_FRAGMENT = /* glsl */ `
uniform vec3 snowLit;
uniform vec3 snowShaded;
varying float vFlake;
#include <common>
#include <packing>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = dot( q, q );
  if ( r > 1.0 || vFlake < 0.01 ) discard;
  float soft = 1.0 - smoothstep( 0.25, 1.0, r );
  gl_FragColor = vec4( mix( snowShaded, snowLit, getShadowMask() ), soft * vFlake * 0.9 );
}
`;

export interface Snowfall {
  points: THREE.Points;
  material: THREE.ShaderMaterial;
  /** Draws only this share of the flakes, 0 to 1 (lower quality draws fewer). */
  thin(share: number): void;
}

/**
 * The falling snow of one world, lit by its sun where the sun reaches it and by its sky in shade (`sky`, the
 * colour of the sky's light). It goes with the eye, so it needs no placing, and shows only while `realGlobals.snow`
 * is above nothing.
 */
export const makeSnowfall = (sun: THREE.DirectionalLight, sky: THREE.ColorRepresentation, count = FLAKE_COUNT, seed = 11): Snowfall => {
  let s = seed >>> 0;
  const rand = (): number => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = rand();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
  // A flake is lit about as a white card would be: by the sun, and by the sky, softly.
  const skyLight = new THREE.Color(sky);
  const shaded = new THREE.Color(SNOW_WHITE[0], SNOW_WHITE[1], SNOW_WHITE[2]).multiply(skyLight).multiplyScalar(0.9);
  const lit = new THREE.Color(SNOW_WHITE[0], SNOW_WHITE[1], SNOW_WHITE[2]).multiply(new THREE.Color().copy(sun.color).multiplyScalar(sun.intensity / Math.PI)).add(shaded);
  const material = new THREE.ShaderMaterial({
    vertexShader: FALL_VERTEX,
    fragmentShader: FALL_FRAGMENT,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.lights, { snowLit: { value: lit }, snowShaded: { value: shaded }, snowPixels: { value: 800 } }]),
    lights: true,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  material.uniforms.snowTime = realGlobals.time;
  material.uniforms.realSnow = realGlobals.snow;
  material.uniforms.worldShadeHigh = worldShade.high;
  material.uniforms.worldShadeBox = worldShade.box;
  material.name = 'snowfall';
  const points = new THREE.Points(geo, material);
  points.name = 'snowfall';
  points.frustumCulled = false;
  points.receiveShadow = true;
  points.castShadow = false;
  points.renderOrder = 19;
  const size = new THREE.Vector2();
  points.onBeforeRender = (renderer, _scene, camera) => {
    const fov = (camera as THREE.PerspectiveCamera).fov ?? 70;
    renderer.getDrawingBufferSize(size);
    const target = renderer.getRenderTarget();
    const high = target ? target.height : size.y;
    material.uniforms.snowPixels!.value = high / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
  };
  return {
    points,
    material,
    thin(share) {
      geo.setDrawRange(0, Math.round(count * Math.min(1, Math.max(0, share))));
    },
  };
};
