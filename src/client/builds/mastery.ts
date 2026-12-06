// How a hero's mastery shows in the menu: a round badge with the level in the colour of its frame (on each
// hero's face in the row of heroes, in the dock and in the summary), and on the Heroes page a card with how
// near the next level is and the hero's titles, the earned ones to wear and the rest with the level that
// earns them. The levels and titles themselves are in src/sim/mastery.ts.

import './mastery.css';
import type { HeroId } from '../../sim/data';
import { TITLES, TITLE_LEVELS, masteryOf, tierOf, titleName } from '../../sim/mastery';
import type { Builds, Earned } from './store';
import { hintAttrs } from '../menu/hints';

/** A round badge with a mastery level, in the colour of the frame that level has earned. */
export const levelBadge = (level: number, cls = ''): string => {
  const tier = tierOf(level);
  return `<i class="lv lv-${tier.id}${level > 99 ? ' lv-long' : ''}${cls ? ` ${cls}` : ''}"${hintAttrs(`Mastery level ${level}, ${tier.name}`)}>${level}</i>`;
};

/** The title worn as a hero, or '' for none. */
export const wornTitle = (builds: Builds, hero: HeroId): string => titleName(hero, builds.title(hero)) ?? '';

export interface MasteryHost {
  /** The player wore a title, or took one off. */
  onChange(): void;
}

/** The mastery card on the Heroes page. */
export class MasteryCard {
  readonly el: HTMLDivElement;
  private hero: HeroId = 'pyromancer';
  private name = '';
  /** What the last match was worth, shown beside the bar until the hero changes. */
  private gained = 0;

  constructor(
    private readonly builds: Builds,
    private readonly host: MasteryHost,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'mastery';
    this.el.addEventListener('click', (event) => {
      const chip = (event.target as HTMLElement).closest<HTMLElement>('[data-title]');
      if (!chip) return;
      const title = Number(chip.dataset.title);
      // Pressing the title worn takes it off.
      if (!this.builds.wear(this.hero, this.builds.title(this.hero) === title ? -1 : title)) return;
      this.host.onChange();
    });
  }

  /** Shows a hero's mastery. @param name what to call the hero. */
  show(hero: HeroId, name: string): void {
    if (hero !== this.hero) this.gained = 0;
    this.hero = hero;
    this.name = name;
    this.render();
  }

  /** Says what the match just played was worth. */
  earned(earned: Earned): void {
    this.gained = earned.mastery.to - earned.mastery.from;
    this.render();
  }

  private render(): void {
    const { builds, hero } = this;
    const { level, into, need } = masteryOf(builds.mastery(hero));
    const tier = tierOf(level);
    const worn = builds.title(hero);
    const earned = builds.titles(hero);
    const plus = this.gained > 0 ? ` <em>+${this.gained}</em>` : '';
    const chips = TITLES[hero]
      .map((title, i) =>
        i < earned
          ? `<button type="button" class="ms-t${i === worn ? ' on' : ''}" data-title="${i}" aria-pressed="${i === worn}">${title}</button>`
          : `<span class="ms-t locked"><b>${title}</b><i>Level ${TITLE_LEVELS[i]}</i></span>`,
      )
      .join('');
    const note =
      earned === 0
        ? `Every match as ${this.name} counts toward mastery, long after the last form is earned. The first title comes at level ${TITLE_LEVELS[0]}.`
        : worn >= 0
          ? `You wear <b>${TITLES[hero][worn]}</b> by your name while you play ${this.name}. Click it to take it off.`
          : `Click a title to wear it by your name while you play ${this.name}.`;
    this.el.innerHTML = `
      <div class="ms-head">${levelBadge(level, 'lv-big')}<div class="ms-what"><h3>Mastery</h3><span>Level ${level} &middot; ${tier.name}</span></div>
        <div class="ms-next"><span class="b-bar"><i style="transform:scaleX(${(into / need).toFixed(3)})"></i></span><span>${into} / ${need} to level ${level + 1}${plus}</span></div></div>
      <div class="ms-titles">${chips}</div>
      <p class="ms-note">${note}</p>`;
  }
}
