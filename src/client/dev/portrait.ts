// A small studio for taking the heroes' pictures. It is not part of the game: `tools/portraits/portrait.html`
// loads it from the dev server, and `tools/portraits/capture.mjs` asks it for one picture after another.
//
// A hero stands as they do in the game (same body, same weapon, same standing pose) with nothing behind
// them, lit like the last hour of sun: a warm light from the front, a cool one from the sky, and a light
// in the hero's own colour on their edge. The picture comes back with a clear background, so the menu can
// put whatever it likes behind it.

import * as THREE from 'three';
import type { HeroId } from '../../sim/data';
import { CARRY } from '../render/actors';
import { type Body, hasPbrMaps, loadClips, loadFile, loadWeaponFile, sharpenMaps, weaponScale } from '../render/heroModel';
import { Biped } from '../render/rig';

export interface Shot {
  hero: HeroId;
  body: Body;
  width: number;
  height: number;
  /** How far the hero is turned away from facing the camera, in radians. Positive turns their right side toward us. */
  turn: number;
  /** How far into the standing pose, in seconds. */
  time: number;
  /** Holds the shield up in front, for a hero who carries one. */
  shieldUp?: boolean;
  /** The point the camera looks at, in metres from the ground between the feet. */
  aim: [number, number, number];
  /** How far the camera stands back, how far round to the hero's right it is, and how far above the aim. */
  back: number;
  round: number;
  above: number;
  /** The camera's upright field of view, in degrees. */
  fov: number;
  /** The hero's colour, for the light on their edge. */
  rim: string;
  rimStrength: number;
  exposure: number;
}

const canvas = document.getElementById('shot') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setClearColor(0x000000, 0);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
// The evening sun, a little to one side of the camera; the sky and the lit ground; and a light from behind.
const sun = new THREE.DirectionalLight(0xffe2bf, 2.9);
const sky = new THREE.HemisphereLight(0xb4c6ff, 0xe8c79c, 1.7);
const back = new THREE.DirectionalLight(0xffffff, 2.4);
const cheek = new THREE.DirectionalLight(0xfff0dc, 1.3);
scene.add(sun, sun.target, sky, back, back.target, cheek, cheek.target);

let standing: { biped: Biped; holder: THREE.Group } | null = null;

const arm = async (hand: THREE.Object3D | undefined, file: string, body: Body): Promise<void> => {
  if (!hand) return;
  const weapon = (await loadWeaponFile(file, body)).scene.clone(true);
  const grip = weapon.getObjectByName('grip');
  const scale = weaponScale(file);
  weapon.scale.multiplyScalar(scale);
  if (grip) weapon.position.copy(grip.position).multiplyScalar(-scale);
  weapon.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (hasPbrMaps(mat)) {
      sharpenMaps(mat);
    } else {
      mat.metalness = 0;
      mat.roughness = 0.7;
    }
  });
  hand.add(weapon);
};

export interface Taken {
  /** The picture, as a PNG data address. */
  picture: string;
  /** Where the middle of the hero's head came out, as shares of the picture's width and height. */
  head: [number, number];
}

