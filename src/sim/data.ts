// The book of numbers. Every health, damage, speed and cooldown value in the
// game lives in this file, and so does every name a player reads, so tuning a
// hero or renaming a spell means changing a line here and never rewriting
// rules code.

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

/** Converts seconds to whole simulation ticks. */
export const ticks = (seconds: number): number => Math.round(seconds * TICK_RATE);

export const MOVE = {
  gravity: 23,
  terminalFallSpeed: 45,
  /** Reaches full speed crisply for responsive 3Cs while tactical pacing comes from TTK, cooldowns & projectile speed. */
  groundAccel: 68,
  groundDecel: 56,
  airAccel: 15,
  jumpSpeed: 7.7,
  /** Grace period after walking off a ledge in which a jump still works. */
  coyoteTime: 0.1,
  /** A jump pressed this long before landing still fires on landing. */
  jumpBufferTime: 0.12,
  /** An ability pressed this long before its cooldown ends still fires. */
  abilityBufferTime: 0.15,
  stepHeight: 0.38,
  maxSlopeDegrees: 50,
  snapToGround: 0.3,
} as const;

/**
 * Running at a crate, a wall top or a ledge and jumping a touch early or late, the body meets its face before the
 * feet clear its top. The face takes the run, and the hero used to rise against it standing still, then drift
 * over the top at a crawl and walk on from there: a stop dead at the lip of everything jumped onto. Now the run
 * the face took is kept a moment, and handed back as the hero clears the top or steps up onto it, so they go on
 * over it at the pace they came at.
 */
export const LIP = {
  /** Seconds the run is kept for: about as long as the rise from a jump's start to near its top. */
  keep: 0.35,
  /** Only a run that lost at least this share of its speed in a tick is kept: a brush along a wall is not. */
  loss: 0.15,
  /** Only a run of at least this many metres a second is worth keeping. */
  least: 1.5,
  /** How squarely the keys must still point the way the run went: 1 is straight on, 0.7 is about 45 degrees off. */
  square: 0.7,
  /** The soles must have risen this far above where they met the face before the top counts as cleared. */
  rise: 0.05,
  /** And there must be this much clear room ahead, the way the run went. */
  room: 0.15,
} as const;

/**
 * Climbing up onto a ledge a jump does not clear: a hero in the air who keeps pushing at a wall, near the
 * top of their jump or on the way down, pulls themselves up onto it if its top is within reach.
 */
export const CLIMB = {
  /** The highest top above the soles that can be reached: from a plain jump, a ledge of about 2.2 m. */
  reach: 0.95,
  /** Rising faster than this, a hero is still on the way up and will clear lower things by jumping. */
  maxRise: 2.5,
  /** How squarely the keys must point at the wall: 1 is head on, 0.7 is about 45 degrees off it. */
  square: 0.7,
  /** Seconds a pull-up takes: this much at the least, and this much more for each metre climbed. */
  baseTime: 0.12,
  timePerMetre: 0.24,
  /**
   * The share of the pull-up spent going up; the rest is the step in over the top, which ends at the pace it went
   * in at, or at a run if that is slower, and the hero walks on at that.
   */
  upShare: 0.7,
} as const;

/**
 * Rope lifts up to high ground (`MapDef.lifts`): a hero standing by a lift's rope who jumps takes hold of it and
 * is hauled up to the top, then steps off onto it. A knock, a stun or a freeze on the way pulls them off.
 */
export const LIFT = {
  /** How near the rope, across the ground, a hero must stand to take hold of it. */
  reach: 1.1,
  /** How far above or below the rope's foot the feet may be. */
  rise: 0.6,
  /** Seconds a ride takes: this much at the least, and this much more for each metre of rope. */
  baseTime: 0.3,
  timePerMetre: 0.12,
  /** The share of the ride spent going up the rope; the rest is the step off onto the top. */
  upShare: 0.8,
  /** The share of the way up by which the hero has been drawn in to hang under the rope. */
  drawIn: 0.25,
} as const;

export const BODY = {
  radius: 0.4,
  height: 1.8,
  eyeHeight: 1.62,
} as const;

/**
 * Heroes' bodies are solid to one another. An enemy cannot be walked through: a hero who runs into one
 * stops at their shoulder, or slides round it, so a doorway can be held by standing in it.
 */
export const BODIES = {
  /** Team mates block one another too. Off: they slip through each other, and drift apart where they overlap. */
  friendsBlock: false,
  /** Two bodies only meet if they share this much of their height. One well above the other (on a crate, say) passes over. */
  minShared: 0.6,
  /** A hero found already inside an enemy (one dashed into them, say) is eased out at this speed, in metres a second, never thrown. */
  easeOut: 4,
  /** Team mates who overlap drift apart at this speed, in metres a second. Slow enough to walk straight through. */
  friendDrift: 1.5,
  /**
   * An enemy's totem is solid too, like a post: a hero stops at it or slides round it, and can hop over it. Off:
   * walked through, as skeletons and a team mate's totems are.
   */
  enemyTotems: true,
} as const;

/** Rules for a match between two teams. */
export const MATCH = {
  /** Seconds a defeated hero waits before coming back (gives teamfight wins clean breathing room). */
  respawnTime: 8.5,
  /** Seconds a hero cannot be hurt just after coming back. */
  spawnProtection: 1.5,
  /** Where a fall is deadly, whoever hurt the hero within this many seconds before it has the defeat. */
  fallCredit: 6,
} as const;

/**
 * Each team's gatehouse on the match maps is home ground (`MapDef.wards`), as is usual in games of this kind: a
 * team's own heroes mend there quickly, so a hurt hero can fall back and be whole again, and the other team cannot
 * stay in it, so nobody can wait at a gate for heroes to come back and cut them down as they do.
 */
export const GATE_WARD = {
  /** The share of a hero's greatest health given back each second to the team's own heroes inside, under fire or not. */
  mend: 0.4,
  /** The share of a hero's greatest health taken each second from the other team's heroes inside. */
  burn: 0.6,
  /**
   * Seconds one of the other team's heroes may be inside before it starts to burn: time to step back out for one
   * thrown in by a blow or who strayed in, not to stay. A hero who stays falls in under two and a half seconds.
   */
  grace: 0.5,
  /** How many times a second each of these is done. */
  pulses: 4,
} as const;

/**
 * The healing draughts that stand on the match maps' side routes (`MapDef.draughts`). The first hurt hero to
 * reach one drinks it, and another stands in its place a while later.
 */
export const DRAUGHT = {
  /** The share of a hero's greatest health a draught gives back, at once and in full, under fire or not. */
  heal: 0.4,
  /** Seconds before another draught stands where one was drunk. */
  back: 15,
  /** How near a hero must come to one, across the ground, to drink it. */
  reach: 1.1,
  /** And how far above or below it their feet may be. */
  rise: 1,
} as const;

/** What a draught's healing is called among the rules' events, so that it is told apart from a healer's. */
export const DRAUGHT_ABILITY = 'draught';

/** Rules every fight shares. */
export const COMBAT = {
  /** Healing is weaker on a hero who was hurt this recently, so fights always end. */
  underFireWindow: 1.5,
  /** The share of healing that still lands on a hero under fire. */
  underFireHealing: 0.75,
  /** After a knock-back, how long the legs take to answer fully again. */
  knockControlLoss: 0.35,
} as const;

/**
 * A defeated hero's body. It is not left hanging where they fell: it keeps the speed it had, drops to the
 * ground and slides to a stop, and the blow that felled them throws it. Nothing can hit it, and the living pass
 * through it.
 */
export const FALLEN = {
  /** How hard the felling blow throws the body away from whoever dealt it, in metres a second. */
  push: 2.5,
  /** How quickly a body on the ground slides to a stop: metres a second lost each second. */
  friction: 30,
  /** The share of its speed along the ground a thrown body keeps as it comes down. */
  landKeep: 0.5,
} as const;

/** Chained stuns and roots get shorter: each one inside the window lasts this share of the last. */
export const CONTROL = {
  diminishWindow: 6,
  diminishFactor: 0.6,
} as const;

export const DUMMY = {
  standardHp: 2000,
  toughHp: 4500,
  radius: 0.45,
  height: 1.9,
  respawnTime: 3,
  /** A damaged dummy that is left alone this long is back to full health. */
  mendDelay: 5,
} as const;

/**
 * The yard's friendly dummies, to practise heals and shields on. Each stands on the side of whoever practises
 * there, with about a hero's health, and starts hurt. Left alone it loses health again, so a heal always has
 * room to land. Healing is never weaker on one, as it is on a hero hurt a moment ago, so its numbers are the
 * heal's own.
 */
export const FRIEND_DUMMY = {
  maxHp: 2400,
  /** Wounded: starts at `rest` of its health. Left alone `pause` seconds after a heal or a shield, it sinks back there, `sink` health a second. */
  wounded: { rest: 0.25, pause: 3, sink: 400, shieldsFirst: false },
  /** Under fire: loses `sink` health a second all the time, its shields first, down to `rest` of its health. */
  struck: { rest: 0.1, pause: 0, sink: 160, shieldsFirst: true },
  /** Health comes off in steps this many seconds apart. */
  step: 0.25,
} as const;

// ------------------------------------------------------------------- names

export type Role = 'bulwark' | 'striker' | 'prowler' | 'mender';
export type Body = 'male' | 'female';
type Difficulty = 'easy' | 'medium' | 'hard';

export const HERO_IDS = [
  'warrior',
  'templar',
  'pyromancer',
  'necromancer',
  'rogue',
  'druid',
  'cleric',
  'shaman',
] as const;
export type HeroId = (typeof HERO_IDS)[number];

/**
 * What each hero is called, for the male and the female version. The two
 * versions play exactly alike; only the name and the model differ.
 *
 * To rename a hero, change the text here and nowhere else.
 */
export const HERO_NAMES = {
  warrior: { male: 'Ragnor Warbrand', female: 'Ragnhild Warbrand' },
  templar: { male: 'Iskren Sunbrand', female: 'Iskra Sunbrand' },
  pyromancer: { male: 'Sorvan Cinderwrath', female: 'Sorcha Cinderwrath' },
  necromancer: { male: 'Malrik Gravecall', female: 'Malys Gravecall' },
  rogue: { male: 'Kesh Nightfang', female: 'Kessa Nightfang' },
  druid: { male: 'Ulvar Thornhide', female: 'Ulva Thornhide' },
  cleric: { male: 'Marek Graveward', female: 'Maren Graveward' },
  shaman: { male: 'Vokar Stormrend', female: 'Vokara Stormrend' },
} as const satisfies Record<HeroId, Record<Body, string>>;

/** The version a player sees first: the one from the approved concept art. */
export const HERO_DEFAULT_BODY = {
  warrior: 'male',
  templar: 'female',
  pyromancer: 'female',
  necromancer: 'male',
  rogue: 'female',
  druid: 'male',
  cleric: 'female',
  shaman: 'male',
} as const satisfies Record<HeroId, Body>;

export const ROLE_NAMES = {
  bulwark: 'Bulwark',
  striker: 'Striker',
  prowler: 'Prowler',
  mender: 'Mender',
} as const satisfies Record<Role, string>;

/** The five buttons every hero shares. */
export type AbilitySlot = 'primary' | 'alt' | 'q' | 'f' | 'ult';
export const ABILITY_SLOTS = ['primary', 'alt', 'q', 'f', 'ult'] as const satisfies readonly AbilitySlot[];

/**
 * A player's build for one hero: which form of the ability sits on each button.
 * 0 is the standard form, the one every hero starts with. Forms are different
 * ways to play, never stronger ones, so any build is a fair match for any other.
 */
