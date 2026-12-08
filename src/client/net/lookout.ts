// Asking the match server, over plain web requests, what is going on before joining: how many people are in Quick
// play, and what a friend's room is playing. The menu tells the player, so that Play does what they expect: a
// friend's code that has no room behind it is caught before the wait, and Quick play says whether anyone is on.
// Asking also wakes the server if nobody has played for a while, so that it is ready by the time Play is pressed.

import { ROOM_LOOK_PATH, type RoomLook, type ServerStatus, SOCKET_PATH } from '../../sim/net/protocol';

/** What the menu is told about the server as a whole. */
export interface LobbyLook {
  /** The server's protocol: a different one means this copy of the game is out of date, or the server is. */
  protocol: number;
  /** The mark of the rules the server runs, or empty if it did not say. */
  rules: string;
  /** People playing in rooms that Quick play seats strangers in. */
  quickPeople: number;
}

/** How long an answer is good for before it is asked for again, and how long to wait for one. */
export const LOOKOUT = { freshMs: 8000, waitMs: 5000 } as const;

/** The plain web address of a match server, from the address the game connects to: `wss://host/play` → `https://host`. */
export const webAddress = (server: string): string => {
  const url = new URL(server);
  url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
  if (url.pathname.endsWith(SOCKET_PATH)) url.pathname = url.pathname.slice(0, -SOCKET_PATH.length);
  return url.toString().replace(/\/$/, '');
};

type Fetch = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

export class Lookout {
  private readonly base: string;
  private readonly asked = new Map<string, { at: number; answer: Promise<unknown> }>();

  constructor(
    server: string,
    private readonly fetcher: Fetch = (url, init) => fetch(url, init),
    private readonly now: () => number = () => performance.now(),
  ) {
    this.base = webAddress(server);
  }

  /** How things stand on the server, or null if it could not be asked. */
  async lobby(): Promise<LobbyLook | null> {
    const status = (await this.ask('/status')) as ServerStatus | null;
    if (!status || typeof status.protocol !== 'number' || !Array.isArray(status.rooms)) return null;
    let quickPeople = 0;
    for (const room of status.rooms) if (room.quick) quickPeople += room.people;
    return { protocol: status.protocol, rules: typeof status.rules === 'string' ? status.rules : '', quickPeople };
  }

  /** What the room under `code` is playing, or null if the server could not be asked. */
  async room(code: string): Promise<RoomLook | null> {
    const look = (await this.ask(`${ROOM_LOOK_PATH}${encodeURIComponent(code)}`)) as RoomLook | null;
    return look && typeof look.open === 'boolean' && look.code === code ? look : null;
  }

  /** Asks once, and answers again from that for a few seconds. A failure is not kept. */
  private ask(path: string): Promise<unknown> {
    const t = this.now();
    const kept = this.asked.get(path);
    if (kept && t - kept.at < LOOKOUT.freshMs) return kept.answer;
    const answer = this.fetchJson(`${this.base}${path}`).then((body) => {
      if (body === null) this.asked.delete(path);
      return body;
    });
    this.asked.set(path, { at: t, answer });
    return answer;
  }

  private async fetchJson(url: string): Promise<unknown> {
    const stop = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = setTimeout(() => stop?.abort(), LOOKOUT.waitMs);
    try {
      const response = await this.fetcher(url, stop ? { signal: stop.signal } : undefined);
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * A link to this page that opens the game with a friend's room code filled in, ready for Play. The match server
 * the page was told to use comes along, so that a link from a test copy leads to the same server.
 */
export const inviteLink = (code: string, page: { origin: string; pathname: string; search: string }): string => {
  const now = new URLSearchParams(page.search);
  const link = new URLSearchParams();
  const server = now.get('server');
  if (server) link.set('server', server);
  link.set('room', code);
  return `${page.origin}${page.pathname}?${link.toString()}`;
};
