// Generic handling of rules state as plain data.
//
// The netcode never lists the fields of a hero, a projectile or anything else.
// It walks whatever plain data the rules keep, so a new hero with new state
// travels over the network and rolls back correctly without changes here.
//
// The one convention this relies on: rules state is plain data. That means
// numbers, strings, booleans, null, plain objects, arrays, Sets and Maps.
// Anything else (a class instance such as a physics handle) is "opaque": it is
// left alone, never copied and never sent.

export type Plain = Record<string, unknown>;

export const isPlainObject = (v: unknown): v is Plain => {
  if (v === null || typeof v !== 'object') return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

/** True for an object that is exactly `{ x, y, z }` with number values. */
export const isVec3 = (v: unknown): v is { x: number; y: number; z: number } => {
  if (!isPlainObject(v)) return false;
  if (typeof v.x !== 'number' || typeof v.y !== 'number' || typeof v.z !== 'number') return false;
  let n = 0;
  for (const _ in v) n++;
  return n === 3;
};

/** True for values the netcode treats as a single unit: arrays, Sets and Maps. */
export const isContainer = (v: unknown): v is unknown[] | Set<unknown> | Map<unknown, unknown> =>
  Array.isArray(v) || v instanceof Set || v instanceof Map;

/** True for a value that is not plain data and so is skipped everywhere. */
export const isOpaque = (v: unknown): boolean => {
  if (v === null) return false;
  const t = typeof v;
  if (t === 'function' || t === 'symbol' || t === 'bigint') return true;
  if (t !== 'object') return false;
  return !isPlainObject(v) && !isContainer(v);
};

const MAX_DEPTH = 24;

const tooDeep = (): never => {
  throw new Error(
    'Rules state is nested too deeply to copy. State must be plain data; refer to other units by id, not by object.',
  );
};

/** A deep copy of plain data. Opaque values are dropped. */
export const cloneState = <T>(v: T, depth = 0): T => {
  if (v === null || typeof v !== 'object') return v;
  if (depth > MAX_DEPTH) tooDeep();
  if (Array.isArray(v)) {
    const out: unknown[] = new Array(v.length);
    for (let i = 0; i < v.length; i++) out[i] = isOpaque(v[i]) ? undefined : cloneState(v[i], depth + 1);
    return out as T;
  }
  if (v instanceof Set) {
    const out = new Set<unknown>();
    for (const item of v) if (!isOpaque(item)) out.add(cloneState(item, depth + 1));
    return out as T;
  }
  if (v instanceof Map) {
    const out = new Map<unknown, unknown>();
    for (const [k, item] of v) if (!isOpaque(item)) out.set(cloneState(k, depth + 1), cloneState(item, depth + 1));
    return out as T;
  }
  if (!isPlainObject(v)) return undefined as T;
  const out: Plain = {};
  for (const key in v) {
    const item = (v as Plain)[key];
    if (item === undefined || isOpaque(item)) continue;
    out[key] = cloneState(item, depth + 1);
  }
  return out as T;
};

/** True if an opaque value sits anywhere inside `v`. */
const holdsOpaque = (v: Plain, depth = 0): boolean => {
  if (depth > MAX_DEPTH) tooDeep();
  for (const key in v) {
    const item = v[key];
    if (isOpaque(item)) return true;
    if (isPlainObject(item) && holdsOpaque(item, depth + 1)) return true;
  }
  return false;
};

/**
 * Makes `target` hold the same plain data as `source`. `target` itself is
 * updated in place, so references to it stay good. Opaque values already on
 * it are kept, as are the keys named in `keep`. An object inside it is updated
 * in place only if it holds something opaque that must survive; otherwise it is
 * swapped for a fresh copy, which leaves alone anything it used to share (a
 * spawn point belonging to the map, say).
 */
export const restoreState = (target: Plain, source: Plain, keep?: ReadonlySet<string>, depth = 0): void => {
  if (depth > MAX_DEPTH) tooDeep();
  for (const key in target) {
    if (key in source) continue;
    if (keep?.has(key) || isOpaque(target[key])) continue;
    delete target[key];
  }
  for (const key in source) {
    if (keep?.has(key)) continue;
    const next = source[key];
    const now = target[key];
    if (isPlainObject(next) && isPlainObject(now) && holdsOpaque(now)) restoreState(now, next, undefined, depth + 1);
    else target[key] = cloneState(next, depth + 1);
  }
};

const numbersMatch = (a: number, b: number, tolerance: number): boolean => {
  if (a === b) return true;
  if (Number.isNaN(a) && Number.isNaN(b)) return true;
  return Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(a), Math.abs(b));
};

/**
 * Deep comparison of plain data. Numbers may differ by `tolerance` (relative
 * above 1, absolute below). Opaque values and the keys in `skip` are ignored.
 */
export const statesEqual = (
  a: unknown,
  b: unknown,
  tolerance = 0,
  skip?: ReadonlySet<string>,
  depth = 0,
): boolean => {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return numbersMatch(a, b, tolerance);
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (depth > MAX_DEPTH) tooDeep();
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!statesEqual(a[i], b[i], tolerance, undefined, depth + 1)) return false;
    return true;
  }
  if (a instanceof Set) {
    if (!(b instanceof Set) || a.size !== b.size) return false;
    // Sets of plain values, which is what rules state holds (ids, names).
    for (const item of a) if (!b.has(item)) return false;
    return true;
  }
  if (a instanceof Map) {
    if (!(b instanceof Map) || a.size !== b.size) return false;
    for (const [k, item] of a) {
      if (!b.has(k) || !statesEqual(item, b.get(k), tolerance, undefined, depth + 1)) return false;
    }
    return true;
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return isOpaque(a) && isOpaque(b);
  for (const key in a) {
    if (skip?.has(key)) continue;
    const va = a[key];
    if (va === undefined || isOpaque(va)) continue;
    if (!statesEqual(va, b[key], tolerance, undefined, depth + 1)) return false;
  }
  for (const key in b) {
    if (skip?.has(key) || key in a) continue;
    const vb = b[key];
    if (vb !== undefined && !isOpaque(vb)) return false;
  }
  return true;
};

export interface EntityList {
  name: string;
  list: { id: number }[];
}

/**
 * Finds the lists of things in a rules world: every array on it whose entries
 * carry a numeric `id` (units, projectiles, strikes and whatever comes later).
 * The list of events is not one of them. A list counts from the first time it
 * holds something, and `known` remembers it from then on, so pass the same set
 * on every call.
 */
export const entityLists = (world: object, known: Set<string>): EntityList[] => {
  const out: EntityList[] = [];
  const bag = world as Plain;
  for (const name of Object.keys(bag)) {
    if (name === 'events') continue;
    const value = bag[name];
    if (!Array.isArray(value)) continue;
    if (!known.has(name)) {
      const first = value[0] as { id?: unknown } | undefined;
      if (first === null || typeof first !== 'object' || typeof first.id !== 'number') continue;
      known.add(name);
    }
    out.push({ name, list: value as { id: number }[] });
  }
  return out;
};

/** The simple values on a rules world (its tick counter and the like), by name. */
export const captureCounters = (world: object): Record<string, number | string | boolean> => {
  const out: Record<string, number | string | boolean> = {};
  const bag = world as Plain;
  for (const name of Object.keys(bag)) {
    const value = bag[name];
    if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') out[name] = value;
  }
  return out;
};

export const restoreCounters = (world: object, counters: Record<string, number | string | boolean>): void => {
  const bag = world as Plain;
  for (const name in counters) bag[name] = counters[name];
};
