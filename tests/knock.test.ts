// A knock through the air. Whatever key the hero thrown holds, the throw carries them as far, unless they push
// back against it: the keys steer and brake a throw, but never slow it by pressing along it or across it.
// Steering a jump from a run is as it always was.

import { beforeAll, describe, expect, it } from 'vitest';
import { MOVE, TEMPLAR as T } from '../src/sim/data';
import { type MapDef, box } from '../src/sim/map';
import { initPhysics } from '../src/sim/physics';
import { BTN, type Unit } from '../src/sim/types';
import { v3 } from '../src/sim/vec';
import { type Cmd, Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

const FIELD: MapDef = { id: 'field', name: 'Field', pieces: [box(v3(0, -1, 0), v3(60, 1, 60), 'grass', 'ground')], spawns: [{ pos: v3(0, 0, 0), yaw: 0 }], dummies: [], killY: -20 };

/** A warrior facing north, thrown south by `back` m/s and up by `up`, holding `keys` all the while. Where he lands. */
const thrown = (keys: Cmd, back = 11, up = 5): { landed: number; aside: number; u: Unit } => {
  const m = new Match(FIELD);
  const u = m.add('warrior', 0, 0, 0);
  m.ready();
  m.face(u, 0);
  m.hold(u, keys);
  m.sim.knock(u, v3(0, up, back));
  m.ticks(2);
  while (!u.grounded) m.ticks(1);
  return { landed: u.pos.z, aside: u.pos.x, u };
};

describe('a hero thrown by a knock', () => {
  let none = 0;
  beforeAll(() => {
    none = thrown({}).landed;
  });

  it('is thrown as far holding the key the way they are thrown as holding none', () => {
    expect(none).toBeGreaterThan(4);
    expect(thrown({ moveZ: -1 }).landed).toBeCloseTo(none, 1);
  });

  it('is thrown nearly as far holding a key across the throw, and bent a little that way', () => {
    const across = thrown({ moveX: 1 });
    expect(across.landed).toBeGreaterThan(none - 0.4);
    expect(across.aside).toBeGreaterThan(0.3);
  });

  it('can still brake it by pushing back against it', () => {
    expect(thrown({ moveZ: 1 }).landed).toBeLessThan(none - 1);
  });

  it('is never sped up by the keys', () => {
    const m = new Match(FIELD);
    const u = m.add('warrior', 0, 0, 0);
    m.ready();
    m.face(u, 0);
    m.hold(u, { moveX: 1, moveZ: -1 });
    m.sim.knock(u, v3(0, 5, 11));
    let fastest = 0;
    for (let k = 0; k < 20; k++) {
      m.ticks(1);
      if (!u.grounded) fastest = Math.max(fastest, Math.hypot(u.vel.x, u.vel.z));
    }
    expect(fastest).toBeLessThanOrEqual(11 + 1e-6);
  });

  it('is thrown the full way by a Radiant Rebuff while strafing', () => {
    const throwOf = (keys: Cmd): number => {
      const m = new Match(FIELD);
      const tem = m.add('templar', 0, 0, 0);
      const foe = m.add('warrior', 1, 0, -3);
      m.ready();
      m.face(tem, 0);
      // The warrior faces the templar and strafes.
      m.face(foe, Math.PI);
      m.hold(foe, keys);
      m.run(0.2);
      const from = { ...foe.pos };
      m.tap(tem, BTN.F);
      m.ticks(2);
      while (!foe.grounded) m.ticks(1);
      return Math.hypot(foe.pos.z - from.z, 0);
    };
    const still = throwOf({});
    expect(still).toBeGreaterThan(5);
    expect(throwOf({ moveX: 1 })).toBeGreaterThan(still - 0.6);
    expect(T.radiantRebuff.knockback).toBe(16);
  });
});

describe('steering a jump from a run', () => {
  it('turns and brakes as it always did', () => {
    const m = new Match(FIELD);
    const u = m.add('warrior', 0, 0, 0);
    m.ready();
    m.face(u, 0);
    m.hold(u, { moveZ: 1 });
    m.run(0.5);
    const run = -u.vel.z;
    m.hold(u, { moveZ: 1, buttons: BTN.JUMP });
    m.ticks(1);
    // Backing off in the air: the run is braked at the rate the air allows, no faster and no slower.
    m.hold(u, { moveZ: -1 });
    const before = u.vel.z;
    m.ticks(6);
    expect(u.grounded).toBe(false);
    expect(u.vel.z - before).toBeCloseTo((MOVE.airAccel * 6) / 60, 3);
    expect(run).toBeGreaterThan(5);
  });
});
