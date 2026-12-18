// Deterministic arena hazard system and Ember Surge Shrine escalation for all
// five Oathfire match maps (`vowbridge`, `bellgarth`, `harrowmill`, `fanewood`,
// `hewnhollow`) plus `crucible` (The Ashen Crucible).
//
// Pure 60 Hz simulation module: zero client/renderer/physics imports. Coordinates
// align with the geometry defined in `src/sim/maps/*.ts`, and optional layout
// overrides allow Raid/Wave 2 integration to inject custom vent/updraft sites.

import { type BoonId, draftBoons } from './boons';
import { ticks } from './data';
import { type V3, flatLen, v3 } from './vec';

export const HAZARD_MAP_IDS = [
  'vowbridge',
  'bellgarth',
  'harrowmill',
  'fanewood',
  'hewnhollow',
  'crucible',
] as const;

export type HazardMapId = (typeof HAZARD_MAP_IDS)[number];

export type HazardKind =
  | 'riverSurge'
  | 'belfryShockwave'
  | 'galeUpdrafts'
  | 'tidalFlood'
  | 'ashGeyser'
  | 'lavaVent';

/** Water movement drag and elemental Storm amplification inside shallow water. */
export const WATER_SPEED_MULT = 0.84;
export const WATER_STORM_DAMAGE_MULT = 1.2;

/** Ember Surge Shrine escalation timings (60 Hz ticks). */
export const EMBER_SHRINE = {
  /** Scheduled spawns at 3:30 (210s) and 6:30 (390s). */
  spawnTimesSeconds: [210, 390] as const,
  spawnTicks: [ticks(210), ticks(390)] as const,
  /** Total window the shrine stays open before closing uncaptured (35s). */
  captureWindowTicks: ticks(35),
  /** Uncontested hold duration required to capture the shrine (5s). */
  captureHoldTicks: ticks(5),
  /** Duration of the team-wide Ember Boon granted upon capture (45s). */
  boonDurationTicks: ticks(45),
  /** Default shrine capture ring radius in metres. */
  defaultRadius: 4.5,
  /** Default vertical tolerance for standing inside the shrine ring. */
  heightTolerance: 2.5,
} as const;

/** Cylindrical vertical lift volume (Harrowmill Gale Updrafts, Crucible Thermal Updrafts). */
export interface UpdraftVolume {
  id: string;
  /** Base center of the updraft column on the floor. */
  pos: V3;
  /** Horizontal radius in metres. */
  radius: number;
  /** Vertical reach above `pos.y` in metres. */
  height: number;
  /** Upward launch velocity (m/s) applied to units entering the column. */
  liftVel: number;
  /** True when currently active (persistent updrafts stay true; surge updrafts toggle). */
  active: boolean;
}

/** Axis-aligned shallow water volume (Fanewood Tidal Brook, Vowbridge surge spray). */
export interface WaterVolume {
  id: string;
  min: V3;
  max: V3;
  /** Movement speed multiplier inside the volume (0.84x). */
  speedMult: number;
  /** Storm damage multiplier while standing in the volume (1.2x). */
  stormMult: number;
  /** True while this water volume is flooded / active. */
  active: boolean;
}

/** Active telegraphed hazard warning or erupting zone for HUD, bots, and VFX. */
export interface HazardTelegraph {
  id: string;
  kind: HazardKind;
  shape: 'circle' | 'ring' | 'column';
  pos: V3;
  radius: number;
  height: number;
  /** Tick the warning began. */
  startTick: number;
  /** Tick the hazard fires / erupts. */
  impactTick: number;
  /** Tick the hazard finishes completely. */
  endTick: number;
  /** True once `tick >= impactTick && tick < endTick`. */
  active: boolean;
}

export type ShrineStatus = 'dormant' | 'open' | 'captured' | 'expired';

/** Escalation objective spawning at 3:30, 6:30, or Match Point. */
export interface EmberSurgeShrine {
  status: ShrineStatus;
  pos: V3;
  radius: number;
  /** Tick the current or most recent shrine opened (0 if never). */
  openTick: number;
  /** Tick the open capture window closes (35s after `openTick`). */
  expireTick: number;
  /** Team currently making capture progress (`0`, `1`, or `null`). */
  capturingTeam: number | null;
  /** Capture progress from 0 to 1. */
  progress: number;
  /** True when both teams stand inside the shrine simultaneously. */
  contested: boolean;
  /** Team that captured the shrine, if `status === 'captured'`. */
  capturedByTeam: number | null;
  /** Boon granted upon the most recent capture. */
  grantedBoon: BoonId | null;
  /** How many times the shrine has spawned this match. */
  spawnIndex: number;
}

