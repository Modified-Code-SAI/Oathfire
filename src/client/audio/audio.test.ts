// Checks how the sound engine looks after itself. A browser has to make each few thousandths of a
// second of sound before it is due, and every sound left wired in adds to the work. When it could
// not keep up in a busy fight, the player heard nothing at all. Nobody can listen in a test, so
// these use a stand-in for the browser's sound system that only keeps track of what is wired to what.

import { beforeEach, describe, expect, it } from 'vitest';
import type { V3 } from '../../sim/vec';
import type { Solid } from '../view/shoulderView';
import { BOSS_CUE_KINDS, BUSY, DAZE, DETONATION_KINDS, FOCUS, FULL, GameAudio, HEIGHT, INSIDE, MASTER, MOST, REAR, SLOW_MO, THREAT, UI_SOUND_KINDS, WALLED, WIDE, crowded, keeping, kindOf, roomFor } from './audio';
import { MIX_BUS } from './mixBus';
import { OCCLUSION } from './occlusion';
import { bank } from './bank';
import { PLACES } from './ambience';

class Param {
  value = 0;
  automationRate = 'a-rate';
  /** Every level it was told to move toward, and when. */
  readonly aims: [number, number][] = [];
  setValueAtTime(): this { return this; }
  linearRampToValueAtTime(): this { return this; }
  exponentialRampToValueAtTime(): this { return this; }
  setTargetAtTime(value: number, when: number): this {
    this.aims.push([value, when]);
    return this;
  }
  cancelScheduledValues(): this { return this; }
}

class Node {
  readonly to = new Set<Node>();
  readonly gain = new Param();
  readonly frequency = new Param();
  readonly Q = new Param();
  readonly pan = new Param();
  readonly playbackRate = new Param();
  readonly threshold = new Param();
  readonly knee = new Param();
  readonly ratio = new Param();
  readonly attack = new Param();
  readonly release = new Param();
  type = '';
  loop = false;
  curve: Float32Array | null = null;
  fftSize = 256;
  buffer: { duration: number } | null = null;
  onended: (() => void) | null = null;
  /** When a source is due to fall silent, if it has been told. */
  ends = Infinity;
  started = -1;
  constructor(readonly kind: string, private readonly ctx: Chain) {}
  connect<T>(to: T): T {
    this.to.add(to as unknown as Node);
    return to;
  }
  disconnect(): void {
    this.to.clear();
  }
  start(when = 0, offset = 0): void {
    this.started = when;
    // A recording played to its end stops by itself.
    if (this.kind === 'source' && !this.loop && this.buffer) this.ends = Math.min(this.ends, when + (this.buffer.duration - offset) / (this.playbackRate.value || 1));
    this.ctx.sources.push(this);
  }
  stop(when = 0): void {
    this.ends = Math.min(this.ends, when);
  }
  getFloatTimeDomainData(): void {}
}

/** The browser's sound system, as far as wiring goes. */
class Chain {
  currentTime = 0;
  readonly sampleRate = 8000;
  readonly state = 'running';
  readonly destination = new Node('destination', this);
  readonly made: Node[] = [];
  readonly sources: Node[] = [];
  private make(kind: string): Node {
    const node = new Node(kind, this);
    this.made.push(node);
    return node;
  }
  createGain = (): Node => this.make('gain');
  createBiquadFilter = (): Node => this.make('filter');
  createStereoPanner = (): Node => this.make('panner');
  createWaveShaper = (): Node => this.make('shaper');
  createDynamicsCompressor = (): Node => this.make('compressor');
  createAnalyser = (): Node => this.make('analyser');
  createConvolver = (): Node => this.make('convolver');
  createBufferSource = (): Node => this.make('source');
  createOscillator = (): Node => this.make('source');
  createBuffer(channels: number, length: number, rate: number): { duration: number; numberOfChannels: number; getChannelData: (c: number) => Float32Array } {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { duration: length / rate, numberOfChannels: channels, getChannelData: (c) => data[c]! };
  }
  /** Moves the clock on. With `report`, every source whose time has come says that it has ended, as a browser's would. */
  pass(seconds: number, report = true): void {
    this.currentTime += seconds;
    if (!report) return;
    for (const src of this.sources.splice(0)) {
      if (src.ends <= this.currentTime) src.onended?.();
      else this.sources.push(src);
    }
  }
}

interface Inside {
  attach(ctx: unknown): void;
  offline: boolean;
  open: Set<{ kind?: string; heard?: number; input?: Node }>;
  strain: number;
  fight: Node;
}

/** A sound engine on the stand-in, and the nodes that belong to it for good. */
const engine = (): { audio: GameAudio; chain: Chain; fixed: Set<Node>; wired: () => Node[] } => {
  const chain = new Chain();
  const audio = new GameAudio();
  const inside = audio as unknown as Inside;
  inside.offline = true;
  inside.attach(chain);
  const fixed = new Set(chain.made);
  // Whatever a sound made that still leads somewhere.
  const wired = (): Node[] => chain.made.filter((n) => !fixed.has(n) && n.to.size > 0);
  return { audio, chain, fixed, wired };
};

const open = (audio: GameAudio): number => (audio as unknown as Inside).open.size;
const near: V3 = { x: 0, y: 0, z: 3 };
const far: V3 = { x: 0, y: 0, z: 60 };

beforeEach(() => {
  // One recording to hand, so that sounds made of recordings are tried as well as the made-up ones.
  const takes = (bank as unknown as { takes: Map<string, unknown[]> }).takes;
  takes.clear();
  for (const set of ['thump', 'hit_heavy', 'blast', 'slam']) takes.set(set, [{ buffer: { duration: 0.5 }, lead: 0, length: 0.5 }]);
});

