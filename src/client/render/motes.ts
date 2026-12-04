// Motes of dust and pollen hanging in the air, caught by the low sun. At golden hour the air near the
// eye is full of them, and they are what make a sunbeam between two houses read as light you could walk
// through: they glint where the sun reaches them and are gone in the shade.
//
// The motes fill a box that goes with the eye. Each has its own place in the world and drifts on a light
// breeze, and as the eye moves the box wraps them round, so one leaving behind comes back in front, faded
// in at the box's edge. All of it is worked out by the graphics card from the clock and the eye's place:
// nothing is done per mote each frame. A mote is lit by the sun as fine dust is, far more toward the sun
// than away from it, and it reads the sun's shadow, so only the motes in a beam of light show.

import * as THREE from 'three';
import { realGlobals } from './real';

/** The box of air round the eye: its width and depth, in metres, its height, and how far below the eye it starts. */
export const MOTE_BOX = { wide: 26, high: 9, below: 2.5 };
/** How many motes fill the box at full quality. */
export const MOTE_COUNT = 4000;
/** The breeze, in metres a second: the way the far clouds drift, much slower. */
const BREEZE = [0.28, 0.025, 0.11] as const;
/** How strongly fine dust throws the sun's light forward (Henyey-Greenstein `g`). */
const FORWARD = 0.62;
/** A mote's size, in metres across; a mote is never drawn smaller than `MIN_DOTS` across. */
const SIZE = 0.02;
const MIN_DOTS = 2;

const VERTEX = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
attribute vec4 seed;
uniform float moteTime;
uniform float motePixels;
uniform vec3 moteSun;
varying float vMoteLight;
void main() {
	const vec3 BOX = vec3( ${MOTE_BOX.wide.toFixed(1)}, ${MOTE_BOX.high.toFixed(1)}, ${MOTE_BOX.wide.toFixed(1)} );
	float turn = seed.w * 6.2832;
	vec3 drift = vec3( ${BREEZE.map((b) => b.toFixed(3)).join(', ')} ) * moteTime
		+ vec3( sin( moteTime * 0.37 + turn ), 0.6 * sin( moteTime * 0.23 + turn * 1.7 ), cos( moteTime * 0.31 + turn * 2.3 ) ) * 0.35;
	// The mote's own place in the world, taken round into the box about the eye.
	vec3 low = cameraPosition - vec3( BOX.x * 0.5, ${MOTE_BOX.below.toFixed(1)}, BOX.z * 0.5 );
	vec3 at = low + fract( ( seed.xyz * BOX + drift - low ) / BOX ) * BOX;
	vec4 worldPosition = vec4( at, 1.0 );
	vec4 mvPosition = viewMatrix * worldPosition;
	gl_Position = projectionMatrix * mvPosition;
	float far = - mvPosition.z;
	// Faded in at the edges of the box, so none pops in, and left out right at the eye, where one would be a blur.
	vec3 into = ( at - low ) / BOX;
	float edge = smoothstep( 0.0, 0.18, min( min( into.x, 1.0 - into.x ), min( into.z, 1.0 - into.z ) ) )
		* smoothstep( 0.0, 0.12, into.y ) * smoothstep( 0.0, 0.25, 1.0 - into.y )
		* smoothstep( 0.6, 1.8, far );
	// Drawn no smaller than a couple of dots, and dimmed instead, so a far mote does not glitter.
	float dots = ${SIZE.toFixed(4)} * ( 0.6 + 0.8 * fract( seed.w * 7.31 ) ) * motePixels / max( far, 0.1 );
	gl_PointSize = max( dots, ${MIN_DOTS.toFixed(1)} );
	float small = min( 1.0, dots / ${MIN_DOTS.toFixed(1)} );
	// Lit as fine dust: far more toward the sun than away from it (1 for light thrown evenly every way).
	float c = dot( normalize( at - cameraPosition ), moteSun );
	const float G = ${FORWARD.toFixed(2)};
	float forward = ( 1.0 - G * G ) / pow( 1.0 + G * G - 2.0 * G * c, 1.5 );
	vMoteLight = edge * small * small * forward;
	#include <shadowmap_vertex>
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 moteColor;
varying float vMoteLight;
#include <common>
#include <packing>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
void main() {
	vec2 q = gl_PointCoord * 2.0 - 1.0;
	float r = dot( q, q );
	if ( r > 1.0 || vMoteLight < 0.002 ) discard;
	float soft = exp( - 4.0 * r ) - 0.018;
	gl_FragColor = vec4( moteColor * vMoteLight * soft * getShadowMask(), 1.0 );
}
`;

export interface Motes {
  points: THREE.Points;
  material: THREE.ShaderMaterial;
  /** Draws only this share of the motes, 0 to 1 (lower quality draws fewer). */
  thin(share: number): void;
}

/**
 * The motes of one world, lit by its sun: `strength` scales how bright a mote side-on to the sun is, against
 * the sun's own light on a white wall. The motes go with the eye, so the points need no other placing.
 */
export const makeMotes = (sun: THREE.DirectionalLight, sunWay: THREE.Vector3, strength: number, count = MOTE_COUNT, seed = 7): Motes => {
  let s = seed >>> 0;
  const rand = (): number => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = rand();
  const geo = new THREE.BufferGeometry();
  // Three wants a position to count the points by; where each one is drawn comes from its seed.
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
  const color = new THREE.Color().copy(sun.color).multiplyScalar((sun.intensity * strength) / Math.PI);
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.lights,
      { moteColor: { value: color }, moteSun: { value: sunWay.clone().normalize() }, motePixels: { value: 800 } },
    ]),
    lights: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  // The clock is the one every swaying leaf and cloth already reads.
  material.uniforms.moteTime = realGlobals.time;
  material.name = 'motes';
  const points = new THREE.Points(geo, material);
  points.name = 'motes';
  points.frustumCulled = false;
  points.receiveShadow = true;
  points.castShadow = false;
  points.renderOrder = 19;
  const size = new THREE.Vector2();
  points.onBeforeRender = (renderer, _scene, camera) => {
    // Dots across a metre seen a metre away, for this screen and this camera.
    const fov = (camera as THREE.PerspectiveCamera).fov ?? 70;
    renderer.getDrawingBufferSize(size);
    const target = renderer.getRenderTarget();
    const high = target ? target.height : size.y;
    material.uniforms.motePixels!.value = high / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
  };
  return {
    points,
    material,
    thin(share) {
      geo.setDrawRange(0, Math.round(count * Math.min(1, Math.max(0, share))));
    },
  };
};
