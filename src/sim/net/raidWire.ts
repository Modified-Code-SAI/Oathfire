// Compact binary delta encoder/decoder for Raid, Boss, Mob, Telegraph, Hazard, Shrine,
// and Hero Oath/Primer/Boon state carried in Protocol v4 snapshots.
//
// Design goals:
// - Uses Oathfire's `ByteWriter` / `ByteReader` (`src/sim/net/wire.ts`) with varint/zigzag
//   encoding and tight quantization (positions at 0.05 m, angles at ~0.025 rad, progress 0..255).
// - Peak worst-case keyframe (Boss + 16 concurrent Mobs + 16 Telegraphs + Shrine + 10 Heroes
//   with boons) stays well below 1800 bytes (~600-800 B keyframe, ~80-220 B steady-state delta).
// - Reconnect-safe via `reset()` on both `RaidWireEncoder` and `RaidWireDecoder`.

import { CRUCIBLE_LAYOUT } from '../maps/crucible';
import { BOSS_UNIT_ID, computeWeakpointPos } from '../raid/boss';
import { MAX_CONCURRENT_MOBS } from '../raid/mobs';
import { RAID_BOON_POOL, RAID_TUNING } from '../raid/raidMode';
import type {
  BossAttackKind,
  BossPhase,
  BossState,
  MobKind,
  MobState,
  RaidExtractionState,
  RaidSeal,
  RaidSnapshot,
  RaidStage,
  RaidVariant,
  Telegraph,
  TelegraphSeverity,
  TelegraphShape,
} from '../raid/types';
import { type V3, clamp, v3 } from '../vec';
import type { ByteReader, ByteWriter } from './wire';

/** Hard byte budget enforced for peak RaidWire frames. */
export const RAID_WIRE_MAX_BYTES = 1800;

export type RaidWirePrimer = 'burn' | 'storm' | 'curse' | 'radiance';

export interface RaidWireShrine {
  active: boolean;
  status: 'dormant' | 'open' | 'captured' | 'expired';
  /** Owning / capturing team: 0, 1, or -1 for none. */
  owner: number;
  /** Capture progress 0..1. */
  progress: number;
  contested: boolean;
  pos: V3;
  boonId: string | null;
}

export interface RaidWireHeroExtra {
  unitId: number;
  /** Oath meter 0..100. */
  oathMeter: number;
  oathLit: boolean;
  primer: RaidWirePrimer | null;
  boons: string[];
}

export interface RaidWireFrame {
  raid: RaidSnapshot | null;
  /** Bitmask of active map hazards/waves (bits 0..15). */
  hazardMask: number;
  shrine: RaidWireShrine | null;
  heroes: RaidWireHeroExtra[];
}

// ------------------------------------------------------------------ compact enums & quantization

const POS_QUANT = 20; // 0.05 m precision
const YAW_STEPS = 256; // ~0.0245 rad precision across [-PI, PI)
const TWO_PI = Math.PI * 2;

const STAGES: readonly RaidStage[] = ['seals', 'boonDraft', 'boss', 'extraction', 'victory', 'defeat'];
const ATTACKS: readonly BossAttackKind[] = [
  'idle',
  'cleave',
  'craterSlam',
  'cinderBarrage',
  'solarBeam',
  'aegisShield',
  'cataclysmNova',
];
const MOB_KINDS: readonly MobKind[] = ['cinderThrall', 'ashguardBulwark', 'pyreWarden', 'oathHound'];
const SHAPES: readonly TelegraphShape[] = ['circle', 'cone', 'ring', 'line'];
const SHRINE_STATUSES: readonly RaidWireShrine['status'][] = ['dormant', 'open', 'captured', 'expired'];
const PRIMERS: readonly RaidWirePrimer[] = ['burn', 'storm', 'curse', 'radiance'];

const KNOWN_TEL_KINDS: readonly string[] = [
  'cleave',
  'craterSlam',
  'cinderBarrage',
  'solarBeam',
  'cataclysmNova',
  'thrallPop',
  'wardenMortar',
  'houndLunge',
  'lavaVent',
  'ashGeyser',
  'belfryShockwave',
  'riverSurge',
  'galeUpdrafts',
  'tidalFlood',
  'hazard',
];

const qPos = (v: number): number => Math.round(v * POS_QUANT);
const dqPos = (q: number): number => q / POS_QUANT;

const wrapYaw = (yaw: number): number => {
  let a = yaw % TWO_PI;
  if (a < -Math.PI) a += TWO_PI;
  if (a >= Math.PI) a -= TWO_PI;
  return a;
};

const qYaw = (yaw: number): number => {
  const norm = (wrapYaw(yaw) + Math.PI) / TWO_PI;
  return Math.round(norm * YAW_STEPS) & 0xff;
};

const dqYaw = (byte: number): number => ((byte & 0xff) / YAW_STEPS) * TWO_PI - Math.PI;

const qU8Frac = (v: number): number => Math.round(clamp(v, 0, 1) * 255);
const dqU8Frac = (b: number): number => (b & 0xff) / 255;

