// What trails from bodies in motion and from lingering spells: dust behind a charge, mist, motes of dusk.

import type { WorldView } from '../../world';
import { FIRE } from '../fx';
import type { Brush } from './brush';
import { BLOOD, DAWN, DUSK, DUST, DUST_END, GRAVE, LEAF, STEEL, STORM, SUN, VENOM } from './palettes';

export class Trails {
  constructor(private readonly b: Brush) {}

  /** What trails from bodies in motion and from lingering spells. */
  drip(sim: WorldView): void {
    const { fx } = this.b;
    const me = this.b.host.me();
    for (const unit of sim.units) {
      if (!unit.alive) continue;
      const h = unit.hero;
      if (sim.isStealthed(unit)) {
        // Friends can see a hidden rogue by a few motes of dusk. Enemies see nothing at all.
        if (!sim.isEnemy(me, unit) && unit !== me) this.b.motes(unit, DUSK.mid, DUSK.cool, 1, 0.1);
        continue;
      }
      const feet = this.b.v2.set(unit.pos.x, unit.pos.y + 0.15, unit.pos.z);
      if (h?.dash) {
        const body = this.b.v3.set(unit.pos.x, unit.pos.y + fx.rand(0.3, unit.height), unit.pos.z);
        switch (h.dash.ability) {
          case 'bullRush':
          case 'breakthrough':
            this.b.fog({ pos: feet, vel: this.b.v1.set(fx.rand(-1, 1), fx.rand(0.5, 1.5), fx.rand(-1, 1)), life: fx.rand(0.5, 0.8), size: [0.5, 1.5], color: DUST, colorEnd: DUST_END, alpha: 0.45, drag: 2 });
            // The glints off him are drawn round his body, which for the player is round their own eye.
            if (unit !== me) fx.glow.spawn({ pos: body, vel: this.b.v1.set(-unit.vel.x * 0.2, 0.5, -unit.vel.z * 0.2), life: 0.3, size: [0.16, 0.02], color: STEEL.mid, colorEnd: STEEL.cool });
            break;
          case 'gildedWake':
            for (let i = 0; i < 3; i++) fx.glow.spawn({ pos: this.b.v3.set(unit.pos.x, unit.pos.y + fx.rand(0.2, unit.height), unit.pos.z), vel: this.b.v1.set(0, 0.6, 0), life: fx.rand(0.25, 0.45), size: [0.3, 0.03], color: SUN.hot, colorEnd: SUN.cool });
            break;
          case 'coldPassage':
            // He is mist for the length of it.
            for (let i = 0; i < 2; i++) this.b.fog({ pos: this.b.v3.set(unit.pos.x, unit.pos.y + fx.rand(0.2, unit.height), unit.pos.z), vel: this.b.v1.set(fx.rand(-0.4, 0.4), fx.rand(0.1, 0.7), fx.rand(-0.4, 0.4)), life: fx.rand(0.5, 0.9), size: [0.5, 1.4], color: [0.55, 0.7, 0.66], colorEnd: [0.8, 0.9, 0.88], alpha: 0.4, drag: 1.5 });
            fx.glow.spawn({ pos: body, vel: this.b.v1.set(0, 0.8, 0), life: 0.5, size: [0.16, 0.02], color: GRAVE.mid, colorEnd: GRAVE.cool });
            break;
          case 'runThrough':
            // A streak of dusk where she went through.
            for (let i = 0; i < 3; i++) fx.glow.spawn({ pos: this.b.v3.set(unit.pos.x, unit.pos.y + fx.rand(0.3, unit.height), unit.pos.z), vel: this.b.v1.set(-unit.vel.x * 0.1, fx.rand(-0.2, 0.4), -unit.vel.z * 0.1), life: fx.rand(0.25, 0.45), size: [0.26, 0.03], color: DUSK.hot, colorEnd: DUSK.cool });
            break;
          case 'loneWing':
          case 'wingedVow':
            for (let i = 0; i < 2; i++) fx.glow.spawn({ pos: this.b.v3.set(unit.pos.x, unit.pos.y + fx.rand(0.4, unit.height), unit.pos.z), vel: this.b.v1.set(fx.rand(-0.6, 0.6), fx.rand(-0.2, 0.6), fx.rand(-0.6, 0.6)), life: fx.rand(0.35, 0.6), size: [0.26, 0.03], color: DAWN.hot, colorEnd: DAWN.cool });
            fx.paint.spawn({ pos: body, vel: this.b.v1.set(fx.rand(-1, 1), fx.rand(-0.5, 0.5), fx.rand(-1, 1)), life: 0.8, size: [0.12, 0.05], color: [1.0, 0.98, 0.9], gravity: 2, drag: 2 });
            break;
          default:
            break;
        }
      } else if (h?.airLock) {
        if (h.heroId === 'shaman') this.b.fog({ pos: feet, vel: this.b.v1.set(fx.rand(-0.5, 0.5), -1, fx.rand(-0.5, 0.5)), life: 0.45, size: [0.35, 1.1], color: [0.85, 0.92, 1], colorEnd: [0.95, 0.98, 1], alpha: 0.3, drag: 2 });
        else if (h.heroId === 'warrior') this.b.fog({ pos: feet, vel: this.b.v1.set(0, -0.5, 0), life: 0.5, size: [0.4, 1.2], color: DUST, colorEnd: DUST_END, alpha: 0.35, drag: 2 });
        else if (h.heroId === 'druid') fx.paint.spawn({ pos: feet, vel: this.b.v1.set(fx.rand(-1, 1), fx.rand(0, 1), fx.rand(-1, 1)), life: 0.6, size: [0.1, 0.05], color: LEAF.paintMid, gravity: 5, drag: 2 });
      }
      if (h?.stance === 'mist' && unit !== me) {
        for (let i = 0; i < 2; i++) this.b.fog({ pos: this.b.v3.set(unit.pos.x, unit.pos.y + fx.rand(0.2, unit.height), unit.pos.z), vel: this.b.v1.set(fx.rand(-0.4, 0.4), fx.rand(0.1, 0.7), fx.rand(-0.4, 0.4)), life: fx.rand(0.5, 0.9), size: [0.5, 1.3], color: [0.4, 0.58, 0.46], colorEnd: [0.66, 0.78, 0.7], alpha: 0.42, drag: 1.5 });
        fx.glow.spawn({ pos: this.b.v3.set(unit.pos.x, unit.pos.y + fx.rand(0.2, unit.height), unit.pos.z), vel: this.b.v1.set(0, 0.8, 0), life: 0.5, size: [0.14, 0.02], color: GRAVE.mid, colorEnd: GRAVE.cool });
      }
      if (h?.stance === 'barrow') {
        // Where he sleeps: a low mound that breathes grave-light.
        const a = fx.rand(0, Math.PI * 2), r = fx.rand(0, 0.7);
        fx.glow.spawn({ pos: this.b.v3.set(unit.pos.x + Math.cos(a) * r, unit.pos.y + 0.1, unit.pos.z + Math.sin(a) * r), vel: this.b.v1.set(0, fx.rand(0.5, 1.3), 0), life: fx.rand(0.5, 0.8), size: [0.16, 0.02], color: GRAVE.hot, colorEnd: GRAVE.cool });
        if (Math.random() < 0.5) this.b.fog({ pos: this.b.v3.set(unit.pos.x + Math.cos(a) * r, unit.pos.y + 0.2, unit.pos.z + Math.sin(a) * r), vel: this.b.v1.set(0, fx.rand(0.2, 0.5), 0), life: fx.rand(0.6, 1), size: [0.5, 1.2], color: [0.45, 0.4, 0.33], colorEnd: [0.66, 0.62, 0.55], alpha: 0.3, drag: 1.5 });
      }
      if (h?.ultLocked && h.heroId === 'shaman') {
        // The storm he carries: cloud turning over his head, with light in it.
        const a = fx.rand(0, Math.PI * 2), r = fx.rand(0.2, 1.1);
        const top = unit.pos.y + unit.height + 0.75;
        this.b.fog({ pos: this.b.v3.set(unit.pos.x + Math.cos(a) * r, top + fx.rand(-0.1, 0.25), unit.pos.z + Math.sin(a) * r), vel: this.b.v1.set(-Math.sin(a) * 1.4, fx.rand(-0.1, 0.2), Math.cos(a) * 1.4), life: fx.rand(0.5, 0.8), size: [0.7, 1.3], color: [0.5, 0.56, 0.74], colorEnd: [0.74, 0.79, 0.92], alpha: 0.4, drag: 1 });
        if (Math.random() < 0.3) fx.glow.spawn({ pos: this.b.v3.set(unit.pos.x + Math.cos(a) * r, top, unit.pos.z + Math.sin(a) * r), vel: this.b.v1.set(0, -1, 0), life: 0.2, size: [0.3, 0.05], color: STORM.hot, colorEnd: STORM.mid });
      }
      for (const effect of unit.effects) {
        if (effect.kind === 'dot' && effect.ability === 'bleed') {
          // Bleeding: red drops that fall.
          if (Math.random() < 0.6) fx.paint.spawn({ pos: this.b.v3.set(unit.pos.x + fx.rand(-0.25, 0.25), unit.pos.y + fx.rand(0.6, unit.height * 0.8), unit.pos.z + fx.rand(-0.25, 0.25)), vel: this.b.v1.set(fx.rand(-0.4, 0.4), -0.4, fx.rand(-0.4, 0.4)), life: 0.5, size: [0.08, 0.04], color: BLOOD.paintMid, gravity: 10 });
        } else if (effect.kind === 'brittle') {
          // Brittle: pale chips keep flaking off them.
          for (let i = 0; i < 2; i++) fx.paint.spawn({ pos: this.b.v3.set(unit.pos.x + fx.rand(-0.35, 0.35), unit.pos.y + fx.rand(0.4, unit.height), unit.pos.z + fx.rand(-0.35, 0.35)), vel: this.b.v1.set(fx.rand(-0.5, 0.5), 0.2, fx.rand(-0.5, 0.5)), life: 0.6, size: [0.11, 0.04], color: [0.92, 0.95, 0.88], gravity: 6 });
          fx.glow.spawn({ pos: this.b.v3.set(unit.pos.x + fx.rand(-0.35, 0.35), unit.pos.y + fx.rand(0.4, unit.height), unit.pos.z + fx.rand(-0.35, 0.35)), vel: this.b.v1.set(0, -0.6, 0), life: 0.45, size: [0.2, 0.03], color: [1.3, 1.5, 1.3], colorEnd: GRAVE.cool });
        } else if (effect.kind === 'haste' && effect.ability === 'gildedWake' && Math.hypot(unit.vel.x, unit.vel.z) > 2 && unit.grounded) {
          // Gilded Wake: gold comes off quick heels.
          fx.glow.spawn({ pos: feet, vel: this.b.v1.set(-unit.vel.x * 0.12, fx.rand(0.6, 1.5), -unit.vel.z * 0.12), life: fx.rand(0.3, 0.5), size: [0.16, 0.02], color: SUN.hot, colorEnd: SUN.cool });
        } else if (effect.kind === 'haste' && effect.ability === 'bloodUp' && unit !== me) {
          // Blood Up: she burns red for as long as it lasts.
          for (let i = 0; i < 2; i++) fx.glow.spawn({ pos: this.b.v3.set(unit.pos.x + fx.rand(-0.35, 0.35), unit.pos.y + fx.rand(0.3, unit.height), unit.pos.z + fx.rand(-0.35, 0.35)), vel: this.b.v1.set(-unit.vel.x * 0.1, fx.rand(0.5, 1.3), -unit.vel.z * 0.1), life: 0.45, size: [0.22, 0.03], color: BLOOD.hot, colorEnd: BLOOD.cool });
        } else if (effect.kind === 'haste' && effect.ability === 'cloudstride') {
          // Cloudstride: he runs on a little cloud of his own.
          this.b.fog({ pos: feet, vel: this.b.v1.set(-unit.vel.x * 0.1 + fx.rand(-0.3, 0.3), fx.rand(-0.1, 0.4), -unit.vel.z * 0.1 + fx.rand(-0.3, 0.3)), life: fx.rand(0.35, 0.6), size: [0.4, 1], color: [0.88, 0.93, 1], colorEnd: [0.97, 0.99, 1], alpha: 0.32, drag: 2 });
        } else if (effect.kind === 'guard' && effect.ability === 'anoint' && unit !== me) {
          // Anointed: dawn-light climbs off them the whole time.
          fx.glow.spawn({ pos: this.b.v3.set(unit.pos.x + fx.rand(-0.4, 0.4), unit.pos.y + fx.rand(0.1, unit.height), unit.pos.z + fx.rand(-0.4, 0.4)), vel: this.b.v1.set(0, fx.rand(0.9, 1.8), 0), life: 0.55, size: [0.15, 0.02], color: DAWN.hot, colorEnd: DAWN.cool });
        } else if (effect.kind === 'guard' && effect.ability === 'denkeeper' && unit !== me && Math.random() < 0.4) {
          // Under the Denkeeper's guard: a leaf or two turning about them.
          fx.paint.spawn({ pos: this.b.v3.set(unit.pos.x + fx.rand(-0.5, 0.5), unit.pos.y + fx.rand(0.4, unit.height), unit.pos.z + fx.rand(-0.5, 0.5)), vel: this.b.v1.set(fx.rand(-0.8, 0.8), fx.rand(0.2, 0.8), fx.rand(-0.8, 0.8)), life: 0.7, size: [0.1, 0.05], color: LEAF.paintMid, gravity: 2, drag: 2 });
        } else if (effect.kind === 'hot' && effect.ability === 'keptFlame' && unit !== me) {
          // A Kept Flame: one small flame riding over their head.
          fx.glow.spawn({ pos: this.b.v3.set(unit.pos.x + fx.rand(-0.05, 0.05), unit.pos.y + unit.height + 0.3, unit.pos.z + fx.rand(-0.05, 0.05)), vel: this.b.v1.set(0, fx.rand(0.5, 0.9), 0), life: 0.3, size: [0.22, 0.03], color: DAWN.cool, colorEnd: DAWN.mid });
        } else if (effect.kind === 'dot' && effect.ability === 'lingeringCinder') {
          // Burning: flames climb off whoever stands in the fire.
          fx.glow.spawn({ pos: this.b.v3.set(unit.pos.x + fx.rand(-0.3, 0.3), unit.pos.y + fx.rand(0.1, unit.height * 0.7), unit.pos.z + fx.rand(-0.3, 0.3)), vel: this.b.v1.set(0, fx.rand(1.2, 2.4), 0), life: 0.45, size: [0.2, 0.03], color: FIRE.hot, colorEnd: FIRE.cool });
        } else if (effect.kind === 'dot' && Math.random() < 0.4) {
          fx.glow.spawn({ pos: this.b.v3.set(unit.pos.x + fx.rand(-0.3, 0.3), unit.pos.y + fx.rand(0.5, unit.height), unit.pos.z + fx.rand(-0.3, 0.3)), vel: this.b.v1.set(0, fx.rand(0.5, 1.2), 0), life: 0.6, size: [0.13, 0.03], color: VENOM.mid, colorEnd: VENOM.cool });
        } else if (effect.kind === 'steady' && unit !== me) {
          // Unbroken, Suncrowned: a slow climb of gold about them for as long as nothing can hold them. Rootfast: of green.
          const tint = effect.ability === 'rootfast' ? LEAF : SUN;
          fx.glow.spawn({ pos: this.b.v3.set(unit.pos.x + fx.rand(-0.4, 0.4), unit.pos.y + fx.rand(0.1, unit.height), unit.pos.z + fx.rand(-0.4, 0.4)), vel: this.b.v1.set(0, fx.rand(0.8, 1.6), 0), life: 0.55, size: [0.14, 0.02], color: tint.hot, colorEnd: tint.cool });
        } else if (effect.kind === 'guard' && effect.ability === 'ironhide' && unit !== me && Math.random() < 0.6) {
          // Ironhide: grey glints off the iron.
          fx.glow.spawn({ pos: this.b.v3.set(unit.pos.x + fx.rand(-0.45, 0.45), unit.pos.y + fx.rand(0.3, unit.height), unit.pos.z + fx.rand(-0.45, 0.45)), vel: this.b.v1.set(0, fx.rand(0.1, 0.5), 0), life: 0.3, size: [0.1, 0.02], color: [1.1, 1.15, 1.3], colorEnd: STEEL.cool });
        } else if (effect.kind === 'haste' && effect.ability === 'marchingRoar' && Math.hypot(unit.vel.x, unit.vel.z) > 2 && unit.grounded) {
          // Marching Roar: dust kicked up behind quick feet.
          this.b.fog({ pos: feet, vel: this.b.v1.set(-unit.vel.x * 0.15, fx.rand(0.3, 0.8), -unit.vel.z * 0.15), life: fx.rand(0.35, 0.55), size: [0.3, 0.9], color: DUST, colorEnd: DUST_END, alpha: 0.3, drag: 2 });
        } else if (effect.kind === 'immune' && Math.random() < 0.5) {
          fx.glow.spawn({ pos: this.b.v3.set(unit.pos.x + fx.rand(-0.4, 0.4), unit.pos.y + fx.rand(0.2, unit.height), unit.pos.z + fx.rand(-0.4, 0.4)), vel: this.b.v1.set(0, fx.rand(0.6, 1.4), 0), life: 0.5, size: [0.12, 0.02], color: SUN.hot, colorEnd: SUN.cool });
        }
      }
    }
  }
}
