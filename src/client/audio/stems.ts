// Bar-Quantized Multi-Stem Adaptive Music Engine & Reactive Hazard Ambience Controller.
//
// Operates strictly at 120 BPM (0.5 s beat, 2.0 s 4/4 bar) with zero external audio downloads
// (0 KB bandwidth) by synthesizing all four mixable musical stems and three arena hazard beds
// procedurally in Web Audio:
//   - `base`:    Warm mythic D-minor low drone + sustained fifth strings
//   - `combat`:  Driving low war-drums + rhythmic 8th-note pulse (`combatIntensity >= 0.25`)
//   - `surge`:   Heroic brass horn swells during Ember Surge / Overtime / Boss Phase 2
//   - `eclipse`: Dramatic dissonant choir formants + sub-pulse during Boss Phase 3 Ember Eclipse
//
// Plus reactive arena hazard ambience beds (`lavaRumble`, `galeWind`, `tidalFlood`) and immediate
// downed-state low-pass muffling (`900 Hz` downed vs `20000 Hz` open).

/** The four live-mixable adaptive musical stems. */
export type StemName = 'base' | 'combat' | 'surge' | 'eclipse';

/** The three phase/arena-reactive hazard ambience beds. */
export type HazardName = 'lavaRumble' | 'galeWind' | 'tidalFlood';

const clamp01 = (v: number): number => (!Number.isFinite(v) || v <= 0 ? 0 : v >= 1 ? 1 : v);

/** Core musical grid, threshold, and synthesis constants for the adaptive stem engine. */
export const STEMS = {
  /** Tempo in beats per minute. */
  bpm: 120,
  /** Beats per 4/4 musical bar. */
  beatsPerBar: 4,
  /** Duration of one quarter-note beat in seconds (`0.5 s`). */
  beatSeconds: 0.5,
  /** Duration of one 4/4 bar in seconds (`2.0 s`). */
  barSeconds: 2.0,
  /** Minimum combat intensity (`0..1`) required before war-drums & combat pulse enter. */
  combatThreshold: 0.25,
  /** Open low-pass cutoff frequency (Hz) when player is active. */
  openCutoffHz: 20000,
  /** Muffled low-pass cutoff frequency (Hz) when player is downed. */
  downedCutoffHz: 900,
  /** Time constant (seconds) for immediate downed/revive low-pass muffle transitions. */
  muffleEaseSec: 0.14,
  /** Smooth musical crossfade ramp duration (seconds) executed on bar boundaries. */
  stemFadeSec: 0.35,
  /** Scheduler lookahead window (seconds) ahead of the audio clock. */
  lookaheadSec: 0.12,
  /** Smooth ramp time constant (seconds) for reactive hazard ambience beds. */
  hazardEaseSec: 0.22,
  /** Canonical stem order. */
  names: ['base', 'combat', 'surge', 'eclipse'] as readonly StemName[],
  /** Canonical hazard bed order. */
  hazardNames: ['lavaRumble', 'galeWind', 'tidalFlood'] as readonly HazardName[],
} as const;

/** Input match/encounter telemetry consumed by `stemTargets` and `AdaptiveStems.update`. */
export interface StemState {
  /** Dynamic combat tension (`0..1`). */
  combatIntensity: number;
  /** True during an active Ember Surge phase/event. */
  emberSurge?: boolean;
  /** Boss encounter phase: `0` (none), `1` (Phase 1), `2` (Phase 2), `3` (Phase 3 Ember Eclipse). */
  bossPhase?: number;
  /** True during match overtime / final push. */
  overtime?: boolean;
  /** True while the local player is downed/incapacitated (triggers 900 Hz low-pass muffle). */
  downed?: boolean;
  /** Optional arena/phase hazard bed intensities (`0..1`). */
  hazards?: Partial<Record<HazardName, number>>;
}

/** Normalized target stem mix levels (`0..1`) and immediate low-pass muffle cutoff. */
export interface StemTargets {
  base: number;
  combat: number;
  surge: number;
  eclipse: number;
  muffleCutoffHz: number;
}

/** Normalized intensity levels (`0..1`) for the three reactive hazard beds. */
export type HazardLevels = Record<HazardName, number>;

/**
 * Pure state scorer mapping encounter state to normalized stem target gains (`0..1`) and
 * low-pass muffle cutoff (`900 Hz` when downed, `20000 Hz` when active).
 */
