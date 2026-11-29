// The game rules. A fixed 60-per-second step with no graphics, sound or clock
// access, so the same code runs in the browser, in tests and on the match server.

import { BODY, CONTROL, DT, DUMMY, MOVE, TICK_RATE, ticks } from './data';
import { type HeroLogic, HEROES } from './heroes';
import type { MapDef } from './map';
import type { MapCollision } from './physics';
import {
  BTN,
  type HeroState,
  type InputCmd,
  NO_INPUT,
  type Projectile,
  type SimEvent,
  type Strike,
  type Unit,
} from './types';
import {
  type V3,
  addScaled,
  aimDir,
  clamp,
  clone,
  lerp,
  normalize,
  pointSegmentDistance,
  rayCapsule,
  sub,
  v3,
} from './vec';

export interface SimOptions {
  /** Practice range rules: the ultimate fills several times faster. */
  practice: boolean;
}

const PRACTICE_ULT_MULTIPLIER = 4;
const TEAM_TARGETS = 2;

export class Sim {
  tick = 0;
  readonly units: Unit[] = [];
  readonly projectiles: Projectile[] = [];
  readonly strikes: Strike[] = [];
  /** Filled during a step. The caller reads it, then clears it. */
  events: SimEvent[] = [];
  private nextId = 1;
  private readonly unitsById = new Map<number, Unit>();

  constructor(
    readonly collision: MapCollision,
    readonly map: MapDef,
    readonly options: SimOptions = { practice: false },
  ) {
    for (const spawn of map.dummies) {
      const tough = spawn.tough === true;
      const maxHp = tough ? DUMMY.toughHp : DUMMY.standardHp;
      this.addUnit({
        id: this.nextId++,
        kind: 'dummy',
        team: TEAM_TARGETS,
        pos: clone(spawn.pos),
        prevPos: clone(spawn.pos),
        vel: v3(),
        yaw: spawn.yaw,
        pitch: 0,
        radius: tough ? DUMMY.radius * 1.25 : DUMMY.radius,
        height: tough ? DUMMY.height * 1.2 : DUMMY.height,
        hp: maxHp,
        maxHp,
        alive: true,
        grounded: true,
        respawnTick: -1,
        frozenUntil: 0,
        lastControlTick: -100000,
        controlChain: 0,
        dummy: { spawn, tough, railT: 0, railDir: 1, lastHurtTick: -100000 },
      });
    }
  }

  // ---------------------------------------------------------------- set-up

  addHero(heroId: string, team: number, spawnIndex = 0): Unit {
    const logic = this.logicFor(heroId);
    const spawn = this.map.spawns[spawnIndex % this.map.spawns.length]!;
    const cooldownMax = {
      alt: ticks(logic.cooldowns.alt),
      q: ticks(logic.cooldowns.q),
      f: ticks(logic.cooldowns.f),
    };
    const hero: HeroState = {
      heroId,
      lastButtons: 0,
      jumpBuffer: 0,
      coyote: 0,
      cooldown: { alt: 0, q: 0, f: 0 },
      cooldownMax,
      buffer: { alt: 0, q: 0, f: 0 },
      fireTimer: 0,
      charging: false,
      charge: 0,
      ult: 0,
      targeting: false,
      targetPos: null,
      mover: this.collision.createMover(BODY.radius, BODY.height),
      spawn,
    };
    return this.addUnit({
      id: this.nextId++,
      kind: 'hero',
      team,
      pos: clone(spawn.pos),
      prevPos: clone(spawn.pos),
      vel: v3(),
      yaw: spawn.yaw,
      pitch: 0,
      radius: BODY.radius,
      height: BODY.height,
      hp: logic.numbers.maxHp,
      maxHp: logic.numbers.maxHp,
      alive: true,
      grounded: false,
      respawnTick: -1,
      frozenUntil: 0,
      lastControlTick: -100000,
      controlChain: 0,
      hero,
    });
  }

  private addUnit(unit: Unit): Unit {
    this.units.push(unit);
    this.unitsById.set(unit.id, unit);
    return unit;
  }

  unit(id: number): Unit | undefined {
    return this.unitsById.get(id);
  }

  logicFor(heroId: string): HeroLogic {
    const logic = HEROES[heroId];
    if (!logic) throw new Error(`Unknown hero: ${heroId}`);
    return logic;
  }

  // ------------------------------------------------------------------ step

  /** Advances the game by one tick. `inputs` maps a hero's unit id to its input. */
  step(inputs: ReadonlyMap<number, InputCmd>): void {
    this.tick++;
    for (const u of this.units) {
      u.prevPos.x = u.pos.x;
      u.prevPos.y = u.pos.y;
      u.prevPos.z = u.pos.z;
    }
    for (const u of this.units) {
      if (!u.alive) {
        if (u.respawnTick >= 0 && this.tick >= u.respawnTick) this.respawn(u);
        continue;
      }
      if (u.hero) this.stepHero(u, inputs.get(u.id) ?? NO_INPUT);
      else if (u.dummy) this.stepDummy(u);
    }
    this.stepProjectiles();
    this.stepStrikes();
  }

