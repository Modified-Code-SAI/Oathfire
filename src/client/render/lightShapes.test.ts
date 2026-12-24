import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { billowMap } from './billow';
import { beamMaterial, blastMaterial, boltMaterial, shaftMaterial, shellMaterial } from './lightShapes';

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
    expect(shader.fragmentShader).toContain('pow( max( 0.0, shaftFacing ), 1.7 )');
    expect(shader.fragmentShader).toContain('shaftFoot = exp( - shaftUp * 1.4 )');
    expect(shader.fragmentShader).toContain('pow( max( 0.0, 1.0 - vLightUv.y ), 1.2 )');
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
    expect(shader.fragmentShader).toContain('shellRim = pow( max( 0.0, 1.0 - shellFacing ), 2.4 )');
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
    expect(shader.fragmentShader).toContain('pow( max( 0.0, beamFacing ), 1.4 )');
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

describe('shots in flight and the blasts where they strike', () => {
  it('are drawn over what is behind them as well as adding to it, from the front only, and write no depth', () => {
    for (const material of [boltMaterial([1, 0.5, 0.1], [1, 0.9, 0.5]), blastMaterial([1, 0.5, 0.1], [1, 0.9, 0.5], 0.3).material]) {
      expect(material).toBeInstanceOf(THREE.MeshBasicMaterial);
      expect(material.blending).toBe(THREE.CustomBlending);
      expect(material.blendSrc).toBe(THREE.OneFactor);
      expect(material.blendDst).toBe(THREE.OneMinusSrcAlphaFactor);
      expect(material.side).toBe(THREE.FrontSide);
      expect(material.transparent).toBe(true);
      expect(material.depthWrite).toBe(false);
      expect(material.depthTest).toBe(true);
      expect(material.toneMapped).toBe(false);
    }
  });

  it('are each drawn with one program of its own, whatever their colour, so none is built again in the middle of play', () => {
    const a = boltMaterial([1, 0, 0], [1, 1, 0]), b = boltMaterial([0, 1, 0], [0, 1, 1], 0.4);
    expect(a.customProgramCacheKey()).toBe(b.customProgramCacheKey());
    expect(compiled(a).fragmentShader).toBe(compiled(b).fragmentShader);
    expect(compiled(a).vertexShader).toBe(compiled(b).vertexShader);
    const c = blastMaterial([1, 0, 0], [1, 1, 0], 0.1), d = blastMaterial([0, 0, 1], [1, 1, 1], 0.9);
    expect(c.material.customProgramCacheKey()).toBe(d.material.customProgramCacheKey());
    expect(compiled(c.material).fragmentShader).toBe(compiled(d.material).fragmentShader);
    expect(compiled(c.material).vertexShader).toBe(compiled(d.material).vertexShader);
    const keys = [a.customProgramCacheKey(), c.material.customProgramCacheKey(), shaftMaterial([1, 0, 0], 0.5).material.customProgramCacheKey(), shellMaterial([1, 0, 0], 0.5).customProgramCacheKey(), beamMaterial([1, 0, 0], [1, 1, 1], 0.5).material.customProgramCacheKey()];
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('draw a shot with no outline: nothing at its edges, its own colour round a pale heart, and how much of it shows is its own', () => {
    const bolt = boltMaterial([0.3, 1, 0.4], [0.8, 1, 0.7], 0.5);
    const shader = compiled(bolt);
    expect(bolt.opacity).toBe(0.5);
    expect(shader.fragmentShader).toContain('boltBody = smoothstep( 0.0, 0.85, boltFacing )');
    expect(shader.fragmentShader).toContain('boltHeart = pow( max( 0.0, boltFacing ), 3.0 )');
    // What it covers is weighed into its colour, and never more than all of what is behind it.
    expect(shader.fragmentShader).toContain('diffuseColor = vec4( boltColor * boltCover * 1.5, min( boltCover * 0.75, 1.0 ) )');
    expect(shader.fragmentShader).toContain('* diffuseColor.a;');
    expect(shader.fragmentShader.match(/texture2D\( billowMap/g)).toHaveLength(1);
    expect((shader.uniforms.billowMap as THREE.IUniform).value).toBe(billowMap());
    expect((shader.uniforms.boltHot as THREE.IUniform<THREE.Color>).value.toArray()).toEqual([0.8, 1, 0.7]);
    // Its patches run by the clock every light shares, set as it is drawn.
    expect(shader.uniforms.lightTime).toBe(compiled(shellMaterial([1, 1, 1], 1)).uniforms.lightTime);
    expect(typeof bolt.onBeforeRender).toBe('function');
    expect(boltMaterial([1, 1, 1], [1, 1, 1]).opacity).toBe(1);
  });

  it('draw a blast that boils out of round and burns away as it ages, each with lumps of its own', () => {
    const blast = blastMaterial([1, 0.5, 0.1], [1, 0.9, 0.5], 0.37);
    const shader = compiled(blast.material);
    // Lumps swell out of the ball before it is placed in the view, and more as it ages.
    expect(shader.vertexShader).toContain('transformed += normal * (');
    expect(shader.vertexShader).toContain('( 0.35 + 0.4 * blastAge )');
    expect(shader.vertexShader.indexOf('transformed += normal')).toBeLessThan(shader.vertexShader.indexOf('vLightNormal = normalize( normalMatrix * normal );'));
    expect(shader.vertexShader).toContain('uniform sampler2D billowMap;');
    // It burns away: its heat falls with its age, and what is left of it is what covers.
    expect(shader.fragmentShader).toContain('- blastAge * 1.5');
    expect(shader.fragmentShader).toContain('blastCover = smoothstep( 0.0, 0.2, blastHeat ) * diffuseColor.a');
    expect(shader.fragmentShader).toContain('min( blastCover * 0.8, 1.0 )');
    expect((shader.uniforms.blastHot as THREE.IUniform<THREE.Color>).value.toArray()).toEqual([1, 0.9, 0.5]);
    expect((shader.uniforms.blastSeed as THREE.IUniform).value).toBe(0.37);
    // Its age is its own, set as it burns.
    expect((shader.uniforms.blastAge as THREE.IUniform).value).toBe(0);
    blast.age.value = 0.6;
    expect((shader.uniforms.blastAge as THREE.IUniform).value).toBe(0.6);
    expect((compiled(blastMaterial([1, 1, 1], [1, 1, 1], 0.9).material).uniforms.blastAge as THREE.IUniform).value).toBe(0);
  });
});
