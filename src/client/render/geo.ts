// Geometry helpers for the world's built shapes, and a batcher that merges many small pieces into one
// mesh per material.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ROCK_SHAPE, squarer } from '../../sim/map';
import { rng } from '../rng';

const hash3 = (x: number, y: number, z: number, seed: number): [number, number, number] => {
  const h = (n: number): number => {
    const s = Math.sin(n) * 43758.5453123;
    return (s - Math.floor(s)) * 2 - 1;
  };
  const k = x * 12.9898 + y * 78.233 + z * 37.719 + seed * 4.1414;
  return [h(k), h(k + 19.19), h(k + 47.77)];
};

/** A number from 0 up to 1 that depends only on its two inputs: where a tree leans, how tall a stone stands. */
export const hash2 = (x: number, y: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Unshares vertices so every triangle has its own three corners. */
export const flat = (geo: THREE.BufferGeometry): THREE.BufferGeometry => (geo.index ? geo.toNonIndexed() : geo);

const nudge = (geo: THREE.BufferGeometry, amount: number, seed: number): THREE.BufferGeometry => {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const [ox, oy, oz] = hash3(Math.round(x * 500), Math.round(y * 500), Math.round(z * 500), seed);
    pos.setXYZ(i, x + ox * amount, y + oy * amount, z + oz * amount);
  }
  pos.needsUpdate = true;
  return geo;
};

/** The widest edge, in metres, that is cut straight across. A wider one is rounded, as it is wide enough for its curve to be seen. */
const CUT_EDGE = 0.03;

/** The six faces of a box as three's own box lists them: the two axes across the face, the axis it faces along, and which way each runs. */
const FACES = [
  [2, 1, 0, -1, -1, 1],
  [2, 1, 0, 1, -1, -1],
  [0, 2, 1, 1, 1, 1],
  [0, 2, 1, 1, -1, -1],
  [0, 1, 2, 1, -1, 1],
  [0, 1, 2, -1, -1, -1],
] as const;

/**
 * A box with its edges and corners cut off `r` back from each, sized by full width, height and depth. Light falls
 * across each cut as it would across a rounded edge, as the cut's corners point the way the faces beside them do:
 * so it looks rounded, with 44 triangles where a rounded box of one segment has 108, and 24 corners to store where
 * that has 324.
 *
 * Its six flat faces are the very triangles a rounded box of one segment has for its flat faces, number for number
 * (worked out here in the same steps as `RoundedBoxGeometry` takes), so a wall or a floor made of these is drawn
 * exactly as it was. Only the narrow edges differ.
 */
