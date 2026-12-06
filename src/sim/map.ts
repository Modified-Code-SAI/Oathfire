// Map description shared by the rules (which turn pieces into collision) and the
// renderer (which dresses the same pieces), so what you see is what you bump into.

import type { Place } from './places';
import { type Quat, type V3, QUAT_IDENTITY, cross, normalize, quatFromBasis, sub, v3 } from './vec';

export type Surface = 'grass' | 'stone' | 'wood' | 'hay';

/** A hint for how the renderer should dress a piece. It has no effect on the rules. */
export type PieceStyle =
  | 'ground'
  | 'wall'
  | 'barrier'
  | 'dais'
  | 'step'
  | 'ramp'
  | 'deck'
  | 'post'
  | 'tower'
  | 'crate'
  | 'barrel'
  | 'lowwall'
  | 'pillar'
  | 'lintel'
  | 'haybale'
  // Pieces the match maps are built from.
  | 'slab'
  | 'rampart'
  | 'parapet'
  | 'boardwalk'
  | 'rail'
  | 'house'
  | 'archside'
  | 'archroom'
  | 'plinth'
  | 'gatewall'
  | 'pier'
  | 'shrine'
  | 'earth'
  | 'drystone'
  | 'hedge'
  | 'barn'
  | 'roof'
  | 'mill'
  | 'arcade'
  | 'belltower'
  | 'tree'
  // Fanewood's: what is left of a temple and its precinct, and the wood round it.
  | 'ruin'
  | 'platform'
  | 'column'
  | 'log'
  | 'rock'
  /** A great outcrop, flat enough on top to stand on. */
  | 'crag'
  /** A column that fell against something and lies leaning on it: a ramp, drawn as the column. */
  | 'fallen'
  // Hewnhollow's: a quarry.
  /** Rock as the quarrymen left it: cut faces in courses, with the land's turf on top, or a bare cut floor below it. */
  | 'cut'
  /** A block of dressed stone, cut and waiting to be hauled away. */
  | 'hewn'
  /** Cribbing: timbers laid crosswise in courses, under a timber stair or stage. */
  | 'crib'
  /**
   * Part of the solid shape of something another piece draws: the slopes of a roof, a chimney, a fire bowl.
   * Nothing is drawn for it on its own. It is there so that what a hero stands on is what they see.
   */
  | 'part';

export interface BoxPiece {
  shape: 'box';
  pos: V3;
  half: V3;
  rot: Quat;
  surface: Surface;
  style: PieceStyle;
  /** Present on ramps: the bottom and top centre points of the walking surface. */
  ramp?: { from: V3; to: V3; width: number };
  /**
   * On a wall with battlements: the face its merlons stand along, -1 for the face toward lower X (or Z,
   * across a wall that runs along X) and 1 for the other, leaving a walk along the top behind them.
   * Left out, they stand down the middle of the wall.
   */
  merlonSide?: -1 | 1;
}

export interface CylinderPiece {
  shape: 'cylinder';
  pos: V3;
  halfHeight: number;
  radius: number;
  surface: Surface;
  style: PieceStyle;
}

export type Piece = BoxPiece | CylinderPiece;

export interface SpawnPoint {
  pos: V3;
  yaw: number;
  /** The team that starts here. Left out, any team may. */
  team?: number;
}

/** The two kinds of friendly dummy: one that is hurt, and one that keeps on being hurt (`FRIEND_DUMMY` in data.ts). */
export type FriendlyDummy = 'wounded' | 'struck';

export interface DummySpawn {
  pos: V3;
  yaw: number;
  tough?: boolean;
  /** A dummy on a rail slides back and forth between its spawn and `to`. */
  rail?: { to: V3; speed: number };
  /** A friend to heal and shield rather than a target to hit: it stands on the practising hero's side, and starts hurt. */
  friendly?: FriendlyDummy;
}

