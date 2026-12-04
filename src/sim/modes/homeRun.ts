// The run out of base: a hero who has just come back moves fast until they are near the fight.
//
// It does the job a mount does in other games, with nothing to draw and nothing to learn. The speed is an
// ordinary haste, so it does not stack with a hero's own; it ends the moment an enemy is near, the hero
// hurts someone or is hurt, or they reach what is being fought over.

import { TICK_RATE } from '../data';
import type { Sim } from '../sim';
import type { SimEvent, Unit } from '../types';
import { type V3, v3 } from '../vec';

export const HOME_RUN = {
  /** How many times a hero's own speed. */
  speed: 2,
  /** The longest it lasts, in seconds. */
  seconds: 14,
  /** It ends with an enemy hero this near, or the objective this near, in metres. */
  enemyNear: 22,
  objectiveNear: 14,
} as const;

const ABILITY = 'homeRun';

/** Gives the run to every hero who came back this tick, and takes it from those who have arrived. `events` are the tick's own. */
export const stepHomeRun = (sim: Sim, events: readonly SimEvent[], objective: V3 | null): void => {
  for (const ev of events) {
    if (ev.type === 'respawn') {
      const u = sim.unit(ev.unit);
      if (u) giveHomeRun(sim, u);
    } else if (ev.type === 'damage') {
      for (const id of [ev.source, ev.target]) {
        const u = sim.unit(id);
        if (u?.hero) end(sim, u);
      }
    }
  }
  for (const u of sim.units) arriveHome(sim, u, objective);
};

/** Gives hero `u`, who has just come back, the run out of base. */
export const giveHomeRun = (sim: Sim, u: Unit): void => {
  if (u.hero && u.alive) sim.addEffect(u, 'haste', u, ABILITY, HOME_RUN.seconds, HOME_RUN.speed);
};

/**
 * Ends hero `u`'s run if, on this tick, they have reached the objective or an enemy is near. A player's own game
 * calls this for their hero on the same ticks as the server, so that the run ends there the moment it ends on
 * the server; heard of a round trip later, it pulled the hero back most of a metre.
 */
export const arriveHome = (sim: Sim, u: Unit, objective: V3 | null): void => {
  if (sim.tick % 6 !== 0 || !u.hero || !u.alive || !running(u)) return;
  const arrived = objective !== null && Math.hypot(u.pos.x - objective.x, u.pos.z - objective.z) < HOME_RUN.objectiveNear;
  if (arrived || enemyNear(sim, u)) end(sim, u);
};

/** Starts everyone's run at once, as at the start of a match. */
export const startHomeRun = (sim: Sim): void => {
  for (const u of sim.units) if (u.hero && u.alive) sim.addEffect(u, 'haste', u, ABILITY, HOME_RUN.seconds, HOME_RUN.speed);
};

export const running = (u: Unit): boolean => u.effects.some((e) => e.ability === ABILITY && e.kind === 'haste');

const end = (sim: Sim, u: Unit): void => {
  if (running(u)) sim.removeEffects(u, ABILITY, 'haste');
};

const seen = v3();

/** True with an enemy hero near `u`, where `u`'s player sees them: their own game has only that picture to go by. */
const enemyNear = (sim: Sim, u: Unit): boolean => {
  for (const o of sim.units) {
    if (!o.hero || !o.alive || o.team === u.team || !sim.seenBy(u, o, seen)) continue;
    if (Math.hypot(seen.x - u.pos.x, seen.y - u.pos.y, seen.z - u.pos.z) < HOME_RUN.enemyNear) return true;
  }
  return false;
};

export const HOME_RUN_TICKS = HOME_RUN.seconds * TICK_RATE;
