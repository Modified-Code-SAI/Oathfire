// Dresses a map in paint, light and sky, in whichever mood is chosen. Every solid piece of the map
// is drawn from its collision shape, so what you see is what you bump into.
// Scenery outside the walls (houses, trees, the keep, hills) is decoration only.

import * as THREE from 'three';
import type { BoxPiece, CylinderPiece, MapDef } from '../../sim/map';
import { Batcher, type Shade, blobGeo, chunkyBox, coneGeo, cylinderGeo, flat, mountainGeo, roofGeo, setHandMade, trianglesGeo, wedgeGeo, wobble } from './geo';
import { DEFAULT_MOOD, type Mood } from './mood';
import { paintGlobals, paintMaterial, rng } from './paint';
import { Sky } from './sky';

/** Direction pointing toward the sun. Set from the mood when the world is built. */
export const SUN_DIR = new THREE.Vector3(-0.44, 0.72, 0.5).normalize();

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** Paved paths as x1, z1, x2, z2 and a half-width. A zero-length segment is a round pad. */
const PATHS: Array<[number, number, number, number, number]> = [
  [0, 19, 0, 19, 3.4],
  [0, 19, 0, 5.4, 1.9],
  [0, -4, 0, -4, 8.6],
  [0, -13, 0, -27.5, 1.6],
  [-8, -27.5, 8, -27.5, 1.7],
  [8, -4.5, 17, -5.6, 1.6],
  [-7, -6, -12, -13, 1.5],
  [-12, -13, -12, -23.5, 1.6],
  [-9, -2, -13.8, -2.3, 2.8],
];

const pathDistance = (x: number, z: number): number => {
  let best = Infinity;
  for (const [x1, z1, x2, z2, w] of PATHS) {
    const bx = x2 - x1, bz = z2 - z1;
    const len2 = bx * bx + bz * bz;
    const t = len2 > 1e-6 ? THREE.MathUtils.clamp(((x - x1) * bx + (z - z1) * bz) / len2, 0, 1) : 0;
    best = Math.min(best, Math.hypot(x - x1 - bx * t, z - z1 - bz * t) - w);
  }
  return best;
};

/** What the player's feet are on, for footstep sounds. */
export const surfaceUnderfoot = (x: number, y: number, z: number): 'grass' | 'stone' | 'wood' => {
  if (y > 2.6) return 'wood';
  if (y > 0.15 && Math.abs(x - 17) < 2.2 && z < -6 && z > -19.5) return 'wood';
  if (y > 0.15) return 'stone';
  return pathDistance(x, z) < 0.2 ? 'stone' : 'grass';
};

const STONE: Shade = { vary: 0.09, hueVary: 0.015, gradient: [0.84, 1.06] };
const WOOD: Shade = { vary: 0.1, hueVary: 0.012, gradient: [0.85, 1.05] };
const WOOD_DARK: Shade = { tint: 0x8f7f7a, vary: 0.08, gradient: [0.85, 1.05] };

export interface WorldVisuals {
  group: THREE.Group;
  sun: THREE.DirectionalLight;
  sky: Sky;
  /** Positions of decorative flames, for the effects layer to add sparks to. */
  flamePoints: THREE.Vector3[];
  update(time: number): void;
}

const YARD_SEED = 20261129;
/** How many dice Storybook Evolved has thrown by the time its walls and props are built. */
const DRAWS_BEFORE_SCENERY = 2760;

