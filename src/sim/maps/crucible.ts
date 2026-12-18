// The Ashen Crucible: a ~205 m multi-tier volcanic-cathedral sanctuary built for
// Siege of the Ashen Crown (Co-op 1-5) and Crownfall (PvPvE 3v3vBoss), while remaining
// fully playable in Oathfire's standard objective modes.
//
// Mirrored across z = 0: Sunsworn Keepers stage in the south gatehouse (z > 0), and
// Cinderbound Pact / Co-op flank stage in the north gatehouse (z < 0). Flanking both
// sides of the central nave are the West Wing (Kiln Aqueduct) and East Wing (Ossuary
// Cloister), housing the two Oath Seals, overlooked by four elevated Upper Galleries
// reached by stone stairs, four rope lifts, and four thermal updrafts. In the heart of
// the cathedral sits the Sanctum Throne platform ringed by a recessed lava moat.

import { type Lift, type MapDef, type Piece, type PropSpot } from '../map';
import { acrossEnds, bothEnds, type Place } from '../places';
import { type V3, v3 } from '../vec';
import {
  type GatehouseShape,
  LID,
  block,
  bothLifts,
  bothSides,
  bothWays,
  capped,
  cheeks,
  eased,
  gateDressing,
  gatehouse,
  gateWards,
  hoistPosts,
  mirrored,
  slope,
  spawnRows,
  underSlope,
  unseen,
} from './kit';
import { mirroredProps, withProps } from './props';
import { withParts } from './shapes';

/** Recessed magma surface below the sanctum moat and nave flumes. */
export const CRUCIBLE_LAVA_Y = -4.5;
const KILL_Y = -3.8;
const UNDER = -6.0;
const FLOOR = 0;
const THRONE = 0.8;
const GALLERY = 4.2;
const PARAPET = 1.2;

const THRONE_HALF = 15;
const MOAT_OUTER = 23;
const WING_OUTER = 33;
const NAVE_HALF = 11;
const CROSS_INNER_Z = 33;
const CROSS_OUTER_Z = 46;
const WING_END = 56;
const APPROACH_END = 76;
const FORE_END = 86;
const BASE_DEPTH = 15;
const BASE_END = FORE_END + BASE_DEPTH; // 101 -> total masonry span ~205 m (-102.5..102.5)

export interface CruciblePillarCover {
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
  baseY: number;
  topY: number;
}

export interface CrucibleLayout {
  sealWest: V3;
  sealEast: V3;
  boonDais: V3;
  bossThrone: V3;
  updrafts: [V3, V3, V3, V3];
  lavaVents: [V3, V3, V3, V3];
  extractionBeacon: V3;
  sanctumPillars: [CruciblePillarCover, CruciblePillarCover, CruciblePillarCover, CruciblePillarCover];
  throneRadius: number;
  lavaY: number;
  floorY: number;
  throneY: number;
  galleryY: number;
  updraftRadius: number;
  updraftHeight: number;
  lavaVentRadius: number;
}

export const CRUCIBLE_LAYOUT: CrucibleLayout = {
  sealWest: v3(-28, FLOOR, 0),
  sealEast: v3(28, FLOOR, 0),
  boonDais: v3(0, FLOOR, 27),
  bossThrone: v3(0, THRONE, 0),
  updrafts: [
    v3(-14, FLOOR, 25.5),
    v3(14, FLOOR, 25.5),
    v3(-14, FLOOR, -25.5),
    v3(14, FLOOR, -25.5),
  ],
  lavaVents: [
    v3(-12.5, THRONE, 12.5),
    v3(12.5, THRONE, 12.5),
    v3(-12.5, THRONE, -12.5),
    v3(12.5, THRONE, -12.5),
  ],
  extractionBeacon: v3(0, THRONE, 0),
  sanctumPillars: [
    { x: -8.5, z: 8.5, halfX: 1.1, halfZ: 1.1, baseY: THRONE, topY: THRONE + 6.8 },
    { x: 8.5, z: 8.5, halfX: 1.1, halfZ: 1.1, baseY: THRONE, topY: THRONE + 6.8 },
    { x: -8.5, z: -8.5, halfX: 1.1, halfZ: 1.1, baseY: THRONE, topY: THRONE + 6.8 },
    { x: 8.5, z: -8.5, halfX: 1.1, halfZ: 1.1, baseY: THRONE, topY: THRONE + 6.8 },
  ],
  throneRadius: 13.5,
  lavaY: CRUCIBLE_LAVA_Y,
  floorY: FLOOR,
  throneY: THRONE,
  galleryY: GALLERY,
  updraftRadius: 2.2,
  updraftHeight: 6.8,
  lavaVentRadius: 2.4,
};

