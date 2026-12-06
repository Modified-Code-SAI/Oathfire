import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LEAVES_GREEN, LEAVES_TURNED, type LeafTree, makeLeaves } from './leaves';
import { DEFAULT_MOOD } from './mood';
import { realGlobals } from './real';

const sun = (): THREE.DirectionalLight => new THREE.DirectionalLight(0xffd9a8, 3);
const way = new THREE.Vector3(-0.44, 0.72, 0.5);
const sky = new THREE.Color(0.3, 0.38, 0.5);
const tree = (x: number, turned: boolean): LeafTree => ({ centre: new THREE.Vector3(x, 7, 2), radii: new THREE.Vector3(3, 2.5, 3), ground: 0.5, turned });
const trees = [tree(0, true), tree(10, false), tree(20, true)];
const total = 2 * LEAVES_TURNED + LEAVES_GREEN;

describe('leaves falling from the trees', () => {
  it('is one mesh of leaves, far more from a tree that has turned, each starting at its crown', () => {
    const { mesh } = makeLeaves(trees, sun(), way, sky, 1);
    const geo = mesh.geometry;
    expect(geo.getAttribute('position').count).toBe(total * 4);
    const crown = geo.getAttribute('crown');
    expect([crown.getX(0), crown.getY(0), crown.getZ(0), crown.getW(0)]).toEqual([3, 2.5, 3, 0.5]);
    const pos = geo.getAttribute('position');
    const fromGreen = Array.from({ length: total }, (_, n) => pos.getX(n * 4)).filter((x) => x === 10).length;
    expect(fromGreen).toBe(LEAVES_GREEN);
    expect(mesh.frustumCulled).toBe(false);
    expect(mesh.name).toBe('leaves');
  });

  it('draws a share of every tree, not all of some trees, and fewer on lower quality', () => {
    const leaves = makeLeaves(trees, sun(), way, sky, 0.5);
    const pos = leaves.mesh.geometry.getAttribute('position');
    const drawn = leaves.mesh.geometry.drawRange.count / 6;
    const from = (x: number): number => Array.from({ length: drawn }, (_, n) => pos.getX(n * 4)).filter((v) => v === x).length;
    expect(from(0)).toBe(LEAVES_TURNED / 2);
    expect(from(20)).toBe(LEAVES_TURNED / 2);
    expect(from(10)).toBe(LEAVES_GREEN / 2);
    leaves.thin(0.5);
    expect(leaves.mesh.geometry.drawRange.count / 6).toBeLessThan(drawn);
    leaves.thin(0);
    expect(leaves.mesh.visible).toBe(false);
  });

  it('is see-through at its edges, writes no depth, reads the sun shadow and wears the haze', () => {
    const { mesh, material } = makeLeaves(trees, sun(), way, sky, 0.5);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.side).toBe(THREE.DoubleSide);
    expect(material.lights).toBe(true);
    expect(material.fog).toBe(true);
    expect(mesh.receiveShadow).toBe(true);
    expect(mesh.castShadow).toBe(false);
    expect(material.fragmentShader).toContain('getShadowMask()');
    expect(material.uniforms.directionalShadowMatrix).toBeDefined();
    expect(material.uniforms.hazeGlow).toBeDefined();
  });

  it('only uses pieces of shader three has, and no word GLSL keeps for itself', () => {
    const { material } = makeLeaves(trees, sun(), way, sky, 0.5);
    const chunks = THREE.ShaderChunk as Record<string, string>;
    for (const source of [material.vertexShader, material.fragmentShader]) {
      for (const [, name] of source.matchAll(/#include <(\w+)>/g)) expect(chunks[name!], name).toBeTypeOf('string');
      expect(source).not.toMatch(/\b(?:float|vec3|vec2) (?:out|in|half|input|output|filter|sample)\b/);
    }
  });

  it('is lit by the sun as a white wall is, and by the sky', () => {
    const light = sun();
    const { material } = makeLeaves(trees, light, way, sky, 0.5);
    const expected = light.color.clone().multiplyScalar(light.intensity / Math.PI);
    expect((material.uniforms.leafLight!.value as THREE.Color).equals(expected)).toBe(true);
    expect((material.uniforms.leafSky!.value as THREE.Color).equals(sky)).toBe(true);
    expect((material.uniforms.leafSun!.value as THREE.Vector3).length()).toBeCloseTo(1, 6);
  });

  it('moves on the clock every leaf and cloth reads, with no work per leaf each frame', () => {
    const { material, mesh } = makeLeaves(trees, sun(), way, sky, 0.5);
    expect(material.uniforms.leafTime).toBe(realGlobals.time);
    expect((mesh.geometry.getAttribute('seed') as THREE.BufferAttribute).usage).toBe(THREE.StaticDrawUsage);
  });

  it('gives the same leaves every time, so pictures can be compared', () => {
    const a = makeLeaves(trees, sun(), way, sky, 0.5).mesh.geometry.getAttribute('seed').array;
    const b = makeLeaves(trees, sun(), way, sky, 0.5).mesh.geometry.getAttribute('seed').array;
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it('is in the Golden Hour look', () => {
    expect(DEFAULT_MOOD.realm.leaves).toBeGreaterThan(0);
  });
});
