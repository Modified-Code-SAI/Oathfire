// Two clocks keep an online game feeling smooth.
//
// The view clock decides which moment of the server's past other players are
// drawn at. Messages never arrive perfectly evenly, so it stays a little behind
// the newest one: just far enough that there is always a "next" position to
// glide towards. When the word from the server stops for a moment anyway (a
// message lost on the way holds up all behind it, or Wi-Fi pauses), it eases
// off rather than run on past it.
//
// The pacer nudges how fast this player's own game runs, by a few percent, so
// that each input reaches the server just before the tick it is meant for. Too
// late and the server has to guess; too early and the player's actions take
// effect later than they need to.

import { TICK_RATE } from '../../sim/data';
import { TICK_MS } from '../../sim/net/protocol';

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

const TICKS_PER_MS = TICK_RATE / 1000;

/**
 * Within this many ticks of the newest message, the view eases off: at the newest it moves at `EASE_LEAST` of its
 * pace, and on past it (where others can only be guessed at) no faster. Running on at full pace, it ran out of
 * word on every hiccup, guessed for a few ticks and then stood everyone still, and when the held-up messages
 * came all at once, everyone jumped to where they really were: on a link that loses one message in fifty, every
 * other hero jumped half a metre or more four or five times a minute. Eased, they slow for a moment instead, and
 * pick up again as the messages come; the view runs a little more behind for a moment, then catches back up.
 */
const EASE_WITHIN = 1;
const EASE_LEAST = 0.5;
/** The most the view speeds up or slows down by to hold its place behind the newest message. */
const NUDGE_MOST = 0.1;
/** Further than this from its place, in ticks, and the view jumps there rather than glide. */
const JUMP_PAST = 12;

export class ViewClock {
  /** The server tick, with a fraction, that other players are drawn at. -1 before the first message. */
  tick = -1;
  /** The newest tick a message has arrived for, -1 before the first. */
  newest = -1;
  /** How far behind the newest message the view sits, in ticks. */
  delay: number;
  private offset = 0;
  private wobble = 0.5;
  private samples = 0;
  private readonly floor: number;

  /** `snapshotEvery` is how many ticks pass between messages. */
  constructor(snapshotEvery: number) {
    this.floor = snapshotEvery + 0.6;
    this.delay = this.floor + 1;
  }

  /** Notes that the message for `tick` arrived at `atMs`. */
  arrived(tick: number, atMs: number): void {
    const sample = tick - atMs * TICKS_PER_MS;
    if (this.samples === 0) this.offset = sample;
    else {
      const gain = this.samples < 30 ? 0.15 : 0.02;
      const miss = sample - this.offset;
      this.offset += miss * gain;
      this.wobble += (Math.abs(miss) - this.wobble) * 0.05;
    }
    this.samples++;
    if (tick > this.newest) this.newest = tick;
  }

  /**
   * Moves the view forward by `ticks` of real time, ending at clock time
   * `atMs`. It speeds up or slows down by a few percent to hold its place
   * behind the newest message, slows by up to half when it is about to run
   * out of messages, and jumps only if it is badly out.
   */
  advance(ticks: number, atMs: number): void {
    if (this.samples === 0) return;
    const wanted = clamp(this.floor + this.wobble * 2.5, this.floor, 14);
    this.delay += (wanted - this.delay) * 0.02;
    const target = atMs * TICKS_PER_MS + this.offset - this.delay;
    if (this.tick < 0 || Math.abs(target - this.tick) > JUMP_PAST) {
      this.tick = Math.max(0, target);
      return;
    }
    const miss = target - (this.tick + ticks);
    let pace = 1 + clamp(miss * 0.06, -NUDGE_MOST, NUDGE_MOST);
    // Running out of word from the server: ease off, rather than run on past it and have to jump when it comes.
    const room = this.newest - this.tick;
    if (room < EASE_WITHIN) pace = Math.min(pace, EASE_LEAST + (1 - EASE_LEAST) * clamp(room / EASE_WITHIN, 0, 1));
    this.tick += ticks * pace;
  }
}

/** Inputs should reach the server at least this long before they are needed. */
export const SAFE_MARGIN_MS = 5;
const WINDOW = 240;

export class Pacer {
  /** Multiplier on how fast this player's game ticks. Stays within a few percent of 1. */
  speed = 1;
  /** The smallest wait any recent input had at the server, in milliseconds. Negative means one was late. */
  margin = 0;
  /**
   * How much earlier than strictly needed inputs may arrive without being
   * reined in, in milliseconds. Set it to the time between drawn frames: inputs
   * can only be made when a frame is drawn, so their timing cannot be held any
   * finer than that, and trying to only makes it swing back and forth.
   */
  slackMs = 0;
  private readonly ages = new Float32Array(WINDOW);
  private count = 0;
  private at = 0;
  private missedLately = 0;

  /** Takes the server's report of how long an input waited before its tick came round. */
  report(ageMs: number): void {
    this.add(ageMs);
  }

  /** Notes that an input reached the server after its tick had been played. */
  missed(): void {
    this.missedLately = TICK_RATE;
    this.add(-TICK_MS);
  }

  /**
   * Call once per tick of the player's game. Running fast or slow shifts when
   * every later input arrives, so the remembered waits are shifted to match;
   * that is what stops the pacer overshooting.
   */
  ticked(): void {
    if (this.missedLately > 0) this.missedLately--;
    if (this.speed !== 1) this.shift((this.speed - 1) * TICK_MS);
  }

  /** Notes that every input from now on will arrive `ms` earlier than before (later, if negative). */
  shift(ms: number): void {
    for (let i = 0; i < this.count; i++) this.ages[i] = this.ages[i]! + ms;
    this.retune();
  }

  /** Forgets everything, for a fresh start. */
  reset(): void {
    this.count = this.at = this.missedLately = 0;
    this.speed = 1;
    this.margin = 0;
  }

  private add(age: number): void {
    this.ages[this.at] = age;
    this.at = (this.at + 1) % WINDOW;
    if (this.count < WINDOW) this.count++;
    this.retune();
  }

  private retune(): void {
    let low = Infinity;
    for (let i = 0; i < this.count; i++) if (this.ages[i]! < low) low = this.ages[i]!;
    this.margin = this.count > 0 ? low : 0;
    const short = SAFE_MARGIN_MS - low;
    const over = low - (SAFE_MARGIN_MS + this.slackMs);
    if (this.count === 0 || (this.count < 20 && short <= 0)) {
      this.speed = 1; // Too early to judge that inputs are arriving sooner than needed.
      return;
    }
    if (short > 2) {
      // Cutting it too fine: run a touch faster so inputs set off sooner.
      this.speed = 1 + Math.min(this.missedLately > 0 ? 0.05 : 0.02, short * 0.0012);
    } else if (over > 2) {
      // Earlier than needed: run a touch slower. The further out, the firmer the nudge.
      this.speed = 1 - Math.min(over > 100 ? 0.1 : over > 25 ? 0.05 : 0.02, over * 0.0012);
    } else this.speed = 1;
  }
}
