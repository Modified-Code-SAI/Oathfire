// What the player's own alternate ultimates did, told under the crosshair once each is done: how many a Riftcleave
// stunned, how many a Hundred Knives or a Dirge of Dusk struck, how many times an Ember Rain struck, how much life a
// Pale Acre drained, and how much a Bonetide's thralls dealt before the last of them fell. And the ones that guard and
// heal: how many allies an Unbroken steadied or a Moonless Hour hid, what the crowned templar dealt under Suncrowned, and
// how much an Anoint or a Deepwell Totem mended before it was done. And three of the F button's other forms: how many
// a Vaulting Rush came down among, a Gilded Wake sped on, or a Scorched Exit's fire caught. And four of the Q button's:
// how many a Frost Ring or a Thrown Ring froze, an Arresting Light held, and how often a Shudderstone Totem struck;
// how many the Snaring Roots held; what the necromancer's raised dead dealt before the last of them fell; what the rogue
// dealt with her blood up, and what Slip Away mended. And right mouse's: how many a Bristle threw back and a Sudden Rain
// healed, what a Kept Flame mended, and how much harder a Brittle Hex made its foe's blows land.
//
// It reads only what the rules tell everyone, so it is the same online and off.

import { CLERIC, DRUID, NECROMANCER, PYROMANCER, ROGUE, SHAMAN, TEMPLAR, WARRIOR } from '../../sim/data';
import type { SimEvent } from '../../sim/types';

const foes = (n: number): string => `${n} ${n === 1 ? 'foe' : 'foes'}`;
const allies = (n: number): string => `${n} ${n === 1 ? 'ally' : 'allies'}`;
const times = (n: number): string => (n === 1 ? 'once' : `${n} times`);
const amount = (n: number): string => Math.round(n).toLocaleString('en-US');

/** The necromancer's raised dead, by the kind raised, and the name they are told by. */
const RAISED: Record<string, string> = {
  thrall: NECROMANCER.raiseThralls.name,
  rusher: NECROMANCER.charnelRush.name,
  boneThane: NECROMANCER.boneThane.name,
};
/** The kind of raised dead each blow of theirs is counted as coming from. */
const RAISED_BY_BLOW: Record<string, string> = { thrall: 'thrall', charnelRush: 'rusher', boneThane: 'boneThane' };

/** The ultimates told by how many their one blow struck, and the words for each. */
const STRUCK: Record<string, (hits: number) => string> = {
  hundredKnives: (hits) => `${ROGUE.hundredKnives.name} struck ${foes(hits)}`,
  dirgeOfDusk: (hits) => `${CLERIC.dirgeOfDusk.name} struck ${foes(hits)}`,
  unbroken: (hits) => `${WARRIOR.unbroken.name} steadied ${allies(hits)}`,
  moonlessHour: (hits) => `${ROGUE.moonlessHour.name} hid ${allies(hits)}`,
  vaultingRush: (hits) => `${WARRIOR.vaultingRush.name} slowed ${foes(hits)}`,
  gildedWake: (hits) => `${TEMPLAR.gildedWake.name} sped on ${allies(hits)}`,
  bristle: (hits) => `${DRUID.bristle.name} threw back ${foes(hits)}`,
};
/** Sudden Rain falls on him too: it is told by the allies it reached besides him. */
const RAIN = (hits: number): string | null => (hits > 1 ? `${SHAMAN.suddenRain.name} healed ${allies(hits - 1)}` : null);

export class UltTally {
  /** The player's Riftcleaves on their way, by strike. */
  private readonly rifts = new Set<number>();
  /** The player's Scorched Exits still to burst, by strike. */
  private readonly exits = new Set<number>();
  /** The player's Ember Rain: its circle, still marked or not, the coals still falling, and how many each struck. */
  private rain: { zone: number; open: boolean; falling: Set<number>; hits: number } | null = null;
  /** The player's Pale Acre and the life it has drained. */
  private acre: { zone: number; drained: number } | null = null;
  /** The player's Bonetide: the thralls still up, and what they have dealt. */
  private tide: { thralls: Set<number>; dealt: number } | null = null;
  /** What the player has dealt while crowned by their own Suncrowned. */
  private crown: { dealt: number } | null = null;
  /** The friend (or the player herself) under the player's Anoint, and what it has mended. */
  private anointed: { unit: number; mended: number } | null = null;
  /** The player's Deepwell Totem, and what it has mended. */
  private well: { unit: number; mended: number } | null = null;
  /**
   * The player's Thrown Rings thrown and not yet gone off. Counted rather than matched by shot, since online the shot
   * the player's game throws ahead and the one the server lands are not the same.
   */
  private rings = 0;
  /** The player's Arresting Lights on their way, by strike. */
  private readonly arrests = new Set<number>();
  /** The player's Shudderstone Totem, and how many times it has struck. */
  private stone: { unit: number; hits: number } | null = null;
  /** The player's Snaring Roots on their way, by strike. */
  private readonly roots = new Set<number>();
  /** The necromancer's raised dead still up, of each kind, and what they have dealt. */
  private readonly dead = new Map<string, { units: Set<number>; dealt: number }>();
  /** What the rogue has dealt with her blood up. */
  private blood: { dealt: number } | null = null;
  /** What the rogue's Slip Away has mended. */
  private slip: { mended: number } | null = null;
  /** The friend under the cleric's Kept Flame, and what it has mended. */
  private kept: { unit: number; mended: number } | null = null;
  /** The foe under the necromancer's Brittle Hex, and what the blows on them have dealt while it lasted. */
  private hex: { unit: number; dealt: number } | null = null;

