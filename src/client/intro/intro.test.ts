// The opening of a match (intro/): the camera's way is smooth from first shot to last and keeps to the open air
// on every map and for either team, never passing through anything drawn and always in sight of the player as
// the teams line up; the portraits stand the player in the middle of their team; and the camera's line of
// sight stops at what is drawn and passes the unseen walls.

import { describe, expect, it } from 'vitest';
import { type MapDef, box, cylinder } from '../../sim/map';
import { MATCH_MAPS } from '../../sim/maps';
import type { V3 } from '../../sim/vec';
import { DEFAULT_SETTINGS } from '../settings';
import { MATCH_YARD } from '../../sim/net/arena';
import { middleFirst } from './overlay';
import { INTRO_LENGTH, type Plan, SWEEPS, TIMES, type Standing, freshShot, planFor, shotAt } from './shots';
import { seenSight } from './sight';

const STEP = 1 / 120;

/** The opening on a map for a team, the player at the first of its starting places, on a screen of `aspect`. */
const openingOn = (map: MapDef, world: string, team: number, aspect = 16 / 9): { plan: Plan; row: Standing[]; me: Standing } => {
  const row = map.spawns.filter((s) => s.team === team).map((s) => ({ pos: { ...s.pos }, yaw: s.yaw }));
  const me = row[0]!;
  return { plan: planFor(world, team, row, me, aspect, seenSight(map.pieces)), row, me };
};

/** The camera's place at each step through the sweep and the line-up. */
const pathOf = (plan: Plan): Array<{ t: number; eye: V3; look: V3; fov: number }> => {
  const out: Array<{ t: number; eye: V3; look: V3; fov: number }> = [];
  const shot = freshShot();
  for (let t = 0; t <= TIMES.sweep + TIMES.line + 1e-9; t += STEP) {
    shotAt(plan, t, shot);
    out.push({ t, eye: { ...shot.eye }, look: { ...shot.look }, fov: shot.fov });
  }
  return out;
};

const WORLDS: Array<[string, MapDef]> = [...Object.entries(MATCH_MAPS), ['yard', MATCH_YARD]];

