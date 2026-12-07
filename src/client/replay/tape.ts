// A recording of the last few seconds of a match, kept as it is played, so that a stretch of it can be shown
// again: the moments before the player fell, from the eyes of whoever felled them, or the best play of the match.
//
// What is kept is what the screen drew, not the input that made it: the rules are not run again. That is what
// makes it work the same online, where the player's game never has the whole match to run, and it is far
// cheaper than copying the rules world each tick. Each tick writes, for every unit and every shot in flight,
// the few numbers that move (where it is, which way it looks, its health, its form) into typed arrays that are
// made once and written over in a ring. What hardly ever changes (a hero's build, a shot's kind) is copied once,
// when the thing is first seen, and the walls, zones and strikes in the world are shared from tick to tick
// until one of them changes. A tick costs a few microseconds and nothing is left for the garbage collector.
//
// A `Clip` is a stretch cut out of the ring, with its own copy of everything it needs, so that it can be
// played while the ring goes on recording. It is copied into room made for it beforehand, a few dozen ticks at a
// time as the ring goes on (a `Cutting`), so that no one tick pays for all of it. A `Reel` plays a clip: it fills
// a world the renderers can draw (a `NetWorld`, the same plain world the online game draws) with the state of
// any tick in it.

import { BODY, type Body, type HeroId } from '../../sim/data';
import type { MapDef } from '../../sim/map';
import type { CartView, ObjectiveView, RingView } from '../../sim/modes';
import { cloneState, isPlainObject, statesEqual } from '../../sim/net/state';
import type { MapCollision } from '../../sim/physics';
import type { Barrier, Climb, Dash, Draught, Effect, Projectile, Shield, SimEvent, Strike, Unit, Zone } from '../../sim/types';
import { NetWorld } from '../net/client';
import type { WorldView } from '../world';

export const TAPE = {
  /** Seconds kept in the ring: the longest stretch ever cut, and the moments needed before it. */
  seconds: 12,
  /** The most units and shots kept on one tick. Past these, the last in the rules' lists are left out. */
  units: 40,
  shots: 40,
  /** Ticks copied into a stretch being cut, each time a tick is kept. */
  cutPerTick: 30,
} as const;

/** Numbers kept per unit on each tick. */
const UF = 32;
/** Things kept per unit on each tick that are not numbers: its effects, shields, dash, form and what roots it. */
const UR = 5;
/** Numbers kept per shot on each tick. */
const SF = 12;

// Where each number sits in a unit's run of UF.
const U_ID = 0, U_X = 1, U_PX = 4, U_VX = 7, U_YAW = 10, U_PITCH = 11, U_HP = 12, U_MAXHP = 13, U_SHIELD = 14, U_HEIGHT = 15, U_RADIUS = 16;
const U_FLAGS = 17, U_RESPAWN = 18, U_FROZEN = 19, U_STUNNED = 20, U_KNOCK = 21, U_CHARGE = 22, U_ULT = 23, U_GAUGE = 24, U_TX = 25;
const U_ALT = 28, U_END = 29, U_TEAM = 30, U_HURT = 31;
// And each thing in its run of UR.
const R_EFFECTS = 0, R_SHIELDS = 1, R_DASH = 2, R_STANCE = 3, R_ROOT = 4;
// The yes-or-no things about a unit, as bits.
const F_ALIVE = 1, F_GROUNDED = 2, F_REMOVED = 4, F_CHARGING = 8, F_TARGETING = 16, F_ULT_LOCKED = 32, F_AIR_LOCK = 64, F_CLIMB = 128, F_TARGET = 256;
// Where each number sits in a shot's run of SF.
const S_ID = 0, S_X = 1, S_PX = 4, S_DX = 7, S_SPEED = 10, S_DIE = 11;

/** A hero as the recording names them: who plays them, and where. */
export interface Who {
  name: string;
  hero: HeroId;
  body: Body;
  team: number;
  /** The seat's place in the match. */
  seat: number;
}

/** The things lying in the world on one tick, other than units and shots. Shared from tick to tick while none changes. */
interface Scenery {
  strikes: readonly Strike[];
  zones: readonly Zone[];
  barriers: readonly Barrier[];
  draughts: readonly Draught[];
}

const NO_SCENERY: Scenery = { strikes: [], zones: [], barriers: [], draughts: [] };

/** A run of recorded ticks: the ring itself, or room for a stretch cut out of it. */
export class Frames {
  readonly ticks: Int32Array;
  readonly unitCount: Uint8Array;
  readonly shotCount: Uint8Array;
  readonly units: Float32Array;
  readonly refs: unknown[];
  readonly shots: Float32Array;
  readonly scenery: Scenery[];
  readonly objective: (ObjectiveView | null)[];
  readonly events: (SimEvent[] | null)[];
  /** How many frames hold a stretch, from the first: all of the room, or less. */
  length = 0;

