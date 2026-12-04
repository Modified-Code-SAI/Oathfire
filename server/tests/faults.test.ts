// When something breaks on the server, only what broke is closed. A room whose step fails is closed with its
// players told, and the other rooms play on. A fault while handling one player's message lets go of that player,
// and the server keeps running for everyone else.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket as RawSocket } from 'ws';
import { NetClient } from '../../src/client/net/client';
import { type Hello, PROTOCOL_VERSION, REFUSALS, SOCKET_PATH, type ServerText } from '../../src/sim/net/protocol';
import { initPhysics } from '../../src/sim/physics';
import { type MatchServer, listen } from '../listen';
import { Lobby } from '../lobby';
import type { Connection, Match } from '../match';

beforeAll(async () => {
  await initPhysics();
});

interface Wire extends Connection {
  texts: ServerText[];
  closed: boolean;
}

const wire = (): Wire => {
  const w: Wire = {
    texts: [],
    closed: false,
    backlog: 0,
    send: (data) => {
      if (typeof data === 'string') w.texts.push(JSON.parse(data) as ServerText);
    },
    close: () => {
      w.closed = true;
    },
  };
  return w;
};

const hello = (extra: Partial<Hello> = {}): Hello => ({ t: 'hello', v: PROTOCOL_VERSION, name: 'Ada', hero: 'templar', body: null, room: null, ...extra });

/** Breaks a room: from now on its rules fail on every step. */
const breakRules = (match: Match): void => {
  (match as unknown as { sim: { step(): void } }).sim.step = () => {
    throw new Error('the rules broke');
  };
};

describe('a room that breaks', () => {
  it('is closed with its players told, while the other rooms play on', () => {
    const log: string[] = [];
    const lobby = new Lobby({ match: { idleBots: true }, log: (line) => log.push(line) });
    const ada = wire(), bea = wire();
    const broken = lobby.enter(ada, hello())!;
    const sound = lobby.enter(bea, hello({ name: 'Bea' }))!;
    expect(lobby.rooms.size).toBe(2);
    for (let i = 0; i < 5; i++) lobby.step();
    const before = sound.match.tick;

    breakRules(broken.match);
    expect(() => lobby.step()).not.toThrow();

    // The broken room has gone, and its player was told why in words they can read.
    expect(lobby.rooms.has(broken.match.code)).toBe(false);
    expect(ada.closed).toBe(true);
    expect(ada.texts.at(-1)).toEqual({ t: 'error', code: 'room-broke', message: REFUSALS['room-broke'] });
    expect(broken.match.humans).toBe(0);
    // What broke, and where, is written up for whoever looks after the server.
    expect(log).toHaveLength(1);
    expect(log[0]).toContain(broken.match.code);
    expect(log[0]).toContain('the rules broke');

    // The other room never noticed.
    expect(lobby.rooms.get(sound.match.code)).toBe(sound.match);
    expect(sound.match.tick).toBe(before + 1);
    for (let i = 0; i < 5; i++) lobby.step();
    expect(sound.match.tick).toBe(before + 6);
    expect(bea.closed).toBe(false);
    expect(bea.texts.some((t) => t.t === 'error')).toBe(false);
    expect(log).toHaveLength(1);

    // A player of the broken room who asks for anything more is ignored rather than breaking something else.
    expect(() => broken.match.leave(broken.player)).not.toThrow();
    expect(() => broken.match.drop(broken.player)).not.toThrow();
    lobby.dispose();
  });
});

describe('a fault while handling one player, on a real server', () => {
  let server: MatchServer;
  let url = '';
  const log: string[] = [];
  /** Set to fail the seating of the next signed-in newcomer. */
  let failSeating = false;

  beforeAll(async () => {
    server = await listen({
      port: 0,
      host: '127.0.0.1',
      match: { idleBots: true },
      log: (line) => log.push(line),
      // Stands in for the check of a signed-in player's save: everything is taken as sent.
      accounts: {
        check: async (asked) => {
          const { token: _token, ...plain } = asked;
          return plain;
        },
      },
    });
    url = `ws://127.0.0.1:${server.port}${SOCKET_PATH}`;
    const enter = server.lobby.enter.bind(server.lobby);
    server.lobby.enter = (conn, asked) => {
      if (failSeating) throw new Error('the seating broke');
      return enter(conn, asked);
    };
  });

  afterAll(async () => {
    await server.close();
  });

  const closed = (socket: RawSocket): Promise<void> => new Promise((resolve) => socket.on('close', () => resolve()));
  const opened = (socket: RawSocket): Promise<void> => new Promise((resolve) => socket.on('open', () => resolve()));
  const alive = async (): Promise<boolean> => (await (await fetch(`http://127.0.0.1:${server.port}/healthz`)).text()) === 'ok';

  it('lets go of that player and keeps running for everyone else', { timeout: 20000 }, async () => {
    const ann = await NetClient.connect({ url, name: 'Ann', hero: 'templar' });
    const room = server.lobby.rooms.get(ann.room)!;

    // Bob's change of hero hits a fault in the room.
    const bob = new RawSocket(url);
    await opened(bob);
    const seated = new Promise<void>((resolve) => bob.once('message', () => resolve()));
    bob.send(JSON.stringify(hello({ name: 'Bob', room: ann.room })));
    await seated;
    expect(room.humans).toBe(2);
    const pick = room.pick.bind(room);
    room.pick = () => {
      throw new Error('the pick broke');
    };
    const gone = closed(bob);
    bob.send(JSON.stringify({ t: 'pick', hero: 'rogue' }));
    await gone;
    room.pick = pick;
    expect(log.some((line) => line.includes('Bob') && line.includes('the pick broke'))).toBe(true);

    // The server is still up, Ann is still in her room, and a newcomer can still join it.
    expect(await alive()).toBe(true);
    expect(server.lobby.rooms.get(ann.room)).toBe(room);
    const cy = await NetClient.connect({ url, name: 'Cy', hero: 'cleric', room: ann.room });
    expect(cy.room).toBe(ann.room);
    cy.leave();
    ann.leave();
  });

  it('survives a fault while a signed-in newcomer is being seated', { timeout: 20000 }, async () => {
    failSeating = true;
    const dee = new RawSocket(url);
    await opened(dee);
    const gone = closed(dee);
    dee.send(JSON.stringify(hello({ name: 'Dee', token: 'a-sign-in-token' })));
    await gone;
    failSeating = false;
    expect(log.some((line) => line.includes('a newcomer') && line.includes('the seating broke'))).toBe(true);

    expect(await alive()).toBe(true);
    const eve = await NetClient.connect({ url, name: 'Eve', hero: 'templar' });
    expect(eve.room).toMatch(/^[A-Z2-9]{5}$/);
    eve.leave();
  });
});
