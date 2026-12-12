// A bot: a player the server plays for an empty seat.
//
// A bot gets no special powers. Each tick it produces the same thing a person's
// keyboard and mouse would (move keys, where it is looking, which buttons are
// down) and the rules treat it exactly like anyone else. It only reacts to
// enemies it has a clear line of sight to, it takes a moment to notice them,
// and its aim wanders the way a hand does.

import type { CallId } from '../calls';
import { BODY, type Build, HERO_DATA, type HeroId, LIFT, TICK_RATE, ticks } from '../data';
import { liftAt } from '../lifts';
import { blendAngle } from '../net/interp';
import type { Sim } from '../sim';
import { BTN, type InputCmd, type Unit, type ZoneKind } from '../types';
import { type V3, v3 } from '../vec';
import { foeWardAt, wardAt } from '../wards';
import type { LiftLink, NavGrid } from './nav';
import type { BotGoal, BotObjective } from './objective';
import { type AbilityUse, type BotProfile, type BotSlot, type Escape, escapeFor, profileFor, RIDING } from './profiles';

export interface BotWorld {
  sim: Sim;
  nav: NavGrid;
  /** A random number from 0 up to 1. */
  rng: () => number;
  /** 0 (slow and wild) to 1 (quick and steady). */
  skill: number;
  /** How much more the bot holds back, on the easiest settings. Left out, it holds nothing back. */
  ease?: BotEase;
  /** What is being fought over, in a match that has an objective. Without one, bots simply hunt each other. */
  objective?: BotObjective;
  /** Things the bot leaves alone though they are of another side: the practice yard's dummies, for the player's sparring partner. */
  ignores?: (unit: Unit) => boolean;
}

/**
 * How a bot plays below its skill, for the easiest settings, where even a skill of 0 is too much for someone
 * new: a looser aim, slower to react, firing in bursts, and slower to reach for its abilities.
 */
export interface BotEase {
  /** Times as much drift in its aim. */
  aim?: number;
  /** Seconds more before it reacts to someone new. */
  react?: number;
  /** The share of a fight it keeps the trigger down: it fires a burst, then pauses. */
  trigger?: number;
  /** Up to this many seconds' wait, once an ability is ready, before the bot thinks of using it. */
  abilities?: number;
}

const DT = 1 / TICK_RATE;
/** How long a burst lasts, at the least and the most, for a bot that fires in bursts. */
const BURST = [0.5, 1.1] as const;
const SIGHT_RANGE = 70;
const MEMORY_TICKS = TICK_RATE * 4;
/** How far away a bot notices that a teammate is hurt. */
const ALLY_RANGE = 45;
/** How long after the last blow a bot still counts itself as in a fight. */
const FIGHT_MEMORY_TICKS = TICK_RATE * 5;
/** How long ago counts as "just been hit". */
const UNDER_FIRE_TICKS = Math.round(TICK_RATE * 0.6);
/** How close the aim must be to a spot on the ground or a teammate before pressing, in radians. */
const POINT_AIM = 0.1;
/** After being stuck, how long a bot walks its route exactly, and how near a point of it counts as reached then. */
const PRECISE_TICKS = ticks(3);
const PRECISE_REACH = 0.2;
/** Wedged for this many half seconds running, a bot walks back out the way it came, for this long. */
const BACK_OUT_AFTER = 2;
const BACK_OUT_TICKS = ticks(0.45);
/** Someone this near may be what holds a bot up, and stepping back from them is not what frees it. */
const BACK_OUT_CLEAR = 1.3;
/** The map is what holds it if a body cannot go half of this far the way it wants. */
const BACK_OUT_ROOM = 0.3;
/** How long a bot jumps at a rope that will not take it before it goes another way, and how long it then leaves that rope be. */
const ROPE_WAIT = ticks(1.5);
const ROPE_HELD = ticks(8);
/** Further than this from where it ought to be, a bot keeps walking there even with an enemy in sight. */
const GOAL_FAR = 10;
/** ...unless the enemy is this close, when it turns and fights. */
const GOAL_FIGHT_NEAR = 8;
/** How far ahead a bot looks for ground to stand on, where a fall is the end of a hero. */
const LEDGE_LOOK = 1.4;
/** The furthest down a bot will step off an edge while it fights. */
const LEDGE_DROP = 3.6;
/** Distances checked for ground to come down on before a hop: a running hop carries about five metres. */
const HOP_LANDING = [1.5, 3, 4.5, 6];
/** The furthest down a bot will step off an edge it was carried up onto, where the walk never goes. */
const STRANDED_DROP = 30;
/**
 * How fast, as a share of a run, a bot goes while up where the walk never goes. A hero who runs off the
 * eave of a roof flies on a long way before landing, over the walk below and on into the river.
 */
const CAREFUL = 0.35;
/**
 * At a cart that someone out of sight is holding up, most likely from behind it, a bot goes round it to find
 * them: this long at each place, then this far round to the next.
 */
const CIRCLE_TICKS = Math.round(TICK_RATE * 1.5);
const CIRCLE_STEP = 2.2;
/** Below this share of its health, a bot goes for a healing draught standing near enough, and drinks it. */
const THIRSTY = 0.5;
/** How far, straight, a draught may be for a bot to go for it. About five seconds' run there and back. */
const DRAUGHT_NEAR = 28;
/** Higher or lower than the bot by more than this, a draught is on some other level: not worth the climb. */
const DRAUGHT_RISE = 6;
/** How far into its own gatehouse, from the gate wall's face, a bot goes to mend; and how whole it gets before leaving. */
const HOME_REST = 8;
const MENDED = 0.95;
/** A bot does not walk where it would be this far into the other team's gatehouse, in metres. */
const WARD_LOOK = 1.2;
/**
 * A foe mending in their own gatehouse is this much less worth fighting than one as far off in the open: they come
 * back whole, and going after them burns. A bot still shoots back at one who shoots from there.
 */
const WARD_SHUN = 3;
/** How far past the foe it is aimed at a rush or leap may carry a bot, in metres. */
const OVERSHOOT = 4;
/** A bot finishing off a foe this close to falling stays on them instead. */
const FINISH_SHARE = 0.25;
/**
 * Whom a bot would rather fight, beside whoever is nearest. Each is a factor on how far off the enemy is,
 * so under 1 makes them more wanted; a bot's skill decides how much it heeds them.
 */
const PICK = {
  /** An enemy with no health left counts as this much nearer (shared out by how much they have left). */
  finish: 0.5,
  /** Someone the team hit this recently is someone the team is fighting: join in. */
  focusTicks: Math.round(TICK_RATE * 1),
  focus: 0.8,
  /** The other team's healer. */
  healer: 0.85,
  /** Nothing can hurt them for now. */
  untouchable: 3,
  /** A wall of light stands between: shots would only hit the wall. */
  walled: 1.6,
} as const;
/**
 * Turning from one enemy to another it already has in view is quicker than noticing someone new, as it is for a player
 * who knows where they all stand: only the turn to them, not the moment it takes to take in someone new. Not for a bot
 * held back to an easier setting (`BotEase`), whose every change of target still takes the whole moment, so that those
 * settings stay as easy as they were measured. One held back less than Normal, between it and Tough, takes part of it,
 * so that the bots' strength has no step there.
 */
const SWITCH = {
  /** An enemy seen within this many seconds is one it already has in view. */
  known: 1.5,
  /** Seconds the sharpest bot takes to change to one of those, and how much longer the clumsiest takes. */
  quick: 0.05,
  quickSlow: 0.12,
  /** The slower reaction (BotEase `react`, Normal's) from which a bot takes the whole moment even for one in view. */
  held: 0.1,
} as const;
/** Ground the other team has set burning, poisoned or strewn with thorns: a bot steps off it. */
const HARMFUL: ReadonlySet<ZoneKind> = new Set<ZoneKind>([
  'sunward',
  'emberRain',
  'cinderPatch',
  'emberTrail',
  'scouringLight',
  'paleAcre',
  'hemlockCloud',
  'caltrops',
  'briarPatch',
]);
/** Getting out from under a strike the other team has marked on the ground (a meteor on its way, roots about to rise). */
const DODGE = {
  /** How far past a strike's edge a bot steps before it counts itself clear, in metres. */
  margin: 1.2,
  /** Seconds before the sharpest bot notices a mark on the ground, and how much longer the clumsiest takes. */
  notice: 0.15,
  noticeSlow: 0.45,
  /** The share of marks the clumsiest bot notices at all. The sharpest notices every one. */
  spotted: 0.3,
  /** How much above or below a strike a bot can be and still be caught by it. */
  height: 4,
} as const;
/**
 * The longest a bot keeps a full ultimate waiting for the moment it was made for (several enemies close
 * together, several friends hurt) before it uses it on whatever comes: a clumsy bot's patience, and how much
 * more the sharpest has.
 */
const ULT_PATIENCE = 4;
const ULT_PATIENCE_SKILLED = 14;
/** How near to the spot it wants the sharpest bot's crosshair meets the ground before it presses, in metres, and how much further off the clumsiest settles for. */
const SPOT_NEAR = 1.2;
const SPOT_NEAR_CLUMSY = 3;
/** A bot this sharp or sharper aims an ultimate that lands on an area into the middle of the crowd, not at one enemy. */
const CROWD_AIM_SKILL = 0.15;
/** Teamplay instincts for normal+ bots (`skill >= 0.15`, preserving Easy/Super easy curves). */
const TEAMPLAY = {
  /** Minimum skill for teamplay upgrades (Normal foes = 0.15, allied bots >= 0.35; Easy/Super easy stay below). */
  minSkill: 0.15,
  /** Fallen teammates awaiting respawn before rallying near safe staging ground (outside overtime). */
  regroupFallen: 2,
  /** Radius around staging point within which a regrouping bot holds ground until allies respawn. */
  regroupHold: 9,
  /** Max distance from staging point to pull back for a regroup (deep flankers keep playing). */
  regroupPull: 38,
  /** Distance within which an enemy near an allied Mender triggers peel focus-fire. */
  peelRange: 10,
  /** Score multiplier for enemies diving an allied Mender (lower = higher priority). */
  peelFactor: 0.55,
  /** Score multiplier for enemies near a teammate's "Over here" ping. */
  hereFactor: 0.55,
  /** HP ratio below which a teammate is treated as critical by Menders. */
  criticalAlly: 0.45,
  /** Distance beyond which a Mender proactively moves closer to a critical ally. */
  criticalReach: 14,
} as const;
/**
 * Facing many more enemies than it has friends beside it, a bot gives ground toward its friends, still
 * shooting, rather than stand alone against a crowd. Not inside a place it has been told to hold.
 */
const OUTNUMBERED = {
  /** Enemies in view within this many metres count against it, and friends within this many count for it. */
  enemies: 30,
  friends: 14,
  /** How many more enemies than the bot and its friends before it gives ground. */
  margin: 2,
  /** The chance the clumsiest bot does it at all, and the sharpest. */
  chance: 0.2,
  chanceSkilled: 1,
} as const;
/**
 * Under a marked strike it cannot walk out from in time, a bot uses its F to get clear, if its F can: a step,
 * a leap, a dash, or a moment nobody can hurt it.
 */
const ESCAPE = {
  /** Walking clear counts as possible if it takes no more than this share of the time left. */
  walkShare: 0.9,
  /** A bot this clumsy or clumsier does not think of it. */
  minSkill: 0.25,
  /** How near its aim must be to the way out before it presses, in radians. */
  aim: 0.35,
  /** Ticks before the strike lands that a moment of safety is used. */
  lastMoment: 9,
  /** Distances along the way out checked for ground to come down on, and how far below the bot it may be. */
  landing: [4, 8, 11],
  drop: 4,
} as const;
const ESCAPE_USE: AbilityUse = { when: 'enemy', aim: 'none', rest: [0.3, 0.6] };
/**
 * Nearly beaten with the blows still landing, a bot whose F can carry it clear uses it to get away, as a skilled
 * player keeps their escape for, rather than fall with it in hand: away from the enemies on it, toward its friends.
 */
const FLEE = {
  /** Below this share of its health, shields counting. */
  below: 0.3,
  /** Or sooner, below this share, if what it is losing a second would finish it within `ahead` seconds; not at the
   *  objective, where every second on it counts. */
  burst: 0.6,
  ahead: 1.5,
  /** Enemies this near count as the ones it gets away from. */
  near: 25,
  /** How much the way to its friends counts, beside the way away from its enemies. */
  friends: 0.6,
  /** A mender of its own this near is the friend it makes for. */
  healer: 40,
  /** A foe this nearly beaten, and in reach, is finished instead. */
  finish: 0.2,
  /** How long it has to turn and press before it gives up, in seconds. */
  turn: 0.8,
} as const;
/**
 * Badly hurt, with a healer of its own a short run off, a bot backs off to them, still shooting, and stays by them
 * until it is mended enough to go back in, as a skilled player does rather than fall with a healer standing by. Not
 * at the objective: time on it wins those matches, and leaving it to be mended lost them.
 */
