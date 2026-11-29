// Running the player's own hero ahead of the match server.
//
// Waiting for the server before moving would make every key press feel late.
// So the player's game runs the very same rules for their own hero the moment
// a key goes down, and tells the server what it pressed. The server runs the
// same input a little later and sends back the result. Nearly always the two
// agree and nothing needs doing. When they differ (the player was frozen by an
// enemy, say) the game goes back to the server's answer and re-runs the inputs
// the server has not seen yet, all inside one frame.
//
// Every input is made for one particular server tick, and the hero here is
// always on the tick its newest input is for. If an input reaches the server
// after its tick has been played, the server will have carried on with the
// player's previous input instead. This game is told, and re-runs that tick
// the same way, so the two never drift apart.

import type { MapDef } from '../../sim/map';
import { isServerDecided } from '../../sim/net/events';
import { PREDICTED_ID_BASE, setNextId } from '../../sim/net/internals';
import { KEPT_ON_RESTORE } from '../../sim/net/policy';
import { GAP_MAX } from '../../sim/net/protocol';
import {
  type Plain,
  captureCounters,
  cloneState,
  entityLists,
  restoreCounters,
  restoreState,
  statesEqual,
} from '../../sim/net/state';
import type { MapCollision } from '../../sim/physics';
import { Sim, type SimOptions } from '../../sim/sim';
import type { InputCmd, SimEvent, Unit } from '../../sim/types';

/** The rules world on a player's machine. Only the player's own hero is alive in it. */
export class LocalSim extends Sim {
  /** Everyone else, as stand-ins that can be hit but never act. */
  readonly others = new Map<number, Unit>();

  override unit(id: number): Unit | undefined {
    return super.unit(id) ?? this.others.get(id);
  }
}

interface Frame {
  /** The server tick this is the hero's state after. */
  tick: number;
  /** True if an input was sent for this tick and, as far as is known, used. False if the server is taken to have carried on without one. */
  real: boolean;
  /** The input sent for this tick, or the one the server is taken to have repeated. */
  cmd: InputCmd;
  /** The hero after this tick. */
  state: Plain;
  counters: Record<string, number | string | boolean>;
  /** The hero's own bolts and the like after this tick. */
  lists: Record<string, Plain[]>;
  /** How many events of each kind this tick produced when first run. */
  shown: Map<string, number>;
}

export interface Reconciled {
  /** The game had to go back to the server's answer. */
  rolledBack: boolean;
  /** How far the hero's position moved as a result, in metres. */
  moved: { x: number; y: number; z: number };
  /** Events that only came to light on the re-run and still need showing. */
  late: SimEvent[];
  /** An input of this player's reached the server too late to be used. */
  missed: boolean;
}

const NOTHING: Reconciled = { rolledBack: false, moved: { x: 0, y: 0, z: 0 }, late: [], missed: false };
/** Two results closer than this are the same. Covers the last digits of sin and cos differing between browsers. */
const TOLERANCE = 1e-9;
const HISTORY_MAX = 240;
/** Further behind than this many ticks, the hero is put straight where the server has it rather than run forward. */
const CATCH_UP_MAX = 40;
/** Never re-run more than this many ticks in one go. */
const REPLAY_MAX = 180;

export class Predictor {
  readonly sim: LocalSim;
  readonly me: Unit;
  /** The newest tick the server has answered for. */
  confirmed: number;

  private readonly frames = new Map<number, Frame>();
  private readonly inputs = new Map<number, InputCmd>();
  private readonly listNames = new Set<string>();
  /** The last input the server is known to have used. It repeats this one when nothing arrives in time. */
  private applied: InputCmd;
  /** Buttons from this player's inputs that arrived late, which the server adds to the next one it uses. */
  private owed = 0;
  /** The same two things, as they stand after the newest tick run here. */
  private liveLast: InputCmd;
  private liveOwed = 0;