  constructor(
    /** Room for this many frames, */
    readonly size: number,
    /** with this many units and shots on each. */
    readonly unitRoom: number = TAPE.units,
    readonly shotRoom: number = TAPE.shots,
  ) {
    this.ticks = new Int32Array(size);
    this.unitCount = new Uint8Array(size);
    this.shotCount = new Uint8Array(size);
    this.units = new Float32Array(size * unitRoom * UF);
    this.refs = new Array<unknown>(size * unitRoom * UR).fill(null);
    this.shots = new Float32Array(size * shotRoom * SF);
    this.scenery = new Array<Scenery>(size).fill(NO_SCENERY);
    this.objective = new Array<ObjectiveView | null>(size).fill(null);
    this.events = new Array<SimEvent[] | null>(size).fill(null);
  }

  /** Copies frame `from` of `source` into frame `to` of this one. */
  copy(source: Frames, from: number, to: number): void {
    this.ticks[to] = source.ticks[from]!;
    const units = source.unitCount[from]!, shots = source.shotCount[from]!;
    this.unitCount[to] = units;
    this.shotCount[to] = shots;
    const u = from * source.unitRoom, v = to * this.unitRoom;
    this.units.set(source.units.subarray(u * UF, (u + units) * UF), v * UF);
    for (let i = 0; i < units * UR; i++) this.refs[v * UR + i] = source.refs[u * UR + i];
    const s = from * source.shotRoom;
    this.shots.set(source.shots.subarray(s * SF, (s + shots) * SF), to * this.shotRoom * SF);
    this.scenery[to] = source.scenery[from]!;
    this.objective[to] = source.objective[from]!;
    this.events[to] = source.events[from]!;
  }
}

/** What an effect on a hero is known by, from the event that begins it to the one that ends it. */
const effectKey = (ev: SimEvent): string => {
  const e = ev as { unit: number; kind: string; ability: string };
  return `effect ${e.unit} ${e.kind} ${e.ability}`;
};

/** The events that start something which lasts, keyed by what they start, and the events that end it. */
const LASTING: Partial<Record<SimEvent['type'], (ev: SimEvent) => string>> = {
  zone: (ev) => `zone ${(ev as { zone: number }).zone}`,
  barrier: (ev) => `barrier ${(ev as { barrier: number }).barrier}`,
  channelStart: (ev) => `channel ${(ev as { unit: number }).unit}`,
  summon: (ev) => `summon ${(ev as { unit: number }).unit}`,
  stance: (ev) => `stance ${(ev as { unit: number }).unit}`,
  strikeCall: (ev) => `strike ${(ev as { strike: number }).strike}`,
  meteorCall: (ev) => `strike ${(ev as { strike: number }).strike}`,
  effect: effectKey,
};
const ENDING: Partial<Record<SimEvent['type'], (ev: SimEvent) => string>> = {
  zoneEnd: (ev) => `zone ${(ev as { zone: number }).zone}`,
  barrierEnd: (ev) => `barrier ${(ev as { barrier: number }).barrier}`,
  channelEnd: (ev) => `channel ${(ev as { unit: number }).unit}`,
  summonEnd: (ev) => `summon ${(ev as { unit: number }).unit}`,
  strikeLand: (ev) => `strike ${(ev as { strike: number }).strike}`,
  meteorImpact: (ev) => `strike ${(ev as { strike: number }).strike}`,
  effectEnd: effectKey,
};

/** A stretch of play cut out of the recording, holding everything needed to show it again. */
export class Clip {
  /** The first unit of each id seen in the stretch, as it was when the recording first met it. */
  readonly cast = new Map<number, Unit>();
  readonly shotCast = new Map<number, Projectile>();
  readonly who = new Map<number, Who>();
  /**
   * Things that had begun before the stretch and were still going at its start (a wall standing, a zone burning,
   * a beam held), as the events that began them, oldest first. Told to the effects before the first tick is shown.
   */
  readonly before: SimEvent[] = [];

  constructor(readonly frames: Frames) {}

  get length(): number {
    return this.frames.length;
  }

  get first(): number {
    return this.frames.ticks[0]!;
  }

  get last(): number {
    return this.frames.ticks[this.frames.length - 1]!;
  }

  /** The frame on which the stretch stands at `tick`: the last one at or before it. */
  frameAt(tick: number, from = 0): number {
    const t = this.frames.ticks, n = this.frames.length;
    let i = Math.max(0, Math.min(from, n - 1));
    while (i > 0 && t[i]! > tick) i--;
    while (i + 1 < n && t[i + 1]! <= tick) i++;
    return i;
  }

