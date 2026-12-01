import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { realEyeMoved, realGlobals } from './real';

/** Moves the eye in a straight line for a while and gives back the smear the paving ends up with. */
const run = (speed: number, fps: number, seconds: number, eye: THREE.Vector3, dir = new THREE.Vector2(0, -1)): THREE.Vector2 => {
  const dt = 1 / fps;
  for (let i = 0; i < Math.round(seconds * fps); i++) {
    eye.x += dir.x * speed * dt;
    eye.z += dir.y * speed * dt;
    realEyeMoved(eye, dt);
  }
  return realGlobals.travel.value;
};

describe('the smear that stops paving flickering', () => {
  it('is nothing while the eye stands still', () => {
    const eye = new THREE.Vector3(3, 1.6, 4);
    expect(run(0, 60, 1, eye).length()).toBe(0);
  });

  it('at a run on a sixty-a-second screen, covers one row of cobbles, along the way the eye is going', () => {
    const eye = new THREE.Vector3(3, 1.6, 4);
    run(0, 60, 1, eye);
    const smear = run(5.8, 60, 1, eye);
    // A frame covers 9.7 cm, half a 20 cm row: the smear is twice that, which is what takes the rows out.
    expect(smear.length()).toBeGreaterThan(0.18);
    expect(smear.length()).toBeLessThan(0.21);
    expect(Math.abs(smear.x)).toBeLessThan(1e-6);
    expect(smear.y).toBeLessThan(0);
  });

  it('follows a turn', () => {
    const eye = new THREE.Vector3(0, 1.6, 0);
    const smear = run(5.8, 60, 1, eye, new THREE.Vector2(1, 0));
    expect(smear.x).toBeGreaterThan(0.18);
    expect(Math.abs(smear.y)).toBeLessThan(1e-3);
  });

  it('leaves the paving sharp on a screen fast enough to show the rows moving', () => {
    const eye = new THREE.Vector3(0, 1.6, 0);
    run(0, 240, 1, eye);
    expect(run(5.8, 240, 1, eye).length()).toBe(0);
    expect(run(5.8, 144, 1, eye).length()).toBeLessThan(0.02);
  });

  it('clears soon after the eye stops', () => {
    const eye = new THREE.Vector3(0, 1.6, 0);
    run(5.8, 60, 1, eye);
    expect(run(0, 60, 0.5, eye).length()).toBe(0);
  });

  it('does not take a blink across the map for travel', () => {
    const eye = new THREE.Vector3(0, 1.6, 0);
    run(0, 60, 1, eye);
    eye.set(40, 1.6, -30);
    realEyeMoved(eye, 1 / 60);
    expect(realGlobals.travel.value.length()).toBe(0);
  });

  it('never smears further than two rows of cobbles', () => {
    const eye = new THREE.Vector3(0, 1.6, 0);
    expect(run(30, 30, 1, eye).length()).toBeLessThanOrEqual(0.4 + 1e-9);
  });
});
