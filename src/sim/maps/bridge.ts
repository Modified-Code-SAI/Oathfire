// Vowbridge: a town built on a great stone bridge.
//
// The cart road is the street down the middle of the bridge. Houses line it on both sides. Behind
// the west houses runs the bridge's old defensive wall, with a walk along its top that looks down
// on the street and the square. Behind the east houses a timber walk hangs low over the river,
// out of sight of both. The shrine stands in the square at the middle of the bridge, where it
// widens over the great pier. Anyone knocked over a parapet goes into the river.
//
// Written for the south half; the north half is its mirror image (see `kit.ts`).

import { type MapDef, type Piece, type PropSpot, cylinder } from '../map';
import { v3 } from '../vec';
import { LID, block, bothSides, bothWays, gatehouse, house, mirrored, slope, spawnRows, unseen } from './kit';
import { mirroredProps, withProps } from './props';
import { withParts } from './shapes';

/** The river. The banks at either end are at height 0, a little above it. */
export const BRIDGE_WATER = -1.2;
/** The street, the square and the forecourts, high above the water. */
const DECK = 8;
/** The timber walk on the river side. */
const LOW = DECK - 2.4;
/** The walk along the top of the old wall. */
const HIGH = DECK + 3;
/** How deep the bridge's stone goes below the street. */
const UNDER = DECK - 4;
/** The river bed, which the piers stand on. */
const BED = -4;

/** Parapets are too high to hop, low enough to shoot over. */
const PARAPET = 1.4;

const SQUARE = 9; // Half the square's depth.
const ROW_END = 44; // Where the houses stop and the forecourt begins.
const FORE_END = 52; // The gatehouse's front.
const BASE_END = 64;

const south: Piece[] = [];
const middle: Piece[] = [];
/** The modelled statues, written for the south half like the pieces. */
const southProps: PropSpot[] = [];

// ------------------------------------------------------------------ the bridge itself
// The street and the square: one slab, with a slot cut in its east side for the lane that drops to the river walk.
south.push(block(-12, 4, UNDER, DECK, 0, FORE_END, 'stone', 'slab'));
south.push(block(4, 12, UNDER, DECK, 0, 20, 'stone', 'slab'));
south.push(block(4, 12, UNDER, DECK, 23, FORE_END, 'stone', 'slab'));
// The lane down to the river walk, between the east houses.
south.push(slope(4, DECK, 21.5, 12, LOW, 21.5, 3));
south.push(block(4, 12, UNDER, LOW - 0.4, 20, 23, 'stone', 'slab'));

// The old wall on the west side, and the walk along its top.
south.push(block(-16, -12, UNDER, HIGH, 0, ROW_END, 'stone', 'rampart'));
south.push(block(-16, -15.5, HIGH, HIGH + PARAPET, 0, ROW_END, 'stone', 'parapet'));
// The knights who swore their vows on the bridge stand along the wall walk, looking down on the street.
// Each leaves the walk half its width, so that it can no longer be watched from one end to the other.
southProps.push({ kind: 'statue_knight', x: -14.85, z: 11, yaw: Math.PI / 2, y: HIGH });
southProps.push({ kind: 'statue_knight', x: -14.85, z: 37, yaw: Math.PI / 2, y: HIGH });
// The lane up to it, between the west houses.
south.push(slope(-4, DECK, 21.5, -12, HIGH, 21.5, 3));
// Where the walk passes the square it has a low kerb with gaps to drop through.
south.push(block(-12.4, -12, HIGH, HIGH + 0.9, 2.5, 5.5, 'stone', 'parapet'));
south.push(block(-12.4, -12, HIGH, HIGH + 0.9, 7, 9, 'stone', 'parapet'));
// A stair from the walk down into the square, along the wall's foot.
south.push(slope(-10.9, DECK, 8.4, -10.9, HIGH, 1.2, 2.2));

