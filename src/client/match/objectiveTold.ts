// How an objective match is told to the player: each turn of it as a line across the screen with a sound and the
// announcer's word (`announce`), and the objective as it stands in the few words and the one bar at the top of the
// screen (`describe`). Ember Run, Stronghold and Signal Fires each have their own words for the same view.

import { TICK_RATE } from '../../sim/data';
import { EMBER_RUN, type ObjectiveEvent, type ObjectiveView, homeFires } from '../../sim/modes';
import type { Unit } from '../../sim/types';
import { type AnnouncerLine, type FirePlace, newsLine } from '../audio/announcer';
import type { GameAudio } from '../audio/audio';
import type { SoundName } from '../audio/recipes';
import { countAt } from '../hud/cues';
import type { FireMark, Hud, ObjectiveFrame } from '../hud/hud';
import type { WorldView } from '../world';
import type { Sitting } from './session';

/** What the telling needs of the game around it. */
export interface ObjectiveHost {
  /** The sitting under way, the world it is played in, and the player's hero. */
  readonly session: Sitting;
  readonly sim: WorldView;
  readonly hero: Unit;
  readonly hud: Pick<Hud, 'herald'>;
  readonly audio: Pick<GameAudio, 'play'>;
  /** Asks the announcer for a line, if there is an announcer to say it. */
  say(line: AnnouncerLine | null): void;
  /** The name of the place a spot is in, as the player's team calls it, or null where the map names none. */
  calledPlace(at: { x: number; y: number; z: number } | null | undefined): string | null;
}

/** True while a hero stands within `radius` of a spot, on its level. */
export const standsAt = (hero: Unit, pos: { x: number; y: number; z: number }, radius: number): boolean =>
  hero.pos.y - pos.y < 3.2 && pos.y - hero.pos.y < 1.6 && Math.hypot(hero.pos.x - pos.x, hero.pos.z - pos.z) <= radius;

/**
 * The objective's news in one frame is heard as one sound, the weightiest of what came together (the third fire lit
 * and the blaze it makes): a point over the start of a round or overtime, over anything else.
 */
const NEWS_WEIGHT: Partial<Record<SoundName, number>> = { 'objective.won': 3, 'objective.lost': 3, 'objective.round': 2, 'objective.overtime': 2 };

export class ObjectiveTold {
  /** The frame handed to the display, and the marks and spots in it, kept from frame to frame so none is made anew. */
  private readonly frame: ObjectiveFrame = { what: '', note: '', progress: 0, side: 'none', contested: false, seconds: null, overtime: false, at: null, next: null, here: null, fires: null };
  private readonly fireMarks: FireMark[] = [];
  private readonly here: [number, number] = [0, 0];
  private readonly objectiveAt = { x: 0, y: 0, z: 0 };
  private readonly objectiveNext = { x: 0, y: 0, z: 0 };
  private readonly hidden = (u: Unit): boolean => this.host.sim.isStealthed(u);

  /** The sound for the news of this frame so far. */
  private heardNews: { name: SoundName; gain: number } | null = null;
  /** Signal Fires: which fire is by each team's gate, as places in the view's list, for the map being played. */
  private firesFor: { map: string; homes: [number, number] } | null = null;

  constructor(private readonly host: ObjectiveHost) {}

  private newsSound(name: SoundName, gain = 1): void {
    if (!this.heardNews || (NEWS_WEIGHT[name] ?? 1) > (NEWS_WEIGHT[this.heardNews.name] ?? 1)) this.heardNews = { name, gain };
  }

  /** Plays the one sound for the news since it was last called, if there was any. */
  soundNews(): void {
    if (this.heardNews) this.host.audio.play(this.heardNews.name, null, { gain: this.heardNews.gain });
    this.heardNews = null;
  }

