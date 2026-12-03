// Fanewood: an old temple in a beech wood.
//
// The shrine burns in the roofless hall of a temple that fell long ago, on its stone platform among
// broken columns, with what is left of the hall's walls round it. The cart road is the old way of the
// procession, paved and straight, up the platform's steps at one end and down them at the other. Halfway
// to each team's gate the precinct's wall crosses the map, broken in places, with a gate for the road.
// West of the road the ruins of the priests' house stand round a stump of their tower, which has a stair
// up to a lookout over the hall. East of it is the wood: beeches, fallen trunks and mossy rocks, and no
// way through it that can be watched from end to end.
//
// Written for the south half; the north half is its mirror image (see `kit.ts`).

import { type MapDef, type Piece, type PropSpot, cylinder } from '../map';
import { v3 } from '../vec';
import { LID, block, bothSides, bothWays, gatehouse, mirrored, slope, spawnRows, underSlope, unseen } from './kit';
import { mirroredProps, withProps } from './props';
import { withParts } from './shapes';

const GROUND = 0;
const DEEP = -3;
/** The temple's platform. Low enough to hop up onto anywhere. */
const PLATFORM = 1;
/** The top of the tower's stump. */
const LOOKOUT = 3.6;

const HALF = 24; // Half the map's width.
const TEMPLE_X = 10; // Half the platform's width.
const TEMPLE_Z = 11; // Half its length.
const PRECINCT = 20; // The middle of the precinct wall.
const BASE_FRONT = 48;
const BASE_DEPTH = 13;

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
// Steps up to each door.
south.push(slope(-TEMPLE_X - 2.6, GROUND, 5, -TEMPLE_X, PLATFORM, 5, 2.4));
south.push(slope(TEMPLE_X + 2.6, GROUND, 6, TEMPLE_X, PLATFORM, 6, 2.4));
// The hall's end wall, open in the middle where the procession came in.
south.push(ruin(-TEMPLE_X, -5.5, TEMPLE_Z - 0.8, TEMPLE_Z, 2.0, PLATFORM));
south.push(ruin(5.5, TEMPLE_X - 0.8, TEMPLE_Z - 0.8, TEMPLE_Z, 1.2, PLATFORM));
// The way up onto the platform for the procession, and the cart.
const steps = slope(0, GROUND, TEMPLE_Z + 3, 0, PLATFORM, TEMPLE_Z, 6);
south.push(steps, ...underSlope(steps, GROUND, 'stone', 'slab'));
// Two rows of columns down the hall. Two still stand to their full height; the others are broken off.
south.push(column(-6.5, 3, PLATFORM, 5));
south.push(column(6.5, 3, PLATFORM, 2.2));
south.push(column(-6.5, 8, PLATFORM, 1.4));
south.push(column(6.5, 8, PLATFORM, 5));

// -------------------------------------------------------------- between temple and precinct
// West: open lawn, a beech and a rock to cross it by. East: the edge of the wood.
south.push(tree(-16.5, 9));
south.push(block(-20.6, -18.8, GROUND, 1.3, 14.6, 16.2, 'stone', 'rock'));
south.push(tree(16.5, 6.5));
south.push(tree(15.2, 10.6));
south.push(tree(21, 13.5));
south.push(tree(14, 15.5));

// ------------------------------------------------------------------ the precinct wall
// The gate for the road: two pillars and a lintel with a fire bowl at each end.
south.push(block(-3.4, -2.4, GROUND, 4.2, PRECINCT - 0.5, PRECINCT + 0.5, 'stone', 'pillar'));
south.push(block(2.4, 3.4, GROUND, 4.2, PRECINCT - 0.5, PRECINCT + 0.5, 'stone', 'pillar'));
south.push(block(-3.6, 3.6, 4.2, 5, PRECINCT - 0.4, PRECINCT + 0.4, 'stone', 'lintel'));
// The wall itself, standing in some stretches and fallen low in others, with gaps to go through.
for (const [x1, x2, tall] of [[-HALF, -17, 2.6], [-14, -8, 1.3], [-6, -3.4, 2.6], [3.4, 8, 2.6], [10.5, 15, 1.3], [19, HALF, 2.6]] as const) {
  south.push(ruin(x1, x2, PRECINCT - 0.4, PRECINCT + 0.4, tall));
}

