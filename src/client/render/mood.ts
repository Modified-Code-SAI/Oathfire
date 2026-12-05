// The mood of the world in one place: where the sun sits and what colour it is,
// the sky, the haze, how every painted surface is tinted, the cloth colours, and
// the final colour grade. Swapping the mood re-dresses the same yard without
// touching its shape, so a look can be chosen from real pictures.

export type Rgb = [number, number, number];

export interface SkyColors {
  zenith: number;
  mid: number;
  horizon: number;
  ground: number;
  sun: number;
  cloudLit: number;
  cloudMid: number;
  cloudShade: number;
  /** How much of the sky the clouds fill, 0 to 1. */
  cover: number;
  /** Brightness of the glow around the sun. 1 is a clear day. */
  glow: number;
  /** How soft the clouds are: 0 is flat blocked-in paint, 1 melts the tones together. */
  soft: number;
}

/** How the picture is drawn, as opposed to how it is lit: the difference between a cartoon and a painting. */
export interface Style {
  /** How banded the light is: 1 is three flat tones, 0 is a smooth roll from light to shadow. */
  banding: number;
  /** Softness of the joins between tones. 1 is brushed; near 0 is a crisp cel edge. */
  bandSoft: number;
  /** How strongly brush dabs show on surfaces. 0 is flat colour, 1 is as painted, above 1 is punchier. */
  detail: number;
  /** Fineness of the brushwork. Above 1 the dabs, and the cobbles, get smaller. */
  grain: number;
  /** How hand-made the built shapes are: 1 is the full storybook wobble and roundness, 0 is ruler-straight. */
  handMade: number;
  /** Rows of stone in the yard walls. More rows means smaller, more believable blocks. */
  courses: number;
  /** Largest radius of the brush-dab filter over the finished picture. 0 leaves the picture crisp. */
  painterly: number;
  /** Width of the grass blades. 1 is the broad storybook blade; lower is finer grass, and more of it. */
  blade: number;
}

const STORYBOOK_STYLE: Style = { banding: 1, bandSoft: 1, detail: 1, grain: 1, handMade: 1, courses: 5, painterly: 3, blade: 1 };

/**
 * A world built from photographed materials, to sit with the hero models: real stone, timber, tile and
 * earth under a real sky. A look without one is painted.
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
  /** Share of the trees that have turned for autumn, and how brightly the windows beyond the walls are lit. */
  autumn: number;
  windowGlow: number;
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
  id: string;
  name: string;
  /** Direction toward the sun. Low values of the middle number mean long shadows. */
  sunDir: Rgb;
  sunColor: number;
  sunIntensity: number;
  /** Light from the sky above and bounced from the ground below; this is what colours shadows. */
  skyLight: number;
  groundLight: number;
  skyLightIntensity: number;
  /** Share of sky light kept on sunlit surfaces. Higher is flatter, like an overcast day. */
  ambientInLight: number;
  fogColor: number;
  fogDensity: number;
  sky: SkyColors;
  style: Style;
  /** Colour strength of the paint itself. Below 1 the surfaces turn toward grey, so the light's colour takes over. */
  paintSaturation: number;
  /** Tints multiplied over each kind of painted surface. Anything left out stays as painted. */
  paint: Record<string, number>;
  mountains: { haze: number; rock: number; snow: number };
  /** The two colours of the wall banners, their trim, and the small flags on the lines. No flag colours means no lines. */
  banners: [number, number];
  trim: number;
  bunting: number[];
  flowers: boolean;
  realm?: Realm;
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

const storybook: Mood = {
  id: 'storybook',
  name: 'Storybook',
  sunDir: [-0.44, 0.72, 0.5],
  sunColor: 0xffdfae,
  sunIntensity: 3.2,
  skyLight: 0x9fb8ff,
  groundLight: 0xe7c79a,
  skyLightIntensity: 2.3,
  ambientInLight: 0.35,
  fogColor: 0xc4dcf2,
  fogDensity: 0.0062,
  sky: {
    zenith: 0x2f74dc, mid: 0x6fbcf2, horizon: 0xffe6bd, ground: 0xb9d2c0, sun: 0xfff1c9,
    cloudLit: 0xfffaf0, cloudMid: 0xf3dccb, cloudShade: 0xa9aede, cover: 0.5, glow: 1, soft: 0,
  },
  style: STORYBOOK_STYLE,
  paintSaturation: 1,
  paint: {},
  mountains: { haze: 0xd3e4f4, rock: 0x9db4e0, snow: 0xfbfdff },
  banners: [0xf0742c, 0x1f8f95],
  trim: 0xf2c14e,
  bunting: [0xf0742c, 0x1f8f95, 0xfff0cf, 0xf2c14e, 0xd9507a],
  flowers: true,
  grade: { exposure: 1, saturation: 1.14, shadows: [0.96, 0.98, 1.06], lights: [1.04, 1.01, 0.95], contrast: 0.18, vignette: 0.3 },
};

