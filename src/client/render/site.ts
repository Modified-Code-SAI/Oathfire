// What stands around a map and is only there to be looked at: the paths painted on its ground, the
// houses and trees beyond its walls, where its grass grows, and where its sun stands.
//
// A map's solid pieces say what you bump into (`src/sim/map.ts`). Its site says what else the eye
// finds there. The Proving Yard's site is the one the game began with; each match map has its own.

import type { BoxPiece, MapDef, Piece } from '../../sim/map';
import { BANNER_SPOTS, HOUSES, PATHS, TREE_SPOTS } from './yard';
import { rng } from '../rng';

/** A paved path as x1, z1, x2, z2 and a half-width. A zero-length one is a round pad. */
type PathSeg = [number, number, number, number, number];
/**
 * A banner as x, z, the way it faces, which of the mood's two colours it flies, the height of its rod, and the team
 * whose gate it hangs on, if it does: such a banner flies that team's colour as whoever is watching sees it.
 */
type BannerSpot = [number, number, number, 0 | 1, number?, (0 | 1)?];
/** A house as x, z, turn, width, depth, wall height, roof height, roof colour and the height it stands at. */
type HouseSpot = [number, number, number, number, number, number, number, 'roofRed' | 'roofTeal', number?];
/** A tree as x, z, the height of the ground under it, and its size. */
type TreeSpot = [number, number, number?, number?];

/** A patch where grass or wheat grows, at one height. */
interface Lawn {
  x1: number;
  x2: number;
  z1: number;
  z2: number;
  y: number;
  kind?: 'grass' | 'wheat';
  /** Tufts to the square metre. */
  thick?: number;
}

export interface Site {
  paths: PathSeg[];
  banners: BannerSpot[];
  houses: HouseSpot[];
  trees: TreeSpot[];
  /** The Proving Yard's own far landmark, and the ring that marks where its player starts. */
  keep: boolean;
  spawnRing: boolean;
  /** True where a tree of the looser wood further out may stand. */
  wood: (x: number, z: number) => boolean;
  /** How far out that wood begins and ends, and how many trees are tried. The yard's is 52 to 118 metres, and 70 trees. */
  woodRing?: { from: number; to: number; count: number };
  lawns: Lawn[];
  /** Places inside a lawn where nothing grows: a floor under a roof, say. As x1, x2, z1, z2. */
  bare: Array<[number, number, number, number]>;
  /** Paving laid on raised ground, where the paths painted on the low ground cannot reach. */
  paved?: Array<{ x1: number; x2: number; z1: number; z2: number; y: number }>;
  /** A river that the map stands over: its level, and how far from the middle line each bank is. */
  water?: { level: number; bank: number };
  /**
   * A quarry cut down into the low ground, from the middle out to `x` either side and `z` either end: no ground is laid
   * over it, and the map's own pieces draw its floors and the land left standing in it.
   */
  hollow?: { x: number; z: number };
  /** Arches under a bridge, from pier to pier: the bridge's two sides, the height of its underside, and each opening. */
  arches?: { x1: number; x2: number; top: number; foot: number; spans: Array<[number, number]> };
  /** What the sides of raised ground are faced with. */
  earthFace: 'wall' | 'turf';
  /** The way to the sun, if it is not where the mood puts it. A map is turned to the light that suits it. */
  sunDir?: [number, number, number];
  /** How much of the map the sun's shadows must cover: half its width, half its length, and how tall its tallest thing is. */
  shadow: { halfX: number; halfZ: number };
}

/** The Proving Yard, as it has always been. */
export const YARD_SITE: Site = {
  paths: PATHS,
  banners: BANNER_SPOTS,
  houses: HOUSES,
  trees: TREE_SPOTS,
  keep: true,
  spawnRing: true,
  // The view of the keep is kept clear.
  wood: (x, z) => !(z < -55 && Math.abs(x - 3) < 34),
  lawns: [{ x1: -23.6, x2: 23.6, z1: -31.6, z2: 23.6, y: 0 }],
  bare: [],
  earthFace: 'wall',
  shadow: { halfX: 44, halfZ: 46 },
};

/** Both ends of a map from one: the same thing at z and at -z. */
const bothEnds = <T extends [number, number, ...unknown[]]>(south: T[], turn?: (item: T) => T): T[] => [
  ...south,
  ...south.map((item) => {
    const flipped = [...item] as T;
    flipped[1] = -item[1];
    return turn ? turn(flipped) : flipped;
  }),
];

