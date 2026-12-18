// Music: a theme for the menu, a piece for the start of a match, a more urgent one for its last stretch,
// and a short tune for how a match ends.
//
// The pieces are plain audio elements, apart from the sound engine. They are minutes long, so they
// stream from their files as they play rather than being held whole in memory, and they must not be
// squeezed together with the blows and spells. Each piece has a level that eases toward where the
// game wants it every frame, so one piece fades out as the next comes in.
//
// How a match is scored: the match music swells as the fight begins and gives way to the wind and the
// birds after a minute. The last stretch has a piece of its own, started from its top as the stretch
// begins, so the end of a match is heard as well as seen: the opening piece came back for it before,
// and the end sounded like the start. Both sit under the spells, and dip for a moment under the
// greatest blows. The menu theme plays while the menu is up and nothing is under
// way. The pieces chosen are listed in public/assets/ART-CREDITS.md.

import { TICK_RATE } from '../../sim/data';
import type { ObjectiveView } from '../../sim/modes/types';
import {
  AdaptiveStems,
  type HazardLevels,
  type HazardName,
  type StemState,
  type StemTargets,
  sanitizeHazardLevels,
  stemTargets,
} from './stems';

export type Piece = 'menu' | 'match' | 'final' | 'win' | 'loss';
const PIECES: readonly Piece[] = ['menu', 'match', 'final', 'win', 'loss'];
/** The pieces that go round again until they are faded out. */
const LOOPED: readonly Piece[] = ['menu', 'match', 'final'];

/** Reactive encounter & arena hazard state fed into `Music.setAdaptiveState`. */
export interface AdaptiveMusicState {
  emberSurge?: boolean;
  bossPhase?: number;
  overtime?: boolean;
  downed?: boolean;
  hazards?: Partial<Record<HazardName, number>>;
}

export const MUSIC = {
  /**
   * How loud each piece sits at full, before the player's Volume and Music sliders. The match music sits about 11 dB
   * under a fight; when the engine's last squeeze (`MASTER` in audio.ts) stopped lifting the fight, the fight came down
   * about 4 dB, and the match music came down with it.
   */
  level: { menu: 0.6, match: 0.27, final: 0.27, win: 0.8, loss: 0.8 } as Record<Piece, number>,
  /** Seconds of match music as a fight begins. */
  opening: 60,
  /** Seconds left on the match clock when the last stretch's music comes in. */
  closing: 60,
  /** In a match decided by defeats, the last stretch's music comes in when either side is this close to winning. */
  closeDefeats: 5,
  /** Seconds to fade a piece in, and out. */
  rise: 2.5,
  fall: 4,
  /** Seconds the other pieces take to fall silent under the tune of a match's end. */
  clear: 0.7,
  /** Mid-match intensity below this stays silent for quiet regroup breathing room. */
  quietFloor: 0.18,
  /** Minimum mid-match dynamic swell level once combat/objective intensity engages. */
  swellMin: 0.35,
  /** Maximum mid-match dynamic swell level (leaves dynamic range for closing/final piece). */
  swellMax: 0.92,
  /** Asymmetric intensity smoothing time constants (seconds): fast swell into fights, smooth release on regroup. */
  intensityRise: 1.5,
  intensityFall: 5.0,
};

/** What the game is doing, as far as the music cares. */
export interface Scene {
  /** True while the menu is on screen. */
  menu: boolean;
  /** 'none' when nothing is being played for: the practice yard, or a match not yet entered. */
  match: 'none' | 'on' | 'over';
  /** Seconds this match has been played. */
  played: number;
  /** True in the match's last stretch, when its own music plays: see `closing`. */
  closing: boolean;
  /** Dynamic combat & objective tension, 0 (quiet regroup) to 1 (intense teamfight/contest). Defaults to 0. */
  intensity?: number;
}