describe('a finished sound', () => {
  it('is taken apart the moment it ends, with nothing of it left wired in', () => {
    const { audio, chain, wired } = engine();
    audio.bolt(near);
    audio.boltImpact(near, 'stone');
    audio.hammerFall(near, 0.25, 1, true);
    expect(audio.play('strikeLand.sunhammer', near)).toBe(true);
    expect(audio.play('weight.cinderBolt', null)).toBe(true);
    audio.confirm(false, 300);
    audio.lance(0.5, near);
    expect(open(audio)).toBeGreaterThanOrEqual(7);
    expect(wired().length).toBeGreaterThan(40);
    // Part of the way through, the short layers have gone and the long ones are still playing.
    chain.pass(0.2);
    const midway = wired().length;
    expect(midway).toBeGreaterThan(0);
    chain.pass(6);
    expect(wired().map((n) => n.kind)).toEqual([]);
    expect(open(audio)).toBe(0);
  });

  it('is taken apart all the same if the browser never says that it ended', () => {
    const { audio, chain, wired } = engine();
    audio.boltImpact(near, 'stone');
    audio.play('strikeLand.sunhammer', near);
    expect(wired().length).toBeGreaterThan(10);
    chain.pass(8, false);
    // The next sound asked for clears away what is long overdue.
    audio.play('weight.cinderBolt', null);
    expect(open(audio)).toBe(1);
    const left = wired();
    chain.pass(8);
    expect(left.length).toBeGreaterThan(0);
    expect(wired().map((n) => n.kind)).toEqual([]);
  });

  it('with no layers at all is cleared away too', () => {
    const { audio, chain, wired } = engine();
    // Nothing loaded: a sound made only of recordings that are not there, with nothing to stand in.
    (bank as unknown as { takes: Map<string, unknown[]> }).takes.clear();
    audio.synthOnly = true;
    (audio as unknown as { voice(at: V3 | null, echo: number): unknown }).voice(near, 0.2);
    expect(wired().length).toBeGreaterThan(0);
    chain.pass(2);
    audio.play('weight.cinderBolt', null);
    chain.pass(2);
    audio.play('weight.cinderBolt', null);
    chain.pass(4);
    expect(wired().map((n) => n.kind)).toEqual([]);
  });

  it('keeps a held charge wired in for as long as it is held, and no longer', () => {
    const { audio, chain, wired } = engine();
    audio.chargeStart();
    chain.pass(5);
    audio.play('weight.cinderBolt', null);
    chain.pass(5);
    // Still held after ten seconds: its way out has not been swept away.
    expect(open(audio)).toBe(1);
    expect(wired().length).toBeGreaterThan(5);
    audio.chargeStop();
    chain.pass(2);
    audio.play('weight.cinderBolt', null);
    chain.pass(4);
    expect(open(audio)).toBe(0);
  });
});

describe('a crowd of sounds', () => {
  it('never grows past what the browser can make in time, however much is asked for', () => {
    const { audio, chain, wired } = engine();
    let most = 0, played = 0, asked = 0;
    // Three seconds of five hundred sounds a second from all around: far more than any fight.
    for (let step = 0; step < 150; step++) {
      for (let i = 0; i < 10; i++) {
        const angle = (asked * 2.4) % 6.283, away = 2 + ((asked * 7) % 50);
        asked++;
        if (audio.play(asked % 3 ? 'strikeLand.sunhammer' : 'weight.cinderBolt', { x: Math.cos(angle) * away, y: 0, z: Math.sin(angle) * away })) played++;
      }
      most = Math.max(most, open(audio));
      chain.pass(0.02);
    }
    expect(asked).toBe(1500);
    expect(most).toBeLessThanOrEqual(MOST);
    // What gets through is the near and the loud, and a good many do.
    expect(played).toBeGreaterThan(100);
    expect(played).toBeLessThan(asked / 2);
    chain.pass(8);
    expect(wired().map((n) => n.kind)).toEqual([]);
  });

  it('leaves out the far and faint first, and never the player\'s own', () => {
    const { audio } = engine();
    // A fight already in full swing close by.
    for (let i = 0; i < FULL; i++) audio.play('strikeLand.sunhammer', null);
    expect(open(audio)).toBe(FULL);
    expect(audio.play('strikeLand.sunhammer', far, { gain: 0.3 })).toBe(false);
    expect(audio.play('strikeLand.sunhammer', near, { gain: 0.3 })).toBe(false);
    expect(audio.play('strikeLand.sunhammer', null)).toBe(true);
    expect(audio.play('strikeLand.sunhammer', far, { great: true })).toBe(true);
    // A sound that was left out is not written down as played, so the next one is not held back by it.
    const { audio: quiet } = engine();
    expect(quiet.play('strikeLand.sunhammer', far, { gain: 0.3 })).toBe(true);
  });
});

