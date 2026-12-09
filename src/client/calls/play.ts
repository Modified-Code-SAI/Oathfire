// Team calls as a match plays them. The call wheel and pings speak to the player's own team only: shown in the
// calls list, marked over the caller's head or on the spot pointed at, and said in the caller's voice (team.ts,
// view.ts). Online the server passes them on to the rest of the team; in a match played here the bots on the
// player's team take the player's calls as asked, and make calls of their own.

import * as THREE from 'three';
import { type CallId, CallLimiter } from '../../sim/calls';
import { DT, given, heroName } from '../../sim/data';
import { placeAt, placeWords } from '../../sim/places';
import type { SimEvent } from '../../sim/types';
import type { GameAudio } from '../audio/audio';
import type { Hud } from '../hud/hud';
import type { Now } from '../match/now';
import type { OnlineSession } from '../match/online';
import { type Seat, Session, type Sitting } from '../match/session';
import { BotChatter, CALL_SHOWN, type CallScene, PING_REACH, type PingFoe, type PlayerSight, WHEEL, callLine, callText, pingAim, wheelLabel, wheelPick } from './team';
import { type CallsView, callIcon } from './view';

type P = { x: number; y: number; z: number };

/** What goes with a call: the spot or the foe pointed at, and how far along the caller's ultimate is. */
export interface CallWith {
  at?: P | null;
  unit?: number | null;
  charge?: number | null;
}

/** What the team calls need of the game around them. */
export interface CallsHost {
  readonly view: Pick<CallsView, 'say' | 'mark' | 'setWheel' | 'clear'>;
  readonly hud: Pick<Hud, 'tagCall'>;
  readonly audio: Pick<GameAudio, 'callTone' | 'speak'>;
  /** The camera the picture is drawn from: where the player's eye is, and which way it looks. */
  readonly camera: Pick<THREE.Camera, 'getWorldPosition' | 'getWorldDirection'>;
  /** The caller's hero says it with an arm too (render/callMoves.ts), where heroes are drawn. */
  readonly gesture?: (unit: number, call: CallId) => void;
}

export class TeamCalls {
  /** Keeps the player's own calls within what the server allows, so none is shown that the team never gets. */
  private limiter = new CallLimiter();
  /** The calls of the bots on the player's team, in a match played here. */
  private chatter: BotChatter | null = null;
  private readonly eyeAt = new THREE.Vector3();
  private readonly eyeDir = new THREE.Vector3();

  constructor(
    private readonly now: Now,
    private readonly host: CallsHost,
  ) {}

  /** True while calls can be made: playing a match, where there is a team to call to. */
  readonly callable = (): boolean => this.now.running && !this.now.resultShown && this.now.session.mode !== 'practice';

  private scene(): CallScene {
    const { session } = this.now;
    return { objective: session.objective, team: session.me.team };
  }

  /** The named place a point is in, as words in a call: "our Ridge", "the Gallery". */
  calledPlace(at: P | null | undefined): string | null {
    const { session } = this.now;
    const place = at ? placeAt(session.map.places, at.x, at.y, at.z) : null;
    return place ? placeWords(place, session.me.team) : null;
  }

  /** The sitting under way is let go of: its calls are taken off the screen. */
  reset(): void {
    this.host.view.clear();
    this.limiter = new CallLimiter();
  }

  /** A sitting is taken up. The bots on the player's team speak up in a match played here; online, people make their own calls. */
  sittingBegan(next: Sitting): void {
    this.chatter = next instanceof Session && next.config.mode !== 'practice' ? new BotChatter(next.seats, next.me.team) : null;
  }

  /** A call made by someone on the player's team, the player included: listed, marked and said. */
  heard(seat: Seat, call: CallId, o: CallWith = {}): void {
    const { host } = this;
    const { session } = this.now;
    const own = seat === session.me;
    const foeSeat = o.unit === null || o.unit === undefined ? undefined : session.seatOf(o.unit);
    const foe = foeSeat && foeSeat.team !== seat.team ? given(heroName(foeSeat.hero, foeSeat.body)) : null;
    host.view.say({ name: own ? 'You' : seat.name, hero: seat.hero, body: seat.body, call, text: callText(call, this.scene(), { charge: o.charge, foe, where: call === 'enemy' || call === 'here' ? this.calledPlace(o.at) : null }), own });
    if (o.at && (call === 'here' || call === 'enemy')) {
      const label = call === 'enemy' ? foe ?? 'Enemy' : own ? 'You' : given(seat.name);
      host.view.mark(`${seat.index}:${call}`, call, o.at, label, own, CALL_SHOWN[call]);
    }
    if (!own) host.hud.tagCall(seat.unit.id, callIcon(call), call, CALL_SHOWN.head);
    host.gesture?.(seat.unit.id, call);
    host.audio.callTone(call === 'enemy' ? 'foe' : call === 'here' ? 'spot' : 'word');
    host.audio.speak(seat.unit.id, seat.hero, seat.body, callLine(call, o.charge ?? null), null, { gain: own ? 0.9 : 0.8, delay: 0.06, side: own ? 'own' : 'ally' });
  }