const south: Piece[] = [];
const middle: Piece[] = [];
const southProps: PropSpot[] = [];

// ------------------------------------------------------------------ central sanctum throne
// Broad basalt arena surrounded on all four sides by the recessed lava moat.
south.push(block(-THRONE_HALF, THRONE_HALF, UNDER, THRONE, 0, THRONE_HALF, 'stone', 'slab'));

// Four sightline-breaking cathedral basalt pillars (two in south, mirrored to north).
// Players duck behind these during Malrik's sweeping 360-degree Solar Beam.
for (const sx of [-1, 1]) {
  south.push(block(sx * 8.5 - 1.1, sx * 8.5 + 1.1, THRONE, THRONE + 6.8, 7.4, 9.6, 'stone', 'pillar'));
}

// Low sanctum edge parapets protecting the approaches near the bridges while leaving the
// diagonal moat corners open as knockback ring-out zones near the four lava vents.
for (const sx of [-1, 1]) {
  const x1 = sx < 0 ? -10.5 : 4.5;
  const x2 = sx < 0 ? -4.5 : 10.5;
  south.push(block(x1, x2, THRONE, THRONE + PARAPET, THRONE_HALF - 0.4, THRONE_HALF, 'stone', 'parapet'));
  const px1 = sx < 0 ? -THRONE_HALF : THRONE_HALF - 0.4;
  const px2 = sx < 0 ? -THRONE_HALF + 0.4 : THRONE_HALF;
  south.push(block(px1, px2, THRONE, THRONE + PARAPET, 4.5, 10.5, 'stone', 'parapet'));
}

// ------------------------------------------------------------------ four sanctum causeway bridges
// South (and mirrored north) grand causeway bridging the lava moat from nave to throne.
const southBridge = slope(0, FLOOR, MOAT_OUTER, 0, THRONE, THRONE_HALF, 9);
south.push(
  block(-4.5, 4.5, UNDER, FLOOR, THRONE_HALF, MOAT_OUTER, 'stone', 'pier'),
  southBridge,
  ...underSlope(southBridge, FLOOR, 'stone', 'slab', 6),
);
for (const sx of [-1, 1]) {
  const x1 = sx < 0 ? -4.9 : 4.5;
  const x2 = sx < 0 ? -4.5 : 4.9;
  south.push(block(x1, x2, FLOOR, THRONE + PARAPET, THRONE_HALF, MOAT_OUTER, 'stone', 'parapet'));
}

// West and east wing bridges straddling z = 0, connecting the Seal wings straight to the throne.
for (const sx of [-1, 1]) {
  const bridge = slope(sx * MOAT_OUTER, FLOOR, 0, sx * THRONE_HALF, THRONE, 0, 9);
  const bx1 = sx < 0 ? -MOAT_OUTER : THRONE_HALF;
  const bx2 = sx < 0 ? -THRONE_HALF : MOAT_OUTER;
  middle.push(
    block(bx1, bx2, UNDER, FLOOR, -4.5, 4.5, 'stone', 'pier'),
    bridge,
    ...underSlope(bridge, FLOOR, 'stone', 'slab', 6),
    block(bx1, bx2, FLOOR, THRONE + PARAPET, -4.9, -4.5, 'stone', 'parapet'),
    block(bx1, bx2, FLOOR, THRONE + PARAPET, 4.5, 4.9, 'stone', 'parapet'),
  );
}

