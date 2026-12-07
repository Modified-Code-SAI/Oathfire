// A room moving on to a new map between matches. Friends in a room of their own pick what it plays next, and Quick
// play rooms take the maps in turn. When the rest after a match ends, everyone is sent over, and the first back opens
// the room there under its code: the next match is played on the new map, among the same people, on the same sides.

import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../../src/sim/physics';
import { MATCH_MAPS } from '../../src/sim/maps';
import { nextInTurn } from '../../src/sim/net/arena';
import { type Hello, PROTOCOL_VERSION, type RoomMove, type ServerText, type Standing, type Welcome } from '../../src/sim/net/protocol';
import { Lobby } from '../lobby';
import { type Connection, type Match, PICK_MOVE_TICKS } from '../match';
import { seeded } from './harness';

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
const welcomeOf = (w: Wire): Welcome | undefined => w.texts.find((t): t is Welcome => t.t === 'welcome');
const lastStanding = (w: Wire): Standing | undefined => w.texts.filter((t): t is Standing => t.t === 'standing').at(-1);
const moveOf = (w: Wire): RoomMove | undefined => w.texts.find((t): t is RoomMove => t.t === 'move');

/** Decides the match being played in `room` there and then, with its rest over at the next step. */
const endMatch = (room: Match): void => {
  room.winner = 0;
  room.nextAt = room.tick + 1;
};

