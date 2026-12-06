import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { billowMap } from './billow';
import { WALL_HITS, WALL_RING_LIFE, WallLight, keptWallLight } from './lightwall';

describe('a wall of light', () => {
  it('is drawn as light added over what is behind it, from both sides, in one go', () => {
    const { material } = new WallLight([1, 0.42, 0.16]);
    expect(material.name).toBe('wall-light');
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.side).toBe(THREE.DoubleSide);
    expect(material.forceSinglePass).toBe(true);
    expect(material.blending).toBe(THREE.AdditiveBlending);
    expect(material.toneMapped).toBe(false);
    // Its light is read from the same soft noise as smoke and flame, so no picture of its own is made.
    expect(material.uniforms.billowMap!.value).toBe(billowMap());
    expect((material.uniforms.wallColor!.value as THREE.Color).toArray()).toEqual([1, 0.42, 0.16]);
  });

  it('is the one shader for every wall, friend or foe, so none is built in the middle of a fight', () => {
    const friend = new WallLight([1, 0.8, 0.4]).material, foe = new WallLight([1, 0.42, 0.16]).material;
    expect(friend.vertexShader).toBe(foe.vertexShader);
    expect(friend.fragmentShader).toBe(foe.fragmentShader);
    expect(friend.fragmentShader).toContain(`uniform vec4 wallHits[${WALL_HITS}]`);
  });

  it('keeps one wall for good, so its shader is never let go between one wall and the next', () => {
    const kept = keptWallLight();
    expect(keptWallLight()).toBe(kept);
    // Effects that fade throw their materials away, all but those marked shared.
    expect(kept.userData.shared).toBe(true);
    expect(kept.fragmentShader).toBe(new WallLight([1, 0.42, 0.16]).material.fragmentShader);
  });

  it('streams rays up from its foot under a frayed crest, thins them close behind it, and thickens at a slant', () => {
    const frag = new WallLight([1, 1, 1]).material.fragmentShader;
    expect(frag).toMatch(/rays = texture2D\(billowMap, vec2\(p\.x \* [\d.]+, p\.y \* [\d.]+ - wallTime/);
    expect(frag).toContain('crestAt');
    expect(frag).toContain('1.0 - 0.9 * wallClose');
    expect(frag).toContain('slant * slant');
    // Two reads of the noise a dot, and no more.
    expect(frag.match(/texture2D\(/g)).toHaveLength(2);
  });

  it('is laid out in metres as drawn, and breaks up only as it goes', () => {
    const light = new WallLight([1, 1, 1]);
    const u = light.material.uniforms;
    light.frame(7, 2.5, 0.4, 3, 1, 0.25);
    expect((u.wallSize!.value as THREE.Vector2).toArray()).toEqual([7, 2.5]);
    expect(u.wallStrength!.value).toBe(0.4);
    expect(u.wallTime!.value).toBe(3);
    expect(u.wallClose!.value).toBe(0.25);
    // Whole, its break-up lies above its crest, where nothing of it is.
    expect(u.wallLife!.value).toBeGreaterThan(1.1);
    light.frame(7, 4, 0.4, 3, 0.5);
    expect(u.wallLife!.value).toBeCloseTo(0.6);
    light.frame(7, 4, 0.4, 3, -0.2);
    expect(u.wallLife!.value).toBe(0);
  });

  it('sends a ring out over itself from each blow, the newest taking the place of the oldest', () => {
    const light = new WallLight([1, 1, 1]);
    const hits = light.material.uniforms.wallHits!.value as THREE.Vector4[];
    expect(hits).toHaveLength(WALL_HITS);
    expect(light.running).toBe(0);
    light.struck(1.5, 2, 3);
    expect(hits[0]!.toArray()).toEqual([1.5, 2, 0, 1]);
    light.age(0.1);
    expect(hits[0]!.z).toBeCloseTo(0.1);
    for (let i = 1; i <= WALL_HITS; i++) light.struck(i, 1, 0.5);
    expect(light.running).toBe(WALL_HITS);
    expect(hits[0]!.x).toBe(WALL_HITS);
    expect(hits[0]!.z).toBe(0);
    // A glancing blow still shows a little.
    light.struck(0, 0, 0);
    expect(hits[1]!.w).toBeGreaterThan(0);
    light.age(WALL_RING_LIFE);
    expect(light.running).toBe(0);
  });
});
