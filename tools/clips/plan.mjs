// What each ability's clip shows, filmed by film.mjs in the practice yard. Times are in seconds from the start of
// the clip. `from` is where the hero stands and `aim` the point looked at, both [x, y, z] in the yard: FOE is the
// right dummy of the close pair, PAIR the ground between the pair, FRIEND the middle one of the hurt friends and
// FRIENDS the ground among them. `press` holds buttons over [start, end); `move` walks (1 forward, -1 back) over
// [start, end, way]; `len` is the clip's length before cutting (3 s if not given). encode.py cuts each clip a
// little after the last thing moves.
const FOE = [4, 1.1, 9], PAIR = [0, 0, 9], FRIEND = [12.5, 1.1, 18], FRIENDS = [12.5, 0, 18];
const far = [4, 0, 14.6], near = [4, 0, 12.4], close = [4, 0, 11.2], back = [0, 0, 17], healer = [7.5, 0, 20];
const tap = (b, t = 0.3) => [t, t + 0.12, b];
export const PLAN = [
  { hero: 'warrior', slot: 'primary', from: far, aim: FOE, press: [[0.3, 3, 'FIRE']] },
  { hero: 'warrior', slot: 'alt', from: far, aim: FOE, press: [[0.3, 2.8, 'ALT']] },
  { hero: 'warrior', slot: 'q', from: near, aim: FOE, press: [tap('Q')] },
  { hero: 'warrior', slot: 'f', from: [4, 0, 18], aim: FOE, press: [tap('F')], len: 2 },
  { hero: 'warrior', slot: 'ult', from: back, aim: PAIR, press: [tap('ULT')], len: 3.4 },
  { hero: 'templar', slot: 'primary', from: far, aim: FOE, press: [tap('FIRE'), tap('FIRE', 1.2), tap('FIRE', 2.1)] },
  { hero: 'templar', slot: 'alt', from: near, aim: [4, 1.4, 9], press: [tap('ALT')], move: [[0.7, 2.3, -1]], len: 3.2 },
  { hero: 'templar', slot: 'q', from: near, aim: FOE, press: [tap('Q')] },
  { hero: 'templar', slot: 'f', from: close, aim: FOE, press: [tap('F', 0.5)] },
  { hero: 'templar', slot: 'ult', from: near, aim: FOE, press: [tap('ULT')] },
  { hero: 'pyromancer', slot: 'primary', from: far, aim: FOE, press: [[0.3, 3, 'FIRE']] },
  { hero: 'pyromancer', slot: 'alt', from: near, aim: FOE, press: [[0.3, 2.8, 'ALT']] },
  { hero: 'pyromancer', slot: 'q', from: close, aim: FOE, press: [tap('Q')] },
  { hero: 'pyromancer', slot: 'f', from: far, aim: [0, 1.4, 9], press: [tap('F', 0.5)] },
  { hero: 'pyromancer', slot: 'ult', from: back, aim: PAIR, press: [tap('ULT')], len: 3.6 },
  { hero: 'necromancer', slot: 'primary', from: far, aim: FOE, press: [[0.3, 3, 'FIRE']] },
  { hero: 'necromancer', slot: 'alt', from: near, aim: FOE, press: [[0.3, 2.8, 'ALT']] },
  { hero: 'necromancer', slot: 'q', from: far, aim: FOE, press: [tap('Q')], len: 3.4 },
  { hero: 'necromancer', slot: 'f', from: far, aim: [0, 1.4, 9], press: [tap('F')], move: [[0.45, 3, 1]] },
  { hero: 'necromancer', slot: 'ult', from: back, aim: PAIR, press: [tap('ULT')], len: 3.6 },
  { hero: 'rogue', slot: 'primary', from: far, aim: FOE, press: [[0.3, 3, 'FIRE']] },
  { hero: 'rogue', slot: 'alt', from: far, aim: FOE, press: [tap('ALT')] },
  { hero: 'rogue', slot: 'q', from: far, aim: [0, 1.4, 9], press: [tap('Q')], move: [[0.45, 3, 1]] },
  { hero: 'rogue', slot: 'f', from: far, aim: [-2, 0, 11], press: [tap('F'), tap('F', 1.9)], len: 3.2 },
  { hero: 'rogue', slot: 'ult', from: far, aim: FOE, press: [tap('ULT'), [1.0, 1.6, 'FIRE']] },
  { hero: 'druid', slot: 'primary', from: far, aim: FOE, press: [[0.3, 3, 'FIRE']] },
  { hero: 'druid', slot: 'alt', from: far, aim: FOE, press: [tap('ALT')] },
  { hero: 'druid', slot: 'q', from: far, aim: [4, 0, 9.5], press: [tap('Q')] },
  { hero: 'druid', slot: 'f', from: far, aim: FOE, press: [tap('F'), [1.3, 3, 'FIRE']], len: 3.2 },
  { hero: 'druid', slot: 'ult', from: near, aim: FOE, press: [tap('ULT'), [1.6, 3.4, 'FIRE']], len: 3.6 },
  { hero: 'cleric', slot: 'primary', from: far, aim: FOE, press: [[0.3, 3, 'FIRE']] },
  { hero: 'cleric', slot: 'alt', from: healer, aim: FRIEND, press: [[0.3, 2.8, 'ALT']] },
  { hero: 'cleric', slot: 'q', from: healer, aim: FRIENDS, press: [tap('Q')] },
  { hero: 'cleric', slot: 'f', from: healer, aim: FRIEND, press: [tap('F')] },
  { hero: 'cleric', slot: 'ult', from: healer, aim: FRIEND, press: [tap('ULT')], len: 3.2 },
  { hero: 'shaman', slot: 'primary', from: far, aim: FOE, press: [[0.3, 3, 'FIRE']] },
  { hero: 'shaman', slot: 'alt', from: healer, aim: FRIENDS, press: [tap('ALT')] },
  { hero: 'shaman', slot: 'q', from: far, aim: [4, 0, 9.5], press: [tap('Q')] },
  { hero: 'shaman', slot: 'f', from: far, aim: [0, 1.4, 9], press: [tap('F', 0.45)], move: [[0.2, 3, 1]] },
  { hero: 'shaman', slot: 'ult', from: back, aim: PAIR, press: [tap('ULT')], len: 3.4 },
];
