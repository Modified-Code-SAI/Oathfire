// The Proving Yard: the small walled arena used for the feel-and-look test and,
// later, as the practice range. Heights and gaps are chosen to exercise every
// part of movement: a ramp, stairs, a jump-up ledge, a tall platform and cover.

import { type MapDef, type Piece, box, cylinder, ramp } from '../map';
import { v3, yawOf } from '../vec';
import { withParts } from './shapes';

const WALL_HEIGHT = 4.6;
const WALL_HALF_THICK = 0.7;
const X_EDGE = 24;
const Z_NORTH = -32;
const Z_SOUTH = 24;
const Z_MID = (Z_NORTH + Z_SOUTH) / 2;
const Z_HALF = (Z_SOUTH - Z_NORTH) / 2;

const pieces: Piece[] = [];

// Ground. One big slab whose top is at height 0.
pieces.push(box(v3(0, -1, Z_MID), v3(70, 1, 70), 'grass', 'ground'));

// Yard walls. Each has a walk along its top, behind merlons on its outer face, and an unseen barrier
// rises from that face to the lid, so anyone up there can walk the walls but nobody leaves the arena.
const LID = 45;
const OUTER = 2 * WALL_HALF_THICK;
const BARRIER_HALF = 0.5;
const wallSpecs = [
  { pos: v3(0, 0, Z_NORTH - WALL_HALF_THICK), half: v3(X_EDGE + OUTER, 0, WALL_HALF_THICK), out: v3(0, 0, -1) },
  { pos: v3(0, 0, Z_SOUTH + WALL_HALF_THICK), half: v3(X_EDGE + OUTER, 0, WALL_HALF_THICK), out: v3(0, 0, 1) },
  { pos: v3(X_EDGE + WALL_HALF_THICK, 0, Z_MID), half: v3(WALL_HALF_THICK, 0, Z_HALF), out: v3(1, 0, 0) },
  { pos: v3(-X_EDGE - WALL_HALF_THICK, 0, Z_MID), half: v3(WALL_HALF_THICK, 0, Z_HALF), out: v3(-1, 0, 0) },
];
for (const w of wallSpecs) {
  const side = (w.out.x + w.out.z) as -1 | 1;
  pieces.push({ ...box(v3(w.pos.x, WALL_HEIGHT / 2, w.pos.z), v3(w.half.x, WALL_HEIGHT / 2, w.half.z), 'stone', 'wall'), merlonSide: side });
  // The barrier stands against the wall's outer face and runs past its ends, so the corners are closed.
  const face = v3(w.pos.x + w.out.x * (WALL_HALF_THICK + BARRIER_HALF), LID / 2, w.pos.z + w.out.z * (WALL_HALF_THICK + BARRIER_HALF));
  const along = w.out.x === 0 ? v3(X_EDGE + OUTER + 2 * BARRIER_HALF, LID / 2, BARRIER_HALF) : v3(BARRIER_HALF, LID / 2, Z_HALF + OUTER + 2 * BARRIER_HALF);
  pieces.push(box(face, along, 'stone', 'barrier'));
}
// A lid, so a teleport or a blast can never carry anyone over the barriers.
pieces.push(box(v3(0, LID, Z_MID), v3(X_EDGE + OUTER + 2 * BARRIER_HALF, 0.5, Z_HALF + OUTER + 2 * BARRIER_HALF), 'stone', 'barrier'));

// Round towers fill the four corners. They are far taller than they look, so
// nobody can end up standing on one.
for (const sx of [-1, 1]) {
  for (const z of [Z_NORTH - WALL_HALF_THICK, Z_SOUTH + WALL_HALF_THICK]) {
    pieces.push(cylinder(v3(sx * (X_EDGE + WALL_HALF_THICK), 22, z), 22, 2.7, 'stone', 'tower'));
  }
}

// Central stone dais, 1.2 high: a ramp on the south and north sides, stairs on the east.
const DAIS_TOP = 1.2;
pieces.push(box(v3(0, DAIS_TOP / 2, -4), v3(5, DAIS_TOP / 2, 5), 'stone', 'dais'));
pieces.push(ramp(v3(0, 0, 5.4), v3(0, DAIS_TOP, 1), 4, 'stone'));
pieces.push(ramp(v3(0, 0, -13.4), v3(0, DAIS_TOP, -9), 4, 'stone'));
for (let i = 0; i < 3; i++) {
  const top = DAIS_TOP - 0.3 * (i + 1);
  pieces.push(box(v3(5.4 + 0.8 * i, top / 2, -4), v3(0.4, top / 2, 1.8), 'stone', 'step'));
}

