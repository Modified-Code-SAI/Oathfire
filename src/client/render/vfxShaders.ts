// Shared AAA volumetric spell shaders and sculpted 3D spell geometries.
//
// All materials here follow keepShaders.ts invariants: either MeshBasicMaterial + onBeforeCompile
// with a stable customProgramCacheKey, or module-scoped kept ShaderMaterials so WebGL programs
// are compiled once during prewarm and never leaked or recompiled mid-fight.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { billowMap } from './billow';
import type { RGB } from './fx';

/** Shared clock advanced as volumetric spell shaders render. */
export const vfxTime = { value: 0 };

export const tickVfx = (): void => {
  vfxTime.value = (performance.now() / 1000) % 1000;
};

/** Elemental ground-zone visual themes rendered by one unified shader program (`vfx-zone-surface`). */
export const ZONE_STYLE = {
  sacred: 0,
  magma: 1,
  frost: 2,
  necrotic: 3,
  venom: 4,
  nature: 5,
  storm: 6,
} as const;
export type ZoneStyle = (typeof ZONE_STYLE)[keyof typeof ZONE_STYLE];

/** Number of simultaneous 3D impact ripple slots on an Aegis dome. */
export const DOME_HITS = 4;
/** Seconds an impact ripple expands across an Aegis dome. */
export const DOME_RIPPLE_LIFE = 0.55;

const PALE = 'vec3( 1.0, 0.97, 0.91 )';

// ------------------------------------------------------------------ 1. Volumetric Slash Arc

const SLASH_VERT_HEAD = /* glsl */ `
varying vec2 vSlashUv;
`;
const SLASH_VERT_BODY = /* glsl */ `#include <project_vertex>
	vSlashUv = uv;`;

const SLASH_FRAG_HEAD = /* glsl */ `
uniform sampler2D billowMap;
uniform float vfxTime;
uniform vec3 slashHot;
uniform float slashAge;
varying vec2 vSlashUv;
`;

const SLASH_FRAG_BODY = /* glsl */ `#include <color_fragment>
	// uv.x runs from trailing tail (0) to leading cutting tip (1); uv.y from inner edge (0) to outer razor rim (1).
	float sweepHead = smoothstep( 0.0, 0.22, slashAge );
	float tip = 0.15 + 0.85 * sweepHead;
	float headMask = 1.0 - smoothstep( tip - 0.08, tip + 0.03, vSlashUv.x );
	float tailStart = max( 0.0, ( slashAge - 0.18 ) * 1.25 );
	vec4 n = texture2D( billowMap, vec2( vSlashUv.x * 2.4 - vfxTime * 2.8, vSlashUv.y * 1.8 ) );
	float erode = n.r * 0.65 + n.g * 0.35;
	float tailMask = smoothstep( tailStart - 0.22, tailStart + 0.18, vSlashUv.x + ( erode - 0.5 ) * 0.35 );
	float radial = smoothstep( 0.0, 0.55, vSlashUv.y ) * ( 1.0 - smoothstep( 0.88, 1.0, vSlashUv.y ) );
	float razor = pow( clamp( vSlashUv.y, 0.0, 1.0 ), 3.2 ) * ( 1.0 - smoothstep( 0.92, 1.0, vSlashUv.y ) );
	float streaks = smoothstep( 0.28, 0.82, erode + vSlashUv.y * 0.35 );
	float shape = headMask * tailMask * ( radial * ( 0.45 + 0.75 * streaks ) + razor * 1.45 );
	float fade = pow( max( 0.0, 1.0 - slashAge ), 1.35 );
	float a = clamp( shape * fade * diffuseColor.a, 0.0, 1.0 );
	vec3 col = mix( diffuseColor.rgb, slashHot, smoothstep( 0.35, 0.88, vSlashUv.y * 0.75 + erode * 0.35 ) );
	col = mix( col, ${PALE} * 1.65, clamp( razor * 1.35, 0.0, 1.0 ) );
	diffuseColor = vec4( col * a * 1.55, min( a * 0.78, 1.0 ) );`;

export interface SlashEffect {
  material: THREE.MeshBasicMaterial;
  age: { value: number };
}

/**
 * Sweeping volumetric blade/claw arc: razor-bright HDR cutting edge, turbulent elemental trail,
 * and noise-eroded tail dissolve. Drawn premultiplied so it stays vibrant in daylight and blooms.
 */
export const slashMaterial = (mid: RGB, hot: RGB, opacity = 1): SlashEffect => {
  const material = new THREE.MeshBasicMaterial({
    color: new THREE.Color(mid[0], mid[1], mid[2]),
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    toneMapped: false,
    fog: false,
  });
  const age = { value: 0 };
  const slashHot = { value: new THREE.Color(hot[0], hot[1], hot[2]) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.billowMap = { value: billowMap() };
    shader.uniforms.vfxTime = vfxTime;
    shader.uniforms.slashHot = slashHot;
    shader.uniforms.slashAge = age;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${SLASH_VERT_HEAD}`)
      .replace('#include <project_vertex>', SLASH_VERT_BODY);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SLASH_FRAG_HEAD}`)
      .replace('#include <color_fragment>', SLASH_FRAG_BODY);
  };
  material.onBeforeRender = tickVfx;
  material.customProgramCacheKey = () => 'vfx-slash';
  material.name = 'vfx-slash';
  return { material, age };
};