const FALL_BACK = {
  /** Below this share of its health, shields counting, with the fighting still on. */
  below: 0.35,
  /** Mended to this share, it goes back in. */
  until: 0.7,
  /** The healer must be this near, and not further from the bot than the enemy it fights. */
  near: 40,
  /** This close to the healer, it stops backing off and fights from there. */
  close: 5,
  /** The longest it backs off for, in seconds. */
  most: 5,
  /** The chance the clumsiest bot does it at all, and the sharpest. */
  chance: 0.3,
  chanceSkilled: 1,
} as const;
/**
 * How long a bot side-steps one way in a fight before it may turn the other, in seconds: `least`, and up to `span`
 * more. Short and hard to read, as a skilled player's, so that a shot led ahead of it goes wide. A clumsier bot
 * (below `minSkill`, which takes in every foe on Super easy, Easy and Normal) turns at the slower `clumsy` pace.
 */
const STRAFE = { least: 0.25, span: 0.6, minSkill: 0.25, clumsy: { least: 0.5, span: 1.2 } } as const;
/**
 * Nearly beaten with the blows still landing (`FLEE`), a bot gets away, with its F if it can, and keeps going, back
 * toward its healer, its friends or home, still shooting, as a skilled player does, rather than walk straight back
 * into the blows it got away from. Not at the objective: time on it wins those matches.
 */
/**
 * A druid's cat is claws in the middle of the other team: a skilled player goes in fresh, at someone nearly beaten or
 * standing apart, and comes back out on four fast legs once the fight turns, rather than claw on until felled. A bot
 * below `minSkill` (every eased foe) dives and fights on as before.
 */
const CAT = {
  minSkill: 0.25,
  /** Health lost since becoming the cat, as a share of full, that sends it back out. */
  lost: 0.25,
  /** Or this low, shields counting. */
  low: 0.45,
  /** Longest it runs back for: the rest of the form. */
  most: 6,
} as const;
/**
 * Unseen (Nightshroud, Slip Away, a friend's Moonless Hour), a bot does not give itself away with the first knife, as
 * every bot did: hurt, it walks off unseen toward its healer, friends or home, holding its hand for the whole veil;
 * whole, it holds its hand until it is upon its enemy or the veil is nearly spent.
 */
const VEIL = {
  /** A bot this clumsy or clumsier strikes at once, as before. */
  minSkill: 0.25,
  /** Below this share of its health, shields counting, being unseen is its way out. */
  hurt: 0.5,
  /** Whole, it strikes from this much nearer than it likes to stand off... */
  strike: 1.5,
  /** ... or once the veil has this many seconds left. */
  last: 0.4,
} as const;
const AWAY = {
  /** The longest it keeps going for, in seconds. */
  most: 3,
  /** Mended to this share of its health, shields counting, it goes back in. */
  until: 0.6,
} as const;
/**
 * About to fall with its ultimate full, a bot stops keeping it for the crowd it was made for and spends it on
 * whoever is in reach, as a player would rather than die holding it: below this share of its health, shields
 * counting, while still being hit, or being worn down fast enough to fall within `ahead` seconds once under `soon`.
 */
const LAST_STAND = { below: 0.35, soon: 0.6, ahead: 1.5 } as const;
/**
 * What a bot notices, as a player would: what is before its eyes, what it hears, and, once hit, whoever is about.
 * Someone quiet behind it and a little way off goes unnoticed until they shoot, run up close, or land a blow.
 */
const NOTICE = {
  /** Half the width of its view, in radians: about the width of a screen. */
  view: 1.0,
  /** Anyone this close is heard, whatever they do. */
  near: 7,
  /** A hero running is heard this far off. */
  steps: 13,
  /** How fast counts as running, in metres a second. */
  running: 4,
  /** A hero shooting or using an ability is heard this far off. */
  shots: 40,
  /** For this long after a blow lands on it, it looks all round for whoever is there. */
  hitTicks: Math.round(TICK_RATE * 0.8),
} as const;
/** The buttons that make a noise: shooting, and every ability. */
const LOUD = BTN.FIRE | BTN.ALT | BTN.Q | BTN.F | BTN.ULT;
const SLOTS: readonly BotSlot[] = ['ult', 'alt', 'q', 'f'];
const BUTTON: Record<BotSlot, number> = { alt: BTN.ALT, q: BTN.Q, f: BTN.F, ult: BTN.ULT };

/** The state the rules keep for a hero, read loosely so any hero's layout works. */
interface LooseHero {
  heroId?: string;
  cooldown?: Record<string, number>;
  ult?: number;
  ultLocked?: boolean;
  targeting?: boolean;
  stance?: string;
  build?: Build;
}

/** An ability the bot has decided to use and is in the middle of using. */
interface Task {
  slot: BotSlot;
  use: AbilityUse;
  /** The teammate it is for, if any. */
  ally: Unit | null;
  /** True once the button has gone down. */
  pressed: boolean;
  /** Ticks left to keep the button down. */
  holdLeft: number;
  /** Give up lining it up after this tick. */
  deadline: number;
}

/** Which way to step to get out of harm, how far in it the bot stands, and for a strike, the ticks before it lands. */
interface Harm {
  x: number;
  z: number;
  urgent: boolean;
  depth: number;
  left: number;
}

const angleGap = (from: number, to: number): number => blendAngle(from, to, 1) - from;

const roleOf = (unit: Unit): string => HERO_DATA[unit.hero?.heroId as HeroId]?.role ?? '';

/**
 * How a bot answers a team mate's call (src/sim/calls.ts): what each call asks of it, and for how long, in
 * seconds. The calls not here (thanks, hello, on my way, the ultimate) ask nothing.
 */
export const ORDERS = {
  /** Come to the caller, and stay by them. */
  group: 10,
  /** Go for the objective (or, with none, the other team's side), not giving ground. */
  push: 15,
  /** Stay on the objective (or, with none, where the caller stood), not chasing anyone off it. */
  hold: 20,
  /** Back to the caller, or home, still shooting, and stay there. */
  back: 8,
  /** The spot pinged: the two bots nearest go there. */
  here: 8,
  /** A healer goes to the caller and heals them, however lightly hurt. */
  heal: 8,
  /** The foe pinged: fought before anyone else in sight, and looked for where they were if out of sight. */
  enemy: 5,
  /** As close as counts as by the caller, or on the spot. */
  near: 6,
  /** How much nearer a pinged foe seems, as a factor on how far off they are. */
  focus: 0.3,
  /** How far off a bot still answers a ping. */
  reach: 70,
  /** How hurt (a share of health) the caller may be for a healer still to heal them. */
  healBelow: 0.97,
} as const;

type OrderCall = 'group' | 'push' | 'hold' | 'back' | 'here' | 'heal';
interface Order {
  call: OrderCall;
  /** Who called. */
  from: Unit;
  /** The spot: pinged, or where the caller stood. */
  at: V3;
  until: number;
}

/** A number from 0 up to 1 that is always the same for the same two numbers: whether one bot notices one thing. */
const chanceOf = (a: number, b: number): number => ((Math.imul(a + 1, 2654435761) ^ Math.imul(b + 7, 40503)) >>> 0) / 4294967296;

export class Bot {
  unit: Unit;
  private profile: BotProfile;
  private readonly phase: number;
  private yaw = 0;
  private pitch = 0;

  private target: Unit | null = null;
  private targetSeen = false;
  private seenAt = v3();
  private seenTick = -100000;
  private reactTick = 0;

  private path: number[] = [];
  private pathStep = 0;
  private goal = -1;
  private repathTick = 0;

  private strafe = 1;
  private strafeUntil = 0;
  /** When it last turned its side-step the other way, by choice: a turn is not being stuck. */
  private turnTick = -Infinity;
  private wobbleYaw = 0;
  private wobblePitch = 0;

  private stance = '';
  private ally: Unit | null = null;
  private task: Task | null = null;
  private readonly nextTry: Record<BotSlot, number> = { alt: 0, q: 0, f: 0, ult: 0 };
  /** When each ability, once ready, may first be thought of, for a bot slow to reach for them: 0 while not ready. */
  private readonly readyAt: Record<BotSlot, number> = { alt: 0, q: 0, f: 0, ult: 0 };
  /** For a bot that fires in bursts: when the trigger is let go, and when it may go down again. */
  private burstEnd = 0;
  private pauseEnd = 0;
  private fireHold = 0;
  /** The tick of the bot's last click of a main attack that goes off once a click. */
  private lastClick = -1e9;
  private ultSteady = 0;
  private ultSince = 0;
  private jumpTick = -1;
  /** The tick of a jump to take hold of a rope lift's rope, and since when the bot has stood there trying. */
  private ropeJump = -1;
  private ropeSince = -1;
  private ropeLast = -1;

  private checkTick = 0;
  /** Until this tick, the route is walked point by point exactly, not cut across. */
  private precise = 0;
  private checkPos = v3();
  private stuck = 0;
  /** Until this tick it walks back out of where it was wedged, this way: pushing on had got it nowhere. */
  private backOutUntil = 0;
  private backOutX = 0;
  private backOutZ = 0;
  /** Up on a roof or the like, or falling from one: going at a careful walk. */
  private careful = false;
  private wasAlive = false;

  /** A spot to pass through on the way to the objective this life: a way round. Null for the main road. */
  private via: V3 | null = null;
  /** Where in the ring, or beside the cart, this bot likes to stand: an angle, and a share of the way out from the middle. */
  private spotAngle = 0;
  private spotShare = 0.5;
  /** When to move on round the cart to look for whoever is holding it up out of sight. 0 while nobody is. */
  private circleTick = 0;

  /** Enemy heroes in plain view at the last look. */
  private seen: Unit[] = [];
  /** When each enemy was last in its view, by unit id. */
  private readonly sawAt = new Map<number, number>();
  /** The tick the ultimate filled, or 0 while it is not full. */
  private ultFullSince = 0;
  /** How wide the ultimate the bot is using lands, for aiming it into the middle of a crowd. 0 for one that is not. */
  private ultCrowd = 0;
  /** Hurt teammates in plain view at the last look, and how far off each is. */
  private friends: { unit: Unit; d: number }[] = [];
  /** Most critically hurt teammate (< 45% HP) within ally range, for Mender triage positioning. */
  private criticalAlly: Unit | null = null;
  /** Teammates close beside it at the last look, and where the nearest of those further off stands. */
  private beside = 0;
  private rally: V3 | null = null;
  /** How this bot's F gets it out from under a marked strike, if it can. */
  private escape: Escape | undefined;
  /** While using the F to get clear: the way out, and the tick the strike lands. */
  private escapeWay: { x: number; z: number; impact: number } | null = null;
  /** Whether this bot is one that gives ground when outnumbered, decided each life. */
  private yields = false;
  /** Health and shields at the last tick, and about how much the bot has been losing a second, lately. */
  private lastWhole = 0;
  private drain = 0;
  /** Lives begun, for the chances decided once a life. */
  private lives = 0;
  /** While the bot backs off to its healer: the healer, and when it stops. */
  private healer: Unit | null = null;
  private healerUntil = 0;
  /** Until when it keeps going after getting away (`AWAY`). */
  private awayUntil = 0;
  /** Running back out as the cat, for the rest of the form, whatever its health: `CAT`. */
  private peel = false;
  /** Health and shields when it last became the cat. */
  private catWhole = 0;
  /** What a team mate last asked of this bot, while it holds. */
  private order: Order | null = null;
  /** A foe a team mate pinged, fought before others until `focusUntil`. */
  private focus: Unit | null = null;
  private focusUntil = 0;

  constructor(
    private readonly world: BotWorld,
    unit: Unit,
  ) {
    this.unit = unit;
    this.profile = profileFor(unit.hero?.heroId ?? '', '', unit.hero?.build);
    this.escape = escapeFor(unit.hero?.heroId ?? '', unit.hero?.build);
    this.phase = Math.floor(world.rng() * 60);
    this.yaw = unit.yaw;
  }

