// The rogue's own effects.

import * as THREE from 'three';
import { ROGUE } from '../../../sim/data';
import type { WorldView } from '../../world';
import type { SimEvent, Unit } from '../../../sim/types';
import type { V3 } from '../../../sim/vec';
import { WaysBack } from '../../feel/feel';
import { GroundSheet, type RGB, UP, shockMap, tv } from '../fx';
import { shaftMaterial, tickLight } from '../lightShapes';
import type { Brush } from './brush';
import { BLOOD, DUSK, DUST, DUST_END, SHADE, SHADE_END, STEEL, VENOM } from './palettes';
import { markMap } from './pictures';
import type { HeroFx } from './views';

export class RogueFx implements HeroFx {
  private readonly marks = new Map<number, THREE.Sprite>();
  /** Steps through space, to know one that goes back the way it came. */
  readonly ways = new WaysBack();
  /** The player's own way back along a Duskstep while it is open: the mark where she left. */
  private door: { unit: number; closed: boolean } | null = null;
  /** Rogues hidden in a shroud, to see them come out of it. */
  private readonly veiled = new Set<number>();

  constructor(private readonly b: Brush) {}

  /** What is drawn as one of the rogue's abilities is cast. False when the ability is not theirs. */
  cast(ev: Extract<SimEvent, { type: 'cast' }>, sim: WorldView, unit: Unit, feet: THREE.Vector3, chest: THREE.Vector3): boolean {
    switch (ev.ability) {
      case 'nightshroud':
        this.b.puff(chest, [0.2, 0.14, 0.3], [0.4, 0.34, 0.5], 12, [0.6, 1.9], 0.6, 1.4);
        this.b.sparks(chest, null, DUSK, 8, 3, 0.12, -1);
        break;
      case 'killingMark': {
        const from = this.b.muzzle(sim, ev.unit, new THREE.Vector3());
        if (this.b.seen(sim, unit)) this.b.link(from, tv(ev.pos), DUSK, 0.03, 0.25);
        break;
      }
      case 'strewnCaltrops': {
        // A handful of iron, bouncing where it lands.
        const at = tv(ev.pos);
        this.b.scraps(this.b.v3.set(at.x, at.y + 0.4, at.z), UP, [0.74, 0.76, 0.84], 16, 5, 0.08);
        this.b.sparks(this.b.v3, UP, DUSK, 8, 4, 0.1, 9);
        break;
      }
      case 'slipAway':
        this.b.puff(chest, [0.3, 0.24, 0.4], [0.5, 0.45, 0.6], 9, [0.5, 1.6], 0.5, 1.3);
        this.b.sparks(chest, null, DUSK, 6, 3, 0.11, -1);
        break;
      case 'bloodUp':
        // No hiding in this one: she flares red and runs.
        this.b.flash(chest, BLOOD.hot, 1.7, 0.25);
        this.b.sparks(chest, null, BLOOD, 12, 5, 0.13, -1);
        this.b.wave(feet, 1.7, BLOOD.paintMid, 0.3, 0.75, true);
        break;
      case 'runThrough':
        this.b.flash(chest, DUSK.hot, 1.3, 0.18);
        break;
      case 'partingGift':
        // She kicks off backward. The blades she leaves are drawn as shots.
        this.b.puff(feet, DUST, DUST_END, 5, [0.4, 1.3], 0.45, 1.3);
        this.b.sparks(chest, null, VENOM, 6, 4, 0.11, 2);
        break;
      default:
        return false;
    }
    return true;
  }

