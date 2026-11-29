// Sound. Everything here is made on the spot, so there are no audio files to
// download and nothing borrowed.
//
// Each spell is built from a few layers that say what it is made of. Fire is a
// puff of rushing air, a low thump and a tail of crackling sparks. Frost is a
// blast of cold wind, ice cracking and glass chiming. The meteor is a roar that
// grows as it falls, then a blast with rumble and falling debris. A shared
// echo puts every sound in the same stone yard.

import type { V3 } from '../../sim/vec';

export type Surface = 'grass' | 'stone' | 'wood';

/**
 * What a noisy layer is cut from. White is bright hiss, for cracks, cold air and ice. Pink is
 * rushing air with as much weight low as high, for flame. Brown is deep rumble. Crackle is
 * scattered snaps and pops.
 */
type Source = 'white' | 'pink' | 'brown' | 'crackle';

/** A value over the life of a layer: one number, or [share of its length, value] points starting at share 0. */
type Curve = number | [number, number][];

interface Shape {
  /** Seconds to reach full level. */
  attack?: number;
  /** Seconds held at full level. */
  hold?: number;
  /** Seconds to die away. */
  release: number;
  gain: number;
  /** Seconds to wait before starting. */
  delay?: number;
  /** Rise slowly and then cut off, like a sound played backwards. */
  swell?: boolean;
  /** How hard to push the layer into soft distortion, for weight and grit. 1 is gentle, 3 is fierce. */
  drive?: number;
}

interface NoiseLayer extends Shape {
  source?: Source;
  filter: BiquadFilterType;
  freq: Curve;
  q?: number;
  /** Playback speed of the source. Slower makes crackles heavier. */
  rate?: number;
}

interface ToneLayer extends Shape {
  wave?: OscillatorType;
  freq: Curve;
  /** Low-pass cut-off, for softening a harsh wave. */
  soften?: number;
}

interface ChargeLoop {
  sources: AudioScheduledSourceNode[];
  roarFilter: BiquadFilterNode;
  roar: GainNode;
  flutter: GainNode;
  hum: OscillatorNode;
  fifth: OscillatorNode;
  humGain: GainNode;
  sparks: GainNode;
  shimmer: GainNode;
  out: GainNode;
}

const SILENT = 0.001;

/**
 * Whether the player can expect to hear the game.
 * `idle` before the first Play, `on` when sound is flowing, `blocked` when the browser is
 * holding it back until a click or key press, `stuck` when the sound chain keeps failing,
 * and `none` when the browser cannot make sound at all.
 */
export type SoundState = 'idle' | 'on' | 'blocked' | 'stuck' | 'none';

/** How many times the game rebuilds a broken sound chain before it gives up and says so. */
const MAX_REPAIRS = 2;

export class GameAudio {
  private ctx: BaseAudioContext | null = null;
  /** Where every sound is mixed together. */
  private master: GainNode | null = null;
  /** The volume knob, last in line. */
  private level: GainNode | null = null;
  private echo: AudioNode | null = null;
  private buffers: Record<Source, AudioBuffer> | null = null;
  private grit: Float32Array<ArrayBuffer> | null = null;
  private volume = 0.7;
  /** True when rendering to memory instead of the speakers. */
  private offline = false;
  /** Added to the clock while a preview script places sounds in time. */
  private offset = 0;
  private readonly ear = { x: 0, y: 0, z: 0, rightX: 1, rightZ: 0 };
  private charge: ChargeLoop | null = null;
  private lastHit = -1;
  private stepSide = 1;

  /** Told whenever the answer to "can the player hear the game?" changes. */
  onState: ((state: SoundState) => void) | null = null;
  private told: SoundState = 'idle';
  /** True once the player has pressed Play, so sound is wanted from then on. */
  private wanted = false;
  private missing = false;
  /** Listens at the end of the chain, so the game can tell when its own sound has died. */
  private tap: AnalyserNode | null = null;
  private heard: Float32Array<ArrayBuffer> | null = null;
  private watch = 0;
  private lastClock = -1;
  private waiting = 0;
  private quiet = 0;
  private stalled = 0;
  private repairs = 0;

