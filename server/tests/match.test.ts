// The match server on its own, with no network: seats, joining and leaving,
// what it does with good and bad input, and the bots that fill empty seats.

import { beforeAll, describe, expect, it } from 'vitest';
import { ABILITY_SLOTS, HERO_DATA, HERO_DEFAULT_BODY, HERO_IDS, type HeroId, STANDARD_BUILD, TICK_RATE, cleanBuild, formOf, formsOf } from '../../src/sim/data';
import type { CardInfo } from '../../src/sim/card';
import { DEFAULT_MAP, MAPS, SEATS_PER_TEAM, TEAM_COUNT } from '../../src/sim/net/arena';
import { OWN_ID_SPAN } from '../../src/sim/net/internals';
import {
  type CallHeard,
  type EmoteSeen,
  type Hello,
  INPUT_WINDOW_TICKS,
  type SeatNote,
  LATE_TOO_EARLY,
  MSG,
  PROTOCOL_VERSION,
  type ServerText,
  openMessage,
  peekType,
  quantizeInput,
  readSnapshotHeader,
  writeInputs,
  writePing,
} from '../../src/sim/net/protocol';
import { ByteWriter } from '../../src/sim/net/wire';
import { MapCollision, initPhysics } from '../../src/sim/physics';
import { Sim } from '../../src/sim/sim';
import { BTN, type InputCmd, type SimEvent } from '../../src/sim/types';
import { type BotProfile, type BotSlot, botBuild, hasProfile, knowsForm, profileFor } from '../../src/sim/bots/profiles';
import { Lobby } from '../lobby';
import { Bot, type BotWorld } from '../../src/sim/bots/brain';
import { REPLY_DELAY } from '../../src/sim/bots/orders';
import { navFor } from '../../src/sim/bots/nav';
import { type Connection, HERO_SWITCH, Match, type Player } from '../match';
import { seeded } from './harness';

beforeAll(async () => {
  await initPhysics();
});

interface Wire extends Connection {
  texts: ServerText[];
  binary: Uint8Array[];
  closed: boolean;
}

const wire = (): Wire => {
  const w: Wire = {
    texts: [],
    binary: [],
    closed: false,
    backlog: 0,
    send: (data) => {
      if (typeof data === 'string') w.texts.push(JSON.parse(data) as ServerText);
      else w.binary.push(data.slice());
    },
    close: () => {
      w.closed = true;
    },
  };
  return w;
};

const hello = (name: string, hero = 'pyromancer', extra: Partial<Hello> = {}): Hello => ({
  t: 'hello',
  v: PROTOCOL_VERSION,
  name,
  hero,
  body: null,
  room: null,
  ...extra,
});

const newMatch = (seed = 3, idleBots = true): Match => new Match({ code: 'ROOM1', idleBots, rng: seeded(seed), now: () => 0 });

const seat = (match: Match, name: string, hero?: string, extra?: Partial<Hello>): { player: Player; conn: Wire } => {
  const conn = wire();
  const player = match.join(conn, hello(name, hero, extra));
  if (typeof player === 'string') throw new Error(`Refused: ${player}`);
  return { player, conn };
};

const inputMessage = (firstTick: number, cmds: InputCmd[]): Uint8Array => {
  const w = new ByteWriter();
  writeInputs(w, firstTick, Math.max(0, firstTick - 3), cmds.map(quantizeInput));
  return w.finish();
};

const still = (buttons = 0): InputCmd => ({ moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons });

describe('seats', () => {
  it('starts full of bots: two teams, each with every role', () => {
    const match = newMatch();
    expect(match.seats.length).toBe(TEAM_COUNT * SEATS_PER_TEAM);
    for (let team = 0; team < TEAM_COUNT; team++) {
      const mine = match.seats.filter((s) => s.team === team);
      expect(mine.length).toBe(SEATS_PER_TEAM);
      const roles = new Set(mine.map((s) => HERO_DATA[s.hero].role));
      expect(roles.size).toBe(4);
      expect(new Set(mine.map((s) => s.hero)).size).toBe(SEATS_PER_TEAM);
    }
    expect(new Set(match.seats.map((s) => s.name)).size).toBe(match.seats.length);
    expect(match.roster().every((s) => s.bot)).toBe(true);
    match.dispose();
  });

  it('gives a newcomer a bot\'s seat, the hero they chose, and tells everyone', () => {
    const match = newMatch();
    const ann = seat(match, 'Ann', 'rogue');
    expect(ann.player.seat.hero).toBe('rogue');
    expect(ann.player.seat.unit.hero!.heroId).toBe('rogue');
    expect(ann.player.seat.body).toBe(HERO_DEFAULT_BODY.rogue);
    const welcome = ann.conn.texts[0]!;
    expect(welcome.t).toBe('welcome');
    if (welcome.t !== 'welcome') return;
    expect(welcome.room).toBe('ROOM1');
    expect(welcome.map).toBe(DEFAULT_MAP);
    expect(welcome.roster.filter((s) => !s.bot).map((s) => s.name)).toEqual(['Ann']);

    // The second person plays beside the first, so that friends who join by code are on one side, and the first is told.
    const bob = seat(match, 'Bob', 'cleric', { body: 'male' });
    expect(bob.player.seat.team).toBe(ann.player.seat.team);
    expect(bob.player.seat.body).toBe('male');
    const update = ann.conn.texts.at(-1)!;
    expect(update.t).toBe('roster');
    if (update.t === 'roster') expect(update.roster.filter((s) => !s.bot).length).toBe(2);
    expect(match.humans).toBe(2);
    match.dispose();
  });

  it('seats a newcomer with the build they chose, and the standard form wherever the build makes no sense', () => {
    const match = newMatch();
    const ann = seat(match, 'Ann', 'warrior', { build: { primary: 1, ult: 1 } });
    expect(ann.player.seat.unit.hero!.build).toEqual({ ...STANDARD_BUILD, primary: 1, ult: 1 });
    const bob = seat(match, 'Bob', 'warrior', { build: { q: 42, f: 1 } });
    expect(bob.player.seat.unit.hero!.build).toEqual({ ...STANDARD_BUILD, f: 1 });
    const cat = seat(match, 'Cat', 'pyromancer');
    expect(cat.player.seat.unit.hero!.build).toEqual(STANDARD_BUILD);
    // Every bot's build names real forms too.
    for (const s of match.seats) expect(cleanBuild(s.hero, s.unit.hero!.build)).toEqual(s.unit.hero!.build);
    match.dispose();
  });

  it('copes with a shared name and a hero that does not exist', () => {
    const match = newMatch();
    const first = seat(match, 'Sam');
    const second = seat(match, 'Sam', 'not-a-hero');
    expect(first.player.name).toBe('Sam');
    expect(second.player.name).toBe('Sam 2');
    expect((HERO_IDS as readonly string[]).includes(second.player.seat.hero)).toBe(true);
    match.dispose();
  });

  it('refuses an old game version and a full room', () => {
    const match = newMatch();
    expect(match.join(wire(), hello('Old', 'rogue', { v: PROTOCOL_VERSION + 1 }))).toBe('version');
    // A page built from other rules than the server's is out of date too, however it numbers its messages.
    expect(match.join(wire(), hello('Stale', 'rogue', { rules: 'f00df00df00d' }))).toBe('version');
    for (let i = 0; i < TEAM_COUNT * SEATS_PER_TEAM; i++) seat(match, `P${i}`);
    expect(match.join(wire(), hello('Late'))).toBe('room-full');
    const perTeam = [0, 1].map((t) => match.seats.filter((s) => s.team === t && s.player).length);
    expect(perTeam).toEqual([SEATS_PER_TEAM, SEATS_PER_TEAM]);
    match.dispose();
  });

  it('hands the seat back to a bot when a player leaves', () => {
    const match = newMatch(3, false);
    const ann = seat(match, 'Ann', 'warrior');
    const bob = seat(match, 'Bob');
    const unit = ann.player.seat.unit;
    for (let i = 0; i < 30; i++) match.step();
    const start = { ...unit.pos };
    match.leave(ann.player);
    expect(match.humans).toBe(1);
    expect(ann.player.seat.player).toBeNull();
    expect(ann.player.seat.unit).toBe(unit);
    expect(ann.player.seat.name).not.toBe('Ann');
    const update = bob.conn.texts.at(-1)!;
    expect(update.t === 'roster' && update.roster.filter((s) => !s.bot).length).toBe(1);
    // The bot carries on with the same hero from where it stands.
    for (let i = 0; i < TICK_RATE * 6; i++) match.step();
    expect(Math.hypot(unit.pos.x - start.x, unit.pos.z - start.z)).toBeGreaterThan(3);
    match.dispose();
  });
});