describe('the fight around the player', () => {
  /** The sounds of the fight now sounding that are of `kind`. */
  const sounding = (audio: GameAudio, kind: string): { heard?: number; input?: Node }[] =>
    [...(audio as unknown as Inside).open].filter((v) => v.kind === kind);
  const at = (away: number): V3 => ({ x: away, y: 0, z: 0 });

  it('tells sounds apart by kind: blows landing, feet, shots loosed, and the rest by name', () => {
    expect(kindOf('flesh.knife')).toBe('blow');
    expect(kindOf('struck.stone')).toBe('blow');
    expect(kindOf('ground.earth')).toBe('blow');
    expect(kindOf('step.grass')).toBe('feet');
    expect(kindOf('land.heavy')).toBe('feet');
    expect(kindOf('fire.cinderBolt')).toBe('shot');
    expect(kindOf('cast.meteor')).toBe('cast');
    expect(kindOf('teleport')).toBe('teleport');
  });

  it('keeps only a few of one kind at once, the nearest and loudest, and lets the faintest go', () => {
    const { audio, chain } = engine();
    const limit = FOCUS.limits.other;
    for (let i = 0; i < limit; i++) expect(audio.play('strikeLand.sunhammer', at(20 + i * 5))).toBe(true);
    expect(sounding(audio, 'strikeLand')).toHaveLength(limit);
    // Fainter than all of them: left out.
    expect(audio.play('strikeLand.sunhammer', at(60))).toBe(false);
    // Nearer than all of them: it plays, and the faintest fades out and stops soon after.
    const was = sounding(audio, 'strikeLand');
    const faintest = was.reduce((a, b) => (a.heard! <= b.heard! ? a : b));
    expect(audio.play('strikeLand.sunhammer', at(3))).toBe(true);
    const now = sounding(audio, 'strikeLand');
    expect(now).toHaveLength(limit);
    expect(now).not.toContain(faintest);
    expect(faintest.input!.gain.aims.at(-1)![0]).toBe(0);
    // Another kind has its own room.
    expect(audio.play('weight.cinderBolt', at(40))).toBe(true);
    chain.pass(1);
  });

  it('never holds back the player\'s own sounds, anything heard as their own, or the greatest blows', () => {
    const { audio } = engine();
    for (let i = 0; i < FOCUS.limits.other; i++) audio.play('strikeLand.sunhammer', at(3));
    expect(audio.play('strikeLand.sunhammer', at(50), { own: true })).toBe(true);
    expect(audio.play('strikeLand.sunhammer', at(50), { great: true })).toBe(true);
    expect(audio.play('strikeLand.sunhammer', null)).toBe(true);
    expect(sounding(audio, 'strikeLand')).toHaveLength(FOCUS.limits.other);
  });

  it('brings each new sound of a crowd in softer, so a crowd adds up to about as loud as a few', () => {
    expect(roomFor(0)).toBe(1);
    expect(roomFor(FOCUS.room - 1)).toBe(1);
    expect(roomFor(FOCUS.room)).toBeLessThan(1);
    expect(roomFor(4 * FOCUS.room)).toBeCloseTo(Math.sqrt(FOCUS.room / (4 * FOCUS.room + 1)));
    // Summed as unrelated sounds add, by power: a crowd of any size comes out near what `room` of them would make.
    const power = (n: number): number => { let p = 0; for (let c = 0; c < n; c++) p += roomFor(c) ** 2; return p; };
    expect(power(60) / power(FOCUS.room)).toBeLessThan(3);
  });

  it('dips the rest of the fight under a hit of the player\'s own that lands, deeper for a defeat, and brings it back', () => {
    const { audio, chain } = engine();
    const fight = (audio as unknown as Inside).fight.gain;
    audio.confirm(false, 300);
    expect(fight.aims[0]).toEqual([1 - FOCUS.duck.hit, chain.currentTime]);
    expect(fight.aims[1]![0]).toBe(1);
    chain.pass(1);
    audio.confirm(true, 300);
    expect(fight.aims[2]![0]).toBeCloseTo(1 - FOCUS.duck.defeat);
    // A lighter hit while the deeper dip still holds does not lift it.
    chain.pass(0.05);
    expect(0.05).toBeLessThan(FOCUS.duck.hold);
    expect(audio.confirm(false, 300)).toBe(true);
    expect(fight.aims[4]![0]).toBeCloseTo(1 - FOCUS.duck.defeat);
  });

  it('ends with a gentle squeeze and a ceiling, as `MASTER` sets them, ahead of the volume', () => {
    const chain = new Chain();
    const audio = new GameAudio();
    (audio as unknown as Inside).offline = true;
    (audio as unknown as Inside).attach(chain);
    const [glue, ceiling] = chain.made.filter((n) => n.kind === 'compressor') as [Node, Node];
    expect([glue.threshold.value, glue.knee.value, glue.ratio.value, glue.attack.value, glue.release.value]).toEqual([...MASTER.glue]);
    expect([ceiling.threshold.value, ceiling.knee.value, ceiling.ratio.value]).toEqual(MASTER.ceiling.slice(0, 3));
    expect(glue.to.has(ceiling)).toBe(true);
    const trim = [...ceiling.to][0]!;
    expect(trim.gain.value).toBeCloseTo(10 ** (MASTER.trim / 20));
  });
});

describe('the sounds of a place', () => {
  interface Held { src: Node; out: Node }
  const held = (audio: GameAudio): { loopsFor: Map<string, unknown>; loopsCtx: unknown; kept: Map<string, Held> } =>
    audio as unknown as { loopsFor: Map<string, unknown>; loopsCtx: unknown; kept: Map<string, Held> };

  it('keeps each loop going from frame to frame as the player moves, and lets go of one no longer asked for', () => {
    const { audio, chain } = engine();
    const inside = held(audio);
    inside.loopsCtx = chain;
    inside.loopsFor.set('fire', { duration: 20 });
    inside.loopsFor.set('air', { duration: 24 });
    const air = { id: 'air', loop: 'air', at: null, gain: 0.1, reach: 1 } as const;
    const fire = { id: 'fire0', loop: 'fire', at: { x: 0, y: 0, z: 4 }, gain: 0.5, reach: 2 } as const;
    audio.surround([air, fire]);
    expect(inside.kept.size).toBe(2);
    const src = inside.kept.get('fire0')!.src;
    expect(src.loop).toBe(true);
    chain.pass(0.1, false);
    audio.surround([air, { ...fire, at: { x: 0, y: 0, z: 40 } }]);
    // The same loop goes on, only quieter now that it is further off.
    expect(inside.kept.get('fire0')!.src).toBe(src);
    const aims = inside.kept.get('fire0')!.out.gain.aims;
    expect(aims.at(-1)![0]).toBeLessThan(aims.at(-2)![0] / 4);
    audio.surround([air]);
    expect(inside.kept.has('fire0')).toBe(false);
    expect(src.ends).toBeLessThan(Infinity);
    chain.pass(5);
    expect(src.to.size).toBe(0);
    expect(inside.kept.has('air')).toBe(true);
  });

  it('waits for a loop that has not been fetched yet, rather than holding up anything else', () => {
    const { audio } = engine();
    const inside = held(audio);
    audio.surround([{ id: 'river0', loop: 'river', at: { x: 0, y: 0, z: 9 }, gain: 1, reach: 7 }]);
    expect(inside.kept.size).toBe(0);
  });

  it('puts in each place\'s own echo as it is entered, building it only once', () => {
    const { audio, chain } = engine();
    // Two echoes for each place: its open air, and a room indoors.
    const echoes = (): Node[] => chain.made.filter((n) => n.kind === 'convolver');
    expect(echoes()).toHaveLength(2);
    audio.room(PLACES.bellgarth!.room);
    expect(echoes()).toHaveLength(4);
    audio.room(PLACES.bellgarth!.room);
    expect(echoes()).toHaveLength(4);
    // The old place's echoes are let go, and the new open air comes back as loud as its place says.
    expect(echoes()[0]!.to.size).toBe(0);
    expect(echoes()[1]!.to.size).toBe(0);
    const back = [...[...echoes()[2]!.to][0]!.to][0]!;
    expect(back.gain.value).toBe(PLACES.bellgarth!.room.wet);
    // The room's echo keeps more of the low end than the open air's, and comes back far louder.
    const level = [...echoes()[3]!.to][0]!;
    expect(level.gain.value).toBe(INSIDE.room.wet);
    const low = [...level.to][0]!;
    expect(low.type).toBe('highpass');
    expect(low.frequency.value).toBe(INSIDE.low);
  });
});

