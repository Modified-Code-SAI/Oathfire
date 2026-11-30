// The book of sounds. Each entry is a list of layers played together: takes from the
// recordings, shaped hiss, and plain tones. `GameAudio.play(name, where)` plays one.
//
// How they are put together:
//  - Anything with weight starts from a recording, because nothing made up sounds as real.
//  - A blow has three parts: the crack of contact, the body of it, and what falls afterwards.
//  - A shot that lands on someone is two sounds at once: the weapon's own (`flesh.knife`, a
//    blade going in) and what it landed on (`struck.plate`, `struck.flesh`, `struck.straw`).
//  - Magic keeps a made-up layer on top, so each hero's craft has its own voice: steel for the
//    warrior, a bright ring for the templar, bone and breath for the necromancer, a blade's
//    whisper for the rogue, leaf and timber for the druid, bells and voices for the cleric,
//    thunder for the shaman.
//  - Names follow what happened in the rules, so `fire.knife` is a knife being thrown and
//    `burst.avalanche` is the Avalanche landing. The director looks sounds up by those names.

import type { NoiseLayer, SampleLayer, ToneLayer } from './audio';
import type { SetName } from './bank';

export type Layer = ({ kind: 'sample' } & SampleLayer) | ({ kind: 'noise' } & NoiseLayer) | ({ kind: 'tone' } & ToneLayer);

export interface Recipe {
  layers: Layer[];
  /** How much of it the yard throws back. Leave out for a little. */
  echo?: number;
  /** Loudness of the whole sound. */
  level?: number;
  /** Least seconds between two of these, so a volley of twelve thorns is one sound. */
  gap?: number;
  /** Metres at which it can no longer be heard. Leave out for sounds that carry across the yard. */
  reach?: number;
  /** A small sound that gives way when a fight is already loud. */
  minor?: boolean;
}

/** What a walker wears or is made of, heard with every step. Bone is for the necromancer's dead. */
export type Gear = 'cloth' | 'leather' | 'plate' | 'bone';

const s = (set: SetName, gain = 1, o: Omit<SampleLayer, 'set' | 'gain'> = {}): Layer => ({ kind: 'sample', set, gain, ...o });
const n = (o: NoiseLayer): Layer => ({ kind: 'noise', ...o });
const t = (o: ToneLayer): Layer => ({ kind: 'tone', ...o });

/** A bright, held ring of several notes: the sound of holy light. */
const ring = (notes: number[], seconds: number, gain: number, delay = 0): Layer[] =>
  notes.map((freq, i) => t({ wave: i % 2 ? 'sine' : 'triangle', freq, attack: 0.012, release: seconds * (1 - i * 0.12), gain: gain / (1 + i * 0.5), delay }));

/** A breath of bright air that opens or closes. */
const shimmer = (from: number, to: number, seconds: number, gain: number, delay = 0): Layer =>
  n({ source: 'white', filter: 'bandpass', q: 2.5, freq: [[0, from], [1, to]], attack: seconds * 0.3, release: seconds * 0.7, gain, delay });

/** A low push of air felt in the chest. */
const thud = (from: number, to: number, seconds: number, gain: number, delay = 0): Layer =>
  t({ freq: [[0, from], [1, to]], drive: 1.5, release: seconds, gain, delay });

