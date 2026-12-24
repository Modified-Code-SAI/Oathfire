import { describe, expect, it } from 'vitest';
import type { Seat } from '../match/session';
import { seatMatchesActor, type SeatIdentity } from './actors';

const makeSeat = (overrides: Partial<Seat> = {}): Seat =>
  ({
    hero: 'pyromancer',
    body: 'female',
    team: 0,
    name: 'Player',
    unit: {
      id: 1,
      hero: {
        heroId: 'pyromancer',
        build: { primary: 'cinderBolt' },
      },
    },
    ...overrides,
  }) as unknown as Seat;

describe('seatMatchesActor (in-game hero switch regression)', () => {
  it('matches when the seat reference and identity are unchanged', () => {
    const seat = makeSeat();
    const actor: SeatIdentity = {
      seat,
      hero: 'pyromancer',
      bodyKind: 'female',
      unitId: 1,
      primaryForm: 'cinderBolt',
    };
    expect(seatMatchesActor(seat, actor)).toBe(true);
  });

  it('detects an in-place hero switch even when the Seat object reference is reused', () => {
    const seat = makeSeat();
    const actor: SeatIdentity = {
      seat,
      hero: 'pyromancer',
      bodyKind: 'female',
      unitId: 1,
      primaryForm: 'cinderBolt',
    };
    // Simulate MatchCore.rehero() mutating seat.hero and seat.unit in place:
    seat.hero = 'warrior';
    seat.unit = {
      id: 9,
      hero: { heroId: 'warrior', build: { primary: 'hurledAxe' } },
    } as unknown as Seat['unit'];
    expect(seatMatchesActor(seat, actor)).toBe(false);
  });

  it('detects body swap, unit respawn id swap, and primary weapon form swap', () => {
    const seat = makeSeat({ hero: 'warrior', body: 'male', unit: { id: 2, hero: { heroId: 'warrior', build: { primary: 'hurledAxe' } } } as unknown as Seat['unit'] });
    const base: SeatIdentity = {
      seat,
      hero: 'warrior',
      bodyKind: 'male',
      unitId: 2,
      primaryForm: 'hurledAxe',
    };
    expect(seatMatchesActor(seat, { ...base, bodyKind: 'female' })).toBe(false);
    expect(seatMatchesActor(seat, { ...base, unitId: 99 })).toBe(false);
    expect(seatMatchesActor(seat, { ...base, primaryForm: 'returningAxe' })).toBe(false);
  });
});
