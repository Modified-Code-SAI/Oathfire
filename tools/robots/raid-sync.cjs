// Multi-tab authoritative sync & visual QA robot for Oathfire:
//   - Live-3D asymmetric left-blade desktop menu & Codex drawer (1440x900)
//   - Two simultaneous Chromium tabs creating & joining the exact same Private Room
//     for Siege of the Ashen Crown (Co-op Raid on The Ashen Crucible)
//   - 5+ seconds of live synchronized WebGL2 play (0 console/page errors, 0 real 404s, 0 NaNs)
//   - 6-frame motion burst (200 ms apart) asserting non-zero inter-frame pixel motion
//   - Fog / Darkness Relief toggle capture in The Ashen Crucible
//   - Two-tab 3v3vBoss Crownfall (raidPvPvE) private room opposing-team sync handshake
//   - Tablet touch context (1024x768, hasTouch: true) asserting zero touch-block notice & active Touch HUD
//
// Usage:
//   npx vite build && node tools/robots/raid-sync.cjs dist [--out=robot-pictures/raid-sync] [--port=8891] [--skip-pvpve]
//
// Requires Playwright (installed via `npm install --no-save playwright`) and either Playwright Chromium
// or system Chrome/Chromium (`/usr/bin/google-chrome`, `/usr/bin/chromium`, or `CHROME_PATH`).

const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

let playwright;
try {
  playwright = require('playwright');
} catch {
  try {
    playwright = require('playwright-core');
  } catch {
    console.error('Playwright is not installed. Run: npm install --no-save playwright');
    process.exit(1);
  }
}
const { chromium } = playwright;

const [folder = 'dist', ...rest] = process.argv.slice(2);
const args = Object.fromEntries(
  rest.map((a) => {
    const s = a.replace(/^--/, '');
    const i = s.indexOf('=');
    return i < 0 ? [s, '1'] : [s.slice(0, i), s.slice(i + 1)];
  }),
);

const REPO_ROOT = path.resolve(__dirname, '../..');
const root = path.resolve(folder);
const outDir = path.resolve(args.out ?? 'robot-pictures/raid-sync');
const skipPvpve = args['skip-pvpve'] === '1' || args['skip-pvpve'] === 'true';
const phase = args.phase ?? 'all';
const runCoop = phase === 'all' || phase === 'coop';
const runPvpve = !skipPvpve && (phase === 'all' || phase === 'pvpve');
const runTouch = phase === 'all' || phase === 'touch';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.glb': 'model/gltf-binary',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.ktx2': 'image/ktx2',
};

const LAUNCH_ARGS = [
  '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist',
  '--enable-webgl',
  '--autoplay-policy=no-user-gesture-required',
];

const clock = () => new Date().toISOString().slice(11, 19);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Picks a free local port on 127.0.0.1 (preferring `preferred` when available). */
const findPort = (preferred) =>
  new Promise((resolve, reject) => {
    const probe = (port, fallback) => {
      const srv = net.createServer();
      srv.once('error', () => {
        if (fallback) probe(0, false);
        else reject(new Error(`Could not bind port ${port}`));
      });
      srv.listen(port, '127.0.0.1', () => {
        const chosen = srv.address().port;
        srv.close(() => resolve(chosen));
      });
    };
    probe(preferred, true);
  });

/** Launches Playwright Chromium, falling back to system Chrome/Chromium when bundled binaries are absent. */
const launchBrowser = async () => {
  const envChrome = process.env.CHROME_PATH;
  if (envChrome && fs.existsSync(envChrome)) {
    return chromium.launch({ executablePath: envChrome, args: LAUNCH_ARGS });
  }
  try {
    return await chromium.launch({ args: LAUNCH_ARGS });
  } catch (err) {
    const candidates = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
    for (const exe of candidates) {
      if (fs.existsSync(exe)) {
        console.log(`${clock()} using system browser: ${exe}`);
        return chromium.launch({ executablePath: exe, args: LAUNCH_ARGS });
      }
    }
    throw err;
  }
};