/** Stands a hero in the studio and takes the picture. */
const take = async (shot: Shot): Promise<Taken> => {
  if (standing) {
    scene.remove(standing.holder);
    standing.biped.dispose();
    standing = null;
  }
  const carry = CARRY[shot.hero];
  const [file, clips] = await Promise.all([loadFile(`heroes/${shot.hero}/${shot.body}.glb`), loadClips()]);
  const biped = new Biped(file, clips, { light: false, holdRight: carry.holdRight, holdLeft: carry.holdLeft });
  if (carry.right) await arm(biped.node('hand_r_attach'), `heroes/${shot.hero}/${carry.right}.glb`, shot.body);
  if (carry.left) await arm(biped.node('hand_l_attach'), `heroes/${shot.hero}/${carry.left}.glb`, shot.body);
  biped.skin.setRim(shot.rim, shot.rimStrength);
  if (shot.shieldUp) biped.shield(true);
  // In steps, as the game takes them, so that a pose being taken up has time to settle.
  for (let t = 0; t < shot.time; t += 1 / 30) biped.update(1 / 30);

  const holder = new THREE.Group();
  holder.add(biped.root);
  // The models are made facing +Z, and the camera stands on that side.
  holder.rotation.y = shot.turn;
  scene.add(holder);
  standing = { biped, holder };

  renderer.setPixelRatio(1);
  renderer.setSize(shot.width, shot.height, false);
  renderer.toneMappingExposure = shot.exposure;
  camera.fov = shot.fov;
  camera.aspect = shot.width / shot.height;
  const [ax, ay, az] = shot.aim;
  camera.position.set(ax + Math.sin(shot.round) * shot.back, ay + shot.above, az + Math.cos(shot.round) * shot.back);
  camera.lookAt(ax, ay, az);
  camera.updateProjectionMatrix();

  // The lights keep their places beside the camera, so every hero is lit the same way.
  const side = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const toCamera = camera.position.clone().sub(new THREE.Vector3(ax, ay, az)).normalize();
  for (const light of [sun, back, cheek]) light.target.position.set(ax, ay, az);
  sun.position.set(ax, ay, az).addScaledVector(toCamera, 4).addScaledVector(side, -3.2).add(new THREE.Vector3(0, 2.6, 0));
  cheek.position.set(ax, ay, az).addScaledVector(toCamera, 4).addScaledVector(side, 3.5).add(new THREE.Vector3(0, 0.2, 0));
  back.position.set(ax, ay, az).addScaledVector(toCamera, -4).addScaledVector(side, 2.6).add(new THREE.Vector3(0, 2.2, 0));
  back.color.set(shot.rim).lerp(new THREE.Color(0xffffff), 0.35);

  scene.updateMatrixWorld(true);
  renderer.render(scene, camera);
  // The head's joint is where the skull sits on the neck; the middle of the face is a hand's breadth above it.
  const head = new THREE.Vector3(ax, 1.62, az);
  const skull = biped.node('Head');
  if (skull) skull.getWorldPosition(head).y += 0.1;
  head.project(camera);
  return { picture: canvas.toDataURL('image/png'), head: [head.x / 2 + 0.5, 0.5 - head.y / 2] };
};

export interface Cut {
  /** The part of the picture to keep, as shares of its width and height: left, top, width, height. */
  from: [number, number, number, number];
  /** The size to save it at, in pixels. */
  width: number;
  height: number;
  /** The share of the height, at the bottom, over which the picture fades away to nothing. */
  fade: number;
  /** WebP quality, 0 to 1. */
  quality: number;
}

/** Cuts a finished picture down to size, fades its lower edge away and packs it as WebP. */
const cut = async (picture: string, how: Cut): Promise<string> => {
  const image = new Image();
  image.src = picture;
  await image.decode();
  const [left, top, wide, high] = how.from;
  // Halved a step at a time, so that a picture taken large comes down smoothly.
  let source: CanvasImageSource = image;
  let sx = left * image.width, sy = top * image.height, sw = wide * image.width, sh = high * image.height;
  for (;;) {
    const last = sw <= how.width * 2;
    const w = last ? how.width : Math.round(sw / 2), h = last ? how.height : Math.round(sh / 2);
    const step = document.createElement('canvas');
    step.width = w;
    step.height = h;
    const pen = step.getContext('2d')!;
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(source, sx, sy, sw, sh, 0, 0, w, h);
    source = step;
    sx = sy = 0;
    sw = w;
    sh = h;
    if (!last) continue;
    if (how.fade > 0) {
      const veil = pen.createLinearGradient(0, h * (1 - how.fade), 0, h);
      veil.addColorStop(0, 'rgba(0,0,0,1)');
      veil.addColorStop(1, 'rgba(0,0,0,0)');
      pen.globalCompositeOperation = 'destination-in';
      pen.fillStyle = veil;
      pen.fillRect(0, 0, w, h);
    }
    return step.toDataURL('image/webp', how.quality);
  }
};

(window as unknown as { __portrait: { take: typeof take; cut: typeof cut } }).__portrait = { take, cut };