// ------------------------------------------------------------------ 2. Helical Energy Beam

const EBEAM_VERT_HEAD = /* glsl */ `
varying vec3 vEbNormal;
varying vec3 vEbView;
varying vec2 vEbUv;
varying vec3 vEbAxis;
`;
const EBEAM_VERT_BODY = /* glsl */ `#include <project_vertex>
	vEbNormal = normalize( normalMatrix * normal );
	vEbView = - mvPosition.xyz;
	vEbUv = uv;
	vEbAxis = normalize( ( modelViewMatrix * vec4( 0.0, 0.0, 1.0, 0.0 ) ).xyz );`;

const EBEAM_FRAG_HEAD = /* glsl */ `
uniform sampler2D billowMap;
uniform float vfxTime;
uniform vec3 ebHot;
uniform float ebLength;
uniform float ebTwist;
varying vec3 vEbNormal;
varying vec3 vEbView;
varying vec2 vEbUv;
varying vec3 vEbAxis;
`;

const EBEAM_FRAG_BODY = /* glsl */ `#include <color_fragment>
	vec3 eye = normalize( vEbView );
	float along = abs( dot( normalize( vEbAxis ), eye ) );
	float side = sqrt( max( 1.0 - along * along, 0.0001 ) );
	float facing = clamp( abs( dot( normalize( vEbNormal ), eye ) ) / side, 0.0, 1.0 );
	float body = pow( max( 0.0, facing ), 1.35 ) * min( 1.0 / side, 1.55 );
	float heart = pow( max( 0.0, facing ), 4.4 );
	// Dual scrolling helical plasma strands + fine noise surges along the length.
	float distAlong = vEbUv.y * max( ebLength, 0.5 );
	float helixA = 0.5 + 0.5 * sin( vEbUv.x * 12.56637 + distAlong * ebTwist - vfxTime * 11.0 );
	float helixB = 0.5 + 0.5 * sin( vEbUv.x * 18.84956 - distAlong * ( ebTwist * 0.7 ) - vfxTime * 15.0 );
	float surge = texture2D( billowMap, vec2( vEbUv.x * 1.5, distAlong * 0.22 - vfxTime * 2.4 ) ).g;
	float bands = smoothstep( 0.42, 0.92, helixA * 0.6 + helixB * 0.4 + surge * 0.35 );
	float ends = smoothstep( 0.0, 0.035, vEbUv.y ) * ( 1.0 - smoothstep( 0.94, 1.0, vEbUv.y ) );
	float near = 0.28 + 0.72 * smoothstep( 0.45, 2.3, length( vEbView ) );
	vec3 col = mix( diffuseColor.rgb, ebHot, clamp( heart * 0.8 + bands * 0.35, 0.0, 1.0 ) );
	col = mix( col, ${PALE} * 1.55, pow( max( 0.0, heart ), 1.5 ) * 0.75 );
	float power = body * ( 0.45 + 1.15 * bands + 0.65 * surge ) * ends * near * 1.85;
	diffuseColor.rgb = col * power;`;

export interface EnergyBeam {
  material: THREE.MeshBasicMaterial;
  length: { value: number };
}

/**
 * Volumetric helical energy beam for Flame Lance, Mending Light, Anoint, Daymantle, Brittle Hex,
 * Killing Mark, Reproach, and teleport streaks.
 */
export const energyBeamMaterial = (mid: RGB, hot: RGB, opacity = 0.9, twist = 2.2): EnergyBeam => {
  const material = new THREE.MeshBasicMaterial({
    color: new THREE.Color(mid[0], mid[1], mid[2]),
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    fog: false,
  });
  const length = { value: 1 };
  const ebHot = { value: new THREE.Color(hot[0], hot[1], hot[2]) };
  const ebTwist = { value: twist };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.billowMap = { value: billowMap() };
    shader.uniforms.vfxTime = vfxTime;
    shader.uniforms.ebHot = ebHot;
    shader.uniforms.ebLength = length;
    shader.uniforms.ebTwist = ebTwist;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${EBEAM_VERT_HEAD}`)
      .replace('#include <project_vertex>', EBEAM_VERT_BODY);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${EBEAM_FRAG_HEAD}`)
      .replace('#include <color_fragment>', EBEAM_FRAG_BODY);
  };
  material.onBeforeRender = tickVfx;
  material.customProgramCacheKey = () => 'vfx-energy-beam';
  material.name = 'vfx-energy-beam';
  return { material, length };
};

// ------------------------------------------------------------------ 3. 3D Volumetric Shock Ring

