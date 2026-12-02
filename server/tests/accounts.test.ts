// Signed-in players: the server checks Google's signature on their token, then seats them only with forms
// their save says they earned. Players who are not signed in are seated with the forms they bring.

import { type KeyObject, generateKeyPairSync, sign } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket as RawSocket } from 'ws';
import { formsOf } from '../../src/sim/data';
import { type Fetch, saveAddress, saveFields } from '../../src/sim/net/firestore';
import { type Hello, PROTOCOL_VERSION, SOCKET_PATH } from '../../src/sim/net/protocol';
import { type Progress, emptyProgress } from '../../src/sim/progress';
import { type SigningKeys, accounts, verifyIdToken } from '../accounts';
import { type MatchServer, listen } from '../listen';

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

  /** Joins with a raw socket and resolves with the build the server seated the hero with. */
  const join = (h: Hello): Promise<unknown> =>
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
            resolve(seat.unit.hero?.build);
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
});
