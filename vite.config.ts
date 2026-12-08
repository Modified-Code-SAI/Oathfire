import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { type FileList, LIST_NAME, MARK_LENGTH, WORKER_NAME } from './src/client/cache/keep.ts';
import { rulesMark } from './server/rulesMark.mjs';

/**
 * The physics engine as a file of its own, in the built game only.
 *
 * Rapier's browser package carries its 3 MB of WebAssembly inside its script, written out as text (base64).
 * That made two thirds of the game's script: 1.75 MB to download even zipped, sent again after every update of
 * the game because the script's name changes with any line of it, and then turned back into bytes before the
 * engine could start. Here the text is swapped for the address of the same bytes, which Rapier ships beside it
 * (`rapier_wasm3d_bg.wasm`, checked byte for byte below). The browser then fetches it alongside the script,
 * compiles it as it arrives, and keeps it between updates of the game, as its name changes only with Rapier's.
 * Rapier's own loader already takes an address in place of bytes. The tests and the match server run Rapier
 * as it comes.
 */
const rapierAsFile = (): Plugin => ({
  name: 'oathfire:rapier-as-file',
  apply: 'build',
  enforce: 'pre',
  async transform(code, id) {
    if (!/[\\/]@dimforge[\\/]rapier3d-compat[\\/]dist[\\/]rapier\.mjs$/.test(id)) return null;
    const inline = /[A-Za-z_$][\w$]*\.toByteArray\("([A-Za-z0-9+/=]{100000,})"\)\.buffer/.exec(code);
    if (!inline) this.error('Rapier no longer carries its WebAssembly as text where expected: see rapierAsFile in vite.config.ts.');
    const { readFile } = await import('node:fs/promises');
    const file = new URL('rapier_wasm3d_bg.wasm', `file://${id.replace(/\\/g, '/').replace(/^(?!\/)/, '/')}`);
    const shipped = await readFile(file);
    if (!shipped.equals(Buffer.from(inline[1]!, 'base64'))) this.error('Rapier\'s .wasm file differs from the one inside its script: see rapierAsFile in vite.config.ts.');
    return { code: code.replace(inline[0], 'new URL("./rapier_wasm3d_bg.wasm", import.meta.url)'), map: null };
  },
  // The engine is needed before anything can be played, so it is asked for beside the game's script. The page
  // carries only its address: the page's first script (src/client/boot/boot.ts) asks for it once it knows the
  // game can be played here, so a phone shown the touch notice does not download it for nothing.
  transformIndexHtml: {
    order: 'post',
    handler(html, ctx) {
      const wasm = Object.keys(ctx.bundle ?? {}).find((name) => /rapier_wasm3d_bg[^/]*\.wasm$/.test(name));
      if (!wasm) return html;
      return { html, tags: [{ tag: 'meta', attrs: { name: 'oathfire-engine', content: `./${wasm}` }, injectTo: 'head' }] };
    },
  },
});

/**
 * What the browser needs to keep the game's files from one visit to the next (src/client/cache/keep.ts says why).
 *
 * Once the game is built, the worker is packed into sw.js beside the page: a script of its own with nothing of the
 * game in it, since a browser runs such a worker apart from the page. Then every file of the built game is listed
 * in files.json with a mark made from its contents. The page, the list and the worker are left out of the list:
 * those three are always fetched from the site.
 */
const keptFiles = (): Plugin => {
  let out = 'dist';
  const walk = async (dir: string, under = ''): Promise<string[]> => {
    const found: string[] = [];
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = under ? `${under}/${entry.name}` : entry.name;
      if (entry.isDirectory()) found.push(...(await walk(join(dir, entry.name), path)));
      else found.push(path);
    }
    return found;
  };
  return {
    name: 'oathfire:kept-files',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      out = resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      // Nothing to list if the build fell over before it wrote the page.
      if (!existsSync(join(out, 'index.html'))) return;
      const { build } = await import('esbuild');
      await build({ entryPoints: ['src/client/cache/sw.ts'], outfile: join(out, WORKER_NAME), bundle: true, format: 'iife', target: 'es2022', minify: true, logLevel: 'warning' });
      const list: FileList = { v: 1, files: {} };
      for (const path of (await walk(out)).sort()) {
        if (path === 'index.html' || path === LIST_NAME || path === WORKER_NAME) continue;
        // The worker looks a file up by the address the page asks for, so a name is kept to letters that are
        // written the same in an address.
        if (!/^[A-Za-z0-9._/-]+$/.test(path)) this.error(`"${path}" has a letter in its name that is written differently in a web address: see keptFiles in vite.config.ts.`);
        list.files[path] = createHash('sha256').update(await readFile(join(out, path))).digest('hex').slice(0, MARK_LENGTH);
      }
      await writeFile(join(out, LIST_NAME), JSON.stringify(list));
    },
  };
};

// `base: './'` keeps every asset path relative, so the same build works on
// GitHub Pages under /<repository>/ and from a local preview.
export default defineConfig({
  base: './',
  plugins: [rapierAsFile(), keptFiles()],
  // The mark of the rules the page is built from, which the match server checks before seating anyone
  // (server/rulesMark.mjs). The server is packed with the same mark (server/pack.mjs).
  define: { __OATHFIRE_RULES__: JSON.stringify(rulesMark()) },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
    // Three and Rapier's script go in a file of their own. They change only when they are upgraded, so a player
    // coming back after an update of the game downloads the game's own code again (about 0.3 MB zipped), not
    // theirs as well.
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'engine', test: /[\\/]node_modules[\\/](three|@dimforge)[\\/]/ }] } } },
  },
  server: { host: '127.0.0.1', port: 5173 },
  preview: { host: '127.0.0.1', port: 4173 },
  // Several tests play out whole matches. They take seconds on a fast machine and longer on a busy shared
  // one: the slowest took 21 seconds on the machines that check each change, which differ by half as much again
  // from one run to the next. So every test is given room well past that, and far past Vitest's five seconds.
  // The limit is only there to end a test that hangs, which it still does.
  test: { testTimeout: 90_000 },
});
