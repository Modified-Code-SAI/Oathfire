// Decides every sound the game makes in answer to what happens in the rules.
//
// The game calls three things here and makes no other sound decisions of its own:
//   handle(ev, ctx)   once for every thing that happened in the rules, from every unit
//   tick(ctx)         after each tick of the rules (footsteps, and sounds that repeat while held)
//   frame(ctx, dt)    every drawn frame (the lance's charge, which follows the player's hand)
//
// What the player does is heard close, with no direction. What anyone else does is heard from
// where it happened, quieter and duller with distance and to the left or right.
//
// The sounds themselves are in `recipes.ts`, named after what happened in the rules, so most of
// this file is a matter of looking up `fire.knife` when a knife is thrown.

import { BODY, DT, HERO_DATA, type HeroId, PYROMANCER, formOf } from '../../sim/data';
import type { WorldView } from '../world';
import type { ObjectiveView } from '../../sim/modes/types';
import type { ProjectileKind, SimEvent, SummonKind, Unit } from '../../sim/types';
import { type V3, aimDir } from '../../sim/vec';
import { CLIMB, type GameAudio, type Struck, THREAT } from './audio';
import type { CryKind } from './voices';
import { CHORUSES, WaysBack, chorusDelay } from '../feel/feel';
import { treadOf } from '../feel/gait';
import { groundAt, groundUnder } from './ground';
import { type Gear, isSound } from './recipes';
import { Ambience, type Cast } from './ambience';
import { DopplerTracker, type TrackedProjectile } from './doppler';

/** The calls the director makes on the sound engine: the engine itself, or something standing in front of it. */
export type DirectorAudio = Pick<
  GameAudio,
  | 'play' | 'step' | 'cry' | 'speak' | 'wantVoice' | 'wantCalls' | 'chargeStart' | 'chargeSet' | 'chargeStop' | 'bolt' | 'boltImpact' | 'hurt'
  | 'struck' | 'confirm' | 'dummyBreak' | 'dummyReturn' | 'blink' | 'ultReady' | 'lance' | 'frost' | 'targetStart'
  | 'targetCancel' | 'meteorCall' | 'meteorImpact' | 'hammerFall' | 'jump' | 'land' | 'surround' | 'room' | 'indoors'
  | 'daze'
> &
  Partial<
    Pick<
      GameAudio,
      | 'duckForThreat'
      | 'shieldBreak'
      | 'healSwell'
      | 'beginOcclusionFrame'
      | 'setSlowMo'
      | 'uiSound'
      | 'playDopplerWhizby'
      | 'playDetonation'
      | 'playOathstep'
      | 'playStaggerBreak'
      | 'playBossCue'
    >
  >;

export interface SoundContext {
  sim: WorldView;
  /** The player's own unit. */
  me: Unit;
  /** Where the player hears from, when it is not their own head: the eye of a team mate watched, or of a replay. */
  ear?: V3 | null;
  /** The objective as it stands, in a match played for one: its fires and its cart are heard where they are. */
  goal?: ObjectiveView | null;
}

/** What each hero wears, which is heard in their steps, their landings and their fall. */
const GEAR: Record<HeroId, Exclude<Gear, 'bone'>> = {
  warrior: 'plate',
  templar: 'plate',
  pyromancer: 'cloth',
  necromancer: 'cloth',
  rogue: 'leather',
  druid: 'leather',
  cleric: 'cloth',
  shaman: 'leather',
};

/** Birdsong: seconds between one song and the next, how far off in metres, and how high up in the trees. */
const BIRDS = { every: [6, 12] as const, far: [9, 15] as const, up: 5 };

/** Metres of ground covered between one footfall and the next, at a run. */
const STRIDE = 2.3;

/** How loud the ground answers each kind of shot that reaches it. */
const SHOT_WEIGHT: Record<string, number> = {
  hurledAxe: 0.9,
  marrowLance: 0.6,
  knife: 0.4,
  venomBlade: 0.4,
  thorn: 0.35,
  rebuke: 0.5,
  skyfork: 0.5,
  returningAxe: 0.8,
  sparkFan: 0.3,
  thrownRing: 0.3,
  lingeringCinder: 0.4,
  hatchet: 0.55,
  noonstar: 0.8,
  knucklebone: 0.3,
  corpseCandle: 0.3,
  barbedKnife: 0.4,
  hemlockFlask: 0.3,
  giftBlade: 0.4,
  longthorn: 0.5,
  tithe: 0.45,
};

/**
 * Things that sound as something else in the book does. The knives of a Parting Gift are the
 * blades of her fan; every cat of the druid's claws alike and every bear swipes alike; the
 * templar's other walls are struck, ended and broken as her Lightwall is; and the necromancer's
 * other dead fall apart as his thralls do.
 */
const SHOT_AS: Record<string, string> = { giftBlade: 'venomBlade' };
const MELEE_AS: Record<string, string> = { stalkingCat: 'direCat', boundingCat: 'direCat', denkeeper: 'elderbear', redmaw: 'elderbear' };
const WALL_AS: Record<string, string> = { rollingDawn: 'lightwall', curtainOfDay: 'lightwall' };
const ENDS_AS: Partial<Record<SummonKind, string>> = { rusher: 'thrall', boneThane: 'thrall', tideThrall: 'thrall' };

/**
 * A foe's shot that flies past the player's head without striking them is heard going by: a rush of air that swells as
 * it nears and falls in pitch as it passes, from the side it passed on, and close. Each shot is heard once, as it is
 * about to pass within `near` metres of the ear, `swell` seconds ahead of its nearest so that the rush peaks as it goes
 * by; one passing within `body` metres more than both sizes of the middle of the body, at body height, will strike or
 * all but strike, and is heard as that instead. Full loudness at `close` metres or nearer, `faint` at `near`. A shot
 * is looked ahead for only `ahead` seconds, so one that turns or falls is judged on the way it is going at the last.
 */
export const FLYBY = { near: 3, close: 0.8, faint: 0.4, body: 0.35, ahead: 0.2, swell: 0.08 } as const;

/** What each shot sounds like going by. */
const FLYBY_AS: Record<ProjectileKind, string> = {
  knife: 'blade', venomBlade: 'blade', barbedKnife: 'blade', giftBlade: 'blade', thorn: 'blade', longthorn: 'blade',
  hurledAxe: 'spin', returningAxe: 'spin', hatchet: 'spin', thrownRing: 'spin',
  cinderBolt: 'fire', lingeringCinder: 'fire', sparkFan: 'fire',
  marrowLance: 'bone', knucklebone: 'bone', corpseCandle: 'bone',
  rebuke: 'light', tithe: 'light', noonstar: 'light',
  skyfork: 'arc',
  hemlockFlask: 'flask',
};

/** Summoned things made of bone, for what a blow on them sounds like. The rest are wood. */
const BONE = new Set<SummonKind>(['thrall', 'ossuaryGiant', 'rusher', 'boneThane', 'tideThrall']);

/**
 * How loud a deed is by whose it is. The player's own are heard in full. An enemy's are a little
 * softer, and a friend's softer still: in a fight of ten, the player needs to hear what they are
 * doing and what is coming at them before anything else.
 */
const LOUD = { me: 1, foe: 0.6, friend: 0.35 } as const;

/** Blows traded between two other heroes are background to the player's own fight. */
const BYSTANDER = 0.3;

/** The great abilities, which everyone should hear whoever uses them. */
const GREAT = new Set([
  'avalanche', 'aegis', 'ossuaryGiant', 'chorusOfDawn', 'thunderheadTotem', 'elderbear', 'cinderfall', 'riftcleave', 'emberRain', 'starfallRide', 'unbroken',
  'suncrowned', 'curtainOfDay', 'bonetide', 'paleAcre', 'hundredKnives', 'moonlessHour', 'denkeeper', 'redmaw', 'dirgeOfDusk', 'anoint', 'walkingStorm', 'deepwellTotem',
]);

