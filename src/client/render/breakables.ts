// Pots, urns, little crates and kegs that stand about the maps beside the big crates, barrels, hay, stalls, wells
// and old columns, and burst when anything strikes them or a hero runs through them: shards of clay, boards,
// staves and hoops fly, tumble, bounce off the walls and floors, lie a while and are gone. A while after, with
// nobody near and the eye far off, each one is quietly back.
//
// They are only for show. The rules know nothing of them (they are not solid, nothing is decided by them), so
// a match plays the same with them or without them, and online each player's are their own.

import * as THREE from 'three';
import type { MapDef, Piece, PieceStyle, PropKind } from '../../sim/map';
import type { SimEvent, Unit } from '../../sim/types';
import type { V3 } from '../../sim/vec';
import type { WorldView } from '../world';
import { Batcher, chunkyBox } from './geo';
import { rng } from './paint';
import { realMaterial } from './real';

export type BreakKind = 'pot' | 'urn' | 'crate' | 'keg';

/** Where one stands: its feet, its turn about the upright and its size (1 as made). */
export interface BreakSpot {
  kind: BreakKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  size: number;
  /** The spot this one stands on top of, if it stands on another breakable rather than on the map. */
  on?: number;
}

/** How far each kind reaches out from its middle, and how tall it stands, at size 1. */
export const BREAK_SHAPE: Record<BreakKind, { r: number; h: number }> = {
  pot: { r: 0.26, h: 0.47 },
  urn: { r: 0.23, h: 0.72 },
  crate: { r: 0.37, h: 0.52 },
  keg: { r: 0.26, h: 0.64 },
};

export const BREAKS = {
  /** The most that stand on one map. */
  most: 52,
  /** The least gap kept between two, and between one and anything solid. */
  gap: 0.1,
  /** None stands this near where a team comes into the match. */
  clearOfSpawns: 7,
  /** Nor this near a healing draught or the foot of a rope lift, where it would only be in the way of the eye. */
  clearOfDraughts: 1.8,
  clearOfLifts: 2.2,
  /** Seconds after it bursts before one may come back... */
  back: 45,
  /** ...with no body this near... */
  backClear: 5,
  /** ...and the eye at least this far off. */
  backUnseen: 16,
  /** Seconds one takes to swell back into being. */
  grow: 0.4,
  /** Seconds a piece lies still before it goes, and how long it takes to shrink away. */
  linger: 7,
  fade: 0.7,
  /** Pulls pieces down a little harder than the world does heroes, so they fly briskly and settle soon. */
  gravity: 15,
  /** How far a weapon swung reaches, and how wide either side of the way the swinger looks, in radians. */
  swing: 2.6,
  swingWide: 1.2,
} as const;

// --------------------------------------------------------------------------------------- where they stand

/** The height of the floor at a place, looking down from a little above `near`; null for none, or inside something. */
export type FloorAt = (x: number, z: number, near: number) => number | null;
/** True when nothing solid is within `reach` of an upright line from `foot` to `top`: the map's own solid shape asked. */
export type OpenAt = (x: number, z: number, foot: number, top: number, reach: number) => boolean;

/** Asks a map's solid shape whether a place is open: looking out every way, low and at the middle. */
export const openBy = (ray: (from: V3, dir: V3, max: number) => unknown): OpenAt => (x, z, foot, top, reach) => {
  for (const y of [foot + 0.08, (foot + top) / 2, top - 0.04]) {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      if (ray({ x, y, z }, { x: Math.cos(a), y: 0, z: Math.sin(a) }, reach)) return false;
    }
  }
  return true;
};

/** What a thing on the map gathers about it, and how many: the chances of none, one, two and three. */
interface Gathering {
  mix: Partial<Record<BreakKind, number>>;
  counts: [number, number, number, number];
  /** True when one may stand on top of it as well. */
  top?: boolean;
}

const STYLE_GATHER: Partial<Record<PieceStyle, Gathering>> = {
  crate: { mix: { crate: 0.35, pot: 0.35, keg: 0.15, urn: 0.15 }, counts: [0.4, 0.32, 0.18, 0.1], top: true },
  barrel: { mix: { keg: 0.45, crate: 0.3, pot: 0.25 }, counts: [0.4, 0.32, 0.18, 0.1], top: true },
  haybale: { mix: { crate: 0.45, keg: 0.35, pot: 0.2 }, counts: [0.55, 0.28, 0.17, 0] },
  column: { mix: { urn: 0.6, pot: 0.4 }, counts: [0.3, 0.4, 0.3, 0] },
  ruin: { mix: { urn: 0.5, pot: 0.5 }, counts: [0.9, 0.08, 0.02, 0] },
};

/** The modelled props, as round things of about this reach, and what gathers round them. */
const PROP_GATHER: Partial<Record<PropKind, Gathering & { reach: number }>> = {
  market_stall: { reach: 1.5, mix: { crate: 0.35, pot: 0.3, urn: 0.2, keg: 0.15 }, counts: [0.05, 0.3, 0.4, 0.25] },
  hay_cart: { reach: 1.4, mix: { crate: 0.5, keg: 0.5 }, counts: [0.35, 0.4, 0.25, 0] },
  well: { reach: 1.0, mix: { pot: 0.5, urn: 0.5 }, counts: [0.15, 0.4, 0.3, 0.15] },
};

const pick = <T extends string>(mix: Partial<Record<T, number>>, roll: number): T => {
  const entries = Object.entries(mix) as Array<[T, number]>;
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let at = roll * total;
  for (const [k, w] of entries) if ((at -= w) <= 0) return k;
  return entries[entries.length - 1]![0];
};

const countOf = (chances: [number, number, number, number], roll: number): number => {
  for (let n = 0; n < 4; n++) if ((roll -= chances[n]!) <= 0) return n;
  return 0;
};

/** A turn about the upright out of a piece's quaternion, for pieces that are only turned that way. */
const yawOf = (q: { y: number; w: number }): number => 2 * Math.atan2(q.y, q.w);

