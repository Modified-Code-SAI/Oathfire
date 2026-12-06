// The far land's light. The hills and mountains round every map are one sheet of land hundreds of metres
// off, too far to need three's own lights, so their colours, the haze of distance and the sunlit air are
// worked out once for each corner of the sheet (see `landGeo` in realWorld.ts). Lit only at the corners,
// though, each slope is one flat colour across many metres and the range reads as a cut-out. Here the sun is
// worked out again for each dot, on a surface roughened by gullies and crests far finer than the sheet's
// corners: crests catch the low sun and gullies fall into shade. The haze also thins toward the peaks, so
// the range stands out from the air in front of it instead of melting into it. And the clouds in the sky
// throw their shadows on it: patches where the sun is dimmed, carried slowly across the hills and mountains
// by the wind, so the land beyond the map is alive. They are kept off the land near the map, so a match is
// never fought in a cloud's shade.

import * as THREE from 'three';
import { realNoise } from './real';

/** What a world's far land needs to light itself: the way to the sun, its light and the sky's fill. */
export interface FarLandLight {
  toSun: THREE.Vector3;
  sun: THREE.Color;
  sky: THREE.Color;
  /** How much the land's shape shows in its light, 0 for none and 1 for full; and how much of the haze is lifted off the peaks, 0 to 1. */
  detail: number;
  clear: number;
  /** How much of the sun a cloud's shadow takes away, 0 to 1, and how much of the sky is cloud, 0 to 1. Left out, no clouds. */
  clouds?: [number, number];
  /** The mountains' bare rock and snow, in linear light. Left out, each dot keeps the colour of the sheet's corners. */
  rock?: THREE.Color;
  snow?: THREE.Color;
  /** The woods on the hills drawn tree by tree, and the share of their trees in autumn colours, 0 to 1. Left out, the woods are one flat colour. */
  woods?: { autumn: number };
}

/**
 * Where the land turns to bare rock, and where snow lies on it, by `height + slope + patch` (see `landGeo` in
 * realWorld.ts, which colours the sheet's corners by the same rules, and the far land's dots below). Snow
 * starts low enough to cap the tallest peaks, and keeps off faces too steep to hold it.
 */
export const ROCK_FROM = 62;
export const ROCK_BY = 118;
export const SNOW_FROM = 116;
export const SNOW_BY = 142;

/** Heights the haze starts to thin at and is thinnest by, in metres. */
export const CLEAR_FROM = 10;
export const CLEAR_BY = 150;

/** How wide a tree's crown is in the far woods, in metres. */
export const CROWN = 7;

/** How rough the land is made below the size of the sheet's corners, in metres of height, at full detail. */
const ROUGH = 5;

/** How high the clouds are, in metres, and how far from the middle of the map their shadows start to fall and fall in full. */
export const CLOUD_HIGH = 600;
export const SHADE_FROM = 140;
export const SHADE_BY = 260;

/** Where the cloud shadows have drifted to after this many seconds, in metres, along x and z. */
export const cloudDrift = (time: number): [number, number] => [time * 4.2, time * 1.6];

/** The edge of a cloud: the noise rises from nothing to full cloud over this much. */
const EDGE = 0.12;

/**
 * The noise level clouds start at, for a share of the sky that is cloud. The noise below has a spread of
 * about 0.2 round 0 and is close to evenly spread in the middle, so a share is turned into a level by its
 * quantile, less half the edge.
 */
export const cloudLevel = (cover: number): number => 0.27 * (1 - 2 * cover) - EDGE / 2;

const VERTEX_PARS = /* glsl */ `
attribute vec4 landHaze;
attribute vec3 landAir;
attribute float landHollow;
attribute float landWood;
varying float vLandWood;
varying vec3 vLandAt;
varying vec3 vLandNormal;
varying vec4 vLandHaze;
varying vec3 vLandAir;
varying float vLandHollow;
`;

const VERTEX = /* glsl */ `
vLandAt = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
vLandNormal = normalize( mat3( modelMatrix ) * normal );
vLandHaze = landHaze;
vLandAir = landAir;
vLandHollow = landHollow;
vLandWood = landWood;
`;