const writeBoonId = (w: ByteWriter, boonId: string): void => {
  const idx = RAID_BOON_POOL.indexOf(boonId);
  if (idx >= 0 && idx < 255) {
    w.u8(idx);
  } else {
    w.u8(255);
    w.string(boonId);
  }
};

const readBoonId = (r: ByteReader): string => {
  const idx = r.u8();
  if (idx === 255) return r.string();
  return RAID_BOON_POOL[idx] ?? '';
};

const writePos = (w: ByteWriter, p: V3): void => {
  w.zigzag(qPos(p.x));
  w.zigzag(qPos(p.y));
  w.zigzag(qPos(p.z));
};

const readPos = (r: ByteReader): V3 => v3(dqPos(r.zigzag()), dqPos(r.zigzag()), dqPos(r.zigzag()));

const writeWinnerBits = (winner: number | null): number =>
  winner === null ? 0 : winner === 0 ? 1 : winner === 1 ? 2 : 3;

const readWinnerBits = (bits: number): number | null =>
  bits === 0 ? null : bits === 1 ? 0 : bits === 2 ? 1 : -1;

// ------------------------------------------------------------------ boss encoding

interface QBoss {
  qx: number;
  qy: number;
  qz: number;
  yawByte: number;
  hp: number;
  maxHp: number;
  shield: number;
  stagger: number;
  staggerMax: number;
  staggeredTicks: number;
  phase: BossPhase;
  attack: BossAttackKind;
  attackTick: number;
  attackDuration: number;
  targetUnitId: number | null;
  alive: boolean;
  invulnTicks: number;
}

const quantizeBoss = (b: BossState): QBoss => ({
  qx: qPos(b.pos.x),
  qy: qPos(b.pos.y),
  qz: qPos(b.pos.z),
  yawByte: qYaw(b.yaw),
  hp: Math.max(0, Math.round(b.hp)),
  maxHp: Math.max(1, Math.round(b.maxHp)),
  shield: Math.max(0, Math.round(b.shield)),
  stagger: Math.max(0, Math.round(b.stagger)),
  staggerMax: Math.max(1, Math.round(b.staggerMax)),
  staggeredTicks: Math.max(0, Math.round(b.staggeredTicks)),
  phase: b.phase,
  attack: b.attack,
  attackTick: Math.max(0, Math.round(b.attackTick)),
  attackDuration: Math.max(0, Math.round(b.attackDuration)),
  targetUnitId: b.targetUnitId,
  alive: b.alive,
  invulnTicks: Math.max(0, Math.round(b.invulnTicks)),
});

const bossFromQ = (q: QBoss, prevPos?: V3): BossState => {
  const pos = v3(dqPos(q.qx), dqPos(q.qy), dqPos(q.qz));
  const yaw = dqYaw(q.yawByte);
  return {
    id: BOSS_UNIT_ID,
    pos,
    prevPos: prevPos ? v3(prevPos.x, prevPos.y, prevPos.z) : v3(pos.x, pos.y, pos.z),
    yaw,
    hp: q.hp,
    maxHp: q.maxHp,
    shield: q.shield,
    stagger: q.stagger,
    staggerMax: q.staggerMax,
    staggeredTicks: q.staggeredTicks,
    phase: q.phase,
    attack: q.attack,
    attackTick: q.attackTick,
    attackDuration: q.attackDuration,
    weakpointPos: computeWeakpointPos(pos, yaw, q.staggeredTicks > 0),
    targetUnitId: q.targetUnitId,
    alive: q.alive,
    invulnTicks: q.invulnTicks,
  };
};

