// The hosted server runs packed into one file (server/pack.mjs, run by the Dockerfile), not as the TypeScript the
// other tests run. So the packing itself is tried here: the packed file is made, started somewhere with none of the
// project's packages in reach, and asked for its status page.

import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { rulesMark } from '../rulesMark.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** A port nothing is listening on. */
const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => (address && typeof address === 'object' ? resolve(address.port) : reject(new Error('no port'))));
    });
  });

describe('the match server packed into one file', () => {
  const folder = mkdtempSync(join(tmpdir(), 'oathfire-packed-'));
  const packed = join(folder, 'main.mjs');
  let running: ChildProcess | null = null;

  afterAll(async () => {
    if (running && running.exitCode === null && running.signalCode === null) {
      const closed = new Promise<void>((resolve) => running?.once('close', () => resolve()));
      running.kill();
      await closed;
    }
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });

  it('starts by itself and answers', async () => {
    execFileSync(process.execPath, [join(ROOT, 'server/pack.mjs'), packed], { cwd: ROOT, stdio: 'pipe' });
    // The rules, `ws` and the physics engine are all inside: megabytes, not the few hundred kilobytes of the server's own code.
    expect(statSync(packed).size).toBeGreaterThan(3_000_000);

    const port = await freePort();
    let said = '';
    // Started in its own folder, outside the project, where no package can be found: everything it needs is in the file.
    running = spawn(process.execPath, [packed], { cwd: folder, env: { PATH: process.env.PATH, PORT: String(port), HOST: '127.0.0.1', ACCOUNTS: 'off' }, stdio: 'pipe' });
    running.stdout?.on('data', (chunk: Buffer) => (said += chunk.toString()));
    running.stderr?.on('data', (chunk: Buffer) => (said += chunk.toString()));
    const ended = new Promise<never>((_, reject) => running?.once('exit', (code) => reject(new Error(`the packed server stopped (${code}): ${said}`))));

    const answer = async (): Promise<{ game: string; protocol: number; rules?: string; rooms: unknown[] }> => {
      for (;;) {
        try {
          const response = await fetch(`http://127.0.0.1:${port}/`);
          return (await response.json()) as { game: string; protocol: number; rules?: string; rooms: unknown[] };
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
    };
    const status = await Promise.race([answer(), ended]);
    expect(status.game).toBe('Oathfire match server');
    expect(status.rooms).toEqual([]);
    // Stamped with the mark of the rules it was packed from, which every page's own must match.
    expect(status.rules).toBe(rulesMark());
    expect(said).toContain('Oathfire match server is up.');
  });
});
