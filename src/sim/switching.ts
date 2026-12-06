// Changing hero in the middle of a match: where it may be done, and how the hero changed from leaves the world.
// The match server (server/match.ts) and a match against bots in the browser (client/match/session.ts) both go
// by these, so the two cannot drift apart.

import type { MapDef } from './map';
import { entityLists } from './net/state';
import type { MapCollision } from './physics';
import type { Sim } from './sim';
import type { SimEvent, Unit } from './types';

/** Metres from the nearest of the team's starting places that count as being at the gate. */
export const GATE_RADIUS = 10;

/**
 * True if the hero stands near one of their team's starting places, or near where they come back from a defeat
 * (in Ember Run that can be a camp by the shrine).
 */
export const atGate = (map: MapDef, unit: Unit): boolean => {
  const near = (at: { x: number; z: number }): boolean => Math.hypot(at.x - unit.pos.x, at.z - unit.pos.z) <= GATE_RADIUS;
  return map.spawns.some((s) => (s.team === undefined || s.team === unit.team) && near(s.pos)) || (!!unit.hero && near(unit.hero.spawn.pos));
};

/**
 * Takes a hero out of the match for good, along with whatever it had made: its summons, its walls, and everything
 * else of its in the world's lists (`known` is the set `entityLists` keeps for that world). The rules have no way
 * to delete a hero, so it is lifted out of their list. False, with nothing done, for a hero that is already out.
 */
export const retireUnit = (sim: Sim, collision: MapCollision, unit: Unit, known: Set<string>): boolean => {
  if (unit.team === -1 && !sim.units.includes(unit)) return false;
  for (const other of [...sim.units]) if (other.summon?.owner === unit.id) sim.removeSummon(other, 'expired');
  for (const barrier of [...sim.barriers]) if (barrier.owner === unit.id) sim.removeBarrier(barrier, 'dropped');
  for (const { name, list } of entityLists(sim, known)) {
    if (name === 'units') continue;
    for (let i = list.length - 1; i >= 0; i--) {
      const thing = list[i] as { id: number; owner?: unknown; kind?: unknown };
      if (thing.owner !== unit.id) continue;
      list.splice(i, 1);
      if (name === 'zones') sim.events.push({ type: 'zoneEnd', zone: thing.id, kind: thing.kind } as SimEvent);
    }
  }
  unit.alive = false;
  unit.respawnTick = -1;
  unit.team = -1;
  unit.vel = { x: 0, y: 0, z: 0 };
  if (unit.hero) collision.removeMover(unit.hero.mover);
  const at = sim.units.indexOf(unit);
  if (at >= 0) (sim.units as Unit[]).splice(at, 1);
  for (let i = sim.units.length - 1; i >= 0; i--) if (sim.units[i]!.removed) (sim.units as Unit[]).splice(i, 1);
  return true;
};