describe('a room indoors', () => {
  /** The share of the echo send that goes to the open air's echo, and to the room's. */
  const shares = (chain: Chain): { outer: Param; inner: Param } => {
    const echoes = chain.made.filter((n) => n.kind === 'convolver');
    const feeding = (echo: Node): Node => chain.made.find((n) => n.to.has(echo))!;
    return { outer: feeding(echoes.at(-2)!).gain, inner: feeding(echoes.at(-1)!).gain };
  };
  const last = (p: Param): number => p.aims.at(-1)?.[0] ?? p.value;

  it('is silent in the open, where only the place\'s own echo is heard', () => {
    const { chain } = engine();
    const { outer, inner } = shares(chain);
    expect(last(inner)).toBe(0);
    expect(last(outer)).toBe(1);
  });

  it('takes over from the open air\'s echo as the player goes in, and gives it back as they come out', () => {
    const { audio, chain } = engine();
    const { outer, inner } = shares(chain);
    audio.indoors(1);
    expect(last(inner)).toBeCloseTo(1);
    expect(last(outer)).toBeCloseTo(INSIDE.open);
    audio.indoors(0.5);
    expect(last(inner)).toBeCloseTo(0.5);
    expect(last(outer)).toBeCloseTo(1 - (1 - INSIDE.open) / 2);
    audio.indoors(0);
    expect(last(inner)).toBe(0);
    expect(last(outer)).toBe(1);
  });

  it('is not told again every frame while nothing changes', () => {
    const { audio, chain } = engine();
    const { inner } = shares(chain);
    for (let i = 0; i < 30; i++) audio.indoors(1);
    expect(inner.aims).toHaveLength(1);
    // Out of range is held to the ends.
    audio.indoors(4);
    expect(inner.aims).toHaveLength(1);
  });

  it('carries over into the next place: its room is ready behind the same doors', () => {
    const { audio, chain } = engine();
    audio.indoors(1);
    audio.room(PLACES.vowbridge!.room);
    const { inner } = shares(chain);
    expect(last(inner)).toBeCloseTo(1);
  });
});

describe('the rule for leaving sounds out', () => {
  it('lets everything play until it is busy', () => {
    expect(crowded(0, 0.001)).toBe(false);
    expect(crowded(BUSY, 0.001)).toBe(false);
  });

  it('raises the bar as more is sounding, so the faintest go first', () => {
    const halfway = (BUSY + FULL) / 2;
    expect(crowded(halfway, 0.1)).toBe(true);
    expect(crowded(halfway, 0.4)).toBe(false);
    expect(crowded(FULL, 0.4)).toBe(true);
    expect(crowded(FULL, 0.6)).toBe(false);
    // A sound at the player's feet is still made a little past full.
    expect(crowded(FULL + 6, 0.9)).toBe(false);
    expect(crowded(MOST - 1, 0.9)).toBe(true);
  });

  it('never weighs the player\'s own sounds, short of the most the engine will ever wire in', () => {
    expect(crowded(FULL, 0, true)).toBe(false);
    expect(crowded(MOST - 1, 0, true)).toBe(false);
    expect(crowded(MOST, 1, true)).toBe(true);
  });

  it('tightens every limit while the browser is falling behind', () => {
    expect(crowded(BUSY, 0.05, false, 0)).toBe(false);
    expect(crowded(BUSY, 0.05, false, 1)).toBe(true);
    expect(crowded(MOST / 2, 1, true, 1)).toBe(true);
    expect(crowded(MOST / 2 - 1, 1, true, 1)).toBe(false);
  });

  it('counts the browser as hard pressed while its sound clock falls behind, and lets up slowly once it keeps pace', () => {
    expect(keeping(0, 1)).toBe(0);
    expect(keeping(0, 0.98)).toBe(0);
    expect(keeping(0, 0.5)).toBe(1);
    expect(keeping(2.5, 0.2)).toBe(3);
    expect(keeping(3, 0)).toBe(3);
    expect(keeping(1, 1)).toBeCloseTo(0.8);
    let strain = 3, seconds = 0;
    while (strain > 0) {
      strain = keeping(strain, 1);
      seconds++;
    }
    expect(seconds).toBe(15);
  });
});

