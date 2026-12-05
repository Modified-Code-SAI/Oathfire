import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { pitchedRoof, ridgeRoll, thatchCourses, thatchRidge } from './roofs';

const corners = (geo: THREE.BufferGeometry): THREE.Vector3[] => {
  const pos = geo.getAttribute('position');
  return Array.from({ length: pos.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i));
};

describe('roofs with thickness', () => {
  it('is the two slopes alone when it has no thickness, with its top where it always was', () => {
    const geo = pitchedRoof(6, 3, 8, 2);
    expect(geo.getAttribute('position').count).toBe(12);
    const ys = corners(geo).map((p) => p.y);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBe(3);
  });

  it('hangs its thickness under the slopes, never above them, so it stands where the solid roof does', () => {
    const geo = pitchedRoof(6, 3, 8, 2, 0.3);
    for (const p of corners(geo)) {
      // The top of the slope at this point.
      const top = 3 * (1 - Math.abs(p.x) / 3);
      expect(p.y).toBeLessThanOrEqual(top + 1e-6);
      expect(Math.abs(p.z)).toBeLessThanOrEqual(4 + 1e-6);
    }
    // The undersides meet below the ridge, the slopes' thickness down from it.
    const keel = corners(geo).filter((p) => Math.abs(p.x) < 1e-6 && p.y < 3 - 1e-6);
    expect(keel.length).toBeGreaterThan(0);
    for (const p of keel) expect(p.y).toBeCloseTo(3 - (0.3 * Math.hypot(3, 3)) / 3);
  });

  it('turns every face outward and shades the underside and the cut edges darker than the top', () => {
    const geo = pitchedRoof(6, 3, 8, 2, 0.3);
    const pos = geo.getAttribute('position'), nor = geo.getAttribute('normal'), col = geo.getAttribute('color');
    const shades = new Set<number>();
    for (let i = 0; i < pos.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, i + k)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      const winding = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a));
      const n = new THREE.Vector3().fromBufferAttribute(nor, i);
      expect(winding.dot(n)).toBeGreaterThan(0);
      shades.add(Number(col.getX(i).toFixed(2)));
      // The top faces up; the darker parts face down or out.
      if (col.getX(i) > 0.99) expect(n.y).toBeGreaterThan(0);
      if (col.getX(i) < 0.51) expect(n.y).toBeLessThan(0);
    }
    expect([...shades].sort()).toEqual([0.5, 0.7, 1]);
  });

  it('caps a thatched ridge in straw that stands proud of both slopes, cut in points down them', () => {
    const geo = thatchRidge(6, 3, 8, 1.6);
    const ps = corners(geo);
    expect(Math.max(...ps.map((p) => p.y))).toBeGreaterThan(3);
    // Nothing of it reaches below the slopes it lies on.
    for (const p of ps) expect(p.y).toBeGreaterThanOrEqual(3 * (1 - Math.abs(p.x) / 3) - 1e-6);
    // Its lower edge goes down to two depths, points and notches between them.
    const reach = new Set(ps.filter((p) => p.x > 0.05).map((p) => Math.hypot(p.x, p.y - 3).toFixed(1)));
    expect([...reach].sort()).toEqual(['0.5', '0.7']);
  });
});

describe('ridge tiles', () => {
  it('bed down onto both slopes, with no gap under their edges and nothing below the slopes', () => {
    for (const [w, h] of [[7.4, 3.6], [6, 2], [9, 4.6]] as const) {
      const ps = corners(ridgeRoll(w, h, 9, 2));
      const slope = (x: number): number => h * (1 - Math.abs(x) / (w / 2));
      // The mortar at each end goes down to the middle of the round, inside the roof; the bell ends dip a
      // finger's width into the slopes where they lap. Nothing else is below them.
      for (const p of ps) if (Math.abs(p.x) > 1e-6) expect(p.y).toBeGreaterThanOrEqual(slope(p.x) - 0.03);
      // The lowest corners of the round lie on the slopes.
      const lowest = Math.min(...ps.filter((p) => Math.abs(p.x) > 1e-6).map((p) => p.y - slope(p.x)));
      expect(lowest).toBeLessThan(1e-6);
      // And the round stands about a hand's width over the ridge.
      expect(Math.max(...ps.map((p) => p.y)) - h).toBeGreaterThan(0.08);
      expect(Math.max(...ps.map((p) => p.y)) - h).toBeLessThan(0.15);
    }
  });

  it('turns every face toward the way it is lit, with a shadowed step at each joint', () => {
    const geo = ridgeRoll(7, 3, 9, 2);
    const pos = geo.getAttribute('position'), nor = geo.getAttribute('normal'), col = geo.getAttribute('color');
    let steps = 0;
    for (let i = 0; i < pos.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, i + k)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      const winding = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a));
      const n = new THREE.Vector3().fromBufferAttribute(nor, i).add(new THREE.Vector3().fromBufferAttribute(nor, i + 1)).add(new THREE.Vector3().fromBufferAttribute(nor, i + 2));
      expect(winding.dot(n)).toBeGreaterThan(0);
      if (col.getX(i) < 0.65) steps++;
    }
    // Nine metres of ridge in tiles 0.42 m long: 21 tiles, 20 joints, each a step of 6 pieces in two triangles.
    expect(steps).toBe(20 * 6 * 2);
  });
});

describe('thatch laid in courses', () => {
  it('shades the courses and tilts their light, keeping whatever the material did before', () => {
    const mat = new THREE.MeshStandardMaterial({ map: new THREE.Texture(), normalMap: new THREE.Texture() });
    let first = false;
    mat.onBeforeCompile = () => { first = true; };
    mat.customProgramCacheKey = () => 'wrapped';
    thatchCourses(mat, 0.26);
    const shader = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.physical.fragmentShader.replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps),
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
    mat.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(first).toBe(true);
    expect(shader.fragmentShader).toContain('/ 0.2600;');
    expect(shader.fragmentShader).toContain('mapN.y += 0.22');
    expect(shader.fragmentShader.indexOf('float thatchAt')).toBeLessThan(shader.fragmentShader.indexOf('mapN.y += 0.22'));
    expect(mat.customProgramCacheKey()).toBe('wrapped-thatch');
  });
});
