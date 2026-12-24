// What the player is told of the blows of a match as they land: their own hits and heals as marks and numbers, the
// blows they take as arcs that point where they came from, who fell to whom in the list of defeats, the account of
// what brought the player down, and an assist with the name of the foe who fell. The camera's jolts for the same
// blows are main.ts's (`jolt`); this is everything else the display, the dummies and the replays are told.

import * as THREE from 'three';
import { HERO_IDS, TICK_RATE, formsOf } from '../../sim/data';
import type { SimEvent } from '../../sim/types';
import { CHORUSES } from '../feel/feel';
import type { GuidedMatch } from '../guide/play';
import { type Blow, recapOf } from '../hud/cues';
import type { FeedHero, Hud } from '../hud/hud';
import type { ImpactHud } from '../hud/impact';
import type { DummyVisuals } from '../render/dummies';
import type { Effects } from '../render/fx';
import type { Replays } from '../replay/replays';
import type { Now } from './now';
import type { Seat } from './session';

/** The abilities whose blows are thrown from where they burst, not from whoever cast them. */
const BLASTS = new Set(['cinderBurst', 'cinderfall', 'sparkBurst', 'emberRain', 'scorchedExit', 'starfallRide']);

/** Ultimate ability names across all heroes, for killfeed highlighting. */
const ULT_ABILITIES: ReadonlySet<string> = new Set([
  ...HERO_IDS.flatMap((hero) => formsOf(hero, 'ult')),
  'thunderheadTotem',
]);

/** What the telling of blows needs of the game around it. */
export interface BlowsHost {
  readonly hud: Pick<Hud, 'fired' | 'hurt' | 'hit' | 'damageNumber' | 'immune' | 'healed' | 'healNumber' | 'shieldNumber' | 'kill' | 'feed' | 'setFallen' | 'fallenAccount' | 'ultReady' | 'notice' | 'assist'>;
  readonly impactHud: Pick<ImpactHud, 'mend' | 'tally'> & Partial<Pick<ImpactHud, 'eliminate' | 'shieldBreak'>>;
  readonly fx: Pick<Effects, 'strawBurst' | 'heroFall'>;
  readonly replays: Pick<Replays, 'fallen' | 'stop'>;
  readonly guided: Pick<GuidedMatch, 'hitFoe'>;
  /** The practice yard's dummies, when the sitting has them. */
  readonly dummies: Pick<DummyVisuals, 'onDamage' | 'onMend' | 'onDeath' | 'center' | 'onHeld' | 'onRespawn'> | null;
  /** True while the match is closing: the replay of a fall is left to play out. */
  readonly closing: boolean;
  /** The game's clock, in seconds. */
  readonly time: number;
  /** True if a unit is the player's hero, or something of theirs. */
  byMe(unit: number | null): boolean;
  /** Seconds until the player's fallen hero is back. */
  backIn(): number;
  /** The player's hero has been stood at its starting place again. */
  faceSpawn(): void;
  /** A blow landed, owed to the controller's rumble. */
  rumble(amount: number): void;
}

export class BlowsTold {
  /** Where the latest blast burst, for the blows thrown from it. */
  private readonly lastBlast = new THREE.Vector3();
  /** The blow that felled each hero, by the unit felled, for the painting in the list of defeats. */
  private readonly fellBy = new Map<number, string>();
  /** The blows foes landed on the player, for the account of what brought them down. Kept short. */
  private readonly blowsTaken: Blow[] = [];
  /** The foe most lately brought down, and the player's assists as last told, for the word of an assist. */
  private lastFoeDown = '';
  private assistsTold = 0;
  /** Until when "no one in your sights" is not said again. */
  private quietUntil = 0;
  private readonly v1 = new THREE.Vector3();

  constructor(
    private readonly now: Now,
    private readonly host: BlowsHost,
  ) {}

  /** A new sitting: nothing has fallen, and nothing is owed. */
  reset(): void {
    this.fellBy.clear();
    this.blowsTaken.length = 0;
    this.lastFoeDown = '';
    this.assistsTold = 0;
  }

  /**
   * An assist counted for the player: told under the crosshair with the name of the foe who fell. Online the count
   * can come a moment after the defeat, so this watches the count rather than the defeat. Called every frame.
   */
  watchAssists(): void {
    const { session } = this.now;
    if (session.me.assists > this.assistsTold && this.lastFoeDown) {
      this.host.impactHud.eliminate?.(this.lastFoeDown, { assist: true, credits: 150 });
    }
    this.assistsTold = session.me.assists;
  }