// ------------------------------------------------------------------ west wing (Kiln Aqueduct) & east wing (Ossuary Cloister)
for (const sx of [-1, 1]) {
  const wx1 = sx < 0 ? -WING_OUTER : MOAT_OUTER;
  const wx2 = sx < 0 ? -MOAT_OUTER : WING_OUTER;
  south.push(block(wx1, wx2, UNDER, FLOOR, 0, WING_END, 'stone', 'slab'));

  // Outer cathedral sanctuary walls along both wings.
  const wallX1 = sx < 0 ? -WING_OUTER - 1.2 : WING_OUTER;
  const wallX2 = sx < 0 ? -WING_OUTER : WING_OUTER + 1.2;
  south.push(...capped(block(wallX1, wallX2, FLOOR, FLOOR + 8, 0, WING_END, 'stone', 'wall')));
  // South closing wall at the end of each wing (wings flow into the nave via both crosswalks).
  south.push(...capped(block(sx < 0 ? -WING_OUTER - 1.2 : MOAT_OUTER, sx < 0 ? -MOAT_OUTER : WING_OUTER + 1.2, FLOOR, FLOOR + 8, WING_END, WING_END + 1.2, 'stone', 'wall')));

  // Parapet facing the recessed lava moat alongside each wing (between the wing bridge and inner crosswalk).
  const moatEdge1 = sx < 0 ? -MOAT_OUTER - 0.4 : MOAT_OUTER;
  const moatEdge2 = sx < 0 ? -MOAT_OUTER : MOAT_OUTER + 0.4;
  south.push(block(moatEdge1, moatEdge2, FLOOR, FLOOR + PARAPET, 4.9, MOAT_OUTER, 'stone', 'parapet'));
  // Parapet facing the recessed lava flume between inner and outer crosswalks.
  south.push(block(moatEdge1, moatEdge2, FLOOR, FLOOR + PARAPET, CROSS_INNER_Z, CROSS_OUTER_Z, 'stone', 'parapet'));

  // Jogged sightline-breaking pillars and low cover down each wing (keeping Seal courts z in [-8, 8]
  // and healing draught spots at (±30.5, 28) completely clear).
  const p1x = sx * 26.4;
  south.push(block(p1x - 0.8, p1x + 0.8, FLOOR, FLOOR + 5.8, 11.5, 13.1, 'stone', 'pillar'));
  const low1x1 = sx < 0 ? -31.2 : 28.8;
  const low1x2 = sx < 0 ? -28.8 : 31.2;
  south.push(block(low1x1, low1x2, FLOOR, FLOOR + 1.2, 18.0, 19.0, 'stone', 'lowwall'));

  const p2x = sx * 29.7;
  south.push(block(p2x - 0.8, p2x + 0.8, FLOOR, FLOOR + 5.8, 36.5, 38.1, 'stone', 'pillar'));
  const low2x1 = sx < 0 ? -26.8 : 24.8;
  const low2x2 = sx < 0 ? -24.8 : 26.8;
  south.push(block(low2x1, low2x2, FLOOR, FLOOR + 1.2, 44.5, 45.5, 'stone', 'lowwall'));
}

// ------------------------------------------------------------------ central nave, crosswalks & lava flumes
south.push(block(-NAVE_HALF, NAVE_HALF, UNDER, FLOOR, MOAT_OUTER, WING_END, 'stone', 'slab'));

// Moat-facing parapets at the brow of the nave, either side of the grand causeway.
for (const sx of [-1, 1]) {
  const x1 = sx < 0 ? -NAVE_HALF : 4.5;
  const x2 = sx < 0 ? -4.5 : NAVE_HALF;
  south.push(block(x1, x2, FLOOR, FLOOR + PARAPET, MOAT_OUTER, MOAT_OUTER + 0.4, 'stone', 'parapet'));
  // Flume-facing parapets along the nave between inner and outer crosswalks.
  const fx1 = sx < 0 ? -NAVE_HALF : NAVE_HALF - 0.4;
  const fx2 = sx < 0 ? -NAVE_HALF + 0.4 : NAVE_HALF;
  south.push(block(fx1, fx2, FLOOR, FLOOR + PARAPET, CROSS_INNER_Z, CROSS_OUTER_Z, 'stone', 'parapet'));
}

