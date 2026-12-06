// Chat in an online room of friends: a line goes to the speaker's team, or to everyone with `all`, the speaker
// included, made plain and cut short. Quick play, which strangers share, has none, and nobody floods a room.

import { beforeAll, describe, expect, it } from 'vitest';
import { CHAT, CHAT_MAX, cleanChat } from '../../src/sim/chat';
import { initPhysics } from '../../src/sim/physics';
import { type Hello, PROTOCOL_VERSION, type Said, type ServerText, type Welcome } from '../../src/sim/net/protocol';
import { TICK_RATE } from '../../src/sim/data';
import { Lobby } from '../lobby';
import type { Connection } from '../match';
import { seeded } from './harness';

beforeAll(async () => {
  await initPhysics();
});

interface Wire extends Connection {
  texts: ServerText[];
}

const wire = (): Wire => {
  const w: Wire = {
    texts: [],
    backlog: 0,
    send: (data) => {
      if (typeof data === 'string') w.texts.push(JSON.parse(data) as ServerText);
    },
    close: () => {},
  };
  return w;
};

const hello = (extra: Partial<Hello> = {}): Hello => ({ t: 'hello', v: PROTOCOL_VERSION, name: 'Ada', hero: 'templar', body: 'female', room: null, ...extra });
const said = (w: Wire): Said[] => w.texts.filter((t): t is Said => t.t === 'said');
const welcome = (w: Wire): Welcome => w.texts.find((t): t is Welcome => t.t === 'welcome')!;

/** A room of friends: Ada and Ben on team 0, Cal on team 1. */
const friends = () => {
  const lobby = new Lobby({ rng: seeded(3), match: { idleBots: true } });
  const ada = wire(), ben = wire(), cal = wire();
  const a = lobby.enter(ada, hello({ game: 'emberRun', map: 'vowbridge', team: 0 }))!;
  const room = a.match;
  const b = lobby.enter(ben, hello({ name: 'Ben', room: room.code, team: 0 }))!;
  const c = lobby.enter(cal, hello({ name: 'Cal', room: room.code, team: 1 }))!;
  return { lobby, room, ada, ben, cal, a, b, c };
};

describe('chat in a room of friends', () => {
  it('is said to be there in the welcome', () => {
    const { lobby, ada } = friends();
    expect(welcome(ada).chat).toBe(true);
    lobby.dispose();
  });

  it('goes to the speaker\'s team, the speaker included, and with `all` to everyone', () => {
    const { lobby, room, ada, ben, cal, a } = friends();
    room.say(a.player, { text: 'Push the cart', all: false });
    const line = { t: 'said', seat: a.player.seat.index, name: 'Ada', team: 0, text: 'Push the cart', all: false };
    expect(said(ada)).toEqual([line]);
    expect(said(ben)).toEqual([line]);
    expect(said(cal)).toEqual([]);
    room.say(a.player, { text: 'Good luck, all', all: true });
    for (const w of [ada, ben, cal]) expect(said(w).at(-1)).toMatchObject({ text: 'Good luck, all', all: true, name: 'Ada' });
    lobby.dispose();
  });

  it('is made plain and cut short, and a line with nothing in it is not said', () => {
    const { lobby, room, ben, b } = friends();
    room.say(b.player, { text: '  hi\u0000 there\u202e \n\n friend  ' });
    expect(said(ben).at(-1)!.text).toBe('hi there friend');
    room.say(b.player, { text: 'x'.repeat(500) });
    expect(said(ben).at(-1)!.text).toHaveLength(CHAT_MAX);
    const count = said(ben).length;
    room.say(b.player, { text: ' \u200b\t ' });
    expect(said(ben)).toHaveLength(count);
    lobby.dispose();
  });

  it('keeps anyone from flooding it: a burst, then one line every few seconds', () => {
    const { lobby, room, cal, c } = friends();
    for (let i = 0; i < 20; i++) room.say(c.player, { text: `line ${i}` });
    expect(said(cal)).toHaveLength(CHAT.burst);
    for (let i = 0; i < CHAT.refill * TICK_RATE + 1; i++) lobby.step();
    room.say(c.player, { text: 'one more' });
    room.say(c.player, { text: 'and another' });
    expect(said(cal).map((s) => s.text).slice(-1)).toEqual(['one more']);
    lobby.dispose();
  });

  it('is not heard from someone who has left', () => {
    const { lobby, room, ada, ben, b } = friends();
    room.leave(b.player);
    room.say(b.player, { text: 'still here?' });
    expect(said(ada)).toEqual([]);
    expect(said(ben)).toEqual([]);
    lobby.dispose();
  });
});

describe('Quick play', () => {
  it('has no chat: strangers share the room', () => {
    const lobby = new Lobby({ rng: seeded(4), match: { idleBots: true } });
    const ada = wire(), ben = wire();
    const a = lobby.enter(ada, hello({ quick: true, game: 'skirmish' }))!;
    lobby.enter(ben, hello({ name: 'Ben', quick: true, game: 'skirmish' }));
    expect(welcome(ada).chat).toBeUndefined();
    a.match.say(a.player, { text: 'hello', all: true });
    expect(said(ada)).toEqual([]);
    expect(said(ben)).toEqual([]);
    lobby.dispose();
  });
});

describe('cleanChat', () => {
  it('keeps letters of every kind and emoji whole, and cuts on whole characters', () => {
    expect(cleanChat('Grüße, 友達 \u{1F468}\u200d\u{1F469}\u200d\u{1F467}')).toBe('Grüße, 友達 \u{1F468}\u200d\u{1F469}\u200d\u{1F467}');
    const cut = cleanChat('😀'.repeat(CHAT_MAX + 10))!;
    expect([...cut]).toHaveLength(CHAT_MAX);
    expect(cut.endsWith('😀')).toBe(true);
    expect(cleanChat(42)).toBeNull();
    expect(cleanChat('')).toBeNull();
  });
});
