// Shows a clip again: the bodies, the effects and the sound of a stretch of play already gone, seen over the
// shoulder of the hero it is about.
//
// A replay has its own bodies (`Actors`), its own effects (`KitFx` over an `Effects`) and its own sound
// director, all reading the clip's world, in a group of their own. The match itself goes on being drawn as
// always underneath, put out of sight, so that nothing of it has to be caught up when the replay ends. The
// group leaves the scene when nothing is being shown, so outside a replay none of this costs a thing.

import * as THREE from 'three';
import { TICK_RATE } from '../../sim/data';
import type { ObjectiveView } from '../../sim/modes';
import type { MapCollision } from '../../sim/physics';
import { emptyTally } from '../../sim/tally';
import type { SimEvent, Unit } from '../../sim/types';
import type { MapDef } from '../../sim/map';
import { type DirectorAudio, type SoundContext, SoundDirector } from '../audio/director';
import type { Seat, Sitting } from '../match/session';
import { Actors } from '../render/actors';
import { Effects, type Ground } from '../render/fx';
import { KitFx } from '../render/kitFx';
import type { WorldView } from '../world';
import { Shoulder, SHOULDER } from './shoulder';
import { type Clip, Reel, nobody } from './tape';

export const THEATRE = {
  /** The camera behind the hero it follows: see shoulder.ts. */
  ...SHOULDER,
  /** Vertical field of view in degrees. */
  fov: 58,
  /** Maximum FOV zoom-in punch during decisive slow-mo moments, in degrees. */
  slowFovPunch: 6.5,
  /** Around the moment that matters the picture slows to this share of its speed, for this many seconds before and after. */
  slow: 0.4,
  slowBefore: 0.32,
  slowAfter: 0.3,
  /** How far, at most, the camera turns from where the hero looks toward the one they bring down. */
  toVictim: 0.65,
} as const;

/** Seconds the dramatic "MOMENT OF THE MATCH" splash intro card holds before highlight clip playback begins. */
export const HIGHLIGHT_SPLASH = 1.4;

/** Maps current replay playback `speed` (THEATRE.slow .. 1) to normalized slow-mo intensity (0..1). */
export const slowFactor = (speed: number): number => {
  const span = 1 - THEATRE.slow;
  if (span <= 0) return 0;
  return Math.max(0, Math.min(1, (1 - speed) / span));
};

/** Dynamic vertical FOV during replay slow-mo punch. */
export const theatreFov = (slowAmount: number): number =>
  THEATRE.fov - Math.max(0, Math.min(1, slowAmount)) * THEATRE.slowFovPunch;

/** What the replay needs of the game around it. */
export interface TheatreHost {
  scene: THREE.Object3D;
  /** The match's own effects, whose lights the replay borrows (a change in the number of lights would stall the picture). */
  liveFx: Effects;
  audio: DirectorAudio;
  ground: Ground;
  flamePoints: () => THREE.Vector3[];
  /** Draws the objective (the ring, the cart) as it stood in the replay. */
  objective: (view: ObjectiveView, dt: number, time: number) => void;
  draughts: (world: WorldView, time: number) => void;
}

/** One stretch to show. */
export interface Showing {
  kind: 'defeat' | 'highlight';
  clip: Clip;
  map: MapDef;
  collision: MapCollision;
  /** The unit the camera rides behind. */
  follow: number;
  /** The team whose eyes the replay is seen through: friend and foe are drawn as they know them. */
  team: number;
  /** The tick around which the picture slows. */
  focus: number;
  /** The unit brought down at `focus`, which the camera turns toward. */
  victim: number | null;
}

export type TheatreState = 'idle' | 'loading' | 'playing';

const v1 = new THREE.Vector3();

const smooth = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** The share of normal speed at which the picture runs `ticks` from the moment that matters. */
export const pace = (ticks: number, tickRate = TICK_RATE): number => {
  const s = ticks / tickRate;
  const ramp = 0.12;
  if (s < -THEATRE.slowBefore - ramp || s > THEATRE.slowAfter + ramp) return 1;
  if (s >= -THEATRE.slowBefore && s <= THEATRE.slowAfter) return THEATRE.slow;
  const out = s < 0 ? (-THEATRE.slowBefore - s) / ramp : (s - THEATRE.slowAfter) / ramp;
  return THEATRE.slow + (1 - THEATRE.slow) * smooth(out);
};

/** How many seconds a clip takes to show, slowing included. */
export const runningTime = (first: number, last: number, focus: number, tickRate = TICK_RATE): number => {
  let seconds = 0;
  for (let t = first; t < last; t++) seconds += 1 / (tickRate * pace(t - focus, tickRate));
  return seconds;
};