// ---------------------------------------------------------------------------
// Four ways of making the storybook yard less of a cartoon. Each keeps the
// bright daylight and changes how the picture is drawn.

/** Hand-painted and heroic: believable stonework, light that rolls over forms, colour that is rich but natural. */
const paintedRealm: Mood = {
  ...storybook,
  id: 'painted',
  name: 'Painted Realm',
  sunDir: [-0.5, 0.62, 0.5],
  sunColor: 0xffe2b8,
  sunIntensity: 3.3,
  skyLight: 0x9ab6f0,
  groundLight: 0xd8b890,
  skyLightIntensity: 2.2,
  ambientInLight: 0.4,
  fogColor: 0xc0d6ea,
  fogDensity: 0.0058,
  sky: {
    zenith: 0x2c68c8, mid: 0x6cb2ea, horizon: 0xfbe4c0, ground: 0xb9d2c0, sun: 0xfff1c9,
    cloudLit: 0xfffaf0, cloudMid: 0xeedccc, cloudShade: 0xa8b0d8, cover: 0.42, glow: 1, soft: 0.7,
  },
  style: { banding: 0.3, bandSoft: 1.6, detail: 1.15, grain: 1.7, handMade: 0.45, courses: 8, painterly: 1, blade: 0.6 },
  paintSaturation: 0.92,
  paint: { stone: 0xeee6dc },
  bunting: [],
  grade: { exposure: 1, saturation: 1.08, shadows: [0.94, 0.98, 1.08], lights: [1.05, 1.01, 0.95], contrast: 0.26, vignette: 0.28 },
};

/** Clean cel shading: flat colour in two crisp tones, a clear bright sky, nothing smudged. */
const sunlitCel: Mood = {
  ...storybook,
  id: 'cel',
  name: 'Sunlit Cel',
  sunColor: 0xfff0d0,
  sunIntensity: 3.2,
  skyLight: 0xa8c8ff,
  groundLight: 0xe8d8b0,
  skyLightIntensity: 2.8,
  ambientInLight: 0.45,
  fogColor: 0xcfe6fa,
  fogDensity: 0.0052,
  sky: {
    zenith: 0x3a8ae8, mid: 0x86ccf8, horizon: 0xeaf6ff, ground: 0xc4dcc8, sun: 0xfff6dc,
    cloudLit: 0xffffff, cloudMid: 0xe8f0fc, cloudShade: 0xb4c8ee, cover: 0.38, glow: 1, soft: 0.1,
  },
  style: { banding: 1, bandSoft: 0.22, detail: 0.3, grain: 0.9, handMade: 0.7, courses: 5, painterly: 0, blade: 1 },
  paintSaturation: 1.1,
  bunting: [],
  grade: { exposure: 1.04, saturation: 1.12, shadows: [0.95, 1.0, 1.08], lights: [1.03, 1.02, 0.97], contrast: 0.14, vignette: 0.18 },
};

/** Today's storybook, a little older: calmer colour, finer brushwork, straighter stone, late-afternoon light. */
const storybookEvolved: Mood = {
  ...storybook,
  id: 'evolved',
  name: 'Storybook Evolved',
  sunDir: [-0.6, 0.5, 0.42],
  sunColor: 0xffd6a0,
  sunIntensity: 3.3,
  sky: { ...storybook.sky, cover: 0.45 },
  style: { banding: 0.75, bandSoft: 1.2, detail: 1, grain: 1.3, handMade: 0.7, courses: 6, painterly: 2, blade: 0.85 },
  paintSaturation: 0.88,
  bunting: [0xc8642c, 0x1f7a80, 0xe8dcc0],
  grade: { exposure: 1, saturation: 1.04, shadows: [0.96, 0.98, 1.06], lights: [1.05, 1.01, 0.94], contrast: 0.22, vignette: 0.3 },
};