  /**
   * The player makes a call: to their own screen at once, and to the rest of the team: online through the server,
   * here to the bots on the player's team, who take it as asked.
   */
  make(call: CallId, at: P | null = null, unit: number | null = null): void {
    if (!this.callable() || !this.limiter.allow(call, performance.now() / 1000)) return;
    const { session, online, heroState } = this.now;
    const charge = call === 'ult' ? Math.floor(heroState.ult) : null;
    this.heard(session.me, call, { at, unit, charge });
    if (online) online.net.call(call, at, unit);
    else if (session instanceof Session) session.teamCall(session.me, call, at, unit);
  }

  /** The call wheel is opened, or let go at `at` from its middle: the call it was let go over is made. */
  readonly wheel = (open: boolean, at: { x: number; y: number } | null): void => {
    const { view } = this.host;
    if (!open) {
      view.setWheel(null);
      const call = at ? wheelPick(at.x, at.y) : null;
      if (call) this.make(call);
      return;
    }
    const scene = this.scene();
    view.setWheel(Object.fromEntries(WHEEL.map((call) => [call, wheelLabel(call, scene)])) as Record<(typeof WHEEL)[number], string>);
  };

  /** What the player sees, for the bots on their team to point out the foes they cannot. Nothing while they are down. */
  private sight(): PlayerSight | undefined {
    const { hero, sim, session } = this.now;
    if (!hero.alive) return undefined;
    const { eyeAt, eyeDir } = this;
    this.host.camera.getWorldPosition(eyeAt);
    this.host.camera.getWorldDirection(eyeDir);
    const eye = { x: eyeAt.x, y: eyeAt.y, z: eyeAt.z };
    return {
      eye,
      look: { x: eyeDir.x, y: eyeDir.y, z: eyeDir.z },
      clear: (to) => sim.collision.lineOfSight(eye, to),
      sighted: (i) => {
        const foe = (session as Session).seats[i]?.bot?.sighted;
        if (!foe || sim.isStealthed(foe)) return null;
        return {
          id: foe.id,
          at: { x: foe.pos.x, y: foe.pos.y + foe.height * 0.55, z: foe.pos.z },
          // Marked over their head and name, as a ping of the player's own.
          mark: { x: foe.pos.x, y: foe.pos.y + foe.height + 1.4, z: foe.pos.z },
        };
      },
    };
  }

  /** A ping marks the foe under the crosshair, or failing that the spot it rests on. Nothing at the sky. */
  readonly ping = (): void => {
    const { hero, sim, session } = this.now;
    if (!this.callable() || !hero.alive) return;
    const { eyeAt, eyeDir } = this;
    this.host.camera.getWorldPosition(eyeAt);
    this.host.camera.getWorldDirection(eyeDir);
    const eye = { x: eyeAt.x, y: eyeAt.y, z: eyeAt.z }, dir = { x: eyeDir.x, y: eyeDir.y, z: eyeDir.z };
    const foes: PingFoe[] = [];
    for (const seat of session.seats) {
      const u = seat.unit;
      if (seat.team === session.me.team || !u.alive || sim.isStealthed(u)) continue;
      foes.push({ id: u.id, at: { x: u.pos.x, y: u.pos.y + u.height * 0.55, z: u.pos.z } });
    }
    const wall = sim.collision.raycast(eye, dir, PING_REACH);
    const aim = pingAim(eye, dir, wall ? wall.distance : null, foes);
    if (!aim) return;
    if (aim.call === 'here') {
      this.make('here', aim.at);
      return;
    }
    // A foe is marked over their head and name, where it hides nothing.
    const u = session.seatOf(aim.unit)!.unit;
    this.make('enemy', { x: u.pos.x, y: u.pos.y + u.height + 1.4, z: u.pos.z }, aim.unit);
  };

  /** Each tick of a match played here: the bots on the player's team answer the player's calls, and make their own. */
  stepped(events: readonly SimEvent[]): void {
    const { chatter } = this;
    const session = this.now.session as Session;
    if (!chatter || session.over) return;
    const team = session.me.team;
    for (const ev of events) if (ev.type === 'heal' && session.creditTo(ev.source) === session.me) chatter.healed(session.seats, ev.target, ev.amount, team);
    // A bot answering the player's call says so, and the rest hold their tongues for a moment after.
    for (const reply of session.takeReplies()) {
      this.heard(reply.seat, reply.call);
      chatter.spoke();
    }
    const said = chatter.step(DT, session.seats, team, this.sight());
    const seat = said ? session.seats[said.seat] : undefined;
    if (said && seat) this.heard(seat, said.call, { charge: said.charge ?? null, at: said.at ?? null, unit: said.unit ?? null });
  }

  /** Team mates' calls in a match on a server, as it passed them on. */
  passedOn(room: OnlineSession): void {
    for (const c of room.takeCalls()) {
      const seat = room.seatAt(c.seat);
      if (seat && seat !== room.me && seat.team === room.me.team) this.heard(seat, c.call, { at: c.at ?? null, unit: c.unit ?? null, charge: c.charge ?? null });
    }
  }
}
