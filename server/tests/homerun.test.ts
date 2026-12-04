// The run out of base online: a hero who comes back in an objective match runs at double speed until they
// reach the objective or an enemy is near. The player's own game gives the run and ends it on the same tick
// as the server, judged by what the player sees, so the hero is never pulled back when it starts or ends.
// Heard of from the server, a round trip late, the end pulled the hero back 0.4 to 1.4 m.

import { beforeAll, describe, expect, it } from 'vitest';
import { HOME_RUN, giveHomeRun, running } from '../../src/sim/modes';
import { initPhysics } from '../../src/sim/physics';
import { TestNet } from './harness';

beforeAll(async () => {
  await initPhysics();
});

const STILL = { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 };

/**
 * Ann, on the given link, runs down Vowbridge's deck toward its ring with the run on. Vowbridge's deck runs
 * straight to the ring, so she is still running hard when the run ends. Bob, an enemy on a quick link, stands
 * at `bobZ` on the deck, coming her way if `bobWalks`, so that where Ann sees him is not where he is. Returns
 * where along the deck her run ended, and how many times her game was put right from then on.
 */
const runDown = async (latencyMs: number, jitterMs: number, bobZ: number, bobWalks: boolean): Promise<{ endedAt: number | null; corrections: number }> => {
  const net = new TestNet({ game: 'stronghold', mapId: 'vowbridge', bots: false }, 5);
  const ann = await net.join('Ann', { latencyMs, jitterMs }, 60, 'warrior');
  const bob = await net.join('Bob', { latencyMs: 40, jitterMs: 5, team: 1 }, 60, 'rogue');
  const a = net.unitOf(ann), b = net.unitOf(bob);
  a.pos = { x: 0, y: 8.2, z: 28 };
  b.pos = { x: 0, y: 8.2, z: bobZ };
  ann.input = { ...STILL };
  bob.input = { ...STILL };
  net.run(1.5);
  giveHomeRun(net.match.sim, a);
  net.run(1);
  expect(running(net.unitOf(ann))).toBe(true);

  const before = ann.client.stats.corrections;
  let endedAt: number | null = null;
  ann.onFrame = () => {
    if (endedAt === null && !running(net.unitOf(ann))) endedAt = net.unitOf(ann).pos.z;
  };
  ann.input = { ...STILL, moveZ: 1 };
  if (bobWalks) bob.input = { ...STILL, yaw: Math.PI, moveZ: 1 };
  net.run(3);
  return { endedAt, corrections: ann.client.stats.corrections - before };
};

describe('the run out of base, online', () => {
  for (const [latencyMs, jitterMs] of [
    [110, 25],
    [180, 40],
  ] as const) {
    it(`ends at the ring without pulling you back, on ${latencyMs} ms`, async () => {
      const { endedAt, corrections } = await runDown(latencyMs, jitterMs, -55, false);
      expect(endedAt).not.toBeNull();
      expect(endedAt!).toBeLessThan(HOME_RUN.objectiveNear);
      expect(corrections).toBe(0);
    });

    it(`ends with an enemy near, as you see him, without pulling you back, on ${latencyMs} ms`, async () => {
      // From a few places, so that the moment he comes near falls in different places between the checks.
      for (const bobZ of [-5, -6, -7, -8]) {
        const { endedAt, corrections } = await runDown(latencyMs, jitterMs, bobZ, true);
        expect(endedAt, `Bob from ${bobZ}`).not.toBeNull();
        expect(endedAt!, `Bob from ${bobZ}`).toBeGreaterThan(HOME_RUN.objectiveNear + 2);
        expect(corrections, `Bob from ${bobZ}`).toBe(0);
      }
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

      // Ann holds the key down through it all, and runs out of the gate.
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
