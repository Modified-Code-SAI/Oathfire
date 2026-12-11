import { describe, expect, it } from 'vitest';
import { BTN } from '../sim/types';
import { ACTIONS, DEFAULT_KEYS, PAD_KEYS, actionOf, bindable, defaultKeys, heldButtons, heldMove, keyName, keysFromText, keysHtml, keysText, rebind, sayKeys, soundKeys } from './keys';
import { DEFAULT_SETTINGS, fittedFov, syncedOf, takeSynced, verticalFov } from './settings';

const everyKey = (keys: Record<string, string[]>): string[] => Object.values(keys).flat();

describe('the keys as the game comes', () => {
  it('give every action a key, and no key two actions', () => {
    const keys = defaultKeys();
    for (const [action] of ACTIONS) expect(keys[action].length).toBeGreaterThan(0);
    const all = everyKey(keys);
    expect(new Set(all).size).toBe(all.length);
  });

  it('are a fresh copy each time', () => {
    const keys = defaultKeys();
    keys.jump.push('KeyX');
    expect(DEFAULT_KEYS.jump).toEqual(['Space']);
  });

  it('play as before: W A S D to move, the mouse to attack, Q F Shift E, Tab for the scores', () => {
    const keys = defaultKeys();
    expect(heldMove(keys, new Set(['KeyW', 'KeyD']))).toEqual({ x: 1, z: 1 });
    expect(heldMove(keys, new Set(['KeyA', 'KeyD', 'KeyS']))).toEqual({ x: 0, z: -1 });
    expect(heldButtons(keys, new Set(['Mouse0', 'Mouse2']))).toBe(BTN.FIRE | BTN.ALT);
    expect(heldButtons(keys, new Set(['ShiftLeft']))).toBe(BTN.F);
    expect(heldButtons(keys, new Set(['KeyQ', 'KeyE', 'Space']))).toBe(BTN.Q | BTN.ULT | BTN.JUMP);
    expect(heldButtons(keys, new Set(['Tab', 'KeyW']))).toBe(0);
    expect(actionOf(keys, 'Tab')).toBe('scores');
  });

  it('changes the view with V, or a press of a controller\'s right stick', () => {
    const keys = defaultKeys();
    expect(actionOf(keys, 'KeyV')).toBe('camera');
    // It presses nothing in the rules: the view is the player's own.
    expect(heldButtons(keys, new Set(['KeyV']))).toBe(0);
    expect(PAD_KEYS.camera).toBe('rs');
    expect(sayKeys('Press {camera}.', keys)).toBe('Press V.');
    // Keys saved before there was a view key get V for it, unless something else already has V.
    expect(soundKeys({ jump: ['Space'] }).camera).toEqual(['KeyV']);
    expect(soundKeys({ jump: ['KeyV'] }).camera).toEqual([]);
    // And it is told to an account with the rest, and read back.
    expect(keysFromText(keysText(keys)).camera).toEqual(['KeyV']);
  });

  it('holds C for the team calls, and pings with the middle mouse button or G', () => {
    const keys = defaultKeys();
    expect(actionOf(keys, 'KeyC')).toBe('calls');
    expect(actionOf(keys, 'Mouse1')).toBe('ping');
    expect(actionOf(keys, 'KeyG')).toBe('ping');
    // Keys saved before there were calls get the calls' keys, unless something else already has them.
    expect(soundKeys({ jump: ['KeyC'] }).calls).toEqual([]);
    expect(soundKeys({ jump: ['Space'] }).calls).toEqual(['KeyC']);
  });
});

