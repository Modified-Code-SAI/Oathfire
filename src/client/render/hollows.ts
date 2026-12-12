// The hollows of a body: where one part of it shuts out the sky from another.
//
// Up close the heroes' armour read as one smooth melted shell: the sky lit the gap between a pauldron and the
// chest, the crease at a gauntlet's cuff, the fold under a belt and the inside of a cowl as brightly as the faces
// in the open, and the metal mirrored the sky there just the same. Nothing in the files says how shut in each
// place is, so it is worked out here once for each shape, as it stands in the file: the body is cut into small
// patches, and every corner adds up how much of its sky the patches near it hide (Bunnell's disc shading, with the
// discs a couple of centimetres across). The shape gets an attribute `hollow`, 0 where the sky is open and up to 1
// where it is shut, and the body's light from the sky, and most of the sun's, is cut by it as the body is drawn.

import * as THREE from 'three';

/** How far off a patch still shades a corner, in metres. */
export const REACH = 0.16;
/** How big the patches are that shade a corner from close by, and out to how far; and those further off. */
const FINE = 0.015;
const CLOSE = 0.04;
const COARSE = 0.06;
/** Corners closer than this, in metres, count as one. */
const WELD = 0.001;
/** How quickly the hidden sky adds up to a place shut in. What the discs hide is summed, discs behind discs and all, so the sum is eased toward 1 rather than cut off there. */
const GAIN = 1.4;

/** How strongly the hollows shade, 0 for not at all, shared by every body: see `setHollowDepth`. */
const depth = { value: 1 };

/** Sets how strongly the hollows of every body are shaded, 0 for not at all. */
export const setHollowDepth = (value: number): void => {
  depth.value = value;
};

/** How strongly the hollows are shaded now, for tests and pictures. */
export const hollowDepth = (): number => depth.value;

/** Each shape's hollows, worked out once whichever body wears it. */
const found = new WeakMap<THREE.BufferGeometry, Float32Array>();

/**
 * Where each corner of a mesh stands as the body now is, and which way it faces, in the mesh's own space, and a
 * metre in that space: a skinned mesh is skinned here as three would draw it.
 */
const restShape = (mesh: THREE.Mesh): { at: Float32Array; facing: Float32Array; metre: number } => {
  mesh.updateWorldMatrix(true, false);
  const geometry = mesh.geometry;
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const normal = geometry.attributes.normal as THREE.BufferAttribute | undefined;
  const count = position.count;
  const at = new Float32Array(count * 3), facing = new Float32Array(count * 3);
  const unworld = mesh.matrixWorld.clone().invert();
  const metre = new THREE.Vector3(0, 1, 0).applyMatrix3(new THREE.Matrix3().setFromMatrix4(unworld)).length();
  const p = new THREE.Vector3(), n = new THREE.Vector3(), sum = new THREE.Vector3(), nSum = new THREE.Vector3(), tmp = new THREE.Vector3();
  const skinned = mesh as THREE.SkinnedMesh;
  const moves = skinned.isSkinnedMesh
    ? skinned.skeleton.bones.map((bone, i) => {
        bone.updateWorldMatrix(true, false);
        return new THREE.Matrix4().multiplyMatrices(skinned.bindMatrixInverse, bone.matrixWorld).multiply(skinned.skeleton.boneInverses[i]!).multiply(skinned.bindMatrix);
      })
    : null;
  const turns = moves?.map((m) => new THREE.Matrix3().setFromMatrix4(m));
  const skinIndex = geometry.attributes.skinIndex as THREE.BufferAttribute | undefined;
  const skinWeight = geometry.attributes.skinWeight as THREE.BufferAttribute | undefined;
  for (let i = 0; i < count; i++) {
    p.fromBufferAttribute(position, i);
    if (normal) n.fromBufferAttribute(normal, i);
    else n.set(0, 0, 0);
    if (moves && skinIndex && skinWeight) {
      sum.set(0, 0, 0);
      nSum.set(0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = skinWeight.getComponent(i, k);
        if (w === 0) continue;
        const bone = skinIndex.getComponent(i, k);
        sum.addScaledVector(tmp.copy(p).applyMatrix4(moves[bone]!), w);
        nSum.addScaledVector(tmp.copy(n).applyMatrix3(turns![bone]!), w);
      }
      p.copy(sum);
      n.copy(nSum);
    }
    n.normalize();
    p.toArray(at, i * 3);
    n.toArray(facing, i * 3);
  }
  return { at, facing, metre };
};

