// Packs the state of a rules world into a few hundred bytes per tick, and
// unpacks it again.
//
// Every value inside an entry (a unit, a projectile...) is found by walking the
// entry as plain data, and is given a small number the first time it is seen.
// Each tick the server sends a player only the values that changed since the
// last message to that player. The connection delivers every message in order,
// so "what changed since the last message" is always enough to stay in step.
//
// A player's own hero is sent exactly. Everything else may be rounded or
// trimmed as policy.ts says.

import { type Policy, policyFor } from './policy';
import {
  type EntityList,
  type Plain,
  cloneState,
  isContainer,
  isPlainObject,
  isVec3,
  statesEqual,
} from './state';
import { type RaidWireFrame, RaidWireDecoder, RaidWireEncoder } from './raidWire';
import { ABSENT, TAG, ValueReader, ValueWriter } from './value';
import { type ByteReader, ByteWriter, MAX_ZIGZAG } from './wire';

/** Magic byte introducing an optional trailing Raid/Hazard/Oath binary section in Protocol v4 snapshots. */
export const RAID_SECTION_MAGIC = 0x52;

/** Numbers every value path inside the entries of one list. */
export class PathTable {
  readonly parent: number[] = [];
  readonly key: string[] = [];
  /** The full path to each numbered value. */
  readonly keys: string[][] = [];
  readonly policy: Policy[] = [];
  private readonly children: Map<string, number>[] = [];
  private readonly roots = new Map<string, number>();

  constructor(readonly list: string) {}

  get size(): number {
    return this.key.length;
  }

  add(parent: number, key: string): number {
    if (parent >= this.key.length) throw new RangeError('Unknown parent path');
    const id = this.key.length;
    const keys = parent < 0 ? [key] : [...this.keys[parent]!, key];
    this.parent.push(parent);
    this.key.push(key);
    this.keys.push(keys);
    this.policy.push(policyFor(this.list, keys));
    this.children.push(new Map());
    (parent < 0 ? this.roots : this.children[parent]!).set(key, id);
    return id;
  }

  child(parent: number, key: string): number {
    return (parent < 0 ? this.roots : this.children[parent]!).get(key) ?? this.add(parent, key);
  }
}

/** One entry laid out flat: the numbered paths that hold a value, and those values. */
interface Flat {
  ids: number[];
  vals: unknown[];
}

const flatten = (table: PathTable, obj: Plain, parent: number, out: Flat, depth: number): void => {
  if (depth > 12) throw new Error(`State in "${table.list}" is nested too deeply. Refer to other units by id.`);
  for (const key in obj) {
    const v = obj[key];
    if (v === undefined || typeof v === 'function') continue;
    const id = table.child(parent, key);
    if (table.policy[id]!.skip) continue;
    if (v !== null && typeof v === 'object') {
      if (isVec3(v) || isContainer(v)) {
        out.ids.push(id);
        out.vals.push(v);
      } else if (isPlainObject(v)) {
        // An object with nothing in it to send, empty or holding only what is never sent, goes as an empty one:
        // it is there, and must be there on the other side.
        const before = out.ids.length;
        flatten(table, v, id, out, depth + 1);
        if (out.ids.length === before) {
          out.ids.push(id);
          out.vals.push(v);
        }
      }
      // Anything else is opaque and is not sent.
    } else {
      out.ids.push(id);
      out.vals.push(v);
    }
  }
};

/** State shared by every player's encoder in one match. */
export class SnapshotTables {
  private readonly tables = new Map<string, PathTable>();
  private readonly cache = new Map<object, Flat>();

  table(list: string): PathTable {
    let t = this.tables.get(list);
    if (!t) {
      t = new PathTable(list);
      this.tables.set(list, t);
    }
    return t;
  }

  /** Call once per tick, before encoding for anyone. */
  beginTick(): void {
    this.cache.clear();
  }

  flat(table: PathTable, entity: object): Flat {
    let f = this.cache.get(entity);
    if (!f) {
      f = { ids: [], vals: [] };
      flatten(table, entity as Plain, -1, f, 0);
      this.cache.set(entity, f);
    }
    return f;
  }
}

