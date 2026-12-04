// A match that is won and played again: the server keeps the score and the clock, decides the
// match, and starts the next one in the same room. And what a player's screen is told of it all:
// who sits where, how the match stands, and when a seat changes hands.

import { beforeAll, describe, expect, it } from 'vitest';
import { STANDARD_BUILD, TICK_RATE } from '../../src/sim/data';
import { MATCH_YARD } from '../../src/client/match/arena';
import { OnlineSession } from '../../src/client/match/online';
import { MAPS } from '../../src/sim/net/arena';
import { PROTOCOL_VERSION, type ServerText, type Standing } from '../../src/sim/net/protocol';
import { initPhysics } from '../../src/sim/physics';
import { type Connection, Match, type Seat } from '../match';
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

const standings = (w: Wire): Standing[] => w.texts.filter((t): t is Standing => t.t === 'standing');
/** A seat's defeats and falls, out of the tally it is told. */
const df = (t: number[]): [number, number] => [t[0]!, t[2]!];

/** One hero of `by`'s team defeats `fallen`, there and then. */
const defeat = (match: Match, fallen: Seat, by: Seat): void => {
  match.sim.damage(fallen.unit, 1e6, by.unit, 'cinderBolt', fallen.unit.pos);
  match.step();
};

const newMatch = (options: Partial<ConstructorParameters<typeof Match>[0]> = {}): Match =>
  new Match({ code: 'SCORE', idleBots: true, rng: seeded(5), now: () => 0, ...options });

const join = (match: Match, name: string): { conn: Wire; seat: Seat } => {
  const conn = wire();
  const player = match.join(conn, { t: 'hello', v: PROTOCOL_VERSION, name, hero: 'pyromancer', body: null, room: null });
  if (typeof player === 'string') throw new Error(`Refused: ${player}`);
  return { conn, seat: player.seat };
};

