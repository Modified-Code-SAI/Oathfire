// The on-screen display during play: crosshair, hit confirms, health, the five abilities,
// damage numbers, target health bars, the score and the scoreboard. The menu is in ../menu.

import './hud.css';
import * as THREE from 'three';
import { ABILITY_SLOTS, type Body, type Build, HERO_DATA, type HeroId, ROLE_NAMES, type Role, STANDARD_BUILD, abilityText, heroName, given } from '../../sim/data';
import type { Mode, Settings } from '../settings';
import { type Action, firstKey, keysHtml } from '../keys';
import { CROSS_MARKS, addCrossBloom, crossLineScale, crossRadius, stepCrossBloom } from './crosshair';
import { TALLY_KEYS, type Tally } from '../../sim/tally';
import { HERO_COLORS, ROLE_MARKS, abilityPicture, facePicture, pictureOf, show } from './icons';
import { type DenySlot, LOW_HEALTH, type TelemetryNet, bearingTo, declutter, drainStep, edgeAngle, formName, hudInset, hudScale, lowHealthAt, lowHealthRate, paintingFor, telemetryState, wayGives } from './cues';
import { type RosterFace, RosterRow } from './roster';
import type { CardInfo } from '../../sim/card';
import { cardHtml, rankChip } from '../card/card';
import { setShapeMarkers as applyShapeMarkers } from '../teamColors';
import { esc, whole } from '../text';
import { type MarkerShapeKind, renderMarkerSvg } from './raidHud';
import {
  ITEMS,
  ITEM_IDS,
  ITEM_STORE,
  type ItemLevels,
  canAffordAnyItem,
} from '../../sim/itemStore';
import { CATEGORY_COLORS, CREDIT_COIN_SVG, ITEM_ICON_SVG } from './itemStoreUi';

const MOUNT_BADGE_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 17l3-6 4-3 5-2 2 3-3 3 2 5H5z"/><path d="M3 20h18" stroke-linecap="round"/></svg>';

const ROMAN_TIER = ['', 'I', 'II', 'III'] as const;

const INK = '#140e0a';

const svg = (body: string, cls = ''): string => `<svg class="${cls}" viewBox="0 0 48 48" aria-hidden="true">${body}</svg>`;


/** A hero's given name: what is shown over their head. */
const shortName = (name: string): string => esc(given(name));

export interface HudFrame {
  hp: number;
  maxHp: number;
  /** Extra health over the top of the bar. */
  shield: number;
  /** Seconds left on each cooldown, and its full length. */
  cooldown: { alt: number; q: number; f: number };
  cooldownMax: { alt: number; q: number; f: number };
  /** For a button that holds several uses: how many it holds, how many are in hand, and seconds until the next is back. */
  chargesMax: { alt: number; q: number; f: number };
  charges: { alt: number; q: number; f: number };
  recharge: { alt: number; q: number; f: number };
  charging: boolean;
  charge: number;
  targeting: boolean;
  /** 0 to 100. */
  ult: number;
  /** The hero's form or pose ('' normally), and the 0 to 1 meter that goes with it. */
  stance: string;
  gauge: number;
  /** True while a chosen form is running on that meter with no pose taken: a brace holding, a second step owed. */
  timed?: boolean;
  /** True while standing by a rope lift's rope, where a jump takes hold of it. */
  rope?: boolean;
  /** Standing in a team's gatehouse (`GATE_WARD`): one's own, where heroes mend, or the other team's, which burns. */
  ward?: 'own' | 'foe' | null;
  /** Oathfire heat meter (0..100), optional for bottom-left chamfered Oathfire sub-gauge. */
  oathMeter?: number;
  /** True while this player's Oath is lit (+12% cooldown haste & active Bounty ring). */
  oathLit?: boolean;
  /** True while Out-of-Combat Health Regeneration is actively ticking (Paladins emerald bar shimmer). */
  oocRegen?: boolean;
  /** True while riding the Swift Steed out of spawn. */
  mounted?: boolean;
  /** Current match Credits available for the Tactical Item Store. */
  credits?: number;
  /** Equipped Tactical Item tiers. */
  items?: ItemLevels;
  /** True while standing in friendly spawn (or Practice Yard) where Item Store & Champion Swap are available. */
  inSpawn?: boolean;
}

/** One target's health bar, already placed in the world by the game. */
export interface TagFrame {
  id: number;
  pos: THREE.Vector3;
  fraction: number;
  show: boolean;
  tough: boolean;
  frozen: boolean;
  /** Extra health, as a share of full health. */
  shield?: number;
  /** For a hero: their name, and whose side they are on. */
  name?: string;
  side?: 'friend' | 'foe';
  /** A name shown whole, as a friendly dummy's is ("Wounded"), in place of a hero's first name. */
  label?: string;
  /** Exact health under the bar, as a friendly dummy shows it, so a heal can be read to the point. */
  count?: string;
  /** True while the hero's oath burns (oath/oath.ts): a small flame before their name. */
  burning?: boolean;
  /** True when the unit is a raid boss (crowned hex boss marker). */
  boss?: boolean;
  /** True when the unit carries an active Lit Oath Bounty (crowned hex + bounty ring). */
  bounty?: boolean;
}

/** Pure helper choosing the colorblind-safe silhouette marker for a world-projected target tag. */
export const tagMarkerKind = (
  frame: Pick<TagFrame, 'side' | 'boss' | 'bounty' | 'burning'>,
): MarkerShapeKind | null => {
  if (frame.boss) return 'boss';
  if (frame.bounty || (frame.side === 'foe' && frame.burning)) return 'bounty';
  if (frame.side === 'foe') return 'foe';
  if (frame.side === 'friend') return 'ally';
  return null;
};

/** One hero's line on the scoreboard, and in the table shown when a match ends. */
export interface ResultRow extends Tally {
  name: string;
  /** The hero played, and as whom, for the pictures of the top plays when a match ends. */
  hero?: HeroId;
  body?: Body;
  role: Role;
  friend: boolean;
  you: boolean;
  /** The title worn by the name (src/sim/mastery.ts), if any. */
  title?: string;
  /** The card of a person (card/card.ts): the emblem of their rank is put before their name. */
  card?: CardInfo | null;
  /** True while the hero is down, waiting to come back. */
  down?: boolean;
  /** True while the hero's oath burns (oath/oath.ts), during play: a small flame before their name. */
  burning?: boolean;
  /**
   * The hero's ultimate charge, 0 to 100, shown on the scoreboard during play so a team can line its ultimates up.
   * Null for a foe, whose charge is not the player's to know; left out of the table shown when a match ends.
   */
  ult?: number | null;
  /** Equipped Tactical Items shown on the scoreboard. */
  items?: ItemLevels;
  /** Current Credits shown on the scoreboard. */
  credits?: number;
}

/** What a blow of the player's landed on, for the mark at the crosshair. */
export type HitOn = 'body' | 'ward' | 'wall' | 'immune';

/** One hero named in the list of who defeated whom. */
export interface FeedHero {
  name: string;
  hero?: HeroId;
  body?: Body;
  /** True for the player's own team. */
  friend: boolean;
  /** Online, the card of a person (card/card.ts), shown on the defeat screen when they struck the last blow. */
  card?: CardInfo | null;
}

/** The scoreboard shown while Tab is held in a match. */
export interface Board {
  /** What is being played, such as "Ember Run on Vowbridge". */
  title: string;
  ours: number;
  theirs: number;
  /** How the match is won, such as "First to 4". */
  goal: string;
  rows: ResultRow[];
}

/** What each number of a tally is called: over the scoreboard's columns, and under the summary's tiles. */
export const TALLY_NAMES: Record<keyof Tally, string> = {
  defeats: 'Defeats',
  assists: 'Assists',
  falls: 'Falls',
  damage: 'Damage',
  healing: 'Healing',
  shielded: 'Shielded',
};


/**
 * Both teams' tables, the player's own first: a line for each hero with what they have done. The best number
 * in each column is picked out in gold, except falls, where most is not best. Shown with Tab, and in the
 * menu's summary when a match ends.
 */
export const teamTables = (rows: readonly ResultRow[]): string => {
  const best = new Map<keyof Tally, number>();
  for (const key of TALLY_KEYS) {
    if (key === 'falls') continue;
    const top = Math.max(0, ...rows.map((r) => r[key]));
    if (top > 0) best.set(key, top);
  }
  // During play the player's own team shows how full each ultimate is; the enemy's column stays empty so the numbers line up.
  const ults = rows.some((r) => r.ult !== undefined);
  const ult = (r: ResultRow): string => {
    if (!ults) return '';
    if (r.ult === null || r.ult === undefined) return '<i></i>';
    const charge = Math.max(0, Math.min(100, Math.floor(r.ult)));
    return charge >= 100
      ? '<i class="ult-charge ready"><u style="width:100%"></u><em>Ready</em></i>'
      : `<i class="ult-charge"><u style="width:${charge}%"></u><em>${charge}%</em></i>`;
  };
  const hasItems = rows.some((r) => r.items && Object.keys(r.items).length > 0);
  const itemChips = (r: ResultRow): string => {
    if (!hasItems) return '';
    const owned = ITEM_IDS.filter((id) => (r.items?.[id] ?? 0) > 0).slice(0, ITEM_STORE.maxSlots);
    if (owned.length === 0) return '<span class="row-items"></span>';
    const chips = owned
      .map((id) => {
        const tier = r.items?.[id] ?? 0;
        const c = CATEGORY_COLORS[ITEMS[id].category];
        return `<em class="it-chip" style="--slot-c:${c}" title="${esc(ITEMS[id].name)} ${ROMAN_TIER[tier]}">${esc(ITEMS[id].name.slice(0, 3).toUpperCase())}&nbsp;${ROMAN_TIER[tier]}</em>`;
      })
      .join('');
    return `<span class="row-items">${chips}</span>`;
  };
  const row = (r: ResultRow): string =>
    `<div class="row${r.you ? ' you' : ''}${r.down ? ' down' : ''}${r.burning ? ' burning' : ''}">${svg(ROLE_MARKS[r.role])}<span>${rankChip(r.card)}${esc(r.name)}${r.you ? ' (you)' : ''}${r.title ? ` <small class="ttl">${esc(r.title)}</small>` : ''}${itemChips(r)}</span>${ult(r)}${TALLY_KEYS.map((key) => `<b class="${best.get(key) === r[key] ? 'best' : ''}">${whole(r[key])}</b>`).join('')}</div>`;
  const side = (friend: boolean): string =>
    `<div class="team ${friend ? 'friend' : 'foe'}"><div class="row top"><span>${friend ? 'Your team' : 'Enemy team'}</span>${ults ? `<b>${friend ? 'Ultimate' : ''}</b>` : ''}${TALLY_KEYS.map((key) => `<b>${TALLY_NAMES[key]}</b>`).join('')}</div>${rows.filter((r) => r.friend === friend).map(row).join('')}</div>`;
  return `<div class="teams${ults ? ' ults' : ''}">${side(true)}${side(false)}</div>`;
};