// Inner Crosswalk (z 23..33) and Outer Crosswalk (z 46..56) linking the nave to both wings,
// with a recessed glowing lava flume between them (z 33..46).
for (const sx of [-1, 1]) {
  const cx1 = sx < 0 ? -MOAT_OUTER : NAVE_HALF;
  const cx2 = sx < 0 ? -NAVE_HALF : MOAT_OUTER;
  south.push(block(cx1, cx2, UNDER, FLOOR, MOAT_OUTER, CROSS_INNER_Z, 'stone', 'slab'));
  south.push(block(cx1, cx2, UNDER, FLOOR, CROSS_OUTER_Z, WING_END, 'stone', 'slab'));

  // Parapet along the moat side of the inner crosswalk (protecting thermal updraft pad at ±14, 25.5).
  south.push(block(cx1, cx2, FLOOR, FLOOR + PARAPET, MOAT_OUTER, MOAT_OUTER + 0.4, 'stone', 'parapet'));
  // Parapet along the flume side of the inner crosswalk.
  south.push(block(cx1, cx2, FLOOR, FLOOR + PARAPET, CROSS_INNER_Z - 0.4, CROSS_INNER_Z, 'stone', 'parapet'));

  // Parapet along the flume side of the outer crosswalk, leaving the gallery stair foot (±18.5..±21.5) open.
  const innerSeg1 = sx < 0 ? -18.5 : NAVE_HALF;
  const innerSeg2 = sx < 0 ? -NAVE_HALF : 18.5;
  const outerSeg1 = sx < 0 ? -MOAT_OUTER : 21.5;
  const outerSeg2 = sx < 0 ? -21.5 : MOAT_OUTER;
  south.push(block(innerSeg1, innerSeg2, FLOOR, FLOOR + PARAPET, CROSS_OUTER_Z, CROSS_OUTER_Z + 0.4, 'stone', 'parapet'));
  south.push(block(outerSeg1, outerSeg2, FLOOR, FLOOR + PARAPET, CROSS_OUTER_Z, CROSS_OUTER_Z + 0.4, 'stone', 'parapet'));

  // South wall closing the outer crosswalk where the approach narrows to the forecourt.
  const close1 = sx < 0 ? -MOAT_OUTER : 12;
  const close2 = sx < 0 ? -12 : MOAT_OUTER;
  south.push(...capped(block(close1, close2, FLOOR, FLOOR + 8, WING_END, WING_END + 1.2, 'stone', 'wall')));
}

// Jogged sightline-breaking nave pillars (kept well clear of the eased central cart track).
south.push(block(-5.0, -3.0, FLOOR, FLOOR + 6.5, 32.5, 34.5, 'stone', 'pillar'));
south.push(block(7.5, 9.3, FLOOR, FLOOR + 6.5, 32.5, 34.5, 'stone', 'pillar'));
south.push(block(3.0, 5.0, FLOOR, FLOOR + 6.5, 47.0, 49.0, 'stone', 'pillar'));
south.push(block(-9.3, -7.5, FLOOR, FLOOR + 6.5, 47.0, 49.0, 'stone', 'pillar'));

// Fire-bowl plinths flanking the Boon Dais overlooking the Sanctum Throne, plus guardian statues.
for (const sx of [-1, 1]) {
  const px = sx * 6.8;
  south.push(block(px - 0.5, px + 0.5, FLOOR, FLOOR + 2.0, 26.2, 27.2, 'stone', 'plinth'));
  southProps.push({ kind: 'statue_knight', x: sx * 6.2, z: 24.6, yaw: Math.PI, y: FLOOR });
}

