import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { box, cylinder } from '../../sim/map';
import { quatFromYaw, v3 } from '../../sim/vec';
import { bakeShade, bakeWorldShade, heights, showWorldShade, takeShade, worldShade } from './worldShade';

/** A wall 3 m high and half a metre thick, running north to south along x = 0. */
const wall = box(v3(0, 1.5, 0), v3(0.25, 1.5, 10), 'stone', 'wall');

/** The baked values at a point: the open share facing east, west, south and north, on top and beside. */
const at = (grid: ReturnType<typeof bakeShade>, x: number, z: number) => {
  const i = Math.floor((x - grid.x0) / 0.5), j = Math.floor((z - grid.z0) / 0.5);
  const k = j * grid.width + i;
  const four = (a: Float32Array) => [0, 1, 2, 3].map((f) => a[k * 4 + f]!);
  return { top: four(grid.top), ground: four(grid.ground), high: [grid.high[k * 2]!, grid.high[k * 2 + 1]!] };
};
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

describe('shade where things meet', () => {
  afterEach(() => showWorldShade(null));

  it('lays solid pieces out as heights, leaving out barriers and what is walked over', () => {
    const turned = box(v3(10, 1, 0), v3(2, 1, 0.5), 'wood', 'crate', quatFromYaw(Math.PI / 4));
    const grid = heights([wall, turned, cylinder(v3(-10, 2, 0), 2, 1, 'stone', 'tower'), box(v3(0, 0.1, -8), v3(4, 0.1, 1), 'stone', 'slab'), box(v3(0, 20, 0), v3(30, 1, 30), 'stone', 'barrier')]);
    const cell = (x: number, z: number) => Math.floor((z - grid.z0) / 0.5) * grid.width + Math.floor((x - grid.x0) / 0.5);
    expect(grid.top[cell(0.1, 3)]).toBeCloseTo(3, 5);
    expect(grid.solid[cell(0.1, 3)]).toBe(1);
    expect(grid.top[cell(-10, 0.2)]).toBeCloseTo(4, 5);
    // The crate turned an eighth of a turn lies along one diagonal and not across it.
    const diagonals = [grid.top[cell(10 + 1.2, 1.2)]!, grid.top[cell(10 + 1.2, -1.2)]!].sort((a, b) => a - b);
    expect(diagonals[0]).toBe(0);
    expect(diagonals[1]).toBeCloseTo(2, 5);
    // The low slab is walked over: it has a height but shades nothing as a wall.
    expect(grid.solid[cell(2, -8)]).toBe(0);
    // The barrier above everything is left out.
    expect(grid.top[cell(20, 20)]).toBe(0);
  });

  it('shades the ground at the foot of a wall and not far from it', () => {
    const grid = bakeShade([wall]);
    const foot = at(grid, 0.6, 0);
    const far = at(grid, 9, 0);
    expect(mean(foot.top)).toBeLessThan(0.85);
    expect(mean(far.top)).toBeCloseTo(1, 5);
    // A side facing away from the wall sees the open sky; one facing it sees the wall.
    expect(foot.top[0]).toBeCloseTo(1, 5);
    expect(foot.top[1]).toBeLessThan(0.5);
    // The wall's own top is open.
    expect(mean(at(grid, 0.1, 0).top)).toBeCloseTo(1, 5);
  });

  it('shades a corner more than the foot of a straight wall', () => {
    const across = box(v3(5, 1.5, -10.25), v3(5, 1.5, 0.25), 'stone', 'wall');
    const grid = bakeShade([wall, across]);
    expect(mean(at(grid, 0.6, -9.4).top)).toBeLessThan(mean(at(grid, 0.6, 0).top) - 0.05);
  });

  it('carries the ground beside a wall in under it, for the wall\'s own sides', () => {
    const grid = bakeShade([wall]);
    const inside = at(grid, 0.1, 0);
    expect(inside.high[0]).toBeCloseTo(3, 5);
    expect(inside.high[1]).toBeCloseTo(0, 5);
    expect(mean(inside.ground)).toBeLessThan(0.9);
  });

  it('hands each map\'s own shade to every surface when its world is put up', () => {
    expect(bakeWorldShade([wall], 0)).toBeNull();
    const one = bakeWorldShade([wall], 0.8)!;
    const two = bakeWorldShade([box(v3(40, 1, 0), v3(1, 1, 1), 'wood', 'crate')], 1)!;
    expect([one.top.image.width, one.top.image.height]).toEqual([one.grid.width, one.grid.depth]);
    expect(one.top.type).toBe(THREE.HalfFloatType);
    showWorldShade(one);
    expect(worldShade.strength.value).toBe(0.8);
    expect(worldShade.top.value).toBe(one.top);
    expect(worldShade.box.value.x).toBe(one.grid.x0);
    expect(worldShade.box.value.z).toBeCloseTo(1 / (one.grid.width * 0.5), 9);
    showWorldShade(two);
    expect(worldShade.ground.value).toBe(two.ground);
    expect(worldShade.box.value.x).toBe(two.grid.x0);
    // Back to the first world, which was kept: its own shade comes back with it.
    showWorldShade(one);
    expect(worldShade.high.value).toBe(one.high);
    showWorldShade(null);
    expect(worldShade.strength.value).toBe(0);
    expect((worldShade.top.value as THREE.DataTexture).image.width).toBe(1);
  });

  it('dims only the light from the sky, read out from the surface', () => {
    const standard = THREE.ShaderLib.standard;
    const shader = { vertexShader: standard.vertexShader, fragmentShader: standard.fragmentShader, uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
    takeShade(shader);
    expect(shader.vertexShader).toContain('vShadeAt = shadeWorld.xyz + vec3( vShadeNormal.x, 0.0, vShadeNormal.z ) * 0.75;');
    const fragment = shader.fragmentShader;
    expect(fragment.indexOf('reflectedLight.indirectDiffuse *= worldOpenHere;')).toBeGreaterThan(fragment.indexOf('#include <aomap_fragment>'));
    expect(fragment).not.toContain('reflectedLight.directDiffuse *= worldOpenHere');
    expect((shader.uniforms as Record<string, unknown>).worldShadeStrength).toBe(worldShade.strength);
  });
});
