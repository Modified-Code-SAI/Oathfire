import { describe, expect, it } from 'vitest';
import { type BoxPiece, type Piece, box, ramp } from '../../sim/map';
import { MATCH_MAPS } from '../../sim/maps';
import { cornerCut, earthOnGround, flooredOver, groundLaid, insideRamps, rampFloor, roofRunsOn, siteFor } from './site';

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

const v = (x: number, y: number, z: number): { x: number; y: number; z: number } => ({ x, y, z });
/** A block from corner to corner. */
const block = (x1: number, x2: number, y1: number, y2: number, z1: number, z2: number, style: BoxPiece['style'] = 'slab'): BoxPiece =>
  box(v((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2), v((x2 - x1) / 2, (y2 - y1) / 2, (z2 - z1) / 2), 'stone', style);

describe('the solid ground inside a ramp', () => {
  // A stone ramp 4 m wide that climbs 3 m over 9 m, from z = 9 down to z = 0.
  const stair = ramp(v(0, 0, 9), v(0, 3, 0), 4, 'stone');
  const inside = block(-2, 2, 0, 1.9, 0, 3);

  it('is not drawn: its sides lie in the planes of the ramp\'s own sides, and the two would flicker', () => {
    expect(insideRamps([stair, inside], false).has(inside)).toBe(true);
  });

  it('is still drawn where any of it shows: wider than the ramp, over its surface, past its head or under its body', () => {
    const wider = block(-2.2, 2, 0, 1.9, 0, 3);
    const taller = block(-2, 2, 0, 2.2, 0, 3);
    const past = block(-2, 2, 0, 1.9, -1, 3);
    const deeper = block(-2, 2, -1, 1.9, 0, 3);
    const hidden = insideRamps([stair, wider, taller, past, deeper], false);
    for (const piece of [wider, taller, past, deeper]) expect(hidden.has(piece)).toBe(false);
    // In the yard a stone ramp is drawn down to the ground and no further.
    expect(rampFloor(stair, false)).toBeCloseTo(-0.4);
    expect(rampFloor(stair, true)).toBe(0);
  });

  it('is drawn under a timber ramp, which is open underneath', () => {
    const boards = ramp(v(0, 0, 9), v(0, 3, 0), 4, 'wood');
    expect(rampFloor(boards, false)).toBeNull();
    expect(insideRamps([boards, inside], false).size).toBe(0);
  });

  it('is found under the stone ramps of every match map that fills them, and each piece found is under its ramp', () => {
    for (const id of ['vowbridge', 'bellgarth', 'fanewood', 'hewnhollow']) {
      const map = MATCH_MAPS[id]!;
      const hidden = insideRamps(map.pieces, false);
      expect(hidden.size, id).toBeGreaterThan(4);
      const ramps = map.pieces.filter((p): p is BoxPiece => p.shape === 'box' && !!p.ramp && p.style === 'ramp' && p.surface !== 'wood');
      for (const piece of hidden) {
        if (piece.shape !== 'box') throw new Error('only boxes are hidden');
        // Every top corner of the piece is under the walking surface of some one ramp, and within its width.
        const under = ramps.some((r) => {
          const { from, to, width } = r.ramp!;
          const alongZ = Math.abs(to.z - from.z) > Math.abs(to.x - from.x);
          return [-1, 1].every((sx) => [-1, 1].every((sz) => {
            const x = piece.pos.x + sx * piece.half.x, z = piece.pos.z + sz * piece.half.z;
            const [s, foot, head, side, across] = alongZ ? [z, from.z, to.z, x, from.x] : [x, from.x, to.x, z, from.z];
            const t = (s - foot) / (head - foot);
            return t > -0.001 && t < 1.001 && Math.abs(side - across) < width / 2 + 0.01 && piece.pos.y + piece.half.y < from.y + (to.y - from.y) * t + 0.01;
          }));
        });
        expect(under, `${id}: a ${piece.style} at ${piece.pos.x}, ${piece.pos.y}, ${piece.pos.z}`).toBe(true);
      }
    }
  });
});

describe('a wall with a floor laid over it at its own height', () => {
  it('is known, so that it can stop under the boards: the barn walls under the decks of Vowbridge', () => {
    const map = MATCH_MAPS.vowbridge!;
    const barns = map.pieces.filter((p): p is BoxPiece => p.shape === 'box' && p.style === 'barn');
    const under = barns.filter((p) => flooredOver(map.pieces, p));
    expect(under.length).toBeGreaterThan(8);
    for (const wall of under) {
      const top = wall.pos.y + wall.half.y;
      expect(map.pieces.some((p) => p.shape === 'box' && p.style === 'deck' && Math.abs(p.pos.y + p.half.y - top) < 0.005)).toBe(true);
    }
  });

  it('is not said of a wall that only stands beside a floor, or under one', () => {
    const wall = block(0, 0.5, 0, 3, 0, 6, 'barn');
    expect(flooredOver([wall, block(0.5, 6, 2.7, 3, 0, 6, 'deck')], wall)).toBe(false);
    expect(flooredOver([wall, block(-1, 6, 3, 3.3, 0, 6, 'deck')], wall)).toBe(false);
    expect(flooredOver([wall, block(-1, 6, 2.7, 3, 0, 6, 'deck')], wall)).toBe(true);
  });
});

describe('one long roof given as two pieces', () => {
  it('meets end to end: the hall of Bellgarth, whose halves each stood out over the other and flickered', () => {
    const map = MATCH_MAPS.bellgarth!;
    const roofs = map.pieces.filter((p): p is BoxPiece => p.shape === 'box' && p.style === 'roof');
    const joined = roofs.filter((p) => roofRunsOn(map.pieces, p, -1) || roofRunsOn(map.pieces, p, 1));
    expect(joined.length).toBeGreaterThanOrEqual(2);
    // No roof is carried on at both ends, and each that is carried on has a twin carried on at the other end.
    for (const roof of joined) expect(roofRunsOn(map.pieces, roof, -1) && roofRunsOn(map.pieces, roof, 1)).toBe(false);
    expect(joined.filter((p) => roofRunsOn(map.pieces, p, -1)).length).toBe(joined.filter((p) => roofRunsOn(map.pieces, p, 1)).length);
  });

  it('keeps its overhang where it stands alone, or where the roof beside it is another roof', () => {
    const one = block(0, 6, 5, 5.4, 0, 10, 'roof');
    expect(roofRunsOn([one], one, 1)).toBe(false);
    expect(roofRunsOn([one, block(0, 6, 5, 5.4, 10, 20, 'roof')], one, 1)).toBe(true);
    expect(roofRunsOn([one, block(0, 6, 5, 5.4, 10, 20, 'roof')], one, -1)).toBe(false);
    // Narrower, higher, or with a gap between: a roof of its own.
    expect(roofRunsOn([one, block(0, 5, 5, 5.4, 10, 20, 'roof')], one, 1)).toBe(false);
    expect(roofRunsOn([one, block(0, 6, 6, 6.4, 10, 20, 'roof')], one, 1)).toBe(false);
    expect(roofRunsOn([one, block(0, 6, 5, 5.4, 11, 20, 'roof')], one, 1)).toBe(false);
  });
});

describe('boarded walls that meet at a corner', () => {
  // Two walls 0.6 m thick round the south-west corner of a barn: one along Z, one along X, both to the corner.
  const west = block(9, 9.6, 1, 6, 20, 31, 'barn');
  const south = block(9, 14, 1, 6, 30.4, 31, 'barn');

  it('do not both draw the corner: the wall along Z keeps it, and the one along X stops at its face', () => {
    expect(cornerCut([west, south], west)).toEqual([0, 0]);
    const [lo, hi] = cornerCut([west, south], south);
    expect(lo).toBeCloseTo(0.6);
    expect(hi).toBe(0);
  });

  it('stop at the face of a wall that runs on past them, whichever way they run', () => {
    const through = block(0, 20, 1, 6, 30.4, 31, 'barn');
    const butting = block(9, 9.6, 1, 6, 20, 31, 'barn');
    expect(cornerCut([through, butting], through)).toEqual([0, 0]);
    const [lo, hi] = cornerCut([through, butting], butting);
    expect(lo).toBe(0);
    expect(hi).toBeCloseTo(0.6);
  });

  it('are left whole where the other wall is lower, apart from them, or of another kind', () => {
    expect(cornerCut([south, block(9, 9.6, 1, 4, 20, 31, 'barn')], south)).toEqual([0, 0]);
    expect(cornerCut([south, block(8, 8.6, 1, 6, 20, 31, 'barn')], south)).toEqual([0, 0]);
    expect(cornerCut([south, block(9, 9.6, 1, 6, 20, 31, 'archside')], south)).toEqual([0, 0]);
  });

  it('leave no two boarded walls of a match map drawn through each other\'s end', () => {
    for (const map of Object.values(MATCH_MAPS)) {
      const barns = map.pieces.filter((p): p is BoxPiece => p.shape === 'box' && p.style === 'barn');
      for (const wall of barns) {
        const [lo, hi] = cornerCut(map.pieces, wall);
        const length = 2 * Math.max(wall.half.x, wall.half.z);
        // Never more than the thickness of a wall, and never the whole wall.
        expect(lo + hi, `${map.id}: a barn wall at ${wall.pos.x}, ${wall.pos.z}`).toBeLessThan(Math.min(length, 2.5));
      }
    }
  });
});