describe('changing hero or team in the room', () => {
  /** The last word the player had about their seat. */
  const lastNote = (conn: Wire): SeatNote | undefined => conn.texts.filter((t): t is SeatNote => t.t === 'seat').at(-1);
  /** Stands a hero far out from their gate. */
  const outInTheField = (match: Match, p: Player): void => {
    p.seat.unit.pos = { x: 0, y: 0.2, z: 0 };
    p.seat.unit.vel = { x: 0, y: 0, z: 0 };
  };
  const steps = (match: Match, n: number): void => {
    for (let i = 0; i < n; i++) match.step();
  };

  it('seats friends who join by code on one team, until it is full, and honours a team asked for', () => {
    const match = newMatch();
    const people = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve'].map((name) => seat(match, name));
    expect(new Set(people.map((p) => p.player.seat.team)).size).toBe(1);
    const theirs = people[0]!.player.seat.team;
    // The sixth has no room there, so goes to the other side.
    expect(seat(match, 'Fay').player.seat.team).not.toBe(theirs);
    // Asking for a team with room gets it; asking for a full one gets a seat on the other.
    const other = newMatch();
    expect(seat(other, 'Ann', 'rogue', { team: 1 }).player.seat.team).toBe(1);
    expect(seat(other, 'Bob', 'rogue', { team: 0 }).player.seat.team).toBe(0);
    expect(seat(match, 'Gus', 'rogue', { team: theirs }).player.seat.team).not.toBe(theirs);
    match.dispose();
    other.dispose();
  });

  it('changes hero at the gate at once, in the same seat, with the same tally', () => {
    const match = newMatch();
    const ann = seat(match, 'Ann', 'warrior');
    const bob = seat(match, 'Bob', 'rogue');
    steps(match, 5);
    const seatWas = ann.player.seat;
    const unitWas = seatWas.unit;
    seatWas.defeats = 3;
    match.pick(ann.player, { hero: 'pyromancer', body: 'male', build: { primary: 1 } });
    steps(match, 1);
    expect(ann.player.seat).toBe(seatWas);
    expect(seatWas.hero).toBe('pyromancer');
    expect(seatWas.body).toBe('male');
    expect(seatWas.unit).not.toBe(unitWas);
    expect(seatWas.unit.hero!.heroId).toBe('pyromancer');
    expect(seatWas.unit.hero!.build).toEqual(cleanBuild('pyromancer', { primary: 1 }));
    expect(seatWas.defeats).toBe(3);
    expect(seatWas.name).toBe('Ann');
    expect(match.sim.units.includes(unitWas)).toBe(false);
    expect(match.humans).toBe(2);
    expect(lastNote(ann.conn)).toEqual({ t: 'seat', seat: seatWas.index, team: seatWas.team, waiting: null });
    // Everyone is told who is in which seat now.
    const roster = bob.conn.texts.filter((t) => t.t === 'roster').at(-1);
    expect(roster?.t === 'roster' && roster.roster[seatWas.index]).toMatchObject({ hero: 'pyromancer', unit: seatWas.unit.id, name: 'Ann', bot: false });
    match.dispose();
  });

  it('holds a change asked for out in the field until the hero is back at the gate', () => {
    const match = newMatch();
    const ann = seat(match, 'Ann', 'warrior');
    steps(match, 5);
    outInTheField(match, ann.player);
    const unitWas = ann.player.seat.unit;
    match.pick(ann.player, { hero: 'cleric', body: null });
    steps(match, TICK_RATE * 2);
    expect(ann.player.seat.unit).toBe(unitWas);
    expect(ann.player.seat.hero).toBe('warrior');
    expect(lastNote(ann.conn)?.waiting).toEqual({ hero: 'cleric', body: HERO_DEFAULT_BODY.cleric, team: ann.player.seat.team });
    // Walking back in through the gate makes it.
    const gate = match.map.spawns.find((s) => s.team === undefined || s.team === ann.player.seat.team)!;
    unitWas.pos = { ...gate.pos };
    steps(match, 2);
    expect(ann.player.seat.hero).toBe('cleric');
    expect(lastNote(ann.conn)?.waiting).toBeNull();
    match.dispose();
  });

  it('holds a change asked for while down until the hero comes back, without cutting the wait short', () => {
    const match = newMatch();
    const ann = seat(match, 'Ann', 'warrior');
    const bob = seat(match, 'Bob', 'rogue', { team: 1 });
    steps(match, 5);
    outInTheField(match, ann.player);
    const unitWas = ann.player.seat.unit;
    match.sim.damage(unitWas, 1e6, bob.player.seat.unit, 'cinderBolt', unitWas.pos);
    expect(unitWas.alive).toBe(false);
    const back = unitWas.respawnTick;
    match.pick(ann.player, { hero: 'shaman', body: null });
    while (match.tick < back - 1) {
      match.step();
      expect(ann.player.seat.unit).toBe(unitWas);
    }
    steps(match, 3);
    expect(ann.player.seat.hero).toBe('shaman');
    expect(ann.player.seat.unit.alive).toBe(true);
    match.dispose();
  });

  it('calls off a waiting change when asked for what is already played', () => {
    const match = newMatch();
    const ann = seat(match, 'Ann', 'warrior');
    steps(match, 5);
    outInTheField(match, ann.player);
    match.pick(ann.player, { hero: 'cleric', body: null });
    expect(ann.player.wanted).not.toBeNull();
    match.pick(ann.player, { hero: 'warrior', body: ann.player.seat.body, build: ann.player.seat.unit.hero!.build });
    expect(ann.player.wanted).toBeNull();
    expect(lastNote(ann.conn)?.waiting).toBeNull();
    match.dispose();
  });

  it('moves a player to the other team at the gate, and the bot they replace takes their old seat', () => {
    const match = newMatch();
    const ann = seat(match, 'Ann', 'warrior');
    const bob = seat(match, 'Bob', 'rogue');
    steps(match, 5);
    const from = ann.player.seat;
    const fromUnit = from.unit;
    from.defeats = 4;
    const team = 1 - from.team;
    match.pick(ann.player, { hero: 'warrior', body: from.body, build: fromUnit.hero!.build, team });
    steps(match, 1);
    const to = ann.player.seat;
    expect(to).not.toBe(from);
    expect(to.team).toBe(team);
    expect(to.hero).toBe('warrior');
    expect(to.name).toBe('Ann');
    expect(to.defeats).toBe(4);
    // The old seat is a bot's now, playing on with the hero where it stood, with the bot's own name and tally.
    expect(from.player).toBeNull();
    expect(from.unit).toBe(fromUnit);
    expect(from.defeats).toBe(0);
    expect(from.name).not.toBe('Ann');
    expect(lastNote(ann.conn)).toMatchObject({ seat: to.index, team, waiting: null });
    expect(match.roster().filter((s) => !s.bot)).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'Ann', team, seat: to.index }), expect.objectContaining({ name: 'Bob', team: bob.player.seat.team })]),
    );
    expect(match.humans).toBe(2);
    match.dispose();
  });

  it('keeps a player where they are when the team they ask for is full of people', () => {
    const match = newMatch();
    const ann = seat(match, 'Ann', 'warrior', { team: 0 });
    for (const name of ['B', 'C', 'D', 'E', 'F']) seat(match, name, 'rogue', { team: 1 });
    match.pick(ann.player, { hero: 'warrior', body: ann.player.seat.body, team: 1 });
    expect(ann.player.seat.team).toBe(0);
    expect(ann.player.wanted).toBeNull();
    expect(lastNote(ann.conn)?.note).toMatch(/full/);
    match.dispose();
  });

  it('changes at once anywhere between matches, and no more often than once a second', () => {
    const match = new Match({ code: 'ROOM1', idleBots: true, rng: seeded(3), now: () => 0, target: 1, restSeconds: 30 });
    const ann = seat(match, 'Ann', 'warrior');
    const bob = seat(match, 'Bob', 'rogue', { team: 1 });
    steps(match, 5);
    match.sim.damage(bob.player.seat.unit, 1e6, ann.player.seat.unit, 'cinderBolt', bob.player.seat.unit.pos);
    steps(match, 1);
    expect(match.winner).toBe(ann.player.seat.team);
    steps(match, TICK_RATE * HERO_SWITCH.gapSeconds);
    outInTheField(match, ann.player);
    match.pick(ann.player, { hero: 'druid', body: null });
    expect(ann.player.seat.hero).toBe('druid');
    // A second change straight after waits out the gap.
    match.pick(ann.player, { hero: 'necromancer', body: null });
    expect(ann.player.seat.hero).toBe('druid');
    steps(match, TICK_RATE * HERO_SWITCH.gapSeconds + 1);
    expect(ann.player.seat.hero).toBe('necromancer');
    match.dispose();
  });
});