export type Build = Record<AbilitySlot, number>;
export const STANDARD_BUILD: Readonly<Build> = Object.freeze({ primary: 0, alt: 0, q: 0, f: 0, ult: 0 });

/** The words shown for one ability. */
export interface AbilityText {
  name: string;
  /** One plain sentence for menus and tips. */
  blurb: string;
}

export interface HeroNumbers {
  id: HeroId;
  /** The default version's name. Both names are in `names`. */
  name: string;
  names: Record<Body, string>;
  archetype: string;
  role: Role;
  tagline: string;
  difficulty: Difficulty;
  maxHp: number;
  moveSpeed: number;
  /** Total damage that fills the ultimate from empty. */
  ultDamageToFill: number;
  /** Total healing of allies that fills the ultimate from empty. Left out for heroes who do not heal others. */
  ultHealToFill?: number;
  /** Seconds for the ultimate to fill on its own with nothing else done. */
  ultPassiveFillTime: number;
  /** Which entry below sits on each button in the standard build. */
  slots: Record<AbilitySlot, string>;
  /**
   * Every form each button can take, the standard one first. Left out for a
   * hero whose buttons have only their standard form so far.
   */
  forms?: Record<AbilitySlot, readonly string[]>;
}

// ----------------------------------------------------------------- bulwarks

export const WARRIOR = {
  id: 'warrior',
  name: HERO_NAMES.warrior[HERO_DEFAULT_BODY.warrior],
  names: HERO_NAMES.warrior,
  archetype: 'Warrior',
  role: 'bulwark',
  tagline: 'A wall with an axe.',
  difficulty: 'easy',
  maxHp: 4600,
  moveSpeed: 5.8,
  ultDamageToFill: 8000,
  ultPassiveFillTime: 240,
  slots: { primary: 'hurledAxe', alt: 'raiseShield', q: 'rallyingRoar', f: 'bullRush', ult: 'avalanche' },
  forms: {
    primary: ['hurledAxe', 'returningAxe', 'twinHatchets'],
    alt: ['raiseShield', 'plantedShield', 'ironhide'],
    q: ['rallyingRoar', 'dreadRoar', 'marchingRoar'],
    f: ['bullRush', 'breakthrough', 'vaultingRush'],
    ult: ['avalanche', 'riftcleave', 'unbroken'],
  },

  /** Left mouse. A thrown axe that arcs. */
  hurledAxe: {
    name: 'Hurled Axe',
    blurb: 'Throw a heavy axe that arcs through the air. Strongest at mid range.',
    interval: 0.9,
    speed: 36,
    /** How hard the axe is pulled down. Gives the throw its arc. */
    gravity: 11,
    /** The throw leaves slightly above the crosshair, so it lands on it at mid range. */
    loftDegrees: 1.5,
    radius: 0.24,
    lifetime: 2.5,
    damage: 360,
  },

  /** Right mouse, held. A tower shield that stops everything coming from the front. */
  raiseShield: {
    name: 'Raise Shield',
    blurb: 'Hold up a tower shield that blocks everything from the front, for you and anyone behind you.',
    maxHp: 2800,
    /** Seconds after lowering it before it starts to mend. */
    regenDelay: 2,
    regenPerSecond: 450,
    /** Seconds before a broken shield can be raised again. */
    breakCooldown: 6,
    /** Seconds before a lowered shield can be raised again. */
    lowerCooldown: 0.4,
    halfWidth: 1.25,
    halfHeight: 1.3,
    /** How far in front of the warrior the shield stands. */
    offset: 0.85,
    moveSpeedWhileRaised: 0.65,
  },

  /** Q. A shout that toughens allies and slows enemies. */
  rallyingRoar: {
    name: 'Rallying Roar',
    blurb: 'Roar. Nearby allies take less damage and nearby enemies are slowed.',
    cooldown: 16,
    radius: 10,
    /** Allies take this share of damage. */
    allyDamageTaken: 0.72,
    allyDuration: 3.5,
    /** Enemies move at this share of their speed. */
    enemySpeed: 0.65,
    enemyDuration: 2.2,
  },

  /** F. A charge that knocks back the first enemy in the way. */
  bullRush: {
    name: 'Bull Rush',
    blurb: 'Charge forward and knock back the first enemy you hit.',
    cooldown: 12,
    speed: 20,
    duration: 0.5,
    damage: 280,
    knockback: 11,
    knockUp: 5,
    /** How close to an enemy counts as hitting them. */
    contactGap: 0.35,
  },

  /** E. A leap to the spot you aim at, and a slam that stuns. */
  avalanche: {
    name: 'Avalanche',
    blurb: 'Leap to where you aim and slam down, stunning everyone you land on.',
    range: 22,
    /** Seconds in the air for the shortest and the longest leap. */
    leapTimeMin: 0.5,
    leapTimeMax: 0.9,
    /** Aimed at the side of a ledge, the leap lands on top if the top is within this height of the spot aimed at. */
    climb: 3,
    /** How far in from the edge such a landing is. */
    ledgeInset: 0.8,
    /** A landing this much higher than the take-off gets a taller leap, to clear the edge on the way. */
    climbFrom: 0.4,
    edgeRoom: 1.2,
    edgeClearance: 0.3,
    radius: 6.5,
    centerDamage: 560,
    edgeDamage: 260,
    stunDuration: 1.2,
  },

  // ---- other forms. Each is a different way to play its button, built to the same strength.

  /** Left mouse, second form. Flies straight, cuts through, and comes back. */
  returningAxe: {
    name: 'Returning Axe',
    blurb: 'Throw the axe straight out. It cuts through everyone in its path, then flies back to your hand and cuts again.',
    speed: 28,
    radius: 0.3,
    /** How far it flies before it turns back. */
    reach: 17,
    /** Damage each time it passes through someone. */
    damage: 310,
    /** Seconds after the catch before the next throw. */
    recover: 0.2,
    /** An axe that has not come back after this long is given up, and a new one is in hand. */
    maxFlight: 2.2,
  },

  /** Right mouse, second form. The shield stands on its own, and the warrior fights beside it. */
  plantedShield: {
    name: 'Planted Shield',
    blurb: 'Plant your shield in the ground as cover for the team, and fight on beside it.',
    cooldown: 16,
    duration: 4.5,
    hp: 2400,
    halfWidth: 1.7,
    halfHeight: 1.4,
    /** How far in front of the warrior it is planted. */
    placeDistance: 1.6,
  },

  /** Q, second form. A shout that throws enemies back. Nothing for allies. */
  dreadRoar: {
    name: 'Dread Roar',
    blurb: 'Roar. Nearby enemies are hurt, thrown back and slowed.',
    cooldown: 15,
    radius: 9,
    damage: 180,
    knockback: 13,
    knockUp: 5,
    /** Enemies move at this share of their speed. */
    enemySpeed: 0.65,
    enemyDuration: 2.2,
  },

  /** F, second form. A charge that does not stop for anyone. */
  breakthrough: {
    name: 'Breakthrough',
    blurb: 'Charge through everyone in your way, knocking each of them aside.',
    cooldown: 13,
    speed: 19,
    duration: 0.55,
    damage: 190,
    /** How hard each enemy is thrown out of the way, to their own side of the charge. */
    knockSide: 8,
    knockUp: 5,
    contactGap: 0.5,
  },

  /** E, second form. No leap: the ground splits in a line. */
  riftcleave: {
    name: 'Riftcleave',
    blurb: 'Bring the axe down and split the ground in a long line ahead of you, stunning everyone on it.',
    length: 20,
    halfWidth: 1.7,
    /** Seconds between the swing and the ground breaking. */
    delay: 0.6,
    damage: 520,
    stunDuration: 1.2,
    /** How far above or below the line someone can stand and still be caught. */
    heightReach: 2.2,
    moveSpeedWhileSwinging: 0.25,
  },

  /** Left mouse, third form. Light hatchets, one after the other, fast and flat. */
  twinHatchets: {
    name: 'Twin Hatchets',
    blurb: 'Throw light hatchets one after the other, fast and flat. Each hits less hard than the axe.',
    interval: 0.42,
    speed: 44,
    gravity: 5,
    loftDegrees: 0.5,
    radius: 0.2,
    lifetime: 0.9,
    damage: 155,
  },

  /** Right mouse, third form. No shield: the warrior braces, and blows from every side land softer. */
  ironhide: {
    name: 'Ironhide',
    blurb: 'Brace. For a few seconds you take much less damage from every side, and your hands stay free.',
    cooldown: 15,
    duration: 3.2,
    /** The share of damage still taken while braced. */
    damageTaken: 0.52,
  },

  /** Q, third form. A shout that sets the team moving. Nothing for enemies. */
  marchingRoar: {
    name: 'Marching Roar',
    blurb: 'Roar. You and nearby allies shake off slows and roots and move faster for a few seconds.',
    cooldown: 16,
    radius: 10,
    /** Allies move at this many times their speed. */
    allySpeed: 1.25,
    allyDuration: 3.5,
  },

  /** F, third form. A leap rather than a charge: over low walls and onto ledges. */
  vaultingRush: {
    name: 'Vaulting Rush',
    blurb: 'Leap forward and up, over low walls and onto ledges. Enemies where you land are hurt and slowed.',
    cooldown: 13,
    /** Speed forward and upward as the leap begins. */
    speed: 12.5,
    lift: 10.5,
    radius: 3.5,
    damage: 180,
    /** Enemies move at this share of their speed. */
    enemySpeed: 0.65,
    enemyDuration: 2,
  },

  /** E, third form. No leap and no blow: the team cannot be stopped for a while. */
  unbroken: {
    name: 'Unbroken',
    blurb: 'For a few seconds nothing can slow, root, stun or throw you or nearby allies, and each gains a shield.',
    radius: 12,
    duration: 4.5,
    /** Extra health for each ally, and for the warrior himself. */
    allyShield: 900,
    ownShield: 1500,
  },
} as const satisfies HeroNumbers & Record<string, unknown>;

