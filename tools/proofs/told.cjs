// Shows that moving the game's wiring between files changed nothing the player is told. It plays the same seeded
// sittings on a build (the practice yard and a match of every kind, the player's hero driven by a fixed script, with
// team calls, pings and emotes made at fixed moments) and writes down every call the game's wiring makes to the
// display, the sound, the music, the subtitles, the menu, the effects and the cards: for each method how many times
// it was called and a mark made from everything it was called with, and for the rarer ones the calls themselves.
// Run it on a build made before and one made after, and compare the two reports (tools/proofs/README.md):
//   node tools/proofs/told.cjs before-dist --out=before.json
//   node tools/proofs/told.cjs dist --out=after.json
//   node tools/proofs/told-diff.cjs before.json after.json [second-run-of-before.json]
// Run it twice on one build too: whatever differs there is the machine's doing and proves nothing.
// It needs Playwright and its Chromium, like the other robots (tools/robots/smoke.cjs).
// Each sitting's report has two tables: what was called while the sitting was made ready, on the machine's own clocks
// (callsBefore), and what was called in play, on the game's clock alone (calls).
// Nothing outside this machine is reached.
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const [folder = 'dist', ...rest] = process.argv.slice(2);
const args = Object.fromEntries(rest.map((a) => { const s = a.replace(/^--/, ''); const i = s.indexOf('='); return i < 0 ? [s, '1'] : [s.slice(0, i), s.slice(i + 1)]; }));
const root = path.resolve(folder);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.glb': 'model/gltf-binary', '.webm': 'video/webm', '.mp4': 'video/mp4', '.ktx2': 'image/ktx2' };