const cutBox = (w: number, h: number, d: number, r: number): THREE.BufferGeometry => {
  const positions = new Float32Array(72), normals = new Float32Array(72), index: number[] = [];
  // Which of the 24 corners is by each corner of the box, on the face along each axis.
  const by = new Uint8Array(24);
  const at = (corner: number, axis: number): number => by[corner * 3 + axis]!;
  const inner = new THREE.Vector3(w, h, d).divideScalar(2).subScalar(r);
  const unit = new THREE.Vector3(), n = new THREE.Vector3();
  const third = 1 / 3, sixth = 0.5 / 3;
  FACES.forEach(([u, v, along, uWay, vWay, side], face) => {
    for (let iy = 1; iy <= 2; iy++) {
      for (let ix = 1; ix <= 2; ix++) {
        // Where three puts this corner on a box one metre each way, cut in three: kept, as it keeps it, as a 32-bit number.
        unit.setComponent(u, Math.fround((ix * third - 0.5) * uWay));
        unit.setComponent(v, Math.fround((iy * third - 0.5) * vWay));
        unit.setComponent(along, 0.5 * side);
        n.copy(unit);
        n.x -= Math.sign(n.x) * sixth;
        n.y -= Math.sign(n.y) * sixth;
        n.z -= Math.sign(n.z) * sixth;
        n.normalize();
        const i = face * 4 + (iy - 1) * 2 + (ix - 1);
        positions[i * 3] = inner.x * Math.sign(unit.x) + n.x * r;
        positions[i * 3 + 1] = inner.y * Math.sign(unit.y) + n.y * r;
        positions[i * 3 + 2] = inner.z * Math.sign(unit.z) + n.z * r;
        normals[i * 3] = n.x;
        normals[i * 3 + 1] = n.y;
        normals[i * 3 + 2] = n.z;
        by[((unit.x > 0 ? 1 : 0) | (unit.y > 0 ? 2 : 0) | (unit.z > 0 ? 4 : 0)) * 3 + along] = i;
      }
    }
    // The face itself, its two triangles in three's order.
    const a = face * 4, b = a + 2, c = a + 3, e = a + 1;
    index.push(a, b, e, b, c, e);
  });
  // A triangle of a cut, turned to face outward: the way its corners point between them.
  const p = new THREE.Vector3(), q = new THREE.Vector3(), out = new THREE.Vector3();
  const tri = (i: number, j: number, k: number): void => {
    unit.fromArray(positions, i * 3);
    p.fromArray(positions, j * 3).sub(unit);
    q.fromArray(positions, k * 3).sub(unit);
    out.fromArray(normals, i * 3).add(n.fromArray(normals, j * 3)).add(n.fromArray(normals, k * 3));
    if (p.cross(q).dot(out) >= 0) index.push(i, j, k);
    else index.push(i, k, j);
  };
  for (let axis = 0; axis < 3; axis++) {
    // The four edges that run along this axis, each between the two faces beside it.
    const ua = (axis + 1) % 3, va = (axis + 2) % 3, along = 1 << axis;
    for (const su of [0, 1 << ua]) {
      for (const sv of [0, 1 << va]) {
        tri(at(su | sv, ua), at(su | sv | along, ua), at(su | sv | along, va));
        tri(at(su | sv, ua), at(su | sv | along, va), at(su | sv, va));
      }
    }
  }
  for (let corner = 0; corner < 8; corner++) tri(at(corner, 0), at(corner, 1), at(corner, 2));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setIndex(index);
  return geo;
};

