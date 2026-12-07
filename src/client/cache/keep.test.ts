import { describe, expect, it } from 'vitest';
import { type FileList, type Hands, Keeper, keyOf, LIST_NAME, MARK_LENGTH, markOf, pathIn, rangeOf, readList } from './keep';

const SCOPE = 'https://example.org/Oathfire/';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
const sha = (data: ArrayBuffer): Promise<ArrayBuffer> => crypto.subtle.digest('SHA-256', data);
const mark = async (text: string): Promise<string> => markOf(await sha(bytes(text)));

/** A stand-in for the site and the browser: files by path, a list made from them, and a count of what was asked of it. */
class Site {
  files = new Map<string, string>();
  /** The list as the site gives it, or null for a site with none. */
  list: FileList | null = { v: 1, files: {} };
  asked: { path: string; cache: string | undefined; range: string | null }[] = [];
  kept = new Map<string, Response>();
  /** Set to make the store fail, as a full disk does. */
  broken = false;

  async publish(files: Record<string, string>): Promise<void> {
    this.files = new Map(Object.entries(files));
    this.list = { v: 1, files: {} };
    for (const [path, text] of this.files) this.list.files[path] = await mark(text);
  }

  hands(): Hands {
    return {
      scope: SCOPE,
      fetch: async (input, init) => {
        const url = typeof input === 'string' ? input : input.url;
        const range = typeof input === 'string' ? null : input.headers.get('range');
        const path = url.slice(SCOPE.length);
        this.asked.push({ path, cache: init?.cache, range });
        const basic = (res: Response): Response => Object.defineProperty(res, 'type', { value: 'basic' });
        if (path === LIST_NAME) return basic(this.list ? new Response(JSON.stringify(this.list)) : new Response('none', { status: 404 }));
        const text = this.files.get(path);
        if (text === undefined) return basic(new Response('none', { status: 404 }));
        const body = new TextEncoder().encode(text);
        if (range !== null) {
          const part = rangeOf(range, body.length);
          if (part && part !== 'none') return basic(new Response(body.slice(part.from, part.to + 1), { status: 206, headers: { 'content-type': 'audio/mpeg', 'content-range': `bytes ${part.from}-${part.to}/${body.length}` } }));
        }
        return basic(new Response(body, { headers: { 'content-type': 'audio/mpeg', 'content-length': String(body.length) } }));
      },
      open: async () => {
        if (this.broken) throw new Error('The disk is full.');
        return {
          match: async (key: RequestInfo | URL) => this.kept.get(String(key))?.clone(),
          put: async (key: RequestInfo | URL, res: Response) => void this.kept.set(String(key), res),
          delete: async (key: RequestInfo | URL) => this.kept.delete(typeof key === 'string' ? key : (key as Request).url),
          keys: async () => [...this.kept.keys()].map((url) => new Request(url)),
        };
      },
      digest: sha,
    };
  }

  /** What was asked of the site for the game's own files, the list left out. */
  get fetched(): string[] {
    return this.asked.filter((a) => a.path !== LIST_NAME).map((a) => a.path);
  }
}

/** Asks the keeper for a file as a page would, waits for all it does afterwards, and gives the answer's text. */
const ask = async (keeper: Keeper, path: string, range?: string): Promise<{ status: number; text: string; headers: Headers } | null> => {
  const after: Promise<unknown>[] = [];
  const answer = keeper.answer(new Request(SCOPE + path, range ? { headers: { range } } : undefined), (work) => after.push(work));
  if (!answer) return null;
  const res = await answer;
  const text = await res.text();
  await Promise.all(after);
  return { status: res.status, text, headers: res.headers };
};

/** A page being opened, which a test cannot make with `new Request`. */
const open = async (keeper: Keeper, query = ''): Promise<void> => {
  const after: Promise<unknown>[] = [];
  const answer = keeper.answer({ method: 'GET', url: SCOPE + query, mode: 'navigate', headers: new Headers() } as Request, (work) => after.push(work));
  expect(answer).toBeNull();
  await Promise.all(after);
};

