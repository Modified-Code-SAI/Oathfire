// A stand for looking at a match map from anywhere. It is not part of the game: `tools/maps/view.html`
// loads it from the dev server, and `tools/maps/capture.cjs` asks it for one picture after another.
//
// The map is drawn exactly as the game draws it (same builder, same look, same light), with nobody on it.

import * as THREE from 'three';
import { MATCH_MAPS } from '../../sim/maps';
import { MATCH_ONLY } from '../../sim/maps/matchYard';
import { YARD } from '../../sim/maps/yard';
import { YARD_PROPS, underProp } from '../../sim/maps/yardProps';
import { CampVisuals } from '../render/camp';
import { DraughtVisuals } from '../render/draughts';
import { LiftVisuals } from '../render/lifts';
import { WardVisuals } from '../render/wards';
import { DEFAULT_MOOD, moodFor } from '../render/mood';
import { GameRenderer } from '../render/renderer';
import { siteFor } from '../render/site';
import { YardProps } from '../render/props';
import { buildWorld } from '../render/world';
import type { WorldVisuals } from '../render/yard';
import { QUALITY, isQuality } from '../settings';
import type { WorldView } from '../world';
import { DRAUGHT, TICK_RATE } from '../../sim/data';
import type { ObjectiveView } from '../../sim/modes/types';

export interface MapShot {
  /** Where the eye is, and what it looks at. */
  eye: [number, number, number];
  look: [number, number, number];
  /** The field of view from side to side, in degrees. */
  fov?: number;
  width?: number;
  height?: number;
  /** The moment in the wind and the fire, in seconds. */
  time?: number;
  /** How thick the haze of distance is, as a share of the look's own. A view from high above wants less. */
  haze?: number;
  /** Places in the world to find in the picture, for labels to be put on afterwards. */
  marks?: Array<[number, number, number]>;
  /**
   * The healing draughts, standing (left out) or drunk, with this share of the wait for the next one gone.
   * One number for all of them, or one each in the map's order.
   */
  drunk?: number | number[];
  /** Ember Run's forward camp for this team, standing, as the south team's player sees it. Left out, none. */
  camp?: number;
  /** The team whose player the gatehouses' veils and banners are coloured for: 0 (the south, as left out) or 1. -1 leaves the veils out. */
  wardsFor?: number;
}

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('shot') as HTMLCanvasElement;
const asked = params.get('quality');
const quality = QUALITY[isQuality(asked) ? asked : 'high'];
const gfx = new GameRenderer(canvas, quality);
let mood = DEFAULT_MOOD;
gfx.setMood(mood);

let world: WorldVisuals | null = null;
let draughts: DraughtVisuals | null = null;
let lifts: LiftVisuals | null = null;
let camp: CampVisuals | null = null;
let wards: WardVisuals | null = null;
let shown = '';

/** Counts the pictures still on their way, so a photograph is not taken of bare shapes. */
let loading = 0;
THREE.DefaultLoadingManager.onStart = () => { loading = 1; };
THREE.DefaultLoadingManager.onLoad = () => { loading = 0; };

const settle = async (): Promise<void> => {
  for (let i = 0; i < 400 && (loading > 0 || !gfx.scene.environment); i++) await new Promise((r) => setTimeout(r, 50));
  await new Promise((r) => setTimeout(r, 200));
};

