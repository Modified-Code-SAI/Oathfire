// The player's card at the top of the Career page, with what can be chosen for it beside it: the name on it, the
// hero on it, the title under the name, the season crest beside it, and what it stands on. Backdrops not yet earned
// are shown, locked, with what earns them: the ladder's always, and this season's while its track can give them.

import { BACKDROPS, type BackdropId, backdropEarned } from '../../sim/card';
import { type Body, HERO_IDS, type HeroId, heroName } from '../../sim/data';
import { TITLES, titleName } from '../../sim/mastery';
import { CREST_TIERS, SEASON_TITLES, crestOf, crestsHeld, seasonAt, themeOf, trackOf } from '../../sim/season';
import { HERO_COLORS } from '../hud/icons';
import { rankName } from '../ladder/ladder';
import { backdropPicture, cardHtml, cardRank } from './card';
import { type CardChoice, type CardKeeping, DEFAULT_CHOICE, type TitleChoice, cardOf, choiceFrom, choiceText, mostPlayed, sourcesOf } from './choice';

const BODIES: readonly Body[] = ['male', 'female'];

const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** What a locked backdrop asks for: "Reach Gold on the ladder". */
const earnWords = (rank: number): string => `Reach ${rankName(cardRank(rank)).replace(/ III$/, '')} on the ranked ladder`;

const heroValue = (hero: HeroId, body: Body): string => `${hero}:${body}`;
const titleValue = (title: TitleChoice): string =>
  typeof title === 'string' ? title : 'season' in title ? `season:${title.season}` : `${title.hero}:${title.index}`;

/** A crest as the choices name it: "Season 1, Gold". */
const crestWords = (code: number): string => {
  const { season, tier } = crestOf(code);
  return `Season ${season}, ${CREST_TIERS[tier]?.name ?? ''}`;
};

/** The step of this season's track that gives a backdrop, or 0 if it does not. */
const trackStep = (season: number, id: string): number => trackOf(season).findIndex((r) => r.kind === 'backdrop' && r.id === id) + 1;

