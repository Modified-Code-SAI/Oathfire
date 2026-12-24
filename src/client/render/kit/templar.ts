// The templar's own effects.

import * as THREE from 'three';
import { TEMPLAR } from '../../../sim/data';
import type { WorldView } from '../../world';
import type { SimEvent, Unit } from '../../../sim/types';
import { GroundSheet, type Palette, type RGB, UP, holyFireMap, shockMap, tv } from '../fx';
import { shaftMaterial, tickLight } from '../lightShapes';
import { RibbonTrail } from '../ribbon';
import { createHammerHeadGeo } from '../vfxShaders';
import type { Brush } from './brush';
import { DUST, DUST_END, FOE_RIM, SUN } from './palettes';
import type { HeroFx } from './views';

/** A hammer of light on its way down. */
interface Hammer {
  group: THREE.Group;
  shaft: THREE.Mesh;
  ring: GroundSheet;
  sweep: GroundSheet | null;
  ribbon: RibbonTrail;
  /** Last ground spot where the sheets were draped, so moving targets re-drape cleanly. */
  drapedAt: THREE.Vector3;
  /** The light of the shaft, which grows as the hammer nears. */
  beam: THREE.MeshBasicMaterial;
  mats: THREE.Material[];
  /** The unit it follows down, or 0 when it falls on a spot. */
  target: number;
  to: THREE.Vector3;
  delay: number;
  age: number;
}

/** How far above its mark the templar's hammer of light begins its fall, in metres. */
const HAMMER_FALL = 8;

/** How wide the pillar of light it falls down is, in metres, before it lands. */
const HAMMER_SHAFT = 0.14;

/**
 * Holy fire: pale gold at its heart, gold in its body and amber at its tips. It is never the red of the
 * pyromancer's fire, and never white, so that it reads as flame in daylight and as the templar's own.
 */
const HOLY_HEART: RGB = [1.0, 0.78, 0.3];

const HOLY_BODY: RGB = [1.0, 0.52, 0.06];

const HOLY_TIP: RGB = [0.88, 0.28, 0.02];

const HOLY_GLOW: RGB = [1.3, 0.7, 0.12];

const HOLY_EMBER: RGB = [0.7, 0.22, 0.02];

export class TemplarFx implements HeroFx {
  /** The templar's hammers of light on their way down, by strike. */
  private readonly hammers = new Map<number, Hammer>();
  /** Sculpted beveled octagonal double-face warhammer head, glowing rune collars, haft, and faceted pommel. */
  private readonly hammerHeadGeo = createHammerHeadGeo();
  private readonly hammerBandGeo = new THREE.CylinderGeometry(0.47, 0.47, 0.18, 8).rotateZ(Math.PI / 2);
  private readonly hammerHaftGeo = new THREE.CylinderGeometry(0.085, 0.11, 1.85, 8).translate(0, 1.28, 0);
  private readonly hammerCapGeo = new THREE.OctahedronGeometry(0.22, 0).translate(0, 2.24, 0);

  constructor(private readonly b: Brush) {}

