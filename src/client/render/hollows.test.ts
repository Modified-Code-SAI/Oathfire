import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { REACH, findHollows, hollowDepth, settleHollows, shadeHollows, wearHollows } from './hollows';

/**
 * A square sheet `size` metres across, of `n` by `n` squares, from `at` along `u` and `v` (unit lengths), facing
 * along `facing`: its places, facings and triangles, numbered from `first`.
 */
const sheet = (at: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3, facing: THREE.Vector3, size: number, n: number, first: number) => {
  const position: number[] = [], normal: number[] = [], index: number[] = [];
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= n; j++) {
      const p = at.clone().addScaledVector(u, (size * i) / n).addScaledVector(v, (size * j) / n);
      position.push(p.x, p.y, p.z);
      normal.push(facing.x, facing.y, facing.z);
    }
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const a = first + i * (n + 1) + j, b = a + n + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  return { position, normal, index };
};

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const N = 40, SIZE = 0.4;

/** The sheets as one shape, each sheet's corners kept apart, as a seam in a picture keeps them. */
const shape = (...sheets: Array<[THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]>): THREE.BufferGeometry => {
  const position: number[] = [], normal: number[] = [], index: number[] = [];
  for (const [at, u, v, facing] of sheets) {
    const s = sheet(at, u, v, facing, SIZE, N, position.length / 3);
    position.push(...s.position);
    normal.push(...s.normal);
    index.push(...s.index);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setIndex(index);
  return geometry;
};

/** The floor's corner nearest a place across it, `x` metres from its edge at the crease, halfway along. */
const floorAt = (x: number): number => Math.round((x / SIZE) * N) * (N + 1) + N / 2;

const floor = (): [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] => [new THREE.Vector3(0, 0, 0), X, Z, Y];

describe('the hollows of a body', () => {
  it('leaves a flat sheet open everywhere', () => {
    const hollow = findHollows(new THREE.Mesh(shape(floor())));
    expect(Math.max(...hollow)).toBeLessThan(0.01);
  });

  it('shades the inside of a corner, most at the crease, and nothing beyond the reach', () => {
    // A floor and a wall standing up from its edge, facing each other.
    const hollow = findHollows(new THREE.Mesh(shape(floor(), [new THREE.Vector3(0, 0, 0), Y, Z, X])));
    const at = (x: number): number => hollow[floorAt(x)]!;
    expect(at(0.02)).toBeGreaterThan(0.3);
    expect(at(0.02)).toBeLessThan(1);
    expect(at(0.06)).toBeLessThan(at(0.02));
    expect(at(0.06)).toBeGreaterThan(0.05);
    expect(at(0.12)).toBeLessThan(at(0.06));
    expect(at(REACH + 0.04)).toBeLessThan(0.005);
  });

  it('leaves the outside of a corner open', () => {
    // A floor and a wall dropping from its edge, facing away.
    const hollow = findHollows(new THREE.Mesh(shape(floor(), [new THREE.Vector3(0, -SIZE, 0), Y, Z, X.clone().negate()])));
    expect(Math.max(...hollow)).toBeLessThan(0.02);
  });

  it('gives corners in one place one value, so a seam shows no line', () => {
    const hollow = findHollows(new THREE.Mesh(shape(floor(), [new THREE.Vector3(0, 0, 0), Y, Z, X])));
    // The crease: the floor's first row and the wall's first row stand in the same places.
    const wall = (N + 1) * (N + 1);
    for (let j = 0; j <= N; j++) expect(hollow[j]).toBe(hollow[wall + j]);
  });

  it('works a shape out once, for every body that wears it, and a little at a time when asked', () => {
    const geometry = shape(floor(), [new THREE.Vector3(0, 0, 0), Y, Z, X]);
    const first = findHollows(new THREE.Mesh(geometry), true);
    const attribute = geometry.attributes.hollow as THREE.BufferAttribute;
    expect(attribute.array).toBe(first);
    // Open until it is worked out.
    expect(Math.max(...first)).toBe(0);
    expect(findHollows(new THREE.Mesh(geometry))).toBe(first);
    const version = attribute.version;
    settleHollows();
    expect(first[floorAt(0.02)]).toBeGreaterThan(0.3);
    expect(attribute.version).toBeGreaterThan(version);
  });

  it('works out a skinned shape as its bones stand', () => {
    // Two floors in the file, the second held by a bone that stands it up as a wall at the first one's edge.
    const geometry = shape(floor(), [new THREE.Vector3(-SIZE, 0, 0), X, Z, Y]);
    const count = geometry.attributes.position!.count;
    const half = count / 2;
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Array.from({ length: count }, (_, i) => [i < half ? 0 : 1, 0, 0, 0]).flat(), 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
    const root = new THREE.Bone(), hinge = new THREE.Bone();
    root.add(hinge);
    mesh.add(root);
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton([root, hinge]));
    // About the far edge's line, a quarter turn down: the second floor now stands at x = 0, facing +x.
    hinge.rotation.z = -Math.PI / 2;
    mesh.updateMatrixWorld(true);
    const hollow = findHollows(mesh);
    expect(hollow[floorAt(0.02)]).toBeGreaterThan(0.3);
  });

  it('shades after the light is gathered, by how shut in each corner is, on top of what the material did', () => {
    const mat = new THREE.MeshStandardMaterial();
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n// before');
    };
    shadeHollows(mat);
    shadeHollows(mat);
    const shader = {
      uniforms: {} as Record<string, THREE.IUniform>,
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
    mat.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.vertexShader.match(/attribute float hollow;/g)).toHaveLength(1);
    expect(shader.vertexShader).toContain('vHollow = hollow;');
    expect(shader.fragmentShader).toContain('// before');
    const gathered = shader.fragmentShader.indexOf('#include <aomap_fragment>');
    expect(shader.fragmentShader.indexOf('reflectedLight.indirectDiffuse *= open;')).toBeGreaterThan(gathered);
    expect((shader.uniforms.hollowDepth as THREE.IUniform).value).toBe(hollowDepth());
    expect(mat.customProgramCacheKey()).toMatch(/-hollows$/);
  });

  it('shades only the meshes of a body that are drawn', () => {
    const root = new THREE.Group();
    const drawn = new THREE.Mesh(shape(floor()), new THREE.MeshStandardMaterial());
    const hidden = new THREE.Mesh(shape(floor()), new THREE.MeshStandardMaterial());
    hidden.visible = false;
    root.add(drawn, hidden);
    wearHollows(root);
    settleHollows();
    expect(drawn.geometry.attributes.hollow).toBeDefined();
    expect(drawn.material.userData.hollows).toBeDefined();
    expect(hidden.geometry.attributes.hollow).toBeUndefined();
    expect(hidden.material.userData.hollows).toBeUndefined();
  });
});
