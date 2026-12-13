// Totems and the risen dead: where each stands, and its circle on the ground.

import * as THREE from 'three';
import type { WorldView } from '../../world';
import type { SimEvent, SummonKind } from '../../../sim/types';
import { GroundSheet, UP, tv } from '../fx';
import { ZONE_STYLE, type ZoneStyle, zoneSurfaceMaterial } from '../vfxShaders';
import type { Brush } from './brush';
import { BONE, BONES, BY_TOTEM, DUST, DUST_END, GRAVE, STORM } from './palettes';
import { FADE } from './views';

const totemStyle = (kind: SummonKind): ZoneStyle => {
  if (kind === 'graniteTotem' || kind === 'shudderstoneTotem') return ZONE_STYLE.magma;
  if (kind === 'mireTotem') return ZONE_STYLE.venom;
  return ZONE_STYLE.storm;
};

interface SummonView {
  kind: SummonKind;
  team: number;
  pos: THREE.Vector3;
  aura: GroundSheet | null;
  age: number;
  ending: number;
}

export class Summons {
  private readonly summons = new Map<number, SummonView>();

  constructor(private readonly b: Brush) {}

  /** A totem or one of the risen dead is gone. */
  ended(ev: Extract<SimEvent, { type: 'summonEnd' }>): void {
    const view = this.summons.get(ev.unit);
    if (!view || view.ending >= 0) return;
    view.ending = 0;
    const at = this.b.v3.copy(view.pos).setY(view.pos.y + 0.8);
    if (BONES.has(view.kind)) {
      const big = view.kind === 'ossuaryGiant';
      this.b.scraps(at, null, BONE, big ? 22 : 9, big ? 7 : 4, big ? 0.22 : 0.12);
      this.b.sparks(at, UP, GRAVE, big ? 16 : 6, big ? 6 : 4, 0.14, 4);
      this.b.puff(at, [0.5, 0.55, 0.45], [0.7, 0.72, 0.62], big ? 8 : 3, big ? [1, 3] : [0.4, 1.3], 0.4, 1.2);
    } else {
      const palette = BY_TOTEM[view.kind]?.palette ?? STORM;
      this.b.puff(at, DUST, DUST_END, 4, [0.4, 1.3], 0.4, 1);
      this.b.sparks(at, UP, palette, 12, 6, 0.14, 4);
    }
  }

  summoned(ev: Extract<SimEvent, { type: 'summon' }>): void {
    const { fx } = this.b;
    const pos = tv(ev.pos);
    const totem = BY_TOTEM[ev.kind];
    let aura: GroundSheet | null = null;
    if (totem) {
      const enemy = !this.b.friendly(ev.team);
      const surface = zoneSurfaceMaterial(
        totem.palette.paintMid,
        totem.palette.paintHot,
        this.b.rim(totem.palette, ev.team),
        totemStyle(ev.kind),
        enemy,
        0.78,
      );
      aura = new GroundSheet(surface.material);
      aura.drape(pos, totem.reach, this.b.level, 0.06);
      fx.scene.add(aura.mesh);
      // It is driven into the ground.
      const great = ev.kind === 'deepwellTotem';
      this.b.wave(pos, great ? 4.5 : 2.2, totem.palette.paintHot, great ? 0.55 : 0.4, 0.9, true);
      if (great) {
        this.b.pillar(pos, 0.9, 9, totem.palette.paintHot, 0.8);
        this.b.shock(0.45, pos);
      }
      this.b.puff(pos, DUST, DUST_END, 5, [0.4, 1.3], 0.45, 1.2);
      this.b.sparks(this.b.v3.set(pos.x, pos.y + 0.3, pos.z), UP, totem.palette, great ? 22 : 14, great ? 8 : 6, 0.15, 6);
      fx.flashLight(this.b.v3.set(pos.x, pos.y + 1, pos.z), totem.palette.light, great ? 48 : 30, 0.3);
    } else {
      // The dead claw their way up.
      const big = ev.kind === 'ossuaryGiant';
      this.b.puff(pos, [0.35, 0.3, 0.25], [0.55, 0.5, 0.44], big ? 10 : 4, big ? [0.9, 2.8] : [0.4, 1.3], 0.5, 1.4);
      this.b.scraps(this.b.v3.set(pos.x, pos.y + 0.2, pos.z), UP, [0.36, 0.28, 0.2], big ? 18 : 6, big ? 7 : 4, big ? 0.2 : 0.12);
      this.b.sparks(this.b.v3.set(pos.x, pos.y + 0.4, pos.z), UP, GRAVE, big ? 20 : 8, big ? 7 : 4.5, 0.14, 5);
      this.b.wave(pos, big ? 3.5 : 1.3, GRAVE.paintMid, 0.5, 0.8, true);
      this.b.flash(this.b.v3.set(pos.x, pos.y + 0.5, pos.z), GRAVE.hot, big ? 3.5 : 1.4, 0.3);
      if (big) {
        fx.flashLight(this.b.v3, GRAVE.light, 60, 0.4);
        this.b.shock(0.45, pos);
      }
    }
    this.summons.set(ev.unit, { kind: ev.kind, team: ev.team, pos, aura, age: 0, ending: -1 });
  }

  private dropSummon(id: number): void {
    const view = this.summons.get(id);
    if (!view) return;
    if (view.aura) {
      this.b.fx.scene.remove(view.aura.mesh);
      view.aura.dispose();
    }
    this.summons.delete(id);
  }

  /** Takes everything of this out of the world, for a new sitting of play. */
  reset(): void {
    for (const id of [...this.summons.keys()]) this.dropSummon(id);
  }

  /** Totems' circles, and where the dead last stood. */
  update(sim: WorldView, dt: number, time: number): void {
    for (const [id, view] of this.summons) {
      view.age += dt;
      const unit = sim.unit(id);
      if (unit && view.ending < 0) view.pos.set(unit.pos.x, unit.pos.y, unit.pos.z);
      if (view.ending >= 0 || !unit) {
        view.ending = Math.max(0, view.ending) + dt;
        if (view.ending >= FADE) {
          this.dropSummon(id);
          continue;
        }
      }
      if (view.aura) {
        const grow = 1 - Math.pow(1 - Math.min(1, view.age / 0.3), 3);
        view.aura.picture(grow, view.age * 0.12);
        view.aura.material.opacity = 0.75 * (view.ending >= 0 ? 1 - view.ending / FADE : 1) * (0.8 + Math.sin(time * 3 + id) * 0.2);
      }
    }
  }
}
