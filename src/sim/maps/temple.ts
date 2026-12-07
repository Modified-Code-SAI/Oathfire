// Fanewood: an old temple in a beech wood.
//
// The shrine burns in the roofless hall of a temple that fell long ago, on its stone platform among
// broken columns, with what is left of the hall's walls round it. The platform stands above head height:
// taking the shrine means climbing to it, by the procession's ramp at each end or the stair at each of the
// hall's side doors. The cart road is the old way of the procession, down the ramp, across the forecourt
// and out through the precinct's gate, which stands off the line of the hall, so the way jogs west through
// the gate and back again. The precinct's wall crosses the map halfway to each team's gate, broken in
// places. On the west its line runs into the stump of the priests' tower, with a lookout on top over the
// gate; on the east into a great rock of the wood, which a column that fell against it leads up onto.
// Past the wall, the ruins of the priests' house stand to the west and the wood to the east: beeches,
// fallen trunks and mossy rocks, and no way through it that can be watched from end to end.
//
// Written for the south half; the north half is its mirror image (see `kit.ts`).

import { type Lift, type MapDef, type Piece, type PropSpot, cylinder } from '../map';
import { v3 } from '../vec';
import { type GatehouseShape, LID, block, bothLifts, bothSides, bothWays, cheeks, eased, gateDressing, gatehouse, gateWards, hoistPosts, mirrored, slope, spawnRows, underSlope, unseen } from './kit';
import { mirroredProps, withProps } from './props';
import { acrossEnds, bothEnds, type Place } from '../places';
import { withParts } from './shapes';

const GROUND = 0;
const DEEP = -3;
/** The temple's platform: above what a hero can pull themselves up onto from a jump. */
const PLATFORM = 2.6;
/** The top of the tower's stump. */
const LOOKOUT = 4;
/** The top of the great rock in the wood. */
const CRAG = 3.6;

const HALF = 24; // Half the map's width.
const TEMPLE_X = 10; // Half the platform's width.
const TEMPLE_Z = 11; // Half its length.
/** Where the procession's ramp comes down to the forecourt. */
const RAMP_FOOT = 18.5;
const PRECINCT = 25; // The middle of the precinct wall.
/** The middle of the precinct's gate, off the line of the hall. */
const GATE_X = -3.5;
const BASE_FRONT = 48;
const BASE_DEPTH = 13;
/** Steps under each long ramp, so its slab never stands proud of what is under it. */
const FILL = 9;

// Ramps and stairs have their long edges halfway between whole metres, where the bots' walking grid does
// not run: a bot whose path ran along the very edge of one would slip off the side and stand under it.

const south: Piece[] = [];
const middle: Piece[] = [];
/** The modelled statues and the well, written for the south half like the pieces. */
const southProps: PropSpot[] = [];

/** A column standing on ground of height `floor`, `tall` high: whole, or broken off. */
const column = (x: number, z: number, floor: number, tall: number, radius = 0.5): Piece => cylinder(v3(x, floor + tall / 2, z), tall / 2, radius, 'stone', 'column');
/** A tree of the wood. Its trunk is what is solid; the crown is high overhead. */
const tree = (x: number, z: number): Piece => cylinder(v3(x, GROUND + 2.2, z), 2.2, 0.55, 'wood', 'tree');
/** What is left of a wall: west to east, north to south, as tall as it still stands. */
const ruin = (x1: number, x2: number, z1: number, z2: number, tall: number, floor = GROUND): Piece => block(x1, x2, floor, floor + tall, z1, z2, 'stone', 'ruin');
/** A ramp from its foot, with steps of solid stone under it. */
const stair = (fromX: number, fromZ: number, toX: number, toY: number, toZ: number, width: number, steps = FILL): Piece[] => {
  const piece = slope(fromX, GROUND, fromZ, toX, toY, toZ, width);
  return [piece, ...underSlope(piece, GROUND, 'stone', 'slab', steps)];
};

// ------------------------------------------------------------------------ the ground
south.push(block(-HALF - 1.5, HALF + 1.5, DEEP, GROUND, 0, BASE_FRONT + BASE_DEPTH + 1.5, 'grass', 'earth'));
// The map's long sides: the precinct's outer wall, low enough to stand on, and nothing to climb past beyond it.
for (const sx of [-1, 1]) {
  south.push(ruin(Math.min(sx * HALF, sx * (HALF + 0.8)), Math.max(sx * HALF, sx * (HALF + 0.8)), 0, BASE_FRONT, 1.8));
  south.push(unseen(sx * (HALF + 0.8), sx * (HALF + 1.8), GROUND, LID, 0, BASE_FRONT));
}