/** Live match signals used to score dynamic combat & objective musical tension (`0..1`). */
export interface TensionInput {
  /** Active enemy heroes within combat proximity (e.g. ~26 m) of player or objective. */
  nearbyFoes: number;
  /** Recent combat activity (damage/kills over the last few seconds), 0..1. */
  combatHeat: number;
  /** Objective is actively contested or under pressure. */
  contested: boolean;
  /** An ultimate was recently cast / is active. */
  ultActive: boolean;
  /** Match score closeness, 0 (blowout) to 1 (tied / neck-and-neck). */
  closeness: number;
}

const clamp01 = (v: number): number => (!Number.isFinite(v) || v <= 0 ? 0 : v >= 1 ? 1 : v);

/**
 * Pure dynamic tension scorer (`0..1`) from teamfight proximity, recent combat heat, objective contest,
 * ultimate activity, and score closeness. Leaves quiet regrouping below `MUSIC.quietFloor` so matches
 * retain breathing room between fights.
 */
export const combatIntensity = (input: TensionInput): number => {
  const foes = Math.min(1, Math.max(0, Number.isFinite(input.nearbyFoes) ? input.nearbyFoes : 0) / 3);
  const heat = clamp01(input.combatHeat);
  const close = clamp01(input.closeness);
  const score =
    foes * 0.28 +
    heat * 0.36 +
    (input.contested ? 0.26 : 0) +
    (input.ultActive ? 0.24 : 0) +
    close * 0.14;
  return clamp01(score);
};

/** How loud each piece should be for a scene, from 0 to 1. The tune of a match's end is started by `Music.end`. */
export const wanted = (scene: Scene): Record<Piece, number> => {
  const out: Record<Piece, number> = { menu: 0, match: 0, final: 0, win: 0, loss: 0 };
  if (scene.match === 'on') {
    if (scene.closing) out.final = 1;
    else if (scene.played < MUSIC.opening) out.match = 1;
    else {
      const intensity = clamp01(scene.intensity ?? 0);
      if (intensity >= MUSIC.quietFloor) {
        const share = (intensity - MUSIC.quietFloor) / (1 - MUSIC.quietFloor);
        out.match = MUSIC.swellMin + (MUSIC.swellMax - MUSIC.swellMin) * share;
      }
    }
  } else if (scene.menu) out.menu = 1;
  return out;
};

/** What `closing` reads from a match. */
export interface Standing {
  /** Ticks left on the match clock. */
  ticksLeft: number;
  score: readonly [number, number];
  /** Defeats that win a match decided by defeats. */
  target: number;
  objective: ObjectiveView | null;
}

/**
 * True in the last stretch of a match, when its own music plays: the last minute on the clock, overtime
 * at the cart, a cart nearly home for a team one point from winning, or either side a few defeats from the
 * end of a match decided by defeats.
 */
export const closing = (s: Standing): boolean => {
  if (s.ticksLeft <= MUSIC.closing * TICK_RATE) return true;
  const o = s.objective;
  if (o) {
    if (o.overtime) return true;
    const cart = o.cart;
    return !!cart && o.score[cart.team]! >= o.target - 1 && cart.length > 0 && cart.along / cart.length >= 0.75;
  }
  return Math.max(s.score[0], s.score[1]) >= s.target - MUSIC.closeDefeats;
};

/**
 * Plays the music. `start` must be called from a click or a key press before any music can sound;
 * `scene` and `frame` are called every drawn frame. Optionally attaches a Web Audio `AdaptiveStems`
 * + `HazardAmbienceController` synth engine via `attachAudio(ctx, destination)` for bar-quantized
 * multi-stem and hazard reactivity.
 */
