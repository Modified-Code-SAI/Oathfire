import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CHEST, Cloth, HANG, HANG_FROM, findCloth, hangBones, hangShare, segmentDistance } from './clothSwing';

/**
 * A small body on the shared skeleton's lower half: hips a metre up, legs a fifth of a metre apart, ankles 0.1
 * up. Its corners: a cape's hem low behind the legs and its middle at the knees, skin at the belt, a thigh, and
 * the thigh's own skin a little off the bone each side.
 */
const body = (extra: Array<[number, number, number, string]> = []): { root: THREE.Group; mesh: THREE.SkinnedMesh } => {
  const bone = (name: string, x: number, y: number, z: number, parent?: THREE.Bone): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent?.add(b);
    return b;
  };
  const root = bone('root', 0, 0, 0);
  const pelvis = bone('pelvis', 0, 1, 0, root);
  const spine = bone('spine_01', 0, 0.2, 0, pelvis);
  const chest = bone('spine_02', 0, 0.15, 0, spine);
  const upper = bone('spine_03', 0, 0.15, 0, chest);
  const shoulder = bone('clavicle_l', 0.05, 0.15, 0, upper);
  const legs = ['l', 'r'].flatMap((s) => {
    const x = s === 'l' ? 0.1 : -0.1;
    const thigh = bone(`thigh_${s}`, x, -0.05, 0, pelvis);
    const calf = bone(`calf_${s}`, 0, -0.45, 0, thigh);
    const foot = bone(`foot_${s}`, 0, -0.4, 0, calf);
    return [thigh, calf, foot];
  });
  const bones = [root, pelvis, spine, chest, upper, shoulder, ...legs];
  const index = (name: string): number => bones.findIndex((b) => b.name === name);
  // [x, y, z, bone]
  const corners: Array<[number, number, number, string]> = [
    [0, 0.15, -0.25, 'pelvis'], // the cape's hem
    [0, 0.55, -0.22, 'pelvis'], // the cape at the knees
    [0, 0.97, -0.15, 'pelvis'], // the belt
    [0.1, 0.7, 0.02, 'thigh_l'], // the thigh
    [0.18, 0.7, 0, 'thigh_l'], // the thigh's skin, off its bone
    [-0.18, 0.7, 0, 'thigh_r'],
    [0.16, 0.3, 0, 'calf_l'],
    [-0.16, 0.3, 0, 'calf_r'],
    ...extra,
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners.flatMap(([x, y, z]) => [x, y, z]), 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(corners.flatMap(([, , , b]) => [index(b), 0, 0, 0]), 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(corners.flatMap(() => [1, 0, 0, 0]), 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial();
  const holder = new THREE.Group();
  holder.add(mesh);
  mesh.add(root);
  holder.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  return { root: holder, mesh };
};

describe('finding what hangs free', () => {
  it('lets cloth held by the hips hang free below the belt, more the further down, and leaves the legs and the belt as they are', () => {
    const { mesh } = body();
    const shape = findCloth(mesh)!;
    expect(shape).not.toBeNull();
    const cloth = mesh.geometry.attributes.cloth!;
    const hem = cloth.getX(0), knees = cloth.getX(1);
    expect(hem).toBeGreaterThan(knees);
    expect(knees).toBeGreaterThan(0);
    // Ankles 0.1 up, hips 1 up: the hem at 0.15 is a sixteenth of the way up, so nearly all of it hangs free.
    const u = (0.15 - 0.1) / 0.9;
    expect(hem).toBeCloseTo((HANG_FROM - u) / HANG_FROM, 5);
    for (const i of [2, 3, 4, 5, 6, 7]) expect(cloth.getX(i), `corner ${i}`).toBe(0);
    expect(shape.loose).toBe(2);
    expect(shape.drop).toBeCloseTo(0.9, 5);
  });

  it('keeps how far each piece stood off the nearest leg, and how far each leg\'s skin stands off its bone', () => {
    const { mesh } = body();
    const shape = findCloth(mesh)!;
    const cloth = mesh.geometry.attributes.cloth!;
    // The hem, 0.25 behind and between the shins (0.1 to each side, ankles at 0.1).
    expect(cloth.getY(0)).toBeCloseTo(Math.hypot(0.1, 0.25), 5);
    expect(shape.legs.x).toBeCloseTo(0.08, 5);
    expect(shape.legs.y).toBeCloseTo(0.06, 5);
    expect(shape.legs.z).toBeCloseTo(0.08, 5);
    expect(shape.legs.w).toBeCloseTo(0.06, 5);
  });

  it('works a shape out once, for every body that wears it', () => {
    const { mesh } = body();
    const first = findCloth(mesh);
    const attribute = mesh.geometry.attributes.cloth;
    expect(findCloth(mesh)).toBe(first);
    expect(mesh.geometry.attributes.cloth).toBe(attribute);
  });

  it('finds nothing on a body without legs', () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0], 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0], 4));
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
    const b = new THREE.Bone();
    b.name = 'pelvis';
    mesh.add(b);
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton([b]));
    expect(findCloth(mesh)).toBeNull();
    expect(Cloth.on(mesh)).toBeNull();
  });

  it('measures the distance to a segment, ends and all', () => {
    const a = new THREE.Vector3(0, 0, 0), b = new THREE.Vector3(0, 1, 0);
    expect(segmentDistance(new THREE.Vector3(0.3, 0.5, 0), a, b)).toBeCloseTo(0.3, 6);
    expect(segmentDistance(new THREE.Vector3(0, 2, 0), a, b)).toBeCloseTo(1, 6);
    expect(segmentDistance(new THREE.Vector3(0, -0.5, 0.5), a, b)).toBeCloseTo(Math.SQRT1_2, 6);
  });
});