export interface ActiveTeamEmberBoon {
  team: number;
  boonId: BoonId;
  startTick: number;
  untilTick: number;
}

/** Minimal unit view needed by `HazardSim.step` (satisfied by `Unit` in `types.ts`). */
export interface HazardUnitView {
  id: number;
  team: number;
  pos: V3;
  alive: boolean;
}

/** Per-unit physics/combat effect emitted on a hazard tick. */
export interface HazardUnitEffect {
  unitId: number;
  damage: number;
  impulse: V3;
  burn: boolean;
  stagger: number;
  sourceHazard: HazardKind;
}

export type HazardEvent =
  | { type: 'shrineSpawn'; pos: V3; expireTick: number; matchPoint: boolean }
  | { type: 'shrineCapture'; team: number; boonId: BoonId; boonUntilTick: number }
  | { type: 'shrineExpire'; tick: number }
  | { type: 'emberBoonEnd'; team: number; boonId: BoonId }
  | { type: 'hazardWave'; kind: HazardKind; mapId: string; tick: number }
  | { type: 'hazardImpact'; id: string; kind: HazardKind; pos: V3; radius: number; hits: number };

export interface HazardStepOptions {
  /** Pass true when either team reaches match point to trigger an immediate Ember Surge Shrine. */
  matchPoint?: boolean;
}

export interface HazardStepResult {
  tick: number;
  events: HazardEvent[];
  effects: HazardUnitEffect[];
  telegraphs: readonly HazardTelegraph[];
  shrine: Readonly<EmberSurgeShrine>;
  activeBoon: Readonly<ActiveTeamEmberBoon> | null;
}

export interface UpdraftQueryResult {
  volume: Readonly<UpdraftVolume>;
  /** Effective upward velocity (boosted during Harrowmill gale surges). */
  liftVel: number;
}

export interface HazardSnapshot {
  mapId: string;
  tick: number;
  waveCount: number;
  floodActive: boolean;
  galeSurgeActive: boolean;
  telegraphs: HazardTelegraph[];
  shrine: EmberSurgeShrine;
  activeBoon: ActiveTeamEmberBoon | null;
}

/** Optional coordinate overrides (e.g. injecting `CRUCIBLE_LAYOUT` from `src/sim/maps/crucible.ts`). */
export interface HazardLayoutOverride {
  shrinePos?: V3;
  updrafts?: readonly UpdraftVolume[];
  waterVolumes?: readonly WaterVolume[];
  ventPositions?: readonly V3[];
}

export interface HazardSimOptions {
  /** Deterministic seed for Ember Surge Boon selection. */
  seed?: number;
  /** Disable automatic periodic map hazard waves (manual/shrine waves still run). */
  periodicWaves?: boolean;
  /** Optional custom geometry overrides. */
  layoutOverride?: HazardLayoutOverride;
}

interface HazardMapConfig {
  kind: HazardKind;
  /** Periodic automatic hazard cadence in ticks (0 = only triggered via surge/manual). */
  waveIntervalTicks: number;
  /** First periodic wave tick. */
  firstWaveTick: number;
  shrinePos: V3;
  updrafts: UpdraftVolume[];
  waterVolumes: WaterVolume[];
  ventPositions: V3[];
}

const cloneV3 = (p: V3): V3 => v3(p.x, p.y, p.z);

