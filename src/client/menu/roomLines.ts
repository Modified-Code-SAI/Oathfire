// What the Play page says under the room code box online: what pressing Play would do, in words, from what is
// chosen and what the match server last said about itself and about a code typed.

import { type LobbyLook } from '../net/lookout';
import type { DuelSize } from '../../sim/net/arena';
import { PROTOCOL_VERSION, type RoomLook, sameRules } from '../../sim/net/protocol';
import type { Game } from '../settings';
import { duelName, whereText } from './cards';

/** What to say instead of anything else when this copy of the game and the server cannot play together. */
export const serverLine = (lobby: LobbyLook | null): string | null => {
  const protocol = lobby?.protocol;
  if (protocol === undefined) return null;
  // Other rules than this page's: the server is put up again before a new page is published, so it is the page
  // that is behind.
  if (protocol === PROTOCOL_VERSION) return sameRules(lobby?.rules) ? null : 'The game has been updated since this page was opened. Reload the page to play online.';
  return protocol > PROTOCOL_VERSION
    ? 'The game has been updated since this page was opened. Reload the page to play online.'
    : 'The game server is being updated to match this new version of the game. Try again in a few minutes.';
};

/** What Quick play does, and whether anyone is in it now, as far as the server has said. */
export const quickLine = (lobby: LobbyLook | null): string => {
  const start = 'Quick play seats you in a match with other players, with bots in the empty seats.';
  const n = lobby?.quickPeople;
  if (n === undefined) return `${start} If nobody is on, it opens one of what you picked above, and the next player joins you.`;
  if (n === 0) return `${start} Nobody is in Quick play just now, so it opens one of what you picked above, and the next player joins you.`;
  return `${start} ${n === 1 ? 'One person is' : `${n} people are`} playing Quick play now.`;
};

/** What Play does with a friend's room code typed, as far as the server has said (`seen` is its last answer about a code). */
export const friendLine = (code: string, seen: RoomLook | null): string => {
  const look = seen?.code === code ? seen : null;
  if (!look) return `Play will take you to room ${code}, to play whatever it plays.`;
  if (!look.open) return `There is no room ${code} open just now. Check the code with your friend, or clear it to open a room of your own.`;
  const n = look.people ?? 0;
  const game = look.game ?? 'skirmish';
  const where = game === 'duel' ? `a ${duelName(look.perSide === 2 ? 2 : 1)}` : whereText(game, look.map ?? '');
  const what = `Room ${code} is playing ${where}${look.bots === false ? ' with no bots' : ''}.`;
  if ((look.openSeats ?? 1) <= 0) return `${what} Every seat is taken: try again when someone leaves.`;
  const who = n === 0 ? 'Nobody is in it just now.' : n === 1 ? 'One person is in it now.' : `${n} people are in it now.`;
  return `${what} ${who} Play to join ${n === 0 ? 'it' : 'them'}.`;
};

/** What Play does with no code typed and a private room picked: the room it opens, in words. */
export const hostLine = (game: Game, duelSize: DuelSize, bots: boolean): string => {
  if (game === 'duel') {
    const name = duelName(duelSize);
    if (duelSize === 1) {
      return `Opens a ${name} room for you and a friend${bots ? ', with a bot to fight until they come' : ', with no bots'}. Give them its code to join.`;
    }
    return bots
      ? `Opens a ${name} room with bots in the seats nobody plays. Give friends its code: the first to join is your team mate, the next two take the bots' places across.`
      : `Opens a ${name} room for four people, with no bots. Give friends its code: they are spread over both sides, and anyone can move to the other team here.`;
  }
  if (game === 'freeplay') {
    return `Opens the practice yard for you and friends${bots ? ', with bots' : ''}: dummies to hit, no score, and any hero or form at once, anywhere. Give friends its code to join. Once in, move to the other team here to fight each other.`;
  }
  if (game === 'raid') {
    return `Opens a Siege of the Ashen Crown (1–5P Co-op) raid in The Ashen Crucible${bots ? ', with ally bots filling empty seats' : ', for people only'}. Give friends its code to join.`;
  }
  if (game === 'raidPvPvE') {
    return `Opens a Crownfall (3v3vBoss) raid in The Ashen Crucible${bots ? ', with bots filling empty seats' : ', for up to six players'}. Give friends its code to join.`;
  }
  return bots
    ? 'Opens a room of what you picked above just for you, with bots in every other seat. Give friends its code to join.'
    : 'Opens a room of what you picked above just for you, with no bots: friends who join with its code fill the seats. Newcomers are spread over both teams.';
};