/**
 * A rounded number as last sent. Kept apart from an exact one, which is a bare number: a unit a player owned and
 * was sent exactly may carry on as someone else's, as the hero left behind on a change of team does, and its first
 * rounded word must then be sent whole, as the other side expects, not as a step from the exact one.
 */
class QNum {
  constructor(public q: number) {}
}

/** A rounded vector as last sent. */
class QVec {
  constructor(
    public x: number,
    public y: number,
    public z: number,
  ) {}
}

/** An exact vector as last sent. */
class XVec {
  constructor(
    public x: number,
    public y: number,
    public z: number,
  ) {}
}

/** A number that could not be rounded (not finite), as last sent. */
class Raw {
  constructor(public v: number) {}
}

const EMPTY = Symbol('empty object');

const FORM_TAGGED = 0;
const FORM_QUANT = 1;
const FORM_QUANT_VEC = 2;

const canRound = (v: number, quant: number): boolean => Number.isFinite(v) && Math.abs(v * quant) < MAX_ZIGZAG / 4;

interface SentList {
  paths: number;
  entries: Map<number, Map<number, unknown>>;
}

export interface OutgoingEvent {
  /** The unit whose action produced the event, or 0. */
  cause: number;
  /** How many ticks before this message's tick it happened. */
  back: number;
  ev: unknown;
}

/** One per connected player: remembers what that player has been sent. */
export class SnapshotEncoder {
  private readonly values = new ValueWriter();
  private readonly sent = new Map<string, SentList>();
  private readonly records = new ByteWriter(1024);
  private readonly leaves = new ByteWriter(256);
  private readonly absents = new ByteWriter(64);
  private readonly present = new Set<number>();
  private readonly flats: Flat[] = [];
  private readonly shown: { id: number }[] = [];

  /**
   * Writes what changed in `lists` since the last call. `ownUnit` is the id of
   * the unit this player controls (0 for none). `hidden` leaves entries out.
   */
  writeLists(
    w: ByteWriter,
    tables: SnapshotTables,
    lists: readonly EntityList[],
    ownUnit: number,
    hidden?: (list: string, entity: { id: number }) => boolean,
  ): void {
    w.varint(lists.length);
    for (const { name, list } of lists) {
      this.values.string(w, name);
      const table = tables.table(name);
      let state = this.sent.get(name);
      if (!state) {
        state = { paths: 0, entries: new Map() };
        this.sent.set(name, state);
      }

      // Laying the entries flat may number new paths, which must go out first.
      const { flats, shown, present } = this;
      flats.length = 0;
      shown.length = 0;
      present.clear();
      for (const entity of list) {
        if (typeof entity?.id !== 'number' || hidden?.(name, entity)) continue;
        shown.push(entity);
        flats.push(tables.flat(table, entity));
        present.add(entity.id);
      }

      w.varint(table.size - state.paths);
      for (let i = state.paths; i < table.size; i++) {
        w.varint(table.parent[i]! + 1);
        this.values.string(w, table.key[i]!);
      }
      state.paths = table.size;

      let gone = 0;
      for (const id of state.entries.keys()) if (!present.has(id)) gone++;
      w.varint(gone);
      if (gone > 0) {
        for (const id of [...state.entries.keys()]) {
          if (present.has(id)) continue;
          w.varint(id);
          state.entries.delete(id);
        }
      }

      const records = this.records;
      records.reset();
      let count = 0;
      for (let i = 0; i < shown.length; i++) {
        const id = shown[i]!.id;
        let entry = state.entries.get(id);
        const isNew = !entry;
        if (!entry) {
          entry = new Map();
          state.entries.set(id, entry);
        }
        const n = this.diff(table, flats[i]!, entry, name === 'units' && id === ownUnit);
        if (n === 0 && !isNew) continue;
        records.varint(id);
        records.varint(n * 2 + (isNew ? 1 : 0));
        records.append(this.absents);
        records.append(this.leaves);
        count++;
      }
      w.varint(count);
      w.append(records);
    }
  }

  /** Fills `absents` and `leaves` with one entry's changes and returns how many there are. */
  private diff(table: PathTable, flat: Flat, entry: Map<number, unknown>, exact: boolean): number {
    const { leaves, absents, values } = this;
    leaves.reset();
    absents.reset();
    let n = 0;
    let visited = 0;
    const { ids, vals } = flat;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]!;
      const policy = table.policy[id]!;
      if (policy.ownerOnly && !exact) continue;
      visited++;
      const v = vals[i];
      const prev = entry.get(id);
      const quant = exact ? 0 : (policy.quant ?? 0);