const SHOCK_VERT_HEAD = /* glsl */ `
varying vec3 vSrNormal;
varying vec3 vSrView;
varying vec2 vSrUv;
`;
const SHOCK_VERT_BODY = /* glsl */ `#include <project_vertex>
	vSrNormal = normalize( normalMatrix * normal );
	vSrView = - mvPosition.xyz;
	vSrUv = uv;`;

const SHOCK_FRAG_HEAD = /* glsl */ `
uniform sampler2D billowMap;
uniform float vfxTime;
uniform vec3 srHot;
uniform float srAge;
varying vec3 vSrNormal;
varying vec3 vSrView;
varying vec2 vSrUv;
`;

const SHOCK_FRAG_BODY = /* glsl */ `#include <color_fragment>
	float facing = abs( dot( normalize( vSrNormal ), normalize( vSrView ) ) );
	float fresnel = 0.35 + 0.95 * pow( max( 0.0, 1.0 - facing ), 1.35 );
	vec4 n = texture2D( billowMap, vec2( vSrUv.x * 3.0 + vfxTime * 0.4, vSrUv.y * 2.0 - srAge * 1.4 ) );
	float crackle = n.r * 0.6 + n.g * 0.4;
	float dissolve = smoothstep( srAge * 1.15 - 0.15, srAge * 1.15 + 0.25, crackle + ( 1.0 - srAge ) * 0.45 );
	float fade = pow( max( 0.0, 1.0 - srAge ), 1.45 );
	float a = clamp( fresnel * dissolve * fade * diffuseColor.a, 0.0, 1.0 );
	vec3 col = mix( diffuseColor.rgb, srHot, clamp( ( 1.0 - facing ) * 0.7 + crackle * 0.4, 0.0, 1.0 ) );
	col = mix( col, ${PALE} * 1.5, clamp( pow( max( 0.0, 1.0 - facing ), 2.5 ) * ( 1.0 - srAge ), 0.0, 0.85 ) );
	diffuseColor = vec4( col * a * 1.55, min( a * 0.62, 1.0 ) );`;

export interface ShockRing {
  material: THREE.MeshBasicMaterial;
  age: { value: number };
}

/** 3D volumetric expanding shock torus/ring that reads cleanly from any angle (replaces flat mid-air discs). */
export const shockRingMaterial = (mid: RGB, hot: RGB, opacity = 0.95): ShockRing => {
  const material = new THREE.MeshBasicMaterial({
    color: new THREE.Color(mid[0], mid[1], mid[2]),
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    toneMapped: false,
    fog: false,
  });
  const age = { value: 0 };
  const srHot = { value: new THREE.Color(hot[0], hot[1], hot[2]) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.billowMap = { value: billowMap() };
    shader.uniforms.vfxTime = vfxTime;
    shader.uniforms.srHot = srHot;
    shader.uniforms.srAge = age;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${SHOCK_VERT_HEAD}`)
      .replace('#include <project_vertex>', SHOCK_VERT_BODY);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SHOCK_FRAG_HEAD}`)
      .replace('#include <color_fragment>', SHOCK_FRAG_BODY);
  };
  material.onBeforeRender = tickVfx;
  material.customProgramCacheKey = () => 'vfx-shock-ring';
  material.name = 'vfx-shock-ring';
  return { material, age };
};

// ------------------------------------------------------------------ 4. Hero-Themed Ground Zone Shader

const ZONE_VERT_HEAD = /* glsl */ `
varying vec2 vZoneUv;
`;
const ZONE_VERT_BODY = /* glsl */ `#include <project_vertex>
	vZoneUv = uv;`;

const ZONE_FRAG_HEAD = /* glsl */ `
uniform sampler2D billowMap;
uniform float vfxTime;
uniform vec3 zHot;
uniform vec3 zRim;
uniform float zStyle;
uniform float zInside;
uniform float zEnemy;
uniform float zPulse;
varying vec2 vZoneUv;
`;

