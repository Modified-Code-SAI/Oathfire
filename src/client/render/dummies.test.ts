// The training dummies (dummies.ts), yard after yard: what is made for each dummy alone is given back when the yard
// is left, and what is not given back is the same thing the next yard uses, so nothing piles up on the graphics card.

import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { DummySpawn } from '../../sim/map';
import type { Unit } from '../../sim/types';
import type { WorldView } from '../world';
import { DummyVisuals } from './dummies';

// The photographed materials ask the page for their pictures.
vi.stubGlobal('document', { createElementNS: () => ({ addEventListener: () => {}, removeEventListener: () => {}, style: {} }) });

/** Whether the modelled dummy's file arrives. When it does not, the plain doll stands in. */
const arrives = { value: true };
/** The one file every modelled dummy is a copy of: a post that stands and a body that rocks. */
const file = (): THREE.Group => {
  const scene = new THREE.Group();
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.87), new THREE.MeshStandardMaterial());
  post.name = 'post';
  post.userData = { height: 1.87 };
  const body = new THREE.Group();
  body.name = 'body';
  body.add(new THREE.Mesh(new THREE.SphereGeometry(0.3), new THREE.MeshStandardMaterial()));
  scene.add(post, body);
  return scene;
};
const files = new Map<string, THREE.Group>();
vi.mock('./heroModel', () => ({
  loadFile: (path: string) => {
    if (!arrives.value) return Promise.reject(new Error('no file'));
    if (!files.has(path)) files.set(path, file());
    return Promise.resolve({ scene: files.get(path) });
  },
}));

/** A yard's dummies: targets and tough ones, some on rails that run either way, and both kinds of friend. */
const SPAWNS: DummySpawn[] = [
  { pos: { x: 0, y: 0, z: -6 }, yaw: 0 },
  { pos: { x: 3, y: 0, z: -6 }, yaw: 0, tough: true },
  { pos: { x: -4, y: 0, z: -8 }, yaw: 0.4, rail: { to: { x: 4, y: 0, z: -8 }, speed: 2 } },
  { pos: { x: 6, y: 0, z: -2 }, yaw: 0, tough: true, rail: { to: { x: 6, y: 0, z: -10 }, speed: 1 } },
  { pos: { x: -6, y: 0, z: 2 }, yaw: Math.PI, friendly: 'wounded' },
  { pos: { x: -8, y: 0, z: 2 }, yaw: Math.PI, friendly: 'struck' },
];
const yard = (): WorldView => {
  const units = SPAWNS.map((spawn, id) => ({
    id, yaw: spawn.yaw, height: spawn.tough ? 2.3 : 1.9, hp: 100, shield: 0, alive: true, pos: { ...spawn.pos }, prevPos: { ...spawn.pos },
    dummy: { spawn, tough: !!spawn.tough, railT: 0, railDir: 1, lastHurtTick: 0, friendly: spawn.friendly ?? null },
  })) as unknown as Unit[];
  return { units, unit: (id: number) => units[id], isFrozen: () => false } as unknown as WorldView;
};

/** Every shape hanging in the scene. */
const shapesIn = (scene: THREE.Scene): Set<THREE.BufferGeometry> => {
  const out = new Set<THREE.BufferGeometry>();
  scene.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh) out.add(mesh.geometry);
  });
  return out;
};

describe('the training dummies, yard after yard', () => {
  for (const modelled of [true, false]) {
    it(`leave no shape of their own behind when the yard is left, ${modelled ? 'as the modelled dummies' : 'as the plain dolls'}`, async () => {
      arrives.value = modelled;
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const scene = new THREE.Scene();
      const given = new Set<THREE.BufferGeometry>();
      const stand = async (): Promise<{ dummies: DummyVisuals; shapes: Set<THREE.BufferGeometry> }> => {
        const world = yard();
        const dummies = new DummyVisuals(scene, world);
        await dummies.ready;
        // A frame, as the yard draws its first: the ice is shown small so that its shader is built.
        dummies.update(world, 1, 1 / 60);
        const shapes = shapesIn(scene);
        for (const shape of shapes) shape.addEventListener('dispose', () => given.add(shape));
        return { dummies, shapes };
      };

      const first = await stand();
      expect(scene.children).toHaveLength(SPAWNS.length);
      expect(first.shapes.size).toBeGreaterThan(SPAWNS.length);
      first.dummies.dispose();
      expect(scene.children).toHaveLength(0);
      // Something was made for each dummy alone, and given back.
      expect(given.size).toBeGreaterThan(0);

      const second = await stand();
      // Whatever the first yard did not give back, the second is using: one copy of it, however many yards.
      const kept = [...first.shapes].filter((shape) => !given.has(shape));
      expect(kept.length).toBeGreaterThan(0);
      for (const shape of kept) expect(second.shapes.has(shape), `a ${shape.type} was neither given back nor used again`).toBe(true);
      // And nothing that was given back is still in use.
      for (const shape of second.shapes) expect(given.has(shape)).toBe(false);
      second.dummies.dispose();
      expect(warn).toHaveBeenCalledTimes(modelled ? 0 : SPAWNS.length * 2);
      warn.mockRestore();
    });
  }
});
