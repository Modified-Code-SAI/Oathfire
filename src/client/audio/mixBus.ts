// Strict 4-Bus AAA Web Audio Mixing Architecture & Anti-Fatigue Impact Variation.
//
// Separates the game's audio into four priority-ordered buses so high-value tactical cues and
// boss/enemy telegraphs cut cleanly through dense teamfights without clipping or listener fatigue:
//   1. `uiTactical`    — crisp dry bus (zero reverb, highest priority, never ducked)
//   2. `threatBoss`    — priority boss/enemy telegraphs & Ember Surge horns (never ducked)
//   3. `worldSpatial`  — 3D spatial combat & world bus (master + shared room reverb, ducked by threats)
//   4. `musicAmbience` — dynamic stems & hazard ambience beds (ducked by threats)

/** The four canonical priority mix buses. */
export type MixBusName = 'uiTactical' | 'threatBoss' | 'worldSpatial' | 'musicAmbience';

/** Converts decibels to a linear amplitude multiplier. */
export const dbToGain = (db: number): number => {
  if (!Number.isFinite(db)) return 1;
  return 10 ** (db / 20);
};

/** Converts a linear amplitude multiplier to decibels (floored at -120 dB). */
export const gainToDb = (gain: number): number => {
  if (!Number.isFinite(gain) || gain <= 1e-6) return -120;
  return 20 * Math.log10(gain);
};

const clamp = (v: number, lo: number, hi: number): number => (!Number.isFinite(v) ? lo : v < lo ? lo : v > hi ? hi : v);

/**
 * Tuning constants for the 4-bus mixer, threat sidechain ducking, and anti-fatigue variation.
 * Threat ducking dips `worldSpatial` and `musicAmbience` by -4.5 dB (~0.5957 linear gain) with a
 * crisp 35 ms attack and smooth 350 ms release.
 */
export const MIX_BUS = {
  names: ['uiTactical', 'threatBoss', 'worldSpatial', 'musicAmbience'] as readonly MixBusName[],
  /** Sidechain duck depth in decibels when a boss telegraph or enemy ultimate fires. */
  threatDuckDb: -4.5,
  /** Linear gain equivalent of `threatDuckDb` (~0.5957). */
  threatDuckGain: dbToGain(-4.5),
  /** Fast attack time in seconds (35 ms) to clear headroom immediately for telegraphs. */
  threatDuckAttack: 0.035,
  /** Smooth release time in seconds (350 ms) to restore world and music naturally. */
  threatDuckRelease: 0.35,
  /** Default hold duration in seconds before release begins. */
  threatDuckDefaultDuration: 0.8,
  /** Default wet send gain from `worldSpatial` into the shared room reverb. */
  defaultReverbSend: 0.24,
  /** Anti-fatigue pitch multiplier bounds (`0.94..1.06`). */
  impactPitchMin: 0.94,
  impactPitchMax: 1.06,
  /** Anti-fatigue bandpass center frequency multiplier bounds (`0.92..1.08`). */
  impactFreqMultMin: 0.92,
  impactFreqMultMax: 1.08,
  /** Anti-fatigue bandpass signed frequency offset bounds in Hz (`-140..+140`). */
  impactFreqNudgeHz: 140,
  /** Anti-fatigue bandpass Q multiplier bounds (`0.86..1.16`). */
  impactQMultMin: 0.86,
  impactQMultMax: 1.16,
  /** Anti-fatigue bandpass signed Q offset bounds (`-0.35..+0.35`). */
  impactQNudge: 0.35,
  /** Harmonic chime gain curve bounds for consecutive Oath Detonation / crit hits. */
  chimeBaseGain: 0.16,
  chimeMaxGain: 0.92,
  /** Rising just-intonation intervals for consecutive crit / Oath Detonation chimes. */
  chimeIntervals: [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2] as readonly number[],
} as const;

/** Computed timing breakpoints and gain levels for a threat sidechain duck envelope. */
export interface ThreatDuckSchedule {
  startTime: number;
  attackEnd: number;
  holdEnd: number;
  releaseEnd: number;
  startGain: number;
  duckGain: number;
  endGain: number;
}

/** Optional overrides when computing a threat sidechain schedule. */
export interface ThreatDuckOptions {
  duckGain?: number;
  attack?: number;
  release?: number;
  previous?: ThreatDuckSchedule | null;
}

/**
 * Evaluates a `ThreatDuckSchedule` at an arbitrary audio-clock timestamp `time`.
 * Returns unity (`1.0`) outside the active envelope window.
 */
