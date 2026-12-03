// Bellgarth: an abbey on top of a vine hill.
//
// The shrine stands in the cloister's open court on the hilltop, with a covered walk all round it.
// The cart road leaves the cloister by its gate and runs straight down the hill, over two terraces,
// to a team's gate at the bottom: the cart is pushed downhill, and the defenders climb to meet it.
// West of the cloister is the abbey's great hall, a way round under a roof. East is an open walk
// past the bell tower. Stairs at both edges of the hill cut between the terraces, and rows of vines
// on the east side hide anyone who keeps low.
//
// Written for the south half; the north half is its mirror image (see `kit.ts`).

import { type MapDef, type Piece, type PropSpot, cylinder } from '../map';
import { v3 } from '../vec';
import { LID, block, bothSides, bothWays, capped, gatehouse, house, mirrored, slope, spawnRows, underSlope, unseen } from './kit';
import { mirroredProps, withProps } from './props';
import { withParts } from './shapes';

const TOP = 6; // The hilltop.
const MID = 3; // The middle terrace.
const LOW = 0; // The foot of the hill.
const DEEP = -3; // How far the ground goes down.

const HALF = 20; // Half the hill's width.
const TOP_END = 14; // Where the hilltop stops.
const MID_END = 32;
const BASE_FRONT = 50;
const BASE_DEPTH = 13;

const CLOISTER = 10; // Half the cloister, to the inside of its outer wall.
const GARTH = 7; // Half the open court.
const ROOF = TOP + 3.3;
const HALL_TOP = TOP + 8; // The top of the great hall's walls.
const HALL_END = 12.8; // Where the hall ends, each side of the middle.

const south: Piece[] = [];
const middle: Piece[] = [];
/** The modelled carts, wells and statues, written for the south half like the pieces. */
const southProps: PropSpot[] = [];

// ------------------------------------------------------------------------ the ground
south.push(block(-HALF, HALF, DEEP, TOP, 0, TOP_END, 'grass', 'earth'));
south.push(block(-HALF, HALF, DEEP, MID, TOP_END, MID_END, 'grass', 'earth'));
south.push(block(-HALF - 4, HALF + 4, DEEP, LOW, MID_END, BASE_FRONT + BASE_DEPTH + 1.5, 'grass', 'earth'));
// The edges of the hill: a low wall to look over, and nothing to climb past.
for (const sx of [-1, 1]) {
  south.push(block(sx * HALF, sx * (HALF - 0.5), TOP, TOP + 1.1, 0, TOP_END, 'stone', 'parapet'));
  south.push(block(sx * HALF, sx * (HALF - 0.5), MID, MID + 1.1, TOP_END, MID_END, 'stone', 'parapet'));
  // Along the great hall the edge is the outside of the hall's west wall, so its roof can be walked to the
  // eaves. Past the hall's end the edge comes back in to the parapet, but under the roof's overhang only.
  if (sx < 0) {
    const overhang = HALL_END + 0.7;
    south.push(unseen(-HALF - 0.8, -HALF - 1.8, DEEP, LID, 0, overhang));
    south.push(unseen(-HALF, -HALF - 0.8, DEEP, HALL_TOP, HALL_END, overhang));
    south.push(unseen(-HALF, -HALF - 1, DEEP, LID, overhang, MID_END));
  } else south.push(unseen(HALF, HALF + 1, DEEP, LID, 0, MID_END));
  // The wall round the foot of the hill has a walk along its top, behind merlons on its outer face.
  south.push({ ...block(sx * (HALF + 4), sx * (HALF + 5.5), LOW, LOW + 4, MID_END, BASE_FRONT, 'stone', 'wall'), merlonSide: sx > 0 ? 1 : -1 });
  south.push(unseen(sx * (HALF + 5.5), sx * (HALF + 6.5), DEEP, LID, MID_END - 1, BASE_FRONT));
  // The terrace walls close the gap between the hill's edge and the wall round its foot.
  south.push(unseen(sx * HALF, sx * (HALF + 5.5), DEEP, LID, MID_END - 1, MID_END));
}

// ---------------------------------------------------------------------- the cart road
const upper = slope(0, MID, 26, 0, TOP, TOP_END, 6);
const lower = slope(0, LOW, 44, 0, MID, MID_END, 6);
south.push(upper, ...underSlope(upper, MID, 'stone', 'slab'));
south.push(lower, ...underSlope(lower, LOW, 'stone', 'slab'));
// An arch over the road on the middle terrace, where the cart can be held.
south.push(block(-4.6, -3.4, MID, MID + 4, 27.6, 28.8, 'stone', 'pillar'));
south.push(block(3.4, 4.6, MID, MID + 4, 27.6, 28.8, 'stone', 'pillar'));
south.push(block(-4.9, 4.9, MID + 4, MID + 4.9, 27.5, 28.9, 'stone', 'lintel'));

