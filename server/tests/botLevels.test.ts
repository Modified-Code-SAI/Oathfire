// How well the bots in an online room play. Whoever opens a room picks one of the bot settings, as for a match
// against bots in the browser; the bots on a side with nobody on it play at that setting, and on a side with people
// as team mates do. In a room of friends anyone in it can change the setting as they play, and everyone is told.

import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../../src/sim/physics';
import { BOT_LEVELS } from '../../src/sim/net/arena';
import { type RoomMove, type Standing } from '../../src/sim/net/protocol';
import { BOT_SKILLS, duelFoeAt } from '../../src/sim/bots/levels';
import { DUEL_TUNING, HERO_IDS } from '../../src/sim/data';
import { Lobby } from '../lobby';
import type { Match } from '../match';
import { type Wire, hello, seeded, wire } from './harness';

beforeAll(async () => {
  await initPhysics();
});

const lastStanding = (w: Wire): Standing | undefined => w.texts.filter((t): t is Standing => t.t === 'standing').at(-1);
const moveOf = (w: Wire): RoomMove | undefined => w.texts.find((t): t is RoomMove => t.t === 'move');
const play = (room: Match, team: number) => room.botPlay(team);

describe('bots in a room play at the setting its opener picked', () => {
  it('on the side nobody is on, and as team mates on the side with people', () => {
    for (const level of BOT_LEVELS) {
      const lobby = new Lobby({ rng: seeded(2), match: { idleBots: true } });
      const room = lobby.enter(wire(), hello({ game: 'emberRun', map: 'vowbridge', level, team: 0 }))!.match;
      lobby.step();
      expect(room.level).toBe(level);
      expect(play(room, 0)).toEqual(BOT_SKILLS[level].friends);
      expect(play(room, 1)).toEqual(BOT_SKILLS[level].foes);
      lobby.dispose();
    }
  });

  it('with people on both sides, every bot plays as a team mate does, and the other side goes back to the setting when they leave', () => {
    const lobby = new Lobby({ rng: seeded(4), match: { idleBots: true, rejoinSeconds: 1 } });
    const ada = wire(), ben = wire();
    const seatedAda = lobby.enter(ada, hello({ game: 'stronghold', map: 'bellgarth', level: 'extreme', team: 0 }))!;
    const room = seatedAda.match;
    lobby.step();
    expect(play(room, 1)).toEqual(BOT_SKILLS.extreme.foes);
    const seatedBen = lobby.enter(ben, hello({ name: 'Ben', room: room.code, team: 1 }))!;
    lobby.step();
    expect(play(room, 0)).toEqual(BOT_SKILLS.extreme.friends);
    expect(play(room, 1)).toEqual(BOT_SKILLS.extreme.friends);
    // A dropped link keeps Ben's side a side with people: his seat is kept, and the bot covering it is a team mate.
    room.drop(seatedBen.player);
    lobby.step();
    expect(play(room, 1)).toEqual(BOT_SKILLS.extreme.friends);
    // Ben not back by the time his seat is given up: his side's bots play at the setting again.
    for (let i = 0; i < 70; i++) lobby.step();
    expect(play(room, 1)).toEqual(BOT_SKILLS.extreme.foes);
    expect(play(room, 0)).toEqual(BOT_SKILLS.extreme.friends);
    // Someone leaving on purpose frees their side at once.
    const cal = lobby.enter(wire(), hello({ name: 'Cal', room: room.code, team: 1 }))!;
    lobby.step();
    expect(play(room, 1)).toEqual(BOT_SKILLS.extreme.friends);
    room.leave(cal.player);
    lobby.step();
    expect(play(room, 1)).toEqual(BOT_SKILLS.extreme.foes);
    void seatedAda;
    lobby.dispose();
  });

  it('a room opened by a game from before there was a setting plays every bot at the server\'s own skill, and says nothing of it', () => {
    const lobby = new Lobby({ rng: seeded(5), match: { idleBots: true, botSkill: 0.5 } });
    const ada = wire();
    const room = lobby.enter(ada, hello({ game: 'emberRun', map: 'harrowmill' }))!.match;
    lobby.step();
    expect(room.level).toBeNull();
    expect(play(room, 0)).toEqual({ skill: 0.5 });
    expect(play(room, 1)).toEqual({ skill: 0.5 });
    expect(lastStanding(ada)!.level).toBeUndefined();
    lobby.dispose();
  });

  it('a room of people only has no bot setting to tell', () => {
    const lobby = new Lobby({ rng: seeded(6), match: { idleBots: true } });
    const ada = wire();
    lobby.enter(ada, hello({ game: 'emberRun', map: 'harrowmill', bots: false, level: 'hard' }));
    expect(lastStanding(ada)!.level).toBeUndefined();
    lobby.dispose();
  });
});