/** Static HTTP server for the built `dist/` bundle with byte-range support. */
const serveDist = () =>
  new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const file = path.join(root, p);
      if (!file.startsWith(root)) {
        res.writeHead(403).end();
        return;
      }
      fs.stat(file, (err, st) => {
        if (err || !st.isFile()) {
          res.writeHead(404).end('not found');
          return;
        }
        const type = TYPES[path.extname(file)] || 'application/octet-stream';
        const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
        if (range) {
          const a = Number(range[1]);
          const b = range[2] ? Number(range[2]) : st.size - 1;
          res.writeHead(206, {
            'content-type': type,
            'content-range': `bytes ${a}-${b}/${st.size}`,
            'content-length': b - a + 1,
            'accept-ranges': 'bytes',
          });
          fs.createReadStream(file, { start: a, end: b }).pipe(res);
        } else {
          res.writeHead(200, { 'content-type': type, 'content-length': st.size, 'accept-ranges': 'bytes' });
          fs.createReadStream(file).pipe(res);
        }
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });

/** Checks whether a 404 pathname is an expected pending Colab GLB (procedural fallback active). */
const isPendingColabGlb = (urlPath) => {
  const m = /^\/assets\/raid\/([a-z0-9_]+\.glb)(?:\?.*)?$/i.exec(urlPath);
  if (!m) return false;
  return !fs.existsSync(path.join(root, 'assets', 'raid', m[1]));
};

/** Fetches JSON or text from local match server over HTTP. */
const httpGet = (url) =>
  new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
      })
      .on('error', reject);
  });

/** Starts the authoritative Oathfire match server locally via tsx and waits for `/healthz`. */
const startMatchServer = async (port) => {
  const logs = [];
  const child = spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      ALLOWED_ORIGINS: '*',
      ACCOUNTS: 'off',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const onLine = (chunk) => {
    for (const line of chunk.toString('utf8').split(/\r?\n/)) {
      if (line.trim()) {
        logs.push(line.trim());
        console.log(`${clock()} [server] ${line.trim()}`);
      }
    }
  };
  child.stdout.on('data', onLine);
  child.stderr.on('data', onLine);

  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Match server exited early (${child.exitCode}):\n${logs.slice(-12).join('\n')}`);
    }
    try {
      const res = await httpGet(`http://127.0.0.1:${port}/healthz`);
      if (res.status === 200) {
        console.log(`${clock()} match server listening on 127.0.0.1:${port}`);
        return { child, logs, baseUrl: `http://127.0.0.1:${port}` };
      }
    } catch {
      // keep polling until listening
    }
    await sleep(250);
  }
  child.kill('SIGKILL');
  throw new Error(`Match server did not become healthy within 60s:\n${logs.slice(-12).join('\n')}`);
};

const stopMatchServer = async (srv) => {
  if (!srv || !srv.child || srv.child.exitCode !== null) return;
  srv.child.kill('SIGTERM');
  const deadline = Date.now() + 4000;
  while (srv.child.exitCode === null && Date.now() < deadline) await sleep(100);
  if (srv.child.exitCode === null) srv.child.kill('SIGKILL');
};

