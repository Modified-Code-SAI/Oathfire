// The cleric's own effects.

import * as THREE from 'three';
import { CLERIC } from '../../../sim/data';
import type { WorldView } from '../../world';
import type { SimEvent, Unit } from '../../../sim/types';
import { rayCapsule } from '../../../sim/vec';
import { chorusDelay } from '../../feel/feel';
import { GroundSheet, type Palette, UP, tv } from '../fx';
import { beamMaterial, shellMaterial, tickLight } from '../lightShapes';
import { RibbonTrail } from '../ribbon';
import { ZONE_STYLE, createWingGeo, energyBeamMaterial, slashMaterial, zoneSurfaceMaterial } from '../vfxShaders';
import type { Brush } from './brush';
import { DAWN, GLOAM, WHITE } from './palettes';
import type { HeroFx } from './views';
import type { Zones } from './zones';

/** A beam that burns for as long as it is held. */
interface Sweep {
  /** The beam: pale at its heart, soft at its sides. */
  beam: THREE.Mesh;
  length: { value: number };
  /** Outer twisting helical energy filament around the Reproach beam. */
  helix: THREE.Mesh;
  helixLength: { value: number };
  knot: THREE.Sprite;
  age: number;
  palette: Palette;
  range: number;
  radius: number;
  /** True when it ends at the first enemy it meets. */
  stops: boolean;
}

export class ClericFx implements HeroFx {
  /** Who was cleansed, and in which tick: a Chorus of Dawn cleanses every friend it reaches just before it is let go. */
  private readonly cleansed: { unit: number; tick: number }[] = [];
  /** The held beam of each cleric burning a Reproach, by caster. */
  private readonly sweeps = new Map<number, Sweep>();
  /** A round shell, smooth at its edge, for a shield of light seen from outside. */
  private readonly shellGeo = new THREE.SphereGeometry(1, 28, 18);
  /** Graceful sweeping wing ribbon for Winged Vow / Lone Wing. */
  private readonly wingGeo = createWingGeo();

  constructor(
    private readonly b: Brush,
    private readonly zones: Zones,
  ) {}

  /** Brief sweeping luminous golden-teal angel wings flanking the cleric's back on leap/glide. */
  private wings(unit: Unit): void {
    const { fx } = this.b;
    const holder = new THREE.Group();
    const leftFx = slashMaterial(DAWN.paintMid, DAWN.paintHot, 0.95);
    const rightFx = slashMaterial(DAWN.paintMid, DAWN.paintHot, 0.95);
    const right = new THREE.Mesh(this.wingGeo, rightFx.material);
    const left = new THREE.Mesh(this.wingGeo, leftFx.material);
    left.scale.x = -1;
    right.position.set(0.18, 0, 0.22);
    left.position.set(-0.18, 0, 0.22);
    holder.add(left, right);
    fx.addTransient([holder], 0.58, (t) => {
      holder.position.set(unit.pos.x, unit.pos.y + unit.height * 0.68, unit.pos.z);
      holder.rotation.y = unit.yaw;
      const flap = Math.sin(t * Math.PI * 1.6) * 0.34;
      right.rotation.set(0, -0.22 - flap * 0.6, flap);
      left.rotation.set(0, 0.22 + flap * 0.6, -flap);
      leftFx.age.value = t;
      rightFx.age.value = t;
    });
  }