/** A round patch of ground that a team can stand on to take or hold. */
export interface Ring {
  pos: V3;
  radius: number;
}

/** What a match map gives the objective modes to play over. Every map that has one is the same from either end. */
export interface ObjectiveDef {
  /** The shrine in the middle that both teams fight over first. */
  point: Ring;
  /**
   * The cart's road for each team, from beside the shrine to the other team's gate: `tracks[0]` is the
   * road team 0 pushes it along, `tracks[1]` team 1's.
   */
  tracks: [V3[], V3[]];
  /** The places a stronghold can stand, the first of them the one in the middle. */
  holds: Ring[];
  /**
   * Ways round for each team: `flanks[t]` are spots on team `t`'s own half that lie on a side path. A bot
   * that takes a way round walks to one of them first. Left out, bots all take the shortest way.
   */
  flanks?: [V3[], V3[]];
}

/** The modelled things that can stand about a map (`public/assets/props`). */
export type PropKind = 'weapon_rack' | 'market_stall' | 'hay_cart' | 'well' | 'statue_knight';

/** One modelled prop, where it stands. Its solid shape is made from it by `propPieces` (`maps/props.ts`). */
export interface PropSpot {
  kind: PropKind;
  x: number;
  z: number;
  /** The turn about the upright. At 0 the prop's front faces south (+Z), the way it was made. */
  yaw: number;
  /** The height of the ground it stands on. 0 if left out. */
  y?: number;
}

/** A rope lift: a hero standing at its foot who jumps is hauled up its rope to stand at its head (`LIFT`). */
export interface Lift {
  /** Where the rope hangs to, on the ground below the hoist: the place to stand to take hold. */
  foot: V3;
  /** Where the rider stands at the end of the ride, on the high ground beside the top of the rope. */
  head: V3;
  /**
   * Where the hoist's arm is fixed, which reaches out from there to the pulley over the rope: the top of a
   * post of its own, or a point on a wall. Only drawn; the post, if there is one, is a piece of the map.
   */
  arm: V3;
  /** True when the arm stands on a post from the high ground up, rather than reaching out of a wall. */
  post?: boolean;
}

/**
 * A team's gatehouse, as home ground (`GATE_WARD`): the court behind its gate wall, from the wall's outer face to the
 * back wall, where the team's own heroes mend quickly and the other team's cannot stay.
 */
export interface Ward {
  team: number;
  /** The box it covers: west, bottom, north corner and east, top, south corner. */
  min: V3;
  max: V3;
  /** On the ground just outside the middle of its gate: the way out for anyone who should not be in it. */
  door: V3;
  /** The gate wall's outer face, and the way out of the ward through it along Z: -1 north, 1 south. */
  face: number;
  out: number;
  /** The ways through the gate wall, each from west to east and from the floor up: the great gate and a door either side. */
  openings: { x1: number; x2: number; top: number }[];
  floor: number;
}

export interface MapDef {
  id: string;
  name: string;
  pieces: Piece[];
  /**
   * Modelled props that stand on the map, to be drawn by the game. Their solid shapes are already among
   * `pieces`, as pieces of style `part`, so the rules and the server need nothing else from this list.
   */
  props?: PropSpot[];
  /** Where healing draughts stand, on the ground, on maps that have them: on the side routes, as a reason to take them. */
  draughts?: V3[];
  /** Rope lifts up to high ground, on maps that have them. */
  lifts?: Lift[];
  /** Each team's gatehouse as home ground, on maps that have them (`GATE_WARD`). */
  wards?: Ward[];
  spawns: SpawnPoint[];
  dummies: DummySpawn[];
  /** Anything that falls below this height is put back at its spawn. */
  killY: number;
  /** True where that fall is into a river or off a cliff: a hero who falls is defeated, and whoever last hurt them has the credit. */
  deadlyFall?: boolean;
  /** Present on maps built for the objective modes. */
  objective?: ObjectiveDef;
  /** What players call the parts of the map, for calls and pings to say where (see `places.ts`). */
  places?: Place[];
}

