// The real thing, end to end: a match server listening on this machine and
// player games joining it over real WebSockets, in real time.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket as RawSocket } from 'ws';
import { NetClient } from '../../src/client/net/client';
import { PROTOCOL_VERSION, type RoomLook, SOCKET_PATH, type ServerStatus } from '../../src/sim/net/protocol';
import type { InputCmd } from '../../src/sim/types';
import { type MatchServer, listen } from '../listen';

let server: MatchServer;
let url = '';

beforeAll(async () => {
  server = await listen({ port: 0, host: '127.0.0.1', match: { idleBots: true } });
  url = `ws://127.0.0.1:${server.port}${SOCKET_PATH}`;
});

afterAll(async () => {
  await server.close();
});

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs a player's game loop for `seconds` of real time, as a browser would each frame. */
const play = async (client: NetClient, seconds: number, input: () => InputCmd): Promise<void> => {
  const end = performance.now() + seconds * 1000;
  let last = performance.now();
  while (performance.now() < end) {
    await wait(8);
    const now = performance.now();
    client.frame((now - last) / 1000, input);
    last = now;
  }
};

describe('a real server on this machine', () => {
  it('answers its status page', async () => {
    const status = (await (await fetch(`http://127.0.0.1:${server.port}/`)).json()) as { game: string; protocol: number };
    expect(status.game).toContain('Oathfire');
    expect(status.protocol).toBe(PROTOCOL_VERSION);
    expect(await (await fetch(`http://127.0.0.1:${server.port}/healthz`)).text()).toBe('ok');
  });

  it('tells the game what a room is playing by its code, names only open rooms on its status page, and answers only the game\'s pages', async () => {
    // A server of its own, so that the rooms opened here are no other test's business.
    const own = await listen({ port: 0, host: '127.0.0.1', match: { idleBots: true } });
    const web = `http://127.0.0.1:${own.port}`;
    const at = `ws://127.0.0.1:${own.port}${SOCKET_PATH}`;
    const mine = await NetClient.connect({ url: at, name: 'Ann', hero: 'templar', game: 'stronghold', map: 'bellgarth', bots: false });
    const open = await NetClient.connect({ url: at, name: 'Ben', hero: 'warrior', quick: true });
    try {
      // A friend's game asks after the code it was given, in any case, and is told what the room plays.
      const look = (await (await fetch(`${web}/room/${mine.room.toLowerCase()}`)).json()) as RoomLook;
      expect(look).toMatchObject({ code: mine.room, open: true, game: 'stronghold', map: 'bellgarth', people: 1, bots: false });
      expect(look.openSeats).toBeGreaterThan(0);
      expect(await (await fetch(`${web}/room/ZZZZZ`)).json()).toEqual({ code: 'ZZZZZ', open: false });
      expect((await fetch(`${web}/room/not-a-code`)).status).toBe(404);

      // Anyone may read the status page, so a private room's code, its only lock, is not on it.
      const status = (await (await fetch(web)).json()) as ServerStatus;
      const listed = status.rooms.map((r) => r.code).filter(Boolean);
      expect(listed).toContain(open.room);
      expect(listed).not.toContain(mine.room);
      expect(status.rooms.find((r) => !r.quick && r.game === 'stronghold')?.people).toBe(1);

      // The game's own pages may read the answers from the browser; anyone else's may not.
      const from = async (origin: string) => (await fetch(`${web}/room/${mine.room}`, { headers: { origin } })).headers.get('access-control-allow-origin');
      expect(await from('http://localhost:5173')).toBe('http://localhost:5173');
      expect(await from('https://somewhere-else.example')).toBeNull();
    } finally {
      mine.leave();
      open.leave();
      await own.close();
    }
  });

  // This one runs in real time, so a badly overloaded machine gets a second go.
  it('lets a player join, move, and bring a friend in by room code', { timeout: 20000, retry: 2 }, async () => {
    const ann = await NetClient.connect({ url, name: 'Ann', hero: 'templar' });
    expect(ann.room).toMatch(/^[A-Z2-9]{5}$/);
    expect(ann.me.hero!.heroId).toBe('templar');
    expect(ann.roster.length).toBe(10);
    expect(ann.world.units.length).toBe(10);

    const start = { ...ann.me.pos };
    const yaw = ann.me.yaw;
    await play(ann, 1.2, () => ({ moveX: 0, moveZ: 1, yaw, pitch: 0, buttons: 0 }));
    expect(Math.hypot(ann.me.pos.x - start.x, ann.me.pos.z - start.z)).toBeGreaterThan(3);
    expect(ann.stats.serverTick).toBeGreaterThan(30);

    let rosterSeen = 0;
    ann.onRoster = (roster) => {
      rosterSeen = roster.filter((s) => !s.bot).length;
    };
    const bob = await NetClient.connect({ url, name: 'Bob', hero: 'rogue', room: ann.room.toLowerCase() });
    expect(bob.room).toBe(ann.room);
    await Promise.all([
      play(ann, 0.8, () => ({ moveX: 0, moveZ: 0, yaw, pitch: 0, buttons: 0 })),
      play(bob, 0.8, () => ({ moveX: 1, moveZ: 0, yaw: bob.me.yaw, pitch: 0, buttons: 0 })),
    ]);
    expect(rosterSeen).toBe(2);
    expect(server.lobby.rooms.size).toBe(1);
    expect(server.lobby.playerCount).toBe(2);

    // Ann stood still, so her screen and the server agree to the millimetre; and she can see Bob moving.
    const room = server.lobby.rooms.get(ann.room)!;
    const annSeat = room.seats[ann.seat]!;
    expect(Math.hypot(ann.me.pos.x - annSeat.unit.pos.x, ann.me.pos.z - annSeat.unit.pos.z)).toBeLessThan(0.01);
    const bobOnAnnsScreen = ann.world.unit(room.seats[bob.seat]!.unit.id)!;
    expect(bobOnAnnsScreen.hero!.heroId).toBe('rogue');
    expect(Math.hypot(bobOnAnnsScreen.vel.x, bobOnAnnsScreen.vel.z)).toBeGreaterThan(2);
    expect(ann.stats.pingMs).toBeLessThan(250);

    bob.close();
    for (let i = 0; i < 30 && rosterSeen !== 1; i++) {
      await play(ann, 0.1, () => ({ moveX: 0, moveZ: 0, yaw, pitch: 0, buttons: 0 }));
    }
    expect(rosterSeen).toBe(1);
    ann.close();
    for (let i = 0; i < 30 && server.lobby.playerCount > 0; i++) await wait(100);
    expect(server.lobby.playerCount).toBe(0);
  });

  it('seats strangers together by Quick play, keeps a dropped seat, and lets a goodbye free it', { timeout: 20000, retry: 2 }, async () => {
    const still = (c: NetClient) => (): InputCmd => ({ moveX: 0, moveZ: 0, yaw: c.me.yaw, pitch: 0, buttons: 0 });
    const ann = await NetClient.connect({ url, name: 'Ann', hero: 'templar', quick: true, game: 'stronghold', map: 'bellgarth' });
    const bob = await NetClient.connect({ url, name: 'Bob', hero: 'rogue', quick: true, game: 'stronghold', map: 'bellgarth' });
    expect(ann.quick).toBe(true);
    expect(bob.room).toBe(ann.room);
    expect(bob.game).toBe('stronghold');
    const room = server.lobby.rooms.get(ann.room)!;
    expect(room.seats[bob.seat]!.team).not.toBe(room.seats[ann.seat]!.team);
    expect(ann.key.length).toBeGreaterThanOrEqual(16);
    expect(bob.key).not.toBe(ann.key);

    // Bob's connection drops without a word. His seat waits for him under his name.
    await play(bob, 0.3, still(bob));
    const seat = bob.seat;
    const unit = room.seats[seat]!.unit.id;
    bob.close();
    for (let i = 0; i < 30 && room.held === 0; i++) await play(ann, 0.1, still(ann));
    expect(room.held).toBe(1);
    expect(room.seats[seat]!.name).toBe('Bob');

    const back = await NetClient.connect({ url, name: 'Bob', hero: 'rogue', room: ann.room, key: bob.key });
    expect(back.seat).toBe(seat);
    expect(back.me.id).toBe(unit);
    expect(room.held).toBe(0);
    await play(back, 0.3, still(back));

    // Leaving on purpose says goodbye: the seat goes to a bot at once.
    back.leave();
    for (let i = 0; i < 30 && room.humans > 1; i++) await play(ann, 0.1, still(ann));
    expect(room.humans).toBe(1);
    expect(room.held).toBe(0);
    expect(room.seats[seat]!.name).not.toBe('Bob');
    ann.leave();
    for (let i = 0; i < 30 && server.lobby.playerCount > 0; i++) await wait(100);
    expect(server.lobby.playerCount).toBe(0);
  });

  it('opens a room again under its code for a game coming back to it after the server lost it', { timeout: 20000, retry: 2 }, async () => {
    const back = await NetClient.connect({
      url,
      name: 'Dee',
      hero: 'cleric',
      room: 'RV3KD',
      key: 'k'.repeat(20),
      reopenRoom: true,
      game: 'stronghold',
      map: 'bellgarth',
      team: 1,
    });
    expect(back.room).toBe('RV3KD');
    expect(back.game).toBe('stronghold');
    expect(back.map.id).toBe('bellgarth');
    expect(server.lobby.rooms.get('RV3KD')?.humans).toBe(1);
    back.leave();
  });

  it('moves a room of friends to the map they picked once its match is over, and seats them there again', { timeout: 20000, retry: 2 }, async () => {
    // A server of its own, so that the room's match can be ended here and now.
    const own = await listen({ port: 0, host: '127.0.0.1', match: { idleBots: true } });
    const at = `ws://127.0.0.1:${own.port}${SOCKET_PATH}`;
    const ann = await NetClient.connect({ url: at, name: 'Ann', hero: 'templar', game: 'emberRun', map: 'harrowmill' });
    try {
      expect(ann.picksNext).toBe(true);
      const code = ann.room;
      const still = (): InputCmd => ({ moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 });
      ann.askNext('stronghold', 'bellgarth');
      for (let i = 0; i < 100 && !ann.standing?.next; i++) await play(ann, 0.05, still);
      expect(ann.standing?.next).toEqual({ game: 'stronghold', map: 'bellgarth', by: 'Ann' });

      // The match is decided and its rest is over: the room goes, and the game is told where.
      const room = own.lobby.rooms.get(code)!;
      room.winner = 0;
      room.nextAt = room.tick + 1;
      for (let i = 0; i < 100 && !ann.moveTo; i++) await play(ann, 0.05, still);
      expect(ann.moveTo).toEqual({ game: 'stronghold', map: 'bellgarth' });
      expect(ann.dropped).toBe(false);
      // A friend asking after the code is told where it plays now.
      const look = (await (await fetch(`http://127.0.0.1:${own.port}/room/${code}`)).json()) as RoomLook;
      expect(look).toMatchObject({ code, open: true, game: 'stronghold', map: 'bellgarth' });

      // The game comes back under the code and its key, and is seated there on its side.
      const back = await NetClient.connect({ url: at, name: 'Ann', hero: 'templar', room: code, key: ann.key, reopenRoom: true, game: 'stronghold', map: 'bellgarth', bots: ann.bots, quick: ann.quick, team: 0 });
      expect(back.room).toBe(code);
      expect(back.game).toBe('stronghold');
      expect(back.map.id).toBe('bellgarth');
      back.leave();
    } finally {
      ann.leave();
      await own.close();
    }
  });

  it('opens a room with the bots playing as asked, and a friend there changes it for everyone', { timeout: 20000, retry: 2 }, async () => {
    const ann = await NetClient.connect({ url, name: 'Ann', hero: 'templar', game: 'emberRun', map: 'vowbridge', level: 'easy' });
    const ben = await NetClient.connect({ url, name: 'Ben', hero: 'cleric', room: ann.room });
    try {
      const still = (): InputCmd => ({ moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 });
      expect(ann.roomLevel).toEqual({ level: 'easy' });
      expect(ben.setsLevel).toBe(true);
      expect(server.lobby.rooms.get(ann.room)!.level).toBe('easy');
      ben.askLevel('hard');
      for (let i = 0; i < 100 && ann.roomLevel?.level !== 'hard'; i++) {
        await play(ann, 0.02, still);
        await play(ben, 0.02, still);
      }
      expect(ann.roomLevel).toEqual({ level: 'hard', by: 'Ben' });
      expect(server.lobby.rooms.get(ann.room)!.level).toBe('hard');
    } finally {
      ben.leave();
      ann.leave();
    }
  });

  it('passes a line of chat in a room of friends to the speaker\'s team, and one to all to everyone', { timeout: 20000, retry: 2 }, async () => {
    const ann = await NetClient.connect({ url, name: 'Ann', hero: 'templar', game: 'emberRun', map: 'vowbridge', team: 0 });
    const ben = await NetClient.connect({ url, name: 'Ben', hero: 'cleric', room: ann.room, team: 1 });
    try {
      const heard: Record<string, string[]> = { Ann: [], Ben: [] };
      ann.onSaid = (s) => heard.Ann!.push(`${s.all ? 'all' : 'team'} ${s.name}: ${s.text}`);
      ben.onSaid = (s) => heard.Ben!.push(`${s.all ? 'all' : 'team'} ${s.name}: ${s.text}`);
      const still = (): InputCmd => ({ moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 });
      expect(ann.chat).toBe(true);
      ann.say('On me', false);
      ann.say('  Good luck\u0007 all  ', true);
      for (let i = 0; i < 100 && (heard.Ben!.length < 1 || heard.Ann!.length < 2); i++) {
        await play(ann, 0.02, still);
        await play(ben, 0.02, still);
      }
      expect(heard.Ann).toEqual(['team Ann: On me', 'all Ann: Good luck all']);
      expect(heard.Ben).toEqual(['all Ann: Good luck all']);
    } finally {
      ben.leave();
      ann.leave();
    }
  });

  it('explains itself when a room code is wrong', async () => {
    await expect(NetClient.connect({ url, name: 'Cy', hero: 'cleric', room: 'QQQQQ' })).rejects.toThrow(/room/i);
  });

  it('turns away web pages it does not know and connections that never say hello properly', async () => {
    const outcome = (socket: RawSocket): Promise<string> =>
      new Promise((resolve) => {
        socket.on('open', () => resolve('open'));
        socket.on('error', () => resolve('refused'));
        socket.on('unexpected-response', () => resolve('refused'));
      });
    expect(await outcome(new RawSocket(url, { origin: 'https://somewhere-else.example' }))).toBe('refused');

    const local = new RawSocket(url, { origin: 'http://localhost:5173' });
    expect(await outcome(local)).toBe('open');
    const closed = new Promise<void>((resolve) => local.on('close', () => resolve()));
    local.send('this is not a hello');
    await closed;
    expect(server.lobby.playerCount).toBe(0);
  });
});
