// The player's portrait beside their health, ringed by their oath's meter (oath.ts). The ring fills in the hero's
// own colour as they play well; near the top embers lift off it; at the top the oath catches fire and the portrait
// is wreathed in flame in the hero's two colours until it goes out. A fall puts the fire out in a puff of smoke.
//
// The flames are drawn on a small canvas behind the portrait, a few dozen painted licks of flame at a time, moved
// on from `update` like the rest of the display, so they keep step with the game and the play-test robot can
// photograph them.

import type { Body, HeroId } from '../../sim/data';
import { HERO_COLORS, facePicture } from '../hud/icons';
import { OATH, type OathState } from './oath';
import './medal.css';

/** The ring's length round, in the units of its picture. */
const RING = 2 * Math.PI * 45;
/** The canvas the flames are drawn on, in display pixels, and where the portrait's middle sits on it. */
const W = 200;
const H = 250;
const CX = W / 2;
const CY = H - 92;
/** The portrait's radius, in display pixels. */
const R = 41;
/** From this share of the meter up, embers lift off the ring: the oath is close to catching fire. */
const KINDLE = 0.72;
/** How strongly it smoulders while close to catching, against 1 when alight. */
const SMOULDER = 0.2;

/** One lick of flame, spark or puff of smoke on the canvas. */
interface Mote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  /** 0 a lick of the hero's pale colour, 1 of their deep colour, 2 a spark, 3 smoke. */
  kind: 0 | 1 | 2 | 3;
  sway: number;
}

const MOST = 280;

/** A soft lick of flame in one colour, standing upright, as a small picture to stamp. */
const lickPicture = (color: string): HTMLCanvasElement => {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 96;
  const g = c.getContext('2d')!;
  g.filter = 'blur(3px)';
  const shade = g.createRadialGradient(32, 70, 2, 32, 62, 46);
  shade.addColorStop(0, '#ffffff');
  shade.addColorStop(0.25, color);
  shade.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = shade;
  g.beginPath();
  g.moveTo(32, 6);
  g.bezierCurveTo(40, 30, 58, 44, 56, 66);
  g.bezierCurveTo(54, 84, 44, 90, 32, 90);
  g.bezierCurveTo(20, 90, 10, 84, 8, 66);
  g.bezierCurveTo(6, 44, 24, 30, 32, 6);
  g.fill();
  return c;
};

/** A round soft dot in one colour, for sparks and smoke. */
const dotPicture = (color: string, core = false): HTMLCanvasElement => {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const shade = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  if (core) shade.addColorStop(0, '#ffffff');
  shade.addColorStop(core ? 0.3 : 0, color);
  shade.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = shade;
  g.fillRect(0, 0, 32, 32);
  return c;
};

export class OathMedal {
  private readonly el: HTMLElement;
  private readonly plate: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private readonly fill: SVGCircleElement;
  private readonly face: HTMLImageElement;
  private readonly motes: Mote[] = [];
  private pictures: HTMLCanvasElement[] = [];
  private shownFill = -1;
  private lit = false;
  private kindled = false;
  /** Fractions of a mote owed to each kind of flame, carried from frame to frame. */
  private owed = [0, 0, 0, 0];
  /** How strongly it burns, 0 to 1: it flares up as it catches and dies down as it goes out. */
  private heat = 0;
  /** Seconds since it caught, for the flare. */
  private since = 9;
  private seed = 1;
  private drawn = false;

  constructor(hud: HTMLElement) {
    this.plate = hud.querySelector<HTMLElement>('.plate')!;
    this.plate.classList.add('sworn');
    this.plate.insertAdjacentHTML('afterbegin', `
      <div class="oath">
        <canvas class="oath-fire"></canvas>
        <div class="oath-disc">
          <img class="oath-face" alt="" draggable="false">
          <svg class="oath-ring" viewBox="0 0 100 100">
            <circle class="oath-track" cx="50" cy="50" r="45"/>
            <circle class="oath-fill" cx="50" cy="50" r="45" stroke-dasharray="${RING.toFixed(2)}" stroke-dashoffset="${RING.toFixed(2)}"/>
          </svg>
        </div>
        <span class="oath-word">Ablaze</span>
      </div>`);
    this.el = this.plate.querySelector<HTMLElement>('.oath')!;
    this.canvas = this.el.querySelector<HTMLCanvasElement>('.oath-fire')!;
    this.g = this.canvas.getContext('2d')!;
    this.fill = this.el.querySelector<SVGCircleElement>('.oath-fill')!;
    this.face = this.el.querySelector<HTMLImageElement>('.oath-face')!;
    this.resize();
  }