  /** What is drawn as one of the templar's abilities is cast. False when the ability is not theirs. */
  cast(ev: Extract<SimEvent, { type: 'cast' }>, sim: WorldView, unit: Unit, feet: THREE.Vector3, chest: THREE.Vector3): boolean {
    const { fx } = this.b;
    switch (ev.ability) {
      case 'radiantRebuff':
        this.rebuff(ev, unit, feet, chest);
        break;
      case 'daymantle': {
        // Light crosses to whoever it wraps. The shell itself is drawn as the shield lands.
        const to = this.b.reach(ev, sim, SUN, 0.07, 0.4);
        if (to) this.b.flash(to, SUN.hot, 1.2, 0.3);
        break;
      }
      case 'steadfastLight':
        // She plants herself in a column of light that nothing gets through.
        this.b.pillar(feet, 0.85, 4.5, SUN.paintHot, TEMPLAR.steadfastLight.duration);
        this.b.shell(unit, SUN.paintHot, TEMPLAR.steadfastLight.duration, 0.42);
        this.b.wave(feet, 2, SUN.paintHot, 0.35, 0.8, true);
        fx.flashLight(chest, SUN.light, 30, 0.3);
        if (unit === this.b.host.me()) {
          // From inside the column the pillar and the shell are not drawn: a ring of light stays on the ground
          // about her feet for as long as nothing can hurt her, beating softly, and fades as it ends.
          const life = TEMPLAR.steadfastLight.duration;
          // Wide enough to be seen at the foot of the view while she looks ahead.
          const sheet = new GroundSheet(fx.drawnMat(shockMap(), SUN.paintHot, 0.85, true));
          sheet.drape(feet, 2.8, this.b.level, 0.07);
          fx.addTransient([sheet.mesh], life, (t) => {
            sheet.material.opacity = 0.85 * Math.min(1, ((1 - t) * life) / 0.3) * (0.8 + 0.2 * Math.sin(t * life * 9));
          });
        }
        break;
      case 'gildedWake':
        // The rings that reach her friends are drawn as it goes off.
        this.b.flash(chest, SUN.hot, 1.6, 0.22);
        this.b.sparks(chest, null, SUN, 12, 6, 0.14, 0);
        break;
      case 'suncrowned':
        this.b.pillar(feet, 1, 9, SUN.paintHot, 0.8);
        this.b.wave(feet, 3, this.b.rim(SUN, unit.team), 0.5, 0.9, true);
        this.b.flash(chest, SUN.hot, 2.6, 0.3);
        this.b.shock(0.35, feet);
        this.crowned(unit, TEMPLAR.suncrowned.duration, SUN);
        fx.decal('consecrate', feet, UP, 2.4, 10);
        fx.flashLight(chest, SUN.light, 60, 0.45);
        break;
      case 'curtainOfDay': {
        // Light runs out along the ground where the great wall comes up. The wall itself is drawn with the wall.
        const foot = tv(ev.pos);
        foot.y -= TEMPLAR.curtainOfDay.halfHeight;
        this.b.wave(foot, TEMPLAR.curtainOfDay.halfWidth, SUN.paintHot, 0.5, 0.85, true);
        this.b.sparks(foot, UP, SUN, 26, 9, 0.16, 2);
        fx.flashLight(this.b.v3.set(foot.x, foot.y + 2, foot.z), SUN.light, 70, 0.45);
        break;
      }
      default:
        return false;
    }
    return true;
  }

  /** What is drawn as one of the templar's abilities goes off around a spot. False when the ability is not theirs. */
  burst(ev: Extract<SimEvent, { type: 'burst' }>, sim: WorldView, p: THREE.Vector3, unit: Unit | undefined): boolean {
    switch (ev.ability) {
      case 'gildedWake': {
        // Gold rolls out to the friends it quickens.
        this.b.wave(p, ev.radius, unit ? this.b.rim(SUN, unit.team) : SUN.paintHot, 0.55, 0.8, true);
        this.b.wave(p, ev.radius * 0.5, SUN.paintMid, 0.4, 0.5, true);
        break;
      }
      default:
        return false;
    }
    return true;
  }

  /** Holy fire to draw a shape with: its body, painted so that it keeps its gold in daylight, or its pale heart, as light. */
  holyMat(heart: boolean, opacity: number): THREE.MeshBasicMaterial {
    const mat = this.b.fx.drawnMat(holyFireMap(heart), [1, 1, 1], opacity, heart);
    mat.vertexColors = true;
    // The body is painted over what is behind it, on walls that curve round: far faces first, then near.
    mat.forceSinglePass = heart;
    return mat;
  }

  /** One lick of holy fire let go into the air: it climbs, pales from gold to amber and gutters out. `size` is how tall it stands. */
  private holyLick(at: THREE.Vector3, vel: THREE.Vector3, size: number, life: number, alpha = 0.9): void {
    this.b.fx.licks.spawn({ pos: at, vel, life, size: [size, size * 0.35], color: this.b.fx.rand(0, 1) < 0.3 ? HOLY_HEART : HOLY_BODY, colorEnd: HOLY_TIP, gravity: -2.5, drag: 1.4, alpha });
  }

