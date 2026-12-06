// Signed-in players: the server checks Google's signature on their token, then seats them only with forms
// and titles their save says they earned. Players who are not signed in are seated with what they bring.

import { type KeyObject, generateKeyPairSync, sign } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket as RawSocket } from 'ws';
import { CHAMPION_RANK, type CardInfo } from '../../src/sim/card';
import { formsOf } from '../../src/sim/data';
import { TITLE_LEVELS, pointsFor } from '../../src/sim/mastery';
import { type Fetch, saveAddress, saveFields } from '../../src/sim/net/firestore';
import { type Hello, PROTOCOL_VERSION, SOCKET_PATH } from '../../src/sim/net/protocol';
import { type Progress, emptyProgress } from '../../src/sim/progress';
import { type SigningKeys, accounts, verifyIdToken } from '../accounts';
import { type MatchServer, listen } from '../listen';
import type { Seat } from '../match';

const PROJECT = 'oathfire-test';
const NOW_S = 1_800_000_000;

const pair = (): { priv: KeyObject; pem: string } => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { priv: privateKey, pem: publicKey.export({ type: 'spki', format: 'pem' }).toString() };
};
const google = pair();
const stranger = pair();
const KEYS: SigningKeys = { k1: google.pem };

const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');

/** A sign-in token as Firebase would make one, with anything changed that a test asks. */
const token = (o: { uid?: string; kid?: string; alg?: string; key?: KeyObject; claims?: Record<string, unknown> } = {}): string => {
  const head = b64({ alg: o.alg ?? 'RS256', kid: o.kid ?? 'k1', typ: 'JWT' });
  const body = b64({
    iss: `https://securetoken.google.com/${PROJECT}`,
    aud: PROJECT,
    sub: o.uid ?? 'player-1',
    iat: NOW_S - 60,
    auth_time: NOW_S - 600,
    exp: NOW_S + 3000,
    ...o.claims,
  });
  const sig = sign('RSA-SHA256', Buffer.from(`${head}.${body}`), o.key ?? google.priv).toString('base64url');
  return `${head}.${body}.${sig}`;
};

describe('a Firebase sign-in token', () => {
  const check = (t: string): string | null => verifyIdToken(t, KEYS, PROJECT, NOW_S)?.uid ?? null;

  it('names the account it was made for', () => {
    expect(check(token({ uid: 'abc' }))).toBe('abc');
  });

  it('is refused if anything about it is wrong', () => {
    expect(check(token({ key: stranger.priv }))).toBeNull();
    expect(check(token({ kid: 'k9' }))).toBeNull();
    expect(check(token({ alg: 'none' }))).toBeNull();
    expect(check(token({ claims: { aud: 'some-other-game' } }))).toBeNull();
    expect(check(token({ claims: { iss: 'https://securetoken.google.com/some-other-game' } }))).toBeNull();
    expect(check(token({ claims: { exp: NOW_S - 3600 } }))).toBeNull();
    expect(check(token({ claims: { iat: NOW_S + 3600 } }))).toBeNull();
    expect(check(token({ uid: '' }))).toBeNull();
    // Changing what it says breaks Google's signature.
    const [h, , s] = token().split('.');
    expect(check(`${h}.${b64({ iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: 'someone-else', iat: NOW_S, auth_time: NOW_S, exp: NOW_S + 60 })}.${s}`)).toBeNull();
    expect(check('not a token')).toBeNull();
    expect(check('')).toBeNull();
  });
});

const [, sparkFan, lingeringCinder] = formsOf('pyromancer', 'primary') as [string, string, string];
const ASKED = { primary: 1, alt: 2, q: 0 };

/** A pretend Firestore with saves by account. */
const firestore = (saves: Record<string, Progress>): Fetch => async (url, init) => {
  const reply = (status: number, body: unknown) => ({ ok: status === 200, status, json: async () => body });
  for (const [uid, save] of Object.entries(saves)) {
    if (url === saveAddress(uid, PROJECT)) {
      return init?.headers?.authorization?.startsWith('Bearer ') ? reply(200, { fields: saveFields(save) }) : reply(403, {});
    }
  }
  return reply(404, {});
};

const hello = (extra: Partial<Hello> = {}): Hello => ({ t: 'hello', v: PROTOCOL_VERSION, name: 'Ann', hero: 'pyromancer', body: null, room: null, build: ASKED, ...extra });

