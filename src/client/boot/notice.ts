// What a visitor is shown when the game cannot be played where they are, in place of a dark page or an error trace.
//
// Three cases. The browser cannot draw 3D graphics (WebGL 2), which the game needs for everything it shows. The
// device has only a touch screen, and the game is played with a keyboard and mouse or a controller. Or the game
// broke while starting, for a reason nobody foresaw. Each gets a page of plain words that says what is wrong and
// what to do next. This is read before any of the game is, so it leans on nothing of the game's: its styles are
// its own, and its letters are the device's until the game's fonts are there.

export type NoticeKind = 'no3d' | 'touch' | 'failed';

/** What is found out about the device before any of the game is fetched. */
export interface Device {
  /** The browser gave a WebGL 2 drawing context when asked. */
  webgl2: boolean;
  /** It has a touch screen. */
  touch: boolean;
  /** Something that points finely is attached: a mouse, a trackpad, a pen. */
  finePointer: boolean;
  /** The visitor has said on this device, some time before, to open the game anyway. */
  saidGoOn: boolean;
}

/** Where a visitor's "open it anyway" is kept, so that a phone with a controller is asked once and not every visit. */
export const GO_ON_KEY = 'oathfire.touch-ok.v1';

/**
 * Whether to start the game, or which notice to show in its place. No 3D graphics comes first: nothing the
 * visitor can attach will make the game draw. A touch screen beside a mouse or trackpad is a laptop, and plays.
 */
export const bootVerdict = (device: Device): 'play' | 'no3d' | 'touch' => {
  if (!device.webgl2) return 'no3d';
  return device.touch && !device.finePointer && !device.saidGoOn ? 'touch' : 'play';
};

/** Whether an error from the game's start is the browser refusing a 3D drawing context (as three.js words it). */
export const is3dFailure = (error: unknown): boolean => /webgl/i.test(String((error as Error | null)?.message ?? error));

/** About what the whole game downloads, said on the touch notice before any of it is fetched. */
const DOWNLOAD = '30 MB';

interface Words {
  heading: string;
  /** Paragraphs, then steps to try as a list. */
  body: string[];
  steps: string[];
  /** The buttons, the main one first: what each says and what it does. */
  buttons: { act: 'reload' | 'go-on' | 'copy'; label: string }[];
}

const WORDS: Record<NoticeKind, Words> = {
  no3d: {
    heading: 'This browser cannot draw 3D graphics',
    body: ['Oathfire is a 3D game, and this browser has 3D graphics (WebGL 2) turned off or does not have them.'],
    steps: [
      'Open this page in an up-to-date Chrome, Edge, Firefox or Safari on a computer.',
      'If you are in one already, turn on hardware acceleration (also called graphics acceleration) in the browser\'s settings, then close the browser and open it again.',
      'A remote desktop, a virtual machine or a very old graphics card may have no 3D graphics to give. Another computer will.',
    ],
    buttons: [{ act: 'reload', label: 'Try again' }],
  },
  touch: {
    heading: 'Oathfire is played with a keyboard and mouse, or a controller',
    body: [
      'It is a hero shooter made for computers, and it has no touch controls yet. Open this page on a computer to play.',
      `If a keyboard and mouse or a game controller is connected to this device, you can open it here. It downloads about ${DOWNLOAD}.`,
    ],
    steps: [],
    buttons: [
      { act: 'copy', label: 'Copy the link' },
      { act: 'go-on', label: 'Open it anyway' },
    ],
  },
  failed: {
    heading: 'Oathfire could not start',
    body: ['Something went wrong while the game was starting. Loading the page again often puts it right.'],
    steps: [
      'If it keeps happening, close other tabs and programs that use a lot of memory, then try again.',
      'An up-to-date Chrome, Edge or Firefox on a computer is the surest way to play.',
    ],
    buttons: [{ act: 'reload', label: 'Load it again' }],
  },
};

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

/**
 * The notice as HTML. `detail` is what went wrong in the browser's own words (an error and where it was thrown):
 * it is folded away under "Technical details" for whoever is asked to pass it on, and never shown open.
 */
export const noticeHtml = (kind: NoticeKind, detail = ''): string => {
  const words = WORDS[kind];
  const steps = words.steps.length ? `<ul>${words.steps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ul>` : '';
  const buttons = words.buttons
    .map((b, i) => `<button type="button" data-act="${b.act}"${i === 0 ? ' class="main"' : ''}>${escapeHtml(b.label)}</button>`)
    .join('');
  const fold = detail ? `<details><summary>Technical details</summary><pre>${escapeHtml(detail)}</pre></details>` : '';
  return `
    <div class="ofn-card">
      <div class="ofn-brand">Oathfire</div>
      <h1>${escapeHtml(words.heading)}</h1>
      ${words.body.map((p) => `<p>${escapeHtml(p)}</p>`).join('')}
      ${steps}
      <div class="ofn-buttons">${buttons}</div>
      <p class="ofn-said" aria-live="polite"></p>
      ${fold}
    </div>`;
};

