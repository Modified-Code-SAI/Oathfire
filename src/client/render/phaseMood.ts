// Phase-reactive mood blending & Fog/Darkness Relief accessibility engine.
//
// Smoothly interpolates every numeric, hex-color, and RGB-tuple field of Oathfire's `Mood`
// interface from any arena's base mood into high-stakes combat phases (`emberSurge`, `emberEclipse`)
// while preserving competitive silhouette readability and honoring the Fog/Darkness Relief toggle.

import type { Mood, Realm, Rgb } from './mood';

export type PhasePresetName = 'emberSurge' | 'emberEclipse';

export interface PhaseMoodOverride {
  sunDir?: Rgb;
  sunColor?: number;
  sunIntensity?: number;
  skyLight?: number;
  groundLight?: number;
  skyLightIntensity?: number;
  fogColor?: number;
  fogDensity?: number;
  mountains?: Partial<Mood['mountains']>;
  banners?: [number, number];
  trim?: number;
  realm?: Partial<Realm>;
  grade?: Partial<Mood['grade']>;
}

/** Fog density ceiling under Fog/Darkness Relief accessibility mode (`<= 0.45 * base`). */
export const FOG_RELIEF_DENSITY_CAP = 0.45;

/** Ambient & silhouette visibility floors enforced when Fog/Darkness Relief is enabled. */
export const FOG_RELIEF_FLOORS = Object.freeze({
  minSunIntensity: 2.55,
  minSkyLightIntensity: 1.95,
  minRealmSkyLight: 1.18,
  minRealmSkyBright: 0.96,
  minExposure: 1.1,
  maxVignette: 0.22,
  minShadowRgb: 0.98,
  minHeroDarksMost: 0.22,
  heroDarksMostBoost: 0.08,
  minHeroDarksKnee: 0.4,
  heroDarksKneeBoost: 0.06,
  minRimBoost: 1.35,
  minSkyLuminance: 0.56,
  minGroundLuminance: 0.34,
});

/**
 * Dramatic phase mood presets layered smoothly over any arena's base mood:
 * - `emberSurge`: Crimson-gold heightened dusk, dense drifting embers, rimBoost 1.25.
 * - `emberEclipse`: Volcanic eclipse dark sky, glowing lava horizon, high silhouette rimBoost 1.65.
 */
export const PHASE_PRESETS: Readonly<Record<PhasePresetName, PhaseMoodOverride>> = {
  emberSurge: {
    sunDir: [-0.62, 0.28, 0.73],
    sunColor: 0xff8444,
    sunIntensity: 3.1,
    skyLight: 0xa97d98,
    groundLight: 0x6f3c26,
    skyLightIntensity: 1.68,
    fogColor: 0x9b5a4a,
    fogDensity: 0.0064,
    mountains: { haze: 0x8f5146, rock: 0x5c3e3e, snow: 0xffc89e },
    trim: 0xe6a648,
    realm: {
      skyTint: [1.08, 0.68, 0.62],
      skyLight: 1.08,
      skyBright: 0.92,
      windowGlow: 2.8,
      brazierBounce: 1.25,
      emberMotes: 1.35,
      rimBoost: 1.25,
      sunHaze: [0xff6b36, 1.18, 78],
      sunRays: [0.56, 0.94],
      heroDarks: [0.14, 0.33, 0.003],
      motes: 0.95,
      smoke: 0.88,
      gusts: 0.78,
    },
    grade: {
      exposure: 1.07,
      saturation: 1.18,
      shadows: [0.98, 0.91, 1.02],
      lights: [1.14, 0.96, 0.84],
      contrast: 0.26,
      vignette: 0.36,
    },
  },

  emberEclipse: {
    sunDir: [-0.45, 0.16, 0.88],
    sunColor: 0xff5a28,
    sunIntensity: 2.35,
    skyLight: 0x56466b,
    groundLight: 0x8a3418,
    skyLightIntensity: 1.52,
    fogColor: 0x4b2422,
    fogDensity: 0.0076,
    mountains: { haze: 0x5b2822, rock: 0x332428, snow: 0xff9866 },
    trim: 0xffb347,
    realm: {
      skyTint: [0.56, 0.32, 0.44],
      skyLight: 0.78,
      skyBright: 0.54,
      windowGlow: 3.4,
      brazierBounce: 1.65,
      emberMotes: 1.85,
      rimBoost: 1.65,
      sunHaze: [0xff4a1c, 1.35, 68],
      sunRays: [0.68, 0.96],
      heroDarks: [0.17, 0.36, 0.003],
      motes: 1.1,
      smoke: 1.0,
      gusts: 0.92,
    },
    grade: {
      exposure: 1.08,
      saturation: 1.22,
      shadows: [0.94, 0.86, 1.04],
      lights: [1.18, 0.88, 0.76],
      contrast: 0.29,
      vignette: 0.42,
    },
  },
};

