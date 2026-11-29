// Byte-level reading and writing for network messages. Small numbers take one
// byte, so most of what the match server sends each tick is a handful of bytes.

const utf8Encode = new TextEncoder();
const utf8Decode = new TextDecoder();

/** Largest whole number a zigzag varint here may carry. */
export const MAX_ZIGZAG = 2 ** 51;

export class ByteWriter {
  private bytes: Uint8Array;
  private view: DataView;
  length = 0;

  constructor(capacity = 1024) {
    this.bytes = new Uint8Array(capacity);
    this.view = new DataView(this.bytes.buffer);
  }

  private need(extra: number): void {
    if (this.length + extra <= this.bytes.length) return;
    let size = this.bytes.length * 2;
    while (size < this.length + extra) size *= 2;
    const grown = new Uint8Array(size);
    grown.set(this.bytes.subarray(0, this.length));
    this.bytes = grown;
    this.view = new DataView(grown.buffer);
  }

  reset(): void {
    this.length = 0;
  }

  u8(v: number): void {
    this.need(1);
    this.bytes[this.length++] = v;
  }

  u32(v: number): void {
    this.need(4);
    this.view.setUint32(this.length, v >>> 0, true);
    this.length += 4;
  }

  f32(v: number): void {
    this.need(4);
    this.view.setFloat32(this.length, v, true);
    this.length += 4;
  }

  f64(v: number): void {
    this.need(8);
    this.view.setFloat64(this.length, v, true);
    this.length += 8;
  }

  /** A whole number from 0 up, seven bits to a byte. */
  varint(v: number): void {
    this.need(8);
    while (v >= 0x80000000) {
      this.bytes[this.length++] = (v % 128) | 128;
      v = Math.floor(v / 128);
    }
    while (v >= 128) {
      this.bytes[this.length++] = (v & 127) | 128;
      v >>>= 7;
    }
    this.bytes[this.length++] = v;
  }

  /** A whole number of either sign, small magnitudes staying small. */
  zigzag(v: number): void {
    this.varint(v < 0 ? -v * 2 - 1 : v * 2);
  }

  string(s: string): void {
    const encoded = utf8Encode.encode(s);
    this.varint(encoded.length);
    this.raw(encoded);
  }

  raw(data: Uint8Array, from = 0, to = data.length): void {
    this.need(to - from);
    this.bytes.set(data.subarray(from, to), this.length);
    this.length += to - from;
  }

  /** Appends everything another writer holds. */
  append(other: ByteWriter): void {
    this.raw(other.bytes, 0, other.length);
  }

  /** A copy of what has been written, safe to keep or send. */
  finish(): Uint8Array {
    return this.bytes.slice(0, this.length);
  }
}

export class ByteReader {
  private readonly view: DataView;
  offset = 0;

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get remaining(): number {
    return this.bytes.length - this.offset;
  }

  private take(n: number): number {
    const at = this.offset;
    if (at + n > this.bytes.length) throw new RangeError('Message ended early');
    this.offset = at + n;
    return at;
  }

  u8(): number {
    return this.bytes[this.take(1)]!;
  }

  u32(): number {
    return this.view.getUint32(this.take(4), true);
  }

  f32(): number {
    return this.view.getFloat32(this.take(4), true);
  }

  f64(): number {
    return this.view.getFloat64(this.take(8), true);
  }

  varint(): number {
    let result = 0;
    let scale = 1;
    for (let i = 0; i < 8; i++) {
      const b = this.u8();
      result += (b & 127) * scale;
      if (b < 128) return result;
      scale *= 128;
    }
    throw new RangeError('Number too long');
  }

  zigzag(): number {
    const v = this.varint();
    return v % 2 === 1 ? -(v + 1) / 2 : v / 2;
  }

  string(): string {
    const n = this.varint();
    const at = this.take(n);
    return utf8Decode.decode(this.bytes.subarray(at, at + n));
  }
}
