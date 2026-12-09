import { describe, expect, it } from 'vitest';
import { HEAD_AIM, headAim } from './headAim';

describe('headAim', () => {
  it('turns the neck and head through the rest of the look the chest leaves', () => {
    const pitch = 0.8;
    const { neck, head } = headAim(pitch);
    expect(neck).toBeGreaterThan(0);
    expect(head).toBeGreaterThan(neck);
    expect(pitch * HEAD_AIM.chest + neck + head).toBeCloseTo(pitch, 6);
  });

  it('turns them down for a look down, the same way round', () => {
    const up = headAim(0.6), down = headAim(-0.6);
    expect(down.neck).toBeCloseTo(-up.neck, 9);
    expect(down.head).toBeCloseTo(-up.head, 9);
  });

  it('keeps the turn past the chest within what a neck can do', () => {
    for (const pitch of [1.55, -1.55]) {
      const { neck, head } = headAim(pitch);
      expect(Math.abs(neck + head)).toBeCloseTo(HEAD_AIM.most, 9);
    }
  });

  it('leaves a level look alone', () => {
    const { neck, head } = headAim(0);
    expect(Math.abs(neck) + Math.abs(head)).toBe(0);
  });
});
