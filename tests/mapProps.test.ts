// The modelled props stood on the match maps: carts, wells and stone knights. They are as solid as they look,
// for the rules the browser plays and the match server alike, they stand on the ground and not in it, and
// none of them is in the way of the cart, a hero's start, a stair or a door.

import { beforeAll, describe, expect, it } from 'vitest';
import type { MapDef, PropSpot } from '../src/sim/map';
import { MATCH_MAPS } from '../src/sim/maps';
import { PROP_FOOT, mirroredProps, propPieces, underProps } from '../src/sim/maps/props';
import { MAPS } from '../src/sim/net/arena';
import { MapCollision, initPhysics } from '../src/sim/physics';
import { v3 } from '../src/sim/vec';

beforeAll(async () => {
  await initPhysics();
});

const MAPS_WITH_PROPS: MapDef[] = Object.values(MATCH_MAPS);
const DOWN = v3(0, -1, 0);

/** The props' solid shapes, without the props: how the map would be if nothing stood there. */
const bare = (map: MapDef): MapDef => {
  const solid = new Set(propPieces(map.props ?? []).map((p) => JSON.stringify(p)));
  return { ...map, pieces: map.pieces.filter((p) => !solid.has(JSON.stringify(p))) };
};

/** The corners and middle of a prop's footprint, out on the map. */
const footprint = (spot: PropSpot): Array<[number, number]> => {
  const [w, d] = PROP_FOOT[spot.kind];
  const c = Math.cos(spot.yaw), s = Math.sin(spot.yaw);
  return [[0, 0], [w, d], [-w, d], [w, -d], [-w, -d]].map(([x, z]) => [spot.x + x! * c + z! * s, spot.z - x! * s + z! * c]);
};

