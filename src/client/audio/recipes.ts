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

type Layer = ({ kind: 'sample' } & SampleLayer) | ({ kind: 'noise' } & NoiseLayer) | ({ kind: 'tone' } & ToneLayer);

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
  // -------------------------------------------------------- the world and the menu
  /** Birdsong in the trees round about, now and then, from somewhere near. Being far and faint, it is the first thing left out when a great many sounds are playing. */
  'ambience.birds': { level: 0.42, echo: 0.05, layers: [s('birds', 1, { vary: 0.02 })] },
  // A windmill's sail sweeping down past the bottom of its round: a long, low push of air, and the cloth and timber
  // giving to it.
  'ambience.sail': { level: 0.5, echo: 0.1, minor: true, layers: [n({ source: 'pink', filter: 'bandpass', q: 0.9, freq: [[0, 180], [0.5, 360], [1, 170]], attack: 0.7, release: 1.0, gain: 1.1 }), s('timber', 0.18, { rate: 0.7, lowpass: 2200, delay: 0.5 })] },
  // Timber giving under its own weight: a tree trunk in the wind, or the mill's frame.
  'ambience.creak': { level: 0.42, echo: 0.2, minor: true, layers: [s('timber', 1, { vary: 0.08 }), s('creak', 0.25, { rate: 0.7, lowpass: 2600 })] },
  // The abbey's bells rung in the tower, heard across the hilltop.
  'ambience.toll': { level: 0.55, echo: 0.35, layers: [s('peal', 1, { vary: 0.01 })] },

  // -------------------------------------------------------- the objective
  // News of the objective has sounds of its own, so that it is never taken for an ability: horns and drums, good news
  // rising and bright, bad news falling and dark, every time the same way so that the ear learns them. The horns are
  // kept under the announcer's voice (cut above 2.6 kHz), which follows straight after.
  /** The round begins: a war horn and the drums. */
  'objective.round': { level: 0.55, echo: 0.45, layers: [s('horn', 0.8, { pick: 0, rate: 0.95, length: 2.2, lowpass: 2600 }), s('drum', 0.8, { rate: 0.8 }), s('drum', 0.7, { rate: 0.8, delay: 0.24 }), s('drum', 0.9, { rate: 0.75, delay: 0.48 }), thud(90, 45, 0.9, 0.3)] },
  /** Good news: the shrine lit, a fire lit, a forward camp. Two horn notes rising a third, a bright bell, two drum beats. */
  'objective.ours': { level: 0.57, echo: 0.3, layers: [s('horn', 0.7, { pick: 1, rate: 1, length: 0.7, lowpass: 2600 }), s('horn', 0.75, { pick: 0, rate: 1.05, length: 1.3, lowpass: 2600, delay: 0.2 }), s('bell_big', 0.25, { rate: 1.5, length: 1.4, delay: 0.2 }), s('drum', 0.7), s('drum', 0.8, { delay: 0.2 })] },
  /** Bad news: the enemy lit the shrine or a fire, has a camp, put a fire out. Two low horn notes falling, a dull toll, slow drums. */
  'objective.theirs': { level: 0.66, echo: 0.3, layers: [s('horn', 0.7, { pick: 0, rate: 0.84, length: 0.75, lowpass: 1800 }), s('horn', 0.75, { pick: 1, rate: 0.8, length: 1.4, lowpass: 1800, delay: 0.24 }), s('bell_big', 0.3, { rate: 0.75, length: 1.8, delay: 0.24 }), s('drum', 0.8, { rate: 0.6 }), s('drum', 0.9, { rate: 0.55, delay: 0.24 }), thud(70, 40, 0.8, 0.25, 0.24)] },
  /** A point to the player's team: the cart home or held, all three fires theirs. The good news, with the abbey's bells and voices. */
  'objective.won': { level: 0.56, echo: 0.45, layers: [s('horn', 0.7, { pick: 1, rate: 1, length: 0.7, lowpass: 2600 }), s('horn', 0.8, { pick: 0, rate: 1.05, length: 2, lowpass: 2600, delay: 0.2 }), s('peal', 0.45, { length: 2.6, attack: 0.05, delay: 0.2 }), s('choir', 0.3, { pick: 1, length: 2, attack: 0.15, delay: 0.2 }), s('drum', 0.8), s('drum', 0.9, { delay: 0.2 }), thud(95, 50, 1, 0.3, 0.2)] },
  /** A point to the enemy: the bad news, with one low toll left ringing. */
  'objective.lost': { level: 0.61, echo: 0.45, layers: [s('horn', 0.7, { pick: 0, rate: 0.84, length: 0.75, lowpass: 1800 }), s('horn', 0.8, { pick: 1, rate: 0.8, length: 2, lowpass: 1800, delay: 0.24 }), s('bell_big', 0.5, { rate: 0.6, length: 2.8, delay: 0.24 }), s('drum', 0.8, { rate: 0.6 }), s('drum', 1, { rate: 0.5, delay: 0.24 }), thud(65, 35, 1.2, 0.35, 0.24)] },
  /** Overtime: the drums running on faster and faster, and a short call of the horn. */
  'objective.overtime': { level: 0.54, echo: 0.3, layers: [s('drum', 0.6, { rate: 0.8 }), s('drum', 0.65, { rate: 0.82, delay: 0.16 }), s('drum', 0.7, { rate: 0.85, delay: 0.29 }), s('drum', 0.75, { rate: 0.88, delay: 0.39 }), s('drum', 0.8, { rate: 0.9, delay: 0.47 }), s('drum', 0.9, { rate: 0.92, delay: 0.54 }), s('horn', 0.7, { pick: 0, rate: 1.12, length: 0.9, lowpass: 2600, delay: 0.6 })] },
  /** The fire cart's timbers giving as it rolls: a heavy creak low down, and a wheel knocking over a stone. */
  'cart.creak': { level: 0.5, echo: 0.2, minor: true, layers: [s('timber', 0.9, { rate: 0.62, vary: 0.06, lowpass: 2400 }), s('knock', 0.35, { rate: 0.55, lowpass: 1400, chance: 0.6 })] },
  /** Stronghold: the ring moves to another place. A bell and a rush of air, neither side's news. */
  'objective.ring': { level: 1.1, echo: 0.4, layers: [s('bell_big', 0.45, { rate: 1.12, length: 2 }), s('whoosh_big', 0.35, { rate: 0.7 }), shimmer(500, 2400, 1, 0.25)] },
  /** The pointer passing over something in the menu that can be pressed. */
  'ui.hover': { level: 0.5, echo: 0, gap: 0.05, layers: [s('ui_hover', 0.4, { lowpass: 5200 })] },
  /** A button pressed in the menu: a small click with a knock of wood under it. */
  'ui.press': { level: 0.7, echo: 0, gap: 0.05, layers: [s('ui_press', 0.45, { lowpass: 6000 }), s('knock', 0.16, { rate: 1.3, length: 0.14 })] },
  /** A hero chosen in the menu: cloth and a weapon taken up. */
  'ui.pick': { level: 0.75, echo: 0.05, gap: 0.1, layers: [s('cloth', 0.45, { length: 0.4 }), s('draw', 0.3, { rate: 1.1, length: 0.5, delay: 0.04 }), s('ui_press', 0.25, { lowpass: 5000 })] },
  /** A goal of the guided first match ticked off: a click and a small bright chime. */
  'ui.tick': { level: 0.72, echo: 0.12, gap: 0.12, layers: [s('ui_press', 0.35, { lowpass: 6000 }), s('chime', 0.24, { pick: 0, rate: 1.7, length: 0.55, delay: 0.02 }), t({ wave: 'triangle', freq: [[0, 880], [1, 1320]], attack: 0.01, release: 0.18, gain: 0.04 })] },
  /** Every goal of the guided first match done: the chime rung lower and fuller, with a bell under it. */
  'ui.done': { level: 0.8, echo: 0.25, gap: 0.3, layers: [s('chime', 0.32, { pick: 0, rate: 1.25, length: 1.1 }), s('bell', 0.16, { rate: 1.2, length: 0.9, delay: 0.05 }), ...ring([523, 659, 784], 0.9, 0.03)] },
  // The opening of a match: the camera's long sweep over the map, then both teams named with a beat of drums.
  'intro.sweep': { level: 0.62, echo: 0.45, layers: [s('whoosh_big', 0.6, { rate: 0.5, length: 2.4, attack: 0.5 }), s('wind', 0.55, { length: 3.6, attack: 0.9 })] },
  'intro.versus': { level: 0.82, echo: 0.5, layers: [s('drum', 0.9, { rate: 0.82 }), s('drum', 0.7, { delay: 0.2, rate: 0.74 }), s('horn', 0.32, { pick: 0, length: 1.3 }), s('gear_plate', 0.36), thud(96, 40, 0.4, 0.3)] },
  // ------------------------------------------------------------- the player's own body
  /**
   * The player's own heart at low health, under the red beat at the edges of sight: a soft knock felt more than
   * heard, all of it below a few hundred Hz, and the smaller second knock behind it (main.ts times the two).
   */
  'heart.lub': { level: 0.62, echo: 0, gap: 0.2, layers: [s('thump', 0.6, { rate: 0.55, lowpass: 240, vary: 0.02 }), thud(64, 36, 0.17, 0.2)] },
  'heart.dub': { level: 0.46, echo: 0, gap: 0.1, layers: [s('thump', 0.5, { rate: 0.66, lowpass: 280, vary: 0.02 }), thud(76, 44, 0.12, 0.13)] },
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
  // A rope lift taking hold: the pulley's creak and the rope running up through it, and the knock of the hoist taking the weight.
  lift: { level: 0.8, echo: 0.1, reach: 40, layers: [s('creak', 0.55, { rate: 0.85, length: 0.7 }), s('knock', 0.35, { rate: 0.8 }), n({ source: 'white', filter: 'bandpass', q: 3, freq: [[0, 700], [1, 1600]], attack: 0.05, hold: 0.4, release: 0.3, gain: 0.18 }), s('cloth', 0.35, { rate: 1.1, length: 0.3 })] },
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
  /** A run of defeats, each within a few seconds of the last: a war drum and a bell under the defeat's own chime, a step higher for each. */
  'confirm.streak': { level: 0.78, echo: 0.2, layers: [s('drum', 0.6, { rate: 0.92 }), s('bell_big', 0.16, { rate: 1.25, length: 0.9 }), s('horn', 0.1, { length: 0.55 }), thud(120, 42, 0.32, 0.24)] },
  /** The player's oath catches fire (oath/oath.ts): a roar of flame going up round them, a deep swell and a bell. */
  'oath.lit': { level: 0.82, echo: 0.35, layers: [s('whoosh_big', 0.7, { rate: 0.7, length: 1.2 }), s('fire', 0.7, { length: 1.8, attack: 0.06 }), s('blast', 0.3, { rate: 0.75, length: 0.7, lowpass: 2200 }), s('bell_big', 0.14, { rate: 0.94, length: 1.4, delay: 0.08 }), n({ source: 'crackle', filter: 'highpass', freq: 1800, drive: 3, attack: 0.08, hold: 0.5, release: 0.9, gain: 0.3 }), n({ filter: 'bandpass', q: 1.2, freq: [[0, 300], [1, 1800]], attack: 0.25, swell: true, release: 0.3, gain: 0.9 }), thud(110, 38, 0.5, 0.3)] },
  /** The player's own oath cooling until it goes out: the fire sighs down to nothing. */
  'oath.out': { level: 0.5, echo: 0.2, layers: [s('puff', 0.4, { rate: 0.8, length: 0.4 }), s('fire', 0.3, { rate: 0.7, length: 0.6, attack: 0.02, lowpass: 1400 }), n({ filter: 'lowpass', freq: [[0, 1600], [1, 160]], attack: 0.02, release: 0.8, gain: 0.5 })] },
  /** The player puts down a foe whose oath burned: a blow, and their fire snuffed out with a hiss, under the defeat's own chime. */
  'oath.broken': { level: 0.78, echo: 0.25, layers: [s('hit_heavy', 0.5, { rate: 0.8 }), s('puff', 0.6, { rate: 0.7, length: 0.5, delay: 0.05 }), s('bell_big', 0.18, { rate: 0.8, length: 1.1 }), n({ source: 'white', filter: 'bandpass', q: 1.4, freq: [[0, 5200], [1, 900]], attack: 0.01, release: 0.7, gain: 0.7, delay: 0.06 }), thud(130, 40, 0.4, 0.3)] },
  /** Someone else's oath catches fire nearby: a gust of flame where they stand. */
  'oath.near': { level: 0.6, echo: 0.3, reach: 45, layers: [s('whoosh', 0.5, { rate: 0.75 }), s('fire', 0.55, { length: 1, attack: 0.05 }), n({ source: 'crackle', filter: 'highpass', freq: 2000, drive: 3, attack: 0.05, hold: 0.3, release: 0.5, gain: 0.24 })] },
  /**
   * The player's own Sunhammer finding its mark, heard close however far off it fell. It is two
   * sounds so that a run of hits can pull them apart: a deep blow that is played lower with each
   * hit, and the ring of the anvil with a bright pair of notes, played a note higher with each.
   */
  'confirm.sunhammer': { level: 0.8, echo: 0.1, layers: [s('drum', 0.8, { rate: 0.5, pick: 0 }), s('hit_heavy', 0.7, { rate: 0.7, lowpass: 1800 }), s('slam', 0.5, { rate: 0.62, lowpass: 1100, length: 0.3 }), thud(190, 60, 0.3, 0.3)] },
  'confirm.sunhammerRing': { level: 0.8, echo: 0.12, layers: [s('anvil_ring', 0.15, { length: 0.6, vary: 0.01 }), t({ wave: 'triangle', freq: 1568, attack: 0.003, release: 0.24, gain: 0.033 }), t({ freq: 2349, attack: 0.003, release: 0.18, gain: 0.02 })] },
  /** What a Sunhammer does to whoever is under it: a body crushed, with none of the clatter of armour. */
  'struck.sunhammer': { level: 0.75, echo: 0.2, gap: 0.03, layers: [s('hit_heavy', 0.8, { rate: 0.8, lowpass: 2600 }), s('hit_flesh', 0.45, { rate: 0.85, lowpass: 2600 }), s('thump', 0.5, { rate: 0.85 })] },
  /** The player's own meteor catching someone under it: a deep blow close by, and the long hiss of something burning. */
  'confirm.cinderfall': { level: 0.9, echo: 0.1, layers: [s('hit_heavy', 0.7, { rate: 0.8 }), s('thump', 0.6, { rate: 0.75 }), n({ source: 'white', filter: 'highpass', freq: [[0, 5200], [1, 2600]], attack: 0.004, hold: 0.04, release: 0.5, gain: 0.3 }), n({ source: 'crackle', filter: 'highpass', freq: 2400, drive: 3, attack: 0.01, hold: 0.1, release: 0.5, gain: 0.3 }), thud(125, 40, 0.3, 0.35)] },
  /** One of these for each enemy a blast of fire caught, a note higher each time, so the count can be heard. */
  'confirm.seared': { level: 0.8, echo: 0.08, layers: [s('puff', 0.3, { pick: 0, rate: 1.7, length: 0.14 }), n({ source: 'white', filter: 'highpass', freq: 5600, attack: 0.003, release: 0.1, gain: 0.3 }), t({ wave: 'triangle', freq: [[0, 1175], [1, 990]], attack: 0.003, release: 0.12, gain: 0.14 }), t({ freq: 2350, attack: 0.003, release: 0.07, gain: 0.05 })] },
  hurt: { level: 0.82, echo: 0, layers: [s('hit_flesh', 0.6, { lowpass: 3200 }), s('thump', 0.5, { rate: 0.9, lowpass: 700 }), thud(105, 44, 0.2, 0.26)] },
  'hurt.ward': { level: 1.23, echo: 0, layers: [s('hit_plate', 0.36, { rate: 1.2, length: 0.3 }), s('glass', 0.2, { rate: 1.6, length: 0.25 }), s('thump', 0.26, { lowpass: 700 })] },

  // -------------------------------------------------------- falling and rising
  'death.cloth': { level: 1.08, echo: 0.2, layers: [s('body_fall', 0.9), s('hit_heavy', 0.4, { lowpass: 2400 }), s('cloth', 0.5, { delay: 0.12 }), s('gear_cloth', 0.4, { delay: 0.3 })] },
  'death.leather': { echo: 0.2, layers: [s('body_fall', 0.9), s('hit_heavy', 0.4, { lowpass: 2400 }), s('gear_leather', 0.6, { delay: 0.14 }), s('cloth', 0.4, { delay: 0.28 })] },
  'death.plate': { level: 1.09, echo: 0.28, layers: [s('body_fall', 0.9), s('hit_heavy', 0.4, { lowpass: 2400 }), s('hit_plate', 0.55, { delay: 0.16, rate: 0.85 }), s('gear_plate', 0.7, { delay: 0.2 }), s('clang', 0.3, { delay: 0.34, rate: 0.8 })] },
  /** The player's own fall: the world drops away. */
  /** A hero going into the river off the bridge: a big splash, the water closing over, and a few bubbles. */
  'splash.fall': { level: 0.8, echo: 0.35, layers: [s('splash', 1, { pick: 0, rate: 0.8 }), s('splash', 0.55, { pick: 1, rate: 0.6, delay: 0.07 }), s('thump', 0.3, { lowpass: 380 }), s('bubble', 0.35, { delay: 0.3, length: 1.4, rate: 0.75, attack: 0.2 })] },
  'death.me': { level: 0.71, echo: 0.3, layers: [s('body_fall', 0.8, { lowpass: 2600 }), s('boom', 0.5, { rate: 0.8, lowpass: 500 }), s('bell_big', 0.2, { rate: 0.6, lowpass: 1400 }), n({ source: 'brown', filter: 'lowpass', freq: [[0, 700], [1, 90]], attack: 0.02, hold: 0.2, release: 1.6, gain: 0.5 }), thud(90, 30, 1.1, 0.34)] },
  'respawn.me': { level: 0.86, echo: 0.25, layers: [s('chime', 0.4, { pick: 1, length: 1.4 }), s('whoosh', 0.4, { rate: 0.8 }), s('cloth', 0.36, { delay: 0.1 }), shimmer(700, 3600, 0.6, 0.5)] },
  respawn: { level: 0.86, echo: 0.2, reach: 30, minor: true, layers: [s('puff', 0.34, { rate: 1.2 }), s('cloth', 0.3)] },
  'break.dummy': { level: 1.21, echo: 0.25, layers: [s('break_wood', 0.8), s('hit_wood', 0.6, { rate: 0.85 }), s('rustle', 0.6, { delay: 0.04 }), s('debris', 0.22, { rate: 1.3, delay: 0.2, length: 0.7 })] },
  // The pots, crates and kegs about the maps bursting (render/breakables.ts): clay that cracks and rattles down,
  // boards that split and clatter, a keg that bangs hollow with its hoops ringing as they fall.
  'break.pot': { level: 1.05, echo: 0.2, reach: 40, minor: true, gap: 0.04, layers: [s('break_rock', 0.55, { rate: 1.75, length: 0.45 }), s('hit_stone', 0.45, { rate: 1.6, length: 0.3 }), s('glass', 0.14, { rate: 0.75, length: 0.3, delay: 0.01 }), s('debris', 0.42, { rate: 1.7, delay: 0.07, length: 0.6 }), s('debris', 0.22, { rate: 2, delay: 0.3, length: 0.4, chance: 0.7 })] },
  'break.crate': { level: 1.05, echo: 0.22, reach: 40, minor: true, gap: 0.04, layers: [s('break_wood', 0.8, { rate: 1.15 }), s('hit_wood', 0.5, { rate: 1.1 }), s('hollow_wood', 0.35, { delay: 0.02, rate: 1.1 }), s('debris', 0.2, { rate: 1.3, delay: 0.16, length: 0.6 })] },
  'break.keg': { level: 1.05, echo: 0.25, reach: 40, minor: true, gap: 0.04, layers: [s('break_wood', 0.8, { rate: 0.92 }), s('hollow_wood', 0.55, { rate: 0.82 }), s('clang', 0.14, { rate: 1.35, delay: 0.14, length: 0.4 }), s('clang', 0.08, { rate: 1.6, delay: 0.32, length: 0.3, chance: 0.6 }), s('debris', 0.2, { delay: 0.18, length: 0.6 })] },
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
  /** Told to the rogue when her marked foe goes down and her shroud and step are hers again: a blade drawn bright, and a chime. */
  renewed: { level: 0.9, echo: 0.3, layers: [s('draw', 0.55, { rate: 1.25 }), s('chime', 0.3, { pick: 0, rate: 1.5, length: 0.7, delay: 0.06 }), s('shade', 0.2, { rate: 1.5, length: 0.5 }), t({ wave: 'triangle', freq: [[0, 660], [1, 1320]], attack: 0.02, release: 0.25, gain: 0.05, delay: 0.05 })] },
  /** Told to the player when the rogue's Killing Mark is put on them. */
  marked: { level: 0.92, echo: 0.3, layers: [s('bell_big', 0.34, { rate: 0.7, length: 2.2 }), s('shade', 0.3, { length: 1.2, rate: 0.9 }), thud(70, 40, 0.8, 0.2)] },

  // ----------------------------------------------- weight under Sorcha's spells
  'weight.cinderBolt': { echo: 0.3, layers: [s('blast', 0.5, { rate: 0.8, length: 0.6, lowpass: 3000 }), s('blast', 0.3, { rate: 1.35, length: 0.55 }), s('thump', 0.55, { rate: 0.85, lowpass: 900 }), s('flame', 0.21, { pick: 2, rate: 0.85, length: 0.4, delay: 0.03, lowpass: 2200 })] },
  /** The Cinder Bolt catching as it leaves the staff: recorded flame under the made-up puff in `bolt`. */
  'weight.cinderBoltLoose': { level: 0.5, echo: 0.14, layers: [s('flame', 0.5, { pick: 1, rate: 1.15, length: 0.16, lowpass: 2200 }), s('flame', 0.45, { pick: 0, rate: 1.7, length: 0.2, lowpass: 2600 }), s('puff', 0.3, { rate: 0.8 })] },
  /** A Cinder Bolt on a body, and the player's own one landing: a soft burst of flame, nothing bright. */
  'struck.cinderBolt': { level: 0.7, echo: 0.14, gap: 0.03, layers: [s('hit_flesh', 0.6, { rate: 0.9, lowpass: 2600 }), s('thump', 0.4, { lowpass: 900 }), s('flame', 0.3, { pick: 0, rate: 1.7, length: 0.24, lowpass: 2600 })] },
  'confirm.cinderBolt': { level: 0.7, echo: 0.06, gap: 0.05, layers: [s('flame', 0.4, { pick: 0, rate: 1.8, length: 0.22, lowpass: 2600 }), n({ filter: 'bandpass', q: 0.9, freq: [[0, 900], [1, 380]], attack: 0.004, release: 0.2, gain: 0.9 }), thud(170, 62, 0.2, 0.3)] },
  'weight.flameLance': { echo: 0.35, layers: [s('blast', 0.5, { rate: 1.15, length: 0.7 }), s('fire', 0.4, { length: 0.9, attack: 0.02 })] },
  /** Under the flare of the staff as Cinderfall is called: a real gout of fire going up. */
  'weight.cinderfallCall': { echo: 0.2, layers: [s('fireball', 0.3, { rate: 1.6, length: 0.5 })] },
  /**
   * Under Cinderfall's blast. A crack of stone at the first instant, one very big recorded blast with a
   * long tail and two smaller ones in front of it, the air thrown outward, rock breaking, the
   * ground still shaking, three falls of rubble, and the fire left burning.
   */
  'weight.cinderfall': { echo: 0.6, layers: [s('blast_big', 1), s('blast', 0.9, { rate: 0.72 }), s('boom', 0.9), s('hit_stone', 0.6, { rate: 0.7 }), s('break_rock', 0.7, { delay: 0.05, rate: 0.85 }), s('break_rock', 0.45, { delay: 0.17, rate: 0.7 }), s('whoosh_big', 0.5, { delay: 0.05, rate: 0.6, lowpass: 3200 }), s('quake', 0.5, { attack: 0.05 }), s('debris', 0.55, { delay: 0.35 }), s('debris', 0.45, { delay: 0.75, rate: 0.85 }), s('debris', 0.3, { delay: 1.2, rate: 1.1 }), s('fire', 0.45, { delay: 0.3, attack: 0.3, length: 2.4 })] },

  // -------------------------------------------------- Sorcha's other forms
  //
  // Stand-ins as well. Fire here is a recording of a blaze with shaped hiss over it, in the
  // manner of her standard spells.
  /** One sound for the three bolts of a volley: three quick spits of flame. */
  'fire.sparkFan': { level: 0.7, echo: 0.12, gap: 0.12, layers: [s('puff', 0.4, { rate: 1.5, length: 0.3 }), n({ filter: 'lowpass', freq: [[0, 3000], [1, 420]], attack: 0.008, release: 0.14, gain: 1.1 }), n({ filter: 'lowpass', freq: [[0, 3400], [1, 460]], attack: 0.008, release: 0.14, gain: 0.9, delay: 0.035 }), n({ filter: 'lowpass', freq: [[0, 2700], [1, 400]], attack: 0.008, release: 0.16, gain: 0.9, delay: 0.07 }), n({ source: 'crackle', filter: 'highpass', freq: 2200, drive: 3, attack: 0.01, hold: 0.06, release: 0.3, gain: 0.26 }), thud(170, 70, 0.12, 0.14)] },
  'impact.sparkFan': { level: 1.5, echo: 0.2, gap: 0.03, layers: [s('blast', 0.26, { rate: 1.8, length: 0.3 }), s('thump', 0.26, { rate: 1.2, lowpass: 1000 }), n({ source: 'crackle', filter: 'bandpass', q: 0.8, freq: 2800, drive: 3, attack: 0.01, hold: 0.05, release: 0.3, gain: 0.3 })] },
  'flesh.sparkFan': { level: 0.8, echo: 0.15, gap: 0.03, layers: [s('blast', 0.2, { rate: 2, length: 0.2 }), s('puff', 0.3, { rate: 1.6, length: 0.25 }), n({ source: 'white', filter: 'highpass', freq: 3400, attack: 0.005, release: 0.16, gain: 0.2 })] },
  /** Kilnbreath catching: a crack, and the jet opening. */
  'channel.kilnbreath': { level: 0.8, echo: 0.2, layers: [n({ source: 'white', filter: 'highpass', freq: 2400, release: 0.06, gain: 0.5 }), s('fire', 0.5, { length: 0.5, attack: 0.02, rate: 1.3 }), n({ filter: 'bandpass', q: 0.8, freq: [[0, 900], [1, 3200]], attack: 0.08, release: 0.2, gain: 1 })] },
  /** One breath of the beam, played with each of its pulses, so it is heard exactly as long as it burns. */
  'ray.kilnbreath': { level: 0.5, echo: 0.1, gap: 0.08, layers: [n({ source: 'white', filter: 'bandpass', q: 0.7, freq: [[0, 3600], [1, 3000]], attack: 0.03, release: 0.14, gain: 0.8 }), n({ source: 'brown', filter: 'lowpass', freq: 900, drive: 2, attack: 0.03, release: 0.14, gain: 0.4 }), s('fire', 0.3, { length: 0.2, attack: 0.03, rate: 1.4 }), n({ source: 'crackle', filter: 'highpass', freq: 2600, drive: 3, attack: 0.02, release: 0.12, gain: 0.14 })] },
  'struck.kilnbreath': { level: 0.7, echo: 0.1, gap: 0.09, layers: [n({ source: 'white', filter: 'highpass', freq: 4200, attack: 0.004, release: 0.12, gain: 0.3 }), s('puff', 0.26, { rate: 1.7, length: 0.2 })] },
  // Run dry: the flame chokes out in two coughs and a crackle, and a breath of smoke.
  'channelDry.kilnbreath': { level: 0.72, echo: 0.2, layers: [s('puff', 0.5, { rate: 1.35, length: 0.16 }), s('puff', 0.4, { rate: 1.6, length: 0.14, delay: 0.12 }), s('fire', 0.3, { rate: 0.8, length: 0.3, delay: 0.05 }), n({ source: 'crackle', filter: 'highpass', freq: 2200, drive: 3, attack: 0.01, release: 0.25, gain: 0.3 }), n({ filter: 'lowpass', freq: [[0, 1800], [1, 200]], attack: 0.01, release: 0.5, gain: 0.5 })] },
  'channelEnd.kilnbreath': { level: 0.7, echo: 0.2, layers: [s('puff', 0.4, { rate: 1.1 }), n({ filter: 'lowpass', freq: [[0, 2600], [1, 300]], attack: 0.01, release: 0.4, gain: 0.7 })] },
  /** A ball of frost lobbed underhand. Its landing is the Frost Ring's own sound. */
  'fire.thrownRing': { level: 0.9, echo: 0.2, layers: [s('whoosh', 0.6, { rate: 0.9 }), s('ice', 0.3, { pick: 1, length: 0.5, rate: 1.3 }), s('cloth', 0.3), shimmer(2600, 6200, 0.35, 0.3)] },
  // The ball of frost lands with weight and bursts, so the ground under it is heard as well as the ice.
  'impact.thrownRing': { level: 0.95, echo: 0.25, layers: [s('ice', 0.5, { pick: 0, length: 0.6 }), s('glass', 0.3, { rate: 1.3, length: 0.4 }), s('thump', 0.3, { lowpass: 900 }), thud(130, 60, 0.12, 0.1)] },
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
  /** A blow on a wall of solid ice: a hard, deep thock with chips flying, not a tinkle of glass. */
  'barrierHit.rimewall': { level: 1.6, echo: 0.25, gap: 0.04, layers: [s('ice', 0.44, { pick: 0, length: 0.4 }), s('glass', 0.2, { rate: 1.3, length: 0.3 }), s('knock', 0.3, { rate: 0.9 }), s('hit_stone', 0.26, { rate: 1.2, length: 0.2, lowpass: 2500 }), thud(150, 70, 0.08, 0.14)] },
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
  /**
   * A hatchet is half the weight of the axe: a quick flick and a thin whistle. Each of the pair is heard, since the
   * rhythm is the point. It tumbles head over haft, so the whistle comes twice, and the haft knocks on the way out:
   * a knife only hisses.
   */
  'fire.hatchet': { level: 1.0, echo: 0.12, gap: 0.05, layers: [s('whoosh', 0.5, { rate: 1.2, length: 0.16 }), s('whoosh', 0.36, { rate: 1.1, length: 0.18, delay: 0.08 }), s('draw', 0.16, { rate: 1.3, length: 0.2 }), s('gear_plate', 0.2), s('hit_wood', 0.12, { rate: 1.4, length: 0.08, lowpass: 2200 }), thud(120, 60, 0.08, 0.07)] },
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
  //
  // Sunhammer is four sounds: an anvil's weight of iron dropped from the sky, with the ring of the
  // anvil it lands on. The call is where she stands and is kept light, because the blow is the
  // thing. The fall is the rush of something heavy coming down, from where it will land
  // (`hammerFall` in audio.ts, since it lasts as long as the fall does). Then it lands on someone or
  // on no one, and those two are made to differ from the call onwards. A hammer sent at someone is
  // called with a short bright note, whistles as it falls, and lands as heavy iron slammed into the
  // ground with a smith's hammer on an anvil in it: low and short first, the ring second and kept
  // under the weight. One that will find bare ground has no brightness at all and lands as a dull
  // thump. The player's own hits land a second, deeper blow close by (`confirm.sunhammer`) and the
  // anvil's ring over it (`confirm.sunhammerRing`).
  'strikeCall.sunhammer': { level: 0.5, echo: 0.15, layers: [s('whoosh', 0.55, { rate: 0.8 }), s('gear_plate', 0.22), shimmer(1100, 2600, 0.16, 0.14)] },
  'strikeCall.sunhammerAimed': { level: 0.5, echo: 0.15, layers: [s('whoosh', 0.55, { rate: 0.85 }), s('gear_plate', 0.22), t({ wave: 'triangle', freq: [[0, 1175], [1, 1568]], attack: 0.008, release: 0.13, gain: 0.03 }), shimmer(1100, 2600, 0.16, 0.1), shimmer(2400, 6200, 0.16, 0.14)] },
  'strikeLand.sunhammer': { level: 0.7, echo: 0.32, layers: [s('slam', 0.9, { rate: 0.92, lowpass: 5000 }), s('slam', 0.63, { rate: 0.6, lowpass: 1500, delay: 0.004 }), s('forge', 0.8, { rate: 0.86, length: 0.34 }), s('anvil', 0.3, { rate: 0.9, length: 0.18 }), s('anvil_ring', 0.085, { rate: 0.8, length: 0.6 }), s('land', 0.63, { rate: 0.75 }), s('hit_heavy', 0.6, { rate: 0.9 }), s('thump', 0.5, { rate: 0.85 }), s('boom', 0.1, { length: 0.4 }), s('break_rock', 0.35, { delay: 0.03, rate: 0.6, lowpass: 3000 }), s('debris', 0.14, { delay: 0.12, rate: 0.8, lowpass: 3000 }), n({ source: 'white', filter: 'lowpass', freq: 4200, release: 0.025, gain: 0.42 }), n({ source: 'white', filter: 'highpass', freq: 3200, release: 0.05, gain: 0.4 }), ...ring([784, 1175, 1568], 0.45, 0.04), shimmer(6400, 1800, 0.3, 0.24), thud(170, 48, 0.32, 0.3), thud(300, 110, 0.16, 0.2)] },
  'strikeMiss.sunhammer': { level: 0.7, echo: 0.25, layers: [s('hit_stone', 0.6, { rate: 0.8 }), s('land', 0.5, { rate: 0.8 }), s('thump', 0.5, { lowpass: 800 }), s('slam', 0.18, { rate: 0.7, length: 0.2, lowpass: 900 }), n({ source: 'brown', filter: 'lowpass', freq: [[0, 900], [1, 300]], attack: 0.01, release: 0.3, gain: 0.5 }), thud(120, 50, 0.16, 0.2)] },
  'barrier.lightwall': { echo: 0.4, layers: [s('choir', 0.4, { pick: 0, length: 1.8, attack: 0.08 }), s('glass', 0.2, { rate: 1.4, length: 0.4 }), ...ring([523, 784, 1047], 1.1, 0.07), shimmer(900, 5200, 0.7, 0.5)] },
  'barrierHit.lightwall': { echo: 0.3, gap: 0.04, layers: [s('glass', 0.36, { rate: 1.25, length: 0.4 }), s('bell', 0.24, { rate: 1.4, length: 0.5 }), s('thump', 0.3, { lowpass: 900 })] },
  'barrierEnd.lightwall': { level: 0.65, echo: 0.3, layers: [s('puff', 0.4), shimmer(4200, 700, 0.5, 0.4), t({ wave: 'triangle', freq: [[0, 784], [1, 392]], release: 0.5, gain: 0.05 })] },
  'barrierBreak.lightwall': { level: 1.14, echo: 0.45, layers: [s('glass', 0.9), s('glass', 0.6, { delay: 0.08, rate: 0.8 }), s('bell', 0.3, { rate: 0.8 }), shimmer(6000, 900, 0.6, 0.5)] },
  'zone.sunward': { level: 1.09, echo: 0.4, layers: [s('bell', 0.4, { pick: 1 }), s('choir', 0.36, { pick: 1, length: 2.2, attack: 0.1 }), s('fire', 0.3, { length: 1.6, attack: 0.15 }), ...ring([392, 587, 784], 1.2, 0.06)] },
  /**
   * Radiant Rebuff: holy fire thrown out from her like a door kicked open. A deep blow first, then
   * the roar of the flame going out and burning a moment, with a horn and voices under it. Each
   * enemy it throws is a heavy blow of its own (`struck.radiantRebuff`).
   */
  'cast.radiantRebuff': { level: 1, echo: 0.4, layers: [s('blast', 0.7, { rate: 0.7, lowpass: 2600, length: 0.6 }), s('drum', 0.9, { rate: 0.5, pick: 0 }), s('thump', 0.7, { rate: 0.8 }), s('whoosh_big', 0.9, { rate: 0.7 }), s('flame', 0.8, { pick: 1, rate: 0.8, lowpass: 2600, length: 0.6 }), s('flame', 0.5, { pick: 2, rate: 0.75, delay: 0.08, lowpass: 2200, length: 0.6 }), s('fire', 0.4, { pick: 0, attack: 0.1, length: 0.8, delay: 0.1 }), s('choir', 0.3, { rate: 0.8, attack: 0.04, length: 1.1 }), s('horn', 0.3, { pick: 1, rate: 0.75, attack: 0.03, length: 0.8 }), s('gear_plate', 0.25), ...ring([196, 294, 392], 0.7, 0.05), n({ filter: 'bandpass', q: 0.8, freq: [[0, 500], [0.2, 1600], [1, 500]], attack: 0.02, hold: 0.1, release: 0.5, gain: 1.2 }), thud(170, 42, 0.55, 0.45)] },
  'struck.radiantRebuff': { level: 0.8, echo: 0.22, layers: [s('hit_heavy', 0.8, { rate: 0.85 }), s('hit_flesh', 0.5), s('thump', 0.5, { rate: 0.85 }), s('whoosh', 0.45, { rate: 0.8, delay: 0.03 }), s('flame', 0.3, { pick: 0, rate: 1.5, length: 0.3, lowpass: 2600 }), thud(150, 50, 0.25, 0.25)] },
  'zone.aegis': { level: 0.91, echo: 0.6, layers: [s('bell_big', 0.8), s('choir', 0.6, { pick: 0, attack: 0.1 }), s('horn', 0.3, { pick: 1, length: 2 }), ...ring([262, 392, 523, 784], 2, 0.08), thud(98, 49, 1.2, 0.3)] },

  // ------------------------------------------------------------ necromancer
  'fire.marrowLance': { level: 0.92, echo: 0.2, layers: [s('bone', 0.6), s('whoosh', 0.6, { rate: 0.85 }), s('shade', 0.22, { length: 0.6, rate: 1.2 }), n({ filter: 'bandpass', q: 2, freq: [[0, 500], [1, 1400]], attack: 0.02, release: 0.28, gain: 0.6 })] },
  'impact.marrowLance': { echo: 0.25, layers: [s('bone', 0.8), s('bone', 0.5, { delay: 0.04, rate: 0.8 }), s('knock', 0.36), s('puff', 0.24)] },
  'flesh.marrowLance': { echo: 0.2, layers: [s('bone', 0.6), s('squish', 0.4)] },
  /** Through one body and on into the next: the crack of it breaking through. */
  'skewer.marrowLance': { level: 0.9, echo: 0.25, layers: [s('bone', 0.8, { rate: 0.75 }), s('break_rock', 0.22, { rate: 1.6, length: 0.3 }), s('squish', 0.35, { rate: 0.85, delay: 0.015 }), s('knock', 0.4, { rate: 0.7 }), thud(120, 45, 0.22, 0.3)] },
  'channel.witheringGrasp': { level: 0.87, echo: 0.3, layers: [s('shade', 0.6), s('breath', 0.4, { rate: 0.7 }), s('wind', 0.3, { length: 1.5, attack: 0.2, lowpass: 900 }), n({ source: 'brown', filter: 'bandpass', q: 3, freq: [[0, 180], [1, 420]], attack: 0.3, release: 0.6, gain: 0.5 })] },
  /** Played over and over while the grasp is held. */
  'pulse.witheringGrasp': { level: 0.85, echo: 0.25, layers: [s('shade', 0.34, { length: 1.1 }), s('breath', 0.22, { rate: 0.8 }), n({ source: 'brown', filter: 'bandpass', q: 3, freq: [[0, 420], [0.5, 240], [1, 420]], attack: 0.3, release: 0.6, gain: 0.34 })] },
  /** A foe drained dry: the last of them drunk down in one long draught. */
  'drink.witheringGrasp': { level: 0.9, echo: 0.35, layers: [s('shade', 0.6, { rate: 0.7, length: 1.2 }), s('breath', 0.5, { rate: 0.6 }), s('whoosh', 0.4, { rate: 0.6, delay: 0.02 }), n({ source: 'brown', filter: 'bandpass', q: 2, freq: [[0, 900], [1, 160]], attack: 0.02, release: 0.7, gain: 0.6 }), thud(90, 40, 0.4, 0.3)] },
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
  // A foe's shot going past the player's head (`FLYBY` in director.ts). Each swells to its nearest at 0.08 s, played
  // backwards up to there, and falls away lower, as a thing rushing past does.
  /** Knives and thorns: a thin, high whistle. */
  'flyby.blade': { level: 0.8, echo: 0.04, gap: 0.06, layers: [s('whoosh', 0.5, { until: 0.08, length: 0.08, rate: 1.7 }), s('whoosh', 0.42, { delay: 0.07, rate: 1.25, length: 0.2 }), n({ source: 'white', filter: 'bandpass', q: 5, freq: [[0, 5200], [0.35, 4600], [1, 2200]], attack: 0.07, release: 0.16, gain: 0.5 })] },
  /** Axes and rings: turning over and over as they go. */
  'flyby.spin': { level: 0.8, echo: 0.04, gap: 0.06, layers: [s('whoosh_big', 0.55, { until: 0.08, length: 0.1, rate: 1.1 }), s('whoosh', 0.45, { delay: 0.07, length: 0.12 }), s('whoosh', 0.34, { delay: 0.14, rate: 0.85, length: 0.14 }), n({ filter: 'bandpass', q: 3, freq: [[0, 1600], [1, 700]], attack: 0.07, release: 0.2, gain: 0.5 })] },
  /** Fire: a roar of flame and crackle. */
  'flyby.fire': { level: 0.8, echo: 0.04, gap: 0.06, layers: [s('whoosh_big', 0.5, { until: 0.08, length: 0.1, rate: 1.2 }), s('fire', 0.55, { delay: 0.05, length: 0.3, attack: 0.03, rate: 1.2 }), n({ filter: 'bandpass', q: 1.5, freq: [[0, 2400], [1, 600]], attack: 0.07, release: 0.22, gain: 0.6 }), n({ source: 'crackle', filter: 'highpass', freq: 1800, attack: 0.05, release: 0.2, gain: 0.25 })] },
  /** Bone and grave-light: a hollow moan. */
  'flyby.bone': { level: 0.8, echo: 0.04, gap: 0.06, layers: [s('whoosh', 0.55, { until: 0.08, length: 0.08, rate: 1.3 }), s('shade', 0.25, { delay: 0.05, rate: 1.4, length: 0.25 }), n({ filter: 'bandpass', q: 4, freq: [[0, 1800], [1, 800]], attack: 0.07, release: 0.18, gain: 0.5 })] },
  /** Holy light: a bright breath with a ring in it. */
  'flyby.light': { level: 0.8, echo: 0.04, gap: 0.06, layers: [s('whoosh', 0.45, { until: 0.08, length: 0.08, rate: 1.4 }), shimmer(4200, 1800, 0.3, 0.35), t({ wave: 'sine', freq: [[0, 1560], [1, 1180]], attack: 0.06, release: 0.2, gain: 0.08 })] },
  /** Lightning: a crackling buzz. */
  'flyby.arc': { level: 0.8, echo: 0.04, gap: 0.06, layers: [s('whoosh', 0.35, { until: 0.08, length: 0.08, rate: 1.5 }), s('zap', 0.35, { delay: 0.06, rate: 1.2, length: 0.2 }), n({ source: 'crackle', filter: 'highpass', freq: 2400, attack: 0.07, release: 0.15, gain: 0.35 })] },
  /** A lobbed flask, sloshing as it tumbles. */
  'flyby.flask': { level: 0.8, echo: 0.04, gap: 0.06, layers: [s('whoosh', 0.5, { until: 0.08, length: 0.1, rate: 0.95 }), s('bubble', 0.3, { delay: 0.05, rate: 1.3, length: 0.3 }), n({ filter: 'bandpass', q: 2, freq: [[0, 1200], [1, 500]], attack: 0.07, release: 0.2, gain: 0.45 })] },
  'fire.knife': { echo: 0.08, gap: 0.04, layers: [s('whoosh', 0.44, { rate: 1.5, length: 0.2 }), s('draw', 0.22, { rate: 1.3, length: 0.2 })] },
  'impact.knife': { level: 1.4, echo: 0.15, gap: 0.03, layers: [s('knock', 0.45, { rate: 1.5 }), s('hit_wood', 0.2, { rate: 1.7, length: 0.12 }), s('clang', 0.16, { rate: 1.6, length: 0.25 })] },
  // A light blade going in has a dull knock of meat under its edge, or it is only a hiss.
  'flesh.knife': { level: 0.90, echo: 0.1, gap: 0.03, layers: [s('slice', 0.5), s('hit_flesh', 0.34, { rate: 1.2, lowpass: 3200 }), thud(190, 70, 0.1, 0.08)] },
  'fire.venomBlade': { level: 0.93, echo: 0.1, gap: 0.08, layers: [s('draw', 0.4), s('whoosh', 0.6, { rate: 1.25 }), s('whoosh', 0.4, { rate: 1.45, delay: 0.03 }), n({ source: 'white', filter: 'highpass', freq: 5000, attack: 0.02, release: 0.25, gain: 0.1 })] },
  'impact.venomBlade': { level: 1.4, echo: 0.15, gap: 0.03, layers: [s('knock', 0.4, { rate: 1.4 }), s('hit_wood', 0.2, { rate: 1.6, length: 0.12 }), s('bubble', 0.2, { length: 0.5, rate: 1.4 })] },
  'flesh.venomBlade': { level: 0.92, echo: 0.1, gap: 0.03, layers: [s('slice', 0.55), s('squish', 0.4, { rate: 1.2 }), s('bubble', 0.2, { length: 0.6 })] },
  'cast.nightshroud': { level: 0.55, echo: 0.2, layers: [s('puff', 0.6), s('cloth', 0.5), s('breath', 0.3, { rate: 0.8 }), n({ filter: 'lowpass', freq: [[0, 2400], [1, 200]], attack: 0.02, release: 0.7, gain: 0.7 })] },
  'stanceEnd.veiled': { level: 0.93, echo: 0.1, layers: [s('cloth', 0.44), s('whoosh', 0.3, { rate: 1.3, length: 0.25 })] },
  'teleport.rogue': { level: 0.85, echo: 0.25, layers: [s('whoosh', 0.7, { rate: 1.3 }), s('puff', 0.5, { delay: 0.05 }), s('cloth', 0.36), n({ filter: 'bandpass', q: 2.4, freq: [[0, 500], [1, 4200]], attack: 0.06, swell: true, release: 0.03, gain: 1.4 })] },
  /** Duskstep pressed again: the step played backwards, rushing in and stopping dead where she left from. */
  'return.rogue': { level: 0.85, echo: 0.25, layers: [s('whoosh', 0.7, { rate: 1.2, until: 0.16, length: 0.3 }), s('shade', 0.3, { rate: 1.4, length: 0.4 }), s('puff', 0.42, { rate: 0.85, delay: 0.14 }), s('knock', 0.22, { rate: 0.8, delay: 0.15 }), n({ filter: 'bandpass', q: 2.4, freq: [[0, 4200], [1, 500]], attack: 0.02, release: 0.18, gain: 1.2 })] },
  'cast.killingMark': { echo: 0.3, layers: [s('draw', 0.6, { rate: 0.8 }), s('anvil', 0.24, { rate: 0.6, length: 0.9 }), s('shade', 0.26, { length: 0.7, rate: 1.3 }), thud(73, 55, 0.6, 0.14)] },
  'struck.killingMark': { level: 0.74, echo: 0.25, layers: [s('slice', 0.8), s('hit_heavy', 0.7), s('glass', 0.2, { rate: 1.5, length: 0.3 })] },

  // ------------------------------------------------------------------ druid
  /** Thorns spat from the hand: the volley is green wood, so it knocks and has a little weight, not only air. */
  'fire.thorn': { level: 1.06, echo: 0.08, gap: 0.05, layers: [s('whoosh', 0.4, { rate: 1.6, length: 0.18, lowpass: 6000 }), s('rustle', 0.3, { length: 0.25, rate: 1.3, lowpass: 7000 }), s('knock', 0.3, { rate: 1.5 }), s('hit_wood', 0.16, { rate: 1.6, length: 0.08, lowpass: 2600, delay: 0.01 }), thud(180, 80, 0.06, 0.1)] },
  'impact.thorn': { level: 1.18, echo: 0.12, gap: 0.03, layers: [s('hit_wood', 0.36, { rate: 1.6, length: 0.2 }), s('knock', 0.26, { rate: 1.7 })] },
  'flesh.thorn': { level: 1.38, echo: 0.1, gap: 0.03, layers: [s('slice', 0.26, { rate: 1.3 }), s('knock', 0.2, { rate: 1.7 }), s('hit_flesh', 0.18, { rate: 1.35, lowpass: 3000 }), thud(210, 80, 0.08, 0.06)] },
  'cast.brambleHide': { level: 0.97, echo: 0.2, layers: [s('rustle', 0.7, { lowpass: 6000 }), s('creak', 0.5), s('hit_wood', 0.34, { rate: 0.8, delay: 0.1 }), s('rustle', 0.44, { delay: 0.2, rate: 0.8, lowpass: 6000 })] },
  'strikeCall.snaringRoots': { level: 0.80, echo: 0.25, layers: [s('creak', 0.6, { rate: 0.8 }), s('quake', 0.3, { length: 1 }), s('rustle', 0.44)] },
  'strikeLand.snaringRoots': { echo: 0.35, layers: [s('break_wood', 0.7), s('break_rock', 0.34, { rate: 1.2, length: 0.8 }), s('rustle', 0.6), s('creak', 0.5, { delay: 0.1 }), s('debris', 0.26, { delay: 0.15, length: 0.7 })] },
  'cast.direCat': { level: 0.81, echo: 0.25, layers: [s('cat', 0.8), s('rustle', 0.44), s('whoosh', 0.5, { rate: 1.2 }), s('puff', 0.26)] },
  /** A great cat's paw: the swipe of air, the claws, and the weight of the paw behind them. */
  'melee.direCat': { level: 0.88, echo: 0.1, gap: 0.05, layers: [s('whoosh', 0.5, { rate: 1.5, length: 0.2, lowpass: 7000 }), s('slice', 0.4, { rate: 1.2, delay: 0.03 }), s('thump', 0.18, { rate: 1.4, lowpass: 1500, delay: 0.03 }), thud(140, 60, 0.06, 0.08, 0.03), s('cat', 0.3, { chance: 0.15, length: 0.7 })] },
  'cast.elderbear': { level: 1.14, echo: 0.4, layers: [s('bear', 0.9), s('thump', 0.6, { rate: 0.8 }), s('rustle', 0.44), s('quake', 0.26, { length: 0.8 })] },
  'melee.elderbear': { level: 0.92, echo: 0.15, gap: 0.05, layers: [s('whoosh_big', 0.6, { rate: 1.1, length: 0.4 }), s('thump', 0.36, { delay: 0.05 }), s('bear', 0.3, { chance: 0.25, length: 0.8 })] },
  'stanceEnd.cat': { level: 0.84, echo: 0.15, layers: [s('rustle', 0.44, { length: 0.5 }), s('puff', 0.34), s('cloth', 0.26)] },
  'stanceEnd.bear': { level: 0.69, echo: 0.15, layers: [s('rustle', 0.5, { length: 0.6 }), s('puff', 0.4, { rate: 0.85 }), s('cloth', 0.26)] },

  // ----------------------------------------------------------------- cleric
  'fire.rebuke': { echo: 0.2, layers: [s('whoosh', 0.4, { rate: 1.3, length: 0.3 }), s('puff', 0.3, { rate: 1.4, length: 0.4 }), s('chime', 0.2, { pick: 1, length: 0.5, rate: 1.2 }), t({ wave: 'triangle', freq: [[0, 1175], [1, 880]], release: 0.25, gain: 0.06 })] },
  'impact.rebuke': { level: 0.85, echo: 0.3, layers: [s('thump', 0.44, { rate: 1.2 }), s('bell', 0.24, { rate: 1.5, length: 0.5 }), s('puff', 0.34), shimmer(4800, 1600, 0.3, 0.34)] },
  'flesh.rebuke': { echo: 0.25, layers: [s('puff', 0.3), s('bell', 0.22, { rate: 1.5, length: 0.5 }), shimmer(4800, 1600, 0.25, 0.26)] },
  'cast.mendingLight': { level: 1.16, echo: 0.3, layers: [s('chime', 0.44, { pick: 2 }), s('choir', 0.22, { pick: 1, length: 1.2, attack: 0.1 }), t({ wave: 'triangle', freq: [[0, 660], [1, 990]], attack: 0.05, release: 0.5, gain: 0.06 }), shimmer(1400, 5200, 0.5, 0.34)] },
  'zone.vigil': { level: 1.9, echo: 0.4, layers: [s('bell', 0.44, { rate: 0.8, pick: 2 }), s('choir', 0.4, { pick: 1, length: 2.4, attack: 0.15 }), s('chime', 0.22, { pick: 0, length: 1.6 }), ...ring([440, 660, 880], 1.2, 0.05), t({ wave: 'triangle', freq: 220, soften: 900, attack: 0.15, release: 1.4, gain: 0.06 })] },
  'cast.wingedVow': { level: 1.09, echo: 0.25, layers: [s('wings', 0.8), s('wings', 0.6, { delay: 0.22 }), s('whoosh_big', 0.5), s('cloth', 0.4), s('chime', 0.18, { pick: 1, length: 0.6 })] },
  /** Rung on each friend a Chorus of Dawn reaches, as it arrives. */
  'reach.chorusOfDawn': { level: 0.72, echo: 0.5, layers: [s('chime', 0.6), s('bell', 0.3, { rate: 1.5 }), s('choir', 0.22, { pick: 0, length: 0.6, attack: 0.02 })] },
  'burst.chorusOfDawn': { echo: 0.6, layers: [s('choir', 0.9, { pick: 0, attack: 0.05 }), s('choir', 0.5, { pick: 1, delay: 0.1, attack: 0.1 }), s('bell_big', 0.5), s('chime', 0.4, { pick: 0 }), s('wings', 0.34), ...ring([262, 330, 392, 523, 784], 2.2, 0.09), shimmer(800, 7000, 1.2, 0.6)] },

  // ----------------------------------------------------------------- shaman
  /**
   * The Skyfork is thrown many times a minute, so it is the sound of the shaman. Its spark alone was all hiss, a
   * fizz with nothing under it; now a short crack of thunder and a knock give it weight, the spark kept over them.
   */
  'fire.skyfork': { level: 1.48, echo: 0.25, layers: [s('zap', 0.5, { lowpass: 7500 }), s('thunder', 0.3, { rate: 1.8, length: 0.26, lowpass: 2400 }), s('whoosh', 0.24, { rate: 1.4, length: 0.22 }), n({ source: 'white', filter: 'highpass', freq: 3200, release: 0.04, gain: 0.16 }), t({ wave: 'sawtooth', freq: [[0, 220], [1, 110]], soften: 1200, release: 0.12, gain: 0.1 }), thud(150, 55, 0.12, 0.12)] },
  'impact.skyfork': { level: 1.26, echo: 0.35, layers: [s('zap', 0.6, { rate: 0.9 }), s('thunder', 0.24, { length: 0.7, rate: 1.4 }), s('hit_stone', 0.24)] },
  'flesh.skyfork': { level: 1.75, echo: 0.3, layers: [s('zap', 0.7), s('thunder', 0.16, { length: 0.5, rate: 1.6 })] },
  // Lightning that strikes has a crack with weight in it, not only the fizz of the spark: each jump of the fork
  // snaps in the middle of the sound and knocks under it, so a chain through three foes is not three hisses.
  'arc.skyfork': { level: 1.38, echo: 0.25, gap: 0.04, layers: [s('zap', 0.44, { rate: 1.25, length: 0.25, lowpass: 8000 }), s('thunder', 0.28, { rate: 1.9, length: 0.28, lowpass: 2600 }), n({ source: 'crackle', filter: 'bandpass', q: 0.8, freq: 2600, drive: 3, attack: 0.005, hold: 0.04, release: 0.1, gain: 0.18 }), thud(150, 60, 0.1, 0.12)] },
  'cast.wellspringTotem': { level: 0.83, echo: 0.25, layers: [s('hit_wood', 0.7, { rate: 0.8 }), s('thump', 0.44), s('rattle', 0.34), s('splash', 0.4, { delay: 0.1, length: 1.2 }), s('bubble', 0.3, { delay: 0.2, length: 1.2 })] },
  'cast.graniteTotem': { level: 0.63, echo: 0.3, layers: [s('hit_wood', 0.7, { rate: 0.7 }), s('thump', 0.5), s('hit_stone', 0.6, { delay: 0.05 }), s('break_rock', 0.34, { delay: 0.1, rate: 1.2, length: 0.8 }), s('rattle', 0.34)] },
  /** The shaman's own part in calling the Thunderhead. The totem's arrival has the thunder. */
  'cast.thunderhead': { echo: 0.3, layers: [s('rattle', 0.5), s('drum', 0.6, { rate: 0.9 }), s('whoosh_big', 0.44, { rate: 0.9 }), s('wind', 0.3, { length: 1.2, attack: 0.1 })] },
  'summon.thunderheadTotem': { level: 0.80, echo: 0.6, layers: [s('hit_wood', 0.9, { rate: 0.6 }), s('thunder', 0.8), s('quake', 0.44, { length: 1.2 }), s('zap', 0.5, { delay: 0.1 }), s('drum', 0.8, { rate: 0.75 }), s('drum', 0.6, { delay: 0.2, rate: 0.65 }), thud(70, 28, 1, 0.34)] },
  'arc.thunderhead': { level: 1.18, echo: 0.35, gap: 0.05, layers: [s('zap', 0.6), s('thunder', 0.2, { length: 0.5, rate: 1.6 })] },
  'burst.thunderhead': { level: 0.62, echo: 0.5, gap: 0.15, layers: [s('thunder', 0.7, { rate: 1.1, length: 2.4 }), s('blast', 0.4, { rate: 1.2, length: 0.6 }), s('zap', 0.5)] },
  'cast.galeleap': { level: 0.92, echo: 0.25, layers: [s('wind', 0.7, { attack: 0.05, length: 1.6 }), s('whoosh_big', 0.8), s('cloth', 0.4), s('rattle', 0.24)] },
  'summonEnd.totem': { level: 0.75, echo: 0.25, gap: 0.05, layers: [s('break_wood', 0.6, { length: 0.8 }), s('hit_wood', 0.44, { rate: 0.8 }), s('rattle', 0.34)] },

  // ------------------------------------------- the templar's other forms
  //
  // From here down, the other forms of six heroes. Stand-ins, as Sorcha's and Ragnor's are:
  // made from the recordings the game has, each in its hero's own voice.
  /** A slow star: a low hum going out, and a bright burst where it ends. */
  'fire.noonstar': { level: 0.8, echo: 0.25, layers: [s('whoosh_big', 0.5, { rate: 0.8, length: 0.8 }), s('choir', 0.2, { pick: 0, length: 0.9, attack: 0.05 }), ...ring([440, 660], 0.7, 0.06), shimmer(1200, 3600, 0.6, 0.3)] },
  'impact.noonstar': { level: 0.9, echo: 0.4, layers: [s('blast', 0.4, { rate: 1.3, length: 0.6 }), s('anvil', 0.4, { rate: 0.8 }), s('thump', 0.5), ...ring([523, 784, 1047], 0.9, 0.07), shimmer(5600, 1400, 0.5, 0.45)] },
  'flesh.noonstar': { level: 0.9, echo: 0.35, layers: [s('blast', 0.34, { rate: 1.4, length: 0.5 }), s('hit_heavy', 0.44, { lowpass: 2400 }), ...ring([523, 784], 0.7, 0.06), shimmer(5600, 1400, 0.4, 0.36)] },
  /** The mace is not thrown: a heavy swing through the air, and the bell of its head. */
  'melee.tollingMace': { level: 0.73, echo: 0.2, gap: 0.05, layers: [s('whoosh_big', 0.7, { rate: 1.05, length: 0.45 }), s('gear_plate', 0.36), s('bell', 0.2, { rate: 0.7, length: 0.6, delay: 0.08 }), s('chain', 0.14, { length: 0.3, chance: 0.5 })] },
  'cast.daymantle': { level: 1.29, echo: 0.3, layers: [s('cloth', 0.44), s('chime', 0.36, { pick: 0, length: 0.9 }), s('choir', 0.24, { pick: 0, length: 1.2, attack: 0.08 }), ...ring([587, 880], 0.7, 0.06), shimmer(900, 4800, 0.5, 0.4)] },
  /** The wall that rolls: the Lightwall's raising, lower, with stone grinding under it. */
  'barrier.rollingDawn': { level: 0.95, echo: 0.4, layers: [s('choir', 0.36, { pick: 0, length: 1.6, attack: 0.08 }), s('quake', 0.3, { length: 1.4, attack: 0.1 }), s('glass', 0.2, { rate: 1.2, length: 0.4 }), ...ring([392, 587, 784], 1.1, 0.07), shimmer(700, 4200, 0.8, 0.45)] },
  /** One wall across the whole field. Her part is plate and stone; the wall's own is the great bell. */
  'cast.curtainOfDay': { level: 0.9, echo: 0.3, layers: [s('gear_plate', 0.5), s('hit_stone', 0.5, { rate: 0.7 }), s('whoosh_big', 0.5, { rate: 0.8 })] },
  'barrier.curtainOfDay': { level: 1.32, echo: 0.6, layers: [s('bell_big', 0.7), s('choir', 0.6, { pick: 0, attack: 0.1 }), s('glass', 0.3, { rate: 1.1, length: 0.6 }), s('horn', 0.26, { pick: 1, length: 1.8 }), ...ring([262, 392, 523, 784], 1.8, 0.08), shimmer(600, 5200, 1.1, 0.5)] },
  'zone.pilgrimsHalo': { level: 1.51, echo: 0.35, layers: [s('bell', 0.36, { pick: 1, rate: 1.2 }), s('choir', 0.3, { pick: 1, length: 1.8, attack: 0.1 }), s('chime', 0.24, { pick: 2, length: 1 }), ...ring([523, 784, 1047], 1, 0.05)] },
  'zone.scouringLight': { level: 0.78, echo: 0.45, layers: [s('bell', 0.44, { pick: 1, rate: 0.8 }), s('fire', 0.5, { length: 1.8, attack: 0.1 }), s('choir', 0.3, { pick: 1, length: 2, attack: 0.1, rate: 0.9 }), ...ring([330, 494, 660], 1.2, 0.06), n({ source: 'crackle', filter: 'bandpass', q: 0.8, freq: 2600, drive: 2, attack: 0.05, hold: 0.3, release: 0.6, gain: 0.2 })] },
  /** She plants herself: plate settling, and one held note that says nothing gets through. */
  'cast.steadfastLight': { level: 0.95, echo: 0.3, layers: [s('hit_plate', 0.4, { rate: 0.8 }), s('gear_plate', 0.5), s('bell', 0.36, { pick: 0, rate: 1.1, length: 1.1 }), ...ring([784, 1175], 1, 0.06), shimmer(2400, 6000, 0.3, 0.4)] },
  'cast.gildedWake': { level: 0.85, echo: 0.25, layers: [s('whoosh_big', 0.7, { rate: 1.1 }), s('gear_plate', 0.5), s('chime', 0.26, { pick: 1, length: 0.8 }), shimmer(1000, 5200, 0.35, 0.5)] },
  /** What she leaves behind for her friends: a bright scatter where she set off. */
  'burst.gildedWake': { level: 1.21, echo: 0.3, layers: [s('chime', 0.4, { pick: 0, length: 1.2 }), s('wings', 0.3, { length: 0.6 }), ...ring([660, 990, 1320], 0.8, 0.05), shimmer(5200, 1600, 0.6, 0.3)] },
  /** The crown: the Aegis's bell and horn, on her alone. */
  'cast.suncrowned': { level: 1.08, echo: 0.55, layers: [s('bell_big', 0.7, { rate: 1.15 }), s('choir', 0.5, { pick: 0, attack: 0.08 }), s('horn', 0.36, { pick: 1, length: 1.6, rate: 1.1 }), s('gear_plate', 0.4), ...ring([330, 494, 660, 990], 1.6, 0.08), thud(110, 55, 0.9, 0.26)] },

  // --------------------------------------- the necromancer's other forms
  /** Six small bones at once: one sound for the handful. */
  'fire.knucklebone': { level: 1.62, echo: 0.12, gap: 0.12, layers: [s('bone', 0.6, { rate: 1.3 }), s('rattle', 0.5, { length: 0.3 }), s('whoosh', 0.44, { rate: 1.3, length: 0.25 }), s('bone', 0.4, { rate: 1.5, delay: 0.04 })] },
  'impact.knucklebone': { level: 2.40, echo: 0.15, gap: 0.04, layers: [s('bone', 0.5, { rate: 1.4 }), s('knock', 0.3, { rate: 1.5 })] },
  'flesh.knucklebone': { level: 1.1, echo: 0.12, gap: 0.04, layers: [s('bone', 0.44, { rate: 1.4 }), s('squish', 0.26, { rate: 1.2 })] },
  /** A light that drifts after someone: a breath and a thin voice, no weight to it at all. */
  'fire.corpseCandle': { level: 0.9, echo: 0.3, layers: [s('shade', 0.4, { length: 0.9, rate: 1.3 }), s('breath', 0.3, { rate: 1.2 }), s('puff', 0.3, { rate: 0.9 }), t({ wave: 'sine', freq: [[0, 620], [1, 760]], attack: 0.08, release: 0.6, gain: 0.05 })] },
  'impact.corpseCandle': { level: 0.42, echo: 0.3, layers: [s('puff', 0.5, { rate: 0.8 }), s('shade', 0.3, { length: 0.5, rate: 1.5 }), s('bone', 0.3, { rate: 0.9 })] },
  'flesh.corpseCandle': { level: 0.62, echo: 0.25, layers: [s('puff', 0.44, { rate: 0.9 }), s('shade', 0.34, { length: 0.5, rate: 1.4 }), s('squish', 0.3)] },
  /** Ribs out of the ground, closing. */
  'cast.ribcage': { level: 1.57, echo: 0.3, layers: [s('break_rock', 0.34, { rate: 1.3, length: 0.6 }), s('bone', 0.8), s('bone', 0.6, { delay: 0.07, rate: 0.85 }), s('clang', 0.16, { rate: 0.7, length: 0.4, delay: 0.1 }), s('shade', 0.26, { length: 0.7 })] },
  'frozen.ribcage': { level: 2.40, echo: 0.2, gap: 0.05, layers: [s('bone', 0.7, { rate: 0.8 }), s('rattle', 0.5), s('knock', 0.4, { rate: 0.8, delay: 0.05 })] },
  /** A word that makes someone easier to break: glass under strain. */
  'cast.brittleHex': { level: 1.0, echo: 0.3, layers: [s('shade', 0.5, { rate: 1.2, length: 0.9 }), s('glass', 0.3, { rate: 0.8, length: 0.5, delay: 0.1 }), s('ice', 0.24, { pick: 1, length: 0.6, rate: 0.8 }), s('breath', 0.3, { rate: 0.9 })] },
  'cast.charnelRush': { level: 2.27, echo: 0.3, layers: [s('bone', 0.7, { rate: 1.2 }), s('rattle', 0.7), s('bone', 0.5, { delay: 0.08, rate: 1.35 }), s('shade', 0.36, { length: 0.8, rate: 1.3 }), s('debris', 0.26, { length: 0.5 })] },
  'summon.rusher': { level: 1.21, echo: 0.2, gap: 0.08, reach: 40, layers: [s('bone', 0.44, { rate: 1.3 }), s('rattle', 0.4, { rate: 1.2 }), s('debris', 0.16, { length: 0.4 })] },
  /** A runner going off: bone thrown every way. */
  'burst.charnelRush': { level: 2.40, echo: 0.35, gap: 0.05, layers: [s('blast', 0.4, { rate: 1.5, length: 0.4 }), s('bone', 0.9), s('bone', 0.7, { delay: 0.05, rate: 0.8 }), s('rattle', 0.6, { delay: 0.08 }), s('thump', 0.4)] },
  'cast.boneThane': { level: 1.2, echo: 0.35, layers: [s('quake', 0.36, { length: 1.2 }), s('bone', 0.8, { rate: 0.75 }), s('rattle', 0.5, { delay: 0.15 }), s('shade', 0.4, { delay: 0.05, length: 1.2, rate: 0.85 })] },
  'summon.boneThane': { level: 0.41, echo: 0.4, reach: 46, layers: [s('giant', 0.4, { rate: 1.25 }), s('bone', 0.7, { rate: 0.7 }), s('break_rock', 0.44, { rate: 1.1, length: 0.8 }), s('gear_plate', 0.3, { delay: 0.2 }), thud(80, 36, 0.6, 0.26)] },
  /** He lies down in the earth: a stone lid, and breath going out. */
  'cast.barrowSleep': { level: 1.0, echo: 0.35, layers: [s('hit_stone', 0.5, { rate: 0.6 }), s('quake', 0.3, { length: 0.9 }), s('breath', 0.44, { rate: 0.6 }), s('shade', 0.34, { rate: 0.75, length: 1.4 }), thud(70, 34, 0.7, 0.2)] },
  'stanceEnd.barrow': { level: 1.04, echo: 0.25, layers: [s('debris', 0.34, { length: 0.6 }), s('breath', 0.36, { rate: 1.1 }), s('cloth', 0.36)] },
  'cast.coldPassage': { level: 1.0, echo: 0.35, layers: [s('whoosh_big', 0.6, { rate: 0.9 }), s('shade', 0.5, { rate: 1.1, length: 0.8 }), s('wind', 0.4, { length: 0.9, attack: 0.05 }), s('ice', 0.2, { pick: 2, length: 0.5, rate: 1.2 })] },
  /** Six at once: the ground giving all of them up together. */
  'cast.bonetide': { level: 0.9, echo: 0.55, layers: [s('quake', 0.7, { length: 1.8 }), s('break_rock', 0.6, { delay: 0.1 }), s('bone', 0.8), s('bone', 0.7, { delay: 0.15, rate: 0.85 }), s('rattle', 0.7, { delay: 0.25 }), s('shade', 0.5, { delay: 0.05, length: 1.6 }), s('giant', 0.26, { rate: 1.1, delay: 0.1 }), thud(62, 26, 1.1, 0.34)] },
  'summon.tideThrall': { level: 1.12, echo: 0.2, gap: 0.15, reach: 40, layers: [s('bone', 0.5), s('rattle', 0.36), s('debris', 0.2, { length: 0.5 })] },
  /** The ground going bad. His part is a breath and a word; the ground's own is long and low. */
  'cast.paleAcre': { level: 0.95, echo: 0.35, layers: [s('shade', 0.6, { rate: 0.8, length: 1.4 }), s('breath', 0.4, { rate: 0.6 }), s('cloth', 0.36), s('bone', 0.4, { rate: 0.8 })] },
  'zone.paleAcre': { level: 0.71, echo: 0.6, layers: [s('quake', 0.5, { length: 1.8, attack: 0.1 }), s('shade', 0.7, { rate: 0.7, length: 2.2 }), s('wind', 0.5, { length: 2.2, attack: 0.2, lowpass: 1200 }), s('bubble', 0.3, { length: 1.6, rate: 0.7, delay: 0.2 }), s('giant', 0.2, { rate: 0.6, length: 1.6 }), thud(58, 30, 1.6, 0.32)] },

  // --------------------------------------------- the rogue's other forms
  /** Close work: a short quick cut, and now and then a second edge. */
  'melee.knifework': { level: 0.76, echo: 0.08, gap: 0.04, layers: [s('whoosh', 0.44, { rate: 1.6, length: 0.16, lowpass: 8000 }), s('whoosh', 0.2, { rate: 1.0, length: 0.14, lowpass: 2500 }), s('slice', 0.36, { rate: 1.25, delay: 0.02 }), s('draw', 0.16, { rate: 1.5, length: 0.15, chance: 0.4 })] },
  'fire.barbedKnife': { level: 1.0, echo: 0.08, gap: 0.04, layers: [s('whoosh', 0.44, { rate: 1.35, length: 0.22 }), s('draw', 0.24, { rate: 1.1, length: 0.22 }), s('chain', 0.08, { length: 0.15, rate: 1.4 })] },
  'impact.barbedKnife': { level: 1.4, echo: 0.15, gap: 0.03, layers: [s('knock', 0.45, { rate: 1.3 }), s('hit_wood', 0.22, { rate: 1.5, length: 0.14 }), s('clang', 0.18, { rate: 1.4, length: 0.25 })] },
  'flesh.barbedKnife': { level: 0.9, echo: 0.1, gap: 0.03, layers: [s('slice', 0.52, { rate: 0.9 }), s('squish', 0.24, { rate: 1.3 }), s('hit_flesh', 0.32, { rate: 1.1, lowpass: 3000 }), thud(170, 60, 0.12, 0.08)] },
  /** A corked flask, lobbed. It breaks where it lands and the cloud comes out. */
  'fire.hemlockFlask': { level: 0.9, echo: 0.1, layers: [s('whoosh', 0.6, { rate: 0.95 }), s('cloth', 0.36), s('bubble', 0.2, { length: 0.4, rate: 1.5 })] },
  'impact.hemlockFlask': { level: 0.36, echo: 0.25, layers: [s('glass', 0.7, { rate: 1.1 }), s('splash', 0.4, { length: 0.6, rate: 1.2 }), s('puff', 0.4, { delay: 0.04 })] },
  'flesh.hemlockFlask': { level: 1.1, echo: 0.2, layers: [s('glass', 0.6, { rate: 1.15 }), s('splash', 0.36, { length: 0.5, rate: 1.2 }), s('thump', 0.3, { lowpass: 900 })] },
  'zone.hemlockCloud': { level: 0.56, echo: 0.2, layers: [s('puff', 0.6, { rate: 0.7 }), s('bubble', 0.36, { length: 1.4, rate: 0.9 }), n({ source: 'white', filter: 'bandpass', q: 1.2, freq: [[0, 3200], [1, 1400]], attack: 0.05, hold: 0.4, release: 1.2, gain: 0.3 })] },
  /** A handful of iron thrown across the ground. */
  'cast.strewnCaltrops': { level: 1.36, echo: 0.1, layers: [s('whoosh', 0.5, { rate: 1.2 }), s('cloth', 0.3), s('chain', 0.3, { length: 0.35, rate: 1.2 })] },
  /** The iron lands and scatters: small heavy points bouncing on the ground, not only a jingle. */
  'zone.caltrops': { level: 0.88, echo: 0.15, layers: [s('chain', 0.5, { rate: 1.3, lowpass: 8000 }), s('chain', 0.3, { rate: 0.9, lowpass: 4000, delay: 0.03 }), s('clang', 0.2, { rate: 1.8, length: 0.25 }), s('clang', 0.16, { rate: 2, length: 0.2, delay: 0.07 }), s('debris', 0.3, { rate: 1.5, length: 0.5, lowpass: 5000 }), thud(160, 80, 0.05, 0.06)] },
  'cast.slipAway': { level: 0.81, echo: 0.2, layers: [s('puff', 0.5, { rate: 1.2 }), s('cloth', 0.5), s('breath', 0.24), n({ filter: 'lowpass', freq: [[0, 2800], [1, 300]], attack: 0.02, release: 0.45, gain: 0.6 })] },
  /** No hiding: a breath drawn, steel out, a pulse in the ears. */
  'cast.bloodUp': { level: 1.27, echo: 0.15, layers: [s('breath', 0.5, { rate: 1.3 }), s('draw', 0.5, { rate: 1.2 }), s('drum', 0.4, { rate: 1.3, length: 0.5 }), s('drum', 0.3, { rate: 1.3, length: 0.5, delay: 0.22 }), s('gear_leather', 0.4)] },
  'cast.runThrough': { level: 0.95, echo: 0.15, layers: [s('whoosh_big', 0.6, { rate: 1.3 }), s('draw', 0.5, { rate: 1.1 }), s('gear_leather', 0.4), s('slice', 0.3, { delay: 0.1, rate: 1.1 })] },
  /** A spring backwards. The three blades it leaves are heard as her fan's are. */
  'cast.partingGift': { level: 1.24, echo: 0.15, layers: [s('whoosh', 0.6, { rate: 1.1 }), s('cloth', 0.44), s('gear_leather', 0.44), s('land', 0.2, { rate: 1.2, length: 0.2 })] },
  /** Every knife she has, all at once, every way. */
  'cast.hundredKnives': { level: 0.9, echo: 0.3, layers: [s('draw', 0.7, { rate: 0.9 }), s('draw', 0.5, { rate: 1.2, delay: 0.06 }), s('cloth', 0.44), s('whoosh_big', 0.5, { rate: 1.2 })] },
  'burst.hundredKnives': { level: 1.02, echo: 0.45, layers: [s('whoosh_big', 0.8, { rate: 1.3 }), s('slice', 0.7), s('slice', 0.6, { delay: 0.05, rate: 1.2 }), s('slice', 0.5, { delay: 0.1, rate: 0.9 }), s('clang', 0.3, { rate: 1.5, length: 0.4, delay: 0.04 }), s('chain', 0.3, { delay: 0.08 }), n({ source: 'white', filter: 'highpass', freq: 4600, attack: 0.01, release: 0.4, gain: 0.3 })] },
  /** The light going out for a whole team: her shroud, wide and slow. */
  'cast.moonlessHour': { level: 1.18, echo: 0.35, layers: [s('cloth', 0.6), s('breath', 0.4, { rate: 0.7 }), s('shade', 0.3, { rate: 0.9, length: 1.2 })] },
  'burst.moonlessHour': { level: 0.52, echo: 0.55, layers: [s('whoosh_big', 0.7, { rate: 0.7 }), s('puff', 0.7, { rate: 0.7 }), s('wind', 0.5, { length: 1.8, attack: 0.1, lowpass: 1600 }), s('bell_big', 0.2, { rate: 0.6, length: 2, lowpass: 1800 }), n({ filter: 'lowpass', freq: [[0, 2600], [1, 160]], attack: 0.03, release: 1.4, gain: 0.8 }), thud(70, 38, 1, 0.24)] },

  // --------------------------------------------- the druid's other forms
  //
  // His cats strike as the Dire Cat does and his bears as the Elderbear does, whatever their names.
  /** A vine cracked like a whip: the crack keeps its snap, and the green wood of the vine knocks under it. */
  'melee.whipvine': { level: 1.0, echo: 0.15, gap: 0.05, layers: [s('whoosh', 0.6, { rate: 1.4, length: 0.3 }), s('rustle', 0.36, { length: 0.3, rate: 1.2 }), s('slice', 0.3, { rate: 1.4, delay: 0.08 }), n({ source: 'white', filter: 'highpass', freq: 3000, attack: 0.002, release: 0.05, gain: 0.4, delay: 0.09 }), s('hit_wood', 0.2, { rate: 1.3, length: 0.1, lowpass: 3200, delay: 0.09 }), thud(170, 70, 0.07, 0.09, 0.09)] },
  /** One long thorn, thrown hard. */
  'fire.longthorn': { level: 0.76, echo: 0.12, layers: [s('whoosh', 0.6, { rate: 1.3, length: 0.3 }), s('rustle', 0.3, { length: 0.25, rate: 1.1 }), s('knock', 0.3, { rate: 1.3 }), s('creak', 0.2, { length: 0.2, rate: 1.3 })] },
  'impact.longthorn': { level: 0.75, echo: 0.2, layers: [s('hit_wood', 0.6, { rate: 1.2 }), s('knock', 0.4, { rate: 1.2 }), s('break_wood', 0.2, { rate: 1.4, length: 0.3 })] },
  'flesh.longthorn': { level: 0.65, echo: 0.15, layers: [s('slice', 0.5), s('hit_flesh', 0.4), s('knock', 0.24, { rate: 1.3 })] },
  /** Thorns rising through his hide: leaves, then the wood of them creaking out and setting. */
  'cast.bristle': { level: 1.40, echo: 0.2, layers: [s('rustle', 0.6, { rate: 1.2, lowpass: 6000 }), s('creak', 0.5, { rate: 1.2 }), s('gear_leather', 0.36), s('hit_wood', 0.22, { rate: 1.1, lowpass: 3000, delay: 0.05 }), thud(120, 60, 0.12, 0.08, 0.05)] },
  /** Thorns out all round, at once. */
  'burst.bristle': { level: 0.9, echo: 0.3, layers: [s('whoosh_big', 0.6, { rate: 1.2 }), s('break_wood', 0.5, { rate: 1.2, length: 0.5 }), s('rustle', 0.6), s('slice', 0.4, { rate: 1.2, delay: 0.03 }), s('thump', 0.4)] },
  /** He takes root: timber creaking down into the ground, and held. */
  'channel.rootfast': { level: 0.78, echo: 0.25, layers: [s('creak', 0.7, { rate: 0.7 }), s('quake', 0.26, { length: 0.9 }), s('rustle', 0.44), s('hit_wood', 0.4, { rate: 0.7, delay: 0.1 })] },
  'pulse.rootfast': { level: 0.86, echo: 0.2, layers: [s('creak', 0.36, { rate: 0.8, length: 0.8 }), s('rustle', 0.24, { length: 0.6, lowpass: 5000 }), thud(90, 50, 0.2, 0.08)] },
  /** Pulling up his roots: wood snapping free of the earth, and the earth letting go. */
  'channelEnd.rootfast': { level: 1.01, echo: 0.2, layers: [s('break_wood', 0.4, { rate: 1.3, length: 0.4, lowpass: 5000 }), s('rustle', 0.4, { lowpass: 6000 }), s('debris', 0.2, { length: 0.4, lowpass: 5000 }), thud(120, 55, 0.12, 0.1)] },
  'cast.briarPatch': { level: 0.9, echo: 0.2, layers: [s('whoosh', 0.5, { lowpass: 6000 }), s('rustle', 0.5, { lowpass: 6000 }), s('cloth', 0.3), s('knock', 0.2, { rate: 1.1 })] },
  /** Briars thrust up out of the ground: wood forcing through earth, more than the leaves on it. */
  'zone.briarPatch': { level: 1.11, echo: 0.3, layers: [s('creak', 0.6, { rate: 0.9 }), s('rustle', 0.56, { lowpass: 6000 }), s('rustle', 0.4, { delay: 0.2, rate: 0.8, lowpass: 6000 }), s('break_rock', 0.24, { rate: 1.3, length: 0.6 }), s('debris', 0.2, { delay: 0.15, length: 0.6 }), s('hit_wood', 0.24, { rate: 0.9, lowpass: 3000, delay: 0.05 }), thud(110, 50, 0.2, 0.1)] },
  /** A vine thrown out and hauled in. */
  'cast.reelingVine': { level: 1.0, echo: 0.2, layers: [s('whoosh', 0.7, { rate: 1.2 }), s('rustle', 0.44, { rate: 1.2 }), s('creak', 0.5, { delay: 0.1, rate: 1.1 }), s('whoosh_big', 0.4, { delay: 0.15, rate: 0.9 })] },
  /** The cat, and hardly a sound from it. */
  'cast.stalkingCat': { level: 0.77, echo: 0.15, layers: [s('cat', 0.4, { rate: 0.85, lowpass: 2000 }), s('rustle', 0.36, { length: 0.5 }), s('puff', 0.3)] },
  'cast.boundingCat': { level: 0.85, echo: 0.25, layers: [s('cat', 0.8, { rate: 1.1 }), s('whoosh_big', 0.6, { rate: 1.2 }), s('rustle', 0.44)] },
  'burst.boundingCat': { level: 0.9, echo: 0.3, layers: [s('thump', 0.7, { rate: 0.9 }), s('land', 0.6, { rate: 0.85 }), s('rustle', 0.5), s('cat', 0.4, { rate: 0.9, length: 0.7 }), s('debris', 0.2, { delay: 0.08, length: 0.5 })] },
  'cast.denkeeper': { level: 1.1, echo: 0.45, layers: [s('bear', 0.9, { rate: 0.85 }), s('thump', 0.7, { rate: 0.7 }), s('rustle', 0.44), s('quake', 0.36, { length: 1 }), s('horn', 0.16, { pick: 0, rate: 0.7, length: 1.2 })] },
  'cast.redmaw': { level: 1.1, echo: 0.4, layers: [s('bear', 0.9, { rate: 1.12 }), s('bear', 0.5, { rate: 0.95, delay: 0.12 }), s('thump', 0.6, { rate: 0.85 }), s('rustle', 0.44), s('quake', 0.24, { length: 0.7 })] },

  // -------------------------------------------- the cleric's other forms
  /** The beam: it opens with a struck glass, and each pulse is one breath of bright air, over a warm low hum so it has body. */
  'channel.reproach': { level: 0.64, echo: 0.25, layers: [s('chime', 0.3, { pick: 1, length: 0.6, rate: 1.3 }), s('puff', 0.3, { rate: 1.5, length: 0.3 }), shimmer(1600, 5600, 0.3, 0.5)] },
  'ray.reproach': { level: 1.04, echo: 0.12, gap: 0.08, layers: [n({ source: 'white', filter: 'bandpass', q: 1.6, freq: [[0, 4600], [1, 3800]], attack: 0.03, release: 0.14, gain: 0.6 }), t({ wave: 'triangle', freq: [[0, 1175], [1, 1100]], attack: 0.02, release: 0.14, gain: 0.05 }), t({ wave: 'sine', freq: 1760, attack: 0.02, release: 0.12, gain: 0.025 }), t({ wave: 'triangle', freq: [[0, 392], [1, 370]], soften: 1400, attack: 0.02, release: 0.16, gain: 0.06 }), t({ wave: 'sine', freq: [[0, 196], [1, 185]], attack: 0.02, release: 0.18, gain: 0.07 })] },
  'channelEnd.reproach': { level: 0.48, echo: 0.2, layers: [s('puff', 0.3, { rate: 1.4 }), shimmer(4800, 1200, 0.3, 0.36)] },
  /** Her bolt, lighter, with a coin's worth of chime in it. */
  'fire.tithe': { level: 1.25, echo: 0.2, layers: [s('whoosh', 0.36, { rate: 1.4, length: 0.3 }), s('puff', 0.26, { rate: 1.5, length: 0.4 }), s('chime', 0.24, { pick: 2, length: 0.5, rate: 1.4 }), t({ wave: 'triangle', freq: [[0, 1320], [1, 990]], release: 0.22, gain: 0.05 })] },
  'impact.tithe': { level: 0.85, echo: 0.3, layers: [s('thump', 0.36, { rate: 1.3 }), s('chime', 0.24, { pick: 2, rate: 1.3, length: 0.5 }), s('puff', 0.3), shimmer(5200, 1800, 0.3, 0.3)] },
  'flesh.tithe': { level: 1.0, echo: 0.25, layers: [s('puff', 0.3), s('chime', 0.26, { pick: 2, rate: 1.3, length: 0.5 }), shimmer(5200, 1800, 0.25, 0.24)] },
  'cast.passingGrace': { level: 1.1, echo: 0.3, layers: [s('chime', 0.4, { pick: 2, rate: 1.1 }), s('choir', 0.2, { pick: 1, length: 1, attack: 0.1 }), t({ wave: 'triangle', freq: [[0, 587], [1, 880]], attack: 0.05, release: 0.45, gain: 0.06 }), shimmer(1400, 5200, 0.4, 0.3)] },
  /** The light going on from one friend to the next. */
  'arc.passingGrace': { level: 1.36, echo: 0.25, gap: 0.04, layers: [s('chime', 0.3, { pick: 0, rate: 1.4, length: 0.5 }), s('whoosh', 0.2, { rate: 1.6, length: 0.2 }), t({ wave: 'triangle', freq: [[0, 880], [1, 1175]], attack: 0.02, release: 0.25, gain: 0.05 })] },
  /** A flame set on someone, to be kept: a soft catch and a low warm note. */
  'cast.keptFlame': { level: 1.1, echo: 0.3, layers: [s('fire', 0.36, { length: 0.9, attack: 0.05, rate: 1.2 }), s('chime', 0.36, { pick: 2, rate: 0.9 }), s('puff', 0.3, { rate: 1.2 }), t({ wave: 'triangle', freq: [[0, 440], [1, 660]], attack: 0.06, release: 0.6, gain: 0.06 })] },
  'cast.carriedVigil': { level: 1.34, echo: 0.25, layers: [s('cloth', 0.36), s('chime', 0.3, { pick: 0, length: 0.8 }), shimmer(1200, 4600, 0.4, 0.3)] },
  'zone.carriedVigil': { level: 1.39, echo: 0.35, layers: [s('bell', 0.4, { pick: 2 }), s('choir', 0.34, { pick: 1, length: 2, attack: 0.15 }), s('chime', 0.22, { pick: 0, length: 1.4 }), ...ring([523, 784, 1047], 1, 0.05)] },
  /** A mark on the ground that tightens, then the light takes hold. */
  'strikeCall.arrestingLight': { level: 1.25, echo: 0.3, layers: [s('chime', 0.36, { pick: 1, length: 0.7 }), s('bell', 0.2, { rate: 1.6, length: 0.5 }), shimmer(900, 5200, 0.55, 0.5), t({ wave: 'triangle', freq: [[0, 660], [1, 1320]], attack: 0.1, release: 0.4, gain: 0.05 })] },
  'strikeLand.arrestingLight': { level: 0.95, echo: 0.4, layers: [s('bell', 0.6, { rate: 0.9, pick: 0 }), s('glass', 0.3, { rate: 1.3, length: 0.4 }), s('chain', 0.3, { rate: 0.9 }), s('thump', 0.4), ...ring([660, 990, 1320], 0.8, 0.06)] },
  /** Shackles of light close on him: the chains slam shut with weight, and the bright ring stays over them. */
  'frozen.arrestingLight': { level: 2.6, echo: 0.25, gap: 0.05, layers: [s('chain', 0.4, { rate: 1.1, lowpass: 8000 }), s('chain', 0.3, { rate: 0.8, lowpass: 3500 }), s('bell', 0.3, { rate: 1.3, length: 0.6 }), s('glass', 0.16, { rate: 1.5, length: 0.3 }), thud(120, 55, 0.14, 0.12)] },
  /** Said, not flown: a voice and a ward settling on someone a way off. */
  'cast.shieldingVow': { level: 1.33, echo: 0.3, layers: [s('choir', 0.4, { pick: 1, length: 1, attack: 0.04 }), s('chime', 0.3, { pick: 1, length: 0.7 }), s('cloth', 0.3), ...ring([587, 880], 0.6, 0.05)] },
  'cast.loneWing': { level: 1.05, echo: 0.25, layers: [s('wings', 0.8), s('wings', 0.5, { delay: 0.2, rate: 1.1 }), s('whoosh_big', 0.5, { rate: 1.1 }), s('cloth', 0.4)] },
  /** The dawn's chorus turned over: low voices and one great bell, and nothing kind in it. */
  'burst.dirgeOfDusk': { level: 0.69, echo: 0.6, layers: [s('choir', 0.8, { pick: 0, attack: 0.05, rate: 0.75 }), s('bell_big', 0.7, { rate: 0.7 }), s('horn', 0.3, { pick: 1, rate: 0.7, length: 2 }), s('thunder', 0.3, { rate: 0.8, length: 1.6 }), ...ring([196, 233, 294, 392], 2, 0.08), thud(74, 34, 1.4, 0.34)] },
  /** Everything she has, on one head. */
  'cast.anoint': { level: 0.9, echo: 0.55, layers: [s('choir', 0.8, { pick: 1, attack: 0.05 }), s('bell_big', 0.4, { rate: 1.2 }), s('chime', 0.44, { pick: 0 }), s('splash', 0.2, { length: 0.6, rate: 1.4 }), s('wings', 0.3), ...ring([330, 494, 660, 990], 1.8, 0.08)] },

  // -------------------------------------------- the shaman's other forms
  //
  // His small totems are told by his planting them, as the standard two are.
  /** Lightning that holds on: a crack as it takes, then a buzz for every pulse. */
  'channel.stormleash': { level: 1.09, echo: 0.25, layers: [s('zap', 0.6, { rate: 1.1 }), s('thunder', 0.16, { length: 0.5, rate: 1.8 }), n({ source: 'white', filter: 'highpass', freq: 2600, release: 0.06, gain: 0.3 })] },
  /**
   * Five pulses a second while the leash holds, so this is what holding it sounds like. It was a thin fizz; now each
   * pulse is a crackle in the middle over a low electric buzz and a small knock, the spark lowered under them.
   */
  'arc.stormleash': { level: 1.06, echo: 0.15, gap: 0.1, layers: [s('zap', 0.34, { rate: 1.4, length: 0.2, lowpass: 7000 }), s('thunder', 0.2, { rate: 2, length: 0.22, lowpass: 2000 }), n({ source: 'crackle', filter: 'bandpass', q: 0.8, freq: 2000, drive: 3, attack: 0.01, hold: 0.06, release: 0.12, gain: 0.3 }), t({ wave: 'sawtooth', freq: [[0, 120], [1, 100]], soften: 800, attack: 0.02, release: 0.14, gain: 0.1 }), thud(130, 60, 0.07, 0.07)] },
  'channelEnd.stormleash': { level: 0.54, echo: 0.2, layers: [s('zap', 0.3, { rate: 0.8, length: 0.2 }), s('puff', 0.3, { rate: 1.3 })] },
  /** Called: the air tightening over the spot. Landed: the bolt and its thunder. */
  'strikeCall.boltFromTheBlue': { level: 0.56, echo: 0.2, gap: 0.05, layers: [s('rattle', 0.3, { length: 0.3 }), s('wind', 0.3, { length: 0.5, attack: 0.05, rate: 1.4 }), n({ source: 'white', filter: 'bandpass', q: 3, freq: [[0, 900], [1, 5200]], attack: 0.3, swell: true, release: 0.1, gain: 0.5 })] },
  'strikeLand.boltFromTheBlue': { level: 0.69, echo: 0.45, gap: 0.05, layers: [s('zap', 0.8, { rate: 0.85 }), s('thunder', 0.5, { rate: 1.3, length: 1.2 }), s('blast', 0.4, { rate: 1.4, length: 0.4 }), s('hit_stone', 0.3)] },
  /** Rain, all at once: a hand-drum, then water coming down on everyone near. */
  'cast.suddenRain': { level: 1.44, echo: 0.25, layers: [s('rattle', 0.5), s('drum', 0.5, { rate: 1.1 }), s('whoosh', 0.4, { rate: 0.9 })] },
  'burst.suddenRain': { level: 0.57, echo: 0.4, layers: [s('splash', 0.7, { length: 1.4 }), s('splash', 0.5, { delay: 0.15, rate: 1.2, length: 1.2 }), s('bubble', 0.3, { length: 1.2, delay: 0.1 }), s('chime', 0.24, { pick: 2, length: 0.8 }), n({ source: 'white', filter: 'bandpass', q: 0.7, freq: [[0, 5200], [1, 2400]], attack: 0.05, hold: 0.3, release: 0.9, gain: 0.34 })] },
  /** Two small totems, one after the other. */
  'cast.twinSprings': { level: 0.85, echo: 0.25, layers: [s('hit_wood', 0.6, { rate: 1.05 }), s('hit_wood', 0.6, { rate: 0.95, delay: 0.12 }), s('thump', 0.36), s('rattle', 0.3), s('splash', 0.36, { delay: 0.15, length: 1, rate: 1.2 }), s('bubble', 0.26, { delay: 0.25, length: 1, rate: 1.2 })] },
  'cast.mireTotem': { level: 0.75, echo: 0.3, layers: [s('hit_wood', 0.7, { rate: 0.75 }), s('thump', 0.5), s('squish', 0.5, { delay: 0.06, rate: 0.7 }), s('bubble', 0.4, { delay: 0.12, length: 1.4, rate: 0.6 }), s('rattle', 0.3)] },
  'cast.shudderstoneTotem': { level: 0.65, echo: 0.3, layers: [s('hit_wood', 0.7, { rate: 0.65 }), s('thump', 0.5), s('hit_stone', 0.6, { delay: 0.05, rate: 0.8 }), s('quake', 0.3, { delay: 0.1, length: 0.8 }), s('rattle', 0.34)] },
  /** The stone shuddering: the ground jumps and whoever is near is thrown. */
  'burst.shudderstoneTotem': { level: 0.52, echo: 0.4, layers: [s('quake', 0.6, { length: 0.9 }), s('break_rock', 0.5, { rate: 1.1, length: 0.7 }), s('thump', 0.7, { rate: 0.75 }), s('drum', 0.5, { rate: 0.6 }), thud(84, 30, 0.5, 0.32)] },
  /** A gust out of his hands, and no leap. */
  'cast.squall': { level: 0.95, echo: 0.3, layers: [s('wind', 0.8, { attack: 0.02, length: 1.1, rate: 1.2 }), s('whoosh_big', 0.9, { rate: 1.1 }), s('cloth', 0.44), s('rattle', 0.24), s('thump', 0.3, { lowpass: 800 })] },
  'cast.cloudstride': { level: 1.12, echo: 0.25, layers: [s('wind', 0.5, { attack: 0.08, length: 1.4, rate: 1.3 }), s('whoosh', 0.5, { rate: 1.2 }), s('rattle', 0.3), s('chime', 0.16, { pick: 1, length: 0.6, rate: 1.3 })] },
  /** The storm is on him: his drum, the wind, and the first thunder overhead. */
  'cast.walkingStorm': { level: 0.85, echo: 0.6, layers: [s('rattle', 0.5), s('drum', 0.8, { rate: 0.8 }), s('drum', 0.6, { delay: 0.2, rate: 0.7 }), s('thunder', 0.8, { rate: 0.95 }), s('wind', 0.5, { length: 2, attack: 0.1 }), s('zap', 0.4, { delay: 0.1 }), thud(70, 30, 1, 0.3)] },
  'arc.walkingStorm': { level: 1.1, echo: 0.35, gap: 0.05, layers: [s('zap', 0.6, { rate: 1.1 }), s('thunder', 0.2, { length: 0.5, rate: 1.7 })] },
  'burst.walkingStorm': { level: 0.55, echo: 0.5, gap: 0.15, layers: [s('thunder', 0.7, { rate: 1.2, length: 2 }), s('blast', 0.36, { rate: 1.3, length: 0.5 }), s('zap', 0.5, { rate: 1.1 })] },
  /** His part in planting the great well. The totem's arrival has the water. */
  'cast.deepwellTotem': { level: 1.2, echo: 0.3, layers: [s('rattle', 0.5), s('drum', 0.6, { rate: 0.85 }), s('whoosh_big', 0.44, { rate: 0.85 }), s('splash', 0.3, { length: 0.8 })] },
  'summon.deepwellTotem': { level: 1.25, echo: 0.6, layers: [s('hit_wood', 0.9, { rate: 0.6 }), s('quake', 0.4, { length: 1.2 }), s('splash', 0.9), s('splash', 0.7, { delay: 0.2, rate: 0.8 }), s('bubble', 0.6, { delay: 0.3, length: 2.4, rate: 0.7 }), s('drum', 0.7, { rate: 0.75 }), s('chime', 0.36, { pick: 0, delay: 0.15 }), s('choir', 0.3, { pick: 1, length: 2, attack: 0.2, delay: 0.1 }), thud(76, 34, 1, 0.3)] },

  // -------------------------------------------- Oath Detonations, Oathstep & Stagger Break
  /** Solar Overload: blinding golden arc-fire detonation with electric crackle and rising solar triad. */
  'detonation.solarOverload': {
    level: 1.12,
    echo: 0.42,
    gap: 0.06,
    layers: [
      s('blast', 0.85, { rate: 1.05 }),
      s('zap', 0.72, { rate: 1.12 }),
      s('thunder', 0.48, { rate: 1.2, length: 1.0, delay: 0.02 }),
      n({ source: 'crackle', filter: 'bandpass', q: 1.4, freq: [[0, 3200], [1, 1400]], drive: 2.2, attack: 0.004, hold: 0.08, release: 0.32, gain: 0.48 }),
      ...ring([440, 659.25, 880, 1318.51], 0.55, 0.11, 0.01),
      thud(132, 42, 0.42, 0.38),
    ],
  },
  /** Shatter Ward: crystalline glacial armor break with glass fracture and bright anvil ring. */
  'detonation.shatterWard': {
    level: 1.1,
    echo: 0.38,
    gap: 0.06,
    layers: [
      s('ice', 0.88, { rate: 1.08 }),
      s('glass', 0.82, { rate: 1.15, delay: 0.01 }),
      s('anvil_ring', 0.42, { rate: 1.35, length: 0.75 }),
      s('blast', 0.55, { rate: 1.2, length: 0.45 }),
      n({ source: 'white', filter: 'bandpass', q: 2.2, freq: [[0, 4800], [1, 1900]], attack: 0.002, release: 0.26, gain: 0.55 }),
      ...ring([1046.5, 1318.51, 1567.98], 0.48, 0.09, 0.015),
      thud(145, 48, 0.34, 0.32),
    ],
  },
  /** Soul Rend: spectral necrotic tear with dark choir breath and hollow sub-implosion. */
  'detonation.soulRend': {
    level: 1.1,
    echo: 0.48,
    gap: 0.06,
    layers: [
      s('shade', 0.85, { rate: 0.92 }),
      s('choir', 0.48, { pick: 0, rate: 0.78, length: 1.1, attack: 0.02 }),
      s('boom', 0.65, { rate: 0.88, length: 0.7 }),
      n({ source: 'pink', filter: 'bandpass', q: 2.1, freq: [[0, 1800], [0.4, 720], [1, 340]], drive: 1.8, attack: 0.01, release: 0.5, gain: 0.62 }),
      t({ wave: 'sawtooth', freq: [[0, 311.13], [1, 146.83]], soften: 1100, attack: 0.008, release: 0.42, gain: 0.14 }),
      thud(104, 34, 0.52, 0.4),
    ],
  },
  /** Cinder Bloom: pyroclastic blossom eruption with roaring flame, blast weight, and spark shower. */
  'detonation.cinderBloom': {
    level: 1.14,
    echo: 0.42,
    gap: 0.06,
    layers: [
      s('fireball', 0.85, { rate: 1.02, length: 0.95 }),
      s('flame', 0.72, { rate: 0.95, delay: 0.03 }),
      s('blast', 0.75, { rate: 0.92 }),
      s('debris', 0.44, { delay: 0.08, length: 0.75 }),
      n({ source: 'pink', filter: 'bandpass', q: 1.1, freq: [[0, 1400], [0.35, 2400], [1, 460]], drive: 2.0, attack: 0.008, release: 0.48, gain: 0.68 }),
      n({ source: 'crackle', filter: 'highpass', freq: 2100, drive: 2.4, attack: 0.015, hold: 0.08, release: 0.42, gain: 0.34, delay: 0.03 }),
      thud(118, 38, 0.46, 0.42),
    ],
  },
  /** Oathstep: crisp dry zero-reverb perfect-dodge harmonic blade chime. */
  'oathstep.dodge': {
    level: 0.95,
    echo: 0,
    gap: 0.08,
    layers: [
      s('chime', 0.46, { pick: 0, rate: 1.65, length: 0.45 }),
      n({ source: 'white', filter: 'highpass', freq: [[0, 5400], [1, 2800]], attack: 0.002, release: 0.09, gain: 0.24 }),
      t({ wave: 'triangle', freq: [[0, 880], [1, 1318.51]], attack: 0.002, release: 0.16, gain: 0.16 }),
      t({ wave: 'sine', freq: 1760, attack: 0.004, release: 0.24, gain: 0.12, delay: 0.025 }),
      t({ wave: 'sine', freq: 2637.02, attack: 0.004, release: 0.2, gain: 0.06, delay: 0.045 }),
    ],
  },
  /** Stagger Break: unmistakable metallic armor shatter + heavy sub-bass stagger punch. */
  'stagger.break': {
    level: 1.18,
    echo: 0.3,
    gap: 0.12,
    layers: [
      s('anvil_ring', 0.85, { rate: 1.05, length: 1.3 }),
      s('clang', 0.82, { rate: 0.92 }),
      s('glass', 0.68, { rate: 1.1, delay: 0.015 }),
      s('slam', 0.85, { rate: 0.85 }),
      s('boom', 0.65, { rate: 0.82, length: 0.85 }),
      n({ source: 'white', filter: 'bandpass', q: 1.8, freq: [[0, 4200], [1, 1600]], attack: 0.002, release: 0.28, gain: 0.52 }),
      ...ring([587.33, 880, 1174.66, 1760], 0.62, 0.11, 0.01),
      thud(128, 36, 0.56, 0.46),
    ],
  },

  // -------------------------------------------- Ashen Sovereign Boss Telegraphs & Cues
  /** Boss windup roar: volcanic titan bellow that clears headroom via threatBoss sidechain. */
  'boss.roar': {
    level: 1.18,
    echo: 0.45,
    gap: 0.2,
    layers: [
      s('giant', 0.92, { rate: 0.72 }),
      s('bear', 0.68, { rate: 0.65, delay: 0.04 }),
      s('horn', 0.52, { pick: 0, rate: 0.68, length: 1.6, lowpass: 1900 }),
      s('quake', 0.55, { length: 1.3 }),
      n({ source: 'brown', filter: 'bandpass', q: 1.2, freq: [[0, 320], [0.45, 680], [1, 190]], drive: 2.4, attack: 0.06, hold: 0.35, release: 0.75, gain: 0.72 }),
      t({ wave: 'sawtooth', freq: [[0, 98], [0.5, 82], [1, 55]], soften: 420, attack: 0.05, hold: 0.3, release: 0.75, gain: 0.24 }),
      thud(92, 34, 0.95, 0.42),
    ],
  },
  /** Boss cleave telegraph: sweeping molten greataxe arc with steel resonance. */
  'boss.cleave': {
    level: 1.12,
    echo: 0.35,
    gap: 0.14,
    layers: [
      s('whoosh_big', 0.95, { rate: 0.68 }),
      s('clang', 0.68, { rate: 0.8, delay: 0.04 }),
      s('fire', 0.62, { rate: 0.88, length: 0.85 }),
      n({ source: 'pink', filter: 'bandpass', q: 1.5, freq: [[0, 460], [0.45, 2200], [1, 520]], drive: 1.8, attack: 0.04, release: 0.48, gain: 0.7 }),
      t({ wave: 'sawtooth', freq: [[0, 293.66], [1, 110]], soften: 1400, attack: 0.02, release: 0.4, gain: 0.15 }),
      thud(110, 44, 0.36, 0.32),
    ],
  },
  /** Boss crater slam: tectonic ground impact with fracturing basalt and shockwave. */
  'boss.slam': {
    level: 1.2,
    echo: 0.5,
    gap: 0.16,
    layers: [
      s('slam', 0.95, { rate: 0.78 }),
      s('quake', 0.85, { length: 1.4 }),
      s('break_rock', 0.75, { rate: 0.85, delay: 0.02 }),
      s('blast_big', 0.68, { rate: 0.82, length: 1.1 }),
      s('debris', 0.55, { delay: 0.1, length: 0.9 }),
      n({ source: 'brown', filter: 'lowpass', freq: [[0, 1400], [1, 140]], drive: 2.6, attack: 0.004, release: 0.85, gain: 0.75 }),
      thud(116, 30, 0.82, 0.5),
    ],
  },
  /** Boss solar beam: focused radiant lance sweep with crackling plasma hum. */
  'boss.beam': {
    level: 1.15,
    echo: 0.4,
    gap: 0.18,
    layers: [
      s('zap', 0.82, { rate: 0.86 }),
      s('fire', 0.7, { rate: 1.05, length: 1.2 }),
      s('thunder', 0.58, { rate: 1.1, length: 1.2 }),
      s('choir', 0.36, { pick: 1, rate: 1.08, length: 1.3, attack: 0.06 }),
      n({ source: 'white', filter: 'bandpass', q: 2.6, freq: [[0, 900], [0.4, 3400], [1, 1600]], drive: 2.1, attack: 0.05, hold: 0.45, release: 0.65, gain: 0.64 }),
      t({ wave: 'sawtooth', freq: [[0, 220], [0.5, 440], [1, 330]], soften: 1800, attack: 0.04, hold: 0.45, release: 0.6, gain: 0.18 }),
      thud(96, 46, 0.65, 0.34),
    ],
  },
  /** Boss Cataclysm Nova: Phase 3 Ember Eclipse apocalyptic charge and detonation warning. */
  'boss.cataclysm': {
    level: 1.22,
    echo: 0.55,
    gap: 0.25,
    layers: [
      s('horn', 0.85, { pick: 1, rate: 0.62, length: 2.1, lowpass: 2100 }),
      s('bell_big', 0.78, { rate: 0.58, length: 2.2 }),
      s('quake', 0.85, { length: 1.8 }),
      s('blast_big', 0.75, { rate: 0.72, delay: 0.08 }),
      s('choir', 0.55, { pick: 0, rate: 0.7, length: 1.9, attack: 0.08 }),
      shimmer(420, 3200, 1.1, 0.38),
      t({ wave: 'sawtooth', freq: [[0, 73.42], [0.6, 77.78], [1, 55]], soften: 620, attack: 0.08, hold: 0.65, release: 1.1, gain: 0.24 }),
      thud(84, 28, 1.35, 0.5),
    ],
  },
  /** Boss Phase Shift: commanding mythic brass & cathedral bell herald of Phase 2 / Phase 3. */
  'boss.phaseShift': {
    level: 1.16,
    echo: 0.5,
    gap: 0.25,
    layers: [
      s('horn', 0.82, { pick: 0, rate: 0.82, length: 1.9, lowpass: 2400 }),
      s('bell_big', 0.68, { rate: 0.72, length: 2.0, delay: 0.04 }),
      s('peal', 0.42, { rate: 0.85, length: 2.0, attack: 0.08, delay: 0.06 }),
      s('drum', 0.85, { rate: 0.7 }),
      s('drum', 0.9, { rate: 0.64, delay: 0.22 }),
      s('quake', 0.62, { length: 1.4, delay: 0.05 }),
      ...ring([146.83, 220, 293.66, 349.23], 1.4, 0.1, 0.06),
      thud(90, 34, 1.1, 0.42),
    ],
  },
  /** Ember Surge Shrine activation horn: heroic rallying war-horn + fire crackle. */
  'boss.shrineSurge': {
    level: 1.14,
    echo: 0.45,
    gap: 0.2,
    layers: [
      s('horn', 0.88, { pick: 1, rate: 1.04, length: 1.7, lowpass: 2600 }),
      s('drum', 0.82, { rate: 0.88 }),
      s('drum', 0.86, { rate: 0.96, delay: 0.18 }),
      s('fire', 0.55, { rate: 1.08, length: 1.1, delay: 0.05 }),
      s('chime', 0.42, { pick: 0, rate: 1.25, length: 1.0, delay: 0.12 }),
      ...ring([293.66, 440, 587.33], 1.1, 0.1, 0.08),
      thud(96, 44, 0.78, 0.36),
    ],
  },
} satisfies Record<string, Recipe>;

export type SoundName = keyof typeof table;

export const RECIPES: Record<SoundName, Recipe> = table;

/** True if the book holds a sound of this name. For looking sounds up by what happened in the rules. */
export const isSound = (name: string): name is SoundName => name in table;
