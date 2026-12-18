import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FOE_TONES } from '../teamColors';
import {
  DETONATION_PALETTES,
  createDetonationShockwaveMesh,
  createLavaSurfaceMaterial,
  createTelegraphDecalMaterial,
  createTelegraphDecalMesh,
  createUpdraftRibbonMaterial,
  createUpdraftRibbonMesh,
  keptHazardMaterials,
  updateDetonationShockwave,
  updateLavaSurfaceMaterial,
  updateTelegraphDecal,
  updateUpdraftRibbonMaterial,
} from './hazardShaders';
import { DEFAULT_MOOD, MAP_MOODS, moodFor } from './mood';
import {
  FOG_RELIEF_DENSITY_CAP,
  FOG_RELIEF_FLOORS,
  PHASE_PRESETS,
  applyFogRelief,
  blendMood,
  lerpHex,
} from './phaseMood';

describe('Phase-reactive mood blending (phaseMood.ts)', () => {
  it('defines emberSurge (rimBoost 1.25) and emberEclipse (rimBoost 1.65) phase presets', () => {
    expect(PHASE_PRESETS.emberSurge.realm?.rimBoost).toBe(1.25);
    expect(PHASE_PRESETS.emberSurge.realm?.emberMotes).toBeGreaterThan(1.0);
    expect(PHASE_PRESETS.emberEclipse.realm?.rimBoost).toBe(1.65);
    expect(PHASE_PRESETS.emberEclipse.realm?.emberMotes).toBeGreaterThan(PHASE_PRESETS.emberSurge.realm!.emberMotes!);
  });

  it('smoothly lerps every numeric, RGB, and hex-color Mood field without mutating baseMood', () => {
    const base = moodFor('vowbridge');
    const snapshot = JSON.stringify(base);

    const atZero = blendMood(base, 'emberSurge', 0, false);
    expect(atZero).toEqual(base);
    expect(atZero).not.toBe(base);

    const mid = blendMood(base, 'emberEclipse', 0.5, false);
    const full = blendMood(base, 'emberEclipse', 1, false);

    // Numeric fields interpolate cleanly between base and target.
    expect(mid.sunIntensity).toBeCloseTo((base.sunIntensity + PHASE_PRESETS.emberEclipse.sunIntensity!) / 2, 5);
    expect(full.sunIntensity).toBeCloseTo(PHASE_PRESETS.emberEclipse.sunIntensity!, 5);
    expect(mid.fogDensity).toBeCloseTo((base.fogDensity + PHASE_PRESETS.emberEclipse.fogDensity!) / 2, 6);
    expect(mid.realm.rimBoost).toBeCloseTo((1 + 1.65) / 2, 5);
    expect(full.realm.rimBoost).toBeCloseTo(1.65, 5);
    expect(mid.grade.vignette).toBeCloseTo((base.grade.vignette + PHASE_PRESETS.emberEclipse.grade!.vignette!) / 2, 5);

    // Hex colors interpolate channel-by-channel, including sunHaze[0]!
    expect(mid.fogColor).toBe(lerpHex(base.fogColor, PHASE_PRESETS.emberEclipse.fogColor!, 0.5));
    expect(mid.sunColor).toBe(lerpHex(base.sunColor, PHASE_PRESETS.emberEclipse.sunColor!, 0.5));
    expect(mid.realm.sunHaze![0]).toBe(
      lerpHex(base.realm.sunHaze![0], PHASE_PRESETS.emberEclipse.realm!.sunHaze![0], 0.5),
    );

    // sunDir stays unit-length after blending.
    expect(Math.hypot(...mid.sunDir)).toBeCloseTo(1, 5);
    expect(Math.hypot(...full.sunDir)).toBeCloseTo(1, 5);

    // Base mood remains completely untouched.
    expect(JSON.stringify(base)).toBe(snapshot);
  });

  it('enforces Fog/Darkness Relief accessibility mode across Eclipse and twilight maps', () => {
    for (const base of [DEFAULT_MOOD, MAP_MOODS.bellgarth!, MAP_MOODS.fanewood!, MAP_MOODS.hewnhollow!]) {
      const eclipseRelief = blendMood(base, 'emberEclipse', 1, true);

      // Fog density strictly capped at <= 0.45 * base.fogDensity.
      expect(eclipseRelief.fogDensity).toBeLessThanOrEqual(base.fogDensity * FOG_RELIEF_DENSITY_CAP + 1e-9);

      // Ambient floor & exposure raised for razor-clear visibility.
      expect(eclipseRelief.skyLightIntensity).toBeGreaterThanOrEqual(FOG_RELIEF_FLOORS.minSkyLightIntensity);
      expect(eclipseRelief.sunIntensity).toBeGreaterThanOrEqual(FOG_RELIEF_FLOORS.minSunIntensity);
      expect(eclipseRelief.realm.skyLight).toBeGreaterThanOrEqual(FOG_RELIEF_FLOORS.minRealmSkyLight);
      expect(eclipseRelief.realm.skyBright).toBeGreaterThanOrEqual(FOG_RELIEF_FLOORS.minRealmSkyBright);
      expect(eclipseRelief.grade.exposure).toBeGreaterThanOrEqual(FOG_RELIEF_FLOORS.minExposure);
      expect(eclipseRelief.grade.vignette).toBeLessThanOrEqual(FOG_RELIEF_FLOORS.maxVignette);
      for (const c of eclipseRelief.grade.shadows) {
        expect(c).toBeGreaterThanOrEqual(FOG_RELIEF_FLOORS.minShadowRgb);
      }

      // Hero darks lift raised and rimBoost stays crisp so enemy silhouettes pop.
      const baseMost = base.realm.heroDarks?.[0] ?? 0.11;
      expect(eclipseRelief.realm.heroDarks![0]).toBeGreaterThanOrEqual(
        Math.max(baseMost + FOG_RELIEF_FLOORS.heroDarksMostBoost, FOG_RELIEF_FLOORS.minHeroDarksMost) - 1e-6,
      );
      expect(eclipseRelief.realm.rimBoost).toBeGreaterThanOrEqual(1.65);
    }

    // Even when targetPhase is null (normal arena play), fogRelief still applies cleanly.
    const bellRelief = blendMood(MAP_MOODS.bellgarth!, null, 0, true);
    expect(bellRelief.fogDensity).toBeLessThanOrEqual(MAP_MOODS.bellgarth!.fogDensity * FOG_RELIEF_DENSITY_CAP + 1e-9);
    expect(applyFogRelief(DEFAULT_MOOD).fogDensity).toBeCloseTo(DEFAULT_MOOD.fogDensity * FOG_RELIEF_DENSITY_CAP, 6);
  });
});

