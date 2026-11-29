// Starts the Oathfire match server. Run it with:  npm run server
//
// Settings come from the environment, all optional:
//   PORT              port to listen on (default 8787)
//   ALLOWED_ORIGINS   web addresses allowed to connect, comma separated
//   MAX_ROOMS         most rooms open at once (default 20)
//   BOT_SKILL         0 (gentle) to 1 (sharp), default 0.5
//   SNAPSHOT_EVERY    send state every N ticks (default 1, the smoothest)
//   PRACTICE          set to 1 for practice rules (ultimates fill faster)

import { DEFAULT_PORT, SOCKET_PATH } from '../src/sim/net/protocol';
import { DEFAULT_ORIGINS, listen } from './listen';

const env = process.env;
const number = (value: string | undefined, fallback: number): number => {
  const n = Number(value);
  return value !== undefined && value !== '' && Number.isFinite(n) ? n : fallback;
};

const port = number(env.PORT, DEFAULT_PORT);
const origins = env.ALLOWED_ORIGINS?.split(',').map((s) => s.trim()).filter(Boolean) ?? DEFAULT_ORIGINS;
const stamp = (): string => new Date().toISOString().slice(11, 19);

const server = await listen({
  port,
  allowedOrigins: origins,
  maxRooms: number(env.MAX_ROOMS, 20),
  match: {
    botSkill: number(env.BOT_SKILL, 0.5),
    snapshotEvery: number(env.SNAPSHOT_EVERY, 1),
    practice: env.PRACTICE === '1',
  },
  log: (line) => console.log(`${stamp()}  ${line}`),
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
