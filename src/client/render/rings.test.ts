import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Band, lightColumn } from './rings';

/** Builds a material's shader the way the renderer would, without a graphics card. */
const built = (mat: THREE.Material, lib: 'basic') => {
  const shader = {
    uniforms: {} as Record<string, THREE.IUniform>,
    vertexShader: THREE.ShaderLib[lib].vertexShader,
    fragmentShader: THREE.ShaderLib[lib].fragmentShader,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
};

describe('the column of light over an objective', () => {
  it('gathers out of the air over its first metres and fades as it rises', () => {
    const { mesh } = lightColumn();
    const pos = mesh.geometry.getAttribute('position'), col = mesh.geometry.getAttribute('color');
    const at = (y: number): number => {
      for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getY(i) - y) < 1e-4) return col.getX(i);
      throw new Error(`no ring of corners at ${y}`);
    };
    expect(at(0)).toBe(0);
    expect(at(3)).toBeGreaterThan(0.6);
    expect(at(3)).toBeGreaterThan(at(1));
    expect(at(3)).toBeGreaterThan(at(13));
    expect(at(26)).toBe(0);
  });

  it('is brightest down its middle and soft at its sides, with light drifting up it', () => {
    const { mesh, material } = lightColumn();
    const shader = built(material, 'basic');
    expect(shader.vertexShader).toContain('vColumnNormal = normalize( normalMatrix * normal );');
    expect(shader.fragmentShader).toContain('pow( max( 0.0, columnFacing ), mix( 1.6, 0.4, columnFar ) )');
    // Every column rises by the same clock, set as one is drawn.
    const other = built(lightColumn().material, 'basic');
    expect(other.uniforms.columnTime).toBe(shader.uniforms.columnTime);
    mesh.onBeforeRender({} as THREE.WebGLRenderer, new THREE.Scene(), new THREE.Camera(), mesh.geometry, material, null as unknown as THREE.Group);
    expect(shader.uniforms.columnTime!.value).toBeGreaterThan(0);
    // The team colour and its strength are still set on the material, as before.
    expect(material.opacity).toBe(0.16);
    expect(material.blending).toBe(THREE.AdditiveBlending);
  });

  it('only uses pieces of shader three has', () => {
    const shader = built(lightColumn().material, 'basic');
    const chunks = THREE.ShaderChunk as Record<string, string>;
    for (const source of [shader.vertexShader, shader.fragmentShader]) {
      for (const [, name] of source.matchAll(/#include <(\w+)>/g)) expect(chunks[name!], name).toBeTypeOf('string');
    }
  });
});

describe('the rings on the ground', () => {
  it('draws a ring as a line of light, soft at both edges and brightest down its middle', () => {
    const band = new Band(0.94, 1, 0.9);
    const at = band.mesh.geometry.getAttribute('bandAt');
    expect(at.count).toBe(band.mesh.geometry.getAttribute('position').count);
    expect([at.getX(0), at.getX(1), at.getY(0), at.getY(at.count - 1)]).toEqual([0, 1, 0, 1]);
    const shader = built(band.material, 'basic');
    expect(shader.vertexShader).toContain('vBandAt = bandAt;');
    expect(shader.fragmentShader).toContain('smoothstep( 0.0, 0.45, bandMiddle )');
    expect(band.material.customProgramCacheKey()).toBe('band-line');
    // Its colour and strength are still set on the material, as the modes do.
    expect(band.material.opacity).toBe(0.9);
  });

  it('draws the wash inside a ring as light gathering toward the rim', () => {
    const wash = new Band(0, 0.955, 0.1);
    const shader = built(wash.material, 'basic');
    expect(shader.fragmentShader).toContain('pow( vBandAt.x, 6.0 )');
    expect(wash.material.customProgramCacheKey()).toBe('band-wash');
  });

  it('moves the rings and the columns by one clock', () => {
    const band = built(new Band(0.86, 0.93, 0.95).material, 'basic');
    const column = built(lightColumn().material, 'basic');
    expect(band.uniforms.ringTime).toBe(column.uniforms.columnTime);
  });
});
