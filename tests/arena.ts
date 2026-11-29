// A plain test arena: flat ground inside four walls, one block of cover, and a
// spawn row for each team. Nothing here ships in the game.

import { type MapDef, type Piece, box } from '../src/sim/map';
import { v3 } from '../src/sim/vec';

const EDGE = 30;
const pieces: Piece[] = [];

// Ground, top at height 0.
pieces.push(box(v3(0, -1, 0), v3(60, 1, 60), 'grass', 'ground'));
// Walls and a lid, so nothing leaves.
pieces.push(box(v3(0, 10, -EDGE - 1), v3(EDGE + 2, 10, 1), 'stone', 'wall'));
pieces.push(box(v3(0, 10, EDGE + 1), v3(EDGE + 2, 10, 1), 'stone', 'wall'));
pieces.push(box(v3(EDGE + 1, 10, 0), v3(1, 10, EDGE), 'stone', 'wall'));
pieces.push(box(v3(-EDGE - 1, 10, 0), v3(1, 10, EDGE), 'stone', 'wall'));
pieces.push(box(v3(0, 21, 0), v3(EDGE + 2, 1, EDGE + 2), 'stone', 'barrier'));

/** A wall 6 m long and 3 m high, running north to south at x = 12. Things east of it are hidden from the west. */
export const COVER_X = 12;
pieces.push(box(v3(COVER_X, 1.5, 0), v3(0.5, 1.5, 3), 'stone', 'wall'));

/** A raised platform, 2 m high, in the south-west corner. */
export const LEDGE = { x: -20, z: 20, top: 2, half: 4 };
pieces.push(box(v3(LEDGE.x, LEDGE.top / 2, LEDGE.z), v3(LEDGE.half, LEDGE.top / 2, LEDGE.half), 'stone', 'dais'));

export const TEAM_A_Z = 24;
export const TEAM_B_Z = -24;

export const ARENA: MapDef = {
  id: 'test-arena',
  name: 'Test Arena',
  pieces,
  spawns: [
    // Team 0 starts in the south, facing north.
    { pos: v3(-2, 0, TEAM_A_Z), yaw: 0, team: 0 },
    { pos: v3(2, 0, TEAM_A_Z), yaw: 0, team: 0 },
    // Team 1 starts in the north, facing south.
    { pos: v3(-2, 0, TEAM_B_Z), yaw: Math.PI, team: 1 },
    { pos: v3(2, 0, TEAM_B_Z), yaw: Math.PI, team: 1 },
  ],
  dummies: [],
  killY: -20,
};
