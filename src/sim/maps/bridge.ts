// Vowbridge: a town built on a great stone bridge.
//
// The cart road is the street down the middle of the bridge. Houses line it on both sides. Behind
// the west houses runs the bridge's old defensive wall, with a walk along its top that looks down
// on the street and the squares. Behind the east houses a timber walk hangs low over the river,
// out of sight of both. The shrine stands in the square at the middle of the bridge, where it
// widens over the great pier. Anyone knocked over a parapet goes into the river.
//
// From the shrine the street runs between houses to a market square, opens out, and swings east through
// the toll arch, so the street beyond it is out of line with the street before. Two houses each side are
// open to fight through: the boatmen's store by the shrine's square, and the guildhall beside the arch,
// whose stair goes up to the wall walk.
//
// Written for the south half; the north half is its mirror image (see `kit.ts`).

import { type Lift, type MapDef, type Piece, type PropSpot, cylinder } from '../map';
import { v3 } from '../vec';
import { type GatehouseShape, LID, block, bothLifts, bothSides, bothWays, eased, gateDressing, gatehouse, gateWards, hoistPosts, house, mirrored, slope, spawnRows, underSlope, unseen } from './kit';
import { mirroredProps, withProps } from './props';
import { acrossEnds, bothEnds, type Place } from '../places';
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
/** The market square, where the street opens out before the toll arch (with the lanes either side, from 20). */
const MARKET = [23, 29] as const;
/** The toll arch, across the street. */
const ARCH = [29, 32] as const;
/** How far east of the street before the arch the street beyond it runs. */
const JOG = 4;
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
// The lane up to it, between the west houses and the market square: filled in under, and walled on the
// square's side as it climbs, leaving its foot open.
const westLane = slope(-4, DECK, 21.5, -12, HIGH, 21.5, 3);
south.push(westLane, ...underSlope(westLane, DECK, 'stone', 'slab', 9));
for (const [a, b] of [[-5, -7], [-7, -9.5], [-9.5, -12]] as const) {
  south.push(block(b, a, DECK, DECK + (3 * (-4 - b)) / 8 + 0.6, MARKET[0], MARKET[0] + 0.4, 'stone', 'parapet'));
}
// Where the walk passes the square it has a low kerb with gaps to drop through.
south.push(block(-12.4, -12, HIGH, HIGH + 0.9, 2.5, 5.5, 'stone', 'parapet'));
south.push(block(-12.4, -12, HIGH, HIGH + 0.9, 7, 9, 'stone', 'parapet'));
// And where it passes the market square.
south.push(block(-12.4, -12, HIGH, HIGH + 0.9, MARKET[0], 25.5, 'stone', 'parapet'));
south.push(block(-12.4, -12, HIGH, HIGH + 0.9, 27, MARKET[1], 'stone', 'parapet'));
// A stair from the walk down into the square, along the wall's foot.
south.push(slope(-10.9, DECK, 8.4, -10.9, HIGH, 1.2, 2.2));

// The river walk on the east side: boards on brackets, with a rail on the water side.
south.push(block(12, 16, LOW - 0.5, LOW, 0, ROW_END, 'wood', 'boardwalk'));
// Goods landed off the river, against the bridge on one stretch and the rail on the next, so the walk is
// no longer one straight line of sight.
south.push(block(12.1, 13.3, LOW, LOW + 1.2, 16.5, 17.7, 'wood', 'crate'));
south.push(block(12.1, 13.3, LOW, LOW + 1.2, 17.9, 19.1, 'wood', 'crate'));
south.push(block(12.15, 13.25, LOW + 1.2, LOW + 2.3, 17.1, 18.2, 'wood', 'crate'));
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
// Both stairs are filled in under, so nobody stands beneath them, and walled on the walk's side as they
// climb, leaving their foot open.
/** A stair from the river walk up to the deck along the bridge's side, `foot` and `head` its ends along z. */
const riverStair = (foot: number, head: number): Piece[] => {
  const stair = slope(13, LOW, foot, 13, DECK, head, 2);
  const at = (z: number): number => LOW + ((DECK - LOW) * Math.abs(z - foot)) / Math.abs(head - foot);
  const dir = Math.sign(head - foot);
  const out: Piece[] = [stair, ...underSlope(stair, LOW, 'stone', 'slab', 9)];
  const marks = [foot + dir, foot + dir * 3, foot + dir * 5, head];
  for (let i = 0; i + 1 < marks.length; i++) {
    const [a, b] = [marks[i]!, marks[i + 1]!];
    out.push(block(14, 14.3, LOW, at(b) + 0.6, Math.min(a, b), Math.max(a, b), 'stone', 'parapet'));
  }
  return out;
};
south.push(...riverStair(14, 7.5));
// And up from it into the forecourt at the far end.
south.push(...riverStair(37.5, ROW_END));
south.push(block(14, 16, LOW - 0.5, LOW + PARAPET, ROW_END - 0.4, ROW_END, 'wood', 'rail'));

