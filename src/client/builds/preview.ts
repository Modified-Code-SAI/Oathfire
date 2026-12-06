// The clip beside a hero's abilities on the Heroes page: a few seconds of the ability being used in the
// practice yard, seen through the hero's own eyes, playing over and over without sound. It shows the ability
// under the pointer, or the last one pointed at, and the first (left mouse) until then.
//
// Each clip is `assets/clips/<form>.webm`, named as the book of numbers names the form. Every form of every
// button has one; a form added later needs its file and its name in CLIPPED, and until then shows its painted
// picture and a line saying it can be tried in the practice yard. `tools/clips/` films and cuts them.
//
// Two players take turns: the next clip loads behind the one showing, and takes its place only once it plays,
// so moving down the list never flashes an empty frame.

import './preview.css';
import { type AbilitySlot, type HeroId, formText } from '../../sim/data';

/** Every form that has a clip: all three forms of each hero's five buttons, a line to a button. */
export const CLIPPED: ReadonlySet<string> = new Set([
  // warrior
  'hurledAxe', 'returningAxe', 'twinHatchets',
  'raiseShield', 'plantedShield', 'ironhide',
  'rallyingRoar', 'dreadRoar', 'marchingRoar',
  'bullRush', 'breakthrough', 'vaultingRush',
  'avalanche', 'riftcleave', 'unbroken',
  // templar
  'sunhammer', 'noonstar', 'tollingMace',
  'lightwall', 'daymantle', 'rollingDawn',
  'sunward', 'pilgrimsHalo', 'scouringLight',
  'radiantRebuff', 'steadfastLight', 'gildedWake',
  'aegis', 'suncrowned', 'curtainOfDay',
  // pyromancer
  'cinderBolt', 'sparkFan', 'lingeringCinder',
  'kilnbreath', 'flameLance', 'ricochetLance',
  'frostRing', 'thrownRing', 'rimewall',
  'emberstep', 'scorchedExit', 'doubleStep',
  'cinderfall', 'emberRain', 'starfallRide',
  // necromancer
  'marrowLance', 'knucklebones', 'corpseCandle',
  'witheringGrasp', 'ribcage', 'brittleHex',
  'raiseThralls', 'charnelRush', 'boneThane',
  'gravewalk', 'barrowSleep', 'coldPassage',
  'ossuaryGiant', 'bonetide', 'paleAcre',
  // rogue
  'throwingKnives', 'knifework', 'barbedKnives',
  'venomFan', 'hemlockFlask', 'strewnCaltrops',
  'nightshroud', 'slipAway', 'bloodUp',
  'duskstep', 'runThrough', 'partingGift',
  'killingMark', 'hundredKnives', 'moonlessHour',
  // druid
  'thornVolley', 'whipvine', 'longthorn',
  'brambleHide', 'bristle', 'rootfast',
  'snaringRoots', 'briarPatch', 'reelingVine',
  'direCat', 'stalkingCat', 'boundingCat',
  'elderbear', 'denkeeper', 'redmaw',
  // cleric
  'rebuke', 'reproach', 'tithingLight',
  'mendingLight', 'passingGrace', 'keptFlame',
  'vigil', 'carriedVigil', 'arrestingLight',
  'shieldingVow', 'wingedVow', 'loneWing',
  'chorusOfDawn', 'dirgeOfDusk', 'anoint',
  // shaman
  'skyfork', 'stormleash', 'boltFromTheBlue',
  'wellspringTotem', 'suddenRain', 'twinSprings',
  'graniteTotem', 'mireTotem', 'shudderstoneTotem',
  'galeleap', 'squall', 'cloudstride',
  'thunderhead', 'walkingStorm', 'deepwellTotem',
]);

/** Where a form's clip is, or null if it has none. */
export const clipOf = (form: string): string | null => (CLIPPED.has(form) ? `${import.meta.env.BASE_URL}assets/clips/${form}.webm` : null);

/** The words under the clip: the key, then the ability's name. */
export const clipCaption = (hero: HeroId, form: string, key: string): string => `<span class="k">${key}</span><b>${formText(hero, form).name}</b>`;

/** Seconds the pointer must rest on a row before its clip starts loading, so sweeping past rows loads nothing. */
const SETTLE = 0.09;

export interface PreviewHost {
  /** The painted picture of a form. */
  picture(form: string): string;
  /** How the key for a button is written, as markup. */
  key(slot: AbilitySlot): string;
}

