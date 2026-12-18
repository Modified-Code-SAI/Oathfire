// Works out the bots' route maps while the match server is being built (see the Dockerfile) and writes them to a
// file, which the server reads when it starts (ROUTES_FILE in server/main.ts). Worked out on the live server
// instead, each took seconds (5 s for Bellgarth) in which no room's clock moved.
//
//   node --import tsx server/bake.ts routes.json
//
// MAP is read as server/main.ts reads it, so that the plain fight's yard is among the maps written.

import { writeFileSync } from 'node:fs';
import { DEFAULT_RAID_MAP, MAPS, MATCH_YARD } from '../src/sim/net/arena';
import { initPhysics } from '../src/sim/physics';
import { Lobby } from './lobby';
import { bakeRoutes } from '../src/sim/bots/nav';

const out = process.argv[2];
if (!out) throw new Error('Say where to write the route maps: node --import tsx server/bake.ts routes.json');

await initPhysics();
const started = performance.now();
const botMaps = new Lobby({ match: { mapId: process.env.MAP || MATCH_YARD.id } }).botMaps;
const crucible = MAPS[DEFAULT_RAID_MAP];
const maps = crucible && !botMaps.some((m) => m.id === crucible.id) ? [...botMaps, crucible] : botMaps;
const baked = bakeRoutes(maps);
const text = JSON.stringify(baked);
writeFileSync(out, text);
console.log(
  `Route maps for ${maps.map((m) => m.id).join(', ')} written to ${out} ` +
    `(${(text.length / 1e6).toFixed(1)} MB, ${((performance.now() - started) / 1000).toFixed(1)} s).`,
);
