// Hostile Projectile Near-Miss HRTF Stereo Doppler Whiz-By Tracker & Web Audio Synthesizer.
//
// Tracks hostile projectiles tick-over-tick against the listener's head frame (`earPos`,
// `earForward`, `earRight`), detects exact segment closest approach within 3.5 m at speeds
// >= 14 m/s, enforces per-projectile deduplication and a 0.18 s global anti-spam cooldown,
// computes physical radial Doppler pitch sweeps clamped to 0.68..1.38 with stereo pan sweeps,
// and synthesizes a zero-asset filtered-noise + subtle tonal swoosh in Web Audio.

import { type V3, clamp, dot, len, normalize, sub } from '../../sim/vec';

/** Tuning constants for near-miss detection and realistic radial Doppler calculation. */
export const DOPPLER = {
  /** Maximum closest-approach distance from the ear (metres) that triggers a near-miss whiz-by. */
  maxDistance: 3.5,
  /** Minimum projectile speed (m/s) required to generate an audible air-cutting whiz-by. */
  minSpeed: 14,
  /** Global anti-spam cooldown (seconds) between consecutive near-miss whiz-by triggers. */
  cooldownSec: 0.18,
  /** Speed of sound in dry air (m/s) used for the physical radial Doppler ratio. */
  speedOfSound: 343,
  /** Minimum clamped receding Doppler pitch multiplier. */
  minRate: 0.68,
  /** Maximum clamped approaching Doppler pitch multiplier. */
  maxRate: 1.38,
  /** Minimum output gain at the outer 3.5 m boundary. */
  minGain: 0.22,
  /** Base bandpass center frequency (Hz) for the filtered-noise air rush. */
  defaultNoiseHz: 1450,
  /** Base oscillator frequency (Hz) for the subtle tonal swoosh layer. */
  defaultToneHz: 420,
} as const;

/** Listener head/ear frame in world space. */
export interface ListenerFrame {
  earPos: V3;
  earForward: V3;
  earRight: V3;
  /** Optional listener team ID used to determine hostile projectiles when `proj.hostile` is omitted. */
  team?: number;
}

/** Minimal projectile snapshot passed into `DopplerTracker.update` each simulation tick. */
export interface TrackedProjectile {
  id: number | string;
  pos: V3;
  /** Optional instantaneous velocity (m/s); if omitted, velocity is derived tick-over-tick. */
  vel?: V3;
  /** Projectile team ID (compared against `listener.team` when `hostile` is omitted). */
  team?: number;
  /** Explicit hostility override (`true` = hostile, `false` = friendly). */
  hostile?: boolean;
  /** Optional projectile archetype (e.g. `blade`, `fire`, `spin`, `bone`, `light`, `arc`). */
  kind?: string;
}

/** Computed spatial and Doppler synthesis parameters for a single near-miss whiz-by. */
export interface DopplerCue {
  projectileId: number | string;
  /** Closest approach distance to `earPos` in metres (`<= 3.5`). */
  distance: number;
  /** Projectile speed in m/s (`>= 14`). */
  speed: number;
  /** Stereo pan at closest approach (`-1` full left .. `+1` full right). */
  pan: number;
  /** Stereo pan as the projectile approaches (`-1..1`). */
  startPan: number;
  /** Stereo pan as the projectile recedes (`-1..1`). */
  endPan: number;
  /** Approaching Doppler pitch ratio (`> 1.0`, clamped `<= 1.38`). */
  startRate: number;
  /** Receding Doppler pitch ratio (`< 1.0`, clamped `>= 0.68`). */
  endRate: number;
  /** Distance-attenuated linear gain (`0..1`). */
  gain: number;
  /** Swoosh duration in seconds. */
  duration: number;
  /** Front/back orientation relative to `earForward` (`-1` behind .. `+1` in front). */
  frontness: number;
  /** World-space position of closest approach. */
  closestPos: V3;
  /** Optional projectile archetype for subtle timbre tinting. */
  kind?: string;
}

/** Result of projecting a target point onto a line segment `[a, b]`. */
export interface SegmentApproach {
  point: V3;
  /** Unclamped parametric position along `a -> b`. Values in `[0, 1]` cross inside the segment. */
  tRaw: number;
  /** Clamped parametric position in `[0, 1]`. */
  t: number;
  /** Euclidean distance from `target` to `point` in metres. */
  dist: number;
}

