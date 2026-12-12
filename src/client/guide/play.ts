// The guided first match as it is played: a match against easy bots with a list of things to try, offered on the
// Play page to someone new. The game tells this what the player did, tick by tick and blow by blow; each frame it
// shows that to the guide (guide.ts), which ticks off what it finished, and to the card on screen (card.ts).

import { type AbilitySlot, abilityText } from '../../sim/data';
import { EMBER_RUN, running as homeRunning } from '../../sim/modes';
import { BTN, type InputCmd } from '../../sim/types';
import type { GameAudio } from '../audio/audio';
import { standsAt } from '../match/objectiveTold';
import type { Now } from '../match/now';
import type { Sitting } from '../match/session';
import type { Menu } from '../menu/menu';
import type { Settings } from '../settings';
import type { GuideCard } from './card';
import {
  Guide,
  type GuideNames,
  type GuideSight,
  type GuideSlot,
  cameraTipText,
  guideState,
  keepGuideState,
  shouldShowCameraTip,
  ultReadyText,
} from './guide';

/** What the guided match needs of the game around it. */
export interface GuidedHost {
  readonly menu: Pick<Menu, 'offerGuide' | 'setGuideOn'>;
  readonly card: Pick<GuideCard, 'start' | 'stop' | 'ticked' | 'say' | 'fit' | 'update'> & Partial<Pick<GuideCard, 'tip'>>;
  readonly audio: Pick<GameAudio, 'play'> & { uiSound?(kind: 'unlock'): void };
  readonly settings: Pick<Settings, 'keys' | 'hudWidth' | 'hudSize'>;
  /** The size of the picture, for the card to keep clear of the display. */
  readonly gfx: { readonly width: number; readonly height: number };
  /** Starts a fresh match for the guide, as the menu has it chosen, and begins play. */
  playFresh(): void;
}

const SLOTS = ['alt', 'q', 'f'] as const;

export class GuidedMatch {
  /** The guide in the match under way, or null. */
  private guide: Guide | null = null;
  /** True from a press of the guided match's button until play starts, when the guide is put up. */
  private armed = false;
  /** The guide put away when the player changed hero mid-match, whose ticks carry over to the next. */
  private before: Guide | null = null;
  /** What the player did since the guide last looked. */
  private readonly sight: GuideSight & { used: Set<GuideSlot> } = { moved: 0, jumped: false, hasty: false, hit: false, used: new Set(), inRing: false, atCart: false };
  /** The player's cooldowns, charges and ultimate as last seen, to see a button used by its going down. */
  private readonly seen = { cooldown: { alt: 0, q: 0, f: 0 }, charges: { alt: 0, q: 0, f: 0 }, ult: 0 };

  constructor(
    private readonly now: Now,
    private readonly host: GuidedHost,
  ) {
    this.offer();
  }

  /** The guide in the match under way, or null. */
  get current(): Guide | null {
    return this.guide;
  }

  /** The Play page offers the guided match: with a banner to someone new, and as a small link after. */
  private offer(): void {
    this.host.menu.offerGuide(guideState() === 'new' ? 'banner' : 'link');
  }

  private names(): GuideNames {
    const { heroId, heroState } = this.now;
    const name = (slot: AbilitySlot): string => abilityText(heroId, slot, heroState.build).name;
    return { primary: name('primary'), alt: name('alt'), q: name('q'), f: name('f'), ult: name('ult') };
  }

  /** The player's buttons as they stand, to tell one used by the change from this. */
  private look(): void {
    const { heroState } = this.now;
    for (const slot of SLOTS) {
      this.seen.cooldown[slot] = heroState.cooldown[slot];
      this.seen.charges[slot] = heroState.charges[slot];
    }
    this.seen.ult = heroState.ult;
  }

  private forget(): void {
    this.sight.moved = 0;
    this.sight.jumped = this.sight.hit = false;
    this.sight.used.clear();
  }

  /** Puts the guide up for the match under way and the hero the player has in it. */
  private start(): void {
    const { host } = this;
    this.armed = false;
    this.guide = new Guide(this.now.session.config.game ?? 'skirmish', this.names(), host.settings.keys);
    if (this.before) this.guide.carry(this.before);
    this.before = null;
    this.forget();
    this.look();
    host.card.start(this.guide.goals);
    host.card.tip?.(shouldShowCameraTip(this.guide.goals) ? cameraTipText(host.settings.keys) : null);
    host.menu.setGuideOn(true);
  }

  /** Puts the guide away, and keeps in this browser that it was seen through or turned down. */
  private end(kept: 'done' | 'skipped'): void {
    this.guide = null;
    this.armed = false;
    this.before = null;
    this.host.card.stop();
    this.host.menu.setGuideOn(false);
    keepGuideState(kept);
    this.offer();
  }