describe('the swing', () => {
  const run = (cloth: Cloth, root: THREE.Object3D, seconds: number, move: (dt: number) => void): void => {
    const dt = 1 / 60;
    for (let t = 0; t < seconds - 1e-9; t += dt) {
      move(dt);
      cloth.update(dt);
    }
  };

  it('trails behind a running body, is flung on past the hips by a stop, and settles', () => {
    const { root } = body();
    const cloth = Cloth.on(root)!;
    run(cloth, root, 0.2, () => {});
    expect(cloth.swing.length()).toBeLessThan(1e-9);
    run(cloth, root, 2, (dt) => (root.position.z += 5 * dt));
    // Behind: against the way it runs, by the drag for 5 m/s.
    expect(cloth.swing.z).toBeCloseTo(-0.055 * 5, 2);
    expect(Math.abs(cloth.swing.x)).toBeLessThan(1e-6);
    let most = -Infinity;
    for (let i = 0; i < 30; i++) {
      run(cloth, root, 1 / 60, () => {});
      most = Math.max(most, cloth.swing.z);
    }
    expect(most).toBeGreaterThan(0.1);
    run(cloth, root, 4, () => {});
    expect(cloth.swing.length()).toBeLessThan(0.01);
  });

  it('floats up as the body falls, and comes down to how it was made once it stands', () => {
    const { root } = body();
    const cloth = Cloth.on(root)!;
    run(cloth, root, 0.1, () => {});
    run(cloth, root, 1.5, (dt) => (root.position.y -= 6 * dt));
    expect(cloth.lift).toBeGreaterThan(0.25);
    expect(cloth.lift).toBeLessThanOrEqual(0.32);
    run(cloth, root, 3, () => {});
    expect(cloth.lift).toBeLessThan(0.01);
  });

  it('twists behind a turning body', () => {
    const { root } = body();
    const cloth = Cloth.on(root)!;
    run(cloth, root, 0.1, () => {});
    run(cloth, root, 1, (dt) => (root.rotation.y += 6 * dt));
    expect(cloth.twist).toBeCloseTo(-6 * 0.02, 2);
  });

  it('hangs still where a body is put down afresh, and holds its swing while time stands still', () => {
    const { root } = body();
    const cloth = Cloth.on(root)!;
    run(cloth, root, 0.1, () => {});
    run(cloth, root, 1, (dt) => (root.position.x += 5 * dt));
    const swing = cloth.swing.clone();
    expect(swing.length()).toBeGreaterThan(0.1);
    cloth.update(0);
    expect(cloth.swing.equals(swing)).toBe(true);
    root.position.x += 20;
    cloth.update(1 / 60);
    expect(cloth.swing.length()).toBe(0);
  });

  it('moves the cloth on the graphics card after the bones, and its shadow with it', () => {
    const { root, mesh } = body();
    const depth = mesh.customDepthMaterial;
    Cloth.on(root);
    expect(mesh.customDepthMaterial).not.toBe(depth);
    const material = mesh.material as THREE.MeshStandardMaterial;
    expect(material.customProgramCacheKey()).toMatch(/-cloth$/);
    for (const mat of [material, mesh.customDepthMaterial!]) {
      const lib = mat === material ? THREE.ShaderLib.standard : THREE.ShaderLib.depth;
      const shader = { vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, uniforms: {} as Record<string, unknown> };
      mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
      expect(shader.vertexShader).toContain('attribute vec3 cloth;');
      const skinned = shader.vertexShader.indexOf('#include <skinning_vertex>');
      expect(skinned).toBeGreaterThan(0);
      expect(shader.vertexShader.indexOf('clothOff( transformed')).toBeGreaterThan(skinned);
      expect(Object.keys(shader.uniforms)).toEqual(expect.arrayContaining(['clothSwing', 'clothLift', 'clothTwist', 'clothLeg', 'clothLegs', 'clothHips', 'clothChest']));
      // Hung from the hips after the bones have placed it, before it swings.
      expect(shader.vertexShader.indexOf('clothOnChest( skinIndex.x )')).toBeGreaterThan(skinned);
      expect(shader.vertexShader.indexOf('clothOnChest( skinIndex.x )')).toBeLessThan(shader.vertexShader.indexOf('clothOff( transformed'));
      // The mesh's own hips and chest bones: pelvis is its second bone; spine_02, spine_03 and clavicle_l its
      // fourth to sixth (the waist, spine_01, its third, holds its own).
      const u = shader.uniforms as Record<string, { value: number }>;
      expect(u.clothHips!.value).toBe(1);
      expect(u.clothChest!.value).toBe((1 << 3) | (1 << 4) | (1 << 5));
    }
  });
});

