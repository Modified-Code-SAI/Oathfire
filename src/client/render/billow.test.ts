import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BILLOW_FRAG, BILLOW_GROW, BILLOW_VERT, billowBlend, billowMap, jetMaterial, keptJetMaterial } from './billow';
import { Particles } from './fx';
import { SUN_DIR } from './yard';

describe('smoke and flame with a body', () => {
  it('reads its lumps from a small picture of soft noise that repeats without a seam', () => {
    const map = billowMap();
    expect(map).toBe(billowMap());
    expect(map.wrapS).toBe(THREE.RepeatWrapping);
    expect(map.wrapT).toBe(THREE.RepeatWrapping);
    const { data, width, height } = map.image as { data: Uint8Array; width: number; height: number };
    expect(width).toBe(128);
    expect(height).toBe(128);
    for (let channel = 0; channel < 3; channel++) {
      let lo = 255, hi = 0, seam = 0, inside = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const v = data[(y * width + x) * 4 + channel]!;
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
        // Across the seam the picture steps no more than it does between any two dots inside it.
        seam = Math.max(seam, Math.abs(data[(y * width + width - 1) * 4 + channel]! - data[y * width * 4 + channel]!));
        inside = Math.max(inside, Math.abs(data[(y * width + 64) * 4 + channel]! - data[(y * width + 63) * 4 + channel]!));
      }
      // Stretched to fill the whole range, so the lumps have their full say.
      expect(lo).toBe(0);
      expect(hi).toBe(255);
      expect(seam).toBeLessThanOrEqual(inside + 2);
    }
    // Born with one lie of lumps and dying with another.
    let differ = 0;
    for (let i = 0; i < width * height; i++) if (Math.abs(data[i * 4]! - data[i * 4 + 2]!) > 40) differ++;
    expect(differ / (width * height)).toBeGreaterThan(0.2);
  });

  it('lights smoke from the sun and gives flame a pale heart and a sooty edge', () => {
    const smoke = BILLOW_FRAG('smoke'), flame = BILLOW_FRAG('flame');
    expect(smoke).toContain('dot(normal, vSun)');
    expect(smoke).not.toContain('heart');
    expect(flame).toContain('heart');
    expect(flame).not.toContain('vSun)');
    for (const frag of [smoke, flame]) {
      // Its edge is eaten away more as it ages, and nothing is drawn past the round of the dot.
      expect(frag).toContain('vAge * 0.35');
      expect(frag).toContain('if (r > 1.0) discard;');
    }
    expect(BILLOW_VERT('smoke')).toContain(`size * ${BILLOW_GROW.smoke.toFixed(2)}`);
    expect(BILLOW_VERT('flame')).toContain(`size * ${BILLOW_GROW.flame.toFixed(2)}`);
  });

  it("lets a flame's heart add light while its edge and all smoke only cover what is behind them", () => {
    expect(BILLOW_FRAG('flame')).toContain('gl_FragColor = vec4(color * a, a * (1.0 - 0.6 * heart));');
    expect(BILLOW_FRAG('smoke')).toContain('gl_FragColor = vec4(color, a);');
    expect(billowBlend('flame')).toMatchObject({ blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    expect(billowBlend('smoke')).toMatchObject({ blending: THREE.NormalBlending });
    const fire = new Particles(4, false, 0.3, null, 'flame');
    expect(fire.material.blending).toBe(THREE.CustomBlending);
  });

  it('glows inside a poured flame with a sheath that is soft at its sides and has heat streaming down it', () => {
    const mat = jetMaterial([1.6, 0.75, 0.16], [0.6, 0.06, 0.01]);
    expect(mat.blending).toBe(THREE.AdditiveBlending);
    expect(mat.depthWrite).toBe(false);
    expect(mat.side).toBe(THREE.DoubleSide);
    expect(mat.uniforms.billowMap!.value).toBe(billowMap());
    expect(mat.fragmentShader).toContain('abs(dot(normalize(vNormalView), normalize(-vViewPos)))');
    expect(mat.fragmentShader).toContain('jetTime * 2.6');
    // Two flames share one program: only their numbers differ.
    expect(jetMaterial([1, 1, 1], [0, 0, 0]).fragmentShader).toBe(mat.fragmentShader);
    // One is kept for good, so the code is never let go between one pour and the next.
    expect(keptJetMaterial()).toBe(keptJetMaterial());
    expect(keptJetMaterial().userData.shared).toBe(true);
    expect(keptJetMaterial().fragmentShader).toBe(mat.fragmentShader);
  });

  it('tells each puff how far through its life it is, and keeps a lie of lumps for each place in the pool', () => {
    const puffs = new Particles(8, false, 0.5, null, 'smoke');
    const geo = puffs.points.geometry;
    const seed = geo.getAttribute('seed'), age = geo.getAttribute('age');
    expect(seed.count).toBe(8);
    expect(new Set(Array.from(seed.array as Float32Array)).size).toBe(24);
    expect(puffs.material.uniforms.sunWay!.value).toBe(SUN_DIR);
    expect(puffs.material.uniforms.billowMap!.value).toBe(billowMap());
    const v = new THREE.Vector3();
    puffs.spawn({ pos: v, vel: v, life: 1, size: [1, 2], color: [0.5, 0.5, 0.5] });
    puffs.update(0.25);
    expect(age.getX(0)).toBeCloseTo(0.25, 5);
    puffs.update(0.5);
    expect(age.getX(0)).toBeCloseTo(0.75, 5);
    // A round dot has none of this.
    const dots = new Particles(8, false);
    expect(dots.points.geometry.getAttribute('age')).toBeUndefined();
    expect(dots.material.uniforms.billowMap).toBeUndefined();
  });

  it('draws a lick of flame as a torn tongue, deep at its edge and pale and bright at its heart, light added', () => {
    const lick = BILLOW_FRAG('lick');
    // Shaped as the world's fires are, from the same rising noise as the puffs, each its own way and older as it lives.
    expect(lick).toContain('1.0 - 16.0 * pow(max(0.0, length(q * vec2(1.55 + q.y * 1.6, 0.75)) - n * max(0.0, q.y + 0.25)), 1.2)');
    expect(lick).toContain('vSeed.x * 9.0, vSeed.z * 9.0 - vAge * 1.3');
    // Its colour is the one it was thrown with, run deeper at the edge and brighter than white at the heart.
    expect(lick).toContain('vec3 deep = vTint.rgb * vTint.rgb;');
    expect(lick).toContain('vTint.rgb * 2.0 + vec3(0.0, 0.25, 0.05)');
    expect(lick).toContain('gl_FragColor = vec4(color * a, a * 0.7);');
    expect(BILLOW_VERT('lick')).toContain(`size * ${BILLOW_GROW.lick.toFixed(2)}`);
    const licks = new Particles(4, false, 0.2, null, 'lick');
    expect(licks.material.fragmentShader).toBe(lick);
    expect(licks.material).toMatchObject({ blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    expect(licks.points.geometry.getAttribute('age')).toBeDefined();
  });
});
