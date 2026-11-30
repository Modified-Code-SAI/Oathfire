// The things that stand about the Proving Yard: weapon racks, market stalls, a hay cart, a well and
// two stone knights. Where each one stands, and the solid shape it has for the rules.
//
// The models (assets/props) come with no solid shapes of their own, so each kind is given a few plain
// boxes here that follow its outline: a hero bumps into what they see, and a shot stops where it should.
// The practice yard and the match both wear them.

import { type MapDef, type Piece, type Surface, box, cylinder } from '../../sim/map';
import { YARD } from '../../sim/maps/yard';
import { quatFromYaw, v3 } from '../../sim/vec';

export type PropKind = 'weapon_rack' | 'market_stall' | 'hay_cart' | 'well' | 'statue_knight';

export interface PropSpot {
  kind: PropKind;
  x: number;
  z: number;
  /** The turn about the upright. At 0 the prop's front faces south (+Z), the way it was made. */
  yaw: number;
}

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
    { at: [0, 0.725, 0], half: [1.0, 0.725, 1.0], surface: 'hay' },
    // The shafts, resting on the ground in front. Low enough to hop onto, too high to wade through.
    { at: [0, 0.25, 1.58], half: [0.5, 0.25, 0.58], surface: 'wood' },
  ],
  well: [
    { at: [-0.13, 0.5, 0], half: [0.92, 0.5, 0.92], round: true, surface: 'stone' },
    { at: [-0.09, 2.0, 0.08], half: [0.7, 0.32, 0.5], surface: 'wood' },
  ],
  statue_knight: [{ at: [0, 1.45, -0.05], half: [0.6, 1.45, 0.51], surface: 'stone' }],
};

/** How much ground each kind covers, as half a width and half a depth, so that no grass grows through it. */
const FOOT: Record<PropKind, [number, number]> = {
  weapon_rack: [1.0, 0.3],
  market_stall: [1.4, 0.9],
  hay_cart: [1.1, 1.05],
  well: [1.05, 1.05],
  statue_knight: [0.66, 0.62],
};

const WALL = 23.6;

/**
 * A knight at each end of the road, with a weapon rack either side of it. Two stalls along the east
 * wall, which the evening sun lights. The well and the cart stand out in the open, where they are cover:
 * the well before the south end and the cart before the north, each clear of the west wall's long shadow.
 * Everything with a plain back stands with that back to a wall.
 */
export const YARD_PROPS: PropSpot[] = [
  { kind: 'statue_knight', x: 0, z: 23.3, yaw: Math.PI },
  { kind: 'weapon_rack', x: -9, z: WALL, yaw: Math.PI },
  { kind: 'weapon_rack', x: 9, z: WALL, yaw: Math.PI },
  { kind: 'statue_knight', x: 0, z: -31.3, yaw: 0 },
  { kind: 'weapon_rack', x: -9, z: -31.6, yaw: 0 },
  { kind: 'weapon_rack', x: 9, z: -31.6, yaw: 0 },
  { kind: 'market_stall', x: 22.85, z: 11.5, yaw: -Math.PI / 2 },
  { kind: 'market_stall', x: 22.85, z: -12, yaw: -Math.PI / 2 },
  { kind: 'well', x: -12.5, z: 13.5, yaw: 1.2 },
  { kind: 'hay_cart', x: -6.5, z: -19.5, yaw: -2 },
];

/** A point in a prop's own space, out in the yard. */
const placed = (spot: PropSpot, x: number, z: number): [number, number] => {
  const c = Math.cos(spot.yaw), s = Math.sin(spot.yaw);
  return [spot.x + x * c + z * s, spot.z - x * s + z * c];
};

const piecesOf = (spot: PropSpot): Piece[] => PARTS[spot.kind].map((part) => {
  const [x, z] = placed(spot, part.at[0], part.at[2]);
  const at = v3(x, part.at[1], z);
  // The style is only a hint to whoever draws a piece, and nobody draws these: the model stands in their place.
  return part.round
    ? cylinder(at, part.half[1], part.half[0], part.surface, 'post')
    : box(at, v3(...part.half), part.surface, 'crate', quatFromYaw(spot.yaw));
});

/** The solid shapes of every prop in the yard. */
export const PROP_PIECES: Piece[] = YARD_PROPS.flatMap(piecesOf);

/** True where a prop stands, so that nothing is grown or scattered there. */
export const underProp = (x: number, z: number): boolean => {
  for (const spot of YARD_PROPS) {
    const dx = x - spot.x, dz = z - spot.z;
    const c = Math.cos(spot.yaw), s = Math.sin(spot.yaw);
    const [w, d] = FOOT[spot.kind];
    if (Math.abs(dx * c - dz * s) < w && Math.abs(dx * s + dz * c) < d) return true;
  }
  return false;
};

/** The practice yard as it is played: the yard the rules know, with the props stood in it. */
export const PRACTICE_YARD: MapDef = {
  ...YARD,
  id: 'proving-yard-practice',
  pieces: [...YARD.pieces, ...PROP_PIECES],
};
