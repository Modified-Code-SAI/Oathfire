// Hewnhollow: a stone quarry cut deep into the land.
//
// The quarrymen cut two long pits side by side and left a ridge of the land standing between them, its turf
// still on top: the old road runs along it, and the shrine burns where it broadens into a court in the middle.
// Under the court they drove a gallery from one pit to the other to bring the stone out, and cut a shaft down
// into it either side of the shrine to light it, which a hero can drop through. The ridge stands four and a
// half metres over the pits' floors. The way up from the west pit is a stair cut in the ridge's face, up to the
// court; from the east pit a crane's rope up onto the ridge, and a timber stair on cribbing up to the court. At
// each pit's far end a haul road climbs to the land in front of a team's gate. Along the west pit's outer face
// the quarrymen left a terrace a step up from the floor; in the east pit a timber stage stands against the face
// where they were still cutting.
//
// Written for the south half; the north half is its mirror image (see `kit.ts`).

import { type Lift, type MapDef, type Piece, type PropSpot, cylinder } from '../map';
import { v3 } from '../vec';
import { type GatehouseShape, LID, block, bothLifts, bothSides, bothWays, cheeks, eased, gateDressing, gatehouse, gateWards, hoistPosts, house, mirrored, slope, spawnRows, underSlope, unseen } from './kit';
import { mirroredProps, withProps } from './props';
import { acrossEnds, bothEnds, type Place } from '../places';
import { withParts } from './shapes';

/** The land: the ridge, the shrine's court, and the ground before each gate. */
const RIM = 0;
/** The floor of the pits. */
const FLOOR = -4.5;
const DEEP = FLOOR - 3;
/** The terrace along the west pit's face and the timber stage in the east pit: a hero can pull up onto either. */
const BENCH = FLOOR + 2;

const HALF = 24; // Half the map's width.
const RIDGE = 5; // Half the ridge's width.
const COURT_X = 10; // Half the shrine court's width.
const COURT_Z = 11; // Half its length.
/** Half the width of the gallery under the court. */
const GALLERY = 2;
/** How far below the court the gallery's roof comes down. */
const ROOF = 1.5;
/** The shafts down into the gallery, either side of the shrine, as their near and far edges. */
const SHAFT = [6.5, 8.5] as const;
/** Where each pit's haul road starts to climb, and where it comes out on the land. */
const HAUL_FOOT = 24;
const PIT_END = 34;
const BASE_FRONT = 48;
const BASE_DEPTH = 13;

// Ramps and stairs have their long edges halfway between whole metres, where the bots' walking grid does
// not run: a bot whose path ran along the very edge of one would slip off the side and stand under it.

const south: Piece[] = [];
const middle: Piece[] = [];
/** The modelled props, written for the south half like the pieces. */
const southProps: PropSpot[] = [];

/** Rock as the quarrymen left it: cut faces, and on top either the land's own turf or a bare cut floor. */
const cut = (x1: number, x2: number, y1: number, y2: number, z1: number, z2: number): Piece => block(x1, x2, y1, y2, z1, z2, 'stone', 'cut');
/** Blocks of dressed stone waiting to be hauled away, stacked where they were left. */
const hewn = (x1: number, x2: number, y1: number, y2: number, z1: number, z2: number): Piece => block(x1, x2, y1, y2, z1, z2, 'stone', 'hewn');

// ------------------------------------------------------------------------ the ground
// The pits' floor runs the whole width, under the ridge and the walls; the land before the gate is turf.
south.push(cut(-HALF - 1.5, HALF + 1.5, DEEP, FLOOR, 0, PIT_END));
south.push(block(-HALF - 1.5, HALF + 1.5, DEEP, RIM, PIT_END, BASE_FRONT + BASE_DEPTH + 1.5, 'grass', 'earth'));
// The quarry's outer faces, the map's long sides, and nothing to climb past above them.
for (const sx of [-1, 1]) {
  south.push(cut(Math.min(sx * HALF, sx * (HALF + 1.5)), Math.max(sx * HALF, sx * (HALF + 1.5)), FLOOR, RIM, 0, PIT_END));
  south.push(unseen(Math.min(sx * HALF, sx * (HALF + 1.5)), Math.max(sx * HALF, sx * (HALF + 1.5)), RIM, LID, 0, BASE_FRONT));
}

