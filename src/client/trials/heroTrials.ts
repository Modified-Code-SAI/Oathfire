// Each hero's trial: four tasks in the practice yard that show what their standard abilities are for, and the
// times for silver and gold. The times come from a run played by the tests (tests/trials.test.ts), walking between
// tasks at the hero's pace: gold is that run plus ten seconds for reading, turning and missing, rounded up to five,
// and silver is gold times 1.6, rounded up to five.

import type { HeroId } from '../../sim/data';
import type { Trial } from './trials';

export const TRIALS: Readonly<Record<HeroId, Trial>> = {
  warrior: {
    hero: 'warrior',
    name: 'Trial of the Bulwark',
    line: 'Charge in, wear them down, and crash down on the crowd.',
    steps: [
      { kind: 'harm', label: 'Bull Rush a dummy', slot: 'f', abilities: ['bullRush'], group: 'pair', count: 1, text: 'Charge into one of the two dummies ahead with Bull Rush.' },
      { kind: 'harm', label: 'Axe the slow mover', slot: 'primary', abilities: ['hurledAxe'], group: 'slow', count: 3, text: 'Hit the dummy sliding past the dais with three Hurled Axes. They arc, so aim a little ahead and above.' },
      { kind: 'defeat', label: 'Fell a dummy', slot: null, group: 'pair', count: 1, text: 'Defeat one of the two dummies ahead of the spawn.' },
      { kind: 'harm', label: 'Avalanche the three', slot: 'ult', abilities: ['avalanche'], group: 'cluster', count: 3, within: 1, ult: true, text: 'Your ultimate is ready. Leap onto the three dummies standing together in the west with Avalanche, and land on all of them.' },
    ],
    gold: 25,
    silver: 40,
  },
  templar: {
    hero: 'templar',
    name: 'Trial of the Sun',
    line: 'Strike from the sky, hold the ground, and keep your friends from harm.',
    steps: [
      { kind: 'harm', label: 'Sunhammer the dais', slot: 'primary', abilities: ['sunhammer'], group: 'tough', count: 3, text: 'Call Sunhammer down on the tough dummy on the dais three times. With your crosshair on it, it cannot miss.' },
      { kind: 'harm', label: 'Burn the three', slot: 'q', abilities: ['sunward'], group: 'cluster', count: 3, within: 6, text: 'Stand among the three dummies in the west and bless the ground with Sunward, so that it burns all of them.' },
      { kind: 'harm', label: 'Throw two back', slot: 'f', abilities: ['radiantRebuff'], group: 'cluster', count: 2, within: 0.5, text: 'Throw back two of the three at once with Radiant Rebuff. Get close and face them.' },
      { kind: 'mend', label: 'Aegis the friends', slot: 'ult', abilities: ['aegis'], group: 'friends', count: 3, within: 1, ult: true, text: 'Your ultimate is ready. Raise Aegis over the three friends by the spawn, so that none of them can be hurt.' },
    ],
    gold: 25,
    silver: 40,
  },
  pyromancer: {
    hero: 'pyromancer',
    name: 'Trial of the Kiln',
    line: 'Hit what moves, hold them fast, and bring the fire down on them.',
    steps: [
      { kind: 'harm', label: 'Bolt the slow mover', slot: 'primary', abilities: ['cinderBolt', 'cinderBurst'], group: 'slow', count: 3, text: 'Hit the dummy sliding past the dais with three Cinder Bolts. A bolt that lands beside it still burns it.' },
      { kind: 'harm', label: 'Freeze the three', slot: 'q', abilities: ['frostRing'], group: 'cluster', count: 3, within: 0.5, text: 'Get among the three dummies in the west and freeze all of them at once with Frost Ring.' },
      { kind: 'harm', label: 'Cinderfall the three', slot: 'ult', abilities: ['cinderfall'], group: 'cluster', count: 3, within: 1, ult: true, text: 'Your ultimate is ready. Mark the three with Cinderfall and call the meteor down on all of them, before the freeze wears off.' },
      { kind: 'defeat', label: 'Burn one down', slot: 'alt', group: 'cluster', count: 1, text: 'Finish one of the three. Kilnbreath pours flame over all of them while you hold it.' },
    ],
    gold: 25,
    silver: 40,
  },
  necromancer: {
    hero: 'necromancer',
    name: 'Trial of the Barrow',
    line: 'Pierce a line, send the dead in, and drain what is left.',
    steps: [
      { kind: 'harm', label: 'Pierce two at once', slot: 'primary', abilities: ['marrowLance'], group: 'cluster', count: 2, within: 0.3, text: 'Line up two of the three dummies in the west and run one Marrow Lance through both.' },
      { kind: 'harm', label: 'Thralls on the dais', slot: 'q', abilities: ['thrall'], group: 'tough', count: 3, text: 'Raise Thralls with your aim on the tough dummy on the dais, and let them hit it three times.' },
      { kind: 'harm', label: 'Drain a dummy', slot: 'alt', abilities: ['witheringGrasp'], group: 'foes', amount: 400, text: 'Hold Withering Grasp on any dummy until it has lost 400 health to you.' },
      { kind: 'harm', label: 'Giant on two', slot: 'ult', abilities: ['ossuaryGiant'], group: 'cluster', count: 2, within: 6, ult: true, text: 'Your ultimate is ready. Send the Ossuary Giant marching into the three dummies in the west, and let it smash two of them.' },
    ],
    gold: 25,
    silver: 40,
  },
  rogue: {
    hero: 'rogue',
    name: 'Trial of the Night',
    line: 'Poison the crowd, take the high ground, and finish the mark.',
    steps: [
      { kind: 'harm', label: 'Poison the three', slot: 'alt', abilities: ['venomFan', 'venom'], group: 'cluster', count: 3, within: 1, text: 'Catch all three dummies in the west with one throw of Venom Fan.' },
      { kind: 'reach', label: 'Up on the platform', slot: 'f', spot: 'deck', text: 'Get up onto the watch platform in the north east corner. Duskstep up the plank ramp on its south side to be there in a blink.' },
      { kind: 'defeat', label: 'Fell the lookout', slot: 'primary', group: 'deck', count: 1, text: 'Defeat the dummy on the platform. Throwing Knives hit hardest up close.' },
      { kind: 'harm', label: 'Killing Mark', slot: 'ult', abilities: ['killingMark'], group: 'far', count: 1, ult: true, text: 'Your ultimate is ready. Put a Killing Mark on one of the two far dummies at the north end, then hit it.' },
    ],
    gold: 25,
    silver: 40,
  },
  druid: {
    hero: 'druid',
    name: 'Trial of the Wild',
    line: 'Root them, run as the cat, and stand your ground as the bear.',
    steps: [
      { kind: 'harm', label: 'Root the three', slot: 'q', abilities: ['snaringRoots'], group: 'cluster', count: 3, within: 1, text: 'Hold all three dummies in the west at once with one line of Snaring Roots.' },
      { kind: 'reach', label: 'Up on the platform', slot: 'f', spot: 'deck', text: 'Get up onto the watch platform in the north east corner, by the plank ramp on its south side. The Dire Cat runs there far faster.' },
      { kind: 'defeat', label: 'Fell the lookout', slot: 'primary', group: 'deck', count: 1, text: 'Defeat the dummy on the platform.' },
      { kind: 'harm', label: 'Bear on two', slot: 'ult', group: 'cluster', count: 2, within: 0.5, ult: true, text: 'Your ultimate is ready. Become the Elderbear among the three in the west and catch two of them with one swipe.' },
    ],
    gold: 30,
    silver: 50,
  },
  cleric: {
    hero: 'cleric',
    name: 'Trial of the Dawn',
    line: 'Mend many, mend one, shield the one under fire, and lift them all.',
    steps: [
      { kind: 'mend', label: 'Vigil on all three', slot: 'q', abilities: ['vigil'], group: 'friends', count: 3, within: 3, text: 'Place a Vigil by the three friends near the spawn, so that all of them stand inside it.' },
      { kind: 'mend', label: 'Mend the friends', slot: 'alt', abilities: ['mendingLight'], group: 'friends', amount: 2000, text: 'Heal the friends with Mending Light until you have given 2000 health. Hold it to keep healing, and move on to the next as one fills.' },
      { kind: 'mend', label: 'Shield the struck', slot: 'f', abilities: ['shieldingVow'], group: 'struck', count: 1, text: 'Shield the friend who is under fire, the furthest of the three, with Shielding Vow.' },
      { kind: 'mend', label: 'Chorus of Dawn', slot: 'ult', abilities: ['chorusOfDawn'], group: 'friends', count: 3, within: 0.5, ult: true, text: 'Your ultimate is ready. With all three friends in sight, lift them all with Chorus of Dawn.' },
    ],
    gold: 20,
    silver: 35,
  },
  shaman: {
    hero: 'shaman',
    name: 'Trial of the Storm',
    line: 'Plant your totems among friends, fork the lightning and call the storm.',
    steps: [
      { kind: 'mend', label: 'Totem the friends', slot: 'alt', abilities: ['wellspringTotem'], group: 'friends', count: 3, within: 4, text: 'Plant a Wellspring Totem among the three friends by the spawn so that it heals all of them.' },
      { kind: 'mend', label: 'Granite on the friends', slot: 'q', abilities: ['graniteTotem'], group: 'friends', count: 3, within: 4, text: 'Plant a Granite Totem among the three friends too, so that all of them take less damage.' },
      { kind: 'harm', label: 'Fork the three', slot: 'primary', abilities: ['skyfork', 'skyforkArc'], group: 'cluster', count: 3, within: 0.3, text: 'Hit one of the three dummies in the west with Skyfork so that it forks to the other two.' },
      { kind: 'harm', label: 'Thunderhead the three', slot: 'ult', abilities: ['thunderhead'], group: 'cluster', count: 3, within: 6, ult: true, text: 'Your ultimate is ready. Plant Thunderhead among the three dummies in the west and let the lightning find all of them.' },
    ],
    gold: 20,
    silver: 35,
  },
};
