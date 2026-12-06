// A quarry's waste. Stone split off a face as it was cut, or as frost worked at it since, lies heaped at the foot of
// the face, big spalls close in against it and smaller ones and chips thrown further out; chips the picks left lie
// scattered over the floors. Without them a cut face meets its floor in a clean line, like a box set down on a
// table, and the quarry looks as if nobody had ever worked it.
//
// Where they lie is worked out from the map's solid pieces alone: along every side of a cut piece, at its foot, where
// the air is open just above a floor. So a face backed against another piece, or standing on nothing, sheds nothing.

import * as THREE from 'three';
import type { Piece } from '../../sim/map';
import { flat } from './geo';

/** One stone: where its middle is, its size across, up and along, which way it is turned, and which shape it is. */
export interface Stone {
  x: number;
  y: number;
  z: number;
  size: [number, number, number];
  yaw: number;
  /** A small lean, so it lies on the floor as it fell rather than square to it. */
  lean: [number, number];
  shape: number;
  tint: number;
}

/** How many shapes of stone there are. */
export const STONE_SHAPES = 6;
/** The least height a face must stand above its floor to have shed anything. */
export const SHED_FROM = 1;
/** How far out from a face a hero's body reaches when brushing against it, in metres. */
export const REACH = 0.85;
/**
 * The most a stone within a hero's reach of a face shows above its floor, in metres. The stones are drawn only, so a
 * hero walking along a face walks through them: kept to ankle height, the stones never stand up through a leg.
 */
export const ANKLE = 0.15;
/** How high a stone's top stands over its middle, as a share of its height: the top is pressed flat (see `broken`). */
const TOP = 0.45;

