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
//
// What the hero makes is run ahead in the same way: its bolts, its shield, the
// circles it lays on the ground. Each gets the id the server will give it, so
// the server's word on it can be checked like the hero itself. Units it calls
// up (skeletons, totems) are the server's to move: one stands here as a still
// placeholder from the press of the button until the server's own appears.

import { HERO_IDS, type HeroId, SHAMAN, ticks } from '../../sim/data';
import type { HeroLogic } from '../../sim/heroes';
import type { MapDef } from '../../sim/map';
import { CART_SOLID, arriveHome, giveHomeRun } from '../../sim/modes';
import { isServerDecided } from '../../sim/net/events';
import { OWN_ID_SPAN, nextIdOf, ownIdBase, setNextId, stepOnly } from '../../sim/net/internals';
import { OBJECTIVE_LIST, readObjective } from '../../sim/net/objective';
import { KEPT_ON_RESTORE, matchesSent } from '../../sim/net/policy';

/** Top-level keys ignored when checking prediction agreement (server-authoritative economy ticks never force movement rollbacks). */
const IGNORED_ON_AGREE: ReadonlySet<string> = new Set([...KEPT_ON_RESTORE, 'credits']);
import { GAP_MAX } from '../../sim/net/protocol';
import {
  type Plain,
  captureCounters,
  cloneState,
  entityLists,
  isVec3,
  restoreCounters,
  restoreState,
  statesEqual,
} from '../../sim/net/state';
import type { MapCollision, Platform } from '../../sim/physics';
import { Sim, type SimOptions } from '../../sim/sim';
import type { InputCmd, SimEvent, SummonKind, Unit, Zone, ZoneKind } from '../../sim/types';
import type { V3 } from '../../sim/vec';
import { type CartTrack, samePose } from './cart';

type Entry = { id: number };

const ownerOf = (e: unknown): unknown => (e as { owner?: unknown }).owner;

/**
 * Ground other players lay that slows whoever crosses it. It stands in this player's game too, pulsing on the
 * same ticks as on the server, so that the hero here is slowed the moment it steps on, as the server slows it.
 * Without it, the server's word of the slow came a moment late, and the hero was pulled back on stepping on
 * and again, a little, at every pulse while crossing. Only the slow is run here: the harm is still the
 * server's to tell. `server/tests/ground.test.ts` checks that every ground that slows is listed.
 */
export const SLOWING_GROUND: ReadonlySet<ZoneKind> = new Set<ZoneKind>(['caltrops', 'briarPatch', 'paleAcre', 'scouringLight']);

/**
 * Totems that change how fast heroes near them move, with the ticks between their pulses: the Mire Totem slows
 * enemies and the Thunderhead speeds up allies. Someone else's stands in this player's game as everyone else
 * does, and its pulses are run here on the hero alone, as with slowing ground: by an enemy's Mire Totem on a slow
 * link, the hero was pulled back four times a second, and by a team mate's Thunderhead, jerked forward.
 * `server/tests/ground.test.ts` checks the list.
 */
export const SPEED_TOTEMS: ReadonlyMap<SummonKind, number> = new Map<SummonKind, number>([
  ['mireTotem', ticks(SHAMAN.mireTotem.interval)],
  ['thunderheadTotem', ticks(SHAMAN.thunderhead.interval)],
]);

/**
 * Things other players own that must stand in this player's game, because the
 * player's own shots stop on them. Each stand-in is a copy of what is drawn,
 * changed so that nothing run here can use it up: only the server ends a
 * barrier.
 */
const SOLID_STAND_INS: Record<string, (copy: Plain) => void> = {
  barriers: (b) => {
    b.endTick = -1;
    b.hp = Infinity;
  },
};

/**
 * The rules world on a player's machine. Only the player's own hero acts in
 * it. Everyone else is a stand-in that can be seen, aimed at and hit, and that
 * only the match server moves.
 */
export class LocalSim extends Sim {
  /** Everyone else, by unit id. */
  readonly others = new Map<number, Unit>();
  /** The one hero this world runs. */
  own: Unit | null = null;
  private readonly fenced = new Map<string, HeroLogic>();
  private depth = 0;