describe('the files kept between visits', () => {
  it('hands a file from the store the second time it is asked for', async () => {
    const site = new Site();
    await site.publish({ 'assets/a.mp3': 'the first sound', 'assets/b.glb': 'a model' });
    const keeper = new Keeper(site.hands());
    expect((await ask(keeper, 'assets/a.mp3'))?.text).toBe('the first sound');
    expect(site.fetched).toEqual(['assets/a.mp3']);
    // Checked with the site, not taken from the browser's cache, which may hold the file as it was.
    expect(site.asked.at(-1)?.cache).toBe('no-cache');
    const again = await ask(keeper, 'assets/a.mp3');
    expect(again?.text).toBe('the first sound');
    expect(again?.headers.get('content-type')).toBe('audio/mpeg');
    expect(site.fetched).toEqual(['assets/a.mp3']);
  });

  it('after a publish fetches only the files that changed, and throws the old ones out', async () => {
    const site = new Site();
    await site.publish({ 'assets/a.mp3': 'a sound', 'assets/main.js': 'the game, as it was', 'assets/gone.webp': 'a picture' });
    let keeper = new Keeper(site.hands());
    for (const path of site.files.keys()) await ask(keeper, path);
    expect(site.kept.size).toBe(3);

    await site.publish({ 'assets/a.mp3': 'a sound', 'assets/main.js': 'the game, with a fix' });
    // The next visit: the worker wakes afresh, and the page is opened.
    keeper = new Keeper(site.hands());
    site.asked = [];
    await open(keeper);
    expect((await ask(keeper, 'assets/a.mp3'))?.text).toBe('a sound');
    expect((await ask(keeper, 'assets/main.js'))?.text).toBe('the game, with a fix');
    expect(site.fetched).toEqual(['assets/main.js']);
    expect([...site.kept.keys()].sort()).toEqual([keyOf(SCOPE, 'assets/a.mp3', await mark('a sound')), keyOf(SCOPE, 'assets/main.js', await mark('the game, with a fix'))].sort());
  });

  it('leaves alone what another copy of the game on the same site has kept', async () => {
    const site = new Site();
    await site.publish({ 'assets/a.mp3': 'a sound' });
    const elsewhere = 'https://example.org/Preview/assets/a.mp3?kept=0123456789abcdef';
    site.kept.set(elsewhere, new Response('its own sound'));
    const keeper = new Keeper(site.hands());
    await ask(keeper, 'assets/a.mp3');
    await site.publish({ 'assets/a.mp3': 'a newer sound' });
    await open(keeper);
    expect([...site.kept.keys()]).toEqual([elsewhere]);
  });

  it('reads the list again each time a page is opened', async () => {
    const site = new Site();
    await site.publish({ 'assets/main.js': 'one' });
    const keeper = new Keeper(site.hands());
    await ask(keeper, 'assets/main.js');
    await site.publish({ 'assets/main.js': 'two' });
    // Without a page opened the worker goes by the list it has, which is the one the open page was built with.
    expect((await ask(keeper, 'assets/main.js'))?.text).toBe('one');
    await open(keeper);
    expect((await ask(keeper, 'assets/main.js'))?.text).toBe('two');
    // A page opened with something after a question mark is a page opened all the same.
    await site.publish({ 'assets/main.js': 'three' });
    await open(keeper, '?debug&menu');
    expect((await ask(keeper, 'assets/main.js'))?.text).toBe('three');
    expect(site.asked.filter((a) => a.path === LIST_NAME).every((a) => a.cache === 'no-store')).toBe(true);
    // A page of another site, or of another folder of this one, is none of the worker's business.
    const lists = site.asked.filter((a) => a.path === LIST_NAME).length;
    expect(keeper.answer({ method: 'GET', url: 'https://example.org/Other/', mode: 'navigate', headers: new Headers() } as Request, () => {})).toBeNull();
    expect(site.asked.filter((a) => a.path === LIST_NAME).length).toBe(lists);
  });

  it('fetches a file once when it is asked for twice at the same moment', async () => {
    const site = new Site();
    await site.publish({ 'assets/engine.wasm': 'the physics engine' });
    const keeper = new Keeper(site.hands());
    const [first, second] = await Promise.all([ask(keeper, 'assets/engine.wasm'), ask(keeper, 'assets/engine.wasm')]);
    expect(first?.text).toBe('the physics engine');
    expect(second?.text).toBe('the physics engine');
    expect(site.fetched).toEqual(['assets/engine.wasm']);
  });

  it('does not keep a file whose contents are not the ones the list names', async () => {
    const site = new Site();
    await site.publish({ 'assets/main.js': 'the new game' });
    // A publish caught half way: the list is the new one, the file still the old.
    site.files.set('assets/main.js', 'the old game');
    const keeper = new Keeper(site.hands());
    expect((await ask(keeper, 'assets/main.js'))?.text).toBe('the old game');
    expect(site.kept.size).toBe(0);
    site.files.set('assets/main.js', 'the new game');
    expect((await ask(keeper, 'assets/main.js'))?.text).toBe('the new game');
    expect(site.kept.size).toBe(1);
    expect((await ask(keeper, 'assets/main.js'))?.text).toBe('the new game');
    expect(site.fetched.length).toBe(2);
  });

  it('leaves everything to the site when the site has no list', async () => {
    const site = new Site();
    await site.publish({ 'assets/a.mp3': 'a sound' });
    const keeper = new Keeper(site.hands());
    await ask(keeper, 'assets/a.mp3');
    expect(site.kept.size).toBe(1);
    // A later publish without a list: what is kept is not handed out, since nothing says it is still right.
    site.list = null;
    site.files.set('assets/a.mp3', 'another sound');
    await open(keeper);
    expect((await ask(keeper, 'assets/a.mp3'))?.text).toBe('another sound');
    expect(site.kept.size).toBe(1);
    // A file the list does not name is the site's to answer as well.
    await site.publish({ 'assets/a.mp3': 'a sound' });
    site.files.set('assets/unlisted.bin', 'something');
    await open(keeper);
    expect((await ask(keeper, 'assets/unlisted.bin'))?.text).toBe('something');
    expect(site.asked.at(-1)?.cache).toBeUndefined();
  });

  it('answers only for the game\'s own files', async () => {
    const site = new Site();
    await site.publish({ 'assets/a.mp3': 'a sound' });
    const keeper = new Keeper(site.hands());
    const later = (): void => {};
    expect(keeper.answer(new Request(`${SCOPE}assets/a.mp3`, { method: 'POST', body: 'x' }), later)).toBeNull();
    expect(keeper.answer(new Request('https://elsewhere.example/Oathfire/assets/a.mp3'), later)).toBeNull();
    expect(keeper.answer(new Request('https://example.org/Other/assets/a.mp3'), later)).toBeNull();
    expect(keeper.answer(new Request(`${SCOPE}assets/a.mp3?debug`), later)).toBeNull();
    // The page, the list and the worker's own script always come from the site.
    for (const path of ['', 'index.html', 'files.json', 'sw.js']) expect(keeper.answer(new Request(SCOPE + path), later)).toBeNull();
    expect(site.asked).toEqual([]);
  });

  it('gives a music or video player the part it asks for out of a kept file', async () => {
    const site = new Site();
    await site.publish({ 'assets/music/theme.mp3': '0123456789' });
    const keeper = new Keeper(site.hands());
    await ask(keeper, 'assets/music/theme.mp3');
    site.asked = [];
    const middle = await ask(keeper, 'assets/music/theme.mp3', 'bytes=2-5');
    expect(middle).toMatchObject({ status: 206, text: '2345' });
    expect(middle?.headers.get('content-range')).toBe('bytes 2-5/10');
    expect(middle?.headers.get('content-length')).toBe('4');
    expect(middle?.headers.get('content-type')).toBe('audio/mpeg');
    expect(await ask(keeper, 'assets/music/theme.mp3', 'bytes=0-')).toMatchObject({ status: 206, text: '0123456789' });
    expect(await ask(keeper, 'assets/music/theme.mp3', 'bytes=7-')).toMatchObject({ status: 206, text: '789' });
    expect(await ask(keeper, 'assets/music/theme.mp3', 'bytes=-3')).toMatchObject({ status: 206, text: '789' });
    expect(await ask(keeper, 'assets/music/theme.mp3', 'bytes=4-400')).toMatchObject({ status: 206, text: '456789' });
    const past = await ask(keeper, 'assets/music/theme.mp3', 'bytes=10-');
    expect(past?.status).toBe(416);
    expect(past?.headers.get('content-range')).toBe('bytes */10');
    expect(site.fetched).toEqual([]);
  });

  it('keeps a file a player asks for from its start, and leaves a part from its middle to the site', async () => {
    const site = new Site();
    await site.publish({ 'assets/music/theme.mp3': '0123456789', 'assets/clips/a.webm': 'abcdefghij' });
    const keeper = new Keeper(site.hands());
    const start = await ask(keeper, 'assets/music/theme.mp3', 'bytes=0-');
    expect(start).toMatchObject({ status: 206, text: '0123456789' });
    expect(start?.headers.get('content-range')).toBe('bytes 0-9/10');
    expect(site.kept.size).toBe(1);
    // Fetched whole from the site, once.
    expect(site.asked.filter((a) => a.path === 'assets/music/theme.mp3')).toEqual([{ path: 'assets/music/theme.mp3', cache: 'no-cache', range: null }]);

    const middle = await ask(keeper, 'assets/clips/a.webm', 'bytes=4-6');
    expect(middle).toMatchObject({ status: 206, text: 'efg' });
    expect(site.asked.at(-1)).toEqual({ path: 'assets/clips/a.webm', cache: undefined, range: 'bytes=4-6' });
    expect(site.kept.size).toBe(1);
  });

  it('keeps what the page fetched before the worker was running, from the browser\'s own cache', async () => {
    const site = new Site();
    await site.publish({ 'assets/main.js': 'the game', 'assets/a.mp3': 'a sound', 'assets/stale.css': 'new styles' });
    // The browser's cache still has this one as it was before the publish.
    site.files.set('assets/stale.css', 'old styles');
    const keeper = new Keeper(site.hands());
    await ask(keeper, 'assets/a.mp3');
    site.asked = [];
    await keeper.warm([`${SCOPE}assets/main.js`, `${SCOPE}assets/a.mp3`, `${SCOPE}assets/stale.css`, `${SCOPE}`, 'https://elsewhere.example/x.js', `${SCOPE}assets/unlisted.bin`]);
    expect(site.asked).toEqual([
      { path: 'assets/main.js', cache: 'force-cache', range: null },
      { path: 'assets/stale.css', cache: 'force-cache', range: null },
    ]);
    expect([...site.kept.keys()].sort()).toEqual([keyOf(SCOPE, 'assets/a.mp3', await mark('a sound')), keyOf(SCOPE, 'assets/main.js', await mark('the game'))].sort());
  });

  it('gives the page the site\'s answer when the store cannot be used', async () => {
    const site = new Site();
    await site.publish({ 'assets/a.mp3': 'a sound' });
    site.broken = true;
    const keeper = new Keeper(site.hands());
    expect((await ask(keeper, 'assets/a.mp3'))?.text).toBe('a sound');
    expect((await ask(keeper, 'assets/a.mp3', 'bytes=2-4'))?.text).toBe('sou');
    await keeper.warm([`${SCOPE}assets/a.mp3`]);
    await keeper.sweep();
    expect(site.kept.size).toBe(0);
  });

  it('gives the page the site\'s own answer for a file that is not there', async () => {
    const site = new Site();
    await site.publish({ 'assets/a.mp3': 'a sound' });
    site.files.delete('assets/a.mp3');
    const keeper = new Keeper(site.hands());
    expect(await ask(keeper, 'assets/a.mp3')).toMatchObject({ status: 404 });
    expect(site.kept.size).toBe(0);
  });
});

