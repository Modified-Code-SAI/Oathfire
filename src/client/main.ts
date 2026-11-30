// Entry point. One sitting of play at a time: the practice yard, or a match of two
// teams of five with bots in every seat but the player's.
//
// The rules run at a fixed 60 steps a second; drawing happens as fast as the
// screen allows and glides between steps. Looking around is applied the moment
// the mouse moves, so the view never waits for the rules.

import '@fontsource/cinzel/latin-700.css';
import '@fontsource/alegreya-sans/latin-500.css';
import '@fontsource/alegreya-sans/latin-700.css';
import '@fontsource/alegreya-sans/latin-800.css';
import * as THREE from 'three';
import { ABILITY_SLOTS, type AbilitySlot, BODY, type Body, DT, HERO_DATA, HERO_IDS, type HeroId, PYROMANCER, TICK_RATE, formOf, formsOf } from '../sim/data';
import { YARD } from '../sim/maps/yard';
import { initPhysics } from '../sim/physics';
import type { Sim } from '../sim/sim';
import type { HeroState, InputCmd, SimEvent, Unit } from '../sim/types';
import { GameAudio, type SoundState } from './audio/audio';
import { type SoundContext, SoundDirector } from './audio/director';
import { Builds, browserKeeper } from './builds/store';
import { Hud, type HudFrame, type ResultRow, type TagFrame } from './hud/hud';
import { Input } from './input';
import { SKIRMISH, type Seat, Session, type SessionConfig } from './match/session';
import { Actors, CARRY, HATCHET_SIZE } from './render/actors';
import { DummyVisuals } from './render/dummies';
import { Effects, ridePath } from './render/fx';
import { type HeroModel, loadHero } from './render/heroModel';
import { KitFx } from './render/kitFx';
import { DEFAULT_MOOD, MOODS } from './render/mood';
import { GameRenderer } from './render/renderer';
import { HOLD, RESTS, REST_POS, REST_ROT, ViewModel, type ViewState } from './render/viewmodel';
import { PAW_SEATS } from './render/beastPaws';
import { MATCH_SCREENS } from './match/arena';
import { YARD_PROPS, underProp } from './match/props';
import { YardProps } from './render/props';
import { buildWorld } from './render/world';
import { QUALITY, type Quality, loadSettings, saveSettings } from './settings';

