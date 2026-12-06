// What an objective mode shows of itself, whichever mode it is.
//
// A mode is a set of rules laid over the fight: it watches where the heroes stand, keeps a score, and
// says when the match is won. It never moves a hero or deals a blow itself (the one exception is sending
// everyone home between rounds), so the same fight rules serve every mode.
//
// The modes are written against the rules world (`Sim`) alone, so the match server can run them as the
// browser does.

import type { V3 } from '../vec';

export type ObjectiveMode = 'emberRun' | 'stronghold' | 'signalFires';
/**
 * Whatever rules a match is played by beside the fight's own: an objective mode, or Elimination (elimination.ts),
 * which has no objective on the map but rounds like Ember Run's, played in the Proving Yard.
 */
export type RulesMode = ObjectiveMode | 'elimination';

/** A ring that is being fought over. */
export interface RingView {
  pos: V3;
  radius: number;
  /** The team whose it is: 0 or 1, or -1 while it is nobody's. */
  owner: number;
  /** How far the taking of it has gone, 0 to 1, and for which team. */
  progress: number;
  leader: number;
  /** True while both teams stand in it, so that nothing moves. */
  contested: boolean;
  /** How many heroes of each team stand in it. */
  inside: [number, number];
}

/** The cart, while it is out. */
export interface CartView {
  pos: V3;
  /** The way it faces along its road, as a turn about the upright. */
  yaw: number;
  /** How much its front is tipped up by the lie of the road, in radians. */
  pitch: number;
  /** The team pushing it. */
  team: number;
  /** How far along its road it is, and how long the road is, in metres. */
  along: number;
  length: number;
  /** How many of its own team are at it, and whether an enemy at it is holding it still. */
  pushers: number;
  blocked: boolean;
  /** 1 while it rolls forward, -1 while it rolls back, 0 while it stands. */
  rolling: -1 | 0 | 1;
}

export type Phase =
  /** Ember Run: the shrine is cold, and is being fought over. */
  | 'kindle'
  /** Ember Run: the cart is out. */
  | 'march'
  /** A short breath after a point, before the next round. */
  | 'rest'
  /** Stronghold: a ring is lit. Signal Fires: the whole match. */
  | 'hold'
  /** Elimination: a round is being fought. */
  | 'fight';

export interface ObjectiveView {
  mode: RulesMode;
  phase: Phase;
  /** Points scored by each team, and how many win. */
  score: [number, number];
  target: number;
  ring: RingView | null;
  cart: CartView | null;
  /** Ticks left on the round's own clock, or -1 when it has none. */
  clock: number;
  /**
   * True once a clock has run out but play goes on. Ember Run: the round's, while the attackers are still at the
   * cart. Stronghold and Signal Fires: the match's, while the team behind is still at the ring or at a fire not
   * theirs, or the score is level (`sudden`).
   */
  overtime: boolean;
  /** Ticks left in the whole match. */
  matchClock: number;
  /**
   * Ember Run: while the cart is well down its road, its team's forward camp, behind it on the road, where their
   * fallen come back instead of at their gate. Null while there is none. Left out by the other modes.
   */
  camp?: { team: number; pos: V3 } | null;
  /** True once the match clock has run out with the score level. The next point wins. */
  sudden?: boolean;
  /**
   * Ember Run: true once the round's shrine has stood cold for `EMBER_RUN.flareSeconds`: from then on a team with
   * more heroes at it lights it even while both teams are there.
   */
  flare?: boolean;
  /** The winning team once the match is over: 0 or 1, or -1 for a draw. Null while it is being played. */
  winner: number | null;
  /**
   * Signal Fires: every fire on the map, in the order of the map's places for a ring (the middle one first).
   * A fire's `owner` is the team it burns for. Its `progress` is how high it burns, toward its `leader`: for a
   * fire that is someone's, 1 is full and less is being put out; for one that is nobody's, how far a team has
   * gone in lighting it. Left out by the other modes.
   */
  fires?: RingView[];
  /** Elimination: the round being fought, from 1. Left out by the other modes. */
  round?: number;
  /** Elimination: how many heroes of each team are standing. Left out by the other modes. */
  standing?: [number, number];
}

/** Things a mode tells the screen about as they happen. */
export type ObjectiveEvent =
  /** A round began: the ring is open to be taken. */
  | { type: 'roundStart'; round: number }
  /** A team took the ring. In Ember Run this lights the shrine and scores. */
  | { type: 'ringTaken'; team: number }
  | { type: 'cartOut'; team: number }
  /** The cart reached the gate. */
  | { type: 'cartHome'; team: number }
  /** The clock ran out on the cart. `scored` is false when the defenders stood at match point, which must be won on the attack. */
  | { type: 'cartHeld'; team: number; scored: boolean }
  | { type: 'overtime' }
  /** The match clock ran out with the score level. The next point wins: in Ember Run, whoever lights the shrine. */
  | { type: 'suddenDeath' }
  /** Ember Run: the shrine has stood cold so long that it flares: the team with more heroes at it lights it. */
  | { type: 'shrineFlare' }
  /** Ember Run: the cart is far enough down the road that its team now comes back at a camp behind it, or no longer does. */
  | { type: 'campOpen'; team: number }
  | { type: 'campClosed'; team: number }
  /** Stronghold: the ring moved to another of its places. */
  | { type: 'ringMoved'; index: number }
  /** Signal Fires: a team lit a fire, by its place in `fires`. */
  | { type: 'fireLit'; team: number; index: number }
  /** Signal Fires: a team's fire was put out by the other team. */
  | { type: 'fireOut'; team: number; index: number }
  /** Signal Fires: a team holds every fire at once, and scores faster until it loses one. */
  | { type: 'blaze'; team: number }
  | { type: 'point'; team: number; score: [number, number] }
  /** Elimination: a team took a round, with the other side all down, or with more standing when its clock ran out (`byTime`). */
  | { type: 'roundWon'; team: number; byTime: boolean; score: [number, number] }
  /** Elimination: a round nobody took: both sides fell at once, or were level when its clock ran out. */
  | { type: 'roundLevel'; byTime: boolean }
  /** Elimination: a team is down to its last hero standing. */
  | { type: 'lastStanding'; team: number }
  | { type: 'matchOver'; winner: number };

/** What every objective mode can do. */
export interface Objective {
  readonly view: ObjectiveView;
  /** Runs the mode's rules for one tick, after the fight's own. `defeats` are the heroes who fell this tick, by the team that lost them. */
  step(defeats: readonly number[]): ObjectiveEvent[];
}