export const TEMPLAR = {
  id: 'templar',
  name: HERO_NAMES.templar[HERO_DEFAULT_BODY.templar],
  names: HERO_NAMES.templar,
  archetype: 'Templar',
  role: 'bulwark',
  tagline: 'Holds ground with light.',
  difficulty: 'medium',
  maxHp: 4200,
  moveSpeed: 5.9,
  ultDamageToFill: 8500,
  ultHealToFill: 9000,
  ultPassiveFillTime: 240,
  slots: { primary: 'sunhammer', alt: 'lightwall', q: 'sunward', f: 'radiantRebuff', ult: 'aegis' },
  forms: {
    primary: ['sunhammer', 'noonstar', 'tollingMace'],
    alt: ['lightwall', 'daymantle', 'rollingDawn'],
    q: ['sunward', 'pilgrimsHalo', 'scouringLight'],
    f: ['radiantRebuff', 'steadfastLight', 'gildedWake'],
    ult: ['aegis', 'suncrowned', 'curtainOfDay'],
  },

  /** Left mouse. A hammer of light out of the sky, onto whoever the crosshair is on at the click. */
  sunhammer: {
    name: 'Sunhammer',
    blurb: 'Call a hammer of light down from the sky. If your crosshair is on an enemy when you click, it cannot miss them.',
    /**
     * One hammer for each click, never more for holding the button down, and at least this many seconds between two:
     * at most six a second, about the pace a quick hand keeps up in a fight, so that clicking faster than that, or a
     * key that clicks for the player, calls no more hammers. At a tenth of a second it was nearly twice her damage.
     */
    interval: 0.34,
    /** How long a click made before the hammer is ready again is kept for it, in seconds. */
    clickKept: 0.15,
    /** How far off the crosshair can pick someone out, in metres. */
    range: 100,
    /** How far off them the crosshair may be and still count as on them, in metres. */
    radius: 0.2,
    /** Seconds from the click to the blow. */
    fallTime: 0.32,
    /** Steady tactical cadence (~3 casts/s) with readable telegraphed fall. */
    damage: 145,
  },

  /** Right mouse. A wall of light that stops enemy shots and lets your own through. */
  lightwall: {
    name: 'Lightwall',
    blurb: 'Plant a wall of light. Enemy shots stop at it and your team can shoot through it.',
    cooldown: 16,
    duration: 4,
    hp: 3000,
    halfWidth: 3.5,
    halfHeight: 2,
    /** How far in front of the templar the wall is planted. */
    placeDistance: 3.5,
  },

  /** Q. A circle on the ground that burns enemies and mends allies. */
  sunward: {
    name: 'Sunward',
    blurb: 'Bless the ground around you. The circle burns enemies and slowly mends allies.',
    cooldown: 15,
    duration: 3.8,
    radius: 6,
    /** Seconds between pulses. */
    interval: 0.5,
    burn: 55,
    mend: 55,
  },

  /** F. A burst of holy light that throws back every enemy close in front of you. */
  radiantRebuff: {
    name: 'Radiant Rebuff',
    blurb: 'Throw back every enemy close in front of you with a burst of holy light.',
    cooldown: 11,
    reach: 7.5,
    /** The full width of the burst, in degrees. */
    arcDegrees: 100,
    damage: 80,
    /** How hard they are thrown: back, and up. */
    knockback: 15,
    knockUp: 5,
  },

  /** E. A dome in which allies cannot be hurt. */
  aegis: {
    name: 'Aegis',
    blurb: 'Raise a dome of light. Allies inside it cannot be hurt for three seconds.',
    radius: 7,
    duration: 3,
  },

  // ---- other forms. Each is a different way to play its button, built to the same strength.

  /** Left mouse, second form. A slow star of light that bursts. */
  noonstar: {
    name: 'Noonstar',
    blurb: 'Throw a slow, heavy star of light. It bursts where it lands and burns everyone close by.',
    interval: 1.05,
    speed: 28,
    radius: 0.36,
    lifetime: 2.2,
    damage: 340,
    burstDamage: 125,
    burstRadius: 2.8,
    /** Burst damage at the very edge, as a share of full burst damage. */
    burstEdgeShare: 0.5,
  },

  /** Left mouse, third form. No bolts: the mace itself, swung in an arc. */
  tollingMace: {
    name: 'Tolling Mace',
    blurb: 'Swing the mace in a wide arc. It hits everyone in front of you, and only up close.',
    interval: 0.72,
    reach: 3.6,
    arcDegrees: 110,
    damage: 330,
  },

  /** Right mouse, second form. No wall: a shield that goes with one ally. */
  daymantle: {
    name: 'Daymantle',
    blurb: 'Wrap the ally you aim at in a shield of light. With no ally in view, it wraps you.',
    cooldown: 14,
    range: 30,
    /** How far off the crosshair an ally can be and still be picked. */
    coneDegrees: 12,
    shield: 950,
    selfShield: 750,
    duration: 3.8,
  },

  /** Right mouse, third form. A smaller wall that slides forward. */
  rollingDawn: {
    name: 'Rolling Dawn',
    blurb: 'Send a smaller wall of light sliding forward. Walk behind it as it goes.',
    cooldown: 16,
    duration: 4,
    hp: 2100,
    halfWidth: 2.4,
    halfHeight: 2,
    placeDistance: 2.5,
    /** How fast it slides, a little slower than she walks. */
    speed: 4.0,
    /** It follows the ground up or down a step no higher than this. */
    stepHeight: 1.2,
  },

  /** Q, second form. A smaller circle that goes where she goes. */
  pilgrimsHalo: {
    name: "Pilgrim's Halo",
    blurb: 'A smaller blessed circle that moves with you, burning enemies and mending allies as you walk.',
    cooldown: 15,
    duration: 3.8,
    radius: 4.2,
    interval: 0.5,
    burn: 50,
    mend: 48,
  },

  /** Q, third form. All burn and no mending. */
  scouringLight: {
    name: 'Scouring Light',
    blurb: 'Scour the ground around you. The circle burns enemies harder and slows them, and mends no one.',
    cooldown: 15,
    duration: 3.8,
    radius: 6,
    interval: 0.5,
    burn: 80,
    /** Enemies in the circle move at this share of their speed. */
    enemySpeed: 0.75,
  },

  /** F, second form. She stands where she is, and nothing can hurt her. */
  steadfastLight: {
    name: 'Steadfast Light',
    blurb: 'Stand fast. For a moment nothing can hurt you, but you move slowly and cannot attack.',
    cooldown: 13,
    duration: 1.1,
    moveSpeed: 0.4,
  },

  /** F, third form. A dash that can be hurt, and sets the team running. */
  gildedWake: {
    name: 'Gilded Wake',
    blurb: 'Dash a short way. You can be hurt mid-dash, but you and the allies near where you set off run faster for a few seconds.',
    cooldown: 11,
    speed: 23,
    duration: 0.28,
    radius: 8,
    /** Allies move at this many times their speed. */
    allySpeed: 1.25,
    allyDuration: 3,
  },

  /** E, second form. Nothing for the team: she herself becomes the wall. */
  suncrowned: {
    name: 'Suncrowned',
    blurb: 'For a few seconds you gain a great shield, shrug off slows, roots, stuns and throws, and hit harder with left mouse.',
    duration: 6,
    shield: 1600,
    /** Left mouse damage is multiplied by this while the crown lasts. */
    damageBonus: 1.25,
  },

  /** E, third form. One huge wall. Shots stop at it, and no one inside is made safe. */
  curtainOfDay: {
    name: 'Curtain of Day',
    blurb: 'Raise one huge wall of light across the way. It is far wider, taller and tougher than a Lightwall.',
    duration: 5.5,
    hp: 5500,
    halfWidth: 8,
    halfHeight: 3.5,
    placeDistance: 4,
  },
} as const satisfies HeroNumbers & Record<string, unknown>;

// ----------------------------------------------------------------- strikers

export const PYROMANCER = {
  id: 'pyromancer',
  name: HERO_NAMES.pyromancer[HERO_DEFAULT_BODY.pyromancer],
  names: HERO_NAMES.pyromancer,
  archetype: 'Pyromancer',
  role: 'striker',
  tagline: 'Area damage and a quick escape.',
  difficulty: 'medium',
  maxHp: 2100,
  moveSpeed: 6.4,
  ultDamageToFill: 9000,
  ultPassiveFillTime: 240,
  slots: { primary: 'cinderBolt', alt: 'kilnbreath', q: 'frostRing', f: 'emberstep', ult: 'cinderfall' },
  forms: {
    primary: ['cinderBolt', 'sparkFan', 'lingeringCinder'],
    alt: ['kilnbreath', 'flameLance', 'ricochetLance'],
    q: ['frostRing', 'thrownRing', 'rimewall'],
    f: ['emberstep', 'scorchedExit', 'doubleStep'],
    ult: ['cinderfall', 'emberRain', 'starfallRide'],
  },

  /** Left mouse. A fire bolt that bursts on impact. */
  cinderBolt: {
    name: 'Cinder Bolt',
    blurb: 'A fire bolt that bursts where it lands.',
    interval: 0.68,
    speed: 44,
    radius: 0.16,
    lifetime: 2.0,
    directDamage: 270,
    burstDamage: 100,
    burstRadius: 2.6,
    /** Burst damage at the very edge, as a share of full burst damage. */
    burstEdgeShare: 0.4,
  },

  /** Right mouse. A gout of flame from the staff, held, for as long as its fuel lasts. */
  kilnbreath: {
    name: 'Kilnbreath',
    blurb: 'Hold to pour flame over everyone close ahead while any charge remains; fuel recharges automatically when you stop.',
    /** No cooldown lock: usable whenever there is charge in the recharge meter. */
    cooldown: 0,
    range: 11,
    /** How wide the flame is where it leaves the staff, and how much wider it grows for each metre it goes. */
    startRadius: 0.3,
    spread: 0.14,
    /** Seconds of flame in a full store of fuel. */
    maxDuration: 3.2,
    /** Seconds between pulses of damage. Each pulse burns this much of the fuel. */
    interval: 0.1,
    damage: 28,
    moveSpeedWhileFiring: 0.85,
    /** When you stop pouring, fuel comes back by itself: after this pause, and this many seconds of flame for each second of rest. */
    refillPause: 0.9,
    refillRate: 0.65,
  },

  /** Q. Freeze enemies around you in place for a moment. */
  frostRing: {
    name: 'Frost Ring',
    blurb: 'Freeze the enemies around you in place for a moment.',
    cooldown: 15,
    radius: 6.5,
    damage: 180,
    rootDuration: 1.4,
  },

  /** F. Teleport a short distance, and leave the ground burning along the way. */
  emberstep: {
    name: 'Emberstep',
    blurb: 'Teleport a short way in the direction you look, leaving a trail of fire that burns enemies who stand in it.',
    cooldown: 11,
    distance: 9,
    /** Spaced trail patches (capped cleanly to avoid arena clutter & raycast spikes). */
    trailStep: 2.2,
    trailRadius: 1.2,
    trailDuration: 2.2,
    /** Seconds between burns for an enemy standing in it, and the damage of each. Standing in two patches burns no faster. */
    burnInterval: 0.25,
    burnDamage: 22,
    /** The furthest below her path that there can be ground to set alight: a step taken high through the air leaves nothing. */
    dropReach: 3,
  },

  /** E. Call a meteor down on a marked circle. */
  cinderfall: {
    name: 'Cinderfall',
    blurb: 'Mark a circle, then call a meteor down on it.',
    range: 45,
    radius: 6,
    delay: 1.45,
    centerDamage: 1050,
    edgeDamage: 550,
  },

  // ---- other forms. Each is a different way to play its button, built to the same strength.

  /** Left mouse, second form. Three small bolts in a fan: fierce up close, thin at range. */
  sparkFan: {
    name: 'Spark Fan',
    blurb: 'Three small fire bolts in a fan. Fierce up close, thin at range.',
    interval: 0.75,
    count: 3,
    /** Degrees between one bolt and the next. */
    spreadDegrees: 2.5,
    speed: 42,
    radius: 0.15,
    lifetime: 0.9,
    directDamage: 120,
    burstDamage: 40,
    burstRadius: 1.6,
    burstEdgeShare: 0.4,
  },

  /** Right mouse, second form. Charge, then release a beam that pierces every enemy in line. */
  flameLance: {
    name: 'Scorchlance',
    blurb: 'Hold to charge, then let go to fire a beam that pierces every enemy in line.',
    cooldown: 9,
    chargeTime: 0.95,
    minDamage: 180,
    maxDamage: 560,
    range: 70,
    beamRadius: 0.35,
    moveSpeedWhileCharging: 0.6,
  },

  /** Q, second form. The freeze, lobbed to a spot. A smaller circle and a shorter hold. */
  thrownRing: {
    name: 'Thrown Ring',
    blurb: 'Lob the freeze to a spot ahead of you. It holds a smaller circle.',
    cooldown: 15,
    speed: 24,
    gravity: 16,
    /** The throw leaves this far above the crosshair. */
    loftDegrees: 6,
    radius: 0.3,
    lifetime: 3,
    ringRadius: 4.2,
    damage: 140,
    rootDuration: 1.2,
  },

  /** F, second form. A shorter teleport that leaves a burst of fire behind. */
  scorchedExit: {
    name: 'Scorched Exit',
    blurb: 'Teleport a short way. A moment later, fire bursts on the spot you left.',
    cooldown: 12,
    distance: 7.5,
    /** Seconds between the teleport and the burst. */
    delay: 0.5,
    radius: 4.5,
    centerDamage: 250,
    edgeDamage: 120,
  },

  /** E, second form. Many small meteors over a wide circle, for a few seconds. */
  emberRain: {
    name: 'Ember Rain',
    blurb: 'Mark a wide circle. Small meteors rain down on it for a few seconds.',
    range: 45,
    radius: 8.5,
    /** How many meteors fall (prime, coprime to 7 in emberSpot), and the seconds between one and the next. */
    count: 13,
    interval: 0.25,
    /** Seconds each meteor takes to come down once its spot is marked. */
    fallTime: 0.85,
    emberRadius: 3,
    centerDamage: 400,
    edgeDamage: 200,
  },

  /** Left mouse, third form. A slower bolt that sets the ground alight where it lands. */
  lingeringCinder: {
    name: 'Lingering Cinder',
    blurb: 'A slower fire bolt that leaves the ground burning where it lands.',
    interval: 0.8,
    speed: 34,
    radius: 0.18,
    lifetime: 2.2,
    directDamage: 240,
    /** The burning ground it leaves: how wide, and for how many seconds. */
    patchRadius: 2.2,
    patchDuration: 1.2,
    /** Seconds between burns for an enemy standing in it, and the damage of each. Standing in two patches burns no faster. */
    burnInterval: 0.25,
    burnDamage: 40,
    /** The furthest below the bolt's landing that there can be ground to set alight. */
    dropReach: 4,
  },

  /** Right mouse, third form. The charged beam glances off one wall and stops at the first enemy. */
  ricochetLance: {
    name: 'Ricochet Lance',
    blurb: 'Hold to charge, then let go. The beam glances off one wall and strikes the first enemy in its way.',
    cooldown: 9,
    chargeTime: 0.95,
    minDamage: 210,
    maxDamage: 620,
    /** How far the beam reaches in all, both legs together. */
    range: 70,
    beamRadius: 0.35,
    moveSpeedWhileCharging: 0.6,
  },

  /** Q, third form. A wall of ice that stops shots. It freezes no one. */
  rimewall: {
    name: 'Rimewall',
    blurb: 'Raise a wall of ice ahead of you that stops enemy shots. It freezes no one.',
    cooldown: 16,
    duration: 3.5,
    hp: 1500,
    halfWidth: 2.6,
    halfHeight: 1.5,
    /** How far in front of the pyromancer it rises. */
    placeDistance: 3,
  },

  /** F, third form. Two shorter teleports, the second taken within a moment of the first. */
  doubleStep: {
    name: 'Double Step',
    blurb: 'Two shorter teleports. Press again within a moment of the first to take the second.',
    cooldown: 12,
    distance: 5.5,
    /** Seconds after the first step in which the second can still be taken. */
    window: 2.5,
    /** Taking only the first step shortens the wait to this share of it. */
    oneStepCooldownShare: 0.7,
  },

  /** E, third form. She goes up with the fire and comes down with the meteor. */
  starfallRide: {
    name: 'Starfall Ride',
    blurb: 'Mark a circle and vanish. You come down on it with the meteor, unharmed.',
    range: 30,
    radius: 5.5,
    delay: 1.3,
    centerDamage: 820,
    edgeDamage: 360,
  },
} as const satisfies HeroNumbers & Record<string, unknown>;

