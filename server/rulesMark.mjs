// The mark of the game's rules: a short fingerprint of every file in src/sim that the match server is built from.
//
// The page plays its own copy of the rules beside the server's, so that a hero moves the moment a key is pressed.
// A page and a server built from different rules would disagree about where everyone is, so each is stamped with
// this mark when it is built (vite.config.ts for the page, server/pack.mjs for the server), and the server seats
// nobody whose page carries another. The files counted are the ones whose change puts the server up again
// (.github/workflows/deploy.yml): everything in src/sim but its tests and notes. So whenever the mark changes, the
// server is put up again with it, before the page is published.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SIM = fileURLToPath(new URL('../src/sim/', import.meta.url));

/** Whether a file in the rules' folder is part of what the server is built from. */
const counts = (name) => !name.endsWith('.test.ts') && !name.endsWith('.md');

/** The mark of the rules in `root` (src/sim unless another folder is given): twelve hexadecimal letters. */
export const rulesMark = (root = SIM) => {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && counts(entry.name)) found.push(relative(root, path).split(sep).join('/'));
    }
  };
  walk(root);
  const hash = createHash('sha256');
  for (const name of found.sort()) hash.update(`${name}\0`).update(readFileSync(join(root, name))).update('\0');
  return hash.digest('hex').slice(0, 12);
};