// --------------------------------------------------------------- the priests' house, to the west
// The stump of their tower, with a lookout on top: a parapet on the far sides, open toward the hall and the road.
south.push(block(-20, -11.8, GROUND, LOOKOUT, 24, 30, 'stone', 'platform'));
south.push(ruin(-20, -19.4, 24, 30, 1.2, LOOKOUT));
south.push(ruin(-19.4, -15, 24, 24.6, 1.0, LOOKOUT));
south.push(ruin(-12.4, -11.8, 24, 27, 0.9, LOOKOUT));
// The stair up to it, along the house's east side.
const stair = slope(-12.9, GROUND, 38, -12.9, LOOKOUT, 30, 2.2);
south.push(stair, ...underSlope(stair, GROUND, 'stone', 'slab', 4));
// The house's walls, fallen to shoulder height, round a court with the old well in it.
south.push(ruin(-22, -15.5, 42, 42.8, 1.6));
south.push(ruin(-13, -8, 42, 42.8, 2.0));
south.push(ruin(-8.8, -8, 33, 39, 2.2));
southProps.push({ kind: 'well', x: -18.5, z: 36.5, yaw: 0.4, y: GROUND });
south.push(column(-21, 32.5, GROUND, 1.0, 0.55));

// --------------------------------------------------------------------- the wood, to the east
for (const [x, z] of [[8.5, 26], [14, 24], [20.5, 27.5], [10.4, 33.2], [17.5, 35.5], [22, 41.5], [13.5, 42.5], [7.5, 38.5]] as const) south.push(tree(x, z));
// A trunk that fell across the way, and rocks gone green with moss.
south.push(block(15, 21, GROUND, 0.9, 30.6, 31.5, 'wood', 'log'));
south.push(block(10.4, 12.2, GROUND, 1.4, 28.6, 30.2, 'stone', 'rock'));
south.push(block(18.6, 20.2, GROUND, 1.2, 21.6, 23, 'stone', 'rock'));
south.push(block(16.6, 18.4, GROUND, 1.4, 16.4, 17.8, 'stone', 'rock'));

// ------------------------------------------------------------------------ the old way
// Two stone knights who keep the way, a broken drum of a column, and low walls along it.
southProps.push({ kind: 'statue_knight', x: -4.9, z: 27, yaw: Math.PI / 2, y: GROUND });
southProps.push({ kind: 'statue_knight', x: 4.9, z: 27, yaw: -Math.PI / 2, y: GROUND });
south.push(column(-2.7, 32, GROUND, 1.0));
south.push(ruin(1.6, 3.6, 35.5, 36.3, 1.1));
south.push(ruin(-3.8, -1.6, 40.6, 41.4, 1.1));

// --------------------------------------------------------------------- a team's gate
south.push(ruin(-8.6, -5.6, 45.5, 46.3, 1.1));
south.push(ruin(6, 9, 44.5, 45.3, 1.1));
south.push(...gatehouse({ front: BASE_FRONT, depth: BASE_DEPTH, halfWidth: HALF, floor: GROUND, style: 'gatewall', wallTop: 5.5 }));

// --------------------------------------------------------------------- in the middle
middle.push(block(-TEMPLE_X, TEMPLE_X, GROUND, PLATFORM, -TEMPLE_Z, TEMPLE_Z, 'stone', 'platform'));
middle.push(cylinder(v3(0, PLATFORM + 0.75, 0), 0.75, 1.3, 'stone', 'shrine'));
middle.push(unseen(-HALF - 6, HALF + 6, LID, LID + 1, -BASE_FRONT - BASE_DEPTH - 4, BASE_FRONT + BASE_DEPTH + 4));

export const TEMPLE: MapDef = withProps({
  id: 'fanewood',
  name: 'Fanewood',
  pieces: withParts(mirrored(south, middle)),
  spawns: spawnRows(BASE_FRONT + 8.5),
  dummies: [],
  killY: -20,
  objective: {
    point: { pos: v3(0, PLATFORM, 0), radius: 6 },
    tracks: bothWays([v3(0, PLATFORM, -3.5), v3(0, PLATFORM, -TEMPLE_Z), v3(0, GROUND, -TEMPLE_Z - 3), v3(0, GROUND, -46)]),
    holds: [
      { pos: v3(0, PLATFORM, 0), radius: 6 },
      { pos: v3(0, GROUND, 27), radius: 5 },
      { pos: v3(0, GROUND, -27), radius: 5 },
    ],
    // Past the foot of the tower's stair, and through the wood.
    flanks: bothSides([v3(-10.8, GROUND, 31), v3(16, GROUND, 28.5)]),
  },
  // A draught through the gap in the precinct wall by the tower stump, and one among the beeches.
  draughts: bothSides([v3(-15.5, GROUND, 22.4), v3(17.4, GROUND, 25.4)]).flat(),
}, mirroredProps(southProps));
