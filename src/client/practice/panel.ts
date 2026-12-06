// The practice yard's controls on screen: a panel beside the pause, where each control is a pair of choices
// and the sparring partner is picked by face, with a button that sets the yard up afresh; and a small line at the
// top of the screen while playing that says which controls are on. See yard.ts for what each does.

import { HERO_DATA, HERO_DEFAULT_BODY, HERO_IDS, type HeroId, ROLE_NAMES, heroName } from '../../sim/data';
import { HERO_COLORS, facePicture } from '../hud/icons';
import type { Difficulty } from '../settings';
import { type YardRules, anyYardRule } from './yard';
import './practice.css';

/** What the bots' strengths are called on the Play page. */
const LEVEL_NAMES: Record<Difficulty, string> = {
  superEasy: 'Super easy',
  easy: 'Easy',
  normal: 'Normal',
  tough: 'Tough',
  hard: 'Hard',
  extreme: 'Extreme',
};

type Toggle = 'noCooldowns' | 'ultReady' | 'strafe';

/** Each control that is on or off: its name, and what each of its two choices is called. */
const TOGGLES: ReadonlyArray<{ key: Toggle; name: string; off: string; on: string; tip: string }> = [
  { key: 'noCooldowns', name: 'Cooldowns', off: 'Normal', on: 'None', tip: 'With none, every ability is ready again the moment it is used.' },
  { key: 'ultReady', name: 'Ultimate', off: 'Fills faster', on: 'Always ready', tip: 'Always ready: full again whenever it is not running.' },
  { key: 'strafe', name: 'Dummies', off: 'Stand still', on: 'Walk side to side', tip: 'Walking dummies to practise hitting a target on the move.' },
];

export interface YardPanelCalls {
  /** A control was changed: the controls as they now are. */
  onChange(rules: YardRules): void;
  /** Set the yard up afresh: everyone whole and back where they start. */
  onReset(): void;
}

export class YardPanel {
  readonly el: HTMLElement;
  private rules: YardRules = { noCooldowns: false, ultReady: false, strafe: false, partner: null };
  private readonly level: HTMLElement;
  private readonly who: HTMLElement;

  constructor(root: HTMLElement, private readonly calls: YardPanelCalls) {
    this.el = document.createElement('section');
    this.el.className = 'yard-panel hidden';
    const toggles = TOGGLES.map(
      (t) => `<div class="y-row"><span class="y-name">${t.name}</span><div class="y-pick" data-key="${t.key}">
        <button type="button" data-on="0">${t.off}</button><button type="button" data-on="1">${t.on}</button></div><p class="y-note">${t.tip}</p></div>`,
    ).join('');
    const faces = HERO_IDS.map((id) => {
      const body = HERO_DEFAULT_BODY[id];
      return `<button type="button" class="y-face" data-partner="${id}" style="--hero:${HERO_COLORS[id][0]}" aria-label="${heroName(id, body)}, ${ROLE_NAMES[HERO_DATA[id].role]}">
        <img alt="" draggable="false" src="${facePicture(id, body)}"><span>${heroName(id, body).split(' ')[0]}</span></button>`;
    }).join('');
    this.el.innerHTML = `
      <h3 class="y-title">Yard controls</h3>
      ${toggles}
      <div class="y-partner">
        <span class="y-name">Sparring partner</span>
        <p class="y-note">A hero of the other side who hunts you down and fights back. Plays at <b class="y-level"></b>, as set for bots on the Play page.</p>
        <div class="y-faces"><button type="button" class="y-face y-none" data-partner=""><i>&times;</i><span>None</span></button>${faces}</div>
        <p class="y-who"></p>
      </div>
      <div class="y-foot"><button type="button" class="p-btn y-reset">Reset the yard</button><p class="y-note">Everyone whole and back where they start, the dummies too.</p></div>`;
    root.appendChild(this.el);
    this.level = this.el.querySelector('.y-level')!;
    this.who = this.el.querySelector('.y-who')!;
    // The partner pointed at, or reached by the controller's ring, is named in full with their role; else the one chosen.
    const row = this.el.querySelector<HTMLElement>('.y-faces')!;
    const pointed = (event: Event): void => {
      const face = (event.target as Element).closest<HTMLElement>('.y-face');
      if (face) this.showWho((face.dataset.partner || null) as HeroId | null);
    };
    row.addEventListener('pointerover', pointed);
    row.addEventListener('focusin', pointed);
    row.addEventListener('pointerleave', () => this.showWho(this.rules.partner));
    row.addEventListener('focusout', (event) => {
      if (!(event.relatedTarget instanceof Element && row.contains(event.relatedTarget))) this.showWho(this.rules.partner);
    });
    for (const pick of this.el.querySelectorAll<HTMLElement>('.y-pick')) {
      const key = pick.dataset.key as Toggle;
      for (const button of pick.querySelectorAll<HTMLButtonElement>('button')) {
        button.addEventListener('click', () => this.set({ ...this.rules, [key]: button.dataset.on === '1' }));
      }
    }
    for (const face of this.el.querySelectorAll<HTMLButtonElement>('.y-face')) {
      face.addEventListener('click', () => this.set({ ...this.rules, partner: (face.dataset.partner || null) as HeroId | null }));
    }
    this.el.querySelector('.y-reset')!.addEventListener('click', () => this.calls.onReset());
  }

