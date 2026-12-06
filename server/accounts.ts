// Signed-in players: checking who they are, and which forms, titles and card they have really earned.
//
// A player who has signed in with Google sends the sign-in token Firebase gave them with their hello.
// The server checks Google's signature on it, which says which account it belongs to, then reads that
// account's save with the same token. Each button keeps the form asked for only if it is the standard
// one or the save says it was earned, and the title worn is kept only if the save's mastery of the hero has
// earned it. A player who has not signed in is not checked: their forms and titles were earned in their own
// browser, and every form is built to the same strength, so nothing is gained by claiming one.

import { createPublicKey, verify } from 'node:crypto';
import { HERO_IDS, type HeroId } from '../src/sim/data';
import { FIREBASE_PROJECT, type Fetch, readSave } from '../src/sim/net/firestore';
import type { Hello } from '../src/sim/net/protocol';
import { titleEarned } from '../src/sim/mastery';
import { type CardInfo, earnedCard } from '../src/sim/card';
import { earnedBuild, emptyProgress } from '../src/sim/progress';

/** Google's public keys for Firebase sign-in tokens, by key id. */
export type SigningKeys = Record<string, string>;

/** Where Google publishes the keys that sign Firebase sign-in tokens. */
const KEYS_ADDRESS = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
/** Leeway for clocks that disagree a little, in seconds. */
const SKEW_S = 60;
/** The longest a token is read. Firebase's are about a kilobyte. */
export const TOKEN_MAX = 4096;

const fromBase64Url = (s: string): Buffer => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

const parseJson = (b: Buffer): Record<string, unknown> | null => {
  try {
    const o = JSON.parse(b.toString('utf8')) as unknown;
    return typeof o === 'object' && o !== null && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/**
 * The account a Firebase sign-in token belongs to, or null if it is not a good token for this project:
 * not signed by Google, signed for some other project, out of date, or not a token at all.
 * @param nowS the time now, in seconds.
 */
export const verifyIdToken = (token: string, keys: SigningKeys, project: string, nowS: number): { uid: string } | null => {
  if (token.length > TOKEN_MAX) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [head, body, sig] = parts as [string, string, string];
  const header = parseJson(fromBase64Url(head));
  const claims = parseJson(fromBase64Url(body));
  if (!header || !claims) return null;
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;
  const pem = keys[header.kid];
  if (!pem) return null;
  try {
    if (!verify('RSA-SHA256', Buffer.from(`${head}.${body}`), createPublicKey(pem), fromBase64Url(sig))) return null;
  } catch {
    return null;
  }
  const { aud, iss, sub, exp, iat, auth_time: authTime } = claims;
  if (aud !== project || iss !== `https://securetoken.google.com/${project}`) return null;
  if (typeof sub !== 'string' || sub.length === 0 || sub.length > 128) return null;
  if (typeof exp !== 'number' || exp <= nowS - SKEW_S) return null;
  if (typeof iat !== 'number' || iat > nowS + SKEW_S) return null;
  if (typeof authTime !== 'number' || authTime > nowS + SKEW_S) return null;
  return { uid: sub };
};

export interface AccountsOptions {
  project?: string;
  /** For tests: the web, Google's keys, and the clock. */
  fetch?: Fetch;
  keys?: () => Promise<SigningKeys>;
  nowMs?: () => number;
  /** Milliseconds to wait for Google before seating the player unchecked. */
  timeoutMs?: number;
  log?: (line: string) => void;
}

/** Keeps Google's keys for as long as Google says they hold. */
const keySource = (doFetch: Fetch, nowMs: () => number): (() => Promise<SigningKeys>) => {
  let held: SigningKeys | null = null;
  let until = 0;
  return async () => {
    if (held && nowMs() < until) return held;
    const res = (await doFetch(KEYS_ADDRESS)) as Awaited<ReturnType<Fetch>> & { headers?: { get(name: string): string | null } };
    if (!res.ok) throw new Error(`Google's keys answered ${res.status}.`);
    const keys = (await res.json()) as SigningKeys;
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers?.get('cache-control') ?? '')?.[1] ?? 3600);
    held = keys;
    until = nowMs() + Math.min(maxAge, 6 * 3600) * 1000;
    return keys;
  };
};

export interface Accounts {
  /**
   * The hello to seat a player with: for a signed-in player, their build cut down to the forms their save
   * says they have earned. A player who has not signed in, or whose account cannot be reached in time, is
   * seated with the build they sent.
   */
  check<T extends Checked>(hello: T): Promise<Omit<T, 'token'>>;
}

/** What a hello or a pick carries that an account check looks at. */
export interface Checked {
  hero: string;
  build?: Hello['build'];
  token?: string | null;
  title?: number | null;
  card?: CardInfo | null;
}

export const accounts = (options: AccountsOptions = {}): Accounts => {
  const project = options.project ?? FIREBASE_PROJECT;
  const doFetch: Fetch = options.fetch ?? (globalThis.fetch as unknown as Fetch);
  const nowMs = options.nowMs ?? Date.now;
  const keys = options.keys ?? keySource(doFetch, nowMs);
  const log = options.log ?? (() => {});
  const timeoutMs = options.timeoutMs ?? 4000;

  const checked = async <T extends Checked>(hello: Omit<T, 'token'>, token: string): Promise<Omit<T, 'token'>> => {
    const who = verifyIdToken(token, await keys(), project, nowMs() / 1000);
    // A token that is not good is not an account. The player is seated as anyone else is.
    if (!who) return hello;
    if (!(HERO_IDS as readonly string[]).includes(hello.hero)) return hello;
    const save = (await readSave(who.uid, token, { project, fetch: doFetch, timeoutMs })) ?? emptyProgress();
    const build = earnedBuild(save, hello.hero as HeroId, hello.build);
    // A card shows only what the save has earned: its rank, backdrop, title and level.
    const card = hello.card ? { card: earnedCard(hello.card, save) } : {};
    // A title the save has not earned is not worn. One not asked for is left for the match to keep as it is.
    const asked = hello.title;
    if (typeof asked !== 'number') return { ...hello, build, ...card };
    const hero = save.heroes[hello.hero as HeroId];
    return { ...hello, build, ...card, title: titleEarned(hero?.mastery ?? hero?.total ?? 0, asked) ? asked : -1 };
  };

  return {
    async check<T extends Checked>(hello: T): Promise<Omit<T, 'token'>> {
      const { token, ...rest } = hello;
      // The token is not kept: it is a key to the player's save.
      const plain: Omit<T, 'token'> = rest;
      if (!token) return plain;
      try {
        return await Promise.race([
          checked<T>(plain, token),
          new Promise<Omit<T, 'token'>>((_, reject) => setTimeout(() => reject(new Error('timed out')), timeoutMs).unref?.()),
        ]);
      } catch (error) {
        log(`Could not check an account (${error instanceof Error ? error.message : 'unknown'}); seating the player with the build they sent.`);
        return plain;
      }
    },
  };
};