describe('checking a player\'s forms', () => {
  const saves = { 'player-1': { ...emptyProgress(), heroes: { pyromancer: { earned: [sparkFan], total: 100, chosen: {} } } } };
  const check = accounts({ project: PROJECT, keys: async () => KEYS, fetch: firestore(saves), nowMs: () => NOW_S * 1000 });

  it('seats a signed-in player with the forms they earned, and the standard ones in place of the rest', async () => {
    const seated = await check.check(hello({ token: token() }));
    expect(seated.build).toEqual({ primary: 1, alt: 0, q: 0 });
    // The token goes no further.
    expect('token' in seated).toBe(false);
    expect(lingeringCinder).toBeTruthy();
  });

  it('gives a signed-in player with no save yet the standard forms', async () => {
    const seated = await check.check(hello({ token: token({ uid: 'new-player' }) }));
    expect(seated.build).toEqual({ primary: 0, alt: 0, q: 0 });
  });

  it('takes the forms of a player who is not signed in as they come, as it did before there were accounts', async () => {
    expect((await check.check(hello())).build).toEqual(ASKED);
    // A token that is not good is the same as none.
    const seated = await check.check(hello({ token: token({ key: stranger.priv }) }));
    expect(seated.build).toEqual(ASKED);
    expect('token' in seated).toBe(false);
  });

  it('seats the player as they came if their account cannot be reached in time', async () => {
    const lines: string[] = [];
    const slow = accounts({
      project: PROJECT,
      keys: async () => KEYS,
      fetch: () => new Promise(() => {}),
      nowMs: () => NOW_S * 1000,
      timeoutMs: 50,
      log: (line) => lines.push(line),
    });
    expect((await slow.check(hello({ token: token() }))).build).toEqual(ASKED);
    const down = accounts({ project: PROJECT, keys: () => Promise.reject(new Error('no keys')), nowMs: () => NOW_S * 1000 });
    expect((await down.check(hello({ token: token() }))).build).toEqual(ASKED);
    expect(lines.join('\n')).not.toContain(token());
  });
});

describe('checking a player\'s title', () => {
  // Enough pyromancer mastery for the first two titles, and an older save that has only ever counted forms.
  const saves = {
    'player-1': { ...emptyProgress(), heroes: { pyromancer: { earned: [], total: 0, chosen: {}, mastery: pointsFor(TITLE_LEVELS[1]) } } },
    'old-player': { ...emptyProgress(), heroes: { pyromancer: { earned: [], total: pointsFor(TITLE_LEVELS[0]), chosen: {} } } },
  };
  const check = accounts({ project: PROJECT, keys: async () => KEYS, fetch: firestore(saves), nowMs: () => NOW_S * 1000 });

  it('lets a signed-in player wear a title their mastery of the hero has earned, and no other', async () => {
    expect((await check.check(hello({ token: token(), title: 1 }))).title).toBe(1);
    expect((await check.check(hello({ token: token(), title: 2 }))).title).toBe(-1);
    // Mastery of one hero earns nothing for another.
    expect((await check.check(hello({ token: token(), hero: 'rogue', title: 0 }))).title).toBe(-1);
    expect((await check.check(hello({ token: token({ uid: 'old-player' }), title: 0 }))).title).toBe(0);
    expect((await check.check(hello({ token: token({ uid: 'new-player' }), title: 0 }))).title).toBe(-1);
    // Wearing none, or not saying, is left as it is.
    expect((await check.check(hello({ token: token(), title: -1 }))).title).toBe(-1);
    expect('title' in (await check.check(hello({ token: token() })))).toBe(false);
  });

  it('is not kept busy for ever by a save that claims mastery beyond all sense', async () => {
    // A signed-in player can write anything into their own save. A count of points far past what a level costs
    // used to keep the server counting levels for ever, with every room on it stopped.
    const absurd = { ...emptyProgress(), heroes: { pyromancer: { earned: [], total: 1e18, chosen: {}, mastery: 1e300, title: 3 } } };
    const claimed = accounts({ project: PROJECT, keys: async () => KEYS, fetch: firestore({ 'player-1': absurd }), nowMs: () => NOW_S * 1000 });
    const started = Date.now();
    const seated = await claimed.check(hello({ token: token(), title: 3 }));
    expect(Date.now() - started).toBeLessThan(2000);
    expect(seated.title).toBe(3);
    expect(seated.build).toEqual({ primary: 0, alt: 0, q: 0 });
  });

  it('takes a guest\'s title as it comes, as their forms are', async () => {
    expect((await check.check(hello({ title: 3 }))).title).toBe(3);
  });
});

