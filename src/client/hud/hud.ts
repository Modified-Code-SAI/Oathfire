// The on-screen display: crosshair, hit confirms, health, the five abilities,
// damage numbers, target health bars and the start / pause menu.

import './hud.css';
import * as THREE from 'three';
import type { Quality, Settings } from '../settings';

const INK = '#140e0a';

/** Simple original glyphs, one per ability, drawn in a 48 x 48 box. */
const ICONS = {
  bolt: `<path d="M25 4c5 9 14 15 14 26a15 15 0 0 1-30 0c0-8 6-12 8-20 3 3 5 3 8-6z" fill="#ff7a2a" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/><path d="M24 23c3 4 6 6 6 10a6 6 0 0 1-12 0c0-4 4-6 6-10z" fill="#ffd98a"/>`,
  lance: `<path d="M5 43l6-12 20-20 6 6-20 20z" fill="#ff7a2a" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/><path d="M28 6l15-2-2 15z" fill="#ffd98a" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 20l4 2M26 37l2 4M6 30l3 1" stroke="#ffd98a" stroke-width="1.8" stroke-linecap="round"/>`,
  frost: `<g stroke="${INK}" stroke-width="1.8" stroke-linejoin="round" fill="#d4f4ff">${[0, 60, 120, 180, 240, 300]
    .map((a) => `<path d="M24 1l5 9h-10z" transform="rotate(${a} 24 24)"/>`)
    .join('')}</g><circle cx="24" cy="24" r="12" fill="none" stroke="${INK}" stroke-width="7"/><circle cx="24" cy="24" r="12" fill="none" stroke="#7fd8ff" stroke-width="4"/><circle cx="24" cy="24" r="3.5" fill="#d4f4ff" stroke="${INK}" stroke-width="2"/>`,
  step: `<path d="M5 9h9l12 15-12 15H5l12-15z" fill="#ffd98a" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/><path d="M22 9h9l12 15-12 15h-9l12-15z" fill="#ff7a2a" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>`,
  meteor: `<path d="M44 3L8 22l17 17z" fill="#ff7a2a" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/><path d="M38 9L17 23l8 8z" fill="#ffd98a"/><circle cx="16" cy="32" r="11" fill="#b8402a" stroke="${INK}" stroke-width="1.8"/><circle cx="13" cy="29" r="3" fill="#ff7a2a"/><circle cx="20" cy="36" r="2" fill="#7c2a1e"/>`,
} as const;

const svg = (body: string, cls = ''): string => `<svg class="${cls}" viewBox="0 0 48 48" aria-hidden="true">${body}</svg>`;

export interface HudFrame {
  hp: number;
  maxHp: number;
  /** Seconds left on each cooldown, and its full length. */
  cooldown: { alt: number; q: number; f: number };
  cooldownMax: { alt: number; q: number; f: number };
  charging: boolean;
  charge: number;
  targeting: boolean;
  /** 0 to 100. */
  ult: number;
}

/** One target's health bar, already placed in the world by the game. */
export interface TagFrame {
  id: number;
  pos: THREE.Vector3;
  fraction: number;
  show: boolean;
  tough: boolean;
  frozen: boolean;
}

interface Floater {
  el: HTMLDivElement;
  target: number;
  amount: number;
  age: number;
  life: number;
  pos: THREE.Vector3;
  drift: number;
  killed: boolean;
}

interface Tag {
  el: HTMLDivElement;
  fill: HTMLElement;
  ghost: HTMLElement;
  shown: boolean;
}

/** Names shown on screen. They come from the book of numbers, so a rename happens in one place. */
export interface HudLabels {
  hero: string;
  role: string;
  primary: string;
  alt: string;
  q: string;
  f: string;
  ult: string;
}

export interface HudCallbacks {
  onPlay(): void;
  onSettings(settings: Settings, changed: keyof Settings): void;
  onSoundTest(): void;
}

const ULT_CIRCUMFERENCE = 2 * Math.PI * 44;
const CHARGE_CIRCUMFERENCE = 2 * Math.PI * 21;

