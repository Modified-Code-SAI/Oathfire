// The pyromancer's own effects.

import * as THREE from 'three';
import { PYROMANCER } from '../../../sim/data';
import type { WorldView } from '../../world';
import type { SimEvent, Unit } from '../../../sim/types';
import { FIRE, FROST, type RGB, SMOKE, SMOKE_END, UP, tv } from '../fx';
import { jetMaterial } from '../billow';
import type { Brush } from './brush';
import type { HeroFx } from './views';
import type { Zones } from './zones';

/** Seconds a body burned by Kilnbreath goes on smouldering after the flame leaves it. Only a look: it does no harm. */
const SMOULDER = 1.1;

/** The smoke off a burned body: darker than a flame's own, the soot of it. */
const SMOULDER_SMOKE: RGB = [0.16, 0.14, 0.13];

/** A gout of flame that pours for as long as it is held. */
interface Flame {
  core: THREE.Mesh;
  age: number;
  /** Flames owed from frames too short to make a whole one. */
  owed: number;
}

export class PyromancerFx implements HeroFx {
  /** Bodies a Kilnbreath has burned, and the seconds each smoulders on for. */
  readonly smoulders = new Map<number, number>();
  /** Pyromancers who are in the sky on a Starfall Ride. */
  readonly riders = new Set<number>();
  /** The flame of each pyromancer pouring a Kilnbreath, by caster. */
  readonly flames = new Map<number, Flame>();

  constructor(
    private readonly b: Brush,
    private readonly zones: Zones,
  ) {}

  /** What is drawn as one of the pyromancer's abilities is cast. False when the ability is not theirs. */
  cast(ev: Extract<SimEvent, { type: 'cast' }>): boolean {
    const { fx } = this.b;
    switch (ev.ability) {
      case 'rimewall': {
        // Cold runs out along the ground where the wall comes up. The ice itself is drawn with the wall.
        const foot = tv(ev.pos);
        foot.y -= PYROMANCER.rimewall.halfHeight;
        this.b.wave(foot, PYROMANCER.rimewall.halfWidth, FROST.paintHot, 0.4, 0.8, true);
        this.b.sparks(foot, UP, FROST, 18, 7, 0.14, 4);
        this.b.scraps(foot, UP, [0.76, 0.92, 1.0], 14, 6.5, 0.14);
        for (let i = 0; i < 8; i++) {
          this.b.fog({ pos: this.b.v2.set(foot.x + fx.rand(-2, 2), foot.y + 0.3, foot.z + fx.rand(-2, 2)), vel: this.b.v1.set(fx.rand(-0.6, 0.6), fx.rand(0.5, 1.4), fx.rand(-0.6, 0.6)), life: fx.rand(0.7, 1.1), size: [0.5, 1.5], color: [0.8, 0.92, 1], colorEnd: [0.95, 0.98, 1], alpha: 0.3, drag: 1.5 });
        }
        fx.decal('frost', foot, UP, PYROMANCER.rimewall.halfWidth * 0.95, 10);
        fx.flashLight(this.b.v3.set(foot.x, foot.y + 1, foot.z), FROST.light, 40, 0.3);
        this.b.shock(0.22, foot);
        break;
      }
      default:
        return false;
    }
    return true;
  }

  /**
   * Whoever Kilnbreath burns catches: tongues of flame lick up the body from where it is struck, and the odd
   * ember lifts off. Round the player's own body they stay a stride out, so they never fill the eye.
   */
  private licks(unit: Unit): void {
    const { fx } = this.b;
    const own = unit === this.b.host.me();
    const out = own ? 1.4 : unit.radius * 0.75;
    for (let i = 0; i < (own ? 2 : 4); i++) {
      const a = fx.rand(0, Math.PI * 2), r = out * fx.rand(0.7, 1.1);
      fx.fire.spawn({
        pos: this.b.v2.set(unit.pos.x + Math.cos(a) * r, unit.pos.y + fx.rand(0.2, unit.height * 0.75), unit.pos.z + Math.sin(a) * r),
        vel: this.b.v1.set(Math.cos(a) * 0.4, fx.rand(1.6, 3), Math.sin(a) * 0.4),
        life: fx.rand(0.22, 0.4),
        size: [fx.rand(0.18, 0.28), 0.04],
        color: FIRE.paintHot,
        colorEnd: FIRE.paintCool,
        gravity: -3,
        drag: 2,
        alpha: 0.9,
      });
    }
    if (Math.random() < 0.5) {
      fx.streaks.spawn({
        pos: this.b.v2.set(unit.pos.x + fx.rand(-out, out), unit.pos.y + fx.rand(0.6, unit.height), unit.pos.z + fx.rand(-out, out)),
        vel: this.b.v1.set(fx.rand(-0.7, 0.7), fx.rand(2.2, 4.4), fx.rand(-0.7, 0.7)),
        life: fx.rand(0.4, 0.75),
        width: 0.05,
        stretch: 0.07,
        color: FIRE.hot,
        colorEnd: FIRE.cool,
        drag: 1.2,
      });
    }
  }

