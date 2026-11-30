// Decides every sound the game makes in answer to what happens in the rules.
//
// The game calls three things here and makes no other sound decisions of its own:
//   handle(ev, ctx)   once for every thing that happened in the rules, from every unit
//   tick(ctx)         after each tick of the rules (footsteps)
//   frame(ctx, dt)    every drawn frame (sounds that are held, such as the lance's charge)
//
// This first version makes the sounds the feel-and-look test had, for the player's own
// pyromancer. Other heroes, and bots around the player, are silent until their sounds are made.

import { DT, HERO_DATA } from '../../sim/data';
import type { Sim } from '../../sim/sim';
import type { SimEvent, Unit } from '../../sim/types';
import { surfaceUnderfoot } from '../render/world';
import type { GameAudio } from './audio';

export interface SoundContext {
  sim: Sim;
  /** The player's own unit. */
  me: Unit;
}

export class SoundDirector {
  private stride = 0;

  constructor(private readonly audio: GameAudio) {}

  /** Forgets everything held from the last sitting of play. */
  reset(): void {
    this.stride = 0;
    this.audio.chargeStop();
  }

  handle(ev: SimEvent, ctx: SoundContext): void {
    const { audio } = this;
    const { sim, me } = ctx;
    const mine = 'unit' in ev && ev.unit === me.id;
    const pyro = me.hero?.heroId === 'pyromancer';
    switch (ev.type) {
      case 'fire':
        if (mine && ev.ability === 'cinderBolt') audio.bolt();
        break;
      case 'impact':
        if (ev.kind === 'cinderBolt') audio.boltImpact(ev.pos);
        break;
      case 'damage':
        if (ev.source === me.id) audio.hit(ev.killed, ev.amount);
        break;
      case 'death':
        if (sim.unit(ev.unit)?.dummy) audio.dummyBreak(ev.pos);
        break;
      case 'respawn': {
        const unit = sim.unit(ev.unit);
        if (unit?.dummy) audio.dummyReturn(unit.pos);
        break;
      }
      case 'jump':
        if (mine) audio.jump();
        break;
      case 'land':
        if (mine) audio.land(ev.speed);
        break;
      case 'chargeStart':
        if (mine) audio.chargeStart();
        break;
      case 'beam':
        if (mine) audio.lance(ev.charge);
        break;
      case 'frostRing':
        if (mine) audio.frost();
        break;
      case 'teleport':
        if (mine && pyro) audio.blink();
        break;
      case 'ultReady':
        if (mine) audio.ultReady();
        break;
      case 'ultTargetStart':
        if (mine) audio.targetStart();
        break;
      case 'ultTargetCancel':
        if (mine) audio.targetCancel();
        break;
      case 'meteorCall':
        audio.meteorCall(ev.pos, ev.delay);
        break;
      case 'meteorImpact':
        audio.meteorImpact(ev.pos);
        break;
    }
  }

  tick(ctx: SoundContext): void {
    const { me } = ctx;
    if (!me.alive || !me.hero) return;
    if (!me.grounded) {
      this.stride = 1.5;
      return;
    }
    const speed = Math.hypot(me.vel.x, me.vel.z);
    this.stride += speed * DT;
    if (this.stride > 2.3) {
      this.stride = 0;
      this.audio.footstep(surfaceUnderfoot(me.pos.x, me.pos.y, me.pos.z), Math.min(1, speed / HERO_DATA[me.hero.heroId].moveSpeed));
    }
  }

  /** `running` is false while the menu is open. */
  frame(ctx: SoundContext, _dt: number, running: boolean): void {
    const hero = ctx.me.hero;
    if (running && hero?.charging) this.audio.chargeSet(hero.charge);
    else this.audio.chargeStop();
  }
}