  /** What is drawn as one of the rogue's abilities goes off around a spot. False when the ability is not theirs. */
  burst(ev: Extract<SimEvent, { type: 'burst' }>, sim: WorldView, p: THREE.Vector3, unit: Unit | undefined): boolean {
    const { fx } = this.b;
    switch (ev.ability) {
      case 'hundredKnives': {
        // Steel in every direction at once, out to as far as it reaches. From her own eyes the knives leave her a
        // stride out and small: thrown from her eye they were great white blots across the view.
        const own = unit === this.b.host.me();
        const middle = this.b.v3.set(p.x, p.y + 1.1, p.z).clone();
        this.b.wave(p, ev.radius, unit ? this.b.rim(DUSK, unit.team) : DUSK.paintHot, 0.3, 0.95, true);
        this.b.wave(p, ev.radius * 0.6, DUSK.paintMid, 0.22, own ? 0.35 : 0.6, true);
        this.b.flash(middle, DUSK.hot, 2.4, 0.2);
        const out = own ? 1.5 : 0;
        for (let i = 0; i < 44; i++) {
          const a = (i / 44) * Math.PI * 2 + fx.rand(-0.05, 0.05), speed = ev.radius / 0.24;
          const from = this.b.v2.set(middle.x + Math.cos(a) * out, middle.y - (own ? 0.25 : 0), middle.z + Math.sin(a) * out);
          fx.glow.spawn({ pos: from, vel: this.b.v1.set(Math.cos(a) * speed, fx.rand(-1.5, 2.5), Math.sin(a) * speed), life: fx.rand(0.2, 0.26) * (1 - out / ev.radius), size: own ? [0.09, 0.03] : [0.16, 0.04], color: [1.3, 1.3, 1.5], colorEnd: DUSK.mid, drag: 0.2 });
        }
        fx.flashLight(middle, DUSK.light, 50, 0.3);
        break;
      }
      case 'moonlessHour': {
        // Dusk rolls out over everyone it hides.
        this.b.wave(p, ev.radius, unit ? this.b.rim(DUSK, unit.team) : DUSK.paintHot, 0.7, 0.85, true);
        this.b.wave(p, ev.radius * 0.6, DUSK.paintCool, 0.55, 0.6, true);
        for (let i = 0; i < 20; i++) {
          const a = (i / 20) * Math.PI * 2;
          this.b.fog({ pos: this.b.v2.set(p.x + Math.cos(a), p.y + 0.6, p.z + Math.sin(a)), vel: this.b.v1.set(Math.cos(a) * ev.radius * 1.3, fx.rand(0.3, 1.2), Math.sin(a) * ev.radius * 1.3), life: fx.rand(0.6, 0.9), size: [0.7, 2.2], color: [0.34, 0.26, 0.48], colorEnd: [0.55, 0.5, 0.66], alpha: 0.42, drag: 2.2 });
        }
        this.b.flash(this.b.v3.set(p.x, p.y + 1.2, p.z), DUSK.hot, 2.6, 0.35);
        break;
      }
      default:
        return false;
    }
    return true;
  }

  /** Someone fell: a mark over their head goes with them. */
  fell(ev: Extract<SimEvent, { type: 'death' }>): void {
    // A rogue who falls in her shroud does not come out of it in a burst when she rises again.
    this.veiled.delete(ev.unit);
    this.marks.get(ev.unit)?.removeFromParent();
    this.marks.delete(ev.unit);
  }

  /** A rogue goes into her shroud, or comes out of it in a burst. */
  stance(ev: Extract<SimEvent, { type: 'stance' }>, unit: Unit): void {
    if (ev.stance === 'veiled') this.veiled.add(ev.unit);
    else if (this.veiled.delete(ev.unit) && unit.alive) this.unveiled(unit);
  }

  /** The rogue's mark is set over its victim's head. */
  marked(ev: Extract<SimEvent, { type: 'effect' }>, sim: WorldView): void {
    const { fx } = this.b;
    const unit = sim.unit(ev.unit);
    if (!unit || this.marks.has(ev.unit)) return;
    const mark = new THREE.Sprite(new THREE.SpriteMaterial({ map: markMap(), color: new THREE.Color(...DUSK.paintHot), transparent: true, depthWrite: false, toneMapped: false }));
    mark.scale.setScalar(0.62);
    mark.renderOrder = 30;
    fx.scene.add(mark);
    this.marks.set(ev.unit, mark);
    this.b.flash(this.b.v3.set(unit.pos.x, unit.pos.y + unit.height * 0.6, unit.pos.z), DUSK.hot, 1.4, 0.3);
  }