  /** A sculpted golden warhammer of light falls out of the sky, trailing a radiant ribbon and terrain-draped landing rings. */
  hammerCalled(ev: Extract<SimEvent, { type: 'strikeCall' }>, sim: WorldView): void {
    this.dropHammer(ev.strike);
    const { fx } = this.b;
    const group = new THREE.Group();
    // Brushed metallic gold head + HDR radiant rune collars + bronze haft + faceted pommel.
    const headMat = new THREE.MeshStandardMaterial({ color: 0xffd268, emissive: 0x8a540c, emissiveIntensity: 0.75, metalness: 0.72, roughness: 0.28, flatShading: true });
    const runeMat = fx.flatMat([1.55, 1.18, 0.42], 1, false);
    const haftMat = new THREE.MeshStandardMaterial({ color: 0x9b641d, emissive: 0x3b2004, emissiveIntensity: 0.45, metalness: 0.55, roughness: 0.4 });
    const halo = fx.sprite(SUN.cool, 3.2);
    halo.position.y = 0.3;
    const bands = [-0.46, 0.46].map((x) => {
      const band = new THREE.Mesh(this.hammerBandGeo, runeMat);
      band.position.x = x;
      return band;
    });
    group.add(new THREE.Mesh(this.hammerHeadGeo, headMat), ...bands, new THREE.Mesh(this.hammerHaftGeo, haftMat), new THREE.Mesh(this.hammerCapGeo, headMat), halo);
    // The light it comes down: a thin pillar on the spot from the moment it is called, so the eye knows where to look.
    const { material: beam, height: beamHeight } = shaftMaterial(SUN.paintMid, 0.3);
    const shaft = new THREE.Mesh(this.b.pillarGeo, beam);
    shaft.scale.set(HAMMER_SHAFT, 60, HAMMER_SHAFT);
    beamHeight.value = 60;
    shaft.onBeforeRender = tickLight;
    const target = ev.target ?? sim.strikes.find((s) => s.id === ev.strike)?.target ?? 0;
    const unit = target ? sim.unit(target) : undefined;
    const caster = sim.unit(ev.unit);
    const enemy = caster ? !this.b.friendly(caster.team) : false;
    const ringMat = fx.drawnMat(shockMap(), enemy ? FOE_RIM : SUN.paintHot, enemy ? 0.88 : 0.52, true);
    const ring = new GroundSheet(ringMat);
    ring.mesh.renderOrder = 1;
    let sweep: GroundSheet | null = null;
    const mats: THREE.Material[] = [headMat, runeMat, haftMat, beam, halo.material];
    if (enemy) {
      const sweepMat = fx.drawnMat(shockMap(), FOE_RIM, 0.95, true);
      sweep = new GroundSheet(sweepMat);
      sweep.mesh.renderOrder = 2;
      fx.scene.add(sweep.mesh);
    }
    const ribbon = new RibbonTrail(0.24, 0.36, SUN.hot, SUN.cool, 0.9, 18);
    // On the player themselves it would come down through their own eye: they see the blow, not the hammer;
    // the ground ring stays visible at their feet so incoming enemy hammers stay readable in OTS.
    const me = this.b.host.me();
    group.visible = shaft.visible = ribbon.mesh.visible = unit !== me;
    fx.scene.add(group, shaft, ring.mesh, ribbon.mesh);
    const hammer: Hammer = {
      group,
      shaft,
      ring,
      sweep,
      ribbon,
      drapedAt: new THREE.Vector3(Infinity, Infinity, Infinity),
      beam,
      mats,
      target: unit ? target : 0,
      to: tv(ev.pos),
      delay: Math.max(0.05, ev.delay),
      age: 0,
    };
    this.hammers.set(ev.strike, hammer);
    this.hammerPlaced(hammer, sim, 0);
    // Broadside to whoever is watching, a little askew.
    group.rotation.set(0, me ? Math.atan2(me.pos.x - hammer.to.x, me.pos.z - hammer.to.z) : 0, fx.rand(-0.2, 0.2));
  }

