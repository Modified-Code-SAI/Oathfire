// The short check every change gets before it can go live. It opens a built copy of the game in a browser with no
// window, plays a little of every kind of match against bots, as each of the eight heroes and on every map, and
// then lets the game run by itself for a moment. It fails if the page throws an error, writes one to the console,
// asks for a file that is not there, stops the match's clock, or draws an empty picture. The last match played is
// drawn once more at the lightest picture quality, which must draw fewer dots and still a whole picture.
//
//   npx vite build && node tools/robots/smoke.cjs dist [--out=folder for pictures] [--only=3] [--part=1/2]
//
// --part=1/2 plays every second sitting and --part=2/2 the others, so that two machines can share the check.
//
// It needs Playwright and its Chromium, which are not among the game's own packages:
//   npm install --no-save playwright && npx playwright install chromium
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('playwright-core'); }
const { chromium } = playwright;

const [folder = 'dist', ...rest] = process.argv.slice(2);
const args = Object.fromEntries(rest.map((a) => { const s = a.replace(/^--/, ''); const i = s.indexOf('='); return i < 0 ? [s, '1'] : [s.slice(0, i), s.slice(i + 1)]; }));
const root = path.resolve(folder);

/** Every hero once, every map once, every kind of match against bots once (including Ashen Crown Raid), and both bodies. */
const SITTINGS = [
  { mode: 'practice', hero: 'pyromancer', body: 'male' },
  { mode: 'skirmish', game: 'skirmish', hero: 'rogue', body: 'female' },
  { mode: 'skirmish', game: 'emberRun', map: 'vowbridge', hero: 'shaman', body: 'male' },
  { mode: 'skirmish', game: 'stronghold', map: 'hewnhollow', hero: 'druid', body: 'female' },
  { mode: 'skirmish', game: 'signalFires', map: 'fanewood', hero: 'warrior', body: 'male' },
  { mode: 'skirmish', game: 'emberRun', map: 'harrowmill', hero: 'templar', body: 'female' },
  { mode: 'skirmish', game: 'stronghold', map: 'bellgarth', hero: 'necromancer', body: 'male' },
  { mode: 'skirmish', game: 'duel', hero: 'cleric', body: 'female' },
  { mode: 'skirmish', game: 'raid', map: 'crucible', hero: 'templar', body: 'male' },
];
/** How long each is played for, in ticks of the match's clock (60 to a second), and the least it must show. */
const TICKS = 900;
const LEAST = { units: 2, shapes: 40, colours: 24 };

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.glb': 'model/gltf-binary', '.webm': 'video/webm', '.mp4': 'video/mp4', '.ktx2': 'image/ktx2' };

const LAUNCH_ARGS = ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'];

/** Launches Playwright Chromium, falling back to system Chrome/Chromium when bundled binaries are absent. */
const launchBrowser = async () => {
  const envChrome = process.env.CHROME_PATH;
  if (envChrome && fs.existsSync(envChrome)) return chromium.launch({ executablePath: envChrome, args: LAUNCH_ARGS });
  try {
    return await chromium.launch({ args: LAUNCH_ARGS });
  } catch (err) {
    for (const exe of ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
      if (fs.existsSync(exe)) return chromium.launch({ executablePath: exe, args: LAUNCH_ARGS });
    }
    throw err;
  }
};

/** True when a 404 is an expected pending Colab Raid GLB (procedural PBR fallback active). */
const isPendingColabGlb = (urlPath) => {
  const m = /^\/assets\/raid\/([a-z0-9_]+\.glb)(?:\?.*)?$/i.exec(urlPath);
  return Boolean(m && !fs.existsSync(path.join(root, 'assets', 'raid', m[1])));
};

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

const clock = () => new Date().toISOString().slice(11, 19);