  /** The rogue's mark is lifted. */
  unmarked(ev: Extract<SimEvent, { type: 'effectEnd' }>): void {
    const mark = this.marks.get(ev.unit);
    if (mark) {
      mark.removeFromParent();
      mark.material.dispose();
      this.marks.delete(ev.unit);
    }
  }

  /**
   * The rogue's Duskstep. Stepping out, her shadow is torn loose where she stood and pulled along after her, and she
   * lands in a ring of dusk; while she can still go back, she alone sees the spot she left, marked on the ground.
   * Going back, the mark is gone and the dusk rushes in on her from all round.
   */
  duskstep(unit: Unit, from: V3, to: V3, back: boolean): void {
    const { fx } = this.b;
    const own = unit === this.b.host.me();
    const a = tv(from).setY(from.y + 0.95), b = tv(to).setY(to.y + 0.95);
    const length = a.distanceTo(b);
    // Her shadow, in wisps, dragged from where she was to where she is.
    if (length > 0.5) {
      const way = new THREE.Vector3().subVectors(b, a).normalize();
      const at = new THREE.Vector3(), vel = new THREE.Vector3();
      for (let i = 0; i < 24; i++) {
        at.lerpVectors(a, b, fx.rand(0, 0.8)).add(fx.randomDir(this.b.v1).multiplyScalar(fx.rand(0, 0.35)));
        at.y += fx.rand(-0.7, 0.6);
        vel.copy(way).multiplyScalar(length * fx.rand(1.4, 2.6));
        this.b.fog({ pos: at, vel, life: fx.rand(0.22, 0.42), size: [0.55, 0.15], color: SHADE, colorEnd: SHADE_END, alpha: 0.55, drag: 3.5 });
      }
    }
    this.b.puff(a, [0.2, 0.14, 0.3], [0.4, 0.34, 0.5], 6, [0.5, 1.5], 0.55, 1.2);
    this.b.sparks(a, null, DUSK, 14, 3, 0.16, -2);
    // A streak of dusk along the way, for those watching. Her own eye is at one end of it, where it would be a
    // wedge across the view: she sees the wisps instead.
    if (!own) {
      const streak = new THREE.Mesh(fx.beamGeo, fx.flatMat(DUSK.paintMid, 0.55, false));
      streak.position.copy(a);
      streak.lookAt(b);
      fx.addTransient([streak], 0.22, (t) => {
        streak.scale.set(0.3 * (1 - t), 0.55 * (1 - t), length);
        (streak.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - t);
      });
    }
    const feet = tv(to);
    if (back) {
      if (this.door?.unit === unit.id) this.door.closed = true;
      // Dusk rushing in on her from all round, onto her middle, and a ring on the ground closing on her feet.
      const heart = own ? new THREE.Vector3(to.x, to.y + 0.6, to.z) : b;
      for (let i = 0; i < 22; i++) {
        const dir = fx.randomDir(this.b.v1);
        dir.y = Math.abs(dir.y) * 0.6;
        const reach = fx.rand(1.6, 2.4);
        const life = fx.rand(0.18, 0.26);
        fx.glow.spawn({ pos: this.b.v2.copy(heart).addScaledVector(dir, reach), vel: this.b.v3.copy(dir).multiplyScalar(-reach / life), life, size: [0.16, 0.05], color: DUSK.hot, colorEnd: DUSK.mid, drag: 0 });
      }
      this.closing(feet, 2.6, DUSK.paintMid, 0.28);
      this.b.flash(b, DUSK.hot, 1.8, 0.22);
      if (!own) this.b.puff(b, [0.2, 0.14, 0.3], [0.4, 0.34, 0.5], 5, [0.5, 1.3], 0.5, 0.8);
    } else {
      this.b.wave(feet, 2.3, DUSK.paintMid, 0.45, 0.8, true);
      // Dust and dusk thrown low off her landing, below her own eye.
      for (let i = 0; i < 12; i++) {
        const angle = fx.rand(0, Math.PI * 2), speed = fx.rand(2.5, 5);
        this.b.fog({ pos: this.b.v2.set(feet.x + Math.cos(angle) * 0.5, feet.y + 0.2, feet.z + Math.sin(angle) * 0.5), vel: this.b.v1.set(Math.cos(angle) * speed, fx.rand(0.2, 0.8), Math.sin(angle) * speed), life: fx.rand(0.35, 0.55), size: [0.4, 1.1], color: SHADE, colorEnd: SHADE_END, alpha: 0.4, drag: 3 });
      }
      if (!own) {
        this.b.puff(b, [0.2, 0.14, 0.3], [0.4, 0.34, 0.5], 6, [0.5, 1.5], 0.55, 1.2);
        this.b.sparks(b, null, DUSK, 12, 3, 0.16, -2);
      }
      if (own) this.doorway(unit, tv(from));
    }
  }