// The square's east parapet, open where the landing comes through.
south.push(block(11.6, 12, DECK, DECK + PARAPET, 0, 5, 'stone', 'parapet'));
south.push(block(11.6, 12, DECK, DECK + PARAPET, 7.5, SQUARE, 'stone', 'parapet'));
south.push(block(14, 14.3, DECK, DECK + PARAPET, 5, 7.5, 'stone', 'parapet'));
// The landing's end is walled as well, like the rest of the deck over the river walk: a hero who ran off it
// toward the water came down against the walk's rail, pulled up onto it and went over. It hangs off the landing's
// end as the parapet beside it hangs off its side, and reaches a little down the landing's face, so that the two
// meet along a face and no light shows between them from the walk below.
south.push(block(12, 14.3, DECK - 0.3, DECK + PARAPET, 4.6, 5, 'stone', 'parapet'));

// ------------------------------------------------------------------------ the houses
// Their roofs can be stood on, by anyone who gets up there.
south.push(house(-12, -4, SQUARE, 20, 6.5, DECK));
south.push(house(JOG + 4, 12, ARCH[1], ROW_END, 7, DECK));
// The toll arch: a house built across the street, with the road running under it, east of the street's line.
south.push(house(-12, JOG - 2.75, ARCH[0], ARCH[1], 4.2, DECK, 'archside'));
south.push(house(JOG + 2.75, 12, ARCH[0], ARCH[1], 4.2, DECK, 'archside'));
south.push(house(-12, 12, ARCH[0], ARCH[1], 4, DECK + 4.2, 'archroom'));

/**
 * A wall along x (`alongZ` false) or z, from `a` to `b`, standing from `floor` to `top`, with openings in it:
 * each from `from` to `to` along the wall, and from `sill` to `head` up it.
 */
const walled = (x1: number, x2: number, z1: number, z2: number, floor: number, top: number, style: 'archside' | 'barn', openings: [number, number, number, number][]): Piece[] => {
  const alongZ = z2 - z1 > x2 - x1;
  const [a, b] = alongZ ? [z1, z2] : [x1, x2];
  const surface = style === 'barn' ? 'wood' : 'stone';
  const span = (lo: number, hi: number, y1: number, y2: number): Piece => (alongZ ? block(x1, x2, y1, y2, lo, hi, surface, style) : block(lo, hi, y1, y2, z1, z2, surface, style));
  const out: Piece[] = [];
  let at = a;
  for (const [from, to, sill, head] of [...openings].sort((p, q) => p[0] - q[0])) {
    if (from > at) out.push(span(at, from, floor, top));
    if (sill > floor) out.push(span(from, to, floor, sill));
    if (head < top) out.push(span(from, to, head, top));
    at = to;
  }
  if (b > at) out.push(span(at, b, floor, top));
  return out;
};
const DOOR = 2.6, SILL = 1.0, HEAD = 2.3;

