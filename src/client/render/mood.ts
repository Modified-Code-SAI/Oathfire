// The look of the world in one place: where the sun sits and what colour it is, the haze, the photographed
// materials everything is built from, the cloth colours, and the final colour grade. Golden Hour (`DEFAULT_MOOD`)
// is the foundation, with distinct "Sun & Storm" per-map moods in `MAP_MOODS` and `moodFor(mapId)`.

export type Rgb = [number, number, number];

/**
 * The world's materials and weather: photographed stone, timber, tile and earth under a real sky, to sit with
 * the hero models.
 */
export interface Realm {
  /** Material folders in assets/world, each with the metres one repeat of its picture covers. */
  wall: [string, number];
  dressed: [string, number];
  paving: [string, number];
  roof: [string, number];
  towerRoof: [string, number];
  /** Tints laid over the photographed colour of a kind of surface. Anything left out stays as photographed. */
  tint: Record<string, number>;
  /** Brightens a kind of surface that was photographed darker than it is wanted. 1 leaves it alone. */
  lift?: Record<string, number>;
  /** The sky panorama in assets/world/sky, and how far across it (0 to 1) its sun sits. */
  sky: string;
  skySun: number;
  /** How strongly the sky lights the world, and how bright the sky itself is drawn. */
  skyLight: number;
  skyBright: number;
  /** Optional linear RGB tint multiplied into the sky dome and PMREM environment map. Left out, neutral [1, 1, 1]. */
  skyTint?: Rgb;
  /** Share of the trees that have turned for autumn, and how brightly the windows beyond the walls are lit. */
  autumn: number;
  windowGlow: number;
  /**
   * Warm torch/brazier glow boost on twilight/dusk maps (0..1+): intensifies brazier flames, adds warm
   * emissive bounce pools around fire bowls, and warms the ground IBL bounce without adding dynamic lights.
   */
  brazierBounce?: number;
  /**
   * Drifting glowing ember/ash motes in the air (0..1+): visible even in cool shadows and slate/twilight
   * atmospheres such as Hewnhollow and Bellgarth.
   */
  emberMotes?: number;
  /** Optional linear RGB tint for drifting air motes (e.g. emerald fireflies in Fanewood, gold harvest sparks). */
  emberMoteTint?: Rgb;
  /** Multiplier on hero silhouette rim lighting for dusk/dramatic lighting readability (defaults to 1). */
  rimBoost?: number;
  /**
   * The colour the haze gains as it lies toward the sun, how strongly, and over how many metres sunlit air
   * builds up between the eye and what it sees. Left out, the haze is one colour all round.
   */
  sunHaze?: [number, number, number];
  /**
   * How brightly short grass glows when the sun is behind it (1 is as bright as the sun from straight above),
   * and how narrowly around the sun it does: higher is narrower. Left out, grass does not glow.
   */
  grassGlow?: [number, number];
  /**
   * Light from the sky through the blades of short grass in the sun's shadow, so shaded lawns are a cool green
   * and not near black: how much more sky light they get, where 1 is twice as much. Left out, none.
   */
  shadeGrass?: number;
  /** The same for the leaves of trees and vines. Left out, leaves do not glow. */
  leafGlow?: [number, number];
  /**
   * Rays of sunlight through the gaps between things, when the eye looks toward the sun: how bright they are,
   * and how far they reach toward the eye (0 to 1 of the way from the sun). Left out, there are none.
   */
  sunRays?: [number, number];
  /**
   * How much the sky's light is dimmed at the foot of walls, in corners and under roofs: 1 for as much as the
   * walls hide, more to deepen it. Left out, it is not dimmed (see worldShade.ts).
   */
  shade?: number;
  /**
   * The far hills and mountains: how deep the gullies and crests the low sun picks out on them are, and how
   * much of the haze is lifted off the peaks, 0 to 1. Left out, neither (see farLand.ts).
   */
  farLand?: [number, number];
  /**
   * Cloud shadows drifting over the far hills and mountains: how much of the sun they take away, 0 to 1, and
   * how much of the sky is cloud, 0 to 1. Left out, none (see farLand.ts).
   */
  clouds?: [number, number];
  /**
   * How deep the relief painted on the heroes reads in the light, in metres from the picture's darkest to
   * its lightest. Left out, none (see heroSurface.ts).
   */
  heroRelief?: number;
  /**
   * The heroes' darkest paint raised, so that black steel, black leather and dark cloth show their shape in the
   * light instead of standing as black patches: the most that is added, the brightness from which paint is left
   * alone, and the brightness below which less and less is added (the painted gaps between plates stay black). All
   * as light given back, 0 to 1. Left out, none (see heroSurface.ts).
   */
  heroDarks?: [number, number, number];
  /**
   * Motes of dust and pollen in the air near the eye, glinting where the sun reaches them: how bright a mote
   * side-on to the sun is, against a white wall in full sun. Left out, none (see motes.ts).
   */
  motes?: number;
  /**
   * Smoke rising from every chimney, leaning on the breeze and lit by the low sun: how thick it is where it is
   * thickest, 0 to 1. Left out, none (see smoke.ts).
   */
  smoke?: number;
  /**
   * Leaves now and then coming down from the trees, most from those that have turned: the share of the most a
   * tree can have falling that do, 0 to 1. Left out, none (see leaves.ts).
   */
  leaves?: number;
  /**
   * Birds wheeling high over the map in small flocks, now beating their wings and now gliding: how many there
   * are in all. Left out, none (see birds.ts).
   */
  birds?: number;
  /**
   * Gusts of wind rolling across the map over the steady breeze, flattening grass and wheat into paler patches
   * and stirring leaves and cloth harder: how strong the strongest are, 0 to 1. Left out, none (see `GUST` in real.ts).
   */
  gusts?: number;
  /**
   * Grass and wheat pushed aside and trodden down by everyone who walks through it, lying flat behind them for a
   * few seconds before springing back: how wide and how long, 0 to 1. Left out, none (see trample.ts).
   */
  trample?: number;
  /**
   * The river: how rough its ripples are near the eye, how far off they have settled to half (metres), and
   * how blurred what it mirrors is. Left out, it is the old painted water (see water.ts).
   */
  water?: [number, number, number];
}

