// Verification of The Ashen Crucible (`CRUCIBLE` + `CRUCIBLE_LAYOUT`):
// finite geometry, ~200-240 m volcanic-cathedral footprint, mirrored spawns & wards,
// four rope lifts, four healing draughts, named places, and full MapCollision + navFor
// walkability connecting both staging gates, West/East Seal wings, Upper Galleries,
// and the central Sanctum Throne.

import { beforeAll, describe, expect, it } from 'vitest';
import { navFor } from '../bots/nav';
import { LIFT } from '../data';
import { CRUCIBLE, CRUCIBLE_LAYOUT } from './crucible';
import { underProps } from './props';
import { MapCollision, initPhysics } from '../physics';
import { type Place, placeAt, placeTitle } from '../places';
import { BTN } from '../types';
import { type V3, v3 } from '../vec';
import { inWard, wardAt } from '../wards';
import { Sim } from '../sim';

const DOWN = v3(0, -1, 0);
const UP = v3(0, 1, 0);

beforeAll(async () => {
  await initPhysics();
});

describe('The Ashen Crucible geometry & layout metadata', () => {
  it('has valid finite geometry spanning ~200-240 m with mirrored staging & layout anchors', () => {
    expect(CRUCIBLE.id).toBe('crucible');
    expect(CRUCIBLE.name).toBe('The Ashen Crucible');
    expect(CRUCIBLE.deadlyFall).toBe(true);
    expect(CRUCIBLE.killY).toBeGreaterThan(CRUCIBLE_LAYOUT.lavaY);
    expect(CRUCIBLE.pieces.length).toBeGreaterThan(80);

    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of CRUCIBLE.pieces) {
      expect(Number.isFinite(p.pos.x)).toBe(true);
      expect(Number.isFinite(p.pos.y)).toBe(true);
      expect(Number.isFinite(p.pos.z)).toBe(true);
      if (p.shape === 'box') {
        expect(p.half.x).toBeGreaterThan(0);
        expect(p.half.y).toBeGreaterThan(0);
        expect(p.half.z).toBeGreaterThan(0);
        if (p.style !== 'barrier') {
          minZ = Math.min(minZ, p.pos.z - p.half.z);
          maxZ = Math.max(maxZ, p.pos.z + p.half.z);
        }
      } else {
        expect(p.halfHeight).toBeGreaterThan(0);
        expect(p.radius).toBeGreaterThan(0);
      }
    }
    const spanZ = maxZ - minZ;
    expect(spanZ).toBeGreaterThanOrEqual(200);
    expect(spanZ).toBeLessThanOrEqual(240);

    expect(CRUCIBLE_LAYOUT.updrafts).toHaveLength(4);
    expect(CRUCIBLE_LAYOUT.lavaVents).toHaveLength(4);
    expect(CRUCIBLE_LAYOUT.sanctumPillars).toHaveLength(4);
    expect(CRUCIBLE.lifts).toHaveLength(4);
    expect(CRUCIBLE.draughts).toHaveLength(4);
  });

  it('places spawns, layout anchors, draughts, and props on solid floors', () => {
    const collision = new MapCollision(CRUCIBLE);
    try {
      const checkGround = (p: V3, label: string): void => {
        const hit = collision.raycast(v3(p.x, p.y + 2, p.z), DOWN, 4);
        expect(hit, label).not.toBeNull();
        expect(2 - hit!.distance, label).toBeCloseTo(0, 1);
      };

      for (const s of CRUCIBLE.spawns) checkGround(s.pos, `spawn ${s.team} (${s.pos.x},${s.pos.z})`);
      checkGround(CRUCIBLE_LAYOUT.sealWest, 'sealWest');
      checkGround(CRUCIBLE_LAYOUT.sealEast, 'sealEast');
      checkGround(CRUCIBLE_LAYOUT.boonDais, 'boonDais');
      checkGround(CRUCIBLE_LAYOUT.bossThrone, 'bossThrone');
      checkGround(CRUCIBLE_LAYOUT.extractionBeacon, 'extractionBeacon');

      for (const [i, u] of CRUCIBLE_LAYOUT.updrafts.entries()) {
        checkGround(u, `updraft ${i}`);
        // Open sky above each thermal updraft so launching heroes never bonk an overhead deck.
        const ceiling = collision.raycast(v3(u.x, u.y + 0.5, u.z), UP, 12);
        expect(ceiling, `updraft ${i} ceiling`).toBeNull();
      }

      for (const [i, v] of CRUCIBLE_LAYOUT.lavaVents.entries()) {
        checkGround(v, `lavaVent ${i}`);
      }

      // Recessed lava moat around Sanctum Throne has no floor above killY.
      for (const moatPt of [v3(18, 2, 10), v3(-18, 2, 10), v3(18, 2, -10), v3(-18, 2, -10)]) {
        const hit = collision.raycast(moatPt, DOWN, 10);
        expect(hit, `lava moat at ${moatPt.x},${moatPt.z}`).toBeNull();
      }

      // Draught invariants matching Oathfire's draughts.test.ts.
      const draughts = CRUCIBLE.draughts!;
      for (const spot of draughts) {
        expect(Math.abs(spot.x)).toBeGreaterThan(9);
        expect(draughts.some((o) => o.x === spot.x && o.y === spot.y && o.z === -spot.z)).toBe(true);
        checkGround(spot, `draught (${spot.x},${spot.z})`);
        for (let a = 0; a < 8; a++) {
          const x = spot.x + Math.cos((a / 8) * Math.PI * 2) * 0.9;
          const z = spot.z + Math.sin((a / 8) * Math.PI * 2) * 0.9;
          expect(underProps(CRUCIBLE.props ?? [], x, z)).toBe(false);
          expect(collision.lineOfSight(v3(spot.x, spot.y + 1, spot.z), v3(x, spot.y + 1, z))).toBe(true);
        }
        for (const spawn of CRUCIBLE.spawns) {
          expect(Math.hypot(spawn.pos.x - spot.x, spawn.pos.z - spot.z)).toBeGreaterThan(15);
        }
        for (const track of CRUCIBLE.objective!.tracks) {
          for (let i = 1; i < track.length; i++) {
            const a = track[i - 1]!;
            const b = track[i]!;
            for (let t = 0; t <= 1; t += 0.1) {
              expect(
                Math.hypot(a.x + (b.x - a.x) * t - spot.x, a.z + (b.z - a.z) * t - spot.z),
              ).toBeGreaterThan(4);
            }
          }
        }
      }
    } finally {
      collision.dispose();
    }
  });

  it('has valid mirrored wards covering spawns and excluding all objectives, draughts, and lifts', () => {
    const wards = CRUCIBLE.wards!;
    expect(wards.map((w) => w.team).sort()).toEqual([0, 1]);
    for (const spawn of CRUCIBLE.spawns) {
      expect(wardAt(wards, spawn.pos)?.team).toBe(spawn.team);
    }
    const [a, b] = wards;
    expect(a!.min.x).toBe(b!.min.x);
    expect(a!.max.z).toBeCloseTo(-b!.min.z, 6);
    expect(a!.face).toBeCloseTo(-b!.face, 6);
    for (const w of wards) expect(inWard(w, w.door)).toBe(false);

    const def = CRUCIBLE.objective!;
    const free: V3[] = [
      def.point.pos,
      ...def.holds.map((h) => h.pos),
      ...def.tracks.flat(),
      ...(CRUCIBLE.draughts ?? []),
      ...(CRUCIBLE.lifts ?? []).flatMap((l) => [l.foot, l.head]),
      CRUCIBLE_LAYOUT.sealWest,
      CRUCIBLE_LAYOUT.sealEast,
      CRUCIBLE_LAYOUT.boonDais,
      CRUCIBLE_LAYOUT.bossThrone,
    ];
    for (const p of free) expect(wardAt(wards, p)).toBeNull();
    for (const track of def.tracks) {
      const end = track.at(-1)!;
      for (const w of wards) expect(Math.abs(end.z - w.face)).toBeGreaterThan(1.9);
    }
  });

  it('rides every one of the 4 rope lifts cleanly from foot to Upper Gallery head', () => {
    for (const [i, lift] of CRUCIBLE.lifts!.entries()) {
      const collision = new MapCollision(CRUCIBLE);
      const sim = new Sim(collision, CRUCIBLE);
      try {
        const u = sim.addHero('warrior', 0);
        u.pos = v3(lift.foot.x, lift.foot.y + 0.02, lift.foot.z);
        u.prevPos = v3(lift.foot.x, lift.foot.y + 0.02, lift.foot.z);
        u.vel = v3();
        u.grounded = false;
        for (let t = 0; t < 18; t++) {
          sim.step(new Map());
          sim.events = [];
        }
        expect(u.grounded, `lift ${i} start grounded`).toBe(true);
        expect(u.pos.y, `lift ${i} start y`).toBeCloseTo(lift.foot.y, 1);

        // Tap jump to grab rope lift.
        const inputs = new Map([[u.id, { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: BTN.JUMP }]]);
        sim.step(inputs);
        expect(sim.events.some((e) => e.type === 'lift' && e.unit === u.id), `lift ${i} grab`).toBe(true);
        sim.events = [];

        const rideTicks = Math.ceil((LIFT.baseTime + (lift.head.y - lift.foot.y) * LIFT.timePerMetre + 0.4) * 60);
        for (let t = 0; t < rideTicks; t++) {
          sim.step(new Map());
          sim.events = [];
        }

        expect(u.grounded, `lift ${i} end grounded`).toBe(true);
        expect(u.pos.y, `lift ${i} end y`).toBeCloseTo(lift.head.y, 1);
        expect(Math.hypot(u.pos.x - lift.head.x, u.pos.z - lift.head.z), `lift ${i} head dist`).toBeLessThan(1.2);
      } finally {
        collision.dispose();
      }
    }
  });
});