/** A whole-number cube's place as one number, for cubes within 8,192 of the middle each way. */
const cubeKey = (x: number, y: number, z: number): number => ((x + 8192) * 16384 + (y + 8192)) * 16384 + (z + 8192);

/** How many cubes across a reach is, in the grid patches are found by. */
const BINS = 4;

/**
 * The patches of a surface: the points in each cube `size` across that face the same way (by the signs of their
 * facing, so the two sides of a thin plate stay apart), each as one disc as big as its surface shows the sky, packed
 * by the larger cubes they fall in to find those within `reach` of a point quickly.
 */
const discsOf = (place: Float64Array, face: Float64Array, area: Float64Array, points: number, size: number, reach: number) => {
  const patchOf = new Map<number, number>();
  const sums: number[] = []; // x, y, z, nx, ny, nz, area, each summed over the patch's points by their area
  for (let q = 0; q < points; q++) {
    const side = (face[q * 3]! > 0 ? 1 : 0) + (face[q * 3 + 1]! > 0 ? 2 : 0) + (face[q * 3 + 2]! > 0 ? 4 : 0);
    const key = cubeKey(Math.floor(place[q * 3]! / size), Math.floor(place[q * 3 + 1]! / size), Math.floor(place[q * 3 + 2]! / size)) * 8 + side;
    let d = patchOf.get(key);
    if (d === undefined) {
      patchOf.set(key, (d = sums.length / 7));
      sums.push(0, 0, 0, 0, 0, 0, 0);
    }
    const s = area[q]!, o = d * 7;
    for (let k = 0; k < 3; k++) {
      sums[o + k] = sums[o + k]! + place[q * 3 + k]! * s;
      sums[o + 3 + k] = sums[o + 3 + k]! + face[q * 3 + k]! * s;
    }
    sums[o + 6] = sums[o + 6]! + s;
  }
  const patches = sums.length / 7;
  const near = reach / BINS;
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (let q = 0; q < points; q++)
    for (let k = 0; k < 3; k++) {
      low[k] = Math.min(low[k]!, place[q * 3 + k]!);
      high[k] = Math.max(high[k]!, place[q * 3 + k]!);
    }
  const [sx, sy, sz] = [0, 1, 2].map((k) => Math.floor((high[k]! - low[k]!) / near) + 1) as [number, number, number];
  const cube = (x: number, k: number): number => Math.floor((x - low[k]!) / near);
  const binOf = new Int32Array(patches).fill(-1);
  const binStart = new Int32Array(sx * sy * sz + 1);
  for (let d = 0; d < patches; d++) {
    const o = d * 7, s = sums[o + 6]!;
    if (s <= 0 || Math.hypot(sums[o + 3]!, sums[o + 4]!, sums[o + 5]!) <= 0) continue;
    binOf[d] = (cube(sums[o]! / s, 0) * sy + cube(sums[o + 1]! / s, 1)) * sz + cube(sums[o + 2]! / s, 2);
    binStart[binOf[d]! + 1]!++;
  }
  for (let b = 0; b < sx * sy * sz; b++) binStart[b + 1] = binStart[b + 1]! + binStart[b]!;
  // Each disc: its middle, its facing and how much of itself it shows the sky (folded over, less than its surface).
  const disc = new Float64Array(binStart[sx * sy * sz]! * 7);
  const next = binStart.slice(0, sx * sy * sz);
  for (let d = 0; d < patches; d++) {
    if (binOf[d]! < 0) continue;
    const o = d * 7, s = sums[o + 6]!, to = next[binOf[d]!]!++ * 7;
    const shown = Math.hypot(sums[o + 3]!, sums[o + 4]!, sums[o + 5]!);
    disc[to] = sums[o]! / s;
    disc[to + 1] = sums[o + 1]! / s;
    disc[to + 2] = sums[o + 2]! / s;
    disc[to + 3] = sums[o + 3]! / shown;
    disc[to + 4] = sums[o + 4]! / shown;
    disc[to + 5] = sums[o + 5]! / shown;
    disc[to + 6] = Math.min(s, shown);
  }
  // How many cubes up and down each column of cubes round a point's own can hold a disc within reach of it.
  const reach2 = reach * reach, whole2 = REACH * REACH;
  const width = BINS * 2 + 1;
  const column = new Int32Array(width * width);
  for (let i = -BINS; i <= BINS; i++)
    for (let j = -BINS; j <= BINS; j++) {
      const left = reach2 - (Math.max(0, Math.abs(i) - 1) * near) ** 2 - (Math.max(0, Math.abs(j) - 1) * near) ** 2;
      column[(i + BINS) * width + j + BINS] = left < 0 ? -1 : Math.min(BINS, Math.floor(Math.sqrt(left) / near) + 1);
    }

  /** How much of a point's sky the discs from `from` metres off out to the reach hide, summed. */
  const hidden = (place: Float64Array, face: Float64Array, q: number, from: number): number => {
    const px = place[q * 3]!, py = place[q * 3 + 1]!, pz = place[q * 3 + 2]!;
    const nx = face[q * 3]!, ny = face[q * 3 + 1]!, nz = face[q * 3 + 2]!;
    const bx = cube(px, 0), by = cube(py, 1), bz = cube(pz, 2);
    const from2 = Math.max(from * from, 1e-10);
    let sum = 0;
    for (let i = Math.max(0, bx - BINS); i <= Math.min(sx - 1, bx + BINS); i++)
      for (let j = Math.max(0, by - BINS); j <= Math.min(sy - 1, by + BINS); j++) {
        const rise = column[(i - bx + BINS) * width + j - by + BINS]!;
        if (rise < 0) continue;
        const row = (i * sy + j) * sz;
        const first = binStart[row + Math.max(0, bz - rise)]!, last = binStart[row + Math.min(sz - 1, bz + rise) + 1]!;
        for (let o = first * 7; o < last * 7; o += 7) {
          const vx = disc[o]! - px, vy = disc[o + 1]! - py, vz = disc[o + 2]! - pz;
          const d2 = vx * vx + vy * vy + vz * vz;
          if (d2 >= reach2 || d2 < from2) continue;
          // In the point's sky, and facing it.
          const up = nx * vx + ny * vy + nz * vz;
          if (up <= 0) continue;
          const toward = -(disc[o + 3]! * vx + disc[o + 4]! * vy + disc[o + 5]! * vz);
          if (toward <= 0) continue;
          // The share of the sky's light a disc this size hides facing the point head on, tipped by how the two
          // face each other, and less the further off it is, to nothing at the whole reach.
          const fade = 1 - d2 / whole2;
          sum += (2 * (1 - 1 / Math.sqrt(1 + disc[o + 6]! / (Math.PI * d2))) * toward * up * fade * fade) / d2;
        }
      }
    return sum;
  };
  return { hidden, patches };
};

