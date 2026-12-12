// Budgeted spatial wall occlusion for Web Audio.
//
// Uses the map's `Solid.raycast` interface with per-unit TTL caching and a strict per-tick
// raycast budget so busy 5v5 teamfights never stall 60 FPS. Maps occlusion depth smoothly from
// open air (16000 Hz) down to thick walls (1400 Hz) with subtle gain attenuation, while allowing
// semi-penetrative cues (such as enemy ultimates) to remain unmistakable through cover.

import type { V3 } from '../../sim/vec';
import type { Solid } from '../view/shoulderView';

export const OCCLUSION = {
  /** Low-pass cutoff (Hz) when line of sight is completely open. */
  openCutoff: 16000,
  /** Low-pass cutoff (Hz) when fully occluded behind solid map geometry. */
  closedCutoff: 1400,
  /** Floor low-pass cutoff (Hz) for semi-penetrative cues (e.g. enemy ultimates) behind walls. */
  penetrativeCutoff: 4200,
  /** Linear gain multiplier when fully occluded behind solid walls. */
  closedGain: 0.56,
  /** Linear gain multiplier for semi-penetrative cues behind walls. */
  penetrativeGain: 0.82,
  /** Sounds within this distance (metres) of the ear skip occlusion checks. */
  near: 1.5,
  /** Probe heights (metres) above source position: waist & head so low cover gives partial occlusion. */
  lifts: [0.5, 1.6] as readonly number[],
  /** Per-unit cache TTL in milliseconds (within 60–90 ms window). */
  ttlMs: 80,
  /** Maximum raycasts allowed per frame/tick before gracefully falling back to cache/open. */
  budgetPerTick: 12,
  /** Spatial cell size (metres) used to cache keyless world sounds (explosions, footsteps without unit id). */
  cellSize: 1.5,
  /** Maximum ear or source displacement (metres) before a cached entry is invalidated early. */
  moveInvalidate: 2.5,
} as const;

export interface OcclusionResult {
  /** 0 (clear line of sight) to 1 (fully behind solid wall). */
  factor: number;
  /** Target low-pass filter cutoff frequency in Hz. */
  cutoff: number;
  /** Target linear gain multiplier (0..1). */
  gain: number;
}

export interface OcclusionOptions {
  /** Optional unit/entity ID for per-unit TTL caching. */
  key?: number;
  /** Semi-penetrative mode (enemy ultimates): keeps higher floor cutoff & gain through walls. */
  penetrative?: boolean;
  /** Monotonic timestamp in milliseconds. Defaults to `beginFrame` timestamp or `performance.now()`. */
  now?: number;
}

export interface OcclusionConfig {
  ttlMs?: number;
  budgetPerTick?: number;
}

interface CacheEntry {
  factor: number;
  atMs: number;
  earX: number;
  earY: number;
  earZ: number;
  posX: number;
  posY: number;
  posZ: number;
}

const defaultNow = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

const clamp01 = (v: number): number => (!Number.isFinite(v) || v <= 0 ? 0 : v >= 1 ? 1 : v);

/** Maps a raw occlusion factor (`0..1`) to smooth perceptual cutoff frequency and linear gain. */
export const occlusionFromFactor = (factor: number, penetrative = false): OcclusionResult => {
  const f = clamp01(factor);
  const floorCutoff = penetrative ? OCCLUSION.penetrativeCutoff : OCCLUSION.closedCutoff;
  const floorGain = penetrative ? OCCLUSION.penetrativeGain : OCCLUSION.closedGain;
  // Exponential (perceptual octave) interpolation from openCutoff down to floorCutoff.
  const cutoff = OCCLUSION.openCutoff * (floorCutoff / OCCLUSION.openCutoff) ** f;
  const gain = 1 - (1 - floorGain) * f;
  return { factor: f, cutoff, gain };
};

export class AudioOcclusion {
  private readonly ttlMs: number;
  private readonly budgetPerTick: number;
  private readonly cache = new Map<string, CacheEntry>();
  private raysUsed = 0;
  private frameNow: number | null = null;
  private lastEvictMs = 0;

  constructor(config: OcclusionConfig = {}) {
    this.ttlMs = Math.max(1, config.ttlMs ?? OCCLUSION.ttlMs);
    this.budgetPerTick = Math.max(1, config.budgetPerTick ?? OCCLUSION.budgetPerTick);
  }

