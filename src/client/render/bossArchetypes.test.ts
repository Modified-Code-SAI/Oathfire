import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CAMPAIGN_CHAPTERS, type BossVisualArchetype } from '../../sim/campaign';
import { createCampaignBossRig } from './bossArchetypes';

const ALL_ARCHETYPES: readonly BossVisualArchetype[] = [
  'warlord',
  'kilnHerald',
  'inquisitor',
  'forgemaster',
  'blightstalker',
  'revenant',
  'sentinel',
  'sovereign',
];

describe('6-Act Campaign Sculpted 3D Boss Archetypes', () => {
  it('constructs distinct grounded PBR rigs with weakpoints and clean disposal for all 6 archetypes', () => {
    const names = new Set<string>();
    const meshCounts = new Map<BossVisualArchetype, number>();

    for (const arch of ALL_ARCHETYPES) {
      const rig = createCampaignBossRig(arch, { armorHex: 0x352a2e, accentHex: 0xff8828 });
      names.add(rig.root.name);
      rig.root.updateMatrixWorld(true);

      let count = 0;
      rig.root.traverse((n) => {
        if ((n as THREE.Mesh).isMesh) count++;
      });
      meshCounts.set(arch, count);

      expect(count).toBeGreaterThanOrEqual(20);
      expect(rig.parts.weakpointCore).toBeDefined();
      expect(rig.parts.weakpointHalo).toBeDefined();
      expect(rig.parts.contactShadow).toBeDefined();
      expect(rig.parts.emissiveMaterials.length).toBeGreaterThanOrEqual(2);

      const box = new THREE.Box3().setFromObject(rig.root);
      expect(box.max.y - box.min.y).toBeGreaterThan(2.5);
      expect(box.min.y).toBeGreaterThan(-0.6);

      rig.dispose();
    }

    expect(names.size).toBe(ALL_ARCHETYPES.length);
    // Confirm every chapter's boss archetype maps to one of the 6 sculpted rigs
    for (const ch of CAMPAIGN_CHAPTERS) {
      expect(ALL_ARCHETYPES).toContain(ch.boss.archetype);
    }
  });
});
