import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MATCH_MAPS } from '../../sim/maps';
import { QUALITY } from '../settings';
import { heroDarks, heroRelief } from './heroSurface';
import { DEFAULT_MOOD, MAP_MOODS, moodFor } from './mood';
import { realGlobals } from './real';
import { MAX_GRASS, applyWorldMoodGlobals } from './realWorld';
import { Skin } from './rig';
import { siteFor } from './site';
import { ContactAO, contactAoBlurMaterial, contactAoMaterial } from './ssao';
import { SUN_DIR } from './yard';

describe('per-map Sun & Storm moods', () => {
  it('maps every match map, Proving Yard variant, and unknown ID cleanly via moodFor', () => {
    for (const id of ['vowbridge', 'harrowmill', 'fanewood', 'bellgarth', 'hewnhollow', 'yard']) {
      expect(MAP_MOODS[id]).toBeDefined();
      expect(moodFor(id)).toBe(MAP_MOODS[id]);
    }
    expect(moodFor('yard')).toBe(DEFAULT_MOOD);
    expect(moodFor('yard-match')).toBe(DEFAULT_MOOD);
    expect(moodFor('proving-yard')).toBe(DEFAULT_MOOD);
    expect(moodFor('proving-yard-skirmish')).toBe(DEFAULT_MOOD);
    expect(moodFor('proving-yard-practice')).toBe(DEFAULT_MOOD);
    expect(moodFor('unknown-map-id')).toBe(DEFAULT_MOOD);
  });

  it('gives each match map a distinct Sun & Storm lighting signature while keeping high visibility', () => {
    const vow = moodFor('vowbridge');
    const harrow = moodFor('harrowmill');
    const fane = moodFor('fanewood');
    const bell = moodFor('bellgarth');
    const hewn = moodFor('hewnhollow');

    // Distinct fog colours across all 5 arenas.
    const fogs = new Set([vow.fogColor, harrow.fogColor, fane.fogColor, bell.fogColor, hewn.fogColor]);
    expect(fogs.size).toBe(5);

    // Bellgarth: Late-Dusk Violet-Gold with boosted windowGlow (2.6), warm brazier bounce, and silhouette rim boost.
    expect(bell.realm.windowGlow).toBe(2.6);
    expect(bell.realm.brazierBounce).toBeGreaterThan(0.5);
    expect(bell.realm.rimBoost).toBeGreaterThan(1.0);
    expect(bell.realm.skyTint).toBeDefined();
    expect(bell.realm.skyTint![2]).toBeGreaterThan(bell.realm.skyTint![0]);
    expect(bell.realm.skyTint![2]).toBeGreaterThan(bell.realm.skyTint![1]);

    // Hewnhollow: High-Altitude Amber-Slate with strong drifting ember motes.
    expect(hewn.realm.emberMotes).toBeGreaterThanOrEqual(0.8);
    expect(hewn.realm.skyTint).toBeDefined();
    expect(hewn.realm.skyTint![2]).toBeGreaterThan(hewn.realm.skyTint![0]);

    // Fanewood: Misty Morning Glade with denser mist, strong morning sunbeams, and cool silver-sage tint.
    expect(fane.fogDensity).toBeGreaterThan(vow.fogDensity);
    expect(fane.realm.sunRays![0]).toBeGreaterThan(vow.realm.sunRays![0]);
    expect(fane.realm.skyTint![0]).toBeLessThan(fane.realm.skyTint![2]);

    // Harrowmill: Harvest Afternoon with rich autumn foliage and warm golden-amber sky tint.
    expect(harrow.realm.autumn).toBeGreaterThan(vow.realm.autumn);
    expect(harrow.realm.skyTint![0]).toBeGreaterThan(harrow.realm.skyTint![2]);

    // Every map keeps reasonable exposure and sun intensity for competitive readability.
    for (const m of [vow, harrow, fane, bell, hewn]) {
      expect(m.grade.exposure).toBeGreaterThanOrEqual(1.0);
      expect(m.grade.exposure).toBeLessThanOrEqual(1.15);
      expect(m.sunIntensity).toBeGreaterThanOrEqual(2.5);
    }
  });

  it('reconciles every match map sunDir with its architectural site.sunDir', () => {
    for (const id of ['vowbridge', 'harrowmill', 'fanewood', 'bellgarth', 'hewnhollow'] as const) {
      const map = MATCH_MAPS[id]!;
      const site = siteFor(map);
      expect(site.sunDir).toBeDefined();
      expect(moodFor(id).sunDir).toEqual(site.sunDir);
    }
  });

  it('re-applies all module-level mood globals cleanly on cached map switches', () => {
    const skin = new Skin();
    const mat = skin.wear(new THREE.MeshStandardMaterial({ map: new THREE.Texture() }));
    const shader = {
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
      uniforms: {},
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
    mat.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);

    const bell = moodFor('bellgarth');
    applyWorldMoodGlobals(bell, bell.sunDir);
    const bellSun = new THREE.Vector3(...bell.sunDir).normalize();
    expect(SUN_DIR.distanceTo(bellSun)).toBeLessThan(1e-5);
    expect(realGlobals.gust.value).toBe(bell.realm.gusts);
    expect(realGlobals.push.value).toBe(bell.realm.trample);
    expect(heroRelief()).toBe(bell.realm.heroRelief);
    expect(heroDarks()).toEqual(bell.realm.heroDarks);
    expect(shader.uniforms.rimScale!.value).toBe(bell.realm.rimBoost);

    // Switch to Hewnhollow, then back to Proving Yard (simulating cached world switch).
    const hewn = moodFor('hewnhollow');
    applyWorldMoodGlobals(hewn, hewn.sunDir);
    expect(realGlobals.gust.value).toBe(hewn.realm.gusts);
    expect(shader.uniforms.rimScale!.value).toBe(hewn.realm.rimBoost);

    applyWorldMoodGlobals(DEFAULT_MOOD, DEFAULT_MOOD.sunDir);
    const yardSun = new THREE.Vector3(...DEFAULT_MOOD.sunDir).normalize();
    expect(SUN_DIR.distanceTo(yardSun)).toBeLessThan(1e-5);
    expect(realGlobals.gust.value).toBe(DEFAULT_MOOD.realm.gusts);
    expect(heroDarks()).toEqual(DEFAULT_MOOD.realm.heroDarks);
    expect(shader.uniforms.rimScale!.value).toBe(1);
  });

  it('aligns MAX_GRASS capacity with Ultra grass multiplier while preserving High at 1.0x', () => {
    expect(MAX_GRASS).toBe(QUALITY.ultra.grass);
    expect(QUALITY.high.grass / MAX_GRASS).toBeCloseTo(0.8, 5);
    expect(QUALITY.ultra.grass / MAX_GRASS).toBe(1);
  });
});

