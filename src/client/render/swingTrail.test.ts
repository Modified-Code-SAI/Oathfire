import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SwingTrail, curve } from './swingTrail';

/** A body's frame with a hand at shoulder height and a weapon a metre long in it, pointing forward. */
const armed = (): { frame: THREE.Group; hand: THREE.Object3D; tip: THREE.Object3D; trail: SwingTrail } => {
  const frame = new THREE.Group();
  const hand = new THREE.Object3D();
  hand.position.set(0.3, 1.4, 0);
  frame.add(hand);
  const tip = new THREE.Object3D();
  tip.position.set(0, 0, 1);
  hand.add(tip);
  const trail = new SwingTrail(hand, tip, frame, new THREE.Color(1, 1, 1));
  return { frame, hand, tip, trail };
};

const DT = 1 / 60;

describe('swing trails', () => {
  it('streak behind a weapon swept fast about the body, then fade away', () => {
    const { frame, hand, trail } = armed();
    trail.update(DT, true);
    // A quarter turn of the arm in a tenth of a second: the tip sweeps at about 15 m/s.
    for (let i = 1; i <= 6; i++) {
      hand.rotation.y = (i / 6) * (Math.PI / 2);
      frame.updateMatrixWorld(true);
      trail.update(DT, true);
    }
    expect(trail.length).toBeGreaterThanOrEqual(5);
    expect(trail.mesh.visible).toBe(true);
    // Held still, it is gone within a fifth of a second.
    for (let i = 0; i < 12; i++) trail.update(DT, true);
    expect(trail.length).toBe(0);
    expect(trail.mesh.visible).toBe(false);
  });

  it('leave none while the body only runs and turns with the weapon held still', () => {
    const { frame, trail } = armed();
    for (let i = 0; i < 60; i++) {
      frame.position.z += 8 * DT;
      frame.rotation.y += 6 * DT;
      frame.updateMatrixWorld(true);
      trail.update(DT, true);
      expect(trail.length).toBe(0);
    }
  });

  it('leave none for a slow move of the arm, or while put away', () => {
    const { frame, hand, trail } = armed();
    for (let i = 0; i < 60; i++) {
      // A quarter turn over a second: the tip moves at about 1.6 m/s.
      hand.rotation.y = (i / 60) * (Math.PI / 2);
      frame.updateMatrixWorld(true);
      trail.update(DT, true);
    }
    expect(trail.length).toBe(0);
    for (let i = 0; i < 6; i++) {
      hand.rotation.y = -(i / 6) * (Math.PI / 2);
      frame.updateMatrixWorld(true);
      trail.update(DT, false);
    }
    expect(trail.length).toBe(0);
  });

  it('run its curve through the places it remembers', () => {
    const a = new THREE.Vector3(0, 0, 0), b = new THREE.Vector3(1, 0, 0), c = new THREE.Vector3(2, 1, 0), d = new THREE.Vector3(3, 1, 0);
    const out = new THREE.Vector3();
    expect(curve(out, a, b, c, d, 0).distanceTo(b)).toBeLessThan(1e-9);
    expect(curve(out, a, b, c, d, 1).distanceTo(c)).toBeLessThan(1e-9);
    expect(curve(out, a, b, c, d, 0.5).y).toBeCloseTo(0.5, 5);
  });
});
