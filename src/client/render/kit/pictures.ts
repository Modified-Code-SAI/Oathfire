// The pictures the effects draw for themselves once and keep (a pane of force, cracks, the Aegis's shell, a totem's reach,
// the rogue's mark), and the paints made from them.

import * as THREE from 'three';
import { type Effects, type RGB, canvasMap } from '../fx';

let paneTexture: THREE.Texture | null = null;

/** A pane of force: a bright edge, a soft glow inside it, and a slant of sheen. */
export const paneMap = (): THREE.Texture =>
  (paneTexture ??= canvasMap(256, (g) => {
    const edge = g.createLinearGradient(0, 0, 256, 256);
    edge.addColorStop(0, 'rgba(255,255,255,0.1)');
    edge.addColorStop(0.5, 'rgba(255,255,255,0.3)');
    edge.addColorStop(1, 'rgba(255,255,255,0.08)');
    g.fillStyle = edge;
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = `rgba(255,255,255,${0.9 * Math.pow(1 - i / 26, 2.4)})`;
      g.lineWidth = 2;
      g.strokeRect(1 + i * 2, 1 + i * 2, 254 - i * 4, 254 - i * 4);
    }
  }));

let crackTexture: THREE.Texture | null = null;

/**
 * A wall of light worn near to breaking: bright cracks running out from a few blows, with forks off them. Drawn over
 * the wall in light, so the light is seen to leak through where it is splitting.
 */
export const crackMap = (): THREE.Texture =>
  (crackTexture ??= canvasMap(256, (g) => {
    // The same cracks every time: a small fixed roll of the dice.
    let seed = 7;
    const roll = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.shadowColor = 'rgba(255,255,255,0.8)';
    g.shadowBlur = 6;
    const crack = (x: number, y: number, a: number, length: number, width: number, forks: number): void => {
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(x, y);
      for (let run = 0; run < length; ) {
        // Straight runs that break off at a sharp angle now and then, as glass splits; not the wander of a bolt.
        const step = 8 + roll() * 14;
        if (roll() < 0.45) a += (roll() - 0.5) * 1.3;
        x += Math.cos(a) * step;
        y += Math.sin(a) * step;
        run += step;
        g.lineTo(x, y);
        if (forks > 0 && roll() < 0.12) {
          g.stroke();
          crack(x, y, a + (roll() < 0.5 ? -1 : 1) * (0.5 + roll() * 0.6), length * 0.4, Math.max(1, width * 0.6), forks - 1);
          g.lineWidth = width;
          g.beginPath();
          g.moveTo(x, y);
        }
      }
      g.stroke();
    };
    for (const [x, y] of [[70, 110], [180, 70], [150, 190]] as const) {
      const spokes = 4 + Math.floor(roll() * 3);
      for (let i = 0; i < spokes; i++) crack(x, y, (i / spokes) * Math.PI * 2 + roll() * 0.8, 35 + roll() * 55, 2.4, 2);
    }
  }));

/**
 * How much of the Aegis shows where its shell faces the eye straight on. A dome is seen by its edge, where the eye
 * looks along the shell, and only faintly across its face, so a fight seen through it, or from close beside it, is
 * not washed out in gold.
 */
const DOME_FACE = 0.22;

/** How far out from the Aegis, in metres, the eye must be to see it at its full strength. */
export const DOME_NEAR = 5;

/** The Aegis's material: its picture, brightest where its shell is seen edge on. */
export const domeMat = (fx: Effects, color: RGB): THREE.MeshBasicMaterial => edgeLit(fx.drawnMat(domeMap(), color, 0.24, true));

