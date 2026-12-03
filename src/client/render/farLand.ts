// The far land's light. The hills and mountains round every map are one sheet of land hundreds of metres
// off, too far to need three's own lights, so their colours, the haze of distance and the sunlit air are
// worked out once for each corner of the sheet (see `landGeo` in realWorld.ts). Lit only at the corners,
// though, each slope is one flat colour across many metres and the range reads as a cut-out. Here the sun is
// worked out again for each dot, on a surface roughened by gullies and crests far finer than the sheet's
// corners: crests catch the low sun and gullies fall into shade. The haze also thins toward the peaks, so
// the range stands out from the air in front of it instead of melting into it.

import * as THREE from 'three';

/** What a world's far land needs to light itself: the way to the sun, its light and the sky's fill. */
export interface FarLandLight {
  toSun: THREE.Vector3;
  sun: THREE.Color;
  sky: THREE.Color;
  /** How much the land's shape shows in its light, 0 for none and 1 for full; and how much of the haze is lifted off the peaks, 0 to 1. */
  detail: number;
  clear: number;
}

/** Heights the haze starts to thin at and is thinnest by, in metres. */
export const CLEAR_FROM = 10;
export const CLEAR_BY = 150;

/** How rough the land is made below the size of the sheet's corners, in metres of height, at full detail. */
const ROUGH = 5;

const VERTEX_PARS = /* glsl */ `
attribute vec4 landHaze;
attribute vec3 landAir;
attribute float landHollow;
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
`;

const FRAGMENT_PARS = /* glsl */ `
uniform vec3 landSun;
uniform vec3 landSunLight;
uniform vec3 landSky;
uniform vec2 landShape;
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
// Smooth noise from slopes at the corners of a grid, from -1 to 1 or near it.
float landNoise( vec2 p ) {
	vec2 i = floor( p ), f = fract( p );
	vec2 u = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 );
	float a = landHash( i ) * 6.2831853, b = landHash( i + vec2( 1.0, 0.0 ) ) * 6.2831853;
	float c = landHash( i + vec2( 0.0, 1.0 ) ) * 6.2831853, d = landHash( i + vec2( 1.0, 1.0 ) ) * 6.2831853;
	return 1.4 * mix(
		mix( dot( vec2( cos( a ), sin( a ) ), f ), dot( vec2( cos( b ), sin( b ) ), f - vec2( 1.0, 0.0 ) ), u.x ),
		mix( dot( vec2( cos( c ), sin( c ) ), f - vec2( 0.0, 1.0 ) ), dot( vec2( cos( d ), sin( d ) ), f - vec2( 1.0, 1.0 ) ), u.x ),
		u.y );
}
// Roughness below the size of the sheet's corners, in parts of ROUGH. Layers too fine for a dot to show
// are left out, so nothing shimmers in the distance.
float landRough( vec2 p, float footprint ) {
	float sum = 0.0, amp = 0.5, size = 24.0;
	for ( int o = 0; o < 4; o ++ ) {
		float shown = clamp( size / ( footprint * 6.0 ) - 1.0, 0.0, 1.0 );
		sum += amp * shown * landNoise( p / size + float( o ) * 7.31 );
		amp *= 0.5;
		size *= 0.5;
	}
	return sum;
}
`;

const FRAGMENT = /* glsl */ `
{
	vec3 n = normalize( vLandNormal );
	float detail = landShape.x;
	float sky = 1.0;
	if ( detail > 0.0 ) {
		float footprint = max( length( fwidth( vLandAt.xz ) ), 0.05 );
		float stride = max( footprint, 1.0 );
		float h = landRough( vLandAt.xz, footprint );
		float hx = landRough( vLandAt.xz + vec2( stride, 0.0 ), footprint );
		float hz = landRough( vLandAt.xz + vec2( 0.0, stride ), footprint );
		n = normalize( n - vec3( hx - h, 0.0, hz - h ) * ( ${ROUGH.toFixed(1)} * detail / stride ) );
		// The sky's light comes from above, so steep faces and the bottoms of gullies get less of it.
		sky = mix( 1.0, ( 0.7 + 0.45 * n.y ) * vLandHollow, min( detail, 1.0 ) );
	}
	vec3 lit = diffuseColor.rgb * ( landSunLight * max( dot( n, landSun ), 0.0 ) + landSky * sky );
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
