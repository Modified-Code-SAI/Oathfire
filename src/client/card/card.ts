// A player's card as it is drawn: their hero standing on the left over the backdrop, their name and title across
// the middle, and the emblem of their rank on the right, in a frame of the metal their mastery of that hero has
// earned. Drawn as markup, at any size: the whole card is measured in ems, so a font size scales it.

import './card.css';
import { CHAMPION_RANK, type CardInfo, backdropOf } from '../../sim/card';
import { HERO_DATA, heroName } from '../../sim/data';
import { tierOf, titleName } from '../../sim/mastery';
import { seasonTitleOf } from '../../sim/season';
import { crestHtml } from '../season/crest';
import { HERO_COLORS, tallPicture } from '../hud/icons';
import { emblem } from '../ladder/emblem';
import { LADDER, type Rank, rankName, rankOf } from '../ladder/ladder';
import { hintAttrs } from '../menu/hints';

const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The rank a card's number stands for, as the ladder names and draws it. */
export const cardRank = (rank: number): Rank => rankOf(rank >= CHAMPION_RANK ? LADDER.champion : rank * LADDER.step);

/** The backdrops that are the game's own pictures of its maps, and the part of each picture a card shows. */
const MAP_PICTURES: Readonly<Record<string, string>> = {
  bellgarth: '50% 30%',
  vowbridge: '62% 40%',
  harrowmill: '30% 35%',
  fanewood: '50% 32%',
  hewnhollow: '55% 50%',
};

export const backdropPicture = (id: string): string | null =>
  id in MAP_PICTURES ? `${import.meta.env.BASE_URL}assets/maps/${id}-wide.webp` : null;

/** The title on a card, as words, or null for none: a season's title if one is worn, else a hero's. */
export const cardTitle = (card: CardInfo): string | null =>
  (card.seasonTitle ? seasonTitleOf(card.seasonTitle)?.name : undefined) ?? (card.title >= 0 ? titleName(card.titleHero, card.title) : null);

/** A small emblem of a card's rank, as the scoreboard puts beside a name. Empty before a first ranked match. */
export const rankChip = (card: CardInfo | null | undefined, size = 18): string => {
  if (!card || card.rank < 0) return '';
  const rank = cardRank(card.rank);
  return `<span class="pc-chip" role="img"${hintAttrs(rankName(rank))}>${emblem(rank, size)}</span>`;
};

export interface CardLook {
  /** Who the card is, as it heads it. */
  name: string;
  /** A word over the name: "You", "Defeated by". */
  over?: string;
  /** Extra classes: `slim` for a card in a line of words. */
  cls?: string;
}

/** A card, drawn. */
export const cardHtml = (card: CardInfo, look: CardLook): string => {
  const [deep, light] = HERO_COLORS[card.hero];
  const frame = tierOf(card.level).id;
  const picture = backdropPicture(card.backdrop);
  const back = picture
    ? `<i class="pc-back" style="background-image:url('${picture}');background-position:${MAP_PICTURES[card.backdrop]}"></i>`
    : `<i class="pc-back"></i>`;
  const title = cardTitle(card);
  const rank = card.rank >= 0 ? cardRank(card.rank) : null;
  const backdrop = backdropOf(card.backdrop)?.id ?? 'bellgarth';
  return `<div class="pcard bd-${backdrop} fr-${frame}${look.cls ? ` ${look.cls}` : ''}" style="--hero:${deep};--hero-light:${light}">
    ${back}<i class="pc-glow"></i>
    <img class="pc-hero" alt="" draggable="false" src="${tallPicture(card.hero, card.body)}">
    <i class="pc-shade"></i>
    <div class="pc-words">
      ${look.over ? `<em class="pc-over">${esc(look.over)}</em>` : ''}
      <b class="pc-name">${crestHtml(card.crest ?? -1, 0.95)}${esc(look.name)}</b>
      ${title ? `<i class="pc-title">${esc(title)}</i>` : ''}
      <span class="pc-main"${hintAttrs(heroName(card.hero, card.body), false)}><u>${esc(HERO_DATA[card.hero].archetype)}</u> &middot; Level ${card.level}</span>
    </div>
    <div class="pc-rank${rank ? '' : ' none'}">${rank ? `${emblem(rank, 56)}<span>${rankName(rank)}</span>` : '<span>Unranked</span>'}</div>
  </div>`;
};