/** Damage that comes in a steady drip. Each drop is a small sound, not a blow. */
const DRIP = new Set([
  'venom', 'sunward', 'witheringGrasp', 'thunderhead', 'kilnbreath',
  'pilgrimsHalo', 'scouringLight', 'paleAcre', 'bleed', 'hemlock', 'strewnCaltrops', 'briarPatch', 'reproach', 'stormleash', 'walkingStorm',
]);

/**
 * Lingering Cinder hurts twice under the one name: the bolt, which is a blow, and the ground it
 * leaves burning, which drips. Anything this small is a lick of the fire.
 */
const BURN_DROP = PYROMANCER.lingeringCinder.burnDamage * 1.5;

/**
 * The player's own blows from the sky are heard as if no farther off than this, in metres, however
 * far away they land. So is the moment the player's own circle, patch or totem is set down (`placed`), wherever
 * they put it; what it does after is heard from where it stands. A hammer called down on someone forty metres off would otherwise reach the
 * player as a faint, dull knock, and the player's own meteor as a distant bump: the reward for
 * landing them has to arrive whole. Anyone else's are heard from where they truly fall.
 */
const OWN_REACH = { sunhammer: 8, cinderfall: 9, fire: 12, placed: 5 } as const;

/** Seconds within which one landed hammer follows another for the two to count as a run. */
const RUN = 1.1;

/** How much lower each hammer in a run lands than the one before, so that a run is heard getting heavier. */
const DEEPEN = [1, 0.94, 0.89, 0.84, 0.8, 0.76] as const;

/** The notes a chorus rings on the friends it reaches, nearest first: up a major chord and on to the octave. */
const CHORD = CLIMB;

/**
 * Blows that have a landed sound of their own, and how much of the bright tick in the player's
 * general "that landed" each keeps. The tick made a heavy blow sound small, so two of them leave it
 * off; the hammer keeps half of it, under the ring of its own reward.
 */
const OWN_LANDED: Record<string, number> = { sunhammer: 0.5, cinderBolt: 0, radiantRebuff: 0 };

/** The pyromancer's lesser blasts, which tell the player how many each one caught as the meteor does. */
const FIRE_STRIKES = new Set(['ember', 'starfallRide', 'scorchedExit']);

/** Seconds between the sounds of something held, such as the necromancer's grasp. */
const PULSE = 0.9;

/**
 * How the heroes' spoken lines are heard. Anyone near hears a hero call out their ultimate, an enemy's the
 * loudest, as warning. Only the player hears their own ultimate is ready, and their own word on a defeat,
 * now and then rather than every time. A hero's last words are heard close by.
 */
const SPEECH = {
  /** Metres beyond which another hero's ultimate call is not heard. */
  callReach: 45,
  /** How loud another hero's ultimate call is: an enemy's, and a friend's. */
  foeCall: 1.8,
  friendCall: 0.9,
  /** Metres beyond which another hero's last words are not heard, and how loud they are: softer than a call. */
  fallReach: 18,
  fallGain: 0.6,
  /** The chance the player says something on a defeat, and the seconds before they can again. */
  boast: 0.6,
  boastGap: 6,
};

/**
 * When heroes cry out. A blow that takes `hurtShare` of the player's health or more draws a cry from them,
 * and `foeShare` from anyone else near enough to hear. A blow of `sharpShare` or more does so even soon after
 * the last. Each speaker waits `gap` seconds between cries, and longer for the player's own (`ownGap`) so
 * their own voice is not in their ear all fight. Burning, poison and the like never do, nor the blow that
 * fells someone: their last words are said instead.
 */
const CRIES = {
  hurtShare: 0.07,
  foeShare: 0.12,
  sharpShare: 0.25,
  ownGap: 1.2,
  gap: 1.6,
  /** Metres within which another hero's cry of pain is heard, and their grunt of effort. */
  reach: 28,
  effortReach: 18,
  /** Seconds a speaker waits after any cry before a grunt at a swing or a throw, which come often. */
  routineGap: 4,
  /** How loud: the player's own, a foe's (louder when the player struck them) and a friend's. */
  own: 0.75,
  foe: 0.7,
  struck: 1,
  friend: 0.5,
  /** The chance of a grunt with each swing of a weapon in `SWINGS`, and with each throw in `THROWS`. */
  swing: 0.35,
  throw: 0.12,
  /** The chance of a grunt on a second jump made in the air. Only the player's own. */
  airJump: 0.5,
  /** Metres a pull-up must climb before it takes a grunt. */
  climb: 1,
};

/** Moves a hero throws their whole body into: charges, leaps, dashes and shoves. A grunt every time. */
const EFFORTS = new Set([
  'bullRush', 'breakthrough', 'vaultingRush', 'radiantRebuff', 'gildedWake', 'runThrough', 'partingGift',
  'galeleap', 'squall', 'wingedVow', 'loneWing',
]);
/** Swings of a heavy or quick weapon, and throws of a heavy one: a grunt now and then. */
const SWINGS = new Set(['tollingMace', 'knifework', 'whipvine']);
const THROWS = new Set(['hurledAxe', 'returningAxe', 'noonstar']);
/** Shapes that make no human sound: a beast has its own voice, mist has none, and a hidden hero keeps quiet. */
const SILENT_STANCES = new Set(['cat', 'bear', 'mist', 'veiled']);

export class SoundDirector {
  /** How far each walker has gone since their last footfall. */
  private readonly strides = new Map<number, number>();
  /** True once the eye's stride counts the player's own footfalls. */
  private eyeSteps = false;
  /** The form each hero is in, to know which one they are leaving. */
  private readonly stances = new Map<number, string>();
  /** Things held: who is holding, what, and the tick of the next sound. */
  private readonly held = new Map<number, { ability: string; next: number }>();
  /** Where each standing barrier and each summoned thing is, since the rules forget them the moment they end. */
  private readonly barriers = new Map<number, { kind: string; pos: V3; owner: number }>();
  private readonly summons = new Map<number, { kind: SummonKind; owner: number; pos: V3 }>();
  /** Who loosed each shot still in the air. */
  private readonly shots = new Map<number, number>();
  /** The foes' shots already heard going by, kept until they are gone. */
  private readonly passed = new Set<number>();
  /** Whether the player was stunned at the last tick, and so is hearing the world dull. */
  private dazed = false;
  /** Who was cleansed, and in which tick: a Chorus of Dawn cleanses every friend it reaches just before it is let go. */
  private readonly cleansed: { unit: number; tick: number }[] = [];
  /** Lances of bone in the air, by the shot's id: how many bodies each has gone through. */
  private readonly pierced = new Map<number, number>();
  /** A Skyfork's jumps in one tick: each cracks a beat after the last and a step higher, so the chain is heard going out. */
  private readonly chain = { unit: -1, tick: -1, count: 0 };
  /** Seconds until the next birdsong. */
  private birdsIn = 3;
  /** Heroes in the air on a Starfall Ride, whose landing is told by the blast and not by a blink. */
  private readonly riders = new Set<number>();
  /** Steps through space, to hear one that goes back the way it came. */
  private readonly ways = new WaysBack();
  /** Who called each blow still falling out of the sky, and at whom, if it was sent at someone. */
  private readonly strikes = new Map<number, { unit: number; target?: number }>();
  /** The player's unbroken run of landed hammers: how many, and the tick of the last. */
  private readonly run = { count: 0, tick: -1 };
  /** The player's elimination streak within the multikill window (8 s), for ascending defeat chimes. */
  private readonly killStreak = { count: 0, tick: -1 };
  /** Each hero's ultimate meter last tick, and who they were, to hear the ultimate being used. */
  private readonly ults = new Map<number, { hero: HeroId; ult: number }>();
  /** The tick the player last spoke on a defeat. */
  private boasted = -1e9;
  /** The tick of each speaker's last cry. */
  private readonly cried = new Map<number, number>();
  /**
   * True while the event being told is the player's own business: something they did, or something done to them. Its
   * sounds are then never part of the fight around them, which the engine keeps in its place (`FOCUS` in audio.ts).
   */
  private own = false;

