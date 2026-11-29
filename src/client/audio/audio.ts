// Sound. Everything here is made on the spot from simple waves and filtered
// noise, so there are no audio files to download and nothing borrowed.
// Each ability has its own voice: fire is a warm thump and crackle, frost is
// glass, the meteor is a falling whistle and a very large boom.

import type { V3 } from '../../sim/vec';

type Wave = OscillatorType;

interface ToneSpec {
  wave?: Wave;
  /** Start and end pitch in hertz. */
  from: number;
  to?: number;
  time: number;
  gain: number;
  attack?: number;
  delay?: number;
  at?: V3 | null;
  /** Low-pass cut-off, for softening a harsh wave. */
  soften?: number;
}

interface NoiseSpec {
  filter: BiquadFilterType;
  from: number;
  to?: number;
  q?: number;
  time: number;
  gain: number;
  attack?: number;
  delay?: number;
  at?: V3 | null;
}

export type Surface = 'grass' | 'stone' | 'wood';

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private volume = 0.7;
  private readonly ear = { x: 0, y: 0, z: 0, rightX: 1, rightZ: 0 };
  private charge: { low: OscillatorNode; high: OscillatorNode; wobble: OscillatorNode; filter: BiquadFilterNode; gain: GainNode } | null = null;
  private lastHit = 0;
  private stepSide = 1;

  /** Browsers only allow sound after a click or key press, so call this from one. */
  start(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor({ latencyHint: 'interactive' });
    this.ctx = ctx;
    const squash = ctx.createDynamicsCompressor();
    squash.threshold.value = -16;
    squash.knee.value = 12;
    squash.ratio.value = 5;
    squash.attack.value = 0.003;
    squash.release.value = 0.22;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(squash).connect(ctx.destination);

    // Two seconds of hiss, shared by every noisy sound.
    const length = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;

    this.startWind();
  }

  setVolume(volume: number): void {
    this.volume = volume;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.03);
  }

  /** Where the player's head is and which way is to their right. */
  setEar(x: number, y: number, z: number, yaw: number): void {
    this.ear.x = x;
    this.ear.y = y;
    this.ear.z = z;
    this.ear.rightX = Math.cos(yaw);
    this.ear.rightZ = -Math.sin(yaw);
  }

  // ----------------------------------------------------------- building blocks

  /** Output for a sound at a place in the world: quieter with distance, panned left or right. */
  private outlet(at: V3 | null | undefined): AudioNode {
    const ctx = this.ctx!, master = this.master!;
    if (!at) return master;
    const dx = at.x - this.ear.x, dy = at.y - this.ear.y, dz = at.z - this.ear.z;
    const d = Math.hypot(dx, dy, dz);
    const gain = ctx.createGain();
    gain.gain.value = 1 / (1 + d / 11);
    const side = d > 0.5 ? (dx * this.ear.rightX + dz * this.ear.rightZ) / d : 0;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-1, Math.min(1, side)) * 0.75;
    gain.connect(pan).connect(master);
    return gain;
  }

  private envelope(start: number, attack: number, time: number, peak: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(peak, start + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, start + time);
    return g;
  }

  private tone(s: ToneSpec): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const start = ctx.currentTime + (s.delay ?? 0);
    const osc = ctx.createOscillator();
    osc.type = s.wave ?? 'sine';
    osc.frequency.setValueAtTime(s.from, start);
    if (s.to !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(1, s.to), start + s.time);
    const env = this.envelope(start, s.attack ?? 0.004, s.time, s.gain);
    let node: AudioNode = osc;
    if (s.soften) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = s.soften;
      node = osc.connect(lp);
    }
    node.connect(env).connect(this.outlet(s.at));
    osc.start(start);
    osc.stop(start + s.time + 0.03);
  }

  private hiss(s: NoiseSpec): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.noise) return;
    const start = ctx.currentTime + (s.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = s.filter;
    filter.Q.value = s.q ?? 0.8;
    filter.frequency.setValueAtTime(s.from, start);
    if (s.to !== undefined) filter.frequency.exponentialRampToValueAtTime(Math.max(10, s.to), start + s.time);
    const env = this.envelope(start, s.attack ?? 0.004, s.time, s.gain);
    src.connect(filter).connect(env).connect(this.outlet(s.at));
    src.start(start, Math.random() * 1.5);
    src.stop(start + s.time + 0.03);
  }

  private vary(amount = 0.06): number {
    return 1 + (Math.random() * 2 - 1) * amount;
  }

  private startWind(): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 380;
    const gain = ctx.createGain();
    gain.gain.value = 0.05;
    // A slow swell so the air is never perfectly still.
    const swell = ctx.createOscillator();
    swell.frequency.value = 0.09;
    const depth = ctx.createGain();
    depth.gain.value = 0.025;
    swell.connect(depth).connect(gain.gain);
    const sweep = ctx.createGain();
    sweep.gain.value = 140;
    swell.connect(sweep).connect(filter.frequency);
    src.connect(filter).connect(gain).connect(this.master!);
    src.start();
    swell.start();
  }

  // ------------------------------------------------------------------ spells

  bolt(): void {
    const k = this.vary();
    this.hiss({ filter: 'bandpass', from: 2400 * k, to: 520, q: 0.9, time: 0.17, gain: 0.34 });
    this.tone({ from: 430 * k, to: 120, time: 0.14, gain: 0.34 });
    this.tone({ wave: 'triangle', from: 1050 * k, to: 340, time: 0.06, gain: 0.13 });
  }

  boltImpact(at: V3): void {
    const k = this.vary(0.1);
    this.tone({ from: 150 * k, to: 42, time: 0.28, gain: 0.7, at });
    this.hiss({ filter: 'lowpass', from: 2600, to: 240, time: 0.32, gain: 0.6, at });
    this.hiss({ filter: 'highpass', from: 3200, time: 0.07, gain: 0.2, at });
  }

  /** The "you hit something" tick. A defeat gets a brighter two-note chime. */
  hit(killed: boolean, amount: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!killed && ctx.currentTime - this.lastHit < 0.045) return;
    this.lastHit = ctx.currentTime;
    if (killed) {
      this.tone({ wave: 'triangle', from: 880, time: 0.12, gain: 0.26 });
      this.tone({ wave: 'triangle', from: 1320, time: 0.22, gain: 0.26, delay: 0.075 });
      this.tone({ from: 230, to: 90, time: 0.14, gain: 0.3 });
      return;
    }
    const pitch = 1 + Math.min(0.35, amount / 2600);
    this.tone({ wave: 'triangle', from: 1480 * pitch, to: 1080 * pitch, time: 0.055, gain: 0.24 });
    this.tone({ from: 2300 * pitch, time: 0.03, gain: 0.09 });
  }

  chargeStart(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.charge) return;
    const now = ctx.currentTime;
    const low = ctx.createOscillator();
    low.type = 'sawtooth';
    low.frequency.value = 72;
    const high = ctx.createOscillator();
    high.type = 'sine';
    high.frequency.value = 216;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;
    filter.Q.value = 5;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.08);
    const wobble = ctx.createOscillator();
    wobble.frequency.value = 13;
    const depth = ctx.createGain();
    depth.gain.value = 0.06;
    wobble.connect(depth).connect(gain.gain);
    low.connect(filter);
    high.connect(filter);
    filter.connect(gain).connect(this.master!);
    low.start();
    high.start();
    wobble.start();
    this.charge = { low, high, wobble, filter, gain };
  }

  chargeSet(charge: number): void {
    const c = this.charge, ctx = this.ctx;
    if (!c || !ctx) return;
    const now = ctx.currentTime;
    c.low.frequency.setTargetAtTime(72 + charge * 150, now, 0.03);
    c.high.frequency.setTargetAtTime(216 + charge * 660, now, 0.03);
    c.filter.frequency.setTargetAtTime(320 + charge * charge * 2600, now, 0.03);
    c.wobble.frequency.setTargetAtTime(13 + charge * 22, now, 0.05);
  }

  chargeStop(): void {
    const c = this.charge, ctx = this.ctx;
    if (!c || !ctx) return;
    this.charge = null;
    const now = ctx.currentTime;
    c.gain.gain.cancelScheduledValues(now);
    c.gain.gain.setTargetAtTime(0, now, 0.015);
    for (const osc of [c.low, c.high, c.wobble]) osc.stop(now + 0.12);
  }

  lance(charge: number): void {
    this.chargeStop();
    this.hiss({ filter: 'highpass', from: 1500, to: 600, time: 0.3 + charge * 0.18, gain: 0.42 + charge * 0.25 });
    this.tone({ wave: 'sawtooth', from: 1500, to: 130, time: 0.32, gain: 0.26 + charge * 0.2, soften: 3200 });
    this.tone({ from: 120, to: 36, time: 0.48, gain: 0.55 + charge * 0.35 });
    this.hiss({ filter: 'bandpass', from: 900, to: 200, q: 1.2, time: 0.55, gain: 0.2 + charge * 0.2, delay: 0.04 });
  }

  frost(): void {
    this.hiss({ filter: 'highpass', from: 5200, to: 1400, time: 0.55, gain: 0.3 });
    this.tone({ from: 230, to: 68, time: 0.32, gain: 0.42 });
    const partials = [1760, 2637, 3520, 4186, 5274];
    partials.forEach((f, i) => {
      this.tone({ from: f * this.vary(0.01), time: 0.5 + i * 0.12, gain: 0.085, delay: i * 0.022 });
    });
  }

  blink(): void {
    this.hiss({ filter: 'bandpass', from: 480, to: 4400, q: 2.2, time: 0.2, gain: 0.46 });
    this.tone({ from: 300, to: 1500, time: 0.15, gain: 0.17 });
    this.hiss({ filter: 'bandpass', from: 3200, to: 700, q: 1.5, time: 0.2, gain: 0.22, delay: 0.1 });
    this.tone({ from: 190, to: 70, time: 0.16, gain: 0.25, delay: 0.1 });
  }

  ultReady(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.tone({ wave: 'triangle', from: f, time: 0.42, gain: 0.17, delay: i * 0.085 });
    });
    this.tone({ from: 261.6, time: 0.9, gain: 0.12, attack: 0.05 });
  }

  targetStart(): void {
    this.tone({ from: 440, to: 700, time: 0.12, gain: 0.16 });
    this.hiss({ filter: 'bandpass', from: 700, to: 2200, q: 2, time: 0.16, gain: 0.12 });
  }

  targetCancel(): void {
    this.tone({ from: 620, to: 310, time: 0.13, gain: 0.14 });
  }

  meteorCall(at: V3, delay: number): void {
    this.tone({ wave: 'sawtooth', from: 196, to: 880, time: 0.3, gain: 0.2, soften: 2400 });
    this.hiss({ filter: 'bandpass', from: 600, to: 2600, q: 1.5, time: 0.3, gain: 0.25 });
    // The whistle and rumble swell until the moment it lands.
    this.tone({ from: 2600, to: 240, time: delay, gain: 0.3, attack: delay * 0.85, at });
    this.hiss({ filter: 'lowpass', from: 140, to: 700, time: delay, gain: 0.55, attack: delay * 0.9, at });
  }

  meteorImpact(at: V3): void {
    this.tone({ from: 96, to: 23, time: 1.35, gain: 1.25, at });
    this.hiss({ filter: 'lowpass', from: 3800, to: 110, time: 1.25, gain: 1.1, at });
    this.hiss({ filter: 'highpass', from: 2600, time: 0.12, gain: 0.45, at });
    this.hiss({ filter: 'bandpass', from: 1100, to: 380, q: 1, time: 0.95, gain: 0.3, delay: 0.16, at });
  }

  // ---------------------------------------------------------------- movement

  footstep(surface: Surface, speedShare: number): void {
    const k = this.vary(0.12);
    const loud = 0.5 + speedShare * 0.5;
    this.stepSide = -this.stepSide;
    const at = { x: this.ear.x + this.ear.rightX * 0.5 * this.stepSide, y: this.ear.y - 1.6, z: this.ear.z + this.ear.rightZ * 0.5 * this.stepSide };
    if (surface === 'grass') {
      this.hiss({ filter: 'lowpass', from: 900 * k, to: 320, time: 0.085, gain: 0.2 * loud, at });
      this.hiss({ filter: 'highpass', from: 4200, time: 0.04, gain: 0.03 * loud, at });
    } else if (surface === 'stone') {
      this.hiss({ filter: 'bandpass', from: 1700 * k, to: 800, q: 1.4, time: 0.06, gain: 0.2 * loud, at });
      this.tone({ from: 170 * k, to: 85, time: 0.06, gain: 0.16 * loud, at });
    } else {
      this.tone({ wave: 'triangle', from: 250 * k, to: 115, time: 0.09, gain: 0.26 * loud, at });
      this.hiss({ filter: 'lowpass', from: 1100, to: 400, time: 0.06, gain: 0.14 * loud, at });
    }
  }

  jump(): void {
    this.hiss({ filter: 'bandpass', from: 520, to: 1500, q: 1.2, time: 0.13, gain: 0.13 });
  }

  land(speed: number): void {
    const loud = Math.min(1, speed / 14);
    this.tone({ from: 150, to: 52, time: 0.15, gain: 0.16 + loud * 0.4 });
    this.hiss({ filter: 'lowpass', from: 800, to: 200, time: 0.12, gain: 0.1 + loud * 0.22 });
  }

  // ----------------------------------------------------------------- targets

  dummyBreak(at: V3): void {
    this.hiss({ filter: 'bandpass', from: 2000, to: 520, q: 0.8, time: 0.28, gain: 0.5, at });
    this.tone({ wave: 'triangle', from: 320, to: 95, time: 0.14, gain: 0.32, at });
  }

  dummyReturn(at: V3): void {
    this.tone({ from: 300, to: 760, time: 0.12, gain: 0.2, at });
    this.hiss({ filter: 'bandpass', from: 900, to: 2400, q: 1.5, time: 0.1, gain: 0.12, at });
  }

  // ---------------------------------------------------------------- interface

  ready(): void {
    this.tone({ wave: 'triangle', from: 990, time: 0.09, gain: 0.1 });
    this.tone({ wave: 'triangle', from: 1485, time: 0.14, gain: 0.1, delay: 0.05 });
  }

  click(): void {
    this.tone({ from: 720, to: 940, time: 0.05, gain: 0.12 });
  }
}
