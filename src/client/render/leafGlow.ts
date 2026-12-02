// Light through leaves. Looking toward a low sun, the leaves that the sun still reaches glow, as thin leaves
// do with the light behind them. Those are mostly the ragged edge of a crown, because the sun's own shadow
// keeps the heart of the crown and the far side of it dark. It is added to the sun's light in three's own
// lighting lines, just after the sun and its shadow are worked out, so it costs a few sums for each dot.

import * as THREE from 'three';
// The flash lights' own saving is kept for leaves too, so it has to be in the shared lines first.
import './darkLights';

const chunks = THREE.ShaderChunk as Record<string, string>;

/** Where the sun's part of three's lighting lines ends. */
const AFTER_SUN = '#if ( NUM_RECT_AREA_LIGHTS > 0 )';

// Here `directLight` is still the sun, already darkened by its shadow. Only a scene with one sun is lit this way.
const THROUGH = /* glsl */ `
#if ( NUM_DIR_LIGHTS == 1 ) && defined( RE_Direct )

	float leafThrough = pow( saturate( dot( - geometryViewDir, directLight.direction ) ), leafGlow.y );
	reflectedLight.directDiffuse += material.diffuseContribution * directLight.color * RECIPROCAL_PI * leafGlow.x * leafThrough;

#endif

`;

/** How brightly leaves glow with the sun behind them (1 is as bright as the sun from straight above), and how
 * narrowly around the sun they do. Every leaf material reads this one setting. */
const glow = { value: new THREE.Vector2(0, 4) };

export const setLeafGlow = (strength: number, focus: number): void => {
  glow.value.set(strength, focus);
};

/** Lets a stock standard material glow with the sun behind it. */
export const glowThroughLeaves = (shader: THREE.WebGLProgramParametersWithUniforms): void => {
  const begin = chunks.lights_fragment_begin!;
  const at = begin.indexOf(AFTER_SUN);
  if (at < 0 || !shader.fragmentShader.includes('#include <lights_fragment_begin>')) {
    throw new Error('three has changed how lights are drawn; see leafGlow.ts');
  }
  shader.uniforms.leafGlow = glow;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', () => '#include <common>\nuniform vec2 leafGlow;')
    .replace('#include <lights_fragment_begin>', () => begin.slice(0, at) + THROUGH + begin.slice(at));
};
