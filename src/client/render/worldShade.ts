// Shade where things meet. Light from the sky reaches less of the ground at the foot of a wall, and less still
// into a corner, because the wall hides part of the sky. Three lights every surface as if the whole sky were
// open above it, which leaves walls standing on the grass as if pasted there. This works out, once when a map
// is built, how much of the sky each spot of it sees: the map's solid pieces are laid out as heights on a grid
// of half-metre cells, and from every cell the grid is searched around for walls rising above it. The answer
// goes in a small picture of the map seen from above, which every world surface reads once for each dot to
// dim the sky's light on it. Only the sky's light is dimmed: the sun's own light and its shadows are as before.
//
// Each cell keeps two layers: the shade on top of whatever stands there, and the shade on the ground beside
// it, carried in from the open cells around. A dot on the side of a wall reads the ground layer and is lit
// more the higher it stands above the ground; a dot on top of a wall, a floor or a roof reads the top layer.
//
// A wall's own side faces only half the sky, which three already allows for, so a dot on it must not be shaded
// again by the wall it is on. Each layer is kept four times, for dots facing east, west, south and north: each
// counts only the walls on the side that way. A dot facing up reads the four together.

import * as THREE from 'three';
import type { Piece } from '../../sim/map';

/** The grid's cell, in metres. */
const CELL = 0.5;
/** How far around each cell walls are looked for, in metres. */
const REACH = 7;
/** The directions looked in from each cell. */
const DIRECTIONS = 12;
/** The distances looked at along each direction. */
const STEPS = [0.5, 1, 1.5, 2, 3, 4, 5.5, 7];
/** Cells of the ground layer carried in under solid pieces, at most. */
const SPREAD = 12;
/** A dot this far above the ground beside a wall is no longer shaded by it, in metres. */
export const FADE_HEIGHT = 2.6;

