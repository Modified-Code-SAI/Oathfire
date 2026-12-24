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
import type { AccountView } from '../account/account';
import { MasteryCard, levelBadge, wornTitle } from '../builds/mastery';
import { AbilityPreview } from '../builds/preview';
import { BuildScreen } from '../builds/screen';
import { Builds, type Earned } from '../builds/store';
import { Challenges } from '../challenges/store';
import { challengesDock, challengesPage } from '../challenges/view';
import { CodexView } from '../codex/codex';
import type { CodexProgress, CodexTabId } from '../codex/lore';
import { bindSeason, seasonDock, seasonSection } from '../season/view';
import { seasonFrom } from '../../sim/season';
import { careerPage } from '../career/view';
import { bindCardEditor, cardSection } from '../card/editor';
import { HERO_COLORS, ROLE_MARKS, facePicture, pictureOf, show, tallPicture } from '../hud/icons';
import { type TeamLine, tidyRoom } from '../match/online';
import { type LobbyLook, inviteLink } from '../net/lookout';
import type { RoomLook } from '../../sim/net/protocol';
import { DEFAULT_RAID_MAP, NEXT_GAMES, isObjective, isRaidGame } from '../../sim/net/arena';
import type { NextPlace } from '../../sim/net/protocol';
import { type Difficulty, type Game, HOSTED, type Mode, ONLINE_ONLY, type Quality, type Settings, keptGauntlet, playable } from '../settings';
import { hudInset } from '../hud/cues';
import { type Action, type Keys, keyName, keysHtml, lastPad, padName, sayKeys, shownPad } from '../keys';
import type { Pad } from '../pad';
import { PadNav } from './padNav';
import { PLAYS, playsHtml, topPlays } from './plays';
import { bindSettings, padLayoutHtml } from './settingsPanel';
import { TipDeck } from './tips';
import { type TrialResult, trialResultHtml, trialsPage } from '../trials/view';
import { ladderFrom, newLadder } from '../ladder/ladder';
import { ladderCareer, ladderPanel, ladderWhat } from '../ladder/view';
import { type GauntletSave, gauntletFrom, gauntletText, giveUpRun } from '../../sim/gauntlet';
import { bindGauntlet, gauntletCareer, gauntletPanel, gauntletWhat } from '../gauntlet/view';
import { matchedFrom, matchedStart, nearestSetting } from '../match/matched';
import { matchedLine, matchedWhat } from '../matched/view';
import { bindHints } from './hints';
import { GAME_CARDS, GOOGLE_MARK, LEVELS, MAP_CARDS, ONLINE_LEVELS, duelName, loadingPicture, shortName, svg, whereText } from './cards';
import { menuMarkup } from './markup';
import { friendLine, hostLine, quickLine, serverLine } from './roomLines';
import { summaryHtml } from './summary';
import type { GuideOffer, LoadingInfo, MatchResult, MenuCallbacks, MenuPage, MenuView, PauseInfo } from './types';

/** What the guided first match plays. */
const GUIDED = { game: 'emberRun', map: 'vowbridge', difficulty: 'easy' } as const;

/** Milliseconds a first press on Leave waits for the second before standing down. */
const LEAVE_WAIT = 4000;

/** The action each of a hero's five buttons is pressed with (keys.ts). */
const SLOT_ACTION: Record<AbilitySlot, Action> = { primary: 'fire', alt: 'alt', q: 'q', f: 'f', ult: 'ult' };

const BOSS_CREST_SVG: Readonly<Record<string, string>> = {
  warlord: `<svg viewBox="0 0 36 36" aria-hidden="true"><path d="M18 4L29 9V18C29 24.8 24.2 30.2 18 32.5C11.8 30.2 7 24.8 7 18V9L18 4Z" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M18 9V27M11 16H25" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="18" cy="16" r="2.6" fill="#fff6df"/></svg>`,
  kilnHerald: `<svg viewBox="0 0 36 36" aria-hidden="true"><path d="M18 4L23 13L33 11L26 20L30 30L18 25L6 30L10 20L3 11L13 13L18 4Z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="18" cy="18" r="4.2" fill="currentColor"/><circle cx="18" cy="18" r="2" fill="#fff6df"/></svg>`,
  inquisitor: `<svg viewBox="0 0 36 36" aria-hidden="true"><path d="M18 5C12.5 5 9 10 9 16L7 26H29L27 16C27 10 23.5 5 18 5Z" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M14 29H22M18 10V22M14 15H22" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  forgemaster: `<svg viewBox="0 0 36 36" aria-hidden="true"><path d="M7 13H29L26 20H10L7 13ZM12 20H24L27 29H9L12 20Z" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M18 6V13M13 8L18 13L23 8" stroke="#fff6df" stroke-width="2" stroke-linecap="round"/></svg>`,
  blightstalker: `<svg viewBox="0 0 36 36" aria-hidden="true"><path d="M6 12L13 7L18 13L23 7L30 12L26 27L18 32L10 27L6 12Z" fill="none" stroke="currentColor" stroke-width="2.1"/><path d="M13 18L16 20L13 21M23 18L20 20L23 21" stroke="#fff6df" stroke-width="2" stroke-linecap="round"/></svg>`,
  revenant: `<svg viewBox="0 0 36 36" aria-hidden="true"><path d="M18 31V11M18 16L10 8M18 16L26 8M18 22L8 16M18 22L28 16" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="18" cy="10" r="3.4" fill="#fff6df" stroke="currentColor" stroke-width="1.6"/></svg>`,
  sentinel: `<svg viewBox="0 0 36 36" aria-hidden="true"><polygon points="18,4 30,18 18,32 6,18" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="18" cy="18" r="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="18" cy="18" r="2.2" fill="#fff6df"/></svg>`,
  sovereign: `<svg viewBox="0 0 36 36" aria-hidden="true"><path d="M5 26L8 11L14 17L18 6L22 17L28 11L31 26H5ZM7 29H29V32H7V29Z" fill="currentColor"/><circle cx="18" cy="18" r="2.8" fill="#fff6df"/></svg>`,
};

