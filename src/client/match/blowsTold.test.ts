import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../sim/types';
import { type BlowsHost, BlowsTold, heavy } from './blowsTold';
import type { Now } from './now';

/** A match of three: the player (unit 1, team 0), a team mate (2) and a foe (3), with calls written down. */
const setUp = (over: Partial<BlowsHost> = {}) => {
  const said: string[] = [];
  const note = (name: string) => (...args: unknown[]) => void said.push(`${name} ${JSON.stringify(args)}`);
  const unit = (id: number, team: number) => ({ id, team, hero: {}, shield: 0, pos: { x: id * 10, y: 0, z: 0 }, height: 1.8 });
  const units = [unit(1, 0), unit(2, 0), unit(3, 1)];
  const seats = units.map((u, index) => ({ index, unit: u, team: u.team, name: ['Ada', 'Bo', 'Cy'][index], hero: 'warrior', body: 'male', assists: 0 }));
  const me = seats[0]!;
  const session = {
    me,
    seats,
    creditTo: (id: number | null) => seats.find((s) => s.unit.id === id) ?? null,
    seatOf: (id: number) => seats.find((s) => s.unit.id === id) ?? null,
  };
  const sim = { tick: 600, barriers: [], unit: (id: number) => units.find((u) => u.id === id) };
  const now = { session, sim, hero: units[0] } as unknown as Now;
  let closing = false;
  let rumble = 0;
  let time = 10;
  const hud = new Proxy({}, { get: (_t, name: string) => note(`hud.${name}`) });
  const host: BlowsHost = {
    hud: hud as BlowsHost['hud'],
    impactHud: { mend: note('impactHud.mend'), tally: note('impactHud.tally'), eliminate: note('impactHud.eliminate') },
    fx: { strawBurst: note('fx.strawBurst'), heroFall: note('fx.heroFall') },
    replays: { fallen: note('replays.fallen'), stop: note('replays.stop') } as unknown as BlowsHost['replays'],
    guided: { hitFoe: note('guided.hitFoe') },
    dummies: null,
    get closing() { return closing; },
    get time() { return time; },
    byMe: (id) => session.creditTo(id) === me,
    backIn: () => 4,
    faceSpawn: note('faceSpawn'),
    rumble: (amount) => void (rumble += amount),
    ...over,
  };
  const told = new BlowsTold(now, host);
  return { told, said, me, setClosing: (x: boolean) => void (closing = x), setTime: (t: number) => void (time = t), rumble: () => rumble };
};

const hit = (source: number, target: number, amount: number, killed = false, ability = 'swing'): SimEvent =>
  ({ type: 'damage', source, target, amount, absorbed: 0, killed, ability }) as unknown as SimEvent;

