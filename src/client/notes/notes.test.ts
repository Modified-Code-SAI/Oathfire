// The page's notes to the match server (notes.ts): each kind of fault once, only so many, only from a person who
// leaves notes on, and never anything that would break the page itself.

import { describe, expect, it } from 'vitest';
import { FAULTS_PER_PAGE, Notes, type NotesOptions, plainStack } from './notes';

const make = (over: Partial<NotesOptions> = {}) => {
  const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
  let allowed = true;
  const notes = new Notes({
    server: 'https://match.example',
    allowed: () => allowed,
    about: () => ({ quality: 'low', mode: 'online/skirmish' }),
    send: (url, body) => sent.push({ url, body: JSON.parse(body) as Record<string, unknown> }),
    seconds: () => 12.4,
    ...over,
  });
  return { notes, sent, allow: (on: boolean) => (allowed = on) };
};

const fault = (message: string, line = 'at frame (https://modified-code-sai.github.io/Oathfire/assets/main-AbC.js:1:2)'): Error => {
  const error = new Error(message);
  error.stack = `Error: ${message}\n    ${line}`;
  return error;
};

describe("the page's notes", () => {
  it('sends a fault to the server, with the site taken off its stack', () => {
    const { notes, sent } = make();
    notes.fault(fault('the frame broke'), 'frame');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe('https://match.example/note');
    expect(sent[0]!.body).toMatchObject({ t: 'fault', message: 'Error: the frame broke', where: 'frame', quality: 'low', mode: 'online/skirmish', seconds: 12 });
    expect(sent[0]!.body.stack).toBe('Error: the frame broke\n    at frame (assets/main-AbC.js:1:2)');
    expect(JSON.stringify(sent[0]!.body)).not.toContain('github.io');
  });

  it('sends each kind of fault once, and only so many in all', () => {
    const { notes, sent } = make();
    for (let i = 0; i < 3; i++) notes.fault(fault('the same'), 'frame');
    expect(sent).toHaveLength(1);
    for (let i = 0; i < 20; i++) notes.fault(fault(`fault ${i}`), 'page');
    expect(sent).toHaveLength(FAULTS_PER_PAGE);
  });

  it('sends nothing with notes turned off, with no server, or from a robot', () => {
    const off = make();
    off.allow(false);
    off.notes.fault(fault('a'), 'frame');
    expect(off.sent).toHaveLength(0);
    const nowhere = make({ server: null });
    nowhere.notes.fault(fault('a'), 'frame');
    expect(nowhere.sent).toHaveLength(0);
    const robot = make({ person: false });
    robot.notes.fault(fault('a'), 'frame');
    expect(robot.sent).toHaveLength(0);
  });

  it("leaves out what no change to the game could mend: an add-on's fault, or one that names nothing", () => {
    const { notes, sent } = make();
    notes.fault('Script error.', 'page');
    notes.fault(fault('add-on', 'at x (chrome-extension://abc/content.js:1:1)'), 'page');
    notes.fault('ResizeObserver loop completed with undelivered notifications.', 'page');
    expect(sent).toHaveLength(0);
  });

  it('sends how a match ran', () => {
    const { notes, sent } = make();
    notes.ran({ minutes: 8, fps: 58.5, slow: 0.02, startQuality: 'medium', chosen: false, gpu: 'ANGLE (Intel UHD 620)', screen: '1366x768@1' });
    expect(sent[0]!.body).toMatchObject({ t: 'ran', fps: 58.5, gpu: 'ANGLE (Intel UHD 620)', quality: 'low' });
  });

  it('never breaks the page itself', () => {
    const { notes } = make({ send: () => { throw new Error('no network'); }, about: () => { throw new Error('not ready'); } });
    expect(() => notes.fault(fault('a'), 'start')).not.toThrow();
  });

  it('takes the address off any of the game\'s scripts, wherever the site is', () => {
    expect(plainStack('at a (http://localhost:4173/assets/main-x.js:3:4)')).toBe('at a (assets/main-x.js:3:4)');
    expect(plainStack('a@https://example.org/game/assets/engine-y.js:9:1')).toBe('a@assets/engine-y.js:9:1');
  });
});
