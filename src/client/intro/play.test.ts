// The opening of a match as it is played (play.ts): which sittings open with one, what it is handed, the team's
// gestures in turn, how it is skipped, and what follows when it ends.

import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { initPhysics } from '../../sim/physics';
import { NO_INPUT } from '../../sim/types';
import { Builds } from '../builds/store';
import type { Now } from '../match/now';
import { Session, type SessionConfig, type Sitting } from '../match/session';
import { DEFAULT_SETTINGS, type Settings } from '../settings';
import { type Beat, diveEase } from './intro';
import type { IntroInfo } from './overlay';
import { Opening, type OpeningHost } from './play';

beforeAll(async () => {
  await initPhysics();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const MATCH: SessionConfig = { mode: 'skirmish', hero: 'pyromancer', body: 'female' };

/** The opening, the game around it, and what it told that game. */
const make = (config: SessionConfig = MATCH) => {
  const listeners: Record<string, (event: { code?: string }) => void> = {};
  vi.stubGlobal('document', { addEventListener: (type: string, heard: (event: { code?: string }) => void) => void (listeners[type] = heard) });
  const settings: Settings = { ...DEFAULT_SETTINGS, intro: true };
  const told: string[] = [];
  const session = new Session(config, 7);
  const game = { session: session as Sitting, online: null as Now['online'], running: true, trialHere: false, view: [0.4, -0.1] as [number, number] };
  const film = {
    active: false,
    elapsed: 0,
    /** What `update` answers: the field of view while the opening runs, null once it is over. */
    fov: 40 as number | null,
    info: null as IntroInfo | null,
    onBeat: (_beat: Beat): void => {},
    start(_plan: unknown, info: IntroInfo): void {
      this.active = true;
      this.info = info;
    },
    stop(): void {
      this.active = false;
      told.push('stopped');
    },
    skip(): boolean {
      told.push('skipped');
      return true;
    },
    update(dt: number): number | null {
      this.elapsed += dt;
      return this.fov;
    },
    overlay: { fit: () => {} },
  };
  const now = {
    get session() {
      return game.session;
    },
    get online() {
      return game.online;
    },
    get running() {
      return game.running;
    },
  } as Now;
  const host: OpeningHost = {
    intro: film,
    settings,
    builds: new Builds(null),
    input: {
      get yaw() {
        return game.view[0];
      },
      get pitch() {
        return game.view[1];
      },
      setView: (yaw, pitch) => {
        game.view = [yaw, pitch];
      },
    },
    audio: { play: (name) => told.push(`heard ${name}`) > 0 },
    gfx: { width: 1280, height: 720, camera: new THREE.PerspectiveCamera(), fovOffset: 0 },
    actors: { emote: (unit, id) => told.push(`${unit} strikes ${id}`) > 0, endEmote: () => {} },
    worldShown: 'yard',
    get trialHere() {
      return game.trialHere;
    },
    titleOf: (seat) => (seat === session.me ? { title: 'Ashwalker' } : {}),
    played: () => told.push('play begins'),
  };
  const opening = new Opening(now, host);
  return { opening, host, film, game, session, settings, told, listeners };
};

describe('which sittings open with a sweep', () => {
  it('a match against bots not yet begun, with the setting on', () => {
    const { opening, settings } = make();
    expect(opening.wanted()).toBe(true);
    settings.intro = false;
    expect(opening.wanted()).toBe(false);
  });

  it('not the yard, a hero trial, a match online, or one already played in', () => {
    expect(make({ mode: 'practice', hero: 'pyromancer', body: 'female' }).opening.wanted()).toBe(false);
    const trial = make();
    trial.game.trialHere = true;
    expect(trial.opening.wanted()).toBe(false);
    const online = make();
    online.game.online = {} as Now['online'];
    expect(online.opening.wanted()).toBe(false);
    const begun = make();
    begun.session.step(NO_INPUT);
    expect(begun.opening.wanted()).toBe(false);
  });

  it("only the first bout of a Gauntlet's run", () => {
    const bout = (n: number): SessionConfig => ({ ...MATCH, game: 'duel', gauntlet: { bout: n, foe: 'warrior', body: 'male' } });
    expect(make(bout(1)).opening.wanted()).toBe(true);
    expect(make(bout(2)).opening.wanted()).toBe(false);
  });
});

describe('an opening', () => {
  it('is handed the match, both teams with the player marked, and the player\'s card', () => {
    const { opening, film, session } = make();
    opening.start();
    const info = film.info!;
    expect(info.kind).toBe('Deathmatch');
    expect(info.map).toBe(session.map.name);
    expect(info.ours).toHaveLength(5);
    expect(info.theirs).toHaveLength(5);
    expect(info.ours.filter((h) => h.you)).toEqual([expect.objectContaining({ hero: 'pyromancer', body: 'female', title: 'Ashwalker' })]);
    expect(info.theirs.some((h) => h.you)).toBe(false);
    expect(info.card).toBeTruthy();
  });

  it('stands every hero on the ground at their gate', () => {
    const { opening, session } = make();
    for (const seat of session.seats) seat.unit.grounded = false;
    opening.start();
    expect(session.seats.every((seat) => seat.unit.grounded)).toBe(true);
  });

  it('holds the eye where it looked, and sets the field of view the camera is at', () => {
    const { opening, host, game } = make();
    opening.start();
    game.view = [2, 1];
    opening.frame(1 / 60, { x: 0, y: 1.6, z: 0 });
    expect(game.view).toEqual([0.4, -0.1]);
    expect(host.gfx.fovOffset).not.toBe(0);
  });

  it('has the player\'s team strike their gestures in turn as the teams are named, the player last', () => {
    const { opening, film, session, told } = make();
    opening.start();
    film.onBeat('sweep');
    film.onBeat('versus');
    expect(told).toEqual(['heard intro.sweep', 'heard intro.versus']);
    told.length = 0;
    opening.frame(0.05, { x: 0, y: 1.6, z: 0 });
    expect(told).toEqual([]);
    for (let i = 0; i < 90; i++) opening.frame(1 / 60, { x: 0, y: 1.6, z: 0 });
    const mine = session.seats.filter((s) => s.team === session.me.team).map((s) => s.unit.id);
    expect(told).toHaveLength(5);
    expect(told.map((t) => Number(t.split(' ')[0])).sort()).toEqual([...mine].sort());
    expect(told.at(-1)).toBe(`${session.me.unit.id} strikes own`);
    // Each strikes once.
    for (let i = 0; i < 30; i++) opening.frame(1 / 60, { x: 0, y: 1.6, z: 0 });
    expect(told).toHaveLength(5);
  });

  it('is skipped by any key or click while it plays, but for Esc', () => {
    const { opening, listeners, game, told } = make();
    listeners.keydown!({ code: 'Space' });
    expect(told).toEqual([]);
    opening.start();
    listeners.keydown!({ code: 'Escape' });
    expect(told).toEqual([]);
    listeners.keydown!({ code: 'Space' });
    listeners.mousedown!({});
    expect(told).toEqual(['skipped', 'skipped']);
    game.running = false;
    listeners.keydown!({ code: 'Space' });
    expect(told).toHaveLength(2);
  });
});

describe('the end of an opening', () => {
  it('played through gives the eye back its look, and play begins', () => {
    const { opening, film, game, told } = make();
    opening.start();
    game.view = [2, 1];
    film.fov = null;
    opening.frame(1 / 60, { x: 0, y: 1.6, z: 0 });
    expect(film.active).toBe(false);
    expect(game.view).toEqual([0.4, -0.1]);
    expect(told).toEqual(['stopped', 'play begins']);
  });

  it('cut short by the menu or a new sitting begins nothing', () => {
    const { opening, film, told } = make();
    opening.start();
    opening.end(false);
    expect(film.active).toBe(false);
    expect(told).toEqual(['stopped']);
  });

  it('puts away the gestures still to come', () => {
    const { opening, film, told } = make();
    opening.start();
    film.onBeat('versus');
    opening.end(false);
    told.length = 0;
    film.active = true;
    for (let i = 0; i < 90; i++) opening.frame(1 / 60, { x: 0, y: 1.6, z: 0 });
    expect(told).toEqual([]);
  });

  it('exposes lockedLook and lockView() so shoulderView.update stays locked during intro', () => {
    const { opening, game } = make();
    opening.start();
    expect(opening.lockedLook).toEqual({ yaw: 0.4, pitch: -0.1 });
    game.view = [1.8, 0.5];
    opening.lockView();
    expect(game.view).toEqual([0.4, -0.1]);
    expect(diveEase(0)).toBe(0);
    expect(diveEase(0.5)).toBeCloseTo(0.5, 5);
    expect(diveEase(1)).toBe(1);
    // Smoothstep starts slower than linear at t=0.1 and approaches 1 gently at t=0.9
    expect(diveEase(0.1)).toBeLessThan(0.1);
    expect(diveEase(0.9)).toBeGreaterThan(0.9);
  });
});