export const NECROMANCER = {
  id: 'necromancer',
  name: HERO_NAMES.necromancer[HERO_DEFAULT_BODY.necromancer],
  names: HERO_NAMES.necromancer,
  archetype: 'Necromancer',
  role: 'striker',
  tagline: 'Fights with borrowed bones.',
  difficulty: 'medium',
  maxHp: 2200,
  moveSpeed: 6.2,
  ultDamageToFill: 9000,
  ultPassiveFillTime: 240,
  slots: { primary: 'marrowLance', alt: 'witheringGrasp', q: 'raiseThralls', f: 'gravewalk', ult: 'ossuaryGiant' },
  forms: {
    primary: ['marrowLance', 'knucklebones', 'corpseCandle'],
    alt: ['witheringGrasp', 'ribcage', 'brittleHex'],
    q: ['raiseThralls', 'charnelRush', 'boneThane'],
    f: ['gravewalk', 'barrowSleep', 'coldPassage'],
    ult: ['ossuaryGiant', 'bonetide', 'paleAcre'],
  },

  /** Left mouse. A shard of bone that passes through every enemy in its path. */
  marrowLance: {
    name: 'Marrow Lance',
    blurb: 'A shard of bone that passes through every enemy in its path.',
    interval: 0.78,
    speed: 52,
    radius: 0.18,
    lifetime: 1.4,
    damage: 290,
  },

  /** Right mouse, held. Drains a nearby enemy and heals you. */
  witheringGrasp: {
    name: 'Withering Grasp',
    blurb: 'Hold to drain the enemy you aim at. What they lose mends you.',
    cooldown: 11,
    /** How close the enemy must be for the drain to take hold. */
    range: 13,
    /** How far the crosshair may be from the enemy, in degrees. */
    coneDegrees: 14,
    /** The drain snaps beyond this distance. */
    breakRange: 15,
    maxDuration: 3,
    /** Seconds between pulses. */
    interval: 0.2,
    damage: 50,
    /** The share of the damage dealt that comes back as health. */
    healShare: 0.7,
    moveSpeedWhileDraining: 0.85,
  },

  /** Q. Two skeletons that chase an enemy down. */
  raiseThralls: {
    name: 'Raise Thralls',
    blurb: 'Raise two skeletons that chase the enemy you aim at.',
    cooldown: 18,
    count: 2,
    duration: 6.5,
    hp: 450,
    radius: 0.35,
    height: 1.6,
    speed: 6.0,
    /** How far a thrall looks for someone to chase. */
    sightRange: 30,
    /** How far the crosshair may be from the chosen enemy, in degrees. */
    coneDegrees: 20,
    attackReach: 0.9,
    attackInterval: 0.9,
    damage: 75,
    /** Where the pair rises, measured from the necromancer. */
    spawnAhead: 1.6,
    spawnApart: 1.1,
  },

  /** F. Mist form: fast and untouchable, but unable to attack. */
  gravewalk: {
    name: 'Gravewalk',
    blurb: 'Turn to mist. You move fast and nothing can hit you, but you cannot attack.',
    cooldown: 13,
    duration: 1.5,
    moveSpeed: 1.45,
  },

  /** E. A giant skeleton that marches forward, overcoming obstacles and smashing nearby enemies. */
  ossuaryGiant: {
    name: 'Ossuary Giant',
    blurb: 'Summon a towering skeleton that marches forward, overcomes obstacles, and smashes enemies along its path.',
    duration: 6.5,
    hp: 3200,
    radius: 0.9,
    height: 3.6,
    /** The shape that walks the map is slimmer than the shape shots can hit. */
    walkRadius: 0.6,
    walkHeight: 2.4,
    speed: 3.6,
    spawnAhead: 2.5,
    smashInterval: 1.0,
    /** How far in front of the giant each smash lands. */
    smashReach: 2.2,
    smashRadius: 4.5,
    centerDamage: 380,
    edgeDamage: 210,
    /** Maximum obstacle height (metres) the giant can stride up and over when blocked. */
    climbReach: 1.8,
    /** Edge-to-edge distance within which the giant pauses to attack nearby enemies along its line. */
    engageRange: 2.0,
    /** How many smashes the giant delivers to an engaged nearby enemy before moving onward. */
    engageStrikes: 2,
    /** Seconds before re-engaging the same enemy so the giant keeps advancing. */
    engageCooldown: 2.5,
  },

  // ---- other forms. Each is a different way to play its button, built to the same strength.

  /** Left mouse, second form. A handful of small bones, for close work. */
  knucklebones: {
    name: 'Knucklebones',
    blurb: 'Throw a handful of small bones in a close spread. Deadly up close, weak at range.',
    interval: 0.95,
    /** One flies dead on the crosshair, the rest in a ring around it. */
    count: 6,
    /** How far off the crosshair the ring flies. */
    spreadDegrees: 3.2,
    speed: 44,
    radius: 0.12,
    lifetime: 0.36,
    /** Each bone. */
    damage: 85,
  },

  /** Left mouse, third form. A slow flame that follows whoever it was loosed at. */
  corpseCandle: {
    name: 'Corpse-Candle',
    blurb: 'Loose a slow pale flame that follows the enemy you aimed at.',
    interval: 0.95,
    speed: 15,
    radius: 0.22,
    lifetime: 3.0,
    damage: 300,
    /** How far off an enemy can be, and how far from the crosshair, to be the one it follows. */
    range: 45,
    coneDegrees: 16,
    /** How sharply it can turn, in degrees a second. Quick feet or a corner can lose it. */
    turnDegrees: 140,
  },

  /** Right mouse, second form. No drain: a cage of ribs that holds. */
  ribcage: {
    name: 'Ribcage',
    blurb: 'Ribs burst from the ground around the enemy you aim at, hurting them and holding them in place.',
    cooldown: 13,
    range: 16,
    coneDegrees: 14,
    damage: 175,
    rootDuration: 1.5,
  },

  /** Right mouse, third form. No drain: a curse that makes every blow land harder. */
  brittleHex: {
    name: 'Brittle Hex',
    blurb: 'Curse the enemy you aim at. For a few seconds everything that hits them hurts more.',
    cooldown: 13,
    range: 22,
    coneDegrees: 14,
    duration: 3.5,
    /** The cursed take this many times the damage. */
    damageTaken: 1.2,
  },

  /** Q, second form. Three that run fast, last briefly and burst. */
  charnelRush: {
    name: 'Charnel Rush',
    blurb: 'Raise three frail skeletons that sprint at the enemy you aim at and burst when they reach them.',
    cooldown: 16,
    count: 3,
    duration: 4,
    hp: 200,
    radius: 0.35,
    height: 1.6,
    speed: 8.5,
    sightRange: 30,
    coneDegrees: 20,
    /** How close one must get before it bursts. */
    burstReach: 0.9,
    burstRadius: 3,
    centerDamage: 175,
    edgeDamage: 90,
    spawnAhead: 1.6,
    spawnApart: 1.1,
  },

  /** Q, third form. One that does not chase: it guards. */
  boneThane: {
    name: 'Bone Thane',
    blurb: 'Raise one tough skeleton that stays at your side and fights whoever comes near you.',
    cooldown: 20,
    duration: 7,
    hp: 1300,
    radius: 0.45,
    height: 1.9,
    speed: 6.4,
    /** Enemies this close to the necromancer are the thane's business. */
    guardRange: 8,
    attackReach: 1.1,
    attackInterval: 0.9,
    damage: 135,
    /** Where it stands when there is no one to fight: this far to the necromancer's right. */
    postDistance: 1.8,
    spawnAhead: 1.6,
  },

  /** F, second form. No running: he sinks out of reach and mends. */
  barrowSleep: {
    name: 'Barrow Sleep',
    blurb: 'Sink into the earth for two seconds. Nothing can hit you and you mend, but you cannot move or act.',
    cooldown: 15,
    duration: 2,
    /** Health on each pulse. */
    mend: 125,
    interval: 0.5,
  },

  /** F, third form. A short rush as mist that chills whoever it passes through. */
  coldPassage: {
    name: 'Cold Passage',
    blurb: 'Rush a short way as mist. Enemies you pass through are hurt and slowed.',
    cooldown: 12,
    speed: 22,
    duration: 0.3,
    damage: 110,
    /** How close to an enemy counts as passing through them. */
    contactGap: 0.6,
    /** Enemies move at this share of their speed. */
    enemySpeed: 0.65,
    enemyDuration: 2,
  },

  /** E, second form. No giant: a crowd. Each is an ordinary thrall. */
  bonetide: {
    name: 'Bonetide',
    blurb: 'Raise four skeletons at once in a ring around you. They hunt down whoever is nearest.',
    count: 4,
    duration: 6,
    /** How far from the necromancer the ring rises. */
    ring: 2.2,
  },

  /** E, third form. No giant: blighted ground that feeds him. */
  paleAcre: {
    name: 'Pale Acre',
    blurb: 'Blight a wide patch of ground where you aim. Enemies on it are hurt and slowed, and what they lose mends you.',
    range: 30,
    radius: 7.5,
    duration: 4.5,
    interval: 0.5,
    damage: 75,
    /** Enemies on it move at this share of their speed. */
    enemySpeed: 0.72,
    /** The share of the damage dealt that comes back as health. */
    healShare: 0.4,
  },
} as const satisfies HeroNumbers & Record<string, unknown>;

