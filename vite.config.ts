import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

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

// `base: './'` keeps every asset path relative, so the same build works on
// GitHub Pages under /<repository>/ and from a local preview.
export default defineConfig({
  base: './',
  plugins: [rapierAsFile()],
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
  // one, so they are given room well past Vitest's five seconds. A test that hangs still fails.
  test: { testTimeout: 30_000 },
});
