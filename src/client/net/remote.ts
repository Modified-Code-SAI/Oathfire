// Drawing everyone else smoothly.
//
// The server sends where things are sixty times a second, but messages bunch
// up and spread out on their way. Drawing each one the moment it lands would
// make other players stutter. Instead every message is kept for a moment and
// other players are drawn slightly in the past, gliding from one known
// position to the next. The whole picture of other players (where they are,
// their health, what they just did) is taken from that same past moment, so it
// always hangs together.

import { blendAngle, blendUnitPos, isTeleport } from '../../sim/net/interp';
import { type IncomingEvent, SnapshotDecoder } from '../../sim/net/snapshot';
import { type Plain, isVec3 } from '../../sim/net/state';
import { ByteReader } from '../../sim/net/wire';
import type { V3 } from '../../sim/vec';
import { TICK_RATE } from '../../sim/data';

interface Sample {
  tick: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
}

const TRACK_LENGTH = 32;
/** With no newer message to glide towards, carry on in a straight line for at most this many ticks. */
const MAX_GUESS_TICKS = 6;
/** Events older than this when they come up for showing are skipped (after the tab was hidden, say). */
export const STALE_EVENT_TICKS = TICK_RATE;

class Track {
  private readonly samples: Sample[] = [];
  hasVel = false;
  hasAngles = false;

  push(tick: number, entry: Plain): void {
    const pos = entry.pos as V3;
    let s: Sample;
    if (this.samples.length < TRACK_LENGTH) {
      s = { tick, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0 };
    } else s = this.samples.shift()!;
    s.tick = tick;
    s.x = pos.x;
    s.y = pos.y;
    s.z = pos.z;
    const vel = entry.vel;
    this.hasVel = isVec3(vel);
    if (isVec3(vel)) {
      s.vx = vel.x;
      s.vy = vel.y;
      s.vz = vel.z;
    }
    this.hasAngles = typeof entry.yaw === 'number' && typeof entry.pitch === 'number';
    if (this.hasAngles) {
      s.yaw = entry.yaw as number;
      s.pitch = entry.pitch as number;
    }
    this.samples.push(s);
  }

  /** Works out the pose at `tick` and writes it to `out`. False if nothing is known yet. */
  at(tick: number, unitRules: boolean, out: Sample): boolean {
    const list = this.samples;
    const n = list.length;
    if (n === 0) return false;
    let i = n - 1;
    while (i > 0 && list[i]!.tick > tick) i--;
    const a = list[i]!;
    const b = i + 1 < n ? list[i + 1]! : null;

    if (!b || tick <= a.tick) {
      // Past the newest message (or before the oldest): hold, or coast briefly.
      const ahead = b ? 0 : Math.min(Math.max(0, tick - a.tick), MAX_GUESS_TICKS) / TICK_RATE;
      let vx = a.vx, vy = a.vy, vz = a.vz;
      if (!this.hasVel && i > 0) {
        const p = list[i - 1]!;
        const span = (a.tick - p.tick) / TICK_RATE || 1;
        vx = (a.x - p.x) / span;
        vy = (a.y - p.y) / span;
        vz = (a.z - p.z) / span;
      }
      out.x = a.x + vx * ahead;
      out.y = a.y + vy * ahead;
      out.z = a.z + vz * ahead;
      out.vx = a.vx;
      out.vy = a.vy;
      out.vz = a.vz;
      out.yaw = a.yaw;
      out.pitch = a.pitch;
      return true;
    }

    const t = (tick - a.tick) / (b.tick - a.tick);
    if (unitRules) blendUnitPos(a, b, t, out);
    else {
      out.x = a.x + (b.x - a.x) * t;
      out.y = a.y + (b.y - a.y) * t;
      out.z = a.z + (b.z - a.z) * t;
    }
    out.vx = a.vx + (b.vx - a.vx) * t;
    out.vy = a.vy + (b.vy - a.vy) * t;
    out.vz = a.vz + (b.vz - a.vz) * t;
    out.yaw = blendAngle(a.yaw, b.yaw, t);
    out.pitch = a.pitch + (b.pitch - a.pitch) * t;
    return true;
  }
}