  constructor(collision: MapCollision, map: MapDef, options: SimOptions) {
    super(collision, map, options);
    stepOnly(this, (u) => u === this.own);
    // Only the server hands out the healing draughts: one may have been drunk there by someone this world
    // knows nothing of. The player's health comes back from the server, as it does from a healer.
    this.draughts.length = 0;
    // Likewise the gatehouses' mending and burning (`GATE_WARD`): health is the server's to say.
    this.wards.length = 0;
  }

  override unit(id: number): Unit | undefined {
    return this.others.get(id) ?? super.unit(id);
  }

  /** A unit made by this world itself (the hero, or something it called up), ignoring stand-ins. */
  made(id: number): Unit | undefined {
    return super.unit(id);
  }

  /** Hero rules that only ever act for this player's own hero. */
  override logicFor(heroId: string): HeroLogic {
    let logic = this.fenced.get(heroId);
    if (!logic) {
      logic = this.fence(super.logicFor(heroId));
      this.fenced.set(heroId, logic);
    }
    return logic;
  }

  private fence(logic: HeroLogic): HeroLogic {
    const out = Object.create(logic) as Record<string, unknown>;
    const source = logic as unknown as Record<string, unknown>;
    for (const key of Object.keys(source)) {
      const fn = source[key];
      if (typeof fn !== 'function') continue;
      out[key] = (...args: unknown[]): unknown => {
        // Calls that are not handed the world only read numbers off the hero.
        if (args[0] !== this) return fn.apply(logic, args);
        // A stand-in's rules never run: it has none of its private state here. Its slowing ground and its totems
        // that change speed are the one exception, and only for what they do to this player's hero.
        const actor = this.actorOf(args);
        if (actor !== undefined && actor !== this.own) {
          if (actor === null || !this.own) return undefined;
          const pace =
            (key === 'onZonePulse' && SLOWING_GROUND.has((args[1] as Zone).kind)) ||
            (key === 'tickSummon' && SPEED_TOTEMS.has((args[1] as Unit).summon?.kind as SummonKind));
          return pace ? this.onOwnAlone(() => fn.apply(logic, args)) : undefined;
        }
        this.depth++;
        try {
          return fn.apply(logic, args);
        } finally {
          if (--this.depth === 0) this.wrapIds();
        }
      };
    }
    return out as unknown as HeroLogic;
  }

  /**
   * Runs a pulse of someone else's slowing ground or totem for this player's hero alone. It may slow the hero or
   * speed it up; it does not harm or heal anyone, or wear down a barrier, here, since what that comes to is for
   * the server to say.
   */
  private onOwnAlone(pulse: () => unknown): void {
    const own = this.own!;
    const list = this.units as Unit[];
    const everyone = list.slice();
    list.length = 0;
    list.push(own);
    const self = this as unknown as { damage: Sim['damage']; heal: Sim['heal']; damageBarrier: Sim['damageBarrier'] };
    self.damage = () => 0;
    self.heal = () => 0;
    self.damageBarrier = () => undefined;
    try {
      pulse();
    } finally {
      delete (self as { damage?: unknown }).damage;
      delete (self as { heal?: unknown }).heal;
      delete (self as { damageBarrier?: unknown }).damageBarrier;
      list.length = 0;
      for (const u of everyone) list.push(u);
    }
  }

  /** A pulse of the totem `totem` that changes speed, which stands in for someone else's, if one falls on this tick. */
  pulseTotem(totem: Unit): void {
    const s = totem.summon;
    const every = s ? SPEED_TOTEMS.get(s.kind) : undefined;
    const owner = s ? this.unit(s.owner) : undefined;
    if (!s || !every || !owner?.hero || !totem.alive || this.tick >= s.endTick || typeof s.nextActTick !== 'number') return;
    // Its pulses fall a steady number of ticks apart, counted from any one of them, such as the next the server told of.
    if ((((this.tick - s.nextActTick) % every) + every) % every !== 0) return;
    s.nextActTick = this.tick;
    this.logicFor(owner.hero.heroId).tickSummon?.(this, totem);
  }

