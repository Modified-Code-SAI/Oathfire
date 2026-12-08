// Plays seeded online rooms of every kind on the match server's own code, in memory and on a made-up clock, and
// writes down a mark of everything each room sent and of how it stood as it went. Run on two copies of the code,
// the marks say whether the rooms played out the same, to the byte (tools/proofs/README.md):
//
//   node --import tsx tools/proofs/room-marks.mts <copy of the repository> out.json [rooms whose name starts so]
//
// The copy needs its packages (npm ci). The same script is run on both copies, so that a change to it changes both.
// Each room has bots that play, and people (the tests' pretend players) who run about, aim at the nearest foe and
// press buttons from a seeded roll, call to their team, change hero and team, drop and come back, and leave.
// It reaches into the server's insides (the room's seats, units and calls), so a change to those may need a change
// here too: the README says how to tell.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = resolve(process.argv[2] ?? '.');
const from = (path: string) => import(pathToFileURL(`${ROOT}/${path}`).href);
const { TestNet, seeded, lookAt } = await from('server/tests/harness.ts');
const { initPhysics } = await from('src/sim/physics.ts');
const { HERO_IDS, TICK_RATE } = await from('src/sim/data.ts');
const { MATCH_YARD, FREEPLAY_YARD, DUEL } = await from('src/sim/net/arena.ts');
await initPhysics();

const out = process.argv[3] ?? 'room-marks.json';
const only = process.argv[4] ?? null;

type Net = InstanceType<typeof TestNet>;
interface Person {
  name: string;
  p: any;
  gone: boolean;
}
interface Room {
  net: Net;
  people: Person[];
  roll: () => number;
  sent: ReturnType<typeof createHash>;
  state: ReturnType<typeof createHash>;
  marks: string[];
  log: string[];
}

/** Everything a room sends, without the seat key, which is random on purpose. */
const tap = (room: Room): void => {
  const match: any = room.net.match;
  const join = match.join.bind(match);
  match.join = (conn: any, hello: any) =>
    join(
      {
        send: (data: Uint8Array | string) => {
          if (typeof data === 'string') {
            const said = JSON.parse(data);
            delete said.key;
            room.sent.update(JSON.stringify(said));
          } else room.sent.update(data);
          conn.send(data);
        },
        close: () => conn.close(),
        get backlog() {
          return conn.backlog;
        },
      },
      hello,
    );
};

/** How the room stands this moment. */
const standing = (room: Room): string => {
  const m: any = room.net.match;
  return JSON.stringify({
    tick: m.sim.tick,
    score: m.score,
    winner: m.winner,
    endsAt: m.endsAt,
    nextAt: m.nextAt,
    played: m.matchesPlayed,
    moving: m.moving,
    play: [m.botPlay(0), m.botPlay(1)],
    seats: m.seats.map((s: any) => [s.index, s.team, s.slot, s.hero, s.body, s.name, s.unit.id, s.empty, !!s.away, s.player ? s.player.name : null, s.title, s.defeats, s.assists, s.falls, s.damage, s.healing, s.shielded]),
    units: m.sim.units.map((u: any) => [u.id, u.team, u.alive, u.hp, u.pos.x, u.pos.y, u.pos.z, u.yaw, u.hero ? [u.hero.heroId, u.hero.body, u.hero.ult, u.hero.build] : null, u.summon ? u.summon.owner : null]),
    rules: m.rules ? m.rules.view : null,
  });
};

const BTN = { FIRE: 1, ALT: 2, JUMP: 4, Q: 8, F: 16, ULT: 32 };

/** Steers each person for the next stretch: towards the fight, looking at the nearest foe, pressing what the roll says. */
const steer = (room: Room): void => {
  const { net, roll } = room;
  for (const person of room.people) {
    if (person.gone) continue;
    const p = person.p;
    const me = net.unitOf(p);
    let near: any = null;
    let best = Infinity;
    for (const u of (net.match as any).sim.units) {
      if (!u.alive || u.team === me.team || !u.hero) continue;
      const d = Math.hypot(u.pos.x - me.pos.x, u.pos.z - me.pos.z);
      if (d < best) {
        best = d;
        near = u;
      }
    }
    const look = near ? lookAt({ x: me.pos.x, y: me.pos.y + 1.6, z: me.pos.z }, { x: near.pos.x, y: near.pos.y + 1.1, z: near.pos.z }) : { yaw: p.input.yaw, pitch: 0 };
    let buttons = 0;
    if (roll() < 0.7) buttons |= BTN.FIRE;
    if (roll() < 0.12) buttons |= BTN.ALT;
    if (roll() < 0.08) buttons |= BTN.JUMP;
    if (roll() < 0.1) buttons |= BTN.Q;
    if (roll() < 0.1) buttons |= BTN.F;
    if (roll() < 0.1) buttons |= BTN.ULT;
    p.input = {
      moveX: roll() < 0.5 ? 0 : roll() < 0.5 ? -1 : 1,
      moveZ: best > 14 ? 1 : roll() < 0.3 ? -1 : roll() < 0.5 ? 0 : 1,
      yaw: look.yaw + (roll() - 0.5) * 0.08,
      pitch: look.pitch + (roll() - 0.5) * 0.05,
      buttons,
    };
  }
};

