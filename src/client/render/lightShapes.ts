// Shafts, shells and beams of light, for the abilities that raise a column of light over someone, wrap them in it,
// or pour it from one to another.
//
// Shafts and shells were one flat colour: a column was a tube with hard sides, as solid at its top as at its foot, and a shell
// was a tinted oval round its wearer, flat as a coin. Light in the air is neither. A shaft is brightest down its
// middle, where the eye looks through the most of it, and fades to nothing at its sides; it is brightest where it
// meets the ground, fades as it rises, and has brighter streaks running up it (or down, for light that falls). A
// shell of light is all but clear where it faces the eye and bright at its edges, where the eye looks along it,
// so it reads as a bubble round its wearer; a slow shimmer runs over it. A beam held from one to another was a
// hard tube of one colour, and where it ended at someone's chest it was a white wedge across their view. It is
// now pale at its heart and soft at its sides, with pulses of light running along it the way it pours, and it
// thins near the eye, so whoever it pours into can still see past it.
//
// Shots in flight and the blasts where they strike were hard shapes of one or two flat colours: a bolt of fire
// was a spinning orange gem, and where it struck, a faceted orange coin with a paler coin in it. A bolt is now a
// smooth egg lit from within: pale and hot down its heart, its own colour round that, fading to nothing at its
// edges, with brighter and darker patches running back along it as it flies. A blast is a ball of fire with lumps
// boiling out of it, hottest where the eye looks deepest into it, that burns away from its edges and thin places
// as it ages rather than fading all at once. Both are drawn over what is behind them as well as adding to it, as
// the flames of fire are, so they keep their colour against a bright sky.
//
// All of them are three's plain coloured material with a few lines added, so each cast can have its own (its colour and
// how much of it shows) while every one of them is drawn with the one program, built once and never again.

import * as THREE from 'three';
import { billowMap } from './billow';

type RGB = readonly [number, number, number];

/** Shared by every shaft and shell: the time their light moves by. */
const lightTime = { value: 0 };
/** Set as each is drawn, so its light moves however the frames come. */
export const tickLight = (): void => {
  lightTime.value = (performance.now() / 1000) % 1000;
};

const VERTEX_HEAD = /* glsl */ `
varying vec3 vLightNormal;
varying vec3 vLightView;
varying vec2 vLightUv;
`;

const VERTEX_BODY = /* glsl */ `#include <project_vertex>
	vLightNormal = normalize( normalMatrix * normal );
	vLightView = - mvPosition.xyz;
	vLightUv = uv;`;

const FRAGMENT_HEAD = /* glsl */ `
uniform sampler2D billowMap;
uniform float lightTime;
varying vec3 vLightNormal;
varying vec3 vLightView;
varying vec2 vLightUv;
`;

/** Which way a beam runs, as the eye sees it. */
const BEAM_VERTEX = /* glsl */ `${VERTEX_BODY}
	vBeamAxis = normalize( ( modelViewMatrix * vec4( 0.0, 0.0, 1.0, 0.0 ) ).xyz );`;

/** The near-white the hottest of a light goes toward. */
const PALE = 'vec3( 1.0, 0.97, 0.9 )';

const SHAFT_FRAGMENT = /* glsl */ `#include <color_fragment>
	// Seen side on, a face of the shaft is looked through edgewise at its middle and glancingly at its sides.
	float shaftFacing = abs( dot( normalize( vLightNormal ), normalize( vLightView ) ) );
	float shaftBody = pow( max( 0.0, shaftFacing ), 1.7 );
	float shaftUp = vLightUv.y * shaftHeight;
	// Streaks of brighter light running up it, a few to each side of it, or down it when it falls.
	float shaftStreak = smoothstep( 0.45, 0.85, texture2D( billowMap, vec2( vLightUv.x * 3.0, shaftUp * 0.07 - lightTime * 0.45 * shaftFall ) ).g );
	// It fades as it rises, and comes out of the ground softly rather than at a line.
	float shaftRise = pow( max( 0.0, 1.0 - vLightUv.y ), 1.2 ) * smoothstep( 0.0, 0.03, vLightUv.y );
	float shaftFoot = exp( - shaftUp * 1.4 );
	float shaftLight = shaftBody * ( shaftRise * ( 0.5 + 0.9 * shaftStreak ) + shaftFoot * 0.8 );
	diffuseColor.rgb = mix( diffuseColor.rgb, ${PALE}, clamp( shaftBody * shaftBody * 0.35 + shaftFoot * 0.35, 0.0, 0.6 ) ) * shaftLight * 1.8;`;

