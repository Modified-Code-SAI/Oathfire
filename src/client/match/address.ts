// Where the match server is.

import { DEFAULT_PORT, SOCKET_PATH } from '../../sim/net/protocol';

/**
 * Where the match server is, or null if this copy of the game has not been told of one.
 *
 * The published game is told when it is built (`VITE_MATCH_SERVER`). While trying things out,
 * `?server=local` in the address points at a server running on this same computer, and
 * `?server=local:9000` at one on another port. No other address can be given that way, so a
 * link to the game cannot send anyone to a stranger's server.
 */
export const serverAddress = (params: URLSearchParams): string | null => {
  const asked = params.get('server');
  if (asked !== null) {
    const local = /^local(?::(\d{2,5}))?$/.exec(asked);
    return local ? `ws://localhost:${local[1] ?? DEFAULT_PORT}${SOCKET_PATH}` : null;
  }
  const built = import.meta.env.VITE_MATCH_SERVER as string | undefined;
  return built && /^wss?:\/\//.test(built) ? built : null;
};