const writeBoss = (w: ByteWriter, cur: QBoss, prev: QBoss | null): void => {
  // Always write compact flags + delta or absolute fields using a 16-bit dirty mask in delta mode.
  if (!prev) {
    const flags =
      (cur.alive ? 1 : 0) |
      (((cur.phase - 1) & 3) << 1) |
      ((Math.max(0, ATTACKS.indexOf(cur.attack)) & 7) << 3) |
      (cur.invulnTicks > 0 ? 64 : 0) |
      (cur.staggeredTicks > 0 ? 128 : 0);
    w.u8(flags);
    w.zigzag(cur.qx);
    w.zigzag(cur.qy);
    w.zigzag(cur.qz);
    w.u8(cur.yawByte);
    w.varint(cur.hp);
    w.varint(cur.maxHp);
    w.varint(cur.shield);
    w.varint(cur.stagger);
    w.varint(cur.staggerMax);
    w.varint(cur.attackTick);
    w.varint(cur.attackDuration);
    if (cur.staggeredTicks > 0) w.varint(cur.staggeredTicks);
    if (cur.invulnTicks > 0) w.varint(cur.invulnTicks);
    w.varint(cur.targetUnitId ?? 0);
    return;
  }

  let mask = 0;
  if (cur.qx !== prev.qx || cur.qy !== prev.qy || cur.qz !== prev.qz) mask |= 1 << 0;
  if (cur.yawByte !== prev.yawByte) mask |= 1 << 1;
  if (cur.hp !== prev.hp) mask |= 1 << 2;
  if (cur.maxHp !== prev.maxHp) mask |= 1 << 3;
  if (cur.shield !== prev.shield) mask |= 1 << 4;
  if (cur.stagger !== prev.stagger || cur.staggerMax !== prev.staggerMax) mask |= 1 << 5;
  if (cur.staggeredTicks !== prev.staggeredTicks) mask |= 1 << 6;
  if (cur.invulnTicks !== prev.invulnTicks) mask |= 1 << 7;
  if (cur.phase !== prev.phase || cur.alive !== prev.alive) mask |= 1 << 8;
  if (cur.attack !== prev.attack || cur.attackDuration !== prev.attackDuration) mask |= 1 << 9;
  if (cur.attackTick !== prev.attackTick) mask |= 1 << 10;
  if (cur.targetUnitId !== prev.targetUnitId) mask |= 1 << 11;

  w.varint(mask);
  if (mask & (1 << 0)) {
    w.zigzag(cur.qx - prev.qx);
    w.zigzag(cur.qy - prev.qy);
    w.zigzag(cur.qz - prev.qz);
  }
  if (mask & (1 << 1)) w.u8(cur.yawByte);
  if (mask & (1 << 2)) w.zigzag(cur.hp - prev.hp);
  if (mask & (1 << 3)) w.varint(cur.maxHp);
  if (mask & (1 << 4)) w.varint(cur.shield);
  if (mask & (1 << 5)) {
    w.varint(cur.stagger);
    w.varint(cur.staggerMax);
  }
  if (mask & (1 << 6)) w.varint(cur.staggeredTicks);
  if (mask & (1 << 7)) w.varint(cur.invulnTicks);
  if (mask & (1 << 8)) w.u8((cur.alive ? 1 : 0) | (((cur.phase - 1) & 3) << 1));
  if (mask & (1 << 9)) {
    w.u8(Math.max(0, ATTACKS.indexOf(cur.attack)) & 7);
    w.varint(cur.attackDuration);
  }
  if (mask & (1 << 10)) w.varint(cur.attackTick);
  if (mask & (1 << 11)) w.varint(cur.targetUnitId ?? 0);
};

const readBoss = (r: ByteReader, prev: QBoss | null): QBoss => {
  if (!prev) {
    const flags = r.u8();
    const alive = (flags & 1) !== 0;
    const phase = ((((flags >> 1) & 3) + 1) as BossPhase);
    const attack = ATTACKS[(flags >> 3) & 7] ?? 'idle';
    const hasInvuln = (flags & 64) !== 0;
    const hasStaggered = (flags & 128) !== 0;
    const qx = r.zigzag();
    const qy = r.zigzag();
    const qz = r.zigzag();
    const yawByte = r.u8();
    const hp = r.varint();
    const maxHp = r.varint();
    const shield = r.varint();
    const stagger = r.varint();
    const staggerMax = r.varint();
    const attackTick = r.varint();
    const attackDuration = r.varint();
    const staggeredTicks = hasStaggered ? r.varint() : 0;
    const invulnTicks = hasInvuln ? r.varint() : 0;
    const tgt = r.varint();
    return {
      qx,
      qy,
      qz,
      yawByte,
      hp,
      maxHp,
      shield,
      stagger,
      staggerMax,
      staggeredTicks,
      phase,
      attack,
      attackTick,
      attackDuration,
      targetUnitId: tgt === 0 ? null : tgt,
      alive,
      invulnTicks,
    };
  }

  const next: QBoss = { ...prev };
  const mask = r.varint();
  if (mask & (1 << 0)) {
    next.qx += r.zigzag();
    next.qy += r.zigzag();
    next.qz += r.zigzag();
  }
  if (mask & (1 << 1)) next.yawByte = r.u8();
  if (mask & (1 << 2)) next.hp = Math.max(0, next.hp + r.zigzag());
  if (mask & (1 << 3)) next.maxHp = r.varint();
  if (mask & (1 << 4)) next.shield = r.varint();
  if (mask & (1 << 5)) {
    next.stagger = r.varint();
    next.staggerMax = r.varint();
  }
  if (mask & (1 << 6)) next.staggeredTicks = r.varint();
  if (mask & (1 << 7)) next.invulnTicks = r.varint();
  if (mask & (1 << 8)) {
    const b = r.u8();
    next.alive = (b & 1) !== 0;
    next.phase = (((b >> 1) & 3) + 1) as BossPhase;
  }
  if (mask & (1 << 9)) {
    next.attack = ATTACKS[r.u8() & 7] ?? 'idle';
    next.attackDuration = r.varint();
  }
  if (mask & (1 << 10)) next.attackTick = r.varint();
  if (mask & (1 << 11)) {
    const tgt = r.varint();
    next.targetUnitId = tgt === 0 ? null : tgt;
  }
  return next;
};