/** True if a standing cylinder of reach `r` from `foot` up to `top` would cut into the piece. */
const cuts = (piece: Piece, x: number, z: number, foot: number, top: number, r: number): boolean => {
  if (piece.style === 'ground') return false;
  if (piece.shape === 'cylinder') {
    if (foot + 0.04 >= piece.pos.y + piece.halfHeight || top <= piece.pos.y - piece.halfHeight) return false;
    return Math.hypot(x - piece.pos.x, z - piece.pos.z) < r + piece.radius;
  }
  // A ramp is solid from its walk down to the ground: anywhere over its foot and under its top end.
  if (piece.ramp) {
    const high = Math.max(piece.ramp.from.y, piece.ramp.to.y);
    if (foot + 0.04 >= high) return false;
  }
  // Into the box's own frame, by the inverse of its turn.
  const q = piece.rot;
  const toLocal = (px: number, py: number, pz: number): [number, number, number] => {
    const dx = px - piece.pos.x, dy = py - piece.pos.y, dz = pz - piece.pos.z;
    // v' = q* v q, written out for a unit quaternion.
    const qx = -q.x, qy = -q.y, qz = -q.z, qw = q.w;
    const tx = 2 * (qy * dz - qz * dy), ty = 2 * (qz * dx - qx * dz), tz = 2 * (qx * dy - qy * dx);
    return [dx + qw * tx + (qy * tz - qz * ty), dy + qw * ty + (qz * tx - qx * tz), dz + qw * tz + (qx * ty - qy * tx)];
  };
  const h = piece.half;
  for (const y of [foot + 0.06, (foot + top) / 2, top - 0.02]) {
    const [lx, ly, lz] = toLocal(x, y, z);
    if (!piece.ramp && Math.abs(ly) > h.y + 0.02) continue;
    const cx = Math.max(-h.x, Math.min(h.x, lx)), cz = Math.max(-h.z, Math.min(h.z, lz));
    if (Math.hypot(lx - cx, lz - cz) < r) return true;
  }
  return false;
};

/**
 * Where a map's breakables stand: gathered by its crates, barrels, hay, stalls, carts, wells and columns, on
 * level floor beside them (or now and then on top), clear of everything solid, of each other, and of where the
 * teams come in. The same map always gives the same places.
 */
export const placeBreakables = (map: MapDef, floorAt: FloorAt, open: OpenAt = () => true, seed = 20261205): BreakSpot[] => {
  const random = rng(seed);
  const spots: BreakSpot[] = [];
  const pieces = map.pieces;
  const clear = (x: number, z: number, foot: number, kind: BreakKind, size: number, on?: number): boolean => {
    const { r, h } = BREAK_SHAPE[kind];
    const reach = r * size, top = foot + h * size;
    for (const s of map.spawns) if (Math.hypot(x - s.pos.x, z - s.pos.z) < BREAKS.clearOfSpawns) return false;
    for (const d of map.draughts ?? []) if (Math.hypot(x - d.x, z - d.z) < BREAKS.clearOfDraughts) return false;
    for (const l of map.lifts ?? []) if (Math.hypot(x - l.foot.x, z - l.foot.z) < BREAKS.clearOfLifts) return false;
    for (const [i, s] of spots.entries()) {
      if (i === on) continue;
      const theirs = BREAK_SHAPE[s.kind];
      if (foot >= s.y + theirs.h * s.size - 0.02 || top <= s.y + 0.02) continue;
      if (Math.hypot(x - s.x, z - s.z) < reach + theirs.r * s.size + BREAKS.gap) return false;
    }
    for (const piece of pieces) if (cuts(piece, x, z, foot, top, reach + BREAKS.gap)) return false;
    if (!open(x, z, foot, top, reach + BREAKS.gap)) return false;
    // Level floor at its feet, all the way round: not over the edge of a step, nor on a slope.
    const floor = floorAt(x, z, foot);
    if (floor === null || Math.abs(floor - foot) > 0.08) return false;
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.4;
      const f = floorAt(x + Math.cos(a) * reach * 0.8, z + Math.sin(a) * reach * 0.8, foot);
      if (f === null || Math.abs(f - foot) > 0.1) return false;
    }
    return true;
  };

  interface Anchor { x: number; z: number; foot: number; top: number; yaw: number; hx: number; hz: number; round: boolean; gather: Gathering }
  const anchors: Anchor[] = [];
  for (const piece of pieces) {
    const gather = piece.style ? STYLE_GATHER[piece.style] : undefined;
    if (!gather) continue;
    if (piece.shape === 'cylinder') {
      anchors.push({ x: piece.pos.x, z: piece.pos.z, foot: piece.pos.y - piece.halfHeight, top: piece.pos.y + piece.halfHeight, yaw: 0, hx: piece.radius, hz: piece.radius, round: true, gather });
    } else {
      // A tipped piece (a fallen stone) gathers nothing: its sides are not upright.
      if (Math.abs(piece.rot.x) > 0.02 || Math.abs(piece.rot.z) > 0.02) continue;
      anchors.push({ x: piece.pos.x, z: piece.pos.z, foot: piece.pos.y - piece.half.y, top: piece.pos.y + piece.half.y, yaw: yawOf(piece.rot), hx: piece.half.x, hz: piece.half.z, round: false, gather });
    }
  }
  for (const prop of map.props ?? []) {
    const gather = PROP_GATHER[prop.kind];
    if (!gather) continue;
    anchors.push({ x: prop.x, z: prop.z, foot: prop.y ?? 0, top: (prop.y ?? 0) + 2, yaw: prop.yaw, hx: gather.reach, hz: gather.reach, round: true, gather });
  }
  // A fair shuffle, so that the first things on the map do not take every place before the cap is reached.
  for (let i = anchors.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [anchors[i], anchors[j]] = [anchors[j]!, anchors[i]!];
  }

  for (const a of anchors) {
    if (spots.length >= BREAKS.most) break;
    let want = countOf(a.gather.counts, random());
    // Places beside it: along each side and at the corners of a box, round about a round thing.
    const places: Array<[number, number]> = [];
    const cos = Math.cos(a.yaw), sin = Math.sin(a.yaw);
    const turn = (lx: number, lz: number): [number, number] => [a.x + lx * cos + lz * sin, a.z - lx * sin + lz * cos];
    if (a.round) {
      const n = 10, start = random() * Math.PI * 2;
      for (let k = 0; k < n; k++) {
        const ang = start + (k / n) * Math.PI * 2;
        places.push([Math.cos(ang), Math.sin(ang)]);
      }
    } else {
      for (const t of [-0.6, 0, 0.6]) places.push([t, 2], [t, -2], [2, t], [-2, t]);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) places.push([sx * 1.5, sz * 1.5]);
    }
    for (let i = places.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [places[i], places[j]] = [places[j]!, places[i]!];
    }
    for (const [u, v] of places) {
      if (want <= 0 || spots.length >= BREAKS.most) break;
      const kind = pick(a.gather.mix, random());
      const size = 0.88 + random() * 0.24;
      const reach = BREAK_SHAPE[kind].r * size + BREAKS.gap + 0.02;
      let x: number, z: number;
      if (a.round) {
        // Close in as near as the thing allows: a well's kerb, a stall's posts.
        let placed = false;
        for (const share of [0.55, 0.75, 1]) {
          x = a.x + u * (a.hx * share + reach);
          z = a.z + v * (a.hz * share + reach);
          if (clear(x, z, a.foot, kind, size)) {
            spots.push({ kind, x, y: a.foot, z, yaw: random() * Math.PI * 2, size });
            want--;
            placed = true;
            break;
          }
        }
        if (!placed) continue;
      } else {
        const lx = Math.abs(u) > 1 ? Math.sign(u) * (a.hx + reach) : u * a.hx;
        const lz = Math.abs(v) > 1 ? Math.sign(v) * (a.hz + reach) : v * a.hz;
        [x, z] = turn(lx, lz);
        if (!clear(x, z, a.foot, kind, size)) continue;
        // A crate set square to the one it stands by, or a little askew; round things any way round.
        spots.push({ kind, x, y: a.foot, z, yaw: kind === 'crate' ? a.yaw + (random() - 0.5) * 0.5 : random() * Math.PI * 2, size });
        want--;
      }
    }
    // Now and then a pot or a little crate up on a crate or a barrel, where it is low enough to be seen there.
    if (a.gather.top && spots.length < BREAKS.most && a.top - a.foot <= 1.3 && Math.min(a.hx, a.hz) >= 0.4 && random() < 0.3) {
      const kind = pick({ pot: 0.45, urn: 0.2, crate: 0.2, keg: 0.15 } as Partial<Record<BreakKind, number>>, random());
      const size = 0.85 + random() * 0.15;
      if (BREAK_SHAPE[kind].r * size <= Math.min(a.hx, a.hz) && clear(a.x, a.z, a.top, kind, size)) {
        spots.push({ kind, x: a.x, y: a.top, z: a.z, yaw: kind === 'crate' ? a.yaw + (random() - 0.5) * 0.4 : random() * Math.PI * 2, size });
      }
    }
  }
  // Something may stand on another that was placed: say so, so that it goes when that one does.
  for (const [i, s] of spots.entries()) {
    for (const [j, b] of spots.entries()) {
      if (i === j) continue;
      const top = b.y + BREAK_SHAPE[b.kind].h * b.size;
      if (Math.abs(s.y - top) < 0.02 && Math.hypot(s.x - b.x, s.z - b.z) < BREAK_SHAPE[b.kind].r * b.size) s.on = j;
    }
  }
  return spots;
};