/** A 1 by 1 half-float picture of one colour, for when the shade is off. */
const plain = (...values: number[]): THREE.DataTexture => {
  const t = new THREE.DataTexture(new Uint16Array(values.map((v) => THREE.DataUtils.toHalfFloat(v))), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  t.needsUpdate = true;
  return t;
};
const allOpen = plain(1, 1, 1, 1);
const flat = plain(0, 0, 0, 0);

/**
 * The shade pictures and where they lie on the map (west edge, north edge, 1 / width, 1 / depth), and how
 * strong the shade is. `top` and `ground` are the two layers, each the open share of the sky facing east, west,
 * south and north; `high` is the top's height and the ground's.
 */
export const worldShade = {
  top: { value: allOpen as THREE.Texture },
  ground: { value: allOpen as THREE.Texture },
  high: { value: flat as THREE.Texture },
  box: { value: new THREE.Vector4(0, 0, 1, 1) },
  strength: { value: 0 },
};

export interface ShadeGrid {
  /** West and north edges of the grid, in metres. */
  x0: number;
  z0: number;
  width: number;
  depth: number;
  /** Per cell, four each: the open share of the sky on top, facing east, west, south and north. */
  top: Float32Array;
  /** The same on the ground beside. */
  ground: Float32Array;
  /** Per cell, two each: the top's height and the ground's. */
  high: Float32Array;
}

/** East, west, south and north. */
const FACINGS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** Lays the solid pieces out as heights on the grid. Barriers, which come down when a match starts, are left out. */
export const heights = (pieces: readonly Piece[], margin = 12): { x0: number; z0: number; width: number; depth: number; top: Float32Array; solid: Uint8Array } => {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const kept = pieces.filter((p) => p.style !== 'barrier');
  const corner = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const extent = (p: Piece): [number, number, number, number] => {
    if (p.shape === 'cylinder') return [p.pos.x - p.radius, p.pos.x + p.radius, p.pos.z - p.radius, p.pos.z + p.radius];
    q.set(p.rot.x, p.rot.y, p.rot.z, p.rot.w);
    let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      corner.set(sx * p.half.x, sy * p.half.y, sz * p.half.z).applyQuaternion(q);
      a = Math.min(a, p.pos.x + corner.x); b = Math.max(b, p.pos.x + corner.x);
      c = Math.min(c, p.pos.z + corner.z); d = Math.max(d, p.pos.z + corner.z);
    }
    return [a, b, c, d];
  };
  const extents = kept.map(extent);
  for (const [a, b, c, d] of extents) { minX = Math.min(minX, a); maxX = Math.max(maxX, b); minZ = Math.min(minZ, c); maxZ = Math.max(maxZ, d); }
  if (!Number.isFinite(minX)) { minX = minZ = -10; maxX = maxZ = 10; }
  const x0 = Math.floor((minX - margin) / CELL) * CELL, z0 = Math.floor((minZ - margin) / CELL) * CELL;
  const width = Math.ceil((maxX + margin - x0) / CELL), depth = Math.ceil((maxZ + margin - z0) / CELL);
  const top = new Float32Array(width * depth);
  const solid = new Uint8Array(width * depth);
  const local = new THREE.Vector3(), dir = new THREE.Vector3(), inv = new THREE.Quaternion();
  kept.forEach((p, k) => {
    const [a, b, c, d] = extents[k]!;
    const i0 = Math.max(0, Math.floor((a - x0) / CELL)), i1 = Math.min(width - 1, Math.ceil((b - x0) / CELL));
    const j0 = Math.max(0, Math.floor((c - z0) / CELL)), j1 = Math.min(depth - 1, Math.ceil((d - z0) / CELL));
    if (p.shape === 'box') {
      inv.set(p.rot.x, p.rot.y, p.rot.z, p.rot.w).invert();
      dir.set(0, -1, 0).applyQuaternion(inv);
    }
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = x0 + (i + 0.5) * CELL, z = z0 + (j + 0.5) * CELL;
      let h: number | null = null;
      if (p.shape === 'cylinder') {
        if ((x - p.pos.x) ** 2 + (z - p.pos.z) ** 2 <= p.radius * p.radius) h = p.pos.y + p.halfHeight;
      } else {
        // Where a line straight down meets the top of the turned box: the slab test in the box's own frame.
        const high = 10000;
        local.set(x - p.pos.x, high - p.pos.y, z - p.pos.z).applyQuaternion(inv);
        let near = -Infinity, far = Infinity;
        for (const axis of ['x', 'y', 'z'] as const) {
          const o = local[axis], v = dir[axis], half = p.half[axis];
          if (Math.abs(v) < 1e-9) { if (Math.abs(o) > half) { near = Infinity; break; } continue; }
          let t1 = (-half - o) / v, t2 = (half - o) / v;
          if (t1 > t2) [t1, t2] = [t2, t1];
          near = Math.max(near, t1); far = Math.min(far, t2);
        }
        if (near <= far && near < Infinity) h = high - near;
      }
      if (h === null) continue;
      const at = j * width + i;
      if (!solid[at] || h > top[at]!) top[at] = h;
      // Something a hero walks over at the ground's own height does not shade it.
      if (h > 0.25) solid[at] = 1;
    }
  });
  return { x0, z0, width, depth, top, solid };
};