  /** The menu's buttons for the guided match: play it, turn the offer down, or put away the one under way. */
  asked(what: 'play' | 'skip' | 'hide'): void {
    if (what === 'play') {
      this.armed = true;
      this.before = null;
      this.host.playFresh();
    } else if (what === 'skip') {
      keepGuideState('skipped');
      this.offer();
    } else this.end('skipped');
  }

  /** A new sitting is taken up. A guided match given up for another hero, or another match against bots, takes its guide along. */
  sittingChanges(next: Sitting): void {
    if (this.guide) {
      this.before = this.guide;
      this.armed = true;
      this.guide = null;
      this.host.card.stop();
      this.host.menu.setGuideOn(false);
    }
    if (next.config.mode !== 'skirmish') this.armed = false;
  }

  /** Play begins or goes on: a guide asked for is put up. */
  playBegins(): void {
    if (this.armed) this.start();
  }

  /** The player's hero was changed mid-match. The goals name the hero's own buttons, so the guide is made again for the new one, keeping what was done. */
  heroChanged(): void {
    if (!this.guide) return;
    this.before = this.guide;
    this.start();
  }

  /** The player left the match. A guided match left part way is kept as seen through once most of it is done, and as turned down before. */
  left(): void {
    if (!this.guide && !this.armed) return;
    this.end(this.guide && this.guide.goals.filter((g) => g.done).length * 2 >= this.guide.goals.length ? 'done' : 'skipped');
  }

  /** The match was played to its end. */
  matchOver(): void {
    if (this.guide) this.end('done');
  }

  /**
   * Each tick of the rules played here: how far the player walked, and whether they jumped. `carried` is true for
   * a tick in which the hero was put somewhere else (a blink, a return to the gate), which is no walking.
   */
  stepped(cmd: InputCmd, groundedBefore: boolean, carried: boolean): void {
    const { hero } = this.now;
    if (!this.guide || !hero.alive) return;
    if (hero.grounded && !carried) this.sight.moved += Math.hypot(hero.pos.x - hero.prevPos.x, hero.pos.z - hero.prevPos.z);
    if ((cmd.buttons & BTN.JUMP) !== 0 && groundedBefore && !hero.grounded) this.sight.jumped = true;
  }

  /** The player used the ability on a button. */
  used(slot: GuideSlot): void {
    this.sight.used.add(slot);
  }

  /** The player's blow landed on an enemy hero. */
  hitFoe(): void {
    this.sight.hit = true;
  }

  /** Each frame: shows the guide what the player did, and ticks off what that finished. */
  watch(dt: number): void {
    if (!this.guide) return;
    const { host, sight, seen } = this;
    const { running, hero, heroState, session } = this.now;
    if (running && hero.alive) {
      sight.hasty = homeRunning(hero);
      for (const slot of SLOTS) {
        // A button pressed shows as its cooldown starting, or one of its charges spent.
        if (heroState.cooldown[slot] > seen.cooldown[slot] + 2 || heroState.charges[slot] < seen.charges[slot]) sight.used.add(slot);
      }
      if (seen.ult >= 99.5 && heroState.ult < seen.ult - 1) sight.used.add('ult');
      const objective = session.objective;
      sight.inRing = objective?.ring ? standsAt(hero, objective.ring.pos, objective.ring.radius) : (objective?.fires ?? []).some((f) => standsAt(hero, f.pos, f.radius));
      const cart = objective?.cart;
      sight.atCart = cart ? cart.team === session.me.team && standsAt(hero, cart.pos, EMBER_RUN.cartReach) : false;
    } else sight.hasty = false;
    this.look();
    if (running) {
      const ticked = this.guide.see(sight);
      if (ticked.length > 0) {
        host.card.ticked(ticked);
        host.audio.play(this.guide.finished ? 'ui.done' : 'ui.tick');
        if (this.guide.finished) host.audio.uiSound?.('unlock');
      }
      // Show the gentle Over-the-Shoulder camera toggle tip once basic combat steps are cleared.
      host.card.tip?.(shouldShowCameraTip(this.guide.goals) ? cameraTipText(host.settings.keys) : null);
      // The first time the ultimate is full, the card says so, in fire.
      const ultGoal = this.guide.goals.find((g) => g.id === 'ult');
      if (ultGoal && !ultGoal.done) host.card.say('ult', hero.alive && heroState.ult >= 100 ? ultReadyText(this.names(), host.settings.keys) : null);
    }
    this.forget();
    host.card.fit(host.gfx.width, host.gfx.height, host.settings.hudWidth, host.settings.hudSize);
    if (host.card.update(dt)) {
      this.guide = null;
      host.menu.setGuideOn(false);
      keepGuideState('done');
      this.offer();
    }
  }
}
