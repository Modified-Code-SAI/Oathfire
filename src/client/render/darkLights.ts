// The effects keep two point lights for flashes (a fireball's burst, a hammer's strike). They stay in the scene
// at nothing between flashes, so that switching them on never has to rebuild every shader, and they reach only 16
// metres. Three still works out each one's light for every dot drawn, even when it adds nothing. This changes
// the shared lines every lit material uses so that a point light is skipped wherever it gives no light: whenever it
// is dark, and beyond its reach when it is lit. What it would have added there is exactly nothing, so the picture
// is the same.

import * as THREE from 'three';

const chunks = THREE.ShaderChunk as Record<string, string>;
const CALL = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
const begin = chunks.lights_fragment_begin!;
// The first light worked out after a point light's distance is the point light's own.
const at = begin.indexOf(CALL, begin.indexOf('getPointLightInfo'));
if (at < 0) throw new Error('three has changed how point lights are drawn; see darkLights.ts');
chunks.lights_fragment_begin = `${begin.slice(0, at)}if ( directLight.visible ) ${begin.slice(at)}`;