/** How much of the sky each cell sees, on top and on the ground beside, facing each way. */
export const bakeShade = (pieces: readonly Piece[]): ShadeGrid => {
  const { x0, z0, width, depth, top, solid } = heights(pieces);
  const cells = width * depth;
  const dirs = Array.from({ length: DIRECTIONS }, (_, k) => [Math.cos((k / DIRECTIONS) * Math.PI * 2), Math.sin((k / DIRECTIONS) * Math.PI * 2)] as const);
  // How much each direction counts for a dot facing each way: more the more nearly it faces it.
  const weights = FACINGS.map(([fx, fz]) => {
    const w = dirs.map(([dx, dz]) => Math.max(0, dx * fx + dz * fz));
    const sum = w.reduce((a, b) => a + b, 0);
    return w.map((v) => v / sum);
  });
  // Each direction's steps as whole cells across and down, how far, and how much less a wall that far counts.
  const steps = dirs.map(([dx, dz]) => STEPS.map((d) => ({ di: Math.round((dx * d) / CELL), dj: Math.round((dz * d) / CELL), d, fall: 1 - (d / (REACH + 1)) ** 2 })));
  const open = new Float32Array(cells * 4);
  const most = new Float32Array(DIRECTIONS);
  for (let j = 0; j < depth; j++) for (let i = 0; i < width; i++) {
    const h0 = top[j * width + i]!;
    for (let k = 0; k < DIRECTIONS; k++) {
      let m = 0;
      for (const { di, dj, d, fall } of steps[k]!) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= width || jj >= depth) break;
        const rise = top[jj * width + ii]! - h0;
        if (rise <= 0) continue;
        // The sine of the angle the wall rises to, seen from here, less for walls farther off.
        const s = (rise / Math.sqrt(rise * rise + d * d)) * fall;
        if (s > m) m = s;
      }
      most[k] = m;
    }
    const at = (j * width + i) * 4;
    for (let f = 0; f < 4; f++) {
      const w = weights[f]!;
      let hidden = 0;
      for (let k = 0; k < DIRECTIONS; k++) hidden += w[k]! * most[k]!;
      open[at + f] = 1 - hidden;
    }
  }
  // The ground layer: open cells keep their own; cells under solid pieces take the mean of the open cells
  // beside them, spreading inward a cell at a time.
  const ground = new Float32Array(open);
  const high = new Float32Array(cells * 2);
  for (let k = 0; k < cells; k++) high[k * 2] = high[k * 2 + 1] = top[k]!;
  const known = new Uint8Array(cells);
  for (let k = 0; k < cells; k++) known[k] = solid[k] ? 0 : 1;
  for (let pass = 0; pass < SPREAD; pass++) {
    const fill: Array<[number, number[], number]> = [];
    for (let j = 0; j < depth; j++) for (let i = 0; i < width; i++) {
      const at = j * width + i;
      if (known[at]) continue;
      let n = 0, h = 0;
      const o = [0, 0, 0, 0];
      for (const [di, dj] of FACINGS) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= width || jj >= depth) continue;
        const b = jj * width + ii;
        if (!known[b]) continue;
        n++; h += high[b * 2 + 1]!;
        for (let f = 0; f < 4; f++) o[f]! += ground[b * 4 + f]!;
      }
      if (n) fill.push([at, o.map((v) => v / n), h / n]);
    }
    if (!fill.length) break;
    for (const [at, o, h] of fill) { o.forEach((v, f) => (ground[at * 4 + f] = v)); high[at * 2 + 1] = h; known[at] = 1; }
  }
  return { x0, z0, width, depth, top: open, ground, high };
};

const picture = (values: Float32Array, width: number, depth: number, format: THREE.PixelFormat): THREE.DataTexture => {
  const half = new Uint16Array(values.length);
  for (let k = 0; k < half.length; k++) half[k] = THREE.DataUtils.toHalfFloat(values[k]!);
  const t = new THREE.DataTexture(half, width, depth, format, THREE.HalfFloatType);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
};

/** One map's baked shade, ready to be shown. */
export interface WorldShade {
  grid: ShadeGrid;
  top: THREE.DataTexture;
  ground: THREE.DataTexture;
  high: THREE.DataTexture;
  strength: number;
}

/** Bakes the shade for a map's pieces. 0 strength, or less, leaves the map without. */
export const bakeWorldShade = (pieces: readonly Piece[], strength: number): WorldShade | null => {
  if (strength <= 0) return null;
  const grid = bakeShade(pieces);
  return {
    grid,
    top: picture(grid.top, grid.width, grid.depth, THREE.RGBAFormat),
    ground: picture(grid.ground, grid.width, grid.depth, THREE.RGBAFormat),
    high: picture(grid.high, grid.width, grid.depth, THREE.RGFormat),
    strength,
  };
};

/**
 * Hands a map's shade to every world surface, or none. The game keeps the worlds it has built and puts each
 * up again when its map is played, so the shown world's shade is handed over every time it is put up.
 */
export const showWorldShade = (shade: WorldShade | null): void => {
  worldShade.top.value = shade?.top ?? allOpen;
  worldShade.ground.value = shade?.ground ?? allOpen;
  worldShade.high.value = shade?.high ?? flat;
  if (shade) worldShade.box.value.set(shade.grid.x0, shade.grid.z0, 1 / (shade.grid.width * CELL), 1 / (shade.grid.depth * CELL));
  worldShade.strength.value = shade?.strength ?? 0;
};

const VERTEX_PARS = /* glsl */ `
varying vec3 vShadeAt;
varying vec3 vShadeNormal;
`;

