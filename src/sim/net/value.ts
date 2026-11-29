// A compact, self-describing encoding for any plain value: numbers, strings,
// arrays, Sets, Maps and objects. Strings and the key lists of objects are sent
// in full once and by number from then on, so a repeated event costs only its
// values.
//
// Both ends keep a dictionary. That works because the connection delivers every
// message, in order: the reader has always seen what the writer has seen.

import { isContainer, isPlainObject, isVec3 } from './state';
import { type ByteReader, type ByteWriter, MAX_ZIGZAG } from './wire';

/** Bytes below this are a whole number of that value. */
export const SMALL_INT_LIMIT = 0xc0;

export const TAG = {
  NULL: 0xc0,
  UNDEFINED: 0xc1,
  FALSE: 0xc2,
  TRUE: 0xc3,
  INT: 0xc4,
  F32: 0xc5,
  F64: 0xc6,
  STRING_REF: 0xc7,
  STRING_NEW: 0xc8,
  ARRAY: 0xc9,
  OBJECT_REF: 0xca,
  OBJECT_NEW: 0xcb,
  SET: 0xcc,
  MAP: 0xcd,
  /** Three 32-bit floats. Used where a little rounding is fine, such as effects. */
  VEC3_F32: 0xce,
  /** A flags byte, then x, y and z, each as a 32- or 64-bit float. */
  VEC3: 0xcf,
  /** Not a value: the key this would have set is removed instead. */
  ABSENT: 0xd0,
  EMPTY_OBJECT: 0xd1,
} as const;

/** The marker `readValue` returns for `TAG.ABSENT`. */
export const ABSENT: unique symbol = Symbol('absent');

const fitsF32 = (v: number): boolean => Math.fround(v) === v;

export class ValueWriter {
  private readonly strings = new Map<string, number>();
  private readonly shapes = new Map<string, number>();

  number(w: ByteWriter, v: number, lossy: boolean): void {
    if (Number.isInteger(v) && !Object.is(v, -0)) {
      if (v >= 0 && v < SMALL_INT_LIMIT) {
        w.u8(v);
        return;
      }
      if (Math.abs(v) <= MAX_ZIGZAG) {
        w.u8(TAG.INT);
        w.zigzag(v);
        return;
      }
    }
    if (lossy || fitsF32(v) || Number.isNaN(v)) {
      w.u8(TAG.F32);
      w.f32(v);
    } else {
      w.u8(TAG.F64);
      w.f64(v);
    }
  }

  string(w: ByteWriter, s: string): void {
    const known = this.strings.get(s);
    if (known !== undefined) {
      w.u8(TAG.STRING_REF);
      w.varint(known);
      return;
    }
    this.strings.set(s, this.strings.size);
    w.u8(TAG.STRING_NEW);
    w.string(s);
  }

  vec3(w: ByteWriter, x: number, y: number, z: number, lossy: boolean): void {
    if (lossy) {
      w.u8(TAG.VEC3_F32);
      w.f32(x);
      w.f32(y);
      w.f32(z);
      return;
    }
    const wide = (fitsF32(x) ? 0 : 1) | (fitsF32(y) ? 0 : 2) | (fitsF32(z) ? 0 : 4);
    w.u8(TAG.VEC3);
    w.u8(wide);
    if (wide & 1) w.f64(x);
    else w.f32(x);
    if (wide & 2) w.f64(y);
    else w.f32(y);
    if (wide & 4) w.f64(z);
    else w.f32(z);
  }

  /**
   * Writes any plain value. With `lossy`, fractions are rounded to 32-bit
   * floats, which halves the size of positions and directions.
   */
  value(w: ByteWriter, v: unknown, lossy = false): void {
    if (v === null) w.u8(TAG.NULL);
    else if (v === undefined) w.u8(TAG.UNDEFINED);
    else if (typeof v === 'number') this.number(w, v, lossy);
    else if (typeof v === 'boolean') w.u8(v ? TAG.TRUE : TAG.FALSE);
    else if (typeof v === 'string') this.string(w, v);
    else if (isVec3(v)) this.vec3(w, v.x, v.y, v.z, lossy);
    else if (Array.isArray(v)) {
      w.u8(TAG.ARRAY);
      w.varint(v.length);
      for (const item of v) this.value(w, item, lossy);
    } else if (v instanceof Set) {
      w.u8(TAG.SET);
      w.varint(v.size);
      for (const item of v) this.value(w, item, lossy);
    } else if (v instanceof Map) {
      w.u8(TAG.MAP);
      w.varint(v.size);
      for (const [k, item] of v) {
        this.value(w, k, lossy);
        this.value(w, item, lossy);
      }
    } else if (isPlainObject(v)) this.object(w, v, lossy);
    else w.u8(TAG.UNDEFINED); // Opaque values are not sent.
  }

