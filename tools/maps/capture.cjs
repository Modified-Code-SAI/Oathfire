// Takes pictures of the match maps, drawn as the game draws them.
//
//   1. npm run dev                    (in one terminal)
//   2. node tools/maps/capture.cjs    (in another; needs Playwright with Chromium installed)
//
// `--out=<folder>` says where the pictures go (default: tools/maps/out, which git does not keep).
// `--only=vowbridge` takes one map's; `--shots=square,above` takes only the views of those names.

const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { chromium } = require('playwright');

/** Each map's views: where the eye is and what it looks at. `marks` are places to find in the picture, for labels. */
const SHOTS = {
  vowbridge: {
    above: {
      eye: [-58, 88, 92], look: [0, 6, 4], fov: 62, haze: 0.5,
      marks: [[0, 16.5, 53], [0, 16.5, -53], [0, 11, 0], [0, 8.2, 38], [-14, 11.2, 14], [14, 5.8, 26]],
    },
    square: { eye: [2.6, 9.7, 12.5], look: [-2.5, 10.2, -2], fov: 96 },
    street: { eye: [1.2, 9.7, 46], look: [0, 10.4, 20], fov: 92 },
    wall: { eye: [-13.1, 12.7, 6.4], look: [0, 8.4, -1.5], fov: 98 },
    river: { eye: [14.4, 7.3, 26], look: [14, 6.8, 0], fov: 96 },
  },
  bellgarth: {
    above: {
      eye: [62, 62, 92], look: [0, 4, 4], fov: 62, haze: 0.5,
      marks: [[0, 8.5, 51], [0, 8.5, -51], [0, 8.5, 0], [0, 3.2, 30], [-15, 14.6, 3], [15.8, 23.5, 0], [10, 4.6, 22]],
    },
    court: { eye: [0.6, 7.7, 9.3], look: [-0.4, 7.6, 0], fov: 100 },
    road: { eye: [1, 1.7, 46.5], look: [0, 6, 16], fov: 92 },
    down: { eye: [0.4, 7.7, 12.6], look: [0, 1.5, 46], fov: 96 },
    vines: { eye: [15.5, 4.7, 30], look: [4, 6.5, 12], fov: 96 },
  },
  harrowmill: {
    above: {
      eye: [60, 50, 88], look: [0, 2, 6], fov: 62, haze: 0.5,
      marks: [[0, 6.5, 49], [0, 6.5, -49], [0, 2.4, 0], [0, 0.2, 30], [15, 7.2, 22.5], [-13, 17, 0], [-14, 1.4, 26]],
    },
    floor: { eye: [5, 1.7, 11], look: [-7, 5.5, -2], fov: 96 },
    lane: { eye: [0.8, 1.7, 44], look: [0, 2.2, 20], fov: 92 },
    loft: { eye: [18, 5.7, 15.8], look: [0, 2, -10], fov: 92 },
    gallery: { eye: [-7.3, 5.1, 5.5], look: [3, 0.2, -2], fov: 98 },
  },
};

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const only = args.only ? args.only.split(',') : Object.keys(SHOTS);
const which = args.shots ? args.shots.split(',') : null;
const base = args.url ?? 'http://127.0.0.1:5173';
const out = args.out ?? join(__dirname, 'out');
const custom = args.shot ? JSON.parse(args.shot) : null;

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
  const page = await browser.newPage({ viewport: { width: 1700, height: 1600 } });
  page.on('pageerror', (error) => console.error('page error:', String(error)));
  page.on('console', (message) => { if (message.type() === 'error') console.error('page:', message.text()); });
  await page.goto(`${base}/tools/maps/view.html${args.quality ? `?quality=${args.quality}` : ''}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__mapView, null, { timeout: 120000 });
  await mkdir(out, { recursive: true });
  for (const map of only) {
    const shots = custom ? { custom } : SHOTS[map];
    for (const [name, shot] of Object.entries(shots)) {
      if (which && !which.includes(name)) continue;
      const started = Date.now();
      const { picture, marks } = await page.evaluate(({ map, shot }) => window.__mapView.shoot(map, shot), { map, shot });
      const file = join(out, `${map}-${name}.png`);
      await writeFile(file, Buffer.from(picture.slice(picture.indexOf(',') + 1), 'base64'));
      if (marks.length) await writeFile(join(out, `${map}-${name}.json`), JSON.stringify(marks));
      console.log(`${file} (${Math.round((Date.now() - started) / 100) / 10} s)`);
    }
  }
  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