// Where the shade is read for this dot: three quarters of a metre out from the surface, so that a wall's
// side reads the ground in front of it and not the wall itself.
const VERTEX = /* glsl */ `
{
  vec4 shadeWorld = vec4( transformed, 1.0 );
  #ifdef USE_BATCHING
    shadeWorld = batchingMatrix * shadeWorld;
  #endif
  #ifdef USE_INSTANCING
    shadeWorld = instanceMatrix * shadeWorld;
  #endif
  shadeWorld = modelMatrix * shadeWorld;
  vShadeNormal = normalize( inverseTransformDirection( transformedNormal, viewMatrix ) );
  vShadeAt = shadeWorld.xyz + vec3( vShadeNormal.x, 0.0, vShadeNormal.z ) * 0.75;
}
`;

/** Shared GLSL: how open the sky is at a point, for a dot facing `normal`, from the shade pictures. */
export const SHADE_PARS = /* glsl */ `
uniform sampler2D worldShadeTop;
uniform sampler2D worldShadeGround;
uniform sampler2D worldShadeHigh;
uniform vec4 worldShadeBox;
uniform float worldShadeStrength;
float worldOpen( vec3 at, vec3 normal ) {
  vec2 uv = ( at.xz - worldShadeBox.xy ) * worldShadeBox.zw;
  vec2 high = texture2D( worldShadeHigh, uv ).xy;
  // A dot facing up reads the four ways together; one facing sideways reads the way it faces.
  vec4 facing = vec4( max( normal.x, 0.0 ), max( - normal.x, 0.0 ), max( normal.z, 0.0 ), max( - normal.z, 0.0 ) );
  vec4 ways = mix( vec4( 0.25 ), facing / max( dot( facing, vec4( 1.0 ) ), 1e-4 ), clamp( length( normal.xz ), 0.0, 1.0 ) );
  // On top of what stands there, or below its top and so beside it on the ground. Either way a dot is lit
  // more the higher it stands above the surface it is shaded from.
  float onTop = smoothstep( high.x - 0.45, high.x - 0.1, at.y );
  float top = mix( dot( texture2D( worldShadeTop, uv ), ways ), 1.0, clamp( ( at.y - high.x ) / ${FADE_HEIGHT.toFixed(2)}, 0.0, 1.0 ) );
  float beside = mix( dot( texture2D( worldShadeGround, uv ), ways ), 1.0, clamp( ( at.y - high.y ) / ${FADE_HEIGHT.toFixed(2)}, 0.0, 1.0 ) );
  return clamp( mix( 1.0, mix( beside, top, onTop ), worldShadeStrength ), 0.1, 1.0 );
}
`;

const FRAGMENT = /* glsl */ `
{
  float worldOpenHere = worldOpen( vShadeAt, normalize( vShadeNormal ) );
  reflectedLight.indirectDiffuse *= worldOpenHere;
  reflectedLight.indirectSpecular *= worldOpenHere;
}
`;

/** Hands a shader the shade's settings. */
export const shadeUniforms = (shader: THREE.WebGLProgramParametersWithUniforms): void => {
  shader.uniforms.worldShadeTop = worldShade.top;
  shader.uniforms.worldShadeGround = worldShade.ground;
  shader.uniforms.worldShadeHigh = worldShade.high;
  shader.uniforms.worldShadeBox = worldShade.box;
  shader.uniforms.worldShadeStrength = worldShade.strength;
};

/** Lets a stock standard material take the shade. */
export const takeShade = (shader: THREE.WebGLProgramParametersWithUniforms): void => {
  for (const part of ['#include <common>', '#include <beginnormal_vertex>', '#include <fog_vertex>']) {
    if (!shader.vertexShader.includes(part)) throw new Error('three has changed its standard shader; see worldShade.ts');
  }
  if (!shader.fragmentShader.includes('#include <aomap_fragment>')) throw new Error('three has changed its standard shader; see worldShade.ts');
  shadeUniforms(shader);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', () => '#include <common>\n' + VERTEX_PARS)
    .replace('#include <fog_vertex>', () => VERTEX + '#include <fog_vertex>');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', () => '#include <common>\n' + VERTEX_PARS + SHADE_PARS)
    .replace('#include <aomap_fragment>', () => '#include <aomap_fragment>\n' + FRAGMENT);
};