  private object(w: ByteWriter, v: Record<string, unknown>, lossy: boolean): void {
    const keys: string[] = [];
    for (const key in v) {
      const item = v[key];
      if (item === undefined) continue;
      if (typeof item === 'object' && item !== null && !isPlainObject(item) && !isContainer(item)) continue;
      if (typeof item === 'function') continue;
      keys.push(key);
    }
    if (keys.length === 0) {
      w.u8(TAG.EMPTY_OBJECT);
      return;
    }
    const shapeKey = keys.join('\u0000');
    const known = this.shapes.get(shapeKey);
    if (known !== undefined) {
      w.u8(TAG.OBJECT_REF);
      w.varint(known);
    } else {
      this.shapes.set(shapeKey, this.shapes.size);
      w.u8(TAG.OBJECT_NEW);
      w.varint(keys.length);
      for (const key of keys) this.string(w, key);
    }
    for (const key of keys) this.value(w, v[key], lossy);
  }
}

export class ValueReader {
  private readonly strings: string[] = [];
  private readonly shapes: string[][] = [];

  string(r: ByteReader): string {
    const tag = r.u8();
    if (tag === TAG.STRING_REF) return this.knownString(r.varint());
    if (tag === TAG.STRING_NEW) return this.newString(r);
    throw new RangeError('Expected a string');
  }

  private knownString(id: number): string {
    const s = this.strings[id];
    if (s === undefined) throw new RangeError('Unknown string number');
    return s;
  }

  private newString(r: ByteReader): string {
    const s = r.string();
    this.strings.push(s);
    return s;
  }

  value(r: ByteReader): unknown {
    const tag = r.u8();
    if (tag < SMALL_INT_LIMIT) return tag;
    switch (tag) {
      case TAG.NULL:
        return null;
      case TAG.UNDEFINED:
        return undefined;
      case TAG.FALSE:
        return false;
      case TAG.TRUE:
        return true;
      case TAG.INT:
        return r.zigzag();
      case TAG.F32:
        return r.f32();
      case TAG.F64:
        return r.f64();
      case TAG.STRING_REF:
        return this.knownString(r.varint());
      case TAG.STRING_NEW:
        return this.newString(r);
      case TAG.ARRAY: {
        const n = r.varint();
        if (n > r.remaining) throw new RangeError('List longer than the message');
        const out: unknown[] = new Array(n);
        for (let i = 0; i < n; i++) out[i] = this.value(r);
        return out;
      }
      case TAG.SET: {
        const n = r.varint();
        const out = new Set<unknown>();
        for (let i = 0; i < n; i++) out.add(this.value(r));
        return out;
      }
      case TAG.MAP: {
        const n = r.varint();
        const out = new Map<unknown, unknown>();
        for (let i = 0; i < n; i++) {
          const k = this.value(r);
          out.set(k, this.value(r));
        }
        return out;
      }
      case TAG.VEC3_F32:
        return { x: r.f32(), y: r.f32(), z: r.f32() };
      case TAG.VEC3: {
        const wide = r.u8();
        return {
          x: wide & 1 ? r.f64() : r.f32(),
          y: wide & 2 ? r.f64() : r.f32(),
          z: wide & 4 ? r.f64() : r.f32(),
        };
      }
      case TAG.EMPTY_OBJECT:
        return {};
      case TAG.OBJECT_NEW: {
        const n = r.varint();
        if (n > r.remaining) throw new RangeError('Object larger than the message');
        const keys: string[] = new Array(n);
        for (let i = 0; i < n; i++) keys[i] = this.string(r);
        this.shapes.push(keys);
        return this.objectBody(r, keys);
      }
      case TAG.OBJECT_REF: {
        const keys = this.shapes[r.varint()];
        if (!keys) throw new RangeError('Unknown object layout');
        return this.objectBody(r, keys);
      }
      case TAG.ABSENT:
        return ABSENT;
      default:
        throw new RangeError(`Unknown value tag ${tag}`);
    }
  }

  private objectBody(r: ByteReader, keys: string[]): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const key of keys) out[key] = this.value(r);
    return out;
  }
}