  /** The hero being played: their face, and flames in their colours. */
  setHero(hero: HeroId, body: Body): void {
    const file = facePicture(hero, body);
    if (this.face.getAttribute('src') !== file) this.face.src = file;
    const [deep, light] = HERO_COLORS[hero];
    this.pictures = [lickPicture(light), lickPicture(deep), dotPicture(light, true), dotPicture('rgba(70,62,58,0.55)'), dotPicture(deep)];
    this.motes.length = 0;
  }

  /** Whether the meter is kept at all: not in the practice yard, where only the portrait is shown. */
  setCounting(on: boolean): void {
    this.el.classList.toggle('still', !on);
    if (!on) this.show({ meter: 0, lit: false } as OathState, 0);
  }

  /** The oath has caught fire: it flares up, and sparks fly. */
  ignite(): void {
    this.since = 0;
    for (let i = 0; i < 46; i++) {
      const a = this.random() * Math.PI * 2;
      const speed = 90 + this.random() * 170;
      this.add({ x: CX + Math.cos(a) * R, y: CY + Math.sin(a) * R, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed - 60, age: 0, life: 0.5 + this.random() * 0.5, size: 3 + this.random() * 4, kind: 2, sway: 0 });
    }
  }

  /** The oath's fire is put out by a fall: a puff of smoke where it burned. */
  douse(): void {
    this.heat = Math.min(this.heat, 0.3);
    for (let i = 0; i < 14; i++) {
      const a = -Math.PI * (0.1 + this.random() * 0.8);
      this.add({ x: CX + Math.cos(a) * R * 0.8, y: CY + Math.sin(a) * R * 0.8, vx: (this.random() - 0.5) * 30, vy: -30 - this.random() * 40, age: 0, life: 1.1 + this.random() * 0.7, size: 26 + this.random() * 20, kind: 3, sway: 0 });
    }
  }

  /** Forgets every flame: a new match. */
  clear(): void {
    this.motes.length = 0;
    this.heat = 0;
    this.lit = this.kindled = false;
    this.el.classList.remove('lit', 'kindled');
    this.paint();
  }

  /** Moves the flames on by `dt` seconds and shows the oath as it is. */
  update(dt: number, oath: Readonly<OathState>): void {
    this.show(oath, dt);
    if (dt <= 0) return;
    this.since += dt;
    // Close to catching, it smoulders: a few small flames along the top of the ring.
    const goal = this.lit ? 1 : this.kindled ? SMOULDER : 0;
    this.heat += (goal - this.heat) * Math.min(1, dt * (goal > this.heat ? 5 : 2.5));
    if (this.heat < 0.01) this.heat = 0;
    // A flare as it catches, settling to a steady burn.
    const flare = 1 + Math.max(0, 1 - this.since / 0.8) * 0.8;
    const heat = this.heat * flare;
    // How many of each kind to let go this frame: the body of the fire, its pale licks, and sparks.
    this.emit(0, 48 * heat, dt);
    this.emit(1, 62 * heat, dt);
    this.emit(2, (this.lit ? 12 : this.kindled ? 10 : 0) * Math.max(heat, this.kindled ? 1 : 0), dt);
    for (const m of this.motes) {
      m.age += dt;
      const sway = Math.sin(m.age * 7 + m.sway) * (m.kind === 2 ? 14 : 22);
      m.x += (m.vx + sway) * dt;
      m.y += m.vy * dt;
      if (m.kind === 2) m.vy -= 40 * dt;
      m.vx *= Math.max(0, 1 - dt * 2.2);
    }
    for (let i = this.motes.length - 1; i >= 0; i--) if (this.motes[i]!.age >= this.motes[i]!.life) this.motes.splice(i, 1);
    this.paint();
  }

  private show(oath: Readonly<OathState>, dt: number): void {
    const share = Math.max(0, Math.min(1, oath.meter / OATH.full));
    const fill = Math.round(share * 200) / 200;
    if (fill !== this.shownFill) {
      this.shownFill = fill;
      this.fill.setAttribute('stroke-dashoffset', (RING * (1 - fill)).toFixed(2));
    }
    if (oath.lit !== this.lit) {
      this.lit = oath.lit;
      this.el.classList.toggle('lit', oath.lit);
    }
    const kindled = !oath.lit && share >= KINDLE;
    if (kindled !== this.kindled) {
      this.kindled = kindled;
      this.el.classList.toggle('kindled', kindled);
    }
    void dt;
  }