  /** Tells the player of a turn in an objective match: a line across the screen, a sound to go with it, and the announcer's word. */
  announce(news: ObjectiveEvent): void {
    const { session, hud } = this.host;
    const view = session.objective;
    if (!view) return;
    const mine = session.me.team;
    const ours = 'team' in news && news.team === mine;
    switch (news.type) {
      case 'roundStart':
        if (view.mode === 'stronghold') hud.herald('Stronghold', 'Hold the lit ring');
        else if (view.mode === 'signalFires') hud.herald('Signal Fires', 'Light the three fires, and keep them burning');
        else hud.herald(news.round === 1 ? 'Ember Run' : `Round ${news.round}`, 'Light the shrine in the middle');
        this.newsSound('objective.round');
        break;
      case 'ringTaken':
        // In Stronghold the ring changes hands all the time; the bar at the top says whose it is.
        if (view.mode !== 'emberRun') break;
        if (ours) hud.herald('The shrine is lit', 'Your team scores. Push the cart to their gate!', 'friend');
        else hud.herald('The enemy lit the shrine', 'They score. Stop the cart!', 'foe');
        this.newsSound(ours ? 'objective.won' : 'objective.lost');
        break;
      case 'cartHome':
        if (ours) hud.herald('The cart is home', 'Your team scores', 'friend');
        else hud.herald('The cart reached your gate', 'The enemy scores', 'foe');
        this.newsSound(ours ? 'objective.won' : 'objective.lost');
        break;
      case 'cartHeld':
        if (ours) hud.herald('The cart is held', news.scored ? 'Your team scores' : 'No point for it: the last one has to be taken', 'friend');
        else hud.herald('Time is up', news.scored ? 'The enemy held the cart, and scores' : 'The enemy held the cart', 'foe');
        this.newsSound(ours ? (news.scored ? 'objective.won' : 'objective.ours') : news.scored ? 'objective.lost' : 'objective.theirs');
        break;
      case 'campOpen':
        if (ours) hud.herald('Forward camp', 'The cart is halfway: your fallen now come back by the shrine', 'friend');
        else hud.herald('The enemy has a forward camp', 'Their fallen now come back by the shrine', 'foe');
        this.newsSound(ours ? 'objective.ours' : 'objective.theirs', 0.75);
        break;
      case 'campClosed':
        if (ours) hud.herald('The camp is lost', 'The cart rolled back: you come back at your gate again', 'foe');
        else hud.herald('Their camp is struck', 'The cart rolled back: they come back at their gate again', 'friend');
        this.newsSound(ours ? 'objective.theirs' : 'objective.ours', 0.75);
        break;
      case 'overtime': {
        // Ember Run's is the cart's; the others' the match's, kept going by the team behind.
        const behind = view.score[mine]! < view.score[1 - mine]!;
        hud.herald('Overtime', view.mode === 'emberRun' ? (view.cart?.team === mine ? 'Stay by the cart!' : 'Clear them off the cart!')
          : view.mode === 'stronghold' ? (behind ? 'Stay in the ring to turn it!' : 'Clear them out of the ring!')
          : behind ? 'Keep at the fire to turn it!' : 'Drive them off the fires!');
        this.newsSound('objective.overtime');
        break;
      }
      case 'suddenDeath':
        hud.herald('Sudden death', view.mode === 'emberRun' ? 'Level on time: whoever lights the shrine wins' : 'Level on time: the next point wins');
        this.newsSound('objective.overtime');
        break;
      case 'shrineFlare':
        hud.herald('The shrine flares', 'Outnumber them in the ring to light it');
        this.host.audio.play('zone.sunward', null, { gain: 0.6, rate: 0.9 });
        break;
      case 'ringSoon': {
        // Named from the map's own list, so that online it does not wait on the view that says where.
        const next = session.map.objective?.holds[news.index];
        const to = next ? this.host.calledPlace(next.pos) : null;
        hud.herald('The ring moves soon', to ? `Next: ${to}` : 'Watch for the next one');
        this.newsSound('objective.ring', 0.6);
        break;
      }
      case 'ringMoved': {
        const to = view.ring ? this.host.calledPlace(view.ring.pos) : null;
        hud.herald('The ring moves', to ? `A new ring is being lit at ${to}` : 'A new ring is being lit');
        this.newsSound('objective.ring');
        break;
      }
      case 'fireLit': {
        const name = this.fireName(news.index, mine);
        if (ours) hud.herald(`${name} is yours`, 'It scores for your team while it burns', 'friend');
        else hud.herald(`The enemy lit ${name.toLowerCase()}`, 'Stand in its ring to put it out', 'foe');
        this.newsSound(ours ? 'objective.ours' : 'objective.theirs', 0.85);
        break;
      }
      case 'fireOut':
        // Your own fire going out is told; putting out theirs is told by the bar, and by the lighting that follows.
        if (ours) {
          hud.herald(`${this.fireName(news.index, mine)} is out`, 'The enemy put it out. Light it again!', 'foe');
          this.newsSound('objective.theirs', 0.85);
        }
        break;
      case 'blaze':
        if (ours) hud.herald('Blaze!', 'All three fires are yours: double points', 'friend');
        else hud.herald('The enemy blazes', 'They hold all three fires. Take one back!', 'foe');
        this.newsSound(ours ? 'objective.won' : 'objective.lost');
        break;
      default:
        break;
    }
    this.host.say(newsLine(news, view, mine, (index) => this.firePlace(index, mine)));
  }