describe('a sound from behind a wall', () => {
  /** The pitch the way out of one sound lets through and how loud it lets it be, for a map that is walled as `clear` says. */
  const heard = (at: V3, clear: ((from: V3, to: V3) => boolean) | null): { cutoff: number; gain: number; asked: V3[] } => {
    const { audio, chain, fixed } = engine();
    const asked: V3[] = [];
    audio.clear = clear && ((from, to) => (asked.push(to), clear(from, to)));
    expect(audio.play('weight.cinderBolt', at)).toBe(true);
    const made = chain.made.filter((n) => !fixed.has(n));
    const dull = made.find((n) => n.kind === 'filter' && n.type === 'lowpass')!;
    // The way out is: what the layers feed, then the dulling, then the fade with distance, then the side it sits on.
    const fade = [...dull.to][0]!;
    return { cutoff: dull.frequency.value, gain: fade.gain.value, asked };
  };
  const there: V3 = { x: 0, y: 0, z: 12 };

  it('comes round the wall dull and soft', () => {
    const open = heard(there, () => true), walled = heard(there, () => false);
    expect(walled.cutoff).toBeCloseTo(WALLED.cutoff);
    expect(walled.cutoff).toBeLessThan(open.cutoff / 4);
    expect(walled.gain).toBeCloseTo(open.gain * WALLED.gain);
  });

  it('is only half shut away behind cover low enough to see over', () => {
    const open = heard(there, () => true);
    const cover = heard(there, (_, to) => to.y > there.y + 1);
    expect(cover.cutoff).toBeLessThan(open.cutoff);
    expect(cover.cutoff).toBeGreaterThan(WALLED.cutoff);
    expect(cover.gain).toBeCloseTo(open.gain * (1 + WALLED.gain) / 2);
  });

  it('loses its top from behind the head, so that behind is told from in front, and turns with the head', () => {
    // The ear faces -z until it is turned.
    const ahead = heard({ x: 0, y: 0, z: -12 }, () => true), behind = heard(there, () => true), beside = heard({ x: 12, y: 0, z: 0 }, () => true);
    expect(behind.cutoff).toBeCloseTo(REAR.cutoff);
    expect(ahead.cutoff).toBeGreaterThan(REAR.cutoff * 1.5);
    expect(beside.cutoff).toBeCloseTo(ahead.cutoff);
    expect(behind.gain).toBeCloseTo(ahead.gain * REAR.gain);
    // Turned round, what was behind is in front.
    const { audio, chain, fixed } = engine();
    audio.setEar(0, 0, 0, Math.PI);
    audio.play('weight.cinderBolt', there);
    const dull = chain.made.filter((n) => !fixed.has(n)).find((n) => n.kind === 'filter' && n.type === 'lowpass')!;
    expect(dull.frequency.value).toBeCloseTo(ahead.cutoff);
  });

  it('is heard in the open when the map is not known, or the sound is made right beside the ear', () => {
    const open = heard(there, () => true);
    expect(heard(there, null).cutoff).toBe(open.cutoff);
    const beside = heard({ x: 0, y: 0, z: 1 }, () => false);
    expect(beside.asked).toHaveLength(0);
    expect(beside.cutoff).toBeGreaterThan(WALLED.cutoff * 4);
  });
});

describe('a sound from above or below', () => {
  /** The colouring a sound at `at` is given at the height band, in dB, or null if none; the ear at 1.6 m. */
  const tilt = (at: V3 | null): number | null => {
    const { audio, chain, fixed } = engine();
    audio.setEar(0, 1.6, 0, 0);
    audio.play('weight.cinderBolt', at);
    const band = chain.made.filter((n) => !fixed.has(n)).find((n) => n.kind === 'filter' && n.type === 'peaking');
    if (!band) return null;
    expect(band.frequency.value).toBe(HEIGHT.band);
    // It sits between the dulling and the fade, so it is undone with them.
    expect([...band.to][0]!.kind).toBe('gain');
    return band.gain.value;
  };

  it('is brighter from overhead and duller from well below, by how steeply', () => {
    expect(tilt({ x: 0, y: 9.6, z: -0.1 })).toBeCloseTo(HEIGHT.lift);
    // A foe on a roof 4 m up and 8 m off.
    const roof = tilt({ x: 0, y: 5.6, z: -8 })!;
    expect(roof).toBeGreaterThan(1);
    expect(roof).toBeLessThan(HEIGHT.lift);
    // The street 6 m under the edge of a roof, 4 m out.
    expect(tilt({ x: 0, y: -4.4, z: -4 })).toBeLessThan(-2);
    expect(tilt({ x: 0, y: -4.4, z: -4 })).toBeGreaterThanOrEqual(HEIGHT.dip);
  });

  it('leaves alone whatever is on the same ground: feet and middles a little below the ear, and the player\'s own', () => {
    expect(tilt({ x: 0, y: 0, z: -2 })).toBeNull();
    expect(tilt({ x: 0, y: 1, z: -6 })).toBeNull();
    expect(tilt({ x: 0, y: 2.4, z: -9 })).toBeNull();
    expect(tilt(null)).toBeNull();
  });
});

describe('a stunned player', () => {
  interface Dazed { dazed: { clear: Node; dull: Node }; world: Node; master: Node; speech: Node; announcerBus: Node; bed: Node }
  it('hears the world dull with a ring in the ears, and clear again once the stun wears off', () => {
    const { audio, chain, fixed, wired } = engine();
    const inside = audio as unknown as Dazed;
    const { clear, dull } = inside.dazed;
    // Clear to begin with, the low cut silent.
    expect(clear.gain.value).toBe(1);
    expect(dull.gain.value).toBe(0);
    audio.daze(true);
    expect(clear.gain.aims.at(-1)![0]).toBe(0);
    expect(dull.gain.aims.at(-1)![0]).toBe(DAZE.gain);
    // The ring: its pitches, heard straight into the mix, not through the low cut.
    const ring = chain.made.filter((n) => !fixed.has(n) && n.kind === 'source');
    expect(ring).toHaveLength(DAZE.ring.freq.length);
    expect(chain.made.filter((n) => !fixed.has(n) && n.to.has(inside.master))).toHaveLength(1);
    // Told again while still stunned, nothing more is made.
    const made = chain.made.length;
    audio.daze(true);
    expect(chain.made.length).toBe(made);
    audio.daze(false);
    expect(clear.gain.aims.at(-1)![0]).toBe(1);
    expect(dull.gain.aims.at(-1)![0]).toBe(0);
    // And the ring is taken apart once it has died away.
    chain.pass(DAZE.ring.hold + DAZE.ring.release + 0.5);
    expect(wired()).toHaveLength(0);
  });

  it('still hears the voices and the announcer clear, and everything else dull', () => {
    const { audio } = engine();
    const inside = audio as unknown as Dazed;
    expect(inside.speech.to.has(inside.master)).toBe(true);
    expect(inside.announcerBus.to.has(inside.master)).toBe(true);
    expect(inside.bed.to.has(inside.world)).toBe(true);
    expect(inside.bed.to.has(inside.master)).toBe(false);
  });
});

