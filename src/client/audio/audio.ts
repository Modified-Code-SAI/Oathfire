// Sound. Two kinds of raw material are mixed here.
//
// Magic is made on the spot. Each spell is built from a few layers that say what it is made
// of. Fire is a puff of rushing air, a low thump and a tail of crackling sparks. Frost is a
// blast of cold wind, ice cracking and glass chiming. The meteor is a roar that grows as it
// falls, then a blast with rumble and falling debris.
//
// Things with weight are recorded. Boots on stone, timber and grass, blows on flesh, plate and
// wood, things breaking, cloth and armour moving: nothing made up sounds as real as the real
// thing, so those come from free recordings (see `bank.ts`). The two are layered freely, and
// most sounds are written down as lists of layers in `recipes.ts`.
//
// A shared echo puts every sound in the same stone yard.

import type { V3 } from '../../sim/vec';
import { type SetName, bank } from './bank';
import type { Ground } from './ground';
import { type Gear, type SoundName, RECIPES } from './recipes';
import { type CallLine, type CryKind, type LineKind, VoiceBank, lineText } from './voices';
import { ANNOUNCER_IDS, ANNOUNCER_LINES, type AnnouncerLine, announcerPath } from './announcer';
import { fetchBytes } from '../again';
import { type LoopName, type Room, type Spot, PLACES } from './ambience';
import type { Body, HeroId } from '../../sim/data';
import type { Solid } from '../view/shoulderView';
import { decode } from './decode';
import { AudioOcclusion } from './occlusion';
import { type AntiFatigueImpact, MIX_BUS, type MixBusName, MixBusGraph, antiFatigueImpact } from './mixBus';
import { type DopplerCue, type WhizbyHandle, playWhizby } from './doppler';

/** What a foot can come down on. */
export type Surface = Ground;

/**
 * What a noisy layer is cut from. White is bright hiss, for cracks, cold air and ice. Pink is
 * rushing air with as much weight low as high, for flame. Brown is deep rumble. Crackle is
 * scattered snaps and pops.
 */
export type Source = 'white' | 'pink' | 'brown' | 'crackle';

/** A value over the life of a layer: one number, or [share of its length, value] points starting at share 0. */
export type Curve = number | [number, number][];

interface Shape {
  /** Seconds to reach full level. */
  attack?: number;
  /** Seconds held at full level. */
  hold?: number;
  /** Seconds to die away. */
  release: number;
  gain: number;
  /** Seconds to wait before starting. */
  delay?: number;
  /** Rise slowly and then cut off, like a sound played backwards. */
  swell?: boolean;
  /** How hard to push the layer into soft distortion, for weight and grit. 1 is gentle, 3 is fierce. */
  drive?: number;
}

export interface NoiseLayer extends Shape {
  source?: Source;
  filter: BiquadFilterType;
  freq: Curve;
  q?: number;
  /** Playback speed of the source. Slower makes crackles heavier. */
  rate?: number;
}

export interface ToneLayer extends Shape {
  wave?: OscillatorType;
  freq: Curve;
  /** Low-pass cut-off, for softening a harsh wave. */
  soften?: number;
}

/** One take of a recording, played once. */
export interface SampleLayer {
  set: SetName;
  gain?: number;
  /** Playback speed. Below 1 is lower and heavier, above 1 is higher and lighter. */
  rate?: number;
  /** How far the speed may wander each time, as a share. Leave out for a little. */
  vary?: number;
  /** Seconds to wait before starting. */
  delay?: number;
  /** Seconds to fade in over, for a soft start. */
  attack?: number;
  /** Seconds after which to fade the take out, for using only the front of a long one. */
  length?: number;
  /** Cut everything above, or below, this pitch. */
  lowpass?: number;
  highpass?: number;
  /** Always this take rather than the next in turn. */
  pick?: number;
  /** Play only this share of the time, from 0 to 1. */
  chance?: number;
  /**
   * Play the take backwards, so that it swells and stops dead this many seconds from now. A bang
   * played this way is the air rushing in ahead of a blow. `length` is then how much of the swell to use.
   */
  until?: number;
}

/** How one footstep or landing should sound. */
export interface Tread {
  ground: Surface;
  /** 0 for a creep to 1 for a full run. */
  speed: number;
  /** Where the feet are. Leave out for the player's own. */
  at?: V3 | null;
  /** What the walker wears, which is heard moving with every step. */
  gear?: Gear;
  /** 1 for an ordinary hero. More is heavier, lower and louder; less is lighter. */
  weight?: number;
  /** Loudness, for making an ally softer than an enemy or a sneak nearly silent. */
  gain?: number;
  /** Whose footsteps these are, for threat-priority bus routing and enemy presence lift. */
  side?: Side;
  /** Optional unit ID for per-unit occlusion caching. */
  key?: number;
}

/** What a hit landed on, which decides how it sounds from where it happened. */
export type Struck = 'flesh' | 'plate' | 'straw' | 'bone' | 'wood' | 'ward';

/** One sound's way out of the engine, kept so that it can be taken apart when the sound is over. */
interface Voice {
  /** What was wired in for it, apart from its layers, which take themselves apart. */
  nodes: AudioNode[];
  /** How many of its layers have yet to finish. */
  left: number;
  /** When it starts and when the last of its layers is due to end, on the sound clock. */
  from: number;
  until: number;
  /** What it plays, so that it can be cut short. */
  sources: AudioScheduledSourceNode[];
  /**
   * For a sound of the fight around the player (see `FOCUS`): its kind, how loud it arrives, and its first node, so
   * that a louder one of its kind can take its place.
   */
  kind?: string;
  heard?: number;
  input?: GainNode;
}

interface ChargeLoop {
  /** Its way out, held open for as long as the charge is. */
  way: Voice;
  sources: AudioScheduledSourceNode[];
  roarFilter: BiquadFilterNode;
  roar: GainNode;
  flutter: GainNode;
  hum: OscillatorNode;
  fifth: OscillatorNode;
  humGain: GainNode;
  sparks: GainNode;
  shimmer: GainNode;
  out: GainNode;
}

const SILENT = 0.001;

/** Cries: how many other heroes may cry out at once, and how far each take's pitch may stray, as a share. */
const CRY = { others: 3, wobble: 0.04 } as const;

/**
 * The steps of a rising scale. A run of hits, or a count of enemies caught by one blow, is played
 * up these one note at a time, so that doing well is something the player hears climbing.
 */
export const CLIMB = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2] as const;

/** Seconds into the recorded fireball at which its rush is loudest. */
const FIREBALL_PEAK = 0.58;

/** A curve moved up or down in pitch. */
const bent = (curve: Curve, by: number): Curve => (typeof curve === 'number' ? curve * by : curve.map(([share, value]) => [share, value * by]));

/** With more recordings than this sounding at once, small sounds such as distant footsteps are left out. */
const CROWD = 22;

/**
 * Whether the player can expect to hear the game.
 * `idle` before the first Play, `on` when sound is flowing, `blocked` when the browser is
 * holding it back until a click or key press, `stuck` when the sound chain keeps failing,
 * and `none` when the browser cannot make sound at all.
 */
export type SoundState = 'idle' | 'on' | 'blocked' | 'stuck' | 'none';

/** How many times the game rebuilds a broken sound chain before it gives up and says so. */
const MAX_REPAIRS = 2;

/**
 * A browser makes sound a few thousandths of a second at a time and has to finish each piece
 * before it is due. Every sound wired in adds to the sums, and when a piece is late the player
 * hears nothing at all until the browser catches up. So the game keeps count of what is sounding
 * and, in a crowd, leaves out what would be heard least.
 *
 * Up to `BUSY` sounds at once, everything plays. From there a bar rises: a sound from the world
 * around the player is left out if it would arrive fainter than the bar, which reaches `FAINT` at
 * `FULL` sounds and keeps rising. The player's own sounds and the greatest blows are never weighed,
 * and nothing at all is added past `MOST`, which a real fight does not come near.
 */
export const BUSY = 24, FULL = 48, MOST = 96;

/**
 * A sound behind the map: the highest pitch that comes round a wall to the ear, in hertz, and how loud it still
 * is, against the open. Sounds within `near` metres are never walled off, and the lines to a sound are tested
 * from the ear to `lifts` metres above where it is made (a step or a blow at the feet is still heard over a kerb).
 */
export const WALLED = { cutoff: 1100, gain: 0.5, near: 1.5, lifts: [0.5, 1.6] } as const;
/**
 * A sound behind the head: the ears face forward, so what comes from behind loses its top and a little of its
 * loudness. Left and right say nothing of in front or behind; this does. The highest pitch let through from right
 * behind, in hertz, and how loud it is against the same sound in front.
 */
export const REAR = { cutoff: 5200, gain: 0.85 } as const;
/**
 * Height. The ear tells above from below mostly by how the outer ear colours a sound: one from overhead keeps more of
 * its sharpness around `band` hertz (the band heard as "above"), one from well below less of it. So a sound from
 * someone higher up, on a roof, a gallery or a wall top, is lifted there by up to `lift` dB, all of it from `steep`
 * (the sine of the angle up) and over, and one from well below, in the street under a roof's edge, is dipped by up to
 * `dip` dB. Only a source `above` metres over the ear counts as above and `below` metres under it as below, so the
 * feet and middles of those on the same ground as the player, a little lower than the ear, are left alone.
 */
export const HEIGHT = { band: 8000, q: 1.1, lift: 6, dip: -4, steep: 0.7, above: 1, below: 2.2 } as const;
/**
 * Dazed. A stun is a blow to the head: while it holds, the world is heard as if through it, dull and further off, with
 * a thin ring in the ears that dies away. `cutoff` is where the world's top is cut, in hertz, and `gain` how loud it is
 * meanwhile; `into` and `out` are the seconds it takes to go dull, and to come back once the stun wears off. The ring
 * is two close pitches that beat slowly against each other. The voices and the announcer stay clear: they are what a
 * player who cannot act still needs to hear.
 */
export const DAZE = { cutoff: 650, gain: 0.75, into: 0.03, out: 0.4, ring: { freq: [3520, 3526], gain: 0.022, hold: 0.25, release: 1.5 } } as const;

/**
 * Threat-priority mix parameters (Overwatch-style readability):
 * enemy footsteps/flanks receive a +3 to +5 dB presence/loudness lift over allies, while enemy ultimates
 * duck non-essential ally and ambient layers by -5 dB for 1.2 s with a smooth release.
 */
export const THREAT = {
  /** High-shelf presence boost (dB) on enemy footsteps and flanking cues (+4 dB). */
  enemyPresenceDb: 4,
  /** Shelf frequency (Hz) for enemy footstep/flank clarity. */
  enemyPresenceFreq: 2400,
  /** Linear gain lift on enemy footsteps (+3 dB) above baseline step level. */
  enemyFootstepLift: 10 ** (3 / 20),
  /** Ducking depth (dB) applied to ally & ambient buses when an enemy ultimate triggers (-5 dB). */
  ultDuckDb: -5,
  /** Hold duration (seconds) for enemy ultimate ally/ambient ducking. */
  ultDuckHold: 1.2,
  /** Release time (seconds) for ally/ambient buses to return smoothly to unity gain. */
  ultDuckRelease: 0.45,
} as const;

/**
 * Slow-motion / POTG audio filter parameters, cleanly decoupled from stun `DAZE`.
 */
export const SLOW_MO = {
  /** Open world low-pass cutoff (Hz) when slow-mo is inactive (`amount = 0`). */
  openCutoff: 20000,
  /** Focused dramatic low-pass cutoff (Hz) at full slow-mo (`amount = 1`). */
  closedCutoff: 2200,
  /** Subtle warm gain trim at full slow-mo. */
  gain: 0.88,
  /** Smoothing time constant (seconds). */
  ease: 0.06,
} as const;

/** Procedural zero-asset UI & HUD tactile foley cues. */
export type UiSoundKind =
  | 'hover'
  | 'click'
  | 'tab'
  | 'hero-select'
  | 'equip'
  | 'queue'
  | 'ability-ready'
  | 'cooldown-denied'
  | 'unlock';

export const UI_SOUND_KINDS: readonly UiSoundKind[] = [
  'hover',
  'click',
  'tab',
  'hero-select',
  'equip',
  'queue',
  'ability-ready',
  'cooldown-denied',
  'unlock',
] as const;

/** Elemental Oath Detonation synergy audio archetypes. */
export type DetonationKind = 'solarOverload' | 'shatterWard' | 'soulRend' | 'cinderBloom';

export const DETONATION_KINDS: readonly DetonationKind[] = [
  'solarOverload',
  'shatterWard',
  'soulRend',
  'cinderBloom',
] as const;

/** Priority boss telegraph and encounter phase cue kinds routed through `threatBoss`. */
export type BossCueKind = 'roar' | 'cleave' | 'slam' | 'beam' | 'cataclysm' | 'phaseShift' | 'shrineSurge';

export const BOSS_CUE_KINDS: readonly BossCueKind[] = [
  'roar',
  'cleave',
  'slam',
  'beam',
  'cataclysm',
  'phaseShift',
  'shrineSurge',
] as const;

const BOSS_CUE_DUCK: Record<BossCueKind, number> = {
  roar: 1.0,
  cleave: MIX_BUS.threatDuckDefaultDuration,
  slam: 0.9,
  beam: 1.0,
  cataclysm: 1.4,
  phaseShift: 1.2,
  shrineSurge: 0.9,
};
/**
 * A room indoors: close walls throw a sound straight back, many times and quickly, so its echo is short, thick and
 * near, where the open air's is long and thin with a gap before the first wall answers. It is built in each place
 * with that place's darkness. Walls and a roof give back far more of a sound than a street open to the sky does:
 * the browser evens every echo out to the same strength for its length, which leaves a place's open-air echo some
 * 25 dB under the sound itself, so the room's `wet` is well above one to bring its echo to about 8 dB under a blow
 * struck in it. `open` is the share of the place's own open-air echo still heard inside (through the doors), and
 * `low` the lowest pitch the room throws back, in hertz: a room gives back more of a thump than the open air does.
 */
export const INSIDE = {
  room: { length: 0.85, decay: 7.5, early: [[0.006, 0.8], [0.011, -0.65], [0.017, 0.55], [0.024, -0.45], [0.032, 0.35], [0.043, -0.25], [0.057, 0.15]], wet: 3.5, dark: 0 } as Room,
  open: 0.35,
  low: 150,
} as const;
/**
 * The player's own blows and spells, heard wide. Every recording in the bank is mono, so a sound of the player's own,
 * which has no place to be panned to, sat as one point in the middle of the head while the fight around it was spread
 * all round: own sounds measured 30 dB less wide than the world's. A game's own weapons are heard wide, so here each
 * bright layer of such a sound is set to one side, the next to the other, by up to `spread` (a panner's -1 to 1), each
 * a little less than the last by a varying share (`jitter`), and which side comes first changes from sound to sound. The layers that carry the
 * weight stay in the middle, where the punch is: the recordings in `weight`, which are mostly below 300 Hz, and any
 * layer filtered below `low` Hz. Different layers on either side add up as they did when a speaker plays both in one.
 * `kinds` are the sounds that are the hero's own doing; the menu's clicks, the hit confirm and the news stay centred.
 */
export const WIDE = {
  spread: 0.6,
  jitter: 0.35,
  low: 1500,
  weight: ['boom', 'quake', 'fire', 'hit_wood', 'hollow_wood', 'hit_stone', 'thump', 'thunder', 'hit_heavy', 'fireball', 'hit_plate', 'blast_big', 'body_fall'] as readonly string[],
  kinds: [
    'shot', 'blow', 'cast', 'melee', 'burst', 'channel', 'channelEnd', 'channelDry', 'ray', 'arc', 'pulse', 'drink', 'strikeCall', 'strikeLand',
    'strikeMiss', 'weight', 'barrier', 'barrierEnd', 'barrierHit', 'barrierBreak', 'summon', 'summonEnd', 'stanceEnd', 'teleport', 'catch', 'return',
    'zone', 'reach', 'frozen', 'break',
  ] as readonly string[],
} as const;
const FAINT = 0.5;
/** The sound clock is behind when it covers less than this share of each second. */
const BEHIND = 0.85;

/**
 * How hard pressed the browser is after another second, given the share of that second its sound
 * clock covered. Falling behind tightens every limit at once; keeping up loosens them slowly, so
 * that the game does not swing straight back into what it could not manage.
 */
export const keeping = (strain: number, pace: number): number => (pace < BEHIND ? Math.min(3, strain + 1) : Math.max(0, strain - 0.2));
/** How long a finished sound is given to report that it has ended before it is taken apart regardless. */
const OVERDUE = 0.4;

/**
 * Whether a sound should be left out because too much is sounding already. `sounding` is how many
 * sounds are wired in, `heard` how loud this one would arrive (1 is a full sound at the player's
 * ear), and `strain` how hard pressed the browser is, which lowers every limit. `own` is for the
 * player's own sounds and the greatest blows.
 */
