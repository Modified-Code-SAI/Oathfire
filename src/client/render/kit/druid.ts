// The druid's own effects.

import * as THREE from 'three';
import { DRUID } from '../../../sim/data';
import type { WorldView } from '../../world';
import type { SimEvent, Unit } from '../../../sim/types';
import { type Palette, UP, tv } from '../fx';
import { energyBeamMaterial, slashMaterial } from '../vfxShaders';
import type { Brush } from './brush';
import { BLOOD, DUST, DUST_END, EARTH, LEAF } from './palettes';
import type { HeroFx } from './views';

/**
 * One claw mark lying flat with clean sweep UVs (`uv.x` 0..1 along sweep, `uv.y` 0..1 inner..outer):
 * a thin blade bowed along its length and tapered at both ends.
 */
function rakeShape(half: number): THREE.BufferGeometry {
  const STEPS = 16, BOW = 1.4, spread = Math.asin(0.5 / BOW);
  const at: number[] = [], uv: number[] = [], faces: number[] = [];
  for (let i = 0; i <= STEPS; i++) {
    const u = i / STEPS, angle = (u - 0.5) * 2 * spread;
    const wide = half * Math.pow(Math.sin(Math.PI * u), 0.55);
    at.push(Math.sin(angle) * (BOW - wide), Math.cos(angle) * (BOW - wide) - BOW, 0);
    uv.push(u, 0);
    at.push(Math.sin(angle) * (BOW + wide), Math.cos(angle) * (BOW + wide) - BOW, 0);
    uv.push(u, 1);
    if (i < STEPS) faces.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  shape.setIndex(faces);
  return shape;
}

export class DruidFx implements HeroFx {
  /** Druids who are holding themselves Rootfast. */
  readonly anchored = new Set<number>();
  /** One claw mark, a unit long from point to point, driven by volumetric slashMaterial. */
  private readonly rakeGeo = rakeShape(0.055);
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
        // The vine itself: helical emerald stem, gone as soon as it has them.
        const caught = ev.target === null ? undefined : sim.unit(ev.target);
        if (!caught || caught.id === ev.unit) break;
        const to = tv(sim.center(caught));
        this.vine(this.b.muzzle(sim, ev.unit, new THREE.Vector3()), to.clone(), 0.55);
        this.b.scraps(to, null, LEAF.paintMid, 10, 4.5, 0.12);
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
        // Thorns and glowing briar streaks burst out of his hide in every direction.
        const middle = this.b.v3.set(p.x, p.y + 1, p.z).clone();
        this.b.wave(p, ev.radius, unit ? this.b.rim(LEAF, unit.team) : LEAF.paintHot, 0.35, 0.9, true);
        this.b.shock(0.24, p);
        for (let i = 0; i < 32; i++) {
          const a = (i / 32) * Math.PI * 2 + fx.rand(-0.08, 0.08), speed = ev.radius / 0.2;
          const vel = this.b.v1.set(Math.cos(a) * speed, fx.rand(-0.6, 2.4), Math.sin(a) * speed);
          fx.streaks.spawn({ pos: middle, vel, life: fx.rand(0.18, 0.26), width: 0.055, stretch: 0.085, color: LEAF.hot, colorEnd: [0.55, 0.38, 0.16], drag: 0.4 });
          if (i % 2 === 0) {
            fx.shards.spawn({ pos: middle, vel, life: fx.rand(0.28, 0.48), size: [0.15, 0.06], color: [0.5, 0.36, 0.18], gravity: 10, drag: 0.6, spin: fx.rand(-12, 12) });
          }
        }
        this.b.sparks(middle, null, LEAF, 12, 6.5, 0.13, 3);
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
   * out over the ground, with spinning leaves thrown low along it and a shockwave on bear form.
   */
  private shapeTaken(unit: Unit, bear: boolean): void {
    const { fx } = this.b;
    const feet = new THREE.Vector3(unit.pos.x, unit.pos.y, unit.pos.z);
    const reach = bear ? 3.4 : 2;
    // Leaf-green for friend and foe alike: it hurts no one, so it is not marked as a foe's ground is.
    this.b.wave(feet, reach, LEAF.paintHot, bear ? 0.6 : 0.4, 0.9, true);
    this.b.shock(bear ? 0.38 : 0.18, feet);
    if (bear) {
      this.b.wave(feet, reach * 0.6, EARTH.paintMid, 0.5, 0.55, true);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        this.b.fog({ pos: this.b.v2.set(feet.x + Math.cos(a) * 0.8, feet.y + 0.25, feet.z + Math.sin(a) * 0.8), vel: this.b.v1.set(Math.cos(a) * 6, 0.5, Math.sin(a) * 6), life: fx.rand(0.4, 0.6), size: [0.5, 1.5], color: DUST, colorEnd: DUST_END, alpha: 0.38, drag: 3 });
      }
      fx.flashLight(this.b.v2.set(feet.x, feet.y + 1.2, feet.z), LEAF.light, 34, 0.3);
    }
    // Spinning emerald leaves skimming out low over the ground, below the eye of whoever changed.
    const n = bear ? 26 : 16;
    for (let i = 0; i < n; i++) {
      const a = fx.rand(0, Math.PI * 2), speed = fx.rand(bear ? 3.2 : 2.2, bear ? 7.5 : 5);
      fx.shards.spawn({
        pos: this.b.v2.set(feet.x + Math.cos(a) * 0.5, feet.y + 0.18, feet.z + Math.sin(a) * 0.5),
        vel: this.b.v1.set(Math.cos(a) * speed, fx.rand(1.0, bear ? 2.8 : 1.9), Math.sin(a) * speed),
        life: fx.rand(0.55, 0.95),
        size: [fx.rand(0.11, 0.18), 0.05],
        color: i % 3 === 0 ? LEAF.paintCool : LEAF.paintMid,
        gravity: 7,
        drag: 1.4,
        spin: fx.rand(-10, 10),
      });
    }
  }

  /** A helical emerald vine thrown from one place to another, shedding spinning leaves and verdant streaks. */
  private vine(from: THREE.Vector3, to: THREE.Vector3, life = 0.5): void {
    const { fx } = this.b;
    this.b.lowered(from);
    this.b.cut(from, this.b.lowered(to));
    const coreMat = fx.flatMat([0.22, 0.44, 0.14], 0.95, false);
    const stem = new THREE.Mesh(this.b.segGeo, coreMat);
    const helixFx = energyBeamMaterial([0.28, 0.72, 0.22], LEAF.paintHot, 0.92, 3.6);
    const helix = new THREE.Mesh(fx.beamGeo, helixFx.material);
    stem.position.copy(from);
    stem.lookAt(to);
    helix.position.copy(from);
    helix.lookAt(to);
    const length = from.distanceTo(to);
    helixFx.length.value = length;
    fx.addTransient([stem, helix], life, (t) => {
      const extend = Math.min(1, t * 7);
      const fade = 1 - Math.max(0, t - 0.65) / 0.35;
      const w = 0.032 * fade;
      stem.scale.set(w, w, Math.max(0.01, length * extend));
      helix.scale.set(w * 2.3, w * 2.3, Math.max(0.01, length * extend));
      coreMat.opacity = 0.95 * fade;
      helixFx.material.opacity = 0.92 * fade;
    });
    for (let i = 0; i < 12; i++) {
      const pos = this.b.v2.lerpVectors(from, to, fx.rand(0.15, 0.95));
      fx.shards.spawn({ pos, vel: this.b.v1.set(fx.rand(-0.9, 0.9), fx.rand(0.4, 1.6), fx.rand(-0.9, 0.9)), life: fx.rand(0.45, 0.8), size: [0.13, 0.05], color: LEAF.paintMid, gravity: 5, drag: 2, spin: fx.rand(-10, 10) });
      if (i % 2 === 0) {
        fx.streaks.spawn({ pos, vel: this.b.v1.set(fx.rand(-1.5, 1.5), fx.rand(0.6, 2.2), fx.rand(-1.5, 1.5)), life: fx.rand(0.2, 0.38), width: 0.045, stretch: 0.065, color: LEAF.hot, colorEnd: LEAF.cool, drag: 2 });
      }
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
   * The player's own volumetric claws torn across the air ahead using `slashMaterial` (glowing emerald for Cat/Elderbear,
   * fierce crimson for Redmaw), shedding directional torn sparks and shards.
   */
  rake(sim: WorldView, unit: Unit, palette: Palette, claws: number, long: number, away: number): void {
    const { fx } = this.b;
    const side = (this.rakeSide = -this.rakeSide);
    const roll = side * fx.rand(0.4, 0.7);
    const group = new THREE.Group();
    group.rotation.order = 'YXZ';
    const marks: { sweep: THREE.Group; fx: ReturnType<typeof slashMaterial> }[] = [];
    for (let i = 0; i < claws; i++) {
      const k = i - (claws - 1) / 2;
      const size = long * (1 - Math.abs(k) * 0.16) * fx.rand(0.92, 1.05);
      const sweep = new THREE.Group();
      sweep.position.set(-side * size * 0.5 + fx.rand(-0.05, 0.05) * long, k * long * 0.17, 0);
      const slash = slashMaterial(palette.paintMid, palette.paintHot, 1.0);
      slash.material.depthTest = false;
      const hold = new THREE.Group();
      hold.scale.set(side * size, size, size);
      const mesh = new THREE.Mesh(this.rakeGeo, slash.material);
      mesh.position.x = 0.5;
      mesh.renderOrder = 20;
      hold.add(mesh);
      sweep.add(hold);
      group.add(sweep);
      marks.push({ sweep, fx: slash });
    }
    let shed = false;
    fx.addTransient([group], 0.3, (t) => {
      const eye = sim.eye(unit), dir = sim.aim(unit);
      group.position.set(eye.x + dir.x * away, eye.y + dir.y * away, eye.z + dir.z * away);
      group.rotation.set(unit.pitch, unit.yaw, roll);
      const out = 1 - Math.pow(1 - Math.min(1, t / 0.25), 3);
      for (const mark of marks) {
        mark.sweep.scale.x = 0.1 + 0.9 * out;
        mark.fx.age.value = t;
      }
      if (shed) return;
      shed = true;
      // Directional sparks and torn shards thrown along the claw swipe.
      const across = this.b.v3.set(side, 0, 0).applyEuler(group.rotation), scatter = new THREE.Vector3();
      for (let i = 0; i < claws * 4; i++) {
        const along = fx.rand(-0.3, 0.5) * long;
        this.b.v2.copy(group.position).addScaledVector(across, along);
        this.b.v2.y += fx.rand(-0.25, 0.25) * long;
        const vel = this.b.v1.copy(across).multiplyScalar(fx.rand(3.5, 9)).add(scatter.set(fx.rand(-1, 1), fx.rand(0, 2.2), fx.rand(-1, 1)));
        fx.streaks.spawn({ pos: this.b.v2, vel, life: fx.rand(0.16, 0.3), width: 0.045, stretch: 0.075, color: palette.hot, colorEnd: palette.cool, drag: 2.2 });
        if (i % 2 === 0) {
          fx.shards.spawn({ pos: this.b.v2, vel, life: fx.rand(0.25, 0.45), size: [fx.rand(0.06, 0.11), 0.02], color: palette.paintMid, gravity: 7, drag: 2, spin: fx.rand(-12, 12) });
        }
      }
    });
  }

  /** A helical glowing emerald whipvine cracked across its arc, shedding spinning leaves and sparks from its tip. */
  lash(sim: WorldView, unit: Unit, reach: number, arcDegrees: number): void {
    const { fx } = this.b;
    const group = new THREE.Group();
    const vineMat = fx.flatMat([0.24, 0.46, 0.14], 0.95, false);
    const vine = new THREE.Mesh(this.b.segGeo, vineMat);
    const helixFx = energyBeamMaterial([0.28, 0.72, 0.22], LEAF.paintHot, 0.92, 3.8);
    const glow = new THREE.Mesh(fx.beamGeo, helixFx.material);
    // The line lies along the way the unit faces.
    vine.rotation.y = glow.rotation.y = Math.PI;
    vine.scale.set(0.024, 0.024, reach);
    glow.scale.set(0.068, 0.068, reach);
    helixFx.length.value = reach;
    group.add(vine, glow);
    const half = (arcDegrees * Math.PI) / 360;
    const from = fx.rand(0, 1) < 0.5 ? -1 : 1;
    // The player's own whip leaves their hand and goes the way they look. Anyone else's swings level from the chest.
    const mine = unit === this.b.host.me();
    group.rotation.order = 'YXZ';
    let shed = 0;
    fx.addTransient([group], 0.2, (t, dt) => {
      const turn = unit.yaw + from * half * (1 - 2 * (1 - Math.pow(1 - t, 2)));
      if (mine) this.b.muzzle(sim, unit.id, group.position);
      else group.position.set(unit.pos.x, unit.pos.y + unit.height * 0.62, unit.pos.z);
      const tilt = mine ? unit.pitch : 0;
      group.rotation.set(tilt, turn, 0);
      vineMat.opacity = 0.95 * (1 - t * t);
      helixFx.material.opacity = 0.92 * (1 - t);
      shed += dt;
      if (shed < 0.025) return;
      shed = 0;
      const flat = Math.cos(tilt) * reach;
      const tip = this.b.v3.set(group.position.x - Math.sin(turn) * flat, group.position.y + Math.sin(tilt) * reach, group.position.z - Math.cos(turn) * flat);
      fx.shards.spawn({ pos: tip, vel: this.b.v1.set(fx.rand(-1.4, 1.4), fx.rand(0.8, 2.6), fx.rand(-1.4, 1.4)), life: 0.55, size: [0.13, 0.05], color: LEAF.paintMid, gravity: 5.5, drag: 2, spin: fx.rand(-11, 11) });
      fx.streaks.spawn({ pos: tip, vel: this.b.v1.set(fx.rand(-2, 2), fx.rand(1, 3.2), fx.rand(-2, 2)), life: 0.22, width: 0.05, stretch: 0.07, color: LEAF.hot, colorEnd: LEAF.cool, drag: 2 });
    });
  }

  /** The ground stirs along a terrain-draped nature fissure strip where roots are about to break through. */
  rootsComing(pos: THREE.Vector3, yaw: number, length: number, halfWidth: number, delay: number): void {
    const { fx } = this.b;
    const fwdX = -Math.sin(yaw), fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
    const segs = Math.max(8, Math.round(length * 1.4));
    const verts = new Float32Array((segs + 1) * 2 * 3);
    const idx: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const d = (i / segs) * length;
      const cx = pos.x + fwdX * d, cz = pos.z + fwdZ * d;
      const ax = cx - rightX * halfWidth, az = cz - rightZ * halfWidth;
      const bx = cx + rightX * halfWidth, bz = cz + rightZ * halfWidth;
      const o = i * 6;
      verts[o] = ax; verts[o + 1] = fx.ground(ax, az, pos.y) + 0.06; verts[o + 2] = az;
      verts[o + 3] = bx; verts[o + 4] = fx.ground(bx, bz, pos.y) + 0.06; verts[o + 5] = bz;
      if (i < segs) {
        const b = i * 2;
        idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const stripGeo = new THREE.BufferGeometry();
    stripGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    stripGeo.setIndex(idx);
    stripGeo.userData.own = true;
    const stripMat = fx.flatMat(LEAF.paintMid, 0.28, true);
    stripMat.polygonOffset = true;
    stripMat.polygonOffsetFactor = -4;
    const strip = new THREE.Mesh(stripGeo, stripMat);
    fx.addTransient([strip], Math.max(0.05, delay), (t) => {
      stripMat.opacity = 0.28 * (0.55 + 0.45 * t);
    });
    this.b.along(pos, yaw, length, halfWidth, (x, y, z) => {
      this.b.fog({ pos: this.b.v2.set(x, y + 0.1, z), vel: this.b.v1.set(0, fx.rand(0.4, 1.2), 0), life: delay + fx.rand(0.1, 0.3), size: [0.3, 0.9], color: DUST, colorEnd: DUST_END, alpha: 0.4, drag: 1 });
      fx.streaks.spawn({ pos: this.b.v2.set(x, y + 0.08, z), vel: this.b.v1.set(0, fx.rand(1.2, 2.6), 0), life: delay + 0.08, width: 0.05, stretch: 0.07, color: LEAF.hot, colorEnd: LEAF.cool });
    }, Math.round(length * 1.6));
  }

  /** Roots break out sequentially along a line, stand a moment, and sink back. */
  roots(pos: THREE.Vector3, yaw: number, length: number, halfWidth: number): void {
    const { fx } = this.b;
    const spikes: THREE.Mesh[] = [];
    this.b.along(pos, yaw, length, halfWidth, (x, y, z, share) => {
      const spike = new THREE.Mesh(this.b.rootGeo, this.b.rootMat);
      spike.position.set(x, y - 0.06, z);
      spike.rotation.set(fx.rand(-0.35, 0.35), fx.rand(0, Math.PI * 2), fx.rand(-0.35, 0.35));
      spike.userData.h = fx.rand(0.85, 2.0);
      spike.userData.w = fx.rand(0.75, 1.35);
      spike.userData.delay = share * 0.14;
      spike.castShadow = false;
      spikes.push(spike);
      fx.shards.spawn({ pos: this.b.v2.set(x, y + 0.3, z), vel: this.b.v1.set(fx.rand(-2.4, 2.4), fx.rand(3.5, 8), fx.rand(-2.4, 2.4)), life: fx.rand(0.6, 1.05), size: [fx.rand(0.12, 0.2), 0.05], color: Math.random() < 0.5 ? [0.36, 0.27, 0.17] : LEAF.paintMid, gravity: 15, spin: fx.rand(-11, 11) });
      fx.streaks.spawn({ pos: this.b.v2.set(x, y + 0.25, z), vel: this.b.v1.set(fx.rand(-1.6, 1.6), fx.rand(3.5, 7.5), fx.rand(-1.6, 1.6)), life: fx.rand(0.24, 0.45), width: 0.055, stretch: 0.07, color: LEAF.hot, colorEnd: LEAF.cool, gravity: 7, drag: 1.5 });
      if (spikes.length % 3 === 0) this.b.fog({ pos: this.b.v2.set(x, y + 0.2, z), vel: this.b.v1.set(0, 1.2, 0), life: 0.8, size: [0.5, 1.5], color: DUST, colorEnd: DUST_END, alpha: 0.4, drag: 1.5 });
    }, Math.max(6, Math.round(length * 1.5)));
    fx.addTransient(spikes, 1.5, (t) => {
      for (const s of spikes) {
        const local = Math.max(0, t - (s.userData.delay as number));
        const rise = Math.min(1, local / 0.07);
        const sink = Math.min(1, Math.max(0, (t - 0.7) / 0.3));
        const up = (1 - Math.pow(1 - rise, 3)) * (1 - sink * sink);
        s.scale.set(s.userData.w, Math.max(0.001, s.userData.h * up), s.userData.w);
      }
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
