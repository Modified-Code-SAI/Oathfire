// The shaman's own effects.

import * as THREE from 'three';
import { SHAMAN } from '../../../sim/data';
import type { WorldView } from '../../world';
import type { SimEvent, Unit } from '../../../sim/types';
import type { V3 } from '../../../sim/vec';
import { UP } from '../fx';
import { slashMaterial } from '../vfxShaders';
import type { Brush } from './brush';
import { DUST, DUST_END, EARTH, SPRING, STORM, WHITE } from './palettes';
import type { HeroFx } from './views';
import type { Zones } from './zones';

export class ShamanFx implements HeroFx {
  /** Shamen riding a Galeleap, and seconds since each leapt: a wake of wind behind them, and the gust they land in. */
  private readonly gales = new Map<number, number>();

  constructor(
    private readonly b: Brush,
    private readonly zones: Zones,
  ) {}

  /** What is drawn as one of the shaman's abilities is cast. False when the ability is not theirs. */
  cast(ev: Extract<SimEvent, { type: 'cast' }>, sim: WorldView, unit: Unit, feet: THREE.Vector3, chest: THREE.Vector3): boolean {
    const { fx } = this.b;
    switch (ev.ability) {
      case 'wellspringTotem':
      case 'graniteTotem':
      case 'thunderhead':
        // The totem's arrival is drawn when it is summoned.
        break;
      case 'galeleap':
        this.gales.set(ev.unit, 0);
        this.b.wave(feet, 3, STORM.paintHot, 0.45, 0.8, true);
        // A spiral of wind streaks wound up around him as the gust throws him skyward.
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 4, r = 0.65 + i * 0.03;
          fx.streaks.spawn({ pos: this.b.v2.set(feet.x + Math.cos(a) * r, feet.y + 0.15 + i * 0.1, feet.z + Math.sin(a) * r), vel: this.b.v1.set(-Math.sin(a) * 4.5, fx.rand(6.5, 11), Math.cos(a) * 4.5), life: fx.rand(0.32, 0.52), width: 0.065, stretch: 0.08, color: [1.15, 1.32, 1.55], colorEnd: STORM.cool, drag: 2 });
        }
        for (let i = 0; i < 14; i++) {
          const a = fx.rand(0, Math.PI * 2);
          this.b.fog({ pos: this.b.v2.set(feet.x + Math.cos(a) * 0.5, feet.y + 0.2, feet.z + Math.sin(a) * 0.5), vel: this.b.v1.set(Math.cos(a) * 3, fx.rand(2, 6), Math.sin(a) * 3), life: fx.rand(0.4, 0.7), size: [0.4, 1.4], color: [0.85, 0.92, 1], colorEnd: [0.95, 0.98, 1], alpha: 0.35, drag: 2.5 });
        }
        break;
      case 'squall': {
        // 3 sweeping volumetric wind-gust ribbons + torn cloud + high-velocity wind streaks blasting forward.
        const ahead = this.b.v3.set(ev.dir.x, 0, ev.dir.z).normalize();
        const reach = SHAMAN.squall.reach, spread = (SHAMAN.squall.arcDegrees * Math.PI) / 360;
        const yaw = Math.atan2(-ahead.x, -ahead.z);
        const gusts: { mesh: THREE.Mesh; fx: ReturnType<typeof slashMaterial>; lag: number; yOff: number; roll: number }[] = [];
        for (let k = 0; k < 3; k++) {
          const gustFx = slashMaterial([0.65, 0.85, 1.0], STORM.paintHot, 0.86);
          const mesh = new THREE.Mesh(this.b.slashGeo, gustFx.material);
          mesh.renderOrder = 10;
          gusts.push({ mesh, fx: gustFx, lag: k * 0.14, yOff: 0.45 + k * 0.55, roll: (k - 1) * 0.24 });
        }
        const origin = feet.clone();
        const dirCopy = ahead.clone();
        fx.addTransient(gusts.map((g) => g.mesh), 0.38, (t) => {
          for (const g of gusts) {
            const local = Math.max(0, (t - g.lag) / (1 - g.lag));
            g.mesh.visible = local > 0;
            if (!g.mesh.visible) continue;
            const out = 1.2 + (reach - 1.2) * (1 - Math.pow(1 - local, 2.2));
            g.mesh.position.set(origin.x + dirCopy.x * out * 0.42, origin.y + g.yOff, origin.z + dirCopy.z * out * 0.42);
            g.mesh.rotation.set(0, yaw, g.roll);
            const scale = 1.2 + out * 0.52;
            g.mesh.scale.set(scale, 1.1, scale);
            g.fx.age.value = local;
          }
        });
        for (let i = 0; i < 46; i++) {
          const turn = fx.rand(-spread, spread), speed = reach / fx.rand(0.26, 0.46);
          const dx = ahead.x * Math.cos(turn) - ahead.z * Math.sin(turn), dz = ahead.z * Math.cos(turn) + ahead.x * Math.sin(turn);
          const from = this.b.v2.set(chest.x + dx * 1.2, chest.y + fx.rand(-0.8, 0.6), chest.z + dz * 1.2);
          if (i % 2 === 0) this.b.fog({ pos: from, vel: this.b.v1.set(dx * speed, fx.rand(0, 1.5), dz * speed), life: fx.rand(0.3, 0.5), size: [0.4, 1.6], color: [0.85, 0.92, 1], colorEnd: [0.95, 0.98, 1], alpha: 0.34, drag: 1.2 });
          else fx.streaks.spawn({ pos: from, vel: this.b.v1.set(dx * speed * 1.35, fx.rand(-0.4, 1.4), dz * speed * 1.35), life: fx.rand(0.2, 0.34), width: 0.06, stretch: 0.085, color: STORM.hot, colorEnd: STORM.mid, drag: 0.7 });
        }
        this.b.wave(feet, 2.4, STORM.paintHot, 0.3, 0.7, true);
        this.b.shock(0.24, chest);
        break;
      }
      case 'cloudstride':
        // Cloud gathers under his feet.
        this.b.wave(feet, 1.8, STORM.paintHot, 0.35, 0.75, true);
        this.b.puff(feet, [0.88, 0.93, 1], [0.97, 0.99, 1], 7, [0.5, 1.5], 0.4, 1.1);
        break;
      case 'walkingStorm': {
        // The storm gathers over his own head.
        const above = this.b.v3.set(feet.x, feet.y + unit.height + 0.6, feet.z);
        this.b.flash(above, STORM.hot, 2.6, 0.3);
        this.b.puff(above, [0.6, 0.66, 0.82], [0.82, 0.86, 0.95], 8, [0.6, 1.8], 0.45, 1);
        this.b.wave(feet, SHAMAN.walkingStorm.auraRadius, this.b.rim(STORM, unit.team), 0.6, 0.7, true);
        this.b.shock(0.32, feet);
        fx.flashLight(above, STORM.light, 55, 0.4);
        break;
      }
      default:
        return false;
    }
    return true;
  }

  /** What is drawn as one of the shaman's abilities goes off around a spot. False when the ability is not theirs. */
  burst(ev: Extract<SimEvent, { type: 'burst' }>, sim: WorldView, p: THREE.Vector3, unit: Unit | undefined): boolean {
    const { fx } = this.b;
    switch (ev.ability) {
      case 'thunderhead': {
        if (ev.hits === 0) break;
        const top = this.b.crown(sim, ev.unit, ev.pos);
        this.b.flash(top, STORM.hot, 2.2, 0.2);
        this.b.wave(p, ev.radius, unit ? this.b.rim(STORM, unit.team) : STORM.paintHot, 0.4, 0.5, true);
        break;
      }
      case 'walkingStorm': {
        if (ev.hits === 0) break;
        // The storm is over his head, and that is where it flashes.
        const top = unit ? this.b.v3.set(unit.pos.x, unit.pos.y + unit.height + 0.6, unit.pos.z) : p;
        this.b.flash(top, STORM.hot, 2, 0.2);
        this.b.wave(p, ev.radius, unit ? this.b.rim(STORM, unit.team) : STORM.paintHot, 0.4, 0.45, true);
        break;
      }
      case 'suddenRain': {
        // Crisp velocity-stretched raindrop streaks + splashing water droplets & ground ripple waves.
        this.b.wave(p, ev.radius, unit ? this.b.rim(SPRING, unit.team) : SPRING.paintHot, 0.6, 0.85, true);
        this.b.wave(p, ev.radius * 0.55, SPRING.paintMid, 0.45, 0.5, true);
        for (let i = 0; i < 110; i++) {
          const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * ev.radius;
          fx.streaks.spawn({
            pos: this.b.v2.set(p.x + Math.cos(a) * r, p.y + fx.rand(2.8, 9.5), p.z + Math.sin(a) * r),
            vel: this.b.v1.set(0.7, -fx.rand(13, 19), 0.35),
            life: fx.rand(0.28, 0.55),
            width: 0.032,
            stretch: 0.065,
            color: SPRING.hot,
            colorEnd: SPRING.mid,
            drag: 0,
            alpha: 0.82,
          });
        }
        // Where it lands, it splashes into tumbling droplets.
        for (let i = 0; i < 32; i++) {
          const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * ev.radius;
          const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
          fx.shards.spawn({ pos: this.b.v2.set(x, fx.ground(x, z, p.y) + 0.1, z), vel: this.b.v1.set(fx.rand(-1.4, 1.4), fx.rand(1.8, 4.2), fx.rand(-1.4, 1.4)), life: fx.rand(0.3, 0.55), size: [0.1, 0.03], color: SPRING.paintHot, gravity: 13, spin: fx.rand(-8, 8) });
        }
        fx.flashLight(this.b.v3.set(p.x, p.y + 2, p.z), SPRING.light, 44, 0.4);
        break;
      }
      case 'shudderstoneTotem': {
        // The ground jumps around the totem, hit or no hit, so its beat can be read and stepped between.
        this.b.wave(p, ev.radius, unit ? this.b.rim(EARTH, unit.team) : EARTH.paintHot, 0.4, 0.95, true);
        this.b.wave(p, ev.radius * 0.55, EARTH.paintMid, 0.3, 0.5, true);
        this.b.scraps(this.b.v3.set(p.x, p.y + 0.2, p.z), UP, [0.44, 0.37, 0.3], 12, 6.5, 0.14);
        this.b.shock(0.24, p);
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          this.b.fog({ pos: this.b.v2.set(p.x + Math.cos(a) * ev.radius * 0.3, p.y + 0.25, p.z + Math.sin(a) * ev.radius * 0.3), vel: this.b.v1.set(Math.cos(a) * ev.radius * 1.1, fx.rand(0.4, 1.2), Math.sin(a) * ev.radius * 1.1), life: fx.rand(0.45, 0.75), size: [0.4, 1.4], color: DUST, colorEnd: DUST_END, alpha: 0.35, drag: 2.2 });
        }
        break;
      }
      default:
        return false;
    }
    return true;
  }

  /** Someone came down: a shaman off a Galeleap lands in a gust. */
  landed(ev: Extract<SimEvent, { type: 'land' }>, sim: WorldView): void {
    if (this.gales.delete(ev.unit) && ev.speed > 5) this.galeLanded(sim, ev.unit);
  }

  /** Lightning out of a clear sky, onto the circle that warned of it. */
  boltLanded(strike: number, at: THREE.Vector3, radius: number): void {
    const { fx } = this.b;
    this.zones.dropWarning(strike);
    const sky = new THREE.Vector3(at.x + fx.rand(-2, 2), at.y + 26, at.z + fx.rand(-2, 2));
    this.b.lightning(sky, at.clone(), STORM, 0.15, 0.34);
    this.b.lightning(sky.clone().add(this.b.v1.set(fx.rand(-1, 1), 0, fx.rand(-1, 1))), at.clone(), STORM, 0.06, 0.26);
    const above = this.b.v3.set(at.x, at.y + 0.8, at.z);
    this.b.flash(above, WHITE, 3.4, 0.22);
    this.b.wave(at, radius, STORM.paintHot, 0.45, 0.95, true);
    this.b.wave(at, radius * 0.55, STORM.paintMid, 0.3, 0.6, true);
    this.b.sparks(above, UP, STORM, 26, 13, 0.16, 8);
    this.b.shock(0.5, at);
    fx.decal('lightning', at, UP, radius * 0.85, 10);
    fx.flashLight(above, STORM.light, 80, 0.32);
  }

  /**
   * Whoever the Skyfork strikes, the bolt or a fork of it, is lit up by it for a moment: a shell of blue-white light
   * and small arcs crawling over the body from head to foot. A Walking Storm, which strikes again and again, brings
   * only the arcs (`glow` false).
   */
  shocked(sim: WorldView, at: V3, glow = true): void {
    let struck: Unit | undefined, best = 1.6;
    for (const u of sim.units) {
      if (!u.alive || u.removed) continue;
      const d = Math.hypot(u.pos.x - at.x, u.pos.y + u.height * 0.5 - at.y, u.pos.z - at.z);
      if (d < best) [struck, best] = [u, d];
    }
    // On the player's own body the arcs would cross the whole view: being struck is told to them in other ways.
    if (!struck || struck === this.b.host.me() || !this.b.seen(sim, struck)) return;
    if (glow) this.b.shell(struck, STORM.paintMid, 0.3, 0.55);
    const { fx } = this.b;
    const u = struck;
    for (let i = 0; i < 3; i++) {
      const a = fx.rand(0, Math.PI * 2), b = a + fx.rand(-1.2, 1.2);
      const top = new THREE.Vector3(u.pos.x + Math.cos(a) * u.radius, u.pos.y + u.height * fx.rand(0.65, 1), u.pos.z + Math.sin(a) * u.radius);
      const low = new THREE.Vector3(u.pos.x + Math.cos(b) * u.radius, u.pos.y + u.height * fx.rand(0.05, 0.4), u.pos.z + Math.sin(b) * u.radius);
      this.b.lightning(top, low, STORM, 0.018, 0.16, false, 1.6);
    }
  }

  /**
   * A Galeleap comes down: the gust he rode slams into the ground with him and blows out all round, throwing up
   * dust, wind streaks, and a landing shockwave.
   */
  private galeLanded(sim: WorldView, id: number): void {
    const unit = sim.unit(id);
    if (!unit) return;
    const { fx } = this.b;
    const feet = new THREE.Vector3(unit.pos.x, unit.pos.y, unit.pos.z);
    this.b.wave(feet, 3.8, STORM.paintMid, 0.4, 0.75, true);
    this.b.wave(feet, 2.3, [0.9, 0.95, 1], 0.3, 0.5, true);
    this.b.shock(0.26, feet);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      this.b.fog({ pos: this.b.v2.set(feet.x + Math.cos(a) * 0.6, feet.y + 0.2, feet.z + Math.sin(a) * 0.6), vel: this.b.v1.set(Math.cos(a) * 6, fx.rand(0.3, 0.9), Math.sin(a) * 6), life: fx.rand(0.4, 0.65), size: [0.5, 1.5], color: DUST, colorEnd: DUST_END, alpha: 0.32, drag: 3 });
      fx.streaks.spawn({ pos: this.b.v2.set(feet.x + Math.cos(a) * 0.5, feet.y + 0.25, feet.z + Math.sin(a) * 0.5), vel: this.b.v1.set(Math.cos(a) * 8.5, fx.rand(0.4, 1.6), Math.sin(a) * 8.5), life: fx.rand(0.24, 0.4), width: 0.055, stretch: 0.075, color: STORM.hot, colorEnd: STORM.cool, drag: 3 });
    }
  }

  stormCalled(pos: THREE.Vector3, team: number): void {
    const { fx } = this.b;
    const top = new THREE.Vector3(pos.x, pos.y + SHAMAN.thunderhead.height, pos.z);
    const sky = new THREE.Vector3(pos.x + fx.rand(-3, 3), pos.y + 34, pos.z + fx.rand(-3, 3));
    this.b.lightning(sky, top.clone(), STORM, 0.18, 0.48, false, 1.3);
    this.b.lightning(sky.clone(), top.clone(), STORM, 0.07, 0.38, false, 1.8);
    // Up close the light is drawn thinner and softer, or whoever stands by the totem sees nothing but white.
    const me = this.b.host.me();
    const far = Math.min(1, Math.max(0, (Math.hypot(pos.x - me.pos.x, pos.z - me.pos.z) - 4) / 16));
    this.b.flash(top, STORM.hot, 1.4 + 3 * far, 0.3);
    this.b.pillar(pos, 0.3 + 0.9 * far, 16, STORM.paintHot, 0.5, 0.16 + 0.4 * far);
    this.b.wave(pos, SHAMAN.thunderhead.auraRadius, this.b.rim(STORM, team), 0.6, 0.8, true);
    this.b.wave(pos, 4, [1.2, 1.3, 1.5], 0.35, 0.6, true);
    this.b.sparks(top, UP, STORM, 26, 12, 0.16, 7);
    this.b.scraps(this.b.v3.set(pos.x, pos.y + 0.2, pos.z), UP, [0.36, 0.3, 0.24], 14, 7, 0.16);
    this.b.shock(0.5, pos);
    fx.decal('lightning', pos, UP, 2.8, 11);
    fx.flashLight(this.b.v3.set(pos.x, pos.y + 4, pos.z), STORM.light, 125, 0.5);
  }

  /** Takes everything of this out of the world, for a new sitting of play. */
  reset(): void {
    this.gales.clear();
  }

  /** A Galeleap's wake: wind streaming off him as he rides the gust, until he lands or it is long gone. */
  updateGales(sim: WorldView, dt: number): void {
    const { fx } = this.b;
    const me = this.b.host.me();
    for (const [id, age] of this.gales) {
      const unit = sim.unit(id);
      if (!unit || !unit.alive || age > 2.5) {
        this.gales.delete(id);
        continue;
      }
      this.gales.set(id, age + dt);
      if (unit.grounded || age > 1.4 || unit === me || Math.random() > dt * 40) continue;
      this.b.fog({ pos: this.b.v2.set(unit.pos.x + fx.rand(-0.3, 0.3), unit.pos.y + fx.rand(0.2, unit.height), unit.pos.z + fx.rand(-0.3, 0.3)), vel: this.b.v1.set(-unit.vel.x * 0.15, -unit.vel.y * 0.1, -unit.vel.z * 0.15), life: fx.rand(0.4, 0.7), size: [0.4, 1.2], color: [0.88, 0.94, 1], colorEnd: [0.96, 0.98, 1], alpha: 0.3, drag: 2 });
      if (Math.random() < 0.65) {
        fx.streaks.spawn({ pos: this.b.v2, vel: this.b.v1.set(-unit.vel.x * 0.4, -unit.vel.y * 0.2, -unit.vel.z * 0.4), life: 0.3, width: 0.055, stretch: 0.075, color: [1.15, 1.32, 1.55], colorEnd: STORM.cool, drag: 2 });
      }
    }
  }
}