  /** One thing that happened in the rules. `mine` is true if it was done by the player's hero. */
  handle(ev: SimEvent, mine: boolean): void {
    const { sim, hero, session } = this.now;
    const { hud, impactHud, dummies, byMe } = this.host;
    const { v1, lastBlast } = this;
    switch (ev.type) {
      case 'fire':
        if (!mine) break;
        hud.fired();
        break;
      case 'impact':
        lastBlast.set(ev.pos.x, ev.pos.y, ev.pos.z);
        break;
      case 'damage': {
        const target = sim.unit(ev.target);
        const source = sim.unit(ev.source);
        const from = BLASTS.has(ev.ability) ? lastBlast : source ? v1.set(source.pos.x, source.pos.y, source.pos.z) : v1.set(hero.pos.x, hero.pos.y, hero.pos.z);
        dummies?.onDamage(ev.target, ev.amount, from.x, from.z);
        if (ev.killed) this.fellBy.set(ev.target, ev.ability);
        if (ev.target === hero.id) {
          // Where it came from, for the arc that points there while the player turns to face it.
          hud.hurt(source && source !== hero ? { x: source.pos.x, z: source.pos.z } : null, Math.min(1, ev.amount / 700));
          const by = session.creditTo(ev.source);
          if (by && by.team !== session.me.team && ev.amount > 0) {
            this.blowsTaken.push({ by: by.index, ability: ev.ability, amount: ev.amount, at: sim.tick / TICK_RATE });
            if (this.blowsTaken.length > 80) this.blowsTaken.shift();
          }
        } else if (byMe(ev.source)) {
          if (target?.hero && target.team !== hero.team && ev.amount > 0) this.host.guided.hitFoe();
          // Mostly soaked by a shield, the mark and the number are pale blue, as the sound of it is glassy.
          const warded = ev.amount > 0 && ev.absorbed / ev.amount > 0.6;
          const crit = ev.crit === true || ev.weakpoint === true || ev.amount >= 450;
          const shieldBreak = ev.absorbed > 0 && target !== undefined && target.shield <= 0;
          if (crit || shieldBreak) hud.hit(ev.killed, ev.amount, warded ? 'ward' : 'body', { crit, shieldBreak });
          else hud.hit(ev.killed, ev.amount, warded ? 'ward' : 'body');
          if (shieldBreak) impactHud.shieldBreak?.();
          // A tick in the hands for each blow landed, and a knock for one that fells.
          this.host.rumble(ev.killed ? 0.3 : 0.04);
          if (target) {
            const p = v1.set(target.pos.x, target.pos.y + target.height + 0.7, target.pos.z);
            if (ev.crit || ev.weakpoint) hud.damageNumber(ev.target, ev.amount, p, ev.killed, warded, { crit: ev.crit, weakpoint: ev.weakpoint });
            else hud.damageNumber(ev.target, ev.amount, p, ev.killed, warded);
          }
        }
        break;
      }
      case 'immune': {
        // The player's blow reached someone who cannot be hurt just then: told, so it is not taken for a miss.
        const target = sim.unit(ev.target);
        if (ev.target === hero.id || !byMe(ev.source)) break;
        hud.hit(false, 0, 'immune');
        if (target) hud.immune(ev.target, v1.set(target.pos.x, target.pos.y + target.height + 0.7, target.pos.z));
        break;
      }
      case 'barrierHit':
        // A blow of the player's stopped by a wall: a duller mark, so they know what they are striking.
        if (byMe(ev.source) && sim.barriers.find((b) => b.id === ev.barrier)?.team !== hero.team) {
          if (ev.broken) {
            hud.hit(false, ev.amount, 'wall', { shieldBreak: true });
            impactHud.shieldBreak?.();
          } else hud.hit(false, ev.amount, 'wall');
        }
        break;
      case 'heal': {
        // Health given back shows as a green number: beside the player's own health when it is theirs, and over
        // the head of anyone else they (or something of theirs, like a totem) have healed.
        const target = sim.unit(ev.target);
        if (target?.dummy) dummies?.onMend(ev.target);
        if (ev.target === hero.id) hud.healed(ev.amount);
        else if (byMe(ev.source) && target) {
          hud.healNumber(ev.target, ev.amount, v1.set(target.pos.x, target.pos.y + target.height + 0.7, target.pos.z));
          // Healing the player's own hands gave lands at the crosshair, as a hit does. A totem's pulses do not.
          if (ev.source === hero.id) impactHud.mend(ev.amount);
        }
        break;
      }
      case 'death':
        this.fell(ev);
        break;
      case 'frozen':
        dummies?.onHeld(ev.unit, ev.ability === 'frostRing');
        break;
      case 'respawn':
        dummies?.onRespawn(ev.unit);
        if (ev.unit === hero.id) {
          hud.setFallen(null);
          this.host.faceSpawn();
          // Back in play: the replay of the fall gives way at once.
          if (!this.host.closing) this.host.replays.stop();
        }
        break;
      case 'shield': {
        // A shield the player gave someone else rises over them as a pale blue number, as a heal rises green.
        const target = sim.unit(ev.target);
        if (ev.target !== hero.id && byMe(ev.source) && target) {
          hud.shieldNumber(ev.target, ev.amount, v1.set(target.pos.x, target.pos.y + target.height + 0.7, target.pos.z));
          if (target.dummy) dummies?.onMend(ev.target);
        }
        break;
      }
      case 'ultReady':
        if (mine) hud.ultReady();
        break;
      case 'meteorImpact':
      case 'burst': {
        // The player's chorus: how many friends it reached, under the crosshair.
        const friends = ev.type === 'burst' && mine && CHORUSES.has(ev.ability) ? ev.hits - 1 : 0;
        if (friends > 0) impactHud.tally(friends === 1 ? '1 ally healed' : `${friends} allies healed`);
        // The player's own Avalanche: how many it came down on.
        if (ev.type === 'burst' && mine && ev.ability === 'avalanche' && ev.hits > 0) impactHud.tally(`Avalanche stunned ${ev.hits} ${ev.hits === 1 ? 'foe' : 'foes'}`);
        if (heavy(ev)) lastBlast.set(ev.pos.x, ev.pos.y, ev.pos.z);
        break;
      }
      case 'strikeLand':
        lastBlast.set(ev.pos.x, ev.pos.y, ev.pos.z);
        break;
      case 'noTarget':
        if (mine && this.host.time > this.quietUntil) {
          this.quietUntil = this.host.time + 1.5;
          hud.notice('No one in your sights for that.', 1.4);
        }
        break;
      default:
        break;
    }
  }

