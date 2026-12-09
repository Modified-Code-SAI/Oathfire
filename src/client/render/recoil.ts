// Shots kick back.
//
// A caster's shot moved the arm that loosed it and nothing else: a pyromancer's fire bolt, a necromancer's lance of
// bone, a shaman's fork of lightning all left a body standing as still as a target. Now each shot kicks the chest
// back from where it aims, a few degrees, the head with it, and it springs forward again (rig.ts `Biped.recoil`, on
// the same spring a blow knocks it with). The heavier the shot, the harder; shots that come quickly kick less, so a
// stream of them does not shake the body, and a held beam not at all. A main attack that strikes within reach (the
// rogue's knifework, the druid's whipvine) is no shot and does not kick.

import type { HeroId } from '../../sim/data';

/**
 * How hard each hero's main shot kicks the chest back, in radians a second on the chest's spring (a kick of 5 tips
 * it back about 7° a twentieth of a second after the shot, the head a little more, and it is back within a quarter
 * of a second). Heroes whose main attack is a swing or a throw carry the whole body
 * into it instead (blow.ts) and kick none.
 */
export const RECOIL: Readonly<Record<HeroId, number>> = {
  warrior: 0,
  templar: 0,
  pyromancer: 5,
  necromancer: 4.6,
  rogue: 2.6,
  druid: 3.8,
  cleric: 4.2,
  shaman: 5.8,
};

/** Shots this many seconds apart or more kick fully; `quick` apart or less, none. */
export const RECOIL_PACE = { full: 0.45, quick: 0.15 };

/** How much of a kick shows for shots `interval` seconds apart: 1 for slow shots, down to 0 for a quick stream. */
export const recoilPace = (interval: number): number => {
  const c = Math.max(0, Math.min(1, (interval - RECOIL_PACE.quick) / (RECOIL_PACE.full - RECOIL_PACE.quick)));
  return c * c * (3 - 2 * c);
};

/** What of a main attack's numbers tells how it kicks: how often it comes, and whether it strikes in an arc within reach. */
export interface Shot {
  interval?: number;
  arcDegrees?: number;
}

/**
 * How hard `hero`'s main attack `shot` kicks the chest back, in radians a second: none for a strike within reach, and
 * for one without a set pace as if it came slowly.
 */
export const recoilOf = (hero: HeroId, shot: Shot | undefined): number =>
  shot?.arcDegrees !== undefined ? 0 : RECOIL[hero] * recoilPace(shot?.interval ?? 1);
