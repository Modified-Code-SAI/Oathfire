import { describe, expect, it } from 'vitest';
import { HERO_DATA, type HeroId } from '../../sim/data';
import { RECOIL, RECOIL_PACE, recoilOf, recoilPace } from './recoil';

describe('shots kicking back', () => {
  it('kicks for every hero who shoots, none for those who swing or throw with the whole body', () => {
    for (const hero of Object.keys(HERO_DATA) as HeroId[]) expect(RECOIL[hero]).toBeGreaterThanOrEqual(0);
    expect(RECOIL.warrior).toBe(0);
    expect(RECOIL.templar).toBe(0);
    for (const hero of ['pyromancer', 'necromancer', 'druid', 'cleric', 'shaman'] as const) expect(RECOIL[hero]).toBeGreaterThan(1.5);
    // The rogue's knives are light.
    expect(RECOIL.rogue).toBeLessThan(RECOIL.pyromancer);
  });

  it('kicks fully for slow shots, less as they come quicker, none for a stream', () => {
    expect(recoilPace(0.5)).toBe(1);
    expect(recoilPace(RECOIL_PACE.full)).toBe(1);
    expect(recoilPace(RECOIL_PACE.quick)).toBe(0);
    expect(recoilPace(0.1)).toBe(0);
    expect(recoilPace(0.3)).toBeGreaterThan(0.3);
    expect(recoilPace(0.3)).toBeLessThan(0.7);
    for (let t = 0.1; t < 0.6; t += 0.02) expect(recoilPace(t + 0.02)).toBeGreaterThanOrEqual(recoilPace(t));
  });

  it('kicks for shots but not for strikes within reach', () => {
    expect(recoilOf('pyromancer', HERO_DATA.pyromancer.cinderBolt)).toBe(RECOIL.pyromancer);
    expect(recoilOf('rogue', HERO_DATA.rogue.knifework)).toBe(0);
    expect(recoilOf('druid', HERO_DATA.druid.whipvine)).toBe(0);
    // The cleric's beam ticks too quickly to kick.
    expect(recoilOf('cleric', HERO_DATA.cleric.reproach)).toBe(0);
    expect(recoilOf('shaman', {})).toBe(RECOIL.shaman);
  });
});