  /** What is drawn as one of the cleric's abilities is cast. False when the ability is not theirs. */
  cast(ev: Extract<SimEvent, { type: 'cast' }>, sim: WorldView, unit: Unit, feet: THREE.Vector3, chest: THREE.Vector3): boolean {
    const { fx } = this.b;
    switch (ev.ability) {
      case 'mendingLight': {
        // On herself there is no beam to throw: the light rises round her where she stands.
        if (ev.target === ev.unit) {
          this.b.motes(unit, DAWN.hot, DAWN.mid, 10, 0.16);
          break;
        }
        const from = this.b.muzzle(sim, ev.unit, new THREE.Vector3());
        const to = tv(ev.pos);
        this.b.link(from, to, DAWN, 0.07, 0.4);
        this.b.flash(to, DAWN.hot, 1.1, 0.3);
        break;
      }
      case 'wingedVow':
        this.b.flash(chest, DAWN.hot, 2, 0.3);
        this.b.scraps(chest, null, [1.0, 0.97, 0.86], 16, 5, 0.15);
        this.wings(unit);
        break;
      case 'shieldingVow': {
        // Light crosses to the friend it wraps, and rises about the cleric herself. The shields are drawn as they land.
        const to = this.b.reach(ev, sim, DAWN, 0.09, 0.45);
        if (to) this.b.flash(to, DAWN.hot, 1.4, 0.3);
        this.b.wave(feet, 1.8, DAWN.paintHot, 0.45, 0.9, true);
        if (unit !== this.b.host.me()) this.b.flash(chest, DAWN.hot, 1.6, 0.3);
        fx.flashLight(chest, DAWN.light, 26, 0.3);
        break;
      }
      case 'passingGrace':
      case 'keptFlame':
      case 'carriedVigil': {
        const to = this.b.reach(ev, sim, DAWN, 0.07, 0.4);
        if (to) this.b.flash(to, ev.ability === 'keptFlame' ? DAWN.cool : DAWN.hot, 1.1, 0.3);
        break;
      }
      case 'anoint': {
        // A blessing that everyone can see land.
        const target = ev.target === null ? unit : sim.unit(ev.target) ?? unit;
        this.b.reach(ev, sim, DAWN, 0.09, 0.45);
        const under = tv(target.pos);
        this.b.pillar(under, 0.9, 10, DAWN.paintHot, 0.9);
        this.b.wave(under, 2.6, this.b.rim(DAWN, unit.team), 0.5, 0.9, true);
        this.b.shell(target, DAWN.paintCool, 0.9, 0.4);
        fx.flashLight(this.b.v3.set(under.x, under.y + 1.4, under.z), DAWN.light, 50, 0.45);
        break;
      }
      case 'loneWing':
        this.b.flash(chest, DAWN.hot, 2, 0.3);
        this.b.scraps(chest, null, [1.0, 0.97, 0.86], 16, 5, 0.15);
        this.wings(unit);
        break;
      default:
        return false;
    }
    return true;
  }

