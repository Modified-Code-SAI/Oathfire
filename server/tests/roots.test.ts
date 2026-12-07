// What the match server is built from.
//
// The server runs the rules in `src/sim/` with its own code in `server/`, and nothing of the player's game. That is
// worth keeping true: the server is put up again whenever what it is built from changes (the `server` job in
// `.github/workflows/deploy.yml`), which ends the matches being played on it. While two of the yards it plays on sat
// in `src/client/match/`, that whole folder had to be watched, and a change to the game's own bookkeeping there put
// the server up again for nothing.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
/** What the server starts from, and what works out the bots' routes when its image is built. */
const ENTRIES = ['server/main.ts', 'server/bots/bake.ts'];
/** The folders the server's code may come from. */
const ROOTS = ['server/', 'src/sim/'];

/** The files a file brings in that are the project's own: `from './x'`, `import './x'` and `import('./x')`. Types alone bring nothing in. */
const broughtIn = (file: string): string[] => {
  const source = readFileSync(file, 'utf8');
  const found: string[] = [];
  const statements = /(?:^|\n)\s*(import|export)\s+(type\s+)?[^;'"]*?from\s+['"](\.[^'"]+)['"]|(?:^|\n)\s*import\s+['"](\.[^'"]+)['"]|import\(\s*['"](\.[^'"]+)['"]\s*\)/g;
  for (const m of source.matchAll(statements)) {
    if (m[2]) continue;
    const asked = resolve(dirname(file), (m[3] ?? m[4] ?? m[5])!);
    const at = [asked, `${asked}.ts`, `${asked}/index.ts`].find((p) => existsSync(p) && statSync(p).isFile());
    if (!at) throw new Error(`${relative(ROOT, file)} brings in ${m[3] ?? m[4] ?? m[5]}, which was not found`);
    found.push(at);
  }
  return found;
};

/** Every file the server's code reaches, from where it starts. */
const reached = (): string[] => {
  const seen = new Set<string>();
  const queue = ENTRIES.map((e) => resolve(ROOT, e));
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    queue.push(...broughtIn(file));
  }
  return [...seen].map((f) => relative(ROOT, f).replaceAll('\\', '/')).sort();
};

describe('what the match server is built from', () => {
  const files = reached();

  it('is its own code and the rules, and nothing of the game', () => {
    // The walk itself has to be working: the server is some dozens of files, the rules among them.
    expect(files.length).toBeGreaterThan(50);
    expect(files).toContain('src/sim/sim.ts');
    expect(files).toContain('server/match.ts');
    expect(files.filter((f) => !ROOTS.some((root) => f.startsWith(root)))).toEqual([]);
  });

  it('is none of the tests or the notes, which is why a change to those alone leaves the server up', () => {
    expect(files.filter((f) => f.startsWith('server/tests/') || f.endsWith('.test.ts') || f.endsWith('.md'))).toEqual([]);
    // The workflow leaves out exactly those when it asks what has changed, in each of the three places it asks.
    const workflow = readFileSync(resolve(ROOT, '.github/workflows/deploy.yml'), 'utf8');
    const apart = /apart=\(([^)\n]*(?:\)[^)\n]*)*)\)\n/.exec(workflow)?.[1] ?? '';
    expect([...apart.matchAll(/':\(exclude\)([^']+)'/g)].map((m) => m[1]).sort()).toEqual(['*.md', '*.test.ts', 'server/tests/']);
    expect(workflow.match(/-- \$paths "\$\{apart\[@\]\}"/g)).toHaveLength(3);
    expect(workflow.match(/-- \$paths(?! "\$\{apart\[@\]\}")/g)).toBeNull();
  });

  it('is what the server is put up again for, and what its image is given', () => {
    const workflow = readFileSync(resolve(ROOT, '.github/workflows/deploy.yml'), 'utf8');
    const watched = /paths='([^']+)'/.exec(workflow)?.[1]?.split(' ') ?? [];
    expect(watched.filter((p) => p.endsWith('/')).sort()).toEqual([...ROOTS].sort());
    const docker = readFileSync(resolve(ROOT, 'Dockerfile'), 'utf8');
    const copied = [...docker.matchAll(/^COPY\s+(\S+)\s+\S+$/gm)].map((m) => m[1]!).filter((p) => !p.includes('.'));
    expect(copied.map((p) => `${p}/`).sort()).toEqual([...ROOTS].sort());
    // What is sent to be built is no more than that either.
    const sent = readFileSync(resolve(ROOT, '.gcloudignore'), 'utf8').split('\n');
    expect(sent).toContain('!/server/');
    expect(sent).toContain('/src/*');
    expect(sent).toContain('!/src/sim/');
  });
});