// The river walk on the east side: boards on brackets, with a rail on the water side.
south.push(block(12, 16, LOW - 0.5, LOW, 0, ROW_END, 'wood', 'boardwalk'));
// Goods landed off the river, against the bridge on one stretch and the rail on the next, so the walk is
// no longer one straight line of sight.
south.push(block(12.1, 13.3, LOW, LOW + 1.2, 16.4, 17.6, 'wood', 'crate'));
south.push(block(12.1, 13.3, LOW, LOW + 1.2, 17.8, 19.0, 'wood', 'crate'));
south.push(block(12.15, 13.25, LOW + 1.2, LOW + 2.3, 17.0, 18.1, 'wood', 'crate'));
south.push(cylinder(v3(15.0, LOW + 0.6, 26.4), 0.6, 0.48, 'wood', 'barrel'));
south.push(cylinder(v3(15.0, LOW + 0.6, 27.5), 0.6, 0.48, 'wood', 'barrel'));
south.push(cylinder(v3(14.1, LOW + 0.6, 27.0), 0.6, 0.48, 'wood', 'barrel'));
south.push(block(12.1, 13.3, LOW, LOW + 1.2, 34.2, 35.4, 'wood', 'crate'));
south.push(block(12.15, 13.25, LOW + 1.2, LOW + 2.3, 34.25, 35.35, 'wood', 'crate'));
// The rail is broken in one place each side of the middle: a shove there puts someone in the water.
south.push(block(15.7, 16, LOW, LOW + PARAPET, 0, 30.5, 'wood', 'rail'));
south.push(block(15.7, 16, LOW, LOW + PARAPET, 33, ROW_END, 'wood', 'rail'));
// Up from it into the square: a landing through the square's parapet, then a stair along the bridge's side.
south.push(block(12, 14, UNDER, DECK, 5, 7.5, 'stone', 'slab'));
south.push(slope(13, DECK, 7.5, 13, LOW, 14, 2));
// And up from it into the forecourt at the far end.
south.push(slope(13, LOW, 37.5, 13, DECK, ROW_END, 2));
south.push(block(14, 16, LOW - 0.5, LOW + PARAPET, ROW_END - 0.4, ROW_END, 'wood', 'rail'));

// The square's east parapet, open where the landing comes through.
south.push(block(11.6, 12, DECK, DECK + PARAPET, 0, 5, 'stone', 'parapet'));
south.push(block(11.6, 12, DECK, DECK + PARAPET, 7.5, SQUARE, 'stone', 'parapet'));
south.push(block(14, 14.3, DECK, DECK + PARAPET, 5, 7.5, 'stone', 'parapet'));

// ------------------------------------------------------------------------ the houses
// Their roofs can be stood on, by anyone who gets up there.
south.push(house(-12, -4, SQUARE, 20, 6.5, DECK));
south.push(house(4, 12, SQUARE, 20, 6, DECK));
south.push(house(-12, -4, 23, 29, 7, DECK));
south.push(house(4, 12, 23, 29, 6.5, DECK));
south.push(house(-12, -4, 32, ROW_END, 6, DECK));
south.push(house(4, 12, 32, ROW_END, 7, DECK));
// The toll arch: a house built across the street, with the road running under it.
south.push(house(-12, -2.75, 29, 32, 4.2, DECK, 'archside'));
south.push(house(2.75, 12, 29, 32, 4.2, DECK, 'archside'));
south.push(house(-12, 12, 29, 32, 4, DECK + 4.2, 'archroom'));

// ----------------------------------------------------------------------- the square
// Four old statues' plinths at the corners of the shrine's ring, and a market stall's worth of cover.
south.push(block(-7.1, -5.9, DECK, DECK + 2.2, 4.9, 6.1, 'stone', 'plinth'));
south.push(block(5.9, 7.1, DECK, DECK + 2.2, 4.9, 6.1, 'stone', 'plinth'));
// A market stall against the east houses, its counter to the shrine: cover from the street behind it, and
// clear of the way down to the river walk.
southProps.push({ kind: 'market_stall', x: 9.3, z: 7.85, yaw: Math.PI, y: DECK });