  /** `server` is the hero exactly as the server sent it, as of `tick`. */
  constructor(collision: MapCollision, map: MapDef, options: SimOptions, server: Plain, tick: number) {
    this.sim = new LocalSim(collision, { ...map, dummies: [] }, options);
    const heroId = (server.hero as Plain | undefined)?.heroId;
    if (typeof heroId !== 'string' || typeof server.id !== 'number') throw new Error('The server did not describe this hero.');
    setNextId(this.sim, server.id);
    this.me = this.sim.addHero(heroId, typeof server.team === 'number' ? server.team : 0, 0);
    setNextId(this.sim, PREDICTED_ID_BASE);
    restoreState(this.me as unknown as Plain, server, KEPT_ON_RESTORE);
    this.me.prevPos = { ...this.me.pos };
    this.sim.tick = tick;
    this.confirmed = tick;
    this.applied = { moveX: 0, moveZ: 0, yaw: this.me.yaw, pitch: this.me.pitch, buttons: 0 };
    this.liveLast = this.applied;
    this.remember(false, this.applied, new Map());
  }

  /** The server tick the hero here is on. */
  get tick(): number {
    return this.sim.tick;
  }

  /** How many ticks the hero here is ahead of the server's newest answer. */
  get pending(): number {
    return this.sim.tick - this.confirmed;
  }

  /** Frees the hero's body from the collision world. */
  dispose(): void {
    if (this.me.hero) this.sim.collision.removeMover(this.me.hero.mover);
  }

  /** Makes the stand-ins for everyone else match what is on screen. */
  setOthers(units: Iterable<Unit>): void {
    const { sim } = this;
    const list = sim.units as Unit[];
    list.length = 0;
    list.push(this.me);
    sim.others.clear();
    for (const u of units) {
      sim.others.set(u.id, u);
      list.push(u);
    }
  }

  /** The lists of things this hero has made (its bolts in flight and so on). */
  ownLists(): { name: string; list: { id: number }[] }[] {
    return entityLists(this.sim, this.listNames).filter((l) => l.name !== 'units');
  }

  private remember(real: boolean, cmd: InputCmd, shown: Map<string, number>): void {
    const lists: Record<string, Plain[]> = {};
    for (const { name, list } of this.ownLists()) lists[name] = list.map((e) => cloneState(e as unknown as Plain));
    const tick = this.sim.tick;
    this.frames.set(tick, {
      tick,
      real,
      cmd,
      state: cloneState(this.me as unknown as Plain),
      counters: captureCounters(this.sim),
      lists,
      shown,
    });
    this.frames.delete(tick - HISTORY_MAX);
  }

  /** Runs one input now, for the next tick. Returns what it caused that should be shown at once. */
  step(cmd: InputCmd): SimEvent[] {
    const used = this.liveOwed !== 0 ? { ...cmd, buttons: cmd.buttons | this.liveOwed } : cmd;
    this.liveOwed = 0;
    this.liveLast = cmd;
    return this.first(true, cmd, used);
  }

  /**
   * Moves on `ticks` ticks without sending anything for them, the way the
   * server will when no input reaches it: by repeating the last one. Used when
   * this game has fallen behind, after a stutter say.
   */
  skip(ticks: number): SimEvent[] {
    const out: SimEvent[] = [];
    if (ticks > CATCH_UP_MAX) {
      // Too far to run through. Jump, and let the server's next answer say where the hero is.
      this.frames.clear();
      this.clearLists();
      this.sim.tick += ticks - 1;
      ticks = 1;
    }
    for (let i = 0; i < ticks; i++) for (const ev of this.first(false, this.liveLast, this.liveLast)) out.push(ev);
    return out;
  }

  private first(real: boolean, cmd: InputCmd, used: InputCmd): SimEvent[] {
    const events = this.run(used);
    const shown = new Map<string, number>();
    const out: SimEvent[] = [];
    for (const ev of events) {
      shown.set(ev.type, (shown.get(ev.type) ?? 0) + 1);
      if (!isServerDecided(ev.type)) out.push(ev);
    }
    this.remember(real, cmd, shown);
    return out;
  }

  private run(cmd: InputCmd): SimEvent[] {
    this.inputs.clear();
    this.inputs.set(this.me.id, cmd);
    this.sim.step(this.inputs);
    const events = this.sim.events;
    this.sim.events = [];
    return events;
  }

