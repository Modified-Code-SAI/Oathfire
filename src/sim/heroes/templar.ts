// The templar. Bulwark: bolts of light, a wall of light, blessed ground, an
// untouchable dash and a dome of safety. (Display names live in data.ts.)

import { TEMPLAR as T, ticks } from '../data';
import type { Sim } from '../sim';
import { BTN, type InputCmd, type Unit } from '../types';
import { levelDir, v3 } from '../vec';
import type { HeroLogic } from './index';
import {
  moveDir,
  pressedNow,
  queuePresses,
  shoot,
  startCooldown,
  takeQueued,
  ultFromDamage,
  ultFromHealing,
} from './kit';

const OWN_ULT = ['aegis'];
/** Seconds between the dome's checks of who is inside. Short, so stepping out ends the safety at once. */
const AEGIS_PULSE = 2 / 60;
const AEGIS_LINGER = 4 / 60;

const plantWall = (sim: Sim, u: Unit): void => {
  const L = T.lightwall;
  const fwd = levelDir(u.yaw);
  const eye = sim.eye(u);
  // Never plant it inside a wall: pull it back to just in front of whatever is there.
  const wall = sim.collision.raycast(eye, fwd, L.placeDistance + 0.5);
  const ahead = wall ? Math.max(0.8, wall.distance - 0.5) : L.placeDistance;
  const x = u.pos.x + fwd.x * ahead, z = u.pos.z + fwd.z * ahead;
  const down = sim.collision.raycast(v3(x, eye.y, z), v3(0, -1, 0), 12);
  const groundY = down ? eye.y - down.distance : u.pos.y;
  sim.addBarrier(u, 'lightwall', v3(x, groundY + L.halfHeight, z), u.yaw, L.halfWidth, L.halfHeight, L.hp, L.duration);
  startCooldown(u, 'alt');
};

const radiantStep = (sim: Sim, u: Unit, cmd: InputCmd): void => {
  const R = T.radiantStep;
  const dir = moveDir(u, cmd);
  sim.startDash(u, 'radiantStep', v3(dir.x * R.speed, 0, dir.z * R.speed), R.duration);
  sim.addEffect(u, 'immune', u, 'radiantStep', R.immuneDuration);
  sim.events.push({ type: 'cast', unit: u.id, ability: 'radiantStep', pos: v3(u.pos.x, u.pos.y, u.pos.z), dir, target: null });
  startCooldown(u, 'f');
};

export const templar: HeroLogic = {
  numbers: T,
  cooldowns: { alt: T.lightwall.cooldown, q: T.sunward.cooldown, f: T.radiantStep.cooldown },

  moveSpeedFactor() {
    return 1;
  },

  tick(sim: Sim, u: Unit, cmd: InputCmd) {
    const h = u.hero!;
    const held = cmd.buttons;
    const pressed = pressedNow(u, cmd);
    queuePresses(u, pressed, true);

    // Sunhammer.
    if (held & BTN.FIRE && h.fireTimer === 0 && !h.dash) {
      shoot(sim, u, 'sunhammer', sim.aim(u), T.sunhammer, T.sunhammer.damage);
      h.fireTimer = ticks(T.sunhammer.interval);
    }

    if (takeQueued(u, 'alt')) plantWall(sim, u);

    if (takeQueued(u, 'q')) {
      const S = T.sunward;
      sim.addZone(u, 'sunward', v3(u.pos.x, u.pos.y, u.pos.z), S.radius, S.duration, S.interval);
      startCooldown(u, 'q');
    }

    if (h.buffer.f > 0 && h.cooldown.f === 0 && !h.dash && !sim.isFrozen(u)) {
      h.buffer.f = 0;
      radiantStep(sim, u, cmd);
    }

    if (pressed & BTN.ULT && h.ult >= 100) {
      const A = T.aegis;
      sim.addZone(u, 'aegis', v3(u.pos.x, u.pos.y, u.pos.z), A.radius, A.duration, AEGIS_PULSE);
      h.ult = 0;
    }
  },

  onZonePulse(sim, zone) {
    const owner = sim.unit(zone.owner);
    if (!owner) return;
    if (zone.kind === 'sunward') {
      const S = T.sunward;
      for (const t of sim.units) {
        if (!t.alive || t.removed || !sim.inCircle(zone.pos, zone.radius, t)) continue;
        if (sim.isAllyHero(owner, t)) sim.heal(t, S.mend, owner, 'sunward');
        else if (sim.isEnemy(owner, t) && sim.canBeHit(t)) sim.damage(t, S.burn, owner, 'sunward', sim.center(t));
      }
    } else if (zone.kind === 'aegis') {
      for (const t of sim.units) {
        if (!t.alive || t.removed || t.team !== zone.team || !sim.inCircle(zone.pos, zone.radius, t)) continue;
        sim.addEffect(t, 'immune', owner, 'aegis', AEGIS_LINGER);
      }
    }
  },

  onProjectileHit(sim, p, at, normal, hitUnit) {
    const owner = sim.unit(p.owner);
    if (!owner) return;
    sim.events.push({ type: 'impact', kind: p.kind, pos: at, normal, hitUnit: hitUnit?.id ?? null, projectile: p.id });
    if (hitUnit) sim.damage(hitUnit, T.sunhammer.damage, owner, 'sunhammer', at);
  },

  onStrikeLand() {},

  onDamageDealt(sim, u, amount, ability, target) {
    ultFromDamage(sim, u, amount, ability, target, T, OWN_ULT);
  },

  onHealDone(sim, u, amount, ability, target) {
    ultFromHealing(sim, u, amount, ability, target, T, OWN_ULT);
  },
};