// ----------------------------------------------------------------- prowlers

export const ROGUE = {
  id: 'rogue',
  name: HERO_NAMES.rogue[HERO_DEFAULT_BODY.rogue],
  names: HERO_NAMES.rogue,
  archetype: 'Rogue',
  role: 'prowler',
  tagline: 'Close in to strike hard; deadliest up close.',
  difficulty: 'hard',
  maxHp: 2000,
  moveSpeed: 7,
  ultDamageToFill: 8500,
  ultPassiveFillTime: 240,
  slots: { primary: 'throwingKnives', alt: 'venomFan', q: 'nightshroud', f: 'duskstep', ult: 'killingMark' },
  forms: {
    primary: ['throwingKnives', 'knifework', 'barbedKnives'],
    alt: ['venomFan', 'hemlockFlask', 'strewnCaltrops'],
    q: ['nightshroud', 'slipAway', 'bloodUp'],
    f: ['duskstep', 'runThrough', 'partingGift'],
    ult: ['killingMark', 'hundredKnives', 'moonlessHour'],
  },

  /** Overarching Rogue mechanic: the closer to the target, the higher the damage; farther hits fall off sharply. */
  distanceScale: {
    /** Maximum close-range bonus applies out to this distance (metres). */
    nearRange: 5,
    /** Damage falls smoothly to `farShare` by this distance (metres). */
    farRange: 30,
    /** Damage multiplier at point-blank (<= nearRange). */
    nearShare: 1.15,
    /** Damage multiplier at long range (>= farRange). */
    farShare: 0.55,
  },

  /** Left mouse. Fast knives that scale strongly with proximity. */
  throwingKnives: {
    name: 'Throwing Knives',
    blurb: 'Fast, accurate knives that deal bonus damage up close and weaken at range.',
    interval: 0.34,
    speed: 56,
    radius: 0.12,
    lifetime: 1.1,
    damage: 155,
    /** Reference distance where proximity scaling equals 1.0x, and long-range floor (mirrors distanceScale). */
    fullDamageRange: 14,
    farRange: 30,
    farShare: 0.55,
  },

  /** Right mouse. A spread of poisoned blades. */
  venomFan: {
    name: 'Venom Fan',
    blurb: 'Throw a spread of poisoned blades that hit hardest up close.',
    cooldown: 10,
    blades: 5,
    /** Angle between neighbouring blades. */
    spreadDegrees: 7,
    speed: 48,
    radius: 0.14,
    lifetime: 0.85,
    damage: 72,
    poisonDamage: 25,
    poisonInterval: 0.5,
    poisonDuration: 2,
  },

  /** Q. Invisible for a few seconds. Attacking ends it. */
  nightshroud: {
    name: 'Nightshroud',
    blurb: 'Turn invisible for a few seconds and move faster. Attacking ends it.',
    cooldown: 16,
    duration: 4,
    moveSpeed: 1.18,
  },

  /** F. Teleport to the spot you aim at. Press again soon after to go back. */
  duskstep: {
    name: 'Duskstep',
    blurb: 'Teleport to the spot you aim at. Press again within a few seconds to snap back.',
    cooldown: 13,
    range: 15,
    /** Seconds in which a second press takes you back to where you started. */
    returnWindow: 3.5,
  },

  /** E. Marks an enemy. Your next hit on them lands far harder, scaling with proximity. */
  killingMark: {
    name: 'Killing Mark',
    blurb: 'Mark the enemy you aim at. Your next hit on them deals heavy bonus damage, stronger up close.',
    range: 45,
    coneDegrees: 9,
    duration: 6,
    bonusDamage: 620,
    /** If the marked enemy falls, Nightshroud and Duskstep are ready again at once. */
    resetOnKill: true,
  },

  // ---- other forms. Each is a different way to play its button, built to the same strength.

  /** Left mouse, second form. No throwing: slashes at arm's length. */
  knifework: {
    name: 'Knifework',
    blurb: "Quick slashes at arm's length. They hit harder from behind.",
    interval: 0.45,
    reach: 2.6,
    arcDegrees: 90,
    damage: 220,
    /** A slash into someone's back deals this many times the damage. */
    backShare: 1.35,
  },

  /** Left mouse, third form. Slower knives that hit hardest up close and leave a bleed. */
  barbedKnives: {
    name: 'Barbed Knives',
    blurb: 'Slower knives that hit hardest up close, weaken at range, and leave a bleed.',
    interval: 0.54,
    speed: 52,
    radius: 0.12,
    lifetime: 1.2,
    damage: 180,
    bleedDamage: 28,
    bleedInterval: 0.5,
    bleedDuration: 1.5,
  },

  /** Right mouse, second form. A lobbed flask and the cloud it leaves. */
  hemlockFlask: {
    name: 'Hemlock Flask',
    blurb: 'Lob a flask that breaks into a cloud of poison. Direct hits hurt more up close.',
    cooldown: 12,
    speed: 26,
    gravity: 16,
    /** The lob leaves this far above the crosshair. */
    loftDegrees: 6,
    radius: 0.2,
    lifetime: 3,
    /** To whoever the flask itself strikes. */
    damage: 85,
    cloudRadius: 4,
    cloudDuration: 2.8,
    poisonDamage: 48,
    poisonInterval: 0.5,
    /** A flask that breaks on a wall leaves its cloud on the ground this far below, or nowhere. */
    dropReach: 6,
  },

  /** Right mouse, third form. Nothing thrown at anyone: ground that slows and stings. */
  strewnCaltrops: {
    name: 'Strewn Caltrops',
    blurb: 'Scatter caltrops on the ground where you aim. Enemies crossing them are slowed and stung.',
    cooldown: 13,
    range: 12,
    radius: 3.5,
    duration: 3.5,
    interval: 0.5,
    damage: 32,
    /** Enemies on them move at this share of their speed. */
    enemySpeed: 0.6,
  },

  /** Q, second form. A shorter vanishing that frees and mends her. */
  slipAway: {
    name: 'Slip Away',
    blurb: 'Break free of slows and roots, vanish for a moment and mend a little. Attacking ends the vanishing.',
    cooldown: 17,
    duration: 2.5,
    /** Health on each pulse of the mending. */
    mend: 100,
    mendInterval: 0.5,
    mendDuration: 2,
  },

  /** Q, third form. No vanishing: speed of foot and of hand. */
  bloodUp: {
    name: 'Blood Up',
    blurb: 'For a few seconds you run faster and your left mouse attacks come faster. You stay in plain sight.',
    cooldown: 16,
    duration: 3.5,
    moveSpeed: 1.24,
    /** The wait between left mouse attacks is multiplied by this. */
    fireShare: 0.85,
  },

  /** F, second form. A dash that cuts, with no way back. */
  runThrough: {
    name: 'Run Through',
    blurb: 'Dash the way you face, cutting every enemy you pass through. There is no way back.',
    cooldown: 12,
    speed: 25,
    duration: 0.3,
    damage: 200,
    /** How close to an enemy counts as passing through them. */
    contactGap: 0.6,
  },

  /** F, third form. A leap away, with blades left behind for whoever follows. */
  partingGift: {
    name: 'Parting Gift',
    blurb: 'Leap backward and throw three poisoned blades at where you were looking.',
    cooldown: 13,
    /** Speed backward and upward as the leap begins. */
    back: 13,
    lift: 7,
    blades: 3,
    spreadDegrees: 7,
  },

  /** E, second form. No mark: everyone near her is struck at once. */
  hundredKnives: {
    name: 'Hundred Knives',
    blurb: 'Throw knives in every direction at once. Every enemy near you that you can see is hit hard.',
    radius: 9,
    centerDamage: 540,
    edgeDamage: 400,
  },

  /** E, third form. No mark: the whole party vanishes. */
  moonlessHour: {
    name: 'Moonless Hour',
    blurb: 'You and the allies near you vanish for a few seconds. Each stays hidden until they hurt someone.',
    radius: 10,
    duration: 4,
  },
} as const satisfies HeroNumbers & Record<string, unknown>;

