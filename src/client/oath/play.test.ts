// The oaths as a match shows them (play.ts): whose fire is told how, an oath broken by the player, and the flames
// that ease in on a burning hero and die away after.

import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../../sim/physics';
import type { Now } from '../match/now';
import { Session, type SessionConfig, type Sitting } from '../match/session';
import type { Burner } from './flames';
import type { OathNews, OathState } from './oath';
import { type OathHost, OathTold } from './play';

beforeAll(async () => {
  await initPhysics();
});

const MATCH: SessionConfig = { mode: 'skirmish', hero: 'templar', body: 'female' };
const COLD: OathState = { meter: 0, lit: false, quiet: 0, times: 0, burned: 0, longest: 0, now: 0 };

/** The telling of the oaths, the game around it, and what it told that game. */
const make = () => {
  const told: string[] = [];
  const session = new Session(MATCH, 7);
  const game = {
    session: session as Sitting,
    entered: true,
    announced: true,
    ownView: true,
    opening: false,
    shown: true,
    /** The news the oaths give the next time they are moved on, and when a hero falls. */
    news: [] as OathNews[],
    fall: null as OathNews | null,
    lit: new Set<number>(),
    stepped: [] as boolean[],
    drawn: [] as Burner[],
    own: [] as number[],
  };
  const now = {
    get session() {
      return game.session;
    },
    get sim() {
      return game.session.world;
    },
    get hero() {
      return game.session.me.unit;
    },
    get entered() {
      return game.entered;
    },
  } as Now;
  const host: OathHost = {
    oaths: {
      reset: () => told.push('oaths cold'),
      fell: () => game.fall,
      step: (_dt, _seats, _at, playing) => {
        game.stepped.push(playing);
        return game.news.splice(0);
      },
      of: () => COLD,
      lit: (seat) => game.lit.has(seat),
    },
    medal: { ignite: () => told.push('portrait alight'), douse: () => told.push('portrait doused'), clear: () => told.push('portrait clear'), update: () => {} },
    flames: {
      ignite: (b) => told.push(`flames burst from ${b.id}`),
      own: (_dt, _hero, heat) => void game.own.push(heat),
      update: (_dt, burners) => {
        game.drawn = burners.map((b) => ({ ...b }));
      },
    },
    audio: { play: (name, at) => told.push(`heard ${name}${at ? ' there' : ''}`) > 0 },
    impactHud: { tally: (text) => told.push(`tally: ${text}`) },
    intro: {
      get active() {
        return game.opening;
      },
    },
    input: { yaw: 0 },
    camera: { position: new THREE.Vector3() },
    actors: { shown: () => game.shown },
    get ownView() {
      return game.ownView;
    },
    announced: () => game.announced,
    say: (line) => told.push(`announcer: ${line}`),
    burst: () => told.push('flash'),
    byMe: (unit) => unit === session.me.unit.id,
  };
  const me = session.me;
  const mate = session.seats.find((s) => s.team === me.team && s !== me)!;
  const foe = session.seats.find((s) => s.team !== me.team)!;
  for (const seat of session.seats) seat.unit.alive = true;
  return { oaths: new OathTold(now, host), told, game, session, me, mate, foe };
};

describe('an oath catching fire', () => {
  it("is told on the player's own portrait, by the announcer and with a flash", () => {
    const { oaths, told, game, me } = make();
    game.news.push({ type: 'lit', seat: me.index, again: false });
    oaths.watch(1 / 60, 1);
    expect(told).toEqual(['portrait alight', 'announcer: oath.mine', 'heard oath.lit', 'flash']);
    told.length = 0;
    game.news.push({ type: 'lit', seat: me.index, again: true });
    oaths.watch(1 / 60, 1);
    expect(told[1]).toBe('announcer: oath.again');
  });

  it('is called for a foe, and bursts from them where they stand', () => {
    const { oaths, told, game, foe } = make();
    game.news.push({ type: 'lit', seat: foe.index, again: false });
    oaths.watch(1 / 60, 1);
    expect(told).toEqual(['announcer: oath.foe', `flames burst from ${foe.unit.id}`, 'heard oath.near there']);
  });

  it('bursts from a team mate without a word, and from nobody who is not on screen', () => {
    const { oaths, told, game, mate } = make();
    game.news.push({ type: 'lit', seat: mate.index, again: false });
    oaths.watch(1 / 60, 1);
    expect(told).toEqual([`flames burst from ${mate.unit.id}`, 'heard oath.near there']);
    told.length = 0;
    game.shown = false;
    game.news.push({ type: 'lit', seat: mate.index, again: false });
    oaths.watch(1 / 60, 1);
    expect(told).toEqual([]);
  });
});