  /** Resets the per-tick raycast budget and prunes stale cache entries. Call once per frame/tick. */
  beginFrame(now?: number): void {
    const t = now ?? defaultNow();
    this.raysUsed = 0;
    this.frameNow = t;
    if (this.cache.size > 64 || t - this.lastEvictMs >= this.ttlMs * 4 || t < this.lastEvictMs) {
      this.lastEvictMs = t;
      const expireBefore = t - this.ttlMs * 3;
      for (const [k, entry] of this.cache) {
        if (entry.atMs < expireBefore || entry.atMs > t) this.cache.delete(k);
      }
    }
  }

  /** Clears all cached occlusion entries and resets the raycast budget (e.g. on map switch). */
  reset(): void {
    this.cache.clear();
    this.raysUsed = 0;
    this.frameNow = null;
    this.lastEvictMs = 0;
  }

  /** Number of raycasts remaining in the current tick budget. */
  get budgetRemaining(): number {
    return Math.max(0, this.budgetPerTick - this.raysUsed);
  }

  /** Number of raycasts already consumed in the current tick. */
  get raysConsumed(): number {
    return this.raysUsed;
  }

  /** Number of active entries currently stored in the cache. */
  get cacheSize(): number {
    return this.cache.size;
  }

  /**
   * Computes (or serves from cache) wall occlusion between `ear` and `at` against `solid`.
   * Respects per-unit TTL caching and per-tick raycast budgets so audio never stalls rendering.
   */
  sample(ear: V3, at: V3, solid: Solid | null, opts: OcclusionOptions = {}): OcclusionResult {
    const penetrative = !!opts.penetrative;
    if (!solid) return occlusionFromFactor(0, penetrative);

    const dx0 = at.x - ear.x;
    const dy0 = at.y - ear.y;
    const dz0 = at.z - ear.z;
    const dist = Math.hypot(dx0, dy0, dz0);
    if (dist < OCCLUSION.near) return occlusionFromFactor(0, penetrative);

    const now = opts.now ?? this.frameNow ?? defaultNow();
    const cacheKey = this.keyFor(at, opts.key);
    const cached = this.cache.get(cacheKey);
    if (cached && this.isFresh(cached, ear, at, now)) {
      return occlusionFromFactor(cached.factor, penetrative);
    }

    // Budget exhausted for this tick: reuse stale cache if available, otherwise fail-open.
    if (this.raysUsed >= this.budgetPerTick) {
      return occlusionFromFactor(cached ? cached.factor : 0, penetrative);
    }

    let blocked = 0;
    let probed = 0;
    for (const lift of OCCLUSION.lifts) {
      if (this.raysUsed >= this.budgetPerTick) break;
      const dx = at.x - ear.x;
      const dy = at.y + lift - ear.y;
      const dz = at.z - ear.z;
      const len = Math.hypot(dx, dy, dz);
      probed++;
      if (len < 0.05) continue;
      const maxDist = Math.max(0.01, len - 0.02);
      const hit = solid.raycast(ear, { x: dx / len, y: dy / len, z: dz / len }, maxDist);
      this.raysUsed++;
      if (hit && hit.distance < maxDist) blocked++;
    }

    const factor = probed > 0 ? blocked / probed : 0;
    this.cache.set(cacheKey, {
      factor,
      atMs: now,
      earX: ear.x,
      earY: ear.y,
      earZ: ear.z,
      posX: at.x,
      posY: at.y,
      posZ: at.z,
    });
    return occlusionFromFactor(factor, penetrative);
  }

  private keyFor(at: V3, key?: number): string {
    if (key !== undefined) return `u:${key}`;
    const cell = OCCLUSION.cellSize;
    return `c:${Math.round(at.x / cell)},${Math.round(at.y / cell)},${Math.round(at.z / cell)}`;
  }

  private isFresh(entry: CacheEntry, ear: V3, at: V3, now: number): boolean {
    if (now < entry.atMs || now - entry.atMs >= this.ttlMs) return false;
    const earMoved = Math.hypot(ear.x - entry.earX, ear.y - entry.earY, ear.z - entry.earZ);
    if (earMoved >= OCCLUSION.moveInvalidate) return false;
    const posMoved = Math.hypot(at.x - entry.posX, at.y - entry.posY, at.z - entry.posZ);
    if (posMoved >= OCCLUSION.moveInvalidate) return false;
    return true;
  }
}
