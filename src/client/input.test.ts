// The mouse wheel as the game reads it: turns of the wheel counted into steps of the view (view/shoulderView.ts),
// plus graceful drag-look fallback and dual-stick touch input integration.

import { describe, expect, it } from 'vitest';
import { BTN } from '../sim/types';
import { Input, VIEW_NOTCH, WheelSteps, applyLookCounts, shouldUseDragLookFallback, wheelTurn } from './input';
import { DEFAULT_SETTINGS } from './settings';

describe('a turn of the mouse wheel', () => {
  it('is counted the same whether the browser tells it in dots, lines or pages', () => {
    expect(wheelTurn(100, 0)).toBe(100);
    // Three lines, as some browsers tell a notch, is a notch.
    expect(wheelTurn(3, 1)).toBeGreaterThanOrEqual(VIEW_NOTCH);
    expect(wheelTurn(1, 2)).toBeGreaterThanOrEqual(VIEW_NOTCH);
    expect(wheelTurn(-3, 1)).toBeLessThanOrEqual(-VIEW_NOTCH);
  });
});

describe('steps of the view from the wheel', () => {
  it('one notch toward the player is one step out, and one away is one step back in', () => {
    const wheel = new WheelSteps();
    expect(wheel.take(100, 1)).toBe(1);
    expect(wheel.take(-100, 2)).toBe(-1);
    expect(wheel.take(0, 3)).toBe(0);
  });

  it('a notch a moment after another is another step', () => {
    const wheel = new WheelSteps();
    expect(wheel.take(120, 1)).toBe(1);
    expect(wheel.take(120, 1.15)).toBe(1);
    expect(wheel.take(120, 1.3)).toBe(1);
  });

  it('a wheel that sends many small turns steps once for each notch\'s worth, not once for each turn', () => {
    const wheel = new WheelSteps();
    let steps = 0;
    // A touch pad's long glide: two hundred small turns over a second, four notches' worth and more in all.
    for (let i = 0; i < 200; i++) steps += wheel.take(1.5, 1 + i * 0.005);
    expect(steps).toBeGreaterThanOrEqual(3);
    expect(steps).toBeLessThanOrEqual(5);
  });

  it('a free-spinning wheel cannot go through every view in one flick', () => {
    const wheel = new WheelSteps();
    let steps = 0;
    // Ten notches inside a twentieth of a second.
    for (let i = 0; i < 10; i++) steps += wheel.take(120, 1 + i * 0.005);
    expect(steps).toBe(1);
  });

  it('small turns left alone for a moment are forgotten, and so is a turn the other way', () => {
    const wheel = new WheelSteps();
    expect(wheel.take(40, 1)).toBe(0);
    // Not added to a turn made a second later.
    expect(wheel.take(40, 2)).toBe(0);
    expect(wheel.take(40, 2.1)).toBe(1);
    // Most of a notch one way, then the other way: the count starts again.
    expect(wheel.take(50, 4)).toBe(0);
    expect(wheel.take(-50, 4.05)).toBe(0);
    expect(wheel.take(-50, 4.1)).toBe(-1);
  });
});

describe('drag-look fallback and TouchControls integration', () => {
  it('enables drag-look fallback automatically for ?agent=1 or when Pointer Lock is absent', () => {
    expect(shouldUseDragLookFallback('?agent=1', true)).toBe(true);
    expect(shouldUseDragLookFallback('?mode=raid&agent=1', true)).toBe(true);
    expect(shouldUseDragLookFallback('', false)).toBe(true);
    expect(shouldUseDragLookFallback('?mode=raid', true)).toBe(false);
    expect(shouldUseDragLookFallback('', true)).toBe(false);
  });

  it('rotates yaw/pitch smoothly via applyLookCounts and clamps vertical pitch cleanly', () => {
    const turned = applyLookCounts(0, 0, 100, -50, 50, false);
    expect(turned.yaw).toBeLessThan(0);
    expect(turned.pitch).toBeGreaterThan(0);

    const inverted = applyLookCounts(0, 0, 100, -50, 50, true);
    expect(inverted.pitch).toBeCloseTo(-turned.pitch, 6);

    const clamped = applyLookCounts(0, 0, 0, -99999, 100, false);
    expect(clamped.pitch).toBeLessThanOrEqual(1.55);
  });

  it('supports enableDragLookFallback and applyTouch directly inside Input.sample()', () => {
    const stubCanvas = {} as HTMLCanvasElement;
    const input = new Input(stubCanvas, { ...DEFAULT_SETTINGS });
    // Without requestPointerLock on stubCanvas, fallback auto-activates cleanly without throwing.
    expect(input.usingDragFallback).toBe(true);

    let fallbackEvents = 0;
    input.onFallbackChange = () => {
      fallbackEvents++;
    };
    input.enableDragLookFallback(false);
    expect(input.usingDragFallback).toBe(false);
    expect(fallbackEvents).toBe(1);

    // Calling lock() when Pointer Lock is unavailable falls back gracefully instead of throwing.
    input.lock();
    expect(input.usingDragFallback).toBe(true);

    const pressedBits: number[] = [];
    input.onPress = (bit) => pressedBits.push(bit);

    input.applyTouch({
      moveX: 0.6,
      moveZ: 0.9,
      buttons: BTN.FIRE | BTN.Q,
      lookDeltaX: 40,
      lookDeltaY: -20,
    });
    expect(input.moving()).toBe(true);
    expect(pressedBits).toEqual([BTN.FIRE, BTN.Q]);

    const cmd = input.sample();
    expect(cmd.moveX).toBeCloseTo(0.6, 5);
    expect(cmd.moveZ).toBeCloseTo(0.9, 5);
    expect(cmd.buttons).toBe(BTN.FIRE | BTN.Q);
    expect(cmd.yaw).toBeLessThan(0);
    expect(cmd.pitch).toBeGreaterThan(0);

    // Holding the same button next frame does not re-fire onPress, and releasing clears movement/buttons.
    input.applyTouch({ moveX: 0, moveZ: 0, buttons: BTN.FIRE, lookDeltaX: 0, lookDeltaY: 0 });
    expect(pressedBits).toEqual([BTN.FIRE, BTN.Q]);
    expect(input.sample().buttons).toBe(BTN.FIRE);

    input.letGo();
    expect(input.moving()).toBe(false);
    expect(input.sample()).toMatchObject({ moveX: 0, moveZ: 0, buttons: 0 });
  });
});
