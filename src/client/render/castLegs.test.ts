import { describe, expect, it } from 'vitest';
import { Blow, type BlowTurns } from './blow';
import { CAST_LEG_KEYS, castLegs } from './castLegs';
import { CAST_MOVES, CAST_MOVE_KEYS } from './castMoves';

/** Plays a move's legs over `length` seconds: the turns each sixtieth. */
const play = (move: string, length: number): BlowTurns[] => {
  const blow = new Blow();
  blow.play(length, castLegs(move)!, 1);
  const out: BlowTurns[] = [];
  for (let t = 0; t < length + 0.05; t += 1 / 60) out.push({ ...blow.step(1 / 60) });
  return out;
};

describe('the legs of every ability', () => {
  it('has legs for every move an ability makes', () => {
    for (const move of Object.keys(CAST_MOVE_KEYS)) expect(castLegs(move), move).not.toBeNull();
    for (const [name, [move]] of Object.entries(CAST_MOVES)) expect(castLegs(move), name).not.toBeNull();
    expect(castLegs('no_such_move')).toBeNull();
  });

  it('keeps each move in order, inside the move, ending at rest, and never raises the body above its feet', () => {
    for (const [move, keys] of Object.entries(CAST_LEG_KEYS)) {
      const end = CAST_MOVE_KEYS[move]!.keys.at(-1)!.at;
      keys.forEach((key, i) => {
        expect(key.at, move).toBeLessThan(end);
        if (i > 0) expect(key.at, move).toBeGreaterThan(keys[i - 1]!.at);
        expect(key.down ?? 0, move).toBeGreaterThanOrEqual(0);
        expect(key.down ?? 0, move).toBeLessThanOrEqual(0.2);
        expect(Math.abs(key.ahead ?? 0), move).toBeLessThanOrEqual(0.15);
        expect(Math.abs(key.hips ?? 0), move).toBeLessThanOrEqual(0.3);
      });
      const shares = castLegs(move)!;
      expect(shares.at(-1)).toEqual({ at: 1 });
      expect(shares.every((k) => k.at >= 0 && k.at <= 1)).toBe(true);
    }
  });

  it('goes down deep and forward with a blow to the ground, held as the weapon is, and back by the end', () => {
    const turns = play('ab_slam', 0.8);
    const at = (s: number): BlowTurns => turns[Math.round(s * 60) - 1]!;
    expect(at(0.06).down).toBeLessThan(0.02);
    expect(at(0.3).down).toBeGreaterThan(0.16);
    expect(at(0.3).ahead).toBeGreaterThan(0.1);
    expect(at(0.45).down).toBeGreaterThan(0.16);
    expect(turns.at(-1)).toEqual({ down: 0, ahead: 0, hips: 0, chest: 0 });
  });

  it('turns the hips with a sweep, one way winding and the other sweeping out', () => {
    const turns = play('ab_sweep', 0.72);
    expect(Math.max(...turns.map((t) => t.hips))).toBeGreaterThan(0.2);
    expect(Math.min(...turns.map((t) => t.hips))).toBeLessThan(-0.2);
  });

  it('starts low on arriving from a step through the air, and rises', () => {
    const turns = play('ab_arrive', 0.5);
    expect(turns[0]!.down).toBeGreaterThan(0.13);
    expect(turns.at(-1)!.down).toBe(0);
  });
});
