// Circles laid on the ground and the domes that stand over some of them, and the marks where something is about to strike.

import * as THREE from 'three';
import { PYROMANCER } from '../../../sim/data';
import type { WorldView } from '../../world';
import type { SimEvent, ZoneKind } from '../../../sim/types';
import { glowMap } from '../viewmodel';
import { FIRE, GroundSheet, type Palette, UP, heatMap, shockMap, sigilMap, tv } from '../fx';
import { RibbonTrail } from '../ribbon';
import {
  AegisDome,
  ZONE_STYLE,
  type ZoneStyle,
  type ZoneSurface,
  createCaltropGeo,
  zoneSurfaceMaterial,
} from '../vfxShaders';
import type { Brush } from './brush';
import { BY_ZONE, CARRIED, DUSK, FOE_RIM, LEAF, SUN, WHITE } from './palettes';
import { DOME_NEAR } from './pictures';
import { FADE } from './views';

const STYLE_OF_ZONE: Record<ZoneKind, ZoneStyle> = {
  sunward: ZONE_STYLE.sacred,
  aegis: ZONE_STYLE.sacred,
  vigil: ZONE_STYLE.sacred,
  pilgrimsHalo: ZONE_STYLE.sacred,
  scouringLight: ZONE_STYLE.sacred,
  carriedVigil: ZONE_STYLE.sacred,
  emberRain: ZONE_STYLE.magma,
  cinderPatch: ZONE_STYLE.magma,
  emberTrail: ZONE_STYLE.magma,
  paleAcre: ZONE_STYLE.necrotic,
  hemlockCloud: ZONE_STYLE.venom,
  caltrops: ZONE_STYLE.venom,
  briarPatch: ZONE_STYLE.nature,
};

interface ZoneView {
  kind: ZoneKind;
  palette: Palette;
  pos: THREE.Vector3;
  radius: number;
  fill: GroundSheet;
  surface: ZoneSurface | null;
  sigil: GroundSheet | null;
  dome: THREE.Mesh | null;
  domeFx: AegisDome | null;
  /** Solid things that stand in the circle for as long as it lasts: briars or 3D iron caltrops. */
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
  ribbon: RibbonTrail | null;
  from: THREE.Vector3;
  to: THREE.Vector3;
}

