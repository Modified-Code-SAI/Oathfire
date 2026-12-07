// Harrowmill: a mill and its farms among the wheat.
//
// The shrine stands on the round threshing floor under the windmill, in the open. The fields round the
// floor stand a little higher than it, walled along their edge, so the floor is come onto by the farm lane,
// by a ramp at the barn's corner, by a ramp below the mill, or by dropping over a field wall. A gallery
// runs round the windmill, high over the whole floor; across the floor from it each team has a granary on
// stone legs, the high ground on its own side of the floor.
//
// The cart road is the old farm lane, worn down between the fields, so a cart in it is shot at from above.
// It leaves the floor through a farm gate, swings west round the farmhouse into the yard where the lane
// bends, squeezes between the house and the meadow's edge, and swings back east to the team's gate. Each
// bend opens into a yard with ramps up to the fields either side; between the bends the lane is narrow.
// East of the lane is the great barn, a way round under a roof, its west door across an alley from the
// farmhouse's. West is open meadow crossed by dry-stone walls, looking down into the lane.
//
// Written for the south half; the north half is its mirror image (see `kit.ts`).

import { type Lift, type MapDef, type Piece, type PropSpot, cylinder } from '../map';
import { v3 } from '../vec';
import { type GatehouseShape, LID, block, bothLifts, bothSides, bothWays, eased, gateDressing, gatehouse, gateWards, hoistPosts, mirrored, slope, spawnRows, unseen } from './kit';
import { mirroredProps, withProps } from './props';
import { acrossEnds, bothEnds, type Place } from '../places';
import { withParts } from './shapes';

const LANE = 0; // The lane, the threshing floor, the yards at its bends and each team's yard.
const BANK = 1.2; // The fields either side of the lane.
const DEEP = -3;

const HALF = 24; // Half the map's width.
const FLOOR_END = 10; // Where the threshing floor stops and the fields begin.
const BANK_END = 40; // Where the fields come down to the team's yard.
const BASE_FRONT = 46;
const BASE_DEPTH = 13;
const GALLERY = 3.4;
/** The granary's floor, on its stone legs. */
const GRANARY = 2.6;
/** The field walls along the floor's edge: chest high from the field, too high to climb from the floor. */
const EDGE = 1.2;

// The lane, where it runs between the fields, and the yards at its bends: every stretch of it is a box of
// lane-height ground, west to east and north to south.
const LANE_WEST = -10.5; // The meadow's edge, along the lane's west side from the farm gate to the yard.
const YARD1 = [14.5, 24] as const; // The yard where the lane swings west.
const YARD2 = [30.5, 36] as const; // The yard where it swings back east.
/** The farmhouse, which the lane goes round: west, east, north, south, and the height its walls stand to. */
const HOUSE = { x1: -3.5, x2: 4, z1: YARD1[1], z2: YARD2[0], top: BANK + 3.4, wall: 0.6 } as const;

const south: Piece[] = [];
const middle: Piece[] = [];
/** The modelled carts and wells, written for the south half like the pieces. */
const southProps: PropSpot[] = [];
const middleProps: PropSpot[] = [];

