// The mouse wheel as the game reads it: turns of the wheel counted into steps of the view (view/shoulderView.ts).

import { describe, expect, it } from 'vitest';
import { VIEW_NOTCH, WheelSteps, wheelTurn } from './input';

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
