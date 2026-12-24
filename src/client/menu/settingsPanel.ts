// The list of settings on the menu's Settings page: the controls, in headed groups, and how each is bound to
// the player's settings. A control names the setting it changes with `data-set`; adding one is a line of
// markup here, plus its case in `bindSettings` if it is not a plain number, a share, a choice or a tick box.
// The keys have a group of their own, bound by `bindKeys`.
//
// How well the bots play is chosen on the Play page, beside the match it is for.

import { CROSSHAIR_NAMES, CROSS_MARKS, CROSS_TONES } from '../hud/crosshair';
import { ACTIONS, type Action, PAD_KEYS, type PadKind, bindable, defaultKeys, keyName, keysHtml, keysWords, padName, rebind } from '../keys';
import { type Settings, WIDE_VIEWS } from '../settings';
import { FOE_TONES } from '../teamColors';
import { VIEWS, VIEW_NAMES } from '../view/shoulderView';

/** The settings a control on the Settings page can change. */
export type PanelKey =
  | 'sensitivity' | 'fov' | 'invertY' | 'view' | 'keys'
  | 'padLook' | 'aimAssist' | 'rumble'
  | 'volume' | 'music' | 'effects' | 'voices' | 'announcer' | 'subtitles' | 'heartbeat'
  | 'quality' | 'hudWidth' | 'hudSize' | 'wideView' | 'showFps' | 'sendNotes' | 'replays' | 'intro'
  | 'crosshair' | 'crossColor' | 'crossSize'
  | 'shake' | 'flashes' | 'dynamicCamera' | 'foeColor'
  | 'fogRelief' | 'reducedMotion' | 'shapeMarkers' | 'touchAimAssist';

/** Settings kept from 0 to 1 and shown from 0 to 100. */
const SHARES: ReadonlySet<PanelKey> = new Set<PanelKey>(['volume', 'music', 'effects', 'voices', 'announcer', 'shake', 'flashes']);
/** Settings shown as a percentage. */
const PERCENT: ReadonlySet<PanelKey> = new Set<PanelKey>(['shake', 'flashes', 'crossSize']);

/** What a setting does, shown under it the moment it is pointed at or reached by keyboard or controller (`bindTips`). */
const tip = (title: string): string => (title ? ` data-tip="${title}"` : '');
const slider = (label: string, key: PanelKey, min: number, max: number, title = ''): string =>
  `<label${tip(title)}>${label}<input type="range" data-set="${key}" min="${min}" max="${max}" step="1"><output></output></label>`;
const tick = (label: string, key: PanelKey, title = ''): string => `<label class="check"${tip(title)}>${label}<input type="checkbox" data-set="${key}"></label>`;
const choice = (label: string, key: PanelKey, options: ReadonlyArray<readonly [string, string]>, title = ''): string =>
  `<label${tip(title)}>${label}<select data-set="${key}">${options.map(([value, name]) => `<option value="${value}">${name}</option>`).join('')}</select></label>`;

/** The name of each action on the page, for saying where a key went. */
const ACTION_NAMES = new Map<Action, string>(ACTIONS);

/** What each button of a controller does, as `kind` of controller names them: the Controller group's list. */
export const padLayoutHtml = (kind: PadKind): string => {
  const row = (what: string, button: string): string => `<div class="k-row"><span>${what}</span><span class="pad-btn"><kbd class="pad">${button}</kbd></span></div>`;
  return [
    row('Move', 'Left stick'),
    row('Look', 'Right stick'),
    ...ACTIONS.filter(([action]) => PAD_KEYS[action]).map(([action, name]) => row(name, padName(kind, PAD_KEYS[action]!))),
    row('Menu', padName(kind, 'menu')),
  ].join('');
};

/**
 * Clean 4-tab Settings layout: Controls | Graphics | Audio | Interface & A11y.
 * Concise 1-line hints replace verbose paragraphs for instant comprehension.
 */