const FRAGMENT_PARS = /* glsl */ `
uniform vec3 landSun;
uniform vec3 landSunLight;
uniform vec3 landSky;
uniform vec2 landShape;
uniform vec4 landClouds;
uniform vec3 landRock;
uniform vec3 landSnow;
uniform float landRecolour;
uniform vec2 landWoods;
uniform sampler2D landNoiseMap;
varying float vLandWood;
varying vec3 vLandAt;
varying vec3 vLandNormal;
varying vec4 vLandHaze;
varying vec3 vLandAir;
varying float vLandHollow;

float landHash( vec2 p ) {
	vec3 q = fract( vec3( p.xyx ) * 0.1031 );
	q += dot( q, q.yzx + 33.33 );
	return fract( ( q.x + q.y ) * q.z );
}
// Smooth noise from slopes at the corners of a grid, and how steeply it rises each way: x is the height,
// from -1 to 1 or near it, and y and z its slope along the two sides of the grid.
vec3 landNoise( vec2 p ) {
	vec2 i = floor( p ), f = fract( p );
	vec2 u = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 );
	vec2 du = 30.0 * f * f * ( f * ( f - 2.0 ) + 1.0 );
	float a = landHash( i ) * 6.2831853, b = landHash( i + vec2( 1.0, 0.0 ) ) * 6.2831853;
	float c = landHash( i + vec2( 0.0, 1.0 ) ) * 6.2831853, d = landHash( i + vec2( 1.0, 1.0 ) ) * 6.2831853;
	vec2 ga = vec2( cos( a ), sin( a ) ), gb = vec2( cos( b ), sin( b ) ), gc = vec2( cos( c ), sin( c ) ), gd = vec2( cos( d ), sin( d ) );
	float va = dot( ga, f ), vb = dot( gb, f - vec2( 1.0, 0.0 ) ), vc = dot( gc, f - vec2( 0.0, 1.0 ) ), vd = dot( gd, f - vec2( 1.0, 1.0 ) );
	float k = va - vb - vc + vd;
	return 1.4 * vec3(
		va + u.x * ( vb - va ) + u.y * ( vc - va ) + u.x * u.y * k,
		ga + u.x * ( gb - ga ) + u.y * ( gc - ga ) + u.x * u.y * ( ga - gb - gc + gd ) + du * ( u.yx * k + vec2( vb, vc ) - va ) );
}
// How steeply the roughness below the size of the sheet's corners rises along x and along z, in parts of
// ROUGH a metre. Layers too fine for a dot to show are left out, so nothing shimmers in the distance; the
// layers get finer, so once one is left out the rest are too.
vec2 landRough( vec2 p, float footprint ) {
	vec2 slope = vec2( 0.0 );
	float amp = 0.5, size = 24.0;
	for ( int o = 0; o < 4; o ++ ) {
		float shown = clamp( size / ( footprint * 6.0 ) - 1.0, 0.0, 1.0 );
		if ( shown <= 0.0 ) break;
		slope += amp * shown / size * landNoise( p / size + float( o ) * 7.31 ).yz;
		amp *= 0.5;
		size *= 0.5;
	}
	return slope;
}
// Smooth noise from the noise picture every surface shares, one random value a cell: each cell is eased into
// the next, so the cells read as round bumps and not as the picture's squares.
float landCells( vec2 p, float channel ) {
	vec2 q = p - 0.5, i = floor( q ), f = fract( q );
	f = f * f * ( 3.0 - 2.0 * f );
	vec4 v = texture2D( landNoiseMap, ( i + f + 0.5 ) / 64.0 );
	return channel < 0.5 ? v.r : channel < 1.5 ? v.g : v.b;
}
// How much of this spot lies in a cloud's shadow, 0 to 1. The clouds are a layer of noise high up, and the
// shadow is found where the way to the sun crosses it, so higher land sees it shifted, as it would.
float landCloud( vec3 at ) {
	vec2 p = at.xz + landSun.xz / max( landSun.y, 0.05 ) * ( ${CLOUD_HIGH.toFixed(1)} - at.y ) + landClouds.xy;
	float f = landNoise( p / 150.0 ).x * 0.6 + landNoise( p / 65.0 + 3.7 ).x * 0.3 + landNoise( p / 28.0 + 9.1 ).x * 0.15;
	return smoothstep( landClouds.z, landClouds.z + ${EDGE.toFixed(2)}, f );
}
`;

