import * as THREE from 'three';

// Roofs with some weight to them. A roof was two sheets of paper meeting at the ridge, its edges as thin as a
// knife's when seen end on; now each slope has a thickness, with a darker underside and cut ends along its eaves
// and up its gables. A thatched roof is laid in courses, each lapping over the one below it, and has a ridge of
// fresh straw cut in points along its lower edge, as thatchers finish one.

/** How much light reaches each part of a roof, kept in its colours. */
const TOP = 1, CUT = 0.7, UNDER = 0.5, RIDGE = 1.06;

type P = [number, number, number];

/** Collects quads into a shape with positions, normals, texture coordinates and shading. */
class Quads {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly uv: number[] = [];
  readonly color: number[] = [];

  /**
   * Adds the quad `a b c d`, turned so that its front faces along `facing`. Each corner has its own texture
   * coordinate; the quad is lit as one flat face.
   */
  add(corners: [P, P, P, P], uvs: [number, number][], facing: THREE.Vector3, shade: number): void {
    const [a, b, c] = corners.map((p) => new THREE.Vector3(...p)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const n = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a));
    const order = n.dot(facing) >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    const f = facing.clone().normalize();
    for (const i of order) {
      this.position.push(...corners[i]!);
      this.normal.push(f.x, f.y, f.z);
      this.uv.push(...uvs[i]!);
      this.color.push(shade, shade, shade);
    }
  }

  build(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    return geo;
  }
}

/**
 * The two slopes of a pitched roof, ridge along Z, eaves at height 0, `thick` metres thick under its top. The
 * picture's rows run along the ridge. With no thickness it is the two slopes alone.
 */
export const pitchedRoof = (w: number, h: number, d: number, size: number, thick = 0): THREE.BufferGeometry => {
  const half = w / 2, slope = Math.hypot(half, h);
  const u = d / size, v = slope / size;
  const quads = new Quads();
  for (const side of [-1, 1]) {
    const up = new THREE.Vector3(side * h, half, 0).divideScalar(slope);
    const eave = (z: number): P => [side * half, 0, z];
    const ridge = (z: number): P => [0, h, z];
    // The left slope's picture runs one way along the ridge and the right one's the other, as it always has.
    const uOf = (z: number): number => (side < 0 ? (z + d / 2) / size : (d / 2 - z) / size);
    quads.add([eave(-d / 2), eave(d / 2), ridge(d / 2), ridge(-d / 2)], [[uOf(-d / 2), 0], [uOf(d / 2), 0], [uOf(d / 2), v], [uOf(-d / 2), v]], up, TOP);
    if (thick <= 0) continue;
    // Under the slope, and its cut end along the eave. The undersides of the two slopes meet below the ridge.
    const low = (z: number): P => [side * (half - (thick * h) / slope), (-thick * half) / slope, z];
    const keel = (z: number): P => [0, h - (thick * slope) / half, z];
    const under = v - thick / size;
    quads.add([low(-d / 2), low(d / 2), keel(d / 2), keel(-d / 2)], [[uOf(-d / 2), 0], [uOf(d / 2), 0], [uOf(d / 2), under], [uOf(-d / 2), under]], up.clone().negate(), UNDER);
    const down = new THREE.Vector3(side * half, -h, 0).divideScalar(slope);
    quads.add([eave(-d / 2), eave(d / 2), low(d / 2), low(-d / 2)], [[uOf(-d / 2), 0], [uOf(d / 2), 0], [uOf(d / 2), -thick / size], [uOf(-d / 2), -thick / size]], down, CUT);
    // The cut end of the slope at each gable.
    for (const end of [-1, 1]) {
      const z = (end * d) / 2;
      quads.add([eave(z), ridge(z), keel(z), low(z)], [[0, 0], [0, v], [thick / size, under], [thick / size, 0]], new THREE.Vector3(0, 0, end), CUT);
    }
  }
  return quads.build();
};

/** How far a thatched ridge stands proud of the slopes, and how far down them it reaches, at its points and between. */
const RIDGE_PROUD = 0.12, RIDGE_POINT = 0.72, RIDGE_NOTCH = 0.46, RIDGE_TOOTH = 0.3;

/**
 * The ridge of a thatched roof shaped by `pitchedRoof(w, h, d, …)`: a capping of fresh straw over the ridge,
 * standing proud of both slopes and cut along its lower edge in a row of points.
 */