const show = async (id: string): Promise<void> => {
  if (shown === id) return;
  if (world) gfx.scene.remove(world.group);
  draughts?.dispose();
  draughts = null;
  lifts?.dispose();
  lifts = null;
  camp?.dispose();
  camp = null;
  wards?.dispose();
  wards = null;
  gfx.scene.environment = null;
  // `yard` is the Proving Yard as practice is played in it, `yard-match` as a match is: with the walls and cover
  // that are only stood up for a match.
  const yard = id === 'yard' || id === 'yard-match';
  const map = yard ? YARD : MATCH_MAPS[id];
  if (!map) throw new Error(`No map named "${id}"`);
  mood = moodFor(id);
  gfx.setMood(mood);
  world = yard ? buildWorld(YARD, quality.shadowMap, mood, MATCH_ONLY, underProp) : buildWorld(map, quality.shadowMap, mood, [], undefined, siteFor(map));
  if (yard) {
    world.group.add(new YardProps(YARD_PROPS).group);
    world.setMatch?.(id === 'yard-match');
  }
  gfx.scene.add(world.group);
  if (map.draughts?.length) {
    draughts = new DraughtVisuals(map.draughts);
    gfx.scene.add(draughts.group);
  }
  if (map.lifts?.length) {
    lifts = new LiftVisuals(map.lifts);
    gfx.scene.add(lifts.group);
  }
  if (map.wards?.length) {
    wards = new WardVisuals(map.wards);
    gfx.scene.add(wards.group);
  }
  if (map.objective) {
    // With no world to ask, the ground under the camp is taken to be the road's own height.
    camp = new CampVisuals(map.objective, (_x, _z, near) => near);
    gfx.scene.add(camp.group);
  }
  world.dress?.(gfx.renderer, gfx.scene);
  shown = id;
  await settle();
};

/** The picture, and where each of the shot's marks fell in it: across and down, each from 0 to 1. */
const shoot = async (id: string, shot: MapShot): Promise<{ picture: string; marks: Array<[number, number]> }> => {
  await show(id);
  const width = shot.width ?? 1600, height = shot.height ?? 900;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  gfx.resize();
  gfx.setFov(shot.fov ?? 90);
  gfx.camera.position.set(...shot.eye);
  gfx.camera.lookAt(...shot.look);
  (gfx.scene.fog as THREE.FogExp2).density = mood.fogDensity * (shot.haze ?? 1);
  world!.update(shot.time ?? 3);
  if (draughts) {
    // A world of just the draughts, at a tick well into the match, each standing or part way back.
    const map = shown === 'yard' || shown === 'yard-match' ? YARD : MATCH_MAPS[id]!;
    const tick = 100_000;
    const wait = DRAUGHT.back * TICK_RATE;
    const list = (map.draughts ?? []).map((pos, i) => {
      const drunk = Array.isArray(shot.drunk) ? shot.drunk[i] : shot.drunk;
      return { id: i + 1, pos, back: drunk === undefined ? 0 : tick + Math.round((1 - drunk) * wait) };
    });
    // Drawn twice, a second apart, so that a new flask has swelled and a burst has faded.
    for (const t of [(shot.time ?? 3) - 1, shot.time ?? 3]) draughts.update({ tick, draughts: list } as unknown as WorldView, t);
  }
  if (wards) {
    wards.group.visible = (shot.wardsFor ?? 0) >= 0;
    wards.update(shot.wardsFor ?? 0, shot.time ?? 3);
  }
  // The gate banners, as a player of that team sees them (team 0's when the veils are hidden).
  world?.setSide?.(Math.max(0, shot.wardsFor ?? 0));
  // The rope lifts, with nobody on them.
  lifts?.update({ unit: () => undefined } as unknown as WorldView, shot.time ?? 3, 0);
  if (camp) {
    const team = shot.camp ?? -1;
    const view = { camp: team >= 0 ? { team, pos: { x: 0, y: 0, z: 0 } } : null } as unknown as ObjectiveView;
    // Drawn twice, a whole second apart, so that the banner has risen, or gone.
    for (const t of [(shot.time ?? 3) - 1, shot.time ?? 3]) camp.update(view, 0, 1, t);
  }
  // Twice: the first drawing also makes the shadows and compiles whatever is new to the eye.
  gfx.render(0);
  await settle();
  gfx.render(0);
  const picture = canvas.toDataURL('image/png');
  const marks = (shot.marks ?? []).map(([x, y, z]): [number, number] => {
    const at = new THREE.Vector3(x, y, z).project(gfx.camera);
    return [(at.x + 1) / 2, (1 - at.y) / 2];
  });
  return { picture, marks };
};

(window as unknown as { __mapView: unknown }).__mapView = { show, shoot, maps: ['yard', ...Object.keys(MATCH_MAPS)] };