  /** Puts a falling hammer where it has got to. It follows whoever it was sent at, and ends on the crown of their head. */
  private hammerPlaced(hammer: Hammer, sim: WorldView, dt: number): void {
    const unit = hammer.target ? sim.unit(hammer.target) : undefined;
    let ground = hammer.to.y;
    if (unit && unit.alive) {
      hammer.to.set(unit.pos.x, unit.pos.y + unit.height, unit.pos.z);
      ground = unit.pos.y;
    } else if (hammer.target) {
      ground = hammer.shaft.position.y;
    }
    const t = Math.min(1, hammer.age / hammer.delay);
    // It starts slowly and comes down hard. The head is half its own height above the mark when it lands.
    hammer.group.position.set(hammer.to.x, hammer.to.y + 0.42 + HAMMER_FALL * (1 - t * t), hammer.to.z);
    hammer.shaft.position.set(hammer.to.x, ground, hammer.to.z);
    if (hammer.drapedAt.distanceToSquared(hammer.shaft.position) > 0.45) {
      hammer.drapedAt.copy(hammer.shaft.position);
      hammer.ring.drape(hammer.shaft.position, 1.2, this.b.level, 0.06);
      hammer.sweep?.like(hammer.ring);
    }
    if (hammer.sweep) hammer.sweep.picture(Math.max(0.1, 1 - t));
    hammer.beam.opacity = 0.3 + 0.35 * t;
    if (dt > 0 && hammer.group.visible) hammer.ribbon.step(hammer.group.position, dt);
  }

  private dropHammer(strike: number): void {
    const hammer = this.hammers.get(strike);
    if (!hammer) return;
    this.b.fx.scene.remove(hammer.group, hammer.shaft, hammer.ring.mesh, hammer.ribbon.mesh);
    hammer.ring.dispose();
    if (hammer.sweep) {
      this.b.fx.scene.remove(hammer.sweep.mesh);
      hammer.sweep.dispose();
    }
    hammer.ribbon.dispose();
    for (const mat of hammer.mats) mat.dispose();
    this.hammers.delete(strike);
  }

  /** The hammer lands: on someone, with a blaze of gold, or on the bare ground, with less. */
  hammerLanded(ev: Extract<SimEvent, { type: 'strikeLand' }>, sim: WorldView): void {
    const { fx } = this.b;
    const hammer = this.hammers.get(ev.strike);
    const hit = ev.hits > 0;
    const unit = hammer?.target ? sim.unit(hammer.target) : undefined;
    const at = tv(ev.pos);
    const height = hit && unit ? unit.height : 0;
    const mid = at.clone().setY(at.y + (hit ? height * 0.6 : 0.25));
    if (hammer) {
      // It is seen where it struck for a moment, and goes out with the light it came down.
      this.hammers.delete(ev.strike);
      const { group, shaft, ring, sweep, ribbon, mats } = hammer;
      group.position.set(at.x, at.y + height + 0.42, at.z);
      shaft.position.copy(at);
      ring.drape(at, 1.2, this.b.level, 0.06);
      const objs: THREE.Object3D[] = [group, shaft, ring.mesh, ribbon.mesh];
      if (sweep) {
        sweep.mesh.visible = false;
        objs.push(sweep.mesh);
      }
      const ringFull = ring.material.opacity;
      const full = mats.map((mat) => mat.opacity);
      for (const mat of mats) mat.transparent = true;
      fx.addTransient(objs, 0.3, (t, dt) => {
        const k = (1 - t) * (1 - t);
        mats.forEach((mat, i) => (mat.opacity = full[i]! * k));
        ring.material.opacity = ringFull * k;
        ribbon.step(null, dt, k);
        group.scale.setScalar(1 + t * 0.22);
        shaft.scale.x = shaft.scale.z = HAMMER_SHAFT * (1 + t * 4.2);
      });
    }
    this.b.flash(mid, SUN.hot, hit ? 2.5 : 1.5, 0.22);
    this.b.wave(at, hit ? 2.2 : 1.4, SUN.paintHot, 0.4, 0.9, true);
    this.b.sparks(mid, UP, SUN, hit ? 22 : 12, 9, 0.16, 7);
    this.b.shock(hit ? 0.45 : 0.25, at);
    if (!hit) this.b.puff(at, DUST, DUST_END, 3, [0.3, 0.9], 0.4, 1);
    fx.decal('consecrate', at, UP, hit ? 1.65 : 1.15, 3.5);
    fx.flashLight(mid, SUN.light, hit ? 40 : 22, 0.24);
  }

