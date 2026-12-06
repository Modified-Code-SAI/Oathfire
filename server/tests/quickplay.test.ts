// Quick play and coming back after a dropped link.
//
// Quick play seats a player in an open room where other people are already playing, spread over both teams so
// that people play against people, and only opens a new room when none will do. Rooms opened with a plain Play
// stay private: only their code gets anyone in.
//
// A player whose connection drops without a goodbye keeps their seat for a while, with a bot covering for them
// under their name. Back with the key from their welcome, they take the same hero again, as it stands.

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type Hello, PROTOCOL_VERSION, type Refusal, type RosterUpdate, type ServerText, type Welcome, writeInputs } from '../../src/sim/net/protocol';
import { ByteWriter } from '../../src/sim/net/wire';
import { initPhysics } from '../../src/sim/physics';
import { Lobby, QUICK_PLAY, type Seated } from '../lobby';
import { type Connection, Match, type Player } from '../match';
import { TestNet, seeded } from './harness';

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
const welcomeOf = (w: Wire): Welcome => w.texts.find((t): t is Welcome => t.t === 'welcome')!;
const lastRoster = (w: Wire): RosterUpdate | undefined => w.texts.filter((t): t is RosterUpdate => t.t === 'roster').at(-1);

const lobbyFor = (extra: ConstructorParameters<typeof Lobby>[0] = {}): Lobby =>
  new Lobby({ rng: seeded(11), ...extra, match: { idleBots: true, ...extra.match } });

/** Seats a player through the lobby, and fails the test if they are turned away. */
const enter = (lobby: Lobby, extra: Partial<Hello> = {}, w: Wire = wire()): Seated & { wire: Wire } => {
  const seated = lobby.enter(w, hello(extra));
  if (!seated) throw new Error(`Turned away: ${JSON.stringify(w.texts.at(-1))}`);
  return { ...seated, wire: w };
};

const quick = (name: string, extra: Partial<Hello> = {}): Partial<Hello> => ({ name, quick: true, ...extra });

