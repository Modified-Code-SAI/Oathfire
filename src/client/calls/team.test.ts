// Checks team calls as the game makes them: the wheel points where the mouse goes, each call names what the team
// is playing for, a ping finds the foe under the crosshair or the spot it rests on, and the bots on the player's
// team speak up as people would, never in a chorus.

import { describe, expect, it } from 'vitest';
import { TICK_RATE } from '../../sim/data';
import { NO_INPUT } from '../../sim/types';
import { initPhysics } from '../../sim/physics';
import { Session } from '../match/session';
import { BOT_CALLS, BOT_SPOTS, BotChatter, type ChatSeat, type PlayerSight, WHEEL, callLine, callText, pingAim, wheelLabel, wheelPick, worthPointing } from './team';
import type { ObjectiveView } from '../../sim/modes';

const skirmish = { objective: null, team: 0 };
const cart = (team: number): ObjectiveView =>
  ({ mode: 'emberRun', phase: 'march', score: [0, 0], target: 3, ring: null, cart: { team } as ObjectiveView['cart'], clock: -1, overtime: false, matchClock: 0, winner: null }) as ObjectiveView;

describe('the call wheel', () => {
  it('points at the call the mouse moves toward, and at nothing near the middle', () => {
    expect(wheelPick(0, 0)).toBeNull();
    expect(wheelPick(10, -10)).toBeNull();
    expect(wheelPick(0, -60)).toBe('heal');
    expect(wheelPick(60, 0)).toBe('push');
    expect(wheelPick(0, 60)).toBe('back');
    expect(wheelPick(-60, 0)).toBe('hold');
    expect(wheelPick(50, -50)).toBe('ult');
    expect(wheelPick(-50, -50)).toBe('group');
    // Every call can be pointed at.
    const seen = new Set<string>();
    for (let a = 0; a < 360; a += 5) seen.add(wheelPick(Math.cos((a * Math.PI) / 180) * 80, Math.sin((a * Math.PI) / 180) * 80)!);
    expect([...seen].sort()).toEqual([...WHEEL].sort());
  });

  it('names attacking and defending for what the team is playing for', () => {
    expect(wheelLabel('push', skirmish)).toBe('Attack');
    expect(wheelLabel('hold', skirmish)).toBe('Defend');
    expect(wheelLabel('push', { objective: cart(0), team: 0 })).toBe('Push the cart');
    expect(wheelLabel('push', { objective: cart(0), team: 1 })).toBe('Stop the cart');
    const fires = { mode: 'signalFires', phase: 'hold', ring: null, cart: null, fires: [] } as unknown as ObjectiveView;
    expect(wheelLabel('push', { objective: fires, team: 0 })).toBe('Take the fires');
    expect(wheelLabel('hold', { objective: fires, team: 1 })).toBe('Hold the fires');
  });

  it('puts the ultimate\'s charge and the foe\'s name in the words, and the caller says whether it is ready', () => {
    expect(callText('ult', skirmish, { charge: 73.6 })).toBe('Ultimate charging (73%)');
    expect(callText('ult', skirmish, { charge: 100 })).toBe('Ultimate ready');
    expect(callText('enemy', skirmish, { foe: 'Brannoc' })).toBe('Enemy here: Brannoc');
    // Where on the map, when the spot pointed at is in one of its named places.
    expect(callText('enemy', skirmish, { foe: 'Brannoc', where: 'their Ridge' })).toBe('Enemy at their Ridge: Brannoc');
    expect(callText('enemy', skirmish, { where: 'the Gallery' })).toBe('Enemy at the Gallery');
    expect(callText('here', skirmish, { where: 'our Gate' })).toBe('Over here, at our Gate');
    expect(callText('here', skirmish)).toBe('Over here');
    expect(callLine('ult', 100)).toBe('ready');
    expect(callLine('ult', 40)).toBe('charging');
    expect(callLine('heal')).toBe('heal');
  });
});

