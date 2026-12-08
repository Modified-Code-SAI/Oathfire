// Asking the match server what is going on before joining: where it is asked, what is made of its answers, and
// that a server that cannot be reached leaves the menu as it was rather than holding anything up.

import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, type RoomLook, type ServerStatus } from '../../sim/net/protocol';
import { LOOKOUT, Lookout, inviteLink, webAddress } from './lookout';

const status = (rooms: ServerStatus['rooms']): ServerStatus => ({ game: 'Oathfire match server', protocol: PROTOCOL_VERSION, upMinutes: 3, people: 0, rooms });
const room = (people: number, quick: boolean): ServerStatus['rooms'][number] => ({
  game: 'emberRun',
  map: 'harrowmill',
  people,
  quick,
  bots: true,
  away: 0,
  minutes: 2,
  tickCostMs: 1.4,
});

/** A server that answers from a table, counting what it was asked. */
const fake = (answers: Record<string, unknown>) => {
  const asked: string[] = [];
  const fetcher = async (url: string) => {
    asked.push(url);
    if (!(url in answers)) throw new Error('unreachable');
    return { ok: true, json: async () => answers[url] };
  };
  return { asked, fetcher };
};

describe('asking the match server before joining', () => {
  it('asks at the plain web address of the server the game connects to', () => {
    expect(webAddress('wss://oathfire-match-1.us-east1.run.app/play')).toBe('https://oathfire-match-1.us-east1.run.app');
    expect(webAddress('ws://localhost:8787/play')).toBe('http://localhost:8787');
  });

  it('counts the people in Quick play, leaving out private rooms', async () => {
    const { fetcher } = fake({ 'https://s.example/status': status([room(3, true), room(2, false), room(1, true)]) });
    const look = await new Lookout('wss://s.example/play', fetcher).lobby();
    expect(look).toEqual({ protocol: PROTOCOL_VERSION, rules: '', quickPeople: 4 });
  });

  it('tells what a room is playing by its code', async () => {
    const open: RoomLook = { code: 'QK7RM', open: true, game: 'stronghold', map: 'bellgarth', people: 2, openSeats: 8, bots: true };
    const { fetcher } = fake({ 'https://s.example/room/QK7RM': open, 'https://s.example/room/ZZZZZ': { code: 'ZZZZZ', open: false } });
    const lookout = new Lookout('wss://s.example/play', fetcher);
    expect(await lookout.room('QK7RM')).toEqual(open);
    expect(await lookout.room('ZZZZZ')).toEqual({ code: 'ZZZZZ', open: false });
  });

  it('asks again only once its last answer is a few seconds old', async () => {
    let t = 0;
    const { asked, fetcher } = fake({ 'https://s.example/status': status([]) });
    const lookout = new Lookout('wss://s.example/play', fetcher, () => t);
    await lookout.lobby();
    t += LOOKOUT.freshMs - 1;
    await lookout.lobby();
    expect(asked.length).toBe(1);
    t += 2;
    await lookout.lobby();
    expect(asked.length).toBe(2);
  });

  it('says nothing if the server cannot be reached or answers nonsense, and asks again next time', async () => {
    const { asked, fetcher } = fake({ 'https://s.example/room/AB3DE': { code: 'OTHER', open: true } });
    const lookout = new Lookout('wss://s.example/play', fetcher, () => 0);
    expect(await lookout.lobby()).toBeNull();
    expect(await lookout.lobby()).toBeNull();
    expect(asked.length).toBe(2);
    expect(await lookout.room('AB3DE')).toBeNull();
  });
});

describe('an invite link', () => {
  it('opens this page with the room code filled in, and nothing else of the address it was copied from', () => {
    expect(inviteLink('QK7RM', { origin: 'https://modified-code-sai.github.io', pathname: '/Oathfire/', search: '?debug&room=AB3DE' })).toBe(
      'https://modified-code-sai.github.io/Oathfire/?room=QK7RM',
    );
  });

  it('keeps the match server a test copy was told to use', () => {
    expect(inviteLink('QK7RM', { origin: 'http://localhost:5173', pathname: '/', search: '?server=local:8791' })).toBe('http://localhost:5173/?server=local%3A8791&room=QK7RM');
  });
});
