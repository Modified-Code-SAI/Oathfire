// Bellgarth: an abbey on top of a vine hill.
//
// The shrine stands in the cloister's open court on the hilltop, with a covered walk all round it and a
// walk on the roof above that. The cart road leaves the cloister by its gate and winds down the hill to a
// team's gate at the bottom, in stages: out through the cloister gate, east across the forecourt and down
// a causeway onto the middle terrace, west across the press house yard, under an arch and down to the foot,
// and back east to the gate. The cart is pushed downhill, and the defenders climb to meet it.
//
// Three ways lead up the hill on each half. West, the stairs at the hill's edge, the press house and the
// great hall: close quarters under roofs, and a stair in the hall up to the cloister's roof. In the middle,
// the road. East, a lane between the vines and the hill's edge, the open walk past the bell tower and a
// stair up to a gallery round the tower, which looks across at the roof walk.
//
// Written for the south half; the north half is its mirror image (see `kit.ts`).

import { type Lift, type MapDef, type Piece, type PropSpot, cylinder } from '../map';
import { v3 } from '../vec';
import { type GatehouseShape, LID, block, bothLifts, bothSides, bothWays, capped, cheeks, eased, gateDressing, gatehouse, gateWards, mirrored, slope, spawnRows, underSlope, unseen } from './kit';
import { mirroredProps, withProps } from './props';
import { acrossEnds, bothEnds, type Place } from '../places';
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
/** The walk on the cloister's roof: the top of the roof over the covered walk. */
const WALK = ROOF + 0.4;
const HALL_TOP = TOP + 8; // The top of the great hall's walls.
const HALL_END = 12.8; // Where the hall ends, each side of the middle.
/** The gallery round the bell tower: a little above the roof walk, and out of reach from it. */
const GALLERY = TOP + 4.6;

/**
 * The cart road's two slopes: the causeway from the forecourt down to the middle terrace, east of the
 * middle, and the slope from the terrace down to the foot, west of it. Each is `x` across the middle of its
 * width and runs from `z1` (its top) to `z2`.
 */
const CAUSEWAY = { x: 3, width: 5, z1: 15.6, z2: 24.4 } as const;
const DESCENT = { x: -3, width: 5, z1: MID_END, z2: 41 } as const;
/** The press house on the middle terrace, west of the yard where the road crosses. */
const PRESS = { x1: -15, x2: -8.5, z1: 22.5, z2: 29.5, top: MID + 3.4, wall: 0.6 } as const;

/**
 * How many steps of solid fill go under each slope and stair. Fine enough that the side of a slope is solid
 * from the ground up wherever it stands higher than a hero steps without thinking: with fewer, the slab of a
 * slope stands proud of the fill near its foot, and a bot walking beside it tries to step up onto it there.
 */
const FILL = 9;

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
// Out of the cloister gate the road swings east across the forecourt onto a tongue of the hilltop, the head of
// the causeway. Narrow, and in full view of the terrace below, it is the first place to hold a cart.
const C = CAUSEWAY;
south.push(block(C.x - C.width / 2, C.x + C.width / 2, DEEP, TOP, TOP_END, C.z1, 'grass', 'earth'));
// Slopes are given from their foot, so the solid fill under them (`underSlope`) steps up with them.
const causeway = slope(C.x, MID, C.z2, C.x, TOP, C.z1, C.width);
south.push(causeway, ...underSlope(causeway, MID, 'stone', 'slab', FILL));
// Across the press house yard and under an arch at the head of the slope down to the foot: the second.
const D = DESCENT;
const descent = slope(D.x, LOW, D.z2, D.x, MID, D.z1, D.width);
south.push(descent, ...underSlope(descent, LOW, 'stone', 'slab', FILL));
// Walled along its sides as it climbs, past its first metre: near its foot it was low enough that bots beside it
// tried to step onto it from the side, and stood there stuck.
south.push(...cheeks(descent, LOW));
south.push(block(D.x - 4.6, D.x - 3.4, MID, MID + 4, 30.4, 31.6, 'stone', 'pillar'));
south.push(block(D.x + 3.4, D.x + 4.6, MID, MID + 4, 30.4, 31.6, 'stone', 'pillar'));
south.push(block(D.x - 4.9, D.x + 4.9, MID + 4, MID + 4.9, 30.3, 31.7, 'stone', 'lintel'));

