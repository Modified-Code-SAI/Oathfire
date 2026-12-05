// A change of team in a room with bots leaves the player's old hero in the match, played on by a bot. Until then
// the server told that player everything about the hero exactly, as it does of a player's own; from then on it is
// told as anyone else's is, rounded. The player's screen must go on showing it as the server has it.

import { beforeAll, describe, expect, it } from 'vitest';
import { SnapshotDecoder, SnapshotEncoder, SnapshotTables } from '../../src/sim/net/snapshot';
import { ByteReader, ByteWriter } from '../../src/sim/net/wire';
import { initPhysics } from '../../src/sim/physics';
import { TestNet } from './harness';

beforeAll(async () => {
  await initPhysics();
});

describe('the hero a player leaves behind on a change of team', () => {
  it('is still shown facing where the server has it, with the ultimate it has', async () => {
    const net = new TestNet({}, 11);
    const ann = await net.join('Ann', { latencyMs: 40, jitterMs: 5 }, 60, 'druid');
    // She looks round and up a little, and her ultimate is part filled: something to get wrong.
    ann.input = { moveX: 0, moveZ: 0, yaw: 2.2, pitch: -0.5, buttons: 0 };
    net.run(1);
    const old = net.unitOf(ann);
    old.hero!.ult = 37.4;
    net.run(0.5);
    expect(old.yaw).toBeCloseTo(2.2, 3);

    ann.client.pick({ hero: 'druid', body: old.hero!.body, team: 1 - old.team });
    net.run(2);
    expect(net.unitOf(ann)).not.toBe(old);
    expect(net.unitOf(ann).team).toBe(1 - old.team);
    expect(net.match.sim.unit(old.id)).toBe(old);

    const shown = ann.client.world.unit(old.id)!;
    expect(shown.yaw).toBeCloseTo(old.yaw, 2);
    expect(shown.pitch).toBeCloseTo(old.pitch, 2);
    expect(shown.hero!.ult).toBe(Math.round(old.hero!.ult));
    // And as it changes from here on.
    old.hero!.ult = 80;
    net.run(0.5);
    expect(ann.client.world.unit(old.id)!.hero!.ult).toBe(80);
  });

  it('has every rounded number sent whole the first time, not as a step from the exact one', () => {
    const tables = new SnapshotTables();
    const encoder = new SnapshotEncoder();
    const decoder = new SnapshotDecoder();
    const unit = { id: 5, pos: { x: 1.23456, y: 0, z: -7.5 }, yaw: 1.5, pitch: -0.4, hero: { heroId: 'druid', ult: 37.4, charge: 0.5, gauge: 0.8 } };
    const send = (own: number): typeof unit => {
      const w = new ByteWriter();
      tables.beginTick();
      encoder.writeLists(w, tables, [{ name: 'units', list: [unit] }], own);
      decoder.readLists(new ByteReader(w.finish()));
      return decoder.items('units').get(unit.id) as unknown as typeof unit;
    };
    expect(send(unit.id)).toEqual(unit);
    for (const own of [0, unit.id, 0]) {
      const seen = send(own);
      expect(seen.yaw).toBeCloseTo(unit.yaw, 2);
      expect(seen.pitch).toBeCloseTo(unit.pitch, 2);
      expect(seen.pos.x).toBeCloseTo(unit.pos.x, 2);
      expect(seen.hero.charge).toBeCloseTo(unit.hero.charge, 1);
      expect(seen.hero.gauge).toBeCloseTo(unit.hero.gauge, 1);
      expect(Math.abs(seen.hero.ult - unit.hero.ult)).toBeLessThanOrEqual(0.5);
      unit.yaw += 0.7;
      unit.hero.ult += 11;
    }
  });
});