// ------------------------------------------------------------------ upper galleries & 4 rope lifts
// Two elevated overlook galleries on each half (four total), overlooking the Sanctum Throne,
// the inner crosswalk, and both flanking wings. Reached by stone stairs, four rope lifts, or
// the thermal updrafts positioned in open air just beside each gallery's inner lip.
const LIFTS: Lift[] = [
  { foot: v3(-24.4, FLOOR, 24.5), head: v3(-21.4, GALLERY, 24.5), arm: v3(-22.0, GALLERY + 3.0, 23.2), post: true },
  { foot: v3(24.4, FLOOR, 24.5), head: v3(21.4, GALLERY, 24.5), arm: v3(22.0, GALLERY + 3.0, 23.2), post: true },
];
south.push(...hoistPosts(LIFTS));

for (const sx of [-1, 1]) {
  const gx1 = sx < 0 ? -MOAT_OUTER : 17;
  const gx2 = sx < 0 ? -17 : MOAT_OUTER;
  // Elevated gallery deck (3.6 m clearance above the inner crosswalk floor below).
  south.push(block(gx1, gx2, GALLERY - 0.6, GALLERY, 18, 36, 'stone', 'slab'));

  // Structural piers at the four corners of each gallery deck.
  const outerPier1 = sx < 0 ? -MOAT_OUTER : MOAT_OUTER - 1.2;
  const outerPier2 = sx < 0 ? -MOAT_OUTER + 1.2 : MOAT_OUTER;
  const innerPier1 = sx < 0 ? -18.2 : 17;
  const innerPier2 = sx < 0 ? -17 : 18.2;
  south.push(block(outerPier1, outerPier2, UNDER, GALLERY - 0.6, 18, 19.2, 'stone', 'pier'));
  south.push(block(innerPier1, innerPier2, UNDER, GALLERY - 0.6, 18, 19.2, 'stone', 'pier'));
  south.push(block(outerPier1, outerPier2, UNDER, GALLERY - 0.6, 34.8, 36, 'stone', 'pier'));
  south.push(block(innerPier1, innerPier2, UNDER, GALLERY - 0.6, 34.8, 36, 'stone', 'pier'));

  // Gallery parapets: solid on the moat-facing north edge; drop-down openings on the nave & wing sides.
  south.push(block(gx1, gx2, GALLERY, GALLERY + 1.0, 18, 18.4, 'stone', 'parapet'));
  const innerWall1 = sx < 0 ? -17.4 : 17;
  const innerWall2 = sx < 0 ? -17 : 17.4;
  south.push(block(innerWall1, innerWall2, GALLERY, GALLERY + 1.0, 18.4, 24.5, 'stone', 'parapet'));
  south.push(block(innerWall1, innerWall2, GALLERY, GALLERY + 1.0, 29.5, 36, 'stone', 'parapet'));

  const outerWall1 = sx < 0 ? -MOAT_OUTER : MOAT_OUTER - 0.4;
  const outerWall2 = sx < 0 ? -MOAT_OUTER + 0.4 : MOAT_OUTER;
  south.push(block(outerWall1, outerWall2, GALLERY, GALLERY + 1.0, 18.4, 22.5, 'stone', 'parapet'));
  south.push(block(outerWall1, outerWall2, GALLERY, GALLERY + 1.0, 26.5, 36, 'stone', 'parapet'));

  // South parapet on either side of the staircase landing (±18.5..±21.5).
  const sPar1 = sx < 0 ? -MOAT_OUTER : 21.5;
  const sPar2 = sx < 0 ? -21.5 : MOAT_OUTER;
  const sPar3 = sx < 0 ? -18.5 : 17;
  const sPar4 = sx < 0 ? -17 : 18.5;
  south.push(block(sPar1, sPar2, GALLERY, GALLERY + 1.0, 35.6, 36, 'stone', 'parapet'));
  south.push(block(sPar3, sPar4, GALLERY, GALLERY + 1.0, 35.6, 36, 'stone', 'parapet'));

  // Stone staircase bridging over the lava flume from Outer Crosswalk (z=46) up to Upper Gallery (z=36).
  const stairX = sx * 20;
  const stair = slope(stairX, FLOOR, CROSS_OUTER_Z, stairX, GALLERY, 36, 3);
  south.push(
    block(stairX - 1.5, stairX + 1.5, UNDER, FLOOR, 36, CROSS_OUTER_Z, 'stone', 'pier'),
    stair,
    ...underSlope(stair, FLOOR, 'stone', 'slab', 10),
    ...cheeks(stair, FLOOR, [-1, 1], 'parapet'),
  );
}