// ------------------------------------------------------------------ mob encoding (delta-capable, cap 16)

interface QMob {
  id: number;
  kind: MobKind;
  qx: number;
  qy: number;
  qz: number;
  yawByte: number;
  hp: number;
  maxHp: number;
  shield: number;
  stagger: number;
  staggeredTicks: number;
  attackTick: number;
  targetUnitId: number | null;
  alive: boolean;
}

const quantizeMob = (m: MobState): QMob => ({
  id: m.id,
  kind: m.kind,
  qx: qPos(m.pos.x),
  qy: qPos(m.pos.y),
  qz: qPos(m.pos.z),
  yawByte: qYaw(m.yaw),
  hp: Math.max(0, Math.round(m.hp)),
  maxHp: Math.max(1, Math.round(m.maxHp)),
  shield: Math.max(0, Math.round(m.shield)),
  stagger: Math.max(0, Math.round(m.stagger)),
  staggeredTicks: Math.max(0, Math.round(m.staggeredTicks)),
  attackTick: clamp(Math.round(m.attackTick), 0, 255),
  targetUnitId: m.targetUnitId,
  alive: m.alive,
});

const mobFromQ = (q: QMob, prevPos?: V3): MobState => {
  const pos = v3(dqPos(q.qx), dqPos(q.qy), dqPos(q.qz));
  return {
    id: q.id,
    kind: q.kind,
    pos,
    prevPos: prevPos ? v3(prevPos.x, prevPos.y, prevPos.z) : v3(pos.x, pos.y, pos.z),
    yaw: dqYaw(q.yawByte),
    hp: q.hp,
    maxHp: q.maxHp,
    shield: q.shield,
    stagger: q.stagger,
    staggeredTicks: q.staggeredTicks,
    attackTick: q.attackTick,
    targetUnitId: q.targetUnitId,
    alive: q.alive,
  };
};

const writeMobFull = (w: ByteWriter, m: QMob): void => {
  w.varint(m.id);
  const kindIdx = Math.max(0, MOB_KINDS.indexOf(m.kind)) & 3;
  const flags =
    kindIdx |
    (m.alive ? 4 : 0) |
    (m.shield > 0 ? 8 : 0) |
    (m.stagger > 0 ? 16 : 0) |
    (m.staggeredTicks > 0 ? 32 : 0) |
    (m.attackTick > 0 ? 64 : 0) |
    (m.targetUnitId !== null ? 128 : 0);
  w.u8(flags);
  w.zigzag(m.qx);
  w.zigzag(m.qy);
  w.zigzag(m.qz);
  w.u8(m.yawByte);
  w.varint(m.hp);
  w.varint(m.maxHp);
  if (m.shield > 0) w.varint(m.shield);
  if (m.stagger > 0) w.varint(m.stagger);
  if (m.staggeredTicks > 0) w.varint(m.staggeredTicks);
  if (m.attackTick > 0) w.u8(m.attackTick);
  if (m.targetUnitId !== null) w.varint(m.targetUnitId);
};

const readMobFull = (r: ByteReader): QMob => {
  const id = r.varint();
  const flags = r.u8();
  const kind = MOB_KINDS[flags & 3] ?? 'cinderThrall';
  const alive = (flags & 4) !== 0;
  const hasShield = (flags & 8) !== 0;
  const hasStagger = (flags & 16) !== 0;
  const hasStaggered = (flags & 32) !== 0;
  const hasAtk = (flags & 64) !== 0;
  const hasTarget = (flags & 128) !== 0;
  const qx = r.zigzag();
  const qy = r.zigzag();
  const qz = r.zigzag();
  const yawByte = r.u8();
  const hp = r.varint();
  const maxHp = r.varint();
  const shield = hasShield ? r.varint() : 0;
  const stagger = hasStagger ? r.varint() : 0;
  const staggeredTicks = hasStaggered ? r.varint() : 0;
  const attackTick = hasAtk ? r.u8() : 0;
  const targetUnitId = hasTarget ? r.varint() : null;
  return { id, kind, qx, qy, qz, yawByte, hp, maxHp, shield, stagger, staggeredTicks, attackTick, targetUnitId, alive };
};

const mobDiffMask = (cur: QMob, prev: QMob): number => {
  let mask = 0;
  if (cur.qx !== prev.qx || cur.qy !== prev.qy || cur.qz !== prev.qz) mask |= 1;
  if (cur.yawByte !== prev.yawByte) mask |= 2;
  if (cur.hp !== prev.hp) mask |= 4;
  if (cur.shield !== prev.shield) mask |= 8;
  if (cur.stagger !== prev.stagger) mask |= 16;
  if (cur.staggeredTicks !== prev.staggeredTicks) mask |= 32;
  if (cur.attackTick !== prev.attackTick) mask |= 64;
  if (cur.alive !== prev.alive || cur.targetUnitId !== prev.targetUnitId) mask |= 128;
  return mask;
};

