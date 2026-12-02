// The big moments on screen: a burst at the crosshair when the player puts a foe down, the name of a run of
// defeats, and the name of the player's ultimate thrown across the screen when they let it go.
//
// Every movement here is driven from `update(dt)`, not by CSS animations, so that it keeps time with the game
// (and with the play-test robot, whose pictures take seconds each).

import './impact.css';

const INK = '#140e0a';

/** What a run of defeats is called, by how many there have been. */
export const streakName = (n: number): string => (n <= 1 ? '' : n === 2 ? 'Double defeat' : n === 3 ? 'Triple defeat' : n === 4 ? 'Fourfold defeat' : 'Rout');

/** The rays of the burst: eight of them, long and short in turn. */
const RAYS = Array.from({ length: 8 }, (_, i) => {
  const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
  const r0 = 15, r1 = i % 2 ? 27 : 35;
  const x0 = Math.cos(a) * r0, y0 = Math.sin(a) * r0, x1 = Math.cos(a) * r1, y1 = Math.sin(a) * r1;
  return `M${x0.toFixed(1)} ${y0.toFixed(1)}L${x1.toFixed(1)} ${y1.toFixed(1)}`;
}).join('');

const ease = (t: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

export class ImpactHud {
  private readonly burst: SVGSVGElement;
  private readonly ring: SVGCircleElement;
  private readonly mendmark: SVGSVGElement;
  private readonly streakEl: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly bannerName: HTMLElement;
  private readonly bannerFlare: HTMLElement;
  private burstAge = 9;
  private mendAge = 9;
  private mendSize = 1;
  private streakAge = 9;
  private bannerAge = 9;

  constructor(parent: HTMLElement) {
    const layer = document.createElement('div');
    layer.className = 'impact';
    layer.innerHTML = `
      <svg class="burst" viewBox="-50 -50 100 100" aria-hidden="true">
        <circle class="burst-ring" r="24"/>
        <path class="burst-ink" d="${RAYS}" stroke="${INK}"/>
        <path class="burst-rays" d="${RAYS}"/>
      </svg>
      <svg class="mendmark" viewBox="-20 -20 40 40" aria-hidden="true">
        <path d="M0 -9V9M-9 0H9" stroke="${INK}" stroke-width="7.5" stroke-linecap="round"/>
        <path d="M0 -9V9M-9 0H9" stroke="#7dff8f" stroke-width="3.4" stroke-linecap="round"/>
      </svg>
      <div class="streak outlined"></div>
      <div class="ult-banner"><span class="ult-flare"></span><b class="outlined"></b></div>`;
    parent.appendChild(layer);
    this.burst = layer.querySelector('.burst')!;
    this.ring = layer.querySelector('.burst-ring')!;
    this.mendmark = layer.querySelector('.mendmark')!;
    this.streakEl = layer.querySelector('.streak')!;
    this.banner = layer.querySelector('.ult-banner')!;
    this.bannerName = this.banner.querySelector('b')!;
    this.bannerFlare = this.banner.querySelector('.ult-flare')!;
    this.update(0);
  }

  /**
   * A line under the crosshair, shown as a run's name is: how many friends the player's ultimate reached, or that
   * their waits were wiped. A run's name shown this same moment stays, with this after it.
   */
  tally(text: string): void {
    const shown = this.streakAge < 0.05 ? this.streakEl.textContent : '';
    this.streakEl.textContent = shown ? `${shown} · ${text}` : text;
    this.streakAge = 0;
  }

  /** The player put a foe down. `streak` is how many in a row that makes. */
  defeat(streak: number): void {
    this.burstAge = 0;
    const name = streakName(streak);
    if (name) {
      this.streakEl.textContent = name;
      this.streakAge = 0;
    }
  }

  /** The player's own healing landed on someone else: a green plus at the crosshair, larger for a bigger heal. */
  mend(amount: number): void {
    // Quick heals in a row keep the mark up rather than popping it again and again.
    if (this.mendAge > 0.12) this.mendAge = 0;
    this.mendSize = 0.85 + Math.min(0.45, amount / 1200);
  }

  /** The player let their ultimate go: its name across the screen, in the hero's own colours. */
  ultimate(name: string, deep: string, light: string): void {
    this.bannerName.textContent = name;
    this.banner.style.setProperty('--deep', deep);
    this.banner.style.setProperty('--light', light);
    this.bannerAge = 0;
  }

  reset(): void {
    this.burstAge = this.streakAge = this.bannerAge = this.mendAge = 9;
    this.update(0);
  }

  update(dt: number): void {
    // The burst: rays thrown out from the crosshair and a ring that rides out past them, both gone in half a second.
    this.burstAge += dt;
    const b = this.burstAge / 0.5;
    if (b < 1) {
      const out = ease(b * 1.6);
      this.burst.style.opacity = `${b < 0.55 ? 1 : 1 - (b - 0.55) / 0.45}`;
      this.burst.style.transform = `scale(${(0.62 + out * 0.6).toFixed(3)}) rotate(${(b * 22).toFixed(1)}deg)`;
      this.ring.style.opacity = `${Math.max(0, 1 - b * 1.4)}`;
      this.ring.setAttribute('r', (16 + ease(b) * 26).toFixed(1));
    } else this.burst.style.opacity = '0';

    // The green plus pops in large, settles, and fades, like the mark for a hit.
    this.mendAge += dt;
    const m = this.mendAge / 0.32;
    if (m < 1) {
      const k = m < 0.3 ? 1.5 - (m / 0.3) * 0.5 : 1 - (m - 0.3) * 0.1;
      this.mendmark.style.opacity = `${m < 0.3 ? 1 : 1 - (m - 0.3) / 0.7}`;
      this.mendmark.style.transform = `scale(${(k * this.mendSize).toFixed(3)})`;
    } else this.mendmark.style.opacity = '0';

    // The name of a run of defeats pops in under the crosshair and fades.
    this.streakAge += dt;
    const s = this.streakAge;
    if (s < 1.7) {
      const pop = s < 0.12 ? 1.45 - (s / 0.12) * 0.45 : 1;
      this.streakEl.style.opacity = `${s < 0.05 ? s / 0.05 : s > 1.3 ? Math.max(0, 1 - (s - 1.3) / 0.4) : 1}`;
      this.streakEl.style.transform = `translateX(-50%) scale(${pop.toFixed(3)})`;
    } else this.streakEl.style.opacity = '0';

    // The ultimate's name slams in large, holds, and lifts away; a flare of light opens behind it. It sits high and
    // goes quickly, so it never hides the ultimate itself.
    this.bannerAge += dt;
    const u = this.bannerAge;
    if (u < 1.25) {
      const slam = u < 0.11 ? 1.7 - ease(u / 0.11) * 0.7 : 1 + Math.max(0, 0.04 - (u - 0.11) * 0.1);
      const fade = u < 0.06 ? u / 0.06 : u > 0.85 ? Math.max(0, 1 - (u - 0.85) / 0.4) : 1;
      const rise = u > 0.85 ? (u - 0.85) * 30 : 0;
      this.banner.style.opacity = `${fade}`;
      this.bannerName.style.transform = `translateY(${(-rise).toFixed(1)}px) scale(${slam.toFixed(3)})`;
      this.bannerFlare.style.transform = `scaleX(${ease(u / 0.35).toFixed(3)})`;
      this.bannerFlare.style.opacity = `${Math.min(1, u / 0.05) * Math.max(0, 1 - Math.max(0, u - 0.4) / 0.6)}`;
    } else this.banner.style.opacity = '0';
  }
}