export const box = (
  pos: V3,
  half: V3,
  surface: Surface,
  style: PieceStyle,
  rot: Quat = QUAT_IDENTITY,
): BoxPiece => ({ shape: 'box', pos, half, rot, surface, style });

export const cylinder = (
  pos: V3,
  halfHeight: number,
  radius: number,
  surface: Surface,
  style: PieceStyle,
): CylinderPiece => ({ shape: 'cylinder', pos, halfHeight, radius, surface, style });

/**
 * A sloped slab whose walking surface runs from `from` (bottom centre) to `to`
 * (top centre).
 */
export const ramp = (from: V3, to: V3, width: number, surface: Surface, thickness = 0.4): BoxPiece => {
  const along = sub(to, from);
  const slopeLength = Math.hypot(along.x, along.y, along.z);
  const zAxis = normalize(along);
  const xAxis = normalize(cross(v3(0, 1, 0), zAxis));
  const yAxis = cross(zAxis, xAxis);
  const mid = v3((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
  return {
    shape: 'box',
    pos: v3(
      mid.x - yAxis.x * (thickness / 2),
      mid.y - yAxis.y * (thickness / 2),
      mid.z - yAxis.z * (thickness / 2),
    ),
    half: v3(width / 2, thickness / 2, slopeLength / 2),
    rot: quatFromBasis(xAxis, yAxis, zAxis),
    surface,
    style: 'ramp',
    ramp: { from, to, width },
  };
};

/**
 * Whether a ramp is solid all the way down, as it is drawn: stone and grass ramps are drawn as wedges filled in
 * down to their low end, timber ones as boards on stringers, open beneath. Two stairs on Vowbridge were drawn
 * solid and were open underneath, and heroes walked in under them, into the stone, and were caught there.
 */
export const filledBeneath = (piece: Piece): boolean =>
  piece.shape === 'box' && piece.style === 'ramp' && piece.ramp !== undefined && (piece.surface === 'stone' || piece.surface === 'grass');

/** How far below a ramp's walking surface what fills it beneath begins, so that the ramp alone is walked on. */
const FILL_BELOW = 0.01;

/**
 * The corners of what fills a ramp beneath: its walking surface, and the floor under its high end at the height
 * of its low end. None for a ramp that does not climb.
 */
export const rampFill = (r: { from: V3; to: V3; width: number }): V3[] => {
  const low = Math.min(r.from.y, r.to.y) - FILL_BELOW;
  const high = r.to.y > r.from.y ? r.to : r.from;
  const ax = r.to.x - r.from.x, az = r.to.z - r.from.z, flat = Math.hypot(ax, az);
  if (high.y - FILL_BELOW - low < 0.05 || flat < 1e-6) return [];
  const sx = ((az / flat) * r.width) / 2, sz = ((-ax / flat) * r.width) / 2;
  const out: V3[] = [];
  for (const side of [1, -1]) {
    out.push(v3(r.from.x + sx * side, r.from.y - FILL_BELOW, r.from.z + sz * side));
    out.push(v3(r.to.x + sx * side, r.to.y - FILL_BELOW, r.to.z + sz * side));
    out.push(v3(high.x + sx * side, low, high.z + sz * side));
  }
  return out;
};

/** Rings and points round a rounded shape's surface: enough that its solid shape keeps within a few centimetres of a true curve. */
const ROUND_RINGS = 12, ROUND_POINTS = 20, MILL_POINTS = 24;
/** Points round the surface of a unit ball, top to bottom, each passed through `put`. */
const roundBall = (put: (x: number, y: number, z: number) => V3): V3[] => {
  const out: V3[] = [];
  for (let i = 0; i <= ROUND_RINGS; i++) {
    const t = (i / ROUND_RINGS) * Math.PI, y = Math.cos(t), r = Math.sin(t);
    const n = i === 0 || i === ROUND_RINGS ? 1 : ROUND_POINTS;
    for (let j = 0; j < n; j++) {
      const a = (j / n) * Math.PI * 2;
      out.push(put(r * Math.cos(a), y, r * Math.sin(a)));
    }
  }
  return out;
};
/** A ring of points round the upright through (`x`, `z`). */
const ring = (x: number, y: number, z: number, radius: number): V3[] =>
  Array.from({ length: MILL_POINTS }, (_, j) => v3(x + radius * Math.cos((j / MILL_POINTS) * Math.PI * 2), y, z + radius * Math.sin((j / MILL_POINTS) * Math.PI * 2)));
/** Pushes a point of a ball out toward the box round it: the smaller `power`, the squarer the shape. */
export const squarer = (v: number, power: number): number => Math.sign(v) * Math.abs(v) ** power;

/**
 * How square the rocks of the wood are, drawn and solid alike, as the power `squarer` takes: an outcrop nearly
 * a block, rounded only at its edges, so that its top is level close to them and a hero who jumps at it from a
 * boulder at its foot pulls up onto it; a boulder rounder, but still flat enough on top to be pulled up onto.
 */
export const ROCK_SHAPE = { crag: 0.2, boulder: 0.6 } as const;

/**
 * How a windmill is drawn: its round tower narrowing as it rises, and the pointed cap on top. Up to `full` it is
 * solid to its whole width all the same: its sails sweep down in front of it to about that height, and whoever
 * stands on the deck beside it is kept out of their way.
 */
export const MILL = { tower: 14, narrows: 0.7, full: 5.2, capAt: 14.2, capWidth: 0.86, capRise: 3.4 } as const;

/**
 * The solid shapes of the pieces that are drawn rounded, each the corners of one convex shape, in place of the
 * piece's own box or cylinder; null for every other piece. The drawing is in src/client/render (`rockGeo`,
 * `cragGeo`, the windmill in realWorld.ts), without its small lumps. As a box and a cylinder they had corners
 * and a shell that nothing drawn filled: a shot past a boulder's side stopped in the air beside it, a hero stood
 * on nothing at an outcrop's corner, and the windmill stood in a column of air up to the sky, which stopped shots
 * lobbed over it.
 */
export const roundedSolid = (piece: Piece): V3[][] | null => {
  const p = piece.pos;
  if (piece.shape === 'cylinder') {
    if (piece.style !== 'mill') return null;
    const foot = p.y - piece.halfHeight, r = piece.radius;
    const tower = [...ring(p.x, foot, p.z, r), ...ring(p.x, foot + MILL.full, p.z, r), ...ring(p.x, foot + MILL.tower, p.z, r * MILL.narrows)];
    const cap = [...ring(p.x, foot + MILL.capAt, p.z, r * MILL.capWidth), v3(p.x, foot + MILL.capAt + MILL.capRise, p.z)];
    return [tower, cap];
  }
  if (piece.style !== 'rock' && piece.style !== 'crag') return null;
  const w = piece.half.x * 2, h = piece.half.y * 2, d = piece.half.z * 2;
  const ball = (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, power: number): V3[] =>
    roundBall((x, y, z) => v3(cx + squarer(x, power) * rx, cy + squarer(y, power) * ry, cz + squarer(z, power) * rz));
  if (piece.style === 'crag') return [ball(p.x, p.y, p.z, w / 2, h / 2, d / 2, ROCK_SHAPE.crag)];
  // A boulder a little sunk into the ground, filling the piece, and a smaller stone leaning on it.
  return [
    ball(p.x, p.y - h * 0.12, p.z, w * 0.51, h * 0.62, d * 0.51, ROCK_SHAPE.boulder),
    ball(p.x - w * 0.42, p.y - h * 0.32, p.z + d * 0.38, w * 0.21, h * 0.25, d * 0.23, 1),
  ];
};