  /** Radiant Rebuff: holy fire bursts out in front of the templar, in the arc it reaches, and throws back whoever it meets. */
  private rebuff(ev: Extract<SimEvent, { type: 'cast' }>, unit: Unit, feet: THREE.Vector3, chest: THREE.Vector3): void {
    const { fx } = this.b;
    const R = TEMPLAR.radiantRebuff;
    const mine = unit === this.b.host.me();
    const flat = Math.hypot(ev.dir.x, ev.dir.z) || 1;
    const ax = ev.dir.x / flat, az = ev.dir.z / flat;
    const spread = (R.arcDegrees * Math.PI) / 360;
    // The ground it crosses glows under it: a crescent that runs out ahead of her and fades.
    const ground = fx.flatMat(HOLY_GLOW, 0.6, true);
    const crescent = new THREE.Mesh(this.b.crescentGeo, ground);
    crescent.rotation.x = -Math.PI / 2;
    const lying = new THREE.Group();
    lying.add(crescent);
    lying.position.set(unit.pos.x, unit.pos.y + 0.12, unit.pos.z);
    lying.rotation.y = unit.yaw;
    const from = Math.atan2(ax, az) - spread;
    // Three walls of flame run out one behind the other, the first the tallest. Each is strongest at its foot and
    // in its middle, and thins to nothing at its top and at both ends, where the licks of the fire show singly.
    const COLS = 24, ROWS = 5;
    const arc = new THREE.CylinderGeometry(1, 1, 1, COLS, ROWS, true, from, spread * 2).translate(0, 0.5, 0);
    arc.userData.own = true;
    const shade = new Float32Array((COLS + 1) * (ROWS + 1) * 4).fill(1);
    const laid = arc.getAttribute('uv');
    for (let row = 0; row <= ROWS; row++) {
      for (let col = 0; col <= COLS; col++) {
        const i = row * (COLS + 1) + col;
        shade[i * 4 + 3] = Math.pow(row / ROWS, 1.2) * Math.pow(Math.sin((Math.PI * col) / COLS), 0.5);
        // The picture of fire, four times along the arc and once up it.
        laid.setXY(i, (col / COLS) * 4, (1 - row / ROWS) * 0.8);
      }
    }
    arc.setAttribute('color', new THREE.BufferAttribute(shade, 4));
    const strength = mine ? 0.75 : 1;
    const rows = [
      { lag: 0, tall: 1.35, flame: this.holyMat(false, 0), full: 0.95 },
      { lag: 0.2, tall: 0.95, flame: this.holyMat(false, 0), full: 0.8 },
      { lag: 0.42, tall: 0.6, flame: this.holyMat(false, 0), full: 0.65 },
      // The pale heart of the first wall.
      { lag: 0.04, tall: 0.95, flame: this.holyMat(true, 0), full: 0.5 },
    ].map((row, k) => {
      row.flame.side = THREE.DoubleSide;
      const wall = new THREE.Mesh(arc, row.flame);
      wall.position.set(unit.pos.x, unit.pos.y, unit.pos.z);
      wall.rotation.y = k * 0.11;
      wall.renderOrder = k === 3 ? 2 : 1;
      return { ...row, wall };
    });
    const LIFE = 0.5;
    fx.addTransient([lying, ...rows.map((row) => row.wall)], LIFE, (t) => {
      const fade = (1 - t) * (1 - t);
      const reach = (lag: number): number => R.reach * (0.2 + 0.8 * (1 - Math.pow(1 - Math.max(0, t - lag * 0.5) / (1 - lag * 0.5), 3))) * (1 - lag * 0.45);
      const out = reach(0);
      lying.scale.set(out, 1, out);
      ground.opacity = 0.6 * fade;
      for (const row of rows) {
        const far = reach(row.lag);
        // The fire stands tallest in the middle of its run, and gutters as it reaches the end of it.
        row.wall.scale.set(far, unit.height * row.tall * (0.55 + 0.75 * Math.sin(Math.PI * Math.min(1, t * 1.25))), far);
        // It is not there in the first instant, when it would stand against the eye of whoever cast it.
        row.flame.opacity = row.full * strength * Math.pow(1 - t, 1.3) * Math.min(1, t * 8);
      }
    });
    // Licks of the fire thrown forward through the arc, climbing as they go, and blazing golden streak embers.
    for (let i = 0; i < 34; i++) {
      const turn = fx.rand(-spread, spread), speed = R.reach / fx.rand(0.3, 0.6);
      const dx = ax * Math.cos(turn) - az * Math.sin(turn), dz = az * Math.cos(turn) + ax * Math.sin(turn);
      const start = fx.rand(1.6, 3.4);
      const at = this.b.v2.set(chest.x + dx * start, feet.y + fx.rand(0.1, 1.3), chest.z + dz * start);
      this.holyLick(at, this.b.v1.set(dx * speed, fx.rand(0.5, 2.5), dz * speed), fx.rand(0.8, 1.5), fx.rand(0.3, 0.55), mine ? 0.75 : 0.9);
      if (i % 2 === 0) {
        fx.streaks.spawn({ pos: at, vel: this.b.v1.set(dx * speed * 1.35, fx.rand(0.8, 3.8), dz * speed * 1.35), life: fx.rand(0.35, 0.75), width: 0.065, stretch: 0.08, color: SUN.hot, colorEnd: HOLY_EMBER, gravity: -0.6, drag: 1.6 });
      }
    }
    if (!mine) this.b.flash(chest, HOLY_GLOW, 1.8, 0.22);
    const blastPos = this.b.v3.set(chest.x + ax * 2, chest.y, chest.z + az * 2);
    fx.flashLight(blastPos, SUN.light, 44, 0.3);
    this.b.shock(0.28, blastPos);
  }