  /** The events of one frame. */
  eventsOf(frame: number): readonly SimEvent[] {
    return this.frames.events[frame] ?? [];
  }

  /** Unit ids recorded on one frame. */
  unitIds(frame: number): number[] {
    const out: number[] = [];
    const base = frame * this.frames.unitRoom * UF;
    for (let i = 0; i < this.frames.unitCount[frame]!; i++) out.push(this.frames.units[base + i * UF + U_ID]!);
    return out;
  }

  /** Where a unit's feet were on one frame, or null if it was not there. */
  feetOf(id: number, frame: number): { x: number; y: number; z: number } | null {
    const f = this.frames.units, base = frame * this.frames.unitRoom * UF;
    for (let i = 0; i < this.frames.unitCount[frame]!; i++) {
      const o = base + i * UF;
      if (f[o + U_ID] === id) return { x: f[o + U_X]!, y: f[o + U_X + 1]!, z: f[o + U_X + 2]! };
    }
    return null;
  }
}

const sameEffects = (a: readonly Effect[], b: readonly Effect[] | undefined): boolean => {
  if (!b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!, y = b[i]!;
    if (x.kind !== y.kind || x.ability !== y.ability || x.source !== y.source || x.until !== y.until || x.value !== y.value) return false;
  }
  return true;
};

const sameShields = (a: readonly Shield[], b: readonly Shield[] | undefined): boolean => {
  if (!b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!, y = b[i]!;
    if (x.ability !== y.ability || x.source !== y.source || x.amount !== y.amount || x.until !== y.until) return false;
  }
  return true;
};

/** What a zone's pulses do to its timing is no matter to the eye. */
const SCENERY_SKIP: ReadonlySet<string> = new Set(['nextPulse']);

/** The list as it was last kept, or a new one where anything in it changed, reusing each entry that did not. */
const keepList = <T extends { id: number }>(now: readonly T[], kept: readonly T[]): readonly T[] => {
  let same = now.length === kept.length;
  for (let i = 0; same && i < now.length; i++) same = now[i]!.id === kept[i]!.id && statesEqual(now[i], kept[i], 0, SCENERY_SKIP);
  if (same) return kept;
  return now.map((item) => {
    const old = kept.find((k) => k.id === item.id);
    return old && statesEqual(item, old, 0, SCENERY_SKIP) ? old : cloneState(item);
  });
};

/**
 * The objective as it was last kept, or a copy where anything changed, reusing the ring, the cart or a fire if it
 * did not. The rules change these in place, so what is kept must be a copy.
 */
const keepObjective = (now: ObjectiveView | null, kept: ObjectiveView | null): ObjectiveView | null => {
  if (!now) return null;
  if (kept && statesEqual(now, kept)) return kept;
  const ring: RingView | null = kept?.ring && now.ring && statesEqual(now.ring, kept.ring) ? kept.ring : cloneState(now.ring);
  const cart: CartView | null = kept?.cart && now.cart && statesEqual(now.cart, kept.cart) ? kept.cart : cloneState(now.cart);
  const view: ObjectiveView = { ...now, score: [now.score[0], now.score[1]], ring, cart };
  // Ember Run's forward camp too. Online it is the very record the server's word is written into, and when the
  // camp is struck that record is emptied in place: kept as it was handed over, every frame of the tape that had
  // a camp was left with an empty one, and a replay reaching back to it broke its first frame planting a banner
  // for no team.
  if (now.camp) view.camp = kept?.camp && statesEqual(now.camp, kept.camp) ? kept.camp : cloneState(now.camp);
  if (now.fires) {
    view.fires = now.fires.map((fire, i) => {
      const old = kept?.fires?.[i];
      return old && statesEqual(fire, old) ? old : cloneState(fire);
    });
  }
  return view;
};

/** Something that names who did what in a match: the screen's own sitting. */
/**
 * A plain copy of a unit or a shot. Online the player's own hero is drawn from a record laid over the real one,
 * which it inherits most of its fields from, so those are gathered up before copying.
 */
const copyOf = <T extends object>(v: T): T => {
  if (isPlainObject(v)) return cloneState(v);
  const flat: Record<string, unknown> = {};
  for (const key in v) flat[key] = (v as Record<string, unknown>)[key];
  return cloneState(flat) as T;
};

export interface Seating {
  seatOf(unitId: number): { index: number; team: number; name: string; hero: HeroId; body: Body } | undefined;
}

/** A stretch being cut out of the tape a few ticks at a time, as the tape goes on, so that no one tick pays for all of it. */
export class Cutting {
  /** The tape's number for the next frame to copy: frames are numbered from the first ever kept. */
  next = 0;
  /** True once all of it is copied. */
  done = false;

