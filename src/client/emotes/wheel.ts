// The emote wheel, in the middle of the screen while the emote key is held: six emotes round a ring, pointed at
// with the mouse or the right stick as the call wheel is (calls/view.ts, whose look it shares), made by letting the
// key go. The hero's own gesture shows their face.

import './emotes.css';
import type { Body, HeroId } from '../../sim/data';
import { EMOTE_IDS, type EmoteId } from '../../sim/emotes';
import { facePicture } from '../hud/icons';
import { emoteName } from './emotes';

/** Each emote's mark, drawn on a 24-unit square, but the hero's own, which is their face. */
const ICONS: Readonly<Record<Exclude<EmoteId, 'own'>, string>> = {
  wave: '<path d="M7.5 12.5V6.8a1.5 1.5 0 0 1 3 0v4.7M10.5 11V4.8a1.5 1.5 0 0 1 3 0V11M13.5 11.2V6a1.5 1.5 0 0 1 3 0v6M16.5 12V9.2a1.5 1.5 0 0 1 3 0v5.3c0 4.2-2.9 7-6.6 7-2.8 0-4.6-1.3-6-3.6l-2.4-4a1.5 1.5 0 0 1 2.5-1.6l1 1.2"/>',
  cheer: '<path d="M12 2l2.5 5.4 5.9.6-4.4 4 1.3 5.8L12 14.8l-5.3 3 1.3-5.8-4.4-4 5.9-.6z" class="fill"/><path d="M12 19.5v2.5M6 20l-1 1.5M18 20l1 1.5"/>',
  dance: '<path d="M9 18V5.5l11-2.3v12.6"/><circle cx="6.4" cy="18.2" r="2.7" class="fill"/><circle cx="17.4" cy="15.9" r="2.7" class="fill"/>',
  sit: '<circle cx="12" cy="4.6" r="2.4" class="fill"/><path d="M12 8.2v6.3M12 10.5l-4.5 3M12 10.5l4.5 3M4 19.5l8-4 8 4M6.5 21h11"/>',
  bow: '<circle cx="17.2" cy="8.6" r="2.4" class="fill"/><path d="M15 10.4L7.6 7.8 6.6 21M7.4 12.2l5.2 1.6M6.9 15.6l4.6 5.4"/>',
};

/** The wheel's ring, from the middle out, in its own pixels; and the wheel's width (calls.css has it too). */
const RING = { inner: 64, outer: 172, labels: 118 } as const;
const SIZE = 360;
const STEP = 360 / EMOTE_IDS.length;

/** Mouse counts the pointer must move from the middle before it points at an emote. */
const DEAD = 22;

/** The emote the wheel's pointer points at, or null while it is near the middle. `y` grows downwards. */
export const emotePick = (x: number, y: number): EmoteId | null => {
  if (Math.hypot(x, y) < DEAD) return null;
  // Turned from the top, clockwise.
  const turn = Math.atan2(y, x) + Math.PI / 2;
  const n = EMOTE_IDS.length;
  const i = ((Math.round(turn / ((Math.PI * 2) / n)) % n) + n) % n;
  return EMOTE_IDS[i]!;
};

const wedge = (i: number): string => {
  const mid = (-90 + i * STEP) * (Math.PI / 180), half = (STEP / 2 - 2) * (Math.PI / 180);
  const p = (r: number, a: number): string => `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`;
  const a0 = mid - half, a1 = mid + half;
  return `M${p(RING.outer, a0)}A${RING.outer} ${RING.outer} 0 0 1 ${p(RING.outer, a1)}L${p(RING.inner, a1)}A${RING.inner} ${RING.inner} 0 0 0 ${p(RING.inner, a0)}Z`;
};

export class EmoteWheel {
  private readonly root: HTMLElement;
  private readonly wheelEl: HTMLElement;
  private readonly wedges: SVGPathElement[];
  private readonly options: HTMLElement[];
  private readonly centre: HTMLElement;
  private readonly pointer: SVGCircleElement;
  private picked: EmoteId | null = null;
  private dressedFor = '';

  constructor(hud: HTMLElement) {
    hud.insertAdjacentHTML('beforeend', `
      <div class="calls emotes">
        <div class="call-wheel emote-wheel">
          <svg viewBox="-180 -180 360 360" aria-hidden="true">
            <circle class="disc" r="${RING.outer + 3}"/>
            ${EMOTE_IDS.map((_, i) => `<path class="wedge" d="${wedge(i)}"/>`).join('')}
            <circle class="hub" r="${RING.inner - 6}"/>
            <circle class="pointer" r="5"/>
          </svg>
          ${EMOTE_IDS.map((id, i) => {
            const a = (-90 + i * STEP) * (Math.PI / 180);
            const mark = id === 'own' ? '<img alt="" draggable="false">' : `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[id]}</svg>`;
            return `<div class="opt" data-emote="${id}" style="left:${(SIZE / 2 + Math.cos(a) * RING.labels).toFixed(1)}px;top:${(SIZE / 2 + Math.sin(a) * RING.labels).toFixed(1)}px">${mark}<span></span></div>`;
          }).join('')}
          <div class="centre"><b>Emotes</b><small>Point, then let go</small></div>
        </div>
      </div>`);
    this.root = hud.querySelector(':scope > .emotes')!;
    this.wheelEl = this.root.querySelector('.call-wheel')!;
    this.wedges = [...this.wheelEl.querySelectorAll<SVGPathElement>('.wedge')];
    this.options = [...this.wheelEl.querySelectorAll<HTMLElement>('.opt')];
    this.centre = this.wheelEl.querySelector('.centre b')!;
    this.pointer = this.wheelEl.querySelector('.pointer')!;
  }

  /** Opens the wheel with this hero's emotes, or shuts it with null. */
  open(who: { hero: HeroId; body: Body } | null): void {
    this.wheelEl.classList.toggle('open', who !== null);
    this.root.parentElement?.classList.toggle('calling', who !== null);
    this.point(null, 0, 0);
    if (!who) return;
    const key = `${who.hero}:${who.body}`;
    if (key === this.dressedFor) return;
    this.dressedFor = key;
    EMOTE_IDS.forEach((id, i) => {
      const opt = this.options[i]!;
      opt.lastElementChild!.textContent = emoteName(who.hero, id);
      if (id === 'own') opt.querySelector('img')!.src = facePicture(who.hero, who.body);
    });
  }

  /** Lights the emote pointed at; `x` and `y` are the pointer's place as a share of the wheel's reach. */
  point(id: EmoteId | null, x: number, y: number): void {
    const far = Math.hypot(x, y);
    const rim = RING.inner - 6;
    this.pointer.setAttribute('cx', far > 0.01 ? ((x / far) * rim).toFixed(1) : '0');
    this.pointer.setAttribute('cy', far > 0.01 ? ((y / far) * rim).toFixed(1) : '0');
    this.pointer.style.opacity = id ? '1' : far > 0.01 ? '0.45' : '0';
    if (id === this.picked) return;
    this.picked = id;
    const i = id ? EMOTE_IDS.indexOf(id) : -1;
    this.wedges.forEach((w, n) => w.classList.toggle('on', n === i));
    this.options.forEach((o, n) => o.classList.toggle('on', n === i));
    this.centre.textContent = i >= 0 ? this.options[i]!.lastElementChild!.textContent : 'Emotes';
  }
}
