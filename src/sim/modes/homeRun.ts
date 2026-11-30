// The run out of base: a hero who has just come back moves fast until they are near the fight.
//
// It does the job a mount does in other games, with nothing to draw and nothing to learn. The speed is an
// ordinary haste, so it does not stack with a hero's own; it ends the moment an enemy is near, the hero
// hurts someone or is hurt, or they reach what is being fought over.

import { TICK_RATE } from '../data';
import type { Sim } from '../sim';
import type { SimEvent, Unit } from '../types';
import type { V3 } from '../vec';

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
      if (u?.hero && u.alive) sim.addEffect(u, 'haste', u, ABILITY, HOME_RUN.seconds, HOME_RUN.speed);
    } else if (ev.type === 'damage') {
      for (const id of [ev.source, ev.target]) {
        const u = sim.unit(id);
        if (u?.hero) end(sim, u);
      }
    }
  }
  if (sim.tick % 6 !== 0) return;
  for (const u of sim.units) {
    if (!u.hero || !u.alive || !running(u)) continue;
    const arrived = objective !== null && Math.hypot(u.pos.x - objective.x, u.pos.z - objective.z) < HOME_RUN.objectiveNear;
    if (arrived || enemyNear(sim, u)) end(sim, u);
  }
};

/** Starts everyone's run at once, as at the start of a match. */
export const startHomeRun = (sim: Sim): void => {
  for (const u of sim.units) if (u.hero && u.alive) sim.addEffect(u, 'haste', u, ABILITY, HOME_RUN.seconds, HOME_RUN.speed);
};

export const running = (u: Unit): boolean => u.effects.some((e) => e.ability === ABILITY && e.kind === 'haste');

const end = (sim: Sim, u: Unit): void => {
  if (running(u)) sim.removeEffects(u, ABILITY, 'haste');
};

const enemyNear = (sim: Sim, u: Unit): boolean => {
  for (const o of sim.units) {
    if (!o.hero || !o.alive || o.team === u.team) continue;
    if (Math.hypot(o.pos.x - u.pos.x, o.pos.y - u.pos.y, o.pos.z - u.pos.z) < HOME_RUN.enemyNear) return true;
  }
  return false;
};

export const HOME_RUN_TICKS = HOME_RUN.seconds * TICK_RATE;
