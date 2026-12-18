// How the objective of an online match travels to players.
//
// The match server runs the objective's rules (`src/sim/modes`), just as a match against bots does in the
// browser. Players are sent what the rules show of it as one more list in each snapshot, so that it
// arrives in step with everything else they see, and is sent only where it changed:
//
// - one entry holds the view (the phase, the score, the ring, the clocks), without the cart;
// - while the cart is out it has an entry of its own. Its `pos`, `yaw` and `pitch` are glided between
//   messages like anyone's, and its `along` lets a player's game stand the cart where the server has it.
//
// What the rules announce as it happens (the shrine lit, a point, the cart home) goes as an event.

import type { CartView, ObjectiveEvent, ObjectiveView } from '../modes/types';
import type { Pose } from '../physics';
import type { RaidEvent } from '../raid/types';
import type { Plain } from './state';

/** The name of the list the objective travels in. */
export const OBJECTIVE_LIST = 'objectives';
/** The type of the event that carries one of the objective's announcements. */
export const NEWS = 'objective';
/** The type of the snapshot event that carries a Raid announcement (phase shift, seal broken, stagger break, extraction). */
export const RAID_NEWS = 'raid';

export interface NewsEvent {
  type: typeof NEWS;
  news: ObjectiveEvent;
}

export interface RaidNewsEvent {
  type: typeof RAID_NEWS;
  news: RaidEvent;
}

const VIEW_ID = 1;

/** The cart's fields that are sent as they are. Its place is sent apart, to be glided. */
type CartFacts = Omit<CartView, 'pos' | 'yaw' | 'pitch'>;

/** Turns the objective's rules into the entries that are sent. One per match, on the server. */
export class ObjectiveSender {
  private readonly viewEntry: { id: number; view: Omit<ObjectiveView, 'cart'> | null } = { id: VIEW_ID, view: null };
  private cartEntry: (CartFacts & { id: number; pos: Pose['pos']; yaw: number; pitch: number }) | null = null;
  private lastCart: CartView | null = null;
  /** Each time the cart goes out it is a new entry, so that it is not glided over from where the last one stood. */
  private nextCartId = VIEW_ID + 1;
  private readonly out: { id: number }[] = [];

  /** The entries for the objective as it stands now. The same array is handed back each time. */
  entries(view: ObjectiveView): { id: number }[] {
    const { cart, ...rest } = view;
    this.viewEntry.view = rest;
    if (cart !== this.lastCart) {
      this.lastCart = cart;
      this.cartEntry = cart ? { id: this.nextCartId++, pos: cart.pos, yaw: 0, pitch: 0, team: 0, along: 0, length: 0, pushers: 0, blocked: false, rolling: 0 } : null;
    }
    this.out.length = 0;
    this.out.push(this.viewEntry);
    const sent = this.cartEntry;
    if (cart && sent) {
      sent.pos = cart.pos;
      sent.yaw = cart.yaw;
      sent.pitch = cart.pitch;
      sent.team = cart.team;
      sent.along = cart.along;
      sent.length = cart.length;
      sent.pushers = cart.pushers;
      sent.blocked = cart.blocked;
      sent.rolling = cart.rolling;
      this.out.push(sent);
    }
    return this.out;
  }
}

/** The view out of the objective's entries as a player's game holds them. Null if none has arrived. */
const viewIn = (entries: Iterable<Plain>): { view: Omit<ObjectiveView, 'cart'> | null; cart: Plain | null } => {
  let view: Omit<ObjectiveView, 'cart'> | null = null;
  let cart: Plain | null = null;
  for (const entry of entries) {
    if (entry.id === VIEW_ID) view = (entry.view as Omit<ObjectiveView, 'cart'> | undefined) ?? null;
    else if (typeof entry.along === 'number') cart = entry;
  }
  return { view, cart };
};

/** What the cart entry says of where the cart is along its road, for standing it in a player's own run of the rules. Null while it is put away. */
export const cartOnRoad = (entries: Iterable<Plain>): { team: number; along: number } | null => {
  const { cart } = viewIn(entries);
  return cart && typeof cart.team === 'number' ? { team: cart.team, along: cart.along as number } : null;
};

/**
 * The objective as a player is shown it, put back together from its entries. `pose`, if given, is where to
 * show the cart instead of where its entry has it: where the player's own run of the rules stands it.
 */
export const readObjective = (entries: Iterable<Plain>, pose: Pose | null = null): ObjectiveView | null => {
  const { view, cart } = viewIn(entries);
  if (!view || typeof view.mode !== 'string') return null;
  let shown: CartView | null = null;
  if (cart) {
    const at = pose ?? { pos: cart.pos as Pose['pos'], yaw: cart.yaw as number, pitch: cart.pitch as number };
    shown = {
      pos: at.pos,
      yaw: at.yaw,
      pitch: at.pitch,
      team: cart.team as number,
      along: cart.along as number,
      length: cart.length as number,
      pushers: cart.pushers as number,
      blocked: cart.blocked as boolean,
      rolling: cart.rolling as CartView['rolling'],
    };
  }
  return { ...view, cart: shown };
};