describe('the score', () => {
  it('is told to a newcomer, and to everyone each time a hero falls', () => {
    const match = newMatch({ target: 3 });
    const { conn, seat } = join(match, 'Ada');
    expect(conn.texts[0]!.t).toBe('welcome');
    expect(standings(conn)).toEqual([
      { t: 'standing', score: [0, 0], target: 3, tickRate: TICK_RATE, endsAt: 8 * 60 * TICK_RATE, winner: null, nextAt: null, tallies: match.seats.map(() => [0, 0, 0, 0, 0, 0]) },
    ]);

    const foe = match.seats.find((s) => s.team !== seat.team)!;
    defeat(match, foe, seat);
    const now = standings(conn).at(-1)!;
    expect(now.score[seat.team]).toBe(1);
    expect(now.score[foe.team]).toBe(0);
    expect(df(now.tallies[seat.index]!)).toEqual([1, 0]);
    expect(df(now.tallies[foe.index]!)).toEqual([0, 1]);
    expect(now.winner).toBeNull();
  });

  it('counts a thrall\'s work for its necromancer', () => {
    const match = newMatch();
    const { conn } = join(match, 'Ada');
    const necro = match.seats.find((s) => s.hero === 'necromancer')!;
    const foe = match.seats.find((s) => s.team !== necro.team)!;
    const thrall = match.sim.addSummon(necro.unit, 'thrall', { ...necro.unit.pos }, 0, { hp: 400, radius: 0.4, height: 1.7, duration: 20 });
    match.sim.damage(foe.unit, 1e6, thrall, 'thrall', foe.unit.pos);
    match.step();
    expect(df(standings(conn).at(-1)!.tallies[necro.index]!)).toEqual([1, 0]);
  });

  it('tells damage and healing as they mount, at most once a second, and the last of it when the match ends', () => {
    const match = newMatch({ target: 1 });
    const { conn, seat } = join(match, 'Ada');
    const foe = match.seats.find((s) => s.team !== seat.team)!;
    const friend = match.seats.find((s) => s.team === seat.team && s !== seat)!;
    const told = (): number => standings(conn).length;
    const mine = (): number[] => standings(conn).at(-1)!.tallies[seat.index]!;

    match.sim.damage(foe.unit, 50, seat.unit, 'cinderBolt', foe.unit.pos);
    match.step();
    const first = told();
    expect(mine()[3]).toBe(50);

    // More within the second is held back, then told together.
    match.sim.damage(foe.unit, 30, seat.unit, 'cinderBolt', foe.unit.pos);
    match.sim.damage(friend.unit, 120, foe.unit, 'cinderBolt', friend.unit.pos);
    match.sim.heal(friend.unit, 40, seat.unit, 'test');
    match.step();
    expect(told()).toBe(first);
    for (let i = 0; i < TICK_RATE; i++) match.step();
    expect(told()).toBe(first + 1);
    // The friend was hurt a moment before, so the 40 healed lands as 30 (healing under fire).
    expect(mine()).toEqual([0, 0, 0, 80, 30, 0]);
    // Nothing new, nothing told.
    for (let i = 0; i < 2 * TICK_RATE; i++) match.step();
    expect(told()).toBe(first + 1);

    // The defeat that wins the match is told at once, with everything else up to that tick.
    match.sim.damage(foe.unit, 25, seat.unit, 'cinderBolt', foe.unit.pos);
    defeat(match, foe, seat);
    const last = standings(conn).at(-1)!;
    expect(last.winner).toBe(seat.team);
    expect(last.tallies[seat.index]![0]).toBe(1);
    expect(last.tallies[seat.index]![3]).toBeGreaterThan(105);
  });

  it('is not kept in a practice room', () => {
    const match = newMatch({ practice: true });
    const { conn, seat } = join(match, 'Ada');
    expect(standings(conn)[0]!.target).toBe(0);
    defeat(match, match.seats.find((s) => s.team !== seat.team)!, seat);
    expect(standings(conn).length).toBe(1);
    expect(match.score).toEqual([0, 0]);
  });
});