describe("the player's own sounds", () => {
  const pans = (at: V3 | null, name: Parameters<GameAudio['play']>[0] = 'weight.cinderBolt'): number[] => {
    const { audio, chain, fixed } = engine();
    audio.play(name, at);
    return chain.made.filter((n) => !fixed.has(n) && n.kind === 'panner').map((n) => n.pan.value);
  };

  it('are heard wide: bright layers set to either side, the weight left in the middle', () => {
    // Two takes of the blast (bright), one of the thump (weight); the flame has no recording here.
    for (let i = 0; i < 20; i++) {
      const sides = pans(null);
      expect(sides).toHaveLength(2);
      expect(Math.sign(sides[0]!)).toBe(-Math.sign(sides[1]!));
      for (const side of sides) {
        expect(Math.abs(side)).toBeLessThanOrEqual(WIDE.spread + 1e-9);
        expect(Math.abs(side)).toBeGreaterThanOrEqual(WIDE.spread * (1 - WIDE.jitter) - 1e-9);
      }
    }
  });

  it('stay as loud as they were: a panned layer is lifted back to the power of one heard from both sides', () => {
    const { audio, chain, fixed } = engine();
    audio.play('weight.cinderBolt', null);
    const panners = chain.made.filter((n) => !fixed.has(n) && n.kind === 'panner');
    for (const pan of panners) {
      const lift = chain.made.find((n) => n.kind === 'gain' && n.to.has(pan))!;
      expect(lift.gain.value).toBeCloseTo(Math.SQRT2);
      // Equal power either side: the two sides' shares squared add up to two, as a layer heard whole from both does.
      const x = ((pan.pan.value + 1) * Math.PI) / 4;
      expect((lift.gain.value * Math.cos(x)) ** 2 + (lift.gain.value * Math.sin(x)) ** 2).toBeCloseTo(2);
    }
  });

  it('start on either side, so no side is favoured', () => {
    const { audio, chain, fixed } = engine();
    let first = 0;
    for (let i = 0; i < 40; i++) {
      const before = new Set(chain.made);
      audio.play('weight.cinderBolt', null);
      chain.pass(1);
      const made = chain.made.filter((n) => !before.has(n) && !fixed.has(n) && n.kind === 'panner');
      first += Math.sign(made[0]!.pan.value);
    }
    // As many sounds start on the left as on the right, give or take a few.
    expect(Math.abs(first)).toBeLessThanOrEqual(6);
  });

  it('are not spread when heard from a place in the world, nor the hit confirm', () => {
    // One panner: the sound's own, which sets it where it was made.
    expect(pans({ x: 6, y: 0, z: 0 })).toHaveLength(1);
    const { audio, chain, fixed } = engine();
    audio.confirm(false, 40);
    expect(chain.made.filter((n) => !fixed.has(n) && n.kind === 'panner')).toHaveLength(0);
  });

  it('leave nothing wired in once they are over', () => {
    const { audio, chain, wired } = engine();
    audio.play('weight.cinderBolt', null);
    chain.pass(5);
    expect(wired()).toHaveLength(0);
  });
});

