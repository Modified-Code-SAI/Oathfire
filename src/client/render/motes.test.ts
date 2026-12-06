import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MOTE_COUNT, makeMotes } from './motes';
import { DEFAULT_MOOD } from './mood';
import { realGlobals } from './real';

const sun = (): THREE.DirectionalLight => new THREE.DirectionalLight(0xffd9a8, 3);
const way = new THREE.Vector3(-0.44, 0.72, 0.5);

describe('motes of dust in the sunbeams', () => {
  it('is one cloud of points, each with its own seed, that goes with the eye and is never culled', () => {
    const { points } = makeMotes(sun(), way, 0.3, 500);
    expect(points).toBeInstanceOf(THREE.Points);
    expect(points.geometry.getAttribute('seed').count).toBe(500);
    expect(points.geometry.getAttribute('seed').itemSize).toBe(4);
    expect(points.frustumCulled).toBe(false);
    expect(points.name).toBe('motes');
  });

  it('adds light, writes no depth, reads the sun shadow and throws none of its own', () => {
    const { points, material } = makeMotes(sun(), way, 0.3);
    expect(material.blending).toBe(THREE.AdditiveBlending);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.lights).toBe(true);
    expect(points.receiveShadow).toBe(true);
    expect(points.castShadow).toBe(false);
    expect(material.fragmentShader).toContain('getShadowMask()');
    expect(material.vertexShader).toContain('#include <shadowmap_vertex>');
    // The light uniforms three fills in are there, so the shadow can be read.
    expect(material.uniforms.directionalShadowMatrix).toBeDefined();
  });

  it('only uses pieces of shader three has', () => {
    const { material } = makeMotes(sun(), way, 0.3);
    const chunks = THREE.ShaderChunk as Record<string, string>;
    for (const source of [material.vertexShader, material.fragmentShader]) {
      for (const [, name] of source.matchAll(/#include <(\w+)>/g)) expect(chunks[name!], name).toBeTypeOf('string');
    }
  });

  it('is as bright as the sun on a white wall, times its strength, and lit far more toward the sun', () => {
    const light = sun();
    const { material } = makeMotes(light, way, 0.5);
    const expected = light.color.clone().multiplyScalar((light.intensity * 0.5) / Math.PI);
    expect((material.uniforms.moteColor!.value as THREE.Color).equals(expected)).toBe(true);
    expect((material.uniforms.moteSun!.value as THREE.Vector3).length()).toBeCloseTo(1, 6);
    expect(material.vertexShader).toContain('const float G = 0.62;');
  });

  it('moves on the clock every leaf and cloth reads, with no work per mote each frame', () => {
    const { material, points } = makeMotes(sun(), way, 0.3);
    expect(material.uniforms.moteTime).toBe(realGlobals.time);
    expect((points.geometry.getAttribute('seed') as THREE.BufferAttribute).usage).toBe(THREE.StaticDrawUsage);
    // Each mote keeps its place in the world and is taken round into the box about the eye.
    expect(material.vertexShader).toContain('fract( ( seed.xyz * BOX + drift - low ) / BOX ) * BOX');
  });

  it('draws fewer motes on lower quality', () => {
    const motes = makeMotes(sun(), way, 0.3);
    motes.thin(0.4);
    expect(motes.points.geometry.drawRange.count).toBe(Math.round(MOTE_COUNT * 0.4));
    motes.thin(1.5);
    expect(motes.points.geometry.drawRange.count).toBe(MOTE_COUNT);
  });

  it('gives the same motes every time, so pictures can be compared', () => {
    const a = makeMotes(sun(), way, 0.3, 50).points.geometry.getAttribute('seed').array;
    const b = makeMotes(sun(), way, 0.3, 50).points.geometry.getAttribute('seed').array;
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(Math.max(...a)).toBeLessThan(1);
    expect(Math.min(...a)).toBeGreaterThanOrEqual(0);
  });

  it('is in the Golden Hour look', () => {
    expect(DEFAULT_MOOD.realm.motes).toBeGreaterThan(0);
  });
});
