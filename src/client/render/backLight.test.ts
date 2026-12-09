import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BACK_LIGHT, addBackLight, setBackLight } from './backLight';

/** A standard material's shader as three hands it to `onBeforeCompile`. */
const standard = (): THREE.WebGLProgramParametersWithUniforms =>
  ({ uniforms: {}, fragmentShader: THREE.ShaderLib.standard.fragmentShader, vertexShader: THREE.ShaderLib.standard.vertexShader }) as unknown as THREE.WebGLProgramParametersWithUniforms;

describe('the low sun lighting heroes from behind', () => {
  it('adds the back light once, after the sun is lit and its shadow known, and nowhere else', () => {
    const shader = standard();
    addBackLight(shader);
    const f = shader.fragmentShader;
    expect(f).not.toContain('#include <lights_fragment_begin>');
    expect(f.split('UNROLLED_LOOP_INDEX == 0').length).toBe(2);
    const dir = f.indexOf('NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
    const shadow = f.indexOf('getShadow( directionalShadowMap', dir);
    const back = f.indexOf('UNROLLED_LOOP_INDEX == 0');
    const rect = f.indexOf('NUM_RECT_AREA_LIGHTS > 0');
    expect(dir).toBeGreaterThan(0);
    expect(back).toBeGreaterThan(shadow);
    expect(back).toBeLessThan(rect);
    // It reads the body's shape before the painted relief tips it.
    expect(f.indexOf('vec3 backNormal = normal;')).toBeLessThan(back);
    expect(shader.uniforms.backLight).toBeDefined();
  });

  it('is shared by every hero and can be turned down', () => {
    const a = standard(), b = standard();
    addBackLight(a);
    addBackLight(b);
    expect(a.uniforms.backLight).toBe(b.uniforms.backLight);
    const value = (a.uniforms.backLight as { value: THREE.Vector4 }).value;
    expect(value.toArray()).toEqual([BACK_LIGHT.strength, BACK_LIGHT.power, BACK_LIGHT.wrap, BACK_LIGHT.lift]);
    setBackLight({ strength: 0 });
    expect(value.toArray()).toEqual([0, BACK_LIGHT.power, BACK_LIGHT.wrap, BACK_LIGHT.lift]);
    setBackLight(BACK_LIGHT);
    expect(value.x).toBe(BACK_LIGHT.strength);
  });

  it('lights dark armour too, not only pale cloth', () => {
    const shader = standard();
    addBackLight(shader);
    expect(shader.fragmentShader).toContain('mix( material.diffuseColor, vec3( 1.0 ), backLight.w )');
    expect(BACK_LIGHT.lift).toBeGreaterThan(0);
  });
});