// ------------------------------------------------------------------------ the temple
// The hall's long walls stand on the platform's edges, high in some places and fallen to the knee in others,
// with a door each side. On the west the high stretch is across the middle; on the east the middle is open.
south.push(ruin(-TEMPLE_X, -TEMPLE_X + 0.8, 0, 3.6, 2.4, PLATFORM));
south.push(ruin(-TEMPLE_X, -TEMPLE_X + 0.8, 6.4, TEMPLE_Z, 1.2, PLATFORM));
south.push(ruin(TEMPLE_X - 0.8, TEMPLE_X, 1.5, 4.5, 1.2, PLATFORM));
south.push(ruin(TEMPLE_X - 0.8, TEMPLE_X, 7.5, TEMPLE_Z, 2.4, PLATFORM));
// A stair up to each door, as wide as the door, between low cheek walls that step up with it. The cheeks
// leave the first metre open, where the stair is low enough to step onto from the side.
for (const [foot, z] of [[-TEMPLE_X - 5.5, 5], [TEMPLE_X + 5.5, 6]] as const) {
  const top = Math.sign(foot) * TEMPLE_X;
  south.push(...stair(foot, z, top, PLATFORM, z, 3));
  const at = (x: number): number => (PLATFORM * (foot - x)) / (foot - top);
  for (const [a, b] of [[foot - Math.sign(foot), foot - Math.sign(foot) * 2.5], [foot - Math.sign(foot) * 2.5, foot - Math.sign(foot) * 4], [foot - Math.sign(foot) * 4, top]] as const) {
    const tall = at(b) + 0.6;
    for (const [z1, z2] of [[z - 1.9, z - 1.5], [z + 1.5, z + 1.9]] as const) south.push(ruin(Math.min(a, b), Math.max(a, b), z1, z2, tall));
  }
}
// The hall's end wall, open in the middle where the procession came in.
south.push(ruin(-TEMPLE_X, -5.5, TEMPLE_Z - 0.8, TEMPLE_Z, 2.0, PLATFORM));
south.push(ruin(5.5, TEMPLE_X - 0.8, TEMPLE_Z - 0.8, TEMPLE_Z, 1.2, PLATFORM));
// The procession's ramp down to the forecourt, which the cart takes, between low cheek walls like the stairs'.
const procession = slope(0, GROUND, RAMP_FOOT, 0, PLATFORM, TEMPLE_Z, 5);
south.push(procession, ...underSlope(procession, GROUND, 'stone', 'slab', FILL), ...cheeks(procession, GROUND, [-1, 1], 'ruin'));
// Two rows of columns down the hall. Two still stand to their full height; the others are broken off.
south.push(column(-6.5, 3, PLATFORM, 5));
south.push(column(6.5, 3, PLATFORM, 2.2));
south.push(column(-6.5, 8, PLATFORM, 1.4));
south.push(column(6.5, 8, PLATFORM, 5));

// ------------------------------------------------------------------------ the forecourt
// West: open lawn, a beech and a rock to cross it by. East: the edge of the wood.
south.push(tree(-16.5, 9));
south.push(block(-20.6, -18.8, GROUND, 1.3, 14.6, 16.2, 'stone', 'rock'));
south.push(tree(18, 8.5));
south.push(tree(15.2, 10.6));
south.push(tree(21, 13.5));
south.push(tree(14, 15.5));
south.push(block(16.6, 18.4, GROUND, 1.4, 16.4, 17.8, 'stone', 'rock'));
south.push(block(18.6, 20.2, GROUND, 1.2, 21.6, 23, 'stone', 'rock'));

// ------------------------------------------------------------------ the precinct wall
// From the west: a way through between the map's side and the tower's stump, the stump, the wall up to the
// gate, the gate, the wall standing to the east of it and then fallen low, the great rock, a gap into the
// wood, and the wall again to the map's side.
const WALL = [PRECINCT - 0.4, PRECINCT + 0.4] as const;
// The gate: two pillars and a lintel with a fire bowl at each end.
south.push(block(GATE_X - 3.4, GATE_X - 2.4, GROUND, 4.2, PRECINCT - 0.5, PRECINCT + 0.5, 'stone', 'pillar'));
south.push(block(GATE_X + 2.4, GATE_X + 3.4, GROUND, 4.2, PRECINCT - 0.5, PRECINCT + 0.5, 'stone', 'pillar'));
south.push(block(GATE_X - 3.6, GATE_X + 3.6, 4.2, 5, WALL[0], WALL[1], 'stone', 'lintel'));
for (const [x1, x2, tall] of [[-11.8, GATE_X - 3.4, 2.6], [GATE_X + 3.4, 6, 2.6], [6, 11, 1.3], [20.5, HALF, 2.6]] as const) {
  south.push(ruin(x1, x2, WALL[0], WALL[1], tall));
}
// The last stretch carries on over the map's side wall, at its own height, to where the map ends. It used to stop at
// the side wall's face, and the side wall is a body wide: a hero who came down on top of it there came to rest on
// the rim of this wall's end, held against the map's edge, and hung in the air half a metre over the side wall.
// It starts a little down inside the side wall, whose top is drawn as a ragged line of stones with gaps between.
south.push(ruin(HALF, HALF + 0.8, WALL[0], WALL[1], 1.2, 1.4));