describe('titles', () => {
  /** The title each person's seat shows on the roster a player was last sent, by name. */
  const titlesSeen = (conn: Wire): Record<string, number | undefined> => {
    const last = conn.texts.filter((t) => t.t === 'roster' || t.t === 'welcome').at(-1);
    const roster = last && (last.t === 'roster' || last.t === 'welcome') ? last.roster : [];
    return Object.fromEntries(roster.filter((s) => !s.bot).map((s) => [s.name, s.title]));
  };

  it('shows everyone the title each person wears, and none for bots or for anything that is not a title', () => {
    const match = newMatch();
    seat(match, 'Ann', 'warrior', { title: 2 });
    seat(match, 'Bob', 'rogue');
    seat(match, 'Cat', 'cleric', { title: 9 });
    seat(match, 'Dan', 'druid', { title: 1.5 });
    // A title belongs to its hero, so one sent with a hero that does not exist is not worn.
    seat(match, 'Eve', 'not-a-hero', { title: 1 });
    const fay = seat(match, 'Fay', 'shaman', { title: 0 });
    expect(titlesSeen(fay.conn)).toEqual({ Ann: 2, Bob: undefined, Cat: undefined, Dan: undefined, Eve: undefined, Fay: 0 });
    expect(match.roster().filter((s) => s.bot).every((s) => !('title' in s))).toBe(true);
    match.dispose();
  });

  it('puts on another title at once, even out in the field, and tells everyone', () => {
    const match = newMatch();
    const ann = seat(match, 'Ann', 'warrior', { title: 0 });
    const bob = seat(match, 'Bob', 'rogue');
    for (let i = 0; i < 5; i++) match.step();
    ann.player.seat.unit.pos = { x: 0, y: 0.2, z: 0 };
    const unitWas = ann.player.seat.unit;
    const same = { hero: 'warrior', body: ann.player.seat.body, build: unitWas.hero!.build };
    match.pick(ann.player, { ...same, title: 3 });
    expect(ann.player.seat.unit).toBe(unitWas);
    expect(ann.player.wanted).toBeNull();
    expect(titlesSeen(bob.conn).Ann).toBe(3);
    // Taking it off.
    match.pick(ann.player, { ...same, title: -1 });
    expect(titlesSeen(bob.conn).Ann).toBeUndefined();
    // A pick that says nothing of titles keeps the one worn.
    match.pick(ann.player, { ...same, title: 1 });
    const told = bob.conn.texts.length;
    match.pick(ann.player, same);
    expect(ann.player.seat.title).toBe(1);
    expect(bob.conn.texts.length).toBe(told);
    match.dispose();
  });

  it('wears the title picked with a new hero, and none if none was picked', () => {
    const match = newMatch();
    const ann = seat(match, 'Ann', 'warrior', { title: 2 });
    for (let i = 0; i < 5; i++) match.step();
    match.pick(ann.player, { hero: 'templar', body: null, title: 1 });
    expect(ann.player.seat.hero).toBe('templar');
    expect(ann.player.seat.title).toBe(1);
    for (let i = 0; i < TICK_RATE * HERO_SWITCH.gapSeconds + 1; i++) match.step();
    match.pick(ann.player, { hero: 'cleric', body: null });
    expect(ann.player.seat.hero).toBe('cleric');
    expect(ann.player.seat.title).toBe(-1);
    match.dispose();
  });

  it('takes a title with its player: off a seat a bot takes over, kept while a dropped link is waited for', () => {
    const match = new Match({ code: 'ROOM1', idleBots: true, rng: seeded(3), now: () => 0, rejoinSeconds: 1 });
    const ann = seat(match, 'Ann', 'warrior', { title: 2 });
    const bob = seat(match, 'Bob', 'rogue', { title: 1 });
    const cat = seat(match, 'Cat', 'cleric', { title: 0 });
    for (let i = 0; i < 5; i++) match.step();
    // Moving team: the bot that takes the seat left behind wears nothing; the player keeps their title.
    const from = ann.player.seat;
    match.pick(ann.player, { hero: 'warrior', body: from.body, build: from.unit.hero!.build, team: 1 - from.team });
    expect(ann.player.seat).not.toBe(from);
    expect(ann.player.seat.title).toBe(2);
    expect(from.title).toBe(-1);
    // Leaving: the bot that takes over wears nothing.
    const bobSeat = bob.player.seat;
    match.leave(bob.player);
    expect(bobSeat.title).toBe(-1);
    // A dropped link: the bot covering under their name wears their title until the seat is given up.
    const catSeat = cat.player.seat;
    match.drop(cat.player);
    expect(match.roster()[catSeat.index]).toMatchObject({ name: 'Cat', away: true, title: 0 });
    for (let i = 0; i < TICK_RATE + 2; i++) match.step();
    expect(catSeat.away).toBeNull();
    expect(match.roster()[catSeat.index]!.title).toBeUndefined();
    match.dispose();
  });
});

