// Circles laid on the ground and the domes that stand over some of them, and the marks where something is about to strike.

import * as THREE from 'three';
import { PYROMANCER } from '../../../sim/data';
import type { WorldView } from '../../world';
import type { SimEvent, ZoneKind } from '../../../sim/types';
import { glowMap } from '../viewmodel';
import { FIRE, GroundSheet, type Palette, UP, heatMap, shockMap, sigilMap, tv } from '../fx';
import type { Brush } from './brush';
import { BY_ZONE, CARRIED, DUSK, FOE_RIM, LEAF, SUN, WHITE } from './palettes';
import { DOME_NEAR, domeMat } from './pictures';
import { FADE } from './views';

interface ZoneView {
  kind: ZoneKind;
  palette: Palette;
  pos: THREE.Vector3;
  radius: number;
  fill: GroundSheet;
  sigil: GroundSheet;
  dome: THREE.Mesh | null;
  /** Solid things that stand in the circle for as long as it lasts: the briars of a Briar Patch. */
  growth: THREE.Mesh[];
  /** Where the circle was last laid over the ground. A carried one is laid again as it goes. */
  laid: THREE.Vector3;
  age: number;
  /** Seconds since it ended, or -1 while it lasts. */
  ending: number;
  /** How brightly a dome flares, 0 to 1: as it comes down, and where a blow glances off it. */
  flare: number;
  /** Seconds since a blow last rippled over a dome. */
  rippled: number;
}

/** A mark on the ground where something is about to come down. */
interface Warning {
  fill: GroundSheet;
  edge: GroundSheet;
  sweep: GroundSheet | null;
  enemy: boolean;
  delay: number;
  age: number;
  /** What is falling toward the mark, if anything is. */
  falling: THREE.Object3D | null;
  from: THREE.Vector3;
  to: THREE.Vector3;
}

export class Zones {
  private readonly zones = new Map<number, ZoneView>();
  /** What is shown where a strike is on its way, by strike. */
  private readonly warnings = new Map<number, Warning>();
  readonly domeGeo = new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  /** A briar: darker and greener than a root. */
  readonly briarMat = new THREE.MeshStandardMaterial({ color: 0x4f5a26, emissive: 0x1c2410, roughness: 0.95, metalness: 0, flatShading: true });

  constructor(private readonly b: Brush) {
    this.briarMat.userData.shared = true;
  }

  /** A circle has run its time, or was put out: it fades, and a dome over it lifts. */
  ended(ev: Extract<SimEvent, { type: 'zoneEnd' }>): void {
    const zone = this.zones.get(ev.zone);
    if (zone && zone.ending < 0) {
      zone.ending = 0;
      if (zone.dome) this.domeLifts(zone);
    }
  }

  /** A circle on the ground that fills as the moment comes, with whatever is falling on it. */
  warn(strike: number, at: THREE.Vector3, radius: number, delay: number, team: number, falling: THREE.Object3D | null, palette: Palette = FIRE): void {
    this.dropWarning(strike);
    const { fx } = this.b;
    const enemy = !this.b.friendly(team);
    const fill = new GroundSheet(fx.drawnMat(heatMap(), enemy ? FOE_RIM : palette.paintMid, enemy ? 0.56 : 0.5, false));
    const edge = new GroundSheet(fx.drawnMat(sigilMap(), this.b.rim(palette, team), 0.9));
    fill.drape(at, radius, this.b.level, 0.07);
    edge.like(fill);
    fill.picture(0);
    edge.mesh.renderOrder = 1;
    let sweep: GroundSheet | null = null;
    if (enemy) {
      sweep = new GroundSheet(fx.drawnMat(shockMap(), FOE_RIM, 0.92, true));
      sweep.like(fill);
      sweep.mesh.renderOrder = 2;
      fx.scene.add(sweep.mesh);
    }
    fx.scene.add(fill.mesh, edge.mesh);
    // It comes in on a slant, the way the great meteor does.
    const from = at.clone();
    if (falling) {
      from.add(this.b.v1.set(-4.5, 17, 5.5));
      falling.position.copy(from);
      fx.scene.add(falling);
    }
    this.warnings.set(strike, { fill, edge, sweep, enemy, delay, age: 0, falling, from, to: at.clone() });
  }