/**
 * The banners over both gates, from those over the south gate (x, z and the height of the rod): team 0's, facing
 * south, and their mirror image over the north gate, team 1's.
 */
const gateBanners = (south: Array<[number, number, number]>, court: Array<[number, number, number]> = []): BannerSpot[] => [
  ...south.map(([x, z, rod]): BannerSpot => [x, z, Math.PI, 1, rod, 0]),
  ...south.map(([x, z, rod]): BannerSpot => [x, -z, 0, 0, rod, 1]),
  // Inside, on the court side of the gate wall, facing where the team starts: the first colour a player sees.
  ...court.map(([x, z, rod]): BannerSpot => [x, z, 0, 1, rod, 0]),
  ...court.map(([x, z, rod]): BannerSpot => [x, -z, Math.PI, 0, rod, 1]),
];
/** Banners on the court side of a gate wall whose outer face is at `front`, by the great gate and out in each wing. */
const courtBanners = (front: number, rod: number, wing: number): Array<[number, number, number]> =>
  [-wing, -6.2, 6.2, wing].map((x): [number, number, number] => [x, front + 1.55, rod]);

/** Rows of town houses on a bank, facing the water. */
const town = (seed: number, z0: number, baseY = 0): HouseSpot[] => {
  const random = rng(seed);
  const rand = (lo: number, hi: number): number => lo + (hi - lo) * random();
  const out: HouseSpot[] = [];
  for (let row = 0; row < 3; row++) {
    // The land begins to rise 124 metres from the middle, and a house must stand on the flat.
    const reach = Math.sqrt(Math.max(0, 121 ** 2 - (z0 + row * 13 + 6) ** 2));
    for (let x = -reach + row * 2; x < reach; x += rand(10, 13)) {
      // The road from the gate runs through the middle of the town.
      if (Math.abs(x) < 7) continue;
      const z = z0 + row * 13 + rand(-1.5, 1.5);
      out.push([x, z, rand(-0.12, 0.12) + (random() < 0.3 ? Math.PI / 2 : 0), rand(7, 8.5), rand(8, 10), rand(5, 7.2), rand(5.2, 6.4), random() < 0.55 ? 'roofRed' : 'roofTeal', baseY]);
    }
  }
  return out;
};

const scatter = (seed: number, count: number, x1: number, x2: number, z1: number, z2: number, y = 0, keepOff: (x: number, z: number) => boolean = () => false): TreeSpot[] => {
  const random = rng(seed);
  const out: TreeSpot[] = [];
  for (let tries = 0; out.length < count && tries < count * 8; tries++) {
    const x = x1 + (x2 - x1) * random(), z = z1 + (z2 - z1) * random();
    if (keepOff(x, z)) continue;
    out.push([x, z, y, 0.95 + random() * 0.55]);
  }
  return out;
};

/** Vowbridge: the river, the two banks and the towns on them. */
const BRIDGE_SITE: Site = {
  paths: [[0, 67, 0, 130, 3.6], [0, -67, 0, -130, 3.6]],
  banners: gateBanners([[-6.2, 51.95, 14], [6.2, 51.95, 14], [-14.2, 51.95, 13.4], [14.2, 51.95, 13.4]], courtBanners(52, 14, 14.5)),
  houses: [...town(11, 78), ...town(12, 78).map((h): HouseSpot => [h[0], -h[1], h[2], h[3], h[4], h[5], h[6], h[7], h[8]])],
  trees: [...scatter(21, 26, -95, 95, 68.5, 73), ...scatter(22, 26, -95, 95, -73, -68.5)].filter(([x]) => Math.abs(x) > 20),
  keep: false,
  spawnRing: false,
  wood: (_x, z) => Math.abs(z) > 112,
  woodRing: { from: 113, to: 121, count: 150 },
  lawns: [
    { x1: -100, x2: -19, z1: 66.6, z2: 74, y: 0, thick: 5 }, { x1: 19, x2: 100, z1: 66.6, z2: 74, y: 0, thick: 5 },
    { x1: -100, x2: -19, z1: -74, z2: -66.6, y: 0, thick: 5 }, { x1: 19, x2: 100, z1: -74, z2: -66.6, y: 0, thick: 5 },
  ],
  bare: [],
  water: { level: -1.2, bank: 65.5 },
  arches: { x1: -16, x2: 15.6, top: 4, foot: -1.6, spans: [[3.5, 22.5], [29.5, 52], [-22.5, -3.5], [-52, -29.5]] },
  earthFace: 'wall',
  // The sun looks down the street, so the houses either side do not put it in shade.
  sunDir: [-0.22, 0.62, 0.75],
  shadow: { halfX: 40, halfZ: 74 },
};