/** The built game, served from this machine on a port of its own. */
const serve = () => new Promise((resolve) => {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(root, p);
    if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404).end('not found'); return; }
      const type = TYPES[path.extname(file)] || 'application/octet-stream';
      const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
      if (range) {
        const a = Number(range[1]), b = range[2] ? Number(range[2]) : st.size - 1;
        res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${st.size}`, 'content-length': b - a + 1, 'accept-ranges': 'bytes' });
        fs.createReadStream(file, { start: a, end: b }).pipe(res);
      } else {
        res.writeHead(200, { 'content-type': type, 'content-length': st.size, 'accept-ranges': 'bytes' });
        fs.createReadStream(file).pipe(res);
      }
    });
  });
  server.listen(0, '127.0.0.1', () => resolve(server));
});
const SITTINGS = [
  { name: 'practice yard', config: { mode: 'practice', hero: 'pyromancer', body: 'female' }, ticks: 1500 },
  { name: 'skirmish', config: { mode: 'skirmish', game: 'skirmish', hero: 'templar', body: 'male' }, ticks: 3000 },
  { name: 'ember run on vowbridge', config: { mode: 'skirmish', game: 'emberRun', map: 'vowbridge', hero: 'warrior', body: 'male' }, ticks: 3600 },
  { name: 'stronghold on bellgarth', config: { mode: 'skirmish', game: 'stronghold', map: 'bellgarth', hero: 'necromancer', body: 'female' }, ticks: 3600 },
  { name: 'signal fires on fanewood', config: { mode: 'skirmish', game: 'signalFires', map: 'fanewood', hero: 'cleric', body: 'female' }, ticks: 3600 },
  { name: 'duel', config: { mode: 'skirmish', game: 'duel', hero: 'rogue', body: 'male' }, ticks: 2400 },
].filter((s) => !args.only || args.only.split(',').some((o) => s.name.startsWith(o)));

(async () => {
  if (!fs.existsSync(path.join(root, 'index.html'))) throw new Error(`No built game in ${root}. Run "npx vite build" first.`);
  const server = await serve();
  args.url ??= `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'] });
  const out = {};
  const errors = [];
  for (const sitting of SITTINGS) {
    const context = await browser.newContext({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.routeWebSocket(/.*/, (ws) => ws.close());
    page.on('pageerror', (e) => errors.push(`${sitting.name}: ${String(e.stack ?? e).split('\n').slice(0, 3).join(' | ')}`));
    // The same throws of the dice every time, and the same day.
    await page.addInitScript(() => {
      let s = 0x9e3779b9;
      Math.random = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
      // The dice are picked up again at fixed moments, so that what loaded first does not change what is thrown after.
      window.__reseed = (n) => { s = n >>> 0 || 1; };
      performance.setResourceTimingBufferSize(8000);
      try { localStorage.clear(); } catch { /* none */ }
    });
    await page.goto(`${args.url}/?debug&manual&menu&unlock=all&mode=practice&hero=pyromancer&quality=low`, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__oathfire, null, { timeout: 300000 });
    await page.mouse.click(320, 180);
    const t0 = Date.now();
    const report = await page.evaluate(async ({ config, ticks }) => {
      const o = window.__oathfire;
      // ---- the note-taker
      const round = (n) => (Number.isFinite(n) ? Math.round(n * 1e4) / 1e4 : String(n));
      const show = (v, depth) => {
        if (v === null || v === undefined) return v === null ? null : 'undefined';
        const t = typeof v;
        if (t === 'number') return round(v);
        if (t === 'string' || t === 'boolean') return v;
        if (t === 'function') return 'fn';
        if (v instanceof Element) return `<${v.tagName.toLowerCase()}.${v.className}>`;
        if (ArrayBuffer.isView(v)) return `${v.constructor.name}(${v.length})`;
        if (v.isObject3D) return `3d:${v.type}:${v.name}`;
        if (v.isVector3 || v.isEuler) return [round(v.x), round(v.y), round(v.z)];
        if (v.isColor) return `#${v.getHexString()}`;
        if (v instanceof Map || v instanceof Set) return depth <= 0 ? `${v.constructor.name}(${v.size})` : [...v].slice(0, 24).map((x) => show(x, depth - 1));
        if (Array.isArray(v)) return depth <= 0 ? `[${v.length}]` : v.slice(0, 24).map((x) => show(x, depth - 1));
        if (depth <= 0) return '{}';
        const outO = {};
        for (const k of Object.keys(v).sort().slice(0, 40)) outO[k] = show(v[k], depth - 1);
        return outO;
      };
      const marks = new Map();
      // The first so many differing calls of each method are written out in full; the mark covers them all.
      const KEPT = 60;
      const note = (name, argv) => {
        const text = JSON.stringify(argv.map((a) => show(a, 3)));
        let m = marks.get(name); if (!m) marks.set(name, (m = { n: 0, h: 2166136261 }));
        m.n++;
        const line = `${o.sim.tick}|${text}`;
        for (let i = 0; i < line.length; i++) { m.h ^= line.charCodeAt(i); m.h = Math.imul(m.h, 16777619) >>> 0; }
        if (m.last !== text && (m.said ??= []).length < KEPT) m.said.push(`${o.sim.tick} ${text.length > 240 ? text.slice(0, 240) + '…' : text}`);
        m.last = text;
      };
      const wrap = (label, target) => {
        const names = new Set();
        for (let p = target; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) for (const k of Object.getOwnPropertyNames(p)) { const d = Object.getOwnPropertyDescriptor(p, k); if (k !== 'constructor' && d && typeof d.value === 'function') names.add(k); }
        for (const k of names) { const f = target[k]; target[k] = function (...argv) { note(`${label}.${k}`, argv); return f.apply(this, argv); }; }
      };
      for (const label of ['hud', 'audio', 'music', 'subtitles', 'menu', 'fx', 'kit', 'guideCard', 'trialCard', 'stage', 'callsView', 'chatView', 'intro', 'medal', 'oaths']) wrap(label, o[label]);

      // Which of the effects' own methods the sitting reaches, where the build keeps them in parts: a count kept apart
      // from the marks, which changes nothing they do.
      const ran = {}, all = [];
      for (const part of ['b', 'shots', 'zones', 'barriers', 'summons', 'channels', 'trails', 'warrior', 'templar', 'pyromancer', 'necromancer', 'rogue', 'druid', 'cleric', 'shaman']) {
        const target = o.kit[part];
        if (!target || typeof target !== 'object' || target instanceof Map || target instanceof Set || Array.isArray(target) || target.isVector3) continue;
        for (let p = target; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) for (const k of Object.getOwnPropertyNames(p)) {
          const d = Object.getOwnPropertyDescriptor(p, k);
          if (k === 'constructor' || !d || typeof d.value !== 'function') continue;
          const name = `${part}.${k}`; all.push(name);
          const f = target[k]; target[k] = function (...argv) { ran[name] = (ran[name] ?? 0) + 1; return f.apply(this, argv); };
        }
      }

      // ---- the sitting
      const s = o.settings;
      Object.assign(s, { mode: config.mode, game: config.game ?? 'skirmish', map: config.map ?? s.map, hero: config.hero, body: config.body, difficulty: 'normal', ranked: false, gauntletOn: false, matchBots: false, duelSize: 1 });
      window.__reseed(0x51ed270b);
      await o.begin({ difficulty: 'normal', ...config });
      // The heroes' bodies are made afresh for each sitting.
      wrap('actors', o.actors);
      // Sound is given a moment to start, so that it is on from the first tick or off for the whole sitting.
      o.audio.start(); o.music.start();
      for (let i = 0; i < 50 && o.audio.state !== 'on'; i++) await new Promise((r) => setTimeout(r, 100));
      // And whatever was being fetched (recordings, pictures) is given time to arrive, so that the same is there each time.
      for (let quiet = 0, n = -1, i = 0; quiet < 15 && i < 300; i++) { const got = performance.getEntriesByType('resource').length; if (got === n) quiet++; else { quiet = 0; n = got; } await new Promise((r) => setTimeout(r, 100)); }
      await new Promise((r) => setTimeout(r, 500));
      const sound = o.audio.state;
      // From here on nothing waits its turn: the sitting is played in one go, so no timer, download or sound ending
      // comes in between. The clocks are the game's own, twelve ticks to a step: the page's, the day's and the sound's.
      let clock = 1e6;
      performance.now = () => clock;
      Date.now = () => 1.8e12 + clock;
      o.audio.now = () => 500 + (clock - 1e6) / 1000;
      // What was called until now ran on the machine's own clocks (the sound starting up, its self-check on a timer),
      // so it is kept apart: only what follows is the game's doing alone.
      const tableOf = () => { const table = {}; const events = {}; for (const [name, m] of [...marks].sort((a, b) => (a[0] < b[0] ? -1 : 1))) { table[name] = `${m.n} ${m.h.toString(16)}`; if (m.n <= 2000) events[name] = m.said; } return { table, events }; };
      const before = tableOf();
      marks.clear();
      window.__reseed(0x2545f491);
      o.play(); o.frames(2, 1 / 60);
      let opening = 0;
      while (o.intro.active && opening < 1800) {
        o.skip(29, 1 / 60); o.frames(1, 1 / 60); opening += 30; clock += 500;
        // One opening is cut short by the menu put up over it, and one is skipped as a key would skip it.
        if (opening === 60 && config.game === 'duel') { o.pause(); o.frames(1, 1 / 60); o.play(); }
        if (opening === 90 && config.game === 'signalFires') o.intro.skip();
      }
      let seed = 12345; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      const CALLS = ['group', 'push', 'heal', 'hold', 'ult', 'back', 'omw', 'thanks', 'hello'];
      const EMOTES = ['wave', 'cheer', 'dance', 'own', 'sit', 'bow'];
      for (let k = 0; k * 12 < ticks; k++) {
        // The dice are picked up afresh at each step, so that one throw more or fewer in a step changes nothing after it.
        window.__reseed(Math.imul(k + 1, 0x9e3779b1));
        const me = o.hero; const foes = o.sim.units.filter((u) => u.alive && u.team !== me.team);
        const aim = foes.length ? foes[Math.floor(rnd() * foes.length)] : null;
        let yaw = 0, pitch = 0;
        if (aim) { const dx = aim.pos.x - me.pos.x, dy = aim.pos.y + 1 - (me.pos.y + 1.6), dz = aim.pos.z - me.pos.z; yaw = Math.atan2(-dx, -dz); pitch = Math.atan2(dy, Math.sqrt(dx * dx + dz * dz)); }
        let buttons = 0; for (const bit of [1, 2, 4, 8, 16, 32]) if (rnd() < 0.3) buttons |= bit;
        o.cmd({ moveX: Math.round(rnd() * 2 - 1), moveZ: 1, yaw, pitch, buttons });
        if (k % 25 === 7) o.call(CALLS[(k / 25 | 0) % CALLS.length]);
        if (k % 25 === 13 && aim) o.call('enemy', { x: aim.pos.x, y: aim.pos.y, z: aim.pos.z }, aim.id);
        if (k % 25 === 19) o.call('here', { x: me.pos.x + 3, y: me.pos.y, z: me.pos.z - 4 });
        if (k % 40 === 23) { const mates = o.session.seats.filter((x) => x.team === o.session.me.team && x.index !== o.session.me.index); if (mates.length) o.teamCall(mates[(k / 40 | 0) % mates.length].index, CALLS[(k / 40 | 0) % CALLS.length], { charge: 60 }); }
        if (k % 60 === 31) o.emote(EMOTES[(k / 60 | 0) % EMOTES.length]);
        // The same through the player's own keys: a ping, the call wheel, the emote wheel.
        if (k % 25 === 3) o.input.onPing();
        if (k % 50 === 9) { o.input.onWheel(true, null); o.input.onWheel(false, { x: Math.round(100 * Math.cos(k)), y: Math.round(100 * Math.sin(k)) }); }
        // Oaths are set alight at fixed moments, since chance play seldom fills one: the player's, a foe's, a team mate's.
        if (k % 90 === 30 || k % 90 === 50 || k % 90 === 70) {
          const mine = o.session.me, seats = o.session.seats;
          const who = k % 90 === 30 ? mine : k % 90 === 50 ? seats.find((x) => x.team !== mine.team && x.unit.alive) : seats.find((x) => x.team === mine.team && x !== mine && x.unit.alive);
          const oath = who && o.oaths.states.get(who.index);
          if (oath) oath.meter = 100;
        }
        // The menu is put up once mid-sitting, and play goes on.
        if (k === 100) { o.pause(); o.frames(2, 1 / 60); o.play(); }
        if (k % 70 === 41) { o.input.onEmoteWheel(true, null); o.input.onEmoteWheel(false, { x: Math.round(90 * Math.cos(k / 7)), y: Math.round(90 * Math.sin(k / 7)) }); }
        // Mostly played on without drawing, which runs everything but the drawing itself; every fifth step is drawn.
        if (k % 5 === 0) { o.skip(11, 1 / 60); o.frames(1, 1 / 60); } else o.skip(12, 1 / 60);
        clock += 200;
      }
      o.cmd({});
      const { table, events } = tableOf();
      const words = { herald: document.querySelector('.herald')?.textContent ?? null, what: document.querySelector('.o-what')?.textContent ?? null, view: document.querySelector('[data-view]')?.dataset.view ?? null };
      return { sound, tick: o.sim.tick, units: o.sim.units.length, alive: o.sim.units.filter((u) => u.alive).length, heroAt: [round(o.hero.pos.x), round(o.hero.pos.y), round(o.hero.pos.z)], opening, words, calls: table, events, callsBefore: before.table, eventsBefore: before.events, cover: { all, ran } };
    }, sitting).catch((e) => ({ crash: String(e).slice(0, 400) }));
    out[sitting.name] = report;
    console.log(`${sitting.name}: ${((Date.now() - t0) / 1000).toFixed(0)} s, sound ${report.sound}, tick ${report.tick}, ${Object.keys(report.calls ?? {}).length} methods${report.crash ? ' CRASH ' + report.crash : ''}`);
    await context.close();
  }
  out.errors = errors;
  const cover = { all: {}, ran: {} };
  for (const report of Object.values(out)) { for (const name of report.cover?.all ?? []) cover.all[name] = true; for (const [name, n] of Object.entries(report.cover?.ran ?? {})) cover.ran[name] = (cover.ran[name] ?? 0) + n; delete report.cover; }
  if (Object.keys(cover.all).length) fs.writeFileSync((args.out ?? 'told.json').replace(/\.json$/, '') + '.cover.json', JSON.stringify({ methods: Object.keys(cover.all).length, ran: Object.keys(cover.ran).length, never: Object.keys(cover.all).filter((n) => !cover.ran[n]).sort(), counts: cover.ran }, null, 1));
  fs.writeFileSync(args.out ?? 'told.json', JSON.stringify(out, null, 1));
  console.log(errors.length ? `errors on the page:\n  ${errors.join('\n  ')}` : 'no errors on the page');
  await browser.close();
  server.close();
})().catch((e) => { console.error(e); process.exit(1); });
