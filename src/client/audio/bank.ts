// The recordings. Footsteps, blows, breaking wood and stone, cloth and armour, weather and
// creatures were all recorded from the real thing and given away free (CC0). They live in
// `public/assets/audio/<set>/<n>.mp3` and are credited in `public/assets/ART-CREDITS.md`.
//
// A set holds several takes of the same sound. The game never plays the same take twice in a
// row, and it bends the pitch a little each time, so a run across the yard never sounds like
// one footstep on repeat.

import { fetchBytes } from '../again';

/** Every set, with how many takes it holds. The order is the order they are fetched in. */
export const SETS = {
  // Underfoot. Two layers for each kind of ground, then what the hero is wearing.
  step_stone: 6, heel_stone: 6, step_grass: 6, swish_grass: 6, step_wood: 6, hollow_wood: 6,
  land: 5, gear_cloth: 4, gear_leather: 4, gear_plate: 7, cloth: 4,
  // Blows and what they land on.
  hit_flesh: 6, hit_heavy: 5, thump: 3, hit_plate: 5, hit_wood: 5, hit_stone: 5, chop: 4,
  break_wood: 5, break_rock: 5, debris: 5, blast: 6, boom: 1, body_fall: 4,
  clang: 6, knock: 4, slice: 6, draw: 3, glass: 5, ice: 3,
  bell: 3, bell_big: 1, anvil: 3, squish: 3, bone: 6, rattle: 3, drum: 3,
  // A smith's hammer on a real anvil, heavy iron slammed down, and one very big blast: the Sunhammer and the meteor.
  forge: 1, anvil_ring: 1, slam: 3, blast_big: 1,
  // Things moving through the air.
  whoosh: 5, whoosh_big: 5, rustle: 5, creak: 3, wings: 4, chain: 2,
  // Weather, fire and water.
  thunder: 3, zap: 5, fire: 2, fireball: 1, flame: 3, wind: 1, splash: 2, bubble: 1, puff: 2, quake: 1,
  // The places themselves: timber creaking, and the abbey's bells.
  timber: 2, peal: 1,
  // Creatures and voices.
  bear: 3, cat: 3, giant: 3, shade: 4, breath: 1, choir: 2, chime: 3, horn: 2,
  birds: 3, ui_hover: 3, ui_press: 3,
} as const;

export type SetName = keyof typeof SETS;

export interface Take {
  buffer: AudioBuffer;
  /** Seconds of silence at the front of the file, which the game skips. */
  lead: number;
  /** Seconds of sound after the lead. */
  length: number;
}

/** How many files are fetched at once. */
const LANES = 8;

class Bank {
  private readonly takes = new Map<SetName, Array<Take | null>>();
  private readonly bags = new Map<SetName, number[]>();
  private readonly last = new Map<SetName, number>();
  private readonly turned = new WeakMap<Take, AudioBuffer>();
  private loading: Promise<void> | null = null;
  /** How many recordings are ready to play, and how many could not be fetched or read. */
  ready = 0;
  failed = 0;
  readonly total = Object.values(SETS).reduce((sum: number, n) => sum + n, 0);

  /**
   * Fetches every recording once. Safe to call again and again: later calls wait on the first.
   * A recording that will not load is asked for twice more; one that still will not is skipped, and the game
   * falls back to a made-up sound for it.
   */
  load(ctx: BaseAudioContext, base = `${import.meta.env.BASE_URL}assets/audio/`): Promise<void> {
    if (this.loading) return this.loading;
    if (typeof fetch !== 'function') return Promise.resolve();
    const jobs: Array<[SetName, number]> = [];
    for (const set of Object.keys(SETS) as SetName[]) {
      this.takes.set(set, new Array<Take | null>(SETS[set]).fill(null));
      for (let i = 0; i < SETS[set]; i++) jobs.push([set, i]);
    }
    let next = 0;
    const lane = async (): Promise<void> => {
      while (next < jobs.length) {
        const [set, i] = jobs[next++];
        try {
          const bytes = await fetchBytes(`${base}${set}/${i + 1}.mp3`);
          const buffer = await new Promise<AudioBuffer>((resolve, reject) => {
            const result = ctx.decodeAudioData(bytes, resolve, reject);
            if (result && typeof result.then === 'function') result.then(resolve, reject);
          });
          this.takes.get(set)![i] = trimmed(buffer);
          this.ready++;
        } catch {
          this.failed++;
        }
      }
    };
    this.loading = Promise.all(Array.from({ length: LANES }, lane)).then(() => {
      if (this.failed) console.warn(`Oathfire could not load ${this.failed} of its ${this.total} recordings.`);
    });
    return this.loading;
  }

  /** True once at least one take of the set can be played. */
  has(set: SetName): boolean {
    return !!this.takes.get(set)?.some((t) => t);
  }

  /** The next take of a set: a different one from last time. `pick` asks for one take by number. */
  take(set: SetName, pick?: number): Take | null {
    const takes = this.takes.get(set);
    if (!takes) return null;
    if (pick !== undefined) return takes[pick % takes.length] ?? null;
    let bag = this.bags.get(set);
    if (!bag || bag.length === 0) {
      bag = [];
      for (let i = 0; i < takes.length; i++) if (takes[i]) bag.push(i);
      if (bag.length === 0) return null;
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      // The bag is drawn from its end. Do not start a new bag with the take that ended the last.
      const end = bag.length - 1;
      if (end > 0 && bag[end] === this.last.get(set)) [bag[0], bag[end]] = [bag[end], bag[0]];
      this.bags.set(set, bag);
    }
    const index = bag.pop()!;
    this.last.set(set, index);
    return takes[index];
  }

  /**
   * A take turned back to front, so its blow comes last: a bang played this way is a rush of air
   * that swells and stops dead. Made the first time it is asked for and kept.
   */
  backwards(take: Take): AudioBuffer {
    let buffer = this.turned.get(take);
    if (!buffer) {
      const from = take.buffer;
      const first = Math.floor(take.lead * from.sampleRate);
      const length = Math.max(1, from.length - first);
      buffer = new AudioBuffer({ length, numberOfChannels: from.numberOfChannels, sampleRate: from.sampleRate });
      for (let c = 0; c < from.numberOfChannels; c++) {
        const src = from.getChannelData(c), out = buffer.getChannelData(c);
        for (let i = 0; i < length; i++) out[i] = src[from.length - 1 - i];
      }
      this.turned.set(take, buffer);
    }
    return buffer;
  }
}

/** Finds where the sound really starts. A decoded MP3 often has a few thousandths of a second of nothing in front. */
function trimmed(buffer: AudioBuffer): Take {
  const data = buffer.getChannelData(0);
  let first = 0;
  while (first < data.length && Math.abs(data[first]) < 0.004) first++;
  if (first === data.length) first = 0;
  const lead = Math.max(0, first / buffer.sampleRate - 0.002);
  return { buffer, lead, length: buffer.duration - lead };
}

/** One bank for the whole game. The recordings outlive any one sound chain. */
export const bank = new Bank();