  dropWarning(strike: number): void {
    const warning = this.warnings.get(strike);
    if (!warning) return;
    this.b.fx.scene.remove(warning.fill.mesh, warning.edge.mesh);
    warning.fill.dispose();
    warning.edge.dispose();
    if (warning.sweep) {
      this.b.fx.scene.remove(warning.sweep.mesh);
      warning.sweep.dispose();
    }
    if (warning.falling) {
      this.b.fx.scene.remove(warning.falling);
      warning.falling.traverse((node) => ((node as THREE.Mesh).material as THREE.Material | undefined)?.dispose());
    }
    this.warnings.delete(strike);
  }

  zoneBegan(ev: Extract<SimEvent, { type: 'zone' }>): void {
    const { fx } = this.b;
    const palette = BY_ZONE[ev.kind];
    const pos = tv(ev.pos);
    // A trail of fire is a row of small fires that run into each other: a soft pool of heat under each, and no rim.
    const fill = new GroundSheet(fx.drawnMat(ev.kind === 'emberTrail' ? glowMap() : heatMap(), palette.paintMid, 0.34, true));
    const sigil = new GroundSheet(fx.drawnMat(sigilMap(), this.b.rim(palette, ev.team), 0.9));
    fill.drape(pos, ev.radius, this.b.level, 0.06);
    sigil.like(fill);
    sigil.mesh.renderOrder = 1;
    let dome: THREE.Mesh | null = null;
    if (ev.kind === 'aegis') {
      dome = new THREE.Mesh(this.domeGeo, domeMat(fx, palette.paintMid));
      dome.position.copy(pos);
      dome.scale.setScalar(ev.radius);
      dome.renderOrder = 2;
      fx.scene.add(dome);
    }
    fx.scene.add(fill.mesh, sigil.mesh);
    const growth = ev.kind === 'briarPatch' ? this.briars(pos, ev.radius) : [];
    this.zones.set(ev.zone, { kind: ev.kind, palette, pos, radius: ev.radius, fill, sigil, dome, growth, laid: pos.clone(), age: 0, ending: -1, flare: dome ? 1 : 0, rippled: 9 });
    if (ev.kind === 'hemlockCloud') {
      fx.decal('blight', pos, UP, ev.radius * 0.9, Math.max(ev.duration + 2, 10));
      // The flask's own splash announced it. The cloud is the thing to see, and it is drawn as it hangs there.
      return;
    }
    if (ev.kind === 'cinderPatch') {
      // Burning ground comes with no ceremony: the bolt's own splash announced it.
      fx.scorch(pos, UP, ev.radius * 0.8, PYROMANCER.lingeringCinder.patchDuration + 3);
      return;
    }
    if (ev.kind === 'emberTrail') {
      // The trail of an Emberstep is a row of small fires, not a row of circles: no rim, and the ground left black.
      sigil.mesh.visible = false;
      fx.scorch(pos, UP, ev.radius * 0.9, ev.duration + 3);
      // It catches all at once: a few tall flames leap from each fire as it is lit.
      for (let i = 0; i < 4; i++) this.b.flame(pos.x + fx.rand(-0.6, 0.6), pos.y, pos.z + fx.rand(-0.6, 0.6), fx.rand(0.9, 1.3), fx.rand(0.3, 0.5), fx.rand(2.5, 4.5));
      return;
    }
    if (ev.kind === 'aegis') {
      fx.decal('consecrate', pos, UP, ev.radius * 0.85, Math.max(ev.duration + 2, 10));
      this.domeRaised(pos, ev.radius, palette);
      return;
    }
    if (ev.kind === 'sunward' || ev.kind === 'scouringLight') {
      fx.decal('consecrate', pos, UP, ev.radius * 0.85, Math.max(ev.duration + 2, 10));
    } else if (ev.kind === 'paleAcre') {
      fx.decal('blight', pos, UP, ev.radius * 0.9, Math.max(ev.duration + 2, 10));
    }
    this.b.wave(pos, ev.radius, palette.paintHot, 0.4, 0.45, true);
    fx.flashLight(this.b.v3.set(pos.x, pos.y + 1.2, pos.z), palette.light, 40, 0.35);
  }

