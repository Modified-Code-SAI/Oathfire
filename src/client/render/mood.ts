// The look of the world in one place: where the sun sits and what colour it is, the haze, the photographed
// materials everything is built from, the cloth colours, and the final colour grade. The game has one look,
// Golden Hour.

type Rgb = [number, number, number];

/**
 * The world's materials and weather: photographed stone, timber, tile and earth under a real sky, to sit with
 * the hero models.
 */
interface Realm {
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