export const stemTargets = (state: StemState): StemTargets => {
  const ci = clamp01(state.combatIntensity);
  const emberSurge = Boolean(state.emberSurge);
  const overtime = Boolean(state.overtime);
  const downed = Boolean(state.downed);
  const rawPhase = Number.isFinite(state.bossPhase ?? 0) ? Math.floor(state.bossPhase ?? 0) : 0;
  const bossPhase = rawPhase < 0 ? 0 : rawPhase > 3 ? 3 : rawPhase;

  // Base warm mythic drone + sustained fifth strings anchors every phase.
  let base = 0.55 + ci * 0.25;
  if (bossPhase >= 1 || emberSurge || overtime) base = Math.max(base, 0.72);
  if (bossPhase >= 3) base = 0.65; // Leave low-mid headroom for Eclipse dissonant choir + sub-pulse.
  base = clamp01(base);

  // Driving war-drums + rhythmic pulse activate once combatIntensity reaches 0.25.
  let combat = 0;
  if (ci >= STEMS.combatThreshold) {
    const share = (ci - STEMS.combatThreshold) / (1 - STEMS.combatThreshold);
    combat = clamp01(0.35 + share * 0.65);
  }

  // Heroic brass swells activate during Ember Surge, Overtime, or Boss Phase 2+
  let surge = 0;
  if (emberSurge) surge = Math.max(surge, 0.85);
  if (overtime) surge = Math.max(surge, 0.8);
  if (bossPhase === 2) surge = Math.max(surge, 0.85);
  if (bossPhase >= 3) surge = Math.max(surge, 0.55);
  if (surge > 0) {
    surge = clamp01(surge + ci * 0.15);
  }

  // Dramatic dissonant choir + sub-pulse activate exclusively in Boss Phase 3 (Ember Eclipse).
  const eclipse = bossPhase >= 3 ? clamp01(0.85 + ci * 0.15) : 0;

  return {
    base,
    combat,
    surge,
    eclipse,
    muffleCutoffHz: downed ? STEMS.downedCutoffHz : STEMS.openCutoffHz,
  };
};

/** Sanitizes partial hazard bed intensities into clamped `0..1` levels. */
export const sanitizeHazardLevels = (input?: Partial<Record<HazardName, number>>): HazardLevels => ({
  lavaRumble: clamp01(input?.lavaRumble ?? 0),
  galeWind: clamp01(input?.galeWind ?? 0),
  tidalFlood: clamp01(input?.tidalFlood ?? 0),
});

/** Returns the zero-based 4/4 bar index for a given elapsed transport time (seconds). */
export const barIndexAt = (elapsedSec: number, barSeconds: number = STEMS.barSeconds): number => {
  if (!Number.isFinite(elapsedSec) || elapsedSec <= 0) return 0;
  const b = Math.max(0.1, barSeconds);
  return Math.floor((elapsedSec + 1e-6) / b);
};

/**
 * Returns the next bar boundary time (in seconds relative to transport origin) strictly after
 * `elapsedSec`, or `elapsedSec` itself when `allowExact` is true and already on a bar downbeat.
 */
export const nextBarBoundary = (
  elapsedSec: number,
  barSeconds: number = STEMS.barSeconds,
  allowExact = false,
): number => {
  const b = Math.max(0.1, barSeconds);
  if (!Number.isFinite(elapsedSec) || elapsedSec <= 0) return allowExact ? 0 : b;
  const bars = elapsedSec / b;
  const nearest = Math.round(bars);
  if (allowExact && Math.abs(bars - nearest) < 1e-5) {
    return nearest * b;
  }
  return (Math.floor(bars + 1e-6) + 1) * b;
};

/** Generates a deterministic 2-second looping pink-tilted noise buffer (zero external assets). */
const buildProceduralNoiseBuffer = (ctx: BaseAudioContext): AudioBuffer => {
  const sampleRate = Math.max(8000, ctx.sampleRate || 44100);
  const length = Math.floor(sampleRate * 2);
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  // Seeded xorshift32 + Paul Kellet 3-pole pink filter for warm organic noise texture.
  let state = 0x5eed1234;
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < length; i++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    const white = ((state >>> 0) / 0x80000000) - 1;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.1848) * 0.22));
  }
  return buffer;
};

/**
 * Reactive hazard ambience bed controller synthesizing continuous zero-asset environmental layers:
 * - `lavaRumble`: deep magma low-pass rumble + slow thermal LFO + 48 Hz sub drone
 * - `galeWind`:   howling sweeping bandpass wind gusts
 * - `tidalFlood`: surging low-mid dark tidewater waves
 */
export class HazardAmbienceController {
  readonly output: GainNode;