  /** What is drawn as one of the cleric's abilities goes off around a spot. False when the ability is not theirs. */
  burst(ev: Extract<SimEvent, { type: 'burst' }>, sim: WorldView, p: THREE.Vector3, unit: Unit | undefined): boolean {
    const { fx } = this.b;
    switch (ev.ability) {
      case 'chorusOfDawn': {
        // The whole team is healed at once, so the light climbs high enough for all of them to see. Up close it
        // is drawn softer, or a friend standing near her sees nothing but white.
        const me = this.b.host.me();
        const near = Math.min(1, Math.max(0, (Math.hypot(p.x - me.pos.x, p.z - me.pos.z) - 3) / 17));
        this.b.pillar(p, 0.8 + 0.8 * near, 16, DAWN.paintHot, 1.1, 0.16 + 0.34 * near);
        this.b.wave(p, 12, DAWN.paintHot, 0.9, 0.9, true);
        this.b.wave(p, 7, DAWN.paintCool, 0.7, 0.8, true);
        this.b.flash(this.b.v3.set(p.x, p.y + 1.6, p.z), DAWN.hot, 1.4 + 2.6 * near, 0.5);
        this.b.shock(0.48, p);
        for (let i = 0; i < 36; i++) {
          const a = fx.rand(0, Math.PI * 2), r = fx.rand(0.3, 3.2);
          fx.streaks.spawn({ pos: this.b.v2.set(p.x + Math.cos(a) * r, p.y + fx.rand(0, 1), p.z + Math.sin(a) * r), vel: this.b.v1.set(Math.cos(a) * 1.4, fx.rand(4.5, 11), Math.sin(a) * 1.4), life: fx.rand(0.55, 1.0), width: 0.075, stretch: 0.08, color: DAWN.hot, colorEnd: DAWN.cool, drag: 1.1 });
        }
        fx.flashLight(this.b.v3, DAWN.light, 95, 0.6);
        const reached = this.cleansed.filter((c) => c.tick === sim.tick && c.unit !== ev.unit).map((c) => c.unit);
        this.cleansed.length = 0;
        if (unit) this.chorusReaches(sim, unit, reached);
        break;
      }
      case 'dirgeOfDusk': {
        // The mirror of the Chorus: the same tall light, the colour of the day's end, and it falls in place of rising.
        this.b.pillar(p, 0.45, 16, GLOAM.paintMid, 1.1, 0.5, true);
        // The shafts that fall round her are not drawn in her own eyes: a stride off, each stood as a white bar
        // through the middle of her view for a second. She sees the dusk fall on those it strikes instead.
        for (let i = 0; i < 8 && unit !== this.b.host.me(); i++) {
          const a = (i / 8) * Math.PI * 2 + fx.rand(-0.3, 0.3), r = fx.rand(1.3, 3.4);
          this.b.pillar(this.b.v2.set(p.x + Math.cos(a) * r, p.y, p.z + Math.sin(a) * r), fx.rand(0.08, 0.18), fx.rand(9, 15), GLOAM.paintHot, fx.rand(0.8, 1.2), 0.5, true);
        }
        this.b.wave(p, 12, GLOAM.paintHot, 0.9, 0.9, true);
        this.b.wave(p, 7, GLOAM.paintCool, 0.7, 0.8, true);
        this.b.flash(this.b.v3.set(p.x, p.y + 1.6, p.z), GLOAM.hot, 4, 0.5);
        this.b.shock(0.48, p);
        for (let i = 0; i < 36; i++) {
          const a = fx.rand(0, Math.PI * 2), r = fx.rand(0.3, 3.2);
          fx.streaks.spawn({ pos: this.b.v2.set(p.x + Math.cos(a) * r, p.y + fx.rand(5.5, 10), p.z + Math.sin(a) * r), vel: this.b.v1.set(0, -fx.rand(7, 13), 0), life: fx.rand(0.5, 0.95), width: 0.075, stretch: 0.085, color: GLOAM.hot, colorEnd: GLOAM.cool, drag: 0.8 });
        }
        fx.flashLight(this.b.v3, GLOAM.light, 95, 0.6);
        break;
      }
      default:
        return false;
    }
    return true;
  }

  /**
   * A Chorus of Dawn reaches every friend in the cleric's sight: a ribbon-trailing note of light arcs out from her
   * to each ally, blooming into a pillar and wave on arrival.
   */
  private chorusReaches(sim: WorldView, caster: Unit, reached: number[]): void {
    const { fx } = this.b;
    const me = this.b.host.me();
    const from = new THREE.Vector3(caster.pos.x, caster.pos.y + caster.height * 0.8, caster.pos.z);
    for (const id of reached) {
      const unit = sim.unit(id);
      if (!unit || !unit.alive) continue;
      const own = unit === me;
      const to = new THREE.Vector3(unit.pos.x, unit.pos.y + unit.height * (own ? 0.4 : 0.6), unit.pos.z);
      const delay = Math.max(0.14, chorusDelay(from.distanceTo(to)));
      const note = fx.sprite(DAWN.hot, 0.6);
      const ribbon = new RibbonTrail(0.28, 0.14, DAWN.hot, DAWN.cool, 0.9, 18);
      const at = new THREE.Vector3().copy(from);
      note.position.copy(at);
      let landed = false;
      fx.addTransient([note, ribbon.mesh], delay + 0.28, (t, dt) => {
        const flight = Math.min(1, (t * (delay + 0.28)) / delay);
        if (flight < 1) {
          at.lerpVectors(from, to, flight);
          at.y += Math.sin(flight * Math.PI) * Math.min(3, from.distanceTo(to) * 0.15);
          note.position.copy(at);
          note.material.opacity = this.b.clear(at);
          ribbon.step(at, dt);
          return;
        }
        note.visible = false;
        ribbon.step(null, dt);
        if (landed) return;
        landed = true;
        const feet = new THREE.Vector3(unit.pos.x, unit.pos.y, unit.pos.z);
        this.b.pillar(feet, 0.4, 7, DAWN.paintHot, 0.55, 0.25);
        this.b.wave(feet, 1.8, DAWN.paintHot, 0.6, 0.85, true);
        this.b.motes(unit, DAWN.hot, DAWN.mid, 14, 0.15);
        if (!own) this.b.flash(this.b.v2.set(unit.pos.x, unit.pos.y + unit.height * 0.6, unit.pos.z), DAWN.hot, 1.4, 0.3);
      });
    }
  }

