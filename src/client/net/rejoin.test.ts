// The seat key kept in the tab, so that a page reloaded mid-match goes back to the same seat.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { REJOIN_SECONDS } from '../../sim/net/protocol';
import { forgetSeat, recallSeat, rememberSeat } from './rejoin';

class FakeStorage {
  private readonly items = new Map<string, string>();
  getItem(k: string): string | null {
    return this.items.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.items.set(k, v);
  }
  removeItem(k: string): void {
    this.items.delete(k);
  }
}

const SERVER = 'ws://localhost:8787/play';
const held = globalThis as { sessionStorage?: unknown };

describe('the seat kept in the tab', () => {
  beforeEach(() => {
    held.sessionStorage = new FakeStorage();
  });
  afterEach(() => {
    delete held.sessionStorage;
  });

  it('is recalled for the same server while the server still keeps the seat', () => {
    rememberSeat(SERVER, 'ABCDE', 'k3y', 1_000_000);
    expect(recallSeat(SERVER, 1_000_000 + 30_000)).toMatchObject({ room: 'ABCDE', key: 'k3y' });
    expect(recallSeat('wss://elsewhere.example/play', 1_000_000)).toBeNull();
  });

  it('is forgotten once the server would have let the seat go', () => {
    rememberSeat(SERVER, 'ABCDE', 'k3y', 1_000_000);
    expect(recallSeat(SERVER, 1_000_000 + REJOIN_SECONDS * 1000 + 1)).toBeNull();
    expect(recallSeat(SERVER, 1_000_000)).toBeNull();
  });

  it('is forgotten when the player leaves on purpose', () => {
    rememberSeat(SERVER, 'ABCDE', 'k3y');
    forgetSeat();
    expect(recallSeat(SERVER)).toBeNull();
  });

  it('does nothing where the browser keeps nothing', () => {
    delete held.sessionStorage;
    rememberSeat(SERVER, 'ABCDE', 'k3y');
    expect(recallSeat(SERVER)).toBeNull();
    expect(() => forgetSeat()).not.toThrow();
  });
});
