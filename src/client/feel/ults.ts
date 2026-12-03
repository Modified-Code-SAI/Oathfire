// What the player's own alternate ultimates did, told under the crosshair once each is done: how many a Riftcleave
// stunned, how many a Hundred Knives or a Dirge of Dusk struck, how many times an Ember Rain struck, how much life a
// Pale Acre drained, and how much a Bonetide's thralls dealt before the last of them fell.
//
// It reads only what the rules tell everyone, so it is the same online and off.

import { CLERIC, NECROMANCER, PYROMANCER, ROGUE, WARRIOR } from '../../sim/data';
import type { SimEvent } from '../../sim/types';

const foes = (n: number): string => `${n} ${n === 1 ? 'foe' : 'foes'}`;
const times = (n: number): string => (n === 1 ? 'once' : `${n} times`);
const amount = (n: number): string => Math.round(n).toLocaleString('en-US');

/** The ultimates told by how many their one blow struck, and the words for each. */
const STRUCK: Record<string, (hits: number) => string> = {
  hundredKnives: (hits) => `${ROGUE.hundredKnives.name} struck ${foes(hits)}`,
  dirgeOfDusk: (hits) => `${CLERIC.dirgeOfDusk.name} struck ${foes(hits)}`,
};

export class UltTally {
  /** The player's Riftcleaves on their way, by strike. */
  private readonly rifts = new Set<number>();
  /** The player's Ember Rain: its circle, still marked or not, the coals still falling, and how many each struck. */
  private rain: { zone: number; open: boolean; falling: Set<number>; hits: number } | null = null;
  /** The player's Pale Acre and the life it has drained. */
  private acre: { zone: number; drained: number } | null = null;
  /** The player's Bonetide: the thralls still up, and what they have dealt. */
  private tide: { thralls: Set<number>; dealt: number } | null = null;

  /** Hears one thing that happened in the rules. Returns the words to tell, once one of the player's is done. */
  handle(ev: SimEvent, me: number): string | null {
    switch (ev.type) {
      case 'strikeCall':
        if (ev.unit !== me) break;
        if (ev.kind === 'riftcleave') this.rifts.add(ev.strike);
        else if (ev.kind === 'ember' && this.rain) this.rain.falling.add(ev.strike);
        break;
      case 'strikeLand':
        if (ev.kind === 'riftcleave' && this.rifts.delete(ev.strike)) {
          return ev.hits > 0 ? `${WARRIOR.riftcleave.name} stunned ${foes(ev.hits)}` : null;
        }
        if (ev.kind === 'ember' && this.rain?.falling.delete(ev.strike)) {
          this.rain.hits += ev.hits;
          return this.rained();
        }
        break;
      case 'burst': {
        const words = ev.unit === me ? STRUCK[ev.ability] : undefined;
        return words && ev.hits > 0 ? words(ev.hits) : null;
      }
      case 'zone':
        if (ev.owner !== me) break;
        if (ev.kind === 'emberRain') this.rain = { zone: ev.zone, open: true, falling: new Set(), hits: 0 };
        else if (ev.kind === 'paleAcre') this.acre = { zone: ev.zone, drained: 0 };
        break;
      case 'zoneEnd':
        if (this.rain?.zone === ev.zone) {
          // The last coals are still coming down when the circle goes: it is told once they have landed.
          this.rain.open = false;
          return this.rained();
        }
        if (this.acre?.zone === ev.zone) {
          const drained = this.acre.drained;
          this.acre = null;
          return drained >= 1 ? `${NECROMANCER.paleAcre.name} drained ${amount(drained)} health` : null;
        }
        break;
      case 'damage':
        if (ev.source !== me) break;
        if (ev.ability === 'paleAcre' && this.acre) this.acre.drained += ev.amount;
        else if (ev.ability === 'bonetide' && this.tide) this.tide.dealt += ev.amount;
        break;
      case 'summon':
        if (ev.kind !== 'tideThrall' || ev.owner !== me) break;
        this.tide ??= { thralls: new Set(), dealt: 0 };
        this.tide.thralls.add(ev.unit);
        break;
      case 'summonEnd': {
        if (!this.tide?.thralls.delete(ev.unit) || this.tide.thralls.size > 0) break;
        const dealt = this.tide.dealt;
        this.tide = null;
        return dealt >= 1 ? `${NECROMANCER.bonetide.name} dealt ${amount(dealt)} damage` : null;
      }
      default:
        break;
    }
    return null;
  }

  /** The Ember Rain's words, once its circle has gone and the last of its coals has landed. */
  private rained(): string | null {
    const rain = this.rain;
    if (!rain || rain.open || rain.falling.size > 0) return null;
    this.rain = null;
    return rain.hits > 0 ? `${PYROMANCER.emberRain.name} struck ${times(rain.hits)}` : null;
  }

  clear(): void {
    this.rifts.clear();
    this.rain = this.acre = this.tide = null;
  }
}