  /**
   * The cleric's shield of holy light, worn for as long as it lasts: a shell of light that breathes, and goes
   * out when the shield is spent or broken. Under the player's own feet, a terrain-draped sacred ground sigil
   * conforms cleanly to stairs and slopes.
   */
  holyShield(unit: Unit, duration: number): void {
    const { fx } = this.b;
    const mine = unit === this.b.host.me();
    this.b.motes(unit, DAWN.hot, DAWN.mid, 8);
    if (mine) {
      const surface = zoneSurfaceMaterial(DAWN.paintMid, DAWN.paintHot, DAWN.paintHot, ZONE_STYLE.sacred, false, 0.82);
      const sheet = new GroundSheet(surface.material);
      const drapedAt = new THREE.Vector3(Infinity, Infinity, Infinity);
      let gone = -1;
      fx.addTransient([sheet.mesh], duration + 0.3, (t, dt) => {
        const age = t * (duration + 0.3);
        if (gone < 0 && (age >= duration || unit.shield <= 0 || !unit.alive)) gone = 0;
        if (gone >= 0) gone += dt;
        const show = Math.min(1, age / 0.18) * (gone < 0 ? 1 : Math.max(0, 1 - gone / 0.25));
        const feet = this.b.v2.set(unit.pos.x, unit.pos.y, unit.pos.z);
        if (drapedAt.distanceToSquared(feet) > 0.015) {
          drapedAt.copy(feet);
          sheet.drape(feet, 1.35, this.b.level, 0.06);
        }
        sheet.picture(1 + Math.sin(age * 5) * 0.035, age * 0.7);
        surface.material.opacity = 0.82 * show;
      });
      return;
    }
    const mat = shellMaterial(DAWN.paintMid, 0.42, DAWN.paintCool);
    const mesh = new THREE.Mesh(this.shellGeo, mat);
    mesh.onBeforeRender = tickLight;
    let gone = -1;
    fx.addTransient([mesh], duration + 0.3, (t, dt) => {
      const age = t * (duration + 0.3);
      if (gone < 0 && (age >= duration || unit.shield <= 0 || !unit.alive)) gone = 0;
      if (gone >= 0) gone += dt;
      const show = Math.min(1, age / 0.18) * (gone < 0 ? 1 : Math.max(0, 1 - gone / 0.25));
      const breath = 1 + Math.sin(age * 5) * 0.035;
      mesh.position.set(unit.pos.x, unit.pos.y + unit.height * 0.5, unit.pos.z);
      mesh.scale.set(unit.radius * 2.3 * breath, unit.height * 0.66 * breath, unit.radius * 2.3 * breath);
      mat.opacity = (0.42 + Math.sin(age * 5) * 0.06) * show;
    });
  }

  /** Someone was cleansed: a pale shell and motes of light. Who and when is kept, for a Chorus of Dawn to know whom it reached. */
  cleansedNow(ev: Extract<SimEvent, { type: 'cleanse' }>, sim: WorldView): void {
    const unit = sim.unit(ev.unit);
    if (this.cleansed.length >= 16) this.cleansed.shift();
    this.cleansed.push({ unit: ev.unit, tick: sim.tick });
    if (unit) {
      this.b.shell(unit, [1.2, 1.2, 1.0], 0.5, 0.3);
      this.b.motes(unit, WHITE, DAWN.mid, 8);
    }
  }

