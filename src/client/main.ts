// Entry point. One sitting of play at a time: the practice yard, a match of two teams
// of five with bots in every seat but the player's, or the same match on a server with
// other people in some of the seats.
//
// The rules run at a fixed 60 steps a second; drawing happens as fast as the
// screen allows and glides between steps. Looking around is applied the moment
// the mouse moves, so the view never waits for the rules.
//
// Offline the rules run here (`Session`). Online they run on the match server, and the
// connection (`NetClient`) stands in for them: it runs the player's own hero ahead of the
// server and hands back a world to draw. Everything from the camera down reads a `Sitting`
// and a `WorldView`, and does not ask which of the two it has.

import './fonts.css';
import * as THREE from 'three';
import { ABILITY_SLOTS, type AbilitySlot, BODY, type Body, DT, HERO_DATA, HERO_DEFAULT_BODY, HERO_IDS, type HeroId, PYROMANCER, TICK_RATE, abilityText, formOf, formsOf, heroName, given, ticks } from '../sim/data';
import { BOONS, type BoonId } from '../sim/boons';
import {
  BOUNTY_BY_ID,
  CAMPAIGN_CHAPTERS,
  type CampaignDifficulty,
  ComboTracker,
  OATH_DEEDS,
  RARITY_SPECS,
  RELIC_INSCRIPTIONS,
  RELIC_SETS,
  RELIC_TEMPLATE_BY_ID,
  type RelicRarity,
  type RelicSetId,
  campaignLayoutFor,
  chapterById,
  claimableHeroMasteryOf,
  equippedRelicMap,
  mythicEscalationFor,
} from '../sim/campaign';
import { DopamineAudio } from './audio/dopamine';
import { ReliquaryChestModal } from './campaign/chestModal';
import { renderForgePage, setForgeSubTab } from './campaign/forgeView';
import { CampaignHudOverlay, type CampaignBuffPill, type CampaignWaypointMarker } from './campaign/hudOverlay';
import { CampaignPausePanel } from './campaign/pausePanel';
import { CampaignStore } from './campaign/store';
import { renderWarMapPage } from './campaign/warMap';
import { LootDropVisuals } from './render/lootDrops';
import { gauntletBoutBoonDefs, gauntletText, pickGauntletBoon } from '../sim/gauntlet';
import type { FriendlyDummy, MapDef } from '../sim/map';
import { CRUCIBLE, MATCH_MAPS, RAID_MAPS } from '../sim/maps';
import { liftAt } from '../sim/lifts';
import { wardAt } from '../sim/wards';
import { titleName } from '../sim/mastery';
import { sameCard } from '../sim/card';
import { YARD } from '../sim/maps/yard';
import { type Place, placeAt, placeTitle } from '../sim/places';
import { type RaidEvent, type RaidSnapshot, running as homeRunning } from '../sim/modes';
import { initPhysics } from '../sim/physics';
import type { CallId } from '../sim/calls';
import { BTN, type HeroState, type InputCmd, type SimEvent, type Unit } from '../sim/types';
import { type BossCueKind, CLIMB, GameAudio, type SoundState } from './audio/audio';
import { type SoundContext, SoundDirector } from './audio/director';
import { Music, closing as closingStretch, combatIntensity } from './audio/music';
import { readSave, writeSave } from '../sim/net/firestore';
import { Account, rememberedAccount } from './account/account';
import { FIREBASE_CONFIG } from './account/firebase';
import { firebaseSigner } from './account/signer';
import { Builds, accountKey, browserKeeper } from './builds/store';
import { Challenges } from './challenges/store';
import { DAWN_RUSH, DRAIN, DRAINED, Feel, HALLOW, HEAT, VEIL, type FeelContext } from './feel/feel';
import { Bulwark, heldWords } from './feel/guard';
import { Contact } from './feel/contact';
import { Gait, paceOf, treadOf } from './feel/gait';
import { StormTally, stormWords } from './feel/storm';
import { is3dFailure, showNotice } from './boot/notice';
import { UltTally } from './feel/ults';
import { BoonDraftView, type BoonCard } from './hud/boonDraft';
import { ChampionOverlay } from './hud/championOverlay';
import { Hud, type HudFrame, type ResultRow, type TagFrame } from './hud/hud';
import { ItemStoreUi } from './hud/itemStoreUi';
import { ITEMS, type ItemId } from '../sim/itemStore';
import { RaidHud, type RaidBossHudState, type RaidHudFrame } from './hud/raidHud';
import { rosterFaces } from './hud/roster';
import { Denials, type DenySlot, FIRST_BEAT, SECOND_BEAT } from './hud/cues';
import { showCrosshair } from './hud/crosshair';
import { GuideCard } from './guide/card';
import { GuidedMatch } from './guide/play';
import { BlowsTold, heavy } from './match/blowsTold';
import { TrialCard } from './trials/card';
import { TrialPlay } from './trials/play';
import { MatchIntro } from './intro/intro';
import { Opening } from './intro/play';
import { TRIALS } from './trials/heroTrials';
import { showTime } from './trials/trials';
import { GAME_CARDS, MAP_CARDS, duelName, levelName, whereText } from './menu/cards';
import { ChampSelectLobby } from './menu/champSelect';
import { Menu } from './menu/menu';
import type { LoadingInfo, PauseInfo } from './menu/types';
import { Stage } from './menu/stage';
import { HERO_COLORS } from './hud/icons';
import { ImpactHud } from './hud/impact';
import { AimAssist, type AimHelp, type AimTarget, NO_HELP } from './aim';
import { Input, WHEEL_REACH, shouldUseDragLookFallback } from './input';
import { firstKey, padName, showPadKeys } from './keys';
import { YardPanel, YardTag } from './practice/panel';
import { YardDpsMeter } from './practice/dpsMeter';
import { whenWorldTexturesReady } from './render/real';
import { Announcer, type AnnouncerLine, MatchWatch, streakLine } from './audio/announcer';
import { Pad } from './pad';
import { wheelPick } from './calls/team';
import { TeamCalls } from './calls/play';
import { CallsView } from './calls/view';
import { ChatView } from './chat/view';
import { EmoteWheel, emotePick } from './emotes/wheel';
import { EMOTE_VIEW } from './emotes/view';
import { EmoteLimiter, type EmoteId } from '../sim/emotes';
import { Subtitles } from './hud/subtitles';
import { serverAddress } from './match/address';
import { Notes } from './notes/notes';
import { webAddress } from './net/lookout';
import { Books } from './match/books';
import type { Now } from './match/now';
import { ObjectiveTold } from './match/objectiveTold';
import { OnlineSession } from './match/online';
import type { NextPlace, RoomLevel, SeatNote } from '../sim/net/protocol';
import { FIRST_MAP, type HeroAsk, SKIRMISH, type Seat, Session, type SessionConfig, type Sitting, placeOf } from './match/session';
import { navAhead, navBuilt } from '../sim/bots/nav';
import { NetClient, type PickAsk, Refused } from './net/client';
import { LinkWatch } from './net/linkWatch';
import { LOOKOUT, Lookout } from './net/lookout';
import { forgetSeat, recallSeat, rememberSeat } from './net/rejoin';
import { Actors, HATCHET_SIZE, dustFromFeet, splashFromFalls } from './render/actors';
import { Decals, createMapSurfaceProbe } from './render/decals';
import { DummyVisuals } from './render/dummies';
import { Effects, ridePath } from './render/fx';
import { Replays } from './replay/replays';
import { Shoulder } from './replay/shoulder';
import { nobody } from './replay/tape';
import { ROLE_FRAME, SHOULDER_VIEW, type ShoulderImpulse, ShoulderView, VIEW_NAMES, type View, shotStop, shoulderCmd, viewStep } from './view/shoulderView';
import { StopMark } from './view/stopMark';
import { THEATRE, gateAudio } from './replay/theatre';
import { WatchTag } from './watch/tag';
import { type Mate, WATCH, Watch } from './watch/watch';
import { type HeroModel, loadHero } from './render/heroModel';
import { KitFx } from './render/kitFx';
import { moodFor } from './render/mood';
import { DraughtVisuals } from './render/draughts';
import { type BreakKind, type BreakSpot, Breakables, openBy, placeBreakables } from './render/breakables';
import { LiftVisuals } from './render/lifts';
import { WardVisuals } from './render/wards';
import { ObjectiveVisuals } from './render/objective';
import { realEyeMoved } from './render/real';
import type { RaidDetonationInput, RaidTelegraphInput, RealWorldVisuals } from './render/realWorld';
import { GameRenderer, type RendererPhaseMood } from './render/renderer';
import { ViewModel, type ViewState } from './render/viewmodel';
import { OathFlames } from './oath/flames';
import { OathMedal } from './oath/medal';
import { Oaths } from './oath/oath';
import { OathTold } from './oath/play';
import { boutTitle } from './gauntlet/view';
import { levelWords } from './matched/view';
import { cardInfo, myCard } from './card/choice';
import { MATCH_ONLY } from '../sim/maps/matchYard';
import { DEFAULT_RAID_MAP, duelSize, isObjective, isRaidGame } from '../sim/net/arena';
import { YARD_PROPS, underProp } from '../sim/maps/yardProps';
import { YardProps } from './render/props';
import { siteFor } from './render/site';
import { trample } from './render/trample';
import { buildWorld } from './render/world';
import type { WorldVisuals } from './render/yard';
import { GAMES, type Game, HOSTED, type Mode, QUALITY, type Quality, type Settings, defaultQualityForDevice, isQuality, keptGauntlet, loadSettings, playable, saveSettings, verticalFov, widestOf } from './settings';
import { AutoQuality } from './autoQuality';
import { MenuPacer } from './pace';
import { setFoeColor, setShapeMarkers } from './teamColors';
import { TouchControls, isCoarsePointerEnv } from './touch';
import type { WorldView } from './world';
import './menu/realmTheme.css';

const QUALITY_NAMES: Record<Quality, string> = { lowest: 'Lowest', low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };

const SOUND_LINES: Record<SoundState, string> = {
  idle: 'Sound starts when you press Play.',
  on: 'Sound is on. If you hear nothing, check that this tab and your computer are not muted.',
  blocked: 'Your browser is holding the sound back. Click anywhere on this page to turn it on.',
  stuck: "Sound is not reaching your speakers. Check your computer's sound output, then reload this page.",
  none: "This browser cannot play the game's sound. Try Chrome or Edge.",
};

/** The flash across the screen when the player's own hero steps through space. */
const STEP_FLASH: Partial<Record<HeroId, number>> = { pyromancer: 0xffa256, rogue: 0xb47dff };
/** What the yard's friendly dummies are called over their heads. */
const FRIEND_LABELS: Record<FriendlyDummy, string> = { wounded: 'Wounded', struck: 'Under fire' };

/** Forms that run on a clock while no pose is taken. The meter under the crosshair shows how long each has left. */
const CLOCKED: ReadonlySet<string> = new Set(['kilnbreath', 'ironhide', 'doubleStep', 'suncrowned', 'duskstep', 'bloodUp', 'rootfast', 'walkingStorm', 'cloudstride']);
/** Ultimate ability names across all heroes, for combat music intensity and elimination badges. */
const ULT_ABILITIES: ReadonlySet<string> = new Set([
  ...HERO_IDS.flatMap((hero) => formsOf(hero, 'ult')),
  'thunderheadTotem',
]);

/** The settings the page plays with, once read: the notes to the match server say what they were. */
let played: Settings | null = null;

/**
 * Notes to the match server of what broke on this page, and of how smoothly its matches ran (notes/notes.ts),
 * listening from the very start, so that a game that fails to start is heard of too. Never from a robot.
 */
const notes = new Notes({
  server: (() => {
    const at = serverAddress(new URLSearchParams(location.search));
    return at ? webAddress(at) : null;
  })(),
  allowed: () => played?.sendNotes ?? false,
  about: () => ({ quality: played?.quality ?? '', mode: played ? `${played.mode}/${played.game}` : '' }),
  person: !navigator.webdriver,
});
notes.listen(window);

/** The graphics card, as the browser names it (some name only their maker, or nothing). */
const cardName = (gl: WebGLRenderingContext | WebGL2RenderingContext): string => {
  try {
    const named = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
  } catch {
    return '';
  }
};

const ALL_ARENA_MAPS: Record<string, MapDef> = { ...MATCH_MAPS, ...RAID_MAPS };
const HERO_RECOMMENDED_ORDER: Readonly<Record<HeroId, RelicSetId>> = {
  warrior: 'sunsworn',
  templar: 'sunsworn',
  pyromancer: 'cinderbound',
  necromancer: 'cinderbound',
  rogue: 'nightfang',
  druid: 'nightfang',
  cleric: 'sovereign',
  shaman: 'sovereign',
};

