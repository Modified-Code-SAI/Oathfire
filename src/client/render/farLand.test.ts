import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CLEAR_BY, CLEAR_FROM, CROWN, SHADE_BY, SHADE_FROM, SNOW_BY, SNOW_FROM, cloudDrift, cloudLevel, driftClouds, farLandMaterial, withoutClouds } from './farLand';
import { BEND_FROM, landGeo, landHeight, riverBend } from './realWorld';

const basic = THREE.ShaderLib.basic;

const program = (): THREE.WebGLProgramParametersWithUniforms =>
  ({ vertexShader: basic.vertexShader, fragmentShader: basic.fragmentShader, uniforms: {} }) as unknown as THREE.WebGLProgramParametersWithUniforms;

const light = (detail: number, clear: number, clouds?: [number, number]) => ({ toSun: new THREE.Vector3(0, 1, -3), sun: new THREE.Color(1, 0.8, 0.6), sky: new THREE.Color(0.3, 0.38, 0.5), detail, clear, ...(clouds ? { clouds } : {}) });

const compile = (mat: THREE.Material): THREE.WebGLProgramParametersWithUniforms => {
  const shader = program();
  mat.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);
  return shader;
};

describe('the far land lit for each dot', () => {
  it('lights the land after its colour is read and before anything else is done with it', () => {
    const shader = compile(farLandMaterial(light(1, 0.6)));
    const fragment = shader.fragmentShader;
    const colour = fragment.indexOf('#include <color_fragment>');
    const lit = fragment.indexOf('vec3 lit = diffuseColor.rgb * (');
    expect(colour).toBeGreaterThan(0);
    expect(lit).toBeGreaterThan(colour);
    expect(fragment.indexOf('#include <alphamap_fragment>')).toBeGreaterThan(lit);
    // The haze is laid over the lit land, and the sunlit air on top, as the corners used to be.
    expect(fragment).toContain('diffuseColor.rgb = mix( lit, vLandHaze.rgb, vLandHaze.a * ( 1.0 - clear ) ) + vLandAir;');
    expect(fragment).toContain(`smoothstep( ${CLEAR_FROM.toFixed(1)}, ${CLEAR_BY.toFixed(1)}, vLandAt.y )`);
    expect(shader.vertexShader).toContain('attribute vec4 landHaze;');
    expect(shader.vertexShader).toContain('vLandHollow = landHollow;');
  });

  it('keeps each world\'s light and settings on its own material', () => {
    const one = farLandMaterial(light(1, 0.6));
    const two = farLandMaterial(light(0, 0));
    const uniforms = compile(one).uniforms as Record<string, { value: unknown }>;
    expect(uniforms.landShape).toBe(one.userData.land.landShape);
    expect((uniforms.landShape!.value as THREE.Vector2).toArray()).toEqual([1, 0.6]);
    expect((uniforms.landSun!.value as THREE.Vector3).length()).toBeCloseTo(1, 6);
    expect((two.userData.land.landShape.value as THREE.Vector2).toArray()).toEqual([0, 0]);
    expect(one.customProgramCacheKey()).toBe('far-land');
    expect(one.fog).toBe(false);
    expect(one.vertexColors).toBe(true);
  });

  it('dims only the sun under the clouds, and only away from the map', () => {
    const fragment = compile(farLandMaterial(light(1, 0.6, [0.5, 0.3]))).fragmentShader;
    const shaded = fragment.indexOf('sunlit *= 1.0 - landClouds.w * landCloud( vLandAt )');
    expect(shaded).toBeGreaterThan(0);
    expect(fragment.indexOf('vec3 lit = diffuseColor.rgb * ( landSunLight * sunlit + landSky * sky );')).toBeGreaterThan(shaded);
    expect(fragment).toContain(`smoothstep( ${SHADE_FROM.toFixed(1)}, ${SHADE_BY.toFixed(1)}, length( vLandAt.xz ) )`);
    // The land near the map, where heroes can look down on it, is never in a cloud's shade.
    expect(SHADE_FROM).toBeGreaterThan(124);
  });

  it('carries each world\'s clouds on with the wind, and has none unless asked', () => {
    const cloudy = farLandMaterial(light(1, 0.6, [0.5, 0.3]));
    const clear = farLandMaterial(light(1, 0.6));
    const clouds = (compile(cloudy).uniforms as Record<string, { value: THREE.Vector4 }>).landClouds!.value;
    expect(clouds.w).toBe(0.5);
    expect(clouds.z).toBeCloseTo(cloudLevel(0.3), 6);
    expect(clear.userData.land.landClouds.value.w).toBe(0);
    driftClouds(cloudy, 30);
    expect([clouds.x, clouds.y]).toEqual(cloudDrift(30));
    expect(clear.userData.land.landClouds.value.x).toBe(0);
    // Slowly: a cloud's shadow some hundred metres long takes about half a minute to pass.
    expect(Math.hypot(...cloudDrift(1))).toBeLessThan(6);
    // More cloud in the sky starts the clouds lower in the noise.
    expect(cloudLevel(0.2)).toBeGreaterThan(cloudLevel(0.3));
    expect(cloudLevel(0.5)).toBeCloseTo(-0.06, 6);
    // A picture made once, like the river's mirror, is made without them, and they come back after.
    let during = -1;
    withoutClouds(cloudy, () => { during = clouds.w; });
    expect(during).toBe(0);
    expect(clouds.w).toBe(0.5);
  });

  it('says so if three changes the shader it is built on', () => {
    const mat = farLandMaterial(light(1, 0.6));
    const shader = program();
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '');
    expect(() => mat.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer)).toThrow(/farLand\.ts/);
  });

  it('gives every corner of the sheet its colour, haze, air and how far it lies in a hollow', () => {
    const geo = landGeo(new THREE.Color(0.9, 0.8, 0.7), new THREE.Color(0.8, 0.85, 0.95), new THREE.Color(0.6, 0.6, 0.7), new THREE.Color(1, 1, 1), 0.004, 0, new THREE.Color(0.3, 0.2, 0.1));
    const count = geo.getAttribute('position').count;
    for (const [name, size] of [['color', 3], ['landHaze', 4], ['landAir', 3], ['landHollow', 1], ['normal', 3]] as const) {
      expect(geo.getAttribute(name).count, name).toBe(count);
      expect(geo.getAttribute(name).itemSize, name).toBe(size);
    }
    const position = geo.getAttribute('position'), normal = geo.getAttribute('normal');
    const haze = geo.getAttribute('landHaze'), hollow = geo.getAttribute('landHollow');
    let crest = 0, gully = 0;
    for (let i = 0; i < count; i++) {
      // Normals face up, so the sun and the sky light the side that is seen.
      expect(normal.getY(i)).toBeGreaterThanOrEqual(0);
      // The haze never hides the mountains wholly.
      expect(haze.getW(i)).toBeLessThanOrEqual(0.46 + Math.hypot(position.getX(i), position.getZ(i)) * 0.0005 + 1e-6);
      const h = hollow.getX(i);
      expect(h).toBeGreaterThanOrEqual(0.55 - 1e-6);
      expect(h).toBeLessThanOrEqual(1.2 + 1e-6);
      if (h > 1.05) crest++;
      if (h < 0.95) gully++;
    }
    // Real mountains: both crests and gullies, not one smooth dome.
    expect(crest).toBeGreaterThan(count * 0.02);
    expect(gully).toBeGreaterThan(count * 0.02);
  });

  it('works out rock and snow again for each dot only when it is given their colours, before lighting', () => {
    const plain = farLandMaterial(light(1, 0.6));
    expect(plain.userData.land.landRecolour.value).toBe(0);
    const mat = farLandMaterial({ ...light(1, 0.6), rock: new THREE.Color(0.2, 0.18, 0.18), snow: new THREE.Color(0.95, 0.9, 0.85) });
    const shader = compile(mat);
    const uniforms = shader.uniforms as Record<string, { value: unknown }>;
    expect(uniforms.landRecolour!.value).toBe(1);
    expect((uniforms.landSnow!.value as THREE.Color).toArray()).toEqual([0.95, 0.9, 0.85]);
    const fragment = shader.fragmentShader;
    const snow = fragment.indexOf('diffuseColor.rgb = mix( diffuseColor.rgb, landSnow, snowShare * keep );');
    expect(snow).toBeGreaterThan(0);
    expect(fragment.indexOf('vec3 lit = diffuseColor.rgb * (')).toBeGreaterThan(snow);
    expect(fragment).toContain(`smoothstep( ${SNOW_FROM.toFixed(1)}, ${SNOW_BY.toFixed(1)},`);
  });

  it('caps the tallest peaks in snow, and only them', () => {
    const geo = landGeo(new THREE.Color(0.9, 0.8, 0.7), new THREE.Color(0.8, 0.85, 0.95), new THREE.Color(0.2, 0.2, 0.2), new THREE.Color(1, 1, 1), 0.004);
    const position = geo.getAttribute('position'), colour = geo.getAttribute('color');
    let snowy = 0, low = 0;
    for (let i = 0; i < position.count; i++) {
      if (colour.getX(i) < 0.6) continue;
      snowy++;
      if (position.getY(i) < SNOW_FROM - 30) low++;
    }
    expect(snowy).toBeGreaterThan(position.count * 0.002);
    expect(snowy).toBeLessThan(position.count * 0.03);
    expect(low).toBe(0);
  });
});