const clamp = (v: number, lo: number, hi: number): number => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo);

export const lerpScalar = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Linearly interpolates two 24-bit RGB hex colors (`0xRRGGBB`) channel by channel. */
export const lerpHex = (a: number, b: number, t: number): number => {
  const k = clamp(t, 0, 1);
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  const r = Math.round(ar + (br - ar) * k) & 0xff;
  const g = Math.round(ag + (bg - ag) * k) & 0xff;
  const bl = Math.round(ab + (bb - ab) * k) & 0xff;
  return (r << 16) | (g << 8) | bl;
};

/** Linearly interpolates two 3-component RGB / vector tuples without mutation. */
export const lerpRgb = (a: readonly [number, number, number], b: readonly [number, number, number], t: number): Rgb => [
  lerpScalar(a[0], b[0], t),
  lerpScalar(a[1], b[1], t),
  lerpScalar(a[2], b[2], t),
];

const lerpPair = (
  a: readonly [number, number] | undefined,
  b: readonly [number, number] | undefined,
  t: number,
  fallback: readonly [number, number] = [0, 0],
): [number, number] | undefined => {
  if (!a && !b) return undefined;
  const lhs = a ?? fallback;
  const rhs = b ?? lhs;
  return [lerpScalar(lhs[0], rhs[0], t), lerpScalar(lhs[1], rhs[1], t)];
};

const lerpOptScalar = (a: number | undefined, b: number | undefined, t: number, fallback = 0): number | undefined => {
  if (a === undefined && b === undefined) return undefined;
  const lhs = a ?? fallback;
  const rhs = b ?? lhs;
  return lerpScalar(lhs, rhs, t);
};

const normalizeDir = (v: Rgb, fallback: Rgb): Rgb => {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(len) || len < 1e-6) return [...fallback] as Rgb;
  return [v[0] / len, v[1] / len, v[2] / len];
};