/** Makes a see-through shell show most where it is seen edge on, and only `DOME_FACE` of itself where it faces the eye. */
export const edgeLit = (mat: THREE.MeshBasicMaterial): THREE.MeshBasicMaterial => {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDomeNormal;\nvarying vec3 vDomeView;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vDomeNormal = normalize(normalMatrix * normal);\n  vDomeView = -mvPosition.xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDomeNormal;\nvarying vec3 vDomeView;')
      .replace(
        '#include <alphamap_fragment>',
        `#include <alphamap_fragment>
  float domeFacing = abs(dot(normalize(vDomeNormal), normalize(vDomeView)));
  diffuseColor.a *= mix(${DOME_FACE.toFixed(2)}, 1.0, pow(1.0 - domeFacing, 2.0));`,
      );
  };
  mat.customProgramCacheKey = () => 'aegis-edge';
  return mat;
};

let domeTexture: THREE.Texture | null = null;

/**
 * The Aegis over a hemisphere, from its crown (the top of the picture) to where it meets the ground (the bottom): a
 * bright band at its foot that fades going up, crossed by faint ribs and rings of light, so it reads as a shell.
 */
const domeMap = (): THREE.Texture =>
  (domeTexture ??= canvasMap(256, (g) => {
    const rise = g.createLinearGradient(0, 256, 0, 0);
    rise.addColorStop(0, 'rgba(255,255,255,1)');
    rise.addColorStop(0.08, 'rgba(255,255,255,0.7)');
    rise.addColorStop(0.35, 'rgba(255,255,255,0.32)');
    rise.addColorStop(1, 'rgba(255,255,255,0.22)');
    g.fillStyle = rise;
    g.fillRect(0, 0, 256, 256);
    g.lineWidth = 2;
    // Ribs from the crown down; they meet at the top, so they thin out toward it.
    for (let x = 0; x < 256; x += 16) {
      const rib = g.createLinearGradient(0, 256, 0, 0);
      rib.addColorStop(0, 'rgba(255,255,255,0.55)');
      rib.addColorStop(1, 'rgba(255,255,255,0.05)');
      g.strokeStyle = rib;
      g.beginPath();
      g.moveTo(x + 1, 0);
      g.lineTo(x + 1, 256);
      g.stroke();
    }
    for (const [y, a] of [[64, 0.25], [128, 0.35], [192, 0.45]] as const) {
      g.fillStyle = `rgba(255,255,255,${a})`;
      g.fillRect(0, y, 256, 2);
    }
  }));

let auraTexture: THREE.Texture | null = null;

/** The reach of a totem: a thin bright line at the edge and a breath of light just inside it. */
export const auraMap = (): THREE.Texture =>
  (auraTexture ??= canvasMap(512, (g, mid) => {
    const glow = g.createRadialGradient(mid, mid, mid * 0.72, mid, mid, mid * 0.98);
    glow.addColorStop(0, 'rgba(255,255,255,0)');
    glow.addColorStop(1, 'rgba(255,255,255,0.3)');
    g.fillStyle = glow;
    g.beginPath();
    g.arc(mid, mid, mid * 0.98, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,1)';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(mid, mid, mid * 0.965, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 3;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      g.beginPath();
      g.moveTo(mid + Math.cos(a) * mid * 0.9, mid + Math.sin(a) * mid * 0.9);
      g.lineTo(mid + Math.cos(a) * mid * 0.965, mid + Math.sin(a) * mid * 0.965);
      g.stroke();
    }
  }));

let markTexture: THREE.Texture | null = null;

/** The rogue's mark: a narrowed eye in a diamond. */
export const markMap = (): THREE.Texture =>
  (markTexture ??= canvasMap(128, (g, mid) => {
    g.strokeStyle = 'rgba(255,255,255,1)';
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.lineWidth = 7;
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(mid, 8);
    g.lineTo(120, mid);
    g.lineTo(mid, 120);
    g.lineTo(8, mid);
    g.closePath();
    g.fill();
    g.stroke();
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(34, mid);
    g.quadraticCurveTo(mid, mid - 26, 94, mid);
    g.quadraticCurveTo(mid, mid + 26, 34, mid);
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,1)';
    g.beginPath();
    g.ellipse(mid, mid, 5, 12, 0, 0, Math.PI * 2);
    g.fill();
  }));
