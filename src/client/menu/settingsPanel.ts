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
 * The groups of the Settings page, each a headed card, in three columns of about the same height: controls,
 * controller and sound; the keys; the picture, crosshair, comfort and colour. Each group can grow.
 */
export const SETTINGS_MARKUP = `
  <div class="settings">
    <div class="s-col">
      <section class="s-group" data-group="controls">
        <h3>Controls</h3>
        ${slider('Mouse speed', 'sensitivity', 1, 100, 'How far the view turns for each move of the mouse.')}
        ${slider('Field of view', 'fov', 80, 110, 'How far to the sides you see on a 16:9 screen, in degrees.')}
        ${tick('Flip up / down', 'invertY', 'Pushing the mouse or the right stick forward looks down instead of up.')}
        ${choice('View', 'view', VIEWS.map((view) => [view, VIEW_NAMES[view]] as const), 'Play from your hero\'s own eyes, or from over their shoulder with your hero in the picture. In a match the mouse wheel moves the view out and back in, and the Change view key, or a press of the right stick, goes straight from one to the other. Your shots go where the crosshair points in either view.')}
      </section>
      <section class="s-group s-pad" data-group="controller">
        <h3>Controller</h3>
        ${slider('Look speed', 'padLook', 1, 100, 'How fast the right stick turns the view. Held all the way to one side, it speeds up to turn you round.')}
        ${choice('Aim assist', 'aimAssist', [['off', 'Off'], ['gentle', 'Gentle'], ['strong', 'Strong']], 'With the crosshair on or near an enemy in plain sight, the view turns more slowly, and follows a little of their movement while you move or look. Only for a controller.')}
        ${tick('Vibration', 'rumble', 'The controller shakes at blows, blasts and hits.')}
        <div class="pad-layout"></div>
        <p class="k-note">In the menus, move with the D-pad or the left stick, press with the bottom button, go back with the right one, and change page with the bumpers.</p>
      </section>
      <section class="s-group" data-group="sound">
        <h3>Sound</h3>
        ${slider('Volume', 'volume', 0, 100, 'Everything the game plays: music, effects and voices.')}
        ${slider('Music', 'music', 0, 100, 'How loud the music plays.')}
        ${slider('Effects', 'effects', 0, 100, 'Everything but the music: blows, abilities, steps, voices and the menu.')}
        ${slider('Voices', 'voices', 0, 100, 'Heroes calling out their ultimates, their words when they defeat someone or fall, and their cries of pain and effort. Part of the effects.')}
        ${slider('Announcer', 'announcer', 0, 100, 'The voice over the match that calls its big moments: the start, the objective changing hands, the lead, the last minute, your runs of defeats and the result. Part of the effects. All the way down turns it off.')}
        ${choice('Subtitles', 'subtitles', [['off', 'Off'], ['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']], 'What heroes and the announcer say, written at the bottom of the screen as they say it, with heroes\' names in their side\'s colour. Team calls are written in the calls list.')}
        ${tick('Heartbeat', 'heartbeat', 'Your heart beats under the red at the edges of the screen when your health is low.')}
        <div class="sound"><span>Sound check</span><button type="button" class="sound-test">Play a test chime</button><p class="sound-state"></p></div>
      </section>
    </div>
    <div class="s-col">
      <section class="s-group s-keys" data-group="keys">
        <h3>Keys</h3>
        ${ACTIONS.map(([action, name]) => `<div class="k-row"><span>${name}</span><button type="button" class="k-bind" data-action="${action}"></button></div>`).join('')}
        <p class="k-note">Click an action, then press the key or mouse button you want for it. Esc always opens the menu.</p>
        <button type="button" class="k-reset">Put the game's keys back</button>
      </section>
      <section class="s-group" data-group="notes">
        ${tick('Send notes to help fix the game', 'sendNotes', 'When something breaks, and as each match ends, the game sends its server a short note of what went wrong or how smoothly it ran, with the browser, graphics card and picture quality. Never your name or account.')}
      </section>
    </div>
    <div class="s-col">
      <section class="s-group" data-group="picture">
        <h3>Picture</h3>
        ${choice('Picture quality', 'quality', [['lowest', 'Lowest (fastest)'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra (showcase)']], 'Lowest draws the most frames a second, with a softer picture, for a computer that Low is still too much for. High balances crisp visuals and smooth 60 FPS; Ultra adds contact shadows, denser grass, extra spell lights and post-FX. Until you choose one yourself, the game steps down by itself if frames come slowly.')}
        ${choice('Display width', 'hudWidth', [['16:9', 'Middle 16:9'], ['21:9', 'Middle 21:9'], ['full', 'Whole screen']], 'On a screen wider than 16:9, keeps the menus, health, the buttons and the list of defeats near the middle, where the eye is.')}
        ${choice('Display size', 'hudSize', [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large'], ['larger', 'Larger']], 'How big health, the buttons, the score and the messages are drawn in a match. On a small screen they grow only as far as there is room.')}
        ${choice('Wide view', 'wideView', WIDE_VIEWS.map((view) => [view.id, view.name] as const), 'On a screen wider than 16:9, how far to the sides you see. Past 21:9 the edges of the picture stretch.')}
        ${tick('Replays', 'replays', 'After you fall, see the moments before from the shoulder of whoever brought you down, and at the end of a match, its best play. Space skips one.')}
        ${tick('Match openings', 'intro', 'Before a match against bots, the camera sweeps over the map and both teams line up at their gates. Any key skips it.')}
        ${tick('Frame rate &amp; ping', 'showFps', 'How many frames a second the game is drawing, and in an online match how long a message takes to reach the server and back, written in a corner during a match.')}
      </section>
      <section class="s-group" data-group="crosshair">
        <h3>Crosshair</h3>
        <div class="cross-view" aria-hidden="true"><div class="cross"><svg viewBox="0 0 80 80">${CROSS_MARKS}</svg></div></div>
        ${choice('Shape', 'crosshair', Object.entries(CROSSHAIR_NAMES), 'The mark in the middle of the screen that you aim with. The picture above shows it as chosen.')}
        ${choice('Colour', 'crossColor', Object.entries(CROSS_TONES).map(([id, [name]]) => [id, name] as const), 'Pick one that stands out against the maps and the effects you see most.')}
        ${slider('Size', 'crossSize', 50, 150, 'How big the crosshair is drawn.')}
      </section>
      <section class="s-group" data-group="ease">
        <h3>Comfort and colour</h3>
        ${slider('Screen shake', 'shake', 0, 100, 'How much the view shakes, kicks and sways at blows, blasts and stuns.')}
        ${slider('Screen flashes', 'flashes', 0, 100, 'How brightly the edges of the screen light up at sudden flashes, such as a meteor landing. Glows that show a state you are in stay.')}
        ${tick('Dynamic camera', 'dynamicCamera', 'Pulls and shifts the over-the-shoulder view during dashes, leaps, aiming and ultimates. Turn off to keep the camera framing steady.')}
        ${tick('Fog / Darkness Relief', 'fogRelief', 'Caps atmospheric fog density and lifts ambient & dark-armor brightness so enemies stay razor-clear in Ember Eclipse and twilight realms.')}
        ${tick('Reduced Motion / No Shockwaves', 'reducedMotion', 'Suppresses screen-space shockwave distortion pulses and dampens menu & HUD motion.')}
        ${tick('Shape-Differentiated Markers', 'shapeMarkers', 'Pairs colour with distinct silhouettes (ally chevron, enemy diamond, boss/bounty crowned hex, hazard striped triangle) for colorblind clarity.')}
        ${tick('Touch Aim Assist', 'touchAimAssist', 'Gently slows right-thumb drag-look over visible enemies when playing on a tablet or phone.')}
        ${choice('Enemy colour', 'foeColor', Object.entries(FOE_TONES).map(([id, tone]) => [id, tone.label] as const), 'The colour enemies glow and are marked in. Friends are always blue.')}
        <p class="s-note"><i class="chip friend"></i>Friends (Chevron) <i class="chip foe"></i>Enemies (Diamond)</p>
        <p class="s-note">Yellow stands out better for red-green colour blindness. Red is clearest otherwise.</p>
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