/** Bellgarth: the hill's own grass, and farms and trees round its foot. */
const ABBEY_SITE: Site = {
  // The road at the foot of the hill, from the bottom of its slope back east to the gate, and on into the court.
  paths: bothEnds<PathSeg>([[-3, 41, 0, 44.5, 3], [0, 44.5, 0, 50, 3.4], [0, 50, 0, 62, 3]], (p) => [p[0], p[1], p[2], -p[3], p[4]]),
  banners: gateBanners([[-6.2, 49.95, 6], [6.2, 49.95, 6]], courtBanners(50, 6, 18)),
  houses: [
    [-40, 22, 0.1, 8, 10, 5.6, 5.8, 'roofRed'], [-42, -6, -0.08, 7.5, 9, 6.4, 5.6, 'roofTeal'], [-40, -30, 0.05, 8, 9, 5.4, 6, 'roofRed'],
    [40, 26, -0.1, 8, 9, 6, 5.6, 'roofRed'], [42, -2, 0.07, 7.5, 9.5, 5.6, 5.8, 'roofRed'], [40, -28, -0.06, 8, 9, 6.2, 5.6, 'roofTeal'],
    [-14, 76, 1.5, 8, 9, 6, 5.6, 'roofRed'], [12, 78, 1.62, 8, 9, 6.6, 6, 'roofTeal'], [-12, -77, 1.52, 8, 9, 5.8, 5.6, 'roofTeal'], [15, -76, 1.6, 8, 9, 6, 5.8, 'roofRed'],
  ],
  trees: [
    ...scatter(31, 30, -36, -27, -62, 62), ...scatter(32, 30, 27, 36, -62, 62),
    ...scatter(33, 8, -22, 22, 67, 72), ...scatter(34, 8, -22, 22, -72, -67),
  ],
  keep: false,
  spawnRing: false,
  wood: (x, z) => Math.abs(x) > 46 || Math.abs(z) > 84,
  woodRing: { from: 50, to: 120, count: 150 },
  lawns: [
    { x1: 10.8, x2: 19.5, z1: -14, z2: 14, y: 6 }, { x1: -10, x2: 10, z1: 10.8, z2: 14, y: 6, thick: 5 }, { x1: -10, x2: 10, z1: -14, z2: -10.8, y: 6, thick: 5 },
    { x1: -19.5, x2: 19.5, z1: 14, z2: 32, y: 3 }, { x1: -19.5, x2: 19.5, z1: -32, z2: -14, y: 3 },
    { x1: -24, x2: 24, z1: 32, z2: 50, y: 0 }, { x1: -24, x2: 24, z1: -50, z2: -32, y: 0 },
    { x1: -24, x2: 24, z1: 51.5, z2: 63, y: 0, thick: 4 }, { x1: -24, x2: 24, z1: -63, z2: -51.5, y: 0, thick: 4 },
  ],
  bare: [],
  // The cloister is paved, court and walk alike, and so are the road across the forecourt onto the head of the
  // causeway, the press house yard where it crosses the terrace, and the press house's floor.
  paved: [
    { x1: -10, x2: 10, z1: -10, z2: 10, y: 6 },
    ...([
      { x1: -2.5, x2: 5.5, z1: 10.8, z2: 15.6, y: 6 },
      { x1: -6.5, x2: 5.5, z1: 24.4, z2: 32, y: 3 },
      { x1: -14.4, x2: -9.1, z1: 23.1, z2: 28.9, y: 3 },
    ] as NonNullable<Site['paved']>).flatMap((p) => [p, { ...p, z1: -p.z2, z2: -p.z1 }]),
  ],
  earthFace: 'wall',
  // High enough to look over the cloister's wall into its court.
  sunDir: [-0.38, 0.62, 0.68],
  shadow: { halfX: 40, halfZ: 72 },
};