export const thatchRidge = (w: number, h: number, d: number, size: number): THREE.BufferGeometry => {
  const half = w / 2, slope = Math.hypot(half, h);
  const quads = new Quads();
  const teeth = Math.max(2, Math.round(d / RIDGE_TOOTH));
  const apex = (z: number): P => [0, h + (RIDGE_PROUD * slope) / half, z];
  for (const side of [-1, 1]) {
    const up = new THREE.Vector3(side * h, half, 0).divideScalar(slope);
    const down = new THREE.Vector3(side * half, -h, 0).divideScalar(slope);
    /** A point `along` the ridge, `reach` metres down the slope, `proud` metres above it. */
    const at = (along: number, reach: number, proud: number): P => [down.x * reach + up.x * proud, h + down.y * reach + up.y * proud, along];
    for (let i = 0; i < teeth; i++) {
      const z0 = -d / 2 + (d * i) / teeth, z1 = -d / 2 + (d * (i + 1)) / teeth;
      // Every other corner is a point reaching down the slope, the rest notches between them.
      const r0 = i % 2 === 0 ? RIDGE_NOTCH : RIDGE_POINT, r1 = i % 2 === 0 ? RIDGE_POINT : RIDGE_NOTCH;
      const u0 = z0 / size, u1 = z1 / size;
      quads.add([apex(z0), apex(z1), at(z1, r1, RIDGE_PROUD), at(z0, r0, RIDGE_PROUD)], [[u0, 0], [u1, 0], [u1, -r1 / size], [u0, -r0 / size]], up, RIDGE);
      const edge = new THREE.Vector3(...at(z1, r1, 0)).sub(new THREE.Vector3(...at(z0, r0, 0)));
      const facing = new THREE.Vector3().crossVectors(edge, up).multiplyScalar(side);
      if (facing.dot(down) < 0) facing.negate();
      quads.add([at(z0, r0, RIDGE_PROUD), at(z1, r1, RIDGE_PROUD), at(z1, r1, 0), at(z0, r0, 0)], [[u0, 0], [u1, 0], [u1, -RIDGE_PROUD / size], [u0, -RIDGE_PROUD / size]], facing, CUT);
    }
    for (const end of [-1, 1]) {
      const z = (end * d) / 2, reach = end < 0 ? RIDGE_NOTCH : teeth % 2 === 0 ? RIDGE_NOTCH : RIDGE_POINT;
      quads.add([apex(z), at(z, reach, RIDGE_PROUD), at(z, reach, 0), [0, h, z]], [[0, 0], [reach / size, 0], [reach / size, RIDGE_PROUD / size], [0, RIDGE_PROUD / size]], new THREE.Vector3(0, 0, end), CUT);
    }
  }
  return quads.build();
};

/**
 * Lays thatch in courses: each course laps over the one below, so its lower edge stands proud and catches the
 * light, and a shadowed crease runs under the edge of the next one up. `course` is the height of a course in
 * the picture's repeats. The edges wander a little, as straw does.
 */
export const thatchCourses = (mat: THREE.MeshStandardMaterial, course: number): THREE.MeshStandardMaterial => {
  const before = mat.onBeforeCompile;
  const beforeKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    before.call(mat, shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <map_fragment>',
        /* glsl */ `#include <map_fragment>
	float thatchWander = sin( vMapUv.x * 9.1 ) * 0.022 + sin( vMapUv.x * 31.7 + 1.3 ) * 0.011 + sin( vMapUv.x * 71.0 + 4.1 ) * 0.006;
	float thatchRow = ( vMapUv.y + thatchWander ) / ${course.toFixed(4)};
	float thatchAt = fract( thatchRow );
	// Each course is laid in bundles, some a shade fresher than the next. Whole numbers into the hash, so it
	// cannot shimmer.
	float thatchBundle = fract( sin( floor( vMapUv.x * 5.0 + floor( thatchRow ) * 0.5 ) * 12.9898 + floor( thatchRow ) * 78.233 ) * 43758.5453 );
	// Dark in the crease under the next course's edge, bright along this course's own edge.
	diffuseColor.rgb *= mix( 1.0, 0.76, smoothstep( 0.5, 1.0, thatchAt ) ) * ( 1.0 + 0.08 * ( 1.0 - smoothstep( 0.0, 0.18, thatchAt ) ) ) * ( 0.93 + 0.12 * thatchBundle );`,
      )
      .replace(
        'mapN.xy *= normalScale;',
        /* glsl */ `mapN.xy *= normalScale;
	// Each course lies a little flatter than the roof, from its proud edge back up under the next.
	mapN.y += 0.22 * smoothstep( 0.0, 0.1, thatchAt ) * ( 1.0 - smoothstep( 0.88, 1.0, thatchAt ) );`,
      );
  };
  mat.customProgramCacheKey = () => `${beforeKey()}-thatch`;
  return mat;
};

/** How round a ridge tile is, how far apart its joints are, and how much wider its bell end is than its tail. */
const ROLL_RADIUS = 0.15, ROLL_SUNK = 0.05, ROLL_TILE = 0.42, ROLL_BELL = 1.1;

/**
 * A row of half-round ridge tiles along the ridge of a roof shaped by `pitchedRoof(w, h, d, …)`, bedded down onto
 * both slopes, each tile's bell end lapping over the next one's tail so that the joints show.
 */