// ----------------------------------------------------------------- the stairs at the edges
for (const x of [-17, 16.5]) {
  const a = slope(x, MID, 22, x, TOP, TOP_END, 3);
  const b = slope(x, LOW, 40, x, MID, MID_END, 3);
  south.push(a, ...underSlope(a, MID, 'stone', 'slab'), b, ...underSlope(b, LOW, 'stone', 'slab'));
}

// ------------------------------------------------------------------------ the cloister
// Its outer wall: the gate on the south side, a door to the hall on the west, and the east side open at the middle.
// The wall's merlons stand up through the edge of the walk's roof, a parapet round anyone up there.
const WALL = 0.8;
south.push(block(-CLOISTER - WALL, -2.5, TOP, ROOF, CLOISTER, CLOISTER + WALL, 'stone', 'wall'));
south.push(block(2.5, CLOISTER + WALL, TOP, ROOF, CLOISTER, CLOISTER + WALL, 'stone', 'wall'));
south.push(block(-CLOISTER - WALL, -CLOISTER, TOP, ROOF, 0, 4, 'stone', 'wall'));
south.push(block(-CLOISTER - WALL, -CLOISTER, TOP, ROOF, 6.5, CLOISTER, 'stone', 'wall'));
south.push(block(CLOISTER, CLOISTER + WALL, TOP, ROOF, 1.6, CLOISTER, 'stone', 'wall'));
// The pillars of the covered walk.
for (const [x, z] of [[-GARTH, GARTH], [-3.5, GARTH], [3.5, GARTH], [GARTH, GARTH], [GARTH, 3.5], [-GARTH, 3.5]] as const) {
  south.push(block(x - 0.35, x + 0.35, TOP, ROOF, z - 0.35, z + 0.35, 'stone', 'pillar'));
}
// Its roof, flat, for anyone who gets up there.
south.push(block(-CLOISTER - WALL, CLOISTER + WALL, ROOF, ROOF + 0.4, GARTH, CLOISTER + WALL, 'stone', 'arcade'));
south.push(block(GARTH, CLOISTER + WALL, ROOF, ROOF + 0.4, 0, GARTH, 'stone', 'arcade'));
south.push(block(-CLOISTER - WALL, -GARTH, ROOF, ROOF + 0.4, 0, GARTH, 'stone', 'arcade'));
// Two stone knights keep the cloister's gate, either side of it, where the road comes up onto the hilltop.
southProps.push({ kind: 'statue_knight', x: -3.75, z: 11.5, yaw: 0, y: TOP });
southProps.push({ kind: 'statue_knight', x: 3.75, z: 11.5, yaw: 0, y: TOP });
// The abbey's well, out on the open walk past the bell tower.
southProps.push({ kind: 'well', x: 15.6, z: 9.4, yaw: -1.2, y: TOP });
// Low walls between the pillars to fight from.
south.push(block(-6.6, -4.2, TOP, TOP + 1.1, GARTH - 0.25, GARTH + 0.25, 'stone', 'lowwall'));
south.push(block(4.2, 6.6, TOP, TOP + 1.1, GARTH - 0.25, GARTH + 0.25, 'stone', 'lowwall'));

// ----------------------------------------------------------------------- the great hall
south.push(block(-HALF, -CLOISTER - WALL, HALL_TOP, HALL_TOP + 0.4, 0, 12.8, 'stone', 'roof'));
south.push(block(-HALF, -17, TOP, HALL_TOP, 12, 12.8, 'stone', 'wall'));
south.push(block(-14.5, -CLOISTER - WALL, TOP, HALL_TOP, 12, 12.8, 'stone', 'wall'));
south.push(block(-17, -14.5, TOP + 3, HALL_TOP, 12, 12.8, 'stone', 'wall'));
south.push(block(-CLOISTER - WALL, -CLOISTER, TOP, HALL_TOP, CLOISTER, 12.8, 'stone', 'wall'));
// Pillars and benches inside.
south.push(block(-16.3, -15.5, TOP, HALL_TOP, 7.6, 8.4, 'stone', 'pillar'));
south.push(block(-15.2, -12.2, TOP, TOP + 0.9, 2.2, 2.8, 'wood', 'lowwall'));

// ------------------------------------------------------------------- the middle terrace
// The press house, west of the road, and a cart of grapes come up to it, out of the way of the stairs.
south.push(house(-13, -6.5, 17.5, 25, 4.6));
southProps.push({ kind: 'hay_cart', x: -11.6, z: 28.8, yaw: 1.3, y: MID });
// Rows of vines east of it. They hide a hero and stop a shot, and there is a gap to step through in each.
for (const z of [17, 20.5, 24, 27.5]) {
  south.push(block(5.5, 9.5, MID, MID + 1.5, z - 0.4, z + 0.4, 'grass', 'hedge'));
  south.push(block(11.5, 14.5, MID, MID + 1.5, z - 0.4, z + 0.4, 'grass', 'hedge'));
}