describe('the end of a match', () => {
  it('comes when a team reaches the target, and nothing counts after it', () => {
    const match = newMatch({ target: 2, restSeconds: 5 });
    const { conn, seat } = join(match, 'Ada');
    const foes = match.seats.filter((s) => s.team !== seat.team);
    defeat(match, foes[0]!, seat);
    expect(match.winner).toBeNull();
    defeat(match, foes[1]!, seat);
    expect(match.winner).toBe(seat.team);
    const decided = standings(conn).at(-1)!;
    expect(decided.winner).toBe(seat.team);
    expect(decided.nextAt).toBe(match.tick + 5 * TICK_RATE);

    const told = standings(conn).length;
    defeat(match, foes[2]!, seat);
    expect(match.score[seat.team]).toBe(2);
    expect(standings(conn).length).toBe(told);
  });

  it('comes when the clock runs out, to whoever is ahead, or to nobody', () => {
    const ahead = newMatch({ minutes: 0.05 });
    const { seat } = join(ahead, 'Ada');
    defeat(ahead, ahead.seats.find((s) => s.team !== seat.team)!, seat);
    for (let i = 0; i < 0.05 * 60 * TICK_RATE; i++) ahead.step();
    expect(ahead.winner).toBe(seat.team);

    const level = newMatch({ minutes: 0.05 });
    join(level, 'Ada');
    for (let i = 0; i < 0.05 * 60 * TICK_RATE; i++) level.step();
    expect(level.winner).toBe(-1);
  });

  it('is followed by a new match in the same room, with everyone in the seat they had', () => {
    const match = newMatch({ target: 1, restSeconds: 2 });
    const { conn, seat } = join(match, 'Ada');
    const before = match.seats.map((s) => ({ hero: s.hero, body: s.body, team: s.team, name: s.name, unit: s.unit.id }));
    defeat(match, match.seats.find((s) => s.team !== seat.team)!, seat);
    expect(match.winner).toBe(seat.team);

    for (let i = 0; i < 2 * TICK_RATE; i++) match.step();
    expect(match.winner).toBeNull();
    expect(match.score).toEqual([0, 0]);
    expect(match.matchesPlayed).toBe(1);
    expect(match.seats.map((s) => ({ hero: s.hero, body: s.body, team: s.team, name: s.name }))).toEqual(before.map(({ unit: _unit, ...rest }) => rest));
    // Every hero is a fresh one, alive, at its own end of the map, and the only ten in the match.
    for (const [i, s] of match.seats.entries()) {
      expect(s.unit.id).not.toBe(before[i]!.unit);
      expect(s.unit.alive).toBe(true);
      expect(s.unit.hp).toBe(s.unit.maxHp);
      expect(match.sim.unit(s.unit.id)).toBe(s.unit);
    }
    expect(match.sim.units.filter((u) => u.hero).length).toBe(match.seats.length);

    const fresh = standings(conn).at(-1)!;
    expect(fresh).toMatchObject({ score: [0, 0], winner: null, nextAt: null, endsAt: match.tick + 8 * 60 * TICK_RATE });
    expect(fresh.tallies.every((t) => t.every((n) => n === 0))).toBe(true);
    const roster = conn.texts.filter((t) => t.t === 'roster').at(-1)!;
    expect(roster.t === 'roster' && roster.roster.map((r) => r.unit)).toEqual(match.seats.map((s) => s.unit.id));
  });

  it('brings every hero back into the next match built as it was', () => {
    const match = newMatch({ target: 1, restSeconds: 2 });
    const ann = match.join(wire(), { t: 'hello', v: PROTOCOL_VERSION, name: 'Ann', hero: 'warrior', body: null, room: null, build: { primary: 1, ult: 2 } });
    if (typeof ann === 'string') throw new Error(`Refused: ${ann}`);
    const seat = ann.seat;
    const before = match.seats.map((s) => ({ ...s.unit.hero!.build }));
    expect(before[seat.index]).toEqual({ ...STANDARD_BUILD, primary: 1, ult: 2 });
    // The bots brought builds of their own, and not every one of them is the standard kit.
    expect(before.some((b, i) => i !== seat.index && Object.values(b).some((n) => n > 0))).toBe(true);

    const first = seat.unit.id;
    defeat(match, match.seats.find((s) => s.team !== seat.team)!, seat);
    for (let i = 0; i < 2 * TICK_RATE; i++) match.step();
    expect(match.matchesPlayed).toBe(1);
    expect(seat.unit.id).not.toBe(first);
    expect(match.seats.map((s) => s.unit.hero!.build)).toEqual(before);
  });
});

describe('the match yard', () => {
  it('is known to the server by its id, with its screens and props in it', () => {
    expect(MAPS[MATCH_YARD.id]).toBe(MATCH_YARD);
    const match = newMatch({ mapId: MATCH_YARD.id });
    expect(match.map.pieces.length).toBeGreaterThan(MAPS['proving-yard-skirmish']!.pieces.length);
  });
});

