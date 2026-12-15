// Guards Three's shared standard/physical PBR shader chunks against NaN and HalfFloat (RGBA16F) overflow.
//
// In third-person views, the local player's 20k-vertex PBR hero body, cloth-deformed cape/skirt, and held
// weapon fill the near camera frustum and feed directly into the HalfFloat scene target and multi-mip
// separable bloom pass (`Glow`). Without these guards:
//   1. Derivative tangent frames (`getTangentFrame` on meshes without vertex tangents) can hit IEEE-754
//      subnormal `det` (`0 < det < 1.175e-38`) on degenerate-UV or cloth-folded grazing triangles, where
//      `det == 0.0` is false while hardware `inversesqrt(det)` overflows to `+Infinity`, producing `NaN`.
//   2. Lossy WebP normal maps contain texels with `Z <= 0` (`B <= 128`); combined with degenerate/folded
//      tangent frames (`tbn * mapN == vec3(0.0)`), `normalize(tbn * mapN)` evaluates `0 / 0 = NaN`.
//   3. Zero-crossing interpolated `vNormal` or opposing `lightDir + viewDir` evaluates `normalize(0) = NaN`.
//   4. Near-zero ORM roughness (`0.045` floor in Three 0.187) produces GGX specular spikes `> 65504`,
//      overflowing `HalfFloatType` (`RGBA16F`) to `+Infinity`, which separable bloom spreads into large
//      squares that tone mapping (`Inf / Inf = NaN`) clamps to solid pitch-black (`rgb(0, 0, 0)`).

import * as THREE from 'three';

const SAFE_HELPER = /* glsl */ `
vec3 oathSafeNorm( const in vec3 v, const in vec3 fallback ) {
	float l2 = dot( v, v );
	return l2 > 1e-12 ? v * inversesqrt( l2 ) : fallback;
}`;

/** Maximum finite HDR radiance per lighting lobe, safely below HalfFloatType's 65504 ceiling. */
export const MAX_HDR_RADIANCE = 16384.0;

/** Minimum PBR perceptual roughness floor so grazing GGX specular peaks cannot overflow RGBA16F. */
export const MIN_PBR_ROUGHNESS = 0.085;

const replaceExact = (chunkName: string, source: string, target: string, replacement: string, all = false): string => {
  if (!source.includes(target)) {
    throw new Error(`three has changed ${chunkName}; see safeShading.ts`);
  }
  return all ? source.split(target).join(replacement) : source.replace(target, () => replacement);
};

const chunks = THREE.ShaderChunk as Record<string, string>;

if (!chunks.common!.includes('oathSafeNorm')) {
  chunks.common = `${chunks.common!}\n${SAFE_HELPER}`;

  // 1. Safe interpolated & flat-shaded normal normalization.
  let normalBegin = chunks.normal_fragment_begin!;
  normalBegin = replaceExact(
    'normal_fragment_begin',
    normalBegin,
    'vec3 normal = normalize( cross( fdx, fdy ) );',
    'vec3 normal = oathSafeNorm( cross( fdx, fdy ), vec3( 0.0, 0.0, 1.0 ) );',
  );
  normalBegin = replaceExact(
    'normal_fragment_begin',
    normalBegin,
    'vec3 normal = normalize( vNormal );',
    'vec3 normal = oathSafeNorm( vNormal, vec3( 0.0, 0.0, 1.0 ) );',
  );
  chunks.normal_fragment_begin = normalBegin;

  // 2. Subnormal-safe determinant threshold in derivative tangent frames (`getTangentFrame`).
  chunks.normalmap_pars_fragment = replaceExact(
    'normalmap_pars_fragment',
    chunks.normalmap_pars_fragment!,
    'float scale = ( det == 0.0 ) ? 0.0 : inversesqrt( det );',
    'float scale = ( det > 1e-12 ) ? inversesqrt( det ) : 0.0;',
  );

  // 3. Clamp lossy WebP tangent-space normal Z into valid hemisphere and guard `tbn * mapN` normalization.
  chunks.normal_fragment_maps = replaceExact(
    'normal_fragment_maps',
    chunks.normal_fragment_maps!,
    'normal = normalize( tbn * mapN );',
    'mapN.z = max( mapN.z, 0.05 );\n\tnormal = oathSafeNorm( tbn * mapN, nonPerturbedNormal );',
  );

  // 4. Raise PBR roughness floor slightly above 0.045 so grazing GGX specular stays well inside HalfFloat range.
  chunks.lights_physical_fragment = replaceExact(
    'lights_physical_fragment',
    chunks.lights_physical_fragment!,
    'material.roughness = min( material.roughness, 1.0 );',
    `material.roughness = min( material.roughness, 1.0 );\nmaterial.roughness = max( material.roughness, ${MIN_PBR_ROUGHNESS} );`,
  );

  // 5. Guard opposing `lightDir + viewDir` half-vector normalizations in GGX / Sheen / physical lighting.
  let physPars = chunks.lights_physical_pars_fragment!;
  physPars = replaceExact(
    'lights_physical_pars_fragment',
    physPars,
    'vec3 halfDir = normalize( lightDir + viewDir );',
    'vec3 halfDir = oathSafeNorm( lightDir + viewDir, normal );',
    true,
  );
  physPars = replaceExact(
    'lights_physical_pars_fragment',
    physPars,
    'vec3 halfDir = normalize( directLight.direction + geometryViewDir );',
    'vec3 halfDir = oathSafeNorm( directLight.direction + geometryViewDir, geometryNormal );',
  );
  chunks.lights_physical_pars_fragment = physPars;

  // 6. Clamp accumulated lighting lobes to finite non-negative HDR range before HalfFloat target write.
  const cap = `vec3( ${MAX_HDR_RADIANCE.toFixed(1)} )`;
  chunks.lights_fragment_end = `${chunks.lights_fragment_end!}
reflectedLight.directDiffuse = clamp( reflectedLight.directDiffuse, vec3( 0.0 ), ${cap} );
reflectedLight.directSpecular = clamp( reflectedLight.directSpecular, vec3( 0.0 ), ${cap} );
reflectedLight.indirectDiffuse = clamp( reflectedLight.indirectDiffuse, vec3( 0.0 ), ${cap} );
reflectedLight.indirectSpecular = clamp( reflectedLight.indirectSpecular, vec3( 0.0 ), ${cap} );`;
}