describe('Quick play', () => {
  const was = QUICK_PLAY.match;
  afterEach(() => {
    QUICK_PLAY.match = was;
  });

  it('seats a stranger in the open room where someone is already playing, on the other team', () => {
    const lobby = lobbyFor();
    const ann = enter(lobby, quick('Ann'));
    const bob = enter(lobby, quick('Bob'));
    expect(bob.match).toBe(ann.match);
    expect(lobby.rooms.size).toBe(1);
    expect(welcomeOf(ann.wire).quick).toBe(true);
    expect(bob.player.seat.team).not.toBe(ann.player.seat.team);

    // The people are spread over both teams as more arrive: never more than one apart.
    const more = ['Cy', 'Di', 'Ed', 'Flo'].map((name) => enter(lobby, quick(name)));
    expect(more.every((m) => m.match === ann.match)).toBe(true);
    const onTeam = [0, 1].map((team) => ann.match.seats.filter((s) => s.player && s.team === team).length);
    expect(onTeam).toEqual([3, 3]);
  });

  it('never seats strangers in a private room, which only its code opens', () => {
    const lobby = lobbyFor();
    const ann = enter(lobby, { name: 'Ann' });
    expect(welcomeOf(ann.wire).quick).toBe(false);
    const bob = enter(lobby, quick('Bob'));
    expect(bob.match).not.toBe(ann.match);
    expect(lobby.rooms.size).toBe(2);
    // The private room's code still lets a friend in, beside Ann.
    const cy = enter(lobby, { name: 'Cy', room: ann.match.code });
    expect(cy.match).toBe(ann.match);
    expect(cy.player.seat.team).toBe(ann.player.seat.team);
    // And a friend given the code of a Quick play room plays beside whoever gave it, not spread like a stranger.
    const di = enter(lobby, { name: 'Di', room: bob.match.code.toLowerCase() });
    expect(di.match).toBe(bob.match);
    expect(di.player.seat.team).toBe(bob.player.seat.team);
  });

  it('opens a room of what was picked, on the map picked, when nobody is playing', () => {
    const lobby = lobbyFor();
    const ann = enter(lobby, quick('Ann', { game: 'stronghold', map: 'bellgarth' }));
    expect(ann.match.game).toBe('stronghold');
    expect(ann.match.map.id).toBe('bellgarth');
    expect(ann.match.quick).toBe(true);
  });

  it('looks for the mode picked first, then any room with people in it, as set', () => {
    const lobby = lobbyFor();
    const ember = enter(lobby, quick('Ann', { game: 'emberRun', map: 'vowbridge' })).match;
    enter(lobby, quick('Bob', { game: 'emberRun', map: 'harrowmill' }));

    // Nobody plays Stronghold, so rather than sit alone with bots, Cy joins the people playing Ember Run.
    expect(enter(lobby, quick('Cy', { game: 'stronghold', map: 'bellgarth' })).match).toBe(ember);

    // Set to the mode picked alone, Di gets a Stronghold room of her own.
    QUICK_PLAY.match = 'same';
    const hold = enter(lobby, quick('Di', { game: 'stronghold', map: 'bellgarth' })).match;
    expect(hold).not.toBe(ember);
    expect(hold.game).toBe('stronghold');

    // Back to the usual: Stronghold now has someone, so Ed goes there though Ember Run is busier.
    QUICK_PLAY.match = 'prefer';
    expect(enter(lobby, quick('Ed', { game: 'stronghold', map: 'harrowmill' })).match).toBe(hold);
    // A skirmish has nobody, so Flo goes where most people are.
    expect(enter(lobby, quick('Flo', { game: 'skirmish' })).match).toBe(ember);

    // Set to any room at all, the busiest wins whatever it plays.
    QUICK_PLAY.match = 'any';
    expect(enter(lobby, quick('Gus', { game: 'stronghold', map: 'bellgarth' })).match).toBe(ember);
  });

  it('does not put a player straight back in the room they are leaving', () => {
    const lobby = lobbyFor();
    const ann = enter(lobby, quick('Ann', { game: 'emberRun', map: 'vowbridge' }));
    enter(lobby, quick('Bob', { game: 'emberRun', map: 'vowbridge' }));
    ann.match.leave(ann.player);
    const back = enter(lobby, quick('Ann', { game: 'stronghold', map: 'bellgarth', leaving: ann.match.code }));
    expect(back.match).not.toBe(ann.match);
    expect(back.match.game).toBe('stronghold');
  });

  it('passes over a room with no seat left for a newcomer, and opens another', () => {
    const lobby = lobbyFor();
    const first = enter(lobby, quick('P0')).match;
    for (let i = 1; i < 10; i++) expect(enter(lobby, quick(`P${i}`)).match).toBe(first);
    expect(first.openSeats).toBe(0);
    const eleventh = enter(lobby, quick('P10')).match;
    expect(eleventh).not.toBe(first);
    expect(lobby.rooms.size).toBe(2);
  });

  it('passes over an open room whose people have all left, and opens a fresh one', () => {
    const lobby = lobbyFor();
    const ann = enter(lobby, quick('Ann'));
    ann.match.leave(ann.player);
    expect(enter(lobby, quick('Bob')).match).not.toBe(ann.match);
  });

  it('still opens a private room for a game that does not ask for Quick play, as before', () => {
    const lobby = lobbyFor();
    enter(lobby, quick('Ann'));
    const old = enter(lobby, { name: 'Bob' });
    expect(old.match.quick).toBe(false);
    expect(lobby.rooms.size).toBe(2);
  });
});