const hash = (x: number, y: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Stone of the quarry's beds: pale, greyer, ochre. */
const TINTS = [0xfff8ee, 0xece3d5, 0xf3dfc0, 0xdcd0bc];

const at = new THREE.Vector3();
const inverse = new THREE.Quaternion();

/** Whether a point lies inside a piece that is drawn as solid (unseen walls do not hide a stone). */
const solidAt = (pieces: readonly Piece[], x: number, y: number, z: number): boolean => {
  for (const p of pieces) {
    if (p.style === 'barrier') continue;
    if (p.shape === 'cylinder') {
      if (Math.abs(y - p.pos.y) <= p.halfHeight && Math.hypot(x - p.pos.x, z - p.pos.z) <= p.radius) return true;
      continue;
    }
    at.set(x - p.pos.x, y - p.pos.y, z - p.pos.z);
    if (p.rot.w < 0.99999) at.applyQuaternion(inverse.set(p.rot.x, p.rot.y, p.rot.z, p.rot.w).invert());
    if (Math.abs(at.x) <= p.half.x && Math.abs(at.y) <= p.half.y && Math.abs(at.z) <= p.half.z) return true;
  }
  return false;
};

/**
 * The stones of a map's quarry: heaped at the foot of every open face of its cut pieces, and scattered over the
 * floors cut lower than the land. The same pieces always give the same stones.
 */
export const screeOf = (pieces: readonly Piece[]): Stone[] => {
  const stones: Stone[] = [];
  const add = (x: number, floor: number, z: number, across: number, k: number, k2: number, lift = 0, near = false): void => {
    // A little longer than it is wide, and lower than both: it lies flat, as a split stone does.
    const size: [number, number, number] = [across * (0.85 + 0.4 * k), across * (0.6 + 0.35 * k2), across * (0.75 + 0.3 * k2)];
    // Bedded a little into the floor, or lying on the stones under it.
    let y = floor + size[1] * 0.12 + lift;
    let tip = 0.5;
    if (near && y + size[1] * TOP > floor + ANKLE) {
      // Within a hero's reach of the face: a flake split off it, lying flat and sunk in the floor to the ankle.
      size[1] = Math.min(size[1], across * 0.42);
      y = floor + ANKLE - size[1] * TOP;
      tip = 0.15;
    }
    stones.push({
      x,
      y,
      z,
      size,
      yaw: k * 6.2832 * 7,
      lean: [(k2 - 0.5) * tip, (k - 0.5) * tip],
      shape: Math.floor(hash(k * 91, k2 * 37) * STONE_SHAPES),
      tint: TINTS[Math.floor(hash(k2 * 53, k * 11) * TINTS.length)]!,
    });
  };
  const n = new THREE.Vector3(), along = new THREE.Vector3(), q = new THREE.Quaternion();
  for (const p of pieces) {
    if (p.shape !== 'box' || p.style !== 'cut') continue;
    const bottom = p.pos.y - p.half.y, top = p.pos.y + p.half.y;
    q.set(p.rot.x, p.rot.y, p.rot.z, p.rot.w);
    // Heaps along each of its four sides.
    for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      n.set(ax, 0, az).applyQuaternion(q);
      along.set(az, 0, -ax).applyQuaternion(q);
      const out = ax !== 0 ? p.half.x : p.half.z;
      const length = 2 * (ax !== 0 ? p.half.z : p.half.x);
      for (let t = -length / 2 + 0.35; t < length / 2 - 0.35; t += 0.55) {
        const k = hash(p.pos.x * 3.1 + t * 1.7 + ax * 5.3, p.pos.z * 2.3 - t * 0.9 + az * 7.1);
        const tt = t + (k - 0.5) * 0.3;
        const fx = p.pos.x + n.x * (out + 0.3) + along.x * tt, fz = p.pos.z + n.z * (out + 0.3) + along.z * tt;
        // The floor in front of the face is its own foot, and the air just over it is open.
        if (solidAt(pieces, fx, bottom + 0.05, fz)) continue;
        if (!(solidAt(pieces, fx, bottom - 0.15, fz) || Math.abs(bottom) < 0.05)) continue;
        // A face low enough to step over sheds nothing worth the name.
        if (top - bottom < SHED_FROM) continue;
        // Heaped here and there along it, not in a even row.
        const heap = hash(Math.floor((tt + 50) / 2.2) * 1.3 + p.pos.x, ax * 3 + az * 5 + p.pos.z);
        if (k > 0.35 + 0.5 * heap) continue;
        const k2 = hash(k * 17.1, tt * 3.3);
        const place = (dist: number, across: number, k3: number, k4: number, lift = 0): void => {
          const ox = p.pos.x + n.x * (out + dist) + along.x * (tt + (k3 - 0.5) * 0.6);
          const oz = p.pos.z + n.z * (out + dist) + along.z * (tt + (k3 - 0.5) * 0.6);
          // Nothing else on the floor where it falls: no ramp run down onto it, no other stone standing there.
          if (solidAt(pieces, ox, bottom + 0.05, oz) || solidAt(pieces, ox, bottom + across * 0.7, oz)) return;
          add(ox, bottom, oz, across, k3, k4, lift, dist - across * 0.6 < REACH);
        };
        // Spalls split off the face, piled in against it: the bigger the heap, the more and the bigger they are,
        // the last of a big heap lying on the ones under it.
        const spalls = 1 + Math.floor(k2 * 2.5 + heap * 2.5);
        for (let i = 0; i < spalls; i++) {
          const a = hash(k2 * 7.3 + i * 5.1, tt * 2.7 + i);
          const b = hash(a * 19 + i, k2 * 23 - i * 1.3);
          place(0.12 + 0.6 * a * a, (0.25 + 0.34 * b) * (0.75 + 0.5 * heap), a, b, spalls > 2 && i === spalls - 1 ? 0.15 : 0);
        }
        // Now and then a great slab of a bed that came away whole.
        if (k2 < 0.08 + 0.17 * heap) place(0.5, 0.7 + 0.35 * k, k, k2);
        // Chips thrown further out.
        const chips = 1 + Math.floor(k * 4);
        for (let i = 0; i < chips; i++) {
          const a = hash(k2 * 13 + i * 3.7, tt * 1.9 - i);
          const b = hash(a * 29 + i, k * 41 - i * 2.1);
          place(0.35 + 1.4 * a * a, 0.08 + 0.14 * b, a, b);
        }
      }
    }
    // Chips over a floor cut lower than the land, where nothing stands on it.
    if (top < -0.05) {
      for (let x = p.pos.x - p.half.x + 0.4; x < p.pos.x + p.half.x - 0.4; x += 1.5) {
        for (let z = p.pos.z - p.half.z + 0.4; z < p.pos.z + p.half.z - 0.4; z += 1.5) {
          const k = hash(x * 1.3 + 4.1, z * 0.7 - 2.9);
          if (k > 0.3) continue;
          const k2 = hash(k * 31, x - z);
          const cx = Math.min(p.pos.x + p.half.x - 0.1, Math.max(p.pos.x - p.half.x + 0.1, x + (k2 - 0.5) * 1.3));
          const cz = Math.min(p.pos.z + p.half.z - 0.1, Math.max(p.pos.z - p.half.z + 0.1, z + (hash(k2 * 7, k * 5) - 0.5) * 1.3));
          if (solidAt(pieces, cx, top + 0.05, cz)) continue;
          add(cx, top, cz, 0.05 + 0.09 * k2, k2, k);
        }
      }
    }
  }
  return stones;
};

/** Nudges a few-sided shape's corners about, by the same amount wherever corners meet, so the stone stays closed. */
const broken = (geo: THREE.BufferGeometry, s: number): THREE.BufferGeometry => {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = hash(Math.round(x * 500) + s * 13.7, Math.round(y * 500) * 1.3 + Math.round(z * 500) * 0.7);
    const push = 0.8 + 0.4 * k;
    // Split stone has flattish faces: the top and bottom are pressed flatter than the sides.
    pos.setXYZ(i, x * push, y * push * (y > 0 ? 0.75 : 0.9), z * push);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
};

let shapes: THREE.BufferGeometry[] | null = null;
/** The shapes of stone, each a unit across: a few broken faces, as split stone breaks. Made once. */
export const stoneShapes = (): THREE.BufferGeometry[] =>
  (shapes ??= Array.from({ length: STONE_SHAPES }, (_, s) => broken(flat(new THREE.IcosahedronGeometry(0.5, 0)), s)));

let chipShapes: THREE.BufferGeometry[] | null = null;
/** The same for chips, with fewer faces: too small for more to show, and there are a great many of them. */
export const chipShapesOf = (): THREE.BufferGeometry[] =>
  (chipShapes ??= Array.from({ length: STONE_SHAPES }, (_, s) => broken(flat(new THREE.OctahedronGeometry(0.5, 0)), s + 7)));

/** Stones narrower than this are chips. */
export const CHIP = 0.25;