  /** Lets go `rate` motes a second of one kind. */
  private emit(kind: 0 | 1 | 2, rate: number, dt: number): void {
    this.owed[kind]! += rate * dt;
    while (this.owed[kind]! >= 1) {
      this.owed[kind]! -= 1;
      if (kind === 2) {
        // Sparks lift off the top of the ring and climb high.
        const a = -Math.PI * (0.15 + this.random() * 0.7);
        this.add({ x: CX + Math.cos(a) * R, y: CY + Math.sin(a) * R, vx: (this.random() - 0.5) * 40, vy: -70 - this.random() * 70, age: 0, life: 0.9 + this.random() * 0.8, size: 4 + this.random() * 4, kind: 2, sway: this.random() * 6 });
        continue;
      }
      // Licks of flame rise from round the ring, most from its sides and top, the deep ones larger and behind.
      const a = -Math.PI / 2 + (this.random() - 0.5) * Math.PI * (kind === 1 ? 1.75 : 1.45) * (this.lit ? 1 : 0.6);
      // Small flames while it smoulders, growing to full height as it burns.
      const grow = 0.45 + 0.55 * Math.min(1, this.heat);
      const ring = R * (kind === 1 ? 0.78 + this.random() * 0.3 : 0.9 + this.random() * 0.16);
      const side = Math.abs(Math.cos(a));
      this.add({
        x: CX + Math.cos(a) * ring,
        y: CY + Math.sin(a) * ring,
        vx: Math.cos(a) * (14 + this.random() * 16),
        vy: -(85 + this.random() * 85) * (1 - side * 0.35) * grow,
        age: 0,
        life: (kind === 1 ? 0.6 : 0.45) + this.random() * 0.32,
        size: ((kind === 1 ? 40 : 26) + this.random() * (kind === 1 ? 30 : 20)) * grow,
        kind,
        sway: this.random() * 6,
      });
    }
  }

  private add(m: Mote): void {
    if (this.motes.length >= MOST) this.motes.shift();
    this.motes.push(m);
  }

  private paint(): void {
    const { g, canvas } = this;
    if (this.motes.length === 0) {
      if (this.drawn) {
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, canvas.width, canvas.height);
        this.drawn = false;
      }
      return;
    }
    if (canvas.width !== Math.round(W * this.ratio())) this.resize();
    const k = canvas.width / W;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.setTransform(k, 0, 0, k, 0, 0);
    this.drawn = true;
    // A glow of the hero's deep colour round the portrait, as strong as the fire.
    const glow = this.pictures[4];
    if (glow && this.heat > 0.02) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = Math.min(1, this.heat) * (0.55 + 0.1 * Math.sin(this.since * 9));
      const s = R * 3.4;
      g.drawImage(glow, CX - s / 2, CY - s * 0.58, s, s);
    }
    // Smoke is laid over plainly; flame and sparks add their light.
    for (const pass of [3, 1, 0, 2] as const) {
      g.globalCompositeOperation = pass === 3 ? 'source-over' : 'lighter';
      const picture = this.pictures[pass];
      if (!picture) continue;
      for (const m of this.motes) {
        if (m.kind !== pass) continue;
        const t = m.age / m.life;
        let size = m.size, alpha: number;
        if (pass === 3) {
          size *= 1 + t * 1.4;
          alpha = Math.sin(Math.PI * t) * 0.9;
        } else if (pass === 2) {
          alpha = Math.min(1, (1 - t) * 1.6);
        } else {
          // A lick swells as it leaves the ring, then thins and shrinks to its tip as it fades.
          size *= t < 0.2 ? 0.6 + t * 2 : 1 - (t - 0.2) * 0.75;
          alpha = Math.min(1, t * 8) * (1 - t) * (pass === 1 ? 0.85 : 0.95);
        }
        if (alpha <= 0.01) continue;
        g.globalAlpha = alpha;
        if (pass <= 1) g.drawImage(picture, m.x - size * 0.33, m.y - size * 0.75, size * 0.66, size);
        else g.drawImage(picture, m.x - size / 2, m.y - size / 2, size, size);
      }
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  private ratio(): number {
    return Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  }

  private resize(): void {
    const k = this.ratio();
    this.canvas.width = Math.round(W * k);
    this.canvas.height = Math.round(H * k);
  }

  /** A small repeatable random number maker, so two runs of the same frames draw the same flames. */
  private random(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }
}

/** Where the flames' canvas sits about the portrait, for the stylesheet: see medal.css. */
export const MEDAL_CANVAS = { W, H, CX, CY, R } as const;