describe('hanging from the hips', () => {
  const named = (names: string[]): THREE.Object3D[] => names.map((name) => Object.assign(new THREE.Bone(), { name }));

  it('hangs from the hips what the upper back, the shoulders and the neck held, and nothing the waist, legs or arms held', () => {
    const names = ['root', 'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'clavicle_l', 'upperarm_l', 'clavicle_r', 'thigh_l', 'calf_l'];
    const hang = hangBones(named(names))!;
    expect(hang.hips).toBe(1);
    names.forEach((name, i) => expect((hang.chest >> i) & 1, name).toBe(CHEST.includes(name) ? 1 : 0));
    expect(CHEST.filter((n) => names.includes(n)).length).toBe(5);
    expect(CHEST).not.toContain('spine_01');
  });

  it('hangs a cape wholly from the hips low down, partly near them, and not at all above them or where the waist holds it', () => {
    // Hips a metre up, ankles 0.1 up: u = (y - 0.1) / 0.9.
    const at = (u: number): number => 0.1 + 0.9 * u;
    const { mesh } = body([
      [0, at(0.4), -0.25, 'spine_03'], // 8: the cape's tail, held by the upper back
      [0, at(0.95), -0.2, 'clavicle_l'], // 9: the cape just below the hips, held by a shoulder
      [0, at(1.3), -0.15, 'spine_03'], // 10: the cape on the back
      [0, at(0.4), 0.2, 'spine_01'], // 11: a skirt's front held by the waist
    ]);
    findCloth(mesh);
    const cloth = mesh.geometry.attributes.cloth!;
    expect(cloth.itemSize).toBe(3);
    expect(cloth.getZ(8)).toBe(1);
    expect(cloth.getZ(9)).toBeCloseTo(hangShare(0.95), 6);
    expect(cloth.getZ(9)).toBeGreaterThan(0);
    expect(cloth.getZ(9)).toBeLessThan(1);
    expect(cloth.getZ(10)).toBe(0);
    expect(cloth.getZ(11)).toBe(0);
    // What hangs from the shoulders swings like the rest, the waist's skirt too.
    expect(cloth.getX(8)).toBeGreaterThan(0);
    expect(cloth.getX(11)).toBeGreaterThan(0);
    // Nothing else hangs from the hips.
    for (const i of [0, 1, 2, 3, 4, 5, 6, 7]) expect(cloth.getZ(i), `corner ${i}`).toBe(0);
  });

  it('hangs more the further below the hips, from a little above them to wholly', () => {
    expect(hangShare(HANG.from + 0.1)).toBe(0);
    expect(hangShare(HANG.from)).toBe(0);
    expect(hangShare(1)).toBeGreaterThan(0);
    expect(hangShare(0.95)).toBeGreaterThan(hangShare(1));
    expect(hangShare(HANG.full)).toBe(1);
    expect(hangShare(0)).toBe(1);
  });

  it('hangs nothing from a skeleton without hips', () => {
    expect(hangBones(named(['root', 'spine_01']))).toBeNull();
  });
});