const makeMapConfig = (mapId: string, override?: HazardLayoutOverride): HazardMapConfig => {
  let config: HazardMapConfig;

  switch (mapId) {
    case 'vowbridge':
      // Bridge deck is y = 8, central square is (0, 8, 0), river walk is x in [12, 16.5] at y = 5.6.
      config = {
        kind: 'riverSurge',
        waveIntervalTicks: ticks(45),
        firstWaveTick: ticks(40),
        shrinePos: v3(0, 8, 0),
        updrafts: [],
        waterVolumes: [
          {
            id: 'vowbridge_spray_east',
            min: v3(11.5, 4.8, -26),
            max: v3(16.8, 7.2, 26),
            speedMult: WATER_SPEED_MULT,
            stormMult: WATER_STORM_DAMAGE_MULT,
            active: false,
          },
          {
            id: 'vowbridge_spray_mid',
            min: v3(-9, 7.5, -9),
            max: v3(9, 9.4, 9),
            speedMult: WATER_SPEED_MULT,
            stormMult: WATER_STORM_DAMAGE_MULT,
            active: false,
          },
        ],
        ventPositions: [v3(0, 8, 0)],
      };
      break;

    case 'bellgarth':
      // Hilltop abbey nave/cloister court is at (0, 6, 0), radius 5.5, bell tower east.
      config = {
        kind: 'belfryShockwave',
        waveIntervalTicks: ticks(42),
        firstWaveTick: ticks(35),
        shrinePos: v3(0, 6, 0),
        updrafts: [],
        waterVolumes: [],
        ventPositions: [v3(0, 6, 0)],
      };
      break;

    case 'harrowmill':
      // Threshing floor at y = 0, Mill Gallery y = 3.4 (west), Granary y = 2.6 (east).
      config = {
        kind: 'galeUpdrafts',
        waveIntervalTicks: ticks(45),
        firstWaveTick: ticks(35),
        shrinePos: v3(0, 0, 0),
        updrafts: [
          { id: 'harrowmill_mill_south', pos: v3(-8.5, 0, 6.5), radius: 2.6, height: 7.5, liftVel: 13.5, active: true },
          { id: 'harrowmill_mill_north', pos: v3(-8.5, 0, -6.5), radius: 2.6, height: 7.5, liftVel: 13.5, active: true },
          { id: 'harrowmill_granary_south', pos: v3(10.5, 0, 7.5), radius: 2.6, height: 6.5, liftVel: 12.5, active: true },
          { id: 'harrowmill_granary_north', pos: v3(10.5, 0, -7.5), radius: 2.6, height: 6.5, liftVel: 12.5, active: true },
        ],
        waterVolumes: [],
        ventPositions: [v3(0, 0, 0)],
      };
      break;

    case 'fanewood':
      // Ground y = 0, raised Temple Hall platform y = 2.6 over x in [-10.5, 10.5], z in [-10.5, 10.5].
      config = {
        kind: 'tidalFlood',
        waveIntervalTicks: ticks(50),
        firstWaveTick: ticks(40),
        shrinePos: v3(0, 2.6, 0),
        updrafts: [],
        waterVolumes: [
          // Persistent knee-deep flank brooks.
          {
            id: 'fanewood_brook_west',
            min: v3(-24, -0.5, -24),
            max: v3(-10.5, 1.4, 24),
            speedMult: WATER_SPEED_MULT,
            stormMult: WATER_STORM_DAMAGE_MULT,
            active: true,
          },
          {
            id: 'fanewood_brook_east',
            min: v3(10.5, -0.5, -24),
            max: v3(24, 1.4, 24),
            speedMult: WATER_SPEED_MULT,
            stormMult: WATER_STORM_DAMAGE_MULT,
            active: true,
          },
          // Tidal surge flood plains in the north & south forecourts (active during waves).
          {
            id: 'fanewood_flood_south',
            min: v3(-24, -0.5, 10.5),
            max: v3(24, 1.4, 25),
            speedMult: WATER_SPEED_MULT,
            stormMult: WATER_STORM_DAMAGE_MULT,
            active: false,
          },
          {
            id: 'fanewood_flood_north',
            min: v3(-24, -0.5, -25),
            max: v3(24, 1.4, -10.5),
            speedMult: WATER_SPEED_MULT,
            stormMult: WATER_STORM_DAMAGE_MULT,
            active: false,
          },
        ],
        ventPositions: [v3(0, 0, 18), v3(0, 0, -18)],
      };
      break;

    case 'hewnhollow':
      // Rim & shrine court at y = 0; west & east quarry pits at y = -4.5; light shafts at x = ±7.5.
      config = {
        kind: 'ashGeyser',
        waveIntervalTicks: ticks(38),
        firstWaveTick: ticks(30),
        shrinePos: v3(0, 0, 0),
        updrafts: [],
        waterVolumes: [],
        ventPositions: [
          v3(-14, -4.5, 10),
          v3(-14, -4.5, -10),
          v3(14, -4.5, 10),
          v3(14, -4.5, -10),
          v3(-7.5, -4.5, 0),
          v3(7.5, -4.5, 0),
        ],
      };
      break;

    case 'crucible':
      // Ashen Crucible: 4 thermal updrafts + 4 perimeter magma vents ringing the Sanctum Throne.
      config = {
        kind: 'lavaVent',
        waveIntervalTicks: ticks(36),
        firstWaveTick: ticks(28),
        shrinePos: v3(0, 0, 0),
        updrafts: [
          { id: 'crucible_updraft_nw', pos: v3(-16, 0, -16), radius: 3.0, height: 11.0, liftVel: 15.5, active: true },
          { id: 'crucible_updraft_ne', pos: v3(16, 0, -16), radius: 3.0, height: 11.0, liftVel: 15.5, active: true },
          { id: 'crucible_updraft_sw', pos: v3(-16, 0, 16), radius: 3.0, height: 11.0, liftVel: 15.5, active: true },
          { id: 'crucible_updraft_se', pos: v3(16, 0, 16), radius: 3.0, height: 11.0, liftVel: 15.5, active: true },
        ],
        waterVolumes: [],
        ventPositions: [
          v3(-22, 0, 0),
          v3(22, 0, 0),
          v3(0, 0, -22),
          v3(0, 0, 22),
        ],
      };
      break;

    default:
      config = {
        kind: 'belfryShockwave',
        waveIntervalTicks: 0,
        firstWaveTick: 0,
        shrinePos: v3(0, 0, 0),
        updrafts: [],
        waterVolumes: [],
        ventPositions: [],
      };
      break;
  }

  if (override?.shrinePos) config.shrinePos = cloneV3(override.shrinePos);
  if (override?.updrafts) config.updrafts = override.updrafts.map((u) => ({ ...u, pos: cloneV3(u.pos) }));
  if (override?.waterVolumes) {
    config.waterVolumes = override.waterVolumes.map((w) => ({
      ...w,
      min: cloneV3(w.min),
      max: cloneV3(w.max),
    }));
  }
  if (override?.ventPositions) config.ventPositions = override.ventPositions.map(cloneV3);

  return config;
};

