// Team calls as the game makes them: the call wheel's calls and what each is named, the words a call puts in
// the calls list, the line the caller's voice says for it, where a ping points, and the bots' own calls in a
// match played here in the browser. What can be called and how often is src/sim/calls.ts; the display is
// view.ts, and main.ts joins them to the match.

import type { CallId } from '../../sim/calls';
import { HERO_DATA, type HeroId } from '../../sim/data';
import type { ObjectiveView } from '../../sim/modes';
import type { CallLine, LineKind } from '../audio/voices';

/** The calls on the wheel. */
export type WheelCall = 'heal' | 'ult' | 'push' | 'omw' | 'back' | 'thanks' | 'hold' | 'group';

/** The wheel's calls, clockwise from the top: help at the top, attack and defend to either side, fall back below. */
export const WHEEL: readonly WheelCall[] = ['heal', 'ult', 'push', 'omw', 'back', 'thanks', 'hold', 'group'];

/** Mouse counts the wheel's pointer must move from the middle before it points at a call. */
export const WHEEL_DEAD = 22;

/** The call the wheel's pointer points at, or null while it is near the middle. `y` grows downwards. */
export const wheelPick = (x: number, y: number): WheelCall | null => {
  if (Math.hypot(x, y) < WHEEL_DEAD) return null;
  // Turned from the top, clockwise.
  const turn = Math.atan2(y, x) + Math.PI / 2;
  const i = ((Math.round(turn / (Math.PI / 4)) % 8) + 8) % 8;
  return WHEEL[i]!;
};

/** What a team is playing for at the moment, which changes what attacking and defending mean. */
export interface CallScene {
  objective: ObjectiveView | null;
  team: number;
}

const attack = ({ objective: o, team }: CallScene): string => {
  if (o?.fires) return 'Take the fires';
  if (o?.phase === 'march' && o.cart) return o.cart.team === team ? 'Push the cart' : 'Stop the cart';
  if (o?.ring && o.phase !== 'rest') return o.mode === 'emberRun' ? 'Take the shrine' : 'Take the ring';
  return 'Attack';
};

const defend = ({ objective: o }: CallScene): string => {
  if (o?.fires) return 'Hold the fires';
  if (o?.ring && o.phase !== 'rest') return o.mode === 'emberRun' ? 'Hold the shrine' : 'Hold the ring';
  return o?.phase === 'march' ? 'Hold here' : 'Defend';
};

/** A call's name on the wheel. */
export const wheelLabel = (call: WheelCall, scene: CallScene): string => {
  switch (call) {
    case 'heal':
      return 'Need healing';
    case 'ult':
      return 'Ultimate';
    case 'push':
      return attack(scene);
    case 'omw':
      return 'On my way';
    case 'back':
      return 'Fall back';
    case 'thanks':
      return 'Thanks';
    case 'hold':
      return defend(scene);
    case 'group':
      return 'Group up';
  }
};

/** What else a call carries: the ultimate's charge, and the name of the foe pointed at. */
export interface CallExtra {
  charge?: number | null;
  foe?: string | null;
}

/** The words a call puts in the calls list. */
export const callText = (call: CallId, scene: CallScene, extra: CallExtra = {}): string => {
  switch (call) {
    case 'ult': {
      const charge = Math.floor(extra.charge ?? 0);
      return charge >= 100 ? 'Ultimate ready' : `Ultimate charging (${charge}%)`;
    }
    case 'hello':
      return 'Hello';
    case 'enemy':
      return extra.foe ? `Enemy here: ${extra.foe}` : 'Enemy here';
    case 'here':
      return 'Over here';
    case 'heal':
      return 'I need healing';
    default:
      return wheelLabel(call, scene);
  }
};

/** The line the caller says for a call: for the ultimate, whether it is ready. */
export const callLine = (call: CallId, charge: number | null = null): LineKind | CallLine =>
  call === 'ult' ? ((charge ?? 0) >= 100 ? 'ready' : 'charging') : call;

