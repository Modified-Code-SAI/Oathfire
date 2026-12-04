// What the player sees of team calls: the call wheel while the call key is held, the calls list over the
// health plate, and the marks on spots and foes pointed at, which wait at the edge of the screen while out
// of sight. The call over a caller's head is drawn with their name tag (hud.ts `tagCall`).

import './calls.css';
import * as THREE from 'three';
import type { CallId } from '../../sim/calls';
import type { Body, HeroId } from '../../sim/data';
import { facePicture } from '../hud/icons';
import { CALL_SHOWN, WHEEL, type WheelCall } from './team';

/** Each call's mark, drawn on a 24-unit square. */
const ICON_PATHS: Record<CallId, string> = {
  heal: '<path d="M9.5 3.5h5v6h6v5h-6v6h-5v-6h-6v-5h6z" class="fill"/>',
  group: '<circle cx="12" cy="7.5" r="3.2" class="fill"/><circle cx="5" cy="9.5" r="2.4" class="fill"/><circle cx="19" cy="9.5" r="2.4" class="fill"/><path d="M6.5 20.5c0-3.6 2.4-6.2 5.5-6.2s5.5 2.6 5.5 6.2zM.8 18.8c0-2.8 1.7-4.6 4.2-4.6 1 0 1.8.3 2.5.8-1.2 1.1-2 2.4-2.3 3.8zM23.2 18.8c0-2.8-1.7-4.6-4.2-4.6-1 0-1.8.3-2.5.8 1.2 1.1 2 2.4 2.3 3.8z" class="fill"/>',
  push: '<path d="M5 13l7-7 7 7M5 20l7-7 7 7"/>',
  hold: '<path d="M12 2.8l7.6 3v5.6c0 5-3.2 8.6-7.6 10.4-4.4-1.8-7.6-5.4-7.6-10.4V5.8z" class="fill"/>',
  ult: '<path d="M12 1.8l2.9 6.6 7.1.6-5.4 4.7 1.6 7-6.2-3.8-6.2 3.8 1.6-7L2 9l7.1-.6z" class="fill"/>',
  back: '<path d="M5 4l7 7 7-7M5 11l7 7 7-7"/>',
  omw: '<path d="M3 12h15M12 5.5l7 6.5-7 6.5"/>',
  thanks: '<path d="M12 20.6S3.4 15.4 3.4 9.2A4.6 4.6 0 0 1 12 6.7a4.6 4.6 0 0 1 8.6 2.5c0 6.2-8.6 11.4-8.6 11.4z" class="fill"/>',
  hello: '<path d="M3.5 4.5h17v11.2H10l-5.2 4.4v-4.4H3.5z" class="fill"/>',
  enemy: '<path d="M12 2.5l9.5 9.5-9.5 9.5L2.5 12z" class="fill"/><path d="M12 7.2v6M12 15.8v.6" class="cut"/>',
  here: '<path d="M12 22s-7-7.2-7-12.6a7 7 0 0 1 14 0C19 14.8 12 22 12 22z" class="fill"/><circle cx="12" cy="9.4" r="2.6" class="cut"/>',
};