  /**
   * The Aegis comes down over everyone near the templar: a column of light up from her, a ring of it running out
   * over the ground to where the dome meets it, and light leaping up all round its edge. The dome itself flares
   * bright as it closes and settles (in the update).
   */
  private domeRaised(pos: THREE.Vector3, radius: number, palette: Palette): void {
    const { fx } = this.b;
    this.b.pillar(pos, 1.1, 12, palette.paintHot, 0.7, 0.7);
    this.b.wave(pos, radius, palette.paintHot, 0.5, 0.8, true);
    this.b.wave(pos, radius * 0.55, [1.4, 1.3, 1.0], 0.35, 0.5, true);
    const n = 36;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + fx.rand(-0.05, 0.05);
      const x = pos.x + Math.cos(a) * radius, z = pos.z + Math.sin(a) * radius;
      fx.glow.spawn({ pos: this.b.v2.set(x, fx.ground(x, z, pos.y) + 0.1, z), vel: this.b.v1.set(Math.cos(a) * 0.6, fx.rand(3.5, 7), Math.sin(a) * 0.6), life: fx.rand(0.45, 0.8), size: [0.22, 0.02], color: palette.hot, colorEnd: palette.cool, gravity: 3, drag: 1 });
    }
    fx.flashLight(this.b.v3.set(pos.x, pos.y + 2.5, pos.z), palette.light, 70, 0.5);
  }

  /**
   * A blow turned aside by a dome, seen where it would have come through: a ripple of light over the dome on the
   * line from whoever it saved toward whoever struck. A blow struck from inside the dome makes none.
   */
  domeRipple(sim: WorldView, ev: Extract<SimEvent, { type: 'immune' }>): void {
    const target = sim.unit(ev.target), source = sim.unit(ev.source);
    if (!target || !source) return;
    for (const zone of this.zones.values()) {
      if (!zone.dome || zone.ending >= 0 || Math.hypot(target.pos.x - zone.pos.x, target.pos.z - zone.pos.z) > zone.radius) continue;
      const o = this.b.a1.set(ev.pos.x, ev.pos.y, ev.pos.z);
      const toward = this.b.a2.set(source.pos.x, source.pos.y + source.height * 0.8, source.pos.z).sub(o);
      if (this.b.a3.set(source.pos.x, source.pos.y, source.pos.z).distanceTo(zone.pos) < zone.radius) return;
      toward.normalize();
      // Where the line out from the one saved meets the dome.
      const off = this.b.a3.copy(o).sub(zone.pos);
      const b = toward.dot(off), c = off.lengthSq() - zone.radius * zone.radius;
      const along = -b + Math.sqrt(Math.max(0, b * b - c));
      const at = o.addScaledVector(toward, along);
      if (at.y < zone.pos.y + 0.2) at.y = zone.pos.y + 0.2;
      zone.flare = Math.max(zone.flare, 0.45);
      if (zone.rippled < 0.06) return;
      zone.rippled = 0;
      const normal = this.b.a3.copy(at).sub(zone.pos).normalize();
      this.b.ring(at, normal, 1.3, zone.palette.paintHot, 0.35);
      this.b.ring(at, normal, 0.6, [1.5, 1.4, 1.1], 0.2);
      this.b.sparks(at, normal, SUN, 5, 4, 0.12, 4);
      return;
    }
  }

  /** Low thorned stems all over a circle of ground. They stand for as long as the patch lasts. */
  private briars(pos: THREE.Vector3, radius: number): THREE.Mesh[] {
    const { fx } = this.b;
    const stems: THREE.Mesh[] = [];
    const count = Math.round(radius * radius * 1.5);
    for (let i = 0; i < count; i++) {
      const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0.02, 1)) * radius * 0.94;
      const x = pos.x + Math.cos(a) * r, z = pos.z + Math.sin(a) * r;
      const y = fx.ground(x, z, pos.y);
      // Nothing grows in mid-air where the ground drops away, or up the side of a crate.
      if (Math.abs(y - pos.y) > 1.3) continue;
      const stem = new THREE.Mesh(this.b.rootGeo, this.briarMat);
      stem.position.set(x, y - 0.05, z);
      stem.rotation.set(fx.rand(-0.7, 0.7), fx.rand(0, Math.PI * 2), fx.rand(-0.7, 0.7));
      stem.userData.h = fx.rand(0.35, 0.8);
      stem.userData.w = fx.rand(0.5, 0.9);
      stem.scale.set(stem.userData.w, 0.001, stem.userData.w);
      stem.castShadow = true;
      stems.push(stem);
      fx.scene.add(stem);
    }
    return stems;
  }

  private dropZone(id: number): void {
    const zone = this.zones.get(id);
    if (!zone) return;
    // The briars' shape and paint are shared, so only the stems themselves go.
    for (const stem of zone.growth) this.b.fx.scene.remove(stem);
    this.b.fx.scene.remove(zone.fill.mesh, zone.sigil.mesh);
    zone.fill.dispose();
    zone.sigil.dispose();
    if (zone.dome) {
      this.b.fx.scene.remove(zone.dome);
      (zone.dome.material as THREE.Material).dispose();
    }
    this.zones.delete(id);
  }

  /** A dome whose time is up lets go of its light: motes lift off all over it. */
  private domeLifts(zone: ZoneView): void {
    const { fx } = this.b;
    for (let i = 0; i < 40; i++) {
      const a = fx.rand(0, Math.PI * 2), up = Math.acos(fx.rand(0.05, 1));
      const r = zone.radius;
      fx.glow.spawn({ pos: this.b.v2.set(zone.pos.x + Math.cos(a) * Math.sin(up) * r, zone.pos.y + Math.cos(up) * r, zone.pos.z + Math.sin(a) * Math.sin(up) * r), vel: this.b.v1.set(0, fx.rand(0.8, 2), 0), life: fx.rand(0.6, 1.1), size: [0.16, 0.02], color: zone.palette.hot, colorEnd: zone.palette.cool, drag: 0.6 });
    }
  }

  /** Takes everything of this out of the world, for a new sitting of play. */
  reset(): void {
    for (const id of [...this.zones.keys()]) this.dropZone(id);
    for (const id of [...this.warnings.keys()]) this.dropWarning(id);
  }

  /** Circles on the ground. */
  update(sim: WorldView, dt: number, time: number): void {
    const me = this.b.host.me();
    for (const [id, zone] of this.zones) {
      zone.age += dt;
      let fade = 1;
      if (zone.ending >= 0) {
        zone.ending += dt;
        fade = 1 - zone.ending / FADE;
        if (fade <= 0) {
          this.dropZone(id);
          continue;
        }
      }
      if (CARRIED.has(zone.kind) && zone.ending < 0) {
        // A circle that is carried goes where its bearer goes. It slides with them, and is laid over the
        // ground afresh each time they have gone a stride, so it still follows steps and slopes.
        const live = sim.zones.find((z) => z.id === id);
        if (live) {
          zone.pos.set(live.pos.x, live.pos.y, live.pos.z);
          if (zone.pos.distanceToSquared(zone.laid) > 1) {
            zone.fill.drape(zone.pos, zone.radius, this.b.level, 0.06);
            zone.sigil.like(zone.fill);
            zone.laid.copy(zone.pos);
          } else {
            zone.fill.mesh.position.copy(zone.pos);
            zone.sigil.mesh.position.copy(zone.pos);
          }
        }
      }
      const grow = Math.min(1, zone.age / 0.25);
      const beat = 0.85 + Math.sin(time * 5 + id) * 0.15;
      if (zone.growth.length > 0) {
        // Briars come up fast and go back down as the patch ends.
        const up = (1 - Math.pow(1 - Math.min(1, zone.age / 0.3), 3)) * fade;
        for (const stem of zone.growth) stem.scale.set(stem.userData.w, Math.max(0.001, stem.userData.h * up), stem.userData.w);
      }
      zone.sigil.picture(1 - Math.pow(1 - grow, 3), zone.age * 0.35);
      zone.fill.picture(1 - Math.pow(1 - grow, 3));
      // Whoever stands inside a circle sees it by its edge and its sign, not as a glow over everything.
      const away = Math.hypot(me.pos.x - zone.pos.x, me.pos.z - zone.pos.z);
      const inside = away < zone.radius + 0.5 ? 0.4 : 1;
      zone.sigil.material.opacity = 0.9 * fade * beat;
      zone.fill.material.opacity = 0.34 * fade * inside;
      if (zone.dome) {
        // The Aegis comes down fast from above her and settles, flaring as it closes; a blow glancing off flares it again.
        zone.rippled += dt;
        zone.flare = Math.max(0, zone.flare - dt * 2.6);
        const close = Math.min(1, zone.age / 0.3);
        const settle = 1 + Math.sin(close * Math.PI) * 0.06 * (1 - close);
        zone.dome.scale.setScalar(zone.radius * (0.2 + 0.8 * (1 - Math.pow(1 - close, 3))) * settle);
        // Close beside the dome, its shell fills the view, all of it seen near edge on: it is drawn fainter the
        // nearer the eye is to it, so whoever stands at its edge, friend or foe, still sees the fight through it.
        const near = inside < 1 ? inside : 0.45 + 0.55 * Math.min(1, (away - zone.radius) / DOME_NEAR);
        (zone.dome.material as THREE.MeshBasicMaterial).opacity = (0.24 * (0.8 + beat * 0.3) * grow + zone.flare * 0.36) * fade * near;
      }
    }
  }

  /** Marks where something is about to strike, and whatever is falling on them. */
  updateWarnings(dt: number, time: number): void {
    const { fx } = this.b;
    for (const [id, warning] of this.warnings) {
      warning.age += dt;
      const t = Math.min(1, warning.age / warning.delay);
      warning.fill.picture(t);
      warning.edge.picture(1, time * 0.8);
      warning.edge.material.opacity = 0.75 + Math.sin(time * 14) * 0.2;
      if (warning.sweep) {
        warning.sweep.picture(Math.max(0.06, 1 - t));
        const pulse = t > 0.7 ? 0.8 + 0.2 * Math.sin(time * 26) : 1;
        warning.sweep.material.opacity = (0.65 + 0.35 * t) * pulse;
      }
      if (warning.falling) {
        warning.falling.position.lerpVectors(warning.from, warning.to, t * t);
        warning.falling.lookAt(warning.to);
        // A tail of fire behind it, and smoke torn off it.
        for (let n = Math.floor(dt * 70 + Math.random()); n > 0; n--) fx.glow.spawn({ pos: warning.falling.position, vel: fx.randomDir(this.b.v1).multiplyScalar(0.8), life: fx.rand(0.25, 0.45), size: [0.34, 0.03], color: FIRE.hot, colorEnd: FIRE.cool, drag: 2 });
        if (Math.random() < dt * 14) this.b.fog({ pos: warning.falling.position, vel: fx.randomDir(this.b.v1).multiplyScalar(0.4), life: fx.rand(0.5, 0.8), size: [0.4, 1.1], color: [0.22, 0.18, 0.16], colorEnd: [0.4, 0.36, 0.33], alpha: 0.35, drag: 1.5 });
      }
      // A strike that never lands, because whoever called it has left the match, is cleared soon after it was due.
      if (warning.age > warning.delay + 0.5) this.dropWarning(id);
    }
  }

  /** Rising light inside a blessed circle. */
  rise(): void {
    const { fx } = this.b;
    for (const zone of this.zones.values()) {
      if (zone.ending >= 0) continue;
      if (zone.kind === 'cinderPatch' || zone.kind === 'emberTrail') {
        // A trail is many small fires side by side: each is drawn as flames, painted in the shape of flames so that
        // the row reads as fire from across the yard, with a few sparks. A wide patch of burning ground glows instead.
        const trail = zone.kind === 'emberTrail';
        if (trail) {
          // They die down over the last half second, so the fire is seen to be going out before it stops burning.
          const left = PYROMANCER.emberstep.trailDuration - zone.age;
          const strength = Math.min(1, Math.max(0.25, left / 0.5));
          for (let i = 0; i < 2; i++) {
            if (Math.random() > 0.62 * strength) continue;
            const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * zone.radius * 0.85;
            const x = zone.pos.x + Math.cos(a) * r, z = zone.pos.z + Math.sin(a) * r;
            this.b.flame(x, fx.ground(x, z, zone.pos.y), z, fx.rand(0.55, 1.05) * (0.6 + 0.4 * strength), fx.rand(0.32, 0.55), fx.rand(1.2, 2.6));
          }
        }
        for (let i = 0, flames = trail ? 1 : 5; i < flames; i++) {
          if (trail && Math.random() < 0.5) continue;
          const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * zone.radius * 0.92;
          const x = zone.pos.x + Math.cos(a) * r, z = zone.pos.z + Math.sin(a) * r;
          fx.glow.spawn({ pos: this.b.v3.set(x, fx.ground(x, z, zone.pos.y) + 0.08, z), vel: this.b.v1.set(fx.rand(-0.3, 0.3), fx.rand(1.4, 3.2), fx.rand(-0.3, 0.3)), life: fx.rand(0.3, 0.55), size: trail ? [fx.rand(0.08, 0.14), 0.02] : [fx.rand(0.22, 0.4), 0.03], color: FIRE.hot, colorEnd: FIRE.cool, drag: 1 });
        }
        if (Math.random() < (trail ? 0.08 : 0.35)) {
          const a = fx.rand(0, Math.PI * 2), r = fx.rand(0, zone.radius * 0.7);
          this.b.fog({ pos: this.b.v3.set(zone.pos.x + Math.cos(a) * r, zone.pos.y + 0.6, zone.pos.z + Math.sin(a) * r), vel: this.b.v1.set(0, fx.rand(0.8, 1.6), 0), life: fx.rand(0.7, 1.1), size: [0.4, 1.2], color: [0.3, 0.26, 0.24], colorEnd: [0.5, 0.46, 0.42], alpha: 0.22, drag: 1 });
        }
        continue;
      }
      if (zone.kind === 'hemlockCloud' || zone.kind === 'paleAcre') {
        // A cloud that hangs at chest height, or a pale mist that creeps along the ground.
        const cloud = zone.kind === 'hemlockCloud';
        {
          const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * zone.radius * 0.9;
          const x = zone.pos.x + Math.cos(a) * r, z = zone.pos.z + Math.sin(a) * r;
          // Thin enough that whoever stands in it can still be seen and fought.
          this.b.fog({
            pos: this.b.v3.set(x, fx.ground(x, z, zone.pos.y) + (cloud ? fx.rand(0.2, 1.2) : 0.25), z),
            vel: this.b.v1.set(fx.rand(-0.4, 0.4), cloud ? fx.rand(0, 0.3) : 0.05, fx.rand(-0.4, 0.4)),
            life: fx.rand(0.8, 1.3),
            size: cloud ? [0.8, 1.7] : [0.8, 1.6],
            color: cloud ? [0.42, 0.68, 0.2] : [0.62, 0.74, 0.62],
            colorEnd: cloud ? [0.62, 0.8, 0.42] : [0.82, 0.88, 0.8],
            alpha: cloud ? 0.24 : 0.2,
            drag: 1,
          });
        }
        if (cloud) continue;
      }
      if (zone.kind === 'caltrops') {
        // Iron on the ground: it only glints.
        const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * zone.radius;
        const x = zone.pos.x + Math.cos(a) * r, z = zone.pos.z + Math.sin(a) * r;
        fx.glow.spawn({ pos: this.b.v3.set(x, fx.ground(x, z, zone.pos.y) + 0.08, z), vel: this.b.v1.set(0, 0.05, 0), life: fx.rand(0.25, 0.45), size: [0.13, 0.04], color: [1.3, 1.3, 1.5], colorEnd: DUSK.mid });
        continue;
      }
      if (zone.kind === 'briarPatch') {
        // The briars are there to be seen. Now and then a leaf comes loose.
        if (Math.random() < 0.35) {
          const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * zone.radius;
          const x = zone.pos.x + Math.cos(a) * r, z = zone.pos.z + Math.sin(a) * r;
          fx.paint.spawn({ pos: this.b.v3.set(x, fx.ground(x, z, zone.pos.y) + 0.5, z), vel: this.b.v1.set(fx.rand(-0.6, 0.6), fx.rand(0.4, 1), fx.rand(-0.6, 0.6)), life: 0.8, size: [0.1, 0.05], color: LEAF.paintMid, gravity: 3, drag: 2 });
        }
        continue;
      }
      // Scouring Light is the one circle of the templar's that only hurts, so it burns faster and whiter.
      const scouring = zone.kind === 'scouringLight';
      for (let i = 0; i < (scouring ? 4 : 2); i++) {
        const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * zone.radius;
        const x = zone.pos.x + Math.cos(a) * r, z = zone.pos.z + Math.sin(a) * r;
        fx.glow.spawn({ pos: this.b.v3.set(x, fx.ground(x, z, zone.pos.y) + 0.1, z), vel: this.b.v1.set(0, scouring ? fx.rand(2, 4.5) : fx.rand(0.8, 2), 0), life: scouring ? fx.rand(0.3, 0.55) : fx.rand(0.6, 1.1), size: [0.14, 0.02], color: scouring ? WHITE : zone.palette.hot, colorEnd: zone.palette.cool });
      }
    }
  }
}
