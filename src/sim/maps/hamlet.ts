// Harrowmill: a mill and its farms among the wheat.
//
// The shrine stands on the round threshing floor under the windmill, in the open. The cart road is
// the old farm lane, worn down between two banks, so a cart in the lane is shot at from above on
// both sides. The east bank has a great barn to fight through, with a hayloft that looks out at
// the mill. The west bank is open meadow crossed by dry-stone walls. A gallery runs round the
// windmill, the one high place that sees the whole floor.
//
// Written for the south half; the north half is its mirror image (see `kit.ts`).

import { type MapDef, type Piece, type PropSpot, cylinder } from '../map';
import { v3 } from '../vec';
import { LID, block, bothSides, bothWays, gatehouse, mirrored, slope, spawnRows, unseen } from './kit';
import { mirroredProps, withProps } from './props';
import { withParts } from './shapes';

const LANE = 0; // The lane, the threshing floor and each team's yard.
const BANK = 1.2; // The fields either side of the lane.
const DEEP = -3;

const HALF = 24; // Half the map's width.
const FLOOR_END = 9; // Where the open ground round the mill stops and the banks begin.
const BANK_END = 44;
const BASE_FRONT = 48;
const BASE_DEPTH = 13;
const GALLERY = 3.4;

const south: Piece[] = [];
const middle: Piece[] = [];
/** The modelled carts and wells, written for the south half like the pieces. */
const southProps: PropSpot[] = [];
const middleProps: PropSpot[] = [];

// ------------------------------------------------------------------------ the ground
south.push(block(-HALF - 1.5, HALF + 1.5, DEEP, LANE, 0, BASE_FRONT + BASE_DEPTH + 1.5, 'grass', 'earth'));
south.push(block(4, HALF, LANE, BANK, FLOOR_END + 3.5, BANK_END - 3.5, 'grass', 'earth'));
south.push(block(-HALF, -4, LANE, BANK, FLOOR_END + 3.5, BANK_END - 3.5, 'grass', 'earth'));
// The banks slope down at each end, and there is a way up out of the lane halfway along.
for (const sx of [-1, 1]) {
  south.push(slope(sx * 14, LANE, FLOOR_END, sx * 14, BANK, FLOOR_END + 3.5, 20, 'grass'));
  south.push(slope(sx * 14, LANE, BANK_END, sx * 14, BANK, BANK_END - 3.5, 20, 'grass'));
  south.push(slope(sx * 0.5, LANE, 25.5, sx * 4, BANK, 25.5, 3, 'grass'));
  // The map's long sides: a field wall, which can be stood on, and nothing to climb past beyond it.
  south.push(block(sx * HALF, sx * (HALF + 0.8), LANE, BANK + 1.5, 0, BASE_FRONT, 'stone', 'drystone'));
  south.push(unseen(sx * (HALF + 0.8), sx * (HALF + 1.8), LANE, LID, 0, BASE_FRONT));
}

// -------------------------------------------------------------------------- the lane
south.push(block(-3.4, -1.2, LANE, LANE + 1.1, 15.4, 16.2, 'stone', 'drystone'));
// The cart is 1.9 wide and keeps to the middle of the lane, so nothing stands within 1.2 of the middle.
south.push(block(1.2, 2.9, LANE, LANE + 0.8, 19.6, 20.6, 'hay', 'haybale'));
south.push(block(1.4, 2.7, LANE + 0.8, LANE + 1.6, 19.7, 20.5, 'hay', 'haybale'));
south.push(block(1.2, 3.4, LANE, LANE + 1.1, 31.4, 32.2, 'stone', 'drystone'));
south.push(block(-2.9, -1.2, LANE, LANE + 0.8, 36.6, 37.6, 'hay', 'haybale'));
south.push(block(-3.6, -2.4, LANE, LANE + 1.2, 41, 42.2, 'wood', 'crate'));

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
// West wall, with a door facing the way up out of the lane. East wall, whole.
south.push(block(B.x1, B.x1 + B.wall, BANK, B.top, B.z1, 24, 'wood', 'barn'));
south.push(block(B.x1, B.x1 + B.wall, BANK, B.top, 27, B.z2, 'wood', 'barn'));
south.push(block(B.x1, B.x1 + B.wall, BANK + 3, B.top, 24, 27, 'wood', 'barn'));
south.push(block(B.x2 - B.wall, B.x2, BANK, B.top, B.z1, B.z2, 'wood', 'barn'));
south.push(block(B.x1, B.x2, B.top, B.top + 0.4, B.z1, B.z2, 'wood', 'roof'));
// The hayloft, its ladder-stair, and hay below.
south.push(block(15.5, B.x2 - B.wall, LOFT - 0.2, LOFT, B.z1 + B.wall, 22, 'wood', 'deck'));
south.push(slope(18, BANK, 29.4, 18, LOFT, 22, 2.4, 'wood', 0.3));
south.push(block(10.4, 12.1, BANK, BANK + 0.8, 18, 19, 'hay', 'haybale'));
south.push(block(10.4, 12.1, BANK, BANK + 0.8, 19.2, 20.2, 'hay', 'haybale'));
south.push(block(10.6, 11.9, BANK + 0.8, BANK + 1.6, 18.6, 19.6, 'hay', 'haybale'));
// The yard south of the barn.
south.push(block(6, 6.8, BANK, BANK + 1.3, 33, 39, 'stone', 'drystone'));
south.push(cylinder(v3(15, BANK + 0.6, 36), 0.6, 1.1, 'stone', 'plinth'));
southProps.push({ kind: 'well', x: 20.2, z: 35.4, yaw: -1.9, y: BANK });