/** How to move, jump, see the scores and open the menu, with the keys as the player has them, or the controller's buttons. */
const movesHtml = (keys: Keys): string => {
  const pad = shownPad();
  if (pad) return `<kbd class="pad">Left stick</kbd> move &nbsp; ${keysHtml(keys, 'jump')} jump &nbsp; ${keysHtml(keys, 'scores')} scores &nbsp; <kbd class="pad">${padName(pad, 'menu')}</kbd> menu`;
  const steps = (['forward', 'left', 'back', 'right'] as const).map((action) => `<kbd>${keys[action][0] ? keyName(keys[action][0]!) : 'none'}</kbd>`).join('');
  return `${steps} move &nbsp; ${keysHtml(keys, 'jump')} jump &nbsp; ${keysHtml(keys, 'scores')} scores &nbsp; <kbd>Esc</kbd> menu`;
};

export interface HeroCampaignSummary {
  rank: number;
  title: string;
  clears: number;
  fraction: number;
  bonusLabel: string | null;
  orderLabel: string | null;
  orderAccent: string | null;
  recommendedOrderName: string;
  recommendedOrderAccent: string;
  recommendedMatched: boolean;
  claimableRank: number | null;
}

/** The pages under the tabs, in the order the tabs show them, for the controller's bumpers. */
const PAGES: readonly MenuPage[] = ['campaign', 'forge', 'play', 'heroes', 'trials', 'challenges', 'career', 'settings'];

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
  private readonly quickButton: HTMLButtonElement;
  private readonly titleJourney: HTMLElement;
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
  private readonly raidRow: HTMLElement;
  private readonly levelsRow: HTMLElement;
  /** Zero-interruption menu-only Codex drawer. */
  readonly codex: CodexView;
  private readonly codexBadgeEl: HTMLElement;
  private readonly codexDotEl: HTMLElement;
  private readonly cmpBadgeEl: HTMLElement;
  private readonly forgeBadgeEl: HTMLElement;
  private codexRaidStats: CodexProgress = {};
  /** In a match against bots: casual or ranked, and the ranked ladder's panel. */
  private readonly rankRow: HTMLElement;
  /** The duel's size, one against one or two against two, under the ways to play. */
  private readonly duelRow: HTMLElement;
  private rankTimer: ReturnType<typeof setTimeout> | undefined;
  private summaryRaf = 0;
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
  private readonly heroCmpStrip: HTMLElement;
  private heroCampaignProvider: ((heroId: HeroId) => HeroCampaignSummary) | null = null;
  private careerCampaignProvider: (() => string) | null = null;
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
  /** True once the player has Chronicles Campaign progress, stepping rookie guide banners down to links. */
  private campaignVeteran = false;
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
    this.el = document.createElement('div');
    this.el.className = 'menu';
    this.padNav = new PadNav(this.el, {
      back: () => this.padBack(),
      turn: (step) => {
        if (this.view !== 'pages') return;
        this.go(PAGES[(PAGES.indexOf(this.page) + step + PAGES.length) % PAGES.length]!);
        this.callbacks.onUi?.('press');
        this.callbacks.onUiSound?.('tab');
      },
      main: () => this.padMain(),
      start: () => this.padStart(),
      moved: () => {
        this.callbacks.onUi?.('hover');
        this.callbacks.onUiSound?.('hover');
      },
    });
    this.el.dataset.view = 'title';
    this.el.innerHTML = menuMarkup();
    root.appendChild(this.el);

    const q = this.q;
    this.playButton = q('.m-dock .play');
    this.foot = q('.m-dock .foot');
    this.soundState = q('.sound-state');
    this.startButton = q('.t-start');
    this.quickButton = q('.t-quick');
    this.titleJourney = q('.t-journey');
    this.loadBar = q('.t-load i');
    this.loadStepEl = q('.t-step');
    this.titleTip = q('.t-tip');
    this.backdrop = q('.m-backdrop');
    this.heroNameEl = q('.h-name');
    this.heroTitle = q('.h-title');
    this.heroRole = q('.h-role');
    this.heroLine = q('.h-line');
    this.heroCmpStrip = q('.h-cmp-strip');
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
    this.raidRow = q('.raid-block');
    this.levelsRow = q('.levels-block');
    this.codexBadgeEl = q('.m-codex-badge:not(.m-cmp-badge):not(.m-forge-badge)');
    this.codexDotEl = q('.blade-codex-dot');
    this.cmpBadgeEl = q('.m-cmp-badge');
    this.forgeBadgeEl = q('.m-forge-badge');
    this.codex = new CodexView(this.el, {
      progress: this.buildCodexProgress(),
      onBadgeChange: (count) => this.showCodexBadge(count),
      onClose: () => this.callbacks.onCodex?.(false),
    });
    this.showCodexBadge(this.codex.unreadBadgeCount());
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
        this.callbacks.onUiSound?.('equip');
      },
      onLook: (slot, form) => {
        this.preview.show(this.settings.hero, slot, form);
        this.callbacks.onPreviewAbility?.(slot);
      },
    });
    this.controls.after(this.buildScreen.el);
    this.masteryCard = new MasteryCard(this.builds, {
      onChange: () => {
        this.showChoice();
        this.callbacks.onChoice();
        this.callbacks.onTitle?.();
        this.callbacks.onUiSound?.('equip');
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
      if (at) {
        this.callbacks.onUi?.('hover');
        this.callbacks.onUiSound?.('hover');
      }
    });
    const maps = q<HTMLElement>('.maps');
    const mapAt = (event: Event): void => this.showMapLine((event.target as Element).closest<HTMLElement>('[data-map]')?.dataset.map);
    maps.addEventListener('pointerover', mapAt);
    maps.addEventListener('focusin', mapAt);
    maps.addEventListener('pointerleave', () => this.showMapLine());
    maps.addEventListener('focusout', () => this.showMapLine());
    this.el.addEventListener('click', (event) => {
      const at = pressable(event.target);
      if (!(at instanceof HTMLButtonElement)) return;
      this.callbacks.onUi?.(at.dataset.hero ? 'pick' : 'press');
      if (at.dataset.hero || at.dataset.trialPick) this.callbacks.onUiSound?.('hero-select');
      else if (at.dataset.page || at.dataset.r) this.callbacks.onUiSound?.('tab');
      else if (at.classList.contains('play') || at.classList.contains('t-quick') || at.classList.contains('mg-go')) this.callbacks.onUiSound?.('queue');
      else this.callbacks.onUiSound?.('click');
    });

    // Subtle pointer hover parallax tilt on mode & map cards (disabled for reduced motion).
    this.bindCardTilt();

    this.playButton.addEventListener('click', () => this.callbacks.onPlay());
    this.startButton.addEventListener('click', () => this.begin());
    const playGuided = (): void => {
      // The guided match is a match against easy bots, so the Play page is set to show just that.
      Object.assign(this.settings, { mode: 'skirmish', ...GUIDED });
      this.showChoice();
      this.callbacks.onSettings(this.settings, 'difficulty');
      this.callbacks.onGuide?.('play');
    };
    this.quickButton.addEventListener('click', () => {
      if (!this.ready_) return;
      if (this.showGuideBanner()) playGuided();
      else this.callbacks.onPlay();
    });
    q<HTMLButtonElement>('.m-who').addEventListener('click', () => this.go('heroes'));
    q<HTMLButtonElement>('.m-chal').addEventListener('click', () => this.go('challenges'));
    this.heroCmpStrip.addEventListener('click', (event) => {
      const btn = (event.target as Element | null)?.closest<HTMLButtonElement>('[data-hcmp-go]');
      if (!btn) return;
      const sub = btn.dataset.hcmpGo === 'chronicle' ? 'chronicle' : 'forge';
      if (this.callbacks.onOpenForge) this.callbacks.onOpenForge(sub);
      else this.go('forge');
    });
    q<HTMLButtonElement>('.m-back').addEventListener('click', () => this.backToPause());
    for (const tab of this.el.querySelectorAll<HTMLButtonElement>('.m-tabs [data-page]')) tab.addEventListener('click', () => this.go(tab.dataset.page as MenuPage));
    q<HTMLButtonElement>('.p-resume').addEventListener('click', () => this.callbacks.onResume());
    this.pauseLeave.addEventListener('click', () => this.leavePressed());
    for (const button of this.el.querySelectorAll<HTMLButtonElement>('.p-btn[data-go]')) button.addEventListener('click', () => this.go(button.dataset.go as MenuPage));
    q<HTMLButtonElement>('.sound-test').addEventListener('click', () => this.callbacks.onSoundTest());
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
    // The menus' small marks (mastery levels, ranks, crests) name themselves at once where pointed at or reached.
    bindHints(this.el);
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
    for (const button of this.el.querySelectorAll<HTMLButtonElement>('[data-codex-open]')) {
      button.addEventListener('click', () => this.openCodex());
    }
    for (const button of this.el.querySelectorAll<HTMLButtonElement>('[data-raid-variant]')) {
      button.addEventListener('click', () => {
        const variant = button.dataset.raidVariant === 'raidPvPvE' ? 'raidPvPvE' : 'raid';
        this.settings.game = variant;
        this.settings.map = DEFAULT_RAID_MAP;
        this.settings.ranked = false;
        this.settings.gauntletOn = false;
        this.showChoice();
        this.callbacks.onChoice();
      });
    }
    for (const button of this.el.querySelectorAll<HTMLButtonElement>('[data-blade]')) {
      button.addEventListener('click', () => {
        const s = this.settings;
        const target = button.dataset.blade;
        if (target === 'campaign') {
          this.go('campaign');
          return;
        }
        if (target === 'forge') {
          this.go('forge');
          return;
        }
        if (target === 'heroes') {
          this.go('heroes');
          return;
        }
        if (target === 'settings') {
          this.go('settings');
          return;
        }
        if (target === 'codex') {
          this.openCodex();
          return;
        }
        if (target === 'pvp5v5') {
          if (s.mode === 'practice') s.mode = 'skirmish';
          s.ranked = false;
          s.gauntletOn = false;
          if (!isObjective(s.game) && s.game !== 'skirmish') s.game = 'emberRun';
          if (s.map === DEFAULT_RAID_MAP) s.map = 'vowbridge';
        } else if (target === 'raid') {
          if (s.mode === 'practice') s.mode = 'skirmish';
          s.ranked = false;
          s.gauntletOn = false;
          if (!isRaidGame(s.game)) s.game = 'raid';
          s.map = DEFAULT_RAID_MAP;
        } else if (target === 'gauntlet') {
          s.mode = 'skirmish';
          s.ranked = false;
          s.gauntletOn = true;
        } else if (target === 'private') {
          const onlineCard = this.el.querySelector<HTMLButtonElement>('[data-mode="online"]');
          if (onlineCard && !onlineCard.disabled) {
            s.mode = 'online';
            s.roomKind = 'private';
            this.showChoice();
            this.callbacks.onChoice();
            this.roomBox.focus();
            return;
          }
          this.setFoot('Online private rooms open when the match server is connected.');
        }
        this.showChoice();
        this.callbacks.onChoice();
      });
    }
    for (const button of this.el.querySelectorAll<HTMLButtonElement>('[data-mode], [data-game], [data-map], [data-hero], [data-body], [data-difficulty]')) {
      button.addEventListener('click', () => {
        const s = this.settings;
        if (button.dataset.mode) s.mode = button.dataset.mode as Mode;
        if (button.dataset.game) {
          s.game = button.dataset.game as Game;
          if (isRaidGame(s.game)) s.map = DEFAULT_RAID_MAP;
          else if (isObjective(s.game) && s.map === DEFAULT_RAID_MAP) s.map = 'vowbridge';
        }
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
    if (!window.matchMedia('(pointer: fine)').matches) this.setFoot('Dual-stick touch controls ready.');
  }

  // ------------------------------------------------------------------ views

  /** What the menu is showing. */
  get current(): MenuView {
    return this.view;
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
    // Between the end of the active panel on the left and the start of the dock at the bottom right. Measured
    // per active page and viewport size so wider pages (Career, Heroes) never overlap the staged 3D hero.
    const size = `${window.innerWidth}x${window.innerHeight}:${this.inset}:${this.page}`;
    if (size !== this.edgesFor) {
      this.edgesFor = size;
      const page = this.el.querySelector<HTMLElement>('.m-page.on') ?? this.el.querySelector<HTMLElement>('.m-page')!;
      const dock = this.el.querySelector<HTMLElement>('.m-dock')!;
      const panelEnd = page.offsetWidth > 0 ? page.offsetLeft + page.offsetWidth : 0;
      // Settings spans 3 wide columns (~73% width): stand the hero in the open right clearing above the dock.
      if (this.page === 'settings' && panelEnd > this.el.clientWidth * 0.55 && panelEnd < this.el.clientWidth * 0.84) {
        this.edges.panel = panelEnd;
        this.edges.dock = this.el.clientWidth - this.inset;
      } else {
        // Full-width pages (Campaign War Table / Hearth Forge) hide the dock and cover the stage; keep hero centered-right.
        const dockLeft = dock.offsetWidth > 0 ? dock.offsetLeft : this.el.clientWidth * 0.82;
        this.edges.panel = panelEnd < this.el.clientWidth * 0.72 ? panelEnd : this.el.clientWidth * 0.44;
        this.edges.dock = Math.max(this.edges.panel + 80, dockLeft);
      }
    }
    const scale = width / Math.max(1, this.el.clientWidth);
    const middle = ((this.edges.panel + this.edges.dock) / 2) * scale;
    const cap = this.page === 'settings' ? 0.88 : 0.76;
    return Math.min(cap, Math.max(0.5, middle / width));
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

  /** The title gives way to the Campaign War Table (or Play page). */
  private begin(): void {
    if (this.view !== 'title' || !this.ready_) return;
    this.callbacks.onUi?.('press');
    this.callbacks.onUiSound?.('click');
    this.go('campaign');
  }

  /** Re-renders the active dynamic page (Campaign War Table or Hearth Forge) in place. */
  refreshPage(): void {
    if (this.page === 'campaign' || this.page === 'forge') {
      const el = this.q<HTMLElement>(`.m-page[data-page="${this.page}"]`);
      if (el) this.callbacks.onRenderPage?.(this.page, el);
    }
  }

  /** Opens a page under the tabs. */
  go(page: MenuPage): void {
    if (page !== this.page) this.padNav.reset();
    this.page = page;
    this.showChallenges();
    if (page === 'career') {
      const cmpHtml = this.careerCampaignProvider?.() ?? '';
      this.q('.m-page[data-page="career"]').innerHTML = careerPage(
        this.builds,
        this.settings.body,
        (game, map) => whereText(game as Game, map),
        Date.now(),
        cardSection({ settings: this.settings, builds: this.builds }) + cmpHtml + ladderCareer(this.ladder) + gauntletCareer(gauntletFrom(this.settings.gauntlet)),
      );
    }
    if (page === 'trials') this.showTrials();
    if (page === 'campaign' || page === 'forge') {
      const pageEl = this.q<HTMLElement>(`.m-page[data-page="${page}"]`);
      if (pageEl) this.callbacks.onRenderPage?.(page, pageEl);
    }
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

  private showGuideBanner(): boolean {
    return this.guide === 'banner' && !this.campaignVeteran;
  }

  /**
   * The banner offers a match against bots, so it stands at the top while that is chosen. Once someone new turns to
   * Online or the Practice yard (or already has Chronicles Campaign progress) it steps down to the small link, and
   * the boxes for what they chose fit on the page.
   */
  private showGuide(): void {
    const effectiveBanner = this.showGuideBanner();
    const banner = effectiveBanner && this.settings.mode === 'skirmish';
    this.q('.m-guide').classList.toggle('hidden', !banner);
    // Inside an online room it would only take the room's place on the page.
    const inRoom = this.settings.mode === 'online' && this.inRoom !== '';
    this.q('.mg-again').classList.toggle('hidden', this.guide === null || banner || inRoom);
    this.quickButton.textContent = effectiveBanner ? 'Play Guided Match' : 'Quick Match';
    this.quickButton.classList.toggle('guided', effectiveBanner);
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

  /** Opens the zero-interruption menu-only Codex drawer (ignored if menu is closed mid-match). */
  openCodex(tab?: CodexTabId, entryId?: string): void {
    if (this.view === 'closed' || this.view === 'loading') return;
    this.codex.setProgress(this.buildCodexProgress());
    this.codex.open(tab, entryId);
    this.callbacks.onCodex?.(true);
  }

  /** Closes the Codex drawer cleanly. */
  closeCodex(): void {
    this.codex.close();
  }

  /** Feeds Campaign/Raid clear, Mastery & highest Boss phase progress into the Codex Chronicle Seal badges. */
  setCodexProgress(stats: CodexProgress): void {
    this.codexRaidStats = {
      ...this.codexRaidStats,
      ...stats,
      heroMasteryPoints: stats.heroMasteryPoints
        ? { ...this.codexRaidStats.heroMasteryPoints, ...stats.heroMasteryPoints }
        : this.codexRaidStats.heroMasteryPoints,
    };
    this.codex.setProgress(this.buildCodexProgress());
  }

  private buildCodexProgress(): CodexProgress {
    const heroMasteryPoints: Partial<Record<HeroId, number>> = {};
    for (const id of HERO_IDS) {
      heroMasteryPoints[id] = Math.max(this.builds.mastery(id), this.codexRaidStats.heroMasteryPoints?.[id] ?? 0);
    }
    return { ...this.codexRaidStats, heroMasteryPoints };
  }

  private showCodexBadge(count: number): void {
    this.codexBadgeEl.textContent = count > 0 ? String(count) : '';
    this.codexDotEl.classList.toggle('hidden', count <= 0);
  }

  /** Updates the golden action badges on the Campaign and Forge nav tabs. */
  setCampaignBadges(campaignCount: number, forgeCount: number): void {
    this.cmpBadgeEl.textContent = campaignCount > 0 ? String(campaignCount) : '';
    this.forgeBadgeEl.textContent = forgeCount > 0 ? String(forgeCount) : '';
  }

  /** Updates the Title Screen's dynamic Campaign CTA label and live journey progress ribbon. */
  setTitleCampaign(startLabel: string, journeyParts: readonly string[] | null): void {
    const isVeteran = journeyParts !== null && journeyParts.length > 0;
    if (this.campaignVeteran !== isVeteran) {
      this.campaignVeteran = isVeteran;
      this.showGuide();
    }
    if (this.ready_) this.startButton.textContent = startLabel;
    if (!isVeteran) {
      this.titleJourney.innerHTML = '';
      this.titleJourney.classList.add('hidden');
      return;
    }
    const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    this.titleJourney.innerHTML = journeyParts.map((p) => `<span>${esc(p)}</span>`).join('<i>&middot;</i>');
    this.titleJourney.classList.remove('hidden');
  }

  /** Connects Campaign Hero Mastery & Active Sacred Relic Order readout to the Heroes showcase page. */
  setHeroCampaignProvider(fn: (heroId: HeroId) => HeroCampaignSummary): void {
    this.heroCampaignProvider = fn;
    this.refreshHeroCampaign();
  }

  /** Connects a rendered Chronicles Campaign Saga Summary section to the Career page. */
  setCareerCampaignProvider(fn: () => string): void {
    this.careerCampaignProvider = fn;
  }

  /** Re-renders the selected Hero's live Campaign Mastery & Sacred Order banner on the Heroes page. */
  refreshHeroCampaign(): void {
    const fn = this.heroCampaignProvider;
    if (!fn) {
      this.heroCmpStrip.classList.add('hidden');
      return;
    }
    const info = fn(this.settings.hero);
    const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const pct = Math.round(Math.max(0, Math.min(1, info.fraction)) * 100);
    const orderHtml = info.orderLabel
      ? `<span class="h-cmp-order" style="--hc-c:${esc(info.orderAccent ?? '#f2b632')}">&#9733; ${esc(info.orderLabel)}</span>`
      : '';
    const bonusHtml = info.bonusLabel ? `<em class="h-cmp-bonus">${esc(info.bonusLabel)}</em>` : '';
    const matchHtml = info.recommendedMatched
      ? `<span class="h-cmp-match">&#10003; Active</span>`
      : `<span class="h-cmp-hint">Best Synergy</span>`;
    const claimHtml =
      info.claimableRank !== null
        ? `<button type="button" class="h-cmp-claim" data-hcmp-go="chronicle">&#9733; Claim Rk ${info.claimableRank} Trophy</button>`
        : '';
    this.heroCmpStrip.innerHTML = `<div class="h-cmp-row"><span class="h-cmp-rk">Chronicles Mastery <b>Rk ${info.rank} &middot; ${esc(info.title)}</b></span><span class="h-cmp-bar"><i style="width:${pct}%"></i></span>${bonusHtml}<em class="h-cmp-cl">${info.clears} Clear${info.clears === 1 ? '' : 's'}</em>${orderHtml}</div><div class="h-cmp-foot"><span class="h-cmp-rec">Signature Order: <i class="h-cmp-dot" style="background:${esc(info.recommendedOrderAccent)}"></i><b>${esc(info.recommendedOrderName)}</b> ${matchHtml}</span><span class="h-cmp-actions">${claimHtml}<button type="button" class="h-cmp-cta" data-hcmp-go="forge">Hearth Forge &#8250;</button></span></div>`;
    this.heroCmpStrip.classList.remove('hidden');
  }

  /** Takes the menu away: play goes on. */
  close(): void {
    this.codex.close();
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
    if (this.codex.isOpen) {
      this.codex.close();
    } else if (this.view === 'pause') this.callbacks.onResume();
    else if (this.view === 'pages' && this.inMatch) this.backToPause();
    else if (this.view === 'pages' && this.page !== 'play') this.go('play');
    else return;
    this.callbacks.onUi?.('press');
    this.callbacks.onUiSound?.('click');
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
    if (this.codex.isOpen) return;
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
    const bossEl = this.q<HTMLElement>('.l-boss');
    const quoteEl = this.q<HTMLElement>('.l-quote');
    bossEl.textContent = info.boss ?? '';
    bossEl.classList.toggle('hidden', !info.boss);
    quoteEl.textContent = info.quote ? `“${info.quote}”` : '';
    quoteEl.classList.toggle('hidden', !info.quote);
    this.q('.l-step').textContent = info.step;
    this.q('.l-tip').textContent = info.tip ? info.tip : sayKeys(this.tips.next(), this.settings.keys);
    const cardEl = this.q<HTMLElement>('.l-card');
    const b = info.briefing;
    if (b) {
      const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const crest = BOSS_CREST_SVG[b.archetype] ?? BOSS_CREST_SVG.sovereign!;
      const orderHtml = b.orderLabel
        ? `<div class="lc-row"><span>Active Order</span><strong class="lc-order" style="--lc-o:${esc(b.orderAccent ?? '#f2b632')}">&#9733; ${esc(b.orderLabel)}</strong></div>`
        : '';
      const trophyHtml = b.trophyName
        ? `<div class="lc-row"><span>Boss Trophy</span><strong style="color:${esc(b.trophyColor ?? '#ffb844')}">${esc(b.trophyName)} <em class="lc-tag${b.trophyOwned ? ' owned' : ''}">${b.trophyOwned ? '&#10003; Owned' : esc(b.trophyRarityLabel ?? 'Drop')}</em></strong></div>`
        : '';
      cardEl.style.setProperty('--lc-accent', b.accentHex);
      cardEl.innerHTML = `
        <div class="lc-head">
          <div class="lc-crest">${crest}</div>
          <div>
            <p class="lc-eyebrow">Encounter Briefing</p>
            <h3 class="lc-arch">${esc(b.archetypeLabel)}</h3>
          </div>
        </div>
        <div class="lc-rows">
          <div class="lc-row"><span>Combat Power</span><strong>${b.playerPower.toLocaleString()} <i class="lc-dim">/ Rec ${b.recommendedPower.toLocaleString()}</i> <em class="lc-ready ${esc(b.readinessCls)}">${esc(b.readinessLabel)}</em></strong></div>
          ${orderHtml}
          ${trophyHtml}
          <div class="lc-row"><span>3&#9733; Par &amp; Best</span><strong>${esc(b.parText)} <i class="lc-dim">&middot;</i> ${esc(b.bestText)}</strong></div>
        </div>`;
      cardEl.classList.remove('hidden');
    } else {
      cardEl.innerHTML = '';
      cardEl.classList.add('hidden');
    }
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

  /** Adds subtle 3D pointer hover parallax tilt to mode & map cards. */
  private bindCardTilt(): void {
    if (typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const selector = '.modes button:not(:disabled), .maps button:not(:disabled)';
    let activeCard: HTMLElement | null = null;
    const reset = (card: HTMLElement | null): void => {
      if (!card) return;
      card.style.removeProperty('--tilt-x');
      card.style.removeProperty('--tilt-y');
    };
    this.el.addEventListener('pointermove', (event) => {
      const card = (event.target as Element | null)?.closest<HTMLElement>(selector) ?? null;
      if (card !== activeCard) {
        reset(activeCard);
        activeCard = card;
      }
      if (!card) return;
      const rect = card.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      const ny = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
      card.style.setProperty('--tilt-x', `${(-ny * 5.5).toFixed(2)}deg`);
      card.style.setProperty('--tilt-y', `${(nx * 6.5).toFixed(2)}deg`);
    });
    this.el.addEventListener('pointerleave', () => {
      reset(activeCard);
      activeCard = null;
    });
  }

  // ---------------------------------------------------------------- summary

  /** Shows how a match went, or clears it away with null. */
  summary(result: MatchResult | null): void {
    if (this.summaryRaf) {
      cancelAnimationFrame(this.summaryRaf);
      this.summaryRaf = 0;
    }
    if (!result) {
      this.endPlays();
      clearTimeout(this.rankTimer);
      this.summaryEl.innerHTML = '';
      if (this.view === 'summary') this.go(this.page);
      return;
    }
    const plays = topPlays(result.rows);
    this.summaryEl.innerHTML = summaryHtml(result, this.builds, this.settings, plays);
    this.setView('summary');
    this.watchSummary();
    this.showPlays(plays);
    if (plays.length === 0) {
      this.animateSummary();
      this.cueRank();
    }
  }

  /**
   * Animates post-match summary stat counters (0 -> final) and XP/Mastery/Challenge/Season progression bars
   * (`was -> now`) once the summary card is revealed.
   */
  private animateSummary(): void {
    if (typeof requestAnimationFrame === 'undefined') return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    if (this.summaryRaf) cancelAnimationFrame(this.summaryRaf);

    const statNodes = [...this.summaryEl.querySelectorAll<HTMLElement>('.r-stat b')];
    const counters = statNodes
      .map((el, i) => {
        const raw = Number((el.textContent ?? '').replace(/,/g, ''));
        return Number.isFinite(raw) && raw > 0 ? { el, target: raw, delay: i * 55 } : null;
      })
      .filter((c): c is { el: HTMLElement; target: number; delay: number } => c !== null);

    const parseScaleX = (el: HTMLElement | null): number => {
      const m = el?.style.transform.match(/scaleX\(([^)]+)\)/);
      const v = m ? Number(m[1]) : NaN;
      return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
    };
    const barNodes = [...this.summaryEl.querySelectorAll<HTMLElement>('.r-forms .b-bar i, .r-mastery .b-bar i, .r-chal .ch-bar i, .r-season .sn-bar i')];
    const bars = barNodes.map((el, i) => {
      const to = el.dataset.to !== undefined ? Number(el.dataset.to) : parseScaleX(el);
      const prevSibling = el.parentElement?.querySelector<HTMLElement>('u') ?? null;
      const from = el.dataset.from !== undefined ? Number(el.dataset.from) : prevSibling ? parseScaleX(prevSibling) : 0;
      const clampedFrom = Math.max(0, Math.min(1, Number.isFinite(from) ? from : 0));
      const clampedTo = Math.max(0, Math.min(1, Number.isFinite(to) ? to : 0));
      el.style.transform = `scaleX(${clampedFrom.toFixed(3)})`;
      return { el, from: clampedFrom, to: clampedTo, delay: 140 + i * 90 };
    });

    if (counters.length === 0 && bars.length === 0) return;

    const start = performance.now();
    const statDur = 640;
    const barDur = 760;
    const easeOut = (t: number): number => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);

    const tick = (now: number): void => {
      if (this.view !== 'summary') {
        this.summaryRaf = 0;
        return;
      }
      const elapsed = now - start;
      let active = false;
      for (const c of counters) {
        const t = (elapsed - c.delay) / statDur;
        if (t < 1) active = true;
        const k = t <= 0 ? 0 : easeOut(t);
        const val = t >= 1 ? c.target : Math.round(c.target * k);
        c.el.textContent = val.toLocaleString('en-US');
      }
      for (const b of bars) {
        const t = (elapsed - b.delay) / barDur;
        if (t < 1) active = true;
        const k = t <= 0 ? 0 : easeOut(t);
        const val = b.from + (b.to - b.from) * k;
        b.el.style.transform = `scaleX(${val.toFixed(3)})`;
      }
      this.summaryRaf = active ? requestAnimationFrame(tick) : 0;
    };
    this.summaryRaf = requestAnimationFrame(tick);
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
    plays.forEach((_, i) => this.playsTimers.push(setTimeout(() => {
      this.callbacks.onUi?.('hover');
      this.callbacks.onUiSound?.('hover');
    }, (0.25 + i * PLAYS.stagger + 0.2) * 1000)));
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
    if (asked) {
      this.callbacks.onUi?.('press');
      this.callbacks.onUiSound?.('click');
    }
    this.animateSummary();
    this.cueRank();
  }

  /** A new rank, mastery level-up, or form unlock is sounded once the summary is seen. */
  private cueRank(): void {
    clearTimeout(this.rankTimer);
    const rankUp = !!this.summaryEl.querySelector('.r-ladder.rank-up');
    const unlocked = rankUp || !!this.summaryEl.querySelector('.r-mastery.up, .r-forms.r-new');
    if (!unlocked) return;
    this.rankTimer = setTimeout(() => {
      if (this.view !== 'summary') return;
      if (rankUp) this.callbacks.onUi?.('rank');
      this.callbacks.onUiSound?.('unlock');
    }, rankUp ? 1250 : 650);
  }

  // ------------------------------------------------------------------ choices

  /** Shows in the menu what the player has chosen to play, and what that hero can do. */
  private showChoice(): void {
    const { mode, hero, body, game, map, difficulty } = this.settings;
    // The Gauntlet and the ranked ladder each choose what is played, where, and against which bots.
    const gauntlet = mode === 'skirmish' && this.settings.gauntletOn;
    const ranked = mode === 'skirmish' && this.settings.ranked && !gauntlet;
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
      const hide = (mode !== 'online' && ONLINE_ONLY.includes(button.dataset.game as Game)) || (picking && !NEXT_GAMES.includes(button.dataset.game as Game));
      button.classList.toggle('hidden', hide);
      if (!hide) shown++;
    }
    // More than four ways to play sit three to a row.
    this.q('.games').classList.toggle('three', shown > 4);
    // A duel is one against one, or two against two.
    this.duelRow.classList.toggle('hidden', !choose || picking || game !== 'duel');
    mark('[data-duel]', (b) => Number(b.dataset.duel) === this.settings.duelSize);
    this.raidRow.classList.toggle('hidden', !choose || !isRaidGame(game));
    mark('[data-raid-variant]', (b) => b.dataset.raidVariant === game);
    this.mapsRow.classList.toggle('hidden', !choose || !isObjective(game));
    const activeBlade =
      mode === 'online' && this.settings.roomKind === 'private'
        ? 'private'
        : gauntlet
          ? 'gauntlet'
          : isRaidGame(game)
            ? 'raid'
            : mode !== 'practice' && !ranked
              ? 'pvp5v5'
              : '';
    mark('[data-blade]', (b) => b.dataset.blade === activeBlade);
    // Online, the bot settings are for a room about to be opened with bots (Quick play's too), and in a room of friends.
    const opening = mode === 'online' && this.room === '' && (this.quick || this.roomBots);
    this.levelsRow.classList.toggle('hidden', !((mode === 'skirmish' && !ranked && !gauntlet) || opening || roomLevel !== null));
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
    this.gameLine.textContent = GAME_CARDS[game].line;
    this.levelLine.textContent = mode === 'online'
      ? `${LEVELS[level].line} ${ONLINE_LEVELS}`
      : matching ? matchedLine(start, matchedFrom(this.settings.matched) === null) : LEVELS[level].line;
    this.showMapLine();
    this.showRoom();
    this.codex.setProgress(this.buildCodexProgress());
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
    this.refreshHeroCampaign();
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

  /** What the player has done in the Gauntlet. */
  private get gauntlet(): GauntletSave {
    return keptGauntlet(this.settings);
  }

  /** True if a casual match against bots is chosen, with bots that match the player. */
  private get matching(): boolean {
    const s = this.settings;
    return s.mode === 'skirmish' && s.matchBots && !s.ranked && !s.gauntletOn;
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

  /**
   * Says beside the builds what the match just played was worth toward its hero's next form. A match ended as one
   * hero with another already picked for the next says nothing there: the points are not that hero's.
   */
  showEarned(earned: Earned, hero: HeroId): void {
    if (hero === this.settings.hero) {
      this.buildScreen.earned(earned);
      this.masteryCard.earned(earned);
    }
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
      // A team that cannot be moved to says why on the button itself: a disabled button shows no words when pointed at.
      const who = line.people.length > 0 ? line.people.join(', ') : view.bots === false ? 'Nobody yet' : 'Bots only';
      button.querySelector('i')!.textContent = button.disabled ? `${who} · full` : who;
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
    if (!NEXT_GAMES.includes(game)) return null;
    const ask: NextPlace = { game, map: isRaidGame(game) ? DEFAULT_RAID_MAP : isObjective(game) ? map : null };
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
    this.roomLine.textContent = serverLine(this.lobbyLook) ?? (inviting
      ? `${here} Give that code to a friend, or send them the link, and they can join you.`
      : typed.length === 5
        ? friendLine(typed, this.roomLook)
        : typed
          ? 'A room code has five letters or numbers.'
          : quick
            ? quickLine(this.lobbyLook)
            : here
              ? `${here} Pick something else above to open a private room, or type a friend’s code.`
              : hostLine(this.settings.game, this.settings.duelSize, this.roomBots));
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

  // ------------------------------------------------------------- the button

  /** The game has loaded: the title can be clicked through, and the big button pressed. */
  setReady(startLabel?: string): void {
    this.ready_ = true;
    this.startButton.disabled = false;
    this.startButton.textContent = startLabel || 'Click or press any key';
    this.quickButton.disabled = false;
    this.quickButton.classList.remove('hidden');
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