  private readonly bedGains: Record<HazardName, GainNode>;
  private readonly levelsState: HazardLevels = { lavaRumble: 0, galeWind: 0, tidalFlood: 0 };
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly ownedNodes: AudioNode[] = [];
  private runningState = false;
  private noiseBuffer: AudioBuffer | null = null;

  constructor(
    private readonly ctx: BaseAudioContext,
    destination?: AudioNode,
  ) {
    this.output = ctx.createGain();
    this.output.gain.value = 1;
    this.output.connect(destination ?? ctx.destination);

    this.bedGains = {
      lavaRumble: ctx.createGain(),
      galeWind: ctx.createGain(),
      tidalFlood: ctx.createGain(),
    };
    for (const name of STEMS.hazardNames) {
      this.bedGains[name].gain.value = 0;
      this.bedGains[name].connect(this.output);
    }
  }

  /** Starts the three procedural hazard loops (idempotent). */
  start(when = this.ctx.currentTime): void {
    if (this.runningState) return;
    this.runningState = true;
    const t = Math.max(0, when);
    const buffer = (this.noiseBuffer ??= buildProceduralNoiseBuffer(this.ctx));

    // 1. Lava Rumble: low-pass filtered noise (135 Hz) + slow magma churn LFO + 48 Hz sub sine.
    const lavaSrc = this.ctx.createBufferSource();
    lavaSrc.buffer = buffer;
    lavaSrc.loop = true;
    const lavaFilter = this.ctx.createBiquadFilter();
    lavaFilter.type = 'lowpass';
    lavaFilter.frequency.value = 135;
    lavaFilter.Q.value = 1.4;
    const lavaLfo = this.ctx.createOscillator();
    lavaLfo.type = 'sine';
    lavaLfo.frequency.value = 0.28;
    const lavaLfoGain = this.ctx.createGain();
    lavaLfoGain.gain.value = 45;
    lavaLfo.connect(lavaLfoGain);
    lavaLfoGain.connect(lavaFilter.frequency as unknown as AudioNode);

    const lavaSub = this.ctx.createOscillator();
    lavaSub.type = 'sine';
    lavaSub.frequency.value = 48;
    const lavaSubGain = this.ctx.createGain();
    lavaSubGain.gain.value = 0.28;
    lavaSub.connect(lavaSubGain);
    lavaSubGain.connect(this.bedGains.lavaRumble);

    lavaSrc.connect(lavaFilter);
    lavaFilter.connect(this.bedGains.lavaRumble);

    // 2. Gale Wind: resonant bandpass noise (640 Hz) swept by a howling wind LFO.
    const galeSrc = this.ctx.createBufferSource();
    galeSrc.buffer = buffer;
    galeSrc.loop = true;
    const galeFilter = this.ctx.createBiquadFilter();
    galeFilter.type = 'bandpass';
    galeFilter.frequency.value = 640;
    galeFilter.Q.value = 2.6;
    const galeLfo = this.ctx.createOscillator();
    galeLfo.type = 'sine';
    galeLfo.frequency.value = 0.19;
    const galeLfoGain = this.ctx.createGain();
    galeLfoGain.gain.value = 220;
    galeLfo.connect(galeLfoGain);
    galeLfoGain.connect(galeFilter.frequency as unknown as AudioNode);
    galeSrc.connect(galeFilter);
    galeFilter.connect(this.bedGains.galeWind);

    // 3. Tidal Flood: surging low-mid bandpass water noise with rhythmic wave-swell LFO.
    const tidalSrc = this.ctx.createBufferSource();
    tidalSrc.buffer = buffer;
    tidalSrc.loop = true;
    const tidalFilter = this.ctx.createBiquadFilter();
    tidalFilter.type = 'bandpass';
    tidalFilter.frequency.value = 290;
    tidalFilter.Q.value = 0.95;
    const tidalSwell = this.ctx.createGain();
    tidalSwell.gain.value = 0.72;
    const tidalLfo = this.ctx.createOscillator();
    tidalLfo.type = 'sine';
    tidalLfo.frequency.value = 0.24;
    const tidalLfoGain = this.ctx.createGain();
    tidalLfoGain.gain.value = 0.26;
    tidalLfo.connect(tidalLfoGain);
    tidalLfoGain.connect(tidalSwell.gain as unknown as AudioNode);
    tidalSrc.connect(tidalFilter);
    tidalFilter.connect(tidalSwell);
    tidalSwell.connect(this.bedGains.tidalFlood);

    const newSources: AudioScheduledSourceNode[] = [
      lavaSrc,
      lavaLfo,
      lavaSub,
      galeSrc,
      galeLfo,
      tidalSrc,
      tidalLfo,
    ];
    for (const src of newSources) {
      src.start(t);
      this.sources.push(src);
    }

    this.ownedNodes.push(
      lavaFilter,
      lavaLfoGain,
      lavaSubGain,
      galeFilter,
      galeLfoGain,
      tidalFilter,
      tidalSwell,
      tidalLfoGain,
    );

    // Apply any levels set prior to `start()`.
    this.setLevels(this.levelsState, t);
  }