  /** Points the bot at a different unit, for when its seat is given a new hero. */
  control(unit: Unit): void {
    this.unit = unit;
    this.profile = profileFor(unit.hero?.heroId ?? '', '', unit.hero?.build);
    this.escape = escapeFor(unit.hero?.heroId ?? '', unit.hero?.build);
    this.stance = '';
    this.yaw = unit.yaw;
    this.pitch = 0;
    this.forget();
  }

  private forget(): void {
    this.target = null;
    this.targetSeen = false;
    this.ally = null;
    this.criticalAlly = null;
    this.task = null;
    this.escapeWay = null;
    this.awayUntil = 0;
    this.peel = false;
    this.path = [];
    this.goal = -1;
    this.ultSteady = 0;
    this.stuck = 0;
    this.seen = [];
    this.sawAt.clear();
    // Calls are for the fight at hand: a bot that falls, or takes a new hero, starts afresh.
    this.order = null;
    this.focus = null;
    this.healer = null;
  }

  /**
   * A team mate calls (src/sim/calls.ts). `at` is the spot pinged, and `foe` the foe pinged. True if the bot
   * takes it as asked of it; see ORDERS.
   */
  hear(call: CallId, from: Unit, at: V3 | null = null, foe: Unit | null = null): boolean {
    const u = this.unit;
    if (!u.alive || from === u || from.team !== u.team) return false;
    const tick = this.world.sim.tick;
    const later = (seconds: number): number => tick + ticks(seconds);
    const spot = at ?? v3(from.pos.x, from.pos.y, from.pos.z);
    switch (call) {
      case 'enemy': {
        if (!foe || foe.team === u.team || !foe.alive) return false;
        if (Math.hypot(foe.pos.x - u.pos.x, foe.pos.z - u.pos.z) > ORDERS.reach) return false;
        this.focus = foe;
        this.focusUntil = later(ORDERS.enemy);
        // Out of sight: look for them where they were pinged.
        if (!this.targetSeen) {
          this.target = foe;
          this.seenAt = v3(foe.pos.x, foe.pos.y, foe.pos.z);
          this.seenTick = tick;
        }
        return true;
      }
      case 'heal':
        if (roleOf(u) !== 'mender') return false;
        break;
      case 'here':
        if (Math.hypot(spot.x - u.pos.x, spot.z - u.pos.z) > ORDERS.reach) return false;
        break;
      case 'group':
      case 'push':
      case 'hold':
      case 'back':
        break;
      default:
        return false;
    }
    this.order = { call, from, at: v3(spot.x, spot.y, spot.z), until: later(ORDERS[call]) };
    return true;
  }

  /** The enemy hero this bot has in plain sight and has noticed, if any: what it would point out to its team. */
  get sighted(): Unit | null {
    const t = this.target;
    return t && this.targetSeen && t.alive && t.hero && this.world.sim.tick >= this.reactTick ? t : null;
  }

  /** What a team mate has asked of this bot, if it still holds: for tests and the game's display. */
  get asked(): OrderCall | null {
    return this.order && this.world.sim.tick < this.order.until ? this.order.call : null;
  }