interface ActiveHazardInstance {
  telegraph: HazardTelegraph;
  firedUnits: Set<number>;
  impactEmitted: boolean;
  damage: number;
  knockHorizontal: number;
  knockUp: number;
  burn: boolean;
  stagger: number;
}

const isPointInBox = (p: V3, min: V3, max: V3): boolean =>
  p.x >= min.x && p.x <= max.x && p.y >= min.y && p.y <= max.y && p.z >= min.z && p.z <= max.z;

const isPointInCylinder = (p: V3, base: V3, radius: number, height: number): boolean =>
  p.y >= base.y - 0.25 &&
  p.y <= base.y + height &&
  flatLen(p.x - base.x, p.z - base.z) <= radius;

/**
 * Pure deterministic 60 Hz hazard and Ember Surge Shrine controller for one match.
 */
export class HazardSim {
  readonly mapId: string;
  private readonly config: HazardMapConfig;
  private readonly seed: number;
  private readonly periodicWaves: boolean;

  private lastTick = 0;
  private waveCount = 0;
  private nextPeriodicWaveTick: number;
  private nextScheduledShrineIndex = 0;
  private matchPointShrineTriggered = false;

  private floodStartTick = Number.POSITIVE_INFINITY;
  private floodUntilTick = -1;
  private galeSurgeStartTick = Number.POSITIVE_INFINITY;
  private galeSurgeUntilTick = -1;
  private activeHazards: ActiveHazardInstance[] = [];
  private activeBoon: ActiveTeamEmberBoon | null = null;
  private shrine: EmberSurgeShrine;

  constructor(mapId: string, options: HazardSimOptions = {}) {
    this.mapId = mapId;
    this.config = makeMapConfig(mapId, options.layoutOverride);
    this.seed = (options.seed ?? 1) >>> 0 || 1;
    this.periodicWaves = options.periodicWaves ?? true;
    this.nextPeriodicWaveTick =
      this.periodicWaves && this.config.waveIntervalTicks > 0 ? this.config.firstWaveTick : Number.POSITIVE_INFINITY;

    this.shrine = {
      status: 'dormant',
      pos: cloneV3(this.config.shrinePos),
      radius: EMBER_SHRINE.defaultRadius,
      openTick: 0,
      expireTick: 0,
      capturingTeam: null,
      progress: 0,
      contested: false,
      capturedByTeam: null,
      grantedBoon: null,
      spawnIndex: 0,
    };
  }

