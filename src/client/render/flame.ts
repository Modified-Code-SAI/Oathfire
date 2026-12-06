// Fire that looks like fire: flames that lick and flicker up out of a bed of glowing coals, in place of the
// glowing cones the fire bowls, the shrine, the fire cart and the signal fires were lit with.
//
// A fire is three tongues of flame, each an upright card turned to face the eye: a tall one in the middle and
// a lower one to each side, each burning out of step with the others. A tongue is drawn the well-known way:
// a narrow body round its root, pushed out and torn apart by noise that rises through it, more the higher
// it is, so that its top breaks into licks that rise and go out. It is deep red where it is thin, orange in
// its body and yellow-white low in its middle. It is see-through but not wholly: a flame in daylight hides a
// little of what is behind it and adds its own light to the rest, so it reads in full sun and glows in shade.
// Its colours are brighter than white, so the glow pass spreads a halo round it. Under the flames, a disc of
// coals lies in the bowl, glowing through the cracks between its lumps.
//
// Nothing is worked out per fire each frame: one mesh draws every fire it is given, in one go, from the clock.

import * as THREE from 'three';
import { hazeUniforms } from './haze';
import { realGlobals } from './real';

/** One fire: where the bed of its coals is (the top of what holds it), and how wide and tall its flame is, in metres. */
export interface FlameSpot {
  x: number;
  y: number;
  z: number;
  /** Across the flame at its widest. */
  width: number;
  /** From its root to the tips of its tongues. */
  height: number;
  /** The radius of its bed of coals, or 0 for none. */
  bed: number;
}

/** A fire's colours, in linear light brighter than white: its tips, its body, and its heart. */
export interface FlameColours {
  tip: THREE.Color;
  body: THREE.Color;
  heart: THREE.Color;
}

/** The colours of wood and coal burning in the open. */
export const FIRE_COLOURS: Readonly<FlameColours> = {
  tip: new THREE.Color(0.7, 0.13, 0.02),
  body: new THREE.Color(1.5, 0.46, 0.06),
  heart: new THREE.Color(2.0, 1.22, 0.34),
};

/**
 * The tongues of one fire, each a card of its own: [across, width, height], where it stands across the fire and
 * how big it is, as shares of the fire's width and height. A tall one in the middle, two lower to its sides.
 */
const TONGUES: readonly (readonly [number, number, number])[] = [
  [-0.24, 0.62, 0.72],
  [0.22, 0.6, 0.8],
  [0, 0.78, 1],
];
/** The bed of coals is drawn as a fourth card, lying flat. */
const BED = 3;
/** How far past the flame's own width its card reaches, so a tongue blown sideways is not cut off. */
const MARGIN = 1.6;

const VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute vec2 corner;
attribute vec4 shape;
attribute vec2 extra;
uniform vec2 flameSize;
varying vec2 vUv;
varying vec2 vSeed;
varying float vNear;
void main() {
	float layer = shape.w;
	vec3 root = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
	float scale = length( modelMatrix[ 1 ].xyz );
	vec3 toEye = cameraPosition - root;
	float dist = length( toEye );
	vec3 eyeWay = toEye / max( dist, 1e-4 );
	vec3 at;
	if ( layer > 2.5 ) {
		// The bed of coals lies flat on top of the bowl, a hair above it.
		float r = extra.x * scale;
		at = root + vec3( corner.x * r, 0.012 * scale, ( corner.y * 2.0 - 1.0 ) * r );
		vUv = vec2( corner.x, corner.y * 2.0 - 1.0 );
	} else {
		// Upright, turned about the up axis to face the eye, and leant back a little when seen from above so it
		// never shows its edge.
		vec3 side = vec3( eyeWay.z, 0.0, - eyeWay.x );
		float across = length( side );
		side = across > 1e-3 ? side / across : vec3( 1.0, 0.0, 0.0 );
		vec3 up = normalize( mix( vec3( 0.0, 1.0, 0.0 ), cross( eyeWay, side ), 0.55 ) );
		float w = 0.5 * shape.x * scale * flameSize.x * ${MARGIN.toFixed(2)};
		float h = shape.y * scale * flameSize.y;
		// Its root starts a little down in the bowl, so the rim hides where it begins.
		// Each tongue stands where it does across the fire, the middle one a touch nearer the eye.
		float wide = scale * flameSize.x;
		at = root + side * ( corner.x * w + extra.y * wide ) + up * ( corner.y * 1.08 - 0.08 ) * h;
		at += eyeWay * ( 0.06 - abs( extra.y ) * 0.2 ) * wide;
		vUv = vec2( corner.x * ${MARGIN.toFixed(2)}, corner.y * 1.08 - 0.08 );
	}
	vSeed = vec2( shape.z, layer );
	// Thinned away right at the eye, so standing in a fire never fills the screen with it.
	vNear = smoothstep( 0.35, 1.1, dist / max( scale, 1e-3 ) );
	vec4 mvPosition = viewMatrix * vec4( at, 1.0 );
	gl_Position = projectionMatrix * mvPosition;
	#include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
uniform float flameTime;
uniform float flameStrength;
uniform float flameBed;
uniform vec3 flameTip;
uniform vec3 flameBody;
uniform vec3 flameHeart;
varying vec2 vUv;
varying vec2 vSeed;
varying float vNear;
#include <common>
#include <fog_pars_fragment>
// Smooth noise in two dimensions, from -1 to 1 (simplex noise).
vec2 flameHash( vec2 p ) {
	p = vec2( dot( p, vec2( 127.1, 311.7 ) ), dot( p, vec2( 269.5, 183.3 ) ) );
	return - 1.0 + 2.0 * fract( sin( p ) * 43758.5453123 );
}
float flameNoise( vec2 p ) {
	const float K1 = 0.366025404;
	const float K2 = 0.211324865;
	vec2 i = floor( p + ( p.x + p.y ) * K1 );
	vec2 a = p - i + ( i.x + i.y ) * K2;
	vec2 o = a.x > a.y ? vec2( 1.0, 0.0 ) : vec2( 0.0, 1.0 );
	vec2 b = a - o + K2;
	vec2 c = a - 1.0 + 2.0 * K2;
	vec3 h = max( 0.5 - vec3( dot( a, a ), dot( b, b ), dot( c, c ) ), 0.0 );
	vec3 n = h * h * h * h * vec3( dot( a, flameHash( i ) ), dot( b, flameHash( i + o ) ), dot( c, flameHash( i + 1.0 ) ) );
	return dot( n, vec3( 70.0 ) );
}
// Four grains of it, each turned from the last, from 0 to 1 about a half.
float flameGrain( vec2 p ) {
	const mat2 turn = mat2( 1.6, 1.2, - 1.2, 1.6 );
	float f = 0.5 * flameNoise( p );
	p = turn * p;
	f += 0.25 * flameNoise( p );
	p = turn * p;
	f += 0.125 * flameNoise( p );
	p = turn * p;
	f += 0.0625 * flameNoise( p );
	return 0.5 + 0.5 * f;
}
// From a heat of 0 (gone) to 1 (white-hot), the colour fire glows at.
vec3 flameGlow( float heat ) {
	vec3 c = mix( flameTip * 0.3, flameTip, smoothstep( 0.0, 0.3, heat ) );
	c = mix( c, flameBody, smoothstep( 0.25, 0.65, heat ) );
	return mix( c, flameHeart, smoothstep( 0.62, 1.0, heat ) );
}
void main() {
	float seed = vSeed.x;
	float layer = vSeed.y;
	float t = flameTime;
	float cover;
	if ( layer > 2.5 ) {
		// Coals: dark lumps with fire showing through the cracks between them, each crack breathing on its own.
		float r = length( vUv );
		if ( r > 1.0 ) discard;
		vec2 p = vUv * 2.6 + seed * 13.0;
		// Kept at or above nothing: the noise can stray a hair past 1, and a power of less than nothing is no number.
		float crack = max( 0.0, 1.0 - abs( flameNoise( p ) ) );
		float fine = max( 0.0, 1.0 - abs( flameNoise( p * 2.3 + 7.1 ) ) );
		float breathe = 0.7 + 0.3 * sin( t * 1.7 + flameNoise( p * 0.7 + t * 0.15 ) * 6.0 );
		float glow = pow( crack, 6.0 ) * 0.75 + pow( fine, 9.0 ) * 0.35;
		float heat = clamp( glow * breathe * ( 1.15 - r * r ) + 0.18 * ( 1.0 - r ), 0.0, 1.0 );
		vec3 colour = flameGlow( heat ) * smoothstep( 0.05, 0.5, heat );
		gl_FragColor = vec4( colour, 1.0 );
		#include <fog_fragment>
		// Lying under the flame, the bed is drawn whole toward its middle: it is coals, not light.
		cover = smoothstep( 1.0, 0.8, r ) * flameBed;
		gl_FragColor = vec4( gl_FragColor.rgb * cover, cover );
		return;
	}
	// The flame, after the well-known way of drawing one: a narrow body round its root, pushed out and torn
	// into tongues by noise that rises through it, more the higher it is.
	// From a little below its coals, where it is already wide, to the tips of its tongues.
	vec2 q = vec2( vUv.x * 0.19, vUv.y * 1.3 - 0.12 );
	// Drawn out upward, so it tears into tongues rather than puffs.
	float n = flameGrain( vec2( 2.6, 1.15 ) * q + vec2( seed * 9.7 + layer * 3.1, - t * ( 1.9 + 0.35 * layer ) ) );
	// Both kept at or above nothing: outside the flame c falls far below it, and at the very top of the card the
	// fade does too, and the two multiplied would light a thin bar of fire across the top of every card.
	float c = max( 0.0, 1.0 - 16.0 * pow( max( 0.0, length( q * vec2( 1.55 + q.y * 1.6, 0.75 ) ) - n * max( 0.0, q.y + 0.25 ) ), 1.2 ) );
	float up = ( q.y + 0.25 ) * 0.5;
	float heat = clamp( n * c * ( 1.5 - pow( 1.25 * up, 4.0 ) ), 0.0, 1.0 );
	float body = min( c * max( 0.0, 1.0 - pow( up * 1.45, 3.0 ) ), 1.0 ) * smoothstep( -0.08, 0.04, vUv.y ) * vNear * flameStrength;
	if ( body < 0.004 ) discard;
	gl_FragColor = vec4( flameGlow( heat ), 1.0 );
	#include <fog_fragment>
	// Light, and a little cover: it hides some of what is behind it, and adds its own glow to the rest.
	cover = body * 0.45;
	gl_FragColor = vec4( gl_FragColor.rgb * body * 0.6, cover );
}
`;

/** Fires drawn as one mesh. */
export class Flames {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;

  /** Every fire at `spots`, burning in `colours`. Spots are in the mesh's own space: move or scale the mesh to move them. */
  constructor(spots: readonly FlameSpot[], colours: Readonly<FlameColours> = FIRE_COLOURS, seed = 7) {
    let n = seed >>> 0;
    const rand = (): number => {
      n = (n * 1664525 + 1013904223) >>> 0;
      return n / 4294967296;
    };
    const cards = spots.reduce((sum, s) => sum + TONGUES.length + (s.bed > 0 ? 1 : 0), 0);
    const position = new Float32Array(cards * 12);
    const corner = new Float32Array(cards * 8);
    const shape = new Float32Array(cards * 16);
    const extra = new Float32Array(cards * 8);
    const index = new Uint16Array(cards * 6);
    const CORNERS = [-1, 0, 1, 0, 1, 1, -1, 1];
    let c = 0;
    const card = (s: FlameSpot, w: number, h: number, own: number, layer: number, across = 0): void => {
      for (let k = 0; k < 4; k++) {
        const v = c * 4 + k;
        position.set([s.x, s.y, s.z], v * 3);
        corner.set([CORNERS[k * 2]!, CORNERS[k * 2 + 1]!], v * 2);
        shape.set([w, h, own, layer], v * 4);
        extra.set([s.bed, across * s.width], v * 2);
      }
      index.set([0, 1, 2, 0, 2, 3].map((i) => c * 4 + i), c * 6);
      c++;
    };
    for (const s of spots) {
      // Coals first, under the flame; then the bodies; the heart last, over them.
      const own = rand();
      if (s.bed > 0) card(s, 0, 0, own, BED);
      TONGUES.forEach(([across, w, h], layer) => card(s, s.width * w, s.height * h, own, layer, across));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geo.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
    geo.setAttribute('shape', new THREE.BufferAttribute(shape, 4));
    geo.setAttribute('extra', new THREE.BufferAttribute(extra, 2));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        ...THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
        ...hazeUniforms(),
        flameSize: { value: new THREE.Vector2(1, 1) },
        flameStrength: { value: 1 },
        flameBed: { value: 1 },
        flameTip: { value: colours.tip.clone() },
        flameBody: { value: colours.body.clone() },
        flameHeart: { value: colours.heart.clone() },
      },
      transparent: true,
      depthWrite: false,
      // The colour is already weighed by how much of the flame there is: light added, and some of what is behind it hidden.
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      side: THREE.DoubleSide,
      fog: true,
    });
    // The clock every swaying leaf and cloth already reads.
    this.material.uniforms.flameTime = realGlobals.time;
    this.material.name = 'flames';
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'flames';
    // The cards are placed by the graphics card about their roots, so the mesh's own bounds mean nothing.
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    // After the world and the heroes, with the smoke and before the effects of a fight.
    this.mesh.renderOrder = 9;
    this.mesh.visible = spots.length > 0;
  }

  /** How wide and how tall the flames burn, as a share of their own size: a fire dying down, or being lit. */
  size(wide: number, tall: number): void {
    (this.material.uniforms.flameSize!.value as THREE.Vector2).set(wide, tall);
  }

  /** How much of the bed of coals shows, 0 to 1: a fire being kindled shows its fuel before its coals. */
  bed(level: number): void {
    this.material.uniforms.flameBed!.value = level;
  }

  /** The colours the flames burn in. */
  colours(tip: THREE.Color, body: THREE.Color, heart: THREE.Color): void {
    const u = this.material.uniforms;
    (u.flameTip!.value as THREE.Color).copy(tip);
    (u.flameBody!.value as THREE.Color).copy(body);
    (u.flameHeart!.value as THREE.Color).copy(heart);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
