// What the screen reads from a match, however the match is being run.
//
// Offline the rules run here in the browser, and this is the rules world itself (`Sim`). Online the
// match runs on a server, and this is the player's view of it (`NetWorld` in `net/client.ts`).
// Graphics, sound and the display are written against this, so they neither know nor care which.

import type { MapDef } from '../sim/map';
import type { MapCollision, RayHit } from '../sim/physics';
import type { Barrier, Draught, EffectKind, Projectile, Strike, Unit, Zone } from '../sim/types';
import type { V3 } from '../sim/vec';

export interface WorldView {
  /** The tick the match has reached. Online, the tick everyone but the player's own hero is drawn at. */
  readonly tick: number;
  readonly units: readonly Unit[];
  readonly projectiles: readonly Projectile[];
  readonly strikes: readonly Strike[];
  readonly zones: readonly Zone[];
  readonly barriers: readonly Barrier[];
  /** The healing draughts on the map, standing or drunk. */
  readonly draughts: readonly Draught[];
  readonly map: MapDef;
  readonly collision: MapCollision;
  unit(id: number): Unit | undefined;
  eye(u: Unit): V3;
  /** The way a unit is looking, unit length. */
  aim(u: Unit): V3;
  center(u: Unit): V3;
  isEnemy(a: Unit, b: Unit): boolean;
  isFrozen(u: Unit): boolean;
  isStunned(u: Unit): boolean;
  isPhased(u: Unit): boolean;
  isStealthed(u: Unit): boolean;
  /** Whether a unit is under an effect of this kind, from this ability if one is named. */
  hasEffect(u: Unit, kind: EffectKind, ability?: string): boolean;
  /** How far a shot by `team` travels along a ray before the map or an enemy barrier stops it. `dir` must be unit length. */
  shotReach(team: number, origin: V3, dir: V3, range: number): { distance: number; wall: RayHit | null; barrier: Barrier | null };
}
