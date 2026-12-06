import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { billowMap } from './billow';
import { beamMaterial, shaftMaterial, shellMaterial } from './lightShapes';

/** What three hands a material's `onBeforeCompile`: the plain coloured material's own code and uniforms. */
const compiled = (material: THREE.Material): THREE.WebGLProgramParametersWithUniforms => {
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.basic.vertexShader,
    fragmentShader: THREE.ShaderLib.basic.fragmentShader,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, null as unknown as THREE.WebGLRenderer);
  return shader;
};

describe('shafts, shells and beams of light', () => {
  it('are added as light, from both sides, in one go', () => {
    for (const material of [shaftMaterial([1, 0.9, 0.6], 0.5).material, shellMaterial([1, 0.9, 0.6], 0.3), beamMaterial([1, 0.9, 0.6], [1, 1, 1], 0.6).material]) {
      expect(material.blending).toBe(THREE.AdditiveBlending);
      expect(material.depthWrite).toBe(false);
      expect(material.side).toBe(THREE.DoubleSide);
      expect(material.forceSinglePass).toBe(true);
      expect(material.toneMapped).toBe(false);
    }
  });

  it('are each drawn with one program, whatever their colour, so none is built again in the middle of play', () => {
    // Three's own material, told apart by a name of its own and not by its code (see keepShaders.ts).
    const a = shaftMaterial([1, 0, 0], 0.5), b = shaftMaterial([0, 0, 1], 0.2, true);
    expect(a.material).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(a.material.customProgramCacheKey()).toBe(b.material.customProgramCacheKey());
    expect(shellMaterial([1, 0, 0], 0.5).customProgramCacheKey()).toBe(shellMaterial([0, 1, 0], 0.1).customProgramCacheKey());
    expect(a.material.customProgramCacheKey()).not.toBe(shellMaterial([1, 0, 0], 0.5).customProgramCacheKey());
    expect(compiled(a.material).fragmentShader).toBe(compiled(b.material).fragmentShader);
    const c = beamMaterial([1, 0, 0], [1, 1, 1], 0.5), d = beamMaterial([0, 1, 0], [0, 0, 1], 0.9);
    expect(c.material.customProgramCacheKey()).toBe(d.material.customProgramCacheKey());
    expect(c.material.customProgramCacheKey()).not.toBe(a.material.customProgramCacheKey());
    expect(c.material.customProgramCacheKey()).not.toBe(shellMaterial([1, 0, 0], 0.5).customProgramCacheKey());
    expect(compiled(c.material).fragmentShader).toBe(compiled(d.material).fragmentShader);
  });

  it('draw a shaft soft at its sides, bright at its foot, fading as it rises, with streaks that run up or fall', () => {
    const rising = shaftMaterial([1, 0.9, 0.6], 0.5);
    const shader = compiled(rising.material);
    expect(shader.fragmentShader).toContain('pow( shaftFacing, 1.7 )');
    expect(shader.fragmentShader).toContain('shaftFoot = exp( - shaftUp * 1.4 )');
    expect(shader.fragmentShader).toContain('pow( 1.0 - vLightUv.y, 1.2 )');
    // One read of the noise a dot.
    expect(shader.fragmentShader.match(/texture2D\( billowMap/g)).toHaveLength(1);
    expect((shader.uniforms.billowMap as THREE.IUniform).value).toBe(billowMap());
    expect((shader.uniforms.shaftFall as THREE.IUniform).value).toBe(1);
    expect((compiled(shaftMaterial([1, 1, 1], 0.5, true).material).uniforms.shaftFall as THREE.IUniform).value).toBe(-1);
    // Its height is its own, set as it grows.
    rising.height.value = 9;
    expect((shader.uniforms.shaftHeight as THREE.IUniform).value).toBe(9);
  });

  it('draw a shell all but clear where it faces the eye and bright at its edges', () => {
    const shader = compiled(shellMaterial([1, 0.9, 0.6], 0.3));
    expect(shader.fragmentShader).toContain('shellRim = pow( 1.0 - shellFacing, 2.4 )');
    expect(shader.fragmentShader).toContain('( 0.18 + 1.6 * shellRim )');
    expect(shader.fragmentShader.match(/texture2D\( billowMap/g)).toHaveLength(1);
    expect(shader.vertexShader).toContain('vLightNormal = normalize( normalMatrix * normal );');
    // Its edge may be of a colour of its own: the face's, unless told otherwise.
    expect((shader.uniforms.shellEdge as THREE.IUniform<THREE.Color>).value.toArray()).toEqual([1, 0.9, 0.6]);
    const gilt = compiled(shellMaterial([0.45, 0.95, 0.85], 0.4, [0.95, 0.8, 0.35]));
    expect((gilt.uniforms.shellEdge as THREE.IUniform<THREE.Color>).value.toArray()).toEqual([0.95, 0.8, 0.35]);
  });

  it('draw a beam pale at its heart and soft at its sides, however it is looked along, with pulses running the way it pours', () => {
    const beam = beamMaterial([0.45, 0.95, 0.85], [0.96, 1, 0.9], 0.6);
    const shader = compiled(beam.material);
    // Measured square to the way it runs, so a beam looked along from the hand that pours it does not vanish.
    expect(shader.vertexShader).toContain('vBeamAxis = normalize( ( modelViewMatrix * vec4( 0.0, 0.0, 1.0, 0.0 ) ).xyz );');
    expect(shader.fragmentShader).toContain('abs( dot( normalize( vLightNormal ), beamEye ) ) / beamSide');
    expect(shader.fragmentShader).toContain('pow( beamFacing, 1.4 )');
    expect(shader.fragmentShader).toContain('mix( diffuseColor.rgb, beamHot, beamHeart * 0.85 )');
    expect(shader.fragmentShader).toContain('- lightTime * 1.6');
    // Thin near the eye, never gone.
    expect(shader.fragmentShader).toContain('0.3 + 0.7 * smoothstep( 0.5, 2.5, length( vLightView ) )');
    expect(shader.fragmentShader.match(/texture2D\( billowMap/g)).toHaveLength(1);
    expect((shader.uniforms.beamHot as THREE.IUniform<THREE.Color>).value.toArray()).toEqual([0.96, 1, 0.9]);
    // Its length is its own, set as it is drawn.
    beam.length.value = 9;
    expect((shader.uniforms.beamLength as THREE.IUniform).value).toBe(9);
  });

  it('move their light by one clock, shared by all of them', () => {
    const one = compiled(shellMaterial([1, 1, 1], 1)), two = compiled(shaftMaterial([1, 1, 1], 1).material);
    expect(one.uniforms.lightTime).toBe(two.uniforms.lightTime);
    expect(compiled(beamMaterial([1, 1, 1], [1, 1, 1], 1).material).uniforms.lightTime).toBe(one.uniforms.lightTime);
  });
});