export const DRUID = {
  id: 'druid',
  name: HERO_NAMES.druid[HERO_DEFAULT_BODY.druid],
  names: HERO_NAMES.druid,
  archetype: 'Druid',
  role: 'prowler',
  tagline: 'Two bodies, one hunter.',
  difficulty: 'hard',
  maxHp: 2350,
  moveSpeed: 6.6,
  ultDamageToFill: 8500,
  ultPassiveFillTime: 240,
  slots: { primary: 'thornVolley', alt: 'brambleHide', q: 'snaringRoots', f: 'direCat', ult: 'elderbear' },
  forms: {
    primary: ['thornVolley', 'whipvine', 'longthorn'],
    alt: ['brambleHide', 'bristle', 'rootfast'],
    q: ['snaringRoots', 'briarPatch', 'reelingVine'],
    f: ['direCat', 'stalkingCat', 'boundingCat'],
    ult: ['elderbear', 'denkeeper', 'redmaw'],
  },

  /** Left mouse on two legs. Three thorn darts at once. */
  thornVolley: {
    name: 'Hawthorn Darts',
    blurb: 'Three thorn darts at once. As a beast, your claws strike instead.',
    interval: 0.56,
    darts: 3,
    /** Angle between neighbouring darts. */
    spreadDegrees: 1.5,
    speed: 50,
    radius: 0.12,
    lifetime: 1.3,
    damage: 75,
  },

  /** Right mouse. A bark shield that also mends you. */
  brambleHide: {
    name: 'Bramble Hide',
    blurb: 'Grow a shield of bark that also mends you for a few seconds.',
    cooldown: 14,
    shield: 450,
    duration: 3.5,
    mend: 55,
    mendInterval: 0.5,
  },

  /** Q. Roots burst from the ground in a line and hold enemies. */
  snaringRoots: {
    name: 'Snaring Roots',
    blurb: 'Roots burst from the ground in a line ahead of you and hold enemies in place.',
    cooldown: 15,
    length: 16,
    halfWidth: 1.3,
    /** Seconds between the cast and the roots breaking the surface. */
    delay: 0.45,
    damage: 145,
    rootDuration: 1.4,
    /** How far above or below the line an enemy can stand and still be caught. */
    heightReach: 3,
  },

  /** F. Become a great cat with a pounce. Press again to change back. */
  direCat: {
    name: 'Dire Cat',
    blurb: 'Become a great cat and pounce forward. You run faster, jump higher, can jump a second time in the air, and fight with claws.',
    cooldown: 12,
    duration: 6.5,
    moveSpeed: 1.4,
    jump: 1.35,
    /** Jumps the cat can make while already in the air: press jump again before landing. */
    airJumps: 1,
    pounceSpeed: 13,
    pounceUp: 6.5,
    clawReach: 2.8,
    clawArcDegrees: 80,
    clawDamage: 185,
    clawInterval: 0.46,
  },

  /** E. Become a huge bear with a deep extra health bar and sweeping swipes. */
  elderbear: {
    name: 'Elderbear',
    blurb: 'Become a huge bear with a deep second health bar and swipes that hit everything in front of you.',
    duration: 7,
    /** Extra health for as long as the bear lasts. */
    bonusHealth: 2000,
    moveSpeed: 0.95,
    /** The bear is a bigger target. */
    radius: 0.7,
    height: 2.3,
    swipeReach: 3.6,
    swipeArcDegrees: 140,
    swipeDamage: 280,
    swipeInterval: 0.72,
  },

  // ---- other forms. Each is a different way to play its button, built to the same strength.

  /** Left mouse on two legs, second form. A vine that lashes everyone in front, a few steps out. */
  whipvine: {
    name: 'Whipvine',
    blurb: 'Lash a thorned vine across everyone in front of you, a few steps out. As a beast, your claws strike instead.',
    interval: 0.78,
    reach: 6,
    arcDegrees: 50,
    damage: 300,
  },

  /** Left mouse on two legs, third form. One thorn at a time, straight and hard. */
  longthorn: {
    name: 'Longthorn',
    blurb: 'One long thorn at a time: slower to throw, harder hitting and dead straight. As a beast, your claws strike instead.',
    interval: 1.05,
    speed: 66,
    radius: 0.1,
    lifetime: 1.4,
    damage: 380,
  },

  /** Right mouse, second form. Less shield and no mending: the thorns go outward. */
  bristle: {
    name: 'Bristle',
    blurb: 'Thorns burst from your hide. Enemies close by are hurt and thrown back, and you gain a small shield.',
    cooldown: 14,
    radius: 4.5,
    damage: 160,
    knockback: 9,
    knockUp: 4,
    shield: 250,
    duration: 3,
  },

  /** Right mouse, third form. Held: he stands like a tree. */
  rootfast: {
    name: 'Rootfast',
    blurb: 'Hold to root yourself. You cannot move or attack, but you take far less damage, cannot be thrown, and mend quickly.',
    cooldown: 14,
    maxDuration: 3,
    /** The share of damage still taken while rooted. */
    damageTaken: 0.5,
    mend: 110,
    mendInterval: 0.5,
  },

  /** Q, second form. No line and no hold: a patch of ground that slows and scratches. */
  briarPatch: {
    name: 'Briar Patch',
    blurb: 'Grow a patch of briars on the ground where you aim. Enemies in it are slowed and scratched.',
    cooldown: 15,
    range: 18,
    radius: 4.5,
    duration: 3.5,
    interval: 0.5,
    damage: 38,
    /** Enemies in it move at this share of their speed. */
    enemySpeed: 0.65,
  },

  /** Q, third form. One enemy, brought to him. */
  reelingVine: {
    name: 'Reeling Vine',
    blurb: 'Catch the enemy you aim at with a vine and haul them to you.',
    cooldown: 17,
    range: 18,
    coneDegrees: 10,
    damage: 110,
    /** How fast they are hauled, and the shortest and longest the haul can take. */
    pullSpeed: 20,
    minTime: 0.35,
    maxTime: 0.8,
    /** They come down this far in front of him. */
    stopShort: 2,
    /** Hauled up onto something higher, they are thrown high enough to clear its edge, as an aimed leap is. */
    climbFrom: 0.4,
    edgeRoom: 1.2,
    edgeClearance: 0.3,
  },

  /** F, second form. A cat that is not seen, and does not pounce. */
  stalkingCat: {
    name: 'Stalking Cat',
    blurb: 'Become a great cat that cannot be seen for a few seconds. Your first claw strike from hiding hits twice as hard.',
    cooldown: 13,
    duration: 6,
    stealthDuration: 3.5,
    /** The first claw strike from hiding deals this many times the damage. */
    firstStrike: 1.75,
  },

  /** F, third form. A cat that comes in with a long aimed leap. */
  boundingCat: {
    name: 'Bounding Cat',
    blurb: 'Become a great cat with a long leap to where you aim. Your claws rake everyone around where you land.',
    cooldown: 13,
    duration: 6,
    range: 18,
    /** Seconds in the air for the shortest and the longest leap. */
    leapTimeMin: 0.45,
    leapTimeMax: 0.8,
    /** Aimed at the side of a ledge, the leap lands on top if the top is within this height of the spot aimed at. */
    climb: 3,
    ledgeInset: 0.8,
    climbFrom: 0.4,
    edgeRoom: 1.2,
    edgeClearance: 0.3,
    radius: 3.5,
    damage: 210,
  },

  /** E, second form. A bear that shelters the allies around it. */
  denkeeper: {
    name: 'Denkeeper',
    blurb: 'Become a huge bear that guards its own. Allies near you take less damage for as long as the bear lasts.',
    duration: 7,
    bonusHealth: 1600,
    moveSpeed: 0.95,
    radius: 0.7,
    height: 2.3,
    swipeReach: 3.6,
    swipeArcDegrees: 140,
    swipeDamage: 280,
    swipeInterval: 0.72,
    guardRadius: 8,
    /** Allies near the bear take this share of damage. */
    allyDamageTaken: 0.75,
  },

  /** E, third form. A shorter, faster, fiercer bear. */
  redmaw: {
    name: 'Redmaw',
    blurb: 'Become a faster, fiercer bear for a shorter time. It has less extra health, and its swipes throw enemies back.',
    duration: 5.5,
    bonusHealth: 1100,
    moveSpeed: 1.15,
    radius: 0.7,
    height: 2.3,
    swipeReach: 3.6,
    swipeArcDegrees: 140,
    swipeDamage: 310,
    swipeInterval: 0.72,
    knockback: 10,
    knockUp: 4,
  },
} as const satisfies HeroNumbers & Record<string, unknown>;

// ------------------------------------------------------------------ menders

export const CLERIC = {
  id: 'cleric',
  name: HERO_NAMES.cleric[HERO_DEFAULT_BODY.cleric],
  names: HERO_NAMES.cleric,
  archetype: 'Cleric',
  role: 'mender',
  tagline: 'The reason your team is still standing.',
  difficulty: 'easy',
  maxHp: 2250,
  moveSpeed: 6.3,
  ultDamageToFill: 7000,
  ultHealToFill: 9000,
  ultPassiveFillTime: 240,
  slots: { primary: 'rebuke', alt: 'mendingLight', q: 'vigil', f: 'shieldingVow', ult: 'chorusOfDawn' },
  forms: {
    primary: ['rebuke', 'reproach', 'tithingLight'],
    alt: ['mendingLight', 'passingGrace', 'keptFlame'],
    q: ['vigil', 'carriedVigil', 'arrestingLight'],
    f: ['shieldingVow', 'wingedVow', 'loneWing'],
    ult: ['chorusOfDawn', 'dirgeOfDusk', 'anoint'],
  },

  /** Left mouse. Bolts of light. */
  rebuke: {
    name: 'Rebuke',
    blurb: 'Bolts of light.',
    interval: 0.56,
    speed: 50,
    radius: 0.18,
    lifetime: 1.6,
    damage: 180,
  },

  /** Right mouse, held. Heals the ally you aim at, again and again. */
  mendingLight: {
    name: 'Mending Light',
    blurb: 'Heal the ally you aim at, or yourself if you aim at nobody. Hold to keep healing.',
    cooldown: 2.0,
    range: 30,
    /** How far the crosshair may be from the ally, in degrees. */
    coneDegrees: 13,
    heal: 540,
  },

  /** Q. A circle of light that heals every ally inside. */
  vigil: {
    name: 'Vigil',
    blurb: 'Place a circle of light where you aim. It heals every ally inside.',
    cooldown: 16,
    range: 20,
    radius: 5.5,
    duration: 3.5,
    interval: 0.5,
    heal: 80,
  },

  /** F. A shield of holy light, for the ally she aims at and for herself. */
  shieldingVow: {
    name: 'Shielding Vow',
    blurb: 'Shield the ally you aim at with holy light, and yourself as well. With no ally in your aim, it is yours alone.',
    cooldown: 12,
    range: 30,
    /** How far off the crosshair an ally may be and still be the one it goes to. */
    coneDegrees: 15,
    /** The shield, the same for the ally and for herself. */
    shield: 400,
    shieldDuration: 3.2,
  },

  /** E. Heals and cleanses every ally in sight. */
  chorusOfDawn: {
    name: 'Chorus of Dawn',
    blurb: 'Heal every ally you can see, and free them from slows, roots, stuns and poison.',
    range: 45,
    heal: 1500,
    /** Further healing in the seconds that follow. */
    mend: 150,
    mendInterval: 0.5,
    mendDuration: 3,
  },

  // ---- other forms. Each is a different way to play its button, built to the same strength.

  /** Left mouse, second form. No bolts: one beam, held on. */
  reproach: {
    name: 'Reproach',
    blurb: 'Hold to pour a steady beam of light into the first enemy it meets.',
    /** Seconds between pulses of the beam. */
    interval: 0.15,
    range: 28,
    beamRadius: 0.25,
    /** Each pulse. */
    damage: 45,
  },

  /** Left mouse, third form. Bolts that hit less hard and mend an ally when they land. */
  tithingLight: {
    name: 'Tithing Light',
    blurb: 'Weaker bolts. Each one that hits mends the most hurt ally near you, or you.',
    interval: 0.56,
    speed: 50,
    radius: 0.18,
    lifetime: 1.6,
    damage: 140,
    mend: 85,
    /** How near to her an ally must be to be the one mended. */
    mendRange: 14,
  },

  /** Right mouse, held, second form. A smaller heal that passes on. */
  passingGrace: {
    name: 'Passing Grace',
    blurb: 'Heal the ally you aim at. The light passes on to two more allies close by, weaker each time. Hold to keep healing.',
    cooldown: 2.0,
    range: 30,
    coneDegrees: 13,
    heal: 400,
    /** How many more allies it passes on to, how far each pass can reach, and what share of the last heal each gives. */
    hops: 2,
    hopRange: 10,
    hopShare: 0.65,
  },

  /** Right mouse, held, third form. Healing that stays on an ally and works over time. */
  keptFlame: {
    name: 'Kept Flame',
    blurb: 'Set a flame on the ally you aim at that mends them steadily for several seconds.',
    cooldown: 4,
    range: 30,
    coneDegrees: 13,
    mend: 120,
    mendInterval: 0.5,
    duration: 5.5,
  },

  /** Q, second form. A smaller circle that goes with one ally. */
  carriedVigil: {
    name: 'Carried Vigil',
    blurb: 'A smaller circle of light that moves with the ally you aim at, or with you, healing every ally inside.',
    cooldown: 16,
    range: 30,
    coneDegrees: 13,
    radius: 4,
    duration: 3.5,
    interval: 0.5,
    heal: 70,
  },

  /** Q, third form. No healing: a circle that holds enemies. */
  arrestingLight: {
    name: 'Arresting Light',
    blurb: 'Mark a circle where you aim. A moment later, light holds every enemy in it in place.',
    cooldown: 16,
    range: 20,
    radius: 4,
    /** Seconds between the mark and the light taking hold. */
    delay: 0.65,
    damage: 90,
    rootDuration: 1.3,
  },

  /** F, second form. Fly to an ally and shield you both, for less. */
  wingedVow: {
    name: 'Winged Vow',
    blurb: 'Fly to the ally you aim at and shield you both. With no ally in view, dash forward instead.',
    cooldown: 12,
    range: 28,
    coneDegrees: 25,
    speed: 26,
    /** The flight ends this close to the ally. */
    arriveDistance: 2.2,
    maxTime: 1.1,
    /** The flight heads for a point this far above the ally until it is close, so it rises over ledges on the way. */
    flightLift: 0.8,
    allyShield: 450,
    selfShield: 200,
    shieldDuration: 3.2,
    /** The ally is shielded if the flight ended within this distance of them. */
    shieldReach: 5,
    /** The dash used when no ally is in view. */
    hopSpeed: 24,
    hopTime: 0.25,
  },

  /** F, third form. A flight that needs no one to fly to. */
  loneWing: {
    name: 'Lone Wing',
    blurb: 'Fly a short way in the direction you look, ally or no ally, and land with a small shield.',
    cooldown: 12,
    speed: 23,
    duration: 0.55,
    selfShield: 200,
    shieldDuration: 3.2,
  },

  /** E, second form. Nothing for allies: every enemy in sight is struck. */
  dirgeOfDusk: {
    name: 'Dirge of Dusk',
    blurb: 'Strike every enemy you can see and slow them for a few seconds.',
    range: 40,
    damage: 520,
    /** Enemies move at this share of their speed. */
    enemySpeed: 0.65,
    enemyDuration: 2.5,
  },

  /** E, third form. Everything on one ally. */
  anoint: {
    name: 'Anoint',
    blurb: 'Bless the ally you aim at, or yourself. For a few seconds they mend fast, take less damage and move faster.',
    range: 35,
    coneDegrees: 13,
    duration: 6,
    mend: 200,
    mendInterval: 0.5,
    /** The anointed take this share of damage. */
    damageTaken: 0.72,
    moveSpeed: 1.22,
  },
} as const satisfies HeroNumbers & Record<string, unknown>;