const ZONE_FRAG_BODY = /* glsl */ `#include <color_fragment>
	vec2 p = vZoneUv * 2.0 - 1.0;
	float r = length( p );
	if ( r > 1.0 ) discard;
	float ang = atan( p.y, p.x );
	vec4 nA = texture2D( billowMap, p * 0.55 + vec2( vfxTime * 0.04, - vfxTime * 0.05 ) );
	vec4 nB = texture2D( billowMap, p * 1.15 - vec2( vfxTime * 0.07, vfxTime * 0.06 ) );
	float n1 = nA.r * 0.6 + nB.g * 0.4;
	float n2 = nB.r * 0.5 + nA.b * 0.5;

	// High-readability outer perimeter ring (always crisp, colored in zRim for instant friend/foe recognition).
	float rimLine = smoothstep( 0.90, 0.96, r ) * ( 1.0 - smoothstep( 0.965, 1.0, r ) );
	float innerRim = smoothstep( 0.78, 0.94, r ) * ( 1.0 - smoothstep( 0.94, 1.0, r ) );
	float ticks = pow( abs( cos( ang * 18.0 + vfxTime * 0.35 ) ), 14.0 ) * smoothstep( 0.84, 0.87, r ) * ( 1.0 - smoothstep( 0.94, 0.965, r ) );
	float body = 0.0;
	float detail = 0.0;
	float k = floor( zStyle + 0.5 );

	if ( k < 0.5 ) {
		// 0: Sacred / Dawn — concentric geometric filigree + golden caustic shimmer.
		float r2 = 1.0 - smoothstep( 0.0, 0.025, abs( r - 0.64 ) );
		float r3 = 1.0 - smoothstep( 0.0, 0.02, abs( r - 0.36 ) );
		float spokes = pow( abs( cos( ang * 4.0 - vfxTime * 0.18 ) ), 22.0 ) * smoothstep( 0.36, 0.44, r ) * ( 1.0 - smoothstep( 0.62, 0.66, r ) );
		float caustic = smoothstep( 0.45, 0.85, n1 ) * ( 0.25 + 0.75 * r );
		body = caustic * 0.28 + innerRim * 0.45;
		detail = r2 * 0.55 + r3 * 0.4 + spokes * 0.65 + ticks * 0.7;
	} else if ( k < 1.5 ) {
		// 1: Magma / Ember — glowing cracked magma veins & churning heat.
		float ridge = pow( max( 0.0, 1.0 - abs( n2 * 2.0 - 1.0 ) ), 4.2 );
		float glow = smoothstep( 0.35, 0.85, n1 ) * ( 1.0 - r * 0.35 );
		body = glow * 0.34 + innerRim * 0.5;
		detail = ridge * ( 1.0 - smoothstep( 0.78, 0.98, r ) ) * 1.15;
	} else if ( k < 2.5 ) {
		// 2: Frost / Rime — 6-fold crystalline star lattice & shimmering ice facets.
		float star = pow( abs( cos( ang * 3.0 + vfxTime * 0.1 ) ), 16.0 ) * ( 1.0 - smoothstep( 0.2, 0.95, r ) );
		float hex = 1.0 - smoothstep( 0.0, 0.03, abs( r - 0.58 - cos( ang * 6.0 ) * 0.05 ) );
		body = ( 0.18 + 0.35 * n1 ) * ( 1.0 - smoothstep( 0.85, 1.0, r ) ) + innerRim * 0.5;
		detail = star * 0.75 + hex * 0.65 + ticks * 0.55;
	} else if ( k < 3.5 ) {
		// 3: Necrotic / Blight — swirling spectral tendrils & pulsing ritual ring.
		float swirl = sin( ang * 5.0 + r * 6.0 - vfxTime * 1.6 + n1 * 3.5 ) * 0.5 + 0.5;
		float veins = pow( max( 0.0, 1.0 - abs( n2 * 2.0 - 1.0 ) ), 4.0 ) * ( 1.0 - smoothstep( 0.82, 0.98, r ) );
		body = swirl * 0.28 * ( 1.0 - r * 0.3 ) + innerRim * 0.48;
		detail = veins * 0.9 + ticks * 0.75;
	} else if ( k < 4.5 ) {
		// 4: Venom / Dusk — bubbling alchemical eddies / shadow veil.
		float eddy = smoothstep( 0.42, 0.82, n1 * 0.7 + n2 * 0.5 );
		float ringB = 1.0 - smoothstep( 0.0, 0.03, abs( r - 0.72 + ( n1 - 0.5 ) * 0.06 ) );
		body = eddy * 0.32 * ( 1.0 - smoothstep( 0.88, 1.0, r ) ) + innerRim * 0.45;
		detail = ringB * 0.6 + ticks * 0.45;
	} else if ( k < 5.5 ) {
		// 5: Nature / Briar — dappled canopy light & woven thorny veins.
		float vine = pow( max( 0.0, 1.0 - abs( sin( ang * 6.0 + n1 * 3.0 ) ) ), 9.0 ) * smoothstep( 0.25, 0.92, r );
		body = ( 0.16 + 0.26 * n1 ) * ( 1.0 - smoothstep( 0.86, 1.0, r ) ) + innerRim * 0.45;
		detail = vine * 0.75 + ticks * 0.5;
	} else {
		// 6: Storm / Water — expanding concentric ripples & electric rim shimmer.
		float wave = pow( max( 0.0, 0.5 + 0.5 * sin( r * 20.0 - vfxTime * 4.5 + n1 * 2.2 ) ), 3.0 ) * ( 1.0 - smoothstep( 0.75, 0.96, r ) );
		body = wave * 0.28 + innerRim * 0.45;
		detail = wave * 0.55 + ticks * 0.65;
	}

	float beat = 0.86 + 0.14 * sin( vfxTime * 4.5 + zPulse * 6.283 );
	float interior = ( body + detail * 0.85 ) * zInside;
	float rimStrength = ( rimLine * ( 1.25 + 0.35 * zEnemy ) + ticks * 0.45 ) * beat;
	vec3 col = diffuseColor.rgb * body * zInside * 1.1 + zHot * detail * zInside * 1.35 + zRim * rimStrength * 1.45;
	float cover = clamp( ( interior * 0.55 + rimStrength * 0.72 ) * diffuseColor.a, 0.0, 0.92 );
	diffuseColor = vec4( col * diffuseColor.a, cover );`;

