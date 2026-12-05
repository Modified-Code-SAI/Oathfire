// Aim assist for a controller: it slows the turn over an enemy in plain sight, follows some of their drift while
// the player moves or turns, and never aims on its own.

import { describe, expect, it } from 'vitest';
import { AimAssist, type AimTarget, bearingOf, closeness } from './aim';

const eye = { x: 0, y: 1.6, z: 0 };
/** An enemy standing `far` metres straight ahead (toward -z), `side` metres to the right. */
const foe = (far: number, side = 0, id = 1): AimTarget => ({ id, x: side, z: -far, low: 0.25, high: 1.7, radius: 0.45 });
const always = (): boolean => true;
const dt = 1 / 60;

describe('where an enemy is', () => {
  it('is the yaw and pitch that look at the part of it level with the aim', () => {
    const b = bearingOf(eye, 0, foe(10));
    expect(b.yaw).toBeCloseTo(0);
    expect(b.pitch).toBeCloseTo(0);
    expect(b.far).toBeCloseTo(10);
    // Looking far up, the aim is level with the top of the body, no higher.
    const up = bearingOf(eye, 1, foe(10));
    expect(up.pitch).toBeCloseTo(Math.atan2(0.1, 10));
    // To the right is a smaller yaw: yaw grows turning left.
    expect(bearingOf(eye, 0, foe(10, 2)).yaw).toBeLessThan(0);
  });

  it('is close over the body, and less so out to the edge of the reach round it', () => {
    expect(closeness(0, 10, 0.45)).toBe(1);
    const edge = Math.atan2(0.45 + 0.75, 10);
    expect(closeness(edge * 0.8, 10, 0.45)).toBeGreaterThan(0);
    expect(closeness(edge * 0.8, 10, 0.45)).toBeLessThan(1);
    expect(closeness(edge * 1.01, 10, 0.45)).toBe(0);
  });
});

describe('the aim assist', () => {
  it('slows the turn over an enemy, and does nothing away from one', () => {
    const assist = new AimAssist();
    const on = assist.step(dt, eye, 0, 0, [foe(10)], 'gentle', false, always);
    expect(on.slow).toBeCloseTo(0.65);
    expect(on.target).toBe(1);
    const away = assist.step(dt, eye, 0.6, 0, [foe(10)], 'gentle', false, always);
    expect(away.slow).toBe(1);
    expect(away.target).toBe(-1);
  });

  it('is stronger when asked, and nothing when off', () => {
    expect(new AimAssist().step(dt, eye, 0, 0, [foe(10)], 'strong', false, always).slow).toBeCloseTo(0.5);
    expect(new AimAssist().step(dt, eye, 0, 0, [foe(10)], 'off', true, always).slow).toBe(1);
  });

  it('does not help with an enemy behind a wall, or too far to matter', () => {
    expect(new AimAssist().step(dt, eye, 0, 0, [foe(10)], 'gentle', false, () => false).target).toBe(-1);
    expect(new AimAssist().step(dt, eye, 0, 0, [foe(60)], 'gentle', false, always).target).toBe(-1);
  });

  it('helps with the enemy nearest the crosshair', () => {
    const near = foe(10, 0.3, 1);
    const far = foe(10, -0.9, 2);
    expect(new AimAssist().step(dt, eye, 0, 0, [far, near], 'gentle', false, always).target).toBe(1);
  });

  it('follows an enemy running across, the way they go, but only while the player steers', () => {
    const assist = new AimAssist();
    assist.step(dt, eye, 0, 0, [foe(10, 0)], 'gentle', true, always);
    // They ran to the right: the view is turned a little that way (yaw falls).
    const moved = assist.step(dt, eye, 0, 0, [foe(10, 0.05)], 'gentle', true, always);
    expect(moved.yaw).toBeLessThan(0);
    expect(Math.abs(moved.yaw)).toBeLessThan(Math.abs(Math.atan2(0.05, 10) / dt));
    // With the sticks let go, it does not follow: it never aims on its own.
    const idle = assist.step(dt, eye, 0, 0, [foe(10, 0.1)], 'gentle', false, always);
    expect(idle.yaw).toBe(0);
  });

  it('does not follow a leap across the map, such as a respawn', () => {
    const assist = new AimAssist();
    assist.step(dt, eye, 0, 0, [foe(10, 0)], 'gentle', true, always);
    const jumped = assist.step(dt, eye, 0, 0, [foe(10, 0.9)], 'gentle', true, always);
    expect(Math.abs(jumped.yaw)).toBeLessThanOrEqual(3 * 0.4 + 1e-9);
  });
});
