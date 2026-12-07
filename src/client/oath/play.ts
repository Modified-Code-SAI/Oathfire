// The oaths as a match shows them: each hero's meter moved on as they play (oath.ts), and what catches fire or
// goes out told with flame, sound and the announcer. The player's own rings their portrait beside their health
// (medal.ts); whoever's burns is wreathed in flame in the world (flames.ts).

import type * as THREE from 'three';
import type { AnnouncerLine } from '../audio/announcer';
import type { GameAudio } from '../audio/audio';
import { HERO_COLORS } from '../hud/icons';
import type { ImpactHud } from '../hud/impact';
import type { Input } from '../input';
import type { MatchIntro } from '../intro/intro';
import type { Now } from '../match/now';
import type { Seat } from '../match/session';
import type { Actors } from '../render/actors';
import type { Burner, OathFlames } from './flames';
import type { OathMedal } from './medal';
import { type OathNews, type Oaths, presence } from './oath';

/** What the telling of the oaths needs of the game around it. */
export interface OathHost {
  readonly oaths: Pick<Oaths, 'reset' | 'fell' | 'step' | 'of' | 'lit'>;
  readonly medal: Pick<OathMedal, 'ignite' | 'douse' | 'clear' | 'update'>;
  readonly flames: Pick<OathFlames, 'ignite' | 'own' | 'update'>;
  readonly audio: Pick<GameAudio, 'play'>;
  readonly impactHud: Pick<ImpactHud, 'tally'>;
  readonly intro: Pick<MatchIntro, 'active'>;
  readonly input: Pick<Input, 'yaw'>;
  readonly camera: { readonly position: THREE.Vector3 };
  /** The heroes' bodies in the sitting under way. */
  readonly actors: Pick<Actors, 'shown'>;
  /** True while the picture is the player's own view: not a ride, a replay, the eye stood back, or a team mate watched. */
  readonly ownView: boolean;
  /** True while the sitting is a match the announcer calls, and so one that keeps oaths. */
  announced(): boolean;
  /** Asks the announcer for a line. */
  say(line: AnnouncerLine | null): void;
  /** A sudden flash at the edges of sight. */
  burst(color: THREE.ColorRepresentation, amount: number): void;
  /** True if a unit is the player's hero, or something of theirs. */
  byMe(unit: number | null): boolean;
}

export class OathTold {
  /** How strongly each burning hero's flames show, by unit: they flare up as an oath catches and die down as it goes out. */
  private readonly heat = new Map<number, number>();
  private readonly burners: Burner[] = [];
  /** Where a hero stands, for the oaths: at the thing fought over, or not. */
  private readonly at = (seat: Seat): 0 | 1 | 2 => presence(this.now.session.objective, seat.unit);

  constructor(
    private readonly now: Now,
    private readonly host: OathHost,
  ) {}

  /** A new match: every oath is cold. */
  reset(): void {
    this.host.oaths.reset();
    this.heat.clear();
    this.host.medal.clear();
  }

  /** Something happened to a hero's oath (oath.ts): told with flame, sound and the announcer. */
  private news(news: OathNews): void {
    const { host } = this;
    const { session, sim } = this.now;
    const seat = session.seats.find((s) => s.index === news.seat);
    if (!seat) return;
    const mine = seat === session.me;
    if (news.type === 'lit') {
      const u = seat.unit;
      if (mine) {
        host.medal.ignite();
        host.say(news.again ? 'oath.again' : 'oath.mine');
        host.audio.play('oath.lit', null, { great: true });
        host.burst(HERO_COLORS[seat.hero][0], 0.3);
      } else {
        if (seat.team !== session.me.team) host.say('oath.foe');
        if (host.actors.shown(u.id) && !sim.isStealthed(u)) {
          host.flames.ignite({ id: u.id, hero: seat.hero, x: u.pos.x, y: u.pos.y, z: u.pos.z, height: u.height, radius: u.radius, heat: 1 });
          host.audio.play('oath.near', u.pos);
        }
      }
    } else if (mine) {
      if (news.fell) host.medal.douse();
      else host.audio.play('oath.out', null);
    }
  }

  /** A hero falls: their oath goes out. A burning foe put down by the player is an oath broken, and is called. */
  fell(unit: number, killer: number | null): void {
    const { host } = this;
    const { session } = this.now;
    const seat = session.seatOf(unit);
    if (!seat || !host.announced()) return;
    const news = host.oaths.fell(seat);
    if (!news) return;
    this.news(news);
    if (seat.team !== session.me.team && host.byMe(killer)) {
      host.say('oath.broken');
      host.impactHud.tally('Oath broken');
      host.audio.play('oath.broken', null, { great: true, delay: 0.12 });
    }
  }

  /**
   * Each frame: every oath moved on and what caught fire or went out told; the player's portrait; and the flames on
   * every burning hero in the world, eased in and out, with the player's own embers drifting up past their eyes.
   */
  watch(dt: number, alpha: number): void {
    const { host, heat, burners } = this;
    const { session, sim, hero, entered } = this.now;
    const { oaths } = host;
    const kept = host.announced();
    if (kept) {
      const playing = entered && !host.intro.active && !session.over && dt > 0;
      for (const news of oaths.step(dt, session.seats, this.at, playing)) this.news(news);
    }
    host.medal.update(dt, oaths.of(session.me.index));
    if (dt <= 0) return;
    // The player sees their own fire from their eyes, unless the eye stands back to watch them emote.
    const eyes = hero.alive && host.ownView && !host.intro.active;
    burners.length = 0;
    for (const seat of session.seats) {
      const u = seat.unit;
      const want = kept && u.alive && oaths.lit(seat.index) ? 1 : 0;
      let h = heat.get(u.id) ?? 0;
      h += (want - h) * Math.min(1, dt * (want ? 4 : 2.5));
      if (want === 0 && h < 0.02) {
        heat.delete(u.id);
        continue;
      }
      heat.set(u.id, h);
      if (seat === session.me) {
        if (eyes) {
          host.flames.own(dt, seat.hero, h, host.camera.position, host.input.yaw);
          continue;
        }
      } else if (!host.actors.shown(u.id) || sim.isStealthed(u) || sim.isPhased(u)) continue;
      // A hero lying down or sunk away carries no flame.
      if (!u.alive) continue;
      burners.push({
        id: u.id,
        hero: seat.hero,
        x: u.prevPos.x + (u.pos.x - u.prevPos.x) * alpha,
        y: u.prevPos.y + (u.pos.y - u.prevPos.y) * alpha,
        z: u.prevPos.z + (u.pos.z - u.prevPos.z) * alpha,
        height: u.height,
        radius: u.radius,
        heat: h,
      });
    }
    host.flames.update(dt, burners, host.camera.position);
  }
}
