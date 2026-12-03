import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { driftWater, waterMaterial } from './water';

const standard = THREE.ShaderLib.standard;

const compile = (mat: THREE.Material): THREE.WebGLProgramParametersWithUniforms => {
  const shader = { vertexShader: standard.vertexShader, fragmentShader: standard.fragmentShader, uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);
  return shader;
};

const ripples = new THREE.Texture();

describe('the river', () => {
  it('tilts the surface by its own ripples after three has read the picture, and before the light is worked out', () => {
    const shader = compile(waterMaterial(ripples, { ripple: 0.6, calm: 40, blur: 0.08 }));
    const fragment = shader.fragmentShader;
    const maps = fragment.indexOf('#include <normal_fragment_maps>');
    const tilt = fragment.indexOf('normal = normalize( ( viewMatrix * vec4(');
    expect(maps).toBeGreaterThan(0);
    expect(tilt).toBeGreaterThan(maps);
    expect(fragment.indexOf('#include <lights_fragment_begin>')).toBeGreaterThan(tilt);
    // Two layers of the one picture, the second turned.
    expect(fragment).toContain('texture2D( normalMap, p * ');
    expect(fragment).toContain('texture2D( normalMap, vec2( p.y, - p.x ) * ');
    // Settled with distance from the eye.
    expect(fragment).toContain('/ ( 1.0 + far / waterShape.y )');
    expect(shader.vertexShader).toContain('vWaterAt = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
  });

  it('keeps its look on its own material and moves its ripples on with time', () => {
    const mat = waterMaterial(ripples, { ripple: 0.4, calm: 25, blur: 0.05 });
    const uniforms = compile(mat).uniforms as Record<string, { value: THREE.Vector2 | THREE.Vector4 }>;
    expect(uniforms.waterShape!.value.toArray()).toEqual([0.4, 25]);
    expect(mat.roughness).toBe(0.05);
    expect(mat.normalMap).toBe(ripples);
    expect(mat.customProgramCacheKey()).toBe('river');
    driftWater(mat, 0);
    expect(uniforms.waterDrift!.value.toArray()).toEqual([0, 0, -0, 0]);
    driftWater(mat, 100);
    const drift = uniforms.waterDrift!.value as THREE.Vector4;
    // The two layers drift different ways, so they never line up again.
    expect(drift.x * drift.w - drift.y * drift.z).not.toBeCloseTo(0, 3);
  });

  it('mirrors the sky round it until it is given its own picture', () => {
    const mat = waterMaterial(ripples, { ripple: 0.6, calm: 40, blur: 0.08 });
    expect(mat.envMap).toBeNull();
  });

  it('says so if three changes the shader it is built on', () => {
    const mat = waterMaterial(ripples, { ripple: 0.6, calm: 40, blur: 0.08 });
    const shader = { vertexShader: standard.vertexShader, fragmentShader: standard.fragmentShader.replace('#include <normal_fragment_maps>', ''), uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
    expect(() => mat.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer)).toThrow(/water\.ts/);
  });
});
