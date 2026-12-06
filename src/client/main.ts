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

import '@fontsource/cinzel/latin-700.css';
import '@fontsource/alegreya-sans/latin-500.css';
import '@fontsource/alegreya-sans/latin-700.css';
import '@fontsource/alegreya-sans/latin-800.css';
import * as THREE from 'three';
import { ABILITY_SLOTS, type AbilitySlot, BODY, type Body, DT, HERO_DATA, HERO_IDS, type HeroId, PYROMANCER, STANDARD_BUILD, TICK_RATE, abilityText, formOf, formsOf, heroName } from '../sim/data';
import type { FriendlyDummy, MapDef } from '../sim/map';
import { MATCH_MAPS } from '../sim/maps';
import { liftAt } from '../sim/lifts';
import { wardAt } from '../sim/wards';
import { titleName } from '../sim/mastery';
import { sameCard } from '../sim/card';
import { YARD } from '../sim/maps/yard';
import { type Place, placeAt, placeTitle, placeWords } from '../sim/places';
import { EMBER_RUN, type ObjectiveEvent, type ObjectiveView, homeFires, running as homeRunning } from '../sim/modes';
import { initPhysics } from '../sim/physics';
import { type CallId, CallLimiter } from '../sim/calls';
import { BTN, type HeroState, type InputCmd, type SimEvent, type Unit } from '../sim/types';
import { CLIMB, GameAudio, type SoundState } from './audio/audio';
import { type SoundContext, SoundDirector } from './audio/director';
import { Music, closing as closingStretch } from './audio/music';
import type { SoundName } from './audio/recipes';
import { readSave, writeSave } from '../sim/net/firestore';
import { Account, rememberedAccount } from './account/account';
import { FIREBASE_CONFIG } from './account/firebase';
import { firebaseSigner } from './account/signer';
import { Builds, accountKey, browserKeeper } from './builds/store';
import { Challenges, type ChallengeNews } from './challenges/store';
import { WEEKLY } from './challenges/challenges';
import { SEASON, type SeasonChange, addPoints, matchPoints, newSeasonSave, seasonAt, seasonFrom, seasonText } from '../sim/season';
import { CHORUSES, DAWN_RUSH, DRAIN, DRAINED, Feel, HALLOW, HEAT, VEIL, type FeelContext } from './feel/feel';
import { Bulwark, heldWords } from './feel/guard';
import { Contact } from './feel/contact';
import { Gait, paceOf, treadOf } from './feel/gait';
import { StormTally, stormWords } from './feel/storm';
import { UltTally } from './feel/ults';
import { type FeedHero, type FireMark, Hud, type HudFrame, type ObjectiveFrame, type ResultRow, type TagFrame } from './hud/hud';
import { rosterFaces } from './hud/roster';
import { type Blow, Denials, type DenySlot, FIRST_BEAT, SECOND_BEAT, countAt, recapOf } from './hud/cues';
import { showCrosshair } from './hud/crosshair';
import { GuideCard } from './guide/card';
import { Guide, type GuideNames, type GuideSight, type GuideSlot, guideState, keepGuideState, ultReadyText } from './guide/guide';
import { TrialCard } from './trials/card';
import { MatchIntro } from './intro/intro';
import type { IntroHero } from './intro/overlay';
import { planFor } from './intro/shots';
import { seenSight } from './intro/sight';
import { TRIALS } from './trials/heroTrials';
import { type Group, MEDAL_NAMES, TrialRun, groupsOf, medalFor, showTime } from './trials/trials';
import type { TrialResult } from './trials/view';
import { GAME_CARDS, type LoadingInfo, MAP_CARDS, Menu, type PauseInfo, duelName, levelName, whereText } from './menu/menu';
import { Stage } from './menu/stage';
import { HERO_COLORS } from './hud/icons';
import { ImpactHud } from './hud/impact';
import { AimAssist, type AimHelp, type AimTarget, NO_HELP } from './aim';
import { Input, WHEEL_REACH } from './input';
import { firstKey, padName, showPadKeys } from './keys';
import { YardPanel, YardTag } from './practice/panel';
import { Announcer, type AnnouncerLine, type FirePlace, MatchWatch, newsLine, streakLine } from './audio/announcer';
import { Pad } from './pad';
import { BotChatter, CALL_SHOWN, PING_REACH, type PingFoe, type PlayerSight, WHEEL, callLine, callText, pingAim, wheelLabel, wheelPick } from './calls/team';
import { CallsView, callIcon } from './calls/view';
import { ChatView } from './chat/view';
import { EmoteWheel, emotePick } from './emotes/wheel';
import { EMOTE_VIEW } from './emotes/view';
import { EmoteLimiter, type EmoteId } from '../sim/emotes';
import { Subtitles } from './hud/subtitles';
import { serverAddress } from './match/address';
import { OnlineSession } from './match/online';
import type { NextPlace, RoomLevel, SeatNote } from '../sim/net/protocol';
import { FIRST_MAP, type HeroAsk, SKIRMISH, type Seat, Session, type SessionConfig, type Sitting, placeOf } from './match/session';
import { navAhead, navBuilt } from '../../server/bots/nav';
import { NetClient, type PickAsk, Refused } from './net/client';
import { LinkWatch } from './net/linkWatch';
import { LOOKOUT, Lookout } from './net/lookout';
import { forgetSeat, recallSeat, rememberSeat } from './net/rejoin';
import { Actors, HATCHET_SIZE } from './render/actors';
import { DummyVisuals } from './render/dummies';
import { Effects, ridePath } from './render/fx';
import { Replays } from './replay/replays';
import { Shoulder } from './replay/shoulder';
import { THEATRE, gateAudio } from './replay/theatre';
import { WatchTag } from './watch/tag';
import { type Mate, WATCH, Watch } from './watch/watch';
import { type HeroModel, loadHero } from './render/heroModel';
import { KitFx } from './render/kitFx';
import { DEFAULT_MOOD, MOODS } from './render/mood';
import { DraughtVisuals } from './render/draughts';
import { type BreakKind, type BreakSpot, Breakables, openBy, placeBreakables } from './render/breakables';
import { LiftVisuals } from './render/lifts';
import { WardVisuals } from './render/wards';
import { ObjectiveVisuals } from './render/objective';
import { realEyeMoved } from './render/real';
import { GameRenderer } from './render/renderer';
import { ViewModel, type ViewState } from './render/viewmodel';
import { type Burner, OathFlames } from './oath/flames';
import { OathMedal } from './oath/medal';
import { type OathNews, Oaths, presence } from './oath/oath';
import { type LadderChange, type LadderOutcome, ladderFrom, ladderText, newLadder, nextMatch, recordMatch } from './ladder/ladder';
import { type BoutOutcome, type GauntletChange, type GauntletSave, facing, gauntletFrom, gauntletText, newGauntlet, nextBout, recordBout } from '../sim/gauntlet';
import { boutTitle } from './gauntlet/view';
import { type MatchedChange, matchedAfter, matchedStart, nearestSetting } from './match/matched';
import { levelWords } from './matched/view';
import { LAST_STAND, type LastStandEvent, type LastStandView, lastStandFrom, lastStandText, recordRun } from '../sim/laststand';
import { type StandRun, standHeroText, waveWords } from './laststand/view';
import { cardInfo, myCard } from './card/choice';
import { MATCH_ONLY } from './match/arena';
import { duelSize, isObjective } from '../sim/net/arena';
import { YARD_PROPS, underProp } from './match/props';
import { YardProps } from './render/props';
import { siteFor } from './render/site';
import { trample } from './render/trample';
import { buildWorld } from './render/world';
import type { WorldVisuals } from './render/yard';
import { GAMES, type Game, HOSTED, type Mode, QUALITY, type Quality, isRoomGame, loadSettings, playable, saveSettings, verticalFov, widestOf } from './settings';
import { MenuPacer } from './pace';
import { setFoeColor } from './teamColors';
import type { WorldView } from './world';

const QUALITY_NAMES: Record<Quality, string> = { low: 'Low', medium: 'Medium', high: 'High' };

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

