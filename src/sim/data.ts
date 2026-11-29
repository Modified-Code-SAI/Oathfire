// The book of numbers. Every health, damage, speed and cooldown value in the
// game lives in this file, so tuning a hero means changing a number here and
// never rewriting rules code.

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

export type Role = 'bulwark' | 'striker' | 'prowler' | 'mender';

export interface HeroNumbers {
  id: string;
  name: string;
  archetype: string;
  role: Role;
  maxHp: number;
  moveSpeed: number;
  /** Total damage that fills the ultimate from empty. */
  ultDamageToFill: number;
  /** Seconds for the ultimate to fill on its own with no damage dealt. */
  ultPassiveFillTime: number;
}

export const PYROMANCER = {
  id: 'pyromancer',
  name: 'Sorcha Cinderwrath',
  archetype: 'Pyromancer',
  role: 'striker',
  maxHp: 2000,
  moveSpeed: 6.4,
  ultDamageToFill: 9000,
  ultPassiveFillTime: 240,

  /** Left mouse. A fire bolt that bursts on impact. */
  cinderBolt: {
    name: 'Cinder Bolt',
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
    name: 'Flame Lance',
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
    cooldown: 12,
    radius: 6.5,
    damage: 250,
    rootDuration: 1.5,
  },

  /** F. Teleport a short distance. */
  emberstep: {
    name: 'Emberstep',
    cooldown: 8,
    distance: 9,
  },

  /** E. Call a meteor down on a marked circle. */
  cinderfall: {
    name: 'Cinderfall',
    range: 45,
    radius: 6,
    delay: 1.25,
    centerDamage: 1800,
    edgeDamage: 700,
  },
} as const satisfies HeroNumbers & Record<string, unknown>;

export const DUMMY = {
  standardHp: 2000,
  toughHp: 4500,
  radius: 0.45,
  height: 1.9,
  respawnTime: 3,
  /** A damaged dummy that is left alone this long is back to full health. */
  mendDelay: 5,
} as const;

/** Chained stuns and roots get shorter: each one inside the window lasts this share of the last. */
export const CONTROL = {
  diminishWindow: 6,
  diminishFactor: 0.6,
} as const;