export class AbilityPreview {
  readonly el: HTMLElement;
  private readonly players: [HTMLVideoElement, HTMLVideoElement];
  private readonly still: HTMLImageElement;
  private readonly caption: HTMLElement;
  /** Which player is in front. */
  private front = 0;
  /** The clip asked for last, even if it has not started playing. */
  private wanted = '';
  private shown = { hero: '' as HeroId | '', slot: '' as AbilitySlot | '', form: '' };
  private active = false;
  private settle: ReturnType<typeof setTimeout> | undefined;
  /** People who ask for less motion get the clip paused, with the controls to play it. */
  private readonly calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private readonly host: PreviewHost) {
    this.el = document.createElement('figure');
    this.el.className = 'h-clip none';
    this.el.innerHTML =
      '<div class="hc-frame"><video muted loop playsinline disablepictureinpicture preload="none"></video><video muted loop playsinline disablepictureinpicture preload="none"></video>' +
      '<img class="hc-still" alt="" draggable="false"><p class="hc-none"></p></div><figcaption></figcaption>';
    const [a, b] = this.el.querySelectorAll('video');
    this.players = [a!, b!];
    for (const player of this.players) {
      player.muted = true;
      if (this.calm) player.controls = true;
      player.addEventListener('playing', () => this.arrived(player));
      // A clip that cannot be had (offline, say) leaves the picture showing.
      player.addEventListener('error', () => {
        if (player.dataset.src === this.wanted) this.showStill();
      });
    }
    this.still = this.el.querySelector('.hc-still')!;
    this.caption = this.el.querySelector('figcaption')!;
  }

  /** Shows the clip of one of a hero's abilities, in the form it is carried or pointed at. */
  show(hero: HeroId, slot: AbilitySlot, form: string): void {
    const same = this.shown.hero === hero && this.shown.slot === slot && this.shown.form === form;
    this.shown = { hero, slot, form };
    this.caption.innerHTML = clipCaption(hero, form, this.host.key(slot));
    if (same) return;
    clearTimeout(this.settle);
    const src = clipOf(form);
    this.el.dataset.form = form;
    // The painted picture stands in until the clip plays, and for good if there is none.
    this.still.src = this.host.picture(form);
    this.el.querySelector('.hc-none')!.textContent = src ? '' : `No clip of ${formText(hero, form).name} yet. Try it in the practice yard.`;
    if (!src) {
      this.wanted = '';
      this.showStill();
      return;
    }
    this.wanted = src;
    this.settle = setTimeout(() => this.load(src), SETTLE * 1000);
  }

  /** Whether the clip can be seen: it plays only while the Heroes page is up. */
  setActive(active: boolean): void {
    if (active === this.active) return;
    this.active = active;
    const player = this.players[this.front]!;
    if (!active) for (const p of this.players) p.pause();
    else if (player.dataset.src === this.wanted && !this.calm) void player.play().catch(() => {});
    else if (this.wanted) this.load(this.wanted);
  }

  /** The keys' names have changed: the caption says them again. */
  refresh(): void {
    const { hero, slot, form } = this.shown;
    if (hero && slot) this.caption.innerHTML = clipCaption(hero, form, this.host.key(slot));
  }

  private load(src: string): void {
    const front = this.players[this.front]!;
    if (front.dataset.src === src) {
      if (this.active && !this.calm) void front.play().catch(() => {});
      this.arrived(front);
      return;
    }
    const back = this.players[1 - this.front]!;
    if (back.dataset.src !== src) {
      back.dataset.src = src;
      back.src = src;
      back.preload = 'auto';
    }
    back.currentTime = 0;
    if (this.calm) {
      // Nothing plays by itself: the first frame is shown as soon as it is there.
      back.addEventListener('loadeddata', () => this.arrived(back), { once: true });
      back.load();
    } else if (this.active) void back.play().catch(() => {});
  }

  /** A player has started the clip: it comes to the front if it is still the one wanted. */
  private arrived(player: HTMLVideoElement): void {
    if (player.dataset.src !== this.wanted) {
      player.pause();
      return;
    }
    const at = this.players.indexOf(player);
    if (at !== this.front) {
      this.players[this.front]!.pause();
      this.front = at;
    }
    for (const [i, p] of this.players.entries()) p.classList.toggle('on', i === this.front);
    this.el.classList.remove('none');
  }

  private showStill(): void {
    for (const p of this.players) {
      p.pause();
      p.classList.remove('on');
    }
    this.el.classList.add('none');
  }
}
