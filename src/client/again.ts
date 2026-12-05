// Asking again for a download that failed.
//
// The game is some nine hundred files, fetched as they are needed: bodies, pictures of stone and timber, the
// sky's light, recordings, voices. Each used to be asked for once. One that failed (the connection dropping for
// a moment, or the site being published just then, which answers a few requests with an error) was gone until
// the page was reloaded: a hero nobody could see, a wall with no stone on it, a blow with a made-up sound in
// place of its recording. Worse, a body that failed was remembered as failed, so every later match was without
// it too. Now a failed download is asked for again, twice, a little later each time, and one that fails all
// three is forgotten, so that the next match asks afresh.

/** How long to wait before each further try, in milliseconds. One try more than there are waits. */
export const WAITS_MS: readonly number[] = [400, 1500];

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs `ask`, and again after a wait if it fails, up to three times in all. The last failure is the one thrown. */
export const again = async <T>(ask: () => Promise<T>, wait: (ms: number) => Promise<void> = sleep): Promise<T> => {
  for (let tries = 0; ; tries++) {
    try {
      return await ask();
    } catch (error) {
      if (tries >= WAITS_MS.length) throw error;
      await wait(WAITS_MS[tries]!);
    }
  }
};

/**
 * The same, for loaders that answer through callbacks (three's picture loaders): `ask` is handed what to call
 * when the download fails, and is run again after each wait. `lost` is called once if every try fails.
 */
export const againByCallback = (ask: (failed: () => void) => void, lost: () => void = () => {}, wait: (ms: number) => Promise<void> = sleep): void => {
  let tries = 0;
  const go = (): void =>
    ask(() => {
      if (tries >= WAITS_MS.length) return lost();
      void wait(WAITS_MS[tries++]!).then(go);
    });
  go();
};

/**
 * One download shared by everyone who asks for `key`. A download that fails in the end is forgotten, so the next
 * to ask tries afresh rather than being handed the old failure.
 */
export const shared = <T>(kept: Map<string, Promise<T>>, key: string, ask: () => Promise<T>, wait?: (ms: number) => Promise<void>): Promise<T> => {
  let file = kept.get(key);
  if (!file) {
    file = again(ask, wait);
    kept.set(key, file);
    file.catch(() => {
      if (kept.get(key) === file) kept.delete(key);
    });
  }
  return file;
};

/** Fetches a file's bytes, asking again if the request fails or the server answers with an error. */
export const fetchBytes = (url: string, wait?: (ms: number) => Promise<void>): Promise<ArrayBuffer> =>
  again(async () => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${response.status} for ${url}`);
    return response.arrayBuffer();
  }, wait);
