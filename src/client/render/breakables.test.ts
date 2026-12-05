// The pots, crates and kegs about the maps (breakables.ts): where they stand on every map, and how they burst,
// fly, settle, go and come back.

import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { MATCH_MAPS } from '../../sim/maps/index';
import { YARD } from '../../sim/maps/yard';
import { MapCollision, initPhysics } from '../../sim/physics';
import type { Projectile, SimEvent, Unit } from '../../sim/types';
import type { V3 } from '../../sim/vec';
import type { WorldView } from '../world';
import { BREAKS, BREAK_SHAPE, type BreakHooks, type BreakMat, type BreakSpot, Breakables, openBy, placeBreakables } from './breakables';

const DOWN = { x: 0, y: -1, z: 0 };

describe('where the breakables stand', () => {
  beforeAll(async () => {
    await initPhysics();
  });

  for (const map of [YARD, ...Object.values(MATCH_MAPS)]) {
    it(`on ${map.name}: by the crates, hay, stalls and wells, on level floor, clear of everything`, () => {
      const solid = new MapCollision(map);
      const floorAt = (x: number, z: number, near: number): number | null => {
        const hit = solid.raycast({ x, y: near + 0.5, z }, DOWN, 1.2);
        return hit && hit.distance > 0.01 ? near + 0.5 - hit.distance : null;
      };
      const open = openBy((from, dir, max) => solid.raycast(from, dir, max));
      const spots = placeBreakables(map, floorAt, open);
      expect(spots.length).toBeGreaterThanOrEqual(map === YARD ? 4 : 20);
      expect(spots.length).toBeLessThanOrEqual(BREAKS.most);
      // The same every time, for every player.
      expect(placeBreakables(map, floorAt, open)).toEqual(spots);
      if (map !== YARD) expect(new Set(spots.map((s) => s.kind)).size).toBeGreaterThanOrEqual(2);
      for (const s of spots) {
        const { r, h } = BREAK_SHAPE[s.kind];
        // Not inside anything: looking down from its middle, the floor is right under its feet.
        const down = solid.raycast({ x: s.x, y: s.y + (h * s.size) / 2, z: s.z }, DOWN, h * s.size);
        expect(down, `${s.kind} at ${s.x.toFixed(1)}, ${s.z.toFixed(1)}`).not.toBeNull();
        expect(Math.abs(down!.distance - (h * s.size) / 2)).toBeLessThan(0.06);
        // Nothing solid within its reach, all the way round.
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          const side = solid.raycast({ x: s.x, y: s.y + (h * s.size) / 2, z: s.z }, { x: Math.cos(a), y: 0, z: Math.sin(a) }, r * s.size);
          expect(side, `${s.kind} at ${s.x.toFixed(1)}, ${s.z.toFixed(1)} toward ${k}`).toBeNull();
        }
        for (const sp of map.spawns) expect(Math.hypot(s.x - sp.pos.x, s.z - sp.pos.z)).toBeGreaterThanOrEqual(BREAKS.clearOfSpawns);
      }
      // No two in each other.
      for (const [i, a] of spots.entries()) {
        for (const b of spots.slice(i + 1)) {
          if (a.on !== undefined || b.on !== undefined) continue;
          expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(BREAK_SHAPE[a.kind].r * a.size + BREAK_SHAPE[b.kind].r * b.size);
        }
      }
    });
  }
});

// ------------------------------------------------------------------------------------------ bursting

/** A world of flat ground at height 0 and nothing else. */
const hooks = (heard: string[] = []): BreakHooks => ({
  ray: (from: V3, dir: V3, max: number) => {
    if (dir.y >= 0) return null;
    const t = from.y / -dir.y;
    return t <= max ? { distance: Math.max(0, t), normal: { x: 0, y: 1, z: 0 } } : null;
  },
  sound: (kind) => heard.push(kind),
  dust: () => {},
});

const plain = (): Record<BreakMat, THREE.Material> => {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true });
  return { clay: m, plank: m, post: m, iron: m };
};

let id = 1;
const unit = (o: Partial<Unit> = {}): Unit =>
  ({ id: id++, kind: 'hero', pos: { x: 0, y: 0, z: 0 }, prevPos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, radius: 0.4, height: 1.8, alive: true, ...o }) as Unit;

const world = (units: Unit[] = [], projectiles: Projectile[] = []): WorldView =>
  ({
    units,
    projectiles,
    unit: (i: number) => units.find((u) => u.id === i),
    aim: (u: Unit) => ({ x: Math.sin(u.yaw), y: 0, z: Math.cos(u.yaw) }),
  }) as unknown as WorldView;

const FAR_EYE = new THREE.Vector3(0, 2, 60);
const NEAR_EYE = new THREE.Vector3(0, 2, 3);

const spot = (o: Partial<BreakSpot> = {}): BreakSpot => ({ kind: 'pot', x: 0, y: 0, z: 0, yaw: 0, size: 1, ...o });