      if (typeof v === 'number') {
        if (quant > 0 && canRound(v, quant)) {
          const q = Math.round(v * quant);
          if (prev instanceof QNum) {
            if (prev.q === q) continue;
            leaves.varint(id * 4 + FORM_QUANT);
            leaves.zigzag(q - prev.q);
            prev.q = q;
          } else {
            leaves.varint(id * 4 + FORM_QUANT);
            leaves.zigzag(q);
            entry.set(id, new QNum(q));
          }
        } else if (quant > 0) {
          if (prev instanceof Raw && Object.is(prev.v, v)) continue;
          leaves.varint(id * 4 + FORM_TAGGED);
          values.number(leaves, v, false);
          entry.set(id, new Raw(v));
        } else {
          if (prev === v || (v !== v && prev !== prev && typeof prev === 'number')) continue;
          leaves.varint(id * 4 + FORM_TAGGED);
          values.number(leaves, v, false);
          entry.set(id, v);
        }
      } else if (v === null || typeof v !== 'object') {
        if (prev === v) continue;
        leaves.varint(id * 4 + FORM_TAGGED);
        values.value(leaves, v, false);
        entry.set(id, v);
      } else if (isVec3(v)) {
        if (quant > 0 && canRound(v.x, quant) && canRound(v.y, quant) && canRound(v.z, quant)) {
          const qx = Math.round(v.x * quant), qy = Math.round(v.y * quant), qz = Math.round(v.z * quant);
          let base: QVec;
          let mask: number;
          if (prev instanceof QVec) {
            base = prev;
            mask = (qx !== prev.x ? 1 : 0) | (qy !== prev.y ? 2 : 0) | (qz !== prev.z ? 4 : 0);
            if (mask === 0) continue;
          } else {
            base = new QVec(0, 0, 0);
            mask = 7;
            entry.set(id, base);
          }
          leaves.varint(id * 4 + FORM_QUANT_VEC);
          leaves.u8(mask);
          if (mask & 1) leaves.zigzag(qx - base.x);
          if (mask & 2) leaves.zigzag(qy - base.y);
          if (mask & 4) leaves.zigzag(qz - base.z);
          base.x = qx;
          base.y = qy;
          base.z = qz;
        } else {
          if (prev instanceof XVec) {
            if (prev.x === v.x && prev.y === v.y && prev.z === v.z) continue;
            prev.x = v.x;
            prev.y = v.y;
            prev.z = v.z;
          } else entry.set(id, new XVec(v.x, v.y, v.z));
          leaves.varint(id * 4 + FORM_TAGGED);
          values.vec3(leaves, v.x, v.y, v.z, false);
        }
      } else if (isContainer(v)) {
        if (prev !== undefined && isContainer(prev) && statesEqual(prev, v)) continue;
        leaves.varint(id * 4 + FORM_TAGGED);
        values.value(leaves, v, false);
        entry.set(id, cloneState(v));
      } else {
        if (prev === EMPTY) continue;
        leaves.varint(id * 4 + FORM_TAGGED);
        leaves.u8(TAG.EMPTY_OBJECT);
        entry.set(id, EMPTY);
      }
      n++;
    }

    // A value that was sent before and is no longer there must be taken away
    // on the other side, before anything new is put in its place.
    if (visited !== entry.size) {
      const present = new Set<number>();
      for (let i = 0; i < ids.length; i++) {
        if (!table.policy[ids[i]!]!.ownerOnly || exact) present.add(ids[i]!);
      }
      for (const id of [...entry.keys()]) {
        if (present.has(id)) continue;
        absents.varint(id * 4 + FORM_TAGGED);
        absents.u8(TAG.ABSENT);
        entry.delete(id);
        n++;
      }
    }
    return n;
  }

  writeEvents(w: ByteWriter, events: readonly OutgoingEvent[]): void {
    w.varint(events.length);
    for (const e of events) {
      w.varint(e.cause);
      w.varint(e.back);
      this.values.value(w, e.ev, true);
    }
  }

  private readonly raidEncoder = new RaidWireEncoder();

  /**
   * Appends the optional Protocol v4 binary Raid/Hazard/Oath section after snapshot events.
   * Writes zero bytes when `frame` is null or omitted so 5v5 snapshots keep their exact byte size.
   */
  writeRaid(w: ByteWriter, frame: RaidWireFrame | null | undefined): void {
    if (!frame) return;
    w.u8(RAID_SECTION_MAGIC);
    this.raidEncoder.write(w, frame);
  }
}

