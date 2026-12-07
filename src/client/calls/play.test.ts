// Team calls as a match plays them (play.ts): the player's own from the wheel and pings, listed, marked, said and
// handed on; when none can be made; and the calls of the bots on their team and of team mates online.

import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CALLS } from '../../sim/calls';
import { DT, given, heroName } from '../../sim/data';
import { initPhysics } from '../../sim/physics';
import { NO_INPUT } from '../../sim/types';
import type { Now } from '../match/now';
import type { OnlineSession } from '../match/online';
import { Session, type SessionConfig, type Sitting } from '../match/session';
import { type CallsHost, TeamCalls } from './play';
import { WHEEL } from './team';

beforeAll(async () => {
  await initPhysics();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const MATCH: SessionConfig = { mode: 'skirmish', hero: 'cleric', body: 'female' };

/** The team calls, the game around them, and what they told that game. */
const make = (config: SessionConfig = MATCH) => {
  const clock = { seconds: 100 };
  vi.spyOn(performance, 'now').mockImplementation(() => clock.seconds * 1000);
  const told: string[] = [];
  const session = new Session(config, 7);
  const game = {
    session: session as Sitting,
    online: null as OnlineSession | null,
    running: true,
    resultShown: false,
    eye: new THREE.Vector3(),
    look: new THREE.Vector3(0, -1, 0),
    wheel: undefined as Record<string, string> | null | undefined,
    marks: [] as Array<{ key: string; at: { x: number; y: number; z: number }; label: string; own: boolean }>,
  };
  const now = {
    get session() {
      return game.session;
    },
    get online() {
      return game.online;
    },
    get sim() {
      return game.session.world;
    },
    get hero() {
      return game.session.me.unit;
    },
    get heroState() {
      return game.session.me.unit.hero!;
    },
    get running() {
      return game.running;
    },
    get resultShown() {
      return game.resultShown;
    },
  } as Now;
  const host: CallsHost = {
    view: {
      say: (line) => told.push(`${line.name}${line.own ? ' (own)' : ''}: ${line.text}`),
      mark: (key, _call, at, label, own) => void game.marks.push({ key, at, label, own }),
      setWheel: (labels) => {
        game.wheel = labels;
      },
      clear: () => told.push('calls cleared'),
    },
    hud: { tagCall: (unit, _icon, kind) => told.push(`${kind} over ${unit}`) },
    audio: {
      callTone: (kind) => told.push(`tone: ${kind}`),
      speak: (_speaker, _hero, _body, kind, _at, o) => told.push(`voice: ${typeof kind === 'string' ? kind : JSON.stringify(kind)} as ${o?.side}`) > 0,
    },
    camera: { getWorldPosition: (v) => v.copy(game.eye), getWorldDirection: (v) => v.copy(game.look) },
  };
  const calls = new TeamCalls(now, host);
  calls.sittingBegan(session);
  const me = session.me;
  me.unit.alive = true;
  const mate = session.seats.find((s) => s.team === me.team && s !== me)!;
  const foe = session.seats.find((s) => s.team !== me.team)!;
  /** Puts the player's eye above their hero's feet, looking along (x, y, z). */
  const lookAlong = (x: number, y: number, z: number): void => {
    game.eye.set(me.unit.pos.x, me.unit.pos.y + 1.6, me.unit.pos.z);
    game.look.set(x, y, z).normalize();
  };
  return { calls, told, game, session, me, mate, foe, clock, lookAlong };
};

describe("the player's own call", () => {
  it('is listed as theirs, said in their voice, and handed to the bots on their team', () => {
    const { calls, told, session, me } = make();
    const handed = vi.spyOn(session, 'teamCall');
    calls.make('group');
    expect(told).toEqual(['You (own): Group up', 'tone: word', 'voice: group as own']);
    expect(handed).toHaveBeenCalledWith(me, 'group', null, null);
  });

  it('goes to the server instead in a match played there', () => {
    const { calls, game, session } = make();
    const handed = vi.spyOn(session, 'teamCall');
    const sent: unknown[][] = [];
    game.online = { net: { call: (...all: unknown[]) => void sent.push(all) } } as unknown as OnlineSession;
    calls.make('push');
    expect(sent).toEqual([['push', null, null]]);
    expect(handed).not.toHaveBeenCalled();
  });

  it('says how far along their ultimate is', () => {
    const { calls, told, me, clock } = make();
    me.unit.hero!.ult = 62.7;
    calls.make('ult');
    expect(told[0]).toBe('You (own): Ultimate charging (62%)');
    expect(told[2]).toBe('voice: charging as own');
    clock.seconds += 5;
    me.unit.hero!.ult = 100;
    calls.make('ult');
    expect(told[3]).toBe('You (own): Ultimate ready');
    expect(told[5]).toBe('voice: ready as own');
  });

  it('cannot be made with the menu up, once the match is over, or in the yard', () => {
    const paused = make();
    paused.game.running = false;
    paused.calls.make('group');
    paused.calls.ping();
    const over = make();
    over.game.resultShown = true;
    over.calls.make('group');
    const yard = make({ mode: 'practice', hero: 'cleric', body: 'female' });
    yard.calls.make('group');
    expect([...paused.told, ...over.told, ...yard.told]).toEqual([]);
    expect(paused.calls.callable() || over.calls.callable() || yard.calls.callable()).toBe(false);
    expect(make().calls.callable()).toBe(true);
  });

  it('is kept within what the server allows: a burst, then one as each comes back, and no call twice running', () => {
    const { calls, told, clock } = make();
    const said = (): number => told.filter((t) => t.startsWith('You')).length;
    calls.make('group');
    calls.make('group');
    expect(said()).toBe(1);
    calls.make('push');
    calls.make('hold');
    calls.make('back');
    expect(said()).toBe(CALLS.burst);
    clock.seconds += CALLS.refill + 0.1;
    calls.make('back');
    expect(said()).toBe(CALLS.burst + 1);
  });

  it('starts afresh with each sitting', () => {
    const { calls, told } = make();
    for (const call of ['group', 'push', 'hold', 'back'] as const) calls.make(call);
    told.length = 0;
    calls.reset();
    calls.make('back');
    expect(told).toEqual(['calls cleared', 'You (own): Fall back', 'tone: word', 'voice: back as own']);
  });
});

describe('a ping', () => {
  it('marks the spot the crosshair rests on, and names the place where the map does', () => {
    const { calls, told, game, me, lookAlong } = make();
    lookAlong(0, -1, 0);
    calls.ping();
    expect(told[0]).toMatch(/^You \(own\): Over here/);
    expect(told.slice(1)).toEqual(['tone: spot', 'voice: here as own']);
    expect(game.marks).toHaveLength(1);
    expect(game.marks[0]).toMatchObject({ key: `${me.index}:here`, label: 'You', own: true });
    expect(game.marks[0]!.at.x).toBeCloseTo(me.unit.pos.x, 1);
    expect(game.marks[0]!.at.z).toBeCloseTo(me.unit.pos.z, 1);
  });

  it('marks a foe under the crosshair over their head, by name, and tells the bots who', () => {
    const { calls, told, game, session, me, foe, lookAlong } = make();
    const handed = vi.spyOn(session, 'teamCall');
    foe.unit.alive = true;
    foe.unit.pos = { x: me.unit.pos.x + 4, y: me.unit.pos.y, z: me.unit.pos.z };
    lookAlong(4, foe.unit.height * 0.55 - 1.6, 0);
    calls.ping();
    const name = given(heroName(foe.hero, foe.body));
    expect(told[0]).toMatch(new RegExp(`^You \\(own\\): Enemy (here|at .+): ${name}$`));
    expect(told.slice(1)).toEqual(['tone: foe', 'voice: enemy as own']);
    expect(game.marks[0]).toMatchObject({ key: `${me.index}:enemy`, label: name, own: true });
    expect(game.marks[0]!.at.y).toBeCloseTo(foe.unit.pos.y + foe.unit.height + 1.4);
    expect(handed).toHaveBeenCalledWith(me, 'enemy', game.marks[0]!.at, foe.unit.id);
  });

  it('is nothing at the sky, or while the player is down', () => {
    const { calls, told, game, me, lookAlong } = make();
    // From above every roof, looking up.
    lookAlong(0, 1, 0);
    game.eye.y += 200;
    calls.ping();
    lookAlong(0, -1, 0);
    me.unit.alive = false;
    calls.ping();
    expect(told).toEqual([]);
  });
});

describe('the call wheel', () => {
  it('shows what each of its calls would say, and makes the one it is let go over', () => {
    const { calls, told, game } = make();
    calls.wheel(true, null);
    expect(Object.keys(game.wheel!).sort()).toEqual([...WHEEL].sort());
    expect(told).toEqual([]);
    // Let go straight up from the middle: the call at the top.
    calls.wheel(false, { x: 0, y: -80 });
    expect(game.wheel).toBeNull();
    expect(told[0]).toBe('You (own): I need healing');
  });

  it('makes nothing when let go in the middle', () => {
    const { calls, told } = make();
    calls.wheel(true, null);
    calls.wheel(false, { x: 3, y: 2 });
    calls.wheel(false, null);
    expect(told).toEqual([]);
  });
});

describe('the calls of others on the team', () => {
  it('are listed by name and marked over their head', () => {
    const { calls, told, mate } = make();
    calls.heard(mate, 'heal');
    expect(told).toEqual([`${mate.name}: I need healing`, `heal over ${mate.unit.id}`, 'tone: word', 'voice: heal as ally']);
  });

  it('come from the bots in a match played here: a hello at the start', () => {
    const { calls, told, session, me } = make();
    for (let i = 0; i < 12 / DT; i++) calls.stepped([]);
    const hellos = told.filter((t) => t.endsWith(': Hello'));
    expect(hellos.length).toBeGreaterThan(0);
    const names = session.seats.filter((s) => s.team === me.team && s !== me).map((s) => s.name);
    for (const hello of hellos) expect(names).toContain(hello.split(':')[0]);
  });

  it("include a bot's answer to the player's call, a moment after it", () => {
    const { calls, told, session } = make();
    calls.make('group');
    told.length = 0;
    let answered = -1;
    for (let i = 0; i < 4 / DT && answered < 0; i++) {
      calls.stepped(session.step(NO_INPUT));
      if (told.some((t) => t.endsWith(': On my way'))) answered = i;
    }
    expect(answered).toBeGreaterThan(0.3 / DT);
  });

  it('are none once the match is over, and none in the yard', () => {
    const { calls, told, session } = make();
    vi.spyOn(session, 'over', 'get').mockReturnValue(true);
    for (let i = 0; i < 12 / DT; i++) calls.stepped([]);
    const yard = make({ mode: 'practice', hero: 'cleric', body: 'female' });
    for (let i = 0; i < 12 / DT; i++) yard.calls.stepped([]);
    expect([...told, ...yard.told]).toEqual([]);
  });

  it("come from the server online: a team mate's is heard, the player's own echo and the other team's are not", () => {
    const { calls, told, me, mate, foe } = make();
    const seats = [me, mate, foe];
    const room = {
      me,
      seatAt: (index: number) => seats.find((s) => s.index === index),
      takeCalls: () => [
        { seat: me.index, call: 'group' },
        { seat: foe.index, call: 'push' },
        { seat: mate.index, call: 'here', at: { x: 1, y: 0, z: 2 } },
        { seat: 99, call: 'hold' },
      ],
    } as unknown as OnlineSession;
    calls.passedOn(room);
    expect(told.filter((t) => t.includes(': '))).toEqual([expect.stringMatching(new RegExp(`^${mate.name}: Over here`)), 'tone: spot', expect.stringContaining('voice: here as ally')]);
  });
});
