// How many times the player's own Thunderhead struck, told to them when it is done.
//
// It reads only what the rules tell everyone (the storm totem coming down, each bolt from it, its end), so it is
// the same online and off.

import { SHAMAN } from '../../sim/data';
import type { SimEvent } from '../../sim/types';

export class StormTally {
  /** The player's own storm totems still standing, and how many bolts each has thrown. */
  private readonly storms = new Map<number, number>();

  /** Hears one thing that happened in the rules. Returns how many times a storm of the player's struck, as it ends. */
  handle(ev: SimEvent, me: number): number | null {
    switch (ev.type) {
      case 'summon':
        if (ev.kind === 'thunderheadTotem' && ev.owner === me) this.storms.set(ev.unit, 0);
        break;
      case 'arc': {
        const struck = ev.ability === 'thunderhead' ? this.storms.get(ev.unit) : undefined;
        if (struck !== undefined) this.storms.set(ev.unit, struck + 1);
        break;
      }
      case 'summonEnd': {
        const struck = this.storms.get(ev.unit);
        if (struck === undefined) break;
        this.storms.delete(ev.unit);
        return struck > 0 ? struck : null;
      }
      default:
        break;
    }
    return null;
  }

  clear(): void {
    this.storms.clear();
  }
}

/** The words for it, as shown under the crosshair. */
export const stormWords = (struck: number): string => `${SHAMAN.thunderhead.name} struck ${struck === 1 ? 'once' : `${struck} times`}`;
