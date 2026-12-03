import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Skin } from './rig';
import { HERO_ORDER, OUTLINE_ORDER, addOutline, orderHero, outlineMaterial } from './xray';

/** A small skinned body: one bone, a box, and a lighter copy hidden as the heroes' files have. */
const body = (): { root: THREE.Group; full: THREE.SkinnedMesh; light: THREE.SkinnedMesh; hand: THREE.Bone } => {
  const root = new THREE.Group();
  const bone = new THREE.Bone(), hand = new THREE.Bone();
  bone.add(hand);
  const skeleton = new THREE.Skeleton([bone, hand]);
  const make = (name: string): THREE.SkinnedMesh => {
    const geo = new THREE.BoxGeometry(0.5, 1.8, 0.3);
    const n = geo.getAttribute('position').count;
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
    const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
    mesh.name = name;
    mesh.add(bone);
    mesh.bind(skeleton);
    return mesh;
  };
  const full = make('hero'), light = make('hero_lod1');
  light.visible = false;
  root.add(full, light);
  return { root, full, light, hand };
};

const outline = () => ({ color: { value: new THREE.Color(0x5cbcff) }, strength: { value: 0.9 } });

describe('friends seen through walls', () => {
  it('gives the shown mesh a twin on the same bones, from its lighter copy, drawn only where something is nearer', () => {
    const { root, full, light } = body();
    const twins = addOutline(root, outline());
    expect(twins).toHaveLength(1);
    const twin = twins[0]!;
    expect(twin.geometry).toBe(light.geometry);
    expect(twin.skeleton.bones).toEqual(full.skeleton.bones);
    expect(twin.parent).toBe(full.parent);
    const mat = twin.material as THREE.ShaderMaterial;
    expect(mat.depthFunc).toBe(THREE.GreaterDepth);
    expect(mat.depthWrite).toBe(false);
    expect(mat.blending).toBe(THREE.AdditiveBlending);
    // Drawn with the solid things, so the draw order below holds.
    expect(mat.transparent).toBe(false);
    expect(twin.castShadow).toBe(false);
    expect(mat.vertexShader).toContain('#include <skinning_vertex>');
  });

  it('uses the shown mesh itself when a body has no lighter copy', () => {
    const { root, full, light } = body();
    light.removeFromParent();
    const [twin] = addOutline(root, outline());
    expect(twin!.geometry).toBe(full.geometry);
  });

  it('draws the world, then the outlines, then the heroes and what they hold', () => {
    const { root, full, hand } = body();
    const [twin] = addOutline(root, outline());
    const sword = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 1, 0.05)));
    hand.add(sword);
    orderHero(root);
    expect(OUTLINE_ORDER).toBeGreaterThan(2);
    expect(HERO_ORDER).toBeGreaterThan(OUTLINE_ORDER);
    expect(twin!.renderOrder).toBe(OUTLINE_ORDER);
    expect(full.renderOrder).toBe(HERO_ORDER);
    expect(sword.children[0]!.renderOrder).toBe(HERO_ORDER);
  });

  it('shares one colour and strength across a body, fading with it', () => {
    const { root } = body();
    const skin = new Skin();
    skin.showThroughWalls(root, 0x5cbcff, 0.9);
    const twin = root.getObjectByName('outline') as THREE.SkinnedMesh;
    const uniforms = (twin.material as THREE.ShaderMaterial).uniforms;
    expect(uniforms.outlineStrength).toBe(skin.outline.strength);
    expect(uniforms.outlineStrength!.value).toBeCloseTo(0.9, 6);
    skin.setOpacity(0.32);
    expect(uniforms.outlineStrength!.value).toBeCloseTo(0.9 * 0.32, 6);
    skin.setOpacity(0);
    expect(uniforms.outlineStrength!.value).toBe(0);
    skin.setOpacity(1);
    expect(uniforms.outlineStrength!.value).toBeCloseTo(0.9, 6);
  });

  it('is brightest at the body\'s edges', () => {
    const mat = outlineMaterial(outline());
    expect(mat.fragmentShader).toContain('pow( 1.0 - facing, 2.0 )');
    expect(mat.fragmentShader).toMatch(/0\.12 \+ 0\.88 \* edge/);
  });
});