/** Points worked out between looks at the clock, when the work is done a little at a time. */
const SLICE = 400;

/**
 * Works out how shut in each corner of a shape is, from 0 (open to the whole sky) to 1, from where its corners stand
 * and face (see `restShape`), into `hollow`. Corners in one place are given one value, so a seam in the picture
 * shows no line. Stops now and then, so it can be done a little at a time.
 */
function* work(geometry: THREE.BufferGeometry, rest: ReturnType<typeof restShape>, hollow: Float32Array): Generator<void, void> {
  const { at, facing, metre } = rest;
  const count = at.length / 3;

  // One point for the corners that stand in one place, in metres.
  const pointOf = new Int32Array(count);
  const byPlace = new Map<number, number>();
  const w = metre * WELD;
  let points = 0;
  for (let i = 0; i < count; i++) {
    const key = cubeKey(Math.round(at[i * 3]! / w), Math.round(at[i * 3 + 1]! / w), Math.round(at[i * 3 + 2]! / w));
    let point = byPlace.get(key);
    if (point === undefined) byPlace.set(key, (point = points++));
    pointOf[i] = point;
  }
  // Each point's place, facing and share of the surface (a third of each triangle it is a corner of).
  const place = new Float64Array(points * 3), face = new Float64Array(points * 3), area = new Float64Array(points);
  for (let i = 0; i < count; i++) {
    const q = pointOf[i]! * 3;
    for (let k = 0; k < 3; k++) {
      place[q + k] = at[i * 3 + k]! / metre;
      face[q + k] = face[q + k]! + facing[i * 3 + k]!;
    }
  }
  for (let q = 0; q < points * 3; q += 3) {
    const l = Math.hypot(face[q]!, face[q + 1]!, face[q + 2]!) || 1;
    face[q] = face[q]! / l;
    face[q + 1] = face[q + 1]! / l;
    face[q + 2] = face[q + 2]! / l;
  }
  yield;
  const index = geometry.index;
  const triangles = Math.floor((index ? index.count : count) / 3);
  // Which points share an edge, for smoothing at the end: each edge both ways, gathered by the point it starts at.
  const from = new Int32Array(triangles * 6), to = new Int32Array(triangles * 6);
  let edges = 0;
  for (let t = 0; t < triangles; t++) {
    const a = pointOf[index ? index.getX(t * 3) : t * 3]!, b = pointOf[index ? index.getX(t * 3 + 1) : t * 3 + 1]!, c = pointOf[index ? index.getX(t * 3 + 2) : t * 3 + 2]!;
    const abx = place[b * 3]! - place[a * 3]!, aby = place[b * 3 + 1]! - place[a * 3 + 1]!, abz = place[b * 3 + 2]! - place[a * 3 + 2]!;
    const acx = place[c * 3]! - place[a * 3]!, acy = place[c * 3 + 1]! - place[a * 3 + 1]!, acz = place[c * 3 + 2]! - place[a * 3 + 2]!;
    const third = Math.hypot(aby * acz - abz * acy, abz * acx - abx * acz, abx * acy - aby * acx) / 6;
    area[a] = area[a]! + third;
    area[b] = area[b]! + third;
    area[c] = area[c]! + third;
    if (a === b || b === c || c === a) continue;
    from[edges] = a; to[edges++] = b;
    from[edges] = b; to[edges++] = a;
    from[edges] = b; to[edges++] = c;
    from[edges] = c; to[edges++] = b;
    from[edges] = c; to[edges++] = a;
    from[edges] = a; to[edges++] = c;
  }
  const linkStart = new Int32Array(points + 1);
  for (let e = 0; e < edges; e++) linkStart[from[e]! + 1]!++;
  for (let q = 0; q < points; q++) linkStart[q + 1] = linkStart[q + 1]! + linkStart[q]!;
  const links = new Int32Array(edges), filled = linkStart.slice(0, points);
  for (let e = 0; e < edges; e++) links[filled[from[e]!]!++] = to[e]!;
  yield;

  // Near a point the small patches shade it, further off the large ones.
  const close = discsOf(place, face, area, points, FINE, CLOSE);
  yield;
  const far = discsOf(place, face, area, points, COARSE, REACH);
  yield;
  const shut = new Float32Array(points);
  for (let q = 0; q < points; q++) {
    const hidden = close.hidden(place, face, q, 0) + far.hidden(place, face, q, CLOSE);
    shut[q] = 1 - Math.exp(-GAIN * hidden);
    if (q % SLICE === SLICE - 1) yield;
  }

  // Smoothed once over the edges, so the patches do not show.
  const hollowOf = new Float32Array(points);
  for (let q = 0; q < points; q++) {
    let sum = shut[q]! * 2;
    for (let e = linkStart[q]!; e < linkStart[q + 1]!; e++) sum += shut[links[e]!]!;
    hollowOf[q] = sum / (2 + linkStart[q + 1]! - linkStart[q]!);
  }
  for (let i = 0; i < count; i++) hollow[i] = hollowOf[pointOf[i]!]!;
}