describe('cards', () => {
  const card: CardInfo = { hero: 'warrior', body: 'male', backdrop: 'gilded', titleHero: 'shaman', title: 3, seasonTitle: 'ashborn', crest: 5, rank: 8, level: 17 };
  /** The card each person's seat shows on the roster a player was last sent, by name. */
  const cardsSeen = (conn: Wire): Record<string, CardInfo | undefined> => {
    const last = conn.texts.filter((t) => t.t === 'roster' || t.t === 'welcome').at(-1);
    const roster = last && (last.t === 'roster' || last.t === 'welcome') ? last.roster : [];
    return Object.fromEntries(roster.filter((s) => !s.bot).map((s) => [s.name, s.card]));
  };

  it('shows everyone each person\'s card, and none for bots', () => {
    const match = newMatch();
    seat(match, 'Ann', 'warrior', { card });
    const bob = seat(match, 'Bob', 'rogue');
    expect(cardsSeen(bob.conn)).toEqual({ Ann: card, Bob: undefined });
    expect(match.roster().filter((s) => s.bot).every((s) => !('card' in s))).toBe(true);
    match.dispose();
  });

  it('shows a new card at once, out in the field, without changing the hero', () => {
    const match = newMatch();
    const ann = seat(match, 'Ann', 'warrior', { card });
    const bob = seat(match, 'Bob', 'rogue');
    for (let i = 0; i < 5; i++) match.step();
    ann.player.seat.unit.pos = { x: 0, y: 0.2, z: 0 };
    const unitWas = ann.player.seat.unit;
    const same = { hero: 'warrior', body: ann.player.seat.body, build: unitWas.hero!.build };
    const next = { ...card, backdrop: 'fanewood' as const, rank: 9 };
    match.pick(ann.player, { ...same, card: next });
    expect(ann.player.seat.unit).toBe(unitWas);
    expect(cardsSeen(bob.conn).Ann).toEqual(next);
    // The same card again tells nobody anything.
    const told = bob.conn.texts.length;
    match.pick(ann.player, { ...same, card: { ...next } });
    match.pick(ann.player, same);
    expect(bob.conn.texts.length).toBe(told);
    expect(ann.player.seat.card).toEqual(next);
    // While a change of hero waits for the gate, the new card is shown at once.
    match.pick(ann.player, { hero: 'cleric', body: null, card });
    expect(ann.player.wanted).not.toBeNull();
    expect(cardsSeen(bob.conn).Ann).toEqual(card);
    match.dispose();
  });

  it('goes with its player: off a seat a bot takes over, kept while a dropped link is waited for', () => {
    const match = new Match({ code: 'ROOM1', idleBots: true, rng: seeded(3), now: () => 0, rejoinSeconds: 1 });
    const ann = seat(match, 'Ann', 'warrior', { card });
    const bob = seat(match, 'Bob', 'rogue', { card });
    const cat = seat(match, 'Cat', 'cleric', { card });
    for (let i = 0; i < 5; i++) match.step();
    const from = ann.player.seat;
    match.pick(ann.player, { hero: 'warrior', body: from.body, build: from.unit.hero!.build, team: 1 - from.team });
    expect(ann.player.seat).not.toBe(from);
    expect(ann.player.seat.card).toEqual(card);
    expect(from.card).toBeNull();
    const bobSeat = bob.player.seat;
    match.leave(bob.player);
    expect(bobSeat.card).toBeNull();
    const catSeat = cat.player.seat;
    match.drop(cat.player);
    expect(match.roster()[catSeat.index]).toMatchObject({ name: 'Cat', away: true, card });
    for (let i = 0; i < TICK_RATE + 2; i++) match.step();
    expect(match.roster()[catSeat.index]!.card).toBeUndefined();
    match.dispose();
  });
});