  /** The map's own sound: its air, river, fire bowls, mill, bell and echo. */
  private readonly ambience = new Ambience();
  private readonly eyes = { x: 0, y: 0, z: 0 };
  /** Hostile projectile near-miss HRTF stereo Doppler whiz-by tracker. */
  private readonly doppler = new DopplerTracker();
  private dopplerClock = 0;

  constructor(private readonly audio: DirectorAudio) {}

  /** Forgets everything held from the last sitting of play. */
  reset(): void {
    this.strides.clear();
    this.stances.clear();
    this.held.clear();
    this.barriers.clear();
    this.summons.clear();
    this.shots.clear();
    this.passed.clear();
    this.doppler.reset();
    this.dopplerClock = 0;
    if (this.dazed) this.audio.daze(false);
    this.dazed = false;
    this.pierced.clear();
    this.cleansed.length = 0;
    this.riders.clear();
    this.ways.clear();
    this.strikes.clear();
    this.run.count = 0;
    this.run.tick = -1;
    this.killStreak.count = 0;
    this.killStreak.tick = -1;
    this.ults.clear();
    this.boasted = -1e9;
    this.cried.clear();
    this.audio.chargeStop();
  }

  // ------------------------------------------------------------------ helpers

  /** Where a unit's sound comes from: nowhere for the player, the middle of the body for anyone else. */
  private from(u: Unit | undefined, ctx: SoundContext): V3 | null {
    if (!u || u.id === ctx.me.id) return null;
    return { x: u.pos.x, y: u.pos.y + u.height * 0.5, z: u.pos.z };
  }

  /**
   * A chorus rings out on every friend it reaches as it arrives, the nearest first, a step higher each: the one who
   * sang it hears all of them, as a tally, and anyone else hears each where it lands.
   */
  private chorus(caster: number, from: V3, ctx: SoundContext): void {
    const { sim, me } = ctx;
    const reached = this.cleansed.filter((c) => c.tick === sim.tick && c.unit !== caster);
    this.cleansed.length = 0;
    const own = caster === me.id;
    const friends = reached
      .map((c) => sim.unit(c.unit))
      .filter((u): u is Unit => u !== undefined)
      .map((u) => ({ u, d: Math.hypot(u.pos.x - from.x, u.pos.y - from.y, u.pos.z - from.z) }))
      .sort((a, b) => a.d - b.d);
    friends.forEach(({ u, d }, i) => {
      const at = own || u.id === me.id ? null : this.from(u, ctx);
      this.say('reach.chorusOfDawn', at, { delay: chorusDelay(d) + 0.05, rate: CHORD[Math.min(i, CHORD.length - 1)], gain: own ? 0.8 : u.id === me.id ? 1 : 0.6 });
    });
  }

  /**
   * A lance of bone that goes through one body and on into the next cracks as it breaks through, a step higher
   * for every body after the first.
   */
  private runThrough(projectile: number, at: V3 | null, gain: number): void {
    const bodies = (this.pierced.get(projectile) ?? 0) + 1;
    this.pierced.delete(projectile);
    this.pierced.set(projectile, bodies);
    // Only the last few shots are worth remembering.
    if (this.pierced.size > 16) this.pierced.delete(this.pierced.keys().next().value!);
    if (bodies >= 2) this.say('skewer.marrowLance', at, { gain, rate: 1 + 0.09 * Math.min(4, bodies - 2) });
  }

  /** Plays the sound of this name if the book has one. */
  private say(name: string, at: V3 | null, o?: { gain?: number; rate?: number; delay?: number }): boolean {
    return isSound(name) && this.audio.play(name, at, this.own ? { ...o, own: true } : o);
  }

  /** True if an event is the player's own business: their deed, or one done to them (see `own`). */
  private owns(ev: SimEvent, ctx: SoundContext): boolean {
    const me = ctx.me.id;
    switch (ev.type) {
      case 'impact':
        return ev.hitUnit === me || this.mine(this.shots.get(ev.projectile) ?? null, ctx);
      case 'damage':
        return ev.target === me || this.mine(ev.source, ctx);
      case 'death':
        return ev.unit === me || this.mine(ev.killer, ctx);
      case 'zone':
      case 'barrier':
      case 'summon':
        return this.mine(ev.owner, ctx);
      case 'barrierHit':
        return this.barriers.get(ev.barrier)?.owner === me || this.mine(ev.source, ctx);
      case 'barrierEnd':
        return this.mine(this.barriers.get(ev.barrier)?.owner ?? null, ctx);
      case 'summonEnd':
        return this.mine(this.summons.get(ev.unit)?.owner ?? null, ctx);
      case 'strikeLand': {
        const strike = this.strikes.get(ev.strike);
        return this.mine(strike?.unit ?? null, ctx) || (ev.hits > 0 && strike?.target === me);
      }
      case 'strikeCall':
        return this.mine(ev.unit, ctx) || ev.target === me;
      // Told only when they are the player's own.
      case 'heal':
      case 'shield':
      case 'immune':
        return true;
      default:
        return 'unit' in ev && this.mine(ev.unit, ctx);
    }
  }

  private gearOf(u: Unit): Gear | undefined {
    if (u.hero) return u.hero.stance === 'cat' || u.hero.stance === 'bear' ? undefined : GEAR[u.hero.heroId];
    if (u.summon?.walks) return 'bone';
    return undefined;
  }

  /** What a blow on this unit sounds like. A summoned thing struck down is already gone from the rules, so it is looked up here. */
  private fleshOf(id: number, u: Unit | undefined): Struck | null {
    const summoned = u?.summon?.kind ?? this.summons.get(id)?.kind;
    if (summoned) return BONE.has(summoned) ? 'bone' : 'wood';
    if (!u) return null;
    if (u.dummy) return 'straw';
    if (u.hero && GEAR[u.hero.heroId] === 'plate' && (u.hero.stance === '' || u.hero.stance === 'shield')) return 'plate';
    return 'flesh';
  }

  /** Where something set down is heard from: the player's own brought in close, anyone else's where it is. */
  private placed(pos: V3, owner: number | null, ctx: SoundContext): V3 {
    return this.mine(owner, ctx) ? this.near(pos, ctx, OWN_REACH.placed) : pos;
  }

  /** A place brought in towards the player along the same line, until it is no farther off than `most` metres. */
  private near(pos: V3, ctx: SoundContext, most: number): V3 {
    const { me } = ctx;
    const head = me.pos.y + me.height * 0.9;
    const dx = pos.x - me.pos.x, dy = pos.y - head, dz = pos.z - me.pos.z;
    const far = Math.hypot(dx, dy, dz);
    if (far <= most) return pos;
    const k = most / far;
    return { x: me.pos.x + dx * k, y: head + dy * k, z: me.pos.z + dz * k };
  }

  /**
   * Tells the player how many enemies one of their blasts of fire caught: a tick for each, climbing.
   * `after` holds them back until the blast itself has had its say.
   */
  private seared(hits: number, after: number): void {
    for (let i = 0; i < Math.min(hits, CLIMB.length); i++) this.audio.play('confirm.seared', null, { great: true, delay: after + i * 0.09, pitch: CLIMB[i] });
  }

  /** Metres from the player to a place. */
  private far(at: V3, ctx: SoundContext): number {
    const { me } = ctx;
    return Math.hypot(at.x - me.pos.x, at.y - me.pos.y, at.z - me.pos.z);
  }