describe('the woods on the far hills', () => {
  it('draws the woods tree by tree only when asked, before the land is lit, from the noise every surface shares', () => {
    const plain = farLandMaterial(light(1, 0.6));
    expect((plain.userData.land.landWoods.value as THREE.Vector2).toArray()).toEqual([0, 0]);
    const mat = farLandMaterial({ ...light(1, 0.6), woods: { autumn: 0.3 } });
    const shader = compile(mat);
    const uniforms = shader.uniforms as Record<string, { value: unknown }>;
    expect((uniforms.landWoods!.value as THREE.Vector2).toArray()).toEqual([1, 0.3]);
    expect(uniforms.landNoiseMap!.value).toBeInstanceOf(THREE.Texture);
    const fragment = shader.fragmentShader;
    const crowns = fragment.indexOf(`vec2 p = at / ${CROWN.toFixed(1)};`);
    expect(crowns).toBeGreaterThan(0);
    // The crowns tip the land's slope, so the sky and the sun both light them.
    expect(fragment.indexOf('sky = mix( 1.0, ( 0.7 + 0.45 * n.y ) * vLandHollow')).toBeGreaterThan(crowns);
    expect(shader.vertexShader).toContain('vLandWood = landWood;');
  });

  it('marks how wooded each corner of the sheet is, and none of the river\'s bed', () => {
    const bank = 65.5;
    const geo = landGeo(new THREE.Color(0.9, 0.8, 0.7), new THREE.Color(0.8, 0.85, 0.95), new THREE.Color(0.2, 0.2, 0.2), new THREE.Color(1, 1, 1), 0.004, bank);
    const position = geo.getAttribute('position'), wood = geo.getAttribute('landWood');
    expect(wood.count).toBe(position.count);
    let wooded = 0;
    for (let i = 0; i < position.count; i++) {
      const w = wood.getX(i);
      expect(w).toBeGreaterThanOrEqual(0);
      expect(w).toBeLessThanOrEqual(1);
      if (Math.abs(position.getZ(i) - riverBend(position.getX(i))) < bank) expect(w, 'under the river').toBe(0);
      if (w > 0.5) wooded++;
    }
    expect(wooded).toBeGreaterThan(position.count * 0.1);
  });

  it('lays a river valley\'s floor past the map just above the map\'s ground, falling into the river at its banks', () => {
    const bank = 65.5;
    for (const x of [-300, -170, 170, 240]) {
      // On the floor, a little way back from the bank, wherever the river has wound to.
      const mid = riverBend(x);
      expect(landHeight(x, mid + bank + 8, bank)).toBeGreaterThan(0.8);
      expect(landHeight(x, mid - (bank + 8), bank)).toBeGreaterThan(0.8);
      // In the river, under the water (at 1.2 m below the ground).
      expect(landHeight(x, mid + bank - 2, bank)).toBeLessThan(-1.2);
      expect(landHeight(x, mid, bank)).toBeLessThan(-1.2);
    }
    // Where the far land begins, by the map, it stays under the map's own ground.
    expect(landHeight(100, bank + 8, bank)).toBeLessThan(0);
  });

  it('runs a river straight past the towns, and beyond them winds it away out of sight, one way down and the other up', () => {
    const bank = 65.5;
    for (const x of [-BEND_FROM, -120, 0, 90, BEND_FROM]) expect(Math.abs(riverBend(x))).toBe(0);
    // Smoothly: never more than a gentle turn from one metre to the next.
    for (let x = -700; x < 700; x += 1) expect(Math.abs(riverBend(x + 1) - riverBend(x))).toBeLessThan(0.9);
    expect(Math.sign(riverBend(500))).toBe(-Math.sign(riverBend(-500)));
    // Looking down the middle of the river from the bridge, land closes the view each way before the far land ends.
    for (const way of [-1, 1]) {
      let closed = false;
      for (let x = BEND_FROM; x < 560; x += 5) if (landHeight(way * x, 0, bank) > 4) closed = true;
      expect(closed, way > 0 ? 'downstream' : 'upstream').toBe(true);
    }
  });
});