// ---------------------------------------------------------------- the foot of the hill
south.push(cylinder(v3(-9, LOW + 2.2, 41), 2.2, 0.55, 'wood', 'tree'));
south.push(cylinder(v3(9.5, LOW + 2.2, 38), 2.2, 0.55, 'wood', 'tree'));
// The foot was open grass from wall to wall, under the eyes of anyone on the terrace above. A hay cart on
// the west side, the farm's well on the east, and the abbey's wine barrels waiting by the terrace wall give
// a team coming out of its gate somewhere to fight from.
southProps.push({ kind: 'hay_cart', x: -14.2, z: 44.2, yaw: 0.5, y: LOW });
southProps.push({ kind: 'well', x: 15.2, z: 41.6, yaw: -0.4, y: LOW });
south.push(cylinder(v3(-12.6, LOW + 0.6, 34.6), 0.6, 0.48, 'wood', 'barrel'));
south.push(cylinder(v3(-11.6, LOW + 0.6, 34.9), 0.6, 0.48, 'wood', 'barrel'));
south.push(cylinder(v3(-12.1, LOW + 0.6, 35.8), 0.6, 0.48, 'wood', 'barrel'));
south.push(block(-10.4, -9.2, LOW, LOW + 1.2, 34.0, 35.2, 'wood', 'crate'));
// One more row of vines, come down off the terrace east of the road.
south.push(block(6, 10, LOW, LOW + 1.5, 34.6, 35.4, 'grass', 'hedge'));
south.push(block(12, 15, LOW, LOW + 1.5, 34.6, 35.4, 'grass', 'hedge'));
// Cover beside the west door, clear of the way straight out of it.
south.push(block(-8.6, -5.6, LOW, LOW + 1.1, 45.5, 46.3, 'stone', 'lowwall'));
south.push(block(6, 9, LOW, LOW + 1.1, 44.5, 45.3, 'stone', 'lowwall'));
south.push(block(-4.2, -3, LOW, LOW + 1.2, 46.4, 47.6, 'wood', 'crate'));
south.push(...gatehouse({ front: BASE_FRONT, depth: BASE_DEPTH, halfWidth: HALF + 4, floor: LOW, style: 'gatewall' }));

// --------------------------------------------------------------------- in the middle
// The shrine in the court, the hall's long west wall, the pillars on the middle line, and the bell tower.
middle.push(cylinder(v3(0, TOP + 0.75, 0), 0.75, 1.3, 'stone', 'shrine'));
middle.push(block(-HALF - 0.8, -HALF, TOP, HALL_TOP, -12.8, 12.8, 'stone', 'wall'));
middle.push(block(GARTH - 0.35, GARTH + 0.35, TOP, ROOF, -0.35, 0.35, 'stone', 'pillar'));
middle.push(block(-GARTH - 0.35, -GARTH + 0.35, TOP, ROOF, -0.35, 0.35, 'stone', 'pillar'));
// Far too tall for anyone to reach its top, and too steep a roof to stand on if they did.
middle.push(...capped(block(13.5, 18, TOP, TOP + 17, -2.25, 2.25, 'stone', 'belltower')));
middle.push(unseen(-HALF - 8, HALF + 8, LID, LID + 1, -BASE_FRONT - BASE_DEPTH - 4, BASE_FRONT + BASE_DEPTH + 4));

export const ABBEY: MapDef = withProps({
  id: 'bellgarth',
  name: 'Bellgarth',
  pieces: withParts(mirrored(south, middle)),
  spawns: spawnRows(BASE_FRONT + 8.5),
  dummies: [],
  killY: -20,
  objective: {
    point: { pos: v3(0, TOP, 0), radius: 5.5 },
    tracks: bothWays([v3(0, TOP, -3.5), v3(0, TOP, -TOP_END), v3(0, MID, -26), v3(0, MID, -MID_END), v3(0, LOW, -44), v3(0, LOW, -48)]),
    holds: [
      { pos: v3(0, TOP, 0), radius: 5.5 },
      { pos: v3(0, MID, 29), radius: 5 },
      { pos: v3(0, MID, -29), radius: 5 },
    ],
    // The stairs at either edge of the hill.
    flanks: bothSides([v3(-17, MID, 23), v3(16.5, MID, 23)]),
  },
  // A draught at each edge of the middle terrace, between the stair up from the foot and the stair on up to the top.
  draughts: bothSides([v3(-18, MID, 27.5), v3(18.2, MID, 28)]).flat(),
}, mirroredProps(southProps));