/** Harrowmill: grass on the banks, wheat beyond the field walls, and the farms it belongs to. */
const HAMLET_SITE: Site = {
  // The farm lane, worn down between the fields, round each farmhouse and through each team's gate.
  paths: [
    ...bothEnds<PathSeg>([[0, 0, 0, 14.5, 3], [0, 14.5, -8, 22.5, 3], [-8, 22.5, -8, 30, 3], [-8, 30, 0, 38, 3], [0, 38, 0, 46, 3], [0, 46, 0, 58, 3]], (p) => [p[0], p[1], p[2], -p[3], p[4]]),
    [0, 0, 0, 0, 7.6],
  ],
  banners: gateBanners([[-6.2, 45.95, 5], [6.2, 45.95, 5]], courtBanners(46, 5, 18)),
  houses: [
    [-44, 30, 0.1, 8, 10, 5.2, 5.8, 'roofRed'], [-48, -24, -0.08, 8, 9, 5.6, 5.6, 'roofRed'],
    [46, 36, -0.1, 8, 9, 5.4, 5.6, 'roofRed'], [48, -30, 0.07, 8, 10, 5.2, 5.8, 'roofTeal'],
    [-13, 74, 1.5, 8, 9, 5.6, 5.6, 'roofRed'], [14, 75, 1.62, 8, 9, 5.8, 6, 'roofRed'], [-14, -75, 1.52, 8, 9, 5.6, 5.6, 'roofRed'], [13, -74, 1.6, 8, 9, 5.8, 5.8, 'roofTeal'],
  ],
  trees: [
    ...scatter(41, 9, -22, 22, 64, 70), ...scatter(42, 9, -22, 22, -70, -64),
    [-28.5, 12], [-29, -18], [-28, 40], [-28.5, -44], [28.5, 6], [29, -12], [28, 44], [28.5, -40],
  ],
  keep: false,
  spawnRing: false,
  wood: (x, z) => Math.abs(x) > 86 || Math.abs(z) > 82,
  woodRing: { from: 84, to: 121, count: 160 },
  lawns: [
    // The fields: the barn's east of the lane, and the meadow west of it with the field corner the lane is cut through.
    ...([
      { x1: 4.3, x2: 23.8, z1: 10.6, z2: 39.7, y: 1.2 }, { x1: -23.8, x2: -10.8, z1: 10.6, z2: 39.7, y: 1.2 },
      { x1: -10.2, x2: -4.3, z1: 10.6, z2: 14.2, y: 1.2 },
      { x1: -23.8, x2: 23.8, z1: 43, z2: 45.8, y: 0, thick: 6 },
      // Each team's court behind its gate, where it starts and comes back to.
      { x1: -23.8, x2: 23.8, z1: 47.5, z2: 59, y: 0, thick: 5 },
    ] as Lawn[]).flatMap((l) => [l, { ...l, z1: -l.z2, z2: -l.z1 }]),
    { x1: -23.8, x2: 23.8, z1: -10, z2: 10, y: 0 },
    { x1: 25.2, x2: 82, z1: -66, z2: 66, y: 0, kind: 'wheat', thick: 2.6 }, { x1: -82, x2: -25.2, z1: -66, z2: 66, y: 0, kind: 'wheat', thick: 2.6 },
  ],
  bare: [[9, 21, 14.5, 31], [9, 21, -31, -14.5], [-3.5, 4, 24, 30.5], [-3.5, 4, -30.5, -24], [10.4, 19.6, -4.6, 4.6], [-17.5, -8.5, -4.5, 4.5]],
  earthFace: 'turf',
  sunDir: [-0.52, 0.42, 0.74],
  shadow: { halfX: 44, halfZ: 70 },
};

