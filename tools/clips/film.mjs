// Films the clip of each ability in plan.mjs: the practice yard, through the hero's eyes, with nothing of the
// display on screen. The game is stepped by hand a twentieth of a second at a time and every step is a picture,
// so the clips play smoothly however slow the computer filming them is.
//
//   node tools/clips/film.mjs [out]          every clip, into out/frames/<form>/000.jpg ... (out: clips-out)
//   ONLY=templar,shaman-q PAGES=4 node ...   only these heroes or buttons, over four browser pages at once
//
// Then `python3 tools/clips/encode.py out` cuts and packs them into public/assets/clips. Run it from the
// repository with nothing else serving it; it starts its own Vite and needs Playwright's Chromium.

import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { PLAN } from './plan.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const out = path.resolve(process.argv[2] ?? 'clips-out', 'frames');
const FPS = 20;
const W = 768, H = 432;
const PORT = 5300 + Math.floor(Math.random() * 200);

const vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let said = '';
vite.stdout.on('data', (d) => (said += d));
vite.stderr.on('data', (d) => (said += d));
const stop = () => {
  try {
    process.kill(-vite.pid, 'SIGTERM');
  } catch {}
};
process.on('exit', stop);
for (const until = Date.now() + 40_000; !/Local:/.test(said); await new Promise((r) => setTimeout(r, 200))) {
  if (Date.now() > until) throw new Error(`Vite did not start:\n${said}`);
}

const pick = (process.env.ONLY ?? '').split(',').filter(Boolean);
const plan = PLAN.filter((c) => !pick.length || pick.includes(c.hero) || pick.includes(`${c.hero}-${c.slot}`));
const pages = Number(process.env.PAGES ?? 1);
const shares = Array.from({ length: pages }, (_, i) => plan.filter((_, j) => j % pages === i));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

const film = async (share) => {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.log('page error', e.message));
  await page.goto(`http://localhost:${PORT}/?debug&manual&menu&quality=medium`);
  await page.waitForFunction(() => !!window.__oathfire && window.__oathfire.menu.ready_, null, { timeout: 240_000 });
  await page.addStyleTag({ content: '#ui { display: none !important; }' });
  await page.evaluate(() => document.querySelector('.t-start')?.click());
  for (const clip of share) {
    // Each hero in the body they come in, carrying the standard form of every button.
    const form = await page.evaluate(async (clip) => {
      const o = window.__oathfire;
      const { HERO_DEFAULT_BODY, formsOf } = await import('/src/sim/data.ts');
      await o.begin({ mode: 'practice', hero: clip.hero, body: HERO_DEFAULT_BODY[clip.hero], game: 'skirmish' });
      o.play();
      return formsOf(clip.hero, clip.slot)[0];
    }, clip);
    const dir = path.join(out, form);
    mkdirSync(dir, { recursive: true });
    await page.waitForTimeout(1200);
    await page.evaluate((clip) => {
      const o = window.__oathfire;
      // The lens a little narrower than play's, so what the ability does fills more of a small frame.
      o.lens(-24);
      o.place(clip.from[0], clip.from[1], clip.from[2], 0, 0);
      const eye = o.sim.eye(o.hero);
      const [dx, dy, dz] = [clip.aim[0] - eye.x, clip.aim[1] - eye.y, clip.aim[2] - eye.z];
      const aim = { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
      o.place(clip.from[0], clip.from[1], clip.from[2], aim.yaw, aim.pitch);
      o.cmd({ moveX: 0, moveZ: 0, yaw: aim.yaw, pitch: aim.pitch, buttons: 0 });
      o.skip(30);
      const h = o.hero.hero;
      h.ult = 100;
      for (const k of Object.keys(h.cooldown)) h.cooldown[k] = 0;
      window.__clip = { aim, aimed: 0 };
    }, clip);
    const n = Math.round((clip.len ?? 3) * FPS);
    for (let i = 0; i < n; i++) {
      await page.evaluate(({ clip, t, dt }) => {
        const o = window.__oathfire;
        const BTN = { FIRE: 1, ALT: 2, JUMP: 4, Q: 8, F: 16, ULT: 32 };
        let buttons = 0;
        for (const [a, b, name] of clip.press) if (t >= a && t < b) buttons |= BTN[name];
        let moveZ = 0;
        for (const [a, b, way] of clip.move ?? []) if (t >= a && t < b) moveZ = way;
        // An ability that asks where (a circle to mark) is put down half a second after it is called up.
        const c = window.__clip;
        if (o.hero.hero.targeting) {
          c.aimed += dt;
          if (c.aimed > 0.5 && c.aimed < 0.62) buttons |= BTN.FIRE;
        } else c.aimed = 0;
        o.cmd({ moveX: 0, moveZ, yaw: c.aim.yaw, pitch: c.aim.pitch, buttons });
        o.frames(1, dt);
      }, { clip, t: i / FPS, dt: 1 / FPS });
      await page.screenshot({ path: path.join(dir, `${String(i).padStart(3, '0')}.jpg`), type: 'jpeg', quality: 90 });
    }
    console.log(`${clip.hero} ${clip.slot}: ${form}, ${n} pictures`);
  }
};

try {
  await Promise.all(shares.filter((s) => s.length).map(film));
} finally {
  await browser.close();
  stop();
}
