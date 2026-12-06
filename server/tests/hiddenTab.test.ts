// An online match in a tab the player has put away. A hidden tab draws no frames, but the server goes on sending
// it the match, sixty messages a second. They used to wait, every one, for the next frame: ten minutes away left
// 36,000 of them and megabytes of memory, all worked through in the first frame back, which held the screen
// still for seconds (an hour away, for the best part of half a minute). Now a game that is not drawing takes
// them in as they come, so nothing piles up and coming back costs an ordinary frame.

import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_RATE } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { TestNet, type TestPlayer } from './harness';

beforeAll(async () => {
  await initPhysics();
});

/** What a player's game is holding that only a drawn frame takes away. */
const waiting = (p: TestPlayer): { messages: number; unplayed: number; events: number } => {
  const client = p.client as unknown as { inbox: unknown[]; remote: { waiting: unknown[] }; events: unknown[] };
  return { messages: client.inbox.length, unplayed: client.remote.waiting.length, events: client.events.length };
};

describe('an online match in a hidden tab', () => {
  it('does not pile up while nothing is drawn, and comes back in an ordinary frame', async () => {
    // A busy room: bots fight on both sides while Ann is away.
    const net = new TestNet({ idleBots: false, game: 'emberRun', mapId: 'harrowmill', minutes: 30 });
    const ann = await net.join('Ann', { latencyMs: 60, jitterMs: 10 }, 60, 'warrior');
    ann.input = { ...ann.input, moveZ: 1 };
    net.run(4);
    const playing = waiting(ann);
    expect(playing.messages).toBeLessThan(10);

    // Two minutes with the tab hidden: 7,200 messages arrive, and no frame is drawn.
    const away = 120;
    ann.frozenUntil = net.time + away * 1000;
    let most = { messages: 0, unplayed: 0, events: 0 };
    for (let s = 0; s < away - 1; s++) {
      net.run(1);
      const now = waiting(ann);
      most = { messages: Math.max(most.messages, now.messages), unplayed: Math.max(most.unplayed, now.unplayed), events: Math.max(most.events, now.events) };
    }
    // Never more than a few seconds' worth held, however long the tab stays hidden.
    expect(most.messages).toBeLessThanOrEqual(TICK_RATE * 2 + 1);
    expect(most.unplayed).toBeLessThanOrEqual(TICK_RATE * 5);
    expect(most.events).toBeLessThanOrEqual(600);

    // Back: the first frame has no more to take in than a short stutter leaves, and the game is where the server is.
    const taken: number[] = [];
    const client = ann.client as unknown as { snapshot(data: Uint8Array, at: number): void };
    const snapshot = client.snapshot.bind(client);
    let inFrame = 0;
    client.snapshot = (data, at) => {
      inFrame++;
      snapshot(data, at);
    };
    ann.onFrame = () => {
      taken.push(inFrame);
      inFrame = 0;
    };
    ann.input = { ...ann.input, moveZ: 0 };
    // Where the server has had everyone over the last quarter of a second: a game draws others a moment behind the
    // server, so one sent back to base in that moment is still drawn where they fell.
    const lately = new Map<number, { x: number; z: number }[]>();
    for (let k = 0; k < 180; k++) {
      net.run(1 / 60);
      if (k < 165) continue;
      for (const u of net.match.sim.units) {
        if (!lately.has(u.id)) lately.set(u.id, []);
        lately.get(u.id)!.push({ x: u.pos.x, z: u.pos.z });
      }
    }
    expect(taken.length).toBeGreaterThan(100);
    expect(Math.max(...taken)).toBeLessThanOrEqual(TICK_RATE * 2 + 1);
    // Within a few centimetres: the game runs a few ticks ahead of the server, and an enemy who walks into a hero
    // standing still eases them aside before the game hears of it. A game still working through the time away was
    // left where the hero stood minutes before, metres off.
    const here = ann.client.me.pos, there = net.unitOf(ann).pos;
    expect(Math.hypot(here.x - there.x, here.y - there.y, here.z - there.z)).toBeLessThan(0.25);
    // Others are drawn where the server has them now, not where they were two minutes ago.
    for (const u of net.match.sim.units) {
      if (u.id === ann.client.me.id || !u.hero || !u.alive) continue;
      const seen = ann.drawnUnit(u.id);
      expect(seen).not.toBeNull();
      const near = Math.min(...(lately.get(u.id) ?? [u.pos]).map((at) => Math.hypot(seen!.x - at.x, seen!.z - at.z)));
      expect(near).toBeLessThan(3);
    }
    // And the game carries on as before: inputs on time, no corrections while standing still.
    const late = ann.player.lateInputs;
    ann.input = { ...ann.input, moveX: 1 };
    net.run(4);
    expect(ann.player.lateInputs - late).toBeLessThanOrEqual(1);
    expect(waiting(ann).messages).toBeLessThan(10);
  });

  it('has everyone who arrived meanwhile ready to be drawn in the first frame back', async () => {
    // Raising a map holds the page still for some seconds with the match already arriving. Whoever came into it
    // meanwhile must be whole in the very first frame after, even one in which no time has passed: the replay
    // recorder reads where each hero is and where they were, and a hero without the second broke that frame.
    const net = new TestNet({ idleBots: false });
    const ann = await net.join('Ann', { latencyMs: 60, jitterMs: 10 }, 60, 'warrior');
    net.run(2);
    ann.frozenUntil = net.time + 60_000;
    net.run(0.5);
    const bob = await net.join('Bob', { latencyMs: 40, jitterMs: 5, team: 1 }, 60, 'druid');
    net.run(3);
    ann.client.frame(0, () => ann.input);
    const bobSeen = ann.client.world.unit(net.unitOf(bob).id);
    expect(bobSeen).toBeDefined();
    for (const u of ann.client.world.units) {
      expect(Number.isFinite(u.pos.x + u.pos.y + u.pos.z), `unit ${u.id} has a place`).toBe(true);
      expect(u.prevPos, `unit ${u.id} has a place a step ago`).toBeDefined();
      expect(Number.isFinite(u.prevPos.x + u.prevPos.y + u.prevPos.z), `unit ${u.id} has a place a step ago`).toBe(true);
    }
  });

  it('still shows what happened in the last moment before a short stutter ends', async () => {
    // A freeze of the kind a busy machine has: well short of what counts as being away. Nothing is let go.
    const net = new TestNet({ idleBots: false });
    const ann = await net.join('Ann', { latencyMs: 60, jitterMs: 10 }, 60, 'warrior');
    net.run(3);
    ann.frozenUntil = net.time + 1500;
    net.run(1.4);
    expect(waiting(ann).messages).toBeGreaterThan(60);
    net.run(2);
    expect(waiting(ann).messages).toBeLessThan(10);
  });
});