const FRAGMENT = /* glsl */ `
{
	vec3 n = normalize( vLandNormal );
	float detail = landShape.x;
	float sky = 1.0;
	if ( detail > 0.0 ) {
		vec2 slope = landRough( vLandAt.xz, max( length( fwidth( vLandAt.xz ) ), 0.05 ) );
		n = normalize( n - vec3( slope.x, 0.0, slope.y ) * ( ${ROUGH.toFixed(1)} * detail ) );
		if ( landWoods.x > 0.0 ) {
			// The woods: the corners' share of trees, its edge broken up dot by dot into copses and clearings,
			// and kept off ground too steep to hold them.
			vec2 at = vLandAt.xz;
			float ragged = landCells( at / 60.0, 0.0 ) + landCells( at / 21.0 + 17.0, 1.0 ) * 0.5 - 0.75;
			float woods = smoothstep( 0.3, 0.6, vLandWood + ragged * 0.55 ) * smoothstep( 0.5, 0.7, n.y );
			// Each tree's crown, lit on its top and its sunward side and dark in the gaps between, faded out
			// where a dot is too big to show one, so nothing shimmers in the distance.
			float foot = max( length( fwidth( at ) ), 0.05 );
			float shown = woods * clamp( ${CROWN.toFixed(1)} / ( foot * 2.5 ) - 1.0, 0.0, 1.0 ) * min( detail, 1.0 );
			vec2 p = at / ${CROWN.toFixed(1)};
			float crown = landCells( p, 2.0 );
			vec2 rise = vec2( landCells( p + vec2( 0.3, 0.0 ), 2.0 ) - crown, landCells( p + vec2( 0.0, 0.3 ), 2.0 ) - crown );
			n = normalize( n - vec3( rise.x, 0.0, rise.y ) * 3.2 * shown );
			// Dark firs, lighter broadleaves in stands, and some turned in autumn.
			float kind = landCells( p * 0.31 + 5.0, 0.0 );
			vec3 tree = mix( vec3( 0.022, 0.05, 0.024 ), vec3( 0.06, 0.1, 0.028 ), smoothstep( 0.35, 0.75, kind ) );
			tree = mix( tree, mix( vec3( 0.17, 0.065, 0.016 ), vec3( 0.15, 0.11, 0.02 ), landCells( p * 0.9 + 9.0, 1.0 ) ), step( landCells( p * 0.45 + 31.0, 1.0 ), landWoods.y ) * smoothstep( 0.2, 0.5, kind ) );
			diffuseColor.rgb = mix( diffuseColor.rgb, tree, woods * min( detail, 1.0 ) );
			diffuseColor.rgb *= mix( 1.0, 0.45 + 0.8 * smoothstep( 0.15, 0.8, crown ), shown );
		}
		// The sky's light comes from above, so steep faces and the bottoms of gullies get less of it.
		sky = mix( 1.0, ( 0.7 + 0.45 * n.y ) * vLandHollow, min( detail, 1.0 ) );
		if ( landRecolour > 0.0 ) {
			// Rock and snow worked out again for this dot, on its own roughened slope, by the rules the corners
			// were coloured by: crags and screes break up each face, the rock is laid in strata, and snow
			// settles on the tallest peaks in drifts, only where the slope lets it.
			float landPatch = landNoise( vLandAt.xz / 50.0 + 4.3 ).x * 0.5 + 0.5;
			float rockShare = smoothstep( ${ROCK_FROM.toFixed(1)}, ${ROCK_BY.toFixed(1)}, vLandAt.y + ( 1.0 - n.y ) * 110.0 + landPatch * 30.0 );
			float strata = 1.0 + 0.16 * sin( vLandAt.y * 0.6 + landNoise( vLandAt.xz / 70.0 + 1.3 ).x * 5.0 );
			float keep = min( detail, 1.0 ) * landRecolour;
			diffuseColor.rgb = mix( diffuseColor.rgb, landRock * strata, rockShare * 0.6 * keep );
			float snowShare = smoothstep( ${SNOW_FROM.toFixed(1)}, ${SNOW_BY.toFixed(1)}, vLandAt.y + landPatch * 24.0 + landNoise( vLandAt.xz / 17.0 + 8.2 ).x * 10.0 - ( 1.0 - n.y ) * 95.0 );
			diffuseColor.rgb = mix( diffuseColor.rgb, landSnow, snowShare * keep );
		}
	}
	float sunlit = max( dot( n, landSun ), 0.0 );
	if ( landClouds.w > 0.0 ) sunlit *= 1.0 - landClouds.w * landCloud( vLandAt ) * smoothstep( ${SHADE_FROM.toFixed(1)}, ${SHADE_BY.toFixed(1)}, length( vLandAt.xz ) );
	vec3 lit = diffuseColor.rgb * ( landSunLight * sunlit + landSky * sky );
	float clear = landShape.y * smoothstep( ${CLEAR_FROM.toFixed(1)}, ${CLEAR_BY.toFixed(1)}, vLandAt.y );
	diffuseColor.rgb = mix( lit, vLandHaze.rgb, vLandHaze.a * ( 1.0 - clear ) ) + vLandAir;
}
`;

