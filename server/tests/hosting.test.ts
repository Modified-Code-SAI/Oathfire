// Rooms a player hosts for friends: a duel, free play in the practice yard, and any room without bots.
//
// A duel is one against one, or two against two, in the yard, played to its own score, with bots only if asked. Free play is the practice yard
// online: dummies, no score, heroes changed at once anywhere, and any form carried. Any private room can also be
// opened without bots, so that only the people in it play: a seat nobody plays then stands empty, with no hero
// in the match, until someone takes it. Quick play rooms always have bots.

import { beforeAll, describe, expect, it } from 'vitest';
import { FREEPLAY_YARD, MATCH_YARD } from '../../src/client/match/arena';
import { OnlineSession } from '../../src/client/match/online';
import { DUEL, roomChoice } from '../../src/sim/net/arena';
import { HERO_IDS } from '../../src/sim/data';
import { type Hello, PROTOCOL_VERSION, type RosterUpdate, type ServerText, type Welcome } from '../../src/sim/net/protocol';
import { initPhysics } from '../../src/sim/physics';
import { Lobby, type Seated } from '../lobby';
import type { Connection, Match } from '../match';
import { TestNet, seeded } from './harness';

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
const welcomeOf = (w: Wire): Welcome => w.texts.find((t): t is Welcome => t.t === 'welcome')!;
const lastRoster = (w: Wire): RosterUpdate | undefined => w.texts.filter((t): t is RosterUpdate => t.t === 'roster').at(-1);

const lobbyFor = (): Lobby => new Lobby({ rng: seeded(21), match: { mapId: MATCH_YARD.id } });

/** Seats a player through the lobby, and fails the test if they are turned away. */
const enter = (lobby: Lobby, extra: Partial<Hello> = {}, w: Wire = wire()): Seated & { wire: Wire } => {
  const seated = lobby.enter(w, hello(extra));
  if (!seated) throw new Error(`Turned away: ${JSON.stringify(w.texts.at(-1))}`);
  return { ...seated, wire: w };
};

const steps = (match: Match, n: number): void => {
  for (let i = 0; i < n; i++) match.step();
};

/** The heroes in the match's rules: the people's, and any bots'. */
const heroesIn = (match: Match): number => match.sim.units.filter((u) => u.kind === 'hero').length;

describe('what a hosted room is played for', () => {
  it('is a duel or free play when asked, each in its own yard with no map to choose', () => {
    expect(roomChoice('duel', 'harrowmill')).toEqual({ game: 'duel', map: null });
    expect(roomChoice('freeplay', 'vowbridge')).toEqual({ game: 'freeplay', map: null });
  });
});

describe('a duel', () => {
  it('is one against one in the yard with the screens, with no bots, played to its own score', () => {
    const lobby = lobbyFor();
    const ada = enter(lobby, { game: 'duel' });
    const { match } = ada;
    expect(match.game).toBe('duel');
    expect(match.map.id).toBe(MATCH_YARD.id);
    expect(match.seats.length).toBe(2);
    expect(match.bots).toBe(false);
    expect(match.target).toBe(DUEL.target[1]);
    expect(match.endsAt).toBe(DUEL.minutes * 60 * 60);
    // Nobody but Ada is in the match yet: the other seat stands empty.
    expect(heroesIn(match)).toBe(1);
    expect(welcomeOf(ada.wire)).toMatchObject({ game: 'duel', bots: false, practice: false });
    expect(welcomeOf(ada.wire).roster.find((s) => s.seat !== ada.player.seat.index)).toMatchObject({ empty: true, bot: true });
    lobby.dispose();
  });

  it('seats the friend with the code across from the host, and has no room for a third', () => {
    const lobby = lobbyFor();
    const ada = enter(lobby, { game: 'duel' });
    const ben = enter(lobby, { name: 'Ben', room: ada.match.code });
    expect(ben.match).toBe(ada.match);
    expect(ben.player.seat.team).not.toBe(ada.player.seat.team);
    expect(heroesIn(ada.match)).toBe(2);
    expect(lastRoster(ada.wire)!.roster.every((s) => !s.empty && !s.bot)).toBe(true);

    const cy = wire();
    expect(lobby.enter(cy, hello({ name: 'Cy', room: ada.match.code }))).toBeNull();
    expect(cy.texts.at(-1)).toMatchObject({ t: 'error', code: 'room-full' });
    lobby.dispose();
  });

  it('is won by the first to the target, and starts again with the same two', () => {
    const lobby = lobbyFor();
    const ada = enter(lobby, { game: 'duel' });
    const ben = enter(lobby, { name: 'Ben', room: ada.match.code });
    const { match } = ada;
    for (let i = 0; i < DUEL.target[1]; i++) {
      const foe = ben.player.seat.unit;
      // Back from the last defeat first, and past the moment's guard a hero comes back with.
      for (let n = 0; n < 60 * 12 && (!foe.alive || match.sim.isImmune(foe)); n++) match.step();
      match.sim.damage(foe, 1e6, ada.player.seat.unit, 'cinderBolt', foe.pos);
      match.step();
    }
    expect(match.score[ada.player.seat.team]).toBe(DUEL.target[1]);
    expect(match.winner).toBe(ada.player.seat.team);
    steps(match, 60 * 16);
    expect(match.winner).toBeNull();
    expect(match.score).toEqual([0, 0]);
    expect(heroesIn(match)).toBe(2);
    expect(ada.player.seat.player).toBe(ada.player);
    expect(ben.player.seat.player).toBe(ben.player);
    lobby.dispose();
  });

  it('is never opened by Quick play, which keeps to rooms with bots', () => {
    const lobby = lobbyFor();
    const ada = enter(lobby, { game: 'duel', quick: true });
    expect(ada.match.quick).toBe(false);
    expect(welcomeOf(ada.wire).quick).toBe(false);
    // Nor does Quick play put a stranger in it.
    const bo = enter(lobby, { name: 'Bo', game: 'duel', quick: true });
    expect(bo.match).not.toBe(ada.match);
    lobby.dispose();
  });
});

