// Quick words for the menus' small marks (a mastery level, a rank's emblem, a crest, a ladder tier, a hero's face):
// shown at once beside what is pointed at or reached by the keyboard or a controller's ring, in the game's own dress.
// They stand in for the browser's tooltip, which is slow to come, plain, and never shown to a controller. Anything in
// the menu with `data-hint` has them; the words are also its `aria-label` where it has no words of its own.

/** Shows the words of whatever `[data-hint]` under `root` is pointed at or focused, just above it (below at the top). */
export const bindHints = (root: HTMLElement): void => {
  const box = document.createElement('p');
  box.className = 'm-hint';
  box.setAttribute('aria-hidden', 'true');
  root.appendChild(box);
  let at: HTMLElement | null = null;
  const show = (target: EventTarget | null): void => {
    const mark = target instanceof Element ? target.closest<HTMLElement>('[data-hint]') : null;
    const next = mark && mark.dataset.hint && root.contains(mark) ? mark : null;
    if (next === at) return;
    at = next;
    box.classList.toggle('on', at !== null);
    if (!at) return;
    box.textContent = at.dataset.hint!;
    const r = at.getBoundingClientRect();
    const home = root.getBoundingClientRect();
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    let top = r.top - home.top - h - 6;
    if (top < 4) top = r.bottom - home.top + 6;
    const left = Math.min(Math.max(4, r.left - home.left + r.width / 2 - w / 2), home.width - w - 4);
    box.style.left = `${Math.round(left)}px`;
    box.style.top = `${Math.round(top)}px`;
  };
  root.addEventListener('pointerover', (e) => show(e.target));
  root.addEventListener('focusin', (e) => show(e.target));
  root.addEventListener('pointerleave', () => show(null));
  root.addEventListener('focusout', (e) => show(e.relatedTarget));
  // A page that scrolls, or a click that redraws what was pointed at, takes the words away with it.
  root.addEventListener('scroll', () => show(null), true);
  root.addEventListener('click', () => {
    if (at && !at.isConnected) show(null);
  });
};

/** The attributes that give a mark its quick words: `data-hint`, and its spoken name when it has no words of its own. */
export const hintAttrs = (words: string, label = true): string => {
  const safe = words.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return ` data-hint="${safe}"${label ? ` aria-label="${safe}"` : ''}`;
};
