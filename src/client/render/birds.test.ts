import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FLOCK, makeBirds } from './birds';
import { DEFAULT_MOOD } from './mood';
import { realGlobals } from './real';

const sun = (): THREE.DirectionalLight => new THREE.DirectionalLight(0xffd9a8, 3);
const way = new THREE.Vector3(-0.44, 0.72, 0.5);
const sky = new THREE.Color(0.3, 0.38, 0.5);
const middle = new THREE.Vector2(0, 0);

describe('birds wheeling over the map', () => {
  it('is one mesh of birds, eight triangles each, in flocks that start high over the map', () => {
    const { mesh } = makeBirds(2 * FLOCK + 3, middle, 44, sun(), way, sky);
    const geo = mesh.geometry;
    const birds = 2 * FLOCK + 3;
    expect(geo.getAttribute('position').count).toBe(birds * 8 * 3);
    const bird = geo.getAttribute('bird');
    // Every corner of a bird shares its flock's place and its own seed.
    for (let v = 0; v < 24; v++) expect(bird.getW(v)).toBe(bird.getW(0));
    // Three flocks, the last of three birds, every one high above the tallest roof.
    const flocks = new Set(Array.from({ length: birds }, (_, b) => Math.floor(bird.getW(b * 24))));
    expect([...flocks]).toEqual([0, 1, 2]);
    for (let b = 0; b < birds; b++) expect(bird.getZ(b * 24)).toBeGreaterThanOrEqual(44);
    // The first flock circles close to the middle of the map.
    expect(Math.hypot(bird.getX(0), bird.getY(0))).toBeLessThanOrEqual(8.0001);
    expect(mesh.frustumCulled).toBe(false);
    expect(mesh.name).toBe('birds');
  });

  it('gives each bird of a flock its own place in it', () => {
    const { mesh } = makeBirds(FLOCK, middle, 44, sun(), way, sky);
    const bird = mesh.geometry.getAttribute('bird');
    const ranks = Array.from({ length: FLOCK }, (_, b) => Math.floor((bird.getW(b * 24) % 1) * FLOCK));
    expect(ranks).toEqual(Array.from({ length: FLOCK }, (_, b) => b));
  });

  it('has wings that beat and a body that does not', () => {
    const { mesh } = makeBirds(1, middle, 44, sun(), way, sky);
    const shape = mesh.geometry.getAttribute('shape');
    const flaps = new Set(Array.from({ length: shape.count }, (_, v) => shape.getW(v)));
    expect([...flaps].sort()).toEqual([0, 0.5, 1]);
    const span = Math.max(...Array.from({ length: shape.count }, (_, v) => shape.getX(v))) * 2;
    expect(span).toBeGreaterThan(0.6);
    expect(span).toBeLessThan(1.5);
  });

  it('is solid, wears the haze, and throws and takes no shadow', () => {
    const { mesh, material } = makeBirds(FLOCK, middle, 44, sun(), way, sky);
    expect(material.transparent).toBe(false);
    expect(material.side).toBe(THREE.DoubleSide);
    expect(material.fog).toBe(true);
    expect(material.uniforms.fogColor).toBeDefined();
    expect(material.uniforms.hazeGlow).toBeDefined();
    expect(material.fragmentShader).toContain('#include <fog_fragment>');
    expect(mesh.castShadow).toBe(false);
    expect(mesh.receiveShadow).toBe(false);
  });

  it('only uses pieces of shader three has, and no word GLSL keeps for itself', () => {
    const { material } = makeBirds(FLOCK, middle, 44, sun(), way, sky);
    const chunks = THREE.ShaderChunk as Record<string, string>;
    for (const source of [material.vertexShader, material.fragmentShader]) {
      for (const [, name] of source.matchAll(/#include <(\w+)>/g)) expect(chunks[name!], name).toBeTypeOf('string');
      expect(source).not.toMatch(/\b(?:float|vec3|vec2|vec4) (?:out|in|half|input|output|filter|sample)\b/);
    }
  });

  it('is lit by the sun as a white wall is, and by the sky', () => {
    const light = sun();
    const { material } = makeBirds(FLOCK, middle, 44, light, way, sky);
    const expected = light.color.clone().multiplyScalar(light.intensity / Math.PI);
    expect((material.uniforms.birdLight!.value as THREE.Color).equals(expected)).toBe(true);
    expect((material.uniforms.birdSky!.value as THREE.Color).equals(sky)).toBe(true);
    expect((material.uniforms.birdSun!.value as THREE.Vector3).length()).toBeCloseTo(1, 6);
  });

  it('moves on the clock every leaf and cloth reads, with no work per bird each frame', () => {
    const { material, mesh } = makeBirds(FLOCK, middle, 44, sun(), way, sky);
    expect(material.uniforms.birdTime).toBe(realGlobals.time);
    expect((mesh.geometry.getAttribute('bird') as THREE.BufferAttribute).usage).toBe(THREE.StaticDrawUsage);
  });

  it('gives the same birds every time, so pictures can be compared, and none when there are none', () => {
    const a = makeBirds(20, middle, 44, sun(), way, sky).mesh.geometry.getAttribute('bird').array;
    const b = makeBirds(20, middle, 44, sun(), way, sky).mesh.geometry.getAttribute('bird').array;
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(makeBirds(0, middle, 44, sun(), way, sky).mesh.visible).toBe(false);
  });

  it('is in the Golden Hour look', () => {
    expect(DEFAULT_MOOD.realm.birds).toBeGreaterThan(0);
  });
});