  /** Returns the active updraft volume at `pos` (with surge-adjusted lift velocity), or `null`. */
  queryUpdraft(pos: V3): UpdraftQueryResult | null {
    const galeActive = this.lastTick >= this.galeSurgeStartTick && this.lastTick < this.galeSurgeUntilTick;
    const galeBoost = galeActive ? 1.25 : 1;
    for (const volume of this.config.updrafts) {
      if (!volume.active) continue;
      if (isPointInCylinder(pos, volume.pos, volume.radius, volume.height)) {
        return {
          volume,
          liftVel: volume.liftVel * galeBoost,
        };
      }
    }
    return null;
  }

  /** Returns true when `pos` stands inside any currently flooded `WaterVolume`. */
  isInWater(pos: V3): boolean {
    for (const volume of this.config.waterVolumes) {
      if (volume.active && isPointInBox(pos, volume.min, volume.max)) return true;
    }
    return false;
  }

  /** Returns movement speed multiplier at `pos` (`0.84` in water, `1.0` on dry ground). */
  waterSpeedMult(pos: V3): number {
    for (const volume of this.config.waterVolumes) {
      if (volume.active && isPointInBox(pos, volume.min, volume.max)) return volume.speedMult;
    }
    return 1;
  }

  /** Returns Storm ability damage multiplier at `pos` (`1.2` in water, `1.0` on dry ground). */
  waterStormMult(pos: V3): number {
    for (const volume of this.config.waterVolumes) {
      if (volume.active && isPointInBox(pos, volume.min, volume.max)) return volume.stormMult;
    }
    return 1;
  }

  /** Read-only view of all configured updraft volumes for this map. */
  getUpdrafts(): readonly UpdraftVolume[] {
    return this.config.updrafts;
  }

  /** Read-only view of all configured water volumes for this map. */
  getWaterVolumes(): readonly WaterVolume[] {
    return this.config.waterVolumes;
  }

  /** Read-only list of active telegraphs at the most recent tick. */
  getTelegraphs(): readonly HazardTelegraph[] {
    return this.activeHazards.map((h) => h.telegraph);
  }

  /** Current Ember Surge Shrine state. */
  getShrine(): Readonly<EmberSurgeShrine> {
    return this.shrine;
  }

  /** Currently active team Ember Boon (if still within its 45s duration at `tick`). */
  getActiveBoon(tick = this.lastTick): Readonly<ActiveTeamEmberBoon> | null {
    if (!this.activeBoon || tick >= this.activeBoon.untilTick) return null;
    return this.activeBoon;
  }

  /** Manually triggers a Match Point Ember Surge Shrine if none is currently open. */
  triggerMatchPointShrine(tick: number): boolean {
    if (this.matchPointShrineTriggered || this.shrine.status === 'open') return false;
    this.matchPointShrineTriggered = true;
    this.openShrine(tick);
    return true;
  }