/** The card and its choices, as markup. */
export const cardSection = (keeping: CardKeeping): string => {
  const choice = choiceFrom(keeping.settings.card) ?? DEFAULT_CHOICE;
  const src = sourcesOf(keeping);
  const card = cardOf(choice, src);
  const most = mostPlayed(src);

  const heroOptions = [
    `<option value="auto"${choice.hero === 'auto' ? ' selected' : ''}>Most played (${esc(heroName(most, src.menuBody).split(' ')[0]!)})</option>`,
    ...HERO_IDS.flatMap((hero) =>
      BODIES.map((body) => {
        const on = choice.hero === hero && choice.body === body;
        return `<option value="${heroValue(hero, body)}"${on ? ' selected' : ''}>${esc(heroName(hero, body))}</option>`;
      })),
  ].join('');

  const worn = titleName(card.hero, src.worn(card.hero));
  const chosen = titleValue(choice.title);
  const earned = HERO_IDS.flatMap((hero) => {
    const count = src.titles(hero);
    if (count <= 0) return [];
    const options = TITLES[hero].slice(0, count).map((name, index) => {
      const value = `${hero}:${index}`;
      return `<option value="${value}"${chosen === value ? ' selected' : ''}>${esc(name)}</option>`;
    });
    return [`<optgroup label="${esc(heroName(hero, src.menuBody))}">${options.join('')}</optgroup>`];
  });
  const seasonTitles = SEASON_TITLES.filter((t) => src.season?.owned.includes(t.id)).map((t) => {
    const value = `season:${t.id}`;
    return `<option value="${value}"${chosen === value ? ' selected' : ''}>${esc(t.name)}</option>`;
  });
  const titleOptions = [
    `<option value="auto"${chosen === 'auto' ? ' selected' : ''}>${worn ? `Hero's own (${esc(worn)})` : "Hero's own"}</option>`,
    `<option value="none"${chosen === 'none' ? ' selected' : ''}>No title</option>`,
    ...(seasonTitles.length ? [`<optgroup label="Seasons">${seasonTitles.join('')}</optgroup>`] : []),
    ...earned,
  ].join('');

  // The crest: only once a season's track has given one.
  const crests = crestsHeld(src.season);
  const crestChoice = choice.crest;
  const crestOptions = [
    `<option value="auto"${crestChoice === 'auto' ? ' selected' : ''}>Newest</option>`,
    `<option value="none"${crestChoice === 'none' ? ' selected' : ''}>No crest</option>`,
    ...crests.map((c) => `<option value="${c}"${crestChoice === c ? ' selected' : ''}>${esc(crestWords(c))}</option>`),
  ].join('');

  // A season's backdrops are shown once earned, and while this season's track can give them.
  const season = seasonAt(new Date());
  const theme = themeOf(season).id;
  const peak = src.ladder.played > 0 ? src.ladder.peak : 0;
  const shown = BACKDROPS.filter((b) => !b.theme || b.theme === theme || backdropEarned(b.id, peak, src.season));
  const swatches = shown.map((b) => {
    const open = backdropEarned(b.id, peak, src.season);
    const picture = backdropPicture(b.id);
    const tip = open ? b.name : b.theme ? `${b.name}: Step ${trackStep(season, b.id)} of this season's track` : `${b.name}: ${earnWords(b.rank)}`;
    return `<button type="button" class="pc-swatch bd-${b.id}${card.backdrop === b.id ? ' on' : ''}${open ? '' : ' locked'}" data-backdrop="${b.id}" aria-label="${esc(tip)}"${open ? '' : ' aria-disabled="true"'}>
      <i class="pc-back"${picture ? ` style="background-image:url('${picture}')"` : ''}></i>${open ? '' : '<b class="pc-lock"></b>'}
    </button>`;
  }).join('');
  const lockedCount = shown.filter((b) => !backdropEarned(b.id, peak, src.season)).length;
  const how = shown.some((b) => b.theme && !backdropEarned(b.id, peak, src.season)) ? 'the ranked ladder and the Season track' : 'the ranked ladder';

  return `
    <h3 class="cr-h">Your card <em>others see it beside your name online</em></h3>
    <div class="pc-edit">
      <div class="pc-show">${cardHtml(card, { name: card.name })}</div>
      <div class="pc-choices" style="--hero:${HERO_COLORS[card.hero][0]}">
        <label${crests.length ? '' : ' class="wide"'}>Name<input type="text" class="pc-namebox" data-card="name" maxlength="16" placeholder="Player" autocomplete="off" spellcheck="false" value="${esc(keeping.settings.name)}"></label>
        ${crests.length ? `<label>Crest<select data-card="crest">${crestOptions}</select></label>` : ''}
        <label>Hero<select data-card="hero">${heroOptions}</select></label>
        <label>Title<select data-card="title">${titleOptions}</select></label>
        <div class="pc-pick"><span>Backdrop<em class="pc-bd">${esc(BACKDROPS.find((b) => b.id === card.backdrop)?.name ?? '')}</em></span><div class="pc-swatches">${swatches}</div>${lockedCount ? `<p class="pc-note">Climb ${how} to earn the ${lockedCount === 1 ? 'last one' : `last ${lockedCount}`}. The frame shines brighter as your mastery of the card's hero grows.</p>` : ''}</div>
      </div>
    </div>`;
};

/** What a change to one of the card's choices makes of them. */
export const choiceAfter = (choice: CardChoice, what: string, value: string): CardChoice => {
  if (what === 'hero') {
    if (value === 'auto') return { ...choice, hero: 'auto' };
    const [hero, body] = value.split(':');
    if (!(HERO_IDS as readonly string[]).includes(hero ?? '')) return choice;
    return { ...choice, hero: hero as HeroId, body: body === 'male' ? 'male' : 'female' };
  }
  if (what === 'title') {
    if (value === 'auto' || value === 'none') return { ...choice, title: value };
    if (value.startsWith('season:')) {
      const id = value.slice('season:'.length);
      const known = SEASON_TITLES.find((t) => t.id === id);
      return known ? { ...choice, title: { season: known.id } } : choice;
    }
    const [hero, index] = value.split(':');
    if (!(HERO_IDS as readonly string[]).includes(hero ?? '')) return choice;
    return { ...choice, title: { hero: hero as HeroId, index: Number(index) } };
  }
  if (what === 'backdrop' && BACKDROPS.some((b) => b.id === value)) return { ...choice, backdrop: value as BackdropId };
  if (what === 'crest') {
    if (value === 'auto' || value === 'none') return { ...choice, crest: value };
    const code = Number(value);
    return Number.isInteger(code) && code >= 0 ? { ...choice, crest: code } : choice;
  }
  return choice;
};

/**
 * Makes the card's choices on the Career page work. `changed` is told which setting changed (the card's, or the
 * name), after it has been changed in `keeping.settings`.
 */
export const bindCardEditor = (page: HTMLElement, keeping: CardKeeping & { settings: { card: string; name: string } }, changed: (key: 'card' | 'name') => void): void => {
  const redraw = (): void => {
    const show = page.querySelector<HTMLElement>('.pc-show');
    if (!show) return;
    const card = cardOf(choiceFrom(keeping.settings.card) ?? DEFAULT_CHOICE, sourcesOf(keeping));
    show.innerHTML = cardHtml(card, { name: card.name });
    for (const b of page.querySelectorAll<HTMLElement>('.pc-swatch')) b.classList.toggle('on', b.dataset.backdrop === card.backdrop);
    page.querySelector<HTMLElement>('.pc-choices')?.style.setProperty('--hero', HERO_COLORS[card.hero][0]);
    nameBackdrop(null);
  };
  // Beside "Backdrop", the name of the one chosen, or of the one the pointer or the controller's ring is on, with
  // what earns it while it is locked.
  const nameBackdrop = (at: EventTarget | null): void => {
    const words = page.querySelector<HTMLElement>('.pc-bd');
    if (!words) return;
    const swatch = (at instanceof Element ? at.closest<HTMLElement>('.pc-swatch') : null) ?? page.querySelector<HTMLElement>('.pc-swatch.on');
    const text = swatch?.getAttribute('aria-label') ?? '';
    if (words.textContent !== text) words.textContent = text;
  };
  page.addEventListener('pointerover', (e) => nameBackdrop(e.target));
  page.addEventListener('focusin', (e) => nameBackdrop(e.target));
  page.addEventListener('pointerleave', () => nameBackdrop(null));
  page.addEventListener('focusout', (e) => { if (!(e.relatedTarget instanceof Node && page.contains(e.relatedTarget))) nameBackdrop(null); });
  const choose = (what: string, value: string): void => {
    const before = choiceFrom(keeping.settings.card) ?? DEFAULT_CHOICE;
    const after = choiceAfter(before, what, value);
    const text = choiceText(after);
    if (text === choiceText(before)) return;
    keeping.settings.card = text;
    changed('card');
    // The title "as your hero wears it" names another title when the hero changes, so the choices are drawn again.
    if (what === 'hero') {
      const edit = page.querySelector<HTMLElement>('.pc-edit');
      const fresh = document.createElement('div');
      fresh.innerHTML = cardSection(keeping);
      const next = fresh.querySelector<HTMLElement>('.pc-edit');
      if (edit && next) edit.replaceWith(next);
      page.querySelector<HTMLSelectElement>('select[data-card="hero"]')?.focus();
    } else redraw();
  };
  page.addEventListener('change', (e) => {
    const select = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-card]');
    if (select) choose(select.dataset.card!, select.value);
  });
  page.addEventListener('input', (e) => {
    const box = (e.target as HTMLElement).closest<HTMLInputElement>('input[data-card="name"]');
    if (!box) return;
    keeping.settings.name = box.value.slice(0, 16);
    changed('name');
    redraw();
  });
  page.addEventListener('click', (e) => {
    const swatch = (e.target as HTMLElement).closest<HTMLElement>('.pc-swatch');
    if (!swatch || swatch.classList.contains('locked')) return;
    choose('backdrop', swatch.dataset.backdrop!);
  });
};
