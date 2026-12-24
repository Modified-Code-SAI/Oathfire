// Derives walkable Campaign / Raid arena layouts (Seals, Boon Dais, Boss Throne, Cover Pillars)
// for ALL 6 Realms of Oathfire directly from each map's verified walkable `objective.holds` geometry.

import type { MapDef } from '../map';
import { CRUCIBLE_LAYOUT, type CrucibleLayout, type CruciblePillarCover } from '../maps/crucible';
import { clone, v3 } from '../vec';

/**
 * Resolves a verified walkable `CrucibleLayout` for any realm map (`vowbridge`, `bellgarth`,
 * `harrowmill`, `fanewood`, `hewnhollow`, or `crucible`).
 * - On `'crucible'`, returns the native `CRUCIBLE_LAYOUT` untouched.
 * - On the 5 valley realms, anchors Boss Throne at the grand central shrine (`holds[0]`),
 *   South Seal at the forward courtyard (`holds[1]`), and North Seal at the mirrored courtyard (`holds[2]`).
 */
export const campaignLayoutFor = (map: MapDef): CrucibleLayout => {
  if (map.id === 'crucible') return CRUCIBLE_LAYOUT;

  const holds = map.objective?.holds ?? [];
  const center = holds[0]?.pos ?? map.objective?.point.pos ?? v3(0, 0, 0);
  const southHold = holds[1]?.pos ?? v3(0, center.y, 24);
  const northHold = holds[2]?.pos ?? v3(-southHold.x, southHold.y, -southHold.z);
  const daisPos = v3(
    (center.x + southHold.x) * 0.5,
    southHold.y,
    southHold.z * 0.62,
  );

  // Extract up to 4 real pillar/wall cover blocks near the central arena so Solar Beam LOS works naturally.
  const coverCandidates: CruciblePillarCover[] = [];
  for (const piece of map.pieces) {
    if (piece.shape !== 'box') continue;
    if (piece.style !== 'pillar' && piece.style !== 'plinth' && piece.style !== 'wall') continue;
    const distSq = (piece.pos.x - center.x) ** 2 + (piece.pos.z - center.z) ** 2;
    if (distSq < 16 || distSq > 440) continue;
    if (piece.half.y < 1.2) continue;
    coverCandidates.push({
      x: piece.pos.x,
      z: piece.pos.z,
      halfX: piece.half.x,
      halfZ: piece.half.z,
      baseY: piece.pos.y - piece.half.y,
      topY: piece.pos.y + piece.half.y,
    });
    if (coverCandidates.length >= 4) break;
  }
  while (coverCandidates.length < 4) {
    coverCandidates.push({ x: 9999, z: 9999, halfX: 0.1, halfZ: 0.1, baseY: -100, topY: -99 });
  }

  return {
    sealWest: clone(southHold),
    sealEast: clone(northHold),
    boonDais: daisPos,
    bossThrone: clone(center),
    updrafts: [
      v3(center.x - 10, center.y, center.z + 10),
      v3(center.x + 10, center.y, center.z + 10),
      v3(center.x - 10, center.y, center.z - 10),
      v3(center.x + 10, center.y, center.z - 10),
    ],
    lavaVents: [
      v3(center.x - 8, center.y, center.z + 8),
      v3(center.x + 8, center.y, center.z + 8),
      v3(center.x - 8, center.y, center.z - 8),
      v3(center.x + 8, center.y, center.z - 8),
    ],
    extractionBeacon: clone(center),
    sanctumPillars: [
      coverCandidates[0]!,
      coverCandidates[1]!,
      coverCandidates[2]!,
      coverCandidates[3]!,
    ],
    throneRadius: 15.0,
    lavaY: -99,
    floorY: center.y,
    throneY: center.y,
    galleryY: center.y + 4.0,
    updraftRadius: 2.0,
    updraftHeight: 6.0,
    lavaVentRadius: 2.2,
  };
};