export interface IncomingEvent {
  cause: number;
  back: number;
  ev: Plain;
}

interface DecodedList {
  table: PathTable;
  items: Map<number, Plain>;
  rounded: Map<number, Map<number, number | QVec>>;
}

export interface DecodeHooks {
  added?(list: string, entry: Plain): void;
  removed?(list: string, entry: Plain): void;
}

/** Rebuilds entries from what a `SnapshotEncoder` wrote. */
export class SnapshotDecoder {
  readonly lists = new Map<string, DecodedList>();
  /** Latest decoded Protocol v4 Raid/Hazard/Oath binary section, or null when absent. */
  raid: RaidWireFrame | null = null;
  private values = new ValueReader();
  private readonly raidDecoder = new RaidWireDecoder();
  /** True from `restart` until the next message has been read. */
  private restarting = false;

  /**
   * Starts reading a stream that begins again from nothing: what a new connection to the same match is sent, by an
   * encoder of its own. Its first message says everything there is. The entries already known stay the same
   * objects, filled afresh, so that whatever is kept with them carries on; any it leaves out are gone.
   */
  restart(): void {
    this.values = new ValueReader();
    this.raidDecoder.reset();
    this.raid = null;
    for (const [name, l] of this.lists) {
      l.table = new PathTable(name);
      l.rounded.clear();
    }
    this.restarting = true;
  }

  items(list: string): Map<number, Plain> {
    return this.list(list).items;
  }

  private list(name: string): DecodedList {
    let l = this.lists.get(name);
    if (!l) {
      l = { table: new PathTable(name), items: new Map(), rounded: new Map() };
      this.lists.set(name, l);
    }
    return l;
  }

  readLists(r: ByteReader, hooks?: DecodeHooks): void {
    const restarting = this.restarting;
    this.restarting = false;
    const seen = restarting ? new Map<string, Set<number>>() : null;
    const listCount = r.varint();
    for (let li = 0; li < listCount; li++) {
      const name = this.values.string(r);
      const l = this.list(name);
      const { table, items, rounded } = l;
      const these = new Set<number>();
      seen?.set(name, these);

      const newPaths = r.varint();
      for (let i = 0; i < newPaths; i++) {
        const parent = r.varint() - 1;
        table.add(parent, this.values.string(r));
      }

      const gone = r.varint();
      for (let i = 0; i < gone; i++) {
        const id = r.varint();
        const entry = items.get(id);
        items.delete(id);
        rounded.delete(id);
        if (entry) hooks?.removed?.(name, entry);
      }

      const count = r.varint();
      for (let i = 0; i < count; i++) {
        const id = r.varint();
        const header = r.varint();
        const isNew = (header & 1) === 1;
        const n = Math.floor(header / 2);
        let entry = items.get(id);
        let acc = rounded.get(id);
        if (seen && entry) {
          // Known before the stream began again: the same thing, filled afresh. What is kept with it besides
          // (where it was drawn a moment ago) stays.
          these.add(id);
          for (const key of Object.keys(entry)) if (key !== 'id' && key !== 'prevPos') delete entry[key];
          acc = new Map();
          rounded.set(id, acc);
          for (let k = 0; k < n; k++) this.readLeaf(r, table, entry, acc);
          continue;
        }
        const fresh = isNew || !entry;
        if (fresh || !entry || !acc) {
          entry = { id };
          acc = new Map();
          items.set(id, entry);
          rounded.set(id, acc);
        }
        these.add(id);
        for (let k = 0; k < n; k++) this.readLeaf(r, table, entry, acc);
        if (fresh) hooks?.added?.(name, entry);
      }
    }
    if (!seen) return;
    // Whatever the first message of the new stream leaves out is no longer there.
    for (const [name, l] of this.lists) {
      const these = seen.get(name);
      for (const [id, entry] of l.items) {
        if (these?.has(id)) continue;
        l.items.delete(id);
        l.rounded.delete(id);
        hooks?.removed?.(name, entry);
      }
    }
  }