  /** Hears one thing that happened in the rules. Returns the words to tell, once one of the player's is done. */
  handle(ev: SimEvent, me: number): string | null {
    switch (ev.type) {
      case 'strikeCall':
        if (ev.unit !== me) break;
        if (ev.kind === 'riftcleave') this.rifts.add(ev.strike);
        else if (ev.kind === 'scorchedExit') this.exits.add(ev.strike);
        else if (ev.kind === 'arrestingLight') this.arrests.add(ev.strike);
        else if (ev.kind === 'snaringRoots') this.roots.add(ev.strike);
        else if (ev.kind === 'ember' && this.rain) this.rain.falling.add(ev.strike);
        break;
      case 'strikeLand':
        if (ev.kind === 'riftcleave' && this.rifts.delete(ev.strike)) {
          return ev.hits > 0 ? `${WARRIOR.riftcleave.name} stunned ${foes(ev.hits)}` : null;
        }
        if (ev.kind === 'scorchedExit' && this.exits.delete(ev.strike)) {
          return ev.hits > 0 ? `${PYROMANCER.scorchedExit.name} burned ${foes(ev.hits)}` : null;
        }
        if (ev.kind === 'snaringRoots' && this.roots.delete(ev.strike)) {
          return ev.hits > 0 ? `${DRUID.snaringRoots.name} held ${foes(ev.hits)}` : null;
        }
        if (ev.kind === 'arrestingLight' && this.arrests.delete(ev.strike)) {
          return ev.hits > 0 ? `${CLERIC.arrestingLight.name} held ${foes(ev.hits)}` : null;
        }
        if (ev.kind === 'ember' && this.rain?.falling.delete(ev.strike)) {
          this.rain.hits += ev.hits;
          return this.rained();
        }
        break;
      case 'burst': {
        if (ev.ability === 'suddenRain') return ev.unit === me ? RAIN(ev.hits) : null;
        if (ev.ability === 'shudderstoneTotem' && this.stone?.unit === ev.unit) {
          this.stone.hits += ev.hits;
          break;
        }
        const words = ev.unit === me ? STRUCK[ev.ability] : undefined;
        return words && ev.hits > 0 ? words(ev.hits) : null;
      }
      case 'fire':
        if (ev.unit === me && ev.ability === 'thrownRing') this.rings++;
        break;
      case 'frostRing': {
        if (ev.unit !== me) break;
        // A ring of hers going off while one she threw is still out is that one, not one at her feet.
        const ring = this.rings > 0 ? PYROMANCER.thrownRing : PYROMANCER.frostRing;
        this.rings = Math.max(0, this.rings - 1);
        return ev.hits > 0 ? `${ring.name} froze ${foes(ev.hits)}` : null;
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
      case 'damage': {
        // Every blow on the hexed foe lands harder, the player's or a friend's.
        if (this.hex?.unit === ev.target) this.hex.dealt += ev.amount;
        if (ev.source !== me) break;
        if (ev.ability === 'paleAcre' && this.acre) this.acre.drained += ev.amount;
        else if (ev.ability === 'bonetide' && this.tide) this.tide.dealt += ev.amount;
        if (this.crown) this.crown.dealt += ev.amount;
        if (this.blood) this.blood.dealt += ev.amount;
        const raised = RAISED_BY_BLOW[ev.ability];
        const group = raised ? this.dead.get(raised) : undefined;
        if (group) group.dealt += ev.amount;
        break;
      }
      case 'heal':
        if (ev.source !== me) break;
        if (ev.ability === 'anoint' && this.anointed?.unit === ev.target) this.anointed.mended += ev.amount;
        else if (ev.ability === 'deepwellTotem' && this.well) this.well.mended += ev.amount;
        else if (ev.ability === 'slipAway' && this.slip && ev.target === me) this.slip.mended += ev.amount;
        else if (ev.ability === 'keptFlame' && this.kept?.unit === ev.target) this.kept.mended += ev.amount;
        break;
      case 'cast':
        if (ev.unit !== me) break;
        if (ev.ability === 'suncrowned') this.crown = { dealt: 0 };
        else if (ev.ability === 'anoint' && ev.target !== null) this.anointed = { unit: ev.target, mended: 0 };
        else if (ev.ability === 'bloodUp') this.blood = { dealt: 0 };
        else if (ev.ability === 'slipAway') this.slip = { mended: 0 };
        else if (ev.ability === 'keptFlame' && ev.target !== null) this.kept = { unit: ev.target, mended: 0 };
        else if (ev.ability === 'brittleHex' && ev.target !== null) this.hex = { unit: ev.target, dealt: 0 };
        break;
      case 'effectEnd':
        if (ev.unit === me && ev.kind === 'steady' && ev.ability === 'suncrowned' && this.crown) {
          const dealt = this.crown.dealt;
          this.crown = null;
          return dealt >= 1 ? `${TEMPLAR.suncrowned.name} dealt ${amount(dealt)} damage` : null;
        }
        if (ev.unit === me && ev.kind === 'haste' && ev.ability === 'bloodUp' && this.blood) {
          const dealt = this.blood.dealt;
          this.blood = null;
          return dealt >= 1 ? `${ROGUE.bloodUp.name} dealt ${amount(dealt)} damage` : null;
        }
        if (ev.unit === me && ev.kind === 'hot' && ev.ability === 'slipAway' && this.slip) {
          const mended = this.slip.mended;
          this.slip = null;
          return mended >= 1 ? `${ROGUE.slipAway.name} mended ${amount(mended)} health` : null;
        }
        if (ev.kind === 'hot' && ev.ability === 'keptFlame' && this.kept?.unit === ev.unit) {
          const mended = this.kept.mended;
          this.kept = null;
          return mended >= 1 ? `${CLERIC.keptFlame.name} mended ${amount(mended)} health` : null;
        }
        if (ev.kind === 'brittle' && ev.ability === 'brittleHex' && this.hex?.unit === ev.unit) {
          // What the hex added: the share of each blow that was the hex's.
          const extra = this.hex.dealt * (1 - 1 / NECROMANCER.brittleHex.damageTaken);
          this.hex = null;
          return extra >= 1 ? `${NECROMANCER.brittleHex.name} added ${amount(extra)} damage` : null;
        }
        if (ev.kind === 'hot' && ev.ability === 'anoint' && this.anointed?.unit === ev.unit) {
          const mended = this.anointed.mended;
          this.anointed = null;
          return mended >= 1 ? `${CLERIC.anoint.name} mended ${amount(mended)} health` : null;
        }
        break;
      case 'summon':
        if (ev.owner !== me) break;
        if (ev.kind === 'deepwellTotem') this.well = { unit: ev.unit, mended: 0 };
        if (ev.kind === 'shudderstoneTotem') this.stone = { unit: ev.unit, hits: 0 };
        if (ev.kind in RAISED) {
          let group = this.dead.get(ev.kind);
          if (!group) this.dead.set(ev.kind, (group = { units: new Set(), dealt: 0 }));
          group.units.add(ev.unit);
        }
        if (ev.kind !== 'tideThrall') break;
        this.tide ??= { thralls: new Set(), dealt: 0 };
        this.tide.thralls.add(ev.unit);
        break;
      case 'summonEnd': {
        if (this.stone?.unit === ev.unit) {
          const hits = this.stone.hits;
          this.stone = null;
          return hits > 0 ? `${SHAMAN.shudderstoneTotem.name} struck ${times(hits)}` : null;
        }
        const group = this.dead.get(ev.kind);
        if (group?.units.delete(ev.unit)) {
          if (group.units.size > 0) break;
          this.dead.delete(ev.kind);
          return group.dealt >= 1 ? `${RAISED[ev.kind]} dealt ${amount(group.dealt)} damage` : null;
        }
        if (this.well?.unit === ev.unit) {
          const mended = this.well.mended;
          this.well = null;
          return mended >= 1 ? `${SHAMAN.deepwellTotem.name} mended ${amount(mended)} health` : null;
        }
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
    this.exits.clear();
    this.arrests.clear();
    this.roots.clear();
    this.dead.clear();
    this.rings = 0;
    this.blood = this.slip = null;
    this.kept = this.hex = null;
    this.rain = this.acre = this.tide = this.crown = this.anointed = this.well = this.stone = null;
  }
}
