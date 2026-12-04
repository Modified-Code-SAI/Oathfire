// The druid's Reeling Vine online. The druid's own game runs the cast ahead of the server, and there the enemy
// caught is a stand-in with no body of its own to try the haul's arc with. Working that arc out for it broke the
// druid's game on every catch: the frame was thrown away, again for each replay of the press, so the screen
// stuck for as long as the link took and nothing after the catch was run ahead (the wait on the button, say).

import { beforeAll, describe, expect, it } from 'vitest';
import { BODY, DRUID } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { BTN } from '../../src/sim/types';
import { TestNet, type TestPlayer, lookAt } from './harness';

beforeAll(async () => {
  await initPhysics();
});

const place = (net: TestNet, p: TestPlayer, x: number, z: number): void => {
  const u = net.unitOf(p);
  u.pos = { x, y: 0.2, z };
  u.vel = { x: 0, y: 0, z: 0 };
};

describe('Reeling Vine online', () => {
  for (const latencyMs of [0, 120, 260]) {
    it(`catches an enemy and hauls them in without breaking the druid's own game, on ${latencyMs} ms`, async () => {
      const net = new TestNet({ practice: true });
      const dru = await net.join('Dru', { latencyMs, jitterMs: latencyMs / 6 }, 60, 'druid', { q: 2 });
      const foe = await net.join('Foe', { latencyMs: 40, jitterMs: 5, team: 1 }, 60, 'warrior');
      place(net, dru, 0, 16);
      place(net, foe, 0, 6);
      net.run(1);
      const d = net.unitOf(dru), f = net.unitOf(foe);
      const look = lookAt({ x: d.pos.x, y: d.pos.y + BODY.eyeHeight, z: d.pos.z }, { x: f.pos.x, y: f.pos.y + 1, z: f.pos.z });
      dru.input = { ...dru.input, yaw: look.yaw, pitch: look.pitch };
      net.run(0.5);
      dru.client.drainEvents();
      const wasAt = Math.hypot(d.pos.x - f.pos.x, d.pos.z - f.pos.z);
      expect(wasAt).toBeGreaterThan(8);

      // The press, and every frame after it, runs in the druid's game without a fault.
      dru.input = { ...dru.input, buttons: BTN.Q };
      expect(() => net.run(0.15)).not.toThrow();
      dru.input = { ...dru.input, buttons: 0 };
      // The druid's own game has the button waiting at once, ahead of the server's word.
      expect(dru.client.me.hero!.cooldown.q).toBeGreaterThan(0);
      expect(() => net.run(2.5)).not.toThrow();

      // The server hauled the enemy in to just in front of the druid, and the druid's game saw the cast once.
      expect(Math.hypot(d.pos.x - f.pos.x, d.pos.z - f.pos.z)).toBeLessThan(DRUID.reelingVine.stopShort + 1.5);
      const casts = dru.client.drainEvents().filter((e) => e.ev.type === 'cast' && e.ev.ability === 'reelingVine');
      expect(casts).toHaveLength(1);
      // And on the druid's screen the enemy stands where the server has them.
      const seen = dru.drawnUnit(f.id)!;
      expect(Math.hypot(seen.x - f.pos.x, seen.z - f.pos.z)).toBeLessThan(0.5);
    });
  }
});
