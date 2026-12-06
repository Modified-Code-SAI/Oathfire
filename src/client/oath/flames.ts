// A hero whose oath burns (oath.ts), as everyone sees them in the world: licks of flame in their own two colours
// rising off their shoulders, arms and head, trailing behind as they run, with embers climbing above. And the
// player's own, seen from their eyes: embers drifting up past the bottom of the view.
//
// Drawn with the effects' own flames and sparks (render/fx.ts `licks` and `glow`): nothing new to build or light,
// so a burning hero costs only a few dozen more of the dots already drawn each frame.

import * as THREE from 'three';
import type { HeroId } from '../../sim/data';
import { HERO_COLORS } from '../hud/icons';
import type { Effects, RGB } from '../render/fx';

/** A hero's flame colours: the pale heart of a lick, its body, the deep tip it gutters out in, and the embers. */
interface Tones {
  heart: RGB;
  body: RGB;
  tip: RGB;
  ember: RGB;
}

const rgb = (c: THREE.Color, k = 1): RGB => [c.r * k, c.g * k, c.b * k];

const TONES = new Map<HeroId, Tones>();
/** Each hero's flames, worked out once from their two colours. */
export const flameTones = (hero: HeroId): Tones => {
  let tones = TONES.get(hero);
  if (!tones) {
    const [deep, light] = HERO_COLORS[hero];
    const d = new THREE.Color(deep), l = new THREE.Color(light);
    // The flames are drawn over what is behind them, so their colours are kept bright and saturated by day.
    const body = d.clone().lerp(l, 0.25);
    const scale = 1 / Math.max(body.r, body.g, body.b, 1e-3);
    tones = { heart: rgb(l.clone().lerp(new THREE.Color(1, 1, 1), 0.15)), body: rgb(body, scale), tip: rgb(d, 0.62 / Math.max(d.r, d.g, d.b, 1e-3)), ember: rgb(l, 1.5) };
    TONES.set(hero, tones);
  }
  return tones;
};

/** A burning hero to draw this frame. */
export interface Burner {
  /** The hero's unit, which keeps their own count of flames owed. */
  id: number;
  hero: HeroId;
  /** Where their feet are, eased between ticks as their body is. */
  x: number;
  y: number;
  z: number;
  height: number;
  radius: number;
  /** How strongly they burn, 0 to 1: a fire catching or going out. */
  heat: number;
}

/** How many licks and embers a second a burning hero gives off. */
const LICKS = 58;
const EMBERS = 18;
/** Embers a second drifting up past the player's own eyes while theirs burns. */
const OWN_EMBERS = 16;
/** Beyond this, a burning hero is too small on the screen to be worth the flames. */
const FAR = 75;

export class OathFlames {
  /** Fractions of a mote owed to each burner, carried from frame to frame. */
  private readonly owed = new Map<string, number>();
  private readonly at = new THREE.Vector3();
  private readonly vel = new THREE.Vector3();

  constructor(private readonly fx: Effects) {}

  /** A hero's oath catches fire: flame bursts out of them all round. */
  ignite(b: Burner): void {
    const t = flameTones(b.hero), fx = this.fx;
    for (let i = 0; i < 26; i++) {
      const a = fx.rand(0, Math.PI * 2), up = fx.rand(0.3, 0.95);
      this.at.set(b.x + Math.cos(a) * b.radius * 0.8, b.y + b.height * up, b.z + Math.sin(a) * b.radius * 0.8);
      this.vel.set(Math.cos(a) * fx.rand(1.5, 3.2), fx.rand(1.2, 3), Math.sin(a) * fx.rand(1.5, 3.2));
      fx.licks.spawn({ pos: this.at, vel: this.vel, life: fx.rand(0.3, 0.55), size: [fx.rand(0.4, 0.7), 0.12], color: fx.rand(0, 1) < 0.4 ? t.heart : t.body, colorEnd: t.tip, gravity: -2, drag: 2.2, alpha: 0.95 });
    }
    for (let i = 0; i < 30; i++) {
      this.at.set(b.x, b.y + b.height * 0.65, b.z);
      fx.randomDir(this.vel).multiplyScalar(fx.rand(2, 6)).setY(fx.rand(1, 5));
      fx.glow.spawn({ pos: this.at, vel: this.vel, life: fx.rand(0.5, 1.1), size: [fx.rand(0.08, 0.15), 0.02], color: t.ember, colorEnd: t.tip, gravity: 2, drag: 1.8 });
    }
  }

