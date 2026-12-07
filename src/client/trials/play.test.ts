// A hero's trial as it is played (play.ts): started in a fresh yard with the standard abilities, its clock
// waiting for the first move and for the menu, its ultimate handed back after a miss, and its result put up a
// moment after the last task.

import { beforeAll, describe, expect, it } from 'vitest';
import { DT, HERO_IDS, STANDARD_BUILD } from '../../sim/data';
import { initPhysics } from '../../sim/physics';
import { type InputCmd, NO_INPUT, type SimEvent } from '../../sim/types';
import type { Now } from '../match/now';
import { Session, type SessionConfig, type Sitting } from '../match/session';
import { DEFAULT_SETTINGS, type Settings } from '../settings';
import { type TrialHost, TrialPlay } from './play';
import { type Group, groupsOf } from './trials';

beforeAll(async () => {
  await initPhysics();
});

const WALK: InputCmd = { ...NO_INPUT, moveZ: 1 };

/** The trials, the game around them, and what they told it. */
const make = () => {
  const settings: Settings = { ...DEFAULT_SETTINGS, mode: 'skirmish', hero: 'warrior', body: 'male' };
  const told: string[] = [];
  const game = { session: null as unknown as Sitting, running: false, begun: [] as SessionConfig[] };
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
    get heroState() {
      return game.session.me.unit.hero!;
    },
    get running() {
      return game.running;
    },
  } as Now;
  /** Takes up a sitting, as main.ts does. */
  const enter = (config: SessionConfig): Session => {
    const next = new Session(config, 7);
    play.sittingChanges(next);
    game.session = next;
    return next;
  };
  const host: TrialHost = {
    settings,
    audio: { start: () => told.push('sound on'), play: (name) => told.push(`heard ${name}`) > 0 },
    music: { start: () => {} },
    menu: {
      showBuilds: () => told.push('builds shown'),
      setTrialOn: (hero) => told.push(`trial on: ${hero}`),
      trialResult: (r) => told.push(`result: ${r.hero} ${r.seconds.toFixed(2)} best ${r.best}`),
      go: (page) => told.push(`page: ${page}`),
    },
    card: {
      start: (trial) => told.push(`card: ${trial.name}`),
      stop: () => told.push('card away'),
      draw: () => {},
      finish: (medal, _seconds, beaten) => told.push(`card says ${medal}${beaten ? ', a best beaten' : ''}`),
      fit: () => {},
      update: () => false,
    },
    hud: { herald: (title, line) => told.push(`herald: ${title} | ${line}`) },
    stage: { lineUp: () => {}, pose: () => told.push('pose'), cheer: () => told.push('cheer') },
    builds: { trialDone: () => ({ before: undefined, best: true }) },
    gfx: { width: 1280, height: 720 },
    chosen: () => ({ mode: settings.mode, hero: settings.hero, body: settings.body, build: { alt: 2 } }),
    beginPlain: (config, then) => {
      game.begun.push(config);
      enter(config);
      then();
    },
    showAction: () => told.push('button set'),
    go: () => {
      game.running = true;
    },
    resume: () => told.push('resumed'),
    toMenu: () => {
      game.running = false;
      told.push('to the menu');
    },
  };
  const play = new TrialPlay(now, host);
  /** The yard's dummies of a group. */
  const of = (group: Group): number[] => game.session.world.units.filter((u) => u.dummy && groupsOf(u.dummy.spawn).includes(group)).map((u) => u.id);
  const hit = (target: number, ability: string): SimEvent => ({ type: 'damage', target, source: game.session.me.unit.id, amount: 10, absorbed: 0, pos: { x: 0, y: 0, z: 0 }, ability, killed: false });
  return { settings, told, game, play, enter, of, hit };
};

describe('starting a trial', () => {
  it('begins a fresh yard as the hero, with their standard abilities, and goes into play', () => {
    const { play, settings, game, told } = make();
    play.asked('start', 'pyromancer');
    expect(settings.mode).toBe('practice');
    expect(settings.hero).toBe('pyromancer');
    expect(game.begun).toHaveLength(1);
    expect(game.begun[0]).toMatchObject({ mode: 'practice', hero: 'pyromancer', build: STANDARD_BUILD, room: '', team: null });
    expect(play.here?.hero).toBe('pyromancer');
    expect(play.here?.started).toBe(false);
    expect(told).toEqual(['sound on', 'builds shown', 'card: Trial of the Kiln', 'trial on: pyromancer', 'button set']);
    expect(game.running).toBe(true);
  });

  it('goes on with the one under the menu, or back to the list, when asked', () => {
    const { play, told } = make();
    play.asked('stay', 'pyromancer');
    play.asked('list', 'pyromancer');
    expect(told).toEqual(['resumed', 'page: trials']);
  });
});