describe('a room of friends', () => {
  it('moves to the mode and map someone picked once the match is over, and everyone comes over on their own side', () => {
    const lobby = new Lobby({ rng: seeded(3), match: { idleBots: true } });
    const ada = wire(), ben = wire();
    const seatedAda = lobby.enter(ada, hello({ game: 'emberRun', map: 'harrowmill' }))!;
    const room = seatedAda.match;
    const seatedBen = lobby.enter(ben, hello({ name: 'Ben', room: room.code, team: 1 }))!;
    const code = room.code;
    expect(welcomeOf(ada)!.next).toBe(true);

    // Ada picks Stronghold on Bellgarth: everyone is told what comes next, and who picked it.
    room.next(seatedAda.player, { game: 'stronghold', map: 'bellgarth' });
    expect(lastStanding(ben)!.next).toEqual({ game: 'stronghold', map: 'bellgarth', by: 'Ada' });
    // Ben picks what the room plays now, which calls it off; Ada picks again.
    room.next(seatedBen.player, { game: 'emberRun', map: 'harrowmill' });
    expect(lastStanding(ada)!.next ?? null).toBeNull();
    room.next(seatedAda.player, { game: 'stronghold', map: 'bellgarth' });

    // Nothing moves while the match is being played.
    for (let i = 0; i < 30; i++) lobby.step();
    expect(lobby.rooms.get(code)).toBe(room);
    expect(moveOf(ada)).toBeUndefined();

    // The match is over and the rest ends: each is sent over, and the room is not open here any more.
    endMatch(room);
    for (let i = 0; i < 3; i++) lobby.step();
    for (const w of [ada, ben]) {
      expect(moveOf(w)).toEqual({ t: 'move', game: 'stronghold', map: 'bellgarth' });
      expect(w.closed).toBe(true);
    }
    expect(lobby.rooms.has(code)).toBe(false);
    expect(lobby.movedTo(code)).toEqual({ game: 'stronghold', map: 'bellgarth' });
    expect(lobby.playerCount).toBe(0);

    // Ada comes back first and opens it there, on her side, with bots as before.
    const adaBack = wire();
    const back = lobby.enter(adaBack, hello({ room: code, key: welcomeOf(ada)!.key, reopen: true, game: 'stronghold', map: 'bellgarth', team: 0 }))!;
    expect(back.match).not.toBe(room);
    expect(welcomeOf(adaBack)).toMatchObject({ room: code, game: 'stronghold', map: 'bellgarth' });
    expect(welcomeOf(adaBack)!.bots).toBeUndefined();
    expect(back.player.seat.team).toBe(0);
    expect(lobby.movedTo(code)).toBeNull();

    // Ben's game asks for the room as it was, as a game from before moves would: he is seated where it plays now.
    const benBack = wire();
    const joined = lobby.enter(benBack, hello({ name: 'Ben', room: code, key: welcomeOf(ben)!.key, reopen: true, game: 'emberRun', map: 'harrowmill', team: 1 }))!;
    expect(joined.match).toBe(back.match);
    expect(welcomeOf(benBack)!.map).toBe('bellgarth');
    expect(joined.player.seat.team).toBe(1);
    // Played on where it is now, until someone picks again.
    expect(lastStanding(benBack)!.next ?? null).toBeNull();
    lobby.dispose();
  });

  it('can move a match into free play and back, but not into a duel, and free play moves a few seconds after the pick', () => {
    const lobby = new Lobby({ rng: seeded(4), match: { idleBots: true } });
    const ada = wire();
    const seated = lobby.enter(ada, hello({ game: 'freeplay' }))!;
    const room = seated.match;
    room.next(seated.player, { game: 'duel' });
    expect(lastStanding(ada)!.next ?? null).toBeNull();

    // Free play keeps no score and has no end to wait for: the room moves ten seconds after the pick.
    room.next(seated.player, { game: 'emberRun', map: 'vowbridge' });
    const standing = lastStanding(ada)!;
    expect(standing.next).toEqual({ game: 'emberRun', map: 'vowbridge', by: 'Ada' });
    expect(standing.nextAt).toBe(room.tick + PICK_MOVE_TICKS);
    for (let i = 0; i < PICK_MOVE_TICKS - 5; i++) lobby.step();
    expect(moveOf(ada)).toBeUndefined();
    for (let i = 0; i < 10; i++) lobby.step();
    expect(moveOf(ada)).toEqual({ t: 'move', game: 'emberRun', map: 'vowbridge' });

    // A room of free play has no bots unless asked for, and keeps that in Ember Run.
    const back = lobby.enter(wire(), hello({ room: room.code, key: welcomeOf(ada)!.key, reopen: true, game: 'emberRun', map: 'vowbridge' }))!;
    expect(back.match.game).toBe('emberRun');
    expect(back.match.bots).toBe(false);
    lobby.dispose();
  });

  it('keeps each player their key, so a game that tries twice to come over takes one seat', () => {
    const lobby = new Lobby({ rng: seeded(8), match: { idleBots: true } });
    const ada = wire();
    const seated = lobby.enter(ada, hello({ game: 'stronghold', map: 'bellgarth' }))!;
    const room = seated.match;
    const key = welcomeOf(ada)!.key;
    room.next(seated.player, { game: 'signalFires', map: 'harrowmill' });
    endMatch(room);
    for (let i = 0; i < 3; i++) lobby.step();
    expect(moveOf(ada)).toBeDefined();

    // Ada's game comes over, but gives up waiting for the answer and lets go: her seat is kept, under her own key.
    const first = wire();
    const there = lobby.enter(first, hello({ room: room.code, key, reopen: true, game: 'signalFires', map: 'harrowmill' }))!;
    expect(welcomeOf(first)!.key).toBe(key);
    there.match.drop(there.player);
    lobby.step();
    // Trying again, it takes that seat back rather than a second one.
    const again = wire();
    const back = lobby.enter(again, hello({ room: room.code, key, reopen: true, game: 'signalFires', map: 'harrowmill' }))!;
    expect(back.player.seat).toBe(there.player.seat);
    expect(back.match.humans).toBe(1);
    // Someone else's made-up key is not kept.
    const cy = wire();
    lobby.enter(cy, hello({ name: 'Cy', room: room.code, key: 'k'.repeat(20) }));
    expect(welcomeOf(cy)!.key).not.toBe('k'.repeat(20));
    lobby.dispose();
  });

  it('keeps its place on a full server while it moves', () => {
    const lobby = new Lobby({ rng: seeded(7), maxRooms: 1, match: { idleBots: true } });
    const ada = wire();
    const seated = lobby.enter(ada, hello({ game: 'stronghold', map: 'bellgarth' }))!;
    const room = seated.match;
    room.next(seated.player, { game: 'emberRun', map: 'fanewood' });
    endMatch(room);
    for (let i = 0; i < 3; i++) lobby.step();
    expect(moveOf(ada)).toBeDefined();
    // Someone else opening a room meanwhile is told the server is full, and the room's players still get in.
    const cy = wire();
    expect(lobby.enter(cy, hello({ name: 'Cy', game: 'skirmish' }))).toBeNull();
    expect(cy.texts.at(-1)).toMatchObject({ t: 'error', code: 'server-full' });
    const back = lobby.enter(wire(), hello({ room: room.code, key: welcomeOf(ada)!.key, reopen: true, game: 'emberRun', map: 'fanewood' }))!;
    expect(back.match.map.id).toBe('fanewood');
    lobby.dispose();
  });

  it('keeps its code while it moves: a new room is never opened under it', () => {
    // The dice for room codes come up the same for the first two rooms, and differently after that.
    const rolls = [...Array<number>(10).fill(0.1), ...Array<number>(5).fill(0.5)];
    const lobby = new Lobby({ rng: () => rolls.shift() ?? 0.9, match: { idleBots: true, rng: seeded(7) } });
    const ada = wire();
    const seated = lobby.enter(ada, hello({ game: 'emberRun', map: 'harrowmill' }))!;
    const room = seated.match;
    const code = room.code;
    room.next(seated.player, { game: 'stronghold', map: 'bellgarth' });
    endMatch(room);
    for (let i = 0; i < 3; i++) lobby.step();
    expect(lobby.movedTo(code)).toEqual({ game: 'stronghold', map: 'bellgarth' });

    // A stranger opens a room of their own before Ada is back: it takes another code.
    const cy = lobby.enter(wire(), hello({ name: 'Cy', game: 'signalFires', map: 'vowbridge' }))!;
    expect(cy.match.code).not.toBe(code);

    // So Ada comes back to her own room, where she picked.
    const back = lobby.enter(wire(), hello({ room: code, key: welcomeOf(ada)!.key, reopen: true, game: 'stronghold', map: 'bellgarth', team: 0 }))!;
    expect(back.match).not.toBe(cy.match);
    expect(back.match.map.id).toBe('bellgarth');
    lobby.dispose();
  });

  it('plays its next match where it is when nobody picked anything', () => {
    const lobby = new Lobby({ rng: seeded(5), match: { idleBots: true } });
    const ada = wire();
    const room = lobby.enter(ada, hello({ game: 'signalFires', map: 'fanewood' }))!.match;
    expect(lastStanding(ada)!.next ?? null).toBeNull();
    endMatch(room);
    for (let i = 0; i < 3; i++) lobby.step();
    expect(moveOf(ada)).toBeUndefined();
    expect(lobby.rooms.get(room.code)).toBe(room);
    expect(room.winner).toBeNull();
    lobby.dispose();
  });
});