  constructor(
    readonly from: number,
    readonly to: number,
    readonly clip: Clip,
  ) {}
}

export class Tape {
  private readonly ring: Frames;
  /** The newest frame, how many are kept, and how many were ever kept (the next frame's number). */
  private head = -1;
  private count = 0;
  private taken = 0;
  /** Stretches being cut. */
  private readonly cuttings: Cutting[] = [];
  private readonly cast = new Map<number, { unit: Unit; seen: number }>();
  private readonly shotCast = new Map<number, { shot: Projectile; seen: number }>();
  private readonly who = new Map<number, Who>();
  private readonly lastEffects = new Map<number, readonly Effect[]>();
  private readonly lastShields = new Map<number, readonly Shield[]>();
  private readonly lastDash = new Map<number, Dash>();
  private scenery: Scenery = NO_SCENERY;
  private objective: ObjectiveView | null = null;
  private sweepAt = 0;

  constructor(seconds: number = TAPE.seconds, readonly tickRate = 60) {
    this.ring = new Frames(Math.max(2, Math.round(seconds * tickRate)));
  }

  /** The tick of the newest frame, or -1 before anything is kept. */
  get tick(): number {
    return this.count > 0 ? this.ring.ticks[this.head]! : -1;
  }

  /** The oldest tick still kept. */
  get oldest(): number {
    return this.count > 0 ? this.ring.ticks[this.slot(this.count - 1)]! : -1;
  }

  /** Forgets everything, for a new sitting of play. */
  reset(): void {
    this.head = -1;
    this.count = 0;
    this.taken = 0;
    this.cuttings.length = 0;
    this.cast.clear();
    this.shotCast.clear();
    this.who.clear();
    this.lastEffects.clear();
    this.lastShields.clear();
    this.lastDash.clear();
    this.scenery = NO_SCENERY;
    this.objective = null;
    this.ring.events.fill(null);
    this.ring.objective.fill(null);
    this.ring.scenery.fill(NO_SCENERY);
    this.ring.refs.fill(null);
  }

  /** The ring's index of the frame `back` frames before the newest. */
  private slot(back: number): number {
    const size = this.ring.size;
    return (((this.head - back) % size) + size) % size;
  }

  /**
   * Keeps the world as it stands now, with what happened in it since the last call. Called once for every tick
   * the rules run here; online, once a frame, with the tick the match is drawn at. A second call for the same
   * tick writes the state over the first and adds its events.
   */
  take(world: WorldView, events: readonly SimEvent[], objective: ObjectiveView | null, seating: Seating): void {
    const tick = world.tick;
    const r = this.ring;
    let i: number;
    if (this.count > 0 && tick <= r.ticks[this.head]!) {
      i = this.head;
      if (events.length > 0) r.events[i] = r.events[i] ? [...r.events[i]!, ...events] : events.slice();
      // A stretch that has copied this tick already copies it again, as it now stands.
      for (const c of this.cuttings) {
        const into = c.clip.frames;
        if (c.next !== this.taken || into.length === 0 || into.ticks[into.length - 1] !== r.ticks[i]) continue;
        c.next--;
        into.length--;
      }
    } else {
      // Before the oldest frame is written over, a stretch still to copy it does so now.
      if (this.count === r.size) for (let k = this.cuttings.length - 1; k >= 0; k--) this.copyOn(this.cuttings[k]!, this.taken - r.size, Infinity);
      this.taken++;
      this.head = (this.head + 1) % r.size;
      this.count = Math.min(this.count + 1, r.size);
      i = this.head;
      r.ticks[i] = tick;
      r.events[i] = events.length > 0 ? events.slice() : null;
    }

    // Units.
    let n = 0;
    const ub = i * r.unitRoom * UF, rb = i * r.unitRoom * UR;
    for (const u of world.units) {
      if (n >= r.unitRoom) break;
      this.keepUnit(u, tick, r.units, ub + n * UF, r.refs, rb + n * UR, seating);
      n++;
    }
    r.unitCount[i] = n;

    // Shots in flight.
    let s = 0;
    const sb = i * r.shotRoom * SF;
    for (const p of world.projectiles) {
      if (s >= r.shotRoom) break;
      const o = sb + s * SF;
      const f = r.shots;
      f[o + S_ID] = p.id;
      f[o + S_X] = p.pos.x;
      f[o + S_X + 1] = p.pos.y;
      f[o + S_X + 2] = p.pos.z;
      f[o + S_PX] = p.prevPos.x;
      f[o + S_PX + 1] = p.prevPos.y;
      f[o + S_PX + 2] = p.prevPos.z;
      f[o + S_DX] = p.dir.x;
      f[o + S_DX + 1] = p.dir.y;
      f[o + S_DX + 2] = p.dir.z;
      f[o + S_SPEED] = p.speed;
      f[o + S_DIE] = p.dieTick;
      const known = this.shotCast.get(p.id);
      if (known) known.seen = tick;
      else this.shotCast.set(p.id, { shot: copyOf(p), seen: tick });
      s++;
    }
    r.shotCount[i] = s;

    // Everything else lying in the world, and the objective.
    const kept = this.scenery;
    const strikes = keepList(world.strikes, kept.strikes), zones = keepList(world.zones, kept.zones);
    const barriers = keepList(world.barriers, kept.barriers), draughts = keepList(world.draughts, kept.draughts);
    if (strikes !== kept.strikes || zones !== kept.zones || barriers !== kept.barriers || draughts !== kept.draughts) this.scenery = { strikes, zones, barriers, draughts };
    r.scenery[i] = this.scenery;
    this.objective = keepObjective(objective, this.objective);
    r.objective[i] = this.objective;

    // Each stretch being cut takes a few more ticks.
    for (let k = this.cuttings.length - 1; k >= 0; k--) this.copyOn(this.cuttings[k]!, this.taken - 1, TAPE.cutPerTick);

    // Now and then, forget the first sight of anything gone longer than the ring is long.
    if (tick >= this.sweepAt) {
      this.sweepAt = tick + 10 * this.tickRate;
      const gone = tick - r.size - this.tickRate;
      for (const [id, c] of this.cast) {
        if (c.seen >= gone) continue;
        this.cast.delete(id);
        this.who.delete(id);
        this.lastEffects.delete(id);
        this.lastShields.delete(id);
        this.lastDash.delete(id);
      }
      for (const [id, c] of this.shotCast) if (c.seen < gone) this.shotCast.delete(id);
    }
  }

