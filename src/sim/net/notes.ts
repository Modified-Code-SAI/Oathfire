// The short notes a player's page sends the match server: what broke, and how smoothly a match ran.
//
// Nobody heard when the game broke on a player's computer: the page caught it and carried on, and that was all.
// Now the page sends a note of it to the match server, which writes it where Google Cloud's error list gathers it,
// beside the server's own faults. At the end of a match the page also sends how smoothly it ran, so that what an
// ordinary computer makes of the game is known from the computers that play it. A note never holds the player's
// name, their account, or anything they typed. The player can turn notes off in Settings.
//
// Both ends use this file: the page to make a note, the server to take in only what a note should hold.

/** Where on the match server the page sends its notes, by a plain web request. */
export const NOTE_PATH = '/note';

/** The most a note can be, in bytes, as sent. */
export const NOTE_MAX_BYTES = 4096;

/** What the page was doing, and on what. */
export interface NoteAbout {
  /** The page's own build: the name of its main script, which changes with every change to its code. */
  build: string;
  /** The browser, as it names itself. */
  browser: string;
  /** The picture quality it was drawing at. */
  quality: string;
  /** What was being played: the practice yard, a match against bots, online. */
  mode: string;
  /** Seconds since the page was opened. */
  seconds: number;
}

/** Something broke on the page. */
export interface FaultNote extends NoteAbout {
  t: 'fault';
  /** The fault's own words. */
  message: string;
  /** Where in the game's code it happened: its stack, with the site's address taken off each line. */
  stack: string;
  /** Which part of the page caught it: a frame, a promise nobody waited on, the start. */
  where: string;
}

/** How smoothly a match ran. */
export interface RanNote extends NoteAbout {
  t: 'ran';
  /** Minutes of play counted. */
  minutes: number;
  /** Frames drawn a second, on average over the match. */
  fps: number;
  /** The share of seconds, from 0 to 1, that drew fewer than 30 frames. */
  slow: number;
  /** The picture quality at the start of the match, and whether the game chose it or the player did. */
  startQuality: string;
  chosen: boolean;
  /** The graphics card, as the browser names it, or empty if it does not say. */
  gpu: string;
  /** The screen: width x height in dots, at so many dots a point. */
  screen: string;
}

export type Note = FaultNote | RanNote;

const text = (value: unknown, most: number): string => (typeof value === 'string' ? value.slice(0, most) : '');
const count = (value: unknown, low: number, high: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : low;

/** What a note says, cut down to what a note should hold; null if it is not a note at all. */
export const cleanNote = (raw: unknown): Note | null => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const about: NoteAbout = {
    build: text(r.build, 40),
    browser: text(r.browser, 200),
    quality: text(r.quality, 12),
    mode: text(r.mode, 24),
    seconds: Math.round(count(r.seconds, 0, 1e7)),
  };
  if (r.t === 'fault') {
    const message = text(r.message, 400);
    if (!message) return null;
    return { t: 'fault', ...about, message, stack: text(r.stack, 2400), where: text(r.where, 24) };
  }
  if (r.t === 'ran') {
    return {
      t: 'ran',
      ...about,
      minutes: Math.round(count(r.minutes, 0, 600) * 10) / 10,
      fps: Math.round(count(r.fps, 0, 1000) * 10) / 10,
      slow: Math.round(count(r.slow, 0, 1) * 1000) / 1000,
      startQuality: text(r.startQuality, 12),
      chosen: r.chosen === true,
      gpu: text(r.gpu, 160),
      screen: text(r.screen, 32),
    };
  }
  return null;
};