  private stepHero(u: Unit, cmd: InputCmd): void {
    const h = u.hero!;
    const logic = this.logicFor(h.heroId);
    u.yaw = cmd.yaw;
    u.pitch = clamp(cmd.pitch, -1.55, 1.55);

    // Abilities first, so a teleport or a slow applies to this tick's movement.
    logic.tick(this, u, cmd);
    this.gainUltPassive(u, logic);

    const frozen = this.isFrozen(u);
    let wishX = frozen ? 0 : clamp(cmd.moveX, -1, 1);
    let wishZ = frozen ? 0 : clamp(cmd.moveZ, -1, 1);
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 1) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }
    const speed = logic.numbers.moveSpeed * logic.moveSpeedFactor(u);
    const sinYaw = Math.sin(u.yaw), cosYaw = Math.cos(u.yaw);
    const targetX = (wishX * cosYaw - wishZ * sinYaw) * speed;
    const targetZ = (-wishX * sinYaw - wishZ * cosYaw) * speed;

    const hasInput = wishLen > 0.001;
    const accel = u.grounded ? (hasInput ? MOVE.groundAccel : MOVE.groundDecel) : hasInput ? MOVE.airAccel : 0;
    let dvx = targetX - u.vel.x, dvz = targetZ - u.vel.z;
    const dv = Math.hypot(dvx, dvz);
    const maxDv = accel * DT;
    if (dv > maxDv && dv > 0) {
      dvx *= maxDv / dv;
      dvz *= maxDv / dv;
    }
    u.vel.x += dvx;
    u.vel.z += dvz;

    // Jumping, with a little forgiveness on both sides of the landing.
    const jumpPressed = (cmd.buttons & BTN.JUMP) !== 0 && (h.lastButtons & BTN.JUMP) === 0;
    if (jumpPressed) h.jumpBuffer = ticks(MOVE.jumpBufferTime);
    else if (h.jumpBuffer > 0) h.jumpBuffer--;
    if (u.grounded) h.coyote = ticks(MOVE.coyoteTime);
    else if (h.coyote > 0) h.coyote--;
    let jumped = false;
    if (h.jumpBuffer > 0 && h.coyote > 0 && !frozen) {
      u.vel.y = MOVE.jumpSpeed;
      h.jumpBuffer = 0;
      h.coyote = 0;
      jumped = true;
      this.events.push({ type: 'jump', unit: u.id });
    }
    h.lastButtons = cmd.buttons;

    u.vel.y = Math.max(u.vel.y - MOVE.gravity * DT, -MOVE.terminalFallSpeed);

    const wasGrounded = u.grounded;
    const fallSpeed = -u.vel.y;
    const delta = v3(u.vel.x * DT, u.vel.y * DT, u.vel.z * DT);
    const result = this.collision.move(h.mover, u.pos, delta, wasGrounded && !jumped && u.vel.y <= 0);
    const moved = sub(result.pos, u.pos);
    u.pos = result.pos;
    u.grounded = result.grounded && u.vel.y <= 0;

    // Walls take away the speed that pushed into them.
    if (Math.abs(moved.x - delta.x) > 1e-5) u.vel.x = moved.x / DT;
    if (Math.abs(moved.z - delta.z) > 1e-5) u.vel.z = moved.z / DT;
    if (u.grounded) {
      if (!wasGrounded && fallSpeed > 2) this.events.push({ type: 'land', unit: u.id, speed: fallSpeed });
      u.vel.y = 0;
    } else if (u.vel.y > 0 && moved.y < delta.y - 1e-4) {
      u.vel.y = 0; // Bumped a ceiling.
    }

    if (u.pos.y < this.map.killY) this.placeAtSpawn(u);
  }

  private stepDummy(u: Unit): void {
    const d = u.dummy!;
    if (u.hp < u.maxHp && this.tick - d.lastHurtTick >= ticks(DUMMY.mendDelay)) {
      u.hp = u.maxHp;
      this.events.push({ type: 'mend', unit: u.id });
    }
    const rail = d.spawn.rail;
    if (!rail || this.isFrozen(u)) {
      u.vel = v3();
      return;
    }
    const length = Math.hypot(rail.to.x - d.spawn.pos.x, rail.to.y - d.spawn.pos.y, rail.to.z - d.spawn.pos.z);
    d.railT += (d.railDir * rail.speed * DT) / length;
    if (d.railT >= 1) {
      d.railT = 1;
      d.railDir = -1;
    } else if (d.railT <= 0) {
      d.railT = 0;
      d.railDir = 1;
    }
    const next = lerp(d.spawn.pos, rail.to, d.railT);
    u.vel = v3((next.x - u.pos.x) / DT, (next.y - u.pos.y) / DT, (next.z - u.pos.z) / DT);
    u.pos = next;
  }

  private stepProjectiles(): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i]!;
      p.prevPos.x = p.pos.x;
      p.prevPos.y = p.pos.y;
      p.prevPos.z = p.pos.z;
      const travel = p.speed * DT;
      const wall = this.collision.raycast(p.pos, p.dir, travel);
      let best = wall ? wall.distance : travel + 1;
      let hitUnit: Unit | null = null;
      for (const u of this.units) {
        if (!u.alive || u.team === p.team) continue;
        const t = this.rayUnit(p.pos, p.dir, u, p.radius);
        if (t >= 0 && t <= travel && t < best) {
          best = t;
          hitUnit = u;
        }
      }
      if (hitUnit || wall) {
        const at = addScaled(p.pos, p.dir, best);
        const normal = hitUnit || !wall ? v3(-p.dir.x, -p.dir.y, -p.dir.z) : wall.normal;
        this.projectiles.splice(i, 1);
        this.logicForUnit(p.owner)?.onProjectileHit(this, p, at, normal, hitUnit);
        continue;
      }
      p.pos = addScaled(p.pos, p.dir, travel);
      if (this.tick >= p.dieTick) this.projectiles.splice(i, 1);
    }
  }

  private stepStrikes(): void {
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const s = this.strikes[i]!;
      if (this.tick < s.impactTick) continue;
      this.strikes.splice(i, 1);
      this.logicForUnit(s.owner)?.onStrikeLand(this, s);
    }
  }

  private logicForUnit(id: number): HeroLogic | null {
    const u = this.unitsById.get(id);
    return u?.hero ? this.logicFor(u.hero.heroId) : null;
  }

  // ------------------------------------------------- helpers for hero rules

  eye(u: Unit): V3 {
    return v3(u.pos.x, u.pos.y + BODY.eyeHeight, u.pos.z);
  }

  aim(u: Unit): V3 {
    return aimDir(u.yaw, u.pitch);
  }

  isFrozen(u: Unit): boolean {
    return u.frozenUntil > this.tick;
  }

  isEnemy(a: Unit, b: Unit): boolean {
    return a.team !== b.team;
  }

  /** Distance along a ray to a unit's body, widened by `pad`, or -1. */
  rayUnit(origin: V3, dir: V3, u: Unit, pad: number): number {
    const a = v3(u.pos.x, u.pos.y + u.radius, u.pos.z);
    const b = v3(u.pos.x, u.pos.y + u.height - u.radius, u.pos.z);
    return rayCapsule(origin, dir, a, b, u.radius + pad);
  }

  /** Gap between a point and the surface of a unit's body. 0 when touching or inside. */
  distanceToUnit(point: V3, u: Unit): number {
    const a = v3(u.pos.x, u.pos.y + u.radius, u.pos.z);
    const b = v3(u.pos.x, u.pos.y + u.height - u.radius, u.pos.z);
    return Math.max(0, pointSegmentDistance(point, a, b) - u.radius);
  }

  center(u: Unit): V3 {
    return v3(u.pos.x, u.pos.y + u.height / 2, u.pos.z);
  }

  spawnProjectile(owner: Unit, origin: V3, dir: V3, speed: number, radius: number, lifetime: number): Projectile {
    const p: Projectile = {
      id: this.nextId++,
      kind: 'cinderBolt',
      owner: owner.id,
      team: owner.team,
      pos: clone(origin),
      prevPos: clone(origin),
      dir: normalize(dir),
      speed,
      radius,
      dieTick: this.tick + ticks(lifetime),
    };
    this.projectiles.push(p);
    return p;
  }

  scheduleStrike(owner: Unit, pos: V3, radius: number, delay: number): Strike {
    const s: Strike = {
      id: this.nextId++,
      kind: 'cinderfall',
      owner: owner.id,
      team: owner.team,
      pos: clone(pos),
      radius,
      startTick: this.tick,
      impactTick: this.tick + ticks(delay),
    };
    this.strikes.push(s);
    return s;
  }

  /**
   * Damages every enemy of `team` within `radius` of `center` that the blast
   * can see. `amountAt` receives 0 at the centre and 1 at the edge. Returns
   * how many units were hit.
   */
  radialDamage(
    source: Unit,
    center: V3,
    radius: number,
    amountAt: (edgeShare: number) => number,
    ability: string,
    skip: Unit | null = null,
    onHit?: (target: Unit) => void,
  ): number {
    let hits = 0;
    for (const u of this.units) {
      if (!u.alive || u === skip || u.team === source.team) continue;
      const gap = this.distanceToUnit(center, u);
      if (gap > radius) continue;
      const mid = this.center(u);
      if (!this.collision.lineOfSight(center, mid) && !this.collision.lineOfSight(center, this.eyeOf(u))) continue;
      this.damage(u, amountAt(gap / radius), source, ability, mid);
      onHit?.(u);
      hits++;
    }
    return hits;
  }

  private eyeOf(u: Unit): V3 {
    return v3(u.pos.x, u.pos.y + u.height * 0.9, u.pos.z);
  }

  damage(target: Unit, amount: number, source: Unit, ability: string, at: V3): void {
    if (!target.alive || amount <= 0) return;
    const dealt = Math.min(Math.round(amount), target.hp);
    target.hp -= dealt;
    if (target.dummy) target.dummy.lastHurtTick = this.tick;
    const killed = target.hp <= 0;
    this.events.push({
      type: 'damage',
      target: target.id,
      source: source.id,
      amount: dealt,
      pos: clone(at),
      ability,
      killed,
    });
    if (source.hero) this.logicFor(source.hero.heroId).onDamageDealt(this, source, dealt, ability);
    if (killed) {
      target.alive = false;
      target.frozenUntil = 0;
      target.respawnTick = this.tick + ticks(DUMMY.respawnTime);
      this.events.push({ type: 'death', unit: target.id, pos: clone(target.pos) });
    }
  }

  /** Roots a unit in place. Roots that follow each other closely get shorter. */
  applyRoot(target: Unit, seconds: number): void {
    const window = ticks(CONTROL.diminishWindow);
    target.controlChain = this.tick - target.lastControlTick < window ? target.controlChain + 1 : 0;
    target.lastControlTick = this.tick;
    const duration = seconds * Math.pow(CONTROL.diminishFactor, target.controlChain);
    target.frozenUntil = Math.max(target.frozenUntil, this.tick + ticks(duration));
    target.vel = v3();
    this.events.push({ type: 'frozen', unit: target.id, duration });
  }

  addUlt(u: Unit, percent: number): void {
    const h = u.hero;
    if (!h || h.ult >= 100) return;
    h.ult = Math.min(100, h.ult + percent * (this.options.practice ? PRACTICE_ULT_MULTIPLIER : 1));
    if (h.ult >= 100) this.events.push({ type: 'ultReady', unit: u.id });
  }

  private gainUltPassive(u: Unit, logic: HeroLogic): void {
    this.addUlt(u, 100 / (logic.numbers.ultPassiveFillTime * TICK_RATE));
  }

  /**
   * Moves a hero up to `distance` along `dir` in one instant, stopping short of
   * anything solid. Returns where they ended up.
   */
  blink(u: Unit, dir: V3, distance: number): V3 {
    const h = u.hero!;
    const from = clone(u.pos);
    // Lift a touch so the sweep does not start in contact with the floor.
    const start = v3(u.pos.x, u.pos.y + 0.12, u.pos.z);
    const free = this.collision.sweep(h.mover, start, dir, distance);
    const travel = Math.max(0, free - 0.1);
    u.pos = addScaled(start, dir, travel);
    u.prevPos = clone(u.pos); // No smearing across the gap when drawn.
    u.vel.y = 0;
    u.grounded = false;
    this.events.push({ type: 'teleport', unit: u.id, from, to: clone(u.pos) });
    return u.pos;
  }

  /**
   * The spot on the ground a hero is pointing at, up to `range` away. Aiming at
   * a wall or the sky picks the ground beneath that point. Null if there is none.
   */
  aimGroundPoint(u: Unit, range: number): V3 | null {
    const eye = this.eye(u);
    const dir = this.aim(u);
    const hit = this.collision.raycast(eye, dir, range);
    if (hit && hit.normal.y >= 0.6) return addScaled(eye, dir, hit.distance);
    let start = addScaled(eye, dir, hit ? hit.distance : range);
    if (hit) start = addScaled(start, hit.normal, 0.35);
    const down = this.collision.raycast(start, v3(0, -1, 0), 80);
    return down ? v3(start.x, start.y - down.distance, start.z) : null;
  }

  // -------------------------------------------------------------- lifecycle

  private respawn(u: Unit): void {
    u.alive = true;
    u.hp = u.maxHp;
    u.respawnTick = -1;
    u.frozenUntil = 0;
    u.controlChain = 0;
    if (u.hero) this.placeAtSpawn(u);
    this.events.push({ type: 'respawn', unit: u.id });
  }

  private placeAtSpawn(u: Unit): void {
    const h = u.hero!;
    u.pos = clone(h.spawn.pos);
    u.prevPos = clone(u.pos);
    u.vel = v3();
    u.grounded = false;
  }
}
