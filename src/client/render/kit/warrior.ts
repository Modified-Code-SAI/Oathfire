// The warrior's own effects.

import * as THREE from 'three';
import { WARRIOR } from '../../../sim/data';
import type { WorldView } from '../../world';
import type { ProjectileKind, SimEvent, Unit } from '../../../sim/types';
import { GroundSheet, type RGB, UP, heatMap, shockMap, sigilMap, tv } from '../fx';
import type { Brush } from './brush';
import { BY_ABILITY, BY_SHOT, DUST, DUST_END, EARTH, FOE_RIM, IRON, SPLINTER, STEEL, SUN } from './palettes';
import type { HeroFx } from './views';

interface Landing {
  edge: GroundSheet;
  fill: GroundSheet | null;
  sweep: GroundSheet | null;
  age: number;
  delay: number;
  enemy: boolean;
}

export class WarriorFx implements HeroFx {
  /** Circles shown where a leap will land, by the leaper. */
  private readonly landings = new Map<number, Landing>();
  /** The player's own tower shield while it is up, and where and when it was last struck. */
  myShield = 0;
  shieldStruck = { tick: -1, x: 0, y: 0, z: 0 };
  /** Units thrown by a charge, and how long they have been in the air. */
  private readonly flung = new Map<number, number>();
  /** Broken basalt paving thrown up by the Riftcleave, glowing warm amber along fractured edges. */
  private readonly stoneMat = new THREE.MeshStandardMaterial({
    color: 0x9b8970,
    emissive: 0x523118,
    emissiveIntensity: 0.9,
    roughness: 0.88,
    metalness: 0.08,
    flatShading: true,
  });

  constructor(private readonly b: Brush) {
    this.stoneMat.userData.shared = true;
  }

  /** What is drawn as one of the warrior's abilities is cast. False when the ability is not theirs. */
  cast(ev: Extract<SimEvent, { type: 'cast' }>, sim: WorldView, unit: Unit, feet: THREE.Vector3, chest: THREE.Vector3): boolean {
    const { fx } = this.b;
    switch (ev.ability) {
      case 'bullRush':
      case 'breakthrough':
        this.b.puff(feet, DUST, DUST_END, 6, [0.5, 1.6], 0.5, 1.6);
        this.b.wave(feet, 1.8, EARTH.paintHot, 0.35, 0.7);
        break;
      case 'riftcleave':
        // The swing itself. The line it opens is drawn as a strike on its way.
        this.b.puff(feet, DUST, DUST_END, 6, [0.5, 1.6], 0.5, 1.6);
        this.b.flash(chest, EARTH.hot, 1.6, 0.2);
        break;
      case 'plantedShield': {
        // Driven into the ground: dust at its foot.
        const foot = tv(ev.pos);
        foot.y -= WARRIOR.plantedShield.halfHeight;
        this.b.puff(foot, DUST, DUST_END, 6, [0.4, 1.3], 0.5, 1.4);
        this.b.wave(foot, 1.8, EARTH.paintHot, 0.35, 0.7);
        this.b.scraps(foot, UP, [0.42, 0.36, 0.3], 8, 5, 0.12);
        fx.decal('gouge', foot, UP, 1.3, 10);
        break;
      }
      case 'vaultingRush':
        // He leaves the ground hard.
        this.b.puff(feet, DUST, DUST_END, 8, [0.5, 1.8], 0.5, 1.8);
        this.b.wave(feet, 2, EARTH.paintHot, 0.35, 0.7);
        this.b.scraps(feet, UP, [0.42, 0.36, 0.3], 6, 5, 0.12);
        break;
      case 'ironhide':
        // Iron closes over him: a hard grey flash and a ring of filings.
        this.b.shell(unit, [0.78, 0.82, 0.9], 0.5, 0.45);
        this.b.flash(chest, [1.1, 1.15, 1.3], 1.7, 0.18);
        this.b.sparks(chest, null, STEEL, 12, 5, 0.13, 3);
        this.b.wave(feet, 1.6, [0.7, 0.74, 0.82], 0.3, 0.7);
        break;
      case 'unbroken':
        // The shout itself is drawn as it goes off. Here, the light that climbs from where he stands.
        this.b.pillar(feet, 1, 9, SUN.paintHot, 0.8);
        this.b.flash(chest, SUN.hot, 2.6, 0.3);
        break;
      case 'avalanche': {
        // A circle shows where the warrior will come down; enemy leaps show an inward countdown danger sweep.
        const at = tv(ev.pos);
        const enemy = !this.b.friendly(unit.team);
        const edge = new GroundSheet(fx.drawnMat(sigilMap(), this.b.rim(STEEL, unit.team), 0.85));
        edge.drape(at, 6.5, this.b.level, 0.08);
        edge.mesh.renderOrder = 1;
        let fill: GroundSheet | null = null;
        let sweep: GroundSheet | null = null;
        if (enemy) {
          fill = new GroundSheet(fx.drawnMat(heatMap(), FOE_RIM, 0.38, false));
          fill.like(edge);
          fill.picture(0);
          sweep = new GroundSheet(fx.drawnMat(shockMap(), FOE_RIM, 0.95, true));
          sweep.like(edge);
          sweep.mesh.renderOrder = 2;
          fx.scene.add(fill.mesh, sweep.mesh);
        }
        fx.scene.add(edge.mesh);
        const flat = Math.hypot(at.x - feet.x, at.z - feet.z);
        const delay = WARRIOR.avalanche.leapTimeMin + (WARRIOR.avalanche.leapTimeMax - WARRIOR.avalanche.leapTimeMin) * Math.min(1, flat / WARRIOR.avalanche.range);
        this.dropLanding(ev.unit);
        this.landings.set(ev.unit, { edge, fill, sweep, age: 0, delay: Math.max(0.15, delay), enemy });
        this.b.puff(feet, DUST, DUST_END, 8, [0.6, 2], 0.5, 2);
        this.b.wave(feet, 2.4, EARTH.paintHot, 0.4, 0.8);
        break;
      }
      default:
        return false;
    }
    return true;
  }