// The boatmen's store, between the shrine's square and the street, its back over the river walk: a room to
// fight through, with a door on the square, a door on the street, and windows on the street, the lane and the river.
const STORE = { x1: 4, x2: 12, z1: SQUARE, z2: 20, top: DECK + 4.6, wall: 0.5 } as const;
{
  const S = STORE, f = DECK;
  south.push(...walled(S.x1, S.x2, S.z1, S.z1 + S.wall, f, S.top, 'barn', [[4.5, 6.5, f, f + DOOR]]));
  south.push(...walled(S.x1, S.x1 + S.wall, S.z1 + S.wall, S.z2 - S.wall, f, S.top, 'barn', [[11, 12.8, f + SILL, f + HEAD], [15.5, 17.5, f, f + DOOR]]));
  south.push(...walled(S.x2 - S.wall, S.x2, S.z1 + S.wall, S.z2 - S.wall, f, S.top, 'barn', [[15.5, 17.5, f + SILL, f + HEAD]]));
  south.push(...walled(S.x1, S.x2, S.z2 - S.wall, S.z2, f, S.top, 'barn', [[7, 9, f + SILL, f + HEAD]]));
  // A loft deck on top, its boards a hand wider than the walls, and a rail round it with two gaps: one on the river
  // side where the hoist lands its riders, and one over the street to drop down by.
  const deck = S.top, rail = deck + 1, lip = 0.05;
  south.push(block(S.x1 - lip, S.x2 + lip, deck - 0.3, deck, S.z1 - lip, S.z2 + lip, 'wood', 'deck'));
  south.push(block(S.x1 - lip, S.x2 + lip, deck, rail, S.z1 - lip, S.z1 + 0.25, 'wood', 'rail'));
  south.push(block(S.x1 - lip, S.x2 + lip, deck, rail, S.z2 - 0.25, S.z2 + lip, 'wood', 'rail'));
  for (const [z1, z2] of [[S.z1 + 0.25, 13], [15, S.z2 - 0.25]] as const) south.push(block(S.x1 - lip, S.x1 + 0.25, deck, rail, z1, z2, 'wood', 'rail'));
  for (const [z1, z2] of [[S.z1 + 0.25, 14.4], [16.4, S.z2 - 0.25]] as const) south.push(block(S.x2 - 0.25, S.x2 + lip, deck, rail, z1, z2, 'wood', 'rail'));
  // Goods inside, to fight round.
  south.push(block(7.5, 8.7, f, f + 1.2, 12.8, 14, 'wood', 'crate'));
  south.push(block(8.8, 10, f, f + 1.2, 12.8, 14, 'wood', 'crate'));
  south.push(block(8.05, 9.15, f + 1.2, f + 2.3, 12.85, 13.95, 'wood', 'crate'));
  south.push(cylinder(v3(10.6, f + 0.6, 18.6), 0.6, 0.48, 'wood', 'barrel'));
  south.push(cylinder(v3(9.6, f + 0.6, 18.8), 0.6, 0.48, 'wood', 'barrel'));
}
// The store's hoist, its rope down to the river walk: the one way up onto its loft deck, high over the square.
const LIFTS: Lift[] = [{ foot: v3(13.2, LOW, 15.4), head: v3(10.6, STORE.top, 15.4), arm: v3(11.4, STORE.top + 3, 14), post: true }];
south.push(...hoistPosts(LIFTS));

