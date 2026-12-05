import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FIRE_COLOURS, type FlameSpot, Flames } from './flame';
import { realGlobals } from './real';

const bowl: FlameSpot = { x: 4, y: 2.5, z: -7, width: 0.8, height: 1.2, bed: 0.43 };
const shrine: FlameSpot = { x: 0, y: 8.5, z: 0, width: 1.5, height: 2.5, bed: 0.82 };
const torch: FlameSpot = { x: -3, y: 1, z: 2, width: 0.5, height: 0.8, bed: 0 };

describe('fire in the bowls', () => {
  it('draws every fire in one mesh: three tongues each, and a bed of coals where it has one', () => {
    const { mesh } = new Flames([bowl, shrine, torch]);
    const geo = mesh.geometry;
    // Three tongues for each of three fires, a bed for two of them: eleven cards of four corners.
    expect(geo.getAttribute('position').count).toBe(11 * 4);
    expect(geo.index!.count).toBe(11 * 6);
    // Every corner of a fire's cards stands on its bed; the card is laid out about it by the graphics card.
    const pos = geo.getAttribute('position');
    for (let v = 0; v < 4 * 4; v++) expect([pos.getX(v), pos.getY(v), pos.getZ(v)]).toEqual([4, 2.5, -7]);
    expect([pos.getX(16), pos.getY(16), pos.getZ(16)]).toEqual([0, 8.5, 0]);
    expect(mesh.frustumCulled).toBe(false);
    expect(mesh.name).toBe('flames');
  });

  it('lays the coals first and the tall middle tongue last, so it is drawn over the others', () => {
    const { mesh } = new Flames([bowl]);
    const shape = mesh.geometry.getAttribute('shape');
    const extra = mesh.geometry.getAttribute('extra');
    const card = (c: number) => ({ w: shape.getX(c * 4), h: shape.getY(c * 4), layer: shape.getW(c * 4), bed: extra.getX(c * 4), across: extra.getY(c * 4) });
    expect(card(0).layer).toBe(3);
    expect(card(0).bed).toBeCloseTo(0.43);
    const middle = card(3);
    expect(middle.across).toBe(0);
    expect(middle.h).toBeCloseTo(1.2);
    // The side tongues are lower, and stand to either side of the middle.
    expect(card(1).h).toBeLessThan(middle.h);
    expect(card(2).h).toBeLessThan(middle.h);
    expect(card(1).across * card(2).across).toBeLessThan(0);
    // All the cards of one fire burn on the same seed, each its own way by its layer.
    expect(shape.getZ(0)).toBe(shape.getZ(12));
  });

  it('gives each fire its own seed, so neighbouring bowls do not flicker in step', () => {
    const { mesh } = new Flames([bowl, { ...bowl, x: 10 }]);
    const shape = mesh.geometry.getAttribute('shape');
    expect(shape.getZ(0)).not.toBe(shape.getZ(16));
  });

  it('is see-through light that writes no depth, wears the haze, throws no shadow and runs on the shared clock', () => {
    const { mesh, material } = new Flames([bowl]);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    // Weighed by how much flame there is: its light added, a little of what is behind it hidden.
    expect(material.blending).toBe(THREE.CustomBlending);
    expect(material.blendSrc).toBe(THREE.OneFactor);
    expect(material.blendDst).toBe(THREE.OneMinusSrcAlphaFactor);
    expect(material.fog).toBe(true);
    expect(material.uniforms.fogColor).toBeDefined();
    expect(material.uniforms.hazeSun).toBeDefined();
    expect(material.uniforms.hazeGlow).toBeDefined();
    expect(material.fragmentShader).toContain('#include <fog_fragment>');
    expect(mesh.castShadow).toBe(false);
    expect(material.uniforms.flameTime).toBe(realGlobals.time);
  });

  it('only uses pieces of shader three has', () => {
    const { material } = new Flames([bowl]);
    const chunks = THREE.ShaderChunk as Record<string, string>;
    for (const source of [material.vertexShader, material.fragmentShader]) {
      for (const [, name] of source.matchAll(/#include <(\w+)>/g)) expect(chunks[name!], name).toBeTypeOf('string');
    }
  });

  it('burns brighter than white in its heart, for the glow, and deep red at its tips', () => {
    const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    expect(lum(FIRE_COLOURS.heart)).toBeGreaterThan(1.15);
    expect(lum(FIRE_COLOURS.tip)).toBeLessThan(lum(FIRE_COLOURS.body));
    expect(FIRE_COLOURS.tip.r).toBeGreaterThan(FIRE_COLOURS.tip.g * 3);
  });

  it('can burn lower, narrower and in other colours: a fire being lit, dying down, or a team\'s', () => {
    const fire = new Flames([shrine]);
    fire.size(0.5, 0.3);
    expect((fire.material.uniforms.flameSize!.value as THREE.Vector2).toArray()).toEqual([0.5, 0.3]);
    const blue = new THREE.Color(0.3, 0.7, 1.6);
    fire.colours(blue.clone().multiplyScalar(0.4), blue, new THREE.Color(2, 2, 2));
    expect((fire.material.uniforms.flameBody!.value as THREE.Color).equals(blue)).toBe(true);
    // The colours are its own: changing one fire's does not change another's, or the shared fire colours.
    const other = new Flames([bowl]);
    expect((other.material.uniforms.flameBody!.value as THREE.Color).equals(FIRE_COLOURS.body)).toBe(true);
    expect(FIRE_COLOURS.body.equals(blue)).toBe(false);
  });

  it('draws nothing for no fires', () => {
    expect(new Flames([]).mesh.visible).toBe(false);
  });
});