export interface ZoneSurface {
  material: THREE.MeshBasicMaterial;
  inside: { value: number };
  pulse: { value: number };
}

/** Unified hero-themed procedural ground zone material (`vfx-zone-surface`, 1 GPU program for all zones/totems). */
export const zoneSurfaceMaterial = (
  mid: RGB,
  hot: RGB,
  rim: RGB,
  style: ZoneStyle,
  enemy: boolean,
  opacity = 0.92,
): ZoneSurface => {
  const material = new THREE.MeshBasicMaterial({
    color: new THREE.Color(mid[0], mid[1], mid[2]),
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    fog: false,
  });
  const inside = { value: 1 };
  const pulse = { value: 0 };
  const zHot = { value: new THREE.Color(hot[0], hot[1], hot[2]) };
  const zRim = { value: new THREE.Color(rim[0], rim[1], rim[2]) };
  const zStyle = { value: style };
  const zEnemy = { value: enemy ? 1 : 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.billowMap = { value: billowMap() };
    shader.uniforms.vfxTime = vfxTime;
    shader.uniforms.zHot = zHot;
    shader.uniforms.zRim = zRim;
    shader.uniforms.zStyle = zStyle;
    shader.uniforms.zInside = inside;
    shader.uniforms.zEnemy = zEnemy;
    shader.uniforms.zPulse = pulse;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${ZONE_VERT_HEAD}`)
      .replace('#include <project_vertex>', ZONE_VERT_BODY);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${ZONE_FRAG_HEAD}`)
      .replace('#include <color_fragment>', ZONE_FRAG_BODY);
  };
  material.onBeforeRender = tickVfx;
  material.customProgramCacheKey = () => 'vfx-zone-surface';
  material.name = 'vfx-zone-surface';
  return { material, inside, pulse };
};

// ------------------------------------------------------------------ 5. Aegis Energy Dome (with 3D Impact Ripples)

const AEGIS_VERT = /* glsl */ `
varying vec3 vNormalView;
varying vec3 vViewPos;
varying vec3 vLocalDir;
varying vec2 vUv;
void main() {
	vUv = uv;
	vLocalDir = normalize( position );
	vec4 mv = modelViewMatrix * vec4( position, 1.0 );
	vViewPos = - mv.xyz;
	vNormalView = normalize( normalMatrix * normal );
	gl_Position = projectionMatrix * mv;
}
`;

const AEGIS_FRAG = /* glsl */ `
uniform sampler2D billowMap;
uniform vec3 domeColor;
uniform vec3 domeHot;
uniform float domeTime;
uniform float domeOpacity;
uniform float domeFlare;
uniform float domeLife;
uniform vec4 domeHits[${DOME_HITS}];
uniform float domeHitWeights[${DOME_HITS}];
varying vec3 vNormalView;
varying vec3 vViewPos;
varying vec3 vLocalDir;
varying vec2 vUv;

void main() {
	float facing = abs( dot( normalize( vNormalView ), normalize( vViewPos ) ) );
	float fresnel = pow( max( 0.0, 1.0 - facing ), 2.2 );
	float y = clamp( vLocalDir.y, 0.0, 1.0 );
	float ang = atan( vLocalDir.z, vLocalDir.x );

	// Sacred vertical light ribs + flowing energy shimmer + bright ground-seam crown.
	float ribs = pow( abs( cos( ang * 8.0 ) ), 16.0 ) * ( 1.0 - y * 0.65 );
	float rings = pow( abs( sin( y * 12.56637 - domeTime * 0.55 ) ), 14.0 ) * 0.55;
	vec4 n = texture2D( billowMap, vec2( vUv.x * 3.0 + domeTime * 0.025, vUv.y * 2.0 - domeTime * 0.14 ) );
	float shimmer = n.r * 0.6 + n.g * 0.4;
	float foot = exp( - y * 8.5 ) * 1.4;
	float crown = pow( y, 5.0 ) * 0.4;

	// Up to 4 simultaneous 3D directional shockwave ripples when shots strike the dome.
	float impact = 0.0;
	for ( int i = 0; i < ${DOME_HITS}; i++ ) {
		float w = domeHitWeights[i];
		vec4 hit = domeHits[i];
		float left = 1.0 - hit.w / ${DOME_RIPPLE_LIFE.toFixed(2)};
		if ( w <= 0.001 || left <= 0.0 ) continue;
		float d = acos( clamp( dot( normalize( vLocalDir ), normalize( hit.xyz ) ), -1.0, 1.0 ) );
		float ring = ( d - hit.w * 2.6 ) * 9.0;
		impact += ( exp( - ring * ring ) * left * left * 2.4 + exp( - d * d * 18.0 ) * max( 0.0, 1.0 - hit.w * 5.0 ) ) * w;
	}

	// Top-down luminous dissolve when expiring.
	float dissolve = 1.0 - smoothstep( domeLife - 0.12, domeLife, ( 1.0 - y ) * 0.65 + shimmer * 0.35 );
	float burnEdge = smoothstep( domeLife - 0.2, domeLife - 0.06, ( 1.0 - y ) * 0.65 + shimmer * 0.35 ) * dissolve * step( domeLife, 1.0 );

	float body = mix( 0.14, 1.0, fresnel ) * ( 0.55 + 0.55 * shimmer ) + ribs * 0.42 + rings * 0.32 + foot + crown;
	float light = ( body + domeFlare * 0.7 + impact + burnEdge * 1.4 ) * dissolve;
	vec3 col = mix( domeColor, domeHot, clamp( fresnel * 0.5 + foot * 0.45 + impact * 0.6 + burnEdge, 0.0, 1.0 ) );
	col = mix( col, ${PALE} * 1.55, clamp( impact * 0.55 + burnEdge * 0.7, 0.0, 0.85 ) );
	gl_FragColor = vec4( col * light * domeOpacity, 1.0 );
}
`;

