// What a bot makes of an objective mode: where it ought to be this moment.
//
// A bot fights as it always has. All a mode adds is a place to be while it does: in the shrine's ring,
// at the cart, across the cart's road, at one of the signal fires. The fighting, the aiming and the
// abilities are none of this file's business (see `brain.ts`).

import { HERO_DATA, type HeroId, TICK_RATE } from '../data';
import type { ObjectiveDef } from '../map';
import { EMBER_RUN, type ObjectiveView, Road, homeFires } from '../modes';
import type { Unit } from '../types';
import type { V3 } from '../vec';

export interface BotGoal {
  /** The middle of where to be. */
  pos: V3;
  /** How far from it still counts as being there. */
  radius: number;
  /** How near the middle nobody can stand, because something solid is there: the cart. */
  clear?: number;
  /** Someone of the other side is there too, whether or not they can be seen: the cart is held up, or being pushed. */
  contested?: boolean;
  /** True while the match is in overtime: every second on the objective counts. */
  overtime?: boolean;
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
/** Stronghold: how far outside the ring a hero may be and still be taken for one holding it, who stays to the end. */
const NEXT_SLACK = 2;

const FLANK_CHANCE: Record<string, number> = { prowler: 0.6, striker: 0.3, mender: 0.12, bulwark: 0.1 };

const roleOf = (unit: Unit): string => HERO_DATA[unit.hero?.heroId as HeroId]?.role ?? 'striker';

/**
 * Signal Fires: which order a team's heroes keep the fire they were sent to. The sturdy and the healers stay
 * where they are; when a team has to send someone elsewhere it sends its prowlers first.
 */
const STAYS: Record<string, number> = { bulwark: 0, mender: 1, striker: 2, prowler: 3 };
/** A fire with an enemy at it is watched over for this long after they have gone, so that nobody runs back and forth. */
const ALARM_SECONDS = 4;
/**
 * A raid on the other team's own fire is seen through for at least this long once it sets out: the run there,
 * putting the fire out and lighting it again, two together. Turning back half way wins nothing.
 */
const RAID_SECONDS = 14;
/** And for this much longer each moment the raiders are in its ring and the fire is still going their way. */
const RAID_GOING_SECONDS = 4;
/** How many go on a raid while the middle is still fought over. One alone is caught before the fire turns. */
const RAIDERS = 2;

/**
 * Sends each hero of both teams to one of the signal fires. Each team keeps one at its own fire while the
 * other team is at it or it is not theirs, and takes the middle with the rest. Once the middle is theirs and
 * safe, about half go on to the fire by the other team's gate. While the middle is still fought over, two go
 * round to it together when the team has more heroes standing than the other, and a raid that has set out is
 * seen through. A hero keeps their fire for as long as it still wants them, so the plan only changes as the
 * fires do.
 */
const firePlanner = (view: ObjectiveView, def: ObjectiveDef, units: () => readonly Unit[], tick?: () => number): ((unit: Unit) => number) => {
  const homes = homeFires(def);
  const sent = new Map<number, number>();
  /**
   * A clock that runs down, as the match clock does: the match's own, or where the match's tick is known, the
   * tick turned about, which goes on running down in overtime after the match clock has stopped at nought.
   */
  const now = (): number => (tick ? -tick() : view.matchClock);
  /** By team and fire: the clock until which the fire counts as under attack. */
  const alarm = [def.holds.map(() => Infinity), def.holds.map(() => Infinity)];
  /** By team: the clock until which a raid on the other team's fire is seen through. */
  const raidUntil = [Infinity, Infinity];
  let planned = Number.NaN;

  const plan = (team: 0 | 1): void => {
    const fires = view.fires!;
    const clock = now();
    const enemy = 1 - team;
    const home = homes[team], away = homes[enemy]!, mid = 0;
    const ours = (i: number): boolean => fires[i]!.owner === team;
    for (let i = 0; i < fires.length; i++) {
      const f = fires[i]!;
      if (f.inside[enemy]! > 0 || (ours(i) && f.progress < 1)) alarm[team]![i] = clock - ALARM_SECONDS * TICK_RATE;
    }
    const pressed = (i: number): boolean => clock > alarm[team]![i]!;
    const standing = units().filter((u) => u.hero !== undefined && u.alive && !u.removed);
    const heroes = standing
      .filter((u) => u.team === team)
      .sort((a, b) => (STAYS[roleOf(a)] ?? 2) - (STAYS[roleOf(b)] ?? 2) || a.id - b.id);
    /** How many more of this team are standing than of the other. */
    const lead = heroes.length - standing.filter((u) => u.team === enemy).length;
    const target = fires[away]!;
    // Raiders in the ring, and the fire going their way: going out, or lit by them, a little more each moment.
    const going = target.inside[team]! > 0 && (target.owner === enemy ? target.progress < 1 : target.owner === -1 && target.leader === team && target.progress > 0);
    if (going) raidUntil[team] = Math.min(raidUntil[team]!, clock - RAID_GOING_SECONDS * TICK_RATE);
    const raiding = (): boolean => clock > raidUntil[team]!;

    const want = fires.map(() => 0);
    let left = heroes.length;
    if (!ours(home) || pressed(home)) {
      want[home] = Math.min(left, Math.max(1, fires[home]!.inside[enemy]!));
      left -= want[home]!;
    }
    // Two set out, or carry on, while at least one stays at the middle.
    const pair = left > RAIDERS ? RAIDERS : 0;
    if (ours(mid) && !pressed(mid)) want[away] = Math.ceil(left / 2);
    else if (ours(mid) && lead > 0) want[away] = pair;
    else if (raiding() && lead >= 0) want[away] = pair;
    if (want[away]! >= RAIDERS && target.owner !== team && !raiding()) raidUntil[team] = clock - RAID_SECONDS * TICK_RATE;
    want[mid] = left - want[away]!;

    const count = fires.map(() => 0);
    const loose: Unit[] = [];
    for (const u of heroes) {
      const was = sent.get(u.id);
      if (was !== undefined && count[was]! < want[was]!) count[was]!++;
      else loose.push(u);
    }
    for (const u of loose) {
      let best = mid, short = 0, near = Infinity;
      for (let i = 0; i < fires.length; i++) {
        const gap = want[i]! - count[i]!;
        const d = Math.hypot(fires[i]!.pos.x - u.pos.x, fires[i]!.pos.z - u.pos.z);
        if (gap > short || (gap === short && gap > 0 && d < near)) {
          best = i;
          short = gap;
          near = d;
        }
      }
      count[best]!++;
      sent.set(u.id, best);
    }
  };

  return (unit) => {
    if (now() !== planned) {
      planned = now();
      plan(0);
      plan(1);
    }
    return sent.get(unit.id) ?? 0;
  };
};

/**
 * The bots' reading of a mode as it is being played. `view` is the mode's own, and is read afresh each time.
 * `units` are everyone in the match, for a mode in which a team shares itself out between several places, and
 * `tick` the match's tick, by which such a team keeps time once the match clock has run out.
 */
export const botObjective = (view: ObjectiveView, def: ObjectiveDef, units: () => readonly Unit[] = () => [], tick?: () => number): BotObjective => {
  const roads = [new Road(def.tracks[0]), new Road(def.tracks[1])] as const;
  const fireOf = view.fires ? firePlanner(view, def, units, tick) : null;
  return {
    flanks: def.flanks ?? [[], []],
    // A hero sent to guard their own fire goes straight there.
    flankChance: (unit) => (fireOf && fireOf(unit) === homeFires(def)[unit.team as 0 | 1] ? 0 : (FLANK_CHANCE[roleOf(unit)] ?? 0.2)),
    goal(unit) {
      if (view.winner !== null) return null;
      const overtime = view.overtime;
      if (fireOf && view.fires) {
        const fire = view.fires[fireOf(unit)]!;
        return { pos: fire.pos, radius: Math.max(1.5, fire.radius - 1.2), contested: fire.contested, overtime };
      }
      const cart = view.cart;
      if (cart && view.phase === 'march') {
        const role = roleOf(unit);
        if (unit.team === cart.team) {
          // Pushing. A prowler ranges ahead to clear the road, so long as somebody else is at the cart.
          if (role === 'prowler' && cart.pushers > 0 && cart.along + AHEAD < cart.length) {
            return { pos: roads[cart.team as 0 | 1].at(cart.along + AHEAD).pos, radius: 5, overtime };
          }
          return { pos: cart.pos, radius: AT_CART, clear: CART_CLEAR, contested: cart.blocked, overtime };
        }
        // Stopping it. The sturdy and the strikers stand in its way; the rest hold the road just behind
        // them, unless nobody is stopping the cart, when everyone must.
        if (role === 'bulwark' || role === 'striker' || !cart.blocked) return { pos: cart.pos, radius: AT_CART, clear: CART_CLEAR, contested: cart.pushers > 0, overtime };
        return { pos: roads[cart.team as 0 | 1].at(cart.along + AHEAD).pos, radius: 5, overtime };
      }
      const ring = view.ring;
      if (!ring) return null;
      // Stronghold, in the ring's last seconds: a hero not already in it makes for where it goes next, to be there first.
      const next = view.next;
      if (next && view.phase === 'hold' && !overtime && Math.hypot(unit.pos.x - ring.pos.x, unit.pos.z - ring.pos.z) > ring.radius + NEXT_SLACK) {
        return { pos: next.pos, radius: Math.max(1.5, next.radius - 1.2), overtime };
      }
      return { pos: ring.pos, radius: Math.max(1.5, ring.radius - 1.2), overtime };
    },
  };
};