describe('a ping', () => {
  const eye = { x: 0, y: 1.6, z: 0 };
  const ahead = { x: 0, y: 0, z: -1 };
  it('names a foe under the crosshair, the nearer of two', () => {
    const foes = [{ id: 7, at: { x: 0.4, y: 1.4, z: -30 } }, { id: 8, at: { x: -0.2, y: 1.5, z: -12 } }];
    expect(pingAim(eye, ahead, null, foes)).toEqual({ call: 'enemy', unit: 8, at: foes[1]!.at });
  });

  it('does not name a foe behind a wall or well off the line, and marks the wall instead', () => {
    const foes = [{ id: 7, at: { x: 0, y: 1.6, z: -30 } }, { id: 9, at: { x: 4, y: 1.6, z: -10 } }];
    expect(pingAim(eye, ahead, 20, foes)).toEqual({ call: 'here', at: { x: 0, y: 1.6, z: -20 } });
  });

  it('marks nothing at the sky', () => {
    expect(pingAim(eye, { x: 0, y: 1, z: 0 }, null, [])).toBeNull();
  });
});

describe('the bots on the player\'s team', () => {
  const seat = (id: number, team: number, bot: boolean, heroId: 'warrior' | 'cleric', hp = 100, ult = 0): ChatSeat => ({
    unit: { id, alive: true, hp, maxHp: 100, hero: { heroId, ult } },
    team,
    bot: bot ? {} : null,
  });

  it('greet the team at the start, one at a time', () => {
    const seats = [seat(1, 0, false, 'warrior'), seat(2, 0, true, 'warrior'), seat(3, 0, true, 'cleric'), seat(4, 1, true, 'warrior')];
    const chatter = new BotChatter(seats, 0, () => 0.5);
    const said: Array<{ t: number; seat: number; call: string }> = [];
    for (let t = 0; t < 12; t += 0.05) {
      const c = chatter.step(0.05, seats, 0);
      if (c) said.push({ t, seat: c.seat, call: c.call });
    }
    expect(said.map((s) => s.call)).toEqual(['hello', 'hello']);
    // Two different team mates, never the enemy's bot, a gap apart.
    expect(new Set(said.map((s) => s.seat)).size).toBe(2);
    expect(said.every((s) => s.seat === 1 || s.seat === 2)).toBe(true);
    expect(said[1]!.t - said[0]!.t).toBeGreaterThanOrEqual(BOT_CALLS.gap - 0.1);
  });

  it('ask for healing when low only where someone else can heal, and say when their ultimate is ready', () => {
    const noHealer = [seat(1, 0, false, 'warrior'), seat(2, 0, true, 'warrior', 20)];
    const lonely = new BotChatter(noHealer, 0, () => 0);
    let calls: string[] = [];
    for (let t = 0; t < 30; t += 0.1) calls.push(lonely.step(0.1, noHealer, 0)?.call ?? '');
    expect(calls.filter((c) => c === 'heal')).toEqual([]);

    const seats = [seat(1, 0, false, 'cleric'), seat(2, 0, true, 'warrior', 100, 50)];
    const chatter = new BotChatter(seats, 0, () => 0);
    calls = [];
    for (let t = 0; t < 30; t += 0.1) {
      if (t > 8) seats[1]!.unit.hp = 20;
      if (t > 16) seats[1]!.unit.hero!.ult = 100;
      const c = chatter.step(0.1, seats, 0);
      if (c) calls.push(c.call);
    }
    expect(calls).toEqual(['hello', 'heal', 'ult']);
  });

  it('thank the player for healing them from low', () => {
    const seats = [seat(1, 0, false, 'cleric'), seat(2, 0, true, 'warrior', 60)];
    const chatter = new BotChatter(seats, 0, () => 0);
    for (let t = 0; t < 10; t += 0.1) chatter.step(0.1, seats, 0);
    chatter.healed(seats, 2, 40, 0);
    let said = null;
    for (let t = 0; t < 6 && !said; t += 0.1) said = chatter.step(0.1, seats, 0);
    expect(said).toEqual({ seat: 1, call: 'thanks' });
  });

  describe('pointing out foes the player cannot see', () => {
    /** The player at the middle, looking north (-z); a wall hides anything east of x = 5. Seat 1's bot sees `foe`. */
    const sightOf = (foe: { x: number; z: number } | null): PlayerSight => ({
      eye: { x: 0, y: 1.6, z: 0 },
      look: { x: 0, y: 0, z: -1 },
      clear: (to) => to.x < 5,
      sighted: (i) => (i === 1 && foe ? { id: 9, at: { x: foe.x, y: 1, z: foe.z }, mark: { x: foe.x, y: 3.2, z: foe.z } } : null),
    });
    const team = () => [seat(1, 0, false, 'warrior'), seat(2, 0, true, 'warrior'), seat(3, 1, true, 'warrior')];
    /** The first call in `seconds`, after the greetings are over, with the bot seeing `foe` from then on. */
    const first = (foe: { x: number; z: number } | null, seconds = 3) => {
      const seats = team();
      const chatter = new BotChatter(seats, 0, () => 0.1);
      for (let t = 0; t < 12; t += 0.1) chatter.step(0.1, seats, 0);
      for (let t = 0; t < seconds; t += 0.1) {
        const c = chatter.step(0.1, seats, 0, sightOf(foe));
        if (c) return c;
      }
      return null;
    };

    it('knows what the player sees: in front and in the open, but not behind, beside, round a corner or far off', () => {
      const sight = sightOf(null);
      expect(worthPointing(sight, { x: 0, y: 1, z: -12 })).toBe(false);
      expect(worthPointing(sight, { x: 0, y: 1, z: 12 })).toBe(true);
      expect(worthPointing(sight, { x: -15, y: 1, z: 0 })).toBe(true);
      expect(worthPointing(sight, { x: 8, y: 1, z: -12 })).toBe(true);
      expect(worthPointing(sight, { x: 0, y: 1, z: BOT_SPOTS.near + 5 })).toBe(false);
    });

    it('a bot points out a foe behind the player, named and marked over their head', () => {
      expect(first({ x: 2, z: 10 })).toEqual({ seat: 1, call: 'enemy', unit: 9, at: { x: 2, y: 3.2, z: 10 } });
    });

    it('but not one the player sees for themselves, nor one far off, nor one it does not see', () => {
      expect(first({ x: 0, z: -10 })).toBeNull();
      expect(first({ x: 0, z: 60 })).toBeNull();
      expect(first(null)).toBeNull();
    });

    it('nor one the player has just had in view, who has only slipped out of it', () => {
      const seats = team();
      const chatter = new BotChatter(seats, 0, () => 0.1);
      for (let t = 0; t < 12; t += 0.1) chatter.step(0.1, seats, 0);
      // In front of the player for a moment, then round behind them.
      for (let t = 0; t < 1; t += 0.1) expect(chatter.step(0.1, seats, 0, sightOf({ x: 0, z: -10 }))).toBeNull();
      const said: number[] = [];
      for (let t = 0; t < BOT_SPOTS.known + 1; t += 0.1) if (chatter.step(0.1, seats, 0, sightOf({ x: 2, z: 10 }))) said.push(t);
      expect(said.length).toBe(1);
      expect(said[0]!).toBeGreaterThanOrEqual(BOT_SPOTS.known - 1.1);
    });

    it('nor the same foe over and over: once, then not for a while', () => {
      const seats = team();
      const chatter = new BotChatter(seats, 0, () => 0.1);
      for (let t = 0; t < 12; t += 0.1) chatter.step(0.1, seats, 0);
      const said: number[] = [];
      for (let t = 0; t < BOT_SPOTS.again + 2; t += 0.1) if (chatter.step(0.1, seats, 0, sightOf({ x: 2, z: 10 }))?.call === 'enemy') said.push(t);
      expect(said.length).toBe(2);
      expect(said[1]! - said[0]!).toBeGreaterThanOrEqual(BOT_SPOTS.again - 0.15);
    });
  });

  it('in a whole match against bots, speak now and then and never over each other', async () => {
    await initPhysics();
    const session = new Session({ mode: 'skirmish', hero: 'cleric', body: 'female' }, 5);
    const chatter = new BotChatter(session.seats, session.me.team);
    const said: Array<{ tick: number; seat: number; call: string }> = [];
    for (let i = 0; i < TICK_RATE * 120 && !session.over; i++) {
      session.step(NO_INPUT);
      const c = chatter.step(1 / TICK_RATE, session.seats, session.me.team);
      if (c) said.push({ tick: i, seat: c.seat, call: c.call });
    }
    expect(said.length).toBeGreaterThan(1);
    // Not a chorus: a few calls a minute at most.
    expect(said.length).toBeLessThanOrEqual(120 / BOT_CALLS.gap);
    for (const s of said) {
      expect(session.seats[s.seat]!.team).toBe(session.me.team);
      expect(session.seats[s.seat]!.bot).not.toBeNull();
    }
    said.slice(1).forEach((s, i) => expect(s.tick - said[i]!.tick).toBeGreaterThanOrEqual(BOT_CALLS.gap * TICK_RATE - 1));
  });
});
