// The connection warning in the corner (src/client/net/linkWatch.ts), read from a real player's game over links of
// different kinds: nothing on a sound one, and the right warning on a poor one.

import { beforeAll, describe, expect, it } from 'vitest';
import { LinkWatch } from '../../src/client/net/linkWatch';
import { initPhysics } from '../../src/sim/physics';
import { type LinkOptions, TestNet } from './harness';

beforeAll(async () => {
  await initPhysics();
});

/** What share of frames over `seconds` showed each warning, on a link like `link`. */
const shares = async (link: LinkOptions, seconds: number): Promise<Record<string, number>> => {
  const net = new TestNet({ idleBots: false, game: 'emberRun', mapId: 'harrowmill', minutes: 30 }, 3);
  const ann = await net.join('Ann', link, 60, 'warrior');
  ann.input = { ...ann.input, moveZ: 1 };
  net.run(3);
  const watch = new LinkWatch();
  const count: Record<string, number> = {};
  let frames = 0;
  ann.onFrame = () => {
    frames++;
    const key = watch.read(net.time, ann.client.stats)?.trouble ?? 'none';
    count[key] = (count[key] ?? 0) + 1;
  };
  net.run(seconds);
  return Object.fromEntries(Object.entries(count).map(([k, v]) => [k, v / frames]));
};

describe('the connection warning over real links', () => {
  it('says nothing over a good home connection', async () => {
    for (const link of [{ latencyMs: 20, jitterMs: 2 }, { latencyMs: 60, jitterMs: 10 }]) {
      expect(await shares(link, 40)).toEqual({ none: 1 });
    }
  });

  it('says the ping is high on a link to the other side of the world', async () => {
    const seen = await shares({ latencyMs: 230, jitterMs: 20 }, 20);
    expect(seen.slow).toBeGreaterThan(0.95);
  });

  // The links below stop at random times, drawn from the same numbers as everything else in the match, so any
  // change to how a match plays (bots, rules) moves when they stop. Each is set well past the warning's own line,
  // so that the share seen stays clear of the mark whatever the draw: over eight draws, 0.26 to 0.49 of the time
  // stalled for the first, and 0.64 to 0.89 unsteady for the second. One set at the line failed on the draw after
  // the bots learned to back off to their healers (PR 179), though the warning itself had not changed.
  it('says the link has stalled while it stops dead, and not that the server is far away', async () => {
    const seen = await shares({ latencyMs: 60, jitterMs: 10, stalls: { everyMs: 3000, ms: 1200 } }, 30);
    expect(seen.stalled).toBeGreaterThan(0.15);
    expect(seen.slow ?? 0).toBe(0);
  });

  it('calls a link that keeps hiccuping unsteady', async () => {
    const seen = await shares({ latencyMs: 80, jitterMs: 20, stalls: { everyMs: 1500, ms: 500 } }, 30);
    expect(seen.unsteady).toBeGreaterThan(0.5);
    expect(seen.slow ?? 0).toBe(0);
  });
});