describe('in a duel with bots', () => {
  it('each bot across from the people plays as its own hero\'s bot should at the setting, and team mates as team mates', () => {
    const kept = JSON.parse(JSON.stringify(DUEL_TUNING.bots)) as typeof DUEL_TUNING.bots;
    // Every hero's bot moved its own way at Tough, so that whoever the bots play, each is seen to play its own.
    HERO_IDS.forEach((hero, i) => (DUEL_TUNING.bots[hero] = { tough: (i - 3.5) / 4 }));
    try {
      const lobby = new Lobby({ rng: seeded(11), match: { idleBots: true } });
      const ada = wire();
      const seated = lobby.enter(ada, hello({ game: 'duel', duelSize: 2, bots: true, level: 'tough', team: 0 }))!;
      const room = seated.match;
      lobby.step();
      // Two against two plays the duel's pair shares too.
      expect(room.sim.options).toMatchObject({ duel: true, pairs: true });
      const mine = seated.player.seat.team;
      const bots = room.seats.filter((s) => s.player === null);
      expect(bots).toHaveLength(3);
      for (const seat of bots) {
        if (seat.team === mine) expect(room.botPlayOf(seat), seat.hero).toEqual(BOT_SKILLS.tough.friends);
        else expect(room.botPlayOf(seat), seat.hero).toEqual(duelFoeAt(seat.hero, 3));
      }
      const foes = bots.filter((s) => s.team !== mine);
      expect(room.botPlayOf(foes[0]!)).not.toEqual(room.botPlayOf(foes[1]!));
      // Someone joining the other side makes its bot a team mate.
      lobby.enter(wire(), hello({ name: 'Ben', room: room.code, team: 1 - mine }));
      lobby.step();
      for (const seat of room.seats.filter((s) => s.player === null && s.team !== mine)) expect(room.botPlayOf(seat)).toEqual(BOT_SKILLS.tough.friends);
      lobby.dispose();
    } finally {
      for (const hero of Object.keys(DUEL_TUNING.bots)) delete DUEL_TUNING.bots[hero as keyof typeof DUEL_TUNING.bots];
      Object.assign(DUEL_TUNING.bots, kept);
    }
  });
});

describe('changing it in the room', () => {
  it('anyone in a room of friends changes it at once, and everyone is told who did', () => {
    const lobby = new Lobby({ rng: seeded(7), match: { idleBots: true } });
    const ada = wire(), ben = wire();
    const seatedAda = lobby.enter(ada, hello({ game: 'emberRun', map: 'vowbridge', level: 'normal' }))!;
    const room = seatedAda.match;
    const seatedBen = lobby.enter(ben, hello({ name: 'Ben', room: room.code }))!;
    expect(lastStanding(ben)!.level).toEqual({ level: 'normal' });
    room.setLevel(seatedBen.player, 'hard');
    lobby.step();
    expect(lastStanding(ada)!.level).toEqual({ level: 'hard', by: 'Ben' });
    // Ada and Ben are on one side: the other side's bots play at Hard now.
    expect(play(room, 1 - seatedAda.player.seat.team)).toEqual(BOT_SKILLS.hard.foes);
    // Asking for what it is already is nothing.
    const told = ada.texts.length;
    room.setLevel(seatedAda.player, 'hard');
    expect(ada.texts.length).toBe(told);
    lobby.dispose();
  });

  it('a Quick play room keeps what it was opened with: nobody changes it for strangers', () => {
    const lobby = new Lobby({ rng: seeded(8), match: { idleBots: true } });
    const ada = wire();
    const seated = lobby.enter(ada, hello({ quick: true, game: 'emberRun', map: 'vowbridge', level: 'tough' }))!;
    seated.match.setLevel(seated.player, 'superEasy');
    expect(seated.match.level).toBe('tough');
    expect(lastStanding(ada)!.level).toEqual({ level: 'tough' });
    lobby.dispose();
  });

  it('goes with the room when it moves on to its next match', () => {
    const lobby = new Lobby({ rng: seeded(9), match: { idleBots: true } });
    const ada = wire();
    const seated = lobby.enter(ada, hello({ game: 'emberRun', map: 'harrowmill', level: 'easy' }))!;
    const room = seated.match;
    const code = room.code;
    room.setLevel(seated.player, 'hard');
    room.next(seated.player, { game: 'stronghold', map: 'bellgarth' });
    room.winner = 0;
    room.nextAt = room.tick + 1;
    for (let i = 0; i < 3; i++) lobby.step();
    expect(moveOf(ada)).toBeDefined();
    // Back under the code: the room opens there at Hard, whatever the game coming back asks for.
    const back = wire();
    const there = lobby.enter(back, hello({ room: code, key: seated.player.key, game: 'stronghold', map: 'bellgarth', level: 'superEasy' }))!.match;
    expect(there.map.id).toBe('bellgarth');
    expect(there.level).toBe('hard');
    lobby.dispose();
  });

  it('a room opened again after a server update takes the setting its player comes back with', () => {
    const lobby = new Lobby({ rng: seeded(10), match: { idleBots: true } });
    const ada = wire();
    const room = lobby.enter(ada, hello({ room: 'ABCDE', key: 'k'.repeat(24), reopen: true, game: 'signalFires', map: 'fanewood', level: 'extreme' }))!.match;
    expect(room.code).toBe('ABCDE');
    expect(room.level).toBe('extreme');
    lobby.dispose();
  });
});
