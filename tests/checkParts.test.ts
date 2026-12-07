// The parts the tests are run in before a publish.
//
// The check on every change runs the tests in a few parts side by side, each on a machine of its own (the `tests`
// job in `.github/workflows/deploy.yml`), so that the wait is for the slowest part and not for all of them. The
// parts must add up to every test: a test that is in none of them would stop being run, and nothing would say so.
// So every part but the last names folders, and the last is everything those folders do not hold. This keeps the
// two lists the same.

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const workflow = readFileSync(resolve(ROOT, '.github/workflows/deploy.yml'), 'utf8');
/** What each part hands to the test runner, in the order the workflow lists them. */
const parts = [...workflow.matchAll(/^ {10}- part: .+\n {12}files: (.+)$/gm)].map((m) => m[1]!.trim());

describe('the parts the tests are run in', () => {
  it('are read from the workflow, which runs each of them', () => {
    expect(parts.length).toBeGreaterThan(1);
    expect(workflow).toContain('run: npx vitest run ${{ matrix.files }}');
  });

  it('name whole folders that are there, in every part but the last', () => {
    for (const folders of parts.slice(0, -1)) {
      for (const folder of folders.split(' ')) {
        expect(folder).toMatch(/^[\w/]+\/$/);
        expect(existsSync(resolve(ROOT, folder)), folder).toBe(true);
      }
    }
  });

  it('end with a part that is everything the others do not name', () => {
    const named = parts.slice(0, -1).flatMap((folders) => folders.split(' '));
    const left = [...parts.at(-1)!.matchAll(/--exclude '([^']+)\*\*'/g)].map((m) => m[1]!);
    expect(left.sort()).toEqual(named.sort());
    // And nothing else is said in it that could leave a test out.
    expect(parts.at(-1)!.replace(/--exclude '[^']+\*\*'/g, '').trim()).toBe('');
  });

  it('share the sittings of the play-test robot between machines that together play all of them', () => {
    const halves = /^ {8}half: \[([\d, ]+)\]$/m.exec(workflow)?.[1]?.split(',').map((n) => Number(n.trim())) ?? [];
    const of = Number(/smoke\.cjs dist .*--part=\$\{\{ matrix\.half \}\}\/(\d+)/.exec(workflow)?.[1]);
    expect(halves.length).toBeGreaterThan(0);
    expect(halves).toEqual(Array.from({ length: of }, (_, i) => i + 1));
  });

  it('do not overlap: no named folder is inside another', () => {
    const named = parts.slice(0, -1).flatMap((folders) => folders.split(' '));
    for (const a of named) for (const b of named) if (a !== b) expect(a.startsWith(b), `${a} is inside ${b}`).toBe(false);
  });
});