  /**
   * Fetches a hero's voice the first time they are seen (with their calls to the team, for the player's own
   * team), and has them call out their ultimate as they use it: a meter that was full and is suddenly far lower
   * has just been spent.
   */
  private voiced(u: Unit, ctx: SoundContext): void {
    const h = u.hero!;
    this.audio.wantVoice(h.heroId, h.body);
    if (!ctx.sim.isEnemy(ctx.me, u)) this.audio.wantCalls(h.heroId, h.body);
    const before = this.ults.get(u.id);
    this.ults.set(u.id, { hero: h.heroId, ult: h.ult });
    if (!before || before.hero !== h.heroId || before.ult < 99.5 || h.ult > before.ult - 30 || !u.alive) return;
    const { me, sim } = ctx;
    const own = u.id === me.id;
    const at = this.from(u, ctx);
    if (at && this.far(at, ctx) > SPEECH.callReach) return;
    const foe = sim.isEnemy(me, u);
    const gain = own ? 1 : foe ? SPEECH.foeCall : SPEECH.friendCall;
    const side = own ? 'own' : foe ? 'enemy' : 'ally';
    this.audio.speak(u.id, h.heroId, h.body, 'ult', at, {
      form: formOf(h.heroId, 'ult', h.build),
      gain,
      great: true,
      hush: own ? 0.2 : 0.12,
      side,
      penetrative: foe,
    });
    if (foe && !own) this.audio.duckForThreat?.(THREAT.ultDuckHold, THREAT.ultDuckDb);
  }

  /** A hero's last words as they fall, and the player's word when they defeat an enemy hero. */
  private spoken(ev: Extract<SimEvent, { type: 'death' }>, unit: Unit | undefined, ctx: SoundContext): void {
    const { me, sim } = ctx;
    if (!unit?.hero) return;
    const own = ev.unit === me.id;
    const at = this.from(unit, ctx);
    if (own || (at && this.far(at, ctx) <= SPEECH.fallReach)) {
      const side = own ? 'own' : sim.isEnemy(me, unit) ? 'enemy' : 'ally';
      this.audio.speak(unit.id, unit.hero.heroId, unit.hero.body, 'fall', at, { gain: own ? 1 : SPEECH.fallGain, delay: 0.15, side });
    }
    if (own || !me.hero || !me.alive || !this.mine(ev.killer, ctx) || !sim.isEnemy(me, unit)) return;
    if (sim.tick - this.boasted < SPEECH.boastGap / DT || Math.random() >= SPEECH.boast) return;
    if (this.audio.speak(me.id, me.hero.heroId, me.hero.body, 'defeat', null, { delay: 0.45 })) this.boasted = sim.tick;
  }

  /**
   * A hero cries out, in pain or with effort, if they can: a hero in their own shape and in plain sight
   * (`SILENT_STANCES`), near enough to hear, and not too soon after their last cry. `sharp` lets a hard enough blow
   * through sooner, and `routine` holds a grunt at an everyday swing or throw back longer. `gain` is how loud
   * another hero's is.
   */
  private cry(u: Unit | undefined, kind: CryKind, ctx: SoundContext, gain: number, o: { sharp?: boolean; routine?: boolean } = {}): void {
    const h = u?.hero;
    if (!u || !h || !u.alive || SILENT_STANCES.has(h.stance)) return;
    const { sim, me } = ctx;
    const own = u.id === me.id;
    const at = this.from(u, ctx);
    if (at && this.far(at, ctx) > (kind === 'hurt' ? CRIES.reach : CRIES.effortReach)) return;
    const gap = o.sharp ? 0.4 : o.routine ? CRIES.routineGap : own ? CRIES.ownGap : CRIES.gap;
    if (sim.tick - (this.cried.get(u.id) ?? -1e9) < gap / DT) return;
    if (this.audio.cry(u.id, h.heroId, h.body, kind, at, { gain: own ? CRIES.own : gain })) this.cried.set(u.id, sim.tick);
  }

  /** A hero's cry at a blow that took a good share of their health. */
  private hurtCry(ev: Extract<SimEvent, { type: 'damage' }>, target: Unit | undefined, drip: boolean, ctx: SoundContext): void {
    if (drip || ev.killed || !target?.hero) return;
    const { sim, me } = ctx;
    const share = (ev.amount - ev.absorbed) / target.maxHp;
    const own = target.id === me.id;
    if (share < (own ? CRIES.hurtShare : CRIES.foeShare)) return;
    const gain = !sim.isEnemy(me, target) ? CRIES.friend : this.mine(ev.source, ctx) ? CRIES.struck : CRIES.foe;
    this.cry(target, 'hurt', ctx, gain, { sharp: share >= CRIES.sharpShare });
  }

  /** How loud another hero's grunt of effort is: a foe's as their cry, a friend's softer. */
  private effortGain(u: Unit | undefined, ctx: SoundContext): number {
    return u && ctx.sim.isEnemy(ctx.me, u) ? CRIES.foe : CRIES.friend;
  }

  /** True if this unit's deeds count as the player's own: the player, or something the player summoned. */
  private mine(id: number | null, ctx: SoundContext): boolean {
    if (id === null) return false;
    if (id === ctx.me.id) return true;
    return (ctx.sim.unit(id)?.summon?.owner ?? this.summons.get(id)?.owner) === ctx.me.id;
  }

  /** How loud to play something a unit did, by whether it is the player, a foe or a friend. */
  private loud(id: number | null, ctx: SoundContext, ability = ''): number {
    if (GREAT.has(ability) || this.mine(id, ctx)) return 1;
    const unit = id === null ? undefined : ctx.sim.unit(id);
    return unit && !ctx.sim.isEnemy(ctx.me, unit) ? LOUD.friend : LOUD.foe;
  }

  // ------------------------------------------------------------------- events

  handle(ev: SimEvent, ctx: SoundContext): void {
    this.own = this.owns(ev, ctx);
    try {
      this.told(ev, ctx);
    } finally {
      this.own = false;
    }
  }

