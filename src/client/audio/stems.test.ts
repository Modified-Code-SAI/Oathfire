import { describe, expect, it } from 'vitest';
import {
  AdaptiveStems,
  HazardAmbienceController,
  STEMS,
  barIndexAt,
  nextBarBoundary,
  sanitizeHazardLevels,
  stemTargets,
} from './stems';

type ParamOp =
  | { op: 'set'; value: number; time: number }
  | { op: 'linear'; value: number; time: number }
  | { op: 'exp'; value: number; time: number }
  | { op: 'target'; value: number; time: number; tau: number }
  | { op: 'cancel'; time: number };

class MockParam {
  value = 0;
  readonly ops: ParamOp[] = [];
  setValueAtTime(value: number, time: number): this {
    this.ops.push({ op: 'set', value, time });
    return this;
  }
  linearRampToValueAtTime(value: number, time: number): this {
    this.ops.push({ op: 'linear', value, time });
    return this;
  }
  exponentialRampToValueAtTime(value: number, time: number): this {
    this.ops.push({ op: 'exp', value, time });
    return this;
  }
  setTargetAtTime(value: number, time: number, tau: number): this {
    this.ops.push({ op: 'target', value, time, tau });
    return this;
  }
  cancelScheduledValues(time: number): this {
    this.ops.push({ op: 'cancel', time });
    return this;
  }
}

class MockNode {
  readonly to = new Set<unknown>();
  readonly gain = new MockParam();
  readonly frequency = new MockParam();
  readonly Q = new MockParam();
  type = '';
  loop = false;
  buffer: unknown = null;
  onended: (() => void) | null = null;
  startedAt = -1;
  stoppedAt = Infinity;
  constructor(
    readonly kind: string,
    private readonly ctx: MockAudioContext,
  ) {}
  connect<T>(dest: T): T {
    this.to.add(dest);
    return dest;
  }
  disconnect(): void {
    this.to.clear();
  }
  start(when = 0): void {
    this.startedAt = when;
    this.ctx.sources.push(this);
  }
  stop(when = 0): void {
    this.stoppedAt = Math.min(this.stoppedAt, when);
  }
}

class MockAudioContext {
  currentTime = 0;
  readonly sampleRate = 16000;
  readonly destination = new MockNode('destination', this);
  readonly made: MockNode[] = [];
  readonly sources: MockNode[] = [];

  private make(kind: string): MockNode {
    const node = new MockNode(kind, this);
    this.made.push(node);
    return node;
  }

  createGain = (): MockNode => this.make('gain');
  createBiquadFilter = (): MockNode => this.make('filter');
  createOscillator = (): MockNode => this.make('oscillator');
  createBufferSource = (): MockNode => this.make('bufferSource');

  createBuffer(channels: number, length: number, rate: number): {
    duration: number;
    numberOfChannels: number;
    getChannelData: (c: number) => Float32Array;
  } {
    const buffers = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      duration: length / rate,
      numberOfChannels: channels,
      getChannelData: (c) => buffers[c]!,
    };
  }

  advance(seconds: number): void {
    this.currentTime += seconds;
    for (const src of this.sources.splice(0)) {
      if (src.stoppedAt <= this.currentTime) {
        src.onended?.();
      } else {
        this.sources.push(src);
      }
    }
  }
}

