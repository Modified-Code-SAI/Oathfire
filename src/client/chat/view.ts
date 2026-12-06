// What the player sees of chat in an online room of friends (src/sim/chat.ts): the lines said, over the calls list
// on the left, each fading after a while, and the box a line is typed in, opened with the chat key (Enter). In the
// box, Tab turns between the player's team and everyone in the room, Enter says the line, and Esc shuts it.

import './chat.css';
import { CHAT_MAX } from '../../sim/chat';

/** One line said in the room, as it is shown. */
export interface ChatLineShown {
  name: string;
  text: string;
  /** Said to everyone in the room, rather than to the speaker's team. */
  all: boolean;
  /** Who said it: the player, a team mate, or someone on the other team. */
  side: 'own' | 'friend' | 'foe';
}

/** Seconds a line stays before it fades, while the box is shut. */
export const CHAT_SHOWN = 12;
/** Lines kept on screen at most. */
const KEPT = 8;

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export class ChatView {
  private readonly root: HTMLElement;
  private readonly logEl: HTMLElement;
  private readonly box: HTMLElement;
  private readonly chan: HTMLElement;
  private readonly field: HTMLInputElement;
  private readonly lines: { el: HTMLElement; age: number }[] = [];
  private all = false;
  /** The player says a line: `all` for everyone in the room, else their team. */
  onSend: (text: string, all: boolean) => void = () => {};
  /** The box was shut, by a line said or by Esc. */
  onShut: () => void = () => {};

  constructor(hud: HTMLElement) {
    hud.insertAdjacentHTML('beforeend', `
      <div class="chat">
        <div class="chat-log"></div>
        <div class="chat-box"><b class="chan">Team</b><input type="text" spellcheck="false" autocomplete="off" maxlength="${CHAT_MAX}" placeholder="Say something to your team"></div>
        <div class="chat-help">Enter to say it · Tab for team or everyone · Esc to close</div>
      </div>`);
    this.root = hud.querySelector(':scope > .chat')!;
    this.logEl = this.root.querySelector('.chat-log')!;
    this.box = this.root.querySelector('.chat-box')!;
    this.chan = this.box.querySelector('.chan')!;
    this.field = this.box.querySelector('input')!;
    // The box keeps its keys to itself: nothing typed moves the hero, opens a menu or skips a scene.
    this.field.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.isComposing) return;
      if (event.code === 'Enter' || event.code === 'NumpadEnter') {
        event.preventDefault();
        const text = this.field.value;
        this.shut();
        if (text.trim()) this.onSend(text, this.all);
      } else if (event.code === 'Tab') {
        event.preventDefault();
        this.setAll(!this.all);
      } else if (event.code === 'Escape') this.shut();
    });
    this.field.addEventListener('keyup', (event) => event.stopPropagation());
    this.field.addEventListener('blur', () => {
      if (this.isOpen) this.shut();
    });
  }

  /** True while the box is open to type in. */
  get isOpen(): boolean {
    return this.root.classList.contains('open');
  }

  /** Opens the box to type a line, to the player's team, or to everyone with `all`. */
  open(all = false): void {
    if (this.isOpen) return;
    this.setAll(all);
    this.field.value = '';
    this.root.classList.add('open');
    this.field.focus({ preventScroll: true });
  }

  /** Shuts the box, keeping nothing typed. */
  shut(): void {
    if (!this.isOpen) return;
    this.root.classList.remove('open');
    this.field.value = '';
    this.field.blur();
    this.onShut();
  }

  private setAll(all: boolean): void {
    this.all = all;
    this.box.classList.toggle('all', all);
    this.chan.textContent = all ? 'All' : 'Team';
    this.field.placeholder = all ? 'Say something to everyone in the room' : 'Say something to your team';
  }

  /** Puts a line said at the foot of the log. */
  add(line: ChatLineShown): void {
    const el = document.createElement('div');
    el.className = `line ${line.side}${line.all ? ' all' : ''}`;
    el.innerHTML = `<i>${line.all ? 'All' : 'Team'}</i><b>${esc(line.name)}</b><span>${esc(line.text)}</span>`;
    this.logEl.appendChild(el);
    this.lines.push({ el, age: 0 });
    while (this.lines.length > KEPT) this.lines.shift()!.el.remove();
  }

  /** Once a frame: ages the lines, which fade once they have been up a while. */
  update(dt: number): void {
    for (const line of this.lines) {
      const was = line.age;
      line.age += dt;
      if (was < CHAT_SHOWN && line.age >= CHAT_SHOWN) line.el.classList.add('gone');
    }
  }

  /** Takes every line off the screen and shuts the box: a new sitting. */
  clear(): void {
    this.shut();
    for (const line of this.lines) line.el.remove();
    this.lines.length = 0;
  }

  /** Shows the lines and the box, or hides them all: there is chat only in a room of friends. */
  setShown(shown: boolean): void {
    this.root.style.display = shown ? '' : 'none';
    if (!shown) this.shut();
  }
}
