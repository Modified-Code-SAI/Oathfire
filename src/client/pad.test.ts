// A game controller: its sticks with the wobble taken out, its buttons and triggers as presses, which controller
// is in use, and the turning the right stick gives.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { padTurnRate, stickTurn } from './input';
import { DEFAULT_SETTINGS, loadSettings } from './settings';
import { PAD_KEYS, firstKey, keysHtml, keysWords, padName, sayKeys, showPadKeys, defaultKeys } from './keys';
import { DEAD, FULL, Pad, Repeat, kindOf, leanOf } from './pad';

/** A controller as the browser gives it: 17 buttons and four axes, all at rest. */
const fakePad = (index = 0, id = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)') => {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
  const axes = [0, 0, 0, 0];
  return { index, id, connected: true, mapping: 'standard', buttons, axes, timestamp: 0 } as unknown as Gamepad & { buttons: Array<{ pressed: boolean; value: number }>; axes: number[] };
};

const press = (pad: ReturnType<typeof fakePad>, i: number, on = true): void => {
  pad.buttons[i]!.pressed = on;
  pad.buttons[i]!.value = on ? 1 : 0;
};

describe('a stick', () => {
  it('counts for nothing inside its wobble, and all the way near its rim', () => {
    expect(leanOf(0.1, -0.1)).toEqual({ x: 0, y: 0 });
    expect(leanOf(DEAD, 0)).toEqual({ x: 0, y: 0 });
    expect(leanOf(FULL, 0).x).toBeCloseTo(1);
    expect(leanOf(1, 0).x).toBeCloseTo(1);
  });

  it('leans evenly between, and keeps its direction', () => {
    const half = leanOf((DEAD + FULL) / 2, 0);
    expect(half.x).toBeCloseTo(0.5);
    const slant = leanOf(0.5, 0.5);
    expect(slant.x).toBeCloseTo(slant.y);
    expect(Math.hypot(slant.x, slant.y)).toBeLessThanOrEqual(1);
  });
});

describe('the kind of controller', () => {
  it('is told from the name the browser gives it', () => {
    expect(kindOf('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)')).toBe('xbox');
    expect(kindOf('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')).toBe('playstation');
    expect(kindOf('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)')).toBe('playstation');
    expect(kindOf('Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)')).toBe('nintendo');
    expect(kindOf('Some Pad')).toBe('xbox');
  });
});

describe('a controller read each frame', () => {
  it('tells a press and a let go once each, and its sticks with up as ahead', () => {
    const one = fakePad();
    const pad = new Pad(() => [one], null);
    const used: boolean[] = [];
    pad.onUse = (on) => used.push(on);
    pad.poll();
    expect(pad.present).toBe(false);
    press(one, 0);
    one.axes[1] = -1;
    pad.poll();
    expect([...pad.pressed]).toEqual(['a']);
    expect(pad.held.has('a')).toBe(true);
    expect(pad.move.y).toBeCloseTo(1);
    expect(pad.kind).toBe('xbox');
    expect(used).toEqual([true]);
    pad.poll();
    expect(pad.pressed.size).toBe(0);
    press(one, 0, false);
    pad.poll();
    expect([...pad.released]).toEqual(['a']);
    expect(pad.held.size).toBe(0);
  });

  it('presses a trigger part of the way in, and lets it go only once it is mostly let back', () => {
    const one = fakePad();
    const pad = new Pad(() => [one], null);
    one.buttons[7]!.value = 0.3;
    pad.poll();
    expect(pad.held.has('rt')).toBe(false);
    one.buttons[7]!.value = 0.5;
    pad.poll();
    expect(pad.pressed.has('rt')).toBe(true);
    one.buttons[7]!.value = 0.3;
    pad.poll();
    expect(pad.held.has('rt')).toBe(true);
    one.buttons[7]!.value = 0.2;
    pad.poll();
    expect(pad.released.has('rt')).toBe(true);
  });

  it('follows the last controller picked up, and lets go of the one put down', () => {
    const one = fakePad(0);
    const two = fakePad(1, 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c)');
    const pad = new Pad(() => [one, two], null);
    press(one, 5);
    pad.poll();
    expect(pad.held.has('rb')).toBe(true);
    press(two, 3);
    pad.poll();
    expect(pad.kind).toBe('playstation');
    expect(pad.held.has('rb')).toBe(false);
    expect(pad.held.has('y')).toBe(true);
  });

  it('lets everything go when its controller is gone', () => {
    const one = fakePad();
    let pads: Array<Gamepad | null> = [one];
    const pad = new Pad(() => pads, null);
    press(one, 7);
    pad.poll();
    pads = [null];
    pad.poll();
    expect(pad.held.size).toBe(0);
    expect(pad.released.has('rt')).toBe(true);
    expect(pad.present).toBe(false);
  });
});

describe('a controller the browser does not know the layout of', () => {
  const strange = (index: number) => {
    // A joystick: its third axis is a throttle, resting hard over.
    const pad = fakePad(index, 'Generic USB Joystick (Vendor: 0079 Product: 0006)');
    (pad as unknown as { mapping: string }).mapping = '';
    pad.axes[2] = -1;
    return pad;
  };

  it('is not read: an axis at rest hard over turns nothing and presses nothing', () => {
    const stick = strange(0);
    const pad = new Pad(() => [stick], null);
    for (let i = 0; i < 5; i++) pad.poll();
    expect(pad.present).toBe(false);
    expect(pad.inUse).toBe(false);
    expect(pad.look).toEqual({ x: 0, y: 0 });
  });

  it('is told of once, when a button on it is pressed', () => {
    const stick = strange(0);
    const pad = new Pad(() => [stick], null);
    let told = 0;
    pad.onStrange = () => told++;
    pad.poll();
    expect(told).toBe(0);
    press(stick, 3);
    pad.poll();
    pad.poll();
    expect(told).toBe(1);
    expect(pad.held.size).toBe(0);
  });

  it('does not take a known controller\'s buttons away from it, frame after frame', () => {
    const stick = strange(0);
    const good = fakePad(1);
    const pad = new Pad(() => [stick, good], null);
    press(good, 0);
    good.axes[1] = -1;
    pad.poll();
    expect([...pad.pressed]).toEqual(['a']);
    for (let i = 0; i < 6; i++) {
      pad.poll();
      expect(pad.held.has('a')).toBe(true);
      expect(pad.pressed.size + pad.released.size).toBe(0);
      expect(pad.move.y).toBeCloseTo(1);
    }
  });
});