export class Theatre {
  readonly group = new THREE.Group();
  private fx: Effects | null = null;
  private kit: KitFx | null = null;
  private actors: Actors | null = null;
  private readonly director: SoundDirector;
  private reel: Reel | null = null;
  private showing: Showing | null = null;
  private state_: TheatreState = 'idle';
  /** Where the picture is, in ticks of the clip (with the share of the next), and the frame last shown. */
  private at = 0;
  private frame = -1;
  /** Current normalized slow-motion intensity (0 = normal speed, 1 = peak slow-mo). */
  private slowAmount_ = 0;
  /** Stands in for the player in the replay's effects and sound: no unit, on the side the replay is seen from, where the camera is. */
  private readonly nobody: Unit;
  private readonly ctx: SoundContext;
  /** The camera's place and the way it looks, eased. */
  private readonly shoulder = new Shoulder();
  /** Seconds the replay has been on screen. */
  shownFor = 0;
  onEnd: (() => void) | null = null;

  constructor(private readonly host: TheatreHost) {
    this.group.name = 'replay';
    this.director = new SoundDirector(host.audio);
    this.nobody = nobody();
    this.ctx = { sim: null as unknown as WorldView, me: this.nobody };
  }

  get state(): TheatreState {
    return this.state_;
  }

  /** True while a replay holds the screen. */
  get playing(): boolean {
    return this.state_ === 'playing';
  }

  /** Current replay kind, or null when idle. */
  get kind(): 'defeat' | 'highlight' | null {
    return this.showing?.kind ?? null;
  }

  /** Current slow-motion intensity, 0 (normal speed) to 1 (peak slow-mo). Consumed by camera FOV, vignette, and M4 audio filter. */
  get slowAmount(): number {
    return this.state_ === 'playing' ? this.slowAmount_ : 0;
  }

  /** Dynamic vertical FOV in degrees, punching inward smoothly during decisive slow-mo moments. */
  get fov(): number {
    return theatreFov(this.slowAmount);
  }

  /** How far through the clip the picture is, 0 to 1. */
  get progress(): number {
    const s = this.showing;
    if (!s) return 0;
    return Math.max(0, Math.min(1, (this.at - s.clip.first) / Math.max(1, s.clip.last - s.clip.first)));
  }

  /** The camera, as the replay places it. */
  get cameraAt(): THREE.Vector3 {
    return this.shoulder.eye;
  }

  get cameraYaw(): number {
    return this.shoulder.yaw;
  }

  /**
   * Gets a stretch ready to show: its bodies are made and dressed while it waits. It starts with `start`, once
   * they are ready.
   */
  load(showing: Showing): Promise<void> {
    this.stop(false);
    this.showing = showing;
    this.state_ = 'loading';
    const effects = this.effects();
    effects.fx.setFlamePoints(this.host.flamePoints());
    const reel = new Reel(showing.clip, showing.map, showing.collision, showing.follow);
    this.reel = reel;
    this.ctx.sim = reel.world;
    this.nobody.team = showing.team;
    // Every hero in the clip gets a body, the player's own included: no one is behind these eyes.
    const seats: Seat[] = [];
    for (const [id, who] of showing.clip.who) {
      const unit = reel.unit(id);
      if (!unit?.hero) continue;
      seats.push({ ...emptyTally(), index: who.seat, team: who.team, hero: who.hero, body: who.body, name: who.name, unit, bot: null });
    }
    const me: Seat = { ...emptyTally(), index: -1, team: showing.team, hero: 'warrior', body: 'male', name: '', unit: this.nobody, bot: null };
    const sitting = { seats, me } as Pick<Sitting, 'seats' | 'me'>;
    this.actors = new Actors(this.group, sitting, false);
    const ready = this.actors.ready;
    return ready.then(() => undefined);
  }

  /** Puts the loaded stretch on screen. */
  start(): void {
    const s = this.showing, reel = this.reel;
    if (!s || !reel || this.state_ !== 'loading') return;
    this.state_ = 'playing';
    this.host.scene.add(this.group);
    this.at = s.clip.first;
    this.frame = -1;
    this.slowAmount_ = 0;
    this.shoulder.fresh = true;
    this.shownFor = 0;
    reel.show(0);
    // What was already going as the stretch begins: told to the effects and the bodies, not heard.
    for (const ev of s.clip.before) this.tell(ev, false);
    this.frame = 0;
    for (const ev of s.clip.eventsOf(0)) this.tell(ev, true);
  }

  /** Takes the replay off the screen. `told` says whether whoever is waiting for its end is told. */
  stop(told = true): void {
    const was = this.state_ !== 'idle';
    this.state_ = 'idle';
    this.slowAmount_ = 0;
    this.group.removeFromParent();
    this.actors?.dispose();
    this.actors = null;
    this.kit?.reset();
    this.fx?.reset();
    this.director.reset();
    this.reel = null;
    this.showing = null;
    const end = this.onEnd;
    this.onEnd = null;
    if (was && told) end?.();
  }

  /** The replay's own effects, made the first time they are needed and kept for the next. */
  private effects(): { fx: Effects; kit: KitFx } {
    if (!this.fx || !this.kit) {
      const fx = new Effects(this.group, this.host.flamePoints(), this.host.ground, this.host.liveFx);
      const kit = new KitFx(fx, {
        muzzle: (unit, out) => this.actors?.muzzle(unit, out) ?? false,
        me: () => this.nobody,
        bodyOf: (unit) => this.actors?.bodyOf(unit),
      });
      fx.prewarm();
      kit.prewarm();
      this.fx = fx;
      this.kit = kit;
    }
    return { fx: this.fx, kit: this.kit };
  }

