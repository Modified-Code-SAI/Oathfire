import { describe, expect, it } from 'vitest';
import {
  DOPPLER,
  DopplerTracker,
  type ListenerFrame,
  closestPointOnSegment,
  computeDopplerRates,
  computeStereoPan,
  computeWhizGain,
  playWhizby,
} from './doppler';

type ParamOp =
  | { op: 'set'; value: number; time: number }
  | { op: 'linear'; value: number; time: number }
  | { op: 'exp'; value: number; time: number };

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
}

class MockNode {
  readonly to = new Set<MockNode>();
  readonly gain = new MockParam();
  readonly frequency = new MockParam();
  readonly Q = new MockParam();
  readonly pan = new MockParam();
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
    this.to.add(dest as unknown as MockNode);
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
  currentTime = 1.0;
  readonly sampleRate = 24000;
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
  createStereoPanner = (): MockNode => this.make('panner');
  createOscillator = (): MockNode => this.make('oscillator');
  createBufferSource = (): MockNode => this.make('bufferSource');

  createBuffer(channels: number, length: number, rate: number): {
    duration: number;
    numberOfChannels: number;
    getChannelData: (c: number) => Float32Array;
  } {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      duration: length / rate,
      numberOfChannels: channels,
      getChannelData: (c) => data[c]!,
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

const defaultListener = (team = 0): ListenerFrame => ({
  earPos: { x: 0, y: 1.6, z: 0 },
  earForward: { x: 0, y: 0, z: -1 },
  earRight: { x: 1, y: 0, z: 0 },
  team,
});

describe('Doppler pure geometry & physics helpers', () => {
  it('computes exact closest point on segment and detects crossing vs approaching/receding', () => {
    const ear = { x: 0, y: 1.6, z: 0 };
    const crossing = closestPointOnSegment({ x: 1.5, y: 1.6, z: -2 }, { x: 1.5, y: 1.6, z: 2 }, ear);
    expect(crossing.tRaw).toBeCloseTo(0.5, 6);
    expect(crossing.point).toEqual({ x: 1.5, y: 1.6, z: 0 });
    expect(crossing.dist).toBeCloseTo(1.5, 6);

    const approaching = closestPointOnSegment({ x: 1.5, y: 1.6, z: -8 }, { x: 1.5, y: 1.6, z: -4 }, ear);
    expect(approaching.tRaw).toBeGreaterThan(1);

    const receding = closestPointOnSegment({ x: 1.5, y: 1.6, z: 2 }, { x: 1.5, y: 1.6, z: 6 }, ear);
    expect(receding.tRaw).toBeLessThan(0);
  });

  it('computes stereo pan in -1..1 across left, center, right, and rotated head frames', () => {
    const ear = { x: 0, y: 1.6, z: 0 };
    const right = { x: 1, y: 0, z: 0 };
    expect(computeStereoPan({ x: 2, y: 1.6, z: 0 }, ear, right)).toBeCloseTo(1, 5);
    expect(computeStereoPan({ x: -2, y: 1.6, z: 0 }, ear, right)).toBeCloseTo(-1, 5);
    expect(computeStereoPan({ x: 0, y: 1.6, z: -3 }, ear, right)).toBeCloseTo(0, 5);
    expect(computeStereoPan(ear, ear, right)).toBe(0);

    // Rotated 90 deg right: earRight points along +Z.
    expect(computeStereoPan({ x: 0, y: 1.6, z: 2 }, ear, { x: 0, y: 0, z: 1 })).toBeCloseTo(1, 5);
  });

  it('computes realistic radial Doppler rates strictly clamped to 0.68..1.38', () => {
    const slow = computeDopplerRates(16, 2.0);
    const fast = computeDopplerRates(60, 1.0);
    const supersonic = computeDopplerRates(320, 0.2);

    expect(slow.startRate).toBeGreaterThan(1.0);
    expect(slow.endRate).toBeLessThan(1.0);
    expect(fast.startRate).toBeGreaterThan(slow.startRate);
    expect(fast.endRate).toBeLessThan(slow.endRate);

    // Clamping holds even for extreme speeds.
    expect(supersonic.startRate).toBeLessThanOrEqual(DOPPLER.maxRate);
    expect(supersonic.startRate).toBe(1.38);
    expect(supersonic.endRate).toBeGreaterThanOrEqual(DOPPLER.minRate);
    expect(supersonic.endRate).toBe(0.68);
  });

  it('computes monotonically decreasing gain falloff with distance', () => {
    const close = computeWhizGain(0.4, 3.5, 40);
    const mid = computeWhizGain(1.75, 3.5, 40);
    const edge = computeWhizGain(3.5, 3.5, 40);

    expect(close).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(edge);
    expect(close).toBeLessThanOrEqual(1);
    expect(edge).toBeGreaterThan(0);
  });
});

describe('DopplerTracker', () => {
  it('triggers on closest approach for fast hostile projectiles within 3.5 m with stereo pan & Doppler sweep', () => {
    const tracker = new DopplerTracker();
    const listener = defaultListener(0);
    const dt = 0.05;

    // Tick 0: hostile projectile approaching on listener's right side at 40 m/s (2.0 m per tick).
    expect(
      tracker.update(listener, [{ id: 'p1', pos: { x: 1.2, y: 1.6, z: -3.0 }, team: 1, kind: 'blade' }], dt, 0.0),
    ).toBeNull();

    // Tick 1: still approaching (-3.0 -> -1.0).
    expect(
      tracker.update(listener, [{ id: 'p1', pos: { x: 1.2, y: 1.6, z: -1.0 }, team: 1, kind: 'blade' }], dt, 0.05),
    ).toBeNull();

    // Tick 2: crosses z = 0 (-1.0 -> +1.0) at closest distance 1.2 m on the right side!
    const cue = tracker.update(
      listener,
      [{ id: 'p1', pos: { x: 1.2, y: 1.6, z: 1.0 }, team: 1, kind: 'blade' }],
      dt,
      0.1,
    );

    expect(cue).not.toBeNull();
    expect(cue!.projectileId).toBe('p1');
    expect(cue!.distance).toBeCloseTo(1.2, 5);
    expect(cue!.speed).toBeCloseTo(40, 5);
    expect(cue!.pan).toBeCloseTo(1.0, 5);
    expect(cue!.startRate).toBeGreaterThan(1.05);
    expect(cue!.startRate).toBeLessThanOrEqual(1.38);
    expect(cue!.endRate).toBeLessThan(0.95);
    expect(cue!.endRate).toBeGreaterThanOrEqual(0.68);
    expect(cue!.gain).toBeGreaterThan(0.4);
    expect(tracker.hasWhizzed('p1')).toBe(true);

    // Tick 3: receding (+1.0 -> +3.0) never triggers a second time.
    expect(
      tracker.update(listener, [{ id: 'p1', pos: { x: 1.2, y: 1.6, z: 3.0 }, team: 1, kind: 'blade' }], dt, 0.15),
    ).toBeNull();
  });

  it('tracks left-to-right cross-face pan sweep across the listener', () => {
    const tracker = new DopplerTracker();
    const listener = defaultListener(0);
    const dt = 0.05;

    tracker.update(listener, [{ id: 'cross', pos: { x: -2.0, y: 1.6, z: -1.5 }, hostile: true }], dt, 0);
    const cue = tracker.update(listener, [{ id: 'cross', pos: { x: 2.0, y: 1.6, z: -1.5 }, hostile: true }], dt, 0.05);

    expect(cue).not.toBeNull();
    expect(cue!.startPan).toBeLessThan(-0.7);
    expect(cue!.pan).toBeCloseTo(0, 5);
    expect(cue!.endPan).toBeGreaterThan(0.7);
    expect(cue!.frontness).toBeCloseTo(1.0, 5);
  });

  it('ignores friendly projectiles, too-far passes (> 3.5 m), and too-slow projectiles (< 14 m/s)', () => {
    const tracker = new DopplerTracker();
    const listener = defaultListener(0);
    const dt = 0.1;

    // Seed three invalid projectiles.
    tracker.update(
      listener,
      [
        { id: 'ally', pos: { x: 1.0, y: 1.6, z: -2.0 }, team: 0 },
        { id: 'far', pos: { x: 3.6, y: 1.6, z: -2.0 }, team: 1 },
        { id: 'slow', pos: { x: 1.0, y: 1.6, z: -0.6 }, team: 1 },
      ],
      dt,
      0,
    );

    // Advance all three across z = 0: ally is friendly, far is 3.6 m away, slow moves at 12 m/s (< 14 m/s).
    const cue = tracker.update(
      listener,
      [
        { id: 'ally', pos: { x: 1.0, y: 1.6, z: 2.0 }, team: 0 },
        { id: 'far', pos: { x: 3.6, y: 1.6, z: 2.0 }, team: 1 },
        { id: 'slow', pos: { x: 1.0, y: 1.6, z: 0.6 }, team: 1 },
      ],
      dt,
      0.1,
    );
    expect(cue).toBeNull();
  });

  it('enforces the 0.18 s global anti-spam cooldown and prioritizes the closest projectile per tick', () => {
    const tracker = new DopplerTracker();
    const listener = defaultListener(0);
    const dt = 0.05;

    // Seed two hostile projectiles crossing on the exact same tick at t = 0.05.
    tracker.update(
      listener,
      [
        { id: 'outer', pos: { x: 2.8, y: 1.6, z: -1.5 }, team: 1 },
        { id: 'inner', pos: { x: -0.9, y: 1.6, z: -1.5 }, team: 1 },
        { id: 'soon', pos: { x: 1.0, y: 1.6, z: -3.5 }, team: 1 },
        { id: 'later', pos: { x: -1.4, y: 1.6, z: -9.5 }, team: 1 },
      ],
      dt,
      0,
    );

    // t = 0.05: inner (0.9 m) beats outer (2.8 m).
    const first = tracker.update(
      listener,
      [
        { id: 'outer', pos: { x: 2.8, y: 1.6, z: 1.5 }, team: 1 },
        { id: 'inner', pos: { x: -0.9, y: 1.6, z: 1.5 }, team: 1 },
        { id: 'soon', pos: { x: 1.0, y: 1.6, z: -1.5 }, team: 1 },
        { id: 'later', pos: { x: -1.4, y: 1.6, z: -7.5 }, team: 1 },
      ],
      dt,
      0.05,
    );
    expect(first?.projectileId).toBe('inner');
    expect(first!.pan).toBeCloseTo(-1, 5);

    // t = 0.10 (only 0.05 s since last trigger < 0.18 s cooldown): 'soon' crossing is suppressed!
    const blocked = tracker.update(
      listener,
      [
        { id: 'soon', pos: { x: 1.0, y: 1.6, z: 1.5 }, team: 1 },
        { id: 'later', pos: { x: -1.4, y: 1.6, z: -5.5 }, team: 1 },
      ],
      dt,
      0.1,
    );
    expect(blocked).toBeNull();
    // Expired IDs ('outer', 'inner') were pruned.
    expect(tracker.trackedCount).toBe(2);

    // Advance 'later' until t = 0.25 (0.20 s since last trigger >= 0.18 s cooldown) when it crosses z = 0.
    tracker.update(listener, [{ id: 'later', pos: { x: -1.4, y: 1.6, z: -3.5 }, team: 1 }], dt, 0.15);
    tracker.update(listener, [{ id: 'later', pos: { x: -1.4, y: 1.6, z: -1.5 }, team: 1 }], dt, 0.2);
    const second = tracker.update(listener, [{ id: 'later', pos: { x: -1.4, y: 1.6, z: 1.5 }, team: 1 }], dt, 0.25);
    expect(second?.projectileId).toBe('later');
  });
});

describe('playWhizby Web Audio synthesizer', () => {
  it('synthesizes filtered-noise + tonal swoosh with automated frequency & pan ramps and cleans up on end', () => {
    const ctx = new MockAudioContext();
    const cue = {
      projectileId: 'bolt-7',
      distance: 1.1,
      speed: 45,
      pan: 0.85,
      startPan: 0.35,
      endPan: 0.4,
      startRate: 1.15,
      endRate: 0.88,
      gain: 0.72,
      duration: 0.25,
      frontness: 0.2,
      closestPos: { x: 1.1, y: 1.6, z: -0.2 },
      kind: 'blade',
    };

    const handle = playWhizby(ctx as unknown as BaseAudioContext, ctx.destination as unknown as AudioNode, cue);
    expect(handle.startTime).toBe(1.0);
    expect(handle.endTime).toBeCloseTo(1.25, 5);

    const panner = ctx.made.find((n) => n.kind === 'panner')!;
    const filter = ctx.made.find((n) => n.kind === 'filter')!;
    const osc = ctx.made.find((n) => n.kind === 'oscillator')!;
    const noise = ctx.made.find((n) => n.kind === 'bufferSource')!;

    expect(panner).toBeDefined();
    expect(filter.type).toBe('bandpass');
    expect(noise.loop).toBe(true);

    // Stereo pan automation ramps from startPan -> pan -> endPan.
    expect(panner.pan.ops).toHaveLength(3);
    expect(panner.pan.ops[0]).toMatchObject({ op: 'set', value: 0.35, time: 1.0 });
    expect(panner.pan.ops[1]).toMatchObject({ op: 'linear', value: 0.85 });
    expect(panner.pan.ops[2]).toMatchObject({ op: 'linear', value: 0.4, time: 1.25 });

    // Both bandpass noise filter and tonal oscillator sweep strictly downward from startRate -> endRate.
    expect(filter.frequency.ops).toHaveLength(3);
    expect(filter.frequency.ops[0]!.value).toBeGreaterThan(filter.frequency.ops[1]!.value);
    expect(filter.frequency.ops[1]!.value).toBeGreaterThan(filter.frequency.ops[2]!.value);

    expect(osc.frequency.ops).toHaveLength(3);
    expect(osc.frequency.ops[0]!.value).toBeGreaterThan(osc.frequency.ops[1]!.value);
    expect(osc.frequency.ops[1]!.value).toBeGreaterThan(osc.frequency.ops[2]!.value);

    // After duration completes, onended disconnects every node cleanly.
    ctx.advance(0.4);
    for (const node of ctx.made) {
      expect(node.to.size).toBe(0);
    }
  });

  it('darkens behind-head passes via frontness and supports immediate handle.stop() cleanup', () => {
    const ctx = new MockAudioContext();
    const baseCue = {
      projectileId: 'rear',
      distance: 1.0,
      speed: 35,
      pan: -0.6,
      startPan: -0.8,
      endPan: -0.2,
      startRate: 1.1,
      endRate: 0.9,
      gain: 0.8,
      duration: 0.24,
      closestPos: { x: -0.6, y: 1.6, z: 0.8 },
    };

    const frontHandle = playWhizby(ctx as unknown as BaseAudioContext, ctx.destination as unknown as AudioNode, {
      ...baseCue,
      frontness: 1,
    });
    const frontFilter = ctx.made.find((n) => n.kind === 'filter')!;
    const frontStartFreq = frontFilter.frequency.ops[0]!.value;
    frontHandle.stop();

    const rearHandle = playWhizby(ctx as unknown as BaseAudioContext, ctx.destination as unknown as AudioNode, {
      ...baseCue,
      frontness: -1,
    });
    const filters = ctx.made.filter((n) => n.kind === 'filter');
    const rearStartFreq = filters[1]!.frequency.ops[0]!.value;
    expect(rearStartFreq).toBeLessThan(frontStartFreq);

    rearHandle.stop();
    for (const node of ctx.made) {
      expect(node.to.size).toBe(0);
    }
  });
});
