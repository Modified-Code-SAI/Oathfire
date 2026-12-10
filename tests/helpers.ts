// A small bench for testing the rules with several heroes at once.

import { type Body, type Build, type HeroId, TICK_RATE } from '../src/sim/data';
import type { MapDef } from '../src/sim/map';
import { MapCollision } from '../src/sim/physics';
import { Sim } from '../src/sim/sim';
import type { InputCmd, SimEvent, Unit } from '../src/sim/types';
import { type V3, v3 } from '../src/sim/vec';
import { ARENA } from './arena';

export type Cmd = Partial<InputCmd>;
type EventOf<T extends SimEvent['type']> = Extract<SimEvent, { type: T }>;

export class Match {
  readonly sim: Sim;
  /** Everything that has happened since the last `clear`. */
  events: SimEvent[] = [];
  private readonly views = new Map<number, { yaw: number; pitch: number }>();
  private readonly held = new Map<number, Cmd>();

  constructor(map: MapDef = ARENA, practice = false, duel = false, pairs = false) {
    this.sim = new Sim(new MapCollision(map), map, { practice, duel, pairs });
  }

  /**
   * Adds a hero standing at (x, z), facing north for team 0 and south for team 1 unless told otherwise.
   * `build` picks a form for any button, by its place in the hero's list (0 is the standard one).
   */
  add(heroId: HeroId, team: number, x: number, z: number, body?: Body, build?: Partial<Build>): Unit {
    const u = this.sim.addHero(heroId, team, 0, { ...(body ? { body } : {}), ...(build ? { build } : {}) });
    this.views.set(u.id, { yaw: u.yaw, pitch: 0 });
    this.place(u, x, z);
    return u;
  }

  /** Stands a unit at (x, z), with its feet at height y. */
  place(u: Unit, x: number, z: number, y = 0.02): void {
    u.pos = v3(x, y, z);
    u.prevPos = v3(x, y, z);
    u.vel = v3();
    u.grounded = false;
  }

  /** Lets everyone settle onto the ground, then forgets the events so far. */
  ready(): this {
    this.run(0.3);
    this.clear();
    return this;
  }

  clear(): void {
    this.events = [];
    this.sim.events = [];
  }

  /** Collects events from rules called directly by a test, between ticks. */
  flush(): this {
    this.events.push(...this.sim.events);
    this.sim.events = [];
    return this;
  }

  /** Points a hero's view at a place or at the middle of a unit. */
  look(u: Unit, target: V3 | Unit): void {
    const to = 'pos' in target ? this.sim.center(target) : target;
    const eye = this.sim.eye(u);
    const dx = to.x - eye.x, dy = to.y - eye.y, dz = to.z - eye.z;
    this.views.set(u.id, { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) });
  }

  face(u: Unit, yaw: number, pitch = 0): void {
    this.views.set(u.id, { yaw, pitch });
  }

  /** Keeps these keys down for a hero until `release`. */
  hold(u: Unit, cmd: Cmd): void {
    this.held.set(u.id, cmd);
  }

  release(u: Unit): void {
    this.held.delete(u.id);
  }

  /** Runs whole ticks. `extra` adds input for those ticks only, on top of anything held. */
  ticks(n: number, extra: readonly (readonly [Unit, Cmd])[] = []): void {
    for (let i = 0; i < n; i++) {
      const inputs = new Map<number, InputCmd>();
      for (const u of this.sim.units) {
        if (!u.hero) continue;
        const view = this.views.get(u.id) ?? { yaw: u.yaw, pitch: 0 };
        inputs.set(u.id, { moveX: 0, moveZ: 0, buttons: 0, ...view, ...this.held.get(u.id) });
      }
      for (const [u, cmd] of extra) {
        const base = inputs.get(u.id)!;
        inputs.set(u.id, { ...base, ...cmd, buttons: (base.buttons | (cmd.buttons ?? 0)) });
      }
      this.sim.step(inputs);
      this.events.push(...this.sim.events);
      this.sim.events = [];
    }
  }

  /** Runs `seconds` of game time. */
  run(seconds: number, extra: readonly (readonly [Unit, Cmd])[] = []): void {
    this.ticks(Math.round(seconds * TICK_RATE), extra);
  }

  /** Presses buttons for one tick, then lets go. */
  tap(u: Unit, buttons: number, cmd: Cmd = {}): void {
    this.ticks(1, [[u, { ...cmd, buttons }]]);
  }

  of<T extends SimEvent['type']>(type: T): EventOf<T>[] {
    return this.events.filter((e): e is EventOf<T> => e.type === type);
  }

  count(type: SimEvent['type']): number {
    return this.of(type).length;
  }

  /** Total damage a unit has taken, shield included. `ability` narrows it to one source. */
  damageTo(u: Unit, ability?: string): number {
    return this.of('damage').reduce((sum, e) => (e.target === u.id && (!ability || e.ability === ability) ? sum + e.amount : sum), 0);
  }

  healingTo(u: Unit, ability?: string): number {
    return this.of('heal').reduce((sum, e) => (e.target === u.id && (!ability || e.ability === ability) ? sum + e.amount : sum), 0);
  }

  /** Living summons of one kind. */
  summons(kind: string): Unit[] {
    return this.sim.units.filter((u) => u.summon?.kind === kind && u.alive);
  }

  /** Level speed of a unit. */
  speed(u: Unit): number {
    return Math.hypot(u.vel.x, u.vel.z);
  }

  /** Fills a hero's ultimate. */
  charge(u: Unit): void {
    u.hero!.ult = 100;
  }
}

export const seconds = (s: number): number => Math.round(s * TICK_RATE);