  domeCameDown(ev: Extract<SimEvent, { type: 'zone' }>, sim: WorldView): void {
    // Everyone the dome keeps is lit as it comes down over them.
    for (const unit of sim.units) {
      if (unit.alive && !unit.removed && unit.hero && unit.team === ev.team && Math.hypot(unit.pos.x - ev.pos.x, unit.pos.z - ev.pos.z) < ev.radius) this.b.shell(unit, SUN.paintMid, 0.7, 0.5);
    }
  }

  /** A ring worn over a head for a while: the crown of the Suncrowned, shedding orbiting golden motes. */
  private crowned(unit: Unit, duration: number, palette: Palette): void {
    // The player cannot see the top of their own head.
    if (unit === this.b.host.me()) return;
    const { fx } = this.b;
    const shape = new THREE.TorusGeometry(0.32, 0.038, 8, 24).rotateX(Math.PI / 2);
    shape.userData.own = true;
    const mat = fx.flatMat(palette.paintHot, 0.95, true);
    const band = new THREE.Mesh(shape, mat);
    const glow = fx.sprite(palette.mid, 1.0);
    let fallen = false;
    fx.addTransient([band, glow], duration, (t, dt) => {
      fallen = fallen || !unit.alive;
      band.visible = glow.visible = !fallen;
      const y = unit.pos.y + unit.height + 0.3 + Math.sin(t * duration * 2.4) * 0.03;
      band.position.set(unit.pos.x, y, unit.pos.z);
      band.rotation.y = t * duration * 1.8;
      glow.position.copy(band.position);
      const show = Math.min(1, t * duration * 5, (1 - t) * duration * 4);
      mat.opacity = 0.95 * show;
      glow.material.opacity = 0.75 * show;
      if (!fallen && Math.random() < dt * 14) {
        const a = t * duration * 4.5 + fx.rand(0, Math.PI * 2);
        fx.streaks.spawn({
          pos: this.b.v2.set(unit.pos.x + Math.cos(a) * 0.36, y, unit.pos.z + Math.sin(a) * 0.36),
          vel: this.b.v1.set(-Math.sin(a) * 1.4, fx.rand(0.8, 2.0), Math.cos(a) * 1.4),
          life: 0.32,
          width: 0.04,
          stretch: 0.065,
          color: palette.hot,
          colorEnd: palette.cool,
        });
      }
    });
  }

  /** Takes everything of this out of the world, for a new sitting of play. */
  reset(): void {
    for (const id of [...this.hammers.keys()]) this.dropHammer(id);
  }

  /** The templar's hammers of light, falling. */
  updateHammers(sim: WorldView, dt: number): void {
    for (const [id, hammer] of this.hammers) {
      hammer.age += dt;
      this.hammerPlaced(hammer, sim, dt);
      // One that never lands, because whoever called it has left the match, is cleared soon after it was due.
      if (hammer.age > hammer.delay + 0.5) this.dropHammer(id);
    }
  }
}