export class Hud {
  private readonly hud: HTMLDivElement;
  private readonly menu: HTMLDivElement;
  private readonly cross: HTMLElement;
  private readonly hitmark: HTMLElement;
  private readonly chargeArc: SVGCircleElement;
  private readonly hint: HTMLElement;
  private readonly toast: HTMLElement;
  private readonly callout: HTMLElement;
  private readonly hpBar: HTMLElement;
  private readonly hpFill: HTMLElement;
  private readonly hpGhost: HTMLElement;
  private readonly hpText: HTMLElement;
  private readonly tiles: Record<'alt' | 'q' | 'f', { el: HTMLElement; secs: HTMLElement; cooling: boolean }>;
  private readonly ult: HTMLElement;
  private readonly ultGauge: SVGCircleElement;
  private readonly ultPct: HTMLElement;
  private readonly fpsEl: HTMLElement;
  private readonly noticeEl: HTMLElement;
  private noticeTimer = 0;
  private readonly statDps: HTMLElement;
  private readonly statTotal: HTMLElement;
  private readonly statDefeated: HTMLElement;
  private readonly floaterLayer: HTMLElement;
  private readonly tagLayer: HTMLElement;
  private readonly floaters: Floater[] = [];
  private readonly tags = new Map<number, Tag>();
  private readonly playButton: HTMLButtonElement;
  private readonly foot: HTMLElement;
  private readonly soundState: HTMLElement;
  private readonly tmp = new THREE.Vector3();
  private firedTimer = 0;
  private lastHp = -1;
  private lastUlt = -1;
  private hintText = '';
  /** Recent damage, as [time, amount], for the per-second readout. */
  private readonly recent: Array<[number, number]> = [];
  private total = 0;
  private defeated = 0;
  private clock = 0;
  private statTimer = 0;