const start = async (): Promise<void> => {
  const settings = loadSettings();
  played = settings;
  const params = new URLSearchParams(location.search);
  const debug = params.has('debug');
  const manualStepping = debug && params.has('manual');
  const isTouchDevice = isCoarsePointerEnv();
  const minViewportDim = Math.min(window.innerWidth || 1280, window.innerHeight || 720);
  // For trying it out: how many seconds a connection to the match server is kept before moving to a fresh one.
  const renewSeconds = Number(params.get('renew'));
  const renewAfter = debug && renewSeconds > 0 ? renewSeconds * 1000 : undefined;
  const forced = params.get('quality');
  if (isQuality(forced)) {
    settings.quality = forced;
    settings.autoQuality = false;
  } else if (settings.autoQuality && isTouchDevice && settings.quality === 'high') {
    settings.quality = defaultQualityForDevice(true, minViewportDim);
  }
  // What to play can be set in the address, which the play-test robot uses.
  // Where the match server is, if this copy of the game knows of one. Without one, online play stays shut.
  const server = serverAddress(params);
  const askedMode = params.get('mode'), askedHero = params.get('hero'), askedBody = params.get('body');
  const askedGame = params.get('game'), askedMap = params.get('map');
  if (askedMode === 'practice' || askedMode === 'skirmish' || (askedMode === 'online' && server)) settings.mode = askedMode;
  if (GAMES.includes(askedGame as Game)) settings.game = askedGame as Game;
  // A duel and free play are hosted for friends in a private room online. A duel is also played against bots; free play is not.
  if (HOSTED.includes(settings.game) && settings.mode === 'online') settings.roomKind = 'private';
  if (!playable(settings.game, settings)) settings.game = 'skirmish';
  if (askedMap && ALL_ARENA_MAPS[askedMap]) settings.map = askedMap;
  if (isRaidGame(settings.game)) settings.map = DEFAULT_RAID_MAP;
  else if (!ALL_ARENA_MAPS[settings.map]) settings.map = FIRST_MAP;
  // A link from a friend carries their room code, and opens the menu ready to join them.
  if (server && params.get('room')) settings.mode = 'online';
  // A page reloaded or reopened mid-match opens ready to go back to the seat, which the server keeps a while.
  const keptSeat = server && !params.get('room') ? recallSeat(server) : null;
  if (keptSeat) settings.mode = 'online';
  if (settings.mode === 'online' && !server) settings.mode = 'skirmish';
  if (HERO_IDS.includes(askedHero as HeroId)) settings.hero = askedHero as HeroId;
  if (askedBody === 'male' || askedBody === 'female') settings.body = askedBody;

  // The form of each button the player carries, and the ones they have earned. ?unlock=all opens every form for a look.
  // A player who was signed in when they last came has their own builds from the start.
  const keeper = browserKeeper();
  const remembered = FIREBASE_CONFIG ? rememberedAccount(keeper) : null;
  const builds = new Builds(keeper, params.get('unlock') === 'all', remembered ? accountKey(remembered.uid) : undefined);
  // The day's challenges and the week's, and where the player stands on them, kept with the settings so that an
  // account carries them to any computer. Counts this browser kept before that are taken up once.
  const challenges = new Challenges({
    read: () => settings.challenges,
    write: (text) => {
      settings.challenges = text;
      saveSettings(settings);
    },
  }, undefined, keeper);

  const audio = new GameAudio();
  audio.setVolume(settings.volume * settings.effects);
  audio.setVoices(settings.voices);
  audio.setAnnouncer(settings.announcer);
  // The crosshair, colourblind shape markers, and enemy's colour as the player has them, before anything is drawn.
  showCrosshair(settings);
  setFoeColor(settings.foeColor);
  setShapeMarkers(settings.shapeMarkers);
  /** False while a replay is on: the match's own sounds are held back, and the replay's heard instead. */
  const heard = { match: true };
  const director = new SoundDirector(gateAudio(audio, () => heard.match));
  const music = new Music();
  music.setVolume(settings.volume, settings.music);
  // Share the unlocked Web Audio context & musicAmbience bus with AdaptiveStems for synchronized 4-stem + hazard ambience.
  const syncMusicAudio = (): void => {
    const ctx = audio.getContext();
    if (ctx && !music.adaptiveStems) music.attachAudio(ctx, audio.musicBus ?? undefined);
  };
  // The music dips with everything else under the greatest blows.
  audio.onHush = (depth, hold, back) => music.duck(depth, hold, back);

  let running = false;
  let everPlayed = false;
  // Late-bound, because the menu is on screen before the world has finished building.
  let applySetting: (key: keyof typeof settings) => void = () => {};
  let play: () => void = () => {};
  let showAction: () => void = () => {};
  let resume: () => void = () => {};
  let leave: () => void = () => {};
  let setYard: () => void = () => {};
  let resetYard: () => void = () => {};
  let spin: (by: number) => void = () => {};
  let previewAbility: (slot: AbilitySlot | number) => void = () => {};
  const ui = document.getElementById('ui')!;
  const dopamineAudio = new DopamineAudio(() => audio.getContext(), () => settings.volume * settings.effects);
  const campaignStore = new CampaignStore(keeper, remembered?.uid ?? null);
  const combo = new ComboTracker();
  const lootDrops = new LootDropVisuals();
  let campaignKills = 0;
  let campaignDetonations = 0;
  let campaignStaggers = 0;
  let campaignOathsteps = 0;
  let campaignSealsBroken = 0;
  let campaignCachesFound = 0;
  let campaignPhoenixUsed = false;
  let bossKillSlowMo = 0;
  let campaignVictoryHold = 0;
  const wpProj = new THREE.Vector3();
  let launchCampaignChapter: (chapterId: string, difficulty: CampaignDifficulty, bossRush?: boolean) => void = () => {};
  const hud = new Hud(ui, settings);
  const hudRoot = ui.querySelector<HTMLElement>(':scope > .hud')!;
  const raidHud = new RaidHud(hudRoot);
  const raidTopEl = raidHud.el.querySelector<HTMLElement>('.raid-top');
  const boonDraft = new BoonDraftView(ui);
  let openItemStore: () => void = () => {};
  let openChampionSwap: () => void = () => {};
  let canOpenStoreNow: () => boolean = () => false;
  let buyStoreItem: (item: ItemId) => void = () => {};
  let quickSwapChampion: (nextHero: HeroId, nextBody: Body) => void = () => {};
  const relockAfterOverlay = (): void => {
    if (running && !debug && !input.usingDragFallback && !touch.isActive) input.lock();
  };
  const itemStoreUi = new ItemStoreUi(ui, {
    onBuy: (item) => buyStoreItem(item),
    onClose: () => relockAfterOverlay(),
  });
  const championOverlay = new ChampionOverlay(ui, builds, {
    onSwap: (nextHero, nextBody) => {
      quickSwapChampion(nextHero, nextBody);
      relockAfterOverlay();
    },
    onClose: () => relockAfterOverlay(),
  });
  const inGameOverlayOpen = (): boolean => boonDraft.isOpen || itemStoreUi.isOpen || championOverlay.isOpen;
  let mountFov = 0;
  const campaignHud = new CampaignHudOverlay(ui);
  const chestModal = new ReliquaryChestModal(ui, campaignStore, {
    onSound: (kind, rarity) => {
      audio.start();
      if (kind === 'chest-shake') audio.uiSound('queue');
      else if (kind === 'chest-open') {
        dopamineAudio.playChestOpen(rarity ?? 'rare');
        audio.uiSound(rarity === 'mythic' || rarity === 'legendary' ? 'unlock' : 'equip');
      } else if (kind === 'equip') {
        audio.uiSound('equip');
      } else if (kind === 'salvage') {
        audio.uiSound('tab');
      }
    },
    onClosed: () => menu.refreshPage(),
  });
  // The player's heart under the red beat at low health, its second knock behind the first, both on the beat (cues.ts).
  hud.onHeartbeat = (depth, period) => {
    if (!settings.heartbeat) return;
    const gain = 0.55 + depth * 0.45;
    audio.play('heart.lub', null, { gain, delay: FIRST_BEAT * period });
    audio.play('heart.dub', null, { gain: gain * 0.8, delay: SECOND_BEAT * period });
  };
  hud.onCue = (kind) => audio.uiSound(kind === 'ult-ready' ? 'ability-ready' : kind);
  // The guided first match's list sits over the display and under the menu.
  const guideCard = new GuideCard(ui);
  // So does a hero trial's.
  const trialCard = new TrialCard(ui);
  // The opening of a match against bots: the sweep over the map, both teams, and the dive into the eye.
  const intro = new MatchIntro(ui);
  let champSelect: ChampSelectLobby;
  const menu = new Menu(ui, settings, {
    onPlay: () => {
      // Pre-match Paladins Champion Select lobby when entering a fresh Bot Arena match from the Play hub.
      if (
        !underWay() &&
        settings.mode === 'skirmish' &&
        !settings.ranked &&
        !settings.gauntletOn &&
        !isRaidGame(settings.game) &&
        !champSelect.isOpen
      ) {
        menu.close();
        champSelect.open(`${whereText(settings.game, settings.map)} · ${levelName(settings.difficulty)} Bots`);
        return;
      }
      play();
    },
    onOpenStore: () => {
      if (!underWay()) return;
      resume();
      openItemStore();
    },
    onOpenSwap: () => {
      if (!underWay()) return;
      resume();
      openChampionSwap();
    },
    onGuide: (what) => guided.asked(what),
    onTrial: (what, id) => trials.asked(what, id),
    onResume: () => resume(),
    onLeave: () => leave(),
    onSpin: (by) => spin(by),
    onPreviewAbility: (slot) => previewAbility(slot),
    onSettings: (_s, key) => {
      applySetting(key);
      saveSettings(settings);
      account?.settingsChanged(key);
      if (key === 'volume') showSound();
      // A new card is shown to the room at once.
      if (key === 'card' && online) tellTitle(online);
      if (key === 'difficulty' || key === 'matchBots') {
        showAction();
        setYard();
        // In a room of friends, the player's own, the bot settings are the room's.
        if (online && !online.spent && online.setsLevel && menu.room === online.room) online.askLevel(settings.difficulty);
      }
    },
    onSoundTest: () => {
      audio.start();
      audio.test();
    },
    onChoice: () => {
      saveSettings(settings);
      showAction();
    },
    onTitle: () => {
      if (online) tellTitle(online);
    },
    onNext: (game, map) => {
      if (online && !online.spent && online.lost === null) online.askNext(game, map);
    },
    onUi: (what) => {
      // A press is a click, so sound and music may start from it. Pointing at something is not.
      if (what !== 'hover') {
        audio.start();
        music.start();
      }
      if (what === 'rank') audio.play('oath.lit', null, { great: true });
    },
    onUiSound: (kind) => {
      if (kind !== 'hover') {
        audio.start();
        music.start();
      }
      audio.uiSound(kind);
    },
    onAccount: (what) => void (what === 'in' ? account?.signIn() : what === 'out' ? account?.signOut() : account?.prepare()),
    onOpenForge: (subTab) => {
      if (subTab) setForgeSubTab(subTab);
      menu.go('forge');
    },
    onRenderPage: (page, container) => {
      if (page === 'campaign') {
        renderWarMapPage(container, campaignStore, {
          onLaunchChapter: (chId, diff, bossRush) => launchCampaignChapter(chId, diff, bossRush),
          onOpenChests: () => chestModal.show(),
          onOpenForge: () => menu.go('forge'),
          onMilestoneClaimed: () => {
            audio.start();
            dopamineAudio.playLevelUp();
            audio.uiSound('unlock');
          },
          onWarSound: (kind) => {
            audio.start();
            if (kind === 'claim') dopamineAudio.playCacheFound();
            else if (kind === 'rush') audio.uiSound('queue');
            else audio.uiSound('tab');
          },
          hero: {
            get id() { return settings.hero; },
            get body() { return settings.body; },
            onCycle: (step) => {
              const idx = HERO_IDS.indexOf(settings.hero);
              const nextHero = HERO_IDS[(idx + step + HERO_IDS.length) % HERO_IDS.length]!;
              settings.hero = nextHero;
              settings.body = HERO_DEFAULT_BODY[nextHero];
              saveSettings(settings);
              showAction();
              audio.start();
              audio.uiSound('hero-select');
            },
            onCustomize: () => menu.go('heroes'),
          },
        });
      } else if (page === 'forge') {
        renderForgePage(container, campaignStore, {
          onOpenChests: () => chestModal.show(),
          onBossRush: (chapterId) => {
            const diff = campaignStore.get().lastDifficulty;
            campaignStore.selectChapter(chapterId, diff);
            launchCampaignChapter(chapterId, diff, true);
          },
          onForgeSound: (kind) => {
            audio.start();
            if (kind === 'masterwork') {
              dopamineAudio.playMasterworkForge();
            } else if (kind === 'ascend') {
              dopamineAudio.playAscendRelic();
            } else if (kind === 'mastery') {
              dopamineAudio.playHeroMasteryClaim();
            } else if (kind === 'temper') {
              dopamineAudio.playForgeHammer(3);
            } else if (kind === 'attune') {
              dopamineAudio.playOrderAttune();
            } else if (kind === 'inscribe') {
              dopamineAudio.playRuneInscribe();
            } else if (kind === 'talent') {
              dopamineAudio.playComboRankUp(4);
            } else if (kind === 'craft') {
              audio.uiSound('queue');
            } else {
              audio.uiSound('equip');
            }
          },
          onViewFinale: () => {
            const s = campaignStore.get();
            const lv = campaignStore.level();
            const saga = campaignStore.saga();
            const mr = campaignStore.mythicRating();
            const ownedTpls = new Set(s.inventory.map((it) => it.templateId));
            const trophiesOwned = CAMPAIGN_CHAPTERS.filter((ch) => ownedTpls.has(ch.boss.trophyRelicTemplateId)).length;
            const heroRanks = HERO_IDS.map((hid) => {
              const hm = campaignStore.heroMastery(hid);
              return { heroId: hid, rank: hm.rank, clears: hm.clears, title: hm.title };
            });
            const actStars = [1, 2, 3, 4, 5, 6].map((act) =>
              CAMPAIGN_CHAPTERS.filter((c) => c.act === act).reduce((acc, c) => acc + (s.chapters[c.id]?.bestStars ?? 0), 0),
            );
            campaignHud.showSagaFinale(
              {
                level: lv.level,
                ascensionRank: lv.ascensionRank,
                stars: saga.stars,
                sagaPercent: saga.percent,
                bossesSlain: s.bossesSlain,
                mythicRating: mr.rating,
                mythicTitle: mr.title,
                trophiesOwned,
                heroRanks,
                actStars,
              },
              () => {},
            );
          },
        });
      }
    },
  }, builds, challenges);
  champSelect = new ChampSelectLobby(ui, settings, builds, {
    onPick: () => {
      saveSettings(settings);
      showAction();
      audio.start();
      audio.uiSound('hero-select');
    },
    onLockIn: () => {
      audio.start();
      audio.uiSound('queue');
      dopamineAudio.playOrderAttune();
      play();
    },
    onBack: () => {
      menu.go('play');
    },
  });
  menu.loadStep('Loading the game', 0.12);
  // The practice yard's controls, beside the pause, and the line that says which are on while playing.
  const yardPanel = new YardPanel(menu.pauseRoom, {
    onChange: (rules) => {
      settings.yard = rules;
      saveSettings(settings);
      setYard();
    },
    onReset: () => resetYard(),
  });
  const campaignPausePanel = new CampaignPausePanel(menu.pauseRoom, () => {
    const cmp = session.config.campaign;
    if (!cmp) return;
    campaignPausePanel.hide();
    launchCampaignChapter(cmp.chapterId, cmp.difficulty, Boolean(cmp.bossRush));
  });
  const yardTag = new YardTag(ui);
  const yardDps = new YardDpsMeter(ui);
  // Signing in with Google, so that progress and settings follow the player to any computer. Without
  // Firebase set up for this copy of the game, there is no account to sign in to and the menu leaves it out.
  const config = FIREBASE_CONFIG;
  const account: Account | null = config
    ? new Account({
        signer: () => firebaseSigner(config),
        read: (uid, token) => readSave(uid, token, { project: config.projectId }),
        write: (uid, token, progress) => writeSave(uid, token, progress, { project: config.projectId }),
        builds,
        settings,
        keeper,
        onSettings: (changed) => {
          // The sound is set straight away, as the account can answer before the world (and applySetting) is ready.
          audio.setVolume(settings.volume * settings.effects);
          audio.setVoices(settings.voices);
          audio.setAnnouncer(settings.announcer);
          music.setVolume(settings.volume, settings.music);
          for (const key of changed) applySetting(key);
          menu.showSettings();
          if (changed.includes('volume')) showSound();
          showAction();
        },
        onBuilds: () => {
          menu.showBuilds();
          showAction();
        },
        onView: (view) => {
          menu.setAccount(view);
          if (view.state === 'in') campaignStore.setAccount(rememberedAccount(keeper)?.uid ?? null);
          else if (view.state === 'guest') campaignStore.setAccount(null);
        },
      })
    : null;
  menu.setAccount(account?.view ?? null);
  account?.restore();
  if (server) menu.offerOnline(params.get('room') ?? keptSeat?.room ?? '');
  // Asking the server, while the Online menu is up, whether anyone is in Quick play and what a friend's room is
  // playing, so that the menu can say. It wakes a server nobody has used for a while, ready for Play.
  const lookout = server ? new Lookout(server) : null;
  const lookAround = (): void => {
    if (!lookout) return;
    void lookout.lobby().then((look) => menu.setLobbyLook(look));
    const code = menu.room;
    if (code.length === 5 && code !== online?.room) void lookout.room(code).then((look) => menu.setRoomLook(look));
  };
  // And again every few seconds while the menu is up on it, so that what it says keeps up with the rooms.
  if (lookout) {
    setInterval(() => {
      if (!running && settings.mode === 'online' && document.visibilityState === 'visible') lookAround();
    }, LOOKOUT.freshMs + 500);
  }
  if (keptSeat) menu.setFoot(`You were in room ${keptSeat.room} a moment ago. Play takes you back to your seat.`);
  // ---------------------------------------------------------- sound check
  //
  // Browsers can hold sound back until a click or key press, and a sound device can drop out.
  // The game cannot fix a muted tab, but it can keep trying and say plainly what it sees.

  const showSound = (): void => {
    const state = audio.state;
    if (state === 'on' && settings.volume === 0) menu.setSound('Sound is on, but Volume is set to 0.', true);
    else menu.setSound(SOUND_LINES[state], state !== 'idle' && state !== 'on');
  };
  let soundWasOff = false;
  audio.onState = (state) => {
    showSound();
    if (state === 'on') syncMusicAudio();
    const off = state === 'blocked' || state === 'stuck' || state === 'none';
    if (running && state === 'blocked') hud.notice('Your browser is holding the sound back. Click or press a key to turn it on.', 8);
    else if (running && off) hud.notice('Sound is not reaching your speakers. Press Esc, then Settings, for the sound check.', 8);
    else if (running && state === 'on' && soundWasOff) hud.notice('Sound is back on.', 3);
    soundWasOff = off;
  };
  showSound();
  for (const type of ['pointerdown', 'mousedown', 'keydown'] as const) {
    window.addEventListener(type, () => {
      audio.wake();
      syncMusicAudio();
      music.start();
    }, { capture: true, passive: true });
  }

  // Let the menu paint before the heavy set-up starts.
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

  await initPhysics();
  menu.loadStep('Lighting the world', 0.3);
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const gfx = new GameRenderer(canvas, QUALITY[settings.quality]);
  gfx.setFov(settings.fov);
  gfx.setWidest(widestOf(settings.wideView));
  gfx.setReducedMotion(settings.reducedMotion);
  if (isTouchDevice) {
    gfx.setDynamicDprScale(minViewportDim < 700 ? 0.75 : 0.9);
  }
  // The look of the world updates per map in `showWorld` (Sun & Storm moods).
  const initialMood = moodFor(settings.map);
  gfx.setMood(initialMood);
  gfx.setPhaseMood('base', 0, settings.fogRelief);
  // A game controller, if one is used: it plays as the keys and mouse do, and finds its way round the menus.
  const pad = new Pad();
  const input = new Input(canvas, settings, pad);
  if (shouldUseDragLookFallback(location.search)) input.enableDragLookFallback(true);
  let toMenuRef: () => void = () => {};
  const touch = new TouchControls(
    ui,
    { invertY: settings.invertY },
    {
      onCameraToggle: () => input.onView(0),
      onPause: () => toMenuRef(),
    },
  );
  touch.setSuspended(true);
  const aimAssist = new AimAssist();
  /** The enemies the aim assist may help with, as they were drawn last frame. Kept to be filled again each frame. */
  const aimTargets: AimTarget[] = [];
  /** How far between two ticks the last frame was drawn, for where everyone stood in it. */
  let drawnAlpha = 0;
  /** The rumble owed to the controller this frame, from the shakes of the screen and the player's own hits. */
  let rumbleOwed = 0;
  pad.onUse = (inUse) => {
    // Every hint names the controller's buttons while it is in use, and the keys again once they are.
    showPadKeys(inUse ? pad.kind : null);
    hud.showKeys();
    menu.showKeys();
    document.body.classList.toggle('pad-play', inUse && running && !input.locked);
  };
  const view = new ViewModel(gfx.viewScene);
  view.setMood(initialMood);

  // The racks, stalls, cart, well and statues that stand about the Proving Yard, in practice and in a skirmish alike.
  const props = new YardProps(YARD_PROPS);
  gfx.scene.add(props.group);
  // The hero chosen in the menu, standing in the world while the menu is up.
  const stage = new Stage(gfx.scene);
  stage.show(settings.hero, settings.body, false);
  spin = (by) => stage.turn(by);
  previewAbility = (slot) => stage.flourish(slot);

  // ------------------------------------------------------------- the world
  //
  // The practice yard and a skirmish are played on the same ground, the Proving Yard. Each map built for the
  // objective or raid modes is a world of its own. A world is built the first time it is played on and kept.
  const worlds = new Map<string, WorldVisuals>();
  /** Which world a map is drawn as: its own, or the yard's. */
  const worldKey = (map: MapDef): string => (ALL_ARENA_MAPS[map.id] ? map.id : 'yard');
  /** The map a choice in the menu would be played on, so its world can be the first one built. */
  const mapOf = (mode: string, game: Game, id: string): MapDef =>
    mode !== 'practice' && isRaidGame(game)
      ? CRUCIBLE
      : mode === 'skirmish' && isObjective(game)
        ? (MATCH_MAPS[id] ?? MATCH_MAPS[FIRST_MAP]!)
        : YARD;
  let world!: WorldVisuals;
  let worldShown = '';
  let raidVisualsActive = false;
  /**
   * Lets go of a world's shadow picture. It is drawn afresh every frame, so nothing is lost, and it is the largest
   * single thing a world holds on the graphics card: about 128 MB at High. A world that is kept but not shown has no use for one.
   */
  const dropShadow = (of: WorldVisuals): void => {
    of.sun.shadow.map?.dispose();
    of.sun.shadow.map = null;
  };
  /** Sets the size of the sun's shadow picture to what the picture quality asks for. */
  const fitShadow = (): void => {
    const size = QUALITY[settings.quality].shadowMap;
    const shadow = world.sun.shadow;
    if (shadow.mapSize.x === size) return;
    shadow.mapSize.set(size, size);
    dropShadow(world);
  };
  /** The world a map is played in, built the first time it is asked for. Building takes a moment. */
  const raise = (map: MapDef): WorldVisuals => {
    const key = worldKey(map);
    let built = worlds.get(key);
    if (!built) {
      const mapMood = moodFor(key);
      built = key === 'yard'
        ? buildWorld(YARD, QUALITY[settings.quality].shadowMap, mapMood, MATCH_ONLY, underProp)
        : buildWorld(map, QUALITY[settings.quality].shadowMap, mapMood, [], undefined, siteFor(map));
      worlds.set(key, built);
    }
    return built;
  };
  /** Puts up the world a map is played in, building it if this is the first time. Returns true if the world changed. */
  const showWorld = (map: MapDef): boolean => {
    const key = worldKey(map);
    if (key === worldShown) return false;
    if (world) {
      (world as RealWorldVisuals).disposeRaidVisuals?.();
      raidVisualsActive = false;
      gfx.scene.remove(world.group);
      dropShadow(world);
    }
    const mapMood = moodFor(key);
    const next = raise(map);
    world = next;
    worldShown = key;
    audio.occlusion.reset();
    gfx.setMood(mapMood);
    gfx.setPhaseMood('base', 0, settings.fogRelief);
    view.setMood(mapMood);
    gfx.scene.add(world.group);
    props.group.visible = key === 'yard';
    fitShadow();
    world.thin?.(QUALITY[settings.quality].grass);
    // The sky lights the world, and the hands in front of the eye with it. The light of the world before is let go.
    const before = gfx.scene.environment;
    let lit = (): void => {};
    worldLit = world.dress ? new Promise((resolve) => (lit = resolve)) : Promise.resolve();
    world.dress?.(gfx.renderer, gfx.scene, (sky, strength) => {
      view.lightFromSky(sky, strength);
      if (before && before !== sky) before.dispose();
      lit();
    });
    return true;
  };
  /** Settles once the world shown has the light of its sky, which comes a moment after the world is raised. */
  let worldLit: Promise<void> = Promise.resolve();
  // The first world takes a moment to raise: the title says so before it starts.
  const firstMap = mapOf(settings.mode, settings.game, settings.map);
  menu.loadStep(`Raising ${ALL_ARENA_MAPS[firstMap.id] ? firstMap.name : 'the Proving Yard'}`, 0.42);
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
  showWorld(firstMap);
  menu.loadStep('Bringing in the heroes', 0.72);
  // A graphics card that is reset (a driver update, a laptop changing cards, too much asked of it at once) loses
  // everything made on it. The renderer sends the world up again by itself; the light from the sky and the river's
  // mirror were pictures made on the card, so they are made again, and the game carries on where it was.
  gfx.canvas.addEventListener('webglcontextrestored', () => {
    gfx.restore();
    const before = gfx.scene.environment;
    world.dress?.(gfx.renderer, gfx.scene, (sky, strength) => {
      view.lightFromSky(sky, strength);
      if (before && before !== sky) before.dispose();
    }, true);
  });

  // ------------------------------------------------- the sitting of play
  //
  // Everything below is made again each time a new sitting starts.

  let session!: Sitting;
  /** The sitting once more, while it is one played on a server. */
  let online: OnlineSession | null = null;
  /** Watches the connection of the online match being played, for the warning in the corner. */
  let linkWatch = new LinkWatch();
  let linkWatched: OnlineSession | null = null;
  /** True from pressing Play on an online match until the server has answered. */
  let joining = false;
  /** The online sitting the game is finding its way back to by itself (`comeBack`): the room's next match, or a dropped link. */
  let comingBack: OnlineSession | null = null;
  /** True if Play was pressed while the game was on its way back: it goes into play once it is there. */
  let playWhenBack = false;
  let sim!: WorldView;
  // Sounds from behind walls and cover come to the ear dull and soft, as the map of the match being played has it.
  audio.clear = (from, to) => !sim || sim.collision.lineOfSight(from, to);
  audio.solid = () => sim?.collision ?? null;
  let hero!: Unit;
  let heroState!: HeroState;
  let heroId: HeroId = settings.hero;
  /** The game as it stands, for the parts of it kept in files of their own (match/now.ts). */
  const now: Now = {
    get session() { return session; },
    get online() { return online; },
    get sim() { return sim; },
    get hero() { return hero; },
    get heroState() { return heroState; },
    get heroId() { return heroId; },
    get running() { return running; },
    get entered() { return entered; },
    get resultShown() { return resultShown; },
  };
  let sound!: SoundContext;
  let dummies: DummyVisuals | null = null;
  let actors!: Actors;
  /** Settles once the player's own arms and weapon are on, or have failed to load. */
  let armsReady: Promise<void> = Promise.resolve();
  /** Everything with a bar over its head: the dummies, and every hero but the player's own. */
  let tagged: Array<{ unit: Unit; tag: TagFrame; seat: Seat | null }> = [];
  /** Which of the player's five buttons each of their abilities sits on. */
  let slotOf = new Map<string, AbilitySlot>();
  /** How wide a circle the player's ultimate marks while they choose where it falls. */
  let targetRadius: number = PYROMANCER.cinderfall.radius;

  /** Hero bodies standing in the world. Only placed by the picture-taking tools. */
  const bodies: HeroModel[] = [];
  /** Every other hero's body, in one group, so the menu can put them out of the picture behind it. */
  const crowd = new THREE.Group();
  crowd.name = 'crowd';
  gfx.scene.add(crowd);
  // Marks drawn on the ground (the meteor's circle, a frost ring) ask the map where the ground is,
  // so they follow steps and slopes. Looks down from a little above; inside something solid counts as no ground.
  const DOWN = { x: 0, y: -1, z: 0 };
  const groundAt = (x: number, z: number, near: number): number => {
    const hit = sim.collision.raycast({ x, y: near + 2.5, z }, DOWN, 9);
    return hit && hit.distance > 0.01 ? near + 2.5 - hit.distance : near;
  };
  // The camera drawn back for the line-up at the end of a match stops short of walls.
  stage.sight = (from, dir, max) => sim.collision.raycast(from, dir, max)?.distance ?? null;
  const fx = new Effects(gfx.scene, world.flamePoints, groundAt);
  const initialProfile = QUALITY[settings.quality];
  fx.setQuality(initialProfile);
  const surfaceProbe = createMapSurfaceProbe(
    (origin, dir, maxDist) => sim.collision.raycast(origin, dir, maxDist),
    () => sim.barriers,
  );
  const decals = new Decals(fx.scene, groundAt, initialProfile.decals, surfaceProbe);
  fx.setDecals(decals);
  // Heroes' feet kick up the dust of the ground they come down on.
  dustFromFeet((at, strength, ground, landing) => fx.footDust(at, strength, ground, landing));
  splashFromFalls((at, strength) => fx.splash(at, strength));
  /** The ring and the cart of an objective mode, while one is being played. */
  let goalVisuals: ObjectiveVisuals | null = null;
  /** The healing draughts on the map's side routes, on maps that have them. */
  let draughtVisuals: DraughtVisuals | null = null;
  /** The rope lifts up to the map's high ground, on maps that have them. */
  let liftVisuals: LiftVisuals | null = null;
  /** The glowing gateways of each team's gatehouse, home ground, on maps that have them. */
  let wardVisuals: WardVisuals | null = null;
  /** The pots, crates and kegs about the map that burst when struck, only for show; and where each map's stand. */
  let breakVisuals: Breakables | null = null;
  const breakSpots = new Map<string, BreakSpot[]>();
  const BREAK_SOUND = { pot: 'break.pot', urn: 'break.pot', crate: 'break.crate', keg: 'break.keg' } as const satisfies Record<BreakKind, string>;
  /** The eye of the picture: in the hero's head, or out over their shoulder as far as the mouse wheel has it (view/shoulderView.ts). */
  const shoulderView = new ShoulderView();
  shoulderView.view = settings.view;
  shoulderView.settle();
  const shoulderImpulse: ShoulderImpulse = { back: 0, side: 0, up: 0, fov: 0 };
  /**
   * Who the effects take the player to be while the eye is out over their hero's shoulder: someone of the hero's
   * team standing where the eye is. So the hero is drawn like any other, with nothing held back or made small to
   * keep it out of the player's eyes, and what is kept clear of the eye is kept clear of where the eye really is.
   */
  const onlooker: Unit = { ...nobody(), alive: true, height: 0 };
  let lookingOn = false;
  /** Where the hero's own eyes are, wherever the eye of the picture is: what the player hears is heard from here. */
  const headNow = { x: 0, y: 0, z: 0 };
  const shockProj = new THREE.Vector3();
  const kit = new KitFx(fx, {
    muzzle: (unit, out) => {
      // From over their shoulder the player's own bolts leave the weapon their body holds, as anyone's do.
      if (unit !== hero.id || lookingOn) return actors.muzzle(unit, out);
      // Asked at the moment of the spell, so the answer is the hand or weapon its own motion names.
      view.muzzle(gfx.camera, gfx.viewCamera, out);
      return true;
    },
    me: () => (lookingOn ? onlooker : hero),
    shock: (strength, worldPos) => {
      const gate = Math.min(settings.flashes, settings.shake);
      if (gate <= 0 || strength <= 0) return;
      const dist = gfx.camera.position.distanceTo(worldPos);
      if (dist > 36) return;
      const falloff = dist <= 12 ? 1 : 1 - (dist - 12) / 24;
      shockProj.copy(worldPos).project(gfx.camera);
      const inFront = shockProj.z >= -1 && shockProj.z <= 1;
      const uvX = inFront ? THREE.MathUtils.clamp(shockProj.x * 0.5 + 0.5, 0.08, 0.92) : 0.5;
      const uvY = inFront ? THREE.MathUtils.clamp(shockProj.y * 0.5 + 0.5, 0.08, 0.92) : 0.5;
      const power = strength * falloff * falloff * gate * (inFront ? 1 : 0.55);
      gfx.shock(power, uvX, uvY);
    },
    bodyOf: (unit) => actors.bodyOf(unit),
  });
  /** The moments before the player falls, shown again from the shoulder of whoever brought them down, and the moment of the match at its end. */
  const replays = new Replays(
    {
      scene: gfx.scene,
      liveFx: fx,
      audio,
      ground: groundAt,
      flamePoints: () => world.flamePoints,
      objective: (view, dt, t) => goalVisuals?.update(view, session.me.team, dt, t),
      draughts: (w, t) => draughtVisuals?.update(w, t),
    },
    document.querySelector<HTMLElement>('#ui')!,
    () => settings.replays,
    () => firstKey(settings.keys, 'jump') || 'Space',
    // Down in a match with a team mate standing, skipping the replay of the fall goes on to watching them.
    () => (mates.some((m) => m.alive) ? 'Watch team mate' : 'Skip'),
  );
  replays.onHighlightSplash = () => audio.play('intro.versus', null);

  // ------------------------------------------------------------ settings

  const applyQuality = (quality: Quality): void => {
    const profile = QUALITY[quality];
    gfx.setQuality(profile);
    fitShadow();
    world.thin?.(profile.grass);
    fx.setQuality(profile);
    decals.setCapacity(profile.decals);
  };
  applySetting = (key) => {
    if (key === 'fov') gfx.setFov(settings.fov);
    if (key === 'wideView') gfx.setWidest(widestOf(settings.wideView));
    if (key === 'volume' || key === 'effects') audio.setVolume(settings.volume * settings.effects);
    if (key === 'voices') audio.setVoices(settings.voices);
    if (key === 'announcer') audio.setAnnouncer(settings.announcer);
    if (key === 'volume' || key === 'music') music.setVolume(settings.volume, settings.music);
    if (key === 'quality') {
      settings.autoQuality = false;
      applyQuality(settings.quality);
    }
    if (key === 'keys') {
      hud.showKeys();
      menu.showKeys();
    }
    if (key === 'crosshair' || key === 'crossColor' || key === 'crossSize') showCrosshair(settings);
    if (key === 'foeColor') {
      setFoeColor(settings.foeColor);
      actors?.repaint();
    }
    if (key === 'fogRelief') {
      const cur = gfx.getPhaseState();
      gfx.setPhaseMood(cur.phase, cur.blend, settings.fogRelief);
      lastFogRelief = settings.fogRelief;
    }
    if (key === 'reducedMotion') {
      gfx.setReducedMotion(settings.reducedMotion);
      hud.setReducedMotion(settings.reducedMotion);
    }
    if (key === 'shapeMarkers') {
      setShapeMarkers(settings.shapeMarkers);
      hud.setShapeMarkers(settings.shapeMarkers);
    }
    if (key === 'touchAimAssist') {
      touch.setAimAssistMultiplier(1);
    }
    if (key === 'invertY') {
      touch.setConfig({ invertY: settings.invertY });
    }
    if (key === 'replays' && !settings.replays) replays.stop();
    if (key === 'subtitles') subtitles.setSize(settings.subtitles);
    if (key === 'view') {
      shoulderView.view = settings.view;
      if (settings.view !== 'eye') settings.viewOut = settings.view;
    }
  };
  window.addEventListener('resize', () => gfx.resize());

  // ----------------------------------------- Raid, Phase Mood, Boon & Codex state

  let lastPhaseTarget: RendererPhaseMood = 'base';
  let phaseMoodBlend = 0;
  let lastFogRelief = settings.fogRelief;
  const pendingDetonations: RaidDetonationInput[] = [];
  let activeBoonOfferKey = '';
  let campaignDraftedBoons: BoonId[] = [];
  const codexRaidStats: { raidCoopClears: number; raidPvpveClears: number; highestBossPhase: 0 | 1 | 2 | 3 } = {
    raidCoopClears: 0,
    raidPvpveClears: 0,
    highestBossPhase: 0,
  };

  const BOSS_ATTACK_LABEL: Readonly<Record<string, string>> = {
    cleave: 'CLEAVE · STEP',
    craterSlam: 'SLAM · DODGE',
    cinderBarrage: 'VOLLEY · STRAFE',
    solarBeam: 'BEAM · COVER',
    aegisShield: 'AEGIS · DETONATE',
    cataclysmNova: 'NOVA · BREAK',
  };
  const BOSS_ATTACK_CUE: Readonly<Record<string, BossCueKind>> = {
    cleave: 'cleave',
    craterSlam: 'slam',
    cinderBarrage: 'roar',
    solarBeam: 'beam',
    aegisShield: 'roar',
    cataclysmNova: 'cataclysm',
  };

  const ORDER_BOON_SYNERGY: Readonly<Record<string, readonly string[]>> = {
    sunsworn: ['aegisWard', 'ironStep', 'radiantAegis', 'ashbreaker'],
    cinderbound: ['cinderEcho', 'stormConduit', 'pyreHaste', 'executionersVow'],
    nightfang: ['vowLeech', 'galeStride', 'oathsurge', 'executionersVow'],
    sovereign: ['sunderStrike', 'ashbreaker', 'oathsurge', 'executionersVow'],
  };
  const DRAFT_BOSS_HINT: Readonly<Record<string, string>> = {
    warlord: 'Counter-Intel: Oathstep cleave arcs & stack Stagger or Barrier.',
    kilnHerald: 'Counter-Intel: Break Solar Lance sightlines & punish aerial descent.',
    inquisitor: 'Counter-Intel: Detonation cooldown refunds shatter Choir Aegis fast.',
    forgemaster: 'Counter-Intel: Haste & Speed evade seismic anvil rings cleanly.',
    blightstalker: 'Counter-Intel: Oathstep Barriers & Leech counter Alpha Pounce.',
    revenant: 'Counter-Intel: High Burst & Stagger shatter Heartwood channel.',
    sentinel: 'Counter-Intel: Speed & Stagger break orbital rune-sweeps.',
    sovereign: 'Counter-Intel: Chain Detonations for Aegis & Stagger for 1.65× burst.',
  };
  const toBoonCards = (ids: readonly string[], activeSets?: ReadonlyArray<{ setId: RelicSetId }>): BoonCard[] =>
    ids.slice(0, 3).map((id) => {
      const def = BOONS[id as BoonId];
      let synergy: { label: string; accent: string } | undefined;
      if (activeSets) {
        for (const st of activeSets) {
          if (ORDER_BOON_SYNERGY[st.setId]?.includes(id)) {
            const setDef = RELIC_SETS[st.setId];
            const short = st.setId === 'sovereign' ? 'Sovereign' : setDef.name.split(' ')[0]!;
            synergy = { label: `${short} Synergy`, accent: setDef.accent };
            break;
          }
        }
      }
      return def
        ? { id: def.id, title: def.name, effect: def.blurb, tag: def.category, synergy }
        : { id, title: id, effect: 'Empowers your hero for this run.', synergy };
    });

  const buildRaidHudFrame = (raid: RaidSnapshot, surgeSec: number | null): RaidHudFrame => {
    const mine = session.me.team;
    const boss = raid.boss;
    const activeChapter = session.config.campaign ? chapterById(session.config.campaign.chapterId) : null;
    const bossState: RaidBossHudState = {
      name: activeChapter ? activeChapter.boss.name.toUpperCase() : 'ASHEN SOVEREIGN',
      hp: boss.hp,
      maxHp: boss.maxHp,
      shield: boss.shield,
      stagger: boss.stagger,
      staggerMax: boss.staggerMax,
      staggered: boss.staggeredTicks > 0,
      staggerRemainingSec: boss.staggeredTicks > 0 ? boss.staggeredTicks / TICK_RATE : 0,
      phase: boss.phase,
      alive: boss.alive,
      invuln: boss.invulnTicks > 0,
      castingLabel: boss.attack !== 'idle' ? (BOSS_ATTACK_LABEL[boss.attack] ?? null) : null,
    };
    return {
      variant: raid.variant,
      stage: raid.stage,
      seals: raid.seals.map((s) => ({ progress: s.progress, broken: s.completed })),
      respawnEmbers: raid.respawnEmbers,
      maxRespawnEmbers: raid.respawnEmbersMax,
      squadScore:
        raid.variant === 'pvpve'
          ? {
              ours: raid.teamScore[mine] ?? 0,
              theirs: raid.teamScore[1 - mine] ?? 0,
              bossPct: boss.maxHp > 0 ? Math.round((Math.max(0, boss.hp) / boss.maxHp) * 100) : 0,
            }
          : undefined,
      emberSurgeSec: surgeSec,
      boss: bossState,
    };
  };

  const handleRaidNews = (events: readonly RaidEvent[], raid: RaidSnapshot | null): void => {
    const activeChapter = session.config.campaign ? chapterById(session.config.campaign.chapterId) : null;
    for (const ev of events) {
      if (ev.type === 'sealCompleted') {
        campaignSealsBroken++;
        const r = combo.record('sealBroken');
        if (r.rankedUp) dopamineAudio.playComboRankUp(combo.snapshot().rank === 'OATHBOUND' ? 6 : 4);
        if (activeChapter) {
          for (const done of campaignStore.recordBounty('sealsBroken', 1)) {
            campaignHud.showLootToast(`Bounty Ready: ${done}!`, 'legendary');
            dopamineAudio.playCacheFound();
          }
        }
        const sealObj = raid?.seals.find((s) => s.id === ev.sealId);
        const totalSeals = Math.max(1, raid?.seals.length ?? 2);
        dopamineAudio.playCacheFound();
        shake(0.24);
        gfx.shock(0.32);
        burst(0xffcf5c, 0.28);
        campaignHud.showStaggerBreak(
          'Oath Seal Shattered!',
          campaignSealsBroken >= totalSeals
            ? 'All Wards Broken · Draft Your Oath Boon!'
            : `Seal ${campaignSealsBroken} of ${totalSeals} Cleansed · Press Forward`,
          0xffcf5c,
        );
        if (sealObj) {
          lootDrops.spawnBossAscensionPillar(sealObj.pos, 0xffcf5c, 0.56);
          lootDrops.spawn({ kind: 'ore', rarity: 'rare', label: '+25 Sunfire Ore', amount: 25, origin: sealObj.pos, pos: { x: sealObj.pos.x - 1.1, y: sealObj.pos.y, z: sealObj.pos.z } });
          lootDrops.spawn({ kind: 'shard', rarity: 'epic', label: '+65 Ember Shards', amount: 65, origin: sealObj.pos, pos: { x: sealObj.pos.x + 1.1, y: sealObj.pos.y, z: sealObj.pos.z } });
        }
        if (activeChapter && campaignSealsBroken === 1) {
          campaignHud.queueTransmission(activeChapter.transmissions.onSealMid);
          dopamineAudio.playStoryRadioCue();
        }
      } else if (ev.type === 'mobDefeated') {
        campaignKills++;
        const r = combo.record('kill');
        if (r.rankedUp) dopamineAudio.playComboRankUp(3);
        if (activeChapter) {
          for (const done of campaignStore.recordBounty('mobsSlain', 1)) {
            campaignHud.showLootToast(`Bounty Ready: ${done}!`, 'legendary');
            dopamineAudio.playCacheFound();
          }
        }
        const elite = ev.kind === 'ashguardBulwark' || ev.kind === 'pyreWarden';
        const rarity: RelicRarity = elite ? 'rare' : 'uncommon';
        const shards = Math.round((elite ? 28 : 14) * combo.snapshot().rewardMult);
        lootDrops.spawn({
          kind: elite ? 'ore' : 'shard',
          rarity,
          label: elite ? `+${shards} Shards & Ore` : `+${shards} Ember Shards`,
          amount: shards,
          pos: ev.pos,
        });
      } else if (ev.type === 'bossPhaseChange') {
        audio.playBossCue('phaseShift', raid?.boss.pos ?? null);
        dopamineAudio.playBossPhaseShift(ev.phase === 3 ? 3 : 2);
        combo.record('bossPhase');
        shake(0.36);
        gfx.shock(0.5);
        burst(ev.phase === 3 ? 0xff3b18 : 0xff8a2b, 0.38);
        if (raid?.boss) {
          lootDrops.spawnBossAscensionPillar(raid.boss.pos, ev.phase === 3 ? 0xff3b18 : 0xff9a34, 0.58);
        }
        campaignHud.showStaggerBreak(
          ev.phase === 3 ? 'Phase III · Ember Eclipse!' : 'Phase II · Shattered Furnace!',
          activeChapter ? activeChapter.boss.phaseTwoLine : 'The Ashen Sovereign ignites!',
          ev.phase === 3 ? 0xff4620 : 0xff9a34,
        );
        if (activeChapter && ev.phase === 2) {
          campaignHud.showImmediateTransmission(activeChapter.transmissions.onBossPhase);
        }
        if (ev.phase > codexRaidStats.highestBossPhase) {
          codexRaidStats.highestBossPhase = ev.phase;
          menu.setCodexProgress(codexRaidStats);
        }
      } else if (ev.type === 'bossAttackStart') {
        const cue = BOSS_ATTACK_CUE[ev.attack];
        if (cue) audio.playBossCue(cue, ev.pos);
      } else if (ev.type === 'bossStaggerBreak') {
        campaignStaggers++;
        audio.playStaggerBreak(raid?.boss.pos ?? null);
        dopamineAudio.playStaggerBreak();
        combo.record('staggerBreak');
        shake(0.42);
        gfx.shock(0.55);
        burst(0xffcf54, 0.45);
        campaignHud.showStaggerBreak(
          'Guard Shattered!',
          `${activeChapter ? activeChapter.boss.name : 'Ashen Sovereign'} Staggered · 1.65× Burst Window`,
          0xffcf54,
        );
      } else if (ev.type === 'stageChange' && ev.to === 'boss') {
        audio.playBossCue('roar', raid?.boss.pos ?? null);
        dopamineAudio.playBossEntranceHorn();
        shake(0.32);
        if (activeChapter) {
          campaignHud.showBossEntrance(
            activeChapter.boss.name,
            activeChapter.boss.title,
            activeChapter.boss.entranceLine,
            activeChapter.boss.accentHex,
          );
          burst(activeChapter.boss.accentHex, 0.36);
          if (raid?.boss) {
            lootDrops.spawnBossAscensionPillar(raid.boss.pos, activeChapter.boss.accentHex, 0.68);
          }
          campaignHud.showImmediateTransmission(activeChapter.transmissions.onBossSpawn);
        } else {
          campaignHud.showBossEntrance(
            'Malrik, The Ashen Sovereign',
            'Lord of the Crucible',
            'The seals fall. Kneel before the Sovereign of Ash!',
            0xff5a18,
          );
          burst(0xff5a18, 0.36);
        }
      } else if (ev.type === 'bossAegisBroken') {
        raidHud.showCue('shatterWard');
        dopamineAudio.playCacheFound();
        combo.record('detonation');
        gfx.shock(0.4);
        burst(0x7be0ff, 0.36);
        campaignHud.showStaggerBreak('Oath Aegis Shattered!', 'Detonation Break · Boss Exposed', 0x7be0ff);
      } else if (ev.type === 'bossDefeated' && raid?.boss) {
        if (activeChapter) {
          for (const done of campaignStore.recordBounty('bossesSlain', 1)) {
            campaignHud.showLootToast(`Bounty Ready: ${done}!`, 'legendary');
          }
        }
        dopamineAudio.playBossExecution();
        campaignHud.dismissBossEntrance();
        raidHud.dismissPrompt();
        if (activeChapter) {
          campaignHud.showImmediateTransmission({
            speaker: activeChapter.boss.name,
            role: activeChapter.boss.title,
            accent: `#${activeChapter.boss.accentHex.toString(16).padStart(6, '0')}`,
            text: activeChapter.boss.defeatLine,
          });
        }
        campaignHud.showStaggerBreak(
          `${activeChapter ? activeChapter.boss.name : 'Sovereign'} Vanquished!`,
          'Claiming Reliquary Hoard',
          0xffd35c,
        );
        if (!online && !manualStepping && !settings.reducedMotion) {
          bossKillSlowMo = 0.78;
        }
        shake(0.55);
        gfx.shock(0.72);
        burst(0xffd264, 0.56);
        const bp = raid.boss.pos;
        const topRarity: RelicRarity = activeChapter && activeChapter.act >= 5 ? 'mythic' : 'legendary';
        // Towering Golden Ascension Pillar + Multi-pillar Golden Boss Loot Fountain climax!
        lootDrops.spawnBossAscensionPillar(bp, activeChapter ? activeChapter.boss.accentHex : 0xffcf5c);
        lootDrops.spawn({
          kind: 'chest',
          rarity: topRarity,
          label: `${activeChapter ? activeChapter.boss.name : 'Sovereign'} Reliquary!`,
          amount: 140,
          origin: bp,
          pos: { x: bp.x, y: bp.y, z: bp.z + 0.4 },
        });
        lootDrops.spawn({
          kind: 'ore',
          rarity: 'epic',
          label: '+45 Sunfire Ore Cache',
          amount: 45,
          origin: bp,
          pos: { x: bp.x + 2.4, y: bp.y, z: bp.z - 1.5 },
        });
        lootDrops.spawn({
          kind: 'shard',
          rarity: 'epic',
          label: '+95 Ember Shard Hoard',
          amount: 95,
          origin: bp,
          pos: { x: bp.x - 2.4, y: bp.y, z: bp.z - 1.5 },
        });
        lootDrops.spawn({
          kind: 'shard',
          rarity: 'rare',
          label: '+60 Sovereign Embers',
          amount: 60,
          origin: bp,
          pos: { x: bp.x, y: bp.y, z: bp.z + 2.6 },
        });
      } else if (ev.type === 'raidEnded' && ev.outcome === 'victory') {
        if (activeChapter) campaignHud.queueTransmission(activeChapter.transmissions.onVictory, true);
        if (raid?.variant === 'pvpve') codexRaidStats.raidPvpveClears++;
        else codexRaidStats.raidCoopClears++;
        menu.setCodexProgress(codexRaidStats);
      }
    }
  };

  // ------------------------------------------------------------ the frame

  let debugCmd: Partial<InputCmd> = {};
  /** The play-test robot holds the scoreboard up with this, having no Tab key to hold. */
  let debugBoard = false;
  /** A camera set by the picture-taking tools: where the eye is, what it looks at, and its upright field of view. */
  let debugEye: { at: [number, number, number]; look: [number, number, number]; fov: number } | null = null;
  const pending: SimEvent[] = [];
  let acc = 0;
  let last = performance.now();
  let time = 0;

  // Camera feel.
  /** The player's own stride and landings in the eye, by the weight of their tread: see feel/gait.ts. */
  const gait = new Gait();
  let stepOffset = 0;
  let lastFeetY = 0;
  let smoothStep = false;
  let fovKick = 0;
  /** The waits on Q and F as last seen, in seconds, and whose they were: a wait wiped at a stroke is told from one run out. */
  const waited = { q: 0, f: 0 };
  let waitedOf = -1;
  /** A longer or wider lens for the picture-taking tools, in degrees. */
  let lens = 0;
  let focus = 0;
  let trauma = 0;
  /** 0 standing, 1 lying where the hero fell. */
  let slump = 0;
  /** 0 above ground, 1 sunk into it: the necromancer's Barrow Sleep. */
  let sunk = 0;
  /** 0 at the eye, 1 stood back in front of the hero to watch them emote; and where round them it stands. */
  let standBack = 0;
  let orbitYaw = 0, orbitPitch = 0;
  /** True if one of the player's chosen forms runs on the meter under the crosshair. */
  let onAClock = false;
  /** The forms on the two mouse buttons, for what the hands carry. */
  let primaryForm = '', altForm = '';
  /** A Starfall Ride the player is on: where it left the ground, where it comes down, and when in ticks. */
  let ride: { from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number }; start: number; ticks: number } | null = null;
  const rideAt = new THREE.Vector3();

  // Frame-rate watch.
  let fpsFrames = 0;
  let fpsTime = 0;
  const autoQuality = new AutoQuality();
  /**
   * How smoothly the match under way runs, for the note sent as it ends (notes/notes.ts): frames and seconds of play
   * counted, the seconds that drew under 30 frames, and the picture quality it started at. The practice yard and
   * time spent in the menu are not counted.
   */
  const ran = { frames: 0, seconds: 0, slow: 0, quality: '', chosen: false };
  const ranFrom = (): void => {
    Object.assign(ran, { frames: 0, seconds: 0, slow: 0, quality: '', chosen: false });
  };

  const viewState: ViewState = { speed: 0, grounded: true, velY: 0, lookDx: 0, lookDy: 0, charging: false, charge: 0, targeting: false, ult: 0, guard: false };
  const hudFrame: HudFrame = {
    hp: 1,
    maxHp: 1,
    shield: 0,
    cooldown: { alt: 0, q: 0, f: 0 },
    cooldownMax: { alt: 1, q: 1, f: 1 },
    chargesMax: { alt: 1, q: 1, f: 1 },
    charges: { alt: 1, q: 1, f: 1 },
    recharge: { alt: 0, q: 0, f: 0 },
    charging: false,
    charge: 0,
    targeting: false,
    ult: 0,
    stance: '',
    gauge: 0,
  };

  const shake = (amount: number): void => {
    trauma = Math.min(1, trauma + amount * settings.shake);
    // The controller shakes with the screen, whatever the screen's own setting: it has one of its own.
    rumbleOwed += amount;
  };
  /** The weight of the player's own blows, defeats and ultimate: see feel/feel.ts. */
  /** A sudden flash at the edges of sight, as strong as the player wants flashes. Tints that tell a state go to gfx.flash itself. */
  const burst = (color: THREE.ColorRepresentation, amount: number): void => {
    if (settings.flashes > 0) gfx.flash(color, amount * settings.flashes);
  };
  /** The player's own blows at arm's length, told when they land on screen: see feel/contact.ts. */
  const contact = new Contact();
  const feel = new Feel({
    shake,
    flash: burst,
    hitstop: (seconds) => {
      actors?.stopOwn(seconds);
      hud.fired();
    },
    shock: (strength) => {
      const scale = Math.min(settings.flashes, settings.shake);
      if (scale > 0) gfx.shock(strength * scale);
    },
  });
  // A bear's weight lands when its head comes up into the picture, not when the button is pressed.
  view.onBeast = (form) => feel.beastUp(form);
  const impactHud = new ImpactHud(document.querySelector<HTMLElement>('#ui .hud')!);
  // Each hero's oath (oath/): a meter that fills as they play well and sets them alight at the top. The player's
  // own rings their portrait beside their health; whoever's burns is wreathed in flame in the world.
  const oaths = new Oaths();
  const medal = new OathMedal(document.querySelector<HTMLElement>('#ui .hud')!);
  const oathFlames = new OathFlames(fx);
  /** Buttons pressed before they were ready, told by a shake of their picture: see hud/cues.ts. */
  const denials = new Denials();
  const DENY_BITS: ReadonlyArray<[number, DenySlot]> = [[BTN.ALT, 'alt'], [BTN.Q, 'q'], [BTN.F, 'f'], [BTN.ULT, 'ult']];
  input.onPress = (bit) => {
    if (!running || !hero) return;
    // Any button skips the opening of a match.
    if (intro.active) {
      intro.skip();
      return;
    }
    // Jump skips a replay, once it has been on long enough not to be skipped by a jump already under way.
    if ((bit & BTN.JUMP) !== 0 && replays.showing && replays.theatre.shownFor > 0.3) {
      replays.skip();
      return;
    }
    // Down and watching a team mate: the main attack goes on to the next, the second ability back, and jump to
    // the player's own view; from there, jump goes out to a team mate again.
    if (!hero.alive && (watched !== null || watch.ownByChoice)) {
      if ((bit & BTN.FIRE) !== 0 && watched !== null) watch.step(1);
      else if ((bit & BTN.ALT) !== 0 && watched !== null) watch.step(-1);
      else if ((bit & BTN.JUMP) !== 0) watch.toggle();
      return;
    }
    for (const [b, slot] of DENY_BITS) {
      if (!(bit & b)) continue;
      // Online the server answers a press later than the rules here do, so it is given longer.
      denials.press(slot, { alive: hero.alive, cooldown: hudFrame.cooldown, chargesMax: hudFrame.chargesMax, charges: hudFrame.charges, ult: heroState.ult, stance: heroState.stance, timed: !!hudFrame.timed, targeting: heroState.targeting }, online ? 0.3 : undefined);
    }
  };
  // ------------------------------------------------------------------------------------------------ team calls
  //
  // The call wheel (hold C) and pings (middle mouse or G) speak to the player's own team only: shown in the calls
  // list, marked over the caller's head or on the spot pointed at, and said in the caller's voice (calls/team.ts,
  // calls/view.ts). Online the server passes them on to the rest of the team; here the bots make calls of their own.
  const callsView = new CallsView(document.querySelector<HTMLElement>('#ui .hud')!);
  // ------------------------------------------------------------------------------------------------------- chat
  //
  // In an online room of friends, the chat key (Enter) opens a box to type a line to the player's team, or to
  // everyone in the room (chat/view.ts). The server passes each line on, to the player too, and only then is it
  // shown. Quick play, shared with strangers, has none.
  const chatView = new ChatView(document.querySelector<HTMLElement>('#ui .hud')!);
  chatView.setShown(false);
  input.onChat = () => {
    if (!running || !online?.chat || online.spent || intro.active) return;
    input.typing = true;
    input.letGo();
    chatView.open();
  };
  chatView.onShut = () => (input.typing = false);
  chatView.onSend = (text, all) => online?.say(text, all);
  // What heroes say, written as they say it.
  const subtitles = new Subtitles(document.querySelector<HTMLElement>('#ui .hud')!, settings.subtitles);
  audio.onSaid = (line) => subtitles.add(line);
  // ------------------------------------------------------------------------------------------ watching while down
  //
  // Once the player's hero has fallen and the replay of it is over, the camera rides over the shoulder of a team
  // mate until the hero is back (watch/watch.ts); the main attack and the second ability change whom, and jump
  // goes back to the player's own view.
  const watch = new Watch();
  const watchCam = new Shoulder();
  const watchTag = new WatchTag(document.querySelector<HTMLElement>('#ui .hud')!);
  /** The player's team mates as the watching sees them, kept from frame to frame. */
  const mates: Mate[] = [];
  /** The unit watched this frame, or null while the camera is the player's own. */
  let watched: number | null = null;
  audio.onAnnounced = (text, duration) => subtitles.announce(text, duration);
  // The match announcer (audio/announcer.ts), on the game's own clock, and what it watches of the match under way.
  const announcer = new Announcer((line) => audio.announce(line));
  let announcedAt = 0;
  let matchWatch = new MatchWatch();
  /** True while the sitting is a match the announcer calls: not the practice yard, nor free play online. */
  const announced = (): boolean => session.mode !== 'practice' && !online?.freePlay;
  /** The announcer says a line, in a match. */
  const say = (line: AnnouncerLine | null): void => {
    if (line && announced()) announcer.ask(line, announcedAt);
  };
  /** The team's calls as a match plays them: the player's own from the wheel and pings, and their team mates' (calls/play.ts). */
  const calls = new TeamCalls(now, { view: callsView, hud, audio, camera: gfx.camera, gesture: (unit, call) => actors?.gesture(unit, call) });
  input.canWheel = calls.callable;
  input.onWheel = calls.wheel;
  input.onPing = calls.ping;
  /** Whose end of the map a place is at, as the player sees it. */
  const placeSide = (place: Place): 'friend' | 'foe' | 'none' => (place.team === undefined ? 'none' : place.team === session.me.team ? 'friend' : 'foe');
  // ------------------------------------------------------------------------------------------------ emotes
  //
  // The emote wheel (hold B) plays an emote on the player's own hero, and the eye stands back in front of them to
  // watch until they move or act (emotes/, render/emoteMoves.ts). Everyone else sees it on the hero's body: online,
  // the server passes it on.
  const emoteWheel = new EmoteWheel(document.querySelector<HTMLElement>('#ui .hud')!);
  /** Keeps the player's own emotes within what the server allows, so none is seen here that nobody else sees. */
  let emoteLimiter = new EmoteLimiter();
  /** True while the hero can emote: playing, standing up, in their own shape. */
  const canEmote = (): boolean =>
    running && !resultShown && hero.alive && !replays.showing && !ride && heroState.stance !== 'cat' && heroState.stance !== 'bear' && heroState.stance !== 'barrow';
  const makeEmote = (id: EmoteId): void => {
    if (!canEmote()) return;
    if (!hero.grounded || Math.hypot(hero.vel.x, hero.vel.z) > 0.6) {
      hud.notice('Stand still to emote.', 1.6);
      return;
    }
    if (!emoteLimiter.allow(performance.now() / 1000) || !actors.emote(hero.id, id)) return;
    // The eye stands in front of the hero, a little to one side, looking back at them.
    input.orbit = { yaw: input.yaw + Math.PI + EMOTE_VIEW.aside, pitch: EMOTE_VIEW.above };
    if (online) online.net.emote(id);
  };
  input.canEmote = canEmote;
  input.onEmoteWheel = (open, at) => {
    if (!open) {
      emoteWheel.open(null);
      const id = at ? emotePick(at.x, at.y) : null;
      if (id) makeEmote(id);
      return;
    }
    emoteWheel.open({ hero: session.me.hero, body: session.me.body });
  };
  // ------------------------------------------------------------------------------------------------ the view
  //
  // The mouse wheel takes the eye out of the hero's head to over their shoulder, a view for each step of it, and
  // back in; the view key, or a press of a controller's right stick, goes straight from one to the other
  // (view/shoulderView.ts). The view is kept with the settings, and is on the Settings page too.
  const setView = (next: View): void => {
    if (next === settings.view) return;
    settings.view = next;
    applySetting('view');
    saveSettings(settings);
    menu.showSettings();
    hud.notice(VIEW_NAMES[next], 1.4);
  };
  /** What the crosshair rested on at the last tick with the eye out, and whether it is known; and where a shot of the hero's stops short of it. */
  const crossRest = { x: 0, y: 0, z: 0 };
  let crossRested = false;
  const stopAt = new THREE.Vector3();
  const stopMark = new StopMark(document.querySelector<HTMLElement>('#ui .hud')!);
  input.onView = (by) => {
    // Not while the camera is somewhere else, or on a ride that is drawn one way from inside and another from outside.
    if (!running || resultShown || ride || replays.showing || intro.active || watched !== null || input.orbit) return;
    setView(by === 0 ? (settings.view === 'eye' ? settings.viewOut : 'eye') : viewStep(settings.view, by));
  };
  const standBackAt = new THREE.Vector3();
  const standBackTurn = new THREE.Quaternion();
  const standBackEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  /**
   * Stands the eye back from the hero whose feet are at (x, y, z), `standBack` of the way from where it is now:
   * round them as far as the player has turned it, nearer where a wall would come between.
   */
  const placeStoodBack = (x: number, y: number, z: number): void => {
    const share = standBack * standBack * (3 - 2 * standBack);
    const centre = { x, y: y + EMOTE_VIEW.aim, z };
    const flat = Math.cos(orbitPitch);
    // From the hero toward the eye, which looks back the way of `orbitYaw`.
    const dir = { x: Math.sin(orbitYaw) * flat, y: Math.sin(orbitPitch), z: Math.cos(orbitYaw) * flat };
    let far: number = EMOTE_VIEW.distance;
    const wall = sim.collision.raycast(centre, dir, far + 0.3);
    if (wall) far = Math.max(0.9, wall.distance - 0.3);
    standBackAt.set(centre.x + dir.x * far, centre.y + dir.y * far, centre.z + dir.z * far);
    standBackEuler.set(-orbitPitch, orbitYaw, 0);
    standBackTurn.setFromEuler(standBackEuler);
    gfx.camera.position.lerp(standBackAt, share);
    gfx.camera.quaternion.slerp(standBackTurn, share);
    gfx.camera.updateMatrixWorld();
  };

  /** The events in which the unit named is the one doing something, rather than having it done to them. */
  const DOINGS: ReadonlySet<SimEvent['type']> = new Set<SimEvent['type']>([
    'fire', 'cast', 'burst', 'melee', 'ray', 'catch', 'arc', 'channelStart', 'channelEnd', 'stance', 'noTarget', 'teleport',
    'chargeStart', 'beam', 'frostRing', 'ultTargetStart', 'ultTargetCancel', 'meteorCall', 'strikeCall',
  ]);
  /** What the player's own walls of light and dome kept off, told under the crosshair when each is done. */
  const bulwark = new Bulwark();
  /** How many times the player's own Thunderhead struck, told under the crosshair when it is done. */
  const storms = new StormTally();
  /** What the player's own alternate ultimates did, told under the crosshair when each is done. */
  const ults = new UltTally();
  /** The player's ultimate meter as it stood last frame, and whose it was, to see the moment it is spent. */
  let lastUlt = 0;
  let lastUltOf = -1;

  /** What forms the menu's choice may carry: free play online lets anything be tried, as the practice yard does. */
  const formsMode = (): Mode => (menu.triesAnything ? 'practice' : settings.mode);
  /** What the menu says to play. */
  const chosen = (): SessionConfig => {
    const nextFromBooks = books.nextMatch();
    const gauntletBoons = books.gauntletChosen() ? keptGauntlet(settings).run?.boons : undefined;
    return {
      mode: settings.mode,
      // Free play is only ever played online. A duel is played against bots too.
      game: settings.mode !== 'online' && settings.game === 'freeplay' ? 'skirmish' : settings.game,
      duelSize: settings.duelSize,
      map: isRaidGame(settings.game) ? DEFAULT_RAID_MAP : settings.map,
      hero: settings.hero,
      body: settings.body,
      difficulty: settings.difficulty,
      build: builds.buildFor(settings.hero, formsMode()),
      name: settings.name,
      room: menu.room,
      team: menu.team,
      // The ranked ladder says what is played, where, and against which bots, and so does the Gauntlet.
      ...nextFromBooks,
      ...(gauntletBoons && gauntletBoons.length > 0 ? { gauntletBoons } : {}),
    };
  };
  /** The ranked ladder, the Gauntlet's run, bots that match the player and the season's track (match/books.ts). */
  const books = new Books(settings, {
    get session() {
      return session;
    },
    get resultShown() {
      return resultShown;
    },
    changed: (key) => account?.settingsChanged(key),
    showSettings: () => menu.showSettings(),
  });
  /** Online, in a room: true if the menu asks for another room, by its code or by what it plays. */
  const otherRoom = (room: OnlineSession): boolean => {
    if (menu.room.length === 5) return menu.room !== room.room;
    if (menu.room.length > 0) return false;
    if (settings.game !== room.game || (isObjective(settings.game) && settings.map !== room.map.id)) return true;
    // A duel of two against two is another room than one of one against one.
    if (settings.game === 'duel' && settings.duelSize !== room.perSide) return true;
    // A private room asked for with bots, or without, is another room than one the other way.
    return !menu.quick && !room.net.quick && menu.roomBots !== room.bots;
  };

  /**
   * Online, in a room: what the menu asks to change in it (another hero, version or forms, or the other team),
   * against what the player has already asked for. Null if nothing.
   */
  const changeInRoom = (room: OnlineSession): PickAsk | null => {
    const asked = room.config;
    const build = builds.buildFor(settings.hero, formsMode());
    const team = menu.team ?? asked.team ?? room.team;
    const same =
      settings.hero === asked.hero &&
      settings.body === asked.body &&
      team === (asked.team ?? room.team) &&
      ABILITY_SLOTS.every((slot) => build[slot] === (asked.build?.[slot] ?? 0));
    return same ? null : { hero: settings.hero, body: settings.body, build, team, title: builds.title(settings.hero) };
  };

  /** Online, in a room the player is still in, with the menu asking to change something there rather than go elsewhere. */
  const roomToChange = (): OnlineSession | null =>
    online && !online.spent && settings.mode === 'online' && !otherRoom(online) && changeInRoom(online) ? online : null;

  /** True if what the menu shows is not what is being played, so Play must start afresh. */
  const choiceChanged = (): boolean => {
    // In a room, another hero or team is changed to in place: no leaving, no joining again.
    if (online && !online.spent && settings.mode === 'online') return otherRoom(online) || changeInRoom(online) !== null;
    // A trial under way is what the menu shows while its hero is the one chosen, whatever forms they carry in matches.
    const trial = trials.here;
    if (trial && !session.spent && settings.mode === 'practice' && settings.hero === trial.hero) return false;
    if (session.spent || settings.mode !== session.config.mode || heroAsked()) return true;
    return settings.mode === 'skirmish' && !sameMatch();
  };
  /** What is played for, where, and how good the bots are: true if the menu shows the match under way. Only matters where there are bots. */
  const sameMatch = (): boolean => {
    // A ranked match is the one the menu shows for as long as ranked is chosen: the ladder chose it.
    if (books.rankedChosen() || session.config.ranked) return books.rankedChosen() === !!session.config.ranked;
    // So is a bout of the Gauntlet, for as long as the Gauntlet is chosen.
    if (books.gauntletChosen() || session.config.gauntlet) return books.gauntletChosen() === !!session.config.gauntlet;
    const playing = session.config.game ?? 'skirmish';
    if (settings.game !== playing) return false;
    if (isObjective(playing) && settings.map !== session.map.id) return false;
    if (playing === 'duel' && settings.duelSize !== duelSize(session.config.duelSize)) return false;
    // Bots that match the player are the bots the menu shows for as long as they are chosen, wherever they stand.
    if (books.matchedChosen() || session.config.matched !== undefined) return books.matchedChosen() === (session.config.matched !== undefined);
    return settings.difficulty === (session.config.difficulty ?? 'normal');
  };
  /** The hero, version and forms the player plays, or has asked to change to at their gate in a match against bots. */
  const playingAs = (): HeroAsk => (session instanceof Session && session.wanted) || { hero: session.config.hero, body: session.config.body, build: heroState.build };
  /** True if the menu shows another hero, version or forms than the player plays, or has asked for. A different form on any button is a different hero to play. */
  const heroAsked = (): boolean => {
    const now = playingAs();
    const build = builds.buildFor(settings.hero, formsMode());
    return settings.hero !== now.hero || settings.body !== now.body || ABILITY_SLOTS.some((slot) => build[slot] !== now.build[slot]);
  };
  /**
   * In an offline match (Bot Match or Practice Yard): true if the menu asks only for another champion, body or
   * talents — swaps cleanly in place without tearing down the map or session.
   */
  const heroToSwitch = (): boolean =>
    !online &&
    session instanceof Session &&
    (session.mode === 'skirmish' || session.mode === 'practice') &&
    settings.mode === session.mode &&
    entered &&
    !session.spent &&
    sameMatch() &&
    heroAsked();

  /** Puts a name and a health bar over every dummy and every hero but the player's own. */
  const tagEveryone = (): void => {
    hud.clearTags();
    tagged = [];
    for (const unit of sim.units) {
      if (!unit.dummy) continue;
      const friendly = unit.dummy.friendly;
      tagged.push({
        unit,
        seat: null,
        tag: friendly
          ? { id: unit.id, pos: new THREE.Vector3(), fraction: 1, show: false, tough: false, frozen: false, side: 'friend', label: FRIEND_LABELS[friendly], count: '' }
          : { id: unit.id, pos: new THREE.Vector3(), fraction: 1, show: false, tough: unit.dummy.tough, frozen: false },
      });
    }
    for (const seat of session.seats) {
      if (seat === session.me) continue;
      const side = seat.team === session.me.team ? 'friend' : 'foe';
      tagged.push({ unit: seat.unit, seat, tag: { id: seat.unit.id, pos: new THREE.Vector3(), fraction: 1, show: false, tough: false, frozen: false, name: seat.name, side } });
    }
  };

  /** The player's own hero has just been stood at its starting place: look the way it faces, from where it stands. */
  const faceSpawn = (): void => {
    input.setView(online ? heroState.spawn.yaw : hero.yaw, 0);
    stepOffset = 0;
    lastFeetY = hero.pos.y;
  };

  /** True once the player has gone into the sitting under way, and seconds of its match played: for the music. */
  let entered = false;
  let matchPlayed = 0;
  /** Decaying combat heat (0..1) and active ultimate timer (seconds) feeding dynamic match music intensity. */
  let combatHeat = 0;
  let ultActiveTimer = 0;
  /** Takes up a new sitting of play, and lets go of the one before it. */
  const enter = (next: Sitting): void => {
    ranFrom();
    if (intro.active) opening.end(false);
    entered = false;
    matchPlayed = 0;
    combatHeat = 0;
    ultActiveTimer = 0;
    guided.sittingChanges(next);
    trials.sittingChanges(next);
    if (online && online !== next) online.leave();
    (world as RealWorldVisuals)?.disposeRaidVisuals?.();
    raidVisualsActive = false;
    pendingDetonations.length = 0;
    activeBoonOfferKey = '';
    campaignDraftedBoons = [];
    boonDraft.close();
    itemStoreUi.close();
    championOverlay.close();
    champSelect.close();
    raidHud.reset();
    campaignHud.reset();
    combo.reset();
    lootDrops.clear();
    campaignKills = 0;
    campaignDetonations = 0;
    campaignStaggers = 0;
    campaignOathsteps = 0;
    campaignSealsBroken = 0;
    campaignCachesFound = 0;
    campaignPhoenixUsed = false;
    bossKillSlowMo = 0;
    campaignVictoryHold = 0;
    lastPhaseTarget = 'base';
    phaseMoodBlend = 0;
    lastFogRelief = settings.fogRelief;
    dummies?.dispose();
    dummies = null;
    actors?.dispose();
    goalVisuals?.dispose();
    goalVisuals = null;
    draughtVisuals?.dispose();
    draughtVisuals = null;
    liftVisuals?.dispose();
    liftVisuals = null;
    wardVisuals?.dispose();
    wardVisuals = null;
    breakVisuals?.dispose();
    breakVisuals = null;
    kit.reset();
    fx.reset();
    director.reset();
    audio.occlusion.reset();
    ride = null;
    hud.clearWorld();
    calls.reset();
    chatView.clear();
    subtitles.clear();
    emoteLimiter = new EmoteLimiter();
    input.orbit = null;
    standBack = 0;
    shoulderView.settle();
    denials.clear();
    blows.reset();
    pending.length = 0;
    contact.flush();
    replays.begin(next);
    closing = false;
    announcer.reset();
    matchWatch = new MatchWatch();
    oathsTold.reset();

    const config = next.config;
    session = next;
    online = next instanceof OnlineSession ? next : null;
    medal.setCounting(announced());
    if (showWorld(next.map)) fx.setFlamePoints(world.flamePoints);
    else gfx.setPhaseMood('base', 0, settings.fogRelief);
    if (!lootDrops.group.parent) gfx.scene.add(lootDrops.group);
    if (config.campaign) {
      const ch = chapterById(config.campaign.chapterId);
      const lv = campaignStore.level();
      campaignHud.setProgress(lv.level, lv.maxLevel ? lv.ascensionFraction : lv.fraction, config.campaign.power.powerScore, lv.ascensionRank);
      if (!config.campaign.bossRush) {
        campaignHud.queueTransmission(ch.transmissions.onStart, true);
      }
      // Spawn 2 discoverable Hidden Golden Oath Caches on scenic side-flanks of the realm (omitted in Boss Rush)!
      if (!config.campaign.bossRush) {
        const layout = campaignLayoutFor(next.map);
        const cacheSpots = [
          { x: layout.sealWest.x * 0.72, y: layout.sealWest.y, z: layout.sealWest.z + 7.5 },
          { x: layout.sealEast.x * 0.72, y: layout.sealEast.y, z: layout.sealEast.z - 7.5 },
        ];
        cacheSpots.forEach((spot, idx) => {
          const yGround = groundAt(spot.x, spot.z, spot.y + 1.5);
          lootDrops.spawn({
            kind: 'chest',
            rarity: idx === 0 ? 'rare' : 'epic',
            label: idx === 0 ? 'Hidden Oath Cache! +75 Shards' : 'Ancient Reliquary Cache! +110 Shards',
            amount: idx === 0 ? 75 : 110,
            pos: { x: spot.x, y: Number.isFinite(yGround) ? yGround : spot.y, z: spot.z },
          });
        });
      }
    }
    sim = session.world;
    hero = session.me.unit;
    heroState = hero.hero!;
    sound = { sim, me: hero };
    calls.sittingBegan(next);

    // The practice yard's dummies stand in it, here in the browser and in free play online alike.
    const yard = config.mode === 'practice' || online?.freePlay === true;
    if (yard) dummies = new DummyVisuals(gfx.scene, sim);
    actors = new Actors(crowd, session, false);
    if (config.campaign) {
      const topSet = config.campaign.power.activeSets.find((s) => s.fourPiece) ?? config.campaign.power.activeSets[0] ?? null;
      const weaponRune = equippedRelicMap(campaignStore.get()).weapon?.inscription;
      if (topSet) {
        const accent = RELIC_SETS[topSet.setId].accent;
        actors.setOwnRimAccent(accent, topSet.fourPiece ? 0.92 : 0.62);
        view.setRelicAccent(accent, topSet.fourPiece);
      } else if (weaponRune) {
        const accent = RELIC_INSCRIPTIONS[weaponRune].accent;
        actors.setOwnRimAccent(accent, 0.58);
        view.setRelicAccent(accent, false);
      } else {
        view.setRelicAccent(null, false);
      }
      view.setStyleTier(0);
    } else {
      view.setRelicAccent(null, false);
      view.setStyleTier(0);
    }
    actorsTeam = session.me.team;
    tagEveryone();

    world.setMatch?.(!yard);
    world.setShrine?.(1);
    if (session.objective && session.map.objective) {
      goalVisuals = new ObjectiveVisuals(session.map.objective, groundAt, world.flamePoints);
      gfx.scene.add(goalVisuals.group);
    }
    if (session.map.draughts?.length) {
      draughtVisuals = new DraughtVisuals(session.map.draughts);
      gfx.scene.add(draughtVisuals.group);
    }
    if (session.map.lifts?.length) {
      liftVisuals = new LiftVisuals(session.map.lifts);
      gfx.scene.add(liftVisuals.group);
    }
    if (session.map.wards?.length) {
      wardVisuals = new WardVisuals(session.map.wards);
      gfx.scene.add(wardVisuals.group);
    }
    // Where they stand is worked out once a map, from its solid shape: level floor by its crates, hay and stalls.
    let spots = breakSpots.get(session.map.id);
    if (!spots) {
      spots = placeBreakables(session.map, (x, z, near) => {
        const hit = sim.collision.raycast({ x, y: near + 0.5, z }, DOWN, 1.2);
        return hit && hit.distance > 0.01 ? near + 0.5 - hit.distance : null;
      }, openBy((from, dir, max) => sim.collision.raycast(from, dir, max)));
      breakSpots.set(session.map.id, spots);
    }
    breakVisuals = new Breakables(spots, {
      ray: (from, dir, max) => sim.collision.raycast(from, dir, max),
      sound: (kind, at, gain) => audio.play(BREAK_SOUND[kind], at, { gain, rate: kind === 'urn' ? 0.88 : 1 }),
      dust: (at, color, power) => fx.breakDust(at, color, power),
    });
    gfx.scene.add(breakVisuals.group);
    takeHero();
    hud.setMode(config.mode, goalOf());
    hud.setRoomTag(online ? online.room : '');
    // In a room of friends the menu's mode and map pick what it plays next, so they start on what it plays now.
    if (online?.picksNext) {
      settings.game = online.game;
      if (isObjective(online.game)) settings.map = online.map.id;
    }
    menu.setRoom(online ? online.room : '', online ? playedFor(online) : '', online?.freePlay ?? false);
    nextTold = online ? placeKey(online.next) : '';
    menu.setNext(online ? roomPlace(online) : null);
    levelTold = online ? levelKey(online.roomLevel) : '';
    menu.setRoomLevel(online?.setsLevel ? online.roomLevel!.level : null);
    chatView.setShown(online?.chat ?? false);
    showTeams();
    menu.summary(null);
    hud.setFallen(null);
    // Someone who walks into a room between matches is not shown the result of one they were not in.
    resultShown = online !== null && online.over;
    playedOnline = 0;
    lostShown = false;

    input.setView(hero.yaw, 0);
    acc = 0;
    stepOffset = 0;
    lastFeetY = hero.pos.y;
    slump = 0;
    trauma = 0;
    fovKick = 0;
  };

  /**
   * Takes up the hero the player plays: what sits on each button, the arms in front of the eye and the pictures
   * on the screen. Online it is called again when the player changes hero in the room.
   */
  const takeHero = (): void => {
    heroId = heroState.heroId;
    const build = heroState.build;
    slotOf = new Map(ABILITY_SLOTS.map((slot) => [formOf(heroId, slot, build), slot]));
    onAClock = ABILITY_SLOTS.some((slot) => CLOCKED.has(formOf(heroId, slot, build)));
    primaryForm = formOf(heroId, 'primary', build);
    altForm = formOf(heroId, 'alt', build);
    const ultForm = formOf(heroId, 'ult', build);
    targetRadius = ultForm === 'emberRain' ? PYROMANCER.emberRain.radius : ultForm === 'starfallRide' ? PYROMANCER.starfallRide.radius : PYROMANCER.cinderfall.radius;
    // The names the rules use for a few things differ from the name of the button that makes them.
    slotOf.set('thunderheadTotem', 'ult');
    slotOf.set('thrall', 'q');
    armsReady = view.setHero(heroId, heroState.body, build).catch((error: unknown) => console.warn("Oathfire: the hero's arms did not load.", error));
    hud.setHero(heroId, heroState.body, build);
    medal.setHero(heroId, heroState.body);
    took = { id: heroId, body: heroState.body, build: { ...build } };
    ride = null;
    feel.reset();
    impactHud.reset();
    yardDps.reset();
    bulwark.clear();
    storms.clear();
    ults.clear();
    waitedOf = -1;
    lastUlt = heroState.ult;
    hudFrame.maxHp = hero.maxHp;
  };
  /** The team the bodies were made for, friend and foe. Online the player can move to the other team. */
  let actorsTeam = 0;

  /** Puts who is on each team of the room in the menu, for the player to pick a side. Nothing outside a room. */
  const showTeams = (): void => menu.setTeams(online && !online.spent ? { lines: online.teams(), asked: online.config.team ?? online.team, bots: online.bots } : null);

  /** What the menu's button says it will change in the room: the team, the hero, its version or its forms. */
  const changeLabel = (room: OnlineSession, ask: PickAsk): string => {
    if (ask.team !== (room.config.team ?? room.team)) return `Move to Team ${(ask.team ?? 0) + 1}`;
    return switchLabel(room.config, { hero: ask.hero as HeroId, body: ask.body ?? room.config.body });
  };
  /** What the menu's button says for a change of hero (another hero, or its other version, or other forms) in the match under way. */
  const switchLabel = (from: { hero: HeroId; body: Body }, to: { hero: HeroId; body: Body }): string => {
    if (to.hero !== from.hero) return `Switch to ${HERO_DATA[to.hero].archetype}`;
    if (to.body !== from.body) return `Switch to ${given(heroName(to.hero, to.body))}`;
    return 'Switch to these forms';
  };
  /** Who the player becomes at the gate, in words: "the Templar", "Sorcha", or null for new forms on the same hero. */
  const becomes = (from: { hero: HeroId; body: Body }, to: { hero: HeroId; body: Body }): string | null =>
    to.hero !== from.hero ? `the ${HERO_DATA[to.hero].archetype}` : to.body !== from.body ? given(heroName(to.hero, to.body)) : null;

  /** In an offline match or Practice Yard: asks for the hero the menu shows, swapping immediately in spawn or queuing for respawn. */
  const switchHero = (): void => {
    const was = playingAs();
    const ask: HeroAsk = { hero: settings.hero, body: settings.body, build: builds.buildFor(settings.hero, formsMode()) };
    const how = (session as Session).pick(ask);
    if (how === 'now') heroSwapped();
    else if (how === 'waiting') {
      const who = becomes(was, ask);
      const text = who ? `You become ${who} at your gate, or when you next come back from a defeat.` : 'Your new forms come at your gate, or when you next come back from a defeat.';
      hud.notice(text, 7);
      menu.setFoot(text);
    }
  };
  canOpenStoreNow = (): boolean => {
    if (session instanceof Session) return session.canOpenStore();
    if (online && !online.spent) {
      if (online.freePlay) return true;
      const ward = hero.alive ? wardAt(session.map.wards, hero.pos) : null;
      return ward?.team === hero.team;
    }
    return false;
  };
  buyStoreItem = (item: ItemId): void => {
    let ok = false;
    if (session instanceof Session) {
      ok = session.buyItem(item).ok;
    } else if (online && !online.spent) {
      online.buyItem(item);
      ok = true;
    }
    if (ok) {
      audio.start();
      audio.uiSound('equip');
      dopamineAudio.playOrderAttune();
      hud.notice(`Equipped ${ITEMS[item].name}`, 2.2);
      itemStoreUi.sync({ credits: hero.credits ?? 0, items: hero.items, inSpawn: canOpenStoreNow() });
    } else {
      audio.uiSound('cooldown-denied');
    }
  };
  openItemStore = (): void => {
    if (!running || intro.active || resultShown) return;
    if (championOverlay.isOpen) championOverlay.close();
    if (itemStoreUi.isOpen) {
      itemStoreUi.close();
      return;
    }
    itemStoreUi.open({ credits: hero.credits ?? 0, items: hero.items, inSpawn: canOpenStoreNow() });
    if (document.pointerLockElement) document.exitPointerLock();
    audio.uiSound('tab');
  };
  openChampionSwap = (): void => {
    if (!running || intro.active || resultShown) return;
    if (itemStoreUi.isOpen) itemStoreUi.close();
    if (championOverlay.isOpen) {
      championOverlay.close();
      return;
    }
    championOverlay.open(heroState.heroId, heroState.body, session.mode, canOpenStoreNow());
    if (document.pointerLockElement) document.exitPointerLock();
    audio.uiSound('tab');
  };
  quickSwapChampion = (nextHero: HeroId, nextBody: Body): void => {
    settings.hero = nextHero;
    settings.body = nextBody;
    saveSettings(settings);
    audio.start();
    audio.uiSound('hero-select');
    dopamineAudio.playOrderAttune();
    if (online && !online.spent) {
      pickInRoom(online);
    } else if (session instanceof Session) {
      switchHero();
    }
    showAction();
  };
  /** The player's hero was changed in a match against bots: the screen is set up for the new one, at the gate. */
  const heroSwapped = (): void => {
    hero = session.me.unit;
    heroState = hero.hero!;
    sound.me = hero;
    takeHero();
    faceSpawn();
    actors.sync();
    hud.notice(`You are ${heroName(heroState.heroId, heroState.body)} now.`, 3);
    guided.heroChanged();
  };

  /**
   * Asks the server for what the menu shows, in the room being played in: another hero, version or forms, or the
   * other team. The match goes on meanwhile; the change is made at the player's gate.
   */
  const pickInRoom = (room: OnlineSession): void => {
    const ask = changeInRoom(room);
    if (!ask) return;
    room.config = { ...room.config, hero: ask.hero as HeroId, body: ask.body ?? room.config.body, build: ask.build ?? null, team: ask.team };
    room.titleSent = ask.title ?? -1;
    menu.clearTeamPick();
    showTeams();
    showAction();
    void (async () => {
      // A signed-in player's forms are checked against their save, so what they have just earned is saved first.
      await account?.flush();
      const token = (await account?.matchToken()) ?? null;
      room.pick({ ...ask, ...(token ? { token } : {}) });
    })();
  };

  /**
   * Online, in a room: shows everyone there the title worn as the hero the player plays (or has asked to change to),
   * once it is not the one last sent. Wearing another title changes nothing else, so it is told at once.
   */
  const tellTitle = (room: OnlineSession): void => {
    const title = builds.title(room.config.hero);
    const card = cardInfo(myCard({ settings, builds }));
    if (room.spent || (title === room.titleSent && sameCard(card, room.cardSent))) return;
    room.titleSent = title;
    room.cardSent = card;
    const { hero, body, build } = room.config;
    void (async () => {
      // A signed-in player's title and card are checked against their save, so what they have just earned is saved first.
      await account?.flush();
      const token = (await account?.matchToken()) ?? null;
      room.pick({ hero, body, build: build ?? null, team: room.config.team ?? room.team, title, card, ...(token ? { token } : {}) });
    })();
  };

  /** The server's answer to a change asked for in the room: it waits for the gate, or it could not all be done. */
  const seatNote = (room: OnlineSession, note: SeatNote): void => {
    room.config = { ...room.config, team: note.waiting ? note.waiting.team : note.team };
    const w = note.waiting;
    const text =
      note.note ??
      (w === null
        ? ''
        : w.team !== note.team
          ? `You move to Team ${w.team + 1} at your gate, or when you next come back from a defeat.`
          : `You become the ${HERO_DATA[w.hero].archetype} at your gate, or when you next come back from a defeat.`);
    if (text) {
      hud.notice(text, 7);
      menu.setFoot(text);
    }
    showTeams();
    showAction();
  };

  /** The hero, version and forms the screen was last set up for, so that a change online is seen. */
  let took: { id: HeroId; body: Body; build: Record<AbilitySlot, number> } | null = null;
  /** True if the player's hero is not the one the screen was set up for: online, they changed hero in the room. */
  const heroChanged = (): boolean =>
    !took || took.id !== heroState.heroId || took.body !== heroState.body || ABILITY_SLOTS.some((slot) => took!.build[slot] !== heroState.build[slot]);

  /** How many defeats or points win the match being played, or 0 if no score is kept (Co-op Raid / Campaign). */
  const goalOf = (): number => {
    const activeGame = online ? online.game : (session.config.game ?? 'skirmish');
    if (isRaidGame(activeGame)) return 0;
    return online ? online.target : session.objective ? session.objective.target : session instanceof Session ? session.target : SKIRMISH.target;
  };

  /** What the match being played is, for the top of the scoreboard: "Ember Run on Vowbridge". */
  const matchTitle = (): string => {
    const where = session.map.name.replace(/^The /, 'the ');
    const mode = session.objective?.mode;
    const game = online ? online.game : (session.config.game ?? 'skirmish');
    if (session.config.campaign) {
      const ch = chapterById(session.config.campaign.chapterId);
      return `Ch ${ch.index}: ${ch.title} · ${ch.realmName}`;
    }
    if (isRaidGame(game)) return `${GAME_CARDS[game].name} · ${session.map.name}`;
    if (online?.game === 'duel') return `${duelName(online.perSide)} in ${where}`;
    if (!online && session.config.gauntlet) return boutTitle(session.config.gauntlet);
    if (!online && session.config.game === 'duel') return `${duelName(duelSize(session.config.duelSize))} in ${where}`;
    if (online?.freePlay) return `Free play in ${where}`;
    return mode ? `${GAME_CARDS[mode].name} on ${where}` : `Skirmish in ${where}`;
  };

  /**
   * The title worn by a seat's name on the scoreboard and in the summary: the player's own as they wear it here, and
   * online, everyone else's as the server says.
   */
  const titleOf = (seat: Seat): { title?: string } => {
    const title = titleName(seat.hero, seat === session.me ? builds.title(seat.hero) : (seat.title ?? -1));
    return title ? { title } : {};
  };

  /**
   * Each seat's line on the scoreboard, with what its hero has done. In seat order while the match is played, so
   * that lines stay put; best first once it is over.
   */
  const tallyRows = (ranked: boolean): ResultRow[] => {
    const mine = session.me.team;
    const own = cardInfo(myCard({ settings, builds }));
    const rows = session.seats.map((seat) => ({
      name: seat.name,
      hero: seat.hero,
      body: seat.body,
      role: HERO_DATA[seat.hero].role,
      friend: seat.team === mine,
      you: seat === session.me,
      ...titleOf(seat),
      // The emblem of each person's rank: the player's own, and online, everyone else's as their card says.
      card: seat === session.me ? own : (seat.card ?? null),
      down: !ranked && !seat.unit.alive,
      // While playing, a flame by every hero whose oath burns.
      ...(ranked ? {} : { burning: oaths.lit(seat.index) }),
      // While playing, a friend's ultimate charge (the player's own too); a foe's is not theirs to know.
      ...(ranked ? {} : { ult: seat.team === mine ? (seat.unit.hero?.ult ?? 0) : null }),
      defeats: seat.defeats,
      assists: seat.assists,
      falls: seat.falls,
      damage: seat.damage,
      healing: seat.healing,
      shielded: seat.shielded,
      items: seat.unit.items,
      credits: seat.unit.credits,
    }));
    return rows.sort((a, b) => Number(b.friend) - Number(a.friend) || (ranked ? b.defeats - a.defeats || b.assists - a.assists || a.falls - b.falls : 0));
  };

  /** What an online room plays now and next, and whether the player can pick what it plays next, for the menu. */
  const roomPlace = (room: OnlineSession): { picks: boolean; now: NextPlace; next: NextPlace | null } => ({
    picks: room.picksNext,
    now: { game: room.game, map: isRaidGame(room.game) ? DEFAULT_RAID_MAP : isObjective(room.game) ? room.map.id : null },
    next: room.next,
  });
  /** A next place in a few letters, to see when it changes. */
  const placeKey = (place: NextPlace | null): string => (place ? `${place.game}/${place.map ?? ''}/${place.by ?? ''}` : '');
  /** The room's next match as it was last told to the player. */
  let nextTold = '';
  /**
   * Tells the player when someone in the room picks where its next match is played, or calls a pick off, and keeps
   * the menu's line about it up to date.
   */
  const tellNext = (room: OnlineSession): void => {
    const next = room.next;
    const key = placeKey(next);
    if (key === nextTold) return;
    nextTold = key;
    menu.setNext(roomPlace(room));
    if (!next?.by) {
      if (room.picksNext) hud.notice(`The next match is played here again.`, 3);
      return;
    }
    const who = next.by === room.me.name ? 'You' : next.by;
    hud.notice(`${who} picked ${whereText(next.game, next.map ?? '')} for the next match in this room.`, 4);
  };

  /** How well a room's bots play, and who set it, in a few letters, to see when it changes. */
  const levelKey = (level: RoomLevel | null): string => (level ? `${level.level}/${level.by ?? ''}` : '');
  /** How well the room's bots play, as last told to the player. */
  let levelTold = '';
  /** Tells the player when someone in the room changes how well its bots play, and keeps the menu's choice of it up to date. */
  const tellLevel = (room: OnlineSession): void => {
    const level = room.roomLevel;
    const key = levelKey(level);
    if (key === levelTold) return;
    levelTold = key;
    menu.setRoomLevel(room.setsLevel && level ? level.level : null);
    if (!level?.by) return;
    const who = level.by === room.me.name ? 'You' : level.by;
    hud.notice(`${who} set the bots in this room to ${levelName(level.level)}.`, 4);
  };

  const playedFor = (room: OnlineSession): string => {
    if (room.game === 'duel') return `a ${duelName(room.perSide)}${room.bots ? ', with bots' : ''}`;
    if (room.freePlay) return room.bots ? 'free play, with bots' : 'free play';
    if (isRaidGame(room.game)) return `${GAME_CARDS[room.game].name} in ${room.map.name}${room.bots ? '' : ', with no bots'}`;
    const what = room.game === 'skirmish' ? 'a skirmish' : `${GAME_CARDS[room.game].name} on ${room.map.name}`;
    return room.bots ? what : `${what}, with no bots`;
  };

  /**
   * Starts a new sitting here in the browser: the practice yard, or a match against bots. The yard comes with the
   * player's controls on (practice/yard.ts), unless `plain`, as a hero's trial is played.
   */
  const begin = (config: SessionConfig, plain = false): void => {
    books.left();
    const next = new Session(config);
    books.opened(next, config);
    if (!plain) next.setYard(settings.yard, settings.difficulty);
    enter(next);
  };
  /** True if starting this would mean building a world first, which takes a moment. */
  const unbuilt = (config: SessionConfig): boolean => !worlds.has(worldKey(mapOf(config.mode, config.game ?? 'skirmish', config.map ?? FIRST_MAP)));

  /**
   * Joins a match on the server, which takes a moment. Resolves true once the player is seated.
   * If the server cannot be reached or says no, the menu says why and the sitting before stays as it was.
   */
  const join = async (config: SessionConfig): Promise<boolean> => {
    if (!server || joining) return false;
    joining = true;
    const quick = !config.room && menu.quick;
    menu.setBusy(quick ? 'Finding a match\u2026' : 'Joining\u2026');
    menu.setFoot('');
    // Back to a room this browser was just in: its key takes back the same seat, if the server still keeps it.
    const kept = config.room ? recallSeat(server) : null;
    const key = kept && kept.room === config.room ? kept.key : null;
    // A seat in the room is given up before another is asked for.
    lostShown = true;
    const was = online;
    online?.leave();
    try {
      const lag = Number(params.get('lag'));
      // A signed-in player's forms are checked against their save, so what they have just earned is saved first.
      await account?.flush();
      const token = (await account?.matchToken()) ?? null;
      const net = await NetClient.connect({
        url: server,
        name: config.name?.trim() || 'Player',
        hero: config.hero,
        body: config.body,
        build: config.build ?? null,
        room: config.room || null,
        token,
        title: builds.title(config.hero),
        card: cardInfo(myCard({ settings, builds })),
        // What a new room is played for. A friend's room plays what it plays.
        game: config.game ?? 'skirmish',
        map: config.map ?? null,
        // A private room of one's own: whether bots play the seats nobody does.
        bots: menu.roomBots,
        // A duel of one's own: one against one, or two against two.
        duelSize: config.game === 'duel' ? duelSize(config.duelSize) : null,
        // A room of one's own, or Quick play's: how well its bots play.
        level: config.difficulty ?? null,
        // Back into the room just left, on the same side.
        team: config.team ?? (was && config.room === was.room ? (was.config.team ?? was.team) : null),
        // Quick play, rather than a room of one's own. Not straight back into the room being left for something else.
        quick,
        leaving: quick && was ? was.room : null,
        key,
        simulate: debug && lag > 0 ? { latencyMs: lag, jitterMs: lag / 6 } : undefined,
        renewAfterMs: renewAfter,
      });
      const room = new OnlineSession(config, net);
      room.titleSent = builds.title(config.hero);
      room.cardSent = cardInfo(myCard({ settings, builds }));
      enter(room);
      rememberSeat(server, net.room, net.key);
      return true;
    } catch (error) {
      const gone = error instanceof Refused && error.code === 'room-not-found';
      if (gone && config.room && (was?.room === config.room || kept?.room === config.room)) {
        // The room just played in has closed, most likely because the server was updated. Play opens a new one.
        forgetSeat();
        menu.forgetRoom();
        menu.setFoot(`Room ${config.room} has closed, most likely because the game server was updated. ${menu.quick ? 'Quick play finds you another match.' : 'Play opens a new room.'}`, true);
        return false;
      }
      menu.setFoot(error instanceof Error ? error.message : 'Could not reach the match server.', true);
      return false;
    } finally {
      joining = false;
      menu.setBusy(null);
      showAction();
    }
  };

  // ------------------------------------------------------- play and pause

  /** True while there is a sitting the player has played in and can go back to: the menu over it is a pause. */
  const underWay = (): boolean => entered && !resultShown && (online ? !online.spent : !session.spent);
  /** What the pause says about the sitting under way. */
  const pauseInfo = (): PauseInfo => {
    const trial = trials.here;
    if (trial) {
      const line = trial.started ? `${showTime(trial.run.time)} so far. The clock waits while this is open.` : 'The clock starts when you move.';
      return { title: TRIALS[trial.hero].name, line, leave: 'Leave the yard' };
    }
    if (session.mode === 'practice') return { title: 'Paused', line: 'Practice yard', leave: 'Leave the yard' };
    if (session.config.campaign) {
      const ch = chapterById(session.config.campaign.chapterId);
      const diffTxt =
        session.config.campaign.difficulty === 'mythic' && (session.config.campaign.mythicKey ?? 0) > 0
          ? `Mythic +${session.config.campaign.mythicKey}`
          : session.config.campaign.difficulty.toUpperCase();
      return {
        title: ch.title,
        line: `Chapter ${ch.index} · ${ch.actTitle} · ${diffTxt} · Boss: ${ch.boss.name}. The battle waits while this is open.`,
        leave: 'Return to War Table',
      };
    }
    const team = session.me.team;
    const score = `${session.score[team]} to ${session.score[1 - team]}`;
    if (online?.freePlay) return { title: 'Menu', line: `${matchTitle()}, room ${online.room}. The room goes on while this is open.`, leave: 'Leave room' };
    if (online) return { title: 'Menu', line: `${matchTitle()}, ${score}. The match goes on while this is open.`, leave: 'Leave room', cost: 'Your team plays on without you, and the match does not count for you.' };
    const waiting = session instanceof Session ? session.wanted : null;
    const who = waiting ? becomes(session.config, waiting) : null;
    const next = waiting ? (who ? ` You become ${who} at your gate.` : ' Your new forms come at your gate.') : '';
    if (session.config.ranked) return { title: 'Paused', line: `Ranked: ${matchTitle()}, ${score}.${next}`, leave: 'Leave match', cost: 'Leaving a ranked match counts as a loss on the ladder.' };
    if (session.config.gauntlet) return { title: 'Paused', line: `${matchTitle()}, ${score}.${next}`, leave: 'Leave bout', cost: 'Leaving a bout ends your Gauntlet run.' };
    // Bots that match the player: where they stand now, as the match has moved them.
    const matched = session instanceof Session && session.matcher ? ` Bots matched to you: ${levelWords(session.matcher.level)} now.` : '';
    return { title: 'Paused', line: `${matchTitle()}, ${score}.${next}${matched}`, leave: 'Leave match', cost: 'The match ends here, and nothing from it counts.' };
  };
  /** The practice yard played here, its controls the player's to change: not a hero's trial, nor free play online. */
  const yardHere = (): Session | null =>
    !online && session instanceof Session && session.mode === 'practice' && !trials.here ? session : null;
  /** The yard's controls beside the pause while it is up over the yard, or put away. */
  const showYard = (): void => {
    const here = yardHere();
    yardPanel.show(!running && underWay() && here !== null, here?.yard ?? settings.yard, settings.difficulty);
    const cmp = session.config.campaign;
    if (!running && underWay() && cmp && here === null) {
      const rv = session.raidView();
      const broken = rv ? rv.seals.filter((s) => s.completed || s.progress >= 1).length : campaignSealsBroken;
      const total = rv ? Math.max(1, rv.seals.length) : 2;
      campaignPausePanel.show({
        chapterId: cmp.chapterId,
        difficulty: cmp.difficulty,
        mythicKey: cmp.mythicKey ?? 0,
        bossRush: Boolean(cmp.bossRush),
        elapsedSec: matchPlayed,
        kills: campaignKills,
        damageDealt: Math.round(session.me.damage),
        detonations: campaignDetonations,
        staggers: campaignStaggers,
        sealsBroken: broken,
        sealsTotal: total,
        peakComboRank: combo.snapshot().peakRank,
        phoenixUsed: campaignPhoenixUsed,
        draftedBoons: campaignDraftedBoons,
        power: cmp.power,
        save: campaignStore.get(),
      });
    } else {
      campaignPausePanel.hide();
    }
  };
  /** The yard played as the controls now are, and the bots' strength the sparring partner plays at. */
  setYard = () => {
    const here = yardHere();
    if (here?.setYard(settings.yard, settings.difficulty)) {
      actors.sync();
      tagEveryone();
    }
    showYard();
  };
  /** The yard set up afresh with the controls as they are: everyone whole and back where they start. */
  resetYard = () => {
    const here = yardHere();
    if (!here) return;
    audio.start();
    music.start();
    beginThen({ ...here.config }, go);
  };
  const setRunning = (on: boolean): void => {
    const fresh = on && !entered;
    running = on;
    if (on) input.padFresh();
    // Played with a controller, the mouse is not captured, so its pointer is hidden over the match instead.
    document.body.classList.toggle('pad-play', on && !input.locked && pad.inUse);
    if (on) everPlayed = true;
    if (on) entered = true;
    if (on) guided.playBegins();
    const gameNow = online ? online.game : (session.config.game ?? 'skirmish');
    // A match against bots opens with its sweep over the map and its teams before play begins. Raid uses direct entry.
    if (fresh && opening.wanted() && !isRaidGame(gameNow)) opening.start();
    else if (!on && intro.active) opening.end(false);
    // With the opening turned off, a skirmish or raid against bots is told as play begins instead.
    else if (fresh && online === null && session instanceof Session && session.mode === 'skirmish' && !session.objective && session.ticksPlayed === 0) skirmishBegins();
    hud.setShown(on && !intro.active);
    touch.setSuspended(!on || intro.active || inGameOverlayOpen());
    // The menu put up over a line being typed takes it away.
    if (!on) chatView.shut();
    guideCard.setShown(on && !intro.active);
    trialCard.setShown(on);
    if (on) menu.close();
    else menu.open(underWay(), underWay() ? pauseInfo() : null);
    showYard();
    showAction();
    if (on) menu.setFoot('');
  };
  showAction = () => {
    const fresh = choiceChanged();
    if (settings.mode === 'online') {
      if (!running) lookAround();
      const room = fresh ? roomToChange() : null;
      const ask = room ? changeInRoom(room) : null;
      menu.setAction(!fresh ? (entered ? 'Resume' : 'Play') : room && ask ? changeLabel(room, ask) : menu.room.length === 5 ? `Join room ${menu.room}` : menu.quick ? 'Quick play' : 'Open a private room');
    }
    else if (fresh && heroToSwitch()) menu.setAction(switchLabel(playingAs(), settings));
    else menu.setAction(!fresh ? (entered ? 'Resume' : 'Play') : !everPlayed ? 'Play' : settings.mode === 'skirmish' ? 'Start a new match' : 'Go to the practice yard');
  };
  /**
   * Into the game: the mouse is captured, and the menu goes when the browser says it has been. With a controller,
   * touch screen, or drag-look fallback active, nothing is captured and play goes on straight away.
   */
  const go = (): void => {
    if (debug || pad.inUse || touch.isActive || input.usingDragFallback) setRunning(true);
    else input.lock();
  };
  const BOSS_LOAD_TIPS: Readonly<Record<string, string>> = {
    warlord: 'Flank past Siege Warlord shields or combine Burn + Storm to shatter Stagger posture for a 1.65× burst window.',
    kilnHerald: 'Use Oathstep (F) through aerial flame sweeps and punish Kiln-Heralds during their descent recovery.',
    inquisitor: 'Save an Elemental Detonation to shatter Oath Aegis shields, then focus the exposed Choir weakpoint.',
    forgemaster: 'Fill the Stagger bar during Cataclysm Nova wind-up to interrupt the arena blast and expose the furnace core.',
    blightstalker: 'Sidestep straight-line beast lunges and punish Blightstalker Fenris while his claws recover.',
    revenant: 'Target the glowing emerald Living Heartwood between Caelum’s bark ribs and interrupt Eclipse casts.',
    sentinel: 'Break Kiln-Sentinel Vaelor’s exposed solar reactor during Crater Slam wind-up and flank its orbiting aegis.',
    sovereign: 'Duck behind Sanctum pillars during Solar Beam and chain Elemental Detonations to shatter Malrik’s Aegis.',
  };
  const BOSS_ARCHETYPE_NAMES: Readonly<Record<string, string>> = {
    warlord: 'Siege Warlord',
    kilnHerald: 'Flame Seraph',
    inquisitor: 'Choir Inquisitor',
    forgemaster: 'Slag Forgemaster',
    blightstalker: 'Alpha Wolf-Behemoth',
    revenant: 'Elder Root-Warden',
    sentinel: 'Sanctum Automaton',
    sovereign: 'Ashen Colossus',
  };
  /** What the loading screen says while the world for `config` is raised, or its room joined. */
  const loadingFor = (config: SessionConfig, step: string): LoadingInfo => {
    if (config.campaign) {
      const ch = chapterById(config.campaign.chapterId);
      const mk = config.campaign.difficulty === 'mythic' ? Math.max(0, config.campaign.mythicKey ?? 0) : 0;
      const diffLbl =
        config.campaign.difficulty === 'mythic' && mk > 0
          ? `Mythic +${mk}`
          : config.campaign.difficulty.toUpperCase();
      const diffMult = config.campaign.difficulty === 'mythic' ? 1.82 : config.campaign.difficulty === 'heroic' ? 1.38 : 1.0;
      const recPower = Math.round((85 + ch.recommendedLevel * 22) * diffMult * (1 + mk * 0.14));
      const pw = config.campaign.power;
      const ratio = pw.powerScore / Math.max(1, recPower);
      const readiness: { label: string; cls: 'dominant' | 'ready' | 'challenging' | 'perilous' } =
        ratio >= 1.15
          ? { label: 'Dominant', cls: 'dominant' }
          : ratio >= 0.9
            ? { label: 'Ready', cls: 'ready' }
            : ratio >= 0.72
              ? { label: 'Challenging', cls: 'challenging' }
              : { label: 'Perilous', cls: 'perilous' };
      const topSet = pw.activeSets.find((st) => st.fourPiece) ?? pw.activeSets[0] ?? null;
      const setDef = topSet ? RELIC_SETS[topSet.setId] : null;
      const save = campaignStore.get();
      const chRec = save.chapters[ch.id];
      const tpl = RELIC_TEMPLATE_BY_ID[ch.boss.trophyRelicTemplateId];
      const tplSpec = tpl ? RARITY_SPECS[tpl.minRarity] : null;
      const ownsTrophy = Boolean(tpl && save.inventory.some((i) => i.templateId === tpl.id));
      const fmtSec = (sec: number): string => `${Math.floor(sec / 60)}:${String(Math.round(sec) % 60).padStart(2, '0')}`;
      const bestText =
        chRec && chRec.bestTimeSec !== null
          ? `Best ${fmtSec(chRec.bestTimeSec)} ${'★'.repeat(chRec.bestStars)}`
          : 'First Expedition';
      return {
        map: ch.realmId,
        name: ch.title,
        kind: `${ch.actTitle} · Chapter ${ch.index} · ${diffLbl}${config.campaign.bossRush ? ' · Boss Rush' : ''}`,
        boss: `Boss: ${ch.boss.name} — ${ch.boss.title}`,
        quote: ch.boss.entranceLine,
        tip: BOSS_LOAD_TIPS[ch.boss.archetype],
        step: step === 'Raising the map' ? `Raising ${ch.realmName}` : step,
        briefing: {
          archetype: ch.boss.archetype,
          archetypeLabel: BOSS_ARCHETYPE_NAMES[ch.boss.archetype] ?? 'Chapter Boss',
          accentHex: `#${ch.boss.accentHex.toString(16).padStart(6, '0')}`,
          playerPower: pw.powerScore,
          recommendedPower: recPower,
          readinessLabel: readiness.label,
          readinessCls: readiness.cls,
          ...(setDef && topSet ? { orderLabel: `${setDef.name} ${Math.min(4, topSet.count)}/4`, orderAccent: setDef.accent } : {}),
          ...(tpl && tplSpec
            ? {
                trophyName: tpl.name,
                trophyRarityLabel: `${tplSpec.label}+`,
                trophyColor: tplSpec.color,
                trophyOwned: ownsTrophy,
              }
            : {}),
          parText: fmtSec(ch.starParSec),
          bestText,
        },
      };
    }
    const game = config.game ?? 'skirmish';
    const map =
      config.mode !== 'practice' && (isObjective(game) || isRaidGame(game))
        ? MAP_CARDS.find((m) => m.id === (isRaidGame(game) ? DEFAULT_RAID_MAP : config.map))
        : undefined;
    const duel = duelName(duelSize(config.duelSize));
    const kind = config.mode === 'practice' ? 'Practice' : config.mode === 'online' ? (game === 'duel' ? `Online ${duel}` : game === 'freeplay' ? 'Free play online' : isRaidGame(game) ? GAME_CARDS[game].name : 'Online match') : config.gauntlet ? `Gauntlet, bout ${config.gauntlet.bout}` : game === 'duel' ? duel : GAME_CARDS[game].name;
    if (config.mode === 'online' && config.room) return { map: '', name: `Room ${config.room}`, kind, step };
    return { map: map?.id ?? '', name: map?.name ?? 'The Proving Yard', kind, step };
  };
  /** Starts `config` here in the browser, raising its map first behind a loading screen if it has not been built yet. */
  const beginThen = (config: SessionConfig, then: () => void, plain = false): void => {
    if (!unbuilt(config)) {
      begin(config, plain);
      return then();
    }
    // A map being played for the first time has to be built and its world textures decoded. Say so, then build it.
    menu.setBusy('Raising the map\u2026');
    menu.loading(loadingFor(config, 'Raising the map'));
    requestAnimationFrame(() => setTimeout(() => {
      begin(config, plain);
      void whenWorldTexturesReady(2400).then(() => {
        menu.setBusy(null);
        then();
      });
    }, 0));
  };
  launchCampaignChapter = (chapterId, difficulty, bossRush = false) => {
    audio.start();
    syncMusicAudio();
    music.start();
    campaignStore.selectChapter(chapterId, difficulty);
    const ch = chapterById(chapterId);
    const cfg: SessionConfig = {
      mode: 'skirmish',
      game: 'raid',
      map: ch.realmId,
      hero: settings.hero,
      body: settings.body,
      difficulty: settings.difficulty,
      build: builds.buildFor(settings.hero, 'skirmish'),
      campaign: {
        chapterId,
        difficulty,
        power: campaignStore.power(settings.hero),
        mythicKey: difficulty === 'mythic' ? campaignStore.get().selectedMythicKey : 0,
        bossRush,
      },
    };
    beginThen(cfg, go);
  };
  play = () => {
    audio.start();
    syncMusicAudio();
    music.start();
    // On its way back to the room by itself, to its next match or after a dropped link: Play goes in once it is
    // there, rather than joining a second time. A different room asked for in the menu goes ahead as usual.
    if (online && settings.mode === 'online' && returning(online) && !otherRoom(online)) {
      playWhenBack = true;
      menu.setFoot(online.moveTo ? 'On to the next match\u2026 You go straight in once it is there.' : 'Getting your seat back\u2026 You go straight in once it is there.');
      return;
    }
    if (!choiceChanged()) return go();
    // Another hero or team in the room being played in is asked for in place, and the match goes on.
    const room = roomToChange();
    if (room) {
      pickInRoom(room);
      return go();
    }
    // Another hero in a match against bots is changed to in the match, at the gate, as online.
    if (heroToSwitch()) {
      switchHero();
      return go();
    }
    const config = chosen();
    if (config.mode !== 'online') return beginThen(config, go);
    // The server takes a moment to answer, and a browser only captures the mouse straight after
    // a click. If it has waited too long by then, the menu stays up and one more click goes in.
    const joinNow = (): void => {
      menu.loading(loadingFor(config, config.room ? `Joining room ${config.room}` : 'Opening a room'));
      void join(config).then((seated) => {
        if (seated) go();
        else menu.loading(null);
      });
    };
    // A new room on a map not played yet: raise it first, so that the match is not kept waiting while it is.
    const fresh =
      !config.room && config.game
        ? isRaidGame(config.game)
          ? CRUCIBLE
          : isObjective(config.game)
            ? MATCH_MAPS[config.map ?? FIRST_MAP]
            : undefined
        : undefined;
    if (!fresh || worlds.has(worldKey(fresh))) return joinNow();
    menu.setBusy('Raising the map\u2026');
    menu.loading(loadingFor(config, 'Raising the map'));
    requestAnimationFrame(() => setTimeout(() => {
      raise(fresh);
      void whenWorldTexturesReady(2400).then(() => {
        menu.setBusy(null);
        joinNow();
      });
    }, 0));
  };
  resume = () => {
    audio.start();
    syncMusicAudio();
    music.start();
    go();
  };
  /**
   * Out of the sitting under way, back to the menu. A fresh one is set up behind it on the same ground, so the
   * world stays as it is and nothing is raised: online, a match against bots on the room's map, unplayed.
   */
  leave = () => {
    guided.left();
    const was = session.config;
    const map = session.map.id;
    const played = online ? online.game : (was.game ?? 'skirmish');
    // Behind the menu, an online duel's yard becomes a skirmish's, and free play's the practice yard. A duel or raid stays one.
    const game = isObjective(played) || isRaidGame(played) || (!online && played === 'duel') ? played : 'skirmish';
    const mode = was.mode === 'practice' || online?.freePlay ? 'practice' : 'skirmish';
    online?.leave();
    menu.leftMatch();
    resultShown = false;
    begin({ ...was, mode, game, map: ALL_ARENA_MAPS[map] ? map : (was.map ?? settings.map), room: '', team: null, ranked: false });
    menu.summary(null);
    menu.go('play');
    showTeams();
    showAction();
  };
  input.onLockChange = (locked) => {
    // Do not pop the Pause menu when unlocking pointer specifically for in-match overlays (Item Store, Champion Swap, Boon Draft).
    if (!locked && inGameOverlayOpen()) return;
    if (!locked && (input.usingDragFallback || touch.isActive)) return;
    setRunning(locked);
  };
  input.onFallbackChange = (usingFallback) => {
    if (usingFallback && !running && menu.current !== 'title' && menu.current !== 'summary' && entered) {
      setRunning(true);
    }
  };
  document.addEventListener('pointerlockerror', () => {
    menu.loading(null);
    // Graceful non-blocking drag-look fallback when Pointer Lock is declined or unavailable: never trap in a pause loop.
    input.enableDragLookFallback(true);
    setRunning(true);
    hud.notice('Drag-look active · Hold drag or arrows to turn · Esc for menu.', 4.5);
  });

  /** Back to the menu, with the mouse set free. */
  const toMenu = (): void => {
    if (debug) setRunning(false);
    else if (document.pointerLockElement) document.exitPointerLock();
    else setRunning(false);
  };
  toMenuRef = toMenu;

  // Played with a controller, the mouse is free, so what would have let it go stops play instead: the controller's
  // menu button, Esc, another window, or the controller unplugged. A click on the match takes the mouse up again.
  /** True while a match is played with the mouse free (controller, touch, or drag-look fallback). */
  const freePlay = (): boolean => running && !input.locked && !debug;
  input.onPadMenu = () => toMenu();
  pad.onLost = () => {
    if (freePlay() && !touch.isActive && !input.usingDragFallback) toMenu();
  };
  pad.onStrange = () => {
    const words = 'This browser does not know that controller\'s buttons, so it cannot be used here. The ones it knows, such as Xbox and PlayStation controllers, work.';
    if (running) hud.notice(words, 7);
    else menu.setFoot(words, true);
  };
  window.addEventListener('blur', () => {
    if (freePlay() && !input.usingDragFallback && !touch.isActive) toMenu();
  });
  document.addEventListener('keydown', (event) => {
    const typing = Boolean(document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName));
    if (!event.repeat && running && !intro.active && !resultShown && !typing) {
      if (settings.keys.itemStore.includes(event.code)) {
        event.preventDefault();
        openItemStore();
        return;
      }
      if (settings.keys.heroSwap.includes(event.code)) {
        event.preventDefault();
        openChampionSwap();
        return;
      }
    }
    if (event.code === 'Escape' && freePlay() && !inGameOverlayOpen()) toMenu();
    if (
      event.code === 'Digit0' &&
      running &&
      yardHere() !== null &&
      !typing
    ) {
      yardDps.reset();
    }
  });
  canvas.addEventListener('mousedown', () => {
    if (freePlay() && !input.usingDragFallback && !touch.isActive && !inGameOverlayOpen()) input.lock();
  });

  /** The connection has gone for good. Say why, in the menu, where Play will join again. */
  const showLost = (room: OnlineSession): void => {
    if (!room.dropped) forgetSeat();
    menu.setFoot(room.lost ?? 'The connection to the match server was lost.', true);
    showTeams();
    toMenu();
    showAction();
  };

  /** When the room's seat was last noted in this browser, in milliseconds. */
  let seatNotedAt = -Infinity;
  // And at the moment the page goes, which is when the server starts keeping the seat: a reload finds it fresh.
  window.addEventListener('pagehide', () => {
    if (server && online && !online.spent) rememberSeat(server, online.room, online.net.key);
  });

  /**
   * True while the game is on its way back to `room` by itself: trying already, or about to at the next frame, as the
   * room has moved on to its next match or the link dropped with the seat kept.
   */
  const returning = (room: OnlineSession): boolean =>
    room === comingBack || (room.lost !== null && !lostShown && (room.moveTo !== null || room.dropped) && room.net.key !== '' && !!server);

  /**
   * The link to the server dropped mid-match. The server keeps the seat for a minute and a half, with a bot
   * covering, so the game tries to take it back by itself, more slowly as it goes, while the screen holds still.
   * Or the room moved on to its next match (`moved`), and the game follows it there.
   * Play pressed meanwhile goes in once it is back; anything else the player starts ends the trying. If the room
   * has gone, or a minute passes, the menu says so, and Play takes it from there.
   */
  const comeBack = async (lost: OnlineSession, url: string, moved: NextPlace | null = null): Promise<void> => {
    comingBack = lost;
    try {
      await findWayBack(lost, url, moved);
    } finally {
      if (comingBack === lost) comingBack = null;
      playWhenBack = false;
    }
  };
  /** The trying of `comeBack`. */
  const findWayBack = async (lost: OnlineSession, url: string, moved: NextPlace | null): Promise<void> => {
    const gaveUpAt = performance.now() + 60_000;
    let pause = 500;
    /**
     * True once the server has said it no longer has the room: it is asked to open it again, under its code. From
     * the start for a room that moved on to its next match, which the first of its players back opens there.
     */
    let reopen = moved !== null;
    const where = moved ? whereText(moved.game, moved.map ?? '') : '';
    // The map the room moves to is raised first, so that the new match is not held up by it once joined.
    const fresh = moved?.map ? ALL_ARENA_MAPS[moved.map] : undefined;
    const raising = fresh && !worlds.has(worldKey(fresh)) ? fresh : null;
    if (raising) {
      hud.notice(`On to the next match: ${where}\u2026`, 6);
      if (!running) menu.setFoot(`On to the next match: ${where}\u2026`);
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
      if (online !== lost) return;
      raise(raising);
    }
    for (let attempt = 1; online === lost && performance.now() < gaveUpAt; attempt++) {
      // Said already, before the map was raised.
      if (!(raising && attempt === 1)) hud.notice(
        moved && attempt === 1
          ? `On to the next match: ${where}\u2026`
          : attempt === 1
            ? 'Connection lost. Getting your seat back\u2026'
            : `Still trying to reach the server (try ${attempt})\u2026`,
        6,
      );
      try {
        const net = await NetClient.connect({
          url,
          name: lost.config.name?.trim() || 'Player',
          hero: lost.config.hero,
          body: lost.config.body,
          build: lost.config.build ?? null,
          room: lost.room,
          key: lost.net.key,
          title: lost.titleSent,
          card: lost.cardSent,
          timeoutMs: 8000,
          renewAfterMs: renewAfter,
          // What the room was played for, with the side the player was on, should it have to be opened again.
          ...(reopen
            ? {
                reopenRoom: true,
                game: moved ? moved.game : lost.game,
                map: moved ? moved.map : lost.map.id,
                bots: lost.net.bots,
                quick: lost.net.quick,
                team: lost.me.team,
                duelSize: lost.perSide,
                level: lost.roomLevel?.level ?? lost.config.difficulty ?? null,
              }
            : {}),
        });
        // The player went elsewhere while this was trying. No goodbye: if they are joining the same room again
        // by hand, the seat must still be kept for their key.
        if (online !== lost || joining) {
          net.close();
          return;
        }
        const room = new OnlineSession({ ...lost.config, room: lost.room }, net);
        // The seat kept its title. One put on while the link was down is told now.
        room.titleSent = lost.titleSent;
        room.cardSent = lost.cardSent;
        enter(room);
        tellTitle(room);
        rememberSeat(url, net.room, net.key);
        // Play was pressed on the way: in it goes.
        if (playWhenBack) {
          playWhenBack = false;
          go();
        }
        if (moved) {
          hud.notice(`Next match: ${whereText(net.game, net.map.id)}, with the same teams.`, 4);
          if (!running) menu.setFoot(`The next match has started: ${whereText(net.game, net.map.id)}.`);
        }
        else if (reopen) hud.notice(`The game server was updated, so a fresh match has begun in room ${net.room}.`, 5);
        else hud.notice(net.me.id === lost.me.unitId ? 'Back in the match, in your seat.' : 'Back in the match.', 3);
        return;
      } catch (error) {
        // The server answered and said no: most likely the room closed because the server was updated.
        if (error instanceof Refused && error.code !== null) {
          if (online !== lost) return;
          // The room went with the server's last run. It is opened again under its code, once, and everyone else
          // coming back to it joins it there: the match starts afresh, among the same people, on the same sides.
          if (error.code === 'room-not-found' && !reopen) {
            reopen = true;
            continue;
          }
          forgetSeat();
          if (error.code === 'room-not-found') menu.forgetRoom();
          lost.lost = error.code === 'room-not-found'
            ? `Room ${lost.room} has closed, most likely because the game server was updated. ${menu.quick ? 'Quick play finds you another match.' : 'Play opens a new room.'}`
            : error.message;
          showLost(lost);
          return;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, pause));
      pause = Math.min(pause * 2, 8000);
    }
    if (online === lost) showLost(lost);
  };

  /** True once the result of the match being played has been put up, so that it is put up only once. */
  let resultShown = false;
  /** Seconds of the online match under way that the player has spent playing, with the menu down. */
  let playedOnline = 0;
  /** The match is over: free the mouse and show how it went. */
  const finish = (): void => {
    resultShown = true;
    guided.matchOver();
    // How smoothly it ran, for a match of a minute or more.
    if (ran.seconds >= 60) {
      const gl = gfx.renderer.getContext();
      notes.ran({
        minutes: ran.seconds / 60,
        fps: ran.frames / ran.seconds,
        slow: ran.slow / ran.seconds,
        startQuality: ran.quality,
        chosen: ran.chosen,
        gpu: cardName(gl),
        screen: `${screen.width}x${screen.height}@${Math.round(devicePixelRatio * 100) / 100}`,
      });
    }
    ranFrom();
    const mine = session.me.team;
    const rows = tallyRows(true);
    const outcome = session.winner === -1 ? 'draw' : session.winner === mine ? 'won' : 'lost';
    music.end(outcome);
    // A match played to its end counts toward the next form of the hero it was played as. A match on a server
    // goes on whether or not the player is in it, so there only the time they spent playing counts, and a
    // match they sat out in the menu counts for nothing.
    const seconds = online ? playedOnline : (session as Session).ticksPlayed / TICK_RATE;
    const counts = !online || seconds > 0;
    // The day's and the week's challenges count it too, and what those it finishes pay goes with the match.
    const hero = session.config.hero, me = session.me;
    const game = online ? online.game : ((session as Session).game ?? 'skirmish');
    if (counts && outcome === 'won' && isRaidGame(game)) {
      if (game === 'raidPvPvE') codexRaidStats.raidPvpveClears++;
      else codexRaidStats.raidCoopClears++;
      menu.setCodexProgress(codexRaidStats);
    }
    const done = counts
      ? challenges.matchEnded({
          hero,
          role: HERO_DATA[hero].role,
          game,
          won: outcome === 'won',
          defeats: me.defeats,
          assists: me.assists,
          damage: me.damage,
          mended: me.healing + me.shielded,
        })
      : null;
    // Where the challenges now stand goes to the account with the rest.
    if (done) account?.settingsChanged('challenges');
    // It goes on the hero's career, which says what personal bests it beat.
    const bests = counts
      ? builds.record(hero, {
          at: Date.now(),
          outcome,
          game,
          map: isObjective(game) || isRaidGame(game) ? session.map.id : '',
          online: !!online,
          seconds: Math.round(seconds),
          stats: { defeats: me.defeats, assists: me.assists, falls: me.falls, damage: me.damage, healing: me.healing, shielded: me.shielded },
        })
      : undefined;
    // A bout of the Gauntlet goes on the run: won, the next foe waits; lost, the run ends.
    const bout = !online && counts ? books.boutEnded(outcome) : undefined;
    // Bots that match the player start the next match where this one left them.
    const matched = !online && counts ? books.matchedEnded(outcome) : undefined;
    // The season's track takes it too, and what the steps it reaches pay in mastery goes with the match.
    const season = counts ? books.playSeason(seconds, outcome === 'won', done?.news ?? [], !!bout) : undefined;
    const earned = counts ? builds.matchEnded(hero, seconds, true, (done?.reward ?? 0) + (season?.mastery ?? 0)) : undefined;
    if (earned) menu.showEarned(earned, hero);
    // A title the match has just earned is worn at once, and the room is shown it.
    if (online) tellTitle(online);
    // Online the room plays on: the next match starts by itself, with everyone in the seats they have.
    const nextHere = online?.next ?? null;
    const next = online
      ? {
          note: nextHere
            ? `The next match in this room is ${whereText(nextHere.game, nextHere.map ?? '')}, in a few moments, with the same teams.`
            : 'The next match in this room starts in a few moments, with the same teams.',
          again: 'Stay for the next',
        }
      : bout && books.gauntletChosen() ? { again: bout.ended ? 'Start a new run' : bout.outcome === 'draw' ? 'Fight the bout again' : 'Next bout' }
      : session.config.ranked && books.rankedChosen() ? { again: 'Next ranked match' } : {};
    const oath = oaths.of(session.me.index);
    // A ranked match goes on the ladder.
    const ranked = !online && counts ? books.rankedEnded(outcome) : undefined;
    if (ranked) menu.showSettings();
    menu.summary({ outcome, ours: session.score[mine]!, theirs: session.score[1 - mine]!, rows, title: matchTitle(), hero, body: session.config.body, earned, challenges: done?.news, bests, oath: { burned: oath.burned, longest: oath.longest, times: oath.times }, ladder: ranked, gauntlet: bout, matched, season, ...next });
    if (outcome === 'won') stage.cheer();
    // The winning team lines up behind the summary, striking their poses: on a draw, the player's own.
    const winners = session.winner === -1 || session.winner === null ? mine : session.winner;
    const lined = session.seats
      .filter((s) => s.team === winners)
      .sort((a, b) => Number(b === me) - Number(a === me) || b.defeats - a.defeats || b.damage + b.healing + b.shielded - (a.damage + a.healing + a.shielded));
    stage.lineUp(lined.map((s) => ({ hero: s.hero, body: s.body })));
    toMenu();
    // Campaign Chapter Victory Celebration & Progression Settlement (XP, Stars, Reliquary Chest, Next Chapter).
    if (!online && session.config.campaign && outcome === 'won') {
      const cmp = session.config.campaign;
      const snap = combo.snapshot();
      const beforeMastery = campaignStore.heroMastery(session.me.hero);
      const beforeMythicKey = campaignStore.get().mythicKeyUnlocked;
      const settled = campaignStore.settleVictory({
        chapterId: cmp.chapterId,
        difficulty: cmp.difficulty,
        elapsedSec: Math.max(1, seconds),
        falls: me.falls,
        kills: campaignKills + me.defeats,
        peakComboRank: snap.peakRank,
        peakComboCount: snap.peakCount,
        heroId: session.me.hero,
        bossRush: Boolean(cmp.bossRush),
      });
      const afterMastery = campaignStore.heroMastery(session.me.hero);
      const afterMythicKey = campaignStore.get().mythicKeyUnlocked;
      if (settled.xpAward.levelsGained > 0) {
        dopamineAudio.playVictoryFanfare();
        dopamineAudio.playLevelUp();
      } else {
        dopamineAudio.playVictoryFanfare();
      }
      campaignHud.showVictory(
        settled,
        {
          onOpenChest: () => chestModal.show(),
          onNextChapter: (nextId) => launchCampaignChapter(nextId, cmp.difficulty),
          onBossRushChain: (nextId) => launchCampaignChapter(nextId, cmp.difficulty, true),
          onReplayBossRush: (chId) => launchCampaignChapter(chId, cmp.difficulty, true),
          onPushMythicKey: (chId, nextKey) => {
            campaignStore.selectChapter(chId, 'mythic', nextKey);
            launchCampaignChapter(chId, 'mythic', Boolean(cmp.bossRush));
          },
          onHearthForge: () => {
            campaignHud.hideVictory();
            menu.go('forge');
          },
          onWarTable: () => {
            campaignHud.hideVictory();
            menu.go('campaign');
          },
        },
        {
          elapsedSec: Math.max(1, Math.round(matchPlayed)),
          kills: campaignKills,
          damageDealt: Math.round(me.damage),
          detonations: campaignDetonations,
          staggers: campaignStaggers,
          oathsteps: campaignOathsteps,
          peakComboRank: combo.snapshot().peakRank,
          mythicKey: cmp.mythicKey,
          mythicKeyUnlockedAfter: afterMythicKey > beforeMythicKey ? afterMythicKey : null,
          heroMasteryAfter: {
            heroName: heroName(session.me.hero, session.config.body),
            rank: afterMastery.rank,
            title: afterMastery.title,
            leveledUp: afterMastery.rank > beforeMastery.rank,
          },
          bossRush: Boolean(cmp.bossRush),
        },
      );
    } else if (!online && session.config.campaign && outcome !== 'won') {
      const cmp = session.config.campaign;
      const ch = chapterById(cmp.chapterId);
      const consolationXp = Math.max(45, Math.round(ch.rewards.xp * 0.35));
      const consolationShards = Math.max(35, Math.round(ch.rewards.shards * 0.3));
      const dropRes = campaignStore.awardFieldDrop(consolationShards, 0, consolationXp);
      dopamineAudio.playDefeatToll();
      const bossSnap = session.raidView?.()?.boss;
      const bossHpPct =
        bossSnap && bossSnap.maxHp > 0 && bossSnap.alive
          ? Math.max(1, Math.min(100, Math.round((bossSnap.hp / bossSnap.maxHp) * 100)))
          : null;
      campaignHud.showDefeat(
        {
          chapterId: cmp.chapterId,
          difficulty: cmp.difficulty,
          mythicKey: cmp.mythicKey,
          elapsedSec: Math.max(1, Math.round(matchPlayed)),
          kills: campaignKills + me.defeats,
          damageDealt: Math.round(me.damage),
          staggers: campaignStaggers,
          bossHpPct,
          consolationXp,
          consolationShards,
          leveledUp: dropRes.leveledUp,
          newLevel: dropRes.newLevel,
        },
        {
          onRetry: () => launchCampaignChapter(cmp.chapterId, cmp.difficulty, cmp.bossRush),
          onForge: () => menu.go('forge'),
          onWarTable: () => menu.go('campaign'),
        },
      );
    }
    // Gauntlet Roguelite Boon Draft between won bouts.
    if (bout && outcome === 'won' && !bout.ended) {
      const save = keptGauntlet(settings);
      if (save.run) {
        const defs = gauntletBoutBoonDefs(save.run);
        if (defs.length > 0) {
          boonDraft.open(
            defs.map((d) => ({ id: d.id, title: d.name, effect: d.blurb, tag: d.category })),
            (boonId) => {
              const updated = pickGauntletBoon(keptGauntlet(settings), boonId as BoonId);
              settings.gauntlet = gauntletText(updated);
              saveSettings(settings);
              account?.settingsChanged('gauntlet');
              menu.showSettings();
            },
            { heading: `Gauntlet Bout ${save.run.won + 1} · Choose an Oath Boon`, kicker: 'ROGUELITE BOON DRAFT' },
          );
        }
      }
    }
  };

  /** True from the end of a match until its summary is up, while the moment of the match is shown. */
  let closing = false;
  /** The match is over: its moment is shown, if it had one worth showing, and then the summary. */
  const closeMatch = (): void => {
    if (resultShown || closing) return;
    closing = true;
    say(session.winner === -1 ? 'draw' : session.winner === session.me.team ? 'victory' : 'defeat');
    const mine = session.me.team;
    // In Campaign Victory, hold 2.05s in-world so players savor Boss Execution Slow-Mo, the 26m Golden
    // Ascension Pillar, and the 4-pillar Reliquary Loot Fountain before the 3-Star Victory Ceremony opens!
    if (!online && !manualStepping && session.config.campaign && session.winner === mine) {
      campaignVictoryHold = 2.05;
      return;
    }
    const shown = replays.matchOver(() => {
      closing = false;
      // Online, the room may have moved on to its next match while the moment was shown.
      if (!resultShown && (online ? online.over : session.over)) finish();
    });
    if (shown) hud.herald(session.winner === -1 ? 'Draw' : session.winner === mine ? 'Victory' : 'Defeat', 'The moment of the match', session.winner === mine ? 'friend' : session.winner === -1 ? 'plain' : 'foe');
  };

  /** How far out the eye over the hero's shoulder rides for their shape: farther behind a bear. */
  const viewSize = (): number => (hero.alive && heroState.stance === 'bear' ? SHOULDER_VIEW.bear : 1);

  /** The player's input for one tick of the rules. With the menu up, the hero stands still and looks where it was looking. */
  const sample = (): InputCmd => {
    const cmd = { ...input.sample(), ...debugCmd };
    if (debugCmd.yaw !== undefined) input.yaw = cmd.yaw;
    if (debugCmd.pitch !== undefined) input.pitch = cmd.pitch;
    if (!running) return { moveX: 0, moveZ: 0, yaw: cmd.yaw, pitch: cmd.pitch, buttons: 0 };
    // With the eye over their shoulder, the hero looks at what the crosshair rests on, so that a shot from their own
    // eyes goes there, and still walks the way the picture has it. The server is sent the input so turned, like any other.
    crossRested = hero.alive && !ride && shoulderView.out;
    return crossRested ? shoulderCmd(cmd, shoulderView, sim, hero, viewSize(), crossRest) : cmd;
  };

  /** One tick of a sitting played here in the browser. */
  const tick = (): void => {
    const cmd = sample();
    const groundedBefore = hero.grounded;
    let jumped = false;
    const events = (session as Session).step(cmd);
    replays.record(sim, events, session.objective);
    // A change of hero asked for in the menu was made as the player reached their gate.
    if (session.me.unit !== hero) heroSwapped();
    for (const ev of events) {
      pending.push(ev);
      if ((ev.type === 'teleport' || ev.type === 'respawn') && ev.unit === hero.id) jumped = true;
    }
    trials.stepped(cmd, events);
    guided.stepped(cmd, groundedBefore, jumped);
    // Stairs and kerbs are climbed in a single step; the camera glides over them instead. So is the
    // edge of a crate that the end of a jump puts a hero up onto: a landing that goes up, not down.
    smoothStep = hero.grounded && !jumped && (groundedBefore || hero.pos.y > hero.prevPos.y);
    if (jumped) stepOffset = 0;
    director.tick(sound);
    calls.stepped(events);
    for (const news of (session as Session).takeNews()) told.announce(news);
    handleRaidNews((session as Session).takeRaidNews(), session.raidView());
    told.soundNews();
    tellRun();
    if (session.over) closeMatch();
  };
  /** The run out of the gate is told the first couple of times, so that the speed is no surprise. */
  const tellRun = (): void => {
    // Swift Steed mount status is shown on the dedicated bottom-center HUD badge without cluttering the objective box.
  };

  // ------------------------------------------------------- the guided first match
  //
  // A match against easy bots with a list of things to try, offered on the Play page to someone new (guide/play.ts).
  const guided = new GuidedMatch(now, {
    menu,
    card: guideCard,
    audio,
    settings,
    gfx,
    // A match already played in, though it be against easy bots on Vowbridge too, gives way to a fresh one.
    playFresh: () => {
      if (entered && !choiceChanged()) {
        audio.start();
        music.start();
        beginThen(chosen(), go);
      } else play();
    },
  });

  // ------------------------------------------------------- hero trials
  //
  // A hero's trial in the practice yard: four tasks against the clock, played with the hero's standard abilities
  // (trials/play.ts).
  const trials = new TrialPlay(now, {
    settings,
    audio,
    music,
    menu,
    card: trialCard,
    hud,
    stage,
    builds,
    gfx,
    chosen,
    beginPlain: (config, then) => beginThen(config, then, true),
    showAction: () => showAction(),
    go,
    resume: () => resume(),
    toMenu,
  });

  // ------------------------------------------------------- the opening of a match
  //
  // A few seconds between pressing Play on a match against bots and taking control: the sweep over the map, both
  // teams named at the player's gate, and the dive into the player's eye (intro/play.ts).
  const opening = new Opening(now, {
    intro,
    settings,
    builds,
    input,
    audio,
    gfx,
    get actors() {
      return actors;
    },
    get worldShown() {
      return worldShown;
    },
    get trialHere() {
      return trials.here !== null;
    },
    titleOf,
    played: () => {
      hud.setShown(true);
      guideCard.setShown(true);
      // The objective modes herald the start of their first round; a skirmish has none, so it is told here.
      if (!session.objective) skirmishBegins();
    },
  });
  /**
   * Each frame: the announcer's lines fetched once there is sound to play them, the lines the state of the match
   * calls for (a change of lead, a team close to victory, the last minute), and a waiting line said in its turn.
   */
  const watchAnnouncer = (dt: number): void => {
    announcedAt += dt;
    // Fetched from the menu on, as soon as there is sound, so the opening of the first match is heard.
    audio.wantAnnouncer();
    if (!announced()) return;
    if (running && entered && !intro.active && !resultShown && !closing && !session.over) {
      const state = {
        mine: session.me.team,
        score: session.score,
        target: goalOf(),
        left: Math.max(0, session.ticksLeft / TICK_RATE),
        // Ember Run's points are called as they are scored, by the turns that score them.
        leads: session.objective?.mode !== 'emberRun',
      };
      for (const line of matchWatch.step(state)) say(line);
    }
    announcer.update(announcedAt);
  };
  /** The oaths as the match shows them: what catches fire or goes out, and the flames on whoever burns (oath/play.ts). */
  const oathsTold = new OathTold(now, {
    oaths,
    medal,
    flames: oathFlames,
    audio,
    impactHud,
    intro,
    input,
    camera: gfx.camera,
    get actors() {
      return actors;
    },
    // The player sees their own fire from their eyes, unless the eye stands back to watch them emote or rides over their shoulder.
    get ownView() {
      return !ride && !replays.showing && standBack < 0.03 && watched === null && shoulderView.bodyShown < 0.01;
    },
    announced,
    say,
    burst,
    byMe: (unit) => byMe(unit),
  });
  /** A skirmish, raid, or duel against bots begins: its line across the screen, and the announcer's. */
  const skirmishBegins = (): void => {
    const bout = session.config.gauntlet;
    if (session instanceof Session && bout) {
      hud.herald(`Gauntlet \u00b7 Bout ${bout.bout}`, `${heroName(bout.foe, bout.body)} \u00b7 first to ${session.target} defeats`);
      say('open.duel');
      return;
    }
    if (session instanceof Session && session.game !== null && isRaidGame(session.game)) {
      const cmp = session.config.campaign ? chapterById(session.config.campaign.chapterId) : null;
      if (cmp) {
        if (!session.config.campaign?.bossRush) {
          hud.herald(
            `Chapter ${cmp.index} · ${cmp.title}`,
            `Shatter ${cmp.sealCount === 1 ? 'the Seal' : 'Both Seals'} · Confront ${cmp.boss.name}`,
          );
        }
      } else {
        hud.herald(
          GAME_CARDS[session.game].name,
          session.game === 'raidPvPvE' ? 'Race Seals · Contest Malrik · Hold Extraction' : 'Break Two Seals · Topple the Ashen Sovereign',
        );
      }
      audio.playBossCue('roar', null);
      return;
    }
    if (session instanceof Session && session.game === 'duel') {
      hud.herald(duelName(duelSize(session.config.duelSize)), `First to ${session.target} defeats`);
      say('open.duel');
      return;
    }
    hud.herald('Skirmish', `First to ${SKIRMISH.target} defeats`);
    say('open.skirmish');
  };

  /** The turns of an objective match as the player is told them, and its few words at the top of the screen. */
  const told = new ObjectiveTold({
    get session() {
      return session;
    },
    get sim() {
      return sim;
    },
    get hero() {
      return hero;
    },
    hud,
    audio,
    say,
    calledPlace: (at) => calls.calledPlace(at),
  });

  /**
   * One drawn frame of a sitting played on a server. The connection runs as many ticks as are due,
   * asking for the player's input for each, and goes on doing so with the menu up: the match does
   * not stop for one player, and a hero left without input would carry on with its last.
   * Returns how far the frame is into the next tick.
   */
  /** What was shown of the match in one frame online, for the recording. */
  const seen: SimEvent[] = [];
  const netFrame = (dt: number, room: OnlineSession): number => {
    const net = room.net;
    const was = hero;
    const groundedBefore = hero.grounded;
    let ticks = 0;
    const alpha = net.frame(dt, () => {
      ticks++;
      return sample();
    });
    // The connection hands out its picture of the player's hero afresh whenever the server gives them a new one.
    hero = net.me;
    heroState = hero.hero!;
    sound.me = hero;
    // The player changed hero in the room: the server has given them the new one at their gate.
    if (hero.id !== was.id && heroChanged()) takeHero();
    let jumped = hero.id !== was.id;
    seen.length = 0;
    // The server's word on what the player did, or had done to them, is shown the moment it arrives...
    for (const ev of net.drainFeedback()) {
      pending.push(ev);
      seen.push(ev);
      if (ev.type === 'respawn' && ev.unit === hero.id) jumped = true;
    }
    // ...so it is passed over when it comes round again in step with the picture.
    for (const e of net.drainEvents()) {
      if (e.early) continue;
      pending.push(e.ev);
      seen.push(e.ev);
      if (e.ev.type === 'teleport' && e.ev.unit === hero.id) jumped = true;
    }
    replays.record(room.world, seen, room.objective);
    smoothStep = hero.grounded && !jumped && (groundedBefore || hero.pos.y > hero.prevPos.y);
    if (jumped) stepOffset = 0;
    if (hero.id !== was.id) faceSpawn();
    for (let i = 0; i < ticks; i++) director.tick(sound);

    if (room.sync()) {
      if (room.me.team !== actorsTeam) {
        // The player moved to the other team: every body changes side, so each is made again as friend or foe.
        actors.dispose();
        actors = new Actors(crowd, session, false);
        actorsTeam = room.me.team;
        hud.notice(`You are on Team ${actorsTeam + 1} now.`, 4);
      } else actors.sync();
      tagEveryone();
      showTeams();
      showAction();
    }
    for (const note of room.takeSeatNotes()) seatNote(room, note);
    tellNext(room);
    tellLevel(room);
    if (room.takeHandedBack()) hud.notice('Back in control. A bot kept your hero in the fight while you were away.', 4);
    calls.passedOn(room);
    // Lines of chat, the player's own among them, as the server passed them on.
    for (const said of room.takeSaid()) {
      const own = said.seat === room.me.index;
      chatView.add({ name: own ? 'You' : said.name, text: said.text, all: said.all, side: own ? 'own' : said.team === room.me.team ? 'friend' : 'foe' });
    }
    // Everyone else's emotes, as the server passed them on.
    for (const e of room.takeEmotes()) {
      const seat = room.seatAt(e.seat);
      if (seat && seat !== room.me) actors.emote(seat.unit.id, e.emote);
    }
    for (const news of room.takeNews()) told.announce(news);
    handleRaidNews(room.takeRaidNews(), room.raidView());
    told.soundNews();
    tellRun();
    if (running && !room.over) playedOnline += dt;
    if (room.over && !resultShown) closeMatch();
    else if (!room.over && resultShown) {
      // The next match has begun.
      replays.newMatch();
      oathsTold.reset();
      audio.occlusion.reset();
      resultShown = false;
      playedOnline = 0;
      matchPlayed = 0;
      combatHeat = 0;
      ultActiveTimer = 0;
      activeBoonOfferKey = '';
      campaignDraftedBoons = [];
      boonDraft.close();
      raidHud.reset();
      menu.summary(null);
      hud.clearWorld();
      hud.setFallen(null);
      if (!running) menu.setFoot('The next match has started.');
    }
    return alpha;
  };
  /** True once the player has been told that the connection to the server is gone. */
  let lostShown = false;

  /** Seconds until the player's fallen hero is back. Online the hero keeps its own time, a little ahead of everyone else's. */
  const backIn = (): number => Math.max(0, (hero.respawnTick - (online ? online.world.tickOf(hero) : sim.tick)) / TICK_RATE);

  /** The seat to thank or blame for what a unit did. A skeleton's work is its necromancer's. */
  const byMe = (unitId: number | null): boolean => session.creditTo(unitId) === session.me;

  /** What the player is told of the blows of a match as they land (match/blowsTold.ts). */
  const blows = new BlowsTold(now, {
    hud,
    impactHud,
    fx,
    replays,
    guided,
    get dummies() {
      return dummies;
    },
    get closing() {
      return closing;
    },
    get time() {
      return time;
    },
    byMe,
    backIn,
    faceSpawn,
    rumble: (amount) => {
      rumbleOwed += amount;
    },
  });

  /** Hands each thing that happened in the rules to graphics, sound and the display. */
  /** The tick at which a Shielding Vow on the player runs out. */
  let vowUntil = 0;
  /** What the feel of the player's blows is told with each event. */
  const feelContext: FeelContext = {
    get me() { return hero.id; },
    get tick() { return sim.tick; },
    get at() { return hero.pos; },
    mine: (unit) => byMe(unit),
    counts: (unit) => {
      const u = sim.unit(unit);
      return u !== undefined && (u.hero !== undefined || u.dummy !== undefined || u.raidProxy !== undefined);
    },
  };
  const dispatch = (ev: SimEvent): void => {
    // The arms first, so that a spell's effect starts from the hand that has just begun to cast it.
    view.handle(ev, hero.id);
    kit.handle(ev, sim);
    actors.handle(ev);
    liftVisuals?.handle(ev);
    breakVisuals?.handle(ev, sim, hero.id);
    director.handle(ev, sound);
    // Wave 3 diegetic combat synergy, Oathstep, Stagger Break & Bounty cues + detonation shockwaves.
    if (ev.type === 'detonation') {
      pendingDetonations.push({ kind: ev.kind, pos: ev.pos, radius: ev.radius });
      if (byMe(ev.source) || ev.target === hero.id) {
        if (byMe(ev.source)) campaignDetonations++;
        raidHud.showCue(ev.kind);
        raidHud.dismissPrompt('detonate');
        shake(0.26);
        const cmpPwr = session.config.campaign?.power;
        if (byMe(ev.source) && cmpPwr && cmpPwr.detonationRefund > 0) {
          view.pulseRelicAura(1.3);
          dopamineAudio.playOrderProc('ignition');
          wpProj.set(ev.pos.x, ev.pos.y + 2.2, ev.pos.z).project(gfx.camera);
          if (wpProj.z <= 1) {
            campaignHud.spawnHitPopup(
              (wpProj.x * 0.5 + 0.5) * gfx.width,
              (-wpProj.y * 0.5 + 0.5) * gfx.height,
              `IGNITION -${Math.round(cmpPwr.detonationRefund * 100)}% CD!`,
              'weakpoint',
            );
          }
        }
      }
    } else if (ev.type === 'oathstep' && ev.unit === hero.id) {
      campaignOathsteps++;
      raidHud.showCue('oathstep');
      raidHud.dismissPrompt('dodge');
      combo.record('oathstep');
      burst(0xffe6a3, 0.25);
      const cmpPwr = session.config.campaign?.power;
      if (cmpPwr && cmpPwr.shieldOnOathstep > 0) {
        view.pulseRelicAura(1.25);
        dopamineAudio.playOrderProc('ward');
        wpProj.set(hero.pos.x, hero.pos.y + 2.1, hero.pos.z).project(gfx.camera);
        if (wpProj.z <= 1) {
          campaignHud.spawnHitPopup(
            (wpProj.x * 0.5 + 0.5) * gfx.width,
            (-wpProj.y * 0.5 + 0.5) * gfx.height,
            `OATHSTEP WARD +${cmpPwr.shieldOnOathstep}!`,
            'ward',
          );
        }
      }
    } else if (ev.type === 'staggerBreak') {
      shake(0.32);
      view.pulseRelicAura(2.0);
      const rvNow = session.raidView();
      if (rvNow?.boss.alive) {
        lootDrops.spawnBossAscensionPillar(rvNow.boss.pos, 0xffd254, 0.48);
      }
    } else if (ev.type === 'phoenixVow' && ev.unit === hero.id) {
      campaignPhoenixUsed = true;
      burst(0xffcf5c, 0.72);
      shake(0.35);
      audio.play('oath.lit', null, { great: true });
      campaignHud.showLootToast('UNBROKEN VOW · PHOENIX SPARK!', 'mythic');
      dopamineAudio.playLevelUp();
      gfx.shock(0.55);
      burst(0xffd264, 0.58);
      lootDrops.spawnBossAscensionPillar(hero.pos, 0xffd264, 0.56);
    } else if (ev.type === 'damage') {
      if (byMe(ev.source) && ev.target !== hero.id && ev.amount > 0) {
        if (yardHere() !== null) yardDps.recordDamage(ev.amount, Boolean(ev.crit || ev.weakpoint), time);
        const res = combo.record(ev.weakpoint || ev.crit ? 'weakpoint' : 'hit');
        if (res.rankedUp) {
          audio.play('confirm.streak', null, { great: true, pitch: 1.15 });
          const rk = combo.snapshot().rank;
          if (session.config.campaign && (rk === 'S' || rk === 'SS' || rk === 'OATHBOUND')) {
            for (const done of campaignStore.recordBounty('sRankCombos', 1)) {
              campaignHud.showLootToast(`Bounty Ready: ${done}!`, 'legendary');
              dopamineAudio.playCacheFound();
            }
          }
        }
        if (ev.crit || ev.weakpoint) {
          burst(0xffd268, 0.14);
          if (ev.weakpoint) shake(0.08);
          const victim = sim.unit(ev.target);
          const rv = session.raidView();
          const isBossTarget = Boolean(victim?.raidProxy?.kind === 'boss') || !victim;
          const cmpPwr = session.config.campaign?.power;
          const isExecute = Boolean(
            isBossTarget && rv?.boss.alive && rv.boss.maxHp > 0 && rv.boss.hp / rv.boss.maxHp <= 0.35 && cmpPwr && cmpPwr.executeBonus > 0,
          );
          impactHud.critHit(isExecute);
          if (session.config.campaign || rv) {
            dopamineAudio.playCritPing(Boolean(ev.weakpoint));
            const pos = isBossTarget && rv?.boss.alive ? rv.boss.pos : victim?.pos ?? null;
            if (pos) {
              wpProj.set(pos.x, pos.y + (isBossTarget ? 3.8 : 2.1), pos.z).project(gfx.camera);
              if (wpProj.z <= 1) {
                const sx = (wpProj.x * 0.5 + 0.5) * gfx.width;
                const sy = (-wpProj.y * 0.5 + 0.5) * gfx.height;
                const dmg = Math.round(ev.amount);
                if (isExecute) {
                  view.pulseRelicAura(1.65);
                  dopamineAudio.playOrderProc('execute');
                }
                campaignHud.spawnHitPopup(
                  sx,
                  sy,
                  isExecute ? `EXECUTE ${dmg}!` : ev.weakpoint ? `WEAKPOINT ${dmg}!` : `CRIT ${dmg}!`,
                  isExecute ? 'execute' : ev.weakpoint ? 'weakpoint' : 'crit',
                );
              }
            }
          }
        }
      } else if (ev.target === hero.id && ev.amount > 80) {
        combo.onDamaged(ev.killed);
      }
    } else if (ev.type === 'heal') {
      if (yardHere() !== null && byMe(ev.source) && ev.target !== hero.id && ev.amount > 0) {
        yardDps.recordHeal(ev.amount, time);
      }
    } else if (ev.type === 'oathLit' && ev.lit && ev.unit === hero.id) {
      raidHud.showCue('bountyLit');
    } else if (ev.type === 'oathBounty' && byMe(ev.killer)) {
      raidHud.showCue('bountyLit');
    }
    if (feel.handle(ev, feelContext)) {
      impactHud.defeat(feel.streak);
      if (ev.type === 'damage') {
        const victimSeat = session.seatOf(ev.target);
        const victimUnit = sim.unit(ev.target);
        const victimName = victimSeat
          ? victimSeat.name
          : victimUnit?.dummy && !victimUnit.dummy.friendly
            ? (victimUnit.dummy.tough ? 'Armoured dummy' : 'Training dummy')
            : undefined;
        if (victimName) impactHud.eliminate(victimName, { ult: ULT_ABILITIES.has(ev.ability), streak: feel.streak });
        if (yardHere() !== null && victimUnit?.dummy && !victimUnit.dummy.friendly) yardDps.recordDefeat();
      }
      say(streakLine(feel.streak));
      // A run of defeats is answered by a war drum, a step higher for each, just after the defeat's own chime.
      if (feel.streak >= 2) audio.play('confirm.streak', null, { great: true, delay: 0.14, pitch: CLIMB[Math.min(feel.streak - 2, CLIMB.length - 1)] });
    }
    if (ev.type === 'damage' && ev.amount > 0) {
      const victim = sim.unit(ev.target);
      if (victim?.hero) combatHeat = Math.min(1, combatHeat + Math.min(0.35, ev.amount / 1200));
    } else if (ev.type === 'death') {
      if (session.seatOf(ev.unit)) combatHeat = Math.min(1, combatHeat + 0.55);
      oathsTold.fell(ev.unit, ev.killer);
    } else if (
      (ev.type === 'cast' && ULT_ABILITIES.has(ev.ability))
      || ev.type === 'meteorImpact'
      || ev.type === 'strikeCall'
    ) {
      ultActiveTimer = 4;
    }
    const held = bulwark.handle(ev, hero.id, (target) => {
      const unit = sim.unit(target);
      return unit !== undefined && unit.effects.some((e) => e.kind === 'immune' && e.ability === 'aegis' && e.source === hero.id);
    });
    if (held) impactHud.tally(heldWords(held));
    const struck = storms.handle(ev, hero.id);
    if (struck) impactHud.tally(stormWords(struck));
    const done = ults.handle(ev, hero.id);
    if (done) impactHud.tally(done);
    // The player's own flame giving out: a store burned dry has started its rest.
    if (ev.type === 'channelEnd' && ev.ability === 'kilnbreath' && ev.unit === hero.id) feel.flameOut(heroState.cooldown.alt > 0);
    const mine = 'unit' in ev && ev.unit === hero.id;
    // Anything the player's hero did answers a press of the button it is on; something done by a button the
    // display does not know (a beast's blow) answers every press, so that none is wrongly told off. Things done
    // to the hero (a burn, a stun) answer nothing.
    if (mine && DOINGS.has(ev.type)) {
      if (ev.type === 'ultTargetStart' || ev.type === 'ultTargetCancel') denials.answered('ult');
      else if (ev.type === 'teleport') denials.answered('f');
      else if ('ability' in ev && typeof ev.ability === 'string') {
        const slot = slotOf.get(ev.ability);
        if (slot && slot !== 'primary') denials.answered(slot);
        if (slot && slot !== 'primary' && ev.type !== 'noTarget') guided.used(slot);
        else if (!slot) for (const any of ['alt', 'q', 'f', 'ult'] as const) denials.answered(any);
      } else if (ev.type === 'stance') for (const any of ['alt', 'q', 'f', 'ult'] as const) denials.answered(any);
    }
    blows.handle(ev, mine);
    jolt(ev, mine);
  };

  /** The camera's answer to a thing that happened: a shake, a flash at the edges of sight, a kick of the lens. */
  const jolt = (ev: SimEvent, mine: boolean): void => {
    switch (ev.type) {
      case 'damage':
        if (ev.target === hero.id) shake(Math.min(0.3, ev.amount / 2600));
        break;
      case 'beam':
        if (!mine) break;
        hud.fired(0.6 + ev.charge * 0.4);
        shake(0.22 + ev.charge * 0.3);
        break;
      case 'frostRing':
        if (!mine) break;
        burst(0x9fe2ff, 0.4);
        shake(0.16);
        break;
      case 'shield':
        // A shield of holy light on the player themselves is told by a glow at the edge of their sight while it holds.
        if (ev.target === hero.id && ev.ability === 'shieldingVow') vowUntil = sim.tick + ticks(ev.duration);
        break;
      case 'teleport':
        // Reeled back along a Duskstep, the eye is snatched in rather than thrown wide: the feel does that.
        if (!mine || feel.steppedBack) break;
        burst(STEP_FLASH[heroId] ?? 0xffffff, 0.55);
        fovKick = 13;
        break;
      case 'meteorImpact':
      case 'burst': {
        if (!heavy(ev)) break;
        // A Vaulting Rush comes down hard enough to feel, though far short of an Avalanche.
        const vault = ev.type === 'burst' && ev.ability === 'vaultingRush';
        const d = Math.hypot(ev.pos.x - hero.pos.x, ev.pos.y - hero.pos.y, ev.pos.z - hero.pos.z);
        const near = Math.max(0, 1 - d / (ev.type === 'meteorImpact' ? 60 : 30));
        const weight = ev.type === 'meteorImpact' ? 1 : vault ? 0.34 : 0.6;
        shake((0.25 + near * 0.75) * weight * (near > 0 ? 1 : 0));
        if (ev.type === 'meteorImpact') burst(0xffb45e, 0.2 + near * 0.5);
        break;
      }
      case 'land':
        if (!mine) break;
        {
          // A heavy tread comes down with a jolt.
          const thud = gait.land(ev.speed, treadOf(hero));
          if (thud > 0) shake(thud);
        }
        break;
      case 'cast':
        if (mine) {
          hud.fired(0.45);
          if (slotOf.get(ev.ability) === 'f') fovKick = 9;
        }
        break;
      case 'strikeCall':
        // Going up on a Starfall Ride, the world goes white with fire and the view goes with her.
        if (mine && ev.kind === 'starfallRide') {
          burst(0xffa256, 0.9);
          ride = { from: { ...hero.pos }, to: { ...ev.pos }, start: sim.tick, ticks: Math.max(1, ticks(ev.delay)) };
        }
        break;
      case 'strikeLand':
        if (ev.kind === 'starfallRide') {
          // It lands like the great meteor, a little lighter.
          const d = Math.hypot(ev.pos.x - hero.pos.x, ev.pos.y - hero.pos.y, ev.pos.z - hero.pos.z);
          const near = Math.max(0, 1 - d / 50);
          if (near > 0) shake((0.25 + near * 0.75) * 0.85);
          burst(0xffb45e, 0.2 + near * 0.4);
        }
        break;
      case 'stun':
      case 'knock':
        if (mine) shake(0.45);
        break;
      default:
        break;
    }
  };

  /** False while the robot play-test runs the game on without drawing it, to get somewhere quickly. */
  let drawing = true;
  /** True while a replay held the screen in the last frame. */
  let wasReplaying = false;
  /**
   * The aim assist's help this frame for the controller's right stick (aim.ts), with the enemies where they were
   * drawn last frame. None for the mouse, with the assist off, or while the call wheel is open.
   */
  const padHelp = (dt: number): AimHelp => {
    if (!pad.inUse || settings.aimAssist === 'off' || !hero.alive || input.wheel) {
      aimAssist.forget();
      return NO_HELP;
    }
    aimTargets.length = 0;
    for (const u of sim.units) {
      if (u.id === hero.id || !u.alive || u.removed || !sim.isEnemy(hero, u) || sim.isPhased(u) || sim.isStealthed(u)) continue;
      // Heroes and the yard's dummies, not totems or skeletons.
      if (u.kind !== 'hero' && u.kind !== 'raid' && !(u.kind === 'dummy' && !u.dummy?.friendly)) continue;
      const y = u.prevPos.y + (u.pos.y - u.prevPos.y) * drawnAlpha;
      aimTargets.push({
        id: u.id,
        x: u.prevPos.x + (u.pos.x - u.prevPos.x) * drawnAlpha,
        z: u.prevPos.z + (u.pos.z - u.prevPos.z) * drawnAlpha,
        low: y + 0.25,
        high: y + u.height - 0.1,
        radius: u.radius,
      });
    }
    const eye = { x: gfx.camera.position.x, y: gfx.camera.position.y, z: gfx.camera.position.z };
    // The drift of an enemy is followed only while the player moves or turns: the assist never aims on its own.
    const steering = Math.hypot(pad.move.x, pad.move.y) > 0.1 || Math.hypot(pad.look.x, pad.look.y) > 0.1;
    const seen = (t: AimTarget): boolean =>
      sim.collision.lineOfSight(eye, { x: t.x, y: (t.low + t.high) / 2, z: t.z }) || sim.collision.lineOfSight(eye, { x: t.x, y: t.high, z: t.z });
    return aimAssist.step(dt, eye, input.yaw, input.pitch, aimTargets, settings.aimAssist, steering, seen);
  };

  /**
   * Moves the watching on by `dt` seconds and writes its tag. Returns the seat of the team mate the camera rides
   * behind this frame, or null while the camera is the player's own.
   */
  const watchFrame = (dt: number): Seat | null => {
    const team = session.me.team;
    // Only in a match, where there are team mates and a hero comes back: not the yard, a trial or free play.
    const fight = session.mode !== 'practice' && !online?.freePlay && !session.over && !resultShown && !closing;
    mates.length = 0;
    if (fight) {
      for (const seat of session.seats) {
        if (seat === session.me || seat.team !== team) continue;
        const u = seat.unit;
        mates.push({ id: u.id, alive: u.alive, x: u.pos.x, z: u.pos.z });
      }
    }
    const down = fight && !hero.alive && hero.respawnTick >= 0;
    const back = down ? backIn() : 0;
    watched = watch.update(dt, { down, replay: replays.busy, backIn: back, mates, fell: hero.pos });
    const seat = watched === null ? null : (session.seats.find((s) => s.unit.id === watched) ?? null);
    const keys = {
      prev: firstKey(settings.keys, 'alt', true) || 'RMB',
      next: firstKey(settings.keys, 'fire', true) || 'LMB',
      own: firstKey(settings.keys, 'jump', true) || 'Space',
    };
    if (seat) {
      const u = seat.unit;
      watchTag.show({ name: seat.name, hero: seat.hero, body: seat.body, hp: u.hp / u.maxHp, shield: u.shield / u.maxHp, ult: u.hero?.ult ?? 0, alive: u.alive }, back, keys, false);
    } else watchTag.show(null, back, keys, down && watch.ownByChoice && !replays.busy && back >= WATCH.least && mates.some((m) => m.alive));
    return seat;
  };

  /**
   * The working values of a frame that one stage hands to the next (see advance): where the eye stands, how the hero
   * moves, what the camera shows. Kept from frame to frame, so that none is made each frame.
   */
  const cam = { px: 0, feetY: 0, pz: 0, groundSpeed: 0, tread: 0, asleep: false, staged: false, watchedSeat: null as Seat | null, width: 0, height: 0 };

  /**
   * One frame: the rules stepped on, then the eye, the hands, what happened, the sound and the world, the display,
   * and the picture drawn, each a stage below.
   */
  const advance = (rawDt: number): void => {
    const dt = Math.min(0.1, rawDt);
    time += dt;
    // A replay is only for someone watching the match: the menu put up over it takes it away.
    if (!running && replays.busy) replays.stop();
    touch.setSuspended(!running || intro.active || inGameOverlayOpen() || menu.codex.isOpen);
    // The controller: in play it moves, looks and presses; with the menu or Boon Draft up, it navigates cards.
    pad.poll();
    if (boonDraft.isOpen) {
      boonDraft.update(dt);
      boonDraft.stepGamepad({
        left: pad.pressed.has('left') || pad.move.x < -0.6,
        right: pad.pressed.has('right') || pad.move.x > 0.6,
        confirm: pad.pressed.has('a'),
      });
    } else if (running) {
      input.padFrame(dt, padHelp(dt));
      if (touch.isActive) {
        touch.setAimAssistMultiplier(settings.touchAimAssist ? padHelp(dt).slow : 1);
        input.applyTouch(touch.sample());
      }
      input.stepFallbackLook(dt);
    } else {
      menu.padFrame(dt, pad);
    }

    if (campaignVictoryHold > 0) {
      campaignVictoryHold = Math.max(0, campaignVictoryHold - dt);
      if (campaignVictoryHold === 0 && closing && !resultShown && session.over) {
        closing = false;
        finish();
      }
    }
    let simScale = 1;
    if (bossKillSlowMo > 0) {
      bossKillSlowMo = Math.max(0, bossKillSlowMo - dt);
      if (!online && !manualStepping && !settings.reducedMotion && running) {
        simScale = bossKillSlowMo > 0.25 ? 0.26 : 1 - (bossKillSlowMo / 0.25) * 0.74;
      }
    }
    const simDt = dt * simScale;
    const alpha = stepRules(simDt, rawDt);
    drawnAlpha = alpha;
    rumbleFrame();
    moveEye(dt, alpha);
    moveHands(dt);
    tellWhatHappened(dt);
    const worldDt = hearAndMoveWorld(simDt, alpha);
    showDisplay(dt, worldDt, alpha);
    drawPicture(dt);
    watchFrameRate(rawDt);
  };

  /** The rules stepped on to now: here, a tick at a time; online, by the server's world. Says how far into the next tick the picture is. */
  const stepRules = (dt: number, rawDt: number): number => {
    let alpha: number;
    if (online) {
      // Given the true time gone by: the server does not wait for a slow frame.
      alpha = online.spent ? 0 : netFrame(Math.max(0, rawDt), online);
      // A warning in the corner while the connection is the trouble: each match's link is watched afresh.
      if (linkWatched !== online) {
        linkWatched = online;
        linkWatch = new LinkWatch();
      }
      hud.setLink(online.spent || online.lost !== null ? null : linkWatch.read(performance.now(), online.net.stats));
      if (online.lost !== null && !lostShown) {
        lostShown = true;
        // The room moved on to its next match somewhere else: the game follows it there.
        if (online.moveTo && online.net.key && server) void comeBack(online, server, online.moveTo);
        // A dropped link: the server keeps the seat a while, so the game goes back to it by itself.
        else if (online.dropped && online.net.key && server) void comeBack(online, server);
        else showLost(online);
      } else if (!online.spent && performance.now() - seatNotedAt > 5000) {
        // Noted every few seconds, so that a page reloaded mid-match knows its seat is still kept.
        seatNotedAt = performance.now();
        rememberSeat(server ?? '', online.room, online.net.key);
      }
    } else {
      hud.setLink(null);
      // The rules wait while a match opens: nobody moves and its clock does not run.
      if (running && !intro.active) {
        acc += dt;
        let steps = 0;
        while (acc >= DT && steps < 8 && running) {
          tick();
          acc -= DT;
          steps++;
        }
        if (acc >= DT) acc = 0; // Too far behind to catch up; carry on from here.
      }
      alpha = acc / DT;
    }
    return alpha;
  };

  /** The controller shakes with the blows of the frame, if the player wants it to. */
  const rumbleFrame = (): void => {
    if (rumbleOwed > 0.02 && settings.rumble && running) {
      const owed = Math.min(1, rumbleOwed);
      pad.rumble(owed * 1.4, 0.15 + owed * 2, 60 + owed * 220);
    }
    rumbleOwed = 0;
  };

  /** The camera: in the hero's eye, riding a falling star, stood back, over a team mate's shoulder, or on the menu's stage. */
  const moveEye = (dt: number, alpha: number): void => {
    const px = hero.prevPos.x + (hero.pos.x - hero.prevPos.x) * alpha;
    const feetY = hero.prevPos.y + (hero.pos.y - hero.prevPos.y) * alpha;
    const pz = hero.prevPos.z + (hero.pos.z - hero.prevPos.z) * alpha;
    const rise = feetY - lastFeetY;
    lastFeetY = feetY;
    if (running && smoothStep && dt > 0 && Math.abs(rise) / dt > 4 && Math.abs(rise) < 0.7) stepOffset -= rise;
    stepOffset *= Math.exp(-dt * 13);
    if (Math.abs(stepOffset) > 0.8) stepOffset = 0;

    const groundSpeed = Math.hypot(hero.vel.x, hero.vel.z);
    // Each footfall is heard as the eye comes down onto it.
    const tread = treadOf(hero);
    if (gait.step(dt, groundSpeed, HERO_DATA[heroId].moveSpeed, running && hero.grounded && hero.alive, tread)) director.footfall(sound);

    trauma = Math.max(0, trauma - dt * 1.5);
    const rattle = trauma * trauma;
    const shakePitch = rattle * 0.02 * Math.sin(time * 71.3 + 1.7);
    const shakeYaw = rattle * 0.02 * Math.sin(time * 59.1);
    const shakeRoll = rattle * 0.03 * Math.sin(time * 47.7 + 4.1);
    feel.step(dt);
    // The heat of the player's own flame, held at the edges of sight while it pours; the glow of their own drain
    // while it drinks; and the dark at the edges as a foe's drain draws on them.
    if (feel.heat > 0.005) gfx.flash(HEAT, feel.heat);
    else if (feel.drink > 0.005) gfx.flash(DRAIN, feel.drink);
    if (feel.drained > 0.005) gfx.flash(DRAINED, feel.drained);
    // The feel's kick, roll and lens follow the player's screen shake setting, as the shake itself does.
    const kick = feel.pitch * settings.shake;

    // A fallen hero's view sinks to the ground and tips over, and rights itself when they return.
    slump += ((hero.alive ? 0 : 1) - slump) * Math.min(1, dt * (hero.alive ? 30 : 5));
    // Asleep in the barrow, the view goes down into the earth with him, and comes up when he rises.
    const asleep = hero.alive && heroState.stance === 'barrow';
    sunk += ((asleep ? 1 : 0) - sunk) * Math.min(1, dt * (asleep ? 7 : 10));
    // What the eye in the hero's head does with their body, the eye over their shoulder watches the body do: it keeps
    // its height as they fall or sink, and does not bob with their stride.
    const within = 1 - Math.min(1, shoulderView.apart / 0.5);
    const eyeHeight = BODY.eyeHeight * (1 - slump * 0.74 * within) * (1 - sunk * 0.8 * within);

    headNow.x = px;
    headNow.y = feetY + eyeHeight + stepOffset + gait.lift * within;
    headNow.z = pz;
    // On a Starfall Ride the rules hold her where she stood until she lands. The player sees the ride itself:
    // up and over, and down onto the spot they chose, free to look about on the way.
    let riding = 0;
    if (ride) {
      const gone = (sim.tick + alpha - ride.start) / ride.ticks;
      if (gone >= 1 || !hero.alive || !sim.hasEffect(hero, 'phased', 'starfallRide')) {
        ride = null;
      } else {
        riding = Math.sin(Math.PI * Math.max(0, gone));
        ridePath(ride.from, ride.to, Math.max(0, gone), rideAt);
        headNow.x = rideAt.x;
        headNow.y = rideAt.y + eyeHeight;
        headNow.z = rideAt.z;
        gfx.flash(0xff9a4a, 0.22 + riding * 0.14);
      }
    }
    // Focus / aiming charge is updated ahead of shoulderView so OTS aiming tighten and FOV stay locked in step.
    fovKick *= Math.exp(-dt * 7);
    const focusTarget = heroState.charging ? heroState.charge : heroState.targeting ? 0.35 : 0;
    focus += (focusTarget - focus) * Math.min(1, dt * (focusTarget > focus ? 6 : 14));

    if (intro.active && running) opening.lockView();
    const dyn = settings.dynamicCamera ? 1 : 0;
    const roleFrame = ROLE_FRAME[HERO_DATA[heroId].role];
    const strafeSpeed = running && hero.alive ? hero.vel.x * Math.cos(input.yaw) - hero.vel.z * Math.sin(input.yaw) : 0;
    const strafeNorm = Math.max(-1, Math.min(1, strafeSpeed / Math.max(1, HERO_DATA[heroId].moveSpeed)));
    const dashActive = hero.alive && (heroState.dash !== null || heroState.airLock || riding > 0);
    shoulderImpulse.back = roleFrame.back + dyn * ((dashActive ? 0.45 : 0) + feel.ultZoom * 0.55 - focus * 0.45 + feel.shoulderBack * settings.shake);
    shoulderImpulse.side = roleFrame.side + dyn * (strafeNorm * 0.16 + focus * 0.08 + feel.shoulderSide * settings.shake);
    shoulderImpulse.up = roleFrame.up + dyn * (-feel.ultZoom * 0.14 - focus * 0.04 + feel.shoulderUp * settings.shake);
    shoulderImpulse.fov = dyn * ((dashActive ? 4.0 : 0) + feel.ultZoom * 3.0);

    // The eye: in the hero's head, or behind them over their shoulder, short of whatever is behind them there.
    // Fallen, the picture from over the shoulder tips down to the hero on the ground, as the one from their own eyes sinks to it.
    const tipped = Math.max(-1.5, input.pitch - slump * (1 - within) * SHOULDER_VIEW.fallen);
    shoulderView.update(dt, headNow, input.yaw, tipped, viewSize(), sim.collision, shoulderImpulse);
    const outShare = 1 - within;
    const otsRoll = feel.shoulderRoll * outShare * dyn * settings.shake;
    gfx.camera.position.set(shoulderView.eye.x, shoulderView.eye.y, shoulderView.eye.z);
    gfx.camera.rotation.set(tipped + kick + shakePitch, input.yaw + shakeYaw, shakeRoll + slump * 0.42 * within + (feel.roll + gait.roll * within) * settings.shake + otsRoll);
    gfx.camera.updateMatrixWorld();
    // Watching the player's own emote: the eye stands back, and comes back the moment the hero moves or acts.
    if (input.orbit && (!actors.emoting(hero.id) || input.moving() || !hero.alive || !running || ride)) {
      actors.endEmote(hero.id);
      input.orbit = null;
    }
    if (input.orbit) {
      orbitYaw = input.orbit.yaw;
      orbitPitch = input.orbit.pitch;
    }
    standBack += ((input.orbit ? 1 : 0) - standBack) * Math.min(1, dt * (input.orbit ? 3.5 : 8));
    if (standBack < 0.003) standBack = 0;
    // The opening of a match shows the player's own hero among their team, until the camera comes into their eye.
    // From over their shoulder the hero is in the picture all the while, fading as a wall brings the eye up to their head.
    const whole = standBack > 0.03 || (intro.active && intro.dive < 0.55);
    actors.showOwn(whole || shoulderView.bodyShown > 0, whole ? 1 : shoulderView.bodyShown);
    lookingOn = hero.alive && !whole && shoulderView.bodyShown > 0.01;
    document.body.classList.toggle('stood-back', standBack > 0.3);
    if (standBack > 0) placeStoodBack(px, feetY, pz);

    const wantMountFov = hero.alive && homeRunning(hero) ? 5 : 0;
    mountFov += (wantMountFov - mountFov) * Math.min(1, dt * 6);
    gfx.fovOffset = fovKick - focus * 7 + lens + riding * 11 + mountFov + feel.fov * settings.shake + shoulderView.fov * outShare;
    // Down in a match, the camera goes over the shoulder of a team mate once the replay of the fall is over. With
    // the menu up the watching waits where it is.
    const watchedSeat = watchFrame(running ? dt : 0);
    if (watchedSeat) {
      if (watch.cut) watchCam.fresh = true;
      watchCam.follow(watchedSeat.unit, sim.collision, alpha, dt);
      watchCam.aim(gfx.camera);
      gfx.fovOffset = THEATRE.fov - verticalFov(settings.fov);
    }
    // Where on the map, in the corner: the hero the camera rides with, the player's own or the team mate watched.
    const whereUnit = watchedSeat?.unit ?? (hero.alive ? hero : null);
    const here = whereUnit ? placeAt(session.map.places, whereUnit.pos.x, whereUnit.pos.y, whereUnit.pos.z) : null;
    hud.setPlace(here && !intro.active ? { title: placeTitle(here, session.me.team), side: placeSide(here) } : null);
    // The opening of a match takes the camera, and gives it back in the player's eye as play begins.
    if (intro.active && running) opening.frame(dt, shoulderView.out ? shoulderView.eye : { x: px, y: feetY + eyeHeight, z: pz });
    // With the menu or pre-match Champion Select up, the camera leaves the eye to look at the chosen hero standing in the world.
    const staged = !running && (menu.staged || champSelect.isOpen);
    // There the map is a place to stand in, not a match: the ring and the beam of the objective are put away,
    // and so are the other heroes and the effects of their blows, wherever the match left them.
    if (goalVisuals) goalVisuals.group.visible = !staged;
    crowd.visible = !staged;
    fx.scene.visible = !staged;
    if (staged) {
      stage.show(settings.hero, settings.body);
      stage.place(worldShown, groundAt);
    }
    // The line-up of the match's winners stands only while its summary is up.
    if (menu.current !== 'summary') stage.lineUp(null);
    const width = gfx.width, height = gfx.height;
    menu.fit(width, height);
    const stageAcross = champSelect.isOpen ? 0.74 : menu.across(width);
    const stageFov = stage.update(staged, dt, gfx.camera, width / height, stageAcross, menu.dragging);
    if (stageFov !== null) gfx.fovOffset = stageFov - verticalFov(settings.fov);
    if (debugEye) {
      gfx.camera.position.set(...debugEye.at);
      gfx.camera.lookAt(...debugEye.look);
      gfx.camera.updateMatrixWorld();
      gfx.fovOffset = debugEye.fov - verticalFov(settings.fov);
    }
    menu.update(dt);
    // Whoever the effects take to be looking on stands where the picture is drawn from.
    onlooker.team = hero.team;
    onlooker.yaw = input.yaw;
    onlooker.pos.x = gfx.camera.position.x;
    onlooker.pos.y = gfx.camera.position.y;
    onlooker.pos.z = gfx.camera.position.z;
    cam.px = px;
    cam.feetY = feetY;
    cam.pz = pz;
    cam.groundSpeed = groundSpeed;
    cam.tread = tread;
    cam.asleep = asleep;
    cam.staged = staged;
    cam.watchedSeat = watchedSeat;
    cam.width = width;
    cam.height = height;
  };

  /** The hands and weapon in the player's own view. */
  const moveHands = (dt: number): void => {
    const { groundSpeed, tread, asleep, staged } = cam;
    const frameScale = running && dt > 0 ? 1 / (dt * 60) : 0;
    viewState.speed = running ? groundSpeed : 0;
    viewState.pace = paceOf(tread);
    viewState.strafe = running ? hero.vel.x * Math.cos(input.yaw) - hero.vel.z * Math.sin(input.yaw) : 0;
    viewState.grounded = hero.grounded;
    viewState.velY = running ? hero.vel.y : 0;
    viewState.lookDx = input.lookDeltaX * frameScale;
    viewState.lookDy = input.lookDeltaY * frameScale;
    viewState.charging = heroState.charging;
    viewState.charge = heroState.charge;
    viewState.targeting = heroState.targeting;
    viewState.ult = heroState.ult / 100;
    viewState.guard = heroState.stance === 'shield';
    viewState.veiled = hero.alive && heroState.stance === 'veiled';
    input.lookDeltaX = input.lookDeltaY = 0;
    // No arms while the hero is down, rides a falling star or sleeps in the earth. In a beast's shape the hands give way to the back of its head.
    view.setShown(hero.alive && !ride && !asleep && !staged && !debugEye && !replays.showing && standBack < 0.03 && !intro.active && shoulderView.hands, heroState.stance === 'cat' || heroState.stance === 'bear' ? heroState.stance : '');
    // An axe thrown to come back is out of the hand until it is caught, and a planted shield is off the arm.
    const axeAway = primaryForm === 'returningAxe' && sim.projectiles.some((p) => p.kind === 'returningAxe' && p.owner === hero.id);
    const shieldDown = altForm === 'plantedShield' && sim.barriers.some((b) => b.kind === 'plantedShield' && b.owner === hero.id);
    view.setCarried(!axeAway, !shieldDown, primaryForm === 'twinHatchets' ? HATCHET_SIZE : 1);
    // A blow that has just landed holds the arms still in it for a moment.
    view.update(feel.armsDt(dt), viewState, gfx.camera.quaternion);
  };

  /** Everything that happened in the rules since the last frame, handed out (dispatch), and the ultimate let go. */
  const tellWhatHappened = (dt: number): void => {
    // The player's own blows at arm's length are told as they land on screen, not as the swing starts, and the
    // foe each lands on is held still with the arms: see feel/contact.ts.
    for (const ev of contact.sort(pending, hero.id, dt)) dispatch(ev);
    for (const s of contact.stopped) actors.stop(s.unit, s.seconds);
    pending.length = 0;
    // The moment the player's ultimate is spent, it is let go: its name across the screen and the eye thrown wide.
    if (lastUlt >= 99.5 && heroState.ult < 50 && hero.alive && hero.id === lastUltOf) {
      const [deep, light] = HERO_COLORS[heroId];
      feel.ultimate();
      impactHud.ultimate(abilityText(heroId, 'ult', heroState.build).name, deep, light);
      burst(deep, 0.5);
      ultActiveTimer = 4;
    }
    lastUlt = heroState.ult;
    lastUltOf = hero.id;
  };

  /** The sound, the music, the tints at the edges of sight, and the world moved on. Says how far the world moved. */
  const hearAndMoveWorld = (dt: number, alpha: number): number => {
    const { feetY, asleep, watchedSeat } = cam;
    const raidView = session.raidView();
    const hazards = session.hazardSnapshot();
    sound.goal = session.objective;
    director.frame(sound, dt, running, time);
    // Music follows the match: see audio/music.ts for when it plays.
    const fight = session.mode !== 'practice';
    if (fight && entered && !session.over && (running || (online !== null && !online.spent))) matchPlayed += dt;
    combatHeat = Math.max(0, combatHeat - dt * 0.25);
    ultActiveTimer = Math.max(0, ultActiveTimer - dt);
    let intensity = 0;
    if (fight && entered && !session.over) {
      let nearbyFoes = 0;
      let anyUltLocked = false;
      for (const seat of session.seats) {
        const u = seat.unit;
        if (!u.alive) continue;
        if (u.hero?.ultLocked) anyUltLocked = true;
        if (seat.team !== session.me.team) {
          const dx = u.pos.x - hero.pos.x;
          const dz = u.pos.z - hero.pos.z;
          if (dx * dx + dz * dz <= 26 * 26) nearbyFoes++;
        }
      }
      const obj = session.objective;
      const contested = !!(obj && (obj.ring?.contested || obj.cart?.blocked || obj.fires?.some((f) => f.contested) || obj.overtime));
      const goal = Math.max(1, goalOf());
      const ours = session.score[session.me.team] ?? 0;
      const theirs = session.score[1 - session.me.team] ?? 0;
      const lead = Math.max(ours, theirs);
      const closeness = lead > 0 ? Math.max(0, 1 - Math.abs(ours - theirs) / goal) * Math.min(1, lead / (goal * 0.5)) : 0;
      intensity = combatIntensity({ nearbyFoes, combatHeat, contested, ultActive: ultActiveTimer > 0 || anyUltLocked, closeness });
    }
    const bossPhase = raidView?.boss?.alive ? raidView.boss.phase : 0;
    const emberSurgeActive = hazards?.shrine?.status === 'open';
    const lavaRumble = session.map.id === 'crucible' ? 0.65 : session.map.id === 'hewnhollow' ? 0.28 : 0;
    const galeWind = hazards?.galeSurgeActive ? 0.8 : session.map.id === 'harrowmill' ? 0.22 : 0;
    const tidalFlood = hazards?.floodActive ? 0.55 : 0;
    music.setAdaptiveState({
      emberSurge: emberSurgeActive,
      bossPhase,
      overtime: Boolean(session.objective?.overtime),
      downed: !hero.alive,
      hazards: { lavaRumble, galeWind, tidalFlood },
    });
    music.scene({
      menu: !running,
      match: !fight || !entered ? 'none' : session.over ? 'over' : 'on',
      played: matchPlayed,
      closing: fight && closingStretch({ ticksLeft: session.ticksLeft, score: session.score, target: SKIRMISH.target, objective: session.objective }),
      intensity,
    });
    music.frame(dt);

    // Phase-reactive mood lighting (Golden Dusk -> Ember Surge -> Ember Eclipse) with Fog/Darkness Relief support.
    const cmpMood = session.config.campaign ? chapterById(session.config.campaign.chapterId).phaseMoodOverride : 'base';
    const wantPhase: RendererPhaseMood =
      bossPhase === 3 || (raidView?.stage === 'boss' && cmpMood === 'emberEclipse')
        ? 'emberEclipse'
        : bossPhase === 2 || emberSurgeActive || Boolean(session.objective?.overtime) || (raidView?.stage === 'boss' && cmpMood === 'emberSurge')
          ? 'emberSurge'
          : 'base';
    const wantBlend = wantPhase === 'base' ? 0 : 1;
    if (wantPhase !== lastPhaseTarget) {
      lastPhaseTarget = wantPhase;
      phaseMoodBlend = wantPhase === 'base' ? phaseMoodBlend : 0;
    }
    const prevBlend = phaseMoodBlend;
    if (phaseMoodBlend !== wantBlend) {
      const step = dt * 0.55;
      phaseMoodBlend = wantBlend > phaseMoodBlend ? Math.min(wantBlend, phaseMoodBlend + step) : Math.max(wantBlend, phaseMoodBlend - step);
    }
    if (phaseMoodBlend !== prevBlend || settings.fogRelief !== lastFogRelief) {
      lastFogRelief = settings.fogRelief;
      gfx.setPhaseMood(wantPhase, phaseMoodBlend, settings.fogRelief);
    }

    // Two states the player is in, more than sees: walking as mist, and hidden in the shroud.
    if (hero.alive && heroState.stance === 'mist') gfx.flash(0x8fe0b4, 0.42);
    else if (asleep) gfx.flash(0xc9a56a, 0.4);
    else if (hero.alive && heroState.stance === 'veiled') gfx.flash(VEIL, 0.34);
    else if (hero.alive && hero.shield > 0 && sim.tick < vowUntil) gfx.flash(0x8fffe0, 0.3);
    // Kept safe under a friend's Aegis, or her own: warm gold at the edges of sight.
    else if (hero.alive && sim.hasEffect(hero, 'immune', 'aegis')) gfx.flash(HALLOW, 0.2);
    // Standing fast in her own Steadfast Light: gold at the edges of sight for as long as nothing can hurt her.
    else if (hero.alive && sim.hasEffect(hero, 'immune', 'steadfastLight')) gfx.flash(HALLOW, 0.34);
    // Hidden by a friend's Moonless Hour, crowned by Suncrowned, or anointed: each kept at the edges of sight while it lasts.
    else if (hero.alive && sim.hasEffect(hero, 'stealth', 'moonlessHour')) gfx.flash(VEIL, 0.3);
    else if (hero.alive && sim.hasEffect(hero, 'steady', 'suncrowned')) gfx.flash(HALLOW, 0.18);
    else if (hero.alive && sim.hasEffect(hero, 'hot', 'anoint')) gfx.flash(DAWN_RUSH, 0.16);
    // The rogue's blood up: red at the edges of sight while it runs.
    else if (hero.alive && sim.hasEffect(hero, 'haste', 'bloodUp')) gfx.flash(0xff5a4a, 0.16);
    // Braced as iron, or rooted fast: steel, or green, at the edges of sight while it holds.
    else if (hero.alive && sim.hasEffect(hero, 'guard', 'ironhide')) gfx.flash(0xd6e4ff, 0.16);
    else if (hero.alive && sim.hasEffect(hero, 'steady', 'rootfast')) gfx.flash(0xb8f060, 0.16);
    fx.setTarget(heroState.targeting ? heroState.targetPos : null, targetRadius);
    if (watchedSeat) audio.setEar(watchCam.eye.x, watchCam.eye.y, watchCam.eye.z, watchCam.yaw);
    // Over the hero's shoulder, the player still hears from the hero's head, turned as the picture is.
    else if (shoulderView.out && standBack === 0) audio.setEar(headNow.x, ride ? headNow.y : feetY + BODY.eyeHeight, headNow.z, input.yaw);
    else audio.setEar(gfx.camera.position.x, ride ? gfx.camera.position.y : feetY + BODY.eyeHeight, gfx.camera.position.z, input.yaw);
    // The place's own sound is heard from there too (a replay's is held back while it plays).
    sound.ear = watchedSeat ? watchCam.eye : null;

    // A match on a server goes on with the menu up, and is drawn going on behind it.
    const worldDt = running || (online !== null && !online.spent) ? dt : 0;
    world.update(time);
    // Mode-lazy Raid / Hazard / Telegraph / Detonation 3D overlay (0 allocations & 0 GLB fetches outside Raid/active hazards).
    const hasActiveHazards =
      hazards !== null && (hazards.shrine.status === 'open' || hazards.telegraphs.length > 0);
    if (!cam.staged && (raidView !== null || hasActiveHazards || pendingDetonations.length > 0 || raidVisualsActive)) {
      const telegraphs: RaidTelegraphInput[] = [];
      if (raidView) {
        for (const t of raidView.telegraphs) telegraphs.push(t);
      }
      if (hazards) {
        for (const t of hazards.telegraphs) {
          const span = Math.max(1, t.impactTick - t.startTick);
          const progress = t.active ? 1 : Math.max(0, Math.min(1, (hazards.tick - t.startTick) / span));
          telegraphs.push({
            id: t.id,
            shape: t.shape,
            pos: t.pos,
            radius: t.radius,
            progress,
            severity: t.active ? 'high' : 'medium',
          });
        }
      }
      const cmpBoss = session.config.campaign ? chapterById(session.config.campaign.chapterId).boss : null;
      (world as RealWorldVisuals).syncRaidVisuals?.({
        raid: raidView,
        bossStyle: cmpBoss
          ? { archetype: cmpBoss.archetype, accentHex: cmpBoss.accentHex, armorHex: cmpBoss.armorHex, scale: cmpBoss.scale }
          : null,
        shrines: hazards && hazards.shrine.status === 'open' ? [hazards.shrine] : undefined,
        telegraphs,
        detonations: pendingDetonations.length > 0 ? pendingDetonations.splice(0) : undefined,
        foeColor: settings.foeColor,
        friendTeam: session.me.team,
        alpha,
        dt: worldDt,
      });
      raidVisualsActive = raidView !== null || hasActiveHazards;
    }
    for (const body of bodies) body.update(dt);
    dummies?.update(sim, alpha, worldDt, gfx.camera.position);
    actors.update(sim, alpha, worldDt, time, gfx.camera.position);
    // Grass parts around everyone walking through it and lies trodden behind them (see render/trample.ts).
    trample(gfx.renderer, sim.units, alpha, gfx.camera.position, worldDt);
    fx.setViewport(canvas.height, gfx.camera.fov);
    kit.update(sim, alpha, worldDt, time);
    fx.update(sim, alpha, worldDt, time);
    if (lootDrops.count > 0) {
      const picked = lootDrops.update(worldDt, hero.alive ? hero.pos : null, session.over && session.winner === session.me.team);
      for (const { drop } of picked) {
        const addShards = drop.kind === 'ore' ? Math.round(drop.amount * 0.6) : drop.amount;
        const addOre = drop.kind === 'ore' ? Math.max(8, Math.round(drop.amount * 0.4)) : drop.kind === 'chest' ? 35 : 0;
        const xpGain = Math.round(drop.amount * (drop.kind === 'chest' ? 0.85 : 0.45));
        const res = campaignStore.awardFieldDrop(addShards, addOre, xpGain);
        const lv = campaignStore.level();
        campaignHud.setProgress(lv.level, lv.maxLevel ? lv.ascensionFraction : lv.fraction, campaignStore.power(settings.hero).powerScore, lv.ascensionRank);
        campaignHud.showLootToast(drop.label, drop.rarity);
        if (drop.kind === 'chest') {
          const prevCaches = campaignCachesFound;
          if (drop.label.includes('Cache')) campaignCachesFound = Math.min(2, campaignCachesFound + 1);
          dopamineAudio.playCacheFound();
          combo.record('sealBroken');
          burst(0xffcf5c, 0.24);
          if (session.config.campaign) {
            for (const done of campaignStore.recordBounty('cachesOpened', 1)) {
              campaignHud.showLootToast(`Bounty Ready: ${done}!`, 'legendary');
            }
            if (prevCaches < 2 && campaignCachesFound === 2) {
              const expRes = campaignStore.awardFieldDrop(150, 25, 220);
              const expLv = campaignStore.level();
              campaignHud.setProgress(expLv.level, expLv.maxLevel ? expLv.ascensionFraction : expLv.fraction, campaignStore.power(settings.hero).powerScore, expLv.ascensionRank);
              campaignHud.showStaggerBreak('REALM CACHES DISCOVERED!', '+150 SHARDS · +25 ORE · +220 XP', 0xd892ff);
              campaignHud.showLootToast('★ Realm Explorer Bonus: +150 Shards · +25 Ore!', 'mythic');
              dopamineAudio.playComboRankUp(6);
              burst(0xd892ff, 0.42);
              if (expRes.leveledUp) {
                campaignHud.showLevelUp(expRes.newLevel, 1);
                dopamineAudio.playLevelUp();
              } else if (expRes.ascended) {
                campaignHud.showAscensionUp(expRes.ascensionRank);
                dopamineAudio.playLevelUp();
              }
            }
          }
        } else {
          dopamineAudio.playLootPickup(drop.rarity);
        }
        if (res.leveledUp) {
          campaignHud.showLevelUp(res.newLevel, 1);
          burst(0xffcf5c, 0.55);
          dopamineAudio.playLevelUp();
        } else if (res.ascended) {
          campaignHud.showAscensionUp(res.ascensionRank);
          burst(0xff72b8, 0.65);
          dopamineAudio.playLevelUp();
        }
      }
    }
    return worldDt;
  };

  /** The on-screen display: health and abilities, the score, the objective, the scoreboard, names over heads, the wheels. */
  const showDisplay = (dt: number, worldDt: number, alpha: number): void => {
    const { width, height } = cam;
    const raidView = session.raidView();
    const hazards = session.hazardSnapshot();
    const myOath = session.oathState(hero.id);
    hudFrame.hp = hero.alive ? hero.hp : 0;
    hudFrame.maxHp = hero.maxHp;
    hudFrame.shield = hero.shield;
    hudFrame.oathMeter = myOath.meter;
    hudFrame.oathLit = myOath.lit || oaths.lit(session.me.index);
    for (const slot of ['alt', 'q', 'f'] as const) {
      hudFrame.cooldown[slot] = heroState.cooldown[slot] / TICK_RATE;
      hudFrame.cooldownMax[slot] = heroState.cooldownMax[slot] / TICK_RATE;
      hudFrame.chargesMax[slot] = heroState.chargesMax[slot];
      hudFrame.charges[slot] = heroState.charges[slot];
      hudFrame.recharge[slot] = heroState.recharge[slot] / TICK_RATE;
    }
    // The rogue's marked foe put down: her shroud and her step are back at once, and she is told so.
    const renewed = (['q', 'f'] as const).filter((slot) => waitedOf === hero.id && hero.alive && waited[slot] > 0.3 && hudFrame.cooldown[slot] === 0);
    if (renewed.length > 0) {
      hud.renewed(renewed);
      impactHud.tally('Cooldowns reset');
      audio.play('renewed', null, { great: true });
    }
    waited.q = hudFrame.cooldown.q;
    waited.f = hudFrame.cooldown.f;
    waitedOf = hero.alive ? hero.id : -1;
    hudFrame.charging = heroState.charging;
    hudFrame.charge = heroState.charge;
    hudFrame.targeting = heroState.targeting;
    hudFrame.ult = heroState.ult;
    hudFrame.stance = heroState.stance;
    hudFrame.gauge = heroState.gauge;
    hudFrame.timed = onAClock && heroState.gauge > 0;
    hudFrame.rope = hero.alive && hero.grounded && !heroState.climb && liftAt(session.map, hero.pos) >= 0;
    const ward = hero.alive ? wardAt(session.map.wards, hero.pos) : null;
    hudFrame.ward = ward ? (ward.team === hero.team ? 'own' : 'foe') : null;
    hudFrame.oocRegen = hero.alive && Boolean(hero.oocRegen);
    hudFrame.mounted = hero.alive && homeRunning(hero);
    hudFrame.credits = hero.credits ?? 0;
    hudFrame.items = hero.items;
    hudFrame.inSpawn = canOpenStoreNow();
    if (itemStoreUi.isOpen) {
      itemStoreUi.sync({ credits: hero.credits ?? 0, items: hero.items, inSpawn: hudFrame.inSpawn });
    }
    hud.facing(hero.pos.x, hero.pos.z, input.yaw);
    // The eye over the hero's shoulder can see what their own eyes cannot: where a shot of theirs would stop short
    // of what the crosshair rests on, at a corner or a wall beside them, that place is marked.
    let stop: { x: number; y: number } | null = null;
    if (crossRested && lookingOn && running && !intro.active && !replays.showing && shotStop(sim, hero, crossRest, stopAt)) {
      stopAt.project(gfx.camera);
      if (stopAt.z > -1 && stopAt.z < 1) stop = { x: (stopAt.x * 0.5 + 0.5) * width, y: (-stopAt.y * 0.5 + 0.5) * height };
    }
    stopMark.place(dt, stop, width, height);
    blows.watchAssists();
    for (const slot of denials.update(worldDt)) hud.denied(slot);
    hud.update(worldDt, hudFrame);
    oathsTold.watch(worldDt, alpha);
    impactHud.update(worldDt);
    guided.watch(worldDt);
    trials.watch(worldDt);

    // Raid HUD, diegetic 2-word cues, first-60s contextual prompts, Boon Draft, and Touch HUD state.
    if (raidView) {
      raidTopEl?.classList.remove('hidden');
      const surgeSec =
        hazards && hazards.shrine.status === 'open'
          ? Math.max(0, (hazards.shrine.expireTick - hazards.tick) / TICK_RATE)
          : null;
      raidHud.setFrame(buildRaidHudFrame(raidView, surgeSec));
    } else {
      raidTopEl?.classList.add('hidden');
      raidHud.setVisible(running && !intro.active);
    }
    if (running && !intro.active && !resultShown && session.mode !== 'practice' && matchPlayed > 2.5 && matchPlayed <= 60) {
      if (matchPlayed > 3 && !hero.grounded) raidHud.dismissPrompt('jump');
      else if (matchPlayed > 3 && matchPlayed < 10) raidHud.showPrompt('jump', matchPlayed, firstKey(settings.keys, 'jump') || 'SPACE');
      const hasTelegraph = (raidView?.telegraphs.length ?? 0) > 0 || (hazards?.telegraphs.length ?? 0) > 0;
      if (hasTelegraph || (matchPlayed > 14 && matchPlayed < 22)) {
        raidHud.showPrompt('dodge', matchPlayed, firstKey(settings.keys, 'f') || 'F');
      }
      const hasPrimedFoe = sim.units.some((u) => u.alive && u.primer != null && sim.isEnemy(hero, u));
      if (hasPrimedFoe || (matchPlayed > 26 && matchPlayed < 34)) {
        raidHud.showPrompt('detonate', matchPlayed, firstKey(settings.keys, 'q') || 'Q');
      }
    }
    raidHud.update(worldDt, matchPlayed);
    const inCampaignOrRaid = Boolean(session.config.campaign || raidView);
    campaignHud.setVisible(running && !intro.active && inCampaignOrRaid);
    campaignHud.setShowXp(Boolean(session.config.campaign));
    if (inCampaignOrRaid) {
      combo.step(worldDt);
      const comboSnap = combo.snapshot();
      campaignHud.setCombo(comboSnap);
      const styleTier: 0 | 1 | 2 | 3 =
        comboSnap.count > 0 && comboSnap.timerSec > 0
          ? comboSnap.rank === 'OATHBOUND'
            ? 3
            : comboSnap.rank === 'SS'
              ? 2
              : comboSnap.rank === 'S'
                ? 1
                : 0
          : 0;
      view.setStyleTier(styleTier);
      const lv = campaignStore.level();
      campaignHud.setProgress(lv.level, lv.maxLevel ? lv.ascensionFraction : lv.fraction, campaignStore.power(settings.hero).powerScore, lv.ascensionRank);
      if (session.config.campaign && raidView) {
        const cmp = session.config.campaign;
        const ch = chapterById(cmp.chapterId);
        const diffLbl =
          cmp.difficulty === 'mythic' && (cmp.mythicKey ?? 0) > 0
            ? `MYTHIC +${cmp.mythicKey}`
            : cmp.difficulty.toUpperCase();
        const brokenSeals = raidView.seals.filter((s) => s.completed || s.progress >= 1).length;
        const totalSeals = Math.max(1, raidView.seals.length);
        let primary = `Shatter Oath Seals (${brokenSeals}/${totalSeals})`;
        let primaryDone = false;
        if (raidView.stage === 'victory') {
          primary = `${ch.boss.name} Vanquished`;
          primaryDone = true;
        } else if (raidView.stage === 'boss' || raidView.stage === 'extraction') {
          const ph = raidView.boss.phase;
          const roman = ph === 3 ? 'III' : ph === 2 ? 'II' : 'I';
          primary = `Slay ${ch.boss.name} (Ph ${roman})`;
        }
        const saveNow = campaignStore.get();
        const focusBounty =
          saveNow.bounties.find((b) => {
            const tpl = BOUNTY_BY_ID[b.templateId];
            return tpl !== undefined && !b.claimed && b.progress >= tpl.target;
          }) ?? saveNow.bounties[0];
        const bTpl = focusBounty ? BOUNTY_BY_ID[focusBounty.templateId] : undefined;
        const bReady = Boolean(focusBounty && bTpl && focusBounty.progress >= bTpl.target);
        const activeAffixes =
          cmp.difficulty === 'mythic' && (cmp.mythicKey ?? 0) > 0
            ? mythicEscalationFor(cmp.mythicKey ?? 0, ch.index).affixes.map((a) => ({ name: a.name, accent: a.accent }))
            : undefined;
        const chRec = saveNow.chapters[ch.id];
        const effectiveParSec = cmp.bossRush ? Math.max(45, Math.round(ch.starParSec * 0.35)) : ch.starParSec;
        campaignHud.setObjective({
          header: `CH ${ch.index} · ${diffLbl}${cmp.bossRush ? ' · BOSS RUSH' : ''}`,
          primary,
          primaryDone,
          cachesFound: campaignCachesFound,
          cachesTotal: cmp.bossRush ? 0 : 2,
          bountyText: bTpl
            ? bReady
              ? `${bTpl.title} · READY!`
              : `${bTpl.title} (${focusBounty!.progress}/${bTpl.target})`
            : undefined,
          bountyReady: bReady,
          affixes: activeAffixes,
          elapsedSec: matchPlayed,
          parSec: effectiveParSec,
          pbSec: cmp.bossRush ? (chRec?.bestBossRushSec ?? null) : (chRec?.bestTimeSec ?? null),
          bossRush: Boolean(cmp.bossRush),
        });

        // Active Campaign RPG Buff Strip above bottom-left Hero Bar (Phoenix Vow, Sacred Order Sets, Mythic+ tier)
        const buffPills: CampaignBuffPill[] = [];
        if (cmp.power.cheatDeathHpRatio > 0) {
          buffPills.push({
            label: campaignPhoenixUsed ? 'Phoenix Vow · Spent' : 'Phoenix Vow · Ready',
            accent: '#ffcf5c',
            spent: campaignPhoenixUsed,
          });
        }
        for (const s of cmp.power.activeSets) {
          const def = RELIC_SETS[s.setId];
          buffPills.push({
            label: `${s.setId === 'sovereign' ? 'Sovereign' : def.name.split(' ')[0]} ${s.fourPiece ? '4pc' : '2pc'}`,
            accent: def.accent,
          });
        }
        for (const bid of campaignDraftedBoons) {
          const bDef = BOONS[bid];
          if (bDef) buffPills.push({ label: `✦ ${bDef.name}`, accent: '#d292ff' });
        }
        if (cmp.difficulty === 'mythic' && (cmp.mythicKey ?? 0) > 0) {
          buffPills.push({ label: `Mythic +${cmp.mythicKey}`, accent: '#ff5268' });
        }
        campaignHud.setBuffs(buffPills);

        // Diegetic 3D-to-2D Waypoint Compass Beacons for unbroken Oath Seals or active Boss
        const markers: CampaignWaypointMarker[] = [];
        const padX = Math.max(76, width * 0.06);
        const padYTop = Math.max(128, height * 0.17);
        const padYBot = Math.max(88, height * 0.11);
        const projectWaypoint = (id: string, label: string, pos: { x: number; y: number; z: number }, kind: 'seal' | 'boss' | 'cache'): void => {
          const distM = Math.hypot(pos.x - hero.pos.x, pos.z - hero.pos.z);
          wpProj.set(pos.x, pos.y + (kind === 'boss' ? 5.4 : kind === 'cache' ? 1.85 : 2.8), pos.z);
          wpProj.project(gfx.camera);
          const behind = wpProj.z > 1;
          let sx = (wpProj.x * 0.5 + 0.5) * width;
          let sy = (-wpProj.y * 0.5 + 0.5) * height;
          if (behind) {
            sx = width - sx;
            sy = height - padYBot;
            if (Math.abs(sx - width * 0.5) < 150) {
              sx = sx < width * 0.5 ? width * 0.5 - 150 : width * 0.5 + 150;
            }
          }
          const offscreen = behind || sx < padX || sx > width - padX || sy < padYTop || sy > height - padYBot;
          // Suppress on-screen Boss diamond when the Boss is clearly visible in frame (prevents Boss HP bar clutter)
          if (kind === 'boss' && !behind && sx > padX && sx < width - padX && sy > 0 && sy < height) return;
          sx = Math.max(padX, Math.min(width - padX, sx));
          sy = Math.max(padYTop, Math.min(height - padYBot, sy));
          markers.push({ id, label, distM, x: sx, y: sy, kind, offscreen });
        };
        if (raidView.stage === 'seals') {
          raidView.seals.forEach((s, idx) => {
            if (!s.completed && s.progress < 1) {
              projectWaypoint(`seal_${s.id}`, idx === 0 ? 'Seal I' : 'Seal II', s.pos, 'seal');
            }
          });
        } else if (raidView.stage === 'boss' && raidView.boss.alive) {
          projectWaypoint('boss_target', ch.boss.name.split(',')[0]!, raidView.boss.pos, 'boss');
        }
        // Proximity Treasure Compass for discoverable Hidden Oath Caches (38m while exploring Seals, 18m during Boss)
        const cacheSenseRange = raidView.stage === 'seals' ? 38 : 18;
        for (const c of lootDrops.activeCaches()) {
          if (Math.hypot(c.pos.x - hero.pos.x, c.pos.z - hero.pos.z) <= cacheSenseRange) {
            projectWaypoint(`cache_${c.id}`, 'Oath Cache', c.pos, 'cache');
          }
        }
        campaignHud.updateWaypoints(markers);
      } else {
        campaignHud.setObjective(null);
        campaignHud.setBuffs([]);
        campaignHud.updateWaypoints([]);
      }
      campaignHud.update(worldDt);
    }

    const boonOffer = running && !resultShown ? session.boonOffer() : null;
    if (boonOffer && boonOffer.choices.length > 0) {
      const offerKey = boonOffer.choices.join(',');
      if (offerKey !== activeBoonOfferKey) {
        activeBoonOfferKey = offerKey;
        const cmpCh = session.config.campaign ? chapterById(session.config.campaign.chapterId) : null;
        const activeSets = session.config.campaign?.power.activeSets;
        const draftCards = toBoonCards(boonOffer.choices, activeSets);
        const topSet = activeSets?.find((st) => st.fourPiece) ?? activeSets?.[0];
        const setSuffix = topSet
          ? ` · Active Order: ${RELIC_SETS[topSet.setId].name} (${Math.min(4, topSet.count)}/4)`
          : '';
        const draftSubtitle = cmpCh
          ? `${DRAFT_BOSS_HINT[cmpCh.boss.archetype] ?? ''}${setSuffix}`
          : undefined;
        boonDraft.open(
          draftCards,
          (pickedId) => {
            session.pickBoon(pickedId as BoonId);
            activeBoonOfferKey = '';
            if (!campaignDraftedBoons.includes(pickedId as BoonId)) {
              campaignDraftedBoons.push(pickedId as BoonId);
            }
            const pickedCard = draftCards.find((c) => c.id === pickedId);
            if (session.config.campaign) {
              dopamineAudio.playComboRankUp(5);
              if (pickedCard) campaignHud.showLootToast(`Oath Boon: ${pickedCard.title ?? pickedId}!`, 'epic');
            }
            if (running && !debug && !pad.inUse && !touch.isActive && !input.usingDragFallback) input.lock();
          },
          {
            timeoutSec: boonOffer.deadlineSec,
            ...(cmpCh
              ? {
                  kicker: `CHAPTER ${cmpCh.index} · ${cmpCh.boss.name.toUpperCase()} APPROACHES`,
                  heading: 'CLAIM YOUR OATH BOON',
                  subtitle: draftSubtitle,
                }
              : {}),
          },
        );
        if (document.pointerLockElement) document.exitPointerLock();
      }
    } else if (activeBoonOfferKey !== '' && !boonOffer && boonDraft.isOpen && !resultShown) {
      activeBoonOfferKey = '';
      boonDraft.close();
    }
    if (touch.isActive) {
      touch.updateHud({
        ultPct: heroState.ult,
        ultReady: heroState.ult >= 100,
        cooldowns: hudFrame.cooldown,
        isFirstPerson: settings.view === 'eye',
      });
    }

    // On the frame's own clock, so that the result is still said with the menu up after the match.
    watchAnnouncer(dt);
    const yardNow = yardHere();
    const showYardHud = running && !intro.active && !replays.showing && yardNow !== null;
    yardTag.show(showYardHud, yardNow?.yard ?? settings.yard, yardNow?.partner?.name, pad.inUse && pad.kind ? padName(pad.kind, 'menu', true) : 'Esc');
    yardDps.update(time, showYardHud, HERO_DATA[heroId].archetype);
    if (session.mode !== 'practice') {
      const team = session.me.team;
      hud.setScore(session.score[team]!, session.score[1 - team]!, Math.max(0, session.ticksLeft / TICK_RATE));
      hud.setRoster(rosterFaces(session.seats, session.me, (unit) => (online ? online.world.tickOf(unit) : sim.tick)));
      if (!hero.alive && hero.respawnTick >= 0) hud.setFallen(backIn());
    }
    // While a replay is on, the ring, the cart and the draughts are drawn as they were in it.
    if (!replays.showing) draughtVisuals?.update(sim, time);
    liftVisuals?.update(sim, time, worldDt);
    wardVisuals?.update(session.me.team, time);
    // The banners over each gate fly its team's colour as this player sees it.
    world.setSide?.(session.me.team);
    if (!replays.showing) breakVisuals?.update(worldDt, sim, gfx.camera.position, hero.id, session.objective?.cart?.pos ?? null);
    const objective = session.objective;
    if (objective) {
      if (!replays.showing) goalVisuals?.update(objective, session.me.team, worldDt, time);
      // In Ember Run the shrine stands cold until a team lights it, and smoulders as they do.
      // In Ember Run the shrine is cold until it is lit. In Signal Fires its bowl holds the middle fire, drawn in its team's colour instead.
      world.setShrine?.(objective.mode === 'emberRun' && objective.phase === 'kindle' ? (objective.ring ? objective.ring.progress * 0.5 : 0) : objective.fires ? 0 : 1);
      hud.setObjective(told.describe(objective, session.me.team));
    } else hud.setObjective(null);

    // Holding Tab puts up the scoreboard over the match, the way the player keeps playing.
    if (session.mode !== 'practice' && running && !resultShown && (input.active('scores') || debugBoard)) {
      const team = session.me.team;
      const goal = goalOf();
      hud.setBoard({ title: matchTitle(), ours: session.score[team]!, theirs: session.score[1 - team]!, goal: goal > 0 ? `First to ${goal}` : '', rows: tallyRows(false) });
    } else hud.setBoard(null);

    const eye = { x: gfx.camera.position.x, y: gfx.camera.position.y, z: gfx.camera.position.z };
    for (const { unit: held, tag, seat } of tagged) {
      // A seat is asked for its unit each frame: online the match swaps the object for a newer one.
      // A dummy is looked up by its id for the same reason, in free play online.
      const unit = seat ? seat.unit : (sim.unit(held.id) ?? held);
      tag.frozen = sim.isFrozen(unit);
      const seatOathLit = seat !== null && (oaths.lit(seat.index) || session.oathState(unit.id).lit);
      tag.burning = seatOathLit;
      tag.bounty = tag.side === 'foe' && seatOathLit;
      tag.fraction = unit.hp / unit.maxHp;
      tag.shield = unit.shield / unit.maxHp;
      tag.show = false;
      if (!unit.alive) continue;
      if (seat) {
        tag.pos.set(
          unit.prevPos.x + (unit.pos.x - unit.prevPos.x) * alpha,
          unit.prevPos.y + (unit.pos.y - unit.prevPos.y) * alpha + unit.height + 0.34,
          unit.prevPos.z + (unit.pos.z - unit.prevPos.z) * alpha,
        );
        // Friends are always marked, but for the one being watched, who is named below. A foe is marked only while in plain sight.
        tag.show = tag.side === 'friend' ? unit.id !== watched : !sim.isStealthed(unit) && sim.collision.lineOfSight(eye, { x: tag.pos.x, y: tag.pos.y - 0.8, z: tag.pos.z });
      } else {
        // A friendly dummy's bar is always up, with its health to the point under it; a target's only once it is hurt.
        if (tag.count !== undefined) tag.count = `${Math.ceil(unit.hp)}${unit.shield > 0 ? ` +${Math.ceil(unit.shield)}` : ''} / ${unit.maxHp}`;
        else if (unit.hp >= unit.maxHp && !tag.frozen) continue;
        dummies?.headPosition(unit.id, alpha, tag.pos);
        tag.show = sim.collision.lineOfSight(eye, { x: tag.pos.x, y: tag.pos.y - 0.5, z: tag.pos.z });
      }
    }
    // The size read at the top of the frame is used again here: asking the canvas for it after the display has been
    // written to has the browser lay the whole page out there and then, twice more a frame.
    hud.updateWorld(worldDt, gfx.camera, width, height, tagged);
    if (input.wheel && input.wheelKind === 'calls') callsView.point(wheelPick(input.wheel.x, input.wheel.y), input.wheel.x / WHEEL_REACH, input.wheel.y / WHEEL_REACH);
    if (input.wheel && input.wheelKind === 'emotes') emoteWheel.point(emotePick(input.wheel.x, input.wheel.y), input.wheel.x / WHEEL_REACH, input.wheel.y / WHEEL_REACH);
    callsView.update(worldDt, gfx.camera, width, height, hud.sideInset);
    chatView.update(dt);
  };

  /** The picture drawn: a replay's world over the match's while one is on, then the frame itself. */
  const drawPicture = (dt: number): void => {
    const { staged, watchedSeat } = cam;
    // A replay on screen: its own world drawn over the shoulder of whoever it follows, in place of the match's,
    // which goes on underneath, out of sight, and is heard no more until it is back.
    const replaying = replays.frame(dt, time, gfx.camera, canvas.height);
    if (replaying !== wasReplaying) {
      wasReplaying = replaying;
      goalVisuals?.snap();
      hud.setReplaying(replaying);
      fx.setSparksShown(!replaying);
      gfx.viewScene.visible = !replaying;
      heard.match = !replaying;
    }
    if (replaying) {
      crowd.visible = false;
      fx.scene.visible = false;
      gfx.fovOffset = replays.theatre.fov - verticalFov(settings.fov);
      gfx.calm();
      const at = replays.theatre.cameraAt;
      audio.setEar(at.x, at.y, at.z, replays.theatre.cameraYaw);
      audio.setSlowMo(replays.theatre.slowAmount);
    } else {
      audio.setSlowMo(0);
    }

    realEyeMoved(gfx.camera.position, dt);
    // The tints at the edges of sight are about the player's own eye, which the camera has left.
    if (staged || intro.active || watchedSeat) gfx.calm();
    if (drawing && !joining) gfx.render(dt);
    else gfx.fade(dt);
  };

  /** The frame rate, counted for the note on how smoothly a match ran, and the picture quality stepped down if it is struggling. */
  const watchFrameRate = (rawDt: number): void => {
    fpsFrames++;
    fpsTime += rawDt;
    if (fpsTime >= 0.5) {
      const fps = fpsFrames / fpsTime;
      if (running && !document.hidden && session.config.mode !== 'practice' && !resultShown) {
        if (ran.seconds === 0) Object.assign(ran, { quality: settings.quality, chosen: !settings.autoQuality });
        ran.frames += fpsFrames;
        ran.seconds += fpsTime;
        if (fps < 30) ran.slow += fpsTime;
      }
      const netStats = online && !online.spent && online.lost === null ? online.net.stats : null;
      hud.setFps(
        settings.showFps ? fps : null,
        netStats ? netStats.pingMs : null,
        netStats ? { lossPct: netStats.lossPct, jitterMs: netStats.jitterMs } : null,
      );
      if (running && settings.autoQuality && !document.hidden) {
        const lighter = autoQuality.judge(settings.quality, fps, fpsTime);
        if (lighter) {
          settings.quality = lighter;
          applyQuality(lighter);
          saveSettings(settings);
          menu.showQuality(lighter);
          hud.notice(`Picture quality set to ${QUALITY_NAMES[lighter]} to keep things smooth. You can change it in the menu (Esc).`, 7);
        }
      }
      fpsFrames = 0;
      fpsTime = 0;
    }
  };

  /**
   * Frames in a row that ended in a fault, and when the first of them was. One lost frame is a blink. But the same
   * fault every frame used to leave the picture stuck for good, with nothing said and nothing to do but reload
   * the page: now, after a second of it, the sitting is closed and the menu says so, where Play starts a new one.
   */
  let faultyFrames = 0, faultySince = 0;
  /**
   * While a menu is up, the bots' route map for the match chosen there (or the practice yard's, for its sparring
   * partner) is worked out a few milliseconds a frame. Worked out all at once when Play was pressed, it held the page
   * still for half a second to a second, with nothing on the screen to say why. Play pressed before it is done
   * finishes what is left (navFor). Given up after a fault, which the match meets again when it asks for the routes.
   */
  let routesFault = false;
  /** Milliseconds of each drawn menu frame given to it: the yard's takes a few seconds of menu this way, a map's longer. */
  const ROUTES_AHEAD_MS = 4;
  const routesAhead = (): void => {
    if (running || routesFault || settings.mode === 'online') return;
    const map = placeOf(settings);
    if (navBuilt(map)) return;
    try {
      navAhead([map], ROUTES_AHEAD_MS);
    } catch (error) {
      routesFault = true;
      console.warn("Could not work out the bots' routes ahead:", error);
    }
  };
  /** With a menu over the game, some of the screen's refreshes go undrawn (see pace.ts). */
  const pacer = new MenuPacer();
  const frame = (now: number): void => {
    requestAnimationFrame(frame);
    if (!pacer.due(now, !running)) return;
    const dt = (now - last) / 1000;
    last = now;
    routesAhead();
    try {
      advance(dt);
      faultyFrames = 0;
    } catch (error) {
      if (++faultyFrames === 1) {
        faultySince = now;
        notes.fault(error, 'frame');
        // Told once for each run of faults, as any uncaught fault is, rather than at every frame.
        setTimeout(() => {
          throw error;
        }, 0);
      }
      if (faultySince >= 0 && now - faultySince > 1000) {
        // Once: if frames still fail in the fresh sitting behind the menu, there is no more to be done from here.
        faultySince = -1;
        try {
          leave();
          toMenu();
          menu.setFoot('Something went wrong in that match, so it was closed. Play starts a new one.', true);
        } catch (worse) {
          console.error(worse);
        }
      }
    }
  };

  // An online match is only joined when Play is pressed. Until then the practice yard stands behind the menu.
  begin(settings.mode === 'online' ? { ...chosen(), mode: 'practice' } : chosen());
  fx.prewarm();
  kit.prewarm();
  // Every shader the first pictures need, built side by side before the first of them is drawn (see
  // GameRenderer.prepare). Shaders are made for the light they are drawn in, so the sky's light is waited for,
  // though not for long: a shader built later is only built in the old way, one at a time.
  menu.loadStep('Preparing the picture', 0.9);
  await Promise.race([worldLit, new Promise((resolve) => setTimeout(resolve, 3000))]);
  await gfx.prepare().catch((error: unknown) => console.warn('Could not build the shaders ahead:', error));

  menu.loadStep('Ready', 1);
  const knownReadyDeeds = new Set<string>(
    campaignStore
      .deeds()
      .filter((d) => d.ready)
      .map((d) => d.def.id),
  );
  const syncCampaignBadges = (): void => {
    const counts = campaignStore.badgeCounts();
    menu.setCampaignBadges(counts.campaign, counts.forge);
    // Celebrate newly completed Oath Deeds live when unlocked!
    for (const d of campaignStore.deeds()) {
      if (d.ready && !knownReadyDeeds.has(d.def.id)) {
        knownReadyDeeds.add(d.def.id);
        if (running && session.config.campaign) {
          campaignHud.showLootToast(`★ Oath Deed Ready: ${d.def.title}!`, 'legendary');
          dopamineAudio.playCacheFound();
        }
      } else if (!d.ready && knownReadyDeeds.has(d.def.id)) {
        knownReadyDeeds.delete(d.def.id);
      }
    }
    const s = campaignStore.get();
    const lv = campaignStore.level();
    const sagaNow = campaignStore.saga();
    const pw = campaignStore.power(settings.hero);
    // Reflect active 2pc/4pc Sacred Relic Order (or Weapon Hearth Rune) & Sovereign Victor / Ascension Halo onto the 3D hero stage!
    const topSet = pw.activeSets.find((st) => st.fourPiece) ?? pw.activeSets[0] ?? null;
    const weaponRune = equippedRelicMap(s).weapon?.inscription;
    if (topSet) {
      const accentHex = Number.parseInt(RELIC_SETS[topSet.setId].accent.replace('#', ''), 16);
      stage.setRelicOrder(Number.isFinite(accentHex) ? accentHex : null, topSet.fourPiece);
    } else if (weaponRune) {
      const accentHex = Number.parseInt(RELIC_INSCRIPTIONS[weaponRune].accent.replace('#', ''), 16);
      stage.setRelicOrder(Number.isFinite(accentHex) ? accentHex : null, false);
    } else {
      stage.setRelicOrder(null, false);
    }
    stage.setSovereignPrestige(sagaNow.sovereignSlain, lv.ascensionRank);
    const campaignCodexMastery: Partial<Record<HeroId, number>> = {};
    for (const hid of HERO_IDS) {
      const hm = campaignStore.heroMastery(hid);
      campaignCodexMastery[hid] = hm.xp;
    }
    menu.setCodexProgress({
      heroMasteryPoints: campaignCodexMastery,
      raidCoopClears: Math.max(codexRaidStats.raidCoopClears, s.bossesSlain),
      raidPvpveClears: codexRaidStats.raidPvpveClears,
      highestBossPhase: Math.max(
        codexRaidStats.highestBossPhase,
        sagaNow.sovereignSlain ? 3 : s.bossesSlain > 0 ? 2 : 0,
      ) as 0 | 1 | 2 | 3,
    });
    menu.refreshHeroCampaign();
    menu.setTitleCampaign('Play', null);
  };
  campaignStore.onChange(syncCampaignBadges);
  menu.setHeroCampaignProvider((heroId) => {
    const s = campaignStore.get();
    const m = campaignStore.heroMastery(heroId);
    const pw = campaignStore.power(heroId);
    const topSet = pw.activeSets.find((st) => st.fourPiece) ?? pw.activeSets[0] ?? null;
    const def = topSet ? RELIC_SETS[topSet.setId] : null;
    const recId = HERO_RECOMMENDED_ORDER[heroId];
    const recDef = RELIC_SETS[recId];
    const recMatched = pw.activeSets.some((st) => st.setId === recId || st.setId === 'sovereign');
    const claimables = claimableHeroMasteryOf(s, [heroId]);
    const claimableRank = claimables.length > 0 ? claimables[0]!.milestone.rankRequired : null;
    return {
      rank: m.rank,
      title: m.title,
      clears: m.clears,
      fraction: m.fraction,
      bonusLabel: m.powerBonusPct > 0 ? `+${m.powerBonusPct}% PWR · +${m.hpBonus} HP` : null,
      orderLabel: def && topSet ? `${def.name} ${Math.min(4, topSet.count)}/4` : null,
      orderAccent: def?.accent ?? null,
      recommendedOrderName: recDef.name,
      recommendedOrderAccent: recDef.accent,
      recommendedMatched: recMatched,
      claimableRank,
    };
  });
  menu.setCareerCampaignProvider(() => {
    const s = campaignStore.get();
    if (!campaignStore.hasProgress()) return '';
    const lv = campaignStore.level();
    const pw = campaignStore.power();
    const saga = campaignStore.saga();
    const mr = campaignStore.mythicRating();
    const rush = campaignStore.bossRushSummary();
    const rushTimeStr = rush.rushedCount > 0 ? `${Math.floor(rush.totalSec / 60)}:${String(rush.totalSec % 60).padStart(2, '0')}` : null;
    const stars = campaignStore.stars();
    const cleared = saga.chaptersCleared;
    const deedsDone = saga.deedsCompleted;
    const goldPars = CAMPAIGN_CHAPTERS.filter((ch) => {
      const rec = s.chapters[ch.id];
      return Boolean(rec && rec.clears > 0 && rec.bestTimeSec !== null && rec.bestTimeSec <= ch.starParSec * 0.7);
    }).length;
    const topSet = pw.activeSets.find((st) => st.fourPiece) ?? pw.activeSets[0] ?? null;
    const setDef = topSet ? RELIC_SETS[topSet.setId] : null;
    const crownTag = saga.sovereignSlain ? `<span class="saga-crown">&#9733; Sovereign Victor &middot; Saga ${saga.percent}%</span>` : `<span class="cr-cmp-order" style="--cc-c:#f2c160">Saga ${saga.percent}%</span>`;
    const orderTag = setDef && topSet ? `<span class="cr-cmp-order" style="--cc-c:${setDef.accent}">&#9733; ${setDef.name} ${Math.min(4, topSet.count)}/4</span>` : '';
    return `<section class="cr-cmp" aria-label="Chronicles Campaign Record">
      <div class="cr-cmp-head"><h3>Chronicles of the Ashen Crown</h3><div style="display:flex;gap:0.45em;align-items:center;flex-wrap:wrap">${crownTag}${orderTag}</div></div>
      <div class="cr-cmp-grid">
        <div class="cr-tile"><b>${lv.ascensionRank > 0 ? `Lv ${lv.level} · ★${lv.ascensionRank}` : `Lv ${lv.level}`}</b><span>${lv.ascensionRank > 0 ? 'Sovereign Ascension' : 'Campaign Level'}</span><i>Power ${pw.powerScore}</i></div>
        <div class="cr-tile"><b>${cleared}/12</b><span>Chapters Cleared</span><i>${stars}/36 ★ · ${goldPars} Gold Par</i></div>
        <div class="cr-tile"><b>${s.bossesSlain}</b><span>Bosses Slain</span><i>${rush.rushedCount > 0 ? `⚡ ${rush.rushedCount}/12 Rush (${rushTimeStr})` : `${s.totalKills.toLocaleString()} Vanguard`}</i></div>
        <div class="cr-tile"><b>${s.highestCombo}</b><span>Peak Style Hits</span><i>${deedsDone}/${OATH_DEEDS.length} Deeds</i></div>
        <div class="cr-tile"><b>${mr.rating > 0 ? mr.rating.toLocaleString() : s.mythicKeyUnlocked > 0 ? `+${s.mythicKeyUnlocked}` : '—'}</b><span>${mr.rating > 0 ? mr.title : 'Mythic+ Key'}</span><i>${mr.rating > 0 ? `Best M+${mr.bestKey} · ${s.bountiesCompleted} Bounties` : `${s.bountiesCompleted} Bounties`}</i></div>
      </div>
    </section>`;
  });
  menu.setReady('Play');
  syncCampaignBadges();
  hud.setShown(false);
  showAction();
  // The picture held up while the game loaded gives way once the hero and initial world textures are ready.
  void Promise.race([
    Promise.all([stage.ready, whenWorldTexturesReady(1800)]),
    new Promise((resolve) => setTimeout(resolve, 6000)),
  ]).then(() =>
    requestAnimationFrame(() => requestAnimationFrame(() => menu.worldShown())),
  );
  // With ?manual the play-test robot turns the crank itself, one frame at a time.
  const manual = debug && params.has('manual');
  if (manual) advance(0);
  else requestAnimationFrame(frame);

  if (debug) {
    // A handle for automated play-testing: drive the hero without a real mouse.
    (window as unknown as Record<string, unknown>).__oathfire = {
      get sim() { return sim; },
      get hero() { return hero; },
      get session() { return session; },
      get online() { return online; },
      get actors() { return actors; },
      get world() { return world; },
      get guide() { return guided.current; },
      get breakables() { return breakVisuals; },
      watch,
      get watched() { return watched; },
      get trial() { return trials.current; },
      trialCard,
      intro,
      replays,
      gfx, input, pad, hud, impactHud, raidHud, boonDraft, itemStoreUi, championOverlay, champSelect, campaignHud, campaignStore, lootDrops, touch, menu, stage, fx, decals, feel, kit, audio, music, settings, builds, challenges, subtitles, account, THREE, view, props, guideCard, yardDps, whenWorldTexturesReady,
      oaths, medal,
      lens(degrees: number) { lens = degrees; },
      /** Stands a hero body in the world, for pictures. */
      async stand(classId: string, body: Body, x: number, y: number, z: number, yaw = 0, clip = 'idle') {
        const model = await loadHero(classId, body, 'full');
        model.root.position.set(x, y, z);
        model.root.rotation.y = yaw;
        model.play(clip, 0);
        gfx.scene.add(model.root);
        bodies.push(model);
        return model.clips;
      },
      /** Starts a new sitting, and waits for every hero's body to arrive. */
      async begin(config: SessionConfig) {
        const { build } = config;
        const game = config.game ?? 'skirmish';
        Object.assign(settings, {
          mode: config.mode,
          hero: config.hero,
          body: config.body,
          difficulty: config.difficulty ?? settings.difficulty,
          game,
          map: isRaidGame(game) ? DEFAULT_RAID_MAP : (config.map ?? settings.map),
        });
        // A build asked for here becomes the player's own choice, so that Play carries on with it. In a match
        // the forms must be earned, or the page opened with ?unlock=all.
        for (const slot of ABILITY_SLOTS) if (build?.[slot] !== undefined) builds.choose(config.hero, slot, formsOf(config.hero, slot)[build[slot]] ?? '');
        if (config.mode !== 'online') begin(config);
        else if (!(await join(config))) throw new Error('Could not join the match server.');
        await Promise.all([actors.ready, armsReady, props.ready, dummies?.ready, whenWorldTexturesReady(2400)]);
      },
      play,
      pause() { setRunning(false); },
      previewLoading(chapterId: string, difficulty: CampaignDifficulty = 'heroic', mythicKey = 0) {
        const ch = chapterById(chapterId);
        menu.loading(
          loadingFor(
            {
              mode: 'skirmish',
              game: 'raid',
              hero: settings.hero,
              body: settings.body,
              campaign: { chapterId, difficulty, mythicKey, power: campaignStore.power(settings.hero) },
            },
            `Raising ${ch.realmName}`,
          ),
        );
      },
      cmd(c: Partial<InputCmd>) { debugCmd = c; },
      /** Holds the scoreboard up, or lets it go. */
      board(on: boolean) { debugBoard = on; },
      place(x: number, y: number, z: number, yaw = 0, pitch = 0) {
        hero.pos = { x, y, z }; hero.prevPos = { x, y, z }; hero.vel = { x: 0, y: 0, z: 0 };
        debugCmd = { ...debugCmd, yaw, pitch }; input.setView(yaw, pitch);
        stepOffset = 0;
      },
      quality(q: Quality) { settings.quality = q; applyQuality(q); },
      /** Puts the camera somewhere for a picture of the world, or back in the eye with null. */
      eye(at: [number, number, number] | null, look: [number, number, number] = [0, 0, 0], fov = 50) { debugEye = at ? { at, look, fov } : null; },
      /** Stands the hero behind the menu on a spot of the world shown, to try it out for pictures. */
      stageAt(at: [number, number, number], from: number) { stage.place(worldShown, groundAt, { at, from }); },
      frames(n: number, dt = 1 / 60) {
        const gl = gfx.renderer.getContext();
        const px = new Uint8Array(4);
        for (let i = 0; i < n; i++) {
          advance(dt);
          // Wait for the graphics card, so a slow machine cannot build up a queue.
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        }
      },
      /** Plays on without drawing: the rules, the bots and every effect move, and nothing is put on screen. */
      skip(n: number, dt = 1 / 60) {
        drawing = false;
        for (let i = 0; i < n; i++) advance(dt);
        drawing = true;
      },
      info() { return gfx.renderer.info.render; },
      /** The player makes a team call, as from the call wheel or a ping. */
      call(call: CallId, at: { x: number; y: number; z: number } | null = null, unit: number | null = null) {
        calls.make(call, at, unit);
      },
      /** Has the seat numbered `index` make a team call, as though it came from them (or the server). */
      teamCall(index: number, call: CallId, o: { at?: { x: number; y: number; z: number } | null; unit?: number | null; charge?: number | null } = {}) {
        const seat = session.seats.find((x) => x.index === index);
        if (seat) calls.heard(seat, call, o);
      },
      callsView,
      chatView,
      /** Makes an emote, as the emote wheel would. */
      emote(id: EmoteId) { makeEmote(id); },
      get standBack() { return standBack; },
      /** The eye over the hero's shoulder, and the view changed as the wheel, the key or the Settings page would. */
      shoulderView,
      setView(next: View) { setView(next); },
      turnView(by: number) { input.onView(by); },
    };
    if (!params.has('menu')) play();
  }
};

/** Kept once the game stands ready behind its title, and broken if it could not start. */
export const ready: Promise<void> = start();
ready.catch((err: unknown) => {
  console.error(err);
  notes.fault(err, 'start');
  // Plain words for the player, with the browser's own account folded away beneath them (boot/notice.ts).
  showNotice(is3dFailure(err) ? 'no3d' : 'failed', { detail: String((err as Error | null)?.stack ?? err) });
});