  private keepUnit(u: Unit, tick: number, f: Float32Array, o: number, refs: unknown[], ro: number, seating: Seating): void {
    const known = this.cast.get(u.id);
    if (!known || known.unit.kind !== u.kind || known.unit.team !== u.team || known.unit.hero?.heroId !== u.hero?.heroId) {
      this.cast.set(u.id, { unit: copyOf(u), seen: tick });
      if (u.hero) {
        const seat = seating.seatOf(u.id);
        if (seat) this.who.set(u.id, { name: seat.name, hero: seat.hero, body: seat.body, team: seat.team, seat: seat.index });
      }
    } else known.seen = tick;
    const h = u.hero;
    f[o + U_ID] = u.id;
    f[o + U_X] = u.pos.x;
    f[o + U_X + 1] = u.pos.y;
    f[o + U_X + 2] = u.pos.z;
    f[o + U_PX] = u.prevPos.x;
    f[o + U_PX + 1] = u.prevPos.y;
    f[o + U_PX + 2] = u.prevPos.z;
    f[o + U_VX] = u.vel.x;
    f[o + U_VX + 1] = u.vel.y;
    f[o + U_VX + 2] = u.vel.z;
    f[o + U_YAW] = u.yaw;
    f[o + U_PITCH] = u.pitch;
    f[o + U_HP] = u.hp;
    f[o + U_MAXHP] = u.maxHp;
    f[o + U_SHIELD] = u.shield;
    f[o + U_HEIGHT] = u.height;
    f[o + U_RADIUS] = u.radius;
    f[o + U_RESPAWN] = u.respawnTick;
    f[o + U_FROZEN] = u.frozenUntil;
    f[o + U_STUNNED] = u.stunnedUntil;
    f[o + U_KNOCK] = u.knockUntil;
    f[o + U_TEAM] = u.team;
    f[o + U_HURT] = u.lastDamagedTick;
    let flags = (u.alive ? F_ALIVE : 0) | (u.grounded ? F_GROUNDED : 0) | (u.removed ? F_REMOVED : 0);
    let dash: Dash | null = null;
    if (h) {
      flags |= (h.charging ? F_CHARGING : 0) | (h.targeting ? F_TARGETING : 0) | (h.ultLocked ? F_ULT_LOCKED : 0) | (h.airLock ? F_AIR_LOCK : 0) | (h.climb ? F_CLIMB : 0);
      f[o + U_CHARGE] = h.charge;
      f[o + U_ULT] = h.ult;
      f[o + U_GAUGE] = h.gauge;
      // Online the server keeps a hero's cooldowns to its owner: only the player's own hero has them.
      f[o + U_ALT] = h.cooldown?.alt ?? 0;
      if (h.targetPos) {
        flags |= F_TARGET;
        f[o + U_TX] = h.targetPos.x;
        f[o + U_TX + 1] = h.targetPos.y;
        f[o + U_TX + 2] = h.targetPos.z;
      }
      if (h.dash) {
        // Only which dash it is and how it moves are drawn, so one copy serves the whole of it.
        const last = this.lastDash.get(u.id);
        if (last && last.ability === h.dash.ability && last.gravity === h.dash.gravity) dash = last;
        else {
          dash = { ...h.dash, vel: { ...h.dash.vel } };
          this.lastDash.set(u.id, dash);
        }
      }
    }
    f[o + U_FLAGS] = flags;
    f[o + U_END] = u.summon ? u.summon.endTick : 0;
    let effects = this.lastEffects.get(u.id);
    if (!sameEffects(u.effects, effects)) {
      effects = u.effects.map((e) => ({ ...e }));
      this.lastEffects.set(u.id, effects);
    }
    let shields = this.lastShields.get(u.id);
    if (!sameShields(u.shields, shields)) {
      shields = u.shields.map((s) => ({ ...s }));
      this.lastShields.set(u.id, shields);
    }
    refs[ro + R_EFFECTS] = effects;
    refs[ro + R_SHIELDS] = shields;
    refs[ro + R_DASH] = dash;
    refs[ro + R_STANCE] = h ? h.stance : '';
    refs[ro + R_ROOT] = u.rootAbility;
  }

