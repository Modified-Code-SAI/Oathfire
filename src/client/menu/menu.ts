// The menu: everything on screen that is not the match itself.
//
//   the title     the name of the game over the chosen hero, while the game loads, then "Click or press any key"
//   the pages     Play (how to play, and where), Heroes (who, and the forms they carry) and Settings, under a
//                 bar of tabs, with the hero standing to the right and the big button at the bottom corner
//   the pause     a short list over the match as it stood when Esc was pressed: back in, a hero, settings, out
//   the summary   how a match went, the player's own part in it first, then both teams
//   the loading   a map's picture, its name and a tip, while a map is raised or a match server answers
//
// The menu holds no game. It shows the choices kept in the settings and the builds, says when they change, and
// asks the game (main.ts) to play, go back in, or leave. Whether the hero stands behind it is for the game to
// draw: `staged` says when, and `across` says where.

import './menu.css';
import { type AbilitySlot, type Body, HERO_DATA, HERO_IDS, HERO_NAMES, type HeroId, ROLE_NAMES, heroName } from '../../sim/data';
import { masteryOf, titleName, titlesAt } from '../../sim/mastery';
import type { AccountView } from '../account/account';
import { MasteryCard, levelBadge, wornTitle } from '../builds/mastery';
import { AbilityPreview } from '../builds/preview';
import { BuildScreen } from '../builds/screen';
import { Builds, EARNING, type Earned } from '../builds/store';
import { Challenges, type ChallengeNews } from '../challenges/store';
import { challengesDock, challengesNews, challengesPage } from '../challenges/view';
import { bindSeason, seasonDock, seasonNews, seasonSection } from '../season/view';
import { type SeasonChange, seasonFrom } from '../../sim/season';
import { careerPage } from '../career/view';
import { bindCardEditor, cardSection } from '../card/editor';
import type { BestStat } from '../../sim/career';
import { type ResultRow, teamTables } from '../hud/hud';
import { HERO_COLORS, ROLE_MARKS, facePicture, pictureOf, tallPicture } from '../hud/icons';
import { type TeamLine, tidyRoom } from '../match/online';
import { type LobbyLook, inviteLink } from '../net/lookout';
import { PROTOCOL_VERSION, type RoomLook } from '../../sim/net/protocol';
import { DUEL, type DuelSize, NEXT_GAMES, type RoomGame, isObjective } from '../../sim/net/arena';
import type { NextPlace } from '../../sim/net/protocol';
import { BOTS_ONLY, DIFFICULTIES, type Difficulty, type Game, HOSTED, type Mode, ONLINE_ONLY, type Quality, type Settings, isRoomGame, playable } from '../settings';
import { hudInset } from '../hud/cues';
import { TALLY_KEYS, type Tally } from '../../sim/tally';
import { type Action, type Keys, keyName, keysHtml, lastPad, padName, sayKeys, shownPad } from '../keys';
import type { Pad } from '../pad';
import { PadNav } from './padNav';
import { PLAYS, playsHtml, playsList, topPlays } from './plays';
import { SETTINGS_MARKUP, bindSettings, padLayoutHtml } from './settingsPanel';
import { TipDeck } from './tips';
import { type TrialResult, trialResultHtml, trialsPage } from '../trials/view';
import { type LadderChange, ladderFrom, newLadder } from '../ladder/ladder';
import { ladderCareer, ladderNews, ladderPanel, ladderWhat } from '../ladder/view';
import { type GauntletChange, type GauntletSave, gauntletFrom, gauntletText, giveUpRun, newGauntlet } from '../../sim/gauntlet';
import { bindGauntlet, gauntletCareer, gauntletNews, gauntletPanel, gauntletWhat } from '../gauntlet/view';
import { lastStandFrom } from '../../sim/laststand';
import { type StandRun, standBest, standCareer, standNews, standWhat } from '../laststand/view';
import { type MatchedChange, matchedFrom, matchedStart, nearestSetting } from '../match/matched';
import { matchedLine, matchedNews, matchedWhat } from '../matched/view';

export type MenuPage = 'play' | 'heroes' | 'trials' | 'challenges' | 'career' | 'settings';
export type MenuView = 'title' | 'pages' | 'pause' | 'summary' | 'loading' | 'closed';

export interface MenuCallbacks {
  /** The big button: play what the menu shows, or go back to what is under way if it is the same. */
  onPlay(): void;
  /** Back into the sitting under way, just as it is, whatever the menu now shows. */
  onResume(): void;
  /** Out of the sitting under way, to the menu, with nothing under way. */
  onLeave(): void;
  onSettings(settings: Settings, changed: keyof Settings): void;
  onSoundTest(): void;
  /** The player picked a different mode, hero, version, build or bot strength, or typed a room code. The choice is already kept. */
  onChoice(): void;
  /** The player put on another title, or took one off, on the Heroes page. The choice is already kept. */
  onTitle?(): void;
  /** In a room of friends: the player asked for the room's next match to be played for `game`, on `map` for an objective mode. */
  onNext?(game: Game, map: string | null): void;
  /** Something in the menu was pointed at, pressed, or a hero picked, for the menu's small sounds. */
  /** A sound for the menu: pointing at something, pressing it, picking a hero, or a new rank on the ladder. */
  onUi?(what: 'hover' | 'press' | 'pick' | 'rank'): void;
  /** The player pressed Sign in or Sign out, or is about to ('ready': the pointer came onto the button). */
  onAccount?(what: 'in' | 'out' | 'ready'): void;
  /** The hero behind the menu was dragged round, by this many radians. */
  onSpin?(by: number): void;
  /**
   * The guided first match: 'play' it (the menu has already chosen what it plays), 'skip' the offer of it, or
   * 'hide' the guide in the match under way.
   */
  onGuide?(what: 'play' | 'skip' | 'hide'): void;
  /**
   * A hero's trial (src/client/trials/): 'start' it from the Trials page or 'again' from its result or the pause,
   * 'stay' in the practice yard once it is done, or see 'list' of every trial.
   */
  onTrial?(what: 'start' | 'again' | 'stay' | 'list', hero: HeroId): void;
}

/** How the Play page offers the guided first match: a banner to someone new, a small link to anyone else. */
export type GuideOffer = 'banner' | 'link';

/** What the guided first match plays. */
export const GUIDED = { game: 'emberRun', map: 'vowbridge', difficulty: 'easy' } as const;

/** How a match went, for the summary. */
export interface MatchResult {
  outcome: 'won' | 'lost' | 'draw';
  ours: number;
  theirs: number;
  rows: ResultRow[];
  /** What was played, such as "Ember Run on Vowbridge". */
  title: string;
  /** The hero the player played it as. */
  hero: HeroId;
  body: Body;
  /** A line under the score, such as when the next match starts. */
  note?: string;
  /** What the big button says. "Play again" if left out. */
  again?: string;
  /** What the match was worth toward the hero's next form, if anything. */
  earned?: Earned;
  /** What the match did toward the day's and the week's challenges. */
  challenges?: readonly ChallengeNews[];
  /** The counts that beat the player's best: over every hero, and as this hero only. */
  bests?: { ever: readonly BestStat[]; hero: readonly BestStat[] };
  /** How long the player's oath burned in the match, all told and at the longest, in seconds, and how many times it caught. */
  oath?: { burned: number; longest: number; times: number };
  /** What a ranked match did to the player's place on the ladder. */
  ladder?: LadderChange;
  /** What a bout of the Gauntlet did to the run. */
  gauntlet?: GauntletChange;
  /** Where a match left bots that match the player, and where the next starts them. */
  matched?: MatchedChange;
  /** What a run of Last Stand did: the waves held, and the best run. Its summary leads with the waves held. */
  stand?: StandRun;
  /** What the match did on the season's track. */
  season?: SeasonChange;
}

/** What the pause says about the sitting under way. */
export interface PauseInfo {
  /** "Paused", or "Menu" online, where the match goes on. */
  title: string;
  /** What is being played and how it stands, such as "Ember Run on Vowbridge, 2 to 1". */
  line: string;
  /** What leaving is called: "Leave match", "Leave room", "Leave the yard". */
  leave: string;
  /**
   * What leaving costs, where it costs something, such as "The match ends here, and nothing from it counts.":
   * then the first press says so and only a second press leaves. Without it one press leaves.
   */
  cost?: string;
}

/** Milliseconds a first press on Leave waits for the second before standing down. */
export const LEAVE_WAIT = 4000;

/** What a loading screen shows while a map is raised or a server answers. */
export interface LoadingInfo {
  /** The map's id, for its picture, or '' for none. */
  map: string;
  /** The map's name, or the place: "Vowbridge", "Practice yard". */
  name: string;
  /** What will be played there: "Ember Run", "Online match". */
  kind: string;
  /** What is happening: "Raising the map", "Finding your room". */
  step: string;
}

const svg = (body: string, cls = ''): string => `<svg class="${cls}" viewBox="0 0 48 48" aria-hidden="true">${body}</svg>`;

/** The action each of a hero's five buttons is pressed with (keys.ts). */
const SLOT_ACTION: Record<AbilitySlot, Action> = { primary: 'fire', alt: 'alt', q: 'q', f: 'f', ult: 'ult' };

/** How to move, jump, see the scores and open the menu, with the keys as the player has them, or the controller's buttons. */
const movesHtml = (keys: Keys): string => {
  const pad = shownPad();
  if (pad) return `<kbd class="pad">Left stick</kbd> move &nbsp; ${keysHtml(keys, 'jump')} jump &nbsp; ${keysHtml(keys, 'scores')} scores &nbsp; <kbd class="pad">${padName(pad, 'menu')}</kbd> menu`;
  const steps = (['forward', 'left', 'back', 'right'] as const).map((action) => `<kbd>${keys[action][0] ? keyName(keys[action][0]!) : 'none'}</kbd>`).join('');
  return `${steps} move &nbsp; ${keysHtml(keys, 'jump')} jump &nbsp; ${keysHtml(keys, 'scores')} scores &nbsp; <kbd>Esc</kbd> menu`;
};

/** The pages under the tabs, in the order the tabs show them, for the controller's bumpers. */
const PAGES: readonly MenuPage[] = ['play', 'heroes', 'trials', 'challenges', 'career', 'settings'];

/** The heroes' pictures, taken from their own models by `tools/portraits`. A face for each button, and a tall one while the game loads. */

/** Points a picture at a file, leaving it alone if it shows that one already. */
const show = (image: HTMLImageElement, file: string): void => {
  if (image.getAttribute('src') !== file) image.src = file;
};

/** The maps an objective match can be played on, as the menu shows them. Each has a small picture in assets/maps. */
export const MAP_CARDS: ReadonlyArray<{ id: string; name: string; line: string }> = [
  { id: 'vowbridge', name: 'Vowbridge', line: 'A town on a great stone bridge.' },
  { id: 'bellgarth', name: 'Bellgarth', line: 'An abbey on a vine hill.' },
  { id: 'harrowmill', name: 'Harrowmill', line: 'A mill among the wheat.' },
  { id: 'fanewood', name: 'Fanewood', line: 'An old temple in a beech wood.' },
  { id: 'hewnhollow', name: 'Hewnhollow', line: 'A stone quarry cut deep into the land.' },
];
/** What a match is played for and where, in a few words: "Ember Run on Vowbridge", "Skirmish", "Duel". */
export const whereText = (game: Game, map: string): string =>
  !GAME_CARDS[game] ? GAME_CARDS.skirmish.name : !isObjective(game) ? GAME_CARDS[game].name : `${GAME_CARDS[game].name} on ${MAP_CARDS.find((m) => m.id === map)?.name ?? map}`;
export const mapPicture = (id: string): string => `${import.meta.env.BASE_URL}assets/maps/${id}.webp`;
/** A wide picture of a map, drawn by the game, for the screen shown while it is raised. */
export const loadingPicture = (id: string): string => `${import.meta.env.BASE_URL}assets/maps/${id}-wide.webp`;