const writeMobDelta = (w: ByteWriter, cur: QMob, prev: QMob, mask: number): void => {
  w.varint(cur.id);
  w.u8(mask);
  if (mask & 1) {
    w.zigzag(cur.qx - prev.qx);
    w.zigzag(cur.qy - prev.qy);
    w.zigzag(cur.qz - prev.qz);
  }
  if (mask & 2) w.u8(cur.yawByte);
  if (mask & 4) w.zigzag(cur.hp - prev.hp);
  if (mask & 8) w.varint(cur.shield);
  if (mask & 16) w.varint(cur.stagger);
  if (mask & 32) w.varint(cur.staggeredTicks);
  if (mask & 64) w.u8(cur.attackTick);
  if (mask & 128) {
    w.u8(cur.alive ? 1 : 0);
    w.varint(cur.targetUnitId ?? 0);
  }
};

const readMobDelta = (r: ByteReader, prev: QMob): QMob => {
  const mask = r.u8();
  const next: QMob = { ...prev };
  if (mask & 1) {
    next.qx += r.zigzag();
    next.qy += r.zigzag();
    next.qz += r.zigzag();
  }
  if (mask & 2) next.yawByte = r.u8();
  if (mask & 4) next.hp = Math.max(0, next.hp + r.zigzag());
  if (mask & 8) next.shield = r.varint();
  if (mask & 16) next.stagger = r.varint();
  if (mask & 32) next.staggeredTicks = r.varint();
  if (mask & 64) next.attackTick = r.u8();
  if (mask & 128) {
    next.alive = r.u8() !== 0;
    const tgt = r.varint();
    next.targetUnitId = tgt === 0 ? null : tgt;
  }
  return next;
};

// ------------------------------------------------------------------ telegraphs, shrine, heroes

const writeTelegraph = (w: ByteWriter, t: Telegraph): void => {
  w.varint(t.id);
  w.varint(t.sourceId);
  const shapeIdx = Math.max(0, SHAPES.indexOf(t.shape)) & 3;
  const kindIdx = KNOWN_TEL_KINDS.indexOf(t.kind);
  const kindBits = kindIdx >= 0 && kindIdx < 15 ? kindIdx : 15;
  const flags =
    shapeIdx |
    (t.severity === 'high' ? 4 : 0) |
    (t.active ? 8 : 0) |
    (kindBits << 4);
  w.u8(flags);
  if (kindBits === 15) w.string(t.kind);
  writePos(w, t.pos);
  w.u8(qYaw(t.yaw));
  w.varint(Math.max(0, qPos(t.radius)));
  if (t.shape === 'ring') w.varint(Math.max(0, qPos(t.innerRadius ?? 0)));
  else if (t.shape === 'cone') w.u8(Math.round((clamp(t.angle ?? Math.PI / 2, 0, TWO_PI) / TWO_PI) * 255));
  else if (t.shape === 'line') w.varint(Math.max(0, qPos(t.width ?? 1.5)));
  w.u8(qU8Frac(t.progress));
  w.varint(Math.max(0, Math.round(t.remainingTicks)));
  w.varint(Math.max(1, Math.round(t.durationTicks)));
};

const readTelegraph = (r: ByteReader): Telegraph => {
  const id = r.varint();
  const sourceId = r.varint();
  const flags = r.u8();
  const shape = SHAPES[flags & 3] ?? 'circle';
  const severity: TelegraphSeverity = (flags & 4) !== 0 ? 'high' : 'medium';
  const active = (flags & 8) !== 0;
  const kindBits = (flags >> 4) & 15;
  const kind = kindBits === 15 ? r.string() : (KNOWN_TEL_KINDS[kindBits] ?? 'hazard');
  const pos = readPos(r);
  const yaw = dqYaw(r.u8());
  const radius = dqPos(r.varint());
  const tel: Telegraph = {
    id,
    sourceId,
    kind,
    shape,
    pos,
    yaw,
    radius,
    progress: 0,
    remainingTicks: 0,
    durationTicks: 1,
    active,
    severity,
  };
  if (shape === 'ring') tel.innerRadius = dqPos(r.varint());
  else if (shape === 'cone') tel.angle = (r.u8() / 255) * TWO_PI;
  else if (shape === 'line') tel.width = dqPos(r.varint());
  tel.progress = dqU8Frac(r.u8());
  tel.remainingTicks = r.varint();
  tel.durationTicks = r.varint();
  return tel;
};

const writeShrine = (w: ByteWriter, s: RaidWireShrine): void => {
  const statusIdx = Math.max(0, SHRINE_STATUSES.indexOf(s.status)) & 3;
  const ownerBits = clamp(s.owner + 1, 0, 3) & 3;
  const flags =
    (s.active ? 1 : 0) |
    (statusIdx << 1) |
    (ownerBits << 3) |
    (s.contested ? 32 : 0) |
    (s.boonId ? 64 : 0);
  w.u8(flags);
  w.u8(qU8Frac(s.progress));
  writePos(w, s.pos);
  if (s.boonId) writeBoonId(w, s.boonId);
};

