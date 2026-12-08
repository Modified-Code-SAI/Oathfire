import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Dropped } from './dropped';

/** A hand holding a blade: a long thin box standing up out of it, thinnest along its own x. */
const held = (): { world: THREE.Scene; hand: THREE.Object3D; blade: THREE.Object3D } => {
  const world = new THREE.Scene();
  const hand = new THREE.Object3D();
  hand.position.set(0, 1.2, 0);
  world.add(hand);
  const blade = new THREE.Group();
  blade.position.set(0.05, 0.1, 0);
  blade.add(new THREE.Mesh(new THREE.BoxGeometry(0.04, 1, 0.2).translate(0, 0.5, 0)));
  hand.add(blade);
  world.updateMatrixWorld(true);
  return { world, hand, blade };
};

const flatGround = (): number => 0;
const DT = 1 / 60;

describe('a weapon let go of', () => {
  it('falls, strikes the ground, slides to a stop and lies flat on its broadest side', () => {
    const { world, blade } = held();
    const drop = new Dropped(blade);
    drop.drop(world, new THREE.Vector3(1.5, 1.5, 0), new THREE.Vector3(0, 0, 7));
    expect(blade.parent).toBe(world);
    let lowest = Infinity;
    for (let t = 0; t < 4; t += DT) {
      drop.update(DT, flatGround);
      lowest = Math.min(lowest, new THREE.Box3().setFromObject(blade).min.y);
    }
    // Never through the ground, and come to rest on it.
    expect(lowest).toBeGreaterThan(-0.01);
    const box = new THREE.Box3().setFromObject(blade);
    expect(box.min.y).toBeCloseTo(0, 2);
    expect(drop.settled).toBe(true);
    // Lying flat: its thinnest side (its own x) points up or down, so it is no higher than it is thick.
    expect(box.max.y - box.min.y).toBeLessThan(0.06);
    // Thrown on, it ended up away from where it was let go of.
    expect(box.getCenter(new THREE.Vector3()).x).toBeGreaterThan(0.5);
  });

  it('sinks away into the ground with the body, and is back in the hand as held', () => {
    const { world, hand, blade } = held();
    const was = { position: blade.position.clone(), quaternion: blade.quaternion.clone() };
    const drop = new Dropped(blade);
    drop.drop(world, new THREE.Vector3(0, 0, 0), new THREE.Vector3(3, 0, 0));
    for (let t = 0; t < 2; t += DT) drop.update(DT, flatGround);
    const lying = blade.position.y;
    for (let t = 0; t < 1; t += DT) drop.update(DT, flatGround, 0.7);
    expect(blade.position.y).toBeCloseTo(lying - 0.7, 2);
    drop.restore();
    expect(drop.loose).toBe(false);
    expect(blade.parent).toBe(hand);
    expect(blade.position.distanceTo(was.position)).toBeLessThan(1e-9);
    expect(blade.quaternion.angleTo(was.quaternion)).toBeLessThan(1e-9);
  });

  it('comes to rest on the ground it is over, a step up included', () => {
    const { world, blade } = held();
    const drop = new Dropped(blade);
    drop.drop(world, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 4));
    // A step 0.9 m high under it.
    for (let t = 0; t < 3; t += DT) drop.update(DT, () => 0.9);
    expect(new THREE.Box3().setFromObject(blade).min.y).toBeCloseTo(0.9, 2);
  });
});
