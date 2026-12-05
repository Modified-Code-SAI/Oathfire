// The practice yard's controls: what the player can change about the yard to practise as they like. Abilities
// with no cooldowns, the ultimate always ready, the target dummies walking side to side, and a sparring partner:
// a hero of the other side, played by a bot, who comes at the player and fights back. The controls are kept with
// the settings, so the yard is as the player left it next time; a hero's trial plays without them.
//
// Nothing here draws anything. Session (match/session.ts) holds the controls of the yard it plays and calls on
// what is here; the panel in the pause (panel.ts) changes them.

import type { BotObjective } from '../../../server/bots/objective';
import type { DummySpawn, Piece } from '../../sim/map';
import { HERO_IDS, type HeroId } from '../../sim/data';
import type { Sim } from '../../sim/sim';
import type { HeroState, Unit } from '../../sim/types';
import { type V3, v3 } from '../../sim/vec';
import { seenSight } from '../intro/sight';

export interface YardRules {
  /** Every ability ready again the moment it is used. */
  noCooldowns: boolean;
  /** The ultimate full again whenever it is not running. */
  ultReady: boolean;
  /** The target dummies that stand still walk side to side instead. */
  strafe: boolean;
  /** A hero of the other side, played by a bot, who fights the player; null for none. */
  partner: HeroId | null;
}

export const NO_YARD_RULES: YardRules = { noCooldowns: false, ultReady: false, strafe: false, partner: null };

/** The controls as kept, made whole and sound whatever was kept. */
export const cleanYard = (raw: unknown): YardRules => {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    noCooldowns: r.noCooldowns === true,
    ultReady: r.ultReady === true,
    strafe: r.strafe === true,
    partner: typeof r.partner === 'string' && (HERO_IDS as readonly string[]).includes(r.partner) ? (r.partner as HeroId) : null,
  };
};

/** True if any control is changed from the yard as it comes. */
export const anyYardRule = (r: YardRules): boolean => r.noCooldowns || r.ultReady || r.strafe || r.partner !== null;

/**
 * The player's hero as the controls have them after a tick: every ability ready again, each with all its uses in
 * hand, and the ultimate full whenever it is not running.
 */
export const keepReady = (h: HeroState, r: YardRules): void => {
  if (r.noCooldowns) {
    for (const slot of ['alt', 'q', 'f'] as const) {
      h.cooldown[slot] = 0;
      h.charges[slot] = h.chargesMax[slot];
      h.recharge[slot] = 0;
    }
  }
  if (r.ultReady && !h.ultLocked) h.ult = 100;
};

/** Where the sparring partner starts and comes back: the far end of the yard, looking back down it at the player. */
export const PARTNER_SPOT = { pos: v3(0, 0, -24), yaw: Math.PI } as const;

/**
 * What the sparring partner's bot is after: the player. Where it can see them it fights as in a match; where it
 * cannot, it goes to where they are, rather than roaming the yard as a bot with nobody in sight does.
 */
export const huntFor = (sim: Sim, quarry: () => Unit): BotObjective => ({
  goal: (u) => {
    const q = quarry();
    if (!q.alive || sim.canSee(sim.eye(u), q)) return null;
    return { pos: { ...q.pos }, radius: 5 };
  },
  flanks: [[], []],
  flankChance: () => 0,
});

/** How the dummies walk: how far either side of where they stand, and how fast. */
export const STRAFE = { reach: 2.4, speed: 3.2 } as const;

/**
 * The way a standing dummy walks side to side, across the way it faces, as far as the ground it stands on goes
 * and nothing stands in its way: on a dais or a platform it keeps to the top. Null for a dummy that has a rail of
 * its own, is a friend, or has no room to move.
 */
export const strafeFor = (spawn: DummySpawn, pieces: readonly Piece[]): { from: V3; to: V3; speed: number } | null => {
  if (spawn.rail || spawn.friendly) return null;
  const sight = seenSight(pieces);
  const at = spawn.pos;
  // The dummy faces along its yaw (0 looks north, -z); its sides are across that.
  const side = { x: Math.cos(spawn.yaw), z: -Math.sin(spawn.yaw) };
  /** How far the dummy can go toward one side: the ground under it at its own height, and nothing in the way. */
  const room = (sign: number): number => {
    const dir = v3(side.x * sign, 0, side.z * sign);
    let far: number = STRAFE.reach;
    // Nothing at knee, waist or head height, with room for the dummy's own width.
    for (const up of [0.4, 1.0, 1.7]) {
      const hit = sight(v3(at.x, at.y + up, at.z), dir, far + 0.6);
      if (hit !== null) far = Math.min(far, hit - 0.6);
    }
    // Ground under every step of the way, no lower nor higher than where it stands.
    for (let d = 0.25; d <= far + 1e-6; d += 0.25) {
      const p = v3(at.x + dir.x * (d + 0.45), at.y + 0.5, at.z + dir.z * (d + 0.45));
      const down = sight(p, v3(0, -1, 0), 1.0);
      if (down === null || Math.abs(down - 0.5) > 0.06) return Math.max(0, d - 0.25);
    }
    return Math.max(0, far);
  };
  const left = room(-1), right = room(1);
  if (left + right < 1.2) return null;
  return {
    from: v3(at.x - side.x * left, at.y, at.z - side.z * left),
    to: v3(at.x + side.x * right, at.y, at.z + side.z * right),
    speed: STRAFE.speed,
  };
};

/** How far along its way `strafeFor` gives a dummy stands where it stood, so it sets off from there. */
export const startAlong = (way: { from: V3; to: V3 }, at: V3): number => {
  const dx = way.to.x - way.from.x, dz = way.to.z - way.from.z;
  const len2 = dx * dx + dz * dz;
  return len2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((at.x - way.from.x) * dx + (at.z - way.from.z) * dz) / len2));
};