/** A call's mark as markup. */
export const callIcon = (call: CallId): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON_PATHS[call]}</svg>`;

/** Makes a piece of text safe to put inside markup. Names typed by other players pass through here. */
const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** One line in the calls list. */
export interface CallLineShown {
  /** Who made the call, as shown over their head. */
  name: string;
  hero: HeroId;
  body: Body;
  call: CallId;
  text: string;
  /** True for the player's own call. */
  own: boolean;
}

/** A spot or a foe pointed at. */
interface Mark {
  el: HTMLElement;
  label: HTMLElement;
  metres: HTMLElement;
  at: THREE.Vector3;
  life: number;
  age: number;
  shownMetres: number;
}

/** The wheel's ring, from the middle out, in its own pixels; and the wheel's width (calls.css has it too). */
const RING = { inner: 64, outer: 172, labels: 118 } as const;
const SIZE = 360;

const wedge = (i: number): string => {
  const mid = (-90 + i * 45) * (Math.PI / 180), half = 21.2 * (Math.PI / 180);
  const p = (r: number, a: number): string => `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`;
  const a0 = mid - half, a1 = mid + half;
  return `M${p(RING.outer, a0)}A${RING.outer} ${RING.outer} 0 0 1 ${p(RING.outer, a1)}L${p(RING.inner, a1)}A${RING.inner} ${RING.inner} 0 0 0 ${p(RING.inner, a0)}Z`;
};

export class CallsView {
  private readonly root: HTMLElement;
  private readonly wheelEl: HTMLElement;
  private readonly wedges: SVGPathElement[];
  private readonly options: HTMLElement[];
  private readonly centre: HTMLElement;
  private readonly pointer: SVGCircleElement;
  private readonly listEl: HTMLElement;
  private readonly marksEl: HTMLElement;
  private readonly lines: Array<{ el: HTMLElement; life: number }> = [];
  private readonly marks = new Map<string, Mark>();
  private readonly tmp = new THREE.Vector3();
  private picked: WheelCall | null = null;
  private labels = '';

  constructor(hud: HTMLElement) {
    hud.insertAdjacentHTML('beforeend', `
      <div class="calls">
        <div class="call-marks"></div>
        <div class="call-list"></div>
        <div class="call-wheel">
          <svg viewBox="-180 -180 360 360" aria-hidden="true">
            <circle class="disc" r="${RING.outer + 3}"/>
            ${WHEEL.map((_, i) => `<path class="wedge" d="${wedge(i)}"/>`).join('')}
            <circle class="hub" r="${RING.inner - 6}"/>
            <circle class="pointer" r="5"/>
          </svg>
          ${WHEEL.map((call, i) => {
            const a = (-90 + i * 45) * (Math.PI / 180);
            return `<div class="opt" data-call="${call}" style="left:${(SIZE / 2 + Math.cos(a) * RING.labels).toFixed(1)}px;top:${(SIZE / 2 + Math.sin(a) * RING.labels).toFixed(1)}px">${callIcon(call)}<span></span></div>`;
          }).join('')}
          <div class="centre"><b>Team calls</b><small>Point, then let go</small></div>
        </div>
      </div>`);
    this.root = hud.querySelector(':scope > .calls')!;
    this.wheelEl = this.root.querySelector('.call-wheel')!;
    this.wedges = [...this.wheelEl.querySelectorAll<SVGPathElement>('.wedge')];
    this.options = [...this.wheelEl.querySelectorAll<HTMLElement>('.opt')];
    this.centre = this.wheelEl.querySelector('.centre b')!;
    this.pointer = this.wheelEl.querySelector('.pointer')!;
    this.listEl = this.root.querySelector('.call-list')!;
    this.marksEl = this.root.querySelector('.call-marks')!;
  }

  /** Opens the wheel with each call named as it is now, or shuts it with null. */
  setWheel(labels: Record<WheelCall, string> | null): void {
    this.wheelEl.classList.toggle('open', labels !== null);
    // Words in the middle of the screen step aside while the wheel is up.
    this.root.parentElement?.classList.toggle('calling', labels !== null);
    if (!labels) {
      this.point(null, 0, 0);
      return;
    }
    const key = WHEEL.map((c) => labels[c]).join('|');
    if (key !== this.labels) {
      this.labels = key;
      WHEEL.forEach((call, i) => (this.options[i]!.lastElementChild!.textContent = labels[call]));
    }
    this.point(null, 0, 0);
  }

  /**
   * Lights the call pointed at, and turns the pointer on the rim of the middle toward it: `x` and `y` are the
   * pointer's place as a share of the wheel's reach.
   */
  point(call: WheelCall | null, x: number, y: number): void {
    const far = Math.hypot(x, y);
    const rim = RING.inner - 6;
    this.pointer.setAttribute('cx', far > 0.01 ? ((x / far) * rim).toFixed(1) : '0');
    this.pointer.setAttribute('cy', far > 0.01 ? ((y / far) * rim).toFixed(1) : '0');
    this.pointer.style.opacity = call ? '1' : far > 0.01 ? '0.45' : '0';
    if (call === this.picked) return;
    this.picked = call;
    const i = call ? WHEEL.indexOf(call) : -1;
    this.wedges.forEach((w, n) => w.classList.toggle('on', n === i));
    this.options.forEach((o, n) => o.classList.toggle('on', n === i));
    this.centre.textContent = i >= 0 ? this.options[i]!.lastElementChild!.textContent : 'Team calls';
  }

  /** Puts a call at the top of the calls list. */
  say(line: CallLineShown): void {
    const el = document.createElement('div');
    el.className = `line call-${line.call}${line.own ? ' own' : ''}`;
    el.innerHTML = `<img alt="" draggable="false" src="${facePicture(line.hero, line.body)}"><i>${callIcon(line.call)}</i><b>${esc(line.name.split(' ')[0]!)}</b><span>${esc(line.text)}</span>`;
    this.listEl.prepend(el);
    this.lines.unshift({ el, life: CALL_SHOWN.line });
    while (this.lines.length > 4) this.lines.pop()!.el.remove();
  }

  /**
   * Marks a spot or a foe pointed at, replacing the last mark of the same kind with the same `key` (one of each
   * kind for each caller). `label` names whose spot it is, or which foe.
   */
  mark(key: string, call: 'enemy' | 'here', at: { x: number; y: number; z: number }, label: string, own: boolean, life: number): void {
    let m = this.marks.get(key);
    if (!m) {
      const el = document.createElement('div');
      el.innerHTML = `<i>${callIcon(call)}</i><b></b><span></span>`;
      this.marksEl.appendChild(el);
      m = { el, label: el.querySelector('b')!, metres: el.querySelector('span')!, at: new THREE.Vector3(), life, age: 0, shownMetres: -1 };
      this.marks.set(key, m);
    }
    m.el.className = `call-mark call-${call}${own ? ' own' : ''}`;
    m.label.textContent = label;
    m.at.set(at.x, at.y, at.z);
    m.life = life;
    m.age = 0;
    // Started again, so the mark lands anew.
    m.el.classList.remove('land');
    void m.el.offsetWidth;
    m.el.classList.add('land');
  }

  /** Takes every call off the screen: a new sitting. */
  clear(): void {
    for (const m of this.marks.values()) m.el.remove();
    this.marks.clear();
    for (const l of this.lines) l.el.remove();
    this.lines.length = 0;
    this.setWheel(null);
  }

  /**
   * Once a frame: ages the list and the marks, and puts each mark where its spot is on screen, or at the edge of
   * the screen on its side while out of sight. `inset` keeps the edge within the display's width on a wide screen.
   */
  update(dt: number, camera: THREE.PerspectiveCamera, width: number, height: number, inset: number): void {
    for (let i = this.lines.length - 1; i >= 0; i--) {
      const l = this.lines[i]!;
      l.life -= dt;
      if (l.life <= 0) {
        l.el.remove();
        this.lines.splice(i, 1);
      } else if (l.life < 0.6) l.el.style.opacity = (l.life / 0.6).toFixed(2);
    }
    for (const [key, m] of this.marks) {
      m.age += dt;
      if (m.age >= m.life) {
        m.el.remove();
        this.marks.delete(key);
        continue;
      }
      m.el.style.opacity = Math.min(1, (m.life - m.age) / 0.8).toFixed(2);
      this.tmp.copy(m.at).applyMatrix4(camera.matrixWorldInverse);
      const away = this.tmp.length();
      const behind = this.tmp.z > -0.3;
      if (behind) this.tmp.z = -0.3;
      this.tmp.applyMatrix4(camera.projectionMatrix);
      let x = this.tmp.x, y = -this.tmp.y;
      const reach = Math.max(Math.abs(x) / 0.92, Math.abs(y) / 0.84);
      const off = behind || reach > 1;
      if (off) {
        const k = 1 / Math.max(reach, 1e-3);
        x *= k;
        y *= k;
        // Behind the eye, a mark waits at the side it is nearer, at the height of the view.
        if (behind) {
          x = x < 0 ? -0.92 : 0.92;
          y = Math.max(-0.6, Math.min(0.2, y));
        }
        // On the left it keeps above the calls list.
        if (x < -0.6) y = Math.min(y, 0.2);
        x *= width > 0 ? 1 - (2 * inset) / width : 1;
      }
      m.el.classList.toggle('edge', off);
      m.el.classList.toggle('to-left', off && x < -0.6);
      m.el.classList.toggle('to-right', off && x > 0.6);
      m.el.style.transform = `translate(${((x * 0.5 + 0.5) * width).toFixed(1)}px, ${((y * 0.5 + 0.5) * height).toFixed(1)}px)`;
      const metres = Math.round(away);
      if (metres !== m.shownMetres) {
        m.shownMetres = metres;
        m.metres.textContent = `${metres} m`;
      }
    }
  }
}
