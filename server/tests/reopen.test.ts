// A room after the server was updated or restarted. The rooms live in the server's memory, so its next run has none,
// and everyone coming back to theirs used to be told it had closed and sent to the menu, friends scattered. Now the
// first back asks for it to be opened again under its code, played for what it was, and the rest come back into it:
// the match starts afresh, among the same people, on the same sides. Only someone who was in it can, with its key.

import { beforeAll, describe, expect, it } from 'vitest';
import { NetClient } from '../../src/client/net/client';
import type { Transport } from '../../src/client/net/transport';
import { initPhysics } from '../../src/sim/physics';
import { type Hello, PROTOCOL_VERSION, type ServerText, type Welcome } from '../../src/sim/net/protocol';
import { Lobby } from '../lobby';
import type { Connection } from '../match';
import { seeded } from './harness';

beforeAll(async () => {
  await initPhysics();
});

interface Wire extends Connection {
  texts: ServerText[];
}

const wire = (): Wire => {
  const w: Wire = {
    texts: [],
    backlog: 0,
    send: (data) => {
      if (typeof data === 'string') w.texts.push(JSON.parse(data) as ServerText);
    },
    close: () => {},
  };
  return w;
};

const hello = (extra: Partial<Hello> = {}): Hello => ({ t: 'hello', v: PROTOCOL_VERSION, name: 'Ada', hero: 'templar', body: null, room: null, ...extra });
const welcomeOf = (w: Wire): Welcome | undefined => w.texts.find((t): t is Welcome => t.t === 'welcome');
const refusalOf = (w: Wire): string | undefined => w.texts.find((t) => t.t === 'error')?.code;

describe('a room the server no longer has', () => {
  it('is opened again under its code for someone coming back to it, played for what it was, and the rest join it', () => {
    // The server's last run: Ada and Ben in an Ember Run room on Harrowmill, on opposite sides.
    const before = new Lobby({ rng: seeded(3), match: { idleBots: true } });
    const ada = wire(), ben = wire();
    const room = before.enter(ada, hello({ game: 'emberRun', map: 'harrowmill', bots: false }))!.match;
    before.enter(ben, hello({ name: 'Ben', room: room.code, team: 1 }));
    const code = room.code;
    const adaKey = welcomeOf(ada)!.key!, benKey = welcomeOf(ben)!.key!;
    before.dispose();

    // The next run has no rooms. Asked plainly, it says so, as before.
    const after = new Lobby({ rng: seeded(4), match: { idleBots: true } });
    const plain = wire();
    expect(after.enter(plain, hello({ room: code, key: adaKey }))).toBeNull();
    expect(refusalOf(plain)).toBe('room-not-found');

    // Asked to open it again, it does: the same code, the same mode and map, a room of people only as it was.
    const adaBack = wire();
    const reopened = after.enter(adaBack, hello({ room: code, key: adaKey, reopen: true, game: 'emberRun', map: 'harrowmill', bots: false, team: 0 }))!;
    expect(reopened.match.code).toBe(code);
    expect(welcomeOf(adaBack)).toMatchObject({ room: code, game: 'emberRun', map: 'harrowmill', bots: false });
    expect(reopened.player.seat.team).toBe(0);

    // Ben comes back a moment later, asking the same: he is put in the room Ada opened, on his own side.
    const benBack = wire();
    const joined = after.enter(benBack, hello({ name: 'Ben', room: code, key: benKey, reopen: true, game: 'emberRun', map: 'harrowmill', bots: false, team: 1 }))!;
    expect(joined.match).toBe(reopened.match);
    expect(joined.player.seat.team).toBe(1);
    expect(reopened.match.humans).toBe(2);
    after.dispose();
  });

  it('keeps a Quick play room open to Quick play when it is opened again', () => {
    const lobby = new Lobby({ rng: seeded(5), match: { idleBots: true } });
    const w = wire();
    const seated = lobby.enter(w, hello({ room: 'QK7RM', key: 'k'.repeat(20), reopen: true, game: 'stronghold', map: 'bellgarth', quick: true }))!;
    expect(seated.match.quick).toBe(true);
    expect(seated.match.game).toBe('stronghold');
    // A stranger asking for Quick play is seated in it.
    const stranger = lobby.enter(wire(), hello({ name: 'Cy', quick: true, game: 'stronghold' }))!;
    expect(stranger.match).toBe(seated.match);
    lobby.dispose();
  });

  it('is not opened by someone with no key to it, nor under a code the server could not have given', () => {
    const lobby = new Lobby({ rng: seeded(6), match: { idleBots: true } });
    for (const extra of [
      { room: 'AB3DE', reopen: true },
      { room: 'AB3DE', key: '', reopen: true },
      { room: 'AB1DE', key: 'k'.repeat(20), reopen: true },
      { room: 'ABCDEF', key: 'k'.repeat(20), reopen: true },
    ]) {
      const w = wire();
      expect(lobby.enter(w, hello(extra))).toBeNull();
      expect(refusalOf(w)).toBe('room-not-found');
    }
    expect(lobby.rooms.size).toBe(0);
    lobby.dispose();
  });

  it('is not opened past the most rooms the server runs', () => {
    const lobby = new Lobby({ rng: seeded(7), match: { idleBots: true }, maxRooms: 1 });
    lobby.enter(wire(), hello());
    const w = wire();
    expect(lobby.enter(w, hello({ room: 'AB3DE', key: 'k'.repeat(20), reopen: true }))).toBeNull();
    expect(refusalOf(w)).toBe('server-full');
    lobby.dispose();
  });

  it('is asked for by a game coming back with its key, with what the room was played for and the side it was on', async () => {
    const sent: string[] = [];
    const transport: Transport = { send: (d) => sent.push(String(d)), close: () => {}, onOpen: () => {}, onMessage: () => {}, onClose: () => {} };
    const asking = NetClient.connect({
      url: '',
      transport,
      name: 'Ada',
      hero: 'templar',
      room: 'qk7rm',
      key: 'k'.repeat(20),
      reopenRoom: true,
      game: 'stronghold',
      map: 'bellgarth',
      bots: false,
      quick: true,
      team: 1,
      timeoutMs: 1,
    }).catch(() => null);
    await Promise.resolve();
    transport.onOpen();
    expect(JSON.parse(sent[0]!)).toMatchObject({ room: 'QK7RM', key: 'k'.repeat(20), reopen: true, game: 'stronghold', map: 'bellgarth', bots: false, quick: true, team: 1 });
    transport.onClose('gone');
    await asking;
  });
});