const BEAM_FRAGMENT = /* glsl */ `#include <color_fragment>
	// How far along it the eye looks: from its side, 0; straight down it, 1. Looked along, the eye goes through
	// more of it, and its faces are all seen edgewise, so how far across it a face is seen is measured square to it.
	vec3 beamEye = normalize( vLightView );
	float beamAlong = abs( dot( normalize( vBeamAxis ), beamEye ) );
	float beamSide = sqrt( max( 1.0 - beamAlong * beamAlong, 0.0001 ) );
	// Looked through at its heart, glancingly at its sides.
	float beamFacing = clamp( abs( dot( normalize( vLightNormal ), beamEye ) ) / beamSide, 0.0, 1.0 );
	float beamBody = pow( max( 0.0, beamFacing ), 1.4 ) * min( 1.0 / beamSide, 1.5 );
	float beamHeart = pow( max( 0.0, beamFacing ), 5.0 );
	// Pulses of brighter light running along it, the way it pours: each a band all the way round it, read down one
	// line of the noise, since read round it too the noise would be blurred away across so thin a thing.
	float beamPulse = smoothstep( 0.4, 0.75, texture2D( billowMap, vec2( 0.31, vLightUv.y * beamLength * 0.2 - lightTime * 1.6 ) ).g );
	// Near the eye it thins, so whoever it pours into can still see past it, while the hand it pours from or feeds
	// still shows it.
	float beamNear = 0.3 + 0.7 * smoothstep( 0.5, 2.5, length( vLightView ) );
	diffuseColor.rgb = mix( diffuseColor.rgb, beamHot, beamHeart * 0.85 ) * beamBody * ( 0.4 + 1.2 * beamPulse ) * beamNear * 1.7;`;

const SHELL_FRAGMENT = /* glsl */ `#include <color_fragment>
	// All but clear where it faces the eye, bright at its edges, where the eye looks along it.
	float shellFacing = abs( dot( normalize( vLightNormal ), normalize( vLightView ) ) );
	float shellRim = pow( max( 0.0, 1.0 - shellFacing ), 2.4 );
	float shellShimmer = texture2D( billowMap, vLightUv * vec2( 4.0, 2.0 ) + vec2( lightTime * 0.04, - lightTime * 0.1 ) ).g;
	vec3 shellTint = mix( diffuseColor.rgb, shellEdge, smoothstep( 0.05, 0.5, shellRim ) );
	diffuseColor.rgb = mix( shellTint, ${PALE}, shellRim * 0.3 ) * ( 0.18 + 1.6 * shellRim ) * ( 0.7 + 0.6 * shellShimmer );`;

const BOLT_FRAGMENT = /* glsl */ `#include <color_fragment>
	// Looked through at its heart, glancingly at its edges, so it has no outline: a smooth shape lit from within.
	float boltFacing = abs( dot( normalize( vLightNormal ), normalize( vLightView ) ) );
	float boltBody = smoothstep( 0.0, 0.85, boltFacing );
	float boltHeart = pow( max( 0.0, boltFacing ), 3.0 );
	// Brighter and darker patches running back along it as it flies.
	float boltFlicker = texture2D( billowMap, vec2( vLightUv.x * 2.0, vLightUv.y * 1.5 + lightTime * 2.6 ) ).g;
	vec3 boltColor = mix( diffuseColor.rgb * diffuseColor.rgb, diffuseColor.rgb, smoothstep( 0.0, 0.5, boltBody ) );
	boltColor = mix( boltColor, boltHot, smoothstep( 0.3, 0.75, boltHeart + boltFlicker * 0.25 ) );
	boltColor = mix( boltColor, ${PALE}, smoothstep( 0.7, 1.0, boltHeart ) * 0.75 );
	float boltCover = boltBody * ( 0.7 + 0.6 * boltFlicker ) * diffuseColor.a;
	diffuseColor = vec4( boltColor * boltCover * 1.5, min( boltCover * 0.75, 1.0 ) );`;

