import { describe, expect, it } from 'vitest';
import { HEFT } from '../feel/heft';
import { BLOW, Blow, type BlowTurns, blowPace, blowStrength } from './blow';

/** Plays a blow `length` seconds long to its end and a little past it: the turns each sixtieth. */
const play = (blow: Blow, length: number, side: 1 | -1, strength = 1): BlowTurns[] => {
  blow.start(length, side, strength);
  const out: BlowTurns[] = [];
  for (let t = 0; t < length + 0.1; t += 1 / 60) out.push({ ...blow.step(1 / 60) });
  return out;
};

describe('a blow from the ground up', () => {
  it('rocks back winding up, then drops the hips and goes forward as it lands, and comes back by the end', () => {
    const length = 0.5;
    const turns = play(new Blow(), length, 1);
    const at = (share: number): BlowTurns => turns[Math.round((share * length * 60)) - 1]!;
    const wound = at(BLOW.wound), lands = at(BLOW.lands);
    expect(wound.ahead).toBeLessThan(0);
    expect(wound.hips).toBeLessThan(0);
    expect(wound.chest).toBeLessThan(0);
    expect(lands.down).toBeGreaterThan(0.9 * BLOW.down);
    expect(lands.ahead).toBeGreaterThan(0.9 * BLOW.ahead);
    expect(lands.hips).toBeGreaterThan(0.9 * BLOW.hips);
    expect(lands.chest).toBeGreaterThan(0.9 * BLOW.chest);
    // Nothing is left of it after its move.
    expect(turns.at(-1)).toEqual({ down: 0, ahead: 0, hips: 0, chest: 0 });
    // The most is as it lands.
    expect(Math.max(...turns.map((t) => t.down))).toBeLessThanOrEqual(BLOW.down + 1e-9);
  });

  it('turns the hips the other way for a blow struck across to the right', () => {
    const turns = play(new Blow(), 0.5, -1);
    expect(Math.min(...turns.map((t) => t.hips))).toBeLessThan(-0.9 * BLOW.hips);
    expect(Math.max(...turns.map((t) => t.hips))).toBeGreaterThan(0);
  });

  it('carries on from the last blow when the next comes before it is over, without a jump', () => {
    const blow = new Blow();
    blow.start(0.5, 1, 1);
    for (let i = 0; i < 14; i++) blow.step(1 / 60);
    const was = { ...blow.turns };
    expect(was.down).toBeGreaterThan(0.5 * BLOW.down);
    blow.start(0.5, -1, 1);
    const next = blow.step(1 / 60);
    expect(Math.abs(next.down - was.down)).toBeLessThan(0.01);
    expect(Math.abs(next.hips - was.hips)).toBeLessThan(0.05);
    expect(Math.abs(next.ahead - was.ahead)).toBeLessThan(0.02);
  });

  it('lets go at once when stopped', () => {
    const blow = new Blow();
    blow.start(0.5, 1, 1);
    for (let i = 0; i < 12; i++) blow.step(1 / 60);
    blow.stop();
    expect(blow.active).toBe(false);
    expect(blow.step(1 / 60)).toEqual({ down: 0, ahead: 0, hips: 0, chest: 0 });
  });

  it('puts more of a heavy hero into it than a light one, and less running', () => {
    expect(blowStrength(HEFT.templar, 0)).toBeCloseTo(1, 6);
    expect(blowStrength(HEFT.warrior, 0)).toBeGreaterThan(1);
    expect(blowStrength(HEFT.rogue, 0)).toBeLessThan(0.6);
    expect(blowStrength(HEFT.templar, 1)).toBeCloseTo(BLOW.running, 6);
    expect(blowStrength(HEFT.templar, 0.5)).toBeGreaterThan(BLOW.running);
    const light = play(new Blow(), 0.5, 1, blowStrength(HEFT.rogue, 0));
    expect(Math.max(...light.map((t) => t.down))).toBeLessThan(0.6 * BLOW.down);
  });
});

describe('blows too quick for the body', () => {
  it('puts the whole body into a swing of half a second, none into a hammer flung six times a second', () => {
    expect(blowPace(0.49)).toBe(1);
    expect(blowPace(BLOW.slow)).toBe(1);
    // The templar's hammers: 0.64 s of move played at 3.96 times, every 0.17 s.
    expect(blowPace(0.56 / 3.96)).toBe(0);
    const twin = blowPace(0.56 / 2.25);
    expect(twin).toBeGreaterThan(0);
    expect(twin).toBeLessThan(0.5);
  });
});
