import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { keepShaders, setWarmer, warmShaders } from './keepShaders';

const fakeRenderer = () => {
  const programs: Array<{ usedTimes: number; id: number }> = [];
  return { programs, renderer: { info: { programs } } as never };
};

describe('keepShaders', () => {
  it('counts one more user for each program, once', () => {
    const { programs, renderer } = fakeRenderer();
    const keep = keepShaders(renderer);
    programs.push({ usedTimes: 1, id: 1 }, { usedTimes: 3, id: 2 });
    keep();
    keep();
    expect(programs.map((p) => p.usedTimes)).toEqual([2, 4]);
    // A program built later is kept when it is first seen; those seen before are left as they are.
    programs.push({ usedTimes: 1, id: 3 });
    keep();
    expect(programs.map((p) => p.usedTimes)).toEqual([2, 4, 2]);
  });

  it('sees a program that takes the place of one let go', () => {
    const { programs, renderer } = fakeRenderer();
    const keep = keepShaders(renderer);
    programs.push({ usedTimes: 1, id: 1 }, { usedTimes: 1, id: 2 });
    keep();
    // As three does when a program nobody uses is let go and another is built: as many as before, a new last one.
    programs.splice(0, 1);
    programs.push({ usedTimes: 1, id: 3 });
    keep();
    expect(programs.map((p) => p.usedTimes)).toEqual([2, 2]);
  });

  it('relies on three letting a program go only when its count of users comes to nothing', () => {
    // If three changes how it decides to let a program go, keepShaders.ts must change with it.
    const source = readFileSync(new URL('../../../node_modules/three/src/renderers/webgl/WebGLPrograms.js', import.meta.url), 'utf8');
    expect(source).toMatch(/if\s*\(\s*--\s*program\.usedTimes\s*===\s*0\s*\)/);
  });

  it('builds ahead with whatever the renderer gives it, and never fails', async () => {
    const thing = new THREE.Group();
    // Before the renderer is made: settles at once.
    setWarmer(null);
    await expect(warmShaders(thing)).resolves.toBeUndefined();
    const asked: Array<[THREE.Object3D, boolean]> = [];
    setWarmer(async (object, inView) => {
      asked.push([object, inView]);
    });
    await warmShaders(thing, true);
    expect(asked).toEqual([[thing, true]]);
    // A build that goes wrong only means the shader is built when first drawn, as before.
    setWarmer(() => Promise.reject(new Error('lost the graphics card')));
    await expect(warmShaders(thing)).resolves.toBeUndefined();
    setWarmer(null);
  });
});
