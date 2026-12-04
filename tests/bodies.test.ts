// Heroes' bodies. An enemy cannot be walked through: a hero who runs into one stops at their shoulder or
// slides round them, so a doorway can be held by standing in it. Team mates slip through one another.
// Nobody is ever thrown out of another body, and a dash still carries a hero through. An enemy's totem
// stands in the way like a post; skeletons, and a team mate's totems, are walked through.

import { beforeAll, describe, expect, it } from 'vitest';
import { BODIES, BODY, DT, HERO_DATA, NECROMANCER, SHAMAN } from '../src/sim/data';
import { initPhysics } from '../src/sim/physics';
import { BTN, type Unit } from '../src/sim/types';
import { v3 } from '../src/sim/vec';
import { ARENA, LEDGE } from './arena';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

const REACH = BODY.radius * 2;
const apart = (a: Unit, b: Unit): number => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);

/** Runs a tick at a time, keeping the closest the two bodies came. */
const closest = (m: Match, a: Unit, b: Unit, seconds: number): number => {
  let near = Infinity;
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    m.ticks(1);
    near = Math.min(near, apart(a, b));
  }
  return near;
};

describe('an enemy', () => {
  it('stops a hero who runs straight into them, at their shoulder', () => {
    const m = new Match(ARENA);
    const runner = m.add('warrior', 0, 0, 8);
    const wall = m.add('templar', 1, 0, 2);
    m.ready();
    m.face(runner, 0);
    m.hold(runner, { moveZ: 1 });
    const near = closest(m, runner, wall, 2);
    expect(near).toBeGreaterThan(REACH - 0.01);
    expect(apart(runner, wall)).toBeLessThan(REACH + 0.05);
    // Still pushing, and going nowhere: the speed that pushed into them is gone, as at a wall.
    expect(m.speed(runner)).toBeLessThan(0.5);
    // The one stood in the way was not moved by it.
    expect(wall.pos.x).toBeCloseTo(0, 5);
    expect(wall.pos.z).toBeCloseTo(2, 5);
  });

  it('turns aside a hero who runs at their shoulder, who goes on past', () => {
    const m = new Match(ARENA);
    const runner = m.add('rogue', 0, 0.35, 8);
    const wall = m.add('templar', 1, 0, 2);
    m.ready();
    m.face(runner, 0);
    m.hold(runner, { moveZ: 1 });
    const near = closest(m, runner, wall, 2.5);
    expect(near).toBeGreaterThan(REACH - 0.01);
    // Round the shoulder and on beyond.
    expect(runner.pos.z).toBeLessThan(wall.pos.z - 4);
    expect(m.speed(runner)).toBeCloseTo(HERO_DATA.rogue.moveSpeed, 1);
  });

  it('can hold a gap: two enemies side by side are a wall', () => {
    const m = new Match(ARENA);
    // A gap half a body wide between them: too narrow to get through.
    const runner = m.add('rogue', 0, 0.25, 8);
    const left = m.add('templar', 1, -0.4, 2);
    const right = m.add('warrior', 1, 0.9, 2);
    m.ready();
    m.face(runner, 0);
    m.hold(runner, { moveZ: 1 });
    m.run(2);
    expect(runner.pos.z).toBeGreaterThan(2);
    expect(apart(runner, left)).toBeGreaterThan(REACH - 0.01);
    expect(apart(runner, right)).toBeGreaterThan(REACH - 0.01);
  });

  it('blocks the other way too: both are stopped running into each other', () => {
    const m = new Match(ARENA);
    const a = m.add('warrior', 0, 0, 8);
    const b = m.add('pyromancer', 1, 0, 0);
    m.ready();
    m.face(a, 0);
    m.face(b, Math.PI);
    m.hold(a, { moveZ: 1 });
    m.hold(b, { moveZ: 1 });
    const near = closest(m, a, b, 2);
    expect(near).toBeGreaterThan(REACH - 0.01);
    expect(apart(a, b)).toBeLessThan(REACH + 0.05);
  });

  it('is passed over from above: one at the edge of a ledge does not meet one at its foot', () => {
    const m = new Match(ARENA);
    const edge = LEDGE.x + LEDGE.half;
    const high = m.add('rogue', 0, edge - 0.3, LEDGE.z);
    m.place(high, edge - 0.3, LEDGE.z, LEDGE.top + 0.02);
    const low = m.add('templar', 1, edge + 0.42, LEDGE.z);
    m.ready();
    m.run(1);
    expect(high.pos.y).toBeGreaterThan(LEDGE.top - 0.1);
    // Right over one another, and neither was pushed.
    expect(high.pos.x).toBeCloseTo(edge - 0.3, 3);
    expect(low.pos.x).toBeCloseTo(edge + 0.42, 3);
  });

  it('eases a hero out of their body a little at a time, never flinging them', () => {
    const m = new Match(ARENA);
    const stuck = m.add('cleric', 0, 0, 2.2);
    const wall = m.add('templar', 1, 0, 2);
    m.ready();
    const fastest = { v: 0 };
    let before = apart(stuck, wall);
    for (let i = 0; i < 60; i++) {
      m.ticks(1);
      const now = apart(stuck, wall);
      fastest.v = Math.max(fastest.v, (now - before) / DT);
      before = now;
    }
    expect(apart(stuck, wall)).toBeGreaterThan(REACH - 0.01);
    expect(fastest.v).toBeLessThan(BODIES.easeOut + 0.01);
  });

  it('stops a hero knocked back into them', () => {
    const m = new Match(ARENA);
    const flown = m.add('pyromancer', 0, 0, 4);
    const wall = m.add('templar', 1, 0, 2);
    m.ready();
    m.sim.knock(flown, { x: 0, y: 2, z: -12 });
    const near = closest(m, flown, wall, 0.6);
    expect(near).toBeGreaterThan(REACH - 0.01);
    expect(flown.pos.z).toBeGreaterThan(wall.pos.z);
  });

  it('does not stop a hero passing through as mist', () => {
    const m = new Match(ARENA);
    const ghost = m.add('necromancer', 0, 0, 8);
    const wall = m.add('templar', 1, 0, 2);
    m.ready();
    m.sim.addEffect(ghost, 'phased', ghost, 'test', 3);
    m.face(ghost, 0);
    m.hold(ghost, { moveZ: 1 });
    m.run(2);
    expect(ghost.pos.z).toBeLessThan(wall.pos.z - 4);
  });

  it('does not stop a dash: the rogue still runs straight through', () => {
    const m = new Match(ARENA);
    const rogue = m.add('rogue', 0, 0, 6);
    const wall = m.add('templar', 1, 0, 2);
    m.ready();
    m.face(rogue, 0);
    m.sim.startDash(rogue, 'test', { x: 0, y: 0, z: -18 }, 0.5);
    m.run(0.6);
    expect(rogue.pos.z).toBeLessThan(wall.pos.z - 2);
  });

  it('includes the practice dummies', () => {
    const m = new Match({ ...ARENA, dummies: [{ pos: { x: 0, y: 0, z: 2 }, yaw: 0 }] });
    const runner = m.add('warrior', 0, 0, 8);
    const dummy = m.sim.units.find((u) => u.dummy)!;
    m.ready();
    m.face(runner, 0);
    m.hold(runner, { moveZ: 1 });
    const near = closest(m, runner, dummy, 2);
    expect(near).toBeGreaterThan(BODY.radius + dummy.radius - 0.01);
  });

  it('is no longer in the way once fallen', () => {
    const m = new Match(ARENA);
    const runner = m.add('warrior', 0, 0, 8);
    const wall = m.add('templar', 1, 0, 2);
    m.ready();
    m.sim.damage(wall, 99999, runner, 'test', wall.pos);
    expect(wall.alive).toBe(false);
    m.face(runner, 0);
    m.hold(runner, { moveZ: 1 });
    m.run(2.5);
    expect(runner.pos.z).toBeLessThan(-4);
  });
});

