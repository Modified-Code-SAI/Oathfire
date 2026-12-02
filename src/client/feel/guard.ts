// What the player's own walls of light, shields and dome kept off them and their friends, told to them when each is
// done: how much harm a wall or shield held back, and how many blows the dome turned aside.
//
// It reads only what the rules tell everyone (a wall going up, a blow on it, its end; a dome, the blows it turned
// aside, its end), so it is the same online and off.

import { TEMPLAR, WARRIOR } from '../../sim/data';
import type { SimEvent } from '../../sim/types';

/** The walls whose holding is counted, the templar's walls of light and the warrior's shields, by their names. */
const HELD_WALLS: Readonly<Record<string, string>> = {
  lightwall: TEMPLAR.lightwall.name,
  rollingDawn: TEMPLAR.rollingDawn.name,
  curtainOfDay: TEMPLAR.curtainOfDay.name,
  towerShield: WARRIOR.raiseShield.name,
  plantedShield: WARRIOR.plantedShield.name,
};
/**
 * A shield held up is raised and lowered all through a fight, so it only tells what it held back when that was worth
 * hearing: a good share of what it can take, or everything, broken.
 */
const HELD_ENOUGH: Readonly<Record<string, number>> = { towerShield: 1000 };

/** What a wall or a dome kept off, when it is done. */
export type Held = { kind: 'wall'; wall: string; amount: number } | { kind: 'dome'; hits: number };

export class Bulwark {
  /** The player's own walls still standing, and how much harm each has held back. */
  private readonly walls = new Map<number, { wall: string; held: number }>();
  /** The player's own domes still up, and how many blows each has turned aside. */
  private readonly domes = new Map<number, number>();

  /**
   * Hears one thing that happened in the rules. `sheltered(target)` says whether a unit cannot be hurt because
   * the player's own dome keeps it. Returns what a wall or dome kept off, the moment it is done.
   */
  handle(ev: SimEvent, me: number, sheltered: (target: number) => boolean): Held | null {
    switch (ev.type) {
      case 'barrier':
        if (ev.owner === me && HELD_WALLS[ev.kind]) this.walls.set(ev.barrier, { wall: ev.kind, held: 0 });
        break;
      case 'barrierHit': {
        const wall = this.walls.get(ev.barrier);
        if (wall) wall.held += ev.amount;
        break;
      }
      case 'barrierEnd': {
        const wall = this.walls.get(ev.barrier);
        if (!wall) break;
        this.walls.delete(ev.barrier);
        const enough = ev.reason === 'broken' ? 1 : (HELD_ENOUGH[wall.wall] ?? 1);
        return wall.held >= enough ? { kind: 'wall', wall: wall.wall, amount: wall.held } : null;
      }
      case 'zone':
        if (ev.owner === me && ev.kind === 'aegis') this.domes.set(ev.zone, 0);
        break;
      case 'immune': {
        // One dome is up at a time; a blow turned aside is counted to the newest.
        if (this.domes.size === 0 || !sheltered(ev.target)) break;
        const newest = [...this.domes.keys()].pop()!;
        this.domes.set(newest, this.domes.get(newest)! + 1);
        break;
      }
      case 'zoneEnd': {
        const hits = this.domes.get(ev.zone);
        if (hits === undefined) break;
        this.domes.delete(ev.zone);
        return hits > 0 ? { kind: 'dome', hits } : null;
      }
      default:
        break;
    }
    return null;
  }

  clear(): void {
    this.walls.clear();
    this.domes.clear();
  }
}

/** The words for what was kept off, as shown under the crosshair. */
export const heldWords = (held: Held): string =>
  held.kind === 'wall'
    ? `${HELD_WALLS[held.wall]} blocked ${held.amount.toLocaleString('en-US')} damage`
    : `${TEMPLAR.aegis.name} turned aside ${held.hits} ${held.hits === 1 ? 'hit' : 'hits'}`;