describe('a duel of two against two', () => {
  it('has two seats a side, played to its own larger score', () => {
    const lobby = lobbyFor();
    const ada = enter(lobby, { game: 'duel', duelSize: 2 });
    const { match } = ada;
    expect(match.game).toBe('duel');
    expect(match.map.id).toBe(MATCH_YARD.id);
    expect(match.seats.length).toBe(4);
    expect(match.bots).toBe(false);
    expect(match.target).toBe(DUEL.target[2]);
    expect(heroesIn(match)).toBe(1);
    lobby.dispose();
  });

  it('seats four friends two a side, as any room of people only spreads them, and has no room for a fifth', () => {
    const lobby = lobbyFor();
    const ada = enter(lobby, { game: 'duel', duelSize: 2 });
    const code = ada.match.code;
    const ben = enter(lobby, { name: 'Ben', room: code });
    const cy = enter(lobby, { name: 'Cy', room: code });
    const di = enter(lobby, { name: 'Di', room: code });
    const teams = [ada, ben, cy, di].map((p) => p.player.seat.team);
    expect(teams.filter((t) => t === 0).length).toBe(2);
    expect(teams.filter((t) => t === 1).length).toBe(2);
    expect(heroesIn(ada.match)).toBe(4);
    const ed = wire();
    expect(lobby.enter(ed, hello({ name: 'Ed', room: code }))).toBeNull();
    expect(ed.texts.at(-1)).toMatchObject({ t: 'error', code: 'room-full' });
    lobby.dispose();
  });

  it('has bots in the seats nobody plays when asked, and a friend takes one of theirs', () => {
    const lobby = lobbyFor();
    const ada = enter(lobby, { game: 'duel', duelSize: 2, bots: true });
    const { match } = ada;
    expect(match.bots).toBe(true);
    expect(heroesIn(match)).toBe(4);
    expect(welcomeOf(ada.wire).roster.filter((s) => s.bot && !s.empty).length).toBe(3);
    const ben = enter(lobby, { name: 'Ben', room: match.code });
    expect(ben.player.seat.team).toBe(ada.player.seat.team);
    expect(heroesIn(match)).toBe(4);
    expect(lastRoster(ada.wire)!.roster.filter((s) => s.bot).length).toBe(2);
    lobby.dispose();
  });

  it('gives a person a bot partner who plays another hero than theirs', () => {
    const lobby = lobbyFor();
    for (const hero of HERO_IDS) {
      const { match, player, wire: w } = enter(lobby, { name: `P-${hero}`, hero, game: 'duel', duelSize: 2, bots: true });
      const mate = match.seats.find((s) => s !== player.seat && s.team === player.seat.team)!;
      expect(mate.hero).not.toBe(hero);
      expect(mate.unit.hero?.heroId).toBe(mate.hero);
      expect(mate.unit.alive).toBe(true);
      expect(heroesIn(match)).toBe(4);
      expect(welcomeOf(w).roster.find((s) => s.unit === mate.unit.id)?.hero).toBe(mate.hero);
    }
    lobby.dispose();
  });

  it('is one against one for any size it does not know, and a lone bot there is any hero', () => {
    const lobby = lobbyFor();
    expect(enter(lobby, { game: 'duel', duelSize: 3 }).match.seats.length).toBe(2);
    const heroes = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const { match, player } = enter(lobby, { name: `P${i}`, game: 'duel', bots: true });
      heroes.add(match.seats.find((s) => s !== player.seat)!.hero);
    }
    expect(heroes.size).toBeGreaterThan(2);
    lobby.dispose();
  });
});

