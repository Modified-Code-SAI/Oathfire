// The on-screen display: crosshair, hit confirms, health, the five abilities,
// damage numbers, target health bars and the start / pause menu.

import './hud.css';
import * as THREE from 'three';
import { ABILITY_SLOTS, type AbilitySlot, type Body, type Build, HERO_DATA, HERO_IDS, HERO_NAMES, type HeroId, ROLE_NAMES, type Role, STANDARD_BUILD, abilityText, heroName } from '../../sim/data';
import { BuildScreen } from '../builds/screen';
import type { AccountView } from '../account/account';
import { Builds, type Earned } from '../builds/store';
import { type TeamLine, tidyRoom } from '../match/online';
import type { Difficulty, Game, Mode, Quality, Settings } from '../settings';
import { TALLY_KEYS, type Tally } from '../../sim/tally';
import { HERO_COLORS, ROLE_MARKS, abilityPicture, pictureOf } from './icons';
import { type DenySlot, type HudWidth, LOW_HEALTH, bearingTo, declutter, formName, hudInset, lowHealthGlow, paintingFor } from './cues';

const INK = '#140e0a';

const svg = (body: string, cls = ''): string => `<svg class="${cls}" viewBox="0 0 48 48" aria-hidden="true">${body}</svg>`;

/** The key for each of a hero's five buttons, as the menu names it. */
const KEYS: Record<AbilitySlot, string> = {
  primary: '<kbd>Left mouse</kbd>',
  alt: '<kbd>Right mouse</kbd>',
  q: '<kbd>Q</kbd>',
  f: '<kbd>F</kbd> or <kbd>Shift</kbd>',
  ult: '<kbd>E</kbd>',
};

/** The heroes' pictures, taken from their own models by `tools/portraits`. A face for each button, and a tall one for the hero chosen. */
const PICTURES = `${import.meta.env.BASE_URL}assets/portraits/`;
const facePicture = (hero: HeroId, body: Body): string => `${PICTURES}${hero}_${body}_face.webp`;
const tallPicture = (hero: HeroId, body: Body): string => `${PICTURES}${hero}_${body}.webp`;

/** Points a picture at a file, leaving it alone if it shows that one already. */
const show = (image: HTMLImageElement, file: string): void => {
  if (image.getAttribute('src') !== file) image.src = file;
};

/** The maps an objective match can be played on, as the menu shows them. Each has a small picture in assets/maps. */
const MAP_CARDS: ReadonlyArray<{ id: string; name: string; line: string }> = [
  { id: 'vowbridge', name: 'Vowbridge', line: 'A town on a great stone bridge.' },
  { id: 'bellgarth', name: 'Bellgarth', line: 'An abbey on a vine hill.' },
  { id: 'harrowmill', name: 'Harrowmill', line: 'A mill among the wheat.' },
  { id: 'fanewood', name: 'Fanewood', line: 'An old temple in a beech wood.' },
];
const mapPicture = (id: string): string => `${import.meta.env.BASE_URL}assets/maps/${id}.webp`;

/** Makes a piece of text safe to put inside markup. Names typed by other players pass through here. */
const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A hero's given name: what is shown over their head. */
const shortName = (name: string): string => esc(name.split(' ')[0]!);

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
}

/** One hero's line on the scoreboard, and in the table shown when a match ends. */
export interface ResultRow extends Tally {
  name: string;
  role: Role;
  friend: boolean;
  you: boolean;
  /** True while the hero is down, waiting to come back. */
  down?: boolean;
  /**
   * The hero's ultimate charge, 0 to 100, shown on the scoreboard during play so a team can line its ultimates up.
   * Null for a foe, whose charge is not the player's to know; left out of the table shown when a match ends.
   */
  ult?: number | null;
}

/** What a blow of the player's landed on, for the mark at the crosshair. */
export type HitOn = 'body' | 'ward' | 'wall' | 'immune';