describe('Hazard & Telegraph WebGL2 ShaderMaterial factories (hazardShaders.ts)', () => {
  it('constructs and updates Lava Surface, Telegraph Decals (all 4 shapes + colorblind), Updraft Ribbons, and Detonation Shockwaves cleanly', () => {
    // 1. Lava surface shader.
    const lava = createLavaSurfaceMaterial();
    expect(lava.fragmentShader).toContain('uShoreWidth');
    expect(lava.fragmentShader).toContain('cracks');
    updateLavaSurfaceMaterial(lava, 4.25, 1.5);
    expect(lava.uniforms.uTime!.value).toBe(4.25);
    expect(lava.uniforms.uEmissiveBoost!.value).toBe(1.5);
    lava.dispose();

    // 2. Telegraph decals for circle, cone, ring, line with red & yellow colorblind tones + stripe pattern.
    for (const shape of ['circle', 'cone', 'ring', 'line'] as const) {
      const mat = createTelegraphDecalMaterial(shape, 'yellow');
      expect(mat.fragmentShader).toContain('uProgress');
      expect(mat.fragmentShader).toContain('uStripeDensity');
      const col = mat.uniforms.uColor!.value as THREE.Color;
      expect(col.r).toBeCloseTo(FOE_TONES.yellow.fx[0], 4);
      expect(col.g).toBeCloseTo(FOE_TONES.yellow.fx[1], 4);

      updateTelegraphDecal(mat, 0.72, 1.5, 'red');
      expect(mat.uniforms.uProgress!.value).toBeCloseTo(0.72, 5);
      expect((mat.uniforms.uColor!.value as THREE.Color).g).toBeCloseTo(FOE_TONES.red.fx[1], 4);
      mat.dispose();

      const mesh = createTelegraphDecalMesh(shape, 'red');
      expect(mesh.geometry.getAttribute('position').count).toBeGreaterThanOrEqual(4);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }

    // 3. Updraft ribbon shader & column mesh.
    const updraft = createUpdraftRibbonMaterial();
    expect(updraft.fragmentShader).toContain('strandA');
    updateUpdraftRibbonMaterial(updraft, 2.0, 0.9);
    expect(updraft.uniforms.uTime!.value).toBe(2.0);
    expect(updraft.uniforms.uIntensity!.value).toBe(0.9);
    updraft.dispose();

    const colMesh = createUpdraftRibbonMesh(2.2, 8.0);
    expect(colMesh.geometry.getAttribute('position').count).toBeGreaterThan(24);
    colMesh.geometry.dispose();
    colMesh.material.dispose();

    // 4. Expanding Oath Detonation shockwave mesh across all 4 elemental themes.
    const shock = createDetonationShockwaveMesh('solarOverload');
    for (const kind of Object.keys(DETONATION_PALETTES) as Array<keyof typeof DETONATION_PALETTES>) {
      shock.setKind(kind);
      updateDetonationShockwave(shock, 0.45, 5.5, 1.2);
      expect(shock.visible).toBe(true);
      expect(shock.ring.scale.x).toBeGreaterThan(2.0);
      expect(shock.ringMaterial.uniforms.uProgress!.value).toBeCloseTo(0.45, 5);
    }
    updateDetonationShockwave(shock, 1.0, 5.5, 2.0);
    expect(shock.visible).toBe(false);
    shock.dispose();

    // 5. Shared prewarm pool marks every material userData.shared = true.
    const kept = keptHazardMaterials();
    expect(kept.length).toBe(4);
    expect(kept.every((m) => m.userData.shared === true)).toBe(true);
  });
});
