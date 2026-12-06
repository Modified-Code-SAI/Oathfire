import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { realGlobals, realMaterial, wrappedMaterial } from './real';
import { TIDE_HIGH, TIDE_LOW } from './weather';

// The materials ask for their pictures as they are made; here there is no page to load them into.
vi.stubGlobal('document', { createElementNS: () => ({ addEventListener: () => {}, removeEventListener: () => {}, style: {} }) });

const compile = (mat: THREE.Material): THREE.WebGLProgramParametersWithUniforms => {
  const standard = THREE.ShaderLib.standard;
  const shader = { vertexShader: standard.vertexShader, fragmentShader: standard.fragmentShader, uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);
  return shader;
};

const uniform = (shader: THREE.WebGLProgramParametersWithUniforms, name: string): THREE.IUniform =>
  (shader.uniforms as Record<string, THREE.IUniform>)[name]!;

describe('damp at the foot of walls', () => {
  it('climbs a stone wall from a third of a metre to a little over a metre', () => {
    expect(TIDE_LOW).toBeGreaterThan(0.2);
    expect(TIDE_HIGH).toBeLessThan(1.6);
    expect(TIDE_HIGH - TIDE_LOW).toBeGreaterThan(0.5);
  });

  it('is worked out from the heights the shade reads, before the crevice shadow, on a wall that asks for it', () => {
    const mat = realMaterial({ set: 'sandstone_blocks_05', size: 2.6, weather: 1 });
    const shader = compile(mat);
    const frag = shader.fragmentShader;
    // Its functions come after the shade's own settings, which they read.
    expect(frag.indexOf('uniform sampler2D worldShadeHigh;')).toBeGreaterThan(-1);
    expect(frag.indexOf('vec2 weatherMarks(')).toBeGreaterThan(frag.indexOf('uniform sampler2D worldShadeHigh;'));
    // The damp goes on the photographed colour, and the crevices are shaded after.
    const damp = frag.indexOf('weatherColour( diffuseColor.rgb, weatherMarks( vShadeAt, weatherNormal ), gRealArm.r');
    expect(damp).toBeGreaterThan(frag.indexOf('diffuseColor.rgb *= c * (1.0 + realDrift(vRealPos) * realBlotch);'));
    expect(damp).toBeLessThan(frag.indexOf('diffuseColor.rgb *= mix(1.0, gRealArm.r, 0.45);'));
    expect(frag).toContain('#define REAL_WEATHER');
    expect(uniform(shader, 'weatherStrength').value).toBe(1);
    expect(uniform(shader, 'weatherNoise')).toBe(realGlobals.noise);
    expect(mat.customProgramCacheKey()).toBe('real-W');
  });

  it('leaves the walls alone that do not ask for it', () => {
    const mat = realMaterial({ set: 'weathered_brown_planks', size: 1.9 });
    const shader = compile(mat);
    expect(shader.fragmentShader).not.toContain('#define REAL_WEATHER');
    expect(shader.fragmentShader).not.toContain('vec2 weatherMarks(');
    expect(mat.customProgramCacheKey()).toBe('real-');
  });

  it('is on round towers too, shaded in the joints of their picture', () => {
    const mat = wrappedMaterial({ set: 'sandstone_blocks_05', weather: 0.5 });
    const shader = compile(mat);
    const frag = shader.fragmentShader;
    expect(frag.indexOf('weatherMarks( vShadeAt, weatherNormal ), texture2D( aoMap, vAoMapUv ).r')).toBeGreaterThan(frag.indexOf('#include <color_fragment>'));
    expect(uniform(shader, 'weatherStrength').value).toBe(0.5);
    expect(mat.customProgramCacheKey()).toBe('wrapped-weather');
    expect(wrappedMaterial({ set: 'sandstone_blocks_05' }).customProgramCacheKey()).toBe('wrapped');
  });

  it('only uses pieces of shader three has', () => {
    const chunks = THREE.ShaderChunk as Record<string, string>;
    for (const mat of [realMaterial({ set: 'sandstone_blocks_05', size: 2.6, weather: 1 }), wrappedMaterial({ set: 'sandstone_blocks_05', weather: 1 })]) {
      const shader = compile(mat);
      for (const source of [shader.vertexShader, shader.fragmentShader]) {
        for (const [, name] of source.matchAll(/#include <(\w+)>/g)) expect(chunks[name!], name).toBeTypeOf('string');
      }
    }
  });
});
