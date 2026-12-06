import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Batcher, type Shade, chunkyBox, cylinderGeo, flat } from './geo';

/** The batch as it was first written, one number at a time into plain lists: the merged shapes must not change. */
const merged = (pieces: Array<{ geo: THREE.BufferGeometry; matrix: THREE.Matrix4; shade: Shade }>, seed: number) => {
  const random = new Batcher(seed)['random'] as () => number;
  const positions: number[] = [], normals: number[] = [], colors: number[] = [];
  const tmpColor = new THREE.Color(), tmpHsl = { h: 0, s: 0, l: 0 };
  for (const { geo, matrix, shade } of pieces) {
    const source = flat(geo);
    const pos = source.getAttribute('position') as THREE.BufferAttribute;
    const nor = source.getAttribute('normal') as THREE.BufferAttribute;
    const own = source.getAttribute('color') as THREE.BufferAttribute | undefined;
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix);
    tmpColor.set(shade.tint ?? 0xffffff);
    if (shade.vary || shade.hueVary) {
      tmpColor.getHSL(tmpHsl);
      const l = tmpHsl.l * (1 + (random() - 0.5) * 2 * (shade.vary ?? 0));
      const h = tmpHsl.h + (random() - 0.5) * 2 * (shade.hueVary ?? 0);
      tmpColor.setHSL((h + 1) % 1, tmpHsl.s, THREE.MathUtils.clamp(l, 0, 1));
    }
    const [g0, g1] = shade.gradient ?? [1, 1];
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    let minY = Infinity, maxY = -Infinity;
    const start = positions.length;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      n.fromBufferAttribute(nor, i).applyMatrix3(normalMatrix).normalize();
      positions.push(v.x, v.y, v.z);
      normals.push(n.x, n.y, n.z);
      minY = Math.min(minY, v.y);
      maxY = Math.max(maxY, v.y);
    }
    const span = Math.max(maxY - minY, 1e-4);
    for (let i = start + 1, k = 0; i < positions.length; i += 3, k++) {
      const t = (positions[i]! - minY) / span;
      const c = g0 + (g1 - g0) * t;
      if (own) colors.push(tmpColor.r * c * own.getX(k), tmpColor.g * c * own.getY(k), tmpColor.b * c * own.getZ(k));
      else colors.push(tmpColor.r * c, tmpColor.g * c, tmpColor.b * c);
    }
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), colors: new Float32Array(colors) };
};

describe('Batcher', () => {
  it('merges pieces exactly as it always has, however many there are', () => {
    const pieces: Array<{ geo: THREE.BufferGeometry; matrix: THREE.Matrix4; shade: Shade }> = [];
    const batcher = new Batcher(7);
    let s = 1;
    const r = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 400; i++) {
      const geo = i % 3 === 0 ? cylinderGeo(0.2 + r(), 0.3, 1 + r()) : chunkyBox(0.5 + r(), 0.2 + r() * 2, 0.4 + r(), 0.08);
      if (i % 7 === 0) geo.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: geo.getAttribute('position').count * 3 }, r), 3));
      const shade: Shade = { tint: Math.floor(r() * 0xffffff), vary: i % 2 ? 0.1 : 0, hueVary: i % 5 ? 0 : 0.03, gradient: i % 4 ? [0.8, 1.05] : undefined };
      const position = new THREE.Vector3(r() * 50, r() * 5, r() * 50);
      const turn: [number, number, number] = [0, r() * 6, 0];
      batcher.add('stone', geo, position, shade, turn);
      const matrix = new THREE.Matrix4().compose(position, new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn, 'YXZ')), new THREE.Vector3(1, 1, 1));
      pieces.push({ geo, matrix, shade });
    }
    const triangles = batcher.triangleCount;
    const mesh = batcher.build({ stone: new THREE.MeshBasicMaterial() }).children[0] as THREE.Mesh;
    const want = merged(pieces, 7);
    // The batch stores a corner once where triangles share it. Opened out, triangle by triangle, it is the same.
    const shared = mesh.geometry.getAttribute('position').count;
    const open = mesh.geometry.toNonIndexed();
    expect(open.getAttribute('position').array).toEqual(want.positions);
    expect(open.getAttribute('normal').array).toEqual(want.normals);
    expect(open.getAttribute('color').array).toEqual(want.colors);
    expect(triangles).toBe(want.positions.length / 9);
    expect(shared).toBeLessThan(want.positions.length / 3 / 3);
    // Built, it keeps nothing of what it gathered.
    expect(batcher.triangleCount).toBe(0);
  });
});

