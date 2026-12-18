// The check on the files the browser keeps between visits (src/client/cache/keep.ts), run on every change beside the
// play-test. It serves a built copy of the game the way the site's host does, where every file looks changed after
// each publish, and visits it twice in one browser with a publish in between that changes nothing. It fails if the
// second visit downloads the game again, if the worker stood between a first visit and the site before the game was
// ready, if any file handed to the page differs from the file in the build, if the game does not come up ready, or
// if the page throws an error.
//
//   npx vite build && node tools/robots/kept.cjs dist
//
// It needs Playwright and its Chromium, as tools/robots/smoke.cjs does.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('playwright-core'); }
const { chromium } = playwright;

const root = path.resolve(process.argv[2] ?? 'dist');
const BASE = '/Oathfire/';
const TYPES = { html: 'text/html; charset=utf-8', js: 'application/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', svg: 'image/svg+xml', wasm: 'application/wasm', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', mp3: 'audio/mpeg', webm: 'video/webm', glb: 'model/gltf-binary', woff2: 'font/woff2' };
const ZIPPED = new Set(['html', 'js', 'css', 'json', 'svg', 'wasm', 'glb']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The time of day, before each thing said, so that the check's log shows where its minutes go. */
const clock = () => new Date().toISOString().slice(11, 19);

/** The time of the last publish, which the host writes into every file's ETag, and what has been sent since the count was last read. */
let published = 1796600000;
let sent = { files: 0, bytes: 0 };

/** The built game, served as the site's host serves it: a short life in the browser's cache, and an ETag of the publish time and the file's size. */
const serve = () => new Promise((resolve) => {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const rel = url.pathname.startsWith(BASE) ? decodeURIComponent(url.pathname.slice(BASE.length)) || 'index.html' : null;
    const file = rel === null ? null : path.join(root, rel);
    if (!file || !file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' }); res.end('<!doctype html><title>Not found</title>'); return; }
    const size = fs.statSync(file).size;
    const ext = path.extname(file).slice(1).toLowerCase();
    const etag = `"${published.toString(16)}-${size.toString(16)}"`;
    const head = { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'cache-control': 'max-age=600', 'last-modified': new Date(published * 1000).toUTCString(), etag, 'accept-ranges': 'bytes' };
    if ((req.headers['if-none-match'] ?? '').replace(/^W\//, '') === etag) { res.writeHead(304, head); res.end(); return; }
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    if (range) {
      const from = Number(range[1]), to = range[2] === '' ? size - 1 : Math.min(Number(range[2]), size - 1);
      if (from >= size) { res.writeHead(416, { 'content-range': `bytes */${size}` }); res.end(); return; }
      res.writeHead(206, { ...head, 'content-range': `bytes ${from}-${to}/${size}`, 'content-length': to - from + 1 });
      sent.files++; sent.bytes += to - from + 1;
      fs.createReadStream(file, { start: from, end: to }).pipe(res);
      return;
    }
    const zip = ZIPPED.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
    const body = zip ? zlib.gzipSync(fs.readFileSync(file), { level: 1 }) : fs.readFileSync(file);
    res.writeHead(200, { ...head, 'content-length': body.length, ...(zip ? { 'content-encoding': 'gzip', vary: 'Accept-Encoding' } : {}) });
    sent.files++; sent.bytes += body.length;
    res.end(body);
  });
  server.listen(0, '127.0.0.1', () => resolve(server));
});

(async () => {
  for (const needed of ['index.html', 'sw.js', 'files.json']) if (!fs.existsSync(path.join(root, needed))) { console.error(`${needed} is not in ${root}: build the game first.`); process.exit(1); }
  const server = await serve();
  console.log(`${clock()} the built game is being served`);
  const site = `http://127.0.0.1:${server.address().port}${BASE}`;
  // The game's picture is drawn in software, and nothing else is (see smoke.cjs): with everything drawn that way,
  // each file kept and each file compared below took about a second, and this check five minutes more.
  const launchArgs = ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'];
  const browser = await (async () => {
    const envChrome = process.env.CHROME_PATH;
    if (envChrome && fs.existsSync(envChrome)) return chromium.launch({ executablePath: envChrome, args: launchArgs });
    try { return await chromium.launch({ args: launchArgs }); } catch (err) {
      for (const exe of ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
        if (fs.existsSync(exe)) return chromium.launch({ executablePath: exe, args: launchArgs });
      }
      throw err;
    }
  })();
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const wrong = [];

  /** One visit: the game is opened, left until it is ready behind its title and has stopped fetching, and shut. */
  const visit = async (name) => {
    const page = await context.newPage();
    // The game's own files are all this check is about: nothing else is reached.
    await page.routeWebSocket(/.*/, (ws) => ws.close());
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setBlockedURLs', { urls: ['*run.app*', '*googleapis.com*', '*gstatic.com*', '*firebaseio.com*', '*firebaseapp.com*', '*.google.com*'] });
    const asked = new Set();
    let finished = 0, byWorker = 0;
    cdp.on('Network.requestWillBeSent', (e) => { if (e.request.url.startsWith(site)) asked.add(e.request.url); });
    cdp.on('Network.responseReceived', (e) => { if (e.response.fromServiceWorker) byWorker++; });
    cdp.on('Network.loadingFinished', () => finished++);
    page.on('pageerror', (e) => wrong.push(`${name}: the page threw ${String(e).slice(0, 300)}`));
    sent = { files: 0, bytes: 0 };
    await page.goto(site, { waitUntil: 'load', timeout: 120000 });
    await page.waitForFunction(() => document.querySelector('.menu.ready') !== null && document.querySelector('[data-view]')?.dataset.view === 'title', null, { timeout: 240000 }).catch(() => wrong.push(`${name}: the game did not come up ready behind its title`));
    const byWorkerBeforeReady = byWorker;
    // The worker is started once the game is ready, and told then what to keep of what the page has fetched.
    await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 120000, polling: 500 }).catch(() => wrong.push(`${name}: no worker took up the game's page`));
    for (let last = -1, quiet = 0, k = 0; k < 240 && quiet < 12; k++) { await sleep(500); if (finished === last) quiet++; else { quiet = 0; last = finished; } }
    const out = { name, files: sent.files, mb: +(sent.bytes / 1048576).toFixed(2), askedFor: asked.size, byWorkerBeforeReady, byWorker };
    console.log(`${clock()} ${JSON.stringify(out)}`);
    await page.close();
    return { asked, ...out };
  };
  /**
   * A small page in the game's folder, which the worker answers just as it answers the game. The questions are put
   * to it: the game's own page, drawing its title without a graphics card, is slow to answer any.
   */
  const beside = async () => {
    const page = await context.newPage();
    await page.goto(`${site}favicon.svg`, { waitUntil: 'load' });
    return page;
  };

  const first = await visit('first visit');
  // A first visit loads as it did before there was a worker: the worker is started only when the game is ready.
  if (first.byWorkerBeforeReady > 0) wrong.push(`first visit: the worker answered ${first.byWorkerBeforeReady} requests before the game was ready`);
  let side = await beside();
  if (!(await side.evaluate(() => !!navigator.serviceWorker?.controller))) wrong.push('first visit: no worker is running for the game\'s pages');
  // The worker keeps what the game fetched before it was running, a few seconds after it has started.
  let kept = 0;
  for (let same = 0, k = 0; k < 90 && (same < 6 || (kept === 0 && k < 30)); k++) {
    await sleep(1000);
    const now = await side.evaluate(async () => { let n = 0; for (const name of await caches.keys()) n += (await (await caches.open(name)).keys()).length; return n; });
    if (now === kept) same++; else { same = 0; kept = now; }
  }
  console.log(`${clock()} ${kept} files kept after the first visit.`);
  if (kept < 50) wrong.push(`first visit: only ${kept} files were kept`);
  await side.close();

  // A publish that changes nothing: to the browser every file now looks changed.
  published += 3600;
  const second = await visit('second visit, after a publish that changed nothing');
  // A second visit still fetches a little: the page itself, the list, and whatever this visit shows that the first
  // did not (the title's hero is drawn by lot, and the menu's music began before the worker did). Without the kept
  // files it fetches everything.
  if (second.mb > first.mb * 0.4) wrong.push(`the second visit downloaded ${second.mb} MB, the first ${first.mb} MB: the kept files were not used`);
  if (second.byWorkerBeforeReady === 0) wrong.push('second visit: the worker answered nothing before the game was ready');

  // Every file the game asked for, asked for again and compared with the build's.
  side = await beside();
  const sums = await side.evaluate(async (urls) => {
    const out = {};
    for (const url of urls) {
      try {
        const res = await fetch(url);
        const sum = await crypto.subtle.digest('SHA-256', await res.arrayBuffer());
        out[url] = res.status === 200 ? [...new Uint8Array(sum)].map((b) => b.toString(16).padStart(2, '0')).join('') : `status ${res.status}`;
      } catch (e) { out[url] = `failed: ${e}`; }
    }
    return out;
  }, [...second.asked].filter((url) => !url.includes('?') && url !== site));
  let compared = 0;
  for (const [url, sum] of Object.entries(sums)) {
    const file = path.join(root, decodeURIComponent(url.slice(site.length)));
    if (!fs.existsSync(file)) continue;
    compared++;
    if (sum !== crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')) wrong.push(`${url.slice(site.length)} as handed to the page is not the file in the build (${sum.slice(0, 24)})`);
  }
  if (compared < 50) wrong.push(`only ${compared} files were compared with the build`);
  console.log(`${clock()} ${compared} files handed to the page compared with the build.`);

  await browser.close();
  server.close();
  if (wrong.length) { console.error(`The kept files failed their check:\n  ${wrong.join('\n  ')}`); process.exit(1); }
  console.log('The kept files passed their check.');
})().catch((e) => { console.error(e); process.exit(1); });
