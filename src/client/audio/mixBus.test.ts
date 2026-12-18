import { describe, expect, it } from 'vitest';
import {
  MIX_BUS,
  MixBusGraph,
  antiFatigueImpact,
  computeThreatDuckSchedule,
  dbToGain,
  evaluateThreatDuckGain,
  gainToDb,
} from './mixBus';

type ParamOp =
  | { op: 'set'; value: number; time: number }
  | { op: 'linear'; value: number; time: number }
  | { op: 'exp'; value: number; time: number }
  | { op: 'target'; value: number; time: number; tau: number }
  | { op: 'cancel'; time: number };

class MockParam {
  value = 1;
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
  readonly to = new Set<MockNode>();
  readonly gain = new MockParam();
  constructor(readonly kind: string) {}
  connect<T>(dest: T): T {
    this.to.add(dest as unknown as MockNode);
    return dest;
  }
  disconnect(): void {
    this.to.clear();
  }
}

class MockAudioContext {
  currentTime = 0;
  readonly sampleRate = 48000;
  readonly destination = new MockNode('destination');
  readonly made: MockNode[] = [];
  createGain(): MockNode {
    const node = new MockNode('gain');
    this.made.push(node);
    return node;
  }
}

/** BFS reachability helper over mock Web Audio graph edges. */
const canReach = (from: MockNode, target: MockNode): boolean => {
  const seen = new Set<MockNode>();
  const queue: MockNode[] = [from];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === target) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const next of cur.to) queue.push(next);
  }
  return false;
};

describe('dB / gain conversions & threat duck pure math', () => {
  it('converts -4.5 dB to ~0.5957 linear gain and round-trips cleanly', () => {
    expect(dbToGain(0)).toBeCloseTo(1, 6);
    expect(dbToGain(-4.5)).toBeCloseTo(0.595662, 5);
    expect(MIX_BUS.threatDuckGain).toBeCloseTo(0.595662, 5);
    expect(gainToDb(MIX_BUS.threatDuckGain)).toBeCloseTo(-4.5, 5);
    expect(dbToGain(Number.NaN)).toBe(1);
    expect(gainToDb(0)).toBe(-120);
  });

  it('computes 35 ms attack, 0.8 s default hold, and 350 ms release envelope', () => {
    const sched = computeThreatDuckSchedule(2.0);
    expect(sched.startTime).toBe(2.0);
    expect(sched.attackEnd).toBeCloseTo(2.035, 6);
    expect(sched.holdEnd).toBeCloseTo(2.8, 6);
    expect(sched.releaseEnd).toBeCloseTo(3.15, 6);
    expect(sched.duckGain).toBeCloseTo(MIX_BUS.threatDuckGain, 6);

    expect(evaluateThreatDuckGain(sched, 1.5)).toBe(1);
    expect(evaluateThreatDuckGain(sched, 2.0175)).toBeCloseTo((1 + MIX_BUS.threatDuckGain) / 2, 5);
    expect(evaluateThreatDuckGain(sched, 2.4)).toBeCloseTo(MIX_BUS.threatDuckGain, 6);
    expect(evaluateThreatDuckGain(sched, 2.975)).toBeCloseTo((1 + MIX_BUS.threatDuckGain) / 2, 5);
    expect(evaluateThreatDuckGain(sched, 3.2)).toBe(1);
  });

  it('merges overlapping threat ducks without clicking to unity or cutting longer holds short', () => {
    const first = computeThreatDuckSchedule(1.0, 1.4);
    expect(first.holdEnd).toBeCloseTo(2.4, 6);

    // Shorter second trigger mid-hold keeps the longer holdEnd and starts from duckGain (no jump to 1.0).
    const second = computeThreatDuckSchedule(1.5, 0.4, { previous: first });
    expect(second.startGain).toBeCloseTo(MIX_BUS.threatDuckGain, 6);
    expect(second.holdEnd).toBeCloseTo(2.4, 6);
    expect(second.releaseEnd).toBeCloseTo(2.75, 6);

    // Trigger during release ramps smoothly from the mid-release gain instead of jumping.
    const midRelease = computeThreatDuckSchedule(2.575, 0.8, { previous: second });
    expect(midRelease.startGain).toBeGreaterThan(MIX_BUS.threatDuckGain);
    expect(midRelease.startGain).toBeLessThan(1);
    expect(midRelease.holdEnd).toBeCloseTo(3.375, 6);
  });
});