  /** A ring that closes in over the ground on a point, following steps and slopes. */
  private closing(pos: THREE.Vector3, radius: number, color: RGB, life = 0.3): void {
    const sheet = new GroundSheet(this.b.fx.drawnMat(shockMap(), color, 0.9, true));
    sheet.drape(pos, radius, this.b.level, 0.07);
    this.b.fx.addTransient([sheet.mesh], life, (t) => {
      sheet.picture(1 - 0.88 * t * t);
      sheet.material.opacity = 0.9 * Math.min(1, t * 5) * (1 - 0.6 * t);
    });
  }

  /**
   * The spot the player's rogue stepped out of, while a second press can still take her back there: a ring of dusk
   * on the ground with a faint column over it and motes rising, seen by her alone. It thins as the time runs out.
   */
  private doorway(unit: Unit, feet: THREE.Vector3): void {
    const { fx } = this.b;
    if (this.door) this.door.closed = true;
    const door = { unit: unit.id, closed: false };
    this.door = door;
    const life = ROGUE.duskstep.returnWindow;
    const ringMat = fx.drawnMat(shockMap(), DUSK.paintMid, 0.75, true);
    const sheet = new GroundSheet(ringMat);
    sheet.drape(feet, 0.95, this.b.level, 0.05);
    const { material: columnMat, height: columnHeight } = shaftMaterial(DUSK.paintMid, 0.22);
    const column = new THREE.Mesh(this.b.pillarGeo, columnMat);
    column.position.copy(feet);
    column.scale.set(0.34, 1.9, 0.34);
    columnHeight.value = 1.9;
    column.onBeforeRender = tickLight;
    let age = 0, drift = 0;
    fx.addTransient([sheet.mesh, column], life, (t, dt) => {
      age += dt;
      if (!door.closed && !unit.alive) door.closed = true;
      if (door.closed) {
        sheet.mesh.visible = column.visible = false;
        return;
      }
      // It opens at once, breathes while it waits, and thins away over its last second.
      const open = Math.min(1, age / 0.25) * Math.min(1, (1 - t) * life);
      const breath = 0.85 + 0.15 * Math.sin(age * 5.5);
      sheet.picture(0.8 + 0.08 * Math.sin(age * 3), age * 0.6);
      ringMat.opacity = 0.75 * open * breath;
      columnMat.opacity = 0.22 * open * breath;
      drift += dt * 16 * open;
      while (drift >= 1) {
        drift -= 1;
        const angle = fx.rand(0, Math.PI * 2), r = fx.rand(0.3, 0.85);
        fx.glow.spawn({ pos: this.b.v2.set(feet.x + Math.cos(angle) * r, feet.y + 0.1, feet.z + Math.sin(angle) * r), vel: this.b.v1.set(0, fx.rand(0.8, 1.8), 0), life: fx.rand(0.6, 1), size: [0.12, 0.02], color: DUSK.hot, colorEnd: DUSK.cool, drag: 0.6 });
      }
    });
  }