const readShrine = (r: ByteReader): RaidWireShrine => {
  const flags = r.u8();
  const active = (flags & 1) !== 0;
  const status = SHRINE_STATUSES[(flags >> 1) & 3] ?? 'dormant';
  const owner = ((flags >> 3) & 3) - 1;
  const contested = (flags & 32) !== 0;
  const hasBoon = (flags & 64) !== 0;
  const progress = dqU8Frac(r.u8());
  const pos = readPos(r);
  const boonId = hasBoon ? readBoonId(r) : null;
  return { active, status, owner, progress, contested, pos, boonId };
};

const writeHeroExtra = (w: ByteWriter, h: RaidWireHeroExtra): void => {
  w.varint(h.unitId);
  w.u8(Math.round(clamp(h.oathMeter, 0, 100) * 2)); // 0.5% precision
  const primerBits = h.primer === null ? 0 : (PRIMERS.indexOf(h.primer) + 1) & 7;
  const boonCount = Math.min(15, h.boons.length);
  w.u8((h.oathLit ? 1 : 0) | (primerBits << 1) | (boonCount << 4));
  for (let i = 0; i < boonCount; i++) writeBoonId(w, h.boons[i]!);
};

const readHeroExtra = (r: ByteReader): RaidWireHeroExtra => {
  const unitId = r.varint();
  const oathMeter = r.u8() / 2;
  const flags = r.u8();
  const oathLit = (flags & 1) !== 0;
  const primerIdx = (flags >> 1) & 7;
  const primer: RaidWirePrimer | null = primerIdx === 0 ? null : (PRIMERS[primerIdx - 1] ?? null);
  const boonCount = (flags >> 4) & 15;
  const boons: string[] = [];
  for (let i = 0; i < boonCount; i++) boons.push(readBoonId(r));
  return { unitId, oathMeter, oathLit, primer, boons };
};

// ------------------------------------------------------------------ stateful delta encoder/decoder

/**
 * Per-connection delta encoder for Raid, Mob, Telegraph, Hazard, Shrine, and Hero Oath/Boon state.
 * Call `reset()` when starting a fresh connection/stream.
 */
export class RaidWireEncoder {
  private lastBoss: QBoss | null = null;
  private readonly lastMobs = new Map<number, QMob>();
  private sentKeyframe = false;

  reset(): void {
    this.lastBoss = null;
    this.lastMobs.clear();
    this.sentKeyframe = false;
  }

