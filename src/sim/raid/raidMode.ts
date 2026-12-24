// Pure deterministic Raid Mode controller supporting:
// - Siege of the Ashen Crown (`variant: 'coop'`, 1-5 heroes, 12 shared Respawn Embers, 12-min collapse timer)
// - Crownfall (`variant: 'pvpve'`, 3v3vBoss, seal race for Crown Relic DPS buffs, 15s Extraction Beacon)
//
// Zero DOM, renderer, or Sim-internal dependencies: driven tick-by-tick via `step(heroes, tick)`
// and combat hooks `applyDamageToBoss`, `applyDamageToMob`, and `pickBoon`.

import { ticks } from '../data';
import { CRUCIBLE_LAYOUT, type CrucibleLayout } from '../maps/crucible';
import { clamp, clone, flatLen, v3 } from '../vec';
import { BossController } from './boss';
import { MobManager, type MobSpawnRequest } from './mobs';
import type {
  BossState,
  MobState,
  RaidDamageInput,
  RaidDamageResult,
  RaidEvent,
  RaidExtractionState,
  RaidHeroInput,
  RaidSeal,
  RaidSnapshot,
  RaidStage,
  RaidVariant,
  Telegraph,
} from './types';

export const RAID_BOON_POOL: readonly string[] = [
  'pyreHaste',
  'aegisWard',
  'sunderStrike',
  'cinderEcho',
  'ironStep',
  'executionersVow',
  'stormConduit',
  'vowLeech',
  'galeStride',
  'radiantAegis',
  'ashbreaker',
  'oathsurge',
];

export const RAID_TUNING = {
  coopClockTicks: ticks(12 * 60),
  pvpveClockTicks: ticks(12 * 60),
  coopRespawnEmbers: 12,
  sealRadius: 5.0,
  sealCaptureTicks: ticks(8.0),
  sealMultiHeroBonus: 0.35,
  sealMaxHeightDiff: 3.0,
  boonDraftCoopTicks: ticks(12.0),
  boonDraftPvpveTicks: ticks(8.0),
  pvpveSealRaceLimitTicks: ticks(90.0),
  crownRelicPerSeal: 0.15,
  sealScoreBonus: 100,
  bossDamagePerScorePoint: 50,
  bossKillScoreBonus: 250,
  extractionRadius: 6.5,
  extractionHoldTicks: ticks(15.0),
  extractionScoreBonus: 500,
} as const;

export interface RaidModeOptions {
  variant: RaidVariant;
  /** Number of human heroes (1..5 in coop, 6 / 3v3 in pvpve). */
  humanCount?: number;
  /** Total active hero seats participating in boon draft (defaults to humanCount or 6 in pvpve). */
  seatCount?: number;
  /** Deterministic RNG seed for boon draft and wave positioning. */
  seed?: number;
  layout?: CrucibleLayout;
  /** Optional initial shared Respawn Embers override for Co-op. */
  respawnEmbers?: number;
  /** Optional clock override in ticks (defaults to 12 minutes). */
  clockTicks?: number;
  /** Optional Campaign chapter & difficulty scaling for the Boss and Mob waves. */
  bossScale?: { hpMult?: number; damageMult?: number; staggerMult?: number };
  mobScale?: { hpMult?: number; damageMult?: number };
  sealNames?: readonly [string, string];
  customSealWaves?: ReadonlyArray<ReadonlyArray<{ kind: import('./types').MobKind; count: number }>>;
  customBossWaves?: ReadonlyArray<ReadonlyArray<{ kind: import('./types').MobKind; count: number }>>;
  /** Boss Rush mode: pre-shatters seals and jumps straight to Boon Draft -> Story Boss showdown! */
  bossRush?: boolean;
}

/** Deterministic seeded pick of `count` distinct Oath Boons. */
export const pickDeterministicBoons = (seed: number, count = 3): string[] => {
  const pool = [...RAID_BOON_POOL];
  let s = (seed >>> 0) || 1;
  const nextRand = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = tmp;
  }
  return pool.slice(0, Math.min(count, pool.length));
};

