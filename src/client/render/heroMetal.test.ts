import { existsSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ARMS_METAL, BODY_METAL, HERO_METAL, armsMetalOf, metalOf, shineMetal } from './heroMetal';
import { Skin } from './rig';

/** Builds a material's shader the way the renderer would, without a graphics card. */
const built = (mat: THREE.MeshStandardMaterial) => {
  const shader = {
    uniforms: {} as Record<string, THREE.IUniform>,
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.physical.fragmentShader,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
};

describe('armour that looks like metal', () => {
  it('is only for heroes whose arms are in the game', () => {
    for (const hero of Object.keys(HERO_METAL)) {
      expect(existsSync(`public/assets/heroes/${hero}/fp_male.glb`), hero).toBe(true);
      expect(existsSync(`public/assets/heroes/${hero}/fp_female.glb`), hero).toBe(true);
    }
  });

  it('tells metal from the picture, then makes it smooth and metallic, and leaves the rest alone', () => {
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0 });
    shineMetal(mat, HERO_METAL.templar!);
    const shader = built(mat);
    const fragment = shader.fragmentShader;
    // Told from the painted colour, right after it is read and before anything else changes it.
    expect(fragment.indexOf('gMetal = metalShare( diffuseColor.rgb )')).toBeGreaterThan(fragment.indexOf('#include <map_fragment>'));
    expect(fragment).toContain('roughnessFactor = mix( roughnessFactor, metalShine.x * ( 1.0 + uneven * 0.5 ), gMetal )');
    expect(fragment).toContain('metalnessFactor = mix( metalnessFactor, 0.88, gMetal )');
    expect(shader.uniforms.metalHue!.value.w).toBe(1);
    expect(shader.uniforms.metalGrey!.value.w).toBe(0);
  });

  it('is made once on a material both arms share, so its pieces are not written into the shader twice', () => {
    const mat = new THREE.MeshStandardMaterial();
    shineMetal(mat, HERO_METAL.warrior!);
    shineMetal(mat, HERO_METAL.warrior!);
    const fragment = built(mat).fragmentShader;
    expect(fragment.split('uniform vec4 metalHue;').length).toBe(2);
    expect(fragment.split('gMetal = metalShare').length).toBe(2);
  });

  it('keeps what the material did when built before, and is told apart from a plain one by the renderer', () => {
    const mat = new THREE.MeshStandardMaterial();
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n// grain');
    };
    mat.customProgramCacheKey = () => 'grain';
    shineMetal(mat, HERO_METAL.necromancer!);
    expect(built(mat).fragmentShader).toContain('// grain');
    expect(mat.customProgramCacheKey()).toBe('grain-metal');
  });

  it("shines on a hero's body as others see it, as on their own arms, with one shader for every such body", () => {
    const painted = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
    const plain = new Skin().wear(painted());
    const gilt = new Skin().wear(painted(), HERO_METAL.templar);
    const steel = new Skin().wear(painted(), HERO_METAL.warrior);
    expect(plain.customProgramCacheKey()).toBe('oathfire-skin');
    expect(gilt.customProgramCacheKey()).toBe('oathfire-skin-metal');
    expect(steel.customProgramCacheKey()).toBe(gilt.customProgramCacheKey());
    const fragment = built(gilt).fragmentShader;
    expect(fragment).toContain('gMetal = metalShare( diffuseColor.rgb )');
    // Still the body it was: the team's edge light, the hit flash and the painted relief.
    expect(fragment).toContain('totalEmissiveRadiance += rimColor * rimStrength * rimShare * rimEdge');
    expect(fragment).toContain('uniform float heroRelief;');
    expect(built(plain).fragmentShader).not.toContain('metalShare');
  });

  it("gives a body its own metal where its painting differs from its hero's, its lighter copy too", () => {
    expect(metalOf('cleric', 'cleric_male')).toBe(BODY_METAL.cleric_male);
    expect(metalOf('cleric', 'cleric_male_lod1')).toBe(BODY_METAL.cleric_male);
    // The cleric woman's silver plate shines on her body; her arms in her own view are white sleeves.
    expect(metalOf('cleric', 'cleric_female')).toBe(BODY_METAL.cleric_female);
    expect(metalOf('cleric', 'cleric_female_lod1')).toBe(BODY_METAL.cleric_female);
    expect(armsMetalOf('cleric', 'fp_female')).toBeUndefined();
    expect(armsMetalOf('cleric', 'hands_female')).toBeUndefined();
    expect(metalOf('warrior', 'warrior_female')).toBe(HERO_METAL.warrior);
    expect(metalOf(undefined, 'thrall')).toBeUndefined();
    for (const name of Object.keys(BODY_METAL)) {
      const [hero, body] = name.split('_');
      expect(existsSync(`public/assets/heroes/${hero}/${body}.glb`), name).toBe(true);
    }
  });

  it("gives the pyromancer man's gilt plate and copper arms their shine, and leaves the woman's leather alone", () => {
    expect(metalOf('pyromancer', 'pyromancer_male')).toBe(BODY_METAL.pyromancer_male);
    expect(metalOf('pyromancer', 'pyromancer_female')).toBeUndefined();
    const copper = armsMetalOf('pyromancer', 'fp_male');
    expect(copper).toBeDefined();
    expect(armsMetalOf('pyromancer', 'hands_male')).toBe(copper);
    expect(armsMetalOf('pyromancer', 'fp_female')).toBeUndefined();
    expect(armsMetalOf('pyromancer', 'hands_female')).toBeUndefined();
    // Copper is browner than gilt: its hues start lower, so the whole gauntlet shines and not only its brightest spots.
    expect(copper!.hue![0]).toBeLessThan(BODY_METAL.pyromancer_male!.hue![0]);
  });

  it("gives arms and hands their hero's metal unless their own file is named", () => {
    expect(armsMetalOf('templar', 'fp_male')).toBe(HERO_METAL.templar);
    expect(armsMetalOf('templar', 'hands_male')).toBe(HERO_METAL.templar);
    expect(armsMetalOf('rogue', 'fp_female')).toBeUndefined();
    for (const name of Object.keys(ARMS_METAL)) expect(existsSync(`public/assets/heroes/${name}.glb`), name).toBe(true);
  });
});
