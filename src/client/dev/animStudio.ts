// A small studio for looking at how the heroes move. It is not part of the game: `tools/anim/studio.html` loads it
// from the dev server, and a play-test robot asks it for pictures.
//
// Heroes stand on a plain ground in the evening light. `clip` poses one at a moment of a clip, as it comes from the
// file; the other calls drive the game's own body code, so what is filmed here is what the game shows.

import * as THREE from 'three';
import { HERO_IDS, type HeroId } from '../../sim/data';
import { CARRY, heroHands } from '../render/actors';
import { type Body, hasPbrMaps, loadClips, loadFile, loadWeaponFile, sharpenMaps, weaponScale } from '../render/heroModel';
import { Biped } from '../render/rig';

const canvas = document.getElementById('shot') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.setClearColor(0x8fa6c4);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x8fa6c4, 20, 60);
const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
const sun = new THREE.DirectionalLight(0xffe2bf, 2.6);
sun.position.set(-4, 7, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8 });
const sky = new THREE.HemisphereLight(0xb4c6ff, 0xb89c7c, 1.6);
scene.add(sun, sun.target, sky);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0x9c8a6c, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
// Lines on the ground every metre, so a foot that slides can be seen sliding.
const grid = new THREE.GridHelper(200, 200, 0x6b5d48, 0x7d6d55);
grid.position.y = 0.002;
scene.add(grid);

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
    mesh.castShadow = true;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (hasPbrMaps(mat)) sharpenMaps(mat);
  });
  hand.add(weapon);
};

interface Standing { hero: HeroId; body: Body; biped: Biped; holder: THREE.Group; raw: THREE.AnimationMixer; rawRoot: THREE.Group }
const standing: Standing[] = [];

/** Puts heroes in a row along x, `gap` metres apart, facing the camera (+Z). Returns how many. */
const line = async (who: Array<[HeroId, Body]>, gap = 1.6): Promise<number> => {
  for (const s of standing.splice(0)) { scene.remove(s.holder); s.biped.dispose(); }
  const clips = await loadClips();
  for (let i = 0; i < who.length; i++) {
    const [hero, body] = who[i]!;
    const carry = CARRY[hero];
    const file = await loadFile(`heroes/${hero}/${body}.glb`);
    const hands = (window as unknown as { __noHands?: boolean }).__noHands ? null : await heroHands(hero, body);
    const biped = new Biped(file, clips, { light: false, holdRight: carry.holdRight, holdLeft: carry.holdLeft, hero, hands });
    if (carry.right) await arm(biped.node('hand_r_attach'), `heroes/${hero}/${carry.right}.glb`, body);
    if (carry.left) await arm(biped.node('hand_l_attach'), `heroes/${hero}/${carry.left}.glb`, body);
    const holder = new THREE.Group();
    holder.add(biped.root);
    holder.position.x = (i - (who.length - 1) / 2) * gap;
    scene.add(holder);
    standing.push({ hero, body, biped, holder, raw: new THREE.AnimationMixer(biped.root), rawRoot: biped.root });
  }
  return standing.length;
};

/** Poses hero `i` at `time` seconds into a clip as the file has it, every bone, nothing layered. */
const clip = (i: number, name: string, time: number): number => {
  const s = standing[i]!;
  const source = (s.biped as unknown as { mixer: THREE.AnimationMixer }).mixer;
  source.stopAllAction();
  const found = (loadedClips ?? []).find((c) => c.name === name);
  if (!found) return -1;
  s.raw.stopAllAction();
  const action = s.raw.clipAction(found);
  action.reset().play();
  s.raw.setTime(time);
  return found.duration;
};
let loadedClips: THREE.AnimationClip[] | null = null;
void loadClips().then((g) => { loadedClips = g.animations; });

/** Calls one of the game's own body controls on hero `i` (`shot`, `run`, `jump`, `flinch` and so on), as a match would. */
const act = (i: number, call: string, ...args: unknown[]): void => {
  const s = standing[i]!;
  s.raw.stopAllAction();
  (s.biped as unknown as Record<string, (...a: unknown[]) => void>)[call]!(...args);
};

/** Moves every body on by `seconds`, in steps of a sixtieth, as the game would between frames. */
const step = (seconds: number, dt = 1 / 60): void => {
  for (let t = 0; t < seconds - 1e-9; t += dt) for (const s of standing) s.biped.update(dt);
};

/** The clips in the shared file, with their lengths in seconds. */
const clipList = async (): Promise<Array<[string, number]>> => (await loadClips()).animations.map((c) => [c.name, c.duration]);

/** Places the camera. */
const look = (at: [number, number, number], from: [number, number, number], fov = 32): void => {
  camera.position.set(...from);
  camera.fov = fov;
  camera.lookAt(...at);
};

const shoot = (width: number, height: number): string => {
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  scene.updateMatrixWorld(true);
  renderer.render(scene, camera);
  return canvas.toDataURL('image/jpeg', 0.88);
};

(window as unknown as Record<string, unknown>).__studio = { line, clip, act, step, clipList, look, shoot, standing, scene, camera, THREE, HERO_IDS };