/** One hero named in the list of who defeated whom. */
export interface FeedHero {
  name: string;
  hero: HeroId;
  body: Body;
  /** True for the player's own team. */
  friend: boolean;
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

/** The scoreboard's columns: what each is called, over the numbers in `TALLY_KEYS` order. */
const TALLY_HEADS: Record<keyof Tally, string> = {
  defeats: 'Defeats',
  assists: 'Assists',
  falls: 'Falls',
  damage: 'Damage',
  healing: 'Healing',
  shielded: 'Shielded',
};

const whole = (n: number): string => Math.round(n).toLocaleString('en-US');

/**
 * Both teams' tables, the player's own first: a line for each hero with what they have done. The best number
 * in each column is picked out in gold, except falls, where most is not best.
 */
const teamTables = (rows: readonly ResultRow[]): string => {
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
  const row = (r: ResultRow): string =>
    `<div class="row${r.you ? ' you' : ''}${r.down ? ' down' : ''}">${svg(ROLE_MARKS[r.role])}<span>${esc(r.name)}${r.you ? ' (you)' : ''}</span>${ult(r)}${TALLY_KEYS.map((key) => `<b class="${best.get(key) === r[key] ? 'best' : ''}">${whole(r[key])}</b>`).join('')}</div>`;
  const side = (friend: boolean): string =>
    `<div class="team ${friend ? 'friend' : 'foe'}"><div class="row top"><span>${friend ? 'Your team' : 'Enemy team'}</span>${ults ? `<b>${friend ? 'Ultimate' : ''}</b>` : ''}${TALLY_KEYS.map((key) => `<b>${TALLY_HEADS[key]}</b>`).join('')}</div>${rows.filter((r) => r.friend === friend).map(row).join('')}</div>`;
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
  /** How many of the player's team and of the enemy stand at it, shown as marks at each end of the bar. Null for none. */
  here?: readonly [number, number] | null;
}

export interface MatchResult {
  outcome: 'won' | 'lost' | 'draw';
  ours: number;
  theirs: number;
  rows: ResultRow[];
  /** A line under the score, such as when the next match starts. */
  note?: string;
  /** What the button beside the score says. "Play again" if left out. */
  again?: string;
}

interface Floater {
  el: HTMLDivElement;
  target: number;
  amount: number;
  age: number;
  life: number;
  pos: THREE.Vector3;
  drift: number;
  killed: boolean;
  /** True for health given back, shown in green with a plus, apart from the harm done to the same target. */
  heal: boolean;
  /** True for a word rather than a number ("Immune"), kept apart from both. */
  note: boolean;
}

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

export interface HudCallbacks {
  onPlay(): void;
  onSettings(settings: Settings, changed: keyof Settings): void;
  onSoundTest(): void;
  /** The player picked a different mode, hero, version or build in the menu, or typed a room code. The choice is already in the settings, or in the builds. */
  onChoice(): void;
  /** Something in the menu was pointed at, pressed, or a hero picked, for the menu's small sounds. */
  onUi?(what: 'hover' | 'press' | 'pick'): void;
  /** The player pressed Sign in or Sign out, or is about to ('ready': the pointer came onto the button). */
  onAccount?(what: 'in' | 'out' | 'ready'): void;
}

/** Google's mark, which their sign-in buttons carry. */
const GOOGLE_MARK = '<svg class="g" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';


const ULT_CIRCUMFERENCE = 2 * Math.PI * 44;
const CHARGE_CIRCUMFERENCE = 2 * Math.PI * 21;

export class Hud {
  private readonly hud: HTMLDivElement;
  private readonly menu: HTMLDivElement;
  private readonly cross: HTMLElement;
  private readonly hitmark: HTMLElement;
  private readonly chargeArc: SVGCircleElement;
  private readonly hint: HTMLElement;
  private readonly toast: HTMLElement;
  private readonly callout: HTMLElement;
  private readonly hpBar: HTMLElement;
  private readonly hpFill: HTMLElement;
  private readonly hpGhost: HTMLElement;
  private readonly hpWard: HTMLElement;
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
  private readonly noticeEl: HTMLElement;
  private noticeTimer = 0;
  private readonly practice: HTMLElement;
  private readonly statDps: HTMLElement;
  private readonly statTotal: HTMLElement;
  private readonly statDefeated: HTMLElement;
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
  private readonly heraldEl: HTMLElement;
  private readonly waymark: HTMLElement;
  private readonly wayText: HTMLElement;
  private readonly gamesRow: HTMLElement;
  private readonly mapsRow: HTMLElement;
  /** Where the mark that points to the objective is to be put, in the world. */
  private readonly wayAt = new THREE.Vector3();
  private wayOn = false;
  private wayShown = false;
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
  private readonly playButton: HTMLButtonElement;
  private readonly foot: HTMLElement;
  private readonly soundState: HTMLElement;
  private readonly result: HTMLElement;
  private readonly boardEl: HTMLElement;
  private boardHtml = '';
  private readonly heroName: HTMLElement;
  private readonly heroLine: HTMLElement;
  private readonly controls: HTMLElement;
  private readonly portrait: HTMLImageElement;
  private readonly onlineRow: HTMLElement;
  private readonly nameBox: HTMLInputElement;
  private readonly roomBox: HTMLInputElement;
  private readonly roomLine: HTMLElement;
  private readonly roomTag: HTMLElement;
  private readonly teamRow: HTMLElement;
  private readonly teamButtons: HTMLButtonElement[];
  private readonly kindRow: HTMLElement;
  /** Who is on each team of the room being played in, and the team the player is on or has asked for. */
  private teamView: { lines: TeamLine[]; asked: number } | null = null;
  /** A team clicked in the menu and not yet played on, or null. */
  private pickedTeam: number | null = null;
  private readonly accountEl: HTMLElement;
  private readonly accountWho: HTMLElement;
  private readonly accountButton: HTMLButtonElement;
  private readonly accountLine: HTMLElement;
  /** Puts every setting's control back in step with the settings, after the account changed some. */
  private readonly settingShows: Array<() => void> = [];
  /** The room being played in, or '' when not in one. */
  private inRoom = '';
  /** What the room being played in plays, in words: "Ember Run on Vowbridge". */
  private roomAbout = '';
  private busy = false;
  private busyLabel = '';
  private ready_ = false;
  private action = 'Play';
  private readonly buildScreen: BuildScreen;
  private readonly tmp = new THREE.Vector3();
  private firedTimer = 0;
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
  private clock = 0;
  private statTimer = 0;

