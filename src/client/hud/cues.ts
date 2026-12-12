// What the display works out before it draws: how far in from the sides of a wide screen it sits, which way
// a hit came from as the player turns, how hard the low-health warning beats, whether a button pressed was
// one that could not be used, and which painting stands for the blow that felled a hero. Kept apart from
// the drawing so it can be tested.

import { ABILITY_SLOTS, HERO_IDS, formText, formsOf } from '../../sim/data';
import { standsAt } from '../../sim/modes/heroes';
import type { Unit } from '../../sim/types';

/** How wide the display spreads on a screen wider than 16:9: kept to the middle 16:9, the middle 21:9, or the whole width. */
export type HudWidth = '16:9' | '21:9' | 'full';
export const HUD_WIDTHS: readonly HudWidth[] = ['16:9', '21:9', 'full'];
// Screens sold as 21:9 are a little wider than that (3440 by 1440 is 2.39 to 1), so that width is 2.4 to 1.
const ASPECT: Record<HudWidth, number> = { '16:9': 16 / 9, '21:9': 2.4, full: Infinity };

/**
 * How far in from each side of the screen the display's corners sit, in pixels: nothing on a screen no wider
 * than the width chosen, and half the extra on each side of a wider one. On a 32:9 screen kept to 16:9 that
 * is a quarter of the screen each side, so health and the buttons sit where the eye already is.
 */
export const hudInset = (width: number, height: number, fit: HudWidth): number => {
  const aspect = ASPECT[fit];
  if (!Number.isFinite(aspect) || height <= 0) return 0;
  return Math.max(0, Math.floor((width - height * aspect) / 2));
};

/** How big the display in a match is drawn, chosen in the settings. */
export type HudSize = 'small' | 'medium' | 'large' | 'larger';
export const HUD_SIZES: readonly HudSize[] = ['small', 'medium', 'large', 'larger'];
const HUD_SIZE_SCALE: Record<HudSize, number> = { small: 0.85, medium: 1, large: 1.15, larger: 1.3 };
/**
 * Across, at its drawn size: health, the ultimate and the buttons along the bottom, the score beside the list of
 * defeats along the top. The ultimate's dial stands in the middle, so the width is twice what lies to the wider side
 * of the middle: the health plate 36 in from the edge, 104 for the portrait on its left and 400 of health (hud.css,
 * oath/medal.css), 16 clear, and half the dial's 104. The buttons on the other side take less. It was 1120 from before
 * the portrait stood there, and in a window narrow for its height the dial stood over the end of the health bar.
 */
export const HUD_WIDE = 1216;
/**
 * Down from the crosshair, the words in the middle of the screen (the defeat, its run, two lines of subtitles
 * and the ultimate's call) at their drawn size, then the ultimate itself with its room under it at the
 * display's. As the screen gets shorter, these meet first.
 */
export const HUD_MIDDLE = { words: 304, ultimate: 156 };
/** A third line of subtitles at its drawn size. */
const THIRD_LINE = 38;
/** Never drawn smaller than this, however small the screen. */
export const HUD_SMALLEST = 0.75;

export interface HudScale {
  /** How many times its drawn size the display is shown at: health, the buttons, the score, the list of defeats. */
  size: number;
  /** And the words in the middle of the screen, kept clear of where the player aims whatever size is chosen. */
  words: number;
  /** How many lines of subtitles fit above the ultimate. */
  lines: 2 | 3;
}

/**
 * How big the display in a match is shown. It is drawn for a screen 1080 pixels high and grows with a taller
 * one, so it takes the same share of a large monitor; on a short one it shrinks until the words in the middle
 * fit. The size chosen scales the rest as far as the screen has room: across, within the display's width, and
 * up from the bottom, below the words in the middle.
 */
export const hudScale = (width: number, height: number, size: HudSize, fit: HudWidth): HudScale => {
  if (width <= 0 || height <= 0) return { size: 1, words: 1, lines: 3 };
  const half = height / 2;
  const grown = Math.min(2, Math.max(1, height / 1080));
  const words = Math.max(HUD_SMALLEST, Math.min(grown, half / (HUD_MIDDLE.words + HUD_MIDDLE.ultimate)));
  const frame = width - 2 * hudInset(width, height, fit);
  const room = Math.min(frame / HUD_WIDE, (half - HUD_MIDDLE.words * words) / HUD_MIDDLE.ultimate);
  const scale = Math.max(HUD_SMALLEST, Math.min((HUD_SIZE_SCALE[size] ?? 1) * grown, room));
  const spare = half - HUD_MIDDLE.words * words - HUD_MIDDLE.ultimate * scale;
  const round = (x: number): number => Math.round(x * 100) / 100;
  return { size: round(scale), words: round(words), lines: spare >= THIRD_LINE * words ? 3 : 2 };
};