export class Music {
  private readonly el = new Map<Piece, HTMLAudioElement>();
  private readonly now: Record<Piece, number> = { menu: 0, match: 0, final: 0, win: 0, loss: 0 };
  private target: Record<Piece, number> = { menu: 0, match: 0, final: 0, win: 0, loss: 0 };
  private volume = 0.7;
  private own = 0.6;
  private allowed = false;
  /** The tune of a match's end, while it plays. The menu theme waits for it. */
  private ending: Piece | null = null;
  private endingLeft = 0;
  /** A dip under a great blow or enemy ultimate: how deep, seconds still held, and seconds to come back. */
  private dip = 0;
  private dipHold = 0;
  private dipBack = 1;
  /** Raw and asymmetrically smoothed dynamic combat intensity (`0..1`). */
  private rawIntensity = 0;
  private smoothIntensity = 0;
  private lastScene: Scene | null = null;
  /** When each piece was last asked to play, so a browser that says no is not asked sixty times a second. */
  private readonly tried = new Map<Piece, number>();
  /** Optional Web Audio procedural adaptive stem & hazard ambience controller. */
  private stems: AdaptiveStems | null = null;
  private adaptive: {
    emberSurge: boolean;
    bossPhase: number;
    overtime: boolean;
    downed: boolean;
    hazards: HazardLevels;
  } = {
    emberSurge: false,
    bossPhase: 0,
    overtime: false,
    downed: false,
    hazards: { lavaRumble: 0, galeWind: 0, tidalFlood: 0 },
  };
  private lastStemTargets: StemTargets = stemTargets({ combatIntensity: 0 });

  constructor(private readonly base = `${import.meta.env.BASE_URL}assets/music/`) {}

  /**
   * Attaches the bar-quantized Web Audio `AdaptiveStems` + `HazardAmbienceController` engine
   * onto a shared `AudioContext` and destination bus (e.g. `audio.musicBus`).
   */
  attachAudio(ctx: BaseAudioContext, destination?: AudioNode): AdaptiveStems {
    this.stems?.stop();
    const stems = new AdaptiveStems(ctx, destination, { volume: this.adaptiveVolume() });
    this.stems = stems;
    if (this.allowed && this.shouldRunAdaptive()) {
      stems.start();
      stems.update(this.buildStemState(), 0);
    }
    return stems;
  }

  /** Stops the attached `AdaptiveStems` and hazard ambience beds cleanly. */
  stopAdaptive(): void {
    this.stems?.stop();
  }

  /**
   * Updates phase-reactive encounter and arena hazard telemetry for `AdaptiveStems` and
   * `HazardAmbienceController` without breaking existing `Music` callers.
   */
  setAdaptiveState(state: AdaptiveMusicState): StemTargets {
    if (state.emberSurge !== undefined) this.adaptive.emberSurge = Boolean(state.emberSurge);
    if (state.bossPhase !== undefined) {
      const p = Number.isFinite(state.bossPhase) ? Math.floor(state.bossPhase) : 0;
      this.adaptive.bossPhase = p < 0 ? 0 : p > 3 ? 3 : p;
    }
    if (state.overtime !== undefined) this.adaptive.overtime = Boolean(state.overtime);
    if (state.downed !== undefined) this.adaptive.downed = Boolean(state.downed);
    if (state.hazards !== undefined) this.adaptive.hazards = sanitizeHazardLevels(state.hazards);

    const stemState = this.buildStemState();
    this.lastStemTargets = stemTargets(stemState);
    if (this.stems) {
      if (this.allowed && this.shouldRunAdaptive()) {
        if (!this.stems.running) this.stems.start();
        this.stems.setVolume(this.adaptiveVolume());
        this.stems.update(stemState, 0);
      } else if (this.stems.running) {
        this.stems.stop();
      }
    }
    return { ...this.lastStemTargets };
  }

  /** Browsers only let music start after a click or a key press, so call this from one. */
  start(): void {
    this.allowed = true;
    this.tried.clear();
    for (const p of PIECES) if (this.target[p] > 0) this.resume(p);
    if (this.stems && this.shouldRunAdaptive() && !this.stems.running) {
      this.stems.start();
      this.stems.setVolume(this.adaptiveVolume());
      this.stems.update(this.buildStemState(), 0);
    }
  }

