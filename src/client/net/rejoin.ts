// Remembers, in this browser tab, the room the player is in and the key that takes their seat back, so that a
// page reloaded mid-match (or brought back after the browser fell over) can go straight back to the same seat.
// It is kept per tab, so that two tabs playing side by side never take each other's seat. The server keeps a
// dropped player's seat for `REJOIN_SECONDS`; after that the key is worth nothing and is forgotten here too.

import { REJOIN_SECONDS } from '../../sim/net/protocol';

const STORE = 'oathfire.rejoin.v1';

export interface Kept {
  /** The match server the room is on. */
  server: string;
  room: string;
  key: string;
  /** When the player was last known to be in the room, in milliseconds since 1970. */
  at: number;
}

const storage = (): Storage | null => {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
};

/** Notes that the player is in `room` on `server` now, with `key`. Called again every few seconds while they play. */
export const rememberSeat = (server: string, room: string, key: string, now = Date.now()): void => {
  if (!room || !key) return;
  try {
    storage()?.setItem(STORE, JSON.stringify({ server, room, key, at: now } satisfies Kept));
  } catch {
    // A private window may refuse storage. Coming back after a reload is then not offered; nothing else changes.
  }
};

/** The seat the player had on `server`, if it could still be kept for them. */
export const recallSeat = (server: string, now = Date.now()): Kept | null => {
  try {
    const raw = storage()?.getItem(STORE);
    if (!raw) return null;
    const kept = JSON.parse(raw) as Partial<Kept>;
    if (kept.server !== server || typeof kept.room !== 'string' || typeof kept.key !== 'string' || typeof kept.at !== 'number') return null;
    if (now - kept.at > REJOIN_SECONDS * 1000 || now < kept.at - 60_000) {
      forgetSeat();
      return null;
    }
    return { server, room: kept.room, key: kept.key, at: kept.at };
  } catch {
    return null;
  }
};

/** Forgets the seat: the player left the room on purpose, or it could not be taken back. */
export const forgetSeat = (): void => {
  try {
    storage()?.removeItem(STORE);
  } catch {
    // Nothing to forget where nothing can be kept.
  }
};
