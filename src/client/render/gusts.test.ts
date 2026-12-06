import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_MOOD } from './mood';
import { GUST, grassMaterial, leafMaterial, realGlobals, wrappedMaterial } from './real';

const standard = THREE.ShaderLib.standard;

// The materials ask for their pictures as they are made; here there is no page to load them into.
vi.stubGlobal('document', { createElementNS: () => ({ addEventListener: () => {}, removeEventListener: () => {}, style: {} }) });

const compile = (mat: THREE.Material): THREE.WebGLProgramParametersWithUniforms => {
  const shader = { vertexShader: standard.vertexShader, fragmentShader: standard.fragmentShader, uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);
  return shader;
};

const uniform = (shader: THREE.WebGLProgramParametersWithUniforms, name: string): THREE.IUniform =>
  (shader.uniforms as Record<string, THREE.IUniform>)[name]!;

describe('gusts of wind over the map', () => {
  it('blow the way the far clouds drift, and roll across the map at a walking pace or faster', () => {
    const clouds = new THREE.Vector2(4.2, 1.6).normalize();
    expect(GUST.way.x).toBeCloseTo(clouds.x, 6);
    expect(GUST.way.y).toBeCloseTo(clouds.y, 6);
    expect(GUST.speed).toBeGreaterThan(2);
    expect(GUST.speed).toBeLessThan(10);
    // A gust is a patch wider across the wind than along it.
    expect(GUST.across).toBeGreaterThan(GUST.along);
  });

  it('flatten grass downwind and lighten it where they pass', () => {
    const shader = compile(grassMaterial('grass/tuft.webp', 2.4));
    expect(shader.vertexShader).toContain('float realGustAt(vec2 p, float t)');
    expect(shader.vertexShader).toContain('inverse(swayFrame)');
    expect(shader.vertexShader).toContain('vRealGust = gust');
    expect(shader.fragmentShader).toContain('varying float vRealGust;');
    const sheen = shader.fragmentShader.indexOf('diffuseColor.rgb *= 1.0 + vRealGust');
    expect(sheen).toBeGreaterThan(shader.fragmentShader.indexOf('#include <map_fragment>'));
    const bend = uniform(shader, 'realGustBend').value as THREE.Vector2;
    expect(bend.y).toBeGreaterThan(0);
  });

  it('stir leaves harder without bending crowns over, and stir cloth', () => {
    const leaves = compile(leafMaterial('leaves/green.webp', 0.5));
    const leafBend = uniform(leaves, 'realGustBend').value as THREE.Vector2;
    expect(leafBend.x).toBeGreaterThan(0);
    expect(leafBend.y).toBe(0);
    expect(leaves.fragmentShader).not.toContain('vRealGust');
    const cloth = compile(wrappedMaterial({ set: 'rough_linen', sway: 0.5, swayPivot: 4.3 }));
    expect((uniform(cloth, 'realGustBend').value as THREE.Vector2).x).toBeGreaterThan(0);
  });

  it('are one setting every swaying thing reads, and the steady breeze alone when it is 0', () => {
    const grass = compile(grassMaterial('grass/tuft.webp', 2.4));
    const leaves = compile(leafMaterial('leaves/green.webp', 0.5));
    expect(uniform(grass, 'realGust')).toBe(realGlobals.gust);
    expect(uniform(leaves, 'realGust')).toBe(realGlobals.gust);
    expect(grass.vertexShader).toContain('float gust = realGust > 0.0 ?');
  });

  it('only use pieces of shader three has, and no word GLSL keeps for itself', () => {
    const chunks = THREE.ShaderChunk as Record<string, string>;
    const shader = compile(grassMaterial('grass/tuft.webp', 2.4, true));
    for (const source of [shader.vertexShader, shader.fragmentShader]) {
      for (const [, name] of source.matchAll(/#include <(\w+)>/g)) expect(chunks[name!], name).toBeTypeOf('string');
      expect(source).not.toMatch(/\b(?:float|vec3|vec2|vec4|mat3) (?:out|in|half|input|output|filter|sample)\b/);
    }
  });

  it('are in the Golden Hour look', () => {
    expect(DEFAULT_MOOD.realm.gusts).toBeGreaterThan(0);
    expect(DEFAULT_MOOD.realm.gusts).toBeLessThanOrEqual(1);
  });
});
