// The yard built to sit with the hero models: photographed stone, timber and tile, trees with real
// leaves, and a real sky that also lights everything under it. The layout and every solid shape are
// the same as the painted yard's, so what you see is still what you bump into.

import * as THREE from 'three';
import type { BoxPiece, CylinderPiece, MapDef, Piece } from '../../sim/map';
import { Batcher, type Shade, chunkyBox, coneGeo, roofGeo, setHandMade, trianglesGeo, wedgeGeo } from './geo';
import type { Mood } from './mood';
import { paintGlobals, rng } from './paint';
import { grassMaterial, leafMaterial, realGlobals, realGround, realMaterial, worldTexture, wrappedMaterial } from './real';
import { BANNER_SPOTS, HOUSES, PATHS, SUN_DIR, TREE_SPOTS, type WorldVisuals, blockedForGrass, pathDistance } from './yard';

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const TAU = Math.PI * 2;

type Turn = [number, number, number] | THREE.Quaternion;

interface Pile {
  position: number[];
  normal: number[];
  uv: number[];
  color: number[];
}

/** Collects shapes that bring their own texture coordinates, and makes one mesh per material. */
class Wrapped {
  private readonly piles = new Map<string, Pile>();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();

  pile(key: string): Pile {
    let pile = this.piles.get(key);
    if (!pile) {
      pile = { position: [], normal: [], uv: [], color: [] };
      this.piles.set(key, pile);
    }
    return pile;
  }

  /** Adds a shape. `gradient` darkens its foot and lightens its head, as on the painted pieces. */
  add(key: string, geo: THREE.BufferGeometry, pos: THREE.Vector3, tint: THREE.ColorRepresentation = 0xffffff, rot?: Turn, gradient: [number, number] = [1, 1]): void {
    if (rot instanceof THREE.Quaternion) this.q.copy(rot);
    else if (rot) this.q.setFromEuler(this.e.set(rot[0], rot[1], rot[2], 'YXZ'));
    else this.q.identity();
    this.m.compose(pos, this.q, V(1, 1, 1));
    const source = geo.index ? geo.toNonIndexed() : geo;
    const position = source.getAttribute('position'), normal = source.getAttribute('normal'), uv = source.getAttribute('uv');
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(this.m);
    const pile = this.pile(key);
    const color = new THREE.Color(tint);
    const v = V(0, 0, 0), n = V(0, 0, 0);
    const start = pile.position.length;
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(this.m);
      n.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize();
      pile.position.push(v.x, v.y, v.z);
      pile.normal.push(n.x, n.y, n.z);
      pile.uv.push(uv.getX(i), uv.getY(i));
      low = Math.min(low, v.y);
      high = Math.max(high, v.y);
    }
    const span = Math.max(high - low, 1e-4);
    for (let i = start + 1; i < pile.position.length; i += 3) {
      const k = gradient[0] + (gradient[1] - gradient[0]) * ((pile.position[i]! - low) / span);
      pile.color.push(color.r * k, color.g * k, color.b * k);
    }
  }

  build(materials: Record<string, THREE.Material>): THREE.Group {
    const group = new THREE.Group();
    for (const [key, pile] of this.piles) {
      const material = materials[key];
      if (!material) throw new Error(`No material named "${key}"`);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pile.position, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(pile.normal, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(pile.uv, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(pile.color, 3));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.name = `wrapped:${key}`;
      group.add(mesh);
    }
    return group;
  }
}

/** Makes a shape's texture coordinates count repeats of its picture. */
const repeats = (geo: THREE.BufferGeometry, u: number, v: number): THREE.BufferGeometry => {
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v);
  return geo;
};

/** A round wall or trunk. The picture goes a whole number of times around, so it has no seam. */
const roundWall = (rTop: number, rBottom: number, h: number, size: number, radial = 28): THREE.BufferGeometry =>
  repeats(new THREE.CylinderGeometry(rTop, rBottom, h, radial, 1, true), Math.max(1, Math.round((Math.PI * (rTop + rBottom)) / size)), h / size);

/** A pointed round roof. */
const roundRoof = (r: number, h: number, size: number, radial = 28): THREE.BufferGeometry =>
  repeats(new THREE.ConeGeometry(r, h, radial, 4, true), Math.max(2, Math.round((TAU * r * 0.6) / size)), Math.hypot(r, h) / size);

/** The two slopes of a pitched roof, ridge along Z, eaves at height 0. The picture's rows run along the ridge. */
const pitchedRoof = (w: number, h: number, d: number, size: number): THREE.BufferGeometry => {
  const slope = Math.hypot(w / 2, h);
  const u = d / size, v = slope / size;
  const position: number[] = [], normal: number[] = [], uv: number[] = [];
  const face = (corners: number[][], n: THREE.Vector3): void => {
    const coords = [[0, 0], [u, 0], [u, v], [0, v]];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      position.push(...corners[i]!);
      normal.push(n.x, n.y, n.z);
      uv.push(...coords[i]!);
    }
  };
  face([[-w / 2, 0, -d / 2], [-w / 2, 0, d / 2], [0, h, d / 2], [0, h, -d / 2]], V(-h, w / 2, 0).normalize());
  face([[w / 2, 0, d / 2], [w / 2, 0, -d / 2], [0, h, -d / 2], [0, h, d / 2]], V(h, w / 2, 0).normalize());
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geo;
};

/** Gives a flat shape texture coordinates from its own X and Y, in repeats per metre. */
const planar = (geo: THREE.BufferGeometry, perMetre: number): THREE.BufferGeometry => {
  const position = geo.getAttribute('position') as THREE.BufferAttribute;
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uv[i * 2] = position.getX(i) * perMetre;
    uv[i * 2 + 1] = position.getY(i) * perMetre;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
};

/**
 * Part of a ball seen from inside, with a panorama laid on it so that the sun in the picture stands
 * where the world's sun does. `lowest` is how far below the horizon the picture reaches, in degrees.
 */