/** Runs `seconds` of frames at sixty a second. */
const run = (b: Breakables, seconds: number, w: WorldView, eye = FAR_EYE): void => {
  for (let t = 0; t < seconds; t += 1 / 60) b.update(1 / 60, w, eye, 1, null);
};

describe('the breakables', () => {
  it('burst when a hero runs into one, in a spray that flies, lands, lies and goes', () => {
    const heard: string[] = [];
    const b = new Breakables([spot({ x: 3 })], hooks(heard), plain());
    const runner = unit({ id: 1, pos: { x: 2.7, y: 0, z: 0 }, vel: { x: 6, y: 0, z: 0 } });
    b.update(1 / 60, world([runner]), FAR_EYE, 1, null);
    expect(b.whole).toBe(0);
    expect(heard).toEqual(['pot']);
    expect(b.flying).toBeGreaterThan(8);
    // Thrown on the way the runner went.
    run(b, 1.5, world());
    expect(b.flying).toBeGreaterThan(0);
    // Gone once they have lain long enough.
    run(b, BREAKS.linger + BREAKS.fade + 1, world());
    expect(b.flying).toBe(0);
  });

  it('come back after a while, only with nobody near and the eye far off', () => {
    const b = new Breakables([spot()], hooks(), plain());
    b.blast({ x: 0, y: 0.3, z: 0 }, 1, 5, false);
    expect(b.whole).toBe(0);
    run(b, BREAKS.back - 2, world());
    expect(b.whole).toBe(0);
    // Long enough, but someone is looking from close by.
    run(b, 4, world(), NEAR_EYE);
    expect(b.whole).toBe(0);
    // Or standing right there.
    run(b, 2, world([unit({ pos: { x: 1, y: 0, z: 1 } })]));
    expect(b.whole).toBe(0);
    run(b, 2, world());
    expect(b.whole).toBe(1);
  });

  it('break when a shot flies through, a blade swings at them or a blow lands by them, and not for a heal', () => {
    const b = new Breakables([spot({ x: 5 }), spot({ x: -5 }), spot({ z: 6 }), spot({ z: -6 })], hooks(), plain());
    // A bolt flying east through the first.
    const bolt = { prevPos: { x: 4.2, y: 0.3, z: 0 }, pos: { x: 5.4, y: 0.3, z: 0 }, radius: 0.1, owner: 1 } as Projectile;
    b.update(1 / 60, world([], [bolt]), FAR_EYE, 1, null);
    expect(b.whole).toBe(3);
    // A swing facing west, at arm's length from the second, and none at the one behind.
    const swinger = unit({ id: 7, pos: { x: -3, y: 0, z: 0 }, yaw: -Math.PI / 2 });
    b.handle({ type: 'melee', unit: 7, ability: 'cleave', hits: 0 } as SimEvent, world([swinger]), 1);
    expect(b.whole).toBe(2);
    // A healing chorus round the third does nothing; a slam does.
    b.handle({ type: 'burst', unit: 2, ability: 'chorusOfDawn', pos: { x: 0, y: 0, z: 6 }, radius: 4, hits: 0 }, world(), 1);
    expect(b.whole).toBe(2);
    b.handle({ type: 'burst', unit: 2, ability: 'avalanche', pos: { x: 0, y: 0, z: 6 }, radius: 4, hits: 0 }, world(), 1);
    expect(b.whole).toBe(1);
    // A shot striking the ground beside the last.
    b.handle({ type: 'impact', kind: 'cinderBolt', pos: { x: 0.3, y: 0.1, z: -6 }, normal: { x: 0, y: 1, z: 0 }, hitUnit: null, projectile: 3 }, world(), 1);
    expect(b.whole).toBe(0);
  });

  it('take down what stands on top with them, and all stand again for a new match', () => {
    const b = new Breakables([spot({ kind: 'crate' }), spot({ kind: 'pot', y: BREAK_SHAPE.crate.h, on: 0 })], hooks(), plain());
    b.burst(0, new THREE.Vector3(3, 0, 0), false);
    run(b, 0.2, world());
    expect(b.whole).toBe(0);
    b.reset();
    expect(b.whole).toBe(2);
    expect(b.flying).toBe(0);
  });

  it('settle on the floor, and a hero running through kicks the pieces up again', () => {
    const b = new Breakables([spot({ kind: 'crate' })], hooks(), plain());
    b.burst(0, new THREE.Vector3(0, 0, 0), false);
    run(b, 3, world());
    const lying = (b as unknown as { bits: Array<{ pos: THREE.Vector3; still: number }> }).bits;
    expect(lying.length).toBeGreaterThan(0);
    for (const bit of lying) {
      expect(bit.still).toBeGreaterThanOrEqual(0);
      expect(bit.pos.y).toBeGreaterThan(-0.01);
      expect(bit.pos.y).toBeLessThan(0.1);
    }
    const near = lying[0]!;
    const runner = unit({ pos: { x: near.pos.x - 0.2, y: 0, z: near.pos.z }, vel: { x: 6, y: 0, z: 0 } });
    b.update(1 / 60, world([runner]), FAR_EYE, 1, null);
    expect(near.still).toBe(-1);
  });
});