export const crowded = (sounding: number, heard: number, own = false, strain = 0): boolean => {
  const ease = 1 + Math.max(0, strain);
  if (sounding >= MOST / ease) return true;
  if (own) return false;
  const busy = BUSY / ease, full = FULL / ease;
  return sounding > busy && heard < (FAINT * (sounding - busy)) / (full - busy);
};

/** A loop kept sounding by `surround`. */
interface Kept {
  loop: LoopName;
  src: AudioBufferSourceNode;
  dull: BiquadFilterNode;
  out: GainNode;
  pan: StereoPannerNode;
  /** How shut away it was found to be, and when it was last looked at. */
  shut: number;
  looked: number;
  /** When it was last moved to where it is heard from. */
  placed: number;
  wanted: boolean;
  fresh: boolean;
}

/**
 * Kept loops: seconds to fade in and out, to follow the player as they move, between moves, and between looks for
 * walls in the way.
 */
const KEEP = { rise: 1.5, fall: 1.5, ease: 0.12, every: 0.05, look: 0.35 } as const;

/**
 * Clear fights. Around the player a five-a-side fight starts a dozen sounds a second, and heard all at once and all at
 * full they run together into one roar in which nothing the player does stands out. So the sounds of the fight around
 * them (anyone else's shots, blows, steps and spells) are kept in their place, three ways. None of this touches the
 * player's own sounds, anything aimed at them (which is heard as their own), voices, or the greatest blows.
 *  - `limits`: at most so many of one kind at once (`kindOf`). A new one louder than the faintest of its kind takes its
 *    place, and that one fades out; a fainter one is left out.
 *  - `room`: with more than this many of them sounding, each new one comes in softer, so that a crowd of them adds up to
 *    about as loud as `room` would, not to a wall.
 *  - `duck`: each hit of the player's own that lands pushes the rest of the fight down by `hit` (a defeat by `defeat`),
 *    and each blow that lands on them by up to `hurt`, for `hold` seconds; it comes back over `back`.
 */
export const FOCUS = {
  limits: { blow: 4, feet: 6, shot: 4, other: 5 } as Readonly<Record<string, number>> & { readonly other: number },
  room: 10,
  duck: { hit: 0.42, defeat: 0.55, hurt: 0.45, hold: 0.08, back: 0.35 },
} as const;

/**
 * The last stage every sound passes through. A browser's compressor raises everything it squeezes back up by itself
 * (by an amount the Web Audio standard fixes), so the old pair, squeezing hard from -14 dB, lifted quiet sounds by
 * 7 dB and pressed everything louder than a single blow onto one level: a busy fight and a big blow came out equally
 * loud, a wall of sound. This pair squeezes gently from further down and only caps what would clip:
 *  - `glue` holds the mix together with a soft, wide squeeze, so a quiet step still carries a little (about +3 dB) but
 *    a loud moment stays louder than an ordinary one by several dB instead of by none.
 *  - `ceiling` stops sharply at full scale, only for pile-ups that would otherwise crackle.
 *  - `trim` takes back the lift the glue gives, leaving room above the loudest moments.
 * Each is [threshold dB, knee dB, ratio, attack s, release s]; `trim` is in dB.
 */
export const MASTER = {
  glue: [-24, 18, 2.5, 0.006, 0.22],
  ceiling: [0, 0, 20, 0.001, 0.1],
  trim: -1,
} as const;

const compressor = (ctx: BaseAudioContext, [threshold, knee, ratio, attack, release]: readonly [number, number, number, number, number]): DynamicsCompressorNode => {
  const node = ctx.createDynamicsCompressor();
  node.threshold.value = threshold;
  node.knee.value = knee;
  node.ratio.value = ratio;
  node.attack.value = attack;
  node.release.value = release;
  return node;
};

/** Which kind a sound in the book is, for `FOCUS.limits`: blows landing, feet, shots loosed, or what its name starts with. */
export const kindOf = (name: string): string => {
  const dot = name.indexOf('.');
  const head = dot < 0 ? name : name.slice(0, dot);
  if (head === 'struck' || head === 'flesh' || head === 'impact' || head === 'ground' || head === 'skewer' || head === 'bounce') return 'blow';
  if (head === 'step' || head === 'gear' || head === 'land' || head === 'jump') return 'feet';
  if (head === 'fire') return 'shot';
  return head;
};

/**
 * How loud a new sound of the fight around the player comes in, as a share, when `crowd` of them are sounding already:
 * all of it while there is room, then less, so that the crowd's loudness grows no further.
 */
export const roomFor = (crowd: number): number => (crowd < FOCUS.room ? 1 : Math.sqrt(FOCUS.room / (crowd + 1)));

/** How far the rest of the game steps back while the announcer speaks: a little, so the fight goes on under it. */
const ANNOUNCE_HUSH = 0.3;

/** Whose side a speaker is on, as the player sees it: their own hero, a friend, or an enemy. */
export type Side = 'own' | 'ally' | 'enemy';

/** A line a hero was heard to say, with its words, for the subtitles (hud/subtitles.ts). */
export interface SaidLine {
  hero: HeroId;
  body: Body;
  kind: LineKind | CallLine;
  text: string;
  side: Side;
  /** Seconds from now until it starts, and how long it lasts. */
  delay: number;
  duration: number;
}

export class GameAudio {
  private ctx: BaseAudioContext | null = null;
  /** Strict 4-bus priority mixer (`uiTactical`, `threatBoss`, `worldSpatial`, `musicAmbience`). */
  private mixBus: MixBusGraph | null = null;
  /** Where every sound is mixed together (`mixBus.master`). */
  private master: GainNode | null = null;
  /** Deterministic counter & rolling combo tracker for `antiFatigueImpact`. */
  private impactSeq = 0;
  private comboCount = 0;
  private lastComboAt = -1;
  /** Active Doppler whiz-by handles so `drop()` cleanly tears them down. */
  private readonly activeWhizbys = new Set<WhizbyHandle>();
  /** Where every ordinary sound goes on its way there, so that the greatest blows can hush the rest for a moment. */
  private bed: GainNode | null = null;
  /** Where the sounds of the fight around the player go on their way to the bed, so the player's own hits can push them back (`FOCUS`). */
  private fight: GainNode | null = null;
  /** Threat-priority bus for enemy cues (footsteps/flanks/threats), never ducked by enemy ultimate ducking. */
  private enemyBus: GainNode | null = null;
  /** High-shelf presence filter (+4 dB) feeding `enemyBus` for crisp enemy footsteps & flanks. */
  private enemyPresence: BiquadFilterNode | null = null;
  /** Bus for ally fight cues, ducked -5 dB for 1.2 s when an enemy ultimate triggers. */
  private allyBus: GainNode | null = null;
  /** Bus for ambient surround loops, ducked -5 dB for 1.2 s when an enemy ultimate triggers. */
  private ambientBus: GainNode | null = null;
  /** How far the fight is pushed back, and until when. */
  private readonly ducked = { depth: 0, until: -1 };
  /** Active enemy-ultimate threat ducking window on ally/ambient buses. */
  private readonly threatDuck = { gain: 1, until: -1 };
  /**
   * Where the bed, the greatest blows and the echoes go on their way to the master: the world, everything but the
   * voices and the announcer. It goes on through `clear`, or, while the player is stunned, through `dull` (`DAZE`).
   */
  private world: GainNode | null = null;
  private dazed: { clear: GainNode; dull: GainNode; on: boolean } | null = null;
  /** POTG / slow-motion world filter, cleanly decoupled from stun `DAZE`. */
  private slowFilter: BiquadFilterNode | null = null;
  private slowGain: GainNode | null = null;
  private slowMoAmount = 0;
  /** Rate-limit map for procedural UI foley cues (audio-clock seconds). */
  private readonly lastUiSound = new Map<UiSoundKind, number>();
  /** Rate-limit & streak state for warm ascending heal swells. */
  private lastHealSwell = -1;
  private healStreak = 0;
  /** Budgeted per-unit raycast wall occlusion calculator. */
  readonly occlusion = new AudioOcclusion();
  /** The volume knob, last in line. */
  private level: GainNode | null = null;
  /** Where the heroes' voices go on their way to the mix, with a knob of their own. */
  private speech: GainNode | null = null;
  private voicesLevel = 1;
  /** The match announcer's own way out (announcer.ts), with its own volume, and its recordings once fetched. */
  private announcerBus: GainNode | null = null;
  private announcerLevel = 1;
  private readonly announcerLines = new Map<AnnouncerLine, AudioBuffer>();
  private announcerFor: BaseAudioContext | null = null;
  /** The heroes' recorded lines. */
  readonly voices = new VoiceBank();
  /** Until when each speaker is still talking, so nobody says two lines over each other. */
  private readonly talking = new Map<number, number>();
  /** Each speaker's cry while it lasts, so a line can cut it short and no one cries twice at once. */
  private readonly crying = new Map<number, { until: number; out: GainNode; src: AudioBufferSourceNode }>();
  /** Where every sound's echo is sent: it goes on to the open air's echo and a room's, in the shares `indoors` sets. */
  private echo: GainNode | null = null;
  private outer: { share: GainNode; ring: ConvolverNode | null } | null = null;
  private inner: { share: GainNode; ring: ConvolverNode | null; level: GainNode } | null = null;
  private within = 0;
  /** Where the echo comes back through, so another place's echo can be put in its stead. */
  private echoBack: { thin: BiquadFilterNode; back: GainNode } | null = null;
  /** The place whose echo is in, so it is built only once. */
  private roomOf: Room | null = null;
  /** The loops kept sounding (see `surround`), by name. */
  private readonly kept = new Map<string, Kept>();
  /** The loops' recordings, fetched when first wanted: the buffer, or the fetch under way, or null if it failed. */
  private readonly loopsFor = new Map<LoopName, AudioBuffer | Promise<void> | null>();
  private loopsCtx: BaseAudioContext | null = null;
  private buffers: Record<Source, AudioBuffer> | null = null;
  private grit: Float32Array<ArrayBuffer> | null = null;
  private volume = 0.7;
  /** True when rendering to memory instead of the speakers. */
  private offline = false;
  /** Added to the clock while a preview script places sounds in time. */
  private offset = 0;
  private readonly ear = { x: 0, y: 0, z: 0, rightX: 1, rightZ: 0 };
  private charge: ChargeLoop | null = null;
  private lastHit = -1;
  /** When the last defeat was told and how many have been told in that one moment. */
  private lastKill = -1;
  private kills = 0;
  private stepSide = 1;
  /** The player's own sounds heard wide (`WIDE`), and the side the next bright layer of each goes to. */
  private readonly widths = new WeakMap<AudioNode, { side: number }>();
  /**
   * Walks round 0 to 1 by the golden share, for how far each wide layer goes and which side a sound starts on: as even
   * as chance and never in a rut, and it leaves the random takes and pitches as they were.
   */
  private turn = 0;
  /** When each named sound last played, so a volley is one sound and not twelve. */
  private readonly lastPlayed = new Map<string, number>();
  /** When each recording now playing will end, to know how much is sounding at once. */
  private ends: number[] = [];
  /** Every sound wired in, so that each can be taken apart when it is over and the game knows how much it is asking for. */
  private readonly open = new Set<Voice>();
  private readonly ways = new WeakMap<AudioNode, Voice>();
  /** How hard pressed the browser is to make sound in time: 0 when it keeps up, rising while it falls behind. */
  private strain = 0;
  /** How many times the sound has fallen behind since it started, for bug reports. */
  private slips = 0;
  private lastWall = 0;
  /** What the player last stood on, for sounds that are not told. */
  private lastGround: Surface = 'grass';
  /** Counts every named sound and recording played, when a test asks for it. */
  log: Map<string, number> | null = null;
  /** Told each line a hero is heard to say, as it is started. */
  onSaid: ((line: SaidLine) => void) | null = null;
  /** Set to play the made-up sounds only, as the game did before it had recordings. */
  synthOnly = false;

  /**
   * Says whether nothing on the map stands on the straight line between two points. Given by whoever knows the
   * map; without it, every sound is heard as if in the open. Preserved as fallback when `solid` is not wired.
   */
  clear: ((from: V3, to: V3) => boolean) | null = null;

  /**
   * Provides the map's `Solid` raycaster (`sim.collision`) for budgeted, cached wall occlusion (`AudioOcclusion`).
   * When set and returning a non-null `Solid`, supersedes `clear` with smooth 16 kHz -> 1.4 kHz cutoff mapping
   * and semi-penetrative enemy ultimate handling.
   */
  solid: (() => Solid | null) | null = null;

  /** Told when a great blow hushes everything else for a moment, so the music can dip with it. */
  onHush: ((depth: number, hold: number, back: number) => void) | null = null;

  /** Told whenever the answer to "can the player hear the game?" changes. */
  onState: ((state: SoundState) => void) | null = null;
  private told: SoundState = 'idle';
  /** True once the player has pressed Play, so sound is wanted from then on. */
  private wanted = false;
  private missing = false;
  /** Listens at the end of the chain, so the game can tell when its own sound has died. */
  private tap: AnalyserNode | null = null;
  private heard: Float32Array<ArrayBuffer> | null = null;
  private watch = 0;
  private lastClock = -1;
  private waiting = 0;
  private quiet = 0;
  private stalled = 0;
  private repairs = 0;

