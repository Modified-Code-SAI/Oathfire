// The druid's own effects.

import * as THREE from 'three';
import { DRUID } from '../../../sim/data';
import type { WorldView } from '../../world';
import type { SimEvent, Unit } from '../../../sim/types';
import { type Palette, UP, tv } from '../fx';
import type { Brush } from './brush';
import { BLOOD, DUST, DUST_END, EARTH, LEAF } from './palettes';
import type { HeroFx } from './views';

/**
 * One claw mark lying flat: a thin blade bowed a little along its length and drawn to a point at both ends,
 * one unit from point to point. `half` is half its width at the middle.
 */
function rakeShape(half: number): THREE.BufferGeometry {
  const STEPS = 16, BOW = 1.4, spread = Math.asin(0.5 / BOW);
  const at: number[] = [], faces: number[] = [];
  for (let i = 0; i <= STEPS; i++) {
    const u = i / STEPS, angle = (u - 0.5) * 2 * spread;
    const wide = half * Math.pow(Math.sin(Math.PI * u), 0.6);
    for (const edge of [-1, 1]) at.push(Math.sin(angle) * (BOW + edge * wide), Math.cos(angle) * (BOW + edge * wide) - BOW, 0);
    if (i < STEPS) faces.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  shape.setIndex(faces);
  return shape;
}

export class DruidFx implements HeroFx {
  /** Druids who are holding themselves Rootfast. */
  readonly anchored = new Set<number>();
  /** One claw mark, a unit long from point to point, and the wider glow that lies under it. */
  private readonly rakeGeo = rakeShape(0.022);
  private readonly rakeGlowGeo = rakeShape(0.07);
  /** The player's own claws come from one side and then the other. */
  private rakeSide = 1;

  constructor(private readonly b: Brush) {}

  /** What is drawn as one of the druid's abilities is cast. False when the ability is not theirs. */
  cast(ev: Extract<SimEvent, { type: 'cast' }>, sim: WorldView, unit: Unit, feet: THREE.Vector3, chest: THREE.Vector3): boolean {
    switch (ev.ability) {
      case 'direCat':
      case 'elderbear':
        // The change of shape is drawn when the stance changes.
        break;
      case 'brambleHide':
        this.b.scraps(chest, null, [0.42, 0.3, 0.16], 12, 4, 0.14);
        this.b.scraps(chest, null, LEAF.paintMid, 8, 4, 0.12);
        break;
      case 'briarPatch': {
        const at = tv(ev.pos);
        this.b.scraps(this.b.v3.set(at.x, at.y + 0.3, at.z), UP, LEAF.paintMid, 12, 5, 0.12);
        break;
      }
      case 'reelingVine': {
        // The vine itself: thick, green, and gone as soon as it has them.
        const caught = ev.target === null ? undefined : sim.unit(ev.target);
        if (!caught || caught.id === ev.unit) break;
        const to = tv(sim.center(caught));
        this.vine(this.b.muzzle(sim, ev.unit, new THREE.Vector3()), to.clone(), 0.55);
        this.b.scraps(to, null, LEAF.paintMid, 8, 4, 0.11);
        break;
      }
      case 'redmaw':
        // The change of shape is drawn when the stance changes. This bear arrives angry.
        this.b.flash(chest, BLOOD.hot, 2.2, 0.3);
        break;
      default:
        return false;
    }
    return true;
  }

  /** What is drawn as one of the druid's abilities goes off around a spot. False when the ability is not theirs. */
  burst(ev: Extract<SimEvent, { type: 'burst' }>, sim: WorldView, p: THREE.Vector3, unit: Unit | undefined): boolean {
    const { fx } = this.b;
    switch (ev.ability) {
      case 'bristle': {
        // Thorns leave his hide in every direction.
        const middle = this.b.v3.set(p.x, p.y + 1, p.z).clone();
        this.b.wave(p, ev.radius, unit ? this.b.rim(LEAF, unit.team) : LEAF.paintHot, 0.35, 0.9, true);
        for (let i = 0; i < 26; i++) {
          const a = (i / 26) * Math.PI * 2 + fx.rand(-0.1, 0.1), speed = ev.radius / 0.22;
          fx.paint.spawn({ pos: middle, vel: this.b.v1.set(Math.cos(a) * speed, fx.rand(-0.5, 2), Math.sin(a) * speed), life: fx.rand(0.2, 0.26), size: [0.13, 0.07], color: [0.5, 0.36, 0.18], drag: 0.3 });
        }
        this.b.sparks(middle, null, LEAF, 10, 6, 0.13, 3);
        break;
      }
      case 'boundingCat':
        // The cat comes down with its claws out.
        this.b.wave(p, ev.radius, unit ? this.b.rim(LEAF, unit.team) : LEAF.paintHot, 0.4, 0.9, true);
        this.b.puff(p, DUST, DUST_END, 6, [0.5, 1.6], 0.45, ev.radius * 0.4);
        this.b.scraps(this.b.v3.set(p.x, p.y + 0.3, p.z), UP, LEAF.paintMid, 12, 5, 0.12);
        break;
      default:
        return false;
    }
    return true;
  }

  /**
   * A druid taking a beast's shape, seen at the feet, where the player taking it sees it too: a ring of leaves runs
   * out over the ground, with leaves thrown low along it. A bear comes down with earth in it, a cat lightly.
   */
  private shapeTaken(unit: Unit, bear: boolean): void {
    const { fx } = this.b;
    const feet = new THREE.Vector3(unit.pos.x, unit.pos.y, unit.pos.z);
    const reach = bear ? 3.4 : 2;
    // Leaf-green for friend and foe alike: it hurts no one, so it is not marked as a foe's ground is.
    this.b.wave(feet, reach, LEAF.paintHot, bear ? 0.6 : 0.4, 0.9, true);
    if (bear) {
      this.b.wave(feet, reach * 0.6, EARTH.paintMid, 0.5, 0.55, true);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        this.b.fog({ pos: this.b.v2.set(feet.x + Math.cos(a) * 0.8, feet.y + 0.25, feet.z + Math.sin(a) * 0.8), vel: this.b.v1.set(Math.cos(a) * 6, 0.5, Math.sin(a) * 6), life: fx.rand(0.4, 0.6), size: [0.5, 1.5], color: DUST, colorEnd: DUST_END, alpha: 0.38, drag: 3 });
      }
      fx.flashLight(this.b.v2.set(feet.x, feet.y + 1.2, feet.z), LEAF.light, 30, 0.3);
    }
    // Leaves skimming out low over the ground, below the eye of whoever changed.
    const n = bear ? 22 : 14;
    for (let i = 0; i < n; i++) {
      const a = fx.rand(0, Math.PI * 2), speed = fx.rand(bear ? 3 : 2, bear ? 7 : 4.5);
      fx.paint.spawn({
        pos: this.b.v2.set(feet.x + Math.cos(a) * 0.5, feet.y + 0.15, feet.z + Math.sin(a) * 0.5),
        vel: this.b.v1.set(Math.cos(a) * speed, fx.rand(0.8, bear ? 2.4 : 1.6), Math.sin(a) * speed),
        life: fx.rand(0.5, 0.9),
        size: [fx.rand(0.07, 0.12), 0.05],
        color: i % 3 === 0 ? LEAF.paintCool : LEAF.paintMid,
        gravity: 9,
        drag: 1.4,
      });
    }
  }

  /** A vine thrown from one place to another: a thin green stem that shoots out, holds and withers, shedding leaves. */
  private vine(from: THREE.Vector3, to: THREE.Vector3, life = 0.5): void {
    const { fx } = this.b;
    this.b.lowered(from);
    this.b.cut(from, this.b.lowered(to));
    const mat = fx.flatMat([0.3, 0.46, 0.15], 0.95, false);
    const stem = new THREE.Mesh(this.b.segGeo, mat);
    stem.position.copy(from);
    stem.lookAt(to);
    const length = from.distanceTo(to);
    fx.addTransient([stem], life, (t) => {
      const w = 0.03 * (1 - Math.max(0, t - 0.6) / 0.4);
      stem.scale.set(w, w, length * Math.min(1, t * 7));
      mat.opacity = 0.95 * (1 - Math.max(0, t - 0.7) / 0.3);
    });
    for (let i = 0; i < 9; i++) {
      fx.paint.spawn({ pos: this.b.v2.lerpVectors(from, to, fx.rand(0.15, 0.95)), vel: this.b.v1.set(fx.rand(-0.6, 0.6), fx.rand(0.2, 1.2), fx.rand(-0.6, 0.6)), life: fx.rand(0.4, 0.7), size: [0.09, 0.04], color: LEAF.paintMid, gravity: 5, drag: 2 });
    }
  }

  stance(ev: Extract<SimEvent, { type: 'stance' }>, unit: Unit): void {
    // Leaves fly as the druid changes shape, either way.
    const at = this.b.v3.set(unit.pos.x, unit.pos.y + 0.9, unit.pos.z);
    // Seen from inside, a leaf a hand's width from the eye is a green disc across half the view.
    if (unit !== this.b.host.me()) this.b.scraps(at, null, LEAF.paintMid, 16, 5, 0.13);
    this.b.puff(at, [0.4, 0.55, 0.25], [0.6, 0.7, 0.4], 5, [0.5, 1.6], 0.4, 1.4);
    this.b.flash(at, LEAF.hot, 1.8, 0.25);
    if (ev.stance) this.shapeTaken(unit, ev.stance === 'bear');
  }

  /**
   * The player's own claws, seen from behind their beast's head: `claws` marks, each about `long` metres, torn
   * across the air `away` metres ahead, where the blow lands. Each is drawn from the side the paw comes from to
   * the other and is gone, and the next blow comes from the other side. They ride with the eye while they last,
   * and show over whatever was struck, however close it stands.
   */
  rake(sim: WorldView, unit: Unit, palette: Palette, claws: number, long: number, away: number): void {
    const { fx } = this.b;
    const side = (this.rakeSide = -this.rakeSide);
    const roll = side * fx.rand(0.4, 0.7);
    const group = new THREE.Group();
    group.rotation.order = 'YXZ';
    const marks: { sweep: THREE.Group; core: THREE.MeshBasicMaterial; glow: THREE.MeshBasicMaterial }[] = [];
    for (let i = 0; i < claws; i++) {
      const k = i - (claws - 1) / 2;
      // The middle claws reach furthest. Each mark grows from its own end, the end the paw comes from.
      const size = long * (1 - Math.abs(k) * 0.16) * fx.rand(0.92, 1.05);
      const sweep = new THREE.Group();
      sweep.position.set(-side * size * 0.5 + fx.rand(-0.05, 0.05) * long, k * long * 0.17, 0);
      const core = fx.flatMat(palette.paintHot, 0.95, false), glow = fx.flatMat(palette.paintMid, 0.4);
      const hold = new THREE.Group();
      hold.scale.set(side * size, size, size);
      for (const [shape, mat] of [[this.rakeGlowGeo, glow], [this.rakeGeo, core]] as const) {
        mat.depthTest = false;
        const mesh = new THREE.Mesh(shape, mat);
        mesh.position.x = 0.5;
        mesh.renderOrder = 20;
        hold.add(mesh);
      }
      sweep.add(hold);
      group.add(sweep);
      marks.push({ sweep, core, glow });
    }
    const DRAWN = 0.3;
    let shed = false;
    fx.addTransient([group], 0.3, (t) => {
      const eye = sim.eye(unit), dir = sim.aim(unit);
      group.position.set(eye.x + dir.x * away, eye.y + dir.y * away, eye.z + dir.z * away);
      group.rotation.set(unit.pitch, unit.yaw, roll);
      const out = 1 - Math.pow(1 - Math.min(1, t / DRAWN), 3);
      const fade = t < DRAWN ? 1 : 1 - (t - DRAWN) / (1 - DRAWN);
      for (const mark of marks) {
        mark.sweep.scale.x = 0.06 + 0.94 * out;
        mark.core.opacity = 0.95 * fade * fade;
        mark.glow.opacity = 0.4 * fade;
      }
      if (shed) return;
      shed = true;
      // Scraps torn loose, thrown the way the claws went.
      const across = this.b.v3.set(side, 0, 0).applyEuler(group.rotation), scatter = new THREE.Vector3();
      for (let i = 0; i < claws * 3; i++) {
        const along = fx.rand(-0.3, 0.5) * long;
        this.b.v2.copy(group.position).addScaledVector(across, along);
        this.b.v2.y += fx.rand(-0.25, 0.25) * long;
        fx.paint.spawn({ pos: this.b.v2, vel: this.b.v1.copy(across).multiplyScalar(fx.rand(2, 6)).add(scatter.set(fx.rand(-1, 1), fx.rand(0, 2), fx.rand(-1, 1))), life: fx.rand(0.25, 0.45), size: [fx.rand(0.04, 0.08), 0.02], color: palette.paintMid, gravity: 7, drag: 2 });
      }
    });
  }

  /** A vine cracked like a whip: one thin green line that sweeps across its arc and is gone, shedding leaves from its tip. */
  lash(sim: WorldView, unit: Unit, reach: number, arcDegrees: number): void {
    const { fx } = this.b;
    const group = new THREE.Group();
    const vine = new THREE.Mesh(this.b.segGeo, fx.flatMat([0.32, 0.5, 0.16], 0.95, false));
    const glow = new THREE.Mesh(this.b.segGeo, fx.flatMat(LEAF.paintMid, 0.25, true));
    // The line lies along the way the unit faces.
    vine.rotation.y = glow.rotation.y = Math.PI;
    vine.scale.set(0.026, 0.026, reach);
    glow.scale.set(0.055, 0.055, reach);
    group.add(vine, glow);
    const half = (arcDegrees * Math.PI) / 360;
    const from = fx.rand(0, 1) < 0.5 ? -1 : 1;
    // The player's own whip leaves their hand and goes the way they look. Anyone else's swings level from the chest.
    const mine = unit === this.b.host.me();
    group.rotation.order = 'YXZ';
    let shed = 0;
    fx.addTransient([group], 0.18, (t, dt) => {
      const turn = unit.yaw + from * half * (1 - 2 * (1 - Math.pow(1 - t, 2)));
      if (mine) this.b.muzzle(sim, unit.id, group.position);
      else group.position.set(unit.pos.x, unit.pos.y + unit.height * 0.62, unit.pos.z);
      const tilt = mine ? unit.pitch : 0;
      group.rotation.set(tilt, turn, 0);
      (vine.material as THREE.MeshBasicMaterial).opacity = 0.95 * (1 - t * t);
      (glow.material as THREE.MeshBasicMaterial).opacity = 0.25 * (1 - t);
      shed += dt;
      if (shed < 0.03) return;
      shed = 0;
      const flat = Math.cos(tilt) * reach;
      const tip = this.b.v3.set(group.position.x - Math.sin(turn) * flat, group.position.y + Math.sin(tilt) * reach, group.position.z - Math.cos(turn) * flat);
      fx.paint.spawn({ pos: tip, vel: this.b.v1.set(fx.rand(-1, 1), fx.rand(0.5, 2), fx.rand(-1, 1)), life: 0.5, size: [0.1, 0.05], color: LEAF.paintMid, gravity: 6, drag: 2 });
      fx.glow.spawn({ pos: tip, vel: this.b.v1.set(0, 0.5, 0), life: 0.25, size: [0.14, 0.02], color: LEAF.hot, colorEnd: LEAF.cool });
    });
  }

  /** The ground stirs along the line where roots are about to break through. */
  rootsComing(pos: THREE.Vector3, yaw: number, length: number, halfWidth: number, delay: number): void {
    const { fx } = this.b;
    this.b.along(pos, yaw, length, halfWidth, (x, y, z) => {
      this.b.fog({ pos: this.b.v2.set(x, y + 0.1, z), vel: this.b.v1.set(0, fx.rand(0.4, 1.2), 0), life: delay + fx.rand(0.1, 0.3), size: [0.3, 0.9], color: DUST, colorEnd: DUST_END, alpha: 0.4, drag: 1 });
      fx.glow.spawn({ pos: this.b.v2.set(x, y + 0.08, z), vel: this.b.v1.set(0, fx.rand(0.2, 0.8), 0), life: delay + 0.1, size: [0.22, 0.05], color: LEAF.mid, colorEnd: LEAF.cool });
    }, Math.round(length * 1.6));
  }

  /** Roots break out of the ground along a line, stand a moment, and sink back. */
  roots(pos: THREE.Vector3, yaw: number, length: number, halfWidth: number): void {
    const { fx } = this.b;
    const spikes: THREE.Mesh[] = [];
    this.b.along(pos, yaw, length, halfWidth, (x, y, z) => {
      const spike = new THREE.Mesh(this.b.rootGeo, this.b.rootMat);
      spike.position.set(x, y - 0.06, z);
      spike.rotation.set(fx.rand(-0.35, 0.35), fx.rand(0, Math.PI * 2), fx.rand(-0.35, 0.35));
      spike.userData.h = fx.rand(0.8, 1.9);
      spike.userData.w = fx.rand(0.7, 1.3);
      spike.castShadow = true;
      spikes.push(spike);
      fx.paint.spawn({ pos: this.b.v2.set(x, y + 0.3, z), vel: this.b.v1.set(fx.rand(-2, 2), fx.rand(3, 7), fx.rand(-2, 2)), life: fx.rand(0.6, 1), size: [fx.rand(0.1, 0.18), 0.06], color: Math.random() < 0.5 ? [0.36, 0.27, 0.17] : LEAF.paintMid, gravity: 16 });
      if (spikes.length % 3 === 0) this.b.fog({ pos: this.b.v2.set(x, y + 0.2, z), vel: this.b.v1.set(0, 1.2, 0), life: 0.8, size: [0.5, 1.5], color: DUST, colorEnd: DUST_END, alpha: 0.4, drag: 1.5 });
    }, Math.max(6, Math.round(length * 1.5)));
    fx.addTransient(spikes, 1.5, (t) => {
      const rise = Math.min(1, t / 0.07);
      const sink = Math.min(1, Math.max(0, (t - 0.7) / 0.3));
      const up = (1 - Math.pow(1 - rise, 3)) * (1 - sink * sink);
      for (const s of spikes) s.scale.set(s.userData.w, Math.max(0.001, s.userData.h * up), s.userData.w);
    });
  }

  /** Rootfast: his own roots take hold of his own feet, for as long as he keeps them there. */
  anchor(sim: WorldView, unitId: number): void {
    const unit = sim.unit(unitId);
    if (!unit) return;
    this.anchored.add(unitId);
    this.b.hold(unit, DRUID.rootfast.maxDuration, 'rootfast', () => this.anchored.has(unitId));
    const feet = this.b.v3.set(unit.pos.x, unit.pos.y, unit.pos.z);
    this.b.wave(feet, 1.6, LEAF.paintHot, 0.35, 0.8, true);
    this.b.puff(feet, DUST, DUST_END, 4, [0.4, 1.2], 0.4, 1);
  }

  /** Takes everything of this out of the world, for a new sitting of play. */
  reset(): void {
    this.anchored.clear();
  }
}