describe('coming back after a dropped link', () => {
  const room = (extra: Partial<ConstructorParameters<typeof Match>[0]> = {}): Match =>
    new Match({ code: 'TESTS', idleBots: true, rng: seeded(5), ...extra });
  const join = (match: Match, extra: Partial<Hello> = {}, w: Wire = wire()): Player => {
    const p = match.join(w, hello(extra));
    if (typeof p === 'string') throw new Error(`Refused: ${p}`);
    return p;
  };
  const steps = (match: Match, n: number): void => {
    for (let i = 0; i < n; i++) match.step();
  };

  it('keeps the seat under the player’s name with a bot covering, and gives it back with the key', () => {
    const match = room();
    const w = wire();
    const ada = join(match, { name: 'Ada' }, w);
    const key = welcomeOf(w).key!;
    expect(key.length).toBeGreaterThanOrEqual(16);
    const seat = ada.seat;
    const unit = seat.unit;
    seat.defeats = 3;
    unit.pos = { x: unit.pos.x + 4, y: unit.pos.y, z: unit.pos.z + 2 };
    unit.prevPos = { ...unit.pos };
    steps(match, 5);
    const at = { ...unit.pos };

    const watcher = wire();
    join(match, { name: 'Bo', team: 1 - seat.team }, watcher);
    match.drop(ada);
    expect(match.humans).toBe(1);
    expect(match.held).toBe(1);
    const shown = lastRoster(watcher)!.roster[seat.index]!;
    expect(shown).toMatchObject({ name: 'Ada', bot: true, away: true });

    // A newcomer asking for that team is not given the kept seat.
    const cy = join(match, { name: 'Cy', team: seat.team });
    expect(cy.seat).not.toBe(seat);

    steps(match, 60);
    const w2 = wire();
    const back = join(match, { name: 'Ada', hero: 'rogue', key }, w2);
    expect(back.seat).toBe(seat);
    expect(welcomeOf(w2).seat).toBe(seat.index);
    expect(welcomeOf(w2).key).toBe(key);
    // The hero is the one she had, where it stood, not the one the menu asked for: she is back in the fight.
    expect(seat.unit).toBe(unit);
    expect(seat.hero).toBe('templar');
    expect(Math.hypot(unit.pos.x - at.x, unit.pos.z - at.z)).toBeLessThan(0.5);
    expect(seat.defeats).toBe(3);
    expect(match.held).toBe(0);
    expect(lastRoster(watcher)!.roster[seat.index]).toMatchObject({ name: 'Ada', bot: false });
    expect(lastRoster(watcher)!.roster[seat.index]!.away).toBeUndefined();
  });

  it('lets a newer connection take over from one the server has not yet seen close', () => {
    const match = room();
    const old = wire();
    const ada = join(match, { name: 'Ada' }, old);
    const key = welcomeOf(old).key!;
    const fresh = wire();
    const back = join(match, { name: 'Ada', key }, fresh);
    expect(back.seat).toBe(ada.seat);
    expect(old.closed).toBe(true);
    expect((old.texts.at(-1) as Refusal).code).toBe('replaced');
    expect(match.players.has(ada)).toBe(false);
    expect(match.humans).toBe(1);
    // The old connection closing afterwards changes nothing.
    match.drop(ada);
    expect(back.seat.player).toBe(back);
    expect(match.held).toBe(0);
  });

  it('carries straight on over a fresh connection the game moves to: inputs already sent are used, and late ones passed on', () => {
    const match = room();
    const old = wire();
    const ada = join(match, { name: 'Ada' }, old);
    steps(match, 10);
    const inputs = (first: number, moveZ: number, count: number): Uint8Array => {
      const w = new ByteWriter(256);
      writeInputs(w, first, first - 4, Array.from({ length: count }, () => ({ moveX: 0, moveZ, yaw: 0, pitch: 0, buttons: 0 })));
      return w.finish();
    };
    const now = match.sim.tick;
    // Running forward, sent for the next few ticks over the old connection...
    expect(match.receive(ada, inputs(now + 1, 1, 3))).toBe(true);
    // ...when the fresh one takes the seat over.
    const fresh = wire();
    const back = join(match, { name: 'Ada', key: welcomeOf(old).key! }, fresh);
    expect((old.texts.at(-1) as Refusal).code).toBe('replaced');
    expect(welcomeOf(fresh).seat).toBe(ada.seat.index);
    expect([...back.waiting.keys()]).toEqual([now + 1, now + 2, now + 3]);
    // Something sent over the old one just before the move arrives after it, and still counts.
    expect(match.receive(ada, inputs(now + 4, 1, 2))).toBe(true);
    expect([...back.waiting.keys()]).toEqual([now + 1, now + 2, now + 3, now + 4, now + 5]);
    steps(match, 5);
    expect(back.starvedTicks).toBe(0);
    expect(back.appliedTick).toBe(now + 5);
    expect(match.players.has(back)).toBe(true);
    expect(match.humans).toBe(1);
  });

  it('hands the seat to its bot for good when nobody comes back in time', () => {
    const match = room({ rejoinSeconds: 1 });
    const w = wire();
    const ada = join(match, { name: 'Ada' }, w);
    const key = welcomeOf(w).key!;
    const seat = ada.seat;
    const unit = seat.unit;
    match.drop(ada);
    steps(match, 59);
    expect(match.held).toBe(1);
    steps(match, 2);
    expect(match.held).toBe(0);
    expect(seat.name).not.toBe('Ada');
    // The key no longer holds a seat: she comes in as anyone does, with a fresh hero.
    const back = join(match, { name: 'Ada', key });
    expect(back.seat.unit).not.toBe(unit);
  });

  it('gives the seat to a bot at once when the player leaves on purpose', () => {
    const match = room();
    const ada = join(match, { name: 'Ada' });
    match.leave(ada);
    expect(match.held).toBe(0);
    expect(ada.seat.name).not.toBe('Ada');
    expect(match.openSeats).toBe(10);
  });

  it('keeps the seat of a connection that could not keep up, so that it can come back', () => {
    const match = room();
    const ada = join(match, { name: 'Ada' });
    match.refuse(ada, 'too-slow');
    expect(match.held).toBe(1);
  });

  it('keeps a room someone is coming back to open, with bots covering, then closes it', () => {
    const lobby = lobbyFor({ emptyRoomSeconds: 1, match: { rejoinSeconds: 2 } });
    const ann = enter(lobby, quick('Ann'));
    ann.match.drop(ann.player);
    for (let i = 0; i < 60 * 2.5; i++) lobby.step();
    expect(lobby.rooms.size).toBe(1);
    for (let i = 0; i < 60 * 1.5; i++) lobby.step();
    expect(lobby.rooms.size).toBe(0);
  });

  it('knows whether a room keeps a seat for a key', () => {
    const lobby = lobbyFor();
    const ann = enter(lobby, quick('Ann'));
    const key = welcomeOf(ann.wire).key!;
    expect(lobby.holds(ann.match.code.toLowerCase(), key)).toBe(true);
    expect(lobby.holds(ann.match.code, 'not-the-key')).toBe(false);
    expect(lobby.holds('QQQQQ', key)).toBe(false);
    expect(lobby.holds(null, key)).toBe(false);
  });

  it('takes the seat back over a slow link, and plays on with nothing to correct', async () => {
    const net = new TestNet();
    const ann = await net.join('Ann', { latencyMs: 80, jitterMs: 10 }, 60, 'templar');
    const yaw = ann.input.yaw;
    ann.input = { moveX: 0, moveZ: 1, yaw, pitch: 0, buttons: 0 };
    net.run(1);
    const seat = ann.player.seat;
    const unit = seat.unit;
    const key = ann.client.key;
    expect(key).not.toBe('');

    net.cut(ann);
    net.run(3);
    expect(net.match.held).toBe(1);

    const back = await net.join('Ann', { latencyMs: 80, jitterMs: 10, key }, 60, 'pyromancer');
    expect(back.player.seat).toBe(seat);
    expect(back.client.seat).toBe(seat.index);
    expect(back.client.me.id).toBe(unit.id);
    expect(back.client.me.hero!.heroId).toBe('templar');
    const before = back.client.stats.corrections;
    back.input = { moveX: 1, moveZ: 0, yaw: back.client.me.yaw, pitch: 0, buttons: 0 };
    net.run(2);
    back.input = { moveX: 0, moveZ: 0, yaw: back.client.me.yaw, pitch: 0, buttons: 0 };
    net.run(0.5);
    expect(back.client.stats.corrections - before).toBe(0);
    const server = net.unitOf(back);
    expect(Math.hypot(back.client.me.pos.x - server.pos.x, back.client.me.pos.z - server.pos.z)).toBeLessThan(0.01);
  });
});