// ------------------------------------------------------------------------ the ground
south.push(block(-HALF - 1.5, HALF + 1.5, DEEP, LANE, 0, BASE_FRONT + BASE_DEPTH + 1.5, 'grass', 'earth'));
// East of the lane: the barn's field, with a gap in its front for the ramp up from the floor.
south.push(block(4, 5.5, LANE, BANK, FLOOR_END, FLOOR_END + 3.5, 'grass', 'earth'));
south.push(block(9.5, HALF, LANE, BANK, FLOOR_END, FLOOR_END + 3.5, 'grass', 'earth'));
south.push(block(4, HALF, LANE, BANK, FLOOR_END + 3.5, BANK_END, 'grass', 'earth'));
// West of it: the meadow, with a gap in its front for the ramp below the mill, and the field corner the lane
// is cut between at the farm gate. Past the second bend the lane comes out into open ground before the gate.
south.push(block(-HALF, -14.5, LANE, BANK, FLOOR_END, BANK_END, 'grass', 'earth'));
south.push(block(-14.5, LANE_WEST, LANE, BANK, FLOOR_END + 3.5, BANK_END, 'grass', 'earth'));
south.push(block(LANE_WEST, -4, LANE, BANK, FLOOR_END, YARD1[0], 'grass', 'earth'));
// The ramps up onto the fields from the floor, beside the barn and below the mill.
south.push(slope(7.5, LANE, FLOOR_END, 7.5, BANK, FLOOR_END + 3.5, 4, 'grass'));
south.push(slope(-12.5, LANE, FLOOR_END, -12.5, BANK, FLOOR_END + 3.5, 4, 'grass'));
// The fields slope down into the team's yard at their far end.
for (const sx of [-1, 1]) {
  south.push(slope(sx * 14, LANE, BANK_END + 3, sx * 14, BANK, BANK_END, 20, 'grass'));
  // The map's long sides: a field wall, which can be stood on, and nothing to climb past beyond it.
  south.push(block(sx * HALF, sx * (HALF + 0.8), LANE, BANK + 1.5, 0, BASE_FRONT, 'stone', 'drystone'));
  south.push(unseen(sx * (HALF + 0.8), sx * (HALF + 1.8), LANE, LID, 0, BASE_FRONT));
}
// The field walls along the floor's edge, with gaps for the ramps, the mill's stair and the granary's.
for (const [x1, x2] of [[4, 5.5], [9.5, 17.4], [19.6, HALF], [-HALF, -19.6], [-16.8, -14.5], [LANE_WEST, -4]] as const) {
  south.push(block(x1, x2, BANK, BANK + EDGE, FLOOR_END, FLOOR_END + 0.6, 'stone', 'drystone'));
}

// -------------------------------------------------------------------------- the lane
// The farm gate where the lane leaves the floor: two stone posts against the fields' corners, wide enough for
// the cart and someone either side of it.
for (const sx of [-1, 1]) {
  south.push(block(sx * 3.1, sx * 4, LANE, LANE + 2.8, 12.1, 12.9, 'stone', 'pillar'));
}
// The yard at the first bend: ramps up to the meadow and to the barn's field, and the farmhouse's door.
south.push(slope(-6.5, LANE, 16.2, LANE_WEST, BANK, 16.2, 2.6, 'grass'));
south.push(slope(1.2, LANE, 18.75, 4, BANK, 18.75, 2.5, 'grass'));
south.push(block(-9.6, -8.4, LANE, LANE + 1.2, 18.2, 19.4, 'wood', 'crate'));
south.push(block(-9.5, -8.5, LANE + 1.2, LANE + 2.3, 18.3, 19.3, 'wood', 'crate'));
south.push(block(2.4, 4, LANE, LANE + 0.8, 15.2, 16.2, 'hay', 'haybale'));
// The yard at the second bend, a ramp up to the barn's yard, and cover on the open ground before the gate.
south.push(slope(1, LANE, 33.3, 4, BANK, 33.3, 2.4, 'grass'));
south.push(block(-9.8, -8.2, LANE, LANE + 0.8, 31.2, 32.2, 'hay', 'haybale'));
south.push(block(-9.6, -8.4, LANE + 0.8, LANE + 1.6, 31.3, 32.1, 'hay', 'haybale'));
south.push(block(2.2, 3.8, LANE, LANE + 1.1, 38.6, 39.4, 'stone', 'drystone'));
south.push(block(-3.6, -2.4, LANE, LANE + 1.2, 41.2, 42.4, 'wood', 'crate'));
// Goods stacked where the field corner was, so the open ground is not one long look from the gate's west door
// past the farmhouse and across the floor.
south.push(block(-9.4, -8.2, LANE, LANE + 1.2, 38.2, 39.4, 'wood', 'crate'));
south.push(block(-8.1, -6.9, LANE, LANE + 1.2, 38.2, 39.4, 'wood', 'crate'));
south.push(block(-8.8, -7.6, LANE + 1.2, LANE + 2.3, 38.3, 39.3, 'wood', 'crate'));