describe('putting a key on an action', () => {
  it('moves the key there and frees the one it had', () => {
    const keys = defaultKeys();
    expect(rebind(keys, 'jump', 'KeyX')).toEqual(['jump']);
    expect(keys.jump).toEqual(['KeyX']);
    expect(actionOf(keys, 'Space')).toBeNull();
    expect(heldButtons(keys, new Set(['KeyX']))).toBe(BTN.JUMP);
  });

  it('swaps with an action that had the key, so neither is left with nothing', () => {
    const keys = defaultKeys();
    expect(rebind(keys, 'q', 'KeyE').sort()).toEqual(['q', 'ult']);
    expect(keys.q).toEqual(['KeyE']);
    expect(keys.ult).toEqual(['KeyQ']);
  });

  it('takes one of two keys without a swap, the other staying', () => {
    const keys = defaultKeys();
    rebind(keys, 'jump', 'ShiftLeft');
    expect(keys.jump).toEqual(['ShiftLeft']);
    expect(keys.f).toEqual(['KeyF']);
    expect(actionOf(keys, 'Space')).toBeNull();
  });

  it('keeps the second key that came with the game', () => {
    const keys = defaultKeys();
    rebind(keys, 'f', 'KeyX');
    expect(keys.f).toEqual(['KeyX', 'ShiftLeft']);
  });

  it('takes mouse buttons as well as keys', () => {
    const keys = defaultKeys();
    rebind(keys, 'f', 'Mouse3');
    expect(heldButtons(keys, new Set(['Mouse3']))).toBe(BTN.F);
    rebind(keys, 'fire', 'Mouse2');
    expect(keys.fire).toEqual(['Mouse2']);
    expect(keys.alt).toEqual(['Mouse0']);
  });

  it('never puts anything on Esc, or on a key it does not know', () => {
    const keys = defaultKeys();
    expect(bindable('Escape')).toBe(false);
    expect(rebind(keys, 'jump', 'Escape')).toEqual([]);
    expect(rebind(keys, 'jump', 'MediaPlayPause')).toEqual([]);
    expect(keys.jump).toEqual(['Space']);
    for (const code of ['KeyZ', 'Digit4', 'F5', 'ControlLeft', 'Backquote', 'Numpad0', 'Mouse4']) expect(bindable(code)).toBe(true);
  });

  it('keeps one key to one action, whatever is put where', () => {
    const keys = defaultKeys();
    const codes = ['KeyQ', 'KeyE', 'Space', 'Mouse0', 'ShiftLeft', 'KeyF', 'Tab', 'KeyW', 'KeyZ', 'Mouse2'];
    let n = 7;
    for (let i = 0; i < 300; i++) {
      n = (n * 1103515245 + 12345) % 2147483648;
      const [action] = ACTIONS[n % ACTIONS.length]!;
      rebind(keys, action, codes[(n >> 8) % codes.length]!);
      const all = everyKey(keys);
      expect(new Set(all).size).toBe(all.length);
      for (const [a] of ACTIONS) expect(keys[a].length).toBeGreaterThan(0);
    }
  });
});

describe('keys read back from what was saved', () => {
  it('drop what is broken or unknown and keep the rest', () => {
    const keys = soundKeys({ jump: ['KeyC', 'Escape', 7, 'Nonsense'], fire: 'Mouse0', q: [] });
    expect(keys.jump).toEqual(['KeyC']);
    expect(keys.fire).toEqual(['Mouse0']);
    expect(keys.q).toEqual(['KeyQ']);
    expect(soundKeys(null)).toEqual(defaultKeys());
    expect(soundKeys('W')).toEqual(defaultKeys());
  });

  it('give a key to the first action that names it, and an action left bare its own free keys', () => {
    const keys = soundKeys({ forward: ['KeyQ'], q: ['KeyQ'] });
    expect(keys.forward).toEqual(['KeyQ']);
    // Q's only key of its own is taken: it is left with none rather than given another action's.
    expect(keys.q).toEqual([]);
    const keys2 = soundKeys({ forward: ['KeyE'], ult: ['KeyE'] });
    expect(keys2.ult).toEqual([]);
    const keys3 = soundKeys({ jump: ['KeyF'] });
    expect(keys3.jump).toEqual(['KeyF']);
    expect(keys3.f).toEqual(['ShiftLeft']);
  });

  it('go to an account as a line of text and come back the same', () => {
    const keys = defaultKeys();
    rebind(keys, 'f', 'Mouse4');
    rebind(keys, 'scores', 'CapsLock');
    const text = keysText(keys);
    expect(text).toContain('f=Mouse4+ShiftLeft');
    expect(keysFromText(text)).toEqual(keys);
    expect(keysFromText('')).toEqual(defaultKeys());
  });
});