/** Fanewood: the beech wood all round, close outside the precinct's walls, and nothing built in sight. */
const TEMPLE_SITE: Site = {
  // The old way, from the foot of the procession's ramp: west through the precinct's gate and back.
  paths: bothEnds<PathSeg>(
    [[0, 18.5, 0, 19.9, 3.2], [0, 19.9, -3.5, 23.2, 3.2], [-3.5, 23.2, -3.5, 27, 3.2], [-3.5, 27, 0, 34.5, 3.2], [0, 34.5, 0, 47, 3.2], [0, 47, 0, 60, 3]],
    (p) => [p[0], p[1], p[2], -p[3], p[4]],
  ),
  banners: gateBanners([[-6.2, 47.95, 5], [6.2, 47.95, 5]], courtBanners(48, 5, 18)),
  houses: [],
  trees: [
    ...scatter(51, 26, -40, -27, -64, 64), ...scatter(52, 26, 27, 40, -64, 64),
    ...scatter(53, 10, -24, 24, 64, 72), ...scatter(54, 10, -24, 24, -72, -64),
  ],
  keep: false,
  spawnRing: false,
  wood: (x, z) => Math.abs(x) > 42 || Math.abs(z) > 74,
  woodRing: { from: 44, to: 120, count: 150 },
  lawns: [
    { x1: -23.8, x2: 23.8, z1: -47.8, z2: 47.8, y: 0 },
    // Each team's court behind its gate, where it starts and comes back to.
    { x1: -23.8, x2: 23.8, z1: 49.5, z2: 61, y: 0, thick: 5 }, { x1: -23.8, x2: 23.8, z1: -61, z2: -49.5, y: 0, thick: 5 },
    { x1: 25.2, x2: 44, z1: -64, z2: 64, y: 0, thick: 4 }, { x1: -44, x2: -25.2, z1: -64, z2: 64, y: 0, thick: 4 },
  ],
  bare: [],
  earthFace: 'turf',
  // Low across the hall from the west, through the trees: the long light of the end of a day.
  sunDir: [-0.6, 0.4, 0.69],
  shadow: { halfX: 44, halfZ: 70 },
};

/** Hewnhollow: the land's turf round the quarry, the quarrymen's cottages along its sides, and woods beyond. */
const QUARRY_SITE: Site = {
  // From where the ridge comes out on the land, across to the gate and on through the court.
  paths: bothEnds<PathSeg>([[0, 34, 0, 47, 3.2], [0, 47, 0, 60, 3]], (p) => [p[0], p[1], p[2], -p[3], p[4]]),
  banners: gateBanners([[-6.2, 47.95, 5], [6.2, 47.95, 5]], courtBanners(48, 5, 18)),
  houses: [
    [-34, 22, 0.08, 7.5, 9, 5.4, 5.6, 'roofRed'], [-36, -10, -0.06, 8, 9.5, 5.8, 5.8, 'roofTeal'], [-34, -38, 0.1, 7.5, 9, 5.2, 5.6, 'roofRed'],
    [35, 30, -0.08, 8, 9, 5.6, 5.8, 'roofRed'], [36, 2, 0.05, 7.5, 9.5, 5.4, 5.6, 'roofRed'], [34, -26, -0.1, 8, 9, 6, 5.8, 'roofTeal'],
    [-13, 75, 1.5, 8, 9, 5.6, 5.6, 'roofRed'], [14, 76, 1.62, 8, 9, 6, 5.8, 'roofTeal'], [-14, -76, 1.52, 8, 9, 5.8, 5.6, 'roofTeal'], [13, -75, 1.6, 8, 9, 5.6, 5.8, 'roofRed'],
  ],
  trees: [
    ...scatter(61, 16, -44, -29, -64, 64, 0, (x, z) => Math.abs(x + 35) < 6 && [22, -10, -38].some((hz) => Math.abs(z - hz) < 7)),
    ...scatter(62, 16, 29, 44, -64, 64, 0, (x, z) => Math.abs(x - 35) < 6 && [30, 2, -26].some((hz) => Math.abs(z - hz) < 7)),
    ...scatter(63, 9, -24, 24, 64, 71), ...scatter(64, 9, -24, 24, -71, -64),
  ],
  keep: false,
  spawnRing: false,
  wood: (x, z) => Math.abs(x) > 48 || Math.abs(z) > 80,
  woodRing: { from: 50, to: 120, count: 150 },
  lawns: [
    // The land before each gate, each team's court behind it, and the turf left on the ridge either side of its road.
    { x1: -23.8, x2: 23.8, z1: 34, z2: 47.8, y: 0 }, { x1: -23.8, x2: 23.8, z1: -47.8, z2: -34, y: 0 },
    { x1: -23.8, x2: 23.8, z1: 49.5, z2: 61, y: 0, thick: 5 }, { x1: -23.8, x2: 23.8, z1: -61, z2: -49.5, y: 0, thick: 5 },
    ...([
      { x1: -4.9, x2: -2, z1: 11.1, z2: 33.9, y: 0, thick: 9 }, { x1: 2, x2: 4.9, z1: 11.1, z2: 33.9, y: 0, thick: 9 },
      // Grass taking hold on the pits' floors, along the feet of the faces where nobody walks.
      { x1: -23.8, x2: -21, z1: 0.5, z2: 3.5, y: -4.5, thick: 4 }, { x1: 21.2, x2: 23.8, z1: 0.5, z2: 8.5, y: -4.5, thick: 4 },
      { x1: -9.8, x2: -8.6, z1: 11.2, z2: 19.5, y: -4.5, thick: 3 }, { x1: 5.2, x2: 6, z1: 11.2, z2: 18.5, y: -4.5, thick: 3 },
    ] as Lawn[]).flatMap((l) => [l, { ...l, z1: -l.z2, z2: -l.z1 }]),
    { x1: 25.6, x2: 44, z1: -64, z2: 64, y: 0, thick: 4 }, { x1: -44, x2: -25.6, z1: -64, z2: 64, y: 0, thick: 4 },
  ],
  bare: [],
  // The shrine's court, round the shafts down into the gallery, and the road along the ridge.
  paved: [
    { x1: -10, x2: 10, z1: 1, z2: 11, y: 0 }, { x1: -10, x2: 10, z1: -11, z2: -1, y: 0 },
    { x1: -6.5, x2: 6.5, z1: -1, z2: 1, y: 0 }, { x1: -10, x2: -8.5, z1: -1, z2: 1, y: 0 }, { x1: 8.5, x2: 10, z1: -1, z2: 1, y: 0 },
    { x1: -2, x2: 2, z1: 11, z2: 34, y: 0 }, { x1: -2, x2: 2, z1: -34, z2: -11, y: 0 },
  ],
  earthFace: 'wall',
  hollow: { x: 25.5, z: 34 },
  // High, and down the length of the pits, so that their floors are in the sun and not the shade of their faces.
  sunDir: [-0.3, 0.66, 0.69],
  shadow: { halfX: 44, halfZ: 70 },
};