export const buildWorld = (map: MapDef, shadowMapSize: number, mood: Mood = DEFAULT_MOOD): WorldVisuals => {
  const group = new THREE.Group();
  group.name = 'world';
  SUN_DIR.set(...mood.sunDir).normalize();
  setHandMade(mood.style.handMade);
  // One stream of dice for the whole yard, counted so the scenery can be kept steady (see below).
  let stream = rng(YARD_SEED);
  let draws = 0;
  const random = (): number => {
    draws++;
    return stream();
  };
  const rand = (lo: number, hi: number): number => lo + (hi - lo) * random();

  // ----------------------------------------------------------- materials
  const mats: Record<string, THREE.Material> = {
    stone: paintMaterial({ paint: 'stone', scale: 0.21 }),
    wood: paintMaterial({ paint: 'wood', scale: 0.3 }),
    plaster: paintMaterial({ paint: 'plaster', scale: 0.16 }),
    roofRed: paintMaterial({ paint: 'roofRed', scale: 0.2, side: THREE.DoubleSide }),
    roofTeal: paintMaterial({ paint: 'roofTeal', scale: 0.2, side: THREE.DoubleSide }),
    hay: paintMaterial({ paint: 'hay', scale: 0.5 }),
    metal: paintMaterial({ paint: 'metal', scale: 0.4 }),
    foliage: paintMaterial({ paint: 'foliage', scale: 0.13, sway: 0.22, wobble: 0.35 }),
    foliageWarm: paintMaterial({ paint: 'foliageWarm', scale: 0.13, sway: 0.22, wobble: 0.35 }),
    hills: paintMaterial({ paint: 'foliage', scale: 0.02, wobble: 0.4 }),
    mountain: new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }),
    banner: paintMaterial({ paint: 'cloth', scale: 0.5, sway: 0.5, swayPivot: 4.3, side: THREE.DoubleSide }),
    bunting: paintMaterial({ paint: 'cloth', scale: 0.8, sway: 0.25, swayPivot: 6.5, side: THREE.DoubleSide }),
    decal: paintMaterial({ paint: 'stone', scale: 0.4 }),
    glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.05, 0.5), toneMapped: false, vertexColors: true }),
  };
  const tintPaint = (key: string, mat: THREE.Material | undefined): void => {
    const tint = mood.paint[key];
    if (tint !== undefined && mat) (mat as THREE.MeshToonMaterial).color.set(tint);
  };
  for (const key of Object.keys(mats)) tintPaint(key, mats[key]);
  mats.decal!.polygonOffset = true;
  mats.decal!.polygonOffsetFactor = -3;
  mats.decal!.polygonOffsetUnits = -3;

  const solid = new Batcher(11);
  const scenery = new Batcher(23);
  const flamePoints: THREE.Vector3[] = [];

  // --------------------------------------------------------------- ground
  const groundMat = paintMaterial({
    paint: 'grass',
    scale: 0.14,
    wobble: 0.1,
    vertexColors: false,
    ground: {
      paint: 'cobble',
      segments: PATHS.map(([x1, z1, x2, z2]) => new THREE.Vector4(x1, z1, x2, z2)),
      widths: PATHS.map((p) => p[4]),
    },
  });
  tintPaint('ground', groundMat);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(520, 520, 1, 1).rotateX(-Math.PI / 2), groundMat);
  ground.receiveShadow = true;
  ground.name = 'ground';
  group.add(ground);

  // ----------------------------------------------------- the solid pieces
  const local = (piece: BoxPiece, x: number, y: number, z: number): THREE.Vector3 =>
    V(x, y, z).applyQuaternion(new THREE.Quaternion(piece.rot.x, piece.rot.y, piece.rot.z, piece.rot.w)).add(V(piece.pos.x, piece.pos.y, piece.pos.z));
  const quat = (piece: BoxPiece): THREE.Quaternion => new THREE.Quaternion(piece.rot.x, piece.rot.y, piece.rot.z, piece.rot.w);

  const dressWall = (piece: BoxPiece): void => {
    const alongX = piece.half.x > piece.half.z;
    const length = 2 * (alongX ? piece.half.x : piece.half.z);
    const thickness = 2 * (alongX ? piece.half.z : piece.half.x);
    const height = 2 * piece.half.y;
    const courses = mood.style.courses;
    const courseH = height / courses;
    // Smaller blocks for more rows, so they keep their proportions.
    const blockScale = 5 / courses;
    const place = (t: number, y: number, w: number, h: number, depth: number, shade: Shade): void => {
      const geo = wobble(alongX ? chunkyBox(w, h, depth, 0.1) : chunkyBox(depth, h, w, 0.1), 0.022, Math.floor(rand(1, 9999)));
      solid.add('stone', geo, alongX ? V(piece.pos.x + t, y, piece.pos.z) : V(piece.pos.x, y, piece.pos.z + t), shade);
    };
    for (let c = 0; c < courses; c++) {
      let t = -length / 2;
      const y = c * courseH + courseH / 2;
      let first = true;
      while (t < length / 2 - 0.01) {
        let w = rand(1.45, 2.15) * blockScale;
        if (first && c % 2 === 1) w *= 0.5;
        first = false;
        if (t + w > length / 2 - 0.5) w = length / 2 - t;
        const lift = 0.8 + (c / (courses - 1)) * 0.2;
        place(t + w / 2, y, w - 0.03, courseH - 0.03, thickness + rand(-0.03, 0.07), { ...STONE, gradient: [lift, lift + 0.07] });
        t += w;
      }
    }
    // Battlements.
    const merlons = Math.floor(length / 2.3);
    for (let i = 0; i < merlons; i++) {
      const t = -length / 2 + (i + 0.5) * (length / merlons);
      place(t, height + 0.42, 1.15, 0.84, thickness * 0.72, { ...STONE, gradient: [1.02, 1.12] });
    }
  };

  const dressTower = (piece: CylinderPiece): void => {
    const { x, z } = piece.pos;
    const h = 8.8;
    solid.add('stone', wobble(cylinderGeo(piece.radius, piece.radius + 0.25, h, 16, 4), 0.05, 5), V(x, h / 2, z), { ...STONE, gradient: [0.78, 1.05] });
    solid.add('stone', wobble(cylinderGeo(piece.radius + 0.38, piece.radius + 0.1, 0.7, 16), 0.03, 6), V(x, h - 0.1, z), { ...STONE, gradient: [1, 1.1] });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      solid.add('stone', chunkyBox(0.9, 0.8, 0.5, 0.08), V(x + Math.cos(a) * (piece.radius + 0.15), h + 0.6, z + Math.sin(a) * (piece.radius + 0.15)), STONE, [0, -a + Math.PI / 2, 0]);
    }
    scenery.add('roofTeal', wobble(coneGeo(piece.radius + 0.2, 5.4, 14), 0.06, 8), V(x, h + 0.55 + 2.7, z), { vary: 0.06, gradient: [0.8, 1.12] });
    scenery.add('wood', cylinderGeo(0.06, 0.07, 3, 6), V(x, h + 6.8, z), WOOD_DARK);
    scenery.add('gold', blobGeo(0.16, 0, 0.05, 3), V(x, h + 8.35, z), {});
    // A pennant on the pole.
    const pennant = trianglesGeo([0, 0.45, 0, 0, -0.45, 0, 1.7, 0, 0]);
    scenery.add('bunting', pennant, V(x, h + 7.7, z), { tint: mood.banners[0] }, [0, rand(0, 6), 0]);
  };

  for (const piece of map.pieces) {
    if (piece.shape === 'cylinder') {
      const p = V(piece.pos.x, piece.pos.y, piece.pos.z);
      if (piece.style === 'tower') dressTower(piece);
      else if (piece.style === 'barrel') {
        const h = piece.halfHeight * 2;
        const profile = [0, 0.12, 0.3, 0.5, 0.7, 0.88, 1].map((t) => new THREE.Vector2(piece.radius * (0.84 + 0.16 * Math.sin(t * Math.PI)), (t - 0.5) * h));
        const body = flat(new THREE.LatheGeometry([new THREE.Vector2(0, -h / 2), ...profile, new THREE.Vector2(0, h / 2)], 12));
        body.computeVertexNormals();
        solid.add('wood', body, p, WOOD);
        for (const t of [-0.3, 0.3]) solid.add('metal', cylinderGeo(piece.radius * 0.99, piece.radius * 0.99, 0.08, 12), V(p.x, p.y + t * h, p.z), { tint: 0x8d93a8 });
      } else {
        const h = piece.halfHeight * 2;
        solid.add('wood', wobble(cylinderGeo(piece.radius * 0.92, piece.radius * 1.06, h, 8, 2), 0.02, 4), p, WOOD_DARK);
      }
      continue;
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
        solid.add('stone', wobble(chunkyBox(w, h - 0.16, d, 0.12, 2), 0.02, 2), V(p.x, (h - 0.16) / 2, p.z), { ...STONE, tint: 0xe2dcd6, gradient: [0.74, 1] });
        solid.add('stone', chunkyBox(w + 0.3, 0.18, d + 0.3, 0.06), V(p.x, h - 0.09, p.z), { tint: 0xfff6e6, gradient: [1.02, 1.1] });
        const top = h + 0.012;
        solid.add('decal', new THREE.RingGeometry(2.75, 3.1, 48).rotateX(-Math.PI / 2), V(p.x, top, p.z), { tint: 0xd9a55a });
        solid.add('decal', new THREE.RingGeometry(1.5, 1.62, 40).rotateX(-Math.PI / 2), V(p.x, top, p.z), { tint: 0xd9a55a });
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          solid.add('decal', new THREE.CircleGeometry(0.2, 4).rotateX(-Math.PI / 2), V(p.x + Math.cos(a) * 2.2, top, p.z + Math.sin(a) * 2.2), { tint: 0xc98a45 }, [0, -a, 0]);
        }
        break;
      }
      case 'step':
        solid.add('stone', wobble(chunkyBox(w, h, d, 0.06), 0.012, 3), p, { ...STONE, tint: 0xf2ece2 });
        break;
      case 'ramp': {
        const r = piece.ramp!;
        const from = V(r.from.x, r.from.y, r.from.z), to = V(r.to.x, r.to.y, r.to.z);
        if (piece.surface === 'stone') {
          solid.add('stone', wedgeGeo(from, to, r.width, 0), V(0, 0, 0), { tint: 0xe6dfd6, gradient: [0.8, 1.04] });
        } else {
          const slope = d;
          const planks = Math.round(slope / 0.62);
          const q = quat(piece);
          for (let i = 0; i < planks; i++) {
            const lz = -slope / 2 + (i + 0.5) * (slope / planks);
            solid.add('wood', wobble(chunkyBox(w - rand(0, 0.12), 0.13, slope / planks - 0.035, 0.03), 0.01, i + 1), local(piece, rand(-0.04, 0.04), piece.half.y - 0.065, lz), WOOD, q);
          }
          for (const lx of [-w / 2 + 0.3, w / 2 - 0.3]) {
            solid.add('wood', chunkyBox(0.24, 0.3, slope + 0.2, 0.04), local(piece, lx, piece.half.y - 0.28, 0), WOOD_DARK, q);
          }
        }
        break;
      }
      case 'deck': {
        const boards = Math.round(w);
        for (let i = 0; i < boards; i++) {
          const lx = -w / 2 + (i + 0.5) * (w / boards);
          solid.add('wood', wobble(chunkyBox(w / boards - 0.04, 0.15, d - rand(0, 0.15), 0.03), 0.012, i + 30), V(p.x + lx, p.y + piece.half.y - 0.075, p.z + rand(-0.05, 0.05)), WOOD);
        }
        for (const lz of [-d / 2 + 0.6, 0, d / 2 - 0.6]) {
          solid.add('wood', chunkyBox(w + 0.3, 0.3, 0.3, 0.05), V(p.x, p.y + piece.half.y - 0.3, p.z + lz), WOOD_DARK);
        }
        break;
      }
      case 'crate': {
        solid.add('wood', wobble(chunkyBox(w - 0.06, h - 0.06, d - 0.06, 0.04), 0.008, 7), p, { ...WOOD, tint: 0xf3e2c4 });
        const e = 0.14, o = w / 2 - e / 2;
        for (const [ax, ay, az] of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const) {
          for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) {
            const size: [number, number, number] = [ax ? w + 0.02 : e, ay ? h + 0.02 : e, az ? d + 0.02 : e];
            const off = ax ? V(0, s1 * o, s2 * o) : ay ? V(s1 * o, 0, s2 * o) : V(s1 * o, s2 * o, 0);
            solid.add('wood', chunkyBox(size[0], size[1], size[2], 0.03), off.add(p), WOOD_DARK);
          }
        }
        break;
      }
      case 'lowwall': {
        const blocks = Math.max(2, Math.round(w / 1.3));
        for (let i = 0; i < blocks; i++) {
          const lx = -w / 2 + (i + 0.5) * (w / blocks);
          solid.add('stone', wobble(chunkyBox(w / blocks - 0.03, h - 0.14, d, 0.1), 0.025, i + 50), V(p.x + lx, p.y - 0.07, p.z), STONE);
        }
        solid.add('stone', wobble(chunkyBox(w + 0.12, 0.16, d + 0.14, 0.06), 0.012, 60), V(p.x, p.y + piece.half.y - 0.08, p.z), { tint: 0xfff3e0 });
        break;
      }
      case 'pillar': {
        const blocks = 4;
        for (let i = 0; i < blocks; i++) {
          const bh = h / blocks;
          solid.add('stone', wobble(chunkyBox(w - rand(0, 0.1), bh - 0.03, d - rand(0, 0.1), 0.12), 0.025, i + 70), V(p.x, i * bh + bh / 2, p.z), { ...STONE, gradient: [0.8 + i * 0.06, 0.9 + i * 0.06] });
        }
        break;
      }
      case 'lintel': {
        solid.add('stone', wobble(chunkyBox(w, h, d, 0.12, 2), 0.025, 80), p, { ...STONE, tint: 0xf6efe4 });
        solid.add('stone', wobble(chunkyBox(1.0, h + 0.5, d + 0.16, 0.12), 0.02, 81), V(p.x, p.y + 0.12, p.z), { tint: 0xe8c9a0 });
        // Fire bowls on the ends.
        for (const sx of [-1, 1]) {
          const bx = p.x + sx * (w / 2 - 0.9);
          const by = p.y + h / 2;
          scenery.add('metal', cylinderGeo(0.55, 0.3, 0.4, 10), V(bx, by + 0.2, p.z), { tint: 0x6d6f86 });
          flamePoints.push(V(bx, by + 0.5, p.z));
        }
        break;
      }
      case 'haybale': {
        solid.add('hay', wobble(chunkyBox(w, h, d, 0.16, 2), 0.03, 90), p, { vary: 0.05, gradient: [0.82, 1.08] });
        for (const lx of [-w / 4, w / 4]) solid.add('wood', chunkyBox(0.07, h + 0.03, d + 0.03, 0.03), V(p.x + lx, p.y, p.z), { tint: 0x6b4a3a });
        break;
      }
      default:
        solid.add('stone', chunkyBox(w, h, d, 0.08), p, STONE, quat(piece));
    }
  }

  // Rails under the moving targets, and a ring to mark the spawn.
  for (const dummy of map.dummies) {
    if (!dummy.rail) continue;
    const a = V(dummy.pos.x, 0, dummy.pos.z), b = V(dummy.rail.to.x, 0, dummy.rail.to.z);
    const dir = b.clone().sub(a);
    const length = dir.length() + 1.6;
    const yaw = Math.atan2(dir.x, dir.z);
    const side = V(dir.z, 0, -dir.x).normalize().multiplyScalar(0.36);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    for (const s of [-1, 1]) solid.add('wood', chunkyBox(0.1, 0.07, length, 0.02), mid.clone().addScaledVector(side, s).setY(0.035), WOOD_DARK, [0, yaw, 0]);
    const ties = Math.floor(length / 1.1);
    for (let i = 0; i < ties; i++) {
      const t = (i + 0.5) / ties - 0.5;
      solid.add('wood', chunkyBox(1.0, 0.045, 0.2, 0.015), mid.clone().addScaledVector(dir.clone().normalize(), t * length).setY(0.022), WOOD, [0, yaw, 0]);
    }
  }
  const spawn = map.spawns[0]!;
  solid.add('decal', new THREE.RingGeometry(2.3, 2.6, 48).rotateX(-Math.PI / 2), V(spawn.pos.x, 0.012, spawn.pos.z), { tint: 0xd9a55a });

  // A look with finer stonework throws more dice for its walls, and that would reshuffle every tree and
  // house behind them. So once the yard itself is up, the dice are set to where Storybook Evolved leaves
  // them, and every look built on it keeps the scenery it was chosen with. Plain Storybook keeps its own.
  if (mood.style.courses !== 5) stream = rng((YARD_SEED + Math.imul(DRAWS_BEFORE_SCENERY, 0x6d2b79f5)) >>> 0);

  // ------------------------------------------------- banners and bunting
  const bannerGeo = (): THREE.BufferGeometry => {
    const geo = new THREE.PlaneGeometry(1.25, 2.6, 4, 8).translate(0, -1.3, 0);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      // Swallowtail: lift the middle of the bottom edge.
      if (pos.getY(i) < -2.55) pos.setY(i, pos.getY(i) + (1 - Math.abs(pos.getX(i)) / 0.625) * 0.55);
    }
    return geo;
  };
  const emblemGeo = trianglesGeo([
    // A flame-shaped teardrop over a diamond: the Oathfire mark.
    0, 0.42, 0, -0.2, 0.05, 0, 0.2, 0.05, 0,
    -0.2, 0.05, 0, 0, -0.2, 0, 0.2, 0.05, 0,
    0, -0.3, 0, -0.12, -0.44, 0, 0.12, -0.44, 0,
    -0.12, -0.44, 0, 0, -0.58, 0, 0.12, -0.44, 0,
  ]);
  const banner = (x: number, z: number, yaw: number, tint: number): void => {
    const rod = 4.3;
    const out = V(Math.sin(yaw), 0, Math.cos(yaw));
    const at = V(x, rod, z).addScaledVector(out, 0.14);
    scenery.add('wood', chunkyBox(1.6, 0.09, 0.09, 0.03), at, WOOD_DARK, [0, yaw, 0]);
    scenery.add('banner', bannerGeo(), at, { tint, gradient: [0.82, 1.05] }, [0, yaw, 0]);
    scenery.add('banner', new THREE.PlaneGeometry(1.25, 0.16), at.clone().addScaledVector(out, 0.012).setY(rod - 0.2), { tint: mood.trim }, [0, yaw, 0]);
    scenery.add('banner', emblemGeo, at.clone().addScaledVector(out, 0.014).setY(rod - 1.2), { tint: mood.trim }, [0, yaw, 0]);
  };
  const [ORANGE, TEAL] = mood.banners;
  const bannerSpots: Array<[number, number, number, number]> = [
    [-16, -31.95, 0, ORANGE], [-5, -31.95, 0, TEAL], [5.5, -31.95, 0, ORANGE],
    [-13, 23.95, Math.PI, TEAL], [13, 23.95, Math.PI, ORANGE],
    [23.95, 15, -Math.PI / 2, ORANGE], [23.95, 5, -Math.PI / 2, TEAL],
    [-23.95, 15, Math.PI / 2, TEAL], [-23.95, 3, Math.PI / 2, ORANGE], [-23.95, -24, Math.PI / 2, TEAL],
  ];
  for (const [x, z, yaw, tint] of bannerSpots) banner(x, z, yaw, tint);

  const BUNTING_COLORS = mood.bunting;
  const bunting = (a: THREE.Vector3, b: THREE.Vector3, sag: number): void => {
    const count = Math.floor(a.distanceTo(b) / 0.8);
    const dir = b.clone().sub(a).normalize();
    const yaw = Math.atan2(dir.x, dir.z) - Math.PI / 2;
    for (let i = 1; i < count; i++) {
      const t = i / count;
      const at = a.clone().lerp(b, t);
      at.y -= sag * 4 * t * (1 - t);
      const flag = trianglesGeo([-0.3, 0, 0, 0.3, 0, 0, 0, -0.62, 0]);
      scenery.add('bunting', flag, at, { tint: BUNTING_COLORS[i % BUNTING_COLORS.length]! }, [0, yaw, 0]);
    }
  };
  if (BUNTING_COLORS.length > 0) {
    bunting(V(-24.7, 9.2, -32.7), V(24.7, 9.2, 24.7), 3.2);
    bunting(V(24.7, 9.2, -32.7), V(-24.7, 9.2, 24.7), 3.2);
  }

  // ---------------------------------------------------- beyond the walls
  const house = (x: number, z: number, yaw: number, w: number, d: number, wallH: number, roofH: number, roof: 'roofRed' | 'roofTeal'): void => {
    const origin = V(x, 0, z);
    const at = (lx: number, ly: number, lz: number): THREE.Vector3 => V(lx, ly, lz).applyAxisAngle(V(0, 1, 0), yaw).add(origin);
    const rot: [number, number, number] = [0, yaw, 0];
    scenery.add('stone', wobble(chunkyBox(w + 0.4, 1.1, d + 0.4, 0.14), 0.04, 100), at(0, 0.55, 0), STONE, rot);
    scenery.add('plaster', wobble(chunkyBox(w, wallH, d, 0.14, 2), 0.05, 101), at(0, 1.1 + wallH / 2, 0), { vary: 0.04, hueVary: 0.01, gradient: [0.86, 1.04] }, rot);
    const top = 1.1 + wallH;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      scenery.add('wood', chunkyBox(0.32, wallH + 0.1, 0.32, 0.05), at(sx * (w / 2 - 0.1), 1.1 + wallH / 2, sz * (d / 2 - 0.1)), WOOD_DARK, rot);
    }
    for (const sz of [-1, 1]) {
      for (const y of [1.25, 1.1 + wallH * 0.55, top - 0.12]) scenery.add('wood', chunkyBox(w + 0.12, 0.26, 0.2, 0.04), at(0, y, sz * (d / 2 + 0.02)), WOOD_DARK, rot);
      // Windows glow on the long faces.
      for (const lx of [-w / 4, w / 4]) {
        scenery.add('glow', new THREE.PlaneGeometry(0.85, 1.05), at(lx, 1.1 + wallH * 0.3, sz * (d / 2 + 0.03)), {}, [0, yaw + (sz > 0 ? 0 : Math.PI), 0]);
        scenery.add('wood', chunkyBox(1.05, 0.14, 0.12, 0.03), at(lx, 1.1 + wallH * 0.3 - 0.6, sz * (d / 2 + 0.06)), WOOD_DARK, rot);
        scenery.add('wood', chunkyBox(0.1, 1.1, 0.1, 0.03), at(lx, 1.1 + wallH * 0.3, sz * (d / 2 + 0.06)), WOOD_DARK, rot);
      }
    }
    for (const sx of [-1, 1]) {
      for (const y of [1.25, 1.1 + wallH * 0.55, top - 0.12]) scenery.add('wood', chunkyBox(0.2, 0.26, d + 0.12, 0.04), at(sx * (w / 2 + 0.02), y, 0), WOOD_DARK, rot);
      scenery.add('glow', new THREE.PlaneGeometry(0.85, 1.05), at(sx * (w / 2 + 0.03), 1.1 + wallH * 0.3, 0), {}, [0, yaw + (sx > 0 ? Math.PI / 2 : -Math.PI / 2), 0]);
      scenery.add('wood', chunkyBox(0.1, 1.1, 0.1, 0.03), at(sx * (w / 2 + 0.06), 1.1 + wallH * 0.3, 0), WOOD_DARK, rot);
    }
    scenery.add('plaster', roofGeo(w, roofH * (w / (w + 1.4)), d - 0.05, 0), at(0, top, 0), { tint: 0xfff2dd, gradient: [0.9, 1.05] }, rot);
    scenery.add(roof, wobble(roofGeo(w + 1.4, roofH, d + 1.5, roofH * 0.09, false), 0.06, 103), at(0, top - 0.15, 0), { vary: 0.07, hueVary: 0.012, gradient: [0.8, 1.14] }, rot);
    scenery.add('stone', wobble(chunkyBox(0.8, roofH * 0.75, 0.8, 0.1), 0.04, 104), at(w * 0.22, top + roofH * 0.55, d * 0.2), STONE, rot);
  };
  const houses: Array<[number, number, number, number, number, number, number, 'roofRed' | 'roofTeal']> = [
    [-34, 15, 0.12, 7, 9, 5.6, 5.4, 'roofRed'], [-36, 1, -0.08, 8, 8, 6.8, 6.2, 'roofTeal'], [-34, -14, 0.06, 7, 9.5, 5.2, 5.8, 'roofRed'], [-37, -29, 0.2, 8, 8, 6.2, 5.4, 'roofTeal'],
    [34, 13, -0.1, 7.5, 9, 6.2, 5.6, 'roofTeal'], [36, -2, 0.07, 8, 8.5, 5.4, 6, 'roofRed'], [34, -17, -0.05, 7, 9, 6.6, 5.6, 'roofRed'], [37, -31, -0.18, 8, 8, 5.6, 5.8, 'roofTeal'],
    [-15, 35, 1.5, 7.5, 9, 6, 5.6, 'roofRed'], [2, 37, 1.62, 8, 9, 7, 6.4, 'roofTeal'], [17, 35, 1.52, 7, 9, 5.6, 5.4, 'roofRed'],
    [-19, -44, 1.48, 8, 9, 6.4, 6, 'roofRed'], [24, -45, 1.66, 7.5, 9, 5.8, 5.6, 'roofTeal'],
  ];
  for (const h of houses) house(...h);

  // The keep: the landmark you face from the spawn.
  const keep = (x: number, z: number, radius: number, height: number, roofH: number): void => {
    scenery.add('stone', wobble(cylinderGeo(radius, radius * 1.1, height, 18, 5), 0.12, 200), V(x, height / 2, z), { ...STONE, gradient: [0.7, 1.05] });
    scenery.add('stone', wobble(cylinderGeo(radius * 1.16, radius * 1.02, 1.6, 18), 0.08, 201), V(x, height - 0.4, z), { tint: 0xfff4e2 });
    scenery.add('roofTeal', wobble(coneGeo(radius * 1.28, roofH, 18), 0.12, 202), V(x, height + 0.4 + roofH / 2, z), { vary: 0.05, gradient: [0.74, 1.15] });
    scenery.add('gold', blobGeo(radius * 0.09, 0, 0.05, 5), V(x, height + roofH + 0.6, z), {});
    for (let i = 0; i < 5; i++) {
      const a = -1.2 + i * 0.6;
      scenery.add('glow', new THREE.PlaneGeometry(0.7, 1.6), V(x + Math.sin(a) * (radius * 1.04), height * (0.45 + 0.1 * (i % 2)), z + Math.cos(a) * (radius * 1.04)), {}, [0, a, 0]);
    }
  };
  keep(3, -84, 7.5, 27, 13);
  keep(-13, -76, 4, 18, 8);
  keep(19, -80, 4.4, 21, 9);
  scenery.add('stone', wobble(chunkyBox(40, 11, 4, 0.3, 2), 0.15, 210), V(3, 5.5, -76), { ...STONE, gradient: [0.72, 1.02] });

  const tree = (x: number, z: number, s: number, warm: boolean): void => {
    const trunkH = 4.2 * s;
    const lean = rand(-0.12, 0.12);
    scenery.add('wood', wobble(cylinderGeo(0.32 * s, 0.56 * s, trunkH, 8, 3), 0.06 * s, 300), V(x, trunkH / 2, z), { tint: 0x9a8478, gradient: [0.8, 1.02] }, [lean, rand(0, 6), lean]);
    const key = warm ? 'foliageWarm' : 'foliage';
    const blobs = 5 + Math.floor(rand(0, 3));
    for (let i = 0; i < blobs; i++) {
      const a = rand(0, Math.PI * 2);
      const r = i === 0 ? 0 : rand(1.2, 2.3) * s;
      const size = (i === 0 ? 2.9 : rand(1.7, 2.5)) * s;
      scenery.add(key, blobGeo(size, 1, 0.14, 310 + i), V(x + Math.cos(a) * r, trunkH + rand(0.3, 2.2) * s + (i === 0 ? 1.2 * s : 0), z + Math.sin(a) * r), { vary: 0.08, hueVary: 0.02, gradient: [0.66, 1.2] }, undefined, [1, rand(0.78, 0.95), 1]);
    }
  };
  const treeSpots: Array<[number, number]> = [
    [-29, 25], [-31, 8], [-30, -7], [-30, -22], [-29, -37], [-42, 22], [-44, -6], [-45, -20],
    [29, 24], [31, 5], [30, -10], [30, -25], [29, -38], [43, 20], [44, -9], [45, -24],
    [-8, 30], [9, 31], [-24, 31], [25, 31], [-10, -40], [10, -41], [-30, -52], [32, -54], [0, 46], [-18, 47], [20, 46],
  ];
  for (const [x, z] of treeSpots) tree(x + rand(-1.5, 1.5), z + rand(-1.5, 1.5), rand(0.95, 1.5), random() < 0.26);

  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + rand(-0.15, 0.15);
    const r = rand(120, 175);
    const size = rand(42, 70);
    scenery.add('hills', blobGeo(size, 2, 0.08, 400 + i), V(Math.cos(a) * r, -size * 0.1, Math.sin(a) * r - 10), { tint: 0xc9e8c6, vary: 0.06, gradient: [0.8, 1.15] }, undefined, [1, rand(0.32, 0.48), 1]);
  }
  const haze = new THREE.Color(mood.mountains.haze), rockTone = new THREE.Color(mood.mountains.rock), snowTone = new THREE.Color(mood.mountains.snow);
  for (let i = 0; i < 13; i++) {
    const a = Math.PI + (i / 12 - 0.5) * 3.4 + rand(-0.08, 0.08); // A wide arc, tallest to the north.
    const north = 1 - Math.abs(i / 12 - 0.5) * 1.3;
    const r = rand(330, 420);
    const radius = rand(80, 130), height = rand(70, 110) + north * 70;
    scenery.add('mountain', mountainGeo(radius, height, 500 + i, SUN_DIR, haze, rockTone, snowTone), V(Math.sin(a) * r, -4, Math.cos(a) * r), {}, [0, rand(0, 6), 0]);
  }

  // -------------------------------------------------------- grass, flowers
  const tuftGeo = (() => {
    const pts: number[] = [];
    const cols: number[] = [];
    const r = rng(77);
    // Finer grass has narrower, slightly shorter blades, and more of them to cover the same ground.
    const blade = mood.style.blade;
    const blades = blade < 0.8 ? 8 : 5;
    for (let b = 0; b < blades; b++) {
      const a = r() * Math.PI * 2;
      const lean = 0.12 + r() * 0.2;
      const hgt = (0.26 + r() * 0.26) * (0.75 + 0.25 * blade);
      const half = (0.05 + r() * 0.025) * blade;
      const bx = Math.cos(a) * 0.08 * r(), bz = Math.sin(a) * 0.08 * r();
      const sx = Math.cos(a + 1.57) * half, sz = Math.sin(a + 1.57) * half;
      const mx = bx + Math.cos(a) * lean * 0.4, mz = bz + Math.sin(a) * lean * 0.4;
      const tx = bx + Math.cos(a) * lean, tz = bz + Math.sin(a) * lean;
      const push = (x: number, y: number, z: number, c: number): void => {
        pts.push(x, y, z);
        cols.push(c, c, c);
      };
      push(bx - sx, 0, bz - sz, 0.62); push(bx + sx, 0, bz + sz, 0.62); push(mx + sx * 0.7, hgt * 0.55, mz + sz * 0.7, 1);
      push(bx - sx, 0, bz - sz, 0.62); push(mx + sx * 0.7, hgt * 0.55, mz + sz * 0.7, 1); push(mx - sx * 0.7, hgt * 0.55, mz - sz * 0.7, 1);
      push(mx - sx * 0.7, hgt * 0.55, mz - sz * 0.7, 1); push(mx + sx * 0.7, hgt * 0.55, mz + sz * 0.7, 1); push(tx, hgt, tz, 1.3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    // Blades are lit like the ground beneath them, so they blend into it.
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pts.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    return geo;
  })();
  const grassMat = paintMaterial({ paint: 'grass', scale: 0.14, wobble: 0.1, sway: 1.6, side: THREE.DoubleSide });
  tintPaint('grass', grassMat);
  const TUFTS = 11000;
  const tufts = new THREE.InstancedMesh(tuftGeo, grassMat, TUFTS);
  const dummy = new THREE.Object3D();
  const tuftColor = new THREE.Color();
  let placed = 0;
  for (let tries = 0; placed < TUFTS && tries < TUFTS * 6; tries++) {
    const x = rand(-23.6, 23.6), z = rand(-31.6, 23.6);
    if (pathDistance(x, z) < 0.9) continue;
    if (blockedForGrass(map, x, z)) continue;
    dummy.position.set(x, 0, z);
    dummy.rotation.set(0, rand(0, Math.PI * 2), 0);
    const s = rand(0.55, 1.05);
    dummy.scale.set(s, s * rand(0.7, 1.25), s);
    dummy.updateMatrix();
    tufts.setMatrixAt(placed, dummy.matrix);
    tuftColor.setHSL(rand(0.15, 0.3), rand(0.25, 0.5), rand(0.7, 0.86));
    tufts.setColorAt(placed, tuftColor.multiplyScalar(1.3));
    placed++;
  }
  tufts.count = placed;
  tufts.receiveShadow = true;
  tufts.name = 'grass';
  group.add(tufts);

  const flowerMat = new THREE.MeshBasicMaterial({ toneMapped: false });
  const FLOWERS = 420;
  const flowers = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.055, 0), flowerMat, FLOWERS);
  const flowerColors = [0xfff6dc, 0xffd24a, 0xff8fb0, 0x9fd2ff, 0xffb347];
  let flowerCount = 0;
  for (let tries = 0; flowerCount < FLOWERS && tries < FLOWERS * 8; tries++) {
    // Flowers come in drifts rather than evenly.
    const cx = rand(-23, 23), cz = rand(-31, 23);
    const tint = flowerColors[Math.floor(rand(0, flowerColors.length))]!;
    for (let k = 0; k < 7 && flowerCount < FLOWERS; k++) {
      const x = cx + rand(-1.4, 1.4), z = cz + rand(-1.4, 1.4);
      if (Math.abs(x) > 23.6 || z < -31.6 || z > 23.6 || pathDistance(x, z) < 1 || blockedForGrass(map, x, z)) continue;
      dummy.position.set(x, rand(0.2, 0.36), z);
      dummy.rotation.set(rand(0, 3), rand(0, 3), 0);
      dummy.scale.setScalar(rand(0.8, 1.5));
      dummy.updateMatrix();
      flowers.setMatrixAt(flowerCount, dummy.matrix);
      flowers.setColorAt(flowerCount, tuftColor.set(tint).multiplyScalar(0.95));
      flowerCount++;
    }
  }
  flowers.count = mood.flowers ? flowerCount : 0;
  flowers.name = 'flowers';
  group.add(flowers);

  // ------------------------------------------------------------- assemble
  mats.gold = paintMaterial({ paint: 'gold', scale: 0.6 });
  tintPaint('gold', mats.gold);
  const solidGroup = solid.build(mats);
  const sceneryGroup = scenery.build(mats);
  for (const mesh of sceneryGroup.children as THREE.Mesh[]) {
    // Far scenery and cloth do not need to throw shadows into the yard.
    if (/hills|mountain|glow/.test(mesh.name)) mesh.castShadow = false;
    if (/hills|mountain/.test(mesh.name)) mesh.receiveShadow = false;
  }
  group.add(solidGroup, sceneryGroup);

  // Fire in the bowls: three stacked flame shapes that flicker.
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.15, 0.25), toneMapped: false });
  const flameCoreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.4, 0.9), toneMapped: false });
  const flames: THREE.Mesh[] = [];
  for (const at of flamePoints) {
    const outer = new THREE.Mesh(wobble(coneGeo(0.36, 1.0, 7), 0.04, 9), flameMat);
    const inner = new THREE.Mesh(coneGeo(0.2, 0.62, 6), flameCoreMat);
    outer.position.copy(at).y += 0.35;
    inner.position.copy(at).y += 0.2;
    flames.push(outer, inner);
    group.add(outer, inner);
  }

  // --------------------------------------------------------------- lights
  const sun = new THREE.DirectionalLight(mood.sunColor, mood.sunIntensity);
  paintGlobals.ambientInLight.value = mood.ambientInLight;
  paintGlobals.saturation.value = mood.paintSaturation;
  paintGlobals.banding.value = mood.style.banding;
  paintGlobals.bandSoft.value = mood.style.bandSoft;
  paintGlobals.detail.value = mood.style.detail;
  paintGlobals.grain.value = mood.style.grain;
  paintGlobals.sunPeak.value = (sun.intensity * (sun.color.r + sun.color.g + sun.color.b)) / 3 / Math.PI;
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
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.05;
  sun.shadow.radius = 2.5;
  group.add(sun, sun.target);
  // Sky light is what colours the shadows: cool and blue from above, warm bounce from below.
  const hemi = new THREE.HemisphereLight(mood.skyLight, mood.groundLight, mood.skyLightIntensity);
  group.add(hemi);

  const sky = new Sky(SUN_DIR, mood.sky);
  group.add(sky.mesh);

  return {
    group,
    sun,
    sky,
    flamePoints,
    update(time) {
      paintGlobals.time.value = time;
      sky.update(time);
      for (let i = 0; i < flames.length; i++) {
        const f = flames[i]!;
        const k = 1 + Math.sin(time * 11 + i * 2.1) * 0.12 + Math.sin(time * 23 + i) * 0.07;
        f.scale.set(1 + Math.sin(time * 7 + i) * 0.08, k, 1 + Math.cos(time * 9 + i) * 0.08);
        f.rotation.y = time * 1.3 + i;
      }
    },
  };
};

