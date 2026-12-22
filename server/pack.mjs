// Packs the match server into one file of plain JavaScript, with the rules, the `ws` package and the physics
// engine inside it:  node server/pack.mjs OUT.mjs
//
// The hosted server ran its TypeScript as it is, through tsx. That meant its image carried every package the
// project is developed with (the build tools, the test runner, the game's own packages: 450 MB of them), and each
// time the server woke it turned some eighty files into JavaScript before it could listen. Packed, the image is
// Node and this one file, which starts as it is. The `Dockerfile` runs this; `npm run server` still runs the
// TypeScript, for working on it.
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { rulesMark } from './rulesMark.mjs';

const out = process.argv[2];
if (!out) throw new Error('Say where to write the packed server:  node server/pack.mjs OUT.mjs');

await build({
  entryPoints: [fileURLToPath(new URL('./main.ts', import.meta.url))],
  outfile: out,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  // The mark of the rules the server is built from, which every page's own must match (server/rulesMark.mjs).
  define: { __OATHFIRE_RULES__: JSON.stringify(rulesMark()) },
  // `ws` is written with require(), which a module does not have by itself.
  banner: { js: "import { createRequire as __createRequire } from 'node:module';\nconst require = __createRequire(import.meta.url);" },
  logLevel: 'warning',
});