/** Runs the room for `seconds`, steering the people four times a second and marking how it stands once a second. */
const play = (room: Room, seconds: number, until?: () => boolean): void => {
  const steps = Math.round(seconds * 4);
  for (let i = 0; i < steps; i++) {
    steer(room);
    room.net.advance(250);
    if (i % 4 === 3) {
      const now = standing(room);
      room.state.update(now);
      if ((room.net.match as any).sim.tick % (TICK_RATE * 10) < TICK_RATE) room.marks.push(createHash('sha256').update(now).digest('hex').slice(0, 12));
    }
    if (until?.()) return;
  }
};

const join = async (room: Room, name: string, team: number | undefined, hero: string, key?: string): Promise<Person> => {
  const p = await room.net.join(name, { latencyMs: 40 + room.people.length * 35, jitterMs: 6, ...(team === undefined ? {} : { team }), ...(key ? { key } : {}) }, 60, hero);
  const person = { name, p, gone: false };
  room.people.push(person);
  room.log.push(`${name} seated ${p.player.seat.index} team ${p.player.seat.team} as ${p.player.seat.hero}`);
  return person;
};

const note = (room: Room, what: string): void => {
  const m: any = room.net.match;
  room.log.push(`${what} @${m.sim.tick} score ${m.score.join('-')} winner ${m.winner} played ${m.matchesPlayed}`);
};

/** The things people do in a room besides fighting, one after another, with play between. */
const busy = async (room: Room, a: Person, b: Person, gap: number): Promise<void> => {
  const m: any = room.net.match;
  const spot = () => {
    const u = room.net.unitOf(a.p);
    return { x: u.pos.x + 3, y: u.pos.y, z: u.pos.z - 6 };
  };
  m.call(a.p.player, { call: 'group' });
  play(room, gap);
  m.call(a.p.player, { call: 'here', at: spot() });
  play(room, gap);
  const foe = m.seats.find((s: any) => s.team !== a.p.player.seat.team && !s.empty);
  if (foe) m.call(a.p.player, { call: 'enemy', at: spot(), unit: foe.unit.id });
  m.call(b.p.player, { call: 'push' });
  play(room, gap);
  m.call(a.p.player, { call: 'ult' });
  // Another hero, with other forms on two buttons: it waits for the gate unless the room lets it happen anywhere.
  const other = HERO_IDS[(HERO_IDS.indexOf(a.p.player.seat.hero) + 3) % HERO_IDS.length];
  m.pick(a.p.player, { hero: other, body: 'female', build: { alt: 1, q: 2 } });
  note(room, `a asks for ${other}`);
  play(room, gap * 2);
  // The other team.
  m.pick(b.p.player, { hero: b.p.player.seat.hero, body: null, team: 1 - b.p.player.seat.team });
  note(room, 'b asks for the other team');
  play(room, gap * 2);
  m.setLevel(a.p.player, 'hard');
  play(room, gap);
  m.setLevel(a.p.player, 'easy');
  play(room, gap);
  // A dropped link, a bot covering, and back again with the key.
  const key = b.p.player.key;
  room.net.cut(b.p);
  b.gone = true;
  note(room, 'b dropped');
  play(room, gap);
  const back = await join(room, 'Bo', undefined, 'warrior', key);
  note(room, `b back on seat ${back.p.player.seat.index}`);
  play(room, gap);
};

const rooms: Record<string, () => Promise<Room>> = {};
const room = (name: string, seed: number, options: Record<string, unknown>, run: (room: Room) => Promise<void>): void => {
  rooms[name] = async () => {
    const made: Room = { net: new TestNet({ idleBots: false, restSeconds: 3, rejoinSeconds: 12, ...options }, seed), people: [], roll: seeded(seed * 31 + 5), sent: createHash('sha256'), state: createHash('sha256'), marks: [], log: [] };
    tap(made);
    await run(made);
    return made;
  };
};

// A plain fight to a low count, twice over, so that a match is decided, the rest passes and the next one starts.
room('skirmish', 11, { level: 'normal', target: 9, minutes: 3 }, async (r) => {
  const a = await join(r, 'Ada', 0, 'pyromancer');
  const b = await join(r, 'Bo', 1, 'warrior');
  play(r, 6);
  await busy(r, a, b, 4);
  play(r, 400, () => (r.net.match as any).matchesPlayed >= 2);
  note(r, 'two matches');
  play(r, 8);
});

// Each objective mode played to its end and into the next match.
for (const [game, mapId, seed] of [['emberRun', 'vowbridge', 21], ['stronghold', 'bellgarth', 22], ['signalFires', 'harrowmill', 23], ['emberRun', 'hewnhollow', 24], ['stronghold', 'fanewood', 25]] as const) {
  room(`${game}-${mapId}`, seed, { game, mapId, level: 'tough' }, async (r) => {
    const a = await join(r, 'Ada', 0, 'shaman');
    const b = await join(r, 'Bo', 0, 'rogue');
    play(r, 8);
    await busy(r, a, b, 5);
    play(r, 1500, () => (r.net.match as any).matchesPlayed >= 1);
    note(r, 'first match over');
    play(r, 30);
    note(r, 'into the next');
  });
}

