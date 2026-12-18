// Verification of compact binary delta encoding for Protocol v4 Raid snapshots (`raidWire.ts`)
// and optional Raid section integration in `SnapshotEncoder` / `SnapshotDecoder`.

import { describe, expect, it } from 'vitest';
import { CRUCIBLE_LAYOUT } from '../maps/crucible';
import { MAX_CONCURRENT_MOBS } from '../raid/mobs';
import { RAID_BOON_POOL, RaidMode } from '../raid/raidMode';
import type { MobKind, Telegraph } from '../raid/types';
import { v3 } from '../vec';
import {
  RAID_WIRE_MAX_BYTES,
  RaidWireDecoder,
  RaidWireEncoder,
  type RaidWireFrame,
  readRaidWireFrame,
  writeRaidWireFrame,
} from './raidWire';
import { SnapshotDecoder, SnapshotEncoder, SnapshotTables } from './snapshot';
import { ByteReader, ByteWriter } from './wire';

const makePeakFrame = (): RaidWireFrame => {
  const raid = new RaidMode({ variant: 'pvpve', humanCount: 6, seed: 7 });
  const view = raid.getView();
  view.stage = 'boss';
  view.tick = 4321;
  view.clockTicks = 38_000;
  view.boonDraftTicks = 0;
  view.respawnEmbers = 9;
  view.respawnEmbersMax = 12;
  view.teamScore = [420, 385];
  view.bossDamageByTeam = [11_250, 9_800];
  view.crownRelicMult = [1.15, 1.3];
  view.seals[0]!.completed = true;
  view.seals[0]!.owner = 0;
  view.seals[0]!.progress = 1;
  view.seals[1]!.progress = 0.65;
  view.seals[1]!.leader = 1;
  view.seals[1]!.contested = true;
  view.boonChoices = [RAID_BOON_POOL[0]!, RAID_BOON_POOL[3]!, RAID_BOON_POOL[7]!];
  view.pickedBoons = {
    0: RAID_BOON_POOL[0]!,
    1: RAID_BOON_POOL[3]!,
    2: RAID_BOON_POOL[7]!,
    3: RAID_BOON_POOL[0]!,
    4: RAID_BOON_POOL[3]!,
    5: RAID_BOON_POOL[7]!,
  };
  view.boss.pos = v3(3.25, 0.8, -4.65);
  view.boss.yaw = 1.23;
  view.boss.hp = 18_420;
  view.boss.shield = 2_400;
  view.boss.stagger = 640;
  view.boss.phase = 2;
  view.boss.attack = 'solarBeam';
  view.boss.attackTick = 92;
  view.boss.attackDuration = 282;
  view.boss.targetUnitId = 4;

  // Fill to hard cap of 16 concurrent mobs across all 4 archetypes.
  const kinds: readonly MobKind[] = ['cinderThrall', 'ashguardBulwark', 'pyreWarden', 'oathHound'];
  view.mobs = Array.from({ length: MAX_CONCURRENT_MOBS }, (_, i) => ({
    id: 10_000 + i,
    kind: kinds[i % kinds.length]!,
    pos: v3(-10 + i * 1.3, 0.8, -6 + (i % 5) * 2.5),
    prevPos: v3(-10 + i * 1.3, 0.8, -6 + (i % 5) * 2.5),
    yaw: -Math.PI + (i / MAX_CONCURRENT_MOBS) * Math.PI * 2,
    hp: 250 + i * 20,
    maxHp: 500 + i * 20,
    shield: i % 4 === 1 ? 320 : 0,
    stagger: i * 15,
    staggeredTicks: i === 2 ? 45 : 0,
    attackTick: i % 10,
    targetUnitId: (i % 6) + 1,
    alive: true,
  }));

  // 16 simultaneous telegraphs across all 4 shapes!
  const shapes: readonly Telegraph['shape'][] = ['circle', 'cone', 'ring', 'line'];
  view.telegraphs = Array.from({ length: 16 }, (_, i): Telegraph => {
    const shape = shapes[i % shapes.length]!;
    return {
      id: 50_000 + i,
      sourceId: i === 0 ? view.boss.id : 10_000 + (i % 16),
      kind: shape === 'cone' ? 'cleave' : shape === 'ring' ? 'craterSlam' : shape === 'line' ? 'solarBeam' : 'wardenMortar',
      shape,
      pos: v3(-8 + i, 0.8, 4 - (i % 4) * 2),
      yaw: (i * 0.4) % Math.PI,
      radius: 4 + (i % 6) * 2,
      ...(shape === 'ring' ? { innerRadius: 2.0 } : {}),
      ...(shape === 'cone' ? { angle: (140 * Math.PI) / 180 } : {}),
      ...(shape === 'line' ? { width: 1.6 } : {}),
      progress: ((i + 1) / 17),
      remainingTicks: 15 + i * 4,
      durationTicks: 60 + i * 4,
      active: shape === 'line',
      severity: i % 2 === 0 ? 'high' : 'medium',
    };
  });

  view.extraction = {
    active: true,
    pos: v3(CRUCIBLE_LAYOUT.extractionBeacon.x, CRUCIBLE_LAYOUT.extractionBeacon.y, CRUCIBLE_LAYOUT.extractionBeacon.z),
    radius: 6.5,
    holder: 1,
    progress: 0.42,
    contested: false,
    inside: [0, 2],
  };

  return {
    raid: view,
    hazardMask: 0b101011,
    shrine: {
      active: true,
      status: 'open',
      owner: 0,
      progress: 0.72,
      contested: true,
      pos: v3(0, 0.8, 0),
      boonId: RAID_BOON_POOL[2]!,
    },
    heroes: Array.from({ length: 10 }, (_, i) => ({
      unitId: i + 1,
      oathMeter: i * 10 + 5.5,
      oathLit: i >= 7,
      primer: i % 5 === 0 ? null : (['burn', 'storm', 'curse', 'radiance'] as const)[(i - 1) % 4]!,
      boons: [RAID_BOON_POOL[i % 12]!, RAID_BOON_POOL[(i + 3) % 12]!],
    })),
  };
};

