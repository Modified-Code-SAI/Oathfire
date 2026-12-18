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

describe('Wave 2 Crucible mood, Ultra quality scaling, Reduced Motion, and live setPhaseMood', () => {
  it('defines a volcanic-cathedral golden-ember dusk mood for crucible with rimBoost 1.25', () => {
    const crucible = moodFor('crucible');
    expect(MAP_MOODS.crucible).toBeDefined();
    expect(crucible).toBe(MAP_MOODS.crucible);
    expect(crucible.realm.rimBoost).toBe(1.25);
    expect(crucible.realm.brazierBounce).toBeGreaterThan(1.0);
    expect(crucible.realm.emberMotes).toBeGreaterThan(1.0);
    expect(crucible.sunIntensity).toBeGreaterThanOrEqual(2.5);
    expect(crucible.grade.exposure).toBeGreaterThanOrEqual(1.0);

    // Distinct fog color from the 5 PvP arenas
    const pvpFogs = new Set(['vowbridge', 'harrowmill', 'fanewood', 'bellgarth', 'hewnhollow'].map((id) => moodFor(id).fogColor));
    expect(pvpFogs.has(crucible.fogColor)).toBe(false);
  });

  it('upgrades Desktop Ultra shadow maps cleanly while preserving dynamic DPR scaling on lower tiers', async () => {
    const { ULTRA_SHADOW_MAP_SIZE, effectivePixelRatio, effectiveShadowMapSize } = await import('./renderer');
    expect(effectiveShadowMapSize(QUALITY.ultra, 16384)).toBe(ULTRA_SHADOW_MAP_SIZE);
    expect(effectiveShadowMapSize(QUALITY.ultra, 4096)).toBe(4096);
    expect(effectiveShadowMapSize(QUALITY.high, 16384)).toBe(QUALITY.high.shadowMap);
    expect(effectiveShadowMapSize(QUALITY.medium, 16384)).toBe(QUALITY.medium.shadowMap);
    expect(effectiveShadowMapSize(QUALITY.low, 16384)).toBe(QUALITY.low.shadowMap);

    // Dynamic DPR scales cleanly within [0.65, 1.0] without breaking cap or floor
    expect(effectivePixelRatio(2, QUALITY.ultra, 1)).toBe(2);
    expect(effectivePixelRatio(2, QUALITY.medium, 0.8)).toBeCloseTo(1.25 * 0.8, 5);
    expect(effectivePixelRatio(2, QUALITY.medium, 0.2)).toBeCloseTo(1.25 * 0.65, 5);
    expect(effectivePixelRatio(1, QUALITY.lowest, 0.65)).toBe(0.5);
  });

  it('suppresses shockPulse distortion and softens flash pulses under setReducedMotion(true)', async () => {
    const { FinalShader, GameRenderer, REDUCED_MOTION_FLASH_CAP } = await import('./renderer');
    const mock = {
      reducedMotion: false,
      shockAmount: 0.75,
      shockPhase: 0.2,
      shockCenter: new THREE.Vector2(0.5, 0.5),
      finalMaterial: { uniforms: THREE.UniformsUtils.clone(FinalShader.uniforms) },
    };
    mock.finalMaterial.uniforms.shockPulse!.value = 0.75;
    mock.finalMaterial.uniforms.flash!.value = 0.9;

    GameRenderer.prototype.setReducedMotion.call(mock, true);
    expect(mock.reducedMotion).toBe(true);
    expect(mock.shockAmount).toBe(0);
    expect(mock.finalMaterial.uniforms.shockPulse!.value).toBe(0);
    expect(mock.finalMaterial.uniforms.flash!.value).toBeLessThanOrEqual(REDUCED_MOTION_FLASH_CAP);

    // Subsequent shock() calls are suppressed completely
    GameRenderer.prototype.shock.call(mock, 0.9, 0.4, 0.4);
    expect(mock.shockAmount).toBe(0);

    // Subsequent flash() calls are softened and capped
    mock.finalMaterial.uniforms.flash!.value = 0;
    GameRenderer.prototype.flash.call(mock, 0xff4400, 1.0);
    expect(mock.finalMaterial.uniforms.flash!.value).toBeGreaterThan(0);
    expect(mock.finalMaterial.uniforms.flash!.value).toBeLessThanOrEqual(REDUCED_MOTION_FLASH_CAP);
  });

  it('dynamically updates sky tint, sun light, fog, and hero rim via setPhaseMood and honors fogRelief', async () => {
    const { FinalShader, GameRenderer } = await import('./renderer');
    const { FOG_RELIEF_DENSITY_CAP } = await import('./phaseMood');

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(DEFAULT_MOOD.fogColor, DEFAULT_MOOD.fogDensity);
    const sun = new THREE.DirectionalLight(DEFAULT_MOOD.sunColor, DEFAULT_MOOD.sunIntensity);
    sun.position.set(-70, 40, 40);
    const fill = new THREE.HemisphereLight(DEFAULT_MOOD.skyLight, DEFAULT_MOOD.groundLight, 0);
    const skyMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), skyMat);
    sky.name = 'sky';
    scene.add(sun, sun.target, fill, sky);
    scene.environment = new THREE.Texture();

    const skin = new Skin();
    const mat = skin.wear(new THREE.MeshStandardMaterial({ map: new THREE.Texture() }));
    const shader = {
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
      uniforms: {},
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
    mat.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);

    const base = moodFor('crucible');
    const mock = {
      scene,
      renderer: { toneMappingExposure: 1 },
      mood: base,
      baseMood: base,
      phaseName: 'base' as const,
      phaseBlend: 0,
      fogRelief: false,
      finalMaterial: { uniforms: THREE.UniformsUtils.clone(FinalShader.uniforms) },
      applyGrade: GameRenderer.prototype['applyGrade'],
    };

    // Transition into full Ember Eclipse without fog relief
    const eclipse = GameRenderer.prototype.setPhaseMood.call(mock, 'emberEclipse', 1, false);
    const fog = scene.fog as THREE.FogExp2;
    expect(fog.color.getHex()).toBe(eclipse.fogColor);
    expect(fog.density).toBeCloseTo(eclipse.fogDensity, 6);
    expect(sun.color.getHex()).toBe(eclipse.sunColor);
    expect(sun.intensity).toBeCloseTo(eclipse.sunIntensity, 5);
    expect(shader.uniforms.rimScale!.value).toBeCloseTo(1.65, 5);
    expect(skyMat.color.r).toBeLessThan(0.5);
    expect(fill.intensity).toBe(0);

    // Enable Fog/Darkness Relief during Ember Eclipse: caps fog density <= 0.45 * base and lifts ambient floor
    const relieved = GameRenderer.prototype.setPhaseMood.call(mock, 'emberEclipse', 1, true);
    expect(fog.density).toBeLessThanOrEqual(base.fogDensity * FOG_RELIEF_DENSITY_CAP + 1e-6);
    expect(relieved.realm.heroDarks![0]).toBeGreaterThan(base.realm.heroDarks![0]);
    expect(fill.intensity).toBeGreaterThanOrEqual(0.35);
    expect(scene.environmentIntensity).toBeGreaterThanOrEqual(1.18);

    // Reset globals back to DEFAULT_MOOD so other tests stay clean
    applyWorldMoodGlobals(DEFAULT_MOOD, DEFAULT_MOOD.sunDir);
    skin.dispose();
    sky.geometry.dispose();
    skyMat.dispose();
    scene.environment.dispose();
  });
});
