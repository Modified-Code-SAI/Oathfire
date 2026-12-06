// Shafts and shells of light, for the abilities that raise a column of light over someone or wrap them in it.
//
// Both were one flat colour: a column was a tube with hard sides, as solid at its top as at its foot, and a shell
// was a tinted oval round its wearer, flat as a coin. Light in the air is neither. A shaft is brightest down its
// middle, where the eye looks through the most of it, and fades to nothing at its sides; it is brightest where it
// meets the ground, fades as it rises, and has brighter streaks running up it (or down, for light that falls). A
// shell of light is all but clear where it faces the eye and bright at its edges, where the eye looks along it,
// so it reads as a bubble round its wearer; a slow shimmer runs over it.
//
// Both are three's plain coloured material with a few lines added, so each cast can have its own (its colour and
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

/** The near-white the hottest of a light goes toward. */
const PALE = 'vec3( 1.0, 0.97, 0.9 )';

const SHAFT_FRAGMENT = /* glsl */ `#include <color_fragment>
	// Seen side on, a face of the shaft is looked through edgewise at its middle and glancingly at its sides.
	float shaftFacing = abs( dot( normalize( vLightNormal ), normalize( vLightView ) ) );
	float shaftBody = pow( shaftFacing, 1.7 );
	float shaftUp = vLightUv.y * shaftHeight;
	// Streaks of brighter light running up it, a few to each side of it, or down it when it falls.
	float shaftStreak = smoothstep( 0.45, 0.85, texture2D( billowMap, vec2( vLightUv.x * 3.0, shaftUp * 0.07 - lightTime * 0.45 * shaftFall ) ).g );
	// It fades as it rises, and comes out of the ground softly rather than at a line.
	float shaftRise = pow( 1.0 - vLightUv.y, 1.2 ) * smoothstep( 0.0, 0.03, vLightUv.y );
	float shaftFoot = exp( - shaftUp * 1.4 );
	float shaftLight = shaftBody * ( shaftRise * ( 0.5 + 0.9 * shaftStreak ) + shaftFoot * 0.8 );
	diffuseColor.rgb = mix( diffuseColor.rgb, ${PALE}, clamp( shaftBody * shaftBody * 0.35 + shaftFoot * 0.35, 0.0, 0.6 ) ) * shaftLight * 1.8;`;

const SHELL_FRAGMENT = /* glsl */ `#include <color_fragment>
	// All but clear where it faces the eye, bright at its edges, where the eye looks along it.
	float shellFacing = abs( dot( normalize( vLightNormal ), normalize( vLightView ) ) );
	float shellRim = pow( 1.0 - shellFacing, 2.4 );
	float shellShimmer = texture2D( billowMap, vLightUv * vec2( 4.0, 2.0 ) + vec2( lightTime * 0.04, - lightTime * 0.1 ) ).g;
	vec3 shellTint = mix( diffuseColor.rgb, shellEdge, smoothstep( 0.05, 0.5, shellRim ) );
	diffuseColor.rgb = mix( shellTint, ${PALE}, shellRim * 0.3 ) * ( 0.18 + 1.6 * shellRim ) * ( 0.7 + 0.6 * shellShimmer );`;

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