export interface DueEvent {
  tick: number;
  event: IncomingEvent;
}

export class RemoteWorld {
  /** The world as of the newest message. The player's own hero is read from here. */
  readonly latest = new SnapshotDecoder();
  /** The world as of the moment being drawn. Other players are read from here. */
  readonly shown = new SnapshotDecoder();
  newestTick = -1;
  shownTick = -1;

  private readonly waiting: { tick: number; data: Uint8Array; offset: number }[] = [];
  private readonly tracks = new Map<string, Map<number, Track>>();
  private readonly drawn = new WeakMap<object, V3>();
  private readonly scratch: Sample = { tick: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0 };

  /** Takes in a snapshot the moment it arrives. `offset` is where its body starts. Returns its events. */
  receive(tick: number, data: Uint8Array, offset: number): IncomingEvent[] {
    const r = new ByteReader(data);
    r.offset = offset;
    this.latest.readLists(r);
    const events = this.latest.readEvents(r);
    this.newestTick = tick;
    this.waiting.push({ tick, data, offset });
    for (const [name, list] of this.latest.lists) {
      let tracks = this.tracks.get(name);
      for (const [id, entry] of list.items) {
        if (!isVec3(entry.pos)) continue;
        if (!tracks) {
          tracks = new Map();
          this.tracks.set(name, tracks);
        }
        let track = tracks.get(id);
        if (!track) {
          track = new Track();
          tracks.set(id, track);
        }
        track.push(tick, entry);
      }
    }
    return events;
  }

  /** Brings the drawn world up to `tick` and returns the events that fall due. */
  playTo(tick: number): DueEvent[] {
    const due: DueEvent[] = [];
    while (this.waiting.length > 0 && this.waiting[0]!.tick <= tick) {
      const next = this.waiting.shift()!;
      const r = new ByteReader(next.data);
      r.offset = next.offset;
      this.shown.readLists(r, {
        removed: (list, entry) => {
          this.tracks.get(list)?.delete(entry.id as number);
        },
      });
      for (const event of this.shown.readEvents(r)) {
        const at = next.tick - event.back;
        if (tick - at <= STALE_EVENT_TICKS) due.push({ tick: at, event });
      }
      this.shownTick = next.tick;
    }
    return due;
  }

  /**
   * Places everything in the drawn world where it was at `tick` (which may fall
   * between two messages). Each entry gets `pos` for now and `prevPos` for one
   * step ago, the same pair the renderer already glides between for the player's own hero.
   */
  pose(tick: number): void {
    const s = this.scratch;
    for (const [name, list] of this.shown.lists) {
      const tracks = this.tracks.get(name);
      if (!tracks) continue;
      const unitRules = name === 'units';
      for (const [id, entry] of list.items) {
        const track = tracks.get(id);
        if (!track || !track.at(tick, unitRules, s)) continue;
        let pos = entry.pos as V3 | undefined;
        if (!isVec3(pos)) {
          pos = { x: 0, y: 0, z: 0 };
          entry.pos = pos;
        }
        pos.x = s.x;
        pos.y = s.y;
        pos.z = s.z;
        let prev = entry.prevPos as V3 | undefined;
        if (!isVec3(prev)) {
          prev = { x: s.x, y: s.y, z: s.z };
          entry.prevPos = prev;
        }
        const last = this.drawn.get(entry);
        if (!last) this.drawn.set(entry, { x: s.x, y: s.y, z: s.z });
        if (!last || (unitRules && isTeleport(last, pos))) {
          // New on the scene, or it blinked: no smear across the gap.
          prev.x = s.x;
          prev.y = s.y;
          prev.z = s.z;
        } else {
          prev.x = last.x;
          prev.y = last.y;
          prev.z = last.z;
        }
        if (last) {
          last.x = s.x;
          last.y = s.y;
          last.z = s.z;
        }
        if (track.hasVel) {
          const vel = entry.vel as V3;
          if (isVec3(vel)) {
            vel.x = s.vx;
            vel.y = s.vy;
            vel.z = s.vz;
          }
        }
        if (track.hasAngles) {
          entry.yaw = s.yaw;
          entry.pitch = s.pitch;
        }
      }
    }
  }
}