describe('emotes', () => {
  const emotes = (conn: Wire) => conn.texts.filter((t): t is EmoteSeen => t.t === 'emote');

  it('says in the welcome that emotes are passed on, and passes one to everyone else in the match, friend and foe', () => {
    const match = newMatch();
    const ann = seat(match, 'Ann', 'warrior', { team: 0 });
    const bob = seat(match, 'Bob', 'cleric', { team: 0 });
    const cat = seat(match, 'Cat', 'rogue', { team: 1 });
    expect(ann.conn.texts[0]).toMatchObject({ t: 'welcome', emotes: true });
    match.emote(ann.player, { emote: 'wave' });
    const seen = { t: 'emote', seat: ann.player.seat.index, emote: 'wave' };
    expect(emotes(bob.conn)).toEqual([seen]);
    expect(emotes(cat.conn)).toEqual([seen]);
    expect(emotes(ann.conn)).toEqual([]);
    match.dispose();
  });

  it('keeps a player from flooding the match, and says nothing for a hero who is down', () => {
    const match = newMatch();
    const ann = seat(match, 'Ann', 'warrior', { team: 0 });
    const bob = seat(match, 'Bob', 'cleric', { team: 1 });
    for (const emote of ['wave', 'bow', 'dance', 'cheer'] as const) match.emote(ann.player, { emote });
    expect(emotes(bob.conn).map((e) => e.emote)).toEqual(['wave', 'bow']);
    for (let i = 0; i < TICK_RATE * 2; i++) match.step();
    match.emote(ann.player, { emote: 'sit' });
    expect(emotes(bob.conn).map((e) => e.emote)).toEqual(['wave', 'bow', 'sit']);
    for (let i = 0; i < TICK_RATE * 4; i++) match.step();
    ann.player.seat.unit.alive = false;
    match.emote(ann.player, { emote: 'own' });
    expect(emotes(bob.conn).length).toBe(3);
    match.dispose();
  });
});

describe('team calls', () => {
  const calls = (conn: Wire) => conn.texts.filter((t): t is CallHeard => t.t === 'call');

  it('says in the welcome that calls are passed on', () => {
    const match = newMatch();
    const ann = seat(match, 'Ann', 'warrior');
    expect(ann.conn.texts[0]).toMatchObject({ t: 'welcome', calls: true });
    match.dispose();
  });

  it('passes a call to the rest of the caller\'s team, and to nobody else', () => {
    const match = newMatch();
    const ann = seat(match, 'Ann', 'warrior', { team: 0 });
    const bob = seat(match, 'Bob', 'cleric', { team: 0 });
    const cat = seat(match, 'Cat', 'rogue', { team: 1 });
    match.call(ann.player, { call: 'heal' });
    expect(calls(bob.conn)).toEqual([{ t: 'call', seat: ann.player.seat.index, call: 'heal' }]);
    expect(calls(ann.conn)).toEqual([]);
    expect(calls(cat.conn)).toEqual([]);
    match.dispose();
  });

  it('carries the spot of a ping, names a foe only if it is one, and tells how full an ultimate is', () => {
    const match = newMatch();
    const ann = seat(match, 'Ann', 'warrior', { team: 0 });
    const bob = seat(match, 'Bob', 'cleric', { team: 0 });
    const foe = match.seats.find((s) => s.team === 1)!;
    const at = { x: 3, y: 0.5, z: -7 };
    match.call(ann.player, { call: 'enemy', at, unit: foe.unit.id });
    // A friend is not an enemy, so the ping keeps its spot and loses the name.
    match.step();
    match.call(ann.player, { call: 'here', at, unit: bob.player.seat.unit.id });
    // A ping with no spot says nothing.
    match.call(ann.player, { call: 'enemy', at: null });
    ann.player.seat.unit.hero!.ult = 73.6;
    match.call(ann.player, { call: 'ult' });
    expect(calls(bob.conn)).toEqual([
      { t: 'call', seat: ann.player.seat.index, call: 'enemy', at, unit: foe.unit.id },
      { t: 'call', seat: ann.player.seat.index, call: 'here', at },
      { t: 'call', seat: ann.player.seat.index, call: 'ult', charge: 73 },
    ]);
    match.dispose();
  });

  it('keeps a player from flooding their team: a few at once, then one now and then, and a call pressed twice is said once', () => {
    const match = newMatch();
    const ann = seat(match, 'Ann', 'warrior', { team: 0 });
    const bob = seat(match, 'Bob', 'cleric', { team: 0 });
    match.call(ann.player, { call: 'thanks' });
    match.call(ann.player, { call: 'thanks' });
    expect(calls(bob.conn).length).toBe(1);
    for (const call of ['group', 'push', 'hold', 'back'] as const) match.call(ann.player, { call });
    expect(calls(bob.conn).map((c) => c.call)).toEqual(['thanks', 'group', 'push']);
    for (let i = 0; i < TICK_RATE * 2; i++) match.step();
    match.call(ann.player, { call: 'back' });
    expect(calls(bob.conn).map((c) => c.call)).toEqual(['thanks', 'group', 'push', 'back']);
    match.dispose();
  });

  it('is taken by the bots on the caller\'s team, one of which says a moment later that it is on its way', () => {
    const match = newMatch(3, false);
    const ann = seat(match, 'Ann', 'warrior', { team: 0 });
    const bob = seat(match, 'Bob', 'cleric', { team: 0 });
    const cat = seat(match, 'Cat', 'rogue', { team: 1 });
    for (let i = 0; i < 5; i++) match.step();
    match.call(ann.player, { call: 'group' });
    const mates = match.seats.filter((s) => s.team === 0 && s.player === null);
    const foes = match.seats.filter((s) => s.team === 1 && s.player === null);
    expect(mates.length).toBe(3);
    expect(mates.every((s) => s.bot.asked === 'group')).toBe(true);
    expect(foes.every((s) => s.bot.asked === null)).toBe(true);
    for (let i = 0; i < Math.round(REPLY_DELAY * TICK_RATE) + 1; i++) match.step();
    const said = calls(ann.conn);
    expect(said.length).toBe(1);
    expect(said[0]!.call).toBe('omw');
    expect(mates.map((s) => s.index)).toContain(said[0]!.seat);
    // Bob hears both: Ann's call, and the bot's answer.
    expect(calls(bob.conn).map((c) => c.call)).toEqual(['group', 'omw']);
    expect(calls(cat.conn)).toEqual([]);
    match.dispose();
  });

  it('gets no answer in a room without bots, where the seats nobody plays stand empty', () => {
    const match = new Match({ code: 'ROOM1', idleBots: false, bots: false, rng: seeded(3), now: () => 0 });
    const ann = seat(match, 'Ann', 'warrior', { team: 0 });
    const bob = seat(match, 'Bob', 'cleric', { team: 0 });
    for (let i = 0; i < 5; i++) match.step();
    match.call(ann.player, { call: 'group' });
    for (let i = 0; i < Math.round(REPLY_DELAY * TICK_RATE) + 2; i++) match.step();
    expect(calls(ann.conn)).toEqual([]);
    expect(calls(bob.conn).map((c) => c.call)).toEqual(['group']);
    match.dispose();
  });
});