  /** A unit fell: a dummy bursts into straw; a hero goes on the list of defeats, and if it is the player's, the account of it. */
  private fell(ev: Extract<SimEvent, { type: 'death' }>): void {
    const { sim, session } = this.now;
    const { hud, dummies, fx } = this.host;
    const unit = sim.unit(ev.unit);
    // Read below, then forgotten: the next time this hero falls it will be to some other blow.
    const felled = this.fellBy.get(ev.unit);
    this.fellBy.delete(ev.unit);
    const fallen = session.seatOf(ev.unit);
    const team = session.me.team;
    const named = (seat: Seat): FeedHero => ({ name: seat.name, hero: seat.hero, body: seat.body, friend: seat.team === team, card: seat.card ?? null });
    const ult = felled !== undefined && ULT_ABILITIES.has(felled);
    if (unit?.dummy) {
      dummies?.onDeath(ev.unit);
      const at = dummies?.center(ev.unit);
      if (at) fx.strawBurst(at);
      if (!unit.dummy.friendly) {
        const label = unit.dummy.tough ? 'Armoured dummy' : 'Training dummy';
        hud.kill(label, true);
        const by = session.creditTo(ev.killer);
        const killer = by ? named(by) : null;
        if (ult) hud.feed(killer, { name: label, friend: false }, felled ?? null, by === session.me, { ult: true });
        else hud.feed(killer, { name: label, friend: false }, felled ?? null, by === session.me);
      }
    } else if (fallen) {
      const by = session.creditTo(ev.killer);
      // Every fallen hero gives off a breath of light (kitFx); one the player put down themselves goes out in embers too.
      if (by === session.me && fallen !== session.me) fx.heroFall(ev.pos);
      if (fallen.team !== team) this.lastFoeDown = fallen.name;
      if (ult) hud.feed(by && by !== fallen ? named(by) : null, named(fallen), felled ?? null, by === session.me || fallen === session.me, { ult: true });
      else hud.feed(by && by !== fallen ? named(by) : null, named(fallen), felled ?? null, by === session.me || fallen === session.me);
      if (by === session.me && fallen !== session.me) {
        hud.kill(fallen.name);
        this.host.impactHud.eliminate?.(fallen.name, { ult, credits: 300 });
      }
      if (fallen === session.me) {
        hud.setFallen(this.host.backIn());
        const harm = recapOf(this.blowsTaken, sim.tick / TICK_RATE).flatMap((r) => {
          const seat = session.seats.find((x) => x.index === r.by);
          return seat ? [{ who: named(seat), total: r.total, ability: r.ability }] : [];
        });
        this.blowsTaken.length = 0;
        hud.fallenAccount(by && by !== fallen ? named(by) : null, felled ?? null, harm);
        this.host.replays.fallen(ev, felled ?? null);
      }
    }
  }
}

/** A blow heavy enough to shake the ground: the great meteor, an Avalanche, the Ossuary Giant, a Vaulting Rush. */
export const heavy = (ev: Extract<SimEvent, { type: 'meteorImpact' | 'burst' }>): boolean =>
  ev.type === 'meteorImpact' || ev.ability === 'avalanche' || ev.ability === 'ossuaryGiant' || ev.ability === 'vaultingRush';
