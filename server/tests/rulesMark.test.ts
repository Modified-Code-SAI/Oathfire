// The mark of the rules (server/rulesMark.mjs): the page and the server are each stamped with it when built, and the
// server seats nobody whose page carries another. It must change with the rules and with nothing else that leaves
// the server as it is, or every player would be told to reload for nothing.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { RULES_MARK, sameRules } from '../../src/sim/net/protocol';
import { rulesMark } from '../rulesMark.mjs';

describe('the mark of the rules', () => {
  const folder = mkdtempSync(join(tmpdir(), 'oathfire-rules-'));
  afterAll(() => rmSync(folder, { recursive: true, force: true }));
  const write = (name: string, text: string): void => {
    mkdirSync(join(folder, name, '..'), { recursive: true });
    writeFileSync(join(folder, name), text);
  };

  it('is put into what the build makes, as the mark of src/sim', () => {
    expect(RULES_MARK).toMatch(/^[0-9a-f]{12}$/);
    expect(RULES_MARK).toBe(rulesMark());
  });

  it('changes with a rule, wherever it is, and not with a test or a note', () => {
    write('data.ts', 'export const SPEED = 5;\n');
    write('net/wire.ts', 'export const BYTES = 2;\n');
    const before = rulesMark(folder);
    write('data.test.ts', 'it("is fast", () => {});\n');
    write('net/README.md', '# Notes\n');
    expect(rulesMark(folder)).toBe(before);
    write('net/wire.ts', 'export const BYTES = 4;\n');
    expect(rulesMark(folder)).not.toBe(before);
    write('net/wire.ts', 'export const BYTES = 2;\n');
    expect(rulesMark(folder)).toBe(before);
    write('bots/brain.ts', 'export const THINK = 1;\n');
    expect(rulesMark(folder)).not.toBe(before);
  });

  it('lets play together only rules that match, or where either side does not know its own', () => {
    expect(sameRules('abc', 'abc')).toBe(true);
    expect(sameRules('abc', 'abd')).toBe(false);
    expect(sameRules(null, 'abc')).toBe(true);
    expect(sameRules('abc', '')).toBe(true);
  });
});
