// Shows a clip again: the bodies, the effects and the sound of a stretch of play already gone, seen over the
// shoulder of the hero it is about.
//
// A replay has its own bodies (`Actors`), its own effects (`KitFx` over an `Effects`) and its own sound
// director, all reading the clip's world, in a group of their own. The match itself goes on being drawn as
// always underneath, put out of sight, so that nothing of it has to be caught up when the replay ends. The
// group leaves the scene when nothing is being shown, so outside a replay none of this costs a thing.

import * as THREE from 'three';
import { BODY, TICK_RATE } from '../../sim/data';
import type { ObjectiveView } from '../../sim/modes';
import type { MapCollision } from '../../sim/physics';
import { emptyTally } from '../../sim/tally';
import type { SimEvent, Unit } from '../../sim/types';
import { aimDir } from '../../sim/vec';
import type { MapDef } from '../../sim/map';
import type { DirectorAudio, SoundContext } from '../audio/director';
import { SoundDirector } from '../audio/director';
import type { Seat, Sitting } from '../match/session';
import { Actors } from '../render/actors';
import { Effects, type Ground } from '../render/fx';
import { KitFx } from '../render/kitFx';
import type { WorldView } from '../world';
import { type Clip, Reel, nobody } from './tape';

export const THEATRE = {
  /** The camera behind the hero it follows: how far back, how far up and how far to the right, in metres. */
  back: 3.1,
  up: 0.5,
  right: 0.7,
  /** The nearest the camera comes to the hero when a wall is behind them. */
  nearest: 0.55,
  /** The least room the camera keeps from a wall at its side, so that no wall fills half the picture. */
  clear: 0.7,
  /** Vertical field of view in degrees. */
  fov: 58,
  /** How quickly the camera follows the hero's eyes (per second). */
  follow: 9,
  turn: 10,
  /** Around the moment that matters the picture slows to this share of its speed, for this many seconds before and after. */
  slow: 0.4,
  slowBefore: 0.32,
  slowAfter: 0.3,
  /** How far, at most, the camera turns from where the hero looks toward the one they bring down. */
  toVictim: 0.65,
  /** How much farther back and higher the camera rides behind a hero in the bear's great shape. */
  bear: 1.6,
} as const;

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

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
const DOWN = { x: 0, y: -1, z: 0 };
const side = { x: 0, y: 0, z: 0 };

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
  /** Stands in for the player in the replay's effects and sound: no unit, on the side the replay is seen from, where the camera is. */
  private readonly nobody: Unit;
  private readonly ctx: SoundContext;
  /** The camera's place and the way it looks, eased. */
  private readonly eye = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;
  private fresh = true;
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

  get kind(): Showing['kind'] | null {
    return this.showing?.kind ?? null;
  }

  /** How far through the clip the picture is, 0 to 1. */
  get progress(): number {
    const s = this.showing;
    if (!s) return 0;
    return Math.max(0, Math.min(1, (this.at - s.clip.first) / Math.max(1, s.clip.last - s.clip.first)));
  }

  /** The camera, as the replay places it. */
  get cameraAt(): THREE.Vector3 {
    return this.eye;
  }

  get cameraYaw(): number {
    return this.yaw;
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
    this.fresh = true;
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
    const speed = pace(this.at - s.focus);
    this.at += dt * TICK_RATE * speed;
    if (this.at >= s.clip.last + 1) {
      this.stop();
      return false;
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
    this.nobody.pos.x = this.eye.x;
    this.nobody.pos.y = this.eye.y;
    this.nobody.pos.z = this.eye.z;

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
    const s = this.showing!, reel = this.reel!;
    const u = reel.unit(s.follow);
    if (u) {
      const x = u.prevPos.x + (u.pos.x - u.prevPos.x) * alpha;
      const y = u.prevPos.y + (u.pos.y - u.prevPos.y) * alpha;
      const z = u.prevPos.z + (u.pos.z - u.prevPos.z) * alpha;
      const head = u.hero ? BODY.eyeHeight : u.height * 0.85;
      // Down, the camera stays where it was: it does not sink into the ground with the body.
      if (u.alive || this.fresh) {
        const ease = this.fresh ? 1 : 1 - Math.exp(-dt * THEATRE.turn);
        this.yaw += turnGap(this.yaw, u.yaw) * ease;
        this.pitch += (Math.max(-0.9, Math.min(0.9, u.pitch)) - this.pitch) * ease;
        const ahead = aimDir(this.yaw, this.pitch);
        const size = u.hero?.stance === 'bear' ? THEATRE.bear : 1;
        // Rising a little as the hero looks down, so the ground does not fill the picture.
        const lift = THEATRE.up * size + Math.max(0, -this.pitch) * 0.6;
        const origin = v1.set(x, y + head, z);
        // Over the right shoulder, or nearer the middle where a wall stands close at that side.
        side.x = Math.cos(this.yaw);
        side.z = -Math.sin(this.yaw);
        let right = THEATRE.right * size;
        const atSide = s.collision.raycast(origin, side, right + THEATRE.clear);
        if (atSide) right = Math.max(0, atSide.distance - THEATRE.clear);
        const shoulder = v4.set(origin.x + side.x * right, origin.y, origin.z + side.z * right);
        const want = v2.set(shoulder.x - ahead.x * THEATRE.back * size, shoulder.y - ahead.y * THEATRE.back * size + lift, shoulder.z - ahead.z * THEATRE.back * size);
        // A wall or a slope behind the hero brings the camera in, short of it.
        const way = v3.copy(want).sub(shoulder);
        const reach = way.length();
        way.divideScalar(Math.max(1e-6, reach));
        const hit = s.collision.raycast(shoulder, way, reach + 0.3);
        if (hit) want.copy(shoulder).addScaledVector(way, Math.max(THEATRE.nearest, hit.distance - 0.3));
        // And a wall right beside the camera pushes it off, so that the wall does not fill half the picture.
        for (let sign = 1; sign >= -1; sign -= 2) {
          side.x = Math.cos(this.yaw) * sign;
          side.z = -Math.sin(this.yaw) * sign;
          const near = s.collision.raycast(want, side, THEATRE.clear);
          if (near) want.addScaledVector(v3.set(side.x, 0, side.z), near.distance - THEATRE.clear);
        }
        // And never below the ground it stands over.
        const ground = s.collision.raycast({ x: want.x, y: want.y + 2, z: want.z }, DOWN, 4);
        if (ground) want.y = Math.max(want.y, want.y + 2 - ground.distance + 0.35);
        if (this.fresh) this.eye.copy(want);
        else this.eye.lerp(want, 1 - Math.exp(-dt * THEATRE.follow));
        this.look.set(origin.x + ahead.x * 30, origin.y + ahead.y * 30, origin.z + ahead.z * 30);
      }
    }
    // Around the moment that matters, the camera turns toward whoever is brought down, and stays on them as they fall.
    const victim = s.victim !== null ? reel.unit(s.victim) : undefined;
    if (victim) {
      const toward = THEATRE.toVictim * smooth((this.at - (s.focus - 0.45 * TICK_RATE)) / (0.35 * TICK_RATE));
      if (toward > 0) {
        const vx = victim.prevPos.x + (victim.pos.x - victim.prevPos.x) * alpha;
        const vy = victim.prevPos.y + (victim.pos.y - victim.prevPos.y) * alpha + victim.height * 0.5;
        const vz = victim.prevPos.z + (victim.pos.z - victim.prevPos.z) * alpha;
        this.look.lerp(v1.set(vx, vy, vz), toward);
      }
    }
    this.fresh = false;
    camera.position.copy(this.eye);
    camera.lookAt(this.look);
    camera.updateMatrixWorld();
  }
}

/** How far to turn from one heading to another, the short way round. */
const turnGap = (from: number, to: number): number => {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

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
            : (...args: unknown[]) => (open() ? fn.apply(target, args) : undefined);
        wrapped.set(key, gated);
      }
      return gated;
    },
  });
};
