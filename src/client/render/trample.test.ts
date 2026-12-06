import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Unit } from '../../sim/types';
import { DEFAULT_MOOD } from './mood';
import { grassMaterial, leafMaterial, realGlobals } from './real';
import { FEET, SPRING_BACK, TRAIL_CELLS, TRAIL_SPAN, TRAMPLE_REACH, feet, gatherFeet, trailMaterials, trample } from './trample';

// The materials ask for their pictures as they are made; here there is no page to load them into.
vi.stubGlobal('document', { createElementNS: () => ({ addEventListener: () => {}, removeEventListener: () => {}, style: {} }) });

const standard = THREE.ShaderLib.standard;
const compile = (mat: THREE.Material): THREE.WebGLProgramParametersWithUniforms => {
  const shader = { vertexShader: standard.vertexShader, fragmentShader: standard.fragmentShader, uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);
  return shader;
};
const uniform = (shader: THREE.WebGLProgramParametersWithUniforms, name: string): THREE.IUniform =>
  (shader.uniforms as Record<string, THREE.IUniform>)[name]!;

const unit = (x: number, z: number, opts: Partial<Unit> = {}): Unit =>
  ({ pos: { x, y: 0, z }, prevPos: { x: x - 1, y: 0, z }, radius: 0.4, alive: true, removed: false, grounded: true, ...opts }) as Unit;
const eye = new THREE.Vector3(0, 1.7, 0);

/** Stands in for the renderer, noting which pictures are drawn into. */
const fakeRenderer = () => {
  let target: THREE.WebGLRenderTarget | null = null;
  const drawnInto: (THREE.WebGLRenderTarget | null)[] = [];
  const renderer = {
    getRenderTarget: () => target,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => {
      target = t;
    },
    render: () => drawnInto.push(target),
  } as unknown as THREE.WebGLRenderer;
  return { renderer, drawnInto, target: () => target };
};

afterEach(() => {
  realGlobals.push.value = 0;
});

describe('grass trodden down by whoever walks through it', () => {
  it('presses in the feet of the living on the ground, drawn between ticks, with the width of each body and the way it goes', () => {
    gatherFeet([unit(3, 2), unit(5, 5, { alive: false }), unit(-4, 1, { removed: true }), unit(6, 6, { grounded: false })], 0.25, eye);
    const [first, second, third, fourth] = feet;
    expect(first!.x).toBeCloseTo(2.25, 6);
    expect(first!.z).toBe(2);
    expect(first!.w).toBeCloseTo(0.4, 6);
    // The fallen, the gone and feet in the air press nothing.
    for (const f of [second, third, fourth]) expect(f!.w).toBe(0);
  });

  it('keeps only the nearest few when there are more than it can press in', () => {
    const crowd = Array.from({ length: FEET + 6 }, (_, i) => unit(40 - i * 2, 0));
    gatherFeet(crowd, 1, eye);
    expect(feet.every((f) => Math.abs(f.x) <= 40 - 6 * 2 + 1e-6)).toBe(true);
    expect(feet.every((f) => f.w > 0)).toBe(true);
  });

  it('draws the trodden ground again each frame, following the eye in whole squares, and only while the look has trampling', () => {
    const off = fakeRenderer();
    trample(off.renderer, [unit(1, 1)], 1, eye, 1 / 60);
    expect(off.drawnInto).toHaveLength(0);

    realGlobals.push.value = 0.5;
    const on = fakeRenderer();
    const at = new THREE.Vector3(10.1, 1.7, -3.3);
    trample(on.renderer, [unit(1, 1)], 1, at, 1 / 60);
    trample(on.renderer, [unit(1, 1)], 1, at, 1 / 60);
    // Two pictures drawn in turn, each into the one not being read, and the renderer left as it was.
    expect(on.drawnInto).toHaveLength(2);
    expect(on.drawnInto[0]).not.toBe(on.drawnInto[1]);
    expect(on.target()).toBeNull();
    expect(realGlobals.trail.value).toBe(on.drawnInto[1]!.texture);
    const cell = TRAIL_SPAN / TRAIL_CELLS;
    const middle = realGlobals.trailAt.value;
    expect(middle.x / cell).toBeCloseTo(Math.round(10.1 / cell), 6);
    expect(middle.y / cell).toBeCloseTo(Math.round(-3.3 / cell), 6);
    expect(middle.z).toBe(TRAIL_SPAN);
  });

  it('bends grass and wheat, and not leaves, from one shared picture of the trodden ground', () => {
    const grass = compile(grassMaterial('grass/tuft.webp', 2.4));
    const wheat = compile(grassMaterial('grass/wheat.webp', 2.4, true));
    const leaves = compile(leafMaterial('leaves/green.webp', 0.5));
    expect(uniform(grass, 'realPush')).toBe(realGlobals.push);
    expect(uniform(wheat, 'realPush')).toBe(realGlobals.push);
    expect(uniform(leaves, 'realPush').value).toBe(0);
    expect(uniform(grass, 'realTrail')).toBe(realGlobals.trail);
    expect(uniform(grass, 'realTrailAt')).toBe(realGlobals.trailAt);
    expect(grass.vertexShader).toContain('if (realPush > 0.0 && position.y > 0.0)');
    expect(grass.vertexShader).toContain('texture2D(realTrail, trailUv)');
    // Trodden blades show their paler sides.
    const sheen = grass.fragmentShader.indexOf('vRealTrod * ');
    expect(sheen).toBeGreaterThan(grass.fragmentShader.indexOf('#include <map_fragment>'));
  });

  it('reaches further and lies flat longer the stronger the look has it', () => {
    expect(TRAMPLE_REACH[1]).toBeGreaterThan(TRAMPLE_REACH[0]);
    expect(SPRING_BACK[1]).toBeGreaterThan(SPRING_BACK[0]);
    expect(SPRING_BACK[0]).toBeGreaterThan(0.5);
  });

  it('only uses pieces of shader three has, and no word GLSL keeps for itself', () => {
    const chunks = THREE.ShaderChunk as Record<string, string>;
    const shader = compile(grassMaterial('grass/tuft.webp', 2.4));
    const pass = trailMaterials()[0] as THREE.ShaderMaterial;
    for (const source of [shader.vertexShader, shader.fragmentShader, pass.vertexShader, pass.fragmentShader]) {
      for (const [, name] of source.matchAll(/#include <(\w+)>/g)) expect(chunks[name!], name).toBeTypeOf('string');
      expect(source).not.toMatch(/\b(?:float|int|bool|vec2|vec3|vec4) (?:out|in|half|input|output|filter|sample|flat|smooth|centroid|active|patch)\b/);
    }
  });

  it('is in the Golden Hour look', () => {
    expect(DEFAULT_MOOD.realm.trample).toBeGreaterThan(0);
    expect(DEFAULT_MOOD.realm.trample).toBeLessThanOrEqual(1);
  });
});