export interface Mood {
  /** Direction toward the sun. Low values of the middle number mean long shadows. */
  sunDir: Rgb;
  sunColor: number;
  sunIntensity: number;
  /** Light from the sky above and bounced from the ground below; this is what colours shadows. */
  skyLight: number;
  groundLight: number;
  skyLightIntensity: number;
  fogColor: number;
  fogDensity: number;
  mountains: { haze: number; rock: number; snow: number };
  /** The two colours of the wall banners, and their trim. */
  banners: [number, number];
  trim: number;
  realm: Realm;
  grade: {
    exposure: number;
    saturation: number;
    /** Colour pushed into the dark and the bright parts of the picture. */
    shadows: Rgb;
    lights: Rgb;
    contrast: number;
    vignette: number;
  };
}

/**
 * Golden Hour, the look Austin chose: pale golden stone in the last warm hour of sun, with long shadows,
 * clay and slate roofs, autumn in the trees and lit windows beyond the walls.
 */
export const DEFAULT_MOOD: Mood = {
  sunDir: [-0.72, 0.4, 0.4],
  sunColor: 0xffc98c,
  sunIntensity: 3.4,
  // The sky's own light, for the hands in the first-person view and for the moment before the sky picture arrives.
  skyLight: 0xc9c4d6,
  groundLight: 0x66583c,
  skyLightIntensity: 1.7,
  fogColor: 0xd9c7b4,
  fogDensity: 0.005,
  mountains: { haze: 0xb39f98, rock: 0x776e6e, snow: 0xfbeedd },
  banners: [0x8e1f1a, 0x1d4c63],
  trim: 0xc9a24a,
  realm: {
    wall: ['sandstone_blocks_05', 2.6],
    dressed: ['large_floor_tiles_02', 2.4],
    paving: ['cobblestone_floor_04', 2.6],
    roof: ['clay_roof_tiles_02', 2.4],
    towerRoof: ['roof_slates_03', 2.2],
    tint: { dressed: 0xf2e6d0, plaster: 0xf1e6d2, field: 0x86ad7c, roof: 0xd9dde0 },
    lift: { dressed: 1.8 },
    sky: 'kloppenheim_06_puresky',
    skySun: 0.5795,
    skyLight: 1.25,
    skyBright: 1.1,
    autumn: 0.4,
    windowGlow: 1.6,
    sunHaze: [0xffb46a, 0.9, 90],
    grassGlow: [1.4, 3],
    shadeGrass: 1,
    leafGlow: [1.4, 3],
    sunRays: [0.35, 0.9],
    shade: 1,
    farLand: [1, 0.6],
    clouds: [0.85, 0.3],
    water: [0.6, 40, 0.08],
    heroRelief: 0.004,
    heroDarks: [0.11, 0.3, 0.003],
    motes: 0.6,
    smoke: 0.6,
    leaves: 0.5,
    birds: 9,
    gusts: 0.5,
    trample: 0.5,
  },
  grade: { exposure: 1.04, saturation: 1.08, shadows: [0.95, 0.97, 1.06], lights: [1.05, 1.01, 0.94], contrast: 0.22, vignette: 0.3 },
};