export const SHAMAN = {
  id: 'shaman',
  name: HERO_NAMES.shaman[HERO_DEFAULT_BODY.shaman],
  names: HERO_NAMES.shaman,
  archetype: 'Shaman',
  role: 'mender',
  tagline: 'Totems and thunder.',
  difficulty: 'medium',
  maxHp: 2400,
  moveSpeed: 6.2,
  ultDamageToFill: 7000,
  ultHealToFill: 9000,
  ultPassiveFillTime: 240,
  slots: { primary: 'skyfork', alt: 'wellspringTotem', q: 'graniteTotem', f: 'galeleap', ult: 'thunderhead' },
  forms: {
    primary: ['skyfork', 'stormleash', 'boltFromTheBlue'],
    alt: ['wellspringTotem', 'suddenRain', 'twinSprings'],
    q: ['graniteTotem', 'mireTotem', 'shudderstoneTotem'],
    f: ['galeleap', 'squall', 'cloudstride'],
    ult: ['thunderhead', 'walkingStorm', 'deepwellTotem'],
  },

  /** Left mouse. A lightning bolt that forks to enemies near the one it hits. */
  skyfork: {
    name: 'Skyfork',
    blurb: 'A bolt of lightning that forks to enemies near the one it hits.',
    interval: 0.72,
    speed: 54,
    radius: 0.18,
    lifetime: 1.4,
    damage: 215,
    /** How many more enemies the bolt forks to. */
    forks: 2,
    forkRange: 7,
    /** A fork deals this share of the bolt's damage. */
    forkShare: 0.45,
  },

  /** Right mouse. A totem that heals allies near it. */
  wellspringTotem: {
    name: 'Wellspring Totem',
    blurb: 'Plant a totem where you aim. It heals allies near it, and heals you half as much again. You hold two.',
    cooldown: 15,
    /** How many he holds. They come back one at a time, each after the full cooldown. */
    charges: 2,
    /** His own totem heals him this many times what it heals anyone else. */
    ownShare: 1.5,
    range: 16,
    duration: 6,
    hp: 700,
    radius: 0.35,
    height: 1.5,
    auraRadius: 6.5,
    interval: 0.5,
    heal: 130,
  },

  /** Q. A totem that makes allies near it take less damage. */
  graniteTotem: {
    name: 'Granite Totem',
    blurb: 'Plant a totem where you aim. Allies near it take less damage.',
    cooldown: 18,
    range: 16,
    duration: 5.5,
    hp: 900,
    radius: 0.35,
    height: 1.5,
    auraRadius: 6.5,
    /** Allies near the totem take this share of damage. */
    damageTaken: 0.75,
    interval: 0.25,
    /** How long the protection lingers after leaving the totem. */
    linger: 0.4,
  },

  /** F. A great wind-borne leap. */
  galeleap: {
    name: 'Galeleap',
    blurb: 'Ride a gust into a great leap in the direction you are moving.',
    cooldown: 12,
    up: 13,
    forward: 11,
  },

  /** E. A storm totem that strikes enemies near it and speeds up allies. */
  thunderhead: {
    name: 'Thunderhead',
    blurb: 'Plant a great storm totem where you aim. Lightning strikes enemies near it and allies near it run faster.',
    range: 22,
    duration: 6,
    hp: 2200,
    radius: 0.5,
    height: 2.4,
    auraRadius: 10,
    interval: 0.75,
    damage: 170,
    /** Allies near the totem move at this multiple of their speed. */
    allySpeed: 1.22,
    allySpeedLinger: 0.8,
  },

  // ---- other forms. Each is a different way to play its button, built to the same strength.

  /** Left mouse, second form. No bolts: lightning that holds on to one enemy close by. */
  stormleash: {
    name: 'Stormleash',
    blurb: 'Hold to leash lightning to the enemy in front of you. It holds on until they get away.',
    /** Seconds between pulses. */
    interval: 0.28,
    /** How close an enemy must be for the leash to take hold, and how far from the crosshair, in degrees. */
    range: 13,
    coneDegrees: 14,
    /** The leash lets go beyond this distance. */
    breakRange: 16,
    /** Each pulse. */
    damage: 80,
  },

  /** Left mouse, third form. Lightning from above, a moment after it is called. */
  boltFromTheBlue: {
    name: 'Bolt from the Blue',
    blurb: 'Call lightning down where you aim. It lands a moment later and hits everyone close to that spot.',
    interval: 0.95,
    range: 32,
    radius: 2.7,
    /** Seconds between the call and the bolt landing. */
    delay: 0.55,
    damage: 330,
  },

  /** Right mouse, second form. No totem: one heal, at once, around him. */
  suddenRain: {
    name: 'Sudden Rain',
    blurb: 'No totem. Rain falls at once on you and every ally near you, and heals you all.',
    cooldown: 13,
    radius: 9,
    heal: 720,
  },

  /** Right mouse, third form. Two small totems, side by side. */
  twinSprings: {
    name: 'Twin Springs',
    blurb: 'Plant two small totems side by side where you aim. Each heals allies near it, for less.',
    cooldown: 15,
    range: 16,
    duration: 5,
    hp: 400,
    radius: 0.3,
    height: 1.1,
    auraRadius: 5.5,
    interval: 0.5,
    heal: 75,
    /** How far apart the two stand. */
    apart: 6,
  },

  /** Q, second form. A totem that slows enemies near it. */
  mireTotem: {
    name: 'Mire Totem',
    blurb: 'Plant a totem where you aim. Enemies near it are slowed.',
    cooldown: 18,
    range: 16,
    duration: 5.5,
    hp: 900,
    radius: 0.35,
    height: 1.5,
    auraRadius: 6.5,
    /** Enemies near the totem move at this share of their speed. */
    enemySpeed: 0.65,
    interval: 0.25,
    /** How long the slow lingers after leaving the totem. */
    linger: 0.4,
  },

  /** Q, third form. A totem that throws enemies back from it, again and again. */
  shudderstoneTotem: {
    name: 'Shudderstone Totem',
    blurb: 'Plant a totem where you aim. Every two seconds it shudders, hurting enemies near it and throwing them back.',
    cooldown: 18,
    range: 16,
    duration: 5.5,
    hp: 900,
    radius: 0.35,
    height: 1.5,
    auraRadius: 6,
    interval: 2,
    /** Seconds from planting to the first shudder. */
    firstPulse: 0.5,
    damage: 135,
    knockback: 11,
    knockUp: 4,
  },

  /** F, second form. No leap: a gust that throws enemies back. */
  squall: {
    name: 'Squall',
    blurb: 'No leap. A gust throws back every enemy close in front of you.',
    cooldown: 12,
    reach: 9,
    arcDegrees: 70,
    damage: 115,
    knockback: 14,
    knockUp: 5,
  },

  /** F, third form. No leap: quick feet and high jumps for a few seconds. */
  cloudstride: {
    name: 'Cloudstride',
    blurb: 'No leap. For a few seconds you run faster and every jump carries you much higher.',
    cooldown: 13,
    duration: 3.2,
    moveSpeed: 1.3,
    /** His jumps leave the ground at this multiple of their speed. */
    jump: 1.7,
  },

  /** E, second form. No totem: the storm goes where he goes. */
  walkingStorm: {
    name: 'Walking Storm',
    blurb: 'No totem. The storm rides on you: lightning strikes enemies near you, and you and allies near you run faster.',
    duration: 6,
    auraRadius: 8,
    interval: 0.75,
    damage: 155,
    allySpeed: 1.22,
    allySpeedLinger: 0.8,
  },

  /** E, third form. A great water totem: strong healing, and it washes off slows and poison. */
  deepwellTotem: {
    name: 'Deepwell Totem',
    blurb: 'Plant a great water totem where you aim. It heals allies near it and washes slows and poison off them.',
    range: 22,
    duration: 6,
    hp: 2200,
    radius: 0.5,
    height: 2.4,
    auraRadius: 10,
    interval: 0.5,
    heal: 220,
  },
} as const satisfies HeroNumbers & Record<string, unknown>;

// ------------------------------------------------------------------ duels

/**
 * The numbers above are made for teams of five, where a Bulwark's deep health is what a team stands behind and a
 * Mender's healing is for others. One against one those same numbers make some heroes beat others nearly every time.
 * In a duel (one against one or two against two, the Gauntlet's bouts too) each of these shares is laid over them,
 * so every hero has an even chance against every other; every other match plays the numbers above as they are.
 *
 * Each share is measured, not guessed: tools/balance/duels.ts plays every pair of heroes against each other many
 * times, bot against bot at the same skill, and these are moved pass by pass until no hero wins much more than half.
 * Bots roll a form for every button, so the other forms are tuned too (tools/balance/forms.py), each toward the
 * others of its button, and health so that a hero's standard build and its rolled forms both come out near even.
 * Anything not named here is played as it is (a share of 1).
 */
