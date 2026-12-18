import { beforeAll, describe, expect, it } from 'vitest';
import { type BoonId } from '../../sim/boons';
import { TICK_RATE } from '../../sim/data';
import { CRUCIBLE, CRUCIBLE_LAYOUT } from '../../sim/maps';
import { RaidMode } from '../../sim/modes';
import { PROTOCOL_VERSION, RULES_MARK, type Welcome, writeSnapshotHeader } from '../../sim/net/protocol';
import type { RaidWireFrame } from '../../sim/net/raidWire';
import { SnapshotEncoder, SnapshotTables } from '../../sim/net/snapshot';
import { entityLists } from '../../sim/net/state';
import { ByteWriter } from '../../sim/net/wire';
import { MapCollision, initPhysics } from '../../sim/physics';
import { Sim } from '../../sim/sim';
import { NO_INPUT } from '../../sim/types';
import { v3 } from '../../sim/vec';
import { NetClient } from '../net/client';
import type { Transport } from '../net/transport';
import { OnlineSession } from './online';
import { Session, type Sitting, placeOf } from './session';

beforeAll(async () => {
  await initPhysics();
});

class MockTransport implements Transport {
  onOpen: () => void = () => {};
  onMessage: (data: Uint8Array | string) => void = () => {};
  onClose: (reason: string) => void = () => {};
  readonly sent: Array<Uint8Array | string> = [];
  closed = false;

  send(data: Uint8Array | string): void {
    this.sent.push(data);
  }

  close(): void {
    this.closed = true;
  }
}

describe('Wave 3A local Session Raid, Crownfall, Hazards, and Gauntlet Boons', () => {
  it('resolves raid and raidPvPvE to The Ashen Crucible in placeOf()', () => {
    expect(placeOf({ mode: 'skirmish', game: 'raid' })).toBe(CRUCIBLE);
    expect(placeOf({ mode: 'skirmish', game: 'raidPvPvE' })).toBe(CRUCIBLE);
    expect(placeOf({ mode: 'practice', game: 'raid' }).id).not.toBe('crucible');
  });

  it('runs a 5-seat Co-op Raid locally with Sitting Raid/Hazard/Oath/Boon APIs', () => {
    const s = new Session({ mode: 'skirmish', game: 'raid', hero: 'warrior', body: 'male' }, 42);
    const sitting: Sitting = s;

    expect(s.map.id).toBe('crucible');
    expect(s.seats).toHaveLength(5);
    expect(s.seats.every((seat) => seat.team === 0)).toBe(true);
    expect(s.me.bot).toBeNull();
    expect(s.seats.filter((seat) => seat.bot !== null)).toHaveLength(4);

    // Sitting getters live from tick 0
    const rv0 = sitting.raidView();
    expect(rv0).not.toBeNull();
    expect(rv0?.variant).toBe('coop');
    expect(rv0?.stage).toBe('seals');
    expect(sitting.hazardSnapshot()?.mapId).toBe('crucible');
    expect(sitting.boonOffer()).toBeNull();

    // Oath state mirrors authoritative Sim.oath
    s.sim.oath.recordDefeat(s.me.unit.id, 7);
    s.step(NO_INPUT);
    expect(sitting.oathState(s.me.unit.id)).toEqual({ meter: 100, lit: true });

    // Stand all 5 heroes on West Seal then East Seal to advance cleanly into boonDraft
    const west = CRUCIBLE_LAYOUT.sealWest;
    for (const seat of s.seats) s.sim.teleport(seat.unit, v3(west.x, west.y + 0.1, west.z));
    for (let i = 0; i < TICK_RATE * 5 && s.raidView()?.seals[0]!.completed === false; i++) {
      s.step(NO_INPUT);
    }
    expect(s.raidView()?.seals[0]!.completed).toBe(true);

    const east = CRUCIBLE_LAYOUT.sealEast;
    for (const seat of s.seats) s.sim.teleport(seat.unit, v3(east.x, east.y + 0.1, east.z));
    for (let i = 0; i < TICK_RATE * 5 && s.raidView()?.stage === 'seals'; i++) {
      s.step(NO_INPUT);
    }

    expect(s.raidView()?.stage).toBe('boonDraft');
    const offer = sitting.boonOffer();
    expect(offer).not.toBeNull();
    expect(offer!.choices).toHaveLength(3);
    expect(offer!.deadlineSec).toBeGreaterThan(0);

    // Picking a boon applies it to the player's hero, auto-drafts bot allies, and opens the Sovereign stage
    const chosen: BoonId = offer!.choices[0]!;
    sitting.pickBoon(chosen);
    expect(s.sim.getBoons(s.me.unit.id)).toContain(chosen);
    expect(sitting.boonOffer()).toBeNull();
    expect(s.raidView()?.stage).toBe('boss');
  });

  it('seats 3v3 teams in Crownfall (raidPvPvE) and applies gauntletBoons while keeping practice hazard-free', () => {
    const pvpve = new Session({ mode: 'skirmish', game: 'raidPvPvE', hero: 'pyromancer', body: 'female' }, 77);
    expect(pvpve.map.id).toBe('crucible');
    expect(pvpve.seats).toHaveLength(6);
    expect(pvpve.seats.filter((seat) => seat.team === 0)).toHaveLength(3);
    expect(pvpve.seats.filter((seat) => seat.team === 1)).toHaveLength(3);
    expect(pvpve.raidView()?.variant).toBe('pvpve');

    const duel = new Session(
      {
        mode: 'skirmish',
        game: 'duel',
        hero: 'rogue',
        body: 'male',
        gauntlet: { bout: 2, foe: 'warrior', body: 'male' },
        gauntletBoons: ['aegisWard', 'pyreHaste'],
      },
      19,
    );
    expect(duel.sim.getBoons(duel.me.unit.id)).toEqual(['aegisWard', 'pyreHaste']);

    const practice = new Session({ mode: 'practice', hero: 'cleric', body: 'female' }, 3);
    expect(practice.hazardSnapshot()).toBeNull();
  });
});