describe('a team mate', () => {
  it('is walked straight through, at full speed', () => {
    const m = new Match(ARENA);
    const runner = m.add('rogue', 0, 0, 8);
    m.add('templar', 0, 0, 2);
    m.ready();
    m.face(runner, 0);
    m.hold(runner, { moveZ: 1 });
    m.run(0.3);
    let slowest = Infinity;
    for (let i = 0; i < 90; i++) {
      m.ticks(1);
      slowest = Math.min(slowest, m.speed(runner));
    }
    expect(runner.pos.z).toBeLessThan(-4);
    expect(slowest).toBeCloseTo(HERO_DATA.rogue.moveSpeed, 2);
  });

  it('drifts apart from another standing in the same place', () => {
    const m = new Match(ARENA);
    const a = m.add('cleric', 0, 0, 2);
    const b = m.add('templar', 0, 0.1, 2);
    m.ready();
    m.run(1.5);
    expect(apart(a, b)).toBeGreaterThan(REACH - 0.02);
  });

  it('lets a hero who runs in between two others and stops there stay put, never thrown', () => {
    // A druid runs into the gap between two team mates standing shoulder to shoulder, and lets go of the keys.
    const m = new Match(ARENA);
    const druid = m.add('druid', 0, 0, 6);
    const left = m.add('templar', 0, -6, 0);
    const right = m.add('rogue', 0, 6, 0);
    m.ready();
    m.place(left, -REACH / 2, 0);
    m.place(right, REACH / 2, 0);
    m.place(druid, 0, 4);
    m.face(druid, 0);
    m.hold(druid, { moveZ: 1 });
    let most = 0;
    for (let i = 0; i < 120; i++) {
      if (druid.pos.z < 0.6) m.hold(druid, {});
      const was = { ...druid.pos };
      m.ticks(1);
      most = Math.max(most, Math.hypot(druid.pos.x - was.x, druid.pos.z - was.z));
    }
    // No faster than she runs, and she comes to rest between them. Before, she was thrown 10 m or more.
    expect(most).toBeLessThan(HERO_DATA.druid.moveSpeed * DT + 0.06);
    expect(Math.abs(druid.pos.x)).toBeLessThan(1);
    expect(Math.abs(druid.pos.z)).toBeLessThan(1.2);
  });

  it('drifts gently out from among two others, even all but standing still, never thrown', () => {
    // A cleric in among two team mates, as on a crowded point, coming to a stop: her own steps are tiny.
    const m = new Match(ARENA);
    const a = m.add('cleric', 0, 0, 2);
    const b = m.add('templar', 0, 0, 6);
    const c = m.add('rogue', 0, 0, 10);
    m.ready();
    m.place(a, 0, 2);
    m.place(b, 0.35, 2);
    m.place(c, -0.1, 2.35);
    m.face(a, 0);
    m.hold(a, { moveZ: 0.002 });
    let most = 0;
    for (let i = 0; i < 60; i++) {
      const was = [a, b, c].map((u) => ({ ...u.pos }));
      m.ticks(1);
      [a, b, c].forEach((u, k) => (most = Math.max(most, Math.hypot(u.pos.x - was[k]!.x, u.pos.z - was[k]!.z))));
    }
    // A drift from each of the two in a tick, and no more. Before, she was thrown up to metres in one tick.
    expect(most).toBeLessThan(2 * BODIES.friendDrift * DT + 0.005);
    // And they do come apart.
    expect(Math.min(apart(a, b), apart(a, c))).toBeGreaterThan(0.6);
  });
});

