// Which key or mouse button does what. Every key is named by the browser's code for it (`KeyW`, `Space`,
// `ShiftLeft`), and a mouse button as `Mouse` and its number (`Mouse0` is the left button, `Mouse2` the right).
// The player can put any action on any key except Escape, which always lets go of the mouse and opens the menu.

import { BTN } from '../sim/types';

/** Everything a key can be put to in a match. */
export type Action = 'forward' | 'back' | 'left' | 'right' | 'jump' | 'fire' | 'alt' | 'q' | 'f' | 'ult' | 'scores' | 'calls' | 'ping';

/** The actions in the order the Settings page lists them, each with its name there. */
export const ACTIONS: ReadonlyArray<readonly [Action, string]> = [
  ['forward', 'Forward'],
  ['back', 'Back'],
  ['left', 'Left'],
  ['right', 'Right'],
  ['jump', 'Jump'],
  ['fire', 'Main attack'],
  ['alt', 'Second ability'],
  ['q', 'Q ability'],
  ['f', 'Movement ability'],
  ['ult', 'Ultimate'],
  ['scores', 'Scoreboard (hold)'],
  ['calls', 'Team calls (hold)'],
  ['ping', 'Ping where you aim'],
];

/** Up to two keys for each action: the one the player chose, and a second that came with the game. */
export type Keys = Record<Action, string[]>;

/** The keys as the game comes. */
export const DEFAULT_KEYS: Readonly<Keys> = {
  forward: ['KeyW'],
  back: ['KeyS'],
  left: ['KeyA'],
  right: ['KeyD'],
  jump: ['Space'],
  fire: ['Mouse0'],
  alt: ['Mouse2'],
  q: ['KeyQ'],
  f: ['KeyF', 'ShiftLeft'],
  ult: ['KeyE'],
  scores: ['Tab'],
  calls: ['KeyC'],
  ping: ['Mouse1', 'KeyG'],
};

/** The button each action presses in the rules, for those that press one. */
export const ACTION_BUTTON: Partial<Record<Action, number>> = { jump: BTN.JUMP, fire: BTN.FIRE, alt: BTN.ALT, q: BTN.Q, f: BTN.F, ult: BTN.ULT };

/** A key no action may be put on. */
export const RESERVED = new Set(['Escape']);

const KNOWN = /^(Key[A-Z]|Digit[0-9]|Numpad\w+|F[0-9]{1,2}|Arrow(Up|Down|Left|Right)|(Shift|Control|Alt|Meta)(Left|Right)|Space|Tab|Enter|Backspace|CapsLock|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash|Insert|Delete|Home|End|PageUp|PageDown|Mouse[0-4])$/;

/** True for a key or button that can be put to an action. */
export const bindable = (code: string): boolean => KNOWN.test(code) && !RESERVED.has(code);

/** A fresh copy of the keys the game comes with. */
export const defaultKeys = (): Keys => Object.fromEntries(ACTIONS.map(([action]) => [action, [...DEFAULT_KEYS[action]]])) as Keys;

/**
 * The keys from saved settings, made sound: any action missing or broken gets the game's own keys back, unknown
 * keys are dropped, and no key does two things (the first action listed keeps it).
 */
export const soundKeys = (saved: unknown): Keys => {
  const keys = defaultKeys();
  if (!saved || typeof saved !== 'object') return keys;
  const taken = new Set<string>();
  for (const [action] of ACTIONS) {
    const list = (saved as Record<string, unknown>)[action];
    if (!Array.isArray(list)) continue;
    const good = list.filter((code): code is string => typeof code === 'string' && bindable(code)).slice(0, 2);
    keys[action] = good;
  }
  // The first action to name a key keeps it.
  for (const [action] of ACTIONS) {
    keys[action] = keys[action].filter((code) => !taken.has(code));
    for (const code of keys[action]) taken.add(code);
  }
  // An action left with nothing to press gets back whichever of its own keys are still free.
  for (const [action] of ACTIONS) {
    if (keys[action].length > 0) continue;
    keys[action] = DEFAULT_KEYS[action].filter((code) => !taken.has(code));
    for (const code of keys[action]) taken.add(code);
  }
  return keys;
};

/** The keys as one line of text, for an account, which keeps only plain values: `forward=KeyW back=KeyS … f=KeyF+ShiftLeft`. */
export const keysText = (keys: Keys): string => ACTIONS.map(([action]) => `${action}=${keys[action].join('+')}`).join(' ');

/** The keys from a line made by `keysText`, made sound. */
export const keysFromText = (text: string): Keys => {
  const saved: Record<string, string[]> = {};
  for (const part of text.split(' ')) {
    const [action, list = ''] = part.split('=');
    if (action) saved[action] = list ? list.split('+') : [];
  }
  return soundKeys(saved);
};