export class AegisDome {
  readonly material: THREE.ShaderMaterial;
  private readonly hits: THREE.Vector4[] = Array.from({ length: DOME_HITS }, () => new THREE.Vector4(0, 1, 0, 1));
  private readonly weights = new Float32Array(DOME_HITS);
  private next = 0;

  constructor(mid: RGB, hot: RGB) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: AEGIS_VERT,
      fragmentShader: AEGIS_FRAG,
      uniforms: {
        billowMap: { value: billowMap() },
        domeColor: { value: new THREE.Color(mid[0], mid[1], mid[2]) },
        domeHot: { value: new THREE.Color(hot[0], hot[1], hot[2]) },
        domeTime: { value: 0 },
        domeOpacity: { value: 0.32 },
        domeFlare: { value: 0 },
        domeLife: { value: 1.2 },
        domeHits: { value: this.hits },
        domeHitWeights: { value: this.weights },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      fog: false,
    });
    this.material.name = 'vfx-aegis-dome';
  }

  struck(localDir: THREE.Vector3, weight = 0.85): void {
    const slot = this.next;
    this.next = (this.next + 1) % DOME_HITS;
    this.hits[slot]!.set(localDir.x, localDir.y, localDir.z, 0);
    this.weights[slot] = Math.max(0.15, Math.min(1, weight));
  }

  frame(time: number, opacity: number, flare: number, fade: number, dt: number): void {
    for (let i = 0; i < DOME_HITS; i++) {
      if (this.weights[i]! <= 0) continue;
      this.hits[i]!.w += dt;
      if (this.hits[i]!.w >= DOME_RIPPLE_LIFE) this.weights[i] = 0;
    }
    const u = this.material.uniforms;
    u.domeTime!.value = time;
    u.domeOpacity!.value = opacity;
    u.domeFlare!.value = flare;
    u.domeLife!.value = 1.2 * Math.max(0, Math.min(1, fade));
  }
}

let keptAegisDome: THREE.ShaderMaterial | null = null;
/** Permanent reference material for keepShaders.ts prewarm so Aegis Dome's program is compiled once and kept. */
export const keptAegisDomeMaterial = (): THREE.ShaderMaterial => {
  if (!keptAegisDome) {
    keptAegisDome = new AegisDome([1, 0.8, 0.25], [1, 0.96, 0.72]).material;
    keptAegisDome.userData.shared = true;
  }
  return keptAegisDome;
};

// ------------------------------------------------------------------ 6. Forged Shield Pane Shader

const PANE_VERT_HEAD = /* glsl */ `
varying vec2 vPaneUv;
`;
const PANE_VERT_BODY = /* glsl */ `#include <project_vertex>
	vPaneUv = uv;`;

const PANE_FRAG_HEAD = /* glsl */ `
uniform sampler2D billowMap;
uniform float vfxTime;
uniform float paneStruck;
varying vec2 vPaneUv;
`;

const PANE_FRAG_BODY = /* glsl */ `#include <color_fragment>
	vec2 edge = min( vPaneUv, 1.0 - vPaneUv );
	float border = exp( - min( edge.x, edge.y ) * 22.0 );
	float diag = pow( max( 0.0, 0.5 + 0.5 * sin( ( vPaneUv.x + vPaneUv.y ) * 6.0 - vfxTime * 2.2 ) ), 6.0 );
	float n = texture2D( billowMap, vPaneUv * 2.2 + vec2( 0.0, - vfxTime * 0.18 ) ).g;
	float body = ( 0.16 + 0.22 * diag + 0.16 * n + border * 1.15 + paneStruck * 0.85 );
	vec3 col = mix( diffuseColor.rgb, ${PALE}, clamp( border * 0.45 + paneStruck * 0.55, 0.0, 0.8 ) );
	diffuseColor.rgb = col * body * 1.45;`;

