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

  // Check if a candidate XZ position at ground `y` is clear of solid pedestals/pillars/shrine bowls.
  const isClearOfObstacles = (x: number, y: number, z: number, pad = 1.75): boolean => {
    for (const p of map.pieces) {
      if (p.shape === 'box') {
        const minY = p.pos.y - p.half.y;
        const maxY = p.pos.y + p.half.y;
        if (maxY <= y + 0.35 || minY >= y + 4.2) continue;
        if (Math.abs(x - p.pos.x) < p.half.x + pad && Math.abs(z - p.pos.z) < p.half.z + pad) return false;
      } else if (p.shape === 'cylinder') {
        const minY = p.pos.y - p.halfHeight;
        const maxY = p.pos.y + p.halfHeight;
        if (maxY <= y + 0.35 || minY >= y + 4.2) continue;
        if (Math.hypot(x - p.pos.x, z - p.pos.z) < p.radius + pad) return false;
      }
    }
    return true;
  };

  const clearSpotNear = (anchor: { x: number; y: number; z: number }): ReturnType<typeof v3> => {
    const offsets: readonly [number, number][] = [
      [0, 0],
      [0, 3.2], [0, -3.2], [3.2, 0], [-3.2, 0],
      [2.6, 2.6], [-2.6, 2.6], [2.6, -2.6], [-2.6, -2.6],
      [0, 5.2], [0, -5.2], [5.2, 0], [-5.2, 0],
      [4.2, 4.2], [-4.2, 4.2], [4.2, -4.2], [-4.2, -4.2],
    ];
    for (const pad of [2.8, 1.75] as const) {
      for (const [dx, dz] of offsets) {
        if (isClearOfObstacles(anchor.x + dx, anchor.y, anchor.z + dz, pad)) {
          return v3(anchor.x + dx, anchor.y, anchor.z + dz);
        }
      }
    }
    return clone(anchor);
  };

  // Valley realms place a tall central stone fire-bowl right on `center` ([0, y, 0]).
  // Anchor the Story Boss Throne and both Oath Seals in guaranteed open sightlines clear of masonry!
  const throneCandidates = [
    v3(center.x, center.y, center.z - 6.5),
    v3(center.x, center.y, center.z + 6.5),
    v3(center.x + 6.5, center.y, center.z),
    v3(center.x - 6.5, center.y, center.z),
    v3(northHold.x, northHold.y, northHold.z),
    clone(center),
  ];
  const bossThrone = throneCandidates.find((c) => isClearOfObstacles(c.x, c.y, c.z)) ?? v3(center.x, center.y, center.z - 6.5);
  const sealWest = clearSpotNear(southHold);
  const sealEast = clearSpotNear(northHold);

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
    sealWest,
    sealEast,
    boonDais: daisPos,
    bossThrone,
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