// ------------------------------------------------------------------ forecourt approach & triumphal arch
south.push(block(-12, 12, UNDER, FLOOR, WING_END, APPROACH_END, 'stone', 'slab'));
for (const sx of [-1, 1]) {
  const x1 = sx < 0 ? -13.2 : 12;
  const x2 = sx < 0 ? -12 : 13.2;
  south.push(...capped(block(x1, x2, FLOOR, FLOOR + 7.5, WING_END, APPROACH_END, 'stone', 'wall')));
}

// Triumphal sanctuary arch at z 64..66.5 with a wide central roadway and flanking pedestrian doors.
for (const [x1, x2] of [
  [-12, -9.5],
  [-7.2, -4.5],
  [4.5, 7.2],
  [9.5, 12],
] as const) {
  south.push(...capped(block(x1, x2, FLOOR, FLOOR + 8.5, 64, 66.5, 'stone', 'archside')));
}
south.push(...capped(block(-4.5, 4.5, FLOOR + 5.2, FLOOR + 8.5, 64, 66.5, 'stone', 'lintel')));
south.push(...capped(block(-9.5, -7.2, FLOOR + 3.2, FLOOR + 8.5, 64, 66.5, 'stone', 'archside')));
south.push(...capped(block(7.2, 9.5, FLOOR + 3.2, FLOOR + 8.5, 64, 66.5, 'stone', 'archside')));

// Low cover walls in the forecourt approach.
south.push(block(-7.5, -5.5, FLOOR, FLOOR + 1.2, 70.5, 71.3, 'stone', 'lowwall'));
south.push(block(5.5, 7.5, FLOOR, FLOOR + 1.2, 70.5, 71.3, 'stone', 'lowwall'));

// ------------------------------------------------------------------ staging apron & mirrored gatehouses
south.push(block(-16, 16, UNDER, FLOOR, APPROACH_END, FORE_END, 'stone', 'slab'));
for (const sx of [-1, 1]) {
  const x1 = sx < 0 ? -17.5 : 16;
  const x2 = sx < 0 ? -16 : 17.5;
  south.push(...capped(block(x1, x2, FLOOR, FLOOR + 7.5, APPROACH_END, FORE_END, 'stone', 'wall')));
  const shoulder1 = sx < 0 ? -17.5 : 12;
  const shoulder2 = sx < 0 ? -12 : 17.5;
  south.push(...capped(block(shoulder1, shoulder2, FLOOR, FLOOR + 7.5, APPROACH_END - 1.2, APPROACH_END, 'stone', 'wall')));
  // Flanking fire-bowl plinths outside the staging gate.
  const px = sx * 7.2;
  south.push(block(px - 0.55, px + 0.55, FLOOR, FLOOR + 2.0, 80.2, 81.3, 'stone', 'plinth'));
}

// Gatehouse bastion slab and mirrored gatehouse enclosure + armoury dressing.
south.push(block(-17.5, 17.5, UNDER, FLOOR, FORE_END, BASE_END + 1.5, 'stone', 'slab'));
const GATE: GatehouseShape = {
  front: FORE_END,
  depth: BASE_DEPTH,
  halfWidth: 16,
  floor: FLOOR,
  style: 'gatewall',
};
south.push(...gatehouse(GATE));
const dressing = gateDressing(GATE, 'armoury');
south.push(...dressing.pieces);
southProps.push(...dressing.props);

// Overhead containment lid.
middle.push(unseen(-40, 40, LID, LID + 1, -BASE_END - 5, BASE_END + 5));

// ------------------------------------------------------------------ objective cart road
// Runs from the Sanctum Throne down the grand causeway, weaves smoothly past the jogged nave
// pillars, through the triumphal arch, and ends 3.5 m clear of the opposing staging gate.
const ROAD = eased(
  [
    v3(0, THRONE, 3),
    v3(0, THRONE, THRONE_HALF),
    v3(0, FLOOR, MOAT_OUTER),
    v3(0, FLOOR, 26),
    v3(3.5, FLOOR, 33.5),
    v3(3.5, FLOOR, 39),
    v3(-3.5, FLOOR, 48),
    v3(0, FLOOR, 56),
    v3(0, FLOOR, 82.5),
  ],
  1.6,
);