  private readLeaf(r: ByteReader, table: PathTable, entry: Plain, acc: Map<number, number | QVec>): void {
    const head = r.varint();
    const form = head % 4;
    const id = (head - form) / 4;
    const keys = table.keys[id];
    if (!keys) throw new RangeError('Unknown value path');
    const last = keys.length - 1;

    if (form === FORM_TAGGED) {
      const v = this.values.value(r);
      acc.delete(id);
      if (v === ABSENT) {
        takeAway(entry, keys, 0);
        return;
      }
      parentOf(entry, keys)[keys[last]!] = v;
      return;
    }

    const quant = table.policy[id]!.quant;
    if (!quant) throw new RangeError('Rounded value on an exact path');
    if (form === FORM_QUANT) {
      const before = acc.get(id);
      const q = (typeof before === 'number' ? before : 0) + r.zigzag();
      acc.set(id, q);
      parentOf(entry, keys)[keys[last]!] = q / quant;
      return;
    }
    if (form === FORM_QUANT_VEC) {
      const mask = r.u8();
      let q = acc.get(id);
      if (!(q instanceof QVec)) {
        q = new QVec(0, 0, 0);
        acc.set(id, q);
      }
      if (mask & 1) q.x += r.zigzag();
      if (mask & 2) q.y += r.zigzag();
      if (mask & 4) q.z += r.zigzag();
      const parent = parentOf(entry, keys);
      const now = parent[keys[last]!];
      if (isPlainObject(now)) {
        now.x = q.x / quant;
        now.y = q.y / quant;
        now.z = q.z / quant;
      } else parent[keys[last]!] = { x: q.x / quant, y: q.y / quant, z: q.z / quant };
      return;
    }
    throw new RangeError('Unknown value form');
  }

  readEvents(r: ByteReader): IncomingEvent[] {
    const n = r.varint();
    if (n > r.remaining) throw new RangeError('More events than the message can hold');
    const out: IncomingEvent[] = new Array(n);
    for (let i = 0; i < n; i++) {
      const cause = r.varint();
      const back = r.varint();
      out[i] = { cause, back, ev: this.values.value(r) as Plain };
    }
    return out;
  }

  /**
   * Reads the optional trailing Protocol v4 binary Raid/Hazard/Oath section if present.
   * Returns null cleanly on standard 5v5 snapshots that omit the section.
   */
  readRaid(r: ByteReader): RaidWireFrame | null {
    if (r.remaining <= 0) {
      this.raid = null;
      return null;
    }
    const magic = r.u8();
    if (magic !== RAID_SECTION_MAGIC) {
      throw new RangeError(`Unknown snapshot extension byte: ${magic}`);
    }
    const frame = this.raidDecoder.read(r);
    this.raid = frame;
    return frame;
  }
}

/**
 * Takes the value at a path away, and with it every object on the way that held nothing else: an object gone
 * from the server's world is told only as each of its values gone, and must not be left behind empty, where it
 * would pass for something still there. (One that is still there, empty, is sent as a value of its own, and is
 * put back after this.) True if anything was taken.
 */
const takeAway = (holder: Plain, keys: readonly string[], at: number): boolean => {
  const key = keys[at]!;
  if (at === keys.length - 1) {
    if (!(key in holder)) return false;
    delete holder[key];
    return true;
  }
  const next = holder[key];
  if (!isPlainObject(next) || !takeAway(next, keys, at + 1)) return false;
  for (const _ in next) return true;
  delete holder[key];
  return true;
};

/** The object that holds the last key of a path, creating objects on the way down. */
const parentOf = (entry: Plain, keys: readonly string[]): Plain => {
  let cur = entry;
  for (let i = 0; i < keys.length - 1; i++) {
    const next = cur[keys[i]!];
    if (isPlainObject(next)) cur = next;
    else {
      const made: Plain = {};
      cur[keys[i]!] = made;
      cur = made;
    }
  }
  return cur;
};