  /** Immediately spawns this map's signature telegraphed hazard wave at `tick`. */
  triggerHazardWave(tick: number): Extract<HazardEvent, { type: 'hazardWave' }> | null {
    if (this.config.ventPositions.length === 0 && this.config.updrafts.length === 0 && this.config.waterVolumes.length === 0) {
      return null;
    }
    this.waveCount++;
    const waveId = this.waveCount;

    switch (this.config.kind) {
      case 'riverSurge': {
        // Vowbridge: 2.0s rising river mist telegraph, radial knockback across bridge mid + 8s spray water.
        const center = this.config.ventPositions[0] ?? v3(0, 8, 0);
        const warning = ticks(2.0);
        const linger = ticks(1.0);
        this.activeHazards.push({
          telegraph: {
            id: `vowbridge_surge_${waveId}`,
            kind: 'riverSurge',
            shape: 'ring',
            pos: cloneV3(center),
            radius: 10.0,
            height: 4.5,
            startTick: tick,
            impactTick: tick + warning,
            endTick: tick + warning + linger,
            active: false,
          },
          firedUnits: new Set(),
          impactEmitted: false,
          damage: 40,
          knockHorizontal: 11.0,
          knockUp: 4.5,
          burn: false,
          stagger: 20,
        });
        if (tick >= this.floodUntilTick) this.floodStartTick = tick + warning;
        this.floodUntilTick = Math.max(this.floodUntilTick, tick + warning + ticks(8.0));
        break;
      }

      case 'belfryShockwave': {
        // Bellgarth: 2.2s tolling warning followed by radial shockwave across central nave.
        const center = this.config.ventPositions[0] ?? v3(0, 6, 0);
        const warning = ticks(2.2);
        const linger = ticks(0.8);
        this.activeHazards.push({
          telegraph: {
            id: `bellgarth_shockwave_${waveId}`,
            kind: 'belfryShockwave',
            shape: 'ring',
            pos: cloneV3(center),
            radius: 12.0,
            height: 6.0,
            startTick: tick,
            impactTick: tick + warning,
            endTick: tick + warning + linger,
            active: false,
          },
          firedUnits: new Set(),
          impactEmitted: false,
          damage: 65,
          knockHorizontal: 9.5,
          knockUp: 3.5,
          burn: false,
          stagger: 30,
        });
        break;
      }

      case 'galeUpdrafts': {
        // Harrowmill: 1.5s wind warning followed by 12s boosted gale updraft surge.
        const center = this.config.ventPositions[0] ?? v3(0, 0, 0);
        const warning = ticks(1.5);
        const duration = ticks(12.0);
        this.activeHazards.push({
          telegraph: {
            id: `harrowmill_gale_${waveId}`,
            kind: 'galeUpdrafts',
            shape: 'circle',
            pos: cloneV3(center),
            radius: 14.0,
            height: 8.0,
            startTick: tick,
            impactTick: tick + warning,
            endTick: tick + warning + duration,
            active: false,
          },
          firedUnits: new Set(),
          impactEmitted: false,
          damage: 0,
          knockHorizontal: 0,
          knockUp: 0,
          burn: false,
          stagger: 0,
        });
        if (tick >= this.galeSurgeUntilTick) this.galeSurgeStartTick = tick + warning;
        this.galeSurgeUntilTick = Math.max(this.galeSurgeUntilTick, tick + warning + duration);
        break;
      }

      case 'tidalFlood': {
        // Fanewood: 2.0s rising tide telegraph -> 14s forecourt flood expanding shallow water.
        const warning = ticks(2.0);
        const duration = ticks(14.0);
        for (let i = 0; i < this.config.ventPositions.length; i++) {
          const pos = this.config.ventPositions[i]!;
          this.activeHazards.push({
            telegraph: {
              id: `fanewood_flood_${waveId}_${i}`,
              kind: 'tidalFlood',
              shape: 'circle',
              pos: cloneV3(pos),
              radius: 12.0,
              height: 2.0,
              startTick: tick,
              impactTick: tick + warning,
              endTick: tick + warning + duration,
              active: false,
            },
            firedUnits: new Set(),
            impactEmitted: false,
            damage: 0,
            knockHorizontal: 0,
            knockUp: 0,
            burn: false,
            stagger: 0,
          });
        }
        if (tick >= this.floodUntilTick) this.floodStartTick = tick + warning;
        this.floodUntilTick = Math.max(this.floodUntilTick, tick + warning + duration);
        break;
      }

      case 'ashGeyser': {
        // Hewnhollow: 1.8s telegraphed magma columns dealing burn + upward launch out of pits.
        const warning = ticks(1.8);
        const activeDuration = ticks(1.2);
        for (let i = 0; i < this.config.ventPositions.length; i++) {
          const pos = this.config.ventPositions[i]!;
          this.activeHazards.push({
            telegraph: {
              id: `hewnhollow_geyser_${waveId}_${i}`,
              kind: 'ashGeyser',
              shape: 'column',
              pos: cloneV3(pos),
              radius: 3.2,
              height: 9.0,
              startTick: tick,
              impactTick: tick + warning,
              endTick: tick + warning + activeDuration,
              active: false,
            },
            firedUnits: new Set(),
            impactEmitted: false,
            damage: 85,
            knockHorizontal: 2.0,
            knockUp: 14.0,
            burn: true,
            stagger: 25,
          });
        }
        break;
      }

      case 'lavaVent': {
        // Crucible: 2.0s perimeter magma vents dealing burn + upward knockback.
        const warning = ticks(2.0);
        const activeDuration = ticks(1.5);
        for (let i = 0; i < this.config.ventPositions.length; i++) {
          const pos = this.config.ventPositions[i]!;
          this.activeHazards.push({
            telegraph: {
              id: `crucible_lavavent_${waveId}_${i}`,
              kind: 'lavaVent',
              shape: 'column',
              pos: cloneV3(pos),
              radius: 4.0,
              height: 7.0,
              startTick: tick,
              impactTick: tick + warning,
              endTick: tick + warning + activeDuration,
              active: false,
            },
            firedUnits: new Set(),
            impactEmitted: false,
            damage: 95,
            knockHorizontal: 4.0,
            knockUp: 13.0,
            burn: true,
            stagger: 30,
          });
        }
        break;
      }
    }

    return { type: 'hazardWave', kind: this.config.kind, mapId: this.mapId, tick };
  }