  private told(ev: SimEvent, ctx: SoundContext): void {
    const { audio, own } = this;
    const { sim, me } = ctx;
    switch (ev.type) {
      case 'fire': {
        const at = ev.unit === me.id ? null : ev.origin;
        this.shots.set(ev.projectile, ev.unit);
        if (ev.ability === 'cinderBolt') audio.bolt(at, this.loud(ev.unit, ctx));
        else this.say(`fire.${SHOT_AS[ev.ability] ?? ev.ability}`, at, { gain: this.loud(ev.unit, ctx) });
        if (THROWS.has(ev.ability) && Math.random() < CRIES.throw) this.cry(sim.unit(ev.unit), 'effort', ctx, this.effortGain(sim.unit(ev.unit), ctx), { routine: true });
        break;
      }
      case 'impact': {
        const on = ev.hitUnit !== null ? 'body' : groundAt(sim.map, ev.pos.x, ev.pos.y, ev.pos.z);
        // A shot that lands on the player is theirs to hear in full, whoever loosed it.
        const gain = ev.hitUnit === me.id ? 1 : this.loud(this.shots.get(ev.projectile) ?? null, ctx);
        this.shots.delete(ev.projectile);
        const shot = SHOT_AS[ev.kind] ?? ev.kind;
        if (ev.kind === 'cinderBolt') {
          audio.boltImpact(ev.pos, on ?? undefined, gain, own);
        } else if (on === 'body') {
          this.say(`flesh.${shot}`, ev.hitUnit === me.id ? null : ev.pos, { gain });
          if (ev.kind === 'marrowLance') this.runThrough(ev.projectile, ev.hitUnit === me.id ? null : ev.pos, gain);
        } else if (on) {
          this.say(`impact.${shot}`, ev.pos, { gain });
          audio.play(`ground.${on}`, ev.pos, { gain: (SHOT_WEIGHT[ev.kind] ?? 0.5) * gain, delay: 0.01, own });
        }
        break;
      }
      case 'damage': {
        const target = sim.unit(ev.target);
        const warded = ev.amount > 0 ? ev.absorbed / ev.amount : 0;
        // Burning ground, and the trail of an Emberstep, which burns the same way.
        const burn = (ev.ability === 'lingeringCinder' || ev.ability === 'emberstep') && ev.amount <= BURN_DROP;
        const drip = burn || DRIP.has(ev.ability);
        if (ev.target === me.id) {
          audio.hurt(drip ? ev.amount * 0.5 : ev.amount, warded);
        } else {
          const on = this.fleshOf(ev.target, target);
          const soft = (drip ? 0.5 : 1) * (this.mine(ev.source, ctx) ? 1 : BYSTANDER);
          if (on && !this.say(burn ? 'struck.cinderPatch' : `struck.${ev.ability}`, ev.pos, { gain: soft })) {
            audio.struck(ev.pos, warded > 0.6 ? 'ward' : on, ev.amount, soft, own);
          }
        }
        if (this.mine(ev.source, ctx) && ev.target !== me.id) {
          let streak: number | undefined;
          if (ev.killed) {
            const chained = this.killStreak.tick >= 0 && sim.tick - this.killStreak.tick <= 8 / DT;
            this.killStreak.count = chained ? this.killStreak.count + 1 : 1;
            this.killStreak.tick = sim.tick;
            streak = this.killStreak.count;
          }
          const confirmOpts = ev.killed || ev.amount >= 450 ? { crit: ev.amount >= 450, streak } : undefined;
          if (audio.confirm(ev.killed, ev.amount, warded, OWN_LANDED[ev.ability] ?? 1, confirmOpts) && ev.ability === 'cinderBolt') {
            audio.play('confirm.cinderBolt', null, { great: true });
          }
        }
        // Personal ward/shield shattered on this blow: ring a crisp crystalline break chime.
        if (ev.absorbed > 0 && target && target.shield <= 0 && (this.mine(ev.source, ctx) || ev.target === me.id)) {
          audio.shieldBreak?.(ev.target === me.id ? null : ev.pos, this.mine(ev.source, ctx) || ev.target === me.id);
        }
        // A foe drained dry: the last of them is drunk down in one long draught.
        if (ev.killed && ev.ability === 'witheringGrasp') this.say('drink.witheringGrasp', this.from(sim.unit(ev.source), ctx), { gain: this.mine(ev.source, ctx) ? 1 : 0.8 });
        this.hurtCry(ev, target, drip, ctx);
        break;
      }
      case 'heal': {
        // The grasp heals its own caster with every drop, which its own sound already tells.
        if (ev.ability === 'witheringGrasp') break;
        // Only the player's own mending is told: their being healed, or their healing someone.
        const target = sim.unit(ev.target);
        if (target && (ev.target === me.id || this.mine(ev.source, ctx))) {
          const at = this.from(target, ctx);
          audio.play('heal', at, { own });
          audio.healSwell?.(ev.amount, at, own);
        }
        break;
      }
      case 'shield': {
        const target = sim.unit(ev.target);
        if (target && (ev.target === me.id || this.mine(ev.source, ctx))) audio.play('ward', this.from(target, ctx), { own });
        break;
      }
      case 'immune': {
        // Heard by whoever was struck, whoever struck, and whoever's dome turned the blow aside.
        const kept = sim.unit(ev.target)?.effects.some((e) => e.kind === 'immune' && e.ability === 'aegis' && e.source === me.id) ?? false;
        if (ev.target === me.id || kept || this.mine(ev.source, ctx)) audio.play('immune', ev.target === me.id ? null : ev.pos, { own });
        break;
      }
      case 'death': {
        const unit = sim.unit(ev.unit);
        this.held.delete(ev.unit);
        this.riders.delete(ev.unit);
        if (ev.unit === me.id) {
          this.killStreak.count = 0;
          this.killStreak.tick = -1;
        }
        // A fall off Vowbridge into the river ends in a splash, not a body hitting the ground.
        const river = !!sim.map?.deadlyFall && ev.pos.y < sim.map.killY + 0.05;
        if (unit?.dummy) audio.dummyBreak(ev.pos);
        else if (ev.unit === me.id) {
          audio.play('death.me');
          if (river) audio.play('splash.fall');
        } else if (unit?.hero) audio.play(river ? 'splash.fall' : `death.${GEAR[unit.hero.heroId]}`, ev.pos, { own });
        this.spoken(ev, unit, ctx);
        break;
      }
      case 'respawn': {
        const unit = sim.unit(ev.unit);
        this.stances.delete(ev.unit);
        if (unit?.dummy) audio.dummyReturn(unit.pos);
        else if (ev.unit === me.id) audio.play('respawn.me');
        else if (unit) audio.play('respawn', this.from(unit, ctx));
        break;
      }
      case 'frozen': {
        const unit = sim.unit(ev.unit);
        if (unit && !this.say(`frozen.${ev.ability}`, this.from(unit, ctx))) audio.play('frozen.frostRing', this.from(unit, ctx), { own });
        break;
      }
      case 'stun':
      case 'knock':
      case 'cleanse': {
        const unit = sim.unit(ev.unit);
        if (ev.type === 'cleanse') {
          if (this.cleansed.length >= 16) this.cleansed.shift();
          this.cleansed.push({ unit: ev.unit, tick: sim.tick });
        }
        if (unit) audio.play(ev.type, this.from(unit, ctx), { gain: ev.unit === me.id ? 1 : 0.5, own });
        break;
      }
      case 'cast': {
        const unit = sim.unit(ev.unit);
        // The player's own Radiant Rebuff clears a space for itself, as the push does.
        if (ev.ability === 'radiantRebuff' && ev.unit === me.id) audio.play('cast.radiantRebuff', this.from(unit, ctx), { great: true, hush: 0.4 });
        else this.say(`cast.${ev.ability}`, this.from(unit, ctx), { gain: this.loud(ev.unit, ctx, ev.ability) });
        if (ev.ability === 'killingMark' && ev.target === me.id) audio.play('marked');
        if (EFFORTS.has(ev.ability)) this.cry(unit, 'effort', ctx, this.effortGain(unit, ctx));
        break;
      }
      case 'burst': {
        // A burst around the player themselves has no direction.
        const own = ev.unit === me.id && Math.hypot(ev.pos.x - me.pos.x, ev.pos.z - me.pos.z) < 2;
        this.say(`burst.${ev.ability}`, own ? null : ev.pos, { gain: this.loud(ev.unit, ctx, ev.ability) });
        if (CHORUSES.has(ev.ability)) this.chorus(ev.unit, ev.pos, ctx);
        break;
      }
      case 'melee': {
        const unit = sim.unit(ev.unit);
        this.say(`melee.${MELEE_AS[ev.ability] ?? ev.ability}`, this.from(unit, ctx), { gain: this.loud(ev.unit, ctx) });
        if (SWINGS.has(ev.ability) && Math.random() < CRIES.swing) this.cry(unit, 'effort', ctx, this.effortGain(unit, ctx), { routine: true });
        break;
      }
      case 'arc': {
        if (ev.ability !== 'skyfork') {
          this.say(`arc.${ev.ability}`, ev.to, { gain: this.loud(ev.unit, ctx) });
          break;
        }
        const next = this.chain.unit === ev.unit && this.chain.tick === sim.tick ? this.chain.count + 1 : 0;
        Object.assign(this.chain, { unit: ev.unit, tick: sim.tick, count: next });
        this.say('arc.skyfork', ev.to, { gain: this.loud(ev.unit, ctx), rate: 1 + 0.12 * next, delay: 0.06 * (next + 1) });
        break;
      }
      case 'channelStart':
        this.say(`channel.${ev.ability}`, this.from(sim.unit(ev.unit), ctx), { gain: this.loud(ev.unit, ctx) });
        this.held.set(ev.unit, { ability: ev.ability, next: sim.tick + Math.round(PULSE / DT) });
        break;
      case 'ray':
        // A held beam is heard a breath at a time, one with each pulse, so it stops when the beam does.
        this.say(`ray.${ev.ability}`, ev.unit === me.id ? null : ev.from, { gain: this.loud(ev.unit, ctx) });
        break;
      case 'catch':
        this.say(`catch.${ev.ability}`, this.from(sim.unit(ev.unit), ctx), { gain: this.loud(ev.unit, ctx) });
        break;
      case 'channelEnd': {
        if (!this.held.delete(ev.unit)) break;
        // A flame burned dry coughs out instead of easing off when its recharge meter empties.
        const unit = sim.unit(ev.unit);
        const dry = ev.ability === 'kilnbreath' && (unit?.hero?.gauge ?? 1) < 0.09;
        this.say(`${dry ? 'channelDry' : 'channelEnd'}.${ev.ability}`, this.from(unit, ctx), { gain: this.loud(ev.unit, ctx) });
        break;
      }
      case 'stance': {
        // Taking a form is told by the ability that does it. Leaving one has no ability, so it is told here.
        const before = this.stances.get(ev.unit) ?? '';
        this.stances.set(ev.unit, ev.stance);
        if (before && before !== ev.stance) this.say(`stanceEnd.${before}`, this.from(sim.unit(ev.unit), ctx), { gain: this.loud(ev.unit, ctx) });
        break;
      }
      case 'noTarget':
        if (ev.unit === me.id) audio.play('noTarget');
        break;
      case 'teleport': {
        const unit = sim.unit(ev.unit);
        const at = ev.unit === me.id ? null : ev.to;
        if (this.riders.delete(ev.unit)) break;
        const back = this.ways.step(ev.unit, ev.from, ev.to);
        if (unit?.hero?.heroId === 'pyromancer') audio.blink(at, this.loud(ev.unit, ctx));
        else audio.play(back ? 'return.rogue' : 'teleport.rogue', at, { gain: this.loud(ev.unit, ctx), own });
        break;
      }
      case 'ultReady':
        if (ev.unit === me.id && me.hero) {
          audio.ultReady();
          audio.speak(me.id, me.hero.heroId, me.hero.body, 'ready', null, { delay: 0.55 });
        }
        break;
      case 'chargeStart':
        if (ev.unit === me.id) audio.chargeStart();
        break;
      case 'beam':
        audio.lance(ev.charge, ev.unit === me.id ? null : ev.from, this.loud(ev.unit, ctx));
        audio.play('weight.flameLance', ev.to, { gain: (0.5 + ev.charge * 0.5) * this.loud(ev.unit, ctx), own });
        if (ev.bounce) audio.play('bounce.ricochetLance', ev.bounce, { gain: (0.6 + ev.charge * 0.4) * this.loud(ev.unit, ctx), own });
        break;
      case 'frostRing':
        audio.frost(ev.unit === me.id ? null : ev.pos, this.loud(ev.unit, ctx));
        break;
      case 'ultTargetStart':
        if (ev.unit === me.id) audio.targetStart();
        break;
      case 'ultTargetCancel':
        if (ev.unit === me.id) audio.targetCancel();
        break;
      case 'meteorCall':
        this.strikes.set(ev.strike, { unit: ev.unit });
        audio.meteorCall(ev.unit === me.id ? this.near(ev.pos, ctx, OWN_REACH.cinderfall) : ev.pos, ev.delay, this.from(sim.unit(ev.unit), ctx), own);
        break;
      case 'meteorImpact': {
        const own = this.strikes.get(ev.strike)?.unit === me.id;
        this.strikes.delete(ev.strike);
        audio.meteorImpact(own ? this.near(ev.pos, ctx, OWN_REACH.cinderfall) : ev.pos);
        // The player's own meteor answers them when it finds someone, and counts off how many.
        if (own && ev.hits > 0) {
          audio.play('confirm.cinderfall', null, { great: true });
          this.seared(ev.hits, 0.45);
        }
        break;
      }
      case 'strikeCall':
        if (ev.kind === 'starfallRide') {
          // She leaves from where she stands, so that is where it is heard, by everyone.
          this.riders.add(ev.unit);
          this.say('strikeCall.starfallRide', this.from(sim.unit(ev.unit), ctx), { gain: this.loud(ev.unit, ctx, ev.kind) });
          break;
        }
        this.strikes.set(ev.strike, { unit: ev.unit, target: ev.target });
        if (ev.kind === 'sunhammer') {
          // The call is heard where she stands, and the rush of the fall from where it will land. A
          // hammer sent at someone is called and falls brighter than one that will find bare ground.
          const gain = ev.target === me.id ? 1 : this.loud(ev.unit, ctx);
          const aimed = ev.target !== undefined;
          this.say(aimed ? 'strikeCall.sunhammerAimed' : 'strikeCall.sunhammer', this.from(sim.unit(ev.unit), ctx), { gain: this.loud(ev.unit, ctx) });
          audio.hammerFall(ev.target === me.id ? null : ev.unit === me.id ? this.near(ev.pos, ctx, OWN_REACH.sunhammer) : ev.pos, ev.delay, gain, aimed, own);
          break;
        }
        this.say(`strikeCall.${ev.kind}`, ev.pos, { gain: this.loud(ev.unit, ctx) });
        break;
      case 'strikeLand': {
        const strike = this.strikes.get(ev.strike);
        this.strikes.delete(ev.strike);
        const own = strike?.unit === me.id;
        if (ev.kind === 'sunhammer') {
          this.hammerLanded(ev, strike, ctx);
          break;
        }
        const fire = own && FIRE_STRIKES.has(ev.kind);
        this.say(`strikeLand.${ev.kind}`, fire ? this.near(ev.pos, ctx, OWN_REACH.fire) : ev.pos);
        if (fire && ev.hits > 0) this.seared(ev.hits, 0.15);
        break;
      }
      case 'zone':
        // The trail of an Emberstep is burning ground, and sounds like it.
        this.say(`zone.${ev.kind === 'emberTrail' ? 'cinderPatch' : ev.kind}`, this.placed(ev.pos, ev.owner, ctx), { gain: this.loud(ev.owner, ctx, ev.kind) });
        break;
      case 'barrier':
        this.barriers.set(ev.barrier, { kind: ev.kind, pos: ev.pos, owner: ev.owner });
        this.say(`barrier.${ev.kind}`, ev.owner === me.id ? null : ev.pos, { gain: this.loud(ev.owner, ctx) });
        break;
      case 'barrierHit': {
        const barrier = this.barriers.get(ev.barrier);
        const near = barrier?.owner === me.id || this.mine(ev.source, ctx);
        if (barrier) this.say(`barrierHit.${WALL_AS[barrier.kind] ?? barrier.kind}`, ev.pos, { gain: near ? 1 : BYSTANDER });
        if (this.mine(ev.source, ctx)) audio.confirm(false, ev.amount, 1);
        break;
      }
      case 'barrierEnd': {
        const barrier = this.barriers.get(ev.barrier);
        this.barriers.delete(ev.barrier);
        if (!barrier) break;
        const at = barrier.owner === me.id && ev.kind === 'towerShield' ? null : barrier.pos;
        this.say(`${ev.reason === 'broken' ? 'barrierBreak' : 'barrierEnd'}.${WALL_AS[ev.kind] ?? ev.kind}`, at, { gain: (ev.reason === 'broken' ? 1 : 0.7) * this.loud(barrier.owner, ctx) });
        if (ev.reason === 'broken') audio.shieldBreak?.(at, barrier.owner === me.id || own);
        break;
      }
      case 'summon':
        this.summons.set(ev.unit, { kind: ev.kind, owner: ev.owner, pos: ev.pos });
        this.say(`summon.${ev.kind}`, this.placed(ev.pos, ev.owner, ctx), { gain: this.loud(ev.owner, ctx, ev.kind) });
        break;
      case 'summonEnd': {
        const at = this.summons.get(ev.unit)?.pos;
        this.summons.delete(ev.unit);
        this.strides.delete(ev.unit);
        if (!at) break;
        const gain = (ev.reason === 'expired' ? 0.5 : 0.8) * (ev.kind === 'ossuaryGiant' ? 1.2 : 1);
        if (!this.say(`summonEnd.${ENDS_AS[ev.kind] ?? ev.kind}`, at, { gain })) audio.play('summonEnd.totem', at, { gain, own });
        break;
      }
      // A pull-up onto a ledge is pushed off with the same scuff of the feet as a jump.
      case 'jump':
      case 'climb': {
        const unit = sim.unit(ev.unit);
        if (unit) audio.jump(this.from(unit, ctx), groundUnder(sim.map, unit.pos.x, unit.pos.y, unit.pos.z), this.gearOf(unit));
        // A hard pull-up is hauled with a grunt, and so now and then is the player's own leap off thin air.
        const air = ev.type === 'jump' && ev.air && ev.unit === me.id && Math.random() < CRIES.airJump;
        if (air || (ev.type === 'climb' && ev.rise >= CRIES.climb)) this.cry(unit, 'effort', ctx, this.effortGain(unit, ctx));
        break;
      }
      // Taking hold of a rope lift: the hoist creaks and the rope runs, and the rider is hauled up with a grunt.
      case 'lift': {
        const unit = sim.unit(ev.unit);
        if (!unit) break;
        audio.play('lift', this.from(unit, ctx));
        this.cry(unit, 'effort', ctx, this.effortGain(unit, ctx));
        break;
      }
      case 'land': {
        const unit = sim.unit(ev.unit);
        if (unit) audio.land(ev.speed, this.from(unit, ctx), groundUnder(sim.map, unit.pos.x, unit.pos.y, unit.pos.z), this.gearOf(unit), treadOf(unit));
        break;
      }
      case 'detonation': {
        const at = this.mine(ev.source, ctx) ? this.near(ev.pos, ctx, OWN_REACH.cinderfall) : ev.pos;
        if (audio.playDetonation) audio.playDetonation(ev.kind, at);
        else audio.play(`detonation.${ev.kind}`, at, { great: true });
        break;
      }
      case 'oathstep': {
        if (ev.unit === me.id) {
          if (audio.playOathstep) audio.playOathstep();
          else audio.play('oathstep.dodge', null, { great: true });
        } else {
          audio.play('oathstep.dodge', ev.pos, { gain: 0.65 });
        }
        break;
      }
      case 'staggerBreak': {
        const at = this.mine(ev.source, ctx) ? null : ev.pos;
        if (audio.playStaggerBreak) audio.playStaggerBreak(at);
        else audio.play('stagger.break', at, { great: true });
        break;
      }
      case 'oathLit': {
        if (ev.lit && ev.unit === me.id) audio.ultReady();
        else if (ev.lit) {
          const unit = sim.unit(ev.unit);
          if (unit) audio.play('boss.shrineSurge', this.from(unit, ctx), { gain: 0.45 });
        }
        break;
      }
      case 'oathBounty': {
        if (ev.killer === me.id) audio.ultReady();
        break;
      }
      case 'hazardPulse': {
        audio.play('boss.slam', ev.pos, { gain: 0.55 });
        break;
      }
      case 'shrineSurge': {
        if (ev.active) {
          if (audio.playBossCue) audio.playBossCue('shrineSurge', ev.pos);
          else audio.play('boss.shrineSurge', ev.pos, { great: true });
        }
        break;
      }
      case 'boonPick': {
        if (ev.unit === me.id) audio.uiSound?.('equip');
        break;
      }
    }
  }