/**
 * Puts `code` on `action` as its first key, in place of the key it had there. Whatever action had `code` before
 * loses it, so one key never does two things; an action left with no key at all is given the one `action` gave up.
 * @returns the actions that changed.
 */
export const rebind = (keys: Keys, action: Action, code: string): Action[] => {
  if (!bindable(code)) return [];
  const old = keys[action][0];
  const changed = new Set<Action>([action]);
  for (const [other] of ACTIONS) {
    if (other === action || !keys[other].includes(code)) continue;
    keys[other] = keys[other].filter((c) => c !== code);
    // Swapped, rather than left with nothing to press.
    if (keys[other].length === 0 && old && old !== code) keys[other] = [old];
    changed.add(other);
  }
  keys[action] = [code, ...keys[action].slice(1).filter((c) => c !== code)];
  return [...changed];
};

/** True while any key put to `action` is among the keys held down. */
export const isHeld = (keys: Keys, action: Action, down: ReadonlySet<string>): boolean => keys[action].some((code) => down.has(code));

/** The buttons of play pressed by the keys held down, as BTN bits. */
export const heldButtons = (keys: Keys, down: ReadonlySet<string>): number => {
  let bits = 0;
  for (const [action, bit] of Object.entries(ACTION_BUTTON) as Array<[Action, number]>) if (isHeld(keys, action, down)) bits |= bit;
  return bits;
};

/** Which way the keys held down walk: right and ahead are 1, left and back -1, both at once 0. */
export const heldMove = (keys: Keys, down: ReadonlySet<string>): { x: number; z: number } => {
  const on = (action: Action): number => (isHeld(keys, action, down) ? 1 : 0);
  return { x: on('right') - on('left'), z: on('forward') - on('back') };
};

/** The action a key does, if any. */
export const actionOf = (keys: Keys, code: string): Action | null => {
  for (const [action] of ACTIONS) if (keys[action].includes(code)) return action;
  return null;
};

const NAMES: Record<string, [long: string, short: string]> = {
  Mouse0: ['Left mouse', 'LMB'],
  Mouse1: ['Middle mouse', 'MMB'],
  Mouse2: ['Right mouse', 'RMB'],
  Mouse3: ['Mouse 4', 'M4'],
  Mouse4: ['Mouse 5', 'M5'],
  Space: ['Space', 'Space'],
  ShiftLeft: ['Shift', 'Shift'],
  ShiftRight: ['Right Shift', 'RShift'],
  ControlLeft: ['Ctrl', 'Ctrl'],
  ControlRight: ['Right Ctrl', 'RCtrl'],
  AltLeft: ['Alt', 'Alt'],
  AltRight: ['Right Alt', 'RAlt'],
  MetaLeft: ['Win', 'Win'],
  MetaRight: ['Right Win', 'RWin'],
  CapsLock: ['Caps Lock', 'Caps'],
  Backquote: ['`', '`'],
  Minus: ['-', '-'],
  Equal: ['=', '='],
  BracketLeft: ['[', '['],
  BracketRight: [']', ']'],
  Backslash: ['\\', '\\'],
  Semicolon: [';', ';'],
  Quote: ["'", "'"],
  Comma: [',', ','],
  Period: ['.', '.'],
  Slash: ['/', '/'],
  ArrowUp: ['Up arrow', '↑'],
  ArrowDown: ['Down arrow', '↓'],
  ArrowLeft: ['Left arrow', '←'],
  ArrowRight: ['Right arrow', '→'],
  PageUp: ['Page Up', 'PgUp'],
  PageDown: ['Page Down', 'PgDn'],
  Backspace: ['Backspace', 'Bksp'],
  Delete: ['Delete', 'Del'],
  Insert: ['Insert', 'Ins'],
};

/** A key's name as a player knows it: `Q`, `Space`, `Left mouse`. `short` gives the few letters an ability's tile has room for. */
export const keyName = (code: string, short = false): string => {
  const named = NAMES[code];
  if (named) return named[short ? 1 : 0];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
};

/** An action's keys for a sentence, each in its own key cap: `<kbd>F</kbd> or <kbd>Shift</kbd>`. */
export const keysHtml = (keys: Keys, action: Action): string =>
  keys[action].length ? keys[action].map((code) => `<kbd>${keyName(code)}</kbd>`).join(' or ') : '<kbd>none</kbd>';

/** An action's keys in plain words: `F or Shift`. */
export const keysWords = (keys: Keys, action: Action): string => (keys[action].length ? keys[action].map((code) => keyName(code)).join(' or ') : 'no key');

/** Puts the player's keys into a line that names actions in braces: `Hold {scores} for the scores` reads `Hold Tab for the scores`. */
export const sayKeys = (text: string, keys: Keys): string =>
  text.replace(/\{(\w+)\}/g, (whole, action: string) => (action in keys ? keysWords(keys, action as Action) : whole));