// ----------------------------------------------------------------------- the farmhouse
// On a stone footing level with the fields, its walls of field stone under a thatch. A door up a few steps
// from the first yard, a door out the back to the alley that runs to the barn, and windows over the lane.
const H = HOUSE;
south.push(block(H.x1, H.x2, LANE, BANK, H.z1, H.z2, 'stone', 'slab'));
// North wall, with the door.
south.push(block(H.x1, 0.6, BANK, H.top, H.z1, H.z1 + H.wall, 'stone', 'drystone'));
south.push(block(2.4, H.x2, BANK, H.top, H.z1, H.z1 + H.wall, 'stone', 'drystone'));
south.push(block(0.6, 2.4, BANK + 2.6, H.top, H.z1, H.z1 + H.wall, 'stone', 'drystone'));
south.push(slope(1.5, LANE, H.z1 - 2.6, 1.5, BANK, H.z1, 1.8, 'stone'));
// East wall, with the back door.
south.push(block(H.x2 - H.wall, H.x2, BANK, H.top, H.z1, 26.4, 'stone', 'drystone'));
south.push(block(H.x2 - H.wall, H.x2, BANK, H.top, 28.4, H.z2, 'stone', 'drystone'));
south.push(block(H.x2 - H.wall, H.x2, BANK + 2.6, H.top, 26.4, 28.4, 'stone', 'drystone'));
// West wall over the lane, and south wall over the second yard: a window in each, to shoot from but not climb through.
const window = (x1: number, x2: number, z1: number, z2: number, from: number, to: number, alongZ: boolean): Piece[] => {
  const [a, b] = alongZ ? [z1, z2] : [x1, x2];
  const pieces: Piece[] = [];
  const span = (lo: number, hi: number, y1: number, y2: number): Piece => (alongZ ? block(x1, x2, y1, y2, lo, hi, 'stone', 'drystone') : block(lo, hi, y1, y2, z1, z2, 'stone', 'drystone'));
  pieces.push(span(a, from, BANK, H.top), span(to, b, BANK, H.top));
  pieces.push(span(from, to, BANK, BANK + 1.0), span(from, to, BANK + 2.3, H.top));
  return pieces;
};
south.push(...window(H.x1, H.x1 + H.wall, H.z1 + H.wall, H.z2, 26, 28, true));
south.push(...window(H.x1 + H.wall, H.x2 - H.wall, H.z2 - H.wall, H.z2, -0.6, 1.4, false));
// The table inside, to fight round.
south.push(block(-1.6, 1.4, BANK, BANK + 0.9, 26.6, 27.8, 'wood', 'crate'));
south.push(block(H.x1, H.x2, H.top, H.top + 0.4, H.z1, H.z2, 'wood', 'roof'));
// The alley between the farmhouse and the barn, half blocked by a cart left there.
southProps.push({ kind: 'hay_cart', x: 6.6, z: 29.6, yaw: 0, y: BANK });