// ------------------------------------------------------------------------ the street
south.push(block(-3.6, -2.4, DECK, DECK + 1.2, 14.4, 15.6, 'wood', 'crate'));
south.push(block(-3.7, -2.5, DECK, DECK + 1.2, 15.8, 17, 'wood', 'crate'));
south.push(cylinder(v3(3.1, DECK + 0.6, 12.2), 0.6, 0.48, 'wood', 'barrel'));
south.push(cylinder(v3(2.6, DECK + 0.6, 13.2), 0.6, 0.48, 'wood', 'barrel'));
south.push(block(1.6, 3.6, DECK, DECK + 1.1, 25.2, 26.1, 'stone', 'lowwall'));
south.push(block(-3.6, -1.6, DECK, DECK + 1.1, 35.2, 36.1, 'stone', 'lowwall'));
south.push(block(2.2, 3.4, DECK, DECK + 1.2, 39.4, 40.6, 'wood', 'crate'));

// --------------------------------------------------------------------- the forecourt
south.push(block(-16, -12, UNDER, DECK, ROW_END, FORE_END, 'stone', 'slab'));
south.push(block(12, 16, UNDER, DECK, ROW_END, FORE_END, 'stone', 'slab'));
south.push(block(-16, -15.6, DECK, DECK + PARAPET, ROW_END, FORE_END, 'stone', 'parapet'));
south.push(block(15.6, 16, DECK, DECK + PARAPET, ROW_END, FORE_END, 'stone', 'parapet'));
// The stair from the forecourt up to the wall walk.
south.push(slope(-14, DECK, 51, -14, HIGH, ROW_END, 3));
south.push(block(-7.5, -5.5, DECK, DECK + 1.1, 46.6, 47.5, 'stone', 'lowwall'));
south.push(block(5.5, 7.5, DECK, DECK + 1.1, 46.6, 47.5, 'stone', 'lowwall'));

// --------------------------------------------------------------------- the gatehouse
// The front wall with its great gate and a door either side, and the court behind where a team starts.
// It stands on a bastion that rises from the bank.
south.push(block(-17.5, 17.5, BED, DECK, FORE_END, BASE_END + 1.5, 'stone', 'slab'));
south.push(...gatehouse({ front: FORE_END, depth: BASE_END - FORE_END, halfWidth: 16, floor: DECK, style: 'gatewall' }));

// --------------------------------------------------------------------------- piers
// What the bridge stands on. Nothing here is ever walked on; it is what is seen from the banks.
south.push(block(-16, 15.6, BED, UNDER, 22.5, 29.5, 'stone', 'pier'));
middle.push(block(-16, 15.6, BED, UNDER, -3.5, 3.5, 'stone', 'pier'));

// ------------------------------------------------------------------------ the shrine
middle.push(cylinder(v3(0, DECK + 0.75, 0), 0.75, 1.3, 'stone', 'shrine'));
// The lookout over the square, at the head of the two stairs.
middle.push(block(-12, -9.8, DECK, HIGH, -1.2, 1.2, 'stone', 'slab'));
// A lid over everything.
middle.push(unseen(-24, 24, LID, LID + 1, -BASE_END - 4, BASE_END + 4));

export const BRIDGE: MapDef = withProps({
  id: 'vowbridge',
  name: 'Vowbridge',
  pieces: withParts(mirrored(south, middle)),
  spawns: spawnRows(60.5, DECK),
  dummies: [],
  killY: BRIDGE_WATER + 0.6,
  deadlyFall: true,
  objective: {
    point: { pos: v3(0, DECK, 0), radius: 6 },
    tracks: bothWays([v3(0, DECK, -3), v3(0, DECK, -49)]),
    holds: [
      { pos: v3(0, DECK, 0), radius: 6 },
      { pos: v3(0, DECK, 26), radius: 5 },
      { pos: v3(0, DECK, -26), radius: 5 },
    ],
    // The wall walk, and the river walk.
    flanks: bothSides([v3(-14, HIGH, 14), v3(14, LOW, 24)]),
  },
  // A draught on the wall walk where the lane comes up to it, and one on the river walk where the lane comes down.
  draughts: bothSides([v3(-14.2, HIGH, 23.8), v3(14.6, LOW, 20.8)]).flat(),
}, mirroredProps(southProps));