  /**
   * Checks the server's answer for `tick` against what was predicted, and puts
   * things right if they differ. `gap` is how many ticks ago the server last
   * had an input of this player's to use (0 means the one for `tick` itself).
   */
  reconcile(server: Plain, tick: number, gap: number): Reconciled {
    const me = this.me as unknown as Plain;
    const late: SimEvent[] = [];

    if (tick > this.sim.tick) {
      // The server is ahead of this game (it froze for a moment, say). Carry on
      // to the server's tick the way the server did, then compare as usual.
      for (const ev of this.skip(tick - this.sim.tick)) late.push(ev);
    }
    const newest = this.sim.tick;

    // What this answer says about which inputs were used.
    let missed = false;
    const usedAt = gap > GAP_MAX ? -1 : tick - gap;
    if (usedAt > this.confirmed) {
      // A newer input of this player's was used, which also settles any late buttons.
      const f = this.frames.get(usedAt);
      if (f?.real) this.applied = f.cmd;
      this.owed = 0;
    }
    for (let t = Math.max(this.confirmed, usedAt) + 1; t <= tick; t++) {
      // The server had nothing for this tick. If an input was sent for it, it arrived too late.
      const f = this.frames.get(t);
      if (f?.real) {
        f.real = false;
        this.owed |= f.cmd.buttons;
        missed = true;
      }
    }
    for (let t = this.confirmed; t < tick; t++) this.frames.delete(t);
    this.confirmed = tick;

    const frame = this.frames.get(tick);
    if (frame && !missed && statesEqual(frame.state, server, TOLERANCE, KEPT_ON_RESTORE)) {
      return late.length > 0 ? { ...NOTHING, late } : NOTHING;
    }

    const before = { ...this.me.pos };
    restoreState(me, server, KEPT_ON_RESTORE);
    if (frame) {
      restoreCounters(this.sim, frame.counters);
      this.restoreLists(frame.lists);
    }
    this.sim.tick = tick;
    this.remember(frame?.real ?? false, frame?.cmd ?? this.applied, frame?.shown ?? new Map());

    // Run again everything after `tick`, the way the server is expected to.
    let last = this.applied;
    let owed = this.owed;
    if (newest - tick > REPLAY_MAX) {
      // Hopelessly far ahead of the server's answers. Hold its word until they catch up.
      this.frames.clear();
      this.sim.tick = newest;
      this.remember(false, last, new Map());
    } else {
      for (let t = tick + 1; t <= newest; t++) {
        const f = this.frames.get(t);
        let used = last;
        if (f?.real) {
          used = owed !== 0 ? { ...f.cmd, buttons: f.cmd.buttons | owed } : f.cmd;
          owed = 0;
          last = f.cmd;
        }
        const shown = f?.shown ?? new Map<string, number>();
        const seen = new Map<string, number>();
        for (const ev of this.run(used)) {
          const n = (seen.get(ev.type) ?? 0) + 1;
          seen.set(ev.type, n);
          // Shown the first time round? Then it must not be shown again.
          if (n <= (shown.get(ev.type) ?? 0)) continue;
          shown.set(ev.type, n);
          if (!isServerDecided(ev.type)) late.push(ev);
        }
        this.remember(f?.real ?? false, f?.real ? f.cmd : last, shown);
      }
    }
    this.liveLast = last;
    this.liveOwed = owed;
    return { rolledBack: true, moved: this.movedFrom(before), late, missed };
  }

  private movedFrom(before: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
    return { x: this.me.pos.x - before.x, y: this.me.pos.y - before.y, z: this.me.pos.z - before.z };
  }

  private clearLists(): void {
    for (const { list } of this.ownLists()) list.length = 0;
  }

  /** Puts the hero's own bolts and the like back as they were, keeping the same objects where it can. */
  private restoreLists(saved: Record<string, Plain[]>): void {
    for (const { name, list } of this.ownLists()) {
      const want = saved[name] ?? [];
      const byId = new Map<number, { id: number }>();
      for (const e of list) byId.set(e.id, e);
      list.length = 0;
      for (const s of want) {
        const existing = byId.get(s.id as number);
        if (existing) {
          restoreState(existing as unknown as Plain, s);
          list.push(existing);
        } else list.push(cloneState(s) as unknown as { id: number });
      }
    }
  }
}
