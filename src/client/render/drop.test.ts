import { describe, expect, it } from 'vitest';
import { MOVE } from '../../sim/data';
import { DROP, Drop, type DropTurns } from './drop';

const G = MOVE.gravity;

/** Falls from rest at `from` metres, or jumps from the ground at `speed`, to the ground at 0: the turns each sixtieth. */
const fall = (drop: Drop, from: number, speed = 0, free = true): DropTurns[] => {
  const out: DropTurns[] = [];
  let y = from, vy = speed;
  drop.step(1 / 60, y, true, true, free);
  for (let i = 0; i < 600 && (y > 0 || vy > 0); i++) {
    vy -= G / 60;
    y = Math.max(0, y + vy / 60);
    out.push({ ...drop.step(1 / 60, y, false, true, free) });
  }
  out.push({ ...drop.step(1 / 60, 0, true, true, free) });
  return out;
};

describe('dropping from a height', () => {
  it('does not show in a jump on level ground, whose top is too low', () => {
    const turns = fall(new Drop(), 0, MOVE.jumpSpeed);
    expect(Math.max(...turns.map((t) => t.amount))).toBe(0);
  });

  it('reaches for the ground and puts the arms out off a roof, most of it by the landing', () => {
    const turns = fall(new Drop(), 5);
    const last = turns.at(-2)!;
    expect(last.reach).toBeGreaterThan(0.85);
    expect(last.outLeft).toBeGreaterThan(0.85 * (DROP.out - DROP.wave));
    expect(last.outRight).toBeGreaterThan(0.85 * (DROP.out - DROP.wave));
    expect(last.armsUp).toBeGreaterThan(0);
    expect(last.chest).toBeLessThan(0);
    // Nothing for the first metre and more of it.
    const y = (i: number): number => 5 - 0.5 * G * ((i + 1) / 60) ** 2;
    turns.slice(0, 20).forEach((t, i) => { if (y(i) > 5 - DROP.from) expect(t.amount).toBe(0); });
  });

  it('shows some of it off a wall top, and goes quickly on landing', () => {
    const drop = new Drop();
    const turns = fall(drop, 2.5);
    expect(turns.at(-2)!.amount).toBeGreaterThan(0.2);
    expect(turns.at(-2)!.amount).toBeLessThan(0.9);
    for (let i = 0; i < 12; i++) drop.step(1 / 60, 0, true, true, true);
    expect(drop.turns.amount).toBeLessThan(0.05);
  });

  it('counts from the top of a jump, so a jump off a ledge shows it', () => {
    const off = fall(new Drop(), 1.6, MOVE.jumpSpeed);
    expect(off.at(-2)!.amount).toBeGreaterThan(0.3);
  });

  it('leaves a body thrown by a blow, or down, alone', () => {
    expect(Math.max(...fall(new Drop(), 6, 0, false).map((t) => t.amount))).toBe(0);
    const drop = new Drop();
    drop.step(1 / 60, 8, false, false, true);
    for (let i = 0; i < 30; i++) drop.step(1 / 60, 8 - i * 0.2, false, false, true);
    expect(drop.turns.amount).toBe(0);
  });
});