/**
 * Where something at (x, z) lies from a player at (fromX, fromZ) facing `yaw`, as a turn from straight ahead:
 * 0 ahead, a quarter turn to the right is half pi, behind is pi either way. The game's yaw turns to the left
 * as it grows, and a hero facing yaw 0 looks along -z.
 */
export const bearingTo = (x: number, z: number, fromX: number, fromZ: number, yaw: number): number => {
  const dx = x - fromX, dz = z - fromZ;
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  return Math.atan2(dx * cos - dz * sin, -dx * sin - dz * cos);
};

/** Below this share of full health the edges of the screen beat red, faster the lower it goes. */
export const LOW_HEALTH = 0.35;

/**
 * How strongly the low-health warning shows at a share of health and a time in seconds: 0 when health is
 * not low, else a beat that rises fast and falls slowly, between a floor that never goes away and a peak.
 * At the edge of low it beats about once a second, near the end nearly twice as fast.
 */
export const lowHealthGlow = (fraction: number, time: number): number => lowHealthAt(fraction, (time * lowHealthRate(fraction)) % 1);

/** Beats a second of the low-health warning at a share of health: 0 when health is not low, else from 1 up to nearly 2. */
export const lowHealthRate = (fraction: number): number => (!(fraction > 0) || fraction >= LOW_HEALTH ? 0 : 1 + (1 - fraction / LOW_HEALTH) * 0.9);

/** When in a beat the heart's two knocks are heard, as shares of the beat: the first as the red comes to its height, the second while it falls. */
export const FIRST_BEAT = 0.1;
export const SECOND_BEAT = 0.35;

/** How strongly the low-health warning shows `phase` of the way (0 to 1) through one beat, at a share of health. */
export const lowHealthAt = (fraction: number, phase: number): number => {
  if (!(fraction > 0) || fraction >= LOW_HEALTH) return 0;
  const depth = 1 - fraction / LOW_HEALTH;
  // A heartbeat: a quick rise, then a long fall, with a smaller second beat behind the first.
  const beat = phase < 0.12 ? phase / 0.12 : Math.max(0, 1 - (phase - 0.12) / 0.5);
  const echo = phase > 0.2 && phase < 0.5 ? 0.35 * Math.sin(((phase - 0.2) / 0.3) * Math.PI) : 0;
  const floor = 0.22 + depth * 0.28;
  const peak = 0.55 + depth * 0.45;
  return floor + (peak - floor) * Math.min(1, Math.max(beat, echo));
};

/** The buttons whose wait the display shows, and the ultimate. */
export type DenySlot = 'alt' | 'q' | 'f' | 'ult';

/** What the display knows of the player's hero when a button goes down. */
export interface Readiness {
  alive: boolean;
  /** Seconds left of each wait. */
  cooldown: { alt: number; q: number; f: number };
  /** How many uses a button holds, and how many are in hand. */
  chargesMax: { alt: number; q: number; f: number };
  charges: { alt: number; q: number; f: number };
  /** 0 to 100. */
  ult: number;
  /** The hero's form or pose, '' normally. */
  stance: string;
  /** True while a form runs on a clock: a second step owed, a brace holding. */
  timed: boolean;
  targeting: boolean;
}

/** A press just before the wait ends still counts (the rules hold it for this long), so it is never told off. */
const GRACE = 0.2;
/** How long after a press the rules have to answer it before the press is told off as wasted, in seconds. */
const ANSWER = 0.09;

/**
 * Tells when the player pressed a button that could not be used: its wait still running, or the ultimate not
 * yet full. A press is only told off if the rules did nothing with it within a moment, so a button that does
 * something else while waiting (a second step, a stance let go) never shakes.
 */
export class Denials {
  private readonly owed = new Map<DenySlot, number>();
  private clock = 0;

  /** A button went down. `answer` is how long the rules have to answer it, in seconds. */
  press(slot: DenySlot, r: Readonly<Readiness>, answer = ANSWER): void {
    if (!r.alive || r.targeting) return;
    if (slot === 'ult') {
      // In a borrowed shape or a pose the ultimate's key may mean something else.
      if (r.ult >= 100 || r.stance !== '') return;
    } else {
      const inHand = r.chargesMax[slot] > 1 && r.charges[slot] > 0;
      if (inHand || r.cooldown[slot] <= GRACE) return;
      if (slot !== 'alt' && r.timed) return;
    }
    this.owed.set(slot, this.clock + answer);
  }

  /** The rules answered a press on this button: something was used. */
  answered(slot: DenySlot): void {
    this.owed.delete(slot);
  }