// ---------------------------------------------------------------- the barn, on the east bank
const B = { x1: 9, x2: 21, z1: 14.5, z2: 31, top: BANK + 5.2, wall: 0.6 };
const LOFT = BANK + 2.7;
// North wall: a door, and above the loft a hatch that looks out at the mill.
south.push(block(B.x1, 12.5, BANK, B.top, B.z1, B.z1 + B.wall, 'wood', 'barn'));
south.push(block(12.5, 15.5, BANK + 3, B.top, B.z1, B.z1 + B.wall, 'wood', 'barn'));
south.push(block(15.5, B.x2, BANK, LOFT + 0.9, B.z1, B.z1 + B.wall, 'wood', 'barn'));
south.push(block(15.5, 16.4, LOFT + 0.9, B.top, B.z1, B.z1 + B.wall, 'wood', 'barn'));
south.push(block(19.6, B.x2, LOFT + 0.9, B.top, B.z1, B.z1 + B.wall, 'wood', 'barn'));
south.push(block(16.4, 19.6, LOFT + 2.5, B.top, B.z1, B.z1 + B.wall, 'wood', 'barn'));
// South wall, with a door.
south.push(block(B.x1, 13.5, BANK, B.top, B.z2 - B.wall, B.z2, 'wood', 'barn'));
south.push(block(16.5, B.x2, BANK, B.top, B.z2 - B.wall, B.z2, 'wood', 'barn'));
south.push(block(13.5, 16.5, BANK + 3, B.top, B.z2 - B.wall, B.z2, 'wood', 'barn'));
// West wall, with a door onto the alley across from the farmhouse's back door. East wall, whole.
south.push(block(B.x1, B.x1 + B.wall, BANK, B.top, B.z1, 24, 'wood', 'barn'));
south.push(block(B.x1, B.x1 + B.wall, BANK, B.top, 27, B.z2, 'wood', 'barn'));
south.push(block(B.x1, B.x1 + B.wall, BANK + 3, B.top, 24, 27, 'wood', 'barn'));
south.push(block(B.x2 - B.wall, B.x2, BANK, B.top, B.z1, B.z2, 'wood', 'barn'));
south.push(block(B.x1, B.x2, B.top, B.top + 0.4, B.z1, B.z2, 'wood', 'roof'));
// The hayloft, its ladder-stair, and hay below.
south.push(block(15.5, B.x2 - B.wall, LOFT - 0.2, LOFT, B.z1 + B.wall, 22, 'wood', 'deck'));
south.push(slope(18, BANK, 29.4, 18, LOFT, 22, 2.4, 'wood', 0.3));
// The hay stands against the barn's wall. It used to stand a body's width off it, to the hair: a hero who came down
// between the two came to rest on a bale's rim with the wall at their back, and hung there in the air.
south.push(block(B.x1 + B.wall, B.x1 + B.wall + 1.7, BANK, BANK + 0.8, 18, 19, 'hay', 'haybale'));
south.push(block(B.x1 + B.wall, B.x1 + B.wall + 1.7, BANK, BANK + 0.8, 19.2, 20.2, 'hay', 'haybale'));
south.push(block(B.x1 + B.wall + 0.2, B.x1 + B.wall + 1.5, BANK + 0.8, BANK + 1.6, 18.6, 19.6, 'hay', 'haybale'));
// The yard south of the barn, with the farm's well and the old orchard's last trees.
south.push(block(6, 6.8, BANK, BANK + 1.3, 33, 38.5, 'stone', 'drystone'));
south.push(cylinder(v3(15, BANK + 0.6, 36), 0.6, 1.1, 'stone', 'plinth'));
southProps.push({ kind: 'well', x: 20.2, z: 35.4, yaw: -1.9, y: BANK });
south.push(cylinder(v3(10.5, BANK + 2.2, 36.5), 2.2, 0.45, 'wood', 'tree'));
south.push(cylinder(v3(18, BANK + 2.2, 38.4), 2.2, 0.45, 'wood', 'tree'));

// ---------------------------------------------------------------- the granary, by the floor
// A store for the grain on stone legs, out over the floor's corner beside the barn: a stair up from the floor
// and one from the barn's field, and a stack of sacks and hay up there to fight from.
south.push(block(12, 20, GRANARY - 0.2, GRANARY, 6, FLOOR_END + 0.4, 'wood', 'deck'));
for (const [x, z] of [[12.4, 6.4], [19.6, 6.4], [12.4, 9.6], [19.6, 9.6]] as const) {
  south.push(cylinder(v3(x, (GRANARY - 0.2) / 2, z), (GRANARY - 0.2) / 2, 0.28, 'stone', 'post'));
}
south.push(slope(7.6, LANE, 8.6, 12, GRANARY, 8.6, 1.8, 'wood', 0.3));
south.push(slope(18.5, BANK, 14, 18.5, GRANARY, FLOOR_END + 0.4, 2, 'wood', 0.3));
south.push(block(17.2, 19.4, GRANARY, GRANARY + 0.8, 6.4, 7.4, 'hay', 'haybale'));
south.push(block(14.6, 15.8, GRANARY, GRANARY + 1.1, 6.3, 7.5, 'wood', 'crate'));

// ------------------------------------------------------------------- the west bank
// The meadow: dry-stone walls across it, an oak, and the farm's well. From its edge it looks down into the
// lane where it squeezes past the farmhouse.
south.push(block(-20, -12.5, BANK, BANK + 1.3, 18, 18.8, 'stone', 'drystone'));
south.push(block(-17, LANE_WEST - 0.6, BANK, BANK + 1.3, 31, 31.8, 'stone', 'drystone'));
south.push(cylinder(v3(-15, BANK + 2.2, 24.5), 2.2, 0.55, 'wood', 'tree'));
south.push(block(-14.4, -12.7, BANK, BANK + 0.8, 35.5, 36.5, 'hay', 'haybale'));
southProps.push({ kind: 'hay_cart', x: -14.6, z: 27.4, yaw: 1.75, y: BANK });
southProps.push({ kind: 'well', x: -19.5, z: 30.0, yaw: -0.5, y: BANK });
// A hedgerow across the meadow's far end, so it is no longer one long look from the gate to the mill.
south.push(block(-HALF + 0.2, -15.5, BANK, BANK + 2.4, 34.7, 35.5, 'grass', 'hedge'));