  /**
   * A Sunhammer landing. On someone, it is a great weight of iron coming down on an anvil, and for
   * the player's own a deep blow close by with the anvil's ring over it. In an unbroken run of hits
   * the blow lands lower each time and the ring a note higher. On no one, it is a dull thump on
   * whatever ground it found, and the run is over.
   */
  private hammerLanded(ev: Extract<SimEvent, { type: 'strikeLand' }>, strike: { unit: number; target?: number } | undefined, ctx: SoundContext): void {
    const { sim, me } = ctx;
    const own = strike?.unit === me.id;
    // A hammer that lands on the player is theirs to hear in full and close, whoever called it.
    const onMe = ev.hits > 0 && strike?.target === me.id;
    const gain = onMe || !strike ? 1 : this.loud(strike.unit, ctx);
    const at = onMe ? null : own ? this.near(ev.pos, ctx, OWN_REACH.sunhammer) : ev.pos;
    if (ev.hits > 0) {
      this.say('strikeLand.sunhammer', at, { gain });
      if (!own) return;
      const running = this.run.tick >= 0 && sim.tick - this.run.tick <= RUN / DT;
      this.run.count = running ? this.run.count + 1 : 0;
      this.run.tick = sim.tick;
      this.audio.play('confirm.sunhammer', null, { great: true, pitch: DEEPEN[Math.min(this.run.count, DEEPEN.length - 1)] });
      this.audio.play('confirm.sunhammerRing', null, { great: true, pitch: CLIMB[Math.min(this.run.count, CLIMB.length - 1)] });
      return;
    }
    this.say('strikeMiss.sunhammer', at, { gain });
    const ground = groundAt(sim.map, ev.pos.x, ev.pos.y, ev.pos.z);
    if (ground) this.audio.play(`ground.${ground}`, at, { gain: 0.6 * gain, delay: 0.01, own: this.own });
    if (own) this.run.tick = -1;
  }

