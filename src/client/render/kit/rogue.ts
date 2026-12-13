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

interface MarkView {
  group: THREE.Group;
  prism: THREE.Mesh;
  eye: THREE.Sprite;
  prismMat: THREE.MeshStandardMaterial;
  eyeMat: THREE.SpriteMaterial;
}

export class RogueFx implements HeroFx {
  private readonly marks = new Map<number, MarkView>();
  private readonly markGeo = new THREE.OctahedronGeometry(0.22, 0);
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
        this.b.sparks(chest, UP, BLOOD, 18, 7, 0.14, -1);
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
        // Blazing razor-sharp steel streaks exploding outward in a 3D dome, plus crisp shockwave.
        const own = unit === this.b.host.me();
        const middle = this.b.v3.set(p.x, p.y + 1.1, p.z).clone();
        this.b.wave(p, ev.radius, unit ? this.b.rim(DUSK, unit.team) : DUSK.paintHot, 0.3, 0.95, true);
        this.b.wave(p, ev.radius * 0.6, DUSK.paintMid, 0.22, own ? 0.35 : 0.6, true);
        this.b.ring(middle, UP, ev.radius * 0.74, DUSK.paintHot, 0.28);
        this.b.flash(middle, DUSK.hot, 2.4, 0.2);
        this.b.shock(0.4, p);
        const out = own ? 1.5 : 0.15;
        for (let i = 0; i < 52; i++) {
          const a = (i / 52) * Math.PI * 2 + fx.rand(-0.04, 0.04);
          const elev = fx.rand(-0.22, 0.38);
          const speed = ev.radius / 0.22;
          const dx = Math.cos(a) * Math.cos(elev), dz = Math.sin(a) * Math.cos(elev), dy = Math.sin(elev);
          const from = this.b.v2.set(middle.x + dx * out, middle.y - (own ? 0.25 : 0) + dy * out, middle.z + dz * out);
          fx.streaks.spawn({
            pos: from,
            vel: this.b.v1.set(dx * speed, dy * speed + fx.rand(-0.8, 1.6), dz * speed),
            life: fx.rand(0.18, 0.26) * (1 - out / ev.radius),
            width: own ? 0.04 : 0.065,
            stretch: 0.095,
            color: i % 3 === 0 ? [1.55, 1.55, 1.7] : DUSK.hot,
            colorEnd: DUSK.cool,
            drag: 0.25,
          });
        }
        fx.flashLight(middle, DUSK.light, 55, 0.3);
        break;
      }
      case 'moonlessHour': {
        // Dusk rolls out over everyone it hides, with swirling twilight streaks and a pulse wave.
        this.b.wave(p, ev.radius, unit ? this.b.rim(DUSK, unit.team) : DUSK.paintHot, 0.7, 0.85, true);
        this.b.wave(p, ev.radius * 0.6, DUSK.paintCool, 0.55, 0.6, true);
        this.b.shock(0.35, p);
        for (let i = 0; i < 22; i++) {
          const a = (i / 22) * Math.PI * 2;
          this.b.fog({ pos: this.b.v2.set(p.x + Math.cos(a), p.y + 0.6, p.z + Math.sin(a)), vel: this.b.v1.set(Math.cos(a) * ev.radius * 1.3, fx.rand(0.3, 1.2), Math.sin(a) * ev.radius * 1.3), life: fx.rand(0.6, 0.9), size: [0.7, 2.2], color: [0.34, 0.26, 0.48], colorEnd: [0.55, 0.5, 0.66], alpha: 0.42, drag: 2.2 });
          fx.streaks.spawn({
            pos: this.b.v2.set(p.x + Math.cos(a) * 1.2, p.y + fx.rand(0.4, 1.6), p.z + Math.sin(a) * 1.2),
            vel: this.b.v1.set(-Math.sin(a) * 4 + Math.cos(a) * ev.radius * 1.1, fx.rand(0.5, 2.2), Math.cos(a) * 4 + Math.sin(a) * ev.radius * 1.1),
            life: fx.rand(0.38, 0.65),
            width: 0.06,
            stretch: 0.075,
            color: DUSK.hot,
            colorEnd: DUSK.cool,
            drag: 2.2,
          });
        }
        this.b.flash(this.b.v3.set(p.x, p.y + 1.2, p.z), DUSK.hot, 2.6, 0.35);
        break;
      }
      default:
        return false;
    }
    return true;
  }

  private disposeMark(unitId: number): void {
    const mark = this.marks.get(unitId);
    if (!mark) return;
    mark.group.removeFromParent();
    mark.prismMat.dispose();
    mark.eyeMat.dispose();
    this.marks.delete(unitId);
  }

  /** Someone fell: a mark over their head goes with them. */
  fell(ev: Extract<SimEvent, { type: 'death' }>): void {
    // A rogue who falls in her shroud does not come out of it in a burst when she rises again.
    this.veiled.delete(ev.unit);
    this.disposeMark(ev.unit);
  }

  /** A rogue goes into her shroud, or comes out of it in a burst. */
  stance(ev: Extract<SimEvent, { type: 'stance' }>, unit: Unit): void {
    if (ev.stance === 'veiled') this.veiled.add(ev.unit);
    else if (this.veiled.delete(ev.unit) && unit.alive) this.unveiled(unit);
  }

  /** The rogue's spinning 3D luminous diamond prism mark is set over its victim's head. */
  marked(ev: Extract<SimEvent, { type: 'effect' }>, sim: WorldView): void {
    const { fx } = this.b;
    const unit = sim.unit(ev.unit);
    if (!unit || this.marks.has(ev.unit)) return;
    const group = new THREE.Group();
    const prismMat = new THREE.MeshStandardMaterial({
      color: 0xc28cff,
      emissive: 0x8f38ff,
      emissiveIntensity: 1.4,
      metalness: 0.5,
      roughness: 0.22,
      transparent: true,
      opacity: 0.88,
      flatShading: true,
    });
    const prism = new THREE.Mesh(this.markGeo, prismMat);
    prism.scale.set(0.82, 1.55, 0.82);
    prism.renderOrder = 29;
    const eyeMat = new THREE.SpriteMaterial({
      map: markMap(),
      color: new THREE.Color(...DUSK.paintHot),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const eye = new THREE.Sprite(eyeMat);
    eye.scale.setScalar(0.68);
    eye.renderOrder = 30;
    group.add(prism, eye);
    fx.scene.add(group);
    this.marks.set(ev.unit, { group, prism, eye, prismMat, eyeMat });
    this.b.flash(this.b.v3.set(unit.pos.x, unit.pos.y + unit.height * 0.6, unit.pos.z), DUSK.hot, 1.4, 0.3);
  }

  /** The rogue's mark is lifted. */
  unmarked(ev: Extract<SimEvent, { type: 'effectEnd' }>): void {
    this.disposeMark(ev.unit);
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
    // Her shadow, in wisps and violet streaks, dragged from where she was to where she is.
    if (length > 0.5) {
      const way = new THREE.Vector3().subVectors(b, a).normalize();
      const at = new THREE.Vector3(), vel = new THREE.Vector3();
      for (let i = 0; i < 24; i++) {
        at.lerpVectors(a, b, fx.rand(0, 0.8)).add(fx.randomDir(this.b.v1).multiplyScalar(fx.rand(0, 0.35)));
        at.y += fx.rand(-0.7, 0.6);
        vel.copy(way).multiplyScalar(length * fx.rand(1.4, 2.6));
        this.b.fog({ pos: at, vel, life: fx.rand(0.22, 0.42), size: [0.55, 0.15], color: SHADE, colorEnd: SHADE_END, alpha: 0.55, drag: 3.5 });
        if (i % 2 === 0) {
          fx.streaks.spawn({ pos: at, vel, life: fx.rand(0.18, 0.34), width: 0.055, stretch: 0.075, color: DUSK.hot, colorEnd: DUSK.cool, drag: 3.0 });
        }
      }
    }
    this.b.puff(a, [0.2, 0.14, 0.3], [0.4, 0.34, 0.5], 6, [0.5, 1.5], 0.55, 1.2);
    this.b.sparks(a, null, DUSK, 14, 4, 0.16, -2);
    // A streak of dusk along the way, for those watching. Her own eye is at one end of it, where it would be a
    // wedge across the view: she sees the wisps instead.
    if (!own) this.b.streak(a, b, DUSK);
    const feet = tv(to);
    if (back) {
      if (this.door?.unit === unit.id) this.door.closed = true;
      // Dusk rushing in on her from all round, onto her middle, and a ring on the ground closing on her feet.
      const heart = own ? new THREE.Vector3(to.x, to.y + 0.6, to.z) : b;
      for (let i = 0; i < 26; i++) {
        const dir = fx.randomDir(this.b.v1);
        dir.y = Math.abs(dir.y) * 0.6;
        const reach = fx.rand(1.6, 2.6);
        const life = fx.rand(0.16, 0.24);
        fx.streaks.spawn({ pos: this.b.v2.copy(heart).addScaledVector(dir, reach), vel: this.b.v3.copy(dir).multiplyScalar(-reach / life), life, width: 0.055, stretch: 0.075, color: DUSK.hot, colorEnd: DUSK.mid, drag: 0 });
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
        this.b.sparks(b, null, DUSK, 12, 4, 0.16, -2);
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
   * on the ground with a faint column over it and swirling streaks rising, seen by her alone.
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
        fx.streaks.spawn({ pos: this.b.v2.set(feet.x + Math.cos(angle) * r, feet.y + 0.1, feet.z + Math.sin(angle) * r), vel: this.b.v1.set(-Math.sin(angle) * 1.1, fx.rand(1.4, 2.8), Math.cos(angle) * 1.1), life: fx.rand(0.45, 0.8), width: 0.045, stretch: 0.07, color: DUSK.hot, colorEnd: DUSK.cool, drag: 0.8 });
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
    this.b.sparks(chest, null, DUSK, 12, 5.5, 0.14, 2);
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
    for (const id of [...this.marks.keys()]) this.disposeMark(id);
  }

  /** The rogue's spinning 3D diamond mark hangs over its victim's head. */
  updateMarks(sim: WorldView, time: number): void {
    for (const [id, mark] of this.marks) {
      const unit = sim.unit(id);
      mark.group.visible = unit !== undefined && unit.alive && this.b.seen(sim, unit);
      if (unit) {
        mark.group.position.set(unit.pos.x, unit.pos.y + unit.height + 0.8 + Math.sin(time * 3.4) * 0.06, unit.pos.z);
      }
      mark.prism.rotation.y = time * 2.4;
      mark.prism.rotation.z = Math.sin(time * 2.1) * 0.18;
      const pulse = 0.8 + Math.sin(time * 7) * 0.2;
      mark.prismMat.opacity = 0.82 * pulse;
      mark.eyeMat.opacity = pulse;
    }
  }
}