describe('the props on the match maps', () => {
  it('stand on every match map, the same from either end', () => {
    for (const map of MAPS_WITH_PROPS) {
      const props = map.props ?? [];
      expect(props.length, map.id).toBeGreaterThanOrEqual(4);
      for (const spot of props) {
        if (spot.z === 0) continue;
        const twin = props.find((o) => o.kind === spot.kind && Math.abs(o.x - spot.x) < 1e-6 && Math.abs(o.z + spot.z) < 1e-6);
        expect(twin, `${map.id}: the ${spot.kind} at ${spot.x}, ${spot.z}`).toBeDefined();
        expect(Math.cos(twin!.yaw)).toBeCloseTo(-Math.cos(spot.yaw), 6);
        expect(Math.sin(twin!.yaw)).toBeCloseTo(Math.sin(spot.yaw), 6);
      }
    }
  });

  it('are known to the match server by the same map, with their solid shapes', () => {
    for (const map of MAPS_WITH_PROPS) {
      expect(MAPS[map.id]).toBe(map);
      for (const piece of propPieces(map.props ?? [])) {
        expect(map.pieces.some((p) => JSON.stringify(p) === JSON.stringify(piece)), `${map.id}: a part of a prop`).toBe(true);
        expect(piece.style).toBe('part');
      }
    }
  });

  it('rest on solid ground at the height they are stood at, with nothing else where they stand', () => {
    for (const map of MAPS_WITH_PROPS) {
      const ground = new MapCollision(bare(map));
      for (const spot of map.props ?? []) {
        for (const [x, z] of footprint(spot)) {
          const hit = ground.raycast(v3(x, (spot.y ?? 0) + 3, z), DOWN, 6);
          expect(hit, `${map.id}: under the ${spot.kind} at ${spot.x}, ${spot.z}`).not.toBeNull();
          expect(3 - hit!.distance, `${map.id}: the ground under the ${spot.kind} at ${spot.x}, ${spot.z}`).toBeCloseTo(0, 1);
        }
      }
      ground.dispose();
    }
  });

  it('stop a shot through their middle at a hero\'s chest, where a hero would hide behind them', () => {
    for (const map of MAPS_WITH_PROPS) {
      const collision = new MapCollision(map);
      for (const spot of map.props ?? []) {
        if (spot.kind === 'well') continue; // A well is low cover: its stone ring, and its roof overhead.
        const chest = (spot.y ?? 0) + 1.0;
        const c = Math.cos(spot.yaw), s = Math.sin(spot.yaw);
        // Across the prop, from one side to the other.
        const a = v3(spot.x - 2.2 * c, chest, spot.z + 2.2 * s), b = v3(spot.x + 2.2 * c, chest, spot.z - 2.2 * s);
        expect(collision.lineOfSight(a, b), `${map.id}: through the ${spot.kind} at ${spot.x}, ${spot.z}`).toBe(false);
      }
      collision.dispose();
    }
  });

  it('keep clear of the cart\'s road, every hero\'s start, and each other', () => {
    for (const map of MAPS_WITH_PROPS) {
      const props = map.props ?? [];
      for (const track of map.objective!.tracks) {
        for (let i = 1; i < track.length; i++) {
          const a = track[i - 1]!, b = track[i]!;
          for (let t = 0; t <= 1; t += 0.02) {
            const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
            for (const dx of [-1.25, 0, 1.25]) expect(underProps(props, x + dx, z), `${map.id}: the cart's road at ${x + dx}, ${z}`).toBe(false);
          }
        }
      }
      for (const spawn of map.spawns) {
        for (let a = 0; a < 8; a++) {
          const x = spawn.pos.x + Math.cos((a / 8) * Math.PI * 2) * 1.5, z = spawn.pos.z + Math.sin((a / 8) * Math.PI * 2) * 1.5;
          expect(underProps(props, x, z), `${map.id}: the start at ${spawn.pos.x}, ${spawn.pos.z}`).toBe(false);
        }
      }
      for (const spot of props) {
        const others = props.filter((o) => o !== spot);
        for (const [x, z] of footprint(spot)) expect(underProps(others, x, z), `${map.id}: the ${spot.kind} at ${spot.x}, ${spot.z}`).toBe(false);
      }
    }
  });

  it('are mirrored across the middle line, and one on the line itself is its own mirror image', () => {
    const south: PropSpot[] = [{ kind: 'hay_cart', x: 3, z: 10, yaw: 0.4 }];
    const middle: PropSpot[] = [{ kind: 'hay_cart', x: 7, z: 0, yaw: Math.PI / 2 }];
    const all = mirroredProps(south, middle);
    expect(all).toHaveLength(3);
    // The far end of the shafts of each cart in the pair lies at the mirror image of the other's.
    const tip = (spot: PropSpot): [number, number] => [spot.x + 2.1 * Math.sin(spot.yaw), spot.z + 2.1 * Math.cos(spot.yaw)];
    const [x1, z1] = tip(all[1]!), [x2, z2] = tip(all[2]!);
    expect(x2).toBeCloseTo(x1, 6);
    expect(z2).toBeCloseTo(-z1, 6);
    const [, zm] = tip(all[0]!);
    expect(zm).toBeCloseTo(0, 6);
  });
});

describe('the ways round that bots take', () => {
  it('stay on open ground a hero can stand on, clear of every prop', () => {
    for (const map of MAPS_WITH_PROPS) {
      const collision = new MapCollision(map);
      for (const spot of map.objective!.flanks?.flat() ?? []) {
        // A hero's body fits there, with a hand's width to spare.
        for (let a = 0; a < 8; a++) {
          const x = spot.x + Math.cos((a / 8) * Math.PI * 2) * 0.6, z = spot.z + Math.sin((a / 8) * Math.PI * 2) * 0.6;
          expect(underProps(map.props ?? [], x, z), `${map.id}: the way round at ${spot.x}, ${spot.z}`).toBe(false);
          expect(collision.lineOfSight(v3(spot.x, spot.y + 1, spot.z), v3(x, spot.y + 1, z)), `${map.id}: the way round at ${spot.x}, ${spot.z}`).toBe(true);
        }
        const hit = collision.raycast(v3(spot.x, spot.y + 2, spot.z), DOWN, 4);
        expect(hit && 2 - hit.distance, `${map.id}: the ground at the way round at ${spot.x}, ${spot.z}`).toBeCloseTo(0, 1);
      }
      collision.dispose();
    }
  });
});