  /** This tick's input. */
  think(): InputCmd {
    const { sim, rng, skill } = this.world;
    const u = this.unit;
    const tick = sim.tick;
    if (!u.alive) {
      if (this.wasAlive) this.forget();
      this.wasAlive = false;
      return { moveX: 0, moveZ: 0, yaw: this.yaw, pitch: this.pitch, buttons: 0 };
    }
    if (!this.wasAlive) {
      // Fresh from the spawn point: face the way the spawn faces.
      this.wasAlive = true;
      this.yaw = u.yaw;
      this.pitch = 0;
      this.checkTick = tick;
      this.checkPos = v3(u.pos.x, u.pos.y, u.pos.z);
      this.yields = rng() < OUTNUMBERED.chance + (OUTNUMBERED.chanceSkilled - OUTNUMBERED.chance) * skill;
      this.lives++;
      this.healer = null;
      this.drain = 0;
      this.lastWhole = u.hp + u.shield;
      this.setOut();
    }

    // How fast it is being worn down: what it lost this tick, worked into a running rate of about a second.
    const whole = u.hp + u.shield;
    this.drain += (Math.max(0, this.lastWhole - whole) * TICK_RATE - this.drain) * DT;
    this.lastWhole = whole;

    const goal = this.world.objective?.goal(u) ?? null;
    if (!goal?.contested) this.circleTick = 0;
    if ((tick + this.phase) % 6 === 0) this.look(tick);
    const stranded = this.world.nav.stranded(u.pos);
    this.careful = u.grounded ? stranded : this.careful || stranded;
    const hero = (u.hero ?? {}) as LooseHero;
    // A hero that has changed shape fights differently, and so does one an ultimate rides on.
    const stance = hero.stance ?? '';
    const shape = stance || (hero.ultLocked ? RIDING : '');
    if (shape !== this.stance) {
      if (shape === 'cat') {
        this.catWhole = u.hp + u.shield;
        // Became the cat to get away: it keeps going for the whole form.
        if (tick < this.awayUntil && skill >= CAT.minSkill) {
          this.peel = true;
          this.awayUntil = tick + ticks(CAT.most);
        }
      } else if (this.stance === 'cat' && this.peel) {
        this.peel = false;
        this.awayUntil = 0;
      }
      this.stance = shape;
      this.profile = profileFor(hero.heroId ?? '', shape, hero.build);
      this.task = null;
    }
    const profile = this.profile;
    const eye = v3(u.pos.x, u.pos.y + BODY.eyeHeight, u.pos.z);
    const target = this.target;
    const fighting = target !== null && this.targetSeen && target.alive;
    const reacted = fighting && tick >= this.reactTick;
    if ((hero.ult ?? 0) < 100) this.ultFullSince = 0;
    else if (this.ultFullSince === 0) this.ultFullSince = tick;

    // ------------------------------------------------------------ where to go
    let wantX = 0, wantZ = 0;
    let dist = Infinity;
    if (target) dist = Math.hypot(target.pos.x - u.pos.x, target.pos.y - u.pos.y, target.pos.z - u.pos.z);

    // Unseen: how much longer for, and whether to keep it so.
    let veilLeft = 0;
    if (skill >= VEIL.minSkill) for (const e of u.effects) if (e.kind === 'stealth' && e.until > tick) veilLeft = Math.max(veilLeft, e.until - tick);
    const slipping = veilLeft > 0 && whole < u.maxHp * VEIL.hurt;
    if (slipping) this.awayUntil = Math.max(this.awayUntil, tick + veilLeft);
    const unseen =
      veilLeft > 0 &&
      (slipping || (veilLeft > VEIL.last * TICK_RATE && !(fighting && dist <= Math.max(profile.keepAt, 1) + VEIL.strike)));

    if (fighting && target) {
      const toX = target.pos.x - u.pos.x, toZ = target.pos.z - u.pos.z;
      const flat = Math.hypot(toX, toZ) || 1;
      const nx = toX / flat, nz = toZ / flat;
      const keep = profile.keepAt;
      let along = 0;
      let sideways = 0.9;
      if (profile.melee) {
        // A swing has to connect: stay on top of the target and circle only a little.
        along = dist > keep ? 1 : 0;
        sideways = dist > keep + 2 ? 0.15 : 0.5;
      } else if (dist > keep + 4) along = 1;
      else if (dist < keep - 5) along = -0.8;
      // Unseen: in close for the first blow, where it would otherwise stand off.
      if (unseen && !slipping && dist > keep) along = 1;
      if (tick >= this.strafeUntil) {
        const was = this.strafe;
        this.strafe = rng() < 0.5 ? -1 : 1;
        if (this.strafe !== was) this.turnTick = tick;
        const pace = skill >= STRAFE.minSkill ? STRAFE : STRAFE.clumsy;
        this.strafeUntil = tick + ticks(pace.least + rng() * pace.span);
      }
      if (along > 0 && dist > keep + 12 && !goal) {
        // A long way off: take the proper route rather than a straight line into a wall.
        const steer = this.follow(target.pos, tick);
        wantX = steer.x;
        wantZ = steer.z;
      } else {
        wantX = nx * along + -nz * this.strafe * sideways;
        wantZ = nz * along + nx * this.strafe * sideways;
      }
      // Told to attack, it does not give ground.
      const pushing = this.order?.call === 'push' && tick < this.order.until;
      if (this.yields && !pushing && this.outnumbered(goal)) {
        // Alone against a crowd: back toward friends, or toward home, sidestepping as it goes.
        const to = this.rally ?? u.hero?.spawn.pos ?? null;
        if (to) {
          const steer = this.follow(to, tick);
          wantX = steer.x - nz * this.strafe * 0.4;
          wantZ = steer.z + nx * this.strafe * 0.4;
        }
      }
      if (goal) {
        // The fight is over a place, so it is fought from that place.
        const away = Math.hypot(goal.pos.x - u.pos.x, goal.pos.z - u.pos.z);
        const targetOut = Math.hypot(target.pos.x - goal.pos.x, target.pos.z - goal.pos.z) - goal.radius;
        if (away > goal.radius + GOAL_FAR) {
          // A long way off: keep walking there, shooting on the way, unless the enemy is in the bot's face.
          if (dist > GOAL_FIGHT_NEAR) {
            const steer = this.toGoal(goal, tick);
            wantX = steer.x;
            wantZ = steer.z;
          }
        } else if (away > goal.radius * 0.8) {
          // At its edge or just outside: drift back in. Someone who fights hand to hand may stay on an enemy who is in it too.
          if (!(profile.melee && targetOut < 2 && dist < keep + 6)) {
            const steer = this.toGoal(goal, tick);
            wantX = wantX * 0.45 + steer.x;
            wantZ = wantZ * 0.45 + steer.z;
          }
        } else if (profile.melee && targetOut > 4) {
          // Inside, with the enemy well outside: hold the ground rather than be drawn off it.
          wantX = -nz * this.strafe * 0.5;
          wantZ = nx * this.strafe * 0.5;
        }
      }
      if (sim.map.deadlyFall && !this.groundAhead(wantX, wantZ)) {
        // That way lies a drop into the river. Try the other way next.
        this.strafe = -this.strafe;
        this.strafeUntil = tick + ticks(0.6);
        wantX = wantZ = 0;
      }
      // Now and then a hop, to be harder to hit: never where it would carry the bot off an edge.
      if (rng() < 0.004 && !this.careful && this.hopSafe(wantX, wantZ)) this.jumpTick = tick;
    } else if (goal) {
      // Nobody in plain sight: be where the match is decided, not off after someone who slipped away.
      if (target && tick - this.seenTick >= MEMORY_TICKS) this.target = null;
      if (goal.contested) {
        // But somebody is there, out of sight on the cart's far side: go round it to find them.
        if (this.circleTick === 0) this.circleTick = tick + CIRCLE_TICKS;
        else if (tick >= this.circleTick) {
          this.spotAngle += CIRCLE_STEP;
          this.circleTick = tick + CIRCLE_TICKS;
        }
      }
      const steer = this.toGoal(goal, tick);
      wantX = steer.x;
      wantZ = steer.z;
    } else if (target && tick - this.seenTick < MEMORY_TICKS) {
      // Lost sight: head for where the enemy was last seen.
      const steer = this.follow(this.seenAt, tick);
      wantX = steer.x;
      wantZ = steer.z;
      if (Math.hypot(this.seenAt.x - u.pos.x, this.seenAt.z - u.pos.z) < 1.5) this.target = null;
    } else {
      this.target = null;
      const steer = this.roam(tick);
      wantX = steer.x;
      wantZ = steer.z;
    }

    // What a team mate asked for, over what the bot would do of itself.
    // Coming to the caller, or healing them, ends with them; the rest go on.
    const order = this.order && tick < this.order.until && (this.order.from.alive || (this.order.call !== 'group' && this.order.call !== 'heal')) ? this.order : null;
    if (!order) this.order = null;
    const asked = order ? this.answer(order, goal, fighting, tick) : null;
    if (asked) {
      wantX = asked.x * asked.share + wantX * (1 - asked.share);
      wantZ = asked.z * asked.share + wantZ * (1 - asked.share);
    }

    // Teamplay regroup awareness (normal+, outside overtime): hold/rally near safe staging ground when 2+ allies fell
    // instead of trickling 1v4, unless engaged at close range, under fire, holding an objective, or following a team call.
    const engagedClose = (fighting && dist <= GOAL_FIGHT_NEAR * 2) || tick - u.lastDamagedTick < UNDER_FIRE_TICKS;
    if (!order && !engagedClose) {
      const rally = this.regroupAt(goal, tick);
      if (rally) {
        const away = Math.hypot(rally.x - u.pos.x, rally.z - u.pos.z);
        if (away > TEAMPLAY.regroupHold) {
          const steer = this.follow(rally, tick);
          wantX = steer.x;
          wantZ = steer.z;
        } else {
          wantX = 0;
          wantZ = 0;
        }
      }
    }

    // Mender critical-ally triage (normal+): close distance to an ally below 45% HP so heals/shields reach them.
    if (
      !order &&
      skill >= TEAMPLAY.minSkill &&
      roleOf(u) === 'mender' &&
      this.criticalAlly &&
      this.criticalAlly.alive &&
      this.criticalAlly.hp < this.criticalAlly.maxHp * TEAMPLAY.criticalAlly
    ) {
      const ca = this.criticalAlly;
      const away = Math.hypot(ca.pos.x - u.pos.x, ca.pos.z - u.pos.z);
      const onOvertimeGoal = goal?.overtime === true && Math.hypot(goal.pos.x - u.pos.x, goal.pos.z - u.pos.z) < goal.radius;
      if (!onOvertimeGoal && (away > TEAMPLAY.criticalReach || this.ally !== ca)) {
        const steer = this.follow(ca.pos, tick);
        wantX = steer.x;
        wantZ = steer.z;
      }
    }

    // Badly hurt, with a healer of its own near: back off to them, still shooting, until mended. Not while pushing, as asked.
    const mender = order?.call === 'push' ? null : this.fallBack(tick, fighting ? target : null, dist, goal);
    if (mender) {
      const away = Math.hypot(mender.pos.x - u.pos.x, mender.pos.z - u.pos.z);
      if (away > FALL_BACK.close) {
        const steer = this.follow(mender.pos, tick);
        wantX = steer.x;
        wantZ = steer.z;
      } else if (fighting && target) {
        // Beside them: side to side, giving the enemy nothing to close on.
        const tx = target.pos.x - u.pos.x, tz = target.pos.z - u.pos.z, d = Math.hypot(tx, tz) || 1;
        wantX = (-tz / d) * this.strafe * 0.8 - (tx / d) * 0.3;
        wantZ = (tx / d) * this.strafe * 0.8 - (tz / d) * 0.3;
      }
    }

    // The cat has had the worst of it: back out on four fast legs while the form lasts.
    if (stance === 'cat' && !this.peel && skill >= CAT.minSkill) {
      const whole = u.hp + u.shield;
      if (this.catWhole - whole >= u.maxHp * CAT.lost || whole < u.maxHp * CAT.low) {
        this.peel = true;
        this.awayUntil = tick + ticks(CAT.most);
      }
    }
    // Got away from a fight it was losing: keep going, toward its healer, friends or home, still shooting.
    if (tick < this.awayUntil) {
      const held = goal !== null && Math.hypot(goal.pos.x - u.pos.x, goal.pos.z - u.pos.z) < goal.radius + GOAL_FAR;
      if (held || order?.call === 'push' || (!this.peel && u.hp + u.shield >= u.maxHp * AWAY.until)) this.awayUntil = 0;
      else {
        const to = this.healerNear() ?? this.rally ?? u.hero?.spawn.pos ?? null;
        if (to && Math.hypot(to.x - u.pos.x, to.z - u.pos.z) > FALL_BACK.close) {
          const steer = this.follow(to, tick);
          wantX = steer.x;
          wantZ = steer.z;
          if (fighting && target) {
            // Sidestepping as it goes, to be harder to hit.
            const tx = target.pos.x - u.pos.x, tz = target.pos.z - u.pos.z, d = Math.hypot(tx, tz) || 1;
            wantX -= (tz / d) * this.strafe * 0.3;
            wantZ += (tx / d) * this.strafe * 0.3;
          }
        }
      }
    }

    // Badly hurt, with a healing draught standing a short run away: go and drink it, still fighting on the way.
    // Not while pushing, as asked.
    const draught = order?.call === 'push' ? null : this.draughtFor(tick, fighting ? target : null);
    if (draught) {
      const steer = this.follow(draught, tick);
      wantX = steer.x;
      wantZ = steer.z;
    }

    // Out from under a strike about to land, and off burning ground.
    const harm = this.harm(tick, goal);
    if (harm) {
      const way = this.clearWay(harm.x, harm.z);
      if (way) {
        const keep = harm.urgent ? 0.2 : 0.5;
        wantX = way.x + wantX * keep;
        wantZ = way.z + wantZ * keep;
      }
    }

    // ------------------------------------------------------- which ability
    const cool = hero.cooldown ?? {};
    let task = this.task;
    // A shape or a ride changes what the F does; the rogue's veil leaves it hers.
    const ownF = !stance || stance === 'veiled';
    if (
      !harm?.urgent &&
      this.escape &&
      !hero.targeting &&
      ownF &&
      cool.f === 0 &&
      task?.use !== ESCAPE_USE &&
      skill >= ESCAPE.minSkill &&
      this.cornered(tick, fighting ? target : null, dist, profile, goal)
    ) {
      // Nearly beaten and still being hit: the F gets it away, before it is too late to.
      const way = this.fleeWay();
      if (way) {
        this.escapeWay = { x: way.x, z: way.z, impact: tick };
        this.awayUntil = tick + ticks(FLEE.turn + AWAY.most);
        task = this.task = { slot: 'f', use: ESCAPE_USE, ally: null, pressed: false, holdLeft: 1, deadline: tick + ticks(FLEE.turn) };
      }
    }
    if (
      tick >= this.awayUntil &&
      task?.use !== ESCAPE_USE &&
      skill >= ESCAPE.minSkill &&
      (!this.escape || cool.f !== 0 || !ownF) &&
      this.cornered(tick, fighting ? target : null, dist, profile, goal)
    ) {
      // Nearly beaten under the blows with nothing to get away with: back off all the same.
      this.awayUntil = tick + ticks(AWAY.most);
    }
    if (task?.use === ESCAPE_USE && this.escapeWay && !harm) {
      // On its way out: walking that way too, for an F that carries it the way it walks.
      wantX = this.escapeWay.x;
      wantZ = this.escapeWay.z;
    }
    if (task && (tick > task.deadline || (task.ally && !task.ally.alive))) {
      this.rest(task, tick, 0.5);
      task = this.task = null;
    }
    if (this.escapeWay && task?.use !== ESCAPE_USE) this.escapeWay = null;
    if (
      harm?.urgent &&
      this.escape &&
      !hero.targeting &&
      ownF &&
      cool.f === 0 &&
      task?.use !== ESCAPE_USE &&
      (!task || !task.pressed) &&
      skill >= ESCAPE.minSkill &&
      harm.depth - DODGE.margin > (HERO_DATA[hero.heroId as HeroId]?.moveSpeed ?? 6) * (harm.left / TICK_RATE) * ESCAPE.walkShare &&
      (this.escape === 'still' || this.landsSafe(harm.x, harm.z))
    ) {
      // Too deep under it to walk out in time: the F gets it clear.
      this.escapeWay = { x: harm.x, z: harm.z, impact: tick + harm.left };
      task = this.task = { slot: 'f', use: ESCAPE_USE, ally: null, pressed: false, holdLeft: 1, deadline: tick + harm.left };
    }
    const escaping = task?.use === ESCAPE_USE ? this.escapeWay : null;
    if (!task && !hero.targeting) {
      const menderTriage =
        skill >= TEAMPLAY.minSkill &&
        roleOf(u) === 'mender' &&
        this.ally !== null &&
        this.ally.alive &&
        this.ally.hp < this.ally.maxHp * TEAMPLAY.criticalAlly &&
        u.hp >= u.maxHp * TEAMPLAY.criticalAlly;
      for (const slot of SLOTS) {
        if (tick < this.nextTry[slot]) continue;
        const ready = slot === 'ult' ? (hero.ult ?? 0) >= 100 && !hero.ultLocked : cool[slot] === 0;
        if (!ready) {
          this.readyAt[slot] = 0;
          continue;
        }
        const slow = this.world.ease?.abilities ?? 0;
        if (slow > 0) {
          if (this.readyAt[slot] === 0) this.readyAt[slot] = tick + ticks(rng() * slow);
          if (tick < this.readyAt[slot]) continue;
        }
        const uses = profile.uses[slot];
        const use = menderTriage
          ? uses?.find((w) => w.when === 'allyHurt' && this.isTimeFor(w, reacted, dist, tick)) ??
            uses?.find((w) => this.isTimeFor(w, reacted, dist, tick))
          : uses?.find((w) => this.isTimeFor(w, reacted, dist, tick));
        if (!use) continue;
        // Unseen, nothing that would give it away on an enemy.
        if (unseen && (use.when === 'enemy' || use.aim === 'enemy' || use.aim === 'enemyFeet')) continue;
        // Normal+ bots avoid wasting a non-crowd offensive ult on a single nearly-dead target while still patient.
        if (
          slot === 'ult' &&
          use.when === 'enemy' &&
          !use.crowd &&
          skill >= TEAMPLAY.minSkill &&
          this.patient(tick) &&
          !this.lastStand(tick) &&
          target &&
          target.hp + target.shield < target.maxHp * FINISH_SHARE &&
          !this.isControlled(target, tick) &&
          this.cluster(target.pos, 10).count < 2
        ) {
          continue;
        }
        if (use.chance !== undefined && rng() >= use.chance) continue;
        if (slot === 'ult') this.ultCrowd = use.crowd && use.crowd.around !== 'self' ? use.crowd.radius : 0;
        task = this.task = {
          slot,
          use,
          ally: use.when === 'allyHurt' || use.aim === 'ally' || use.aim === 'allyFeet' ? this.ally : null,
          pressed: false,
          holdLeft: Math.max(1, ticks(use.hold ?? 0)),
          deadline: tick + ticks(1.5),
        };
        break;
      }
    }

    // ---------------------------------------------------------- where to look
    let aimYaw = this.yaw, aimPitch = 0;
    let aimError = Math.PI;
    let quick = reacted;
    // What the hands are busy pointing at: the task's spot, or else the enemy.
    let point: V3 | null = null;
    let pointIsEnemy = false;
    const aim = task?.use.aim ?? 'none';
    const escapeLook = escaping && (this.escape === 'look' || this.escape === 'back');
    if (escapeLook) {
      // Turned to face the way out (or, for a leap backward, away from it), level, to step clear.
      const back = this.escape === 'back' ? -1 : 1;
      aimYaw = Math.atan2(-escaping.x * back, -escaping.z * back);
      aimPitch = 0;
      aimError = Math.hypot(angleGap(this.yaw, aimYaw), this.pitch);
      quick = true;
    } else if (task && aim === 'ownFeet') {
      // A step ahead on the ground, the way the bot is already facing.
      point = v3(u.pos.x - Math.sin(this.yaw) * 1.5, u.pos.y, u.pos.z - Math.cos(this.yaw) * 1.5);
    } else if (task && task.ally && aim === 'ally') {
      point = v3(task.ally.pos.x, task.ally.pos.y + task.ally.height * 0.55, task.ally.pos.z);
    } else if (task && task.ally && aim === 'allyFeet') {
      point = v3(task.ally.pos.x, task.ally.pos.y, task.ally.pos.z);
    } else if (fighting && target) {
      const feet = hero.targeting || aim === 'enemyFeet' || (aim === 'none' && profile.groundShot === true);
      const flight = Number.isFinite(profile.shotSpeed) ? dist / profile.shotSpeed : 0;
      const lead = feet ? 0.6 : flight;
      // A lobbed shot drops on the way: aim that much higher.
      const drop = feet || !profile.shotGravity
        ? 0
        : 0.5 * profile.shotGravity * flight * flight - Math.tan(((profile.shotLoftDegrees ?? 0) * Math.PI) / 180) * dist;
      point = v3(
        target.pos.x + target.vel.x * lead,
        target.pos.y + (feet ? 0 : target.height * 0.55) + Math.max(0, drop),
        target.pos.z + target.vel.z * lead,
      );
      // An ultimate that lands on an area goes down in the middle of clustered enemies, or onto a CC'd enemy.
      const ultArea = (hero.targeting || task?.slot === 'ult') && feet ? this.ultCrowd : 0;
      if (ultArea > 0 && skill >= CROWD_AIM_SKILL) {
        const crowd = this.cluster(target.pos, ultArea, lead);
        if (crowd.count >= 2) point = v3(crowd.x, target.pos.y, crowd.z);
        else {
          const cc = this.controlledNear(target.pos, ultArea, tick);
          if (cc) point = v3(cc.pos.x, cc.pos.y, cc.pos.z);
        }
      }
      pointIsEnemy = true;
    }
    if (escapeLook) {
      this.wobbleYaw *= 0.5;
      this.wobblePitch *= 0.5;
    } else if (point) {
      const ax = point.x - eye.x, ay = point.y - eye.y, az = point.z - eye.z;
      aimYaw = Math.atan2(-ax, -az);
      aimPitch = Math.atan2(ay, Math.hypot(ax, az));
      aimError = Math.hypot(angleGap(this.yaw, aimYaw), aimPitch - this.pitch);
      if (!pointIsEnemy) quick = true;
      // A hand never holds perfectly still: the aim point drifts around the target.
      const spread = (0.012 + (1 - skill) * 0.045) * (this.world.ease?.aim ?? 1);
      this.wobbleYaw += -this.wobbleYaw * 2.2 * DT + (rng() - 0.5) * spread * 0.9;
      this.wobblePitch += -this.wobblePitch * 2.2 * DT + (rng() - 0.5) * spread * 0.5;
    } else if (Math.hypot(wantX, wantZ) > 0.1) {
      aimYaw = Math.atan2(-wantX, -wantZ);
      this.wobbleYaw *= 0.9;
      this.wobblePitch *= 0.9;
    } else if (goal) {
      // Standing where it should be with nobody about: watch the way the other team comes from.
      const from = this.enemyHome();
      if (from) aimYaw = Math.atan2(-(from.x - u.pos.x), -(from.z - u.pos.z));
      this.wobbleYaw *= 0.9;
      this.wobblePitch *= 0.9;
    }
    const turnLimit = (4.5 + skill * 6) * DT;
    const follow = Math.min(1, (quick || !fighting ? 9 + skill * 9 : 2) * DT);
    const dYaw = angleGap(this.yaw, aimYaw + this.wobbleYaw) * follow;
    const dPitch = (aimPitch + this.wobblePitch - this.pitch) * follow;
    this.yaw += Math.max(-turnLimit, Math.min(turnLimit, dYaw));
    this.pitch += Math.max(-turnLimit, Math.min(turnLimit, dPitch));
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch));

    // ------------------------------------------------------------- what to press
    let buttons = 0;
    const sure = profile.melee ? 0.5 : Math.max(0.03, Math.atan2(0.9, Math.max(1, dist)));
    const onEnemy = pointIsEnemy && aimError < sure;

    if (hero.targeting) {
      // The ultimate is waiting for a spot: steady the aim on the ground, then confirm.
      if (this.ultSince === 0) this.ultSince = tick;
      this.ultSteady = fighting && point && this.groundMiss(point, eye) < this.spotTolerance() ? this.ultSteady + 1 : 0;
      const waited = tick - this.ultSince;
      if (this.fireHold > 0) this.fireHold--;
      else if (this.ultSteady > 8 || waited > TICK_RATE * 2.5) {
        buttons |= BTN.FIRE;
        this.fireHold = 6;
      }
    } else {
      this.ultSince = 0;
      this.ultSteady = 0;
      let busy = false;
      if (task) {
        const use = task.use;
        // Abilities aimed at an enemy wait for the bot to have noticed them; the rest only need the aim.
        // A spot on the ground is lined up by where the crosshair meets the ground: looking along the ground from
        // a little way off, a hair too high puts the spot metres too far.
        const lined = escaping
          ? this.escape === 'still'
            ? escaping.impact - tick <= ESCAPE.lastMoment
            : escapeLook
              ? aimError < ESCAPE.aim
              : true
          : aim === 'none' ||
          (aim === 'enemyFeet'
            ? reacted && point !== null && this.groundMiss(point, eye) < this.spotTolerance()
            : aim === 'enemy'
              ? reacted && (use.hold !== undefined || aimError < Math.max(sure, 0.2))
              : aimError < POINT_AIM);
        if (!task.pressed && lined) task.pressed = true;
        if (task.pressed) {
          busy = true;
          task.holdLeft--;
          // A charged shot goes off on release, so keep it in until the aim is true (but not for ever).
          const steadying = use.releaseOnTarget === true && fighting && !onEnemy && task.holdLeft > -TICK_RATE;
          if (task.holdLeft >= 0 || steadying) buttons |= BUTTON[task.slot];
          else {
            this.rest(task, tick);
            this.task = null;
          }
          // Let go of the trigger, so that a click the ability then asks for counts as a new press.
          if (task.slot === 'ult') this.fireHold = 4;
        } else if (!pointIsEnemy) busy = true; // Looking somewhere else to line it up.
      }

      if (!busy && reacted && !unseen) {
        if (this.fireHold > 0) this.fireHold--;
        else if (dist < profile.range && onEnemy && this.triggerFree(tick)) {
          // A main attack that goes off once a click is clicked at a steady pace, not held down.
          if (!profile.clickEvery) buttons |= BTN.FIRE;
          else if (tick - this.lastClick >= ticks(profile.clickEvery)) {
            buttons |= BTN.FIRE;
            this.lastClick = tick;
          }
        }
      }
    }

    // Never into the other team's gatehouse, which burns (`GATE_WARD`): a bot stops at its gateway, and one knocked
    // or carried inside makes for the way out.
    const wards = this.world.sim.wards;
    if (wards.length > 0) {
      const inside = foeWardAt(wards, u.pos, u.team);
      if (inside) {
        const out = this.follow(inside.door, tick);
        wantX = out.x;
        wantZ = out.z;
      } else if ((wantX !== 0 || wantZ !== 0) && foeWardAt(wards, v3(u.pos.x + wantX * WARD_LOOK, u.pos.y, u.pos.z + wantZ * WARD_LOOK), u.team)) {
        wantX = 0;
        wantZ = 0;
      }
    }

    // ------------------------------------------------------------- unsticking
    const wantsToMove = Math.hypot(wantX, wantZ) > 0.3;
    if (tick - this.checkTick >= TICK_RATE / 2) {
      const moved = Math.hypot(u.pos.x - this.checkPos.x, u.pos.z - this.checkPos.z);
      // Turning about on the spot is not being stuck, though the bot ends the half second near where it began.
      const turned = tick - this.turnTick <= TICK_RATE / 2;
      if (wantsToMove && moved < 0.35 && tick >= u.frozenUntil && !turned) {
        this.stuck++;
        this.jumpTick = tick;
        this.strafe = -this.strafe;
        this.repathTick = 0;
        // Cutting a corner of the route may be what stuck it, beside a stair say: walk it exactly for a while.
        this.precise = tick + PRECISE_TICKS;
        // Still nowhere after a jump and a side-step: it is wedged, in a gap its legs fit and its shoulders do not
        // say, with the next point of its route on the far side. A new route would start from that same point, so
        // it walks back out, away from where it was pushing, and finds its way from there.
        if (this.stuck === BACK_OUT_AFTER && this.walledIn(wantX, wantZ)) {
          const push = Math.hypot(wantX, wantZ);
          this.backOutX = -wantX / push;
          this.backOutZ = -wantZ / push;
          this.backOutUntil = tick + BACK_OUT_TICKS;
        }
        if (this.stuck >= 3) {
          this.goal = -1;
          this.path = [];
          this.stuck = 0;
        }
      } else this.stuck = 0;
      this.checkTick = tick;
      this.checkPos = v3(u.pos.x, u.pos.y, u.pos.z);
    }
    if (tick < this.backOutUntil) {
      wantX = this.backOutX;
      wantZ = this.backOutZ;
      // The way is found afresh from where it comes out.
      this.repathTick = 0;
    }
    if (this.jumpTick === tick || this.ropeJump === tick) buttons |= BTN.JUMP;

    // Movement keys are relative to the view, so turn the wanted direction into them.
    const len = Math.hypot(wantX, wantZ);
    if (len > 1) {
      wantX /= len;
      wantZ /= len;
    }
    if (this.careful) {
      wantX *= CAREFUL;
      wantZ *= CAREFUL;
    }
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    return {
      moveX: wantX * cos - wantZ * sin,
      moveZ: -wantX * sin - wantZ * cos,
      yaw: this.yaw,
      pitch: this.pitch,
      buttons,
    };
  }

  /**
   * Whether it is the map that stops the bot going the way it wants, standing on the ground with nobody against
   * it: not a root or a stun, a leap it is in the middle of, or an enemy's body.
   */
  private walledIn(wantX: number, wantZ: number): boolean {
    const u = this.unit;
    const mover = u.hero?.mover;
    if (!mover || !u.grounded) return false;
    for (const o of this.world.sim.units) {
      // Anyone a body bumps into: a hero, a totem, a practice dummy. Skeletons are walked through.
      if (o === u || !o.alive || o.summon?.walks) continue;
      if (Math.abs(o.pos.y - u.pos.y) < 2 && Math.hypot(o.pos.x - u.pos.x, o.pos.z - u.pos.z) < BACK_OUT_CLEAR) return false;
    }
    const push = Math.hypot(wantX, wantZ);
    return this.world.sim.collision.sweep(mover, u.pos, v3(wantX / push, 0, wantZ / push), BACK_OUT_ROOM) < BACK_OUT_ROOM / 2;
  }

  /** True if now is the moment an ability is for. */
  private isTimeFor(use: AbilityUse, reacted: boolean, dist: number, tick: number): boolean {
    const u = this.unit;
    const near = use.near ?? 0, far = use.far ?? Infinity;
    const hitLately = tick - u.lastDamagedTick;
    switch (use.when) {
      case 'enemy':
        // Nothing is spent on a foe in their own gatehouse: they mend, and a rush or leap after them ends in the fire.
        return reacted && dist >= near && dist <= far && this.crowded(use, tick) && !this.intoWard(this.target) && this.worthDiving(use);
      case 'underFire':
        return reacted && dist >= near && dist <= far && hitLately < UNDER_FIRE_TICKS;
      case 'hurt':
        return (
          u.hp < u.maxHp * (use.below ?? 0.5) &&
          (hitLately < FIGHT_MEMORY_TICKS || tick - this.seenTick < FIGHT_MEMORY_TICKS)
        );
      case 'allyHurt': {
        const ally = this.ally;
        const o = this.order;
        const asked = o?.call === 'heal' && o.from === ally && tick < o.until;
        if (!ally || !ally.alive || ally.hp >= ally.maxHp * (asked ? Math.max(use.below ?? 0.5, ORDERS.healBelow) : use.below ?? 0.5)) return false;
        const d = Math.hypot(ally.pos.x - u.pos.x, ally.pos.y - u.pos.y, ally.pos.z - u.pos.z);
        return d >= near && d <= far && this.enoughHurt(use, tick);
      }
    }
  }

  /**
   * False while a bot that fires in bursts is between them. Each burst is followed by a pause long enough
   * that the trigger is down for only the bot's share of the time.
   */
  private triggerFree(tick: number): boolean {
    const share = this.world.ease?.trigger ?? 1;
    if (share >= 1) return true;
    if (tick < this.pauseEnd) return false;
    if (tick < this.burstEnd) return true;
    if (this.burstEnd > this.pauseEnd) {
      // The burst is over: pause, in proportion to how long it was.
      const burst = this.burstEnd - this.pauseEnd;
      this.pauseEnd = tick + Math.round((burst * (1 - share)) / Math.max(share, 0.05) * (0.7 + this.world.rng() * 0.6));
      return false;
    }
    // The pause is over, or this is the first shot: a new burst.
    const { rng } = this.world;
    this.pauseEnd = tick;
    this.burstEnd = tick + ticks(BURST[0] + rng() * (BURST[1] - BURST[0]));
    return true;
  }

  /** Puts a button aside for a while after using it (or after failing to line it up). */
  private rest(task: Task, tick: number, seconds?: number): void {
    const [low, high] = task.use.rest ?? [0.5, 1.5];
    const wait = seconds ?? low + this.world.rng() * (high - low);
    this.nextTry[task.slot] = tick + ticks(wait);
  }

  /** Picks whom to fight: the nearest enemy in plain view, with some loyalty to the current one. */
  private look(tick: number): void {
    const { sim, skill, rng } = this.world;
    const u = this.unit;
    const eye = v3(u.pos.x, u.pos.y + BODY.eyeHeight, u.pos.z);
    let best: Unit | null = null;
    let bestScore = Infinity;
    let hurt: Unit | null = null;
    let hurtShare = 1;
    let crit: Unit | null = null;
    let critShare: number = TEAMPLAY.criticalAlly;
    let bestSaw = -Infinity;
    this.seen = [];
    this.friends = [];
    this.beside = 0;
    this.rally = null;
    let rallyD = Infinity;
    const alliedMenders: Unit[] = [];
    if (skill >= TEAMPLAY.minSkill) {
      for (const other of sim.units) {
        if (other !== u && other.alive && !other.removed && other.hero && other.team === u.team && roleOf(other) === 'mender') {
          alliedMenders.push(other);
        }
      }
    }
    const hereOrder = this.order?.call === 'here' && tick < this.order.until ? this.order : null;
    for (const other of sim.units) {
      if (other === u || !other.alive || other.removed || this.world.ignores?.(other)) continue;
      const d = Math.hypot(other.pos.x - u.pos.x, other.pos.y - u.pos.y, other.pos.z - u.pos.z);
      if (d > SIGHT_RANGE) continue;
      const chest = v3(other.pos.x, other.pos.y + other.height * 0.6, other.pos.z);
      if (other.team === u.team) {
        if (other.hero) {
          if (d <= OUTNUMBERED.friends) this.beside++;
          else if (d < rallyD) {
            rallyD = d;
            this.rally = v3(other.pos.x, other.pos.y, other.pos.z);
          }
        }
        // A teammate who is hurt: remember them, and which is worst hurt, for heroes who can help.
        const share = other.hp / other.maxHp;
        if (other.hero && d <= ALLY_RANGE && share < critShare) {
          crit = other;
          critShare = share;
        }
        if (other.hero && d <= ALLY_RANGE && share < 0.9 && sim.collision.lineOfSight(eye, chest)) {
          this.friends.push({ unit: other, d });
          if (share < hurtShare) {
            hurt = other;
            hurtShare = share;
          }
        }
        continue;
      }
      // Nobody can fight what they cannot see: the hidden and the untouchable are passed over.
      if (!sim.canBeTargeted(other)) continue;
      if (!this.noticed(other, d, tick)) continue;
      if (!sim.collision.lineOfSight(eye, chest)) continue;
      if (other.hero) this.seen.push(other);
      const saw = this.sawAt.get(other.id) ?? -Infinity;
      this.sawAt.set(other.id, tick);
      // Heroes first: a skeleton or a totem is only worth it when nobody else is about.
      let score = other.hero || other.dummy ? d : d * 1.6 + 6;
      if (other.hero) score *= this.appeal(other, eye, chest, tick);
      if (other.hero && this.sheltered(other)) score *= WARD_SHUN;
      if (other === this.target) score *= 0.7;
      if (other === this.focus && tick < this.focusUntil) score *= ORDERS.focus;
      if (other.hero && skill >= TEAMPLAY.minSkill) {
        // Support peel: prioritize enemies diving an allied Mender.
        for (const m of alliedMenders) {
          if (Math.hypot(other.pos.x - m.pos.x, other.pos.z - m.pos.z) <= TEAMPLAY.peelRange) {
            score *= TEAMPLAY.peelFactor;
            break;
          }
        }
        // Focus-fire enemies near a teammate's "Over here" ping.
        if (hereOrder && Math.hypot(other.pos.x - hereOrder.at.x, other.pos.z - hereOrder.at.z) <= ORDERS.near * 2) {
          score *= TEAMPLAY.hereFactor;
        }
      }
      if (score < bestScore) {
        bestScore = score;
        best = other;
        bestSaw = saw;
      }
    }
    this.criticalAlly = crit;
    this.ally = hurt;
    // Asked for healing: the one who asked, if they are within reach and in sight (unless another visible ally is critical).
    const o = this.order;
    if (o?.call === 'heal' && tick < o.until && o.from.alive && o.from.hp < o.from.maxHp) {
      const callerCritical = o.from.hp < o.from.maxHp * TEAMPLAY.criticalAlly;
      const keepCritical = skill >= TEAMPLAY.minSkill && hurt !== null && hurtShare < TEAMPLAY.criticalAlly && !callerCritical;
      if (!keepCritical) {
        const d = Math.hypot(o.from.pos.x - u.pos.x, o.from.pos.y - u.pos.y, o.from.pos.z - u.pos.z);
        if (d <= ALLY_RANGE && sim.collision.lineOfSight(eye, v3(o.from.pos.x, o.from.pos.y + o.from.height * 0.6, o.from.pos.z))) this.ally = o.from;
      }
    }
    if (best) {
      if (best !== this.target || !this.targetSeen) {
        const slow = this.world.ease?.react ?? 0;
        const known = tick - bestSaw <= SWITCH.known * TICK_RATE;
        const quick = ticks(SWITCH.quick + (1 - skill) * SWITCH.quickSlow);
        if (known && slow === 0) {
          // One it already has in view: only the turn to them.
          this.reactTick = Math.max(this.reactTick, tick + quick);
        } else {
          // Noticing someone takes a moment, longer for a clumsier bot.
          const fresh = ticks(0.14 + (1 - skill) * 0.35 + slow + rng() * (0.12 + slow * 0.5));
          // One already in view, for a bot held back less than Normal's: part of the way from the turn to the whole moment.
          const part = known ? Math.min(1, slow / SWITCH.held) : 1;
          this.reactTick = part < 1 ? Math.max(this.reactTick, tick + Math.round(quick + (fresh - quick) * part)) : tick + fresh;
        }
      }
      this.target = best;
      this.targetSeen = true;
      this.seenAt = v3(best.pos.x, best.pos.y, best.pos.z);
      this.seenTick = tick;
    } else {
      this.targetSeen = false;
      if (this.target && !this.target.alive) this.target = null;
    }
  }

  /**
   * How much rather a bot fights this enemy hero than the nearest one, as a factor on how far off they are:
   * under 1 draws it, over 1 puts it off. A sharp bot finishes the nearly beaten, joins in on whoever its
   * team is already hitting, goes for the healer, and leaves alone anyone it cannot hurt just now. A clumsy
   * one mostly fights whoever is nearest.
   */
  private appeal(other: Unit, eye: V3, chest: V3, tick: number): number {
    const { sim, skill } = this.world;
    let f = 1;
    const left = Math.min(1, (other.hp + other.shield) / other.maxHp);
    f *= 1 - PICK.finish * (1 - left);
    if (tick - other.lastDamagedTick < PICK.focusTicks) f *= PICK.focus;
    if (roleOf(other) === 'mender') f *= PICK.healer;
    if (sim.isImmune(other)) f *= PICK.untouchable;
    else if (sim.barrierBetween(eye, chest, this.unit.team)) f *= PICK.walled;
    return 1 + (f - 1) * skill;
  }

  /**
   * Which way to step to get out of harm, or null where the bot stands clear: from under a strike the other
   * team has marked on the ground (`urgent`), or off ground they have set burning. Ground is stood on all the
   * same inside the place an objective asks the bot to hold. A clumsy bot is slow to notice a mark, and misses some.
   */
  private harm(tick: number, goal: BotGoal | null): Harm | null {
    const { sim, skill } = this.world;
    const u = this.unit;
    const notice = ticks(DODGE.notice + (1 - skill) * DODGE.noticeSlow);
    const spotted = DODGE.spotted + (1 - DODGE.spotted) * skill;
    let best: Harm | null = null;
    let deepest = 0;
    const consider = (cx: number, cz: number, reach: number, id: number, side: number, left: number): void => {
      const urgent = left > 0;
      const dx = u.pos.x - cx, dz = u.pos.z - cz;
      const d = Math.hypot(dx, dz);
      const depth = reach - d;
      if (depth <= deepest || chanceOf(id, this.phase) >= spotted) return;
      deepest = depth;
      // Square in the middle: out to one side, each bot its own.
      const a = this.phase * 0.7 + side;
      best = d > 0.05 ? { x: dx / d, z: dz / d, urgent, depth, left } : { x: Math.sin(a), z: Math.cos(a), urgent, depth, left };
    };
    for (const s of sim.strikes) {
      // A strike sent at one hero follows them wherever they go: there is no stepping out from under it.
      if (s.team === u.team || s.target || tick >= s.impactTick || tick - s.startTick < notice) continue;
      if (Math.abs(s.pos.y - u.pos.y) > DODGE.height) continue;
      let cx = s.pos.x, cz = s.pos.z;
      if (s.length > 0) {
        // A line: the nearest point on it, so the step is out to the side.
        const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw);
        const t = Math.max(0, Math.min(s.length, (u.pos.x - s.pos.x) * fx + (u.pos.z - s.pos.z) * fz));
        cx = s.pos.x + fx * t;
        cz = s.pos.z + fz * t;
      }
      consider(cx, cz, s.radius + u.radius + DODGE.margin, s.id, s.yaw + Math.PI / 2, s.impactTick - tick);
    }
    if (best) return best;
    if (goal && Math.hypot(goal.pos.x - u.pos.x, goal.pos.z - u.pos.z) < goal.radius) return null;
    for (const z of sim.zones) {
      if (z.team === u.team || !HARMFUL.has(z.kind) || tick - z.startTick < notice) continue;
      if (Math.abs(z.pos.y - u.pos.y) > DODGE.height) continue;
      consider(z.pos.x, z.pos.z, z.radius + u.radius + 0.4, z.id + 7919, 0, 0);
    }
    return best;
  }

  /** True if `foe` stands in their own team's gatehouse, where they mend and where this bot would burn. */
  private sheltered(foe: Unit | null): boolean {
    return foe !== null && foeWardAt(this.world.sim.wards, foe.pos, this.unit.team) !== null;
  }

  /**
   * True if going at `foe` could carry this bot into the fire: they stand in their own gatehouse, or so near its
   * gate that a rush or leap at them goes on in.
   */
  private intoWard(foe: Unit | null): boolean {
    const wards = this.world.sim.wards;
    if (!foe || wards.length === 0) return false;
    const u = this.unit;
    const dx = foe.pos.x - u.pos.x, dz = foe.pos.z - u.pos.z, d = Math.hypot(dx, dz) || 1;
    const past = v3(foe.pos.x + (dx / d) * OVERSHOOT, foe.pos.y, foe.pos.z + (dz / d) * OVERSHOOT);
    return this.sheltered(foe) || foeWardAt(wards, past, u.team) !== null;
  }

  /**
   * True if the bot would notice this enemy, were nothing in the way: before its eyes, close enough to hear, heard
   * running or shooting, or anyone at all just after a blow lands on it. One it is already fighting it keeps in view.
   */
  private noticed(other: Unit, d: number, tick: number): boolean {
    const u = this.unit;
    if ((other === this.target && this.targetSeen) || d <= NOTICE.near || tick - u.lastDamagedTick < NOTICE.hitTicks) return true;
    const yaw = Math.atan2(-(other.pos.x - u.pos.x), -(other.pos.z - u.pos.z));
    if (Math.abs(angleGap(this.yaw, yaw)) <= NOTICE.view) return true;
    if (d <= NOTICE.steps && Math.hypot(other.vel.x, other.vel.z) >= NOTICE.running) return true;
    return d <= NOTICE.shots && ((other.hero?.lastButtons ?? 0) & LOUD) !== 0;
  }

  /** True if a step, leap or dash of a few metres that way comes down on ground the walk reaches, not over a drop. */
  private landsSafe(x: number, z: number): boolean {
    const u = this.unit;
    const { nav } = this.world;
    for (const d of ESCAPE.landing) if (!nav.standable(u.pos.x + x * d, u.pos.y, u.pos.z + z * d, ESCAPE.drop)) return false;
    return true;
  }

  /**
   * True if a hop now comes down on ground the walk reaches, whichever way the bot is carried: the way it is
   * already going, and the way it wants to go. A hop near an edge goes on over it.
   */
  private hopSafe(wantX: number, wantZ: number): boolean {
    const u = this.unit;
    const { nav } = this.world;
    for (const [x, z] of [[u.vel.x, u.vel.z], [wantX, wantZ]] as const) {
      const len = Math.hypot(x, z);
      if (len < 0.05) continue;
      for (const d of HOP_LANDING) if (!nav.standable(u.pos.x + (x / len) * d, u.pos.y, u.pos.z + (z / len) * d, LEDGE_DROP)) return false;
    }
    return true;
  }

  /** The direction nearest to `x, z` with ground to stand on a step ahead, or null if every way is a drop. */
  private clearWay(x: number, z: number): { x: number; z: number } | null {
    for (const turn of [0, 0.9, -0.9, 1.6, -1.6]) {
      const c = Math.cos(turn), s = Math.sin(turn);
      const wx = x * c - z * s, wz = x * s + z * c;
      if (this.groundAhead(wx, wz)) return { x: wx, z: wz };
    }
    return null;
  }

  /**
   * Enemy heroes in plain view within `radius` of `at`: how many, and the middle of them, each taken where
   * they will be `lead` seconds on.
   */
  private cluster(at: V3, radius: number, lead = 0): { count: number; x: number; z: number } {
    let count = 0, x = 0, z = 0;
    for (const e of this.seen) {
      if (!e.alive || Math.hypot(e.pos.x - at.x, e.pos.z - at.z) > radius || Math.abs(e.pos.y - at.y) > DODGE.height) continue;
      count++;
      x += e.pos.x + e.vel.x * lead;
      z += e.pos.z + e.vel.z * lead;
    }
    return count > 0 ? { count, x: x / count, z: z / count } : { count, x: at.x, z: at.z };
  }

  /**
   * How far from `point` the crosshair now meets the ground, in metres. A spot level with the eye or above it
   * is judged by the angle instead.
   */
  private groundMiss(point: V3, eye: V3): number {
    const dx = point.x - eye.x, dy = point.y - eye.y, dz = point.z - eye.z;
    const sinPitch = Math.sin(this.pitch);
    if (dy > -0.3 || sinPitch > -0.01) {
      const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
      return Math.hypot(angleGap(this.yaw, yaw), pitch - this.pitch) * Math.hypot(dx, dy, dz);
    }
    const along = (dy / sinPitch) * Math.cos(this.pitch);
    return Math.hypot(eye.x - Math.sin(this.yaw) * along - point.x, eye.z - Math.cos(this.yaw) * along - point.z);
  }

  /** How near a spot on the ground the crosshair must meet it before the bot presses: a steadier hand waits for nearer. */
  private spotTolerance(): number {
    return SPOT_NEAR + SPOT_NEAR_CLUMSY * (1 - this.world.skill);
  }

  /** True while the ultimate has been full only a short while, so it is still worth waiting for its moment. */
  private patient(tick: number): boolean {
    const wait = (ULT_PATIENCE + ULT_PATIENCE_SKILLED * this.world.skill) * TICK_RATE;
    return this.ultFullSince > 0 && tick - this.ultFullSince < wait;
  }

  /** True if the bot faces enough more enemies than it has friends beside it to give ground, outside any place it must hold. */
  private outnumbered(goal: BotGoal | null): boolean {
    const u = this.unit;
    if (goal && Math.hypot(goal.pos.x - u.pos.x, goal.pos.z - u.pos.z) < goal.radius + GOAL_FAR) return false;
    let enemies = 0;
    for (const e of this.seen) if (e.alive && Math.hypot(e.pos.x - u.pos.x, e.pos.z - u.pos.z) <= OUTNUMBERED.enemies) enemies++;
    return enemies >= this.beside + 1 + OUTNUMBERED.margin;
  }

  /**
   * True if the bot is nearly beaten and still being hit, by an enemy near enough to finish it: the moment to get
   * away. Not when the foe it is fighting is closer still to falling, and in reach: that one is finished first.
   */
  private cornered(tick: number, foe: Unit | null, dist: number, profile: BotProfile, goal: BotGoal | null): boolean {
    const u = this.unit;
    const whole = u.hp + u.shield;
    if (tick - u.lastDamagedTick >= UNDER_FIRE_TICKS) return false;
    const held = goal !== null && Math.hypot(goal.pos.x - u.pos.x, goal.pos.z - u.pos.z) < goal.radius + GOAL_FAR;
    const soon = !held && whole < u.maxHp * FLEE.burst && whole <= this.drain * FLEE.ahead;
    if (whole >= u.maxHp * FLEE.below && !soon) return false;
    if (foe && dist < profile.range && foe.hp + foe.shield < foe.maxHp * FLEE.finish) return false;
    return this.seen.some((e) => e.alive && Math.hypot(e.pos.x - u.pos.x, e.pos.z - u.pos.z) <= FLEE.near);
  }

  /**
   * Which way to get away: from the enemies near, weighted to the nearest, and toward its own healer, the nearest
   * friend further off, or else home. Turned a little either way until the way out comes down on ground the walk
   * reaches. Null if no way does.
   */
  private fleeWay(): { x: number; z: number } | null {
    const u = this.unit;
    let x = 0, z = 0;
    for (const e of this.seen) {
      if (!e.alive) continue;
      const dx = u.pos.x - e.pos.x, dz = u.pos.z - e.pos.z, d = Math.hypot(dx, dz);
      if (d > FLEE.near || d < 0.05) continue;
      x += dx / (d * d);
      z += dz / (d * d);
    }
    let len = Math.hypot(x, z);
    if (len < 1e-9) return null;
    x /= len;
    z /= len;
    const to = this.healerNear() ?? this.rally ?? u.hero?.spawn.pos ?? null;
    if (to) {
      const tx = to.x - u.pos.x, tz = to.z - u.pos.z, d = Math.hypot(tx, tz);
      if (d > 1) {
        x += (tx / d) * FLEE.friends;
        z += (tz / d) * FLEE.friends;
      }
    }
    len = Math.hypot(x, z);
    if (len < 1e-9) return null;
    x /= len;
    z /= len;
    const wards = this.world.sim.wards;
    const far = ESCAPE.landing[ESCAPE.landing.length - 1]!;
    for (const turn of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) {
      const c = Math.cos(turn), s = Math.sin(turn);
      const wx = x * c - z * s, wz = x * s + z * c;
      if (this.escape === 'still') return { x: wx, z: wz };
      // Not into the other team's gatehouse, which burns.
      if (foeWardAt(wards, v3(u.pos.x + wx * far, u.pos.y, u.pos.z + wz * far), u.team)) continue;
      if (this.landsSafe(wx, wz)) return { x: wx, z: wz };
    }
    return null;
  }

  /**
   * For a form that takes the bot into claws' reach of the other team (`dive`): true at the moment a skilled player
   * goes in, fresh enough to come back out, at an enemy nearly beaten or standing apart from their friends. A
   * clumsier bot goes in whenever.
   */
  private worthDiving(use: AbilityUse): boolean {
    const dive = use.dive;
    if (!dive || this.world.skill < CAT.minSkill) return true;
    const u = this.unit, t = this.target;
    if (!t || u.hp + u.shield < u.maxHp * dive.fresh) return false;
    if (t.hp + t.shield < t.maxHp * dive.prey) return true;
    for (const o of this.world.sim.units) {
      if (o === t || !o.alive || !o.hero || o.team === u.team) continue;
      if (Math.hypot(o.pos.x - t.pos.x, o.pos.z - t.pos.z) < dive.alone) return false;
    }
    return true;
  }

  /** Where its nearest healer stands, if one of its own is within `FLEE.healer` and not right beside it. */
  private healerNear(): V3 | null {
    const u = this.unit;
    let healer: V3 | null = null, near: number = FLEE.healer;
    for (const o of this.world.sim.units) {
      if (o === u || !o.alive || !o.hero || o.team !== u.team || roleOf(o) !== 'mender') continue;
      const d = Math.hypot(o.pos.x - u.pos.x, o.pos.z - u.pos.z);
      if (d < near && d > 3) {
        near = d;
        healer = o.pos;
      }
    }
    return healer;
  }

  /**
   * The healer this bot is backing off to, while it does: badly hurt in a fight, with a healer of its own near and
   * no further off than the enemy, and away from the objective. It goes on until mended, or the healer falls,
   * or it has been a while.
   */
  private fallBack(tick: number, foe: Unit | null, dist: number, goal: BotGoal | null): Unit | null {
    const u = this.unit;
    const share = (u.hp + u.shield) / u.maxHp;
    if (this.healer) {
      if (!this.healer.alive || share >= FALL_BACK.until || tick >= this.healerUntil) this.healer = null;
      return this.healer;
    }
    const mends = chanceOf(this.lives, this.phase + u.id) < FALL_BACK.chance + (FALL_BACK.chanceSkilled - FALL_BACK.chance) * this.world.skill;
    if (!mends || share >= FALL_BACK.below || roleOf(u) === 'mender' || tick - u.lastDamagedTick > FIGHT_MEMORY_TICKS) return null;
    if (foe && foe.hp + foe.shield < foe.maxHp * FLEE.finish) return null;
    if (goal && Math.hypot(goal.pos.x - u.pos.x, goal.pos.z - u.pos.z) < goal.radius + GOAL_FAR) return null;
    let best: Unit | null = null, near = Math.min(FALL_BACK.near, foe ? dist + 5 : FALL_BACK.near);
    for (const o of this.world.sim.units) {
      if (o === u || !o.alive || !o.hero || o.team !== u.team || roleOf(o) !== 'mender') continue;
      const d = Math.hypot(o.pos.x - u.pos.x, o.pos.y - u.pos.y, o.pos.z - u.pos.z);
      if (d < near) {
        near = d;
        best = o;
      }
    }
    if (best) {
      this.healer = best;
      this.healerUntil = tick + ticks(FALL_BACK.most);
    }
    return best;
  }

  /** True if `unit` is currently crowd-controlled (frozen/rooted or stunned). */
  private isControlled(unit: Unit, tick: number): boolean {
    return unit.frozenUntil > tick || unit.stunnedUntil > tick;
  }

  /** First visible crowd-controlled enemy hero within `radius` of `at`, or null. */
  private controlledNear(at: V3, radius: number, tick: number): Unit | null {
    for (const e of this.seen) {
      if (!e.alive || !this.isControlled(e, tick)) continue;
      if (Math.hypot(e.pos.x - at.x, e.pos.z - at.z) <= radius && Math.abs(e.pos.y - at.y) <= DODGE.height) return e;
    }
    return null;
  }

  /**
   * Safe staging ground to regroup at when 2+ teammates recently fell (outside overtime), so normal+ bots rally
   * with respawning allies instead of trickling 1v4. Returns null when regrouping does not apply.
   */
  private regroupAt(goal: BotGoal | null, tick: number): V3 | null {
    if (this.world.skill < TEAMPLAY.minSkill || goal?.overtime) return null;
    const u = this.unit;
    if (goal && Math.hypot(goal.pos.x - u.pos.x, goal.pos.z - u.pos.z) < goal.radius + GOAL_FAR) return null;
    let fallen = 0;
    for (const o of this.world.sim.units) {
      if (o !== u && o.team === u.team && o.hero && !o.removed && !o.alive && o.respawnTick >= tick) fallen++;
    }
    if (fallen < TEAMPLAY.regroupFallen) return null;
    const home = this.world.sim.wards.find((w) => w.team === u.team);
    const stage = home ? home.door : u.hero?.spawn.pos ?? null;
    if (!stage) return null;
    return Math.hypot(stage.x - u.pos.x, stage.z - u.pos.z) <= TEAMPLAY.regroupPull ? stage : null;
  }

  /** True if an ability made for a crowd would catch one now (or a CC'd enemy at normal+), or the bot has waited long enough. */
  private crowded(use: AbilityUse, tick: number): boolean {
    const crowd = use.crowd;
    if (!crowd || !this.patient(tick) || this.lastStand(tick)) return true;
    const around = crowd.around === 'self' ? this.unit.pos : this.target?.pos;
    if (!around) return false;
    if (this.cluster(around, crowd.radius).count >= crowd.count) return true;
    return this.world.skill >= TEAMPLAY.minSkill && this.controlledNear(around, crowd.radius, tick) !== null;
  }

  /** True if the bot is about to fall: low and still being hit, or worn down fast (`LAST_STAND`). */
  private lastStand(tick: number): boolean {
    const u = this.unit;
    if (tick - u.lastDamagedTick >= FIGHT_MEMORY_TICKS) return false;
    const whole = u.hp + u.shield;
    return whole < u.maxHp * LAST_STAND.below || (whole < u.maxHp * LAST_STAND.soon && whole <= this.drain * LAST_STAND.ahead);
  }

  /** True if enough teammates are hurt for an ability made to help several at once, or the bot has waited long enough. */
  private enoughHurt(use: AbilityUse, tick: number): boolean {
    if (!use.allies || !this.patient(tick)) return true;
    const below = use.below ?? 0.5;
    const far = use.far ?? Infinity;
    const u = this.unit;
    let count = u.hp < u.maxHp * below ? 1 : 0;
    for (const f of this.friends) if (f.unit.alive && f.d <= far && f.unit.hp < f.unit.maxHp * below) count++;
    return count >= use.allies;
  }

  /** Setting out from the starting place: choose the main road or a way round, and a place of its own to stand. */
  private setOut(): void {
    const objective = this.world.objective;
    this.via = null;
    if (!objective) return;
    const { rng } = this.world;
    this.spotAngle = rng() * Math.PI * 2;
    this.spotShare = 0.3 + rng() * 0.5;
    const ways = objective.flanks[this.unit.team] ?? [];
    if (ways.length > 0 && rng() < objective.flankChance(this.unit)) this.via = ways[Math.floor(rng() * ways.length)]!;
  }

  /** A unit direction toward this bot's own place at the objective, by its way round if it chose one. Nothing once it is there. */
  private toGoal(goal: BotGoal, tick: number): { x: number; z: number } {
    const { nav } = this.world;
    const u = this.unit;
    if (this.via) {
      const reached = Math.hypot(this.via.x - u.pos.x, this.via.z - u.pos.z) < 3 && Math.abs(this.via.y - u.pos.y) < 2;
      // A way round is for getting there. Once near, or once past it, the bot goes straight in.
      if (reached || Math.hypot(goal.pos.x - u.pos.x, goal.pos.z - u.pos.z) < goal.radius + 7) this.via = null;
      else return this.follow(this.via, tick);
    }
    // Each bot has its own place, so a team spreads over a ring instead of standing in a heap. Beside the
    // cart that ring starts outside the cart, or a bot would spend the push walking into its side.
    const inner = goal.clear ?? 0;
    const out = inner + (goal.radius - inner) * this.spotShare;
    let spot = v3(goal.pos.x + Math.sin(this.spotAngle) * out, goal.pos.y, goal.pos.z + Math.cos(this.spotAngle) * out);
    const id = nav.nearest(spot);
    const node = id >= 0 ? nav.nodes[id]! : null;
    // Somewhere that can be stood on, or else the middle.
    if (node && node.reached && Math.hypot(node.x - goal.pos.x, node.z - goal.pos.z) <= goal.radius) spot = v3(node.x, node.y, node.z);
    else spot = goal.pos;
    if (Math.hypot(spot.x - u.pos.x, spot.z - u.pos.z) < 0.8 && Math.abs(spot.y - u.pos.y) < 1.6) return { x: 0, z: 0 };
    return this.follow(spot, tick);
  }

  /**
   * True if there is ground to stand on a step that way: level, or a drop a hero walks away from. Up on a
   * roof, where every way down is a long drop, more will do: on along the roof, which is too steep for the
   * walk to know, and off its edge onto anything the walk reaches from, however far down.
   */
  private groundAhead(dx: number, dz: number): boolean {
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return true;
    const u = this.unit;
    const { nav, sim } = this.world;
    const x = u.pos.x + (dx / len) * LEDGE_LOOK, z = u.pos.z + (dz / len) * LEDGE_LOOK;
    if (!nav.stranded(u.pos)) return nav.standable(x, u.pos.y, z, LEDGE_DROP);
    const from = u.pos.y + 0.5;
    const hit = sim.collision.raycast(v3(x, from, z), v3(0, -1, 0), STRANDED_DROP);
    if (!hit) return false;
    const floor = from - hit.distance;
    if (floor < sim.map.killY + 1) return false;
    return u.pos.y - floor <= LEDGE_DROP || nav.reachedNear(x, floor, z);
  }

  /** Where the other team starts from. */
  private enemyHome(): V3 | null {
    const u = this.unit;
    const enemy = this.world.sim.units.find((o) => o.hero && o.team !== u.team && o.team >= 0);
    return enemy?.hero?.spawn.pos ?? null;
  }

  /**
   * Which way a team mate's call sends the bot this tick, and how much it counts against what the bot would do
   * of itself (`share`, 1 for all of it); null where it asks nothing just now.
   */
  private answer(order: Order, goal: BotGoal | null, fighting: boolean, tick: number): { x: number; z: number; share: number } | null {
    const u = this.unit;
    const flat = (p: V3): number => Math.hypot(p.x - u.pos.x, p.z - u.pos.z);
    // Where the bot stops to wait, with nobody to fight: standing still, looking about.
    const wait = { x: 0, z: 0, share: 1 };
    switch (order.call) {
      case 'group': {
        const to = order.from.pos;
        if (flat(to) > ORDERS.near) return { ...this.follow(to, tick), share: fighting ? 0.75 : 1 };
        return fighting ? null : wait;
      }
      case 'back': {
        const to = order.from.alive ? order.from.pos : u.hero?.spawn.pos;
        if (!to) return null;
        if (flat(to) > ORDERS.near) return { ...this.follow(to, tick), share: 1 };
        // There: it stays, fighting from where it stands rather than walking back into it.
        return { x: 0, z: 0, share: fighting ? 0.7 : 1 };
      }
      case 'push': {
        if (goal) {
          const away = flat(goal.pos) - goal.radius * 0.8;
          return away > 0 ? { ...this.toGoal(goal, tick), share: fighting && away < GOAL_FAR ? 0.5 : 1 } : null;
        }
        if (fighting) return null;
        const home = this.enemyHome();
        return home ? { ...this.follow(home, tick), share: 1 } : null;
      }
      case 'hold': {
        if (goal) {
          const away = flat(goal.pos) - goal.radius * 0.8;
          if (away > 0) return { ...this.toGoal(goal, tick), share: 1 };
          return null;
        }
        if (flat(order.at) > ORDERS.near) return { ...this.follow(order.at, tick), share: fighting ? 0.75 : 1 };
        return fighting ? null : wait;
      }
      case 'here': {
        if (flat(order.at) > ORDERS.near / 2) return { ...this.follow(order.at, tick), share: fighting ? 0.6 : 1 };
        return fighting ? null : wait;
      }
      case 'heal': {
        const to = order.from.pos;
        // Near enough to heal them, and in sight: the healing does the rest.
        if (flat(to) > ALLY_RANGE * 0.4) return { ...this.follow(to, tick), share: fighting ? 0.6 : 1 };
        return null;
      }
    }
  }

  /**
   * Where the healing draught is that this bot should go and drink now, if any: or its own team's gatehouse, where
   * heroes mend (`GATE_WARD`), if that is nearer. Once in the gatehouse it stays until it is nearly whole.
   */
  private draughtFor(tick: number, foe: Unit | null): V3 | null {
    const u = this.unit;
    if (this.careful) return null;
    if (foe && foe.hp < foe.maxHp * FINISH_SHARE) return null;
    const home = this.world.sim.wards.find((w) => w.team === u.team);
    const rest = home ? v3(home.door.x, home.floor, home.face - home.out * HOME_REST) : null;
    if (rest && u.hp < u.maxHp * MENDED && wardAt(this.world.sim.wards, u.pos) === home) return rest;
    if (u.hp >= u.maxHp * THIRSTY) return null;
    let best: V3 | null = null;
    let nearest = DRAUGHT_NEAR;
    if (home && rest && Math.abs(home.floor - u.pos.y) <= DRAUGHT_RISE) {
      const far = Math.hypot(home.door.x - u.pos.x, home.door.z - u.pos.z);
      if (far < nearest) {
        best = rest;
        nearest = far;
      }
    }
    for (const d of this.world.sim.draughts) {
      if (d.back > tick || Math.abs(d.pos.y - u.pos.y) > DRAUGHT_RISE) continue;
      const far = Math.hypot(d.pos.x - u.pos.x, d.pos.z - u.pos.z);
      if (far < nearest) {
        best = d.pos;
        nearest = far;
      }
    }
    return best;
  }

  /** The rope lift the route goes up next: the one whose head is the point it is heading for, from the point before. */
  private liftStep(): LiftLink | undefined {
    if (this.pathStep < 1 || this.pathStep >= this.path.length) return undefined;
    const ride = this.world.nav.lifts.get(this.path[this.pathStep - 1]!);
    return ride && ride.head === this.path[this.pathStep] ? ride : undefined;
  }

  /**
   * On the way up a rope lift: to its rope, and a jump there to take hold. A rope that will not take the bot, held
   * fast by someone standing at its head, is left out of its routes for a while and the way found again without it.
   */
  private toRope(ride: LiftLink, tick: number): { x: number; z: number } {
    const u = this.unit;
    const map = this.world.sim.map;
    const foot = map.lifts![ride.lift]!.foot;
    const dx = foot.x - u.pos.x, dz = foot.z - u.pos.z, d = Math.hypot(dx, dz);
    // At the rope, or in the air from a jump at it that it did not take: trying it.
    if (d < LIFT.reach) {
      if (tick - this.ropeLast > TICK_RATE) this.ropeSince = tick;
      this.ropeLast = tick;
      if (tick - this.ropeSince > ROPE_WAIT) {
        ride.heldUntil = tick + ROPE_HELD;
        this.repathTick = 0;
        this.goal = -1;
        this.path = [];
      } else if (u.grounded && liftAt(map, u.pos) === ride.lift && tick % 4 === 0) this.ropeJump = tick;
    }
    return d > 0.15 ? { x: dx / d, z: dz / d } : { x: 0, z: 0 };
  }

  /** A unit direction along the route to `to`. */
  private follow(to: V3, tick: number): { x: number; z: number } {
    const { nav } = this.world;
    const u = this.unit;
    // On a rope lift's rope, there is nothing to steer until the top.
    if (u.hero?.climb) return { x: 0, z: 0 };
    const goal = nav.nearest(to);
    if (goal !== this.goal || tick >= this.repathTick || this.pathStep >= this.path.length) {
      this.goal = goal;
      this.repathTick = tick + TICK_RATE;
      this.path = nav.path(nav.nearest(u.pos), goal, tick) ?? [];
      // Walking the route exactly, it starts from its first point, not across to the second: but only from
      // where it stands, not from a ledge it is dropping off.
      const first = this.path.length > 1 ? nav.nodes[this.path[0]!]! : null;
      const fromFirst = first !== null && tick < this.precise && u.grounded && Math.abs(first.y - u.pos.y) < 0.3;
      this.pathStep = this.path.length > 1 && !fromFirst ? 1 : 0;
    }
    while (this.pathStep < this.path.length) {
      const n = nav.nodes[this.path[this.pathStep]!]!;
      const near = Math.hypot(n.x - u.pos.x, n.z - u.pos.z);
      if (near < (tick < this.precise ? PRECISE_REACH : 0.55) && Math.abs(n.y - u.pos.y) < 1.4) this.pathStep++;
      else {
        const ride = this.liftStep();
        if (ride) return this.toRope(ride, tick);
        return { x: (n.x - u.pos.x) / (near || 1), z: (n.z - u.pos.z) / (near || 1) };
      }
    }
    // No route, or at the end of it: go straight there.
    const dx = to.x - u.pos.x, dz = to.z - u.pos.z;
    const d = Math.hypot(dx, dz);
    return d > 0.6 ? { x: dx / d, z: dz / d } : { x: 0, z: 0 };
  }

  /** With nobody in sight, wander: mostly towards the other team's end of the map. */
  private roam(tick: number): { x: number; z: number } {
    const { nav, rng, sim } = this.world;
    const u = this.unit;
    if (u.hero?.climb) return { x: 0, z: 0 };
    const here = nav.nearest(u.pos);
    const arrived = this.goal >= 0 && this.pathStep >= this.path.length;
    if (this.goal < 0 || arrived || this.path.length === 0) {
      let pick = -1;
      if (rng() < 0.7) {
        const enemy = sim.units.find((o) => o.hero && o.team !== u.team && o.team >= 0);
        const home = enemy?.hero?.spawn.pos;
        if (home) {
          const spot = v3(home.x + (rng() - 0.5) * 24, home.y, home.z + (rng() - 0.5) * 24);
          // Not inside their gatehouse, which burns: at its gate instead.
          const ward = foeWardAt(sim.wards, spot, u.team);
          pick = nav.nearest(ward ? ward.door : spot);
          if (pick >= 0 && !nav.nodes[pick]!.reached) pick = -1;
        }
      }
      if (pick < 0 && nav.reachable.length > 0) pick = nav.reachable[Math.floor(rng() * nav.reachable.length)]!;
      this.goal = pick;
      this.path = nav.path(here, pick, tick) ?? [];
      this.pathStep = this.path.length > 1 ? 1 : 0;
      this.repathTick = tick + TICK_RATE * 30;
      if (this.path.length === 0) this.goal = -1;
    }
    while (this.pathStep < this.path.length) {
      const n = nav.nodes[this.path[this.pathStep]!]!;
      const near = Math.hypot(n.x - u.pos.x, n.z - u.pos.z);
      if (near < 0.55 && Math.abs(n.y - u.pos.y) < 1.4) this.pathStep++;
      else {
        const ride = this.liftStep();
        return ride ? this.toRope(ride, tick) : { x: (n.x - u.pos.x) / (near || 1), z: (n.z - u.pos.z) / (near || 1) };
      }
    }
    return { x: 0, z: 0 };
  }
}
