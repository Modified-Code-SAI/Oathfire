import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { heroRelief, heroSurface, setHeroRelief } from './heroSurface';
import { DEFAULT_MOOD } from './mood';
import { Skin } from './rig';

const standard = THREE.ShaderLib.standard;

const compile = (mat: THREE.Material, fragmentShader = standard.fragmentShader): THREE.WebGLProgramParametersWithUniforms => {
  const shader = { vertexShader: standard.vertexShader, fragmentShader, uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);
  return shader;
};

const painted = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ map: new THREE.Texture() });

describe('the painted relief on the heroes', () => {
  it('tips the surface after three has worked out its facing, before the light is worked out', () => {
    const fragment = compile(heroSurface(painted())).fragmentShader;
    const maps = fragment.indexOf('#include <normal_fragment_maps>');
    const tip = fragment.indexOf('normal = normalize( abs( det ) * normal');
    expect(maps).toBeGreaterThan(0);
    expect(tip).toBeGreaterThan(maps);
    expect(fragment.indexOf('#include <lights_fragment_begin>')).toBeGreaterThan(tip);
    // Measured on the body, from the dot's true size there, not per dot on screen.
    expect(fragment).toContain('vec3 px = dFdx( - vViewPosition ), py = dFdy( - vViewPosition );');
    expect(fragment).not.toContain('normalize( dFdx(');
  });

  it('keeps what the skin already does: the team rim and the hit flash', () => {
    const skin = new Skin();
    const mat = skin.wear(painted());
    const shader = compile(mat);
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance += rimColor * rimStrength * rimEdge');
    expect(shader.fragmentShader).toContain('normal = normalize( abs( det ) * normal');
    expect(Object.keys(shader.uniforms)).toEqual(expect.arrayContaining(['rimColor', 'rimStrength', 'hitFlash', 'heroRelief']));
    expect(mat.map!.anisotropy).toBe(16);
  });

  it('dresses a shared material once, however many copies of a hero are stood up', () => {
    const mat = painted();
    heroSurface(mat);
    heroSurface(mat);
    const fragment = compile(mat).fragmentShader;
    expect(fragment.split('uniform float heroRelief;').length).toBe(2);
  });

  it('has one depth for every hero, set by the look, and Golden Hour gives a few millimetres', () => {
    const one = heroSurface(painted()), two = new Skin().wear(painted());
    setHeroRelief(0.003);
    expect((compile(one).uniforms as Record<string, { value: number }>).heroRelief!.value).toBe(0.003);
    expect(two.userData.heroRelief).toBe(one.userData.heroRelief);
    expect(heroRelief()).toBe(0.003);
    const golden = DEFAULT_MOOD.realm?.heroRelief ?? 0;
    expect(golden).toBeGreaterThan(0.001);
    expect(golden).toBeLessThan(0.01);
    setHeroRelief(0);
  });

  it('says so if three changes the shader it is built on', () => {
    const mat = heroSurface(painted());
    expect(() => compile(mat, standard.fragmentShader.replace('#include <normal_fragment_maps>', ''))).toThrow(/heroSurface\.ts/);
  });
});