export class RaidMode {
  readonly variant: RaidVariant;
  readonly humanCount: number;
  readonly boss: BossController;
  readonly mobs: MobManager;
  private readonly layout: CrucibleLayout;
  private readonly seatCount: number;
  private readonly seed: number;
  private readonly customSealWaves?: ReadonlyArray<ReadonlyArray<{ kind: import('./types').MobKind; count: number }>>;
  private readonly customBossWaves?: ReadonlyArray<ReadonlyArray<{ kind: import('./types').MobKind; count: number }>>;

  private stage: RaidStage = 'seals';
  private tick = 0;
  private clockTicks: number;
  private stageTicks = 0;
  private boonDraftTicks = 0;

  private respawnEmbers: number;
  private readonly respawnEmbersMax: number;

  private readonly seals: RaidSeal[];
  private sealsSpawned = false;
  private bossWaveIndex = 0;

  private readonly crownRelicMult: [number, number] = [1, 1];
  private readonly teamScore: [number, number] = [0, 0];
  private readonly bossDamageByTeam: [number, number] = [0, 0];
  private readonly bossDamageScoreRemainder: [number, number] = [0, 0];

  private boonChoices: string[] = [];
  private readonly pickedBoons: Record<number, string> = {};
  private readonly activeSeats = new Set<number>();

  private readonly extraction: RaidExtractionState;
  private winner: number | null = null;

  /** Tracks previous tick alive state per unit ID to detect hero falls automatically. */
  private readonly prevAlive = new Map<number, boolean>();
  /** Events emitted from direct API calls (applyDamage/pickBoon) flushed on the next step(). */
  private readonly pendingEvents: RaidEvent[] = [];

  constructor(options: RaidModeOptions) {
    this.variant = options.variant;
    this.humanCount =
      options.variant === 'pvpve'
        ? clamp(Math.round(options.humanCount ?? 6), 2, 10)
        : clamp(Math.round(options.humanCount ?? 3), 1, 5);
    this.seatCount = options.seatCount ?? (options.variant === 'pvpve' ? 6 : this.humanCount);
    this.seed = options.seed ?? 1337;
    this.layout = options.layout ?? CRUCIBLE_LAYOUT;
    this.customSealWaves = options.customSealWaves;
    this.customBossWaves = options.customBossWaves;

    this.clockTicks =
      options.clockTicks ??
      (options.variant === 'coop' ? RAID_TUNING.coopClockTicks : RAID_TUNING.pvpveClockTicks);
    this.respawnEmbersMax =
      options.variant === 'coop' ? (options.respawnEmbers ?? RAID_TUNING.coopRespawnEmbers) : 0;
    this.respawnEmbers = this.respawnEmbersMax;

    this.boss = new BossController({
      variant: this.variant,
      humanCount: this.humanCount,
      thronePos: this.layout.bossThrone,
      throneRadius: this.layout.throneRadius,
      sanctumPillars: this.layout.sanctumPillars,
      bossScale: options.bossScale,
    });

    const mobHpMult =
      (this.variant === 'pvpve' ? 1.25 : 0.9 + this.humanCount * 0.11) * (options.mobScale?.hpMult ?? 1);
    const mobDmgMult =
      (this.variant === 'pvpve' ? 1.1 : 0.94 + this.humanCount * 0.06) * (options.mobScale?.damageMult ?? 1);
    this.mobs = new MobManager({ hpMult: mobHpMult, damageMult: mobDmgMult });

    this.seals = [
      {
        id: 'west',
        name: options.sealNames?.[0] ?? 'Kiln Aqueduct Seal',
        pos: clone(this.layout.sealWest),
        radius: RAID_TUNING.sealRadius,
        progress: 0,
        owner: -1,
        leader: -1,
        contested: false,
        completed: false,
      },
      {
        id: 'east',
        name: options.sealNames?.[1] ?? 'Ossuary Cloister Seal',
        pos: clone(this.layout.sealEast),
        radius: RAID_TUNING.sealRadius,
        progress: 0,
        owner: -1,
        leader: -1,
        contested: false,
        completed: false,
      },
    ];

    this.extraction = {
      active: false,
      pos: clone(this.layout.extractionBeacon),
      radius: RAID_TUNING.extractionRadius,
      holder: -1,
      progress: 0,
      contested: false,
      inside: [0, 0],
    };

    if (options.bossRush && this.variant === 'coop') {
      this.sealsSpawned = true;
      for (const s of this.seals) {
        s.progress = 1;
        s.completed = true;
        s.owner = 0;
      }
      this.transitionStage('boonDraft', this.pendingEvents);
    }
  }