export const SETTINGS_MARKUP = `
  <div class="s-tabs" role="tablist" aria-label="Settings categories">
    <button type="button" class="s-tab on" data-stab-btn="controls" role="tab" aria-selected="true">Controls</button>
    <button type="button" class="s-tab" data-stab-btn="graphics" role="tab" aria-selected="false">Graphics</button>
    <button type="button" class="s-tab" data-stab-btn="audio" role="tab" aria-selected="false">Audio</button>
    <button type="button" class="s-tab" data-stab-btn="interface" role="tab" aria-selected="false">Interface &amp; A11y</button>
  </div>
  <div class="settings" data-stab="controls">
    <div class="s-col">
      <section class="s-group" data-group="controls" data-stab="controls">
        <h3>Mouse &amp; Camera</h3>
        ${slider('Mouse speed', 'sensitivity', 1, 100, 'Camera turn speed for mouse movement.')}
        ${slider('Field of view', 'fov', 80, 110, 'Horizontal view angle in degrees (16:9).')}
        ${tick('Invert Y-axis', 'invertY', 'Reverses vertical look direction.')}
        ${choice('Camera view', 'view', VIEWS.map((view) => [view, VIEW_NAMES[view]] as const), 'First-person or third-person over-the-shoulder (toggle with V or scroll).')}
      </section>
      <section class="s-group s-pad" data-group="controller" data-stab="controls">
        <h3>Controller</h3>
        ${slider('Look speed', 'padLook', 1, 100, 'Right-stick camera turn speed.')}
        ${choice('Aim assist', 'aimAssist', [['off', 'Off'], ['gentle', 'Gentle'], ['strong', 'Strong']], 'Controller aim slowdown near targets.')}
        ${tick('Vibration', 'rumble', 'Controller rumble on hits and abilities.')}
        <div class="pad-layout"></div>
      </section>
      <section class="s-group" data-group="sound" data-stab="audio">
        <h3>Audio Mix</h3>
        ${slider('Master volume', 'volume', 0, 100, 'Overall game audio level.')}
        ${slider('Music', 'music', 0, 100, 'Adaptive match and menu music volume.')}
        ${slider('Sound effects', 'effects', 0, 100, 'Combat, abilities, footsteps, and UI cues.')}
        ${slider('Champion voices', 'voices', 0, 100, 'Ultimate callouts and combat lines.')}
        ${slider('Announcer', 'announcer', 0, 100, 'Match state and streak callouts (0 = off).')}
        ${choice('Subtitles', 'subtitles', [['off', 'Off'], ['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']], 'On-screen captions for voices and announcer.')}
        ${tick('Low-health heartbeat', 'heartbeat', 'Subtle pulse when health drops low.')}
        <div class="sound"><span>Audio check</span><button type="button" class="sound-test">Test Chime</button><p class="sound-state"></p></div>
      </section>
    </div>
    <div class="s-col">
      <section class="s-group s-keys" data-group="keys" data-stab="controls">
        <h3>Keybindings</h3>
        ${ACTIONS.map(([action, name]) => `<div class="k-row"><span>${name}</span><button type="button" class="k-bind" data-action="${action}"></button></div>`).join('')}
        <p class="k-note">Click an action, then press a key or mouse button. Esc cancels.</p>
        <button type="button" class="k-reset">Reset Default Keys</button>
      </section>
      <section class="s-group" data-group="notes" data-stab="interface">
        <h3>Diagnostics</h3>
        ${tick('Share anonymous crash &amp; perf notes', 'sendNotes', 'Sends anonymous frame-rate and error reports.')}
      </section>
    </div>
    <div class="s-col">
      <section class="s-group" data-group="picture" data-stab="graphics">
        <h3>Graphics &amp; Performance</h3>
        ${choice('Graphics quality', 'quality', [['lowest', 'Lowest (fastest)'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']], 'Controls shadows, grass, particles, bloom, and Contact AO.')}
        ${choice('Ultrawide FOV', 'wideView', WIDE_VIEWS.map((view) => [view.id, view.name] as const), 'Horizontal viewport limit on ultrawide monitors.')}
        ${tick('Death &amp; end replays', 'replays', 'Watch killcams and match highlights (Space skips).')}
        ${tick('Match intro sweep', 'intro', 'Brief arena flyover before bot matches.')}
        ${tick('FPS &amp; ping counter', 'showFps', 'Shows frame rate and latency in the corner.')}
      </section>
      <section class="s-group" data-group="crosshair" data-stab="interface">
        <h3>Crosshair &amp; HUD Layout</h3>
        <div class="cross-view" aria-hidden="true"><div class="cross"><svg viewBox="0 0 80 80">${CROSS_MARKS}</svg></div></div>
        ${choice('Shape', 'crosshair', Object.entries(CROSSHAIR_NAMES), 'Center aiming reticle style.')}
        ${choice('Color', 'crossColor', Object.entries(CROSS_TONES).map(([id, [name]]) => [id, name] as const), 'Reticle color for arena visibility.')}
        ${slider('Size', 'crossSize', 50, 150, 'Crosshair scale percentage.')}
        ${choice('HUD safe zone', 'hudWidth', [['16:9', 'Middle 16:9'], ['21:9', 'Middle 21:9'], ['full', 'Full width']], 'Keeps HUD elements centered on ultrawide screens.')}
        ${choice('HUD scale', 'hudSize', [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large'], ['larger', 'Larger']], 'Overall size of in-match HUD elements.')}
      </section>
      <section class="s-group" data-group="ease" data-stab="interface">
        <h3>Accessibility &amp; Comfort</h3>
        ${slider('Screen shake', 'shake', 0, 100, 'Camera impulse strength on impacts.')}
        ${slider('Screen flashes', 'flashes', 0, 100, 'Brightness of sudden impact flashes.')}
        ${tick('Dynamic camera', 'dynamicCamera', 'Subtle camera framing shifts during dashes and ultimates.')}
        ${tick('Fog / Darkness Relief', 'fogRelief', 'Caps fog and lifts dark armor readability.')}
        ${tick('Reduced Motion', 'reducedMotion', 'Disables shockwaves and dampens UI motion.')}
        ${tick('Shape-Differentiated Markers', 'shapeMarkers', 'Pairs team colors with distinct geometric shapes.')}
        ${tick('Touch Aim Assist', 'touchAimAssist', 'Gentle aim assist for touchscreens.')}
        ${choice('Enemy color', 'foeColor', Object.entries(FOE_TONES).map(([id, tone]) => [id, tone.label] as const), 'Highlight color for enemy champions.')}
        <p class="s-note"><i class="chip friend"></i>Allies (Chevron) <i class="chip foe"></i>Enemies (Diamond)</p>
      </section>
    </div>
    <p class="s-tip" role="status" aria-live="polite"></p>
  </div>`;