export const evaluateThreatDuckGain = (schedule: ThreatDuckSchedule | null, time: number): number => {
  if (!schedule || !Number.isFinite(time)) return 1;
  if (time <= schedule.startTime) return 1;
  if (time >= schedule.releaseEnd) return schedule.endGain;
  if (time < schedule.attackEnd) {
    const span = schedule.attackEnd - schedule.startTime;
    const t = span > 1e-9 ? (time - schedule.startTime) / span : 1;
    return schedule.startGain + (schedule.duckGain - schedule.startGain) * t;
  }
  if (time <= schedule.holdEnd) return schedule.duckGain;
  const relSpan = schedule.releaseEnd - schedule.holdEnd;
  const t = relSpan > 1e-9 ? (time - schedule.holdEnd) / relSpan : 1;
  return schedule.duckGain + (schedule.endGain - schedule.duckGain) * t;
};

/**
 * Pure schedule calculator for `triggerThreatDuck`. Merges cleanly with any overlapping in-flight
 * duck window so rapid back-to-back telegraphs never click back to unity or cut a longer hold short.
 */
export const computeThreatDuckSchedule = (
  now: number,
  duration: number = MIX_BUS.threatDuckDefaultDuration,
  opts: ThreatDuckOptions = {},
): ThreatDuckSchedule => {
  const startTime = Number.isFinite(now) && now > 0 ? now : 0;
  const attack = Math.max(0.001, Number.isFinite(opts.attack) ? opts.attack! : MIX_BUS.threatDuckAttack);
  const release = Math.max(0.001, Number.isFinite(opts.release) ? opts.release! : MIX_BUS.threatDuckRelease);
  const holdDuration = Math.max(attack, Number.isFinite(duration) ? duration : MIX_BUS.threatDuckDefaultDuration);
  const requestedDuckGain = clamp(opts.duckGain ?? MIX_BUS.threatDuckGain, 0.05, 1);

  const prev = opts.previous ?? null;
  const activePrev = prev && startTime < prev.releaseEnd ? prev : null;
  const startGain = activePrev ? evaluateThreatDuckGain(activePrev, startTime) : 1;
  const duckGain = activePrev ? Math.min(requestedDuckGain, activePrev.duckGain) : requestedDuckGain;
  const attackEnd = startTime + attack;
  const requestedHoldEnd = startTime + holdDuration;
  const holdEnd = activePrev ? Math.max(activePrev.holdEnd, requestedHoldEnd) : requestedHoldEnd;
  const releaseEnd = holdEnd + release;

  return {
    startTime,
    attackEnd,
    holdEnd,
    releaseEnd,
    startGain,
    duckGain,
    endGain: 1,
  };
};

/** Deterministic 32-bit mix hash yielding uniform floats in `[0, 1)`. */
const hashUnit = (seed: number, salt: number): number => {
  let h = 0x811c9dc5;
  const s = Number.isFinite(seed) ? seed : 0;
  const intPart = Math.trunc(s) | 0;
  const fracPart = Math.trunc((s - Math.trunc(s)) * 0x7fffffff) | 0;
  h = Math.imul(h ^ intPart, 0x01000193);
  h = Math.imul(h ^ fracPart, 0x01000193);
  h = Math.imul(h ^ (salt | 0), 0x01000193);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 0x100000000;
};

/** Randomized micro-variation and harmonic escalation parameters for repeated impacts. */
export interface AntiFatigueImpact {
  /** Playback rate / pitch multiplier in `[0.94, 1.06]`. */
  pitchRate: number;
  /** Bandpass center frequency multiplier in `[0.92, 1.08]`. */
  bandpassFreqMultiplier: number;
  /** Signed bandpass center frequency offset in Hz (`-140..+140`). */
  bandpassFreqNudgeHz: number;
  /** Bandpass Q factor multiplier in `[0.86, 1.16]`. */
  bandpassQMultiplier: number;
  /** Signed bandpass Q offset (`-0.35..+0.35`). */
  bandpassQNudge: number;
  /** Escalating harmonic chime gain (`0..1`) for consecutive Oath Detonation / crit chains. */
  harmonicChimeGain: number;
  /** Musical rising interval ratio for the harmonic chime layer. */
  harmonicIntervalRatio: number;
  /** Sanitized non-negative combo index used to compute escalation. */
  comboIndex: number;
}

/**
 * Computes anti-fatigue acoustic micro-variations and harmonic combo escalation for consecutive
 * impacts, Oath Detonations, and critical hits. Pure & deterministic for a given `(seed, comboIndex)`.
 */