  /** A Kilnbreath burned dry: the staff coughs out its last, a spit of sparks and a puff of black smoke. */
  sputter(sim: WorldView, unitId: number): void {
    const mouth = this.b.muzzle(sim, unitId, new THREE.Vector3());
    const mine = unitId === this.b.host.me().id;
    const aim = sim.aim(sim.unit(unitId)!);
    this.b.sparks(mouth, tv(aim), FIRE, mine ? 6 : 10, 4, 0.1, 3);
    this.b.puff(mouth, SMOKE, SMOKE_END, mine ? 2 : 4, [0.3, 1.1], 0.5, 0.8);
    this.b.flash(mouth, FIRE.hot, 0.8, 0.12);
  }

  startFlame(unitId: number): void {
    this.endFlame(unitId);
    const core = new THREE.Mesh(this.b.fx.beamGeo, jetMaterial(FIRE.hot, FIRE.cool));
    this.b.fx.scene.add(core);
    this.flames.set(unitId, { core, age: 0, owed: 0 });
  }

  endFlame(unitId: number): void {
    const flame = this.flames.get(unitId);
    if (!flame) return;
    this.b.fx.scene.remove(flame.core);
    (flame.core.material as THREE.Material).dispose();
    this.flames.delete(unitId);
  }

  /** Bodies the flame has left: smoke and a few embers rise off them, thinning as they cool. */
  updateSmoulders(sim: WorldView, dt: number): void {
    const { fx } = this.b;
    const me = this.b.host.me();
    for (const [id, left] of this.smoulders) {
      const unit = sim.unit(id);
      const now = left - dt;
      if (!unit || !unit.alive || now <= 0) {
        this.smoulders.delete(id);
        continue;
      }
      this.smoulders.set(id, now);
      if (unit === me || !this.b.seen(sim, unit)) continue;
      const k = now / SMOULDER;
      const r = unit.radius * 0.6;
      // Dark smoke off the shoulders, and embers that cling a moment and lift away.
      if (Math.random() < dt * 20 * k) {
        this.b.fog({ pos: this.b.v2.set(unit.pos.x + fx.rand(-r, r), unit.pos.y + fx.rand(unit.height * 0.55, unit.height * 0.95), unit.pos.z + fx.rand(-r, r)), vel: this.b.v1.set(fx.rand(-0.2, 0.2), fx.rand(0.9, 1.7), fx.rand(-0.2, 0.2)), life: fx.rand(0.7, 1.1), size: [0.4, 1.3], color: SMOULDER_SMOKE, colorEnd: SMOKE_END, alpha: 0.55 * k, drag: 1 });
      }
      for (let i = 0; i < 2; i++) {
        if (Math.random() >= dt * 24 * k) continue;
        fx.glow.spawn({ pos: this.b.v2.set(unit.pos.x + fx.rand(-r, r), unit.pos.y + fx.rand(0.3, unit.height * 0.9), unit.pos.z + fx.rand(-r, r)), vel: this.b.v1.set(fx.rand(-0.3, 0.3), fx.rand(0.6, 2), fx.rand(-0.3, 0.3)), life: fx.rand(0.5, 0.9), size: [0.12, 0.02], color: [1.6, 0.8, 0.25], colorEnd: FIRE.cool, drag: 1.4 });
      }
    }
  }

  /** A body the Kilnbreath pours over: flames lick at it, and it smoulders a moment after. */
  burned(ev: Extract<SimEvent, { type: 'damage' }>, sim: WorldView): void {
    const unit = sim.unit(ev.target);
    if (unit && this.b.seen(sim, unit)) this.licks(unit);
    // It smoulders a moment after the flame leaves it.
    this.smoulders.set(ev.target, SMOULDER);
  }

  /** Someone fell: a flame they were pouring ends with them. */
  fell(ev: Extract<SimEvent, { type: 'death' }>): void {
    this.endFlame(ev.unit);
    this.riders.delete(ev.unit);
  }

  lit(ev: Extract<SimEvent, { type: 'ray' }>): void {
    const { fx } = this.b;
    // The flame lights whatever it pours over, steadily: a flash for each pulse made the paving flicker.
    // Where it ends is drawn with the flame itself.
    const lit = this.b.v3.set((ev.from.x + ev.to.x) / 2, (ev.from.y + ev.to.y) / 2, (ev.from.z + ev.to.z) / 2);
    fx.glowLight(ev.unit + 1, lit, FIRE.light, ev.unit === this.b.host.me().id ? 6.5 : 10.5, PYROMANCER.kilnbreath.interval);
  }