/**
 * Binds every control under `root` that names a setting to the player's settings: it shows the setting's
 * value now, and changes it as the control is used, calling `changed` after each change.
 * @returns one function per control that shows its setting again, after something else changed it.
 */
export const bindSettings = (root: ParentNode, settings: Settings, changed: (key: PanelKey) => void): Array<() => void> => {
  const s = settings as unknown as Record<PanelKey, number | boolean | string>;
  const shows: Array<() => void> = [];
  for (const input of root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-set]')) {
    const key = input.dataset.set as PanelKey;
    const output = input.parentElement!.querySelector('output');
    const share = SHARES.has(key);
    const box = input instanceof HTMLInputElement && input.type === 'checkbox';
    const shown = (): number => (share ? Math.round((s[key] as number) * 100) : (s[key] as number));
    const show = (): void => {
      if (!output) return;
      output.textContent = key === 'fov' ? `${s.fov}°` : PERCENT.has(key) ? `${shown()}%` : `${shown()}`;
    };
    const put = (): void => {
      if (box) input.checked = s[key] as boolean;
      else if (input instanceof HTMLSelectElement) input.value = `${s[key]}`;
      else input.value = `${shown()}`;
      show();
    };
    put();
    shows.push(put);
    input.addEventListener('input', () => {
      if (box) s[key] = input.checked;
      else if (input instanceof HTMLSelectElement) s[key] = input.value;
      else s[key] = share ? Number(input.value) / 100 : Number(input.value);
      show();
      changed(key);
    });
  }
  shows.push(bindKeys(root, settings, changed));
  bindTips(root);
  const settingsBox = root.querySelector<HTMLElement>('.settings');
  const tabBtns = [...root.querySelectorAll<HTMLButtonElement>('[data-stab-btn]')];
  for (const btn of tabBtns) {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.stabBtn ?? 'controls';
      if (settingsBox) settingsBox.dataset.stab = tab;
      for (const b of tabBtns) {
        const active = b === btn;
        b.classList.toggle('on', active);
        b.setAttribute('aria-selected', String(active));
      }
    });
  }
  return shows;
};

/**
 * Shows what a setting does under it, as a mouse points at it or the keyboard or a controller's ring reaches it,
 * and puts it away as they leave. Above the setting instead where there is no room under it on the page.
 */