describe('antiFatigueImpact', () => {
  it('produces deterministic variations bounded within 0.94..1.06 pitch and bandpass ranges', () => {
    const a = antiFatigueImpact(42, 2);
    const b = antiFatigueImpact(42, 2);
    expect(a).toEqual(b);

    let minPitch = Infinity;
    let maxPitch = -Infinity;
    const uniquePitches = new Set<number>();

    for (let i = 0; i < 200; i++) {
      const sample = antiFatigueImpact(i * 1.37 - 50, i % 6);
      expect(sample.pitchRate).toBeGreaterThanOrEqual(0.94);
      expect(sample.pitchRate).toBeLessThanOrEqual(1.06);
      expect(sample.bandpassFreqMultiplier).toBeGreaterThanOrEqual(0.92);
      expect(sample.bandpassFreqMultiplier).toBeLessThanOrEqual(1.08);
      expect(sample.bandpassFreqNudgeHz).toBeGreaterThanOrEqual(-140);
      expect(sample.bandpassFreqNudgeHz).toBeLessThanOrEqual(140);
      expect(sample.bandpassQMultiplier).toBeGreaterThanOrEqual(0.86);
      expect(sample.bandpassQMultiplier).toBeLessThanOrEqual(1.16);
      expect(sample.bandpassQNudge).toBeGreaterThanOrEqual(-0.35);
      expect(sample.bandpassQNudge).toBeLessThanOrEqual(0.35);
      expect(sample.harmonicChimeGain).toBeGreaterThanOrEqual(0);
      expect(sample.harmonicChimeGain).toBeLessThanOrEqual(1);
      minPitch = Math.min(minPitch, sample.pitchRate);
      maxPitch = Math.max(maxPitch, sample.pitchRate);
      uniquePitches.add(Number(sample.pitchRate.toFixed(5)));
    }

    // Spread spans almost the entire 0.94..1.06 anti-fatigue range.
    expect(minPitch).toBeLessThan(0.955);
    expect(maxPitch).toBeGreaterThan(1.045);
    expect(uniquePitches.size).toBeGreaterThan(180);
  });

  it('escalates harmonic chime gain and musical interval across consecutive Oath Detonation combos', () => {
    const gains: number[] = [];
    const intervals: number[] = [];
    for (let combo = 0; combo <= 6; combo++) {
      const impact = antiFatigueImpact(7, combo);
      gains.push(impact.harmonicChimeGain);
      intervals.push(impact.harmonicIntervalRatio);
    }
    for (let i = 1; i < gains.length; i++) {
      expect(gains[i]!).toBeGreaterThan(gains[i - 1]!);
    }
    expect(intervals).toEqual([1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 2]);
  });

  it('handles NaN, Infinity, and negative inputs safely', () => {
    const safe = antiFatigueImpact(Number.NaN, -5);
    expect(safe.comboIndex).toBe(0);
    expect(safe.pitchRate).toBeGreaterThanOrEqual(0.94);
    expect(safe.pitchRate).toBeLessThanOrEqual(1.06);
    expect(safe.harmonicChimeGain).toBeCloseTo(MIX_BUS.chimeBaseGain, 5);
  });
});