  /** Light comes down on a marked circle and stands there a moment: whoever it caught is held. */
  lightLanded(strike: number, at: THREE.Vector3, radius: number): void {
    const { fx } = this.b;
    this.zones.dropWarning(strike);
    // Shafts of light all over the circle. One column as wide as the circle would white out whatever stood behind it.
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + fx.rand(-0.3, 0.3), r = i === 0 ? 0 : radius * fx.rand(0.35, 0.85);
      const x = at.x + Math.cos(a) * r, z = at.z + Math.sin(a) * r;
      this.b.pillar(this.b.v2.set(x, fx.ground(x, z, at.y), z), i === 0 ? 0.4 : 0.16, fx.rand(5, 8), DAWN.paintMid, fx.rand(0.5, 0.8));
    }
    this.b.wave(at, radius, DAWN.paintHot, 0.45, 0.9, true);
    this.b.wave(at, radius * 0.6, DAWN.paintCool, 0.35, 0.6, true);
    const above = this.b.v3.set(at.x, at.y + 1.2, at.z);
    this.b.flash(above, DAWN.hot, 2.4, 0.3);
    this.b.shock(0.32, at);
    for (let i = 0; i < 24; i++) {
      const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * radius;
      fx.streaks.spawn({ pos: this.b.v2.set(at.x + Math.cos(a) * r, at.y + fx.rand(0.05, 0.6), at.z + Math.sin(a) * r), vel: this.b.v1.set(0, fx.rand(4.5, 10), 0), life: fx.rand(0.45, 0.8), width: 0.065, stretch: 0.08, color: DAWN.hot, colorEnd: DAWN.cool, drag: 1.1 });
    }
    fx.decal('consecrate', at, UP, radius * 0.85, 9);
    fx.flashLight(above, DAWN.light, 55, 0.4);
  }

  startSweep(unitId: number, palette: Palette, range: number, radius: number, stops: boolean): void {
    this.endSweep(unitId);
    const { fx } = this.b;
    const { material, length } = beamMaterial(palette.paintMid, palette.paintHot, 1);
    const beam = new THREE.Mesh(fx.beamGeo, material);
    beam.onBeforeRender = tickLight;
    const helixFx = energyBeamMaterial(palette.paintMid, palette.paintHot, 0.68, 3.0);
    const helix = new THREE.Mesh(fx.beamGeo, helixFx.material);
    const knot = fx.sprite(palette.hot, stops ? 0.95 : 1.25);
    fx.scene.add(beam, helix, knot);
    this.sweeps.set(unitId, { beam, length, helix, helixLength: helixFx.length, knot, age: 0, palette, range, radius, stops });
  }

  endSweep(unitId: number): void {
    const sweep = this.sweeps.get(unitId);
    if (!sweep) return;
    this.b.fx.scene.remove(sweep.beam, sweep.helix, sweep.knot);
    (sweep.beam.material as THREE.Material).dispose();
    (sweep.helix.material as THREE.Material).dispose();
    sweep.knot.material.dispose();
    this.sweeps.delete(unitId);
  }

  /**
   * A Dirge of Dusk falls on every foe it strikes, wherever they stand: a narrow shaft of the day's-end light comes
   * down on them with raining dusk-lance streaks, and rings out at their feet.
   */
  duskFalls(sim: WorldView, target: number): void {
    const unit = sim.unit(target);
    if (!unit || !this.b.seen(sim, unit)) return;
    const { fx } = this.b;
    const feet = new THREE.Vector3(unit.pos.x, unit.pos.y + 0.1, unit.pos.z);
    this.b.wave(feet, 1.9, GLOAM.paintHot, 0.6, 0.85, true);
    if (unit === this.b.host.me()) return;
    this.b.pillar(feet, 0.5, 12, GLOAM.paintMid, 0.9, 0.45);
    for (let i = 0; i < 16; i++) {
      const a = fx.rand(0, Math.PI * 2), r = fx.rand(0, 0.65);
      fx.streaks.spawn({ pos: this.b.v2.set(feet.x + Math.cos(a) * r, feet.y + fx.rand(3.5, 8), feet.z + Math.sin(a) * r), vel: this.b.v1.set(0, -fx.rand(8, 14), 0), life: fx.rand(0.38, 0.72), width: 0.06, stretch: 0.085, color: GLOAM.hot, colorEnd: GLOAM.cool, drag: 0.5 });
    }
    const chest = this.b.v3.set(unit.pos.x, unit.pos.y + unit.height * 0.6, unit.pos.z);
    this.b.flash(chest, GLOAM.hot, 1.6, 0.3);
    fx.flashLight(chest, GLOAM.light, 28, 0.35);
  }

  /** Takes everything of this out of the world, for a new sitting of play. */
  reset(): void {
    this.cleansed.length = 0;
    for (const id of [...this.sweeps.keys()]) this.endSweep(id);
  }

  /** A Reproach burns from the scepter along the cleric's aim for as long as it is held. */
  updateSweeps(sim: WorldView, dt: number, time: number): void {
    const { fx } = this.b;
    for (const [caster, sweep] of this.sweeps) {
      const unit = sim.unit(caster);
      if (!unit || !unit.alive) {
        this.endSweep(caster);
        continue;
      }
      sweep.age += dt;
      const eye = sim.eye(unit), dir = sim.aim(unit);
      let reach = sim.shotReach(unit.team, eye, dir, sweep.range).distance;
      if (sweep.stops) {
        // It ends on the first enemy in its way, as the rules have it.
        for (const t of sim.units) {
          if (!t.alive || t.removed || sim.isPhased(t) || !sim.isEnemy(unit, t)) continue;
          const d = rayCapsule(eye, dir, { x: t.pos.x, y: t.pos.y + t.radius, z: t.pos.z }, { x: t.pos.x, y: t.pos.y + t.height - t.radius, z: t.pos.z }, t.radius + CLERIC.reproach.beamRadius);
          if (d >= 0 && d < reach) reach = d;
        }
      }
      const from = this.b.muzzle(sim, caster, new THREE.Vector3());
      const to = this.b.cut(from, new THREE.Vector3(eye.x + dir.x * reach, eye.y + dir.y * reach, eye.z + dir.z * reach));
      const length = from.distanceTo(to);
      const open = Math.min(1, sweep.age / 0.08) * (1 + Math.sin(time * 34) * 0.12);
      const safeLen = Math.max(0.01, length);
      sweep.beam.position.copy(from);
      sweep.beam.lookAt(to);
      sweep.beam.scale.set(sweep.radius * open, sweep.radius * open, safeLen);
      sweep.length.value = length;
      sweep.helix.position.copy(from);
      sweep.helix.lookAt(to);
      sweep.helix.scale.set(sweep.radius * open * 1.65, sweep.radius * open * 1.65, safeLen);
      sweep.helixLength.value = length;
      sweep.knot.position.copy(to);
      sweep.knot.scale.setScalar(1.15 + Math.sin(time * 23) * 0.22);
      sweep.knot.material.opacity = this.b.clear(to);
      const way = this.b.v1.copy(to).sub(from).normalize();
      for (let i = 0; i < 3; i++) {
        const share = fx.rand(0.15, 1);
        fx.streaks.spawn({
          pos: this.b.v2.lerpVectors(from, to, share).add(fx.randomDir(this.b.v3).multiplyScalar(sweep.radius * 0.65 * share)),
          vel: this.b.v3.copy(way).multiplyScalar(fx.rand(6, 13)).setY(way.y * 8 + fx.rand(0.5, 2.2)),
          life: fx.rand(0.14, 0.3),
          width: 0.055,
          stretch: 0.075,
          color: sweep.palette.hot,
          colorEnd: sweep.palette.cool,
          drag: 2,
        });
      }
    }
  }
}