// ------------------------------------------------------------------------------------------- the models

export type BreakMat = 'clay' | 'plank' | 'post' | 'iron';
type Mat = BreakMat;

/** What they are made of, as the world's own photographed surfaces, held to each copy as it turns. */
export const breakMaterials = (): Record<BreakMat, THREE.Material> => ({
  clay: realMaterial({ set: 'plastered_wall', size: 0.7, color: 0xe0956a, relief: 0.8, blotch: 0.4, objectSpace: true, instanced: true }),
  plank: realMaterial({ set: 'weathered_brown_planks', size: 0.8, color: 0xd2bea4, relief: 1.2, objectSpace: true, instanced: true }),
  post: realMaterial({ set: 'rough_wood', size: 0.7, color: 0xcbb9a2, relief: 1.2, objectSpace: true, instanced: true }),
  iron: realMaterial({ set: 'rusty_metal_04', size: 0.6, color: 0x77726c, metalness: 1, roughness: 0.85, objectSpace: true, instanced: true }),
});

const lathe = (points: Array<[number, number]>, segments: number): THREE.BufferGeometry =>
  new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments);

/** The radius of a lathe's outline at a height, between its outer points. */
const radiusAt = (points: Array<[number, number]>, y: number): number => {
  for (let i = 1; i < points.length; i++) {
    const [r0, y0] = points[i - 1]!, [r1, y1] = points[i]!;
    if (y1 > y0 && y >= y0 && y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return points[0]![0];
};

/** A squat pot, an urn with handles, and their outlines: out from the middle of the foot, up, over the lip, in. */
const POT: Array<[number, number]> = [[0.001, 0], [0.14, 0], [0.165, 0.025], [0.235, 0.12], [0.258, 0.2], [0.252, 0.27], [0.22, 0.34], [0.17, 0.4], [0.13, 0.425], [0.138, 0.45], [0.158, 0.468], [0.146, 0.472], [0.118, 0.452], [0.1, 0.4], [0.001, 0.36]];
const URN: Array<[number, number]> = [[0.001, 0], [0.09, 0], [0.11, 0.03], [0.17, 0.13], [0.215, 0.27], [0.225, 0.36], [0.205, 0.46], [0.15, 0.56], [0.095, 0.62], [0.085, 0.67], [0.105, 0.705], [0.122, 0.72], [0.11, 0.724], [0.075, 0.69], [0.06, 0.64], [0.001, 0.55]];

const buildIntact = (kind: BreakKind): Batcher => {
  const b = new Batcher(kind.length * 7 + 3);
  if (kind === 'pot' || kind === 'urn') {
    const outline = kind === 'pot' ? POT : URN;
    b.add('clay', lathe(outline, 22), [0, 0, 0], { gradient: [0.62, 1.05] });
    // Painted bands round the shoulder, a little proud of it.
    const bands = kind === 'pot' ? [0.255, 0.33] : [0.33, 0.44, 0.5];
    for (const y of bands) {
      const r = radiusAt(outline, y) + 0.003;
      b.add('clay', new THREE.CylinderGeometry(r - 0.004, r, 0.022, 22, 1, true), [0, y, 0], { tint: 0x5d3524 });
    }
    if (kind === 'urn') {
      // Two loop handles from the shoulder up to the neck, leaning in with it.
      for (const s of [-1, 1]) b.add('clay', new THREE.TorusGeometry(0.06, 0.014, 6, 10, Math.PI), [s * 0.15, 0.565, 0], { gradient: [0.8, 1] }, [0, 0, -s * 0.87]);
    }
  } else if (kind === 'crate') {
    const w = 0.52, e = 0.065;
    b.add('plank', chunkyBox(w - 0.04, w - 0.04, w - 0.04, 0.01), [0, w / 2, 0], { tint: 0xeadfcd, gradient: [0.8, 1.04] });
    const o = w / 2 - e / 2;
    for (const [ax, ay, az] of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const) {
      for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) {
        const size: [number, number, number] = [ax ? w + 0.005 : e, ay ? w + 0.005 : e, az ? w + 0.005 : e];
        const off: [number, number, number] = ax ? [0, w / 2 + s1 * o, s2 * o] : ay ? [s1 * o, w / 2, s2 * o] : [s1 * o, w / 2 + s2 * o, 0];
        b.add('post', chunkyBox(size[0], size[1], size[2], 0.012), off, { tint: 0xd9c8b1, vary: 0.08, gradient: [0.82, 1.02] });
      }
    }
    // A brace across two of the faces.
    for (const s of [-1, 1]) b.add('post', chunkyBox(0.05, Math.hypot(w, w) * 0.86, 0.03, 0.01), [0, w / 2, s * (w / 2 + 0.008)], { tint: 0xcdbba3 }, [0, 0, Math.PI / 4]);
  } else {
    const h = 0.64, r = 0.25;
    const profile = [0, 0.12, 0.3, 0.5, 0.7, 0.88, 1].map((t) => new THREE.Vector2(r * (0.84 + 0.16 * Math.sin(t * Math.PI)), t * h));
    b.add('post', new THREE.LatheGeometry([new THREE.Vector2(0.001, 0), ...profile, new THREE.Vector2(0.001, h)], 18), [0, 0, 0], { tint: 0xf0e2cf, gradient: [0.7, 1.04] });
    for (const t of [0.12, 0.3, 0.7, 0.88]) {
      const hoop = r * (0.84 + 0.16 * Math.sin(t * Math.PI)) + 0.006;
      b.add('iron', new THREE.CylinderGeometry(hoop, hoop, 0.035, 18, 1, true), [0, t * h, 0], {});
    }
    b.add('plank', new THREE.CylinderGeometry(r * 0.8, r * 0.8, 0.02, 16), [0, h - 0.006, 0], { tint: 0xcdb698 });
  }
  return b;
};

/**
 * A shard of something round: a curved piece of its wall `arc` radians round and `h` tall, `t` thick, with a
 * broken edge. Made lying down, its thin way along Y, its middle at the origin.
 */
const shardGeo = (radius: number, arc: number, h: number, t: number, seed: number, point = 0): THREE.BufferGeometry => {
  const random = rng(seed);
  const cols = 4, rows = 2;
  const out: number[] = [];
  // Each corner of the outline pushed in a little at random, the same for the outer and inner faces.
  const jag: number[][] = [];
  for (let i = 0; i <= cols; i++) {
    jag.push([]);
    for (let j = 0; j <= rows; j++) {
      const edge = i === 0 || i === cols || j === 0 || j === rows;
      jag[i]!.push(edge ? (random() - 0.5) * (point > 0 ? 0.5 : 0.3) : 0);
    }
  }
  // A broken piece of pot is no neat square: with `point`, its sides close in toward a blunt tip off to one side.
  const tip = 0.25 + random() * 0.5;
  const at = (i: number, j: number, inner: boolean): [number, number, number] => {
    const across = i / cols + (tip - i / cols) * point * (j / rows);
    const u = (across - 0.5) * arc * (1 + jag[i]![j]! * (j === 0 || j === rows ? 1 : 0));
    const v = (j / rows - 0.5) * h * (1 + jag[i]![j]! * (i === 0 || i === cols ? 1 : 0));
    const r = inner ? radius - t : radius;
    return [r * Math.sin(u), r * Math.cos(u) - radius + t / 2, v];
  };
  const tri = (a: number[], b: number[], c: number[]): void => {
    out.push(...a, ...b, ...c);
  };
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const a = at(i, j, false), b = at(i + 1, j, false), c = at(i + 1, j + 1, false), d = at(i, j + 1, false);
      tri(a, c, b);
      tri(a, d, c);
      const ai = at(i, j, true), bi = at(i + 1, j, true), ci = at(i + 1, j + 1, true), di = at(i, j + 1, true);
      tri(ai, bi, ci);
      tri(ai, ci, di);
    }
  }
  // The broken edges round the outline, joining the outer face to the inner.
  const ring: Array<[number, number]> = [];
  for (let i = 0; i < cols; i++) ring.push([i, 0]);
  for (let j = 0; j < rows; j++) ring.push([cols, j]);
  for (let i = cols; i > 0; i--) ring.push([i, rows]);
  for (let j = rows; j > 0; j--) ring.push([0, j]);
  for (let k = 0; k < ring.length; k++) {
    const [i0, j0] = ring[k]!, [i1, j1] = ring[(k + 1) % ring.length]!;
    const a = at(i0, j0, false), b = at(i1, j1, false), ai = at(i0, j0, true), bi = at(i1, j1, true);
    tri(a, b, bi);
    tri(a, bi, ai);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  geo.computeVertexNormals();
  return geo;
};