describe('what a player sends', () => {
  it('uses each input on the tick it is meant for and repeats the last one when none comes', () => {
    const match = newMatch();
    const { player } = seat(match, 'Ann');
    for (let i = 0; i < 5; i++) match.step();
    const next = match.tick + 1;
    const run: InputCmd = { moveX: 0, moveZ: 1, yaw: 0, pitch: 0, buttons: 0 };
    expect(match.receive(player, inputMessage(next, [run, run, run]))).toBe(true);
    for (let i = 0; i < 3; i++) match.step();
    expect(player.appliedTick).toBe(next + 2);
    expect(player.starvedTicks).toBe(0);
    for (let i = 0; i < 4; i++) match.step();
    expect(player.starvedTicks).toBe(4);
    expect(player.lastCmd.moveZ).toBe(1);
    match.dispose();
  });

  it('stands a hero still once its player has sent nothing for half a second, and takes them up again when they return', () => {
    const match = newMatch();
    const { player } = seat(match, 'Ann');
    const unit = player.seat.unit;
    for (let i = 0; i < 5; i++) match.step();
    const fire: InputCmd = { moveX: 0, moveZ: 1, yaw: 0.4, pitch: 0.1, buttons: 1 };
    expect(match.receive(player, inputMessage(match.tick + 1, [fire]))).toBe(true);
    // A short gap: the hero carries on.
    for (let i = 0; i < 20; i++) match.step();
    expect(player.lastCmd).toMatchObject({ moveZ: 1, buttons: 1 });
    const { yaw, pitch } = player.lastCmd;
    expect(yaw).toBeCloseTo(0.4, 2);
    // A long one: it lets go of the keys but keeps looking where it was looking.
    for (let i = 0; i < 20; i++) match.step();
    expect(player.lastCmd).toEqual({ moveX: 0, moveZ: 0, buttons: 0, yaw, pitch });
    const at = { x: unit.pos.x, z: unit.pos.z };
    for (let i = 0; i < 60; i++) match.step();
    expect(Math.hypot(unit.pos.x - at.x, unit.pos.z - at.z)).toBeLessThan(0.5);
    // The player returns.
    expect(match.receive(player, inputMessage(match.tick + 1, [fire]))).toBe(true);
    match.step();
    expect(player.lastCmd).toMatchObject({ moveZ: 1, buttons: 1 });
    expect(player.quietTicks).toBe(0);
    match.dispose();
  });

  it('reports a late input and still counts a button tapped in it', () => {
    const match = newMatch();
    const { player, conn } = seat(match, 'Ann');
    for (let i = 0; i < 10; i++) match.step();
    conn.binary.length = 0;
    expect(match.receive(player, inputMessage(match.tick - 1, [still(BTN.JUMP)]))).toBe(true);
    expect(player.lateInputs).toBe(1);
    expect(player.carryButtons & BTN.JUMP).toBe(BTN.JUMP);
    match.step();
    const header = readSnapshotHeader(openMessage(conn.binary[0]!));
    expect(header.late).toBe(2);
    expect(header.unit).toBe(player.seat.unit.id);

    // The tap rides along with the next input that is on time.
    expect(match.receive(player, inputMessage(match.tick + 1, [still()]))).toBe(true);
    const up = player.seat.unit.pos.y;
    for (let i = 0; i < 6; i++) match.step();
    expect(player.carryButtons).toBe(0);
    expect(player.seat.unit.pos.y).toBeGreaterThan(up + 0.1);
    match.dispose();
  });

  it('shrugs off rubbish without falling over', () => {
    const match = newMatch();
    const { player, conn } = seat(match, 'Ann');
    match.step();
    expect(match.receive(player, new Uint8Array(0))).toBe(false);
    expect(match.receive(player, new Uint8Array([99, 1, 2, 3]))).toBe(false);
    expect(match.receive(player, new Uint8Array([MSG.INPUT, 5]))).toBe(false);
    expect(match.receive(player, new Uint8Array(4000))).toBe(false);
    expect(match.receive(player, inputMessage(match.tick + INPUT_WINDOW_TICKS + 500, [still()]))).toBe(true);
    expect(player.late).toBe(LATE_TOO_EARLY);
    expect(player.waiting.size).toBe(0);

    conn.binary.length = 0;
    const ping = new ByteWriter();
    writePing(ping, MSG.PING, 1234.5);
    expect(match.receive(player, ping.finish())).toBe(true);
    expect(peekType(conn.binary[0]!)).toBe(MSG.PONG);
    expect(openMessage(conn.binary[0]!).f64()).toBe(1234.5);
    for (let i = 0; i < 30; i++) match.step();
    match.dispose();
  });

  it('numbers what each hero makes from that hero\'s own range and says who caused what', () => {
    const match = newMatch();
    const { player } = seat(match, 'Ann', 'pyromancer');
    const me = player.seat.unit.id;
    const seen: { cause: number; ev: SimEvent }[] = [];
    const take = match.sim.takeEvents.bind(match.sim);
    match.sim.takeEvents = () => {
      const out = take();
      for (const e of out) seen.push({ cause: e.cause, ev: e.ev as SimEvent });
      return out;
    };
    for (let i = 0; i < 40; i++) {
      match.receive(player, inputMessage(match.tick + 1, [still(BTN.FIRE)]));
      match.step();
    }
    const fired = seen.filter((e) => e.ev.type === 'fire');
    expect(fired.length).toBeGreaterThan(1);
    for (const e of fired) {
      expect(e.cause).toBe(me);
      if (e.ev.type === 'fire') expect(Math.floor(e.ev.projectile / OWN_ID_SPAN)).toBe(me);
    }
    expect(match.sim.ownIds(me)).toBe(fired.length);
    for (const p of match.sim.projectiles) expect(Math.floor(p.id / OWN_ID_SPAN)).toBe(me);
    match.dispose();
  });
});

