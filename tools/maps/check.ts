// Walks a match map the way the bots do and says what it finds: whether every place a team starts can
// reach the shrine, how long each way there is, and whether the two halves really are the same.
//
//   npx tsx tools/maps/check.ts vowbridge

import { NavGrid } from '../../src/sim/bots/nav';
import type { MapDef } from '../../src/sim/map';
import { MATCH_MAPS } from '../../src/sim/maps';
import { MapCollision, initPhysics } from '../../src/sim/physics';
import { type V3, v3 } from '../../src/sim/vec';

const walk = (nav: NavGrid, from: V3, to: V3): number => {
  const path = nav.path(nav.nearest(from), nav.nearest(to));
  if (!path) return -1;
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const a = nav.nodes[path[i - 1]!]!, b = nav.nodes[path[i]!]!;
    total += Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  }
  return total;
};

const check = (map: MapDef): boolean => {
  let good = true;
  const started = Date.now();
  const collision = new MapCollision(map);
  const nav = NavGrid.build(collision, map);
  console.log(`\n${map.name} (${map.id}): ${map.pieces.length} pieces, ${nav.reachable.length} places to stand of ${nav.nodes.length} sampled, ${Date.now() - started} ms`);
  const levels = new Map<number, number>();
  for (const id of nav.reachable) {
    const y = Math.round(nav.nodes[id]!.y * 2) / 2;
    levels.set(y, (levels.get(y) ?? 0) + 1);
  }
  console.log('  levels:', [...levels].sort((a, b) => a[0] - b[0]).filter(([, n]) => n > 12).map(([y, n]) => `${y} m: ${n}`).join(', '));
  const objective = map.objective;
  if (!objective) return good;
  // The shrine itself may stand on the very middle, so walk to a spot just inside its ring.
  const inRing = v3(objective.point.pos.x + objective.point.radius * 0.5, objective.point.pos.y, objective.point.pos.z);
  for (const spawn of map.spawns) {
    const metres = walk(nav, spawn.pos, inRing);
    if (metres < 0) {
      good = false;
      console.log(`  NO WAY from the start at ${spawn.pos.x}, ${spawn.pos.z} to the shrine`);
    } else if (spawn.pos.x === 0) console.log(`  team ${spawn.team}: ${metres.toFixed(0)} m from the start to the shrine`);
  }
  for (const hold of objective.holds) {
    const there = walk(nav, map.spawns[0]!.pos, v3(hold.pos.x + hold.radius * 0.5, hold.pos.y, hold.pos.z));
    if (there < 0) {
      good = false;
      console.log(`  NO WAY to the stronghold at ${hold.pos.x}, ${hold.pos.z}`);
    }
  }
  for (const [team, track] of objective.tracks.entries()) {
    let length = 0;
    for (let i = 1; i < track.length; i++) length += Math.hypot(track[i]!.x - track[i - 1]!.x, track[i]!.y - track[i - 1]!.y, track[i]!.z - track[i - 1]!.z);
    const blocked = track.some((p) => nav.nearest(p) < 0 || Math.hypot(nav.nodes[nav.nearest(p)]!.x - p.x, nav.nodes[nav.nearest(p)]!.z - p.z) > 1.5);
    console.log(`  team ${team}'s cart road: ${length.toFixed(0)} m${blocked ? ', WITH A CORNER NOBODY CAN STAND ON' : ''}`);
    if (blocked) good = false;
  }
  // The two halves: for every place to stand in the south there should be one in the north.
  let lonely = 0;
  const heights = new Map<string, number[]>();
  for (const id of nav.reachable) {
    const n = nav.nodes[id]!;
    const key = `${n.x},${n.z}`;
    heights.set(key, [...(heights.get(key) ?? []), n.y]);
  }
  const odd: string[] = [];
  for (const id of nav.reachable) {
    const n = nav.nodes[id]!;
    const twin = heights.get(`${n.x},${n.z === 0 ? 0 : -n.z}`);
    if (!twin || !twin.some((y) => Math.abs(y - n.y) < 0.08)) {
      lonely++;
      if (odd.length < 12) odd.push(`(${n.x}, ${n.y.toFixed(2)}, ${n.z})`);
    }
  }
  if (lonely > 0) console.log('  such as', odd.join(' '));
  console.log(`  places with no mirror image: ${lonely}`);
  if (lonely > nav.reachable.length * 0.01) good = false;
  collision.dispose();
  return good;
};

await initPhysics();
const asked = process.argv.slice(2);
let all = true;
for (const map of Object.values(MATCH_MAPS)) {
  if (asked.length > 0 && !asked.includes(map.id)) continue;
  if (!check(map)) all = false;
}
process.exit(all ? 0 : 1);