/** Computes the closest point on segment `[a, b]` to `target` plus unclamped parameter `tRaw`. */
export const closestPointOnSegment = (a: V3, b: V3, target: V3): SegmentApproach => {
  const segX = b.x - a.x;
  const segY = b.y - a.y;
  const segZ = b.z - a.z;
  const segLenSq = segX * segX + segY * segY + segZ * segZ;

  const toX = target.x - a.x;
  const toY = target.y - a.y;
  const toZ = target.z - a.z;

  const tRaw = segLenSq > 1e-12 ? (toX * segX + toY * segY + toZ * segZ) / segLenSq : 0;
  const t = clamp(tRaw, 0, 1);
  const px = a.x + segX * t;
  const py = a.y + segY * t;
  const pz = a.z + segZ * t;
  const dx = px - target.x;
  const dy = py - target.y;
  const dz = pz - target.z;

  return {
    point: { x: px, y: py, z: pz },
    tRaw,
    t,
    dist: Math.sqrt(dx * dx + dy * dy + dz * dz),
  };
};

/** Computes stereo pan (`-1..1`) for a world-space point against the listener's ear position and right axis. */
export const computeStereoPan = (point: V3, earPos: V3, earRight: V3): number => {
  const rel = sub(point, earPos);
  const d = len(rel);
  if (d <= 1e-6) return 0;
  const right = normalize(earRight);
  if (len(right) <= 1e-6) return 0;
  return clamp(dot(rel, right) / d, -1, 1);
};

/** Computes radial Doppler approaching (`startRate > 1`) and receding (`endRate < 1`) pitch ratios. */
export const computeDopplerRates = (
  speed: number,
  closestDist: number,
  duration = 0.24,
  speedOfSound: number = DOPPLER.speedOfSound,
): { startRate: number; endRate: number; radialSpeed: number } => {
  const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 0;
  const safeDist = Number.isFinite(closestDist) && closestDist > 0 ? closestDist : 0;
  const c = Math.max(50, Number.isFinite(speedOfSound) ? speedOfSound : DOPPLER.speedOfSound);

  if (safeSpeed <= 1e-6) {
    return { startRate: 1, endRate: 1, radialSpeed: 0 };
  }

  const halfWindow = clamp(duration * 0.5, 0.08, 0.18);
  const leadDist = Math.max(safeSpeed * halfWindow, safeDist * 0.9, 1.0);
  const cosTheta = leadDist / Math.sqrt(leadDist * leadDist + safeDist * safeDist);
  const radialSpeed = safeSpeed * cosTheta;

  const rawStart = radialSpeed >= c * 0.95 ? DOPPLER.maxRate : c / (c - radialSpeed);
  const rawEnd = c / (c + radialSpeed);

  const startRate = clamp(rawStart, 1.001, DOPPLER.maxRate);
  const endRate = clamp(rawEnd, DOPPLER.minRate, 0.999);
  return { startRate, endRate, radialSpeed };
};

/** Computes smooth distance-attenuated gain falloff (`0..1`) for a near-miss at `closestDist`. */
export const computeWhizGain = (
  closestDist: number,
  maxDistance: number = DOPPLER.maxDistance,
  speed: number = DOPPLER.minSpeed,
): number => {
  const maxD = Math.max(0.1, maxDistance);
  const d = clamp(closestDist, 0, maxD);
  const closeness = 1 - d / maxD;
  const distGain = DOPPLER.minGain + (1 - DOPPLER.minGain) * (closeness ** 1.35);
  // Modest energy boost for high-velocity projectiles, capped cleanly at unity.
  const speedScale = clamp(0.84 + Math.max(0, speed - DOPPLER.minSpeed) * 0.004, 0.84, 1.0);
  return clamp(distGain * speedScale, DOPPLER.minGain * 0.84, 1);
};

/** Optional tuning overrides for `DopplerTracker`. */
export interface DopplerTrackerOptions {
  maxDistance?: number;
  minSpeed?: number;
  cooldownSec?: number;
  speedOfSound?: number;
}

interface TrackedState {
  pos: V3;
  wasApproaching: boolean;
}