/** Shapes whose hollows are being worked out a little at a time, the oldest first. */
const queue: Array<{ steps: Generator<void, void>; attribute: THREE.BufferAttribute }> = [];
/** Milliseconds of work done at a time, before the page is let go on. */
const BUDGET = 6;

/** Does a little of the work queued, and comes back for more until it is done. */
const pump = (): void => {
  const until = performance.now() + BUDGET;
  while (queue.length && performance.now() < until) {
    const job = queue[0]!;
    if (job.steps.next().done) {
      job.attribute.needsUpdate = true;
      queue.shift();
    }
  }
  if (queue.length) setTimeout(pump, 0);
};

/** Finishes at once all the work queued, for tests and pictures. */
export const settleHollows = (): void => {
  for (const job of queue.splice(0)) {
    while (!job.steps.next().done);
    job.attribute.needsUpdate = true;
  }
};

/**
 * The hollows of a shape, as the body now stands (its bones at rest, their places worked out), found once for
 * each shape whichever body wears it, and given to the shape as its attribute `hollow`. With `soon`, where they are
 * not yet known, the attribute is given open everywhere at once, and worked out a few milliseconds at a time
 * between frames; otherwise it is worked out now.
 */
export const findHollows = (mesh: THREE.Mesh, soon = false): Float32Array => {
  const geometry = mesh.geometry;
  const known = found.get(geometry);
  if (known) return known;
  const rest = restShape(mesh);
  const hollow = new Float32Array(rest.at.length / 3);
  const attribute = new THREE.BufferAttribute(hollow, 1);
  found.set(geometry, hollow);
  geometry.setAttribute('hollow', attribute);
  const steps = work(geometry, rest, hollow);
  if (soon) {
    queue.push({ steps, attribute });
    if (queue.length === 1) setTimeout(pump, 0);
  } else while (!steps.next().done);
  return hollow;
};