// --------------------------------------------------------------- the priests' house, to the west
// The stump of their tower stands in the line of the precinct wall, with a lookout on top: a parapet on the
// far sides, open toward the hall, the forecourt and the gate.
const TOWER = { x1: -20, x2: -11.8, z1: WALL[0], z2: WALL[0] + 6 } as const;
south.push(block(TOWER.x1, TOWER.x2, GROUND, LOOKOUT, TOWER.z1, TOWER.z2, 'stone', 'platform'));
south.push(ruin(TOWER.x1, TOWER.x1 + 0.6, TOWER.z1, TOWER.z2, 1.2, LOOKOUT));
south.push(ruin(TOWER.x1 + 0.6, -15, TOWER.z1, TOWER.z1 + 0.6, 1.0, LOOKOUT));
south.push(ruin(TOWER.x2 - 0.6, TOWER.x2, TOWER.z1, TOWER.z1 + 3, 0.9, LOOKOUT));
// The stair up to it from the house's court, on the far side from the forecourt.
south.push(...stair(-12.5, TOWER.z2 + 8, -12.5, LOOKOUT, TOWER.z2, 2));
// A hoist on the lookout's open side, its rope down into the forecourt: the way up from inside the precinct.
const LIFTS: Lift[] = [{ foot: v3(-13.7, GROUND, 23.6), head: v3(-13.7, LOOKOUT, 26), arm: v3(-15.3, LOOKOUT + 3, 25.6), post: true }];
south.push(...hoistPosts(LIFTS));
// The house's walls, fallen to shoulder height, round a court with the old well in it.
south.push(ruin(-22, -15.5, 42, 42.8, 1.6));
south.push(ruin(-13, -8, 42, 42.8, 2.0));
south.push(ruin(-8.8, -8, 33.5, 39, 2.2));
southProps.push({ kind: 'well', x: -18.5, z: 36.5, yaw: 0.4, y: GROUND });
south.push(column(-21, 33.5, GROUND, 1.0, 0.55));

// --------------------------------------------------------------------- the wood, to the east
// A great rock in the line of the precinct wall, its top as high as the tower's lookout across the way. A
// column from the hall fell against it from the wood side and is the easy way up; from the forecourt, and
// from the wood, a hero can pull up onto a boulder at its foot and from there onto the top.
south.push(block(11, 17, GROUND, CRAG, 22, 28, 'stone', 'crag'));
south.push({ ...slope(15, GROUND, 35, 15, CRAG, 28, 1.4, 'stone', 1.4), style: 'fallen' });
south.push(block(12.5, 14.5, GROUND, 1.6, 20.2, 21.8, 'stone', 'rock'));
south.push(block(10.4, 12.2, GROUND, 1.6, 28.4, 30, 'stone', 'rock'));
// The beeches keep their crowns clear of the rock's top, so the view from it is open.
for (const [x, z] of [[7, 31.5], [22.3, 29.3], [10.4, 34], [17.5, 35.5], [22, 41.5], [13.5, 42.5], [7.5, 38.5]] as const) south.push(tree(x, z));
// A trunk that fell across the way.
south.push(block(16.6, 22, GROUND, 0.9, 31.2, 32.1, 'wood', 'log'));

// ------------------------------------------------------------------------ the old way
// Two stone knights who keep the gate from inside, a broken drum of a column, and low walls along the way.
southProps.push({ kind: 'statue_knight', x: -8.6, z: 28, yaw: Math.PI / 2, y: GROUND });
southProps.push({ kind: 'statue_knight', x: 1.6, z: 28, yaw: -Math.PI / 2, y: GROUND });
south.push(column(-6, 33.5, GROUND, 1.0));
south.push(ruin(1.6, 3.6, 35.5, 36.3, 1.1));
south.push(ruin(-3.8, -1.6, 40.6, 41.4, 1.1));

// --------------------------------------------------------------------- a team's gate
south.push(ruin(-8.6, -5.6, 45.5, 46.3, 1.1));
south.push(ruin(6, 9, 44.5, 45.3, 1.1));
/** The team's gatehouse at this end, and (mirrored) the other team's. */
const GATE: GatehouseShape = { front: BASE_FRONT, depth: BASE_DEPTH, halfWidth: HALF, floor: GROUND, style: 'gatewall', wallTop: 5.5 };
south.push(...gatehouse(GATE));
// Racks and goods in the court, where the team starts and comes back to mend.
const dressing = gateDressing(GATE, 'grove');
south.push(...dressing.pieces);
southProps.push(...dressing.props);

