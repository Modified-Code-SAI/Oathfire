// Heroes lit from behind by the low sun.
//
// Matches are played at the golden hour, the sun low over the walls. Turned away from it, a hero was lit only by
// the sky: a flat, dull shape against a bright yard, and no hint of the sun at all. Low sun from behind is what
// draws a bright line round a figure, along the hair, the shoulders and the edge of a pauldron, and that line is
// what makes a figure read as standing in the light. Now the sun does that on every hero: where it shines from
// behind them, as the eye sees them, the edges of the body that face it a little are lit in its colour, most at
// the very edge and fading over a short way in. Where the body stands in a shadow the sun does not reach, there is
// none. The edge is found from the body's own shape (as the team's edge light is, rig.ts `Skin`), not from the
// painted relief.

import * as THREE from 'three';
import './safeShading';

/**
 * How strong the line is, as a share of the sun's light; how quickly it fades in from the edge (higher is
 * thinner); how far round the body from facing the sun the edge is still lit (as a cosine: 0.3 is a little past
 * side-on); and how much of it is lit whatever the colour underneath. Light shining past a body's edge toward the
 * eye glances off it, so dark steel and black leather catch it too, not only pale cloth and skin: with all of the
 * line taken from the painted colour, the warrior's dark plate showed none.
 */
export interface BackLight { strength: number; power: number; wrap: number; lift: number; }
export const BACK_LIGHT: BackLight = { strength: 1.4, power: 2.5, wrap: 0.3, lift: 0.3 };

/** The sun's light from behind as the eye sees the body, on edges that face it: once the sun's shadow is known. */
const BACK = /* glsl */ `
#if UNROLLED_LOOP_INDEX == 0
{
	vec3 eyeward = oathSafeNorm( geometryViewDir, vec3( 0.0, 0.0, 1.0 ) );
	vec3 shape = oathSafeNorm( backNormal, vec3( 0.0, 0.0, 1.0 ) );
	float edge = pow( max( 1.0 - saturate( dot( shape, eyeward ) ), 0.0 ), max( backLight.y, 0.01 ) );
	float behind = saturate( - dot( eyeward, directLight.direction ) );
	float facing = saturate( ( dot( shape, directLight.direction ) + backLight.z ) / ( 1.0 + backLight.z ) );
	vec3 tint = mix( material.diffuseColor, vec3( 1.0 ), backLight.w );
	reflectedLight.directDiffuse += directLight.color * tint * edge * behind * facing * backLight.x;
}
#endif
`;

const CALL = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';

/** Three's own lights code with the sun's back light added after the first directional light, the sun. */
const lightsWithBack = (): string => {
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  const start = chunk.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
  const at = start < 0 ? -1 : chunk.indexOf(CALL, start);
  if (at < 0) return chunk;
  const end = at + CALL.length;
  return `${chunk.slice(0, end)}\n${BACK}${chunk.slice(end)}`;
};

/** The shared strength, power, wrap and lift, as the shader reads them. */
const backLight = { value: new THREE.Vector4(BACK_LIGHT.strength, BACK_LIGHT.power, BACK_LIGHT.wrap, BACK_LIGHT.lift) };

/** Sets the back light on every hero (strength 0 for none), for the look's settings and for pictures. */
export const setBackLight = (to: Partial<BackLight>): void => {
  const v = backLight.value;
  v.set(to.strength ?? v.x, to.power ?? v.y, to.wrap ?? v.z, to.lift ?? v.w);
};

/** Adds the sun's back light to a hero body's shader, in its `onBeforeCompile`. */
export const addBackLight = (shader: THREE.WebGLProgramParametersWithUniforms): void => {
  shader.uniforms.backLight = backLight;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform vec4 backLight;')
    .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nvec3 backNormal = normal;')
    .replace('#include <lights_fragment_begin>', lightsWithBack());
};