describe('the clock of a trial', () => {
  it('starts at the first move, and waits while the menu is up', () => {
    const { play, game } = make();
    play.asked('start', 'pyromancer');
    const run = play.here!.run;
    play.stepped(NO_INPUT, []);
    expect(run.time).toBe(0);
    play.stepped(WALK, []);
    play.stepped(NO_INPUT, []);
    expect(run.time).toBeCloseTo(2 * DT);
    game.running = false;
    play.stepped(WALK, []);
    expect(run.time).toBeCloseTo(2 * DT);
  });

  it('does not run in another sitting, and the trial goes when its sitting does', () => {
    const { play, enter, told } = make();
    play.asked('start', 'pyromancer');
    const run = play.current!.run;
    told.length = 0;
    enter({ mode: 'practice', hero: 'warrior', body: 'male' });
    expect(play.current).toBeNull();
    expect(play.here).toBeNull();
    expect(told).toEqual(['card away', 'trial on: null']);
    play.stepped(WALK, []);
    expect(run.time).toBe(0);
  });
});

describe('the tasks of a trial', () => {
  /** Plays the pyromancer's trial through its first two tasks, to the one that is done with the ultimate. */
  const toTheUltimate = () => {
    const made = make();
    const { play, of, hit } = made;
    play.asked('start', 'pyromancer');
    const [slow] = of('slow');
    for (let i = 0; i < 3; i++) play.stepped(WALK, [hit(slow!, 'cinderBolt')]);
    play.stepped(WALK, of('cluster').map((id) => hit(id, 'frostRing')));
    return made;
  };

  it('tick over with a sound, and the ultimate is filled for the task that asks for it', () => {
    const { play, game, told } = toTheUltimate();
    expect(play.here!.run.step).toBe(2);
    expect(told.filter((t) => t === 'heard ui.tick')).toHaveLength(2);
    expect(game.session.me.unit.hero!.ult).toBe(100);
  });

  it('give back an ultimate spent on a miss a few seconds later', () => {
    const { play, game } = toTheUltimate();
    const state = game.session.me.unit.hero!;
    state.ult = 0;
    for (let i = 0; i < 4.9 / DT; i++) play.stepped(NO_INPUT, []);
    expect(state.ult).toBe(0);
    for (let i = 0; i < 0.3 / DT; i++) play.stepped(NO_INPUT, []);
    expect(state.ult).toBe(100);
  });

  it('end with the medal heralded, and the result put up a moment later with the hero posing', () => {
    const { play, game, told, of, hit } = toTheUltimate();
    const cluster = of('cluster');
    play.stepped(WALK, cluster.map((id) => hit(id, 'cinderfall')));
    told.length = 0;
    play.stepped(WALK, [{ type: 'death', unit: cluster[0]!, pos: { x: 0, y: 0, z: 0 }, killer: game.session.me.unit.id }]);
    expect(play.current).toBeNull();
    expect(told).toEqual(['heard ui.done', 'card says gold', 'herald: Gold | Trial of the Kiln in 0.1 s', 'trial on: null']);
    told.length = 0;
    // The result waits its moment, and for the menu to be down.
    game.running = false;
    for (let i = 0; i < 3 * 60; i++) play.watch(1 / 60);
    expect(told).toEqual([]);
    game.running = true;
    for (let i = 0; i < 1.7 * 60; i++) play.watch(1 / 60);
    expect(told).toEqual([]);
    for (let i = 0; i < 0.2 * 60; i++) play.watch(1 / 60);
    expect(told).toEqual(['result: pyromancer 0.10 best true', 'pose', 'to the menu']);
  });

  it('owe no result to a sitting other than the one the trial was played in', () => {
    const { play, game, told, of, hit, enter } = toTheUltimate();
    const cluster = of('cluster');
    play.stepped(WALK, cluster.map((id) => hit(id, 'cinderfall')));
    play.stepped(WALK, [{ type: 'death', unit: cluster[0]!, pos: { x: 0, y: 0, z: 0 }, killer: game.session.me.unit.id }]);
    enter({ mode: 'practice', hero: 'warrior', body: 'male' });
    told.length = 0;
    for (let i = 0; i < 3 * 60; i++) play.watch(1 / 60);
    expect(told).toEqual([]);
  });
});

describe('every hero', () => {
  it('has a trial that starts', () => {
    for (const hero of HERO_IDS) {
      const { play } = make();
      play.asked('start', hero);
      expect(play.here?.hero).toBe(hero);
    }
  });
});