const start = async (): Promise<void> => {
  const settings = loadSettings();
  const params = new URLSearchParams(location.search);
  const debug = params.has('debug');
  // For trying it out: how many seconds a connection to the match server is kept before moving to a fresh one.
  const renewSeconds = Number(params.get('renew'));
  const renewAfter = debug && renewSeconds > 0 ? renewSeconds * 1000 : undefined;
  const forced = params.get('quality');
  if (forced === 'low' || forced === 'medium' || forced === 'high') {
    settings.quality = forced;
    settings.autoQuality = false;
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
  if (askedMap && MATCH_MAPS[askedMap]) settings.map = askedMap;
  if (!MATCH_MAPS[settings.map]) settings.map = FIRST_MAP;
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
  // The day's challenges and the week's, and where the player stands on them in this browser.
  const challenges = new Challenges(keeper);

  const audio = new GameAudio();
  audio.setVolume(settings.volume * settings.effects);
  audio.setVoices(settings.voices);
  audio.setAnnouncer(settings.announcer);
  // The crosshair and the enemy's colour as the player has them, before anything is drawn.
  showCrosshair(settings);
  setFoeColor(settings.foeColor);
  /** False while a replay is on: the match's own sounds are held back, and the replay's heard instead. */
  const heard = { match: true };
  const director = new SoundDirector(gateAudio(audio, () => heard.match));
  const music = new Music();
  music.setVolume(settings.volume, settings.music);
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
  let guideAsked: (what: 'play' | 'skip' | 'hide') => void = () => {};
  let trialAsked: (what: 'start' | 'again' | 'stay' | 'list', hero: HeroId) => void = () => {};
  const ui = document.getElementById('ui')!;
  const hud = new Hud(ui, settings);
  // The player's heart under the red beat at low health, its second knock behind the first, both on the beat (cues.ts).
  hud.onHeartbeat = (depth, period) => {
    if (!settings.heartbeat) return;
    const gain = 0.55 + depth * 0.45;
    audio.play('heart.lub', null, { gain, delay: FIRST_BEAT * period });
    audio.play('heart.dub', null, { gain: gain * 0.8, delay: SECOND_BEAT * period });
  };
  // The guided first match's list sits over the display and under the menu.
  const guideCard = new GuideCard(ui);
  // So does a hero trial's.
  const trialCard = new TrialCard(ui);
  // The opening of a match against bots: the sweep over the map, both teams, and the dive into the eye.
  const intro = new MatchIntro(ui);
  const menu = new Menu(ui, settings, {
    onPlay: () => play(),
    onGuide: (what) => guideAsked(what),
    onTrial: (what, id) => trialAsked(what, id),
    onResume: () => resume(),
    onLeave: () => leave(),
    onSpin: (by) => spin(by),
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
      if (online && !online.spent && online.lost === null && isRoomGame(game)) online.askNext(game, map);
    },
    onUi: (what) => {
      // A press is a click, so sound and music may start from it. Pointing at something is not.
      if (what !== 'hover') {
        audio.start();
        music.start();
      }
      if (what === 'rank') audio.play('oath.lit', null, { great: true });
      else audio.play(what === 'hover' ? 'ui.hover' : what === 'pick' ? 'ui.pick' : 'ui.press');
    },
    onAccount: (what) => void (what === 'in' ? account?.signIn() : what === 'out' ? account?.signOut() : account?.prepare()),
  }, builds, challenges);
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
  const yardTag = new YardTag(ui);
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
        onView: (view) => menu.setAccount(view),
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
  // The look of the world. A different one can be tried with ?mood= while the choice is open.
  const mood = MOODS[params.get('mood') ?? ''] ?? DEFAULT_MOOD;
  gfx.setMood(mood);
  // A game controller, if one is used: it plays as the keys and mouse do, and finds its way round the menus.
  const pad = new Pad();
  const input = new Input(canvas, settings, pad);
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
  view.setMood(mood);

  // The racks, stalls, cart, well and statues that stand about the Proving Yard, in practice and in a skirmish alike.
  const props = new YardProps(YARD_PROPS);
  gfx.scene.add(props.group);
  // The hero chosen in the menu, standing in the world while the menu is up.
  const stage = new Stage(gfx.scene);
  stage.show(settings.hero, settings.body, false);
  spin = (by) => stage.turn(by);

  // ------------------------------------------------------------- the world
  //
  // The practice yard and a skirmish are played on the same ground, the Proving Yard. Each map built for the
  // objective modes is a world of its own. A world is built the first time it is played on and kept.
  const worlds = new Map<string, WorldVisuals>();
  /** Which world a map is drawn as: its own, or the yard's. */
  const worldKey = (map: MapDef): string => (MATCH_MAPS[map.id] ? map.id : 'yard');
  /** The map a choice in the menu would be played on, so its world can be the first one built. */
  const mapOf = (mode: string, game: Game, id: string): MapDef => (mode === 'skirmish' && isObjective(game) ? (MATCH_MAPS[id] ?? MATCH_MAPS[FIRST_MAP]!) : YARD);
  let world!: WorldVisuals;
  let worldShown = '';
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
      built = key === 'yard'
        ? buildWorld(YARD, QUALITY[settings.quality].shadowMap, mood, MATCH_ONLY, underProp)
        : buildWorld(map, QUALITY[settings.quality].shadowMap, mood, [], undefined, siteFor(map));
      worlds.set(key, built);
    }
    return built;
  };
  /** Puts up the world a map is played in, building it if this is the first time. Returns true if the world changed. */
  const showWorld = (map: MapDef): boolean => {
    const key = worldKey(map);
    if (key === worldShown) return false;
    if (world) {
      gfx.scene.remove(world.group);
      dropShadow(world);
    }
    const next = raise(map);
    world = next;
    worldShown = key;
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
  menu.loadStep(`Raising ${MATCH_MAPS[firstMap.id] ? firstMap.name : 'the Proving Yard'}`, 0.42);
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
  showWorld(firstMap);
  menu.loadStep('Bringing in the heroes', 0.72);
  // A graphics card that is reset (a driver update, a laptop changing cards, too much asked of it at once) loses
  // everything made on it. The renderer sends the world up again by itself; the light from the sky and the river's
  // mirror were pictures made on the card, so they are made again, and the game carries on where it was.
  gfx.canvas.addEventListener('webglcontextrestored', () => {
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
  let hero!: Unit;
  let heroState!: HeroState;
  let heroId: HeroId = settings.hero;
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
  const kit = new KitFx(fx, {
    muzzle: (unit, out) => {
      if (unit !== hero.id) return actors.muzzle(unit, out);
      // Asked at the moment of the spell, so the answer is the hand or weapon its own motion names.
      view.muzzle(gfx.camera, gfx.viewCamera, out);
      return true;
    },
    me: () => hero,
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

  // ------------------------------------------------------------ settings

  const applyQuality = (quality: Quality): void => {
    const profile = QUALITY[quality];
    gfx.setQuality(profile);
    fitShadow();
    world.thin?.(profile.grass);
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
    if (key === 'replays' && !settings.replays) replays.stop();
    if (key === 'subtitles') subtitles.setSize(settings.subtitles);
  };
  window.addEventListener('resize', () => gfx.resize());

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
  let quietUntil = 0;
  const lastBlast = new THREE.Vector3();

  // Frame-rate watch.
  let fpsFrames = 0;
  let fpsTime = 0;
  let slowTime = 0;
  let grace = 6;

  const v1 = new THREE.Vector3();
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
  const feel = new Feel({ shake, flash: burst });
  // A bear's weight lands when its head comes up into the picture, not when the button is pressed.
  view.onBeast = (form) => feel.beastUp(form);
  const impactHud = new ImpactHud(document.querySelector<HTMLElement>('#ui .hud')!);
  // Each hero's oath (oath/): a meter that fills as they play well and sets them alight at the top. The player's
  // own rings their portrait beside their health; whoever's burns is wreathed in flame in the world.
  const oaths = new Oaths();
  const medal = new OathMedal(document.querySelector<HTMLElement>('#ui .hud')!);
  const oathFlames = new OathFlames(fx);
  /** How strongly each burning hero's flames show, by unit: they flare up as an oath catches and die down as it goes out. */
  const oathHeat = new Map<number, number>();
  const burners: Burner[] = [];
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
  /** Keeps the player's own calls within what the server allows, so none is shown that the team never gets. */
  let callLimiter = new CallLimiter();
  /** The calls of the bots on the player's team, in a match played here. */
  let chatter: BotChatter | null = null;
  /** True while calls can be made: playing a match, where there is a team to call to. */
  const callable = (): boolean => running && !resultShown && session.mode !== 'practice';
  const callScene = () => ({ objective: session.objective, team: session.me.team });
  /** Whose end of the map a place is at, as the player sees it. */
  const placeSide = (place: Place): 'friend' | 'foe' | 'none' => (place.team === undefined ? 'none' : place.team === session.me.team ? 'friend' : 'foe');
  /** The named place a point is in, as words in a call: "our Ridge", "the Gallery". */
  const calledPlace = (at: { x: number; y: number; z: number } | null | undefined): string | null => {
    const place = at ? placeAt(session.map.places, at.x, at.y, at.z) : null;
    return place ? placeWords(place, session.me.team) : null;
  };

  /** A call made by someone on the player's team, the player included: listed, marked and said. */
  const heardCall = (seat: Seat, call: CallId, o: { at?: { x: number; y: number; z: number } | null; unit?: number | null; charge?: number | null } = {}): void => {
    const own = seat === session.me;
    const foeSeat = o.unit === null || o.unit === undefined ? undefined : session.seatOf(o.unit);
    const foe = foeSeat && foeSeat.team !== seat.team ? heroName(foeSeat.hero, foeSeat.body).split(' ')[0]! : null;
    callsView.say({ name: own ? 'You' : seat.name, hero: seat.hero, body: seat.body, call, text: callText(call, callScene(), { charge: o.charge, foe, where: call === 'enemy' || call === 'here' ? calledPlace(o.at) : null }), own });
    if (o.at && (call === 'here' || call === 'enemy')) {
      const label = call === 'enemy' ? foe ?? 'Enemy' : own ? 'You' : seat.name.split(' ')[0]!;
      callsView.mark(`${seat.index}:${call}`, call, o.at, label, own, CALL_SHOWN[call]);
    }
    if (!own) hud.tagCall(seat.unit.id, callIcon(call), call, CALL_SHOWN.head);
    audio.callTone(call === 'enemy' ? 'foe' : call === 'here' ? 'spot' : 'word');
    audio.speak(seat.unit.id, seat.hero, seat.body, callLine(call, o.charge ?? null), null, { gain: own ? 0.9 : 0.8, delay: 0.06, side: own ? 'own' : 'ally' });
  };

  /**
   * The player makes a call: to their own screen at once, and to the rest of the team: online through the server,
   * here to the bots on the player's team, who take it as asked.
   */
  const makeCall = (call: CallId, at: { x: number; y: number; z: number } | null = null, unit: number | null = null): void => {
    if (!callable() || !callLimiter.allow(call, performance.now() / 1000)) return;
    const charge = call === 'ult' ? Math.floor(heroState.ult) : null;
    heardCall(session.me, call, { at, unit, charge });
    if (online) online.net.call(call, at, unit);
    else if (session instanceof Session) session.teamCall(session.me, call, at, unit);
  };

  input.canWheel = callable;
  input.onWheel = (open, at) => {
    if (!open) {
      callsView.setWheel(null);
      const call = at ? wheelPick(at.x, at.y) : null;
      if (call) makeCall(call);
      return;
    }
    const scene = callScene();
    callsView.setWheel(Object.fromEntries(WHEEL.map((call) => [call, wheelLabel(call, scene)])) as Record<(typeof WHEEL)[number], string>);
  };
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

  const eyeAt = new THREE.Vector3();
  const eyeDir = new THREE.Vector3();
  /** What the player sees, for the bots on their team to point out the foes they cannot. Nothing while they are down. */
  const playerSight = (): PlayerSight | undefined => {
    if (!hero.alive) return undefined;
    gfx.camera.getWorldPosition(eyeAt);
    gfx.camera.getWorldDirection(eyeDir);
    const eye = { x: eyeAt.x, y: eyeAt.y, z: eyeAt.z };
    return {
      eye,
      look: { x: eyeDir.x, y: eyeDir.y, z: eyeDir.z },
      clear: (to) => sim.collision.lineOfSight(eye, to),
      sighted: (i) => {
        const foe = (session as Session).seats[i]?.bot?.sighted;
        if (!foe || sim.isStealthed(foe)) return null;
        return {
          id: foe.id,
          at: { x: foe.pos.x, y: foe.pos.y + foe.height * 0.55, z: foe.pos.z },
          // Marked over their head and name, as a ping of the player's own.
          mark: { x: foe.pos.x, y: foe.pos.y + foe.height + 1.4, z: foe.pos.z },
        };
      },
    };
  };
  /** A ping marks the foe under the crosshair, or failing that the spot it rests on. Nothing at the sky. */
  input.onPing = () => {
    if (!callable() || !hero.alive) return;
    gfx.camera.getWorldPosition(eyeAt);
    gfx.camera.getWorldDirection(eyeDir);
    const eye = { x: eyeAt.x, y: eyeAt.y, z: eyeAt.z }, dir = { x: eyeDir.x, y: eyeDir.y, z: eyeDir.z };
    const foes: PingFoe[] = [];
    for (const seat of session.seats) {
      const u = seat.unit;
      if (seat.team === session.me.team || !u.alive || sim.isStealthed(u)) continue;
      foes.push({ id: u.id, at: { x: u.pos.x, y: u.pos.y + u.height * 0.55, z: u.pos.z } });
    }
    const wall = sim.collision.raycast(eye, dir, PING_REACH);
    const aim = pingAim(eye, dir, wall ? wall.distance : null, foes);
    if (!aim) return;
    if (aim.call === 'here') {
      makeCall('here', aim.at);
      return;
    }
    // A foe is marked over their head and name, where it hides nothing.
    const u = session.seatOf(aim.unit)!.unit;
    makeCall('enemy', { x: u.pos.x, y: u.pos.y + u.height + 1.4, z: u.pos.z }, aim.unit);
  };

  /** The events in which the unit named is the one doing something, rather than having it done to them. */
  const DOINGS: ReadonlySet<SimEvent['type']> = new Set<SimEvent['type']>([
    'fire', 'cast', 'burst', 'melee', 'ray', 'catch', 'arc', 'channelStart', 'channelEnd', 'stance', 'noTarget', 'teleport',
    'chargeStart', 'beam', 'frostRing', 'ultTargetStart', 'ultTargetCancel', 'meteorCall', 'strikeCall',
  ]);
  /** The foe most lately brought down, and the player's assists as last told, for the word of an assist. */
  let lastFoeDown = '';
  let assistsTold = 0;
  /** The blow that felled each hero, by the unit felled, for the painting in the list of defeats. */
  const fellBy = new Map<number, string>();
  // The blows foes landed on the player, for the account of what brought them down. Kept short.
  const blowsTaken: Blow[] = [];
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
  const chosen = (): SessionConfig => ({
    mode: settings.mode,
    // Free play is only ever played online. A duel is played against bots too.
    game: settings.mode !== 'online' && settings.game === 'freeplay' ? 'skirmish' : settings.game,
    duelSize: settings.duelSize,
    map: settings.map,
    hero: settings.hero,
    body: settings.body,
    difficulty: settings.difficulty,
    build: builds.buildFor(settings.hero, formsMode()),
    name: settings.name,
    room: menu.room,
    team: menu.team,
    // The ranked ladder says what is played, where, and against which bots, and so does the Gauntlet.
    ...(rankedChosen() ? rankedMatch() : gauntletChosen() ? gauntletMatch() : matchedChosen() ? matchedMatch() : {}),
  });
  /** True if the menu asks for a casual match against bots that match the player. */
  const matchedChosen = (): boolean => settings.mode === 'skirmish' && settings.matchBots && !settings.ranked && !settings.gauntletOn && settings.game !== 'lastStand';
  /** Bots that match the player: where they start, as the last matches left them, and the setting nearest that. */
  const matchedMatch = (): Pick<SessionConfig, 'matched' | 'difficulty'> => {
    const start = matchedStart(settings);
    return { matched: start, difficulty: nearestSetting(start) };
  };
  /** A casual match against bots that match the player, from its start until where it left them is kept, or it is left. */
  let matchedOpen: Session | null = null;
  /**
   * Keeps where a match left the bots that match the player, for the next to start from: where they ended, a little
   * sharper after a win and easier after a loss. A match left early keeps only where they had got to.
   */
  const matchedDone = (outcome: 'won' | 'lost' | 'draw' | 'left'): MatchedChange | undefined => {
    const played = matchedOpen;
    matchedOpen = null;
    if (!played?.matcher) return undefined;
    const target = played.objective ? played.objective.target : played.target;
    const margin = Math.abs(played.score[0] - played.score[1]) / Math.max(1, target);
    const change: MatchedChange = { start: played.matcher.start, ended: played.matcher.level, next: matchedAfter(played.matcher.level, outcome, margin) };
    settings.matched = change.next;
    saveSettings(settings);
    account?.settingsChanged('matched');
    menu.showSettings();
    return change;
  };
  /** A match with bots that match the player, left before its summary: once a minute has been played, where it got to is kept. */
  const matchedLeft = (): void => {
    if (!matchedOpen || matchedOpen !== session || resultShown) return;
    if (matchedOpen.ticksPlayed < 60 * TICK_RATE) {
      matchedOpen = null;
      return;
    }
    matchedDone('left');
  };
  /** A run of Last Stand, from its start until it is on the record, or left. */
  let standOpen: Session | null = null;
  /**
   * Puts a run of Last Stand on the record, with the settings and the account: the waves it held, and whether that is
   * the best yet. A run left early counts the waves it had held.
   */
  const standDone = (left: boolean): StandRun | undefined => {
    const played = standOpen;
    standOpen = null;
    if (!played?.stand) return undefined;
    const save = lastStandFrom(settings.lastStand) ?? { best: 0, hero: '', runs: 0 };
    const held = played.stand.view.held;
    const { after, best } = recordRun(save, held, standHeroText(played.config.hero, played.config.body));
    settings.lastStand = lastStandText(after);
    saveSettings(settings);
    account?.settingsChanged('lastStand');
    menu.showSettings();
    return { held, before: save.best, after, best, left };
  };
  /** A run of Last Stand left before its summary: once its first wave has come, it goes on the record as far as it got. */
  const standLeft = (): void => {
    if (!standOpen || standOpen !== session || resultShown) return;
    if (standOpen.stand?.view.phase === 'ready') {
      standOpen = null;
      return;
    }
    standDone(true);
  };
  /** The next match on the ranked ladder: what is played, where, and against which bots. */
  const rankedMatch = (): Pick<SessionConfig, 'game' | 'map' | 'difficulty' | 'ranked'> => {
    const { game, map, difficulty } = nextMatch(ladder());
    return { game, map, difficulty, ranked: true };
  };
  /** True if the menu asks for a match on the ranked ladder. */
  const rankedChosen = (): boolean => settings.mode === 'skirmish' && settings.ranked && !settings.gauntletOn;
  /** True if the menu asks for the Gauntlet's next bout. */
  const gauntletChosen = (): boolean => settings.mode === 'skirmish' && settings.gauntletOn;
  /** What the player has done in the Gauntlet. A run is drawn the first time and kept, as the menu does. */
  const gauntlet = (): GauntletSave => {
    const kept = gauntletFrom(settings.gauntlet);
    if (kept) return kept;
    const made = newGauntlet(Math.floor(Math.random() * 0xffffffff) + 1);
    settings.gauntlet = gauntletText(made);
    return made;
  };
  /** The Gauntlet's next bout: one against one in the Proving Yard, against its foe and bots. */
  const gauntletMatch = (): Pick<SessionConfig, 'game' | 'duelSize' | 'difficulty' | 'gauntlet'> => {
    const b = facing(nextBout(gauntlet()), { hero: settings.hero, body: settings.body });
    return { game: 'duel', duelSize: 1, difficulty: b.level, gauntlet: { bout: b.bout, foe: b.foe, body: b.body } };
  };
  /** The bout of the Gauntlet under way, from its start until it is on the run, or left. */
  let gauntletOpen: Sitting | null = null;
  /** Puts a bout on the Gauntlet, and keeps it with the settings and the account. */
  const boutDone = (outcome: BoutOutcome, left: boolean): GauntletChange => {
    const fought = recordBout(gauntlet(), outcome, session.config.hero, left);
    // The foe as they were met: the other version of the player's own hero, if it was theirs.
    const met = session.config.gauntlet;
    const change = met ? { ...fought, bout: { ...fought.bout, body: met.body } } : fought;
    settings.gauntlet = gauntletText(change.after);
    saveSettings(settings);
    account?.settingsChanged('gauntlet');
    gauntletOpen = null;
    return change;
  };
  /** A bout given up before its summary, by leaving it or starting another: once fought at all, it ends the run. */
  const gauntletLeft = (): void => {
    if (!gauntletOpen || gauntletOpen !== session || resultShown) return;
    const fought = session instanceof Session && session.ticksPlayed > 0;
    if (!fought) {
      gauntletOpen = null;
      return;
    }
    const over = session.over && session.winner !== null;
    boutDone(!over ? 'lost' : session.winner === -1 ? 'draw' : session.winner === session.me.team ? 'won' : 'lost', !over);
  };
  /** Where the player stands on the ranked ladder. */
  const ladder = () => ladderFrom(settings.ladder) ?? newLadder();
  /** The ranked match under way, from its start until its result is on the ladder, or it is left. */
  let rankedOpen: Sitting | null = null;
  /**
   * Puts a match played to its end on the season's track: points for the minutes played and a win, and for each
   * challenge it finished. Keeps the track with the settings and the account.
   */
  const playSeason = (seconds: number, won: boolean, news: readonly ChallengeNews[], bout = false): SeasonChange => {
    const finished = news.filter((n) => n.finished);
    const points = matchPoints(seconds, won, bout) + finished.reduce((sum, n) => sum + (WEEKLY.some((w) => w.id === n.challenge.id) ? SEASON.weekly : SEASON.daily), 0);
    const change = addPoints(seasonFrom(settings.season) ?? newSeasonSave(0), seasonAt(new Date()), points);
    settings.season = seasonText(change.after);
    saveSettings(settings);
    account?.settingsChanged('season');
    return change;
  };
  /** Puts a ranked match on the ladder, and keeps the ladder with the settings and the account. */
  const rankMatch = (outcome: LadderOutcome, left: boolean): LadderChange => {
    const change = recordMatch(ladder(), outcome, left);
    settings.ladder = ladderText(change.after);
    saveSettings(settings);
    account?.settingsChanged('ladder');
    rankedOpen = null;
    return change;
  };
  /**
   * A ranked match given up before its summary: by leaving it, or starting another. Once played at all it counts:
   * as it came out, if it was over already, and as a loss if not.
   */
  const rankedLeft = (): void => {
    if (!rankedOpen || rankedOpen !== session || resultShown) return;
    const played = session instanceof Session && session.ticksPlayed > 0;
    if (!played) {
      rankedOpen = null;
      return;
    }
    const over = session.over && session.winner !== null;
    rankMatch(!over ? 'lost' : session.winner === -1 ? 'draw' : session.winner === session.me.team ? 'won' : 'lost', !over);
  };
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
    if (trial && trial.sitting === session && !session.spent && settings.mode === 'practice' && settings.hero === trial.hero) return false;
    if (session.spent || settings.mode !== session.config.mode || heroAsked()) return true;
    return settings.mode === 'skirmish' && !sameMatch();
  };
  /** What is played for, where, and how good the bots are: true if the menu shows the match under way. Only matters where there are bots. */
  const sameMatch = (): boolean => {
    // A ranked match is the one the menu shows for as long as ranked is chosen: the ladder chose it.
    if (rankedChosen() || session.config.ranked) return rankedChosen() === !!session.config.ranked;
    // So is a bout of the Gauntlet, for as long as the Gauntlet is chosen.
    if (gauntletChosen() || session.config.gauntlet) return gauntletChosen() === !!session.config.gauntlet;
    const playing = session.config.game ?? 'skirmish';
    if (settings.game !== playing) return false;
    // Last Stand chooses its own foes, wave by wave, whatever the bot settings say.
    if (playing === 'lastStand') return true;
    if (isObjective(playing) && settings.map !== session.map.id) return false;
    if (playing === 'duel' && settings.duelSize !== duelSize(session.config.duelSize)) return false;
    // Bots that match the player are the bots the menu shows for as long as they are chosen, wherever they stand.
    if (matchedChosen() || session.config.matched !== undefined) return matchedChosen() === (session.config.matched !== undefined);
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
   * In a match against bots the player has been playing: true if the menu asks only for another hero, version or
   * forms. That is changed to in the match, at the gate, as in an online room, rather than starting a new match.
   */
  const heroToSwitch = (): boolean =>
    !online && session instanceof Session && session.mode === 'skirmish' && settings.mode === 'skirmish' && entered && !session.spent && sameMatch() && heroAsked();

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
  /** Takes up a new sitting of play, and lets go of the one before it. */
  const enter = (next: Sitting): void => {
    if (intro.active) endIntro(false);
    entered = false;
    matchPlayed = 0;
    // A guided match given up for another hero, or another match against bots, takes its guide along.
    if (guide) {
      guideBefore = guide;
      guideArmed = true;
      guide = null;
      guideCard.stop();
      menu.setGuideOn(false);
    }
    if (next.config.mode !== 'skirmish') guideArmed = false;
    // A trial goes with the sitting it was played in.
    if (trial && trial.sitting !== next) dropTrial();
    if (online && online !== next) online.leave();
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
    ride = null;
    hud.clearWorld();
    callsView.clear();
    chatView.clear();
    subtitles.clear();
    callLimiter = new CallLimiter();
    emoteLimiter = new EmoteLimiter();
    input.orbit = null;
    standBack = 0;
    denials.clear();
    fellBy.clear();
    blowsTaken.length = 0;
    lastFoeDown = '';
    assistsTold = 0;
    pending.length = 0;
    contact.flush();
    replays.begin(next);
    closing = false;
    announcer.reset();
    matchWatch = new MatchWatch();
    oaths.reset();
    oathHeat.clear();
    medal.clear();

    const config = next.config;
    session = next;
    online = next instanceof OnlineSession ? next : null;
    medal.setCounting(announced());
    if (showWorld(next.map)) fx.setFlamePoints(world.flamePoints);
    sim = session.world;
    hero = session.me.unit;
    heroState = hero.hero!;
    sound = { sim, me: hero };
    // The bots on the player's team speak up in a match played here; online, people make their own calls.
    chatter = next instanceof Session && config.mode !== 'practice' ? new BotChatter(next.seats, next.me.team) : null;

    // The practice yard's dummies stand in it, here in the browser and in free play online alike.
    const yard = config.mode === 'practice' || online?.freePlay === true;
    if (yard) dummies = new DummyVisuals(gfx.scene, sim, mood.realm !== undefined);
    actors = new Actors(crowd, session, false);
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
    // Last Stand keeps no score to reach: who stands on each side is shown instead, with the wave under the clock.
    hud.setMode(config.mode, goalOf(), standing() ? 'Wave 1 next' : undefined);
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
    if (to.body !== from.body) return `Switch to ${heroName(to.hero, to.body).split(' ')[0]}`;
    return 'Switch to these forms';
  };
  /** Who the player becomes at the gate, in words: "the Templar", "Sorcha", or null for new forms on the same hero. */
  const becomes = (from: { hero: HeroId; body: Body }, to: { hero: HeroId; body: Body }): string | null =>
    to.hero !== from.hero ? `the ${HERO_DATA[to.hero].archetype}` : to.body !== from.body ? heroName(to.hero, to.body).split(' ')[0]! : null;

  /** In a match against bots: asks for the hero the menu shows, which the player becomes at once at their gate, or once they are there. */
  const switchHero = (): void => {
    const was = playingAs();
    const ask: HeroAsk = { hero: settings.hero, body: settings.body, build: builds.buildFor(settings.hero, 'skirmish') };
    const how = (session as Session).pick(ask);
    if (how === 'now') heroSwapped();
    else if (how === 'waiting') {
      const who = becomes(was, ask);
      const text = who ? `You become ${who} at your gate, or when you next come back from a defeat.` : 'Your new forms come at your gate, or when you next come back from a defeat.';
      hud.notice(text, 7);
      menu.setFoot(text);
    }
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
    // The guide's goals name the hero's own buttons, so it is made again for the new one, keeping what was done.
    if (guide) {
      guideBefore = guide;
      startGuide();
    }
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

  /** What an online room plays, in words: "Ember Run on Vowbridge". */
  /** How many defeats or points win the match being played, or 0 if no score is kept. */
  const goalOf = (): number => (online ? online.target : session.objective ? session.objective.target : session instanceof Session ? (session.stand ? 0 : session.target) : SKIRMISH.target);
  /** Last Stand's count of the run, in a run of it played here. */
  const standing = (): LastStandView | null => (!online && session instanceof Session && session.stand ? session.stand.view : null);

  /** What the match being played is, for the top of the scoreboard: "Ember Run on Vowbridge". */
  const matchTitle = (): string => {
    const where = session.map.name.replace(/^The /, 'the ');
    const mode = session.objective?.mode;
    if (online?.game === 'duel') return `${duelName(online.perSide)} in ${where}`;
    if (!online && session.config.gauntlet) return boutTitle(session.config.gauntlet);
    if (!online && session.config.game === 'duel') return `${duelName(duelSize(session.config.duelSize))} in ${where}`;
    if (!online && session.config.game === 'lastStand') return `Last Stand in ${where}`;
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
    }));
    return rows.sort((a, b) => Number(b.friend) - Number(a.friend) || (ranked ? b.defeats - a.defeats || b.assists - a.assists || a.falls - b.falls : 0));
  };

  /** What an online room plays now and next, and whether the player can pick what it plays next, for the menu. */
  const roomPlace = (room: OnlineSession): { picks: boolean; now: NextPlace; next: NextPlace | null } => ({
    picks: room.picksNext,
    now: { game: room.game, map: isObjective(room.game) ? room.map.id : null },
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
    const what = room.game === 'skirmish' ? 'a skirmish' : `${GAME_CARDS[room.game].name} on ${room.map.name}`;
    return room.bots ? what : `${what}, with no bots`;
  };

  /**
   * Starts a new sitting here in the browser: the practice yard, or a match against bots. The yard comes with the
   * player's controls on (practice/yard.ts), unless `plain`, as a hero's trial is played.
   */
  const begin = (config: SessionConfig, plain = false): void => {
    rankedLeft();
    gauntletLeft();
    matchedLeft();
    standLeft();
    const next = new Session(config);
    if (config.ranked) rankedOpen = next;
    if (config.gauntlet) gauntletOpen = next;
    if (next.matcher) matchedOpen = next;
    if (next.stand) standOpen = next;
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
        game: config.game && isRoomGame(config.game) ? config.game : 'skirmish',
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
    if (trial && trial.sitting === session) {
      const line = trial.started ? `${showTime(trial.run.time)} so far. The clock waits while this is open.` : 'The clock starts when you move.';
      return { title: TRIALS[trial.hero].name, line, leave: 'Leave the yard' };
    }
    if (session.mode === 'practice') return { title: 'Paused', line: 'Practice yard', leave: 'Leave the yard' };
    const team = session.me.team;
    const score = `${session.score[team]} to ${session.score[1 - team]}`;
    if (online?.freePlay) return { title: 'Menu', line: `${matchTitle()}, room ${online.room}. The room goes on while this is open.`, leave: 'Leave room' };
    if (online) return { title: 'Menu', line: `${matchTitle()}, ${score}. The match goes on while this is open.`, leave: 'Leave room', cost: 'Your team plays on without you, and the match does not count for you.' };
    const waiting = session instanceof Session ? session.wanted : null;
    const who = waiting ? becomes(session.config, waiting) : null;
    const next = waiting ? (who ? ` You become ${who} at your gate.` : ' Your new forms come at your gate.') : '';
    if (session.config.ranked) return { title: 'Paused', line: `Ranked: ${matchTitle()}, ${score}.${next}`, leave: 'Leave match', cost: 'Leaving a ranked match counts as a loss on the ladder.' };
    if (session.config.gauntlet) return { title: 'Paused', line: `${matchTitle()}, ${score}.${next}`, leave: 'Leave bout', cost: 'Leaving a bout ends your Gauntlet run.' };
    const run = standing();
    if (run) {
      const where = run.phase === 'ready' ? 'the first wave is coming' : `wave ${run.wave.number}, ${run.held} held`;
      // A change of hero waits for the breath between waves, at the gate: a fresh hero mid-wave would be a second life.
      const change = waiting ? (who ? ` You become ${who} between waves.` : ' Your new forms come between waves.') : '';
      return { title: 'Paused', line: `Last Stand: ${where}.${change}`, leave: 'Leave run', ...(run.phase === 'ready' ? {} : { cost: 'Leaving ends the run. The waves you have held still count toward your best.' }) };
    }
    // Bots that match the player: where they stand now, as the match has moved them.
    const matched = session instanceof Session && session.matcher ? ` Bots matched to you: ${levelWords(session.matcher.level)} now.` : '';
    return { title: 'Paused', line: `${matchTitle()}, ${score}.${next}${matched}`, leave: 'Leave match', cost: 'The match ends here, and nothing from it counts.' };
  };
  /** The practice yard played here, its controls the player's to change: not a hero's trial, nor free play online. */
  const yardHere = (): Session | null =>
    !online && session instanceof Session && session.mode === 'practice' && !(trial && trial.sitting === session) ? session : null;
  /** The yard's controls beside the pause while it is up over the yard, or put away. */
  const showYard = (): void => {
    const here = yardHere();
    yardPanel.show(!running && underWay() && here !== null, here?.yard ?? settings.yard, settings.difficulty);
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
    if (on && guideArmed) startGuide();
    // A match against bots opens with its sweep over the map and its teams before play begins. The menu put up
    // over the opening ends it, and the match is waiting at its start when the player comes back.
    if (fresh && wantsIntro()) startIntro();
    else if (!on && intro.active) endIntro(false);
    // With the opening turned off, a skirmish against bots is told as play begins instead.
    else if (fresh && online === null && session instanceof Session && session.mode === 'skirmish' && !session.objective && session.ticksPlayed === 0) skirmishBegins();
    hud.setShown(on && !intro.active);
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
   * Into the game: the mouse is captured, and the menu goes when the browser says it has been. With a controller
   * in hand nothing is captured, and play goes on straight away.
   */
  const go = (): void => {
    if (debug || pad.inUse) setRunning(true);
    else input.lock();
  };
  /** What the loading screen says while the world for `config` is raised, or its room joined. */
  const loadingFor = (config: SessionConfig, step: string): LoadingInfo => {
    const game = config.game ?? 'skirmish';
    const map = config.mode !== 'practice' && isObjective(game) ? MAP_CARDS.find((m) => m.id === config.map) : undefined;
    const duel = duelName(duelSize(config.duelSize));
    const kind = config.mode === 'practice' ? 'Practice' : config.mode === 'online' ? (game === 'duel' ? `Online ${duel}` : game === 'freeplay' ? 'Free play online' : 'Online match') : config.gauntlet ? `Gauntlet, bout ${config.gauntlet.bout}` : game === 'duel' ? duel : GAME_CARDS[game].name;
    if (config.mode === 'online' && config.room) return { map: '', name: `Room ${config.room}`, kind, step };
    return { map: map?.id ?? '', name: map?.name ?? 'The Proving Yard', kind, step };
  };
  /** Starts `config` here in the browser, raising its map first behind a loading screen if it has not been built yet. */
  const beginThen = (config: SessionConfig, then: () => void, plain = false): void => {
    if (!unbuilt(config)) {
      begin(config, plain);
      return then();
    }
    // A map being played for the first time has to be built, which takes a moment. Say so, then build it.
    menu.setBusy('Raising the map\u2026');
    menu.loading(loadingFor(config, 'Raising the map'));
    requestAnimationFrame(() => setTimeout(() => {
      begin(config, plain);
      menu.setBusy(null);
      then();
    }, 0));
  };
  play = () => {
    audio.start();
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
    const fresh = !config.room && config.game && isObjective(config.game) ? MATCH_MAPS[config.map ?? FIRST_MAP] : undefined;
    if (!fresh || worlds.has(worldKey(fresh))) return joinNow();
    menu.setBusy('Raising the map\u2026');
    menu.loading(loadingFor(config, 'Raising the map'));
    requestAnimationFrame(() => setTimeout(() => {
      raise(fresh);
      menu.setBusy(null);
      joinNow();
    }, 0));
  };
  resume = () => {
    audio.start();
    music.start();
    go();
  };
  /**
   * Out of the sitting under way, back to the menu. A fresh one is set up behind it on the same ground, so the
   * world stays as it is and nothing is raised: online, a match against bots on the room's map, unplayed.
   */
  leave = () => {
    if (guide || guideArmed) endGuide(keepGuided());
    const was = session.config;
    const map = session.map.id;
    const played = online ? online.game : (was.game ?? 'skirmish');
    // Behind the menu, an online duel's yard becomes a skirmish's, and free play's the practice yard. A duel or Last
    // Stand against bots stays one.
    const game = isObjective(played) || (!online && (played === 'duel' || played === 'lastStand')) ? played : 'skirmish';
    const mode = was.mode === 'practice' || online?.freePlay ? 'practice' : 'skirmish';
    online?.leave();
    menu.leftMatch();
    resultShown = false;
    begin({ ...was, mode, game, map: MATCH_MAPS[map] ? map : (was.map ?? settings.map), room: '', team: null, ranked: false });
    menu.summary(null);
    menu.go('play');
    showTeams();
    showAction();
  };
  input.onLockChange = (locked) => setRunning(locked);
  document.addEventListener('pointerlockerror', () => {
    menu.loading(null);
    menu.setFoot(online && !session.spent ? 'You are in. Click Play to start playing.' : 'The browser was not ready to capture the mouse. Click Play once more.', true);
  });

  /** Back to the menu, with the mouse set free. */
  const toMenu = (): void => {
    if (debug) setRunning(false);
    else if (document.pointerLockElement) document.exitPointerLock();
    else setRunning(false);
  };

  // Played with a controller, the mouse is free, so what would have let it go stops play instead: the controller's
  // menu button, Esc, another window, or the controller unplugged. A click on the match takes the mouse up again.
  /** True while a match is played with the mouse free: with a controller. */
  const freePlay = (): boolean => running && !input.locked && !debug;
  input.onPadMenu = () => toMenu();
  pad.onLost = () => {
    if (freePlay()) toMenu();
  };
  pad.onStrange = () => {
    const words = 'This browser does not know that controller\'s buttons, so it cannot be used here. The ones it knows, such as Xbox and PlayStation controllers, work.';
    if (running) hud.notice(words, 7);
    else menu.setFoot(words, true);
  };
  window.addEventListener('blur', () => {
    if (freePlay()) toMenu();
  });
  document.addEventListener('keydown', (event) => {
    if (event.code === 'Escape' && freePlay()) toMenu();
  });
  canvas.addEventListener('mousedown', () => {
    if (freePlay()) input.lock();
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
    const fresh = moved?.map ? MATCH_MAPS[moved.map] : undefined;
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
    if (guide) endGuide('done');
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
    // It goes on the hero's career, which says what personal bests it beat.
    const bests = counts
      ? builds.record(hero, {
          at: Date.now(),
          outcome,
          game,
          map: isObjective(game) ? session.map.id : '',
          online: !!online,
          seconds: Math.round(seconds),
          stats: { defeats: me.defeats, assists: me.assists, falls: me.falls, damage: me.damage, healing: me.healing, shielded: me.shielded },
        })
      : undefined;
    // A bout of the Gauntlet goes on the run: won, the next foe waits; lost, the run ends.
    const bout = !online && counts && gauntletOpen === session ? boutDone(outcome, false) : undefined;
    // Bots that match the player start the next match where this one left them.
    const matched = !online && counts && matchedOpen === session ? matchedDone(outcome) : undefined;
    // A run of Last Stand goes on the record: the waves it held, and whether that is the best yet.
    const stand = !online && counts && standOpen === session ? standDone(false) : undefined;
    // The season's track takes it too, and what the steps it reaches pay in mastery goes with the match.
    const season = counts ? playSeason(seconds, outcome === 'won', done?.news ?? [], !!bout) : undefined;
    const earned = counts ? builds.matchEnded(hero, seconds, true, (done?.reward ?? 0) + (season?.mastery ?? 0)) : undefined;
    if (earned) menu.showEarned(earned);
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
      : bout && gauntletChosen() ? { again: bout.ended ? 'Start a new run' : bout.outcome === 'draw' ? 'Fight the bout again' : 'Next bout' }
      : session.config.ranked && rankedChosen() ? { again: 'Next ranked match' }
      : stand ? { again: 'Start a new run' } : {};
    const oath = oaths.of(session.me.index);
    // A ranked match goes on the ladder.
    const ranked = !online && counts && rankedOpen === session ? rankMatch(outcome, false) : undefined;
    if (ranked) menu.showSettings();
    menu.summary({ outcome, ours: session.score[mine]!, theirs: session.score[1 - mine]!, rows, title: matchTitle(), hero, body: session.config.body, earned, challenges: done?.news, bests, oath: { burned: oath.burned, longest: oath.longest, times: oath.times }, ladder: ranked, gauntlet: bout, matched, ...(stand ? { stand } : {}), season, ...next });
    if (outcome === 'won') stage.cheer();
    // The winning team lines up behind the summary, striking their poses: on a draw, the player's own.
    const winners = session.winner === -1 || session.winner === null ? mine : session.winner;
    const lined = session.seats
      .filter((s) => s.team === winners)
      .sort((a, b) => Number(b === me) - Number(a === me) || b.defeats - a.defeats || b.damage + b.healing + b.shielded - (a.damage + a.healing + a.shielded));
    stage.lineUp(lined.map((s) => ({ hero: s.hero, body: s.body })));
    toMenu();
  };

  /** True from the end of a match until its summary is up, while the moment of the match is shown. */
  let closing = false;
  /** The match is over: its moment is shown, if it had one worth showing, and then the summary. */
  const closeMatch = (): void => {
    if (resultShown || closing) return;
    closing = true;
    const run = standing();
    // A run of Last Stand always ends overrun, held long or not.
    say(run ? 'stand.over' : session.winner === -1 ? 'draw' : session.winner === session.me.team ? 'victory' : 'defeat');
    const mine = session.me.team;
    const shown = replays.matchOver(() => {
      closing = false;
      // Online, the room may have moved on to its next match while the moment was shown.
      if (!resultShown && (online ? online.over : session.over)) finish();
    });
    if (shown && run) hud.herald('Overrun', `${run.held} ${run.held === 1 ? 'wave' : 'waves'} held \u00b7 the moment of the run`, 'foe');
    else if (shown) hud.herald(session.winner === -1 ? 'Draw' : session.winner === mine ? 'Victory' : 'Defeat', 'The moment of the match', session.winner === mine ? 'friend' : session.winner === -1 ? 'plain' : 'foe');
  };

  /** The player's input for one tick of the rules. With the menu up, the hero stands still and looks where it was looking. */
  const sample = (): InputCmd => {
    const cmd = { ...input.sample(), ...debugCmd };
    if (debugCmd.yaw !== undefined) input.yaw = cmd.yaw;
    if (debugCmd.pitch !== undefined) input.pitch = cmd.pitch;
    return running ? cmd : { moveX: 0, moveZ: 0, yaw: cmd.yaw, pitch: cmd.pitch, buttons: 0 };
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
    if (trial && trial.sitting === session) seeTrial(cmd, events);
    if (guide && hero.alive) {
      if (hero.grounded && !jumped) sight.moved += Math.hypot(hero.pos.x - hero.prevPos.x, hero.pos.z - hero.prevPos.z);
      if ((cmd.buttons & BTN.JUMP) !== 0 && groundedBefore && !hero.grounded) sight.jumped = true;
    }
    // Stairs and kerbs are climbed in a single step; the camera glides over them instead. So is the
    // edge of a crate that the end of a jump puts a hero up onto: a landing that goes up, not down.
    smoothStep = hero.grounded && !jumped && (groundedBefore || hero.pos.y > hero.prevPos.y);
    if (jumped) stepOffset = 0;
    director.tick(sound);
    if (chatter && !session.over) {
      const team = session.me.team;
      for (const ev of events) if (ev.type === 'heal' && session.creditTo(ev.source) === session.me) chatter.healed(session.seats, ev.target, ev.amount, team);
      // A bot answering the player's call says so, and the rest hold their tongues for a moment after.
      for (const reply of (session as Session).takeReplies()) {
        heardCall(reply.seat, reply.call);
        chatter.spoke();
      }
      const said = chatter.step(DT, session.seats, team, playerSight());
      const seat = said ? session.seats[said.seat] : undefined;
      if (said && seat) heardCall(seat, said.call, { charge: said.charge ?? null, at: said.at ?? null, unit: said.unit ?? null });
    }
    for (const news of (session as Session).takeNews()) announce(news);
    for (const news of (session as Session).takeStandNews()) announceStand(news);
    // A wave of Last Stand came in or was cleared away: bodies and name tags for the seats as they are now.
    if ((session as Session).takeReseated()) {
      actors.sync();
      tagEveryone();
    }
    soundNews();
    tellRun();
    if (session.over) closeMatch();
  };
  /** The run out of the gate is told the first couple of times, so that the speed is no surprise. */
  const tellRun = (): void => {
    const hasty = session.objective !== null && hero.alive && homeRunning(hero);
    if (hasty && !wasHasty && runTold < 2) {
      runTold++;
      hud.notice('You run at double speed until you are near the fight.', 5);
    }
    wasHasty = hasty;
  };
  let wasHasty = false;
  /** How many times this visit the player has been told about the run out of the gate. */
  let runTold = 0;

  // ------------------------------------------------------- the guided first match
  //
  // A match against easy bots with a list of things to try, offered on the Play page to someone new. The frame
  // code tells the guide what the player did (guide/guide.ts), and the card on screen shows the list (guide/card.ts).

  /** The guide in the match under way, or null. */
  let guide: Guide | null = null;
  /** True from a press of the guided match's button until play starts, when the guide is put up. */
  let guideArmed = false;
  /** The guide put away when the player changed hero mid-match, whose ticks carry over to the next. */
  let guideBefore: Guide | null = null;
  /** What the player did since the guide last looked. */
  const sight: GuideSight & { used: Set<GuideSlot> } = { moved: 0, jumped: false, hasty: false, hit: false, used: new Set(), inRing: false, atCart: false };
  /** The player's cooldowns, charges and ultimate as last seen, to see a button used by its going down. */
  const guideSeen = { cooldown: { alt: 0, q: 0, f: 0 }, charges: { alt: 0, q: 0, f: 0 }, ult: 0 };
  const offerGuide = (): void => menu.offerGuide(guideState() === 'new' ? 'banner' : 'link');
  offerGuide();
  const guideNames = (): GuideNames => {
    const name = (slot: AbilitySlot): string => abilityText(heroId, slot, heroState.build).name;
    return { primary: name('primary'), alt: name('alt'), q: name('q'), f: name('f'), ult: name('ult') };
  };
  const startGuide = (): void => {
    guideArmed = false;
    guide = new Guide(session.config.game ?? 'skirmish', guideNames(), settings.keys);
    if (guideBefore) guide.carry(guideBefore);
    guideBefore = null;
    sight.moved = 0;
    sight.jumped = sight.hit = false;
    sight.used.clear();
    for (const slot of ['alt', 'q', 'f'] as const) {
      guideSeen.cooldown[slot] = heroState.cooldown[slot];
      guideSeen.charges[slot] = heroState.charges[slot];
    }
    guideSeen.ult = heroState.ult;
    guideCard.start(guide.goals);
    menu.setGuideOn(true);
  };
  /** Puts the guide away, and keeps in this browser that it was seen through or turned down. */
  const endGuide = (kept: 'done' | 'skipped'): void => {
    guide = null;
    guideArmed = false;
    guideBefore = null;
    guideCard.stop();
    menu.setGuideOn(false);
    keepGuideState(kept);
    offerGuide();
  };
  /** A guided match left part way is kept as seen through once most of it is done, and as turned down before. */
  const keepGuided = (): 'done' | 'skipped' => (guide && guide.goals.filter((g) => g.done).length * 2 >= guide.goals.length ? 'done' : 'skipped');
  guideAsked = (what) => {
    if (what === 'play') {
      guideArmed = true;
      guideBefore = null;
      // A match already played in, though it be against easy bots on Vowbridge too, gives way to a fresh one.
      if (entered && !choiceChanged()) {
        audio.start();
        music.start();
        beginThen(chosen(), go);
      } else play();
    } else if (what === 'skip') {
      keepGuideState('skipped');
      offerGuide();
    } else endGuide('skipped');
  };
  /** Each frame: shows the guide what the player did, and ticks off what that finished. */
  const watchGuide = (dt: number): void => {
    if (!guide) return;
    if (running && hero.alive) {
      sight.hasty = homeRunning(hero);
      for (const slot of ['alt', 'q', 'f'] as const) {
        // A button pressed shows as its cooldown starting, or one of its charges spent.
        if (heroState.cooldown[slot] > guideSeen.cooldown[slot] + 2 || heroState.charges[slot] < guideSeen.charges[slot]) sight.used.add(slot);
      }
      if (guideSeen.ult >= 99.5 && heroState.ult < guideSeen.ult - 1) sight.used.add('ult');
      const objective = session.objective;
      sight.inRing = objective?.ring ? standsIn(objective.ring.pos, objective.ring.radius) : (objective?.fires ?? []).some((f) => standsIn(f.pos, f.radius));
      const cart = objective?.cart;
      sight.atCart = cart ? cart.team === session.me.team && standsIn(cart.pos, EMBER_RUN.cartReach) : false;
    } else sight.hasty = false;
    for (const slot of ['alt', 'q', 'f'] as const) {
      guideSeen.cooldown[slot] = heroState.cooldown[slot];
      guideSeen.charges[slot] = heroState.charges[slot];
    }
    guideSeen.ult = heroState.ult;
    if (running) {
      const ticked = guide.see(sight);
      if (ticked.length > 0) {
        guideCard.ticked(ticked);
        audio.play(guide.finished ? 'ui.done' : 'ui.tick');
      }
      // The first time the ultimate is full, the card says so, in fire.
      const ultGoal = guide.goals.find((g) => g.id === 'ult');
      if (ultGoal && !ultGoal.done) guideCard.say('ult', hero.alive && heroState.ult >= 100 ? ultReadyText(guideNames(), settings.keys) : null);
    }
    sight.moved = 0;
    sight.jumped = sight.hit = false;
    sight.used.clear();
    guideCard.fit(canvas.clientWidth, canvas.clientHeight, settings.hudWidth, settings.hudSize);
    if (guideCard.update(dt)) {
      guide = null;
      menu.setGuideOn(false);
      keepGuideState('done');
      offerGuide();
    }
  };
  /** True while the player's hero stands within `radius` of a spot, on its level. */
  const standsIn = (pos: { x: number; y: number; z: number }, radius: number): boolean =>
    hero.pos.y - pos.y < 3.2 && pos.y - hero.pos.y < 1.6 && Math.hypot(hero.pos.x - pos.x, hero.pos.z - pos.z) <= radius;

  // ------------------------------------------------------- hero trials
  //
  // A hero's trial in the practice yard (trials/): four tasks against the clock, played with the hero's standard
  // abilities. The run is handed every event of the rules and where the hero stands; the frame code fills the
  // ultimate for a task that asks for it, and shows the card during play and the result at the end.

  /** Seconds after an ultimate is spent on a task it did not finish before it is filled again, so a miss is not the end. */
  const ULT_AGAIN = 5;
  /** Seconds from the last task done to the result coming up. */
  const RESULT_AFTER = 1.8;
  /** The trial under way: its run, its hero, the sitting it is played in, and whether its clock has started. */
  let trial: { run: TrialRun; hero: HeroId; sitting: Sitting; started: boolean; ultSpent: number | null } | null = null;
  /** A finished trial's result, waiting to come up, and the seconds left until it does. */
  let trialOwed: { result: TrialResult; sitting: Sitting; in: number } | null = null;

  /** Starts a hero's trial: a fresh practice yard, the hero with their standard abilities, and the card up. */
  const startTrial = (id: HeroId): void => {
    audio.start();
    music.start();
    settings.mode = 'practice';
    settings.hero = id;
    saveSettings(settings);
    menu.showBuilds();
    const config: SessionConfig = { ...chosen(), mode: 'practice', hero: id, build: { ...STANDARD_BUILD }, room: '', team: null };
    beginThen(config, () => {
      const groups = new Map<number, Group[]>();
      for (const u of sim.units) if (u.dummy) groups.set(u.id, groupsOf(u.dummy.spawn));
      const run = new TrialRun(TRIALS[id], { groupsOf: (unit) => groups.get(unit) ?? null }, hero.id);
      trial = { run, hero: id, sitting: session, started: false, ultSpent: null };
      if (run.current?.ult) heroState.ult = 100;
      trialCard.start(TRIALS[id], settings.keys);
      trialCard.draw(run, true);
      menu.setTrialOn(id);
      showAction();
      go();
    }, true);
  };
  /** Puts away the trial under way, its card and any result still to come. */
  const dropTrial = (): void => {
    trial = null;
    trialOwed = null;
    trialCard.stop();
    menu.setTrialOn(null);
  };
  /** Each tick of the rules: what the player did toward the task under way. The clock starts at their first move. */
  const seeTrial = (cmd: InputCmd, events: readonly SimEvent[]): void => {
    const t = trial!;
    if (!running || t.run.done) return;
    if (!t.started && (cmd.moveX !== 0 || cmd.moveZ !== 0 || cmd.buttons !== 0)) t.started = true;
    if (!t.started) return;
    const step = t.run.step;
    t.run.tick(DT);
    for (const ev of events) t.run.see(ev);
    t.run.stand({ x: hero.pos.x, y: hero.pos.y, z: hero.pos.z, grounded: hero.grounded });
    if (t.run.step !== step) {
      if (t.run.done) return finishTrial(t);
      audio.play('ui.tick');
      if (t.run.current?.ult) heroState.ult = 100;
      t.ultSpent = null;
    }
    // An ultimate spent without finishing its task comes back a few seconds later.
    if (t.run.current?.ult && hero.alive && heroState.ult < 100) {
      t.ultSpent ??= t.run.time;
      if (t.run.time - t.ultSpent > ULT_AGAIN) {
        heroState.ult = 100;
        t.ultSpent = null;
      }
    } else t.ultSpent = null;
  };
  /** The last task is done: the time is kept if it is the best, the card says what it earned, and the result follows. */
  const finishTrial = (t: NonNullable<typeof trial>): void => {
    const seconds = t.run.time;
    const medal = t.run.medal ?? 'bronze';
    const { before, best } = builds.trialDone(t.hero, seconds);
    audio.play('ui.done');
    trialCard.draw(t.run, false);
    trialCard.finish(medal, seconds, best && before !== undefined);
    hud.herald(MEDAL_NAMES[medal], `${TRIALS[t.hero].name} in ${showTime(seconds)}`, 'friend');
    menu.setTrialOn(null);
    trial = null;
    trialOwed = { result: { hero: t.hero, body: session.config.body, seconds, splits: [...t.run.splits], before, best }, sitting: t.sitting, in: RESULT_AFTER };
  };
  /** Each frame: the card drawn as the run stands, and a finished trial's result put up once its moment has passed. */
  const watchTrial = (dt: number): void => {
    if (trial && trial.sitting === session) trialCard.draw(trial.run, !trial.started);
    trialCard.fit(canvas.clientWidth, canvas.clientHeight, settings.hudWidth, settings.hudSize);
    trialCard.update(dt);
    if (!trialOwed) return;
    if (trialOwed.sitting !== session) {
      trialOwed = null;
      return;
    }
    if (!running) return;
    trialOwed.in -= dt;
    if (trialOwed.in > 0) return;
    const { result } = trialOwed;
    trialOwed = null;
    menu.trialResult(result);
    // The hero stands behind the result: for a gold, striking their victory pose, and for a silver, cheering.
    const medal = medalFor(TRIALS[result.hero], result.seconds);
    stage.lineUp(null);
    if (medal === 'gold') stage.pose();
    else if (medal === 'silver') stage.cheer();
    toMenu();
  };
  trialAsked = (what, id) => {
    if (what === 'start' || what === 'again') return startTrial(id);
    if (what === 'stay') return resume();
    menu.go('trials');
  };

  // ------------------------------------------------------- the opening of a match
  //
  // A few seconds between pressing Play on a match against bots and taking control: the camera sweeps over the
  // map, comes down in front of the player's team at their gate while both teams are named, and dives into the
  // player's eye (intro/). The rules wait meanwhile. Online the match runs on the server and waits for nobody,
  // so there is none there.

  /** Which way the eye looks when the opening began, which it looks again when play begins. */
  let introLook = { yaw: 0, pitch: 0 };
  /** Each hero of the player's team strikes their own gesture in turn as the teams are named. */
  let gestures: Array<{ unit: number; at: number; done: boolean }> = [];

  /** True if the sitting about to be played in opens with a sweep: a match against bots, not yet begun. */
  const wantsIntro = (): boolean =>
    settings.intro && online === null && session instanceof Session && session.mode === 'skirmish' && session.ticksPlayed === 0 && !(trial && trial.sitting === session) &&
    // In the Gauntlet only a run's first bout opens with the sweep: the herald names each foe after it. Last Stand's
    // foes come wave by wave, so there is no line-up of both teams to show.
    (session.config.gauntlet?.bout ?? 1) === 1 && !session.stand;

  const startIntro = (): void => {
    const me = session.me, team = me.team;
    const ours = session.seats.filter((s) => s.team === team);
    const plan = planFor(
      worldShown,
      team,
      ours.map((s) => ({ pos: s.unit.pos, yaw: s.unit.yaw })),
      { pos: me.unit.pos, yaw: me.unit.yaw },
      // As wide as the picture shows: past the widest the Wide view setting allows, it shows less up and down instead.
      Math.min(canvas.clientWidth / Math.max(1, canvas.clientHeight), widestOf(settings.wideView)),
      seenSight(session.map.pieces),
    );
    // Heroes stand on the ground at their gates from the start, though the rules only say so after their first step.
    for (const s of session.seats) if (s.unit.alive) s.unit.grounded = true;
    const heroOf = (s: Seat): IntroHero => ({ hero: s.hero, body: s.body, name: s.name, you: s === me, ...titleOf(s) });
    const card = GAME_CARDS[(session as Session).game ?? 'skirmish'];
    intro.start(plan, {
      kind: card.name,
      map: session.map.name,
      line: card.line,
      ours: ours.map(heroOf),
      theirs: session.seats.filter((s) => s.team !== team).map(heroOf),
      card: myCard({ settings, builds }),
    });
    introLook = { yaw: input.yaw, pitch: input.pitch };
    gestures = [];
  };

  /** The opening is over: played to its end, or cut short by the menu or a new sitting. */
  const endIntro = (finished: boolean): void => {
    if (intro.active) intro.stop();
    for (const s of session.seats) if (s.team === session.me.team) actors.endEmote(s.unit.id);
    gestures = [];
    input.setView(introLook.yaw, introLook.pitch);
    if (!finished || !running) return;
    hud.setShown(true);
    guideCard.setShown(true);
    // The objective modes herald the start of their first round; a skirmish has none, so it is told here.
    if (!session.objective) skirmishBegins();
  };
  /**
   * Each frame: the announcer's lines fetched once there is sound to play them, the lines the state of the match
   * calls for (a change of lead, a team close to victory, the last minute), and a waiting line said in its turn.
   */
  const watchAnnouncer = (dt: number): void => {
    announcedAt += dt;
    // Fetched from the menu on, as soon as there is sound, so the opening of the first match is heard.
    audio.wantAnnouncer();
    if (!announced()) return;
    // Last Stand has no lead to change, no target to be close to and no last minute: its waves are called as they come.
    if (running && entered && !intro.active && !resultShown && !closing && !session.over && !standing()) {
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
  /** Something happened to a hero's oath (oath/oath.ts): told with flame, sound and the announcer. */
  const oathNews = (news: OathNews): void => {
    const seat = session.seats.find((s) => s.index === news.seat);
    if (!seat) return;
    const mine = seat === session.me;
    if (news.type === 'lit') {
      const u = seat.unit;
      if (mine) {
        medal.ignite();
        say(news.again ? 'oath.again' : 'oath.mine');
        audio.play('oath.lit', null, { great: true });
        burst(HERO_COLORS[seat.hero][0], 0.3);
      } else {
        if (seat.team !== session.me.team) say('oath.foe');
        if (actors.shown(u.id) && !sim.isStealthed(u)) {
          oathFlames.ignite({ id: u.id, hero: seat.hero, x: u.pos.x, y: u.pos.y, z: u.pos.z, height: u.height, radius: u.radius, heat: 1 });
          audio.play('oath.near', u.pos);
        }
      }
    } else if (mine) {
      if (news.fell) medal.douse();
      else audio.play('oath.out', null);
    }
  };
  /** A hero falls: their oath goes out. A burning foe put down by the player is an oath broken, and is called. */
  const oathFell = (unit: number, killer: number | null): void => {
    const seat = session.seatOf(unit);
    if (!seat || !announced()) return;
    const news = oaths.fell(seat);
    if (!news) return;
    oathNews(news);
    if (seat.team !== session.me.team && byMe(killer)) {
      say('oath.broken');
      impactHud.tally('Oath broken');
      audio.play('oath.broken', null, { great: true, delay: 0.12 });
    }
  };
  /** Where a hero stands, for the oaths: at the thing fought over, or not. */
  const oathAt = (seat: Seat): 0 | 1 | 2 => presence(session.objective, seat.unit);
  /**
   * Each frame: every oath moved on and what caught fire or went out told; the player's portrait; and the flames on
   * every burning hero in the world, eased in and out, with the player's own embers drifting up past their eyes.
   */
  const watchOaths = (dt: number, alpha: number): void => {
    const kept = announced();
    if (kept) {
      const playing = entered && !intro.active && !session.over && dt > 0;
      for (const news of oaths.step(dt, session.seats, oathAt, playing)) oathNews(news);
    }
    medal.update(dt, oaths.of(session.me.index));
    if (dt <= 0) return;
    // The player sees their own fire from their eyes, unless the eye stands back to watch them emote.
    const eyes = hero.alive && !ride && !replays.showing && standBack < 0.03 && !intro.active && watched === null;
    burners.length = 0;
    for (const seat of session.seats) {
      const u = seat.unit;
      const want = kept && u.alive && oaths.lit(seat.index) ? 1 : 0;
      let heat = oathHeat.get(u.id) ?? 0;
      heat += (want - heat) * Math.min(1, dt * (want ? 4 : 2.5));
      if (want === 0 && heat < 0.02) {
        oathHeat.delete(u.id);
        continue;
      }
      oathHeat.set(u.id, heat);
      if (seat === session.me) {
        if (eyes) {
          oathFlames.own(dt, seat.hero, heat, gfx.camera.position, input.yaw);
          continue;
        }
      } else if (!actors.shown(u.id) || sim.isStealthed(u) || sim.isPhased(u)) continue;
      // A hero lying down or sunk away carries no flame.
      if (!u.alive) continue;
      burners.push({
        id: u.id,
        hero: seat.hero,
        x: u.prevPos.x + (u.pos.x - u.prevPos.x) * alpha,
        y: u.prevPos.y + (u.pos.y - u.prevPos.y) * alpha,
        z: u.prevPos.z + (u.pos.z - u.prevPos.z) * alpha,
        height: u.height,
        radius: u.radius,
        heat,
      });
    }
    oathFlames.update(dt, burners, gfx.camera.position);
  };
  /** A skirmish or a duel against bots begins: its line across the screen, and the announcer's. */
  const skirmishBegins = (): void => {
    const bout = session.config.gauntlet;
    if (session instanceof Session && bout) {
      hud.herald(`Gauntlet \u00b7 Bout ${bout.bout}`, `${heroName(bout.foe, bout.body)} \u00b7 first to ${session.target} defeats`);
      say('open.duel');
      return;
    }
    if (session instanceof Session && session.game === 'duel') {
      hud.herald(duelName(duelSize(session.config.duelSize)), `First to ${session.target} defeats`);
      say('open.duel');
      return;
    }
    if (standing()) {
      const best = lastStandFrom(settings.lastStand)?.best ?? 0;
      hud.herald('Last Stand', best > 0 ? `One life a wave \u00b7 your best is ${best} ${best === 1 ? 'wave' : 'waves'}` : 'Hold the yard against wave after wave \u00b7 one life a wave');
      say('open.lastStand');
      return;
    }
    hud.herald('Skirmish', `First to ${SKIRMISH.target} defeats`);
    say('open.skirmish');
  };

  intro.onBeat = (beat) => {
    if (beat === 'sweep') audio.play('intro.sweep', null);
    if (beat !== 'versus') return;
    audio.play('intro.versus', null);
    // The player's team strike their gestures in turn along the row, the player last, as the camera closes in on them.
    const me = session.me.unit.pos;
    const row = session.seats
      .filter((s) => s.team === session.me.team)
      .sort((a, b) => Math.hypot(a.unit.pos.x - me.x, a.unit.pos.z - me.z) - Math.hypot(b.unit.pos.x - me.x, b.unit.pos.z - me.z));
    gestures = row.reverse().map((s, i) => ({ unit: s.unit.id, at: intro.elapsed + 0.1 + i * 0.22, done: false }));
  };

  // Any key or click skips the opening; Esc opens the menu over it instead, which ends it.
  document.addEventListener('keydown', (event) => {
    if (running && intro.active && event.code !== 'Escape') intro.skip();
  });
  document.addEventListener('mousedown', () => {
    if (running && intro.active) intro.skip();
  });

  // ------------------------------------------------------- objective modes

  /** Tells the player of a turn in an objective match: a line across the screen, and a sound to go with it. */
  /**
   * The objective's news in one frame is heard as one sound, the weightiest of what came together (the third fire lit
   * and the blaze it makes): a point over the start of a round or overtime, over anything else.
   */
  const NEWS_WEIGHT: Partial<Record<SoundName, number>> = { 'objective.won': 3, 'objective.lost': 3, 'objective.round': 2, 'objective.overtime': 2 };
  let heardNews: { name: SoundName; gain: number } | null = null;
  const newsSound = (name: SoundName, gain = 1): void => {
    if (!heardNews || (NEWS_WEIGHT[name] ?? 1) > (NEWS_WEIGHT[heardNews.name] ?? 1)) heardNews = { name, gain };
  };
  const soundNews = (): void => {
    if (heardNews) audio.play(heardNews.name, null, { gain: heardNews.gain });
    heardNews = null;
  };
  /** Something happened in a run of Last Stand: a wave comes, or is held, or the player's side is down to its last. */
  const announceStand = (news: LastStandEvent): void => {
    if (!standing()) return;
    switch (news.type) {
      case 'waveStart': {
        const n = news.wave.number;
        hud.herald(`Wave ${n}`, `${waveWords(n)} \u00b7 one life each`);
        newsSound('objective.round');
        if (n > 1) say('wave.coming');
        break;
      }
      case 'waveHeld': {
        // The run passing the best before it is called, once. A first run has no best to pass.
        const before = lastStandFrom(settings.lastStand)?.best ?? 0;
        const best = before > 0 && news.held === before + 1;
        const told = `${news.held} ${news.held === 1 ? 'wave' : 'waves'} held`;
        hud.herald(news.byTime ? 'Wave held on time' : 'Wave held', best ? `${told} \u00b7 a new best!` : `${told} \u00b7 back to your gate, whole`, 'friend');
        newsSound('objective.won');
        say(best ? 'wave.best' : 'wave.held');
        break;
      }
      case 'lastStanding':
        if (hero.alive) hud.herald('Last one standing', 'Hold on, or the run is over', 'foe');
        else hud.herald('One of yours left', 'Your team is down to its last hero', 'foe');
        newsSound('objective.lost', 0.8);
        say(hero.alive ? 'last.you' : 'last.ours');
        break;
      default:
        break;
    }
  };
  const announce = (news: ObjectiveEvent): void => {
    const view = session.objective;
    if (!view) return;
    const mine = session.me.team;
    const ours = 'team' in news && news.team === mine;
    switch (news.type) {
      case 'roundStart':
        if (view.mode === 'stronghold') hud.herald('Stronghold', 'Hold the lit ring');
        else if (view.mode === 'signalFires') hud.herald('Signal Fires', 'Light the three fires, and keep them burning');
        else hud.herald(news.round === 1 ? 'Ember Run' : `Round ${news.round}`, 'Light the shrine in the middle');
        newsSound('objective.round');
        break;
      case 'ringTaken':
        // In Stronghold the ring changes hands all the time; the bar at the top says whose it is.
        if (view.mode !== 'emberRun') break;
        if (ours) hud.herald('The shrine is lit', 'Your team scores. Push the cart to their gate!', 'friend');
        else hud.herald('The enemy lit the shrine', 'They score. Stop the cart!', 'foe');
        newsSound(ours ? 'objective.won' : 'objective.lost');
        break;
      case 'cartHome':
        if (ours) hud.herald('The cart is home', 'Your team scores', 'friend');
        else hud.herald('The cart reached your gate', 'The enemy scores', 'foe');
        newsSound(ours ? 'objective.won' : 'objective.lost');
        break;
      case 'cartHeld':
        if (ours) hud.herald('The cart is held', news.scored ? 'Your team scores' : 'No point for it: the last one has to be taken', 'friend');
        else hud.herald('Time is up', news.scored ? 'The enemy held the cart, and scores' : 'The enemy held the cart', 'foe');
        newsSound(ours ? (news.scored ? 'objective.won' : 'objective.ours') : news.scored ? 'objective.lost' : 'objective.theirs');
        break;
      case 'campOpen':
        if (ours) hud.herald('Forward camp', 'The cart is halfway: your fallen now come back by the shrine', 'friend');
        else hud.herald('The enemy has a forward camp', 'Their fallen now come back by the shrine', 'foe');
        newsSound(ours ? 'objective.ours' : 'objective.theirs', 0.75);
        break;
      case 'campClosed':
        if (ours) hud.herald('The camp is lost', 'The cart rolled back: you come back at your gate again', 'foe');
        else hud.herald('Their camp is struck', 'The cart rolled back: they come back at their gate again', 'friend');
        newsSound(ours ? 'objective.theirs' : 'objective.ours', 0.75);
        break;
      case 'overtime': {
        // Ember Run's is the cart's; the others' the match's, kept going by the team behind.
        const behind = view.score[mine]! < view.score[1 - mine]!;
        hud.herald('Overtime', view.mode === 'emberRun' ? (view.cart?.team === mine ? 'Stay by the cart!' : 'Clear them off the cart!')
          : view.mode === 'stronghold' ? (behind ? 'Stay in the ring to turn it!' : 'Clear them out of the ring!')
          : behind ? 'Keep at the fire to turn it!' : 'Drive them off the fires!');
        newsSound('objective.overtime');
        break;
      }
      case 'suddenDeath':
        hud.herald('Sudden death', view.mode === 'emberRun' ? 'Level on time: whoever lights the shrine wins' : 'Level on time: the next point wins');
        newsSound('objective.overtime');
        break;
      case 'shrineFlare':
        hud.herald('The shrine flares', 'Outnumber them in the ring to light it');
        audio.play('zone.sunward', null, { gain: 0.6, rate: 0.9 });
        break;
      case 'ringMoved': {
        const to = view.ring ? calledPlace(view.ring.pos) : null;
        hud.herald('The ring moves', to ? `A new ring is being lit at ${to}` : 'A new ring is being lit');
        newsSound('objective.ring');
        break;
      }
      case 'fireLit': {
        const name = fireName(news.index, mine);
        if (ours) hud.herald(`${name} is yours`, 'It scores for your team while it burns', 'friend');
        else hud.herald(`The enemy lit ${name.toLowerCase()}`, 'Stand in its ring to put it out', 'foe');
        newsSound(ours ? 'objective.ours' : 'objective.theirs', 0.85);
        break;
      }
      case 'fireOut':
        // Your own fire going out is told; putting out theirs is told by the bar, and by the lighting that follows.
        if (ours) {
          hud.herald(`${fireName(news.index, mine)} is out`, 'The enemy put it out. Light it again!', 'foe');
          newsSound('objective.theirs', 0.85);
        }
        break;
      case 'blaze':
        if (ours) hud.herald('Blaze!', 'All three fires are yours: double points', 'friend');
        else hud.herald('The enemy blazes', 'They hold all three fires. Take one back!', 'foe');
        newsSound(ours ? 'objective.won' : 'objective.lost');
        break;
      default:
        break;
    }
    say(newsLine(news, view, mine, (index) => firePlace(index, mine)));
  };

  /** Signal Fires: which fire is by each team's gate, as places in the view's list, for the map being played. */
  let firesFor: { map: string; homes: [number, number] } | null = null;
  const fireHomes = (): [number, number] => {
    const def = session.map.objective;
    if (!def) return [1, 2];
    if (firesFor?.map !== session.map.id) firesFor = { map: session.map.id, homes: homeFires(def) };
    return firesFor.homes;
  };
  /** Where a signal fire stands as the player knows it: by their own gate, in the middle, or by the enemy's. */
  const firePlace = (index: number, mine: number): FirePlace => {
    const homes = fireHomes();
    return index === homes[mine as 0 | 1] ? 'near' : index === homes[(1 - mine) as 0 | 1] ? 'far' : 'middle';
  };
  /** A signal fire's name as the player knows it. */
  const fireName = (index: number, mine: number): string => `The ${firePlace(index, mine)} fire`;
  const fireMarks: FireMark[] = [];

  const objectiveFrame: ObjectiveFrame = { what: '', note: '', progress: 0, side: 'none', contested: false, seconds: null, overtime: false, at: null, here: null, fires: null };
  const here: [number, number] = [0, 0];
  const hidden = (u: Unit): boolean => sim.isStealthed(u);
  const objectiveAt = { x: 0, y: 0, z: 0 };
  /** Puts an objective mode into the few words and the one bar at the top of the screen. */
  /**
   * Last Stand's run at the top of the screen: the wave, a mark for each hero standing on either side, and the bar
   * filled as the wave falls. Between waves, the wave to come, with the bar filling red as it nears.
   */
  const describeStand = (view: LastStandView): ObjectiveFrame => {
    const o = objectiveFrame;
    o.contested = false;
    o.overtime = false;
    o.seconds = null;
    o.at = null;
    o.fires = null;
    const [ours, theirs] = view.standing;
    const { number: n, foes } = view.wave;
    if (view.phase === 'fight') {
      here[0] = ours;
      here[1] = theirs;
      o.here = here;
      o.what = `Wave ${n}`;
      o.progress = (foes - theirs) / foes;
      o.side = 'friend';
      o.note = !hero.alive ? 'You are out until the wave is held. Watch your team'
        : theirs === 1 ? 'One foe left!'
        : ours === 1 ? 'You are the last one standing'
        : `${theirs} of ${foes} foes standing \u00b7 ${view.held} held`;
      return o;
    }
    o.here = null;
    if (view.phase === 'over') {
      o.what = 'Overrun';
      o.note = `${view.held} ${view.held === 1 ? 'wave' : 'waves'} held`;
      o.progress = 1;
      o.side = 'foe';
      return o;
    }
    const breath = (view.phase === 'ready' ? LAST_STAND.first : LAST_STAND.rest) * TICK_RATE;
    o.what = `Wave ${n} coming`;
    o.note = view.phase === 'ready' ? `${waveWords(n)} \u00b7 from the far gate` : `${waveWords(n)} \u00b7 ${view.held} held`;
    o.progress = 1 - view.clock / breath;
    o.side = 'foe';
    return o;
  };
  const describe = (view: ObjectiveView, mine: number): ObjectiveFrame => {
    const o = objectiveFrame;
    const sideOf = (team: number): 'friend' | 'foe' | 'none' => (team < 0 ? 'none' : team === mine ? 'friend' : 'foe');
    const ring = view.ring, cart = view.cart;
    o.contested = false;
    o.overtime = view.overtime;
    o.seconds = view.clock >= 0 ? view.clock / TICK_RATE : null;
    o.at = null;
    o.here = null;
    o.fires = null;
    const point = (p: { x: number; y: number; z: number }, lift: number): void => {
      objectiveAt.x = p.x;
      objectiveAt.y = p.y + lift;
      objectiveAt.z = p.z;
      o.at = objectiveAt;
    };
    if (view.fires) {
      const fires = view.fires;
      const homes = fireHomes();
      const near = homes[mine as 0 | 1], far = homes[(1 - mine) as 0 | 1];
      // Nearest the player's gate on the left, the middle, the far one on the right.
      const order = [near, ...fires.map((_, i) => i).filter((i) => i !== near && i !== far), far];
      fireMarks.length = order.length;
      let standing = -1, ours = 0, theirs = 0;
      for (let k = 0; k < order.length; k++) {
        const i = order[k]!, f = fires[i]!;
        const you = hero.alive && standing < 0 && standsIn(f.pos, f.radius);
        if (you) standing = i;
        if (f.owner === mine) ours++;
        else if (f.owner >= 0) theirs++;
        const mark = fireMarks[k] ?? (fireMarks[k] = { owner: 'none', leader: 'none', progress: 0, contested: false, you: false, label: '' });
        mark.owner = sideOf(f.owner);
        mark.leader = sideOf(f.owner >= 0 ? f.owner : f.leader);
        mark.progress = f.progress;
        mark.contested = f.contested;
        mark.you = you;
        mark.label = i === near ? 'Near' : i === far ? 'Far' : 'Middle';
      }
      o.fires = fireMarks;
      if (standing >= 0) {
        const f = fires[standing]!;
        o.progress = f.progress;
        o.side = sideOf(f.owner >= 0 ? f.owner : f.leader);
        o.contested = f.contested;
        o.here = countAt(sim.units, f.pos, f.radius, mine, hidden, here);
        point(f.pos, 4.6);
        o.what = f.owner === mine ? 'Keep your fire' : f.owner >= 0 ? 'Put out their fire' : 'Light the fire';
        o.note = f.contested ? 'Both teams are in the ring'
          : f.owner === mine ? (f.progress < 1 ? 'Burning back up' : 'It burns for your team. Go and take another!')
          : f.owner >= 0 ? 'Stay in the ring until it goes out'
          : f.leader === mine || f.progress === 0 ? 'Your team is lighting it' : 'Scattering their kindling first';
      } else {
        o.what = view.sudden ? 'Sudden death' : 'Hold the fires';
        o.progress = ours / fires.length;
        o.side = ours > 0 ? 'friend' : 'none';
        o.note = view.sudden ? 'Level on time: the next point wins'
          : view.overtime ? (view.score[mine]! < view.score[1 - mine]! ? 'Keep at a fire not yours, or the match ends' : 'Drive them off the fires to win')
          : ours === fires.length ? 'Blaze! All three are yours: double points'
          : theirs === fires.length ? 'The enemy holds every fire. Take one back!'
          : `Your team holds ${ours}, the enemy ${theirs}`;
        // The way to the fire that most wants the player: one of theirs being taken, else the nearest not theirs.
        let best = -1, bestScore = Infinity;
        for (let i = 0; i < fires.length; i++) {
          const f = fires[i]!;
          const d = Math.hypot(f.pos.x - hero.pos.x, f.pos.z - hero.pos.z);
          const threatened = f.owner === mine && (f.progress < 1 || f.inside[(1 - mine) as 0 | 1]! > 0);
          const score = f.owner === mine ? (threatened ? d * 0.5 : Infinity) : d;
          if (score < bestScore) {
            bestScore = score;
            best = i;
          }
        }
        if (best >= 0) point(fires[best]!.pos, 4.6);
      }
      return o;
    }
    if (view.phase === 'march' && cart) {
      const pushing = cart.team === mine;
      o.progress = cart.along / cart.length;
      o.side = sideOf(cart.team);
      o.contested = cart.blocked && cart.pushers > 0;
      o.here = countAt(sim.units, cart.pos, EMBER_RUN.cartReach, mine, hidden, here);
      point(cart.pos, 3);
      if (pushing) {
        o.what = 'Push the cart';
        o.note = cart.blocked
          ? cart.rolling > 0 ? 'Held up, but you are more: it creeps on' : cart.pushers > 0 ? 'An enemy is holding it back' : 'The enemy stands at the cart. Drive them off!'
          : cart.pushers === 0 ? (cart.rolling < 0 ? 'It is rolling back. Stand by it!' : 'Stand by the cart to push it')
          : cart.pushers >= EMBER_RUN.cartSpeed.length ? 'Rolling at full speed' : 'Rolling. More of you push it faster';
      } else {
        o.what = 'Stop the cart';
        o.note = cart.blocked
          ? cart.rolling > 0 ? 'They are more at the cart: it creeps on' : 'Your team is holding it'
          : cart.pushers > 0 ? 'It is rolling. Stand by it to stop it!' : 'Hold them off until the clock runs out';
      }
    } else if (view.phase === 'rest') {
      o.what = view.mode === 'stronghold' ? 'The ring moves' : 'Next round';
      const to = view.mode === 'stronghold' && ring ? calledPlace(ring.pos) : null;
      o.note = view.mode === 'stronghold' ? (to ? `Get to the new ring at ${to}` : 'Get to the new ring') : 'Everyone goes back to their gate';
      o.progress = 0;
      o.side = 'none';
      if (view.mode === 'stronghold' && ring) point(ring.pos, 3.6);
    } else if (ring) {
      const inside = ring.inside[mine as 0 | 1], others = ring.inside[(1 - mine) as 0 | 1];
      o.contested = ring.contested;
      o.here = countAt(sim.units, ring.pos, ring.radius, mine, hidden, here);
      point(ring.pos, view.mode === 'emberRun' ? 5 : 3.6);
      if (view.mode === 'emberRun') {
        // Level on time, whoever lights it wins.
        o.what = view.sudden ? 'Sudden death' : 'Light the shrine';
        o.progress = ring.progress;
        o.side = sideOf(ring.leader);
        // Once it flares, more heroes in the ring than the other team light it even with both there.
        o.note = ring.contested && view.flare ? (inside > others ? 'You outnumber them: lighting it' : inside < others ? 'They outnumber you. Get more in the ring!' : 'Even numbers: outnumber them to light it')
          : ring.contested ? 'Both teams are in the ring'
          : inside > 0 ? (ring.leader === mine || ring.progress === 0 ? 'Your team is lighting it' : 'Putting out their fire')
          : others > 0 ? 'The enemy is lighting it. Get in the ring!'
          : view.sudden ? 'Light the shrine to win' : 'Stand in the ring to light it';
      } else {
        o.what = view.sudden ? 'Sudden death' : 'Hold the ring';
        o.progress = ring.owner >= 0 ? 1 : 0;
        o.side = sideOf(ring.owner);
        o.note = view.sudden ? 'Level on time: the next point wins'
          : view.overtime ? (view.score[mine]! < view.score[1 - mine]! ? 'Stay in the ring, or the match ends' : 'Clear them out of the ring to win')
          : ring.contested ? 'Both teams are in the ring'
          : ring.owner === mine ? (inside > 0 ? 'Your team holds it' : 'It is yours, but only pays while you stand in it')
          : ring.owner >= 0 ? 'The enemy holds it. Take it back!'
          : 'Stand in the ring to score';
      }
    }
    return o;
  };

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
    // Team mates' calls, as the server passed them on.
    for (const c of room.takeCalls()) {
      const seat = room.seatAt(c.seat);
      if (seat && seat !== room.me && seat.team === room.me.team) heardCall(seat, c.call, { at: c.at ?? null, unit: c.unit ?? null, charge: c.charge ?? null });
    }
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
    for (const news of room.takeNews()) announce(news);
    soundNews();
    tellRun();
    if (running && !room.over) playedOnline += dt;
    if (room.over && !resultShown) closeMatch();
    else if (!room.over && resultShown) {
      // The next match has begun.
      replays.newMatch();
      oaths.reset();
      oathHeat.clear();
      medal.clear();
      resultShown = false;
      playedOnline = 0;
      matchPlayed = 0;
      menu.summary(null);
      hud.clearWorld();
      hud.setFallen(null);
      if (!running) menu.setFoot('The next match has started.');
    }
    return alpha;
  };
  /** True once the player has been told that the connection to the server is gone. */
  let lostShown = false;

  /** True while the player's fallen hero is out until the wave is held: in Last Stand, which brings nobody back mid-wave. */
  const outThisWave = (): boolean => !hero.alive && hero.respawnTick < 0 && standing() !== null && !session.over;
  /** Seconds until the player's fallen hero is back. Online the hero keeps its own time, a little ahead of everyone else's. */
  const backIn = (): number => Math.max(0, (hero.respawnTick - (online ? online.world.tickOf(hero) : sim.tick)) / TICK_RATE);

  /** The seat to thank or blame for what a unit did. A skeleton's work is its necromancer's. */
  const byMe = (unitId: number | null): boolean => session.creditTo(unitId) === session.me;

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
      return u !== undefined && (u.hero !== undefined || u.dummy !== undefined);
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
    if (feel.handle(ev, feelContext)) {
      impactHud.defeat(feel.streak);
      say(streakLine(feel.streak));
      // A run of defeats is answered by a war drum, a step higher for each, just after the defeat's own chime.
      if (feel.streak >= 2) audio.play('confirm.streak', null, { great: true, delay: 0.14, pitch: CLIMB[Math.min(feel.streak - 2, CLIMB.length - 1)] });
    }
    if (ev.type === 'death') oathFell(ev.unit, ev.killer);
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
        if (slot && slot !== 'primary' && ev.type !== 'noTarget') sight.used.add(slot);
        else if (!slot) for (const any of ['alt', 'q', 'f', 'ult'] as const) denials.answered(any);
      } else if (ev.type === 'stance') for (const any of ['alt', 'q', 'f', 'ult'] as const) denials.answered(any);
    }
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
        const fromBlast = ev.ability === 'cinderBurst' || ev.ability === 'cinderfall' || ev.ability === 'sparkBurst' || ev.ability === 'emberRain' || ev.ability === 'scorchedExit' || ev.ability === 'starfallRide';
        const from = fromBlast ? lastBlast : source ? v1.set(source.pos.x, source.pos.y, source.pos.z) : v1.set(hero.pos.x, hero.pos.y, hero.pos.z);
        dummies?.onDamage(ev.target, ev.amount, from.x, from.z);
        if (ev.killed) fellBy.set(ev.target, ev.ability);
        if (ev.target === hero.id) {
          // Where it came from, for the arc that points there while the player turns to face it.
          hud.hurt(source && source !== hero ? { x: source.pos.x, z: source.pos.z } : null, Math.min(1, ev.amount / 700));
          const by = session.creditTo(ev.source);
          if (by && by.team !== session.me.team && ev.amount > 0) {
            blowsTaken.push({ by: by.index, ability: ev.ability, amount: ev.amount, at: sim.tick / TICK_RATE });
            if (blowsTaken.length > 80) blowsTaken.shift();
          }
          shake(Math.min(0.3, ev.amount / 2600));
        } else if (byMe(ev.source)) {
          if (target?.hero && target.team !== hero.team && ev.amount > 0) sight.hit = true;
          // Mostly soaked by a shield, the mark and the number are pale blue, as the sound of it is glassy.
          const warded = ev.amount > 0 && ev.absorbed / ev.amount > 0.6;
          hud.hit(ev.killed, ev.amount, warded ? 'ward' : 'body');
          // A tick in the hands for each blow landed, and a knock for one that fells.
          rumbleOwed += ev.killed ? 0.3 : 0.04;
          if (target) hud.damageNumber(ev.target, ev.amount, v1.set(target.pos.x, target.pos.y + target.height + 0.7, target.pos.z), ev.killed, warded);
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
        if (byMe(ev.source) && sim.barriers.find((b) => b.id === ev.barrier)?.team !== hero.team) hud.hit(false, ev.amount, 'wall');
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
      case 'death': {
        const unit = sim.unit(ev.unit);
        // Read below, then forgotten: the next time this hero falls it will be to some other blow.
        const felled = fellBy.get(ev.unit);
        fellBy.delete(ev.unit);
        const fallen = session.seatOf(ev.unit);
        if (unit?.dummy) {
          dummies?.onDeath(ev.unit);
          const at = dummies?.center(ev.unit);
          if (at) fx.strawBurst(at);
          if (!unit.dummy.friendly) hud.kill(unit.dummy.tough ? 'Armoured dummy' : 'Training dummy', true);
        } else if (fallen) {
          const by = session.creditTo(ev.killer);
          // Every fallen hero gives off a breath of light (kitFx); one the player put down themselves goes out in embers too.
          if (by === session.me && fallen !== session.me) fx.heroFall(ev.pos);
          const team = session.me.team;
          const named = (seat: Seat): FeedHero => ({ name: seat.name, hero: seat.hero, body: seat.body, friend: seat.team === team, card: seat.card ?? null });
          if (fallen.team !== team) lastFoeDown = fallen.name;
          hud.feed(by && by !== fallen ? named(by) : null, named(fallen), felled ?? null, by === session.me || fallen === session.me);
          if (by === session.me && fallen !== session.me) hud.kill(fallen.name);
          if (fallen === session.me) {
            hud.setFallen(standing() ? -1 : backIn());
            const harm = recapOf(blowsTaken, sim.tick / TICK_RATE).flatMap((r) => {
              const seat = session.seats.find((x) => x.index === r.by);
              return seat ? [{ who: named(seat), total: r.total, ability: r.ability }] : [];
            });
            blowsTaken.length = 0;
            hud.fallenAccount(by && by !== fallen ? named(by) : null, felled ?? null, harm);
            replays.fallen(ev, felled ?? null);
          }
        }
        break;
      }
      case 'frozen':
        dummies?.onHeld(ev.unit, ev.ability === 'frostRing');
        break;
      case 'respawn':
        dummies?.onRespawn(ev.unit);
        if (ev.unit === hero.id) {
          hud.setFallen(null);
          faceSpawn();
          // Back in play: the replay of the fall gives way at once.
          if (!closing) replays.stop();
        }
        break;
      case 'beam':
        if (!mine) break;
        shake(0.22 + ev.charge * 0.3);
        break;
      case 'frostRing':
        if (!mine) break;
        burst(0x9fe2ff, 0.4);
        shake(0.16);
        break;
      case 'shield': {
        // A shield of holy light on the player themselves is told by a glow at the edge of their sight while it holds.
        if (ev.target === hero.id && ev.ability === 'shieldingVow') vowUntil = sim.tick + Math.round(ev.duration * TICK_RATE);
        // A shield the player gave someone else rises over them as a pale blue number, as a heal rises green.
        const target = sim.unit(ev.target);
        if (ev.target !== hero.id && byMe(ev.source) && target) {
          hud.shieldNumber(ev.target, ev.amount, v1.set(target.pos.x, target.pos.y + target.height + 0.7, target.pos.z));
          if (target.dummy) dummies?.onMend(ev.target);
        }
        break;
      }
      case 'teleport':
        // Reeled back along a Duskstep, the eye is snatched in rather than thrown wide: the feel does that.
        if (!mine || feel.steppedBack) break;
        burst(STEP_FLASH[heroId] ?? 0xffffff, 0.55);
        fovKick = 13;
        break;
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
        // A Vaulting Rush comes down hard enough to feel, though far short of an Avalanche.
        const vault = ev.type === 'burst' && ev.ability === 'vaultingRush';
        const heavy = ev.type === 'meteorImpact' || ev.ability === 'avalanche' || ev.ability === 'ossuaryGiant' || vault;
        if (!heavy) break;
        lastBlast.set(ev.pos.x, ev.pos.y, ev.pos.z);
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
        if (mine && slotOf.get(ev.ability) === 'f') fovKick = 9;
        break;
      case 'strikeCall':
        // Going up on a Starfall Ride, the world goes white with fire and the view goes with her.
        if (mine && ev.kind === 'starfallRide') {
          burst(0xffa256, 0.9);
          ride = { from: { ...hero.pos }, to: { ...ev.pos }, start: sim.tick, ticks: Math.max(1, Math.round(ev.delay * TICK_RATE)) };
        }
        break;
      case 'strikeLand':
        lastBlast.set(ev.pos.x, ev.pos.y, ev.pos.z);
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
      case 'noTarget':
        if (mine && time > quietUntil) {
          quietUntil = time + 1.5;
          hud.notice('No one in your sights for that.', 1.4);
        }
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
      if (u.kind !== 'hero' && !(u.kind === 'dummy' && !u.dummy?.friendly)) continue;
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
    // In Last Stand the fallen are out until the wave is held, with no time to tell.
    const out = outThisWave();
    const down = fight && !hero.alive && (hero.respawnTick >= 0 || out);
    const back = !down ? 0 : out ? -1 : backIn();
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

  const advance = (rawDt: number): void => {
    const dt = Math.min(0.1, rawDt);
    time += dt;
    // A replay is only for someone watching the match: the menu put up over it takes it away.
    if (!running && replays.busy) replays.stop();
    // The controller: in play it moves, looks and presses; with the menu up, it finds its way round the menu.
    pad.poll();
    if (running) input.padFrame(dt, padHelp(dt));
    else menu.padFrame(dt, pad);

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

    drawnAlpha = alpha;
    // The controller shakes with the blows of the frame, if the player wants it to.
    if (rumbleOwed > 0.02 && settings.rumble && running) {
      const owed = Math.min(1, rumbleOwed);
      pad.rumble(owed * 1.4, 0.15 + owed * 2, 60 + owed * 220);
    }
    rumbleOwed = 0;

    // ---- camera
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
    const eyeHeight = BODY.eyeHeight * (1 - slump * 0.74) * (1 - sunk * 0.8);

    gfx.camera.position.set(px, feetY + eyeHeight + stepOffset + gait.lift, pz);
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
        gfx.camera.position.set(rideAt.x, rideAt.y + eyeHeight, rideAt.z);
        gfx.flash(0xff9a4a, 0.22 + riding * 0.14);
      }
    }
    gfx.camera.rotation.set(input.pitch + kick + shakePitch, input.yaw + shakeYaw, shakeRoll + slump * 0.42 + (feel.roll + gait.roll) * settings.shake);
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
    actors.showOwn(standBack > 0.03 || (intro.active && intro.dive < 0.55));
    document.body.classList.toggle('stood-back', standBack > 0.3);
    if (standBack > 0) placeStoodBack(px, feetY, pz);

    fovKick *= Math.exp(-dt * 7);
    const focusTarget = heroState.charging ? heroState.charge : heroState.targeting ? 0.35 : 0;
    focus += (focusTarget - focus) * Math.min(1, dt * (focusTarget > focus ? 6 : 14));
    gfx.fovOffset = fovKick - focus * 7 + lens + riding * 11 + feel.fov * settings.shake;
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
    if (intro.active && running) {
      input.setView(introLook.yaw, introLook.pitch);
      intro.overlay.fit(canvas.clientWidth, canvas.clientHeight, settings.hudWidth);
      const eyeFov = verticalFov(settings.fov);
      const opening = intro.update(dt, gfx.camera, { x: px, y: feetY + eyeHeight, z: pz, yaw: introLook.yaw, pitch: introLook.pitch, fov: eyeFov });
      if (opening !== null) gfx.fovOffset = opening - eyeFov;
      else endIntro(true);
      for (const g of gestures) {
        if (g.done || intro.elapsed < g.at) continue;
        g.done = true;
        actors.emote(g.unit, 'own');
      }
    }
    // With the menu up, the camera leaves the eye to look at the chosen hero standing in the world.
    const staged = !running && menu.staged;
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
    const width = canvas.clientWidth, height = Math.max(1, canvas.clientHeight);
    menu.fit(width, height);
    const stageFov = stage.update(staged, dt, gfx.camera, width / height, menu.across(width), menu.dragging);
    if (stageFov !== null) gfx.fovOffset = stageFov - verticalFov(settings.fov);
    if (debugEye) {
      gfx.camera.position.set(...debugEye.at);
      gfx.camera.lookAt(...debugEye.look);
      gfx.camera.updateMatrixWorld();
      gfx.fovOffset = debugEye.fov - verticalFov(settings.fov);
    }
    menu.update(dt);

    // ---- hands and weapon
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
    view.setShown(hero.alive && !ride && !asleep && !staged && !debugEye && !replays.showing && standBack < 0.03 && !intro.active, heroState.stance === 'cat' || heroState.stance === 'bear' ? heroState.stance : '');
    // An axe thrown to come back is out of the hand until it is caught, and a planted shield is off the arm.
    const axeAway = primaryForm === 'returningAxe' && sim.projectiles.some((p) => p.kind === 'returningAxe' && p.owner === hero.id);
    const shieldDown = altForm === 'plantedShield' && sim.barriers.some((b) => b.kind === 'plantedShield' && b.owner === hero.id);
    view.setCarried(!axeAway, !shieldDown, primaryForm === 'twinHatchets' ? HATCHET_SIZE : 1);
    // A blow that has just landed holds the arms still in it for a moment.
    view.update(feel.armsDt(dt), viewState, gfx.camera.quaternion);

    // ---- everything that happened in the rules since the last frame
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
    }
    lastUlt = heroState.ult;
    lastUltOf = hero.id;

    sound.goal = session.objective;
    director.frame(sound, dt, running, time);
    // Music follows the match: see audio/music.ts for when it plays.
    const fight = session.mode !== 'practice';
    if (fight && entered && !session.over && (running || (online !== null && !online.spent))) matchPlayed += dt;
    music.scene({
      menu: !running,
      match: !fight || !entered ? 'none' : session.over ? 'over' : 'on',
      played: matchPlayed,
      closing: fight && closingStretch({ ticksLeft: session.ticksLeft, score: session.score, target: SKIRMISH.target, objective: session.objective }),
    });
    music.frame(dt);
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
    else audio.setEar(gfx.camera.position.x, ride ? gfx.camera.position.y : feetY + BODY.eyeHeight, gfx.camera.position.z, input.yaw);
    // The place's own sound is heard from there too (a replay's is held back while it plays).
    sound.ear = watchedSeat ? watchCam.eye : null;

    // A match on a server goes on with the menu up, and is drawn going on behind it.
    const worldDt = running || (online !== null && !online.spent) ? dt : 0;
    world.update(time);
    for (const body of bodies) body.update(dt);
    dummies?.update(sim, alpha, worldDt);
    actors.update(sim, alpha, worldDt, time, gfx.camera.position);
    // Grass parts around everyone walking through it and lies trodden behind them (see render/trample.ts).
    trample(gfx.renderer, sim.units, alpha, gfx.camera.position, worldDt);
    fx.setViewport(canvas.height, gfx.camera.fov);
    kit.update(sim, alpha, worldDt, time);
    fx.update(sim, alpha, worldDt, time);

    // ---- on-screen display
    hudFrame.hp = hero.alive ? hero.hp : 0;
    hudFrame.maxHp = hero.maxHp;
    hudFrame.shield = hero.shield;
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
    hud.facing(hero.pos.x, hero.pos.z, input.yaw);
    // An assist counted for the player: told under the crosshair with the name of the foe who fell. Online the
    // count can come a moment after the defeat, so this watches the count rather than the defeat.
    if (session.me.assists > assistsTold && lastFoeDown) hud.assist(lastFoeDown);
    assistsTold = session.me.assists;
    for (const slot of denials.update(worldDt)) hud.denied(slot);
    hud.update(worldDt, hudFrame);
    watchOaths(worldDt, alpha);
    impactHud.update(worldDt);
    watchGuide(worldDt);
    watchTrial(worldDt);
    // On the frame's own clock, so that the result is still said with the menu up after the match.
    watchAnnouncer(dt);
    const yardNow = yardHere();
    yardTag.show(running && !intro.active && !replays.showing && yardNow !== null, yardNow?.yard ?? settings.yard, yardNow?.partner?.name, pad.inUse && pad.kind ? padName(pad.kind, 'menu', true) : 'Esc');
    const run = standing();
    if (session.mode !== 'practice') {
      const team = session.me.team;
      // Last Stand's score is who stands on each side, on the clock of the wave or of the breath before the next.
      if (run) {
        hud.setScore(run.standing[0], run.standing[1], Math.max(0, session.ticksLeft / TICK_RATE));
        hud.setGoal(run.phase === 'fight' ? `Wave ${run.wave.number}` : run.phase === 'over' ? 'Overrun' : `Wave ${run.wave.number} next`);
      } else hud.setScore(session.score[team]!, session.score[1 - team]!, Math.max(0, session.ticksLeft / TICK_RATE));
      hud.setRoster(rosterFaces(session.seats, session.me, (unit) => (online ? online.world.tickOf(unit) : sim.tick)));
      if (!hero.alive && hero.respawnTick >= 0) hud.setFallen(backIn());
      else if (outThisWave()) hud.setFallen(-1);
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
      hud.setObjective(describe(objective, session.me.team));
    } else hud.setObjective(run ? describeStand(run) : null);

    // Holding Tab puts up the scoreboard over the match, the way the player keeps playing.
    if (session.mode !== 'practice' && running && !resultShown && (input.active('scores') || debugBoard)) {
      const team = session.me.team;
      const goal = goalOf();
      hud.setBoard(run
        ? { title: matchTitle(), ours: run.standing[0], theirs: run.standing[1], goal: `Wave ${run.wave.number} \u00b7 ${run.held} held`, rows: tallyRows(false) }
        : { title: matchTitle(), ours: session.score[team]!, theirs: session.score[1 - team]!, goal: goal > 0 ? `First to ${goal}` : '', rows: tallyRows(false) });
    } else hud.setBoard(null);

    const eye = { x: gfx.camera.position.x, y: gfx.camera.position.y, z: gfx.camera.position.z };
    for (const { unit: held, tag, seat } of tagged) {
      // A seat is asked for its unit each frame: online the match swaps the object for a newer one.
      // A dummy is looked up by its id for the same reason, in free play online.
      const unit = seat ? seat.unit : (sim.unit(held.id) ?? held);
      tag.frozen = sim.isFrozen(unit);
      tag.burning = seat !== null && oaths.lit(seat.index);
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
      gfx.fovOffset = THEATRE.fov - verticalFov(settings.fov);
      gfx.calm();
      const at = replays.theatre.cameraAt;
      audio.setEar(at.x, at.y, at.z, replays.theatre.cameraYaw);
    }

    realEyeMoved(gfx.camera.position, dt);
    // The tints at the edges of sight are about the player's own eye, which the camera has left.
    if (staged || intro.active || watchedSeat) gfx.calm();
    if (drawing) gfx.render(dt);
    else gfx.fade(dt);

    // ---- frame rate, and stepping the picture quality down if it is struggling
    fpsFrames++;
    fpsTime += rawDt;
    if (fpsTime >= 0.5) {
      const fps = fpsFrames / fpsTime;
      hud.setFps(settings.showFps ? fps : null, online && !online.spent && online.lost === null ? online.net.stats.pingMs : null);
      if (running && settings.autoQuality && settings.quality !== 'low' && !document.hidden) {
        if (grace > 0) grace -= fpsTime;
        else {
          slowTime = fps < 42 ? slowTime + fpsTime : Math.max(0, slowTime - fpsTime * 0.5);
          if (slowTime >= 3) {
            settings.quality = settings.quality === 'high' ? 'medium' : 'low';
            applyQuality(settings.quality);
            saveSettings(settings);
            menu.showQuality(settings.quality);
            hud.notice(`Picture quality set to ${QUALITY_NAMES[settings.quality]} to keep things smooth. You can change it in the menu (Esc).`, 7);
            slowTime = 0;
            grace = 5;
          }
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
  menu.setReady();
  hud.setShown(false);
  showAction();
  // The picture held up while the game loaded gives way once the hero stands in the world, two frames on.
  void Promise.race([stage.ready, new Promise((resolve) => setTimeout(resolve, 6000))]).then(() =>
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
      get guide() { return guide; },
      get breakables() { return breakVisuals; },
      watch,
      get watched() { return watched; },
      get trial() { return trial; },
      trialCard,
      intro,
      replays,
      gfx, input, pad, hud, menu, stage, fx, kit, audio, music, settings, builds, challenges, subtitles, account, THREE, view, props, guideCard,
      oaths, medal,
      lens(degrees: number) { lens = degrees; },
      /** Stands a hero body in the world, for pictures. */
      async stand(classId: string, body: Body, x: number, y: number, z: number, yaw = 0, clip = 'idle') {
        const model = await loadHero(classId, body, 'full', mood.style.bandSoft < 0.5);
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
        Object.assign(settings, { mode: config.mode, hero: config.hero, body: config.body, difficulty: config.difficulty ?? settings.difficulty, game: config.game ?? 'skirmish', map: config.map ?? settings.map });
        // A build asked for here becomes the player's own choice, so that Play carries on with it. In a match
        // the forms must be earned, or the page opened with ?unlock=all.
        for (const slot of ABILITY_SLOTS) if (build?.[slot] !== undefined) builds.choose(config.hero, slot, formsOf(config.hero, slot)[build[slot]] ?? '');
        if (config.mode !== 'online') begin(config);
        else if (!(await join(config))) throw new Error('Could not join the match server.');
        await Promise.all([actors.ready, armsReady, props.ready, dummies?.ready]);
      },
      play,
      pause() { setRunning(false); },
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
        makeCall(call, at, unit);
      },
      /** Has the seat numbered `index` make a team call, as though it came from them (or the server). */
      teamCall(index: number, call: CallId, o: { at?: { x: number; y: number; z: number } | null; unit?: number | null; charge?: number | null } = {}) {
        const seat = session.seats.find((x) => x.index === index);
        if (seat) heardCall(seat, call, o);
      },
      callsView,
      chatView,
      /** Makes an emote, as the emote wheel would. */
      emote(id: EmoteId) { makeEmote(id); },
      get standBack() { return standBack; },
    };
    if (!params.has('menu')) play();
  }
};

start().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML(
    'beforeend',
    `<pre style="position:fixed;inset:0;margin:0;z-index:9;background:#1c141e;color:#fff;padding:24px;white-space:pre-wrap;font:14px monospace">Oathfire could not start.\n\n${String((err as Error)?.stack ?? err)}</pre>`,
  );
});
