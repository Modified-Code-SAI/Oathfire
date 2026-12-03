// Props as they are seen: each model (assets/props) stood where a map's list puts it.
//
// A model is fetched once however many times it stands in the yard, and every copy shares its shape
// and its picture. Their solid shapes are not here: the rules get those from sim/maps/props.ts.

import * as THREE from 'three';
import type { PropSpot } from '../../sim/map';
import { loadFile } from './heroModel';

export class YardProps {
  readonly group = new THREE.Group();
  /** Settles once every prop is standing, or has failed to arrive. */
  readonly ready: Promise<void>;

  constructor(spots: PropSpot[]) {
    this.group.name = 'props';
    const kinds = [...new Set(spots.map((spot) => spot.kind))];
    this.ready = Promise.all(kinds.map(async (kind) => {
      const file = await loadFile(`props/${kind}.glb`);
      file.scene.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (mesh.isMesh) mesh.castShadow = mesh.receiveShadow = true;
      });
      for (const spot of spots) {
        if (spot.kind !== kind) continue;
        const copy = file.scene.clone();
        copy.position.set(spot.x, spot.y ?? 0, spot.z);
        copy.rotation.y = spot.yaw;
        // Nothing here ever moves, so each is worked out once.
        copy.updateMatrixWorld(true);
        copy.traverse((node) => {
          node.matrixAutoUpdate = false;
        });
        this.group.add(copy);
      }
    })).then(() => undefined).catch((error: unknown) => console.warn('Oathfire: the props did not load.', error));
  }
}
