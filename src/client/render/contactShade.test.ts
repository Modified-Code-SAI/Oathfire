import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ContactShade } from './contactShade';

const UP = new THREE.Vector3(0, 1, 0);

describe('contact shade', () => {
  it('lays each patch on the ground it is given, sized along and across the way it faces', () => {
    const shade = new ContactShade();
    shade.begin();
    shade.put(new THREE.Vector3(2, 1, 3), UP, new THREE.Vector3(1, 0, 0), 0.4, 0.2, 0.5);
    shade.end();
    expect(shade.mesh.count).toBe(1);
    const m = new THREE.Matrix4();
    shade.mesh.getMatrixAt(0, m);
    // A corner of the patch: 0.4 m ahead along +x, 0.2 m to one side, just above the ground.
    const corner = new THREE.Vector3(1, 0, 1).applyMatrix4(m);
    expect(corner.x).toBeCloseTo(2.4, 5);
    expect(corner.y).toBeCloseTo(1.05, 5);
    expect(Math.abs(corner.z - 3)).toBeCloseTo(0.2, 5);
    expect(shade.strengthOf(0)).toBeCloseTo(0.5, 5);
    shade.dispose();
  });

  it('lies along sloping ground, and leaves out patches too faint to see', () => {
    const shade = new ContactShade();
    const slope = new THREE.Vector3(0, 1, 1).normalize();
    shade.begin();
    shade.put(new THREE.Vector3(0, 0, 0), slope, new THREE.Vector3(0, 0, 1), 1, 1, 0.8);
    shade.put(new THREE.Vector3(5, 0, 0), UP, new THREE.Vector3(0, 0, 1), 1, 1, 0.001);
    shade.end();
    expect(shade.mesh.count).toBe(1);
    const m = new THREE.Matrix4();
    shade.mesh.getMatrixAt(0, m);
    // Its face turned to the slope's up.
    const face = new THREE.Vector3(0, 1, 0).transformDirection(m);
    expect(face.dot(slope)).toBeCloseTo(1, 5);
    shade.dispose();
  });

  it('draws only the patches of this frame, and no more than it holds', () => {
    const shade = new ContactShade();
    shade.begin();
    for (let i = 0; i < 500; i++) shade.put(new THREE.Vector3(i, 0, 0), UP, new THREE.Vector3(0, 0, 1), 0.3, 0.3, 2);
    shade.end();
    expect(shade.mesh.count).toBe(192);
    expect(shade.strengthOf(0)).toBe(1);
    shade.begin();
    shade.end();
    expect(shade.mesh.count).toBe(0);
    shade.dispose();
  });
});
