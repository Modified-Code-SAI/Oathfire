// Faults and players' notes reach Google Cloud's list of errors (server/reports.ts): a player's page sends its notes
// to the match server, which takes them only from the game's own pages, only a few a minute, and only what a note
// should hold.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FaultNote, RanNote } from '../../src/sim/net/notes';
import { NOTE_PATH } from '../../src/sim/net/notes';
import { PROTOCOL_VERSION } from '../../src/sim/net/protocol';
import { type MatchServer, listen } from '../listen';
import { Lobby } from '../lobby';
import { NOTE_ALLOWANCE, type Reports, cloudReports } from '../reports';

const about = { build: 'main-AbC', browser: 'Mozilla/5.0', quality: 'low', mode: 'online/skirmish', seconds: 30 };
const PAGE = 'https://modified-code-sai.github.io';

describe('notes sent to the match server', () => {
  let server: MatchServer;
  let clock = 0;
  const got: { faults: FaultNote[]; ran: RanNote[]; server: string[] } = { faults: [], ran: [], server: [] };
  const reports: Reports = {
    serverFault: (what) => got.server.push(what),
    pageFault: (note) => got.faults.push(note),
    ran: (note) => got.ran.push(note),
  };
  beforeAll(async () => {
    server = await listen({ port: 0, host: '127.0.0.1', reports, nowMs: () => clock });
  });
  afterAll(async () => {
    await server.close();
  });
  const send = (body: unknown, origin: string | null = PAGE, from = '203.0.113.1'): Promise<Response> =>
    fetch(`http://127.0.0.1:${server.port}${NOTE_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain', 'x-forwarded-for': from, ...(origin ? { origin } : {}) },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });

  it("takes a fault from the game's own page and reports it", async () => {
    clock += NOTE_ALLOWANCE.windowMs;
    const res = await send({ t: 'fault', ...about, message: 'Error: the frame broke', stack: 'Error: the frame broke\n    at a (assets/main-AbC.js:1:2)', where: 'frame', name: 'Ann' });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe(PAGE);
    expect(got.faults.at(-1)).toMatchObject({ t: 'fault', message: 'Error: the frame broke', where: 'frame' });
    expect(got.faults.at(-1)).not.toHaveProperty('name');
  });

  it('takes how a match ran', async () => {
    clock += NOTE_ALLOWANCE.windowMs;
    const res = await send({ t: 'ran', ...about, minutes: 8, fps: 61, slow: 0, startQuality: 'medium', chosen: false, gpu: 'ANGLE', screen: '1920x1080@1' });
    expect(res.status).toBe(204);
    expect(got.ran.at(-1)).toMatchObject({ fps: 61, gpu: 'ANGLE' });
  });

  it("turns away another site's page, a page that names none, and what is not a note", async () => {
    clock += NOTE_ALLOWANCE.windowMs;
    const before = got.faults.length;
    expect((await send({ t: 'fault', ...about, message: 'x', stack: '', where: 'page' }, 'https://elsewhere.example')).status).toBe(403);
    expect((await send({ t: 'fault', ...about, message: 'x', stack: '', where: 'page' }, null)).status).toBe(403);
    expect((await send('not json')).status).toBe(400);
    expect((await send({ t: 'hello' })).status).toBe(400);
    expect((await send({ t: 'fault', ...about, message: 'x'.repeat(5000), stack: '', where: 'page' })).status).toBe(413);
    expect(got.faults.length).toBe(before);
  });

  it('takes only so many a minute from one address, and from everyone', async () => {
    clock += NOTE_ALLOWANCE.windowMs;
    const note = { t: 'ran', ...about, minutes: 2, fps: 30, slow: 0.5, startQuality: 'low', chosen: true, gpu: '', screen: '' };
    const statuses: number[] = [];
    for (let i = 0; i < NOTE_ALLOWANCE.perAddress + 2; i++) statuses.push((await send(note, PAGE, '198.51.100.7')).status);
    expect(statuses.filter((s) => s === 204)).toHaveLength(NOTE_ALLOWANCE.perAddress);
    expect(statuses.at(-1)).toBe(429);
    // Others are still heard, until everyone together has sent the most a minute takes.
    expect((await send(note, PAGE, '198.51.100.8')).status).toBe(204);
    for (let i = 0; i < NOTE_ALLOWANCE.everyone; i++) await send(note, PAGE, `192.0.2.${i}`);
    expect((await send(note, PAGE, '192.0.2.250')).status).toBe(429);
    // A minute on, they are heard again.
    clock += NOTE_ALLOWANCE.windowMs;
    expect((await send(note, PAGE, '198.51.100.7')).status).toBe(204);
  });
});

describe('reports as Google Cloud reads them', () => {
  const entries: Array<{ fields: Record<string, unknown>; error: boolean }> = [];
  const reports = cloudReports((fields, error) => entries.push({ fields, error }));

  it("marks the server's faults and the pages' as errors, each under its own name, with the stack first", () => {
    reports.serverFault('Room ABCDE broke and was closed', new Error('the rules broke'));
    reports.pageFault({ t: 'fault', ...about, message: 'TypeError: x is undefined', stack: 'TypeError: x is undefined\n    at a (assets/main-AbC.js:1:2)', where: 'frame' });
    const [own, page] = entries;
    expect(own!.error).toBe(true);
    expect(own!.fields['@type']).toContain('ReportedErrorEvent');
    expect(own!.fields.message).toMatch(/^Error: the rules broke\n\s+at /);
    expect(own!.fields.serviceContext).toMatchObject({ service: 'oathfire-match' });
    expect(page!.fields.message).toBe('TypeError: x is undefined\n    at a (assets/main-AbC.js:1:2)');
    expect(page!.fields.serviceContext).toEqual({ service: 'oathfire-page', version: 'main-AbC' });
  });

  it('writes how a match ran as a plain entry, labelled to be counted', () => {
    reports.ran({ t: 'ran', ...about, minutes: 8, fps: 61, slow: 0, startQuality: 'medium', chosen: false, gpu: 'ANGLE', screen: '' });
    const last = entries.at(-1)!;
    expect(last.error).toBe(false);
    expect(last.fields).toMatchObject({ severity: 'INFO', 'logging.googleapis.com/labels': { note: 'ran' }, ran: { fps: 61, gpu: 'ANGLE' } });
  });
});

describe('a room that breaks', () => {
  it('is reported as a fault, where the lobby is told how', () => {
    const faults: Array<{ what: string; error: unknown }> = [];
    const lobby = new Lobby({ match: { idleBots: true }, fault: (what, error) => faults.push({ what, error }) });
    const room = lobby.enter({ send: () => {}, close: () => {}, backlog: 0 }, { t: 'hello', v: PROTOCOL_VERSION, name: 'Ann', hero: 'templar', body: null, room: null });
    expect(room).not.toBeNull();
    room!.match.step = () => {
      throw new Error('the rules broke');
    };
    lobby.step();
    expect(faults).toHaveLength(1);
    expect(faults[0]!.what).toContain('broke and was closed');
    expect(String(faults[0]!.error)).toContain('the rules broke');
  });
});
