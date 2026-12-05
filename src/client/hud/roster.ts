// Both teams along the top of the screen in a match, beside the score: a face for every hero, the player's own
// edged in gold. A hero who is down is greyed, with the seconds until they are back over the face. A team mate's
// face has their health under it and glows gold while their ultimate is ready, so a team can see at a glance
// who is up, who is hurt and who can turn a fight. A foe's face says only whether they are up: their health and
// their ultimate are not the player's to know.

import { type Body, type HeroId, TICK_RATE } from '../../sim/data';
import { LOW_HEALTH } from './cues';
import { facePicture } from './icons';

/** One hero's face along the top. */
export interface RosterFace {
  /** The seat, which stays the same through the match even when its hero changes. */
  key: number;
  hero: HeroId;
  body: Body;
  /** On the player's own team. */
  friend: boolean;
  /** The player's own face. */
  you: boolean;
  /** Seconds until a hero who is down is back (rounded up when shown), -1 for down with no time to tell, null while up. */
  down: number | null;
  /** Share of health, for team mates only; null for a foe. */
  health: number | null;
  /** A team mate whose ultimate is ready. Always false for a foe. */
  ult: boolean;
}

/** What the roster needs of a seat: who plays it, and the unit that is them in the match. */
export interface RosterSeat {
  index: number;
  team: number;
  hero: HeroId;
  body: Body;
  unit: { alive: boolean; respawnTick: number; hp: number; maxHp: number; hero?: { ult: number } };
}

/**
 * The faces for both teams, in seat order, from the seats of a match. `me` is the player's own seat and `tickOf`
 * the tick a unit stands at (online, each unit is drawn a little behind the server's clock).
 */
export const rosterFaces = <S extends RosterSeat>(seats: readonly S[], me: S, tickOf: (unit: S['unit']) => number): RosterFace[] =>
  seats.map((seat) => {
    const u = seat.unit;
    const friend = seat.team === me.team;
    const down = u.alive ? null : u.respawnTick >= 0 ? Math.max(0, (u.respawnTick - tickOf(u)) / TICK_RATE) : -1;
    return {
      key: seat.index,
      hero: seat.hero,
      body: seat.body,
      friend,
      you: seat === me,
      down,
      health: friend ? (u.alive && u.maxHp > 0 ? Math.max(0, Math.min(1, u.hp / u.maxHp)) : 0) : null,
      ult: friend && u.alive && (u.hero?.ult ?? 0) >= 100,
    };
  });

/** What is written over a face that is down: whole seconds, never 0 while still down, or nothing with no time to tell. */
export const downText = (down: number | null): string => (down === null || down < 0 ? '' : `${Math.max(1, Math.ceil(down - 1e-6))}`);

/** One face as drawn, and what it last showed, so that a frame changes only what has changed. */
interface Drawn {
  el: HTMLElement;
  img: HTMLImageElement;
  count: HTMLElement;
  fill: HTMLElement;
  picture: string;
  state: string;
  health: number;
}

/** The row of faces for one team, drawn into `el`. */
export class RosterRow {
  private drawn: Drawn[] = [];
  private keys = '';

  constructor(private readonly el: HTMLElement) {}

  /** Shows these faces, or none. Cheap to call every frame. */
  show(faces: readonly RosterFace[]): void {
    const keys = faces.map((f) => f.key).join();
    if (keys !== this.keys) {
      this.keys = keys;
      this.el.textContent = '';
      this.drawn = faces.map(() => {
        const el = document.createElement('i');
        el.innerHTML = '<img alt="" draggable="false"><b></b><u><s></s></u>';
        this.el.appendChild(el);
        return { el, img: el.querySelector('img')!, count: el.querySelector('b')!, fill: el.querySelector('s')!, picture: '', state: '', health: -1 };
      });
    }
    faces.forEach((face, i) => {
      const d = this.drawn[i]!;
      const picture = facePicture(face.hero, face.body);
      if (picture !== d.picture) {
        d.picture = picture;
        d.img.src = picture;
      }
      // Health in steps of 2%, which is finer than the bar under a face can show. It turns red when low, as the player's own does.
      const health = face.health === null ? -1 : Math.round(face.health * 50) / 50;
      if (health !== d.health) {
        d.health = health;
        d.fill.style.transform = `scaleX(${Math.max(0, health)})`;
      }
      const hurt = face.down === null && health >= 0 && health < LOW_HEALTH;
      // Named apart from the display's own .ult and .hurt, which place the ultimate's dial and the red at the edges.
      const cls = `rf ${face.friend ? 'rf-friend' : 'rf-foe'}${face.you ? ' rf-you' : ''}${face.down !== null ? ' rf-down' : ''}${face.ult ? ' rf-ult' : ''}${hurt ? ' rf-hurt' : ''}`;
      const count = downText(face.down);
      const state = `${cls}|${count}`;
      if (state !== d.state) {
        d.state = state;
        d.el.className = cls;
        d.count.textContent = count;
      }
    });
  }
}