const SITES: Record<string, Site> = {
  vowbridge: BRIDGE_SITE,
  bellgarth: ABBEY_SITE,
  harrowmill: HAMLET_SITE,
  fanewood: TEMPLE_SITE,
  hewnhollow: QUARRY_SITE,
};

/** The site that goes with a map. Any version of the Proving Yard has the yard's. */
export const siteFor = (map: MapDef): Site => SITES[map.id] ?? YARD_SITE;

/**
 * True where the low ground is laid under z1 to z2 (and x1 to x2): everywhere, but on a river map only out on its banks,
 * and on a quarry map only outside the hollow.
 */
export const groundLaid = (site: Site, z1: number, z2: number, x1 = 0, x2 = 0): boolean =>
  (!site.water || z1 >= site.water.bank || z2 <= -site.water.bank) &&
  (!site.hollow || z1 >= site.hollow.z || z2 <= -site.hollow.z || x1 >= site.hollow.x || x2 <= -site.hollow.x);

/**
 * True for earth that is not raised at all: a floor whose top is the low ground itself, there to be stood on.
 * The ground draws grass there already, and the walkways painted on it, at that very height. Drawn there as
 * well, the two fight over every dot of the screen, and the walkways flicker through the grass as the eye moves.
 */
export const earthOnGround = (site: Site, piece: Piece): boolean =>
  piece.shape === 'box' &&
  piece.style === 'earth' &&
  !piece.ramp &&
  Math.abs(piece.pos.y + piece.half.y) < 0.02 &&
  groundLaid(site, piece.pos.z - piece.half.z, piece.pos.z + piece.half.z, piece.pos.x - piece.half.x, piece.pos.x + piece.half.x);

/**
 * How far down a ramp's own body is drawn: a stone ramp is a wedge of masonry to a little under its foot (in the yard,
 * to the ground), an earth one a bank of turf. A timber ramp is boards on stringers, open underneath: null.
 */
export const rampFloor = (ramp: BoxPiece, yard: boolean): number | null => {
  const low = Math.min(ramp.ramp!.from.y, ramp.ramp!.to.y);
  return ramp.surface === 'grass' ? low - 0.05 : ramp.surface === 'stone' ? (yard ? 0 : low - 0.4) : null;
};

const upright = (piece: BoxPiece): boolean => Math.abs(piece.rot.w) > 0.99999;
// As near as two faces come and are still the same face: twins across a map differ by a millimetre or two.
const FLUSH = 0.005;

