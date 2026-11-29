// Map description shared by the rules (which turn pieces into collision) and the
// renderer (which dresses the same pieces), so what you see is what you bump into.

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
  | 'haybale';

export interface BoxPiece {
  shape: 'box';
  pos: V3;
  half: V3;
  rot: Quat;
  surface: Surface;
  style: PieceStyle;
  /** Present on ramps: the bottom and top centre points of the walking surface. */
  ramp?: { from: V3; to: V3; width: number };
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

export interface DummySpawn {
  pos: V3;
  yaw: number;
  tough?: boolean;
  /** A dummy on a rail slides back and forth between its spawn and `to`. */
  rail?: { to: V3; speed: number };
}

export interface MapDef {
  id: string;
  name: string;
  pieces: Piece[];
  spawns: SpawnPoint[];
  dummies: DummySpawn[];
  /** Anything that falls below this height is put back at its spawn. */
  killY: number;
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