  /** What is drawn as one of the warrior's abilities goes off around a spot. False when the ability is not theirs. */
  burst(ev: Extract<SimEvent, { type: 'burst' }>, sim: WorldView, p: THREE.Vector3, unit: Unit | undefined): boolean {
    const { fx } = this.b;
    switch (ev.ability) {
      case 'rallyingRoar': {
        // A shout you can see: ground rings, an expanding 3D acoustic wave around chest height, and rushing dust.
        const tint = unit ? this.b.rim(STEEL, unit.team) : STEEL.paintHot;
        this.b.wave(p, ev.radius, tint, 0.55, 0.9);
        this.b.wave(p, ev.radius * 0.6, STEEL.paintMid, 0.4, 0.4, true);
        const mouth = this.b.v3.set(p.x, p.y + 1.45, p.z);
        this.b.ring(mouth, UP, ev.radius * 0.68, tint, 0.44);
        this.b.flash(mouth, STEEL.hot, 2.2, 0.25);
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * Math.PI * 2;
          this.b.fog({ pos: this.b.v2.set(p.x + Math.cos(a), p.y + 0.3, p.z + Math.sin(a)), vel: this.b.v1.set(Math.cos(a) * ev.radius * 1.6, 0.6, Math.sin(a) * ev.radius * 1.6), life: fx.rand(0.4, 0.6), size: [0.5, 1.5], color: DUST, colorEnd: DUST_END, alpha: 0.35, drag: 3 });
          fx.streaks.spawn({ pos: this.b.v2.set(p.x + Math.cos(a) * 0.6, p.y + 1.35, p.z + Math.sin(a) * 0.6), vel: this.b.v1.set(Math.cos(a) * ev.radius * 2.1, fx.rand(-0.3, 0.6), Math.sin(a) * ev.radius * 2.1), life: fx.rand(0.22, 0.36), width: 0.06, stretch: 0.075, color: STEEL.hot, colorEnd: STEEL.cool, drag: 2.8 });
        }
        fx.flashLight(mouth, STEEL.light, 34, 0.3);
        break;
      }
      case 'dreadRoar': {
        // A roar with a blow in it: hard ground rings, 3D acoustic blast wave, shock distortion, and flying dust.
        const tint = unit ? this.b.rim(EARTH, unit.team) : EARTH.paintHot;
        this.b.wave(p, ev.radius, tint, 0.4, 1, true);
        this.b.wave(p, ev.radius * 0.8, [0.72, 0.1, 0.06], 0.5, 0.85);
        this.b.wave(p, ev.radius * 0.55, [0.3, 0.22, 0.18], 0.55, 0.6);
        const mouth = this.b.v3.set(p.x, p.y + 1.45, p.z);
        this.b.ring(mouth, UP, ev.radius * 0.78, [1.0, 0.34, 0.16], 0.38);
        this.b.flash(mouth, [1, 0.32, 0.16], 2.6, 0.22);
        this.b.shock(0.35, p);
        for (let i = 0; i < 22; i++) {
          const a = (i / 22) * Math.PI * 2;
          this.b.fog({ pos: this.b.v2.set(p.x + Math.cos(a), p.y + 0.3, p.z + Math.sin(a)), vel: this.b.v1.set(Math.cos(a) * ev.radius * 2.2, 0.8, Math.sin(a) * ev.radius * 2.2), life: fx.rand(0.35, 0.55), size: [0.5, 1.6], color: DUST, colorEnd: DUST_END, alpha: 0.4, drag: 3 });
          fx.streaks.spawn({ pos: this.b.v2.set(p.x + Math.cos(a) * 0.6, p.y + 1.35, p.z + Math.sin(a) * 0.6), vel: this.b.v1.set(Math.cos(a) * ev.radius * 2.6, fx.rand(-0.4, 0.8), Math.sin(a) * ev.radius * 2.6), life: fx.rand(0.22, 0.38), width: 0.075, stretch: 0.08, color: EARTH.hot, colorEnd: [0.85, 0.16, 0.06], drag: 2.6 });
        }
        fx.flashLight(mouth, EARTH.light, 40, 0.28);
        break;
      }
      case 'marchingRoar': {
        // A shout that pushes forward: bright rings and a warm golden 3D acoustic wave.
        const tint = unit ? this.b.rim(SUN, unit.team) : SUN.paintHot;
        this.b.wave(p, ev.radius, tint, 0.6, 0.85, true);
        this.b.wave(p, ev.radius * 0.55, SUN.paintMid, 0.45, 0.5, true);
        const mouth = this.b.v3.set(p.x, p.y + 1.45, p.z);
        this.b.ring(mouth, UP, ev.radius * 0.65, tint, 0.42);
        this.b.flash(mouth, SUN.hot, 2, 0.25);
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          fx.streaks.spawn({ pos: this.b.v2.set(p.x + Math.cos(a) * 0.6, p.y + 1.35, p.z + Math.sin(a) * 0.6), vel: this.b.v1.set(Math.cos(a) * ev.radius * 2.0, fx.rand(0, 0.8), Math.sin(a) * ev.radius * 2.0), life: fx.rand(0.24, 0.4), width: 0.065, stretch: 0.075, color: SUN.hot, colorEnd: SUN.cool, drag: 2.6 });
        }
        fx.flashLight(mouth, SUN.light, 32, 0.3);
        break;
      }
      case 'unbroken': {
        // One great ring of gold over the ground, rising golden streaks, and a crisp shockwave.
        const tint = unit ? this.b.rim(SUN, unit.team) : SUN.paintHot;
        this.b.wave(p, ev.radius, tint, 0.8, 0.95, true);
        this.b.wave(p, ev.radius * 0.7, SUN.paintMid, 0.6, 0.7, true);
        this.b.wave(p, ev.radius * 0.4, SUN.paintCool, 0.45, 0.6, true);
        this.b.ring(this.b.v3.set(p.x, p.y + 1.2, p.z), UP, ev.radius * 0.75, SUN.paintHot, 0.5);
        this.b.shock(0.4, p);
        for (let i = 0; i < 30; i++) {
          const a = fx.rand(0, Math.PI * 2), r = fx.rand(0.3, 2.8);
          fx.streaks.spawn({ pos: this.b.v2.set(p.x + Math.cos(a) * r, p.y + fx.rand(0.05, 0.8), p.z + Math.sin(a) * r), vel: this.b.v1.set(Math.cos(a) * 1.2, fx.rand(5, 11), Math.sin(a) * 1.2), life: fx.rand(0.45, 0.85), width: 0.075, stretch: 0.08, color: SUN.hot, colorEnd: SUN.cool, drag: 1.2 });
        }
        fx.flashLight(this.b.v3.set(p.x, p.y + 1.6, p.z), SUN.light, 75, 0.5);
        break;
      }
      case 'vaultingRush':
        // He comes down hard, though not as an Avalanche does.
        // Lit rings, since dust the colour of the ground it lies on cannot be seen.
        this.b.wave(p, ev.radius, unit ? this.b.rim(EARTH, unit.team) : EARTH.paintHot, 0.6, 0.9, true);
        this.b.wave(p, ev.radius * 0.55, EARTH.paintMid, 0.4, 0.5, true);
        this.b.puff(p, DUST, DUST_END, 9, [0.5, 1.8], 0.45, ev.radius * 0.5);
        this.b.scraps(this.b.v3.set(p.x, p.y + 0.2, p.z), UP, [0.42, 0.36, 0.3], 10, 6, 0.13);
        this.b.shock(0.28, p);
        fx.decal('gouge', p, UP, ev.radius * 0.6, 11);
        // Dust rolls out along the ground from under him, so whoever landed sees it too.
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          this.b.fog({ pos: this.b.v2.set(p.x + Math.cos(a) * ev.radius * 0.3, p.y + 0.25, p.z + Math.sin(a) * ev.radius * 0.3), vel: this.b.v1.set(Math.cos(a) * ev.radius * 1.1, fx.rand(0.4, 1.2), Math.sin(a) * ev.radius * 1.1), life: fx.rand(0.5, 0.85), size: [0.4, 1.5], color: [0.86, 0.8, 0.7], colorEnd: [0.95, 0.9, 0.82], alpha: 0.4, drag: 2.2 });
        }
        break;
      case 'avalanche':
        this.dropLanding(ev.unit);
        this.b.slam(p, ev.radius, EARTH, [0.42, 0.36, 0.3], 'scorch');
        fx.decal('gouge', p, UP, ev.radius * 0.7, 12);
        break;
      default:
        return false;
    }
    return true;
  }

  /** Builds a terrain-draped strip geometry sampling `fx.ground` along a corridor so telegraphs never float over stairs/ramps. */
  private drapedStripGeo(origin: THREE.Vector3, fwdX: number, fwdZ: number, rightX: number, rightZ: number, length: number, latA: number, latB: number, lift: number, segs: number): THREE.BufferGeometry {
    const { fx } = this.b;
    const pos = new Float32Array((segs + 1) * 2 * 3);
    const idx: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const d = (i / segs) * length;
      const cx = origin.x + fwdX * d;
      const cz = origin.z + fwdZ * d;
      const ax = cx + rightX * latA, az = cz + rightZ * latA;
      const bx = cx + rightX * latB, bz = cz + rightZ * latB;
      const ay = fx.ground(ax, az, origin.y) + lift;
      const by = fx.ground(bx, bz, origin.y) + lift;
      const o = i * 6;
      pos[o] = ax; pos[o + 1] = ay; pos[o + 2] = az;
      pos[o + 3] = bx; pos[o + 4] = by; pos[o + 5] = bz;
      if (i < segs) {
        const b = i * 2;
        idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.userData.own = true;
    return geo;
  }

  /** Updates a terrain-draped rail strip to a new lateral center offset, snapping every vertex to true ground height. */
  private updateDrapedStrip(geo: THREE.BufferGeometry, origin: THREE.Vector3, fwdX: number, fwdZ: number, rightX: number, rightZ: number, length: number, latA: number, latB: number, lift: number, segs: number): void {
    const { fx } = this.b;
    const attr = geo.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i <= segs; i++) {
      const d = (i / segs) * length;
      const cx = origin.x + fwdX * d;
      const cz = origin.z + fwdZ * d;
      const ax = cx + rightX * latA, az = cz + rightZ * latA;
      const bx = cx + rightX * latB, bz = cz + rightZ * latB;
      const o = i * 6;
      arr[o] = ax; arr[o + 1] = fx.ground(ax, az, origin.y) + lift; arr[o + 2] = az;
      arr[o + 3] = bx; arr[o + 4] = fx.ground(bx, bz, origin.y) + lift; arr[o + 5] = bz;
    }
    attr.needsUpdate = true;
  }

  /** The ground glows along the line a moment before it breaks, with terrain-draped closing danger rails. */
  riftComing(pos: THREE.Vector3, yaw: number, length: number, halfWidth: number, delay: number, team: number): void {
    const { fx } = this.b;
    const enemy = !this.b.friendly(team);
    const tint = this.b.rim(EARTH, team);
    const fwdX = -Math.sin(yaw), fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
    const segs = Math.max(8, Math.round(length * 1.4));
    const origin = pos.clone();
    // Terrain-draped floor + inward-closing edge rails that conform smoothly to stairs, ramps, and uneven paving.
    const floorMat = fx.flatMat(tint, enemy ? 0.24 : 0.13, true);
    floorMat.polygonOffset = true;
    floorMat.polygonOffsetFactor = -4;
    const floor = new THREE.Mesh(this.drapedStripGeo(origin, fwdX, fwdZ, rightX, rightZ, length, -halfWidth, halfWidth, 0.06, segs), floorMat);
    const railMat = fx.flatMat(tint, enemy ? 0.94 : 0.68, true);
    railMat.polygonOffset = true;
    railMat.polygonOffsetFactor = -5;
    const leftGeo = this.drapedStripGeo(origin, fwdX, fwdZ, rightX, rightZ, length, -halfWidth - 0.08, -halfWidth + 0.08, 0.08, segs);
    const rightGeo = this.drapedStripGeo(origin, fwdX, fwdZ, rightX, rightZ, length, halfWidth - 0.08, halfWidth + 0.08, 0.08, segs);
    const leftRail = new THREE.Mesh(leftGeo, railMat);
    const rightRail = new THREE.Mesh(rightGeo, railMat);
    fx.addTransient([floor, leftRail, rightRail], Math.max(0.05, delay), (t) => {
      const inset = halfWidth - (halfWidth - 0.12) * t;
      this.updateDrapedStrip(leftGeo, origin, fwdX, fwdZ, rightX, rightZ, length, -inset - 0.08, -inset + 0.08, 0.08, segs);
      this.updateDrapedStrip(rightGeo, origin, fwdX, fwdZ, rightX, rightZ, length, inset - 0.08, inset + 0.08, 0.08, segs);
      floorMat.opacity = (enemy ? 0.24 : 0.13) * (0.65 + 0.35 * t);
      railMat.opacity = (enemy ? 0.94 : 0.68) * (0.7 + 0.3 * t);
    });
    this.b.along(pos, yaw, length, halfWidth * 0.3, (x, y, z) => {
      fx.streaks.spawn({ pos: this.b.v2.set(x, y + 0.08, z), vel: this.b.v1.set(0, fx.rand(1.2, 2.8), 0), life: delay + 0.08, width: 0.06, stretch: 0.07, color: tint, colorEnd: tint });
      this.b.fog({ pos: this.b.v2.set(x, y + 0.1, z), vel: this.b.v1.set(0, fx.rand(0.4, 1.2), 0), life: delay + fx.rand(0.1, 0.3), size: [0.3, 0.9], color: DUST, colorEnd: DUST_END, alpha: 0.4, drag: 1 });
    }, Math.round(length * 2));
    const marks = Math.max(4, Math.round(length * 1.2));
    for (let i = 0; i <= marks; i++) {
      const d = (i / marks) * length;
      for (const side of [-1, 1]) {
        const x = pos.x + fwdX * d - fwdZ * side * halfWidth, z = pos.z + fwdZ * d + fwdX * side * halfWidth;
        fx.glow.spawn({ pos: this.b.v2.set(x, fx.ground(x, z, pos.y) + 0.1, z), vel: this.b.v1.set(0, 0.25, 0), life: delay + 0.15, size: [0.2, 0.1], color: tint, colorEnd: tint });
      }
    }
  }

  /** Jagged basalt slabs erupt sequentially down the line, stand a moment, and sink back. */
  rift(pos: THREE.Vector3, yaw: number, length: number, halfWidth: number): void {
    const { fx } = this.b;
    const shards: THREE.Mesh[] = [];
    this.b.along(pos, yaw, length, halfWidth, (x, y, z, share) => {
      // Nothing breaks through right under the one who swung, and the stones near them are low:
      // seen from behind the axe, tall ones there would be a wall across the view.
      const along = share * length;
      if (along < 1.8) return;
      const grown = 0.45 + 0.55 * Math.min(1, (along - 1.8) / 5);
      const shard = new THREE.Mesh(this.b.basaltSlabGeo, this.stoneMat);
      shard.position.set(x, y - 0.06, z);
      shard.rotation.set(fx.rand(-0.35, 0.35), yaw + fx.rand(-0.7, 0.7), fx.rand(-0.35, 0.35));
      shard.userData.h = fx.rand(1.0, 2.5) * grown;
      shard.userData.w = fx.rand(1.4, 2.5) * (0.65 + 0.35 * grown);
      shard.userData.delay = share * 0.16;
      shard.castShadow = false;
      shards.push(shard);
      fx.shards.spawn({ pos: this.b.v2.set(x, y + 0.3, z), vel: this.b.v1.set(fx.rand(-3.5, 3.5), fx.rand(4.5, 10), fx.rand(-3.5, 3.5)), life: fx.rand(0.65, 1.15), size: [fx.rand(0.14, 0.28), 0.06], color: [0.46, 0.38, 0.3], gravity: 20, spin: fx.rand(-12, 12) });
      fx.streaks.spawn({ pos: this.b.v2.set(x, y + 0.25, z), vel: this.b.v1.set(fx.rand(-2.5, 2.5), fx.rand(5, 11), fx.rand(-2.5, 2.5)), life: fx.rand(0.25, 0.5), width: 0.065, stretch: 0.075, color: EARTH.hot, colorEnd: EARTH.cool, gravity: 10, drag: 1.4 });
      if (shards.length % 2 === 0) this.b.fog({ pos: this.b.v2.set(x, y + 0.2, z), vel: this.b.v1.set(fx.rand(-1, 1), 1.4, fx.rand(-1, 1)), life: 0.9, size: [0.6, 1.9], color: DUST, colorEnd: DUST_END, alpha: 0.4, drag: 1.5 });
    }, Math.max(8, Math.round(length * 1.8)));
    fx.addTransient(shards, 1.35, (t) => {
      for (const s of shards) {
        const local = Math.max(0, t - (s.userData.delay as number));
        const rise = Math.min(1, local / 0.07);
        const sink = Math.min(1, Math.max(0, (t - 0.65) / 0.35));
        const up = (1 - Math.pow(1 - rise, 3)) * (1 - sink * sink);
        s.scale.set(s.userData.w, Math.max(0.001, s.userData.h * up), s.userData.w);
      }
    });
    const fwdX = -Math.sin(yaw), fwdZ = -Math.cos(yaw);
    const me = this.b.host.me();
    for (const share of [0.2, 0.7]) {
      const at = this.b.v3.set(pos.x + fwdX * length * share, pos.y + 0.8, pos.z + fwdZ * length * share);
      // A few strides off, a full flash hides whoever the line has caught: close to the eye it is drawn smaller.
      const near = Math.min(1, Math.hypot(at.x - me.pos.x, at.z - me.pos.z) / 10);
      this.b.flash(at, EARTH.hot, 1.1 + 1.3 * near, 0.22);
      fx.flashLight(at, EARTH.light, 36, 0.3);
    }
    this.b.shock(0.42, this.b.v3.set(pos.x + fwdX * length * 0.4, pos.y + 0.6, pos.z + fwdZ * length * 0.4));
    for (const share of [0.25, 0.55, 0.85]) {
      const gx = pos.x + fwdX * length * share;
      const gz = pos.z + fwdZ * length * share;
      fx.decal('gouge', this.b.v3.set(gx, fx.ground(gx, gz, pos.y), gz), UP, Math.max(1.2, halfWidth * 1.1), 12);
    }
  }

  /**
   * A blow on the shield the player holds up. It lands an arm's length from the eye, so nothing is drawn there that
   * would fill the view: what it throws off streams out past the shield's rim, and its light falls on the shield and
   * the arm. Broken, the shield bursts outward into splinters and chips of iron, away from the eye.
   */
  ownShieldStruck(ev: Extract<SimEvent, { type: 'barrierHit' }>): void {
    const { fx } = this.b;
    const me = this.b.host.me();
    const p = tv(ev.pos);
    // Out from the eye through the shield, along the ground.
    const out = this.b.v3.set(ev.pos.x - me.pos.x, 0, ev.pos.z - me.pos.z);
    if (out.lengthSq() < 1e-6) out.set(-Math.sin(me.yaw), 0, -Math.cos(me.yaw));
    out.normalize();
    const side = new THREE.Vector3(-out.z, 0, out.x);
    const palette = BY_SHOT[ev.ability as ProjectileKind] ?? BY_ABILITY[ev.ability] ?? STEEL;
    const weight = Math.min(1, 0.35 + ev.amount / 500);
    const count = ev.broken ? 26 : 8 + Math.round(10 * weight);
    for (let i = 0; i < count; i++) {
      // Round the rim: across the face of the shield, and a little on past it.
      const a = fx.rand(0, Math.PI * 2);
      const across = this.b.v1.copy(side).multiplyScalar(Math.cos(a)).setY(Math.sin(a) * 0.8);
      const from = this.b.v2.copy(p).addScaledVector(out, 0.15).addScaledVector(across, fx.rand(0.25, 0.45));
      fx.streaks.spawn({ pos: from, vel: across.multiplyScalar(fx.rand(5, 10)).addScaledVector(out, fx.rand(1.5, 4.5)), life: fx.rand(0.16, 0.32), width: fx.rand(0.025, 0.05), stretch: 0.06, color: palette.hot, colorEnd: palette.cool, gravity: 6, drag: 2.5 });
    }
    fx.flashLight(this.b.v2.copy(p).addScaledVector(out, -0.3), palette.light, 10 + 14 * weight, 0.16);
    if (!ev.broken) return;
    // Splinters and iron flung out ahead, and dust where it was.
    const ahead = this.b.v2.copy(p).addScaledVector(out, 0.5);
    for (let i = 0; i < 24; i++) {
      fx.shards.spawn({ pos: ahead, vel: this.b.v1.copy(out).multiplyScalar(fx.rand(3.5, 9)).add(new THREE.Vector3(side.x * fx.rand(-4, 4), fx.rand(0.5, 4.5), side.z * fx.rand(-4, 4))), life: fx.rand(0.5, 0.9), size: [fx.rand(0.06, 0.13), 0.04], color: i % 3 === 0 ? IRON : SPLINTER, gravity: 15, drag: 1, spin: fx.rand(-12, 12) });
    }
    this.b.puff(this.b.v2.copy(p).addScaledVector(out, 1.6), DUST, DUST_END, 5, [0.4, 1.2], 0.35, 0.8);
    fx.flashLight(ahead, STEEL.light, 30, 0.25);
  }

  /** A warrior's shield seen broken: it bursts into splinters and chips of iron, both ways, with dust at its foot. */
  shieldShattered(pos: THREE.Vector3, yaw: number, halfWidth: number, halfHeight: number, color: RGB): void {
    const { fx } = this.b;
    const across = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const facing = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    for (let i = 0; i < 32; i++) {
      const at = this.b.v2.copy(pos).addScaledVector(across, fx.rand(-1, 1) * halfWidth).setY(pos.y + fx.rand(-1, 1) * halfHeight);
      const way = fx.rand(0, 1) < 0.5 ? -1 : 1;
      fx.shards.spawn({ pos: at, vel: this.b.v1.copy(facing).multiplyScalar(way * fx.rand(2.5, 7)).addScaledVector(across, fx.rand(-2.5, 2.5)).setY(fx.rand(1.2, 4.5)), life: fx.rand(0.6, 1.15), size: [fx.rand(0.1, 0.22), 0.05], color: i % 3 === 0 ? IRON : SPLINTER, gravity: 14, drag: 0.8, spin: fx.rand(-14, 14) });
    }
    this.b.sparks(pos, null, STEEL, 20, 9, 0.16, 9);
    this.b.flash(pos, color, 2.2, 0.25);
    const foot = this.b.v3.copy(pos).setY(pos.y - halfHeight + 0.2);
    this.b.puff(foot, DUST, DUST_END, 6, [0.5, 1.5], 0.4, halfWidth);
    fx.flashLight(pos, STEEL.light, 36, 0.3);
    this.b.shock(0.28, pos);
  }

  /**
   * A charge runs into someone: a hard ring of dust and a burst of grit where it struck, and they are thrown, dust
   * torn off them as they fly. Struck themselves, the player sees only the dust.
   */
  rammed(sim: WorldView, ev: Extract<SimEvent, { type: 'damage' }>): void {
    const { fx } = this.b;
    const target = sim.unit(ev.target);
    if (!target) return;
    this.flung.set(ev.target, 0);
    const source = sim.unit(ev.source);
    const p = tv(ev.pos);
    const into = this.b.v3.set(target.pos.x - (source?.pos.x ?? p.x), 0, target.pos.z - (source?.pos.z ?? p.z));
    if (into.lengthSq() < 1e-6) into.set(0, 0, 1);
    into.normalize();
    const feet = new THREE.Vector3(target.pos.x, target.pos.y + 0.15, target.pos.z);
    this.b.wave(feet, 2.6, EARTH.paintHot, 0.4, 0.8, true);
    this.b.puff(feet, DUST, DUST_END, 8, [0.5, 1.6], 0.45, 1.2);
    const me = this.b.host.me();
    if (target === me) return;
    // The player's own charge strikes an arm's length from their eye: grit and sparks thrown on ahead, no light to fill the view.
    const own = source === me;
    if (!own) {
      this.b.ring(p, into, 1.1, EARTH.paintHot, 0.24);
      this.b.flash(p, EARTH.hot, 1.5, 0.16);
    }
    this.b.sparks(p, into, STEEL, 12, own ? 6 : 8, own ? 0.08 : 0.14, 9);
    this.b.scraps(p, into, [0.42, 0.36, 0.3], 8, 6, 0.1);
    fx.flashLight(p, EARTH.light, 26, 0.22);
  }

  /** A Riftcleave catches someone on its line: the ground breaks up under them in a burst of dust and stone. */
  riftCaught(sim: WorldView, target: number): void {
    const unit = sim.unit(target);
    if (!unit || !this.b.seen(sim, unit)) return;
    const feet = new THREE.Vector3(unit.pos.x, unit.pos.y + 0.15, unit.pos.z);
    this.b.wave(feet, 2.2, EARTH.paintHot, 0.4, 0.8, true);
    this.b.puff(feet, DUST, DUST_END, 8, [0.6, 1.8], 0.45, 1.4);
    if (unit === this.b.host.me()) return;
    this.b.scraps(feet, UP, [0.42, 0.36, 0.3], 12, 7, 0.16);
    this.b.sparks(this.b.v3.set(unit.pos.x, unit.pos.y + unit.height * 0.5, unit.pos.z), UP, EARTH, 10, 6, 0.14, 6);
    this.b.shell(unit, EARTH.mid, 0.45, 0.2);
  }

  private dropLanding(unitId: number): void {
    const entry = this.landings.get(unitId);
    if (!entry) return;
    this.b.fx.scene.remove(entry.edge.mesh);
    entry.edge.dispose();
    if (entry.fill) {
      this.b.fx.scene.remove(entry.fill.mesh);
      entry.fill.dispose();
    }
    if (entry.sweep) {
      this.b.fx.scene.remove(entry.sweep.mesh);
      entry.sweep.dispose();
    }
    this.landings.delete(unitId);
  }

  /** Takes everything of this out of the world, for a new sitting of play. */
  reset(): void {
    for (const id of [...this.landings.keys()]) this.dropLanding(id);
    this.flung.clear();
    this.myShield = 0;
  }

  /** Thrown by a charge: dust torn off them while they fly. */
  updateFlung(sim: WorldView, dt: number): void {
    const { fx } = this.b;
    const me = this.b.host.me();
    for (const [id, age] of this.flung) {
      const unit = sim.unit(id);
      if (!unit || !unit.alive || age > 1.2 || (age > 0.15 && unit.grounded)) {
        this.flung.delete(id);
        continue;
      }
      this.flung.set(id, age + dt);
      if (unit === me || Math.random() > dt * 30) continue;
      this.b.fog({ pos: this.b.v2.set(unit.pos.x + fx.rand(-0.3, 0.3), unit.pos.y + fx.rand(0.1, unit.height * 0.8), unit.pos.z + fx.rand(-0.3, 0.3)), vel: this.b.v1.set(-unit.vel.x * 0.12, 0.3, -unit.vel.z * 0.12), life: fx.rand(0.4, 0.7), size: [0.4, 1.2], color: DUST, colorEnd: DUST_END, alpha: 0.4, drag: 2 });
    }
  }

  /** A landing circle turns while the warrior is in the air, and is cleared if the leap never lands. */
  updateLandings(sim: WorldView, dt: number, time: number): void {
    for (const [id, entry] of this.landings) {
      const unit = sim.unit(id);
      if (!unit || !unit.alive || (unit.grounded && !unit.hero?.airLock)) {
        this.dropLanding(id);
        continue;
      }
      entry.age += dt;
      const t = Math.min(1, entry.age / entry.delay);
      entry.edge.picture(1, time * (entry.enemy ? 2.1 : 1.5));
      entry.edge.material.opacity = 0.72 + Math.sin(time * 12) * 0.16;
      if (entry.fill) {
        entry.fill.picture(t);
        entry.fill.material.opacity = 0.26 + 0.28 * t;
      }
      if (entry.sweep) {
        entry.sweep.picture(Math.max(0.08, 1 - t));
        const pulse = t > 0.65 ? 0.8 + 0.2 * Math.sin(time * 26) : 1;
        entry.sweep.material.opacity = (0.65 + 0.35 * t) * pulse;
      }
    }
  }
}