/** What can be played for in a match against bots, as the menu names and tells them. */
export const GAME_CARDS: Readonly<Record<Game, { name: string; line: string }>> = {
  emberRun: { name: 'Ember Run', line: 'Light the shrine, then push its fire to their gate. First to four.' },
  stronghold: { name: 'Stronghold', line: 'Hold the lit ring. It moves, so nobody can dig in.' },
  signalFires: { name: 'Signal Fires', line: 'Light and hold three fires at once. Hold all three to score twice as fast.' },
  skirmish: { name: 'Skirmish', line: 'No objective, in the Proving Yard. First to fifty defeats.' },
  duel: { name: 'Duel', line: `One against one, or two against two, in the Proving Yard. First to ${DUEL.target[1]} defeats, or ${DUEL.target[2]} two against two.` },
  lastStand: { name: 'Last Stand', line: 'You and four bot team mates hold the Proving Yard against wave after wave of foes, each sharper than the last. One life a wave. How many waves can you hold?' },
  freeplay: { name: 'Free play', line: 'The practice yard with friends: dummies, no score, no clock. Change hero anywhere, and try any form.' },
};

/** True for what a room of friends can move on to for its next match (`NEXT_GAMES`). */
const nextable = (game: Game): game is RoomGame => isRoomGame(game) && NEXT_GAMES.includes(game);

/** A duel by its size, as the menu names it: "1v1 Duel", "2v2 Duel". */
export const duelName = (size: number): string => `${size}v${size} Duel`;

/** The two sizes of duel, as the menu offers them. */
const DUEL_CARDS: Readonly<Record<DuelSize, { name: string; line: string }>> = {
  1: { name: '1v1', line: 'You against one' },
  2: { name: '2v2', line: 'You and a team mate against two' },
};

/** The bot settings, as the menu names and tells them. */
const LEVELS: Readonly<Record<Difficulty, { name: string; line: string }>> = {
  superEasy: { name: 'Super easy', line: 'Their bots aim loosely, pause between shots and are slow with abilities. For learning a hero.' },
  easy: { name: 'Easy', line: 'Their bots are slow to react, often miss, and hold their fire now and then.' },
  normal: { name: 'Normal', line: 'A fair fight for someone who knows their hero.' },
  tough: { name: 'Tough', line: 'Quick, steady bots that pick their targets and dodge.' },
  hard: { name: 'Hard', line: 'Sharp bots that finish off the hurt and get out of trouble.' },
  extreme: { name: 'Extreme', line: 'Their bots at their very best, and your team mates a step behind.' },
};

/** A bot setting's name, as the menu shows it. */
export const levelName = (level: Difficulty): string => LEVELS[level].name;
/** Said under the bot settings online, where they set how well a room's bots play. */
const ONLINE_LEVELS = 'Online, this is for bots facing a team of people. With people on both teams, every bot plays as a team mate does.';

/** Marks for the three ways to play: crossed blades, a shield of many, and a practice dummy. */
const MODE_MARKS: Record<Mode, string> = {
  skirmish: svg('<path d="M9 7l22 22M39 7L17 29" stroke="#ffd98a" stroke-width="4" stroke-linecap="round"/><path d="M12 34l5-5M36 34l-5-5M8 38l6-6M40 38l-6-6" stroke="#ff9d42" stroke-width="4" stroke-linecap="round"/>'),
  online: svg('<circle cx="24" cy="24" r="16" fill="none" stroke="#bfe6ff" stroke-width="3.2"/><path d="M8 24h32M24 8c-7 8-7 24 0 32M24 8c7 8 7 24 0 32" fill="none" stroke="#bfe6ff" stroke-width="2.6"/>'),
  practice: svg('<circle cx="24" cy="12" r="6" fill="#e8c79c"/><path d="M24 18v22M12 24h24M16 44h16" stroke="#e8c79c" stroke-width="4" stroke-linecap="round"/><circle cx="24" cy="28" r="5" fill="none" stroke="#ff7a2a" stroke-width="2.6"/>'),
};

/** Google's mark, which their sign-in buttons carry. */
const GOOGLE_MARK = '<svg class="g" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';

/** Makes a piece of text safe to put inside markup. Names typed by other players pass through here. */
const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A hero's given name. */
const shortName = (name: string): string => esc(name.split(' ')[0]!);

const whole = (n: number): string => Math.round(n).toLocaleString('en-US');

/** The player's own numbers in the summary, each with what to call it. Falls are only told, never praised. */
const STAT_NAMES: Record<keyof Tally, string> = {
  defeats: 'Defeats',
  assists: 'Assists',
  falls: 'Falls',
  damage: 'Damage',
  healing: 'Healing',
  shielded: 'Shielded',
};

/**
 * What the player did in a match, as tiles: defeats, assists, falls and damage always; healing and shielding only
 * when they did some. A tile is marked when no one in the match did more of it.
 */
export const statTiles = (rows: readonly ResultRow[], bests?: MatchResult['bests'], name = ''): string => {
  const me = rows.find((r) => r.you);
  if (!me) return '';
  return TALLY_KEYS.filter((key) => key === 'defeats' || key === 'assists' || key === 'falls' || key === 'damage' || me[key] > 0)
    .map((key) => {
      const top = key !== 'falls' && me[key] > 0 && rows.every((r) => r[key] <= me[key]);
      // A count that beat the player's own best says so before being the best in the match.
      const ever = key !== 'falls' && bests?.ever.includes(key);
      const own = key !== 'falls' && !ever && name && bests?.hero.includes(key);
      const label = ever ? 'New personal best' : own ? `Best as ${name}` : top ? 'Best in the match' : '';
      return `<div class="r-stat${top ? ' top' : ''}${ever || own ? ' pb' : ''}"><b>${whole(me[key])}</b><span>${STAT_NAMES[key]}</span>${label ? `<i>${esc(label)}</i>` : ''}</div>`;
    })
    .join('');
};

/** Minutes and seconds, as 1:05. */
const clockText = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** How long the player's oath burned in a match (oath/oath.ts), in a line under their counts; nothing if it never caught. */
export const oathLine = (oath: MatchResult['oath']): string => {
  if (!oath || oath.times <= 0 || oath.burned < 1) return '';
  const times = oath.times === 1 ? 'once' : oath.times === 2 ? 'twice' : `${oath.times} times`;
  const longest = oath.times > 1 ? `, ${clockText(oath.longest)} at the longest` : '';
  return `<div class="r-oath"><i></i><span>Your oath burned for <b>${clockText(oath.burned)}</b>${longest}. It caught fire ${times}.</span></div>`;
};

export class Menu {
  readonly el: HTMLDivElement;
  private view: MenuView = 'title';
  private page: MenuPage = 'play';
  /** When the challenges were last drawn, so their time left is kept fresh while the menu is open. */
  private challengesShown = 0;
  /** True while a sitting the player has played in is under way, so the menu can go back to it. */
  private inMatch = false;
  /** The view under a loading screen, to go back to if what was loading does not happen. */
  private underLoading: MenuView = 'pages';
  private openedAt = 0;
  private readonly q = <T extends Element>(sel: string): T => this.el.querySelector(sel) as T;
  /** The way round the menu with a controller. */
  private readonly padNav: PadNav;

  private readonly playButton: HTMLButtonElement;
  private readonly foot: HTMLElement;
  private readonly soundState: HTMLElement;
  private readonly startButton: HTMLButtonElement;
  private readonly loadBar: HTMLElement;
  private readonly loadStepEl: HTMLElement;
  private readonly titleTip: HTMLElement;
  private readonly backdrop: HTMLImageElement;
  private readonly heroNameEl: HTMLElement;
  private readonly heroTitle: HTMLElement;
  private readonly heroRole: HTMLElement;
  private readonly heroLine: HTMLElement;
  private readonly controls: HTMLElement;
  private readonly dockFace: HTMLImageElement;
  private readonly dockName: HTMLElement;
  private readonly dockRole: HTMLElement;
  private readonly dockWhat: HTMLElement;
  private readonly gamesRow: HTMLElement;
  private readonly gameLine: HTMLElement;
  private readonly levelLine: HTMLElement;
  /** The button that chooses bots that match the player, beside the bot settings. */
  private readonly matchButton: HTMLButtonElement;
  private readonly mapLine: HTMLElement;
  private readonly playPage: HTMLElement;
  private readonly mapsRow: HTMLElement;
  private readonly levelsRow: HTMLElement;
  /** In a match against bots: casual or ranked, and the ranked ladder's panel. */
  private readonly rankRow: HTMLElement;
  /** The duel's size, one against one or two against two, under the ways to play. */
  private readonly duelRow: HTMLElement;
  private rankTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly ladderRow: HTMLElement;
  /** In a match against bots, with the Gauntlet chosen: its panel, with the bout to come. */
  private readonly gauntletRow: HTMLElement;
  private readonly onlineRow: HTMLElement;
  /** Watches the summary's card for when it is too tall for the screen and scrolls. */
  private summaryFit: ResizeObserver | undefined;
  /** How the guided first match is offered on the Play page, once main.ts has said. */
  private guide: GuideOffer | null = null;
  private readonly practiceRow: HTMLElement;
  private readonly nameBox: HTMLInputElement;
  private readonly roomBox: HTMLInputElement;
  private readonly roomLine: HTMLElement;
  private readonly shareRow: HTMLElement;
  private readonly copiedLine: HTMLElement;
  private readonly nextRow: HTMLElement;
  private readonly nextButton: HTMLButtonElement;
  private readonly nextLine: HTMLElement;
  /** The room being played in: what it plays now, what it plays next, and whether the player can pick that. */
  private roomPlace: { picks: boolean; now: NextPlace; next: NextPlace | null } | null = null;
  private copiedTimer: ReturnType<typeof setTimeout> | null = null;
  /** What the server last said about itself and about the room code typed, if it could be asked. */
  private lobbyLook: LobbyLook | null = null;
  private roomLook: RoomLook | null = null;
  private readonly teamRow: HTMLElement;
  private readonly teamButtons: HTMLButtonElement[];
  private readonly kindRow: HTMLElement;
  private readonly botsRow: HTMLElement;
  private readonly accountEl: HTMLElement;
  private readonly accountWho: HTMLElement;
  private readonly accountButton: HTMLButtonElement;
  private readonly accountLine: HTMLElement;
  private readonly pauseTitle: HTMLElement;
  private readonly pauseLine: HTMLElement;
  private readonly pauseLeave: HTMLButtonElement;
  private readonly pauseCost: HTMLElement;
  /** The pause as last shown, and when Leave was first pressed while it costs something (0 when it was not). */
  private about: PauseInfo | null = null;
  private leaveAsked = 0;
  private leaveTimer = 0;
  private readonly summaryEl: HTMLElement;
  /** The top plays of a match just ended (plays.ts), shown before its summary, and what ends them on their own. */
  private readonly playsEl: HTMLElement;
  private readonly playsTimers: Array<ReturnType<typeof setTimeout>> = [];
  private playsAt = 0;
  private readonly loadingEl: HTMLElement;
  private readonly buildScreen: BuildScreen;
  /** The clip of the ability looked at on the Heroes page. */
  private readonly preview: AbilityPreview;
  private readonly masteryCard: MasteryCard;
  private readonly tips = new TipDeck();
  private tipTimer = 0;

  /** Who is on each team of the room being played in, and the team the player is on or has asked for. */
  private teamView: { lines: TeamLine[]; asked: number; bots?: boolean } | null = null;
  /** A team clicked in the menu and not yet played on, or null. */
  private pickedTeam: number | null = null;
  /** Puts every setting's control back in step with the settings, after the account changed some. */
  private readonly settingShows: Array<() => void> = [];
  /** The room being played in, or '' when not in one, and what it plays, in words. */
  private inRoom = '';
  /** How well the bots play in the room being played in, when the player can change it there (a room of friends). */
  private roomLevel: Difficulty | null = null;
  private roomAbout = '';
  /** True while the room being played in is free play. */
  private inFreePlay = false;
  private busy = false;
  private busyLabel = '';
  private ready_ = false;
  private action = 'Play';
  /** True while the hero behind the menu is being dragged round. */
  private dragging_ = false;
  /** The hero whose trial is under way, or whose result is shown, for the pause and the result's buttons. */
  private trialHero: HeroId | null = null;