/** A value that chases zero with a damped spring; kicks make it bounce. */
class Spring {
  x = 0;
  v = 0;
  constructor(
    private readonly stiffness: number,
    private readonly damping: number,
  ) {}
  step(dt: number): number {
    const h = dt / 2;
    for (let i = 0; i < 2; i++) {
      this.v += (-this.x * this.stiffness - this.v * this.damping) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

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

/** Forms that run on a clock while no pose is taken. The meter under the crosshair shows how long each has left. */
const CLOCKED: ReadonlySet<string> = new Set(['searingSweep', 'ironhide', 'doubleStep']);

const start = async (): Promise<void> => {
  const settings = loadSettings();
  const params = new URLSearchParams(location.search);
  const debug = params.has('debug');
  const forced = params.get('quality');
  if (forced === 'low' || forced === 'medium' || forced === 'high') {
    settings.quality = forced;
    settings.autoQuality = false;
  }
  // What to play can be set in the address, which the play-test robot uses.
  const askedMode = params.get('mode'), askedHero = params.get('hero'), askedBody = params.get('body');
  if (askedMode === 'practice' || askedMode === 'skirmish') settings.mode = askedMode;
  if (HERO_IDS.includes(askedHero as HeroId)) settings.hero = askedHero as HeroId;
  if (askedBody === 'male' || askedBody === 'female') settings.body = askedBody;

  // The form of each button the player carries, and the ones they have earned. ?unlock=all opens every form for a look.
  const builds = new Builds(browserKeeper(), params.get('unlock') === 'all');

  const audio = new GameAudio();
  audio.setVolume(settings.volume);
  const director = new SoundDirector(audio);

  let running = false;
  let everPlayed = false;
  // Late-bound, because the menu is on screen before the world has finished building.
  let applySetting: (key: keyof typeof settings) => void = () => {};
  let play: () => void = () => {};
  let showAction: () => void = () => {};
  const hud = new Hud(document.getElementById('ui')!, settings, {
    onPlay: () => play(),
    onSettings: (_s, key) => {
      applySetting(key);
      saveSettings(settings);
      if (key === 'volume') showSound();
      if (key === 'difficulty') showAction();
    },
    onSoundTest: () => {
      audio.start();
      audio.test();
    },
    onChoice: () => {
      saveSettings(settings);
      showAction();
    },
  }, builds);
  // ---------------------------------------------------------- sound check
  //
  // Browsers can hold sound back until a click or key press, and a sound device can drop out.
  // The game cannot fix a muted tab, but it can keep trying and say plainly what it sees.

  const showSound = (): void => {
    const state = audio.state;
    if (state === 'on' && settings.volume === 0) hud.setSound('Sound is on, but Volume is set to 0.', true);
    else hud.setSound(SOUND_LINES[state], state !== 'idle' && state !== 'on');
  };
  let soundWasOff = false;
  audio.onState = (state) => {
    showSound();
    const off = state === 'blocked' || state === 'stuck' || state === 'none';
    if (running && state === 'blocked') hud.notice('Your browser is holding the sound back. Click or press a key to turn it on.', 8);
    else if (running && off) hud.notice('Sound is not reaching your speakers. Press Esc for the sound check.', 8);
    else if (running && state === 'on' && soundWasOff) hud.notice('Sound is back on.', 3);
    soundWasOff = off;
  };
  showSound();
  for (const type of ['pointerdown', 'mousedown', 'keydown'] as const) {
    window.addEventListener(type, () => audio.wake(), { capture: true, passive: true });
  }

  // Let the menu paint before the heavy set-up starts.
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

  await initPhysics();
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const gfx = new GameRenderer(canvas, QUALITY[settings.quality]);
  gfx.setFov(settings.fov);
  // The look of the world. A different one can be tried with ?mood= while the choice is open.
  const mood = MOODS[params.get('mood') ?? ''] ?? DEFAULT_MOOD;
  gfx.setMood(mood);
  // The practice yard and the match are played on the same ground.
  const world = buildWorld(YARD, QUALITY[settings.quality].shadowMap, mood, MATCH_SCREENS, underProp);
  gfx.scene.add(world.group);
  // The racks, stalls, cart, well and statues that stand about it, in practice and in a match alike.
  const props = new YardProps(YARD_PROPS);
  gfx.scene.add(props.group);
  world.thin?.(QUALITY[settings.quality].grass);

  const input = new Input(canvas, settings);
  const view = new ViewModel(gfx.viewScene);
  view.setMood(mood);
  // The sky lights the world, and the hands in front of the eye with it.
  world.dress?.(gfx.renderer, gfx.scene, (sky, strength) => view.lightFromSky(sky, strength));

  // ------------------------------------------------- the sitting of play
  //
  // Everything below is made again each time a new sitting starts.

  let session!: Session;
  let sim!: Sim;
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
  // Marks drawn on the ground (the meteor's circle, a frost ring) ask the map where the ground is,
  // so they follow steps and slopes. Looks down from a little above; inside something solid counts as no ground.
  const DOWN = { x: 0, y: -1, z: 0 };
  const groundAt = (x: number, z: number, near: number): number => {
    const hit = sim.collision.raycast({ x, y: near + 2.5, z }, DOWN, 9);
    return hit && hit.distance > 0.01 ? near + 2.5 - hit.distance : near;
  };
  const fx = new Effects(gfx.scene, world.flamePoints, groundAt);
  const muzzle = new THREE.Vector3();
  const kit = new KitFx(fx, {
    muzzle: (unit, out) => {
      if (unit !== hero.id) return actors.muzzle(unit, out);
      out.copy(muzzle);
      return true;
    },
    me: () => hero,
  });

  // ------------------------------------------------------------ settings

  const applyQuality = (quality: Quality): void => {
    const profile = QUALITY[quality];
    gfx.setQuality(profile);
    const shadow = world.sun.shadow;
    if (shadow.mapSize.x !== profile.shadowMap) {
      shadow.mapSize.set(profile.shadowMap, profile.shadowMap);
      shadow.map?.dispose();
      shadow.map = null;
    }
    world.thin?.(profile.grass);
  };
  applySetting = (key) => {
    if (key === 'fov') gfx.setFov(settings.fov);
    else if (key === 'volume') audio.setVolume(settings.volume);
    else if (key === 'quality') {
      settings.autoQuality = false;
      applyQuality(settings.quality);
    }
  };
  window.addEventListener('resize', () => gfx.resize());

  // ------------------------------------------------------------ the frame

  let debugCmd: Partial<InputCmd> = {};
  const pending: SimEvent[] = [];
  let acc = 0;
  let last = performance.now();
  let time = 0;

  // Camera feel.
  const landDip = new Spring(150, 15);
  const recoil = new Spring(210, 17);
  let stepOffset = 0;
  let lastFeetY = 0;
  let smoothStep = false;
  let fovKick = 0;
  /** A longer or wider lens for the picture-taking tools, in degrees. */
  let lens = 0;
  let focus = 0;
  let trauma = 0;
  let bobPhase = 0;
  let bobAmount = 0;
  /** 0 standing, 1 lying where the hero fell. */
  let slump = 0;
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
    charging: false,
    charge: 0,
    targeting: false,
    ult: 0,
    stance: '',
    gauge: 0,
  };

  const shake = (amount: number): void => {
    trauma = Math.min(1, trauma + amount);
  };

  /** What the menu says to play. */
  const chosen = (): SessionConfig => ({ mode: settings.mode, hero: settings.hero, body: settings.body, difficulty: settings.difficulty, build: builds.buildFor(settings.hero, settings.mode) });
  /** True if what the menu shows is not what is being played, so Play must start afresh. */
  const choiceChanged = (): boolean =>
    session.over || settings.mode !== session.config.mode || settings.hero !== session.config.hero || settings.body !== session.config.body ||
    // A different form on any button is a different hero to play.
    ABILITY_SLOTS.some((slot) => builds.buildFor(settings.hero, settings.mode)[slot] !== heroState.build[slot]) ||
    // How good the bots are only matters where there are bots.
    (settings.mode === 'skirmish' && settings.difficulty !== (session.config.difficulty ?? 'normal'));

  /** Starts a new sitting: the practice yard, or a match. */
  const begin = (config: SessionConfig): void => {
    dummies?.dispose();
    dummies = null;
    actors?.dispose();
    kit.reset();
    fx.reset();
    director.reset();
    ride = null;
    hud.clearWorld();
    pending.length = 0;

    session = new Session(config);
    sim = session.sim;
    hero = session.me.unit;
    heroState = hero.hero!;
    heroId = config.hero;
    sound = { sim, me: hero };
    slotOf = new Map(ABILITY_SLOTS.map((slot) => [formOf(heroId, slot, heroState.build), slot]));
    onAClock = ABILITY_SLOTS.some((slot) => CLOCKED.has(formOf(heroId, slot, heroState.build)));
    primaryForm = formOf(heroId, 'primary', heroState.build);
    altForm = formOf(heroId, 'alt', heroState.build);
    const ultForm = formOf(heroId, 'ult', heroState.build);
    targetRadius = ultForm === 'emberRain' ? PYROMANCER.emberRain.radius : ultForm === 'starfallRide' ? PYROMANCER.starfallRide.radius : PYROMANCER.cinderfall.radius;
    // The names the rules use for a few things differ from the name of the button that makes them.
    slotOf.set('thunderheadTotem', 'ult');
    slotOf.set('thrall', 'q');

    if (config.mode === 'practice') dummies = new DummyVisuals(gfx.scene, sim, mood.realm !== undefined);
    actors = new Actors(gfx.scene, session, false);
    tagged = [];
    for (const unit of sim.units) {
      if (unit.dummy) tagged.push({ unit, seat: null, tag: { id: unit.id, pos: new THREE.Vector3(), fraction: 1, show: false, tough: unit.dummy.tough, frozen: false } });
    }
    for (const seat of session.seats) {
      if (seat === session.me) continue;
      const side = seat.team === session.me.team ? 'friend' : 'foe';
      tagged.push({ unit: seat.unit, seat, tag: { id: seat.unit.id, pos: new THREE.Vector3(), fraction: 1, show: false, tough: false, frozen: false, name: seat.name, side } });
    }

    world.setMatch?.(config.mode === 'skirmish');
    armsReady = view.setHero(heroId, config.body, CARRY[heroId]).catch((error: unknown) => console.warn("Oathfire: the hero's arms did not load.", error));
    hud.setHero(heroId, config.body, heroState.build);
    hud.setMode(config.mode, SKIRMISH.target);
    hud.setResult(null);
    hud.setFallen(null, '');

    input.setView(hero.yaw, 0);
    acc = 0;
    stepOffset = 0;
    lastFeetY = hero.pos.y;
    slump = 0;
    trauma = 0;
    fovKick = 0;
    hudFrame.maxHp = hero.maxHp;
  };

  // ------------------------------------------------------- play and pause

  const setRunning = (on: boolean): void => {
    running = on;
    if (on) everPlayed = true;
    hud.setMenu(!on);
    showAction();
    if (on) hud.setFoot('');
  };
  showAction = () => {
    hud.setAction(!everPlayed ? 'Play' : choiceChanged() ? (settings.mode === 'skirmish' ? 'Start a new match' : 'Go to the practice yard') : 'Resume');
  };
  play = () => {
    audio.start();
    audio.click();
    if (choiceChanged()) begin(chosen());
    if (debug) setRunning(true);
    else input.lock();
  };
  input.onLockChange = (locked) => setRunning(locked);
  document.addEventListener('pointerlockerror', () => {
    hud.setFoot('The browser was not ready to capture the mouse. Click Play once more.', true);
  });

  /** The match is over: free the mouse and show how it went. */
  const finish = (): void => {
    const mine = session.me.team;
    const rows: ResultRow[] = session.seats
      .map((seat) => ({ name: seat.name, role: HERO_DATA[seat.hero].role, friend: seat.team === mine, you: seat === session.me, defeats: seat.defeats, falls: seat.falls }))
      .sort((a, b) => Number(b.friend) - Number(a.friend) || b.defeats - a.defeats || a.falls - b.falls);
    const outcome = session.winner === -1 ? 'draw' : session.winner === mine ? 'won' : 'lost';
    hud.setResult({ outcome, ours: session.score[mine]!, theirs: session.score[1 - mine]!, rows });
    // A match played to its end counts toward the next form of the hero it was played as.
    hud.showEarned(builds.matchEnded(session.config.hero, SKIRMISH.minutes * 60 - session.ticksLeft / TICK_RATE, true));
    if (debug) setRunning(false);
    else if (document.pointerLockElement) document.exitPointerLock();
    else setRunning(false);
  };

  const tick = (): void => {
    const cmd = { ...input.sample(), ...debugCmd };
    if (debugCmd.yaw !== undefined) input.yaw = cmd.yaw;
    if (debugCmd.pitch !== undefined) input.pitch = cmd.pitch;
    const groundedBefore = hero.grounded;
    let jumped = false;
    for (const ev of session.step(cmd)) {
      pending.push(ev);
      if ((ev.type === 'teleport' || ev.type === 'respawn') && ev.unit === hero.id) jumped = true;
    }
    // Stairs and kerbs are climbed in a single step; the camera glides over them instead.
    smoothStep = groundedBefore && hero.grounded && !jumped;
    if (jumped) stepOffset = 0;
    director.tick(sound);
    if (session.over) finish();
  };

  /** The seat to thank or blame for what a unit did. A skeleton's work is its necromancer's. */
  const byMe = (unitId: number | null): boolean => session.creditTo(unitId) === session.me;

  /** Hands each thing that happened in the rules to graphics, sound and the display. */
  const dispatch = (ev: SimEvent): void => {
    kit.handle(ev, sim);
    actors.handle(ev);
    director.handle(ev, sound);
    const mine = 'unit' in ev && ev.unit === hero.id;
    switch (ev.type) {
      case 'fire':
        if (!mine) break;
        view.onFire();
        hud.fired();
        recoil.v += 0.5;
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
        if (ev.target === hero.id) {
          // Where it came from, as a turn from the way the player faces: 0 ahead, a quarter turn to the right.
          let bearing: number | null = null;
          if (source && source !== hero) {
            const dx = source.pos.x - hero.pos.x, dz = source.pos.z - hero.pos.z;
            const sin = Math.sin(input.yaw), cos = Math.cos(input.yaw);
            bearing = Math.atan2(dx * cos - dz * sin, -dx * sin - dz * cos);
          }
          hud.hurt(bearing, Math.min(1, ev.amount / 700));
          shake(Math.min(0.3, ev.amount / 2600));
        } else if (byMe(ev.source)) {
          hud.hit(ev.killed);
          if (target) hud.damageNumber(ev.target, ev.amount, v1.set(target.pos.x, target.pos.y + target.height + 0.7, target.pos.z), ev.killed);
        }
        break;
      }
      case 'death': {
        const unit = sim.unit(ev.unit);
        const fallen = session.seatOf(ev.unit);
        if (unit?.dummy) {
          dummies?.onDeath(ev.unit);
          const at = dummies?.center(ev.unit);
          if (at) fx.strawBurst(at);
          hud.kill(unit.dummy.tough ? 'Armoured dummy' : 'Training dummy');
        } else if (fallen) {
          const by = session.creditTo(ev.killer);
          const team = session.me.team;
          hud.feed(by ? by.name : '', by ? by.team === team : false, fallen.name, fallen.team === team, by === session.me || fallen === session.me);
          if (by === session.me && fallen !== session.me) hud.kill(fallen.name);
          if (fallen === session.me) hud.setFallen((hero.respawnTick - sim.tick) / TICK_RATE, by && by !== fallen ? by.name : '');
        }
        break;
      }
      case 'respawn':
        dummies?.onRespawn(ev.unit);
        if (ev.unit === hero.id) {
          hud.setFallen(null, '');
          input.setView(hero.yaw, 0);
          lastFeetY = hero.pos.y;
        }
        break;
      case 'beam':
        if (!mine) break;
        view.onLance(ev.charge);
        recoil.v += 1.1 + ev.charge * 1.6;
        shake(0.22 + ev.charge * 0.3);
        break;
      case 'frostRing':
        if (!mine) break;
        view.onFrost();
        gfx.flash(0x9fe2ff, 0.4);
        shake(0.16);
        break;
      case 'teleport':
        if (!mine) break;
        view.onBlink();
        gfx.flash(STEP_FLASH[heroId] ?? 0xffffff, 0.55);
        fovKick = 13;
        break;
      case 'ultReady':
        if (mine) hud.ultReady();
        break;
      case 'meteorCall':
        if (mine) view.onUltCast();
        break;
      case 'meteorImpact':
      case 'burst': {
        // A Vaulting Rush comes down hard enough to feel, though far short of an Avalanche.
        const vault = ev.type === 'burst' && ev.ability === 'vaultingRush';
        const heavy = ev.type === 'meteorImpact' || ev.ability === 'avalanche' || ev.ability === 'ossuaryGiant' || vault;
        if (ev.type === 'burst' && mine) view.cast(slotOf.get(ev.ability) ?? 'q');
        if (!heavy) break;
        lastBlast.set(ev.pos.x, ev.pos.y, ev.pos.z);
        const d = Math.hypot(ev.pos.x - hero.pos.x, ev.pos.y - hero.pos.y, ev.pos.z - hero.pos.z);
        const near = Math.max(0, 1 - d / (ev.type === 'meteorImpact' ? 60 : 30));
        const weight = ev.type === 'meteorImpact' ? 1 : vault ? 0.34 : 0.6;
        shake((0.25 + near * 0.75) * weight * (near > 0 ? 1 : 0));
        if (ev.type === 'meteorImpact') gfx.flash(0xffb45e, 0.2 + near * 0.5);
        break;
      }
      case 'land':
        if (!mine) break;
        view.onLand(ev.speed);
        landDip.v -= Math.min(2.6, ev.speed * 0.19);
        break;
      case 'cast':
      case 'melee':
      case 'channelStart':
        if (!mine) break;
        view.cast(ev.type === 'melee' ? 'primary' : (slotOf.get(ev.ability) ?? 'q'));
        if (ev.type === 'cast' && slotOf.get(ev.ability) === 'f') fovKick = 9;
        break;
      case 'strikeCall':
        // Each small meteor of the Ember Rain is called by the rain, not by a move of the hand.
        if (mine && ev.kind !== 'ember') view.cast(slotOf.get(ev.kind) ?? 'q');
        // Going up on a Starfall Ride, the world goes white with fire and the view goes with her.
        if (mine && ev.kind === 'starfallRide') {
          gfx.flash(0xffa256, 0.9);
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
          gfx.flash(0xffb45e, 0.2 + near * 0.4);
        }
        break;
      case 'zone':
      case 'barrier':
        // A patch of burning ground is the work of a bolt already thrown, not a new move of the hand.
        if (ev.owner === hero.id && ev.kind !== 'towerShield' && ev.kind !== 'cinderPatch') view.cast(slotOf.get(ev.kind) ?? 'q');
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
  const advance = (rawDt: number): void => {
    const dt = Math.min(0.1, rawDt);
    time += dt;

    if (running) {
      acc += dt;
      let steps = 0;
      while (acc >= DT && steps < 8 && running) {
        tick();
        acc -= DT;
        steps++;
      }
      if (acc >= DT) acc = 0; // Too far behind to catch up; carry on from here.
    }
    const alpha = acc / DT;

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
    const moving = running && hero.grounded && hero.alive ? Math.min(1, groundSpeed / HERO_DATA[heroId].moveSpeed) : 0;
    bobAmount += (moving - bobAmount) * Math.min(1, dt * 8);
    bobPhase += dt * (4.2 + groundSpeed * 1.05) * (moving > 0.05 ? 1 : 0);
    const bob = -Math.abs(Math.sin(bobPhase)) * 0.016 * bobAmount;

    trauma = Math.max(0, trauma - dt * 1.5);
    const rattle = trauma * trauma;
    const shakePitch = rattle * 0.02 * Math.sin(time * 71.3 + 1.7);
    const shakeYaw = rattle * 0.02 * Math.sin(time * 59.1);
    const shakeRoll = rattle * 0.03 * Math.sin(time * 47.7 + 4.1);
    const kick = recoil.step(dt) * 0.011;

    // A fallen hero's view sinks to the ground and tips over, and rights itself when they return.
    slump += ((hero.alive ? 0 : 1) - slump) * Math.min(1, dt * (hero.alive ? 30 : 5));
    const eyeHeight = BODY.eyeHeight * (1 - slump * 0.74);

    gfx.camera.position.set(px, feetY + eyeHeight + stepOffset + landDip.step(dt) * 0.11 + bob, pz);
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
    gfx.camera.rotation.set(input.pitch + kick + shakePitch, input.yaw + shakeYaw, shakeRoll + slump * 0.42);
    gfx.camera.updateMatrixWorld();

    fovKick *= Math.exp(-dt * 7);
    const focusTarget = heroState.charging ? heroState.charge : heroState.targeting ? 0.35 : 0;
    focus += (focusTarget - focus) * Math.min(1, dt * (focusTarget > focus ? 6 : 14));
    gfx.fovOffset = fovKick - focus * 7 + lens + riding * 11;

    // ---- hands and weapon
    const frameScale = running && dt > 0 ? 1 / (dt * 60) : 0;
    viewState.speed = running ? groundSpeed : 0;
    viewState.grounded = hero.grounded;
    viewState.velY = running ? hero.vel.y : 0;
    viewState.lookDx = input.lookDeltaX * frameScale;
    viewState.lookDy = input.lookDeltaY * frameScale;
    viewState.charging = heroState.charging;
    viewState.charge = heroState.charge;
    viewState.targeting = heroState.targeting;
    viewState.ult = heroState.ult / 100;
    viewState.guard = heroState.stance === 'shield';
    input.lookDeltaX = input.lookDeltaY = 0;
    // No arms while the hero is down, or wears a beast's shape (the beasts' own paws are still to come).
    view.setShown(hero.alive && !ride, heroState.stance === 'cat' || heroState.stance === 'bear' ? heroState.stance : '');
    // An axe thrown to come back is out of the hand until it is caught, and a planted shield is off the arm.
    const axeAway = primaryForm === 'returningAxe' && sim.projectiles.some((p) => p.kind === 'returningAxe' && p.owner === hero.id);
    const shieldDown = altForm === 'plantedShield' && sim.barriers.some((b) => b.kind === 'plantedShield' && b.owner === hero.id);
    view.setCarried(!axeAway, !shieldDown, primaryForm === 'twinHatchets' ? HATCHET_SIZE : 1);
    view.update(dt, viewState, gfx.camera.quaternion);
    view.root.updateMatrixWorld(true);
    view.muzzle(gfx.camera, gfx.viewCamera, muzzle);

    // ---- everything that happened in the rules since the last frame
    for (const ev of pending) dispatch(ev);
    pending.length = 0;

    director.frame(sound, dt, running);
    // Two states the player is in, more than sees: walking as mist, and hidden in the shroud.
    if (hero.alive && heroState.stance === 'mist') gfx.flash(0x8fe0b4, 0.42);
    else if (hero.alive && heroState.stance === 'veiled') gfx.flash(0x9a6cff, 0.34);
    fx.setTarget(heroState.targeting ? heroState.targetPos : null, targetRadius);
    audio.setEar(gfx.camera.position.x, ride ? gfx.camera.position.y : feetY + BODY.eyeHeight, gfx.camera.position.z, input.yaw);

    const worldDt = running ? dt : 0;
    world.update(time);
    for (const body of bodies) body.update(dt);
    dummies?.update(sim, alpha, worldDt);
    actors.update(sim, alpha, worldDt, time);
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
    }
    hudFrame.charging = heroState.charging;
    hudFrame.charge = heroState.charge;
    hudFrame.targeting = heroState.targeting;
    hudFrame.ult = heroState.ult;
    hudFrame.stance = heroState.stance;
    hudFrame.gauge = heroState.gauge;
    hudFrame.timed = onAClock && heroState.gauge > 0;
    hud.update(worldDt, hudFrame);
    if (session.mode === 'skirmish') {
      const team = session.me.team;
      hud.setScore(session.score[team]!, session.score[1 - team]!, Math.max(0, session.ticksLeft / TICK_RATE));
      if (!hero.alive && hero.respawnTick >= 0) hud.setFallen(Math.max(0, (hero.respawnTick - sim.tick) / TICK_RATE));
    }

    const eye = { x: gfx.camera.position.x, y: gfx.camera.position.y, z: gfx.camera.position.z };
    for (const { unit, tag, seat } of tagged) {
      tag.frozen = sim.isFrozen(unit);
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
        // Friends are always marked. A foe is marked only while in plain sight.
        tag.show = tag.side === 'friend' || (!sim.isStealthed(unit) && sim.collision.lineOfSight(eye, { x: tag.pos.x, y: tag.pos.y - 0.8, z: tag.pos.z }));
      } else {
        if (unit.hp >= unit.maxHp && !tag.frozen) continue;
        dummies?.headPosition(unit.id, alpha, tag.pos);
        tag.show = sim.collision.lineOfSight(eye, { x: tag.pos.x, y: tag.pos.y - 0.5, z: tag.pos.z });
      }
    }
    hud.updateWorld(worldDt, gfx.camera, canvas.clientWidth, canvas.clientHeight, tagged);

    if (drawing) gfx.render(dt);
    else gfx.fade(dt);

    // ---- frame rate, and stepping the picture quality down if it is struggling
    fpsFrames++;
    fpsTime += rawDt;
    if (fpsTime >= 0.5) {
      const fps = fpsFrames / fpsTime;
      hud.setFps(settings.showFps ? fps : null);
      if (running && settings.autoQuality && settings.quality !== 'low' && !document.hidden) {
        if (grace > 0) grace -= fpsTime;
        else {
          slowTime = fps < 42 ? slowTime + fpsTime : Math.max(0, slowTime - fpsTime * 0.5);
          if (slowTime >= 3) {
            settings.quality = settings.quality === 'high' ? 'medium' : 'low';
            applyQuality(settings.quality);
            saveSettings(settings);
            hud.showQuality(settings.quality);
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

  const frame = (now: number): void => {
    requestAnimationFrame(frame);
    advance((now - last) / 1000);
    last = now;
  };

  begin(chosen());
  fx.prewarm();
  kit.prewarm();

  hud.setReady();
  hud.setMenu(true);
  showAction();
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
      get actors() { return actors; },
      gfx, input, hud, fx, kit, audio, settings, builds, THREE, view, world, props, hold: HOLD, rest: { pos: REST_POS, rot: REST_ROT }, rests: RESTS, paws: PAW_SEATS,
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
        const { build, ...choice } = config;
        Object.assign(settings, choice);
        // A build asked for here becomes the player's own choice, so that Play carries on with it. In a match
        // the forms must be earned, or the page opened with ?unlock=all.
        for (const slot of ABILITY_SLOTS) if (build?.[slot] !== undefined) builds.choose(config.hero, slot, formsOf(config.hero, slot)[build[slot]] ?? '');
        begin(config);
        await Promise.all([actors.ready, armsReady, props.ready, dummies?.ready]);
      },
      play,
      pause() { setRunning(false); },
      cmd(c: Partial<InputCmd>) { debugCmd = c; },
      place(x: number, y: number, z: number, yaw = 0, pitch = 0) {
        hero.pos = { x, y, z }; hero.prevPos = { x, y, z }; hero.vel = { x: 0, y: 0, z: 0 };
        debugCmd = { ...debugCmd, yaw, pitch }; input.setView(yaw, pitch);
        stepOffset = 0;
      },
      quality(q: Quality) { settings.quality = q; applyQuality(q); },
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