describe('The Ashen Crucible NavGrid & named places', () => {
  it('builds navFor(CRUCIBLE) with walkable routes between gates, both Seal wings, Upper Galleries, and Sanctum Throne, and names every node', () => {
    const collision = new MapCollision(CRUCIBLE);
    try {
      const nav = navFor(CRUCIBLE, collision);
      const walked = nav.nodes.filter((n) => n.reached);
      expect(walked.length).toBeGreaterThan(2000);

      // Verify all 4 rope lifts registered as nav links.
      expect(nav.lifts.size).toBe(4);

      // Verify walkable paths from South Gate to West Seal, East Seal, Boon Dais, Sanctum Throne,
      // Upper Galleries, and North Gate.
      const southGate = nav.nearest(CRUCIBLE.spawns.find((s) => s.team === 0)!.pos);
      const northGate = nav.nearest(CRUCIBLE.spawns.find((s) => s.team === 1)!.pos);
      const westSeal = nav.nearest(CRUCIBLE_LAYOUT.sealWest);
      const eastSeal = nav.nearest(CRUCIBLE_LAYOUT.sealEast);
      const throne = nav.nearest(CRUCIBLE_LAYOUT.bossThrone);
      const boon = nav.nearest(CRUCIBLE_LAYOUT.boonDais);
      const swGallery = nav.nearest(CRUCIBLE.lifts![0]!.head);
      const neGallery = nav.nearest(CRUCIBLE.lifts![3]!.head);

      expect(nav.path(southGate, westSeal)).not.toBeNull();
      expect(nav.path(southGate, eastSeal)).not.toBeNull();
      expect(nav.path(southGate, boon)).not.toBeNull();
      expect(nav.path(southGate, throne)).not.toBeNull();
      expect(nav.path(westSeal, throne)).not.toBeNull();
      expect(nav.path(eastSeal, throne)).not.toBeNull();
      expect(nav.path(southGate, swGallery)).not.toBeNull();
      expect(nav.path(southGate, neGallery)).not.toBeNull();
      expect(nav.path(southGate, northGate)).not.toBeNull();

      // Verify all Oathfire places.test.ts invariants!
      const places = CRUCIBLE.places!;
      const unnamed = walked.filter((n) => !placeAt(places, n.x, n.y, n.z));
      expect(unnamed.map((n) => `${n.x},${n.y},${n.z}`)).toEqual([]);

      const held = new Set(walked.map((n) => placeAt(places, n.x, n.y, n.z)!));
      const empty = places.filter((p) => !held.has(p)).map((p) => placeTitle(p, 0));
      expect(empty).toEqual([]);

      const titles = (team: 0 | 1): string[] =>
        [...new Set(places.filter((p) => p.team === team).map((p) => p.name))].sort();
      expect(titles(0).length).toBeGreaterThan(4);
      expect(titles(1)).toEqual(titles(0));

      const middleNames = new Set(places.filter((p) => p.team === undefined).map((p) => p.name));
      for (const name of titles(0)) expect(middleNames.has(name)).toBe(false);

      for (const spawn of CRUCIBLE.spawns) {
        expect(placeAt(places, spawn.pos.x, spawn.pos.y, spawn.pos.z)).toMatchObject({
          name: 'Gate',
          team: spawn.team,
        });
      }

      const obj = CRUCIBLE.objective!;
      const at = (p: V3): Place => placeAt(places, p.x, p.y, p.z)!;
      expect(at(obj.point.pos).team).toBeUndefined();
      const [midHold, ...sideHolds] = obj.holds;
      expect(at(midHold!.pos).team).toBeUndefined();
      for (const hold of sideHolds) {
        expect(at(hold.pos).team).toBe(hold.pos.z > 0 ? 0 : 1);
        expect(at(hold.pos).name).toBe(at(sideHolds[0]!.pos).name);
      }
    } finally {
      collision.dispose();
    }
  }, 60_000);
});