describe('the camera through the opening', () => {
  it('starts on the first key of the sweep and goes on without a jump to the end of the line-up', () => {
    const { plan } = openingOn(MATCH_MAPS.harrowmill!, 'harrowmill', 0);
    const path = pathOf(plan);
    expect(path[0]!.eye).toEqual(plan.sweep[0]!.eye);
    const end = path[path.length - 1]!;
    const last = plan.line[plan.line.length - 1]!;
    expect(end.eye.x).toBeCloseTo(last.eye.x, 3);
    expect(end.eye.y).toBeCloseTo(last.eye.y, 3);
    expect(end.eye.z).toBeCloseTo(last.eye.z, 3);
    // At the join between the sweep and the line-up the camera is where the line-up starts.
    const join = shotAt(plan, TIMES.sweep - 1e-6, freshShot());
    const first = plan.line[0]!;
    expect(Math.hypot(join.eye.x - first.eye.x, join.eye.y - first.eye.y, join.eye.z - first.eye.z)).toBeLessThan(0.01);
    // No step of a 120th of a second moves the camera more than half a metre: about 60 m a second, the sweep's top speed.
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!.eye, b = path[i]!.eye;
      expect(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)).toBeLessThan(0.5);
    }
  });

  it('dives into the eye after the line-up, and is done at the end', () => {
    const { plan } = openingOn(MATCH_MAPS.bellgarth!, 'bellgarth', 0);
    expect(shotAt(plan, 1, freshShot()).part).toBe('sweep');
    expect(shotAt(plan, TIMES.sweep + 1, freshShot()).part).toBe('line');
    const diving = shotAt(plan, TIMES.sweep + TIMES.line + TIMES.dive / 2, freshShot());
    expect(diving.part).toBe('dive');
    expect(diving.dive).toBeGreaterThan(0.2);
    expect(diving.dive).toBeLessThan(0.8);
    const done = shotAt(plan, INTRO_LENGTH + 0.01, freshShot());
    expect(done.part).toBe('done');
    expect(done.dive).toBe(1);
  });

  it('has a sweep for every match map', () => {
    for (const id of Object.keys(MATCH_MAPS)) expect(SWEEPS[id], id).toBeDefined();
  });

  // The yard's two ends are not each other's mirror image, and only the player's team, team 0, opens there.
  const cases = WORLDS.flatMap(([world, map]) => (world === 'yard' ? [[world, map, 0] as const] : [[world, map, 0] as const, [world, map, 1] as const]));

  for (const [world, map, team] of cases) {
    it(`keeps to the open air over ${world} for team ${team}, and sees the player as the teams line up`, () => {
      const sight = seenSight(map.pieces);
      for (const aspect of [4 / 3, 16 / 9, 32 / 9]) {
        const { plan, me } = openingOn(map, world, team, aspect);
        const path = pathOf(plan);
        // Each step of the way is clear of anything drawn, the first place included.
        for (let i = 0; i < path.length; i++) {
          const a = path[Math.max(0, i - 1)]!.eye, b = path[i]!.eye;
          const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
          const len = Math.hypot(d.x, d.y, d.z);
          const dir = len > 1e-9 ? { x: d.x / len, y: d.y / len, z: d.z / len } : { x: 0, y: 1, z: 0 };
          const hit = sight(a, dir, Math.max(len, 1e-6));
          expect(hit, `${world} team ${team} at ${path[i]!.t.toFixed(2)} s, ${JSON.stringify(b)}`).toBeNull();
        }
        // Through the line-up nothing drawn stands between the camera and the player's head.
        const head = { x: me.pos.x, y: me.pos.y + 1.7, z: me.pos.z };
        for (const p of path.filter((p) => p.t >= TIMES.sweep)) {
          const d = { x: head.x - p.eye.x, y: head.y - p.eye.y, z: head.z - p.eye.z };
          const len = Math.hypot(d.x, d.y, d.z);
          const hit = sight(p.eye, { x: d.x / len, y: d.y / len, z: d.z / len }, len - 0.6);
          expect(hit, `${world} team ${team}, line-up at ${p.t.toFixed(2)} s`).toBeNull();
        }
      }
    });
  }

  it('comes down in front of the player with the rest of the team beside them, and ends over their shoulder', () => {
    for (const [world, map] of WORLDS) {
      const { plan, row, me } = openingOn(map, world, 0);
      const front = plan.line[0]!;
      const f = { x: -Math.sin(me.yaw), z: -Math.cos(me.yaw) };
      // In front of the player, low, looking back at them.
      const out = { x: front.eye.x - me.pos.x, z: front.eye.z - me.pos.z };
      expect(out.x * f.x + out.z * f.z, world).toBeGreaterThan(1.5);
      expect(front.eye.y - me.pos.y, world).toBeLessThan(2);
      const fwd = { x: front.look.x - front.eye.x, y: front.look.y - front.eye.y, z: front.look.z - front.eye.z };
      const fl = Math.hypot(fwd.x, fwd.y, fwd.z);
      const dir = { x: fwd.x / fl, y: fwd.y / fl, z: fwd.z / fl };
      // The picture's right is the forward way crossed with the upright, and its up is right crossed with forward.
      const rl = Math.hypot(dir.z, dir.x);
      const r = { x: -dir.z / rl, y: 0, z: dir.x / rl };
      const up = { x: -r.z * dir.y, y: r.z * dir.x - r.x * dir.z, z: r.x * dir.y };
      const tanV = Math.tan((front.fov * Math.PI) / 360), tanH = tanV * (16 / 9);
      const inPicture = (s: Standing): boolean =>
        [0.1, 1.9].every((y) => {
          const p = { x: s.pos.x - front.eye.x, y: s.pos.y + y - front.eye.y, z: s.pos.z - front.eye.z };
          const ahead = p.x * dir.x + p.y * dir.y + p.z * dir.z;
          return ahead > 0 && Math.abs((p.x * r.x + p.z * r.z) / ahead) < tanH && Math.abs((p.x * up.x + p.y * up.y + p.z * up.z) / ahead) < tanV;
        });
      expect(inPicture(me), world).toBe(true);
      // On the match maps the player stands at one end of the row, and all five are in the picture; in the
      // yard they stand in the middle of it, and at least the two beside them are.
      expect(row.filter(inPicture).length, world).toBeGreaterThanOrEqual(world === 'yard' ? 3 : 5);
      // The player's feet stand clear of the portraits along the bottom.
      const feet = { x: me.pos.x - front.eye.x, y: me.pos.y - front.eye.y, z: me.pos.z - front.eye.z };
      const below = -(feet.x * up.x + feet.y * up.y + feet.z * up.z) / (feet.x * dir.x + feet.y * dir.y + feet.z * dir.z) / tanV;
      expect(below, world).toBeLessThan(0.45);
      // And at the end, behind the player and over the shoulder on the team's side, looking out the way they look.
      const last = plan.line[plan.line.length - 1]!;
      const back = { x: last.eye.x - me.pos.x, z: last.eye.z - me.pos.z };
      expect(back.x * f.x + back.z * f.z, world).toBeLessThan(-2);
      expect((last.look.x - last.eye.x) * f.x + (last.look.z - last.eye.z) * f.z, world).toBeGreaterThan(5);
    }
  });
});