describe('threat-priority mix, occlusion, chimes, slow-mo & procedural uiSound', () => {
  interface ThreatInside extends Inside {
    enemyBus: Node;
    enemyPresence: Node;
    allyBus: Node;
    ambientBus: Node;
    slowFilter: Node;
    slowGain: Node;
    dazed: { clear: Node; dull: Node };
    master: Node;
  }

  it('uses budgeted AudioOcclusion via audio.solid and keeps enemy ultimates semi-penetrative through walls', () => {
    const { audio, chain, fixed } = engine();
    let rayCalls = 0;
    const wall: Solid = {
      raycast: () => {
        rayCalls++;
        return { distance: 4 };
      },
    };
    audio.solid = () => wall;
    audio.beginOcclusionFrame(1000);

    // Normal sound behind a wall -> 1400 Hz cutoff and occluded gain.
    expect(audio.play('weight.cinderBolt', { x: 0, y: 0, z: 12 }, { key: 7 })).toBe(true);
    const firstMade = chain.made.filter((n) => !fixed.has(n));
    const normalDull = firstMade.find((n) => n.kind === 'filter' && n.type === 'lowpass')!;
    const normalFade = [...normalDull.to][0]!;
    expect(normalDull.frequency.value).toBeCloseTo(OCCLUSION.closedCutoff, 3);
    expect(rayCalls).toBe(2);

    // Same unit key queried in semi-penetrative mode (enemy ult) -> cached (0 extra rays), brighter & louder floor.
    const beforeUlt = new Set(chain.made);
    expect(audio.play('weight.cinderBolt', { x: 0, y: 0, z: 12 }, { key: 7, penetrative: true })).toBe(true);
    const ultMade = chain.made.filter((n) => !beforeUlt.has(n));
    const ultDull = ultMade.find((n) => n.kind === 'filter' && n.type === 'lowpass')!;
    const ultFade = [...ultDull.to][0]!;
    expect(rayCalls).toBe(2);
    expect(ultDull.frequency.value).toBeCloseTo(OCCLUSION.penetrativeCutoff, 3);
    expect(ultDull.frequency.value).toBeGreaterThan(normalDull.frequency.value * 2.5);
    expect(ultFade.gain.value).toBeGreaterThan(normalFade.gain.value);
  });

  it('separates enemy threat bus from ally/ambient buses and ducks ally & ambient -5 dB for 1.2 s on enemy ults', () => {
    const { audio, chain, fixed } = engine();
    const inside = audio as unknown as ThreatInside;
    const takes = (bank as unknown as { takes: Map<string, unknown[]> }).takes;
    for (const set of ['step_stone', 'step_grass', 'step_wood', 'leather']) {
      takes.set(set, [{ buffer: { duration: 0.2 }, lead: 0, length: 0.2 }]);
    }

    // Enemy footsteps route into enemyPresence (+4 dB highshelf) -> enemyBus with +3 dB lift.
    expect(inside.enemyPresence.type).toBe('highshelf');
    expect(inside.enemyPresence.gain.value).toBe(THREAT.enemyPresenceDb);
    expect(inside.enemyPresence.to.has(inside.enemyBus)).toBe(true);
    expect(inside.enemyBus.to.has(inside.fight)).toBe(true);
    expect(inside.allyBus.to.has(inside.fight)).toBe(true);

    const beforeEnemy = new Set(chain.made);
    audio.step({ ground: 'stone', speed: 1, at: { x: 6, y: 0, z: 0 }, gain: 0.8, side: 'enemy', key: 1 });
    const enemyPanners = chain.made.filter((n) => !beforeEnemy.has(n) && !fixed.has(n) && n.kind === 'panner');
    expect(enemyPanners.length).toBeGreaterThan(0);
    expect(enemyPanners.some((p) => p.to.has(inside.enemyPresence))).toBe(true);

    const beforeAlly = new Set(chain.made);
    audio.step({ ground: 'stone', speed: 1, at: { x: 6, y: 0, z: 0 }, gain: 0.4, side: 'ally', key: 2 });
    const allyPanners = chain.made.filter((n) => !beforeAlly.has(n) && !fixed.has(n) && n.kind === 'panner');
    expect(allyPanners.length).toBeGreaterThan(0);
    expect(allyPanners.some((p) => p.to.has(inside.allyBus))).toBe(true);

    // Enemy ultimate ducks allyBus & ambientBus by -5 dB for 1.2 s, leaving enemyBus untouched.
    audio.duckForThreat();
    const expectedGain = 10 ** (THREAT.ultDuckDb / 20);
    expect(inside.allyBus.gain.aims[0]![0]).toBeCloseTo(expectedGain, 4);
    expect(inside.allyBus.gain.aims[1]![0]).toBe(1);
    expect(inside.allyBus.gain.aims[1]![1]).toBeCloseTo(chain.currentTime + THREAT.ultDuckHold, 4);
    expect(inside.ambientBus.gain.aims[0]![0]).toBeCloseTo(expectedGain, 4);
    expect(inside.ambientBus.gain.aims[1]![0]).toBe(1);
    expect(inside.enemyBus.gain.aims).toHaveLength(0);
  });

  it('produces distinct light, crit, shield-hit, shield-break, heal-swell, and ascending multikill streak chimes', () => {
    const { audio, chain, wired } = engine();
    audio.log = new Map();

    expect(audio.confirm(false, 120, 0, 1)).toBe(true);
    chain.pass(0.1);
    expect(audio.confirm(false, 520, 0, 1, { crit: true })).toBe(true);
    expect(audio.log.get('confirm.crit')).toBe(1);

    chain.pass(0.1);
    expect(audio.confirm(false, 180, 0.9, 1)).toBe(true);
    expect(audio.log.get('confirm.shieldHit')).toBe(1);

    expect(audio.shieldBreak({ x: 4, y: 1, z: 0 }, true)).toBe(true);
    expect(audio.log.get('confirm.shieldBreak')).toBe(1);

    expect(audio.healSwell(240, null, true)).toBe(true);
    expect(audio.healSwell(240, null, true)).toBe(false); // rate-limited within 90 ms
    chain.pass(0.15);
    expect(audio.healSwell(240, null, true)).toBe(true);
    expect(audio.log.get('confirm.healSwell')).toBe(2);

    // Ascending multikill streaks: Double (2), Triple (3), Quad (4), Penta (5).
    for (const streak of [2, 3, 4, 5]) {
      chain.pass(0.5);
      expect(audio.confirm(true, 400, 0, 1, { streak })).toBe(true);
      expect(audio.log.get(`confirm.multikill.${streak}`)).toBe(1);
    }

    chain.pass(5);
    expect(wired()).toHaveLength(0);
  });

  it('applies POTG slow-mo filter smoothly and stays cleanly decoupled from daze(on)', () => {
    const { audio } = engine();
    const inside = audio as unknown as ThreatInside;
    expect(inside.slowFilter.frequency.value).toBe(SLOW_MO.openCutoff);
    expect(inside.slowGain.gain.value).toBe(1);

    audio.setSlowMo(1);
    expect(audio.slowMo).toBe(1);
    expect(inside.slowFilter.frequency.aims.at(-1)![0]).toBeCloseTo(SLOW_MO.closedCutoff, 2);
    expect(inside.slowGain.gain.aims.at(-1)![0]).toBeCloseTo(SLOW_MO.gain, 4);
    // Daze state is completely unaffected by slow-mo.
    expect(inside.dazed.clear.gain.aims).toHaveLength(0);
    expect(inside.dazed.dull.gain.aims).toHaveLength(0);

    // Toggling daze(true/false) does not disturb slow-mo.
    audio.daze(true);
    audio.daze(false);
    expect(audio.slowMo).toBe(1);
    expect(inside.slowFilter.frequency.aims.at(-1)![0]).toBeCloseTo(SLOW_MO.closedCutoff, 2);

    // Releasing slow-mo returns cutoff & gain smoothly to open.
    audio.setSlowMo(0);
    expect(audio.slowMo).toBe(0);
    expect(inside.slowFilter.frequency.aims.at(-1)![0]).toBeCloseTo(SLOW_MO.openCutoff, 2);
    expect(inside.slowGain.gain.aims.at(-1)![0]).toBeCloseTo(1, 4);
  });

  it('synthesizes all procedural zero-asset uiSound kinds cleanly through dry uiTactical into master with full cleanup', () => {
    const { audio, chain, fixed, wired } = engine();
    const inside = audio as unknown as ThreatInside;
    const mixBus = audio.getMixBus()!;
    const uiBus = mixBus.uiTactical as unknown as Node;
    expect(uiBus.to.has(inside.master)).toBe(true);
    audio.log = new Map();

    // Rate-limit check on rapid hover.
    expect(audio.uiSound('hover')).toBe(true);
    expect(audio.uiSound('hover')).toBe(false);
    chain.pass(0.1);

    for (const kind of UI_SOUND_KINDS) {
      const before = new Set(chain.made);
      expect(audio.uiSound(kind), kind).toBe(true);
      const made = chain.made.filter((n) => !before.has(n) && !fixed.has(n));
      // Synthesizes at least one source and connects directly into dry uiTactical -> master (bypassing daze/slowMo).
      expect(made.some((n) => n.kind === 'source'), `${kind} source`).toBe(true);
      expect(made.some((n) => n.to.has(uiBus)), `${kind} uiTactical route`).toBe(true);
      chain.pass(0.1);
    }

    chain.pass(3);
    expect(wired()).toHaveLength(0);
  });
});

