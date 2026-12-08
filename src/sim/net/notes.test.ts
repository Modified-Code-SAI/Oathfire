// A note from a player's page is cut down to what a note should hold before the server writes it anywhere.

import { describe, expect, it } from 'vitest';
import { cleanNote } from './notes';

const about = { build: 'main-AbC123', browser: 'Mozilla/5.0 Chrome/140', quality: 'medium', mode: 'online/skirmish', seconds: 91.6 };

describe('a note from a page', () => {
  it('keeps a fault, cut to length, and nothing it should not hold', () => {
    const note = cleanNote({ t: 'fault', ...about, message: 'x'.repeat(900), stack: 'at a (assets/main-AbC123.js:1:2)', where: 'frame', name: 'Ann', account: 'abc' });
    expect(note).toEqual({ t: 'fault', ...about, seconds: 92, message: 'x'.repeat(400), stack: 'at a (assets/main-AbC123.js:1:2)', where: 'frame' });
  });

  it('keeps how a match ran, with its numbers held to sense', () => {
    const note = cleanNote({ t: 'ran', ...about, minutes: 8.04, fps: 1e9, slow: -3, startQuality: 'high', chosen: true, gpu: 'ANGLE (NVIDIA)', screen: '1920x1080@1' });
    expect(note).toEqual({ t: 'ran', ...about, seconds: 92, minutes: 8, fps: 1000, slow: 0, startQuality: 'high', chosen: true, gpu: 'ANGLE (NVIDIA)', screen: '1920x1080@1' });
  });

  it('turns away anything else', () => {
    expect(cleanNote(null)).toBeNull();
    expect(cleanNote([])).toBeNull();
    expect(cleanNote({ t: 'hello' })).toBeNull();
    expect(cleanNote({ t: 'fault', ...about, message: '' })).toBeNull();
    expect(cleanNote({ t: 'fault', ...about, message: 42 })).toBeNull();
  });
});
