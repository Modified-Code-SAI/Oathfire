// What a bot makes of an objective mode: where it ought to be this moment.
//
// A bot fights as it always has. All a mode adds is a place to be while it does: in the shrine's ring,
// at the cart, across the cart's road. The fighting, the aiming and the abilities are none of this
// file's business (see `brain.ts`).

import { HERO_DATA, type HeroId } from '../../src/sim/data';
import type { ObjectiveDef } from '../../src/sim/map';
import { EMBER_RUN, type ObjectiveView, Road } from '../../src/sim/modes';
import type { Unit } from '../../src/sim/types';
import type { V3 } from '../../src/sim/vec';

export interface BotGoal {
  /** The middle of where to be. */
  pos: V3;
  /** How far from it still counts as being there. */
  radius: number;
  /** How near the middle nobody can stand, because something solid is there: the cart. */
  clear?: number;
  /** Someone of the other side is there too, whether or not they can be seen: the cart is held up, or being pushed. */
  contested?: boolean;
}

export interface BotObjective {
  /** Where this hero ought to be, or null when there is nowhere in particular. */
  goal(unit: Unit): BotGoal | null;
  /** Ways round: spots on each team's own half that a hero may pass through rather than take the main road. */
  flanks: [V3[], V3[]];
  /** How likely a hero is to take a way round when they set out, 0 to 1. */
  flankChance(unit: Unit): number;
}

/** A hero has to be this much inside the cart's reach to be told they are at it, so nobody hovers on the edge. */
const AT_CART = EMBER_RUN.cartReach - 1.3;
/** The cart is solid. A place beside it is at least this far from its middle: half its length, a body, and a little room. */
const CART_CLEAR = 2;
/** How far down the road from the cart the defenders who hang back stand. */
const AHEAD = 9;

const FLANK_CHANCE: Record<string, number> = { prowler: 0.6, striker: 0.3, mender: 0.12, bulwark: 0.1 };

const roleOf = (unit: Unit): string => HERO_DATA[unit.hero?.heroId as HeroId]?.role ?? 'striker';

/** The bots' reading of a mode as it is being played. `view` is the mode's own, and is read afresh each time. */
export const botObjective = (view: ObjectiveView, def: ObjectiveDef): BotObjective => {
  const roads = [new Road(def.tracks[0]), new Road(def.tracks[1])] as const;
  return {
    flanks: def.flanks ?? [[], []],
    flankChance: (unit) => FLANK_CHANCE[roleOf(unit)] ?? 0.2,
    goal(unit) {
      if (view.winner !== null) return null;
      const cart = view.cart;
      if (cart && view.phase === 'march') {
        const role = roleOf(unit);
        if (unit.team === cart.team) {
          // Pushing. A prowler ranges ahead to clear the road, so long as somebody else is at the cart.
          if (role === 'prowler' && cart.pushers > 0 && cart.along + AHEAD < cart.length) {
            return { pos: roads[cart.team as 0 | 1].at(cart.along + AHEAD).pos, radius: 5 };
          }
          return { pos: cart.pos, radius: AT_CART, clear: CART_CLEAR, contested: cart.blocked };
        }
        // Stopping it. The sturdy and the strikers stand in its way; the rest hold the road just behind
        // them, unless nobody is stopping the cart, when everyone must.
        if (role === 'bulwark' || role === 'striker' || !cart.blocked) return { pos: cart.pos, radius: AT_CART, clear: CART_CLEAR, contested: cart.pushers > 0 };
        return { pos: roads[cart.team as 0 | 1].at(cart.along + AHEAD).pos, radius: 5 };
      }
      const ring = view.ring;
      return ring ? { pos: ring.pos, radius: Math.max(1.5, ring.radius - 1.2) } : null;
    },
  };
};