export interface ShieldPane {
  material: THREE.MeshBasicMaterial;
  struck: { value: number };
}

/** Upgraded energy force-pane for shields (`vfx-shield-pane`), replacing flat nested-rectangle canvas texture. */
export const shieldPaneMaterial = (color: RGB, opacity = 0.35): ShieldPane => {
  const material = new THREE.MeshBasicMaterial({
    color: new THREE.Color(color[0], color[1], color[2]),
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    fog: false,
  });
  const struck = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.billowMap = { value: billowMap() };
    shader.uniforms.vfxTime = vfxTime;
    shader.uniforms.paneStruck = struck;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${PANE_VERT_HEAD}`)
      .replace('#include <project_vertex>', PANE_VERT_BODY);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PANE_FRAG_HEAD}`)
      .replace('#include <color_fragment>', PANE_FRAG_BODY);
  };
  material.onBeforeRender = tickVfx;
  material.customProgramCacheKey = () => 'vfx-shield-pane';
  material.name = 'vfx-shield-pane';
  return { material, struck };
};

// ------------------------------------------------------------------ 7. Sculpted 3D Spell Geometries

/** Curved sweeping crescent ribbon geometry with clean UVs (`uv.x` 0..1 along sweep, `uv.y` 0..1 inner..outer). */
export const createSlashGeo = (arc = 2.05, inner = 0.54, outer = 1.0, steps = 24): THREE.BufferGeometry => {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const a = -arc * 0.5 + u * arc;
    // Slight taper at start and end so the arc points cleanly.
    const taper = Math.pow(Math.sin(Math.PI * u), 0.35);
    const rOut = outer;
    const rIn = outer - (outer - inner) * taper;
    // Gentle 3D camber so it reads volumetrically from above and edge-on.
    const lift = Math.sin(Math.PI * u) * 0.08;
    const sx = Math.sin(a), cz = -Math.cos(a);
    pos.push(sx * rIn, lift * 0.4, cz * rIn);
    uv.push(u, 0);
    pos.push(sx * rOut, lift, cz * rOut);
    uv.push(u, 1);
    if (i < steps) {
      const base = i * 2;
      idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
};

/** Smooth 3D volumetric shockwave torus lying in XY (so `lookAt`/normal alignment matches flat rings). */
export const createShockTorusGeo = (): THREE.BufferGeometry => new THREE.TorusGeometry(1, 0.11, 10, 32);

/** Curved, tapered 3D skeletal rib bone arcing up and inward over a captive target. */
export const createBoneRibGeo = (): THREE.BufferGeometry => {
  const SEG = 10;
  const RAD = 6;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= SEG; i++) {
    const t = i / SEG;
    // Arches outward slightly near the base, then curves sharply inward like a rib.
    const cx = Math.sin(t * Math.PI * 0.85) * 0.22 - t * t * 0.36;
    const cy = t;
    const radius = 0.095 * (1 - t * 0.72) * (0.85 + 0.25 * Math.sin(t * Math.PI));
    // Tangent along curve.
    const tx = Math.cos(t * Math.PI * 0.85) * 0.22 * Math.PI * 0.85 - 2 * t * 0.36;
    const ty = 1;
    const len = Math.hypot(tx, ty) || 1;
    const nx = ty / len, ny = -tx / len;
    for (let j = 0; j < RAD; j++) {
      const a = (j / RAD) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      // Slightly flattened rib cross-section.
      const rx = ca * radius * 0.85;
      const rz = sa * radius * 1.15;
      pos.push(cx + nx * rx, cy + ny * rx, rz);
    }
    if (i < SEG) {
      const row = i * RAD, next = (i + 1) * RAD;
      for (let j = 0; j < RAD; j++) {
        const jn = (j + 1) % RAD;
        idx.push(row + j, next + j, row + jn, row + jn, next + j, next + jn);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
};

/** Jagged fractured basalt rock slab (wide chisel-tipped stone crag for Warrior's Riftcleave). */
export const createBasaltSlabGeo = (): THREE.BufferGeometry => {
  const base = new THREE.CylinderGeometry(0.08, 0.28, 1, 5, 3).translate(0, 0.5, 0);
  const at = base.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i), y = at.getY(i), z = at.getZ(i);
    // Flatten into a dramatic stone blade/slab leaning forward with craggy facets.
    const lean = y * y * 0.22;
    const facet = 1 + 0.2 * Math.sin(i * 2.7 + y * 5.0);
    at.setXYZ(i, x * 1.45 * facet, y, z * 0.65 * facet + lean);
  }
  base.computeVertexNormals();
  return base;
};

/** Sculpted jagged bone spear head pointing along +Z (Marrow Lance / Knucklebone). */
export const createBoneSpearGeo = (): THREE.BufferGeometry => {
  const tip = new THREE.ConeGeometry(0.11, 0.55, 5, 1).rotateX(Math.PI / 2).translate(0, 0, 0.24);
  const shaft = new THREE.CylinderGeometry(0.055, 0.095, 0.55, 5, 1).rotateX(Math.PI / 2).translate(0, 0, -0.25);
  const barb = new THREE.ConeGeometry(0.09, 0.22, 4, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.02);
  const geo = mergeGeometries([tip.toNonIndexed(), shaft.toNonIndexed(), barb.toNonIndexed()]);
  geo.computeVertexNormals();
  return geo;
};

/** Sculpted barbed briar thorn dart pointing along +Z (Druid Thorn / Longthorn). */
export const createThornGeo = (): THREE.BufferGeometry => {
  const spine = new THREE.ConeGeometry(0.08, 0.75, 5, 1).rotateX(Math.PI / 2).translate(0, 0, 0.1);
  const guard = new THREE.ConeGeometry(0.12, 0.2, 5, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.26);
  const geo = mergeGeometries([spine.toNonIndexed(), guard.toNonIndexed()]);
  geo.computeVertexNormals();
  return geo;
};

/** Faceted dawn-crystal prism bolt pointing along +Z (Cleric Rebuke / Tithe). */
export const createPrismBoltGeo = (): THREE.BufferGeometry => {
  const front = new THREE.ConeGeometry(0.14, 0.42, 6, 1).rotateX(Math.PI / 2).translate(0, 0, 0.21);
  const back = new THREE.ConeGeometry(0.14, 0.28, 6, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.14);
  const geo = mergeGeometries([front.toNonIndexed(), back.toNonIndexed()]);
  geo.computeVertexNormals();
  return geo;
};

/** 3D four-spiked iron tetrahedral caltrop for Rogue's Strewn Caltrops. */
export const createCaltropGeo = (): THREE.BufferGeometry => {
  const spike = () => new THREE.ConeGeometry(0.032, 0.16, 4, 1).translate(0, 0.08, 0);
  const parts: THREE.BufferGeometry[] = [];
  // One straight-up spike and three splayed legs.
  parts.push(spike().toNonIndexed());
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = spike();
    leg.rotateZ(1.92);
    leg.rotateY(a);
    parts.push(leg.toNonIndexed());
  }
  const geo = mergeGeometries(parts);
  geo.computeVertexNormals();
  return geo;
};

