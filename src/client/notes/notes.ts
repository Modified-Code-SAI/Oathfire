// The page's notes to the match server: what broke, and how smoothly a match ran (src/sim/net/notes.ts).
//
// Sent only by a player's own browser, never by the play-test robots, and only while the player leaves notes on in
// Settings. A page sends a handful at most: each kind of fault once, and five faults in all.

import { type FaultNote, NOTE_PATH, type NoteAbout, type RanNote } from '../../sim/net/notes';

/** The most faults one page sends, each a different one. */
export const FAULTS_PER_PAGE = 5;
/** The most notes of how a match ran one page sends. */
export const RAN_PER_PAGE = 20;

export interface NotesOptions {
  /** The match server's plain web address (`https://…`), or null where there is none to send to. */
  server: string | null;
  /** Whether the player leaves notes on. */
  allowed: () => boolean;
  /** What is being played, and at what picture quality. */
  about: () => { quality: string; mode: string };
  /** Sends a note's text to an address. Left out, by the browser's beacon, which goes even as the page closes. */
  send?: (url: string, body: string) => void;
  /** Seconds since the page opened. */
  seconds?: () => number;
  /** False where notes must never go: a robot driving the browser. */
  person?: boolean;
}

/** The address of the site's own scripts is taken off each line of a stack: `https://…/assets/main-x.js` → `assets/main-x.js`. */
export const plainStack = (stack: string): string => stack.replace(/\bhttps?:\/\/[^\s()]*?\/(assets\/[^\s():]+)/g, '$1');

/** The name of the script this was built into, which changes with every change to the game's code. */
const BUILD = (() => {
  try {
    return new URL(import.meta.url).pathname.split('/').pop()?.replace(/\.js$/, '') ?? '';
  } catch {
    return '';
  }
})();

/** Faults no change to the game could mend: the browser's own, an add-on's, or one that names nothing. */
const noise = (message: string, stack: string, source: string): boolean =>
  /^(Script error\.?|ResizeObserver loop)/i.test(message) ||
  /^(chrome|moz|safari)(-web)?-extension:/.test(source) ||
  /(chrome|moz|safari)(-web)?-extension:\/\//.test(stack);

export class Notes {
  private faults = 0;
  private ranCount = 0;
  private readonly seen = new Set<string>();
  private readonly url: string | null;
  private readonly send: (url: string, body: string) => void;
  private readonly seconds: () => number;

  constructor(private readonly options: NotesOptions) {
    this.url = options.server ? `${options.server.replace(/\/$/, '')}${NOTE_PATH}` : null;
    this.send = options.send ?? ((url, body) => void navigator.sendBeacon(url, new Blob([body], { type: 'text/plain' })));
    this.seconds = options.seconds ?? (() => performance.now() / 1000);
  }

  /** Listens on the page for faults nothing else caught. */
  listen(target: Pick<Window, 'addEventListener'>): void {
    target.addEventListener('error', (event: ErrorEvent) => this.fault(event.error ?? event.message, 'page', event.filename ?? ''));
    target.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => this.fault(event.reason, 'promise'));
  }

  /** Something broke: `where` says what caught it. Sent once for each kind of fault, and only so many. */
  fault(error: unknown, where: string, source = ''): void {
    const message = (error instanceof Error ? `${error.name}: ${error.message}` : String(error)).slice(0, 400);
    const stack = plainStack(error instanceof Error ? (error.stack ?? '') : '');
    if (!message || noise(message, stack, source)) return;
    // The same fault again, even from another frame, is the same kind: its words and the first place it names.
    const kind = `${message}|${stack.split('\n').find((line) => /assets\/|\.ts/.test(line)) ?? ''}`;
    if (this.seen.has(kind) || this.faults >= FAULTS_PER_PAGE) return;
    this.seen.add(kind);
    this.faults++;
    const note: FaultNote = { t: 'fault', ...this.about(), message, stack: stack.slice(0, 2400), where };
    this.post(note);
  }

  /** How a match ran, sent as it ends. */
  ran(ran: Omit<RanNote, 't' | keyof NoteAbout>): void {
    if (this.ranCount >= RAN_PER_PAGE) return;
    this.ranCount++;
    this.post({ t: 'ran', ...this.about(), ...ran });
  }

  private about(): NoteAbout {
    let playing = { quality: '', mode: '' };
    try {
      playing = this.options.about();
    } catch {
      // A fault from the start, before the settings are read.
    }
    return { build: BUILD, browser: navigator.userAgent.slice(0, 200), quality: playing.quality, mode: playing.mode, seconds: Math.round(this.seconds()) };
  }

  private post(note: FaultNote | RanNote): void {
    if (!this.url || this.options.person === false) return;
    try {
      if (!this.options.allowed()) return;
      this.send(this.url, JSON.stringify(note));
    } catch {
      // A note that cannot be sent is let go: it must never break anything itself.
    }
  }
}