describe('rooms', () => {
  it('opens a room for someone with no code and seats a friend who has it', () => {
    const lobby = new Lobby({ rng: seeded(11), match: { idleBots: true } });
    const ann = lobby.enter(wire(), hello('Ann'));
    expect(ann).not.toBeNull();
    const code = ann!.match.code;
    expect(code).toMatch(/^[A-Z2-9]{5}$/);
    const bob = lobby.enter(wire(), hello('Bob', 'cleric', { room: code.toLowerCase() }));
    expect(bob!.match).toBe(ann!.match);
    expect(lobby.playerCount).toBe(2);

    const lost = wire();
    expect(lobby.enter(lost, hello('Cy', 'rogue', { room: 'ZZZZZ' }))).toBeNull();
    expect(lost.closed).toBe(true);
    expect(lost.texts[0]).toMatchObject({ t: 'error', code: 'room-not-found' });
    lobby.dispose();
  });

  it('closes a room once everyone has gone, and keeps to its limit', () => {
    const lobby = new Lobby({ rng: seeded(12), maxRooms: 1, emptyRoomSeconds: 1, match: { idleBots: true } });
    const ann = lobby.enter(wire(), hello('Ann'))!;
    const full = wire();
    expect(lobby.enter(full, hello('Bob'))).toBeNull();
    expect(full.texts[0]).toMatchObject({ t: 'error', code: 'server-full' });
    ann.match.leave(ann.player);
    for (let i = 0; i < TICK_RATE * 2; i++) lobby.step();
    expect(lobby.rooms.size).toBe(0);
    lobby.dispose();
  });
});