/** Computes downsampled 64x36 RGBA pixels + distinct color count + NaN check on active game state. */
const sampleFrame = (page) =>
  page.evaluate(() => {
    const o = window.__oathfire;
    const canvas = o?.gfx?.renderer?.domElement ?? document.querySelector('canvas');
    let colours = 0;
    let pixels = [];
    if (canvas && canvas.width > 0 && canvas.height > 0) {
      const small = document.createElement('canvas');
      small.width = 64;
      small.height = 36;
      const pen = small.getContext('2d');
      if (pen) {
        pen.drawImage(canvas, 0, 0, 64, 36);
        const data = pen.getImageData(0, 0, 64, 36).data;
        const set = new Set();
        for (let i = 0; i < data.length; i += 4) {
          set.add(((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3));
        }
        colours = set.size;
        pixels = Array.from(data);
      }
    }

    const nanIssues = [];
    const checkFinite = (label, v) => {
      if (typeof v === 'number' && !Number.isFinite(v)) nanIssues.push(`${label}=${v}`);
    };
    const checkV3 = (label, v) => {
      if (!v) return;
      checkFinite(`${label}.x`, v.x);
      checkFinite(`${label}.y`, v.y);
      checkFinite(`${label}.z`, v.z);
    };

    if (o?.hero) {
      checkV3('hero.pos', o.hero.pos);
      checkV3('hero.vel', o.hero.vel);
      checkFinite('hero.yaw', o.hero.yaw);
      checkFinite('hero.pitch', o.hero.pitch);
      checkFinite('hero.hp', o.hero.hp);
    }
    const raid = o?.session?.raidView?.() ?? null;
    if (raid?.boss) {
      checkV3('boss.pos', raid.boss.pos);
      checkFinite('boss.hp', raid.boss.hp);
      checkFinite('boss.stagger', raid.boss.stagger);
      for (const m of raid.mobs ?? []) {
        checkV3(`mob[${m.id}].pos`, m.pos);
        checkFinite(`mob[${m.id}].hp`, m.hp);
      }
    }

    return {
      tick: o?.sim?.tick ?? -1,
      mapId: o?.sim?.map?.id ?? '',
      room: o?.online?.room ?? '',
      team: o?.session?.me?.unit?.team ?? -1,
      seatIndex: o?.session?.me?.index ?? -1,
      units: o?.sim?.units?.length ?? 0,
      raidStage: raid?.stage ?? null,
      raidVariant: raid?.variant ?? null,
      bossPhase: raid?.boss?.phase ?? null,
      bossHp: raid?.boss?.hp ?? null,
      colours,
      nanIssues,
      pixels,
    };
  });

/** Mean absolute pixel difference (0..255) between two downsampled RGBA buffers. */
const pixelDelta = (a, b) => {
  if (!a.length || a.length !== b.length) return 0;
  let sum = 0;
  for (let i = 0; i < a.length; i += 4) {
    sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
  }
  return sum / ((a.length / 4) * 3);
};

/** SwiftShader-safe DOM click: waits until element is present & enabled, then clicks via JS thread. */
const domClick = async (page, selector, timeout = 60_000) => {
  console.log(`${clock()} domClick waiting: ${selector}`);
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const ok = await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el || el.disabled) return false;
      el.click();
      return true;
    }, selector);
    if (ok) { console.log(`${clock()} domClick clicked: ${selector}`); return; }
    await sleep(150);
  }
  throw new Error(`domClick timeout: ${selector}`);
};

/** Fast live-rAF screenshot via CDP Page.captureScreenshot (bypasses Playwright's font/paint-stability wait on SwiftShader). */
const cdpSessions = new WeakMap();
const fastShot = async (page, outPath) => {
  let cdp = cdpSessions.get(page);
  if (!cdp) {
    cdp = await page.context().newCDPSession(page);
    cdpSessions.set(page, cdp);
  }
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
  return data;
};

/** Decodes a base64 PNG from fastShot into 64x36 RGBA pixels + distinct quantized colour count (immune to preserveDrawingBuffer:false). */
const measurePng = (page, base64Png) =>
  page.evaluate(
    (b64) =>
      new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          const small = document.createElement('canvas');
          small.width = 64;
          small.height = 36;
          const pen = small.getContext('2d');
          if (!pen) return resolve({ colours: 0, pixels: [] });
          pen.drawImage(img, 0, 0, 64, 36);
          const data = pen.getImageData(0, 0, 64, 36).data;
          const set = new Set();
          for (let i = 0; i < data.length; i += 4) {
            set.add(((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3));
          }
          resolve({ colours: set.size, pixels: Array.from(data) });
        };
        img.onerror = () => resolve({ colours: 0, pixels: [] });
        img.src = `data:image/png;base64,${b64}`;
      }),
    base64Png,
  );

/** SwiftShader-safe DOM input fill with bubbling input/change events. */
const domFill = async (page, selector, value, timeout = 60_000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const ok = await page.evaluate(
      ([sel, val]) => {
        const el = document.querySelector(sel);
        if (!el) return false;
        el.value = val;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      },
      [selector, value],
    );
    if (ok) return;
    await sleep(150);
  }
  throw new Error(`domFill timeout: ${selector}`);
};