describe('what the player is told of blows', () => {
  it("marks the player's own hits, with a number over the foe and a tick in the hands", () => {
    const { told, said, rumble } = setUp();
    told.handle(hit(1, 3, 120), true);
    expect(said).toEqual(['guided.hitFoe []', 'hud.hit [false,120,"body"]', `hud.damageNumber [3,120,{"x":30,"y":2.5,"z":0},false,false]`]);
    expect(rumble()).toBeCloseTo(0.04);
  });

  it('tells the player who brought them down, with the blows that did it, and starts the replay', () => {
    const { told, said } = setUp();
    told.handle(hit(3, 1, 300), false);
    told.handle(hit(3, 1, 500, true, 'cleave'), false);
    said.length = 0;
    told.handle({ type: 'death', unit: 1, killer: 3, pos: { x: 0, y: 0, z: 0 } } as unknown as SimEvent, false);
    expect(said[0]).toMatch(/^hud\.feed \[\{"name":"Cy".*"friend":false.*\},\{"name":"Ada".*\},"cleave",true\]$/);
    expect(said[1]).toBe('hud.setFallen [4]');
    expect(said[2]).toMatch(/^hud\.fallenAccount \[\{"name":"Cy".*"cleave",\[\{"who":\{"name":"Cy".*"total":800/);
    expect(said[3]).toMatch(/^replays\.fallen /);
  });

  it('says an assist with the name of the foe who fell last', () => {
    const { told, said, me } = setUp();
    told.handle({ type: 'death', unit: 3, killer: 2, pos: { x: 0, y: 0, z: 0 } } as unknown as SimEvent, false);
    said.length = 0;
    told.watchAssists();
    expect(said).toEqual([]);
    me.assists = 1;
    told.watchAssists();
    told.watchAssists();
    expect(said).toEqual(['impactHud.eliminate ["Cy",{"assist":true,"credits":150}]']);
    told.reset();
    me.assists = 2;
    told.watchAssists();
    expect(said).toHaveLength(1);
  });

  it('says "no one in your sights" at most every second and a half', () => {
    const { told, said, setTime } = setUp();
    const none = { type: 'noTarget', unit: 1, ability: 'x' } as unknown as SimEvent;
    told.handle(none, true);
    setTime(11);
    told.handle(none, true);
    setTime(11.6);
    told.handle(none, true);
    expect(said.filter((s) => s.startsWith('hud.notice'))).toHaveLength(2);
  });

  it('stops the replay when the player is back, unless the match is closing', () => {
    const { told, said, setClosing } = setUp();
    const back = { type: 'respawn', unit: 1 } as unknown as SimEvent;
    told.handle(back, false);
    expect(said).toEqual(['hud.setFallen [null]', 'faceSpawn []', 'replays.stop []']);
    said.length = 0;
    setClosing(true);
    told.handle(back, false);
    expect(said).toEqual(['hud.setFallen [null]', 'faceSpawn []']);
  });

  it('knows the blows heavy enough to shake the ground', () => {
    const burst = (ability: string) => ({ type: 'burst', ability, hits: 0, pos: { x: 0, y: 0, z: 0 } }) as unknown as Extract<SimEvent, { type: 'burst' }>;
    expect(['avalanche', 'ossuaryGiant', 'vaultingRush'].every((a) => heavy(burst(a)))).toBe(true);
    expect(heavy(burst('sparkBurst'))).toBe(false);
    expect(heavy({ type: 'meteorImpact', pos: { x: 0, y: 0, z: 0 } } as unknown as Extract<SimEvent, { type: 'meteorImpact' }>)).toBe(true);
  });

  it('forwards crit and shield-break metadata, ultimate killfeed badges, and assist ticker entries', () => {
    const extra: string[] = [];
    const note = (name: string) => (...args: unknown[]) => void extra.push(`${name} ${JSON.stringify(args)}`);
    const { told, said, me } = setUp({
      impactHud: {
        mend: note('impactHud.mend'),
        tally: note('impactHud.tally'),
        eliminate: note('impactHud.eliminate'),
        shieldBreak: note('impactHud.shieldBreak'),
      },
    });
    // Heavy crit (>= 450) with shield break (absorbed > 0 and target shield <= 0).
    told.handle({ type: 'damage', source: 1, target: 3, amount: 520, absorbed: 200, killed: false, ability: 'cinderfall' } as unknown as SimEvent, true);
    expect(said.some((s) => s === 'hud.hit [false,520,"body",{"crit":true,"shieldBreak":true}]')).toBe(true);
    expect(extra).toContain('impactHud.shieldBreak []');

    // Ultimate kill marks killfeed entry with { ult: true }.
    said.length = 0;
    told.handle({ type: 'damage', source: 1, target: 3, amount: 400, absorbed: 0, killed: true, ability: 'cinderfall' } as unknown as SimEvent, true);
    told.handle({ type: 'death', unit: 3, killer: 1, pos: { x: 0, y: 0, z: 0 } } as unknown as SimEvent, false);
    expect(said.some((s) => s.includes('"cinderfall",true,{"ult":true}'))).toBe(true);

    // Assist forwards to impactHud.eliminate with { assist: true, credits: 150 }.
    me.assists = 1;
    told.watchAssists();
    expect(extra).toContain('impactHud.eliminate ["Cy",{"assist":true,"credits":150}]');
  });
});