/** The most grounded: weathered stone and timber, earthy colour, soft natural light, nothing cartoon about it. */
const stoneAndSteel: Mood = {
  ...storybook,
  id: 'stone',
  name: 'Stone & Steel',
  sunDir: [-0.55, 0.55, 0.45],
  sunColor: 0xffe0bc,
  sunIntensity: 3.4,
  skyLight: 0x9aa8c8,
  groundLight: 0xb09880,
  skyLightIntensity: 2.0,
  ambientInLight: 0.4,
  fogColor: 0xb4c4d4,
  fogDensity: 0.007,
  sky: {
    zenith: 0x3c6cb0, mid: 0x86aed8, horizon: 0xe8dcc8, ground: 0xa8b4a8, sun: 0xfff1c9,
    cloudLit: 0xf4efe6, cloudMid: 0xc4c0c4, cloudShade: 0x8088a0, cover: 0.55, glow: 1, soft: 1,
  },
  style: { banding: 0, bandSoft: 1, detail: 1.1, grain: 2.0, handMade: 0.2, courses: 9, painterly: 0, blade: 0.45 },
  paintSaturation: 0.6,
  paint: {
    stone: 0xd6d4d2, decal: 0xc8b89a, wood: 0xc8b8a8, plaster: 0xe0d6c6, roofRed: 0xc07058, roofTeal: 0x7a9498,
    hay: 0xd0c090, metal: 0xc8ccd4, foliage: 0xb8c8a0, foliageWarm: 0xc89868, hills: 0xa8b898,
    ground: 0xd8d0c0, grass: 0xc8d0b0,
  },
  mountains: { haze: 0xc4d2e0, rock: 0x8c9ab8, snow: 0xf2f4f8 },
  banners: [0x9a2a1c, 0x1c4a54],
  trim: 0xb89444,
  bunting: [],
  flowers: false,
  grade: { exposure: 1, saturation: 0.96, shadows: [0.95, 0.98, 1.05], lights: [1.04, 1.01, 0.95], contrast: 0.3, vignette: 0.34 },
};

// ---------------------------------------------------------------------------
// Dialling a look. "A third more realistic" is a real instruction once every part
// of a look is a number: it is one third of the way from one look to another.

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const lerp3 = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
/** Mixes two colours written as 0xrrggbb. */
const mixHex = (a: number, b: number, t: number): number => {
  const part = (shift: number): number => Math.round(lerp((a >> shift) & 255, (b >> shift) & 255, t)) << shift;
  return part(16) | part(8) | part(0);
};

/** A look part of the way from `a` to `b`. Flags, flowers and bunting stay as `a` has them. */
const between = (id: string, name: string, a: Mood, b: Mood, t: number): Mood => {
  const paint: Record<string, number> = {};
  for (const key of new Set([...Object.keys(a.paint), ...Object.keys(b.paint)])) {
    paint[key] = mixHex(a.paint[key] ?? 0xffffff, b.paint[key] ?? 0xffffff, t);
  }
  return {
    id,
    name,
    sunDir: lerp3(a.sunDir, b.sunDir, t),
    sunColor: mixHex(a.sunColor, b.sunColor, t),
    sunIntensity: lerp(a.sunIntensity, b.sunIntensity, t),
    skyLight: mixHex(a.skyLight, b.skyLight, t),
    groundLight: mixHex(a.groundLight, b.groundLight, t),
    skyLightIntensity: lerp(a.skyLightIntensity, b.skyLightIntensity, t),
    ambientInLight: lerp(a.ambientInLight, b.ambientInLight, t),
    fogColor: mixHex(a.fogColor, b.fogColor, t),
    fogDensity: lerp(a.fogDensity, b.fogDensity, t),
    sky: {
      zenith: mixHex(a.sky.zenith, b.sky.zenith, t),
      mid: mixHex(a.sky.mid, b.sky.mid, t),
      horizon: mixHex(a.sky.horizon, b.sky.horizon, t),
      ground: mixHex(a.sky.ground, b.sky.ground, t),
      sun: mixHex(a.sky.sun, b.sky.sun, t),
      cloudLit: mixHex(a.sky.cloudLit, b.sky.cloudLit, t),
      cloudMid: mixHex(a.sky.cloudMid, b.sky.cloudMid, t),
      cloudShade: mixHex(a.sky.cloudShade, b.sky.cloudShade, t),
      cover: lerp(a.sky.cover, b.sky.cover, t),
      glow: lerp(a.sky.glow, b.sky.glow, t),
      soft: lerp(a.sky.soft, b.sky.soft, t),
    },
    style: {
      banding: lerp(a.style.banding, b.style.banding, t),
      bandSoft: lerp(a.style.bandSoft, b.style.bandSoft, t),
      detail: lerp(a.style.detail, b.style.detail, t),
      grain: lerp(a.style.grain, b.style.grain, t),
      handMade: lerp(a.style.handMade, b.style.handMade, t),
      courses: Math.round(lerp(a.style.courses, b.style.courses, t)),
      painterly: Math.round(lerp(a.style.painterly, b.style.painterly, t)),
      blade: lerp(a.style.blade, b.style.blade, t),
    },
    paintSaturation: lerp(a.paintSaturation, b.paintSaturation, t),
    paint,
    mountains: {
      haze: mixHex(a.mountains.haze, b.mountains.haze, t),
      rock: mixHex(a.mountains.rock, b.mountains.rock, t),
      snow: mixHex(a.mountains.snow, b.mountains.snow, t),
    },
    banners: [mixHex(a.banners[0], b.banners[0], t), mixHex(a.banners[1], b.banners[1], t)],
    trim: mixHex(a.trim, b.trim, t),
    bunting: a.bunting,
    flowers: a.flowers,
    realm: a.realm,
    grade: {
      exposure: lerp(a.grade.exposure, b.grade.exposure, t),
      saturation: lerp(a.grade.saturation, b.grade.saturation, t),
      shadows: lerp3(a.grade.shadows, b.grade.shadows, t),
      lights: lerp3(a.grade.lights, b.grade.lights, t),
      contrast: lerp(a.grade.contrast, b.grade.contrast, t),
      vignette: lerp(a.grade.vignette, b.grade.vignette, t),
    },
  };
};

