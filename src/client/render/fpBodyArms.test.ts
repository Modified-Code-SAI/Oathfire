import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { graftPbrBodyArms } from './fpBodyArms';
import { hasPbrMaps } from './heroModel';

const loadGlb = async (path: string): Promise<GLTF> => {
  const g = globalThis as unknown as { self?: unknown; createImageBitmap?: unknown };
  if (!g.self) g.self = globalThis;
  if (!g.createImageBitmap) g.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
  await MeshoptDecoder.ready;
  const buf = readFileSync(path);
  return new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, '');
};

describe('first-person PBR arms extracted from hero bodies', () => {
  it('skins the new PBR warrior male and templar female arms cleanly onto FpArms bones', async () => {
    for (const [fpPath, bodyPath] of [
      ['public/assets/heroes/warrior/fp_male.glb', 'public/assets/heroes/warrior/male.glb'],
      ['public/assets/heroes/templar/fp_male.glb', 'public/assets/heroes/templar/female.glb'],
    ] as const) {
      const [fp, body] = await Promise.all([loadGlb(fpPath), loadGlb(bodyPath)]);
      expect(graftPbrBodyArms(fp.scene, body), bodyPath).toBe(true);

      const meshes: THREE.SkinnedMesh[] = [];
      fp.scene.traverse((node) => {
        if ((node as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(node as THREE.SkinnedMesh);
      });
      expect(meshes.map((m) => m.name).sort(), bodyPath).toEqual(['pbr_arm_l', 'pbr_arm_r']);

      for (const mesh of meshes) {
        const side = mesh.name.endsWith('_r') ? 'r' : 'l';
        expect(mesh.skeleton.bones.map((b) => b.name)).toEqual([`upperarm_${side}`, `lowerarm_${side}`, `hand_${side}`]);
        expect(mesh.userData.sharedTextures).toBe(true);
        const mat = mesh.material as THREE.MeshStandardMaterial;
        expect(hasPbrMaps(mat), `${bodyPath} ${mesh.name}`).toBe(true);
        expect(mat.normalMap, `${bodyPath} ${mesh.name}`).toBeTruthy();
        expect(mat.roughnessMap, `${bodyPath} ${mesh.name}`).toBeTruthy();
        expect(mat.metalnessMap, `${bodyPath} ${mesh.name}`).toBeTruthy();

        const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
        const norm = mesh.geometry.attributes.normal as THREE.BufferAttribute;
        const sw = mesh.geometry.attributes.skinWeight as THREE.BufferAttribute;
        expect(pos.count, `${bodyPath} ${mesh.name} verts`).toBeGreaterThan(500);
        for (let i = 0; i < pos.count; i++) {
          expect(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i))).toBe(true);
          expect(Number.isFinite(norm.getX(i)) && Number.isFinite(norm.getY(i)) && Number.isFinite(norm.getZ(i))).toBe(true);
          const sum = sw.getX(i) + sw.getY(i) + sw.getZ(i) + sw.getW(i);
          expect(sum).toBeCloseTo(1, 4);
        }
      }
      // Hand/palm sockets and fp_root metadata stay intact for weapons and spells.
      expect(fp.scene.getObjectByName('hand_r_attach')).toBeTruthy();
      expect(fp.scene.getObjectByName('palm_l')).toBeTruthy();
      expect(fp.scene.getObjectByName('fp_root')?.userData.clips).toBeTruthy();
    }
  });

  it('leaves legacy fp arms untouched when given a non-PBR body', async () => {
    const fp = await loadGlb('public/assets/heroes/warrior/fp_male.glb');
    const legacyMesh = new THREE.SkinnedMesh(
      new THREE.BoxGeometry(0.1, 0.1, 0.1),
      new THREE.MeshStandardMaterial({ map: new THREE.Texture() }),
    );
    const fakeBody = new THREE.Group();
    fakeBody.add(legacyMesh);
    expect(graftPbrBodyArms(fp.scene, { scene: fakeBody } as unknown as GLTF)).toBe(false);
    expect(fp.scene.getObjectByName('arm_r')).toBeTruthy();
    expect(fp.scene.getObjectByName('pbr_arm_r')).toBeUndefined();
  });
});