describe('a Quick play room', () => {
  it('takes the maps in turn for its mode, and nobody picks for the strangers in it', () => {
    const lobby = new Lobby({ rng: seeded(6), match: { idleBots: true } });
    const ada = wire();
    const seated = lobby.enter(ada, hello({ quick: true, game: 'stronghold', map: 'bellgarth' }))!;
    const room = seated.match;
    const then = nextInTurn('bellgarth');
    expect(then).not.toBe('bellgarth');
    expect(lastStanding(ada)!.next).toEqual({ game: 'stronghold', map: then });
    room.next(seated.player, { game: 'emberRun', map: 'vowbridge' });
    expect(lastStanding(ada)!.next).toEqual({ game: 'stronghold', map: then });

    endMatch(room);
    for (let i = 0; i < 3; i++) lobby.step();
    expect(moveOf(ada)).toEqual({ t: 'move', game: 'stronghold', map: then });
    const back = lobby.enter(wire(), hello({ room: room.code, key: welcomeOf(ada)!.key, reopen: true, quick: true, game: 'stronghold', map: 'bellgarth' }))!;
    expect(back.match.map.id).toBe(then);
    expect(back.match.quick).toBe(true);
    // Strangers asking for Quick play find it there.
    expect(lobby.enter(wire(), hello({ name: 'Cy', quick: true, game: 'stronghold' }))!.match).toBe(back.match);
    lobby.dispose();
  });

  it('goes round every map built for the objective modes, each once a round', () => {
    const built = Object.values(MATCH_MAPS).filter((m) => m.objective).map((m) => m.id).sort();
    expect(built).toEqual(expect.arrayContaining(['bellgarth', 'fanewood', 'harrowmill', 'vowbridge']));
    const round: string[] = [];
    let map = 'vowbridge';
    for (let i = 0; i < built.length; i++) {
      round.push(map);
      map = nextInTurn(map);
    }
    expect(map).toBe('vowbridge');
    expect([...round].sort()).toEqual(built);
  });
});
