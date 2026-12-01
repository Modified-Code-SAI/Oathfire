// What is drawn on top of a map's pieces, worked out once for the renderer and the rules alike.
//
// A house is one solid block, and the renderer puts a pitched roof and a chimney on it. A wall gets a
// row of merlons along its top, a shrine a great iron fire bowl. A piece's style only says how it is
// drawn, but these shapes stand out past the piece itself, and a hero who gets up there has to find them
// solid: what they stand on is what they see. So their sizes live here, the renderer draws them from
// here, and `partsOf` turns them into solid pieces for the rules.

import { type BoxPiece, type CylinderPiece, type Piece, type Surface, box, cylinder, ramp } from '../map';
import { type V3, v3 } from '../vec';

/** A number from 0 to 1 that depends only on its two inputs. */
const hash = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** A roof with two slopes that meet at a ridge, over the block it stands on. */
export interface PitchedRoof {
  /** The middle of the roof, over the middle of the block. */
  x: number;
  z: number;
  /** True when the ridge runs along Z, false when it runs along X. */
  alongZ: boolean;
  /** The top of the block, which the gables stand on. */
  wallTop: number;
  /** The height of the eaves, where the slopes begin. */
  eave: number;
  /** How far the ridge stands above the eaves. */
  rise: number;
  /** From the ridge out to either eave, overhang included. */
  halfSpan: number;
  /** From the middle out to either end of the ridge, overhang included. */
  halfLength: number;
  /** Half the block's width across the ridge, and half its length along it: where the gables stand. */
  wallHalfSpan: number;
  wallHalfLength: number;
  /** The beam along the ridge: its half width, and how far its top stands above the ridge. */
  ridgeHalfWidth: number;
  ridgeAbove: number;
  /** Tiles and slate are stone underfoot; thatch is straw. */
  surface: Surface;
  thatched: boolean;
  /** A stone chimney up through one slope, if it has one: its middle, half its width, and the height of its top. */
  chimney?: { x: number; z: number; half: number; bottom: number; top: number };
}

/**
 * The roof that the renderer puts on a piece, or null if it puts none.
 *
 * A town house ('house', and the room over the toll arch) is roofed in tile or slate, its pitch picked
 * from where it stands. The pick looks at the distance from the middle line and not at which side of it,
 * so a house and its mirror image across the map have the same roof: every match map is the same from
 * either end, rooftops included. A great roof ('roof': a barn, a hall, a shed) is thatch over wood and
 * tile over stone, its pitch set by its width.
 */
export const roofOf = (piece: Piece): PitchedRoof | null => {
  if (piece.shape !== 'box' || piece.ramp) return null;
  const { pos, half } = piece;
  const alongZ = half.z >= half.x;
  const width = 2 * (alongZ ? half.x : half.z);
  const depth = 2 * (alongZ ? half.z : half.x);
  const wallTop = pos.y + half.y;
  if (piece.style === 'house' || piece.style === 'archroom') {
    const pick = hash(pos.x * 0.37 + 1.3, Math.abs(pos.z) * 0.61 - 2.2);
    const rise = Math.min(5.6, width * (0.5 + 0.14 * pick));
    // The chimney stands a little off the middle, toward the south on a south house and the north on its twin.
    const sz = pos.z < 0 ? -1 : 1;
    const across = width * 0.22, along = depth * 0.2;
    return {
      x: pos.x,
      z: pos.z,
      alongZ,
      wallTop,
      eave: wallTop - 0.15,
      rise,
      halfSpan: (width + 1.4) / 2,
      halfLength: (depth + 1.5) / 2,
      wallHalfSpan: width / 2,
      wallHalfLength: depth / 2,
      ridgeHalfWidth: 0.1,
      ridgeAbove: 0.09,
      surface: 'stone',
      thatched: false,
      chimney: {
        x: pos.x + (alongZ ? across : along),
        z: pos.z + sz * (alongZ ? along : -across),
        half: 0.45,
        bottom: wallTop + rise * 0.15,
        top: wallTop + rise * 0.95 + 0.06,
      },
    };
  }
  if (piece.style === 'roof') {
    const thatched = piece.surface === 'wood';
    return {
      x: pos.x,
      z: pos.z,
      alongZ,
      wallTop,
      eave: wallTop - 0.12,
      rise: Math.min(width * 0.44, 4.6),
      halfSpan: (width + 1.3) / 2,
      halfLength: (depth + 1.3) / 2,
      wallHalfSpan: width / 2,
      wallHalfLength: depth / 2,
      ridgeHalfWidth: 0.11,
      ridgeAbove: 0.11,
      surface: thatched ? 'hay' : 'stone',
      thatched,
    };
  }
  return null;
};

/** How thick a roof's slopes are. */
const SLOPE_THICK = 0.3;
/** How many steps of stone fill the space under a roof, between its gables. */
const FILL_STEPS = 5;

/**
 * A roof as solid pieces: its two slopes, the beam along the ridge, the space under it filled in so that
 * nobody gets in at a gable end, and its chimney.
 */