// ------------------------------------------------------------------- the ridge and the court
south.push(cut(-RIDGE, RIDGE, FLOOR, RIM, COURT_Z, PIT_END));
south.push(cut(-COURT_X, COURT_X, FLOOR, RIM, GALLERY, COURT_Z));
// A low wall of blocks along the court's edge over each pit, a little cover for whoever holds the shrine. On
// the east it leaves room for the timber stair to come up.
south.push(hewn(-COURT_X, -COURT_X + 0.9, RIM, RIM + 1.1, 4.5, 9));
south.push(hewn(COURT_X - 0.9, COURT_X, RIM, RIM + 1.1, 9.4, COURT_Z));
// Blocks waiting on the ridge, either side of the road and clear of the cart.
south.push(hewn(-RIDGE, -2.7, RIM, RIM + 1.3, 16.5, 18.7));
south.push(hewn(-RIDGE + 0.15, -3.4, RIM + 1.3, RIM + 2.3, 16.8, 18.2));
south.push(hewn(2.7, RIDGE, RIM, RIM + 1.5, 25.5, 27.5));
south.push(hewn(-RIDGE, -3.1, RIM, RIM + 1.1, 30.5, 32));

// ------------------------------------------------------------------------ the west pit
// The stair cut in the ridge's face, from the pit's floor up to the court's corner, with a low wall on its open side.
const westStair = slope(-6.75, FLOOR, 20, -6.75, RIM, COURT_Z, 3.5);
south.push(westStair, ...underSlope(westStair, FLOOR, 'stone', 'cut', 9), ...cheeks(westStair, FLOOR, [-1], 'cut'));
// The terrace along the outer face, and the steps down off its end into the dip in the middle of the pit.
south.push(cut(-HALF, -HALF + 4.5, FLOOR, BENCH, 4, HAUL_FOOT));
const terraceSteps = slope(-HALF + 2.25, FLOOR, 0, -HALF + 2.25, BENCH, 4, 4.5);
south.push(terraceSteps, ...underSlope(terraceSteps, FLOOR, 'stone', 'cut', 4));
// Blocks on the floor, as cover across it.
south.push(hewn(-15.5, -13, FLOOR, FLOOR + 1.4, 8, 10));
south.push(hewn(-12.5, -10.5, FLOOR, FLOOR + 1.1, 15.5, 17.5));
south.push(hewn(-18, -15.6, FLOOR, FLOOR + 1.6, 19.5, 21.5));