  getBoss(): BossState {
    return this.boss.state;
  }

  getMobs(): MobState[] {
    return this.mobs.getMobs();
  }

  getTelegraphs(): Telegraph[] {
    const bossTels = this.stage === 'boss' ? this.boss.getTelegraphs() : [];
    return [...bossTels, ...this.mobs.getTelegraphs()];
  }

  drainEvents(): RaidEvent[] {
    return this.pendingEvents.splice(0, this.pendingEvents.length);
  }

  getView(): RaidSnapshot {
    return {
      variant: this.variant,
      stage: this.stage,
      tick: this.tick,
      clockTicks: this.clockTicks,
      boonDraftTicks: this.boonDraftTicks,
      respawnEmbers: this.respawnEmbers,
      respawnEmbersMax: this.respawnEmbersMax,
      seals: this.seals.map((s) => ({ ...s, pos: clone(s.pos) })),
      crownRelicMult: [this.crownRelicMult[0], this.crownRelicMult[1]],
      teamScore: [this.teamScore[0], this.teamScore[1]],
      bossDamageByTeam: [this.bossDamageByTeam[0], this.bossDamageByTeam[1]],
      boonChoices: [...this.boonChoices],
      pickedBoons: { ...this.pickedBoons },
      boss: {
        ...this.boss.state,
        pos: clone(this.boss.state.pos),
        prevPos: clone(this.boss.state.prevPos),
        weakpointPos: clone(this.boss.state.weakpointPos),
      },
      mobs: this.mobs.getMobs().map((m) => ({
        ...m,
        pos: clone(m.pos),
        prevPos: clone(m.prevPos),
      })),
      telegraphs: this.getTelegraphs(),
      extraction: {
        ...this.extraction,
        pos: clone(this.extraction.pos),
        inside: [this.extraction.inside[0], this.extraction.inside[1]],
      },
      winner: this.winner,
    };
  }

  /**
   * Explicitly records a Co-op hero death and consumes one shared Respawn Ember if available.
   */
  recordHeroDeath(unitId: number): RaidEvent[] {
    const events: RaidEvent[] = [];
    if (this.variant !== 'coop' || this.stage === 'victory' || this.stage === 'defeat') return events;
    if (this.respawnEmbers > 0) {
      this.respawnEmbers--;
      const ev: RaidEvent = { type: 'emberSpent', unitId, remaining: this.respawnEmbers };
      events.push(ev);
      this.pendingEvents.push(ev);
    }
    return events;
  }

  /**
   * Picks an Oath Boon for `seatIndex` during the `boonDraft` stage.
   * Advances immediately to `boss` once all active seats have chosen.
   */
  pickBoon(seatIndex: number, boonId: string): boolean {
    if (this.stage !== 'boonDraft') return false;
    if (!this.boonChoices.includes(boonId)) return false;

    this.pickedBoons[seatIndex] = boonId;
    this.activeSeats.add(seatIndex);
    this.pendingEvents.push({ type: 'boonPicked', seatIndex, boonId });

    const requiredSeats = Math.max(this.seatCount, this.activeSeats.size);
    if (Object.keys(this.pickedBoons).length >= requiredSeats) {
      this.transitionStage('boss', this.pendingEvents);
    }
    return true;
  }