describe('stemTargets pure state scorer', () => {
  it('keeps only the warm base stem active during calm exploration below 0.25 combatIntensity', () => {
    const calm = stemTargets({
      combatIntensity: 0,
      emberSurge: false,
      bossPhase: 0,
      overtime: false,
      downed: false,
    });
    expect(calm.base).toBeGreaterThan(0.5);
    expect(calm.combat).toBe(0);
    expect(calm.surge).toBe(0);
    expect(calm.eclipse).toBe(0);
    expect(calm.muffleCutoffHz).toBe(20000);

    const nearThreshold = stemTargets({ combatIntensity: 0.24 });
    expect(nearThreshold.combat).toBe(0);
  });

  it('activates and scales the combat stem monotonically once combatIntensity >= 0.25', () => {
    const entry = stemTargets({ combatIntensity: 0.25 });
    const mid = stemTargets({ combatIntensity: 0.625 });
    const peak = stemTargets({ combatIntensity: 1.0 });

    expect(entry.combat).toBeGreaterThan(0.3);
    expect(mid.combat).toBeGreaterThan(entry.combat);
    expect(peak.combat).toBeCloseTo(1.0, 5);
    expect(peak.surge).toBe(0);
    expect(peak.eclipse).toBe(0);
  });

  it('activates heroic surge brass during Ember Surge, Overtime, or Boss Phase 2', () => {
    const ember = stemTargets({ combatIntensity: 0.4, emberSurge: true, bossPhase: 0, overtime: false });
    const ot = stemTargets({ combatIntensity: 0.4, emberSurge: false, bossPhase: 0, overtime: true });
    const phase2 = stemTargets({ combatIntensity: 0.4, emberSurge: false, bossPhase: 2, overtime: false });

    expect(ember.surge).toBeGreaterThanOrEqual(0.85);
    expect(ot.surge).toBeGreaterThanOrEqual(0.8);
    expect(phase2.surge).toBeGreaterThanOrEqual(0.85);
    expect(phase2.eclipse).toBe(0);
  });

  it('activates dramatic dissonant eclipse choir & sub-pulse during Boss Phase 3 Ember Eclipse', () => {
    const p3 = stemTargets({
      combatIntensity: 0.8,
      emberSurge: false,
      bossPhase: 3,
      overtime: false,
      downed: false,
    });
    expect(p3.eclipse).toBeGreaterThanOrEqual(0.9);
    expect(p3.combat).toBeGreaterThan(0.7);
    expect(p3.surge).toBeGreaterThan(0.5);
    expect(p3.base).toBeGreaterThan(0.5);
    expect(p3.muffleCutoffHz).toBe(20000);
  });

  it('drops low-pass muffle cutoff to 900 Hz when downed and restores 20000 Hz when active', () => {
    const downed = stemTargets({ combatIntensity: 0.7, bossPhase: 2, downed: true });
    const revived = stemTargets({ combatIntensity: 0.7, bossPhase: 2, downed: false });
    expect(downed.muffleCutoffHz).toBe(900);
    expect(revived.muffleCutoffHz).toBe(20000);
  });

  it('clamps invalid or out-of-range state inputs cleanly into 0..1 gains', () => {
    const weird = stemTargets({
      combatIntensity: Number.NaN,
      bossPhase: 99,
      emberSurge: true,
      overtime: true,
      downed: false,
    });
    for (const k of STEMS.names) {
      expect(weird[k]).toBeGreaterThanOrEqual(0);
      expect(weird[k]).toBeLessThanOrEqual(1);
    }
    expect(weird.eclipse).toBeGreaterThan(0.8);
  });
});

describe('120 BPM bar-quantization helpers', () => {
  it('computes 2.0 s 4/4 bar indices and next bar boundaries accurately', () => {
    expect(STEMS.bpm).toBe(120);
    expect(STEMS.barSeconds).toBe(2.0);
    expect(barIndexAt(0)).toBe(0);
    expect(barIndexAt(1.99)).toBe(0);
    expect(barIndexAt(2.0)).toBe(1);
    expect(barIndexAt(5.4)).toBe(2);

    expect(nextBarBoundary(0, 2.0, false)).toBe(2.0);
    expect(nextBarBoundary(0, 2.0, true)).toBe(0);
    expect(nextBarBoundary(0.6, 2.0, true)).toBe(2.0);
    expect(nextBarBoundary(2.0, 2.0, true)).toBe(2.0);
    expect(nextBarBoundary(2.0, 2.0, false)).toBe(4.0);
    expect(nextBarBoundary(2.05, 2.0, true)).toBe(4.0);
  });

  it('sanitizes hazard levels to 0..1', () => {
    expect(sanitizeHazardLevels({ lavaRumble: 1.5, galeWind: -0.2, tidalFlood: Number.NaN })).toEqual({
      lavaRumble: 1,
      galeWind: 0,
      tidalFlood: 0,
    });
  });
});