  /** Browsers only allow sound after a click or key press, so call this from one. */
  start(): void {
    this.wanted = true;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) {
        this.missing = true;
        this.tell();
        return;
      }
      try {
        const ctx = new Ctor({ latencyHint: 'interactive' });
        ctx.addEventListener('statechange', () => {
          if (ctx === this.ctx) this.tell();
        });
        this.attach(ctx);
        void bank.load(ctx);
      } catch (err) {
        console.warn('Oathfire could not start its sound.', err);
        this.drop();
        this.missing = true;
        this.tell();
        return;
      }
      this.waiting = 0;
      this.quiet = 0;
      this.stalled = 0;
      this.lastClock = -1;
      if (!this.watch) this.watch = window.setInterval(() => this.check(), 1000);
    }
    const ctx = this.ctx as AudioContext;
    if (ctx.state !== 'running') {
      // A browser may refuse this until the next click or key press. That is what `wake` is for.
      try {
        Promise.resolve(ctx.resume()).then(() => this.tell(), () => this.tell());
      } catch {
        // Nothing to do: the once-a-second check reports it if sound stays held back.
      }
    }
    this.tell();
  }

  /** Call on every click and key press: if the browser was holding sound back, this lets it go. */
  wake(): void {
    if (!this.wanted || this.missing) return;
    if (!this.ctx || this.ctx.state !== 'running') this.start();
  }

  get state(): SoundState {
    if (this.missing) return 'none';
    if (!this.wanted || !this.ctx) return 'idle';
    if (this.repairs > MAX_REPAIRS) return 'stuck';
    if (this.ctx.state === 'running') return 'on';
    // Starting up takes a moment, so nothing changes until sound has been held back for two checks.
    return this.waiting >= 2 ? 'blocked' : this.told;
  }

  /** A short description for bug reports, such as "running at 48000". */
  get detail(): string {
    if (!this.ctx) return this.missing ? 'not available' : 'not started';
    const rebuilt = Math.min(this.repairs, MAX_REPAIRS);
    const times = (n: number): string => `${n} time${n === 1 ? '' : 's'}`;
    return `${this.ctx.state} at ${this.ctx.sampleRate}${rebuilt ? `, rebuilt ${times(rebuilt)}` : ''}${this.slips ? `, fell behind ${times(this.slips)}` : ''}`;
  }

  private tell(): void {
    const state = this.state;
    if (state === this.told) return;
    this.told = state;
    this.onState?.(state);
  }

  /**
   * Once a second, makes sure sound is still flowing. The yard's wind never stops, so a
   * running chain is never perfectly silent. If it is, or it is putting out broken numbers,
   * or its clock has stopped, the whole chain is thrown away and built again. A clock that runs
   * but falls behind means the browser cannot make the sound in time, and the game asks for less.
   */
  private check(): void {
    const ctx = this.ctx;
    if (!ctx || this.offline) return;
    if (ctx.state !== 'running') {
      this.waiting++;
      this.tell();
      return;
    }
    this.waiting = 0;
    if (this.repairs > MAX_REPAIRS) return;
    let broken = false;
    if (this.tap && this.heard) {
      this.tap.getFloatTimeDomainData(this.heard);
      let loudest = 0;
      for (const v of this.heard) {
        if (!Number.isFinite(v)) broken = true;
        else if (Math.abs(v) > loudest) loudest = Math.abs(v);
      }
      this.quiet = loudest === 0 ? this.quiet + 1 : 0;
    }
    this.stalled = ctx.currentTime === this.lastClock ? this.stalled + 1 : 0;
    const wall = performance.now();
    if (this.lastWall > 0 && this.lastClock >= 0 && wall > this.lastWall && !(typeof document !== 'undefined' && document.hidden)) {
      const pace = (ctx.currentTime - this.lastClock) / ((wall - this.lastWall) / 1000);
      this.strain = keeping(this.strain, pace);
      if (pace < BEHIND) this.slips++;
    }
    this.lastWall = wall;
    this.lastClock = ctx.currentTime;
    this.sweep();
    if (broken || this.quiet >= 3 || this.stalled >= 3) {
      this.repairs++;
      console.warn(`Oathfire's sound stopped (${broken ? 'broken samples' : this.quiet >= 3 ? 'silence' : 'stalled clock'}).`);
      this.quiet = 0;
      this.stalled = 0;
      if (this.repairs <= MAX_REPAIRS) this.rebuild();
    }
    this.tell();
  }

  private drop(): void {
    const old = this.ctx as AudioContext | null;
    for (const h of this.activeWhizbys) h.stop();
    this.activeWhizbys.clear();
    this.mixBus?.dispose();
    this.mixBus = null;
    this.impactSeq = 0;
    this.comboCount = 0;
    this.lastComboAt = -1;
    this.ctx = null;
    this.master = null;
    this.world = null;
    this.dazed = null;
    this.slowFilter = null;
    this.slowGain = null;
    this.slowMoAmount = 0;
    this.bed = null;
    this.fight = null;
    this.enemyBus = null;
    this.enemyPresence = null;
    this.allyBus = null;
    this.ambientBus = null;
    this.ducked.until = -1;
    this.threatDuck.until = -1;
    this.threatDuck.gain = 1;
    this.lastUiSound.clear();
    this.lastHealSwell = -1;
    this.healStreak = 0;
    this.occlusion.reset();
    this.level = null;
    this.speech = null;
    this.announcerBus = null;
    this.talking.clear();
    this.crying.clear();
    this.echo = null;
    this.outer = null;
    this.inner = null;
    this.within = 0;
    this.echoBack = null;
    this.roomOf = null;
    this.kept.clear();
    this.buffers = null;
    this.tap = null;
    this.charge = null;
    this.lastHit = -1;
    this.lastKill = -1;
    this.lastPlayed.clear();
    this.ends = [];
    this.open.clear();
    this.strain = 0;
    this.lastWall = 0;
    try {
      if (old && old.state !== 'closed') Promise.resolve(old.close()).catch(() => {});
    } catch {
      // An old chain that will not close is simply left behind.
    }
  }

  /** Returns the active 4-bus MixBusGraph once attached, or null before audio starts. */
  getMixBus(): MixBusGraph | null {
    return this.mixBus;
  }

  /** Returns the active Web Audio context (for sharing with `Music.attachAudio`). */
  getContext(): BaseAudioContext | null {
    return this.ctx;
  }

  /** Returns the `musicAmbience` bus input node so dynamic music stems share sidechain ducking. */
  get musicBus(): GainNode | null {
    return this.mixBus?.musicAmbience ?? null;
  }

  private rebuild(): void {
    this.drop();
    this.start();
  }

  /**
   * Renders sounds to memory without playing them, so they can be measured and looked at.
   * The script places sounds in time with `at(seconds, play)`.
   */
  static async render(
    seconds: number,
    script: (audio: GameAudio, at: (time: number, play: () => void) => void) => void,
    sampleRate = 44100,
  ): Promise<AudioBuffer> {
    const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
    const audio = new GameAudio();
    audio.offline = true;
    audio.volume = 1;
    audio.attach(ctx);
    await bank.load(ctx);
    script(audio, (time, play) => {
      audio.offset = time;
      play();
      audio.offset = 0;
    });
    return ctx.startRendering();
  }

  private attach(ctx: BaseAudioContext): void {
    this.ctx = ctx;
    const glue = compressor(ctx, MASTER.glue);
    const ceiling = compressor(ctx, MASTER.ceiling);
    const trim = ctx.createGain();
    trim.gain.value = 10 ** (MASTER.trim / 20);
    this.level = ctx.createGain();
    this.level.gain.value = this.volume;
    // The tap sits in line, ahead of the volume knob, so it hears the game even at volume zero.
    this.tap = ctx.createAnalyser();
    this.tap.fftSize = 256;
    this.heard = new Float32Array(this.tap.fftSize);
    glue.connect(ceiling).connect(trim).connect(this.tap).connect(this.level).connect(ctx.destination);

    // Strict 4-bus priority architecture feeding the master glue/limiter chain.
    this.mixBus = new MixBusGraph(ctx, { destination: glue });
    this.master = this.mixBus.master;
    // The world goes straight on while the player has their wits; a stun sends it through a low cut instead.
    // A dedicated slow-mo filter follows `dazed` so POTG slow-mo is cleanly decoupled from `daze(on)`.
    this.world = ctx.createGain();
    const clear = ctx.createGain();
    clear.gain.value = 1;
    const muffle = ctx.createBiquadFilter();
    muffle.type = 'lowpass';
    muffle.frequency.value = DAZE.cutoff;
    const dull = ctx.createGain();
    dull.gain.value = 0;
    this.slowFilter = ctx.createBiquadFilter();
    this.slowFilter.type = 'lowpass';
    this.slowFilter.frequency.value = SLOW_MO.openCutoff;
    this.slowGain = ctx.createGain();
    this.slowGain.gain.value = 1;
    this.world.connect(clear).connect(this.slowFilter);
    this.world.connect(muffle).connect(dull).connect(this.slowFilter);
    this.slowFilter.connect(this.slowGain).connect(this.mixBus.worldSpatial);
    this.dazed = { clear, dull, on: false };
    this.bed = ctx.createGain();
    this.bed.connect(this.world);
    this.fight = ctx.createGain();
    this.fight.connect(this.bed);
    // Threat-priority split: enemy threats stay bright & unducked while ally & ambient layers duck under enemy ults.
    this.enemyBus = ctx.createGain();
    this.enemyBus.gain.value = 1;
    this.enemyBus.connect(this.fight);
    this.enemyPresence = ctx.createBiquadFilter();
    this.enemyPresence.type = 'highshelf';
    this.enemyPresence.frequency.value = THREAT.enemyPresenceFreq;
    this.enemyPresence.gain.value = THREAT.enemyPresenceDb;
    this.enemyPresence.connect(this.enemyBus);
    this.allyBus = ctx.createGain();
    this.allyBus.gain.value = 1;
    this.allyBus.connect(this.fight);
    this.ambientBus = ctx.createGain();
    this.ambientBus.gain.value = 1;
    this.ambientBus.connect(this.mixBus.musicAmbience);
    this.speech = ctx.createGain();
    this.speech.gain.value = this.voicesLevel;
    this.speech.connect(this.master);
    this.announcerBus = ctx.createGain();
    this.announcerBus.gain.value = this.announcerLevel;
    this.announcerBus.connect(this.master);

    this.buffers = { white: this.makeWhite(ctx), pink: this.makePink(ctx), brown: this.makeBrown(ctx), crackle: this.makeCrackle(ctx) };

    // Open air throws back little bass, and a boomy echo would smear every thump.
    const thin = ctx.createBiquadFilter();
    thin.type = 'highpass';
    thin.frequency.value = 260;
    const back = ctx.createGain();
    thin.connect(back).connect(this.world);
    this.echoBack = { thin, back };
    this.echo = ctx.createGain();
    this.outer = { share: ctx.createGain(), ring: null };
    this.outer.share.gain.value = 1;
    this.echo.connect(this.outer.share);
    // A room's echo keeps more of the low end than the open air's, and is silent until the player is indoors.
    const low = ctx.createBiquadFilter();
    low.type = 'highpass';
    low.frequency.value = INSIDE.low;
    low.connect(this.world);
    const level = ctx.createGain();
    level.gain.value = INSIDE.room.wet;
    level.connect(low);
    this.inner = { share: ctx.createGain(), ring: null, level };
    this.inner.share.gain.value = 0;
    this.echo.connect(this.inner.share);
    this.room(PLACES['proving-yard']!.room);

    // A soft-clipping curve shared by every layer that asks for grit.
    const grit = new Float32Array(1024);
    for (let i = 0; i < grit.length; i++) grit[i] = Math.tanh(((i / (grit.length - 1)) * 2 - 1) * 2) / Math.tanh(2);
    this.grit = grit;
  }

  setVolume(volume: number): void {
    this.volume = volume;
    if (this.level && this.ctx) this.level.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.03);
  }

  /** How loud the heroes' voices are, from 0 to 1, under the volume and effects knobs. */
  setVoices(level: number): void {
    this.voicesLevel = level;
    if (this.speech && this.ctx) this.speech.gain.setTargetAtTime(level, this.ctx.currentTime, 0.03);
  }

  /** How loud the match announcer is, from 0 (not heard at all) to 1, under the volume and effects knobs. */
  setAnnouncer(level: number): void {
    this.announcerLevel = level;
    if (this.announcerBus && this.ctx) this.announcerBus.gain.setTargetAtTime(level, this.ctx.currentTime, 0.03);
  }

  /** Starts fetching the announcer's lines, once for each sound system. Safe to call every frame. */
  wantAnnouncer(base = `${import.meta.env.BASE_URL}assets/`): void {
    const ctx = this.ctx;
    if (!ctx || this.announcerFor === ctx || typeof fetch !== 'function') return;
    this.announcerFor = ctx;
    this.announcerLines.clear();
    for (const line of ANNOUNCER_IDS) {
      void fetchBytes(base + announcerPath(line))
        .then((bytes) => decode(ctx, bytes))
        .then((buffer) => {
          if (this.announcerFor === ctx) this.announcerLines.set(line, buffer);
        })
        .catch(() => {});
    }
  }

  /**
   * The announcer says a line, over everything and from nowhere in the world, and the rest of the game steps
   * back a little while it does. Returns how many seconds it lasts; 0 with the announcer turned off, so the line
   * is let go; or -1 while it cannot be said yet (the sound still starting, or its recording on its way), so it waits.
   */
  announce(line: AnnouncerLine): number {
    if (this.announcerLevel <= 0) return 0;
    const bus = this.announcerBus;
    const buffer = this.announcerLines.get(line);
    if (!this.live() || !bus || !buffer) return -1;
    const ctx = this.ctx!;
    const start = this.now();
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(bus);
    src.start(start);
    src.onended = () => src.disconnect();
    this.hush(ANNOUNCE_HUSH, buffer.duration * 0.85, 0.5);
    this.log?.set(`announcer.${line}`, (this.log.get(`announcer.${line}`) ?? 0) + 1);
    this.onAnnounced?.(ANNOUNCER_LINES[line].text, buffer.duration);
    return buffer.duration;
  }

  /** Told each line the announcer says, as it starts, for the subtitles. */
  onAnnounced: ((text: string, duration: number) => void) | null = null;

  /** Starts fetching a hero's voice, the first time that hero is seen. */
  wantVoice(hero: HeroId, body: Body): void {
    if (this.ctx) this.voices.want(this.ctx, hero, body);
  }

  /** Starts fetching what a hero says to their team, the first time one on the player's team is seen. */
  wantCalls(hero: HeroId, body: Body): void {
    if (this.ctx) this.voices.wantCalls(this.ctx, hero, body);
  }

  /**
   * A hero says a line. `speaker` is who says it, so one speaker never says two at once; with a place it comes
   * from there, and without it is the player's own. `form` picks an ultimate call that fits the ultimate used.
   * `hush` pushes the rest of the game down a little while it is said. `side` is whose side the speaker is on,
   * for the subtitles: the player's own when not given. True if it was said.
   */
  speak(
    speaker: number, hero: HeroId, body: Body, kind: LineKind | CallLine, at: V3 | null,
    o: { gain?: number; delay?: number; form?: string; hush?: number; great?: boolean; side?: Side; penetrative?: boolean } = {},
  ): boolean {
    if (!this.live() || !this.speech) return false;
    const now = this.now();
    const start = now + (o.delay ?? 0);
    if ((this.talking.get(speaker) ?? -1) > start) return false;
    // Two at once is the most anyone can follow; the player's own lines and the great calls still get through.
    let saying = 0;
    for (const until of this.talking.values()) if (until > start) saying++;
    if (saying >= 2 && at && !o.great) return false;
    const line = this.voices.pick(hero, body, kind, o.form);
    if (!line) return false;
    this.hushCry(speaker, start);
    const penetrative = o.penetrative ?? (o.side === 'enemy' && !!o.great);
    const out = this.voice(at, 0.12, o.gain ?? 1, true, this.speech, 'other', false, { key: speaker, penetrative, side: o.side });
    if (!out) return false;
    const src = this.ctx!.createBufferSource();
    src.buffer = line;
    src.connect(out);
    src.start(start);
    const end = start + line.duration;
    this.talking.set(speaker, end + 0.15);
    this.ending(out, src, [], end);
    this.log?.set(`voice.${kind}`, (this.log.get(`voice.${kind}`) ?? 0) + 1);
    const text = this.onSaid ? lineText(hero, kind, this.voices.lastTake(hero, body, kind) ?? 0) : null;
    if (text) this.onSaid!({ hero, body, kind, text, side: o.side ?? 'own', delay: o.delay ?? 0, duration: line.duration });
    if (o.hush) {
      const held = this.offset;
      this.offset += o.delay ?? 0;
      this.hush(o.hush, line.duration * 0.8, 0.4);
      this.offset = held;
    }
    return true;
  }

  /**
   * A hero cries out with no words: in pain, or with effort. Not while they are saying a line, and not over a
   * cry of their own; a line they start says over it. At most `CRY.others` other heroes cry at once, so a
   * brawl does not turn into a choir; the player's own always gets through. Each take is a little higher
   * or lower each time, so the same few never sound worn. True if it was heard.
   */
  cry(speaker: number, hero: HeroId, body: Body, kind: CryKind, at: V3 | null, o: { gain?: number; delay?: number } = {}): boolean {
    if (!this.live() || !this.speech) return false;
    const start = this.now() + (o.delay ?? 0);
    if ((this.talking.get(speaker) ?? -1) > start || (this.crying.get(speaker)?.until ?? -1) > start) return false;
    if (at) {
      let others = 0;
      for (const [who, c] of this.crying) if (c.until > start && who !== speaker) others++;
      if (others >= CRY.others) return false;
    }
    const take = this.voices.pick(hero, body, kind);
    if (!take) return false;
    const out = this.voice(at, 0.1, o.gain ?? 1, true, this.speech);
    if (!out) return false;
    const src = this.ctx!.createBufferSource();
    src.buffer = take;
    src.playbackRate.value = 1 + (Math.random() * 2 - 1) * CRY.wobble;
    src.connect(out);
    src.start(start);
    const end = start + take.duration / src.playbackRate.value;
    this.crying.set(speaker, { until: end, out, src });
    this.ending(out, src, [], end);
    this.log?.set(`voice.${kind}`, (this.log.get(`voice.${kind}`) ?? 0) + 1);
    return true;
  }

  /** Cuts a speaker's cry short, with a quick fade, for a line that starts at `at`. */
  private hushCry(speaker: number, at: number): void {
    const c = this.crying.get(speaker);
    if (!c || c.until <= at) return;
    c.out.gain.setTargetAtTime(0, Math.max(at - 0.05, this.ctx!.currentTime), 0.015);
    c.src.stop(Math.max(at + 0.05, this.ctx!.currentTime + 0.06));
    this.crying.delete(speaker);
  }

  /** Where the player's head is and which way is to their right. */
  setEar(x: number, y: number, z: number, yaw: number): void {
    this.ear.x = x;
    this.ear.y = y;
    this.ear.z = z;
    this.ear.rightX = Math.cos(yaw);
    this.ear.rightZ = -Math.sin(yaw);
  }

  // ------------------------------------------------------------ raw material

  private makeWhite(ctx: BaseAudioContext): AudioBuffer {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  /** Hiss with equal weight in every octave: the raw material for rushing air and flame. */
  private makePink(ctx: BaseAudioContext): AudioBuffer {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.2;
      b6 = white * 0.115926;
    }
    // Take out the deep rumble. Weight under a sound is added on purpose, by its own layer.
    const keep = Math.exp((-2 * Math.PI * 130) / ctx.sampleRate);
    for (let pass = 0; pass < 2; pass++) {
      let slow = 0;
      for (let i = 0; i < data.length; i++) {
        slow = slow * keep + data[i]! * (1 - keep);
        data[i]! -= slow;
      }
    }
    return buffer;
  }

  /** Hiss with the top rolled off: the raw material for rumbles and roars. */
  private makeBrown(ctx: BaseAudioContext): AudioBuffer {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let level = 0;
    for (let i = 0; i < data.length; i++) {
      level = (level + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = level * 3.5;
    }
    return buffer;
  }

  /** Scattered snaps and pops of every size: sparks, cracking ice, falling debris. */
  private makeCrackle(ctx: BaseAudioContext): AudioBuffer {
    const rate = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, rate * 3, rate);
    const data = buffer.getChannelData(0);
    let i = 0;
    while (i < data.length) {
      i += Math.floor((-Math.log(1 - Math.random()) * rate) / 60);
      const big = Math.random();
      const loud = 0.2 + big * big * 0.6;
      const length = Math.floor(rate * (0.0004 + Math.random() * 0.003 + big * big * 0.004));
      for (let j = 0; j < length && i + j < data.length; j++) {
        data[i + j]! += loud * (Math.random() * 2 - 1) * Math.exp((-4 * j) / length);
      }
    }
    return buffer;
  }

  /** How a stone-walled yard answers a sound: a few slaps off the walls, then a short tail that darkens. */
  /**
   * A place's echo, as the sound a single clap would make there: a short gap, the first walls' reflections, and a
   * tail of hiss that dies away, mellowing as it goes (and from the start, in a dark place).
   */
  private makeEcho(ctx: BaseAudioContext, room: Room): AudioBuffer {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * room.length);
    const lead = Math.floor(rate * 0.014);
    const buffer = ctx.createBuffer(2, length, rate);
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      let low = 0;
      for (let i = lead; i < length; i++) {
        const t = (i - lead) / (length - lead);
        const keep = Math.min(0.95, 0.2 + 0.55 * t + room.dark * 0.5);
        low = low * keep + (Math.random() * 2 - 1) * (1 - keep);
        data[i] = (low / Math.sqrt((1 - keep) / (1 + keep))) * Math.exp(-room.decay * t) * (1 - t) * 0.5;
      }
      for (const [time, level] of room.early) {
        const at = Math.floor(rate * (time + c * 0.004));
        for (let j = 0; j < 40 && at + j < length; j++) data[at + j]! += level * (Math.random() * 2 - 1) * Math.exp(-j / 9);
      }
    }
    return buffer;
  }

  /** Puts in the echo of the place being played: its stone, timber or trees. */
  room(room: Room): void {
    const ctx = this.ctx;
    if (!ctx || !this.echoBack || !this.outer || !this.inner || this.roomOf === room) return;
    // Sounds already ringing in the old place's echoes are cut short; this happens only as a map is entered.
    const next = ctx.createConvolver();
    next.buffer = this.makeEcho(ctx, room);
    this.outer.ring?.disconnect();
    this.outer.share.disconnect();
    this.outer.share.connect(next).connect(this.echoBack.thin);
    this.outer.ring = next;
    const indoors = ctx.createConvolver();
    indoors.buffer = this.makeEcho(ctx, { ...INSIDE.room, dark: room.dark });
    this.inner.ring?.disconnect();
    this.inner.share.disconnect();
    this.inner.share.connect(indoors).connect(this.inner.level);
    this.inner.ring = indoors;
    this.echoBack.back.gain.value = room.wet;
    this.roomOf = room;
  }

  /**
   * How far inside a room the ear is, from 0 (the open air) to 1 (roofed and walled round): the place's open-air echo
   * gives way to a room's (`INSIDE`). Called every frame; the change is smoothed over a few hundredths of a second.
   */
  indoors(k: number): void {
    if (!this.outer || !this.inner) return;
    k = Math.max(0, Math.min(1, k));
    if (Math.abs(k - this.within) < 0.004) return;
    this.within = k;
    const at = this.now();
    this.outer.share.gain.setTargetAtTime(1 - (1 - INSIDE.open) * k, at, 0.04);
    this.inner.share.gain.setTargetAtTime(k, at, 0.04);
  }

  /**
   * Whether the player is stunned: the world goes dull at once, with a ring in the ears, and comes back when this is
   * called with false (`DAZE`). Called only when it changes.
   */
  daze(on: boolean): void {
    const d = this.dazed;
    if (!d || d.on === on) return;
    d.on = on;
    const now = this.now();
    const pace = (on ? DAZE.into : DAZE.out) / 3;
    for (const [param, to] of [[d.clear.gain, on ? 0 : 1], [d.dull.gain, on ? DAZE.gain : 0]] as const) {
      const p = param as AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam };
      if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(now);
      else p.cancelScheduledValues(now);
      p.setTargetAtTime(to, now, pace);
      // Exactly there in the end, so a world come back is the world as it was.
      p.setValueAtTime(to, now + pace * 12);
    }
    if (!on) return;
    const ring = this.voice(null, 0, 1, true, this.master!);
    const { freq, gain, hold, release } = DAZE.ring;
    for (const f of freq) this.tone(ring, { freq: f, attack: 0.02, hold, release, gain });
  }

  /**
   * Smoothly engages or releases the POTG / slow-motion low-pass atmosphere (`0..1`),
   * cleanly decoupled from stun `daze(on)` so replays never collide with stun cleanup.
   */
  setSlowMo(amount: number): void {
    const k = Number.isFinite(amount) ? Math.max(0, Math.min(1, amount)) : 0;
    if (Math.abs(k - this.slowMoAmount) < 0.002) return;
    this.slowMoAmount = k;
    if (!this.slowFilter || !this.slowGain || !this.ctx) return;
    const now = this.now();
    const cutoff = SLOW_MO.openCutoff * (SLOW_MO.closedCutoff / SLOW_MO.openCutoff) ** k;
    const gain = 1 - (1 - SLOW_MO.gain) * k;
    this.slowFilter.frequency.setTargetAtTime(cutoff, now, SLOW_MO.ease);
    this.slowGain.gain.setTargetAtTime(gain, now, SLOW_MO.ease);
  }

  /** Current slow-motion filter amount (`0..1`). */
  get slowMo(): number {
    return this.slowMoAmount;
  }

  /**
   * Threat-priority ducking for enemy ultimates: ducks non-essential ally & ambient layers
   * by `db` (default `-5 dB`) for `duration` seconds (default `1.2 s`) with smooth release,
   * while leaving the enemy threat bus, own sounds, voices, and announcer untouched.
   */
  duckForThreat(
    duration = THREAT.ultDuckHold,
    db = THREAT.ultDuckDb,
    release = THREAT.ultDuckRelease,
  ): void {
    if (!this.ctx || (!this.allyBus && !this.ambientBus)) return;
    const now = this.now();
    let target = Math.max(0.1, Math.min(1, 10 ** (db / 20)));
    let until = now + Math.max(0.05, duration);
    if (now < this.threatDuck.until) {
      target = Math.min(target, this.threatDuck.gain);
      until = Math.max(until, this.threatDuck.until);
    }
    this.threatDuck.gain = target;
    this.threatDuck.until = until;
    const rel = Math.max(0.05, release);
    for (const bus of [this.allyBus, this.ambientBus]) {
      if (!bus) continue;
      const g = bus.gain as AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam };
      if (typeof g.cancelAndHoldAtTime === 'function') g.cancelAndHoldAtTime(now);
      else g.cancelScheduledValues(now);
      g.setTargetAtTime(target, now, 0.025);
      g.setTargetAtTime(1, until, rel / 3);
    }
    this.mixBus?.triggerThreatDuck(now, Math.max(0.05, duration));
    if (!this.offline) this.onHush?.(1 - target, Math.max(0.05, duration), rel);
  }

  /** Resets the per-tick raycast occlusion budget (call once per frame or tick). */
  beginOcclusionFrame(now?: number): void {
    this.occlusion.beginFrame(now);
  }

  /**
   * Keeps the loops of the place sounding: the air all round, a river, the fire bowls near by. Called every frame with
   * the ones that should be heard now; one not asked for again fades out and is let go, and a new one fades in from a
   * point of its recording picked at random, so two fire bowls never sound in step. Each is heard as any sound from
   * its place would be: quieter and duller further off, to one side, and dull and soft from behind a wall.
   */
  surround(spots: readonly Spot[]): void {
    const ctx = this.ctx;
    if (!ctx || !this.bed || !this.live()) return;
    const now = this.now();
    for (const k of this.kept.values()) k.wanted = false;
    for (const spot of spots) {
      let k = this.kept.get(spot.id);
      if (k && k.loop !== spot.loop) {
        this.letGo(spot.id, k, now);
        k = undefined;
      }
      if (!k) {
        const buffer = this.loopBuffer(spot.loop);
        if (!buffer) continue;
        k = this.keep(ctx, spot, buffer, now);
      }
      k.wanted = true;
      this.place(k, spot, now);
    }
    for (const [id, k] of this.kept) if (!k.wanted) this.letGo(id, k, now);
  }

  /** Fetches every loop now rather than when first wanted, for rendering to memory. */
  async loopsReady(names: readonly LoopName[]): Promise<void> {
    for (const name of names) this.loopBuffer(name);
    await Promise.all([...this.loopsFor.values()].filter((v): v is Promise<void> => v instanceof Promise));
  }

  private loopBuffer(name: LoopName): AudioBuffer | null {
    const ctx = this.ctx!;
    if (this.loopsCtx !== ctx) {
      this.loopsFor.clear();
      this.loopsCtx = ctx;
    }
    const got = this.loopsFor.get(name);
    if (got instanceof Promise || got === null) return null;
    if (got) return got;
    const base = typeof import.meta.env?.BASE_URL === 'string' ? import.meta.env.BASE_URL : '/';
    const fetching = fetchBytes(`${base}assets/ambience/${name}.mp3`)
      .then((bytes) => decode(ctx, bytes))
      .then((buffer) => {
        if (this.loopsCtx === ctx) this.loopsFor.set(name, buffer);
      })
      .catch(() => {
        if (this.loopsCtx === ctx) this.loopsFor.set(name, null);
      });
    this.loopsFor.set(name, fetching);
    return null;
  }

  private keep(ctx: BaseAudioContext, spot: Spot, buffer: AudioBuffer, now: number): Kept {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const dull = ctx.createBiquadFilter();
    dull.type = 'lowpass';
    dull.frequency.value = 17000;
    const out = ctx.createGain();
    out.gain.value = 0;
    const pan = ctx.createStereoPanner();
    src.connect(dull).connect(out).connect(pan).connect(this.ambientBus ?? this.bed!);
    src.start(now, Math.random() * buffer.duration);
    const k: Kept = { loop: spot.loop, src, dull, out, pan, shut: 0, looked: -1, placed: -1, wanted: true, fresh: true };
    this.kept.set(spot.id, k);
    return k;
  }

  private place(k: Kept, spot: Spot, now: number): void {
    // Moved on a few times a second, not every frame, so the browser is not handed a new aim each frame for each loop.
    if (!k.fresh && now - k.placed < KEEP.every && now >= k.placed) return;
    k.placed = now;
    let gain = spot.gain, bright = 17000, side = 0;
    if (spot.at) {
      const dx = spot.at.x - this.ear.x, dy = spot.at.y - this.ear.y, dz = spot.at.z - this.ear.z;
      const far = Math.hypot(dx, dy, dz);
      const solid = this.solid?.() ?? null;
      const back = this.behind(dx, dz);
      if (solid) {
        const ear = { x: this.ear.x, y: this.ear.y, z: this.ear.z };
        const occ = this.occlusion.sample(ear, spot.at, solid);
        k.shut = occ.factor;
        k.looked = now;
        gain *= (1 / (1 + far / spot.reach)) * occ.gain * (1 - (1 - REAR.gain) * back);
        bright = 17000 / (1 + far / (spot.reach * 2.5));
        bright += (Math.min(bright, REAR.cutoff) - bright) * back;
        if (occ.factor > 0) bright = Math.min(bright, occ.cutoff);
      } else {
        // Looking for walls between is the costly part, so it is done a few times a second, not every frame.
        if (now - k.looked > KEEP.look || now < k.looked) {
          k.shut = this.walled(spot.at, far);
          k.looked = now;
        }
        gain *= (1 / (1 + far / spot.reach)) * (1 - (1 - WALLED.gain) * k.shut) * (1 - (1 - REAR.gain) * back);
        bright = 17000 / (1 + far / (spot.reach * 2.5));
        bright += (Math.min(bright, REAR.cutoff) - bright) * back;
        bright += (Math.min(bright, WALLED.cutoff) - bright) * k.shut;
      }
      // Close up a broad thing like a river is all round more than to one side.
      side = far > 0.5 ? ((dx * this.ear.rightX + dz * this.ear.rightZ) / far) * Math.min(1, far / (spot.reach * 0.6)) : 0;
    }
    const ease = k.fresh ? KEEP.rise / 3 : KEEP.ease;
    k.fresh = false;
    k.out.gain.setTargetAtTime(gain, now, ease);
    k.dull.frequency.setTargetAtTime(bright, now, KEEP.ease);
    k.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, side)) * 0.75, now, KEEP.ease);
  }

  private letGo(id: string, k: Kept, now: number): void {
    this.kept.delete(id);
    k.out.gain.cancelScheduledValues(now);
    k.out.gain.setTargetAtTime(0, now, KEEP.fall / 3);
    const end = now + KEEP.fall;
    k.src.onended = () => {
      for (const n of [k.src, k.dull, k.out, k.pan]) n.disconnect();
    };
    k.src.stop(end);
  }

  // ----------------------------------------------------------- building blocks

  private live(): boolean {
    return !!this.ctx && (this.offline || this.ctx.state === 'running');
  }

  /**
   * Plays now, or the moment the browser lets sound start if that comes within a second or so.
   * For sounds asked for in the very click that turns sound on.
   */
  private soon(play: () => void): void {
    if (this.live()) {
      play();
      return;
    }
    const ctx = this.ctx;
    if (!ctx || this.offline) return;
    const asked = performance.now();
    const go = (): void => {
      if (ctx.state !== 'running') return;
      ctx.removeEventListener('statechange', go);
      if (ctx === this.ctx && performance.now() - asked < 1500) play();
    };
    ctx.addEventListener('statechange', go);
  }

  private now(): number {
    return this.ctx!.currentTime + this.offset;
  }

  private vary(amount = 0.06): number {
    return 1 + (Math.random() * 2 - 1) * amount;
  }

  /**
   * One sound's way out. A sound with a place in the world gets quieter and duller with
   * distance and sits to the left or right; `echo` is how much of it the yard throws back.
   * Null when too much is sounding already and this one is to be left out: the layers take a null
   * and make nothing. `kind` is what sort of sound it is (`kindOf`), and `own` marks one of the player's own that has
   * a place in the world: neither it nor anything great or with a way of its own (`into`) is part of the fight around
   * the player, which `FOCUS` keeps in its place.
   */
  private voice(
    at: V3 | null | undefined,
    echo: number,
    level = 1,
    great = false,
    into?: AudioNode,
    kind = 'other',
    own = false,
    opts?: { side?: Side; key?: number; penetrative?: boolean; presence?: boolean },
  ): GainNode | null {
    const ctx = this.ctx!;
    const from = this.now();
    this.sweep();
    const heard = level / (1 + this.distance(at) / 12);
    const fight = !!at && !great && !into && !own;
    let sounding = 0, crowd = 0;
    let faintest: Voice | null = null, alike = 0;
    for (const v of this.open) {
      if (v.from > from || v.until <= from) continue;
      sounding++;
      if (v.kind === undefined) continue;
      crowd++;
      if (v.kind !== kind) continue;
      alike++;
      if (!faintest || v.heard! < faintest.heard!) faintest = v;
    }
    if (crowded(sounding, heard, !at || great || own, this.strain)) return null;
    if (fight && faintest && alike >= (FOCUS.limits[kind] ?? FOCUS.limits.other)) {
      if (faintest.heard! >= heard) return null;
      this.cut(faintest, from);
      crowd--;
    }
    const input = ctx.createGain();
    input.gain.value = fight ? level * roomFor(crowd) : level;
    // Threat-priority bus selection: enemy footsteps/flanks go through enemyPresence -> enemyBus (unducked),
    // ally sounds go through allyBus (ducked -5 dB by enemy ults), great blows bypass bed.
    let mix: AudioNode;
    if (into) {
      mix = into;
    } else if (great) {
      mix = this.world!;
    } else if (fight) {
      if (opts?.side === 'enemy') {
        mix = opts.presence && this.enemyPresence ? this.enemyPresence : (this.enemyBus ?? this.fight!);
      } else if (opts?.side === 'ally') {
        mix = this.allyBus ?? this.fight!;
      } else {
        mix = this.fight!;
      }
    } else {
      mix = this.bed!;
    }
    let far = 0;
    const nodes: AudioNode[] = [input];
    if (at) {
      const dx = at.x - this.ear.x, dy = at.y - this.ear.y, dz = at.z - this.ear.z;
      far = Math.hypot(dx, dy, dz);
      const dull = ctx.createBiquadFilter();
      dull.type = 'lowpass';
      // And one from behind the head loses its top, so that behind is told from in front.
      const back = this.behind(dx, dz);
      let bright = 17000 / (1 + far / 16);
      bright += (Math.min(bright, REAR.cutoff) - bright) * back;
      const solid = this.solid?.() ?? null;
      let occGain: number;
      if (solid) {
        const ear = { x: this.ear.x, y: this.ear.y, z: this.ear.z };
        const occ = this.occlusion.sample(ear, at, solid, { key: opts?.key, penetrative: opts?.penetrative });
        dull.frequency.value = occ.factor > 0 ? Math.min(bright, occ.cutoff) : bright;
        occGain = occ.gain;
      } else {
        // Fallback for `audio.clear` (preserved for audio.test.ts and map callers without Solid).
        const shut = this.walled(at, far);
        dull.frequency.value = bright + (Math.min(bright, WALLED.cutoff) - bright) * shut;
        occGain = 1 - (1 - WALLED.gain) * shut;
      }
      // And one from above or well below is coloured as the outer ear colours it.
      const tilt = this.height(dy, far);
      let shaped: AudioNode = dull;
      if (tilt !== 0) {
        const band = ctx.createBiquadFilter();
        band.type = 'peaking';
        band.frequency.value = HEIGHT.band;
        band.Q.value = HEIGHT.q;
        band.gain.value = tilt;
        dull.connect(band);
        shaped = band;
        nodes.push(band);
      }
      const fade = ctx.createGain();
      fade.gain.value = (1 / (1 + far / 12)) * occGain * (1 - (1 - REAR.gain) * back);
      const side = far > 0.5 ? (dx * this.ear.rightX + dz * this.ear.rightZ) / far : 0;
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.max(-1, Math.min(1, side)) * 0.75;
      input.connect(dull);
      shaped.connect(fade).connect(pan).connect(mix);
      nodes.push(dull, fade, pan);
    } else {
      input.connect(mix);
      if (!into && WIDE.kinds.includes(kind)) this.widths.set(input, { side: this.spin() < 0.5 ? -1 : 1 });
    }
    const allowEcho = echo > 0 && !!this.echo && !(this.mixBus && into === this.mixBus.uiTactical);
    if (allowEcho && this.echo) {
      // The echo fades more slowly with distance than the sound itself, so far things sound far.
      const send = ctx.createGain();
      send.gain.value = echo / (1 + far / 34);
      input.connect(send).connect(this.echo);
      nodes.push(send);
    }
    // Until its layers say otherwise, it is taken to last a moment, so one that gets none is still cleared away.
    const voice: Voice = { nodes, left: 0, from, until: from + 0.25, sources: [], ...(fight ? { kind, heard, input } : {}) };
    this.open.add(voice);
    this.ways.set(input, voice);
    return input;
  }

  /**
   * Takes a layer apart the moment its source ends, and the sound's whole way out when its last
   * layer has. Left alone, a browser keeps every finished sound wired in until it next tidies its
   * memory, and goes on doing sums for all of them: in a long fight that is thousands of dead
   * sounds, and more work than it can do in time. `end` is when the layer is due to finish.
   */
  private ending(out: AudioNode, src: AudioScheduledSourceNode, nodes: AudioNode[], end: number): void {
    const voice = this.ways.get(out);
    if (voice) {
      voice.left++;
      voice.sources.push(src);
      if (end > voice.until) voice.until = end;
    }
    src.onended = () => {
      src.disconnect();
      for (const n of nodes) n.disconnect();
      if (voice && --voice.left === 0) this.undo(voice);
    };
  }

  private undo(voice: Voice): void {
    if (!this.open.delete(voice)) return;
    for (const n of voice.nodes) n.disconnect();
  }

  /** Fades a sound of the fight out at once and stops it, for a louder one of its kind that takes its place. */
  private cut(voice: Voice, at: number): void {
    voice.kind = undefined;
    voice.input?.gain.setTargetAtTime(0, at, 0.012);
    for (const src of voice.sources) {
      try {
        src.stop(at + 0.06);
      } catch {
        // Already told to stop sooner.
      }
    }
    if (voice.until > at + 0.06) voice.until = at + 0.06;
  }

  /**
   * Pushes the fight around the player down by `depth`, from 0 to 1, for a moment: one of the player's own hits
   * landing, or a blow landing on them (`FOCUS.duck`). A dip already under way is never made shallower.
   */
  private focus(depth: number): void {
    const bus = this.fight;
    if (!bus || depth <= 0) return;
    const now = this.now();
    const { hold, back } = FOCUS.duck;
    if (now < this.ducked.until) depth = Math.max(depth, this.ducked.depth);
    this.ducked.depth = depth;
    this.ducked.until = now + hold;
    const g = bus.gain as AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam };
    if (typeof g.cancelAndHoldAtTime === 'function') g.cancelAndHoldAtTime(now);
    else g.cancelScheduledValues(now);
    g.setTargetAtTime(1 - depth, now, 0.008);
    g.setTargetAtTime(1, now + hold, back / 3);
  }

  /** Takes apart any sound that is well past its end and has not said so, so that none can be left wired in. */
  private sweep(): void {
    if (!this.ctx) return;
    const late = this.ctx.currentTime - OVERDUE;
    for (const v of this.open) if (v.until < late) this.undo(v);
  }

  private ride(param: AudioParam, curve: Curve, start: number, length: number): void {
    if (typeof curve === 'number') {
      param.setValueAtTime(curve, start);
      return;
    }
    param.setValueAtTime(curve[0]![1], start);
    for (let i = 1; i < curve.length; i++) param.exponentialRampToValueAtTime(Math.max(1, curve[i]![1]), start + curve[i]![0] * length);
  }

  /** Shapes a layer's loudness over time and sends it on its way. Gives back what it wired in. */
  private shape(input: AudioNode, out: AudioNode, s: Shape, bright = false): AudioNode[] {
    const ctx = this.ctx!;
    const start = this.now() + (s.delay ?? 0);
    const attack = s.attack ?? 0.004, hold = s.hold ?? 0;
    const nodes: AudioNode[] = [];
    if (s.drive && this.grit) {
      const push = ctx.createGain();
      push.gain.value = s.drive;
      const clip = ctx.createWaveShaper();
      clip.curve = this.grit;
      input = input.connect(push).connect(clip);
      nodes.push(push, clip);
    }
    const env = ctx.createGain();
    if (s.swell) {
      env.gain.setValueAtTime(s.gain * 0.03, start);
      env.gain.exponentialRampToValueAtTime(s.gain, start + attack);
    } else {
      env.gain.setValueAtTime(0, start);
      env.gain.linearRampToValueAtTime(s.gain, start + attack);
    }
    env.gain.setValueAtTime(s.gain, start + attack + hold);
    env.gain.exponentialRampToValueAtTime(s.gain * SILENT, start + attack + hold + s.release);
    nodes.push(env);
    input.connect(env).connect(bright ? this.lane(out, nodes) : out);
    return nodes;
  }

  /**
   * Where a bright layer of a sound goes: straight into it, or, for one of the player's own heard wide, through a
   * panner set to the side after the last layer's. What it adds goes into `nodes`, to be taken apart with the layer.
   */
  private spin(): number {
    this.turn = (this.turn + 0.6180339887) % 1;
    return this.turn;
  }

  private lane(out: AudioNode, nodes: AudioNode[]): AudioNode {
    const wide = this.widths.get(out);
    if (!wide) return out;
    wide.side = -wide.side;
    const ctx = this.ctx!;
    // A layer that goes straight in is heard at full strength from both sides at once, and a panner sends a single
    // layer out with half that power whatever its setting, so it is lifted to stay as loud as it was.
    const lift = ctx.createGain();
    lift.gain.value = Math.SQRT2;
    const pan = ctx.createStereoPanner();
    pan.pan.value = wide.side * WIDE.spread * (1 - WIDE.jitter * this.spin());
    lift.connect(pan).connect(out);
    nodes.push(lift, pan);
    return lift;
  }

  private span(s: Shape): number {
    return (s.attack ?? 0.004) + (s.hold ?? 0) + s.release;
  }

  private noise(out: AudioNode | null, l: NoiseLayer): void {
    if (!out) return;
    const ctx = this.ctx!;
    const start = this.now() + (l.delay ?? 0), length = this.span(l);
    const src = ctx.createBufferSource();
    src.buffer = this.buffers![l.source ?? 'pink'];
    src.loop = true;
    src.playbackRate.value = l.rate ?? 1;
    const filter = ctx.createBiquadFilter();
    filter.type = l.filter;
    filter.Q.value = l.q ?? 0.8;
    this.ride(filter.frequency, l.freq, start, length);
    const top = typeof l.freq === 'number' ? l.freq : Math.max(...l.freq.map(([, f]) => f));
    const bright = !(l.filter === 'lowpass' && top <= WIDE.low) && !(l.filter === 'bandpass' && top <= WIDE.low / 2);
    this.ending(out, src, [filter, ...this.shape(src.connect(filter), out, l, bright)], start + length + 0.03);
    src.start(start, Math.random() * (src.buffer.duration - 0.1));
    src.stop(start + length + 0.03);
  }

  private tone(out: AudioNode | null, l: ToneLayer): void {
    if (!out) return;
    const ctx = this.ctx!;
    const start = this.now() + (l.delay ?? 0), length = this.span(l);
    const osc = ctx.createOscillator();
    osc.type = l.wave ?? 'sine';
    this.ride(osc.frequency, l.freq, start, length);
    let node: AudioNode = osc;
    const nodes: AudioNode[] = [];
    if (l.soften) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = l.soften;
      node = osc.connect(lp);
      nodes.push(lp);
    }
    this.ending(out, osc, [...nodes, ...this.shape(node, out, l)], start + length + 0.03);
    osc.start(start);
    osc.stop(start + length + 0.03);
  }

  /** Plays one take of a recording. False if the recording is not there to play. */
  private sample(out: AudioNode | null, l: SampleLayer): boolean {
    if (!out) return true;
    if (this.synthOnly) return false;
    if (l.chance !== undefined && Math.random() > l.chance) return true;
    const take = bank.take(l.set, l.pick);
    if (!take) return false;
    const ctx = this.ctx!;
    const rate = (l.rate ?? 1) * this.vary(l.vary ?? 0.05);
    const gain = l.gain ?? 1;
    let start = this.now() + (l.delay ?? 0);
    const whole = take.length / rate;
    let length = l.length !== undefined ? Math.min(l.length, whole) : whole;
    const back = l.until !== undefined;
    // Backwards, the take is timed by its end: only as much of it as fits is played, and the last of it.
    let skip = take.lead;
    if (back) {
      length = Math.min(length, l.until!);
      start += l.until! - length;
      skip = (whole - length) * rate;
    }
    const src = ctx.createBufferSource();
    src.buffer = back ? bank.backwards(take) : take.buffer;
    src.playbackRate.value = rate;
    let node: AudioNode = src;
    const nodes: AudioNode[] = [];
    if (l.highpass) {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = l.highpass;
      node = node.connect(hp);
      nodes.push(hp);
    }
    if (l.lowpass) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = l.lowpass;
      node = node.connect(lp);
      nodes.push(lp);
    }
    const env = ctx.createGain();
    nodes.push(env);
    this.ending(out, src, nodes, start + length + 0.02);
    if (l.attack || back) {
      env.gain.setValueAtTime(0, start);
      env.gain.linearRampToValueAtTime(gain, start + Math.min(l.attack ?? 0.05, length * 0.9));
    } else {
      env.gain.setValueAtTime(gain, start);
    }
    const weight = WIDE.weight.includes(l.set) || (l.lowpass !== undefined && l.lowpass <= WIDE.low);
    node.connect(env).connect(weight ? out : this.lane(out, nodes));
    src.start(start, skip);
    if (back) {
      // It stops dead, a hair short of the end so the cut does not click.
      env.gain.setValueAtTime(gain, start + length - 0.012);
      env.gain.linearRampToValueAtTime(0, start + length);
      src.stop(start + length + 0.02);
    } else if (length < whole) {
      const fade = Math.min(0.12, length * 0.4);
      env.gain.setValueAtTime(gain, start + length - fade);
      env.gain.linearRampToValueAtTime(0, start + length);
      src.stop(start + length + 0.02);
    }
    this.ends.push(start + length);
    this.log?.set(l.set, (this.log.get(l.set) ?? 0) + 1);
    return true;
  }

  /** How many recordings are sounding right now. */
  private busy(): number {
    const now = this.now();
    if (this.ends.length > 24) this.ends = this.ends.filter((end) => end > now);
    let count = 0;
    for (const end of this.ends) if (end > now) count++;
    return count;
  }

  /** The colouring, in dB at `HEIGHT.band`, of a sound `dy` metres above the ear (below if less than 0) and `far` off. */
  private height(dy: number, far: number): number {
    if (far < 0.5) return 0;
    const up = dy > HEIGHT.above ? dy / far : dy < -HEIGHT.below ? dy / far : 0;
    const k = Math.min(1, Math.abs(up) / HEIGHT.steep);
    const db = up > 0 ? HEIGHT.lift * k : HEIGHT.dip * k;
    return Math.abs(db) < 0.5 ? 0 : db;
  }

  /** How far behind the head a sound is, from 0 (to the side or ahead) to 1 (straight behind). */
  private behind(dx: number, dz: number): number {
    const level = Math.hypot(dx, dz);
    return level > 0.5 ? Math.max(0, (dz * this.ear.rightX - dx * this.ear.rightZ) / level) : 0;
  }

  /**
   * How far a sound at `at` is shut away from the ear by the map, 0 to 1: half for a line at waist height that is
   * blocked, half for one at head height. Sounds made right beside the ear are never shut away.
   */
  private walled(at: V3, far: number): number {
    if (!this.clear || far < WALLED.near) return 0;
    const ear = { x: this.ear.x, y: this.ear.y, z: this.ear.z };
    let shut = 0;
    for (const lift of WALLED.lifts) if (!this.clear(ear, { x: at.x, y: at.y + lift, z: at.z })) shut += 1 / WALLED.lifts.length;
    return shut;
  }

  private distance(at: V3 | null | undefined): number {
    return at ? Math.hypot(at.x - this.ear.x, at.y - this.ear.y, at.z - this.ear.z) : 0;
  }

  /**
   * Hushes every ordinary sound for a moment, so that a great blow lands in a cleared space and
   * sounds the bigger for it. `depth` is how far down the rest goes, from 0 (not at all) to 1 (silent);
   * `hold` is how long it stays there and `back` how long it takes to return.
   */
  private hush(depth: number, hold: number, back: number): void {
    const bed = this.bed;
    if (!bed || depth <= 0) return;
    if (!this.offline) this.onHush?.(depth, hold, back);
    const now = this.now();
    bed.gain.cancelScheduledValues(now);
    bed.gain.setTargetAtTime(1 - Math.min(0.9, depth), now, 0.012);
    bed.gain.setTargetAtTime(1, now + hold, back / 3);
  }

  /** Computes next anti-fatigue impact variation and rolling combo escalation. */
  private nextAntiFatigue(now: number, explicitCombo?: number): AntiFatigueImpact {
    let combo: number;
    if (explicitCombo !== undefined) {
      combo = explicitCombo;
    } else {
      this.comboCount = now - this.lastComboAt < 2.2 && now >= this.lastComboAt ? Math.min(this.comboCount + 1, 8) : 0;
      this.lastComboAt = now;
      combo = this.comboCount;
    }
    return antiFatigueImpact(++this.impactSeq + now, combo);
  }

  /**
   * Plays a sound from the book of recipes. With a place, it comes from that place; without,
   * it belongs to the player. `gain` makes it louder or softer, `rate` plays its recordings higher
   * or lower, `pitch` moves the whole sound, notes and all, and `delay` holds it back by so many
   * seconds. `great` is for the few blows that hush everything else as they land, and `hush` is how
   * far this one pushes the rest down as it starts, from 0 to 1. `own` marks one of the player's own heard from a
   * place in the world, which is not part of the fight around them (`FOCUS`). True if it played.
   */
  play(
    name: SoundName,
    at?: V3 | null,
    o: {
      gain?: number;
      rate?: number;
      pitch?: number;
      delay?: number;
      great?: boolean;
      hush?: number;
      own?: boolean;
      side?: Side;
      key?: number;
      penetrative?: boolean;
      presence?: boolean;
      bus?: MixBusName;
      antiFatigue?: boolean;
      combo?: number;
    } = {},
  ): boolean {
    if (!this.live()) return false;
    const recipe = RECIPES[name];
    const now = this.now();
    if (recipe.gap) {
      const last = this.lastPlayed.get(name);
      if (last !== undefined && now - last < recipe.gap && now >= last) return false;
    }
    const far = this.distance(at);
    let level = (recipe.level ?? 1) * (o.gain ?? 1);
    if (recipe.reach) {
      if (far >= recipe.reach) return false;
      level *= 1 - (far / recipe.reach) ** 2;
    }
    // Small sounds give way when a fight is already loud, so the big ones stay clear.
    if (recipe.minor && this.busy() > CROWD) return false;
    if (level <= 0.001) return false;
    const voiceOpts =
      o.side !== undefined || o.key !== undefined || o.penetrative !== undefined || o.presence !== undefined
        ? { side: o.side, key: o.key, penetrative: o.penetrative, presence: o.presence }
        : undefined;
    let into: AudioNode | undefined;
    if (o.bus && this.mixBus) {
      into = this.mixBus.getBus(o.bus);
    } else if (this.mixBus && (name.startsWith('ui.') || name.startsWith('confirm') || name === 'oathstep.dodge')) {
      into = this.mixBus.uiTactical;
    } else if (this.mixBus && (name.startsWith('boss.') || (o.penetrative && o.side === 'enemy'))) {
      into = this.mixBus.threatBoss;
    }
    const kind = kindOf(name);
    const echo = into && this.mixBus && into === this.mixBus.uiTactical ? 0 : (recipe.echo ?? 0.15);
    const out = this.voice(at, echo, level, o.great, into, kind, o.own, voiceOpts);
    // Left out because too much is sounding already.
    if (!out) return false;
    // Kept by when it will be heard, so that sounds held back by different delays are spaced by those, not dropped.
    this.lastPlayed.set(name, now + (o.delay ?? 0));
    this.log?.set(name, (this.log.get(name) ?? 0) + 1);
    if (o.hush) this.hush(o.hush, 0.25, 0.8);
    const held = this.offset;
    this.offset += o.delay ?? 0;
    const useAntiFatigue =
      o.antiFatigue ?? (kind === 'blow' || name.startsWith('melee.') || name.startsWith('detonation.'));
    const af = useAntiFatigue ? this.nextAntiFatigue(now, o.combo) : null;
    const slowPitch = at && this.slowMoAmount > 0.01 ? 1 - 0.12 * this.slowMoAmount : 1;
    const tonePitch = (o.pitch ?? 1) * slowPitch * (af ? af.pitchRate : 1);
    const bend = (o.rate ?? 1) * tonePitch;
    let recorded = 0, missing = 0;
    for (const l of recipe.layers) {
      if (l.kind === 'noise') {
        if (af && l.filter === 'bandpass') {
          this.noise(out, {
            ...l,
            freq: bent(l.freq, af.bandpassFreqMultiplier),
            q: Math.max(0.3, (l.q ?? 0.8) * af.bandpassQMultiplier),
          });
        } else {
          this.noise(out, l);
        }
      } else if (l.kind === 'tone') {
        this.tone(out, tonePitch !== 1 ? { ...l, freq: bent(l.freq, tonePitch) } : l);
      } else if (this.sample(out, bend !== 1 ? { ...l, rate: (l.rate ?? 1) * bend } : l)) {
        recorded++;
      } else {
        missing++;
      }
    }
    // With no recordings to hand, a soft knock stands in, so nothing important passes in silence.
    if (missing && !recorded && !recipe.layers.some((l) => l.kind !== 'sample')) {
      this.tone(out, { freq: [[0, 190], [1, 70]], release: 0.12, gain: 0.2 });
      this.noise(out, { filter: 'lowpass', freq: [[0, 1400], [1, 300]], release: 0.14, gain: 0.5 });
    }
    this.offset = held;
    // Chance can leave a sound with nothing to play. Its way out is not left standing.
    const way = this.ways.get(out);
    if (way && way.left === 0) this.undo(way);
    return true;
  }

  /** True once the recordings for a sound can be played. */
  private recorded(...sets: SetName[]): boolean {
    return !this.synthOnly && sets.every((set) => bank.has(set));
  }

  private loop(source: Source, rate = 1): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.buffers![source];
    src.loop = true;
    src.playbackRate.value = rate;
    return src;
  }

  // ------------------------------------------------------------------ spells
  //
  // A note on levels: a plain tone carries far more power than hiss at the same gain,
  // so tones sit around 0.2 to 0.5 and filtered hiss around 1 to 2.

  /**
   * Cinder Bolt leaving the staff: a ball of fire catching with a low thump and roaring away, with
   * the puff of air it pushes aside and a few sparks off it. The body is low and the sparks are
   * kept under it, so it is a fireball first and bright second.
   */
  bolt(at?: V3 | null, gain = 1): void {
    if (!this.live()) return;
    this.play('weight.cinderBoltLoose', at, { gain: 0.75 * gain });
    const out = this.voice(at, 0.14, 0.55 * gain, false, undefined, 'shot');
    const k = this.vary(0.07);
    // The low ball of fire.
    this.noise(out, { filter: 'lowpass', freq: [[0, 1900 * k], [1, 320]], attack: 0.012, release: 0.32, gain: 1.05 });
    this.noise(out, { filter: 'bandpass', q: 1.1, freq: [[0, 420 * k], [0.35, 1100 * k], [1, 480]], attack: 0.05, release: 0.36, gain: 1.1 });
    this.tone(out, { freq: [[0, 170 * k], [1, 58]], drive: 1.5, release: 0.24, gain: 0.3 });
    // The brighter puff and the sparks.
    this.noise(out, { filter: 'lowpass', freq: [[0, 2600 * k], [1, 380]], attack: 0.012, release: 0.3, gain: 1.05 });
    this.noise(out, { filter: 'bandpass', q: 1.1, freq: [[0, 600 * k], [0.35, 1800 * k], [1, 700]], attack: 0.05, release: 0.34, gain: 1.1 });
    this.noise(out, { source: 'crackle', filter: 'highpass', freq: 1800, drive: 3, attack: 0.01, hold: 0.07, release: 0.45, gain: 0.2 });
  }

  /**
   * Cinder Bolt bursting: a ball of fire going up with a deep thump and a roar of flame, a short
   * crack on the front of it and a spill of sparks after, over a real blast. `on` is what it burst
   * against, if known.
   */
  boltImpact(at: V3, on?: Surface | 'body', gain = 1, own = false): void {
    if (!this.live()) return;
    const af = this.nextAntiFatigue(this.now());
    this.play('weight.cinderBolt', at, { gain, own, antiFatigue: true });
    if (on && on !== 'body') this.play(`ground.${on}`, at, { gain: 0.7 * gain, delay: 0.02, own });
    const out = this.voice(at, 0.32, gain, false, undefined, 'blow', own);
    const k = af.pitchRate;
    this.noise(out, { source: 'white', filter: 'highpass', freq: 3000 * af.bandpassFreqMultiplier, release: 0.07, gain: 0.35 });
    this.tone(out, { freq: [[0, 125 * k], [1, 42 * k]], drive: 1.5, release: 0.42, gain: 0.5 });
    this.noise(out, { filter: 'lowpass', freq: [[0, 2600], [1, 220]], drive: 2.5, attack: 0.003, release: 0.6, gain: 0.5 });
    this.noise(out, { filter: 'lowpass', freq: [[0, 4200], [1, 240]], drive: 2.5, attack: 0.003, release: 0.6, gain: 0.42 });
    this.noise(out, { filter: 'bandpass', q: Math.max(0.4, 0.7 * af.bandpassQMultiplier), freq: [[0, 750 * af.bandpassFreqMultiplier], [1, 280]], attack: 0.004, release: 0.4, gain: 1.6 });
    this.noise(out, { source: 'crackle', filter: 'bandpass', q: 0.7, freq: 1100 * af.bandpassFreqMultiplier, drive: 2, attack: 0.03, hold: 0.1, release: 0.5, gain: 0.11, delay: 0.04 });
    this.noise(out, { source: 'crackle', filter: 'bandpass', q: 0.7, freq: 2600 * af.bandpassFreqMultiplier, drive: 3, attack: 0.02, hold: 0.12, release: 0.8, gain: 0.28, delay: 0.03 });
  }

  /**
   * The player's own "that landed". It is felt as much as heard: a short, dry punch with a bright
   * tick on top that climbs with the damage. A hit that a shield soaked up is duller, with a ring
   * of metal, so the player knows without looking. A defeat gets a heavy blow and a two-note chime.
   * `warded` is the share of the hit a shield took, from 0 to 1. `tick` is how much of the bright
   * tick to keep, from 1 down to none, for a blow that has a landed sound of its own. False if it
   * came too soon after the last.
   */
  confirm(
    killed: boolean,
    amount: number,
    warded = 0,
    tick = 1,
    opts?: { crit?: boolean; streak?: number },
  ): boolean {
    if (!this.live()) return false;
    const now = this.now();
    if (!killed && now - this.lastHit < 0.045 && now >= this.lastHit) return false;
    this.lastHit = now;
    // Routed directly to crisp dry `uiTactical` (zero reverb, highest priority, never ducked).
    const out = this.voice(null, 0, 1, true, this.mixBus?.uiTactical ?? this.master ?? undefined);
    // And the rest of the fight steps back for a moment, so that the hit stands out from it.
    this.focus(killed ? FOCUS.duck.defeat : FOCUS.duck.hit);
    if (killed) {
      // Several defeats in one moment are staggered, and multikill streaks (double/triple/quad/penta)
      // climb the musical scale with progressively richer harmonic chord intervals.
      const rapid = now - this.lastKill < 0.4 && now >= this.lastKill ? this.kills + 1 : 0;
      this.kills = rapid;
      this.lastKill = now;
      const streakStep = opts?.streak && opts.streak >= 1 ? opts.streak - 1 : 0;
      const tier = Math.min(Math.max(rapid, streakStep), CLIMB.length - 1);
      const wait = rapid * 0.11;
      const up = CLIMB[tier]!;
      this.play('confirm.kill', null, { great: true, bus: 'uiTactical', delay: wait, pitch: up, gain: rapid ? 0.8 : 1 });
      this.tone(out, { wave: 'triangle', freq: 880 * up, release: 0.2, gain: 0.2, delay: wait });
      this.tone(out, { wave: 'triangle', freq: 1320 * up, release: 0.34, gain: 0.2, delay: wait + 0.075 });
      this.tone(out, { freq: [[0, 230], [1, 90]], release: 0.2, gain: 0.2, delay: wait });
      // Ascending multikill shimmer: Double (+octave), Triple (+major third), Quad/Penta (+bright upper fifth).
      if (tier >= 1) {
        this.tone(out, { wave: 'sine', freq: 1760 * up, attack: 0.006, release: 0.36, gain: 0.12, delay: wait + 0.11 });
      }
      if (tier >= 2) {
        this.tone(out, { wave: 'triangle', freq: 2200 * up, attack: 0.008, release: 0.42, gain: 0.09, delay: wait + 0.15 });
      }
      if (tier >= 3) {
        this.tone(out, { wave: 'sine', freq: 2640 * up, attack: 0.01, release: 0.5, gain: 0.08, delay: wait + 0.19 });
      }
      this.log?.set(tier >= 1 ? `confirm.multikill.${tier + 1}` : 'confirm.killChime', (this.log.get(tier >= 1 ? `confirm.multikill.${tier + 1}` : 'confirm.killChime') ?? 0) + 1);
      return true;
    }
    const big = Math.min(1, amount / 900);
    const pitch = 1 + Math.min(0.35, amount / 2600);
    if (warded > 0.6) {
      this.play('confirm.ward', null, { great: true, bus: 'uiTactical', gain: 0.7 + big * 0.4 });
      this.tone(out, { wave: 'triangle', freq: [[0, 900 * pitch], [1, 700 * pitch]], release: 0.06, gain: 0.1 });
      this.tone(out, { wave: 'sine', freq: 1350 * pitch, release: 0.09, gain: 0.06 });
      this.log?.set('confirm.shieldHit', (this.log.get('confirm.shieldHit') ?? 0) + 1);
      return true;
    }
    const crit = opts?.crit ?? amount >= 450;
    const af = this.nextAntiFatigue(now);
    this.play('confirm', null, { great: true, bus: 'uiTactical', gain: 0.6 + big * 0.5, rate: (1.1 - big * 0.2) * af.pitchRate });
    if (crit) {
      // Crisp heavy/crit golden double-harmonic ping with escalating anti-fatigue harmonic chime.
      const critGain = Math.max(0.55, tick);
      const chimeBoost = 0.04 + af.harmonicChimeGain * 0.06;
      this.tone(out, { wave: 'triangle', freq: [[0, 1760 * pitch * af.pitchRate], [1, 1320 * pitch * af.pitchRate]], release: 0.11, gain: 0.17 * critGain });
      this.tone(out, { wave: 'sine', freq: 2640 * pitch * af.pitchRate, attack: 0.003, release: 0.13, gain: 0.1 * critGain, delay: 0.015 });
      this.tone(out, { wave: 'sine', freq: 1760 * af.harmonicIntervalRatio, attack: 0.004, release: 0.11, gain: chimeBoost * critGain, delay: 0.025 });
      this.log?.set('confirm.crit', (this.log.get('confirm.crit') ?? 0) + 1);
      return true;
    }
    if (tick <= 0) return true;
    this.tone(out, { wave: 'triangle', freq: [[0, 1480 * pitch * af.pitchRate], [1, 1080 * pitch * af.pitchRate]], release: 0.08, gain: 0.16 * tick });
    this.tone(out, { freq: 2300 * pitch * af.pitchRate, release: 0.045, gain: 0.05 * tick });
    return true;
  }

  /**
   * Crystalline shield-shatter chime when a target's ward or barrier breaks.
   * Synthesized procedurally (zero extra audio files).
   */
  shieldBreak(at?: V3 | null, own = false): boolean {
    if (!this.live()) return false;
    const out = this.voice(at ?? null, 0.25, own ? 1 : 0.75, own, undefined, 'blow', own);
    if (!out) return false;
    this.noise(out, { source: 'white', filter: 'highpass', freq: [[0, 4800], [1, 2200]], attack: 0.002, release: 0.16, gain: 0.42 });
    this.noise(out, { source: 'crackle', filter: 'bandpass', q: 1.6, freq: 3600, drive: 2.2, attack: 0.004, hold: 0.05, release: 0.26, gain: 0.34, delay: 0.015 });
    // Shattering crystalline triad falling slightly as the ward collapses.
    this.tone(out, { wave: 'triangle', freq: [[0, 1975.5], [1, 1480]], attack: 0.002, release: 0.18, gain: 0.14 });
    this.tone(out, { wave: 'sine', freq: [[0, 2637], [1, 2093]], attack: 0.003, release: 0.24, gain: 0.1, delay: 0.02 });
    this.tone(out, { wave: 'sine', freq: 3136, attack: 0.004, release: 0.28, gain: 0.07, delay: 0.045 });
    this.tone(out, { freq: [[0, 240], [1, 88]], release: 0.16, gain: 0.18 });
    this.log?.set('confirm.shieldBreak', (this.log.get('confirm.shieldBreak') ?? 0) + 1);
    return true;
  }

  /**
   * Warm ascending harmonic swell on healing (player healing allies or receiving a heal).
   * Rate-limited and gently ascending across consecutive ticks.
   */
  healSwell(amount: number, at?: V3 | null, own = false): boolean {
    if (!this.live()) return false;
    const now = this.now();
    if (now - this.lastHealSwell < 0.09 && now >= this.lastHealSwell) return false;
    this.healStreak = now - this.lastHealSwell < 1.1 && now >= this.lastHealSwell ? Math.min(this.healStreak + 1, CLIMB.length - 1) : 0;
    this.lastHealSwell = now;
    const out = this.voice(at ?? null, 0.22, own ? 0.85 : 0.6, false, undefined, 'heal', own);
    if (!out) return false;
    const scale = 0.7 + Math.min(0.6, Math.max(0, amount) / 450);
    const step = CLIMB[this.healStreak]!;
    const root = 523.25 * (0.9 + step * 0.15);
    this.tone(out, { wave: 'sine', freq: [[0, root], [1, root * 1.25]], attack: 0.045, swell: true, release: 0.26, gain: 0.09 * scale });
    this.tone(out, { wave: 'triangle', freq: [[0, root * 1.5], [1, root * 1.875]], attack: 0.06, swell: true, release: 0.3, gain: 0.06 * scale, delay: 0.035 });
    this.log?.set('confirm.healSwell', (this.log.get('confirm.healSwell') ?? 0) + 1);
    return true;
  }

  /**
   * A blow landing, heard from where it landed: flesh, plate, the straw and timber of a dummy,
   * bone, a wooden totem, or a magical ward. `amount` is the damage, which sets how hard it sounds.
   */
  struck(at: V3, on: Struck, amount: number, gain = 1, own = false): void {
    const big = Math.min(1, amount / 900);
    this.play(`struck.${on}`, at, { gain: (0.6 + big * 0.5) * gain, rate: 1.08 - big * 0.16, own, antiFatigue: true });
  }

  /** The player being hit: close, dull and inside the head. A shield taking it rings instead. */
  hurt(amount: number, warded = 0): void {
    const big = Math.min(1, amount / 700);
    if (this.live()) this.focus(FOCUS.duck.hurt * (0.4 + 0.6 * big));
    this.play(warded > 0.6 ? 'hurt.ward' : 'hurt', null, { gain: 0.55 + big * 0.55, rate: 1.05 - big * 0.15 });
  }

  /** Scorchlance gathering: a fire that roars up, flutters and spits more sparks the longer it is held. */
  chargeStart(): void {
    const ctx = this.ctx;
    if (!ctx || !this.live() || this.charge) return;
    const now = this.now();
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, now);
    out.gain.linearRampToValueAtTime(1, now + 0.06);
    // The player's own, so never left out. It has no layers to end it, and stays open until the charge is let go.
    const input = this.voice(null, 0.2);
    if (!input) return;
    const way = this.ways.get(input)!;
    way.until = Infinity;
    out.connect(input);

    const roarSrc = this.loop('pink');
    const roarFilter = ctx.createBiquadFilter();
    roarFilter.type = 'bandpass';
    roarFilter.Q.value = 1.1;
    roarFilter.frequency.value = 320;
    const roar = ctx.createGain();
    roar.gain.value = 0.1;
    // Very slow rumble used as an unsteady hand on the volume, so the flame flutters instead of droning.
    const flutterSrc = this.loop('brown', 0.045);
    const flutter = ctx.createGain();
    flutter.gain.value = 0.12;
    flutterSrc.connect(flutter).connect(roar.gain);
    roarSrc.connect(roarFilter).connect(roar).connect(out);

    const hum = ctx.createOscillator();
    hum.type = 'triangle';
    hum.frequency.value = 82;
    const fifth = ctx.createOscillator();
    fifth.frequency.value = 123;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.008;
    hum.connect(humGain);
    fifth.connect(humGain);
    humGain.connect(out);

    const sparkSrc = this.loop('crackle');
    const sparkFilter = ctx.createBiquadFilter();
    sparkFilter.type = 'highpass';
    sparkFilter.frequency.value = 1700;
    const sparks = ctx.createGain();
    sparks.gain.value = 0.06;
    sparkSrc.connect(sparkFilter).connect(sparks).connect(out);

    const shimmerSrc = this.loop('white');
    const shimmerFilter = ctx.createBiquadFilter();
    shimmerFilter.type = 'highpass';
    shimmerFilter.frequency.value = 6500;
    const shimmer = ctx.createGain();
    shimmer.gain.value = 0;
    shimmerSrc.connect(shimmerFilter).connect(shimmer).connect(out);

    const sources = [roarSrc, flutterSrc, hum, fifth, sparkSrc, shimmerSrc];
    for (const s of sources) s.start(now);
    this.charge = { way, sources, roarFilter, roar, flutter, hum, fifth, humGain, sparks, shimmer, out };
  }

  chargeSet(charge: number): void {
    const c = this.charge;
    if (!c || !this.ctx) return;
    const now = this.now(), ease = 0.03;
    c.roarFilter.frequency.setTargetAtTime(320 + charge * 1000, now, ease);
    c.roar.gain.setTargetAtTime(0.1 + charge * 0.45, now, ease);
    c.flutter.gain.setTargetAtTime(0.12 + charge * 0.4, now, ease);
    c.hum.frequency.setTargetAtTime(82 * (1 + charge), now, ease);
    c.fifth.frequency.setTargetAtTime(123 * (1 + charge), now, ease);
    c.humGain.gain.setTargetAtTime(0.008 + charge * 0.01, now, ease);
    c.sparks.gain.setTargetAtTime(0.06 + charge * 0.4, now, ease);
    c.shimmer.gain.setTargetAtTime(charge * charge * charge * 0.14, now, ease);
  }

  chargeStop(): void {
    const c = this.charge;
    if (!c || !this.ctx) return;
    this.charge = null;
    const now = this.now();
    c.out.gain.cancelScheduledValues(now);
    c.out.gain.setTargetAtTime(0, now, 0.015);
    for (const s of c.sources) s.stop(now + 0.12);
    // Its way out is cleared away once the last of it has died down.
    c.way.until = now + 0.15;
    c.sources[0]!.onended = () => c.out.disconnect();
  }

  /** Scorchlance let go: a sharp crack, a searing jet that cools, and a heavy roar under it. */
  lance(charge: number, at?: V3 | null, gain = 1): void {
    if (!at) this.chargeStop();
    if (!this.live()) return;
    const out = this.voice(at, 0.3 + charge * 0.15, gain, false, undefined, 'shot');
    const big = 0.6 + charge * 0.4;
    this.noise(out, { source: 'white', filter: 'highpass', freq: 2200, release: 0.07, gain: 0.7 * big });
    this.tone(out, { wave: 'triangle', freq: [[0, 1900], [1, 180]], release: 0.1, gain: 0.18 * big });
    this.noise(out, { source: 'white', filter: 'bandpass', q: 0.6, freq: [[0, 5200], [0.25, 3400], [1, 1100]], attack: 0.006, hold: 0.1 + charge * 0.08, release: 0.7 + charge * 0.35, gain: 0.9 * big });
    this.noise(out, { filter: 'bandpass', q: 0.7, freq: [[0, 900], [1, 350]], attack: 0.01, hold: 0.1, release: 0.8, gain: 1.5 * big });
    this.noise(out, { source: 'brown', filter: 'lowpass', freq: [[0, 1500], [1, 240]], drive: 2.5, attack: 0.01, hold: 0.08, release: 0.9, gain: 0.6 * big });
    this.tone(out, { freq: [[0, 105], [1, 34]], drive: 1.5, release: 0.7, gain: 0.45 * big });
    this.noise(out, { source: 'crackle', filter: 'highpass', freq: 2000, drive: 3, attack: 0.03, hold: 0.18, release: 1.0, gain: 0.35 * big, delay: 0.04 });
  }

  /** Frost Ring: a blast of freezing air, ice cracking as it forms, and glass chiming. */
  frost(at?: V3 | null, gain = 1): void {
    if (!this.live()) return;
    const out = this.voice(at, 0.5, gain, false, undefined, 'burst');
    this.noise(out, { filter: 'bandpass', q: 0.8, freq: [[0, 1300], [1, 480]], attack: 0.01, hold: 0.04, release: 0.5, gain: 2.0 });
    this.noise(out, { source: 'white', filter: 'highpass', freq: [[0, 2400], [1, 5200]], attack: 0.006, hold: 0.03, release: 0.8, gain: 0.16 });
    this.noise(out, { source: 'white', filter: 'bandpass', q: 5, freq: [[0, 7400], [0.3, 4200], [1, 2400]], attack: 0.03, hold: 0.05, release: 1.0, gain: 1.2 });
    this.tone(out, { freq: [[0, 210], [1, 58]], release: 0.4, gain: 0.3 });
    // Ice forming: a fine, fast crackle on top and a heavier crunch under it.
    this.noise(out, { source: 'crackle', rate: 1.7, filter: 'highpass', freq: 3800, drive: 3, attack: 0.02, hold: 0.3, release: 0.7, gain: 0.4, delay: 0.03 });
    this.noise(out, { source: 'crackle', rate: 0.9, filter: 'bandpass', q: 1, freq: 2200, drive: 3, attack: 0.01, hold: 0.08, release: 0.35, gain: 0.45 });
    // A struck-glass ring under everything, then tinkles as the shards set.
    for (const [f, gain, time] of [[1568, 0.12, 1.3], [2349, 0.09, 1.1], [3136, 0.07, 0.9]] as const) {
      this.tone(out, { freq: f * this.vary(0.004), attack: 0.003, release: time, gain });
    }
    const chimes = [2093, 2637, 3136, 3951, 4699, 5274, 6272, 7040];
    for (let i = 0; i < 14; i++) {
      const f = chimes[Math.floor(Math.random() * chimes.length)]! * this.vary(0.012);
      this.tone(out, { freq: f, attack: 0.002, release: 0.18 + Math.random() * 0.5, gain: 0.06 + Math.random() * 0.08, delay: 0.02 + Math.random() * 0.45 });
    }
  }

  /** Emberstep: the air snaps shut behind you, then you arrive in a puff of flame. */
  blink(at?: V3 | null, gain = 1): void {
    if (!this.live()) return;
    const out = this.voice(at, 0.3, 0.85 * gain, false, undefined, 'teleport');
    this.noise(out, { filter: 'bandpass', q: 2.4, freq: [[0, 420], [1, 5600]], attack: 0.065, swell: true, release: 0.03, gain: 3.0 });
    this.tone(out, { freq: [[0, 80], [1, 240]], attack: 0.065, swell: true, release: 0.03, gain: 0.14 });
    const land = 0.06;
    this.noise(out, { filter: 'lowpass', freq: [[0, 3000], [1, 360]], attack: 0.006, release: 0.45, gain: 1.8, delay: land });
    this.noise(out, { filter: 'bandpass', q: 1, freq: [[0, 1500], [1, 600]], attack: 0.03, release: 0.32, gain: 1.4, delay: land });
    this.tone(out, { freq: [[0, 150], [1, 50]], release: 0.25, gain: 0.26, delay: land });
    this.noise(out, { source: 'crackle', filter: 'highpass', freq: 2200, drive: 3, attack: 0.01, hold: 0.1, release: 0.6, gain: 0.32, delay: land });
  }

  ultReady(): void {
    if (!this.live()) return;
    const out = this.voice(null, 0.35);
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.tone(out, { wave: 'triangle', freq: f, release: 0.6, gain: 0.14, delay: i * 0.085 });
    });
    this.tone(out, { freq: 261.6, attack: 0.05, release: 1.2, gain: 0.1 });
    this.noise(out, { filter: 'bandpass', q: 1.2, freq: [[0, 500], [1, 2400]], attack: 0.3, swell: true, release: 0.4, gain: 0.6 });
  }

  /**
   * The small sound under a team call, heard only by the team: two soft rising notes under a word, a bright
   * drop for a spot marked, and a sharper falling pair for a foe marked.
   */
  callTone(kind: 'word' | 'spot' | 'foe'): void {
    if (!this.live()) return;
    const out = this.voice(null, 0.18);
    if (kind === 'word') {
      [880, 1174.66].forEach((f, i) => this.tone(out, { wave: 'triangle', freq: f, release: 0.24, gain: 0.06, delay: i * 0.07 }));
    } else if (kind === 'spot') {
      this.tone(out, { freq: [[0, 1567.98], [1, 1318.51]], release: 0.38, gain: 0.09 });
      this.tone(out, { wave: 'triangle', freq: 2637.02, release: 0.1, gain: 0.03 });
    } else {
      [1318.51, 987.77].forEach((f, i) => this.tone(out, { wave: 'square', freq: f, release: 0.15, gain: 0.03, soften: 2800, delay: i * 0.09 }));
    }
  }

  /** Cinderfall, choosing where: the staff flares and holds its breath. */
  targetStart(): void {
    if (!this.live()) return;
    const out = this.voice(null, 0.25);
    this.noise(out, { filter: 'bandpass', q: 1.5, freq: [[0, 500], [1, 1900]], attack: 0.14, swell: true, release: 0.22, gain: 1.6 });
    this.tone(out, { wave: 'triangle', freq: [[0, 110], [1, 165]], attack: 0.12, release: 0.3, gain: 0.035, soften: 700 });
    this.noise(out, { source: 'crackle', filter: 'highpass', freq: 2400, drive: 3, attack: 0.05, hold: 0.1, release: 0.3, gain: 0.25 });
  }

  targetCancel(): void {
    if (!this.live()) return;
    const out = this.voice(null, 0.15);
    this.noise(out, { filter: 'bandpass', q: 1.4, freq: [[0, 1600], [1, 380]], attack: 0.01, release: 0.26, gain: 1.4 });
    this.tone(out, { freq: [[0, 160], [1, 80]], release: 0.18, gain: 0.1 });
  }

  /**
   * The Sunhammer on its way down, heard from where it will land: the rush of something very heavy
   * dropping, lower and louder for exactly as long as the fall takes, and gone a breath before the
   * blow so that the blow lands out of quiet. `bright` is for a hammer that has found someone: a
   * thin whistle of light rides over the rush, so the one that will land is heard coming.
   */
  hammerFall(at: V3 | null, seconds: number, gain = 1, bright = false, own = false): void {
    if (!this.live()) return;
    // Light enough that each blow in a run of them still lands out of near quiet.
    const out = this.voice(at, 0.2, (bright ? 0.28 : 0.3) * gain, false, undefined, 'fall', own);
    const rise = Math.max(0.05, seconds - 0.03);
    const k = this.vary(0.05);
    const rush = bright ? 0.7 : 1;
    this.noise(out, { source: 'white', filter: 'bandpass', q: 4, freq: [[0, 2200 * k], [1, 420 * k]], attack: rise, swell: true, release: 0.015, gain: 3 * rush });
    this.noise(out, { source: 'brown', filter: 'lowpass', freq: [[0, 180], [1, 700]], drive: 2, attack: rise, swell: true, release: 0.015, gain: 0.5 });
    this.sample(out, { set: 'whoosh_big', until: rise, gain: 0.6 * rush, rate: 0.75, lowpass: 2400 });
    if (!bright) return;
    // Two whistles a fifth apart, and the lighter air of the hammer's head.
    this.noise(out, { source: 'white', filter: 'bandpass', q: 9, freq: [[0, 6400 * k], [1, 1500 * k]], attack: rise, swell: true, release: 0.015, gain: 2.2 });
    this.noise(out, { source: 'white', filter: 'bandpass', q: 9, freq: [[0, 9600 * k], [1, 2250 * k]], attack: rise, swell: true, release: 0.015, gain: 1.1 });
    this.sample(out, { set: 'whoosh', until: rise, gain: 0.38, rate: 1.1 });
  }

  /**
   * Cinderfall called: a flare from the staff, then the meteor itself, heard from where it will land.
   * A recorded fireball rushes nearer and a howl drops out of the sky, both growing for exactly as
   * long as the fall takes. A breath before the blow everything stops, and the blow lands in that quiet.
   */
  meteorCall(at: V3, delay: number, from?: V3 | null, own = false): void {
    if (!this.live()) return;
    const cast = this.voice(from, 0.35, 0.55, false, undefined, 'cast');
    this.noise(cast, { filter: 'bandpass', q: 1.4, freq: [[0, 380], [1, 2800]], attack: 0.2, swell: true, release: 0.3, gain: 2.0 });
    this.tone(cast, { wave: 'triangle', freq: [[0, 98], [1, 196]], attack: 0.18, release: 0.5, gain: 0.05, soften: 900 });
    this.noise(cast, { source: 'crackle', filter: 'highpass', freq: 2000, drive: 3, attack: 0.1, hold: 0.1, release: 0.5, gain: 0.32 });
    this.play('weight.cinderfallCall', from);
    // It is kept well under the blow it leads up to: the step up at the end is what makes the blow big.
    const fall = this.voice(at, 0.45, 0.3, false, undefined, 'fall', own);
    const rise = Math.max(0.1, delay - 0.06);
    const cut = 0.03;
    // The fireball, slowed until its own swell lasts the whole fall, so its loudest moment is the last.
    this.sample(fall, { set: 'fireball', gain: 1.5, rate: Math.min(1.4, FIREBALL_PEAK / Math.max(0.1, rise - 0.1)), vary: 0, attack: rise * 0.85, length: rise + 0.02 });
    // A blast run backwards: the air rushing in ahead of it over the last second.
    this.sample(fall, { set: 'blast', until: rise, gain: 0.8, rate: 0.75 });
    this.noise(fall, { source: 'brown', filter: 'lowpass', freq: [[0, 220], [1, 1700]], drive: 2.5, attack: rise, swell: true, release: cut, gain: 0.75 });
    // The howl: a whistle that falls faster the nearer it comes, and a second a fifth above it.
    this.noise(fall, { source: 'white', filter: 'bandpass', q: 16, freq: [[0, 4200], [0.55, 2700], [1, 520]], attack: rise, swell: true, release: cut, gain: 7 });
    this.noise(fall, { source: 'white', filter: 'bandpass', q: 14, freq: [[0, 6300], [0.55, 4050], [1, 780]], attack: rise, swell: true, release: cut, gain: 3 });
    this.noise(fall, { filter: 'bandpass', q: 1, freq: [[0, 600], [1, 2200]], attack: rise, swell: true, release: cut, gain: 1.4 });
    this.noise(fall, { source: 'crackle', filter: 'highpass', freq: 1500, drive: 3, attack: rise, swell: true, release: cut, gain: 0.3 });
  }

  /**
   * Cinderfall landing: the biggest sound in the game. Everything else is hushed for a moment as it
   * arrives. A crack of stone, a real blast with a long tail, a drop felt in the chest, the air
   * thrown outward, rubble raining down, and the fire it leaves.
   */
  meteorImpact(at: V3): void {
    if (!this.live()) return;
    const far = this.distance(at);
    this.hush(0.65 * Math.max(0, 1 - far / 50), 0.35, 1.2);
    this.play('weight.cinderfall', at, { great: true });
    const out = this.voice(at, 0.65, 1, true);
    this.noise(out, { source: 'white', filter: 'highpass', freq: 1800, release: 0.12, gain: 0.9 });
    this.tone(out, { freq: [[0, 190], [1, 46]], drive: 1.5, release: 0.3, gain: 0.55 });
    this.tone(out, { freq: [[0, 82], [1, 24]], drive: 1.5, attack: 0.01, hold: 0.12, release: 2.2, gain: 0.6 });
    this.noise(out, { filter: 'lowpass', freq: [[0, 5200], [0.3, 900], [1, 140]], drive: 2.5, attack: 0.004, hold: 0.07, release: 2.0, gain: 0.75 });
    this.noise(out, { filter: 'bandpass', q: 0.6, freq: [[0, 1400], [1, 300]], attack: 0.01, hold: 0.1, release: 1.4, gain: 2.0 });
    this.noise(out, { source: 'brown', filter: 'lowpass', freq: 170, attack: 0.05, hold: 0.35, release: 3.0, gain: 1.0 });
    this.noise(out, { source: 'crackle', rate: 0.55, filter: 'bandpass', q: 0.6, freq: [[0, 1800], [1, 600]], drive: 3, attack: 0.05, hold: 0.45, release: 2.2, gain: 0.45, delay: 0.12 });
    this.noise(out, { source: 'crackle', filter: 'highpass', freq: 2400, drive: 3, attack: 0.05, hold: 0.5, release: 2.4, gain: 0.22, delay: 0.2 });
  }

  // ---------------------------------------------------------------- movement

  /**
   * One footstep. The ground gives it two recorded layers: the scuff or crunch of the sole, and
   * the knock or swish under it. On top goes whatever the walker wears. The player's own steps
   * fall to the left and right in turn; anyone else's come from where their feet are.
   */
  step(t: Tread): void {
    if (!this.live()) return;
    const own = !t.at;
    if (own) this.lastGround = t.ground;
    const weight = t.weight ?? 1;
    const side: Side | undefined = own ? 'own' : t.side;
    const threatLift = side === 'enemy' ? THREAT.enemyFootstepLift : 1;
    const loud = (0.5 + Math.min(1, t.speed) * 0.5) * (t.gain ?? 1) * (0.7 + weight * 0.3) * threatLift;
    const rate = (0.96 + Math.min(1, t.speed) * 0.08) / (0.75 + weight * 0.25);
    let at = t.at;
    if (!at) {
      this.stepSide = -this.stepSide;
      at = { x: this.ear.x + this.ear.rightX * 0.5 * this.stepSide, y: this.ear.y - 1.6, z: this.ear.z + this.ear.rightZ * 0.5 * this.stepSide };
    }
    if (!this.recorded('step_stone', 'step_grass', 'step_wood')) {
      if (own) this.madeUpStep(t.ground, t.speed, at);
      return;
    }
    const threatOpts = { side, key: t.key, presence: side === 'enemy' };
    this.play(`step.${t.ground}`, at, { gain: loud, rate, own, ...threatOpts });
    if (t.gear) this.play(`gear.${t.gear}`, at, { gain: loud * (own ? 1 : 0.8), delay: 0.02, own, ...threatOpts });
    if (weight > 1.3) this.play('step.heavy', at, { gain: loud * (weight - 1), own, ...threatOpts });
  }

  /** The footstep the game made up before it had recordings. It stands in if they cannot be loaded. */
  private madeUpStep(surface: Surface, speedShare: number, at: V3): void {
    const k = this.vary(0.12);
    const loud = 0.5 + speedShare * 0.5;
    const out = this.voice(at, 0.06, 1, false, undefined, 'feet', true);
    if (surface === 'grass' || surface === 'earth' || surface === 'hay') {
      this.noise(out, { filter: 'lowpass', freq: [[0, 1100 * k], [1, 320]], release: 0.13, gain: 0.7 * loud });
      this.noise(out, { source: 'crackle', filter: 'highpass', freq: 3600, drive: 3, release: 0.1, gain: 0.07 * loud });
    } else if (surface === 'stone') {
      this.noise(out, { filter: 'bandpass', q: 1.4, freq: [[0, 1700 * k], [1, 800]], release: 0.09, gain: 0.8 * loud });
      this.tone(out, { freq: [[0, 170 * k], [1, 85]], release: 0.09, gain: 0.1 * loud });
    } else {
      this.tone(out, { wave: 'triangle', freq: [[0, 250 * k], [1, 115]], release: 0.13, gain: 0.16 * loud });
      this.noise(out, { filter: 'lowpass', freq: [[0, 1300], [1, 400]], release: 0.1, gain: 0.6 * loud });
    }
  }

  /** Pushing off the ground: the scuff of a sole and the rustle of clothes. With a place, it is someone else. */
  jump(at?: V3 | null, ground: Surface = this.lastGround, gear?: Gear): void {
    if (!this.live()) return;
    if (this.recorded('step_stone', 'cloth')) {
      this.play(`step.${ground}`, at, { gain: 0.6, rate: 1.12 });
      this.play('jump', at);
      if (gear) this.play(`gear.${gear}`, at, { gain: 0.7 });
      return;
    }
    const out = this.voice(at, 0.05, 1, false, undefined, 'feet');
    this.noise(out, { filter: 'bandpass', q: 1.2, freq: [[0, 520], [1, 1500]], attack: 0.03, release: 0.16, gain: 0.5 });
  }

  /**
   * Coming down. A short hop is little more than a footstep; a long drop is both boots at once,
   * a thump through the body and everything worn shaking. With a place, it is someone else.
   */
  land(speed: number, at?: V3 | null, ground: Surface = this.lastGround, gear?: Gear, weight = 1): void {
    if (!this.live()) return;
    const loud = Math.min(1, speed / 14);
    const heavy = 0.7 + weight * 0.3;
    if (this.recorded('land', 'thump')) {
      this.play(`land.${ground}`, at, { gain: (0.45 + loud * 0.75) * heavy, rate: (1.1 - loud * 0.2) / (0.75 + weight * 0.25) });
      if (gear) this.play(`gear.${gear}`, at, { gain: 0.6 + loud * 0.7, delay: 0.03 });
      return;
    }
    const out = this.voice(at, 0.08, 1, false, undefined, 'feet');
    this.tone(out, { freq: [[0, 150], [1, 52]], release: 0.22, gain: 0.1 + loud * 0.25 });
    this.noise(out, { filter: 'lowpass', freq: [[0, 900], [1, 200]], release: 0.18, gain: 0.4 + loud * 0.8 });
  }

  // ----------------------------------------------------------------- targets

  /** A dummy coming apart: timber cracking, a wooden knock and a burst of straw. Only the player breaks them, so it is theirs. */
  dummyBreak(at: V3): void {
    if (!this.live()) return;
    this.play('break.dummy', at, { own: true });
    const out = this.voice(at, 0.2, this.recorded('break_wood') ? 0.6 : 1, false, undefined, 'break', true);
    this.tone(out, { wave: 'triangle', freq: [[0, 320], [1, 95]], release: 0.2, gain: 0.2 });
    this.noise(out, { filter: 'bandpass', q: 0.8, freq: [[0, 2000], [1, 520]], release: 0.36, gain: 1.0 });
    this.noise(out, { source: 'crackle', rate: 0.8, filter: 'bandpass', q: 0.7, freq: 1500, drive: 3, attack: 0.01, hold: 0.1, release: 0.5, gain: 0.5 });
  }

  dummyReturn(at: V3): void {
    if (!this.live()) return;
    this.play('return.dummy', at, { own: true });
    const out = this.voice(at, 0.15, this.recorded('creak') ? 0.5 : 1, false, undefined, 'return', true);
    this.tone(out, { freq: [[0, 300], [1, 760]], release: 0.18, gain: 0.16 });
    this.noise(out, { filter: 'bandpass', q: 1.5, freq: [[0, 900], [1, 2400]], release: 0.15, gain: 0.5 });
  }

  // ---------------------------------------------------------------- combat & raid cues

  /**
   * Plays an elemental Oath Detonation (`solarOverload`, `shatterWard`, `soulRend`, `cinderBloom`)
   * with anti-fatigue micro-pitch/filter variation and an escalating dry harmonic chime on `uiTactical`.
   */
  playDetonation(kind: DetonationKind, at?: V3 | null, comboIndex?: number): boolean {
    if (!this.live()) return false;
    const now = this.now();
    const af = this.nextAntiFatigue(now, comboIndex);
    const played = this.play(`detonation.${kind}`, at ?? null, {
      great: true,
      own: !at,
      antiFatigue: true,
      combo: af.comboIndex,
    });
    if (!played) return false;
    // Escalating dry harmonic confirmation chime on `uiTactical` so consecutive detonations climb musically.
    const chimeOut = this.voice(null, 0, 1, true, this.mixBus?.uiTactical ?? this.master ?? undefined);
    if (chimeOut) {
      const root = 587.33 * af.harmonicIntervalRatio;
      const chimeGain = 0.06 + af.harmonicChimeGain * 0.12;
      this.tone(chimeOut, { wave: 'triangle', freq: root, attack: 0.004, release: 0.24, gain: chimeGain });
      this.tone(chimeOut, { wave: 'sine', freq: root * 1.5, attack: 0.005, release: 0.28, gain: chimeGain * 0.65, delay: 0.03 });
    }
    return true;
  }

  /**
   * Crisp dry high-priority Oathstep chime routed exclusively into `uiTactical` (zero reverb,
   * never ducked, bypasses world `DAZE` / `slowMo`).
   */
  playOathstep(): boolean {
    if (!this.live()) return false;
    return this.play('oathstep.dodge', null, { great: true, bus: 'uiTactical' });
  }

  /**
   * Unmistakable Stagger Break metallic shatter + heavy sub-bass punch.
   * Sends a crisp dry shatter crest straight into `uiTactical` alongside spatialized shatter weight.
   */
  playStaggerBreak(at?: V3 | null): boolean {
    if (!this.live()) return false;
    const played = this.play('stagger.break', at ?? null, {
      great: true,
      own: !at,
      bus: at ? undefined : 'uiTactical',
    });
    if (!played) return false;
    if (at && this.mixBus) {
      const crest = this.voice(null, 0, 0.9, true, this.mixBus.uiTactical);
      if (crest) {
        this.noise(crest, { source: 'white', filter: 'highpass', freq: [[0, 4400], [1, 2000]], attack: 0.002, release: 0.14, gain: 0.3 });
        this.tone(crest, { wave: 'triangle', freq: [[0, 1760], [1, 1174.66]], attack: 0.002, release: 0.22, gain: 0.14 });
        this.tone(crest, { wave: 'sine', freq: 2349.32, attack: 0.003, release: 0.26, gain: 0.09, delay: 0.025 });
      }
    }
    return true;
  }

  /**
   * High-priority Boss Telegraph / Ember Surge cue routed through `threatBoss` and automatically
   * sidechain-ducking `worldSpatial` and `musicAmbience` by -4.5 dB (35 ms attack, 350 ms release).
   */
  playBossCue(kind: BossCueKind, at?: V3 | null, duckDuration?: number): boolean {
    if (!this.live()) return false;
    const now = this.now();
    const played = this.play(`boss.${kind}`, at ?? null, {
      great: true,
      bus: 'threatBoss',
      side: 'enemy',
      penetrative: true,
    });
    if (!played) return false;
    const hold = duckDuration ?? BOSS_CUE_DUCK[kind];
    this.mixBus?.triggerThreatDuck(now, hold);
    if (!this.offline) {
      this.onHush?.(1 - MIX_BUS.threatDuckGain, hold, MIX_BUS.threatDuckRelease);
    }
    return true;
  }

  /**
   * Synthesizes a stereo HRTF Doppler near-miss whiz-by cue routed into `worldSpatial`.
   */
  playDopplerWhizby(cue: DopplerCue): boolean {
    const ctx = this.ctx;
    const dest = this.mixBus?.worldSpatial ?? this.world ?? this.master;
    if (!ctx || !dest || !this.live()) return false;
    const now = this.now();
    for (const active of this.activeWhizbys) {
      if (active.endTime + 0.05 < now) this.activeWhizbys.delete(active);
    }
    const handle = playWhizby(ctx, dest, cue, { when: now });
    this.activeWhizbys.add(handle);
    this.log?.set('doppler.whizby', (this.log.get('doppler.whizby') ?? 0) + 1);
    return true;
  }

  // ---------------------------------------------------------------- interface

  /**
   * Procedural zero-asset tactile UI & HUD foley (`hover`, `click`, `tab`, `hero-select`,
   * `equip`, `queue`, `ability-ready`, `cooldown-denied`, `unlock`).
   * Synthesized cleanly via Web Audio oscillators/noise directly into dry `uiTactical` so UI cues
   * have zero reverb, bypass world `DAZE` / `slowMo` filters, and require zero audio files on disk.
   */
  uiSound(kind: UiSoundKind): boolean {
    if (!this.live() || !this.master) return false;
    const now = this.now();
    const minGap = kind === 'hover' ? 0.045 : kind === 'cooldown-denied' ? 0.08 : 0.03;
    const prev = this.lastUiSound.get(kind);
    if (prev !== undefined && now - prev < minGap && now >= prev) return false;
    this.lastUiSound.set(kind, now);

    const out = this.voice(null, 0, 1, true, this.mixBus?.uiTactical ?? this.master);
    if (!out) return false;

    switch (kind) {
      case 'hover':
        this.noise(out, { source: 'white', filter: 'highpass', freq: 4200, attack: 0.002, release: 0.018, gain: 0.07 });
        this.tone(out, { wave: 'triangle', freq: [[0, 1380], [1, 1520]], attack: 0.002, release: 0.028, gain: 0.045 });
        break;
      case 'click':
        this.tone(out, { wave: 'sine', freq: [[0, 230], [1, 88]], attack: 0.002, release: 0.055, gain: 0.16 });
        this.tone(out, { wave: 'triangle', freq: [[0, 1680], [1, 1120]], attack: 0.002, release: 0.04, gain: 0.09 });
        this.noise(out, { source: 'white', filter: 'bandpass', q: 1.8, freq: 2600, attack: 0.002, release: 0.024, gain: 0.12 });
        break;
      case 'tab':
        this.noise(out, { source: 'pink', filter: 'bandpass', q: 1.4, freq: [[0, 900], [1, 2300]], attack: 0.008, release: 0.065, gain: 0.15 });
        this.tone(out, { wave: 'triangle', freq: [[0, 740], [1, 987.77]], attack: 0.004, release: 0.085, gain: 0.085 });
        break;
      case 'hero-select':
        this.tone(out, { wave: 'triangle', freq: 220, attack: 0.008, hold: 0.03, release: 0.24, gain: 0.14, soften: 1400 });
        this.tone(out, { wave: 'triangle', freq: 330, attack: 0.01, hold: 0.04, release: 0.28, gain: 0.11, delay: 0.02 });
        this.tone(out, { wave: 'sine', freq: 440, attack: 0.012, hold: 0.05, release: 0.34, gain: 0.1, delay: 0.04 });
        this.tone(out, { wave: 'sine', freq: 1760, attack: 0.003, release: 0.16, gain: 0.055, delay: 0.03 });
        this.noise(out, { source: 'pink', filter: 'bandpass', q: 1.1, freq: [[0, 600], [1, 1800]], attack: 0.02, release: 0.14, gain: 0.16 });
        break;
      case 'equip':
        this.tone(out, { wave: 'triangle', freq: [[0, 520], [1, 410]], attack: 0.002, release: 0.045, gain: 0.12 });
        this.tone(out, { wave: 'triangle', freq: 1046.5, attack: 0.003, release: 0.14, gain: 0.11, delay: 0.04 });
        this.tone(out, { wave: 'sine', freq: 1567.98, attack: 0.003, release: 0.16, gain: 0.065, delay: 0.055 });
        this.noise(out, { source: 'white', filter: 'bandpass', q: 2.2, freq: 3400, attack: 0.002, release: 0.035, gain: 0.14, delay: 0.035 });
        break;
      case 'queue':
        this.tone(out, { wave: 'sawtooth', freq: 146.83, attack: 0.05, hold: 0.16, release: 0.42, gain: 0.1, soften: 520 });
        this.tone(out, { wave: 'triangle', freq: 220, attack: 0.06, hold: 0.18, release: 0.46, gain: 0.11, delay: 0.04, soften: 900 });
        this.tone(out, { wave: 'sine', freq: 293.66, attack: 0.08, hold: 0.16, release: 0.5, gain: 0.09, delay: 0.08 });
        this.noise(out, { source: 'pink', filter: 'bandpass', q: 1.2, freq: [[0, 420], [1, 1400]], attack: 0.12, swell: true, release: 0.25, gain: 0.18 });
        break;
      case 'ability-ready':
        this.tone(out, { wave: 'triangle', freq: 880, attack: 0.004, release: 0.16, gain: 0.09 });
        this.tone(out, { wave: 'sine', freq: 1318.51, attack: 0.004, release: 0.22, gain: 0.085, delay: 0.055 });
        break;
      case 'cooldown-denied':
        this.tone(out, { wave: 'square', freq: 185, attack: 0.003, release: 0.055, gain: 0.07, soften: 620 });
        this.tone(out, { wave: 'square', freq: 140, attack: 0.003, release: 0.075, gain: 0.075, soften: 520, delay: 0.065 });
        break;
      case 'unlock':
        [587.33, 739.99, 880, 1174.66].forEach((freq, i) => {
          this.tone(out, { wave: 'triangle', freq, attack: 0.005, release: 0.36, gain: 0.11, delay: i * 0.065 });
        });
        this.tone(out, { wave: 'sine', freq: 293.66, attack: 0.04, hold: 0.12, release: 0.52, gain: 0.09 });
        this.noise(out, { source: 'white', filter: 'highpass', freq: 3800, attack: 0.08, swell: true, release: 0.22, gain: 0.09, delay: 0.1 });
        break;
    }

    this.log?.set(`uiSound.${kind}`, (this.log.get(`uiSound.${kind}`) ?? 0) + 1);
    return true;
  }

  /** A clear three-note chime, for the menu's "Test sound" button. */
  test(): void {
    this.soon(() => {
      const out = this.voice(null, 0.15);
      [660, 880, 1320].forEach((freq, i) => {
        this.tone(out, { wave: 'triangle', freq, release: 0.32, gain: 0.26, delay: i * 0.13 });
      });
    });
  }
}
