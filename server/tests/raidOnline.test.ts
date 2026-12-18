// Live in-memory multi-client Raid online tests for Protocol v4 (`raid` 1-5P Co-op Siege
// of the Ashen Crown and `raidPvPvE` 3v3vBoss Crownfall):
// - Quick Play & Private Room Codes with bot backfill (5 Co-op / 3v3 Crownfall)
// - Binary delta snapshot syncing of Boss HP/Phase/Stagger, Mob spawns, Telegraphs, Hazards, and Boons
// - Authoritative BoonOffer / BoonPick handling and auto-draft for bots
// - Mid-boss player disconnect + key reconnect restoring full Raid keyframe state
// - End-to-end `TestNet` / `NetClient` compatibility on Protocol v4 snapshots

import { beforeAll, describe, expect, it } from 'vitest';
import { CRUCIBLE_LAYOUT } from '../../src/sim/maps/crucible';
import { DEFAULT_RAID_MAP, MAPS, isRaidGame, roomChoice } from '../../src/sim/net/arena';
import {
  type BoonOffer,
  MSG,
  PROTOCOL_VERSION,
  type RaidNews,
  type ServerText,
  readSnapshotHeader,
} from '../../src/sim/net/protocol';
import { RAID_WIRE_MAX_BYTES, type RaidWireFrame } from '../../src/sim/net/raidWire';
import { SnapshotDecoder } from '../../src/sim/net/snapshot';
import { ByteReader } from '../../src/sim/net/wire';
import { initPhysics } from '../../src/sim/physics';
import { RAID_TUNING } from '../../src/sim/raid/raidMode';
import { v3 } from '../../src/sim/vec';
import { Lobby } from '../lobby';
import type { Connection } from '../match';
import { TestNet, hello, seeded, welcomeOf } from './harness';

beforeAll(async () => {
  await initPhysics();
});

/** In-memory connection capturing both JSON control messages and binary Protocol v4 snapshots. */
interface BinaryWire extends Connection {
  texts: ServerText[];
  snapshots: Uint8Array[];
  decoder: SnapshotDecoder;
  latestRaid: RaidWireFrame | null;
  maxSnapshotBytes: number;
  closed: boolean;
}

const binaryWire = (): BinaryWire => {
  const decoder = new SnapshotDecoder();
  const w: BinaryWire = {
    texts: [],
    snapshots: [],
    decoder,
    latestRaid: null,
    maxSnapshotBytes: 0,
    closed: false,
    backlog: 0,
    send(data) {
      if (typeof data === 'string') {
        w.texts.push(JSON.parse(data) as ServerText);
        return;
      }
      w.snapshots.push(data);
      if (data.length > w.maxSnapshotBytes) w.maxSnapshotBytes = data.length;
      if (data.length > 0 && data[0] === MSG.SNAPSHOT) {
        const r = new ByteReader(data);
        r.u8();
        readSnapshotHeader(r);
        decoder.readLists(r);
        decoder.readEvents(r);
        w.latestRaid = decoder.readRaid(r);
      }
    },
    close() {
      w.closed = true;
    },
  };
  return w;
};

const boonOffersOf = (w: BinaryWire): BoonOffer[] =>
  w.texts.filter((t): t is BoonOffer => t.t === 'boonOffer');

const raidNewsOf = (w: BinaryWire): RaidNews[] =>
  w.texts.filter((t): t is RaidNews => t.t === 'raidNews');