export class Zones {
  private readonly zones = new Map<number, ZoneView>();
  /** What is shown where a strike is on its way, by strike. */
  private readonly warnings = new Map<number, Warning>();
  readonly domeGeo = new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2);
  /** A briar: darker and greener than a root. */
  readonly briarMat = new THREE.MeshStandardMaterial({ color: 0x4f5a26, emissive: 0x1c2410, roughness: 0.95, metalness: 0, flatShading: true });
  /** Forged iron spikes for Rogue's Strewn Caltrops. */
  readonly caltropGeo = createCaltropGeo();
  readonly caltropMat = new THREE.MeshStandardMaterial({ color: 0x626776, emissive: 0x241436, roughness: 0.35, metalness: 0.78, flatShading: true });

  constructor(private readonly b: Brush) {
    this.briarMat.userData.shared = true;
    this.caltropMat.userData.shared = true;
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
    let ribbon: RibbonTrail | null = null;
    if (falling) {
      from.add(this.b.v1.set(-4.5, 17, 5.5));
      falling.position.copy(from);
      ribbon = new RibbonTrail(0.32, 0.28, palette.hot, palette.cool, 0.88, 12);
      ribbon.step(from, 0);
      fx.scene.add(falling, ribbon.mesh);
    }
    this.warnings.set(strike, { fill, edge, sweep, enemy, delay, age: 0, falling, ribbon, from, to: at.clone() });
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
    warning.ribbon?.dispose();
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
    const enemy = !this.b.friendly(ev.team);
    const rim = this.b.rim(palette, ev.team);
    let fill: GroundSheet;
    let surface: ZoneSurface | null = null;
    let sigil: GroundSheet | null = null;

    if (ev.kind === 'emberTrail') {
      // A trail of fire is a row of small fires that run into each other: a soft pool of heat under each, no rim.
      fill = new GroundSheet(fx.drawnMat(glowMap(), palette.paintMid, 0.36, true));
      fill.drape(pos, ev.radius, this.b.level, 0.06);
      fx.scene.add(fill.mesh);
    } else {
      // Hero-themed animated elemental ground shader with high-readability friend/foe outer boundary.
      surface = zoneSurfaceMaterial(palette.paintMid, palette.paintHot, rim, STYLE_OF_ZONE[ev.kind], enemy, 0.94);
      fill = new GroundSheet(surface.material);
      fill.drape(pos, ev.radius, this.b.level, 0.06);
      fill.mesh.renderOrder = 1;
      fx.scene.add(fill.mesh);
    }

    let dome: THREE.Mesh | null = null;
    let domeFx: AegisDome | null = null;
    if (ev.kind === 'aegis') {
      domeFx = new AegisDome(enemy ? FOE_RIM : palette.paintMid, enemy ? [1.6, 0.75, 0.4] : palette.paintHot);
      dome = new THREE.Mesh(this.domeGeo, domeFx.material);
      dome.position.copy(pos);
      dome.scale.setScalar(ev.radius);
      dome.renderOrder = 2;
      fx.scene.add(dome);
    }
    const growth = ev.kind === 'briarPatch' ? this.briars(pos, ev.radius) : ev.kind === 'caltrops' ? this.caltrops(pos, ev.radius) : [];
    this.zones.set(ev.zone, { kind: ev.kind, palette, pos, radius: ev.radius, fill, surface, sigil, dome, domeFx, growth, laid: pos.clone(), age: 0, ending: -1, flare: dome ? 1 : 0, rippled: 9 });
    if (ev.kind === 'hemlockCloud') {
      fx.decal('blight', pos, UP, ev.radius * 0.9, Math.max(ev.duration + 2, 10));
      return;
    }
    if (ev.kind === 'cinderPatch') {
      fx.scorch(pos, UP, ev.radius * 0.8, PYROMANCER.lingeringCinder.patchDuration + 3);
      return;
    }
    if (ev.kind === 'emberTrail') {
      fx.scorch(pos, UP, ev.radius * 0.9, ev.duration + 3);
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
    fx.flashLight(this.b.v3.set(pos.x, pos.y + 1.2, pos.z), palette.light, 44, 0.36);
  }

  /**
   * The Aegis comes down over everyone near the templar: a column of light up from her, a ring of it running out
   * over the ground to where the dome meets it, and light leaping up all round its edge.
   */
  private domeRaised(pos: THREE.Vector3, radius: number, palette: Palette): void {
    const { fx } = this.b;
    this.b.pillar(pos, 1.15, 13, palette.paintHot, 0.75, 0.75);
    this.b.wave(pos, radius, palette.paintHot, 0.55, 0.85, true);
    this.b.wave(pos, radius * 0.55, [1.4, 1.3, 1.0], 0.35, 0.55, true);
    this.b.shock(0.45, pos);
    const n = fx.scaleCount(36);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + fx.rand(-0.05, 0.05);
      const x = pos.x + Math.cos(a) * radius, z = pos.z + Math.sin(a) * radius;
      fx.streaks.spawn({
        pos: this.b.v2.set(x, fx.ground(x, z, pos.y) + 0.1, z),
        vel: this.b.v1.set(Math.cos(a) * 0.6, fx.rand(4.5, 8.5), Math.sin(a) * 0.6),
        life: fx.rand(0.42, 0.78),
        width: 0.075,
        stretch: 0.055,
        color: palette.hot,
        colorEnd: palette.cool,
        gravity: 3,
        drag: 1.1,
      });
    }
    fx.flashLight(this.b.v3.set(pos.x, pos.y + 2.5, pos.z), palette.light, 85, 0.5);
  }

  /**
   * A blow turned aside by a dome, seen where it would have come through: triggers a 3D shader ripple across
   * the AegisDome plus directional sparks.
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
      const off = this.b.a3.copy(o).sub(zone.pos);
      const b = toward.dot(off), c = off.lengthSq() - zone.radius * zone.radius;
      const along = -b + Math.sqrt(Math.max(0, b * b - c));
      const at = o.addScaledVector(toward, along);
      if (at.y < zone.pos.y + 0.2) at.y = zone.pos.y + 0.2;
      zone.flare = Math.max(zone.flare, 0.55);
      const normal = this.b.a3.copy(at).sub(zone.pos).normalize();
      zone.domeFx?.struck(normal, 0.9);
      if (zone.rippled < 0.06) return;
      zone.rippled = 0;
      this.b.ring(at, normal, 1.2, zone.palette.paintHot, 0.34);
      this.b.sparks(at, normal, SUN, 7, 5, 0.12, 4);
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
      if (Math.abs(y - pos.y) > 1.3) continue;
      const stem = new THREE.Mesh(this.b.rootGeo, this.briarMat);
      stem.position.set(x, y - 0.05, z);
      stem.rotation.set(fx.rand(-0.7, 0.7), fx.rand(0, Math.PI * 2), fx.rand(-0.7, 0.7));
      stem.userData.h = fx.rand(0.35, 0.8);
      stem.userData.w = fx.rand(0.5, 0.9);
      stem.scale.set(stem.userData.w, 0.001, stem.userData.w);
      stem.castShadow = false;
      stems.push(stem);
      fx.scene.add(stem);
    }
    return stems;
  }

  /** 3D metallic four-spiked iron caltrops scattered over the draped ground for Rogue's Strewn Caltrops. */
  private caltrops(pos: THREE.Vector3, radius: number): THREE.Mesh[] {
    const { fx } = this.b;
    const spikes: THREE.Mesh[] = [];
    const count = Math.min(28, Math.max(12, Math.round(radius * radius * 1.1)));
    for (let i = 0; i < count; i++) {
      const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0.04, 0.95)) * radius;
      const x = pos.x + Math.cos(a) * r, z = pos.z + Math.sin(a) * r;
      const y = fx.ground(x, z, pos.y);
      if (Math.abs(y - pos.y) > 1.1) continue;
      const spike = new THREE.Mesh(this.caltropGeo, this.caltropMat);
      spike.position.set(x, y + 0.04, z);
      spike.rotation.y = fx.rand(0, Math.PI * 2);
      spike.userData.h = fx.rand(0.95, 1.35);
      spike.userData.w = spike.userData.h;
      spike.scale.setScalar(0.001);
      spike.castShadow = false;
      spikes.push(spike);
      fx.scene.add(spike);
    }
    return spikes;
  }

  private dropZone(id: number): void {
    const zone = this.zones.get(id);
    if (!zone) return;
    for (const stem of zone.growth) this.b.fx.scene.remove(stem);
    this.b.fx.scene.remove(zone.fill.mesh);
    zone.fill.dispose();
    if (zone.sigil) {
      this.b.fx.scene.remove(zone.sigil.mesh);
      zone.sigil.dispose();
    }
    if (zone.dome) {
      this.b.fx.scene.remove(zone.dome);
      (zone.dome.material as THREE.Material).dispose();
    }
    this.zones.delete(id);
  }

  /** A dome whose time is up lets go of its light: motes and streaks lift off all over it. */
  private domeLifts(zone: ZoneView): void {
    const { fx } = this.b;
    for (let i = 0, n = fx.scaleCount(40); i < n; i++) {
      const a = fx.rand(0, Math.PI * 2), up = Math.acos(fx.rand(0.05, 1));
      const r = zone.radius;
      fx.streaks.spawn({
        pos: this.b.v2.set(zone.pos.x + Math.cos(a) * Math.sin(up) * r, zone.pos.y + Math.cos(up) * r, zone.pos.z + Math.sin(a) * Math.sin(up) * r),
        vel: this.b.v1.set(0, fx.rand(1.2, 3.2), 0),
        life: fx.rand(0.55, 1.05),
        width: 0.055,
        stretch: 0.05,
        color: zone.palette.hot,
        colorEnd: zone.palette.cool,
        drag: 0.6,
      });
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
      const live = sim.zones.find((z) => z.id === id);
      // Reconcile against sim.zones so dropped/missed zoneEnd events never leave phantom zones lingering on the map.
      if (zone.ending < 0 && !live) zone.ending = 0;
      let fade = 1;
      if (zone.ending >= 0) {
        zone.ending += dt;
        fade = 1 - zone.ending / FADE;
        if (fade <= 0) {
          this.dropZone(id);
          continue;
        }
      }
      if (CARRIED.has(zone.kind) && zone.ending < 0 && live) {
        zone.pos.set(live.pos.x, live.pos.y, live.pos.z);
        if (zone.pos.distanceToSquared(zone.laid) > 1.5) {
          zone.fill.drape(zone.pos, zone.radius, this.b.level, 0.06);
          zone.sigil?.like(zone.fill);
          zone.laid.copy(zone.pos);
        } else {
          zone.fill.mesh.position.copy(zone.pos);
          if (zone.sigil) zone.sigil.mesh.position.copy(zone.pos);
        }
      }
      const grow = Math.min(1, zone.age / 0.25);
      const out = 1 - Math.pow(1 - grow, 3);
      const beat = 0.88 + Math.sin(time * 5 + id) * 0.12;
      if (zone.growth.length > 0) {
        const up = (1 - Math.pow(1 - Math.min(1, zone.age / 0.26), 3)) * fade;
        const isCaltrop = zone.kind === 'caltrops';
        for (const stem of zone.growth) {
          if (isCaltrop) stem.scale.setScalar(Math.max(0.001, stem.userData.w * up));
          else stem.scale.set(stem.userData.w, Math.max(0.001, stem.userData.h * up), stem.userData.w);
        }
      }
      const away = Math.hypot(me.pos.x - zone.pos.x, me.pos.z - zone.pos.z);
      const inside = away < zone.radius + 0.5 ? 0.42 : 1;
      if (zone.surface) {
        zone.fill.picture(out, zone.age * 0.14);
        zone.surface.inside.value = inside;
        zone.surface.pulse.value = (id * 0.17) % 1;
        zone.surface.material.opacity = 0.94 * fade * beat;
      } else {
        zone.fill.picture(out);
        zone.fill.material.opacity = 0.36 * fade * inside;
      }
      if (zone.sigil) {
        zone.sigil.picture(out, zone.age * 0.35);
        zone.sigil.material.opacity = 0.9 * fade * beat;
      }
      if (zone.dome && zone.domeFx) {
        zone.rippled += dt;
        zone.flare = Math.max(0, zone.flare - dt * 2.4);
        const close = Math.min(1, zone.age / 0.28);
        const settle = 1 + Math.sin(close * Math.PI) * 0.06 * (1 - close);
        zone.dome.scale.setScalar(zone.radius * (0.2 + 0.8 * (1 - Math.pow(1 - close, 3))) * settle);
        const near = inside < 1 ? inside : 0.45 + 0.55 * Math.min(1, (away - zone.radius) / DOME_NEAR);
        zone.domeFx.frame(time + id * 3, (0.34 * grow + zone.flare * 0.36) * near, zone.flare, fade, dt);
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
        warning.ribbon?.step(warning.falling.position, dt);
        for (let n = Math.floor(dt * 45 + Math.random()); n > 0; n--) {
          fx.streaks.spawn({
            pos: warning.falling.position,
            vel: fx.randomDir(this.b.v1).multiplyScalar(1.6),
            life: fx.rand(0.2, 0.4),
            width: 0.06,
            stretch: 0.045,
            color: FIRE.hot,
            colorEnd: FIRE.cool,
            drag: 2,
          });
        }
        if (Math.random() < dt * 14) this.b.fog({ pos: warning.falling.position, vel: fx.randomDir(this.b.v1).multiplyScalar(0.4), life: fx.rand(0.5, 0.8), size: [0.4, 1.1], color: [0.22, 0.18, 0.16], colorEnd: [0.4, 0.36, 0.33], alpha: 0.35, drag: 1.5 });
      }
      if (warning.age > warning.delay + 0.5) this.dropWarning(id);
    }
  }

  /** Rising light inside a blessed circle. */
  rise(): void {
    const { fx } = this.b;
    for (const zone of this.zones.values()) {
      if (zone.ending >= 0) continue;
      if (zone.kind === 'cinderPatch' || zone.kind === 'emberTrail') {
        const trail = zone.kind === 'emberTrail';
        if (trail) {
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
        const cloud = zone.kind === 'hemlockCloud';
        const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * zone.radius * 0.9;
        const x = zone.pos.x + Math.cos(a) * r, z = zone.pos.z + Math.sin(a) * r;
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
        if (cloud) continue;
      }
      if (zone.kind === 'caltrops') {
        // Metallic specular glints off the 3D iron spikes.
        const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * zone.radius;
        const x = zone.pos.x + Math.cos(a) * r, z = zone.pos.z + Math.sin(a) * r;
        fx.glow.spawn({ pos: this.b.v3.set(x, fx.ground(x, z, zone.pos.y) + 0.14, z), vel: this.b.v1.set(0, 0.08, 0), life: fx.rand(0.22, 0.4), size: [0.14, 0.04], color: [1.4, 1.4, 1.65], colorEnd: DUSK.mid });
        continue;
      }
      if (zone.kind === 'briarPatch') {
        if (Math.random() < 0.45) {
          const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * zone.radius;
          const x = zone.pos.x + Math.cos(a) * r, z = zone.pos.z + Math.sin(a) * r;
          fx.shards.spawn({ pos: this.b.v3.set(x, fx.ground(x, z, zone.pos.y) + 0.5, z), vel: this.b.v1.set(fx.rand(-0.7, 0.7), fx.rand(0.5, 1.2), fx.rand(-0.7, 0.7)), life: 0.85, size: [0.09, 0.04], color: LEAF.paintMid, gravity: 2.8, drag: 2 });
        }
        continue;
      }
      const scouring = zone.kind === 'scouringLight';
      for (let i = 0; i < (scouring ? 4 : 2); i++) {
        const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * zone.radius;
        const x = zone.pos.x + Math.cos(a) * r, z = zone.pos.z + Math.sin(a) * r;
        if (scouring) {
          fx.streaks.spawn({ pos: this.b.v3.set(x, fx.ground(x, z, zone.pos.y) + 0.1, z), vel: this.b.v1.set(0, fx.rand(2.5, 5.2), 0), life: fx.rand(0.3, 0.52), width: 0.055, stretch: 0.05, color: WHITE, colorEnd: zone.palette.cool });
        } else {
          fx.glow.spawn({ pos: this.b.v3.set(x, fx.ground(x, z, zone.pos.y) + 0.1, z), vel: this.b.v1.set(0, fx.rand(0.9, 2.2), 0), life: fx.rand(0.6, 1.1), size: [0.14, 0.02], color: zone.palette.hot, colorEnd: zone.palette.cool });
        }
      }
    }
  }
}