describe('naming keys', () => {
  it('as a player knows them', () => {
    expect(keyName('KeyQ')).toBe('Q');
    expect(keyName('Digit3')).toBe('3');
    expect(keyName('Mouse0')).toBe('Left mouse');
    expect(keyName('Mouse0', true)).toBe('LMB');
    expect(keyName('ShiftLeft')).toBe('Shift');
    expect(keyName('Numpad5')).toBe('Num 5');
    expect(keyName('F5')).toBe('F5');
  });

  it('in a sentence, and in a tip', () => {
    const keys = defaultKeys();
    expect(keysHtml(keys, 'f')).toBe('<kbd>F</kbd> or <kbd>Shift</kbd>');
    expect(sayKeys('Hold {scores} for the scores. {f} moves you. {nothing} stays.', keys)).toBe('Hold Tab for the scores. F or Shift moves you. {nothing} stays.');
    rebind(keys, 'scores', 'KeyB');
    expect(sayKeys('Hold {scores}.', keys)).toBe('Hold B.');
  });
});

describe('the keys and an account', () => {
  it('follow the player to another computer', () => {
    const mine = { ...DEFAULT_SETTINGS, keys: defaultKeys() };
    rebind(mine.keys, 'jump', 'KeyC');
    mine.effects = 0.4;
    mine.foeColor = 'yellow';
    const synced = syncedOf(mine);
    expect(typeof synced.keys).toBe('string');
    const there = { ...DEFAULT_SETTINGS, keys: defaultKeys() };
    const changed = takeSynced(there, synced);
    expect(changed).toEqual(expect.arrayContaining(['keys', 'effects', 'foeColor']));
    expect(there.keys.jump).toEqual(['KeyC']);
    expect(there.effects).toBe(0.4);
    expect(there.foeColor).toBe('yellow');
    // Nothing has changed the second time.
    expect(takeSynced(there, synced)).toEqual([]);
  });

  it('leave out what is not sound', () => {
    const there = { ...DEFAULT_SETTINGS, keys: defaultKeys() };
    expect(takeSynced(there, { keys: 5, shake: 3, crosshair: 'star', foeColor: 'green', crossSize: 400, difficulty: 'nightmare' })).toEqual([]);
    expect(there.keys).toEqual(defaultKeys());
  });

  it('carry each of the six bot settings, including the new ones', () => {
    for (const difficulty of ['superEasy', 'tough', 'extreme', 'easy'] as const) {
      const there = { ...DEFAULT_SETTINGS, keys: defaultKeys() };
      expect(takeSynced(there, { difficulty })).toEqual(['difficulty']);
      expect(there.difficulty).toBe(difficulty);
    }
  });
});

describe('a screen wider than 16:9', () => {
  const v = verticalFov(103);
  const sideways = (vertical: number, aspect: number): number => (2 * Math.atan(Math.tan((vertical * Math.PI) / 360) * aspect) * 180) / Math.PI;

  it('sees more to the sides, as far as the wide view allows', () => {
    expect(fittedFov(v, 16 / 9, Infinity)).toBeCloseTo(v);
    expect(fittedFov(v, 32 / 9, Infinity)).toBeCloseTo(v);
    expect(sideways(fittedFov(v, 32 / 9, Infinity), 32 / 9)).toBeGreaterThan(135);
  });

  it('kept to 21:9, a 32:9 screen sees as far to the sides as a 21:9 one, and less up and down', () => {
    const wide = fittedFov(v, 32 / 9, 21 / 9);
    expect(sideways(wide, 32 / 9)).toBeCloseTo(sideways(v, 21 / 9), 5);
    expect(wide).toBeLessThan(v);
    // A screen no wider than the limit is not touched.
    expect(fittedFov(v, 16 / 9, 21 / 9)).toBeCloseTo(v);
  });

  it('kept to 16:9, sees what a 16:9 screen sees to the sides', () => {
    expect(sideways(fittedFov(v, 32 / 9, 16 / 9), 32 / 9)).toBeCloseTo(103, 5);
  });
});

describe("the enemy's colour", () => {
  it('changes in place, so what the world already holds follows it', async () => {
    const { FOE_FX, FOE_GLOW, FOE_TONES, TEAM_COLORS, setFoeColor } = await import('./teamColors');
    const fx = FOE_FX;
    setFoeColor('yellow');
    expect(TEAM_COLORS.foe).toBe(FOE_TONES.yellow.rim);
    expect(fx).toEqual(FOE_TONES.yellow.fx);
    expect(FOE_GLOW).toEqual(FOE_TONES.yellow.glow);
    setFoeColor('nonsense' as never);
    expect(TEAM_COLORS.foe).toBe(FOE_TONES.red.rim);
    expect(fx).toEqual(FOE_TONES.red.fx);
    // Friends stay blue whatever the enemy is.
    expect(TEAM_COLORS.friend).toBe(0x5cbcff);
  });
});