// ------------------------------------------------------------- round the threshing floor
// The mill's gallery: boards round the tower on posts, with a stair up from the west bank.
south.push(block(-19.5, -6.5, GALLERY - 0.2, GALLERY, 3.6, 6.4, 'wood', 'deck'));
south.push(block(-9, -6.5, GALLERY - 0.2, GALLERY, 0, 3.6, 'wood', 'deck'));
south.push(block(-19.5, -17, GALLERY - 0.2, GALLERY, 0, 3.6, 'wood', 'deck'));
south.push(cylinder(v3(-6.9, (GALLERY - 0.2) / 2, 6), (GALLERY - 0.2) / 2, 0.2, 'wood', 'post'));
south.push(cylinder(v3(-19.1, (GALLERY - 0.2) / 2, 6), (GALLERY - 0.2) / 2, 0.2, 'wood', 'post'));
south.push(slope(-18.2, BANK, 13.4, -18.2, GALLERY, 6.4, 2.4, 'wood', 0.3));
// A hoist on the gallery's corner post, its rope down to the threshing floor: a jump by the rope and the floor's
// fighters are up on the boards over the shrine in under a second.
const LIFTS: Lift[] = [{ foot: v3(-5.7, LANE, 4.8), head: v3(-7.8, GALLERY, 4.8), arm: v3(-6.9, GALLERY + 3, 6), post: true }];
south.push(...hoistPosts(LIFTS));
// The open hay shed east of the floor: four posts and a roof, with hay under it.
south.push(cylinder(v3(11, 1.7, 4), 1.7, 0.22, 'wood', 'post'));
south.push(cylinder(v3(19, 1.7, 4), 1.7, 0.22, 'wood', 'post'));
south.push(block(12.4, 14.1, LANE, LANE + 0.8, 1.6, 2.6, 'hay', 'haybale'));
// Cover at the edge of the shrine's ring: a stretch of wall, and a hay cart left by the mill.
south.push(block(5.2, 7.2, LANE, LANE + 1.1, 6.6, 7.4, 'stone', 'drystone'));
southProps.push({ kind: 'hay_cart', x: -3.6, z: 7.4, yaw: 0.35, y: LANE });
// Bales stacked two high inside the ring on the mill side, out of the way of the cart's road.
south.push(block(-4.9, -3.2, LANE, LANE + 0.8, 2.6, 3.6, 'hay', 'haybale'));
south.push(block(-4.75, -3.35, LANE + 0.8, LANE + 1.6, 2.7, 3.5, 'hay', 'haybale'));

// --------------------------------------------------------------------- a team's yard
south.push(block(-9.5, -6.5, LANE, LANE + 1.1, 43.6, 44.4, 'stone', 'drystone'));
south.push(block(6.5, 9.5, LANE, LANE + 1.1, 43.6, 44.4, 'stone', 'drystone'));
/** The team's gatehouse at this end, and (mirrored) the other team's. */
const GATE: GatehouseShape = { front: BASE_FRONT, depth: BASE_DEPTH, halfWidth: HALF, floor: LANE, style: 'gatewall', wallTop: 5.5 };
south.push(...gatehouse(GATE));
// Racks and goods in the court, where the team starts and comes back to mend.
const dressing = gateDressing(GATE, 'farm');
south.push(...dressing.pieces);
southProps.push(...dressing.props);

// --------------------------------------------------------------------- in the middle
middle.push(cylinder(v3(0, 0.75, 0), 0.75, 1.3, 'stone', 'shrine'));
// A hay cart on the east edge of the ring, side on to the middle line, its shafts toward the shed.
middleProps.push({ kind: 'hay_cart', x: 7.4, z: 0, yaw: Math.PI / 2, y: LANE });
// The windmill. It is far taller than anyone can climb.
middle.push(cylinder(v3(-13, LID / 2, 0), LID / 2, 4, 'stone', 'mill'));
middle.push(block(12.4, 14.1, LANE, LANE + 0.8, -0.5, 0.5, 'hay', 'haybale'));
// The hay shed's roof, which is one roof over both halves.
middle.push(block(10.4, 19.6, 3.4, 3.8, -4.6, 4.6, 'wood', 'roof'));
middle.push(unseen(-HALF - 6, HALF + 6, LID, LID + 1, -BASE_FRONT - BASE_DEPTH - 4, BASE_FRONT + BASE_DEPTH + 4));

