// Helpers for laying out a match map: pieces given by their edges rather than their middles, and a
// way to write one team's half and have the other's follow as its mirror image.
//
// Every match map is the same from either end. The map is written for the south half (z above 0,
// team 0's side) and `mirrored` adds the north half, so neither team can be given the better ground
// by a slip of the hand.

import { type BoxPiece, type Lift, type Piece, type PieceStyle, type PropSpot, type SpawnPoint, type Surface, type Ward, box, cylinder, ramp } from '../map';
import { type V3, v3 } from '../vec';

/** Nothing may climb past this height. */
export const LID = 46;

/** A box from its edges: west to east, bottom to top, north to south. */
export const block = (x1: number, x2: number, y1: number, y2: number, z1: number, z2: number, surface: Surface, style: PieceStyle): BoxPiece =>
  box(v3((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2), v3(Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, Math.abs(z2 - z1) / 2), surface, style);

/** An unseen wall or lid. */
export const unseen = (x1: number, x2: number, y1: number, y2: number, z1: number, z2: number): BoxPiece =>
  block(x1, x2, y1, y2, z1, z2, 'stone', 'barrier');

/**
 * Something nobody is meant to stand on: the piece itself, and an unseen block from its top to the lid.
 * Kept for the walls round each team's start, and for towers too tall for anyone to reach the top of.
 */
export const capped = (piece: BoxPiece): Piece[] => {
  const top = piece.pos.y + piece.half.y;
  return [piece, unseen(piece.pos.x - piece.half.x, piece.pos.x + piece.half.x, top, LID, piece.pos.z - piece.half.z, piece.pos.z + piece.half.z)];
};

/**
 * A building as one solid block. The renderer puts a pitched roof and a chimney on it, and `withParts`
 * (`shapes.ts`) gives the rules the same roof to stand on.
 */
export const house = (x1: number, x2: number, z1: number, z2: number, height: number, floor = 0, style: PieceStyle = 'house'): BoxPiece =>
  block(x1, x2, floor, floor + height, z1, z2, 'stone', style);

/** A slope whose walking surface runs from the middle of its foot to the middle of its head. */
export const slope = (fromX: number, fromY: number, fromZ: number, toX: number, toY: number, toZ: number, width: number, surface: Surface = 'stone', thickness = 0.4): BoxPiece =>
  ramp(v3(fromX, fromY, fromZ), v3(toX, toY, toZ), width, surface, thickness);

const flip = (p: V3): V3 => v3(p.x, p.y, -p.z);

/** The same piece on the other side of the middle line (z = 0). Only pieces that stand square to the map, and ramps, can be mirrored. */
const mirrorPiece = (piece: Piece): Piece => {
  if (piece.shape === 'cylinder') return cylinder(flip(piece.pos), piece.halfHeight, piece.radius, piece.surface, piece.style);
  if (piece.ramp) {
    const made = ramp(flip(piece.ramp.from), flip(piece.ramp.to), piece.ramp.width, piece.surface, piece.half.y * 2);
    return { ...made, style: piece.style };
  }
  return { ...piece, pos: flip(piece.pos) };
};

/** The south half's pieces and their mirror images. A piece that straddles the middle line is given once, in `middle`. */
export const mirrored = (south: Piece[], middle: Piece[] = []): Piece[] => [...middle, ...south, ...south.map(mirrorPiece)];

/**
 * Five starting places in a row for each team: team 0 in the south looking north, team 1 its mirror image.
 * The first place is the player's own in a match against bots. It stands in line with a side door of the
 * gatehouse, so that walking straight on leads out; the place behind the screen is the last to be filled.
 */
export const spawnRows = (z: number, y = 0, xs: readonly number[] = [-10.25, 10.25, -6, 6, 0]): SpawnPoint[] => [
  ...xs.map((x) => ({ pos: v3(x, y, z), yaw: 0, team: 0 })),
  ...xs.map((x) => ({ pos: v3(x, y, -z), yaw: Math.PI, team: 1 })),
];

/** A road for the cart from the middle to the north gate, and its mirror image to the south gate. */
export const bothWays = (north: V3[]): [V3[], V3[]] => [north, north.map(flip)];

/**
 * A road with its corners eased: each turn is taken over `r` metres either side of the corner, in two half
 * turns, so the cart swings round it rather than snapping from one heading to the next. A point where the
 * road only changes slope, at the head or foot of a ramp, is kept as it is: the cart tips over it on its
 * own (see `Road.tilt`), and easing it would cut through the ground at the brow.
 */
export const eased = (points: V3[], r: number): V3[] => {
  const out: V3[] = [points[0]!];
  for (let i = 1; i + 1 < points.length; i++) {
    const a = points[i - 1]!, p = points[i]!, b = points[i + 1]!;
    const turn = (p.x - a.x) * (b.z - p.z) - (p.z - a.z) * (b.x - p.x);
    if (Math.abs(turn) < 1e-6) {
      out.push(p);
      continue;
    }
    const toward = (q: V3): V3 => {
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      return v3(p.x + ((q.x - p.x) * r) / d, p.y + ((q.y - p.y) * r) / d, p.z + ((q.z - p.z) * r) / d);
    };
    const inA = toward(a), outB = toward(b);
    out.push(inA, v3((inA.x + 2 * p.x + outB.x) / 4, (inA.y + 2 * p.y + outB.y) / 4, (inA.z + 2 * p.z + outB.z) / 4), outB);
  }
  out.push(points[points.length - 1]!);
  return out;
};

/** Spots on the south team's half, and their mirror images for the north team. */
export const bothSides = (south: V3[]): [V3[], V3[]] => [south, south.map(flip)];

/** Rope lifts given for the south half, with their mirror images on the north half after them. */
export const bothLifts = (south: Lift[]): Lift[] => [...south, ...south.map((l) => ({ ...l, foot: flip(l.foot), head: flip(l.head), arm: flip(l.arm) }))];

/** The posts that hold up rope lifts' hoists, from the high ground to the arm, for the half they are given for. */
export const hoistPosts = (lifts: Lift[]): Piece[] =>
  lifts.filter((l) => l.post).map((l) => cylinder(v3(l.arm.x, (l.head.y + l.arm.y + 0.2) / 2, l.arm.z), (l.arm.y + 0.2 - l.head.y) / 2, 0.2, 'wood', 'post'));

/** Solid ground under a ramp, in steps that hide inside it, so there is no hollow to crawl into. `floor` is where the fill stands. */
export const underSlope = (piece: BoxPiece, floor: number, surface: Surface, style: PieceStyle, steps = 3): Piece[] => {
  const r = piece.ramp!;
  const out: Piece[] = [];
  const alongZ = Math.abs(r.to.z - r.from.z) > Math.abs(r.to.x - r.from.x);
  for (let i = 0; i < steps; i++) {
    // Each step is as tall as the ramp's walking surface is at the step's lower edge.
    const t0 = i / steps, t1 = (i + 1) / steps;
    const top = r.from.y + (r.to.y - r.from.y) * t0 - 0.05;
    if (top - floor < 0.1) continue;
    const a = alongZ ? r.from.z + (r.to.z - r.from.z) * t0 : r.from.x + (r.to.x - r.from.x) * t0;
    const b = alongZ ? r.from.z + (r.to.z - r.from.z) * t1 : r.from.x + (r.to.x - r.from.x) * t1;
    out.push(
      alongZ
        ? block(r.from.x - r.width / 2, r.from.x + r.width / 2, floor, top, Math.min(a, b), Math.max(a, b), surface, style)
        : block(Math.min(a, b), Math.max(a, b), floor, top, r.from.z - r.width / 2, r.from.z + r.width / 2, surface, style),
    );
  }
  return out;
};

/**
 * Low stone walls along the sides of a ramp given from its foot, stepping up with it to a little above its
 * surface, with its first metre left open. Where a ramp stands higher than a step but not by much, a bot beside
 * it tries to step onto it from the side and stands there stuck; with cheeks it walks round to the foot.
 * `floor` is the ground beside the ramp; `sides` says which side gets one, -1 west (or north) and 1 east (or south).
 */
export const cheeks = (piece: BoxPiece, floor: number, sides: readonly number[] = [-1, 1], style: PieceStyle = 'parapet'): Piece[] => {
  const r = piece.ramp!;
  const alongZ = Math.abs(r.to.z - r.from.z) > Math.abs(r.to.x - r.from.x);
  const foot = alongZ ? r.from.z : r.from.x, head = alongZ ? r.to.z : r.to.x;
  const across = alongZ ? r.from.x : r.from.z;
  const dir = Math.sign(head - foot), run = Math.abs(head - foot);
  const at = (s: number): number => r.from.y + ((r.to.y - r.from.y) * Math.abs(s - foot)) / run;
  // A stretch of wall every 2 m from a metre past the foot, each standing 0.6 m over the ramp at its higher end.
  const marks: number[] = [];
  for (let s = foot + dir; dir * (head - s) > 0.5; s += dir * 2) marks.push(s);
  marks.push(head);
  const out: Piece[] = [];
  for (const side of sides) {
    const [c1, c2] = side < 0 ? [across - r.width / 2 - 0.4, across - r.width / 2] : [across + r.width / 2, across + r.width / 2 + 0.4];
    for (let i = 0; i + 1 < marks.length; i++) {
      const [a, b] = [Math.min(marks[i]!, marks[i + 1]!), Math.max(marks[i]!, marks[i + 1]!)];
      const top = at(marks[i + 1]!) + 0.6;
      out.push(alongZ ? block(c1, c2, floor, top, a, b, 'stone', style) : block(a, b, floor, top, c1, c2, 'stone', style));
    }
  }
  return out;
};

export interface GatehouseShape {
  /** The front face of the wall, on the south side of the map. */
  front: number;
  /** How far back the court behind it goes. */
  depth: number;
  halfWidth: number;
  floor: number;
  style: PieceStyle;
  /** Half the width of the great gate. */
  gate?: number;
  /** The near and far edge of the door on each side, measured from the middle. */
  door?: [number, number];
  wallTop?: number;
  /**
   * The height of the wall at the back of the court. It is kept low: the sun stands behind one team's court
   * on every map, and a tall wall there would leave that team starting in shade.
   */
  backTop?: number;
  gateTop?: number;
  doorTop?: number;
}

/**
 * A team's end of the map: a wall across it with a great gate and a door either side, the walled court
 * behind where the team starts, and a screen inside the gate so nobody down the road can shoot in.
 */
export const gatehouse = (g: GatehouseShape): Piece[] => {
  const { front, depth, halfWidth: w, floor, style } = g;
  const gate = g.gate ?? 3, [doorIn, doorOut] = g.door ?? [9, 11.5];
  const wallTop = floor + (g.wallTop ?? 7.5), gateTop = floor + (g.gateTop ?? 4.5), doorTop = floor + (g.doorTop ?? 3.2);
  const back = front + depth;
  const thick = 1.5;
  const out: Piece[] = [];
  for (const [x1, x2] of [[-w - thick, -doorOut], [-doorIn, -gate], [gate, doorIn], [doorOut, w + thick]] as const) {
    out.push(...capped(block(x1, x2, floor, wallTop, front, front + thick, 'stone', style)));
  }
  out.push(...capped(block(-gate, gate, gateTop, wallTop, front, front + thick, 'stone', style)));
  out.push(...capped(block(-doorOut, -doorIn, doorTop, wallTop, front, front + thick, 'stone', style)));
  out.push(...capped(block(doorIn, doorOut, doorTop, wallTop, front, front + thick, 'stone', style)));
  out.push(...capped(block(-w - thick, w + thick, floor, floor + (g.backTop ?? 3.2), back, back + thick, 'stone', style)));
  out.push(...capped(block(-w - thick, -w, floor, wallTop, front + thick, back, 'stone', style)));
  out.push(...capped(block(w, w + thick, floor, wallTop, front + thick, back, 'stone', style)));
  out.push(block(-gate - 0.5, gate + 0.5, floor, floor + 3, front + 4.5, front + 5.3, 'stone', 'wall'));
  return out;
};

/**
 * Both teams' gatehouses as home ground (`Ward`): team 0's behind the south gate wall that `gatehouse(g)` builds,
 * team 1's behind its mirror image in the north. Each covers the court from the gate wall's outer face, so that
 * nobody can stand in a gateway and fire in, to the back wall, and from the floor to well over the walls.
 */
export const gateWards = (g: GatehouseShape): Ward[] => {
  const { front, depth, halfWidth: w, floor } = g;
  const gate = g.gate ?? 3, [doorIn, doorOut] = g.door ?? [9, 11.5];
  const gateTop = g.gateTop ?? 4.5, doorTop = g.doorTop ?? 3.2;
  const top = floor + (g.wallTop ?? 7.5) + 3;
  const openings = [
    { x1: -doorOut, x2: -doorIn, top: floor + doorTop },
    { x1: -gate, x2: gate, top: floor + gateTop },
    { x1: doorIn, x2: doorOut, top: floor + doorTop },
  ];
  const south: Ward = {
    team: 0,
    min: v3(-w, floor - 1, front),
    max: v3(w, top, front + depth),
    door: v3(0, floor, front - 2),
    face: front,
    out: -1,
    openings,
    floor,
  };
  const north: Ward = {
    ...south,
    team: 1,
    min: v3(-w, floor - 1, -front - depth),
    max: v3(w, top, -front),
    door: v3(0, floor, -front + 2),
    face: -front,
    out: 1,
  };
  return [south, north];
};

/**
 * How a team's court is dressed. Each map has its own, so that a player who comes to in it knows at a glance which
 * map, and whose gatehouse, they are in:
 * - `armoury`: two stone knights stand guard either side of the racks inside the gate (Vowbridge).
 * - `abbey`: fire bowls on plinths either side of the racks, and a well out in each wing (Bellgarth).
 * - `farm`: bales stacked beside the racks and in the back corners, and a hay cart in each wing (Harrowmill).
 * - `grove`: a shrine inside the gate, a stone knight between two fire bowls, and the racks against the back wall (Fanewood).
 * - `quarry`: dressed blocks stacked two high beside the racks, and a mason's stall out in each wing (Hewnhollow).
 */
export type CourtLook = 'armoury' | 'abbey' | 'farm' | 'grove' | 'quarry';

/**
 * What stands in a team's court behind the gate wall that `gatehouse(g)` builds, for the south half: weapon racks
 * against the back of the screen inside the gate (or the back wall) and against each side wall, goods stacked in the back corners, and
 * what makes the court the map's own (`CourtLook`). All of it stands flush against the walls, or a good deal more
 * than a body's width from anything else (a gap of 0.78 to 0.82 m, a body's width to the hair, holds whoever comes
 * down into it up in the air by the rim of what stands beside it), and well clear of the starting places and of
 * the ways from them to the gate and the doors.
 */
export const gateDressing = (g: GatehouseShape, look: CourtLook): { pieces: Piece[]; props: PropSpot[] } => {
  const { front, depth, halfWidth: w, floor } = g;
  const back = front + depth;
  const pieces: Piece[] = [];
  const props: PropSpot[] = [];
  for (const side of [-1, 1]) {
    // Two crates and one on top in the back corner, a keg beside them along the back wall. On a farm, bales of hay.
    // The one on top stands against the back wall too. It used to straddle the two, a body's width from the wall
    // to the hair: a hero who jumped in behind it came to rest on its rim with the wall at their back, the feet
    // not on it and the body too wide to go down past it, and hung there in the air.
    const x1 = side < 0 ? -w : w - 1.2, x2 = side < 0 ? -w + 1.2 : w;
    const [surface, style, high] = look === 'farm' ? ['hay', 'haybale', 0.8] as const : ['wood', 'crate', 1.2] as const;
    pieces.push(block(x1, x2, floor, floor + high, back - 1.2, back, surface, style));
    pieces.push(block(x1, x2, floor, floor + high, back - 2.5, back - 1.3, surface, style));
    pieces.push(block(x1 + 0.05, x2 - 0.05, floor + high, floor + 2 * high, back - 1.1, back, surface, style));
    pieces.push(cylinder(v3(side * (w - 1.75), floor + 0.6, back - 0.5), 0.6, 0.48, 'wood', 'barrel'));
  }
  // Its ground stands within the court, a hand's breadth from the wall: too narrow a gap for anyone.
  for (const side of [-1, 1]) props.push({ kind: 'weapon_rack', x: side * (w - 0.31), z: front + 7, yaw: (-side * Math.PI) / 2, y: floor });
  // And two more against the back of the screen inside the gate, facing where the team starts: the first thing seen.
  // They reach 2.07 m either side of the middle (2.1 m with their feet); what stands beside them starts at 2.2 m.
  // In a grove the shrine stands there instead, and the racks against the back wall, facing the gate.
  const screenBack = front + 5.3;
  for (const x of [-1.1, 1.1]) {
    props.push(look === 'grove' ? { kind: 'weapon_rack', x: x * 2.3, z: back - 0.31, yaw: Math.PI, y: floor } : { kind: 'weapon_rack', x, z: screenBack + 0.31, yaw: 0, y: floor });
  }
  for (const side of [-1, 1]) {
    if (look === 'armoury') {
      // A stone knight either side of the racks, its back to the screen.
      props.push({ kind: 'statue_knight', x: side * 2.85, z: screenBack + 0.63, yaw: 0, y: floor });
    } else if (look === 'abbey') {
      // A fire bowl on a plinth either side of the racks, and a well out in the wing.
      pieces.push(block(side * 2.2, side * 3.2, floor, floor + 2, screenBack, screenBack + 1, 'stone', 'plinth'));
      props.push({ kind: 'well', x: side * (w - 6), z: front + 8.5, yaw: side * 0.5, y: floor });
    } else if (look === 'farm') {
      // Bales two high beside the racks, and a hay cart out in the wing with its shafts toward the side wall.
      pieces.push(block(side * 2.2, side * 3.5, floor, floor + 0.8, screenBack, screenBack + 1, 'hay', 'haybale'));
      pieces.push(block(side * 2.25, side * 3.45, floor + 0.8, floor + 1.6, screenBack, screenBack + 0.95, 'hay', 'haybale'));
      props.push({ kind: 'hay_cart', x: side * (w - 5.5), z: front + 9.5, yaw: (side * Math.PI) / 2, y: floor });
    } else if (look === 'quarry') {
      // Dressed blocks two high beside the racks, and a mason's stall out in the wing, its counter toward the middle.
      pieces.push(block(side * 2.2, side * 3.5, floor, floor + 1, screenBack, screenBack + 1.1, 'stone', 'hewn'));
      pieces.push(block(side * 2.3, side * 3.3, floor + 1, floor + 1.8, screenBack + 0.1, screenBack + 0.9, 'stone', 'hewn'));
      props.push({ kind: 'market_stall', x: side * (w - 6), z: front + 9, yaw: (-side * Math.PI) / 2, y: floor });
    } else {
      // A fire bowl on a plinth either side of the knight.
      pieces.push(block(side * 0.72, side * 1.72, floor, floor + 2, screenBack, screenBack + 1, 'stone', 'plinth'));
    }
  }
  // The knight between them, its back to the screen.
  if (look === 'grove') props.push({ kind: 'statue_knight', x: 0, z: screenBack + 0.63, yaw: 0, y: floor });
  return { pieces, props };
};