describe('checking a player\'s card', () => {
  // Gold II on the ladder, having once reached Platinum III; mastery for two pyromancer titles and level 8.
  const ladder = JSON.stringify({ r: 700, p: 950, w: 30, l: 10, d: 0, s: 1, h: 0, n: 40 });
  const saves = {
    'player-1': { heroes: { pyromancer: { earned: [], total: 0, chosen: {}, mastery: pointsFor(TITLE_LEVELS[1]) } }, settings: { ladder } },
  };
  const check = accounts({ project: PROJECT, keys: async () => KEYS, fetch: firestore(saves), nowMs: () => NOW_S * 1000 });
  const card: CardInfo = { hero: 'pyromancer', body: 'female', backdrop: 'oathfire', titleHero: 'pyromancer', title: 3, seasonTitle: 'frostbound', crest: 7, rank: CHAMPION_RANK, level: 99 };

  it('brings a signed-in player\'s card down to what their save has earned', async () => {
    const seated = await check.check(hello({ token: token(), card }));
    expect(seated.card).toEqual({ ...card, backdrop: 'bellgarth', title: -1, seasonTitle: '', crest: -1, rank: 7, level: TITLE_LEVELS[1] });
    // What the save has earned is kept as it is asked for.
    const fair: CardInfo = { ...card, backdrop: 'gilded', title: 1, seasonTitle: '', crest: -1, rank: 5, level: 3 };
    expect((await check.check(hello({ token: token(), card: fair }))).card).toEqual(fair);
  });

  it('keeps what a signed-in player\'s season tracks have given, and nothing more', async () => {
    // Season 1's track: the Ashfall backdrop, the title Emberheart and its gold crest (6); not its ember crest (7).
    const season = JSON.stringify({ s: 1, p: 18000, o: ['ashfall', 'emberheart'], k: { 1: 2 } });
    const seasoned = accounts({ project: PROJECT, keys: async () => KEYS, fetch: firestore({ 'player-1': { heroes: {}, settings: { season } } }), nowMs: () => NOW_S * 1000 });
    const asked: CardInfo = { ...card, backdrop: 'ashfall', seasonTitle: 'emberheart', crest: 6, rank: -1, title: -1, level: 1 };
    expect((await seasoned.check(hello({ token: token(), card: asked }))).card).toEqual(asked);
    const more: CardInfo = { ...asked, backdrop: 'forge', seasonTitle: 'coalkeeper', crest: 7 };
    expect((await seasoned.check(hello({ token: token(), card: more }))).card).toEqual({ ...asked, backdrop: 'bellgarth', seasonTitle: '', crest: -1 });
  });

  it('gives a signed-in player who has never played ranked no rank', async () => {
    expect((await check.check(hello({ token: token({ uid: 'new-player' }), card }))).card?.rank).toBe(-1);
  });

  it('takes a guest\'s card as it comes', async () => {
    expect((await check.check(hello({ card }))).card).toEqual(card);
  });
});

describe('a real server checking signed-in players', () => {
  let server: MatchServer;
  let url = '';
  beforeAll(async () => {
    const saves = { 'player-1': { ...emptyProgress(), heroes: { pyromancer: { earned: [sparkFan], total: 100, chosen: {} } } } };
    server = await listen({
      port: 0,
      host: '127.0.0.1',
      match: { idleBots: true },
      accounts: accounts({ project: PROJECT, keys: async () => KEYS, fetch: firestore(saves), nowMs: () => NOW_S * 1000 }),
    });
    url = `ws://127.0.0.1:${server.port}${SOCKET_PATH}`;
  });
  afterAll(() => server.close());

  /** Joins with a raw socket and resolves with the build the server seated the hero with, or whatever else `out` takes from the seat. */
  const join = (h: Hello, out: (seat: Seat) => unknown = (seat) => seat.unit.hero?.build): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const ws = new RawSocket(url);
      ws.on('open', () => ws.send(JSON.stringify(h)));
      ws.on('message', (data, binary) => {
        if (binary) return;
        const msg = JSON.parse(data.toString()) as { t: string; seat?: number };
        if (msg.t !== 'welcome') return;
        for (const match of server.lobby.rooms.values()) {
          const seat = match.seats.find((s) => s.player && s.name === h.name);
          if (seat) {
            resolve(out(seat));
            ws.close();
            return;
          }
        }
        reject(new Error('not seated'));
      });
      ws.on('error', reject);
    });

  it('seats them with only the forms they earned, and a guest with what they bring', async () => {
    expect(await join(hello({ name: 'Signed', token: token() }))).toMatchObject({ primary: 1, alt: 0 });
    expect(await join(hello({ name: 'Guest' }))).toMatchObject({ primary: 1, alt: 2 });
  });

  it('seats them wearing only a title they earned, and a guest with the one they bring', async () => {
    const title = (seat: Seat): number => seat.title;
    // The save has too little mastery of the pyromancer for any title.
    expect(await join(hello({ name: 'Signed 2', token: token(), title: 0 }), title)).toBe(-1);
    expect(await join(hello({ name: 'Guest 2', title: 2 }), title)).toBe(2);
    // Anything that is not a title is none.
    expect(await join(hello({ name: 'Guest 3', title: 'the Great' as unknown as number }), title)).toBe(-1);
  });
});