  // --------------------------------------------------------------------- ticks

  tick(ctx: SoundContext): void {
    this.audio.beginOcclusionFrame?.();
    const { sim } = ctx;
    for (const u of sim.units) {
      if (u.summon) this.summons.set(u.id, { kind: u.summon.kind, owner: u.summon.owner, pos: { x: u.pos.x, y: u.pos.y + u.height * 0.5, z: u.pos.z } });
      if (u.hero) this.voiced(u, ctx);
      if (!u.alive || !(u.hero || u.summon?.walks)) continue;
      this.walk(u, ctx);
    }
    for (const [id, hold] of this.held) {
      if (sim.tick < hold.next) continue;
      hold.next = sim.tick + Math.round(PULSE / DT);
      const unit = sim.unit(id);
      if (!unit || !unit.alive) this.held.delete(id);
      else this.say(`pulse.${hold.ability}`, this.from(unit, ctx));
    }
    // A barrier that is carried moves with whoever carries it.
    for (const b of sim.barriers) {
      const known = this.barriers.get(b.id);
      if (known) known.pos = b.pos;
    }
    this.flyby(ctx);
    // Stunned, the player hears the world as if through the blow.
    const dazed = ctx.me.alive && ctx.sim.isStunned(ctx.me);
    if (dazed !== this.dazed) {
      this.dazed = dazed;
      this.audio.daze(dazed);
    }
  }