/** Read of the blast's lumps, by where on the ball a point is, so its poles and seam are not pinched. */
const BLAST_LUMPS = (at: string, scale: string): string =>
  `( texture2D( billowMap, ${at}.xy * ${scale} + vec2( blastSeed, - blastAge * 0.5 ) ).r + texture2D( billowMap, ${at}.zy * ${scale} + vec2( 0.5, blastSeed - blastAge * 0.5 ) ).r ) * 0.5`;

/** The ball boils: lumps swell out of it, so its outline is never a circle. */
const BLAST_VERTEX = /* glsl */ `
	vBlastAt = position;
	transformed += normal * ( ${BLAST_LUMPS('position', '0.45')} - 0.4 ) * ( 0.35 + 0.4 * blastAge );
${VERTEX_BODY}`;

const BLAST_FRAGMENT = /* glsl */ `#include <color_fragment>
	float blastFacing = abs( dot( normalize( vLightNormal ), normalize( vLightView ) ) );
	// Lumps of fire boiling out of it, which grow as it ages.
	float blastLumps = ${BLAST_LUMPS('vBlastAt', '0.7')} * 0.7 + texture2D( billowMap, vBlastAt.xz * 1.4 + blastSeed ).g * 0.3;
	// The deeper the eye looks into it, the more fire it looks through; as it ages, it burns away from its edges
	// and thin places.
	float blastHeat = smoothstep( 0.0, 0.9, blastFacing ) * ( 0.2 + 1.4 * blastLumps ) - blastAge * 1.5;
	float blastCover = smoothstep( 0.0, 0.2, blastHeat ) * diffuseColor.a;
	vec3 blastColor = mix( diffuseColor.rgb * diffuseColor.rgb * 0.5, diffuseColor.rgb, smoothstep( 0.05, 0.45, blastHeat ) );
	blastColor = mix( blastColor, blastHot, smoothstep( 0.45, 0.85, blastHeat ) );
	blastColor = mix( blastColor, ${PALE}, smoothstep( 0.85, 1.2, blastHeat ) * 0.7 );
	diffuseColor = vec4( blastColor * blastCover * 1.4, min( blastCover * 0.8, 1.0 ) );`;

/** Added as light, from both sides, in one go (see `Effects.flatMat`): the order its faces are drawn in changes nothing. */
const lightMaterial = (color: RGB, opacity: number): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({
    color: new THREE.Color(color[0], color[1], color[2]),
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });

/** A shaft's material, and its height in metres as drawn now, to be set as it grows so its streaks keep their size. */
export interface Shaft {
  material: THREE.MeshBasicMaterial;
  height: { value: number };
}

/**
 * A shaft of light standing on the ground, for a unit-high, unit-round open tube standing on its origin (as
 * `KitFx`'s pillar is). `opacity` is how much of it shows. Light that falls has its streaks run down.
 */
export const shaftMaterial = (color: RGB, opacity: number, fall = false): Shaft => {
  const material = lightMaterial(color, opacity);
  const height = { value: 1 };
  const shaftFall = { value: fall ? -1 : 1 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.billowMap = { value: billowMap() };
    shader.uniforms.lightTime = lightTime;
    shader.uniforms.shaftHeight = height;
    shader.uniforms.shaftFall = shaftFall;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`).replace('#include <project_vertex>', VERTEX_BODY);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}\nuniform float shaftHeight;\nuniform float shaftFall;`)
      .replace('#include <color_fragment>', SHAFT_FRAGMENT);
  };
  material.customProgramCacheKey = () => 'light-shaft';
  material.name = 'light-shaft';
  return { material, height };
};

/** A beam's material, and its length in metres as drawn now, to be set as it is drawn so its pulses keep their size. */
export interface Beam {
  material: THREE.MeshBasicMaterial;
  length: { value: number };
}

/**
 * A beam of light poured from one to another, for an open tube a unit long running from its origin along +z (as
 * `Effects.beamGeo` is), its light running away from its origin. `hot` is the colour of its heart; `opacity` is how
 * much of it shows.
 */