  /**
   * Advances hazards, flood volumes, periodic waves, and the Ember Surge Shrine
   * by one 60 Hz simulation tick.
   */
  step(tick: number, units: readonly HazardUnitView[], options: HazardStepOptions = {}): HazardStepResult {
    this.lastTick = tick;
    const events: HazardEvent[] = [];
    const effects: HazardUnitEffect[] = [];

    // 1. Expire active team Ember Boon if its 45s timer elapsed.
    if (this.activeBoon && tick >= this.activeBoon.untilTick) {
      events.push({ type: 'emberBoonEnd', team: this.activeBoon.team, boonId: this.activeBoon.boonId });
      this.activeBoon = null;
    }

    // 2. Scheduled Ember Surge Shrine spawns (3:30, 6:30) or Match Point spawn.
    while (
      this.nextScheduledShrineIndex < EMBER_SHRINE.spawnTicks.length &&
      tick >= EMBER_SHRINE.spawnTicks[this.nextScheduledShrineIndex]!
    ) {
      this.nextScheduledShrineIndex++;
      if (this.shrine.status !== 'open') {
        this.openShrine(tick);
        events.push({
          type: 'shrineSpawn',
          pos: cloneV3(this.shrine.pos),
          expireTick: this.shrine.expireTick,
          matchPoint: false,
        });
      }
    }

    if (options.matchPoint && !this.matchPointShrineTriggered && this.shrine.status !== 'open') {
      this.matchPointShrineTriggered = true;
      this.openShrine(tick);
      events.push({
        type: 'shrineSpawn',
        pos: cloneV3(this.shrine.pos),
        expireTick: this.shrine.expireTick,
        matchPoint: true,
      });
    }

    // 3. Step open Ember Surge Shrine capture logic.
    if (this.shrine.status === 'open') {
      this.stepShrine(tick, units, events);
    }

    // 4. Periodic automatic hazard waves.
    if (this.periodicWaves && tick >= this.nextPeriodicWaveTick) {
      const waveEvt = this.triggerHazardWave(tick);
      if (waveEvt) events.push(waveEvt);
      this.nextPeriodicWaveTick = tick + this.config.waveIntervalTicks;
    }

    // 5. Update surge water volumes (flood plains / river surge spray).
    this.syncSurgeWater(tick);

    // 6. Advance active hazard telegraphs and resolve impacts on units.
    const surviving: ActiveHazardInstance[] = [];
    for (const h of this.activeHazards) {
      if (tick >= h.telegraph.endTick) continue;

      h.telegraph.active = tick >= h.telegraph.impactTick;
      if (h.telegraph.active) {
        let hitsThisTick = 0;
        if (h.damage > 0 || h.knockHorizontal > 0 || h.knockUp > 0) {
          for (const u of units) {
            if (!u.alive || h.firedUnits.has(u.id)) continue;
            if (!isPointInCylinder(u.pos, h.telegraph.pos, h.telegraph.radius, h.telegraph.height)) continue;

            h.firedUnits.add(u.id);
            hitsThisTick++;

            const dx = u.pos.x - h.telegraph.pos.x;
            const dz = u.pos.z - h.telegraph.pos.z;
            const dist = flatLen(dx, dz);
            const nx = dist > 1e-6 ? dx / dist : 1;
            const nz = dist > 1e-6 ? dz / dist : 0;

            effects.push({
              unitId: u.id,
              damage: h.damage,
              impulse: v3(nx * h.knockHorizontal, h.knockUp, nz * h.knockHorizontal),
              burn: h.burn,
              stagger: h.stagger,
              sourceHazard: h.telegraph.kind,
            });
          }
        }

        if (!h.impactEmitted) {
          h.impactEmitted = true;
          events.push({
            type: 'hazardImpact',
            id: h.telegraph.id,
            kind: h.telegraph.kind,
            pos: cloneV3(h.telegraph.pos),
            radius: h.telegraph.radius,
            hits: hitsThisTick,
          });
        }
      }

      surviving.push(h);
    }
    this.activeHazards = surviving;

    return {
      tick,
      events,
      effects,
      telegraphs: this.getTelegraphs(),
      shrine: this.shrine,
      activeBoon: this.activeBoon,
    };
  }

