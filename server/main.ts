// Starts the Oathfire match server. Run it with:  npm run server
//
// Settings come from the environment, all optional:
//   PORT              port to listen on (default 8787)
//   HOST              address to listen on (default: every address this computer has). 127.0.0.1 takes
//                     players from this computer only.
//   ALLOWED_ORIGINS   web addresses allowed to connect, comma separated
//   MAX_ROOMS         most rooms open at once (default 20)
//   BOT_SKILL         0 (gentle) to 1 (sharp), default 0.5: every bot in a room opened without a bot setting
//   SNAPSHOT_EVERY    send state every N ticks (default 1, the smoothest)
//   PRACTICE          set to 1 for practice rules (ultimates fill faster, and no score is kept)
//   MAP               the id of the map a skirmish is played on (default: the match yard, as a match against bots uses)
//   TARGET            defeats that win a match (default 50)
//   MINUTES           minutes on the match clock (default 8)
//   REST_SECONDS      seconds between one match ending and the next starting (default 15)
//   ACCOUNTS          set to off to take every player's forms as sent, without checking signed-in players' saves
//   FIREBASE_PROJECT  the Firebase project whose sign-in and saves are used (default: the game's own, oathfire-a77d7)
//   ROUTES_FILE       the bots' route maps, worked out when the server was built (server/bake.ts). Without it,
//                     each is worked out while the server runs, which holds up every room for a second or more.

import { readFileSync } from 'node:fs';
import { MAPS, MATCH_YARD } from '../src/sim/net/arena';
import { DEFAULT_PORT, SOCKET_PATH } from '../src/sim/net/protocol';
import { accounts } from './accounts';
import { type BakedRoutes, loadRoutes } from '../src/sim/bots/nav';
import { DEFAULT_ORIGINS, listen } from './listen';
import { faultText } from './lobby';
import { MATCH_RULES } from './match';
import { reportsHere } from './reports';

const env = process.env;
const number = (value: string | undefined, fallback: number): number => {
  const n = Number(value);
  return value !== undefined && value !== '' && Number.isFinite(n) ? n : fallback;
};

const port = number(env.PORT, DEFAULT_PORT);
const origins = env.ALLOWED_ORIGINS?.split(',').map((s) => s.trim()).filter(Boolean) ?? DEFAULT_ORIGINS;
const stamp = (): string => new Date().toISOString().slice(11, 19);
const log = (line: string): void => console.log(`${stamp()}  ${line}`);
const reports = reportsHere(log);

// A fault nothing else caught stops the server: Google Cloud starts it again, and every room on it is lost. So it
// is reported first, where Google Cloud's list of errors emails it, and only then is the server let stop.
const fatal = (what: string) => (error: unknown): void => {
  reports.serverFault(what, error);
  process.exit(1);
};
process.on('uncaughtException', fatal('The match server stopped on a fault nothing caught'));
process.on('unhandledRejection', fatal('The match server stopped on a promise that failed with nothing waiting on it'));

// Route maps worked out when the server was built, so that no room waits while one is worked out here. Any map
// changed since is left out and worked out as before, ahead of need.
if (env.ROUTES_FILE) {
  try {
    const { loaded, stale } = loadRoutes(JSON.parse(readFileSync(env.ROUTES_FILE, 'utf8')) as BakedRoutes, MAPS);
    log(`Route maps read for ${loaded.join(', ') || 'no map'}.${stale.length ? ` Changed since, so worked out here: ${stale.join(', ')}.` : ''}`);
  } catch (error) {
    log(`The route maps in ${env.ROUTES_FILE} could not be read, so they are worked out here: ${faultText(error)}`);
  }
}

const server = await listen({
  port,
  host: env.HOST || undefined,
  allowedOrigins: origins,
  maxRooms: number(env.MAX_ROOMS, 20),
  match: {
    botSkill: number(env.BOT_SKILL, 0.5),
    snapshotEvery: number(env.SNAPSHOT_EVERY, 1),
    practice: env.PRACTICE === '1',
    // Where a skirmish is played: the yard as the game draws it, the screens before each end and the props with their
    // solid shapes. A room played for an objective is played on the map its opener chose.
    mapId: env.MAP || MATCH_YARD.id,
    target: number(env.TARGET, MATCH_RULES.target),
    minutes: number(env.MINUTES, MATCH_RULES.minutes),
    restSeconds: number(env.REST_SECONDS, MATCH_RULES.restSeconds),
  },
  log,
  reports,
  routesAhead: true,
  accounts: env.ACCOUNTS === 'off' ? undefined : accounts({ project: env.FIREBASE_PROJECT || undefined, log }),
});

console.log(`Oathfire match server is up.`);
console.log(`  Game connects to   ws://localhost:${server.port}${SOCKET_PATH}`);
console.log(`  Status page        http://localhost:${server.port}/`);
console.log(`  Stop it with Ctrl+C.`);

const shutdown = (): void => {
  console.log('\nShutting down.');
  void server.close().then(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
