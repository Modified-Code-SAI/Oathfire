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
  /** Reaches full speed in roughly a tenth of a second. */
  groundAccel: 68,
  groundDecel: 56,
  airAccel: 17,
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

export const BODY = {
  radius: 0.4,
  height: 1.8,
  eyeHeight: 1.62,
} as const;

/** Rules for a match between two teams. */
export const MATCH = {
  /** Seconds a defeated hero waits before coming back. */
  respawnTime: 6,
  /** Seconds a hero cannot be hurt just after coming back. */
  spawnProtection: 1.5,
} as const;

/** Rules every fight shares. */
export const COMBAT = {
  /** Healing is weaker on a hero who was hurt this recently, so fights always end. */
  underFireWindow: 1.5,
  /** The share of healing that still lands on a hero under fire. */
  underFireHealing: 0.75,
  /** After a knock-back, how long the legs take to answer fully again. */
  knockControlLoss: 0.35,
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

// ------------------------------------------------------------------- names

export type Role = 'bulwark' | 'striker' | 'prowler' | 'mender';
export type Body = 'male' | 'female';
export type Difficulty = 'easy' | 'medium' | 'hard';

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
  /** Which entry below sits on each button. */
  slots: Record<AbilitySlot, string>;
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

  /** Left mouse. A thrown axe that arcs. */
  hurledAxe: {
    name: 'Hurled Axe',
    blurb: 'Throw a heavy axe that arcs through the air. Strongest at mid range.',
    interval: 0.7,
    speed: 42,
    /** How hard the axe is pulled down. Gives the throw its arc. */
    gravity: 11,
    /** The throw leaves slightly above the crosshair, so it lands on it at mid range. */
    loftDegrees: 1.5,
    radius: 0.24,
    lifetime: 2.5,
    damage: 520,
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
    cooldown: 14,
    radius: 10,
    /** Allies take this share of damage. */
    allyDamageTaken: 0.7,
    allyDuration: 4,
    /** Enemies move at this share of their speed. */
    enemySpeed: 0.6,
    enemyDuration: 2.5,
  },

  /** F. A charge that knocks back the first enemy in the way. */
  bullRush: {
    name: 'Bull Rush',
    blurb: 'Charge forward and knock back the first enemy you hit.',
    cooldown: 9,
    speed: 24,
    duration: 0.5,
    damage: 400,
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
    centerDamage: 800,
    edgeDamage: 350,
    stunDuration: 1.3,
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
  slots: { primary: 'sunhammer', alt: 'lightwall', q: 'sunward', f: 'radiantStep', ult: 'aegis' },

  /** Left mouse. Steady bolts of light from the mace. */
  sunhammer: {
    name: 'Sunhammer',
    blurb: 'Steady bolts of light from your mace.',
    interval: 0.38,
    speed: 72,
    radius: 0.2,
    lifetime: 1.5,
    damage: 250,
  },

  /** Right mouse. A wall of light that stops enemy shots and lets your own through. */
  lightwall: {
    name: 'Lightwall',
    blurb: 'Plant a wall of light. Enemy shots stop at it and your team can shoot through it.',
    cooldown: 14,
    duration: 6,
    hp: 3200,
    halfWidth: 3.5,
    halfHeight: 2,
    /** How far in front of the templar the wall is planted. */
    placeDistance: 3.5,
  },

  /** Q. A circle on the ground that burns enemies and mends allies. */
  sunward: {
    name: 'Sunward',
    blurb: 'Bless the ground around you. The circle burns enemies and slowly mends allies.',
    cooldown: 13,
    duration: 6,
    radius: 6,
    /** Seconds between pulses. */
    interval: 0.5,
    burn: 85,
    mend: 65,
  },

  /** F. A short dash that nothing can hurt you during. */
  radiantStep: {
    name: 'Radiant Step',
    blurb: 'Dash a short way in the direction you are moving. Nothing can hurt you mid-dash.',
    cooldown: 7,
    speed: 28,
    duration: 0.25,
    immuneDuration: 0.3,
  },

  /** E. A dome in which allies cannot be hurt. */
  aegis: {
    name: 'Aegis',
    blurb: 'Raise a dome of light. Allies inside it cannot be hurt for three seconds.',
    radius: 7,
    duration: 3,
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
  maxHp: 2000,
  moveSpeed: 6.4,
  ultDamageToFill: 9000,
  ultPassiveFillTime: 240,
  slots: { primary: 'cinderBolt', alt: 'flameLance', q: 'frostRing', f: 'emberstep', ult: 'cinderfall' },

  /** Left mouse. A fire bolt that bursts on impact. */
  cinderBolt: {
    name: 'Cinder Bolt',
    blurb: 'A fire bolt that bursts where it lands.',
    interval: 0.5,
    speed: 62,
    radius: 0.16,
    lifetime: 1.6,
    directDamage: 400,
    burstDamage: 150,
    burstRadius: 2.6,
    /** Burst damage at the very edge, as a share of full burst damage. */
    burstEdgeShare: 0.4,
  },

  /** Right mouse. Charge, then release a beam that pierces every enemy in line. */
  flameLance: {
    name: 'Scorchlance',
    blurb: 'Hold to charge, then let go to fire a beam that pierces every enemy in line.',
    cooldown: 6,
    chargeTime: 0.9,
    minDamage: 250,
    maxDamage: 900,
    range: 70,
    beamRadius: 0.35,
    moveSpeedWhileCharging: 0.6,
  },

  /** Q. Freeze enemies around you in place for a moment. */
  frostRing: {
    name: 'Frost Ring',
    blurb: 'Freeze the enemies around you in place for a moment.',
    cooldown: 12,
    radius: 6.5,
    damage: 250,
    rootDuration: 1.5,
  },

  /** F. Teleport a short distance. */
  emberstep: {
    name: 'Emberstep',
    blurb: 'Teleport a short way in the direction you look.',
    cooldown: 8,
    distance: 9,
  },

  /** E. Call a meteor down on a marked circle. */
  cinderfall: {
    name: 'Cinderfall',
    blurb: 'Mark a circle, then call a meteor down on it.',
    range: 45,
    radius: 6,
    delay: 1.25,
    centerDamage: 1800,
    edgeDamage: 700,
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
  maxHp: 2100,
  moveSpeed: 6.2,
  ultDamageToFill: 9000,
  ultPassiveFillTime: 240,
  slots: { primary: 'marrowLance', alt: 'witheringGrasp', q: 'raiseThralls', f: 'gravewalk', ult: 'ossuaryGiant' },

  /** Left mouse. A shard of bone that passes through every enemy in its path. */
  marrowLance: {
    name: 'Marrow Lance',
    blurb: 'A shard of bone that passes through every enemy in its path.',
    interval: 0.6,
    speed: 85,
    radius: 0.18,
    lifetime: 0.9,
    damage: 420,
  },

  /** Right mouse, held. Drains a nearby enemy and heals you. */
  witheringGrasp: {
    name: 'Withering Grasp',
    blurb: 'Hold to drain the enemy you aim at. What they lose mends you.',
    cooldown: 8,
    /** How close the enemy must be for the drain to take hold. */
    range: 13,
    /** How far the crosshair may be from the enemy, in degrees. */
    coneDegrees: 14,
    /** The drain snaps beyond this distance. */
    breakRange: 15,
    maxDuration: 3,
    /** Seconds between pulses. */
    interval: 0.2,
    damage: 75,
    /** The share of the damage dealt that comes back as health. */
    healShare: 0.7,
    moveSpeedWhileDraining: 0.85,
  },

  /** Q. Two skeletons that chase an enemy down. */
  raiseThralls: {
    name: 'Raise Thralls',
    blurb: 'Raise two skeletons that chase the enemy you aim at.',
    cooldown: 16,
    count: 2,
    duration: 10,
    hp: 450,
    radius: 0.35,
    height: 1.6,
    speed: 6.6,
    /** How far a thrall looks for someone to chase. */
    sightRange: 30,
    /** How far the crosshair may be from the chosen enemy, in degrees. */
    coneDegrees: 20,
    attackReach: 0.9,
    attackInterval: 0.8,
    damage: 110,
    /** Where the pair rises, measured from the necromancer. */
    spawnAhead: 1.6,
    spawnApart: 1.1,
  },

  /** F. Mist form: fast and untouchable, but unable to attack. */
  gravewalk: {
    name: 'Gravewalk',
    blurb: 'Turn to mist. You move fast and nothing can hit you, but you cannot attack.',
    cooldown: 10,
    duration: 1.5,
    moveSpeed: 1.5,
  },

  /** E. A giant skeleton that marches forward, smashing as it goes. */
  ossuaryGiant: {
    name: 'Ossuary Giant',
    blurb: 'Summon a towering skeleton that marches forward and smashes what it meets.',
    duration: 8,
    hp: 3500,
    radius: 0.9,
    height: 3.6,
    /** The shape that walks the map is slimmer than the shape shots can hit. */
    walkRadius: 0.6,
    walkHeight: 2.4,
    speed: 3.6,
    spawnAhead: 2.5,
    smashInterval: 0.9,
    /** How far in front of the giant each smash lands. */
    smashReach: 2.2,
    smashRadius: 4.5,
    centerDamage: 550,
    edgeDamage: 300,
  },
} as const satisfies HeroNumbers & Record<string, unknown>;

// ----------------------------------------------------------------- prowlers

export const ROGUE = {
  id: 'rogue',
  name: HERO_NAMES.rogue[HERO_DEFAULT_BODY.rogue],
  names: HERO_NAMES.rogue,
  archetype: 'Rogue',
  role: 'prowler',
  tagline: 'In, strike, out.',
  difficulty: 'hard',
  maxHp: 1900,
  moveSpeed: 7,
  ultDamageToFill: 8500,
  ultPassiveFillTime: 240,
  slots: { primary: 'throwingKnives', alt: 'venomFan', q: 'nightshroud', f: 'duskstep', ult: 'killingMark' },

  /** Left mouse. Fast knives that hit hardest up close. */
  throwingKnives: {
    name: 'Throwing Knives',
    blurb: 'Fast, accurate knives that hit hardest up close.',
    interval: 0.22,
    speed: 95,
    radius: 0.12,
    lifetime: 0.8,
    damage: 185,
    /** Full damage out to this distance. */
    fullDamageRange: 14,
    /** Damage has dropped to `farShare` by this distance. */
    farRange: 32,
    farShare: 0.5,
  },

  /** Right mouse. A spread of poisoned blades. */
  venomFan: {
    name: 'Venom Fan',
    blurb: 'Throw a spread of poisoned blades.',
    cooldown: 7,
    blades: 5,
    /** Angle between neighbouring blades. */
    spreadDegrees: 7,
    speed: 70,
    radius: 0.14,
    lifetime: 0.6,
    damage: 110,
    poisonDamage: 35,
    poisonInterval: 0.5,
    poisonDuration: 3,
  },

  /** Q. Invisible for a few seconds. Attacking ends it. */
  nightshroud: {
    name: 'Nightshroud',
    blurb: 'Turn invisible for a few seconds and move faster. Attacking ends it.',
    cooldown: 14,
    duration: 5,
    moveSpeed: 1.2,
  },

  /** F. Teleport to the spot you aim at. Press again soon after to go back. */
  duskstep: {
    name: 'Duskstep',
    blurb: 'Teleport to the spot you aim at. Press again within a few seconds to snap back.',
    cooldown: 11,
    range: 15,
    /** Seconds in which a second press takes you back to where you started. */
    returnWindow: 4,
  },

  /** E. Marks an enemy. Your next hit on them lands far harder. */
  killingMark: {
    name: 'Killing Mark',
    blurb: 'Mark the enemy you aim at. Your next hit on them deals heavy bonus damage.',
    range: 45,
    coneDegrees: 9,
    duration: 8,
    bonusDamage: 1500,
    /** If the marked enemy falls, Nightshroud and Duskstep are ready again at once. */
    resetOnKill: true,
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
  maxHp: 2300,
  moveSpeed: 6.6,
  ultDamageToFill: 8500,
  ultPassiveFillTime: 240,
  slots: { primary: 'thornVolley', alt: 'brambleHide', q: 'snaringRoots', f: 'direCat', ult: 'elderbear' },

  /** Left mouse on two legs. Three thorn darts at once. */
  thornVolley: {
    name: 'Thorn Volley',
    blurb: 'Three thorn darts at once. As a beast, your claws strike instead.',
    interval: 0.42,
    darts: 3,
    /** Angle between neighbouring darts. */
    spreadDegrees: 1.5,
    speed: 80,
    radius: 0.12,
    lifetime: 1,
    damage: 95,
  },

  /** Right mouse. A bark shield that also mends you. */
  brambleHide: {
    name: 'Bramble Hide',
    blurb: 'Grow a shield of bark that also mends you for a few seconds.',
    cooldown: 12,
    shield: 450,
    duration: 4,
    mend: 55,
    mendInterval: 0.5,
  },

  /** Q. Roots burst from the ground in a line and hold enemies. */
  snaringRoots: {
    name: 'Snaring Roots',
    blurb: 'Roots burst from the ground in a line ahead of you and hold enemies in place.',
    cooldown: 13,
    length: 16,
    halfWidth: 1.3,
    /** Seconds between the cast and the roots breaking the surface. */
    delay: 0.4,
    damage: 200,
    rootDuration: 1.5,
    /** How far above or below the line an enemy can stand and still be caught. */
    heightReach: 3,
  },

  /** F. Become a great cat with a pounce. Press again to change back. */
  direCat: {
    name: 'Dire Cat',
    blurb: 'Become a great cat and pounce forward. You run faster, jump higher and fight with claws.',
    cooldown: 9,
    duration: 6,
    moveSpeed: 1.3,
    jump: 1.35,
    pounceSpeed: 13,
    pounceUp: 6.5,
    clawReach: 2.8,
    clawArcDegrees: 80,
    clawDamage: 250,
    clawInterval: 0.36,
  },

  /** E. Become a huge bear with a deep extra health bar and sweeping swipes. */
  elderbear: {
    name: 'Elderbear',
    blurb: 'Become a huge bear with a deep second health bar and swipes that hit everything in front of you.',
    duration: 10,
    /** Extra health for as long as the bear lasts. */
    bonusHealth: 2500,
    moveSpeed: 0.95,
    /** The bear is a bigger target. */
    radius: 0.7,
    height: 2.3,
    swipeReach: 3.6,
    swipeArcDegrees: 140,
    swipeDamage: 400,
    swipeInterval: 0.6,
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
  maxHp: 2200,
  moveSpeed: 6.3,
  ultDamageToFill: 7000,
  ultHealToFill: 9000,
  ultPassiveFillTime: 240,
  slots: { primary: 'rebuke', alt: 'mendingLight', q: 'vigil', f: 'wingedVow', ult: 'chorusOfDawn' },

  /** Left mouse. Bolts of light. */
  rebuke: {
    name: 'Rebuke',
    blurb: 'Bolts of light.',
    interval: 0.42,
    speed: 78,
    radius: 0.18,
    lifetime: 1.3,
    damage: 230,
  },

  /** Right mouse, held. Heals the ally you aim at, again and again. */
  mendingLight: {
    name: 'Mending Light',
    blurb: 'Heal the ally you aim at. Hold to keep healing.',
    cooldown: 1.5,
    range: 30,
    /** How far the crosshair may be from the ally, in degrees. */
    coneDegrees: 13,
    heal: 620,
  },

  /** Q. A circle of light that heals every ally inside. */
  vigil: {
    name: 'Vigil',
    blurb: 'Place a circle of light where you aim. It heals every ally inside.',
    cooldown: 14,
    range: 20,
    radius: 5.5,
    duration: 5,
    interval: 0.5,
    heal: 90,
  },

  /** F. Fly to an ally and shield you both. */
  wingedVow: {
    name: 'Winged Vow',
    blurb: 'Fly to the ally you aim at and shield you both. With no ally in view, dash forward instead.',
    cooldown: 9,
    range: 28,
    coneDegrees: 25,
    speed: 30,
    /** The flight ends this close to the ally. */
    arriveDistance: 2.2,
    maxTime: 1.1,
    /** The flight heads for a point this far above the ally until it is close, so it rises over ledges on the way. */
    flightLift: 0.8,
    allyShield: 450,
    selfShield: 200,
    shieldDuration: 4,
    /** The ally is shielded if the flight ended within this distance of them. */
    shieldReach: 5,
    /** The dash used when no ally is in view. */
    hopSpeed: 28,
    hopTime: 0.25,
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

  /** Left mouse. A lightning bolt that forks to enemies near the one it hits. */
  skyfork: {
    name: 'Skyfork',
    blurb: 'A bolt of lightning that forks to enemies near the one it hits.',
    interval: 0.55,
    speed: 90,
    radius: 0.18,
    lifetime: 1,
    damage: 290,
    /** How many more enemies the bolt forks to. */
    forks: 2,
    forkRange: 7,
    /** A fork deals this share of the bolt's damage. */
    forkShare: 0.45,
  },

  /** Right mouse. A totem that heals allies near it. */
  wellspringTotem: {
    name: 'Wellspring Totem',
    blurb: 'Plant a totem where you aim. It heals allies near it until it runs out or is destroyed.',
    cooldown: 13,
    range: 16,
    duration: 8,
    hp: 700,
    radius: 0.35,
    height: 1.5,
    auraRadius: 8,
    interval: 0.5,
    heal: 140,
  },

  /** Q. A totem that makes allies near it take less damage. */
  graniteTotem: {
    name: 'Granite Totem',
    blurb: 'Plant a totem where you aim. Allies near it take less damage.',
    cooldown: 16,
    range: 16,
    duration: 7,
    hp: 900,
    radius: 0.35,
    height: 1.5,
    auraRadius: 8,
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
    cooldown: 9,
    up: 13,
    forward: 11,
  },

  /** E. A storm totem that strikes enemies near it and speeds up allies. */
  thunderhead: {
    name: 'Thunderhead',
    blurb: 'Plant a great storm totem where you aim. Lightning strikes enemies near it and allies near it run faster.',
    range: 22,
    duration: 8,
    hp: 2200,
    radius: 0.5,
    height: 2.4,
    auraRadius: 11,
    interval: 0.75,
    damage: 240,
    /** Allies near the totem move at this multiple of their speed. */
    allySpeed: 1.25,
    allySpeedLinger: 1,
  },
} as const satisfies HeroNumbers & Record<string, unknown>;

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

/** The name and one-line description of the ability on one of a hero's buttons. */
export const abilityText = (id: HeroId, slot: AbilitySlot): AbilityText => {
  const hero = HERO_DATA[id] as HeroNumbers & Record<string, unknown>;
  const entry = hero[hero.slots[slot]] as AbilityText;
  return { name: entry.name, blurb: entry.blurb };
};