// The game's own colours (hud.css), written out, as the game's styles may not be here yet.
const STYLE = `
.ofn { position: fixed; inset: 0; z-index: 99; overflow-y: auto; display: grid; place-items: center; box-sizing: border-box; padding: 24px;
  color: #efe3c8; font: 500 17px/1.5 'Alegreya Sans', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif;
  background: radial-gradient(ellipse at 50% 30%, #2f2118, #0c0805 75%); }
.ofn-card { width: 100%; max-width: 34em; }
.ofn-brand { font: 700 2.4em/1 'Cinzel', 'Trajan Pro', Georgia, serif; letter-spacing: 0.1em; text-transform: uppercase;
  background: linear-gradient(180deg, #fff4cf 8%, #f2c160 44%, #c0742a 78%, #8a4417); -webkit-background-clip: text; background-clip: text; color: transparent; }
.ofn-brand::after { content: ''; display: block; height: 1px; margin: 0.5em 0 0; background: linear-gradient(90deg, #d9b45a, transparent); }
.ofn h1 { margin: 1em 0 0.5em; font: 700 1.5em/1.25 'Cinzel', 'Trajan Pro', Georgia, serif; color: #ffe6a3; text-wrap: balance; }
.ofn p { margin: 0 0 0.8em; }
.ofn ul { margin: 0 0 0.8em; padding-left: 1.2em; }
.ofn li { margin: 0 0 0.45em; }
.ofn-buttons { display: flex; flex-wrap: wrap; gap: 12px; margin: 1.4em 0 0; }
.ofn button { padding: 0.65em 1.4em; cursor: pointer; font: inherit; font-weight: 700; line-height: 1.2; color: #efe3c8; border-radius: 3px;
  background: linear-gradient(180deg, rgba(58, 45, 34, 0.9), rgba(28, 21, 16, 0.92)); border: 1px solid #8f7335; }
.ofn button.main { color: #fff6e0; border: none; text-shadow: 0 2px 0 rgba(0, 0, 0, 0.5);
  background: linear-gradient(180deg, #ff9d42, #e2601f 55%, #b9421a); box-shadow: 0 0 0 1px #ffcf7a, 0 0 0 3px #060403; }
.ofn button:hover { filter: brightness(1.12); }
.ofn button:focus-visible { outline: 2px solid #ffe6a3; outline-offset: 3px; }
.ofn-said { min-height: 1.5em; margin: 0.6em 0 0; color: #d9b45a; }
.ofn details { margin: 0.6em 0 0; color: #b9ad94; font-size: 0.85em; }
.ofn summary { cursor: pointer; }
.ofn pre { margin: 0.6em 0 0; padding: 12px; max-height: 40vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere;
  font: 12px/1.4 ui-monospace, Menlo, Consolas, monospace; background: rgba(0, 0, 0, 0.35); border: 1px solid rgba(217, 180, 90, 0.25); border-radius: 3px; }
`;

/**
 * Puts a notice over the whole page.
 * @param onGoOn for the touch notice: what "Open it anyway" does once the notice is gone.
 */
export const showNotice = (kind: NoticeKind, o: { detail?: string; onGoOn?: () => void } = {}): void => {
  document.querySelector('.ofn')?.remove();
  if (!document.getElementById('ofn-style')) {
    const style = document.createElement('style');
    style.id = 'ofn-style';
    style.textContent = STYLE;
    document.head.append(style);
  }
  const el = document.createElement('div');
  el.className = 'ofn';
  el.dataset.kind = kind;
  el.setAttribute('role', 'alert');
  el.innerHTML = noticeHtml(kind, o.detail);
  const said = el.querySelector<HTMLElement>('.ofn-said');
  el.addEventListener('click', (event) => {
    const act = (event.target as HTMLElement).closest<HTMLElement>('button[data-act]')?.dataset.act;
    if (act === 'reload') location.reload();
    if (act === 'go-on') {
      try {
        localStorage.setItem(GO_ON_KEY, '1');
      } catch {
        // A browser that keeps nothing asks again next visit.
      }
      el.remove();
      o.onGoOn?.();
    }
    if (act === 'copy') {
      const done = (ok: boolean): void => {
        if (said) said.textContent = ok ? 'Link copied. Send it to yourself and open it on a computer.' : `The link is ${location.href}`;
      };
      if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(() => done(true), () => done(false));
      else done(false);
    }
  });
  document.body.append(el);
  // Enter then tries again. Not on a touch screen, where nothing is pressed and the ring round it would only puzzle.
  if (kind !== 'touch') el.querySelector<HTMLElement>('button.main')?.focus();
};
