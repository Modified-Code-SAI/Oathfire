// Entry point for the feel-and-look test: one hero, one yard, a dozen dummies.
// The rules run at a fixed 60 steps a second; drawing happens as fast as the
// screen allows and glides between steps. Looking around is applied the moment
// the mouse moves, so the view never waits for the rules.

import '@fontsource/cinzel/latin-700.css';
import '@fontsource/alegreya-sans/latin-500.css';
import '@fontsource/alegreya-sans/latin-700.css';
import '@fontsource/alegreya-sans/latin-800.css';
import * as THREE from 'three';
import { BODY, DT, PYROMANCER, TICK_RATE } from '../sim/data';
import { YARD } from '../sim/maps/yard';
import { MapCollision, initPhysics } from '../sim/physics';
import { Sim } from '../sim/sim';
import type { InputCmd, SimEvent } from '../sim/types';
import { GameAudio, type SoundState } from './audio/audio';
import { Hud, type HudFrame, type TagFrame } from './hud/hud';
import { Input } from './input';
import { DummyVisuals } from './render/dummies';
import { Effects } from './render/fx';
import { type HeroModel, loadHero } from './render/heroModel';
import { DEFAULT_MOOD, MOODS } from './render/mood';
import { GameRenderer } from './render/renderer';
import { HOLD, REST_POS, REST_ROT, ViewModel, type ViewState } from './render/viewmodel';
import { buildWorld, surfaceUnderfoot } from './render/world';
import { QUALITY, type Quality, loadSettings, saveSettings } from './settings';