describe('Wave 3A NetClient + OnlineSession Protocol v4 RaidWire and BoonPick wiring', () => {
  it('decodes Protocol v4 RaidWire snapshots, handles BoonOffer/RaidNews, and sends BoonPick', async () => {
    let clockMs = 1000;
    const transport = new MockTransport();
    const connectPromise = NetClient.connect({
      url: 'ws://mock/play',
      name: 'Ada',
      hero: 'templar',
      body: 'female',
      game: 'raid',
      map: 'crucible',
      transport,
      now: () => clockMs,
    });

    // Wait a microtask for initPhysics + onOpen registration
    await Promise.resolve();
    await Promise.resolve();
    transport.onOpen();

    // Build a real Sim + SnapshotEncoder + RaidMode on Crucible to emit an authentic Protocol v4 binary snapshot
    const col = new MapCollision(CRUCIBLE);
    const serverSim = new Sim(col, CRUCIBLE, { practice: false, hazards: true });
    const hero = serverSim.addHero('templar', 0, 0, { body: 'female' });
    const raid = new RaidMode({ variant: 'coop', humanCount: 1, seatCount: 1, seed: 55 });
    const encoder = new SnapshotEncoder();

    const welcome: Welcome = {
      t: 'welcome',
      v: PROTOCOL_VERSION,
      ...(RULES_MARK ? { rules: RULES_MARK } : {}),
      room: 'CRUC1',
      game: 'raid',
      map: 'crucible',
      bots: true,
      coop: true,
      seat: 0,
      tickRate: TICK_RATE,
      snapshotEvery: 1,
      practice: false,
      roster: [{ seat: 0, team: 0, unit: hero.id, hero: 'templar', body: 'female', name: 'Ada', bot: false }],
    };
    transport.onMessage(JSON.stringify(welcome));

    // Step server sim once and send snapshot #1 with Protocol v4 RaidWire section
    serverSim.step(new Map());
    raid.step([{ id: hero.id, seatIndex: 0, team: 0, pos: hero.pos, alive: true }], serverSim.tick);

    const raidFrame: RaidWireFrame = {
      raid: raid.getView(),
      hazardMask: 0x15, // wave 1, floodActive=true, anyHazardActive=true
      shrine: {
        active: true,
        status: 'open',
        owner: 0,
        progress: 0.5,
        contested: false,
        pos: CRUCIBLE_LAYOUT.boonDais,
        boonId: null,
      },
      heroes: [
        {
          unitId: hero.id,
          oathMeter: 87.5,
          oathLit: true,
          primer: 'radiance',
          boons: ['pyreHaste'],
        },
      ],
    };

    const tables = new SnapshotTables();
    const knownLists = new Set<string>();
    const w = new ByteWriter(2048);
    writeSnapshotHeader(w, { tick: 1, gap: 0, inputAge: 0, late: 0, unit: hero.id, ids: 0 });
    encoder.writeLists(w, tables, entityLists(serverSim, knownLists), hero.id);
    encoder.writeEvents(w, []);
    encoder.writeRaid(w, raidFrame);
    transport.onMessage(w.finish());

    const net = await connectPromise;
    const online = new OnlineSession({ mode: 'online', game: 'raid', map: 'crucible', hero: 'templar', body: 'female' }, net);
    const sitting: Sitting = online;

    expect(online.coop).toBe(true);
    expect(online.perSide).toBe(1);

    // Decoded Protocol v4 RaidWire state flows through RemoteWorld -> NetClient -> OnlineSession
    const rv = sitting.raidView();
    expect(rv).not.toBeNull();
    expect(rv?.variant).toBe('coop');
    expect(rv?.stage).toBe('seals');
    expect(rv?.boss.hp).toBe(raidFrame.raid!.boss.hp);

    const hSnap = sitting.hazardSnapshot();
    expect(hSnap).not.toBeNull();
    expect(hSnap?.mapId).toBe('crucible');
    expect(hSnap?.floodActive).toBe(true);
    expect(hSnap?.waveCount).toBe(1);
    expect(hSnap?.shrine.status).toBe('open');
    expect(hSnap?.shrine.progress).toBeCloseTo(0.5, 1);

    const oath = sitting.oathState(hero.id);
    expect(oath.lit).toBe(true);
    expect(oath.meter).toBeCloseTo(87.5, 0);

    // Server sends BoonOffer -> OnlineSession exposes boonOffer() -> pickBoon sends { t: 'boonPick', boon }
    transport.onMessage(
      JSON.stringify({
        t: 'boonOffer',
        choices: ['pyreHaste', 'aegisWard', 'sunderStrike'],
        deadlineSec: 12,
      }),
    );
    const offer = sitting.boonOffer();
    expect(offer).not.toBeNull();
    expect(offer?.choices).toEqual(['pyreHaste', 'aegisWard', 'sunderStrike']);
    expect(offer?.deadlineSec).toBeCloseTo(12, 1);

    sitting.pickBoon('aegisWard');
    expect(sitting.boonOffer()).toBeNull();
    const sentJson = transport.sent.filter((m): m is string => typeof m === 'string').map((s) => JSON.parse(s));
    expect(sentJson).toContainEqual({ t: 'boonPick', boon: 'aegisWard' });

    // Server sends RaidNews -> OnlineSession drains cleanly
    transport.onMessage(
      JSON.stringify({
        t: 'raidNews',
        event: { type: 'bossPhaseChange', phase: 2 },
      }),
    );
    expect(online.takeRaidNews()).toContainEqual({ type: 'bossPhaseChange', phase: 2 });

    net.close();
    col.dispose();
  });
});