  /** Smoothly sets target hazard bed levels (`0..1`). */
  setLevels(hazards: Partial<Record<HazardName, number>>, when = this.ctx.currentTime): HazardLevels {
    const t = Math.max(0, when);
    for (const name of STEMS.hazardNames) {
      if (hazards[name] !== undefined) {
        const clamped = clamp01(hazards[name]!);
        this.levelsState[name] = clamped;
        const scaled = clamped * 0.42;
        this.bedGains[name].gain.setTargetAtTime(scaled, t, STEMS.hazardEaseSec);
      }
    }
    return { ...this.levelsState };
  }

  /** Stops all running hazard sources and disconnects internal processing nodes. */
  stop(): void {
    if (!this.runningState) return;
    this.runningState = false;
    const t = this.ctx.currentTime;
    for (const src of this.sources.splice(0)) {
      try {
        src.stop(t);
      } catch {
        // Source may already be stopped.
      }
      src.disconnect();
    }
    for (const node of this.ownedNodes.splice(0)) {
      node.disconnect();
    }
    for (const name of STEMS.hazardNames) {
      this.bedGains[name].gain.cancelScheduledValues(t);
      this.bedGains[name].gain.setValueAtTime(0, t);
    }
  }

  /** Returns the current logical hazard intensities (`0..1`). */
  get levels(): Readonly<HazardLevels> {
    return { ...this.levelsState };
  }

  /** Returns the GainNode for a specific hazard bed (useful for telemetry & testing). */
  getBedNode(name: HazardName): GainNode {
    return this.bedGains[name];
  }

  get running(): boolean {
    return this.runningState;
  }
}

/** Optional configuration for `AdaptiveStems`. */
export interface AdaptiveStemsOptions {
  /** Initial master volume (`0..1`, default `0.7`). */
  volume?: number;
}

// Musical frequencies (D minor / D Dorian dark mythic fantasy palette).
const FREQ = {
  D1: 36.71,
  D2: 73.42,
  A2: 110.0,
  D3: 146.83,
  Eb3: 155.56,
  F3: 174.61,
  G3: 196.0,
  Ab3: 207.65,
  A3: 220.0,
  Bb3: 233.08,
  C4: 261.63,
  D4: 293.66,
} as const;

/** 4-bar brass swell chord cycle for the `surge` stem. */
const SURGE_CHORDS: readonly (readonly [number, number, number])[] = [
  [FREQ.D3, FREQ.A3, FREQ.D4],
  [FREQ.F3, FREQ.A3, FREQ.C4],
  [FREQ.G3, FREQ.Bb3, FREQ.D4],
  [FREQ.A2 * 2, FREQ.C4, FREQ.D4],
];

/**
 * Bar-quantized 120 BPM (2.0 s/bar) Web Audio procedural multi-stem music engine with
 * zero external audio assets and integrated reactive hazard ambience beds.
 */
export class AdaptiveStems {
  readonly masterGain: GainNode;
  readonly muffleFilter: BiquadFilterNode;
  readonly hazards: HazardAmbienceController;

  private readonly musicSum: GainNode;
  private readonly stemGains: Record<StemName, GainNode>;
  private readonly continuousSources: AudioScheduledSourceNode[] = [];
  private readonly continuousNodes: AudioNode[] = [];
  private readonly oneshotSources = new Set<AudioScheduledSourceNode>();
  private readonly oneshotNodes = new Set<AudioNode>();

  private runningState = false;
  private volumeLevel: number;
  private originTime = 0;
  private lastCtxTime = 0;
  private elapsedSec = 0;
  private currentBarIndex = 0;
  private lastScheduledBar = -1;
  private noiseBuffer: AudioBuffer | null = null;

