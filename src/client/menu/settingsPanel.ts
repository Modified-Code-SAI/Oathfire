// The list of settings on the menu's Settings page: the controls, in headed groups, and how each is bound to
// the player's settings. A control names the setting it changes with `data-set`; adding one is a line of
// markup here, plus its case in `bindSettings` if it is not a plain number, a share or a tick box.
//
// How well the bots play is chosen on the Play page, beside the match it is for.

import type { HudWidth } from '../hud/cues';
import type { Quality, Settings } from '../settings';

/** The settings a control on the Settings page can change. */
export type PanelKey = 'sensitivity' | 'fov' | 'volume' | 'music' | 'quality' | 'hudWidth' | 'invertY' | 'showFps';

const slider = (label: string, key: PanelKey, min: number, max: number): string =>
  `<label>${label}<input type="range" data-set="${key}" min="${min}" max="${max}" step="1"><output></output></label>`;
const tick = (label: string, key: PanelKey): string => `<label class="check">${label}<input type="checkbox" data-set="${key}"></label>`;

/** The groups of the Settings page, each a headed card. Each group can grow. */
export const SETTINGS_MARKUP = `
  <div class="settings">
    <section class="s-group" data-group="controls">
      <h3>Controls</h3>
      ${slider('Mouse speed', 'sensitivity', 1, 100)}
      ${slider('Field of view', 'fov', 80, 110)}
      ${tick('Flip up / down', 'invertY')}
    </section>
    <section class="s-group" data-group="sound">
      <h3>Sound</h3>
      ${slider('Volume', 'volume', 0, 100)}
      ${slider('Music', 'music', 0, 100)}
      <div class="sound"><span>Sound check</span><button type="button" class="sound-test">Play a test chime</button><p class="sound-state"></p></div>
    </section>
    <section class="s-group" data-group="picture">
      <h3>Picture</h3>
      <label>Picture quality<select data-set="quality"><option value="low">Low (fastest)</option><option value="medium">Medium</option><option value="high">High (sharpest)</option></select></label>
      <label title="On a screen wider than 16:9, keeps health, the buttons and the list of defeats near the middle, where the eye is.">Display width<select data-set="hudWidth"><option value="16:9">Middle 16:9</option><option value="21:9">Middle 21:9</option><option value="full">Whole screen</option></select></label>
      ${tick('Show frame rate', 'showFps')}
    </section>
  </div>`;

/**
 * Binds every control under `root` that names a setting to the player's settings: it shows the setting's
 * value now, and changes it as the control is used, calling `changed` after each change.
 * @returns one function per control that shows its setting again, after something else changed it.
 */
export const bindSettings = (root: ParentNode, settings: Settings, changed: (key: PanelKey) => void): Array<() => void> => {
  const s = settings;
  const shows: Array<() => void> = [];
  for (const input of root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-set]')) {
    const key = input.dataset.set as PanelKey;
    const output = input.parentElement!.querySelector('output');
    const share = key === 'volume' || key === 'music';
    const show = (): void => {
      if (!output) return;
      output.textContent = share ? `${Math.round((s[key] as number) * 100)}` : key === 'fov' ? `${s.fov}°` : `${s[key]}`;
    };
    const put = (): void => {
      if (input instanceof HTMLInputElement && input.type === 'checkbox') input.checked = s[key] as boolean;
      else if (share) input.value = `${Math.round((s[key] as number) * 100)}`;
      else input.value = `${s[key]}`;
      show();
    };
    put();
    shows.push(put);
    input.addEventListener('input', () => {
      if (input instanceof HTMLInputElement && input.type === 'checkbox') (s[key] as boolean) = input.checked;
      else if (share) (s[key] as number) = Number(input.value) / 100;
      else if (key === 'quality') s.quality = input.value as Quality;
      else if (key === 'hudWidth') s.hudWidth = input.value as HudWidth;
      else (s[key] as number) = Number(input.value);
      show();
      changed(key);
    });
  }
  return shows;
};