describe("an enemy's totem", () => {
  const G = SHAMAN.graniteTotem;
  const POST = BODY.radius + G.radius;

  /** A shaman on `team` plants a Granite Totem at (0, 2), off to one side of the runner's path. */
  const plant = (m: Match, team: number): Unit => {
    const sha = m.add('shaman', team, 8, 2);
    m.ready();
    m.look(sha, v3(0, 0, 2));
    m.tap(sha, BTN.Q);
    const totem = m.summons('graniteTotem')[0]!;
    expect(Math.hypot(totem.pos.x, totem.pos.z - 2)).toBeLessThan(0.05);
    return totem;
  };

  it('stops a hero who runs straight into it, at its edge, and is not moved', () => {
    const m = new Match(ARENA);
    const runner = m.add('warrior', 0, 0, 8);
    const totem = plant(m, 1);
    m.face(runner, 0);
    m.hold(runner, { moveZ: 1 });
    const near = closest(m, runner, totem, 2);
    expect(near).toBeGreaterThan(POST - 0.01);
    expect(apart(runner, totem)).toBeLessThan(POST + 0.05);
    expect(m.speed(runner)).toBeLessThan(0.5);
    expect(totem.pos.z).toBeCloseTo(2, 5);
  });

  it('turns aside a hero who runs at its edge, who goes on past at full speed', () => {
    const m = new Match(ARENA);
    const runner = m.add('rogue', 0, 0.3, 8);
    const totem = plant(m, 1);
    m.face(runner, 0);
    m.hold(runner, { moveZ: 1 });
    const near = closest(m, runner, totem, 2.5);
    expect(near).toBeGreaterThan(POST - 0.01);
    expect(runner.pos.z).toBeLessThan(totem.pos.z - 4);
    expect(m.speed(runner)).toBeCloseTo(HERO_DATA.rogue.moveSpeed, 1);
  });

  it('can be hopped over', () => {
    const m = new Match(ARENA);
    const runner = m.add('warrior', 0, 0, 8);
    const totem = plant(m, 1);
    m.face(runner, 0);
    m.hold(runner, { moveZ: 1 });
    while (runner.pos.z - totem.pos.z > POST + 0.9) m.ticks(1);
    m.tap(runner, BTN.JUMP, { moveZ: 1 });
    m.hold(runner, { moveZ: 1 });
    m.run(1.5);
    expect(runner.pos.z).toBeLessThan(totem.pos.z - 4);
  });

  it('does not stop a dash', () => {
    const m = new Match(ARENA);
    const rogue = m.add('rogue', 0, 0, 6);
    const totem = plant(m, 1);
    m.face(rogue, 0);
    m.sim.startDash(rogue, 'test', { x: 0, y: 0, z: -18 }, 0.5);
    m.run(0.6);
    expect(rogue.pos.z).toBeLessThan(totem.pos.z - 2);
  });

  it('is no longer in the way once it is gone', () => {
    const m = new Match(ARENA);
    const runner = m.add('warrior', 0, 0, 8);
    const totem = plant(m, 1);
    m.sim.damage(totem, 99999, runner, 'test', totem.pos);
    expect(totem.alive).toBe(false);
    m.face(runner, 0);
    m.hold(runner, { moveZ: 1 });
    m.run(2.5);
    expect(runner.pos.z).toBeLessThan(-4);
  });

  it("is a team mate's to walk straight through, at full speed", () => {
    const m = new Match(ARENA);
    const runner = m.add('rogue', 0, 0, 8);
    const totem = plant(m, 0);
    m.face(runner, 0);
    m.hold(runner, { moveZ: 1 });
    m.run(0.3);
    let slowest = Infinity;
    let near = Infinity;
    for (let i = 0; i < 90; i++) {
      m.ticks(1);
      slowest = Math.min(slowest, m.speed(runner));
      near = Math.min(near, apart(runner, totem));
    }
    expect(near).toBeLessThan(0.1);
    expect(runner.pos.z).toBeLessThan(-4);
    expect(slowest).toBeCloseTo(HERO_DATA.rogue.moveSpeed, 2);
  });

  it('is the only thing called up that is solid: an enemy skeleton is still walked through', () => {
    const m = new Match(ARENA);
    const runner = m.add('warrior', 0, 0, 8);
    const necro = m.add('necromancer', 1, 8, -8);
    m.ready();
    const T = NECROMANCER.raiseThralls;
    const bones = m.sim.addSummon(necro, 'thrall', v3(0, 0.1, 2), 0, {
      hp: T.hp,
      radius: T.radius,
      height: T.height,
      duration: T.duration,
      walk: { radius: T.radius, height: T.height },
    });
    m.face(runner, 0);
    m.hold(runner, { moveZ: 1 });
    const near = closest(m, runner, bones, 0.9);
    expect(near).toBeLessThan(BODY.radius + T.radius - 0.2);
  });
});
