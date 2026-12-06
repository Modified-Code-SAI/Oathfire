// The gate wards' glow is drawn with two looks made once for the whole game, shared by every ward of every match
// and never thrown away: thrown away at the end of a match, three forgot their shader code, and the next match's
// wards had their shaders built anew at its start and kept for good, two more each match without end.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { WardVisuals } from '../src/client/render/wards';
import { MATCH_MAPS } from '../src/sim/maps';

const materialsOf = (v: WardVisuals): Set<THREE.Material> => {
  const out = new Set<THREE.Material>();
  v.group.traverse((o) => {
    if (o instanceof THREE.Mesh) out.add(o.material as THREE.Material);
  });
  return out;
};

describe('the gate wards as seen', () => {
  it('use the same two looks match after match, and never throw them away', () => {
    const maps = Object.values(MATCH_MAPS).filter((m) => m.wards?.length);
    expect(maps.length).toBeGreaterThan(1);
    const seen = new Set<THREE.Material>();
    const thrown: THREE.Material[] = [];
    for (const map of [...maps, ...maps]) {
      const v = new WardVisuals(map.wards!);
      for (const mine of [0, 1]) {
        v.update(mine, 1);
        for (const m of materialsOf(v)) {
          if (!seen.has(m)) m.addEventListener('dispose', () => thrown.push(m));
          seen.add(m);
        }
      }
      v.dispose();
    }
    // A veil and a threshold for one's own team, and the same for the other team: four, however many matches.
    expect(seen.size).toBe(4);
    expect(thrown).toEqual([]);
  });

  it('shows one team in its own colours and the other in the enemy colour, whichever side the player is on', () => {
    const map = Object.values(MATCH_MAPS).find((m) => m.wards?.length)!;
    const v = new WardVisuals(map.wards!);
    const colourOf = (team: number): string => {
      const mesh = v.group.children[map.wards!.findIndex((w) => w.team === team) * 2] as THREE.Mesh;
      return (mesh.material as THREE.ShaderMaterial).uniforms.color!.value.getHexString();
    };
    v.update(0, 1);
    const own = colourOf(0), foe = colourOf(1);
    expect(own).not.toBe(foe);
    v.update(1, 1);
    expect(colourOf(1)).toBe(own);
    expect(colourOf(0)).toBe(foe);
    v.dispose();
  });
});
