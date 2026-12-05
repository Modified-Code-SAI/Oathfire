import { describe, expect, it } from 'vitest';
import { TICK_RATE } from '../../sim/data';
import { type RosterSeat, downText, rosterFaces } from './roster';

const seat = (index: number, team: number, unit: Partial<RosterSeat['unit']> = {}): RosterSeat => ({
  index,
  team,
  hero: 'templar',
  body: 'male',
  unit: { alive: true, respawnTick: -1, hp: 100, maxHp: 100, hero: { ult: 0 }, ...unit },
});

describe('rosterFaces', () => {
  it('tells team mates from foes and picks out the player', () => {
    const me = seat(0, 1);
    const faces = rosterFaces([me, seat(1, 1), seat(2, 0)], me, () => 0);
    expect(faces.map((f) => [f.key, f.friend, f.you])).toEqual([[0, true, true], [1, true, false], [2, false, false]]);
  });

  it("shows a team mate's health and ready ultimate, and neither for a foe", () => {
    const me = seat(0, 0);
    const [, mate, foe] = rosterFaces([me, seat(1, 0, { hp: 30, hero: { ult: 100 } }), seat(2, 1, { hp: 10, hero: { ult: 100 } })], me, () => 0);
    expect(mate).toMatchObject({ health: 0.3, ult: true });
    expect(foe).toMatchObject({ health: null, ult: false });
  });

  it('counts down the seconds until a hero who is down is back, on the tick that unit is drawn at', () => {
    const me = seat(0, 0);
    const down = seat(1, 1, { alive: false, respawnTick: 1000, hp: 0 });
    const [, face] = rosterFaces([me, down], me, () => 1000 - 4.5 * TICK_RATE);
    expect(face!.down).toBeCloseTo(4.5);
    expect(face!.ult).toBe(false);
  });

  it('marks a hero down with no time to tell, and never counts below nothing', () => {
    const me = seat(0, 0);
    const [, waiting, late] = rosterFaces([me, seat(1, 0, { alive: false, respawnTick: -1, hp: 0 }), seat(2, 0, { alive: false, respawnTick: 10, hp: 0 })], me, () => 20);
    expect(waiting!.down).toBe(-1);
    expect(late!.down).toBe(0);
    expect(waiting!.health).toBe(0);
  });
});

describe('downText', () => {
  it('writes whole seconds rounded up, at least one while still down, and nothing when up or unknown', () => {
    expect(downText(null)).toBe('');
    expect(downText(-1)).toBe('');
    expect(downText(4.2)).toBe('5');
    expect(downText(5)).toBe('5');
    expect(downText(0)).toBe('1');
  });
});