/** How long a call's mark stays: over the caller's head, and on a spot or a foe pointed at. */
export const CALL_SHOWN = {
  /** Seconds the call's mark shows over the caller's head. */
  head: 3,
  /** Seconds a spot pointed at stays marked. */
  here: 7,
  /** Seconds a foe pointed at stays marked: where they were, not where they go. */
  enemy: 4.5,
  /** Seconds a line stays in the calls list. */
  line: 6,
} as const;

// ------------------------------------------------------------------------------------------------------------ ping

type P = { x: number; y: number; z: number };

/** A foe that can be pointed at: a hero of the other team, alive and in plain sight. */
export interface PingFoe {
  id: number;
  /** The middle of their body. */
  at: P;
}

/** What a ping lands on: a foe, a spot, or nothing (the sky). */
export type PingAim = { call: 'enemy'; unit: number; at: P } | { call: 'here'; at: P } | null;

/** How far a ping reaches, in metres. */
export const PING_REACH = 150;

/**
 * What a ping from `eye` along `dir` (a unit vector) lands on. A foe within a little of the line of sight, nearer
 * than the first thing solid, is named; anything else marks the spot where the line meets the world.
 * `wall` is how far the line goes before something solid, or null if it never meets anything.
 */
export const pingAim = (eye: P, dir: P, wall: number | null, foes: readonly PingFoe[]): PingAim => {
  let best: PingFoe | null = null;
  let bestAlong = Infinity;
  for (const foe of foes) {
    const dx = foe.at.x - eye.x, dy = foe.at.y - eye.y, dz = foe.at.z - eye.z;
    const along = dx * dir.x + dy * dir.y + dz * dir.z;
    if (along <= 0.5 || along > PING_REACH || (wall !== null && along > wall + 0.6)) continue;
    const off = Math.hypot(dx - dir.x * along, dy - dir.y * along, dz - dir.z * along);
    // A body is about a metre across; far off, a little more is allowed for the hand's wobble.
    if (off > 0.9 + along * 0.015) continue;
    if (along < bestAlong) {
      best = foe;
      bestAlong = along;
    }
  }
  if (best) return { call: 'enemy', unit: best.id, at: { ...best.at } };
  if (wall === null || wall > PING_REACH) return null;
  return { call: 'here', at: { x: eye.x + dir.x * wall, y: eye.y + dir.y * wall, z: eye.z + dir.z * wall } };
};

// ------------------------------------------------------------------------------------------------- bots' calls

/** How chatty the bots on the player's team are. */
export const BOT_CALLS = {
  /** Below this share of their health a bot asks for healing, if the team has a healer. */
  hurt: 0.35,
  /** ...and not again until they have been back above this. */
  mended: 0.6,
  /** Chance a bot asks for healing when it could. */
  healChance: 0.6,
  /** Chance a bot says its ultimate is ready when it fills. */
  ultChance: 0.4,
  /** Chance a bot thanks the player for healing it from low. */
  thanksChance: 0.5,
  /** Seconds between any two bots' calls, so the team is never a chorus. */
  gap: 5,
  /** Seconds before the same bot says the same call again. */
  again: 25,
  /** Seconds into the match the bots greet the team, and how many do. */
  hello: [1.6, 3.4] as readonly number[],
} as const;

/** A seat the bots' calls are worked out for. */
export interface ChatSeat {
  unit: { id: number; alive: boolean; hp: number; maxHp: number; hero?: { heroId: HeroId; ult: number } | null };
  team: number;
  /** Anything but null for a seat a bot plays. */
  bot: unknown;
}

/** One bot's call, ready to be made. */
export interface BotCall {
  seat: number;
  call: CallId;
  charge?: number;
}

/**
 * The calls the bots on the player's team make, as people would: hello at the start, asking for healing when
 * low and there is a healer, saying when their ultimate is ready, and thanks for the player's healing. Never
 * more than one at a time, with a gap between. Seats are by their place in the list given.
 */
