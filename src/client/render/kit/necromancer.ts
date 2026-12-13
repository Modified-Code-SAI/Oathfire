// The necromancer's own effects.

import * as THREE from 'three';
import { NECROMANCER } from '../../../sim/data';
import type { WorldView } from '../../world';
import type { SimEvent, Unit } from '../../../sim/types';
import { UP, tv } from '../fx';
import type { Brush } from './brush';
import type { Channels } from './channels';
import { BONE, GRAVE } from './palettes';
import type { HeroFx } from './views';

export class NecromancerFx implements HeroFx {
  /** Lances of bone still in the air, by the shot's id: how many bodies each has gone through. */
  private readonly pierced = new Map<number, number>();

  constructor(
    private readonly b: Brush,
    private readonly channels: Channels,
  ) {}

  /** What is drawn as one of the necromancer's abilities is cast. False when the ability is not theirs. */
  cast(ev: Extract<SimEvent, { type: 'cast' }>, sim: WorldView, unit: Unit, feet: THREE.Vector3, chest: THREE.Vector3): boolean {
    const { fx } = this.b;
    switch (ev.ability) {
      case 'raiseThralls':
        this.b.flash(chest, GRAVE.hot, 1.4, 0.3);
        break;
      case 'gravewalk':
        this.b.puff(chest, [0.4, 0.55, 0.45], [0.65, 0.75, 0.68], 10, [0.6, 1.8], 0.5, 1.5);
        this.b.flash(chest, GRAVE.hot, 1.6, 0.3);
        break;
      case 'ribcage': {
        // The ribs that hold them are drawn as the hold begins. Here, the ground breaking under them.
        const target = ev.target === null ? undefined : sim.unit(ev.target);
        this.b.reach(ev, sim, GRAVE, 0.035, 0.25);
        if (!target) break;
        const under = tv(target.pos);
        this.b.scraps(this.b.v3.set(under.x, under.y + 0.2, under.z), UP, BONE, 12, 6, 0.12);
        this.b.puff(under, [0.35, 0.3, 0.25], [0.55, 0.5, 0.44], 4, [0.4, 1.3], 0.45, 1.2);
        this.b.wave(under, 1.5, GRAVE.paintMid, 0.35, 0.8, true);
        break;
      }
      case 'brittleHex': {
        // A thin cold line, crystalline shell flash, and pale splinters where it lands.
        const to = this.b.reach(ev, sim, GRAVE, 0.03, 0.3);
        if (!to) break;
        const target = ev.target === null ? undefined : sim.unit(ev.target);
        if (target) this.b.shell(target, [1.2, 1.38, 1.2], 0.5, 0.42);
        this.b.flash(to, [1.3, 1.5, 1.3], 1.35, 0.25);
        this.b.scraps(to, null, [0.92, 0.96, 0.88], 14, 5, 0.11);
        break;
      }
      case 'charnelRush':
      case 'boneThane':
        this.b.flash(chest, GRAVE.hot, ev.ability === 'boneThane' ? 1.8 : 1.4, 0.3);
        break;
      case 'bonetide':
        // The whole ring of them comes up at once.
        this.b.pillar(feet, 1, 8, GRAVE.paintMid, 0.8);
        this.b.wave(feet, NECROMANCER.bonetide.ring + 2, this.b.rim(GRAVE, unit.team), 0.6, 0.9, true);
        this.b.flash(chest, GRAVE.hot, 3, 0.35);
        this.b.shock(0.45, feet);
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 2;
          const r = NECROMANCER.bonetide.ring * fx.rand(0.5, 1.05);
          fx.streaks.spawn({
            pos: this.b.v2.set(feet.x + Math.cos(a) * r, feet.y + 0.15, feet.z + Math.sin(a) * r),
            vel: this.b.v1.set(-Math.sin(a) * 2.5, fx.rand(4, 9), Math.cos(a) * 2.5),
            life: fx.rand(0.4, 0.75),
            width: 0.065,
            stretch: 0.075,
            color: GRAVE.hot,
            colorEnd: GRAVE.cool,
            drag: 1.4,
          });
        }
        fx.decal('blight', feet, UP, 3.2, 11);
        fx.flashLight(chest, GRAVE.light, 64, 0.45);
        break;
      case 'barrowSleep':
        // The earth closes over him.
        this.b.puff(feet, [0.35, 0.3, 0.25], [0.55, 0.5, 0.44], 8, [0.5, 1.6], 0.5, 1.4);
        this.b.scraps(this.b.v3.set(feet.x, feet.y + 0.2, feet.z), UP, [0.36, 0.28, 0.2], 12, 5, 0.13);
        this.b.wave(feet, 1.7, GRAVE.paintMid, 0.4, 0.85, true);
        break;
      case 'coldPassage':
        this.b.puff(chest, [0.55, 0.7, 0.66], [0.8, 0.9, 0.88], 10, [0.6, 1.8], 0.45, 1.5);
        this.b.flash(chest, GRAVE.hot, 1.4, 0.25);
        break;
      case 'paleAcre':
        // The blighted ground is drawn as it begins. Here, the hand that blights it.
        this.b.flash(chest, GRAVE.hot, 1.8, 0.3);
        break;
      default:
        return false;
    }
    return true;
  }

  /** What is drawn as one of the necromancer's abilities goes off around a spot. False when the ability is not theirs. */
  burst(ev: Extract<SimEvent, { type: 'burst' }>, sim: WorldView, p: THREE.Vector3, unit: Unit | undefined): boolean {
    const { fx } = this.b;
    switch (ev.ability) {
      case 'ossuaryGiant':
        this.b.slam(p, ev.radius, GRAVE, BONE, 'blight');
        break;
      case 'charnelRush': {
        // A skeleton going off: bone shrapnel and grave streaks in every direction.
        const middle = this.b.v3.set(p.x, p.y + 0.8, p.z);
        this.b.flash(middle, GRAVE.hot, 2.2, 0.22);
        this.b.scraps(middle, null, BONE, 20, 9, 0.15);
        this.b.sparks(middle, null, GRAVE, 16, 9, 0.15, 5);
        this.b.wave(p, ev.radius, unit ? this.b.rim(GRAVE, unit.team) : GRAVE.paintHot, 0.4, 0.9, true);
        this.b.puff(middle, [0.5, 0.55, 0.45], [0.7, 0.72, 0.62], 4, [0.5, 1.6], 0.4, 1.4);
        this.b.shock(0.3, p);
        fx.decal('blight', p, UP, ev.radius * 0.75, 9);
        fx.flashLight(middle, GRAVE.light, 30, 0.25);
        break;
      }
      default:
        return false;
    }
    return true;
  }

  /**
   * A lance of bone that goes through a body bursts out of its back: splinters and grave-light thrown on along its
   * flight. The second body it goes through, and every one after, it breaks open with a flare and a ring of light.
   */
  runThrough(ev: Extract<SimEvent, { type: 'impact' }>, sim: WorldView, p: THREE.Vector3, n: THREE.Vector3): void {
    const { fx } = this.b;
    if (this.pierced.size > 24) {
      for (const id of this.pierced.keys()) if (!sim.projectiles.some((q) => q.id === id)) this.pierced.delete(id);
    }
    const bodies = (this.pierced.get(ev.projectile) ?? 0) + 1;
    this.pierced.set(ev.projectile, bodies);
    const unit = ev.hitUnit !== null ? sim.unit(ev.hitUnit) : undefined;
    // Out of the player's own back it goes where they cannot see it.
    if (unit === this.b.host.me()) return;
    const shot = sim.projectiles.find((q) => q.id === ev.projectile);
    const way = shot ? new THREE.Vector3(shot.dir.x, shot.dir.y, shot.dir.z) : n.clone().negate();
    way.normalize();
    const back = p.clone().addScaledVector(way, (unit?.radius ?? 0.4) * 1.3);
    const skewer = bodies >= 2;
    for (let i = 0, count = skewer ? 16 : 9; i < count; i++) {
      fx.shards.spawn({ pos: back, vel: fx.randomDir(this.b.v1, way, 0.45).multiplyScalar(fx.rand(4.5, skewer ? 14 : 11)), life: fx.rand(0.35, 0.65), size: [fx.rand(0.08, 0.15), 0.04], color: BONE, gravity: 12, drag: 1.2, spin: fx.rand(-14, 14) });
    }
    for (let i = 0, count = skewer ? 12 : 6; i < count; i++) {
      fx.streaks.spawn({ pos: back, vel: fx.randomDir(this.b.v1, way, 0.3).multiplyScalar(fx.rand(11, 19)), life: fx.rand(0.12, 0.24), width: 0.055, stretch: 0.075, color: GRAVE.hot, colorEnd: GRAVE.cool, drag: 3 });
    }
    this.b.puff(back, [0.3, 0.6, 0.35], [0.5, 0.7, 0.5], skewer ? 3 : 1, [0.3, 0.9], 0.3, 0.6);
    if (!skewer) return;
    const more = Math.min(3, bodies - 2);
    this.b.flash(p, GRAVE.hot, 1.2 + 0.2 * more, 0.2);
    this.b.ring(p, way, 0.7 + 0.25 * more, GRAVE.paintMid, 0.22);
    fx.flashLight(p, GRAVE.light, 20, 0.16);
  }

  /** A drain takes hold: a snap of grave-light on its victim, as if a cold hand had closed on them. */
  graspTaken(sim: WorldView, target: number): void {
    const unit = sim.unit(target);
    if (!unit || unit === this.b.host.me() || !this.b.seen(sim, unit)) return;
    const c = tv(sim.center(unit));
    this.b.flash(c, GRAVE.hot, 1, 0.16);
    this.b.sparks(c, null, GRAVE, 8, 4, 0.12, 0);
  }

  /**
   * A draught of life drawn along a drain. Wisps are pulled out of the victim's body into the beam, and a bead of
   * light runs up it to the caster's hand, quicker as it nears, where it flares and the caster glows with it.
   * Drawn dry, the victim gives up all that is left of them at once.
   */
  gulp(sim: WorldView, caster: number, victim: number, dry: boolean): void {
    const channel = this.channels.channels.get(caster);
    if (!channel || channel.outward) return;
    const { fx } = this.b;
    const palette = channel.palette;
    channel.swell = 1;
    const me = this.b.host.me();
    const own = caster === me.id;
    const body = sim.unit(victim);
    if (body && body !== me && this.b.seen(sim, body)) {
      for (let i = 0, count = dry ? 18 : 6; i < count; i++) {
        const turn = fx.rand(0, Math.PI * 2), r = body.radius * fx.rand(0.8, 1.35);
        const from = this.b.v2.set(body.pos.x + Math.cos(turn) * r, body.pos.y + fx.rand(0.25, body.height * 0.9), body.pos.z + Math.sin(turn) * r);
        const life = fx.rand(0.14, 0.24);
        fx.streaks.spawn({ pos: from, vel: this.b.v1.copy(channel.a).sub(from).divideScalar(life), life, width: dry ? 0.055 : own ? 0.028 : 0.038, stretch: 0.08, color: palette.hot, colorEnd: palette.cool });
      }
      if (dry) {
        this.b.flash(channel.a, palette.paintHot, 1.4, 0.28);
        this.b.puff(channel.a, [0.25, 0.45, 0.3], [0.4, 0.55, 0.45], 5, [0.4, 1.2], 0.4, 1.2);
      }
    }
    // The siphoned soul-bead stays compact in first-person so it reads as life flowing back without blocking sight.
    const bead = fx.sprite(palette.hot, own ? 0.11 : dry ? 0.62 : 0.36);
    bead.position.copy(channel.a);
    let home = false;
    fx.addTransient([bead], dry ? 0.26 : 0.2, (t) => {
      const e = t * t;
      bead.position.lerpVectors(channel.a, channel.b, e);
      bead.material.opacity = own ? 0.9 * (1 - e * 0.7) : this.b.clear(bead.position);
      // It sheds a little of itself as it runs, a tail along the beam.
      if (!own && t < 0.9) {
        for (let i = 0, count = dry ? 3 : 1; i < count; i++) {
          fx.glow.spawn({ pos: bead.position, vel: fx.randomDir(this.b.v1).multiplyScalar(0.4), life: fx.rand(0.15, 0.3), size: [dry ? 0.22 : 0.14, 0.02], color: palette.mid, colorEnd: palette.cool, drag: 2 });
        }
      }
      if (home || t < 0.92) return;
      home = true;
      const hand = sim.unit(caster);
      if (own || !hand) return;
      this.b.flash(channel.b, palette.hot, dry ? 1.1 : 0.6, 0.16);
      this.b.motes(hand, palette.hot, palette.mid, dry ? 10 : 2, 0.12);
      if (dry) fx.flashLight(channel.b, palette.light, 16, 0.2);
    });
  }

  /**
   * Pale Acre draws life up out of whoever stands on it and back to the necromancer: motes lift off them, and
   * racing streaks of green run from them to him. Into his own eye it ends low, at his hands.
   */
  draught(sim: WorldView, owner: number, victim: number): void {
    const body = sim.unit(victim), hand = sim.unit(owner);
    const me = this.b.host.me();
    if (!body || body === me || !this.b.seen(sim, body)) return;
    const { fx } = this.b;
    this.b.motes(body, GRAVE.hot, GRAVE.mid, 5, 0.18);
    if (!hand) return;
    const own = hand === me;
    const to = new THREE.Vector3(hand.pos.x, hand.pos.y + hand.height * (own ? 0.45 : 0.6), hand.pos.z);
    for (let i = 0; i < 4; i++) {
      const from = this.b.v2.set(body.pos.x + fx.rand(-0.3, 0.3), body.pos.y + fx.rand(0.6, body.height * 0.9), body.pos.z + fx.rand(-0.3, 0.3));
      const life = fx.rand(0.45, 0.7);
      fx.streaks.spawn({ pos: from, vel: this.b.v1.copy(to).sub(from).divideScalar(life), life, width: own ? 0.04 : 0.065, stretch: 0.07, color: GRAVE.hot, colorEnd: GRAVE.mid });
    }
  }

  /** Takes everything of this out of the world, for a new sitting of play. */
  reset(): void {
    this.pierced.clear();
  }
}