/** The chosen foundation, Storybook Evolved, taken a third of the way toward the most grounded look. */
const evolvedThird = between('third', 'Storybook Evolved, a third more real', storybookEvolved, stoneAndSteel, 1 / 3);
/** The same again but further, to compare against. */
const evolvedHalf = between('half', 'Storybook Evolved, half more real', storybookEvolved, stoneAndSteel, 0.55);

// ---------------------------------------------------------------------------
// The world that starts from the hero models. The heroes are detailed, weathered and realistically
// proportioned, so it builds the yard from photographed stone, timber and tile under a real sky
// and lights it the way the heroes are lit. Nothing is banded, wobbled or brushed over.

const REAL_STYLE: Style = { banding: 0, bandSoft: 1, detail: 1, grain: 1, handMade: 0, courses: 5, painterly: 0, blade: 0.4 };

/**
 * Golden Hour, the look Austin chose: pale golden stone in the last warm hour of sun, with long shadows,
 * clay and slate roofs, autumn in the trees and lit windows beyond the walls.
 */
const goldenHour: Mood = {
  ...storybook,
  id: 'gold',
  name: 'Golden Hour',
  sunDir: [-0.72, 0.4, 0.4],
  sunColor: 0xffc98c,
  sunIntensity: 3.4,
  // The sky's own light, for the hands in the first-person view and for the moment before the sky picture arrives.
  skyLight: 0xc9c4d6,
  groundLight: 0x66583c,
  skyLightIntensity: 1.7,
  fogColor: 0xd9c7b4,
  fogDensity: 0.005,
  style: REAL_STYLE,
  mountains: { haze: 0xb39f98, rock: 0x776e6e, snow: 0xfbeedd },
  banners: [0x8e1f1a, 0x1d4c63],
  trim: 0xc9a24a,
  bunting: [],
  flowers: true,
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
    motes: 0.6,
    smoke: 0.6,
    leaves: 0.5,
    birds: 9,
    gusts: 0.5,
    trample: 0.5,
  },
  grade: { exposure: 1.04, saturation: 1.08, shadows: [0.95, 0.97, 1.06], lights: [1.05, 1.01, 0.94], contrast: 0.22, vignette: 0.3 },
};

/** The game's look is Golden Hour. The painted looks are kept for now, to compare against, behind `?mood=`. */
export const MOODS: Record<string, Mood> = {
  gold: goldenHour,
  storybook, painted: paintedRealm, cel: sunlitCel, evolved: storybookEvolved, stone: stoneAndSteel,
  third: evolvedThird, half: evolvedHalf,
};

export const DEFAULT_MOOD = goldenHour;
