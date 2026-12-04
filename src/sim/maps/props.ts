// The modelled props (`public/assets/props`): the solid shape each one has for the rules, and how one
// is stood on a map.
//
// The models come with no solid shapes of their own, so each kind is given a few plain boxes here that
// follow its outline: a hero bumps into what they see, and a shot stops where it should. The shapes live
// with the rules, not the game's drawing, so the match server knows every prop a player can see.

import { type MapDef, type Piece, type PropKind, type PropSpot, type Surface, box, cylinder } from '../map';
import { quatFromYaw, v3 } from '../vec';

export type { PropKind, PropSpot };

/** One solid part of a prop, in the prop's own space: metres, origin on the ground at its centre. */
interface Part {
  /** The middle of the part. */
  at: [number, number, number];
  /** Half its width, height and depth. A round part gives a radius instead of the first and last. */
  half: [number, number, number];
  round?: boolean;
  surface: Surface;
}

/** Measured from the models, a band of height at a time. */
const PARTS: Record<PropKind, Part[]> = {
  weapon_rack: [{ at: [0, 0.875, 0], half: [0.97, 0.875, 0.22], surface: 'wood' }],
  market_stall: [
    // The counter with its crates of apples, then the awning in two steps, as its cloth slopes.
    { at: [-0.13, 0.54, 0.14], half: [1.23, 0.54, 0.6], surface: 'wood' },
    { at: [0, 1.66, 0], half: [1.46, 0.24, 1.0], surface: 'wood' },
    { at: [0, 2.09, 0.02], half: [1.46, 0.19, 0.48], surface: 'wood' },
  ],
  hay_cart: [
    // The wheels and what is slung between them, the bed over them reaching out further, the hay heaped on it
    // narrower than the bed, and the wheels' hubs standing out.
    { at: [0, 0.35, 0.03], half: [0.87, 0.35, 0.65], surface: 'wood' },
    { at: [0, 0.95, 0], half: [0.87, 0.25, 0.98], surface: 'wood' },
    { at: [0, 1.325, 0.025], half: [0.68, 0.125, 0.955], surface: 'hay' },
    { at: [0, 0.6, 0.115], half: [1.1, 0.12, 0.12], surface: 'wood' },
    // The shafts, resting on the ground in front. Low enough to hop onto, too high to wade through.
    { at: [0, 0.25, 1.58], half: [0.5, 0.25, 0.58], surface: 'wood' },
  ],
  well: [
    { at: [-0.13, 0.5, 0], half: [0.92, 0.5, 0.92], round: true, surface: 'stone' },
    { at: [-0.09, 2.0, 0.08], half: [0.7, 0.32, 0.5], surface: 'wood' },
  ],
  statue_knight: [
    // The plinth and the knight to the shoulders, then the head, narrower.
    { at: [0, 1.3, -0.05], half: [0.6, 1.3, 0.51], surface: 'stone' },
    { at: [0.03, 2.85, -0.045], half: [0.38, 0.25, 0.285], surface: 'stone' },
  ],
};

/** How much ground each kind covers, as half a width and half a depth, so that no grass grows through it. */
export const PROP_FOOT: Record<PropKind, [number, number]> = {
  weapon_rack: [1.0, 0.3],
  market_stall: [1.4, 0.9],
  hay_cart: [1.1, 1.05],
  well: [1.05, 1.05],
  statue_knight: [0.66, 0.62],
};

/** A point in a prop's own space, out on the map. */
const placed = (spot: PropSpot, x: number, z: number): [number, number] => {
  const c = Math.cos(spot.yaw), s = Math.sin(spot.yaw);
  return [spot.x + x * c + z * s, spot.z - x * s + z * c];
};

/**
 * The solid shapes of props, as pieces of style `part`: nothing draws them, because the model stands in
 * their place.
 */
export const propPieces = (spots: readonly PropSpot[]): Piece[] => spots.flatMap((spot) => PARTS[spot.kind].map((part) => {
  const [x, z] = placed(spot, part.at[0], part.at[2]);
  const at = v3(x, (spot.y ?? 0) + part.at[1], z);
  return part.round
    ? cylinder(at, part.half[1], part.half[0], part.surface, 'part')
    : box(at, v3(...part.half), part.surface, 'part', quatFromYaw(spot.yaw));
}));

/** True where one of `spots` stands, so that nothing is grown or scattered there. */
export const underProps = (spots: readonly PropSpot[], x: number, z: number): boolean => {
  for (const spot of spots) {
    const dx = x - spot.x, dz = z - spot.z;
    const c = Math.cos(spot.yaw), s = Math.sin(spot.yaw);
    const [w, d] = PROP_FOOT[spot.kind];
    if (Math.abs(dx * c - dz * s) < w && Math.abs(dx * s + dz * c) < d) return true;
  }
  return false;
};

/**
 * The props of a map written for its south half, and their mirror images on the north half (see `kit.ts`).
 * A prop turned to `yaw` is stood at `PI - yaw` across the middle line: its front then faces the mirror
 * image of the way the first one's faces, and as every prop is near enough the same left and right, it is
 * the first one seen in a mirror. A prop on the middle line itself goes in `middle`, once, turned square
 * to the line (yaw `PI / 2` or `-PI / 2`) so that it is its own mirror image.
 */
export const mirroredProps = (south: readonly PropSpot[], middle: readonly PropSpot[] = []): PropSpot[] => [
  ...middle,
  ...south,
  ...south.map((spot) => ({ ...spot, z: -spot.z, yaw: Math.PI - spot.yaw })),
];

/** A map with its props stood on it: their solid shapes added to its pieces. */
export const withProps = (map: MapDef, props: PropSpot[]): MapDef => ({ ...map, props, pieces: [...map.pieces, ...propPieces(props)] });