describe('MixBusGraph', () => {
  it('enforces strict 4-bus topology with zero reverb on uiTactical and reverb send on worldSpatial', () => {
    const ctx = new MockAudioContext();
    const reverb = new MockNode('convolver');
    const graph = new MixBusGraph(ctx as unknown as BaseAudioContext, {
      reverb: reverb as unknown as AudioNode,
      reverbSendGain: 0.3,
    });

    const ui = graph.uiTactical as unknown as MockNode;
    const threat = graph.threatBoss as unknown as MockNode;
    const world = graph.worldSpatial as unknown as MockNode;
    const music = graph.musicAmbience as unknown as MockNode;
    const master = graph.master as unknown as MockNode;

    // All four buses reach master and destination.
    for (const bus of [ui, threat, world, music]) {
      expect(canReach(bus, master)).toBe(true);
      expect(canReach(bus, ctx.destination)).toBe(true);
    }

    // Strict dry guarantee: uiTactical, threatBoss, and musicAmbience NEVER feed shared room reverb.
    expect(canReach(ui, reverb)).toBe(false);
    expect(canReach(threat, reverb)).toBe(false);
    expect(canReach(music, reverb)).toBe(false);

    // 3D spatial world bus feeds both master and shared room reverb.
    expect(canReach(world, reverb)).toBe(true);

    // getBus resolves every canonical bus name cleanly.
    expect(graph.getBus('uiTactical')).toBe(graph.uiTactical);
    expect(graph.getBus('threatBoss')).toBe(graph.threatBoss);
    expect(graph.getBus('worldSpatial')).toBe(graph.worldSpatial);
    expect(graph.getBus('musicAmbience')).toBe(graph.musicAmbience);
  });

  it('sidechain-ducks worldSpatial and musicAmbience by -4.5 dB while keeping uiTactical and threatBoss untouched', () => {
    const ctx = new MockAudioContext();
    const graph = new MixBusGraph(ctx as unknown as BaseAudioContext);
    ctx.currentTime = 5.0;

    const sched = graph.triggerThreatDuck(5.0, 0.8);
    expect(sched.duckGain).toBeCloseTo(0.595662, 5);
    expect(sched.attackEnd).toBeCloseTo(5.035, 6);
    expect(sched.holdEnd).toBeCloseTo(5.8, 6);
    expect(sched.releaseEnd).toBeCloseTo(6.15, 6);

    const uiNode = graph.uiTactical as unknown as MockNode;
    const threatNode = graph.threatBoss as unknown as MockNode;
    const worldNode = graph.worldSpatial as unknown as MockNode;
    const musicNode = graph.musicAmbience as unknown as MockNode;

    // Priority buses receive zero ducking automation.
    expect(uiNode.gain.ops).toHaveLength(0);
    expect(threatNode.gain.ops).toHaveLength(0);

    // Inspect post-fader duck GainNodes downstream of worldSpatial and musicAmbience.
    const worldDuck = [...worldNode.to][0]!;
    const musicDuck = [...musicNode.to][0]!;

    for (const duckNode of [worldDuck, musicDuck]) {
      expect(duckNode.gain.ops).toEqual([
        { op: 'cancel', time: 5.0 },
        { op: 'set', value: 1, time: 5.0 },
        { op: 'linear', value: sched.duckGain, time: sched.attackEnd },
        { op: 'set', value: sched.duckGain, time: sched.holdEnd },
        { op: 'linear', value: 1, time: sched.releaseEnd },
      ]);
    }

    // State inspection tracks duck envelope accurately across time.
    expect(graph.getThreatDuckState(5.4)).toMatchObject({ active: true });
    expect(graph.getThreatDuckState(5.4).gain).toBeCloseTo(0.595662, 5);
    expect(graph.getThreatDuckState(6.2)).toMatchObject({ active: false, gain: 1 });

    // Adjusting user bus faders never cancels or overwrites the sidechain ducking ramps.
    graph.setBusGain('musicAmbience', 0.65, 5.2);
    expect(graph.getBusGain('musicAmbience')).toBeCloseTo(0.65, 5);
    expect(musicNode.gain.ops).toEqual([{ op: 'target', value: 0.65, time: 5.2, tau: 0.02 }]);
    expect(musicDuck.gain.ops).toHaveLength(5);
  });

  it('replaces shared reverb cleanly and disconnects all nodes on dispose()', () => {
    const ctx = new MockAudioContext();
    const reverbA = new MockNode('convolverA');
    const reverbB = new MockNode('convolverB');
    const graph = new MixBusGraph(ctx as unknown as BaseAudioContext, {
      reverb: reverbA as unknown as AudioNode,
    });
    const world = graph.worldSpatial as unknown as MockNode;

    expect(canReach(world, reverbA)).toBe(true);
    graph.setReverb(reverbB as unknown as AudioNode, 0.4);
    expect(canReach(world, reverbA)).toBe(false);
    expect(canReach(world, reverbB)).toBe(true);

    graph.dispose();
    for (const node of ctx.made) {
      expect(node.to.size).toBe(0);
    }
  });
});
