import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { glowThroughLeaves, setLeafGlow } from './leafGlow';

const standard = THREE.ShaderLib.standard;

const program = (): THREE.WebGLProgramParametersWithUniforms =>
  ({ vertexShader: standard.vertexShader, fragmentShader: standard.fragmentShader, uniforms: {} }) as unknown as THREE.WebGLProgramParametersWithUniforms;

describe('leaves glowing with the sun behind them', () => {
  it('adds the glow just after the sun and its shadow are worked out', () => {
    const shader = program();
    glowThroughLeaves(shader);
    const fragment = shader.fragmentShader;
    expect(fragment).toContain('uniform vec2 leafGlow;');
    expect(fragment).not.toContain('#include <lights_fragment_begin>');
    const sun = fragment.indexOf('directionalLightShadows[ i ]');
    const glow = fragment.indexOf('dot( - geometryViewDir, directLight.direction )');
    const after = fragment.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
    expect(sun).toBeGreaterThan(0);
    expect(glow).toBeGreaterThan(sun);
    expect(after).toBeGreaterThan(glow);
    // Only with one sun, so `directLight` is that sun.
    expect(fragment).toContain('#if ( NUM_DIR_LIGHTS == 1 ) && defined( RE_Direct )');
  });

  it('is one setting every leaf material reads', () => {
    const one = program();
    const two = program();
    glowThroughLeaves(one);
    glowThroughLeaves(two);
    const glow = (one.uniforms as Record<string, { value: THREE.Vector2 }>).leafGlow!;
    expect((two.uniforms as Record<string, unknown>).leafGlow).toBe(glow);
    setLeafGlow(1.4, 3);
    expect(glow.value.toArray()).toEqual([1.4, 3]);
    setLeafGlow(0, 4);
  });

  it('keeps the flash lights skipped while dark', () => {
    const shader = program();
    glowThroughLeaves(shader);
    expect(shader.fragmentShader).toContain('if ( directLight.visible ) RE_Direct(');
  });
});