/** What an objective mode has to show at the top of the screen this frame. */
export interface ObjectiveFrame {
  /** What to do, in a few words. */
  what: string;
  /** What is happening, in a short line under the bar. */
  note: string;
  /** How full the bar is, 0 to 1, and whose doing that is. */
  progress: number;
  side: 'friend' | 'foe' | 'none';
  /** True while both teams stand on it and nothing moves. */
  contested: boolean;
  /** Seconds left on the round's own clock, or null when it has none. */
  seconds: number | null;
  overtime: boolean;
  /** Where in the world the thing being fought over is, for the mark that points the way to it. Null for no mark. */
  at: { x: number; y: number; z: number } | null;
  /** Stronghold: where the ring goes next, in its last seconds, for a second, hollow mark. Null or absent for none. */
  next?: { x: number; y: number; z: number } | null;
  /** How many of the player's team and of the enemy stand at it, shown as marks at each end of the bar. Null for none. */
  here?: readonly [number, number] | null;
  /** Signal Fires: a mark for each fire, nearest the player's gate first. Null in the other modes. */
  fires?: readonly FireMark[] | null;
}

/** One of the signal fires as the strip shows it: a flame in the colour of whoever it burns for, filled as high as it burns. */
export interface FireMark {
  /** Whose it is. */
  owner: 'friend' | 'foe' | 'none';
  /** Whose fire is rising or falling in it: the owner's, or the team lighting it. */
  leader: 'friend' | 'foe' | 'none';
  /** How high it burns, 0 to 1. */
  progress: number;
  contested: boolean;
  /** True while the player stands in its ring. */
  you: boolean;
  /** What to call it under its mark. */
  label: string;
}

/** A flame's outline, in a box 20 wide and 26 high. */
const FLAME = 'M10 1C12.6 6.4 18.6 9.6 18.2 16.6 17.9 22.2 14.2 25 10 25S2.1 22.2 1.8 16.6C1.5 11.6 5.4 9.8 6.6 5.6 7.9 7.9 8.8 9.6 9 11.6 10.6 8.6 10.9 4.6 10 1Z';

interface Floater {
  el: HTMLDivElement;
  target: number;
  amount: number;
  age: number;
  life: number;
  pos: THREE.Vector3;
  drift: number;
  killed: boolean;
  /**
   * What it tells: harm done; health given back (green, with a plus); a shield given (pale blue, with a plus and
   * the word); or a word rather than a number ("Immune"). Each kind keeps apart from the others on one target.
   */
  kind: FloatKind;
}

type FloatKind = 'harm' | 'heal' | 'shield' | 'note';

interface Tag {
  el: HTMLDivElement;
  fill: HTMLElement;
  ghost: HTMLElement;
  ward: HTMLElement | null;
  shown: boolean;
  /** Half its width in pixels at full size, and whether it carries a name. */
  half: number;
  named: boolean;
  /** How far it is lifted now, easing toward where it should be so tags glide apart rather than jump. */
  lift: number;
  /** The exact health written under the bar, for a tag that has one. */
  count: HTMLElement | null;
  /** A team call's mark over the name, and seconds left to show it. */
  said: { el: HTMLElement; life: number } | null;
  /** True while a flame is shown before the name. */
  burning: boolean;
  /** Colorblind-safe silhouette badge element beside the target bar/name. */
  shapeEl: HTMLElement | null;
  shapeKind: MarkerShapeKind | null;
  /** True while this target carries a visible Lit Oath Bounty halo. */
  bounty: boolean;
}

/** Where a tag goes this frame, before it is lifted clear of the others. */
interface Placing {
  tag: Tag;
  x: number;
  y: number;
  depth: number;
  size: number;
  aimed: boolean;
  far: boolean;
}

/** The most a tag is lifted above its head to clear the others, in pixels: about two tags' height. */
const TAG_LIFT = 66;

const ULT_CIRCUMFERENCE = 2 * Math.PI * 44;
const CHARGE_CIRCUMFERENCE = 2 * Math.PI * 21;

export class Hud {
  private readonly hud: HTMLDivElement;
  private readonly cross: HTMLElement;
  private readonly hitmark: HTMLElement;
  private readonly chargeArc: SVGCircleElement;
  private readonly hint: HTMLElement;
  private readonly toast: HTMLElement;
  private readonly callout: HTMLElement;
  private readonly hpBar: HTMLElement;
  private readonly hpFill: HTMLElement;
  private readonly hpGhost: HTMLElement;
  private readonly hpWardGhost: HTMLElement;
  private readonly hpWard: HTMLElement;
  private readonly oathFill: HTMLElement;
  private readonly oathBountyEl: HTMLElement;
  private readonly creditsText: HTMLElement;
  private readonly creditPopEl: HTMLElement;
  private readonly itemSlotsEl: HTMLElement;
  private readonly storePillEl: HTMLElement;
  private readonly swapPillEl: HTMLElement;
  private lastCredits = -1;
  private lastItemsKey = '';
  private lastInSpawn = false;
  private lastOocRegen = false;
  private lastMounted = false;
  private readonly crossRing: SVGCircleElement | null;
  private readonly crossRingShadow: SVGCircleElement | null;
  private readonly crossLines: SVGPathElement | null;
  private readonly crossLinesShadow: SVGPathElement | null;
  private readonly hpText: HTMLElement;
  private readonly plateName: HTMLElement;
  private readonly plateRole: HTMLElement;
  private readonly tiles: Record<'alt' | 'q' | 'f', { el: HTMLElement; secs: HTMLElement; count: HTMLElement; cooling: boolean; turning: boolean; held: number }>;
  /** The green number by the player's own health, for health given back to them. */
  private readonly mend: HTMLElement;
  private mendSum = 0;
  /** Seconds since that number was last added to. It rises and fades over one second. */
  private mendAge = 9;
  private readonly ult: HTMLElement;
  private readonly ultGauge: SVGCircleElement;
  private readonly ultPct: HTMLElement;
  private readonly fpsEl: HTMLElement;
  /** Where on the map the player is (setPlace), at the top left. */
  private readonly placeEl: HTMLElement;
  private readonly placeText: HTMLElement;
  private placeShown = '';
  private readonly linkEl: HTMLElement;
  private readonly linkText: HTMLElement;
  private readonly noticeEl: HTMLElement;
  private noticeTimer = 0;
  private readonly practice: HTMLElement;
  private readonly statDps: HTMLElement;
  private readonly statTotal: HTMLElement;
  private readonly statDefeated: HTMLElement;
  private readonly statHps: HTMLElement;
  private readonly statHealed: HTMLElement;
  private readonly statShielded: HTMLElement;
  private readonly match: HTMLElement;
  private readonly scoreOurs: HTMLElement;
  private readonly scoreTheirs: HTMLElement;
  private readonly clockEl: HTMLElement;
  private readonly goal: HTMLElement;
  private readonly objectiveEl: HTMLElement;
  private readonly objectiveWhat: HTMLElement;
  private readonly objectiveClock: HTMLElement;
  private readonly objectiveFill: HTMLElement;
  private readonly objectiveNote: HTMLElement;
  private readonly hereOurs: HTMLElement;
  private readonly hereTheirs: HTMLElement;
  private readonly firesEl: HTMLElement;
  /** Each fire's mark, its fill and its label, made the first time the strip has fires to show. */
  private fireMarks: { el: HTMLElement; fill: SVGRectElement; label: HTMLElement }[] = [];
  private readonly heraldEl: HTMLElement;
  private readonly waymark: HTMLElement;
  private readonly wayText: HTMLElement;
  /** Where the mark that points to the objective is to be put, in the world. */
  private readonly wayAt = new THREE.Vector3();
  private wayOn = false;
  private wayShown = false;
  /** Whether the objective's mark is drawn faint, out of the fight's way, and where it was last put on the screen. */
  private wayDim = false;
  private readonly wayPoint = { x: 0, y: 0, edge: true };
  /** The hollow mark that points to where the ring goes next, while that is shown. */
  private readonly nextMark: HTMLElement;
  private readonly nextText: HTMLElement;
  private readonly nextAt = new THREE.Vector3();
  private nextOn = false;
  private nextShown = false;
  private readonly nextPoint = { x: 0, y: 0, edge: true };
  private lastObjective = '';
  private readonly feedEl: HTMLElement;
  private readonly fallen: HTMLElement;
  private readonly fallenBy: HTMLElement;
  private readonly fallenRecap: HTMLElement;
  private readonly fallenBack: HTMLElement;
  private readonly hurtEl: HTMLElement;
  /**
   * The arcs around the crosshair that point to whoever hurt the player. Each keeps where the blow came from in
   * the world, so it swings round as the player turns toward it.
   */
  private readonly hurtArcs: Array<{ el: HTMLElement; life: number; x: number; z: number; strength: number }> = [];
  /** Where the player stands and which way they face, for the arcs. */
  private readonly facing_ = { x: 0, z: 0, yaw: 0 };
  /** The red that beats at the edges of the screen while health is low, and the plate whose numbers turn red with it. */
  private readonly lowEl: HTMLElement;
  private readonly plate: HTMLElement;
  private lowShown = -1;
  /** How far in from each side the display's corners sit on a wide screen, in pixels, and what it was worked out for. */
  private inset = 0;
  private fitFor = '';
  private readonly stanceEl: HTMLElement;
  private readonly stanceFill: HTMLElement;
  private readonly floaterLayer: HTMLElement;
  private readonly tagLayer: HTMLElement;
  private readonly floaters: Floater[] = [];
  private readonly tags = new Map<number, Tag>();
  private readonly placing: Placing[] = [];
  private readonly boardEl: HTMLElement;
  private boardHtml = '';
  private readonly roomTag: HTMLElement;
  /** Both teams' faces beside the score (roster.ts). */
  private readonly rosterOurs: RosterRow;
  private readonly rosterTheirs: RosterRow;
  private rosterOn = false;
  private readonly tmp = new THREE.Vector3();
  private firedTimer = 0;
  /** Dynamic reactive crosshair bloom (0..CROSS_BLOOM.max) and emerald heal-ring flare timer. */
  private crossBloom = 0;
  private mendRingTimer = 0;
  /** dt-driven trailing damage-drain state for HP and shield bars. */
  private hpDrain = 1;
  private hpDrainHold = 0;
  private wardDrain = 0;
  private wardDrainHold = 0;
  private hpFrac = 1;
  private wardFrac = 0;
  /** Seconds since the mark at the crosshair was last popped, whether that was a defeat, and how large it pops. */
  private hitAge = 9;
  private hitKill = false;
  private hitSize = 1;
  private lastHp = -1;
  private lastWard = -1;
  private lastUlt = -1;
  private lastScore = '';
  private lastBack = -1;
  private hintText = '';
  private ultName = '';
  private hurt_ = 0;
  private readonly feedLines: Array<{ el: HTMLElement; life: number }> = [];
  /** Recent damage, as [time, amount], for the per-second readout. */
  private readonly recent: Array<[number, number]> = [];
  private total = 0;
  private defeated = 0;
  /** Recent healing the player has given others, as [time, amount], and all of it, with the shields they have given. */
  private readonly recentHealing: Array<[number, number]> = [];
  private healingTotal = 0;
  private shieldTotal = 0;
  private clock = 0;
  /** How far through a beat of the low-health warning, from 0 to 1. */
  private beatAt = 1;
  /** A beat of the low-health warning begins: how low health is (0 at the edge of low, 1 near none), and seconds to the next. */
  onHeartbeat: ((depth: number, period: number) => void) | null = null;
  /** Optional audio cue hook fired when an ability becomes ready, cooldown is denied, or ultimate reaches 100%. */
  onCue: ((kind: 'ability-ready' | 'cooldown-denied' | 'ult-ready') => void) | null = null;
  private statTimer = 0;

