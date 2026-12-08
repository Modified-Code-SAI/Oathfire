// A player who is in the room but sends nothing: their tab is put away, or their machine has gone to sleep. Their
// hero used to stand where it was, a free defeat for the other team and one fewer for their own, for as long as
// the connection lasted. Now the seat's bot plays it for them after a few seconds, and they have it back the moment
// their game sends again, over the same connection, with nothing to reconnect. Gone for minutes, they are let go
// as after a dropped link, and the seat is kept for their game to take back once they are there again.

import { beforeAll, describe, expect, it } from 'vitest';
import { OnlineSession } from '../../src/client/match/online';
import { TICK_RATE } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { AWAY_LET_GO_TICKS, AWAY_TICKS, IDLE_LET_GO_MESSAGE, IDLE_LET_GO_TICKS, IDLE_TICKS } from '../match';
import { TestNet, type TestPlayer } from './harness';

beforeAll(async () => {
  await initPhysics();
});

const absent = (net: TestNet, p: TestPlayer): boolean => net.match.roster().find((s) => s.seat === p.player.seat.index)?.absent === true;

/** True once a player's game has taken its connection to have ended. */
const ended = (p: TestPlayer): boolean => (p.client as unknown as { closed: boolean }).closed;

const apart = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe('a player who is away', () => {
  it('has the seat\'s bot play their hero while their tab is put away, and gets it straight back', async () => {
    const net = new TestNet({ idleBots: false, minutes: 30 });
    const ann = await net.join('Ann', { latencyMs: 60, jitterMs: 10 }, 60, 'warrior');
    const room = new OnlineSession({ mode: 'online', hero: 'warrior', body: 'male' }, ann.client);
    net.run(3);
    expect(absent(net, ann)).toBe(false);

    // The tab is put away for twenty seconds: no frame is drawn, so nothing is sent.
    const hero = net.unitOf(ann);
    const leftAt = { ...hero.pos };
    ann.frozenUntil = net.time + 20_000;
    // A few seconds is a stutter, not an absence: the hero stands and waits, as before.
    net.run((AWAY_TICKS / TICK_RATE) * 0.8);
    expect(absent(net, ann)).toBe(false);
    expect(apart(hero.pos, leftAt)).toBeLessThan(0.05);
    // Past that, the bot has it. Teammates see it in the room's list.
    net.run(2);
    expect(absent(net, ann)).toBe(true);
    let travelled = 0;
    let last = { ...hero.pos };
    for (let i = 0; i < 120; i++) {
      net.run(0.1);
      travelled += Math.hypot(hero.pos.x - last.x, hero.pos.z - last.z);
      last = { ...hero.pos };
    }
    expect(travelled).toBeGreaterThan(5);
    // Still in the room, over the connection it always had.
    expect(net.match.humans).toBe(1);
    expect(ann.connections).toBe(1);
    expect(ended(ann)).toBe(false);

    // Back. Her first inputs take the hero from the bot: it goes where she sends it, at once.
    net.run(20 - (AWAY_TICKS / TICK_RATE) * 0.8 - 2 - 12 + 0.05);
    ann.input = { ...ann.input, moveX: 0, moveZ: 0, buttons: 0 };
    net.run(0.25);
    expect(absent(net, ann)).toBe(false);
    // She is back wherever the bot had her hero, often in a fight. The other bots are stilled now, so that no blow of
    // theirs moves it while this watches it go only where she sends it. One still on its way when stilled comes to a
    // stop within the second, and may stop against her and nudge her aside: the watch starts once they are all still.
    (net.match as unknown as { idleBots: boolean }).idleBots = true;
    net.run(1.5);
    const stood = { ...hero.pos };
    net.run(1);
    expect(apart(hero.pos, stood)).toBeLessThan(0.05);
    // Her game shows the hero where the server has it, with no more than the one jump back to it.
    net.run(1.5);
    expect(apart(ann.client.me.pos, hero.pos)).toBeLessThan(0.05);
    // And she is told, once, why it is not where she left it.
    room.sync();
    expect(room.takeHandedBack()).toBe(true);
    expect(room.takeHandedBack()).toBe(false);
    expect(ann.connections).toBe(1);
  });

  it('is not stood in for while their game sends, even with the menu up and the hero standing still', async () => {
    const net = new TestNet({ idleBots: false });
    const ann = await net.join('Ann', { latencyMs: 120, jitterMs: 30, loss: 0.01 }, 60, 'warrior');
    // Standing still: every frame still sends an input saying so.
    for (let s = 0; s < 30; s++) {
      net.run(1);
      expect(absent(net, ann)).toBe(false);
    }
    expect(ann.player.quietTicks).toBeLessThan(AWAY_TICKS);
  });

  it('has the bot play for a player who touches nothing for long, and hands the hero back the moment they move', async () => {
    const net = new TestNet({ idleBots: false, minutes: 30 });
    const ann = await net.join('Ann', { latencyMs: 60, jitterMs: 10 }, 60, 'warrior');
    ann.input = { ...ann.input, moveZ: 1 };
    net.run(2);
    // Walked away from the page: it still sends every frame, saying nothing is pressed or moved.
    ann.input = { ...ann.input, moveX: 0, moveZ: 0, buttons: 0 };
    // A long wait after a defeat, its replay and the scoreboard are not idleness.
    net.run((IDLE_TICKS / TICK_RATE) * 0.9);
    expect(absent(net, ann)).toBe(false);
    net.run((IDLE_TICKS / TICK_RATE) * 0.2);
    expect(absent(net, ann)).toBe(true);
    const hero = net.unitOf(ann);
    const from = { ...hero.pos };
    net.run(8);
    expect(apart(hero.pos, from)).toBeGreaterThan(1);
    // A nudge of the mouse, and the hero is theirs again, over the connection it always had.
    ann.input = { ...ann.input, yaw: ann.input.yaw + 0.3 };
    net.run(0.25);
    expect(absent(net, ann)).toBe(false);
    expect(ann.connections).toBe(1);
  });

  it('lets a player idle for minutes in Quick play go, telling them why, and their game does not come back by itself', async () => {
    const net = new TestNet({ idleBots: false, quick: true, minutes: 30 });
    const ann = await net.join('Ann', { latencyMs: 60, jitterMs: 10 }, 60, 'warrior');
    let told = '';
    ann.client.onClose = (message: string) => (told = message);
    ann.input = { ...ann.input, moveZ: 1 };
    net.run(1);
    ann.input = { ...ann.input, moveZ: 0 };
    net.run(IDLE_LET_GO_TICKS / TICK_RATE - 3);
    expect(net.match.humans).toBe(1);
    expect(absent(net, ann)).toBe(true);
    net.run(5);
    expect(net.match.humans).toBe(0);
    expect(told).toBe(IDLE_LET_GO_MESSAGE);
    expect(ended(ann)).toBe(true);
    expect(ann.client.dropped).toBe(false);
    net.run(5);
    expect(ann.connections).toBe(1);
  });

  it('keeps an idle player in a room of friends, with the bot playing for them', async () => {
    const net = new TestNet({ idleBots: false, minutes: 30 });
    const ann = await net.join('Ann', { latencyMs: 60 }, 60, 'warrior');
    net.run(IDLE_LET_GO_TICKS / TICK_RATE + 10);
    expect(net.match.humans).toBe(1);
    expect(absent(net, ann)).toBe(true);
    expect(ended(ann)).toBe(false);
  });

  it('rides out a stall on a poor link without the bot taking over', async () => {
    // A link that stops dead for three seconds now and then: the worst the game rides out.
    const net = new TestNet({ idleBots: false });
    const ann = await net.join('Ann', { latencyMs: 80, jitterMs: 20, stalls: { everyMs: 8000, ms: 3000 } }, 60, 'warrior');
    let ever = false;
    for (let i = 0; i < 300; i++) {
      net.run(0.1);
      ever ||= absent(net, ann);
    }
    expect(ever).toBe(false);
  });

  it('leaves the hero standing in a room without bots, as before', async () => {
    const net = new TestNet({ bots: false });
    const ann = await net.join('Ann', { latencyMs: 60 }, 60, 'warrior');
    net.run(2);
    const hero = net.unitOf(ann);
    const leftAt = { ...hero.pos };
    ann.frozenUntil = net.time + 15_000;
    net.run(12);
    expect(absent(net, ann)).toBe(false);
    expect(apart(hero.pos, leftAt)).toBeLessThan(0.05);
  });

  it('lets go of a player away for minutes, keeping their seat, and their game takes it back once they are there', async () => {
    const net = new TestNet({ idleBots: false, minutes: 30 });
    const ann = await net.join('Ann', { latencyMs: 60, jitterMs: 10 }, 60, 'warrior');
    net.run(2);
    const key = ann.client.key;
    const away = AWAY_LET_GO_TICKS / TICK_RATE;
    ann.frozenUntil = net.time + (away + 30) * 1000;
    // Just short of it, still in the room, the bot playing for them.
    net.run(away - 2);
    expect(net.match.humans).toBe(1);
    expect(absent(net, ann)).toBe(true);
    // Then let go: the seat is kept, with the bot covering under their name, and their game is told the link closed.
    net.run(4);
    expect(net.match.humans).toBe(0);
    expect(net.match.held).toBe(1);
    expect(net.match.roster().find((s) => s.seat === ann.player.seat.index)).toMatchObject({ name: 'Ann', away: true });
    expect(ended(ann)).toBe(true);
    expect(ann.client.dropped).toBe(true);
    // Back, their game asks for the seat by its key, as after any dropped link, and has it.
    const seatIndex = ann.player.seat.index;
    const back = await net.join('Ann', { latencyMs: 60, jitterMs: 10, key }, 60, 'warrior');
    expect(back.player.seat.index).toBe(seatIndex);
    expect(net.match.held).toBe(0);
    net.run(1);
    expect(absent(net, back)).toBe(false);
  });

  it('hands the hero back to a game that wakes and comes back over a new connection before the old one is let go', async () => {
    // A machine asleep for nearly three minutes: on waking, its game takes the old link to have dropped and asks for
    // the seat by its key, while the server still holds the old connection, with the bot playing for them.
    const net = new TestNet({ idleBots: false, minutes: 30 });
    const ann = await net.join('Ann', { latencyMs: 60, jitterMs: 10 }, 60, 'warrior');
    net.run(2);
    const key = ann.client.key;
    const seatIndex = ann.player.seat.index;
    ann.frozenUntil = Infinity;
    net.run(AWAY_LET_GO_TICKS / TICK_RATE - 1);
    expect(absent(net, ann)).toBe(true);
    const back = await net.join('Ann', { latencyMs: 60, jitterMs: 10, key }, 60, 'warrior');
    expect(back.player.seat.index).toBe(seatIndex);
    // Not let go a moment later for what the old connection last carried, and the bot has stepped out.
    net.run(5);
    expect(net.match.humans).toBe(1);
    expect(absent(net, back)).toBe(false);
    const hero = net.unitOf(back);
    // Felled while the bot played for them, the hero is back at home first: the watch starts once it is up there.
    if (!hero.alive) {
      for (let s = 0; s < 40 && !hero.alive; s++) net.run(0.5);
      net.run(0.5);
    }
    // It stands: no bot walks it on. Watched by its own speed, not by where it is, as an enemy who runs into a hero
    // standing still eases them aside a little without their walking a step. An enemy's blow may knock it back, so
    // that moment, and the quarter second it takes to come to rest, is left out.
    const sim = net.match.sim;
    let watched = 0;
    for (let k = 0; k < TICK_RATE; k++) {
      net.run(1 / TICK_RATE);
      if (sim.tick < hero.knockUntil + TICK_RATE / 4) continue;
      watched++;
      expect(Math.hypot(hero.vel.x, hero.vel.z)).toBeLessThan(0.05);
    }
    expect(watched).toBeGreaterThan(TICK_RATE / 2);
  });

  it('is not let go of while their game sends, however long they stand still', async () => {
    const net = new TestNet({ idleBots: false, minutes: 30 });
    const ann = await net.join('Ann', { latencyMs: 60 }, 60, 'warrior');
    net.run(AWAY_LET_GO_TICKS / TICK_RATE + 10);
    expect(net.match.humans).toBe(1);
    expect(ended(ann)).toBe(false);
  });
});
