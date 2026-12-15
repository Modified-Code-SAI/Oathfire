import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BILLOW_FRAG, BILLOW_VERT } from './billow';
import { Particles } from './fx';
import { FinalShader, SAFE_HIGH_PASS_FRAG } from './renderer';
import { Skin } from './rig';
import { MAX_HDR_RADIANCE, MIN_PBR_ROUGHNESS } from './safeShading';
import { SunRays } from './sunRays';

describe('third-person PBR, particle, and bloom black-square guards', () => {
  it('patches shared Three.js PBR and normal-mapping chunks against NaN and HalfFloat overflow', () => {
    const chunks = THREE.ShaderChunk;

    expect(chunks.common).toContain('vec3 oathSafeNorm(');
    expect(chunks.common.split('vec3 oathSafeNorm(').length - 1).toBe(1);

    // Zero-crossing interpolated and flat-shaded normals cannot produce normalize(0) = NaN.
    expect(chunks.normal_fragment_begin).toContain('oathSafeNorm( vNormal, vec3( 0.0, 0.0, 1.0 ) )');
    expect(chunks.normal_fragment_begin).toContain('oathSafeNorm( cross( fdx, fdy ), vec3( 0.0, 0.0, 1.0 ) )');

    // Subnormal `det` on degenerate-UV or cloth-folded grazing triangles cannot overflow inversesqrt(det) to Inf/NaN.
    expect(chunks.normalmap_pars_fragment).toContain('float scale = ( det > 1e-12 ) ? inversesqrt( det ) : 0.0;');
    expect(chunks.normalmap_pars_fragment).not.toContain('( det == 0.0 )');

    // Lossy WebP tangent-space normal maps clamp Z > 0 and fall back to nonPerturbedNormal when tbn * mapN collapses.
    expect(chunks.normal_fragment_maps).toContain('mapN.z = max( mapN.z, 0.05 );');
    expect(chunks.normal_fragment_maps).toContain('normal = oathSafeNorm( tbn * mapN, nonPerturbedNormal );');

    // PBR roughness floor keeps grazing GGX specular peaks within HalfFloatType (< 65504) range.
    expect(chunks.lights_physical_fragment).toContain(`material.roughness = max( material.roughness, ${MIN_PBR_ROUGHNESS} );`);

    // Opposing lightDir + viewDir half-vectors never normalize vec3(0).
    expect(chunks.lights_physical_pars_fragment).not.toContain('normalize( lightDir + viewDir )');
    expect(chunks.lights_physical_pars_fragment).toContain('oathSafeNorm( lightDir + viewDir, normal )');
    expect(chunks.lights_physical_pars_fragment).toContain(
      'oathSafeNorm( directLight.direction + geometryViewDir, geometryNormal )',
    );

    // Accumulated HDR lighting lobes are bounded strictly below HalfFloatType's 65504 overflow ceiling.
    const cap = `vec3( ${MAX_HDR_RADIANCE.toFixed(1)} )`;
    expect(chunks.lights_fragment_end).toContain(`clamp( reflectedLight.directSpecular, vec3( 0.0 ), ${cap} )`);
    expect(chunks.lights_fragment_end).toContain(`clamp( reflectedLight.indirectSpecular, vec3( 0.0 ), ${cap} )`);
  });

  it('guards hero rim, painted relief, and backlight normalizations and non-negative pow bases', () => {
    const skin = new Skin();
    const mat = skin.wear(new THREE.MeshStandardMaterial({ map: new THREE.Texture() }));
    const shader = {
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
      uniforms: {},
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
    mat.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);

    expect(shader.fragmentShader).toContain('dot(vViewPosition, vViewPosition) > 1e-12');
    expect(shader.fragmentShader).toContain('float rimBase = max(1.0 - rimDot, 0.0);');
    expect(shader.fragmentShader).toContain('if ( abs( det ) > 1e-10 ) normal = normalize( abs( det ) * normal');
    expect(shader.fragmentShader).toContain('oathSafeNorm( geometryViewDir, vec3( 0.0, 0.0, 1.0 ) )');
    expect(shader.fragmentShader).toContain('oathSafeNorm( backNormal, vec3( 0.0, 0.0, 1.0 ) )');
  });

  it('fades billow and point particles smoothly near the lens when backing up and guards MSAA flame licks', () => {
    for (const look of ['smoke', 'flame', 'lick'] as const) {
      expect(BILLOW_VERT(look)).toContain('smoothstep(0.22, 0.85, -mv.z)');
    }
    const lick = BILLOW_FRAG('lick');
    expect(lick).toContain('float up = max(0.0, (q.y + 0.25) * 0.5);');
    expect(lick).toContain('if (!(a >= 0.004)) discard;');

    const dots = new Particles(4, false);
    expect(dots.material.vertexShader).toContain('smoothstep(0.18, 0.65, -mv.z)');
  });

  it('sanitizes non-finite HDR texels in bloom high-pass, sun rays, and final composite passes', () => {
    expect(SAFE_HIGH_PASS_FRAG).toContain('isnan(x)');
    expect(SAFE_HIGH_PASS_FRAG).toContain('isinf(x)');
    expect(SAFE_HIGH_PASS_FRAG).toContain('cleanBloomChannel');

    expect(FinalShader.fragmentShader).toContain('sanitizeHdr(texture2D(tDiffuse, sampleUv).rgb)');
    expect(FinalShader.fragmentShader).toContain('sanitizeHdr(texture2D(tGlow, sampleUv).rgb)');
    expect(FinalShader.fragmentShader).toContain('sanitizeHdr(texture2D(tRays, sampleUv).rgb)');

    const rays = new SunRays(320, 180);
    const openSky = rays.materials[0] as THREE.ShaderMaterial;
    expect(openSky.fragmentShader).toContain('isnan(a) || isinf(a)');
    rays.dispose();
  });
});