/** The cart's road for the team whose gate is in the north: out through the farm gate, west round the farmhouse, and back. */
const ROAD = eased([v3(0, LANE, 3.5), v3(0, LANE, 14.5), v3(-8, LANE, 22.5), v3(-8, LANE, 30), v3(0, LANE, 38), v3(0, LANE, 43)], 1.6).map((p) => v3(p.x, p.y, -p.z));

// --------------------------------------------------------------------- what it is called
/** The places players call by name. The high ones first: the mill's gallery, the granary and the barn's loft. */
const PLACES: Place[] = [
  ...acrossEnds([{ name: 'Mill Gallery', x: [-HALF, -6.5], z: [0, 7], y: [GALLERY - 0.6, GALLERY + 4] }]),
  ...bothEnds([
    { name: 'Granary', x: [12, 20], z: [6, FLOOR_END + 0.4], y: [GRANARY - 0.6, GRANARY + 4] },
    { name: 'Barn Loft', x: [B.x1, B.x2], z: [B.z1, B.z2], y: [LOFT - 0.6, LOFT + 4] },
  ]),
  ...acrossEnds([
    { name: 'Hay Shed', x: [10, 20], z: [0, 5] },
    { name: 'Windmill', x: [-HALF, -7], z: [0, FLOOR_END] },
    { name: 'Threshing Floor', x: [-7, HALF], z: [0, FLOOR_END] },
  ]),
  ...bothEnds([
    { name: 'Barn', x: [B.x1, B.x2], z: [B.z1, B.z2] },
    { name: 'Meadow', x: [-HALF, LANE_WEST], z: [FLOOR_END, BANK_END] },
    { name: 'Farm Gate', x: [LANE_WEST, 4], z: [FLOOR_END, YARD1[0]] },
    { name: 'Farmyard', x: [LANE_WEST, 4], z: [YARD1[0], YARD1[1]] },
    { name: 'Farmhouse', x: [HOUSE.x1, HOUSE.x2], z: [HOUSE.z1, HOUSE.z2] },
    { name: 'Lane', x: [LANE_WEST, HOUSE.x1], z: [YARD1[1], YARD2[0]] },
    { name: 'Alley', x: [HOUSE.x2, B.x1], z: [YARD1[1], YARD2[0]] },
    { name: 'Hay Yard', x: [LANE_WEST, 4], z: [YARD2[0], YARD2[1]] },
    { name: 'Barn Field', x: [4, HALF], z: [FLOOR_END, BANK_END] },
    { name: 'Gate Yard', x: [-HALF, HALF], z: [YARD2[1], BASE_FRONT] },
    { name: 'Gate', x: [-HALF, HALF], z: [BASE_FRONT, BASE_FRONT + BASE_DEPTH + 2] },
  ]),
];

export const HAMLET: MapDef = withProps({
  id: 'harrowmill',
  name: 'Harrowmill',
  pieces: withParts(mirrored(south, middle)),
  wards: gateWards(GATE),
  spawns: spawnRows(BASE_FRONT + 8.5),
  dummies: [],
  killY: -20,
  objective: {
    point: { pos: v3(0, LANE, 0), radius: 6.5 },
    tracks: bothWays(ROAD),
    holds: [
      { pos: v3(0, LANE, 0), radius: 6.5 },
      // In the yard where the lane swings west, where the ways from the floor, the fields and the farmhouse meet.
      { pos: v3(-3, LANE, 19.2), radius: 4.5 },
      { pos: v3(-3, LANE, -19.2), radius: 4.5 },
    ],
    // Through the barn, and across the west meadow.
    flanks: bothSides([v3(15, BANK, 25), v3(-17, BANK, 23)]),
  },
  // A draught just inside the barn's door from the alley, and one in the meadow behind its first wall.
  draughts: bothSides([v3(11, BANK, 25.5), v3(-19.6, BANK, 22.5)]).flat(),
  lifts: bothLifts(LIFTS),
  places: PLACES,
}, mirroredProps(southProps, middleProps));