  /**
   * A rogue coming out of her shroud, seen by everyone else: the dusk she was hidden in thrown off her all at
   * once, with a crack of sparks. Her own eyes are told at the edges of sight.
   */
  private unveiled(unit: Unit): void {
    if (unit === this.b.host.me()) return;
    const { fx } = this.b;
    const chest = new THREE.Vector3(unit.pos.x, unit.pos.y + unit.height * 0.55, unit.pos.z);
    for (let i = 0; i < 14; i++) {
      const dir = fx.randomDir(this.b.v1);
      dir.y *= 0.5;
      this.b.fog({ pos: this.b.v2.copy(chest).addScaledVector(dir, 0.3), vel: this.b.v3.copy(dir).multiplyScalar(fx.rand(2.5, 4.5)), life: fx.rand(0.3, 0.55), size: [0.5, 1.2], color: SHADE, colorEnd: SHADE_END, alpha: 0.5, drag: 3.5 });
    }
    this.b.sparks(chest, null, DUSK, 10, 5, 0.14, 2);
    this.b.flash(chest, DUSK.hot, 1.2, 0.16);
  }

  /** Hundred Knives reaches a foe: steel strikes them from her side, high and low, in sprays of sparks. */
  knivesStrike(sim: WorldView, ev: Extract<SimEvent, { type: 'damage' }>): void {
    const target = sim.unit(ev.target);
    if (!target || target === this.b.host.me() || !this.b.seen(sim, target)) return;
    const source = sim.unit(ev.source);
    const into = new THREE.Vector3(target.pos.x - (source?.pos.x ?? target.pos.x), 0, target.pos.z - (source?.pos.z ?? target.pos.z + 1));
    if (into.lengthSq() < 1e-6) into.set(0, 0, 1);
    into.normalize();
    // Struck on the side that faces her.
    const face = new THREE.Vector3(target.pos.x - into.x * target.radius, 0, target.pos.z - into.z * target.radius);
    for (const up of [0.35, 0.55, 0.75]) {
      const at = this.b.v3.set(face.x + this.b.fx.rand(-0.15, 0.15), target.pos.y + target.height * up, face.z + this.b.fx.rand(-0.15, 0.15));
      this.b.sparks(at, into, STEEL, 5, 7, 0.11, 9);
    }
    const chest = this.b.v3.set(face.x, target.pos.y + target.height * 0.55, face.z);
    this.b.flash(chest, DUSK.hot, 0.9, 0.14);
    this.b.fx.flashLight(chest, DUSK.light, 18, 0.2);
  }

  /** Takes everything of this out of the world, for a new sitting of play. */
  reset(): void {
    this.ways.clear();
    if (this.door) this.door.closed = true;
    this.door = null;
    this.veiled.clear();
    for (const mark of this.marks.values()) {
      mark.removeFromParent();
      mark.material.dispose();
    }
    this.marks.clear();
  }

  /** The rogue's mark hangs over its victim's head. */
  updateMarks(sim: WorldView, time: number): void {
    for (const [id, mark] of this.marks) {
      const unit = sim.unit(id);
      mark.visible = unit !== undefined && unit.alive && this.b.seen(sim, unit);
      if (unit) mark.position.set(unit.pos.x, unit.pos.y + unit.height + 0.75 + Math.sin(time * 3) * 0.05, unit.pos.z);
      mark.material.opacity = 0.8 + Math.sin(time * 7) * 0.2;
    }
  }
}
