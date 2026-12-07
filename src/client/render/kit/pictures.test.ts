import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { edgeLit } from './pictures';

const basic = THREE.ShaderLib.basic;

describe('the Aegis seen through', () => {
  it('thins its shell where it faces the eye, after its picture is read, from the facing worked out per vertex', () => {
    const mat = edgeLit(new THREE.MeshBasicMaterial({ transparent: true }));
    const shader = { vertexShader: basic.vertexShader, fragmentShader: basic.fragmentShader, uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
    mat.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);
    const { vertexShader: vertex, fragmentShader: fragment } = shader;
    // Each anchor is there, so three's shaders have not moved under it.
    expect(vertex.indexOf('vDomeNormal = normalize(normalMatrix * normal)')).toBeGreaterThan(vertex.indexOf('#include <project_vertex>'));
    expect(vertex).toContain('varying vec3 vDomeView;');
    expect(fragment).toContain('varying vec3 vDomeNormal;');
    const thinned = fragment.indexOf('diffuseColor.a *= mix(0.22, 1.0');
    expect(thinned).toBeGreaterThan(fragment.indexOf('#include <map_fragment>'));
    expect(thinned).toBeGreaterThan(fragment.indexOf('#include <alphamap_fragment>'));
    expect(fragment.indexOf('#include <opaque_fragment>')).toBeGreaterThan(thinned);
    expect(mat.customProgramCacheKey()).toBe('aegis-edge');
  });
});