export const ridgeRoll = (w: number, h: number, d: number, size: number): THREE.BufferGeometry => {
  const fall = h / (w / 2);
  // Where the round meets the slopes: x² + (sunk - fall·x)² = r², for x > 0.
  const a = 1 + fall * fall, b = -2 * ROLL_SUNK * fall, c = ROLL_SUNK * ROLL_SUNK - ROLL_RADIUS * ROLL_RADIUS;
  const meet = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
  const from = Math.atan2(-fall * meet + ROLL_SUNK, meet);
  const around = 6;
  const angles = Array.from({ length: around + 1 }, (_, i) => from + ((Math.PI - 2 * from) * i) / around);
  const position: number[] = [], normal: number[] = [], uv: number[] = [], color: number[] = [];
  /** A triangle, turned so that its front is the side its normals face. */
  const tri = (ps: THREE.Vector3[], ns: THREE.Vector3[], uvs: [number, number][], shades: number[]): void => {
    const winding = new THREE.Vector3().crossVectors(ps[1]!.clone().sub(ps[0]!), ps[2]!.clone().sub(ps[0]!));
    const order = winding.dot(ns[0]!.clone().add(ns[1]!).add(ns[2]!)) >= 0 ? [0, 1, 2] : [0, 2, 1];
    for (const k of order) {
      position.push(ps[k]!.x, ps[k]!.y, ps[k]!.z);
      normal.push(ns[k]!.x, ns[k]!.y, ns[k]!.z);
      uv.push(...uvs[k]!);
      color.push(shades[k]!, shades[k]!, shades[k]!);
    }
  };
  const quad = (ps: THREE.Vector3[], ns: THREE.Vector3[], uvs: [number, number][], shades: number[]): void => {
    for (const [a, b, c] of [[0, 1, 2], [0, 2, 3]] as const) tri([ps[a]!, ps[b]!, ps[c]!], [ns[a]!, ns[b]!, ns[c]!], [uvs[a]!, uvs[b]!, uvs[c]!], [shades[a]!, shades[b]!, shades[c]!]);
  };
  /** A point on the round, `scale` times its size, at angle `t` and `z` along the ridge. */
  const ring = (t: number, scale: number, z: number): THREE.Vector3 =>
    new THREE.Vector3(Math.cos(t) * ROLL_RADIUS * scale, h - ROLL_SUNK + Math.sin(t) * ROLL_RADIUS * scale, z);
  const out = (t: number): THREE.Vector3 => new THREE.Vector3(Math.cos(t), Math.sin(t), 0);
  const tiles = Math.max(1, Math.round(d / ROLL_TILE));
  for (let k = 0; k < tiles; k++) {
    const z0 = -d / 2 + (d * k) / tiles, z1 = -d / 2 + (d * (k + 1)) / tiles;
    for (let i = 0; i < around; i++) {
      const t0 = angles[i]!, t1 = angles[i + 1]!;
      const u0 = (t0 * ROLL_RADIUS) / size, u1 = (t1 * ROLL_RADIUS) / size;
      // Each tile a shade darker at its tail, tucked under the bell of the one before.
      quad([ring(t0, 1, z0), ring(t1, 1, z0), ring(t1, ROLL_BELL, z1), ring(t0, ROLL_BELL, z1)], [out(t0), out(t1), out(t1), out(t0)],
        [[u0, z0 / size], [u1, z0 / size], [u1, z1 / size], [u0, z1 / size]], [0.88, 0.88, 1, 1]);
      // The step down from this tile's bell to the next one's tail, in its shadow.
      if (k < tiles - 1) {
        const forward = new THREE.Vector3(0, 0, 1);
        quad([ring(t0, ROLL_BELL, z1), ring(t1, ROLL_BELL, z1), ring(t1, 1, z1), ring(t0, 1, z1)], [forward, forward, forward, forward],
          [[u0, z1 / size], [u1, z1 / size], [u1, z1 / size + 0.01], [u0, z1 / size + 0.01]], [0.6, 0.6, 0.6, 0.6]);
      }
    }
  }
  // The open ends, filled with mortar.
  for (const end of [-1, 1]) {
    const z = (end * d) / 2, scale = end < 0 ? 1 : ROLL_BELL;
    const middle = new THREE.Vector3(0, h - ROLL_SUNK, z);
    const facing = new THREE.Vector3(0, 0, end);
    for (let i = 0; i < around; i++) {
      const p0 = ring(angles[i]!, scale, z), p1 = ring(angles[i + 1]!, scale, z);
      tri([middle, p0, p1], [facing, facing, facing], [[middle.x / size, middle.y / size], [p0.x / size, p0.y / size], [p1.x / size, p1.y / size]], [0.7, 0.7, 0.7]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return geo;
};