  /** Shows the panel with the controls as they are, or hides it. `level` is the bots' strength the partner plays at. */
  show(on: boolean, rules: YardRules, level: Difficulty): void {
    this.el.classList.toggle('hidden', !on);
    if (!on) return;
    this.rules = { ...rules };
    this.level.textContent = LEVEL_NAMES[level];
    this.draw();
  }

  private set(rules: YardRules): void {
    this.rules = rules;
    this.draw();
    this.calls.onChange({ ...rules });
  }

  private draw(): void {
    for (const pick of this.el.querySelectorAll<HTMLElement>('.y-pick')) {
      const on = this.rules[pick.dataset.key as Toggle];
      for (const button of pick.querySelectorAll<HTMLButtonElement>('button')) button.classList.toggle('on', (button.dataset.on === '1') === on);
    }
    for (const face of this.el.querySelectorAll<HTMLButtonElement>('.y-face')) face.classList.toggle('on', (face.dataset.partner || null) === this.rules.partner);
    this.showWho(this.rules.partner);
  }

  /** A sparring partner in full, with their role: "Ragnor Ironvow · Tank". */
  private showWho(partner: HeroId | null): void {
    this.who.innerHTML = partner
      ? `<b>${heroName(partner, HERO_DEFAULT_BODY[partner])}</b> &middot; ${HERO_DATA[partner].archetype}, ${ROLE_NAMES[HERO_DATA[partner].role]}`
      : 'No partner: only the dummies, standing or walking.';
  }
}

/** The line at the top of the screen in the yard that says which controls are on, and where to change them. */
export class YardTag {
  readonly el: HTMLElement;
  private said = '';

  constructor(root: HTMLElement) {
    this.el = document.createElement('p');
    this.el.className = 'yard-tag hidden';
    root.appendChild(this.el);
  }

  /** Shows which controls are on, while playing in the yard with any on; otherwise nothing. `partner` is the sparring partner's name. */
  show(on: boolean, rules: YardRules, partner = '', escKey = 'Esc'): void {
    const shown = on && anyYardRule(rules);
    this.el.classList.toggle('hidden', !shown);
    if (!shown) return;
    const parts: string[] = [];
    if (rules.noCooldowns) parts.push('No cooldowns');
    if (rules.ultReady) parts.push('Ultimate always ready');
    if (rules.strafe) parts.push('Dummies walking');
    if (rules.partner) parts.push(`Sparring ${(partner || heroName(rules.partner)).split(' ')[0]}`);
    const text = `${parts.join(' · ')}|${escKey}`;
    if (text === this.said) return;
    this.said = text;
    this.el.innerHTML = `${parts.map((p) => `<span>${p}</span>`).join('<i>&middot;</i>')}<em><kbd>${escKey}</kbd> to change</em>`;
  }
}