/**
 * The pieces that stand wholly inside the drawn body of a stone or earth ramp: the solid ground put under a ramp in
 * steps, so that there is no hollow to crawl into (`underSlope` in maps/kit.ts). Their sides lie in the very planes
 * of the ramp's own sides. Drawn there as well, the two fight over every dot of those faces, and the flank of the
 * ramp flickers in stripes of one stone and the other as the eye moves. Nothing of them can be seen: they are not drawn.
 */
export const insideRamps = (pieces: readonly Piece[], yard: boolean): Set<Piece> => {
  const hidden = new Set<Piece>();
  for (const ramp of pieces) {
    if (ramp.shape !== 'box' || !ramp.ramp || ramp.style !== 'ramp') continue;
    const floor = rampFloor(ramp, yard);
    if (floor === null) continue;
    const { from, to, width } = ramp.ramp;
    const alongZ = Math.abs(to.z - from.z) > Math.abs(to.x - from.x);
    // A ramp that climbs askew of the map has no piece laid square under it.
    if (Math.abs(alongZ ? to.x - from.x : to.z - from.z) > 1e-6) continue;
    const [foot, head, across] = alongZ ? [from.z, to.z, from.x] : [from.x, to.x, from.z];
    const heightAt = (s: number): number => from.y + ((to.y - from.y) * (s - foot)) / (head - foot);
    for (const piece of pieces) {
      if (piece === ramp || piece.shape !== 'box' || piece.ramp || !upright(piece)) continue;
      const [mid, half, side, halfSide] = alongZ ? [piece.pos.z, piece.half.z, piece.pos.x, piece.half.x] : [piece.pos.x, piece.half.x, piece.pos.z, piece.half.z];
      if (mid - half < Math.min(foot, head) - FLUSH || mid + half > Math.max(foot, head) + FLUSH) continue;
      if (Math.abs(side - across) + halfSide > width / 2 + FLUSH) continue;
      if (piece.pos.y - piece.half.y < floor - FLUSH) continue;
      if (piece.pos.y + piece.half.y > Math.min(heightAt(mid - half), heightAt(mid + half)) + FLUSH) continue;
      hidden.add(piece);
    }
  }
  return hidden;
};

/**
 * True where another piece's floor lies over this one at the very height of its own top: a wall with a deck laid across
 * it, level with it. Drawn to its full height, the wall's top shows through the floor in flickering stripes.
 */
export const flooredOver = (pieces: readonly Piece[], piece: BoxPiece): boolean => {
  const top = piece.pos.y + piece.half.y;
  return pieces.some(
    (other) =>
      other !== piece &&
      other.shape === 'box' &&
      !other.ramp &&
      other.style !== piece.style &&
      other.style !== 'part' &&
      Math.abs(other.pos.y + other.half.y - top) < FLUSH &&
      Math.abs(other.pos.x - piece.pos.x) < other.half.x + piece.half.x - 0.02 &&
      Math.abs(other.pos.z - piece.pos.z) < other.half.z + piece.half.z - 0.02,
  );
};

/**
 * How far a boarded wall's boards, or a field wall's stones, are cut back at each end of its length (first the end
 * toward lower X or Z, then the other), where it meets another wall of its kind at a corner. Both drawn to the corner,
 * the end of the one lay in the face of the other, in another shade, and a strip the wall's thickness wide flickered up the corner.
 * A wall that ends against the side of one running on past it stops at that wall's face. At a corner where both
 * end, the wall that runs along Z keeps the corner and the one along X stops at its face.
 */
