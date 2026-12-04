// Birds wheeling high over the map. A small flock turning slow circles in the evening sky, now beating
// its wings and now gliding, is the last touch of life a quiet golden hour has, and it gives the open sky
// something to look at besides the clouds. The birdsong is already there; these are the birds.
//
// Each flock circles a point that wanders slowly over the map, high above the tallest tower, every bird
// a little behind and beside the one in front with its own small rise and fall. A bird is a simple
// silhouette, a body and two wings, and its wings beat for a few seconds and then hold still for a glide.
// All of it is worked out by the graphics card from the clock: nothing is done per bird each frame. A bird
// is lit by the sun on its back and the sky beneath, so seen from below it is a dark shape against the
// bright sky, softened a little by the haze of distance, less than things on the ground are.

import * as THREE from 'three';
import { hazeUniforms } from './haze';
import { realGlobals } from './real';

/** Birds in one flock. */
export const FLOCK = 9;
/** A bird's wingspan, in metres: a kite or a buzzard, the birds that wheel over a village. */
const SPAN = 1.2;
/** How much of the haze of distance a bird wears: the air up where it flies is cleaner than over the ground. */
const AIR = 0.4;
/** How much of the light falling on it a bird gives back: dark feathers. */
const ALBEDO = 0.1;

/**
 * The shape of one bird, from above, in its own frame (x to its right, y up, z ahead): the nose, the roots of
 * the wings before and behind, the tail and the wing tips. Which way each corner is moved by a wingbeat is
 * in `flap`: 0 for the body, 1 for a wing tip, 0.5 for the middle of a wing.
 */
const CORNERS: readonly [number, number, number, number][] = [
  // x, y, z, flap
  [0, 0, 0.2, 0], // 0 nose
  [-0.07, 0, 0.06, 0], // 1 left root, front
  [0.07, 0, 0.06, 0], // 2 right root, front
  [-0.05, 0, -0.1, 0], // 3 left root, back
  [0.05, 0, -0.1, 0], // 4 right root, back
  [0, 0.01, -0.24, 0], // 5 tail
  [-0.24, 0, 0.02, 0.5], // 6 left elbow
  [0.24, 0, 0.02, 0.5], // 7 right elbow
  [-SPAN / 2, 0, -0.08, 1], // 8 left tip
  [SPAN / 2, 0, -0.08, 1], // 9 right tip
];
const TRIANGLES = [
  [0, 1, 2], [1, 3, 4], [1, 4, 2], [3, 5, 4], // body and tail
  [1, 6, 3], [6, 8, 3], // left wing
  [2, 4, 7], [7, 4, 9], // right wing
];

const VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute vec4 bird;
attribute vec4 shape;
uniform float birdTime;
uniform vec3 birdSun;
uniform vec3 birdLight;
uniform vec3 birdSky;
varying vec3 vBirdColor;
void main() {
	// bird: the flock's middle (x, z) and height, and this bird's own seed. shape: its corner, and how far a wingbeat moves it.
	float seed = bird.w;
	float flock = floor( seed );
	float own = fract( seed );
	float t = birdTime;
	// The point the flock circles wanders slowly over the map.
	vec2 middle = bird.xy + vec2( sin( t * 0.011 + flock * 2.1 ), cos( t * 0.013 + flock * 1.3 ) ) * 22.0;
	float radius = 26.0 + 9.0 * sin( flock * 3.7 );
	float way = mod( flock, 2.0 ) < 0.5 ? 1.0 : - 1.0;
	float speed = 9.0 / radius;
	// Each bird is a little behind and beside the one in front, and rises and falls on its own.
	float rank = floor( own * ${FLOCK}.0 );
	float behind = rank * 0.06 + 0.02 * sin( t * 0.3 + rank );
	float angle = way * ( t * speed - behind ) + flock * 2.4;
	float wide = radius + ( mod( rank, 2.0 ) < 0.5 ? 1.0 : - 1.0 ) * ceil( rank / 2.0 ) * 1.6 + sin( t * 0.4 + rank * 1.9 ) * 0.8;
	vec3 at = vec3( middle.x + cos( angle ) * wide, bird.z + sin( t * 0.5 + rank * 2.3 ) * 0.9 + rank * 0.25, middle.y + sin( angle ) * wide );
	vec3 ahead = normalize( vec3( - sin( angle ), 0.0, cos( angle ) ) * way );
	// Banked a little into the turn.
	vec3 inward = normalize( vec3( - cos( angle ), 0.0, - sin( angle ) ) );
	vec3 up = normalize( vec3( 0.0, 1.0, 0.0 ) + inward * 0.25 );
	vec3 right = normalize( cross( ahead, up ) );
	// Beats its wings for a few seconds, then glides with them held a little up.
	float beating = smoothstep( - 0.2, 0.2, sin( t * 0.55 + rank * 1.7 + flock * 4.0 ) );
	float beat = sin( t * 13.0 + rank * 2.9 ) * 0.55 * beating + 0.12 * ( 1.0 - beating );
	vec3 local = shape.xyz;
	local.y += abs( local.x ) * beat * shape.w * 1.4;
	vec4 worldPosition = vec4( at + right * local.x + up * local.y + ahead * local.z, 1.0 );
	vec4 mvPosition = viewMatrix * worldPosition;
	gl_Position = projectionMatrix * mvPosition;
	// Lit by the sun on its back and the sky beneath: seen from below, a dark shape against the sky.
	vec3 normal = normalize( up - right * sign( local.x ) * beat * shape.w );
	float back = max( dot( normal, birdSun ), 0.0 );
	float below = dot( normalize( cameraPosition - worldPosition.xyz ), normal ) > 0.0 ? 1.0 : 0.35;
	vBirdColor = ${ALBEDO.toFixed(2)} * ( birdSky + birdLight * back * below );
	#include <fog_vertex>
	#ifdef USE_FOG
		vFogDepth *= ${AIR.toFixed(2)};
	#endif
}
`;

const FRAGMENT = /* glsl */ `
varying vec3 vBirdColor;
#include <common>
#include <fog_pars_fragment>
void main() {
	gl_FragColor = vec4( vBirdColor, 1.0 );
	#include <fog_fragment>
}
`;

export interface Birds {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
}

/**
 * `count` birds in flocks of `FLOCK`, circling over `middle` (x, z) at about `height` metres, lit by `sun`
 * from `sunWay` and by the sky's light `sky` (linear, on a white wall).
 */
export const makeBirds = (count: number, middle: THREE.Vector2, height: number, sun: THREE.DirectionalLight, sunWay: THREE.Vector3, sky: THREE.Color, seed = 17): Birds => {
  let s = seed >>> 0;
  const rand = (): number => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const birds = Math.max(0, Math.round(count));
  const flocks = Math.ceil(birds / FLOCK);
  const places = Array.from({ length: flocks }, (_, f) => {
    // The flocks spread over the map, the first near its middle.
    const a = rand() * Math.PI * 2, r = f === 0 ? 8 : 30 + 20 * rand();
    return [middle.x + Math.cos(a) * r, middle.y + Math.sin(a) * r, height + 12 * rand()] as const;
  });
  const per = TRIANGLES.length * 3;
  const flock = new Float32Array(birds * per * 4);
  const shape = new Float32Array(birds * per * 4);
  const position = new Float32Array(birds * per * 3);
  for (let b = 0; b < birds; b++) {
    const f = Math.floor(b / FLOCK);
    const [x, z, y] = places[f]!;
    // The flock in the seed's whole part and the bird's place in the flock in its fraction.
    const seedValue = f + ((b % FLOCK) + 0.5) / FLOCK;
    let v = b * per;
    for (const tri of TRIANGLES) {
      for (const c of tri) {
        const [cx, cy, cz, cf] = CORNERS[c]!;
        flock.set([x, z, y, seedValue], v * 4);
        shape.set([cx, cy, cz, cf], v * 4);
        position.set([x, y, z], v * 3);
        v++;
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  // Three wants a position to count the corners by; where each is drawn comes from the clock.
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('bird', new THREE.BufferAttribute(flock, 4));
  geo.setAttribute('shape', new THREE.BufferAttribute(shape, 4));
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      ...THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
      ...hazeUniforms(),
      birdLight: { value: new THREE.Color().copy(sun.color).multiplyScalar(sun.intensity / Math.PI) },
      birdSky: { value: sky.clone() },
      birdSun: { value: sunWay.clone().normalize() },
    },
    side: THREE.DoubleSide,
    fog: true,
  });
  // The clock is the one every swaying leaf and cloth already reads.
  material.uniforms.birdTime = realGlobals.time;
  material.name = 'birds';
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'birds';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.visible = birds > 0;
  return { mesh, material };
};