  /** Lets the flames off each burning hero for `dt` seconds. `eye` is where the player looks from. */
  update(dt: number, burners: readonly Burner[], eye: THREE.Vector3): void {
    if (dt <= 0) return;
    const fx = this.fx;
    for (const b of burners) {
      const away = Math.hypot(b.x - eye.x, b.z - eye.z);
      if (away > FAR || b.heat <= 0.01) continue;
      const t = flameTones(b.hero);
      // Fewer, larger licks far off, where they are small on the screen anyway.
      const thin = away > 35 ? 0.6 : 1;
      const grow = away > 35 ? 1.25 : 1;
      let licks = this.take(`l${b.id}`, LICKS * b.heat * thin * dt);
      while (licks-- > 0) {
        const a = fx.rand(0, Math.PI * 2);
        const r = b.radius * fx.rand(0.55, 1.05);
        // Most rise from the shoulders and the head, some from the arms and the waist.
        const up = fx.rand(0, 1) < 0.7 ? fx.rand(0.68, 0.98) : fx.rand(0.4, 0.68);
        this.at.set(b.x + Math.cos(a) * r, b.y + b.height * up, b.z + Math.sin(a) * r);
        this.vel.set(Math.cos(a) * fx.rand(0.1, 0.45), fx.rand(1.3, 2.4), Math.sin(a) * fx.rand(0.1, 0.45));
        const size = fx.rand(0.32, 0.6) * grow * (0.6 + 0.4 * b.heat);
        fx.licks.spawn({ pos: this.at, vel: this.vel, life: fx.rand(0.32, 0.55), size: [size, size * 0.3], color: fx.rand(0, 1) < 0.35 ? t.heart : t.body, colorEnd: t.tip, gravity: -2.6, drag: 1.5, alpha: 0.95 });
      }
      let embers = this.take(`e${b.id}`, EMBERS * b.heat * thin * dt);
      while (embers-- > 0) {
        const a = fx.rand(0, Math.PI * 2);
        this.at.set(b.x + Math.cos(a) * b.radius * 0.7, b.y + b.height * fx.rand(0.55, 1.05), b.z + Math.sin(a) * b.radius * 0.7);
        this.vel.set(fx.rand(-0.5, 0.5), fx.rand(1.2, 2.6), fx.rand(-0.5, 0.5));
        fx.glow.spawn({ pos: this.at, vel: this.vel, life: fx.rand(0.7, 1.4), size: [fx.rand(0.05, 0.09) * grow, 0.01], color: t.ember, colorEnd: t.tip, drag: 0.8 });
      }
    }
  }

  /**
   * The player's own oath burns, seen from their eyes: embers drift up past the bottom of the view, and the
   * player walks through them. `yaw` is the way the eye faces.
   */
  own(dt: number, hero: HeroId, heat: number, eye: THREE.Vector3, yaw: number): void {
    if (dt <= 0 || heat <= 0.01) return;
    const fx = this.fx, t = flameTones(hero);
    const ax = -Math.sin(yaw), az = -Math.cos(yaw);
    let n = this.take('own', OWN_EMBERS * heat * dt);
    while (n-- > 0) {
      const ahead = fx.rand(0.75, 1.5), side = fx.rand(-0.75, 0.75);
      this.at.set(eye.x + ax * ahead - az * side, eye.y - fx.rand(0.55, 1), eye.z + az * ahead + ax * side);
      this.vel.set(fx.rand(-0.25, 0.25), fx.rand(0.9, 1.7), fx.rand(-0.25, 0.25));
      fx.glow.spawn({ pos: this.at, vel: this.vel, life: fx.rand(0.7, 1.1), size: [fx.rand(0.014, 0.024), 0.004], color: t.ember, colorEnd: t.tip, drag: 0.6 });
    }
  }

  /** Whole motes due for one stream this frame, keeping the fraction for the next. */
  private take(stream: string, due: number): number {
    const owed = (this.owed.get(stream) ?? 0) + due;
    const whole = Math.floor(owed);
    this.owed.set(stream, owed - whole);
    return whole;
  }
}
