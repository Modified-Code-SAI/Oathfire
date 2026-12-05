// The promise the snapshot coder makes is that whatever the rules keep on a thing arrives on a player's page, with
// no rule written for it. So here it is given things nobody wrote rules for: made-up entries whose shape changes
// every tick in every way (values come and go, turn into objects, empty objects, vectors, lists, nothing), sent to
// players who join at different times, and to one whose own unit keeps changing. After every tick each player's
// decoder must hold exactly what was sent: nothing missing, nothing left over, nothing different beyond the
// rounding the rules allow for a unit that is not the player's own.

import { describe, expect, it } from 'vitest';
import { policyFor } from './policy';
import { SnapshotDecoder, SnapshotEncoder, SnapshotTables } from './snapshot';
import { type Plain, isContainer, isOpaque, isPlainObject, isVec3, statesEqual } from './state';
import { ByteReader, ByteWriter, MAX_ZIGZAG } from './wire';

const seeded = (seed: number): (() => number) => {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

/** Makes entries up and changes them. `keys` are the names values go by, at any depth. */
const maker = (rnd: () => number, keys: readonly string[]) => {
  const int = (n: number): number => Math.floor(rnd() * n);
  const of = <T>(list: readonly T[]): T => list[int(list.length)]!;
  const leaf = (): unknown => {
    switch (int(14)) {
      case 0: return null;
      case 1: return rnd() < 0.5;
      case 2: return int(300) - 100;
      case 3: return (rnd() - 0.5) * 1e6;
      case 4: return of([NaN, Infinity, -Infinity, -0, 0, 1e300, 2 ** 53, 0.1 + 0.2]);
      case 5: return of(['', 'frostRing', 'a longer string with spaces', 'ünïcödé ✓', 'x'.repeat(int(40))]);
      case 6: return { x: rnd() * 100, y: rnd() * 10, z: rnd() * -100 };
      case 7: return { x: of([NaN, 1e300, 1]), y: 0, z: -0 };
      case 8: return Array.from({ length: int(4) }, () => int(10));
      case 9: return new Set(Array.from({ length: int(4) }, () => int(10)));
      case 10: return new Map(Array.from({ length: int(3) }, () => [of(keys), int(10)] as const));
      case 11: return {};
      case 12: return [{ x: 1, y: 2, z: 3 }, null, 'mixed', [1, [2]]];
      default: return rnd() * 6 - 3;
    }
  };
  const tree = (depth: number): Plain => {
    const out: Plain = {};
    for (let i = int(4); i >= 0; i--) out[of(keys)] = depth < 3 && rnd() < 0.35 ? tree(depth + 1) : leaf();
    return out;
  };
  const change = (obj: Plain, depth: number): void => {
    for (let i = int(3); i >= 0; i--) {
      const key = of(keys);
      const now = obj[key];
      const how = int(10);
      if (how === 0) delete obj[key];
      else if (how === 1) obj[key] = undefined;
      else if (how <= 3 && isPlainObject(now) && !isVec3(now)) change(now, depth + 1);
      else if (how === 4 && depth < 3) obj[key] = tree(depth + 1);
      else if (how === 5 && isVec3(now)) now.x += rnd() - 0.5;
      else if (how === 6 && typeof now === 'number') obj[key] = now + (rnd() - 0.5) * 3;
      else obj[key] = leaf();
    }
  };
  return { int, tree, change };
};

const roundable = (v: number, quant: number): boolean => Number.isFinite(v) && Math.abs(v * quant) < MAX_ZIGZAG / 4;
const sameNumber = (a: number, b: unknown): boolean => typeof b === 'number' && (a === b || Object.is(a, b));

/** True if something in `real` is sent to a player who does (`own`) or does not own the entry. */
const anythingSent = (list: string, real: unknown, path: string[], own: boolean): boolean => {
  const policy = policyFor(list, path);
  if (real === undefined || isOpaque(real) || policy.skip || (policy.ownerOnly && !own)) return false;
  if (!isPlainObject(real) || isVec3(real)) return true;
  let keys = 0;
  for (const key in real) {
    keys++;
    path.push(key);
    const sent = anythingSent(list, real[key], path, own);
    path.pop();
    if (sent) return true;
  }
  // An object with nothing to send in it goes as an empty one, unless some of it is kept for its owner alone.
  return keys === 0 || !hasOwnerOnly(list, real, path);
};

const hasOwnerOnly = (list: string, real: Plain, path: string[]): boolean => {
  for (const key in real) {
    const v = real[key];
    if (v === undefined || isOpaque(v)) continue;
    path.push(key);
    const policy = policyFor(list, path);
    const found = !policy.skip && (policy.ownerOnly === true || (isPlainObject(v) && !isVec3(v) && hasOwnerOnly(list, v, path)));
    path.pop();
    if (found) return true;
  }
  return false;
};

/** Where what a decoder holds (`got`) differs from what was sent (`real`), or null if it does not. */
const differs = (list: string, real: unknown, got: unknown, path: string[], own: boolean): string | null => {
  const where = path.join('.');
  const policy = policyFor(list, path);
  if (policy.skip) return null;
  // The entry itself is always held, whatever is in it.
  if (path.length > 0 && !anythingSent(list, real, path, own)) {
    // Nothing of it is sent. What is held must be nothing, or what is left of an object: an empty one.
    const empty = got === undefined || (isPlainObject(got) && Object.keys(got).length === 0 && isPlainObject(real));
    return empty ? null : `${where}: left over ${JSON.stringify(got)}`;
  }
  const quant = own ? 0 : (policy.quant ?? 0);
  if (typeof real === 'number') {
    if (quant > 0 && roundable(real, quant)) return typeof got === 'number' && Math.abs(real - got) <= 0.5 / quant + 1e-9 ? null : `${where}: ${real} against ${String(got)}`;
    return sameNumber(real, got) ? null : `${where}: ${real} against ${String(got)}`;
  }
  if (real === null || typeof real !== 'object') return real === got ? null : `${where}: ${String(real)} against ${String(got)}`;
  if (isVec3(real)) {
    if (!isVec3(got)) return `${where}: a vector against ${JSON.stringify(got)}`;
    if (quant > 0 && roundable(real.x, quant) && roundable(real.y, quant) && roundable(real.z, quant)) {
      const off = Math.max(Math.abs(real.x - got.x), Math.abs(real.y - got.y), Math.abs(real.z - got.z));
      return off <= 0.5 / quant + 1e-9 ? null : `${where}: a vector ${off} out`;
    }
    return sameNumber(real.x, got.x) && sameNumber(real.y, got.y) && sameNumber(real.z, got.z) ? null : `${where}: ${JSON.stringify(real)} against ${JSON.stringify(got)}`;
  }
  if (isContainer(real)) return isContainer(got) && statesEqual(real, got) ? null : `${where}: a list that differs`;
  if (!isPlainObject(got)) return `${where}: an object against ${JSON.stringify(got)}`;
  const r = real as Plain;
  for (const key in r) {
    path.push(key);
    const d = differs(list, r[key], got[key], path, own);
    path.pop();
    if (d) return d;
  }
  for (const key in got) {
    if (key in r) continue;
    path.push(key);
    const skipped = policyFor(list, path).skip;
    path.pop();
    if (!skipped) return `${where}.${key}: left over ${JSON.stringify(got[key])}`;
  }
  return null;
};

/**
 * Plays `rounds` made-up matches of `ticks` ticks in the list `name`, and returns the first difference found
 * between what a player's decoder holds and what was sent, or null.
 */
const play = (name: string, keys: readonly string[], seed: number, rounds: number, ticks: number): string | null => {
  const rnd = seeded(seed);
  const { int, tree, change } = maker(rnd, keys);
  for (let round = 0; round < rounds; round++) {
    const tables = new SnapshotTables();
    const list: (Plain & { id: number })[] = [];
    const players = [0, 1, 2].map((n) => ({ encoder: new SnapshotEncoder(), decoder: new SnapshotDecoder(), from: n === 2 ? 20 + int(40) : 0, own: 0 }));
    let nextId = 1;
    for (let tick = 0; tick < ticks; tick++) {
      if (list.length < 6 && rnd() < 0.3) list.push({ ...tree(0), id: nextId++ });
      if (list.length > 0 && rnd() < 0.08) list.splice(int(list.length), 1);
      for (const entry of list) {
        if (rnd() >= 0.7) continue;
        const { id } = entry;
        change(entry, 0);
        entry.id = id;
      }
      // The first player owns one of the entries, and now and then another, or none: a change of team does that.
      if (rnd() < 0.1) players[0]!.own = list.length > 0 && rnd() < 0.8 ? list[int(list.length)]!.id : 0;
      tables.beginTick();
      for (const p of players) {
        if (tick < p.from) continue;
        const w = new ByteWriter();
        p.encoder.writeLists(w, tables, [{ name, list }], p.own);
        const r = new ByteReader(w.finish());
        p.decoder.readLists(r);
        if (r.remaining !== 0) return `seed ${seed} round ${round} tick ${tick}: ${r.remaining} bytes left unread`;
        const got = p.decoder.items(name);
        if (got.size !== list.length) return `seed ${seed} round ${round} tick ${tick}: ${got.size} entries held of ${list.length} sent`;
        for (const entry of list) {
          const mine = got.get(entry.id);
          const d = mine ? differs(name, entry, mine, [], name === 'units' && entry.id === p.own) : 'the entry is missing';
          if (d) return `seed ${seed} round ${round} tick ${tick} player ${players.indexOf(p)} entry ${entry.id}: ${d}`;
        }
      }
    }
  }
  return null;
};

describe('whatever shape the rules give a thing', () => {
  it('arrives as it is, in a list nobody wrote rules for', () => {
    const keys = ['a', 'b', 'c', 'd', 'pos', 'vel', 'hero', 'x', 'y', 'z'];
    for (const seed of [1, 2, 3]) expect(play('things', keys, seed, 60, 100)).toBeNull();
  });

  it('arrives as it is for a unit: exactly for its owner, rounded for everyone else, whoever owns it now', () => {
    // Names the rules for units know, some rounded and some kept for the owner alone, among ones they do not.
    const keys = ['pos', 'vel', 'yaw', 'pitch', 'hero', 'charge', 'gauge', 'ult', 'kit', 'cooldown', 'spawn', 'targetPos', 'lastControlTick', 'a', 'b'];
    for (const seed of [4, 5, 6]) expect(play('units', keys, seed, 60, 100)).toBeNull();
  });
});