// Wooden watch platform in the north-east corner, reached by a long plank ramp.
const DECK_TOP = 3.2;
pieces.push(box(v3(17, DECK_TOP - 0.2, -24), v3(5, 0.2, 5), 'wood', 'deck'));
for (const [px, pz] of [
  [12.6, -19.6],
  [21.4, -19.6],
  [12.6, -28.4],
  [21.4, -28.4],
] as const) {
  pieces.push(cylinder(v3(px, (DECK_TOP - 0.4) / 2, pz), (DECK_TOP - 0.4) / 2, 0.32, 'wood', 'post'));
}
pieces.push(ramp(v3(17, 0, -6.5), v3(17, DECK_TOP, -19), 3.6, 'wood', 0.3));
// Trestle posts under the plank ramp.
for (const z of [-12.5, -16.5]) {
  const surface = (DECK_TOP * (-6.5 - z)) / 12.5;
  const postTop = surface - 0.45;
  for (const x of [15.6, 18.4]) {
    pieces.push(cylinder(v3(x, postTop / 2, z), postTop / 2, 0.2, 'wood', 'post'));
  }
}

// Stone archway on the west side.
pieces.push(box(v3(-15.4, 2, -14), v3(0.9, 2, 0.9), 'stone', 'pillar'));
pieces.push(box(v3(-8.6, 2, -14), v3(0.9, 2, 0.9), 'stone', 'pillar'));
pieces.push(box(v3(-12, 4.45, -14), v3(4.5, 0.45, 1.0), 'stone', 'lintel'));

// Cover.
pieces.push(box(v3(-7, 0.6, 10), v3(0.6, 0.6, 0.6), 'wood', 'crate'));
pieces.push(box(v3(-8.3, 0.6, 10.3), v3(0.6, 0.6, 0.6), 'wood', 'crate'));
pieces.push(box(v3(-7.6, 1.8, 10.1), v3(0.6, 0.6, 0.6), 'wood', 'crate'));
pieces.push(box(v3(8, 0.55, 11), v3(2.6, 0.55, 0.45), 'stone', 'lowwall'));
pieces.push(cylinder(v3(11.6, 0.6, 12.2), 0.6, 0.48, 'wood', 'barrel'));
pieces.push(cylinder(v3(12.5, 0.6, 11.4), 0.6, 0.48, 'wood', 'barrel'));
pieces.push(box(v3(-2.4, 0.4, 12.6), v3(0.85, 0.4, 0.5), 'hay', 'haybale'));
pieces.push(box(v3(6.4, 0.4, 7.6), v3(0.85, 0.4, 0.5), 'hay', 'haybale'));
pieces.push(box(v3(-16.4, 0.4, 1.2), v3(0.85, 0.4, 0.5), 'hay', 'haybale'));

/**
 * Where the friendly dummies stand, and the spot just ahead of the spawn that they face. They stand in a line
 * across the view from the spawn, so that their names and bars do not cover one another as seen from there.
 */
const FRIENDS = [
  { x: 11.5, z: 15, friendly: 'wounded' },
  { x: 12.5, z: 18, friendly: 'wounded' },
  { x: 13.5, z: 21, friendly: 'struck' },
] as const;
const FRIENDS_FACE = { x: 0, z: 16 };

export const YARD: MapDef = {
  id: 'proving-yard',
  name: 'The Proving Yard',
  pieces: withParts(pieces),
  spawns: [{ pos: v3(0, 0, 19), yaw: 0 }],
  dummies: [
    // Close pair, ten metres from the spawn.
    { pos: v3(-4, 0, 9), yaw: Math.PI },
    { pos: v3(4, 0, 9), yaw: Math.PI },
    // A tough one on the dais.
    { pos: v3(0, DAIS_TOP, -4), yaw: Math.PI, tough: true },
    // A tight group for area abilities.
    { pos: v3(-14, 0, -1), yaw: Math.PI * 0.75 },
    { pos: v3(-12.3, 0, -2.7), yaw: Math.PI * 0.8 },
    { pos: v3(-15.3, 0, -3.5), yaw: Math.PI * 0.7 },
    // Moving targets, slow then fast.
    { pos: v3(9, 0, 2), yaw: Math.PI, rail: { to: v3(21.5, 0, 2), speed: 3.5 } },
    { pos: v3(10.5, 0, -19), yaw: Math.PI, rail: { to: v3(10.5, 0, -8), speed: 5.5 } },
    // Long range.
    { pos: v3(-5, 0, -28.5), yaw: Math.PI },
    { pos: v3(4, 0, -29.5), yaw: Math.PI },
    // Up on the watch platform.
    { pos: v3(19, DECK_TOP, -26), yaw: Math.PI * 1.15 },
    // Seen through the arch.
    { pos: v3(-12, 0, -23), yaw: Math.PI },
    // Friends to heal and shield, close together on the sunlit side of the spawn so that a heal over an area
    // reaches all three. Two are wounded; the third is under fire, so a shield on it is seen soaking.
    ...FRIENDS.map(({ x, z, friendly }) => ({ pos: v3(x, 0, z), yaw: yawOf(FRIENDS_FACE.x - x, FRIENDS_FACE.z - z), friendly })),
  ],
  killY: -20,
};
