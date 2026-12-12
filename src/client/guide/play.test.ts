// The guided first match as it is played (play.ts): offered to someone new, put up when its match begins, shown
// what the player did, taken along to another hero, and kept in the browser as seen through or turned down.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { initPhysics } from '../../sim/physics';
import { BTN, type InputCmd, NO_INPUT } from '../../sim/types';
import type { Now } from '../match/now';
import { Session, type SessionConfig, type Sitting } from '../match/session';
import { DEFAULT_SETTINGS } from '../settings';
import { WALK } from './guide';
import { GuidedMatch, type GuidedHost } from './play';

beforeAll(async () => {
  await initPhysics();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const MATCH: SessionConfig = { mode: 'skirmish', hero: 'pyromancer', body: 'female', difficulty: 'superEasy' };

/** The guided match, the game around it, and what it told that game. `kept` is what this browser has kept of the guide. */
const make = (kept: Record<string, string> = {}) => {
  vi.stubGlobal('localStorage', { getItem: (key: string) => kept[key] ?? null, setItem: (key: string, value: string) => void (kept[key] = value) });
  const told: string[] = [];
  const game = { session: new Session(MATCH, 7) as Sitting, running: false, fresh: 0 };
  const now = {
    get session() {
      return game.session;
    },
    get hero() {
      return game.session.me.unit;
    },
    get heroState() {
      return game.session.me.unit.hero!;
    },
    get heroId() {
      return game.session.me.unit.hero!.heroId;
    },
    get running() {
      return game.running;
    },
  } as Now;
  const host: GuidedHost = {
    menu: { offerGuide: (offer) => told.push(`offer: ${offer}`), setGuideOn: (on) => told.push(on ? 'guide on' : 'guide off') },
    card: {
      start: (goals) => told.push(`card: ${goals.map((g) => (g.done ? `[${g.id}]` : g.id)).join(' ')}`),
      stop: () => told.push('card away'),
      ticked: (ids) => told.push(`ticked: ${ids.join(' ')}`),
      say: () => {},
      fit: () => {},
      update: () => false,
    },
    audio: { play: (name) => told.push(`heard ${name}`) > 0 },
    settings: DEFAULT_SETTINGS,
    gfx: { width: 1280, height: 720 },
    playFresh: () => game.fresh++,
  };
  const guided = new GuidedMatch(now, host);
  /** Takes up a sitting and begins play in it, as main.ts does. */
  const play = (config: SessionConfig = MATCH): void => {
    const next = new Session(config, 7);
    guided.sittingChanges(next);
    game.session = next;
    game.running = true;
    guided.playBegins();
  };
  /** Walks the player's hero `metres` over the ground in one tick. */
  const walk = (metres: number, cmd: InputCmd = NO_INPUT, carried = false): void => {
    const hero = game.session.me.unit;
    hero.alive = true;
    hero.grounded = true;
    hero.prevPos = { ...hero.pos };
    hero.pos = { ...hero.pos, x: hero.pos.x + metres };
    guided.stepped(cmd, true, carried);
  };
  return { told, game, guided, play, walk, kept };
};

describe('the offer of the guided match', () => {
  it('is a banner to someone new, and a small link to someone who has seen it or turned it down', () => {
    expect(make().told).toEqual(['offer: banner']);
    expect(make({ 'oathfire.guide.v1': 'done' }).told).toEqual(['offer: link']);
  });

  it('turned down is kept, and offered as a link from then on', () => {
    const { guided, told, kept } = make();
    guided.asked('skip');
    expect(Object.values(kept)).toEqual(['skipped']);
    expect(told).toEqual(['offer: banner', 'offer: link']);
  });
});

describe('the guide in a match', () => {
  it('is put up when the match asked for begins, and not for a match played without asking', () => {
    const { guided, game, play, told } = make();
    play();
    expect(guided.current).toBeNull();
    guided.asked('play');
    expect(game.fresh).toBe(1);
    expect(guided.current).toBeNull();
    told.length = 0;
    play();
    expect(guided.current).not.toBeNull();
    expect(told).toEqual(['card: move jump hit alt q f ult', 'guide on']);
  });

  it('is not put up in the yard, though it was asked for', () => {
    const { guided, play } = make();
    guided.asked('play');
    play({ mode: 'practice', hero: 'pyromancer', body: 'female' });
    expect(guided.current).toBeNull();
    // Nor in the match after it, for which nobody asked.
    play();
    expect(guided.current).toBeNull();
  });

  it('ticks off walking once far enough, not counting a blink, and a jump as it leaves the ground', () => {
    const { guided, play, walk, told, game } = make();
    guided.asked('play');
    play();
    told.length = 0;
    walk(WALK * 2, NO_INPUT, true);
    guided.watch(1 / 60);
    expect(told).toEqual([]);
    walk(WALK / 2);
    walk(WALK / 2 + 0.1);
    guided.watch(1 / 60);
    expect(told).toEqual(['ticked: move', 'heard ui.tick']);
    told.length = 0;
    game.session.me.unit.grounded = false;
    guided.stepped({ ...NO_INPUT, buttons: BTN.JUMP }, true, false);
    guided.watch(1 / 60);
    expect(told).toEqual(['ticked: jump', 'heard ui.tick']);
  });

  it('sees a button used by its cooldown starting, a blow landed, and the ultimate spent', () => {
    const { guided, play, told, game } = make();
    guided.asked('play');
    play();
    const state = game.session.me.unit.hero!;
    game.session.me.unit.alive = true;
    told.length = 0;
    state.cooldown.q = 300;
    guided.hitFoe();
    guided.watch(1 / 60);
    expect(told).toEqual(['ticked: hit q', 'heard ui.tick']);
    told.length = 0;
    guided.used('alt');
    guided.used('f');
    guided.watch(1 / 60);
    expect(told).toEqual(['ticked: alt f', 'heard ui.tick']);
    told.length = 0;
    state.ult = 100;
    guided.watch(1 / 60);
    state.ult = 0;
    guided.watch(1 / 60);
    expect(told).toEqual(['ticked: ult', 'heard ui.tick']);
  });

  it('sees nothing while the menu is up', () => {
    const { guided, play, told, game } = make();
    guided.asked('play');
    play();
    told.length = 0;
    game.running = false;
    guided.hitFoe();
    guided.watch(1 / 60);
    game.running = true;
    guided.watch(1 / 60);
    expect(told).toEqual([]);
  });

  it('goes with the player to another hero, keeping what was done', () => {
    const { guided, play, walk, told } = make();
    guided.asked('play');
    play();
    walk(WALK + 1);
    guided.watch(1 / 60);
    told.length = 0;
    guided.heroChanged();
    expect(told).toEqual(['card: [move] jump hit alt q f ult', 'guide on']);
    // And to a fresh match begun in its place.
    told.length = 0;
    play({ ...MATCH, hero: 'warrior' });
    expect(told).toEqual(['card away', 'guide off', 'card: [move] jump hit alt q f ult', 'guide on']);
  });
});

describe('the end of a guided match', () => {
  it('left early is kept as turned down', () => {
    const { guided, play, told, kept } = make();
    guided.asked('play');
    play();
    told.length = 0;
    guided.left();
    expect(guided.current).toBeNull();
    expect(Object.values(kept)).toEqual(['skipped']);
    expect(told).toEqual(['card away', 'guide off', 'offer: link']);
  });

  it('left with most of it done is kept as seen through', () => {
    const { guided, play, walk, game, kept } = make();
    guided.asked('play');
    play();
    walk(WALK + 1);
    guided.hitFoe();
    for (const slot of ['alt', 'q', 'f'] as const) guided.used(slot);
    game.session.me.unit.alive = true;
    guided.watch(1 / 60);
    guided.left();
    expect(Object.values(kept)).toEqual(['done']);
  });

  it('played to the end of the match is kept as seen through', () => {
    const { guided, play, kept } = make();
    guided.asked('play');
    play();
    guided.matchOver();
    expect(guided.current).toBeNull();
    expect(Object.values(kept)).toEqual(['done']);
  });

  it('means nothing to a match that had no guide', () => {
    const { guided, play, told, kept } = make();
    play();
    told.length = 0;
    guided.left();
    guided.matchOver();
    expect(told).toEqual([]);
    expect(kept).toEqual({});
  });

  it('put away from the menu is kept as turned down', () => {
    const { guided, play, kept } = make();
    guided.asked('play');
    play();
    guided.asked('hide');
    expect(guided.current).toBeNull();
    expect(Object.values(kept)).toEqual(['skipped']);
  });

  it('shows the camera toggle tip after basic combat steps and fires optional unlock audio when every goal is done', () => {
    const tips: (string | null)[] = [];
    const uiSounds: string[] = [];
    const kept: Record<string, string> = {};
    vi.stubGlobal('localStorage', { getItem: (key: string) => kept[key] ?? null, setItem: (key: string, value: string) => void (kept[key] = value) });
    const game = { session: new Session(MATCH, 7) as Sitting, running: false };
    const now = {
      get session() { return game.session; },
      get hero() { return game.session.me.unit; },
      get heroState() { return game.session.me.unit.hero!; },
      get heroId() { return game.session.me.unit.hero!.heroId; },
      get running() { return game.running; },
    } as Now;
    const host: GuidedHost = {
      menu: { offerGuide: () => {}, setGuideOn: () => {} },
      card: {
        start: () => {},
        stop: () => {},
        ticked: () => {},
        say: () => {},
        tip: (html) => void tips.push(html),
        fit: () => {},
        update: () => false,
      },
      audio: { play: () => true, uiSound: (kind) => void uiSounds.push(kind) },
      settings: DEFAULT_SETTINGS,
      gfx: { width: 1280, height: 720 },
      playFresh: () => {},
    };
    const guided = new GuidedMatch(now, host);
    guided.asked('play');
    const next = new Session(MATCH, 7);
    guided.sittingChanges(next);
    game.session = next;
    game.running = true;
    guided.playBegins();

    // Before combat steps, tip is hidden (null).
    expect(tips[tips.length - 1]).toBeNull();
    const hero = game.session.me.unit;
    hero.alive = true;
    hero.grounded = true;
    hero.prevPos = { ...hero.pos };
    hero.pos = { ...hero.pos, x: hero.pos.x + WALK + 1 };
    guided.stepped(NO_INPUT, true, false);
    guided.hitFoe();
    guided.watch(1 / 60);
    expect(tips[tips.length - 1]).toContain('<kbd>V</kbd>');
    expect(uiSounds).toEqual([]);

    // Finish remaining goals: tip clears and optional unlock sound fires.
    hero.grounded = false;
    guided.stepped({ ...NO_INPUT, buttons: BTN.JUMP }, true, false);
    for (const slot of ['alt', 'q', 'f', 'ult'] as const) guided.used(slot);
    guided.watch(1 / 60);
    expect(tips[tips.length - 1]).toBeNull();
    expect(uiSounds).toEqual(['unlock']);
  });
});