// ------------------------------------------------------------------------ the east pit
// The timber stair up to the court. Its lower half stands on cribbing, which stands a little higher either side
// as a kerb; its upper half, high enough to walk under, on posts.
const timberStair = slope(19, FLOOR, 7, COURT_X, RIM, 7, 3, 'wood');
/** Where the stair is high enough over the floor to walk under. */
const OPEN = 14;
const cribbed = slope(19, FLOOR, 7, OPEN, FLOOR + (4.5 * (19 - OPEN)) / 9, 7, 3, 'wood');
south.push(timberStair, ...underSlope(cribbed, FLOOR, 'wood', 'crib', 5), ...cheeks(cribbed, FLOOR, [-1, 1], 'crib'));
/** The underside of the stair over a point of the floor. */
const under = (x: number): number => FLOOR + (4.5 * (19 - x)) / 9 - 0.42;
for (const x of [10.3, 12.15]) for (const z of [5.68, 8.32]) south.push(cylinder(v3(x, (FLOOR + under(x)) / 2, z), (under(x) - FLOOR) / 2, 0.13, 'wood', 'post'));
// The stage against the outer face, on cribbing, and the steps up onto it from the floor.
south.push(block(HALF - 3.5, HALF, FLOOR, BENCH, 9, 18, 'wood', 'crib'));
const stageSteps = slope(HALF - 1.75, FLOOR, 22, HALF - 1.75, BENCH, 18, 3.5, 'wood');
south.push(stageSteps, ...underSlope(stageSteps, FLOOR, 'wood', 'crib', 4), ...cheeks(stageSteps, FLOOR, [-1], 'crib'));
// The crane on the ridge's edge, its rope down into the pit.
const LIFTS: Lift[] = [{ foot: v3(6.9, FLOOR, 19.5), head: v3(3.6, RIM, 19.5), arm: v3(4.2, RIM + 3.2, 21.2), post: true }];
south.push(...hoistPosts(LIFTS));
south.push(hewn(13, 15.5, FLOOR, FLOOR + 1.3, 12.5, 14.5));
south.push(hewn(9.5, 11.5, FLOOR, FLOOR + 1.6, 22, 23.8));

// ------------------------------------------------------------------------ the haul roads
// Each pit's floor climbs at its far end to the land before the gate, as wide as the pit.
for (const sx of [-1, 1]) {
  const road = slope(sx * (HALF + RIDGE) / 2, FLOOR, HAUL_FOOT, sx * (HALF + RIDGE) / 2, RIM, PIT_END, HALF - RIDGE);
  south.push(road, ...underSlope(road, FLOOR, 'stone', 'cut', 8));
}

// ------------------------------------------------------------------- the land before the gate
// The masons' lodge on the west, where the stone was dressed; blocks stacked ready on the east.
south.push(house(-21, -13.5, 38, 43.5, 3.6, RIM));
south.push(hewn(13, 15.8, RIM, RIM + 1.4, 38.5, 40.5));
south.push(hewn(16.4, 19.2, RIM, RIM + 2.2, 38.5, 41));
southProps.push({ kind: 'market_stall', x: 19.5, z: 44.6, yaw: -Math.PI / 2, y: RIM });
// Low walls of blocks before the gate.
south.push(hewn(-8.6, -5.6, RIM, RIM + 1.1, 44.5, 45.3));
south.push(hewn(6, 9, RIM, RIM + 1.1, 44.5, 45.3));
// A stack two blocks high out from each side door. Nothing else on the way across the quarry stands in the
// line from a side door to the one facing it at the far end, and a team at its gate would see the other at theirs.
for (const sx of [-1, 1]) {
  south.push(hewn(Math.min(sx * 8.8, sx * 11.2), Math.max(sx * 8.8, sx * 11.2), RIM, RIM + 1.1, 40.5, 42.5));
  south.push(hewn(Math.min(sx * 9.1, sx * 11), Math.max(sx * 9.1, sx * 11), RIM + 1.1, RIM + 2.1, 40.8, 42.2));
}

// --------------------------------------------------------------------- a team's gate
/** The team's gatehouse at this end, and (mirrored) the other team's. */
const GATE: GatehouseShape = { front: BASE_FRONT, depth: BASE_DEPTH, halfWidth: HALF, floor: RIM, style: 'gatewall', wallTop: 5.5 };
south.push(...gatehouse(GATE));
const dressing = gateDressing(GATE, 'quarry');
south.push(...dressing.pieces);
southProps.push(...dressing.props);

