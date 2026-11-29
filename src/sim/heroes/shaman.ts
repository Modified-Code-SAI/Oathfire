// The shaman. Mender: forking lightning, a healing totem, a hardening totem, a
// wind-borne leap and a great storm totem. (Display names live in data.ts.)

import { SHAMAN as S, ticks } from '../data';
import type { Sim } from '../sim';
import { BTN, type InputCmd, type SummonKind, type Unit } from '../types';
import { type V3, dist, v3 } from '../vec';
import type { HeroLogic } from './index';
import {
  groundAim,
  moveDir,
  pressedNow,
  queuePresses,
  shoot,
  startCooldown,
  takeQueued,
  ultFromDamage,
  ultFromHealing,
} from './kit';

const OWN_ULT = ['thunderhead'];

interface TotemNumbers {
  range: number;
  duration: number;
  hp: number;
  radius: number;
  height: number;
}

const plantTotem = (sim: Sim, u: Unit, kind: SummonKind, ability: string, T: TotemNumbers): Unit => {
  const pos = groundAim(sim, u, T.range);
  const totem = sim.addSummon(u, kind, pos, u.yaw, { hp: T.hp, radius: T.radius, height: T.height, duration: T.duration });
  totem.grounded = true;
  sim.events.push({ type: 'cast', unit: u.id, ability, pos, dir: sim.aim(u), target: totem.id });
  return totem;
};

/** The point a totem's power comes from: its head. */
const crown = (totem: Unit): V3 => v3(totem.pos.x, totem.pos.y + totem.height * 0.85, totem.pos.z);

/** True if a unit is close enough to a totem, and in its sight, to be touched by it. */
const inAura = (sim: Sim, totem: Unit, t: Unit, radius: number): boolean => {
  const from = crown(totem);
  return sim.distanceToUnit(from, t) <= radius && sim.canSee(from, t);
};

const galeleap = (sim: Sim, u: Unit, cmd: InputCmd): void => {
  const G = S.galeleap;
  const dir = moveDir(u, cmd);
  // Steering stays live in the air, so the landing can be picked on the way down.
  sim.launch(u, v3(dir.x * G.forward, G.up, dir.z * G.forward), false);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'galeleap', pos: v3(u.pos.x, u.pos.y, u.pos.z), dir, target: null });
  startCooldown(u, 'f');
};