/** True where a solid piece covers the ground, so no grass grows through it. */
const blockedForGrass = (map: MapDef, x: number, z: number): boolean => {
  for (const piece of map.pieces) {
    if (piece.style === 'ground' || piece.style === 'barrier') continue;
    if (piece.shape === 'cylinder') {
      if (piece.pos.y - piece.halfHeight < 0.3 && Math.hypot(x - piece.pos.x, z - piece.pos.z) < piece.radius + 0.25) return true;
      continue;
    }
    if (piece.ramp) {
      const r = piece.ramp;
      const minX = Math.min(r.from.x, r.to.x) - r.width / 2 - 0.2, maxX = Math.max(r.from.x, r.to.x) + r.width / 2 + 0.2;
      const minZ = Math.min(r.from.z, r.to.z) - (r.from.x === r.to.x ? 0.2 : r.width / 2), maxZ = Math.max(r.from.z, r.to.z) + (r.from.x === r.to.x ? 0.2 : r.width / 2);
      // Only the low end of a ramp touches the grass; under the high end grass is fine.
      if (x > minX && x < maxX && z > minZ && z < maxZ) return true;
      continue;
    }
    if (piece.pos.y - piece.half.y > 0.3) continue;
    if (Math.abs(x - piece.pos.x) < piece.half.x + 0.2 && Math.abs(z - piece.pos.z) < piece.half.z + 0.2) return true;
  }
  return false;
};