describe('the list and its marks', () => {
  it('reads a list and refuses anything else', () => {
    const good = { v: 1, files: { 'assets/a.mp3': 'a'.repeat(MARK_LENGTH) } };
    expect(readList(JSON.stringify(good))).toEqual(good);
    expect(readList('')).toBeNull();
    expect(readList('<!doctype html><title>Not found</title>')).toBeNull();
    expect(readList('null')).toBeNull();
    expect(readList(JSON.stringify({ v: 2, files: {} }))).toBeNull();
    expect(readList(JSON.stringify({ v: 1 }))).toBeNull();
    expect(readList(JSON.stringify({ v: 1, files: { 'a.mp3': 'short' } }))).toBeNull();
    expect(readList(JSON.stringify({ v: 1, files: { 'a.mp3': 5 } }))).toBeNull();
  });

  it('makes a mark from the start of a SHA-256', async () => {
    // The SHA-256 of nothing at all.
    expect(markOf(await sha(new ArrayBuffer(0)))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'.slice(0, MARK_LENGTH));
  });

  it('knows which addresses are the game\'s files', () => {
    expect(pathIn(SCOPE, `${SCOPE}assets/audio/hit.mp3`)).toBe('assets/audio/hit.mp3');
    expect(pathIn(SCOPE, SCOPE)).toBe('');
    expect(pathIn(SCOPE, 'https://example.org/Oathfire')).toBeNull();
    expect(pathIn(SCOPE, 'https://example.org/Elsewhere/a.mp3')).toBeNull();
    expect(pathIn(SCOPE, `${SCOPE}?debug`)).toBeNull();
    expect(pathIn(SCOPE, `${SCOPE}assets/a.mp3?v=2`)).toBeNull();
    expect(pathIn(SCOPE, `${SCOPE}assets/%E0%A4%A.mp3`)).toBeNull();
  });

  it('reads the part of a file a player asks for', () => {
    expect(rangeOf('bytes=0-', 10)).toEqual({ from: 0, to: 9 });
    expect(rangeOf('bytes=3-5', 10)).toEqual({ from: 3, to: 5 });
    expect(rangeOf('bytes=3-50', 10)).toEqual({ from: 3, to: 9 });
    expect(rangeOf('bytes=-4', 10)).toEqual({ from: 6, to: 9 });
    expect(rangeOf('bytes=-40', 10)).toEqual({ from: 0, to: 9 });
    expect(rangeOf('bytes=10-', 10)).toBe('none');
    expect(rangeOf('bytes=5-3', 10)).toBe('none');
    expect(rangeOf('bytes=-', 10)).toBeNull();
    expect(rangeOf('bytes=0-1,4-5', 10)).toBeNull();
    expect(rangeOf('lines=1-2', 10)).toBeNull();
  });
});