export const antiFatigueImpact = (seed: number, comboIndex = 0): AntiFatigueImpact => {
  const combo = Number.isFinite(comboIndex) && comboIndex > 0 ? Math.floor(comboIndex) : 0;
  const uPitch = hashUnit(seed, combo * 3 + 11);
  const uFreq = hashUnit(seed, combo * 3 + 29);
  const uQ = hashUnit(seed, combo * 3 + 53);

  const pitchRate = MIX_BUS.impactPitchMin + uPitch * (MIX_BUS.impactPitchMax - MIX_BUS.impactPitchMin);
  const bandpassFreqMultiplier =
    MIX_BUS.impactFreqMultMin + uFreq * (MIX_BUS.impactFreqMultMax - MIX_BUS.impactFreqMultMin);
  const bandpassFreqNudgeHz = (uFreq * 2 - 1) * MIX_BUS.impactFreqNudgeHz;
  const bandpassQMultiplier = MIX_BUS.impactQMultMin + uQ * (MIX_BUS.impactQMultMax - MIX_BUS.impactQMultMin);
  const bandpassQNudge = (uQ * 2 - 1) * MIX_BUS.impactQNudge;

  // Smoothly escalating harmonic chime gain that climbs with consecutive hits and saturates cleanly below unity.
  const climb = 1 - Math.exp(-0.34 * combo);
  const harmonicChimeGain = clamp(
    MIX_BUS.chimeBaseGain + (MIX_BUS.chimeMaxGain - MIX_BUS.chimeBaseGain) * climb,
    0,
    1,
  );
  const intervalIdx = Math.min(combo, MIX_BUS.chimeIntervals.length - 1);
  const harmonicIntervalRatio = MIX_BUS.chimeIntervals[intervalIdx] ?? 1;

  return {
    pitchRate,
    bandpassFreqMultiplier,
    bandpassFreqNudgeHz,
    bandpassQMultiplier,
    bandpassQNudge,
    harmonicChimeGain,
    harmonicIntervalRatio,
    comboIndex: combo,
  };
};

/** Configuration options for constructing a `MixBusGraph`. */
export interface MixBusGraphOptions {
  /** Final output destination node. Defaults to `ctx.destination`. */
  destination?: AudioNode;
  /** Optional shared room reverb input node fed exclusively by `worldSpatial`. */
  reverb?: AudioNode | null;
  /** Wet send gain from `worldSpatial` into `reverb` (`0..1`, default `0.24`). */
  reverbSendGain?: number;
  /** Optional initial master gain (`0..1`, default `1`). */
  masterGain?: number;
}

/**
 * Strict 4-Bus Web Audio routing graph:
 * - `uiTactical` -> `master` (dry only, zero reverb, never ducked)
 * - `threatBoss` -> `master` (priority dry/telegraph bus, never ducked)
 * - `worldSpatial` -> `worldDuck` -> `master` (+ optional `reverbSend` -> shared `reverb`)
 * - `musicAmbience` -> `musicDuck` -> `master`
 *
 * Isolating ducking onto dedicated post-fader duck GainNodes ensures user bus faders never
 * collide with or cancel active threat sidechain automation ramps.
 */
export class MixBusGraph {
  /** Crisp dry UI & tactical confirmation bus (zero reverb, highest priority). */
  readonly uiTactical: GainNode;
  /** High-priority Boss Telegraph / Enemy Ultimate / Ember Surge bus. */
  readonly threatBoss: GainNode;
  /** 3D spatial world bus feeding master and the shared room reverb send. */
  readonly worldSpatial: GainNode;
  /** Dynamic music stems and phase-reactive hazard ambience bus. */
  readonly musicAmbience: GainNode;
  /** Master mix bus summing all four buses into the output destination. */
  readonly master: GainNode;