describe('a stick that reads as no number at all', () => {
  it('is a stick at rest', () => {
    expect(leanOf(NaN, 0)).toEqual({ x: 0, y: 0 });
    expect(leanOf(0, NaN)).toEqual({ x: 0, y: 0 });
    expect(leanOf(Infinity, 1)).toEqual({ x: 0, y: 0 });
    const one = fakePad();
    one.axes[0] = NaN;
    one.axes[3] = -Infinity;
    press(one, 0);
    const pad = new Pad(() => [one], null);
    pad.poll();
    expect(pad.move).toEqual({ x: 0, y: 0 });
    expect(pad.look).toEqual({ x: 0, y: 0 });
    expect(pad.held.has('a')).toBe(true);
  });
});

describe('a direction held in the menus', () => {
  it('moves once, then again after a wait, then steadily', () => {
    const repeat = new Repeat(0.4, 0.1);
    expect(repeat.step('down', 0.016)).toBe('down');
    expect(repeat.step('down', 0.2)).toBeNull();
    expect(repeat.step('down', 0.25)).toBe('down');
    expect(repeat.step('down', 0.05)).toBeNull();
    expect(repeat.step('down', 0.06)).toBe('down');
    expect(repeat.step(null, 0.016)).toBeNull();
    expect(repeat.step('up', 0.016)).toBe('up');
  });
});

describe('the right stick', () => {
  it('turns faster with a faster look speed, from a slow aim to a quick turn', () => {
    expect(padTurnRate(1)).toBeCloseTo(70);
    expect(padTurnRate(100)).toBeCloseTo(480);
    expect(padTurnRate(50)).toBeGreaterThan(150);
    expect(padTurnRate(50)).toBeLessThan(220);
  });

  it('turns with the square of its lean, left as yaw grows, and slower up and down', () => {
    const full = stickTurn({ x: 1, y: 0 }, 50, 0);
    const half = stickTurn({ x: 0.5, y: 0 }, 50, 0);
    expect(full.yaw).toBeLessThan(0);
    expect(half.yaw / full.yaw).toBeCloseTo(0.25);
    const up = stickTurn({ x: 0, y: 1 }, 50, 0);
    expect(up.pitch).toBeGreaterThan(0);
    expect(up.pitch).toBeLessThan(-full.yaw);
    // Held all the way round, it speeds up to turn the player round.
    expect(stickTurn({ x: 1, y: 0 }, 50, 1).yaw).toBeLessThan(full.yaw * 1.5);
  });
});

describe('the hints with a controller in use', () => {
  it('name its buttons as they are printed on it, and the keys again once it is put down', () => {
    const keys = defaultKeys();
    showPadKeys('xbox');
    expect(keysHtml(keys, 'fire')).toBe('<kbd class="pad">RT</kbd>');
    expect(keysWords(keys, 'f')).toBe('LB');
    expect(firstKey(keys, 'ult', true)).toBe('Y');
    expect(sayKeys('Hold {scores} for the scores', keys)).toBe('Hold View for the scores');
    showPadKeys('playstation');
    expect(keysWords(keys, 'jump')).toBe('✕');
    expect(keysWords(keys, 'alt')).toBe('L2');
    showPadKeys('nintendo');
    expect(keysWords(keys, 'jump')).toBe('B');
    // Walking has no button: it is the stick, so its keys are still named.
    expect(keysWords(keys, 'forward')).toBe('W');
    // The Settings page asks for the keys themselves.
    expect(keysHtml(keys, 'fire', null)).toBe('<kbd>Left mouse</kbd>');
    showPadKeys(null);
    expect(keysWords(keys, 'fire')).toBe('Left mouse');
    expect(firstKey(keys, 'ult', true)).toBe('E');
  });

  it('put every button of play on a button of its own', () => {
    const buttons = Object.values(PAD_KEYS);
    expect(new Set(buttons).size).toBe(buttons.length);
    for (const action of ['jump', 'fire', 'alt', 'q', 'f', 'ult'] as const) expect(PAD_KEYS[action]).toBeTruthy();
    expect(padName('xbox', 'menu')).toBe('Menu');
  });
});

describe('the controller settings', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('come as a middling look speed, gentle aim assist and vibration on', () => {
    expect(DEFAULT_SETTINGS.padLook).toBe(50);
    expect(DEFAULT_SETTINGS.aimAssist).toBe('gentle');
    expect(DEFAULT_SETTINGS.rumble).toBe(true);
  });

  it('are put back as they come when what was kept is not sound', () => {
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ padLook: 500, aimAssist: 'total', rumble: 'yes' }), setItem: () => {} });
    const kept = loadSettings();
    expect(kept.padLook).toBe(50);
    expect(kept.aimAssist).toBe('gentle');
    expect(kept.rumble).toBe(true);
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ padLook: 80, aimAssist: 'off', rumble: false }), setItem: () => {} });
    expect(loadSettings()).toMatchObject({ padLook: 80, aimAssist: 'off', rumble: false });
  });
});