// ------------------------------------------------------------------ named places
// High places first so elevated Upper Gallery nodes resolve before ground floors below them.
const PLACES: Place[] = [
  ...bothEnds([
    { name: 'West Gallery', x: [-MOAT_OUTER - 0.5, -16.5], z: [17.5, CROSS_OUTER_Z + 0.5], y: [2.0, GALLERY + 4] },
    { name: 'East Gallery', x: [16.5, MOAT_OUTER + 0.5], z: [17.5, CROSS_OUTER_Z + 0.5], y: [2.0, GALLERY + 4] },
  ]),
  ...acrossEnds([
    { name: 'Sanctum Throne', x: [-THRONE_HALF - 0.5, THRONE_HALF + 0.5], z: [0, THRONE_HALF + 0.5] },
    { name: 'West Bridge', x: [-MOAT_OUTER - 0.5, -THRONE_HALF + 0.5], z: [0, 5.2] },
    { name: 'East Bridge', x: [THRONE_HALF - 0.5, MOAT_OUTER + 0.5], z: [0, 5.2] },
    { name: 'Kiln Aqueduct', x: [-WING_OUTER - 0.5, -MOAT_OUTER + 0.5], z: [0, 14] },
    { name: 'Ossuary Cloister', x: [MOAT_OUTER - 0.5, WING_OUTER + 0.5], z: [0, 14] },
  ]),
  ...bothEnds([
    { name: 'Causeway', x: [-5.2, 5.2], z: [THRONE_HALF, MOAT_OUTER + 0.5] },
    { name: 'Kiln Flank', x: [-WING_OUTER - 0.5, -MOAT_OUTER + 0.5], z: [14, WING_END + 0.5] },
    { name: 'Ossuary Flank', x: [MOAT_OUTER - 0.5, WING_OUTER + 0.5], z: [14, WING_END + 0.5] },
    { name: 'Kiln Crossing', x: [-MOAT_OUTER - 0.5, -NAVE_HALF + 0.5], z: [MOAT_OUTER - 0.5, WING_END + 0.5] },
    { name: 'Ossuary Crossing', x: [NAVE_HALF - 0.5, MOAT_OUTER + 0.5], z: [MOAT_OUTER - 0.5, WING_END + 0.5] },
    { name: 'Nave', x: [-NAVE_HALF - 0.5, NAVE_HALF + 0.5], z: [MOAT_OUTER - 0.5, WING_END + 0.5] },
    { name: 'Forecourt', x: [-17, 17], z: [WING_END, FORE_END] },
    { name: 'Gate', x: [-18, 18], z: [FORE_END, BASE_END + 2] },
  ]),
];

export const CRUCIBLE: MapDef = withProps(
  {
    id: 'crucible',
    name: 'The Ashen Crucible',
    pieces: withParts(mirrored(south, middle)),
    wards: gateWards(GATE),
    spawns: spawnRows(FORE_END + 9.5, FLOOR),
    dummies: [],
    killY: KILL_Y,
    deadlyFall: true,
    objective: {
      point: { pos: v3(0, THRONE, 0), radius: 6.5 },
      tracks: bothWays(ROAD.map((p) => v3(p.x, p.y, -p.z))),
      holds: [
        { pos: v3(0, THRONE, 0), radius: 6.5 },
        { pos: v3(0, FLOOR, 41), radius: 5 },
        { pos: v3(0, FLOOR, -41), radius: 5 },
      ],
      flanks: bothSides([v3(-28, FLOOR, 28), v3(28, FLOOR, 28)]),
    },
    draughts: bothSides([v3(-30.5, FLOOR, 28), v3(30.5, FLOOR, 28)]).flat(),
    lifts: bothLifts(LIFTS),
    places: PLACES,
  },
  mirroredProps(southProps),
);