// The guildhall, beside the arch on the street beyond it: a tall hall with a door on the street and one on the
// forecourt, and a stair inside up to a door onto the wall walk, so the walk can be reached from here and
// the street behind the arch from the walk. Windows look on the arch's mouth and up the street.
const HALL = { x1: -12, x2: JOG - 4, z1: ARCH[1], z2: ROW_END, top: DECK + 6.5, wall: 0.5 } as const;
{
  const H = HALL, f = DECK;
  south.push(...walled(H.x1, H.x1 + H.wall, H.z1, H.z2, f, H.top, 'archside', [[32.5, 35, HIGH, HIGH + 2.4]]));
  south.push(...walled(H.x2 - H.wall, H.x2, H.z1, H.z2 - H.wall, f, H.top, 'archside', [[33, 35, f + SILL, f + HEAD], [36.5, 38.5, f, f + DOOR], [40.5, 42.5, f + SILL, f + HEAD]]));
  south.push(...walled(H.x1 + H.wall, H.x2, H.z2 - H.wall, H.z2, f, H.top, 'archside', [[-6.5, -4.5, f, f + DOOR], [-3.5, -2, f + SILL, f + HEAD]]));
  // Its ridge runs east and west, like the arch's beside it, so the arch's roof stands over its eave rather
  // than against its gable. The quarter metre it reaches out over the wall walk makes it longer that way, which
  // is what turns the ridge (see `roofOf`).
  south.push(block(H.x1 - 0.25, H.x2, H.top, H.top + 0.4, H.z1, H.z2, 'stone', 'roof'));
  // The stair up the west wall, walled on the hall's side as it climbs, and the landing at its head.
  const stair = slope(-10, f, 42.5, -10, HIGH, 35.5, 3);
  south.push(stair, ...underSlope(stair, f, 'stone', 'slab', 9));
  const at = (z: number): number => f + ((HIGH - f) * (42.5 - z)) / 7;
  for (const [a, b] of [[41.5, 39.5], [39.5, 37.5], [37.5, 35.5]] as const) south.push(block(-8.5, -8.1, f, at(b) + 0.6, b, a, 'stone', 'parapet'));
  south.push(block(-11.5, -8.5, f, HIGH, H.z1, 35.5, 'stone', 'slab'));
  south.push(block(-8.5, -8.2, HIGH, HIGH + 1, H.z1, 35.5, 'wood', 'rail'));
  // The guild's long table, and its barrels.
  south.push(block(-6.1, -3.5, f, f + 0.9, 38.3, 39.5, 'wood', 'crate'));
  south.push(cylinder(v3(-2.3, f + 0.6, 43), 0.6, 0.48, 'wood', 'barrel'));
}

// ----------------------------------------------------------------------- the square
// Four old statues' plinths at the corners of the shrine's ring, and a market stall's worth of cover.
south.push(block(-7.1, -5.9, DECK, DECK + 2.2, 4.9, 6.1, 'stone', 'plinth'));
south.push(block(5.9, 7.1, DECK, DECK + 2.2, 4.9, 6.1, 'stone', 'plinth'));
// A market stall against the boatmen's store, its counter to the shrine: cover from the street behind it, and
// clear of the way down to the river walk. It stands in the corner by the square's parapet, too near it for anyone
// to get behind, and well clear of the plinth: there is a body's width and half as much again between the plinth
// and the awning's corner. Nearer the plinth, legs fitted through at the counter where shoulders caught under the
// awning, and a hero carried in there was held (`tools/maps/squeeze.ts` finds such gaps). A little further from
// the parapet, the gap behind was one a body could start into and not pass.
southProps.push({ kind: 'market_stall', x: 9.7, z: 7.85, yaw: Math.PI, y: DECK });

// ------------------------------------------------------------------------ the street
south.push(block(-3.6, -2.4, DECK, DECK + 1.2, 14.4, 15.6, 'wood', 'crate'));
south.push(block(-3.7, -2.5, DECK, DECK + 1.2, 15.8, 17, 'wood', 'crate'));
south.push(cylinder(v3(3.1, DECK + 0.6, 12.2), 0.6, 0.48, 'wood', 'barrel'));
south.push(cylinder(v3(2.6, DECK + 0.6, 13.2), 0.6, 0.48, 'wood', 'barrel'));
/** Goods stacked two high against a wall, too tall to see over. */
const stack = (x1: number, x2: number, z1: number, z2: number): Piece[] => {
  const mid = (x1 + x2) / 2;
  return [
    block(x1, mid, DECK, DECK + 1.2, z1, z2, 'wood', 'crate'), block(mid, x2, DECK, DECK + 1.2, z1, z2, 'wood', 'crate'),
    block(x1 + 0.05, mid, DECK + 1.2, DECK + 2.3, z1 + 0.05, z2 - 0.05, 'wood', 'crate'), block(mid, x2 - 0.05, DECK + 1.2, DECK + 2.3, z1 + 0.05, z2 - 0.05, 'wood', 'crate'),
  ];
};
// The boatmen's goods, outside their door. With the guild's, across the street beyond the arch, they stand
// on either side of the line the cart takes, so the street can no longer be seen down from end to end.
south.push(...stack(1.9, 4, 18, 19.2));