describe('bots', () => {
  const sensible = (p: BotProfile, what: string): void => {
    expect(p.range, what).toBeGreaterThan(0);
    expect(p.keepAt, what).toBeGreaterThan(0);
    expect(p.keepAt, what).toBeLessThan(p.range + 1);
    expect(p.shotSpeed, what).toBeGreaterThan(0);
    for (const uses of Object.values(p.uses)) {
      for (const use of uses ?? []) {
        for (const n of [use.near, use.far, use.below, use.hold, use.chance]) {
          if (n !== undefined) expect(Number.isFinite(n) && n >= 0, `${what} ${JSON.stringify(use)}`).toBe(true);
        }
        if (use.near !== undefined && use.far !== undefined) expect(use.far).toBeGreaterThan(use.near);
      }
    }
  };

  it('has a plan for every hero, with sensible distances', () => {
    for (const hero of HERO_IDS) {
      expect(hasProfile(hero), hero).toBe(true);
      const base = profileFor(hero);
      const stances = ['', ...Object.keys(base.stances ?? {})];
      for (const stance of stances) sensible(profileFor(hero, stance), `${hero} ${stance}`);
      // Every hero's bot uses all four of its ability buttons in its usual stance.
      expect(Object.keys(base.uses).sort()).toEqual(['alt', 'f', 'q', 'ult']);
    }
    // A hero added later still gets something workable.
    expect(profileFor('someone-new').range).toBeGreaterThan(0);
  });

  it('has a plan for every other form a button can carry', () => {
    for (const hero of HERO_IDS) {
      const standard = profileFor(hero);
      expect(profileFor(hero, '', STANDARD_BUILD)).toBe(standard);
      for (const slot of ABILITY_SLOTS) {
        formsOf(hero, slot).forEach((form, i) => {
          if (i === 0) return;
          expect(knowsForm(hero, form), `${hero} ${form}`).toBe(true);
          const p = profileFor(hero, '', { ...STANDARD_BUILD, [slot]: i });
          sensible(p, `${hero} ${form}`);
          // The form brings a plan for its own button and leaves the others alone.
          for (const other of ['alt', 'q', 'f', 'ult'] satisfies BotSlot[]) {
            if (other !== slot) expect(p.uses[other]).toBe(standard.uses[other]);
          }
          expect(Object.keys(p.uses).sort()).toEqual(['alt', 'f', 'q', 'ult']);
        });
      }
    }
    // A build from somewhere unexpected does no harm.
    expect(profileFor('someone-new', '', { ...STANDARD_BUILD, q: 3 }).range).toBeGreaterThan(0);
    expect(profileFor('warrior', '', { ...STANDARD_BUILD, q: 99 })).toEqual(profileFor('warrior'));
  });

  it('brings builds of its own, and every form gets its turn', () => {
    const rng = seeded(5);
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      for (const hero of HERO_IDS) {
        const build = botBuild(hero, rng);
        expect(cleanBuild(hero, build)).toEqual(build);
        for (const slot of ABILITY_SLOTS) seen.add(formOf(hero, slot, build));
      }
    }
    for (const hero of HERO_IDS) for (const slot of ABILITY_SLOTS) for (const form of formsOf(hero, slot)) expect(seen.has(form), form).toBe(true);
  });

  it('leaves out the two short weapons it plays badly in a duel, and only those', () => {
    const rng = seeded(5);
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      for (const hero of HERO_IDS) {
        const build = botBuild(hero, rng, true);
        for (const slot of ABILITY_SLOTS) seen.add(formOf(hero, slot, build));
      }
    }
    const missing = HERO_IDS.flatMap((hero) => ABILITY_SLOTS.flatMap((slot) => formsOf(hero, slot).filter((form) => !seen.has(form))));
    expect(missing.sort()).toEqual(['knifework', 'tollingMace']);
    // One roll for each button either way, so the rest of a seeded duel does not shift.
    const a = seeded(9);
    const b = seeded(9);
    botBuild('templar', a, true);
    botBuild('templar', b);
    expect(a()).toBe(b());
  });

  it('can walk from either team\'s start to the other', () => {
    const map = MAPS[DEFAULT_MAP]!;
    const collision = new MapCollision(map);
    const nav = navFor(map, collision);
    expect(nav.reachable.length).toBeGreaterThan(200);
    const starts = map.spawns.map((s) => nav.nearest(s.pos));
    for (const node of starts) expect(node).toBeGreaterThanOrEqual(0);
    const south = nav.nearest(map.spawns.find((s) => s.team === 0)!.pos);
    const north = nav.nearest(map.spawns.find((s) => s.team === 1)!.pos);
    const path = nav.path(south, north);
    expect(path).not.toBeNull();
    expect(path!.length).toBeGreaterThan(10);
    collision.dispose();
  });

  it('fights a whole match: every bot moves, hurts the other team and uses every ability', () => {
    const BUTTONS: Record<BotSlot, number> = { alt: BTN.ALT, q: BTN.Q, f: BTN.F, ult: BTN.ULT };
    const heroesSeen = new Set<string>();
    for (const seed of [12345, 777]) {
      const match = new Match({ code: 'BOTS1', rng: seeded(seed), now: () => 0, practice: true });
      const stats = new Map(match.seats.map((s) => [s.unit.id, { damage: 0, healing: 0, moved: 0, pressed: 0, x: s.unit.pos.x, z: s.unit.pos.z }]));
      for (const s of match.seats) {
        const think = s.bot.think.bind(s.bot);
        s.bot.think = () => {
          const cmd = think();
          stats.get(s.unit.id)!.pressed |= cmd.buttons;
          return cmd;
        };
      }
      const ownerOf = (id: number): number => match.sim.unit(id)?.summon?.owner ?? id;
      let deaths = 0;
      const take = match.sim.takeEvents.bind(match.sim);
      match.sim.takeEvents = () => {
        const out = take();
        for (const { ev } of out as { ev: SimEvent }[]) {
          if (ev.type === 'damage') {
            const s = stats.get(ownerOf(ev.source));
            if (s) s.damage += ev.amount;
          } else if (ev.type === 'heal') {
            const s = stats.get(ownerOf(ev.source));
            if (s) s.healing += ev.amount;
          } else if (ev.type === 'death' && stats.has(ev.unit)) deaths++;
        }
        return out;
      };

      for (let i = 0; i < TICK_RATE * 150; i++) {
        match.step();
        for (const s of match.seats) {
          const st = stats.get(s.unit.id)!;
          const d = Math.hypot(s.unit.pos.x - st.x, s.unit.pos.z - st.z);
          if (d < 1.5) st.moved += d;
          st.x = s.unit.pos.x;
          st.z = s.unit.pos.z;
        }
      }

      expect(deaths).toBeGreaterThan(10);
      for (const s of match.seats) {
        const st = stats.get(s.unit.id)!;
        const who = `${s.hero} (seed ${seed})`;
        heroesSeen.add(s.hero);
        expect(st.moved, `${who} moved`).toBeGreaterThan(150);
        expect(st.damage, `${who} damage`).toBeGreaterThan(0);
        if (HERO_DATA[s.hero].role === 'mender') expect(st.healing, `${who} healing`).toBeGreaterThan(0);
        expect(st.pressed & BTN.FIRE, `${who} fire`).toBe(BTN.FIRE);
        for (const slot of Object.keys(profileFor(s.hero).uses) as BotSlot[]) {
          expect(st.pressed & BUTTONS[slot], `${who} ${slot}`).toBe(BUTTONS[slot]);
        }
        const p = s.unit.pos;
        expect(Number.isFinite(p.x + p.y + p.z), `${who} position`).toBe(true);
        expect(p.y, `${who} fell out of the map`).toBeGreaterThan(-5);
      }
      match.dispose();
    }
    expect([...heroesSeen].sort()).toEqual([...HERO_IDS].sort());
  }, 60000);

  it('fights with the other forms too: each one a hero can carry is used in a match', () => {
    const map = MAPS[DEFAULT_MAP]!;
    const collision = new MapCollision(map);
    const sim = new Sim(collision, map, { practice: true });
    const world: BotWorld = { sim, nav: navFor(map, collision), rng: seeded(99), skill: 0.6 };
    // Every button on its second form, for the heroes that have one.
    const second = { primary: 1, alt: 1, q: 1, f: 1, ult: 1 };
    const teams: HeroId[][] = [
      ['warrior', 'pyromancer', 'cleric', 'pyromancer', 'warrior'],
      ['pyromancer', 'warrior', 'shaman', 'warrior', 'pyromancer'],
    ];
    const bots = teams.flatMap((heroes, team) => heroes.map((hero, slot) => new Bot(world, sim.addHero(hero, team, slot, { build: second }))));
    const used = new Set<string>();
    const inputs = new Map<number, InputCmd>();
    for (let i = 0; i < TICK_RATE * 150; i++) {
      for (const bot of bots) inputs.set(bot.unit.id, bot.think());
      sim.step(inputs);
      for (const ev of sim.events) {
        if (ev.type === 'fire' || ev.type === 'cast' || ev.type === 'burst' || ev.type === 'ray') used.add(ev.ability);
        else if (ev.type === 'strikeCall' || ev.type === 'zone' || ev.type === 'barrier') used.add(ev.kind);
        // A lance is told by its beam, which does not say which of the two lances it was.
        else if (ev.type === 'beam') used.add(formOf('pyromancer', 'alt', sim.unit(ev.unit)!.hero!.build));
        else if (ev.type === 'damage') used.add(`hurt:${ev.ability}`);
      }
      sim.events = [];
    }
    for (const hero of ['warrior', 'pyromancer'] satisfies HeroId[]) {
      for (const slot of ABILITY_SLOTS) {
        const form = formOf(hero, slot, { ...STANDARD_BUILD, ...second });
        expect(form).not.toBe(HERO_DATA[hero].slots[slot]);
        expect(used.has(form), `${hero} used ${form}`).toBe(true);
        // The standard form it replaced is nowhere to be seen.
        expect(used.has(HERO_DATA[hero].slots[slot]), `${hero} still used ${HERO_DATA[hero].slots[slot]}`).toBe(false);
      }
    }
    // And the ones that hurt, hurt someone.
    for (const ability of ['sparkFan', 'flameLance', 'thrownRing', 'scorchedExit', 'emberRain', 'returningAxe', 'dreadRoar', 'breakthrough', 'riftcleave']) {
      expect(used.has(`hurt:${ability}`), `${ability} hurt someone`).toBe(true);
    }
    for (const bot of bots) {
      const p = bot.unit.pos;
      expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
      expect(p.y).toBeGreaterThan(-5);
    }
  }, 60000);
});
