import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MOOD } from './mood';
import { realGlobals } from './real';
import { SMOKE_PUFFS, makeSmoke } from './smoke';

const sun = (): THREE.DirectionalLight => new THREE.DirectionalLight(0xffd9a8, 3);
const way = new THREE.Vector3(-0.44, 0.72, 0.5);
const sky = new THREE.Color(0.3, 0.38, 0.5);
const tops = [new THREE.Vector3(10, 8, -4), new THREE.Vector3(-20, 9.5, 30)];

describe('smoke from the chimneys', () => {
  it('is one mesh of puffs, four corners each, rising from each chimney top', () => {
    const { mesh } = makeSmoke(tops, sun(), way, sky, 0.5);
    const geo = mesh.geometry;
    expect(geo.getAttribute('position').count).toBe(tops.length * SMOKE_PUFFS * 4);
    expect(geo.index!.count).toBe(tops.length * SMOKE_PUFFS * 6);
    // Every corner of the first chimney's puffs starts at its top; where each is drawn comes from the clock.
    const pos = geo.getAttribute('position');
    for (let v = 0; v < SMOKE_PUFFS * 4; v++) expect([pos.getX(v), pos.getY(v), pos.getZ(v)]).toEqual([10, 8, -4]);
    expect([pos.getX(SMOKE_PUFFS * 4), pos.getY(SMOKE_PUFFS * 4)]).toEqual([-20, 9.5]);
    expect(mesh.frustumCulled).toBe(false);
    expect(mesh.name).toBe('smoke');
  });

  it('spreads the puffs of a chimney through a life, so it gives off a steady line', () => {
    const { mesh } = makeSmoke([tops[0]!], sun(), way, sky, 0.5);
    const puff = mesh.geometry.getAttribute('puff');
    const phases = Array.from({ length: SMOKE_PUFFS }, (_, p) => puff.getX(p * 4)).sort((a, b) => a - b);
    for (const phase of phases) expect(phase).toBeGreaterThanOrEqual(0);
    for (const phase of phases) expect(phase).toBeLessThan(1);
    // No gap in the line much wider than one puff's share of a life.
    const gaps = phases.map((p, i) => (i ? p - phases[i - 1]! : p + 1 - phases[phases.length - 1]!));
    expect(Math.max(...gaps)).toBeLessThan(2 / SMOKE_PUFFS);
    // All four corners of a puff share its seed.
    expect(puff.getY(0)).toBe(puff.getY(3));
  });

  it('is see-through, writes no depth, wears the haze and throws no shadow', () => {
    const { mesh, material } = makeSmoke(tops, sun(), way, sky, 0.5);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.blending).toBe(THREE.NormalBlending);
    expect(material.fog).toBe(true);
    expect(material.uniforms.fogColor).toBeDefined();
    expect(material.uniforms.hazeSun).toBeDefined();
    expect(material.uniforms.hazeGlow).toBeDefined();
    expect(material.fragmentShader).toContain('#include <fog_fragment>');
    expect(mesh.castShadow).toBe(false);
  });

  it('only uses pieces of shader three has', () => {
    const { material } = makeSmoke(tops, sun(), way, sky, 0.5);
    const chunks = THREE.ShaderChunk as Record<string, string>;
    for (const source of [material.vertexShader, material.fragmentShader]) {
      for (const [, name] of source.matchAll(/#include <(\w+)>/g)) expect(chunks[name!], name).toBeTypeOf('string');
    }
  });

  it('is lit by the sun as a white wall is, and by the sky, and thins away close to the eye', () => {
    const light = sun();
    const { material } = makeSmoke(tops, light, way, sky, 0.5);
    const expected = light.color.clone().multiplyScalar(light.intensity / Math.PI);
    expect((material.uniforms.smokeLight!.value as THREE.Color).equals(expected)).toBe(true);
    expect((material.uniforms.smokeSky!.value as THREE.Color).equals(sky)).toBe(true);
    expect((material.uniforms.smokeSun!.value as THREE.Vector3).length()).toBeCloseTo(1, 6);
    expect(material.uniforms.smokeStrength!.value).toBe(0.5);
    expect(material.vertexShader).toContain('length( at - cameraPosition )');
  });

  it('moves on the clock every leaf and cloth reads, with no work per puff each frame', () => {
    const { material, mesh } = makeSmoke(tops, sun(), way, sky, 0.5);
    expect(material.uniforms.smokeTime).toBe(realGlobals.time);
    expect((mesh.geometry.getAttribute('puff') as THREE.BufferAttribute).usage).toBe(THREE.StaticDrawUsage);
  });

  it('gives the same smoke every time, so pictures can be compared, and nothing with no chimneys', () => {
    const a = makeSmoke(tops, sun(), way, sky, 0.5).mesh.geometry.getAttribute('puff').array;
    const b = makeSmoke(tops, sun(), way, sky, 0.5).mesh.geometry.getAttribute('puff').array;
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(makeSmoke([], sun(), way, sky, 0.5).mesh.visible).toBe(false);
  });

  it('is in the Golden Hour look', () => {
    expect(DEFAULT_MOOD.realm.smoke).toBeGreaterThan(0);
  });
});