describe('AdaptiveStems & HazardAmbienceController', () => {
  it('quantizes mid-bar stem changes to the next 2.0 s bar boundary while applying downed muffle immediately', () => {
    const ctx = new MockAudioContext();
    const stems = new AdaptiveStems(ctx as unknown as BaseAudioContext);
    stems.start();

    // Bar 0 starts calm at t = 0.
    stems.update({ combatIntensity: 0.1 }, 0);
    expect(stems.currentBar).toBe(0);
    expect(stems.levels.combat).toBe(0);
    expect(stems.levels.surge).toBe(0);

    // Mid-bar (t = 0.6 s): combat & Ember Surge kick in -> quantized strictly to Bar 1 (t = 2.0 s).
    ctx.advance(0.6);
    const combatTargets = stems.update({ combatIntensity: 0.85, emberSurge: true }, 0.6);
    expect(stems.nextTransitionTime).toBeCloseTo(2.0, 5);
    expect(stems.levels.combat).toBe(0);
    expect(stems.levels.surge).toBe(0);

    const combatNode = stems.getStemNode('combat') as unknown as MockNode;
    const surgeNode = stems.getStemNode('surge') as unknown as MockNode;
    const lastCombatLinear = [...combatNode.gain.ops].reverse().find((o) => o.op === 'linear');
    const lastSurgeLinear = [...surgeNode.gain.ops].reverse().find((o) => o.op === 'linear');
    expect(lastCombatLinear).toEqual({
      op: 'linear',
      value: combatTargets.combat,
      time: 2.0 + STEMS.stemFadeSec,
    });
    expect(lastSurgeLinear).toEqual({
      op: 'linear',
      value: combatTargets.surge,
      time: 2.0 + STEMS.stemFadeSec,
    });

    // Mid-bar downed event (t = 0.9 s) applies 900 Hz low-pass muffle IMMEDIATELY without waiting for Bar 1.
    ctx.advance(0.3);
    stems.update({ combatIntensity: 0.85, emberSurge: true, downed: true }, 0.3);
    expect(stems.muffleCutoff).toBe(900);
    const filter = stems.muffleFilter as unknown as MockNode;
    expect(filter.frequency.ops.some((o) => o.op === 'target' && o.value === 900 && Math.abs(o.time - 0.9) < 1e-5)).toBe(true);

    // Crossing into Bar 1 (t = 2.0 s) commits combat + surge levels and schedules Bar 1 war-drums & brass swells.
    ctx.advance(1.1);
    stems.update({ combatIntensity: 0.85, emberSurge: true, downed: false }, 1.1);
    expect(stems.currentBar).toBe(1);
    expect(stems.levels.combat).toBeCloseTo(combatTargets.combat, 5);
    expect(stems.levels.surge).toBeCloseTo(combatTargets.surge, 5);
    expect(stems.muffleCutoff).toBe(20000);

    // Verify procedural bar-1 one-shot sources were scheduled right on bar 1 downbeat (t = 2.0 s).
    const bar1Sources = ctx.made.filter((n) => (n.kind === 'oscillator' || n.kind === 'bufferSource') && Math.abs(n.startedAt - 2.0) < 1e-5);
    expect(bar1Sources.length).toBeGreaterThanOrEqual(4);
  });

  it('controls reactive hazard ambience beds (lavaRumble, galeWind, tidalFlood) and master volume cleanly', () => {
    const ctx = new MockAudioContext();
    const stems = new AdaptiveStems(ctx as unknown as BaseAudioContext, undefined, { volume: 0.8 });
    stems.start();
    stems.setVolume(0.5);
    expect(stems.volume).toBeCloseTo(0.5, 5);

    ctx.advance(0.25);
    stems.update(
      {
        combatIntensity: 0.6,
        bossPhase: 3,
        hazards: { lavaRumble: 0.9, galeWind: 0.4, tidalFlood: 0.75 },
      },
      0.25,
    );

    expect(stems.hazardLevels).toEqual({ lavaRumble: 0.9, galeWind: 0.4, tidalFlood: 0.75 });
    const lavaNode = stems.hazards.getBedNode('lavaRumble') as unknown as MockNode;
    const galeNode = stems.hazards.getBedNode('galeWind') as unknown as MockNode;
    const tidalNode = stems.hazards.getBedNode('tidalFlood') as unknown as MockNode;

    expect(lavaNode.gain.ops.some((o) => o.op === 'target' && o.value > 0.35)).toBe(true);
    expect(galeNode.gain.ops.some((o) => o.op === 'target' && o.value > 0.15)).toBe(true);
    expect(tidalNode.gain.ops.some((o) => o.op === 'target' && o.value > 0.3)).toBe(true);
  });

  it('stops and disconnects all continuous and one-shot sources cleanly with zero leaks', () => {
    const ctx = new MockAudioContext();
    const stems = new AdaptiveStems(ctx as unknown as BaseAudioContext);
    const fixedNodes = new Set(ctx.made);

    stems.start();
    stems.update({ combatIntensity: 0.9, emberSurge: true, bossPhase: 3, hazards: { lavaRumble: 1 } }, 0);
    ctx.advance(0.5);
    stems.update({ combatIntensity: 0.9, emberSurge: true, bossPhase: 3 }, 0.5);

    // Every dynamic synthesis node created after construction is active before stop().
    const activeDynamic = (): MockNode[] => ctx.made.filter((n) => !fixedNodes.has(n) && n.to.size > 0);
    expect(activeDynamic().length).toBeGreaterThan(10);

    stems.stop();
    expect(stems.running).toBe(false);
    expect(stems.hazards.running).toBe(false);
    expect(activeDynamic()).toEqual([]);

    // Can cleanly restart after stop().
    stems.start();
    expect(stems.running).toBe(true);
    expect(activeDynamic().length).toBeGreaterThan(5);
    stems.stop();
  });

  it('supports standalone HazardAmbienceController lifecycle', () => {
    const ctx = new MockAudioContext();
    const hazards = new HazardAmbienceController(ctx as unknown as BaseAudioContext);
    hazards.setLevels({ galeWind: 0.65 });
    hazards.start();
    expect(hazards.running).toBe(true);
    expect(hazards.levels.galeWind).toBeCloseTo(0.65, 5);
    hazards.stop();
    expect(hazards.running).toBe(false);
  });
});