describe('Protocol v4 Raid arena & lobby matchmaking', () => {
  it('registers Crucible, configures roomChoice for Co-op & Crownfall, and includes Crucible in botMaps', () => {
    expect(PROTOCOL_VERSION).toBe(4);
    expect(MAPS[DEFAULT_RAID_MAP]?.id).toBe('crucible');
    expect(isRaidGame('raid')).toBe(true);
    expect(isRaidGame('raidPvPvE')).toBe(true);
    expect(isRaidGame('emberRun')).toBe(false);

    expect(roomChoice('raid', null)).toEqual({ game: 'raid', map: 'crucible', perSide: 5, coop: true });
    expect(roomChoice('raidPvPvE', 'vowbridge')).toEqual({ game: 'raidPvPvE', map: 'crucible', perSide: 3, coop: false });

    const lobby = new Lobby({ rng: seeded(1) });
    expect(lobby.botMaps.some((m) => m.id === 'crucible')).toBe(true);
    lobby.dispose();
  });

  it('supports Quick Play and Private Room Codes for Co-op Raid (5 seats on team 0) and Crownfall (3v3), isolated from PvP Quick Play', () => {
    const lobby = new Lobby({ rng: seeded(12), match: { idleBots: true } });

    // Open a PvP quickplay room first -> Raid quickplay must NOT join it!
    const pvpWire = binaryWire();
    const pvp = lobby.enter(pvpWire, hello({ name: 'PvP', quick: true, game: 'emberRun', map: 'vowbridge' }))!;

    const r1Wire = binaryWire();
    const r1 = lobby.enter(r1Wire, hello({ name: 'Ada', quick: true, game: 'raid' }))!;
    expect(r1.match).not.toBe(pvp.match);
    expect(r1.match.game).toBe('raid');
    expect(r1.match.map.id).toBe('crucible');
    expect(r1.match.coop).toBe(true);
    expect(r1.match.seats).toHaveLength(5);
    expect(r1.match.seats.every((s) => s.team === 0)).toBe(true);
    expect(welcomeOf(r1Wire)!).toMatchObject({ v: PROTOCOL_VERSION, game: 'raid', map: 'crucible', coop: true });

    // Second Quick Play Co-op Raid player joins the same Co-op Raid room on team 0!
    const r2Wire = binaryWire();
    const r2 = lobby.enter(r2Wire, hello({ name: 'Ben', quick: true, game: 'raid' }))!;
    expect(r2.match).toBe(r1.match);
    expect(r2.player.seat.team).toBe(0);

    // Private Crownfall (3v3vBoss) room via code seats 3 per side (6 total) with bot backfill.
    const c1Wire = binaryWire();
    const c1 = lobby.enter(c1Wire, hello({ name: 'Cy', game: 'raidPvPvE' }))!;
    expect(c1.match.game).toBe('raidPvPvE');
    expect(c1.match.coop).toBe(false);
    expect(c1.match.seats).toHaveLength(6);
    expect(c1.match.seats.filter((s) => s.team === 0)).toHaveLength(3);
    expect(c1.match.seats.filter((s) => s.team === 1)).toHaveLength(3);

    // Friend joins Crownfall private room by code on team 1!
    const c2Wire = binaryWire();
    const c2 = lobby.enter(c2Wire, hello({ name: 'Di', room: c1.match.code, team: 1 }))!;
    expect(c2.match).toBe(c1.match);
    expect(c2.player.seat.team).toBe(1);

    lobby.dispose();
  });
});