describe('RaidWire binary delta encoding', () => {
  it('packs peak worst-case payload (Boss + 16 Mobs + 16 Telegraphs + Shrine + 10 Heroes) well under 1800 bytes and round-trips accurately', () => {
    const peak = makePeakFrame();
    const w = new ByteWriter();
    writeRaidWireFrame(w, peak);
    const bytes = w.finish();

    expect(bytes.length).toBeLessThan(RAID_WIRE_MAX_BYTES);

    const r = new ByteReader(bytes);
    const decoded = readRaidWireFrame(r);
    expect(r.remaining).toBe(0);

    expect(decoded.hazardMask).toBe(peak.hazardMask);
    expect(decoded.shrine).not.toBeNull();
    expect(decoded.shrine!.active).toBe(true);
    expect(decoded.shrine!.status).toBe('open');
    expect(decoded.shrine!.owner).toBe(0);
    expect(decoded.shrine!.contested).toBe(true);
    expect(decoded.shrine!.progress).toBeCloseTo(peak.shrine!.progress, 2);
    expect(decoded.shrine!.boonId).toBe(peak.shrine!.boonId);

    expect(decoded.heroes).toHaveLength(10);
    for (let i = 0; i < 10; i++) {
      expect(decoded.heroes[i]!.unitId).toBe(peak.heroes[i]!.unitId);
      expect(decoded.heroes[i]!.oathMeter).toBeCloseTo(peak.heroes[i]!.oathMeter, 0);
      expect(decoded.heroes[i]!.oathLit).toBe(peak.heroes[i]!.oathLit);
      expect(decoded.heroes[i]!.primer).toBe(peak.heroes[i]!.primer);
      expect(decoded.heroes[i]!.boons).toEqual(peak.heroes[i]!.boons);
    }

    const bIn = peak.raid!.boss;
    const bOut = decoded.raid!.boss;
    expect(bOut.hp).toBe(bIn.hp);
    expect(bOut.maxHp).toBe(bIn.maxHp);
    expect(bOut.shield).toBe(bIn.shield);
    expect(bOut.stagger).toBe(bIn.stagger);
    expect(bOut.staggerMax).toBe(bIn.staggerMax);
    expect(bOut.phase).toBe(bIn.phase);
    expect(bOut.attack).toBe(bIn.attack);
    expect(bOut.attackTick).toBe(bIn.attackTick);
    expect(bOut.attackDuration).toBe(bIn.attackDuration);
    expect(bOut.pos.x).toBeCloseTo(bIn.pos.x, 1);
    expect(bOut.pos.y).toBeCloseTo(bIn.pos.y, 1);
    expect(bOut.pos.z).toBeCloseTo(bIn.pos.z, 1);
    expect(bOut.yaw).toBeCloseTo(bIn.yaw, 1);

    expect(decoded.raid!.mobs).toHaveLength(MAX_CONCURRENT_MOBS);
    for (let i = 0; i < MAX_CONCURRENT_MOBS; i++) {
      const mIn = peak.raid!.mobs[i]!;
      const mOut = decoded.raid!.mobs.find((m) => m.id === mIn.id)!;
      expect(mOut).toBeDefined();
      expect(mOut.kind).toBe(mIn.kind);
      expect(mOut.hp).toBe(mIn.hp);
      expect(mOut.shield).toBe(mIn.shield);
      expect(mOut.pos.x).toBeCloseTo(mIn.pos.x, 1);
      expect(mOut.pos.z).toBeCloseTo(mIn.pos.z, 1);
    }

    expect(decoded.raid!.telegraphs).toHaveLength(16);
    for (let i = 0; i < 16; i++) {
      const tIn = peak.raid!.telegraphs[i]!;
      const tOut = decoded.raid!.telegraphs[i]!;
      expect(tOut.id).toBe(tIn.id);
      expect(tOut.shape).toBe(tIn.shape);
      expect(tOut.kind).toBe(tIn.kind);
      expect(tOut.severity).toBe(tIn.severity);
      expect(tOut.radius).toBeCloseTo(tIn.radius, 1);
      expect(tOut.progress).toBeCloseTo(tIn.progress, 1);
    }

    expect(decoded.raid!.teamScore).toEqual(peak.raid!.teamScore);
    expect(decoded.raid!.bossDamageByTeam).toEqual(peak.raid!.bossDamageByTeam);
    expect(decoded.raid!.crownRelicMult[0]).toBeCloseTo(1.15, 2);
    expect(decoded.raid!.crownRelicMult[1]).toBeCloseTo(1.3, 2);
    expect(decoded.raid!.extraction.active).toBe(true);
    expect(decoded.raid!.extraction.holder).toBe(1);
    expect(decoded.raid!.extraction.progress).toBeCloseTo(0.42, 1);
  });

  it('shrinks steady-state delta frames significantly and supports mob add/remove/update and reconnect reset', () => {
    const enc = new RaidWireEncoder();
    const dec = new RaidWireDecoder();

    const f1 = makePeakFrame();
    const w1 = new ByteWriter();
    enc.write(w1, f1);
    const keyBytes = w1.finish();
    const out1 = dec.read(new ByteReader(keyBytes));
    expect(out1.raid!.mobs).toHaveLength(16);

    // Frame 2: boss moves slightly and loses HP; 2 mobs die, 1 mob spawns, 1 mob moves; telegraphs shrink to 2.
    const f2 = makePeakFrame();
    f2.raid!.tick = 4322;
    f2.raid!.boss.pos = v3(3.4, 0.8, -4.5);
    f2.raid!.boss.hp = 18_100;
    f2.raid!.mobs = f2.raid!.mobs.slice(2); // remove first 2
    f2.raid!.mobs[0]!.hp -= 85;
    f2.raid!.mobs[0]!.pos = v3(f2.raid!.mobs[0]!.pos.x + 0.5, 0.8, f2.raid!.mobs[0]!.pos.z);
    f2.raid!.mobs.push({
      id: 10_999,
      kind: 'oathHound',
      pos: v3(4.5, 0.8, 3.0),
      prevPos: v3(4.5, 0.8, 3.0),
      yaw: 0.5,
      hp: 380,
      maxHp: 380,
      shield: 0,
      stagger: 0,
      staggeredTicks: 0,
      attackTick: 0,
      targetUnitId: 2,
      alive: true,
    });
    f2.raid!.telegraphs = f2.raid!.telegraphs.slice(0, 2);

    const w2 = new ByteWriter();
    enc.write(w2, f2);
    const deltaBytes = w2.finish();

    expect(deltaBytes.length).toBeLessThan(keyBytes.length * 0.5);
    const out2 = dec.read(new ByteReader(deltaBytes));
    expect(out2.raid!.boss.hp).toBe(18_100);
    expect(out2.raid!.boss.pos.x).toBeCloseTo(3.4, 1);
    expect(out2.raid!.mobs).toHaveLength(15);
    expect(out2.raid!.mobs.some((m) => m.id === 10_000)).toBe(false);
    expect(out2.raid!.mobs.some((m) => m.id === 10_999 && m.kind === 'oathHound')).toBe(true);

    // Reconnect reset starts fresh cleanly.
    enc.reset();
    dec.reset();
    const w3 = new ByteWriter();
    enc.write(w3, f2);
    const out3 = dec.read(new ByteReader(w3.finish()));
    expect(out3.raid!.boss.hp).toBe(18_100);
    expect(out3.raid!.mobs).toHaveLength(15);
  });

  it('writes 0 extra bytes into SnapshotEncoder when raid frame is omitted, and round-trips when present', () => {
    const tables = new SnapshotTables();
    const enc = new SnapshotEncoder();
    const dec = new SnapshotDecoder();

    // Standard 5v5 snapshot without raid section -> 0 extra bytes, readRaid returns null!
    const units1 = [{ id: 1, hp: 100 }];
    tables.beginTick();
    const wPlain = new ByteWriter();
    enc.writeLists(wPlain, tables, [{ name: 'units', list: units1 }], 1);
    enc.writeEvents(wPlain, []);
    enc.writeRaid(wPlain, null);
    const plainBytes = wPlain.finish();

    const rPlain = new ByteReader(plainBytes);
    dec.readLists(rPlain);
    dec.readEvents(rPlain);
    expect(rPlain.remaining).toBe(0);
    expect(dec.readRaid(rPlain)).toBeNull();

    // Snapshot WITH raid section -> decodes cleanly right after events!
    const peak = makePeakFrame();
    const units2 = [{ id: 1, hp: 90 }];
    tables.beginTick();
    const wRaid = new ByteWriter();
    enc.writeLists(wRaid, tables, [{ name: 'units', list: units2 }], 1);
    enc.writeEvents(wRaid, []);
    enc.writeRaid(wRaid, peak);
    const raidBytes = wRaid.finish();

    const rRaid = new ByteReader(raidBytes);
    dec.readLists(rRaid);
    dec.readEvents(rRaid);
    const decoded = dec.readRaid(rRaid);
    expect(rRaid.remaining).toBe(0);
    expect(decoded).not.toBeNull();
    expect(decoded!.raid!.boss.hp).toBe(peak.raid!.boss.hp);
    expect(dec.raid!.raid!.mobs).toHaveLength(MAX_CONCURRENT_MOBS);
  });
});