export const DUEL_TUNING = {
  /** Each hero's health in a duel, as a share of their own. */
  health: { warrior: 0.535, templar: 0.42, pyromancer: 1.276, necromancer: 0.83, rogue: 1.061, druid: 1.823, cleric: 1.007, shaman: 1.48 } as Record<HeroId, number>,
  /** Damage dealt, by the ability that deals it (as the rules name it in their events: `hurledAxe`, `venom`). */
  damage: {
    // warrior
    returningAxe: 0.87,
    twinHatchets: 1.28,
    dreadRoar: 1.24,
    breakthrough: 1.34,
    vaultingRush: 1.6,
    // templar
    sunhammer: 0.82,
    noonstar: 0.99,
    noonstarBurst: 0.99,
    scouringLight: 1.6,
    // pyromancer
    cinderBolt: 1.117,
    cinderBurst: 1.117,
    sparkFan: 1.1,
    sparkBurst: 1.1,
    lingeringCinder: 1.11,
    kilnbreath: 2,
    flameLance: 0.4,
    ricochetLance: 0.4,
    frostRing: 1.3,
    emberstep: 1.3,
    scorchedExit: 0.8,
    cinderfall: 1.3,
    // necromancer
    marrowLance: 0.894,
    knucklebones: 1.474,
    corpseCandle: 0.93,
    witheringGrasp: 1.6,
    boneThane: 1.2,
    // rogue
    throwingKnives: 1.037,
    barbedKnives: 1.11,
    bleed: 1.11,
    strewnCaltrops: 1.43,
    partingGift: 0.62,
    hundredKnives: 1.25,
    // druid
    thornVolley: 0.845,
    whipvine: 2,
    longthorn: 0.72,
    snaringRoots: 1.25,
    reelingVine: 0.72,
    direCat: 1.25,
    stalkingCat: 0.4,
    boundingCat: 1.35,
    elderbear: 1.25,
    // cleric
    rebuke: 1.02,
    reproach: 1.1,
    tithingLight: 0.94,
    arrestingLight: 2,
    dirgeOfDusk: 1.61,
    // shaman
    skyfork: 0.65,
    skyforkArc: 0.65,
    stormleash: 0.91,
    boltFromTheBlue: 1.53,
    walkingStorm: 1.2,
  } as Record<string, number>,
  /** Healing given, by the ability that gives it. */
  heal: {
    // necromancer
    witheringGrasp: 1.6,
    barrowSleep: 0.6,
    // druid
    rootfast: 2,
    // shaman
    wellspringTotem: 0.4,
  } as Record<string, number>,
  /** Shields given, by the ability that gives them. */
  shield: {
    // warrior
    unbroken: 0.65,
    // necromancer
    witheringGrasp: 1.6,
    // druid
    bristle: 2,
    denkeeper: 1.8,
    redmaw: 1.8,
    // cleric
    wingedVow: 2,
    loneWing: 1.7,
  } as Record<string, number>,
  /** The wait before a button can be used again, by the form on it (`bullRush`, `venomFan`), and for an ultimate's form (`avalanche`) how long it takes to fill. */
  cooldown: {
    // warrior
    raiseShield: 0.8,
    ironhide: 1.37,
    rallyingRoar: 1.15,
    marchingRoar: 0.87,
    bullRush: 1.12,
    vaultingRush: 0.89,
    unbroken: 1.12,
    // templar
    daymantle: 1.44,
    rollingDawn: 0.83,
    pilgrimsHalo: 1.18,
    scouringLight: 0.62,
    suncrowned: 1.39,
    // pyromancer
    flameLance: 1.31,
    rimewall: 1.74,
    scorchedExit: 1.5,
    doubleStep: 1.3,
    // necromancer
    witheringGrasp: 0.65,
    ribcage: 1.75,
    brittleHex: 1.14,
    charnelRush: 1.16,
    boneThane: 0.84,
    gravewalk: 0.86,
    barrowSleep: 2,
    coldPassage: 0.55,
    // rogue
    venomFan: 1.17,
    nightshroud: 0.88,
    slipAway: 1.94,
    bloodUp: 0.88,
    duskstep: 0.88,
    partingGift: 1.81,
    moonlessHour: 0.86,
    // druid
    brambleHide: 1.6,
    bristle: 0.77,
    rootfast: 0.4,
    snaringRoots: 0.9,
    reelingVine: 1.17,
    direCat: 0.86,
    boundingCat: 0.57,
    elderbear: 1.12,
    // cleric
    carriedVigil: 1.74,
    arrestingLight: 0.51,
    shieldingVow: 1.23,
    wingedVow: 0.85,
    dirgeOfDusk: 0.76,
    anoint: 1.25,
    // shaman
    wellspringTotem: 1.13,
    suddenRain: 1.11,
    twinSprings: 0.79,
    graniteTotem: 1.14,
    walkingStorm: 0.75,
    deepwellTotem: 1.44,
  } as Record<string, number>,
  /** How much a barrier (`towerShield`, `lightwall`) or a summoned unit (`thrall`, `wellspringTotem`) can take, by its kind. */
  standing: {
    // templar
    rollingDawn: 1.3,
    // necromancer
    boneThane: 1.3,
    // shaman
    shudderstoneTotem: 1.3,
  } as Record<string, number>,
  /**
   * How strong a form's lasting effect is, by the ability that lays it (`ironhide`, `moonlessHour`): how much a slow
   * takes off speed or a haste adds, how much of a blow a guard spares or a curse adds, and how long a vanish or a root
   * lasts. Damage and mending over time go by `damage` and `heal`.
   */
  effect: {
    // warrior
    ironhide: 0.6,
    vaultingRush: 1.5,
    // templar
    scouringLight: 1.6,
    // rogue
    strewnCaltrops: 1.4,
    // druid
    rootfast: 1.5,
    stalkingCat: 0.6,
    // cleric
    arrestingLight: 2,
  } as Record<string, number>,
  /**
   * Two against two only: each hero's health, as a share of its duel health above. The Cleric's and Shaman's keep
   * their 2v2 health where it was when their duel health was raised to make up for the matchup shares.
   */
  pairHealth: { warrior: 1.2, rogue: 1.1, druid: 1.3, cleric: 0.978, shaman: 0.888 } as Partial<Record<HeroId, number>>,
  /**
   * Two against two only: the healing and shields each hero gives, to itself and its team mate alike, as a share of its
   * duel's above. A Mender's care of a team mate decides too much there, and one against one has no team mate to weigh.
   */
  pairMending: { cleric: 0.39 } as Partial<Record<HeroId, number>>,
  /**
   * Damage one hero deals one particular other hero in a duel, as a share, by attacker and then target (its summons'
   * damage too): `{ druid: { warrior: 0.88 } }`. Some pairings lean one way that no hero's own numbers can right
   * without upsetting its other pairings. Each is evened by the damage dealt to the one of the two who mends itself
   * less (more damage on a big mender moves its duels further than it should), and the pairings even out so that each
   * hero's standing against the field is unchanged. Fitted by tools/balance/matchups.py.
   */
  matchups: {
    warrior: { rogue: 0.982 },
    templar: { warrior: 1.093, pyromancer: 0.947, necromancer: 1.016, rogue: 1.019 },
    necromancer: { warrior: 1.054, pyromancer: 1.065, rogue: 0.985 },
    rogue: { pyromancer: 0.934 },
    druid: { warrior: 0.881, templar: 1.093, pyromancer: 1.11, necromancer: 1.015, rogue: 0.924, shaman: 0.937 },
    cleric: { warrior: 1.051, templar: 1.01, pyromancer: 0.969, necromancer: 1.024, rogue: 1.054, druid: 0.977, shaman: 0.945 },
    shaman: { warrior: 0.9, templar: 0.95, necromancer: 1.016, rogue: 0.95 },
  } as Partial<Record<HeroId, Partial<Record<HeroId, number>>>>,
  /**
   * How much tougher (above 0) or easier (below) the other team's bot of each hero plays than its bot setting, by
   * setting, in settings along BOT_LEVELS (-0.5 plays halfway to the setting below): `{ cleric: { superEasy: 0.8 } }`.
   * Hero numbers do not change, only how well the bot plays them, so that at any setting each hero's bot is about as
   * hard to beat as any other's (see `duelFoeAt` in src/sim/bots/levels.ts). Measured with a stand-in for the player
   * against each setting's bots (tools/balance/duels.ts `--levels`).
   */
  bots: {
    warrior: { superEasy: -0.24, easy: -0.16, tough: 0.14 },
    templar: { superEasy: 0.6, easy: 0.61, normal: 0.38, tough: 0.31, hard: 0.24 },
    pyromancer: { superEasy: -0.15, easy: -0.08, hard: 0.1 },
    necromancer: { superEasy: -0.85, easy: -0.51, normal: -0.28, tough: -0.16, hard: 0.08 },
    rogue: { easy: 0.14, normal: 0.21, tough: 0.47, hard: 0.17, extreme: -0.06 },
    druid: { superEasy: -0.94, easy: -0.87, normal: -0.77, tough: -0.21, hard: -0.1, extreme: -0.15 },
    cleric: { superEasy: 1.27, easy: 1.02, normal: 0.5, tough: 0.3, extreme: -0.28 },
    shaman: { superEasy: 0.1, tough: -0.31, hard: -0.2 },
  } as Partial<Record<HeroId, Record<string, number>>>,
};

/** One of DUEL_TUNING's shares, or 1 for anything it does not name. */
export const duelShare = (table: Readonly<Record<string, number>>, key: string): number => table[key] ?? 1;

// ------------------------------------------------------------------ look-up

export const HERO_DATA = {
  warrior: WARRIOR,
  templar: TEMPLAR,
  pyromancer: PYROMANCER,
  necromancer: NECROMANCER,
  rogue: ROGUE,
  druid: DRUID,
  cleric: CLERIC,
  shaman: SHAMAN,
} as const satisfies Record<HeroId, HeroNumbers>;

/** A hero's name for the chosen version. */
export const heroName = (id: HeroId, body: Body = HERO_DEFAULT_BODY[id]): string => HERO_NAMES[id][body];

/** The given name out of a hero's full name: what is shown over their head and said in passing. */
export const given = (name: string): string => name.split(' ')[0]!;

/** Every form one of a hero's buttons can take, the standard one first. */
export const formsOf = (id: HeroId, slot: AbilitySlot): readonly string[] => {
  const hero: HeroNumbers = HERO_DATA[id];
  return hero.forms?.[slot] ?? [hero.slots[slot]];
};

/** The form on one button in a build. A number that names no form counts as the standard one. */
export const formOf = (id: HeroId, slot: AbilitySlot, build: Readonly<Build>): string => {
  const forms = formsOf(id, slot);
  return forms[build[slot]] ?? forms[0]!;
};

/** A complete build for a hero from whatever was asked for: anything missing or unknown becomes the standard form. */
export const cleanBuild = (id: HeroId, asked?: Partial<Record<AbilitySlot, unknown>> | null): Build => {
  const build: Build = { ...STANDARD_BUILD };
  if (!asked) return build;
  for (const slot of ABILITY_SLOTS) {
    const n = asked[slot];
    if (typeof n === 'number' && Number.isInteger(n) && n > 0 && n < formsOf(id, slot).length) build[slot] = n;
  }
  return build;
};

/** The name and one-line description of one form of a hero's ability, by its entry name. */
export const formText = (id: HeroId, form: string): AbilityText => {
  const entry = (HERO_DATA[id] as HeroNumbers & Record<string, unknown>)[form] as AbilityText;
  return { name: entry.name, blurb: entry.blurb };
};

/**
 * The name and one-line description of the ability on one of a hero's buttons:
 * the standard form, or the one a build puts there.
 */
export const abilityText = (id: HeroId, slot: AbilitySlot, build: Readonly<Build> = STANDARD_BUILD): AbilityText =>
  formText(id, formOf(id, slot, build));
