import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { lightAtCorners, setGrassGlow } from './grassLight';

const chunks = THREE.ShaderChunk as Record<string, string>;
const standard = THREE.ShaderLib.standard;

/** A stock standard material's shaders, as three hands them over before it builds them. */
const program = (over: Record<string, unknown> = {}): THREE.WebGLProgramParametersWithUniforms =>
  ({
    vertexShader: standard.vertexShader,
    fragmentShader: standard.fragmentShader,
    uniforms: {},
    numDirLights: 1,
    numDirLightShadows: 1,
    numLightProbeGrids: 0,
    envMap: true,
    envMapPMREM: true,
    envMapMaxLod: 5,
    ...over,
  }) as unknown as THREE.WebGLProgramParametersWithUniforms;

/** Spells out every `#include` the way three does, so the whole shader can be read. */
const spelled = (source: string): string =>
  source.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (_, name: string) => {
    const chunk = chunks[name];
    if (chunk === undefined) throw new Error(`no chunk ${name}`);
    return spelled(chunk);
  });

describe('grass lit at the corners', () => {
  it('works out the sun and the sky at the corners and only the shadow and the flashes per dot', () => {
    const shader = program();
    lightAtCorners(shader);
    const vertex = spelled(shader.vertexShader);
    const fragment = spelled(shader.fragmentShader);
    // The sky picture's settings reach the corners, and the work there comes after the corner is placed.
    expect(vertex).toContain('#define ENVMAP_TYPE_PMREM\n#define ENVMAP_MAX_LOD 5.0');
    expect(vertex.indexOf('vGrassSkySpecular = grassSky.indirectSpecular * grassOpen;')).toBeGreaterThan(vertex.indexOf('mvPosition = modelViewMatrix'));
    for (const used of ['getIBLRadiance(', 'RE_Direct_Physical(', 'RE_IndirectSpecular_Physical(', 'getDirectionalLightInfo(', 'uniform sampler2D dfgLUT;']) expect(vertex).toContain(used);
    // Per dot: no sky picture, no shine table, no sun worked out, but its shadow and the flash lights are.
    expect(fragment).not.toContain('getIBLRadiance( geometryViewDir');
    expect(fragment).not.toContain('material.dfg = texture2D( dfgLUT');
    expect(fragment).not.toContain('getDirectionalLightInfo( directionalLight, directLight )');
    expect(fragment).toContain('material.dfg = vGrassDfg;');
    expect(fragment).toContain('grassSunShade = receiveShadow ? getShadow( directionalShadowMap[ 0 ]');
    expect(fragment).toContain('getPointLightInfo( pointLight, geometryPosition, directLight )');
    expect(fragment).toContain('if ( directLight.visible ) RE_Direct(');
    expect(fragment).toContain('reflectedLight.indirectSpecular += vGrassSkySpecular;');
    for (const name of ['vGrassDfg', 'vGrassSunDiffuse', 'vGrassSunSpecular', 'vGrassSkyDiffuse', 'vGrassSkySpecular']) {
      expect(vertex).toContain(`varying vec${name === 'vGrassDfg' ? 2 : 3} ${name};`);
      expect(fragment).toContain(name);
    }
  });

  it('lets grass glow with the sun behind it, by one setting every grass material reads', () => {
    const one = program();
    const two = program();
    lightAtCorners(one);
    lightAtCorners(two);
    expect(one.vertexShader).toContain('uniform vec2 grassGlow;');
    expect(one.vertexShader).toContain('dot( - geometryViewDir, directLight.direction )');
    const glow = (one.uniforms as Record<string, { value: THREE.Vector2 }>).grassGlow!;
    expect((two.uniforms as Record<string, unknown>).grassGlow).toBe(glow);
    setGrassGlow(1.4, 3);
    expect(glow.value.toArray()).toEqual([1.4, 3]);
    setGrassGlow(0, 4);
  });

  it('leaves the usual lighting where there is more than one sun or shadow', () => {
    for (const over of [{ numDirLights: 2 }, { numDirLightShadows: 2 }, { numLightProbeGrids: 1 }, { envMapPMREM: false }]) {
      const shader = program(over);
      lightAtCorners(shader);
      expect(shader.vertexShader).toBe(standard.vertexShader);
      expect(shader.fragmentShader).toBe(standard.fragmentShader);
    }
  });

  it('mirrors three where it copies it', () => {
    // The shadow look-up per dot is the one three makes for its first sun.
    expect(chunks.lights_fragment_begin).toContain(
      'getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] )',
    );
    // The sky is gathered and spent the way the corners do it.
    expect(chunks.lights_fragment_maps).toContain('iblIrradiance += getIBLIrradiance( geometryNormal );');
    expect(chunks.lights_fragment_maps).toContain('vec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );');
    expect(chunks.lights_fragment_end).toContain('RE_IndirectDiffuse( irradiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );');
    expect(chunks.lights_fragment_end).toContain('RE_IndirectSpecular( radiance, iblIrradiance, clearcoatRadiance, geometryPosition');
    // A standard material's surface as the corners set it up: plain shine, no metal, the least roughness.
    expect(chunks.lights_physical_fragment).toContain('material.specularColor = vec3( 0.04 );');
    expect(chunks.lights_physical_fragment).toContain('material.roughness = max( roughnessFactor, 0.045 );');
    expect(chunks.lights_physical_fragment).toContain('material.diffuseContribution = diffuseColor.rgb * ( 1.0 - metalnessFactor );');
  });
});
