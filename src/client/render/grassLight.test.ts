import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_MOOD } from './mood';
import { lightAtCorners, setGrassGlow, setGrassShadeLift } from './grassLight';
import { realGround, realMaterial } from './real';

// The materials ask for their pictures as they are made; here there is no page to load them into.
vi.stubGlobal('document', { createElementNS: () => ({ addEventListener: () => {}, removeEventListener: () => {}, style: {} }) });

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

  it('lets more of the sky through the blades only where the sun is shadowed, by one setting every grass material reads', () => {
    const one = program();
    const two = program();
    lightAtCorners(one);
    lightAtCorners(two);
    const fragment = spelled(one.fragmentShader);
    expect(fragment).toContain('uniform float grassShadeLift;');
    // Worked out after the sun's shadow is looked up, from it, and spent on the sky's light alone.
    const shaded = fragment.indexOf('grassShaded = 1.0 - grassSunShade;');
    expect(shaded).toBeGreaterThan(fragment.indexOf('grassSunShade = receiveShadow ?'));
    expect(fragment).toContain('vGrassSkyDiffuse * ( 1.0 + grassShadeLift * grassShaded )');
    const lift = (one.uniforms as Record<string, { value: number }>).grassShadeLift!;
    expect((two.uniforms as Record<string, unknown>).grassShadeLift).toBe(lift);
    setGrassShadeLift(1);
    expect(lift.value).toBe(1);
    setGrassShadeLift(0);
    // Golden Hour has it, and not so much that shade is as bright as sun.
    expect(DEFAULT_MOOD.realm.shadeGrass).toBeGreaterThan(0);
    expect(DEFAULT_MOOD.realm.shadeGrass).toBeLessThanOrEqual(3);
  });

  it('gives the open ground and turf under the grass the same lift in shade, and not paving or walls', () => {
    const made = (mat: THREE.Material): THREE.WebGLProgramParametersWithUniforms => {
      const shader = program();
      mat.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);
      return shader;
    };
    const ground = made(realGround({ field: { set: 'forrest_ground_01', size: 3.2 }, path: { set: 'cobblestone_floor_04', size: 2 }, fringe: { set: 'grass_path_2', size: 2.4 }, segments: [new THREE.Vector4(0, 0, 1, 1)], widths: [2] }));
    const turf = made(realMaterial({ set: 'forrest_ground_01', size: 3.2, lawn: true }));
    const wall = made(realMaterial({ set: 'sandstone_blocks_05', size: 3 }));
    const lifted = (share: string): string => `reflectedLight.indirectDiffuse *= 1.0 + grassShadeLift * ( 1.0 - realSunLit ) * ( ${share} );`;
    const groundLines = spelled(ground.fragmentShader);
    expect(groundLines).toContain(lifted('1.0 - gRealPath'));
    expect(spelled(turf.fragmentShader)).toContain(lifted('1.0'));
    expect(wall.fragmentShader).not.toContain('grassShadeLift');
    // The sun's shadow is kept as it is worked out, before the sky's light is lifted by it, and still dims the sun.
    const kept = groundLines.indexOf('realSunLit = ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ]');
    expect(kept).toBeGreaterThan(groundLines.indexOf('float realSunLit = 1.0;'));
    expect(groundLines.indexOf('directLight.color *= realSunLit;')).toBeGreaterThan(kept);
    expect(groundLines.indexOf(lifted('1.0 - gRealPath'))).toBeGreaterThan(kept);
    expect((ground.uniforms as Record<string, unknown>).grassShadeLift).toBe((turf.uniforms as Record<string, unknown>).grassShadeLift);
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