  /**
   * The unit a hero-rules call is acting for: the unit passed in, or the owner
   * of the thing passed in. Null if that unit is not known here, and undefined
   * if the call names nobody.
   */
  private actorOf(args: readonly unknown[]): Unit | null | undefined {
    for (let i = 1; i < args.length; i++) {
      const a = args[i] as { id?: unknown; owner?: unknown } | null;
      if (a === null || typeof a !== 'object') continue;
      if (typeof a.owner === 'number') return this.unit(a.owner) ?? null;
      if (typeof a.id === 'number' && this.unit(a.id) === (a as unknown)) return a as unknown as Unit;
    }
    return undefined;
  }

  /** Keeps the hero's ids inside its own range, starting again from the bottom exactly when the server does. */
  private wrapIds(): void {
    if (!this.own) return;
    const base = ownIdBase(this.own.id);
    const used = nextIdOf(this) - base;
    if (used >= OWN_ID_SPAN) setNextId(this, base + (used % OWN_ID_SPAN));
  }
}

/** What the server says about this player as of one tick. */
export interface ServerWord {
  /** The player's hero exactly as the server has it. */
  hero: Plain;
  tick: number;
  /** How many ticks ago the server last had an input of this player's to use (0 means the one for `tick` itself). */
  gap: number;
  /** How many ids the hero has used from its own range. */
  ids: number;
  /** Everything in the match as of `tick`, by list name. */
  lists: ReadonlyMap<string, { items: ReadonlyMap<number, Plain> }>;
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
  /** How many ids the hero had used by the end of this tick. */
  ids: number;
  /** What the hero has made (its bolts in flight, its shield and so on) after this tick. */
  lists: Record<string, Plain[]>;
  /** Where everyone else stood while this tick was run, by unit id: a re-run puts them back there, to be bumped into as before. */
  bodies: Map<number, V3>;
  /** How many events of each kind were shown for this tick. */
  shown: Map<string, number>;
  /** How many of those the server has since reported too. */
  claimed: Map<string, number>;
}

/** A unit the hero called up, standing here until the server's own is drawn. */
interface Placeholder {
  unit: Unit;
  /** The tick it was called up on. */
  born: number;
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
  /** True when the hero respawned or was deliberately relocated and should hard-snap without smoothing. */
  teleported?: boolean;
}

const NOTHING: Reconciled = { rolledBack: false, moved: { x: 0, y: 0, z: 0 }, late: [], missed: false, teleported: false };
const NO_EVENTS: ReadonlyMap<string, number> = new Map();
/** Two results closer than this are the same. Covers the last digits of sin and cos differing between browsers. */
const TOLERANCE = 1e-9;
const HISTORY_MAX = 240;
/** Further behind than this many ticks, the hero is put straight where the server has it rather than run forward. */
const CATCH_UP_MAX = 40;
/** Never re-run more than this many ticks in one go. */
const REPLAY_MAX = 180;
/** Where to look for a shown event the server has now reported: its own tick first, then just either side. */
const CLAIM_REACH = [0, -1, 1, -2, 2];
/** Somewhere nothing can reach: where a body that is not there yet is put while ticks are run again. */
const FAR_BELOW = -1e6;

const bump = (counts: Map<string, number>, type: string, by = 1): number => {
  const n = (counts.get(type) ?? 0) + by;
  counts.set(type, n);
  return n;
};

export class Predictor {
  readonly sim: LocalSim;
  readonly me: Unit;
  /** The newest tick the server has answered for. */
  confirmed: number;

  private readonly frames = new Map<number, Frame>();
  private readonly inputs = new Map<number, InputCmd>();
  private readonly known = new Set<string>();
  private readonly placed = new Map<number, Placeholder>();
  /** The first id in the hero's own range. */
  private readonly base: number;
  /** The fire cart, in a match that has one: only the server moves it, and it stands here where the server has it. */
  private cart: { track: CartTrack; solid: Platform } | null = null;
  /**
   * The objective, in a match that has one, as the server last told of it: where its ring is (when the cart is
   * not out) and whether the match is over. The hero's run out of base is given and ended here by it.
   */
  private goal: { ring: V3 | null; over: boolean } | null = null;
  /** The last input the server is known to have used. It repeats this one when nothing arrives in time. */
  private applied: InputCmd;
  /** Buttons from this player's inputs that arrived late, which the server adds to the next one it uses. */
  private owed = 0;
  /** The same two things, as they stand after the newest tick run here. */
  private liveLast: InputCmd;
  private liveOwed = 0;