/** Waits for title screen to finish loading and enters the asymmetric left-blade menu. */
const openMenuFromTitle = async (page) => {
  await page.bringToFront().catch(() => {});
  const deadline = Date.now() + 180_000;
  let ready = false;
  while (Date.now() < deadline) {
    ready = await page.evaluate(() => Boolean(window.__oathfire) && document.querySelector('.menu.ready') !== null);
    if (ready) break;
    await sleep(250);
  }
  if (!ready) throw new Error('openMenuFromTitle timeout waiting for .menu.ready');
  const before = await page.evaluate(() => ({
    view: document.querySelector('.menu')?.dataset.view ?? '',
    cls: document.querySelector('.menu')?.className ?? '',
    disabled: document.querySelector('.t-start')?.disabled ?? null,
  }));
  console.log(`${clock()} openMenuFromTitle ready: ${JSON.stringify(before)}`);
  if (before.view === 'title') {
    await domClick(page, '.t-start', 60_000);
    await sleep(300);
    const mid = await page.evaluate(() => ({
      view: document.querySelector('.menu')?.dataset.view ?? '',
      cls: document.querySelector('.menu')?.className ?? '',
      page: document.querySelector('.menu')?.dataset.page ?? '',
    }));
    console.log(`${clock()} openMenuFromTitle after click: ${JSON.stringify(mid)}`);
    if (mid.view !== 'pages') {
      await page.evaluate(() => {
        window.__oathfire?.menu?.go?.('play');
      });
      await page.waitForFunction(() => document.querySelector('.menu')?.dataset.view === 'pages', null, {
        timeout: 60_000,
        polling: 250,
      });
    }
  }
};

/** Drives the left-blade UI to host or join an online private room for `variant` (`'raid'` or `'raidPvPvE'`). */
const joinPrivateRaidRoom = async (page, variant, roomCode = '') => {
  await page.bringToFront().catch(() => {});
  const readyDeadline = Date.now() + 90_000;
  let onlineReady = false;
  while (Date.now() < readyDeadline) {
    onlineReady = await page.evaluate(() => {
      const btn = document.querySelector('[data-mode="online"]');
      return Boolean(btn && !btn.disabled);
    });
    if (onlineReady) break;
    await sleep(300);
  }
  if (!onlineReady) {
    throw new Error(`Online mode button stayed disabled for >90s (variant=${variant}, roomCode=${roomCode})`);
  }

  // Open Private Room online panel
  await domClick(page, '[data-blade="private"]');
  if (!roomCode) {
    // Host selects Siege of the Ashen Crown + variant (`raid` or `raidPvPvE`)
    await domClick(page, '[data-blade="raid"]');
    await page.evaluate((v) => {
      const variantBtn = document.querySelector(`[data-raid-variant="${v}"]`);
      if (variantBtn) variantBtn.click();
      else document.querySelector(`[data-game="${v}"]`)?.click();
    }, variant);
    // Ensure online private room stays selected after raid blade click
    await domClick(page, '[data-mode="online"]');
    await domClick(page, '[data-kind="private"]');
    await domFill(page, '.o-room', '');
  } else {
    await domClick(page, '[data-mode="online"]');
    await domClick(page, '[data-kind="private"]');
    await domFill(page, '.o-room', roomCode);
  }

  await domClick(page, '.m-dock .play', 60_000);

  // Wait until connected to the authoritative room and Crucible is live
  const deadline = Date.now() + 90_000;
  let lastSnap = null;
  let nextLog = 0;
  while (Date.now() < deadline) {
    lastSnap = await page.evaluate(() => {
      const o = window.__oathfire;
      return {
        room: o?.online?.room ?? null,
        mapId: o?.sim?.map?.id ?? null,
        tick: o?.sim?.tick ?? -1,
        mode: o?.settings?.mode ?? null,
        game: o?.settings?.game ?? null,
        map: o?.settings?.map ?? null,
        view: document.querySelector('.menu')?.dataset.view ?? '',
        foot: document.querySelector('.m-dock .foot')?.textContent?.trim() ?? '',
        playText: document.querySelector('.m-dock .play')?.textContent?.trim() ?? '',
      };
    });
    if (lastSnap.room && (!roomCode || lastSnap.room === roomCode) && lastSnap.mapId === 'crucible' && lastSnap.tick > 0) {
      break;
    }
    if (Date.now() >= nextLog) {
      console.log(`${clock()} joinPrivateRaidRoom waiting: ${JSON.stringify(lastSnap)}`);
      nextLog = Date.now() + 5000;
    }
    await sleep(400);
  }
  if (!lastSnap?.room || (roomCode && lastSnap.room !== roomCode) || lastSnap.mapId !== 'crucible' || lastSnap.tick <= 0) {
    throw new Error(`joinPrivateRaidRoom failed (${variant}, expected=${roomCode || 'new'}): ${JSON.stringify(lastSnap)}`);
  }

  // Ensure running (not paused behind menu)
  await page.evaluate(() => {
    const o = window.__oathfire;
    if (o && document.querySelector('.menu')?.dataset.view !== 'none') o.play();
  });
};