  /** Moves time on. @returns the buttons whose presses went unanswered, to be shown as not ready. */
  update(dt: number): DenySlot[] {
    this.clock += dt;
    const out: DenySlot[] = [];
    for (const [slot, due] of this.owed) {
      if (this.clock < due) continue;
      this.owed.delete(slot);
      out.push(slot);
    }
    return out;
  }

  clear(): void {
    this.owed.clear();
  }
}

/** Every name a hero's button can carry. */
const FORMS: ReadonlySet<string> = new Set(HERO_IDS.flatMap((hero) => ABILITY_SLOTS.flatMap((slot) => [...formsOf(hero, slot)])));

/**
 * Harm that the rules name apart from the ability that dealt it: a wound left bleeding, a splash, a spark,
 * a summoned thrall. Each is shown with the painting of the ability it came from.
 */
export const HARM_FROM: Readonly<Record<string, string>> = {
  bleed: 'barbedKnives',
  venom: 'venomFan',
  hemlock: 'hemlockFlask',
  cinderBurst: 'cinderBolt',
  sparkBurst: 'sparkFan',
  noonstarBurst: 'noonstar',
  skyforkArc: 'skyfork',
  thrall: 'raiseThralls',
  tideThrall: 'bonetide',
};

/** The ability whose painting stands for a blow, or null if it has none (a fall, say). */
export const paintingFor = (ability: string): string | null => {
  const name = HARM_FROM[ability] ?? ability;
  return FORMS.has(name) ? name : null;
};

/**
 * How many of the player's team and of the enemy stand at the thing fought over, as the rules count them (living
 * heroes on its level, within its reach). A foe the player cannot see is left out, so the marks never give one away.
 */
export const countAt = (
  units: Iterable<Unit>,
  pos: { x: number; y: number; z: number },
  radius: number,
  mine: number,
  hidden: (u: Unit) => boolean,
  into: [number, number] = [0, 0],
): [number, number] => {
  into[0] = into[1] = 0;
  for (const u of units) {
    if (!standsAt(u, pos, radius)) continue;
    if (u.team === mine) into[0]++;
    else if (!hidden(u)) into[1]++;
  }
  return into;
};

/** A name and health bar over a head, as placed on the screen: where its anchor is, and how far it reaches each way. */
export interface TagBox {
  x: number;
  y: number;
  /** Half its width, and how far it reaches above and below its anchor, in pixels. */
  half: number;
  up: number;
  down: number;
}

/**
 * Lifts tags clear of each other where heads crowd together. Tags are taken in the order given (the one being
 * looked at, then nearest first), and each later one is lifted just above any earlier one it would overlap.
 * @returns how far to lift each tag, in pixels; -1 where it would have to go higher than `most`, so it should
 * drop its name and stay where it is.
 */
export const declutter = (tags: readonly TagBox[], most: number, gap = 2): number[] => {
  const placed: Array<{ x: number; half: number; top: number; bottom: number }> = [];
  return tags.map((t) => {
    let lift = 0;
    for (let tries = 0; tries < 8; tries++) {
      const top = t.y - lift - t.up, bottom = t.y - lift + t.down;
      const hit = placed.find((p) => Math.abs(p.x - t.x) < p.half + t.half && bottom > p.top && top < p.bottom);
      if (!hit) break;
      lift = t.y + t.down - hit.top + gap;
    }
    if (lift > most) return -1;
    placed.push({ x: t.x, half: t.half, top: t.y - lift - t.up, bottom: t.y - lift + t.down });
    return lift;
  });
};

/** How near the middle of the screen the objective's mark gives way to the aim, as a share of the screen's shorter side. */
export const WAY_AIM = 0.09;
/** The objective's mark as drawn around its point, in pixels: the diamond above it, the distance written under it (hud.css .waymark). */
export const WAY_BOX = { half: 26, up: 12, down: 32 };

/**
 * Whether the objective's mark, on the screen at `at`, should step back and be drawn faint, because it would
 * cover the fight: it sits by the crosshair, or over a hero's name and health. `tags` are where the tags were put,
 * already lifted clear of one another.
 */
export const wayGives = (at: { x: number; y: number }, width: number, height: number, tags: readonly TagBox[]): boolean => {
  if (Math.hypot(at.x - width / 2, at.y - height / 2) < Math.min(width, height) * WAY_AIM) return true;
  return tags.some(
    (t) => Math.abs(t.x - at.x) < t.half + WAY_BOX.half && at.y + WAY_BOX.down > t.y - t.up && at.y - WAY_BOX.up < t.y + t.down,
  );
};

/** One blow the player took, for the account of what brought them down. `by` is whoever dealt it. */
export interface Blow {
  by: number;
  ability: string;
  amount: number;
  /** When, in seconds. */
  at: number;
}