  /** A Starfall Ride begins. */
  rides(ev: Extract<SimEvent, { type: 'strikeCall' }>, sim: WorldView): void {
    const { fx } = this.b;
    // She goes up as a column of fire, and the meteor that carries her is already on its way down.
    const rider = sim.unit(ev.unit);
    const mine = ev.unit === this.b.host.me().id;
    if (rider && !mine) {
      const feet = tv(rider.pos);
      this.b.pillar(feet, 0.8, 16, FIRE.paintHot, 0.7);
      this.b.wave(feet, 2.2, FIRE.paintHot, 0.4, 0.8, true);
      this.b.sparks(this.b.v3.set(feet.x, feet.y + 1, feet.z), UP, FIRE, 28, 13, 0.18, -4);
      this.b.shock(0.35, feet);
      fx.flashLight(this.b.v3, FIRE.light, 45, 0.35);
    } else if (rider) {
      // Her own going-up is seen from inside it: only the ring she leaves on the ground.
      const feet = tv(rider.pos);
      this.b.wave(feet, 2.2, FIRE.paintHot, 0.4, 0.8, true);
      this.b.shock(0.35, feet);
    }
    // She is the meteor: it goes up from where she stood and comes down where she chose.
    const from = rider ? { x: rider.pos.x, y: rider.pos.y + rider.height * 0.5, z: rider.pos.z } : ev.pos;
    fx.meteorCalled(ev.strike, ev.pos, ev.radius, ev.delay, { from, unseen: mine }, rider ? !this.b.friendly(rider.team) : false);
    this.riders.add(ev.unit);
  }