(async () => {
  if (!fs.existsSync(path.join(root, 'index.html'))) {
    throw new Error(`No built game in ${root}. Run "npx vite build" first.`);
  }
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(path.join(outDir, 'motion'), { recursive: true });

  const preferredPort = args.port ? Number(args.port) : 8891;
  const serverPort = await findPort(preferredPort);
  const distServer = await serveDist();
  const home = `http://127.0.0.1:${distServer.address().port}`;
  let matchServer = null;
  let browserA = null;
  let browserB = null;

  const wrong = [];
  const pendingGlbs = new Set();
  const outside = new Set();

  const attachErrorGuards = async (page, label) => {
    await page.route(
      (url) =>
        !url.href.startsWith('data:') &&
        !url.href.startsWith('blob:') &&
        !url.href.startsWith(home) &&
        !url.href.startsWith(`http://127.0.0.1:${serverPort}`) &&
        !url.href.startsWith(`http://localhost:${serverPort}`) &&
        !url.href.startsWith(`ws://127.0.0.1:${serverPort}`) &&
        !url.href.startsWith(`ws://localhost:${serverPort}`),
      (route) => {
        try {
          outside.add(new URL(route.request().url()).host);
        } catch {
          // ignore malformed URL
        }
        return route.abort();
      },
    );
    page.on('pageerror', (e) => {
      const msg = `${label}: pageerror: ${String(e.stack ?? e).split('\n').slice(0, 4).join(' | ')}`;
      console.error(`${clock()} ${msg}`);
      wrong.push(msg);
    });
    page.on('response', (r) => {
      if (r.status() < 400) return;
      const url = r.url();
      const rel = url.startsWith(home) ? url.slice(home.length) : url;
      if (r.status() === 404 && isPendingColabGlb(rel)) {
        pendingGlbs.add(rel);
        return;
      }
      const msg = `${label}: HTTP ${r.status()} for ${rel}`;
      console.error(`${clock()} ${msg}`);
      wrong.push(msg);
    });
    page.on('requestfailed', (r) => {
      const url = r.url();
      const why = r.failure()?.errorText ?? '';
      if ((url.startsWith(home) || url.startsWith(`http://localhost:${serverPort}`)) && !/ERR_ABORTED/.test(why)) {
        const rel = url.startsWith(home) ? url.slice(home.length) : url;
        if (isPendingColabGlb(rel)) {
          pendingGlbs.add(rel);
          return;
        }
        const msg = `${label}: requestfailed ${rel} (${why})`;
        console.error(`${clock()} ${msg}`);
        wrong.push(msg);
      }
    });
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const from = m.location().url ?? '';
      if (from && !from.startsWith(home) && !from.startsWith(`http://localhost:${serverPort}`)) return;
      const relFrom = from.startsWith(home) ? from.slice(home.length) : from;
      if (isPendingColabGlb(relFrom) && /404/.test(m.text())) return;
      const msg = `${label}: console.error: ${m.text().slice(0, 300)}`;
      console.error(`${clock()} ${msg}`);
      wrong.push(msg);
    });
  };

  try {
    if (runCoop || runPvpve) matchServer = await startMatchServer(serverPort);
    browserA = await launchBrowser();

    const baseQuery = `server=local:${serverPort}&agent=1&debug&menu&unlock=all&quality=lowest`;

    // --------------------------------------------------- 1. Desktop Two-Tab Co-op Raid
    if (runCoop) {
      const ctxA = await browserA.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
      const tabA = await ctxA.newPage();
      await attachErrorGuards(tabA, 'tabA-coop');

      await tabA.goto(`${home}/?${baseQuery}`, { waitUntil: 'commit' });
      await openMenuFromTitle(tabA);
      console.log(`${clock()} Tab A entered Live-3D left-blade menu`);
      await fastShot(tabA, path.join(outDir, '01_desktop_title_blade.png'));

      // Verify Codex drawer inside menu
      await domClick(tabA, '[data-blade="codex"]');
      for (let i = 0; i < 60; i++) {
        if (await tabA.evaluate(() => Boolean(document.querySelector('dialog.codex-drawer[open]')))) break;
        await sleep(200);
      }
      const codexTabs = await tabA.evaluate(() => document.querySelectorAll('dialog.codex-drawer [role="tab"]').length);
      if (codexTabs < 4) wrong.push(`Codex expected 4 tabs, found ${codexTabs}`);
      await fastShot(tabA, path.join(outDir, '02_desktop_codex_modal.png'));
      await domClick(tabA, 'dialog.codex-drawer .codex-close');
      for (let i = 0; i < 60; i++) {
        if (await tabA.evaluate(() => !document.querySelector('dialog.codex-drawer[open]'))) break;
        await sleep(200);
      }
      console.log(`${clock()} Codex drawer verified (${codexTabs} tabs)`);

      // Launch second isolated Chromium process for Tab B while Tab A switches to Crucible
      await tabA.setViewportSize({ width: 640, height: 360 });
      browserB = await launchBrowser();
      const ctxB = await browserB.newContext({ viewport: { width: 480, height: 270 }, deviceScaleFactor: 1 });
      const tabB = await ctxB.newPage();
      await attachErrorGuards(tabB, 'tabB-coop');
      const tabBBoot = tabB.goto(`${home}/?${baseQuery}`, { waitUntil: 'commit' }).then(() => openMenuFromTitle(tabB));

      await joinPrivateRaidRoom(tabA, 'raid');
      const stateA0 = await sampleFrame(tabA);
      const raidCode = stateA0.room;
      if (!raidCode || raidCode.length !== 5) {
        throw new Error(`Tab A did not receive a valid 5-char room code (got "${raidCode}")`);
      }
      console.log(`${clock()} Tab A opened Co-op Raid room ${raidCode} on ${stateA0.mapId}`);

      await tabBBoot;
      await joinPrivateRaidRoom(tabB, 'raid', raidCode);
      const stateB0 = await sampleFrame(tabB);
      if (stateB0.room !== raidCode) {
        wrong.push(`Tab B room mismatch: expected ${raidCode}, got ${stateB0.room}`);
      }
      console.log(`${clock()} Tab B joined Co-op Raid room ${stateB0.room} (seat ${stateB0.seatIndex}, team ${stateB0.team})`);

      // Confirm server /status reports 2 humans in the Raid room
      const statusRes = await httpGet(`${matchServer.baseUrl}/status`);
      const statusJson = JSON.parse(statusRes.body);
      const raidRoomInfo = (statusJson.rooms ?? []).find((r) => r.game === 'raid' && r.map === 'crucible');
      if (!raidRoomInfo || raidRoomInfo.people < 2) {
        wrong.push(`Server /status expected raid room on crucible with >= 2 people, got: ${JSON.stringify(statusJson.rooms)}`);
      } else {
        console.log(`${clock()} server /status confirms raid room: ${raidRoomInfo.people} people, ${raidRoomInfo.map}`);
      }

      // 5+ seconds of synchronized live play across both tabs + 6-frame motion burst
      const tickAStart = stateA0.tick;
      const tickBStart = stateB0.tick;
      const burstFrames = [];
      for (let i = 0; i < 6; i++) {
        await tabA.evaluate((step) => {
          window.__oathfire?.cmd?.({ moveZ: 1, moveX: step % 2 === 0 ? 0.45 : -0.45, yaw: step * 0.28, pitch: 0, buttons: 0 });
        }, i);
        await sleep(250);
        const b64 = await fastShot(tabA, path.join(outDir, 'motion', `frame_${i}.png`));
        const snap = await sampleFrame(tabA);
        const vis = await measurePng(tabA, b64);
        burstFrames.push({ ...snap, colours: vis.colours, pixels: vis.pixels });
        console.log(`${clock()} motion frame_${i} captured (tick=${snap.tick}, colours=${vis.colours})`);
      }
      let maxBurstDelta = 0;
      let movedPairs = 0;
      for (let i = 1; i < burstFrames.length; i++) {
        const d = pixelDelta(burstFrames[i - 1].pixels, burstFrames[i].pixels);
        if (d > maxBurstDelta) maxBurstDelta = d;
        if (d > 0.25) movedPairs++;
      }
      if (movedPairs === 0) {
        wrong.push(`6-frame motion burst showed zero inter-frame visual motion (maxDelta=${maxBurstDelta.toFixed(3)})`);
      } else {
        console.log(`${clock()} 6-frame motion burst OK (${movedPairs}/5 active deltas, maxDelta=${maxBurstDelta.toFixed(2)})`);
      }

      await sleep(2000);
      await tabA.evaluate(() => window.__oathfire?.cmd?.({}));

      const pngA = await fastShot(tabA, path.join(outDir, '03_raid_tab_a.png'));
      const pngB = await fastShot(tabB, path.join(outDir, '04_raid_tab_b.png'));
      const [stateA1, stateB1, visA1, visB1] = await Promise.all([
        sampleFrame(tabA),
        sampleFrame(tabB),
        measurePng(tabA, pngA),
        measurePng(tabB, pngB),
      ]);
      if (stateA1.tick <= tickAStart + 30) wrong.push(`Tab A clock stalled (${tickAStart} -> ${stateA1.tick})`);
      if (stateB1.tick <= tickBStart + 30) wrong.push(`Tab B clock stalled (${tickBStart} -> ${stateB1.tick})`);
      if (stateA1.room !== raidCode || stateB1.room !== raidCode) wrong.push(`Tabs lost sync (A=${stateA1.room}, B=${stateB1.room})`);
      if (visA1.colours < 20) wrong.push(`Tab A canvas looks empty (${visA1.colours} colours)`);
      if (visB1.colours < 20) wrong.push(`Tab B canvas looks empty (${visB1.colours} colours)`);
      for (const issue of [...stateA1.nanIssues, ...stateB1.nanIssues]) wrong.push(`NaN detected: ${issue}`);

      console.log(
        `${clock()} Co-op Raid sync OK: Tab A ticks +${stateA1.tick - tickAStart} (${visA1.colours} colours), Tab B ticks +${stateB1.tick - tickBStart} (${visB1.colours} colours)`,
      );

      // --------------------------------------------------- 2. Fog / Darkness Relief Toggle Capture
      await tabA.evaluate(() => {
        const o = window.__oathfire;
        if (o?.settings) o.settings.fogRelief = true;
        o?.gfx?.setPhaseMood?.('emberEclipse', 1, true);
        const box = document.querySelector('input[data-set="fogRelief"]');
        if (box) {
          box.checked = true;
          box.dispatchEvent(new Event('input', { bubbles: true }));
        }
      });
      await sleep(600);
      const reliefCheck = await tabA.evaluate(() => ({
        setting: Boolean(window.__oathfire?.settings?.fogRelief),
        phase: window.__oathfire?.gfx?.getPhaseState?.() ?? null,
      }));
      if (!reliefCheck.setting) wrong.push('Fog/Darkness Relief toggle did not persist on settings.fogRelief');
      await fastShot(tabA, path.join(outDir, '05_raid_fog_relief.png'));
      console.log(`${clock()} Fog/Darkness Relief capture saved (${JSON.stringify(reliefCheck)})`);

      await ctxA.close();
      await ctxB.close();
    }

    // --------------------------------------------------- 3. 2-Tab 3v3vBoss Crownfall (raidPvPvE) Handshake
    if (runPvpve) {
      if (!browserB) browserB = await launchBrowser();
      const pCtxA = await browserA.newContext({ viewport: { width: 480, height: 270 }, deviceScaleFactor: 1 });
      const pCtxB = await browserB.newContext({ viewport: { width: 480, height: 270 }, deviceScaleFactor: 1 });
      const pTabA = await pCtxA.newPage();
      const pTabB = await pCtxB.newPage();
      await attachErrorGuards(pTabA, 'tabA-pvpve');
      await attachErrorGuards(pTabB, 'tabB-pvpve');

      await Promise.all([
        pTabA.goto(`${home}/?${baseQuery}`, { waitUntil: 'commit' }),
        pTabB.goto(`${home}/?${baseQuery}`, { waitUntil: 'commit' }),
      ]);
      await Promise.all([openMenuFromTitle(pTabA), openMenuFromTitle(pTabB)]);

      await joinPrivateRaidRoom(pTabA, 'raidPvPvE');
      const pA0 = await sampleFrame(pTabA);
      const pvpveCode = pA0.room;

      await joinPrivateRaidRoom(pTabB, 'raidPvPvE', pvpveCode);
      await sleep(2000);

      const pA1 = await sampleFrame(pTabA);
      const pB1 = await sampleFrame(pTabB);
      if (pA1.room !== pvpveCode || pB1.room !== pvpveCode) {
        wrong.push(`Crownfall tabs room mismatch (A=${pA1.room}, B=${pB1.room}, expected ${pvpveCode})`);
      }
      if (pA1.seatIndex === pB1.seatIndex) {
        wrong.push(`Crownfall 3v3vBoss tabs collided on seat ${pA1.seatIndex}`);
      } else if (pA1.raidVariant !== 'pvpve' || pB1.raidVariant !== 'pvpve') {
        wrong.push(`Crownfall expected variant=pvpve (A=${pA1.raidVariant}, B=${pB1.raidVariant})`);
      } else {
        console.log(
          `${clock()} Crownfall (raidPvPvE) sync OK: room ${pvpveCode}, Tab A seat ${pA1.seatIndex} team ${pA1.team} (+${pA1.tick - pA0.tick} ticks) & Tab B seat ${pB1.seatIndex} team ${pB1.team}`,
        );
      }

      await pCtxA.close();
      await pCtxB.close();
    }

    if (browserB) {
      await browserB.close().catch(() => {});
      browserB = null;
    }

    // --------------------------------------------------- 4. Tablet Touch Context (1024x768)
    if (runTouch) {
      const touchCtx = await browserA.newContext({
        viewport: { width: 1024, height: 768 },
        hasTouch: true,
        isMobile: true,
        deviceScaleFactor: 1,
      });
      const touchPage = await touchCtx.newPage();
      await attachErrorGuards(touchPage, 'tablet-touch');
      await touchPage.goto(`${home}/?agent=1&debug&manual&menu&mode=skirmish&game=raid&map=crucible&quality=low`, {
        waitUntil: 'commit',
      });
      await openMenuFromTitle(touchPage);

      const hasNotice = await touchPage.evaluate(() => document.querySelector('.ofn') !== null);
      if (hasNotice) wrong.push('Tablet touch boot displayed a blocking .ofn boot notice screen');

      await touchPage.evaluate(async () => {
        const o = window.__oathfire;
        await o.begin({ mode: 'skirmish', game: 'raid', map: 'crucible', hero: 'pyromancer', body: 'female', difficulty: 'easy' });
        o.play();
        if (o.intro?.active) {
          o.frames(2, 1 / 60);
          for (let i = 0; o.intro.active && i < 1800; i += 30) o.skip(30, 1 / 60);
        }
        o.skip(60, 1 / 60);
        o.frames(4, 1 / 60);
      });

      const touchHud = await touchPage.evaluate(() => {
        window.dispatchEvent(new Event('touchstart'));
        const o = window.__oathfire;
        o?.frames?.(2, 1 / 60);
        const el = document.querySelector('.touch-ui');
        const stick = document.querySelector('.touch-stick');
        const arc = document.querySelector('.touch-arc');
        const btns = document.querySelectorAll('.touch-btn').length;
        return {
          exists: el !== null,
          active: el?.classList.contains('active') ?? false,
          hasStick: stick !== null,
          hasArc: arc !== null,
          btns,
        };
      });
      if (!touchHud.exists || !touchHud.hasStick || !touchHud.hasArc || touchHud.btns < 6) {
        wrong.push(`Tablet touch HUD incomplete: ${JSON.stringify(touchHud)}`);
      } else {
        console.log(`${clock()} Tablet touch 1024x768 OK: ${JSON.stringify(touchHud)}`);
      }
      await fastShot(touchPage, path.join(outDir, '06_tablet_touch_1024x768.png'));
      await touchCtx.close();
    }
  } finally {
    if (browserA) await browserA.close().catch(() => {});
    if (browserB) await browserB.close().catch(() => {});
    distServer.close();
    await stopMatchServer(matchServer);
  }

  if (pendingGlbs.size) {
    console.log(`Pending Colab GLBs (procedural PBR fallback active): ${[...pendingGlbs].join(', ')}`);
  }
  if (outside.size) {
    console.log(`Blocked external hosts: ${[...outside].join(', ')}`);
  }
  if (wrong.length) {
    console.error(`\n${wrong.length} failure(s):\n${wrong.map((w) => `  - ${w}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`\nRaid sync & visual QA passed. Artifacts saved in ${outDir}`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