/** The same shape with every corner stored once, where it had one for each triangle that meets there. */
const shared = (geo: THREE.BufferGeometry): THREE.BufferGeometry => {
  const pos = geo.getAttribute('position'), nor = geo.getAttribute('normal');
  const seen = new Map<string, number>();
  const positions: number[] = [], normals: number[] = [], index: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i)} ${pos.getY(i)} ${pos.getZ(i)} ${nor.getX(i)} ${nor.getY(i)} ${nor.getZ(i)}`;
    let to = seen.get(key);
    if (to === undefined) {
      seen.set(key, (to = seen.size));
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      normals.push(nor.getX(i), nor.getY(i), nor.getZ(i));
    }
    index.push(to);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  out.setIndex(index);
  return out;
};

/**
 * A box with soft edges, sized by full width, height and depth. `bevel` says how soft; a narrow edge is cut
 * straight across and a wide one rounded (`CUT_EDGE`), and `segments` above 1 always rounds.
 */
export const chunkyBox = (w: number, h: number, d: number, bevel = 0.08, segments = 1): THREE.BufferGeometry => {
  const r = Math.max(0.001, Math.min(bevel * 0.35, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));
  // A world asks for the same few boxes thousands of times (every window frame, beam and stone of a course). Each
  // is worked out once while a world is built, and copied after that.
  const key = `${w} ${h} ${d} ${r} ${segments}`;
  let box = boxesMade.get(key);
  if (!box) {
    if (boxesMade.size === 0) setTimeout(() => boxesMade.clear(), 0);
    boxesMade.set(key, (box = segments === 1 && r <= CUT_EDGE ? cutBox(w, h, d, r) : shared(new RoundedBoxGeometry(w, h, d, segments, r))));
  }
  // A copy, as the caller may move or turn it. Plain: a rounded box's own `clone` works out a new rounded box first.
  return new THREE.BufferGeometry().copy(box);
};
/** Boxes already worked out, kept only until the world being built is done (the end of this task). */
const boxesMade = new Map<string, THREE.BufferGeometry>();

export const cylinderGeo = (rTop: number, rBottom: number, h: number, radial = 10, heightSegments = 1): THREE.BufferGeometry =>
  new THREE.CylinderGeometry(rTop, rBottom, h, radial, heightSegments);

export const coneGeo = (r: number, h: number, radial = 10): THREE.BufferGeometry => new THREE.ConeGeometry(r, h, radial, 1);

/**
 * A great rock filling a box of `w` by `h` by `d`: a ball pushed out toward the box, lumpy on its sides and
 * nearly flat on top, rounded only at its edges and corners. It is as square as its solid shape in the rules
 * (`ROCK_SHAPE` in sim/map.ts), so a hero standing on it stands where the rock is seen to be, even at a corner.
 */
export const cragGeo = (w: number, h: number, d: number, seed = 1): THREE.BufferGeometry => {
  const out = flat(new THREE.IcosahedronGeometry(1, 3));
  const pos = out.getAttribute('position') as THREE.BufferAttribute;
  const boxy = (v: number): number => squarer(v, ROCK_SHAPE.crag);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const [ox, oy, oz] = hash3(Math.round(x * 500), Math.round(y * 500), Math.round(z * 500), seed);
    const lump = y > 0.6 ? 0.015 : 0.06;
    pos.setXYZ(i, (boxy(x) * (1 + ox * lump) * w) / 2, (boxy(y) * h) / 2 + oy * (y > 0.6 ? 0.03 : 0.12), (boxy(z) * (1 + oz * lump) * d) / 2);
  }
  pos.needsUpdate = true;
  out.computeVertexNormals();
  return out;
};

/**
 * A boulder for a piece of `w` by `h` by `d`: a lumpy ball a little sunk into the ground, filling the piece, its
 * top flattened as much as its solid shape in the rules is (`ROCK_SHAPE`, `roundedSolid` in sim/map.ts). Centred
 * where the ball's middle is, a little below the piece's.
 */
export const rockGeo = (w: number, h: number, d: number, seed = 1): THREE.BufferGeometry => {
  const out = blobGeo(1, 2, 0.16, seed);
  const pos = out.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(
      i,
      squarer(pos.getX(i), ROCK_SHAPE.boulder) * w * 0.51,
      squarer(pos.getY(i), ROCK_SHAPE.boulder) * h * 0.62,
      squarer(pos.getZ(i), ROCK_SHAPE.boulder) * d * 0.51,
    );
  }
  pos.needsUpdate = true;
  out.computeVertexNormals();
  return out;
};

/** A lumpy ball for foliage, rocks and sacks. */
export const blobGeo = (radius: number, detail = 1, lump = 0.12, seed = 1): THREE.BufferGeometry => {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const out = flat(geo);
  nudge(out, radius * lump, seed);
  out.computeVertexNormals();
  return out;
};

/** Builds a geometry from a flat list of triangle corner positions. */
export const trianglesGeo = (points: number[]): THREE.BufferGeometry => {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geo.computeVertexNormals();
  return geo;
};

const quad = (out: number[], a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3): void => {
  out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z);
};
const tri = (out: number[], a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): void => {
  out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
};

/**
 * A steep roof: a triangular prism with its ridge along Z, base centred on the
 * origin. `sag` pulls the middle of the ridge down, for a roof that droops.
 * Without `capEnds` the gable ends are left open, for a roof over a wall.
 */
export const roofGeo = (width: number, height: number, depth: number, sag = 0, capEnds = true): THREE.BufferGeometry => {
  const hw = width / 2, hd = depth / 2;
  const out: number[] = [];
  const steps = 4;
  for (let i = 0; i < steps; i++) {
    const z0 = -hd + (depth * i) / steps, z1 = -hd + (depth * (i + 1)) / steps;
    const ridge = (z: number): number => height - sag * (1 - Math.pow((2 * z) / depth, 2));
    const l0 = new THREE.Vector3(-hw, 0, z0), l1 = new THREE.Vector3(-hw, 0, z1);
    const r0 = new THREE.Vector3(hw, 0, z0), r1 = new THREE.Vector3(hw, 0, z1);
    const t0 = new THREE.Vector3(0, ridge(z0), z0), t1 = new THREE.Vector3(0, ridge(z1), z1);
    quad(out, l0, l1, t1, t0);
    quad(out, r1, r0, t0, t1);
    quad(out, l1, l0, r0, r1); // Underside.
  }
  if (capEnds) {
    tri(out, new THREE.Vector3(hw, 0, -hd), new THREE.Vector3(-hw, 0, -hd), new THREE.Vector3(0, height, -hd));
    tri(out, new THREE.Vector3(-hw, 0, hd), new THREE.Vector3(hw, 0, hd), new THREE.Vector3(0, height, hd));
  }
  return trianglesGeo(out);
};

/** Fills the space under a ramp: a wedge from the walking surface down to `floorY`. */
export const wedgeGeo = (from: THREE.Vector3, to: THREE.Vector3, width: number, floorY: number): THREE.BufferGeometry => {
  const along = new THREE.Vector3().subVectors(to, from);
  const side = new THREE.Vector3(along.z, 0, -along.x).normalize().multiplyScalar(width / 2);
  const a0 = from.clone().add(side), a1 = from.clone().sub(side);
  const b0 = to.clone().add(side), b1 = to.clone().sub(side);
  const c0 = b0.clone().setY(floorY), c1 = b1.clone().setY(floorY);
  const d0 = a0.clone().setY(floorY), d1 = a1.clone().setY(floorY);
  const out: number[] = [];
  quad(out, a0, b0, b1, a1); // Top (the walking surface).
  quad(out, d0, c0, b0, a0); // Side.
  quad(out, a1, b1, c1, d1); // Other side.
  quad(out, b0, c0, c1, b1); // Tall end.
  quad(out, d0, a0, a1, d1); // Low end.
  const geo = trianglesGeo(out);
  // Make sure faces point outward whichever way the ramp runs.
  const center = new THREE.Vector3().add(a0).add(a1).add(b0).add(b1).add(c0).add(c1).multiplyScalar(1 / 6);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const normal = geo.getAttribute('normal') as THREE.BufferAttribute;
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    p.fromBufferAttribute(pos, i).sub(center);
    n.fromBufferAttribute(normal, i);
    if (p.dot(n) < 0) {
      const bx = pos.getX(i + 1), by = pos.getY(i + 1), bz = pos.getZ(i + 1);
      pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
      pos.setXYZ(i + 2, bx, by, bz);
    }
  }
  geo.computeVertexNormals();
  return geo;
};

export interface Shade {
  tint?: THREE.ColorRepresentation;
  /** Brightness multipliers at the bottom and top of the piece. */
  gradient?: [number, number];
  /** Random lightness change per piece, as a share. */
  vary?: number;
  /** Random hue drift per piece, 0 to 1 around the colour wheel. */
  hueVary?: number;
}

const tmpColor = new THREE.Color();
const tmpHsl = { h: 0, s: 0, l: 0 };

/** Collects triangles for one material. */
class Batch {
  // Filled as pieces come, and grown as needed: a world puts some millions of numbers in these.
  private positions: Float32Array<ArrayBuffer> = new Float32Array(3 * 1024);
  private normals: Float32Array<ArrayBuffer> = new Float32Array(3 * 1024);
  private colors: Float32Array<ArrayBuffer> = new Float32Array(3 * 1024);
  private used = 0;
  // Which corners make each triangle. A piece whose triangles share corners keeps them shared, so a corner is stored,
  // and worked on by the graphics card, once and not once for every triangle that meets there.
  private corners: Uint32Array<ArrayBuffer> = new Uint32Array(3 * 1024);
  private cornersUsed = 0;

  add(geo: THREE.BufferGeometry, matrix: THREE.Matrix4, shade: Shade, random: () => number): void {
    // A piece without its own facing is given one face by face, for which no two triangles may share a corner.
    const source = geo.getAttribute('normal') ? geo : flat(geo);
    const pos = source.getAttribute('position') as THREE.BufferAttribute;
    let nor = source.getAttribute('normal') as THREE.BufferAttribute | undefined;
    if (!nor) {
      source.computeVertexNormals();
      nor = source.getAttribute('normal') as THREE.BufferAttribute;
    }
    // A geometry that brings its own vertex colours has them multiplied in.
    const own = source.getAttribute('color') as THREE.BufferAttribute | undefined;
    const normalMatrix = tmpNormalMatrix.getNormalMatrix(matrix);
    tmpColor.set(shade.tint ?? 0xffffff);
    if (shade.vary || shade.hueVary) {
      tmpColor.getHSL(tmpHsl);
      const l = tmpHsl.l * (1 + (random() - 0.5) * 2 * (shade.vary ?? 0));
      const h = tmpHsl.h + (random() - 0.5) * 2 * (shade.hueVary ?? 0);
      tmpColor.setHSL((h + 1) % 1, tmpHsl.s, THREE.MathUtils.clamp(l, 0, 1));
    }
    const [g0, g1] = shade.gradient ?? [1, 1];
    const v = tmpV, n = tmpN;
    const start = this.used;
    this.room(start + 3 * pos.count);
    const positions = this.positions, normals = this.normals, colors = this.colors;
    // Heights are kept as worked out, before they are stored as 32-bit numbers, as the gradient was always made from them.
    const heights = tmpHeights.length >= pos.count ? tmpHeights : (tmpHeights = new Float64Array(pos.count * 2));
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0, at = start; i < pos.count; i++, at += 3) {
      v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      n.fromBufferAttribute(nor, i).applyMatrix3(normalMatrix).normalize();
      positions[at] = v.x;
      positions[at + 1] = v.y;
      positions[at + 2] = v.z;
      normals[at] = n.x;
      normals[at + 1] = n.y;
      normals[at + 2] = n.z;
      heights[i] = v.y;
      minY = Math.min(minY, v.y);
      maxY = Math.max(maxY, v.y);
    }
    const span = Math.max(maxY - minY, 1e-4);
    for (let i = 0, at = start; i < pos.count; i++, at += 3) {
      const t = (heights[i]! - minY) / span;
      const k = g0 + (g1 - g0) * t;
      if (own) {
        colors[at] = tmpColor.r * k * own.getX(i);
        colors[at + 1] = tmpColor.g * k * own.getY(i);
        colors[at + 2] = tmpColor.b * k * own.getZ(i);
      } else {
        colors[at] = tmpColor.r * k;
        colors[at + 1] = tmpColor.g * k;
        colors[at + 2] = tmpColor.b * k;
      }
    }
    this.used = start + 3 * pos.count;
    const first = start / 3, shared = source.index, count = shared ? shared.count : pos.count;
    if (this.cornersUsed + count > this.corners.length) {
      const more = new Uint32Array(Math.max(this.corners.length * 2, this.cornersUsed + count));
      more.set(this.corners.subarray(0, this.cornersUsed));
      this.corners = more;
    }
    const corners = this.corners;
    if (shared) for (let i = 0, at = this.cornersUsed; i < count; i++, at++) corners[at] = first + shared.getX(i);
    else for (let i = 0, at = this.cornersUsed; i < count; i++, at++) corners[at] = first + i;
    this.cornersUsed += count;
  }

  /** Makes the stores big enough for `size` numbers each, doubling as they fill. */
  private room(size: number): void {
    if (size <= this.positions.length) return;
    let length = this.positions.length;
    while (length < size) length *= 2;
    const grow = (from: Float32Array<ArrayBuffer>): Float32Array<ArrayBuffer> => {
      const to = new Float32Array(length);
      to.set(from.subarray(0, this.used));
      return to;
    };
    this.positions = grow(this.positions);
    this.normals = grow(this.normals);
    this.colors = grow(this.colors);
  }

  build(material: THREE.Material): THREE.Mesh {
    const geo = new THREE.BufferGeometry();
    // Copies the size of what is used, so the room left over is let go.
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions.slice(0, this.used), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(this.normals.slice(0, this.used), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors.slice(0, this.used), 3));
    // Small numbers for the corners where they will do, at half the room.
    geo.setIndex(new THREE.BufferAttribute(this.used / 3 > 65535 ? this.corners.slice(0, this.cornersUsed) : Uint16Array.from(this.corners.subarray(0, this.cornersUsed)), 1));
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    return new THREE.Mesh(geo, material);
  }

  get triangleCount(): number {
    return this.cornersUsed / 3;
  }
}

const tmpV = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const tmpNormalMatrix = new THREE.Matrix3();
let tmpHeights = new Float64Array(1024);

const DEFAULT_SHADE: Shade = {};

/** Groups pieces by material name and turns each group into a single mesh. */
export class Batcher {
  private readonly batches = new Map<string, Batch>();
  private readonly random: () => number;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();

  constructor(seed = 1) {
    this.random = rng(seed);
  }

  /** Adds a piece at a position with an optional rotation (Euler XYZ or quaternion) and scale. */
  add(
    key: string,
    geo: THREE.BufferGeometry,
    pos: THREE.Vector3 | [number, number, number],
    shade: Shade = DEFAULT_SHADE,
    rot?: [number, number, number] | THREE.Quaternion,
    scale: number | [number, number, number] = 1,
  ): void {
    const p = Array.isArray(pos) ? new THREE.Vector3(pos[0], pos[1], pos[2]) : pos;
    if (rot instanceof THREE.Quaternion) this.q.copy(rot);
    else if (rot) this.q.setFromEuler(this.e.set(rot[0], rot[1], rot[2], 'YXZ'));
    else this.q.identity();
    const s = Array.isArray(scale) ? new THREE.Vector3(scale[0], scale[1], scale[2]) : new THREE.Vector3(scale, scale, scale);
    this.m.compose(p, this.q, s);
    this.addMatrix(key, geo, this.m, shade);
  }

  addMatrix(key: string, geo: THREE.BufferGeometry, matrix: THREE.Matrix4, shade: Shade = DEFAULT_SHADE): void {
    let batch = this.batches.get(key);
    if (!batch) {
      batch = new Batch();
      this.batches.set(key, batch);
    }
    batch.add(geo, matrix, shade, this.random);
  }

  /**
   * One mesh per material name. Unknown names are an error, to catch typos early. Hands over what was gathered: the
   * batcher is empty afterwards, so its stores, room to spare and all (up to twice what was used), are let go even
   * while something still holds the batcher, as whatever a world builder leaves behind holds its batchers.
   */
  build(materials: Record<string, THREE.Material>, options: { castShadow?: boolean; receiveShadow?: boolean } = {}): THREE.Group {
    const group = new THREE.Group();
    for (const [key, batch] of this.batches) {
      const material = materials[key];
      if (!material) throw new Error(`No material named "${key}"`);
      const mesh = batch.build(material);
      mesh.castShadow = options.castShadow ?? true;
      mesh.receiveShadow = options.receiveShadow ?? true;
      mesh.name = `batch:${key}`;
      group.add(mesh);
    }
    this.batches.clear();
    return group;
  }

  get triangleCount(): number {
    let total = 0;
    for (const b of this.batches.values()) total += b.triangleCount;
    return total;
  }
}