// ----------------------------------------------------------------- the stairs at the edges
// Their edges stand halfway between the bots' grid lines (a metre apart), so no line of the grid runs along
// an edge, where a bot walking it would slip off the side and stand under it.
for (const x of [-17, 16]) {
  const a = slope(x, MID, 22, x, TOP, TOP_END, 3);
  const b = slope(x, LOW, 40, x, MID, MID_END, 3);
  south.push(a, ...underSlope(a, MID, 'stone', 'slab', FILL), b, ...underSlope(b, LOW, 'stone', 'slab', FILL));
  // Both stand out from the ground with their sides open, and bots beside their feet stood stuck there.
  south.push(...cheeks(a, MID), ...cheeks(b, LOW));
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
// Its roof, flat, and walked: from it the whole court can be seen, over the merlons' heads.
south.push(block(-CLOISTER - WALL, CLOISTER + WALL, ROOF, WALK, GARTH, CLOISTER + WALL, 'stone', 'arcade'));
south.push(block(GARTH, CLOISTER + WALL, ROOF, WALK, 0, GARTH, 'stone', 'arcade'));
south.push(block(-CLOISTER - WALL, -GARTH, ROOF, WALK, 0, GARTH, 'stone', 'arcade'));
// Up to it from outside, against the east wall: a stair from the forecourt to a landing level with the roof,
// where a gap between the merlons lets onto it.
const eastStair = slope(11.7, TOP, 13.4, 11.7, WALK, 7.6, 1.8);
south.push(eastStair, ...underSlope(eastStair, TOP, 'stone', 'slab', FILL));
south.push(block(CLOISTER + WALL, 12.6, TOP, WALK, 6.4, 7.6, 'stone', 'slab'));
// Two stone knights keep the cloister's gate, either side of it, where the road comes up onto the hilltop.
southProps.push({ kind: 'statue_knight', x: -3.75, z: 11.5, yaw: 0, y: TOP });
southProps.push({ kind: 'statue_knight', x: 3.75, z: 11.5, yaw: 0, y: TOP });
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
// A stair up the west wall to a gallery across the hall, which comes out on the cloister's roof over the
// door between them: the way up to the roof from inside.
const hallStair = slope(-19.1, TOP, 11.4, -19.1, WALK, 5.6, 1.8);
south.push(hallStair, ...underSlope(hallStair, TOP, 'stone', 'slab', FILL));
south.push(block(-HALF, -CLOISTER - WALL, WALK - 0.4, WALK, 3.8, 5.6, 'wood', 'deck'));
south.push(block(-HALF, -CLOISTER - WALL, WALK, WALK + 1, 3.8, 3.95, 'wood', 'rail'));
south.push(block(-18.2, -CLOISTER - WALL, WALK, WALK + 1, 5.45, 5.6, 'wood', 'rail'));

// ------------------------------------------------------------------- the middle terrace
// The press house, west of the yard: a room to fight through, with a door on the yard and a door on the
// stairs at the hill's edge, and a window over the hill each way.
const P = PRESS;
const window = (x1: number, x2: number, z1: number, z2: number, from: number, to: number, alongZ: boolean, sill: number, head: number): Piece[] => {
  const [a, b] = alongZ ? [z1, z2] : [x1, x2];
  const span = (lo: number, hi: number, y1: number, y2: number): Piece => (alongZ ? block(x1, x2, y1, y2, lo, hi, 'stone', 'archside') : block(lo, hi, y1, y2, z1, z2, 'stone', 'archside'));
  return [span(a, from, MID, P.top), span(to, b, MID, P.top), span(from, to, MID, sill), span(from, to, head, P.top)];
};
south.push(...window(P.x1, P.x2, P.z1, P.z1 + P.wall, -12.6, -10.9, false, MID + 1.0, MID + 2.3));
south.push(...window(P.x1, P.x2, P.z2 - P.wall, P.z2, -12.6, -10.9, false, MID + 1.0, MID + 2.3));
south.push(...window(P.x1, P.x1 + P.wall, P.z1 + P.wall, P.z2 - P.wall, 25.6, 27.6, true, MID, MID + 2.6));
south.push(...window(P.x2 - P.wall, P.x2, P.z1 + P.wall, P.z2 - P.wall, 24.2, 26.2, true, MID, MID + 2.6));
south.push(block(P.x1, P.x2, P.top, P.top + 0.4, P.z1, P.z2, 'stone', 'roof'));
// The wine press in the middle, and its barrels.
south.push(block(-12.6, -10.9, MID, MID + 1.3, 26.4, 27.9, 'wood', 'crate'));
south.push(cylinder(v3(-13.7, MID + 0.6, 23.9), 0.6, 0.48, 'wood', 'barrel'));
south.push(cylinder(v3(-9.9, MID + 0.6, 28.1), 0.6, 0.48, 'wood', 'barrel'));
// Under the hill north of the press house: the grapes come in by cart, and the abbey's well.
southProps.push({ kind: 'hay_cart', x: -5, z: 18.2, yaw: 0.35, y: MID });
southProps.push({ kind: 'well', x: -10.5, z: 18.4, yaw: 0.6, y: MID });
// Three barrels stood against the foot of the hill, close enough that nobody fits behind them: a gap there just
// wider than a body held heroes who dropped into it.
south.push(cylinder(v3(-13.4, MID + 0.6, 14.52), 0.6, 0.48, 'wood', 'barrel'));
south.push(cylinder(v3(-12.4, MID + 0.6, 14.52), 0.6, 0.48, 'wood', 'barrel'));
south.push(cylinder(v3(-12.9, MID + 0.6, 15.38), 0.6, 0.48, 'wood', 'barrel'));
// Two rows of vines east of the causeway, running down the hill, with a gap across them halfway. Between the
// last row and the hill's edge is the east lane, from the stair up from the foot to the stair up to the top.
for (const x of [8.5, 11.5]) {
  for (const [z1, z2] of [[15.4, 21], [23, 30.6]] as const) south.push(block(x - 0.4, x + 0.4, MID, MID + 1.5, z1, z2, 'grass', 'hedge'));
}

// ---------------------------------------------------------------- the foot of the hill
south.push(cylinder(v3(-9, LOW + 2.2, 41), 2.2, 0.55, 'wood', 'tree'));
south.push(cylinder(v3(9.5, LOW + 2.2, 38), 2.2, 0.55, 'wood', 'tree'));
// A hay cart on the west side, the farm's well on the east, and the abbey's wine barrels waiting by the
// terrace wall give a team coming out of its gate somewhere to fight from.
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
/** The team's gatehouse at this end, and (mirrored) the other team's. */
const GATE: GatehouseShape = { front: BASE_FRONT, depth: BASE_DEPTH, halfWidth: HALF + 4, floor: LOW, style: 'gatewall' };
south.push(...gatehouse(GATE));
// Racks and goods in the court, where the team starts and comes back to mend.
const dressing = gateDressing(GATE, 'abbey');
south.push(...dressing.pieces);
southProps.push(...dressing.props);

// ------------------------------------------------------------------------ the bell tower
// A stair up the tower's east side, against the hill's edge, to a gallery of boards round it. From the
// gallery's west side the roof walk is close enough to shoot across and too high to climb up from.
const towerStair = slope(18.8, TOP, 11.4, 18.8, GALLERY, 3.55, 1.4);
south.push(towerStair, ...underSlope(towerStair, TOP, 'stone', 'slab', FILL));
middle.push(block(12.2, HALF - 0.5, GALLERY - 0.3, GALLERY, 2.25, 3.55, 'wood', 'deck'));
middle.push(block(12.2, HALF - 0.5, GALLERY - 0.3, GALLERY, -3.55, -2.25, 'wood', 'deck'));
middle.push(block(12.2, 13.5, GALLERY - 0.3, GALLERY, -2.25, 2.25, 'wood', 'deck'));
middle.push(block(18, HALF - 0.5, GALLERY - 0.3, GALLERY, -2.25, 2.25, 'wood', 'deck'));
middle.push(block(12.2, 12.4, GALLERY, GALLERY + 1, -2.25, 2.25, 'wood', 'rail'));
for (const z of [-3.3, 3.3]) middle.push(cylinder(v3(12.45, (TOP + GALLERY - 0.3) / 2, z), (GALLERY - 0.3 - TOP) / 2, 0.2, 'wood', 'post'));
// A beam out of the tower's face over each side's gallery, its rope down to the hilltop: the quick way up.
const LIFTS: Lift[] = [{ foot: v3(15, TOP, 4.6), head: v3(15, GALLERY, 2.9), arm: v3(15, GALLERY + 3, 2.25) }];

// --------------------------------------------------------------------- in the middle
// The shrine in the court, the hall's long west wall, the pillars on the middle line, and the bell tower.
middle.push(cylinder(v3(0, TOP + 0.75, 0), 0.75, 1.3, 'stone', 'shrine'));
middle.push(block(-HALF - 0.8, -HALF, TOP, HALL_TOP, -12.8, 12.8, 'stone', 'wall'));
middle.push(block(GARTH - 0.35, GARTH + 0.35, TOP, ROOF, -0.35, 0.35, 'stone', 'pillar'));
middle.push(block(-GARTH - 0.35, -GARTH + 0.35, TOP, ROOF, -0.35, 0.35, 'stone', 'pillar'));
// Far too tall for anyone to reach its top, and too steep a roof to stand on if they did.
middle.push(...capped(block(13.5, 18, TOP, TOP + 17, -2.25, 2.25, 'stone', 'belltower')));
middle.push(unseen(-HALF - 8, HALF + 8, LID, LID + 1, -BASE_FRONT - BASE_DEPTH - 4, BASE_FRONT + BASE_DEPTH + 4));

/**
 * The cart's road for the team whose gate is in the north: out of the cloister gate, east to the causeway and
 * down it, west across the yard and under the arch, down to the foot, and back east to the gate.
 */
const ROAD = eased(
  [
    v3(0, TOP, 3.5),
    v3(0, TOP, 11),
    v3(C.x, TOP, TOP_END),
    v3(C.x, TOP, C.z1),
    v3(C.x, MID, C.z2),
    v3(D.x, MID, 30),
    v3(D.x, MID, D.z1),
    v3(D.x, LOW, D.z2),
    v3(0, LOW, 44.5),
    v3(0, LOW, 48),
  ],
  1.4,
).map((p) => v3(p.x, p.y, -p.z));

// --------------------------------------------------------------------- what it is called
/** The places players call by name. The high ones first: the cloister's roof walk and the bell tower's gallery. */
const PLACES: Place[] = [
  ...acrossEnds([
    { name: 'Roof Walk', x: [-CLOISTER - 1, CLOISTER + 1], z: [0, CLOISTER + 1], y: [ROOF - 0.5, ROOF + 4] },
    { name: 'Tower Gallery', x: [12, HALF], z: [0, 4], y: [GALLERY - 1, GALLERY + 4] },
    { name: 'Great Hall', x: [-HALF, -CLOISTER], z: [0, TOP_END] },
    { name: 'Bell Tower', x: [CLOISTER, HALF], z: [0, TOP_END] },
    { name: 'Cloister', x: [-CLOISTER, CLOISTER], z: [0, CLOISTER] },
  ]),
  ...bothEnds([
    { name: 'Cloister Gate', x: [-CLOISTER, CLOISTER], z: [CLOISTER, TOP_END] },
    { name: 'Press House', x: [PRESS.x1, PRESS.x2], z: [PRESS.z1, PRESS.z2] },
    { name: 'Vineyard', x: [CAUSEWAY.x + CAUSEWAY.width / 2, HALF], z: [TOP_END, MID_END] },
    { name: 'Press Yard', x: [-HALF, CAUSEWAY.x + CAUSEWAY.width / 2], z: [TOP_END, MID_END] },
    { name: 'Hillfoot', x: [-HALF - 4, HALF + 4], z: [MID_END, BASE_FRONT] },
    { name: 'Gate', x: [-HALF - 4, HALF + 4], z: [BASE_FRONT, BASE_FRONT + BASE_DEPTH + 2] },
  ]),
];

export const ABBEY: MapDef = withProps({
  id: 'bellgarth',
  name: 'Bellgarth',
  pieces: withParts(mirrored(south, middle)),
  wards: gateWards(GATE),
  spawns: spawnRows(BASE_FRONT + 8.5),
  dummies: [],
  killY: -20,
  objective: {
    point: { pos: v3(0, TOP, 0), radius: 5.5 },
    tracks: bothWays(ROAD),
    holds: [
      { pos: v3(0, TOP, 0), radius: 5.5 },
      // In the press house yard, where the road crosses the terrace between the causeway and the arch.
      { pos: v3(-1.5, MID, 27.5), radius: 4.5 },
      { pos: v3(-1.5, MID, -27.5), radius: 4.5 },
    ],
    // Through the press house in the west, and up the lane between the vines and the hill's edge in the east.
    flanks: bothSides([v3(-11.75, MID, 24.6), v3(16, MID, 26)]),
  },
  // A draught at each edge of the middle terrace, between the stair up from the foot and the stair on up to the top.
  draughts: bothSides([v3(-18, MID, 27.5), v3(18.2, MID, 28)]).flat(),
  lifts: bothLifts(LIFTS),
  places: PLACES,
}, mirroredProps(southProps));