/** The kinds of piece something bursts into, each drawn as many copies of one shape. */
type BitKind = 'shard' | 'chip' | 'board' | 'stick' | 'splinter' | 'stave' | 'hoop' | 'lid';

interface BitMade { mat: Mat; geo: () => THREE.BufferGeometry; most: number; /** Half its thickness, which it lies on. */ rest: number; shade?: { tint?: number; gradient?: [number, number] } }

const BITS: Record<BitKind, BitMade> = {
  shard: { mat: 'clay', geo: () => shardGeo(0.24, 0.95, 0.17, 0.02, 3, 0.8), most: 80, rest: 0.012, shade: { gradient: [0.75, 1] } },
  chip: { mat: 'clay', geo: () => shardGeo(0.24, 0.5, 0.09, 0.018, 7, 0.7), most: 120, rest: 0.01, shade: { gradient: [0.75, 1] } },
  board: { mat: 'plank', geo: () => chunkyBox(0.46, 0.022, 0.11, 0.006), most: 64, rest: 0.011, shade: { tint: 0xeadfcd } },
  stick: { mat: 'post', geo: () => chunkyBox(0.5, 0.055, 0.055, 0.01), most: 48, rest: 0.027, shade: { tint: 0xd9c8b1 } },
  splinter: { mat: 'post', geo: () => chunkyBox(0.2, 0.014, 0.03, 0.004), most: 96, rest: 0.007, shade: { tint: 0xdfcdb5 } },
  stave: { mat: 'post', geo: () => shardGeo(0.25, 0.5, 0.6, 0.022, 11).rotateY(Math.PI / 2), most: 72, rest: 0.012, shade: { tint: 0xf0e2cf, gradient: [0.8, 1] } },
  hoop: { mat: 'iron', geo: () => new THREE.TorusGeometry(0.24, 0.01, 5, 22).rotateX(Math.PI / 2), most: 24, rest: 0.01 },
  lid: { mat: 'plank', geo: () => new THREE.CylinderGeometry(0.2, 0.2, 0.022, 14), most: 20, rest: 0.011, shade: { tint: 0xcdb698 } },
};