const panoramaGeo = (radius: number, sunAcross: number, lowest: number): THREE.BufferGeometry => {
  const cols = 72, rows = 18;
  const sunTurn = Math.atan2(SUN_DIR.x, SUN_DIR.z);
  const position: number[] = [], uv: number[] = [], index: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const elevation = THREE.MathUtils.degToRad(90 - (90 + lowest) * (j / rows));
    for (let i = 0; i <= cols; i++) {
      // Seen from inside, a panorama reads left to right as you turn to the right.
      const turn = sunTurn - TAU * (i / cols - sunAcross);
      position.push(Math.sin(turn) * Math.cos(elevation) * radius, Math.sin(elevation) * radius, Math.cos(turn) * Math.cos(elevation) * radius);
      uv.push(i / cols, 1 - j / rows);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i, b = a + cols + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  return geo;
};

const hash2 = (x: number, y: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const smoothNoise = (x: number, y: number): number => {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
/** Layered noise from 0 to 1. `ridged` folds each layer into sharp crests, as on mountains. */
const layered = (x: number, y: number, octaves: number, ridged = false): number => {
  let sum = 0, weight = 0, amp = 0.5, freq = 1;
  for (let o = 0; o < octaves; o++) {
    const n = smoothNoise(x * freq + o * 17.3, y * freq - o * 9.1);
    sum += amp * (ridged ? 1 - Math.abs(2 * n - 1) : n);
    weight += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / weight;
};

/**
 * The land beyond the trees: meadow that rolls up into wooded hills and then bare mountains with snow
 * on the tallest. It is too far to need real light, so the sun, the sky's fill and the haze of distance
 * are worked out once here and kept in its colours.
 */
const landGeo = (sunLight: THREE.Color, nearHaze: THREE.Color, farHaze: THREE.Color, rock: THREE.Color, snow: THREE.Color, fogDensity: number): THREE.BufferGeometry => {
  const around = 260, rings = 44;
  const inner = 124, outer = 600;
  const heightAt = (x: number, z: number): number => {
    const r = Math.hypot(x, z);
    const t = (r - inner) / (outer - inner);
    const hills = THREE.MathUtils.smoothstep(t, 0, 0.14) * (5 + 26 * layered(x * 0.011, z * 0.011, 4));
    // The range is tallest to the north, behind the keep.
    const north = 0.5 + 0.5 * Math.max(0, -z / Math.max(r, 1));
    const peaks = THREE.MathUtils.smoothstep(t, 0.3, 0.72) * (20 + 165 * Math.pow(layered(x * 0.0042 + 3.1, z * 0.0042 + 1.7, 5, true), 1.6)) * north;
    return hills + peaks - 1;
  };
  const position: number[] = [], index: number[] = [];
  for (let j = 0; j <= rings; j++) {
    const r = inner + (outer - inner) * Math.pow(j / rings, 1.25);
    for (let i = 0; i < around; i++) {
      const a = (i / around) * TAU;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      position.push(x, heightAt(x, z), z);
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < around; i++) {
      const a = j * around + i, b = j * around + ((i + 1) % around), c = a + around, d = b + around;
      index.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const normal = geo.getAttribute('normal') as THREE.BufferAttribute;
  const colors = new Float32Array(position.length);
  const meadow = new THREE.Color(0.1, 0.15, 0.045), wood = new THREE.Color(0.035, 0.07, 0.028), skyFill = new THREE.Color(0.3, 0.38, 0.5);
  const c = new THREE.Color(), haze = new THREE.Color(), n = V(0, 0, 0);
  for (let i = 0; i < position.length / 3; i++) {
    const x = position[i * 3]!, y = position[i * 3 + 1]!, z = position[i * 3 + 2]!;
    n.fromBufferAttribute(normal, i);
    if (n.y < 0) n.negate();
    const patch = layered(x * 0.02 + 40, z * 0.02 - 12, 3);
    // Woods in patches on the lower slopes, bare rock where it is high or steep, snow on the tops.
    c.copy(meadow).lerp(wood, Math.max(THREE.MathUtils.smoothstep(patch, 0.4, 0.58), THREE.MathUtils.smoothstep(y, 18, 40)));
    c.lerp(rock, THREE.MathUtils.smoothstep(y + (1 - n.y) * 110 + patch * 30, 62, 118));
    c.lerp(snow, THREE.MathUtils.smoothstep(y + patch * 24 - (1 - n.y) * 80, 150, 176));
    const lit = Math.max(0, n.dot(SUN_DIR));
    c.setRGB(c.r * (sunLight.r * lit + skyFill.r), c.g * (sunLight.g * lit + skyFill.g), c.b * (sunLight.b * lit + skyFill.b));
    // The same haze as the ground wears, but never so thick that the mountains are lost in it.
    const far = Math.hypot(x, z);
    const fog = 1 - Math.exp(-Math.pow(fogDensity * far, 2));
    haze.copy(nearHaze).lerp(farHaze, THREE.MathUtils.smoothstep(far, 150, 420));
    c.lerp(haze, Math.min(fog, 0.46 + far * 0.0005));
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
};

/** How far down the tall sky picture reaches below the horizon, in degrees (it keeps the top 1152 of 2048 rows). */
const SKY_LOWEST = (1152 / 2048) * 180 - 90;

const STONE: Shade = { vary: 0.05, gradient: [0.84, 1.02] };
const TIMBER: Shade = { vary: 0.1, hueVary: 0.01, gradient: [0.88, 1.03] };

/**
 * `matchOnly` are pieces that are only stood up for a match. `keepClear` says where something else stands
 * (a prop's model, say), so that no grass or flowers are grown through it.
 */
export const buildRealWorld = (map: MapDef, shadowMapSize: number, mood: Mood, matchOnly: Piece[] = [], keepClear: (x: number, z: number) => boolean = () => false): WorldVisuals => {
  const realm = mood.realm!;
  const group = new THREE.Group();
  group.name = 'world';
  SUN_DIR.set(...mood.sunDir).normalize();
  setHandMade(0);
  const random = rng(20261130);
  const rand = (lo: number, hi: number): number => lo + (hi - lo) * random();
  /** A surface's tint, which may also lift a stone that was photographed darker than it is wanted. */
  const tint = (key: string): THREE.Color => new THREE.Color(realm.tint[key] ?? 0xffffff).multiplyScalar(realm.lift?.[key] ?? 1);

  // ----------------------------------------------------------- materials
  const [wallSet, wallSize] = realm.wall;
  const [dressedSet, dressedSize] = realm.dressed;
  const [pavingSet, pavingSize] = realm.paving;
  const [roofSet, roofSize] = realm.roof;
  const [slateSet, slateSize] = realm.towerRoof;
  const mats: Record<string, THREE.Material> = {
    wall: realMaterial({ set: wallSet, size: wallSize, color: tint('wall'), relief: 1.3 }),
    dressed: realMaterial({ set: dressedSet, size: dressedSize, color: tint('dressed') }),
    plank: realMaterial({ set: 'weathered_brown_planks', size: 1.9, color: tint('timber'), relief: 1.2 }),
    deck: realMaterial({ set: 'weathered_brown_planks', size: 1.9, color: tint('timber'), relief: 1.2, turn: true }),
    post: realMaterial({ set: 'rough_wood', size: 1.5, color: 0xcbb9a2, relief: 1.2 }),
    beam: realMaterial({ set: 'rough_wood', size: 1.5, color: 0x7d6b5c, relief: 1.2 }),
    plaster: realMaterial({ set: 'plastered_wall', size: 3.2, color: tint('plaster'), blotch: 0.3 }),
    hay: realMaterial({ set: 'thatch_roof_angled', size: 1.1, blotch: 0.15 }),
    sack: realMaterial({ set: 'hessian_380', size: 0.7, color: 0xb5a58a }),
    iron: realMaterial({ set: 'rusty_metal_04', size: 1.3, color: 0x77726c, metalness: 1, roughness: 0.9 }),
    inlay: new THREE.MeshStandardMaterial({ color: 0x9c7a3c, roughness: 0.42, metalness: 0.85, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xb08a3e, roughness: 0.35, metalness: 0.9, vertexColors: true }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x10151b, roughness: 0.12, metalness: 0, vertexColors: true,
      emissive: new THREE.Color(1.0, 0.56, 0.2), emissiveIntensity: realm.windowGlow,
    }),
  };
  const wraps: Record<string, THREE.Material> = {
    towerWall: wrappedMaterial({ set: wallSet, color: tint('wall'), relief: 1.3 }),
    tiles: wrappedMaterial({ set: roofSet, color: tint('roof'), side: THREE.DoubleSide }),
    slate: wrappedMaterial({ set: slateSet, color: tint('slate'), side: THREE.DoubleSide }),
    bark: wrappedMaterial({ set: 'bark_brown_02', color: 0xb8ada0 }),
    cloth: wrappedMaterial({ set: 'rough_linen', side: THREE.DoubleSide, sway: 0.5, swayPivot: 4.3, roughness: 0.95 }),
    pennant: wrappedMaterial({ set: 'rough_linen', side: THREE.DoubleSide, sway: 0.6, swayPivot: 16.5, roughness: 0.95 }),
    leaves: leafMaterial('leaves/green.webp', 0.5),
    leavesAutumn: leafMaterial('leaves/autumn.webp', 0.5),
  };

  let solid = new Batcher(11);
  const scenery = new Batcher(23);
  const wrapped = new Wrapped();
  const flamePoints: THREE.Vector3[] = [];

  // --------------------------------------------------------------- ground
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(1800, 1800, 1, 1).rotateX(-Math.PI / 2),
    realGround({
      field: { set: 'forrest_ground_01', size: 3.2 },
      path: { set: pavingSet, size: pavingSize },
      fringe: { set: 'grass_path_2', size: 2.4 },
      segments: PATHS.map(([x1, z1, x2, z2]) => new THREE.Vector4(x1, z1, x2, z2)),
      widths: PATHS.map((p) => p[4]),
      fieldColor: tint('field'),
    }),
  );
  ground.receiveShadow = true;
  ground.name = 'ground';
  group.add(ground);

  // ----------------------------------------------------- the solid pieces
  const quat = (piece: BoxPiece): THREE.Quaternion => new THREE.Quaternion(piece.rot.x, piece.rot.y, piece.rot.z, piece.rot.w);
  const local = (piece: BoxPiece, x: number, y: number, z: number): THREE.Vector3 => V(x, y, z).applyQuaternion(quat(piece)).add(V(piece.pos.x, piece.pos.y, piece.pos.z));
  const box = (w: number, h: number, d: number): THREE.BufferGeometry => chunkyBox(w, h, d, 0.04);

  const dressWall = (piece: BoxPiece): void => {
    const alongX = piece.half.x > piece.half.z;
    const length = 2 * (alongX ? piece.half.x : piece.half.z);
    const thick = 2 * (alongX ? piece.half.z : piece.half.x);
    const height = 2 * piece.half.y;
    const foot = piece.pos.y - piece.half.y;
    const course = (key: string, len: number, h: number, depth: number, along: number, y: number, shade: Shade): void =>
      solid.add(key, alongX ? box(len, h, depth) : box(depth, h, len), alongX ? V(piece.pos.x + along, y, piece.pos.z) : V(piece.pos.x, y, piece.pos.z + along), shade);
    course('wall', length, height, thick, 0, foot + height / 2, { gradient: [0.8, 1.02] });
    // A footing that the damp has darkened, and a dressed course along the walk.
    course('wall', length + 0.06, 0.6, thick + 0.24, 0, foot + 0.3, { tint: 0xcfc8bd, gradient: [0.74, 0.92] });
    course('dressed', length + 0.08, 0.2, thick + 0.26, 0, foot + height - 0.1, { gradient: [0.96, 1.04] });
    const merlons = Math.floor(length / 2.3);
    for (let i = 0; i < merlons; i++) {
      const along = -length / 2 + (i + 0.5) * (length / merlons);
      course('wall', 1.15, 0.8, thick * 0.72, along, foot + height + 0.4, { vary: 0.06, gradient: [0.98, 1.06] });
      course('dressed', 1.25, 0.09, thick * 0.72 + 0.1, along, foot + height + 0.845, {});
    }
  };

  const dressTower = (piece: CylinderPiece): void => {
    const { x, z } = piece.pos;
    const h = 8.8, r = piece.radius;
    wrapped.add('towerWall', roundWall(r, r + 0.22, h, wallSize), V(x, h / 2, z), 0xffffff, undefined, [0.78, 1.03]);
    // The crown of the tower steps out on a ring, with battlements round it.
    wrapped.add('towerWall', roundWall(r + 0.36, r + 0.08, 0.7, wallSize), V(x, h - 0.1, z));
    scenery.add('dressed', new THREE.CylinderGeometry(r + 0.42, r + 0.4, 0.16, 28), V(x, h + 0.33, z), {});
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      solid.add('wall', box(0.9, 0.8, 0.5), V(x + Math.cos(a) * (r + 0.12), h + 0.8, z + Math.sin(a) * (r + 0.12)), STONE, [0, -a + Math.PI / 2, 0]);
    }
    wrapped.add('slate', roundRoof(r + 0.3, 5.4, slateSize), V(x, h + 0.55 + 2.7, z), 0xffffff, undefined, [0.86, 1.06]);
    scenery.add('beam', new THREE.CylinderGeometry(0.05, 0.06, 3, 8), V(x, h + 6.8, z), {});
    scenery.add('brass', new THREE.SphereGeometry(0.14, 12, 8), V(x, h + 8.35, z), {});
    wrapped.add('pennant', planar(trianglesGeo([0, 0.45, 0, 0, -0.45, 0, 1.7, 0, 0]), 2), V(x, h + 7.7, z), mood.banners[0], [0, rand(0, 6), 0]);
  };

  const dressPiece = (piece: Piece): void => {
    if (piece.shape === 'cylinder') {
      const p = V(piece.pos.x, piece.pos.y, piece.pos.z);
      const h = piece.halfHeight * 2;
      if (piece.style === 'tower') dressTower(piece);
      else if (piece.style === 'barrel') {
        // Staves bowed out at the middle, bound with iron hoops.
        const profile = [0, 0.12, 0.3, 0.5, 0.7, 0.88, 1].map((t) => new THREE.Vector2(piece.radius * (0.84 + 0.16 * Math.sin(t * Math.PI)), (t - 0.5) * h));
        solid.add('post', new THREE.LatheGeometry([new THREE.Vector2(0, -h / 2), ...profile, new THREE.Vector2(0, h / 2)], 18), p, TIMBER);
        for (const t of [-0.36, -0.2, 0.2, 0.36]) {
          const hoop = piece.radius * (0.84 + 0.16 * Math.sin((t + 0.5) * Math.PI)) + 0.012;
          solid.add('iron', new THREE.CylinderGeometry(hoop, hoop, 0.06, 18, 1, true), V(p.x, p.y + t * h, p.z), {});
        }
      } else {
        solid.add('post', new THREE.CylinderGeometry(piece.radius * 0.94, piece.radius * 1.04, h, 12), p, TIMBER);
      }
      return;
    }

    const p = V(piece.pos.x, piece.pos.y, piece.pos.z);
    const w = piece.half.x * 2, h = piece.half.y * 2, d = piece.half.z * 2;
    switch (piece.style) {
      case 'ground':
      case 'barrier':
        break;
      case 'wall':
        dressWall(piece);
        break;
      case 'dais': {
        solid.add('dressed', box(w, h - 0.14, d), V(p.x, (h - 0.14) / 2, p.z), { tint: 0xd9d2c6, gradient: [0.8, 0.98] });
        solid.add('dressed', box(w + 0.26, 0.16, d + 0.26), V(p.x, h - 0.08, p.z), {});
        const top = h + 0.008;
        solid.add('inlay', new THREE.RingGeometry(2.78, 3.02, 64).rotateX(-Math.PI / 2), V(p.x, top, p.z), {});
        solid.add('inlay', new THREE.RingGeometry(1.52, 1.62, 48).rotateX(-Math.PI / 2), V(p.x, top, p.z), {});
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU;
          solid.add('inlay', new THREE.CircleGeometry(0.17, 4).rotateX(-Math.PI / 2), V(p.x + Math.cos(a) * 2.2, top, p.z + Math.sin(a) * 2.2), {}, [0, -a, 0]);
        }
        break;
      }
      case 'step':
        solid.add('dressed', box(w, h, d), p, { tint: 0xe6dfd3, vary: 0.04 });
        break;
      case 'ramp': {
        const r = piece.ramp!;
        const from = V(r.from.x, r.from.y, r.from.z), to = V(r.to.x, r.to.y, r.to.z);
        if (piece.surface === 'stone') {
          solid.add('dressed', wedgeGeo(from, to, r.width, 0), V(0, 0, 0), { tint: 0xdcd5c9, gradient: [0.82, 1] });
        } else {
          // Boards laid across the climb, on two stringers, with battens for grip.
          const q = quat(piece);
          const climbsAlongZ = Math.abs(to.z - from.z) > Math.abs(to.x - from.x);
          solid.add(climbsAlongZ ? 'plank' : 'deck', box(w, 0.1, d), local(piece, 0, piece.half.y - 0.05, 0), TIMBER, q);
          for (const lx of [-w / 2 + 0.3, w / 2 - 0.3]) solid.add('beam', box(0.22, 0.3, d + 0.2), local(piece, lx, piece.half.y - 0.25, 0), {}, q);
          const battens = Math.round(d / 0.7);
          for (let i = 1; i < battens; i++) {
            solid.add('beam', box(w - 0.1, 0.035, 0.07), local(piece, 0, piece.half.y + 0.012, -d / 2 + (i * d) / battens), { tint: 0xd6cabb }, q);
          }
        }
        break;
      }
      case 'deck': {
        solid.add(w > d ? 'deck' : 'plank', box(w, 0.12, d), V(p.x, p.y + piece.half.y - 0.06, p.z), TIMBER);
        for (const lz of [-d / 2 + 0.6, 0, d / 2 - 0.6]) solid.add('beam', box(w + 0.3, 0.3, 0.3), V(p.x, p.y + piece.half.y - 0.27, p.z + lz), {});
        for (const lx of [-w / 2 + 0.12, w / 2 - 0.12]) solid.add('beam', box(0.2, 0.2, d + 0.1), V(p.x + lx, p.y + piece.half.y - 0.22, p.z), {});
        break;
      }
      case 'crate': {
        solid.add('plank', box(w - 0.07, h - 0.07, d - 0.07), p, { ...TIMBER, tint: 0xe8dccb });
        const e = 0.13, o = w / 2 - e / 2;
        for (const [ax, ay, az] of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const) {
          for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) {
            const size: [number, number, number] = [ax ? w + 0.01 : e, ay ? h + 0.01 : e, az ? d + 0.01 : e];
            const off = ax ? V(0, s1 * o, s2 * o) : ay ? V(s1 * o, 0, s2 * o) : V(s1 * o, s2 * o, 0);
            solid.add('post', chunkyBox(size[0], size[1], size[2], 0.03), off.add(p), { tint: 0xbfae98, vary: 0.08 });
          }
        }
        break;
      }
      case 'lowwall':
        solid.add('wall', box(w, h - 0.14, d), V(p.x, p.y - 0.07, p.z), { gradient: [0.84, 1] });
        solid.add('dressed', box(w + 0.12, 0.15, d + 0.14), V(p.x, p.y + piece.half.y - 0.075, p.z), {});
        break;
      case 'pillar':
        solid.add('dressed', box(w + 0.2, 0.36, d + 0.2), V(p.x, 0.18, p.z), { tint: 0xd6cfc3 });
        solid.add('wall', box(w, h - 0.6, d), V(p.x, 0.36 + (h - 0.6) / 2, p.z), { gradient: [0.84, 1.02] });
        solid.add('dressed', box(w + 0.18, 0.24, d + 0.18), V(p.x, h - 0.12, p.z), {});
        break;
      case 'lintel': {
        solid.add('dressed', box(w, h, d), p, { tint: 0xe6dfd3 });
        solid.add('dressed', box(0.9, h + 0.4, d + 0.14), V(p.x, p.y + 0.1, p.z), { tint: 0xcfc6b6 });
        // Fire bowls on the ends.
        for (const sx of [-1, 1]) {
          const bx = p.x + sx * (w / 2 - 0.9);
          const by = p.y + h / 2;
          scenery.add('iron', new THREE.CylinderGeometry(0.55, 0.3, 0.4, 16), V(bx, by + 0.2, p.z), {});
          flamePoints.push(V(bx, by + 0.5, p.z));
        }
        break;
      }
      case 'haybale':
        solid.add('hay', chunkyBox(w, h, d, 0.5, 3), p, { vary: 0.05, gradient: [0.8, 1.05] });
        for (const lx of [-w / 4, w / 4]) solid.add('sack', box(0.045, h + 0.012, d + 0.012), V(p.x + lx, p.y, p.z), { tint: 0x8a7a60 });
        break;
      default:
        solid.add('wall', box(w, h, d), p, STONE, quat(piece));
    }
  };
  for (const piece of map.pieces) dressPiece(piece);

  // Rails under the moving targets, and a ring to mark the spawn.
  for (const dummy of map.dummies) {
    if (!dummy.rail) continue;
    const a = V(dummy.pos.x, 0, dummy.pos.z), b = V(dummy.rail.to.x, 0, dummy.rail.to.z);
    const dir = b.clone().sub(a);
    const length = dir.length() + 1.6;
    const yaw = Math.atan2(dir.x, dir.z);
    const side = V(dir.z, 0, -dir.x).normalize().multiplyScalar(0.36);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    for (const s of [-1, 1]) solid.add('iron', box(0.07, 0.07, length), mid.clone().addScaledVector(side, s).setY(0.05), {}, [0, yaw, 0]);
    const ties = Math.floor(length / 0.9);
    for (let i = 0; i < ties; i++) {
      const t = (i + 0.5) / ties - 0.5;
      solid.add('beam', box(1.05, 0.05, 0.2), mid.clone().addScaledVector(dir.clone().normalize(), t * length).setY(0.025), { vary: 0.12 }, [0, yaw, 0]);
    }
  }
  const spawn = map.spawns[0]!;
  solid.add('inlay', new THREE.RingGeometry(2.36, 2.56, 64).rotateX(-Math.PI / 2), V(spawn.pos.x, 0.01, spawn.pos.z), {});

  // -------------------------------------------------------------- banners
  const bannerGeo = (): THREE.BufferGeometry => {
    const geo = new THREE.PlaneGeometry(1.25, 2.6, 4, 8).translate(0, -1.3, 0);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      // Swallowtail: lift the middle of the bottom edge.
      if (pos.getY(i) < -2.55) pos.setY(i, pos.getY(i) + (1 - Math.abs(pos.getX(i)) / 0.625) * 0.55);
    }
    return planar(geo, 2);
  };
  const emblemGeo = (): THREE.BufferGeometry => planar(trianglesGeo([
    // A flame-shaped teardrop over a diamond: the Oathfire mark.
    0, 0.42, 0, -0.2, 0.05, 0, 0.2, 0.05, 0,
    -0.2, 0.05, 0, 0, -0.2, 0, 0.2, 0.05, 0,
    0, -0.3, 0, -0.12, -0.44, 0, 0.12, -0.44, 0,
    -0.12, -0.44, 0, 0, -0.58, 0, 0.12, -0.44, 0,
  ]), 2);
  for (const [x, z, yaw, which] of BANNER_SPOTS) {
    const rod = 4.3;
    const out = V(Math.sin(yaw), 0, Math.cos(yaw));
    const at = V(x, rod, z).addScaledVector(out, 0.16);
    scenery.add('beam', new THREE.CylinderGeometry(0.04, 0.04, 1.6, 8).rotateZ(Math.PI / 2), at, {}, [0, yaw, 0]);
    for (const s of [-1, 1]) scenery.add('brass', new THREE.SphereGeometry(0.06, 8, 6), at.clone().addScaledVector(V(Math.cos(yaw), 0, -Math.sin(yaw)), s * 0.8), {});
    wrapped.add('cloth', bannerGeo(), at, mood.banners[which], [0, yaw, 0], [0.86, 1.04]);
    wrapped.add('cloth', planar(new THREE.PlaneGeometry(1.25, 0.14), 2), at.clone().addScaledVector(out, 0.012).setY(rod - 0.2), mood.trim, [0, yaw, 0]);
    wrapped.add('cloth', emblemGeo(), at.clone().addScaledVector(out, 0.014).setY(rod - 1.2), mood.trim, [0, yaw, 0]);
  }

  // ---------------------------------------------------- beyond the walls
  const house = (x: number, z: number, yaw: number, w: number, d: number, wallH: number, roofH: number, roof: 'roofRed' | 'roofTeal'): void => {
    const origin = V(x, 0, z);
    const at = (lx: number, ly: number, lz: number): THREE.Vector3 => V(lx, ly, lz).applyAxisAngle(UP, yaw).add(origin);
    const rot: [number, number, number] = [0, yaw, 0];
    scenery.add('wall', box(w + 0.4, 1.1, d + 0.4), at(0, 0.55, 0), { gradient: [0.8, 0.98] }, rot);
    scenery.add('plaster', box(w, wallH, d), at(0, 1.1 + wallH / 2, 0), { vary: 0.04, gradient: [0.86, 1.03] }, rot);
    const top = 1.1 + wallH;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      scenery.add('beam', box(0.3, wallH + 0.1, 0.3), at(sx * (w / 2 - 0.09), 1.1 + wallH / 2, sz * (d / 2 - 0.09)), {}, rot);
    }
    const window = (lx: number, lz: number, facing: number): void => {
      const y = 1.1 + wallH * 0.32;
      const turn: [number, number, number] = [0, yaw + facing, 0];
      scenery.add('glass', new THREE.PlaneGeometry(0.8, 1.05), at(lx, y, lz), {}, turn);
      const outward = V(Math.sin(facing), 0, Math.cos(facing)).multiplyScalar(0.03);
      const frame = (fw: number, fh: number, ox: number, oy: number): void => {
        const across = V(Math.cos(facing), 0, -Math.sin(facing)).multiplyScalar(ox);
        scenery.add('beam', box(fw, fh, 0.1), at(lx + outward.x + across.x, y + oy, lz + outward.z + across.z), {}, turn);
      };
      frame(1.0, 0.11, 0, -0.58);
      frame(1.0, 0.11, 0, 0.58);
      frame(0.1, 1.2, -0.45, 0);
      frame(0.1, 1.2, 0.45, 0);
      frame(0.06, 1.1, 0, 0);
      frame(0.84, 0.05, 0, 0.05);
    };
    for (const sz of [-1, 1]) {
      for (const y of [1.25, 1.1 + wallH * 0.58, top - 0.12]) scenery.add('beam', box(w + 0.1, 0.24, 0.18), at(0, y, sz * (d / 2 + 0.02)), {}, rot);
      for (const lx of [-w / 4, w / 4]) window(lx, sz * (d / 2 + 0.03), sz > 0 ? 0 : Math.PI);
      // A brace in each upper bay, as on a timber frame.
      for (const sx of [-1, 1]) {
        scenery.add('beam', box(0.16, wallH * 0.5, 0.14), at(sx * (w / 2 - 0.75), 1.1 + wallH * 0.79, sz * (d / 2 + 0.02)), {}, [0, yaw, sx * 0.5]);
      }
    }
    for (const sx of [-1, 1]) {
      for (const y of [1.25, 1.1 + wallH * 0.58, top - 0.12]) scenery.add('beam', box(0.18, 0.24, d + 0.1), at(sx * (w / 2 + 0.02), y, 0), {}, rot);
      window(sx * (w / 2 + 0.03), 0, sx > 0 ? Math.PI / 2 : -Math.PI / 2);
      for (const lz of [-d / 4, d / 4]) scenery.add('beam', box(0.14, wallH * 0.42, 0.16), at(sx * (w / 2 + 0.02), 1.1 + wallH * 0.79, lz), {}, rot);
    }
    // The gables, the roof over them, a ridge and a chimney.
    scenery.add('plaster', roofGeo(w, roofH * (w / (w + 1.4)), d - 0.05, 0), at(0, top, 0), { gradient: [0.9, 1.03] }, rot);
    const rw = w + 1.4, rd = d + 1.5;
    const tiled = roof === 'roofRed';
    wrapped.add(tiled ? 'tiles' : 'slate', pitchedRoof(rw, roofH, rd, tiled ? roofSize : slateSize), at(0, top - 0.15, 0), 0xffffff, rot, [0.9, 1.05]);
    scenery.add('beam', box(0.2, 0.14, rd + 0.1), at(0, top - 0.15 + roofH + 0.02, 0), {}, rot);
    const pitch = Math.atan2(roofH, rw / 2), slope = Math.hypot(rw / 2, roofH);
    for (const sz of [-1, 1]) for (const sx of [-1, 1]) {
      scenery.add('beam', box(slope + 0.1, 0.22, 0.09), at(sx * (rw / 4), top - 0.15 + roofH / 2 - 0.09, sz * (rd / 2)), {}, [0, yaw, -sx * pitch]);
    }
    scenery.add('wall', box(0.8, roofH * 0.8, 0.8), at(w * 0.22, top + roofH * 0.55, d * 0.2), STONE, rot);
    scenery.add('dressed', box(0.95, 0.12, 0.95), at(w * 0.22, top + roofH * 0.95, d * 0.2), {}, rot);
  };
  for (const h of HOUSES) house(...h);

  // The keep: the landmark you face from the spawn.
  const keep = (x: number, z: number, radius: number, height: number, roofH: number): void => {
    wrapped.add('towerWall', roundWall(radius, radius * 1.08, height, wallSize, 36), V(x, height / 2, z), 0xffffff, undefined, [0.74, 1.03]);
    wrapped.add('towerWall', roundWall(radius * 1.14, radius * 1.02, 1.6, wallSize, 36), V(x, height - 0.4, z));
    scenery.add('dressed', new THREE.CylinderGeometry(radius * 1.16, radius * 1.15, 0.3, 36), V(x, height + 0.55, z), {});
    wrapped.add('slate', roundRoof(radius * 1.26, roofH, slateSize, 36), V(x, height + 0.5 + roofH / 2, z), 0xffffff, undefined, [0.84, 1.06]);
    scenery.add('brass', new THREE.SphereGeometry(radius * 0.07, 12, 8), V(x, height + roofH + 0.7, z), {});
    for (let i = 0; i < 5; i++) {
      const a = -1.2 + i * 0.6;
      scenery.add('glass', new THREE.PlaneGeometry(0.6, 1.7), V(x + Math.sin(a) * (radius * 1.045), height * (0.45 + 0.1 * (i % 2)), z + Math.cos(a) * (radius * 1.045)), {}, [0, a, 0]);
    }
  };
  keep(3, -84, 7.5, 27, 13);
  keep(-13, -76, 4, 18, 8);
  keep(19, -80, 4.4, 21, 9);
  scenery.add('wall', box(40, 11, 4), V(3, 5.5, -76), { gradient: [0.74, 1.02] });
  scenery.add('dressed', box(40.2, 0.25, 4.3), V(3, 11, -76), {});
  for (let i = 0; i < 15; i++) scenery.add('wall', box(1.5, 1.1, 1.2), V(3 - 19 + i * (38 / 14), 11.65, -74.6), STONE);

  // Trees: a trunk and limbs in bark, and a crown of leafy branches on crossed cards.
  const leafCard = (key: string, root: THREE.Vector3, out: THREE.Vector3, size: number, centre: THREE.Vector3, radii: THREE.Vector3, shade: number, tone: THREE.Color): void => {
    const pile = wrapped.pile(key);
    const side = V(rand(-1, 1), rand(-1, 1), rand(-1, 1)).cross(out).normalize().multiplyScalar(size / 2);
    const tip = out.clone().multiplyScalar(size);
    const corners = [root.clone().sub(side), root.clone().add(side), root.clone().add(side).add(tip), root.clone().sub(side).add(tip)];
    const cell = Math.floor(rand(0, 4));
    const u0 = (cell % 2) * 0.5 + 0.004, v0 = Math.floor(cell / 2) * 0.5 + 0.004;
    const coords = [[u0, v0], [u0 + 0.492, v0], [u0 + 0.492, v0 + 0.492], [u0, v0 + 0.492]];
    const n = V(0, 0, 0);
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const c = corners[i]!;
      // Every card is shaded as part of one round crown, so the tree is lit as a mass, not as flat cards.
      n.copy(c).sub(centre).divide(radii).normalize().lerp(UP, 0.3).normalize();
      const k = shade * (i >= 2 && i !== 3 ? 1.12 : 1) * (i < 2 ? 0.86 : 1);
      pile.position.push(c.x, c.y, c.z);
      pile.normal.push(n.x, n.y, n.z);
      pile.uv.push(coords[i]![0]!, coords[i]![1]!);
      pile.color.push(tone.r * k, tone.g * k, tone.b * k);
    }
  };
  const tone = new THREE.Color();
  const crown = (key: string, centre: THREE.Vector3, radii: THREE.Vector3, cards: number, size: number): void => {
    for (let i = 0; i < cards; i++) {
      const y = rand(-0.35, 1), a = rand(0, TAU), r = Math.sqrt(1 - y * y);
      const dir = V(Math.cos(a) * r, y, Math.sin(a) * r);
      const depth = Math.pow(random(), 0.55);
      const root = dir.clone().multiply(radii).multiplyScalar(0.15 + 0.62 * depth).add(centre);
      const out = dir.clone().add(V(rand(-0.4, 0.4), rand(0.1, 0.6), rand(-0.4, 0.4))).normalize();
      tone.setHSL(0, 0, rand(0.82, 1), THREE.SRGBColorSpace);
      // Branches in the heart of the crown sit in the shade of the ones outside them.
      leafCard(key, root, out, size * rand(0.8, 1.25), centre, radii, 0.42 + 0.62 * depth, tone);
    }
  };
  const tree = (x: number, z: number, s: number, autumn: boolean, cards: number): void => {
    const trunkH = rand(3.4, 4.6) * s;
    const r0 = 0.36 * s;
    const profile = [[1.7, 0], [1.2, 0.25], [1.02, 0.7], [0.92, trunkH * 0.5], [0.78, trunkH], [0.5, trunkH + 1.2 * s]].map(([k, y]) => new THREE.Vector2(r0 * k!, y!));
    const trunk = repeats(new THREE.LatheGeometry(profile, 12), 2, (trunkH + 1.2 * s) / 1.8);
    wrapped.add('bark', trunk, V(x, -0.05, z), 0xffffff, [rand(-0.05, 0.05), rand(0, 6), rand(-0.05, 0.05)], [0.8, 1]);
    const centre = V(x + rand(-0.3, 0.3) * s, trunkH + rand(1.5, 2.0) * s, z + rand(-0.3, 0.3) * s);
    const radii = V(rand(2.7, 3.3) * s, rand(2.1, 2.6) * s, rand(2.7, 3.3) * s);
    const limbs = 4 + Math.floor(rand(0, 3));
    for (let i = 0; i < limbs; i++) {
      const a = (i / limbs) * TAU + rand(-0.4, 0.4);
      const from = V(x, trunkH * rand(0.72, 0.98), z);
      const to = V(Math.cos(a), rand(0.5, 1.1), Math.sin(a)).normalize().multiplyScalar(rand(1.8, 2.8) * s).add(from);
      const length = from.distanceTo(to);
      const limb = repeats(new THREE.CylinderGeometry(0.05 * s, 0.14 * s, length, 7, 1, true), 1, length / 1.8);
      wrapped.add('bark', limb, from.clone().lerp(to, 0.5), 0xffffff, new THREE.Quaternion().setFromUnitVectors(UP, to.clone().sub(from).normalize()), [0.85, 1]);
    }
    crown(autumn ? 'leavesAutumn' : 'leaves', centre, radii, cards, 2.5 * s);
  };
  for (const [x, z] of TREE_SPOTS) tree(x + rand(-1.5, 1.5), z + rand(-1.5, 1.5), rand(0.95, 1.5), random() < realm.autumn, 90);
  // A looser wood further out, so the yard sits among trees and not on a bare plain.
  for (let i = 0; i < 70; i++) {
    const a = rand(0, TAU), r = rand(52, 118);
    const x = Math.cos(a) * r, z = Math.sin(a) * r - 6;
    // Keep the view of the keep clear.
    if (z < -55 && Math.abs(x - 3) < 34) continue;
    tree(x, z, rand(1.1, 1.9), random() < realm.autumn, 46);
  }

  // Low hills that rise into mountains, as one sheet of land round the yard.
  const land = new THREE.Mesh(
    landGeo(new THREE.Color(mood.sunColor).multiplyScalar(mood.sunIntensity / Math.PI), new THREE.Color(mood.fogColor), new THREE.Color(mood.mountains.haze), new THREE.Color(mood.mountains.rock), new THREE.Color(mood.mountains.snow), mood.fogDensity),
    new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }),
  );
  land.name = 'land';
  group.add(land);

  // -------------------------------------------------------- grass, flowers
  const tuftGeo = (() => {
    // Three small cards crossed through one root, each with a tuft drawn on it.
    const position: number[] = [], uv: number[] = [], color: number[] = [], normal: number[] = [];
    const half = 0.2, tall = 0.26;
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI + 0.3;
      const cx = Math.cos(a) * half, cz = Math.sin(a) * half;
      const u0 = (k % 2) * 0.5 + 0.006, u1 = u0 + 0.488;
      const corners = [[-cx, 0, -cz, u0, 0.01, 0.5], [cx, 0, cz, u1, 0.01, 0.5], [cx, tall, cz, u1, 0.99, 1.1], [-cx, tall, -cz, u0, 0.99, 1.1]];
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const [x, y, z, u, v, shade] = corners[i] as [number, number, number, number, number, number];
        position.push(x, y, z);
        uv.push(u, v);
        // Dark at the root where blades shade one another, and lit like the ground beneath them.
        color.push(shade, shade, shade);
        normal.push(0, 1, 0);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    return geo;
  })();
  const TUFTS = 34000;
  const tufts = new THREE.InstancedMesh(tuftGeo, grassMaterial('grass/tuft.webp', 2.4), TUFTS);
  const dummy = new THREE.Object3D();
  const tuftColor = new THREE.Color();
  const grassTint = new THREE.Color(tint('grass'));
  let placed = 0;
  for (let tries = 0; placed < TUFTS && tries < TUFTS * 6; tries++) {
    const x = rand(-23.6, 23.6), z = rand(-31.6, 23.6);
    if (pathDistance(x, z) < 0.7) continue;
    if (blockedForGrass(map, x, z) || keepClear(x, z)) continue;
    dummy.position.set(x, 0, z);
    dummy.rotation.set(0, rand(0, TAU), 0);
    const s = rand(0.7, 1.25);
    dummy.scale.set(s, s * rand(0.6, 1.5), s);
    dummy.updateMatrix();
    tufts.setMatrixAt(placed, dummy.matrix);
    // The tufts are drawn green; each is toned a little differently so the lawn is not one flat colour.
    tuftColor.setHSL(rand(0.14, 0.3), rand(0.08, 0.24), rand(0.56, 0.8), THREE.SRGBColorSpace);
    tufts.setColorAt(placed, tuftColor.multiply(grassTint));
    placed++;
  }
  tufts.count = placed;
  tufts.receiveShadow = true;
  tufts.name = 'grass';
  group.add(tufts);

  const FLOWERS = 360;
  const flowers = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.022, 0), new THREE.MeshStandardMaterial({ roughness: 0.7 }), FLOWERS);
  const flowerColors = [0xf4f0e2, 0xe9c84a, 0xc9a7d8, 0xf4f0e2, 0xe9c84a];
  let flowerCount = 0;
  for (let tries = 0; flowerCount < FLOWERS && tries < FLOWERS * 8; tries++) {
    // Flowers come in drifts rather than evenly.
    const cx = rand(-23, 23), cz = rand(-31, 23);
    const colour = flowerColors[Math.floor(rand(0, flowerColors.length))]!;
    for (let k = 0; k < 7 && flowerCount < FLOWERS; k++) {
      const x = cx + rand(-1.4, 1.4), z = cz + rand(-1.4, 1.4);
      if (Math.abs(x) > 23.6 || z < -31.6 || z > 23.6 || pathDistance(x, z) < 1 || blockedForGrass(map, x, z) || keepClear(x, z)) continue;
      dummy.position.set(x, rand(0.16, 0.26), z);
      dummy.rotation.set(rand(0, 3), rand(0, 3), 0);
      dummy.scale.set(rand(0.8, 1.4), 0.5, rand(0.8, 1.4));
      dummy.updateMatrix();
      flowers.setMatrixAt(flowerCount, dummy.matrix);
      flowers.setColorAt(flowerCount, tuftColor.set(colour));
      flowerCount++;
    }
  }
  flowers.count = mood.flowers ? flowerCount : 0;
  flowers.name = 'flowers';
  group.add(flowers);

  // ------------------------------------------------------------- assemble
  const solidGroup = solid.build(mats);
  const sceneryGroup = scenery.build(mats);
  for (const mesh of sceneryGroup.children as THREE.Mesh[]) {
    // Far scenery does not need to throw shadows into the yard.
    if (/glass/.test(mesh.name)) mesh.castShadow = false;
  }
  group.add(solidGroup, sceneryGroup, wrapped.build(wraps));

  // The pieces that are only there for a match are built apart, so the practice yard can put them away.
  solid = new Batcher(12);
  for (const piece of matchOnly) dressPiece(piece);
  const matchGroup = solid.build(mats);
  matchGroup.name = 'match';
  matchGroup.visible = false;
  group.add(matchGroup);

  // Fire in the bowls.
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.15, 0.25), toneMapped: false });
  const flameCoreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.4, 0.9), toneMapped: false });
  const flames: THREE.Mesh[] = [];
  for (const at of flamePoints) {
    const outer = new THREE.Mesh(coneGeo(0.3, 0.9, 9), flameMat);
    const inner = new THREE.Mesh(coneGeo(0.17, 0.56, 8), flameCoreMat);
    outer.position.copy(at).y += 0.3;
    inner.position.copy(at).y += 0.18;
    flames.push(outer, inner);
    group.add(outer, inner);
  }

  // ------------------------------------------------------------ the sky
  const skyPicture = worldTexture(`sky/${realm.sky}.webp`, true);
  skyPicture.wrapT = THREE.ClampToEdgeWrapping;
  const sky = new THREE.Mesh(
    panoramaGeo(860, realm.skySun, SKY_LOWEST),
    new THREE.MeshBasicMaterial({ map: skyPicture, color: new THREE.Color().setScalar(realm.skyBright), side: THREE.DoubleSide, fog: false, depthWrite: false }),
  );
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  sky.name = 'sky';
  group.add(sky);

  // --------------------------------------------------------------- lights
  const sun = new THREE.DirectionalLight(mood.sunColor, mood.sunIntensity);
  sun.position.copy(SUN_DIR).multiplyScalar(90).add(V(0, 0, -4));
  sun.target.position.set(0, 0, -4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  const cam = sun.shadow.camera;
  cam.left = -44;
  cam.right = 44;
  cam.top = 46;
  cam.bottom = -46;
  cam.near = 10;
  cam.far = 190;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = 2.5;
  group.add(sun, sun.target);
  // Stands in for the sky's own light until its picture has arrived.
  const fill = new THREE.HemisphereLight(mood.skyLight, mood.groundLight, mood.skyLightIntensity);
  group.add(fill);
  // Painted things that still share the scene (targets, effects) are lit smoothly, to sit with the rest.
  paintGlobals.ambientInLight.value = mood.ambientInLight;
  paintGlobals.saturation.value = mood.paintSaturation;
  paintGlobals.banding.value = 0;
  paintGlobals.bandSoft.value = 1;
  paintGlobals.detail.value = mood.style.detail;
  paintGlobals.grain.value = mood.style.grain;
  paintGlobals.sunPeak.value = (sun.intensity * (sun.color.r + sun.color.g + sun.color.b)) / 3 / Math.PI;

  return {
    group,
    sun,
    flamePoints,
    update(time) {
      realGlobals.time.value = time;
      paintGlobals.time.value = time;
      for (let i = 0; i < flames.length; i++) {
        const f = flames[i]!;
        const k = 1 + Math.sin(time * 11 + i * 2.1) * 0.12 + Math.sin(time * 23 + i) * 0.07;
        f.scale.set(1 + Math.sin(time * 7 + i) * 0.08, k, 1 + Math.cos(time * 9 + i) * 0.08);
        f.rotation.y = time * 1.3 + i;
      }
    },
    thin(share) {
      tufts.count = Math.round(placed * Math.min(1, Math.max(0, share)));
    },
    setMatch(on) {
      matchGroup.visible = on;
    },
    dress(renderer, scene, lit) {
      // The sky lights the world: the whole panorama, with sunlit ground below it, becomes the light
      // that fills every shadow and shows in every polished surface.
      new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}assets/world/sky/${realm.sky}-light.webp`, (picture) => {
        picture.colorSpace = THREE.SRGBColorSpace;
        const around = new THREE.Scene();
        around.add(new THREE.Mesh(panoramaGeo(60, realm.skySun, 90), new THREE.MeshBasicMaterial({ map: picture, side: THREE.DoubleSide })));
        const below = new THREE.Mesh(new THREE.CircleGeometry(59, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.2, 0.12) }));
        below.position.y = -1.5;
        around.add(below);
        const generator = new THREE.PMREMGenerator(renderer);
        scene.environment = generator.fromScene(around, 0, 0.1, 200).texture;
        scene.environmentIntensity = realm.skyLight;
        generator.dispose();
        picture.dispose();
        fill.intensity = 0;
        lit?.(scene.environment, realm.skyLight);
      });
    },
  };
};
