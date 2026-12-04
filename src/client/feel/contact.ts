// The player's own blows at arm's length, told when they land on screen.
//
// The rules count a swing's hits the moment it starts, but the weapon or claw on screen takes a few hundredths of a
// second to reach its target (`blowOf(ability).at`). Told at once, the foe flashed and flinched, the hit was heard
// and the hit mark shown before the blow arrived. So the news of the player's own landed blow (the harm done, its
// mark, the shields it struck, a foe it struck down) is held back until the moment of contact, when the arms stop
// on it and the eye takes the blow. The swing itself is told at once, and so is everything else.
//
// Picture and sound only: the rules have already counted the hit, and nothing here changes it.

import type { SimEvent } from '../../sim/types';
import { blowOf } from './feel';

/** News held back until the blow that made it lands on screen. */
interface Held {
  ev: SimEvent;
  /** Seconds until it is told. */
  in: number;
  /** How long the struck foe is held still by the blow, when it is a blow on one; else 0. */
  hold: number;
}

/** A foe struck by one of the player's blows, to be held still with the arms. */
export interface Stopped {
  unit: number;
  seconds: number;
}

export class Contact {
  private held: Held[] = [];
  /** Foes struck by the blows told in the last `sort`, each to be held still for as long as the arms are. */
  readonly stopped: Stopped[] = [];

  /**
   * Takes the news just come in, holds back what the player's own blows did until each lands on screen, and
   * gives back what is to be told now, in the order it happened: first what came in before, now due, then the
   * rest of what has just come in.
   */
  sort(events: readonly SimEvent[], me: number, dt: number): SimEvent[] {
    this.stopped.length = 0;
    const now: SimEvent[] = [];
    // What was held back and is now due.
    for (const h of this.held) h.in -= dt;
    const due = this.held.filter((h) => h.in <= 0);
    if (due.length > 0) {
      this.held = this.held.filter((h) => h.in > 0);
      for (const h of due) this.tell(h, now);
    }
    // The player's swings that struck something, by ability. A swing is told after the harm it did.
    const swung = new Set<string>();
    for (const ev of events) if (ev.type === 'melee' && ev.unit === me && ev.hits > 0) swung.add(ev.ability);
    if (swung.size === 0) {
      now.push(...events);
      return now;
    }
    const felled = new Set<number>();
    for (const ev of events) {
      const ability = 'ability' in ev ? ev.ability : '';
      const blow = swung.has(ability) ? blowOf(ability) : null;
      let wait = false;
      if (blow) {
        switch (ev.type) {
          case 'damage':
            wait = ev.source === me;
            if (wait && ev.killed) felled.add(ev.target);
            break;
          case 'barrierHit':
          case 'immune':
          case 'heal':
          case 'effect':
            wait = ev.source === me;
            break;
          default:
            break;
        }
      }
      if (blow && wait) {
        const hold = ev.type === 'damage' && !ev.killed && ev.amount > 0 ? blow.hold : 0;
        this.held.push({ ev, in: blow.at, hold });
      } else if (ev.type === 'death' && ev.killer === me && felled.has(ev.unit)) {
        // A foe struck down by the blow falls when it lands. It comes after the blow, so it waits as long.
        const at = this.held.find((h) => h.ev.type === 'damage' && h.ev.target === ev.unit)?.in ?? 0;
        this.held.push({ ev, in: at, hold: 0 });
      } else {
        now.push(ev);
      }
    }
    return now;
  }

  /** Everything still held back, told at once: for a match or a frame of play that is over. */
  flush(): SimEvent[] {
    const all = this.held.map((h) => h.ev);
    this.held = [];
    this.stopped.length = 0;
    return all;
  }

  private tell(h: Held, now: SimEvent[]): void {
    now.push(h.ev);
    if (h.hold > 0 && h.ev.type === 'damage') this.stopped.push({ unit: h.ev.target, seconds: h.hold });
  }
}
