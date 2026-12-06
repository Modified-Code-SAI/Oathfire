import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { bowlGeo, bowlParts, charMaterial, fuelGeo, setCharHeat } from './braziers';
import { SHRINE_BOWL, fireBowlsOf } from '../../sim/maps/shapes';
import type { Piece } from '../../sim/map';

const standard = THREE.ShaderLib.standard;
const compile = (mat: THREE.Material): THREE.WebGLProgramParametersWithUniforms => {
  const shader = { vertexShader: standard.vertexShader, fragmentShader: standard.fragmentShader, uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);
  return shader;
};

/** Every bowl the game draws: the shrine's, a statue's plinth's, a lintel's, the cart's and a cresset's. */
const BOWLS: [string, number, number, number, boolean][] = [
  ['shrine', SHRINE_BOWL.rim, SHRINE_BOWL.foot, SHRINE_BOWL.height, true],
  ['plinth', 0.5, 0.26, 0.36, true],
  ['lintel', 0.55, 0.3, 0.4, true],
  ['cart', 0.66, 0.34, 0.5, false],
  ['cresset', 0.62, 0.26, 0.42, false],
];

describe('fire bowls', () => {
  it('keeps every bowl inside its solid shape: no wider than its rim, from its foot to its lip', () => {
    for (const [, rim, foot, height, stand] of BOWLS) {
      const geo = bowlGeo(rim, foot, height, 28, stand);
      geo.computeBoundingBox();
      const box = geo.boundingBox!;
      // The lip is rolled outward by a hair; the solid cylinder is the rim's own width.
      expect(box.max.x).toBeLessThanOrEqual(rim + 0.005);
      expect(box.max.y).toBeCloseTo(height, 2);
      expect(box.min.y).toBeGreaterThanOrEqual(-1e-6);
    }
  });

  it('lays the coals a few centimetres down inside the lip, inside the wall, and the flame bed fits them', () => {
    for (const [name, rim, foot, height, stand] of BOWLS) {
      const { coals, lip } = bowlParts(rim, foot, height, stand);
      const below = height - coals.y;
      expect(below, name).toBeGreaterThanOrEqual(0.04);
      expect(below, name).toBeLessThanOrEqual(0.075);
      expect(coals.radius, name).toBeLessThan(lip.radius - lip.tube);
      expect(coals.radius, name).toBeGreaterThan(rim * 0.78);
    }
    // The beds the old flames were laid with still fit: a shrine's 86% of its rim.
    expect(bowlParts(SHRINE_BOWL.rim, SHRINE_BOWL.foot, SHRINE_BOWL.height).coals.radius).toBeGreaterThan(SHRINE_BOWL.rim * 0.86);
  });

  it('is hollow: its inside comes back down from the lip, under where the coals lie', () => {
    const { coals } = bowlParts(0.55, 0.3, 0.4);
    const pos = bowlGeo(0.55, 0.3, 0.4).getAttribute('position');
    // On the lathe's first turn, the profile's last point is back on the axis, below the coals.
    let lowestInside = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(pos.getX(i), pos.getZ(i));
      if (r < coals.radius * 0.7 && pos.getY(i) > 0.4 * 0.3) lowestInside = Math.min(lowestInside, pos.getY(i));
    }
    expect(lowestInside).toBeLessThan(coals.y);
  });

  it('is sooted dark at its foot and inside its wall, clean metal at its lip', () => {
    const geo = bowlGeo(0.55, 0.3, 0.4);
    const pos = geo.getAttribute('position'), colour = geo.getAttribute('color');
    expect(colour.count).toBe(pos.count);
    let foot = 1, lip = 0;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) < 0.03) foot = Math.min(foot, colour.getX(i));
      if (pos.getY(i) > 0.39) lip = Math.max(lip, colour.getX(i));
    }
    expect(foot).toBeLessThan(0.5);
    expect(lip).toBe(1);
  });

  it('puts the fuel under the coals, with logs on it that stay inside the bowl', () => {
    const radius = 0.47;
    const fuel = fuelGeo(radius, 3, 7);
    const pos = fuel.getAttribute('position'), colour = fuel.getAttribute('color');
    expect(fuel.getAttribute('normal').count).toBe(pos.count);
    let ash = 0, wood = 0;
    for (let i = 0; i < pos.count; i++) {
      const light = colour.getX(i);
      if (light > 0.03) {
        // The heap stays below the bed of coals the flames draw, a hair over the top of the fuel.
        ash++;
        expect(pos.getY(i)).toBeLessThan(0);
        expect(Math.hypot(pos.getX(i), pos.getZ(i))).toBeLessThanOrEqual(radius + 1e-6);
      } else {
        wood++;
        expect(Math.hypot(pos.getX(i), pos.getZ(i))).toBeLessThan(radius);
      }
    }
    expect(ash).toBeGreaterThan(0);
    expect(wood).toBeGreaterThan(0);
  });

  it('glows through the cracks of its fuel as hot as it is set, cold to burning', () => {
    const mat = charMaterial(0);
    const shader = compile(mat);
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance += vec3( 1.7, 0.45, 0.07 )');
    expect(shader.fragmentShader.indexOf('vec4 charGrain(')).toBeLessThan(shader.fragmentShader.indexOf('#include <emissivemap_fragment>'));
    // Its grain is read from the noise every surface shares, not worked out dot by dot.
    expect(shader.uniforms.charNoiseMap!.value).toBeInstanceOf(THREE.Texture);
    expect(shader.vertexShader).toContain('vCharAt = transformed;');
    expect(shader.uniforms.charHeat!.value).toBe(0);
    setCharHeat(mat, 0.6);
    expect(shader.uniforms.charHeat!.value).toBe(0.6);
    expect(mat.customProgramCacheKey()).toBe('char');
  });

  it('gives the shrine its great bowl, with the size the fires in it are drawn for', () => {
    const shrine = { shape: 'cylinder', style: 'shrine', pos: { x: 0, y: 8, z: 0 }, halfHeight: 1, radius: 1.6 } as unknown as Piece;
    const [bowl] = fireBowlsOf(shrine);
    expect(bowl).toMatchObject({ x: 0, y: 9, z: 0, ...SHRINE_BOWL });
  });
});