  private fireHomes(): [number, number] {
    const { session } = this.host;
    const def = session.map.objective;
    if (!def) return [1, 2];
    if (this.firesFor?.map !== session.map.id) this.firesFor = { map: session.map.id, homes: homeFires(def) };
    return this.firesFor.homes;
  }

  /** Where a signal fire stands as the player knows it: by their own gate, in the middle, or by the enemy's. */
  private firePlace(index: number, mine: number): FirePlace {
    const homes = this.fireHomes();
    return index === homes[mine as 0 | 1] ? 'near' : index === homes[(1 - mine) as 0 | 1] ? 'far' : 'middle';
  }

  /** A signal fire's name as the player knows it. */
  private fireName(index: number, mine: number): string {
    return `The ${this.firePlace(index, mine)} fire`;
  }

  /** Puts an objective mode into the few words and the one bar at the top of the screen. */
  describe(view: ObjectiveView, mine: number): ObjectiveFrame {
    const { sim, hero } = this.host;
    const { fireMarks, objectiveAt, objectiveNext, here, hidden } = this;
    const o = this.frame;
    const sideOf = (team: number): 'friend' | 'foe' | 'none' => (team < 0 ? 'none' : team === mine ? 'friend' : 'foe');
    const ring = view.ring, cart = view.cart;
    o.contested = false;
    o.overtime = view.overtime;
    o.seconds = view.clock >= 0 ? view.clock / TICK_RATE : null;
    o.at = null;
    o.next = null;
    o.here = null;
    o.fires = null;
    const point = (p: { x: number; y: number; z: number }, lift: number): void => {
      objectiveAt.x = p.x;
      objectiveAt.y = p.y + lift;
      objectiveAt.z = p.z;
      o.at = objectiveAt;
    };
    if (view.fires) {
      const fires = view.fires;
      const homes = this.fireHomes();
      const near = homes[mine as 0 | 1], far = homes[(1 - mine) as 0 | 1];
      // Nearest the player's gate on the left, the middle, the far one on the right.
      const order = [near, ...fires.map((_, i) => i).filter((i) => i !== near && i !== far), far];
      fireMarks.length = order.length;
      let standing = -1, ours = 0, theirs = 0;
      for (let k = 0; k < order.length; k++) {
        const i = order[k]!, f = fires[i]!;
        const you = hero.alive && standing < 0 && standsAt(hero, f.pos, f.radius);
        if (you) standing = i;
        if (f.owner === mine) ours++;
        else if (f.owner >= 0) theirs++;
        const mark = fireMarks[k] ?? (fireMarks[k] = { owner: 'none', leader: 'none', progress: 0, contested: false, you: false, label: '' });
        mark.owner = sideOf(f.owner);
        mark.leader = sideOf(f.owner >= 0 ? f.owner : f.leader);
        mark.progress = f.progress;
        mark.contested = f.contested;
        mark.you = you;
        mark.label = i === near ? 'Near' : i === far ? 'Far' : 'Middle';
      }
      o.fires = fireMarks;
      if (standing >= 0) {
        const f = fires[standing]!;
        o.progress = f.progress;
        o.side = sideOf(f.owner >= 0 ? f.owner : f.leader);
        o.contested = f.contested;
        o.here = countAt(sim.units, f.pos, f.radius, mine, hidden, here);
        point(f.pos, 4.6);
        o.what = f.owner === mine ? 'Keep your fire' : f.owner >= 0 ? 'Put out their fire' : 'Light the fire';
        o.note = f.contested ? 'Both teams are in the ring'
          : f.owner === mine ? (f.progress < 1 ? 'Burning back up' : 'It burns for your team. Go and take another!')
          : f.owner >= 0 ? 'Stay in the ring until it goes out'
          : f.leader === mine || f.progress === 0 ? 'Your team is lighting it' : 'Scattering their kindling first';
      } else {
        o.what = view.sudden ? 'Sudden death' : 'Hold the fires';
        o.progress = ours / fires.length;
        o.side = ours > 0 ? 'friend' : 'none';
        o.note = view.sudden ? 'Level on time: the next point wins'
          : view.overtime ? (view.score[mine]! < view.score[1 - mine]! ? 'Keep at a fire not yours, or the match ends' : 'Drive them off the fires to win')
          : ours === fires.length ? 'Blaze! All three are yours: double points'
          : theirs === fires.length ? 'The enemy holds every fire. Take one back!'
          : `Your team holds ${ours}, the enemy ${theirs}`;
        // The way to the fire that most wants the player: one of theirs being taken, else the nearest not theirs.
        let best = -1, bestScore = Infinity;
        for (let i = 0; i < fires.length; i++) {
          const f = fires[i]!;
          const d = Math.hypot(f.pos.x - hero.pos.x, f.pos.z - hero.pos.z);
          const threatened = f.owner === mine && (f.progress < 1 || f.inside[(1 - mine) as 0 | 1]! > 0);
          const score = f.owner === mine ? (threatened ? d * 0.5 : Infinity) : d;
          if (score < bestScore) {
            bestScore = score;
            best = i;
          }
        }
        if (best >= 0) point(fires[best]!.pos, 4.6);
      }
      return o;
    }
    if (view.phase === 'march' && cart) {
      const pushing = cart.team === mine;
      o.progress = cart.along / cart.length;
      o.side = sideOf(cart.team);
      o.contested = cart.blocked && cart.pushers > 0;
      o.here = countAt(sim.units, cart.pos, EMBER_RUN.cartReach, mine, hidden, here);
      point(cart.pos, 3);
      if (pushing) {
        o.what = 'Push the cart';
        o.note = cart.blocked
          ? cart.rolling > 0 ? 'Held up, but you are more: it creeps on' : cart.pushers > 0 ? 'An enemy is holding it back' : 'The enemy stands at the cart. Drive them off!'
          : cart.pushers === 0 ? (cart.rolling < 0 ? 'It is rolling back. Stand by it!' : 'Stand by the cart to push it')
          : cart.pushers >= EMBER_RUN.cartSpeed.length ? 'Rolling at full speed' : 'Rolling. More of you push it faster';
      } else {
        o.what = 'Stop the cart';
        o.note = cart.blocked
          ? cart.rolling > 0 ? 'They are more at the cart: it creeps on' : 'Your team is holding it'
          : cart.pushers > 0 ? 'It is rolling. Stand by it to stop it!' : 'Hold them off until the clock runs out';
      }
    } else if (view.phase === 'rest') {
      o.what = view.mode === 'stronghold' ? 'The ring moves' : 'Next round';
      const to = view.mode === 'stronghold' && ring ? this.host.calledPlace(ring.pos) : null;
      o.note = view.mode === 'stronghold' ? (to ? `Get to the new ring at ${to}` : 'Get to the new ring') : 'Everyone goes back to their gate';
      o.progress = 0;
      o.side = 'none';
      if (view.mode === 'stronghold' && ring) point(ring.pos, 3.6);
    } else if (ring) {
      const inside = ring.inside[mine as 0 | 1], others = ring.inside[(1 - mine) as 0 | 1];
      o.contested = ring.contested;
      o.here = countAt(sim.units, ring.pos, ring.radius, mine, hidden, here);
      point(ring.pos, view.mode === 'emberRun' ? 5 : 3.6);
      if (view.mode === 'emberRun') {
        // Level on time, whoever lights it wins.
        o.what = view.sudden ? 'Sudden death' : 'Light the shrine';
        o.progress = ring.progress;
        o.side = sideOf(ring.leader);
        // Once it flares, more heroes in the ring than the other team light it even with both there.
        o.note = ring.contested && view.flare ? (inside > others ? 'You outnumber them: lighting it' : inside < others ? 'They outnumber you. Get more in the ring!' : 'Even numbers: outnumber them to light it')
          : ring.contested ? 'Both teams are in the ring'
          : inside > 0 ? (ring.leader === mine || ring.progress === 0 ? 'Your team is lighting it' : 'Putting out their fire')
          : others > 0 ? 'The enemy is lighting it. Get in the ring!'
          : view.sudden ? 'Light the shrine to win' : 'Stand in the ring to light it';
      } else {
        o.what = view.sudden ? 'Sudden death' : 'Hold the ring';
        o.progress = ring.owner >= 0 ? 1 : 0;
        o.side = sideOf(ring.owner);
        // In its last seconds, where it goes next, and a mark pointing there.
        const next = view.next && !view.overtime ? view.next : null;
        if (next) {
          // Lower than the ring's own mark, so that close by it stays in sight rather than going to the top edge.
          objectiveNext.x = next.pos.x;
          objectiveNext.y = next.pos.y + 1.5;
          objectiveNext.z = next.pos.z;
          o.next = objectiveNext;
        }
        const soon = next ? this.host.calledPlace(next.pos) : null;
        o.note = view.sudden ? 'Level on time: the next point wins'
          : view.overtime ? (view.score[mine]! < view.score[1 - mine]! ? 'Stay in the ring, or the match ends' : 'Clear them out of the ring to win')
          : next ? (soon ? `Next ring: ${soon}` : 'The ring moves soon')
          : ring.contested ? 'Both teams are in the ring'
          : ring.owner === mine ? (inside > 0 ? 'Your team holds it' : 'It is yours, but only pays while you stand in it')
          : ring.owner >= 0 ? 'The enemy holds it. Take it back!'
          : 'Stand in the ring to score';
      }
    }
    return o;
  }
}