  private committedLevels: Record<StemName, number> = { base: 0, combat: 0, surge: 0, eclipse: 0 };
  private pendingTargets: Record<StemName, number> = { base: 0.55, combat: 0, surge: 0, eclipse: 0 };
  private pendingApplyTime = 0;
  private lastTargets: StemTargets = {
    base: 0.55,
    combat: 0,
    surge: 0,
    eclipse: 0,
    muffleCutoffHz: STEMS.openCutoffHz,
  };
  private currentCutoffHz: number = STEMS.openCutoffHz;
  private barZeroCommitted = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    destination?: AudioNode,
    options: AdaptiveStemsOptions = {},
  ) {
    this.volumeLevel = clamp01(options.volume ?? 0.7);

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.volumeLevel;
    this.masterGain.connect(destination ?? ctx.destination);

    this.muffleFilter = ctx.createBiquadFilter();
    this.muffleFilter.type = 'lowpass';
    this.muffleFilter.frequency.value = STEMS.openCutoffHz;
    this.muffleFilter.Q.value = 0.75;
    this.muffleFilter.connect(this.masterGain);

    this.musicSum = ctx.createGain();
    this.musicSum.gain.value = 1;
    this.musicSum.connect(this.muffleFilter);

    this.stemGains = {
      base: ctx.createGain(),
      combat: ctx.createGain(),
      surge: ctx.createGain(),
      eclipse: ctx.createGain(),
    };
    for (const name of STEMS.names) {
      this.stemGains[name].gain.value = 0;
      this.stemGains[name].connect(this.musicSum);
    }

    // Route reactive hazard beds through `muffleFilter` so downed state muffles hazards with music.
    this.hazards = new HazardAmbienceController(ctx, this.muffleFilter);
  }

  /**
   * Starts the adaptive stem transport and continuous zero-asset synthesis beds (idempotent).
   */
  start(when = this.ctx.currentTime): void {
    if (this.runningState) return;
    this.runningState = true;

    const t = Math.max(0, Number.isFinite(when) ? when : 0);
    this.originTime = t;
    this.lastCtxTime = this.ctx.currentTime;
    this.elapsedSec = 0;
    this.currentBarIndex = 0;
    this.lastScheduledBar = -1;
    this.barZeroCommitted = false;
    this.noiseBuffer ??= buildProceduralNoiseBuffer(this.ctx);

    this.buildBaseDrone(t);
    this.buildEclipseChoir(t);
    this.hazards.start(t);

    this.masterGain.gain.setTargetAtTime(this.volumeLevel, t, 0.03);
    this.muffleFilter.frequency.setValueAtTime(this.currentCutoffHz, t);
  }

  /**
   * Advances the bar-quantized music transport by `dt` seconds, schedules upcoming bar phrases,
   * queues stem mix changes cleanly onto the next 2.0 s bar boundary, updates downed muffling
   * immediately, and updates reactive hazard beds if present in `state.hazards`.
   */
  update(state: StemState, dt: number): StemTargets {
    const targets = stemTargets(state);
    this.lastTargets = targets;

    // Immediate downed / revive low-pass muffle response (never delayed by bar quantization).
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const ctxNow = this.ctx.currentTime;
    let now = ctxNow;
    if (this.runningState) {
      if (ctxNow > this.lastCtxTime + 1e-6) {
        this.elapsedSec = Math.max(this.elapsedSec, ctxNow - this.originTime);
        this.lastCtxTime = ctxNow;
      } else {
        this.elapsedSec += safeDt;
      }
      now = Math.max(ctxNow, this.originTime + this.elapsedSec);
    }

    if (targets.muffleCutoffHz !== this.currentCutoffHz) {
      this.currentCutoffHz = targets.muffleCutoffHz;
      if (this.runningState) {
        this.muffleFilter.frequency.setTargetAtTime(this.currentCutoffHz, now, STEMS.muffleEaseSec);
      } else {
        this.muffleFilter.frequency.value = this.currentCutoffHz;
      }
    }

    if (state.hazards) {
      this.hazards.setLevels(state.hazards, now);
    }

    if (!this.runningState) {
      return targets;
    }

    // Commit any previously queued bar transition whose bar boundary has now been reached.
    if (this.barZeroCommitted && now >= this.pendingApplyTime - 1e-5) {
      for (const name of STEMS.names) {
        this.committedLevels[name] = this.pendingTargets[name];
      }
    }

    this.currentBarIndex = barIndexAt(this.elapsedSec, STEMS.barSeconds);

    // On initial Bar 0 entry, apply starting stem levels right on Bar 0 downbeat.
    if (!this.barZeroCommitted) {
      this.barZeroCommitted = true;
      this.pendingApplyTime = this.originTime;
      for (const name of STEMS.names) {
        this.pendingTargets[name] = targets[name];
        this.committedLevels[name] = targets[name];
        const param = this.stemGains[name].gain;
        param.cancelScheduledValues(this.originTime);
        param.setValueAtTime(0, this.originTime);
        param.linearRampToValueAtTime(targets[name], this.originTime + STEMS.stemFadeSec);
      }
    } else {
      // Mid-bar target changes quantize strictly to the next 2.0 s bar boundary!
      const changed = STEMS.names.some((name) => Math.abs(targets[name] - this.pendingTargets[name]) > 1e-4);
      if (changed) {
        const nextBarOffset = nextBarBoundary(this.elapsedSec, STEMS.barSeconds, true);
        const applyAt = this.originTime + nextBarOffset;
        this.pendingApplyTime = applyAt;
        for (const name of STEMS.names) {
          const fromVal = this.committedLevels[name];
          const toVal = targets[name];
          this.pendingTargets[name] = toVal;
          const param = this.stemGains[name].gain;
          param.cancelScheduledValues(applyAt);
          param.setValueAtTime(fromVal, applyAt);
          param.linearRampToValueAtTime(toVal, applyAt + STEMS.stemFadeSec);
        }
        if (Math.abs(applyAt - now) < 1e-5) {
          for (const name of STEMS.names) {
            this.committedLevels[name] = targets[name];
          }
        }
      }
    }

    // Schedule procedural per-bar phrases ahead within lookahead window.
    const scheduleHorizonBar = barIndexAt(this.elapsedSec + STEMS.lookaheadSec, STEMS.barSeconds);
    while (this.lastScheduledBar < scheduleHorizonBar) {
      this.lastScheduledBar++;
      const barStart = this.originTime + this.lastScheduledBar * STEMS.barSeconds;
      const barLevels = barStart >= this.pendingApplyTime - 1e-5 ? this.pendingTargets : this.committedLevels;
      this.scheduleBarPhrases(this.lastScheduledBar, barStart, barLevels);
    }

    return targets;
  }

  /** Smoothly adjusts the master volume (`0..1`). */
  setVolume(v: number): void {
    this.volumeLevel = clamp01(v);
    const t = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.volumeLevel, t, 0.03);
  }

  /** Convenience passthrough to update the reactive arena hazard ambience beds. */
  setHazards(hazards: Partial<Record<HazardName, number>>): HazardLevels {
    return this.hazards.setLevels(hazards, this.ctx.currentTime);
  }

  /** Stops all continuous and scheduled stems, hazard beds, and resets transport cleanly. */
  stop(): void {
    if (!this.runningState) return;
    this.runningState = false;
    const t = this.ctx.currentTime;

    for (const src of this.continuousSources.splice(0)) {
      try {
        src.stop(t);
      } catch {
        // Already stopped.
      }
      src.disconnect();
    }
    for (const node of this.continuousNodes.splice(0)) {
      node.disconnect();
    }
    for (const src of this.oneshotSources) {
      src.onended = null;
      try {
        src.stop(t);
      } catch {
        // Already ended.
      }
      src.disconnect();
    }
    this.oneshotSources.clear();
    for (const node of this.oneshotNodes) {
      node.disconnect();
    }
    this.oneshotNodes.clear();

    for (const name of STEMS.names) {
      const param = this.stemGains[name].gain;
      param.cancelScheduledValues(t);
      param.setValueAtTime(0, t);
      this.committedLevels[name] = 0;
    }

    this.hazards.stop();
    this.barZeroCommitted = false;
    this.lastScheduledBar = -1;
  }

  /** Returns a specific stem GainNode (for routing checks & unit tests). */
  getStemNode(name: StemName): GainNode {
    return this.stemGains[name];
  }

  get running(): boolean {
    return this.runningState;
  }

  get volume(): number {
    return this.volumeLevel;
  }

  /** Current elapsed transport time in seconds since `start()`. */
  get barTime(): number {
    return this.elapsedSec;
  }

  /** Current zero-based 4/4 bar index. */
  get currentBar(): number {
    return this.currentBarIndex;
  }

  /** Latest computed pure stem targets. */
  get targets(): Readonly<StemTargets> {
    return { ...this.lastTargets };
  }

  /** Currently committed stem levels on the active bar. */
  get levels(): Readonly<Record<StemName, number>> {
    return { ...this.committedLevels };
  }

  /** Next scheduled audio-clock timestamp at which pending stem targets apply. */
  get nextTransitionTime(): number {
    return this.pendingApplyTime;
  }

  /** Current active low-pass muffle cutoff frequency in Hz. */
  get muffleCutoff(): number {
    return this.currentCutoffHz;
  }

  /** Current hazard ambience bed levels (`0..1`). */
  get hazardLevels(): Readonly<HazardLevels> {
    return this.hazards.levels;
  }

  private buildBaseDrone(startAt: number): void {
    // Warm mythic D2 low drone + A2 sustained fifth + D3 soft string harmonic.
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 520;
    filter.Q.value = 0.8;
    filter.connect(this.stemGains.base);

    const breathe = this.ctx.createOscillator();
    breathe.type = 'sine';
    breathe.frequency.value = 0.16;
    const breatheDepth = this.ctx.createGain();
    breatheDepth.gain.value = 110;
    breathe.connect(breatheDepth);
    breatheDepth.connect(filter.frequency as unknown as AudioNode);

    const voices: readonly [OscillatorType, number, number][] = [
      ['sawtooth', FREQ.D2, 0.22],
      ['triangle', FREQ.A2, 0.16],
      ['triangle', FREQ.D3, 0.1],
    ];

    for (const [wave, hz, level] of voices) {
      const osc = this.ctx.createOscillator();
      osc.type = wave;
      osc.frequency.value = hz;
      const g = this.ctx.createGain();
      g.gain.value = level;
      osc.connect(g);
      g.connect(filter);
      osc.start(startAt);
      this.continuousSources.push(osc);
      this.continuousNodes.push(g);
    }

    breathe.start(startAt);
    this.continuousSources.push(breathe);
    this.continuousNodes.push(filter, breatheDepth);
  }

  private buildEclipseChoir(startAt: number): void {
    // Dramatic dissonant choir cluster (D3 + Eb3 minor-second tension + Ab3 tritone)
    // sculpted through dual dark vocal formant bandpass filters.
    const formantA = this.ctx.createBiquadFilter();
    formantA.type = 'bandpass';
    formantA.frequency.value = 560;
    formantA.Q.value = 3.2;

    const formantB = this.ctx.createBiquadFilter();
    formantB.type = 'bandpass';
    formantB.frequency.value = 1120;
    formantB.Q.value = 3.6;

    const choirBus = this.ctx.createGain();
    choirBus.gain.value = 0.34;
    choirBus.connect(formantA);
    choirBus.connect(formantB);
    formantA.connect(this.stemGains.eclipse);
    formantB.connect(this.stemGains.eclipse);

    const vibrato = this.ctx.createOscillator();
    vibrato.type = 'sine';
    vibrato.frequency.value = 4.5;
    const vibratoDepth = this.ctx.createGain();
    vibratoDepth.gain.value = 1.8;
    vibrato.connect(vibratoDepth);

    for (const hz of [FREQ.D3, FREQ.Eb3, FREQ.Ab3]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = hz;
      vibratoDepth.connect(osc.frequency as unknown as AudioNode);
      osc.connect(choirBus);
      osc.start(startAt);
      this.continuousSources.push(osc);
    }

    vibrato.start(startAt);
    this.continuousSources.push(vibrato);
    this.continuousNodes.push(formantA, formantB, choirBus, vibratoDepth);
  }

  private scheduleBarPhrases(barIndex: number, barStart: number, barLevels: Record<StemName, number>): void {
    if (barLevels.combat > 0.001) {
      this.scheduleCombatBar(barStart);
    }
    if (barLevels.surge > 0.001) {
      this.scheduleSurgeBar(barIndex, barStart);
    }
    if (barLevels.eclipse > 0.001) {
      this.scheduleEclipseSubPulse(barStart);
    }
  }

  private scheduleCombatBar(barStart: number): void {
    // 4/4 war-drum pattern at 120 BPM (beat = 0.5 s): accented hits on beats 1, 2.5, 3, 4.
    const hits: readonly [number, number][] = [
      [0.0, 0.48],
      [0.75, 0.3],
      [1.0, 0.42],
      [1.5, 0.36],
    ];
    for (const [offset, amp] of hits) {
      const hitAt = barStart + offset;
      const endAt = hitAt + 0.24;

      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(112, hitAt);
      osc.frequency.exponentialRampToValueAtTime(44, hitAt + 0.14);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, hitAt);
      env.gain.linearRampToValueAtTime(amp, hitAt + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, endAt);

      osc.connect(env);
      env.connect(this.stemGains.combat);
      this.trackOneshot(osc, [env]);
      osc.start(hitAt);
      osc.stop(endAt + 0.02);

      // Crisp drum-skin noise transient on downbeats (beats 1 and 3).
      if (this.noiseBuffer && (offset === 0 || offset === 1.0)) {
        const slap = this.ctx.createBufferSource();
        slap.buffer = this.noiseBuffer;
        const slapFilter = this.ctx.createBiquadFilter();
        slapFilter.type = 'bandpass';
        slapFilter.frequency.value = 880;
        slapFilter.Q.value = 1.6;
        const slapEnv = this.ctx.createGain();
        slapEnv.gain.setValueAtTime(0.0001, hitAt);
        slapEnv.gain.linearRampToValueAtTime(amp * 0.28, hitAt + 0.006);
        slapEnv.gain.exponentialRampToValueAtTime(0.0001, hitAt + 0.07);
        slap.connect(slapFilter);
        slapFilter.connect(slapEnv);
        slapEnv.connect(this.stemGains.combat);
        this.trackOneshot(slap, [slapFilter, slapEnv]);
        slap.start(hitAt);
        slap.stop(hitAt + 0.08);
      }
    }

    // Driving 8th-note rhythmic low pulse (8 pulses per 2.0 s bar).
    for (let step = 0; step < 8; step++) {
      const pulseAt = barStart + step * 0.25;
      const endAt = pulseAt + 0.16;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = step % 2 === 0 ? FREQ.D2 : FREQ.A2;

      const env = this.ctx.createGain();
      const peak = step % 4 === 0 ? 0.22 : 0.13;
      env.gain.setValueAtTime(0.0001, pulseAt);
      env.gain.linearRampToValueAtTime(peak, pulseAt + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0001, endAt);

      osc.connect(env);
      env.connect(this.stemGains.combat);
      this.trackOneshot(osc, [env]);
      osc.start(pulseAt);
      osc.stop(endAt + 0.02);
    }
  }

  private scheduleSurgeBar(barIndex: number, barStart: number): void {
    const chord = SURGE_CHORDS[barIndex % SURGE_CHORDS.length] ?? SURGE_CHORDS[0]!;
    const barEnd = barStart + STEMS.barSeconds;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(340, barStart);
    filter.frequency.exponentialRampToValueAtTime(2100, barStart + 1.1);
    filter.frequency.exponentialRampToValueAtTime(620, barEnd);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, barStart);
    env.gain.linearRampToValueAtTime(0.24, barStart + 0.9);
    env.gain.linearRampToValueAtTime(0.04, barEnd);

    filter.connect(env);
    env.connect(this.stemGains.surge);
    this.oneshotNodes.add(filter);
    this.oneshotNodes.add(env);

    let remaining = chord.length;
    for (const hz of chord) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = hz;
      osc.connect(filter);
      this.oneshotSources.add(osc);
      osc.onended = () => {
        this.oneshotSources.delete(osc);
        osc.disconnect();
        remaining--;
        if (remaining <= 0) {
          this.oneshotNodes.delete(filter);
          this.oneshotNodes.delete(env);
          filter.disconnect();
          env.disconnect();
        }
      };
      osc.start(barStart);
      osc.stop(barEnd + 0.02);
    }
  }

  private scheduleEclipseSubPulse(barStart: number): void {
    // Ominous half-note sub-bass heartbeat (D1 = 36.71 Hz) on beats 1 and 3.
    for (const offset of [0, 1.0]) {
      const pulseAt = barStart + offset;
      const endAt = pulseAt + 0.78;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(FREQ.D1 * 1.12, pulseAt);
      osc.frequency.exponentialRampToValueAtTime(FREQ.D1, pulseAt + 0.25);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, pulseAt);
      env.gain.linearRampToValueAtTime(0.36, pulseAt + 0.08);
      env.gain.exponentialRampToValueAtTime(0.0001, endAt);

      osc.connect(env);
      env.connect(this.stemGains.eclipse);
      this.trackOneshot(osc, [env]);
      osc.start(pulseAt);
      osc.stop(endAt + 0.02);
    }
  }

  private trackOneshot(src: AudioScheduledSourceNode, cleanupNodes: AudioNode[]): void {
    this.oneshotSources.add(src);
    for (const node of cleanupNodes) {
      this.oneshotNodes.add(node);
    }
    src.onended = () => {
      this.oneshotSources.delete(src);
      src.disconnect();
      for (const node of cleanupNodes) {
        this.oneshotNodes.delete(node);
        node.disconnect();
      }
    };
  }
}
