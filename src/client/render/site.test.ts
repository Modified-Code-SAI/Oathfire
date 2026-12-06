import { describe, expect, it } from 'vitest';
import type { Piece } from '../../sim/map';
import { MATCH_MAPS } from '../../sim/maps';
import { earthOnGround, groundLaid, siteFor } from './site';

const top = (piece: Piece): number => piece.pos.y + (piece.shape === 'box' ? piece.half.y : piece.halfHeight);

describe('the walkways painted on the ground', () => {
  it('have nothing else drawn flat at their height to flicker through them, on any map', () => {
    for (const map of Object.values(MATCH_MAPS)) {
      const site = siteFor(map);
      for (const piece of map.pieces) {
        if (piece.shape !== 'box' || piece.ramp || piece.style === 'ground' || piece.style === 'barrier') continue;
        if (Math.abs(top(piece)) > 0.02 || !groundLaid(site, piece.pos.z - piece.half.z, piece.pos.z + piece.half.z, piece.pos.x - piece.half.x, piece.pos.x + piece.half.x)) continue;
        expect(earthOnGround(site, piece), `${map.id}: a ${piece.style} with its top on the ground at ${piece.pos.x}, ${piece.pos.z}`).toBe(true);
      }
    }
  });

  it('leave raised ground alone: the banks of Harrowmill and the terraces of Bellgarth are still drawn', () => {
    for (const id of ['harrowmill', 'bellgarth']) {
      const map = MATCH_MAPS[id]!;
      const raised = map.pieces.filter((p) => p.style === 'earth' && top(p) > 0.5);
      expect(raised.length).toBeGreaterThan(0);
      for (const piece of raised) expect(earthOnGround(siteFor(map), piece)).toBe(false);
    }
  });

  it('are under the floors of Harrowmill and Bellgarth, which the ground now draws', () => {
    for (const id of ['harrowmill', 'bellgarth']) {
      const map = MATCH_MAPS[id]!;
      expect(map.pieces.filter((p) => earthOnGround(siteFor(map), p)).length).toBe(2);
    }
  });

  it('on a quarry map, only count as ground outside the hollow', () => {
    const site = siteFor(MATCH_MAPS.hewnhollow!);
    expect(groundLaid(site, 34, 61.5, -25.5, 25.5)).toBe(true);
    expect(groundLaid(site, 0, 34, 26, 40)).toBe(true);
    expect(groundLaid(site, 11, 34, -5, 5)).toBe(false);
  });

  it('on a river map, only count as ground out on the banks', () => {
    const site = siteFor(MATCH_MAPS.vowbridge!);
    expect(groundLaid(site, 70, 90)).toBe(true);
    expect(groundLaid(site, -90, -70)).toBe(true);
    expect(groundLaid(site, -10, 10)).toBe(false);
  });
});

describe('the grass', () => {
  it('grows in every team\'s court where it starts, on every map whose courts are not paved', () => {
    for (const map of Object.values(MATCH_MAPS)) {
      const site = siteFor(map);
      // Vowbridge's courts are at the ends of its bridge, paved over the water.
      if (site.water) continue;
      for (const spawn of map.spawns) {
        const { x, y, z } = spawn.pos;
        const lawn = site.lawns.find((l) => (l.kind ?? 'grass') === 'grass' && x > l.x1 && x < l.x2 && z > l.z1 && z < l.z2 && Math.abs(l.y - y) < 0.3);
        expect(lawn, `${map.id}: the start at ${x}, ${z}`).toBeDefined();
      }
    }
  });
});