const table = {
  // ------------------------------------------------------------------ feet
  //
  // Stone is the gritty scuff of a sole with a low knock under it. Timber is a plank's knock
  // with the hollow of the deck below. Grass is blades brushing past and a soft press into the
  // turf. Bare earth is the press alone. Hay rustles.
  'step.stone': { level: 0.55, echo: 0.07, reach: 34, minor: true, layers: [s('step_stone', 0.62), s('heel_stone', 0.36, { rate: 0.96 })] },
  'step.wood': { level: 0.53, echo: 0.06, reach: 34, minor: true, layers: [s('step_wood', 0.5), s('hollow_wood', 0.4), s('creak', 0.1, { chance: 0.1, length: 0.35 })] },
  'step.grass': { level: 0.62, echo: 0.02, reach: 26, minor: true, layers: [s('swish_grass', 0.7), s('step_grass', 0.34, { lowpass: 2600 })] },
  'step.earth': { level: 0.72, echo: 0.03, reach: 28, minor: true, layers: [s('step_grass', 0.66), s('heel_stone', 0.1, { rate: 0.8, lowpass: 700 })] },
  'step.hay': { level: 0.59, echo: 0.02, reach: 26, minor: true, layers: [s('swish_grass', 0.55, { rate: 0.86 }), s('rustle', 0.5, { length: 0.32 })] },
  /** Added under the steps of anything very heavy: a bear, a giant of bone. */
  'step.heavy': { level: 0.51, echo: 0.08, reach: 38, minor: true, layers: [s('thump', 0.5, { rate: 0.8, lowpass: 900 })] },
  'gear.cloth': { echo: 0, reach: 14, minor: true, layers: [s('gear_cloth', 0.34)] },
  'gear.leather': { echo: 0, reach: 16, minor: true, layers: [s('gear_leather', 0.36)] },
  'gear.plate': { level: 0.90, echo: 0.04, reach: 24, minor: true, layers: [s('gear_plate', 0.34), s('chain', 0.12, { chance: 0.35, length: 0.3 })] },
  'gear.bone': { level: 1.84, echo: 0.03, reach: 22, minor: true, layers: [s('bone', 0.2, { rate: 1.2 }), s('rattle', 0.16, { length: 0.3, chance: 0.5 })] },
  jump: { echo: 0.03, reach: 20, minor: true, layers: [s('cloth', 0.4, { rate: 1.15, length: 0.3 }), n({ filter: 'bandpass', q: 1.2, freq: [[0, 520], [1, 1500]], attack: 0.03, release: 0.16, gain: 0.22 })] },
  'land.stone': { echo: 0.1, reach: 36, layers: [s('land', 0.75), s('heel_stone', 0.4, { rate: 0.85 }), thud(120, 48, 0.16, 0.16)] },
  'land.wood': { level: 0.64, echo: 0.1, reach: 36, layers: [s('hollow_wood', 0.7, { rate: 0.8 }), s('step_wood', 0.55, { rate: 0.88 }), s('thump', 0.3, { lowpass: 700 }), s('creak', 0.14, { chance: 0.4, length: 0.4 })] },
  'land.grass': { level: 0.78, echo: 0.03, reach: 30, layers: [s('thump', 0.42, { lowpass: 900 }), s('step_grass', 0.6, { rate: 0.82 }), s('swish_grass', 0.5, { rate: 0.9 })] },
  'land.earth': { level: 0.73, echo: 0.04, reach: 30, layers: [s('thump', 0.45, { lowpass: 1000 }), s('step_grass', 0.7, { rate: 0.8 })] },
  'land.hay': { level: 0.86, echo: 0.02, reach: 28, layers: [s('rustle', 0.7, { length: 0.5 }), s('thump', 0.3, { lowpass: 700 }), s('swish_grass', 0.5, { rate: 0.8 })] },

  // ---------------------------------------------------- what a shot strikes
  'ground.stone': { level: 1.1, echo: 0.25, layers: [s('hit_stone', 0.6), s('knock', 0.3, { rate: 0.8 }), s('debris', 0.2, { rate: 1.3, length: 0.5, delay: 0.05, chance: 0.6 })] },
  'ground.wood': { echo: 0.2, layers: [s('hit_wood', 0.65), s('knock', 0.35)] },
  'ground.grass': { level: 0.77, echo: 0.08, layers: [s('thump', 0.4, { rate: 1.1, lowpass: 1600 }), s('step_grass', 0.5, { rate: 0.8 })] },
  'ground.earth': { level: 0.72, echo: 0.1, layers: [s('thump', 0.45, { rate: 1.1, lowpass: 1800 }), s('step_grass', 0.55, { rate: 0.75 }), s('debris', 0.14, { rate: 1.4, length: 0.4, delay: 0.05, chance: 0.5 })] },
  'ground.hay': { level: 0.86, echo: 0.05, layers: [s('rustle', 0.7, { length: 0.4 }), s('thump', 0.25, { lowpass: 900 })] },

  // -------------------------------------------------- blows, where they land
  'struck.flesh': { level: 0.68, echo: 0.14, gap: 0.03, layers: [s('hit_flesh', 0.8), s('thump', 0.32, { lowpass: 900 })] },
  'struck.plate': { echo: 0.22, gap: 0.03, layers: [s('hit_plate', 0.62), s('hit_flesh', 0.5), s('clang', 0.2, { rate: 0.9, length: 0.35, chance: 0.5 })] },
  'struck.straw': { level: 1.20, echo: 0.14, gap: 0.03, layers: [s('hit_wood', 0.55), s('rustle', 0.4, { rate: 1.2, length: 0.28 }), s('thump', 0.26, { lowpass: 800 })] },
  'struck.bone': { level: 1.4, echo: 0.16, gap: 0.03, layers: [s('bone', 0.75), s('knock', 0.5, { rate: 1.2 }), s('hit_wood', 0.36, { rate: 1.35, length: 0.2 }), s('rattle', 0.2, { length: 0.4, chance: 0.5 })] },
  'struck.wood': { level: 1.52, echo: 0.16, gap: 0.03, layers: [s('hit_wood', 0.7), s('knock', 0.4, { rate: 0.8 })] },
  /** A magical ward taking the blow instead of the body behind it. */
  'struck.ward': { level: 1.64, echo: 0.2, gap: 0.03, layers: [s('hit_plate', 0.34, { rate: 1.3, length: 0.3 }), s('glass', 0.24, { rate: 1.5, length: 0.3 }), t({ wave: 'triangle', freq: [[0, 1250], [1, 940]], release: 0.14, gain: 0.07 })] },

  // ------------------------------------------- the player's own hits and hurts
  confirm: { level: 0.91, echo: 0, layers: [s('thump', 0.5, { rate: 1.3, length: 0.14 }), s('hit_flesh', 0.3, { rate: 1.15, length: 0.16, highpass: 300 })] },
  'confirm.ward': { level: 0.89, echo: 0, layers: [s('hit_plate', 0.34, { rate: 1.25, length: 0.22 }), s('thump', 0.3, { rate: 1.1, length: 0.12, lowpass: 1200 })] },
  'confirm.kill': { level: 0.71, echo: 0.12, layers: [s('hit_heavy', 0.62), s('thump', 0.5, { rate: 0.85 }), s('bell', 0.16, { rate: 1.5, pick: 0, length: 0.7 }), thud(140, 46, 0.3, 0.22)] },
  hurt: { level: 0.82, echo: 0, layers: [s('hit_flesh', 0.6, { lowpass: 3200 }), s('thump', 0.5, { rate: 0.9, lowpass: 700 }), thud(105, 44, 0.2, 0.26)] },
  'hurt.ward': { level: 1.23, echo: 0, layers: [s('hit_plate', 0.36, { rate: 1.2, length: 0.3 }), s('glass', 0.2, { rate: 1.6, length: 0.25 }), s('thump', 0.26, { lowpass: 700 })] },

  // -------------------------------------------------------- falling and rising
  'death.cloth': { level: 1.08, echo: 0.2, layers: [s('body_fall', 0.9), s('hit_heavy', 0.4, { lowpass: 2400 }), s('cloth', 0.5, { delay: 0.12 }), s('gear_cloth', 0.4, { delay: 0.3 })] },
  'death.leather': { echo: 0.2, layers: [s('body_fall', 0.9), s('hit_heavy', 0.4, { lowpass: 2400 }), s('gear_leather', 0.6, { delay: 0.14 }), s('cloth', 0.4, { delay: 0.28 })] },
  'death.plate': { level: 1.09, echo: 0.28, layers: [s('body_fall', 0.9), s('hit_heavy', 0.4, { lowpass: 2400 }), s('hit_plate', 0.55, { delay: 0.16, rate: 0.85 }), s('gear_plate', 0.7, { delay: 0.2 }), s('clang', 0.3, { delay: 0.34, rate: 0.8 })] },
  /** The player's own fall: the world drops away. */
  'death.me': { level: 0.71, echo: 0.3, layers: [s('body_fall', 0.8, { lowpass: 2600 }), s('boom', 0.5, { rate: 0.8, lowpass: 500 }), s('bell_big', 0.2, { rate: 0.6, lowpass: 1400 }), n({ source: 'brown', filter: 'lowpass', freq: [[0, 700], [1, 90]], attack: 0.02, hold: 0.2, release: 1.6, gain: 0.5 }), thud(90, 30, 1.1, 0.34)] },
  'respawn.me': { level: 0.86, echo: 0.25, layers: [s('chime', 0.4, { pick: 1, length: 1.4 }), s('whoosh', 0.4, { rate: 0.8 }), s('cloth', 0.36, { delay: 0.1 }), shimmer(700, 3600, 0.6, 0.5)] },
  respawn: { level: 0.86, echo: 0.2, reach: 30, minor: true, layers: [s('puff', 0.34, { rate: 1.2 }), s('cloth', 0.3)] },
  'break.dummy': { level: 1.21, echo: 0.25, layers: [s('break_wood', 0.8), s('hit_wood', 0.6, { rate: 0.85 }), s('rustle', 0.6, { delay: 0.04 }), s('debris', 0.22, { rate: 1.3, delay: 0.2, length: 0.7 })] },
  'return.dummy': { level: 1.25, echo: 0.15, layers: [s('creak', 0.4, { length: 0.5 }), s('knock', 0.5, { delay: 0.1 }), s('rustle', 0.3, { length: 0.3 })] },

  // ---------------------------------------------------- things done to a hero
  'frozen.frostRing': { level: 1.5, echo: 0.3, gap: 0.05, layers: [s('ice', 0.5, { pick: 2, length: 1.3 }), s('ice', 0.5, { pick: 0 }), s('glass', 0.24, { rate: 1.5, length: 0.35, delay: 0.03 })] },
  'frozen.snaringRoots': { echo: 0.15, gap: 0.05, layers: [s('creak', 0.6, { rate: 0.9 }), s('rustle', 0.5), s('hit_wood', 0.3, { rate: 0.8, delay: 0.08 })] },
  stun: { level: 0.90, echo: 0.2, gap: 0.05, layers: [s('hit_heavy', 0.5), s('anvil', 0.24, { rate: 0.7, length: 0.8 }), s('bell_big', 0.2, { rate: 1.5, length: 0.9 })] },
  knock: { level: 0.86, echo: 0.12, gap: 0.05, layers: [s('whoosh', 0.55, { rate: 0.85 }), s('thump', 0.4)] },
  cleanse: { level: 1.19, echo: 0.25, gap: 0.1, layers: [s('chime', 0.34, { pick: 1, length: 0.8 }), s('splash', 0.18, { length: 0.5, rate: 1.3 }), s('puff', 0.3, { rate: 1.4 })] },
  heal: { level: 1.18, echo: 0.2, gap: 0.35, reach: 30, minor: true, layers: [s('chime', 0.22, { pick: 2, length: 0.6, rate: 1.2 }), t({ wave: 'triangle', freq: [[0, 660], [1, 990]], attack: 0.03, release: 0.3, gain: 0.05 })] },
  ward: { level: 1.19, echo: 0.2, gap: 0.25, reach: 30, minor: true, layers: [s('cloth', 0.26, { length: 0.3 }), s('bell', 0.14, { rate: 1.8, length: 0.45 }), t({ wave: 'triangle', freq: [[0, 420], [1, 840]], attack: 0.04, release: 0.2, gain: 0.06 })] },
  /** A hit that did nothing: the dull ting of something that cannot be hurt. */
  immune: { level: 1.42, echo: 0.2, gap: 0.08, layers: [s('anvil', 0.3, { rate: 1.35, length: 0.3 }), s('knock', 0.3, { rate: 0.7 })] },
  /** An aimed ability with nobody to use it on. */
  noTarget: { level: 1.28, echo: 0, gap: 0.2, layers: [s('knock', 0.26, { rate: 0.62, length: 0.16 }), t({ freq: [[0, 180], [1, 140]], release: 0.09, gain: 0.07 })] },
  /** Told to the player when the rogue's Killing Mark is put on them. */
  marked: { level: 0.92, echo: 0.3, layers: [s('bell_big', 0.34, { rate: 0.7, length: 2.2 }), s('shade', 0.3, { length: 1.2, rate: 0.9 }), thud(70, 40, 0.8, 0.2)] },

  // ----------------------------------------------- weight under Sorcha's spells
  'weight.cinderBolt': { echo: 0.3, layers: [s('blast', 0.42, { rate: 1.35, length: 0.55 }), s('thump', 0.4, { rate: 0.9, lowpass: 900 })] },
  'weight.flameLance': { echo: 0.35, layers: [s('blast', 0.5, { rate: 1.15, length: 0.7 }), s('fire', 0.4, { length: 0.9, attack: 0.02 })] },
  'weight.cinderfall': { echo: 0.6, layers: [s('blast', 1, { rate: 0.72 }), s('boom', 0.9), s('break_rock', 0.7, { delay: 0.05, rate: 0.85 }), s('quake', 0.5, { attack: 0.05 }), s('debris', 0.55, { delay: 0.35 }), s('debris', 0.4, { delay: 0.8, rate: 0.85 }), s('fire', 0.4, { delay: 0.3, attack: 0.3, length: 2 })] },

  // -------------------------------------------------- Sorcha's other forms
  //
  // Stand-ins as well. Fire here is a recording of a blaze with shaped hiss over it, in the
  // manner of her standard spells.
  /** One sound for the three bolts of a volley: three quick spits of flame. */
  'fire.sparkFan': { level: 0.7, echo: 0.12, gap: 0.12, layers: [s('puff', 0.4, { rate: 1.5, length: 0.3 }), n({ filter: 'lowpass', freq: [[0, 3000], [1, 420]], attack: 0.008, release: 0.14, gain: 1.1 }), n({ filter: 'lowpass', freq: [[0, 3400], [1, 460]], attack: 0.008, release: 0.14, gain: 0.9, delay: 0.035 }), n({ filter: 'lowpass', freq: [[0, 2700], [1, 400]], attack: 0.008, release: 0.16, gain: 0.9, delay: 0.07 }), n({ source: 'crackle', filter: 'highpass', freq: 2200, drive: 3, attack: 0.01, hold: 0.06, release: 0.3, gain: 0.26 }), thud(170, 70, 0.12, 0.14)] },
  'impact.sparkFan': { level: 1.5, echo: 0.2, gap: 0.03, layers: [s('blast', 0.26, { rate: 1.8, length: 0.3 }), s('thump', 0.26, { rate: 1.2, lowpass: 1000 }), n({ source: 'crackle', filter: 'bandpass', q: 0.8, freq: 2800, drive: 3, attack: 0.01, hold: 0.05, release: 0.3, gain: 0.3 })] },
  'flesh.sparkFan': { level: 0.8, echo: 0.15, gap: 0.03, layers: [s('blast', 0.2, { rate: 2, length: 0.2 }), s('puff', 0.3, { rate: 1.6, length: 0.25 }), n({ source: 'white', filter: 'highpass', freq: 3400, attack: 0.005, release: 0.16, gain: 0.2 })] },
  /** The Searing Sweep catching: a crack, and the jet opening. */
  'channel.searingSweep': { level: 0.8, echo: 0.2, layers: [n({ source: 'white', filter: 'highpass', freq: 2400, release: 0.06, gain: 0.5 }), s('fire', 0.5, { length: 0.5, attack: 0.02, rate: 1.3 }), n({ filter: 'bandpass', q: 0.8, freq: [[0, 900], [1, 3200]], attack: 0.08, release: 0.2, gain: 1 })] },
  /** One breath of the beam, played with each of its pulses, so it is heard exactly as long as it burns. */
  'ray.searingSweep': { level: 0.5, echo: 0.1, gap: 0.08, layers: [n({ source: 'white', filter: 'bandpass', q: 0.7, freq: [[0, 3600], [1, 3000]], attack: 0.03, release: 0.14, gain: 0.8 }), n({ source: 'brown', filter: 'lowpass', freq: 900, drive: 2, attack: 0.03, release: 0.14, gain: 0.4 }), s('fire', 0.3, { length: 0.2, attack: 0.03, rate: 1.4 }), n({ source: 'crackle', filter: 'highpass', freq: 2600, drive: 3, attack: 0.02, release: 0.12, gain: 0.14 })] },
  'struck.searingSweep': { level: 0.7, echo: 0.1, gap: 0.09, layers: [n({ source: 'white', filter: 'highpass', freq: 4200, attack: 0.004, release: 0.12, gain: 0.3 }), s('puff', 0.26, { rate: 1.7, length: 0.2 })] },
  'channelEnd.searingSweep': { level: 0.7, echo: 0.2, layers: [s('puff', 0.4, { rate: 1.1 }), n({ filter: 'lowpass', freq: [[0, 2600], [1, 300]], attack: 0.01, release: 0.4, gain: 0.7 })] },
  /** A ball of frost lobbed underhand. Its landing is the Frost Ring's own sound. */
  'fire.thrownRing': { level: 0.9, echo: 0.2, layers: [s('whoosh', 0.6, { rate: 0.9 }), s('ice', 0.3, { pick: 1, length: 0.5, rate: 1.3 }), s('cloth', 0.3), shimmer(2600, 6200, 0.35, 0.3)] },
  'impact.thrownRing': { level: 1.1, echo: 0.25, layers: [s('ice', 0.5, { pick: 0, length: 0.6 }), s('glass', 0.36, { rate: 1.3, length: 0.4 })] },
  'flesh.thrownRing': { level: 1.1, echo: 0.2, layers: [s('ice', 0.5, { pick: 0, length: 0.6 }), s('glass', 0.3, { rate: 1.4, length: 0.3 }), s('thump', 0.3, { lowpass: 900 })] },
  /** The spot she left, smouldering before it goes up. */
  'strikeCall.scorchedExit': { level: 0.8, echo: 0.15, reach: 40, layers: [s('fire', 0.4, { length: 0.5, attack: 0.2, rate: 1.2 }), n({ source: 'crackle', filter: 'highpass', freq: 2000, drive: 3, attack: 0.3, swell: true, release: 0.1, gain: 0.4 }), n({ filter: 'bandpass', q: 1.2, freq: [[0, 500], [1, 2200]], attack: 0.4, swell: true, release: 0.05, gain: 0.9 })] },
  'strikeLand.scorchedExit': { level: 0.9, echo: 0.35, layers: [s('blast', 0.6, { rate: 1.15, length: 0.7 }), s('fire', 0.5, { length: 1, attack: 0.02 }), s('thump', 0.5, { rate: 0.85, lowpass: 900 }), n({ filter: 'lowpass', freq: [[0, 4200], [1, 260]], drive: 2.5, attack: 0.004, release: 0.6, gain: 0.5 }), thud(125, 44, 0.35, 0.3)] },
  /** The sky opening over the circle she marked. */
  'zone.emberRain': { level: 0.9, echo: 0.5, layers: [s('whoosh_big', 0.7, { rate: 0.7 }), s('wind', 0.5, { length: 2, attack: 0.2 }), s('fire', 0.5, { length: 2, attack: 0.3 }), s('thunder', 0.3, { rate: 0.8, length: 1.6, lowpass: 1400 }), n({ filter: 'bandpass', q: 1.4, freq: [[0, 380], [1, 2600]], attack: 0.5, swell: true, release: 0.4, gain: 1.4 })] },
  /** One small meteor on its way down. */
  'strikeCall.ember': { level: 0.22, echo: 0.2, gap: 0.1, layers: [n({ source: 'white', filter: 'bandpass', q: 9, freq: [[0, 3200], [1, 700]], attack: 0.7, swell: true, release: 0.06, gain: 3 }), n({ source: 'brown', filter: 'lowpass', freq: [[0, 300], [1, 1400]], drive: 2, attack: 0.7, swell: true, release: 0.08, gain: 0.5 })] },
  'strikeLand.ember': { level: 0.6, echo: 0.4, gap: 0.06, layers: [s('blast', 0.6, { rate: 1.1, length: 0.7 }), s('thump', 0.5, { rate: 0.85, lowpass: 900 }), s('debris', 0.24, { delay: 0.1, length: 0.6, rate: 1.2, chance: 0.6 }), n({ source: 'crackle', filter: 'bandpass', q: 0.7, freq: 2400, drive: 3, attack: 0.02, hold: 0.1, release: 0.6, gain: 0.3, delay: 0.03 }), thud(120, 40, 0.4, 0.34)] },
  // -------------------------------------------------- Sorcha's third forms
  //
  // Stand-ins once more, made the same way.
  /** A slower, heavier gout than the Cinder Bolt: more body and less snap. */
  'fire.lingeringCinder': { level: 0.75, echo: 0.14, layers: [s('puff', 0.5, { rate: 0.9, length: 0.4 }), s('fire', 0.3, { length: 0.4, attack: 0.02, rate: 0.9 }), n({ filter: 'lowpass', freq: [[0, 2000], [1, 300]], attack: 0.015, release: 0.36, gain: 1.4 }), n({ source: 'crackle', filter: 'highpass', freq: 1600, drive: 3, attack: 0.01, hold: 0.1, release: 0.5, gain: 0.3 }), thud(130, 50, 0.22, 0.24)] },
  /** It bursts wet, like thrown oil, and what it spilled catches. */
  'impact.lingeringCinder': { level: 1.2, echo: 0.2, layers: [s('blast', 0.3, { rate: 1.4, length: 0.4 }), s('splash', 0.2, { rate: 0.8, length: 0.4, lowpass: 1800 }), s('fire', 0.4, { length: 0.8, attack: 0.02 }), n({ source: 'crackle', filter: 'highpass', freq: 1800, drive: 3, attack: 0.02, hold: 0.2, release: 0.7, gain: 0.3 })] },
  'flesh.lingeringCinder': { level: 0.85, echo: 0.15, layers: [s('blast', 0.26, { rate: 1.6, length: 0.3 }), s('puff', 0.36, { rate: 1.2, length: 0.3 }), s('fire', 0.3, { length: 0.5, attack: 0.02 })] },
  /** The ground it leaves burning. */
  'zone.cinderPatch': { level: 0.6, echo: 0.15, gap: 0.4, reach: 40, layers: [s('fire', 0.6, { length: 2.4, attack: 0.15 }), n({ source: 'crackle', filter: 'highpass', freq: 1800, drive: 3, attack: 0.2, hold: 1.4, release: 0.8, gain: 0.22 })] },
  /** One lick of that fire on whoever stands in it. */
  'struck.cinderPatch': { level: 0.6, echo: 0.08, gap: 0.2, reach: 30, layers: [n({ source: 'white', filter: 'highpass', freq: 3800, attack: 0.005, release: 0.14, gain: 0.26 }), s('puff', 0.22, { rate: 1.8, length: 0.2 })] },
  /** The Ricochet Lance turning off a wall: stone cracked, and a bright ring as the beam leaves it. */
  'bounce.ricochetLance': { echo: 0.3, layers: [s('hit_stone', 0.5, { rate: 1.2 }), s('glass', 0.2, { rate: 1.6, length: 0.25 }), s('blast', 0.3, { rate: 1.7, length: 0.3 }), t({ wave: 'triangle', freq: [[0, 2400], [1, 900]], release: 0.16, gain: 0.1 }), n({ source: 'crackle', filter: 'highpass', freq: 2400, drive: 3, attack: 0.005, hold: 0.04, release: 0.3, gain: 0.3 })] },
  /** The sweep of her arm before the ice comes up. */
  'cast.rimewall': { level: 0.8, echo: 0.2, layers: [s('whoosh', 0.5, { rate: 0.8 }), s('cloth', 0.3), shimmer(1800, 5600, 0.4, 0.3)] },
  /** A wall of ice thrown up out of the ground. */
  'barrier.rimewall': { level: 0.9, echo: 0.3, layers: [s('ice', 0.6, { pick: 2, length: 1.2 }), s('ice', 0.5, { pick: 0, delay: 0.08 }), s('break_rock', 0.3, { rate: 1.3, length: 0.5 }), s('glass', 0.2, { rate: 1.2, length: 0.4, delay: 0.15 }), thud(140, 60, 0.3, 0.2)] },
  'barrierHit.rimewall': { level: 1.6, echo: 0.25, gap: 0.04, layers: [s('ice', 0.5, { pick: 0, length: 0.4 }), s('glass', 0.3, { rate: 1.3, length: 0.3 }), s('knock', 0.3, { rate: 1.1 })] },
  /** Its time run out: it slumps and trickles away. */
  'barrierEnd.rimewall': { level: 1.1, echo: 0.2, layers: [s('ice', 0.4, { pick: 1, length: 0.8 }), s('splash', 0.24, { length: 0.6, rate: 1.1, delay: 0.1 }), s('debris', 0.16, { rate: 1.5, length: 0.5, delay: 0.1 })] },
  'barrierBreak.rimewall': { level: 1.5, echo: 0.35, layers: [s('glass', 0.7, { rate: 0.9 }), s('ice', 0.7, { pick: 0 }), s('break_rock', 0.4, { rate: 1.4, length: 0.6 }), s('debris', 0.3, { rate: 1.5, delay: 0.12, length: 0.7 })] },
  /** She goes up as fire: a rush of flame rising, then the whistle of it coming back down. */
  'strikeCall.starfallRide': { level: 0.9, echo: 0.4, layers: [s('whoosh_big', 0.8, { rate: 0.8 }), s('fire', 0.6, { length: 1.1, attack: 0.03 }), n({ filter: 'bandpass', q: 1.4, freq: [[0, 500], [1, 3600]], attack: 0.35, swell: true, release: 0.2, gain: 1.6 }), n({ source: 'white', filter: 'bandpass', q: 12, freq: [[0, 900], [0.4, 4200], [1, 600]], attack: 1.0, swell: true, release: 0.06, gain: 4 }), n({ source: 'crackle', filter: 'highpass', freq: 2000, drive: 3, attack: 0.05, hold: 0.6, release: 0.4, gain: 0.3 })] },
  /** And she lands. Smaller than Cinderfall, but it is a whole person arriving as a meteor. */
  'strikeLand.starfallRide': { echo: 0.5, layers: [s('blast', 0.9, { rate: 0.85 }), s('boom', 0.6), s('break_rock', 0.5, { delay: 0.04, rate: 0.9 }), s('fire', 0.5, { length: 1.4, attack: 0.02 }), s('debris', 0.4, { delay: 0.25 }), n({ filter: 'lowpass', freq: [[0, 4800], [1, 200]], drive: 2.5, attack: 0.004, hold: 0.05, release: 1.1, gain: 0.6 }), thud(100, 30, 0.7, 0.4)] },

  // ---------------------------------------------------------------- warrior
  'fire.hurledAxe': { level: 0.80, echo: 0.15, layers: [s('whoosh_big', 0.7, { rate: 0.95, length: 0.6 }), s('gear_plate', 0.34), thud(95, 50, 0.12, 0.12)] },
  'impact.hurledAxe': { level: 1.3, echo: 0.25, layers: [s('chop', 0.8), s('hit_wood', 0.4, { rate: 0.8 }), s('knock', 0.4, { rate: 0.8 })] },
  'flesh.hurledAxe': { level: 0.87, echo: 0.2, layers: [s('chop', 0.7, { rate: 0.9 }), s('hit_heavy', 0.4, { lowpass: 2000 })] },
  'barrier.towerShield': { echo: 0.2, layers: [s('hit_plate', 0.5, { rate: 0.8 }), s('hit_wood', 0.4, { rate: 0.75 }), s('gear_plate', 0.5, { delay: 0.04 }), s('clang', 0.22, { rate: 0.7, delay: 0.02 })] },
  'barrierHit.towerShield': { echo: 0.25, gap: 0.04, layers: [s('hit_plate', 0.75), s('hit_wood', 0.45, { rate: 0.8 }), s('clang', 0.24, { chance: 0.6, length: 0.4 })] },
  'barrierEnd.towerShield': { level: 0.92, echo: 0.1, layers: [s('gear_plate', 0.5), s('cloth', 0.3), s('knock', 0.3, { rate: 0.7, delay: 0.06 })] },
  'barrierBreak.towerShield': { level: 1.22, echo: 0.35, layers: [s('clang', 0.8, { rate: 0.75 }), s('break_wood', 0.7), s('hit_plate', 0.7, { rate: 0.7 }), s('debris', 0.3, { delay: 0.15, length: 0.8 })] },
  'burst.rallyingRoar': { level: 0.74, echo: 0.5, layers: [s('horn', 0.7, { pick: 0 }), s('drum', 0.9, { rate: 0.8 }), s('drum', 0.7, { delay: 0.17, rate: 0.7 }), s('gear_plate', 0.4), n({ source: 'brown', filter: 'lowpass', freq: [[0, 900], [1, 200]], attack: 0.03, hold: 0.1, release: 0.5, gain: 0.5 })] },
  'cast.bullRush': { level: 0.74, echo: 0.2, layers: [s('whoosh_big', 0.8, { rate: 0.85 }), s('gear_plate', 0.6), s('gear_plate', 0.5, { delay: 0.14 }), s('step_stone', 0.5, { rate: 0.8 }), n({ source: 'brown', filter: 'lowpass', freq: [[0, 300], [1, 800]], attack: 0.2, release: 0.25, gain: 0.5 })] },
  'struck.bullRush': { level: 0.58, echo: 0.3, layers: [s('hit_plate', 0.9, { rate: 0.85 }), s('hit_heavy', 0.9), s('thump', 0.7, { rate: 0.8 }), thud(130, 40, 0.3, 0.3)] },
  'cast.avalanche': { level: 0.81, echo: 0.2, layers: [s('whoosh_big', 0.9, { rate: 0.75 }), s('gear_plate', 0.5), s('step_stone', 0.5, { rate: 0.75 })] },
  'burst.avalanche': { echo: 0.55, layers: [s('blast', 0.7, { rate: 0.75, length: 1 }), s('break_rock', 0.85), s('hit_plate', 0.45, { rate: 0.7 }), s('quake', 0.6, { length: 1.6 }), s('debris', 0.45, { delay: 0.25 }), thud(72, 26, 0.9, 0.4)] },

  // ------------------------------------------ the warrior's other forms
  //
  // Stand-ins put together from the recordings already here, so every form can be heard. They
  // follow the same plan as the standard kit: steel and timber, with weight under it.
  /** The Returning Axe is thrown flat and fast, so it sings rather than tumbles. */
  'fire.returningAxe': { level: 0.8, echo: 0.15, layers: [s('whoosh_big', 0.6, { rate: 1.2, length: 0.5 }), s('whoosh', 0.4, { rate: 1.5, delay: 0.08, length: 0.3 }), s('draw', 0.26, { rate: 0.9, length: 0.3 }), s('gear_plate', 0.3)] },
  'impact.returningAxe': { level: 1.2, echo: 0.25, layers: [s('chop', 0.7, { rate: 1.1 }), s('clang', 0.24, { rate: 1.2, length: 0.3 }), s('knock', 0.36, { rate: 0.9 })] },
  'flesh.returningAxe': { level: 0.85, echo: 0.2, gap: 0.03, layers: [s('chop', 0.6), s('slice', 0.4, { rate: 0.85 }), s('hit_heavy', 0.3, { lowpass: 2000 })] },
  /** The axe slapping back into a gauntlet. */
  'catch.returningAxe': { level: 0.9, echo: 0.1, reach: 30, layers: [s('hit_plate', 0.4, { rate: 1.15, length: 0.25 }), s('knock', 0.4, { rate: 0.8 }), s('gear_plate', 0.36, { delay: 0.03 }), s('whoosh', 0.3, { rate: 1.4, length: 0.15 })] },
  'cast.plantedShield': { level: 0.8, echo: 0.15, layers: [s('whoosh_big', 0.5, { rate: 0.9, length: 0.4 }), s('gear_plate', 0.5)] },
  /** Driven into the ground: the foot of it bites, then the whole board shudders. */
  'barrier.plantedShield': { level: 0.6, echo: 0.25, layers: [s('hit_stone', 0.5, { rate: 0.8 }), s('hit_wood', 0.6, { rate: 0.7 }), s('hit_plate', 0.4, { rate: 0.75, delay: 0.02 }), s('thump', 0.5, { rate: 0.8 }), s('debris', 0.2, { delay: 0.1, length: 0.5, rate: 1.2 })] },
  'barrierHit.plantedShield': { echo: 0.25, gap: 0.04, layers: [s('hit_plate', 0.7), s('hit_wood', 0.5, { rate: 0.75 }), s('clang', 0.2, { chance: 0.5, length: 0.4 })] },
  'barrierEnd.plantedShield': { level: 0.6, echo: 0.15, layers: [s('creak', 0.4, { length: 0.4 }), s('hit_wood', 0.4, { rate: 0.7, delay: 0.12 }), s('gear_plate', 0.36, { delay: 0.14 })] },
  'barrierBreak.plantedShield': { level: 1.22, echo: 0.35, layers: [s('clang', 0.8, { rate: 0.75 }), s('break_wood', 0.7), s('hit_plate', 0.7, { rate: 0.7 }), s('debris', 0.3, { delay: 0.15, length: 0.8 })] },
  /** A roar meant to frighten: no horn in it, only the voice, the drum of it in the chest and the air it throws. */
  'burst.dreadRoar': { level: 0.74, echo: 0.5, layers: [s('giant', 0.7, { rate: 1.25, length: 1.2 }), s('bear', 0.4, { rate: 0.8, length: 1 }), s('drum', 0.8, { rate: 0.6 }), s('whoosh_big', 0.6, { rate: 0.8 }), s('gear_plate', 0.3), n({ source: 'brown', filter: 'lowpass', freq: [[0, 1200], [1, 160]], attack: 0.02, hold: 0.12, release: 0.6, gain: 0.6 }), thud(110, 36, 0.5, 0.3)] },
  'cast.breakthrough': { level: 0.74, echo: 0.2, layers: [s('whoosh_big', 0.8, { rate: 0.75 }), s('gear_plate', 0.6), s('gear_plate', 0.5, { delay: 0.12 }), s('chain', 0.3, { delay: 0.06, length: 0.4 }), s('step_stone', 0.5, { rate: 0.75 }), s('step_stone', 0.4, { rate: 0.8, delay: 0.16 })] },
  'struck.breakthrough': { level: 0.62, echo: 0.25, gap: 0.04, layers: [s('hit_plate', 0.8, { rate: 0.9 }), s('hit_heavy', 0.7), s('thump', 0.5, { rate: 0.85 })] },
  /** The long swing before the ground opens. */
  'cast.riftcleave': { level: 0.85, echo: 0.25, layers: [s('whoosh_big', 0.9, { rate: 0.65 }), s('draw', 0.4, { rate: 0.6 }), s('gear_plate', 0.5), s('horn', 0.2, { pick: 1, length: 0.7, rate: 0.8 })] },
  /** The axe bites, and the crack starts to run. */
  'strikeCall.riftcleave': { level: 0.9, echo: 0.35, layers: [s('chop', 0.8, { rate: 0.75 }), s('hit_stone', 0.7, { rate: 0.8 }), s('quake', 0.5, { length: 0.8, attack: 0.05 }), s('break_rock', 0.3, { rate: 1.3, delay: 0.1, length: 0.5 })] },
  'strikeLand.riftcleave': { echo: 0.55, layers: [s('break_rock', 0.9), s('break_rock', 0.6, { delay: 0.09, rate: 0.8 }), s('blast', 0.5, { rate: 0.7, length: 0.9 }), s('quake', 0.6, { length: 1.5 }), s('debris', 0.5, { delay: 0.2 }), s('debris', 0.3, { delay: 0.5, rate: 0.85 }), thud(78, 26, 0.9, 0.4)] },
  // ------------------------------------------- the warrior's third forms
  /** A hatchet is half the weight of the axe: a quick flick and a thin whistle. Each of the pair is heard, since the rhythm is the point. */
  'fire.hatchet': { level: 1.1, echo: 0.12, gap: 0.05, layers: [s('whoosh', 0.6, { rate: 1.35, length: 0.3 }), s('draw', 0.2, { rate: 1.3, length: 0.2 }), s('gear_plate', 0.2)] },
  'impact.hatchet': { level: 1.1, echo: 0.2, gap: 0.03, layers: [s('chop', 0.6, { rate: 1.3 }), s('knock', 0.36, { rate: 1.15 })] },
  'flesh.hatchet': { level: 0.64, echo: 0.15, gap: 0.03, layers: [s('chop', 0.5, { rate: 1.25 }), s('slice', 0.36, { rate: 1.1 }), s('hit_flesh', 0.3)] },
  /** Setting himself: plates locking, a breath let out, and the ring of struck iron. */
  'cast.ironhide': { level: 0.68, echo: 0.2, layers: [s('gear_plate', 0.6), s('hit_plate', 0.5, { rate: 0.7 }), s('anvil', 0.3, { rate: 0.6, length: 0.8 }), s('chain', 0.3, { length: 0.4, delay: 0.05 }), s('breath', 0.3, { rate: 0.8, length: 0.5 }), thud(110, 50, 0.3, 0.24)] },
  /** A marching call: the horn's other note, and a drum to walk to. */
  'burst.marchingRoar': { level: 0.88, echo: 0.5, layers: [s('horn', 0.7, { pick: 1 }), s('drum', 0.8, { rate: 0.9 }), s('drum', 0.7, { delay: 0.22, rate: 0.9 }), s('drum', 0.7, { delay: 0.44, rate: 1 }), s('gear_plate', 0.4), s('whoosh_big', 0.4, { rate: 0.9 })] },
  /** The spring off the ground. */
  'cast.vaultingRush': { level: 0.74, echo: 0.2, layers: [s('whoosh_big', 0.8), s('gear_plate', 0.6), s('step_stone', 0.6, { rate: 0.7 }), s('chain', 0.3, { delay: 0.05, length: 0.4 }), n({ filter: 'bandpass', q: 1.2, freq: [[0, 400], [1, 1600]], attack: 0.05, release: 0.3, gain: 0.4 })] },
  /** Coming down on them in full plate. */
  'burst.vaultingRush': { level: 0.68, echo: 0.4, layers: [s('hit_plate', 0.7, { rate: 0.75 }), s('hit_stone', 0.7, { rate: 0.8 }), s('thump', 0.8, { rate: 0.75 }), s('break_rock', 0.3, { rate: 1.2, length: 0.5 }), s('debris', 0.3, { delay: 0.12, length: 0.6 }), thud(95, 32, 0.5, 0.36)] },
  /** His stand: the axe grounded, then a held horn and a great bell that say nobody here is moving. */
  'cast.unbroken': { level: 0.85, echo: 0.25, layers: [s('hit_stone', 0.6, { rate: 0.7 }), s('hit_plate', 0.5, { rate: 0.7 }), s('gear_plate', 0.5), s('draw', 0.3, { rate: 0.6 })] },
  'burst.unbroken': { echo: 0.55, layers: [s('horn', 0.8, { pick: 0, rate: 0.84 }), s('bell_big', 0.3, { rate: 0.8, length: 2 }), s('drum', 0.9, { rate: 0.6 }), s('anvil', 0.3, { rate: 0.5, length: 1.2 }), s('whoosh_big', 0.5, { rate: 0.7 }), thud(88, 30, 0.9, 0.36)] },

  // ---------------------------------------------------------------- templar
  'fire.sunhammer': { level: 0.77, echo: 0.2, layers: [s('whoosh_big', 0.6, { rate: 1.05, length: 0.6 }), s('gear_plate', 0.3), ...ring([880, 1320], 0.4, 0.05), shimmer(2400, 5200, 0.35, 0.34)] },
  'impact.sunhammer': { level: 0.92, echo: 0.35, layers: [s('anvil', 0.55), s('thump', 0.5), ...ring([660, 990, 1485], 0.7, 0.07), shimmer(5200, 1800, 0.4, 0.4)] },
  'flesh.sunhammer': { level: 0.90, echo: 0.3, layers: [s('hit_heavy', 0.5, { lowpass: 2400 }), s('anvil', 0.4, { rate: 0.9, length: 0.6 }), ...ring([660, 990], 0.5, 0.06)] },
  'barrier.lightwall': { echo: 0.4, layers: [s('choir', 0.4, { pick: 0, length: 1.8, attack: 0.08 }), s('glass', 0.2, { rate: 1.4, length: 0.4 }), ...ring([523, 784, 1047], 1.1, 0.07), shimmer(900, 5200, 0.7, 0.5)] },
  'barrierHit.lightwall': { echo: 0.3, gap: 0.04, layers: [s('glass', 0.36, { rate: 1.25, length: 0.4 }), s('bell', 0.24, { rate: 1.4, length: 0.5 }), s('thump', 0.3, { lowpass: 900 })] },
  'barrierEnd.lightwall': { level: 0.65, echo: 0.3, layers: [s('puff', 0.4), shimmer(4200, 700, 0.5, 0.4), t({ wave: 'triangle', freq: [[0, 784], [1, 392]], release: 0.5, gain: 0.05 })] },
  'barrierBreak.lightwall': { level: 1.14, echo: 0.45, layers: [s('glass', 0.9), s('glass', 0.6, { delay: 0.08, rate: 0.8 }), s('bell', 0.3, { rate: 0.8 }), shimmer(6000, 900, 0.6, 0.5)] },
  'zone.sunward': { level: 1.09, echo: 0.4, layers: [s('bell', 0.4, { pick: 1 }), s('choir', 0.36, { pick: 1, length: 2.2, attack: 0.1 }), s('fire', 0.3, { length: 1.6, attack: 0.15 }), ...ring([392, 587, 784], 1.2, 0.06)] },
  'cast.radiantStep': { level: 0.83, echo: 0.25, layers: [s('whoosh', 0.7), s('gear_plate', 0.5), s('chime', 0.26, { pick: 1, length: 0.8 }), shimmer(1200, 6000, 0.3, 0.5)] },
  'zone.aegis': { level: 0.91, echo: 0.6, layers: [s('bell_big', 0.8), s('choir', 0.6, { pick: 0, attack: 0.1 }), s('horn', 0.3, { pick: 1, length: 2 }), ...ring([262, 392, 523, 784], 2, 0.08), thud(98, 49, 1.2, 0.3)] },

  // ------------------------------------------------------------ necromancer
  'fire.marrowLance': { level: 0.92, echo: 0.2, layers: [s('bone', 0.6), s('whoosh', 0.6, { rate: 0.85 }), s('shade', 0.22, { length: 0.6, rate: 1.2 }), n({ filter: 'bandpass', q: 2, freq: [[0, 500], [1, 1400]], attack: 0.02, release: 0.28, gain: 0.6 })] },
  'impact.marrowLance': { echo: 0.25, layers: [s('bone', 0.8), s('bone', 0.5, { delay: 0.04, rate: 0.8 }), s('knock', 0.36), s('puff', 0.24)] },
  'flesh.marrowLance': { echo: 0.2, layers: [s('bone', 0.6), s('squish', 0.4)] },
  'channel.witheringGrasp': { level: 0.87, echo: 0.3, layers: [s('shade', 0.6), s('breath', 0.4, { rate: 0.7 }), s('wind', 0.3, { length: 1.5, attack: 0.2, lowpass: 900 }), n({ source: 'brown', filter: 'bandpass', q: 3, freq: [[0, 180], [1, 420]], attack: 0.3, release: 0.6, gain: 0.5 })] },
  /** Played over and over while the grasp is held. */
  'pulse.witheringGrasp': { level: 0.85, echo: 0.25, layers: [s('shade', 0.34, { length: 1.1 }), s('breath', 0.22, { rate: 0.8 }), n({ source: 'brown', filter: 'bandpass', q: 3, freq: [[0, 420], [0.5, 240], [1, 420]], attack: 0.3, release: 0.6, gain: 0.34 })] },
  'channelEnd.witheringGrasp': { level: 0.67, echo: 0.2, layers: [s('puff', 0.3, { rate: 0.8 }), s('breath', 0.24, { rate: 1.1 })] },
  'cast.raiseThralls': { level: 1.36, echo: 0.35, layers: [s('quake', 0.34, { length: 1.2 }), s('break_rock', 0.3, { rate: 1.3, delay: 0.12, length: 0.7 }), s('bone', 0.7), s('bone', 0.6, { delay: 0.13 }), s('rattle', 0.6, { delay: 0.2 }), s('shade', 0.36, { delay: 0.08, length: 1.2 })] },
  'summon.thrall': { level: 1.09, echo: 0.2, gap: 0.08, reach: 40, layers: [s('bone', 0.5), s('rattle', 0.36), s('debris', 0.2, { length: 0.5 })] },
  'melee.thrall': { level: 0.87, echo: 0.12, gap: 0.05, reach: 36, layers: [s('whoosh', 0.4, { rate: 1.2, length: 0.25 }), s('bone', 0.3, { rate: 1.1 }), s('slice', 0.3, { delay: 0.05 })] },
  'summonEnd.thrall': { level: 1.32, echo: 0.2, gap: 0.06, reach: 40, layers: [s('bone', 0.7), s('rattle', 0.6), s('bone', 0.5, { delay: 0.1, rate: 0.8 })] },
  'cast.gravewalk': { echo: 0.35, layers: [s('shade', 0.6, { rate: 0.9 }), s('whoosh', 0.5, { rate: 0.7 }), s('wind', 0.4, { length: 1.4, attack: 0.15 }), s('cloth', 0.36)] },
  'stanceEnd.mist': { level: 0.75, echo: 0.2, layers: [s('puff', 0.4), s('cloth', 0.36), s('breath', 0.2)] },
  'summon.ossuaryGiant': { level: 0.76, echo: 0.6, layers: [s('giant', 0.9, { rate: 0.85 }), s('quake', 0.7), s('break_rock', 0.8), s('bone', 0.8, { delay: 0.2 }), s('rattle', 0.6, { delay: 0.35 }), s('debris', 0.5, { delay: 0.5 }), thud(64, 24, 1.2, 0.4)] },
  'burst.ossuaryGiant': { level: 0.54, echo: 0.45, layers: [s('thump', 0.9, { rate: 0.7 }), s('hit_stone', 0.8, { rate: 0.8 }), s('bone', 0.5), s('quake', 0.4, { length: 1 }), s('giant', 0.4, { chance: 0.5, rate: 0.9 }), thud(80, 30, 0.5, 0.3)] },
  'summonEnd.ossuaryGiant': { level: 1.09, echo: 0.5, layers: [s('giant', 0.5, { rate: 0.7 }), s('break_rock', 0.6), s('bone', 0.9), s('rattle', 0.8, { delay: 0.1 }), s('bone', 0.7, { delay: 0.25, rate: 0.7 }), s('body_fall', 0.7, { delay: 0.2 })] },

  // ------------------------------------------------------------------ rogue
  'fire.knife': { echo: 0.08, gap: 0.04, layers: [s('whoosh', 0.44, { rate: 1.5, length: 0.2 }), s('draw', 0.22, { rate: 1.3, length: 0.2 })] },
  'impact.knife': { level: 1.4, echo: 0.15, gap: 0.03, layers: [s('knock', 0.45, { rate: 1.5 }), s('hit_wood', 0.2, { rate: 1.7, length: 0.12 }), s('clang', 0.16, { rate: 1.6, length: 0.25 })] },
  'flesh.knife': { level: 0.90, echo: 0.1, gap: 0.03, layers: [s('slice', 0.6)] },
  'fire.venomBlade': { level: 0.93, echo: 0.1, gap: 0.08, layers: [s('draw', 0.4), s('whoosh', 0.6, { rate: 1.25 }), s('whoosh', 0.4, { rate: 1.45, delay: 0.03 }), n({ source: 'white', filter: 'highpass', freq: 5000, attack: 0.02, release: 0.25, gain: 0.1 })] },
  'impact.venomBlade': { level: 1.4, echo: 0.15, gap: 0.03, layers: [s('knock', 0.4, { rate: 1.4 }), s('hit_wood', 0.2, { rate: 1.6, length: 0.12 }), s('bubble', 0.2, { length: 0.5, rate: 1.4 })] },
  'flesh.venomBlade': { level: 0.92, echo: 0.1, gap: 0.03, layers: [s('slice', 0.55), s('squish', 0.4, { rate: 1.2 }), s('bubble', 0.2, { length: 0.6 })] },
  'cast.nightshroud': { level: 0.55, echo: 0.2, layers: [s('puff', 0.6), s('cloth', 0.5), s('breath', 0.3, { rate: 0.8 }), n({ filter: 'lowpass', freq: [[0, 2400], [1, 200]], attack: 0.02, release: 0.7, gain: 0.7 })] },
  'stanceEnd.veiled': { level: 0.93, echo: 0.1, layers: [s('cloth', 0.44), s('whoosh', 0.3, { rate: 1.3, length: 0.25 })] },
  'teleport.rogue': { level: 0.85, echo: 0.25, layers: [s('whoosh', 0.7, { rate: 1.3 }), s('puff', 0.5, { delay: 0.05 }), s('cloth', 0.36), n({ filter: 'bandpass', q: 2.4, freq: [[0, 500], [1, 4200]], attack: 0.06, swell: true, release: 0.03, gain: 1.4 })] },
  'cast.killingMark': { echo: 0.3, layers: [s('draw', 0.6, { rate: 0.8 }), s('anvil', 0.24, { rate: 0.6, length: 0.9 }), s('shade', 0.26, { length: 0.7, rate: 1.3 }), thud(73, 55, 0.6, 0.14)] },
  'struck.killingMark': { level: 0.74, echo: 0.25, layers: [s('slice', 0.8), s('hit_heavy', 0.7), s('glass', 0.2, { rate: 1.5, length: 0.3 })] },

  // ------------------------------------------------------------------ druid
  'fire.thorn': { level: 1.12, echo: 0.08, gap: 0.05, layers: [s('whoosh', 0.4, { rate: 1.6, length: 0.18 }), s('rustle', 0.34, { length: 0.25, rate: 1.3 }), s('knock', 0.18, { rate: 1.8 })] },
  'impact.thorn': { level: 1.18, echo: 0.12, gap: 0.03, layers: [s('hit_wood', 0.36, { rate: 1.6, length: 0.2 }), s('knock', 0.26, { rate: 1.7 })] },
  'flesh.thorn': { level: 1.38, echo: 0.1, gap: 0.03, layers: [s('slice', 0.3, { rate: 1.3 }), s('knock', 0.2, { rate: 1.7 })] },
  'cast.brambleHide': { level: 0.91, echo: 0.2, layers: [s('rustle', 0.7), s('creak', 0.5), s('hit_wood', 0.34, { rate: 0.8, delay: 0.1 }), s('rustle', 0.44, { delay: 0.2, rate: 0.8 })] },
  'strikeCall.snaringRoots': { level: 0.80, echo: 0.25, layers: [s('creak', 0.6, { rate: 0.8 }), s('quake', 0.3, { length: 1 }), s('rustle', 0.44)] },
  'strikeLand.snaringRoots': { echo: 0.35, layers: [s('break_wood', 0.7), s('break_rock', 0.34, { rate: 1.2, length: 0.8 }), s('rustle', 0.6), s('creak', 0.5, { delay: 0.1 }), s('debris', 0.26, { delay: 0.15, length: 0.7 })] },
  'cast.direCat': { level: 0.81, echo: 0.25, layers: [s('cat', 0.8), s('rustle', 0.44), s('whoosh', 0.5, { rate: 1.2 }), s('puff', 0.26)] },
  'melee.direCat': { echo: 0.1, gap: 0.05, layers: [s('whoosh', 0.5, { rate: 1.5, length: 0.2 }), s('slice', 0.4, { rate: 1.2, delay: 0.03 }), s('cat', 0.3, { chance: 0.15, length: 0.7 })] },
  'cast.elderbear': { level: 1.14, echo: 0.4, layers: [s('bear', 0.9), s('thump', 0.6, { rate: 0.8 }), s('rustle', 0.44), s('quake', 0.26, { length: 0.8 })] },
  'melee.elderbear': { level: 0.92, echo: 0.15, gap: 0.05, layers: [s('whoosh_big', 0.6, { rate: 1.1, length: 0.4 }), s('thump', 0.36, { delay: 0.05 }), s('bear', 0.3, { chance: 0.25, length: 0.8 })] },
  'stanceEnd.cat': { level: 0.84, echo: 0.15, layers: [s('rustle', 0.44, { length: 0.5 }), s('puff', 0.34), s('cloth', 0.26)] },
  'stanceEnd.bear': { level: 0.69, echo: 0.15, layers: [s('rustle', 0.5, { length: 0.6 }), s('puff', 0.4, { rate: 0.85 }), s('cloth', 0.26)] },

  // ----------------------------------------------------------------- cleric
  'fire.rebuke': { echo: 0.2, layers: [s('whoosh', 0.4, { rate: 1.3, length: 0.3 }), s('puff', 0.3, { rate: 1.4, length: 0.4 }), s('chime', 0.2, { pick: 1, length: 0.5, rate: 1.2 }), t({ wave: 'triangle', freq: [[0, 1175], [1, 880]], release: 0.25, gain: 0.06 })] },
  'impact.rebuke': { level: 0.85, echo: 0.3, layers: [s('thump', 0.44, { rate: 1.2 }), s('bell', 0.24, { rate: 1.5, length: 0.5 }), s('puff', 0.34), shimmer(4800, 1600, 0.3, 0.34)] },
  'flesh.rebuke': { echo: 0.25, layers: [s('puff', 0.3), s('bell', 0.22, { rate: 1.5, length: 0.5 }), shimmer(4800, 1600, 0.25, 0.26)] },
  'cast.mendingLight': { level: 1.16, echo: 0.3, layers: [s('chime', 0.44, { pick: 2 }), s('choir', 0.22, { pick: 1, length: 1.2, attack: 0.1 }), t({ wave: 'triangle', freq: [[0, 660], [1, 990]], attack: 0.05, release: 0.5, gain: 0.06 }), shimmer(1400, 5200, 0.5, 0.34)] },
  'zone.vigil': { level: 1.20, echo: 0.4, layers: [s('bell', 0.44, { rate: 0.8, pick: 2 }), s('choir', 0.4, { pick: 1, length: 2.4, attack: 0.15 }), s('chime', 0.22, { pick: 0, length: 1.6 }), ...ring([440, 660, 880], 1.2, 0.05)] },
  'cast.wingedVow': { level: 1.09, echo: 0.25, layers: [s('wings', 0.8), s('wings', 0.6, { delay: 0.22 }), s('whoosh_big', 0.5), s('cloth', 0.4), s('chime', 0.18, { pick: 1, length: 0.6 })] },
  'burst.chorusOfDawn': { echo: 0.6, layers: [s('choir', 0.9, { pick: 0, attack: 0.05 }), s('choir', 0.5, { pick: 1, delay: 0.1, attack: 0.1 }), s('bell_big', 0.5), s('chime', 0.4, { pick: 0 }), s('wings', 0.34), ...ring([262, 330, 392, 523, 784], 2.2, 0.09), shimmer(800, 7000, 1.2, 0.6)] },

  // ----------------------------------------------------------------- shaman
  'fire.skyfork': { level: 0.92, echo: 0.25, layers: [s('zap', 0.7), s('whoosh', 0.3, { rate: 1.4, length: 0.25 }), n({ source: 'white', filter: 'highpass', freq: 2600, release: 0.05, gain: 0.3 }), t({ wave: 'sawtooth', freq: [[0, 220], [1, 110]], soften: 1200, release: 0.12, gain: 0.07 })] },
  'impact.skyfork': { level: 1.26, echo: 0.35, layers: [s('zap', 0.6, { rate: 0.9 }), s('thunder', 0.24, { length: 0.7, rate: 1.4 }), s('hit_stone', 0.24)] },
  'flesh.skyfork': { level: 1.75, echo: 0.3, layers: [s('zap', 0.7), s('thunder', 0.16, { length: 0.5, rate: 1.6 })] },
  'arc.skyfork': { level: 1.10, echo: 0.25, gap: 0.04, layers: [s('zap', 0.44, { rate: 1.25, length: 0.25 })] },
  'cast.wellspringTotem': { level: 0.83, echo: 0.25, layers: [s('hit_wood', 0.7, { rate: 0.8 }), s('thump', 0.44), s('rattle', 0.34), s('splash', 0.4, { delay: 0.1, length: 1.2 }), s('bubble', 0.3, { delay: 0.2, length: 1.2 })] },
  'cast.graniteTotem': { level: 0.63, echo: 0.3, layers: [s('hit_wood', 0.7, { rate: 0.7 }), s('thump', 0.5), s('hit_stone', 0.6, { delay: 0.05 }), s('break_rock', 0.34, { delay: 0.1, rate: 1.2, length: 0.8 }), s('rattle', 0.34)] },
  /** The shaman's own part in calling the Thunderhead. The totem's arrival has the thunder. */
  'cast.thunderhead': { echo: 0.3, layers: [s('rattle', 0.5), s('drum', 0.6, { rate: 0.9 }), s('whoosh_big', 0.44, { rate: 0.9 }), s('wind', 0.3, { length: 1.2, attack: 0.1 })] },
  'summon.thunderheadTotem': { level: 0.80, echo: 0.6, layers: [s('hit_wood', 0.9, { rate: 0.6 }), s('thunder', 0.8), s('quake', 0.44, { length: 1.2 }), s('zap', 0.5, { delay: 0.1 }), s('drum', 0.8, { rate: 0.75 }), s('drum', 0.6, { delay: 0.2, rate: 0.65 }), thud(70, 28, 1, 0.34)] },
  'arc.thunderhead': { level: 1.18, echo: 0.35, gap: 0.05, layers: [s('zap', 0.6), s('thunder', 0.2, { length: 0.5, rate: 1.6 })] },
  'burst.thunderhead': { level: 0.62, echo: 0.5, gap: 0.15, layers: [s('thunder', 0.7, { rate: 1.1, length: 2.4 }), s('blast', 0.4, { rate: 1.2, length: 0.6 }), s('zap', 0.5)] },
  'cast.galeleap': { level: 0.92, echo: 0.25, layers: [s('wind', 0.7, { attack: 0.05, length: 1.6 }), s('whoosh_big', 0.8), s('cloth', 0.4), s('rattle', 0.24)] },
  'summonEnd.totem': { level: 0.75, echo: 0.25, gap: 0.05, layers: [s('break_wood', 0.6, { length: 0.8 }), s('hit_wood', 0.44, { rate: 0.8 }), s('rattle', 0.34)] },
} satisfies Record<string, Recipe>;

export type SoundName = keyof typeof table;

export const RECIPES: Record<SoundName, Recipe> = table;

/** True if the book holds a sound of this name. For looking sounds up by what happened in the rules. */
export const isSound = (name: string): name is SoundName => name in table;
