// Asks the browser to keep the game's files from one visit to the next (keep.ts, sw.ts). The game runs the same
// without it: a browser that has no such workers, or refuses this one, fetches every file from the site as before.

import { STORE_NAME, WORKER_NAME } from './keep';

/** Sends the worker away and empties its store. From the next opening of the page every file comes from the site. */
const forget = async (): Promise<void> => {
  try {
    await (await navigator.serviceWorker.getRegistration())?.unregister();
    await caches.delete(STORE_NAME);
  } catch {
    // Nothing was kept, or the browser will not say.
  }
};

/**
 * Starts the worker once the game stands ready behind its title (`ready` says when), so that a first visit loads
 * exactly as it did before there was a worker: nothing of it stands between the page and the site until then.
 * What that first load fetched is kept afterwards from the browser's own cache. Not in a game being developed,
 * where files change under the same names, and not on a page opened for testing (`?debug`). A page opened with
 * `?nokeep` is the way round the kept files if they are ever in doubt: it sends the worker away.
 */
export const keepBetweenVisits = (ready: () => Promise<unknown>): void => {
  if (!('serviceWorker' in navigator)) return;
  if (/[?&]nokeep\b/.test(location.search)) {
    void forget();
    return;
  }
  if (!import.meta.env.PROD || /[?&]debug\b/.test(location.search)) return;
  ready()
    .then(() => navigator.serviceWorker.register(`./${WORKER_NAME}`))
    .then(() => navigator.serviceWorker.ready)
    .then((registration) => {
      // What was fetched before the worker took over is in the browser's own cache, and the worker keeps it from
      // there. Music and video are left out: their players fetch them in parts, which that cache holds otherwise.
      const fetched = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      registration.active?.postMessage({ warm: fetched.filter((entry) => entry.initiatorType !== 'audio' && entry.initiatorType !== 'video').map((entry) => entry.name) });
    })
    .catch(() => {
      // No game (it has said so itself), or no worker: every file comes from the site, as it did before.
    });
};
