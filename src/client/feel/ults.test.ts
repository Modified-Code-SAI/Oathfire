import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../sim/types';
import { UltTally } from './ults';

const ME = 1, FOE = 2, FRIEND = 3;
const at = { x: 0, y: 0, z: 0 };
const call = (unit: number, strike: number, kind: 'riftcleave' | 'ember'): SimEvent => ({ type: 'strikeCall', unit, strike, kind, pos: at, radius: 2, delay: 0.5, yaw: 0, length: 20 });
const land = (strike: number, kind: 'riftcleave' | 'ember', hits: number): SimEvent => ({ type: 'strikeLand', strike, kind, pos: at, radius: 2, yaw: 0, length: 20, hits });
const zone = (zone: number, kind: 'emberRain' | 'paleAcre', owner: number): SimEvent => ({ type: 'zone', zone, kind, owner, team: 0, pos: at, radius: 8, duration: 4 });
const zoneEnd = (zone: number, kind: 'emberRain' | 'paleAcre'): SimEvent => ({ type: 'zoneEnd', zone, kind });
const hurt = (source: number, ability: string, amount: number, target = FOE): SimEvent => ({ type: 'damage', target, source, amount, absorbed: 0, pos: at, ability, killed: false });
const burst = (unit: number, ability: string, hits: number): SimEvent => ({ type: 'burst', unit, ability, pos: at, radius: 9, hits });

/** Every line told, in order. */
const told = (t: UltTally, events: SimEvent[], me = ME): string[] => events.map((ev) => t.handle(ev, me)).filter((w): w is string => w !== null);