describe('Live multi-client Co-op Raid & Crownfall sessions', () => {
  it('syncs Boss HP/Phase/Stagger, Mob spawns, Telegraphs, Boon picks, and mid-boss player reconnect in Co-op Raid', () => {
    const lobby = new Lobby({ rng: seeded(42), match: { idleBots: true } });
    const adaWire = binaryWire();
    const benWire = binaryWire();

    const ada = lobby.enter(adaWire, hello({ name: 'Ada', hero: 'pyromancer', game: 'raid' }))!;
    const room = ada.match;
    const ben = lobby.enter(benWire, hello({ name: 'Ben', hero: 'warrior', room: room.code }))!;
    expect(ben.match).toBe(room);

    // Step initial tick -> binary snapshot carries Raid stage ('seals') & initial guard mobs.
    room.step();
    expect(adaWire.latestRaid).not.toBeNull();
    expect(adaWire.latestRaid!.raid!.variant).toBe('coop');
    expect(adaWire.latestRaid!.raid!.stage).toBe('seals');
    expect(adaWire.latestRaid!.raid!.mobs.length).toBeGreaterThanOrEqual(4);
    expect(benWire.latestRaid!.raid!.stage).toBe('seals');

    // Clear the initial guard mobs around the Seals (testing applyDamageToMob + Thrall death pop telegraph),
    // then hold West & East Seals to trigger Boon Draft!
    for (const m of room.raid!.getMobs()) {
      room.raid!.applyDamageToMob(m.id, { amount: 9999, sourceUnitId: ada.player.seat.unit.id, sourceTeam: 0, ignoreShield: true });
    }
    room.seats[0]!.unit.pos = v3(CRUCIBLE_LAYOUT.sealWest.x, 0.05, CRUCIBLE_LAYOUT.sealWest.z);
    room.seats[1]!.unit.pos = v3(CRUCIBLE_LAYOUT.sealEast.x, 0.05, CRUCIBLE_LAYOUT.sealEast.z);
    for (let i = 0; i < RAID_TUNING.sealCaptureTicks + 25 && room.raidView()!.stage === 'seals'; i++) {
      room.step();
    }
    expect(room.raidView()!.stage).toBe('boonDraft');
    expect(boonOffersOf(adaWire)).toHaveLength(1);
    expect(boonOffersOf(benWire)).toHaveLength(1);

    const offered = boonOffersOf(adaWire)[0]!.choices;
    expect(offered).toHaveLength(3);

    // Authoritative BoonPick by both human players -> bots auto-draft and boss awakens!
    expect(room.boonPick(ada.player, offered[0]!)).toBe(true);
    expect(room.boonPick(ben.player, offered[1]!)).toBe(true);
    room.step();
    expect(room.raidView()!.stage).toBe('boss');
    expect(adaWire.latestRaid!.raid!.stage).toBe('boss');
    expect(adaWire.latestRaid!.heroes.find((h) => h.unitId === ada.player.seat.unit.id)?.boons).toContain(offered[0]);

    // Move squad onto Sanctum Throne, damage Boss into Phase 2, trigger Telegraph, and verify binary sync!
    room.seats[0]!.unit.pos = v3(0, CRUCIBLE_LAYOUT.throneY + 0.05, 6);
    room.seats[1]!.unit.pos = v3(3, CRUCIBLE_LAYOUT.throneY + 0.05, 6);
    const maxHp = room.raid!.getBoss().maxHp;
    room.raid!.applyDamageToBoss({
      amount: Math.round(maxHp * 0.40),
      sourceUnitId: ada.player.seat.unit.id,
      sourceTeam: 0,
    });
    room.step();
    expect(adaWire.latestRaid!.raid!.boss.phase).toBe(2);
    expect(adaWire.latestRaid!.raid!.boss.hp).toBe(room.raid!.getBoss().hp);
    expect(raidNewsOf(adaWire).some((n) => n.event.type === 'bossPhaseChange' && n.event.phase === 2)).toBe(true);

    // Force an active Boss Telegraph (Cataclysm Nova) + partial Stagger and verify sync.
    room.raid!.boss.forceAttack('cataclysmNova', room.seats[0]!.unit.pos);
    room.raid!.applyDamageToBoss({ amount: 250, stagger: 400, sourceUnitId: ada.player.seat.unit.id, sourceTeam: 0 });
    room.step();
    expect(adaWire.latestRaid!.raid!.boss.attack).toBe('cataclysmNova');
    expect(adaWire.latestRaid!.raid!.boss.stagger).toBeGreaterThan(0);
    expect(adaWire.latestRaid!.raid!.telegraphs.some((t) => t.kind === 'cataclysmNova')).toBe(true);

    // Mid-boss player disconnect + key reconnect!
    const benKey = welcomeOf(benWire)!.key!;
    room.drop(ben.player);
    room.step();
    const benRejoinWire = binaryWire();
    const rejoined = lobby.enter(benRejoinWire, hello({ name: 'Ben', room: room.code, key: benKey }))!;
    expect(rejoined.match).toBe(room);
    expect(rejoined.player.seat.index).toBe(ben.player.seat.index);
    room.step();

    // Reconnecting player gets a full fresh keyframe matching exact Boss HP, Phase, Stagger, Mobs, and Telegraphs!
    expect(benRejoinWire.latestRaid).not.toBeNull();
    expect(benRejoinWire.latestRaid!.raid!.stage).toBe('boss');
    expect(benRejoinWire.latestRaid!.raid!.boss.phase).toBe(2);
    expect(benRejoinWire.latestRaid!.raid!.boss.hp).toBe(room.raid!.getBoss().hp);
    expect(benRejoinWire.latestRaid!.raid!.boss.stagger).toBe(room.raid!.getBoss().stagger);
    expect(benRejoinWire.latestRaid!.raid!.telegraphs.some((t) => t.kind === 'cataclysmNova')).toBe(true);
    expect(benRejoinWire.latestRaid!.raid!.mobs.length).toBe(room.raid!.getMobs().length);

    // Every RaidWire section stays well inside packet budget.
    expect(adaWire.maxSnapshotBytes).toBeLessThan(RAID_WIRE_MAX_BYTES * 3);

    lobby.dispose();
  });

  it('runs a full multi-client PvPvE Crownfall (3v3vBoss) session from Seals through Boss kill to 15 s Extraction Victory', () => {
    const lobby = new Lobby({ rng: seeded(77), match: { idleBots: true } });
    const t0Wire = binaryWire();
    const t1Wire = binaryWire();

    const p0 = lobby.enter(t0Wire, hello({ name: 'Sunsworn', hero: 'templar', game: 'raidPvPvE', team: 0 }))!;
    const room = p0.match;
    const p1 = lobby.enter(t1Wire, hello({ name: 'Cinder', hero: 'rogue', room: room.code, team: 1 }))!;
    expect(p0.player.seat.team).toBe(0);
    expect(p1.player.seat.team).toBe(1);

    // Spawn & clear initial seal guard mobs so teams capture their Seals cleanly
    room.step();
    for (const m of room.raid!.getMobs()) {
      room.raid!.applyDamageToMob(m.id, { amount: 9999, sourceUnitId: p0.player.seat.unit.id, sourceTeam: 0, ignoreShield: true });
    }

    // Team 0 captures West Seal, Team 1 captures East Seal
    p0.player.seat.unit.pos = v3(CRUCIBLE_LAYOUT.sealWest.x, 0.05, CRUCIBLE_LAYOUT.sealWest.z);
    p1.player.seat.unit.pos = v3(CRUCIBLE_LAYOUT.sealEast.x, 0.05, CRUCIBLE_LAYOUT.sealEast.z);
    for (let i = 0; i < RAID_TUNING.sealCaptureTicks + 25 && room.raidView()!.stage === 'seals'; i++) {
      room.step();
    }
    expect(room.raidView()!.stage).toBe('boonDraft');
    expect(t0Wire.latestRaid!.raid!.crownRelicMult[0]).toBeCloseTo(1.15, 2);
    expect(t1Wire.latestRaid!.raid!.crownRelicMult[1]).toBeCloseTo(1.15, 2);

    // Both players pick boons -> boss stage
    const choices = boonOffersOf(t0Wire)[0]!.choices;
    expect(room.boonPick(p0.player, choices[0]!)).toBe(true);
    expect(room.boonPick(p1.player, choices[1]!)).toBe(true);
    room.step();
    expect(room.raidView()!.stage).toBe('boss');

    // Team 1 lands killing blow on Sovereign -> Extraction stage opens!
    room.raid!.boss.state.invulnTicks = 0;
    room.raid!.boss.state.shield = 0;
    room.raid!.boss.state.hp = 400;
    room.raid!.applyDamageToBoss({ amount: 1000, sourceUnitId: p1.player.seat.unit.id, sourceTeam: 1 });
    room.step();
    expect(room.raidView()!.stage).toBe('extraction');
    expect(t1Wire.latestRaid!.raid!.extraction.active).toBe(true);

    // Team 1 holds the central Extraction Beacon uncontested for 15 seconds -> Team 1 victory!
    p0.player.seat.unit.pos = v3(0, 0, 50);
    p1.player.seat.unit.pos = v3(CRUCIBLE_LAYOUT.extractionBeacon.x, CRUCIBLE_LAYOUT.extractionBeacon.y, CRUCIBLE_LAYOUT.extractionBeacon.z);
    for (let i = 0; i < RAID_TUNING.extractionHoldTicks + 10 && room.winner === null; i++) {
      room.step();
    }
    expect(room.winner).toBe(1);
    expect(t1Wire.latestRaid!.raid!.stage).toBe('victory');
    expect(t1Wire.latestRaid!.raid!.winner).toBe(1);
    expect(raidNewsOf(t1Wire).some((n) => n.event.type === 'raidEnded' && n.event.winner === 1)).toBe(true);

    lobby.dispose();
  });

  it('keeps NetClient and RemoteWorld cleanly connected on Protocol v4 Raid snapshots', async () => {
    const net = new TestNet({ game: 'raid', mapId: 'crucible', seatsPerTeam: 5, coop: true, idleBots: true });
    const ann = await net.join('Ann', { latencyMs: 50, jitterMs: 5 }, 60, 'pyromancer');
    net.run(1.0);
    expect(ann.client.game).toBe('raid');
    expect(ann.client.map.id).toBe('crucible');
    expect(ann.client.roster).toHaveLength(5);
    expect(ann.client.stats.stalled).toBe(false);
    expect(ann.client.stats.serverTick).toBeGreaterThan(20);
  });
});
