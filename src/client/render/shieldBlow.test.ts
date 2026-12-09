import { describe, expect, it } from 'vitest';
import { SHIELD_BLOW, shieldBlow } from './shieldBlow';

describe('blows on the raised shield', () => {
  it('knocks the warrior harder the harder the shield is hit, up to a most', () => {
    expect(shieldBlow(1, false)).toBeGreaterThanOrEqual(SHIELD_BLOW.least);
    expect(shieldBlow(90, false)).toBeLessThan(shieldBlow(250, false));
    expect(shieldBlow(5000, false)).toBe(SHIELD_BLOW.most);
    expect(SHIELD_BLOW.most).toBeLessThanOrEqual(1);
  });

  it('knocks him back hardest with the blow that breaks it, however small', () => {
    expect(shieldBlow(10, true)).toBe(SHIELD_BLOW.breaking);
    expect(SHIELD_BLOW.breaking).toBeGreaterThan(SHIELD_BLOW.most);
    expect(SHIELD_BLOW.breaking).toBeLessThanOrEqual(1);
  });

  it('does nothing for a blow that took nothing', () => {
    expect(shieldBlow(0, false)).toBe(0);
  });
});