  applyDamageToBoss(input: RaidDamageInput): RaidDamageResult {
    if (this.stage !== 'boss') {
      return {
        applied: false,
        blocked: true,
        weakpoint: false,
        staggered: false,
        shieldBroken: false,
        damageDealt: 0,
        shieldDamage: 0,
        staggerAdded: 0,
        killed: false,
      };
    }

    const teamIdx = input.sourceTeam === 0 || input.sourceTeam === 1 ? input.sourceTeam : 0;
    const relicMult = this.crownRelicMult[teamIdx];
    const scaledInput: RaidDamageInput =
      relicMult !== 1 ? { ...input, amount: Math.round(input.amount * relicMult) } : input;

    const events: RaidEvent[] = [];
    const res = this.boss.applyDamage(scaledInput, events);
    const totalDealt = res.damageDealt + res.shieldDamage;

    if (totalDealt > 0 && (teamIdx === 0 || teamIdx === 1)) {
      this.bossDamageByTeam[teamIdx] += totalDealt;
      if (this.variant === 'pvpve') {
        const accum = this.bossDamageScoreRemainder[teamIdx] + totalDealt;
        const pts = Math.floor(accum / RAID_TUNING.bossDamagePerScorePoint);
        this.bossDamageScoreRemainder[teamIdx] = accum % RAID_TUNING.bossDamagePerScorePoint;
        if (pts > 0) this.teamScore[teamIdx] += pts;
      }
    }

    // Spawn any Phase 2/3 reinforcement mob waves triggered by HP threshold crossings.
    const waves = this.boss.consumePendingMobWaves();
    for (let i = 0; i < waves; i++) {
      this.spawnBossMobWave(events);
    }

    if (res.killed) {
      if (this.variant === 'coop') {
        this.winner = 0;
        this.transitionStage('victory', events);
        events.push({
          type: 'raidEnded',
          outcome: 'victory',
          winner: 0,
          reason: 'bossDefeated',
        });
      } else {
        this.teamScore[teamIdx] += RAID_TUNING.bossKillScoreBonus;
        this.extraction.active = true;
        this.extraction.holder = -1;
        this.extraction.progress = 0;
        this.extraction.contested = false;
        this.extraction.inside = [0, 0];
        this.transitionStage('extraction', events);
        events.push({
          type: 'extractionStart',
          pos: clone(this.extraction.pos),
          radius: this.extraction.radius,
        });
      }
    }

    this.pendingEvents.push(...events);
    return res;
  }

  applyDamageToMob(mobId: number, input: RaidDamageInput): RaidDamageResult {
    const teamIdx = input.sourceTeam === 0 || input.sourceTeam === 1 ? input.sourceTeam : 0;
    const relicMult = this.crownRelicMult[teamIdx];
    const scaledInput: RaidDamageInput =
      relicMult !== 1 ? { ...input, amount: Math.round(input.amount * relicMult) } : input;

    const events: RaidEvent[] = [];
    const res = this.mobs.applyDamage(mobId, scaledInput, events);
    if (res.killed && this.variant === 'pvpve') {
      this.teamScore[teamIdx] += 10;
    }
    this.pendingEvents.push(...events);
    return res;
  }