describe('UltTally', () => {
  it('tells how many the player\'s own Riftcleave stunned, as the ground breaks', () => {
    const t = new UltTally();
    expect(told(t, [call(ME, 5, 'riftcleave'), call(FRIEND, 6, 'riftcleave'), land(6, 'riftcleave', 3), land(5, 'riftcleave', 2)])).toEqual(['Riftcleave stunned 2 foes']);
    expect(told(t, [call(ME, 7, 'riftcleave'), land(7, 'riftcleave', 1)])).toEqual(['Riftcleave stunned 1 foe']);
    expect(told(t, [call(ME, 8, 'riftcleave'), land(8, 'riftcleave', 0)])).toEqual([]);
  });

  it('tells how many the player\'s own Hundred Knives and Dirge of Dusk struck', () => {
    const t = new UltTally();
    expect(told(t, [burst(ME, 'hundredKnives', 3), burst(FRIEND, 'hundredKnives', 2), burst(ME, 'dirgeOfDusk', 1), burst(ME, 'dirgeOfDusk', 0), burst(ME, 'avalanche', 2)]))
      .toEqual(['Hundred Knives struck 3 foes', 'Dirge of Dusk struck 1 foe']);
  });

  it('counts the player\'s Ember Rain until its last coal is down, though its circle goes first', () => {
    const t = new UltTally();
    const events = [zone(10, 'emberRain', ME), zone(11, 'emberRain', FRIEND), call(ME, 1, 'ember'), call(FRIEND, 2, 'ember'), land(1, 'ember', 2), land(2, 'ember', 3), call(ME, 3, 'ember'), call(ME, 4, 'ember'), land(3, 'ember', 0), zoneEnd(11, 'emberRain'), zoneEnd(10, 'emberRain')];
    expect(told(t, events)).toEqual([]);
    expect(told(t, [land(4, 'ember', 1)])).toEqual(['Ember Rain struck 3 times']);
    // One that landed once, and one that never found anyone.
    expect(told(t, [zone(12, 'emberRain', ME), call(ME, 5, 'ember'), land(5, 'ember', 1), zoneEnd(12, 'emberRain')])).toEqual(['Ember Rain struck once']);
    expect(told(t, [zone(13, 'emberRain', ME), call(ME, 6, 'ember'), land(6, 'ember', 0), zoneEnd(13, 'emberRain')])).toEqual([]);
  });

  it('tells how much life the player\'s Pale Acre drained when it fades', () => {
    const t = new UltTally();
    const events = [zone(20, 'paleAcre', ME), hurt(ME, 'paleAcre', 110), hurt(ME, 'paleAcre', 110), hurt(FRIEND, 'paleAcre', 110), hurt(ME, 'marrowLance', 500), ...Array.from({ length: 8 }, () => hurt(ME, 'paleAcre', 110))];
    expect(told(t, events)).toEqual([]);
    expect(told(t, [zoneEnd(20, 'paleAcre')])).toEqual(['Pale Acre drained 1,100 health']);
    expect(told(t, [zone(21, 'paleAcre', ME), zoneEnd(21, 'paleAcre')])).toEqual([]);
  });

  it('tells what the player\'s Bonetide dealt once the last of its thralls is gone', () => {
    const t = new UltTally();
    const up = (unit: number, owner = ME): SimEvent => ({ type: 'summon', unit, kind: 'tideThrall', owner, team: 0, pos: at, duration: 8 });
    const down = (unit: number): SimEvent => ({ type: 'summonEnd', unit, kind: 'tideThrall', reason: 'expired' });
    expect(told(t, [up(50), up(51), up(60, FRIEND), hurt(ME, 'bonetide', 300), hurt(ME, 'bonetide', 900), hurt(FRIEND, 'bonetide', 300), down(50), down(60)])).toEqual([]);
    expect(told(t, [down(51)])).toEqual(['Bonetide dealt 1,200 damage']);
    expect(told(t, [up(52), down(52)])).toEqual([]);
  });

  it('is told nothing of anyone else\'s, and forgets everything when cleared', () => {
    const t = new UltTally();
    told(t, [zone(30, 'paleAcre', ME), hurt(ME, 'paleAcre', 110)]);
    t.clear();
    expect(told(t, [zoneEnd(30, 'paleAcre'), zone(31, 'paleAcre', FOE), hurt(FOE, 'paleAcre', 110), zoneEnd(31, 'paleAcre')])).toEqual([]);
  });
  it('tells how many allies the player\'s Unbroken steadied and Moonless Hour hid', () => {
    const t = new UltTally();
    expect(told(t, [burst(ME, 'unbroken', 3), burst(ME, 'unbroken', 0), burst(FRIEND, 'moonlessHour', 2), burst(ME, 'moonlessHour', 1)]))
      .toEqual(['Unbroken steadied 3 allies', 'Moonless Hour hid 1 ally']);
  });

  it('tells what the templar dealt under her own Suncrowned once the crown is gone', () => {
    const t = new UltTally();
    const crowned = (unit: number): SimEvent => ({ type: 'cast', unit, ability: 'suncrowned', pos: at, dir: at, target: null });
    const gone = (unit: number): SimEvent => ({ type: 'effectEnd', unit, kind: 'steady', ability: 'suncrowned' });
    expect(told(t, [hurt(ME, 'radiantMace', 500), crowned(ME), crowned(FRIEND), hurt(ME, 'radiantMace', 650), hurt(FRIEND, 'radiantMace', 650), hurt(ME, 'sunhammer', 1200), gone(FRIEND)])).toEqual([]);
    expect(told(t, [gone(ME)])).toEqual(['Suncrowned dealt 1,850 damage']);
    expect(told(t, [crowned(ME), gone(ME)])).toEqual([]);
  });

  it('tells what the player\'s Anoint and Deepwell Totem mended once each is done', () => {
    const t = new UltTally();
    const mend = (source: number, ability: string, amount: number, target = FRIEND): SimEvent => ({ type: 'heal', target, source, amount, ability });
    const anoint = (target: number): SimEvent => ({ type: 'cast', unit: ME, ability: 'anoint', pos: at, dir: at, target });
    const worn = (unit: number): SimEvent => ({ type: 'effectEnd', unit, kind: 'hot', ability: 'anoint' });
    expect(told(t, [anoint(FRIEND), mend(ME, 'anoint', 120), mend(ME, 'anoint', 120), mend(ME, 'mendingLight', 400), mend(4, 'anoint', 120), worn(5)])).toEqual([]);
    expect(told(t, [worn(FRIEND)])).toEqual(['Anoint mended 240 health']);
    const totem = (unit: number, owner = ME): SimEvent => ({ type: 'summon', unit, kind: 'deepwellTotem', owner, team: 0, pos: at, duration: 8 });
    const gone = (unit: number): SimEvent => ({ type: 'summonEnd', unit, kind: 'deepwellTotem', reason: 'expired' });
    expect(told(t, [totem(70), totem(71, FRIEND), ...Array.from({ length: 9 }, () => mend(ME, 'deepwellTotem', 240)), mend(FRIEND, 'deepwellTotem', 240), gone(71)])).toEqual([]);
    expect(told(t, [gone(70)])).toEqual(['Deepwell Totem mended 2,160 health']);
  });
  it('tells what the player\'s Vaulting Rush, Gilded Wake and Scorched Exit did', () => {
    const t = new UltTally();
    expect(told(t, [burst(ME, 'vaultingRush', 2), burst(ME, 'vaultingRush', 0), burst(FRIEND, 'gildedWake', 3), burst(ME, 'gildedWake', 1)]))
      .toEqual(['Vaulting Rush slowed 2 foes', 'Gilded Wake sped on 1 ally']);
    const exit = (unit: number, strike: number): SimEvent => ({ type: 'strikeCall', unit, strike, kind: 'scorchedExit', pos: at, radius: 2.5, delay: 0.5, yaw: 0, length: 0 });
    const burns = (strike: number, hits: number): SimEvent => ({ type: 'strikeLand', strike, kind: 'scorchedExit', pos: at, radius: 2.5, yaw: 0, length: 0, hits });
    expect(told(t, [exit(ME, 9), exit(FRIEND, 10), burns(10, 2), burns(9, 3), exit(ME, 11), burns(11, 0)])).toEqual(['Scorched Exit burned 3 foes']);
  });

  it('tells how many the player\'s Frost Ring or Thrown Ring froze, and her Arresting Light held', () => {
    const t = new UltTally();
    const ring = (unit: number, hits: number): SimEvent => ({ type: 'frostRing', unit, pos: at, radius: 4, hits });
    const thrown = (unit: number, projectile: number): SimEvent => ({ type: 'fire', unit, ability: 'thrownRing', origin: at, dir: at, projectile });
    expect(told(t, [ring(ME, 2), ring(FRIEND, 3), ring(ME, 0)])).toEqual(['Frost Ring froze 2 foes']);
    expect(told(t, [thrown(ME, 30), thrown(FRIEND, 31), ring(FRIEND, 2), ring(ME, 1)])).toEqual(['Thrown Ring froze 1 foe']);
    // The next ring at her feet is a Frost Ring again.
    expect(told(t, [ring(ME, 1)])).toEqual(['Frost Ring froze 1 foe']);
    const call = (unit: number, strike: number): SimEvent => ({ type: 'strikeCall', unit, strike, kind: 'arrestingLight', pos: at, radius: 3, delay: 0.6, yaw: 0, length: 0 });
    const land = (strike: number, hits: number): SimEvent => ({ type: 'strikeLand', strike, kind: 'arrestingLight', pos: at, radius: 3, yaw: 0, length: 0, hits });
    expect(told(t, [call(ME, 12), call(FRIEND, 13), land(13, 3), land(12, 2), call(ME, 14), land(14, 0)])).toEqual(['Arresting Light held 2 foes']);
  });

  it('tells how often the player\'s Shudderstone Totem struck once it is gone', () => {
    const t = new UltTally();
    const totem = (unit: number, owner = ME): SimEvent => ({ type: 'summon', unit, kind: 'shudderstoneTotem', owner, team: 0, pos: at, duration: 8 });
    const gone = (unit: number): SimEvent => ({ type: 'summonEnd', unit, kind: 'shudderstoneTotem', reason: 'expired' });
    expect(told(t, [totem(80), totem(81, FRIEND), burst(80, 'shudderstoneTotem', 2), burst(81, 'shudderstoneTotem', 4), burst(80, 'shudderstoneTotem', 0), burst(80, 'shudderstoneTotem', 1), gone(81)])).toEqual([]);
    expect(told(t, [gone(80)])).toEqual(['Shudderstone Totem struck 3 times']);
    expect(told(t, [totem(82), burst(82, 'shudderstoneTotem', 0), gone(82)])).toEqual([]);
  });

  it('tells what the necromancer\'s raised dead dealt once the last of each raising is gone', () => {
    const t = new UltTally();
    const up = (unit: number, kind: 'thrall' | 'rusher' | 'boneThane', owner = ME): SimEvent => ({ type: 'summon', unit, kind, owner, team: 0, pos: at, duration: 10 });
    const down = (unit: number, kind: 'thrall' | 'rusher' | 'boneThane'): SimEvent => ({ type: 'summonEnd', unit, kind, reason: 'defeated' });
    expect(told(t, [up(50, 'thrall'), up(51, 'thrall'), up(52, 'thrall', FRIEND), hurt(ME, 'thrall', 60), hurt(ME, 'thrall', 60), hurt(FRIEND, 'thrall', 60), down(50, 'thrall'), down(52, 'thrall')])).toEqual([]);
    expect(told(t, [down(51, 'thrall')])).toEqual(['Raise Thralls dealt 120 damage']);
    expect(told(t, [up(53, 'rusher'), up(54, 'rusher'), hurt(ME, 'charnelRush', 180), down(53, 'rusher'), hurt(ME, 'charnelRush', 140), down(54, 'rusher')])).toEqual(['Charnel Rush dealt 320 damage']);
    expect(told(t, [up(55, 'boneThane'), hurt(ME, 'boneThane', 90), hurt(ME, 'boneThane', 90), down(55, 'boneThane')])).toEqual(['Bone Thane dealt 180 damage']);
    expect(told(t, [up(56, 'rusher'), down(56, 'rusher')])).toEqual([]);
  });

  it('tells what the rogue dealt with her blood up and what Slip Away mended, and what the Snaring Roots held', () => {
    const t = new UltTally();
    const cast = (ability: string, unit = ME): SimEvent => ({ type: 'cast', unit, ability, pos: at, dir: at, target: null });
    const ends = (kind: 'haste' | 'hot', ability: string, unit = ME): SimEvent => ({ type: 'effectEnd', unit, kind, ability });
    expect(told(t, [hurt(ME, 'knife', 50), cast('bloodUp'), cast('bloodUp', FRIEND), hurt(ME, 'knife', 50), hurt(ME, 'venomFan', 75), ends('haste', 'bloodUp', FRIEND)])).toEqual([]);
    expect(told(t, [ends('haste', 'bloodUp'), hurt(ME, 'knife', 50)])).toEqual(['Blood Up dealt 125 damage']);
    const mend = (amount: number, target = ME): SimEvent => ({ type: 'heal', target, source: ME, amount, ability: 'slipAway' });
    expect(told(t, [cast('slipAway'), mend(40), mend(40), mend(40, FRIEND), ends('hot', 'slipAway')])).toEqual(['Slip Away mended 80 health']);
    const call = (unit: number, strike: number): SimEvent => ({ type: 'strikeCall', unit, strike, kind: 'snaringRoots', pos: at, radius: 1, delay: 0.4, yaw: 0, length: 14 });
    const land = (strike: number, hits: number): SimEvent => ({ type: 'strikeLand', strike, kind: 'snaringRoots', pos: at, radius: 1, yaw: 0, length: 14, hits });
    expect(told(t, [call(ME, 20), call(FRIEND, 21), land(21, 2), land(20, 3), call(ME, 22), land(22, 0)])).toEqual(['Snaring Roots held 3 foes']);
  });

  it('tells what Bristle threw back, Sudden Rain healed, Kept Flame mended and Brittle Hex added', () => {
    const t = new UltTally();
    expect(told(t, [burst(ME, 'bristle', 2), burst(ME, 'bristle', 0), burst(FRIEND, 'bristle', 3)])).toEqual(['Bristle threw back 2 foes']);
    // The rain falls on him too.
    expect(told(t, [burst(ME, 'suddenRain', 3), burst(ME, 'suddenRain', 1), burst(FRIEND, 'suddenRain', 4)])).toEqual(['Sudden Rain healed 2 allies']);
    const cast = (ability: string, target: number): SimEvent => ({ type: 'cast', unit: ME, ability, pos: at, dir: at, target });
    const mend = (amount: number, target = FRIEND): SimEvent => ({ type: 'heal', target, source: ME, amount, ability: 'keptFlame' });
    const out = (unit: number, kind: 'hot' | 'brittle', ability: string): SimEvent => ({ type: 'effectEnd', unit, kind, ability });
    expect(told(t, [cast('keptFlame', FRIEND), mend(60), mend(60), mend(60, 7), out(7, 'hot', 'keptFlame'), out(FRIEND, 'hot', 'keptFlame')])).toEqual(['Kept Flame mended 120 health']);
    // A hex that makes blows land a fifth harder: the hex's share of 1,200 dealt is 200.
    expect(told(t, [hurt(ME, 'knucklebones', 300), cast('brittleHex', FOE), hurt(ME, 'marrowLance', 600), hurt(FRIEND, 'hurledAxe', 600), hurt(ME, 'marrowLance', 600, 9), out(FOE, 'brittle', 'brittleHex')]))
      .toEqual(['Brittle Hex added 200 damage']);
  });
});