describe('an oath going out', () => {
  it("douses the player's portrait when they fall, and is heard when theirs cools", () => {
    const { oaths, told, game, me } = make();
    game.news.push({ type: 'out', seat: me.index, fell: true }, { type: 'out', seat: me.index, fell: false });
    oaths.watch(1 / 60, 1);
    expect(told).toEqual(['portrait doused', 'heard oath.out']);
  });

  it('is an oath broken when the player puts down a burning foe', () => {
    const { oaths, told, game, me, foe } = make();
    game.fall = { type: 'out', seat: foe.index, fell: true };
    oaths.fell(foe.unit.id, me.unit.id);
    expect(told).toEqual(['announcer: oath.broken', 'tally: Oath broken', 'heard oath.broken']);
    // Not when someone else did, nor when the foe was not burning.
    told.length = 0;
    oaths.fell(foe.unit.id, foe.unit.id);
    game.fall = null;
    oaths.fell(foe.unit.id, me.unit.id);
    expect(told).toEqual([]);
  });
});

describe('where no oaths are kept', () => {
  it('nothing is moved on or told', () => {
    const { oaths, told, game, me, foe } = make();
    game.announced = false;
    game.fall = { type: 'out', seat: foe.index, fell: true };
    game.lit.add(foe.index);
    oaths.fell(foe.unit.id, me.unit.id);
    for (let i = 0; i < 60; i++) oaths.watch(1 / 60, 1);
    expect(told).toEqual([]);
    expect(game.stepped).toEqual([]);
    expect(game.drawn).toEqual([]);
  });

  it('the meters wait through the opening, and before the player has played', () => {
    const { oaths, game } = make();
    oaths.watch(1 / 60, 1);
    game.opening = true;
    oaths.watch(1 / 60, 1);
    game.opening = false;
    game.entered = false;
    oaths.watch(1 / 60, 1);
    expect(game.stepped).toEqual([true, false, false]);
  });
});

describe('the flames on a burning hero', () => {
  it('ease in, follow them between ticks, and die away once the oath is out', () => {
    const { oaths, game, foe } = make();
    game.lit.add(foe.index);
    foe.unit.prevPos = { x: 0, y: 0, z: 0 };
    foe.unit.pos = { x: 2, y: 0, z: 0 };
    oaths.watch(1 / 60, 0.5);
    expect(game.drawn).toHaveLength(1);
    expect(game.drawn[0]).toMatchObject({ id: foe.unit.id, x: 1 });
    const first = game.drawn[0]!.heat;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.2);
    for (let i = 0; i < 120; i++) oaths.watch(1 / 60, 1);
    expect(game.drawn[0]!.heat).toBeGreaterThan(0.95);
    game.lit.clear();
    oaths.watch(1 / 60, 1);
    expect(game.drawn[0]!.heat).toBeLessThan(1);
    for (let i = 0; i < 240; i++) oaths.watch(1 / 60, 1);
    expect(game.drawn).toEqual([]);
  });

  it('are not drawn on a hero who is hidden, or not on screen', () => {
    const { oaths, game, foe, mate } = make();
    game.lit.add(foe.index).add(mate.index);
    game.shown = false;
    oaths.watch(1 / 60, 1);
    expect(game.drawn).toEqual([]);
  });

  it("are embers past the player's eyes in their own view, and flames on their body in any other", () => {
    const { oaths, game, me } = make();
    game.lit.add(me.index);
    oaths.watch(1 / 60, 1);
    expect(game.own).toHaveLength(1);
    expect(game.drawn).toEqual([]);
    game.ownView = false;
    oaths.watch(1 / 60, 1);
    expect(game.own).toHaveLength(1);
    expect(game.drawn.map((b) => b.id)).toEqual([me.unit.id]);
  });

  it('are put out with everything else when a new match begins', () => {
    const { oaths, game, told, foe } = make();
    game.lit.add(foe.index);
    for (let i = 0; i < 60; i++) oaths.watch(1 / 60, 1);
    oaths.reset();
    expect(told).toEqual(['oaths cold', 'portrait clear']);
    game.lit.clear();
    oaths.watch(1 / 60, 1);
    expect(game.drawn).toEqual([]);
  });
});