// ---------------------------------------------------------------- the market square
// Where the street opens out before the arch, with the lane up to the wall walk on one side and the lane
// down to the river walk on the other. The road swings east across it to the arch, round the market cross.
// A rail along the lane down to the river walk, and a parapet over the walk itself.
south.push(block(4.5, 12, DECK, DECK + 1, MARKET[0], MARKET[0] + 0.3, 'wood', 'rail'));
south.push(block(11.6, 12, DECK, DECK + PARAPET, MARKET[0] + 0.3, MARKET[1], 'stone', 'parapet'));
// The market cross, on a step.
south.push(block(-2.6, -0.4, DECK, DECK + 0.45, 25.4, 27.6, 'stone', 'lowwall'));
south.push(block(-2, -1, DECK + 0.45, DECK + 3.6, 26, 27, 'stone', 'pillar'));
// Stalls against the arch and by the river parapet, and goods waiting for the toll.
southProps.push({ kind: 'market_stall', x: -7.5, z: 27.6, yaw: Math.PI, y: DECK });
southProps.push({ kind: 'market_stall', x: 9.5, z: 26.6, yaw: -Math.PI / 2, y: DECK });
south.push(block(-10.4, -9.2, DECK, DECK + 1.2, 24.4, 25.6, 'wood', 'crate'));
south.push(cylinder(v3(-6.2, DECK + 0.6, 25.2), 0.6, 0.48, 'wood', 'barrel'));
south.push(cylinder(v3(6.6, DECK + 0.6, 25.2), 0.6, 0.48, 'wood', 'barrel'));

// ------------------------------------------------------------------ the street beyond the arch
south.push(...stack(JOG - 4, 2.1, 38.9, 40.1));
south.push(block(6.8, 8, DECK, DECK + 1.2, 34.5, 35.7, 'wood', 'crate'));

// --------------------------------------------------------------------- the forecourt
south.push(block(-16, -12, UNDER, DECK, ROW_END, FORE_END, 'stone', 'slab'));
south.push(block(12, 16, UNDER, DECK, ROW_END, FORE_END, 'stone', 'slab'));
south.push(block(15.6, 16, DECK, DECK + PARAPET, ROW_END, FORE_END, 'stone', 'parapet'));
// And across the deck's edge from there to the head of the river walk's stair. Left open, a run across the
// forecourt went off that edge a metre over the walk's rail, and on over the rail into the river.
south.push(block(14, 15.6, DECK, DECK + PARAPET, ROW_END, ROW_END + 0.4, 'stone', 'parapet'));
// The stair from the forecourt up to the wall walk.
south.push(slope(-14, DECK, 51, -14, HIGH, ROW_END, 3));
// The parapet on its river side climbs with it in four steps, to the wall walk's own: each stands a parapet's
// height over the stair at its foot and two feet over it at its head. Left level, the stair rose past its top,
// and a hero walking up along that edge stepped over it into the river.
for (const [i, [foot, head]] of ([[FORE_END, 49.25], [49.25, 47.5], [47.5, 45.75], [45.75, ROW_END]] as const).entries()) {
  south.push(block(-16, -15.6, DECK, DECK + PARAPET + 0.75 * i, head, foot, 'stone', 'parapet'));
}
south.push(block(-7.5, -5.5, DECK, DECK + 1.1, 46.6, 47.5, 'stone', 'lowwall'));
south.push(block(5.5, 7.5, DECK, DECK + 1.1, 46.6, 47.5, 'stone', 'lowwall'));

