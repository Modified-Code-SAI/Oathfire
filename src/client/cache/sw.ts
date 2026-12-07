// The worker the browser runs beside the game to keep its files from one visit to the next (keep.ts says why and
// how). The build packs this into sw.js beside the page (vite.config.ts); the page asks the browser to run it once
// the game is ready (register.ts). It holds nothing of the game: it only decides, file by file, whether the browser's
// store or the site answers.

import { Keeper, STORE_NAME } from './keep';

/** As much of a worker's surroundings as is used here. (The game's own code is checked against a page's.) */
interface Waits extends Event {
  waitUntil(work: Promise<unknown>): void;
}
interface Asks extends Waits {
  readonly request: Request;
  respondWith(answer: Promise<Response>): void;
}
interface Told extends Waits {
  readonly data: unknown;
}
interface Surroundings {
  readonly registration: { readonly scope: string };
  readonly clients: { claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', heard: (event: Waits) => void): void;
  addEventListener(type: 'fetch', heard: (event: Asks) => void): void;
  addEventListener(type: 'message', heard: (event: Told) => void): void;
}
const worker = self as unknown as Surroundings;

const keeper = new Keeper({
  scope: worker.registration.scope,
  fetch: (input, init) => fetch(input, init),
  open: () => caches.open(STORE_NAME),
  digest: (bytes) => crypto.subtle.digest('SHA-256', bytes),
});

// A newer worker takes over at once. It decides by the site's list alone and remembers nothing else, so it can
// take over a page that is open without that page noticing.
worker.addEventListener('install', (event) => event.waitUntil(worker.skipWaiting()));
worker.addEventListener('activate', (event) => event.waitUntil(worker.clients.claim().then(() => keeper.sweep())));

worker.addEventListener('fetch', (event) => {
  const answer = keeper.answer(event.request, (work) => event.waitUntil(work));
  if (answer) event.respondWith(answer);
});

// The page names the files it fetched before this worker was running (register.ts).
worker.addEventListener('message', (event) => {
  const warm = (event.data as { warm?: unknown } | null)?.warm;
  if (Array.isArray(warm)) event.waitUntil(keeper.warm(warm.filter((url): url is string => typeof url === 'string')));
});
