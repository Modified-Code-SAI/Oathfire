// One player sending far more than a game ever does, to a real server on this machine: the server stops
// listening to them and lets go of them, and the rest of the room hears next to nothing of it.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket as RawSocket } from 'ws';
import { NetClient } from '../../src/client/net/client';
import { MSG, PROTOCOL_VERSION, SOCKET_PATH } from '../../src/sim/net/protocol';
import { ALLOWANCE, type MatchServer, listen } from '../listen';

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

/** Seats a bare connection in `room` and counts what the server sends it. */
const sit = async (room: string): Promise<{ socket: RawSocket; got: { messages: number }; gone: Promise<void> }> => {
  const socket = new RawSocket(url);
  const got = { messages: 0 };
  const gone = new Promise<void>((resolve) => socket.on('close', () => resolve()));
  await new Promise<void>((resolve) => socket.on('open', () => resolve()));
  const seated = new Promise<void>((resolve) => socket.once('message', () => resolve()));
  socket.on('message', () => got.messages++);
  socket.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, name: 'Flood', hero: 'warrior', body: null, room }));
  await seated;
  return { socket, got, gone };
};

describe('a player who sends far more than a game does', () => {
  it('cannot have the server tell the room its roster over and over', { timeout: 20000 }, async () => {
    const ann = await NetClient.connect({ url, name: 'Ann', hero: 'templar' });
    let rosters = 0;
    let closed = false;
    ann.onRoster = () => rosters++;
    ann.onClose = () => (closed = true);
    const flood = await sit(ann.room);
    await wait(100);
    ann.frame(0.1, () => ({ moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 }));
    rosters = 0;

    // Wearing another title is told to the whole room at once, each time. A game sends one when a title is clicked.
    for (let i = 0; i < 3000 && flood.socket.readyState === RawSocket.OPEN; i++) {
      flood.socket.send(JSON.stringify({ t: 'pick', hero: 'warrior', body: null, title: i % 2 === 0 ? 0 : -1 }));
    }
    await flood.gone;
    await wait(100);
    ann.frame(0.1, () => ({ moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 }));

    // What was let through is the allowance and no more; then the one leaving, once.
    expect(rosters).toBeGreaterThan(0);
    expect(rosters).toBeLessThanOrEqual(ALLOWANCE.texts.saved + 4);
    expect(closed).toBe(false);
    expect(server.lobby.rooms.get(ann.room)!.humans).toBe(1);
    ann.leave();
  });

  it('is answered only as far as the allowance goes, whatever is sent', { timeout: 20000 }, async () => {
    const ann = await NetClient.connect({ url, name: 'Ann', hero: 'templar' });
    let closed = false;
    ann.onClose = () => (closed = true);
    const flood = await sit(ann.room);
    await wait(100);
    const before = flood.got.messages;
    const ping = Buffer.alloc(9);
    ping[0] = MSG.PING;
    for (let i = 0; i < 5000 && flood.socket.readyState === RawSocket.OPEN; i++) flood.socket.send(ping);
    await flood.gone;
    // A pong for each ping let through, and a second or so of the match's own snapshots beside them.
    expect(flood.got.messages - before).toBeLessThan(ALLOWANCE.messages.saved + 200);
    ann.frame(0.1, () => ({ moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 }));
    expect(closed).toBe(false);
    ann.leave();
  });

  it('is not what a game playing at its fastest looks like', { timeout: 20000 }, async () => {
    // Ten seconds of a game's inputs and pings held back by a poor link and let go at once are still within it.
    const held = 10 * (60 + 1);
    expect(held).toBeLessThanOrEqual(ALLOWANCE.messages.saved + 10 * ALLOWANCE.messages.perSecond);
    expect(ALLOWANCE.messages.perSecond).toBeGreaterThanOrEqual(2 * 60);

    const flood = await sit((await NetClient.connect({ url, name: 'Ann', hero: 'templar' })).room);
    const ping = Buffer.alloc(9);
    ping[0] = MSG.PING;
    for (let i = 0; i < ALLOWANCE.messages.saved - 5; i++) flood.socket.send(ping);
    await wait(300);
    expect(flood.socket.readyState).toBe(RawSocket.OPEN);
    flood.socket.send('{"t":"bye"}');
    await flood.gone;
  });
});
