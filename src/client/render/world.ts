// Dresses a map in light, sky and photographed materials: the Golden Hour look. Every solid piece of the map
// is drawn from its collision shape, so what you see is what you bump into.
// Scenery outside the walls (houses, trees, the keep, hills) is decoration only.

import type { MapDef, Piece } from '../../sim/map';
import { setHeroDarks, setHeroRelief } from './heroSurface';
import { DEFAULT_MOOD, type Mood } from './mood';
import { YardProps } from './props';
import { buildRealWorld } from './realWorld';
import { setHeroRimScale } from './rig';
import { type Site, YARD_SITE } from './site';
import type { WorldVisuals } from './yard';

/** The map's own modelled props, stood in its world. The Proving Yard's are stood by the game itself (`main.ts`). */
const standProps = (map: MapDef, visuals: WorldVisuals): WorldVisuals => {
  if (map.props?.length) visuals.group.add(new YardProps(map.props).group);
  return visuals;
};

/** `site` is what stands around the map to be looked at (see `site.ts`). */
export const buildWorld = (map: MapDef, shadowMapSize: number, mood: Mood = DEFAULT_MOOD, matchOnly: Piece[] = [], keepClear?: (x: number, z: number) => boolean, site: Site = YARD_SITE): WorldVisuals => {
  setHeroRelief(mood.realm.heroRelief ?? 0);
  const [most = 0, knee, toe] = mood.realm.heroDarks ?? [];
  setHeroDarks(most, knee, toe);
  setHeroRimScale(mood.realm.rimBoost ?? 1);
  return standProps(map, buildRealWorld(map, shadowMapSize, mood, matchOnly, keepClear, site));
};
