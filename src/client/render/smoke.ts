// A thin wisp of smoke from every chimney. A village at golden hour has its hearths lit for supper, and
// the smoke rising out of the stacks, leaning away on the breeze and catching the low sun, is what makes
// the houses read as lived in rather than built.
//
// Each chimney gives off a steady line of soft puffs. A puff leaves the stack quickly, slows as it cools,
// is carried off on the breeze the far clouds drift on, and spreads and thins until it is gone, and a new
// one takes its place. All of it is worked out by the graphics card from the clock: nothing is done per
// puff each frame. A puff is lit as a ball of smoke is: brighter on its side toward the sun, and glowing
// when the sun is behind it. It wears the same haze of distance as everything else, and fades out close
// to the eye, so standing beside a chimney on a roof never fills the screen with it.

import * as THREE from 'three';
import { hazeUniforms } from './haze';
import { realGlobals } from './real';

/** How many puffs are in the air above one chimney at once. */
export const SMOKE_PUFFS = 24;
/** How long one puff lasts, in seconds, from the stack until it is gone. */
const LIFE = 12;
/** How fast a puff leaves the stack, in metres a second, and over how many seconds that rise dies away. */
const LIFT = 1.1;
const COOL = 4;
/** The breeze, in metres a second: the way the far clouds drift, much slower down here. */
const BREEZE = new THREE.Vector2(4.2, 1.6).normalize().multiplyScalar(0.62);
/** How big a puff is, in metres across its middle, as it leaves the stack and as it ends. */
const BORN = 1.0;
const SPREAD = 3.6;
/** How strongly smoke throws the sun's light forward (Henyey-Greenstein `g`): less than fine dust does. */
const FORWARD = 0.45;
/** How much of the light falling on it the smoke gives back: a little grey. */
const ALBEDO = 0.74;

const VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute vec2 corner;
attribute vec3 puff;
uniform float smokeTime;
uniform vec3 smokeSun;
uniform float smokeStrength;
varying vec2 vCorner;
varying vec2 vGrain;
varying vec3 vSunView;
varying float vSmoke;
varying float vForward;
void main() {
	const float LIFE = ${LIFE.toFixed(1)};
	const float G = ${FORWARD.toFixed(2)};
	float age = fract( smokeTime / LIFE + puff.x );
	float t = age * LIFE;
	float seed = puff.y;
	// Out of the stack quickly, slowing as it cools; taken up by the breeze as it leaves the stack's shelter.
	float up = ${(LIFT * COOL).toFixed(2)} * ( 1.0 - exp( - t / ${COOL.toFixed(1)} ) );
	vec2 breeze = vec2( ${BREEZE.x.toFixed(4)}, ${BREEZE.y.toFixed(4)} );
	vec2 carried = breeze * t * t / ( t + 1.5 );
	// Each plume sways on its own slow gusts, and each puff wanders a little within it.
	vec2 across = vec2( - breeze.y, breeze.x ) / length( breeze );
	float gust = sin( smokeTime * 0.23 + puff.z * 6.2832 ) + 0.5 * sin( smokeTime * 0.57 + puff.z * 17.0 );
	vec3 at = position + vec3( carried.x, up, carried.y )
		+ vec3( across.x, 0.0, across.y ) * gust * 0.45 * age
		+ vec3( sin( t * 0.9 + seed * 6.2832 ), 0.4 * sin( t * 0.6 + seed * 11.0 ), cos( t * 0.7 + seed * 9.1 ) ) * 0.22 * age;
	// Small as it leaves the mouth of the stack, so it is not cut flat by the stack's top, then spreading.
	float wide = 0.5 * ( ${BORN.toFixed(2)} * ( 0.35 + 0.65 * smoothstep( 0.0, 0.1, age ) ) + ${(SPREAD - BORN).toFixed(2)} * pow( age, 0.7 ) ) * ( 0.8 + 0.4 * fract( seed * 7.31 ) );
	vec4 mvPosition = viewMatrix * vec4( at, 1.0 );
	float far = - mvPosition.z;
	mvPosition.xy += corner * wide;
	gl_Position = projectionMatrix * mvPosition;
	// Left out close to the eye.
	// Thick as it leaves the stack, thinning fast as it spreads.
	vSmoke = smokeStrength * 0.8 * smoothstep( 0.0, 0.02, age ) * pow( 1.0 - age, 1.2 ) / ( 1.0 + 3.0 * age )
		* smoothstep( 1.0 + wide, 4.0 + 2.0 * wide, length( at - cameraPosition ) );
	vCorner = corner;
	// The grain of the smoke turns slowly with the puff.
	float turn = seed * 6.2832 + t * ( 0.05 + 0.1 * fract( seed * 3.7 ) ) * ( fract( seed * 5.3 ) < 0.5 ? - 1.0 : 1.0 );
	vGrain = mat2( cos( turn ), sin( turn ), - sin( turn ), cos( turn ) ) * corner * 1.15 + vec2( seed * 37.0, seed * 19.0 );
	vSunView = normalize( ( viewMatrix * vec4( smokeSun, 0.0 ) ).xyz );
	float c = dot( normalize( at - cameraPosition ), smokeSun );
	vForward = ( 1.0 - G * G ) / pow( 1.0 + G * G - 2.0 * G * c, 1.5 );
	#include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 smokeLight;
uniform vec3 smokeSky;
varying vec2 vCorner;
varying vec2 vGrain;
varying vec3 vSunView;
varying float vSmoke;
varying float vForward;
#include <common>
#include <fog_pars_fragment>
float smokeHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float smokeNoise( vec2 p ) {
	vec2 i = floor( p ), f = fract( p );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( smokeHash( i ), smokeHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( smokeHash( i + vec2( 0.0, 1.0 ) ), smokeHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
void main() {
	float r = dot( vCorner, vCorner );
	if ( r > 1.0 || vSmoke < 0.002 ) discard;
	// A soft ball, broken up into wisps.
	float grain = 0.62 * smokeNoise( vGrain * 1.6 ) + 0.38 * smokeNoise( vGrain * 3.9 + 4.1 );
	float thick = clamp( ( 1.0 - r ) * ( 1.0 - r ) * ( 0.3 + 1.4 * grain ), 0.0, 1.0 );
	// Lit as a ball: brighter on the side toward the sun, never black on the far side, and glowing with the sun behind it.
	vec3 normal = vec3( vCorner, sqrt( 1.0 - r ) );
	float facing = 0.5 + 0.5 * dot( normal, vSunView );
	vec3 light = smokeSky + smokeLight * ( 0.75 * facing + 0.35 * vForward );
	gl_FragColor = vec4( ${ALBEDO.toFixed(2)} * light, thick * vSmoke );
	#include <fog_fragment>
}
`;

export interface Smoke {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
}

/**
 * Smoke from chimneys whose tops are at `tops`, lit by `sun` from `sunWay` and by the sky's light `sky`
 * (linear, on a white wall). `strength` is how thick the smoke is where it is thickest, 0 to 1.
 */
export const makeSmoke = (tops: readonly THREE.Vector3[], sun: THREE.DirectionalLight, sunWay: THREE.Vector3, sky: THREE.Color, strength: number, puffs = SMOKE_PUFFS, seed = 11): Smoke => {
  let s = seed >>> 0;
  const rand = (): number => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const count = tops.length * puffs;
  const position = new Float32Array(count * 12);
  const corner = new Float32Array(count * 8);
  const puff = new Float32Array(count * 12);
  const index = new (count * 4 > 65535 ? Uint32Array : Uint16Array)(count * 6);
  const CORNERS = [-1, -1, 1, -1, 1, 1, -1, 1];
  let n = 0;
  for (const top of tops) {
    const sway = rand();
    // The puffs of one chimney are spread evenly through a life, each a little early or late.
    for (let p = 0; p < puffs; p++) {
      const phase = (p + 0.3 * (rand() - 0.5)) / puffs;
      const own = rand();
      for (let k = 0; k < 4; k++) {
        const v = n * 4 + k;
        position.set([top.x, top.y, top.z], v * 3);
        corner.set([CORNERS[k * 2]!, CORNERS[k * 2 + 1]!], v * 2);
        puff.set([phase - Math.floor(phase), own, sway], v * 3);
      }
      index.set([0, 1, 2, 0, 2, 3].map((i) => n * 4 + i), n * 6);
      n++;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
  geo.setAttribute('puff', new THREE.BufferAttribute(puff, 3));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      ...THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
      ...hazeUniforms(),
      smokeLight: { value: new THREE.Color().copy(sun.color).multiplyScalar(sun.intensity / Math.PI) },
      smokeSky: { value: sky.clone() },
      smokeSun: { value: sunWay.clone().normalize() },
      smokeStrength: { value: Math.min(1, Math.max(0, strength)) },
    },
    transparent: true,
    depthWrite: false,
    fog: true,
  });
  // The clock is the one every swaying leaf and cloth already reads.
  material.uniforms.smokeTime = realGlobals.time;
  material.name = 'smoke';
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'smoke';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  // After the world and the heroes, before the effects of a fight.
  mesh.renderOrder = 9;
  mesh.visible = count > 0;
  return { mesh, material };
};
