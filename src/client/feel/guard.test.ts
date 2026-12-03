import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../sim/types';
import { Bulwark, heldWords } from './guard';

const ME = 1, FRIEND = 3, FOE = 2;
const at = { x: 0, y: 0, z: 0 };
const wall = (barrier: number, kind = 'lightwall', owner = ME): SimEvent => ({ type: 'barrier', barrier, kind: kind as never, owner, team: 0, pos: at, yaw: 0, halfWidth: 3.5, halfHeight: 2, duration: 6 });
const struck = (barrier: number, amount: number): SimEvent => ({ type: 'barrierHit', barrier, source: FOE, amount, pos: at, ability: 'cinderBolt', broken: false });
const end = (barrier: number, kind = 'lightwall'): SimEvent => ({ type: 'barrierEnd', barrier, kind: kind as never, reason: 'broken' });
const dome = (zone: number, owner = ME): SimEvent => ({ type: 'zone', zone, kind: 'aegis', owner, team: 0, pos: at, radius: 7, duration: 3 });
const turned = (target: number): SimEvent => ({ type: 'immune', target, source: FOE, pos: at, ability: 'cinderBolt' });

describe('Bulwark', () => {
  it('tells the player how much harm their own wall held back when it is done', () => {
    const b = new Bulwark();
    const none = () => false;
    expect(b.handle(wall(5), ME, none)).toBeNull();
    expect(b.handle(struck(5, 400), ME, none)).toBeNull();
    expect(b.handle(struck(5, 400), ME, none)).toBeNull();
    // Someone else's wall is theirs to count.
    b.handle(wall(6, 'lightwall', FRIEND), ME, none);
    b.handle(struck(6, 900), ME, none);
    expect(b.handle(end(6), ME, none)).toBeNull();
    const held = b.handle(end(5), ME, none);
    expect(held).toEqual({ kind: 'wall', wall: 'lightwall', amount: 800 });
    expect(heldWords(held!)).toBe('Lightwall blocked 800 damage');
    expect(heldWords({ kind: 'wall', wall: 'curtainOfDay', amount: 4820 })).toBe('Curtain of Day blocked 4,820 damage');
    // A wall that held nothing back says nothing.
    b.handle(wall(7), ME, none);
    expect(b.handle(end(7), ME, none)).toBeNull();
  });

  it('tells a warrior what his shield held back: lowered, only once it was worth hearing; broken, always', () => {
    const b = new Bulwark();
    const none = () => false;
    const lowered = (barrier: number): SimEvent => ({ type: 'barrierEnd', barrier, kind: 'towerShield', reason: 'dropped' });
    b.handle(wall(8, 'towerShield'), ME, none);
    b.handle(struck(8, 300), ME, none);
    expect(b.handle(lowered(8), ME, none)).toBeNull();
    b.handle(wall(9, 'towerShield'), ME, none);
    for (let i = 0; i < 4; i++) b.handle(struck(9, 300), ME, none);
    expect(heldWords(b.handle(lowered(9), ME, none)!)).toBe('Raise Shield blocked 1,200 damage');
    b.handle(wall(10, 'towerShield'), ME, none);
    b.handle(struck(10, 500), ME, none);
    expect(heldWords(b.handle(end(10, 'towerShield'), ME, none)!)).toBe('Raise Shield blocked 500 damage');
    b.handle(wall(11, 'plantedShield'), ME, none);
    b.handle(struck(11, 200), ME, none);
    expect(heldWords(b.handle({ type: 'barrierEnd', barrier: 11, kind: 'plantedShield', reason: 'expired' }, ME, none)!)).toBe('Planted Shield blocked 200 damage');
  });

  it('counts the blows the player\'s own dome turned aside, on anyone it keeps, and tells them when it lifts', () => {
    const b = new Bulwark();
    const kept = new Set([ME, FRIEND]);
    const sheltered = (t: number) => kept.has(t);
    b.handle(dome(9), ME, sheltered);
    for (const t of [ME, FRIEND, FRIEND, FOE]) b.handle(turned(t), ME, sheltered);
    const held = b.handle({ type: 'zoneEnd', zone: 9, kind: 'aegis' }, ME, sheltered);
    expect(held).toEqual({ kind: 'dome', hits: 3 });
    expect(heldWords(held!)).toBe('Aegis turned aside 3 hits');
    expect(heldWords({ kind: 'dome', hits: 1 })).toBe('Aegis turned aside 1 hit');
    // A friend's dome, or one that turned nothing aside, says nothing.
    b.handle(dome(10, FRIEND), ME, sheltered);
    b.handle(turned(ME), ME, sheltered);
    expect(b.handle({ type: 'zoneEnd', zone: 10, kind: 'aegis' }, ME, sheltered)).toBeNull();
    b.handle(dome(11), ME, sheltered);
    expect(b.handle({ type: 'zoneEnd', zone: 11, kind: 'aegis' }, ME, sheltered)).toBeNull();
  });
});