(async () => {
  if (!fs.existsSync(path.join(root, 'index.html'))) throw new Error(`No built game in ${root}. Run "npx vite build" first.`);
  if (args.out) fs.mkdirSync(args.out, { recursive: true });
  const server = await serve();
  const home = `http://127.0.0.1:${server.address().port}`;
  // No graphics card is needed: the browser draws the game's picture in software. It is not told to draw everything
  // else that way as well (--use-angle=swiftshader), which costs several times the processor for the same picture.
  const browser = await launchBrowser();
  const wrong = [];
  const outside = new Set();

  /** Attaches network/console error guards to a page. Nothing outside this machine is fetched. */
  const watchPage = async (page, what) => {
    await page.route((url) => !url.href.startsWith(home), (route) => { outside.add(new URL(route.request().url()).host); return route.abort(); });
    page.on('pageerror', (e) => wrong.push(`${what}: the page threw an error: ${String(e.stack ?? e).split('\n').slice(0, 4).join(' | ')}`));
    page.on('response', (r) => {
      if (r.status() < 400) return;
      const rel = r.url().slice(home.length);
      if (r.status() === 404 && isPendingColabGlb(rel)) return;
      wrong.push(`${what}: ${r.status()} for ${rel}`);
    });
    page.on('requestfailed', (r) => {
      const why = r.failure()?.errorText ?? '';
      const rel = r.url().slice(home.length);
      if (r.url().startsWith(home) && !/ERR_ABORTED/.test(why) && !isPendingColabGlb(rel)) wrong.push(`${what}: ${rel} did not arrive (${why})`);
    });
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const from = m.location().url ?? '';
      // What is kept from being fetched outside this machine complains in the console, and is no fault of the game's.
      if (from && !from.startsWith(home)) return;
      if (from && isPendingColabGlb(from.slice(home.length)) && /404/.test(m.text())) return;
      wrong.push(`${what}: an error in the console: ${m.text().slice(0, 300)}`);
    });
  };

  /** A page of the game that notes everything that goes wrong on it. Nothing outside this machine is fetched. */
  const open = async (query, what) => {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });
    await watchPage(page, what);
    await page.goto(`${home}/?${query}`, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__oathfire, null, { timeout: 300000 });
    return page;
  };

  // The title, with the robot turning the crank one frame at a time.
  let page = await open('debug&manual&menu&unlock=all&mode=practice&hero=pyromancer&quality=low', 'the title');
  console.log(`${clock()} the title is up`);
  await page.mouse.click(160, 90);

  const only = args.only === undefined ? null : Number(args.only);
  const [part, parts] = (args.part ?? '1/1').split('/').map(Number);
  if (!Number.isInteger(part) || !Number.isInteger(parts) || part < 1 || part > parts) throw new Error(`--part=${args.part} is not one part of several, like 1/2.`);
  for (const [number, sitting] of SITTINGS.entries()) {
    if (only !== null && only !== number) continue;
    if (number % parts !== part - 1) continue;
    const name = `${sitting.game ?? sitting.mode}${sitting.map ? ` on ${sitting.map}` : ''} as the ${sitting.hero}`;
    const before = wrong.length;
    const got = await page.evaluate(async ({ sitting, ticks }) => {
      const o = window.__oathfire;
      await o.begin(sitting);
      o.play();
      // A match against bots opens with a sweep over the map and the two teams lined up. A little of it is drawn,
      // and the rest is let run to its end.
      let opening = 0;
      if (o.intro.active) o.frames(2, 1 / 60);
      for (; o.intro.active && opening < 1800; opening += 30) o.skip(30, 1 / 60);
      const from = o.sim.tick;
      // Walks forward, turning as it goes, and presses each button in turn: fire, the other fire, jump, the two
      // abilities and the ultimate.
      const PRESSES = [1, 2, 4, 8, 16, 32, 1, 0];
      for (let done = 0, step = 0; done < ticks; done += 30, step++) {
        o.cmd({ moveZ: 1, moveX: step % 4 === 3 ? 1 : 0, yaw: step * 0.35, pitch: 0, buttons: PRESSES[step % PRESSES.length] });
        o.skip(30, 1 / 60);
      }
      o.cmd({});
      o.frames(4, 1 / 60);
      // The picture just drawn, made small, and how many different colours are in it.
      const small = document.createElement('canvas');
      small.width = 64; small.height = 36;
      const pen = small.getContext('2d');
      pen.drawImage(o.gfx.renderer.domElement, 0, 0, 64, 36);
      const dots = pen.getImageData(0, 0, 64, 36).data;
      const colours = new Set();
      for (let i = 0; i < dots.length; i += 4) colours.add(((dots[i] >> 3) << 10) | ((dots[i + 1] >> 3) << 5) | (dots[i + 2] >> 3));
      let shapes = 0;
      o.gfx.scene.traverseVisible((thing) => { if (thing.isMesh) shapes++; });
      return {
        ticks: o.sim.tick - from,
        opening,
        stillOpening: o.intro.active,
        units: o.sim.units.length,
        shapes,
        colours: colours.size,
        hero: o.session?.me?.hero ?? null,
        mapId: o.sim?.map?.id ?? null,
        hasRaid: Boolean(o.session?.raidView?.()),
      };
    }, { sitting, ticks: TICKS });
    if (got.ticks < TICKS) wrong.push(`${name}: the match's clock moved ${got.ticks} ticks where it was played for ${TICKS}`);
    if (got.hero !== sitting.hero) wrong.push(`${name}: the hero played is ${got.hero}`);
    if (sitting.map && got.mapId !== sitting.map) wrong.push(`${name}: expected map ${sitting.map}, got ${got.mapId}`);
    if (sitting.game === 'raid' && !got.hasRaid) wrong.push(`${name}: raidView() was null in a Raid sitting`);
    if (got.units < LEAST.units) wrong.push(`${name}: only ${got.units} in the match`);
    if (got.stillOpening) wrong.push(`${name}: the match's opening never ended`);
    if (got.shapes < LEAST.shapes) wrong.push(`${name}: only ${got.shapes} shapes in the world`);
    if (got.colours < LEAST.colours) wrong.push(`${name}: the picture has only ${got.colours} colours in it, which is an empty screen`);
    if (args.out) await page.screenshot({ path: path.join(args.out, `${number}-${sitting.game ?? sitting.mode}-${sitting.hero}.png`) });
    console.log(`${clock()} ${wrong.length === before ? 'ok  ' : 'FAIL'} ${name}: ${got.ticks} ticks${got.opening ? ` after an opening of ${got.opening}` : ''}, ${got.units} in the match, ${got.shapes} shapes drawn, ${got.colours} colours`);
  }
  // The lightest picture quality, on whatever was played last: fewer dots than the page has, and still a picture.
  if (await page.evaluate(() => window.__oathfire.sim.tick > 0)) {
    const before = wrong.length;
    const got = await page.evaluate(() => {
      const o = window.__oathfire;
      const canvas = o.gfx.renderer.domElement;
      o.quality('lowest');
      o.frames(4, 1 / 60);
      const small = document.createElement('canvas');
      small.width = 64; small.height = 36;
      const pen = small.getContext('2d');
      pen.drawImage(canvas, 0, 0, 64, 36);
      const dots = pen.getImageData(0, 0, 64, 36).data;
      const colours = new Set();
      for (let i = 0; i < dots.length; i += 4) colours.add(((dots[i] >> 3) << 10) | ((dots[i + 1] >> 3) << 5) | (dots[i + 2] >> 3));
      return { wide: canvas.width, high: canvas.height, page: canvas.clientWidth, colours: colours.size };
    });
    if (!(got.wide < got.page)) wrong.push(`the lightest picture: ${got.wide} dots across a page ${got.page} wide, which is no lighter`);
    if (got.colours < LEAST.colours) wrong.push(`the lightest picture: only ${got.colours} colours in it, which is an empty screen`);
    if (args.out) await page.screenshot({ path: path.join(args.out, 'lightest.png') });
    console.log(`${clock()} ${wrong.length === before ? 'ok  ' : 'FAIL'} the lightest picture: ${got.wide} by ${got.high} dots on a page ${got.page} wide, ${got.colours} colours`);
  }
  await page.close();

  // The game running by itself + tablet touch-device boot check (once, in the last part).
  if (only === null && part === parts) {
    page = await open('debug&mode=practice&hero=pyromancer&quality=low', 'running by itself');
    const from = await page.evaluate(() => window.__oathfire.sim.tick);
    await page.waitForFunction((from) => window.__oathfire.sim.tick >= from + 60, from, { timeout: 180000, polling: 500 })
      .then(() => console.log(`${clock()} ok   running by itself: a second of play went by`))
      .catch(() => wrong.push('running by itself: a second of play did not go by in three minutes'));
    // A picture only if something went wrong: with the game running on its own clock, taking one is slow.
    if (args.out && wrong.length) await page.screenshot({ path: path.join(args.out, 'by-itself.png'), timeout: 20000 }).catch(() => {});
    await page.close();

    // Tablet touch-device boot check: WebGL2 touch devices must boot straight into play without a touch blocker.
    const touchCtx = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    const touchPage = await touchCtx.newPage();
    await watchPage(touchPage, 'tablet touch boot');
    await touchPage.goto(`${home}/?debug&manual&menu&mode=practice&hero=pyromancer&quality=low`, { waitUntil: 'commit' });
    await touchPage.waitForFunction(() => window.__oathfire, null, { timeout: 180000 });
    const touchOk = await touchPage.evaluate(() => ({
      blocked: document.querySelector('.ofn') !== null,
      ready: Boolean(window.__oathfire),
    }));
    if (touchOk.blocked) wrong.push('tablet touch boot: blocking .ofn screen appeared on a WebGL2 touch device');
    else console.log(`${clock()} ok   tablet touch boot: booted directly with zero touch blocker`);
    if (args.out) await touchPage.screenshot({ path: path.join(args.out, 'tablet-touch-boot.png') });
    await touchCtx.close();
  }

  await browser.close();
  server.close();
  if (outside.size) console.log(`Not fetched, being outside this machine: ${[...outside].join(', ')}`);
  if (wrong.length) {
    console.error(`\n${wrong.length} thing${wrong.length === 1 ? '' : 's'} wrong:\n${wrong.map((w) => `  - ${w}`).join('\n')}`);
    process.exit(1);
  }
  console.log('\nNothing wrong.');
})().catch((error) => { console.error(error); process.exit(1); });