export class BotChatter {
  private time = 0;
  private lastCall = -Infinity;
  private readonly said = new Map<string, number>();
  private readonly asked = new Set<number>();
  private readonly ultWas = new Map<number, number>();
  private readonly hellos: Array<{ at: number; seat: number }> = [];
  private readonly queue: BotCall[] = [];

  constructor(
    seats: readonly ChatSeat[],
    team: number,
    private readonly random: () => number = Math.random,
  ) {
    const friends = seats.map((s, i) => ({ s, i })).filter(({ s }) => s.bot && s.team === team);
    for (const at of BOT_CALLS.hello) {
      if (!friends.length) break;
      const pick = friends.splice(Math.floor(this.random() * friends.length), 1)[0]!;
      this.hellos.push({ at, seat: pick.i });
    }
  }

  /** The player healed someone: a bot healed from low may thank them. */
  healed(seats: readonly ChatSeat[], target: number, amount: number, team: number): void {
    const i = seats.findIndex((s) => s.unit.id === target);
    const s = seats[i];
    if (!s || !s.bot || s.team !== team || !s.unit.alive) return;
    if ((s.unit.hp - amount) / s.unit.maxHp > BOT_CALLS.hurt + 0.1) return;
    if (this.random() < BOT_CALLS.thanksChance) this.want(i, 'thanks');
  }

  /** A bot on the team has just spoken outside these calls, answering the player: the rest wait their turn. */
  spoke(): void {
    this.lastCall = this.time;
  }

  /** Moves on by `dt` seconds. The call to make now, if any. */
  step(dt: number, seats: readonly ChatSeat[], team: number): BotCall | null {
    this.time += dt;
    while (this.hellos.length && this.hellos[0]!.at <= this.time) this.want(this.hellos.shift()!.seat, 'hello');
    seats.forEach((s, i) => {
      const { unit } = s;
      if (!s.bot || s.team !== team || !unit.hero) return;
      const hero = unit.hero;
      const share = unit.hp / unit.maxHp;
      if (!unit.alive || share >= BOT_CALLS.mended) this.asked.delete(i);
      else if (share < BOT_CALLS.hurt && !this.asked.has(i)) {
        this.asked.add(i);
        // Only worth asking where someone else on the team can heal.
        const healer = seats.some((o) => o !== s && o.team === team && o.unit.alive && o.unit.hero && HERO_DATA[o.unit.hero.heroId].role === 'mender');
        if (healer && this.random() < BOT_CALLS.healChance) this.want(i, 'heal');
      }
      const ult = hero.ult;
      const was = this.ultWas.get(i) ?? ult;
      this.ultWas.set(i, ult);
      if (unit.alive && ult >= 100 && was < 100 && this.random() < BOT_CALLS.ultChance) this.want(i, 'ult');
    });
    if (this.time - this.lastCall < BOT_CALLS.gap) return null;
    while (this.queue.length) {
      const next = this.queue.shift()!;
      const s = seats[next.seat];
      // A call that no longer fits is dropped: the fallen do not ask for healing, a spent ultimate is not ready.
      if (!s || (!s.unit.alive && next.call !== 'hello')) continue;
      if (next.call === 'ult' && (s.unit.hero?.ult ?? 0) < 100) continue;
      if (next.call === 'heal' && s.unit.hp / s.unit.maxHp >= BOT_CALLS.mended) continue;
      this.lastCall = this.time;
      this.said.set(`${next.seat}:${next.call}`, this.time);
      return next.call === 'ult' ? { ...next, charge: 100 } : next;
    }
    return null;
  }

  private want(seat: number, call: CallId): void {
    if (this.time - (this.said.get(`${seat}:${call}`) ?? -Infinity) < BOT_CALLS.again) return;
    if (this.queue.some((q) => q.seat === seat && q.call === call)) return;
    // Only a few wait their turn; anything older than the newest few is stale.
    if (this.queue.length >= 3) this.queue.shift();
    this.queue.push({ seat, call });
  }
}
