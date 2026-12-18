// Shared pure-data types for Oathfire's Raid modes:
// Siege of the Ashen Crown (Co-op 1-5) and Crownfall (PvPvE 3v3vBoss).
//
// Everything here is plain serializable data with zero browser, DOM, or renderer imports,
// so the match server, browser prediction/UI, bots, and Vitest suites share one schema.

import type { V3 } from '../vec';

export type RaidVariant = 'coop' | 'pvpve';

export type RaidStage = 'seals' | 'boonDraft' | 'boss' | 'extraction' | 'victory' | 'defeat';

export type BossPhase = 1 | 2 | 3;

export type BossAttackKind =
  | 'idle'
  | 'cleave'
  | 'craterSlam'
  | 'cinderBarrage'
  | 'solarBeam'
  | 'aegisShield'
  | 'cataclysmNova';

export type MobKind = 'cinderThrall' | 'ashguardBulwark' | 'pyreWarden' | 'oathHound';

export type TelegraphShape = 'circle' | 'cone' | 'ring' | 'line';

export type TelegraphSeverity = 'medium' | 'high';

export interface Telegraph {
  id: number;
  sourceId: number;
  kind: string;
  shape: TelegraphShape;
  pos: V3;
  /** Facing direction in radians (yaw 0 points along -Z, matching Oathfire's `levelDir`). */
  yaw: number;
  /** Outer radius for circle/cone/ring, or length for line. */
  radius: number;
  /** Inner safe radius for ring telegraphs (0 for other shapes). */
  innerRadius?: number;
  /** Full angular span in radians for cone telegraphs (e.g. 140 degrees). */
  angle?: number;
  /** Full width across for line telegraphs. */
  width?: number;
  /** Normalized fill progress in [0, 1]. */
  progress: number;
  /** Ticks left until impact or sweep end. */
  remainingTicks: number;
  /** Total telegraph duration in ticks. */
  durationTicks: number;
  /** True while actively dealing damage (e.g. sweeping Solar Beam). */
  active: boolean;
  /** Threat tier: high (red) for heavy boss attacks, medium (yellow) for mob/secondary attacks. */
  severity: TelegraphSeverity;
}

export interface BossState {
  id: number;
  pos: V3;
  prevPos: V3;
  yaw: number;
  hp: number;
  maxHp: number;
  shield: number;
  stagger: number;
  staggerMax: number;
  staggeredTicks: number;
  phase: BossPhase;
  attack: BossAttackKind;
  attackTick: number;
  attackDuration: number;
  weakpointPos: V3;
  targetUnitId: number | null;
  alive: boolean;
  invulnTicks: number;
}

export interface MobState {
  id: number;
  kind: MobKind;
  pos: V3;
  prevPos: V3;
  yaw: number;
  hp: number;
  maxHp: number;
  shield: number;
  stagger: number;
  staggeredTicks: number;
  attackTick: number;
  targetUnitId: number | null;
  alive: boolean;
}

export interface RaidSeal {
  id: 'west' | 'east';
  name: string;
  pos: V3;
  radius: number;
  /** Capture/break progress in [0, 1]. */
  progress: number;
  /** Team owning/claiming the seal (0 or 1), or -1 while unclaimed. */
  owner: number;
  /** Team currently charging the seal, or -1 if none. */
  leader: number;
  /** True when both teams stand inside the seal in PvPvE. */
  contested: boolean;
  /** True once fully broken/claimed. */
  completed: boolean;
}

export interface RaidExtractionState {
  active: boolean;
  pos: V3;
  radius: number;
  /** Team currently holding the Extraction Beacon (0 or 1), or -1 if unheld. */
  holder: number;
  /** Hold progress in [0, 1] over the 15-second extraction window. */
  progress: number;
  contested: boolean;
  inside: [number, number];
}

/** Compact hero state passed into the Raid controller each tick. */
export interface RaidHeroInput {
  id: number;
  seatIndex: number;
  team: number;
  pos: V3;
  alive: boolean;
  role?: string;
  grounded?: boolean;
}

export interface RaidDamageInput {
  amount: number;
  stagger?: number;
  sourceUnitId?: number | null;
  sourceTeam?: number;
  /** Exact 3D impact point for Boss weakpoint checks. */
  hitPos?: V3;
  /** Attacker position for Ashguard Bulwark frontal tower-shield checks. */
  sourcePos?: V3;
  /** True when dealt by an Oath Detonation (shatters Boss Aegis and Bulwark shields). */
  isDetonation?: boolean;
  /** Bypass directional shield mitigation (e.g. flank/area/piercing hits). */
  ignoreShield?: boolean;
}

export interface RaidDamageResult {
  applied: boolean;
  blocked: boolean;
  weakpoint: boolean;
  staggered: boolean;
  shieldBroken: boolean;
  damageDealt: number;
  shieldDamage: number;
  staggerAdded: number;
  killed: boolean;
}

/** Compact wire-friendly Raid summary for HUD, netcode snapshots, and bot AI. */
export interface RaidSnapshot {
  variant: RaidVariant;
  stage: RaidStage;
  tick: number;
  clockTicks: number;
  boonDraftTicks: number;
  respawnEmbers: number;
  respawnEmbersMax: number;
  seals: RaidSeal[];
  crownRelicMult: [number, number];
  teamScore: [number, number];
  bossDamageByTeam: [number, number];
  boonChoices: string[];
  pickedBoons: Record<number, string>;
  boss: BossState;
  mobs: MobState[];
  telegraphs: Telegraph[];
  extraction: RaidExtractionState;
  winner: number | null;
}

export type RaidEvent =
  | { type: 'stageChange'; from: RaidStage; to: RaidStage }
  | { type: 'sealCompleted'; sealId: 'west' | 'east'; team: number }
  | { type: 'boonDraftStart'; choices: string[]; durationTicks: number }
  | { type: 'boonPicked'; seatIndex: number; boonId: string }
  | { type: 'bossPhaseChange'; phase: BossPhase }
  | { type: 'bossAttackStart'; attack: BossAttackKind; pos: V3; yaw: number }
  | {
      type: 'bossAttackImpact';
      attack: BossAttackKind;
      pos: V3;
      radius: number;
      damage: number;
      knockback: number;
      hitUnitIds: number[];
    }
  | { type: 'bossStaggerBreak'; durationTicks: number; interruptedAttack: BossAttackKind }
  | { type: 'bossAegisBroken'; byUnitId: number | null }
  | { type: 'bossDefeated'; killerTeam: number; killerUnitId: number | null }
  | { type: 'mobSpawned'; mobId: number; kind: MobKind; pos: V3 }
  | {
      type: 'mobAttackImpact';
      mobId: number;
      kind: MobKind;
      pos: V3;
      radius: number;
      damage: number;
      hitUnitIds: number[];
    }
  | { type: 'mobDefeated'; mobId: number; kind: MobKind; pos: V3; killerUnitId: number | null }
  | { type: 'emberSpent'; unitId: number; remaining: number }
  | { type: 'extractionStart'; pos: V3; radius: number }
  | { type: 'extractionHolder'; team: number }
  | { type: 'heroHit'; unitId: number; sourceId: number; attack: string; damage: number; knockback: V3 }
  | { type: 'raidEnded'; outcome: 'victory' | 'defeat'; winner: number; reason: string };