  private tell(ev: SimEvent, heard: boolean): void {
    const reel = this.reel;
    if (!reel) return;
    this.kit?.handle(ev, reel.world);
    this.actors?.handle(ev);
    if (heard) this.director.handle(ev, this.ctx);
  }

  /**
   * Runs the replay on by `dt` seconds of real time and draws it, and puts the camera where it looks from.
   * Returns false once it has ended.
   */
  update(dt: number, time: number, camera: THREE.PerspectiveCamera, viewportHeight: number): boolean {
    const s = this.showing, reel = this.reel, fx = this.fx, kit = this.kit, actors = this.actors;
    if (this.state_ !== 'playing' || !s || !reel || !fx || !kit || !actors) return false;
    this.shownFor += dt;
    // Highlight POTG holds frame 0 behind the dramatic 1.4s "MOMENT OF THE MATCH" splash card; defeats start immediately.
    const inSplash = s.kind === 'highlight' && this.shownFor < HIGHLIGHT_SPLASH;
    const speed = inSplash ? 0 : pace(this.at - s.focus);
    this.slowAmount_ = inSplash ? 0 : slowFactor(speed);
    if (!inSplash) {
      this.at += dt * TICK_RATE * speed;
      if (this.at >= s.clip.last + 1) {
        this.stop();
        return false;
      }
    }
    // Each tick passed is shown in turn, with what happened in it.
    const whole = Math.floor(this.at);
    const target = s.clip.frameAt(whole, this.frame);
    while (this.frame < target) {
      this.frame++;
      reel.show(this.frame);
      this.director.tick(this.ctx);
      for (const ev of s.clip.eventsOf(this.frame)) this.tell(ev, true);
    }
    const alpha = Math.max(0, Math.min(1, this.at - s.clip.frames.ticks[this.frame]!));
    const world = reel.world;
    const worldDt = dt * speed;

    this.place(camera, dt, alpha);
    const eye = this.shoulder.eye;
    this.nobody.pos.x = eye.x;
    this.nobody.pos.y = eye.y;
    this.nobody.pos.z = eye.z;

    actors.update(world, alpha, worldDt, time, camera.position);
    fx.setViewport(viewportHeight, camera.fov);
    kit.update(world, alpha, worldDt, time);
    fx.update(world, alpha, worldDt, time);
    const objective = reel.objective(this.frame);
    if (objective) this.host.objective(objective, worldDt, time);
    this.host.draughts(world, time);
    this.director.frame(this.ctx, dt, false);
    return true;
  }

  /** Puts the camera over the shoulder of the hero followed, looking where they look. */
  private place(camera: THREE.PerspectiveCamera, dt: number, alpha: number): void {
    const s = this.showing!, reel = this.reel!, shoulder = this.shoulder;
    const u = reel.unit(s.follow);
    if (u) shoulder.follow(u, s.collision, alpha, dt);
    // Around the moment that matters, the camera turns toward whoever is brought down, and stays on them as they fall.
    const victim = s.victim !== null ? reel.unit(s.victim) : undefined;
    if (victim) {
      const toward = THEATRE.toVictim * smooth((this.at - (s.focus - 0.45 * TICK_RATE)) / (0.35 * TICK_RATE));
      if (toward > 0) {
        const vx = victim.prevPos.x + (victim.pos.x - victim.prevPos.x) * alpha;
        const vy = victim.prevPos.y + (victim.pos.y - victim.prevPos.y) * alpha + victim.height * 0.5;
        const vz = victim.prevPos.z + (victim.pos.z - victim.prevPos.z) * alpha;
        shoulder.look.lerp(v1.set(vx, vy, vz), toward);
      }
    }
    shoulder.aim(camera);
  }
}

/** Methods that end a sound already going, which are let through even while the gate is shut. */
const ENDING = new Set<string | symbol>(['wantVoice', 'wantCalls', 'chargeStop', 'targetCancel']);

/**
 * The game's sound, as heard through a gate (the match's own sound is held back while a replay plays): while
 * `open()` is false nothing new is heard, though a sound already
 * going may still be ended, and a charge being kept up is let go. Each method is wrapped once, so a call costs
 * nothing more than the test.
 */
export const gateAudio = (audio: DirectorAudio, open: () => boolean): DirectorAudio => {
  const wrapped = new Map<string | symbol, unknown>();
  return new Proxy(audio, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key);
      if (typeof value !== 'function') return value;
      let gated = wrapped.get(key);
      if (!gated) {
        const fn = value as (...args: unknown[]) => unknown;
        gated = ENDING.has(key)
          ? fn.bind(target)
          : key === 'chargeSet'
            ? (...args: unknown[]) => (open() ? fn.apply(target, args) : target.chargeStop())
            : // A replay is never heard dazed, and a daze is never left on behind one.
              key === 'daze'
              ? (...args: unknown[]) => (open() ? fn.apply(target, args) : target.daze(false))
              : (...args: unknown[]) => (open() ? fn.apply(target, args) : undefined);
        wrapped.set(key, gated);
      }
      return gated;
    },
  });
};
