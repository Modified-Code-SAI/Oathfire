import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Batcher } from './geo';
import { windowMaterial, windowPane } from './windows';

/** Builds a material's shader the way the renderer would, without a graphics card. */
const built = (mat: THREE.MeshStandardMaterial) => {
  const shader = {
    uniforms: {} as Record<string, THREE.IUniform>,
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.physical.fragmentShader,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
};

describe('windows with rooms behind them', () => {
  it('keeps where each corner is on its pane, and its room, through the batching of the world', () => {
    const scenery = new Batcher(1);
    scenery.add('glass', windowPane(0.8, 1.05, 0.25), [10, 2, -4], {}, [0, Math.PI / 2, 0]);
    const mesh = scenery.build({ glass: windowMaterial(1.6) }).children[0] as THREE.Mesh;
    const colour = mesh.geometry.getAttribute('color');
    const seen = new Set<string>();
    for (let i = 0; i < colour.count; i++) {
      // Two above nothing, plus or minus half the pane.
      seen.add(`${(colour.getX(i) - 2).toFixed(2)},${(colour.getY(i) - 2).toFixed(3)}`);
      expect(colour.getZ(i)).toBeCloseTo(0.25);
    }
    expect([...seen].sort()).toEqual(['-0.40,-0.525', '-0.40,0.525', '0.40,-0.525', '0.40,0.525']);
  });

  it('draws the room as the light of the pane, and keeps the glass its own colour', () => {
    const mat = windowMaterial(1.6);
    const shader = built(mat);
    const fragment = shader.fragmentShader;
    expect(fragment).not.toContain('#include <color_fragment>');
    expect(fragment).toContain('totalEmissiveRadiance += roomLook() * roomGlow * 0.5;');
    // The pane's corners are read after three has said they exist.
    expect(fragment.indexOf('vec3 roomLook()')).toBeGreaterThan(fragment.indexOf('#include <color_pars_fragment>'));
    expect(shader.vertexShader).toContain('vRoomNormal = normalize( mat3( modelMatrix ) * objectNormal );');
    expect(shader.uniforms.roomGlow!.value).toBe(1.6);
    expect(mat.vertexColors).toBe(true);
  });

  it('only uses pieces of shader three has', () => {
    const shader = built(windowMaterial(1));
    const chunks = THREE.ShaderChunk as Record<string, string>;
    for (const source of [shader.vertexShader, shader.fragmentShader]) {
      for (const [, name] of source.matchAll(/#include <(\w+)>/g)) expect(chunks[name!], name).toBeTypeOf('string');
    }
  });
});
