// The game as it stands at this moment, for the parts of it that live in files of their own (the guided match,
// the trials, the opening, the oaths, the team calls). The sitting, the world and the player's hero are swapped for
// new ones as matches begin, so each part asks for them when it needs them and keeps none of them.

import type { HeroId } from '../../sim/data';
import type { HeroState, Unit } from '../../sim/types';
import type { WorldView } from '../world';
import type { OnlineSession } from './online';
import type { Sitting } from './session';

export interface Now {
  /** The sitting under way: the practice yard or a match, played here or on a server. */
  readonly session: Sitting;
  /** The same sitting if it is played on a server, or null. */
  readonly online: OnlineSession | null;
  /** The world the sitting is played in. */
  readonly sim: WorldView;
  /** The player's hero, and what they carry. */
  readonly hero: Unit;
  readonly heroState: HeroState;
  readonly heroId: HeroId;
  /** True while the player plays: false with the menu up. */
  readonly running: boolean;
  /** True once the player has played in the sitting under way. */
  readonly entered: boolean;
  /** True once the summary of the match under way has been shown. */
  readonly resultShown: boolean;
}