/** What one foe did to the player in the moments before they fell: the harm all told, and the ability that did most of it. */
export interface Recap {
  by: number;
  total: number;
  ability: string;
}

/** Who hurt the player most in the last `window` seconds before `now`, most first, at most `most` of them. */
export const recapOf = (blows: readonly Blow[], now: number, window = 10, most = 3): Recap[] => {
  const by = new Map<number, { total: number; abilities: Map<string, number> }>();
  for (const b of blows) {
    if (b.at < now - window || b.at > now || b.amount <= 0) continue;
    let r = by.get(b.by);
    if (!r) by.set(b.by, (r = { total: 0, abilities: new Map() }));
    r.total += b.amount;
    r.abilities.set(b.ability, (r.abilities.get(b.ability) ?? 0) + b.amount);
  }
  return [...by.entries()]
    .map(([who, r]) => ({ by: who, total: r.total, ability: [...r.abilities.entries()].reduce((a, b) => (b[1] > a[1] ? b : a))[0] }))
    .sort((a, b) => b.total - a.total)
    .slice(0, most);
};

/** The name a painted ability goes by, such as "Returning Axe", or '' if no hero carries it. */
export const formName = (form: string): string => {
  for (const hero of HERO_IDS) {
    for (const slot of ABILITY_SLOTS) if (formsOf(hero, slot).includes(form)) return formText(hero, form).name;
  }
  return '';
};

/**
 * Advances a dt-driven trailing damage-drain bar toward `current` (0..1).
 * Healing / shield gain snaps upward immediately so recovery never lags; drops hold briefly then drain smoothly.
 */
export const drainStep = (current: number, drain: number, hold: number, dt: number): { drain: number; hold: number } => {
  const c = Math.max(0, Math.min(1, current));
  if (c >= drain) return { drain: c, hold: 0 };
  const step = Math.max(0, dt);
  if (hold > 0) return { drain, hold: Math.max(0, hold - step) };
  const next = c + (drain - c) * Math.exp(-step * 5.2);
  return { drain: next - c < 0.002 ? c : next, hold: 0 };
};

/** Screen-space direction angle (radians, 0 = right, +pi/2 = down) from screen center to an off-screen edge mark. */
export const edgeAngle = (x: number, y: number, width: number, height: number): number =>
  Math.atan2(y - height / 2, x - width / 2);

/** Optional network quality metrics passed into `Hud.setFps` for the M5 telemetry pill. */
export interface TelemetryNet {
  lossPct?: number;
  jitterMs?: number;
}

export type TelemetryLevel = 'ok' | 'warn' | 'bad';

export interface TelemetryView {
  show: boolean;
  level: TelemetryLevel;
  text: string;
  fpsText: string;
  pingText: string;
  pktText: string;
}

/**
 * Computes compact AAA `FPS · MS · PKT` telemetry pill content and warning severity.
 * Stays visible when `showFps` is enabled (`fps !== null`) OR network warning thresholds trigger.
 */
export const telemetryState = (fps: number | null, pingMs: number | null = null, net?: TelemetryNet | null): TelemetryView => {
  const ping = pingMs !== null && Number.isFinite(pingMs) && pingMs > 0 ? pingMs : 0;
  const loss = net?.lossPct !== undefined && Number.isFinite(net.lossPct) && net.lossPct > 0 ? net.lossPct : 0;
  const jitter = net?.jitterMs !== undefined && Number.isFinite(net.jitterMs) && net.jitterMs > 0 ? net.jitterMs : 0;

  let level: TelemetryLevel = 'ok';
  if (ping >= 180 || loss >= 5 || jitter >= 50) level = 'bad';
  else if (ping >= 100 || loss >= 2 || jitter >= 25) level = 'warn';

  const validFps = fps !== null && Number.isFinite(fps) && fps >= 0 ? fps : null;
  const show = validFps !== null || level !== 'ok';
  if (!show) return { show: false, level, text: '', fpsText: '', pingText: '', pktText: '' };

  const fpsText = validFps !== null ? `${Math.round(validFps)} FPS` : '';
  const pingText = ping > 0 ? `${Math.round(ping)} MS` : '';
  const hasNet = net != null && (net.lossPct !== undefined || net.jitterMs !== undefined);
  const pktText = hasNet
    ? `${loss >= 0.1 ? `${loss.toFixed(loss >= 10 ? 0 : 1)}%` : '0%'} PKT${jitter >= 25 ? ` · ${Math.round(jitter)}J` : ''}`
    : '';

  const parts = [fpsText, pingText, pktText].filter(Boolean);
  return { show: true, level, text: parts.join(' · '), fpsText, pingText, pktText };
};