// Where the banks meet the floor: a cart by the barn's corner, and crates on the west bank's edge, so that
// coming up out of the lane onto either bank is not a walk across open grass.
southProps.push({ kind: 'hay_cart', x: 6.4, z: 13.8, yaw: 0.15, y: BANK });
south.push(block(-7.0, -5.8, BANK, BANK + 1.2, 14.2, 15.4, 'wood', 'crate'));
south.push(block(-7.2, -6.0, BANK, BANK + 1.2, 15.6, 16.8, 'wood', 'crate'));
south.push(block(-7.05, -5.95, BANK + 1.2, BANK + 2.3, 14.8, 15.9, 'wood', 'crate'));

// ------------------------------------------------------------------- the west bank
south.push(block(-20, -11, BANK, BANK + 1.3, 18, 18.8, 'stone', 'drystone'));
south.push(block(-17, -7, BANK, BANK + 1.3, 31, 31.8, 'stone', 'drystone'));
south.push(block(-7.6, -6.8, BANK, BANK + 1.3, 20, 27, 'stone', 'drystone'));
south.push(cylinder(v3(-15, BANK + 2.2, 24.5), 2.2, 0.55, 'wood', 'tree'));
south.push(cylinder(v3(-7.8, BANK + 2.2, 37), 2.2, 0.55, 'wood', 'tree'));
south.push(block(-14.4, -12.7, BANK, BANK + 0.8, 35.6, 36.6, 'hay', 'haybale'));
// A cart crossing the meadow between the oak and the wall, and the farm's well beyond it.
southProps.push({ kind: 'hay_cart', x: -10.4, z: 28.0, yaw: 1.75, y: BANK });
southProps.push({ kind: 'well', x: -18.0, z: 29.2, yaw: -0.5, y: BANK });

// ------------------------------------------------------------- round the threshing floor
// The mill's gallery: boards round the tower on posts, with a stair up from the west bank.
south.push(block(-19.5, -6.5, GALLERY - 0.2, GALLERY, 3.6, 6.4, 'wood', 'deck'));
south.push(block(-9, -6.5, GALLERY - 0.2, GALLERY, 0, 3.6, 'wood', 'deck'));
south.push(block(-19.5, -17, GALLERY - 0.2, GALLERY, 0, 3.6, 'wood', 'deck'));
south.push(cylinder(v3(-6.9, (GALLERY - 0.2) / 2, 6), (GALLERY - 0.2) / 2, 0.2, 'wood', 'post'));
south.push(cylinder(v3(-19.1, (GALLERY - 0.2) / 2, 6), (GALLERY - 0.2) / 2, 0.2, 'wood', 'post'));
south.push(slope(-18.2, BANK, 13.4, -18.2, GALLERY, 6.4, 2.4, 'wood', 0.3));
// The open hay shed east of the floor: four posts and a roof, with hay under it.
south.push(cylinder(v3(11, 1.7, 4), 1.7, 0.22, 'wood', 'post'));
south.push(cylinder(v3(19, 1.7, 4), 1.7, 0.22, 'wood', 'post'));
south.push(block(12.4, 14.1, LANE, LANE + 0.8, 1.6, 2.6, 'hay', 'haybale'));
// Cover at the edge of the shrine's ring: a stretch of wall, and a hay cart left where the lane comes in,
// its shafts on the cobbles. A cart is as tall as a hero's chest and as wide as two, so a floor that was
// open from the gallery to the shed now has somewhere to stand in each corner.
south.push(block(5.2, 7.6, LANE, LANE + 1.1, 6.6, 7.4, 'stone', 'drystone'));
southProps.push({ kind: 'hay_cart', x: -3.6, z: 7.4, yaw: 0.35, y: LANE });
// Bales stacked two high inside the ring on the mill side, out of the way of the cart's road.
south.push(block(-4.9, -3.2, LANE, LANE + 0.8, 2.6, 3.6, 'hay', 'haybale'));
south.push(block(-4.75, -3.35, LANE + 0.8, LANE + 1.6, 2.7, 3.5, 'hay', 'haybale'));

// --------------------------------------------------------------------- a team's yard
south.push(block(-9.5, -6.5, LANE, LANE + 1.1, 45.2, 46, 'stone', 'drystone'));
south.push(block(6.5, 9.5, LANE, LANE + 1.1, 45.2, 46, 'stone', 'drystone'));
south.push(...gatehouse({ front: BASE_FRONT, depth: BASE_DEPTH, halfWidth: HALF, floor: LANE, style: 'gatewall', wallTop: 5.5 }));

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

export const HAMLET: MapDef = withProps({
  id: 'harrowmill',
  name: 'Harrowmill',
  pieces: withParts(mirrored(south, middle)),
  spawns: spawnRows(BASE_FRONT + 8.5),
  dummies: [],
  killY: -20,
  objective: {
    point: { pos: v3(0, LANE, 0), radius: 6.5 },
    tracks: bothWays([v3(0, LANE, -3.5), v3(0, LANE, -46)]),
    holds: [
      { pos: v3(0, LANE, 0), radius: 6.5 },
      { pos: v3(0, LANE, 26), radius: 5 },
      { pos: v3(0, LANE, -26), radius: 5 },
    ],
    // Through the barn, and across the west meadow.
    flanks: bothSides([v3(15, BANK, 26), v3(-13, BANK, 25)]),
  },
  // A draught just inside the barn's door from the lane, and one in the meadow behind its first wall.
  draughts: bothSides([v3(11, BANK, 25.5), v3(-19.6, BANK, 22.5)]).flat(),
}, mirroredProps(southProps, middleProps));