describe('chunkyBox', () => {
  it('gives a copy of its own each time, so bending one leaves the next as it was', () => {
    const plain = chunkyBox(1, 2, 3, 0.1).getAttribute('position').array.slice();
    chunkyBox(1, 2, 3, 0.1).translate(0.2, 0.1, -0.3);
    expect(chunkyBox(1, 2, 3, 0.1).getAttribute('position').array).toEqual(plain);
  });

  it('cuts a narrow edge straight across: 44 triangles on 24 corners, with the flat faces of a rounded box, number for number', () => {
    let s = 1;
    const r = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let k = 0; k < 200; k++) {
      const w = 0.05 + r() * 20, h = 0.05 + r() * 6, d = 0.05 + r() * 20, bevel = 0.01 + r() * 0.07;
      const edge = Math.max(0.001, Math.min(bevel * 0.35, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));
      const cut = chunkyBox(w, h, d, bevel);
      expect(cut.index!.count).toBe(44 * 3);
      expect(cut.getAttribute('position').count).toBe(24);
      // A rounded box of one segment has 18 triangles to a face; its flat middle is the 9th and 10th of them.
      const round = new RoundedBoxGeometry(w, h, d, 1, edge);
      const open = cut.toNonIndexed();
      for (const name of ['position', 'normal']) {
        const mine = open.getAttribute(name).array, its = round.getAttribute(name).array;
        for (let face = 0; face < 6; face++) {
          const from = (face * 18 + 8) * 9;
          expect(Array.from(mine.slice(face * 18, face * 18 + 18))).toEqual(Array.from(its.slice(from, from + 18)));
        }
      }
      // Closed, and facing outward all over: each side of each triangle is shared with one other, running the other
      // way, and what it holds is a little less than the whole box.
      const index = cut.index!.array, pos = cut.getAttribute('position');
      const sides = new Set<string>();
      let volume = 0;
      for (let t = 0; t < index.length; t += 3) {
        for (let e = 0; e < 3; e++) {
          const side = `${index[t + e]}>${index[t + ((e + 1) % 3)]}`;
          expect(sides.has(side)).toBe(false);
          sides.add(side);
        }
        a.fromBufferAttribute(pos, index[t]!);
        b.fromBufferAttribute(pos, index[t + 1]!);
        c.fromBufferAttribute(pos, index[t + 2]!);
        volume += a.dot(b.cross(c)) / 6;
      }
      for (const side of sides) expect(sides.has(side.split('>').reverse().join('>'))).toBe(true);
      expect(volume).toBeLessThan(w * h * d);
      expect(volume).toBeGreaterThan(w * h * d * 0.9 - 1e-6);
    }
  });

  it('rounds a wide edge, and stores each of its corners once', () => {
    const wide = chunkyBox(2, 1, 2, 0.2);
    expect(wide.index!.count).toBe(108 * 3);
    expect(wide.getAttribute('position').count).toBeLessThan(108);
    const round = new RoundedBoxGeometry(2, 1, 2, 1, 0.07);
    expect(wide.toNonIndexed().getAttribute('position').array).toEqual(round.getAttribute('position').array);
    expect(wide.toNonIndexed().getAttribute('normal').array).toEqual(round.getAttribute('normal').array);
    // More segments are always rounded, however narrow the edge.
    expect(chunkyBox(1, 1, 1, 0.02, 3).index!.count).toBeGreaterThan(108 * 3);
  });
});