/** Graceful sweeping feather-wing ribbon geometry for Cleric's Winged Vow / Lone Wing. */
export const createWingGeo = (): THREE.BufferGeometry => {
  const SEG = 10;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= SEG; i++) {
    const u = i / SEG;
    const x = u * 1.45;
    const archY = Math.sin(u * Math.PI * 0.78) * 0.52 - u * u * 0.12;
    const backZ = u * u * 0.45;
    const chord = (0.52 - u * 0.28) * Math.pow(Math.sin(Math.min(1, u * 1.15) * Math.PI * 0.9), 0.35);
    pos.push(x, archY, backZ);
    uv.push(u, 1);
    pos.push(x, archY - chord, backZ + chord * 0.35);
    uv.push(u, 0);
    if (i < SEG) {
      const b = i * 2;
      idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
};

/** Sculpted potion flask bottle geometry (faceted belly + neck + lip) for Rogue's Hemlock Flask. */
export const createFlaskGeo = (): THREE.BufferGeometry => {
  const belly = new THREE.IcosahedronGeometry(0.16, 1);
  const neck = new THREE.CylinderGeometry(0.055, 0.08, 0.13, 8, 1).translate(0, 0.17, 0);
  const lip = new THREE.CylinderGeometry(0.075, 0.065, 0.035, 8, 1).translate(0, 0.24, 0);
  const geo = mergeGeometries([belly.toNonIndexed(), neck.toNonIndexed(), lip.toNonIndexed()]);
  geo.computeVertexNormals();
  return geo;
};

/** Sculpted ornate warhammer head geometry (beveled octagonal double-face head with flared cheeks) for Templar's Sunhammer. */
export const createHammerHeadGeo = (): THREE.BufferGeometry => {
  const core = new THREE.CylinderGeometry(0.42, 0.42, 1.12, 8, 1).rotateZ(Math.PI / 2);
  const faceL = new THREE.CylinderGeometry(0.49, 0.43, 0.26, 8, 1).rotateZ(Math.PI / 2).translate(-0.66, 0, 0);
  const faceR = new THREE.CylinderGeometry(0.43, 0.49, 0.26, 8, 1).rotateZ(Math.PI / 2).translate(0.66, 0, 0);
  const crown = new THREE.ConeGeometry(0.24, 0.42, 6, 1).translate(0, -0.58, 0).rotateZ(Math.PI);
  const geo = mergeGeometries([core.toNonIndexed(), faceL.toNonIndexed(), faceR.toNonIndexed(), crown.toNonIndexed()]);
  geo.computeVertexNormals();
  return geo;
};