  /** Produces a compact serializable snapshot of the hazard simulation state. */
  snapshot(): HazardSnapshot {
    const floodActive = this.config.waterVolumes.some(
      (w) => (w.id.includes('flood') || w.id.includes('spray')) && w.active,
    );
    return {
      mapId: this.mapId,
      tick: this.lastTick,
      waveCount: this.waveCount,
      floodActive,
      galeSurgeActive: this.lastTick >= this.galeSurgeStartTick && this.lastTick < this.galeSurgeUntilTick,
      telegraphs: this.activeHazards.map((h) => ({
        ...h.telegraph,
        pos: cloneV3(h.telegraph.pos),
      })),
      shrine: {
        ...this.shrine,
        pos: cloneV3(this.shrine.pos),
      },
      activeBoon: this.activeBoon ? { ...this.activeBoon } : null,
    };
  }

  private openShrine(tick: number): void {
    this.shrine = {
      status: 'open',
      pos: cloneV3(this.config.shrinePos),
      radius: EMBER_SHRINE.defaultRadius,
      openTick: tick,
      expireTick: tick + EMBER_SHRINE.captureWindowTicks,
      capturingTeam: null,
      progress: 0,
      contested: false,
      capturedByTeam: null,
      grantedBoon: null,
      spawnIndex: this.shrine.spawnIndex + 1,
    };
  }

  private stepShrine(tick: number, units: readonly HazardUnitView[], events: HazardEvent[]): void {
    const teamsPresent = new Set<number>();
    for (const u of units) {
      if (!u.alive) continue;
      const dy = Math.abs(u.pos.y - this.shrine.pos.y);
      if (dy <= EMBER_SHRINE.heightTolerance && flatLen(u.pos.x - this.shrine.pos.x, u.pos.z - this.shrine.pos.z) <= this.shrine.radius) {
        teamsPresent.add(u.team);
      }
    }

    if (teamsPresent.size >= 2) {
      this.shrine.contested = true;
    } else if (teamsPresent.size === 1) {
      this.shrine.contested = false;
      const team = [...teamsPresent][0]!;
      if (this.shrine.capturingTeam !== team) {
        this.shrine.capturingTeam = team;
        this.shrine.progress = 0;
      }
      this.shrine.progress = Math.min(1, this.shrine.progress + 1 / EMBER_SHRINE.captureHoldTicks);

      if (this.shrine.progress >= 1) {
        const drafted = draftBoons(this.seed + this.shrine.spawnIndex * 977 + team * 31, 1);
        const boonId: BoonId = drafted[0]?.id ?? 'oathsurge';
        const boonUntilTick = tick + EMBER_SHRINE.boonDurationTicks;

        this.shrine.status = 'captured';
        this.shrine.capturedByTeam = team;
        this.shrine.grantedBoon = boonId;
        this.activeBoon = {
          team,
          boonId,
          startTick: tick,
          untilTick: boonUntilTick,
        };

        events.push({ type: 'shrineCapture', team, boonId, boonUntilTick });
        const waveEvt = this.triggerHazardWave(tick);
        if (waveEvt) events.push(waveEvt);
        return;
      }
    } else {
      this.shrine.contested = false;
      if (this.shrine.progress > 0) {
        // Gentle decay when abandoned.
        this.shrine.progress = Math.max(0, this.shrine.progress - 0.5 / EMBER_SHRINE.captureHoldTicks);
        if (this.shrine.progress === 0) this.shrine.capturingTeam = null;
      }
    }

    if (tick >= this.shrine.expireTick) {
      this.shrine.status = 'expired';
      this.shrine.contested = false;
      events.push({ type: 'shrineExpire', tick });
    }
  }

  private syncSurgeWater(tick: number): void {
    const surgeActive = tick >= this.floodStartTick && tick < this.floodUntilTick;
    for (const volume of this.config.waterVolumes) {
      if (volume.id.includes('flood') || volume.id.includes('spray')) {
        volume.active = surgeActive;
      }
    }
  }
}