  step(heroes: readonly RaidHeroInput[], tick: number): RaidEvent[] {
    const events: RaidEvent[] = this.pendingEvents.splice(0, this.pendingEvents.length);
    this.tick = tick;

    if (this.stage === 'victory' || this.stage === 'defeat') {
      return events;
    }

    for (const h of heroes) {
      this.activeSeats.add(h.seatIndex);
    }

    // Track alive -> dead transitions for Co-op Respawn Embers & Team Wipe defeat.
    if (this.variant === 'coop') {
      for (const h of heroes) {
        const wasAlive = this.prevAlive.get(h.id);
        if (wasAlive === true && !h.alive) {
          if (this.respawnEmbers > 0) {
            this.respawnEmbers--;
            events.push({ type: 'emberSpent', unitId: h.id, remaining: this.respawnEmbers });
          }
        }
        this.prevAlive.set(h.id, h.alive);
      }
      if (heroes.length > 0 && heroes.every((h) => !h.alive) && this.respawnEmbers <= 0) {
        this.winner = -1;
        this.transitionStage('defeat', events);
        events.push({ type: 'raidEnded', outcome: 'defeat', winner: -1, reason: 'wipe' });
        return events;
      }
    } else {
      for (const h of heroes) this.prevAlive.set(h.id, h.alive);
    }

    // Advance global Raid / Collapse clock.
    this.stageTicks++;
    if (this.clockTicks > 0) this.clockTicks--;
    if (this.clockTicks <= 0) {
      if (this.variant === 'coop') {
        this.winner = -1;
        this.transitionStage('defeat', events);
        events.push({ type: 'raidEnded', outcome: 'defeat', winner: -1, reason: 'collapse' });
      } else {
        const winTeam =
          this.teamScore[0] > this.teamScore[1]
            ? 0
            : this.teamScore[1] > this.teamScore[0]
              ? 1
              : -1;
        this.winner = winTeam;
        this.transitionStage(winTeam >= 0 ? 'victory' : 'defeat', events);
        events.push({
          type: 'raidEnded',
          outcome: winTeam >= 0 ? 'victory' : 'defeat',
          winner: winTeam,
          reason: 'timeout',
        });
      }
      return events;
    }

    if (this.stage === 'seals') {
      this.stepSeals(heroes, tick, events);
    } else if (this.stage === 'boonDraft') {
      this.stepBoonDraft(heroes, tick, events);
    } else if (this.stage === 'boss') {
      this.stepBoss(heroes, tick, events);
    } else if (this.stage === 'extraction') {
      this.stepExtraction(heroes, tick, events);
    }

    return events;
  }

  private transitionStage(to: RaidStage, events: RaidEvent[]): void {
    const from = this.stage;
    if (from === to) return;
    this.stage = to;
    this.stageTicks = 0;
    events.push({ type: 'stageChange', from, to });

    if (to === 'boonDraft') {
      this.boonChoices = pickDeterministicBoons(this.seed + this.tick, 3);
      this.boonDraftTicks =
        this.variant === 'coop' ? RAID_TUNING.boonDraftCoopTicks : RAID_TUNING.boonDraftPvpveTicks;
      events.push({
        type: 'boonDraftStart',
        choices: [...this.boonChoices],
        durationTicks: this.boonDraftTicks,
      });
    } else if (to === 'boss') {
      this.boonDraftTicks = 0;
      // Auto-assign default boon to any active seat that hasn't picked yet.
      if (this.boonChoices.length > 0) {
        const fallback = this.boonChoices[0]!;
        for (const seat of this.activeSeats) {
          if (this.pickedBoons[seat] === undefined) {
            this.pickedBoons[seat] = fallback;
            events.push({ type: 'boonPicked', seatIndex: seat, boonId: fallback });
          }
        }
      }
    }
  }