/** What each kind bursts into. */
const RECIPE: Record<BreakKind, Array<[BitKind, number]>> = {
  pot: [['shard', 4], ['chip', 7]],
  urn: [['shard', 5], ['chip', 8]],
  crate: [['board', 7], ['stick', 5], ['splinter', 7]],
  keg: [['stave', 9], ['hoop', 3], ['lid', 2], ['splinter', 4]],
};

/** Clay as fired in different kilns: red, pale and dark. */
const CLAYS = [new THREE.Color(1, 1, 1), new THREE.Color(1.02, 0.92, 0.84), new THREE.Color(1.1, 1.02, 0.86), new THREE.Color(0.8, 0.68, 0.6)];

/** What the breakables call on in the game: the map's solid shape, sound, and a puff of dust. */
export interface BreakHooks {
  ray(from: V3, dir: V3, max: number): { distance: number; normal: V3 } | null;
  sound(kind: BreakKind, at: V3, gain: number): void;
  dust(at: THREE.Vector3, color: THREE.Color, power: number): void;
}

interface Bit {
  kind: BitKind;
  slot: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  q: THREE.Quaternion;
  spin: THREE.Vector3;
  size: number;
  /** Each piece drawn a little longer or wider than the next (its thin side kept), so no two look alike. */
  stretch: THREE.Vector3;
  age: number;
  /** Seconds it has lain still, or -1 while it moves. */
  still: number;
  /** How it lies once it has come to rest. */
  lie: THREE.Quaternion;
}

interface Standing {
  spot: BreakSpot;
  /** Index among its kind's copies. */
  slot: number;
  color: THREE.Color;
  broken: boolean;
  /** Seconds since it burst, or since it began to come back. */
  since: number;
  /** 0 to 1 while it swells back into being, 1 when whole. */
  grown: number;
}

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);
const v = new THREE.Vector3(), w = new THREE.Vector3(), m4 = new THREE.Matrix4(), qa = new THREE.Quaternion(), scale = new THREE.Vector3();

/** Things that would break a pot if they ran into it: heroes, summons that walk, the fire cart. */
export interface Body { x: number; y: number; z: number; radius: number; height: number; vx: number; vz: number; mine: boolean }

/** Bursts that are a blow to the ground round about. Heals and cries go off in a circle too, and break nothing. */
const SMASHING = new Set(['boundingCat', 'bristle', 'hundredKnives', 'charnelRush', 'ossuaryGiant', 'vaultingRush', 'avalanche', 'gildedWake', 'shudderstoneTotem', 'unbroken']);
/** Arcs of light that heal, which pass a pot by. */
const KIND_ARCS = new Set(['passingGrace']);

export class Breakables {
  readonly group = new THREE.Group();
  private readonly standing: Standing[] = [];
  private readonly intact = new Map<BreakKind, THREE.InstancedMesh[]>();
  private readonly bitMeshes = new Map<BitKind, THREE.InstancedMesh>();
  private readonly free = new Map<BitKind, number[]>();
  private readonly bits: Bit[] = [];
  private readonly random = rng(91);
  /** Bursts waiting a moment: something that stood on what burst goes just after it. */
  private readonly later: Array<{ i: number; at: number; push: THREE.Vector3; mine: boolean }> = [];
  private clock = 0;
  private checkBack = 0;
  /** Where the cart was last frame, for how fast it rolls. */
  private lastCart: V3 | null = null;
  /** The kinds of piece moved this frame, kept to be cleared rather than made anew. */
  private readonly touched = new Set<BitKind>();

