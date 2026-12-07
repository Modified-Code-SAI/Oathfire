// The first thing the page runs, and the only thing if the game cannot be played here.
//
// It asks the browser two things before any of the game is fetched: can it draw 3D graphics, and is there
// anything to play with besides a touch screen. A visitor who cannot play is told so in plain words (notice.ts)
// without downloading the game first. Everyone else gets the game, as before.

import { keepBetweenVisits } from '../cache/register';
import { bootVerdict, GO_ON_KEY, showNotice } from './notice';

const has3d = (): boolean => {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return false;
    // The game makes its own on its own canvas. This one is handed straight back: a browser keeps only so many.
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
};

const matches = (query: string): boolean => typeof matchMedia === 'function' && matchMedia(query).matches;

const saidGoOn = (): boolean => {
  try {
    return localStorage.getItem(GO_ON_KEY) === '1';
  } catch {
    return false;
  }
};

/** Fetches the game and starts it. If even that fails (a dropped connection, a half-published update) the visitor is told. */
const play = (): void => {
  // The physics engine is asked for now, beside the game's script (vite.config.ts leaves its address in the page).
  const engine = document.querySelector<HTMLMetaElement>('meta[name="oathfire-engine"]')?.content;
  if (engine) {
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'fetch';
    link.type = 'application/wasm';
    link.crossOrigin = '';
    link.href = engine;
    document.head.append(link);
  }
  const game = import('../main');
  game.catch((error: unknown) => {
    console.error(error);
    showNotice('failed', { detail: String((error as Error | null)?.stack ?? error) });
  });
  // Once the game is ready, the browser is asked to keep its files for the next visit (cache/keep.ts).
  keepBetweenVisits(() => game.then((main) => main.ready));
};

const verdict = bootVerdict({
  webgl2: has3d(),
  touch: navigator.maxTouchPoints > 0 || matches('(any-pointer: coarse)'),
  finePointer: matches('(any-pointer: fine)'),
  saidGoOn: saidGoOn(),
});
if (verdict === 'play') play();
else showNotice(verdict, { onGoOn: play });
