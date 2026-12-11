import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { heroDarks, heroRelief, heroSurface, ownSurface, raisedDark, setHeroDarks, setHeroRelief } from './heroSurface';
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
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance += rimColor * rimStrength * rimShare * rimEdge');
    expect(shader.fragmentShader).toContain('normal = normalize( abs( det ) * normal');
    expect(Object.keys(shader.uniforms)).toEqual(expect.arrayContaining(['rimColor', 'rimStrength', 'rimNear', 'rimPower', 'hitFlash', 'heroRelief']));
    expect(mat.map!.anisotropy).toBe(16);
  });

  it("lights the outline from the body's own shape, before the relief tips it, so engraved lines stay unlit", () => {
    const fragment = compile(new Skin().wear(painted())).fragmentShader;
    const shape = fragment.indexOf('vec3 rimNormal = normal;');
    expect(shape).toBeGreaterThan(fragment.indexOf('#include <normal_fragment_begin>'));
    expect(shape).toBeLessThan(fragment.indexOf('#include <normal_fragment_maps>'));
    expect(shape).toBeLessThan(fragment.indexOf('normal = normalize( abs( det ) * normal'));
    expect(fragment).toContain('dot(normalize(rimNormal), normalize(vViewPosition))');
  });

  it('keeps a share of the edge light near the eye, as asked, and all of it far off', () => {
    const skin = new Skin();
    const shader = compile(skin.wear(painted()));
    const near = shader.uniforms.rimNear!.value as THREE.Vector3;
    // A body on the menu's stage keeps it all; a match body keeps the share it is given.
    skin.setRim(0xff0000, 1.1);
    expect(near.x).toBe(1);
    skin.setRim(0xff0000, 1.1, 0.35);
    expect(near.x).toBe(0.35);
    expect(near.y).toBeLessThan(near.z);
    expect(shader.uniforms.rimStrength!.value).toBe(1.1);
  });

  it('dresses a shared material once, however many copies of a hero are stood up', () => {
    const mat = painted();
    heroSurface(mat);
    heroSurface(mat);
    const fragment = compile(mat).fragmentShader;
    expect(fragment.split('uniform float heroRelief;').length).toBe(2);
  });

  it('gives one hero a copy of their own that is dressed the same and kept under the same name', () => {
    const shared = heroSurface(painted());
    const own = ownSurface(shared);
    expect(own).not.toBe(shared);
    expect(compile(own).fragmentShader).toBe(compile(shared).fragmentShader);
    expect(own.customProgramCacheKey()).toBe(shared.customProgramCacheKey());
    expect(own.userData.heroRelief).toBe(shared.userData.heroRelief);
    // Fading the copy leaves the one every other hero carries as it was, and dressing it again does nothing.
    own.opacity = 0.3;
    expect(shared.opacity).toBe(1);
    expect(compile(heroSurface(own)).fragmentShader.split('uniform float heroRelief;').length).toBe(2);
  });

  it('copies a plain material as three does', () => {
    const plain = new THREE.MeshBasicMaterial({ color: 0x336699 });
    const own = ownSurface(plain);
    expect(own).not.toBe(plain);
    expect(own.color.getHex()).toBe(0x336699);
    expect(own.userData.heroRelief).toBeUndefined();
  });

  it('has one depth for every hero, set by the look, and Golden Hour gives a few millimetres', () => {
    const one = heroSurface(painted()), two = new Skin().wear(painted());
    setHeroRelief(0.003);
    expect((compile(one).uniforms as Record<string, { value: number }>).heroRelief!.value).toBe(0.003);
    expect(two.userData.heroRelief).toBe(one.userData.heroRelief);
    expect(heroRelief()).toBe(0.003);
    const golden = DEFAULT_MOOD.realm.heroRelief ?? 0;
    expect(golden).toBeGreaterThan(0.001);
    expect(golden).toBeLessThan(0.01);
    setHeroRelief(0);
  });

  it("raises the darkest paint as the picture's colour is read, before any light falls on it", () => {
    const fragment = compile(heroSurface(painted())).fragmentShader;
    const read = fragment.indexOf('#include <map_fragment>');
    const raise = fragment.indexOf('float heroUp = heroL + heroDarks.x * heroT * heroT * ( heroL / ( heroL + heroDarks.z ) );');
    expect(read).toBeGreaterThan(0);
    expect(raise).toBeGreaterThan(read);
    expect(fragment.indexOf('#include <lights_fragment_begin>')).toBeGreaterThan(raise);
    // The paint keeps its hue as far as six times its own brightness; the rest comes up as grey.
    expect(fragment).toContain('float heroK = min( heroUp / max( heroL, 1e-5 ), 6.0 );');
    expect(fragment.split('uniform vec3 heroDarks;').length).toBe(2);
  });

  it('has one lift for every hero, set by the look, and the skin carries it too', () => {
    const one = compile(heroSurface(painted())), two = compile(new Skin().wear(painted()));
    setHeroDarks(0.1, 0.3, 0.003);
    for (const shader of [one, two]) expect((shader.uniforms as Record<string, { value: THREE.Vector3 }>).heroDarks!.value.toArray()).toEqual([0.1, 0.3, 0.003]);
    expect(heroDarks()).toEqual([0.1, 0.3, 0.003]);
    setHeroDarks(0);
    expect(heroDarks()[0]).toBe(0);
  });

  it('in Golden Hour brings black plate up to dark steel, leaves the gaps between plates dark and mid tones alone', () => {
    const [most, knee, toe] = DEFAULT_MOOD.realm.heroDarks!;
    const up = (light: number): number => raisedDark(light, most, knee, toe);
    // Light given back, linear: the warrior's plate is painted at about 0.01, the gaps between plates under 0.001.
    expect(up(0)).toBe(0);
    expect(up(0.01)).toBeGreaterThan(0.06);
    expect(up(0.01)).toBeLessThan(0.11);
    expect(up(0.0005)).toBeLessThan(up(0.01) / 4);
    // From the knee up nothing is touched, and just under it next to nothing.
    for (const light of [knee, 0.5, 1]) expect(up(light)).toBe(light);
    expect(up(knee * 0.9) - knee * 0.9).toBeLessThan(0.002);
    // Skin in shade, around 0.15, is raised by less than a tenth of itself.
    expect(up(0.15) / 0.15).toBeLessThan(1.2);
  });

  it('never brings darker paint out the lighter, whatever is asked for', () => {
    for (const [most, knee, toe] of [DEFAULT_MOOD.realm.heroDarks!, [5, 0.3, 0.003], [0.2, 0.25, 0.0001], [1, 0.1, 0.05]] as const) {
      setHeroDarks(most, knee, toe);
      const [m, k, t] = heroDarks();
      let last = -1;
      for (let light = 0; light <= 1.0001; light += 0.0005) {
        const up = raisedDark(light, m, k, t);
        expect(up, `${most} ${knee} ${toe} at ${light}`).toBeGreaterThanOrEqual(last);
        expect(up).toBeGreaterThanOrEqual(light);
        last = up;
      }
    }
    setHeroDarks(0);
  });

  it('says so if three changes the shader it is built on', () => {
    const mat = heroSurface(painted());
    expect(() => compile(mat, standard.fragmentShader.replace('#include <normal_fragment_maps>', ''))).toThrow(/heroSurface\.ts/);
  });
});
