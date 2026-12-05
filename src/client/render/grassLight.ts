// Every tuft of grass faces straight up, so the sun and the sky fall on each blade alike, and the only thing
// that changes the light a blade gives back is the angle it is seen from. Three still works all of that out
// again for every dot of every blade, including blades that a nearer one then covers. This works it out at
// the corners of each tuft's cards instead and lets the card blend it across, which on cards this small gives
// the same light. What does change from dot to dot is still done for each dot: the blade's own colour, the
// sun's shadow, and the light of a spell flash.

import * as THREE from 'three';
// The flash lights' own saving is kept for grass too, so it has to be in the shared lines first.
import './darkLights';
import { SHADE_PARS, shadeUniforms } from './worldShade';

const chunks = THREE.ShaderChunk as Record<string, string>;

const changed = (): Error => new Error('three has changed how lights are drawn; see grassLight.ts');

// The ground under the grass has to know whether the sun reaches it, to take the same light through the blades
// (see `liftLawn`). The shared lines keep how much of the sun the first sun's shadow lets through, which they
// already work out, in a name of their own; every other material leaves it unread.
const SUN_SHADOW = 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';
{
  const shared = chunks.lights_fragment_begin!;
  if (!shared.includes(SUN_SHADOW)) throw changed();
  chunks.lights_fragment_begin =
    'float realSunLit = 1.0;\n' + shared.replace(SUN_SHADOW, () => SUN_SHADOW.replace('directLight.color *=', 'realSunLit =') + '\n\t\tdirectLight.color *= realSunLit;');
}

/** Puts `put` in place of `old`, which must be there. */
const swap = (source: string, old: string, put: string): string => {
  const at = source.indexOf(old);
  if (at < 0) throw changed();
  return source.slice(0, at) + put + source.slice(at + old.length);
};

/** Puts `put` in place of everything from `from` up to `to` (or the end), which must both be there. */
const cut = (source: string, from: string, to: string | null, put: string): string => {
  const start = source.indexOf(from);
  const end = to === null ? source.length : source.indexOf(to, start);
  if (start < 0 || end < 0) throw changed();
  return source.slice(0, start) + put + source.slice(end);
};

const VARYINGS = /* glsl */ `
varying vec2 vGrassDfg;
varying vec3 vGrassSunDiffuse;
varying vec3 vGrassSunSpecular;
varying vec3 vGrassSkyDiffuse;
varying vec3 vGrassSkySpecular;
`;

// Only the sun's shadow is looked up here; its light was worked out at the corners.
const SUN_HERE = /* glsl */ `
#if ( NUM_DIR_LIGHTS > 0 )

	float grassSunShade = 1.0;

	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0

		DirectionalLightShadow grassSunShadow = directionalLightShadows[ 0 ];
		grassSunShade = receiveShadow ? getShadow( directionalShadowMap[ 0 ], grassSunShadow.shadowMapSize, grassSunShadow.shadowIntensity, grassSunShadow.shadowBias, grassSunShadow.shadowRadius, vDirectionalShadowCoord[ 0 ] ) : 1.0;

	#endif

	reflectedLight.directDiffuse += material.diffuseContribution * vGrassSunDiffuse * grassSunShade;
	reflectedLight.directSpecular += vGrassSunSpecular * grassSunShade;

#endif

`;

// Thin blades let the sky's light through as well as giving it back, so out of the sun a lawn is a cool green
// and not the near black that its own dark colour would make it. In the sun this is lost in the sun's light,
// so it is only added where the sun's shadow falls, which leaves sunlit grass as it was.
const SKY_HERE = /* glsl */ `
float grassShaded = 0.0;
#if ( NUM_DIR_LIGHTS > 0 )
	grassShaded = 1.0 - grassSunShade;
#endif
reflectedLight.indirectDiffuse += material.diffuseContribution * vGrassSkyDiffuse * ( 1.0 + grassShadeLift * grassShaded );
reflectedLight.indirectSpecular += vGrassSkySpecular;
`;

/**
 * Three's own lighting lines with the sun and the sky taken out: the spell flashes are still lit for each
 * dot, with the shine table read at the corners. Built from the shared lines as the flash saving left them.
 */
const begin = (() => {
  const source = swap(chunks.lights_fragment_begin!, 'material.dfg = texture2D( dfgLUT, vec2( material.roughness, dotNVms ) ).rg;', 'material.dfg = vGrassDfg;');
  const sunless = cut(source, '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )', '#if ( NUM_RECT_AREA_LIGHTS > 0 )', SUN_HERE);
  // From here on it only gathers the sky's light, which is done at the corners.
  return cut(sunless, '#if defined( RE_IndirectDiffuse )', null, '');
})();