  constructor(
    root: HTMLElement,
    private readonly settings: Settings,
    private readonly callbacks: HudCallbacks,
    private readonly labels: HudLabels,
  ) {
    root.innerHTML = `
      <div class="hud hidden">
        <div class="tags"></div>
        <div class="floaters"></div>
        <div class="cross">
          <svg viewBox="0 0 80 80">
            <circle class="charge-track" cx="40" cy="40" r="21"/>
            <circle class="charge" cx="40" cy="40" r="21" stroke-dasharray="${CHARGE_CIRCUMFERENCE}" stroke-dashoffset="${CHARGE_CIRCUMFERENCE}"/>
            <circle class="ring-shadow" cx="40" cy="40" r="9"/>
            <circle class="ring" cx="40" cy="40" r="9"/>
            <circle class="dot" cx="40" cy="40" r="2.1"/>
          </svg>
          <svg class="hitmark" viewBox="0 0 36 36"><path d="M5 5l7 7M31 5l-7 7M5 31l7-7M31 31l-7-7" stroke="${INK}" style="stroke:${INK};stroke-width:5.2"/><path d="M5 5l7 7M31 5l-7 7M5 31l7-7M31 31l-7-7"/></svg>
        </div>
        <div class="hint"></div>
        <div class="toast outlined"></div>
        <div class="callout outlined"></div>
        <div class="fps outlined"></div>
        <div class="notice"></div>
        <div class="practice">
          <h3>Practice</h3>
          <div><span>Damage per second</span><b class="s-dps">0</b></div>
          <div><span>Total damage</span><b class="s-total">0</b></div>
          <div><span>Dummies defeated</span><b class="s-defeated">0</b></div>
        </div>
        <div class="plate">
          <div class="who outlined"><span class="name">${labels.hero}</span><span class="role">${labels.role}</span></div>
          <div class="hp outlined"></div>
          <div class="bar"><div class="ghost"></div><div class="fill"></div><div class="ticks"></div></div>
        </div>
        <div class="ult">
          <svg class="dial" viewBox="0 0 104 104">
            <circle class="track" cx="52" cy="52" r="44"/>
            <circle class="gauge-back" cx="52" cy="52" r="44"/>
            <circle class="gauge" cx="52" cy="52" r="44" stroke-dasharray="${ULT_CIRCUMFERENCE}" stroke-dashoffset="${ULT_CIRCUMFERENCE}"/>
          </svg>
          ${svg(ICONS.meteor, 'icon')}
          <div class="pct outlined"></div>
          <div class="key">E</div>
        </div>
        <div class="kit">
          <div class="tile" data-slot="q">${svg(ICONS.frost)}<div class="sweep"></div><div class="secs outlined"></div><div class="key">Q</div></div>
          <div class="tile" data-slot="f">${svg(ICONS.step)}<div class="sweep"></div><div class="secs outlined"></div><div class="key">F</div></div>
          <div class="tile" data-slot="alt">${svg(ICONS.lance)}<div class="sweep"></div><div class="secs outlined"></div><div class="key">RMB</div></div>
          <div class="tile" data-slot="fire">${svg(ICONS.bolt)}<div class="key">LMB</div></div>
        </div>
      </div>
      <div class="menu">
        <div class="card">
          <h1>Oathfire</h1>
          <p class="tag-line">Feel and look test · The Proving Yard</p>
          <div class="cols">
            <div>
              <h2>How to play</h2>
              <div class="controls">
                <span class="k"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span><span>Move</span>
                <span class="k"><kbd>Space</kbd></span><span>Jump</span>
                <span class="k"><kbd>Left mouse</kbd></span><span><b>${labels.primary}</b> <span class="d">a fire bolt that bursts</span></span>
                <span class="k"><kbd>Right mouse</kbd></span><span><b>${labels.alt}</b> <span class="d">hold to charge, let go to fire</span></span>
                <span class="k"><kbd>Q</kbd></span><span><b>${labels.q}</b> <span class="d">freeze what is near you</span></span>
                <span class="k"><kbd>F</kbd> or <kbd>Shift</kbd></span><span><b>${labels.f}</b> <span class="d">blink where you look</span></span>
                <span class="k"><kbd>E</kbd></span><span><b>${labels.ult}</b> <span class="d">when charged: aim, then left click</span></span>
                <span class="k"><kbd>Esc</kbd></span><span>Free the mouse and open this menu</span>
              </div>
            </div>
            <div>
              <h2>Settings</h2>
              <div class="settings">
                <label>Mouse speed<input type="range" data-set="sensitivity" min="1" max="100" step="1"><output></output></label>
                <label>Field of view<input type="range" data-set="fov" min="80" max="110" step="1"><output></output></label>
                <label>Volume<input type="range" data-set="volume" min="0" max="100" step="1"><output></output></label>
                <div class="sound"><span>Sound check</span><button type="button" class="sound-test">Play a test chime</button><p class="sound-state"></p></div>
                <label>Picture quality<select data-set="quality"><option value="low">Low (fastest)</option><option value="medium">Medium</option><option value="high">High (sharpest)</option></select></label>
                <label class="check">Flip up / down<input type="checkbox" data-set="invertY"></label>
                <label class="check">Show frame rate<input type="checkbox" data-set="showFps"></label>
              </div>
            </div>
          </div>
          <button class="play" disabled>Loading…</button>
          <p class="foot"></p>
        </div>
      </div>`;

    const q = <T extends Element>(sel: string): T => root.querySelector(sel) as T;
    this.hud = q('.hud');
    this.menu = q('.menu');
    this.cross = q('.cross');
    this.hitmark = q('.hitmark');
    this.chargeArc = q('.charge');
    this.hint = q('.hint');
    this.toast = q('.toast');
    this.callout = q('.callout');
    this.hpBar = q('.bar');
    this.hpFill = q('.bar .fill');
    this.hpGhost = q('.bar .ghost');
    this.hpText = q('.plate .hp');
    this.ult = q('.ult');
    this.ultGauge = q('.ult .gauge');
    this.ultPct = q('.ult .pct');
    this.fpsEl = q('.fps');
    this.noticeEl = q('.notice');
    this.statDps = q('.s-dps');
    this.statTotal = q('.s-total');
    this.statDefeated = q('.s-defeated');
    this.floaterLayer = q('.floaters');
    this.tagLayer = q('.tags');
    this.playButton = q('.play');
    this.foot = q('.foot');
    this.soundState = q('.sound-state');
    const tile = (slot: string): { el: HTMLElement; secs: HTMLElement; cooling: boolean } => {
      const el = q<HTMLElement>(`.tile[data-slot="${slot}"]`);
      return { el, secs: el.querySelector('.secs') as HTMLElement, cooling: false };
    };
    this.tiles = { alt: tile('alt'), q: tile('q'), f: tile('f') };

    for (let i = 0; i < 14; i++) {
      const el = document.createElement('div');
      el.className = 'dmg outlined';
      el.style.opacity = '0';
      this.floaterLayer.appendChild(el);
      this.floaters.push({ el, target: -1, amount: 0, age: 9, life: 1, pos: new THREE.Vector3(), drift: 0, killed: false });
    }

    this.playButton.addEventListener('click', () => this.callbacks.onPlay());
    q<HTMLButtonElement>('.sound-test').addEventListener('click', () => this.callbacks.onSoundTest());
    this.bindSettings(root);
    if (!window.matchMedia('(pointer: fine)').matches) this.setFoot('Oathfire needs a mouse and a keyboard.', true);
  }