  private readonly worldDuck: GainNode;
  private readonly musicDuck: GainNode;
  private readonly reverbSend: GainNode;
  private readonly busGains: Record<MixBusName, number> = {
    uiTactical: 1,
    threatBoss: 1,
    worldSpatial: 1,
    musicAmbience: 1,
  };
  private reverbTarget: AudioNode | null = null;
  private reverbSendLevel: number;
  private duckSchedule: ThreatDuckSchedule | null = null;
  private disposed = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    options: MixBusGraphOptions = {},
  ) {
    const dest = options.destination ?? ctx.destination;
    this.reverbSendLevel = clamp(options.reverbSendGain ?? MIX_BUS.defaultReverbSend, 0, 1);

    this.master = ctx.createGain();
    this.master.gain.value = clamp(options.masterGain ?? 1, 0, 2);
    this.master.connect(dest);

    this.uiTactical = ctx.createGain();
    this.uiTactical.gain.value = 1;
    this.uiTactical.connect(this.master);

    this.threatBoss = ctx.createGain();
    this.threatBoss.gain.value = 1;
    this.threatBoss.connect(this.master);

    this.worldSpatial = ctx.createGain();
    this.worldSpatial.gain.value = 1;
    this.worldDuck = ctx.createGain();
    this.worldDuck.gain.value = 1;
    this.worldSpatial.connect(this.worldDuck);
    this.worldDuck.connect(this.master);

    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = this.reverbSendLevel;
    this.worldDuck.connect(this.reverbSend);

    this.musicAmbience = ctx.createGain();
    this.musicAmbience.gain.value = 1;
    this.musicDuck = ctx.createGain();
    this.musicDuck.gain.value = 1;
    this.musicAmbience.connect(this.musicDuck);
    this.musicDuck.connect(this.master);

    if (options.reverb) {
      this.setReverb(options.reverb, this.reverbSendLevel);
    }
  }

  /** Returns one of the four canonical bus input nodes by name. */
  getBus(name: MixBusName): GainNode {
    switch (name) {
      case 'uiTactical':
        return this.uiTactical;
      case 'threatBoss':
        return this.threatBoss;
      case 'worldSpatial':
        return this.worldSpatial;
      case 'musicAmbience':
        return this.musicAmbience;
    }
  }

  /** Sets master bus gain smoothly (or immediately when `when` is omitted). */
  setMasterGain(gain: number, when?: number): void {
    if (this.disposed) return;
    const clamped = clamp(gain, 0, 2);
    const t = when ?? this.ctx.currentTime;
    this.master.gain.setTargetAtTime(clamped, t, 0.02);
  }

  /** Sets a bus fader level (`0..2`) without interfering with sidechain ducking automation. */
  setBusGain(name: MixBusName, gain: number, when?: number): void {
    if (this.disposed) return;
    const clamped = clamp(gain, 0, 2);
    this.busGains[name] = clamped;
    const node = this.getBus(name);
    const t = when ?? this.ctx.currentTime;
    node.gain.setTargetAtTime(clamped, t, 0.02);
  }

  /** Returns the current logical fader gain of a bus. */
  getBusGain(name: MixBusName): number {
    return this.busGains[name];
  }

  /**
   * Connects (or replaces/clears) the shared room reverb fed exclusively by `worldSpatial`.
   * `uiTactical` is never routed into reverb.
   */
  setReverb(reverb: AudioNode | null, sendGain?: number): void {
    if (this.disposed) return;
    if (this.reverbTarget) {
      this.reverbSend.disconnect();
      this.reverbTarget = null;
    }
    if (sendGain !== undefined) {
      this.setReverbSend(sendGain);
    }
    if (reverb) {
      this.reverbTarget = reverb;
      this.reverbSend.connect(reverb);
    }
  }

  /** Adjusts the wet send level from `worldSpatial` into the shared room reverb (`0..1`). */
  setReverbSend(sendGain: number, when?: number): void {
    if (this.disposed) return;
    this.reverbSendLevel = clamp(sendGain, 0, 1);
    const t = when ?? this.ctx.currentTime;
    this.reverbSend.gain.setTargetAtTime(this.reverbSendLevel, t, 0.03);
  }

  /**
   * Sidechain-ducks `worldSpatial` and `musicAmbience` by `-4.5 dB` (~0.5957 gain) with a fast
   * 35 ms attack, holds for `duration` (default `0.8 s`), and smoothly releases over 350 ms.
   * `uiTactical` and `threatBoss` remain completely untouched at full priority.
   */
  triggerThreatDuck(
    now: number = this.ctx.currentTime,
    duration: number = MIX_BUS.threatDuckDefaultDuration,
  ): ThreatDuckSchedule {
    const schedule = computeThreatDuckSchedule(now, duration, { previous: this.duckSchedule });
    this.duckSchedule = schedule;

    if (!this.disposed) {
      for (const param of [this.worldDuck.gain, this.musicDuck.gain]) {
        param.cancelScheduledValues(schedule.startTime);
        param.setValueAtTime(schedule.startGain, schedule.startTime);
        param.linearRampToValueAtTime(schedule.duckGain, schedule.attackEnd);
        param.setValueAtTime(schedule.duckGain, schedule.holdEnd);
        param.linearRampToValueAtTime(schedule.endGain, schedule.releaseEnd);
      }
    }

    return schedule;
  }

  /** Inspects the current sidechain ducking state at `now` (defaults to `ctx.currentTime`). */
  getThreatDuckState(now = this.ctx.currentTime): {
    active: boolean;
    gain: number;
    schedule: ThreatDuckSchedule | null;
  } {
    const schedule = this.duckSchedule;
    if (!schedule || now >= schedule.releaseEnd) {
      return { active: false, gain: 1, schedule };
    }
    return {
      active: now >= schedule.startTime,
      gain: evaluateThreatDuckGain(schedule, now),
      schedule,
    };
  }

  /** Tears down all mix bus connections cleanly so zero nodes remain wired after disposal. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.reverbTarget = null;
    this.uiTactical.disconnect();
    this.threatBoss.disconnect();
    this.worldSpatial.disconnect();
    this.worldDuck.disconnect();
    this.reverbSend.disconnect();
    this.musicAmbience.disconnect();
    this.musicDuck.disconnect();
    this.master.disconnect();
  }
}