  constructor(
    root: HTMLElement,
    /** The player's settings, which say how the display is laid out. */
    private readonly settings: Settings,
  ) {
    root.insertAdjacentHTML('beforeend', `
      <div class="hud hidden">
        <div class="hurt"></div>
        <div class="low-hp"></div>
        <div class="tags"></div>
        <div class="floaters"></div>
        <div class="hurt-dir"></div>
        <div class="cross">
          <svg viewBox="0 0 80 80">
            <circle class="charge-track" cx="40" cy="40" r="21"/>
            <circle class="charge" cx="40" cy="40" r="21" stroke-dasharray="${CHARGE_CIRCUMFERENCE}" stroke-dashoffset="${CHARGE_CIRCUMFERENCE}"/>
            ${CROSS_MARKS}
          </svg>
          <svg class="hitmark" viewBox="0 0 36 36"><circle class="nohit" cx="18" cy="18" r="15.6"/><path d="M5 5l7 7M31 5l-7 7M5 31l7-7M31 31l-7-7" stroke="${INK}" style="stroke:${INK};stroke-width:5.2"/><path d="M5 5l7 7M31 5l-7 7M5 31l7-7M31 31l-7-7"/></svg>
        </div>
        <div class="stance"><i></i></div>
        <div class="hint"></div>
        <div class="toast outlined"></div>
        <div class="callout outlined"></div>
        <div class="fps outlined"></div>
        <div class="link outlined"><svg viewBox="0 0 20 16"><rect x="1" y="11" width="3.4" height="4"/><rect x="5.9" y="8" width="3.4" height="7"/><rect x="10.8" y="4.5" width="3.4" height="10.5"/><rect x="15.7" y="1" width="3.4" height="14"/></svg><span></span></div>
        <div class="place outlined"><svg viewBox="0 0 12 16"><path d="M6 15.2C3.2 11.6 1 8.7 1 6a5 5 0 0 1 10 0c0 2.7-2.2 5.6-5 9.2z"/><circle cx="6" cy="6" r="1.9"/></svg><span></span></div>
        <div class="notice"></div>
        <div class="practice">
          <h3>Practice</h3>
          <div><span>Damage per second</span><b class="s-dps">0</b></div>
          <div><span>Total damage</span><b class="s-total">0</b></div>
          <div><span>Dummies defeated</span><b class="s-defeated">0</b></div>
          <div class="p-mend first"><span>Healing per second</span><b class="s-hps">0</b></div>
          <div class="p-mend"><span>Total healing</span><b class="s-healed">0</b></div>
          <div class="p-mend ward"><span>Shields given</span><b class="s-shielded">0</b></div>
        </div>
        <div class="match">
          <div class="side ours"><span>Your team</span><div class="roster"></div><b class="s-ours">0</b></div>
          <div class="mid"><b class="s-clock">0:00</b><span class="s-goal"></span><span class="s-room"></span></div>
          <div class="side theirs"><b class="s-theirs">0</b><div class="roster"></div><span>Enemy</span></div>
        </div>
        <div class="objective hidden">
          <div class="o-top"><b class="o-what"></b><span class="o-clock"></span></div>
          <div class="o-fires"></div>
          <div class="o-mid"><span class="o-here friend"></span><div class="o-bar"><i></i></div><span class="o-here foe"></span></div>
          <div class="o-note"></div>
        </div>
        <div class="herald outlined"><b></b><span></span></div>
        <div class="waymark"><i></i><span class="outlined"></span></div>
        <div class="waymark next"><i></i><span class="outlined"></span></div>
        <div class="feed"></div>
        <div class="board tally hidden"></div>
        <div class="fallen"><b class="outlined">You have fallen</b><div class="by"></div><div class="recap"></div><span class="back outlined"></span></div>
        <div class="plate">
          <div class="who outlined"><span class="name"></span><span class="role"></span><span class="ooc-badge">REGEN</span><span class="oath-bounty" aria-label="Oath lit bounty active">${renderMarkerSvg('bounty', { size: 15 })}<em>OATH LIT</em></span></div>
          <div class="hp outlined"></div>
          <div class="mend outlined"></div>
          <div class="bar"><div class="ghost"></div><div class="fill"></div><div class="ward-ghost"></div><div class="ward"></div><div class="ticks"></div></div>
          <div class="oath-bar"><i class="oath-fill"></i></div>
          <div class="hud-economy">
            <span class="hud-credits">${CREDIT_COIN_SVG}<b>400</b></span>
            <div class="hud-items" aria-label="Equipped tactical items"></div>
          </div>
          <div class="hud-credit-pop outlined" aria-hidden="true"></div>
          <div class="hud-spawn-prompts">
            <span class="hud-spawn-pill store-pill"><kbd>I</kbd> Item Store</span>
            <span class="hud-spawn-pill swap-pill"><kbd>H</kbd> Swap Champion</span>
          </div>
        </div>
        <div class="hud-mount-badge" aria-live="polite">${MOUNT_BADGE_SVG}<span>Swift Steed &middot; Fire to Dismount</span></div>
        <div class="ult">
          <div class="ult-forge" aria-hidden="true"></div>
          <svg class="dial" viewBox="0 0 104 104">
            <circle class="track" cx="52" cy="52" r="44"/>
            <circle class="gauge-back" cx="52" cy="52" r="44"/>
            <circle class="gauge" cx="52" cy="52" r="44" stroke-dasharray="${ULT_CIRCUMFERENCE}" stroke-dashoffset="${ULT_CIRCUMFERENCE}"/>
          </svg>
          <img class="icon" alt="" draggable="false">
          <div class="pct outlined"></div>
          <div class="key">E</div>
        </div>
        <div class="kit">
          <div class="tile" data-slot="q"><img class="art" alt="" draggable="false"><div class="sweep"></div><div class="secs outlined"></div><div class="count"></div><div class="key">Q</div></div>
          <div class="tile" data-slot="f"><img class="art" alt="" draggable="false"><div class="sweep"></div><div class="secs outlined"></div><div class="count"></div><div class="key">F</div></div>
          <div class="tile" data-slot="alt"><img class="art" alt="" draggable="false"><div class="sweep"></div><div class="secs outlined"></div><div class="count"></div><div class="key">RMB</div></div>
          <div class="tile" data-slot="primary"><img class="art" alt="" draggable="false"><div class="key">LMB</div></div>
        </div>
      </div>`);

    this.hud = root.querySelector<HTMLDivElement>(':scope > .hud')!;
    const q = <T extends Element>(sel: string): T => this.hud.querySelector(sel) as T;
    this.cross = q('.cross');
    this.crossRing = this.cross.querySelector('.ring');
    this.crossRingShadow = this.cross.querySelector('.ring-shadow');
    this.crossLines = this.cross.querySelector('.lines');
    this.crossLinesShadow = this.cross.querySelector('.lines-shadow');
    this.hitmark = q('.hitmark');
    this.chargeArc = q('.charge');
    this.hint = q('.hint');
    this.toast = q('.toast');
    this.callout = q('.callout');
    this.hpBar = q('.bar');
    this.hpFill = q('.bar .fill');
    this.hpGhost = q('.bar .ghost');
    this.hpWardGhost = q('.bar .ward-ghost');
    this.hpWard = q('.bar .ward');
    this.oathFill = q('.oath-bar .oath-fill');
    this.oathBountyEl = q('.oath-bounty');
    this.creditsText = q('.hud-credits b');
    this.creditPopEl = q('.hud-credit-pop');
    this.itemSlotsEl = q('.hud-items');
    this.storePillEl = q('.store-pill');
    this.swapPillEl = q('.swap-pill');
    this.hpText = q('.plate .hp');
    this.mend = q('.plate .mend');
    this.plateName = q('.plate .name');
    this.plateRole = q('.plate .role');
    this.ult = q('.ult');
    this.ultGauge = q('.ult .gauge');
    this.ultPct = q('.ult .pct');
    this.fpsEl = q('.fps');
    this.linkEl = q('.link');
    this.linkText = q('.link span');
    this.placeEl = q('.place');
    this.placeText = q('.place span');
    this.noticeEl = q('.notice');
    this.practice = q('.practice');
    this.statDps = q('.s-dps');
    this.statTotal = q('.s-total');
    this.statDefeated = q('.s-defeated');
    this.statHps = q('.s-hps');
    this.statHealed = q('.s-healed');
    this.statShielded = q('.s-shielded');
    this.match = q('.match');
    this.scoreOurs = q('.s-ours');
    this.scoreTheirs = q('.s-theirs');
    this.clockEl = q('.s-clock');
    this.goal = q('.s-goal');
    this.objectiveEl = q('.objective');
    this.objectiveWhat = q('.o-what');
    this.objectiveClock = q('.o-clock');
    this.objectiveFill = q('.o-bar i');
    this.objectiveNote = q('.o-note');
    this.hereOurs = q('.o-here.friend');
    this.hereTheirs = q('.o-here.foe');
    this.firesEl = q('.o-fires');
    this.heraldEl = q('.herald');
    // Its news is over when it has faded: the fallen panel stands under it only for as long as it shows (hud.css).
    this.heraldEl.addEventListener('animationend', () => this.heraldEl.classList.remove('show'));
    this.waymark = q('.waymark:not(.next)');
    this.wayText = q('.waymark:not(.next) span');
    this.nextMark = q('.waymark.next');
    this.nextText = q('.waymark.next span');
    this.feedEl = q('.feed');
    this.fallen = q('.fallen');
    this.fallenBy = q('.fallen .by');
    this.fallenRecap = q('.fallen .recap');
    this.fallenBack = q('.fallen .back');
    this.hurtEl = q('.hurt');
    this.lowEl = q('.low-hp');
    this.plate = q('.plate');
    this.stanceEl = q('.stance');
    this.stanceFill = q('.stance i');
    this.floaterLayer = q('.floaters');
    this.tagLayer = q('.tags');
    this.boardEl = q('.board');
    this.roomTag = q('.s-room');
    this.rosterOurs = new RosterRow(q('.side.ours .roster'));
    this.rosterTheirs = new RosterRow(q('.side.theirs .roster'));
    const tile = (slot: string): Hud['tiles']['alt'] => {
      const el = q<HTMLElement>(`.tile[data-slot="${slot}"]`);
      return { el, secs: el.querySelector('.secs') as HTMLElement, count: el.querySelector('.count') as HTMLElement, cooling: false, turning: false, held: -1 };
    };
    this.tiles = { alt: tile('alt'), q: tile('q'), f: tile('f') };
    this.showKeys();
    this.setShapeMarkers(this.settings.shapeMarkers);
    this.setReducedMotion(this.settings.reducedMotion);

    for (let i = 0; i < 14; i++) {
      const el = document.createElement('div');
      el.className = 'dmg outlined';
      el.style.opacity = '0';
      this.floaterLayer.appendChild(el);
      this.floaters.push({ el, target: -1, amount: 0, age: 9, life: 1, pos: new THREE.Vector3(), drift: 0, killed: false, kind: 'harm' });
    }
    const hurtDir = q<HTMLElement>('.hurt-dir');
    for (let i = 0; i < 4; i++) {
      const el = document.createElement('i');
      hurtDir.appendChild(el);
      this.hurtArcs.push({ el, life: 0, x: 0, z: 0, strength: 0 });
    }
  }