describe('free play', () => {
  it('is the practice yard with its dummies, keeping no score, with no bots unless asked', () => {
    const lobby = lobbyFor();
    const ada = enter(lobby, { game: 'freeplay' });
    const { match } = ada;
    expect(match.map.id).toBe(FREEPLAY_YARD.id);
    expect(match.practice).toBe(true);
    expect(match.target).toBe(0);
    expect(match.bots).toBe(false);
    expect(match.sim.units.filter((u) => u.dummy).length).toBe(FREEPLAY_YARD.dummies.length);
    expect(heroesIn(match)).toBe(1);
    expect(welcomeOf(ada.wire)).toMatchObject({ game: 'freeplay', practice: true, bots: false });

    const withBots = enter(lobby, { name: 'Bo', game: 'freeplay', bots: true });
    expect(withBots.match).not.toBe(match);
    expect(withBots.match.bots).toBe(true);
    expect(heroesIn(withBots.match)).toBe(10);
    lobby.dispose();
  });

  it('seats friends beside the host, and lets either cross to the other team at once to fight', () => {
    const lobby = lobbyFor();
    const ada = enter(lobby, { game: 'freeplay' });
    const ben = enter(lobby, { name: 'Ben', room: ada.match.code });
    expect(ben.player.seat.team).toBe(ada.player.seat.team);
    const { match } = ada;
    // Out in the yard, far from any gate.
    const unit = ben.player.seat.unit;
    unit.pos = { x: 0, y: unit.pos.y, z: 0 };
    match.pick(ben.player, { hero: 'rogue', body: null, team: 1 - ada.player.seat.team });
    expect(ben.player.wanted).toBeNull();
    expect(ben.player.seat.team).toBe(1 - ada.player.seat.team);
    expect(ben.player.seat.hero).toBe('rogue');
    // The seat he left stands empty: no bot steps into it.
    expect(heroesIn(match)).toBe(2);
    steps(match, 30);
    lobby.dispose();
  });

  it('lets any form be carried: there is nothing to check against a save', () => {
    const lobby = lobbyFor();
    expect(lobby.triesAnything(hello({ game: 'freeplay' }))).toBe(true);
    expect(lobby.triesAnything(hello({ game: 'skirmish' }))).toBe(false);
    const ada = enter(lobby, { game: 'freeplay' });
    expect(lobby.triesAnything(hello({ room: ada.match.code.toLowerCase() }))).toBe(true);
    const bo = enter(lobby, { name: 'Bo', game: 'duel' });
    expect(lobby.triesAnything(hello({ room: bo.match.code }))).toBe(false);
    lobby.dispose();
  });

  it('shows a player the dummies, standing on their rails, and the friends on each team, over a link', async () => {
    const net = new TestNet({ game: 'freeplay', mapId: FREEPLAY_YARD.id, practice: true, bots: false, idleBots: false });
    const ann = await net.join('Ann', { latencyMs: 60, jitterMs: 8 });
    const bob = await net.join('Bob', { latencyMs: 60, jitterMs: 8, team: 1 });
    net.run(1);
    const dummies = ann.client.world.units.filter((u) => u.dummy);
    expect(dummies.length).toBe(FREEPLAY_YARD.dummies.length);
    expect(dummies.filter((u) => u.dummy!.spawn.rail).length).toBe(FREEPLAY_YARD.dummies.filter((d) => d.rail).length);
    const room = new OnlineSession({ mode: 'online', hero: 'pyromancer', body: 'female' }, ann.client);
    expect(room.freePlay).toBe(true);
    expect(room.bots).toBe(false);
    expect(room.target).toBe(0);
    // Only the two of them are seated: the empty seats have nobody to show.
    expect(room.seats.length).toBe(2);
    const lines = room.teams();
    expect(lines[room.team]).toEqual({ people: ['You'], open: true });
    expect(lines[1 - room.team]).toEqual({ people: ['Bob'], open: true });
    expect(net.unitOf(bob).team).toBe(1);
  });
});

