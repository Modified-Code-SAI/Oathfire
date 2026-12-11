// Takes the heroes' pictures for the menu: a tall one and a head-and-shoulders one of each hero, male and female.
//
//   1. npm run dev                       (in one terminal)
//   2. node tools/portraits/capture.cjs  (in another; needs Playwright with Chromium installed)
//
// The pictures land in public/assets/portraits/<hero>_<male|female>.webp and ..._face.webp. Run it again
// whenever a hero's model or weapon changes. `--only=warrior,druid` takes just those; `--masters=<folder>`
// also keeps the large PNG each pair was cut from.

const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { chromium } = require('playwright');

const HEROES = ['warrior', 'templar', 'pyromancer', 'necromancer', 'rogue', 'druid', 'cleric', 'shaman'];
const BODIES = ['male', 'female'];
/** The light on each hero's edge: their own colour, as the menu and the display use it. */
const RIM = {
  warrior: '#e0662a', templar: '#f2b632', pyromancer: '#ff7a2a', necromancer: '#58c66a',
  rogue: '#9a5ce6', druid: '#6fb53a', cleric: '#3fcdb8', shaman: '#4f8df0',
};

/** How every hero is stood and framed. A hero that needs something different says so in ODD. */
const SHOT = {
  width: 1024, height: 1536, turn: 0.45, time: 0.4,
  aim: [-0.04, 1.2, 0], back: 3.7, round: 0, above: 0.14, fov: 26,
  rimStrength: 0.16, exposure: 1.18,
};
const ODD = {
  // Turned the other way, so that the shield on the left arm shows its face and the axe its blade.
  warrior: { turn: -0.25, aim: [-0.12, 1.2, 0], back: 3.9 },
  // Antlers and a tall staff: stand further back.
  druid: { aim: [-0.04, 1.35, 0], back: 4.1 },
  // A tall trident, held higher since the bodies were given their legs.
  shaman: { aim: [-0.04, 1.27, 0], back: 3.95 },
};

/** The tall picture is the whole frame. The face is a square cut around the head, this share of the frame's height. */
const TALL = { from: [0, 0, 1, 1], width: 384, height: 576, fade: 0.2, quality: 0.86 };
const FACE = { width: 192, height: 192, fade: 0, quality: 0.86 };
const FACE_SIDE = 0.3;
/** The head sits a little above the middle of its square, to leave room for shoulders. */
const FACE_DROP = 0.08;

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const only = args.only ? args.only.split(',') : HEROES;
const base = args.url ?? 'http://127.0.0.1:5173';
const out = join(__dirname, '../../public/assets/portraits');
const tweak = args.tweak ? JSON.parse(args.tweak) : {};

const bytes = (address) => Buffer.from(address.slice(address.indexOf(',') + 1), 'base64');

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
  const page = await browser.newPage({ viewport: { width: 1100, height: 1600 } });
  page.on('pageerror', (error) => console.error('page error:', String(error)));
  page.on('console', (message) => { if (message.type() === 'error') console.error('page:', message.text()); });
  await page.goto(`${base}/tools/portraits/portrait.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__portrait, null, { timeout: 120000 });
  await mkdir(out, { recursive: true });
  if (args.masters) await mkdir(args.masters, { recursive: true });

  for (const hero of only) {
    for (const body of BODIES) {
      const shot = { ...SHOT, ...(ODD[hero] ?? {}), ...(ODD[`${hero}_${body}`] ?? {}), ...tweak, hero, body, rim: RIM[hero] };
      const made = await page.evaluate(async ({ shot, TALL, FACE, FACE_SIDE, FACE_DROP }) => {
      const { picture, head } = await window.__portrait.take(shot);
      const wide = (FACE_SIDE * shot.height) / shot.width;
      const left = Math.min(1 - wide, Math.max(0, head[0] - wide / 2));
      const top = Math.min(1 - FACE_SIDE, Math.max(0, head[1] - FACE_SIDE * (0.5 - FACE_DROP)));
      const face = { ...FACE, from: [left, top, wide, FACE_SIDE] };
      return { master: picture, tall: await window.__portrait.cut(picture, TALL), face: await window.__portrait.cut(picture, face) };
    }, { shot, TALL, FACE, FACE_SIDE, FACE_DROP });
    if (args.masters) await writeFile(join(args.masters, `${hero}_${body}.png`), bytes(made.master));
      await writeFile(join(out, `${hero}_${body}.webp`), bytes(made.tall));
      await writeFile(join(out, `${hero}_${body}_face.webp`), bytes(made.face));
      console.log(`${hero} ${body}: tall ${bytes(made.tall).length} bytes, face ${bytes(made.face).length} bytes`);
    }
  }
  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