const hexLuminance = (hex: number): number => {
  const r = ((hex >> 16) & 0xff) / 255;
  const g = ((hex >> 8) & 0xff) / 255;
  const b = (hex & 0xff) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** Lifts dark ambient hex colors toward a clean neutral-warm fill until luminance meets `minLum`. */
const liftHexFloor = (hex: number, minLum: number, targetHex: number): number => {
  const lum = hexLuminance(hex);
  if (lum >= minLum) return hex;
  const targetLum = Math.max(minLum + 0.05, hexLuminance(targetHex));
  const k = clamp((minLum - lum) / Math.max(0.01, targetLum - lum), 0, 1);
  return lerpHex(hex, targetHex, k);
};

const cloneMood = (mood: Mood): Mood => ({
  sunDir: [...mood.sunDir] as Rgb,
  sunColor: mood.sunColor,
  sunIntensity: mood.sunIntensity,
  skyLight: mood.skyLight,
  groundLight: mood.groundLight,
  skyLightIntensity: mood.skyLightIntensity,
  fogColor: mood.fogColor,
  fogDensity: mood.fogDensity,
  mountains: { ...mood.mountains },
  banners: [mood.banners[0], mood.banners[1]],
  trim: mood.trim,
  realm: {
    ...mood.realm,
    wall: [mood.realm.wall[0], mood.realm.wall[1]],
    dressed: [mood.realm.dressed[0], mood.realm.dressed[1]],
    paving: [mood.realm.paving[0], mood.realm.paving[1]],
    roof: [mood.realm.roof[0], mood.realm.roof[1]],
    towerRoof: [mood.realm.towerRoof[0], mood.realm.towerRoof[1]],
    tint: { ...mood.realm.tint },
    ...(mood.realm.lift ? { lift: { ...mood.realm.lift } } : {}),
    ...(mood.realm.skyTint ? { skyTint: [...mood.realm.skyTint] as Rgb } : {}),
    ...(mood.realm.sunHaze ? { sunHaze: [...mood.realm.sunHaze] as [number, number, number] } : {}),
    ...(mood.realm.grassGlow ? { grassGlow: [...mood.realm.grassGlow] as [number, number] } : {}),
    ...(mood.realm.leafGlow ? { leafGlow: [...mood.realm.leafGlow] as [number, number] } : {}),
    ...(mood.realm.sunRays ? { sunRays: [...mood.realm.sunRays] as [number, number] } : {}),
    ...(mood.realm.farLand ? { farLand: [...mood.realm.farLand] as [number, number] } : {}),
    ...(mood.realm.clouds ? { clouds: [...mood.realm.clouds] as [number, number] } : {}),
    ...(mood.realm.heroDarks ? { heroDarks: [...mood.realm.heroDarks] as [number, number, number] } : {}),
    ...(mood.realm.water ? { water: [...mood.realm.water] as [number, number, number] } : {}),
  },
  grade: {
    exposure: mood.grade.exposure,
    saturation: mood.grade.saturation,
    shadows: [...mood.grade.shadows] as Rgb,
    lights: [...mood.grade.lights] as Rgb,
    contrast: mood.grade.contrast,
    vignette: mood.grade.vignette,
  },
});

/**
 * Applies the Fog/Darkness Relief accessibility pass to a mood without mutating inputs:
 * - Caps `fogDensity` at `<= 0.45 * baseMood.fogDensity`
 * - Raises ambient sky/ground/sun lighting floor & exposure
 * - Raises `heroDarks` lift & silhouette `rimBoost` so enemies read crisply in Eclipse/twilight
 */
export const applyFogRelief = (mood: Mood, baseMood: Mood = mood): Mood => {
  const out = cloneMood(mood);
  const fogCap = Math.max(0, baseMood.fogDensity * FOG_RELIEF_DENSITY_CAP);
  out.fogDensity = Math.min(out.fogDensity, fogCap);

  out.sunIntensity = Math.max(out.sunIntensity, FOG_RELIEF_FLOORS.minSunIntensity);
  out.skyLightIntensity = Math.max(out.skyLightIntensity, baseMood.skyLightIntensity, FOG_RELIEF_FLOORS.minSkyLightIntensity);
  out.skyLight = liftHexFloor(out.skyLight, FOG_RELIEF_FLOORS.minSkyLuminance, 0xc8cfe0);
  out.groundLight = liftHexFloor(out.groundLight, FOG_RELIEF_FLOORS.minGroundLuminance, 0x8a745c);

  out.realm.skyLight = Math.max(out.realm.skyLight, FOG_RELIEF_FLOORS.minRealmSkyLight);
  out.realm.skyBright = Math.max(out.realm.skyBright, FOG_RELIEF_FLOORS.minRealmSkyBright);
  if (out.realm.skyTint) {
    out.realm.skyTint = [
      Math.max(out.realm.skyTint[0], 0.86),
      Math.max(out.realm.skyTint[1], 0.84),
      Math.max(out.realm.skyTint[2], 0.88),
    ];
  }
  if (out.realm.sunHaze) {
    out.realm.sunHaze = [out.realm.sunHaze[0], Math.min(out.realm.sunHaze[1], 0.55), Math.max(out.realm.sunHaze[2], 120)];
  }

  const baseDarks = baseMood.realm.heroDarks ?? [0.11, 0.3, 0.003];
  const curDarks = out.realm.heroDarks ?? baseDarks;
  out.realm.heroDarks = [
    Math.max(curDarks[0], baseDarks[0] + FOG_RELIEF_FLOORS.heroDarksMostBoost, FOG_RELIEF_FLOORS.minHeroDarksMost),
    Math.max(curDarks[1], baseDarks[1] + FOG_RELIEF_FLOORS.heroDarksKneeBoost, FOG_RELIEF_FLOORS.minHeroDarksKnee),
    curDarks[2],
  ];
  out.realm.rimBoost = Math.max(out.realm.rimBoost ?? 1, FOG_RELIEF_FLOORS.minRimBoost);

  out.grade.exposure = Math.max(out.grade.exposure, baseMood.grade.exposure, FOG_RELIEF_FLOORS.minExposure);
  out.grade.vignette = Math.min(out.grade.vignette, FOG_RELIEF_FLOORS.maxVignette);
  out.grade.shadows = [
    Math.max(out.grade.shadows[0], FOG_RELIEF_FLOORS.minShadowRgb),
    Math.max(out.grade.shadows[1], FOG_RELIEF_FLOORS.minShadowRgb),
    Math.max(out.grade.shadows[2], FOG_RELIEF_FLOORS.minShadowRgb),
  ];

  return out;
};

/**
 * Pure mood blending engine: smoothly lerps all numeric, hex-color, and RGB fields of `baseMood`
 * toward `targetPhase` by `t` (`0..1`), then applies Fog/Darkness Relief when `fogRelief === true`.
 */
export const blendMood = (
  baseMood: Mood,
  targetPhase: PhasePresetName | PhaseMoodOverride | null,
  t: number,
  fogRelief = false,
): Mood => {
  const k = clamp(t, 0, 1);
  const override: PhaseMoodOverride | null =
    typeof targetPhase === 'string' ? (PHASE_PRESETS[targetPhase] ?? null) : targetPhase;

  if (!override || k === 0) {
    const baseCopy = cloneMood(baseMood);
    return fogRelief ? applyFogRelief(baseCopy, baseMood) : baseCopy;
  }

  const br = baseMood.realm;
  const tr = override.realm ?? {};
  const bm = baseMood.mountains;
  const tm = override.mountains ?? {};
  const bg = baseMood.grade;
  const tg = override.grade ?? {};

  const tint: Record<string, number> = { ...br.tint };
  if (tr.tint) {
    for (const [key, targetHex] of Object.entries(tr.tint)) {
      tint[key] = tint[key] !== undefined ? lerpHex(tint[key]!, targetHex, k) : targetHex;
    }
  }

  let lift: Record<string, number> | undefined = br.lift ? { ...br.lift } : undefined;
  if (tr.lift) {
    lift = lift ?? {};
    for (const [key, targetVal] of Object.entries(tr.lift)) {
      lift[key] = lerpScalar(lift[key] ?? 1, targetVal, k);
    }
  }

  // `sunHaze` is [hexColor, strength, reachMetres] — interpolate element 0 as RGB hex, 1 & 2 as scalars!
  let sunHaze: [number, number, number] | undefined;
  if (br.sunHaze || tr.sunHaze) {
    const a = br.sunHaze ?? [baseMood.fogColor, 0, 100];
    const b = tr.sunHaze ?? a;
    sunHaze = [lerpHex(a[0], b[0], k), lerpScalar(a[1], b[1], k), lerpScalar(a[2], b[2], k)];
  }

  let heroDarks: [number, number, number] | undefined;
  if (br.heroDarks || tr.heroDarks) {
    const a = br.heroDarks ?? [0, 0.3, 0.003];
    const b = tr.heroDarks ?? a;
    heroDarks = lerpRgb(a, b, k);
  }

  let water: [number, number, number] | undefined;
  if (br.water || tr.water) {
    const a = br.water ?? [0.6, 40, 0.08];
    const b = tr.water ?? a;
    water = lerpRgb(a, b, k);
  }

  let skyTint: Rgb | undefined;
  if (br.skyTint || tr.skyTint) {
    skyTint = lerpRgb(br.skyTint ?? [1, 1, 1], tr.skyTint ?? br.skyTint ?? [1, 1, 1], k);
  }

  const realm: Realm = {
    wall: [br.wall[0], br.wall[1]],
    dressed: [br.dressed[0], br.dressed[1]],
    paving: [br.paving[0], br.paving[1]],
    roof: [br.roof[0], br.roof[1]],
    towerRoof: [br.towerRoof[0], br.towerRoof[1]],
    tint,
    ...(lift ? { lift } : {}),
    sky: tr.sky ?? br.sky,
    skySun: lerpScalar(br.skySun, tr.skySun ?? br.skySun, k),
    skyLight: lerpScalar(br.skyLight, tr.skyLight ?? br.skyLight, k),
    skyBright: lerpScalar(br.skyBright, tr.skyBright ?? br.skyBright, k),
    ...(skyTint ? { skyTint } : {}),
    autumn: lerpScalar(br.autumn, tr.autumn ?? br.autumn, k),
    windowGlow: lerpScalar(br.windowGlow, tr.windowGlow ?? br.windowGlow, k),
    ...(br.brazierBounce !== undefined || tr.brazierBounce !== undefined
      ? { brazierBounce: lerpOptScalar(br.brazierBounce, tr.brazierBounce, k, 0) }
      : {}),
    ...(br.emberMotes !== undefined || tr.emberMotes !== undefined
      ? { emberMotes: lerpOptScalar(br.emberMotes, tr.emberMotes, k, 0) }
      : {}),
    ...(br.rimBoost !== undefined || tr.rimBoost !== undefined
      ? { rimBoost: lerpOptScalar(br.rimBoost, tr.rimBoost, k, 1) }
      : {}),
    ...(sunHaze ? { sunHaze } : {}),
    ...(br.grassGlow || tr.grassGlow ? { grassGlow: lerpPair(br.grassGlow, tr.grassGlow, k, [1, 3]) } : {}),
    ...(br.shadeGrass !== undefined || tr.shadeGrass !== undefined
      ? { shadeGrass: lerpOptScalar(br.shadeGrass, tr.shadeGrass, k, 0) }
      : {}),
    ...(br.leafGlow || tr.leafGlow ? { leafGlow: lerpPair(br.leafGlow, tr.leafGlow, k, [1, 3]) } : {}),
    ...(br.sunRays || tr.sunRays ? { sunRays: lerpPair(br.sunRays, tr.sunRays, k, [0, 0.9]) } : {}),
    ...(br.shade !== undefined || tr.shade !== undefined ? { shade: lerpOptScalar(br.shade, tr.shade, k, 1) } : {}),
    ...(br.farLand || tr.farLand ? { farLand: lerpPair(br.farLand, tr.farLand, k, [1, 0.6]) } : {}),
    ...(br.clouds || tr.clouds ? { clouds: lerpPair(br.clouds, tr.clouds, k, [0.8, 0.3]) } : {}),
    ...(br.heroRelief !== undefined || tr.heroRelief !== undefined
      ? { heroRelief: lerpOptScalar(br.heroRelief, tr.heroRelief, k, 0.004) }
      : {}),
    ...(heroDarks ? { heroDarks } : {}),
    ...(br.motes !== undefined || tr.motes !== undefined ? { motes: lerpOptScalar(br.motes, tr.motes, k, 0) } : {}),
    ...(br.smoke !== undefined || tr.smoke !== undefined ? { smoke: lerpOptScalar(br.smoke, tr.smoke, k, 0) } : {}),
    ...(br.leaves !== undefined || tr.leaves !== undefined ? { leaves: lerpOptScalar(br.leaves, tr.leaves, k, 0) } : {}),
    ...(br.birds !== undefined || tr.birds !== undefined ? { birds: lerpOptScalar(br.birds, tr.birds, k, 0) } : {}),
    ...(br.gusts !== undefined || tr.gusts !== undefined ? { gusts: lerpOptScalar(br.gusts, tr.gusts, k, 0) } : {}),
    ...(br.trample !== undefined || tr.trample !== undefined ? { trample: lerpOptScalar(br.trample, tr.trample, k, 0) } : {}),
    ...(water ? { water } : {}),
  };

  const blended: Mood = {
    sunDir: override.sunDir ? normalizeDir(lerpRgb(baseMood.sunDir, override.sunDir, k), baseMood.sunDir) : ([...baseMood.sunDir] as Rgb),
    sunColor: override.sunColor !== undefined ? lerpHex(baseMood.sunColor, override.sunColor, k) : baseMood.sunColor,
    sunIntensity: lerpScalar(baseMood.sunIntensity, override.sunIntensity ?? baseMood.sunIntensity, k),
    skyLight: override.skyLight !== undefined ? lerpHex(baseMood.skyLight, override.skyLight, k) : baseMood.skyLight,
    groundLight: override.groundLight !== undefined ? lerpHex(baseMood.groundLight, override.groundLight, k) : baseMood.groundLight,
    skyLightIntensity: lerpScalar(baseMood.skyLightIntensity, override.skyLightIntensity ?? baseMood.skyLightIntensity, k),
    fogColor: override.fogColor !== undefined ? lerpHex(baseMood.fogColor, override.fogColor, k) : baseMood.fogColor,
    fogDensity: lerpScalar(baseMood.fogDensity, override.fogDensity ?? baseMood.fogDensity, k),
    mountains: {
      haze: tm.haze !== undefined ? lerpHex(bm.haze, tm.haze, k) : bm.haze,
      rock: tm.rock !== undefined ? lerpHex(bm.rock, tm.rock, k) : bm.rock,
      snow: tm.snow !== undefined ? lerpHex(bm.snow, tm.snow, k) : bm.snow,
    },
    banners: override.banners
      ? [lerpHex(baseMood.banners[0], override.banners[0], k), lerpHex(baseMood.banners[1], override.banners[1], k)]
      : [baseMood.banners[0], baseMood.banners[1]],
    trim: override.trim !== undefined ? lerpHex(baseMood.trim, override.trim, k) : baseMood.trim,
    realm,
    grade: {
      exposure: lerpScalar(bg.exposure, tg.exposure ?? bg.exposure, k),
      saturation: lerpScalar(bg.saturation, tg.saturation ?? bg.saturation, k),
      shadows: tg.shadows ? lerpRgb(bg.shadows, tg.shadows, k) : ([...bg.shadows] as Rgb),
      lights: tg.lights ? lerpRgb(bg.lights, tg.lights, k) : ([...bg.lights] as Rgb),
      contrast: lerpScalar(bg.contrast, tg.contrast ?? bg.contrast, k),
      vignette: lerpScalar(bg.vignette, tg.vignette ?? bg.vignette, k),
    },
  };

  return fogRelief ? applyFogRelief(blended, baseMood) : blended;
};