describe('what the screen is told', () => {
  it('has every seat, with the player\'s own, from the moment they are in', async () => {
    const net = new TestNet({ target: 5 });
    const ada = await net.join('Ada Vale', { latencyMs: 60 });
    const room = new OnlineSession({ mode: 'online', hero: 'pyromancer', body: 'female' }, ada.client);
    expect(room.seats.length).toBe(10);
    expect(room.me.unit).toBe(ada.client.me);
    expect(room.me.hero).toBe('pyromancer');
    // A player's name is kept whole where the display would cut a hero's name at the first gap.
    expect(room.me.name).toBe('Ada Vale');
    expect(room.seats.filter((s) => s.person).length).toBe(1);
    expect(room.seatOf(room.me.unit.id)).toBe(room.me);
    expect(room.target).toBe(5);
    expect(room.over).toBe(false);
    expect(room.spent).toBe(false);
    for (const s of room.seats) expect(s.unit.hero?.heroId).toBe(s.hero);
  });

  it('follows the score, and a seat that changes hands once its new hero is in view', async () => {
    const net = new TestNet({ target: 5 });
    const ada = await net.join('Ada', { latencyMs: 80 });
    const room = new OnlineSession({ mode: 'online', hero: 'pyromancer', body: 'female' }, ada.client);
    let changes = 0;
    ada.onFrame = () => {
      if (room.sync()) changes++;
      // Whatever the list says, every seat always has a unit that is in the picture being drawn.
      for (const s of room.seats) expect(s.unit).toBeDefined();
    };
    net.run(0.5);
    expect(changes).toBe(0);

    const before = room.seats.slice();
    const ben = await net.join('Ben', { latencyMs: 40 }, 60, 'warrior');
    net.run(0.5);
    expect(changes).toBe(1);
    const bens = room.seats.find((s) => s.name === 'Ben')!;
    expect(bens.person).toBe(true);
    expect(bens.hero).toBe('warrior');
    expect(bens.unit.id).toBe(ben.client.me.id);
    expect(room.world.unit(bens.unit.id)).toBe(bens.unit);
    // Nobody else's seat was made again.
    expect(room.seats.filter((s) => before.includes(s)).length).toBe(9);

    // Ben goes. A bot carries on with his hero where it stands, under a bot's name.
    net.match.leave(ben.player);
    net.run(0.5);
    expect(changes).toBe(2);
    const left = room.seats[bens.index]!;
    expect(left).toBe(bens);
    expect(left.person).toBe(false);
    expect(left.name).not.toBe('Ben');
    expect(room.seats.filter((s) => s.person).length).toBe(1);

    const mine = net.match.seats[room.me.index]!;
    const foe = net.match.seats.find((s) => s.team !== mine.team)!;
    net.match.sim.damage(foe.unit, 1e6, mine.unit, 'cinderBolt', foe.unit.pos);
    net.run(0.5);
    expect(room.score[mine.team]).toBe(1);
    expect(room.me.defeats).toBe(1);
    expect(room.seats[foe.index]!.falls).toBe(1);
    expect(room.creditTo(room.me.unit.id)).toBe(room.me);
    expect(room.ticksLeft).toBeGreaterThan(7 * 60 * TICK_RATE);
  });

  it('has the title each person wears, and the new one when they put on another', async () => {
    const net = new TestNet({ target: 5 });
    const ada = await net.join('Ada', { latencyMs: 80 });
    const room = new OnlineSession({ mode: 'online', hero: 'pyromancer', body: 'female' }, ada.client);
    ada.onFrame = () => room.sync();
    const ben = await net.join('Ben', { latencyMs: 40, title: 3 }, 60, 'warrior');
    net.run(0.5);
    const bens = room.seats.find((s) => s.name === 'Ben')!;
    expect(bens.title).toBe(3);
    expect(room.me.title).toBe(-1);
    expect(room.seats.filter((s) => !s.person).every((s) => s.title === -1)).toBe(true);
    const seat = ben.player.seat;
    ben.client.pick({ hero: 'warrior', body: seat.body, build: seat.unit.hero!.build, team: seat.team, title: 1 });
    net.run(0.5);
    expect(room.seats.find((s) => s.name === 'Ben')).toBe(bens);
    expect(bens.title).toBe(1);
    // Ben goes, and the bot that carries on in his seat wears nothing.
    net.match.leave(ben.player);
    net.run(0.5);
    expect(room.seats[bens.index]!.title).toBe(-1);
  });

  it('shows the match decided, then the next one under way with a fresh hero for everyone', async () => {
    const net = new TestNet({ target: 1, restSeconds: 2 });
    const ada = await net.join('Ada', { latencyMs: 80 });
    const room = new OnlineSession({ mode: 'online', hero: 'pyromancer', body: 'female' }, ada.client);
    let changes = 0;
    ada.onFrame = () => {
      if (room.sync()) changes++;
    };
    const first = room.me.unit.id;
    const mine = net.match.seats[room.me.index]!;
    const foe = net.match.seats.find((s) => s.team !== mine.team)!;
    net.match.sim.damage(foe.unit, 1e6, mine.unit, 'cinderBolt', foe.unit.pos);
    net.run(0.5);
    expect(room.over).toBe(true);
    expect(room.winner).toBe(mine.team);
    expect(room.nextIn).toBeGreaterThan(1);
    expect(room.spent).toBe(false);

    net.run(2.5);
    expect(room.over).toBe(false);
    expect(room.score).toEqual([0, 0]);
    expect(changes).toBeGreaterThan(0);
    expect(room.seats.length).toBe(10);
    // The player has a new hero, and the game is running it and drawing it.
    expect(room.me.unit.id).not.toBe(first);
    expect(room.me.unit).toBe(ada.client.me);
    expect(room.me.unit.id).toBe(net.unitOf(ada).id);
    for (const s of room.seats) expect(room.world.unit(s.unit.id)).toBe(s.unit);
    expect(room.me.defeats).toBe(0);

    // And it answers to the player as before.
    const from = { ...ada.drawn() };
    ada.input = { ...ada.input, yaw: ada.client.me.yaw, moveZ: 1 };
    net.run(1);
    const to = ada.drawn();
    expect(Math.hypot(to.x - from.x, to.z - from.z)).toBeGreaterThan(3);
    expect(Math.hypot(to.x - net.unitOf(ada).pos.x, to.z - net.unitOf(ada).pos.z)).toBeLessThan(1.5);
  });

  it('shows each hero with the build its player chose, in their own game and in everyone else\'s, match after match', async () => {
    const net = new TestNet({ target: 1, restSeconds: 2 });
    const ada = await net.join('Ada', { latencyMs: 60 }, 60, 'warrior', { primary: 1, q: 2, f: 77 });
    const ben = await net.join('Ben', { latencyMs: 90 });
    // A number that names no form is the standard one, and the player's game is told so.
    const built = { ...STANDARD_BUILD, primary: 1, q: 2 };
    net.run(0.5);
    expect(net.unitOf(ada).hero!.build).toEqual(built);
    expect(ada.client.me.hero!.build).toEqual(built);
    expect(ben.client.world.unit(ada.client.me.id)?.hero?.build).toEqual(built);
    expect(ada.client.world.unit(ben.client.me.id)?.hero?.build).toEqual(STANDARD_BUILD);
    // Bots are seen with theirs too.
    for (const s of net.match.seats) expect(ben.client.world.unit(s.unit.id)?.hero?.build).toEqual(s.unit.hero!.build);

    const first = ada.client.me.id;
    const mine = ada.player.seat;
    const foe = net.match.seats.find((s) => s.team !== mine.team)!;
    net.match.sim.damage(foe.unit, 1e6, mine.unit, 'hurledAxe', foe.unit.pos);
    net.run(3);
    expect(net.match.matchesPlayed).toBe(1);
    expect(ada.client.me.id).not.toBe(first);
    expect(ada.client.me.hero!.build).toEqual(built);
    expect(ben.client.world.unit(ada.client.me.id)?.hero?.build).toEqual(built);
  });

  it('knows when the connection has gone', async () => {
    const net = new TestNet();
    const ada = await net.join('Ada');
    const room = new OnlineSession({ mode: 'online', hero: 'pyromancer', body: 'female' }, ada.client);
    room.leave();
    expect(room.spent).toBe(true);
    expect(room.lost).toBe('You left the match.');
  });
});