export const roofSolids = (roof: PitchedRoof): Piece[] => {
  const { x, z, alongZ, surface } = roof;
  /** A point `across` from the ridge, `along` it from the middle, at height `y`. */
  const at = (across: number, y: number, along: number): V3 => (alongZ ? v3(x + across, y, z + along) : v3(x + along, y, z + across));
  const sized = (across: number, up: number, along: number): V3 => (alongZ ? v3(across, up, along) : v3(along, up, across));
  const out: Piece[] = [];
  const ridge = roof.eave + roof.rise;
  for (const side of [-1, 1]) {
    out.push({ ...ramp(at(side * roof.halfSpan, roof.eave, 0), at(0, ridge, 0), 2 * roof.halfLength, surface, SLOPE_THICK), style: 'part' });
  }
  const beamBottom = ridge - 0.3;
  out.push(box(at(0, (beamBottom + ridge + roof.ridgeAbove) / 2, 0), sized(roof.ridgeHalfWidth, (ridge + roof.ridgeAbove - beamBottom) / 2, roof.halfLength), surface, 'part'));
  for (let i = 0; i < FILL_STEPS; i++) {
    // Each step reaches up to where the slopes are at its own edge, so none of it shows through the roof.
    const halfWide = (roof.wallHalfSpan * (FILL_STEPS - i)) / FILL_STEPS;
    const top = roof.eave + roof.rise * (1 - halfWide / roof.halfSpan);
    if (top - roof.wallTop < 0.05) continue;
    out.push(box(at(0, (roof.wallTop + top) / 2, 0), sized(halfWide, (top - roof.wallTop) / 2, roof.wallHalfLength), surface, 'part'));
  }
  const c = roof.chimney;
  if (c) out.push(box(v3(c.x, (c.bottom + c.top) / 2, c.z), v3(c.half, (c.top - c.bottom) / 2, c.half), 'stone', 'part'));
  return out;
};

/** How high the roof stands at a point, or null if the point is not under it. Slopes only: the ridge beam and chimney are left out. */
export const roofHeightAt = (roof: PitchedRoof, x: number, z: number): number | null => {
  const across = Math.abs(roof.alongZ ? x - roof.x : z - roof.z);
  const along = Math.abs(roof.alongZ ? z - roof.z : x - roof.x);
  if (across > roof.halfSpan || along > roof.halfLength) return null;
  return roof.eave + roof.rise * (1 - across / roof.halfSpan);
};

/** One of the stone teeth along the top of a wall: its middle and half its size. */
export interface Merlon {
  pos: V3;
  half: V3;
}

/** How tall a merlon stands above its wall, cap included. */
export const MERLON_HEIGHT = 0.89;
/** How long each merlon is along the wall, and how far apart their middles are at most. */
const MERLON_LENGTH = 1.15;
const MERLON_SPACING = 2.3;
/** A walk behind merlons that stand along one face is at least this wide. */
const WALK = 0.9;

/** The merlons along the top of a wall ('wall', 'gatewall'), evenly spaced. None on anything else. */
export const merlonsOf = (piece: Piece): Merlon[] => {
  if (piece.shape !== 'box' || piece.ramp || (piece.style !== 'wall' && piece.style !== 'gatewall')) return [];
  const { pos, half } = piece;
  const alongX = half.x > half.z;
  const length = 2 * (alongX ? half.x : half.z);
  const thick = 2 * (alongX ? half.z : half.x);
  const count = Math.floor(length / MERLON_SPACING);
  const side = piece.merlonSide ?? 0;
  // Down the middle they are most of the wall's thickness. Along one face they are thinner, to leave a walk.
  const deep = side === 0 ? thick * 0.72 : Math.max(0.45, thick - WALK);
  const off = (side * (thick - deep)) / 2;
  const y = pos.y + half.y + MERLON_HEIGHT / 2;
  const out: Merlon[] = [];
  for (let i = 0; i < count; i++) {
    const along = -length / 2 + (i + 0.5) * (length / count);
    out.push(
      alongX
        ? { pos: v3(pos.x + along, y, pos.z + off), half: v3(MERLON_LENGTH / 2, MERLON_HEIGHT / 2, deep / 2) }
        : { pos: v3(pos.x + off, y, pos.z + along), half: v3(deep / 2, MERLON_HEIGHT / 2, MERLON_LENGTH / 2) },
    );
  }
  return out;
};

/** An iron fire bowl: the middle of its foot, its height, and its radius at the rim and at the foot. */
export interface FireBowl {
  x: number;
  y: number;
  z: number;
  height: number;
  rim: number;
  foot: number;
}

/** The fire bowls the renderer puts on a piece: one on a shrine, one on a statue's plinth, one at each end of a lintel. */
export const fireBowlsOf = (piece: Piece): FireBowl[] => {
  if (piece.shape === 'cylinder') {
    if (piece.style !== 'shrine') return [];
    return [{ x: piece.pos.x, y: piece.pos.y + piece.halfHeight, z: piece.pos.z, height: 0.55, rim: 0.95, foot: 0.5 }];
  }
  if (piece.ramp) return [];
  const top = piece.pos.y + piece.half.y;
  if (piece.style === 'plinth') return [{ x: piece.pos.x, y: top, z: piece.pos.z, height: 0.36, rim: 0.5, foot: 0.26 }];
  if (piece.style === 'lintel') {
    return [-1, 1].map((sx) => ({ x: piece.pos.x + sx * (piece.half.x - 0.9), y: top, z: piece.pos.z, height: 0.4, rim: 0.55, foot: 0.3 }));
  }
  return [];
};

/**
 * The solid shapes of everything drawn on top of a piece: a roof and its chimney, merlons, fire bowls.
 * Each is a piece of style 'part', which nothing draws on its own.
 */
export const partsOf = (piece: Piece): Piece[] => {
  const out: Piece[] = [];
  const roof = roofOf(piece);
  if (roof) out.push(...roofSolids(roof));
  for (const m of merlonsOf(piece)) out.push(box(m.pos, m.half, 'stone', 'part'));
  for (const b of fireBowlsOf(piece)) out.push(cylinder(v3(b.x, b.y + b.height / 2, b.z), b.height / 2, b.rim, 'stone', 'part'));
  return out;
};

/** A map's pieces with the solid shapes of everything drawn on them added. */
export const withParts = (pieces: readonly Piece[]): Piece[] => [...pieces, ...pieces.flatMap(partsOf)];

export type { BoxPiece, CylinderPiece };
