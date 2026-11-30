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

import { type MapDef, type Piece, cylinder } from '../map';
import { v3 } from '../vec';
import { LID, block, bothSides, bothWays, capped, gatehouse, house, mirrored, slope, spawnRows, underSlope, unseen } from './kit';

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

const south: Piece[] = [];
const middle: Piece[] = [];

// ------------------------------------------------------------------------ the ground
south.push(block(-HALF, HALF, DEEP, TOP, 0, TOP_END, 'grass', 'earth'));
south.push(block(-HALF, HALF, DEEP, MID, TOP_END, MID_END, 'grass', 'earth'));
south.push(block(-HALF - 4, HALF + 4, DEEP, LOW, MID_END, BASE_FRONT + BASE_DEPTH + 1.5, 'grass', 'earth'));
// The edges of the hill: a low wall to look over, and nothing to climb past.
for (const sx of [-1, 1]) {
  south.push(block(sx * HALF, sx * (HALF - 0.5), TOP, TOP + 1.1, 0, TOP_END, 'stone', 'parapet'));
  south.push(block(sx * HALF, sx * (HALF - 0.5), MID, MID + 1.1, TOP_END, MID_END, 'stone', 'parapet'));
  south.push(unseen(sx * HALF, sx * (HALF + 1), DEEP, LID, 0, MID_END));
  south.push(...capped(block(sx * (HALF + 4), sx * (HALF + 5.5), LOW, LOW + 4, MID_END, BASE_FRONT, 'stone', 'wall')));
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
const WALL = 0.8;
south.push(...capped(block(-CLOISTER - WALL, -2.5, TOP, ROOF, CLOISTER, CLOISTER + WALL, 'stone', 'wall')));
south.push(...capped(block(2.5, CLOISTER + WALL, TOP, ROOF, CLOISTER, CLOISTER + WALL, 'stone', 'wall')));
south.push(...capped(block(-CLOISTER - WALL, -CLOISTER, TOP, ROOF, 0, 4, 'stone', 'wall')));
south.push(...capped(block(-CLOISTER - WALL, -CLOISTER, TOP, ROOF, 6.5, CLOISTER, 'stone', 'wall')));
south.push(...capped(block(CLOISTER, CLOISTER + WALL, TOP, ROOF, 1.6, CLOISTER, 'stone', 'wall')));
// The pillars of the covered walk.
for (const [x, z] of [[-GARTH, GARTH], [-3.5, GARTH], [3.5, GARTH], [GARTH, GARTH], [GARTH, 3.5], [-GARTH, 3.5]] as const) {
  south.push(block(x - 0.35, x + 0.35, TOP, ROOF, z - 0.35, z + 0.35, 'stone', 'pillar'));
}
// Its roof, which nobody stands on.
south.push(...capped(block(-CLOISTER - WALL, CLOISTER + WALL, ROOF, ROOF + 0.4, GARTH, CLOISTER + WALL, 'stone', 'arcade')));
south.push(...capped(block(GARTH, CLOISTER + WALL, ROOF, ROOF + 0.4, 0, GARTH, 'stone', 'arcade')));
south.push(...capped(block(-CLOISTER - WALL, -GARTH, ROOF, ROOF + 0.4, 0, GARTH, 'stone', 'arcade')));
// Low walls between the pillars to fight from.
south.push(block(-6.6, -4.2, TOP, TOP + 1.1, GARTH - 0.25, GARTH + 0.25, 'stone', 'lowwall'));
south.push(block(4.2, 6.6, TOP, TOP + 1.1, GARTH - 0.25, GARTH + 0.25, 'stone', 'lowwall'));

// ----------------------------------------------------------------------- the great hall
const HALL_TOP = TOP + 8;
south.push(...capped(block(-HALF, -CLOISTER - WALL, HALL_TOP, HALL_TOP + 0.4, 0, 12.8, 'stone', 'roof')));
south.push(...capped(block(-HALF, -17, TOP, HALL_TOP, 12, 12.8, 'stone', 'wall')));
south.push(...capped(block(-14.5, -CLOISTER - WALL, TOP, HALL_TOP, 12, 12.8, 'stone', 'wall')));
south.push(...capped(block(-17, -14.5, TOP + 3, HALL_TOP, 12, 12.8, 'stone', 'wall')));
south.push(...capped(block(-CLOISTER - WALL, -CLOISTER, TOP, HALL_TOP, CLOISTER, 12.8, 'stone', 'wall')));
// Pillars and benches inside.
south.push(block(-16.3, -15.5, TOP, HALL_TOP, 7.6, 8.4, 'stone', 'pillar'));
south.push(block(-15.2, -12.2, TOP, TOP + 0.9, 2.2, 2.8, 'wood', 'lowwall'));

// ------------------------------------------------------------------- the middle terrace
// The press house, west of the road.
south.push(...house(-13, -6.5, 17.5, 25, 4.6));
// Rows of vines east of it. They hide a hero and stop a shot, and there is a gap to step through in each.
for (const z of [17, 20.5, 24, 27.5]) {
  south.push(block(5.5, 9.5, MID, MID + 1.5, z - 0.4, z + 0.4, 'grass', 'hedge'));
  south.push(block(11.5, 14.5, MID, MID + 1.5, z - 0.4, z + 0.4, 'grass', 'hedge'));
}

// ---------------------------------------------------------------- the foot of the hill
south.push(cylinder(v3(-9, LOW + 2.2, 41), 2.2, 0.55, 'wood', 'tree'));
south.push(cylinder(v3(9.5, LOW + 2.2, 38), 2.2, 0.55, 'wood', 'tree'));
// Cover beside the west door, clear of the way straight out of it.
south.push(block(-8.6, -5.6, LOW, LOW + 1.1, 45.5, 46.3, 'stone', 'lowwall'));
south.push(block(6, 9, LOW, LOW + 1.1, 44.5, 45.3, 'stone', 'lowwall'));
south.push(block(-4.2, -3, LOW, LOW + 1.2, 46.4, 47.6, 'wood', 'crate'));
south.push(...gatehouse({ front: BASE_FRONT, depth: BASE_DEPTH, halfWidth: HALF + 4, floor: LOW, style: 'gatewall' }));

// --------------------------------------------------------------------- in the middle
// The shrine in the court, the hall's long west wall, the pillars on the middle line, and the bell tower.
middle.push(cylinder(v3(0, TOP + 0.75, 0), 0.75, 1.3, 'stone', 'shrine'));
middle.push(...capped(block(-HALF - 0.8, -HALF, TOP, HALL_TOP, -12.8, 12.8, 'stone', 'wall')));
middle.push(block(GARTH - 0.35, GARTH + 0.35, TOP, ROOF, -0.35, 0.35, 'stone', 'pillar'));
middle.push(block(-GARTH - 0.35, -GARTH + 0.35, TOP, ROOF, -0.35, 0.35, 'stone', 'pillar'));
middle.push(...capped(block(13.5, 18, TOP, TOP + 17, -2.25, 2.25, 'stone', 'belltower')));
middle.push(unseen(-HALF - 8, HALF + 8, LID, LID + 1, -BASE_FRONT - BASE_DEPTH - 4, BASE_FRONT + BASE_DEPTH + 4));

export const ABBEY: MapDef = {
  id: 'bellgarth',
  name: 'Bellgarth',
  pieces: mirrored(south, middle),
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
};