  constructor(
    root: HTMLElement,
    private readonly settings: Settings,
    private readonly callbacks: MenuCallbacks,
    /** The form the player carries on each button of each hero. */
    private readonly builds: Builds = new Builds(null),
    /** The day's and the week's challenges, and where the player stands on them. */
    private readonly challenges: Challenges = new Challenges(null),
  ) {
    const heroButton = (id: HeroId): string => {
      const hero = HERO_DATA[id];
      return `<button type="button" class="hero" data-hero="${id}" style="--hero:${HERO_COLORS[id][0]}" title="${hero.archetype}, ${ROLE_NAMES[hero.role]}"><img class="face" alt="" draggable="false">${svg(ROLE_MARKS[hero.role], 'role')}<b>${hero.archetype}</b></button>`;
    };
    const modeButton = (mode: Mode, name: string, line: string, soon = false): string =>
      `<button type="button" data-mode="${mode}"${soon ? ' class="soon" disabled' : ''}>${MODE_MARKS[mode]}<b>${name}</b><span>${line}</span>${soon ? '<i>Soon</i>' : ''}</button>`;
    this.el = document.createElement('div');
    this.el.className = 'menu';
    this.padNav = new PadNav(this.el, {
      back: () => this.padBack(),
      turn: (step) => {
        if (this.view !== 'pages') return;
        this.go(PAGES[(PAGES.indexOf(this.page) + step + PAGES.length) % PAGES.length]!);
        this.callbacks.onUi?.('press');
      },
      main: () => this.padMain(),
      start: () => this.padStart(),
      moved: () => this.callbacks.onUi?.('hover'),
    });
    this.el.dataset.view = 'title';
    this.el.innerHTML = `
      <img class="m-backdrop" alt="" draggable="false">
      <div class="m-veil"></div>
      <section class="m-title">
        <div class="t-mark">
          <h1>Oathfire</h1>
          <p>Eight heroes &middot; five against five</p>
        </div>
        <div class="t-foot">
          <button type="button" class="t-start" disabled>Loading</button>
          <div class="t-load"><i></i></div>
          <p class="t-step"></p>
          <p class="t-tip"></p>
        </div>
      </section>
      <header class="m-top">
        <button type="button" class="m-back" title="Back to the match (Esc)">&lsaquo; Back</button>
        <div class="m-brand">Oathfire</div>
        <nav class="m-tabs">
          <button type="button" data-page="play">Play</button>
          <button type="button" data-page="heroes">Heroes</button>
          <button type="button" data-page="trials">Trials</button>
          <button type="button" data-page="challenges">Season</button>
          <button type="button" data-page="career">Career</button>
          <button type="button" data-page="settings">Settings</button>
        </nav>
        <div class="account hidden">
          <div class="a-row"><span class="a-who"></span><button type="button" class="a-btn"></button></div>
          <p class="a-line"></p>
        </div>
      </header>
      <section class="m-page" data-page="play">
        <div class="m-guide hidden">
          <p><b>New to Oathfire?</b> Play a guided first match: Ember Run on Vowbridge against easy bots, with a list of things to try, from your first steps to your ultimate.</p>
          <div><button type="button" class="mg-go">Play the guided match</button><button type="button" class="mg-no">No thanks</button></div>
        </div>
        <h2 class="m-h">Choose how to play</h2>
        <div class="modes">
          ${modeButton('skirmish', 'Match against bots', 'Five against five, or a duel of one or two a side, with a bot in every seat but yours.')}
          ${modeButton('online', 'Online match', 'Five against five with real players. Opens when the game server is switched on.', true)}
          ${modeButton('practice', 'Practice yard', 'Dummies to hit and hurt friends to heal, with no one shooting back.')}
        </div>
        <button type="button" class="mg-again hidden">Play the guided first match &rsaquo;</button>
        <div class="m-sub rank-block">
          <div class="rank-kind"><button type="button" data-ranked="off"><b>Casual</b><i>Objective, map and bots</i></button><button type="button" data-ranked="on"><b>Ranked ladder</b><i>Bronze to Champion</i></button><button type="button" data-ranked="gauntlet"><b>Gauntlet</b><i>Beat bot after bot</i></button></div>
        </div>
        <div class="m-sub ladder-block hidden"></div>
        <div class="m-sub gauntlet-block hidden"></div>
        <div class="m-sub games-block">
          <h3>Objective</h3>
          <div class="games">${(Object.keys(GAME_CARDS) as Game[]).map((g) => `<button type="button" data-game="${g}">${GAME_CARDS[g].name}</button>`).join('')}</div>
          <div class="duel-size hidden">${([1, 2] as const).map((n) => `<button type="button" data-duel="${n}"><b>${DUEL_CARDS[n].name}</b><i>${DUEL_CARDS[n].line}</i></button>`).join('')}</div>
          <p class="g-line"></p>
        </div>
        <div class="m-sub maps-block">
          <h3>Map<em class="mp-line"></em></h3>
          <div class="maps" style="--maps:${MAP_CARDS.length}">${MAP_CARDS.map((m) => `<button type="button" data-map="${m.id}"><img alt="" draggable="false" src="${mapPicture(m.id)}"><b>${m.name}</b></button>`).join('')}</div>
        </div>
        <div class="m-sub levels-block">
          <h3><span class="l-head">Bots</span><button type="button" class="l-match" aria-pressed="false" title="Bots that ease off or sharpen as you play, so matches stay close"><i></i>Match me</button></h3>
          <div class="levels">${DIFFICULTIES.map((d) => `<button type="button" data-difficulty="${d}">${LEVELS[d].name}</button>`).join('')}</div>
          <p class="l-line"></p>
        </div>
        <div class="m-sub online hidden">
          <div class="o-kind"><button type="button" data-kind="quick"><b>Quick play</b><i>Play with whoever is online</i></button><button type="button" data-kind="private"><b>Private room</b><i>Host friends: a match, a duel or free play</i></button></div>
          <div class="o-bots"><span>Bots</span><button type="button" data-bots="on"><b>Fill empty seats</b><i>Bots play every seat nobody does</i></button><button type="button" data-bots="off"><b>No bots</b><i>Only the people in the room</i></button></div>
          <label>Your name<input type="text" class="o-name" maxlength="16" placeholder="Player" autocomplete="off" spellcheck="false"></label>
          <label>Room code<input type="text" class="o-room" maxlength="5" placeholder="New room" autocomplete="off" spellcheck="false"></label>
          <p class="o-line"></p>
          <div class="o-share hidden"><button type="button" class="o-invite">Copy invite link</button><span class="o-copied"></span></div>
          <div class="o-next hidden"><p class="o-next-line"></p><button type="button" class="o-next-pick"></button></div>
          <div class="o-teams hidden"><span>Play on</span><button type="button" data-team="0"><b>Team 1</b><i></i></button><button type="button" data-team="1"><b>Team 2</b><i></i></button></div>
        </div>
        <div class="m-sub practice-block hidden">
          <p>Dummies stand about the Proving Yard to be hit, some tougher than others, and three hurt friends with blue sashes stand by the start to be healed and shielded. Every form of every ability can be tried here, earned or not.</p>
          <button type="button" class="p-trials">Each hero has a trial here too: four tasks against the clock &rsaquo;</button>
        </div>
      </section>
      <section class="m-page" data-page="heroes">
        <div class="heroes">${HERO_IDS.map(heroButton).join('')}</div>
        <div class="chosen">
          <div><p class="h-role"></p><h2 class="h-name"></h2><p class="h-title"></p></div>
          <div class="bodies"><button type="button" data-body="female"></button><button type="button" data-body="male"></button></div>
        </div>
        <p class="h-line"></p>
        <div class="controls"></div>
        <p class="moves"></p>
      </section>
      <section class="m-page" data-page="trials"></section>
      <section class="m-page" data-page="challenges"></section>
      <section class="m-page" data-page="career"></section>
      <section class="m-page" data-page="settings">
        <h2 class="m-h">Settings</h2>
        ${SETTINGS_MARKUP}
      </section>
      <div class="m-dock">
        <button type="button" class="m-chal" title="The season's track, today's challenges and this week's"></button>
        <button type="button" class="m-who" title="Choose a hero"><img alt="" draggable="false"><span><b></b><i></i></span><em>Change</em></button>
        <p class="m-what"></p>
        <button type="button" class="play" disabled>Loading&hellip;</button>
        <p class="foot"></p>
      </div>
      <section class="m-pause">
        <div class="p-card">
          <h2 class="p-title">Paused</h2>
          <p class="p-line"></p>
          <button type="button" class="play p-resume">Resume</button>
          <button type="button" class="p-btn" data-go="heroes">Change hero</button>
          <button type="button" class="p-btn" data-go="settings">Settings</button>
          <button type="button" class="p-btn p-guide hidden">Hide the guide</button>
          <button type="button" class="p-btn p-trial hidden">Start the trial again</button>
          <button type="button" class="p-btn p-leave">Leave match</button>
          <p class="p-cost" aria-live="polite"></p>
          <p class="moves"></p>
        </div>
      </section>
      <section class="m-summary"></section>
      <section class="m-plays"></section>
      <section class="m-loading">
        <img class="l-pic" alt="" draggable="false">
        <div class="l-text">
          <p class="l-kind"></p>
          <h2 class="l-name"></h2>
          <div class="l-bar"><i></i></div>
          <p class="l-step"></p>
          <p class="l-tip"></p>
        </div>
      </section>`;
    root.appendChild(this.el);

    const q = this.q;
    this.playButton = q('.m-dock .play');
    this.foot = q('.m-dock .foot');
    this.soundState = q('.sound-state');
    this.startButton = q('.t-start');
    this.loadBar = q('.t-load i');
    this.loadStepEl = q('.t-step');
    this.titleTip = q('.t-tip');
    this.backdrop = q('.m-backdrop');
    this.heroNameEl = q('.h-name');
    this.heroTitle = q('.h-title');
    this.heroRole = q('.h-role');
    this.heroLine = q('.h-line');
    this.controls = q('.controls');
    this.dockFace = q('.m-who img');
    this.dockName = q('.m-who b');
    this.dockRole = q('.m-who i');
    this.dockWhat = q('.m-what');
    this.gamesRow = q('.games-block');
    this.gameLine = q('.g-line');
    this.levelLine = q('.l-line');
    this.matchButton = q<HTMLButtonElement>('.l-match');
    this.mapLine = q('.mp-line');
    this.playPage = q('.m-page[data-page="play"]');
    this.mapsRow = q('.maps-block');
    this.levelsRow = q('.levels-block');
    this.rankRow = q('.rank-block');
    this.duelRow = q('.duel-size');
    this.ladderRow = q('.ladder-block');
    this.gauntletRow = q('.gauntlet-block');
    this.onlineRow = q('.online');
    this.practiceRow = q('.practice-block');
    this.nameBox = q('.o-name');
    this.roomBox = q('.o-room');
    this.roomLine = q('.o-line');
    this.shareRow = q('.o-share');
    this.copiedLine = q('.o-copied');
    this.nextRow = q('.o-next');
    this.nextButton = q<HTMLButtonElement>('.o-next-pick');
    this.nextLine = q('.o-next-line');
    this.teamRow = q('.o-teams');
    this.teamButtons = [...this.teamRow.querySelectorAll<HTMLButtonElement>('button')];
    this.kindRow = q('.o-kind');
    this.botsRow = q('.o-bots');
    this.accountEl = q('.account');
    this.accountWho = q('.a-who');
    this.accountButton = q('.a-btn');
    this.accountLine = q('.a-line');
    this.pauseTitle = q('.p-title');
    this.pauseLine = q('.p-line');
    this.pauseLeave = q('.p-leave');
    this.pauseCost = q('.p-cost');
    this.summaryEl = q('.m-summary');
    this.playsEl = q('.m-plays');
    this.playsEl.addEventListener('click', () => this.endPlays(true));
    this.loadingEl = q('.m-loading');
    this.titleTip.textContent = sayKeys(this.tips.next(), this.settings.keys);

    for (const button of this.kindRow.querySelectorAll<HTMLButtonElement>('button')) {
      button.addEventListener('click', () => {
        this.settings.roomKind = button.dataset.kind === 'private' ? 'private' : 'quick';
        // A duel and free play are only ever a private room: Quick play goes back to a skirmish.
        if (this.settings.roomKind === 'quick' && HOSTED.includes(this.settings.game)) this.settings.game = 'skirmish';
        this.showChoice();
        this.callbacks.onChoice();
      });
    }
    for (const button of this.botsRow.querySelectorAll<HTMLButtonElement>('button')) {
      button.addEventListener('click', () => {
        const on = button.dataset.bots === 'on';
        if (this.settings.game === 'freeplay') this.settings.freeBots = on;
        else if (this.settings.game === 'duel') this.settings.duelBots = on;
        else this.settings.roomBots = on;
        this.showChoice();
        this.callbacks.onChoice();
      });
    }
    for (const button of this.teamButtons) {
      button.addEventListener('click', () => {
        if (!this.teamView) return;
        const team = Number(button.dataset.team);
        this.pickedTeam = team === this.teamView.asked ? null : team;
        this.showTeams();
        this.callbacks.onChoice();
      });
    }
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
      this.showChoice();
      this.callbacks.onChoice();
    });
    q('.o-invite').addEventListener('click', () => void this.copyInvite());
    this.nextButton.addEventListener('click', () => {
      const ask = this.nextAsk();
      if (ask) this.callbacks.onNext?.(ask.game, ask.map);
    });
    // Enter in either box is the same as pressing the big button.
    for (const box of [this.nameBox, this.roomBox]) {
      box.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !this.playButton.disabled) this.callbacks.onPlay();
      });
    }
    // The list of the hero's abilities, where the player also picks the form of each button. It draws and keeps itself; the menu shows it and listens.
    // Beside it, a clip of the ability looked at, in the column above the dock.
    const key = (slot: AbilitySlot): string => keysHtml(this.settings.keys, SLOT_ACTION[slot]);
    this.preview = new AbilityPreview({ picture: pictureOf, key });
    this.q('.m-dock').before(this.preview.el);
    this.buildScreen = new BuildScreen(this.builds, {
      list: this.controls,
      picture: pictureOf,
      key,
      onChange: () => {
        this.showChoice();
        this.callbacks.onChoice();
      },
      onLook: (slot, form) => this.preview.show(this.settings.hero, slot, form),
    });
    this.controls.after(this.buildScreen.el);
    this.masteryCard = new MasteryCard(this.builds, {
      onChange: () => {
        this.showChoice();
        this.callbacks.onChoice();
        this.callbacks.onTitle?.();
      },
    });
    this.buildScreen.el.after(this.masteryCard.el);
    for (const line of this.el.querySelectorAll('.moves')) line.innerHTML = movesHtml(this.settings.keys);

    // The menu's small sounds: the pointer coming onto something that can be pressed, and a press.
    let pointedAt: Element | null = null;
    const pressable = (target: EventTarget | null): HTMLElement | null =>
      target instanceof Element ? target.closest<HTMLElement>('button:not(:disabled), select, label.check') : null;
    this.el.addEventListener('pointerover', (event) => {
      const at = pressable(event.target);
      if (at === pointedAt) return;
      pointedAt = at;
      if (at) this.callbacks.onUi?.('hover');
    });
    const maps = q<HTMLElement>('.maps');
    const mapAt = (event: Event): void => this.showMapLine((event.target as Element).closest<HTMLElement>('[data-map]')?.dataset.map);
    maps.addEventListener('pointerover', mapAt);
    maps.addEventListener('focusin', mapAt);
    maps.addEventListener('pointerleave', () => this.showMapLine());
    maps.addEventListener('focusout', () => this.showMapLine());
    this.el.addEventListener('click', (event) => {
      const at = pressable(event.target);
      if (at instanceof HTMLButtonElement) this.callbacks.onUi?.(at.dataset.hero ? 'pick' : 'press');
    });

    this.playButton.addEventListener('click', () => this.callbacks.onPlay());
    this.startButton.addEventListener('click', () => this.begin());
    q<HTMLButtonElement>('.m-who').addEventListener('click', () => this.go('heroes'));
    q<HTMLButtonElement>('.m-chal').addEventListener('click', () => this.go('challenges'));
    q<HTMLButtonElement>('.m-back').addEventListener('click', () => this.backToPause());
    for (const tab of this.el.querySelectorAll<HTMLButtonElement>('.m-tabs [data-page]')) tab.addEventListener('click', () => this.go(tab.dataset.page as MenuPage));
    q<HTMLButtonElement>('.p-resume').addEventListener('click', () => this.callbacks.onResume());
    this.pauseLeave.addEventListener('click', () => this.leavePressed());
    for (const button of this.el.querySelectorAll<HTMLButtonElement>('.p-btn[data-go]')) button.addEventListener('click', () => this.go(button.dataset.go as MenuPage));
    q<HTMLButtonElement>('.sound-test').addEventListener('click', () => this.callbacks.onSoundTest());
    const playGuided = (): void => {
      // The guided match is a match against easy bots, so the Play page is set to show just that.
      Object.assign(this.settings, { mode: 'skirmish', ...GUIDED });
      this.showChoice();
      this.callbacks.onSettings(this.settings, 'difficulty');
      this.callbacks.onGuide?.('play');
    };
    q<HTMLButtonElement>('.mg-go').addEventListener('click', playGuided);
    q<HTMLButtonElement>('.mg-again').addEventListener('click', playGuided);
    q<HTMLButtonElement>('.mg-no').addEventListener('click', () => this.callbacks.onGuide?.('skip'));
    q<HTMLButtonElement>('.p-guide').addEventListener('click', () => this.callbacks.onGuide?.('hide'));
    q<HTMLButtonElement>('.p-trials').addEventListener('click', () => this.go('trials'));
    q<HTMLButtonElement>('.p-trial').addEventListener('click', () => {
      if (this.trialHero) this.callbacks.onTrial?.('again', this.trialHero);
    });
    // The Trials page: a hero's card shows their trial in full, and its button starts it.
    q('.m-page[data-page="trials"]').addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      const go = target.closest<HTMLElement>('[data-trial-go]');
      if (go) return this.callbacks.onTrial?.('start', go.dataset.trialGo as HeroId);
      // Picking a hero's trial picks the hero, as their button on the Heroes page does.
      const pick = target.closest<HTMLElement>('[data-trial-pick]');
      if (pick && pick.dataset.trialPick !== this.settings.hero) {
        this.settings.hero = pick.dataset.trialPick as HeroId;
        this.showChoice();
        this.showTrials();
        this.callbacks.onChoice();
      }
    });
    this.summaryEl.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      const trial = target.closest<HTMLElement>('[data-trial-do]');
      if (trial && this.trialHero) return this.callbacks.onTrial?.(trial.dataset.trialDo as 'again' | 'stay' | 'list', this.trialHero);
      if (target.closest('.r-again')) this.callbacks.onPlay();
      else if (target.closest('.r-menu')) this.callbacks.onLeave();
      else if (target.closest('.r-forms')) this.go('heroes');
      const tab = target.closest<HTMLElement>('[data-r]');
      if (tab) {
        for (const t of this.summaryEl.querySelectorAll<HTMLElement>('[data-r]')) t.classList.toggle('on', t === tab);
        for (const part of ['you', 'plays', 'all']) this.summaryEl.querySelector(`.r-${part}`)?.classList.toggle('hidden', tab.dataset.r !== part);
        this.fitSummary(true);
      }
    });
    // A run of the Gauntlet given up, for a new one from the first bout.
    // The run's bouts name themselves where they are pointed at, on the Play page and in a bout's summary.
    bindGauntlet(this.gauntletRow);
    bindGauntlet(this.summaryEl);
    this.gauntletRow.addEventListener('click', (event) => {
      if (!(event.target as HTMLElement).closest('[data-gauntlet="restart"]')) return;
      this.settings.gauntlet = gauntletText(giveUpRun(this.gauntlet));
      this.showChoice();
      this.callbacks.onChoice();
    });
    for (const button of this.duelRow.querySelectorAll<HTMLButtonElement>('[data-duel]')) {
      button.addEventListener('click', () => {
        this.settings.duelSize = button.dataset.duel === '2' ? 2 : 1;
        this.showChoice();
        this.callbacks.onChoice();
      });
    }
    for (const button of this.el.querySelectorAll<HTMLButtonElement>('[data-ranked]')) {
      button.addEventListener('click', () => {
        this.settings.ranked = button.dataset.ranked === 'on';
        this.settings.gauntletOn = button.dataset.ranked === 'gauntlet';
        this.showChoice();
        this.callbacks.onChoice();
      });
    }
    for (const button of this.el.querySelectorAll<HTMLButtonElement>('[data-mode], [data-game], [data-map], [data-hero], [data-body], [data-difficulty]')) {
      button.addEventListener('click', () => {
        const s = this.settings;
        if (button.dataset.mode) s.mode = button.dataset.mode as Mode;
        if (button.dataset.game) s.game = button.dataset.game as Game;
        // A duel and free play are hosted for friends in a private room online. A duel is also played against bots.
        if (HOSTED.includes(s.game) && s.mode === 'online' && button.dataset.game) s.roomKind = 'private';
        if (!playable(s.game, s)) s.game = 'skirmish';
        if (button.dataset.map) s.map = button.dataset.map;
        if (button.dataset.hero) s.hero = button.dataset.hero as HeroId;
        if (button.dataset.body) s.body = button.dataset.body as Body;
        if (button.dataset.difficulty) {
          s.difficulty = button.dataset.difficulty as Difficulty;
          // A setting chosen for a match against bots is played all match: the bots no longer match the player.
          const wasMatched = s.mode === 'skirmish' && s.matchBots;
          if (wasMatched) s.matchBots = false;
          this.showChoice();
          this.callbacks.onSettings(s, 'difficulty');
          if (wasMatched) this.callbacks.onSettings(s, 'matchBots');
          return;
        }
        this.showChoice();
        this.callbacks.onChoice();
      });
    }
    this.matchButton.addEventListener('click', () => {
      this.settings.matchBots = !this.settings.matchBots;
      this.showChoice();
      this.callbacks.onSettings(this.settings, 'matchBots');
    });
    this.settingShows.push(...bindSettings(this.el, settings, (key) => this.callbacks.onSettings(this.settings, key)));
    bindSeason(this.q('.m-page[data-page="challenges"]'));
    // The player's card at the top of the Career page: its name is the one played under online.
    bindCardEditor(this.q('.m-page[data-page="career"]'), { settings: this.settings, builds: this.builds }, (key) => this.callbacks.onSettings(this.settings, key));

    // The title gives way to the menu at a click or a key, which also lets the browser start the sound.
    this.el.addEventListener('pointerdown', (event) => {
      if (this.view === 'title' && this.ready_ && !(event.target as Element).closest('button')) this.begin();
    });
    document.addEventListener('keydown', (event) => this.key(event));
    window.addEventListener('resize', () => {
      if (this.view === 'summary') this.fitSummary(true);
      this.fitPlay(true);
    });
    this.watchPlay();
    this.dragToSpin();
    // Fitted at once, so the title is in its place while the game loads; the game fits it again each frame after.
    this.fit(window.innerWidth, window.innerHeight);
    this.showChoice();
    if (!window.matchMedia('(pointer: fine)').matches) this.setFoot('Oathfire needs a mouse and a keyboard.', true);
  }

  // ------------------------------------------------------------------ views

  /** What the menu is showing. */
  get current(): MenuView {
    return this.view;
  }

  /** The page under the tabs that is up, or was up last. */
  get currentPage(): MenuPage {
    return this.page;
  }

  /** True while the hero should stand behind the menu: on the title, the pages and the summary. */
  get staged(): boolean {
    return this.view === 'title' || this.view === 'pages' || this.view === 'summary';
  }

  /** Where the summary on the left ends, as a share of the menu's width, and the window size it was measured at. */
  private summaryEnds = 0;
  private summaryFor = '';

  /** Where the panel on the left ends and the dock on the right starts, in pixels, and the window size they were measured at. */
  private edges = { panel: 0, dock: 0 };
  private edgesFor = '';

  /** How far over the screen the hero should stand, from 0 at the left edge to 1 at the right, for a screen `width` pixels wide. */
  across(width: number): number {
    // Two thirds of the way over the menu's frame: the screen itself unless it is wider than the Display width.
    if (this.view === 'title') {
      const whole = Math.max(1, this.el.clientWidth);
      return (this.inset + 0.67 * (whole - 2 * this.inset)) / whole;
    }
    // A closed menu is not laid out, so there is nothing to measure.
    if (this.view === 'closed') return 0.6;
    // The summary leaves the screen free right of it, where the winning team lines up: halfway along that.
    if (this.view === 'summary') {
      const size = `${window.innerWidth}x${window.innerHeight}:${this.inset}`;
      if (size !== this.summaryFor) {
        this.summaryFor = size;
        this.summaryEnds = (this.summaryEl.offsetLeft + this.summaryEl.offsetWidth) / Math.max(1, this.el.clientWidth);
      }
      // Out to the screen's own edge even where the menu keeps to the middle of a wide screen: the line-up is the
      // world, not the menu, and the stage fits it into the room between here and the right edge (stage.ts update).
      if (this.summaryEnds > 0) return Math.min(0.78, Math.max(0.5, (this.summaryEnds + 1) / 2));
    }
    // Between the end of the panel on the left and the start of the dock at the bottom right. The menu is laid
    // out by the window's size, so it is measured again only when that changes.
    const size = `${window.innerWidth}x${window.innerHeight}:${this.inset}`;
    if (size !== this.edgesFor) {
      this.edgesFor = size;
      const page = this.el.querySelector<HTMLElement>('.m-page')!;
      const dock = this.el.querySelector<HTMLElement>('.m-dock')!;
      this.edges.panel = page.offsetLeft + page.offsetWidth;
      this.edges.dock = dock.offsetLeft;
    }
    const scale = width / Math.max(1, this.el.clientWidth);
    const middle = ((this.edges.panel + this.edges.dock) / 2) * scale;
    return Math.min(0.75, Math.max(0.5, middle / width));
  }

  /** How far in from each side of the screen the menu keeps, in pixels, and the screen and setting that was worked out for. */
  private inset = 0;
  private fitFor = '';

  /**
   * Keeps the menu within the middle of a screen wider than the Display width setting, as the display in play is
   * (hud.ts fit): on a 32:9 screen kept to 16:9 the panel, the dock and the title sit a quarter of the screen in from
   * each side, and the world fills the rest. Cheap to call every frame: it only touches the page when something changed.
   */
  fit(width: number, height: number): void {
    const key = `${width}x${height}:${this.settings.hudWidth}`;
    if (key === this.fitFor) return;
    this.fitFor = key;
    this.inset = hudInset(width, height, this.settings.hudWidth);
    this.el.style.setProperty('--inset', `${this.inset}px`);
    this.fitPlay(true);
  }

  /** True while the hero behind the menu is being dragged round. */
  get dragging(): boolean {
    return this.dragging_;
  }

  private setView(view: MenuView): void {
    if (view !== this.view && view !== 'closed') this.openedAt = performance.now();
    // A first press on Leave is forgotten once the pause is put away.
    if (view !== 'pause' && this.leaveAsked) this.standDown();
    if (view !== 'summary') this.endPlays();
    // A controller's ring starts afresh in a new view, where the menu says.
    if (view !== this.view) this.padNav.reset();
    this.view = view;
    this.el.dataset.view = view;
    this.el.classList.toggle('hidden', view === 'closed');
    this.el.classList.toggle('in-match', this.inMatch);
    this.preview.setActive(view === 'pages' && this.page === 'heroes');
  }

  /** The title gives way to the Play page. */
  private begin(): void {
    if (this.view !== 'title' || !this.ready_) return;
    this.callbacks.onUi?.('press');
    this.go('play');
  }

  /** Opens a page under the tabs. */
  go(page: MenuPage): void {
    if (page !== this.page) this.padNav.reset();
    this.page = page;
    this.showChallenges();
    if (page === 'career') this.q('.m-page[data-page="career"]').innerHTML = careerPage(this.builds, this.settings.body, (game, map) => whereText(game as Game, map), Date.now(), cardSection({ settings: this.settings, builds: this.builds }) + ladderCareer(this.ladder) + gauntletCareer(gauntletFrom(this.settings.gauntlet)) + standCareer(lastStandFrom(this.settings.lastStand)));
    if (page === 'trials') this.showTrials();
    this.el.dataset.page = page;
    for (const tab of this.el.querySelectorAll<HTMLElement>('.m-tabs [data-page]')) tab.classList.toggle('on', tab.dataset.page === page);
    for (const el of this.el.querySelectorAll<HTMLElement>('.m-page')) el.classList.toggle('on', el.dataset.page === page);
    this.setView('pages');
    if (page === 'play') this.fitPlay(true);
  }

  /**
   * Opens the menu over the sitting under way, as Esc does: the pause, if the player has been playing in it;
   * else the pages. `inMatch` says which.
   */
  open(inMatch: boolean, about: PauseInfo | null): void {
    this.inMatch = inMatch;
    if (this.view === 'summary' || this.view === 'loading') return this.setView(this.view);
    if (inMatch && about) this.pause(about);
    else if (this.view === 'title') this.setView('title');
    else this.go(this.page);
  }

  /** Shows the pause over the match as it stands. */
  pause(about: PauseInfo): void {
    this.inMatch = true;
    this.pauseTitle.textContent = about.title;
    this.pauseLine.textContent = about.line;
    this.about = about;
    this.standDown();
    this.setView('pause');
  }

  /**
   * Leave, from the pause: at once where nothing is lost, else the first press says what leaving costs and asks
   * for a second, which must come within a few seconds.
   */
  private leavePressed(): void {
    if (!this.about?.cost || (this.leaveAsked && performance.now() - this.leaveAsked < LEAVE_WAIT)) {
      this.standDown();
      this.callbacks.onLeave();
      return;
    }
    this.leaveAsked = performance.now();
    this.pauseLeave.textContent = 'Press again to leave';
    this.pauseLeave.classList.add('asking');
    this.pauseCost.textContent = this.about.cost;
    this.pauseCost.classList.add('on');
    window.clearTimeout(this.leaveTimer);
    this.leaveTimer = window.setTimeout(() => this.standDown(), LEAVE_WAIT);
  }

  /** Leave goes back to a single button, as it is when the pause opens. */
  private standDown(): void {
    window.clearTimeout(this.leaveTimer);
    this.leaveAsked = 0;
    this.pauseLeave.textContent = this.about?.leave ?? 'Leave match';
    this.pauseLeave.classList.remove('asking');
    this.pauseCost.classList.remove('on');
  }

  private backToPause(): void {
    if (!this.inMatch) return;
    this.setView('pause');
  }

  /** Offers the guided first match on the Play page: a banner to someone new, a small link to anyone else. */
  offerGuide(offer: GuideOffer): void {
    this.guide = offer;
    this.showGuide();
  }

  /**
   * The banner offers a match against bots, so it stands at the top while that is chosen. Once someone new turns to
   * Online or the Practice yard it steps down to the small link, and the boxes for what they chose fit on the page.
   */
  private showGuide(): void {
    const banner = this.guide === 'banner' && this.settings.mode === 'skirmish';
    this.q('.m-guide').classList.toggle('hidden', !banner);
    // Inside an online room it would only take the room's place on the page.
    const inRoom = this.settings.mode === 'online' && this.inRoom !== '';
    this.q('.mg-again').classList.toggle('hidden', this.guide === null || banner || inRoom);
  }

  /**
   * The words for a map beside the Map heading: the one the pointer or the controller's ring is on, or else the one
   * chosen. They take no room of their own, so five maps stay in one row.
   */
  private showMapLine(id: string = this.settings.map): void {
    this.mapLine.textContent = MAP_CARDS.find((m) => m.id === id)?.line ?? '';
  }

  /** Draws the Trials page again, with the chosen hero's trial in full. */
  private showTrials(): void {
    const page = this.q<HTMLElement>('.m-page[data-page="trials"]');
    const scroll = page.scrollTop;
    page.innerHTML = trialsPage(this.builds, this.settings.body, this.settings.hero, this.settings.keys);
    page.scrollTop = scroll;
  }

  /** Puts "Start the trial again" in the pause while a hero's trial is under way, or takes it out with null. */
  setTrialOn(hero: HeroId | null): void {
    if (hero) this.trialHero = hero;
    this.q('.p-trial').classList.toggle('hidden', !hero);
  }

  /** Shows how a trial went, in the summary's place. */
  trialResult(result: TrialResult): void {
    this.trialHero = result.hero;
    this.endPlays();
    this.summaryEl.innerHTML = trialResultHtml(result);
    this.setView('summary');
  }

  /** The pause's own room, where something shown beside its card goes: the practice yard's controls. */
  get pauseRoom(): HTMLElement {
    return this.q('.m-pause');
  }

  /** Puts "Hide the guide" in the pause while the guide is up in the match under way. */
  setGuideOn(on: boolean): void {
    this.q('.p-guide').classList.toggle('hidden', !on);
  }

  /** Takes the menu away: play goes on. */
  close(): void {
    this.setView('closed');
    this.loadingEl.classList.remove('on');
  }

  /** There is no longer a sitting the menu can go back to. */
  leftMatch(): void {
    this.inMatch = false;
    this.el.classList.remove('in-match');
  }

  // ------------------------------------------------------------- a controller

  /** Once a frame while the menu is up and play is not: a controller finds its way round it (padNav.ts). */
  padFrame(dt: number, pad: Pad): void {
    if (this.view === 'closed' || this.view === 'loading') return this.padNav.hide();
    // On the title, the bottom button or the menu button opens the menu, as a click anywhere does.
    if (this.view === 'title' && (pad.pressed.has('a') || pad.pressed.has('menu'))) return this.begin();
    // While the top plays are up, the face and menu buttons move on to the summary, and nothing else is chosen.
    if (this.playing) {
      if (pad.pressed.has('a') || pad.pressed.has('b') || pad.pressed.has('menu')) this.endPlays(true);
      return this.padNav.hide();
    }
    this.padNav.frame(dt, pad);
  }

  /** The controller's right face button: out of where the menu is, as Esc does, and from the pause back into play. */
  private padBack(): void {
    if (this.view === 'pause') this.callbacks.onResume();
    else if (this.view === 'pages' && this.inMatch) this.backToPause();
    else if (this.view === 'pages' && this.page !== 'play') this.go('play');
    else return;
    this.callbacks.onUi?.('press');
  }

  /** The controller's menu button: the main button of what the menu shows. */
  private padMain(): void {
    if (this.view === 'title') return this.begin();
    const main = this.view === 'pause' ? this.q<HTMLButtonElement>('.p-resume') : this.view === 'summary' ? this.q<HTMLButtonElement>('.r-again') : this.view === 'pages' ? this.playButton : null;
    if (main && !main.disabled) main.click();
  }

  /** Where a controller's ring starts in what the menu shows now. */
  private padStart(): HTMLElement | null {
    if (this.view === 'title') return this.startButton;
    if (this.view === 'pause') return this.q('.p-resume');
    if (this.view === 'summary') return this.el.querySelector('.r-again') ?? this.el.querySelector('.r-menu');
    if (this.page === 'play' && !this.playButton.disabled) return this.playButton;
    return this.q(`.m-tabs [data-page="${this.page}"]`);
  }

  private key(event: KeyboardEvent): void {
    // Any key moves on from the top plays to the summary, but not one held down from the fight.
    if (this.playing) {
      if (!event.repeat) this.endPlays(true);
      return;
    }
    // The title begins with a key as well as a click. A key press, like a click, lets the browser start the sound.
    if (this.view === 'title') {
      const begins = event.key === 'Enter' || event.key === ' ' || event.key.length === 1;
      if (begins && this.ready_ && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        this.begin();
      }
      return;
    }
    if (event.key !== 'Escape' || this.view === 'closed' || this.view === 'loading') return;
    // The press of Esc that freed the mouse can arrive here too: it opened the menu, and must not also close a part of it.
    if (performance.now() - this.openedAt < 350) return;
    if (this.view === 'pages' && this.inMatch) this.backToPause();
    else if (this.view === 'pages' && this.page !== 'play') this.go('play');
  }

  /** Dragging anywhere the menu has nothing turns the hero standing behind it. */
  private dragToSpin(): void {
    let lastX = 0;
    this.el.addEventListener('pointerdown', (event) => {
      if (!this.staged || event.button !== 0) return;
      const target = event.target as Element;
      if (target !== this.el && !target.classList.contains('m-veil') && !target.classList.contains('m-page') && !target.classList.contains('m-title')) return;
      this.dragging_ = true;
      lastX = event.clientX;
      this.el.setPointerCapture(event.pointerId);
      this.el.classList.add('spinning');
    });
    this.el.addEventListener('pointermove', (event) => {
      if (!this.dragging_) return;
      this.callbacks.onSpin?.((event.clientX - lastX) * 0.011);
      lastX = event.clientX;
    });
    const stop = (): void => {
      this.dragging_ = false;
      this.el.classList.remove('spinning');
    };
    this.el.addEventListener('pointerup', stop);
    this.el.addEventListener('pointercancel', stop);
  }

  // ---------------------------------------------------------------- loading

  /** While the game loads: what it is doing, and about how far along it is, 0 to 1. */
  loadStep(text: string, share: number): void {
    this.loadStepEl.textContent = text;
    this.loadBar.style.transform = `scaleX(${Math.max(0, Math.min(1, share)).toFixed(3)})`;
  }

  /** The world and the hero standing in it are on screen: the picture held up while they loaded can go. */
  worldShown(): void {
    this.el.classList.add('world-up');
  }

  /**
   * Puts up a loading screen while a map is raised or a match server answers, or takes it down with null. Taken
   * down without play starting, the menu goes back to what it showed before.
   */
  loading(info: LoadingInfo | null): void {
    if (!info) {
      if (this.view === 'loading') this.setView(this.underLoading);
      this.loadingEl.classList.remove('on');
      return;
    }
    if (this.view !== 'loading') this.underLoading = this.view === 'closed' ? 'pages' : this.view;
    const picture = this.q<HTMLImageElement>('.l-pic');
    if (info.map) show(picture, loadingPicture(info.map));
    else show(picture, tallPicture(this.settings.hero, this.settings.body));
    picture.classList.toggle('hero', !info.map);
    this.q('.l-kind').textContent = info.kind;
    this.q('.l-name').textContent = info.name;
    this.q('.l-step').textContent = info.step;
    this.q('.l-tip').textContent = sayKeys(this.tips.next(), this.settings.keys);
    this.loadingEl.classList.add('on');
    this.setView('loading');
  }

  /** Moves the tip on the title along now and then, while the game loads, and keeps the challenges' time left fresh. */
  update(dt: number): void {
    if (this.view === 'pages' && performance.now() - this.challengesShown > 20_000) this.showChallenges();
    if (this.view !== 'title') return;
    this.tipTimer += dt;
    if (this.tipTimer > 7) {
      this.tipTimer = 0;
      this.titleTip.textContent = sayKeys(this.tips.next(), this.settings.keys);
    }
  }

  // ---------------------------------------------------------------- summary

  /** Shows how a match went, or clears it away with null. */
  summary(result: MatchResult | null): void {
    if (!result) {
      this.endPlays();
      clearTimeout(this.rankTimer);
      this.summaryEl.innerHTML = '';
      if (this.view === 'summary') this.go(this.page);
      return;
    }
    const stand = result.stand;
    // A run of Last Stand always ends overrun: its summary says how far it got, and whether that is the best yet.
    const title = stand ? (stand.best && stand.held > 0 ? 'A new best' : stand.left ? 'Run left' : 'Overrun')
      : result.outcome === 'won' ? 'Victory' : result.outcome === 'lost' ? 'Defeat' : 'A draw';
    const score = stand
      ? `<b>${stand.held}</b><span>${stand.held === 1 ? 'wave held' : 'waves held'}</span>`
      : `<b>${result.ours}</b><span>to</span><b>${result.theirs}</b>`;
    const { hero, body } = result;
    const colour = HERO_COLORS[hero][0];
    // Four tiles stand in one row; five or six in two.
    const tiles = (statTiles(result.rows).match(/class="r-stat/g) ?? []).length;
    const short = shortName(heroName(hero, body));
    const plays = topPlays(result.rows);
    this.summaryEl.innerHTML = `
      <div class="r-card ${result.outcome}" style="--hero:${colour}">
        <div class="r-banner">
          <h2>${title}</h2>
          <p class="r-score">${score}</p>
          <p class="r-what">${esc(result.title)}</p>
        </div>
        <div class="r-tabs"><button type="button" data-r="you" class="on">Your match</button>${plays.length > 0 ? '<button type="button" data-r="plays">Top plays</button>' : ''}<button type="button" data-r="all">Both teams</button></div>
        <div class="r-you">
          <div class="r-hero"><img alt="" draggable="false" src="${facePicture(hero, body)}">${this.builds.mastery(hero) > 0 ? levelBadge(this.builds.level(hero).level) : ''}<div><b>${esc(heroName(hero, body))}</b>${wornTitle(this.builds, hero) ? `<em class="r-title">${esc(wornTitle(this.builds, hero))}</em>` : ''}<span>${ROLE_NAMES[HERO_DATA[hero].role]}</span></div></div>
          <div class="r-stats" data-n="${tiles}">${statTiles(result.rows, result.bests, short)}</div>
          ${result.ladder ? ladderNews(result.ladder) : ''}
          ${result.gauntlet ? gauntletNews(result.gauntlet, { hero: this.settings.hero, body: this.settings.body }) : ''}
          ${result.matched ? matchedNews(result.matched) : ''}
          ${stand ? standNews(stand) : ''}
          ${oathLine(result.oath)}
          ${this.earnedLine(hero, body, result.earned)}
          ${this.masteryLine(hero, body, result.earned)}
          ${challengesNews(result.challenges ?? [])}
          ${result.season ? seasonNews(result.season) : ''}
        </div>
        ${plays.length > 0 ? `<div class="r-plays hidden">${playsList(plays)}</div>` : ''}
        <div class="r-all tally hidden">${teamTables(result.rows)}</div>
        <div class="r-buttons">
          <button type="button" class="play r-again">${esc(result.again ?? 'Play again')}</button>
          <button type="button" class="r-menu">Main menu</button>
        </div>
        ${result.note ? `<p class="r-note">${esc(result.note)}</p>` : ''}
      </div>`;
    this.setView('summary');
    this.watchSummary();
    this.showPlays(plays);
    if (plays.length === 0) this.cueRank();
  }

  /**
   * A summary with much to say (a ranked match, challenges, the season's points) is drawn closer, in two steps, until
   * it fits the screen, so what the match gave is seen without scrolling (menu.css, `.tight` and `.tighter`). One that
   * still does not fit scrolls, its buttons held at its foot, and is marked so a shade falls behind them. `fresh`
   * starts again from the roomiest, as when the screen changes size or another tab is shown; otherwise it only draws
   * closer, so the card never flickers between the two.
   */
  private fitSummary(fresh: boolean): void {
    const card = this.summaryEl.querySelector<HTMLElement>('.r-card');
    if (!card) return;
    const over = (): boolean => card.scrollHeight > card.clientHeight + 1;
    if (fresh) card.classList.remove('tight', 'tighter');
    if (over()) card.classList.add('tight');
    if (over()) card.classList.add('tighter');
    card.classList.toggle('scrolls', over());
  }

  private watchSummary(): void {
    const card = this.summaryEl.querySelector<HTMLElement>('.r-card');
    if (!card) return;
    this.fitSummary(true);
    if (typeof ResizeObserver === 'undefined') return;
    // The card and each part of it are watched, so the card shown after the top plays, or a part growing, fits afresh.
    this.summaryFit ??= new ResizeObserver(() => this.fitSummary(false));
    this.summaryFit.disconnect();
    this.summaryFit.observe(card);
    for (const part of card.children) this.summaryFit.observe(part);
  }

  /** True while a match's top plays are up, before its summary. */
  get playing(): boolean {
    return this.el.dataset.plays === 'on' && this.view === 'summary';
  }

  /** Puts a match's top plays up ahead of its summary, each card with a soft tick as it lands, for a few seconds. */
  private showPlays(plays: ReturnType<typeof topPlays>): void {
    this.endPlays();
    if (plays.length === 0) return;
    this.playsEl.innerHTML = playsHtml(plays);
    this.el.dataset.plays = 'on';
    this.playsAt = performance.now();
    plays.forEach((_, i) => this.playsTimers.push(setTimeout(() => this.callbacks.onUi?.('hover'), (0.25 + i * PLAYS.stagger + 0.2) * 1000)));
    this.playsTimers.push(setTimeout(() => this.endPlays(), (PLAYS.seconds + plays.length * PLAYS.stagger) * 1000));
  }

  /**
   * The top plays give way to the summary: on their own, or `asked` by a click or a press, which counts only once
   * they have been up a moment, so a click or key still going from the fight does not pass them by unseen.
   */
  private endPlays(asked = false): void {
    if (this.el.dataset.plays !== 'on') return;
    if (asked && performance.now() - this.playsAt < PLAYS.guard * 1000) return;
    for (const t of this.playsTimers) clearTimeout(t);
    this.playsTimers.length = 0;
    delete this.el.dataset.plays;
    if (asked) this.callbacks.onUi?.('press');
    this.cueRank();
  }

  /** A new rank on the ladder is sounded as its emblem lands in the summary (ladder.css), once the summary is seen. */
  private cueRank(): void {
    clearTimeout(this.rankTimer);
    if (!this.summaryEl.querySelector('.r-ladder.rank-up')) return;
    this.rankTimer = setTimeout(() => {
      if (this.view === 'summary') this.callbacks.onUi?.('rank');
    }, 1250);
  }

  /** What the match was worth toward the hero's next form, as a bar, or that a new form is waiting. */
  private earnedLine(hero: HeroId, body: Body, earned: Earned | undefined): string {
    const { builds } = this;
    if (!earned || builds.open || !builds.hasForms(hero) || builds.locked(hero).length === 0) return '';
    const name = shortName(heroName(hero, body));
    if (builds.picks(hero) > 0) {
      return `<button type="button" class="r-forms r-new"><b>New form earned for ${name}</b><span>Choose it on the Heroes page</span></button>`;
    }
    const plus = earned.points > 0 ? `<em>+${earned.points}</em>` : '';
    return `<div class="r-forms"><span>Toward ${name}’s next form</span><span class="b-bar"><i style="transform:scaleX(${builds.progress(hero).toFixed(3)})"></i></span><span>${builds.points(hero)} / ${EARNING.cost} ${plus}</span></div>`;
  }

  /**
   * What the match was worth to the hero's mastery: a bar with what was there before and what the match added,
   * and any level or title it reached.
   */
  private masteryLine(hero: HeroId, body: Body, earned: Earned | undefined): string {
    if (!earned) return '';
    const { from, to } = earned.mastery;
    if (to <= from) return '';
    const before = masteryOf(from), after = masteryOf(to);
    const name = shortName(heroName(hero, body));
    // The part of the bar that was there before the match, and the part the match filled. A new level starts empty.
    const was = after.level > before.level ? 0 : before.into / after.need;
    const now = after.into / after.need;
    const newTitles = titlesAt(after.level) - titlesAt(before.level);
    const title = newTitles > 0 ? titleName(hero, titlesAt(after.level) - 1) : null;
    const up = after.level > before.level;
    const head = up ? `<b>${name} reached mastery level ${after.level}</b>` : `<span>${name}’s mastery &middot; level ${after.level}</span>`;
    const worn = title && this.builds.title(hero) === titlesAt(after.level) - 1;
    const earnedTitle = title
      ? `<p class="r-newtitle">New title: <b>${esc(title)}</b>${worn ? ', worn by your name' : '. Wear it on the Heroes page'}</p>`
      : '';
    return `<div class="r-mastery${up ? ' up' : ''}">${levelBadge(after.level)}<div class="r-m-main">${head}<span class="b-bar"><u style="transform:scaleX(${was.toFixed(3)})"></u><i style="transform:scaleX(${now.toFixed(3)})"></i></span>${earnedTitle}</div><span class="r-m-n">${after.into} / ${after.need} <em>+${to - from}</em></span></div>`;
  }

  // ------------------------------------------------------------------ choices

  /** Shows in the menu what the player has chosen to play, and what that hero can do. */
  private showChoice(): void {
    const { mode, hero, body, game, map, difficulty } = this.settings;
    // The Gauntlet and the ranked ladder each choose what is played, where, and against which bots.
    const gauntlet = mode === 'skirmish' && this.settings.gauntletOn;
    const ranked = mode === 'skirmish' && this.settings.ranked && !gauntlet;
    // Last Stand chooses its own foes, wave by wave, and plays in the Proving Yard.
    const stand = mode === 'skirmish' && !ranked && !gauntlet && game === 'lastStand';
    const mark = (sel: string, on: (b: HTMLElement) => boolean): void => {
      for (const button of this.el.querySelectorAll<HTMLElement>(sel)) button.classList.toggle('on', on(button));
    };
    mark('[data-mode]', (b) => b.dataset.mode === mode);
    mark('[data-game]', (b) => b.dataset.game === game);
    mark('[data-map]', (b) => b.dataset.map === map);
    // In a room of friends, the player's own, the bot settings are the room's: a press changes them for everyone.
    const roomLevel = mode === 'online' && this.room !== '' && this.room === this.inRoom ? this.roomLevel : null;
    const level = roomLevel ?? difficulty;
    // Bots that match the player, in a casual match against bots: no setting is chosen, and the one they start nearest is marked.
    const matching = this.matching;
    const start = matchedStart(this.settings);
    mark('[data-difficulty]', (b) => !matching && b.dataset.difficulty === level);
    for (const button of this.el.querySelectorAll<HTMLElement>('[data-difficulty]')) button.classList.toggle('auto', matching && button.dataset.difficulty === nearestSetting(start));
    this.matchButton.classList.toggle('on', matching);
    this.matchButton.setAttribute('aria-pressed', String(matching));
    this.matchButton.classList.toggle('hidden', mode !== 'skirmish');
    // A match against bots has a choice of what is played for, and the objective modes a choice of where. So does
    // a new online room. A friend's room plays what it plays, so with a code in the box there is no choice.
    // The ranked ladder chooses for itself.
    // In a room of friends, the player's own, the mode and map are picked for its next match: any but a duel.
    const picking = mode === 'online' && this.room !== '' && this.room === this.inRoom && this.roomPlace?.picks === true;
    const choose = (mode === 'skirmish' && !ranked && !gauntlet) || (mode === 'online' && this.room === '') || picking;
    this.gamesRow.classList.toggle('hidden', !choose);
    // Free play is offered online, where a private room can be opened for friends. A duel is offered everywhere.
    let shown = 0;
    for (const button of this.gamesRow.querySelectorAll<HTMLElement>('[data-game]')) {
      const shows = button.dataset.game as Game;
      const hide = (mode !== 'online' && ONLINE_ONLY.includes(shows)) || (mode === 'online' && BOTS_ONLY.includes(shows)) || (picking && !nextable(shows));
      button.classList.toggle('hidden', hide);
      if (!hide) shown++;
    }
    // More than four ways to play sit three to a row.
    this.q('.games').classList.toggle('three', shown > 4);
    // A duel is one against one, or two against two.
    this.duelRow.classList.toggle('hidden', !choose || picking || game !== 'duel');
    mark('[data-duel]', (b) => Number(b.dataset.duel) === this.settings.duelSize);
    this.mapsRow.classList.toggle('hidden', !choose || !isObjective(game));
    // Online, the bot settings are for a room about to be opened with bots (Quick play's too), and in a room of friends.
    const opening = mode === 'online' && this.room === '' && (this.quick || this.roomBots);
    this.levelsRow.classList.toggle('hidden', !((mode === 'skirmish' && !ranked && !gauntlet && !stand) || opening || roomLevel !== null));
    this.levelsRow.querySelector('.l-head')!.textContent = mode === 'online' ? 'Bot skill' : 'Bots';
    this.rankRow.classList.toggle('hidden', mode !== 'skirmish');
    mark('[data-ranked]', (b) => b.dataset.ranked === (gauntlet ? 'gauntlet' : ranked ? 'on' : 'off'));
    this.gauntletRow.classList.toggle('hidden', !gauntlet);
    if (gauntlet) this.gauntletRow.innerHTML = gauntletPanel(this.gauntlet, { hero: this.settings.hero, body: this.settings.body });
    this.ladderRow.classList.toggle('hidden', !ranked);
    if (ranked) this.ladderRow.innerHTML = ladderPanel(this.ladder, { game: (id) => GAME_CARDS[id as Game]?.name ?? id, map: (id) => MAP_CARDS.find((m) => m.id === id)?.name ?? id });
    this.onlineRow.classList.toggle('hidden', mode !== 'online');
    this.practiceRow.classList.toggle('hidden', mode !== 'practice');
    this.showGuide();
    this.gameLine.textContent = GAME_CARDS[game].line + (game === 'lastStand' ? standBest(lastStandFrom(this.settings.lastStand)) : '');
    this.levelLine.textContent = mode === 'online'
      ? `${LEVELS[level].line} ${ONLINE_LEVELS}`
      : matching ? matchedLine(start, matchedFrom(this.settings.matched) === null) : LEVELS[level].line;
    this.showMapLine();
    this.showRoom();
    for (const button of this.el.querySelectorAll<HTMLButtonElement>('[data-hero]')) {
      const which = button.dataset.hero as HeroId;
      // Every hero's face follows the version picked, so the row shows who you would be playing.
      show(button.querySelector('img')!, facePicture(which, body));
      // A hero who has been played wears their mastery level at the corner.
      button.querySelector('.lv')?.remove();
      if (this.builds.mastery(which) > 0) button.querySelector('b')!.insertAdjacentHTML('beforebegin', levelBadge(this.builds.level(which).level));
    }
    mark('[data-hero]', (b) => b.dataset.hero === hero);
    for (const button of this.el.querySelectorAll<HTMLButtonElement>('[data-body]')) {
      const which = button.dataset.body as Body;
      button.classList.toggle('on', which === body);
      button.textContent = shortName(HERO_NAMES[hero][which]);
    }
    const data = HERO_DATA[hero];
    const name = heroName(hero, body);
    this.el.style.setProperty('--hero', HERO_COLORS[hero][0]);
    this.el.style.setProperty('--hero-light', HERO_COLORS[hero][1]);
    this.heroNameEl.textContent = name;
    this.heroTitle.textContent = wornTitle(this.builds, hero);
    this.heroRole.innerHTML = `${svg(ROLE_MARKS[data.role])}<span>${data.archetype}</span><b>${ROLE_NAMES[data.role]}</b>`;
    this.heroLine.textContent = data.tagline;
    show(this.dockFace, facePicture(hero, body));
    this.dockFace.parentElement!.querySelector(':scope > .lv')?.remove();
    if (this.builds.mastery(hero) > 0) this.dockFace.insertAdjacentHTML('afterend', levelBadge(this.builds.level(hero).level));
    this.dockName.textContent = name;
    this.dockRole.textContent = `${data.archetype} · ${ROLE_NAMES[data.role]}`;
    show(this.backdrop, tallPicture(hero, body));
    this.dockWhat.textContent = this.whatLine();
    // The five abilities as they would be carried into this kind of play, each with the forms it could take.
    // In free play online, as in the practice yard, any form can be carried, earned or not.
    this.buildScreen.show(hero, shortName(name), this.triesAnything ? 'practice' : mode);
    this.masteryCard.show(hero, shortName(name));
    this.fitPlay(true);
  }

  /**
   * The Play page is drawn closer, in two steps, while what it holds runs past the screen (menu.css, `.tight` and
   * `.tighter`): a room of friends holds the most, with the next match's objective, map and bot skill above the
   * room's own rows. `fresh` starts again from the roomiest, as when the choice or the screen changes; otherwise it
   * only draws closer, so the page never flickers between the two.
   */
  private fitPlay(fresh: boolean): void {
    const page = this.playPage;
    if (fresh) page.classList.remove('tight', 'tighter');
    // A page not shown has no height to measure: it is fitted when it is opened.
    if (page.clientHeight === 0) return;
    const over = (): boolean => page.scrollHeight > page.clientHeight + 1;
    if (over()) page.classList.add('tight');
    if (over()) page.classList.add('tighter');
  }

  /** Each part of the Play page is watched, so a room's line or rows growing (a friend joining, a pick) fits afresh. */
  private watchPlay(): void {
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => this.fitPlay(false));
    for (const part of this.playPage.children) watch.observe(part);
  }

  /**
   * What the player has done in the Gauntlet, as the settings keep it. The first time, a run is drawn and kept, so that
   * the foes shown are the ones fought.
   */
  private get gauntlet(): GauntletSave {
    const kept = gauntletFrom(this.settings.gauntlet);
    if (kept) return kept;
    const made = newGauntlet(Math.floor(Math.random() * 0xffffffff) + 1);
    this.settings.gauntlet = gauntletText(made);
    return made;
  }

  /** True if a casual match against bots is chosen, with bots that match the player. */
  private get matching(): boolean {
    const s = this.settings;
    return s.mode === 'skirmish' && s.matchBots && !s.ranked && !s.gauntletOn && s.game !== 'lastStand';
  }

  /** Where the player stands on the ranked ladder, as the settings keep it. */
  private get ladder() {
    return ladderFrom(this.settings.ladder) ?? newLadder();
  }

  /** What the big button will play, in a few words. */
  private whatLine(): string {
    const { mode, game, map, difficulty } = this.settings;
    const where = game === 'duel' ? duelName(this.settings.duelSize) : whereText(game, map);
    if (mode === 'practice') return 'Practice yard';
    if (mode === 'skirmish' && this.settings.gauntletOn) return gauntletWhat(this.gauntlet);
    if (mode === 'skirmish' && this.settings.ranked) return ladderWhat(this.ladder);
    if (mode === 'skirmish' && game === 'lastStand') return standWhat(lastStandFrom(this.settings.lastStand));
    if (mode === 'skirmish' && this.matching) return `${where} · ${matchedWhat(matchedStart(this.settings))}`;
    if (mode === 'skirmish') return `${where} · ${LEVELS[difficulty].name} bots`;
    const typed = this.room;
    if (this.inRoom && (typed === '' || typed === this.inRoom)) return `Online · Room ${this.inRoom}`;
    if (typed.length === 5) return `Online · Room ${typed}`;
    if (this.quick) return `Quick play · ${where}`;
    // A duel and free play are without bots unless asked; any other room is with them unless asked.
    const bots = HOSTED.includes(game) ? (this.roomBots ? ' · with bots' : '') : this.roomBots ? '' : ' · no bots';
    return `Private room · ${where}${bots}`;
  }

  /** Shows the settings again after something other than the menu changed them: the player's account. */
  showSettings(): void {
    for (const put of this.settingShows) put();
    if (document.activeElement !== this.nameBox) this.nameBox.value = this.settings.name;
    this.showChoice();
    this.showKeys();
  }

  /** Names the keys as the player has them, wherever the menu tells them, or the controller's buttons while it is in use. */
  showKeys(): void {
    const moves = movesHtml(this.settings.keys);
    for (const line of this.el.querySelectorAll('.moves')) line.innerHTML = moves;
    this.q('.pad-layout').innerHTML = padLayoutHtml(shownPad() ?? lastPad() ?? 'xbox');
    if (!shownPad()) this.padNav.hide();
    this.buildScreen.refresh();
    this.preview.refresh();
  }

  /** Reflects a quality change the game made on its own. */
  showQuality(quality: Quality): void {
    const select = this.el.querySelector<HTMLSelectElement>('[data-set="quality"]');
    if (select) select.value = quality;
  }

  /** Draws the challenges again: on the page, and on the dock. */
  showChallenges(): void {
    const board = this.challenges.board();
    const season = seasonFrom(this.settings.season);
    this.q('.m-page[data-page="challenges"]').innerHTML = seasonSection(season, new Date()) + challengesPage(board);
    this.q('.m-chal').innerHTML = challengesDock(board, seasonDock(season, new Date()));
    this.challengesShown = performance.now();
  }

  /** Draws the builds again after the account changed them. */
  showBuilds(): void {
    this.showChoice();
    if (this.page === 'trials') this.showTrials();
  }

  /** Says beside the builds what the match just played was worth toward the hero's next form. */
  showEarned(earned: Earned): void {
    this.buildScreen.earned(earned);
    this.masteryCard.earned(earned);
    this.showChoice();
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

  // -------------------------------------------------------------------- online

  /**
   * Opens the Online match card. Called once, at the start, if this copy of the game knows of a
   * match server; until then the card says Soon and cannot be pressed. `room` is a code to put in
   * the box to begin with, from a link a friend sent.
   */
  offerOnline(room = ''): void {
    const card = this.el.querySelector<HTMLButtonElement>('[data-mode="online"]')!;
    card.disabled = false;
    card.classList.remove('soon');
    card.querySelector('i')?.remove();
    card.querySelector('span')!.textContent = 'With real players, bots in the empty seats. Or host friends: a duel, free play, no bots.';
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

  /** Opening a private room: true for bots in the seats nobody plays, false for people only. A duel and free play keep their own. */
  get roomBots(): boolean {
    const { game } = this.settings;
    return game === 'duel' ? this.settings.duelBots : game === 'freeplay' ? this.settings.freeBots : this.settings.roomBots;
  }

  /**
   * True if what Play leads into is free play online, the room being played in or one about to be opened, where any
   * form of any ability can be carried, earned or not.
   */
  get triesAnything(): boolean {
    if (this.settings.mode !== 'online') return false;
    const typed = this.room;
    if (this.inRoom && typed === this.inRoom) return this.inFreePlay;
    return typed === '' && !this.quick && this.settings.game === 'freeplay';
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
  setTeams(view: { lines: TeamLine[]; asked: number; bots?: boolean } | null): void {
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
      button.querySelector('i')!.textContent = line.people.length > 0 ? line.people.join(', ') : view.bots === false ? 'Nobody yet' : 'Bots only';
      button.title = button.disabled ? 'Every seat on this team has a player in it.' : '';
    });
  }

  /** Says which room is being played in, and what it plays, in words. '' when not in one. `freePlay` for a room of free play. */
  setRoom(code: string, about = '', freePlay = false): void {
    if (code !== this.inRoom) this.pickedTeam = null;
    this.inRoom = code;
    this.roomAbout = about;
    this.inFreePlay = code !== '' && freePlay;
    if (code) this.roomBox.value = code;
    this.showChoice();
  }

  /** How well the bots play in the room being played in, when the player can change it there; null otherwise. */
  setRoomLevel(level: Difficulty | null): void {
    if (level === this.roomLevel) return;
    this.roomLevel = level;
    this.showChoice();
  }

  /**
   * What the room being played in plays now and next, and whether the player can pick what it plays next (a room of
   * friends). Null when not in a room.
   */
  setNext(place: { picks: boolean; now: NextPlace; next: NextPlace | null } | null): void {
    const picks = this.roomPlace?.picks === true;
    this.roomPlace = place;
    // Whether the mode and map are shown for picking the next match changes with it.
    if ((place?.picks === true) !== picks) this.showChoice();
    else this.showRoom();
  }

  /** What the menu's mode and map would ask the room to play next: null if that is what it plays now, or already next. */
  private nextAsk(): NextPlace | null {
    const place = this.roomPlace;
    if (!place?.picks) return null;
    const { game, map } = this.settings;
    if (!nextable(game)) return null;
    const ask: NextPlace = { game, map: isObjective(game) ? map : null };
    const same = (p: NextPlace | null): boolean => p !== null && p.game === ask.game && (p.map ?? null) === ask.map;
    // Asking for what it plays now calls off another pick, so that is offered only while there is one.
    if (same(place.now)) return place.next ? ask : null;
    return same(place.next) ? null : ask;
  }

  /** The line about the room's next match, and the button that picks it from the menu's mode and map. */
  private showNext(inRoom: boolean): void {
    const place = inRoom ? this.roomPlace : null;
    const next = place?.next ?? null;
    const ask = this.nextAsk();
    this.nextRow.classList.toggle('hidden', !place || (!next && !ask && !place.picks));
    if (!place) return;
    const where = (p: NextPlace): string => whereText(p.game, p.map ?? '');
    this.nextLine.textContent = next
      ? `Next match here: ${where(next)}${next.by ? `, picked by ${next.by}` : ', the next map in turn'}.`
      : place.picks
        ? `Pick a mode and map above to play them next in this room. Everyone moves over together ${this.inFreePlay ? 'ten seconds after the pick' : 'when this match is over'}.`
        : '';
    this.nextButton.classList.toggle('hidden', !ask);
    if (ask) this.nextButton.textContent = (ask.game === place.now.game && (ask.map ?? null) === (place.now.map ?? null)) ? `Stay on ${where(ask)}` : `Play ${where(ask)} next`;
  }

  private showRoom(): void {
    const typed = this.room;
    const quick = this.settings.roomKind === 'quick';
    const { game } = this.settings;
    // Quick play or a private room is only a choice while no room code is typed.
    this.kindRow.classList.toggle('hidden', typed !== '');
    for (const button of this.kindRow.querySelectorAll<HTMLButtonElement>('button')) button.classList.toggle('on', button.dataset.kind === this.settings.roomKind);
    // Whoever opens a private room says whether bots fill its empty seats.
    this.botsRow.classList.toggle('hidden', typed !== '' || quick);
    const bots = this.roomBots;
    for (const button of this.botsRow.querySelectorAll<HTMLButtonElement>('button')) button.classList.toggle('on', (button.dataset.bots === 'on') === bots);
    const here = this.inRoom ? `You are in room ${this.inRoom}${this.roomAbout ? `, playing ${this.roomAbout}` : ''}.` : '';
    const inviting = here !== '' && typed === this.inRoom;
    this.shareRow.classList.toggle('hidden', !inviting);
    this.showNext(inviting);
    this.roomLine.textContent = this.serverLine() ?? (inviting
      ? `${here} Give that code to a friend, or send them the link, and they can join you.`
      : typed.length === 5
        ? this.friendLine(typed)
        : typed
          ? 'A room code has five letters or numbers.'
          : quick
            ? this.quickLine()
            : here
              ? `${here} Pick something else above to open a private room, or type a friend’s code.`
              : this.hostLine());
  }

  /** The server's answer about itself: told in the menu whether anyone is on. Null before it could be asked. */
  setLobbyLook(look: LobbyLook | null): void {
    // A question that went unanswered leaves what was last said: it is asked again in a few seconds.
    if (look === null) return;
    this.lobbyLook = look;
    this.showRoom();
  }

  /** The server's answer about a room code typed, to tell the player what they are about to join. */
  setRoomLook(look: RoomLook | null): void {
    if (look === null) return;
    this.roomLook = look;
    if (look.code === this.room) this.showRoom();
  }

  /** What to say instead of anything else when this copy of the game and the server cannot play together. */
  private serverLine(): string | null {
    const protocol = this.lobbyLook?.protocol;
    if (protocol === undefined || protocol === PROTOCOL_VERSION) return null;
    return protocol > PROTOCOL_VERSION
      ? 'The game has been updated since this page was opened. Reload the page to play online.'
      : 'The game server is being updated to match this new version of the game. Try again in a few minutes.';
  }

  private quickLine(): string {
    const start = 'Quick play seats you in a match with other players, with bots in the empty seats.';
    const n = this.lobbyLook?.quickPeople;
    if (n === undefined) return `${start} If nobody is on, it opens one of what you picked above, and the next player joins you.`;
    if (n === 0) return `${start} Nobody is in Quick play just now, so it opens one of what you picked above, and the next player joins you.`;
    return `${start} ${n === 1 ? 'One person is' : `${n} people are`} playing Quick play now.`;
  }

  /** What Play does with a friend's room code typed, as far as the server has said. */
  private friendLine(code: string): string {
    const look = this.roomLook?.code === code ? this.roomLook : null;
    if (!look) return `Play will take you to room ${code}, to play whatever it plays.`;
    if (!look.open) return `There is no room ${code} open just now. Check the code with your friend, or clear it to open a room of your own.`;
    const n = look.people ?? 0;
    const game = look.game ?? 'skirmish';
    const where = game === 'duel' ? `a ${duelName(look.perSide === 2 ? 2 : 1)}` : whereText(game, look.map ?? '');
    const what = `Room ${code} is playing ${where}${look.bots === false ? ' with no bots' : ''}.`;
    if ((look.openSeats ?? 1) <= 0) return `${what} Every seat is taken: try again when someone leaves.`;
    const who = n === 0 ? 'Nobody is in it just now.' : n === 1 ? 'One person is in it now.' : `${n} people are in it now.`;
    return `${what} ${who} Play to join ${n === 0 ? 'it' : 'them'}.`;
  }

  /** Puts a link to the room being played in on the clipboard, for the player to send a friend. */
  private async copyInvite(): Promise<void> {
    if (!this.inRoom) return;
    const link = inviteLink(this.inRoom, location);
    let copied = false;
    try {
      await navigator.clipboard.writeText(link);
      copied = true;
    } catch {
      copied = false;
    }
    // Where the browser will not let the game copy, the link is shown, to copy by hand.
    this.copiedLine.textContent = copied ? 'Copied. Paste it to a friend.' : link;
    this.copiedLine.classList.toggle('link', !copied);
    if (this.copiedTimer) clearTimeout(this.copiedTimer);
    this.copiedTimer = copied
      ? setTimeout(() => {
          this.copiedLine.textContent = '';
          this.copiedTimer = null;
        }, 3000)
      : null;
  }

  /** What Play does with no code typed and a private room picked: the room it opens, in words. */
  private hostLine(): string {
    const { game } = this.settings;
    const bots = this.roomBots;
    if (game === 'duel') {
      const name = duelName(this.settings.duelSize);
      if (this.settings.duelSize === 1) {
        return `Opens a ${name} room for you and a friend${bots ? ', with a bot to fight until they come' : ', with no bots'}. Give them its code to join.`;
      }
      return bots
        ? `Opens a ${name} room with bots in the seats nobody plays. Give friends its code: the first to join is your team mate, the next two take the bots' places across.`
        : `Opens a ${name} room for four people, with no bots. Give friends its code: they are spread over both sides, and anyone can move to the other team here.`;
    }
    if (game === 'freeplay') {
      return `Opens the practice yard for you and friends${bots ? ', with bots' : ''}: dummies to hit, no score, and any hero or form at once, anywhere. Give friends its code to join. Once in, move to the other team here to fight each other.`;
    }
    return bots
      ? 'Opens a room of what you picked above just for you, with bots in every other seat. Give friends its code to join.'
      : 'Opens a room of what you picked above just for you, with no bots: friends who join with its code fill the seats. Newcomers are spread over both teams.';
  }

  // ------------------------------------------------------------- the button

  /** The game has loaded: the title can be clicked through, and the big button pressed. */
  setReady(): void {
    this.ready_ = true;
    this.startButton.disabled = false;
    this.startButton.textContent = 'Click or press any key';
    this.el.classList.add('ready');
    this.loadStep('', 1);
    this.showAction();
    // Raising a map holds everything up for a moment, so the picture shown meanwhile has to be here already.
    for (const map of MAP_CARDS) new Image().src = loadingPicture(map.id);
  }

  /** While something is under way that Play has to wait for (joining a server), the button says what, and cannot be pressed. */
  setBusy(label: string | null): void {
    this.busy = label !== null;
    if (label !== null) this.busyLabel = label;
    this.showAction();
  }

  /** What the big button will do: Play, Resume, or start something new. */
  setAction(label: string): void {
    this.action = label;
    this.showAction();
  }

  private showAction(): void {
    this.playButton.disabled = !this.ready_ || this.busy;
    this.playButton.textContent = !this.ready_ ? 'Loading…' : this.busy ? this.busyLabel : this.action;
    this.dockWhat.textContent = this.whatLine();
  }

  /** The line under the big button: why something did not happen, or what to do next. */
  setFoot(text: string, warn = false): void {
    this.foot.textContent = text;
    this.foot.classList.toggle('warn', warn);
  }

  /** The line under the test chime button. */
  setSound(text: string, warn = false): void {
    this.soundState.textContent = text;
    this.soundState.classList.toggle('warn', warn);
  }
}
