// Shared shapes for the game rules.

import type { DummySpawn, SpawnPoint } from './map';
import type { Mover } from './physics';
import type { V3 } from './vec';

/** Button bits in an input command. */
export const BTN = {
  FIRE: 1,
  ALT: 2,
  JUMP: 4,
  Q: 8,
  F: 16,
  ULT: 32,
} as const;

/** One player's input for one tick. The same shape is sent to the match server. */
export interface InputCmd {
  /** Strafe, -1 (left) to 1 (right). */
  moveX: number;
  /** Forward, -1 (back) to 1 (forward). */
  moveZ: number;
  yaw: number;
  pitch: number;
  buttons: number;
}

export const NO_INPUT: InputCmd = { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 };

export type CooldownSlot = 'alt' | 'q' | 'f';

export interface HeroState {
  heroId: string;
  lastButtons: number;
  jumpBuffer: number;
  coyote: number;
  /** Ticks left on each cooldown. */
  cooldown: Record<CooldownSlot, number>;
  /** Full length of each cooldown in ticks, for the HUD. */
  cooldownMax: Record<CooldownSlot, number>;
  /** Ticks for which a pressed ability stays queued. */
  buffer: Record<CooldownSlot, number>;
  /** Ticks until the primary attack can fire again. */
  fireTimer: number;
  charging: boolean;
  /** 0 to 1 while charging. */
  charge: number;
  /** 0 to 100. */
  ult: number;
  targeting: boolean;
  targetPos: V3 | null;
  mover: Mover;
  spawn: SpawnPoint;
}

export interface DummyState {
  spawn: DummySpawn;
  tough: boolean;
  /** 0 to 1 along the rail. */
  railT: number;
  railDir: 1 | -1;
  lastHurtTick: number;
}

export interface Unit {
  id: number;
  kind: 'hero' | 'dummy';
  team: number;
  /** Feet position. */
  pos: V3;
  /** Feet position one tick ago, for smooth drawing between ticks. */
  prevPos: V3;
  vel: V3;
  yaw: number;
  pitch: number;
  radius: number;
  height: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  grounded: boolean;
  /** Tick at which a defeated unit comes back, or -1. */
  respawnTick: number;
  /** Rooted in place until this tick. */
  frozenUntil: number;
  lastControlTick: number;
  controlChain: number;
  hero?: HeroState;
  dummy?: DummyState;
}

export interface Projectile {
  id: number;
  kind: 'cinderBolt';
  owner: number;
  team: number;
  pos: V3;
  prevPos: V3;
  dir: V3;
  speed: number;
  radius: number;
  dieTick: number;
}

/** A delayed area hit, such as a meteor on its way down. */
export interface Strike {
  id: number;
  kind: 'cinderfall';
  owner: number;
  team: number;
  pos: V3;
  radius: number;
  startTick: number;
  impactTick: number;
}

/** Things that happened this tick. The rules emit them; graphics and sound react. */
export type SimEvent =
  | { type: 'fire'; unit: number; ability: 'cinderBolt'; origin: V3; dir: V3; projectile: number }
  | { type: 'impact'; kind: 'cinderBolt'; pos: V3; normal: V3; hitUnit: number | null; projectile: number }
  | {
      type: 'damage';
      target: number;
      source: number;
      amount: number;
      pos: V3;
      ability: string;
      killed: boolean;
    }
  | { type: 'death'; unit: number; pos: V3 }
  | { type: 'respawn'; unit: number }
  | { type: 'mend'; unit: number }
  | { type: 'chargeStart'; unit: number }
  | { type: 'beam'; unit: number; from: V3; to: V3; charge: number; hits: number }
  | { type: 'frostRing'; unit: number; pos: V3; radius: number; hits: number }
  | { type: 'frozen'; unit: number; duration: number }
  | { type: 'teleport'; unit: number; from: V3; to: V3 }
  | { type: 'ultReady'; unit: number }
  | { type: 'ultTargetStart'; unit: number }
  | { type: 'ultTargetCancel'; unit: number }
  | { type: 'meteorCall'; unit: number; strike: number; pos: V3; radius: number; delay: number }
  | { type: 'meteorImpact'; strike: number; pos: V3; radius: number; hits: number }
  | { type: 'jump'; unit: number }
  | { type: 'land'; unit: number; speed: number };