  private stepSeals(heroes: readonly RaidHeroInput[], tick: number, events: RaidEvent[]): void {
    if (!this.sealsSpawned) {
      this.sealsSpawned = true;
      const w = this.layout.sealWest;
      const e = this.layout.sealEast;
      const initialGuards: MobSpawnRequest[] = [];
      if (this.customSealWaves && this.customSealWaves.length > 0) {
        const anchors = [w, e];
        this.customSealWaves.forEach((wave, wi) => {
          const anchor = anchors[wi % anchors.length]!;
          let slotIdx = 0;
          for (const entry of wave) {
            for (let k = 0; k < entry.count; k++) {
              const ang = (slotIdx++ / 6) * Math.PI * 2;
              initialGuards.push({
                kind: entry.kind,
                pos: v3(anchor.x + Math.cos(ang) * 2.4, anchor.y, anchor.z + Math.sin(ang) * 2.4),
                yaw: Math.PI,
              });
            }
          }
        });
      } else {
        initialGuards.push(
          { kind: 'cinderThrall', pos: v3(w.x - 1.5, w.y, w.z - 2.5), yaw: Math.PI },
          { kind: 'cinderThrall', pos: v3(w.x + 1.5, w.y, w.z + 2.5), yaw: 0 },
          { kind: 'ashguardBulwark', pos: v3(w.x, w.y, w.z + 1.2), yaw: Math.PI },
          { kind: 'cinderThrall', pos: v3(e.x - 1.5, e.y, e.z - 2.5), yaw: Math.PI },
          { kind: 'cinderThrall', pos: v3(e.x + 1.5, e.y, e.z + 2.5), yaw: 0 },
          { kind: 'pyreWarden', pos: v3(e.x, e.y, e.z - 1.5), yaw: Math.PI },
        );
      }
      this.mobs.spawnWave(initialGuards, events);
    }

    events.push(...this.mobs.step(heroes, tick));

    const living = heroes.filter((h) => h.alive);
    for (const seal of this.seals) {
      if (seal.completed) {
        seal.contested = false;
        continue;
      }

      let team0 = 0;
      let team1 = 0;
      for (const h of living) {
        if (Math.abs(h.pos.y - seal.pos.y) > RAID_TUNING.sealMaxHeightDiff) continue;
        if (flatLen(h.pos.x - seal.pos.x, h.pos.z - seal.pos.z) <= seal.radius) {
          if (h.team === 0) team0++;
          else if (h.team === 1) team1++;
        }
      }

      if (this.variant === 'coop') {
        seal.contested = false;
        if (team0 > 0) {
          seal.leader = 0;
          const speedMult = 1 + (team0 - 1) * RAID_TUNING.sealMultiHeroBonus;
          seal.progress = clamp(seal.progress + speedMult / RAID_TUNING.sealCaptureTicks, 0, 1);
          if (seal.progress >= 1) {
            seal.completed = true;
            seal.owner = 0;
            events.push({ type: 'sealCompleted', sealId: seal.id, team: 0 });
          }
        }
      } else {
        seal.contested = team0 > 0 && team1 > 0;
        if (!seal.contested && (team0 > 0 || team1 > 0)) {
          const activeTeam = team0 > 0 ? 0 : 1;
          const count = activeTeam === 0 ? team0 : team1;
          const speedMult = 1 + (count - 1) * RAID_TUNING.sealMultiHeroBonus;
          const delta = speedMult / RAID_TUNING.sealCaptureTicks;

          if (seal.leader === -1 || seal.leader === activeTeam) {
            seal.leader = activeTeam;
            seal.progress = clamp(seal.progress + delta, 0, 1);
          } else {
            // Drain opposing team's partial progress before claiming for activeTeam.
            seal.progress -= delta * 1.25;
            if (seal.progress <= 0) {
              seal.progress = Math.abs(seal.progress);
              seal.leader = activeTeam;
            }
          }

          if (seal.progress >= 1) {
            seal.completed = true;
            seal.owner = activeTeam;
            this.crownRelicMult[activeTeam] = Number(
              (this.crownRelicMult[activeTeam] + RAID_TUNING.crownRelicPerSeal).toFixed(4),
            );
            this.teamScore[activeTeam] += RAID_TUNING.sealScoreBonus;
            events.push({ type: 'sealCompleted', sealId: seal.id, team: activeTeam });
          }
        }
      }
    }

    const allDone = this.seals.every((s) => s.completed);
    const pvpveTimeout =
      this.variant === 'pvpve' && this.stageTicks >= RAID_TUNING.pvpveSealRaceLimitTicks;
    if (allDone || pvpveTimeout) {
      this.transitionStage('boonDraft', events);
    }
  }