const isHostile = (proj: TrackedProjectile, listenerTeam?: number): boolean => {
  if (proj.hostile !== undefined) return proj.hostile;
  if (listenerTeam !== undefined && proj.team !== undefined) return proj.team !== listenerTeam;
  return false;
};

/**
 * Tracks active projectiles tick-over-tick against the listener's head orientation and emits
 * stereo Doppler whiz-by cues when a hostile projectile passes its closest approach within range.
 */
export class DopplerTracker {
  private readonly maxDistance: number;
  private readonly minSpeed: number;
  private readonly cooldownSec: number;
  private readonly speedOfSound: number;

  private readonly tracked = new Map<number | string, TrackedState>();
  private readonly whizzed = new Set<number | string>();
  private lastTriggerTime = -Infinity;

  constructor(options: DopplerTrackerOptions = {}) {
    this.maxDistance = Math.max(0.1, options.maxDistance ?? DOPPLER.maxDistance);
    this.minSpeed = Math.max(0.1, options.minSpeed ?? DOPPLER.minSpeed);
    this.cooldownSec = Math.max(0, options.cooldownSec ?? DOPPLER.cooldownSec);
    this.speedOfSound = Math.max(50, options.speedOfSound ?? DOPPLER.speedOfSound);
  }

  /**
   * Advances tracker state by one simulation tick and returns the highest-priority near-miss
   * `DopplerCue` (closest approach) if triggered, or `null` otherwise.
   */
  update(
    listener: ListenerFrame,
    projectiles: readonly TrackedProjectile[],
    dt: number,
    now: number,
  ): DopplerCue | null {
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const safeNow = Number.isFinite(now) ? now : 0;
    const activeIds = new Set<number | string>();
    const earForward = normalize(listener.earForward);
    const earRight = normalize(listener.earRight);

    let bestCue: DopplerCue | null = null;

    for (const proj of projectiles) {
      activeIds.add(proj.id);
      const prev = this.tracked.get(proj.id);
      const hostile = isHostile(proj, listener.team);

      if (!prev) {
        let approaching = false;
        if (proj.vel) {
          const toEar = sub(listener.earPos, proj.pos);
          approaching = dot(toEar, proj.vel) > 0;
        }
        this.tracked.set(proj.id, {
          pos: { x: proj.pos.x, y: proj.pos.y, z: proj.pos.z },
          wasApproaching: approaching,
        });
        continue;
      }

      const seg = sub(proj.pos, prev.pos);
      const segLen = len(seg);
      const vel: V3 =
        safeDt > 1e-6
          ? { x: seg.x / safeDt, y: seg.y / safeDt, z: seg.z / safeDt }
          : (proj.vel ?? { x: 0, y: 0, z: 0 });
      const speed = len(vel);

      const approach = closestPointOnSegment(prev.pos, proj.pos, listener.earPos);
      const crossedSegment = approach.tRaw >= 0 && approach.tRaw <= 1 && segLen > 1e-6;
      const crossedByListenerMotion = approach.tRaw < 0 && prev.wasApproaching;
      const crossed = crossedSegment || crossedByListenerMotion;

      // Update tracked state for next tick.
      const stillApproaching = approach.tRaw > 1;
      prev.pos = { x: proj.pos.x, y: proj.pos.y, z: proj.pos.z };
      prev.wasApproaching = stillApproaching;

      if (!hostile || this.whizzed.has(proj.id) || !crossed) continue;
      if (speed < this.minSpeed || approach.dist > this.maxDistance) continue;

      const duration = clamp(0.32 - (speed - this.minSpeed) * 0.0022, 0.18, 0.32);
      const { startRate, endRate } = computeDopplerRates(speed, approach.dist, duration, this.speedOfSound);
      const halfWindow = clamp(duration * 0.5, 0.08, 0.18);

      const prePos: V3 = {
        x: approach.point.x - vel.x * halfWindow,
        y: approach.point.y - vel.y * halfWindow,
        z: approach.point.z - vel.z * halfWindow,
      };
      const postPos: V3 = {
        x: approach.point.x + vel.x * halfWindow,
        y: approach.point.y + vel.y * halfWindow,
        z: approach.point.z + vel.z * halfWindow,
      };

      const pan = computeStereoPan(approach.point, listener.earPos, earRight);
      const startPan = computeStereoPan(prePos, listener.earPos, earRight);
      const endPan = computeStereoPan(postPos, listener.earPos, earRight);
      const gain = computeWhizGain(approach.dist, this.maxDistance, speed);

      const rel = sub(approach.point, listener.earPos);
      const relLen = len(rel);
      const frontness = relLen > 1e-6 && len(earForward) > 1e-6 ? clamp(dot(rel, earForward) / relLen, -1, 1) : 0;

      const cue: DopplerCue = {
        projectileId: proj.id,
        distance: approach.dist,
        speed,
        pan,
        startPan,
        endPan,
        startRate,
        endRate,
        gain,
        duration,
        frontness,
        closestPos: approach.point,
        kind: proj.kind,
      };

      if (!bestCue || cue.distance < bestCue.distance || (cue.distance === bestCue.distance && cue.speed > bestCue.speed)) {
        bestCue = cue;
      }
    }

    // Prune expired projectiles so memory stays bounded to live projectiles only.
    for (const id of this.tracked.keys()) {
      if (!activeIds.has(id)) {
        this.tracked.delete(id);
        this.whizzed.delete(id);
      }
    }

    if (!bestCue) return null;
    if (safeNow - this.lastTriggerTime < this.cooldownSec - 1e-9) {
      return null;
    }

    this.whizzed.add(bestCue.projectileId);
    this.lastTriggerTime = safeNow;
    return bestCue;
  }

