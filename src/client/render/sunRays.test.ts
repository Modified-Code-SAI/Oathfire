import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { SunRays, setSunRays } from './sunRays';

const toSun = new THREE.Vector3(-0.72, 0.4, 0.4).normalize();

/** An eye at the origin looking `turn` radians away from the sun, level with the horizon. */
const looking = (turn: number): THREE.PerspectiveCamera => {
  const camera = new THREE.PerspectiveCamera(71, 16 / 9, 0.1, 900);
  const flat = Math.atan2(-toSun.x, -toSun.z);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(0, flat + turn, 0);
  camera.updateMatrixWorld();
  return camera;
};

describe('rays of sunlight', () => {
  afterEach(() => setSunRays(toSun, 0, 0));

  it('are full looking at the sun and fade out as the eye turns away', () => {
    setSunRays(toSun, 0.35, 0.9);
    const rays = new SunRays(1280, 720);
    // Level with the horizon, the sun is 26 degrees up: inside the 30 that are full.
    expect(rays.strength(looking(0))).toBeCloseTo(0.35, 5);
    const half = rays.strength(looking(0.8));
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(0.35);
    expect(rays.strength(looking(1.4))).toBe(0);
    expect(rays.strength(looking(Math.PI))).toBe(0);
    rays.dispose();
  });

  it('are off where the look has none', () => {
    setSunRays(toSun, 0, 0.9);
    const rays = new SunRays(1280, 720);
    expect(rays.strength(looking(0))).toBe(0);
    setSunRays(toSun, 0.35, 0);
    expect(rays.strength(looking(0))).toBe(0);
    rays.dispose();
  });

  it('are drawn at a quarter of the screen each way', () => {
    const rays = new SunRays(5120, 1440) as unknown as { a: THREE.WebGLRenderTarget; hands: THREE.WebGLRenderTarget; setSize(w: number, h: number): void };
    expect([rays.a.width, rays.a.height]).toEqual([1280, 360]);
    rays.setSize(1281, 721);
    expect([rays.a.width, rays.a.height]).toEqual([321, 181]);
    expect([rays.hands.width, rays.hands.height]).toEqual([321, 181]);
  });

  it('take on the colour of the sunlit air, lightened toward white', () => {
    setSunRays(toSun, 0.35, 0.9, 0xffb46a);
    const rays = new SunRays(1280, 720) as unknown as { openSky: THREE.ShaderMaterial };
    const tint = rays.openSky.uniforms.tint!.value as THREE.Color;
    expect(tint.r).toBeCloseTo(1, 5);
    expect(tint.g).toBeLessThan(1);
    expect(tint.b).toBeLessThan(tint.g);
    expect(tint.b).toBeGreaterThan(0.4);
  });
});
