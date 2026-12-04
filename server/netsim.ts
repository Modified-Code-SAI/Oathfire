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
//
// 3. Ids a player's game can guess. Whatever a hero's rules make (a bolt, a
//    shield, a zone, a summoned unit) is numbered from that hero's own range,
//    in order. A player's game runs the same rules for its own hero, so it
//    arrives at the same ids, and its guesses can be matched to the real things.

import type { HeroLogic } from '../src/sim/heroes';
import { OWN_ID_SPAN, nextIdOf, ownIdBase, setNextId } from '../src/sim/net/internals';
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
  /**
   * The furthest back a player's view is honoured, in ticks. 18 is 300 ms. A player's view is a round trip
   * and about a twentieth of a second more behind the server, so this is fair up to a round trip of about
   * 170 ms; past that, they must lead a moving target a little. (At 200 ms it was fair only to about 100 ms,
   * and a player on 120 ms saw half their close-range shots land that the server then counted as misses.)
   */
  maxRewindTicks = 18;

  private causes: (number | undefined)[] = [];
  private depth = 0;
  /** How far each hero has counted through its own range of ids, by the hero's unit id. */
  private readonly ownCount = new Map<number, number>();
  /** While a hero's rules run: that hero's unit id, and the match's own counter to go back to. */
  private idsFor = 0;
  private idsSaved = 0;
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
      const cause = this.causes[i] ?? (typeof ev.unit === 'number' ? ev.unit : this.makerOf(ev));
      out.push({ cause, back: 0, ev });
    }
    this.events = [];
    this.causes = [];
    return out;
  }

  /**
   * For an event nobody's rules were running for (a wall of light timing out,
   * say): the hero who made the thing it names, found from the thing's id. 0 if
   * it names nothing a hero made.
   */
  private makerOf(ev: object): number {
    const bag = ev as Record<string, unknown>;
    for (const key in bag) {
      const v = bag[key];
      if (typeof v !== 'number' || v < OWN_ID_SPAN || !Number.isInteger(v)) continue;
      const hero = Math.floor(v / OWN_ID_SPAN);
      if (this.unit(hero)?.hero) return hero;
    }
    return 0;
  }

  /** How many ids the hero with unit id `hero` has used from its own range. A player's game is told this each tick. */
  ownIds(hero: number): number {
    return this.ownCount.get(hero) ?? 0;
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
        // Ground laid on the map takes everyone where they really stand when it pulses. It is not aimed at
        // anyone, so there is no one's view to honour; and a hero who steps onto it is caught the moment they
        // do, as their own game shows them. Judged by where its owner saw them, a hero was slowed or burned a
        // moment after stepping on and again after stepping off, and their game, which cannot know what the
        // owner saw, pulled them back each time.
        this.begin(actor, key !== 'onZonePulse');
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

  private begin(actor: Unit, rewind = true): void {
    this.depth++;
    // Whatever these rules make is numbered from the range of the hero behind them.
    const hero = actor.summon ? this.unit(actor.summon.owner) : actor;
    if (hero?.hero) {
      this.idsFor = hero.id;
      this.idsSaved = nextIdOf(this);
      setNextId(this, ownIdBase(hero.id) + this.ownIds(hero.id));
    }
    const tick = rewind ? this.rewindTick(actor) : -1;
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
    if (this.idsFor !== 0) {
      this.ownCount.set(this.idsFor, (nextIdOf(this) - ownIdBase(this.idsFor)) % OWN_ID_SPAN);
      setNextId(this, this.idsSaved);
      this.idsFor = 0;
    }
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
   * A hero bumps into others where their player saw them. Their own game only has that picture to go by,
   * so it then agrees with the server about where the bump leaves them, and they are never pulled back
   * from a body that was not on their screen, nor stopped by one that was not there.
   */
  protected override bodyAt(mover: Unit, other: Unit, out: V3): boolean {
    const tick = this.rewindTick(mover);
    if (tick >= 0) {
      const found = this.history.sample(other.id, tick, out);
      if (found === 'seen') return true;
      if (found === 'gone') return false;
      // A totem planted since the moment the mover's player saw: not on their screen yet, so not in their way.
      if (other.summon && this.history.remembers(tick)) return false;
    }
    return super.bodyAt(mover, other, out);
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