  /** Browsers only allow sound after a click or key press, so call this from one. */
  start(): void {
    this.wanted = true;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) {
        this.missing = true;
        this.tell();
        return;
      }
      try {
        const ctx = new Ctor({ latencyHint: 'interactive' });
        ctx.addEventListener('statechange', () => {
          if (ctx === this.ctx) this.tell();
        });
        this.attach(ctx);
        this.startWind();
      } catch (err) {
        console.warn('Oathfire could not start its sound.', err);
        this.drop();
        this.missing = true;
        this.tell();
        return;
      }
      this.waiting = 0;
      this.quiet = 0;
      this.stalled = 0;
      this.lastClock = -1;
      if (!this.watch) this.watch = window.setInterval(() => this.check(), 1000);
    }
    const ctx = this.ctx as AudioContext;
    if (ctx.state !== 'running') {
      // A browser may refuse this until the next click or key press. That is what `wake` is for.
      try {
        Promise.resolve(ctx.resume()).then(() => this.tell(), () => this.tell());
      } catch {
        // Nothing to do: the once-a-second check reports it if sound stays held back.
      }
    }
    this.tell();
  }

  /** Call on every click and key press: if the browser was holding sound back, this lets it go. */
  wake(): void {
    if (!this.wanted || this.missing) return;
    if (!this.ctx || this.ctx.state !== 'running') this.start();
  }

  get state(): SoundState {
    if (this.missing) return 'none';
    if (!this.wanted || !this.ctx) return 'idle';
    if (this.repairs > MAX_REPAIRS) return 'stuck';
    if (this.ctx.state === 'running') return 'on';
    // Starting up takes a moment, so nothing changes until sound has been held back for two checks.
    return this.waiting >= 2 ? 'blocked' : this.told;
  }

  /** A short description for bug reports, such as "running at 48000". */
  get detail(): string {
    if (!this.ctx) return this.missing ? 'not available' : 'not started';
    const rebuilt = Math.min(this.repairs, MAX_REPAIRS);
    return `${this.ctx.state} at ${this.ctx.sampleRate}${rebuilt ? `, rebuilt ${rebuilt} time${rebuilt === 1 ? '' : 's'}` : ''}`;
  }

  private tell(): void {
    const state = this.state;
    if (state === this.told) return;
    this.told = state;
    this.onState?.(state);
  }

  /**
   * Once a second, makes sure sound is still flowing. The yard's wind never stops, so a
   * running chain is never perfectly silent. If it is, or it is putting out broken numbers,
   * or its clock has stopped, the whole chain is thrown away and built again.
   */
  private check(): void {
    const ctx = this.ctx;
    if (!ctx || this.offline) return;
    if (ctx.state !== 'running') {
      this.waiting++;
      this.tell();
      return;
    }
    this.waiting = 0;
    if (this.repairs > MAX_REPAIRS) return;
    let broken = false;
    if (this.tap && this.heard) {
      this.tap.getFloatTimeDomainData(this.heard);
      let loudest = 0;
      for (const v of this.heard) {
        if (!Number.isFinite(v)) broken = true;
        else if (Math.abs(v) > loudest) loudest = Math.abs(v);
      }
      this.quiet = loudest === 0 ? this.quiet + 1 : 0;
    }
    this.stalled = ctx.currentTime === this.lastClock ? this.stalled + 1 : 0;
    this.lastClock = ctx.currentTime;
    if (broken || this.quiet >= 3 || this.stalled >= 3) {
      this.repairs++;
      console.warn(`Oathfire's sound stopped (${broken ? 'broken samples' : this.quiet >= 3 ? 'silence' : 'stalled clock'}).`);
      this.quiet = 0;
      this.stalled = 0;
      if (this.repairs <= MAX_REPAIRS) this.rebuild();
    }
    this.tell();
  }

  private drop(): void {
    const old = this.ctx as AudioContext | null;
    this.ctx = null;
    this.master = null;
    this.level = null;
    this.echo = null;
    this.buffers = null;
    this.tap = null;
    this.charge = null;
    this.lastHit = -1;
    try {
      if (old && old.state !== 'closed') Promise.resolve(old.close()).catch(() => {});
    } catch {
      // An old chain that will not close is simply left behind.
    }
  }

  private rebuild(): void {
    this.drop();
    this.start();
  }

  /**
   * Renders sounds to memory without playing them, so they can be measured and looked at.
   * The script places sounds in time with `at(seconds, play)`.
   */
  static async render(
    seconds: number,
    script: (audio: GameAudio, at: (time: number, play: () => void) => void) => void,
    sampleRate = 44100,
  ): Promise<AudioBuffer> {
    const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
    const audio = new GameAudio();
    audio.offline = true;
    audio.volume = 1;
    audio.attach(ctx);
    script(audio, (time, play) => {
      audio.offset = time;
      play();
      audio.offset = 0;
    });
    return ctx.startRendering();
  }

  private attach(ctx: BaseAudioContext): void {
    this.ctx = ctx;
    const squash = ctx.createDynamicsCompressor();
    squash.threshold.value = -14;
    squash.knee.value = 10;
    squash.ratio.value = 4;
    squash.attack.value = 0.004;
    squash.release.value = 0.25;
    // A hard ceiling after the gentle squeeze, so several big sounds at once cannot crackle.
    const ceiling = ctx.createDynamicsCompressor();
    ceiling.threshold.value = -5;
    ceiling.knee.value = 0;
    ceiling.ratio.value = 20;
    ceiling.attack.value = 0.001;
    ceiling.release.value = 0.09;
    this.master = ctx.createGain();
    this.level = ctx.createGain();
    this.level.gain.value = this.volume;
    // The tap sits in line, ahead of the volume knob, so it hears the game even at volume zero.
    this.tap = ctx.createAnalyser();
    this.tap.fftSize = 256;
    this.heard = new Float32Array(this.tap.fftSize);
    this.master.connect(squash).connect(ceiling).connect(this.tap).connect(this.level).connect(ctx.destination);

    this.buffers = { white: this.makeWhite(ctx), pink: this.makePink(ctx), brown: this.makeBrown(ctx), crackle: this.makeCrackle(ctx) };

    const room = ctx.createConvolver();
    room.buffer = this.makeYardEcho(ctx);
    // Open air throws back little bass, and a boomy echo would smear every thump.
    const thin = ctx.createBiquadFilter();
    thin.type = 'highpass';
    thin.frequency.value = 260;
    const back = ctx.createGain();
    back.gain.value = 0.5;
    room.connect(thin).connect(back).connect(this.master);
    this.echo = room;

    // A soft-clipping curve shared by every layer that asks for grit.
    const grit = new Float32Array(1024);
    for (let i = 0; i < grit.length; i++) grit[i] = Math.tanh(((i / (grit.length - 1)) * 2 - 1) * 2) / Math.tanh(2);
    this.grit = grit;
  }

  setVolume(volume: number): void {
    this.volume = volume;
    if (this.level && this.ctx) this.level.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.03);
  }

  /** Where the player's head is and which way is to their right. */
  setEar(x: number, y: number, z: number, yaw: number): void {
    this.ear.x = x;
    this.ear.y = y;
    this.ear.z = z;
    this.ear.rightX = Math.cos(yaw);
    this.ear.rightZ = -Math.sin(yaw);
  }

  // ------------------------------------------------------------ raw material

  private makeWhite(ctx: BaseAudioContext): AudioBuffer {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  /** Hiss with equal weight in every octave: the raw material for rushing air and flame. */
  private makePink(ctx: BaseAudioContext): AudioBuffer {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.2;
      b6 = white * 0.115926;
    }
    // Take out the deep rumble. Weight under a sound is added on purpose, by its own layer.
    const keep = Math.exp((-2 * Math.PI * 130) / ctx.sampleRate);
    for (let pass = 0; pass < 2; pass++) {
      let slow = 0;
      for (let i = 0; i < data.length; i++) {
        slow = slow * keep + data[i] * (1 - keep);
        data[i] -= slow;
      }
    }
    return buffer;
  }

  /** Hiss with the top rolled off: the raw material for rumbles and roars. */
  private makeBrown(ctx: BaseAudioContext): AudioBuffer {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let level = 0;
    for (let i = 0; i < data.length; i++) {
      level = (level + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = level * 3.5;
    }
    return buffer;
  }

  /** Scattered snaps and pops of every size: sparks, cracking ice, falling debris. */
  private makeCrackle(ctx: BaseAudioContext): AudioBuffer {
    const rate = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, rate * 3, rate);
    const data = buffer.getChannelData(0);
    let i = 0;
    while (i < data.length) {
      i += Math.floor((-Math.log(1 - Math.random()) * rate) / 60);
      const big = Math.random();
      const loud = 0.2 + big * big * 0.6;
      const length = Math.floor(rate * (0.0004 + Math.random() * 0.003 + big * big * 0.004));
      for (let j = 0; j < length && i + j < data.length; j++) {
        data[i + j] += loud * (Math.random() * 2 - 1) * Math.exp((-4 * j) / length);
      }
    }
    return buffer;
  }

  /** How a stone-walled yard answers a sound: a few slaps off the walls, then a short tail that darkens. */
  private makeYardEcho(ctx: BaseAudioContext): AudioBuffer {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * 1.7);
    const lead = Math.floor(rate * 0.014);
    const buffer = ctx.createBuffer(2, length, rate);
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      let low = 0;
      for (let i = lead; i < length; i++) {
        const t = (i - lead) / (length - lead);
        const keep = 0.2 + 0.55 * t;
        low = low * keep + (Math.random() * 2 - 1) * (1 - keep);
        data[i] = (low / Math.sqrt((1 - keep) / (1 + keep))) * Math.exp(-6.2 * t) * (1 - t) * 0.5;
      }
      for (const [time, level] of [[0.033, 0.7], [0.049, -0.55], [0.074, 0.4], [0.101, -0.25]] as const) {
        const at = Math.floor(rate * (time + c * 0.004));
        for (let j = 0; j < 40; j++) data[at + j] += level * (Math.random() * 2 - 1) * Math.exp(-j / 9);
      }
    }
    return buffer;
  }

  // ----------------------------------------------------------- building blocks

  private live(): boolean {
    return !!this.ctx && (this.offline || this.ctx.state === 'running');
  }

  /**
   * Plays now, or the moment the browser lets sound start if that comes within a second or so.
   * For sounds asked for in the very click that turns sound on.
   */
  private soon(play: () => void): void {
    if (this.live()) {
      play();
      return;
    }
    const ctx = this.ctx;
    if (!ctx || this.offline) return;
    const asked = performance.now();
    const go = (): void => {
      if (ctx.state !== 'running') return;
      ctx.removeEventListener('statechange', go);
      if (ctx === this.ctx && performance.now() - asked < 1500) play();
    };
    ctx.addEventListener('statechange', go);
  }

  private now(): number {
    return this.ctx!.currentTime + this.offset;
  }

  private vary(amount = 0.06): number {
    return 1 + (Math.random() * 2 - 1) * amount;
  }

  /**
   * One sound's way out. A sound with a place in the world gets quieter and duller with
   * distance and sits to the left or right; `echo` is how much of it the yard throws back.
   */
  private voice(at: V3 | null | undefined, echo: number, level = 1): GainNode {
    const ctx = this.ctx!;
    const input = ctx.createGain();
    input.gain.value = level;
    let far = 0;
    if (at) {
      const dx = at.x - this.ear.x, dy = at.y - this.ear.y, dz = at.z - this.ear.z;
      far = Math.hypot(dx, dy, dz);
      const dull = ctx.createBiquadFilter();
      dull.type = 'lowpass';
      dull.frequency.value = 17000 / (1 + far / 16);
      const fade = ctx.createGain();
      fade.gain.value = 1 / (1 + far / 12);
      const side = far > 0.5 ? (dx * this.ear.rightX + dz * this.ear.rightZ) / far : 0;
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.max(-1, Math.min(1, side)) * 0.75;
      input.connect(dull).connect(fade).connect(pan).connect(this.master!);
    } else {
      input.connect(this.master!);
    }
    if (echo > 0 && this.echo) {
      // The echo fades more slowly with distance than the sound itself, so far things sound far.
      const send = ctx.createGain();
      send.gain.value = echo / (1 + far / 34);
      input.connect(send).connect(this.echo);
    }
    return input;
  }

  private ride(param: AudioParam, curve: Curve, start: number, length: number): void {
    if (typeof curve === 'number') {
      param.setValueAtTime(curve, start);
      return;
    }
    param.setValueAtTime(curve[0][1], start);
    for (let i = 1; i < curve.length; i++) param.exponentialRampToValueAtTime(Math.max(1, curve[i][1]), start + curve[i][0] * length);
  }

  /** Shapes a layer's loudness over time and sends it on its way. */
  private shape(input: AudioNode, out: AudioNode, s: Shape): void {
    const ctx = this.ctx!;
    const start = this.now() + (s.delay ?? 0);
    const attack = s.attack ?? 0.004, hold = s.hold ?? 0;
    if (s.drive && this.grit) {
      const push = ctx.createGain();
      push.gain.value = s.drive;
      const clip = ctx.createWaveShaper();
      clip.curve = this.grit;
      input = input.connect(push).connect(clip);
    }
    const env = ctx.createGain();
    if (s.swell) {
      env.gain.setValueAtTime(s.gain * 0.03, start);
      env.gain.exponentialRampToValueAtTime(s.gain, start + attack);
    } else {
      env.gain.setValueAtTime(0, start);
      env.gain.linearRampToValueAtTime(s.gain, start + attack);
    }
    env.gain.setValueAtTime(s.gain, start + attack + hold);
    env.gain.exponentialRampToValueAtTime(s.gain * SILENT, start + attack + hold + s.release);
    input.connect(env).connect(out);
  }

  private span(s: Shape): number {
    return (s.attack ?? 0.004) + (s.hold ?? 0) + s.release;
  }

  private noise(out: AudioNode, l: NoiseLayer): void {
    const ctx = this.ctx!;
    const start = this.now() + (l.delay ?? 0), length = this.span(l);
    const src = ctx.createBufferSource();
    src.buffer = this.buffers![l.source ?? 'pink'];
    src.loop = true;
    src.playbackRate.value = l.rate ?? 1;
    const filter = ctx.createBiquadFilter();
    filter.type = l.filter;
    filter.Q.value = l.q ?? 0.8;
    this.ride(filter.frequency, l.freq, start, length);
    this.shape(src.connect(filter), out, l);
    src.start(start, Math.random() * (src.buffer.duration - 0.1));
    src.stop(start + length + 0.03);
  }

  private tone(out: AudioNode, l: ToneLayer): void {
    const ctx = this.ctx!;
    const start = this.now() + (l.delay ?? 0), length = this.span(l);
    const osc = ctx.createOscillator();
    osc.type = l.wave ?? 'sine';
    this.ride(osc.frequency, l.freq, start, length);
    let node: AudioNode = osc;
    if (l.soften) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = l.soften;
      node = osc.connect(lp);
    }
    this.shape(node, out, l);
    osc.start(start);
    osc.stop(start + length + 0.03);
  }

  private loop(source: Source, rate = 1): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.buffers![source];
    src.loop = true;
    src.playbackRate.value = rate;
    return src;
  }

  private startWind(): void {
    const ctx = this.ctx!;
    const src = this.loop('white');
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
  //
  // A note on levels: a plain tone carries far more power than hiss at the same gain,
  // so tones sit around 0.2 to 0.5 and filtered hiss around 1 to 2.

  /** Cinder Bolt leaving the staff: a puff of flame, the air it pushes aside, and a few sparks. */
  bolt(): void {
    if (!this.live()) return;
    const out = this.voice(null, 0.14, 0.55);
    const k = this.vary(0.07);
    this.noise(out, { filter: 'lowpass', freq: [[0, 2600 * k], [1, 380]], attack: 0.012, release: 0.3, gain: 1.5 });
    this.noise(out, { filter: 'bandpass', q: 1.1, freq: [[0, 600 * k], [0.35, 1800 * k], [1, 700]], attack: 0.05, release: 0.34, gain: 1.6 });
    this.tone(out, { freq: [[0, 150 * k], [1, 55]], release: 0.2, gain: 0.25 });
    this.noise(out, { source: 'crackle', filter: 'highpass', freq: 1800, drive: 3, attack: 0.01, hold: 0.07, release: 0.45, gain: 0.3 });
  }

  /** Cinder Bolt bursting: a crack, a blast of flame and a spill of sparks. */
  boltImpact(at: V3): void {
    if (!this.live()) return;
    const out = this.voice(at, 0.32);
    const k = this.vary(0.1);
    this.noise(out, { source: 'white', filter: 'highpass', freq: 3000, release: 0.07, gain: 0.5 });
    this.tone(out, { freq: [[0, 120 * k], [1, 42]], drive: 1.5, release: 0.4, gain: 0.5 });
    this.noise(out, { filter: 'lowpass', freq: [[0, 4200], [1, 240]], drive: 2.5, attack: 0.003, release: 0.6, gain: 0.6 });
    this.noise(out, { filter: 'bandpass', q: 0.7, freq: [[0, 800 * k], [1, 300]], attack: 0.004, release: 0.38, gain: 1.6 });
    this.noise(out, { source: 'crackle', filter: 'bandpass', q: 0.7, freq: 2600, drive: 3, attack: 0.02, hold: 0.12, release: 0.8, gain: 0.4, delay: 0.03 });
  }

  /** The "you hit something" tick. A defeat gets a brighter two-note chime. */
  hit(killed: boolean, amount: number): void {
    if (!this.live()) return;
    const now = this.now();
    if (!killed && now - this.lastHit < 0.045) return;
    this.lastHit = now;
    const out = this.voice(null, 0);
    if (killed) {
      this.tone(out, { wave: 'triangle', freq: 880, release: 0.2, gain: 0.22 });
      this.tone(out, { wave: 'triangle', freq: 1320, release: 0.34, gain: 0.22, delay: 0.075 });
      this.tone(out, { freq: [[0, 230], [1, 90]], release: 0.2, gain: 0.2 });
      return;
    }
    const pitch = 1 + Math.min(0.35, amount / 2600);
    this.tone(out, { wave: 'triangle', freq: [[0, 1480 * pitch], [1, 1080 * pitch]], release: 0.08, gain: 0.18 });
    this.tone(out, { freq: 2300 * pitch, release: 0.045, gain: 0.06 });
  }

  /** Scorchlance gathering: a fire that roars up, flutters and spits more sparks the longer it is held. */
  chargeStart(): void {
    const ctx = this.ctx;
    if (!ctx || !this.live() || this.charge) return;
    const now = this.now();
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, now);
    out.gain.linearRampToValueAtTime(1, now + 0.06);
    out.connect(this.voice(null, 0.2));

    const roarSrc = this.loop('pink');
    const roarFilter = ctx.createBiquadFilter();
    roarFilter.type = 'bandpass';
    roarFilter.Q.value = 1.1;
    roarFilter.frequency.value = 320;
    const roar = ctx.createGain();
    roar.gain.value = 0.1;
    // Very slow rumble used as an unsteady hand on the volume, so the flame flutters instead of droning.
    const flutterSrc = this.loop('brown', 0.045);
    const flutter = ctx.createGain();
    flutter.gain.value = 0.12;
    flutterSrc.connect(flutter).connect(roar.gain);
    roarSrc.connect(roarFilter).connect(roar).connect(out);

    const hum = ctx.createOscillator();
    hum.type = 'triangle';
    hum.frequency.value = 82;
    const fifth = ctx.createOscillator();
    fifth.frequency.value = 123;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.008;
    hum.connect(humGain);
    fifth.connect(humGain);
    humGain.connect(out);

    const sparkSrc = this.loop('crackle');
    const sparkFilter = ctx.createBiquadFilter();
    sparkFilter.type = 'highpass';
    sparkFilter.frequency.value = 1700;
    const sparks = ctx.createGain();
    sparks.gain.value = 0.06;
    sparkSrc.connect(sparkFilter).connect(sparks).connect(out);

    const shimmerSrc = this.loop('white');
    const shimmerFilter = ctx.createBiquadFilter();
    shimmerFilter.type = 'highpass';
    shimmerFilter.frequency.value = 6500;
    const shimmer = ctx.createGain();
    shimmer.gain.value = 0;
    shimmerSrc.connect(shimmerFilter).connect(shimmer).connect(out);

    const sources = [roarSrc, flutterSrc, hum, fifth, sparkSrc, shimmerSrc];
    for (const s of sources) s.start(now);
    this.charge = { sources, roarFilter, roar, flutter, hum, fifth, humGain, sparks, shimmer, out };
  }

  chargeSet(charge: number): void {
    const c = this.charge;
    if (!c || !this.ctx) return;
    const now = this.now(), ease = 0.03;
    c.roarFilter.frequency.setTargetAtTime(320 + charge * 1000, now, ease);
    c.roar.gain.setTargetAtTime(0.1 + charge * 0.45, now, ease);
    c.flutter.gain.setTargetAtTime(0.12 + charge * 0.4, now, ease);
    c.hum.frequency.setTargetAtTime(82 * (1 + charge), now, ease);
    c.fifth.frequency.setTargetAtTime(123 * (1 + charge), now, ease);
    c.humGain.gain.setTargetAtTime(0.008 + charge * 0.01, now, ease);
    c.sparks.gain.setTargetAtTime(0.06 + charge * 0.4, now, ease);
    c.shimmer.gain.setTargetAtTime(charge * charge * charge * 0.14, now, ease);
  }

  chargeStop(): void {
    const c = this.charge;
    if (!c || !this.ctx) return;
    this.charge = null;
    const now = this.now();
    c.out.gain.cancelScheduledValues(now);
    c.out.gain.setTargetAtTime(0, now, 0.015);
    for (const s of c.sources) s.stop(now + 0.12);
  }

  /** Scorchlance let go: a sharp crack, a searing jet that cools, and a heavy roar under it. */
  lance(charge: number): void {
    this.chargeStop();
    if (!this.live()) return;
    const out = this.voice(null, 0.3 + charge * 0.15);
    const big = 0.6 + charge * 0.4;
    this.noise(out, { source: 'white', filter: 'highpass', freq: 2200, release: 0.07, gain: 0.7 * big });
    this.tone(out, { wave: 'triangle', freq: [[0, 1900], [1, 180]], release: 0.1, gain: 0.18 * big });
    this.noise(out, { source: 'white', filter: 'bandpass', q: 0.6, freq: [[0, 5200], [0.25, 3400], [1, 1100]], attack: 0.006, hold: 0.1 + charge * 0.08, release: 0.7 + charge * 0.35, gain: 0.9 * big });
    this.noise(out, { filter: 'bandpass', q: 0.7, freq: [[0, 900], [1, 350]], attack: 0.01, hold: 0.1, release: 0.8, gain: 1.5 * big });
    this.noise(out, { source: 'brown', filter: 'lowpass', freq: [[0, 1500], [1, 240]], drive: 2.5, attack: 0.01, hold: 0.08, release: 0.9, gain: 0.6 * big });
    this.tone(out, { freq: [[0, 105], [1, 34]], drive: 1.5, release: 0.7, gain: 0.45 * big });
    this.noise(out, { source: 'crackle', filter: 'highpass', freq: 2000, drive: 3, attack: 0.03, hold: 0.18, release: 1.0, gain: 0.35 * big, delay: 0.04 });
  }

  /** Frost Ring: a blast of freezing air, ice cracking as it forms, and glass chiming. */
  frost(): void {
    if (!this.live()) return;
    const out = this.voice(null, 0.5);
    this.noise(out, { filter: 'bandpass', q: 0.8, freq: [[0, 1300], [1, 480]], attack: 0.01, hold: 0.04, release: 0.5, gain: 2.0 });
    this.noise(out, { source: 'white', filter: 'highpass', freq: [[0, 2400], [1, 5200]], attack: 0.006, hold: 0.03, release: 0.8, gain: 0.16 });
    this.noise(out, { source: 'white', filter: 'bandpass', q: 5, freq: [[0, 7400], [0.3, 4200], [1, 2400]], attack: 0.03, hold: 0.05, release: 1.0, gain: 1.2 });
    this.tone(out, { freq: [[0, 210], [1, 58]], release: 0.4, gain: 0.3 });
    // Ice forming: a fine, fast crackle on top and a heavier crunch under it.
    this.noise(out, { source: 'crackle', rate: 1.7, filter: 'highpass', freq: 3800, drive: 3, attack: 0.02, hold: 0.3, release: 0.7, gain: 0.4, delay: 0.03 });
    this.noise(out, { source: 'crackle', rate: 0.9, filter: 'bandpass', q: 1, freq: 2200, drive: 3, attack: 0.01, hold: 0.08, release: 0.35, gain: 0.45 });
    // A struck-glass ring under everything, then tinkles as the shards set.
    for (const [f, gain, time] of [[1568, 0.12, 1.3], [2349, 0.09, 1.1], [3136, 0.07, 0.9]] as const) {
      this.tone(out, { freq: f * this.vary(0.004), attack: 0.003, release: time, gain });
    }
    const chimes = [2093, 2637, 3136, 3951, 4699, 5274, 6272, 7040];
    for (let i = 0; i < 14; i++) {
      const f = chimes[Math.floor(Math.random() * chimes.length)] * this.vary(0.012);
      this.tone(out, { freq: f, attack: 0.002, release: 0.18 + Math.random() * 0.5, gain: 0.06 + Math.random() * 0.08, delay: 0.02 + Math.random() * 0.45 });
    }
  }

  /** Emberstep: the air snaps shut behind you, then you arrive in a puff of flame. */
  blink(): void {
    if (!this.live()) return;
    const out = this.voice(null, 0.3, 0.85);
    this.noise(out, { filter: 'bandpass', q: 2.4, freq: [[0, 420], [1, 5600]], attack: 0.065, swell: true, release: 0.03, gain: 3.0 });
    this.tone(out, { freq: [[0, 80], [1, 240]], attack: 0.065, swell: true, release: 0.03, gain: 0.14 });
    const land = 0.06;
    this.noise(out, { filter: 'lowpass', freq: [[0, 3000], [1, 360]], attack: 0.006, release: 0.45, gain: 1.8, delay: land });
    this.noise(out, { filter: 'bandpass', q: 1, freq: [[0, 1500], [1, 600]], attack: 0.03, release: 0.32, gain: 1.4, delay: land });
    this.tone(out, { freq: [[0, 150], [1, 50]], release: 0.25, gain: 0.26, delay: land });
    this.noise(out, { source: 'crackle', filter: 'highpass', freq: 2200, drive: 3, attack: 0.01, hold: 0.1, release: 0.6, gain: 0.32, delay: land });
  }

  ultReady(): void {
    if (!this.live()) return;
    const out = this.voice(null, 0.35);
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.tone(out, { wave: 'triangle', freq: f, release: 0.6, gain: 0.14, delay: i * 0.085 });
    });
    this.tone(out, { freq: 261.6, attack: 0.05, release: 1.2, gain: 0.1 });
    this.noise(out, { filter: 'bandpass', q: 1.2, freq: [[0, 500], [1, 2400]], attack: 0.3, swell: true, release: 0.4, gain: 0.6 });
  }

  /** Cinderfall, choosing where: the staff flares and holds its breath. */
  targetStart(): void {
    if (!this.live()) return;
    const out = this.voice(null, 0.25);
    this.noise(out, { filter: 'bandpass', q: 1.5, freq: [[0, 500], [1, 1900]], attack: 0.14, swell: true, release: 0.22, gain: 1.6 });
    this.tone(out, { wave: 'triangle', freq: [[0, 110], [1, 165]], attack: 0.12, release: 0.3, gain: 0.035, soften: 700 });
    this.noise(out, { source: 'crackle', filter: 'highpass', freq: 2400, drive: 3, attack: 0.05, hold: 0.1, release: 0.3, gain: 0.25 });
  }

  targetCancel(): void {
    if (!this.live()) return;
    const out = this.voice(null, 0.15);
    this.noise(out, { filter: 'bandpass', q: 1.4, freq: [[0, 1600], [1, 380]], attack: 0.01, release: 0.26, gain: 1.4 });
    this.tone(out, { freq: [[0, 160], [1, 80]], release: 0.18, gain: 0.1 });
  }

  /** Cinderfall called: a flare from the staff, then a roar and a falling howl that grow until it lands. */
  meteorCall(at: V3, delay: number): void {
    if (!this.live()) return;
    const cast = this.voice(null, 0.35);
    this.noise(cast, { filter: 'bandpass', q: 1.4, freq: [[0, 380], [1, 2800]], attack: 0.2, swell: true, release: 0.3, gain: 2.0 });
    this.tone(cast, { wave: 'triangle', freq: [[0, 98], [1, 196]], attack: 0.18, release: 0.5, gain: 0.05, soften: 900 });
    this.noise(cast, { source: 'crackle', filter: 'highpass', freq: 2000, drive: 3, attack: 0.1, hold: 0.1, release: 0.5, gain: 0.32 });
    const fall = this.voice(at, 0.45);
    const rise = delay * 0.97;
    this.noise(fall, { source: 'brown', filter: 'lowpass', freq: [[0, 220], [1, 1700]], drive: 2.5, attack: rise, swell: true, release: 0.1, gain: 0.75 });
    this.noise(fall, { source: 'white', filter: 'bandpass', q: 16, freq: [[0, 3600], [1, 480]], attack: rise, swell: true, release: 0.06, gain: 7 });
    this.noise(fall, { filter: 'bandpass', q: 1, freq: [[0, 600], [1, 2200]], attack: rise, swell: true, release: 0.08, gain: 1.4 });
    this.noise(fall, { source: 'crackle', filter: 'highpass', freq: 1500, drive: 3, attack: rise, swell: true, release: 0.1, gain: 0.3 });
  }

  /** Cinderfall landing: the biggest sound in the game. Crack, blast, a long rumble, and debris raining down. */
  meteorImpact(at: V3): void {
    if (!this.live()) return;
    const out = this.voice(at, 0.65);
    this.noise(out, { source: 'white', filter: 'highpass', freq: 1800, release: 0.12, gain: 0.9 });
    this.tone(out, { freq: [[0, 190], [1, 46]], drive: 1.5, release: 0.3, gain: 0.55 });
    this.tone(out, { freq: [[0, 82], [1, 24]], drive: 1.5, attack: 0.01, hold: 0.12, release: 2.2, gain: 0.6 });
    this.noise(out, { filter: 'lowpass', freq: [[0, 5200], [0.3, 900], [1, 140]], drive: 2.5, attack: 0.004, hold: 0.07, release: 2.0, gain: 0.75 });
    this.noise(out, { filter: 'bandpass', q: 0.6, freq: [[0, 1400], [1, 300]], attack: 0.01, hold: 0.1, release: 1.4, gain: 2.0 });
    this.noise(out, { source: 'brown', filter: 'lowpass', freq: 170, attack: 0.05, hold: 0.35, release: 3.0, gain: 1.0 });
    this.noise(out, { source: 'crackle', rate: 0.55, filter: 'bandpass', q: 0.6, freq: [[0, 1800], [1, 600]], drive: 3, attack: 0.05, hold: 0.45, release: 2.2, gain: 0.45, delay: 0.12 });
    this.noise(out, { source: 'crackle', filter: 'highpass', freq: 2400, drive: 3, attack: 0.05, hold: 0.5, release: 2.4, gain: 0.22, delay: 0.2 });
  }

  // ---------------------------------------------------------------- movement

  footstep(surface: Surface, speedShare: number): void {
    if (!this.live()) return;
    const k = this.vary(0.12);
    const loud = 0.5 + speedShare * 0.5;
    this.stepSide = -this.stepSide;
    const at = { x: this.ear.x + this.ear.rightX * 0.5 * this.stepSide, y: this.ear.y - 1.6, z: this.ear.z + this.ear.rightZ * 0.5 * this.stepSide };
    const out = this.voice(at, 0.06);
    if (surface === 'grass') {
      this.noise(out, { filter: 'lowpass', freq: [[0, 1100 * k], [1, 320]], release: 0.13, gain: 0.7 * loud });
      this.noise(out, { source: 'crackle', filter: 'highpass', freq: 3600, drive: 3, release: 0.1, gain: 0.07 * loud });
    } else if (surface === 'stone') {
      this.noise(out, { filter: 'bandpass', q: 1.4, freq: [[0, 1700 * k], [1, 800]], release: 0.09, gain: 0.8 * loud });
      this.tone(out, { freq: [[0, 170 * k], [1, 85]], release: 0.09, gain: 0.1 * loud });
    } else {
      this.tone(out, { wave: 'triangle', freq: [[0, 250 * k], [1, 115]], release: 0.13, gain: 0.16 * loud });
      this.noise(out, { filter: 'lowpass', freq: [[0, 1300], [1, 400]], release: 0.1, gain: 0.6 * loud });
    }
  }

  jump(): void {
    if (!this.live()) return;
    const out = this.voice(null, 0.05);
    this.noise(out, { filter: 'bandpass', q: 1.2, freq: [[0, 520], [1, 1500]], attack: 0.03, release: 0.16, gain: 0.5 });
  }

  land(speed: number): void {
    if (!this.live()) return;
    const loud = Math.min(1, speed / 14);
    const out = this.voice(null, 0.08);
    this.tone(out, { freq: [[0, 150], [1, 52]], release: 0.22, gain: 0.1 + loud * 0.25 });
    this.noise(out, { filter: 'lowpass', freq: [[0, 900], [1, 200]], release: 0.18, gain: 0.4 + loud * 0.8 });
  }

  // ----------------------------------------------------------------- targets

  /** A dummy coming apart: a wooden knock and a crunch of straw. */
  dummyBreak(at: V3): void {
    if (!this.live()) return;
    const out = this.voice(at, 0.2);
    this.tone(out, { wave: 'triangle', freq: [[0, 320], [1, 95]], release: 0.2, gain: 0.2 });
    this.noise(out, { filter: 'bandpass', q: 0.8, freq: [[0, 2000], [1, 520]], release: 0.36, gain: 1.0 });
    this.noise(out, { source: 'crackle', rate: 0.8, filter: 'bandpass', q: 0.7, freq: 1500, drive: 3, attack: 0.01, hold: 0.1, release: 0.5, gain: 0.5 });
  }

  dummyReturn(at: V3): void {
    if (!this.live()) return;
    const out = this.voice(at, 0.15);
    this.tone(out, { freq: [[0, 300], [1, 760]], release: 0.18, gain: 0.16 });
    this.noise(out, { filter: 'bandpass', q: 1.5, freq: [[0, 900], [1, 2400]], release: 0.15, gain: 0.5 });
  }

  // ---------------------------------------------------------------- interface

  ready(): void {
    if (!this.live()) return;
    const out = this.voice(null, 0);
    this.tone(out, { wave: 'triangle', freq: 990, release: 0.13, gain: 0.1 });
    this.tone(out, { wave: 'triangle', freq: 1485, release: 0.2, gain: 0.1, delay: 0.05 });
  }

  click(): void {
    this.soon(() => {
      const out = this.voice(null, 0);
      this.tone(out, { freq: [[0, 720], [1, 940]], release: 0.07, gain: 0.12 });
    });
  }

  /** A clear three-note chime, for the menu's "Test sound" button. */
  test(): void {
    this.soon(() => {
      const out = this.voice(null, 0.15);
      [660, 880, 1320].forEach((freq, i) => {
        this.tone(out, { wave: 'triangle', freq, release: 0.32, gain: 0.26, delay: i * 0.13 });
      });
    });
  }
}
