import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import './darkLights';

describe('dark point lights', () => {
  it('skips a point light only where it gives no light, and leaves the other lights alone', () => {
    const begin = THREE.ShaderChunk.lights_fragment_begin;
    const point = begin.slice(begin.indexOf('NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )'), begin.indexOf('NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )'));
    expect(point).toContain('if ( directLight.visible ) RE_Direct(');
    expect(begin.split('if ( directLight.visible )').length - 1).toBe(1);
    // Three marks a point light seen as giving nothing (dark, or out of reach) as not visible.
    expect(THREE.ShaderChunk.lights_pars_begin).toContain('light.visible = ( light.color != vec3( 0.0 ) );');
  });
});
