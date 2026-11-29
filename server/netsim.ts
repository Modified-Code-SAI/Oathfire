// The rules world as the match server runs it. It adds two things on top of
// the shared rules, without changing them:
//
// 1. Fair hits over a slow connection. A player always sees other players a
//    moment in the past. So while one player's actions are being judged, every
//    other unit is put back to where that player saw it. Aim at what is on your
//    screen and you hit it, whatever your ping.
//
// 2. Who caused what. Each event is tagged with the unit whose action produced
//    it, so a player's game can tell "my own cast, which I already showed"
//    from "something that happened to me".

import type { HeroLogic } from '../src/sim/heroes';
import type { OutgoingEvent } from '../src/sim/net/snapshot';
import { Sim } from '../src/sim/sim';
import type { InputCmd, Projectile, SimEvent, Unit } from '../src/sim/types';
import type { V3 } from '../src/sim/vec';
import { PoseHistory } from './history';

/** Tells the server which tick each player was looking at. */
export interface ViewTimes {
  /** The tick `unit`'s player had on screen, or null for a bot or an empty seat. */
  viewTick(unit: Unit): number | null;
}

interface Swap {
  unit: Unit;
  real: V3;
  seen: V3;
  x: number;
  y: number;
  z: number;
}

const FAR_BELOW = -1e6;

export class ServerSim extends Sim {
  readonly history = new PoseHistory();
  /** Set by the match. Null turns lag compensation off. */
  views: ViewTimes | null = null;
  /** The furthest back a player's view is honoured, in ticks. 12 is 200 ms. */
  maxRewindTicks = 12;

  private causes: (number | undefined)[] = [];
  private depth = 0;
  private readonly wrapped = new Map<string, HeroLogic>();
  private readonly swaps: Swap[] = [];
  private readonly probe = { x: 0, y: 0, z: 0 };

  override step(inputs: ReadonlyMap<number, InputCmd>): void {
    super.step(inputs);
    this.history.record(this.tick, this.units);
  }

  /** The events of the last step with their causes. Clears them from the world. */
  takeEvents(): OutgoingEvent[] {
    const out: OutgoingEvent[] = [];
    const events = this.events;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i] as SimEvent & { unit?: unknown };
      const cause = this.causes[i] ?? (typeof ev.unit === 'number' ? ev.unit : 0);
      out.push({ cause, back: 0, ev });
    }
    this.events = [];
    this.causes = [];
    return out;
  }

  // ------------------------------------------------------- hero rule wrapping

  /**
   * Hands out each hero's rules wrapped so that, while they run for one unit,
   * the rest of the world is shown as that unit's player saw it.
   */
  override logicFor(heroId: string): HeroLogic {
    let logic = this.wrapped.get(heroId);
    if (!logic) {
      logic = this.wrap(super.logicFor(heroId));
      this.wrapped.set(heroId, logic);
    }
    return logic;
  }

  private wrap(logic: HeroLogic): HeroLogic {
    const out = Object.create(logic) as Record<string, unknown>;
    const source = logic as unknown as Record<string, unknown>;
    for (const key of Object.keys(source)) {
      const fn = source[key];
      if (typeof fn !== 'function') continue;
      out[key] = (...args: unknown[]): unknown => {
        // Only calls that are handed the world can test or cause anything.
        if (args[0] !== this || this.depth > 0) return fn.apply(logic, args);
        const actor = this.actorOf(args);
        if (!actor) return fn.apply(logic, args);
        const firstEvent = this.events.length;
        this.begin(actor);
        try {
          return fn.apply(logic, args);
        } finally {
          this.end();
          for (let i = firstEvent; i < this.events.length; i++) this.causes[i] ??= actor.id;
        }
      };
    }
    return out as unknown as HeroLogic;
  }

  /** The unit a hero-rules call is acting for: the unit passed in, or the owner of the thing passed in. */
  private actorOf(args: readonly unknown[]): Unit | undefined {
    for (let i = 1; i < args.length; i++) {
      const a = args[i] as { id?: unknown; owner?: unknown } | null;
      if (a === null || typeof a !== 'object') continue;
      if (typeof a.owner === 'number') return this.unit(a.owner);
      if (typeof a.id === 'number' && this.unit(a.id) === (a as unknown)) return a as unknown as Unit;
    }
    return undefined;
  }

  // ------------------------------------------------------- lag compensation

  /** The tick to wind the world back to for `actor`, or -1 for "as it is now". */
  private rewindTick(actor: Unit): number {
    const view = this.views?.viewTick(actor);
    if (view === null || view === undefined || !Number.isFinite(view)) return -1;
    const newest = this.tick - 1;
    if (view >= newest) return -1;
    return Math.max(view, newest - this.maxRewindTicks);
  }

  private begin(actor: Unit): void {
    this.depth++;
    const tick = this.rewindTick(actor);
    if (tick < 0) return;
    for (const u of this.units) {
      if (u === actor || !u.alive) continue;
      const found = this.history.sample(u.id, tick, this.probe);
      if (found === 'unknown') continue;
      const seen =
        found === 'gone'
          ? { x: u.pos.x, y: FAR_BELOW, z: u.pos.z }
          : { x: this.probe.x, y: this.probe.y, z: this.probe.z };
      this.swaps.push({ unit: u, real: u.pos, seen, x: seen.x, y: seen.y, z: seen.z });
      u.pos = seen;
    }
  }

  private end(): void {
    this.depth--;
    if (this.depth > 0) return;
    for (const s of this.swaps) {
      const u = s.unit;
      if (u.pos === s.seen) {
        // A push or pull moved the unit where it stood: carry that move over.
        s.real.x += s.seen.x - s.x;
        s.real.y += s.seen.y - s.y;
        s.real.z += s.seen.z - s.z;
        u.pos = s.real;
      }
      // Otherwise the rules placed the unit somewhere new outright; leave it there.
    }
    this.swaps.length = 0;
  }

  /**
   * A projectile in flight is tested against where its owner saw each unit.
   * The rules call this for every projectile and unit, passing the
   * projectile's own position and direction, which is how it is recognised.
   */
  override rayUnit(origin: V3, dir: V3, u: Unit, pad: number): number {
    if (this.depth === 0 && this.views) {
      const p = this.projectileAt(origin, dir);
      const owner = p ? this.unit(p.owner) : undefined;
      if (owner && owner !== u) {
        const tick = this.rewindTick(owner);
        if (tick >= 0) {
          const found = this.history.sample(u.id, tick, this.probe);
          if (found === 'gone') return -1;
          if (found === 'seen') {
            const real = u.pos;
            u.pos = this.probe;
            try {
              return super.rayUnit(origin, dir, u, pad);
            } finally {
              u.pos = real;
            }
          }
        }
      }
    }
    return super.rayUnit(origin, dir, u, pad);
  }

  private projectileAt(origin: V3, dir: V3): Projectile | undefined {
    for (const p of this.projectiles) {
      if (p.pos === origin) return p;
    }
    for (const p of this.projectiles) {
      const a = p.pos, d = p.dir;
      if (a.x === origin.x && a.y === origin.y && a.z === origin.z && d.x === dir.x && d.y === dir.y && d.z === dir.z) {
        return p;
      }
    }
    return undefined;
  }
}