// The sun, the sky and their shine for a blade of plain white, seen from this corner. Everything here is in
// proportion to the blade's colour, which is laid on for each dot. Grass has no metal in it.
const AT_CORNERS = /* glsl */ `
{
	vec3 geometryPosition = mvPosition.xyz;
	vec3 geometryNormal = normalize( transformedNormal );
	vec3 geometryViewDir = ( isOrthographic ) ? vec3( 0.0, 0.0, 1.0 ) : normalize( - mvPosition.xyz );
	vec3 geometryClearcoatNormal = vec3( 0.0 );

	PhysicalMaterial material;
	material.diffuseColor = vec3( 1.0 );
	material.diffuseContribution = vec3( 1.0 );
	material.metalness = 0.0;
	material.roughness = min( max( roughness, 0.045 ), 1.0 );
	material.specularColor = vec3( 0.04 );
	material.specularColorBlended = vec3( 0.04 );
	material.specularF90 = 1.0;
	material.dfg = textureLod( dfgLUT, vec2( material.roughness, saturate( dot( geometryNormal, geometryViewDir ) ) ), 0.0 ).rg;
	material.multiScatteringCompensation = 1.0 + material.specularColorBlended * ( 1.0 / ( material.dfg.x + material.dfg.y ) - 1.0 );

	ReflectedLight grassSun = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	ReflectedLight grassSky = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );

	#if NUM_DIR_LIGHTS > 0

		IncidentLight directLight;
		getDirectionalLightInfo( directionalLights[ 0 ], directLight );
		RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, grassSun );

		// Light through the blades: looking toward a low sun, thin grass glows, most at the tips.
		float grassThrough = pow( saturate( dot( - geometryViewDir, directLight.direction ) ), grassGlow.y ) * uv.y;
		grassSun.directDiffuse += directLight.color * RECIPROCAL_PI * grassGlow.x * grassThrough;

	#endif

	vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );

	#if defined( USE_LIGHT_PROBES )

		irradiance += getLightProbeIrradiance( lightProbe, geometryNormal );

	#endif

	#if ( NUM_HEMI_LIGHTS > 0 )

		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) {

			irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );

		}
		#pragma unroll_loop_end

	#endif

	RE_IndirectDiffuse_Physical( irradiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, grassSky );

	vec3 iblIrradiance = vec3( 0.0 );
	vec3 radiance = vec3( 0.0 );

	#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )

		iblIrradiance = getIBLIrradiance( geometryNormal );
		radiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );

	#endif

	RE_IndirectSpecular_Physical( radiance, iblIrradiance, vec3( 0.0 ), geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, grassSky );

	// Less of the sky reaches grass at the foot of a wall or in a corner (see worldShade.ts).
	vec4 grassWorld = vec4( transformed, 1.0 );
	#ifdef USE_INSTANCING
		grassWorld = instanceMatrix * grassWorld;
	#endif
	float grassOpen = worldOpen( ( modelMatrix * grassWorld ).xyz, vec3( 0.0, 1.0, 0.0 ) );

	vGrassDfg = material.dfg;
	vGrassSunDiffuse = grassSun.directDiffuse;
	vGrassSunSpecular = grassSun.directSpecular;
	vGrassSkyDiffuse = grassSky.indirectDiffuse * grassOpen;
	vGrassSkySpecular = grassSky.indirectSpecular * grassOpen;
}
`;

/** How brightly grass glows with the sun behind it (1 is as bright as the sun from straight above), and how
 * narrowly around the sun it does. Every grass material reads this one setting. */
const glow = { value: new THREE.Vector2(0, 4) };

export const setGrassGlow = (strength: number, focus: number): void => {
  glow.value.set(strength, focus);
};

/** How much more of the sky's light a lawn in the sun's shadow gets for the light through its blades: 0 is
 * none, 1 is twice the sky light. Every grass material and the ground under it read this one setting. */
const lift = { value: 0 };

export const setGrassShadeLift = (more: number): void => {
  lift.value = more;
};

/**
 * Gives a stock standard material that is the ground of a lawn the same light through the blades as the grass
 * on it, where the sun's shadow falls: `share` is a line of shader that says how much of the surface is lawn
 * there, 0 to 1.
 */
export const liftLawn = (shader: THREE.WebGLProgramParametersWithUniforms, share: string): void => {
  if (!shader.fragmentShader.includes('#include <lights_fragment_end>')) throw changed();
  shader.uniforms.grassShadeLift = lift;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', () => '#include <common>\nuniform float grassShadeLift;')
    .replace(
      '#include <lights_fragment_end>',
      () => `#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= 1.0 + grassShadeLift * ( 1.0 - realSunLit ) * ( ${share} );`,
    );
};

type Program = THREE.WebGLProgramParametersWithUniforms & {
  numDirLights: number;
  numDirLightShadows: number;
  numLightProbeGrids?: number;
  envMap: boolean;
  envMapPMREM?: boolean;
  envMapMaxLod?: number | null;
};

/**
 * Lights a stock standard material the grass way: for a surface whose normal is the same everywhere (the
 * fragment code must set `normal` from `vNormal`) and which has no metal in it. Where the scene asks for more
 * than this handles (a second sun, a second shadow), the material is left lit the usual way.
 */
export const lightAtCorners = (shader: THREE.WebGLProgramParametersWithUniforms): void => {
  const p = shader as Program;
  if (p.numDirLights > 1 || p.numDirLightShadows > 1 || (p.numLightProbeGrids ?? 0) > 0) return;
  if (p.envMap && (!p.envMapPMREM || p.envMapMaxLod == null)) return;
  // The sky picture's settings, which three only gives the second half of the shader.
  const sky = p.envMap ? `#define ENVMAP_TYPE_PMREM\n#define ENVMAP_MAX_LOD ${p.envMapMaxLod}.0\n` : '';
  shader.uniforms.grassGlow = glow;
  shader.uniforms.grassShadeLift = lift;
  shadeUniforms(shader);
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      () =>
        '#include <common>\n' +
        sky +
        '#include <lights_pars_begin>\n#include <envmap_common_pars_fragment>\n#include <envmap_physical_pars_fragment>\n#include <lights_physical_pars_fragment>\nuniform float roughness;\nuniform vec2 grassGlow;\n' +
        SHADE_PARS +
        VARYINGS,
    )
    .replace('#include <fog_vertex>', () => AT_CORNERS + '#include <fog_vertex>');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', () => '#include <common>\nuniform float grassShadeLift;\n' + VARYINGS)
    .replace('#include <lights_fragment_begin>', () => begin)
    .replace('#include <lights_fragment_maps>', '')
    .replace('#include <lights_fragment_end>', () => SKY_HERE);
};