  write(w: ByteWriter, frame: RaidWireFrame): void {
    const raid = frame.raid;
    const isDelta = raid !== null && this.sentKeyframe && this.lastBoss !== null;
    const hasShrine = frame.shrine !== null;
    const hasHeroes = frame.heroes.length > 0;
    const headerFlags =
      (raid !== null ? 1 : 0) |
      (hasShrine ? 2 : 0) |
      (hasHeroes ? 4 : 0) |
      (isDelta ? 8 : 0);
    w.u8(headerFlags);
    w.varint(frame.hazardMask >>> 0);

    if (raid !== null) {
      const stageIdx = Math.max(0, STAGES.indexOf(raid.stage)) & 7;
      const winBits = writeWinnerBits(raid.winner);
      const raidMeta =
        (raid.variant === 'pvpve' ? 1 : 0) |
        (stageIdx << 1) |
        (winBits << 4) |
        (raid.extraction.active ? 64 : 0) |
        (raid.extraction.contested ? 128 : 0);
      w.u8(raidMeta);
      w.varint(Math.max(0, Math.round(raid.tick)));
      w.varint(Math.max(0, Math.round(raid.clockTicks)));
      w.varint(Math.max(0, Math.round(raid.boonDraftTicks)));
      w.u8(clamp(raid.respawnEmbers, 0, 255));
      w.u8(clamp(raid.respawnEmbersMax, 0, 255));

      w.varint(Math.max(0, Math.round(raid.teamScore[0])));
      w.varint(Math.max(0, Math.round(raid.teamScore[1])));
      w.varint(Math.max(0, Math.round(raid.bossDamageByTeam[0])));
      w.varint(Math.max(0, Math.round(raid.bossDamageByTeam[1])));
      w.u8(clamp(Math.round(raid.crownRelicMult[0] * 100), 0, 255));
      w.u8(clamp(Math.round(raid.crownRelicMult[1] * 100), 0, 255));

      // Seals (up to 4, normally 2: west & east).
      const seals = raid.seals.slice(0, 4);
      w.u8(seals.length);
      for (const s of seals) {
        const sFlags =
          (s.id === 'east' ? 1 : 0) |
          (s.completed ? 2 : 0) |
          (s.contested ? 4 : 0) |
          ((clamp(s.owner + 1, 0, 3) & 3) << 3) |
          ((clamp(s.leader + 1, 0, 3) & 3) << 5);
        w.u8(sFlags);
        w.u8(qU8Frac(s.progress));
      }

      // Extraction state (only written when active).
      if (raid.extraction.active) {
        w.u8(clamp(raid.extraction.holder + 1, 0, 3));
        w.u8(qU8Frac(raid.extraction.progress));
        w.u8(((clamp(raid.extraction.inside[0], 0, 15) & 15) << 4) | (clamp(raid.extraction.inside[1], 0, 15) & 15));
      }

      // Boon draft choices + picked boons.
      const choices = raid.boonChoices.slice(0, 6);
      w.u8(choices.length);
      for (const c of choices) writeBoonId(w, c);
      const pickedEntries = Object.entries(raid.pickedBoons);
      w.u8(Math.min(16, pickedEntries.length));
      for (const [seatStr, boonId] of pickedEntries.slice(0, 16)) {
        w.u8(clamp(Number(seatStr), 0, 255));
        writeBoonId(w, boonId);
      }

      // Boss state (keyframe or delta).
      const qBoss = quantizeBoss(raid.boss);
      writeBoss(w, qBoss, isDelta ? this.lastBoss : null);
      this.lastBoss = qBoss;

      // Mobs (hard-capped at 16; delta sends removed IDs, full new mobs, and changed existing mobs).
      const livingMobs = raid.mobs.slice(0, MAX_CONCURRENT_MOBS);
      if (!isDelta) {
        this.lastMobs.clear();
        w.u8(livingMobs.length);
        for (const m of livingMobs) {
          const qm = quantizeMob(m);
          writeMobFull(w, qm);
          this.lastMobs.set(qm.id, qm);
        }
      } else {
        const present = new Set<number>();
        const added: QMob[] = [];
        const updated: Array<{ cur: QMob; prev: QMob; mask: number }> = [];
        for (const m of livingMobs) {
          const qm = quantizeMob(m);
          present.add(qm.id);
          const prev = this.lastMobs.get(qm.id);
          if (!prev) {
            added.push(qm);
          } else {
            const mask = mobDiffMask(qm, prev);
            if (mask !== 0) updated.push({ cur: qm, prev, mask });
          }
          this.lastMobs.set(qm.id, qm);
        }
        const removed: number[] = [];
        for (const oldId of [...this.lastMobs.keys()]) {
          if (!present.has(oldId)) {
            removed.push(oldId);
            this.lastMobs.delete(oldId);
          }
        }
        w.u8(removed.length);
        for (const id of removed) w.varint(id);
        w.u8(added.length);
        for (const qm of added) writeMobFull(w, qm);
        w.u8(updated.length);
        for (const u of updated) writeMobDelta(w, u.cur, u.prev, u.mask);
      }

      // Active telegraphs (cap at 24 for strict packet safety).
      const tels = raid.telegraphs.slice(0, 24);
      w.u8(tels.length);
      for (const t of tels) writeTelegraph(w, t);

      this.sentKeyframe = true;
    } else {
      this.lastBoss = null;
      this.lastMobs.clear();
      this.sentKeyframe = false;
    }

    if (hasShrine) writeShrine(w, frame.shrine!);

    if (hasHeroes) {
      const heroes = frame.heroes.slice(0, 16);
      w.u8(heroes.length);
      for (const h of heroes) writeHeroExtra(w, h);
    }
  }
}

/**
 * Per-connection delta decoder matching `RaidWireEncoder`.
 */
export class RaidWireDecoder {
  private lastBoss: QBoss | null = null;
  private lastBossPos: V3 | null = null;
  private readonly mobs = new Map<number, QMob>();
  private readonly lastMobPos = new Map<number, V3>();

  reset(): void {
    this.lastBoss = null;
    this.lastBossPos = null;
    this.mobs.clear();
    this.lastMobPos.clear();
  }