  /** The player's Volume slider, and their Music slider, each 0 to 1. */
  setVolume(volume: number, music: number): void {
    this.volume = volume;
    this.own = music;
    this.stems?.setVolume(this.adaptiveVolume());
  }

  /** Where the game is now. Called every frame. */
  scene(scene: Scene): void {
    this.lastScene = scene;
    if (scene.match !== 'on') {
      this.rawIntensity = 0;
      this.smoothIntensity = 0;
    } else {
      this.rawIntensity = clamp01(scene.intensity ?? 0);
    }
    const effective =
      scene.match === 'on' && !scene.closing && scene.played >= MUSIC.opening
        ? { ...scene, intensity: this.smoothIntensity }
        : scene;
    const next = wanted(effective);
    if (this.ending) {
      next.menu = 0;
      next.match = 0;
      next.final = 0;
      next[this.ending] = 1;
    }
    if (scene.match === 'on' && this.target.match === 0 && next.match > 0 && this.now.match === 0 && scene.played < 1) this.restart();
    // The last stretch's piece is fetched as a match begins, so it is ready to play when the stretch comes,
    // and it starts from its top each time it comes in from silence.
    if (scene.match === 'on') this.element('final');
    if (next.final > 0 && this.target.final === 0 && this.now.final === 0) this.element('final').currentTime = 0;
    this.target = next;
  }

  /** A new match: its music starts again from the top. */
  restart(): void {
    this.rawIntensity = 0;
    this.smoothIntensity = 0;
    const e = this.el.get('match');
    if (e) e.currentTime = 0;
  }

  /** A match has ended: its tune plays once, and the menu theme comes in after it. A draw has no tune. */
  end(outcome: 'won' | 'lost' | 'draw'): void {
    this.stems?.stop();
    if (outcome === 'draw') return;
    const piece: Piece = outcome === 'won' ? 'win' : 'loss';
    this.ending = piece;
    this.endingLeft = 30;
    const e = this.element(piece);
    e.currentTime = 0;
    this.now[piece] = 1;
    this.target = { menu: 0, match: 0, final: 0, win: 0, loss: 0, [piece]: 1 };
    this.resume(piece);
  }

  /** Dips the music for a moment under a great blow or enemy ultimate. `depth` is 0 to 1. */
  duck(depth: number, hold: number, back: number): void {
    const capped = Math.min(0.85, Math.max(0, depth));
    if (capped < this.dip - 1e-4) return;
    this.dip = Math.max(this.dip, capped);
    this.dipHold = Math.max(this.dipHold, hold);
    this.dipBack = Math.max(0.1, back);
  }

  /** Eases every piece toward where it is wanted and advances attached adaptive stems. */
  frame(dt: number): void {
    if (dt > 0 && this.lastScene?.match === 'on') {
      const rate = this.rawIntensity > this.smoothIntensity ? MUSIC.intensityRise : MUSIC.intensityFall;
      const alpha = 1 - Math.exp(-dt / rate);
      this.smoothIntensity += (this.rawIntensity - this.smoothIntensity) * alpha;
      if (this.smoothIntensity < 1e-4 && this.rawIntensity === 0) this.smoothIntensity = 0;
      if (!this.ending && !this.lastScene.closing && this.lastScene.played >= MUSIC.opening) {
        this.target.match = wanted({ ...this.lastScene, intensity: this.smoothIntensity }).match;
      }
    }
    if (this.dipHold > 0) this.dipHold -= dt;
    else if (this.dip > 0) this.dip = Math.max(0, this.dip - (dt / this.dipBack) * 0.85);
    if (this.ending) {
      this.endingLeft -= dt;
      const e = this.el.get(this.ending);
      if (this.endingLeft <= 0 || (e && e.ended)) {
        this.now[this.ending] = 0;
        this.target[this.ending] = 0;
        this.ending = null;
      }
    }
    for (const p of PIECES) {
      const goal = this.target[p];
      const was = this.now[p];
      if (goal > was) this.now[p] = Math.min(goal, was + dt / MUSIC.rise);
      else if (goal < was) this.now[p] = Math.max(goal, was - dt / (this.ending && p !== this.ending ? MUSIC.clear : MUSIC.fall));
      const e = this.el.get(p);
      if (this.now[p] > 0) {
        const level = Math.max(0, Math.min(1, this.volume * this.own * MUSIC.level[p] * this.now[p] ** 2 * (1 - this.dip)));
        const el = this.element(p);
        el.volume = level;
        this.resume(p);
      } else if (e && !e.paused) e.pause();
    }

    const stemState = this.buildStemState();
    this.lastStemTargets = stemTargets(stemState);
    if (this.stems) {
      if (this.allowed && this.shouldRunAdaptive()) {
        if (!this.stems.running) this.stems.start();
        this.stems.setVolume(this.adaptiveVolume());
        this.stems.update(stemState, dt);
      } else if (this.stems.running) {
        this.stems.stop();
      }
    }
  }

