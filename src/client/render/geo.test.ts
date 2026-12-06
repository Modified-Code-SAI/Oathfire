import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Batcher, type Shade, chunkyBox, cylinderGeo, flat, wobble } from './geo';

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
      const geo = i % 3 === 0 ? cylinderGeo(0.2 + r(), 0.3, 1 + r()) : wobble(chunkyBox(0.5 + r(), 0.2 + r() * 2, 0.4 + r(), 0.08), 0.02, i);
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
    expect(mesh.geometry.getAttribute('position').array).toEqual(want.positions);
    expect(mesh.geometry.getAttribute('normal').array).toEqual(want.normals);
    expect(mesh.geometry.getAttribute('color').array).toEqual(want.colors);
    expect(triangles).toBe(want.positions.length / 9);
    // Built, it keeps nothing of what it gathered.
    expect(batcher.triangleCount).toBe(0);
  });
});

describe('chunkyBox', () => {
  it('gives a copy of its own each time, so bending one leaves the next as it was', () => {
    const plain = chunkyBox(1, 2, 3, 0.1).getAttribute('position').array.slice();
    wobble(chunkyBox(1, 2, 3, 0.1), 0.2, 5);
    expect(chunkyBox(1, 2, 3, 0.1).getAttribute('position').array).toEqual(plain);
  });
});