// --------------------------------------------------------------------- in the middle
middle.push(block(-TEMPLE_X, TEMPLE_X, GROUND, PLATFORM, -TEMPLE_Z, TEMPLE_Z, 'stone', 'platform'));
middle.push(cylinder(v3(0, PLATFORM + 0.75, 0), 0.75, 1.3, 'stone', 'shrine'));
middle.push(unseen(-HALF - 6, HALF + 6, LID, LID + 1, -BASE_FRONT - BASE_DEPTH - 4, BASE_FRONT + BASE_DEPTH + 4));

/**
 * The cart's road on the south half, from the shrine: along the hall, down the ramp, across the forecourt
 * to the gate, through it, and back to the line of the hall for the run in to the team's gate.
 */
const ROAD = eased(
  [
    v3(0, PLATFORM, 3.5),
    v3(0, PLATFORM, TEMPLE_Z),
    v3(0, GROUND, RAMP_FOOT),
    v3(0, GROUND, RAMP_FOOT + 1.4),
    v3(GATE_X, GROUND, PRECINCT - 1.8),
    v3(GATE_X, GROUND, PRECINCT + 2),
    v3(0, GROUND, 34.5),
    v3(0, GROUND, 46),
  ],
  1.4,
);

// --------------------------------------------------------------------- what it is called
/** The places players call by name. The high ones first: the temple's platform, the lookout and the rock's top. */
const PLACES: Place[] = [
  ...acrossEnds([{ name: 'Temple Hall', x: [-TEMPLE_X, TEMPLE_X], z: [0, TEMPLE_Z], y: [PLATFORM - 0.5, PLATFORM + 8] }]),
  ...bothEnds([
    { name: 'Lookout', x: [TOWER.x1, TOWER.x2], z: [TOWER.z1, TOWER.z2], y: [LOOKOUT - 0.6, LOOKOUT + 4] },
    { name: 'Great Rock', x: [11, 17], z: [22, 28], y: [CRAG - 0.6, CRAG + 4] },
  ]),
  ...acrossEnds([
    { name: 'Lawn Door', x: [-HALF, -TEMPLE_X], z: [0, TEMPLE_Z] },
    { name: 'Wood Door', x: [TEMPLE_X, HALF], z: [0, TEMPLE_Z] },
  ]),
  ...bothEnds([
    { name: 'Lawn', x: [-HALF, -TEMPLE_X], z: [TEMPLE_Z, PRECINCT] },
    { name: 'Wood Edge', x: [TEMPLE_X, HALF], z: [TEMPLE_Z, PRECINCT] },
    { name: 'Forecourt', x: [-TEMPLE_X, TEMPLE_X], z: [TEMPLE_Z, PRECINCT] },
    { name: 'Precinct Gate', x: [TOWER.x2, 6], z: [PRECINCT, 36] },
    { name: "Priests' House", x: [-HALF, -8], z: [PRECINCT, BASE_FRONT] },
    { name: 'Old Way', x: [-8, 6], z: [36, BASE_FRONT] },
    { name: 'Beech Wood', x: [6, HALF], z: [PRECINCT, BASE_FRONT] },
    { name: 'Gate', x: [-HALF, HALF], z: [BASE_FRONT, BASE_FRONT + BASE_DEPTH + 2] },
  ]),
];

export const TEMPLE: MapDef = withProps({
  id: 'fanewood',
  name: 'Fanewood',
  pieces: withParts(mirrored(south, middle)),
  wards: gateWards(GATE),
  spawns: spawnRows(BASE_FRONT + 8.5),
  dummies: [],
  killY: -20,
  objective: {
    point: { pos: v3(0, PLATFORM, 0), radius: 6 },
    tracks: bothWays(ROAD.map((p) => v3(p.x, p.y, -p.z))),
    holds: [
      { pos: v3(0, PLATFORM, 0), radius: 6 },
      // Just inside the gate, between the knights, under the lookout and the rock.
      { pos: v3(-1, GROUND, 31.5), radius: 5 },
      { pos: v3(-1, GROUND, -31.5), radius: 5 },
    ],
    // Past the tower's stump on the west, and through the gap by the rock on the east.
    flanks: bothSides([v3(-22, GROUND, 26), v3(19, GROUND, 26)]),
  },
  // A draught in the way past the tower's stump, and one among the beeches behind the rock.
  draughts: bothSides([v3(-21.8, GROUND, 21.5), v3(19, GROUND, 29.6)]).flat(),
  lifts: bothLifts(LIFTS),
  places: PLACES,
}, mirroredProps(southProps));