  constructor(collision: MapCollision, map: MapDef, options: SimOptions, word: ServerWord) {
    const server = word.hero;
    this.sim = new LocalSim(collision, { ...map, dummies: [] }, options);
    const heroId = (server.hero as Plain | undefined)?.heroId;
    if (typeof server.id !== 'number' || !(HERO_IDS as readonly unknown[]).includes(heroId)) {
      throw new Error('The server did not describe this hero.');
    }
    setNextId(this.sim, server.id);
    this.me = this.sim.addHero(heroId as HeroId, typeof server.team === 'number' ? server.team : 0, 0);
    this.sim.own = this.me;
    this.base = ownIdBase(this.me.id);
    setNextId(this.sim, this.base + word.ids);
    restoreState(this.me as unknown as Plain, server, KEPT_ON_RESTORE);
    this.sim.refreshUnitItems(this.me);
    this.me.prevPos = { ...this.me.pos };
    this.sim.tick = word.tick;
    this.confirmed = word.tick;
    // Anything the hero already has out in the match (after a reconnect, say).
    this.restoreLists({}, word);
    this.standGround(word, true);
    this.readGoal(word);
    this.applied = { moveX: 0, moveZ: 0, yaw: this.me.yaw, pitch: this.me.pitch, buttons: 0 };
    this.liveLast = this.applied;
    this.remember(false, this.applied, new Map(), new Map());
  }

  /** The server tick the hero here is on. */
  get tick(): number {
    return this.sim.tick;
  }

  /** How many ticks the hero here is ahead of the server's newest answer. */
  get pending(): number {
    return this.sim.tick - this.confirmed;
  }

  /** True for an id from the hero's own range: something it made. */
  private ownId(id: number): boolean {
    return id >= this.base && id < this.base + OWN_ID_SPAN;
  }

  /** Frees everything this hero holds in the collision world. */
  dispose(): void {
    for (const id of [...this.placed.keys()]) this.drop(id);
    if (this.me.hero) this.sim.collision.removeMover(this.me.hero.mover);
    if (this.cart) this.sim.collision.placePlatform(this.cart.solid, null);
  }

  /**
   * Stands the fire cart in this world, where `track` says the server has it, so that the hero bumps into it
   * and rides it here as on the server. Call once, in a match that has a cart.
   */
  followCart(track: CartTrack): void {
    if (this.cart) return;
    this.cart = { track, solid: this.sim.addPlatform(CART_SOLID) };
    this.standCart(false);
  }

  /** Takes in what the server's `word` says of the objective. */
  private readGoal(word: ServerWord): void {
    const list = word.lists.get(OBJECTIVE_LIST);
    const view = list ? readObjective(list.items.values()) : null;
    this.goal = view ? { ring: view.ring ? { ...view.ring.pos } : null, over: view.winner !== null } : null;
  }

  /**
   * The hero's run out of base, in a match that has an objective, as the server runs it after each tick: given
   * on coming back, and ended on reaching the cart or the ring or with an enemy near, as this player sees them.
   * Heard of from the server, a round trip late, the end pulled the hero back most of a metre.
   */
  private runHome(): void {
    const { sim, me } = this;
    const goal = this.goal!;
    // Between matches the server leaves the run be.
    if (goal.over) return;
    for (const ev of sim.events) if (ev.type === 'respawn' && ev.unit === me.id) giveHomeRun(sim, me);
    const cart = this.cart?.track.poseAt(sim.tick);
    arriveHome(sim, me, cart ? cart.pos : goal.ring);
  }

  /**
   * Stands the cart where the server has it after the tick this world is on. Before a tick is run, that is
   * where the tick before left it. After, it is where the server moved it in that tick, after the heroes had
   * moved: then whoever rides it goes with it and whoever is in its way is pushed, as the server does.
   */
  private standCart(moving: boolean): void {
    const { track, solid } = this.cart!;
    const pose = track.poseAt(this.sim.tick);
    if (samePose(solid.pose, pose)) return;
    if (moving) this.sim.placePlatform(solid, pose);
    else this.sim.collision.placePlatform(solid, pose);
  }

  // ------------------------------------------------------------ everyone else