  private stepBoonDraft(heroes: readonly RaidHeroInput[], tick: number, events: RaidEvent[]): void {
    events.push(...this.mobs.step(heroes, tick));
    if (this.boonDraftTicks > 0) this.boonDraftTicks--;
    if (this.boonDraftTicks <= 0) {
      this.transitionStage('boss', events);
    }
  }

  private stepBoss(heroes: readonly RaidHeroInput[], tick: number, events: RaidEvent[]): void {
    events.push(...this.boss.step(heroes, tick));

    const waves = this.boss.consumePendingMobWaves();
    for (let i = 0; i < waves; i++) {
      this.spawnBossMobWave(events);
    }

    events.push(...this.mobs.step(heroes, tick));
  }

  private stepExtraction(heroes: readonly RaidHeroInput[], tick: number, events: RaidEvent[]): void {
    events.push(...this.mobs.step(heroes, tick));

    let team0 = 0;
    let team1 = 0;
    for (const h of heroes) {
      if (!h.alive) continue;
      if (Math.abs(h.pos.y - this.extraction.pos.y) > 3.5) continue;
      if (flatLen(h.pos.x - this.extraction.pos.x, h.pos.z - this.extraction.pos.z) <= this.extraction.radius) {
        if (h.team === 0) team0++;
        else if (h.team === 1) team1++;
      }
    }

    this.extraction.inside = [team0, team1];
    this.extraction.contested = team0 > 0 && team1 > 0;

    if (!this.extraction.contested && (team0 > 0 || team1 > 0)) {
      const activeTeam = team0 > 0 ? 0 : 1;
      if (this.extraction.holder !== activeTeam) {
        this.extraction.holder = activeTeam;
        this.extraction.progress = 0;
        events.push({ type: 'extractionHolder', team: activeTeam });
      }
      this.extraction.progress = clamp(
        this.extraction.progress + 1 / RAID_TUNING.extractionHoldTicks,
        0,
        1,
      );

      if (this.extraction.progress >= 1) {
        this.teamScore[activeTeam] += RAID_TUNING.extractionScoreBonus;
        this.winner = activeTeam;
        this.extraction.active = false;
        this.transitionStage('victory', events);
        events.push({
          type: 'raidEnded',
          outcome: 'victory',
          winner: activeTeam,
          reason: 'extractionComplete',
        });
      }
    }
  }

  private spawnBossMobWave(events: RaidEvent[]): void {
    const t = this.layout.bossThrone;
    const waveIdx = this.bossWaveIndex++;
    const ringOffsets: readonly [number, number][] = [
      [-6.5, 5.5],
      [6.5, 5.5],
      [-6.5, -5.5],
      [6.5, -5.5],
      [0, 7.5],
    ];
    const custom = this.customBossWaves?.[waveIdx % Math.max(1, this.customBossWaves?.length ?? 1)];
    const composition: ('cinderThrall' | 'ashguardBulwark' | 'pyreWarden' | 'oathHound')[] = [];
    if (custom && custom.length > 0) {
      for (const entry of custom) {
        for (let k = 0; k < entry.count; k++) composition.push(entry.kind);
      }
    } else if (waveIdx % 2 === 0) {
      composition.push('cinderThrall', 'cinderThrall', 'ashguardBulwark', 'pyreWarden', 'oathHound');
    } else {
      composition.push('cinderThrall', 'oathHound', 'oathHound', 'ashguardBulwark', 'pyreWarden');
    }

    const requests: MobSpawnRequest[] = composition.map((kind, i) => {
      const [ox, oz] = ringOffsets[i % ringOffsets.length]!;
      return { kind, pos: v3(t.x + ox, t.y, t.z + oz), yaw: Math.PI };
    });
    this.mobs.spawnWave(requests, events);
  }
}
