// What the Play page says under the room code box (roomLines.ts): each thing the server can have said, or not said
// yet, gets its own plain words, and a copy of the game that cannot play with the server says only that.

import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, RULES_MARK } from '../../sim/net/protocol';
import { friendLine, hostLine, quickLine, serverLine } from './roomLines';

describe('the line about the server', () => {
  it('says nothing until the server has answered, or while both speak the same protocol', () => {
    expect(serverLine(null)).toBeNull();
    expect(serverLine({ protocol: PROTOCOL_VERSION, rules: RULES_MARK, quickPeople: 3 })).toBeNull();
  });

  it('asks for a reload when the server is newer, and for patience when it is older', () => {
    expect(serverLine({ protocol: PROTOCOL_VERSION + 1, rules: '', quickPeople: 0 })).toMatch(/Reload the page/);
    expect(serverLine({ protocol: PROTOCOL_VERSION - 1, rules: '', quickPeople: 0 })).toMatch(/Try again in a few minutes/);
  });

  it('asks for a reload when the server runs other rules, and says nothing when it did not say which', () => {
    expect(RULES_MARK).not.toBe('');
    expect(serverLine({ protocol: PROTOCOL_VERSION, rules: 'f00df00df00d', quickPeople: 0 })).toMatch(/Reload the page/);
    expect(serverLine({ protocol: PROTOCOL_VERSION, rules: '', quickPeople: 0 })).toBeNull();
  });
});

describe('the line about Quick play', () => {
  it('counts the people in it once the server has said', () => {
    expect(quickLine(null)).toMatch(/If nobody is on/);
    expect(quickLine({ protocol: PROTOCOL_VERSION, rules: RULES_MARK, quickPeople: 0 })).toMatch(/Nobody is in Quick play just now/);
    expect(quickLine({ protocol: PROTOCOL_VERSION, rules: RULES_MARK, quickPeople: 1 })).toMatch(/One person is playing Quick play now\.$/);
    expect(quickLine({ protocol: PROTOCOL_VERSION, rules: RULES_MARK, quickPeople: 7 })).toMatch(/7 people are playing Quick play now\.$/);
  });
});

describe("the line about a friend's room code", () => {
  it('only promises to go there until the server has answered about that very code', () => {
    expect(friendLine('AB12C', null)).toBe('Play will take you to room AB12C, to play whatever it plays.');
    expect(friendLine('AB12C', { code: 'ZZZZZ', open: true, people: 2 })).toBe('Play will take you to room AB12C, to play whatever it plays.');
  });

  it('says when no such room is open, and when every seat is taken', () => {
    expect(friendLine('AB12C', { code: 'AB12C', open: false })).toMatch(/There is no room AB12C open just now/);
    expect(friendLine('AB12C', { code: 'AB12C', open: true, game: 'emberRun', map: 'vowbridge', people: 10, openSeats: 0 })).toBe(
      'Room AB12C is playing Ember Run on Vowbridge. Every seat is taken: try again when someone leaves.',
    );
  });

  it('says what the room plays and who is in it', () => {
    const room = { code: 'AB12C', open: true, game: 'stronghold', map: 'fanewood', openSeats: 4 } as const;
    expect(friendLine('AB12C', { ...room, people: 0 })).toBe('Room AB12C is playing Stronghold on Fanewood. Nobody is in it just now. Play to join it.');
    expect(friendLine('AB12C', { ...room, people: 1 })).toBe('Room AB12C is playing Stronghold on Fanewood. One person is in it now. Play to join them.');
    expect(friendLine('AB12C', { ...room, people: 3, bots: false })).toBe('Room AB12C is playing Stronghold on Fanewood with no bots. 3 people are in it now. Play to join them.');
    expect(friendLine('AB12C', { code: 'AB12C', open: true, game: 'duel', perSide: 2, people: 1 })).toMatch(/^Room AB12C is playing a 2v2 Duel\./);
    expect(friendLine('AB12C', { code: 'AB12C', open: true, people: 1 })).toMatch(/^Room AB12C is playing Skirmish\./);
  });
});

describe('the line about a private room to be opened', () => {
  it('tells a duel by its size and its bots', () => {
    expect(hostLine('duel', 1, true)).toMatch(/1v1 Duel room for you and a friend, with a bot to fight until they come/);
    expect(hostLine('duel', 1, false)).toMatch(/1v1 Duel room for you and a friend, with no bots/);
    expect(hostLine('duel', 2, true)).toMatch(/2v2 Duel room with bots in the seats nobody plays/);
    expect(hostLine('duel', 2, false)).toMatch(/2v2 Duel room for four people, with no bots/);
  });

  it('tells free play and any other match apart', () => {
    expect(hostLine('freeplay', 1, true)).toMatch(/^Opens the practice yard for you and friends, with bots:/);
    expect(hostLine('freeplay', 1, false)).toMatch(/^Opens the practice yard for you and friends:/);
    expect(hostLine('emberRun', 1, true)).toMatch(/with bots in every other seat/);
    expect(hostLine('emberRun', 1, false)).toMatch(/with no bots: friends who join with its code fill the seats/);
  });

  it('always ends by saying how friends get in', () => {
    for (const game of ['duel', 'freeplay', 'skirmish', 'signalFires'] as const) {
      for (const bots of [true, false]) for (const size of [1, 2] as const) expect(hostLine(game, size, bots)).toMatch(/code/);
    }
  });
});
