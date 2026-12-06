import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { hazeAir, hazeShine, setHaze } from './haze';

describe('sunlit haze', () => {
  it('reaches every material that takes the haze, through one shared setting', () => {
    setHaze(new THREE.Vector3(0, 0, 2), new THREE.Color(0.5, 0.25, 0.1), 50);
    // A material copies its uniforms when it is first drawn; the haze must still follow later changes.
    const copy = THREE.UniformsUtils.clone(THREE.ShaderLib.physical.uniforms);
    setHaze(new THREE.Vector3(1, 0, 0), new THREE.Color(0.2, 0.2, 0.2), 80);
    expect(Array.from(copy.hazeSun!.value as Float32Array)).toEqual([1, 0, 0]);
    expect((copy.hazeGlow!.value as Float32Array)[0]).toBeCloseTo(0.2);
    expect((copy.hazeGlow!.value as Float32Array)[3]).toBeCloseTo(1 / 80);
    for (const lib of ['basic', 'lambert', 'phong', 'standard', 'toon', 'points', 'sprite'] as const) {
      expect(THREE.ShaderLib[lib]!.uniforms.hazeGlow, lib).toBeDefined();
    }
    setHaze(new THREE.Vector3(1, 0, 0), new THREE.Color(0, 0, 0), 80);
    expect(Array.from(copy.hazeGlow!.value as Float32Array).slice(0, 3)).toEqual([0, 0, 0]);
  });

  it('is put into the shader lines every material mixes its haze with', () => {
    expect(THREE.ShaderChunk.fog_fragment).toContain('hazeGlow');
    expect(THREE.ShaderChunk.fog_vertex).toContain('vHazeRay');
    expect(THREE.ShaderChunk.fog_pars_fragment).toContain('float hazeShine');
  });

  it('glows toward the sun only, and builds up with distance', () => {
    expect(hazeShine(-0.5)).toBe(0);
    expect(hazeShine(0)).toBe(0);
    expect(hazeShine(1)).toBeCloseTo(1);
    expect(hazeShine(0.9)).toBeGreaterThan(hazeShine(0.6));
    setHaze(new THREE.Vector3(0, 1, 0), new THREE.Color(1, 1, 1), 90);
    expect(hazeAir(0)).toBe(0);
    expect(hazeAir(90)).toBeCloseTo(1 - Math.exp(-1));
    expect(hazeAir(400)).toBeGreaterThan(0.98);
    setHaze(new THREE.Vector3(0, 1, 0), new THREE.Color(0, 0, 0), 90);
  });
});