  /**
   * Makes the stand-ins for everyone else match what is drawn. `drawn` is the
   * match as the player sees it, by list name, and `drawnTick` the server tick
   * that picture has reached.
   */
  setOthers(drawn: ReadonlyMap<string, { items: ReadonlyMap<number, Plain> }>, drawnTick: number): void {
    const { sim } = this;
    const me = this.me.id;

    // A unit the hero called up is the server's to show from the tick it was made.
    for (const [id, p] of this.placed) if (p.born <= drawnTick) this.drop(id);

    const list = sim.units as Unit[];
    list.length = 0;
    list.push(this.me);
    sim.others.clear();
    const units = drawn.get('units');
    if (units) {
      for (const entry of units.items.values()) {
        if (entry.id === me) continue;
        // A copy, so nothing the rules do here can disturb what is drawn.
        const copy = cloneState(entry) as unknown as Unit;
        if (!isVec3(copy.prevPos)) copy.prevPos = { ...copy.pos };
        sim.others.set(copy.id, copy);
        // The fallen stay findable by id, and out of the way of everything else.
        if (copy.alive) list.push(copy);
      }
    }
    for (const p of this.placed.values()) if (!sim.others.has(p.unit.id)) list.push(p.unit);

    for (const name in SOLID_STAND_INS) {
      const local = this.listOf(name);
      if (!local) continue;
      let n = 0;
      for (const e of local) if (ownerOf(e) === me) local[n++] = e;
      local.length = n;
      const theirs = drawn.get(name);
      if (!theirs) continue;
      for (const entry of theirs.items.values()) {
        if (entry.owner === me) continue;
        const copy = cloneState(entry);
        SOLID_STAND_INS[name]!(copy);
        local.push(copy as unknown as Entry);
      }
    }
  }

  // --------------------------------------------------- what the hero has made

  private listOf(name: string): Entry[] | null {
    if (name === 'units' || name === 'events') return null;
    const value = (this.sim as unknown as Plain)[name];
    return Array.isArray(value) ? (value as Entry[]) : null;
  }

  /** The names of the lists that hold things heroes make (bolts in flight, barriers and so on). */
  listNames(): string[] {
    const out: string[] = [];
    for (const { name } of entityLists(this.sim, this.known)) if (name !== 'units') out.push(name);
    return out;
  }

  /** What this hero has in one of those lists right now, for drawing. */
  own(name: string): Entry[] {
    const out: Entry[] = [];
    const list = this.listOf(name);
    if (list) for (const e of list) if (ownerOf(e) === this.me.id) out.push(e);
    return out;
  }

  /** Units this hero has called up that the server's picture does not show yet, for drawing. */
  placeholders(): Unit[] {
    const out: Unit[] = [];
    for (const p of this.placed.values()) if (!this.sim.others.has(p.unit.id)) out.push(p.unit);
    return out;
  }

  private ownSent(word: ServerWord, name: string): Plain[] {
    const out: Plain[] = [];
    const sent = word.lists.get(name);
    if (sent) for (const entry of sent.items.values()) if (entry.owner === this.me.id) out.push(entry);
    return out;
  }

  /** Every list name either side knows of that exists in the rules here. */
  private namesWith(word: ServerWord | null): string[] {
    const names = this.listNames();
    if (word) {
      for (const name of word.lists.keys()) {
        if (!names.includes(name) && this.listOf(name)) {
          this.known.add(name);
          names.push(name);
        }
      }
    }
    return names;
  }

  private remember(real: boolean, cmd: InputCmd, shown: Map<string, number>, claimed: Map<string, number>): void {
    const lists: Record<string, Plain[]> = {};
    for (const name of this.listNames()) {
      const mine = this.own(name);
      if (mine.length > 0) lists[name] = mine.map((e) => cloneState(e as unknown as Plain));
    }
    const tick = this.sim.tick;
    this.frames.set(tick, {
      tick,
      real,
      cmd,
      state: cloneState(this.me as unknown as Plain),
      counters: captureCounters(this.sim),
      ids: nextIdOf(this.sim) - this.base,
      lists,
      bodies: this.bodies(),
      shown,
      claimed,
    });
    this.frames.delete(tick - HISTORY_MAX);
  }

  /** Where each stand-in with a body stands now: heroes, and totems. (Skeletons are walked through.) */
  private bodies(): Map<number, V3> {
    const out = new Map<number, V3>();
    for (const o of this.sim.others.values()) if (o.alive && !o.summon?.walks) out.set(o.id, { x: o.pos.x, y: o.pos.y, z: o.pos.z });
    return out;
  }