// --------------------------------------------------------------------- in the middle
// The gallery's roof under the court, open where the shafts come down.
middle.push(cut(-COURT_X, COURT_X, RIM - ROOF, RIM, -GALLERY, -1));
middle.push(cut(-COURT_X, COURT_X, RIM - ROOF, RIM, 1, GALLERY));
middle.push(cut(-COURT_X, -SHAFT[1], RIM - ROOF, RIM, -1, 1));
middle.push(cut(-SHAFT[0], SHAFT[0], RIM - ROOF, RIM, -1, 1));
middle.push(cut(SHAFT[1], COURT_X, RIM - ROOF, RIM, -1, 1));
middle.push(cylinder(v3(0, RIM + 0.75, 0), 0.75, 1.3, 'stone', 'shrine'));
middle.push(unseen(-HALF - 6, HALF + 6, LID, LID + 1, -BASE_FRONT - BASE_DEPTH - 4, BASE_FRONT + BASE_DEPTH + 4));

// --------------------------------------------------------------------- what it is called
/** The places players call by name. Under the court first, then the terrace and stage over the pits' floors. */
const PLACES: Place[] = [
  ...acrossEnds([
    { name: 'Gallery', x: [-COURT_X, COURT_X], z: [0, GALLERY + 0.5], y: [FLOOR - 1, RIM - 1] },
    { name: 'Shrine Court', x: [-COURT_X, COURT_X], z: [0, COURT_Z], y: [RIM - 1, RIM + 12] },
  ]),
  ...bothEnds([
    { name: 'Terrace', x: [-HALF, -HALF + 4.5], z: [4, HAUL_FOOT], y: [BENCH - 0.5, BENCH + 3] },
    { name: 'Stage', x: [HALF - 3.5, HALF], z: [9, 18], y: [BENCH - 0.5, BENCH + 3] },
  ]),
  ...acrossEnds([
    { name: 'Terrace Pit', x: [-HALF, -RIDGE], z: [0, HAUL_FOOT], y: [FLOOR - 1, RIM - 1] },
    { name: 'Crane Pit', x: [RIDGE, HALF], z: [0, HAUL_FOOT], y: [FLOOR - 1, RIM - 1] },
  ]),
  ...bothEnds([
    { name: 'Ridge', x: [-RIDGE, RIDGE], z: [COURT_Z, PIT_END] },
    { name: 'Lodge Road', x: [-HALF, -RIDGE], z: [HAUL_FOOT, PIT_END] },
    { name: 'Yard Road', x: [RIDGE, HALF], z: [HAUL_FOOT, PIT_END] },
    { name: "Masons' Lodge", x: [-HALF, 0], z: [PIT_END, BASE_FRONT] },
    { name: 'Stone Yard', x: [0, HALF], z: [PIT_END, BASE_FRONT] },
    { name: 'Gate', x: [-HALF, HALF], z: [BASE_FRONT, BASE_FRONT + BASE_DEPTH + 2] },
  ]),
];

/** The cart's road on the south half, from the shrine along the ridge and across the land to the team's gate. */
const ROAD = eased([v3(0, RIM, 3.5), v3(0, RIM, 46)], 1.4);

export const QUARRY: MapDef = withProps({
  id: 'hewnhollow',
  name: 'Hewnhollow',
  pieces: withParts(mirrored(south, middle)),
  wards: gateWards(GATE),
  spawns: spawnRows(BASE_FRONT + 8.5),
  dummies: [],
  killY: -20,
  objective: {
    point: { pos: v3(0, RIM, 0), radius: 6 },
    tracks: bothWays(ROAD.map((p) => v3(p.x, p.y, -p.z))),
    holds: [
      { pos: v3(0, RIM, 0), radius: 6 },
      // Where the ridge meets the land before the gate, between the haul roads' heads.
      { pos: v3(0, RIM, 31), radius: 5 },
      { pos: v3(0, RIM, -31), radius: 5 },
    ],
    // Down each pit.
    flanks: bothSides([v3(-15, FLOOR, 14), v3(15, FLOOR, 17)]),
  },
  // A draught on the west pit's terrace, and one by the crane in the east pit.
  draughts: bothSides([v3(-22, BENCH, 13), v3(12.5, FLOOR, 20)]).flat(),
  lifts: bothLifts(LIFTS),
  places: PLACES,
}, mirroredProps(southProps));