  /** How loud each piece is now, from 0 to 1, for tests and for bug reports. */
  get levels(): Readonly<Record<Piece, number>> {
    return this.now;
  }

  /** Current asymmetrically smoothed combat intensity (`0..1`), for diagnostics and tests. */
  get intensity(): number {
    return this.smoothIntensity;
  }

  /** Latest computed multi-stem targets (`base`, `combat`, `surge`, `eclipse`, `muffleCutoffHz`). */
  get adaptiveTargets(): Readonly<StemTargets> {
    return { ...this.lastStemTargets };
  }

  /** Current adaptive encounter and hazard overlay state. */
  get adaptiveState(): Readonly<AdaptiveMusicState> {
    return { ...this.adaptive, hazards: { ...this.adaptive.hazards } };
  }

  /** Attached Web Audio `AdaptiveStems` engine, if `attachAudio` has been called. */
  get adaptiveStems(): AdaptiveStems | null {
    return this.stems;
  }

  private hasActiveHazards(): boolean {
    const h = this.adaptive.hazards;
    return h.lavaRumble > 0.001 || h.galeWind > 0.001 || h.tidalFlood > 0.001;
  }

  private shouldRunAdaptive(): boolean {
    if (this.ending) return false;
    return (
      this.lastScene?.match === 'on' ||
      this.adaptive.bossPhase > 0 ||
      this.adaptive.emberSurge ||
      this.adaptive.overtime ||
      this.hasActiveHazards()
    );
  }

  private adaptiveVolume(): number {
    return Math.max(0, Math.min(1, this.volume * this.own * MUSIC.level.match * (1 - this.dip)));
  }

  private buildStemState(): StemState {
    return {
      combatIntensity: Math.max(this.smoothIntensity, this.rawIntensity),
      emberSurge: this.adaptive.emberSurge,
      bossPhase: this.adaptive.bossPhase,
      overtime: this.adaptive.overtime,
      downed: this.adaptive.downed,
      hazards: this.adaptive.hazards,
    };
  }

  private element(p: Piece): HTMLAudioElement {
    let e = this.el.get(p);
    if (!e) {
      e = new Audio(`${this.base}${p}.mp3`);
      e.preload = 'auto';
      e.loop = LOOPED.includes(p);
      e.volume = 0;
      this.el.set(p, e);
    }
    return e;
  }

  private resume(p: Piece): void {
    if (!this.allowed) return;
    const e = this.element(p);
    if (!e.paused) return;
    const now = performance.now();
    if (now - (this.tried.get(p) ?? -1e9) < 1000) return;
    this.tried.set(p, now);
    try {
      // A browser may still refuse until the next click. `start` is called again then.
      Promise.resolve(e.play()).catch(() => {});
    } catch {
      // Nothing to do: the next click tries again.
    }
  }
}
