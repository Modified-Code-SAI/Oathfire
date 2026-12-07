// The pointer in the middle of the call wheel and the emote wheel, which both aim it the same way.

import { describe, expect, it } from 'vitest';
import { RING, aimPointer } from './wheel';

/** A stand-in for the pointer's dot, keeping what it was told. */
const dot = () => {
  const told: Record<string, string> = {};
  return { told, style: { opacity: 'unset' }, setAttribute: (name: string, value: string) => void (told[name] = value) };
};

describe("a wheel's pointer", () => {
  const rim = RING.inner - 6;

  it('sits on the rim of the middle, the way the hand leans, however far it leans', () => {
    for (const [x, y] of [[1, 0], [0, -1], [0.3, 0.4], [-20, 5], [0.02, 0]] as const) {
      const p = dot();
      aimPointer(p, true, x, y);
      const far = Math.hypot(x, y);
      expect(p.told.cx).toBe(((x / far) * rim).toFixed(1));
      expect(p.told.cy).toBe(((y / far) * rim).toFixed(1));
      expect(Math.hypot(Number(p.told.cx), Number(p.told.cy))).toBeCloseTo(rim, 0);
    }
  });

  it('is bright when it points at something, faint when it only leans, and gone in the middle', () => {
    const lit = dot(), leaning = dot(), still = dot(), barely = dot();
    aimPointer(lit, true, 0.5, 0.5);
    aimPointer(leaning, false, 0.5, 0.5);
    aimPointer(still, false, 0, 0);
    aimPointer(barely, false, 0.005, 0.005);
    expect(lit.style.opacity).toBe('1');
    expect(leaning.style.opacity).toBe('0.45');
    expect(still.style.opacity).toBe('0');
    expect(still.told).toEqual({ cx: '0', cy: '0' });
    expect(barely.style.opacity).toBe('0');
    expect(barely.told).toEqual({ cx: '0', cy: '0' });
  });
});