  constructor(spots: readonly BreakSpot[], private readonly hooks: BreakHooks, private readonly materials: Record<BreakMat, THREE.Material> = breakMaterials()) {
    this.group.name = 'breakables';
    const counts = new Map<BreakKind, number>();
    for (const spot of spots) {
      const slot = counts.get(spot.kind) ?? 0;
      counts.set(spot.kind, slot + 1);
      const tone = spot.kind === 'pot' || spot.kind === 'urn' ? CLAYS[Math.floor(this.random() * CLAYS.length)]!.clone() : new THREE.Color().setScalar(0.9 + this.random() * 0.2);
      this.standing.push({ spot, slot, color: tone, broken: false, since: 0, grown: 1 });
    }
    for (const [kind, count] of counts) {
      const made = buildIntact(kind).build(this.materials);
      const meshes: THREE.InstancedMesh[] = [];
      for (const child of made.children as THREE.Mesh[]) {
        const mesh = new THREE.InstancedMesh(child.geometry, child.material, count);
        mesh.name = `breakable:${kind}`;
        mesh.castShadow = mesh.receiveShadow = true;
        meshes.push(mesh);
        this.group.add(mesh);
      }
      this.intact.set(kind, meshes);
    }
    for (const s of this.standing) this.place(s);
    for (const meshes of this.intact.values()) for (const mesh of meshes) mesh.computeBoundingSphere();
    // The pieces, kept ready, all out of sight until something bursts.
    for (const [kind, made] of Object.entries(BITS) as Array<[BitKind, BitMade]>) {
      const b = new Batcher(5);
      b.add(made.mat, made.geo(), [0, 0, 0], made.shade ?? {});
      const child = b.build(this.materials).children[0] as THREE.Mesh;
      const mesh = new THREE.InstancedMesh(child.geometry, child.material, made.most);
      mesh.name = `breakable-bits:${kind}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // They fly anywhere; the copies' bounds would have to be worked out again every frame.
      mesh.frustumCulled = false;
      mesh.visible = false;
      for (let i = 0; i < made.most; i++) {
        mesh.setMatrixAt(i, ZERO);
        mesh.setColorAt(i, new THREE.Color(1, 1, 1));
      }
      this.bitMeshes.set(kind, mesh);
      this.free.set(kind, Array.from({ length: made.most }, (_, i) => made.most - 1 - i));
      this.group.add(mesh);
    }
  }

  /** How many stand whole, for tests and the robot. */
  get whole(): number {
    return this.standing.filter((s) => !s.broken).length;
  }

  get flying(): number {
    return this.bits.length;
  }

  /** Puts one up as it stands, swollen as far as `grown`. */
  private place(s: Standing): void {
    const { spot } = s;
    const grow = s.broken ? 0 : s.grown >= 1 ? 1 : 1 - (1 - s.grown) ** 3;
    if (grow <= 0) m4.copy(ZERO);
    else m4.compose(v.set(spot.x, spot.y, spot.z), qa.setFromAxisAngle(UP, spot.yaw), scale.setScalar(spot.size * grow));
    for (const mesh of this.intact.get(spot.kind) ?? []) {
      mesh.setMatrixAt(s.slot, m4);
      mesh.setColorAt(s.slot, s.color);
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /** Every one whole again and every piece gone: a new match. */
  reset(): void {
    for (const s of this.standing) {
      s.broken = false;
      s.grown = 1;
      s.since = 0;
      this.place(s);
    }
    while (this.bits.length > 0) this.drop(this.bits.length - 1);
    this.later.length = 0;
  }

  /** Breaks the one at `i`, its pieces thrown by `push` (metres a second) and outward from its middle. */
  burst(i: number, push: THREE.Vector3, mine: boolean): void {
    const s = this.standing[i];
    if (!s || s.broken) return;
    const { spot } = s;
    s.broken = true;
    s.since = 0;
    this.place(s);
    const shape = BREAK_SHAPE[spot.kind];
    const mid = new THREE.Vector3(spot.x, spot.y + (shape.h * spot.size) / 2, spot.z);
    const power = THREE.MathUtils.clamp(push.length() / 6, 0.45, 1.7);
    for (const [kind, count] of RECIPE[spot.kind]) {
      for (let k = 0; k < count; k++) {
        const pos = new THREE.Vector3((this.random() - 0.5) * shape.r * 1.1, (this.random() - 0.5) * shape.h * 0.8, (this.random() - 0.5) * shape.r * 1.1).multiplyScalar(spot.size).add(mid);
        const out = w.copy(pos).sub(mid).setY(0);
        if (out.lengthSq() < 1e-6) out.set(this.random() - 0.5, 0, this.random() - 0.5);
        out.normalize();
        const vel = push.clone().multiplyScalar(0.5 + this.random() * 0.5);
        vel.addScaledVector(out, (1 + this.random() * 2.4) * (0.6 + 0.4 * power));
        vel.y += (1.4 + this.random() * 2.6) * Math.min(power, 1.2);
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.random() * 6.3, this.random() * 6.3, this.random() * 6.3));
        const spin = new THREE.Vector3(this.random() - 0.5, this.random() - 0.5, this.random() - 0.5).normalize().multiplyScalar(5 + this.random() * 12);
        const lie = new THREE.Quaternion().setFromAxisAngle(UP, this.random() * Math.PI * 2);
        // A shard lies either way up.
        if ((kind === 'shard' || kind === 'chip' || kind === 'stave') && this.random() < 0.5) lie.multiply(qa.setFromAxisAngle(w.set(1, 0, 0), Math.PI));
        const stretch = new THREE.Vector3(0.7 + this.random() * 0.6, 1, 0.7 + this.random() * 0.6);
        // Pieces of pot each a shade apart, as a real pot is lighter on its glaze than its broken clay.
        const tone = kind === 'shard' || kind === 'chip' ? s.color.clone().multiplyScalar(0.8 + this.random() * 0.25) : s.color;
        this.spawn({ kind, slot: -1, pos, vel, q, spin, size: spot.size * (0.85 + this.random() * 0.3), stretch, age: 0, still: -1, lie }, tone);
      }
    }
    this.hooks.sound(spot.kind, mid, mine ? 1 : 0.7);
    this.hooks.dust(mid, spot.kind === 'pot' || spot.kind === 'urn' ? new THREE.Color(0.78, 0.55, 0.4).multiply(s.color) : new THREE.Color(0.66, 0.56, 0.44), power);
    // Anything standing on it falls with it.
    for (const [j, other] of this.standing.entries()) {
      if (other.spot.on === i && !other.broken) this.later.push({ i: j, at: this.clock + 0.07, push: push.clone().multiplyScalar(0.6), mine });
    }
  }

  private spawn(bit: Bit, color: THREE.Color): void {
    const free = this.free.get(bit.kind)!;
    let slot = free.pop();
    if (slot === undefined) {
      // Every copy is in use: the oldest of this kind goes to make room.
      const oldest = this.bits.findIndex((b) => b.kind === bit.kind);
      if (oldest < 0) return;
      slot = this.bits[oldest]!.slot;
      this.bits.splice(oldest, 1);
    }
    bit.slot = slot;
    const mesh = this.bitMeshes.get(bit.kind)!;
    mesh.setColorAt(slot, color);
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.visible = true;
    this.bits.push(bit);
  }

  private drop(index: number): void {
    const bit = this.bits[index]!;
    const mesh = this.bitMeshes.get(bit.kind)!;
    mesh.setMatrixAt(bit.slot, ZERO);
    mesh.instanceMatrix.needsUpdate = true;
    this.free.get(bit.kind)!.push(bit.slot);
    this.bits.splice(index, 1);
    if (!this.bits.some((b) => b.kind === bit.kind)) mesh.visible = false;
  }

  /** Breaks every one within `reach` of a point, thrown out from it, harder the nearer. */
  blast(at: V3, reach: number, strength: number, mine: boolean): void {
    for (const [i, s] of this.standing.entries()) {
      if (s.broken) continue;
      const shape = BREAK_SHAPE[s.spot.kind];
      const midY = s.spot.y + (shape.h * s.spot.size) / 2;
      const dx = s.spot.x - at.x, dy = midY - at.y, dz = s.spot.z - at.z;
      const d = Math.hypot(dx, dy, dz);
      const r = shape.r * s.spot.size;
      if (d > reach + r) continue;
      const near = 1 - Math.min(1, Math.max(0, d - r) / Math.max(reach, 0.01));
      const flat = Math.hypot(dx, dz) || 1;
      const push = new THREE.Vector3((dx / flat) * strength * (0.5 + 0.5 * near), strength * 0.25 * near, (dz / flat) * strength * (0.5 + 0.5 * near));
      this.burst(i, push, mine);
    }
  }

  /** Breaks every one a line passes through, within `width` of it, thrown along the line. */
  line(from: V3, to: V3, width: number, strength: number, mine: boolean): void {
    const lx = to.x - from.x, ly = to.y - from.y, lz = to.z - from.z;
    const len2 = lx * lx + ly * ly + lz * lz;
    if (len2 < 1e-8) return this.blast(to, width, strength, mine);
    const len = Math.sqrt(len2);
    // Called for every shot in flight every frame: see `update`.
    const standing = this.standing;
    for (let i = 0; i < standing.length; i++) {
      const s = standing[i]!;
      if (s.broken) continue;
      const shape = BREAK_SHAPE[s.spot.kind];
      const r = shape.r * s.spot.size, h = shape.h * s.spot.size;
      // The nearest point of the line to the thing's upright middle, then whether it is inside its height and reach.
      const t = Math.max(0, Math.min(1, ((s.spot.x - from.x) * lx + (s.spot.y + h / 2 - from.y) * ly + (s.spot.z - from.z) * lz) / len2));
      const px = from.x + lx * t, py = from.y + ly * t, pz = from.z + lz * t;
      if (py < s.spot.y - width || py > s.spot.y + h + width) continue;
      const ex = px - s.spot.x, ez = pz - s.spot.z;
      if (ex * ex + ez * ez > (r + width) * (r + width)) continue;
      this.burst(i, new THREE.Vector3((lx / len) * strength, Math.max(0, (ly / len) * strength) + 0.8, (lz / len) * strength), mine);
    }
  }

  /** What the rules say happened: blows that land near one break it. */
  handle(ev: SimEvent, world: WorldView, me: number): void {
    const mine = 'unit' in ev && ev.unit === me;
    switch (ev.type) {
      case 'impact':
        this.blast(ev.pos, 0.45, 4, mine);
        break;
      case 'burst':
        if (SMASHING.has(ev.ability)) this.blast(ev.pos, ev.radius, 7, mine);
        break;
      case 'meteorImpact':
        this.blast(ev.pos, ev.radius, 12, false);
        break;
      case 'frostRing':
        this.blast(ev.pos, ev.radius, 5, mine);
        break;
      case 'strikeLand':
        this.blast(ev.pos, ev.radius, 8, false);
        if (ev.length > 0) {
          const end = { x: ev.pos.x + Math.sin(ev.yaw) * ev.length, y: ev.pos.y + 0.4, z: ev.pos.z + Math.cos(ev.yaw) * ev.length };
          this.line({ x: ev.pos.x, y: ev.pos.y + 0.4, z: ev.pos.z }, end, ev.radius, 7, false);
        }
        break;
      case 'ray':
        this.line(ev.from, ev.to, 0.25, 3, mine);
        break;
      case 'beam':
        if (ev.bounce) {
          this.line(ev.from, ev.bounce, 0.35, 6, mine);
          this.line(ev.bounce, ev.to, 0.35, 6, mine);
        } else this.line(ev.from, ev.to, 0.35, 6, mine);
        break;
      case 'arc':
        if (!KIND_ARCS.has(ev.ability)) this.line(ev.from, ev.to, 0.2, 3, mine);
        break;
      case 'melee': {
        const unit = world.unit(ev.unit);
        if (!unit) break;
        const aim = world.aim(unit);
        const flat = Math.hypot(aim.x, aim.z) || 1;
        const fx = aim.x / flat, fz = aim.z / flat;
        for (const [i, s] of this.standing.entries()) {
          if (s.broken) continue;
          const dx = s.spot.x - unit.pos.x, dz = s.spot.z - unit.pos.z;
          const d = Math.hypot(dx, dz);
          if (d > BREAKS.swing + BREAK_SHAPE[s.spot.kind].r * s.spot.size) continue;
          if (s.spot.y > unit.pos.y + unit.height || s.spot.y + BREAK_SHAPE[s.spot.kind].h < unit.pos.y - 0.6) continue;
          if (d > 0.4 && Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / d))) > BREAKS.swingWide) continue;
          this.burst(i, new THREE.Vector3(fx * 5, 1.2, fz * 5), mine);
        }
        break;
      }
      case 'land':
        if (ev.speed > 9) {
          const unit = world.unit(ev.unit);
          if (unit) this.blast(unit.pos, 0.9, 3.5, mine);
        }
        break;
      default:
        break;
    }
  }

  /**
   * One frame: bodies that run into one break it, shots that fly through one break it, the pieces fly and
   * settle, and those long gone come back where nobody will see them do it.
   */
  update(dt: number, world: WorldView, eye: THREE.Vector3, me: number, cart: V3 | null): void {
    if (dt <= 0) return;
    this.clock += dt;
    for (let k = this.later.length - 1; k >= 0; k--) {
      const l = this.later[k]!;
      if (this.clock >= l.at) {
        this.later.splice(k, 1);
        this.burst(l.i, l.push, l.mine);
      }
    }
    const bodies = this.bodies(world, me, cart, dt);
    // Run into. Every frame goes over every body and every one standing, so nothing here takes memory (an
    // entries() pair would be made for each) and lengths are compared squared.
    const standing = this.standing;
    for (const b of bodies) {
      for (let i = 0; i < standing.length; i++) {
        const s = standing[i]!;
        if (s.broken) continue;
        const shape = BREAK_SHAPE[s.spot.kind];
        const dx = s.spot.x - b.x, dz = s.spot.z - b.z;
        if (Math.abs(dx) > 2 || Math.abs(dz) > 2) continue;
        if (b.y > s.spot.y + shape.h * s.spot.size || b.y + b.height < s.spot.y) continue;
        const d = Math.hypot(dx, dz);
        if (d > b.radius + shape.r * s.spot.size * 0.85) continue;
        const speed = Math.hypot(b.vx, b.vz);
        const away = d > 1e-3 ? v.set(dx / d, 0, dz / d) : v.set(1, 0, 0);
        const push = new THREE.Vector3(b.vx * 0.9, 0.6, b.vz * 0.9).addScaledVector(away, speed < 0.5 ? 1.8 : 1.2);
        this.burst(i, push, b.mine);
      }
    }
    // Shot through.
    for (const p of world.projectiles) this.line(p.prevPos, p.pos, p.radius + 0.05, 4.5, p.owner === me);
    this.fly(dt, bodies);
    // Come back, now and then looked for.
    this.checkBack -= dt;
    const looking = this.checkBack <= 0;
    if (looking) this.checkBack = 0.5;
    for (const s of this.standing) {
      if (s.broken) {
        s.since += dt;
        if (!looking || s.since < BREAKS.back) continue;
        if (s.spot.on !== undefined && this.standing[s.spot.on]?.broken) continue;
        if (Math.hypot(eye.x - s.spot.x, eye.y - s.spot.y, eye.z - s.spot.z) < BREAKS.backUnseen) continue;
        if (bodies.some((b) => Math.hypot(b.x - s.spot.x, b.z - s.spot.z) < BREAKS.backClear)) continue;
        s.broken = false;
        s.grown = 0;
        this.place(s);
      } else if (s.grown < 1) {
        s.grown = Math.min(1, s.grown + dt / BREAKS.grow);
        this.place(s);
      }
    }
  }

  private bodies(world: WorldView, me: number, cart: V3 | null, dt: number): Body[] {
    const out: Body[] = [];
    for (const u of world.units) {
      if (!u.alive) continue;
      if (u.kind === 'summon' && !walks(u)) continue;
      out.push({ x: u.pos.x, y: u.pos.y, z: u.pos.z, radius: u.radius, height: u.height, vx: u.vel.x, vz: u.vel.z, mine: u.id === me });
    }
    if (cart) {
      const last = this.lastCart;
      out.push({ x: cart.x, y: cart.y, z: cart.z, radius: 1.25, height: 1.8, vx: last ? (cart.x - last.x) / dt : 0, vz: last ? (cart.z - last.z) / dt : 0, mine: false });
      this.lastCart = { x: cart.x, y: cart.y, z: cart.z };
    } else this.lastCart = null;
    return out;
  }

  /** The pieces in the air, and those lying about, which a hero running through kicks up again. */
  private fly(dt: number, bodies: readonly Body[]): void {
    const g = BREAKS.gravity;
    const touched = this.touched;
    touched.clear();
    for (let k = this.bits.length - 1; k >= 0; k--) {
      const bit = this.bits[k]!;
      bit.age += dt;
      const made = BITS[bit.kind];
      if (bit.still >= 0) {
        bit.still += dt;
        for (const b of bodies) {
          // Every piece lying about against every body, every frame: lengths compared squared.
          if (b.vx * b.vx + b.vz * b.vz < 4 || bit.pos.y < b.y - 0.3 || bit.pos.y > b.y + 0.5) continue;
          const dx = bit.pos.x - b.x, dz = bit.pos.z - b.z, reach = b.radius + 0.12;
          if (dx * dx + dz * dz > reach * reach) continue;
          bit.still = -1;
          bit.vel.set(b.vx * 0.5 + (this.random() - 0.5) * 1.2, 1.2 + this.random() * 1.4, b.vz * 0.5 + (this.random() - 0.5) * 1.2);
          bit.spin.set(this.random() - 0.5, this.random() - 0.5, this.random() - 0.5).normalize().multiplyScalar(6 + this.random() * 8);
          break;
        }
      }
      if (bit.still < 0) {
        bit.vel.y -= g * dt;
        bit.vel.multiplyScalar(Math.max(0, 1 - 0.12 * dt));
        const stepLen = bit.vel.length() * dt;
        if (stepLen > 1e-5) {
          const dir = w.copy(bit.vel).normalize();
          const hit = this.hooks.ray(bit.pos, dir, stepLen + made.rest + 0.01);
          if (hit) {
            const n = v.set(hit.normal.x, hit.normal.y, hit.normal.z);
            if (n.lengthSq() < 0.5) n.set(0, 1, 0);
            bit.pos.addScaledVector(dir, Math.max(0, hit.distance - made.rest - 0.005));
            const vn = bit.vel.dot(n);
            if (vn < 0) bit.vel.addScaledVector(n, -1.3 * vn);
            const tangent = w.copy(bit.vel).addScaledVector(n, -bit.vel.dot(n));
            bit.vel.addScaledVector(tangent, -0.4);
            bit.spin.multiplyScalar(0.6);
            if (n.y > 0.55 && bit.vel.length() < 1.3) {
              bit.still = 0;
              bit.vel.set(0, 0, 0);
              bit.spin.set(0, 0, 0);
            }
          } else bit.pos.addScaledVector(bit.vel, dt);
        }
        const turn = bit.spin.length() * dt;
        if (turn > 1e-6) bit.q.premultiply(qa.setFromAxisAngle(w.copy(bit.spin).normalize(), turn));
      } else if (bit.still < 0.25) {
        // Settles flat on whatever it came down on.
        bit.q.slerp(bit.lie, Math.min(1, dt * 14));
      }
      const fading = bit.still > BREAKS.linger ? (bit.still - BREAKS.linger) / BREAKS.fade : 0;
      if (fading >= 1 || bit.age > 20 || bit.pos.y < -60) {
        this.drop(k);
        continue;
      }
      m4.compose(bit.pos, bit.q, scale.copy(bit.stretch).multiplyScalar(bit.size * (1 - fading)));
      this.bitMeshes.get(bit.kind)!.setMatrixAt(bit.slot, m4);
      touched.add(bit.kind);
    }
    for (const kind of touched) this.bitMeshes.get(kind)!.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    const geos = new Set<THREE.BufferGeometry>();
    for (const meshes of this.intact.values()) for (const mesh of meshes) geos.add(mesh.geometry);
    for (const mesh of this.bitMeshes.values()) geos.add(mesh.geometry);
    for (const geo of geos) geo.dispose();
    for (const mat of Object.values(this.materials)) mat.dispose();
    for (const meshes of this.intact.values()) for (const mesh of meshes) mesh.dispose();
    for (const mesh of this.bitMeshes.values()) mesh.dispose();
  }
}

/** A summon that walks about (a skeleton) is a body; one that stands where it was put (a totem) is not. */
const walks = (u: Unit): boolean => u.summon?.walks === true;