describe('a room without bots', () => {
  it('starts with every seat but the host’s empty, and spreads newcomers so there is someone to fight', () => {
    const lobby = lobbyFor();
    const ada = enter(lobby, { bots: false });
    const { match } = ada;
    expect(match.game).toBe('skirmish');
    expect(match.bots).toBe(false);
    expect(match.seats.length).toBe(10);
    expect(heroesIn(match)).toBe(1);
    expect(match.openSeats).toBe(9);
    const ben = enter(lobby, { name: 'Ben', room: match.code });
    expect(ben.player.seat.team).not.toBe(ada.player.seat.team);
    // A friend who asks for a team gets it.
    const cy = enter(lobby, { name: 'Cy', room: match.code, team: ada.player.seat.team });
    expect(cy.player.seat.team).toBe(ada.player.seat.team);
    expect(heroesIn(match)).toBe(3);
    // Empty seats do nothing: the match plays on with only its people.
    steps(match, 120);
    expect(heroesIn(match)).toBe(3);
    lobby.dispose();
  });

  it('empties a seat when its player leaves, and keeps a dropped player’s hero standing until they are back', () => {
    const lobby = lobbyFor();
    const ada = enter(lobby, { bots: false });
    const { match } = ada;
    const ben = enter(lobby, { name: 'Ben', room: match.code });
    const key = welcomeOf(ben.wire).key!;
    const seat = ben.player.seat;
    const unit = seat.unit;

    match.drop(ben.player);
    expect(match.held).toBe(1);
    expect(heroesIn(match)).toBe(2);
    const at = { ...unit.pos };
    steps(match, 60);
    // Nobody plays it while he is gone: it stands where it was.
    expect(Math.hypot(unit.pos.x - at.x, unit.pos.z - at.z)).toBeLessThan(0.05);
    const back = enter(lobby, { name: 'Ben', room: match.code, key });
    expect(back.player.seat).toBe(seat);
    expect(seat.unit).toBe(unit);

    match.leave(back.player);
    expect(seat.empty).toBe(true);
    expect(heroesIn(match)).toBe(1);
    expect(lastRoster(ada.wire)!.roster[seat.index]).toMatchObject({ empty: true, name: '' });
    steps(match, 10);
    lobby.dispose();
  });

  it('empties a dropped player’s seat for good when they do not come back in time', () => {
    const lobby = new Lobby({ rng: seeded(22), match: { mapId: MATCH_YARD.id, rejoinSeconds: 1 } });
    const ada = enter(lobby, { bots: false });
    const ben = enter(lobby, { name: 'Ben', room: ada.match.code });
    const seat = ben.player.seat;
    ada.match.drop(ben.player);
    steps(ada.match, 61);
    expect(ada.match.held).toBe(0);
    expect(seat.empty).toBe(true);
    expect(heroesIn(ada.match)).toBe(1);
    lobby.dispose();
  });

  it('keeps empty seats empty from one match to the next', () => {
    const lobby = new Lobby({ rng: seeded(23), match: { mapId: MATCH_YARD.id, target: 1 } });
    const ada = enter(lobby, { bots: false });
    const ben = enter(lobby, { name: 'Ben', room: ada.match.code });
    const { match } = ada;
    const foe = ben.player.seat.unit;
    match.sim.damage(foe, 1e6, ada.player.seat.unit, 'cinderBolt', foe.pos);
    match.step();
    expect(match.winner).toBe(ada.player.seat.team);
    steps(match, 60 * 16);
    expect(match.winner).toBeNull();
    expect(heroesIn(match)).toBe(2);
    expect(match.seats.filter((s) => s.empty).length).toBe(8);
    lobby.dispose();
  });

  it('is not what Quick play opens: its rooms always have bots', () => {
    const lobby = lobbyFor();
    const ada = enter(lobby, { quick: true, bots: false });
    expect(ada.match.quick).toBe(true);
    expect(ada.match.bots).toBe(true);
    expect(heroesIn(ada.match)).toBe(10);
    lobby.dispose();
  });

  it('has bots in every seat nobody plays when its opener says nothing, as before', () => {
    const lobby = lobbyFor();
    const ada = enter(lobby);
    expect(ada.match.bots).toBe(true);
    expect(heroesIn(ada.match)).toBe(10);
    expect(welcomeOf(ada.wire).bots).toBeUndefined();
    lobby.dispose();
  });
});