  /** Foes' shots about to go past the player's head, each heard once (`FLYBY`). */
  private flyby(ctx: SoundContext): void {
    const { sim, me } = ctx;
    if (this.passed.size > 0) {
      for (const id of this.passed) if (!sim.projectiles.some((p) => p.id === id)) this.passed.delete(id);
    }
    // Only through the player's own ears: a team mate watched, or a replay, is not being shot at.
    if (ctx.ear || !me.alive) return;
    const ear = this.head(me);
    for (const p of sim.projectiles) {
      if (p.team === me.team || this.passed.has(p.id) || p.speed <= 0) continue;
      const rx = ear.x - p.pos.x, ry = ear.y - p.pos.y, rz = ear.z - p.pos.z;
      const along = rx * p.dir.x + ry * p.dir.y + rz * p.dir.z;
      const soon = along / p.speed;
      if (along < 0 || soon > FLYBY.ahead) continue;
      const at = { x: p.pos.x + p.dir.x * along, y: p.pos.y + p.dir.y * along, z: p.pos.z + p.dir.z * along };
      const miss = Math.hypot(ear.x - at.x, ear.y - at.y, ear.z - at.z);
      if (miss > FLYBY.near) continue;
      // Through the body, or all but: that is a hit, heard as one.
      const flat = Math.hypot(at.x - me.pos.x, at.z - me.pos.z);
      if (flat < me.radius + p.radius + FLYBY.body && at.y > me.pos.y - p.radius && at.y < me.pos.y + me.height + p.radius) continue;
      this.passed.add(p.id);
      const k = Math.max(0, Math.min(1, (FLYBY.near - miss) / (FLYBY.near - FLYBY.close)));
      // The player's own business, so never left out to keep the fight around them clear.
      const name = `flyby.${FLYBY_AS[p.kind] ?? 'blade'}`;
      if (isSound(name)) this.audio.play(name, at, { gain: FLYBY.faint + (1 - FLYBY.faint) * k, delay: Math.max(0, soon - FLYBY.swell), own: true });
    }
  }

  /** Counts off one walker's strides and plays a footstep each time a foot comes down. */
  private walk(u: Unit, ctx: SoundContext): void {
    // A hero turned to mist has no feet to hear.
    if (!u.grounded || u.hero?.stance === 'mist') {
      this.strides.set(u.id, STRIDE * 0.65);
      return;
    }
    // The player's own footfalls are counted by the eye's stride, when it does (see `footfall`).
    if (this.eyeSteps && u.id === ctx.me.id) return;
    const speed = Math.hypot(u.vel.x, u.vel.z);
    // Heavy things take longer strides, light things patter.
    const length = STRIDE * (0.8 + Math.min(1.6, treadOf(u)) * 0.2);
    const gone = (this.strides.get(u.id) ?? 0) + speed * DT;
    if (gone <= length) {
      this.strides.set(u.id, gone);
      return;
    }
    this.strides.set(u.id, 0);
    this.tread(u, ctx);
  }

  /**
   * One of the player's own feet coming down, at the bottom of the eye's dip. Once this is called, the player's own
   * steps are heard only from here, so that every one of them falls with the eye.
   */
  footfall(ctx: SoundContext): void {
    this.eyeSteps = true;
    const u = ctx.me;
    if (!u.grounded || u.hero?.stance === 'mist') return;
    this.tread(u, ctx);
  }

  /** A footstep of this walker's, on whatever ground they are on. */
  private tread(u: Unit, ctx: SoundContext): void {
    const { sim, me } = ctx;
    const own = u.id === me.id;
    const speed = Math.hypot(u.vel.x, u.vel.z);
    const top = u.hero ? HERO_DATA[u.hero.heroId].moveSpeed : 4;
    // Enemies are a little louder than friends, so the player can tell who is coming. Sneaking is nearly silent.
    const enemy = !own && sim.isEnemy(me, u);
    let gain = own ? 1 : enemy ? 0.8 : 0.4;
    if (sim.isStealthed(u)) gain *= own ? 0.5 : 0.22;
    if (u.summon) gain *= 0.7;
    this.audio.step({
      ground: groundUnder(sim.map, u.pos.x, u.pos.y, u.pos.z),
      speed: Math.min(1, speed / top),
      at: own ? null : u.pos,
      gear: this.gearOf(u),
      weight: treadOf(u),
      gain,
      side: own ? 'own' : enemy ? 'enemy' : 'ally',
      key: u.id,
    });
  }

  // -------------------------------------------------------------------- frames

  /** Rays along the map, for telling a room from the open: the distance to the first wall, or null. */
  private world: WorldView | null = null;
  private readonly rays: Cast = (from, dir, max) => this.world?.collision.raycast(from, dir, max) ?? null;
  private cast(ctx: SoundContext): Cast | null {
    this.world = ctx.sim;
    return ctx.sim.collision ? this.rays : null;
  }

  /** Where a unit's ears are. */
  private head(unit: Unit): V3 {
    this.eyes.x = unit.pos.x;
    this.eyes.y = unit.pos.y + BODY.eyeHeight;
    this.eyes.z = unit.pos.z;
    return this.eyes;
  }

  /** `running` is false while the menu is open; `clock` is the clock the world is drawn moving by (a windmill's sails). */
  frame(ctx: SoundContext, dt: number, running: boolean, clock = 0): void {
    const hero = ctx.me.hero;
    if (running && hero?.charging) this.audio.chargeSet(hero.charge);
    else this.audio.chargeStop();
    if (running) this.trackDoppler(ctx, dt);
    // The map's own sound, from where the player is.
    const map = ctx.sim.map;
    if (map) {
      if (this.ambience.enter(map)) this.audio.room(this.ambience.place!.room);
      const ear = ctx.ear ?? this.head(ctx.me);
      const goal = ctx.goal ?? null;
      // Indoors, a room's close echo takes over from the open air's, and the air outside is heard only through the doors.
      this.audio.indoors(this.ambience.indoors(dt, ear, this.cast(ctx)));
      this.audio.surround(this.ambience.around(ear, goal));
      for (const m of this.ambience.moments(dt, ear, clock, goal)) this.audio.play(m.name, m.at, { gain: m.gain });
    }
    // Birds in the trees round about, now and then, each time from somewhere else near by.
    this.birdsIn -= dt;
    if (this.birdsIn <= 0) {
      this.birdsIn = BIRDS.every[0] + Math.random() * (BIRDS.every[1] - BIRDS.every[0]);
      const turn = Math.random() * Math.PI * 2;
      const far = BIRDS.far[0] + Math.random() * (BIRDS.far[1] - BIRDS.far[0]);
      const p = ctx.me.pos;
      this.audio.play('ambience.birds', { x: p.x + Math.cos(turn) * far, y: p.y + BIRDS.up, z: p.z + Math.sin(turn) * far }, { gain: 0.7 + Math.random() * 0.3 });
    }
  }

  /** Tracks fast hostile projectiles frame-over-frame for stereo HRTF Doppler whiz-bys. */
  private trackDoppler(ctx: SoundContext, dt: number): void {
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.dopplerClock += safeDt;
    const { sim, me } = ctx;
    if (ctx.ear || !me.alive) {
      if (this.doppler.trackedCount > 0) this.doppler.reset();
      return;
    }
    if (sim.projectiles.length === 0 && this.doppler.trackedCount === 0) return;

    const earPos: V3 = { x: me.pos.x, y: me.pos.y + BODY.eyeHeight, z: me.pos.z };
    const earForward = aimDir(me.yaw, me.pitch);
    const earRight: V3 = { x: Math.cos(me.yaw), y: 0, z: -Math.sin(me.yaw) };
    const tracked: TrackedProjectile[] = sim.projectiles.map((p) => ({
      id: p.id,
      pos: p.pos,
      vel: { x: p.dir.x * p.speed, y: p.dir.y * p.speed, z: p.dir.z * p.speed },
      team: p.team,
      kind: FLYBY_AS[p.kind] ?? 'blade',
    }));

    const cue = this.doppler.update(
      { earPos, earForward, earRight, team: me.team },
      tracked,
      safeDt,
      this.dopplerClock,
    );
    if (cue) {
      this.audio.playDopplerWhizby?.(cue);
    }
  }
}
