// The opening of a match as it is played: a few seconds between pressing Play on a match against bots and taking
// control. The camera sweeps over the map, comes down in front of the player's team at their gate while both teams
// are named, and dives into the player's eye (intro.ts). The rules wait meanwhile. Online the match runs on the
// server and waits for nobody, so there is none there.

import type * as THREE from 'three';
import type { GameAudio } from '../audio/audio';
import { type CardKeeping, myCard } from '../card/choice';
import type { Input } from '../input';
import type { Now } from '../match/now';
import { type Seat, Session } from '../match/session';
import { GAME_CARDS } from '../menu/cards';
import type { Actors } from '../render/actors';
import { type Settings, verticalFov, widestOf } from '../settings';
import type { MatchIntro } from './intro';
import type { IntroHero, IntroOverlay } from './overlay';
import { planFor } from './shots';
import { seenSight } from './sight';

/** What the opening needs of the game around it. */
export interface OpeningHost {
  readonly intro: Pick<MatchIntro, 'active' | 'elapsed' | 'onBeat' | 'start' | 'stop' | 'skip' | 'update'> & { readonly overlay: Pick<IntroOverlay, 'fit'> };
  readonly settings: Settings;
  readonly builds: CardKeeping['builds'];
  readonly input: Pick<Input, 'yaw' | 'pitch' | 'setView'>;
  readonly audio: Pick<GameAudio, 'play'>;
  /** The picture: its size, its camera, and how far its field of view is from the one the game plays at. */
  readonly gfx: { readonly width: number; readonly height: number; readonly camera: THREE.PerspectiveCamera; fovOffset: number };
  /** The heroes' bodies in the sitting under way. */
  readonly actors: Pick<Actors, 'emote' | 'endEmote'>;
  /** Which map's world is shown. */
  readonly worldShown: string;
  /** True while a hero's trial is under way in the sitting, which opens with no sweep. */
  readonly trialHere: boolean;
  /** The title a seat carries under its name, if it has one. */
  titleOf(seat: Seat): { title?: string };
  /** The opening was played to its end and the player has control: the display comes up, and the match is told. */
  played(): void;
}

export class Opening {
  /** Which way the eye looks when the opening began, which it looks again when play begins. */
  private look = { yaw: 0, pitch: 0 };
  /** Each hero of the player's team strikes their own gesture in turn as the teams are named. */
  private gestures: Array<{ unit: number; at: number; done: boolean }> = [];

  constructor(
    private readonly now: Now,
    private readonly host: OpeningHost,
  ) {
    const { intro, audio } = host;
    intro.onBeat = (beat) => {
      if (beat === 'sweep') audio.play('intro.sweep', null);
      if (beat !== 'versus') return;
      audio.play('intro.versus', null);
      // The player's team strike their gestures in turn along the row, the player last, as the camera closes in on them.
      const { session } = this.now;
      const me = session.me.unit.pos;
      const row = session.seats
        .filter((s) => s.team === session.me.team)
        .sort((a, b) => Math.hypot(a.unit.pos.x - me.x, a.unit.pos.z - me.z) - Math.hypot(b.unit.pos.x - me.x, b.unit.pos.z - me.z));
      this.gestures = row.reverse().map((s, i) => ({ unit: s.unit.id, at: intro.elapsed + 0.1 + i * 0.22, done: false }));
    };
    // Any key or click skips the opening; Esc opens the menu over it instead, which ends it.
    document.addEventListener('keydown', (event) => {
      if (this.now.running && intro.active && event.code !== 'Escape') intro.skip();
    });
    document.addEventListener('mousedown', () => {
      if (this.now.running && intro.active) intro.skip();
    });
  }

  /** True if the sitting about to be played in opens with a sweep: a match against bots, not yet begun. */
  wanted(): boolean {
    const { session, online } = this.now;
    return (
      this.host.settings.intro && online === null && session instanceof Session && session.mode === 'skirmish' && session.ticksPlayed === 0 && !this.host.trialHere &&
      // In the Gauntlet only a run's first bout opens with the sweep: the herald names each foe after it.
      (session.config.gauntlet?.bout ?? 1) === 1
    );
  }

  start(): void {
    const { host } = this;
    const { session } = this.now;
    const { gfx, settings, input } = host;
    const me = session.me, team = me.team;
    const ours = session.seats.filter((s) => s.team === team);
    const plan = planFor(
      host.worldShown,
      team,
      ours.map((s) => ({ pos: s.unit.pos, yaw: s.unit.yaw })),
      { pos: me.unit.pos, yaw: me.unit.yaw },
      // As wide as the picture shows: past the widest the Wide view setting allows, it shows less up and down instead.
      Math.min(gfx.width / gfx.height, widestOf(settings.wideView)),
      seenSight(session.map.pieces),
    );
    // Heroes stand on the ground at their gates from the start, though the rules only say so after their first step.
    for (const s of session.seats) if (s.unit.alive) s.unit.grounded = true;
    const heroOf = (s: Seat): IntroHero => ({ hero: s.hero, body: s.body, name: s.name, you: s === me, ...host.titleOf(s) });
    const card = GAME_CARDS[(session as Session).game ?? 'skirmish'];
    host.intro.start(plan, {
      kind: card.name,
      map: session.map.name,
      line: card.line,
      ours: ours.map(heroOf),
      theirs: session.seats.filter((s) => s.team !== team).map(heroOf),
      card: myCard({ settings, builds: host.builds }),
    });
    this.look = { yaw: input.yaw, pitch: input.pitch };
    this.gestures = [];
  }

  /** The opening is over: played to its end, or cut short by the menu or a new sitting. */
  end(finished: boolean): void {
    const { host } = this;
    const { session } = this.now;
    if (host.intro.active) host.intro.stop();
    for (const s of session.seats) if (s.team === session.me.team) host.actors.endEmote(s.unit.id);
    this.gestures = [];
    host.input.setView(this.look.yaw, this.look.pitch);
    if (!finished || !this.now.running) return;
    host.played();
  }

  /** Locked initial yaw/pitch captured at opening start so shoulderView.update() uses the exact post-dive view. */
  get lockedLook(): Readonly<{ yaw: number; pitch: number }> {
    return this.look;
  }

  /** Locks player input view to the opening's saved look before `shoulderView.update()` runs on each intro frame. */
  lockView(): void {
    this.host.input.setView(this.look.yaw, this.look.pitch);
  }

  /**
   * Each frame of an opening under way: it takes the camera, and gives it back in the player's active camera (`eye`,
   * either `mid` OTS or `eye` FPS) as play begins. `targetFov` defaults to `verticalFov(settings.fov)`.
   */
  frame(dt: number, eye: { x: number; y: number; z: number }, targetFov?: number): void {
    const { host, look } = this;
    const { intro, gfx, settings } = host;
    this.lockView();
    intro.overlay.fit(gfx.width, gfx.height, settings.hudWidth);
    const baseFov = verticalFov(settings.fov);
    const endFov = targetFov ?? baseFov;
    const opening = intro.update(dt, gfx.camera, { x: eye.x, y: eye.y, z: eye.z, yaw: look.yaw, pitch: look.pitch, fov: endFov });
    if (opening !== null) gfx.fovOffset = opening - baseFov;
    else this.end(true);
    for (const g of this.gestures) {
      if (g.done || intro.elapsed < g.at) continue;
      g.done = true;
      host.actors.emote(g.unit, 'own');
    }
  }
}