const bindTips = (root: ParentNode): void => {
  const box = root.querySelector<HTMLElement>('.settings');
  const shown = root.querySelector<HTMLElement>('.s-tip');
  if (!box || !shown) return;
  const page = box.closest<HTMLElement>('.m-page') ?? box;
  let row: HTMLElement | null = null;
  const show = (next: HTMLElement | null): void => {
    if (next === row) return;
    row = next;
    shown.classList.toggle('on', !!row);
    if (!row) return;
    shown.textContent = row.dataset.tip ?? '';
    const at = row.getBoundingClientRect(), home = box.getBoundingClientRect(), seen = page.getBoundingClientRect();
    const below = at.bottom + 6 + shown.offsetHeight <= seen.bottom;
    shown.style.left = `${at.left - home.left}px`;
    shown.style.width = `${at.width}px`;
    shown.style.top = `${below ? at.bottom - home.top + 6 : at.top - home.top - 6 - shown.offsetHeight}px`;
  };
  const rowOf = (target: EventTarget | null): HTMLElement | null =>
    target instanceof Element ? target.closest<HTMLElement>('.settings [data-tip]') : null;
  box.addEventListener('pointerover', (event) => show(rowOf(event.target)));
  box.addEventListener('pointerleave', () => show(rowOf(document.activeElement)));
  box.addEventListener('focusin', (event) => show(rowOf(event.target)));
  box.addEventListener('focusout', (event) => {
    if (!rowOf(event.relatedTarget)) show(null);
  });
};

/**
 * Binds the Keys group: a click on an action waits for the next key or mouse button, which is then put on it.
 * Esc leaves it as it was, and a click anywhere else lets it go. A key taken from another action is swapped,
 * and the page says so.
 * @returns a function that shows the keys again, after something else changed them.
 */
const bindKeys = (root: ParentNode, settings: Settings, changed: (key: PanelKey) => void): (() => void) => {
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('.k-bind')];
  const note = root.querySelector<HTMLElement>('.k-note');
  const reset = root.querySelector<HTMLButtonElement>('.k-reset');
  const told = note?.textContent ?? '';
  let waiting: HTMLButtonElement | null = null;
  /** The box a mouse button was just put on with a press there: the click that ends the press must not start another wait. */
  let pressedOn: HTMLButtonElement | null = null;
  /** When a mouse button was last put on an action, for the side buttons below. */
  let boundAt = -1e9;

  const say = (text: string): void => {
    if (note) note.textContent = text;
  };
  const show = (): void => {
    for (const button of buttons) {
      const action = button.dataset.action as Action;
      button.classList.toggle('waiting', button === waiting);
      // The keys themselves, even while a controller is in use: this is where they are chosen.
      button.innerHTML = button === waiting ? 'Press a key&hellip;' : keysHtml(settings.keys, action, null);
    }
  };
  const stop = (): void => {
    waiting = null;
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('mousedown', onMouse, true);
    show();
  };
  const put = (code: string): void => {
    const action = waiting!.dataset.action as Action;
    const moved = rebind(settings.keys, action, code).filter((other) => other !== action);
    say(moved.length
      ? `${keyName(code)} was taken from ${moved.map((other) => `${ACTION_NAMES.get(other)}, now on ${keysWords(settings.keys, other, null)}`).join('; ')}.`
      : `${ACTION_NAMES.get(action)} is on ${keysWords(settings.keys, action, null)}.`);
    stop();
    changed('keys');
  };
  // Waiting, every key is for the wait: the menu does not see it, and the browser does nothing with it.
  const onKey = (event: KeyboardEvent): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat) return;
    if (event.code === 'Escape') {
      say(told);
      stop();
    } else if (bindable(event.code)) put(event.code);
    else say(`That key can't be used. Try another, or press Esc.`);
  };
  const onMouse = (event: MouseEvent): void => {
    if (!waiting) return;
    if (!(event.target instanceof Node) || !waiting.contains(event.target)) {
      say(told);
      stop();
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    boundAt = performance.now();
    pressedOn = waiting;
    put(`Mouse${event.button}`);
  };
  for (const button of buttons) {
    button.addEventListener('click', () => {
      if (waiting || pressedOn === button) return;
      waiting = button;
      say('Press a key, or click this box with the mouse button you want. Esc keeps the one it has.');
      show();
      // Listened for from now: this click is over, so it is not taken for the new button, and a key pressed
      // straight after it is caught even if the page is busy drawing.
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('mousedown', onMouse, true);
    });
  }
  window.addEventListener('mouseup', (event) => {
    // The side buttons of a mouse would take the browser back a page as they come up.
    if ((event.button === 3 || event.button === 4) && (waiting || performance.now() - boundAt < 1000)) event.preventDefault();
    // The click that ends this press, if there is one, comes straight after it.
    if (pressedOn) setTimeout(() => (pressedOn = null), 0);
  });
  reset?.addEventListener('click', () => {
    if (waiting) stop();
    settings.keys = defaultKeys();
    say(`The game's own keys are back.`);
    show();
    changed('keys');
  });
  show();
  return () => {
    if (!waiting) show();
  };
};