/** The far land's material: its colours come from the sheet's corners and its light from here. */
export const farLandMaterial = (light: FarLandLight): THREE.MeshBasicMaterial => {
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
  const uniforms = {
    landSun: { value: light.toSun.clone().normalize() },
    landSunLight: { value: light.sun.clone() },
    landSky: { value: light.sky.clone() },
    landShape: { value: new THREE.Vector2(light.detail, light.clear) },
    landClouds: { value: new THREE.Vector4(0, 0, cloudLevel(light.clouds?.[1] ?? 0), light.clouds?.[0] ?? 0) },
    landRock: { value: (light.rock ?? new THREE.Color(0, 0, 0)).clone() },
    landSnow: { value: (light.snow ?? new THREE.Color(0, 0, 0)).clone() },
    landRecolour: { value: light.rock && light.snow ? 1 : 0 },
    landWoods: { value: new THREE.Vector2(light.woods ? 1 : 0, light.woods?.autumn ?? 0) },
    landNoiseMap: realNoise(),
  };
  mat.onBeforeCompile = (shader) => {
    for (const part of ['#include <common>', '#include <begin_vertex>']) {
      if (!shader.vertexShader.includes(part)) throw new Error('three has changed its basic shader; see farLand.ts');
    }
    if (!shader.fragmentShader.includes('#include <color_fragment>')) throw new Error('three has changed its basic shader; see farLand.ts');
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', () => '#include <common>\n' + VERTEX_PARS)
      .replace('#include <begin_vertex>', () => '#include <begin_vertex>\n' + VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', () => '#include <common>\n' + FRAGMENT_PARS)
      .replace('#include <color_fragment>', () => '#include <color_fragment>\n' + FRAGMENT);
  };
  mat.customProgramCacheKey = () => 'far-land';
  mat.userData.land = uniforms;
  mat.name = 'far-land';
  return mat;
};

/** Carries the cloud shadows on with the wind. */
export const driftClouds = (mat: THREE.MeshBasicMaterial, time: number): void => {
  const [x, z] = cloudDrift(time);
  const clouds = (mat.userData.land as { landClouds: { value: THREE.Vector4 } }).landClouds.value;
  clouds.x = x;
  clouds.y = z;
};

/** Draws something with the land out of the clouds' shade: for a picture made once, which cannot show them moving on. */
export const withoutClouds = (mat: THREE.MeshBasicMaterial, draw: () => void): void => {
  const clouds = (mat.userData.land as { landClouds: { value: THREE.Vector4 } }).landClouds.value;
  const dim = clouds.w;
  clouds.w = 0;
  try {
    draw();
  } finally {
    clouds.w = dim;
  }
};