  /** Resets all tracked projectile state, deduplication flags, and cooldown history. */
  reset(): void {
    this.tracked.clear();
    this.whizzed.clear();
    this.lastTriggerTime = -Infinity;
  }

  /** Returns whether a projectile ID has already emitted a near-miss whiz-by cue. */
  hasWhizzed(id: number | string): boolean {
    return this.whizzed.has(id);
  }

  /** Number of projectiles currently tracked. */
  get trackedCount(): number {
    return this.tracked.size;
  }
}

const whizNoiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

const getWhizNoiseBuffer = (ctx: BaseAudioContext): AudioBuffer => {
  const cached = whizNoiseCache.get(ctx);
  if (cached) return cached;

  const sampleRate = Math.max(8000, ctx.sampleRate || 44100);
  const length = Math.floor(sampleRate * 0.6);
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  let state = 0x9e3779b9;
  for (let i = 0; i < length; i++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    data[i] = ((state >>> 0) / 0x80000000) - 1;
  }
  whizNoiseCache.set(ctx, buffer);
  return buffer;
};

const timbreForKind = (kind?: string): { noiseHz: number; toneHz: number; q: number; wave: OscillatorType } => {
  switch (kind) {
    case 'blade':
      return { noiseHz: 2100, toneHz: 620, q: 3.1, wave: 'triangle' };
    case 'fire':
      return { noiseHz: 980, toneHz: 260, q: 1.8, wave: 'sine' };
    case 'spin':
      return { noiseHz: 1180, toneHz: 320, q: 2.2, wave: 'sawtooth' };
    case 'light':
    case 'arc':
      return { noiseHz: 2350, toneHz: 740, q: 3.4, wave: 'sine' };
    case 'bone':
      return { noiseHz: 1550, toneHz: 460, q: 2.6, wave: 'triangle' };
    default:
      return { noiseHz: DOPPLER.defaultNoiseHz, toneHz: DOPPLER.defaultToneHz, q: 2.4, wave: 'triangle' };
  }
};

/** Control handle returned by `playWhizby` for inspection or early cancellation. */
export interface WhizbyHandle {
  startTime: number;
  endTime: number;
  stop: () => void;
}

/** Optional timing override for `playWhizby`. */
export interface PlayWhizbyOptions {
  when?: number;
}

/**
 * Synthesizes a crisp HRTF stereo Doppler whiz-by in Web Audio using filtered noise + a subtle
 * tonal swoosh with automated `frequency` and `pan` ramps. Automatically disconnects all nodes
 * once finished so zero nodes leak.
 */