  read(r: ByteReader): RaidWireFrame {
    const headerFlags = r.u8();
    const hasRaid = (headerFlags & 1) !== 0;
    const hasShrine = (headerFlags & 2) !== 0;
    const hasHeroes = (headerFlags & 4) !== 0;
    const isDelta = (headerFlags & 8) !== 0;

    const hazardMask = r.varint();
    let raid: RaidSnapshot | null = null;

    if (hasRaid) {
      if (isDelta && !this.lastBoss) {
        throw new RangeError('Received Raid delta frame before keyframe');
      }
      const raidMeta = r.u8();
      const variant: RaidVariant = (raidMeta & 1) !== 0 ? 'pvpve' : 'coop';
      const stage: RaidStage = STAGES[(raidMeta >> 1) & 7] ?? 'seals';
      const winner = readWinnerBits((raidMeta >> 4) & 3);
      const extractionActive = (raidMeta & 64) !== 0;
      const extractionContested = (raidMeta & 128) !== 0;

      const tick = r.varint();
      const clockTicks = r.varint();
      const boonDraftTicks = r.varint();
      const respawnEmbers = r.u8();
      const respawnEmbersMax = r.u8();

      const teamScore: [number, number] = [r.varint(), r.varint()];
      const bossDamageByTeam: [number, number] = [r.varint(), r.varint()];
      const crownRelicMult: [number, number] = [r.u8() / 100, r.u8() / 100];

      const sealCount = r.u8();
      const seals: RaidSeal[] = [];
      for (let i = 0; i < sealCount; i++) {
        const sFlags = r.u8();
        const isEast = (sFlags & 1) !== 0;
        const completed = (sFlags & 2) !== 0;
        const contested = (sFlags & 4) !== 0;
        const owner = ((sFlags >> 3) & 3) - 1;
        const leader = ((sFlags >> 5) & 3) - 1;
        const progress = dqU8Frac(r.u8());
        const basePos = isEast ? CRUCIBLE_LAYOUT.sealEast : CRUCIBLE_LAYOUT.sealWest;
        seals.push({
          id: isEast ? 'east' : 'west',
          name: isEast ? 'Ossuary Cloister Seal' : 'Kiln Aqueduct Seal',
          pos: v3(basePos.x, basePos.y, basePos.z),
          radius: RAID_TUNING.sealRadius,
          progress,
          owner,
          leader,
          contested,
          completed,
        });
      }

      const extraction: RaidExtractionState = {
        active: extractionActive,
        pos: v3(
          CRUCIBLE_LAYOUT.extractionBeacon.x,
          CRUCIBLE_LAYOUT.extractionBeacon.y,
          CRUCIBLE_LAYOUT.extractionBeacon.z,
        ),
        radius: RAID_TUNING.extractionRadius,
        holder: -1,
        progress: 0,
        contested: extractionContested,
        inside: [0, 0],
      };
      if (extractionActive) {
        extraction.holder = r.u8() - 1;
        extraction.progress = dqU8Frac(r.u8());
        const insideByte = r.u8();
        extraction.inside = [(insideByte >> 4) & 15, insideByte & 15];
      }

      const choiceCount = r.u8();
      const boonChoices: string[] = [];
      for (let i = 0; i < choiceCount; i++) boonChoices.push(readBoonId(r));
      const pickedCount = r.u8();
      const pickedBoons: Record<number, string> = {};
      for (let i = 0; i < pickedCount; i++) {
        const seat = r.u8();
        pickedBoons[seat] = readBoonId(r);
      }

      const qBoss = readBoss(r, isDelta ? this.lastBoss : null);
      const boss = bossFromQ(qBoss, this.lastBossPos ?? undefined);
      this.lastBoss = qBoss;
      this.lastBossPos = v3(boss.pos.x, boss.pos.y, boss.pos.z);

      if (!isDelta) {
        this.mobs.clear();
        this.lastMobPos.clear();
        const mobCount = r.u8();
        for (let i = 0; i < mobCount; i++) {
          const qm = readMobFull(r);
          this.mobs.set(qm.id, qm);
        }
      } else {
        const removedCount = r.u8();
        for (let i = 0; i < removedCount; i++) {
          const id = r.varint();
          this.mobs.delete(id);
          this.lastMobPos.delete(id);
        }
        const addedCount = r.u8();
        for (let i = 0; i < addedCount; i++) {
          const qm = readMobFull(r);
          this.mobs.set(qm.id, qm);
        }
        const updatedCount = r.u8();
        for (let i = 0; i < updatedCount; i++) {
          const id = r.varint();
          const prev = this.mobs.get(id);
          if (!prev) throw new RangeError(`Unknown mob id ${id} in Raid delta`);
          this.mobs.set(id, readMobDelta(r, prev));
        }
      }

      const mobs: MobState[] = [];
      for (const qm of this.mobs.values()) {
        const ms = mobFromQ(qm, this.lastMobPos.get(qm.id));
        this.lastMobPos.set(qm.id, v3(ms.pos.x, ms.pos.y, ms.pos.z));
        mobs.push(ms);
      }

      const telCount = r.u8();
      const telegraphs: Telegraph[] = [];
      for (let i = 0; i < telCount; i++) telegraphs.push(readTelegraph(r));

      raid = {
        variant,
        stage,
        tick,
        clockTicks,
        boonDraftTicks,
        respawnEmbers,
        respawnEmbersMax,
        seals,
        crownRelicMult,
        teamScore,
        bossDamageByTeam,
        boonChoices,
        pickedBoons,
        boss,
        mobs,
        telegraphs,
        extraction,
        winner,
      };
    } else {
      this.reset();
    }

    const shrine = hasShrine ? readShrine(r) : null;
    const heroes: RaidWireHeroExtra[] = [];
    if (hasHeroes) {
      const count = r.u8();
      for (let i = 0; i < count; i++) heroes.push(readHeroExtra(r));
    }

    return { raid, hazardMask, shrine, heroes };
  }
}

/** Convenience stateless one-shot encoder (writes a self-contained keyframe). */
export const writeRaidWireFrame = (w: ByteWriter, frame: RaidWireFrame): void => {
  new RaidWireEncoder().write(w, frame);
};

/** Convenience stateless one-shot decoder (reads a self-contained keyframe). */
export const readRaidWireFrame = (r: ByteReader): RaidWireFrame => new RaidWireDecoder().read(r);