  /** Enables or disables shape-differentiated colorblind markers across HUD tags and overlays. */
  setShapeMarkers(on: boolean): void {
    applyShapeMarkers(on);
  }

  /** Applies explicit Reduced Motion mode across HUD and menu animations. */
  setReducedMotion(on: boolean): void {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.reducedMotion = on ? 'on' : 'off';
    }
  }

  /** Updates the chamfered Oathfire sub-gauge and Lit Oath Bounty ring indicator on the player plate. */
  setOathState(meter: number, lit: boolean): void {
    const share = Math.max(0, Math.min(1, Number.isFinite(meter) ? meter / 100 : 0));
    this.oathFill.style.transform = `scaleX(${share.toFixed(4)})`;
    this.plate.classList.toggle('oath-lit', lit);
    this.oathBountyEl.classList.toggle('on', lit);
  }

  /** Pixels kept clear at each side of a screen wider than the display's chosen width. */
  get sideInset(): number {
    return this.inset;
  }

  /** Says beside the score which room is being played in, or nothing with ''. */
  setRoomTag(code: string): void {
    this.roomTag.textContent = code ? `Room ${code}` : '';
  }

  /** Shows the display during play, or hides it while the menu is up. */
  setShown(on: boolean): void {
    this.hud.classList.toggle('hidden', !on);
  }

  /** While a replay is on, the display of the match steps back: see replay/replay.css. */
  setReplaying(on: boolean): void {
    this.hud.classList.toggle('replaying', on);
  }

  /** Dresses the display for the hero being played: their name, their colours and the five abilities they carry. */
  setHero(hero: HeroId, body: Body, build: Readonly<Build> = STANDARD_BUILD): void {
    const data = HERO_DATA[hero];
    const [deep, light] = HERO_COLORS[hero];
    this.hud.style.setProperty('--hero', deep);
    this.hud.style.setProperty('--hero-light', light);
    this.plateName.textContent = heroName(hero, body);
    this.plateRole.textContent = ROLE_NAMES[data.role];
    for (const slot of ABILITY_SLOTS) {
      const holder = slot === 'ult' ? this.ult.querySelector<HTMLImageElement>('img.icon') : this.hud.querySelector<HTMLImageElement>(`.tile[data-slot="${slot}"] img`);
      if (holder) show(holder, abilityPicture(hero, slot, build));
    }
    this.ultName = abilityText(hero, 'ult', build).name;
    this.lastHp = this.lastWard = this.lastUlt = -1;
    this.hpDrain = this.hpFrac = 1;
    this.wardDrain = this.wardFrac = 0;
    this.hpDrainHold = this.wardDrainHold = 0;
    for (const t of Object.values(this.tiles)) {
      t.cooling = false;
      t.el.classList.remove('cooling', 'active', 'ready');
      t.el.style.setProperty('--left', '0%');
    }
  }

  /**
   * Shows what an objective mode is asking for: what to do, how far it has gone, and where it is.
   * Null in a match with no objective. Called every frame; only what has changed is redrawn.
   */
  setObjective(o: ObjectiveFrame | null): void {
    this.wayOn = o !== null && o.at !== null;
    if (o?.at) this.wayAt.set(o.at.x, o.at.y, o.at.z);
    this.nextOn = !!o?.next;
    if (o?.next) this.nextAt.set(o.next.x, o.next.y, o.next.z);
    const whole = o && o.seconds !== null ? Math.ceil(o.seconds) : -1;
    const fires = o?.fires ? o.fires.map((f) => `${f.owner}${f.leader}${Math.round(f.progress * 100)}${f.contested ? 'c' : ''}${f.you ? 'y' : ''}${f.label}`).join() : '';
    const text = o ? `${o.what}|${o.note}|${Math.round(o.progress * 400)}|${o.side}|${o.contested}|${whole}|${o.overtime}|${o.here ? o.here.join() : ''}|${fires}` : '';
    if (text === this.lastObjective) return;
    this.lastObjective = text;
    this.objectiveEl.classList.toggle('hidden', o === null);
    this.hud.classList.toggle('has-objective', o !== null);
    if (!o) return;
    this.objectiveWhat.textContent = o.what;
    this.objectiveNote.textContent = o.note;
    this.objectiveClock.textContent = o.overtime ? 'Overtime' : whole >= 0 ? `${Math.floor(whole / 60)}:${`${whole % 60}`.padStart(2, '0')}` : '';
    this.objectiveClock.classList.toggle('late', o.overtime || (whole >= 0 && whole <= 20));
    this.objectiveFill.style.transform = `scaleX(${Math.min(1, Math.max(0, o.progress)).toFixed(4)})`;
    // A mark for each hero at it, your team's at the left end of the bar and the enemy's at the right.
    const marks = (n: number): string => '<i></i>'.repeat(Math.min(5, n));
    this.hereOurs.innerHTML = o.here ? marks(o.here[0]) : '';
    this.hereTheirs.innerHTML = o.here ? marks(o.here[1]) : '';
    this.showFires(o.fires ?? null);
    this.objectiveEl.className = `objective ${o.side}${o.contested ? ' contested' : ''}${o.overtime ? ' overtime' : ''}${o.here ? ' counted' : ''}${o.fires ? ' has-fires' : ''}`;
    this.waymark.className = `waymark ${o.side}${this.wayShown ? ' show' : ''}${this.wayDim ? ' dim' : ''}${this.wayPoint.edge ? ' edge' : ''}`;
  }

  /** The row of flames for the signal fires: each in the colour of whoever holds it, filled as high as it burns. */
  private showFires(fires: readonly FireMark[] | null): void {
    if (!fires) return;
    if (this.fireMarks.length !== fires.length) {
      this.firesEl.textContent = '';
      this.fireMarks = fires.map((_, i) => {
        const el = document.createElement('div');
        el.className = 'o-fire';
        const id = `o-fire-clip-${i}`;
        el.innerHTML = `<svg viewBox="0 0 20 26"><defs><clipPath id="${id}"><path d="${FLAME}"/></clipPath></defs><path class="shell" d="${FLAME}"/><rect class="fill" x="0" y="26" width="20" height="26" clip-path="url(#${id})"/><path class="rim" d="${FLAME}"/></svg><span></span>`;
        this.firesEl.appendChild(el);
        return { el, fill: el.querySelector<SVGRectElement>('rect')!, label: el.querySelector('span')! };
      });
    }
    fires.forEach((f, i) => {
      const mark = this.fireMarks[i]!;
      mark.el.className = `o-fire own-${f.owner} lead-${f.leader}${f.contested ? ' contested' : ''}${f.you ? ' you' : ''}${f.owner !== 'none' && f.progress < 1 ? ' fading' : ''}`;
      mark.fill.setAttribute('y', (26 * (1 - Math.min(1, Math.max(0, f.progress)))).toFixed(2));
      mark.label.textContent = f.label;
    });
  }

  /** A line across the screen for the turns of a match: the shrine lit, the cart home, a new round. */
  herald(title: string, line = '', tone: 'friend' | 'foe' | 'plain' = 'plain'): void {
    this.heraldEl.className = `herald outlined ${tone}`;
    this.heraldEl.firstElementChild!.textContent = title;
    this.heraldEl.lastElementChild!.textContent = line;
    this.replay(this.heraldEl, 'show');
  }

  /** Shows the practice readout, or the score and clock of a match. `target` is how many defeats or points win it, or 0 if no score is kept. */
  setMode(mode: Mode, target: number): void {
    this.hud.classList.toggle('in-match', mode !== 'practice');
    this.practice.style.display = mode === 'practice' ? '' : 'none';
    this.match.style.display = mode === 'practice' ? 'none' : '';
    this.match.classList.toggle('no-score', target <= 0);
    this.goal.textContent = target > 0 ? `First to ${target}` : '';
    this.lastScore = '';
  }

  setScore(ours: number, theirs: number, secondsLeft: number): void {
    const whole = Math.ceil(secondsLeft);
    const text = `${ours}|${theirs}|${whole}`;
    if (text === this.lastScore) return;
    this.lastScore = text;
    this.scoreOurs.textContent = `${ours}`;
    this.scoreTheirs.textContent = `${theirs}`;
    this.clockEl.textContent = `${Math.floor(whole / 60)}:${`${whole % 60}`.padStart(2, '0')}`;
    this.clockEl.classList.toggle('late', whole <= 30);
  }

  /**
   * Both teams' faces beside the score: who is up, who is down and for how long, and the player's team mates'
   * health and ready ultimates. Null, or no faces, leaves the score as it was, with the teams' names. Cheap to
   * call every frame.
   */
  setRoster(faces: readonly RosterFace[] | null): void {
    const on = faces !== null && faces.length > 0;
    if (on !== this.rosterOn) {
      this.rosterOn = on;
      this.match.classList.toggle('has-roster', on);
    }
    this.rosterOurs.show(on ? faces.filter((f) => f.friend) : []);
    this.rosterTheirs.show(on ? faces.filter((f) => !f.friend) : []);
  }

  /**
   * One line in the list of who defeated whom: each hero's face and name in their team's colour, with the
   * painting of the blow that did it between them. `by` is null for a hero who fell with no one to thank for
   * it. `ability` names the blow, or is null when it is not known.
   */
  feed(by: FeedHero | null, fallen: FeedHero, ability: string | null, mine: boolean, opts?: { ult?: boolean; heavy?: boolean }): void {
    const el = document.createElement('div');
    el.className = `line${mine ? ' mine' : ''}${opts?.ult ? ' ult' : ''}${opts?.heavy ? ' heavy' : ''}`;
    const who = (h: FeedHero): string => {
      const pic = h.hero && h.body ? `<img alt="" draggable="false" src="${facePicture(h.hero, h.body)}">` : '';
      const label = h.hero ? shortName(h.name) : esc(h.name);
      return `<span class="who ${h.friend ? 'friend' : 'foe'}">${pic}${label}</span>`;
    };
    const painting = ability ? paintingFor(ability) : null;
    const how = painting ? `<img class="how" alt="" draggable="false" src="${pictureOf(painting)}">` : `<em>${by ? 'defeated' : 'fell'}</em>`;
    el.innerHTML = by ? `${who(by)}${how}${who(fallen)}` : `${who(fallen)}<em>fell</em>`;
    this.feedEl.prepend(el);
    this.feedLines.unshift({ el, life: 6 });
    while (this.feedLines.length > 5) this.feedLines.pop()!.el.remove();
  }

  /** Shows that the player's hero is down and when they return, or clears it with null. */
  setFallen(seconds: number | null): void {
    this.fallen.classList.toggle('show', seconds !== null);
    this.hud.classList.toggle('down', seconds !== null);
    if (seconds === null) {
      this.lastBack = -1;
      this.fallenBy.innerHTML = this.fallenRecap.innerHTML = '';
      return;
    }
    const whole = Math.ceil(seconds);
    if (whole !== this.lastBack) {
      this.lastBack = whole;
      this.fallenBack.textContent = whole > 0 ? `Back in ${whole}` : 'Returning';
    }
  }

  /**
   * Tells the fallen player what brought them down: who struck the last blow and with what, and the foes who
   * hurt them most in the moments before, each with the harm they did and the ability that did most of it.
   */
  fallenAccount(killer: FeedHero | null, ability: string | null, harm: ReadonlyArray<{ who: FeedHero; total: number; ability: string }>): void {
    const who = (h: FeedHero): string => {
      const pic = h.hero && h.body ? `<img alt="" draggable="false" src="${facePicture(h.hero, h.body)}">` : '';
      const label = h.hero ? shortName(h.name) : esc(h.name);
      return `<span class="who ${h.friend ? 'friend' : 'foe'}">${pic}${label}</span>`;
    };
    const how = (ability: string | null): string => {
      const painting = ability ? paintingFor(ability) : null;
      return painting ? `<img class="how" alt="" draggable="false" src="${pictureOf(painting)}">` : '';
    };
    const painting = ability ? paintingFor(ability) : null;
    const named = painting ? formName(painting) : '';
    const what = painting ? `<em>with</em>${how(ability)}<span class="what">${esc(named)}</span>` : '';
    // A person online is shown by their card, with what they did it with under it.
    this.fallenBy.classList.toggle('carded', !!killer?.card);
    this.fallenBy.innerHTML = !killer
      ? ''
      : killer.card
        ? `<em>Defeated by</em>${cardHtml(killer.card, { name: killer.name, cls: 'slim' })}${what ? `<span class="with">${what}</span>` : ''}`
        : `<em>Defeated by</em>${who(killer)}${what}`;
    this.fallenRecap.innerHTML = harm.length
      ? `<em>Harm taken</em>${harm.map((h) => `<div class="row">${who(h.who)}${how(h.ability)}<b>${Math.round(h.total)}</b></div>`).join('')}`
      : '';
  }

  /**
   * The player was hurt, by a blow of `strength` 0 to 1. `from` is where in the world it came from, or null if
   * that is not known. The chevron that points there follows it as the player turns, and a heavier blow draws a
   * sharper, brighter one. A second blow from about the same place renews its chevron instead of drawing another.
   */
  hurt(from: { x: number; z: number } | null, strength: number): void {
    this.hurt_ = Math.min(1, Math.max(this.hurt_, 0.35 + strength * 0.65));
    if (from === null) return;
    const near = this.hurtArcs.find((a) => a.life > 0 && Math.hypot(a.x - from.x, a.z - from.z) < 2.5);
    const arc = near ?? this.hurtArcs.reduce((a, b) => (a.life <= b.life ? a : b));
    arc.strength = near ? Math.max(near.strength, strength) : strength;
    arc.life = 1;
    arc.x = from.x;
    arc.z = from.z;
    const clamped = Math.min(1, arc.strength * 1.6);
    arc.el.style.setProperty('--hurt-scale', `${(0.86 + clamped * 0.34).toFixed(3)}`);
    arc.el.classList.toggle('heavy', arc.strength >= 0.45);
    this.pointArc(arc);
  }

  /** Where the player stands and which way they face, given every frame so the arcs keep pointing true. */
  facing(x: number, z: number, yaw: number): void {
    this.facing_.x = x;
    this.facing_.z = z;
    this.facing_.yaw = yaw;
  }

  private pointArc(arc: Hud['hurtArcs'][number]): void {
    const f = this.facing_;
    arc.el.style.transform = `rotate(${bearingTo(arc.x, arc.z, f.x, f.z, f.yaw).toFixed(4)}rad)`;
  }

  /** A button was pressed that could not be used yet: it gives a short shake and a red edge. */
  denied(slot: DenySlot): void {
    this.replay(slot === 'ult' ? this.ult : this.tiles[slot].el, 'denied');
    this.onCue?.('cooldown-denied');
  }

  /** Labels each ability with the key the player has put it on, after the keys change. */
  showKeys(): void {
    const label: Record<string, Action> = { q: 'q', f: 'f', alt: 'alt', primary: 'fire' };
    for (const [slot, action] of Object.entries(label)) {
      const key = this.hud.querySelector<HTMLElement>(`.tile[data-slot="${slot}"] .key`);
      if (key) key.textContent = firstKey(this.settings.keys, action, true);
    }
    this.ult.querySelector<HTMLElement>('.key')!.textContent = firstKey(this.settings.keys, 'ult', true);
    const storeKbd = this.storePillEl.querySelector('kbd');
    if (storeKbd) storeKbd.textContent = firstKey(this.settings.keys, 'itemStore', true);
    const swapKbd = this.swapPillEl.querySelector('kbd');
    if (swapKbd) swapKbd.textContent = firstKey(this.settings.keys, 'heroSwap', true);
    this.hintText = '';
  }

  /**
   * Keeps the display's corners within the middle of a screen wider than the width chosen in the settings,
   * and draws it at the size chosen there (cues.ts hudScale). The whole display is zoomed by that much, so the
   * inset is given in its zoomed pixels; what sits on the world or round the crosshair is zoomed back, and the
   * words in the middle of the screen zoomed to their own size (hud.css).
   * Cheap to call every frame: it only touches the page when the screen or a setting changes.
   */
  fit(width: number, height: number): void {
    const key = `${width}x${height}:${this.settings.hudWidth}:${this.settings.hudSize}`;
    if (key === this.fitFor) return;
    this.fitFor = key;
    this.inset = hudInset(width, height, this.settings.hudWidth);
    const scale = hudScale(width, height, this.settings.hudSize, this.settings.hudWidth);
    this.hud.style.setProperty('--hud-size', `${scale.size}`);
    this.hud.style.setProperty('--hud-words', `${scale.words}`);
    this.hud.classList.toggle('short', scale.lines < 3);
    this.hud.style.setProperty('--inset', `${(this.inset / scale.size).toFixed(2)}px`);
  }

  /** Shows the scoreboard over the match, or takes it down with null. Cheap to call every frame. */
  setBoard(board: Board | null): void {
    const html = board
      ? `<div class="b-head"><b class="b-title">${esc(board.title)}</b><span class="b-score"><b>${board.ours}</b> to <b>${board.theirs}</b></span><span class="b-goal">${esc(board.goal)}</span></div>${teamTables(board.rows)}`
      : '';
    if (html === this.boardHtml) return;
    this.boardHtml = html;
    this.boardEl.classList.toggle('hidden', board === null);
    if (board) this.boardEl.innerHTML = html;
  }

  /** Takes down every name and health bar over a head. They are put up again as they are next needed. */
  clearTags(): void {
    for (const tag of this.tags.values()) tag.el.remove();
    this.tags.clear();
  }

  /**
   * Shows a team call's mark (`icon`, markup) over a hero's name for `seconds`, in place of any call shown there.
   * `kind` colours it. Nothing if the hero carries no tag.
   */
  tagCall(id: number, icon: string, kind: string, seconds: number): void {
    const tag = this.tags.get(id);
    if (!tag) return;
    tag.said?.el.remove();
    const el = document.createElement('i');
    el.className = `said call-${kind}`;
    el.innerHTML = icon;
    tag.el.appendChild(el);
    tag.said = { el, life: seconds };
  }

  /** Clears away everything that belonged to the last sitting of play. */
  clearWorld(): void {
    this.clearTags();
    for (const f of this.floaters) {
      f.age = 9;
      f.el.style.opacity = '0';
    }
    this.mendAge = 9;
    this.mend.style.opacity = '0';
    // A notice belongs to the match it was given in: one left over must not greet the next room.
    this.noticeTimer = 0;
    this.noticeEl.classList.remove('show');
    for (const line of this.feedLines) line.el.remove();
    this.feedLines.length = 0;
    this.recent.length = 0;
    this.total = this.defeated = 0;
    this.recentHealing.length = 0;
    this.healingTotal = this.shieldTotal = 0;
    // And the readout is written afresh on the very next frame: it is only written a few times a second, and the
    // last sitting's numbers stood in the yard for the first fifth of a second of the next.
    this.statTimer = 0;
    this.practice.classList.remove('mending');
    this.hurt_ = 0;
    for (const arc of this.hurtArcs) {
      arc.life = 0;
      arc.el.style.opacity = '0';
    }
    this.toast.classList.remove('show');
    this.callout.classList.remove('show');
    this.heraldEl.classList.remove('show');
    this.setObjective(null);
  }

  private replay(el: Element, cls: string): void {
    el.classList.remove(cls);
    // Reading a layout value makes the browser restart the animation.
    void (el as HTMLElement).offsetWidth;
    el.classList.add(cls);
  }

  fired(kick?: number): void {
    this.cross.classList.add('fired');
    this.firedTimer = 0.05;
    this.crossBloom = addCrossBloom(this.crossBloom, kick);
    this.applyCrossBloom();
  }

  private applyCrossBloom(): void {
    const r = crossRadius(this.crossBloom).toFixed(2);
    if (this.crossRing) this.crossRing.setAttribute('r', r);
    if (this.crossRingShadow) this.crossRingShadow.setAttribute('r', r);
    const scale = `scale(${crossLineScale(this.crossBloom).toFixed(3)})`;
    if (this.crossLines) this.crossLines.style.transform = scale;
    if (this.crossLinesShadow) this.crossLinesShadow.style.transform = scale;
  }

  /** Pulses a subtle emerald heal halo on the crosshair when healing lands. */
  healFlare(): void {
    this.mendRingTimer = 0.28;
    this.cross.classList.add('mending');
  }

  /**
   * The player's blow landed. `amount` sets how hard the mark at the crosshair pops: heavy blows pop larger.
   * `on` says what it landed on: a body, a shield over one (pale blue), a wall (dull gold), or someone who could
   * not be hurt just then (grey, ringed).
   */
  hit(killed: boolean, amount = 0, on: HitOn = 'body', opts?: { crit?: boolean; shieldBreak?: boolean }): void {
    this.hitmark.classList.toggle('kill', killed);
    const crit = !killed && on === 'body' && (opts?.crit === true || amount >= 450);
    const broken = !killed && opts?.shieldBreak === true;
    this.hitmark.classList.toggle('crit', crit);
    this.hitmark.classList.toggle('break', broken);
    for (const kind of ['ward', 'wall', 'immune'] as const) this.hitmark.classList.toggle(kind, !killed && !broken && on === kind);
    this.hitAge = 0;
    this.hitKill = killed;
    this.hitSize = killed ? 1 : (crit || broken ? 1.12 : 0.88) + Math.min(0.5, amount / 900);
  }

  /** The player defeated `what`. Only a dummy counts toward the practice yard's "Dummies defeated" and flashes the small toast (hero eliminations use the unified ImpactHud ticker). */
  kill(what: string, dummy = false): void {
    if (dummy) {
      this.defeated++;
      this.toast.innerHTML = `<b>Defeated</b> ${esc(what)}`;
      this.replay(this.toast, 'show');
    }
  }

  /** Triggered when the player earns a chunk of Credits (e.g. elimination, assist, objective capture). */
  creditGain(amount: number, reason = ''): void {
    if (amount <= 0) return;
    this.creditPopEl.textContent = reason ? `+${Math.round(amount)} CR · ${reason}` : `+${Math.round(amount)} CR`;
    this.replay(this.creditPopEl, 'show');
  }

  /** The player helped bring down a foe someone else finished. `what` is the fallen foe's name. */
  assist(what: string): void {
    this.toast.innerHTML = `<b class="assist">Assist</b> ${esc(what)}`;
    this.replay(this.toast, 'show');
  }

  ultReady(): void {
    this.callout.textContent = `${this.ultName} is ready`;
    this.replay(this.callout, 'show');
    this.onCue?.('ult-ready');
  }

  /** A short message at the top of the screen. */
  notice(text: string, seconds = 5): void {
    this.noticeEl.textContent = text;
    this.noticeEl.classList.add('show');
    this.noticeTimer = seconds;
  }

  ready(slot: 'alt' | 'q' | 'f'): void {
    this.replay(this.tiles[slot].el, 'ready');
    this.onCue?.('ability-ready');
  }

  /** Waits wiped at a stroke, as the rogue's are when her marked foe goes down: those buttons flare up ready. */
  renewed(slots: ReadonlyArray<'alt' | 'q' | 'f'>): void {
    for (const slot of slots) this.replay(this.tiles[slot].el, 'renewed');
    if (slots.length > 0) this.onCue?.('ability-ready');
  }

  /** A number that floats up from a hit. Quick hits on one target add together. */
  damageNumber(
    target: number,
    amount: number,
    pos: THREE.Vector3,
    killed: boolean,
    warded = false,
    opts?: { crit?: boolean; weakpoint?: boolean },
  ): void {
    this.total += amount;
    this.recent.push([this.clock, amount]);
    const f = this.floater(target, amount, pos, 'harm');
    f.killed = killed;
    const isWeak = opts?.weakpoint === true;
    const isCrit = opts?.crit === true;
    if (isWeak || isCrit) {
      f.el.innerHTML = `✦${Math.round(f.amount)}<small>${isWeak ? 'WEAK' : 'CRIT'}</small>`;
    } else {
      f.el.textContent = `${Math.round(f.amount)}`;
    }
    // Harm that a shield soaked up is pale blue: it has not yet reached the body.
    f.el.className = `dmg outlined${killed ? ' kill' : warded ? ' ward' : isWeak ? ' weakpoint' : isCrit ? ' crit' : f.amount >= 600 ? ' big' : ''}`;
    const bonusSize = isWeak ? 10 : isCrit ? 6 : 0;
    f.el.style.fontSize = `${Math.round(23 + bonusSize + Math.min(20, f.amount / 55))}px`;
  }

  /** A green number that floats up from someone the player has healed. Quick heals on one target add together. */
  healNumber(target: number, amount: number, pos: THREE.Vector3): void {
    this.mended(amount, 0);
    this.healFlare();
    const f = this.floater(target, amount, pos, 'heal');
    f.el.textContent = `+${Math.round(f.amount)}`;
    f.el.className = 'dmg outlined heal';
    f.el.style.fontSize = `${Math.round(22 + Math.min(14, f.amount / 70))}px`;
  }

  /** A pale blue number, with the word, that floats up from someone the player has shielded. */
  shieldNumber(target: number, amount: number, pos: THREE.Vector3): void {
    this.mended(0, amount);
    const f = this.floater(target, amount, pos, 'shield');
    f.el.innerHTML = `+${Math.round(f.amount)}<small>shield</small>`;
    f.el.className = 'dmg outlined given';
    f.el.style.fontSize = `${Math.round(21 + Math.min(12, f.amount / 70))}px`;
  }

  /** Healing or a shield the player gave someone else, for the practice readout, which shows them from the first. */
  private mended(healing: number, shield: number): void {
    if (healing > 0) this.recentHealing.push([this.clock, healing]);
    this.healingTotal += healing;
    this.shieldTotal += shield;
    this.practice.classList.add('mending');
  }

  /** A word over the head of someone the player's blow could not hurt just then. */
  immune(target: number, pos: THREE.Vector3): void {
    const f = this.floater(target, 0, pos, 'note');
    f.el.textContent = 'Immune';
    f.el.className = 'dmg outlined note';
    f.el.style.fontSize = '19px';
  }

  /** Health given back to the player themselves, by anyone: a green number that rises beside their own health. */
  healed(amount: number): void {
    // Quick heals add together, as quick hits do.
    const fresh = this.mendAge < 0.45;
    this.mendSum = fresh ? this.mendSum + amount : amount;
    this.mendAge = fresh ? Math.min(this.mendAge, 0.06) : 0;
    this.mend.textContent = `+${Math.round(this.mendSum)}`;
    this.healFlare();
  }

  /** The floating number to write on: the one already rising from this target if it is fresh, else the oldest. */
  private floater(target: number, amount: number, pos: THREE.Vector3, kind: FloatKind): Floater {
    let f = this.floaters.find((x) => x.target === target && x.kind === kind && x.age < 0.45 && !x.killed);
    if (f) {
      f.amount += amount;
      f.age = Math.min(f.age, 0.06);
    } else {
      f = this.floaters.reduce((a, b) => (a.age >= b.age ? a : b));
      f.target = target;
      f.amount = amount;
      f.age = 0;
      // Health rises on one side and harm on the other, so the two never sit on top of each other. A shield
      // given rises on the far side from health given, and a little lower, so the two can be read at once.
      f.drift = kind === 'heal' ? -28 - Math.random() * 22 : kind === 'shield' ? 30 + Math.random() * 18 : kind === 'note' ? 0 : (Math.random() - 0.5) * 46;
      f.pos.copy(pos);
      if (kind === 'shield') f.pos.y -= 0.35;
    }
    f.kind = kind;
    f.killed = false;
    f.life = 0.95;
    return f;
  }

  /**
   * The mark at the crosshair: it pops in large and settles, then fades. A defeat pops larger, turned a little,
   * and lasts longer. Driven from here rather than by CSS, so it keeps the game's time.
   */
  private popHitmark(dt: number): void {
    this.hitAge += dt;
    const life = this.hitKill ? 0.42 : 0.24;
    const t = this.hitAge / life;
    if (t >= 1) {
      if (this.hitmark.style.opacity !== '0') this.hitmark.style.opacity = '0';
      return;
    }
    const settle = this.hitKill ? 0.25 : 0.3;
    const from = this.hitKill ? 2.1 : 1.5, to = this.hitKill ? 1.25 : 1, end = this.hitKill ? 1.1 : 0.92;
    const k = t < settle ? from + (to - from) * (t / settle) : to + (end - to) * ((t - settle) / (1 - settle));
    const turn = this.hitKill ? 8 * Math.max(0, 1 - t / settle) : 0;
    this.hitmark.style.opacity = `${t < settle ? 1 : 1 - (t - settle) / (1 - settle)}`;
    this.hitmark.style.transform = `scale(${(k * (this.hitKill ? 1 : this.hitSize)).toFixed(3)}) rotate(${turn.toFixed(1)}deg)`;
  }

  update(dt: number, s: HudFrame): void {
    this.clock += dt;
    if (this.noticeTimer > 0) {
      this.noticeTimer -= dt;
      if (this.noticeTimer <= 0) this.noticeEl.classList.remove('show');
    }
    if (this.firedTimer > 0) {
      this.firedTimer -= dt;
      if (this.firedTimer <= 0) this.cross.classList.remove('fired');
    }
    if (this.crossBloom > 0) {
      this.crossBloom = stepCrossBloom(this.crossBloom, dt);
      this.applyCrossBloom();
    }
    if (this.mendRingTimer > 0) {
      this.mendRingTimer -= dt;
      if (this.mendRingTimer <= 0) this.cross.classList.remove('mending');
    }
    this.popHitmark(dt);

    // Health, and any shield over it, with dt-driven trailing damage-drain bars.
    if (s.hp !== this.lastHp || s.shield !== this.lastWard) {
      const prevHp = this.lastHp;
      const prevWard = this.lastWard;
      this.lastHp = s.hp;
      this.lastWard = s.shield;
      const frac = s.maxHp > 0 ? Math.max(0, Math.min(1, s.hp / s.maxHp)) : 0;
      const ward = s.maxHp > 0 ? Math.max(0, Math.min(1, s.shield / s.maxHp)) : 0;
      if (prevHp < 0 || frac >= this.hpDrain) {
        this.hpDrain = frac;
        this.hpDrainHold = 0;
      } else if (frac < this.hpFrac) {
        this.hpDrainHold = 0.18;
      }
      if (prevWard < 0 || ward >= this.wardDrain) {
        this.wardDrain = ward;
        this.wardDrainHold = 0;
      } else if (ward < this.wardFrac) {
        this.wardDrainHold = 0.16;
        if (ward <= 0 && prevWard > 0) this.replay(this.hpBar, 'shield-break');
      }
      this.hpFrac = frac;
      this.wardFrac = ward;
      this.hpFill.style.transform = `scaleX(${frac.toFixed(4)})`;
      this.hpWard.style.transform = `scaleX(${ward.toFixed(4)})`;
      this.hpBar.classList.toggle('low', frac < LOW_HEALTH);
      this.hpText.innerHTML = `${Math.ceil(s.hp)}${s.shield > 0 ? ` <em>+${Math.ceil(s.shield)}</em>` : ''} <small>/ ${s.maxHp}</small>`;
    }
    const nextHp = drainStep(this.hpFrac, this.hpDrain, this.hpDrainHold, dt);
    if (nextHp.drain !== this.hpDrain || nextHp.hold !== this.hpDrainHold) {
      this.hpDrain = nextHp.drain;
      this.hpDrainHold = nextHp.hold;
    }
    this.hpGhost.style.transform = `scaleX(${this.hpDrain.toFixed(4)})`;
    const nextWard = drainStep(this.wardFrac, this.wardDrain, this.wardDrainHold, dt);
    if (nextWard.drain !== this.wardDrain || nextWard.hold !== this.wardDrainHold) {
      this.wardDrain = nextWard.drain;
      this.wardDrainHold = nextWard.hold;
    }
    this.hpWardGhost.style.transform = `scaleX(${this.wardDrain.toFixed(4)})`;

    // Being healed: the green number by the player's health pops, rises and fades.
    if (this.mendAge < 1) {
      this.mendAge += dt;
      const t = Math.min(1, this.mendAge);
      this.mend.style.opacity = `${Math.min(1, (1 - t) / 0.3)}`;
      this.mend.style.transform = `translateY(${(-(1 - Math.pow(1 - t, 2)) * 30).toFixed(1)}px) scale(${(1 + Math.max(0, 0.12 - this.mendAge) * 3).toFixed(3)})`;
    }

    // Being hurt: red at the edges of the screen, and an arc toward whoever did it.
    if (this.hurt_ > 0) {
      this.hurt_ = Math.max(0, this.hurt_ - dt * 1.6);
      // With fewer flashes wanted it is softer, but never gone: it says the player is being hurt.
      this.hurtEl.style.opacity = `${this.hurt_ * this.hurt_ * (0.35 + 0.65 * this.settings.flashes)}`;
    }
    for (const arc of this.hurtArcs) {
      if (arc.life <= 0) continue;
      arc.life = Math.max(0, arc.life - dt * 0.9);
      arc.el.style.opacity = `${Math.min(1, arc.life * 1.6)}`;
      this.pointArc(arc);
    }

    // Low health: the edges of the screen beat red like a heart, faster the lower it goes, until healed.
    const share = s.maxHp > 0 ? s.hp / s.maxHp : 1;
    // The beat keeps its own place, so it neither skips nor stumbles as health changes, and starts the moment health is low.
    const rate = lowHealthRate(share);
    if (rate > 0) {
      this.beatAt += dt * rate;
      if (this.beatAt >= 1) {
        this.beatAt %= 1;
        this.onHeartbeat?.(1 - share / LOW_HEALTH, 1 / rate);
      }
    } else this.beatAt = 1;
    const low = lowHealthAt(share, this.beatAt);
    const shown = Math.round(low * 100) / 100;
    if (shown !== this.lowShown) {
      this.lowShown = shown;
      this.lowEl.style.opacity = `${shown}`;
    }
    this.plate.classList.toggle('low', share > 0 && share < LOW_HEALTH);
    if (s.oathMeter !== undefined || s.oathLit !== undefined) {
      this.setOathState(s.oathMeter ?? (s.oathLit ? 100 : 0), Boolean(s.oathLit));
    }
    const oocOn = Boolean(s.oocRegen);
    if (oocOn !== this.lastOocRegen) {
      this.lastOocRegen = oocOn;
      this.plate.classList.toggle('ooc-regen', oocOn);
    }
    const mountedOn = Boolean(s.mounted);
    if (mountedOn !== this.lastMounted) {
      this.lastMounted = mountedOn;
      this.hud.classList.toggle('mounted', mountedOn);
    }
    const inSpawn = Boolean(s.inSpawn);
    if (inSpawn !== this.lastInSpawn) {
      this.lastInSpawn = inSpawn;
      this.hud.classList.toggle('in-spawn', inSpawn);
    }
    if (s.credits !== undefined) {
      const cr = Math.max(0, Math.floor(s.credits));
      if (cr !== this.lastCredits) {
        if (this.lastCredits >= 0 && cr - this.lastCredits >= 40) {
          this.creditGain(cr - this.lastCredits);
        }
        this.lastCredits = cr;
        this.creditsText.textContent = `${cr}`;
        const anyAffordable = inSpawn && canAffordAnyItem(cr, s.items);
        this.storePillEl.classList.toggle('affordable', anyAffordable);
      }
    }
    const itemsKey = ITEM_IDS.map((id) => `${id}:${s.items?.[id] ?? 0}`).join('|');
    if (itemsKey !== this.lastItemsKey) {
      this.lastItemsKey = itemsKey;
      const owned = ITEM_IDS.filter((id) => (s.items?.[id] ?? 0) > 0).slice(0, ITEM_STORE.maxSlots);
      const slots: string[] = [];
      for (let i = 0; i < ITEM_STORE.maxSlots; i++) {
        const id = owned[i];
        if (!id) {
          slots.push('<span class="hud-item-slot"></span>');
        } else {
          const tier = s.items?.[id] ?? 0;
          const color = CATEGORY_COLORS[ITEMS[id].category];
          slots.push(`<span class="hud-item-slot filled" style="--slot-c:${color}" title="${esc(ITEMS[id].name)} ${ROMAN_TIER[tier]}">${ITEM_ICON_SVG[id]}<i>${ROMAN_TIER[tier]}</i></span>`);
        }
      }
      this.itemSlotsEl.innerHTML = slots.join('');
    }

    // Cooldowns.
    for (const slot of ['alt', 'q', 'f'] as const) {
      const t = this.tiles[slot];
      // A button that holds several uses is ready while any is in hand. Its dial turns for the next one coming
      // back, and a small number says how many it has.
      const many = s.chargesMax[slot] > 1;
      const cooling = s.cooldown[slot] > 0;
      const left = many ? s.recharge[slot] : s.cooldown[slot];
      const turning = left > 0 && s.cooldownMax[slot] > 0;
      if (turning) t.el.style.setProperty('--left', `${(left / s.cooldownMax[slot]) * 100}%`);
      if (cooling) {
        const label = left >= 1 ? `${Math.ceil(left)}` : left.toFixed(1);
        if (t.secs.textContent !== label) t.secs.textContent = label;
      }
      if (turning !== t.turning) {
        t.turning = turning;
        if (!turning) t.el.style.setProperty('--left', '0%');
      }
      const held = many ? s.charges[slot] : -1;
      // One more in hand, with others already there: the same small flash as a cooldown ending.
      if (held > t.held && t.held > 0) this.ready(slot);
      if (held !== t.held) {
        t.held = held;
        t.el.classList.toggle('many', many);
        t.count.textContent = many ? `${held}` : '';
      }
      if (cooling !== t.cooling) {
        t.cooling = cooling;
        t.el.classList.toggle('cooling', cooling);
        if (!cooling) this.ready(slot);
      }
    }
    this.tiles.alt.el.classList.toggle('active', s.charging || s.stance === 'shield');
    this.tiles.f.el.classList.toggle('active', s.stance === 'cat' || s.stance === 'mist' || s.stance === 'barrow');
    this.tiles.q.el.classList.toggle('active', s.stance === 'veiled');

    // Lance charge around the crosshair.
    this.cross.classList.toggle('charging', s.charging);
    this.cross.classList.toggle('full', s.charging && s.charge >= 1);
    if (s.charging) this.chargeArc.style.strokeDashoffset = `${CHARGE_CIRCUMFERENCE * (1 - s.charge)}`;

    // The meter that goes with a raised shield, a borrowed shape, or a form that runs on a clock.
    const posed = s.stance !== '' || !!s.timed;
    this.stanceEl.classList.toggle('show', posed);
    if (posed) this.stanceFill.style.transform = `scaleX(${Math.max(0, Math.min(1, s.gauge))})`;

    // Ultimate.
    const ult = Math.floor(s.ult);
    if (ult !== this.lastUlt) {
      this.lastUlt = ult;
      this.ultGauge.style.strokeDashoffset = `${ULT_CIRCUMFERENCE * (1 - ult / 100)}`;
      this.ultPct.innerHTML = `${ult}<small>%</small>`;
      this.ult.classList.toggle('ready', ult >= 100);
    }

    const hint = s.targeting
      ? `${keysHtml(this.settings.keys, 'fire')} call ${this.ultName} &nbsp; ${keysHtml(this.settings.keys, 'alt')} cancel`
      : s.charging && s.charge >= 1
        ? 'Let go to fire'
        : s.ward === 'foe'
          ? "The enemy's gate burns: get out"
          : s.rope
            ? `${keysHtml(this.settings.keys, 'jump')} ride the rope up`
            : s.ward === 'own' && s.hp < s.maxHp
              ? 'Mending at your gate'
              : '';
    if (hint !== this.hintText) {
      this.hintText = hint;
      if (hint) this.hint.innerHTML = hint;
      this.hint.classList.toggle('show', hint !== '');
      this.hint.classList.toggle('warn', s.ward === 'foe' && !s.targeting && !(s.charging && s.charge >= 1));
      this.hint.classList.toggle('mend', s.ward === 'own' && hint === 'Mending at your gate');
    }

    for (let i = this.feedLines.length - 1; i >= 0; i--) {
      const line = this.feedLines[i]!;
      line.life -= dt;
      if (line.life <= 0) {
        line.el.remove();
        this.feedLines.splice(i, 1);
      } else if (line.life < 1) line.el.style.opacity = `${line.life}`;
    }

    // Practice readout, a few times a second.
    this.statTimer -= dt;
    if (this.statTimer <= 0) {
      this.statTimer = 0.2;
      const window = 5;
      while (this.recent.length && this.recent[0]![0] < this.clock - window) this.recent.shift();
      const sum = this.recent.reduce((a, r) => a + r[1], 0);
      const span = this.recent.length ? Math.max(1, Math.min(window, this.clock - this.recent[0]![0])) : 1;
      this.statDps.textContent = `${Math.round(sum / span)}`;
      this.statTotal.textContent = this.total.toLocaleString('en-US');
      this.statDefeated.textContent = `${this.defeated}`;
      while (this.recentHealing.length && this.recentHealing[0]![0] < this.clock - window) this.recentHealing.shift();
      const mend = this.recentHealing.reduce((a, r) => a + r[1], 0);
      const mendSpan = this.recentHealing.length ? Math.max(1, Math.min(window, this.clock - this.recentHealing[0]![0])) : 1;
      this.statHps.textContent = `${Math.round(mend / mendSpan)}`;
      this.statHealed.textContent = this.healingTotal.toLocaleString('en-US');
      this.statShielded.textContent = this.shieldTotal.toLocaleString('en-US');
    }
  }

  /**
   * Compact AAA telemetry pill (`FPS · MS · PKT`) in the top-left corner.
   * Backward-compatible with 1- and 2-argument callers; stays visible when `showFps` is enabled (`fps !== null`)
   * OR network warning thresholds trigger (`pingMs >= 100/180`, `lossPct >= 2/5`, `jitterMs >= 25/50`).
   */
  setFps(fps: number | null, pingMs: number | null = null, net?: TelemetryNet | null): void {
    const view = telemetryState(fps, pingMs, net);
    if (this.fpsEl.textContent !== view.text) this.fpsEl.textContent = view.text;
    const level = view.show ? view.level : '';
    if (this.fpsEl.dataset.level !== level) this.fpsEl.dataset.level = level;
  }

  /**
   * A warning in the corner while the connection to the match server is the trouble (src/client/net/linkWatch.ts),
   * or nothing. A stalled link shows one bar in red; an unsteady or slow one, two in amber.
   */
  setLink(warning: { trouble: 'stalled' | 'unsteady' | 'slow'; text: string } | null): void {
    const trouble = warning?.trouble ?? '';
    if (this.linkEl.dataset.trouble !== trouble) this.linkEl.dataset.trouble = trouble;
    const text = warning?.text ?? '';
    if (this.linkText.textContent !== text) this.linkText.textContent = text;
  }

  /**
   * The named place on the map the player is in, or null off any (the practice yard). `side` says whose end of the
   * map it is at, for the first word's colour: the player's own team's, the enemy's, or nobody's. A new place's name
   * is lit up for a moment as the player comes into it.
   */
  setPlace(place: { title: string; side: 'friend' | 'foe' | 'none' } | null): void {
    const key = place ? `${place.side}:${place.title}` : '';
    if (key === this.placeShown) return;
    const was = this.placeShown;
    this.placeShown = key;
    if (!place) {
      this.placeEl.classList.remove('shown', 'fresh');
      return;
    }
    const space = place.title.indexOf(' ');
    const [first, rest] = place.side === 'none' || space < 0 ? ['', place.title] : [place.title.slice(0, space), place.title.slice(space)];
    this.placeText.replaceChildren();
    if (first) {
      const b = document.createElement('b');
      b.className = place.side;
      b.textContent = first;
      this.placeText.append(b);
    }
    this.placeText.append(rest);
    this.placeEl.classList.add('shown');
    // Lit up when the player walks into it, not when the match opens on it.
    if (was) this.replay(this.placeEl, 'fresh');
  }

  /**
   * Puts a mark that points the way to `at` where it is on the screen, or at the edge on its side when it is out
   * of sight, with how far off it is under it. False, and left where it was, when it is near enough to need none.
   */
  private pointWay(at: THREE.Vector3, camera: THREE.PerspectiveCamera, width: number, height: number, mark: HTMLElement, text: HTMLElement, point: { x: number; y: number; edge: boolean }, label: string): boolean {
    this.tmp.copy(at).applyMatrix4(camera.matrixWorldInverse);
    const away = this.tmp.length();
    // Close by, the thing itself is mark enough.
    if (away <= 11) return false;
    const behind = this.tmp.z > -0.3;
    // Something behind the eye is pointed to by the way round to it, pushed out to the edge.
    if (behind) this.tmp.z = -0.3;
    this.tmp.applyMatrix4(camera.projectionMatrix);
    let x = this.tmp.x, y = -this.tmp.y;
    const reach = Math.max(Math.abs(x) / 0.9, Math.abs(y) / 0.8);
    const off = behind || reach > 1;
    if (off) {
      const k = 1 / Math.max(reach, 1e-3);
      x *= k;
      y *= k;
      if (behind) y = Math.max(y, 0.5);
      // On the left it keeps above the team's calls (calls/view.ts).
      if (x < -0.6) y = Math.min(y, 0.2);
      // Out of sight, it waits at the side of the display rather than the far edge of a wide screen.
      x *= width > 0 ? 1 - (2 * this.inset) / width : 1;
    }
    point.x = (x * 0.5 + 0.5) * width;
    point.y = (y * 0.5 + 0.5) * height;
    point.edge = off;
    mark.classList.toggle('edge', off);
    if (off) mark.style.setProperty('--way-ang', `${edgeAngle(point.x, point.y, width, height).toFixed(3)}rad`);
    mark.style.transform = `translate(${point.x.toFixed(1)}px, ${point.y.toFixed(1)}px)`;
    const metres = `${label}${Math.round(away)} m`;
    if (text.textContent !== metres) text.textContent = metres;
    return true;
  }

  /** Places damage numbers, health bars and names over the 3D view. */
  updateWorld(dt: number, camera: THREE.PerspectiveCamera, width: number, height: number, tagged: ReadonlyArray<{ tag: TagFrame }>): void {
    this.fit(width, height);
    let depth = 0;
    const project = (pos: THREE.Vector3): boolean => {
      this.tmp.copy(pos).applyMatrix4(camera.matrixWorldInverse);
      if (this.tmp.z > -0.3) return false;
      depth = -this.tmp.z;
      this.tmp.applyMatrix4(camera.projectionMatrix);
      this.tmp.x = (this.tmp.x * 0.5 + 0.5) * width;
      this.tmp.y = (-this.tmp.y * 0.5 + 0.5) * height;
      return true;
    };

    for (const f of this.floaters) {
      if (f.age >= f.life) {
        if (f.el.style.opacity !== '0') f.el.style.opacity = '0';
        continue;
      }
      f.age += dt;
      const t = f.age / f.life;
      if (t >= 1 || !project(f.pos)) {
        f.el.style.opacity = '0';
        continue;
      }
      const pop = 1 + Math.max(0, 0.12 - f.age) * 5;
      const rise = (1 - Math.pow(1 - t, 2)) * 62;
      f.el.style.opacity = `${Math.min(1, (1 - t) / 0.3)}`;
      const x = Math.min(width - 50, Math.max(50, this.tmp.x + f.drift * (0.4 + t)));
      const y = Math.min(height - 40, Math.max(96, this.tmp.y)) - rise;
      f.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${pop})`;
    }

    // The mark that points the way to what is being fought over. Off screen, it sits at the edge on that side.
    const wayShown = this.wayOn && this.pointWay(this.wayAt, camera, width, height, this.waymark, this.wayText, this.wayPoint, '');
    if (wayShown !== this.wayShown) {
      this.wayShown = wayShown;
      this.waymark.classList.toggle('show', wayShown);
    }
    // And, in a ring's last seconds, a hollow one to where it goes next.
    const nextShown = this.nextOn && this.pointWay(this.nextAt, camera, width, height, this.nextMark, this.nextText, this.nextPoint, 'Next · ');
    if (nextShown !== this.nextShown) {
      this.nextShown = nextShown;
      this.nextMark.classList.toggle('show', nextShown);
    }

    // Tags are placed in two passes: first where each head is, then lifted clear of one another where heads
    // crowd together, the one being looked at and the nearest keeping their places.
    const placing = this.placing;
    placing.length = 0;
    for (const { tag: frame } of tagged) {
      let tag = this.tags.get(frame.id);
      if (!tag) {
        const el = document.createElement('div');
        el.className = `mark${frame.side ? ` ${frame.side}` : ''}${frame.count !== undefined ? ' counted' : ''}`;
        const shown = frame.label !== undefined ? esc(frame.label) : frame.name ? shortName(frame.name) : '';
        const initialKind = tagMarkerKind(frame);
        const shapeHtml = `<i class="tag-shape" aria-hidden="true">${initialKind ? renderMarkerSvg(initialKind, { size: 14 }) : ''}</i>`;
        el.innerHTML = `${shown ? `<span class="outlined">${shown}</span>` : ''}${shapeHtml}<div class="tag${frame.tough ? ' tough' : ''}"><u></u><i></i><b></b></div>${frame.count !== undefined ? '<em class="outlined"></em>' : ''}`;
        el.style.display = 'none';
        this.tagLayer.appendChild(el);
        const bar = el.querySelector('.tag') as HTMLElement;
        // A name's width is guessed from its letters, so nothing is measured while drawing.
        const barHalf = frame.side ? 43 : frame.tough ? 48 : 37;
        const half = shown ? Math.max(barHalf, (frame.label ?? shortName(frame.name ?? '')).length * 4.75) : barHalf;
        const count = el.querySelector('em');
        const shapeEl = el.querySelector<HTMLElement>('.tag-shape');
        tag = {
          el,
          ghost: bar.children[0] as HTMLElement,
          fill: bar.children[1] as HTMLElement,
          ward: bar.children[2] as HTMLElement,
          shown: false,
          half,
          named: !!shown,
          lift: 0,
          count,
          said: null,
          burning: false,
          shapeEl,
          shapeKind: initialKind,
          bounty: false,
        };
        this.tags.set(frame.id, tag);
      }
      if (tag.said) {
        tag.said.life -= dt;
        if (tag.said.life <= 0) {
          tag.said.el.remove();
          tag.said = null;
        } else if (tag.said.life < 0.4) tag.said.el.classList.add('going');
      }
      const visible = frame.show && project(frame.pos);
      if (visible !== tag.shown) {
        tag.shown = visible;
        tag.el.style.display = visible ? '' : 'none';
        tag.lift = -1;
      }
      if (!visible) continue;
      // Far off, a tag shrinks and drops its name, unless it is the one being looked at.
      const size = Math.min(1, Math.max(0.5, 13 / depth));
      const aimed = Math.hypot(this.tmp.x - width / 2, this.tmp.y - height / 2) < Math.min(width, height) * 0.14;
      const far = depth > 20 && !aimed;
      placing.push({ tag, x: this.tmp.x, y: this.tmp.y, depth, size, aimed, far });
      const scale = `scaleX(${Math.max(0, frame.fraction)})`;
      if (tag.fill.style.transform !== scale) tag.fill.style.transform = tag.ghost.style.transform = scale;
      const ward = `scaleX(${Math.min(1, Math.max(0, frame.shield ?? 0))})`;
      if (tag.ward && tag.ward.style.transform !== ward) tag.ward.style.transform = ward;
      if (tag.count && frame.count !== undefined && tag.count.textContent !== frame.count) tag.count.textContent = frame.count;
      tag.el.classList.toggle('frozen', frame.frozen);
      const burning = frame.burning === true;
      if (burning !== tag.burning) {
        tag.burning = burning;
        tag.el.classList.toggle('burning', burning);
      }
      const bounty = frame.bounty === true || (frame.side === 'foe' && burning);
      if (bounty !== tag.bounty) {
        tag.bounty = bounty;
        tag.el.classList.toggle('bounty', bounty);
      }
      const wantShape = tagMarkerKind(frame);
      if (wantShape !== tag.shapeKind) {
        tag.shapeKind = wantShape;
        if (tag.shapeEl) tag.shapeEl.innerHTML = wantShape ? renderMarkerSvg(wantShape, { size: 14 }) : '';
      }
    }
    placing.sort((a, b) => (a.aimed === b.aimed ? a.depth - b.depth : a.aimed ? -1 : 1));
    const boxes = placing.map((p) => ({ x: p.x, y: p.y, half: p.tag.half * p.size, up: (p.tag.named && !p.far ? 22 : 2) * p.size, down: (p.tag.count && !p.far ? 24 : 9) * p.size }));
    const lifts = declutter(boxes, TAG_LIFT);
    for (let i = 0; i < placing.length; i++) {
      const p = placing[i]!;
      const want = Math.max(0, lifts[i]!);
      // A tag that has just come into view goes straight to its place.
      p.tag.lift = p.tag.lift < 0 ? want : p.tag.lift + (want - p.tag.lift) * Math.min(1, dt * 14);
      p.tag.el.style.transform = `translate(${p.x.toFixed(1)}px, ${(p.y - p.tag.lift).toFixed(1)}px) scale(${p.size.toFixed(3)})`;
      p.tag.el.classList.toggle('far', p.far);
      // A tag with no room left above the crowd keeps its bar but lets its name go.
      p.tag.el.classList.toggle('crowded', lifts[i] === -1);
    }

    // The objective's mark steps back where it would cover the fight: by the crosshair, or over a hero's tag.
    // At the edge of the screen it is in nobody's way.
    let dim = false;
    if (this.wayShown && !this.wayPoint.edge) {
      for (let i = 0; i < boxes.length; i++) boxes[i]!.y -= placing[i]!.tag.lift;
      dim = wayGives(this.wayPoint, width, height, boxes);
    }
    if (dim !== this.wayDim) {
      this.wayDim = dim;
      this.waymark.classList.toggle('dim', dim);
    }
  }
}
