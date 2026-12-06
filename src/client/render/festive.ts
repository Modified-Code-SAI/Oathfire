// The Winter festival's decorations: strings of paper lanterns under the eaves of every house, a wreath on each
// house's gable end, and evergreen garlands round the tops of the temple's columns. They are gathered while the
// world is built, as the chimneys and tree crowns are, and drawn in a few meshes that show only while the festival
// does (see snow.ts for its snow).
//
// The lanterns glow by themselves, warm amber, red and gold, as paper with a candle in it does at dusk; they are
// lit by nothing and cast no shadow. Each hangs a little below its string, which sags between the eaves' ends.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Lantern colours, in linear light, above 1 so that they glow against the golden evening. */
export const LANTERN_COLOURS: ReadonlyArray<readonly [number, number, number]> = [
  [2.2, 1.05, 0.32],
  [2.0, 0.42, 0.22],
  [2.3, 1.55, 0.5],
];
/** How far apart lanterns hang along a string, in metres, and how far below it. */
export const LANTERN_GAP = 0.95;
const LANTERN_DROP = 0.16;
/** How far a string sags at its middle, for each metre of its length. */
const SAG = 0.045;

export interface Festive {
  /** Hangs a string of lanterns from `from` to `to`. */
  string(from: THREE.Vector3, to: THREE.Vector3): void;
  /** Hangs a wreath of radius `r` at `at`, its face turned to `facing` (radians about the up axis, 0 facing +z). */
  wreath(at: THREE.Vector3, facing: number, r?: number): void;
  /** Winds a garland round a column of radius `r`, its middle at `at`. */
  garland(at: THREE.Vector3, r: number): void;
  /** The decorations gathered so far, in one group, or null if there are none. */
  build(): THREE.Group | null;
}

/** A round paper lantern, a little taller than wide, with a dark cap and foot. */
const lanternShape = (): THREE.BufferGeometry => {
  const r = 0.13, h = 0.3;
  const profile = [0, 0.08, 0.25, 0.5, 0.75, 0.92, 1].map((t) => new THREE.Vector2(r * (0.62 + 0.38 * Math.sin(t * Math.PI)), (0.5 - t) * h));
  return new THREE.LatheGeometry(profile, 10);
};

export const makeFestive = (): Festive => {
  const lanterns: THREE.Vector3[] = [];
  const ropes: THREE.BufferGeometry[] = [];
  const wreaths: THREE.Matrix4[] = [];
  const garlands: THREE.Matrix4[] = [];
  const bows: THREE.Matrix4[] = [];
  const along = new THREE.Vector3();
  return {
    string(from, to) {
      const length = from.distanceTo(to);
      if (length < 1) return;
      const sag = SAG * length;
      const at = (t: number): THREE.Vector3 => along.copy(from).lerp(to, t).setY(from.y + (to.y - from.y) * t - sag * 4 * t * (1 - t)).clone();
      const points: THREE.Vector3[] = [];
      for (let i = 0; i <= 12; i++) points.push(at(i / 12));
      ropes.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 16, 0.012, 4, false));
      const count = Math.max(1, Math.floor(length / LANTERN_GAP));
      for (let i = 0; i < count; i++) {
        const p = at((i + 0.5) / count);
        p.y -= LANTERN_DROP + 0.15;
        lanterns.push(p);
      }
    },
    wreath(at, facing, r = 0.36) {
      const m = new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), facing), new THREE.Vector3(r, r, r));
      wreaths.push(m);
      // A red bow at the bottom.
      const bow = new THREE.Vector3(0, -r * 0.95, 0.06).applyAxisAngle(new THREE.Vector3(0, 1, 0), facing).add(at);
      bows.push(new THREE.Matrix4().compose(bow, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), facing), new THREE.Vector3(1, 1, 1)));
    },
    garland(at, r) {
      garlands.push(new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2), new THREE.Vector3(r + 0.06, r + 0.06, 1)));
    },
    build() {
      if (!lanterns.length && !wreaths.length && !garlands.length) return null;
      const group = new THREE.Group();
      group.name = 'festive';
      if (lanterns.length) {
        const mesh = new THREE.InstancedMesh(lanternShape(), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true }), lanterns.length);
        const m = new THREE.Matrix4();
        const colour = new THREE.Color();
        lanterns.forEach((p, i) => {
          mesh.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z));
          const [r, g, b] = LANTERN_COLOURS[i % LANTERN_COLOURS.length]!;
          mesh.setColorAt(i, colour.setRGB(r, g, b));
        });
        mesh.name = 'lanterns';
        group.add(mesh);
      }
      if (ropes.length) {
        const rope = new THREE.Mesh(mergeGeometries(ropes), new THREE.MeshStandardMaterial({ color: 0x2a2019, roughness: 0.9 }));
        rope.name = 'lantern strings';
        for (const g of ropes) g.dispose();
        group.add(rope);
      }
      const green = new THREE.MeshStandardMaterial({ color: 0x1f4a26, roughness: 0.85 });
      if (wreaths.length) {
        // A ring of evergreen with a few red berries' worth of colour in its bow.
        const ring = new THREE.InstancedMesh(new THREE.TorusGeometry(1, 0.26, 7, 18), green, wreaths.length);
        wreaths.forEach((m, i) => ring.setMatrixAt(i, m));
        ring.name = 'wreaths';
        const bow = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.12, 0.06), new THREE.MeshStandardMaterial({ color: 0x9c1410, roughness: 0.6 }), bows.length);
        bows.forEach((m, i) => bow.setMatrixAt(i, m));
        bow.name = 'bows';
        group.add(ring, bow);
      }
      if (garlands.length) {
        const ring = new THREE.InstancedMesh(new THREE.TorusGeometry(1, 0.1, 6, 24), green, garlands.length);
        garlands.forEach((m, i) => ring.setMatrixAt(i, m));
        ring.name = 'garlands';
        group.add(ring);
      }
      group.traverse((o) => {
        o.castShadow = false;
        o.receiveShadow = false;
      });
      group.visible = false;
      return group;
    },
  };
};