describe('the portraits', () => {
  it('stand the player in the middle of their team', () => {
    const team = [{ n: 'a', you: false }, { n: 'b', you: false }, { n: 'me', you: true }, { n: 'c', you: false }, { n: 'd', you: false }];
    expect(middleFirst(team).map((h) => h.n)).toEqual(['a', 'b', 'me', 'c', 'd']);
    const first = [{ n: 'me', you: true }, { n: 'a', you: false }, { n: 'b', you: false }, { n: 'c', you: false }, { n: 'd', you: false }];
    expect(middleFirst(first).map((h) => h.n)).toEqual(['a', 'b', 'me', 'c', 'd']);
    expect(middleFirst([{ n: 'x', you: false }]).map((h) => h.n)).toEqual(['x']);
  });

  it('are on unless the player turns them off', () => {
    expect(DEFAULT_SETTINGS.intro).toBe(true);
  });
});

describe("the camera's line of sight", () => {
  const up = { x: 0, y: 1, z: 0 };
  const north = { x: 0, y: 0, z: -1 };

  it('stops at a box, a turned box and a drum, and passes an unseen wall', () => {
    const wall = box({ x: 0, y: 2, z: -10 }, { x: 5, y: 2, z: 0.5 }, 'stone', 'wall');
    const unseen = box({ x: 0, y: 2, z: -5 }, { x: 5, y: 2, z: 0.5 }, 'stone', 'barrier');
    const sight = seenSight([wall, unseen]);
    expect(sight({ x: 0, y: 1, z: 0 }, north, 50)).toBeCloseTo(9.5, 5);
    expect(sight({ x: 0, y: 1, z: 0 }, north, 9)).toBeNull();
    expect(sight({ x: 0, y: 5, z: 0 }, north, 50)).toBeNull();
    expect(sight({ x: 0, y: 1, z: 0 }, up, 50)).toBeNull();
    // A thin wall turned a quarter about the upright stands across the x axis.
    const s = Math.SQRT1_2;
    const turned = seenSight([box({ x: 10, y: 2, z: 0 }, { x: 5, y: 2, z: 0.5 }, 'stone', 'wall', { x: 0, y: s, z: 0, w: s })]);
    expect(turned({ x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, 50)).toBeCloseTo(9.5, 5);
    expect(turned({ x: 0, y: 1, z: 6 }, { x: 1, y: 0, z: 0 }, 50)).toBeNull();
    const drum = seenSight([cylinder({ x: 0, y: 3, z: -8 }, 3, 2, 'stone', 'tower')]);
    expect(drum({ x: 0, y: 1, z: 0 }, north, 50)).toBeCloseTo(6, 5);
    expect(drum({ x: 0, y: 7, z: 0 }, north, 50)).toBeNull();
    expect(drum({ x: 0, y: 10, z: -8 }, { x: 0, y: -1, z: 0 }, 50)).toBeCloseTo(4, 5);
  });
});