  /**
   * Starts cutting the stretch from tick `from` to tick `to` into `room`: a few ticks are copied each time a tick
   * is kept, and any not yet copied as the ring is about to write over them. What of it is already gone from the
   * ring is left out. It is done once a tick past `to` is kept, or when `finish` is called. Whatever was in
   * `room` before is written over.
   */
  begin(from: number, to: number, room: Frames): Cutting {
    room.length = 0;
    const c = new Cutting(from, to, new Clip(room));
    const r = this.ring;
    let seq = this.taken - this.count;
    while (seq < this.taken && r.ticks[seq % r.size]! < from) seq++;
    c.next = seq;
    // What was already going when the stretch begins, from the events kept before it.
    const open = new Map<string, SimEvent>();
    const firstSlot = seq < this.taken ? seq % r.size : -1;
    for (let back = this.taken - this.count; back < seq; back++) {
      for (const ev of r.events[back % r.size] ?? []) {
        const ends = ENDING[ev.type];
        if (ends) open.delete(ends(ev));
        const starts = LASTING[ev.type];
        if (starts) {
          const key = starts(ev);
          open.delete(key);
          // A hero going back to their own shape ends the form they were in.
          if (ev.type !== 'stance' || ev.stance !== '') open.set(key, ev);
        }
        // A shot still in the air when the stretch begins is told as the throw that loosed it.
        if (ev.type === 'fire' && firstSlot >= 0 && this.flying(firstSlot, ev.projectile)) open.set(`shot ${ev.projectile}`, ev);
      }
    }
    c.clip.before.push(...open.values());
    this.cuttings.push(c);
    return c;
  }

  /** Copies the rest of a stretch being cut, as much as there is of it now. */
  finish(c: Cutting): void {
    if (c.done || !this.cuttings.includes(c)) return;
    this.copyOn(c, this.taken - 1, Infinity);
    this.end(c);
  }

  /** Stops cutting a stretch that is no longer wanted. */
  drop(c: Cutting): void {
    const k = this.cuttings.indexOf(c);
    if (k >= 0) this.cuttings.splice(k, 1);
  }

  /**
   * Cuts the stretch from tick `from` to tick `to` at once, into room made to fit it. Null if none of it is
   * kept. For where a moment's pause does not matter: in play, `begin` spreads the work over a few ticks.
   */
  cut(from: number, to: number): Clip | null {
    const r = this.ring;
    let frames = 0, units = 1, shots = 1;
    for (let seq = this.taken - this.count; seq < this.taken; seq++) {
      const slot = seq % r.size, t = r.ticks[slot]!;
      if (t < from || t > to) continue;
      frames++;
      units = Math.max(units, r.unitCount[slot]!);
      shots = Math.max(shots, r.shotCount[slot]!);
    }
    if (frames === 0) return null;
    const c = this.begin(from, to, new Frames(frames, units, shots));
    this.finish(c);
    return c.clip;
  }