describe('Wave 2 MixBusGraph, Detonations, Oathstep, Stagger Break, Boss Cues & Doppler Whiz-By', () => {
  it('routes uiTactical dry with zero echo for Oathstep, Stagger Break, and hit confirms', () => {
    const { audio, chain, fixed, wired } = engine();
    const mixBus = audio.getMixBus()!;
    const uiBus = mixBus.uiTactical as unknown as Node;
    const echoNode = (audio as unknown as { echo: Node }).echo;
    audio.log = new Map();

    // Oathstep routes strictly to dry uiTactical with zero echo send.
    const beforeOath = new Set(chain.made);
    expect(audio.playOathstep()).toBe(true);
    const oathMade = chain.made.filter((n) => !beforeOath.has(n) && !fixed.has(n));
    expect(oathMade.some((n) => n.to.has(uiBus))).toBe(true);
    expect(oathMade.some((n) => n.to.has(echoNode))).toBe(false);

    // Stagger Break sends dry shatter crest into uiTactical alongside spatial punch.
    const beforeStagger = new Set(chain.made);
    expect(audio.playStaggerBreak(near)).toBe(true);
    const staggerMade = chain.made.filter((n) => !beforeStagger.has(n) && !fixed.has(n));
    expect(staggerMade.some((n) => n.to.has(uiBus))).toBe(true);
    expect(audio.log.get('stagger.break')).toBe(1);

    // Hit confirm routes directly into dry uiTactical with zero echo.
    const beforeConfirm = new Set(chain.made);
    expect(audio.confirm(false, 520, 0, 1, { crit: true })).toBe(true);
    const confirmMade = chain.made.filter((n) => !beforeConfirm.has(n) && !fixed.has(n));
    expect(confirmMade.some((n) => n.to.has(uiBus))).toBe(true);
    expect(confirmMade.some((n) => n.to.has(echoNode))).toBe(false);

    chain.pass(4);
    expect(wired()).toHaveLength(0);
  });

  it('plays all 4 Oath Detonations with escalating uiTactical harmonic chimes and clean teardown', () => {
    const { audio, chain, fixed, wired } = engine();
    const mixBus = audio.getMixBus()!;
    const uiBus = mixBus.uiTactical as unknown as Node;
    audio.log = new Map();

    for (let i = 0; i < DETONATION_KINDS.length; i++) {
      const kind = DETONATION_KINDS[i]!;
      const before = new Set(chain.made);
      expect(audio.playDetonation(kind, near, i), kind).toBe(true);
      const made = chain.made.filter((n) => !before.has(n) && !fixed.has(n));
      expect(made.some((n) => n.kind === 'source'), `${kind} sources`).toBe(true);
      expect(made.some((n) => n.to.has(uiBus)), `${kind} harmonic chime on uiTactical`).toBe(true);
      expect(audio.log.get(`detonation.${kind}`)).toBe(1);
      chain.pass(0.2);
    }

    chain.pass(4);
    expect(wired()).toHaveLength(0);
  });

  it('routes all 7 Boss Cues through threatBoss and triggers -4.5 dB sidechain ducking on worldSpatial & musicAmbience', () => {
    const { audio, chain, fixed, wired } = engine();
    const mixBus = audio.getMixBus()!;
    const threatBus = mixBus.threatBoss as unknown as Node;
    audio.log = new Map();

    for (const kind of BOSS_CUE_KINDS) {
      const before = new Set(chain.made);
      expect(audio.playBossCue(kind, near), kind).toBe(true);
      const made = chain.made.filter((n) => !before.has(n) && !fixed.has(n));
      expect(made.some((n) => n.to.has(threatBus)), `${kind} threatBoss route`).toBe(true);
      expect(audio.log.get(`boss.${kind}`)).toBe(1);

      const duckState = mixBus.getThreatDuckState(chain.currentTime + 0.1);
      expect(duckState.active).toBe(true);
      expect(duckState.gain).toBeCloseTo(MIX_BUS.threatDuckGain, 4);
      chain.pass(0.35);
    }

    chain.pass(6);
    expect(wired()).toHaveLength(0);
    expect(mixBus.getThreatDuckState(chain.currentTime).active).toBe(false);
  });

  it('routes playDopplerWhizby cleanly into worldSpatial with stereo panner and full cleanup', () => {
    const { audio, chain, fixed, wired } = engine();
    const mixBus = audio.getMixBus()!;
    const worldBus = mixBus.worldSpatial as unknown as Node;
    audio.log = new Map();

    const before = new Set(chain.made);
    expect(
      audio.playDopplerWhizby({
        projectileId: 99,
        distance: 1.2,
        speed: 42,
        pan: 0.8,
        startPan: 0.3,
        endPan: 0.4,
        startRate: 1.14,
        endRate: 0.89,
        gain: 0.75,
        duration: 0.24,
        frontness: 0.4,
        closestPos: { x: 1.2, y: 1.6, z: -0.3 },
        kind: 'blade',
      }),
    ).toBe(true);

    const made = chain.made.filter((n) => !before.has(n) && !fixed.has(n));
    expect(made.some((n) => n.kind === 'panner')).toBe(true);
    expect(made.some((n) => n.to.has(worldBus))).toBe(true);
    expect(audio.log.get('doppler.whizby')).toBe(1);

    chain.pass(1.0);
    expect(wired()).toHaveLength(0);
  });
});