  constructor(
    root: HTMLElement,
    private readonly settings: Settings,
    private readonly callbacks: HudCallbacks,
    /** The form the player carries on each button of each hero. */
    private readonly builds: Builds = new Builds(null),
  ) {
    const heroButton = (id: HeroId): string => {
      const hero = HERO_DATA[id];
      return `<button type="button" class="hero" data-hero="${id}" style="--hero:${HERO_COLORS[id][0]}"><img class="face" alt="" draggable="false">${svg(ROLE_MARKS[hero.role], 'role')}<b>${hero.archetype}</b><span>${ROLE_NAMES[hero.role]}</span></button>`;
    };
    root.innerHTML = `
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
            <circle class="ring-shadow" cx="40" cy="40" r="9"/>
            <circle class="ring" cx="40" cy="40" r="9"/>
            <circle class="dot" cx="40" cy="40" r="2.1"/>
          </svg>
          <svg class="hitmark" viewBox="0 0 36 36"><circle class="nohit" cx="18" cy="18" r="15.6"/><path d="M5 5l7 7M31 5l-7 7M5 31l7-7M31 31l-7-7" stroke="${INK}" style="stroke:${INK};stroke-width:5.2"/><path d="M5 5l7 7M31 5l-7 7M5 31l7-7M31 31l-7-7"/></svg>
        </div>
        <div class="stance"><i></i></div>
        <div class="hint"></div>
        <div class="toast outlined"></div>
        <div class="callout outlined"></div>
        <div class="fps outlined"></div>
        <div class="notice"></div>
        <div class="practice">
          <h3>Practice</h3>
          <div><span>Damage per second</span><b class="s-dps">0</b></div>
          <div><span>Total damage</span><b class="s-total">0</b></div>
          <div><span>Dummies defeated</span><b class="s-defeated">0</b></div>
        </div>
        <div class="match">
          <div class="side ours"><span>Your team</span><b class="s-ours">0</b></div>
          <div class="mid"><b class="s-clock">0:00</b><span class="s-goal"></span><span class="s-room"></span></div>
          <div class="side theirs"><b class="s-theirs">0</b><span>Enemy</span></div>
        </div>
        <div class="objective hidden">
          <div class="o-top"><b class="o-what"></b><span class="o-clock"></span></div>
          <div class="o-mid"><span class="o-here friend"></span><div class="o-bar"><i></i></div><span class="o-here foe"></span></div>
          <div class="o-note"></div>
        </div>
        <div class="herald outlined"><b></b><span></span></div>
        <div class="waymark"><i></i><span class="outlined"></span></div>
        <div class="feed"></div>
        <div class="board tally hidden"></div>
        <div class="fallen"><b class="outlined">You have fallen</b><div class="by"></div><div class="recap"></div><span class="back outlined"></span></div>
        <div class="plate">
          <div class="who outlined"><span class="name"></span><span class="role"></span></div>
          <div class="hp outlined"></div>
          <div class="mend outlined"></div>
          <div class="bar"><div class="ghost"></div><div class="fill"></div><div class="ward"></div><div class="ticks"></div></div>
        </div>
        <div class="ult">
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
      </div>
      <div class="menu">
        <div class="card">
          <div class="head">
            <h1>Oathfire</h1>
            <p class="tag-line">The Proving Yard</p>
          </div>
          <div class="account hidden">
            <div class="a-row"><span class="a-who"></span><button type="button" class="a-btn"></button></div>
            <p class="a-line"></p>
          </div>
          <div class="result hidden"></div>
          <div class="modes">
            <button type="button" data-mode="skirmish"><b>Match against bots</b><span>Five against five, with a bot in every seat but yours.</span></button>
            <button type="button" data-mode="practice"><b>Practice yard</b><span>Dummies to try a hero on, with no one shooting back.</span></button>
            <button type="button" class="soon" data-mode="online" disabled><i>Soon</i><b>Online match</b><span>Five against five with real players. Opens when the game server is switched on.</span></button>
          </div>
          <div class="games hidden">
            <button type="button" data-game="emberRun"><b>Ember Run</b><span>Light the shrine, then push its fire to their gate. First to four.</span></button>
            <button type="button" data-game="stronghold"><b>Stronghold</b><span>Hold the lit ring. It moves, so nobody can dig in.</span></button>
            <button type="button" data-game="skirmish"><b>Skirmish</b><span>No objective, in the Proving Yard. First to fifty defeats.</span></button>
          </div>
          <div class="maps hidden">${MAP_CARDS.map((m) => `<button type="button" data-map="${m.id}"><img alt="" draggable="false" src="${mapPicture(m.id)}"><b>${m.name}</b><span>${m.line}</span></button>`).join('')}</div>
          <div class="online hidden">
            <div class="o-kind"><button type="button" data-kind="quick"><b>Quick play</b><i>Play with whoever is online</i></button><button type="button" data-kind="private"><b>Private room</b><i>Only friends with its code</i></button></div>
            <label>Your name<input type="text" class="o-name" maxlength="16" placeholder="Player" autocomplete="off" spellcheck="false"></label>
            <label>Room code<input type="text" class="o-room" maxlength="5" placeholder="New room" autocomplete="off" spellcheck="false"></label>
            <p class="o-line"></p>
            <div class="o-teams hidden"><span>Play on</span><button type="button" data-team="0"><b>Team 1</b><i></i></button><button type="button" data-team="1"><b>Team 2</b><i></i></button></div>
          </div>
          <div class="heroes">${HERO_IDS.map(heroButton).join('')}</div>
          <div class="cols">
            <div>
              <div class="chosen">
                <h2 class="h-name"></h2>
                <div class="bodies"><button type="button" data-body="female"></button><button type="button" data-body="male"></button></div>
              </div>
              <p class="h-line"></p>
              <div class="hero-row">
                <div class="portrait"><img alt="" draggable="false"></div>
                <div class="controls"></div>
              </div>
              <p class="moves"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move &nbsp; <kbd>Space</kbd> jump &nbsp; <kbd>Tab</kbd> scores &nbsp; <kbd>Esc</kbd> this menu</p>
            </div>
            <div>
              <h2>Settings</h2>
              <div class="settings">
                <label>Mouse speed<input type="range" data-set="sensitivity" min="1" max="100" step="1"><output></output></label>
                <label>Field of view<input type="range" data-set="fov" min="80" max="110" step="1"><output></output></label>
                <label>Volume<input type="range" data-set="volume" min="0" max="100" step="1"><output></output></label>
                <label>Music<input type="range" data-set="music" min="0" max="100" step="1"><output></output></label>
                <div class="sound"><span>Sound check</span><button type="button" class="sound-test">Play a test chime</button><p class="sound-state"></p></div>
                <label>Bots<select data-set="difficulty"><option value="easy">Easy</option><option value="normal">Normal</option><option value="hard">Hard</option></select></label>
                <label title="On a screen wider than 16:9, keeps health, the buttons and the list of defeats near the middle, where the eye is.">Display width<select data-set="hudWidth"><option value="16:9">Middle 16:9</option><option value="21:9">Middle 21:9</option><option value="full">Whole screen</option></select></label>
                <label>Picture quality<select data-set="quality"><option value="low">Low (fastest)</option><option value="medium">Medium</option><option value="high">High (sharpest)</option></select></label>
                <label class="check">Flip up / down<input type="checkbox" data-set="invertY"></label>
                <label class="check">Show frame rate<input type="checkbox" data-set="showFps"></label>
              </div>
            </div>
          </div>
          <button class="play" disabled>Loading…</button>
          <p class="foot"></p>
        </div>
      </div>`;

    const q = <T extends Element>(sel: string): T => root.querySelector(sel) as T;
    this.hud = q('.hud');
    this.menu = q('.menu');
    this.cross = q('.cross');
    this.hitmark = q('.hitmark');
    this.chargeArc = q('.charge');
    this.hint = q('.hint');
    this.toast = q('.toast');
    this.callout = q('.callout');
    this.hpBar = q('.bar');
    this.hpFill = q('.bar .fill');
    this.hpGhost = q('.bar .ghost');
    this.hpWard = q('.bar .ward');
    this.hpText = q('.plate .hp');
    this.mend = q('.plate .mend');
    this.plateName = q('.plate .name');
    this.plateRole = q('.plate .role');
    this.ult = q('.ult');
    this.ultGauge = q('.ult .gauge');
    this.ultPct = q('.ult .pct');
    this.fpsEl = q('.fps');
    this.noticeEl = q('.notice');
    this.practice = q('.practice');
    this.statDps = q('.s-dps');
    this.statTotal = q('.s-total');
    this.statDefeated = q('.s-defeated');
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
    this.heraldEl = q('.herald');
    this.waymark = q('.waymark');
    this.wayText = q('.waymark span');
    this.gamesRow = q('.games');
    this.mapsRow = q('.maps');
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
    this.playButton = q('.play');
    this.foot = q('.foot');
    this.soundState = q('.sound-state');
    this.result = q('.result');
    this.boardEl = q('.board');
    this.heroName = q('.h-name');
    this.heroLine = q('.h-line');
    this.controls = q('.controls');
    this.portrait = q('.portrait img');
    this.onlineRow = q('.online');
    this.nameBox = q('.o-name');
    this.roomBox = q('.o-room');
    this.roomLine = q('.o-line');
    this.roomTag = q('.s-room');
    this.teamRow = q('.o-teams');
    this.kindRow = q('.o-kind');
    for (const button of this.kindRow.querySelectorAll<HTMLButtonElement>('button')) {
      button.addEventListener('click', () => {
        this.settings.roomKind = button.dataset.kind === 'private' ? 'private' : 'quick';
        this.showRoom();
        this.callbacks.onChoice();
      });
    }
    this.teamButtons = [...this.teamRow.querySelectorAll<HTMLButtonElement>('button')];
    for (const button of this.teamButtons) {
      button.addEventListener('click', () => {
        if (!this.teamView) return;
        const team = Number(button.dataset.team);
        this.pickedTeam = team === this.teamView.asked ? null : team;
        this.showTeams();
        this.callbacks.onChoice();
      });
    }
    this.accountEl = q('.account');
    this.accountWho = q('.a-who');
    this.accountButton = q('.a-btn');
    this.accountLine = q('.a-line');
    this.accountButton.addEventListener('click', () => this.callbacks.onAccount?.(this.accountButton.dataset.do === 'out' ? 'out' : 'in'));
    // Google's window must open at once on the press, or the browser blocks it, so Firebase is fetched as the pointer arrives.
    for (const event of ['pointerenter', 'focus']) this.accountButton.addEventListener(event, () => this.callbacks.onAccount?.('ready'));
    this.nameBox.value = settings.name;
    this.nameBox.addEventListener('input', () => {
      this.settings.name = this.nameBox.value.slice(0, 16);
      this.callbacks.onSettings(this.settings, 'name');
    });
    this.roomBox.addEventListener('input', () => {
      const tidy = tidyRoom(this.roomBox.value);
      if (tidy !== this.roomBox.value) this.roomBox.value = tidy;
      this.showGames();
      this.showRoom();
      this.callbacks.onChoice();
    });
    // Enter in either box is the same as pressing the big button.
    for (const box of [this.nameBox, this.roomBox]) {
      box.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !this.playButton.disabled) this.callbacks.onPlay();
      });
    }
    // The list of the hero's abilities, where the player also picks the form of each button. It draws and keeps itself; the menu shows it and listens.
    this.buildScreen = new BuildScreen(this.builds, {
      list: this.controls,
      picture: pictureOf,
      key: (slot) => KEYS[slot],
      onChange: () => {
        this.showChoice();
        this.callbacks.onChoice();
      },
    });
    q<HTMLElement>('.hero-row').after(this.buildScreen.el);
    const tile = (slot: string): Hud['tiles']['alt'] => {
      const el = q<HTMLElement>(`.tile[data-slot="${slot}"]`);
      return { el, secs: el.querySelector('.secs') as HTMLElement, count: el.querySelector('.count') as HTMLElement, cooling: false, turning: false, held: -1 };
    };
    this.tiles = { alt: tile('alt'), q: tile('q'), f: tile('f') };

    for (let i = 0; i < 14; i++) {
      const el = document.createElement('div');
      el.className = 'dmg outlined';
      el.style.opacity = '0';
      this.floaterLayer.appendChild(el);
      this.floaters.push({ el, target: -1, amount: 0, age: 9, life: 1, pos: new THREE.Vector3(), drift: 0, killed: false, heal: false, note: false });
    }
    const hurtDir = q<HTMLElement>('.hurt-dir');
    for (let i = 0; i < 4; i++) {
      const el = document.createElement('i');
      hurtDir.appendChild(el);
      this.hurtArcs.push({ el, life: 0, x: 0, z: 0, strength: 0 });
    }

    this.playButton.addEventListener('click', () => this.callbacks.onPlay());
    // The menu's small sounds: the pointer coming onto something that can be pressed, and a press.
    let pointedAt: Element | null = null;
    const pressable = (target: EventTarget | null): HTMLElement | null =>
      target instanceof Element ? target.closest<HTMLElement>('button:not(:disabled), select, label.check') : null;
    root.addEventListener('pointerover', (event) => {
      const at = pressable(event.target);
      if (at === pointedAt) return;
      pointedAt = at;
      if (at) this.callbacks.onUi?.('hover');
    });
    root.addEventListener('click', (event) => {
      const at = pressable(event.target);
      if (at instanceof HTMLButtonElement) this.callbacks.onUi?.(at.dataset.hero ? 'pick' : 'press');
    });
    // The end of a match offers another, right beside the score.
    this.result.addEventListener('click', (event) => {
      if ((event.target as HTMLElement).closest('.again')) this.callbacks.onPlay();
    });
    q<HTMLButtonElement>('.sound-test').addEventListener('click', () => this.callbacks.onSoundTest());
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-mode], [data-game], [data-map], [data-hero], [data-body]')) {
      button.addEventListener('click', () => {
        const s = this.settings;
        if (button.dataset.mode) s.mode = button.dataset.mode as Mode;
        if (button.dataset.game) s.game = button.dataset.game as Game;
        if (button.dataset.map) s.map = button.dataset.map;
        if (button.dataset.hero) s.hero = button.dataset.hero as HeroId;
        if (button.dataset.body) s.body = button.dataset.body as Body;
        this.showChoice();
        this.callbacks.onChoice();
      });
    }
    this.bindSettings(root);
    this.showChoice();
    if (!window.matchMedia('(pointer: fine)').matches) this.setFoot('Oathfire needs a mouse and a keyboard.', true);
  }

  private bindSettings(root: HTMLElement): void {
    const s = this.settings;
    for (const input of root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-set]')) {
      const key = input.dataset.set as 'sensitivity' | 'fov' | 'volume' | 'music' | 'quality' | 'difficulty' | 'hudWidth' | 'invertY' | 'showFps';
      const output = input.parentElement!.querySelector('output');
      const share = key === 'volume' || key === 'music';
      const show = (): void => {
        if (!output) return;
        output.textContent = share ? `${Math.round((s[key] as number) * 100)}` : key === 'fov' ? `${s.fov}°` : `${s[key]}`;
      };
      const put = (): void => {
        if (input instanceof HTMLInputElement && input.type === 'checkbox') input.checked = s[key] as boolean;
        else if (share) input.value = `${Math.round((s[key] as number) * 100)}`;
        else input.value = `${s[key]}`;
        show();
      };
      put();
      this.settingShows.push(put);
      input.addEventListener('input', () => {
        if (input instanceof HTMLInputElement && input.type === 'checkbox') (s[key] as boolean) = input.checked;
        else if (share) (s[key] as number) = Number(input.value) / 100;
        else if (key === 'quality') s.quality = input.value as Quality;
        else if (key === 'difficulty') s.difficulty = input.value as Difficulty;
        else if (key === 'hudWidth') s.hudWidth = input.value as HudWidth;
        else (s[key] as number) = Number(input.value);
        show();
        this.callbacks.onSettings(s, key);
      });
    }
  }

  /** Shows in the menu what the player has chosen to play, and what that hero can do. */
  private showChoice(): void {
    const { mode, hero, body, game, map } = this.settings;
    for (const button of this.menu.querySelectorAll<HTMLButtonElement>('[data-mode]')) button.classList.toggle('on', button.dataset.mode === mode);
    this.showGames();
    for (const button of this.menu.querySelectorAll<HTMLButtonElement>('[data-game]')) button.classList.toggle('on', button.dataset.game === game);
    for (const button of this.menu.querySelectorAll<HTMLButtonElement>('[data-map]')) button.classList.toggle('on', button.dataset.map === map);
    this.onlineRow.classList.toggle('hidden', mode !== 'online');
    this.showRoom();
    for (const button of this.menu.querySelectorAll<HTMLButtonElement>('[data-hero]')) {
      const which = button.dataset.hero as HeroId;
      button.classList.toggle('on', which === hero);
      // Every hero's face follows the version picked, so the row shows who you would be playing.
      show(button.querySelector('img')!, facePicture(which, body));
    }
    show(this.portrait, tallPicture(hero, body));
    this.portrait.alt = heroName(hero, body);
    for (const button of this.menu.querySelectorAll<HTMLButtonElement>('[data-body]')) {
      const which = button.dataset.body as Body;
      button.classList.toggle('on', which === body);
      button.textContent = shortName(HERO_NAMES[hero][which]);
    }
    const data = HERO_DATA[hero];
    this.menu.style.setProperty('--hero', HERO_COLORS[hero][0]);
    this.heroName.textContent = heroName(hero, body);
    this.heroLine.innerHTML = `<b>${ROLE_NAMES[data.role]}</b> ${data.tagline}`;
    // The five abilities as they would be carried into this kind of play, each with the forms it could take.
    this.buildScreen.show(hero, shortName(heroName(hero, body)), mode);
  }

  /** Shows the settings again after something other than the menu changed them: the player's account. */
  showSettings(): void {
    for (const put of this.settingShows) put();
    if (document.activeElement !== this.nameBox) this.nameBox.value = this.settings.name;
  }

  /** Shows who is signed in and how their save stands, with a button to sign in or out. Null leaves it out. */
  setAccount(view: AccountView | null): void {
    this.accountEl.classList.toggle('hidden', view === null);
    if (!view) return;
    this.accountEl.dataset.state = view.state;
    this.accountWho.textContent = view.state === 'in' || (view.state === 'busy' && view.name) ? `Signed in as ${view.name}` : '';
    this.accountButton.disabled = view.state === 'busy';
    this.accountButton.dataset.do = view.state === 'guest' ? 'in' : 'out';
    this.accountButton.innerHTML = view.state === 'guest' || (view.state === 'busy' && !view.name) ? `${GOOGLE_MARK}<span>Sign in with Google</span>` : '<span>Sign out</span>';
    this.accountLine.textContent = view.line;
    this.accountLine.classList.toggle('warn', view.warn);
  }

  /** Draws the builds again after the account changed them. */
  showBuilds(): void {
    this.showChoice();
  }

  /**
   * A match against bots has a choice of what is played for, and the objective modes a choice of where. So
   * does a new online room. A friend's room plays what it plays, so with a code in the box there is no choice.
   */
  private showGames(): void {
    const { mode, game } = this.settings;
    const choose = mode === 'skirmish' || (mode === 'online' && this.room === '');
    this.gamesRow.classList.toggle('hidden', !choose);
    this.mapsRow.classList.toggle('hidden', !choose || game === 'skirmish');
  }

  /** Reflects a quality change the game made on its own. */
  showQuality(quality: Quality): void {
    const select = this.menu.querySelector<HTMLSelectElement>('[data-set="quality"]');
    if (select) select.value = quality;
  }

  /**
   * Opens the Online match card. Called once, at the start, if this copy of the game knows of a
   * match server; until then the card says Soon and cannot be pressed. `room` is a code to put in
   * the box to begin with, from a link a friend sent.
   */
  offerOnline(room = ''): void {
    const card = this.menu.querySelector<HTMLButtonElement>('[data-mode="online"]')!;
    card.disabled = false;
    card.classList.remove('soon');
    card.innerHTML = '<b>Online match</b><span>Five against five with real players. Bots fill the empty seats.</span>';
    this.roomBox.value = tidyRoom(room);
    this.showChoice();
  }

  /** The room code typed in the menu, or '' for a new room. */
  get room(): string {
    return tidyRoom(this.roomBox.value);
  }

  /** True if Play is to find a room with other people in it (Quick play) rather than open a private one. */
  get quick(): boolean {
    return this.settings.roomKind === 'quick' && this.room === '';
  }

  /** Empties the room code box, so that Play opens a new room: the room the player was in has closed. */
  forgetRoom(): void {
    this.roomBox.value = '';
    this.setRoom('', '');
  }

  /** The team clicked in the menu to move to in the room being played in, or null to stay. */
  get team(): number | null {
    return this.teamView ? this.pickedTeam : null;
  }

  /**
   * Shows who plays on each team of the room being played in, for the player to pick a side; null when not
   * in a room. `asked` is the team the player is on, or has asked to move to.
   */
  setTeams(view: { lines: TeamLine[]; asked: number } | null): void {
    this.teamView = view;
    if (!view || this.pickedTeam === view.asked) this.pickedTeam = null;
    this.showTeams();
  }

  /** Forgets a team clicked in the menu, once it has been asked for. */
  clearTeamPick(): void {
    this.pickedTeam = null;
    this.showTeams();
  }

  private showTeams(): void {
    const view = this.teamView;
    this.teamRow.classList.toggle('hidden', !view);
    if (!view) return;
    const chosen = this.pickedTeam ?? view.asked;
    this.teamButtons.forEach((button, team) => {
      const line = view.lines[team] ?? { people: [], open: false };
      const mine = team === view.asked;
      // A team full of people cannot be moved to.
      button.disabled = !mine && !line.open;
      button.classList.toggle('on', team === chosen);
      button.querySelector('i')!.textContent = line.people.length > 0 ? line.people.join(', ') : 'Bots only';
      button.title = button.disabled ? 'Every seat on this team has a player in it.' : '';
    });
  }

  /**
   * Says which room is being played in, in the menu and beside the score. '' when not in one. `about` is what
   * it plays, in words.
   */
  setRoom(code: string, about = ''): void {
    if (code !== this.inRoom) this.pickedTeam = null;
    this.inRoom = code;
    this.roomAbout = about;
    if (code) this.roomBox.value = code;
    this.roomTag.textContent = code ? `Room ${code}` : '';
    this.showGames();
    this.showRoom();
  }

  private showRoom(): void {
    const typed = this.room;
    const quick = this.settings.roomKind === 'quick';
    // Quick play or a private room is only a choice while no room code is typed.
    this.kindRow.classList.toggle('hidden', typed !== '');
    for (const button of this.kindRow.querySelectorAll<HTMLButtonElement>('button')) button.classList.toggle('on', button.dataset.kind === this.settings.roomKind);
    const here = this.inRoom ? `You are in room ${this.inRoom}${this.roomAbout ? `, playing ${this.roomAbout}` : ''}.` : '';
    this.roomLine.textContent = here && typed === this.inRoom
      ? `${here} Give that code to a friend and they can join you.`
      : typed.length === 5
        ? `Play will take you to room ${typed}, to play whatever it plays.`
        : typed
          ? 'A room code has five letters or numbers.'
          : quick
            ? 'Quick play seats you in a match with other players, with bots in the empty seats. If nobody is on, it opens one of what you picked above, and the next player joins you.'
            : here
              ? `${here} Pick something else above to open a private room, or type a friend\u2019s code.`
              : 'Opens a room of what you picked above just for you, with bots in every other seat. Give friends its code to join.';
  }

  setReady(): void {
    this.ready_ = true;
    this.showAction();
  }

  /** While something is under way that Play has to wait for (joining a server), the button says what, and cannot be pressed. */
  setBusy(label: string | null): void {
    this.busy = label !== null;
    if (label !== null) this.busyLabel = label;
    this.showAction();
  }

  private showAction(): void {
    this.playButton.disabled = !this.ready_ || this.busy;
    this.playButton.textContent = !this.ready_ ? 'Loading\u2026' : this.busy ? this.busyLabel : this.action;
  }

  setMenu(open: boolean): void {
    this.menu.classList.toggle('hidden', !open);
    this.hud.classList.toggle('hidden', open);
    if (open) this.menu.scrollTop = 0;
  }

  /** What the big button will do: Play, Resume, or start something new. */
  setAction(label: string): void {
    this.action = label;
    this.showAction();
  }

  /** Says beside the builds what the match just played was worth toward the hero's next form. */
  showEarned(earned: Earned): void {
    this.buildScreen.earned(earned);
    this.showChoice();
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
    for (const t of Object.values(this.tiles)) {
      t.cooling = false;
      t.el.classList.remove('cooling', 'active', 'ready');
      t.el.style.setProperty('--left', '0%');
    }
    this.showChoice();
  }

  /**
   * Shows what an objective mode is asking for: what to do, how far it has gone, and where it is.
   * Null in a match with no objective. Called every frame; only what has changed is redrawn.
   */
  setObjective(o: ObjectiveFrame | null): void {
    this.wayOn = o !== null && o.at !== null;
    if (o?.at) this.wayAt.set(o.at.x, o.at.y, o.at.z);
    const whole = o && o.seconds !== null ? Math.ceil(o.seconds) : -1;
    const text = o ? `${o.what}|${o.note}|${Math.round(o.progress * 400)}|${o.side}|${o.contested}|${whole}|${o.overtime}|${o.here ? o.here.join() : ''}` : '';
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
    this.objectiveEl.className = `objective ${o.side}${o.contested ? ' contested' : ''}${o.overtime ? ' overtime' : ''}${o.here ? ' counted' : ''}`;
    this.waymark.className = `waymark ${o.side}${this.wayShown ? ' show' : ''}`;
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
   * One line in the list of who defeated whom: each hero's face and name in their team's colour, with the
   * painting of the blow that did it between them. `by` is null for a hero who fell with no one to thank for
   * it. `ability` names the blow, or is null when it is not known.
   */
  feed(by: FeedHero | null, fallen: FeedHero, ability: string | null, mine: boolean): void {
    const el = document.createElement('div');
    el.className = `line${mine ? ' mine' : ''}`;
    const who = (h: FeedHero): string =>
      `<span class="who ${h.friend ? 'friend' : 'foe'}"><img alt="" draggable="false" src="${facePicture(h.hero, h.body)}">${shortName(h.name)}</span>`;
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
    const who = (h: FeedHero): string =>
      `<span class="who ${h.friend ? 'friend' : 'foe'}"><img alt="" draggable="false" src="${facePicture(h.hero, h.body)}">${shortName(h.name)}</span>`;
    const how = (ability: string | null): string => {
      const painting = ability ? paintingFor(ability) : null;
      return painting ? `<img class="how" alt="" draggable="false" src="${pictureOf(painting)}">` : '';
    };
    const painting = ability ? paintingFor(ability) : null;
    const named = painting ? formName(painting) : '';
    this.fallenBy.innerHTML = killer
      ? `<em>Defeated by</em>${who(killer)}${painting ? `<em>with</em>${how(ability)}<span class="what">${esc(named)}</span>` : ''}`
      : '';
    this.fallenRecap.innerHTML = harm.length
      ? `<em>Harm taken</em>${harm.map((h) => `<div class="row">${who(h.who)}${how(h.ability)}<b>${Math.round(h.total)}</b></div>`).join('')}`
      : '';
  }

  /**
   * The player was hurt, by a blow of `strength` 0 to 1. `from` is where in the world it came from, or null if
   * that is not known. The arc that points there follows it as the player turns, and a heavier blow draws a
   * thicker one. A second blow from about the same place renews its arc instead of drawing another.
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
    arc.el.style.borderWidth = `${(8 + 9 * Math.min(1, arc.strength * 1.6)).toFixed(1)}px`;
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
  }

  /**
   * Keeps the display's corners within the middle of a screen wider than the width chosen in the settings.
   * Cheap to call every frame: it only touches the page when the screen or the setting changes.
   */
  fit(width: number, height: number): void {
    const key = `${width}x${height}:${this.settings.hudWidth}`;
    if (key === this.fitFor) return;
    this.fitFor = key;
    this.inset = hudInset(width, height, this.settings.hudWidth);
    this.hud.style.setProperty('--inset', `${this.inset}px`);
  }

  /** Shows how a match went above the menu, or clears it with null. */
  setResult(result: MatchResult | null): void {
    this.result.classList.toggle('hidden', result === null);
    if (!result) return;
    const title = result.outcome === 'won' ? 'Victory' : result.outcome === 'lost' ? 'Defeat' : 'A draw';
    this.result.className = `result tally ${result.outcome}`;
    this.result.innerHTML = `<div class="head"><div><h2>${title}</h2><p class="score"><b>${result.ours}</b> to <b>${result.theirs}</b>${result.note ? ` <span class="note">${esc(result.note)}</span>` : ''}</p></div><button class="again">${esc(result.again ?? 'Play again')}</button></div>${teamTables(result.rows)}`;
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

  /** Clears away everything that belonged to the last sitting of play. */
  clearWorld(): void {
    this.clearTags();
    for (const f of this.floaters) {
      f.age = 9;
      f.el.style.opacity = '0';
    }
    this.mendAge = 9;
    this.mend.style.opacity = '0';
    for (const line of this.feedLines) line.el.remove();
    this.feedLines.length = 0;
    this.recent.length = 0;
    this.total = this.defeated = 0;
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

  /** The line under the test chime button. */
  setSound(text: string, warn = false): void {
    this.soundState.textContent = text;
    this.soundState.classList.toggle('warn', warn);
  }

  setFoot(text: string, warn = false): void {
    this.foot.textContent = text;
    this.foot.classList.toggle('warn', warn);
  }

  private replay(el: Element, cls: string): void {
    el.classList.remove(cls);
    // Reading a layout value makes the browser restart the animation.
    void (el as HTMLElement).offsetWidth;
    el.classList.add(cls);
  }

  fired(): void {
    this.cross.classList.add('fired');
    this.firedTimer = 0.05;
  }

  /**
   * The player's blow landed. `amount` sets how hard the mark at the crosshair pops: heavy blows pop larger.
   * `on` says what it landed on: a body, a shield over one (pale blue), a wall (dull gold), or someone who could
   * not be hurt just then (grey, ringed).
   */
  hit(killed: boolean, amount = 0, on: HitOn = 'body'): void {
    this.hitmark.classList.toggle('kill', killed);
    for (const kind of ['ward', 'wall', 'immune'] as const) this.hitmark.classList.toggle(kind, !killed && on === kind);
    this.hitAge = 0;
    this.hitKill = killed;
    this.hitSize = killed ? 1 : 0.88 + Math.min(0.5, amount / 900);
  }

  kill(what: string): void {
    this.defeated++;
    this.toast.innerHTML = `<b>Defeated</b> ${esc(what)}`;
    this.replay(this.toast, 'show');
  }

  /** The player helped bring down a foe someone else finished. `what` is the fallen foe's name. */
  assist(what: string): void {
    this.toast.innerHTML = `<b class="assist">Assist</b> ${esc(what)}`;
    this.replay(this.toast, 'show');
  }

  ultReady(): void {
    this.callout.textContent = `${this.ultName} is ready`;
    this.replay(this.callout, 'show');
  }

  /** A short message at the top of the screen. */
  notice(text: string, seconds = 5): void {
    this.noticeEl.textContent = text;
    this.noticeEl.classList.add('show');
    this.noticeTimer = seconds;
  }

  ready(slot: 'alt' | 'q' | 'f'): void {
    this.replay(this.tiles[slot].el, 'ready');
  }

  /** Waits wiped at a stroke, as the rogue's are when her marked foe goes down: those buttons flare up ready. */
  renewed(slots: ReadonlyArray<'alt' | 'q' | 'f'>): void {
    for (const slot of slots) this.replay(this.tiles[slot].el, 'renewed');
  }

  /** A number that floats up from a hit. Quick hits on one target add together. */
  damageNumber(target: number, amount: number, pos: THREE.Vector3, killed: boolean, warded = false): void {
    this.total += amount;
    this.recent.push([this.clock, amount]);
    const f = this.floater(target, amount, pos, false);
    f.killed = killed;
    f.el.textContent = `${Math.round(f.amount)}`;
    // Harm that a shield soaked up is pale blue: it has not yet reached the body.
    f.el.className = `dmg outlined${killed ? ' kill' : warded ? ' ward' : f.amount >= 600 ? ' big' : ''}`;
    f.el.style.fontSize = `${Math.round(23 + Math.min(20, f.amount / 55))}px`;
  }

  /** A green number that floats up from someone the player has healed. Quick heals on one target add together. */
  healNumber(target: number, amount: number, pos: THREE.Vector3): void {
    const f = this.floater(target, amount, pos, true);
    f.el.textContent = `+${Math.round(f.amount)}`;
    f.el.className = 'dmg outlined heal';
    f.el.style.fontSize = `${Math.round(22 + Math.min(14, f.amount / 70))}px`;
  }

  /** A word over the head of someone the player's blow could not hurt just then. */
  immune(target: number, pos: THREE.Vector3): void {
    const f = this.floater(target, 0, pos, false, true);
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
  }

  /** The floating number to write on: the one already rising from this target if it is fresh, else the oldest. */
  private floater(target: number, amount: number, pos: THREE.Vector3, heal: boolean, note = false): Floater {
    let f = this.floaters.find((x) => x.target === target && x.heal === heal && x.note === note && x.age < 0.45 && !x.killed);
    if (f) {
      f.amount += amount;
      f.age = Math.min(f.age, 0.06);
    } else {
      f = this.floaters.reduce((a, b) => (a.age >= b.age ? a : b));
      f.target = target;
      f.amount = amount;
      f.age = 0;
      // Health rises on one side and harm on the other, so the two never sit on top of each other.
      f.drift = heal ? -28 - Math.random() * 22 : note ? 0 : (Math.random() - 0.5) * 46;
      f.pos.copy(pos);
    }
    f.heal = heal;
    f.note = note;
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
    this.popHitmark(dt);

    // Health, and any shield over it.
    if (s.hp !== this.lastHp || s.shield !== this.lastWard) {
      this.lastHp = s.hp;
      this.lastWard = s.shield;
      const frac = Math.max(0, s.hp / s.maxHp);
      this.hpFill.style.transform = this.hpGhost.style.transform = `scaleX(${frac})`;
      this.hpWard.style.transform = `scaleX(${Math.min(1, s.shield / s.maxHp)})`;
      this.hpBar.classList.toggle('low', frac < LOW_HEALTH);
      this.hpText.innerHTML = `${Math.ceil(s.hp)}${s.shield > 0 ? ` <em>+${Math.ceil(s.shield)}</em>` : ''} <small>/ ${s.maxHp}</small>`;
    }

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
      this.hurtEl.style.opacity = `${this.hurt_ * this.hurt_}`;
    }
    for (const arc of this.hurtArcs) {
      if (arc.life <= 0) continue;
      arc.life = Math.max(0, arc.life - dt * 0.9);
      arc.el.style.opacity = `${Math.min(1, arc.life * 1.6)}`;
      this.pointArc(arc);
    }

    // Low health: the edges of the screen beat red like a heart, faster the lower it goes, until healed.
    const share = s.maxHp > 0 ? s.hp / s.maxHp : 1;
    const low = lowHealthGlow(share, this.clock);
    const shown = Math.round(low * 100) / 100;
    if (shown !== this.lowShown) {
      this.lowShown = shown;
      this.lowEl.style.opacity = `${shown}`;
    }
    this.plate.classList.toggle('low', share > 0 && share < LOW_HEALTH);

    // Cooldowns.
    for (const slot of ['alt', 'q', 'f'] as const) {
      const t = this.tiles[slot];
      // A button that holds several uses is ready while any is in hand. Its dial turns for the next one coming
      // back, and a small number says how many it has.
      const many = s.chargesMax[slot] > 1;
      const cooling = s.cooldown[slot] > 0;
      const left = many ? s.recharge[slot] : s.cooldown[slot];
      const turning = left > 0;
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
      ? `<kbd>Left mouse</kbd> call ${this.ultName} &nbsp; <kbd>Right mouse</kbd> cancel`
      : s.charging && s.charge >= 1
        ? 'Let go to fire'
        : '';
    if (hint !== this.hintText) {
      this.hintText = hint;
      if (hint) this.hint.innerHTML = hint;
      this.hint.classList.toggle('show', hint !== '');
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
    }
  }

  setFps(fps: number | null): void {
    const text = fps === null ? '' : `${Math.round(fps)} fps`;
    if (this.fpsEl.textContent !== text) this.fpsEl.textContent = text;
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
    let wayShown = false;
    if (this.wayOn) {
      this.tmp.copy(this.wayAt).applyMatrix4(camera.matrixWorldInverse);
      const away = this.tmp.length();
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
        // Out of sight, it waits at the side of the display rather than the far edge of a wide screen.
        x *= width > 0 ? 1 - (2 * this.inset) / width : 1;
      }
      // Close by, the thing itself is mark enough.
      wayShown = away > 11;
      if (wayShown) {
        this.waymark.style.transform = `translate(${((x * 0.5 + 0.5) * width).toFixed(1)}px, ${((y * 0.5 + 0.5) * height).toFixed(1)}px)`;
        const metres = `${Math.round(away)} m`;
        if (this.wayText.textContent !== metres) this.wayText.textContent = metres;
      }
    }
    if (wayShown !== this.wayShown) {
      this.wayShown = wayShown;
      this.waymark.classList.toggle('show', wayShown);
    }

    // Tags are placed in two passes: first where each head is, then lifted clear of one another where heads
    // crowd together, the one being looked at and the nearest keeping their places.
    const placing = this.placing;
    placing.length = 0;
    for (const { tag: frame } of tagged) {
      let tag = this.tags.get(frame.id);
      if (!tag) {
        const el = document.createElement('div');
        el.className = `mark${frame.side ? ` ${frame.side}` : ''}`;
        el.innerHTML = `${frame.name ? `<span class="outlined">${shortName(frame.name)}</span>` : ''}<div class="tag${frame.tough ? ' tough' : ''}"><u></u><i></i><b></b></div>`;
        el.style.display = 'none';
        this.tagLayer.appendChild(el);
        const bar = el.lastElementChild as HTMLElement;
        // A name's width is guessed from its letters, so nothing is measured while drawing.
        const barHalf = frame.side ? 43 : frame.tough ? 48 : 37;
        const half = frame.name ? Math.max(barHalf, shortName(frame.name).length * 4.75) : barHalf;
        tag = { el, ghost: bar.children[0] as HTMLElement, fill: bar.children[1] as HTMLElement, ward: bar.children[2] as HTMLElement, shown: false, half, named: !!frame.name, lift: 0 };
        this.tags.set(frame.id, tag);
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
      tag.el.classList.toggle('frozen', frame.frozen);
    }
    placing.sort((a, b) => (a.aimed === b.aimed ? a.depth - b.depth : a.aimed ? -1 : 1));
    const lifts = declutter(
      placing.map((p) => ({ x: p.x, y: p.y, half: p.tag.half * p.size, up: (p.tag.named && !p.far ? 22 : 2) * p.size, down: 9 * p.size })),
      TAG_LIFT,
    );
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
  }
}