/** A value that chases zero with a damped spring; kicks make it bounce. */
class Spring {
  x = 0;
  v = 0;
  constructor(
    private readonly stiffness: number,
    private readonly damping: number,
  ) {}
  step(dt: number): number {
    const h = dt / 2;
    for (let i = 0; i < 2; i++) {
      this.v += (-this.x * this.stiffness - this.v * this.damping) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

const QUALITY_NAMES: Record<Quality, string> = { low: 'Low', medium: 'Medium', high: 'High' };

const SOUND_LINES: Record<SoundState, string> = {
  idle: 'Sound starts when you press Play.',
  on: 'Sound is on. If you hear nothing, check that this tab and your computer are not muted.',
  blocked: 'Your browser is holding the sound back. Click anywhere on this page to turn it on.',
  stuck: "Sound is not reaching your speakers. Check your computer's sound output, then reload this page.",
  none: "This browser cannot play the game's sound. Try Chrome or Edge.",
};

const start = async (): Promise<void> => {
  const settings = loadSettings();
  const params = new URLSearchParams(location.search);
  const debug = params.has('debug');
  const forced = params.get('quality');
  if (forced === 'low' || forced === 'medium' || forced === 'high') {
    settings.quality = forced;
    settings.autoQuality = false;
  }

  const audio = new GameAudio();
  audio.setVolume(settings.volume);

  let running = false;
  let everPlayed = false;
  // Late-bound, because the menu is on screen before the world has finished building.
  let applySetting: (key: keyof typeof settings) => void = () => {};
  let play: () => void = () => {};
  const hud = new Hud(document.getElementById('ui')!, settings, {
    onPlay: () => play(),
    onSettings: (_s, key) => {
      applySetting(key);
      saveSettings(settings);
      if (key === 'volume') showSound();
    },
    onSoundTest: () => {
      audio.start();
      audio.test();
    },
  }, {
    hero: PYROMANCER.name,
    role: PYROMANCER.role[0]!.toUpperCase() + PYROMANCER.role.slice(1),
    primary: PYROMANCER.cinderBolt.name,
    alt: PYROMANCER.flameLance.name,
    q: PYROMANCER.frostRing.name,
    f: PYROMANCER.emberstep.name,
    ult: PYROMANCER.cinderfall.name,
  });
  // ---------------------------------------------------------- sound check
  //
  // Browsers can hold sound back until a click or key press, and a sound device can drop out.
  // The game cannot fix a muted tab, but it can keep trying and say plainly what it sees.

  const showSound = (): void => {
    const state = audio.state;
    if (state === 'on' && settings.volume === 0) hud.setSound('Sound is on, but Volume is set to 0.', true);
    else hud.setSound(SOUND_LINES[state], state !== 'idle' && state !== 'on');
  };
  let soundWasOff = false;
  audio.onState = (state) => {
    showSound();
    const off = state === 'blocked' || state === 'stuck' || state === 'none';
    if (running && state === 'blocked') hud.notice('Your browser is holding the sound back. Click or press a key to turn it on.', 8);
    else if (running && off) hud.notice('Sound is not reaching your speakers. Press Esc for the sound check.', 8);
    else if (running && state === 'on' && soundWasOff) hud.notice('Sound is back on.', 3);
    soundWasOff = off;
  };
  showSound();
  for (const type of ['pointerdown', 'mousedown', 'keydown'] as const) {
    window.addEventListener(type, () => audio.wake(), { capture: true, passive: true });
  }

  // Let the menu paint before the heavy set-up starts.
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

  await initPhysics();
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const gfx = new GameRenderer(canvas, QUALITY[settings.quality]);
  gfx.setFov(settings.fov);
  // The look of the world. A different one can be tried with ?mood= while the choice is open.
  const mood = MOODS[params.get('mood') ?? ''] ?? DEFAULT_MOOD;
  gfx.setMood(mood);
  const world = buildWorld(YARD, QUALITY[settings.quality].shadowMap, mood);
  gfx.scene.add(world.group);
  world.thin?.(QUALITY[settings.quality].grass);

  const sim = new Sim(new MapCollision(YARD), YARD, { practice: true });
  const hero = sim.addHero('pyromancer', 0);
  const heroState = hero.hero!;
  const input = new Input(canvas, settings);
  input.setView(hero.yaw, 0);

  const dummies = new DummyVisuals(gfx.scene, sim, mood.realm !== undefined);
  const view = new ViewModel(gfx.viewScene);
  view.setMood(mood);
  // The sky lights the world, and the hands in front of the eye with it.
  world.dress?.(gfx.renderer, gfx.scene, (sky, strength) => view.lightFromSky(sky, strength));
  // Sorcha's own arms and staff, in the looks built around the hero models. Until they arrive, or if they
  // cannot be fetched, the drawn hand stands in. The painted looks keep the drawn hand.
  if (mood.realm) {
    view.wear('pyromancer', 'female', 'staff').catch((error: unknown) => console.warn('Oathfire: the hero\'s arms did not load.', error));
  }
  /** Hero bodies standing in the world. For now only placed by the picture-taking tools. */
  const bodies: HeroModel[] = [];
  // Marks drawn on the ground (the meteor's circle, a frost ring) ask the map where the ground is,
  // so they follow steps and slopes. Looks down from a little above; inside something solid counts as no ground.
  const DOWN = { x: 0, y: -1, z: 0 };
  const groundAt = (x: number, z: number, near: number): number => {
    const hit = sim.collision.raycast({ x, y: near + 2.5, z }, DOWN, 9);
    return hit && hit.distance > 0.01 ? near + 2.5 - hit.distance : near;
  };
  const fx = new Effects(gfx.scene, world.flamePoints, groundAt);
  fx.prewarm();

  // ------------------------------------------------------------ settings

  const applyQuality = (quality: Quality): void => {
    const profile = QUALITY[quality];
    gfx.setQuality(profile);
    const shadow = world.sun.shadow;
    if (shadow.mapSize.x !== profile.shadowMap) {
      shadow.mapSize.set(profile.shadowMap, profile.shadowMap);
      shadow.map?.dispose();
      shadow.map = null;
    }
    world.thin?.(profile.grass);
  };
  applySetting = (key) => {
    if (key === 'fov') gfx.setFov(settings.fov);
    else if (key === 'volume') audio.setVolume(settings.volume);
    else if (key === 'quality') {
      settings.autoQuality = false;
      applyQuality(settings.quality);
    }
  };
  window.addEventListener('resize', () => gfx.resize());

  // ------------------------------------------------------- play and pause

  const setRunning = (on: boolean): void => {
    running = on;
    if (on) everPlayed = true;
    else audio.chargeStop();
    hud.setMenu(!on, everPlayed);
    if (on) hud.setFoot('');
  };
  play = () => {
    audio.start();
    audio.click();
    if (debug) setRunning(true);
    else input.lock();
  };
  input.onLockChange = (locked) => setRunning(locked);
  document.addEventListener('pointerlockerror', () => {
    hud.setFoot('The browser was not ready to capture the mouse. Click Play once more.', true);
  });

  // ------------------------------------------------------------ the frame

  let debugCmd: Partial<InputCmd> = {};
  const inputs = new Map<number, InputCmd>();
  const pending: SimEvent[] = [];
  let acc = 0;
  let last = performance.now();
  let time = 0;

  // Camera feel.
  const landDip = new Spring(150, 15);
  const recoil = new Spring(210, 17);
  let stepOffset = 0;
  let lastFeetY = hero.pos.y;
  let smoothStep = false;
  let fovKick = 0;
  /** A longer or wider lens for the picture-taking tools, in degrees. */
  let lens = 0;
  let focus = 0;
  let trauma = 0;
  let bobPhase = 0;
  let bobAmount = 0;
  let stride = 0;
  const lastBlast = new THREE.Vector3();

  // Frame-rate watch.
  let fpsFrames = 0;
  let fpsTime = 0;
  let slowTime = 0;
  let grace = 6;

  const muzzle = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const viewState: ViewState = { speed: 0, grounded: true, velY: 0, lookDx: 0, lookDy: 0, charging: false, charge: 0, targeting: false, ult: 0 };
  const hudFrame: HudFrame = {
    hp: hero.hp,
    maxHp: hero.maxHp,
    cooldown: { alt: 0, q: 0, f: 0 },
    cooldownMax: { alt: 1, q: 1, f: 1 },
    charging: false,
    charge: 0,
    targeting: false,
    ult: 0,
  };
  const dummyUnits = sim.units.filter((u) => u.dummy);
  const tags: TagFrame[] = dummyUnits.map((u) => ({ id: u.id, pos: new THREE.Vector3(), fraction: 1, show: false, tough: u.dummy!.tough, frozen: false }));

  const shake = (amount: number): void => {
    trauma = Math.min(1, trauma + amount);
  };

  const tick = (): void => {
    const cmd = { ...input.sample(), ...debugCmd };
    if (debugCmd.yaw !== undefined) input.yaw = cmd.yaw;
    if (debugCmd.pitch !== undefined) input.pitch = cmd.pitch;
    const groundedBefore = hero.grounded;
    inputs.set(hero.id, cmd);
    sim.step(inputs);
    let teleported = false;
    for (const ev of sim.events) {
      pending.push(ev);
      if (ev.type === 'teleport' && ev.unit === hero.id) teleported = true;
    }
    sim.events = [];
    // Stairs and kerbs are climbed in a single step; the camera glides over them instead.
    smoothStep = groundedBefore && hero.grounded && !teleported;
    if (teleported) stepOffset = 0;

    if (hero.grounded) {
      const speed = Math.hypot(hero.vel.x, hero.vel.z);
      stride += speed * DT;
      if (stride > 2.3) {
        stride = 0;
        audio.footstep(surfaceUnderfoot(hero.pos.x, hero.pos.y, hero.pos.z), Math.min(1, speed / PYROMANCER.moveSpeed));
      }
    } else {
      stride = 1.5;
    }
  };

  /** Hands each thing that happened in the rules to graphics, sound and the display. */
  const dispatch = (ev: SimEvent): void => {
    switch (ev.type) {
      case 'fire': {
        view.onFire();
        hud.fired();
        audio.bolt();
        recoil.v += 0.5;
        const p = sim.projectiles.find((q) => q.id === ev.projectile);
        if (p) fx.boltFired(p, muzzle, v1.set(ev.origin.x, ev.origin.y, ev.origin.z));
        break;
      }
      case 'impact':
        fx.boltImpact(ev.projectile, ev.pos, ev.normal, PYROMANCER.cinderBolt.burstRadius);
        audio.boltImpact(ev.pos);
        lastBlast.set(ev.pos.x, ev.pos.y, ev.pos.z);
        break;
      case 'damage': {
        const target = sim.unit(ev.target);
        const fromBlast = ev.ability === 'cinderBurst' || ev.ability === 'cinderfall';
        dummies.onDamage(ev.target, ev.amount, fromBlast ? lastBlast.x : hero.pos.x, fromBlast ? lastBlast.z : hero.pos.z);
        fx.hitSpark(ev.pos, ev.ability === 'frostRing');
        if (ev.source === hero.id) {
          hud.hit(ev.killed);
          audio.hit(ev.killed, ev.amount);
          if (target) hud.damageNumber(ev.target, ev.amount, v1.set(target.pos.x, target.pos.y + target.height + 0.7, target.pos.z), ev.killed);
        }
        break;
      }
      case 'death': {
        const unit = sim.unit(ev.unit);
        dummies.onDeath(ev.unit);
        const at = dummies.center(ev.unit);
        if (at) fx.strawBurst(at);
        audio.dummyBreak(ev.pos);
        hud.kill(unit?.dummy?.tough ? 'Armoured dummy' : 'Training dummy');
        break;
      }
      case 'respawn': {
        dummies.onRespawn(ev.unit);
        const unit = sim.unit(ev.unit);
        if (unit) audio.dummyReturn(unit.pos);
        break;
      }
      case 'mend':
      case 'frozen':
      case 'jump':
        if (ev.type === 'jump') audio.jump();
        break;
      case 'chargeStart':
        audio.chargeStart();
        break;
      case 'beam':
        fx.beam(muzzle.clone(), v1.set(ev.to.x, ev.to.y, ev.to.z).clone(), ev.charge);
        view.onLance(ev.charge);
        audio.lance(ev.charge);
        recoil.v += 1.1 + ev.charge * 1.6;
        shake(0.22 + ev.charge * 0.3);
        break;
      case 'frostRing':
        fx.frostRing(ev.pos, ev.radius);
        view.onFrost();
        audio.frost();
        gfx.flash(0x9fe2ff, 0.4);
        shake(0.16);
        break;
      case 'teleport':
        fx.blink(ev.from, ev.to);
        view.onBlink();
        audio.blink();
        gfx.flash(0xffa256, 0.55);
        fovKick = 13;
        break;
      case 'ultReady':
        hud.ultReady();
        audio.ultReady();
        break;
      case 'ultTargetStart':
        audio.targetStart();
        break;
      case 'ultTargetCancel':
        audio.targetCancel();
        break;
      case 'meteorCall':
        fx.meteorCalled(ev.strike, ev.pos, ev.radius, ev.delay);
        view.onUltCast();
        audio.meteorCall(ev.pos, ev.delay);
        break;
      case 'meteorImpact': {
        fx.meteorLanded(ev.strike, ev.pos, ev.radius);
        audio.meteorImpact(ev.pos);
        lastBlast.set(ev.pos.x, ev.pos.y, ev.pos.z);
        const d = Math.hypot(ev.pos.x - hero.pos.x, ev.pos.y - hero.pos.y, ev.pos.z - hero.pos.z);
        const near = Math.max(0, 1 - d / 60);
        shake(0.25 + near * 0.75);
        gfx.flash(0xffb45e, 0.2 + near * 0.5);
        break;
      }
      case 'land':
        view.onLand(ev.speed);
        landDip.v -= Math.min(2.6, ev.speed * 0.19);
        audio.land(ev.speed);
        break;
    }
  };

  const advance = (rawDt: number): void => {
    const dt = Math.min(0.1, rawDt);
    time += dt;

    if (running) {
      acc += dt;
      let steps = 0;
      while (acc >= DT && steps < 8) {
        tick();
        acc -= DT;
        steps++;
      }
      if (acc >= DT) acc = 0; // Too far behind to catch up; carry on from here.
    }
    const alpha = acc / DT;

    // ---- camera
    const px = hero.prevPos.x + (hero.pos.x - hero.prevPos.x) * alpha;
    const feetY = hero.prevPos.y + (hero.pos.y - hero.prevPos.y) * alpha;
    const pz = hero.prevPos.z + (hero.pos.z - hero.prevPos.z) * alpha;
    const rise = feetY - lastFeetY;
    lastFeetY = feetY;
    if (running && smoothStep && dt > 0 && Math.abs(rise) / dt > 4 && Math.abs(rise) < 0.7) stepOffset -= rise;
    stepOffset *= Math.exp(-dt * 13);
    if (Math.abs(stepOffset) > 0.8) stepOffset = 0;

    const groundSpeed = Math.hypot(hero.vel.x, hero.vel.z);
    const moving = running && hero.grounded ? Math.min(1, groundSpeed / PYROMANCER.moveSpeed) : 0;
    bobAmount += (moving - bobAmount) * Math.min(1, dt * 8);
    bobPhase += dt * (4.2 + groundSpeed * 1.05) * (moving > 0.05 ? 1 : 0);
    const bob = -Math.abs(Math.sin(bobPhase)) * 0.016 * bobAmount;

    trauma = Math.max(0, trauma - dt * 1.5);
    const rattle = trauma * trauma;
    const shakePitch = rattle * 0.02 * Math.sin(time * 71.3 + 1.7);
    const shakeYaw = rattle * 0.02 * Math.sin(time * 59.1);
    const shakeRoll = rattle * 0.03 * Math.sin(time * 47.7 + 4.1);
    const kick = recoil.step(dt) * 0.011;

    gfx.camera.position.set(px, feetY + BODY.eyeHeight + stepOffset + landDip.step(dt) * 0.11 + bob, pz);
    gfx.camera.rotation.set(input.pitch + kick + shakePitch, input.yaw + shakeYaw, shakeRoll);
    gfx.camera.updateMatrixWorld();

    fovKick *= Math.exp(-dt * 7);
    const focusTarget = heroState.charging ? heroState.charge : heroState.targeting ? 0.35 : 0;
    focus += (focusTarget - focus) * Math.min(1, dt * (focusTarget > focus ? 6 : 14));
    gfx.fovOffset = fovKick - focus * 7 + lens;

    // ---- hands and staff
    const frameScale = running && dt > 0 ? 1 / (dt * 60) : 0;
    viewState.speed = running ? groundSpeed : 0;
    viewState.grounded = hero.grounded;
    viewState.velY = running ? hero.vel.y : 0;
    viewState.lookDx = input.lookDeltaX * frameScale;
    viewState.lookDy = input.lookDeltaY * frameScale;
    viewState.charging = heroState.charging;
    viewState.charge = heroState.charge;
    viewState.targeting = heroState.targeting;
    viewState.ult = heroState.ult / 100;
    input.lookDeltaX = input.lookDeltaY = 0;
    view.update(dt, viewState, gfx.camera.quaternion);
    view.root.updateMatrixWorld(true);
    view.muzzle(gfx.camera, gfx.viewCamera, muzzle);

    // ---- everything that happened in the rules since the last frame
    for (const ev of pending) dispatch(ev);
    pending.length = 0;

    if (running && heroState.charging) {
      fx.chargeTick(muzzle, heroState.charge, dt);
      audio.chargeSet(heroState.charge);
    } else if (!heroState.charging) {
      audio.chargeStop();
    }
    fx.setTarget(heroState.targeting ? heroState.targetPos : null, PYROMANCER.cinderfall.radius);
    audio.setEar(px, feetY + BODY.eyeHeight, pz, input.yaw);

    const worldDt = running ? dt : 0;
    world.update(time);
    for (const body of bodies) body.update(dt);
    dummies.update(sim, alpha, worldDt);
    fx.setViewport(canvas.height, gfx.camera.fov);
    fx.update(sim, alpha, worldDt, time);

    // ---- on-screen display
    hudFrame.hp = hero.hp;
    for (const slot of ['alt', 'q', 'f'] as const) {
      hudFrame.cooldown[slot] = heroState.cooldown[slot] / TICK_RATE;
      hudFrame.cooldownMax[slot] = heroState.cooldownMax[slot] / TICK_RATE;
    }
    hudFrame.charging = heroState.charging;
    hudFrame.charge = heroState.charge;
    hudFrame.targeting = heroState.targeting;
    hudFrame.ult = heroState.ult;
    hud.update(worldDt, hudFrame);

    const eye = { x: gfx.camera.position.x, y: gfx.camera.position.y, z: gfx.camera.position.z };
    for (let i = 0; i < dummyUnits.length; i++) {
      const unit = dummyUnits[i]!, tag = tags[i]!;
      tag.frozen = sim.isFrozen(unit);
      tag.fraction = unit.hp / unit.maxHp;
      tag.show = false;
      if (!unit.alive || (unit.hp >= unit.maxHp && !tag.frozen)) continue;
      dummies.headPosition(unit.id, alpha, tag.pos);
      tag.show = sim.collision.lineOfSight(eye, { x: tag.pos.x, y: tag.pos.y - 0.5, z: tag.pos.z });
    }
    hud.updateWorld(worldDt, gfx.camera, canvas.clientWidth, canvas.clientHeight, tags);

    gfx.render(dt);

    // ---- frame rate, and stepping the picture quality down if it is struggling
    fpsFrames++;
    fpsTime += rawDt;
    if (fpsTime >= 0.5) {
      const fps = fpsFrames / fpsTime;
      hud.setFps(settings.showFps ? fps : null);
      if (running && settings.autoQuality && settings.quality !== 'low' && !document.hidden) {
        if (grace > 0) grace -= fpsTime;
        else {
          slowTime = fps < 42 ? slowTime + fpsTime : Math.max(0, slowTime - fpsTime * 0.5);
          if (slowTime >= 3) {
            settings.quality = settings.quality === 'high' ? 'medium' : 'low';
            applyQuality(settings.quality);
            saveSettings(settings);
            hud.showQuality(settings.quality);
            hud.notice(`Picture quality set to ${QUALITY_NAMES[settings.quality]} to keep things smooth. You can change it in the menu (Esc).`, 7);
            slowTime = 0;
            grace = 5;
          }
        }
      }
      fpsFrames = 0;
      fpsTime = 0;
    }
  };

  const frame = (now: number): void => {
    requestAnimationFrame(frame);
    advance((now - last) / 1000);
    last = now;
  };

  hud.setReady();
  hud.setMenu(true, false);
  // With ?manual the play-test robot turns the crank itself, one frame at a time.
  const manual = debug && params.has('manual');
  if (manual) advance(0);
  else requestAnimationFrame(frame);

  if (debug) {
    // A handle for automated play-testing: drive the hero without a real mouse.
    (window as unknown as Record<string, unknown>).__oathfire = {
      sim, hero, gfx, input, hud, fx, audio, settings, THREE, view, world, hold: HOLD, rest: { pos: REST_POS, rot: REST_ROT },
      lens(degrees: number) { lens = degrees; },
      /** Stands a hero body in the world, for pictures. */
      async stand(classId: string, body: 'male' | 'female', x: number, y: number, z: number, yaw = 0, clip = 'idle') {
        const model = await loadHero(classId, body, 'full', mood.style.bandSoft < 0.5);
        model.root.position.set(x, y, z);
        model.root.rotation.y = yaw;
        model.play(clip, 0);
        gfx.scene.add(model.root);
        bodies.push(model);
        return model.clips;
      },
      play,
      pause() { setRunning(false); },
      cmd(c: Partial<InputCmd>) { debugCmd = c; },
      place(x: number, y: number, z: number, yaw = 0, pitch = 0) {
        hero.pos = { x, y, z }; hero.prevPos = { x, y, z }; hero.vel = { x: 0, y: 0, z: 0 };
        debugCmd = { ...debugCmd, yaw, pitch }; input.setView(yaw, pitch);
        stepOffset = 0;
      },
      quality(q: Quality) { settings.quality = q; applyQuality(q); },
      frames(n: number, dt = 1 / 60) {
        const gl = gfx.renderer.getContext();
        const px = new Uint8Array(4);
        for (let i = 0; i < n; i++) {
          advance(dt);
          // Wait for the graphics card, so a slow machine cannot build up a queue.
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        }
      },
      info() { return gfx.renderer.info.render; },
    };
    if (!params.has('menu')) play();
  }
};

start().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML(
    'beforeend',
    `<pre style="position:fixed;inset:0;margin:0;z-index:9;background:#1c141e;color:#fff;padding:24px;white-space:pre-wrap;font:14px monospace">Oathfire could not start.\n\n${String((err as Error)?.stack ?? err)}</pre>`,
  );
});
