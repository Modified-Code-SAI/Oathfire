// The run out of base online: a hero who comes back in an objective match runs at double speed until they
// reach the objective or an enemy is near. The player's own game gives the run and ends it on the same tick
// as the server, judged by what the player sees, so the hero is never pulled back when it starts or ends.
// Heard of from the server, a round trip late, the end pulled the hero back 0.4 to 1.4 m.

import { beforeAll, describe, expect, it } from 'vitest';
import { HOME_RUN, giveHomeRun, running } from '../../src/sim/modes';
import { initPhysics } from '../../src/sim/physics';
import { BTN } from '../../src/sim/types';
import { TestNet } from './harness';

beforeAll(async () => {
  await initPhysics();
});

const STILL = { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 };

/**
 * Ann, on the given link, rides her Swift Steed mount down Vowbridge's deck and dismounts by firing
 * (or taking damage). Returns whether she dismounted cleanly and how many prediction corrections occurred.
 */
const rideAndDismount = async (latencyMs: number, jitterMs: number, trigger: 'fire' | 'damage'): Promise<{ dismounted: boolean; corrections: number }> => {
  const net = new TestNet({ game: 'stronghold', mapId: 'vowbridge', bots: false }, 5);
  const ann = await net.join('Ann', { latencyMs, jitterMs }, 60, 'warrior');
  const bob = await net.join('Bob', { latencyMs: 40, jitterMs: 5, team: 1 }, 60, 'rogue');
  const a = net.unitOf(ann), b = net.unitOf(bob);
  a.pos = { x: 0, y: 8.2, z: 28 };
  b.pos = { x: 0, y: 8.2, z: -20 };
  ann.input = { ...STILL };
  bob.input = { ...STILL };
  net.run(1.5);
  giveHomeRun(net.match.sim, a);
  net.run(1);
  expect(running(net.unitOf(ann))).toBe(true);

  const before = ann.client.stats.corrections;
  ann.input = { ...STILL, moveZ: 1 };
  net.run(1.2);
  expect(running(net.unitOf(ann))).toBe(true);
  if (trigger === 'fire') {
    ann.input = { ...STILL, moveZ: 1, buttons: BTN.FIRE };
    net.run(0.1);
    ann.input = { ...STILL, moveZ: 1 };
    net.run(0.6);
  } else {
    net.match.sim.damage(a, 50, b, 'throwingKnives', a.pos);
    net.run(0.8);
  }
  return { dismounted: !running(net.unitOf(ann)), corrections: ann.client.stats.corrections - before };
};

describe('the run out of base, online (Swift Steed Mount)', () => {
  for (const [latencyMs, jitterMs] of [
    [110, 25],
    [180, 40],
  ] as const) {
    it(`rides smoothly and dismounts cleanly on firing without pulling you back, on ${latencyMs} ms`, async () => {
      const { dismounted, corrections } = await rideAndDismount(latencyMs, jitterMs, 'fire');
      expect(dismounted).toBe(true);
      expect(corrections).toBe(0);
    });

    it(`dismounts when struck by an enemy, on ${latencyMs} ms`, async () => {
      const { dismounted } = await rideAndDismount(latencyMs, jitterMs, 'damage');
      expect(dismounted).toBe(true);
      expect(HOME_RUN.speed).toBe(1.65);
    });

    it(`starts the moment you come back, on ${latencyMs} ms`, async () => {
      const net = new TestNet({ game: 'stronghold', mapId: 'vowbridge', bots: false }, 5);
      const ann = await net.join('Ann', { latencyMs, jitterMs }, 60, 'warrior');
      const bob = await net.join('Bob', { latencyMs: 40, jitterMs: 5, team: 1 }, 60, 'rogue');
      const a = net.unitOf(ann), b = net.unitOf(bob);
      b.pos = { x: 0, y: 8.2, z: -55 };
      ann.input = { ...STILL, moveZ: 1 };
      bob.input = { ...STILL };
      net.run(1);
      net.match.sim.damage(a, 1e6, b, 'cinderBolt', a.pos);
      for (let i = 0; i < 200 && !net.unitOf(ann).alive; i++) net.run(0.05);
      expect(net.unitOf(ann).alive).toBe(true);

      // Ann holds the key down through it all, and rides out of the gate.
      const before = ann.client.stats.corrections;
      let hasted = 0;
      ann.onFrame = () => {
        if (running(net.unitOf(ann))) hasted++;
      };
      net.run(1.2);
      expect(hasted).toBeGreaterThan(60);
      expect(ann.client.stats.corrections - before).toBe(0);
    });
  }
});