  /** A small meteor for the rain: a coal with a glow about it. */
  ember(): THREE.Object3D {
    const { fx } = this.b;
    const group = new THREE.Group();
    const coal = new THREE.Mesh(fx.boltGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(...FIRE.paintHot), toneMapped: false }));
    coal.scale.setScalar(0.5);
    group.add(coal, fx.sprite(FIRE.mid, 3));
    return group;
  }

  /** Fire bursts on a marked spot: the place a pyromancer just left, or one meteor of the rain. */
  fireLanded(strike: number, at: THREE.Vector3, radius: number, small: boolean): void {
    const { fx } = this.b;
    this.zones.dropWarning(strike);
    fx.burst(at, UP, radius * (small ? 0.75 : 0.6), FIRE, small ? 2.1 : 2.6);
    fx.scorch(at, UP, radius * 0.55, small ? 4 : 6);
    this.b.shock(small ? 0.25 : 0.4, at);
    if (!small) {
      this.b.wave(at, radius, FIRE.paintHot, 0.45, 0.8, true);
      this.b.sparks(this.b.v3.set(at.x, at.y + 0.35, at.z), UP, FIRE, 18, 10, 0.16, 9);
      return;
    }
    // One coal of a rain lands hard enough to throw fire and earth up, and lights the ground round it.
    const up = this.b.v3.set(at.x, at.y + 0.3, at.z);
    this.b.sparks(up, UP, FIRE, 14, 9, 0.16, 9);
    this.b.scraps(up, UP, [0.3, 0.22, 0.16], 6, 6, 0.12);
    fx.flashLight(this.b.v3.set(at.x, at.y + 1, at.z), FIRE.light, 26, 0.25);
  }

  /** Takes everything of this out of the world, for a new sitting of play. */
  reset(): void {
    this.smoulders.clear();
    for (const id of [...this.flames.keys()]) this.endFlame(id);
    this.riders.clear();
  }

  /** A Kilnbreath pours from the staff along the pyromancer's aim for as long as it is held: a jet that widens as it goes, made of flames that grow as they fly. */
  updateFlames(sim: WorldView, dt: number, time: number): void {
    const { fx } = this.b;
    const me = this.b.host.me();
    for (const [caster, flame] of this.flames) {
      const unit = sim.unit(caster);
      if (!unit || !unit.alive) {
        this.endFlame(caster);
        continue;
      }
      flame.age += dt;
      const K = PYROMANCER.kilnbreath;
      const mine = unit === me;
      const eye = sim.eye(unit), dir = sim.aim(unit);
      const reach = sim.shotReach(unit.team, eye, dir, K.range).distance;
      const from = this.b.muzzle(sim, caster, new THREE.Vector3());
      const to = this.b.cut(from, new THREE.Vector3(eye.x + dir.x * reach, eye.y + dir.y * reach, eye.z + dir.z * reach));
      const way = new THREE.Vector3().copy(to).sub(from);
      const length = Math.max(0.01, way.length());
      way.divideScalar(length);
      const open = Math.min(1, flame.age / 0.14);
      const wide = (K.startRadius + length * K.spread) * 0.5;
      flame.core.position.copy(from);
      flame.core.lookAt(to);
      flame.core.scale.set(wide * open, wide * open, length * open);
      const sheath = (flame.core.material as THREE.ShaderMaterial).uniforms;
      sheath.jetTime!.value = time;
      sheath.jetStrength!.value = ((mine ? 0.1 : 0.2) + Math.sin(time * 37) * 0.04) * 2.4;
      // Flames, at an even rate however long the frame was. They are painted, not only lit, so that the jet
      // keeps its shape and its colour against a bright day: pale at the mouth, orange in the body, dark red
      // where it gives out. They leave fast and slow as they go, so the stream bends when the hand turns.
      flame.owed += dt * 250;
      const DRAG = 0.5;
      while (flame.owed >= 1) {
        flame.owed -= 1;
        const speed = fx.rand(19, 25);
        // How long one takes to cover the whole length while it slows.
        const whole = -Math.log(Math.max(0.05, 1 - (length * DRAG) / speed)) / DRAG;
        const off = fx.randomDir(this.b.v3).multiplyScalar(K.spread * fx.rand(0, 1) * speed);
        const end = (0.3 + length * 0.1) * fx.rand(0.75, 1.2) * (mine ? 0.85 : 1);
        fx.fire.spawn({
          pos: this.b.v2.copy(from).addScaledVector(fx.randomDir(this.b.v1), K.startRadius * 0.2),
          vel: this.b.v1.copy(way).multiplyScalar(speed).add(off),
          life: whole * open * fx.rand(0.8, 1.08),
          size: [0.1, end],
          color: FIRE.paintHot,
          colorEnd: FIRE.paintCool,
          gravity: -2.5,
          drag: DRAG,
          alpha: mine ? 0.8 : 0.9,
        });
        // The white heart of it, close to the mouth.
        if (Math.random() < 0.4) {
          fx.glow.spawn({
            pos: this.b.v2.copy(from),
            vel: this.b.v1.copy(way).multiplyScalar(speed).addScaledVector(off, 0.5),
            life: whole * open * fx.rand(0.2, 0.34),
            size: [0.1, 0.3 + length * 0.03],
            color: [1.5, 0.95, 0.3],
            colorEnd: FIRE.mid,
            drag: DRAG,
          });
        }
        // Incandescent spark streaks shooting through the jet.
        if (Math.random() < 0.14) {
          fx.streaks.spawn({
            pos: this.b.v2.copy(from),
            vel: this.b.v1.copy(way).multiplyScalar(speed * 1.12).addScaledVector(off, 1.15),
            life: whole * open * fx.rand(0.4, 0.8),
            width: 0.045,
            stretch: 0.065,
            color: FIRE.hot,
            colorEnd: FIRE.cool,
            drag: DRAG * 1.4,
          });
        }
      }
      // Smoke where it gives out.
      if (open >= 1 && Math.random() < dt * 14) {
        fx.mist.spawn({ pos: this.b.v2.copy(to).addScaledVector(way, -0.6), vel: fx.randomDir(this.b.v1).multiplyScalar(1.2).setY(fx.rand(1.5, 3)), life: fx.rand(0.6, 1), size: [0.6, 1.8], color: SMOKE, colorEnd: SMOKE_END, alpha: 0.3, drag: 1 });
      }
      // Where it meets something solid it splashes and curls back in sparks and flames.
      if (reach < K.range - 0.3 && Math.random() < dt * 60) {
        fx.fire.spawn({ pos: to, vel: fx.randomDir(this.b.v1).multiplyScalar(fx.rand(2, 6)).setY(fx.rand(1, 5)), life: fx.rand(0.25, 0.5), size: [0.5, 0.08], color: FIRE.paintMid, colorEnd: FIRE.paintCool, gravity: -2, drag: 1.5, alpha: 0.9 });
        if (Math.random() < 0.5) {
          fx.streaks.spawn({ pos: to, vel: fx.randomDir(this.b.v1).multiplyScalar(fx.rand(4, 9)).setY(fx.rand(1.5, 6)), life: fx.rand(0.18, 0.38), width: 0.05, stretch: 0.07, color: FIRE.hot, colorEnd: FIRE.cool, gravity: 7, drag: 1.8 });
        }
      }
    }
  }

  /** The pyromancer's lance gathering at the staff. */
  updateLances(sim: WorldView, dt: number): void {
    const { fx } = this.b;
    for (const unit of sim.units) {
      const h = unit.hero;
      if (h && unit.alive && h.heroId === 'pyromancer' && h.charging) fx.chargeTick(this.b.muzzle(sim, unit.id, this.b.v3), h.charge, dt);
    }
  }
}
