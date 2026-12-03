import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../sim/types';
import { StormTally, stormWords } from './storm';

const ME = 1, FRIEND = 3, TOTEM = 40, THEIRS = 41;
const at = { x: 0, y: 0, z: 0 };
const storm = (unit: number, owner: number): SimEvent => ({ type: 'summon', unit, kind: 'thunderheadTotem', owner, team: 0, pos: at, duration: 8 });
const bolt = (unit: number, ability = 'thunderhead'): SimEvent => ({ type: 'arc', unit, ability, from: at, to: at });
const gone = (unit: number): SimEvent => ({ type: 'summonEnd', unit, kind: 'thunderheadTotem', reason: 'expired' });

describe('StormTally', () => {
  it('counts the bolts of the player\'s own Thunderhead and tells them when it is done', () => {
    const t = new StormTally();
    t.handle(storm(TOTEM, ME), ME);
    t.handle(storm(THEIRS, FRIEND), ME);
    for (let i = 0; i < 5; i++) t.handle(bolt(TOTEM), ME);
    t.handle(bolt(THEIRS), ME);
    t.handle(bolt(ME, 'skyfork'), ME);
    expect(t.handle(gone(THEIRS), ME)).toBeNull();
    expect(t.handle(gone(TOTEM), ME)).toBe(5);
    expect(stormWords(5)).toBe('Thunderhead struck 5 times');
    expect(stormWords(1)).toBe('Thunderhead struck once');
    // One that never struck says nothing.
    t.handle(storm(TOTEM + 1, ME), ME);
    expect(t.handle(gone(TOTEM + 1), ME)).toBeNull();
  });
});