export const cornerCut = (pieces: readonly Piece[], piece: BoxPiece): [number, number] => {
  const alongZ = piece.half.z > piece.half.x;
  // A wall's length and its thickness, as [from, to] along each, in the frame of `piece`: `run` along its length.
  const run = (p: BoxPiece): [number, number] => (alongZ ? [p.pos.z - p.half.z, p.pos.z + p.half.z] : [p.pos.x - p.half.x, p.pos.x + p.half.x]);
  const thick = (p: BoxPiece): [number, number] => (alongZ ? [p.pos.x - p.half.x, p.pos.x + p.half.x] : [p.pos.z - p.half.z, p.pos.z + p.half.z]);
  const [from, to] = run(piece), [side1, side2] = thick(piece);
  const cut: [number, number] = [0, 0];
  for (const other of pieces) {
    if (other === piece || other.shape !== 'box' || other.style !== piece.style || other.ramp || !upright(other)) continue;
    if (other.half.z > other.half.x === alongZ) continue;
    // The other wall crosses this one's line, and stands at least as low and as high.
    const [a, b] = run(other), [c, d] = thick(other);
    if (c > side1 + FLUSH || d < side2 - FLUSH) continue;
    if (other.pos.y - other.half.y > piece.pos.y - piece.half.y + FLUSH || other.pos.y + other.half.y < piece.pos.y + piece.half.y - FLUSH) continue;
    // Does the other wall end here too, inside this one's thickness? Then it is a corner, and one of the two keeps it.
    const corner = (c > side1 - FLUSH && c < side2 + FLUSH) || (d > side1 - FLUSH && d < side2 + FLUSH);
    if (corner && alongZ) continue;
    if (from > a - FLUSH && from < b - FLUSH) cut[0] = Math.max(cut[0], b - from);
    if (to < b + FLUSH && to > a + FLUSH) cut[1] = Math.max(cut[1], to - a);
  }
  return cut;
};

/**
 * True where another roof carries this one on past its end (-1 toward lower Z, or lower X for a roof that runs along
 * X; 1 the other end): one long roof given as two pieces. Each drawn with its own overhang there, the two lie in one
 * plane for the length of both overhangs with their tiles out of step, and that band of the roof flickers.
 */
export const roofRunsOn = (pieces: readonly Piece[], piece: BoxPiece, end: -1 | 1): boolean => {
  const alongZ = piece.half.z >= piece.half.x;
  const along = (p: BoxPiece): [number, number] => (alongZ ? [p.pos.z, p.half.z] : [p.pos.x, p.half.x]);
  const across = (p: BoxPiece): [number, number] => (alongZ ? [p.pos.x, p.half.x] : [p.pos.z, p.half.z]);
  const [mid, half] = along(piece), [side, halfSide] = across(piece);
  return pieces.some((other) => {
    if (other === piece || other.shape !== 'box' || other.style !== 'roof' || other.surface !== piece.surface) return false;
    if (other.half.z >= other.half.x !== alongZ || Math.abs(other.pos.y + other.half.y - piece.pos.y - piece.half.y) > FLUSH) return false;
    const [otherMid, otherHalf] = along(other), [otherSide, otherHalfSide] = across(other);
    return Math.abs(otherSide - side) < FLUSH && Math.abs(otherHalfSide - halfSide) < FLUSH && Math.abs(otherMid - end * otherHalf - (mid + end * half)) < FLUSH;
  });
};

/** True where a solid piece stands on ground of height `y`, so nothing grows through it. */
export const blockedAt = (pieces: readonly Piece[], x: number, y: number, z: number): boolean => {
  for (const piece of pieces) {
    if (piece.style === 'ground' || piece.style === 'barrier' || piece.style === 'earth') continue;
    if (piece.shape === 'cylinder') {
      if (piece.pos.y - piece.halfHeight < y + 0.3 && piece.pos.y + piece.halfHeight > y + 0.05 && Math.hypot(x - piece.pos.x, z - piece.pos.z) < piece.radius + 0.25) return true;
      continue;
    }
    if (piece.ramp) {
      const r = piece.ramp;
      const low = Math.min(r.from.y, r.to.y), high = Math.max(r.from.y, r.to.y);
      if (low > y + 0.3 || high < y - 0.05) continue;
      const alongZ = Math.abs(r.to.z - r.from.z) > Math.abs(r.to.x - r.from.x);
      const halfX = alongZ ? r.width / 2 : Math.abs(r.to.x - r.from.x) / 2, halfZ = alongZ ? Math.abs(r.to.z - r.from.z) / 2 : r.width / 2;
      if (Math.abs(x - (r.from.x + r.to.x) / 2) < halfX + 0.2 && Math.abs(z - (r.from.z + r.to.z) / 2) < halfZ + 0.2) return true;
      continue;
    }
    if (piece.pos.y - piece.half.y > y + 0.3 || piece.pos.y + piece.half.y < y + 0.05) continue;
    if (Math.abs(x - piece.pos.x) < piece.half.x + 0.2 && Math.abs(z - piece.pos.z) < piece.half.z + 0.2) return true;
  }
  return false;
};
