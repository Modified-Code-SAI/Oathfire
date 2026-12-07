// Keeping the game's files in the browser from one visit to the next.
//
// The site's host stamps every file with the time of the publish, so after any update of the game the browser
// believes all of them changed and downloads the whole game again, although an update changes a handful. The
// build therefore writes a list of every file with a mark made from its contents (files.json, see vite.config.ts),
// and a worker in the browser (sw.ts) keeps each file under its mark. A file whose mark is in the newest list
// is handed to the game from the browser's own store; any other is fetched from the site as it always was.
//
// Two rules keep this from ever handing the game a wrong file. A file is kept only if its contents make the mark
// the list gives it, so a file caught half way through a publish is never kept. And whenever anything here
// fails or is unsure (no list, a full disk, an odd answer) the request goes to the site untouched, which is what
// happened before any of this was here.
//
// This file is the worker's reasoning with the browser handed in from outside, so that it can be tested.

/** The list the build writes beside the game: each file's path from the page, and the mark of its contents. */
export interface FileList {
  v: 1;
  files: Record<string, string>;
}

/** The list's name beside the page. */
export const LIST_NAME = 'files.json';
/** The worker's own script beside the page. */
export const WORKER_NAME = 'sw.js';
/** The browser store the files are kept in. */
export const STORE_NAME = 'oathfire-files-v1';
/** How many letters of a file's SHA-256 make its mark. */
export const MARK_LENGTH = 16;

/** What the keeper needs of the browser. */
export interface Hands {
  /** The page's folder, ending in a slash: `https://example.org/Oathfire/`. */
  scope: string;
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
  /** The store the files are kept in. */
  open(): Promise<Pick<Cache, 'match' | 'put' | 'delete' | 'keys'>>;
  /** The SHA-256 of some bytes. */
  digest(bytes: ArrayBuffer): Promise<ArrayBuffer>;
}

/** The mark of a file's contents: the first letters of its SHA-256 in hex. */
export const markOf = (sha256: ArrayBuffer): string => {
  let hex = '';
  for (const byte of new Uint8Array(sha256, 0, MARK_LENGTH / 2)) hex += byte.toString(16).padStart(2, '0');
  return hex;
};

/** A list read from text, or null if it is not one. */
export const readList = (text: string): FileList | null => {
  try {
    const raw: unknown = JSON.parse(text);
    if (typeof raw !== 'object' || raw === null) return null;
    const { v, files } = raw as { v?: unknown; files?: unknown };
    if (v !== 1 || typeof files !== 'object' || files === null) return null;
    for (const mark of Object.values(files)) if (typeof mark !== 'string' || mark.length !== MARK_LENGTH) return null;
    return { v: 1, files: files as Record<string, string> };
  } catch {
    return null;
  }
};

/**
 * A file's path from the page's folder, as the list writes it, or null for an address that is not one of the
 * game's files: another site's, one outside the folder, or one with a question mark after it.
 */
export const pathIn = (scope: string, url: string): string | null => {
  if (!url.startsWith(scope)) return null;
  const rest = url.slice(scope.length);
  if (rest.includes('?') || rest.includes('#')) return null;
  try {
    return decodeURIComponent(rest);
  } catch {
    return null;
  }
};

/** Where a file with this mark is kept in the store. */
export const keyOf = (scope: string, path: string, mark: string): string => `${scope}${encodeURI(path)}?kept=${mark}`;