  /** Copies frames into a stretch being cut, up to frame number `upTo` and at most `most` of them. */
  private copyOn(c: Cutting, upTo: number, most: number): void {
    const r = this.ring, clip = c.clip, into = clip.frames;
    for (let n = 0; n < most && c.next <= upTo && c.next < this.taken; n++) {
      const slot = c.next % r.size;
      if (r.ticks[slot]! > c.to || into.length >= into.size) {
        this.end(c);
        return;
      }
      const k = into.length;
      into.copy(r, slot, k);
      into.length = k + 1;
      c.next++;
      // The first sight of each unit and shot on it, and who each hero is.
      const ub = k * into.unitRoom * UF;
      for (let u = 0; u < into.unitCount[k]!; u++) {
        const id = into.units[ub + u * UF + U_ID]!;
        if (clip.cast.has(id)) continue;
        const known = this.cast.get(id);
        if (known) clip.cast.set(id, known.unit);
        const who = this.who.get(id);
        if (who) clip.who.set(id, who);
      }
      const sb = k * into.shotRoom * SF;
      for (let s = 0; s < into.shotCount[k]!; s++) {
        const id = into.shots[sb + s * SF + S_ID]!;
        if (clip.shotCast.has(id)) continue;
        const known = this.shotCast.get(id);
        if (known) clip.shotCast.set(id, known.shot);
      }
    }
  }

  private end(c: Cutting): void {
    c.done = true;
    this.drop(c);
  }

  /** Whether a shot was in the air on a frame of the ring. */
  private flying(slot: number, id: number): boolean {
    const r = this.ring, base = slot * r.shotRoom * SF;
    for (let s = 0; s < r.shotCount[slot]!; s++) if (r.shots[base + s * SF + S_ID] === id) return true;
    return false;
  }
}

/** A climb under way: only that there is one is drawn. */
const CLIMBING: Climb = { from: { x: 0, y: 0, z: 0 }, to: { x: 0, y: 0, z: 0 }, t: 0, ticks: 1 };

/**
 * The world as a clip shows it on one of its ticks. It is the same plain world the online game draws, with one
 * change: the hero the camera follows is never hidden from it. Hidden from their foes, they are shown faint, as
 * their friends see them.
 */
export class ReplayWorld extends NetWorld {
  /** The unit the camera follows, or -1. */
  follow = -1;

  override isStealthed(u: Unit): boolean {
    return u.id !== this.follow && super.isStealthed(u);
  }

  override isPhased(u: Unit): boolean {
    return super.isPhased(u) || (u.id === this.follow && super.isStealthed(u));
  }
}

/** A unit that is no one, out of the match: it stands for the player in a replay, where no one is behind the eyes. */
export const nobody = (team = 0): Unit => ({
  id: -1, kind: 'hero', team, pos: { x: 0, y: 0, z: 0 }, prevPos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0,
  radius: 0, height: BODY.height, hp: 0, maxHp: 1, shield: 0, shields: [], effects: [], alive: false, removed: false, grounded: true,
  respawnTick: -1, frozenUntil: 0, rootAbility: '', stunnedUntil: 0, knockUntil: 0, lastControlTick: 0, controlChain: 0, lastDamagedTick: 0,
});

/** Plays a clip back: fills a world with the state of any of its ticks. */
export class Reel {
  readonly world: ReplayWorld;
  /** One unit object per id for the whole clip, so that whatever holds on to a unit sees it move. */
  readonly units = new Map<number, Unit>();
  private readonly shots = new Map<number, Projectile>();
  private shown = -1;

  constructor(
    readonly clip: Clip,
    map: MapDef,
    collision: MapCollision,
    /** Who the camera follows. */
    follow: number,
  ) {
    this.world = new ReplayWorld(map, collision);
    this.world.follow = follow;
    // No one is the player's own hero in a replay: every unit is drawn at the tick shown.
    this.world.me = nobody();
    for (const [id, base] of clip.cast) this.units.set(id, cloneState(base));
  }

  /** The unit of this id, made from its first sight if the clip has one. */
  unit(id: number): Unit | undefined {
    return this.units.get(id);
  }

