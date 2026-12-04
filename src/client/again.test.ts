import { afterEach, describe, expect, it, vi } from 'vitest';
import { WAITS_MS, again, againByCallback, fetchBytes, shared } from './again';

/** Waits that take no time, and a note of how long each would have been. */
const noWait = (): { wait: (ms: number) => Promise<void>; waited: number[] } => {
  const waited: number[] = [];
  return { waited, wait: (ms) => (waited.push(ms), Promise.resolve()) };
};

/** A download that fails `failures` times and then answers. */
const flaky = (failures: number): { ask: () => Promise<string>; asked: () => number } => {
  let n = 0;
  return { asked: () => n, ask: () => (++n <= failures ? Promise.reject(new Error(`try ${n} failed`)) : Promise.resolve('the file')) };
};

describe('a download that fails', () => {
  it('is asked for again, a little later each time, and comes through', async () => {
    for (const failures of [0, 1, 2]) {
      const { wait, waited } = noWait();
      const file = flaky(failures);
      await expect(again(file.ask, wait)).resolves.toBe('the file');
      expect(file.asked()).toBe(failures + 1);
      expect(waited).toEqual(WAITS_MS.slice(0, failures));
    }
  });

  it('is given up on after three tries, with the last failure', async () => {
    const { wait, waited } = noWait();
    const file = flaky(10);
    await expect(again(file.ask, wait)).rejects.toThrow('try 3 failed');
    expect(file.asked()).toBe(3);
    expect(waited).toEqual([...WAITS_MS]);
  });

  it('is asked for again through a loader that answers by callback', async () => {
    const { wait } = noWait();
    let asks = 0, lost = 0;
    const done = new Promise<void>((resolve) => {
      againByCallback((failed) => (++asks < 3 ? failed() : resolve()), () => lost++, wait);
    });
    await done;
    expect(asks).toBe(3);
    expect(lost).toBe(0);

    // One that never comes is told as lost, once.
    asks = 0;
    await new Promise<void>((resolve) => {
      againByCallback((failed) => (asks++, failed()), () => (lost++, resolve()), wait);
    });
    expect(asks).toBe(3);
    expect(lost).toBe(1);
  });
});

describe('a download shared by all who ask', () => {
  it('is fetched once', async () => {
    const kept = new Map<string, Promise<string>>();
    const file = flaky(0);
    const [a, b] = await Promise.all([shared(kept, 'body', file.ask), shared(kept, 'body', file.ask)]);
    expect([a, b]).toEqual(['the file', 'the file']);
    expect(file.asked()).toBe(1);
    await expect(shared(kept, 'body', file.ask)).resolves.toBe('the file');
    expect(file.asked()).toBe(1);
  });

  it('is not remembered as failed: the next to ask tries afresh', async () => {
    const { wait } = noWait();
    const kept = new Map<string, Promise<string>>();
    // Down for the first match: three tries, all failed.
    const file = flaky(3);
    await expect(shared(kept, 'body', file.ask, wait)).rejects.toThrow();
    expect(file.asked()).toBe(3);
    expect(kept.has('body')).toBe(false);
    // Back for the next: asked for again, and it comes.
    await expect(shared(kept, 'body', file.ask, wait)).resolves.toBe('the file');
    expect(file.asked()).toBe(4);
    expect(kept.has('body')).toBe(true);
  });
});

describe('fetching bytes', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks again when the server answers with an error', async () => {
    const { wait } = noWait();
    const answers = [new Response('busy', { status: 503 }), new Response(new Uint8Array([1, 2, 3]))];
    const fetched = vi.fn(() => Promise.resolve(answers.shift()!));
    vi.stubGlobal('fetch', fetched);
    const bytes = await fetchBytes('assets/audio/slam/1.mp3', wait);
    expect(new Uint8Array(bytes)).toEqual(new Uint8Array([1, 2, 3]));
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  it('gives up on a file that is not there', async () => {
    const { wait } = noWait();
    const fetched = vi.fn(() => Promise.resolve(new Response('no', { status: 404 })));
    vi.stubGlobal('fetch', fetched);
    await expect(fetchBytes('assets/audio/slam/9.mp3', wait)).rejects.toThrow('404');
    expect(fetched).toHaveBeenCalledTimes(3);
  });
});