export const playWhizby = (
  ctx: BaseAudioContext,
  dest: AudioNode,
  cue: DopplerCue,
  options: PlayWhizbyOptions = {},
): WhizbyHandle => {
  const startTime = Math.max(0, options.when ?? ctx.currentTime);
  const duration = clamp(cue.duration || 0.24, 0.12, 0.5);
  const midTime = startTime + duration * 0.45;
  const endTime = startTime + duration;
  const stopTime = endTime + 0.02;

  const timbre = timbreForKind(cue.kind);
  // Subtle HRTF rear-head darkening when projectile passes behind the listener's head.
  const rearScale = cue.frontness < 0 ? 1 + cue.frontness * 0.22 : 1;
  const baseNoiseHz = Math.max(200, timbre.noiseHz * rearScale);
  const baseToneHz = Math.max(110, timbre.toneHz * rearScale);

  const outGain = ctx.createGain();
  outGain.gain.value = clamp(cue.gain, 0.01, 1);
  outGain.connect(dest);

  const panner = ctx.createStereoPanner();
  panner.pan.setValueAtTime(clamp(cue.startPan, -1, 1), startTime);
  panner.pan.linearRampToValueAtTime(clamp(cue.pan, -1, 1), midTime);
  panner.pan.linearRampToValueAtTime(clamp(cue.endPan, -1, 1), endTime);
  panner.connect(outGain);

  // Layer 1: Filtered-noise air rush with Doppler bandpass frequency sweep.
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = getWhizNoiseBuffer(ctx);
  noiseSrc.loop = true;

  const noiseFilter = ctx.createBiquadFilter();
  noiseFilter.type = 'bandpass';
  noiseFilter.Q.value = timbre.q;
  noiseFilter.frequency.setValueAtTime(Math.max(80, baseNoiseHz * cue.startRate), startTime);
  noiseFilter.frequency.exponentialRampToValueAtTime(Math.max(80, baseNoiseHz), midTime);
  noiseFilter.frequency.exponentialRampToValueAtTime(Math.max(80, baseNoiseHz * cue.endRate), endTime);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.0001, startTime);
  noiseGain.gain.linearRampToValueAtTime(0.56, midTime);
  noiseGain.gain.exponentialRampToValueAtTime(0.0001, endTime);

  noiseSrc.connect(noiseFilter);
  noiseFilter.connect(noiseGain);
  noiseGain.connect(panner);

  // Layer 2: Subtle tonal swoosh reinforcing the Doppler pitch drop.
  const osc = ctx.createOscillator();
  osc.type = timbre.wave;
  osc.frequency.setValueAtTime(Math.max(60, baseToneHz * cue.startRate), startTime);
  osc.frequency.exponentialRampToValueAtTime(Math.max(60, baseToneHz), midTime);
  osc.frequency.exponentialRampToValueAtTime(Math.max(60, baseToneHz * cue.endRate), endTime);

  const toneGain = ctx.createGain();
  toneGain.gain.setValueAtTime(0.0001, startTime);
  toneGain.gain.linearRampToValueAtTime(0.22, midTime);
  toneGain.gain.exponentialRampToValueAtTime(0.0001, endTime);

  osc.connect(toneGain);
  toneGain.connect(panner);

  let cleaned = false;
  let finishedCount = 0;
  const cleanup = (): void => {
    if (cleaned) return;
    cleaned = true;
    noiseSrc.onended = null;
    osc.onended = null;
    noiseSrc.disconnect();
    noiseFilter.disconnect();
    noiseGain.disconnect();
    osc.disconnect();
    toneGain.disconnect();
    panner.disconnect();
    outGain.disconnect();
  };

  const onSourceEnded = (): void => {
    finishedCount++;
    if (finishedCount >= 2) {
      cleanup();
    }
  };
  noiseSrc.onended = onSourceEnded;
  osc.onended = onSourceEnded;

  noiseSrc.start(startTime);
  noiseSrc.stop(stopTime);
  osc.start(startTime);
  osc.stop(stopTime);

  return {
    startTime,
    endTime,
    stop: (): void => {
      if (cleaned) return;
      const now = ctx.currentTime;
      try {
        noiseSrc.stop(now);
      } catch {
        // Already stopped.
      }
      try {
        osc.stop(now);
      } catch {
        // Already stopped.
      }
      cleanup();
    },
  };
};