// --------------------------------------------------------------------- the gatehouse
// The front wall with its great gate and a door either side, and the court behind where a team starts.
// It stands on a bastion that rises from the bank.
south.push(block(-17.5, 17.5, BED, DECK, FORE_END, BASE_END + 1.5, 'stone', 'slab'));
/** The team's gatehouse at this end, and (mirrored) the other team's. */
const GATE: GatehouseShape = { front: FORE_END, depth: BASE_END - FORE_END, halfWidth: 16, floor: DECK, style: 'gatewall' };
south.push(...gatehouse(GATE));
// Racks and goods in the court, where the team starts and comes back to mend.
const dressing = gateDressing(GATE, 'armoury');
south.push(...dressing.pieces);
southProps.push(...dressing.props);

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

/** The cart's road for the team whose gate is in the south: up the street, across the market square to the arch, and on. */
const ROAD = eased([v3(0, DECK, 3), v3(0, DECK, 20.5), v3(JOG, DECK, 26.5), v3(JOG, DECK, 44), v3(0, DECK, 47.5), v3(0, DECK, 49)], 1.4);

// --------------------------------------------------------------------- what it is called
/** The places players call by name. The high ones first: the wall walk, the lookout, the store's loft deck. */
const PLACES: Place[] = [
  ...acrossEnds([{ name: 'Lookout', x: [-12.5, -9.5], z: [0, 1.5], y: [HIGH - 0.5, HIGH + 3] }]),
  ...bothEnds([
    { name: 'Wall Walk', x: [-16, -12], z: [0, FORE_END], y: [HIGH - 0.5, HIGH + 3] },
    { name: 'Store Loft', x: [STORE.x1, STORE.x2], z: [STORE.z1, STORE.z2], y: [STORE.top - 0.5, STORE.top + 3] },
    { name: 'River Walk', x: [12, 17], z: [0, FORE_END], y: [LOW - 1, DECK - 0.5] },
  ]),
  ...acrossEnds([{ name: 'Shrine Square', x: [-12, 12], z: [0, SQUARE] }]),
  ...bothEnds([
    { name: "Boatmen's Store", x: [STORE.x1, STORE.x2], z: [STORE.z1, STORE.z2] },
    { name: 'Street', x: [-12, STORE.x1], z: [SQUARE, 20] },
    { name: 'Market Square', x: [-12, 12], z: [20, ARCH[0]] },
    { name: 'Toll Arch', x: [-12, 12], z: [ARCH[0], ARCH[1]] },
    { name: 'Guildhall', x: [HALL.x1, HALL.x2], z: [HALL.z1, HALL.z2] },
    { name: 'Gate Street', x: [HALL.x2, 12], z: [ARCH[1], ROW_END] },
    { name: 'Forecourt', x: [-16, 16], z: [ROW_END, FORE_END] },
    { name: 'Gate', x: [-17.5, 17.5], z: [FORE_END, BASE_END + 2] },
  ]),
];

export const BRIDGE: MapDef = withProps({
  id: 'vowbridge',
  name: 'Vowbridge',
  pieces: withParts(mirrored(south, middle)),
  wards: gateWards(GATE),
  spawns: spawnRows(60.5, DECK),
  dummies: [],
  killY: BRIDGE_WATER + 0.6,
  deadlyFall: true,
  objective: {
    point: { pos: v3(0, DECK, 0), radius: 6 },
    tracks: bothWays(ROAD.map((p) => v3(p.x, p.y, -p.z))),
    holds: [
      { pos: v3(0, DECK, 0), radius: 6 },
      // In the market square.
      { pos: v3(0, DECK, 25.5), radius: 5 },
      { pos: v3(0, DECK, -25.5), radius: 5 },
    ],
    // The wall walk, and the river walk.
    flanks: bothSides([v3(-14, HIGH, 14), v3(14, LOW, 24)]),
  },
  // A draught on the wall walk where the lane comes up to it, and one on the river walk where the lane comes down.
  draughts: bothSides([v3(-14.2, HIGH, 23.8), v3(14.6, LOW, 20.8)]).flat(),
  lifts: bothLifts(LIFTS),
  places: PLACES,
}, mirroredProps(southProps));