const VERTEX_HEAD = /* glsl */ `
attribute float hollow;
varying float vHollow;
`;

const FRAGMENT_HEAD = /* glsl */ `
varying float vHollow;
uniform float hollowDepth;
`;

// After the light is gathered: the sky's light, and what the metal mirrors of it, is cut by how shut in the place
// is, and most of the sun's, since the shadows from it are too coarse to fall in a crease.
const SHADE = /* glsl */ `
{
	float open = 1.0 - clamp( vHollow * hollowDepth, 0.0, 1.0 );
	reflectedLight.indirectDiffuse *= open;
	reflectedLight.indirectSpecular *= open * open;
	reflectedLight.directDiffuse *= mix( 1.0, open, 0.8 );
	reflectedLight.directSpecular *= open;
}
`;

/** Shades a material's hollows, on top of whatever else it already does to its shader. */
export const shadeHollows = (mat: THREE.Material): void => {
  if (mat.userData.hollows) return;
  mat.userData.hollows = depth;
  const before = mat.onBeforeCompile;
  const beforeKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    before.call(mat, shader, renderer);
    if (!shader.fragmentShader.includes('#include <aomap_fragment>')) throw new Error('three has changed its standard shader; see hollows.ts');
    shader.uniforms.hollowDepth = depth;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', () => `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <begin_vertex>', () => '#include <begin_vertex>\nvHollow = hollow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', () => `#include <common>\n${FRAGMENT_HEAD}`)
      .replace('#include <aomap_fragment>', () => `#include <aomap_fragment>\n${SHADE}`);
  };
  mat.customProgramCacheKey = () => `${beforeKey()}-hollows`;
  mat.needsUpdate = true;
};

/**
 * Finds the hollows of every mesh of a body that is drawn, as it now stands, and shades them. They are worked out
 * between frames, and shaded as soon as they are known.
 */
export const wearHollows = (root: THREE.Object3D): void => {
  root.updateMatrixWorld(true);
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible || !mesh.geometry.attributes.position) return;
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).filter(
      (mat) => !(mat as THREE.MeshStandardMaterial).aoMap,
    );
    if (!mats.length) return;
    findHollows(mesh, true);
    for (const mat of mats) shadeHollows(mat);
  });
};