  /** Sets the world to frame `frame` of the clip. */
  show(frame: number): void {
    if (frame === this.shown) return;
    this.shown = frame;
    const c = this.clip.frames;
    const w = this.world;
    w.tick = w.myTick = c.ticks[frame]!;

    w.units.length = 0;
    const f = c.units, ub = frame * c.unitRoom * UF, rb = frame * c.unitRoom * UR;
    for (let i = 0; i < c.unitCount[frame]!; i++) {
      const o = ub + i * UF, ro = rb + i * UR;
      const u = this.units.get(f[o + U_ID]!);
      if (!u) continue;
      pose(u, f, o, c.refs, ro);
      w.units.push(u);
    }
    // A unit the clip knows but that is not there on this tick (not yet called up, or gone) is not drawn.
    for (const u of this.units.values()) {
      if (w.units.includes(u)) continue;
      u.alive = false;
      u.removed = true;
    }

    w.projectiles.length = 0;
    const sf = c.shots, sb = frame * c.shotRoom * SF;
    for (let i = 0; i < c.shotCount[frame]!; i++) {
      const o = sb + i * SF;
      const id = sf[o + S_ID]!;
      let p = this.shots.get(id);
      if (!p) {
        const base = this.clip.shotCast.get(id);
        if (!base) continue;
        p = cloneState(base);
        this.shots.set(id, p);
      }
      p.pos.x = sf[o + S_X]!;
      p.pos.y = sf[o + S_X + 1]!;
      p.pos.z = sf[o + S_X + 2]!;
      p.prevPos.x = sf[o + S_PX]!;
      p.prevPos.y = sf[o + S_PX + 1]!;
      p.prevPos.z = sf[o + S_PX + 2]!;
      p.dir.x = sf[o + S_DX]!;
      p.dir.y = sf[o + S_DX + 1]!;
      p.dir.z = sf[o + S_DX + 2]!;
      p.speed = sf[o + S_SPEED]!;
      p.dieTick = sf[o + S_DIE]!;
      w.projectiles.push(p);
    }

    const scene = c.scenery[frame]!;
    fill(w.strikes, scene.strikes);
    fill(w.zones, scene.zones);
    fill(w.barriers, scene.barriers);
    fill(w.draughts, scene.draughts);
    w.index();
  }

  /** The objective as it stood on frame `frame`. */
  objective(frame: number): ObjectiveView | null {
    return this.clip.frames.objective[frame] ?? null;
  }
}

const fill = <T>(into: T[], from: readonly T[]): void => {
  into.length = 0;
  for (const item of from) into.push(item);
};

/** Puts a unit where it stood, as it was, on a recorded tick. */
const pose = (u: Unit, f: Float32Array, o: number, refs: readonly unknown[], ro: number): void => {
  u.pos.x = f[o + U_X]!;
  u.pos.y = f[o + U_X + 1]!;
  u.pos.z = f[o + U_X + 2]!;
  u.prevPos.x = f[o + U_PX]!;
  u.prevPos.y = f[o + U_PX + 1]!;
  u.prevPos.z = f[o + U_PX + 2]!;
  u.vel.x = f[o + U_VX]!;
  u.vel.y = f[o + U_VX + 1]!;
  u.vel.z = f[o + U_VX + 2]!;
  u.yaw = f[o + U_YAW]!;
  u.pitch = f[o + U_PITCH]!;
  u.hp = f[o + U_HP]!;
  u.maxHp = f[o + U_MAXHP]!;
  u.shield = f[o + U_SHIELD]!;
  u.height = f[o + U_HEIGHT]!;
  u.radius = f[o + U_RADIUS]!;
  u.respawnTick = f[o + U_RESPAWN]!;
  u.frozenUntil = f[o + U_FROZEN]!;
  u.stunnedUntil = f[o + U_STUNNED]!;
  u.knockUntil = f[o + U_KNOCK]!;
  u.team = f[o + U_TEAM]!;
  u.lastDamagedTick = f[o + U_HURT]!;
  const flags = f[o + U_FLAGS]!;
  u.alive = (flags & F_ALIVE) !== 0;
  u.grounded = (flags & F_GROUNDED) !== 0;
  u.removed = (flags & F_REMOVED) !== 0;
  u.effects = refs[ro + R_EFFECTS] as Effect[];
  u.shields = refs[ro + R_SHIELDS] as Shield[];
  u.rootAbility = refs[ro + R_ROOT] as string;
  const h = u.hero;
  if (h) {
    h.charging = (flags & F_CHARGING) !== 0;
    h.targeting = (flags & F_TARGETING) !== 0;
    h.ultLocked = (flags & F_ULT_LOCKED) !== 0;
    h.airLock = (flags & F_AIR_LOCK) !== 0;
    h.climb = (flags & F_CLIMB) !== 0 ? CLIMBING : null;
    h.charge = f[o + U_CHARGE]!;
    h.ult = f[o + U_ULT]!;
    h.gauge = f[o + U_GAUGE]!;
    if (h.cooldown) h.cooldown.alt = f[o + U_ALT]!;
    if ((flags & F_TARGET) !== 0) {
      h.targetPos ??= { x: 0, y: 0, z: 0 };
      h.targetPos.x = f[o + U_TX]!;
      h.targetPos.y = f[o + U_TX + 1]!;
      h.targetPos.z = f[o + U_TX + 2]!;
    } else h.targetPos = null;
    h.dash = refs[ro + R_DASH] as Dash | null;
    h.stance = refs[ro + R_STANCE] as string;
  }
  if (u.summon) u.summon.endTick = f[o + U_END]!;
};