export const beamMaterial = (color: RGB, hot: RGB, opacity: number): Beam => {
  const material = lightMaterial(color, opacity);
  const length = { value: 1 };
  const beamHot = { value: new THREE.Color(hot[0], hot[1], hot[2]) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.billowMap = { value: billowMap() };
    shader.uniforms.lightTime = lightTime;
    shader.uniforms.beamLength = length;
    shader.uniforms.beamHot = beamHot;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX_HEAD}\nvarying vec3 vBeamAxis;`).replace('#include <project_vertex>', BEAM_VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}\nvarying vec3 vBeamAxis;\nuniform float beamLength;\nuniform vec3 beamHot;`)
      .replace('#include <color_fragment>', BEAM_FRAGMENT);
  };
  material.customProgramCacheKey = () => 'light-beam';
  material.name = 'light-beam';
  return { material, length };
};

/**
 * A shell of light round someone, for a sphere scaled to wrap them. `opacity` is how much of it shows; its `edge`,
 * where it is brightest, may be of another colour than its face.
 */
export const shellMaterial = (color: RGB, opacity: number, edge: RGB = color): THREE.MeshBasicMaterial => {
  const material = lightMaterial(color, opacity);
  const shellEdge = { value: new THREE.Color(edge[0], edge[1], edge[2]) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.billowMap = { value: billowMap() };
    shader.uniforms.lightTime = lightTime;
    shader.uniforms.shellEdge = shellEdge;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`).replace('#include <project_vertex>', VERTEX_BODY);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}\nuniform vec3 shellEdge;`)
      .replace('#include <color_fragment>', SHELL_FRAGMENT);
  };
  material.customProgramCacheKey = () => 'light-shell';
  material.name = 'light-shell';
  return material;
};

/**
 * Drawn over what is behind it as well as adding to it: its colour comes out already weighed by how much of it there
 * is, and what is behind shows through the rest. Its front faces only, as two would add up, out of order.
 */
const glowMaterial = (color: RGB, opacity: number): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({
    color: new THREE.Color(color[0], color[1], color[2]),
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    toneMapped: false,
    fog: false,
  });

/**
 * A shot in flight, for a smooth egg long along +z (as `Effects.glowBoltGeo` is). `hot` is the colour of its heart;
 * `opacity` is how much of it shows.
 */
export const boltMaterial = (color: RGB, hot: RGB, opacity = 1): THREE.MeshBasicMaterial => {
  const material = glowMaterial(color, opacity);
  const boltHot = { value: new THREE.Color(hot[0], hot[1], hot[2]) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.billowMap = { value: billowMap() };
    shader.uniforms.lightTime = lightTime;
    shader.uniforms.boltHot = boltHot;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`).replace('#include <project_vertex>', VERTEX_BODY);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}\nuniform vec3 boltHot;`)
      .replace('#include <color_fragment>', BOLT_FRAGMENT);
  };
  material.onBeforeRender = tickLight;
  material.customProgramCacheKey = () => 'light-bolt';
  material.name = 'light-bolt';
  return material;
};

/** A blast's material, and how far through its life it is (0 to 1), to be set as it burns. */
export interface Blast {
  material: THREE.MeshBasicMaterial;
  age: { value: number };
}

/** A blast of fire or light where a shot strikes, for a smooth ball (as `Effects.glowBallGeo` is). `hot` is the colour of its heart. */
export const blastMaterial = (color: RGB, hot: RGB, seed: number): Blast => {
  const material = glowMaterial(color, 1);
  const age = { value: 0 };
  const blastHot = { value: new THREE.Color(hot[0], hot[1], hot[2]) };
  const blastSeed = { value: seed };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.billowMap = { value: billowMap() };
    shader.uniforms.blastAge = age;
    shader.uniforms.blastHot = blastHot;
    shader.uniforms.blastSeed = blastSeed;
    const head = 'uniform float blastAge;\nuniform float blastSeed;\nvarying vec3 vBlastAt;';
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX_HEAD}\nuniform sampler2D billowMap;\n${head}`).replace('#include <project_vertex>', BLAST_VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}\n${head}\nuniform vec3 blastHot;`)
      .replace('#include <color_fragment>', BLAST_FRAGMENT);
  };
  material.customProgramCacheKey = () => 'light-blast';
  material.name = 'light-blast';
  return { material, age };
};