/** Derives a per-map mood from Golden Hour without mutating `DEFAULT_MOOD`. */
const deriveMood = (
  over: Partial<Omit<Mood, 'realm' | 'grade' | 'mountains'>> & {
    realm?: Partial<Realm>;
    grade?: Partial<Mood['grade']>;
    mountains?: Partial<Mood['mountains']>;
  },
): Mood => ({
  ...DEFAULT_MOOD,
  ...over,
  mountains: { ...DEFAULT_MOOD.mountains, ...over.mountains },
  realm: {
    ...DEFAULT_MOOD.realm,
    ...over.realm,
    tint: { ...DEFAULT_MOOD.realm.tint, ...over.realm?.tint },
    lift: { ...DEFAULT_MOOD.realm.lift, ...over.realm?.lift },
  },
  grade: { ...DEFAULT_MOOD.grade, ...over.grade },
});

/**
 * Per-map "Sun & Storm" moods: distinct color scripts and weather signatures while keeping
 * competitive hero silhouette clarity high everywhere. Sun directions match each map's
 * architectural sightlines from `site.ts`.
 */
export const MAP_MOODS: Readonly<Record<string, Mood>> = {
  // Proving Yard: original Golden Hour baseline.
  yard: DEFAULT_MOOD,

  // Vowbridge — Golden Hour: signature warm amber bridge over the sunlit river.
  vowbridge: deriveMood({
    sunDir: [-0.22, 0.62, 0.75],
    sunColor: 0xffc98c,
    sunIntensity: 3.45,
    skyLight: 0xc9c4d6,
    groundLight: 0x66583c,
    fogColor: 0xd9c7b4,
    fogDensity: 0.0048,
    realm: {
      skyTint: [1.02, 0.99, 0.94],
      skyBright: 1.12,
      windowGlow: 1.7,
      brazierBounce: 0.36,
      emberMotes: 0.34,
      emberMoteTint: [1.0, 0.88, 0.62],
      sunHaze: [0xffb46a, 0.92, 90],
      sunRays: [0.38, 0.9],
      motes: 0.65,
    },
    grade: { exposure: 1.04, saturation: 1.09, shadows: [0.95, 0.97, 1.06], lights: [1.06, 1.01, 0.93], contrast: 0.22, vignette: 0.3 },
  }),

  // Harrowmill — Harvest Afternoon: rich amber-gold sun pouring over swaying autumn wheatfields.
  harrowmill: deriveMood({
    sunDir: [-0.52, 0.42, 0.74],
    sunColor: 0xffbd70,
    sunIntensity: 3.6,
    skyLight: 0xd2c9c4,
    groundLight: 0x735b38,
    skyLightIntensity: 1.72,
    fogColor: 0xdec7a4,
    fogDensity: 0.0045,
    mountains: { haze: 0xc2a58c, rock: 0x7a6c64, snow: 0xfff0d4 },
    realm: {
      skyTint: [1.06, 0.97, 0.86],
      skyLight: 1.28,
      skyBright: 1.14,
      autumn: 0.64,
      windowGlow: 1.5,
      brazierBounce: 0.34,
      emberMotes: 0.48,
      emberMoteTint: [1.0, 0.86, 0.44],
      sunHaze: [0xffaa52, 1.0, 86],
      grassGlow: [1.55, 2.8],
      leafGlow: [1.55, 2.8],
      sunRays: [0.42, 0.92],
      motes: 0.75,
      leaves: 0.68,
      gusts: 0.62,
    },
    grade: { exposure: 1.05, saturation: 1.12, shadows: [0.96, 0.95, 1.02], lights: [1.08, 1.01, 0.90], contrast: 0.22, vignette: 0.29 },
  }),

  // Fanewood — Misty Morning Glade: cool silver-sage morning mist with dappled pale-gold sunbeams.
  fanewood: deriveMood({
    sunDir: [-0.6, 0.4, 0.69],
    sunColor: 0xffe4b8,
    sunIntensity: 3.15,
    skyLight: 0xc2d8dd,
    groundLight: 0x4b5c46,
    skyLightIntensity: 1.85,
    fogColor: 0xc4d5d1,
    fogDensity: 0.0068,
    mountains: { haze: 0xaabeb9, rock: 0x62706d, snow: 0xf4faf8 },
    realm: {
      tint: { dressed: 0xebebe0, plaster: 0xe9eee6, field: 0x7aa878, roof: 0xcfdad8 },
      skyTint: [0.88, 1.01, 1.05],
      skyLight: 1.32,
      skyBright: 1.08,
      autumn: 0.18,
      windowGlow: 1.15,
      brazierBounce: 0.42,
      emberMotes: 0.72,
      emberMoteTint: [0.44, 1.15, 0.64],
      sunHaze: [0xddebd8, 0.95, 72],
      grassGlow: [1.55, 2.7],
      shadeGrass: 1.18,
      leafGlow: [1.6, 2.7],
      sunRays: [0.55, 0.95],
      motes: 0.85,
      leaves: 0.38,
      gusts: 0.42,
      birds: 11,
    },
    grade: { exposure: 1.05, saturation: 1.06, shadows: [0.92, 0.99, 1.05], lights: [1.03, 1.02, 0.96], contrast: 0.2, vignette: 0.28 },
  }),

  // Bellgarth — Late-Dusk Violet-Gold: dramatic twilight abbey with glowing windows & warm torch/brazier bounce.
  bellgarth: deriveMood({
    sunDir: [-0.38, 0.62, 0.68],
    sunColor: 0xffa060,
    sunIntensity: 2.75,
    skyLight: 0x8e86be,
    groundLight: 0x5c4138,
    skyLightIntensity: 1.75,
    fogColor: 0x766c8e,
    fogDensity: 0.0058,
    mountains: { haze: 0x6c6184, rock: 0x4d465e, snow: 0xe6d4dc },
    realm: {
      skyTint: [0.76, 0.68, 1.04],
      skyLight: 0.98,
      skyBright: 0.84,
      autumn: 0.5,
      windowGlow: 2.6,
      brazierBounce: 1.0,
      emberMotes: 0.48,
      emberMoteTint: [1.0, 0.74, 0.56],
      rimBoost: 1.18,
      sunHaze: [0xe88b5a, 0.92, 82],
      grassGlow: [1.1, 3.2],
      shadeGrass: 0.85,
      leafGlow: [1.15, 3.2],
      sunRays: [0.42, 0.9],
      heroDarks: [0.14, 0.34, 0.003],
      motes: 0.45,
      smoke: 0.78,
      birds: 7,
    },
    grade: { exposure: 1.08, saturation: 1.14, shadows: [0.94, 0.92, 1.12], lights: [1.09, 0.99, 0.90], contrast: 0.24, vignette: 0.34 },
  }),

  // Hewnhollow — High-Altitude Amber-Slate: crisp mountain quarry with cool slate shadows & drifting embers/dust.
  hewnhollow: deriveMood({
    sunDir: [-0.3, 0.66, 0.69],
    sunColor: 0xffbe78,
    sunIntensity: 3.5,
    skyLight: 0x9eb2c4,
    groundLight: 0x5a5046,
    skyLightIntensity: 1.65,
    fogColor: 0x9aa3ad,
    fogDensity: 0.0048,
    mountains: { haze: 0x8a95a4, rock: 0x5c6470, snow: 0xf2f4f8 },
    realm: {
      tint: { dressed: 0xe8e2d8, plaster: 0xe8e4dc, field: 0x7c9674, roof: 0xcfd6de },
      skyTint: [0.9, 0.95, 1.08],
      skyLight: 1.14,
      skyBright: 0.95,
      autumn: 0.35,
      windowGlow: 3.1,
      brazierBounce: 0.95,
      emberMotes: 1.15,
      emberMoteTint: [1.0, 0.72, 0.38],
      rimBoost: 1.12,
      sunHaze: [0xf4a45a, 0.88, 94],
      sunRays: [0.42, 0.9],
      motes: 0.78,
      smoke: 0.76,
      gusts: 0.7,
      birds: 8,
    },
    grade: { exposure: 1.04, saturation: 1.06, shadows: [0.91, 0.96, 1.08], lights: [1.08, 1.00, 0.92], contrast: 0.25, vignette: 0.3 },
  }),

  // The Ashen Crucible — Volcanic-Cathedral Obsidian-Ember Dusk: dark quarried basalt walls,
  // scorched volcanic paving, crimson-ember dusk sky, rich magma-moat bounce, dense embers, and 1.25x rim light.
  crucible: deriveMood({
    sunDir: [-0.34, 0.56, 0.75],
    sunColor: 0xff9858,
    sunIntensity: 3.15,
    skyLight: 0x7e88ba,
    groundLight: 0xa84c26,
    skyLightIntensity: 1.98,
    fogColor: 0x523442,
    fogDensity: 0.0054,
    mountains: { haze: 0x543442, rock: 0x302b3c, snow: 0xeeb496 },
    trim: 0xeba848,
    realm: {
      wall: ['quarry_wall', 2.8],
      dressed: ['rock_ground', 2.6],
      paving: ['cobblestone_floor_04', 2.6],
      roof: ['roof_slates_03', 2.2],
      towerRoof: ['roof_slates_03', 2.2],
      tint: {
        wall: 0x848696,
        dressed: 0x9896a4,
        paving: 0x867a7e,
        plaster: 0x8a8694,
        field: 0x52484c,
        roof: 0x64687c,
        slate: 0x5c6276,
      },
      lift: { wall: 1.12, dressed: 1.18 },
      skyTint: [0.74, 0.42, 0.52],
      skyLight: 0.98,
      skyBright: 0.7,
      autumn: 0.72,
      windowGlow: 3.1,
      brazierBounce: 1.45,
      emberMotes: 1.65,
      rimBoost: 1.25,
      sunHaze: [0xf4682c, 1.22, 76],
      grassGlow: [1.05, 3.2],
      shadeGrass: 0.85,
      leafGlow: [1.1, 3.2],
      sunRays: [0.54, 0.94],
      heroDarks: [0.16, 0.36, 0.003],
      motes: 0.85,
      smoke: 0.95,
      gusts: 0.78,
      birds: 3,
    },
    grade: { exposure: 1.07, saturation: 1.16, shadows: [0.88, 0.90, 1.12], lights: [1.15, 0.96, 0.84], contrast: 0.27, vignette: 0.36 },
  }),
};

/** Returns the mood for a map ID, mapping Proving Yard variants and unknown IDs to `MAP_MOODS.yard` (`DEFAULT_MOOD`). */
export const moodFor = (mapId: string): Mood => {
  if (Object.prototype.hasOwnProperty.call(MAP_MOODS, mapId)) return MAP_MOODS[mapId]!;
  if (mapId === 'yard-match' || mapId.startsWith('proving-yard')) return MAP_MOODS.yard!;
  return DEFAULT_MOOD;
};