  /**
   * Stands the stand-ins where `bodies` has them. A totem that was not there then (one planted since) is put far
   * out of the way, as the server does with what a player had not seen yet.
   */
  private standAt(bodies: ReadonlyMap<number, V3>): void {
    for (const o of this.sim.others.values()) {
      const at = bodies.get(o.id);
      if (at) o.pos = { x: at.x, y: at.y, z: at.z };
      else if (o.alive && o.summon && !o.summon.walks) o.pos = { x: o.pos.x, y: FAR_BELOW, z: o.pos.z };
    }
  }

  // ------------------------------------------------------------------ running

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
      for (const name of this.listNames()) this.setOwn(name, []);
      this.sim.tick += ticks - 1;
      ticks = 1;
    }
    for (let i = 0; i < ticks; i++) for (const ev of this.first(false, this.liveLast, this.liveLast)) out.push(ev);
    return out;
  }

  /** Carries on to `tick` the way the server did, if the server has got ahead. Returns what that caused. */
  catchUp(tick: number): SimEvent[] {
    return tick > this.sim.tick ? this.skip(tick - this.sim.tick) : [];
  }

  private first(real: boolean, cmd: InputCmd, used: InputCmd): SimEvent[] {
    const shown = new Map<string, number>();
    const out: SimEvent[] = [];
    for (const ev of this.run(used)) {
      bump(shown, ev.type);
      out.push(ev);
    }
    this.remember(real, cmd, shown, new Map());
    return out;
  }

  /** Runs one tick and returns the events it caused that are this player's to show. */
  private run(cmd: InputCmd): SimEvent[] {
    const { sim } = this;
    this.inputs.clear();
    this.inputs.set(this.me.id, cmd);
    if (this.cart) this.standCart(false);
    sim.step(this.inputs);
    // Others' totems that change speed pulse after the heroes have moved, as on the server, where they were called up later.
    for (const u of sim.units.slice()) if (u.summon && sim.others.get(u.id) === u) sim.pulseTotem(u);
    if (this.cart) this.standCart(true);
    if (this.goal) this.runHome();
    const events = sim.events;
    sim.events = [];

    // Anything new in the world that is neither the hero nor a stand-in was just called up.
    for (const u of sim.units) {
      if (u === this.me || sim.others.get(u.id) === u) continue;
      const before = this.placed.get(u.id);
      if (before?.unit === u) continue;
      if (before) this.free(before.unit);
      this.placed.set(u.id, { unit: u, born: sim.tick });
    }

    const out: SimEvent[] = [];
    for (const ev of events) {
      // Outcomes are the server's to announce, and so is anything about somebody else.
      if (isServerDecided(ev.type)) continue;
      const about = (ev as { unit?: unknown }).unit;
      if (typeof about === 'number' && about !== this.me.id && sim.others.has(about)) continue;
      // Someone else's ground standing here ran out: the server tells of that.
      if (ev.type === 'zoneEnd' && !this.ownId(ev.zone)) continue;
      out.push(ev);
    }
    return out;
  }

  /** Takes a called-up unit out of this world and frees its body. */
  private drop(id: number): void {
    const p = this.placed.get(id);
    if (!p) return;
    this.placed.delete(id);
    const { sim } = this;
    if (sim.made(id) === p.unit) {
      const events = sim.events.length;
      sim.removeSummon(p.unit, 'expired');
      sim.events.length = events;
    } else this.free(p.unit);
    const list = sim.units as Unit[];
    const i = list.indexOf(p.unit);
    if (i >= 0) list.splice(i, 1);
  }

  private free(unit: Unit): void {
    const s = unit.summon;
    if (s?.mover) {
      this.sim.collision.removeMover(s.mover);
      s.mover = null;
    }
  }

  // --------------------------------------------------- the server's answers

  /**
   * The server reports that this hero caused an event of kind `type` on
   * `tick`. True if that was already shown here when the player acted, so it
   * must not be shown again.
   */
  claim(tick: number, type: string): boolean {
    for (const off of CLAIM_REACH) {
      const f = this.frames.get(tick + off);
      if (!f) continue;
      const claimed = f.claimed.get(type) ?? 0;
      if (claimed < (f.shown.get(type) ?? 0)) {
        f.claimed.set(type, claimed + 1);
        return true;
      }
    }
    return false;
  }

  /**
   * Checks the server's answer for a tick against what was predicted, and puts
   * things right if they differ. Call `claim` for the events that came with the
   * answer first.
   */
  reconcile(word: ServerWord): Reconciled {
    const { tick, gap } = word;
    const me = this.me as unknown as Plain;
    const late: SimEvent[] = [];
    this.readGoal(word);

    // If the server is ahead of this game (it froze for a moment, say), carry on
    // to the server's tick the way the server did, then compare as usual.
    for (const ev of this.catchUp(tick)) late.push(ev);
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

    // Things shown for the ticks this answer covers that the server never
    // reported: they did not happen then. If the re-run below has them happen a
    // tick or two away instead, they have been shown already.
    const spare = new Map<string, number>();
    for (let t = this.confirmed + 1; t <= tick; t++) {
      const f = this.frames.get(t);
      if (!f) continue;
      for (const [type, n] of f.shown) {
        const unclaimed = n - (f.claimed.get(type) ?? 0);
        if (unclaimed > 0) bump(spare, type, unclaimed);
      }
    }
    for (let t = this.confirmed; t < tick; t++) this.frames.delete(t);
    this.confirmed = tick;

    // A unit called up here on or before this tick that the server does not have was never called up.
    const units = word.lists.get('units')?.items;
    for (const [id, p] of this.placed) if (p.born <= tick && !units?.has(id)) this.drop(id);

    const frame = this.frames.get(tick);
    if (frame && !missed && this.agrees(frame, word)) {
      // Sync server-authoritative economy credits cleanly without triggering a movement rollback.
      if (typeof word.hero.credits === 'number') this.me.credits = word.hero.credits;
      this.standGround(word, false);
      return late.length > 0 ? { ...NOTHING, late } : NOTHING;
    }

    const before = { ...this.me.pos };
    const wasAlive = this.me.alive;
    restoreState(me, word.hero, KEPT_ON_RESTORE);
    this.sim.refreshUnitItems(this.me);
    if (frame) restoreCounters(this.sim, frame.counters);
    this.sim.tick = tick;
    setNextId(this.sim, this.base + word.ids);
    for (const [id, p] of this.placed) if (p.born > tick) this.drop(id);
    this.restoreLists(frame?.lists ?? {}, word);
    this.standGround(word, true);
    this.remember(frame?.real ?? false, frame?.cmd ?? this.applied, frame?.shown ?? new Map(), frame?.claimed ?? new Map());

    // Run again everything after `tick`, the way the server is expected to.
    let last = this.applied;
    let owed = this.owed;
    if (newest - tick > REPLAY_MAX) {
      // Hopelessly far ahead of the server's answers. Hold its word until they catch up.
      this.frames.clear();
      this.sim.tick = newest;
      this.remember(false, last, new Map(), new Map());
    } else {
      const fresh: SimEvent[] = [];
      // Everyone else is put back where they stood on each tick as it is run again, so that the hero
      // meets the same bodies as the first time round, and as the server judged it.
      const drawn = this.bodies();
      for (let t = tick + 1; t <= newest; t++) {
        const f = this.frames.get(t);
        if (f) this.standAt(f.bodies);
        let used = last;
        if (f?.real) {
          used = owed !== 0 ? { ...f.cmd, buttons: f.cmd.buttons | owed } : f.cmd;
          owed = 0;
          last = f.cmd;
        }
        const was = f?.shown ?? NO_EVENTS;
        const now = new Map<string, number>();
        for (const ev of this.run(used)) {
          // Shown the first time round? Then it must not be shown again.
          if (bump(now, ev.type) > (was.get(ev.type) ?? 0)) fresh.push(ev);
        }
        // Shown the first time round and not there now: it did not happen on this tick after all.
        for (const [type, n] of was) {
          const gone = n - (now.get(type) ?? 0);
          if (gone > 0) bump(spare, type, gone);
        }
        this.remember(f?.real ?? false, f?.real ? f.cmd : last, now, f?.claimed ?? new Map());
      }
      this.standAt(drawn);
      for (const ev of fresh) {
        // The same thing a tick or two off from where it was first shown is not news.
        const n = spare.get(ev.type) ?? 0;
        if (n > 0) spare.set(ev.type, n - 1);
        else late.push(ev);
      }
    }
    this.liveLast = last;
    this.liveOwed = owed;
    const teleported = !wasAlive && this.me.alive;
    return { rolledBack: true, moved: this.movedFrom(before), late, missed, teleported };
  }

  /** True if the server's word matches what was predicted for the same tick. */
  private agrees(frame: Frame, word: ServerWord): boolean {
    if (!statesEqual(frame.state, word.hero, TOLERANCE, IGNORED_ON_AGREE)) return false;
    if (frame.ids !== word.ids) return false;
    for (const name of this.namesWith(word)) {
      const mine = frame.lists[name];
      const sent = this.ownSent(word, name);
      if ((mine?.length ?? 0) !== sent.length) return false;
      for (const s of sent) {
        const m = mine!.find((e) => e.id === s.id);
        if (!m || !matchesSent(name, m, s)) return false;
      }
    }
    return true;
  }

  private movedFrom(before: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
    return { x: this.me.pos.x - before.x, y: this.me.pos.y - before.y, z: this.me.pos.z - before.z };
  }

  /**
   * Stands other players' slowing ground here as the server has it in `word`. Put back to the server's word
   * when this world has just gone back to its tick (`rewound`). Otherwise ground already standing here is
   * kept, since it has pulsed on with the hero; new ground joins at its next pulse after the tick this world
   * is on, and ground the server no longer has is taken away.
   */
  private standGround(word: ServerWord, rewound: boolean): void {
    const list = this.listOf('zones');
    if (!list) return;
    const sent = word.lists.get('zones')?.items;
    const standing = new Map<number, Entry>();
    const next: Entry[] = [];
    for (const e of list) {
      if (ownerOf(e) === this.me.id) next.push(e);
      else standing.set(e.id, e);
    }
    if (sent) {
      for (const entry of sent.values()) {
        if (entry.owner === this.me.id || !SLOWING_GROUND.has(entry.kind as ZoneKind)) continue;
        const had = standing.get(entry.id as number);
        if (had && !rewound) {
          next.push(had);
          continue;
        }
        const copy = cloneState(entry) as unknown as Zone;
        if (copy.endTick <= this.sim.tick) continue; // Run out here already.
        while (copy.nextPulse <= this.sim.tick) copy.nextPulse += copy.interval;
        next.push(copy);
      }
    }
    // In the order the server keeps them, which is the order they were laid in: they pulse in that order.
    next.sort((a, b) => a.id - b.id);
    list.length = 0;
    for (const e of next) list.push(e);
  }

  /** Replaces what the hero has in one list, leaving other players' stand-ins in place. */
  private setOwn(name: string, mine: Entry[]): void {
    const list = this.listOf(name);
    if (!list) return;
    const others = list.filter((e) => ownerOf(e) !== this.me.id);
    list.length = 0;
    for (const e of mine) list.push(e);
    for (const e of others) list.push(e);
  }

  /**
   * Puts what the hero has made back as the server has it. Where the hero's
   * own record for that tick agrees with the server, the record is used, since
   * it is exact and the server's word is rounded. The same objects are kept
   * where possible.
   */
  private restoreLists(saved: Record<string, Plain[]>, word: ServerWord): void {
    for (const name of this.namesWith(word)) {
      const now = new Map<number, Entry>();
      for (const e of this.own(name)) now.set(e.id, e);
      const record = saved[name];
      const next: Entry[] = [];
      for (const sent of this.ownSent(word, name)) {
        const mine = record?.find((e) => e.id === sent.id);
        let want: Plain;
        if (mine && matchesSent(name, mine, sent)) want = mine;
        else {
          want = cloneState(sent);
          // The one thing the server leaves out is where it was a tick ago.
          if (isVec3(want.pos)) want.prevPos = { ...want.pos };
        }
        const existing = now.get(sent.id as number);
        if (existing) {
          restoreState(existing as unknown as Plain, want);
          next.push(existing);
        } else next.push(cloneState(want) as unknown as Entry);
      }
      this.setOwn(name, next);
    }
  }
}
