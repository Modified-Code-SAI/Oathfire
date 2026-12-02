// Reading and writing a player's saved progress in Firestore, the database of the game's Firebase project.
//
// Both the game and the match server use this. It talks to Firestore's plain web address rather than
// through Google's libraries, which keeps it small and lets the server use it as it is. Every request
// carries the player's own sign-in token, so Firestore's rules (firebase/firestore.rules) decide what it
// may do: a player can read and write their own save and nobody else's.

import { type Progress, cleanProgress } from '../progress';

/** The Firebase project that signs players in and holds their saves. It is its own Google Cloud project, apart from the match server's. */
export const FIREBASE_PROJECT = 'oathfire-a77d7';

/** Where saves are kept: one document for each player, named by their account's id. */
export const SAVES = 'players';

/** A value as Firestore's web address sends and takes it. */
export type FsValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { arrayValue: { values?: FsValue[] } }
  | { mapValue: { fields?: Record<string, FsValue> } };

/** Plain data in Firestore's form. Numbers that are whole are kept as whole numbers. */
export const toValue = (x: unknown): FsValue => {
  if (x === null || x === undefined) return { nullValue: null };
  if (typeof x === 'boolean') return { booleanValue: x };
  if (typeof x === 'number') return Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
  if (typeof x === 'string') return { stringValue: x };
  if (x instanceof Date) return { timestampValue: x.toISOString() };
  if (Array.isArray(x)) return { arrayValue: { values: x.map(toValue) } };
  if (typeof x === 'object') return { mapValue: { fields: toFields(x as Record<string, unknown>) } };
  return { nullValue: null };
};

const toFields = (o: Record<string, unknown>): Record<string, FsValue> => {
  const fields: Record<string, FsValue> = {};
  for (const [key, value] of Object.entries(o)) if (value !== undefined) fields[key] = toValue(value);
  return fields;
};

/** Firestore's form back to plain data. Anything not understood becomes null. */
export const fromValue = (v: unknown): unknown => {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if ('booleanValue' in o) return o.booleanValue === true;
  if ('integerValue' in o) return Number(o.integerValue);
  if ('doubleValue' in o) return Number(o.doubleValue);
  if ('stringValue' in o) return typeof o.stringValue === 'string' ? o.stringValue : null;
  if ('timestampValue' in o) return o.timestampValue;
  if ('arrayValue' in o) {
    const values = (o.arrayValue as { values?: unknown[] } | null)?.values;
    return Array.isArray(values) ? values.map(fromValue) : [];
  }
  if ('mapValue' in o) return fromFields((o.mapValue as { fields?: Record<string, unknown> } | null)?.fields);
  return null;
};

const fromFields = (fields: Record<string, unknown> | undefined): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  if (fields && typeof fields === 'object') for (const [key, value] of Object.entries(fields)) out[key] = fromValue(value);
  return out;
};

/** What a save looks like in Firestore: the progress, the form it is written in, and when it was written. */
export const saveFields = (progress: Progress, at = new Date()): Record<string, FsValue> => ({
  v: toValue(1),
  heroes: toValue(progress.heroes),
  settings: toValue(progress.settings),
  saved: toValue(at),
});

/** The progress in a save as Firestore sent it. */
export const progressOf = (doc: { fields?: Record<string, unknown> }): Progress => cleanProgress(fromFields(doc.fields));

export type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

/** The web address of one player's save. */
export const saveAddress = (uid: string, project = FIREBASE_PROJECT): string =>
  `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/${SAVES}/${encodeURIComponent(uid)}`;

/** Thrown when Firestore could not be reached or said no. */
export class SaveError extends Error {
  constructor(
    message: string,
    /** The web status, or 0 if nothing came back. */
    readonly status: number,
  ) {
    super(message);
  }
}

export interface SaveOptions {
  project?: string;
  fetch?: Fetch;
  /** Milliseconds to wait before giving up. */
  timeoutMs?: number;
}

const call = async (url: string, token: string, options: SaveOptions, init: { method: string; body?: string }): Promise<{ status: number; body: unknown }> => {
  const doFetch: Fetch = options.fetch ?? (globalThis.fetch as unknown as Fetch);
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), options.timeoutMs ?? 8000);
  try {
    const res = await doFetch(url, {
      method: init.method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: init.body,
      signal: abort.signal,
    });
    const body = await res.json().catch(() => null);
    return { status: res.status, body };
  } catch {
    throw new SaveError('Could not reach the saves.', 0);
  } finally {
    clearTimeout(timer);
  }
};

/** Reads a player's save. Null if they have none yet. Throws a SaveError if it could not be read. */
export const readSave = async (uid: string, token: string, options: SaveOptions = {}): Promise<Progress | null> => {
  const { status, body } = await call(saveAddress(uid, options.project), token, options, { method: 'GET' });
  if (status === 404) return null;
  if (status !== 200 || typeof body !== 'object' || body === null) throw new SaveError(`The saves answered ${status}.`, status);
  return progressOf(body as { fields?: Record<string, unknown> });
};

/** Writes a player's whole save, in place of what was there. Throws a SaveError if it could not be written. */
export const writeSave = async (uid: string, token: string, progress: Progress, options: SaveOptions = {}): Promise<void> => {
  const { status } = await call(saveAddress(uid, options.project), token, options, {
    method: 'PATCH',
    body: JSON.stringify({ fields: saveFields(progress) }),
  });
  if (status !== 200) throw new SaveError(`The saves answered ${status}.`, status);
};