/** The bytes a `Range` header asks for out of `size`, both ends counted; null for all of it or a header not understood. */
export const rangeOf = (header: string, size: number): { from: number; to: number } | 'none' | null => {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let from: number, to: number;
  if (m[1] === '') {
    // The last so many bytes.
    from = Math.max(0, size - Number(m[2]));
    to = size - 1;
  } else {
    from = Number(m[1]);
    to = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  return from >= size || from > to ? 'none' : { from, to };
};

/** A kept file, or the part of it a music or video player asked for. */
const hand = async (kept: Response, range: string | null): Promise<Response> => {
  if (range === null) return kept;
  const whole = await kept.blob();
  const part = rangeOf(range, whole.size);
  if (part === null) return new Response(whole, { headers: kept.headers });
  if (part === 'none') return new Response(null, { status: 416, headers: { 'content-range': `bytes */${whole.size}` } });
  return new Response(whole.slice(part.from, part.to + 1), {
    status: 206,
    headers: {
      'content-type': kept.headers.get('content-type') ?? 'application/octet-stream',
      'content-range': `bytes ${part.from}-${part.to}/${whole.size}`,
      'content-length': String(part.to - part.from + 1),
      'accept-ranges': 'bytes',
    },
  });
};

export class Keeper {
  /** The newest list read from the site, null when there is none, or not yet asked for. */
  private list: Promise<FileList | null> | null = null;
  /** Files being fetched and kept at this moment, by where they will be kept. */
  private readonly coming = new Map<string, Promise<void>>();

  constructor(private readonly hands: Hands) {}

  /**
   * Reads the list afresh from the site, past every cache: done when a page is opened and when the worker wakes.
   * With no list to be had (an older publish, no connection) nothing is handed out from the store until there is.
   */
  refresh(): Promise<FileList | null> {
    this.list = (async () => {
      try {
        const res = await this.hands.fetch(this.hands.scope + LIST_NAME, { cache: 'no-store' });
        return res.ok ? readList(await res.text()) : null;
      } catch {
        return null;
      }
    })();
    return this.list;
  }

  private current(): Promise<FileList | null> {
    return this.list ?? this.refresh();
  }

  /**
   * The answer to a request from the page, or null to leave it to the browser. `later` is given the work that
   * goes on after the answer (keeping the file), so that the worker is not put to sleep in the middle of it.
   */
  answer(request: Request, later: (work: Promise<unknown>) => void): Promise<Response> | null {
    if (request.method !== 'GET' || !request.url.startsWith(this.hands.scope)) return null;
    // A page being opened (with or without anything after a question mark): the list is read again beside it,
    // and the files the page asks for wait for that reading.
    if (request.mode === 'navigate') {
      later(this.refresh().then(() => this.sweep()));
      return null;
    }
    const path = pathIn(this.hands.scope, request.url);
    if (path === null || path === '' || path === 'index.html' || path === LIST_NAME || path === WORKER_NAME) return null;
    // Whatever goes wrong in here, the page gets what the site would have sent it.
    return this.serve(request, path, later).catch(() => this.hands.fetch(request));
  }

  private async serve(request: Request, path: string, later: (work: Promise<unknown>) => void): Promise<Response> {
    const mark = (await this.current())?.files[path];
    if (mark === undefined) return this.hands.fetch(request);
    const store = await this.hands.open();
    const key = keyOf(this.hands.scope, path, mark);
    const range = request.headers.get('range');
    for (;;) {
      const kept = await store.match(key);
      if (kept) return hand(kept, range);
      // The same file asked for twice at once (the page asks ahead for the physics engine, then the engine asks
      // for itself) is fetched once: the second asking waits for the first to be kept, and looks again.
      const coming = this.coming.get(key);
      if (!coming) break;
      await coming;
    }
    // A part from the middle of a file not kept yet: the site answers it as it always did.
    if (range !== null && range.trim() !== 'bytes=0-') return this.hands.fetch(request);
    // From the look into the store above to this note that the file is on its way, nothing is waited for, so two
    // askings can never both get here.
    let arrived = (): void => {};
    const coming = new Promise<void>((resolve) => (arrived = resolve));
    this.coming.set(key, coming);
    const done = (): void => {
      if (this.coming.get(key) === coming) this.coming.delete(key);
      arrived();
    };
    try {
      // Fetched whole, and checked with the site rather than taken from the browser's cache, which may hold the
      // file as it was before a publish.
      const res = await this.hands.fetch(request.url, { cache: 'no-cache' });
      if (res.status !== 200 || res.type !== 'basic' || res.redirected) {
        done();
        return res;
      }
      if (range === null) {
        later(this.keep(key, mark, res.clone()).then(done));
        return res;
      }
      // A music or video player asking for a file from its start is answered with all of it, said the way such a
      // player expects. That needs the file's length, which the site gives for files it does not zip.
      const length = Number(res.headers.get('content-length'));
      if (res.headers.has('content-encoding') || !Number.isInteger(length) || length <= 0) {
        later(this.keep(key, mark, res).then(done));
        return this.hands.fetch(request);
      }
      later(this.keep(key, mark, res.clone()).then(done));
      return new Response(res.body, {
        status: 206,
        headers: {
          'content-type': res.headers.get('content-type') ?? 'application/octet-stream',
          'content-range': `bytes 0-${length - 1}/${length}`,
          'content-length': String(length),
          'accept-ranges': 'bytes',
        },
      });
    } catch (error) {
      done();
      throw error;
    }
  }

  /** Keeps a fetched file under its mark, if its contents make that mark. */
  private async keep(key: string, mark: string, copy: Response): Promise<void> {
    try {
      const bytes = await copy.arrayBuffer();
      // Not the file the list names (a publish caught half way, a page that stands in for a missing file).
      if (markOf(await this.hands.digest(bytes)) !== mark) return;
      const store = await this.hands.open();
      await store.put(key, new Response(bytes, { headers: { 'content-type': copy.headers.get('content-type') ?? 'application/octet-stream', 'content-length': String(bytes.byteLength) } }));
    } catch {
      // A full disk or a dropped download: the file is fetched again next time.
    }
  }

  /**
   * Keeps files the page fetched before this worker was there to see them. They are taken from the browser's
   * own cache, so nothing is downloaded twice, and each is checked against its mark like any other.
   */
  async warm(urls: readonly string[]): Promise<void> {
    const list = await this.current();
    if (!list) return;
    try {
      const store = await this.hands.open();
      for (const url of urls) {
        const path = pathIn(this.hands.scope, url);
        const mark = path === null ? undefined : list.files[path];
        if (path === null || mark === undefined) continue;
        const key = keyOf(this.hands.scope, path, mark);
        if (await store.match(key)) continue;
        const res = await this.hands.fetch(url, { cache: 'force-cache' });
        if (res.status === 200 && res.type === 'basic' && !res.redirected) await this.keep(key, mark, res);
      }
    } catch {
      // Left for the next visit.
    }
  }

  /** Throws out what the newest list no longer names: files of earlier publishes. */
  async sweep(): Promise<void> {
    const list = await this.current();
    if (!list) return;
    try {
      const store = await this.hands.open();
      const wanted = new Set(Object.entries(list.files).map(([path, mark]) => keyOf(this.hands.scope, path, mark)));
      // Only this folder's files: another copy of the game on the same site keeps its own.
      for (const kept of await store.keys()) if (kept.url.startsWith(this.hands.scope) && !wanted.has(kept.url)) await store.delete(kept);
    } catch {
      // Tidied another time.
    }
  }
}