  private bindSettings(root: HTMLElement): void {
    const s = this.settings;
    for (const input of root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-set]')) {
      const key = input.dataset.set as keyof Settings;
      const output = input.parentElement!.querySelector('output');
      const show = (): void => {
        if (!output) return;
        output.textContent = key === 'volume' ? `${Math.round(s.volume * 100)}` : key === 'fov' ? `${s.fov}°` : `${s[key]}`;
      };
      if (input instanceof HTMLInputElement && input.type === 'checkbox') input.checked = s[key] as boolean;
      else if (key === 'volume') input.value = `${Math.round(s.volume * 100)}`;
      else input.value = `${s[key]}`;
      show();
      input.addEventListener('input', () => {
        if (input instanceof HTMLInputElement && input.type === 'checkbox') (s[key] as boolean) = input.checked;
        else if (key === 'volume') s.volume = Number(input.value) / 100;
        else if (key === 'quality') s.quality = input.value as Quality;
        else (s[key] as number) = Number(input.value);
        show();
        this.callbacks.onSettings(s, key);
      });
    }
  }

  /** Reflects a quality change the game made on its own. */
  showQuality(quality: Quality): void {
    const select = this.menu.querySelector<HTMLSelectElement>('[data-set="quality"]');
    if (select) select.value = quality;
  }

  setReady(): void {
    this.playButton.disabled = false;
    this.playButton.textContent = 'Play';
  }

  setMenu(open: boolean, paused: boolean): void {
    this.menu.classList.toggle('hidden', !open);
    this.hud.classList.toggle('hidden', open);
    if (open && !this.playButton.disabled) this.playButton.textContent = paused ? 'Resume' : 'Play';
  }

  /** The line under the test chime button. */
  setSound(text: string, warn = false): void {
    this.soundState.textContent = text;
    this.soundState.classList.toggle('warn', warn);
  }

  setFoot(text: string, warn = false): void {
    this.foot.textContent = text;
    this.foot.classList.toggle('warn', warn);
  }

  private replay(el: Element, cls: string): void {
    el.classList.remove(cls);
    // Reading a layout value makes the browser restart the animation.
    void (el as HTMLElement).offsetWidth;
    el.classList.add(cls);
  }

  fired(): void {
    this.cross.classList.add('fired');
    this.firedTimer = 0.05;
  }

  hit(killed: boolean): void {
    this.hitmark.classList.toggle('kill', killed);
    this.replay(this.hitmark, 'show');
  }

  kill(what: string): void {
    this.defeated++;
    this.toast.innerHTML = `<b>Defeated</b> ${what}`;
    this.replay(this.toast, 'show');
  }

  ultReady(): void {
    this.callout.textContent = `${this.labels.ult} is ready`;
    this.replay(this.callout, 'show');
  }

  /** A short message at the top of the screen. */
  notice(text: string, seconds = 5): void {
    this.noticeEl.textContent = text;
    this.noticeEl.classList.add('show');
    this.noticeTimer = seconds;
  }

  ready(slot: 'alt' | 'q' | 'f'): void {
    this.replay(this.tiles[slot].el, 'ready');
  }

  /** A number that floats up from a hit. Quick hits on one target add together. */
  damageNumber(target: number, amount: number, pos: THREE.Vector3, killed: boolean): void {
    this.total += amount;
    this.recent.push([this.clock, amount]);
    let f = this.floaters.find((x) => x.target === target && x.age < 0.45 && !x.killed);
    if (f) {
      f.amount += amount;
      f.age = Math.min(f.age, 0.06);
    } else {
      f = this.floaters.reduce((a, b) => (a.age >= b.age ? a : b));
      f.target = target;
      f.amount = amount;
      f.age = 0;
      f.drift = (Math.random() - 0.5) * 46;
      f.pos.copy(pos);
    }
    f.killed = killed;
    f.life = 0.95;
    f.el.textContent = `${Math.round(f.amount)}`;
    f.el.className = `dmg outlined${killed ? ' kill' : f.amount >= 600 ? ' big' : ''}`;
    f.el.style.fontSize = `${Math.round(23 + Math.min(20, f.amount / 55))}px`;
  }

  update(dt: number, s: HudFrame): void {
    this.clock += dt;
    if (this.noticeTimer > 0) {
      this.noticeTimer -= dt;
      if (this.noticeTimer <= 0) this.noticeEl.classList.remove('show');
    }
    if (this.firedTimer > 0) {
      this.firedTimer -= dt;
      if (this.firedTimer <= 0) this.cross.classList.remove('fired');
    }

    // Health.
    if (s.hp !== this.lastHp) {
      this.lastHp = s.hp;
      const frac = Math.max(0, s.hp / s.maxHp);
      this.hpFill.style.transform = this.hpGhost.style.transform = `scaleX(${frac})`;
      this.hpBar.classList.toggle('low', frac < 0.3);
      this.hpText.innerHTML = `${Math.ceil(s.hp)} <small>/ ${s.maxHp}</small>`;
    }

    // Cooldowns.
    for (const slot of ['alt', 'q', 'f'] as const) {
      const t = this.tiles[slot];
      const left = s.cooldown[slot];
      const cooling = left > 0;
      if (cooling) {
        t.el.style.setProperty('--left', `${(left / s.cooldownMax[slot]) * 100}%`);
        const label = left >= 1 ? `${Math.ceil(left)}` : left.toFixed(1);
        if (t.secs.textContent !== label) t.secs.textContent = label;
      }
      if (cooling !== t.cooling) {
        t.cooling = cooling;
        t.el.classList.toggle('cooling', cooling);
        if (!cooling) {
          t.el.style.setProperty('--left', '0%');
          this.ready(slot);
        }
      }
    }
    this.tiles.alt.el.classList.toggle('active', s.charging);

    // Lance charge around the crosshair.
    this.cross.classList.toggle('charging', s.charging);
    this.cross.classList.toggle('full', s.charging && s.charge >= 1);
    if (s.charging) this.chargeArc.style.strokeDashoffset = `${CHARGE_CIRCUMFERENCE * (1 - s.charge)}`;

    // Ultimate.
    const ult = Math.floor(s.ult);
    if (ult !== this.lastUlt) {
      this.lastUlt = ult;
      this.ultGauge.style.strokeDashoffset = `${ULT_CIRCUMFERENCE * (1 - ult / 100)}`;
      this.ultPct.innerHTML = `${ult}<small>%</small>`;
      this.ult.classList.toggle('ready', ult >= 100);
    }

    const hint = s.targeting
      ? '<kbd>Left mouse</kbd> call the meteor &nbsp; <kbd>Right mouse</kbd> cancel'
      : s.charging && s.charge >= 1
        ? 'Let go to fire'
        : '';
    if (hint !== this.hintText) {
      this.hintText = hint;
      if (hint) this.hint.innerHTML = hint;
      this.hint.classList.toggle('show', hint !== '');
    }

    // Practice readout, a few times a second.
    this.statTimer -= dt;
    if (this.statTimer <= 0) {
      this.statTimer = 0.2;
      const window = 5;
      while (this.recent.length && this.recent[0]![0] < this.clock - window) this.recent.shift();
      const sum = this.recent.reduce((a, r) => a + r[1], 0);
      const span = this.recent.length ? Math.max(1, Math.min(window, this.clock - this.recent[0]![0])) : 1;
      this.statDps.textContent = `${Math.round(sum / span)}`;
      this.statTotal.textContent = this.total.toLocaleString('en-US');
      this.statDefeated.textContent = `${this.defeated}`;
    }
  }

  setFps(fps: number | null): void {
    const text = fps === null ? '' : `${Math.round(fps)} fps`;
    if (this.fpsEl.textContent !== text) this.fpsEl.textContent = text;
  }

  /** Places damage numbers and target health bars over the 3D view. */
  updateWorld(dt: number, camera: THREE.PerspectiveCamera, width: number, height: number, tags: readonly TagFrame[]): void {
    const project = (pos: THREE.Vector3): boolean => {
      this.tmp.copy(pos).applyMatrix4(camera.matrixWorldInverse);
      if (this.tmp.z > -0.3) return false;
      this.tmp.applyMatrix4(camera.projectionMatrix);
      this.tmp.x = (this.tmp.x * 0.5 + 0.5) * width;
      this.tmp.y = (-this.tmp.y * 0.5 + 0.5) * height;
      return true;
    };

    for (const f of this.floaters) {
      if (f.age >= f.life) {
        if (f.el.style.opacity !== '0') f.el.style.opacity = '0';
        continue;
      }
      f.age += dt;
      const t = f.age / f.life;
      if (t >= 1 || !project(f.pos)) {
        f.el.style.opacity = '0';
        continue;
      }
      const pop = 1 + Math.max(0, 0.12 - f.age) * 5;
      const rise = (1 - Math.pow(1 - t, 2)) * 62;
      f.el.style.opacity = `${Math.min(1, (1 - t) / 0.3)}`;
      const x = Math.min(width - 50, Math.max(50, this.tmp.x + f.drift * (0.4 + t)));
      const y = Math.min(height - 40, Math.max(96, this.tmp.y)) - rise;
      f.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${pop})`;
    }

    for (const frame of tags) {
      let tag = this.tags.get(frame.id);
      if (!tag) {
        const el = document.createElement('div');
        el.className = `tag${frame.tough ? ' tough' : ''}`;
        el.innerHTML = '<u></u><i></i>';
        el.style.display = 'none';
        this.tagLayer.appendChild(el);
        tag = { el, ghost: el.firstElementChild as HTMLElement, fill: el.lastElementChild as HTMLElement, shown: false };
        this.tags.set(frame.id, tag);
      }
      const visible = frame.show && project(frame.pos);
      if (visible !== tag.shown) {
        tag.shown = visible;
        tag.el.style.display = visible ? '' : 'none';
      }
      if (!visible) continue;
      tag.el.style.transform = `translate(${this.tmp.x}px, ${this.tmp.y}px)`;
      const scale = `scaleX(${Math.max(0, frame.fraction)})`;
      if (tag.fill.style.transform !== scale) tag.fill.style.transform = tag.ghost.style.transform = scale;
      tag.el.classList.toggle('frozen', frame.frozen);
    }
  }
}