export const shaman: HeroLogic = {
  numbers: S,
  cooldowns: { alt: S.wellspringTotem.cooldown, q: S.graniteTotem.cooldown, f: S.galeleap.cooldown },

  moveSpeedFactor() {
    return 1;
  },

  tick(sim: Sim, u: Unit, cmd: InputCmd) {
    const h = u.hero!;
    const held = cmd.buttons;
    const pressed = pressedNow(u, cmd);
    queuePresses(u, pressed, true);

    // Skyfork.
    if (held & BTN.FIRE && h.fireTimer === 0) {
      shoot(sim, u, 'skyfork', sim.aim(u), S.skyfork, S.skyfork.damage);
      h.fireTimer = ticks(S.skyfork.interval);
    }

    if (takeQueued(u, 'alt')) {
      plantTotem(sim, u, 'wellspringTotem', 'wellspringTotem', S.wellspringTotem);
      startCooldown(u, 'alt');
    }

    if (takeQueued(u, 'q')) {
      plantTotem(sim, u, 'graniteTotem', 'graniteTotem', S.graniteTotem);
      startCooldown(u, 'q');
    }

    if (h.buffer.f > 0 && h.cooldown.f === 0 && !sim.isFrozen(u)) {
      h.buffer.f = 0;
      galeleap(sim, u, cmd);
    }

    if (pressed & BTN.ULT && h.ult >= 100) {
      const totem = plantTotem(sim, u, 'thunderheadTotem', 'thunderhead', S.thunderhead);
      totem.summon!.nextActTick = sim.tick + ticks(S.thunderhead.interval / 2);
      h.ult = 0;
    }
  },

  tickSummon(sim, totem) {
    const s = totem.summon!;
    const owner = sim.unit(s.owner);
    if (!owner || sim.tick < s.nextActTick) return;

    if (s.kind === 'wellspringTotem') {
      const W = S.wellspringTotem;
      s.nextActTick = sim.tick + ticks(W.interval);
      for (const t of sim.units) {
        if (t.alive && sim.isAllyHero(owner, t) && inAura(sim, totem, t, W.auraRadius)) {
          sim.heal(t, W.heal, owner, 'wellspringTotem');
        }
      }
    } else if (s.kind === 'graniteTotem') {
      const G = S.graniteTotem;
      s.nextActTick = sim.tick + ticks(G.interval);
      for (const t of sim.units) {
        if (t.alive && sim.isAllyHero(owner, t) && inAura(sim, totem, t, G.auraRadius)) {
          sim.addEffect(t, 'guard', owner, 'graniteTotem', G.linger, G.damageTaken);
        }
      }
    } else if (s.kind === 'thunderheadTotem') {
      const T = S.thunderhead;
      s.nextActTick = sim.tick + ticks(T.interval);
      const from = crown(totem);
      let hits = 0;
      for (const t of sim.units) {
        if (!t.alive || t.removed) continue;
        if (sim.isAllyHero(owner, t)) {
          if (inAura(sim, totem, t, T.auraRadius)) sim.addEffect(t, 'haste', owner, 'thunderhead', T.allySpeedLinger, T.allySpeed);
          continue;
        }
        if (!sim.isEnemy(owner, t) || !sim.canBeTargeted(t) || !inAura(sim, totem, t, T.auraRadius)) continue;
        const at = sim.center(t);
        const guard = sim.barrierBetween(from, at, owner.team);
        if (guard) sim.damageBarrier(guard, T.damage, owner, 'thunderhead', at);
        else sim.damage(t, T.damage, owner, 'thunderhead', at);
        sim.events.push({ type: 'arc', unit: totem.id, ability: 'thunderhead', from, to: at });
        hits++;
      }
      sim.events.push({ type: 'burst', unit: totem.id, ability: 'thunderhead', pos: v3(totem.pos.x, totem.pos.y, totem.pos.z), radius: T.auraRadius, hits });
    }
  },

  onProjectileHit(sim, p, at, normal, hitUnit) {
    const owner = sim.unit(p.owner);
    if (!owner) return;
    const F = S.skyfork;
    sim.events.push({ type: 'impact', kind: p.kind, pos: at, normal, hitUnit: hitUnit?.id ?? null, projectile: p.id });
    if (!hitUnit) return;
    sim.damage(hitUnit, F.damage, owner, 'skyfork', at);

    // Fork to the nearest few enemies around the one that was hit.
    const from = sim.center(hitUnit);
    const near: { unit: Unit; d: number }[] = [];
    for (const t of sim.units) {
      if (t === hitUnit || !sim.isEnemy(owner, t) || !sim.canBeTargeted(t)) continue;
      const d = dist(from, sim.center(t));
      if (d > F.forkRange || !sim.clearShot(from, t, owner.team)) continue;
      near.push({ unit: t, d });
    }
    near.sort((a, b) => a.d - b.d || a.unit.id - b.unit.id);
    for (const { unit } of near.slice(0, F.forks)) {
      const to = sim.center(unit);
      sim.damage(unit, F.damage * F.forkShare, owner, 'skyforkArc', to);
      sim.events.push({ type: 'arc', unit: owner.id, ability: 'skyfork', from, to });
    }
  },

  onStrikeLand() {},

  onDamageDealt(sim, u, amount, ability, target) {
    ultFromDamage(sim, u, amount, ability, target, S, OWN_ULT);
  },

  onHealDone(sim, u, amount, ability, target) {
    ultFromHealing(sim, u, amount, ability, target, S, OWN_ULT);
  },
};