// Quick play: at the end of the match the room is to move on to the next map.
room('quick-signalFires', 31, { game: 'signalFires', mapId: 'vowbridge', quick: true, level: 'easy' }, async (r) => {
  await join(r, 'Ada', undefined, 'druid');
  await join(r, 'Bo', undefined, 'templar');
  play(r, 1500, () => (r.net.match as any).moving !== null);
  note(r, 'moving');
});

// Duels with bots: one a side, and two a side where the newcomer takes the hero their bot mate has.
room('duel-1', 41, { game: 'duel', mapId: MATCH_YARD.id, seatsPerTeam: 1, bots: true, practice: false, target: 4, minutes: DUEL.minutes, level: 'normal' }, async (r) => {
  await join(r, 'Ada', 0, 'necromancer');
  play(r, 600, () => (r.net.match as any).matchesPlayed >= 2);
  note(r, 'two duels');
  play(r, 6);
});
for (const seed of [42, 43, 44]) {
  room(`duel-2-${seed}`, seed, { game: 'duel', mapId: MATCH_YARD.id, seatsPerTeam: 2, bots: true, practice: false, target: 5, minutes: DUEL.minutes, level: 'tough' }, async (r) => {
    const mate = (r.net.match as any).seats.find((s: any) => s.team === 0 && s.slot === 1);
    r.log.push(`heroes ${(r.net.match as any).seats.map((s: any) => s.hero).join(' ')}`);
    await join(r, 'Ada', 0, mate.hero);
    r.log.push(`after ${(r.net.match as any).seats.map((s: any) => s.hero).join(' ')}`);
    await join(r, 'Bo', 1, 'pyromancer');
    play(r, 600, () => (r.net.match as any).matchesPlayed >= 1);
    note(r, 'one duel');
    play(r, 8);
  });
}

// A room of people only: seats stand empty, a hero is changed, a team is changed, someone leaves for good.
room('people-only', 51, { bots: false, target: 3, minutes: 4 }, async (r) => {
  const a = await join(r, 'Ada', undefined, 'pyromancer');
  const b = await join(r, 'Bo', undefined, 'warrior');
  const c = await join(r, 'Cy', undefined, 'druid');
  play(r, 10);
  await busy(r, a, b, 3);
  r.net.match.leave(c.p.player);
  c.gone = true;
  note(r, 'c left');
  play(r, 300, () => (r.net.match as any).matchesPlayed >= 1);
  note(r, 'one match');
  play(r, 10);
});

// Free play in the yard with bots: no score, heroes changed anywhere.
room('freeplay', 61, { game: 'freeplay', mapId: FREEPLAY_YARD.id, practice: true, bots: true, level: 'normal' }, async (r) => {
  const a = await join(r, 'Ada', 0, 'rogue');
  const b = await join(r, 'Bo', 1, 'shaman');
  play(r, 5);
  await busy(r, a, b, 3);
  play(r, 40);
  note(r, 'end');
});

// A plain fight with bots where one person leaves for good and another drops and never comes back: each seat
// goes to its bot under a bot's name, the second once the wait for them is over.
room('leavers', 71, { level: 'normal', target: 30, minutes: 3, rejoinSeconds: 6 }, async (r) => {
  const a = await join(r, 'Ada', 0, 'cleric');
  const b = await join(r, 'Bo', 1, 'necromancer');
  const c = await join(r, 'Cy', 0, 'templar');
  play(r, 8);
  r.net.match.leave(a.p.player);
  a.gone = true;
  note(r, `a left, seat now ${(r.net.match as any).seats[0].name}`);
  play(r, 5);
  r.net.cut(b.p);
  b.gone = true;
  note(r, 'b dropped');
  play(r, 12);
  note(r, `b not back, seat now ${(r.net.match as any).seats[5].name}`);
  void c;
  play(r, 20);
  note(r, 'end');
});

const results: Record<string, unknown> = {};
for (const [name, run] of Object.entries(rooms)) {
  if (only && !name.startsWith(only)) continue;
  const started = Date.now();
  const made = await run();
  const m: any = made.net.match;
  results[name] = {
    ticks: m.sim.tick,
    played: m.matchesPlayed,
    score: [...m.score],
    winner: m.winner,
    bytes: m.bytesOut,
    sent: made.sent.digest('hex'),
    state: made.state.digest('hex'),
    marks: made.marks,
    log: made.log,
  };
  console.log(`${name}: ${m.sim.tick} ticks, ${m.matchesPlayed} played, ${m.bytesOut} bytes, ${((Date.now() - started) / 1000).toFixed(0)} s`);
  writeFileSync(out, JSON.stringify(results, null, 1));
}
process.exit(0);