describe('ContactAO half-res pass (ssao.ts)', () => {
  it('exposes singleton ShaderMaterials for precompilation and handles resize & dispose cleanly', () => {
    const aoA = new ContactAO(1280, 720);
    const aoB = new ContactAO(1920, 1080);

    expect(aoA.materials).toHaveLength(2);
    expect(aoA.materials[0]).toBe(contactAoMaterial());
    expect(aoA.materials[1]).toBe(contactAoBlurMaterial());
    // Singleton ShaderMaterials reused across instances (keepShaders.ts compliance).
    expect(aoB.materials[0]).toBe(aoA.materials[0]);
    expect(aoB.materials[1]).toBe(aoA.materials[1]);

    aoA.resize(1600, 900);
    const texel = contactAoMaterial().uniforms.texel!.value as THREE.Vector2;
    expect(texel.x).toBeCloseTo(1 / 1600, 6);
    expect(texel.y).toBeCloseTo(1 / 900, 6);

    // Disposing one instance disposes its render targets without destroying shared singleton materials.
    aoA.dispose();
    aoB.dispose();
    expect(contactAoMaterial().fragmentShader).toContain('reconstructNormal');
    expect(contactAoBlurMaterial().fragmentShader).toContain('tAo');
  });

  it('ignores prototype keys in moodFor and non-finite shock amounts in GameRenderer.shock', async () => {
    expect(moodFor('toString')).toBe(DEFAULT_MOOD);
    expect(moodFor('constructor')).toBe(DEFAULT_MOOD);
    expect(moodFor('__proto__')).toBe(DEFAULT_MOOD);

    const { GameRenderer } = await import('./renderer');
    const mock = { shockAmount: 0, shockPhase: 0, shockCenter: new THREE.Vector2(0.5, 0.5) };
    GameRenderer.prototype.shock.call(mock, Number.NaN);
    expect(mock.shockAmount).toBe(0);
    GameRenderer.prototype.shock.call(mock, Number.POSITIVE_INFINITY);
    expect(mock.shockAmount).toBe(1);
    GameRenderer.prototype.shock.call(mock, Number.NaN);
    expect(Number.isFinite(mock.shockAmount)).toBe(true);
  });
});
