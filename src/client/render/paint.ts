// The Storybook Painterly surface look. Textures are painted in code, one brush
// dab at a time, then projected onto every surface from three sides so nothing
// needs unwrapping. Lighting is broken into soft painted bands instead of a
// smooth gradient, with the edge of each band wobbling like a brush stroke.

import * as THREE from 'three';

/** Small repeatable random number source, so the art is the same on every load. */
export const rng = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

type Range = [number, number];
const pick = (r: () => number, [lo, hi]: Range): number => lo + (hi - lo) * r();

interface DabLayer {
  count: number;
  hue: Range;
  sat: Range;
  light: Range;
  alpha: Range;
  /** Stroke length in pixels at 512 texture size. */
  size: Range;
  /** Width as a share of length. */
  aspect: Range;
  /** Centre angle and spread in radians. Omit for any direction. */
  angle?: number;
  spread?: number;
  /** Soft dabs fade at the edge; hard dabs read as distinct strokes. */
  soft?: boolean;
}

interface PaintSpec {
  base: string;
  /** Optional shapes painted over the base, before the dab layers. */
  under?: (ctx: CanvasRenderingContext2D, r: () => number) => void;
  layers: DabLayer[];
}

const TEX_SIZE = 512;

const drawDab = (ctx: CanvasRenderingContext2D, x: number, y: number, length: number, width: number, angle: number, color: string, alpha: number, soft: boolean): void => {
  // Draw wrapped copies so the texture tiles with no seam.
  for (let ox = -1; ox <= 1; ox++) {
    for (let oy = -1; oy <= 1; oy++) {
      const px = x + ox * TEX_SIZE, py = y + oy * TEX_SIZE;
      if (px < -length || px > TEX_SIZE + length || py < -length || py > TEX_SIZE + length) continue;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(angle);
      ctx.scale(length / 2, width / 2);
      ctx.globalAlpha = alpha;
      if (soft) {
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStop(0, color);
        g.addColorStop(0.55, color);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(-1, -1, 2, 2);
      } else {
        ctx.fillStyle = color;
        ctx.beginPath();
        // A stroke shape: blunt at one end, tapering at the other.
        ctx.moveTo(-1, -0.55);
        ctx.quadraticCurveTo(0.1, -1.05, 1, -0.2);
        ctx.quadraticCurveTo(1.08, 0.1, 0.95, 0.3);
        ctx.quadraticCurveTo(0, 1.05, -1, 0.6);
        ctx.quadraticCurveTo(-1.12, 0, -1, -0.55);
        ctx.fill();
      }
      ctx.restore();
    }
  }
};

const paintCanvas = (spec: PaintSpec, seed: number): HTMLCanvasElement => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TEX_SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  const r = rng(seed);
  spec.under?.(ctx, r);
  for (const layer of spec.layers) {
    for (let i = 0; i < layer.count; i++) {
      const length = pick(r, layer.size);
      const width = length * pick(r, layer.aspect);
      const angle = layer.angle === undefined ? r() * Math.PI * 2 : layer.angle + (r() - 0.5) * 2 * (layer.spread ?? 0.3);
      const color = `hsl(${pick(r, layer.hue).toFixed(1)}, ${pick(r, layer.sat).toFixed(1)}%, ${pick(r, layer.light).toFixed(1)}%)`;
      drawDab(ctx, r() * TEX_SIZE, r() * TEX_SIZE, length, width, angle, color, pick(r, layer.alpha), layer.soft === true);
    }
  }
  return canvas;
};

/** Rounded paving stones on a jittered grid, each with a lit corner and a shaded one. */
const drawCobbles = (ctx: CanvasRenderingContext2D, r: () => number): void => {
  const cells = 7;
  const cell = TEX_SIZE / cells;
  for (let gy = 0; gy < cells; gy++) {
    for (let gx = 0; gx < cells; gx++) {
      const cx = (gx + 0.5 + (r() - 0.5) * 0.3 + (gy % 2) * 0.5) * cell;
      const cy = (gy + 0.5 + (r() - 0.5) * 0.3) * cell;
      const radius = cell * (0.4 + r() * 0.08);
      const cool = r() < 0.28;
      const hue = cool ? 215 + r() * 25 : 24 + r() * 22;
      const sat = cool ? 12 + r() * 10 : 20 + r() * 16;
      const light = 56 + r() * 16;
      const corners: Array<[number, number]> = [];
      const n = 9;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const k = radius * (0.86 + r() * 0.22);
        corners.push([Math.cos(a) * k, Math.sin(a) * k * (0.86 + r() * 0.1)]);
      }
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const px = cx + ox * TEX_SIZE, py = cy + oy * TEX_SIZE;
          if (px < -cell || px > TEX_SIZE + cell || py < -cell || py > TEX_SIZE + cell) continue;
          const shape = (scale: number, dx: number, dy: number): void => {
            ctx.beginPath();
            for (let i = 0; i <= n; i++) {
              const [x0, y0] = corners[i % n]!;
              const [x1, y1] = corners[(i + 1) % n]!;
              const mx = px + dx + ((x0 + x1) / 2) * scale, my = py + dy + ((y0 + y1) / 2) * scale;
              if (i === 0) ctx.moveTo(mx, my);
              else ctx.quadraticCurveTo(px + dx + x0 * scale, py + dy + y0 * scale, mx, my);
            }
            ctx.closePath();
          };
          ctx.globalAlpha = 1;
          ctx.fillStyle = `hsl(${hue}, ${sat}%, ${light}%)`;
          shape(1, 0, 0);
          ctx.fill();
          ctx.globalAlpha = 0.45;
          ctx.fillStyle = `hsl(${hue + 8}, ${sat + 8}%, ${light + 13}%)`;
          shape(0.62, -radius * 0.16, -radius * 0.18);
          ctx.fill();
          ctx.globalAlpha = 0.3;
          ctx.fillStyle = `hsl(245, 22%, ${light - 20}%)`;
          shape(0.5, radius * 0.3, radius * 0.32);
          ctx.fill();
        }
      }
    }
  }
  ctx.globalAlpha = 1;
};

const toTexture = (canvas: HTMLCanvasElement, color: boolean): THREE.CanvasTexture => {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
};

// Palette notes: warm lights lean toward yellow, shadows toward blue-violet,
// and every surface carries a few dabs of its neighbours' colours.
const SPECS = {
  stone: {
    base: 'hsl(34, 20%, 64%)',
    layers: [
      { count: 90, hue: [205, 235], sat: [18, 30], light: [50, 62], alpha: [0.18, 0.4], size: [50, 130], aspect: [0.35, 0.7], soft: true },
      { count: 110, hue: [30, 48], sat: [28, 48], light: [62, 76], alpha: [0.2, 0.45], size: [30, 90], aspect: [0.3, 0.6] },
      { count: 70, hue: [250, 280], sat: [14, 26], light: [54, 66], alpha: [0.15, 0.32], size: [30, 80], aspect: [0.3, 0.6] },
      { count: 60, hue: [40, 52], sat: [35, 55], light: [78, 88], alpha: [0.2, 0.4], size: [16, 46], aspect: [0.25, 0.5] },
      { count: 40, hue: [225, 250], sat: [18, 30], light: [34, 44], alpha: [0.2, 0.4], size: [10, 40], aspect: [0.15, 0.35] },
    ],
  },
  wood: {
    base: 'hsl(27, 46%, 40%)',
    layers: [
      { count: 120, hue: [18, 30], sat: [40, 55], light: [26, 36], alpha: [0.25, 0.5], size: [70, 190], aspect: [0.06, 0.16], angle: 0, spread: 0.12 },
      { count: 120, hue: [30, 42], sat: [50, 66], light: [50, 62], alpha: [0.2, 0.45], size: [60, 170], aspect: [0.06, 0.14], angle: 0, spread: 0.12 },
      { count: 50, hue: [8, 18], sat: [45, 60], light: [36, 46], alpha: [0.15, 0.35], size: [40, 120], aspect: [0.1, 0.2], angle: 0, spread: 0.2 },
      { count: 30, hue: [250, 275], sat: [20, 35], light: [30, 40], alpha: [0.1, 0.25], size: [40, 110], aspect: [0.2, 0.4], soft: true },
      { count: 40, hue: [38, 48], sat: [60, 75], light: [66, 76], alpha: [0.2, 0.4], size: [20, 70], aspect: [0.05, 0.12], angle: 0, spread: 0.1 },
    ],
  },
  grass: {
    base: 'hsl(96, 46%, 41%)',
    layers: [
      { count: 120, hue: [140, 165], sat: [35, 50], light: [26, 36], alpha: [0.2, 0.42], size: [50, 130], aspect: [0.4, 0.8], soft: true },
      { count: 160, hue: [72, 92], sat: [55, 72], light: [46, 58], alpha: [0.22, 0.5], size: [24, 70], aspect: [0.25, 0.5] },
      { count: 130, hue: [58, 72], sat: [62, 80], light: [58, 68], alpha: [0.2, 0.45], size: [12, 38], aspect: [0.18, 0.4] },
      { count: 60, hue: [165, 185], sat: [35, 50], light: [32, 42], alpha: [0.15, 0.3], size: [20, 60], aspect: [0.25, 0.5] },
      { count: 40, hue: [44, 56], sat: [70, 85], light: [64, 74], alpha: [0.2, 0.4], size: [8, 22], aspect: [0.2, 0.45] },
    ],
  },
  cobble: {
    base: 'hsl(26, 24%, 36%)',
    under: drawCobbles,
    layers: [
      { count: 40, hue: [22, 40], sat: [22, 36], light: [50, 60], alpha: [0.08, 0.2], size: [60, 140], aspect: [0.4, 0.8], soft: true },
      { count: 50, hue: [210, 240], sat: [14, 26], light: [56, 68], alpha: [0.08, 0.2], size: [26, 70], aspect: [0.35, 0.7] },
      { count: 50, hue: [38, 50], sat: [34, 50], light: [74, 84], alpha: [0.1, 0.24], size: [12, 36], aspect: [0.3, 0.6] },
    ],
  },
  plaster: {
    base: 'hsl(42, 52%, 84%)',
    layers: [
      { count: 80, hue: [28, 40], sat: [45, 62], light: [74, 82], alpha: [0.2, 0.4], size: [50, 130], aspect: [0.35, 0.7], soft: true },
      { count: 90, hue: [46, 56], sat: [45, 60], light: [86, 93], alpha: [0.22, 0.45], size: [26, 80], aspect: [0.25, 0.55] },
      { count: 50, hue: [12, 26], sat: [38, 52], light: [76, 84], alpha: [0.14, 0.3], size: [24, 70], aspect: [0.25, 0.5] },
      { count: 50, hue: [215, 240], sat: [22, 36], light: [74, 82], alpha: [0.14, 0.3], size: [24, 70], aspect: [0.3, 0.6] },
    ],
  },
  roofRed: {
    base: 'hsl(12, 64%, 47%)',
    layers: [
      { count: 100, hue: [350, 366], sat: [50, 66], light: [32, 42], alpha: [0.22, 0.45], size: [36, 100], aspect: [0.3, 0.6], soft: true },
      { count: 130, hue: [16, 30], sat: [68, 84], light: [52, 64], alpha: [0.22, 0.48], size: [20, 60], aspect: [0.3, 0.6] },
      { count: 60, hue: [30, 42], sat: [75, 90], light: [64, 74], alpha: [0.2, 0.4], size: [10, 34], aspect: [0.25, 0.5] },
      { count: 40, hue: [265, 290], sat: [25, 40], light: [34, 44], alpha: [0.15, 0.3], size: [20, 56], aspect: [0.25, 0.5] },
    ],
  },
  roofTeal: {
    base: 'hsl(186, 48%, 36%)',
    layers: [
      { count: 100, hue: [205, 225], sat: [40, 55], light: [26, 36], alpha: [0.22, 0.45], size: [36, 100], aspect: [0.3, 0.6], soft: true },
      { count: 130, hue: [168, 184], sat: [50, 66], light: [44, 56], alpha: [0.22, 0.48], size: [20, 60], aspect: [0.3, 0.6] },
      { count: 60, hue: [150, 168], sat: [50, 65], light: [58, 68], alpha: [0.2, 0.4], size: [10, 34], aspect: [0.25, 0.5] },
    ],
  },
  hay: {
    base: 'hsl(44, 72%, 58%)',
    layers: [
      { count: 160, hue: [32, 42], sat: [60, 75], light: [38, 48], alpha: [0.25, 0.5], size: [40, 120], aspect: [0.04, 0.1], angle: 0, spread: 0.25 },
      { count: 180, hue: [46, 56], sat: [78, 92], light: [68, 80], alpha: [0.25, 0.5], size: [40, 110], aspect: [0.04, 0.09], angle: 0, spread: 0.25 },
      { count: 40, hue: [20, 32], sat: [50, 65], light: [40, 50], alpha: [0.12, 0.28], size: [40, 100], aspect: [0.3, 0.6], soft: true },
    ],
  },
  foliage: {
    base: 'hsl(108, 46%, 38%)',
    layers: [
      { count: 110, hue: [150, 175], sat: [40, 55], light: [24, 34], alpha: [0.22, 0.45], size: [40, 110], aspect: [0.4, 0.8], soft: true },
      { count: 170, hue: [78, 98], sat: [55, 72], light: [46, 58], alpha: [0.25, 0.5], size: [22, 60], aspect: [0.4, 0.75] },
      { count: 110, hue: [58, 74], sat: [65, 82], light: [58, 70], alpha: [0.22, 0.45], size: [12, 36], aspect: [0.4, 0.75] },
    ],
  },
  foliageWarm: {
    base: 'hsl(28, 74%, 52%)',
    layers: [
      { count: 110, hue: [350, 372], sat: [55, 70], light: [36, 46], alpha: [0.22, 0.45], size: [40, 110], aspect: [0.4, 0.8], soft: true },
      { count: 170, hue: [34, 46], sat: [80, 95], light: [56, 66], alpha: [0.25, 0.5], size: [22, 60], aspect: [0.4, 0.75] },
      { count: 110, hue: [46, 56], sat: [85, 98], light: [64, 74], alpha: [0.22, 0.45], size: [12, 36], aspect: [0.4, 0.75] },
    ],
  },
  cloth: {
    base: 'hsl(40, 12%, 88%)',
    layers: [
      { count: 90, hue: [220, 250], sat: [12, 24], light: [74, 82], alpha: [0.18, 0.36], size: [40, 110], aspect: [0.2, 0.45], angle: Math.PI / 2, spread: 0.3, soft: true },
      { count: 90, hue: [40, 52], sat: [20, 36], light: [90, 97], alpha: [0.2, 0.42], size: [24, 80], aspect: [0.12, 0.3], angle: Math.PI / 2, spread: 0.3 },
    ],
  },
  burlap: {
    base: 'hsl(38, 42%, 62%)',
    layers: [
      { count: 120, hue: [28, 38], sat: [36, 50], light: [44, 54], alpha: [0.2, 0.4], size: [30, 90], aspect: [0.05, 0.12], angle: 0.6, spread: 0.15 },
      { count: 120, hue: [28, 38], sat: [36, 50], light: [44, 54], alpha: [0.2, 0.4], size: [30, 90], aspect: [0.05, 0.12], angle: -0.6, spread: 0.15 },
      { count: 90, hue: [42, 52], sat: [50, 65], light: [72, 82], alpha: [0.2, 0.42], size: [20, 60], aspect: [0.2, 0.45] },
      { count: 40, hue: [250, 275], sat: [14, 26], light: [46, 56], alpha: [0.12, 0.26], size: [30, 80], aspect: [0.4, 0.7], soft: true },
    ],
  },
  metal: {
    base: 'hsl(218, 16%, 60%)',
    layers: [
      { count: 80, hue: [225, 250], sat: [18, 30], light: [38, 48], alpha: [0.2, 0.42], size: [36, 100], aspect: [0.25, 0.55], soft: true },
      { count: 90, hue: [200, 215], sat: [14, 26], light: [72, 84], alpha: [0.22, 0.45], size: [16, 56], aspect: [0.15, 0.4] },
      { count: 40, hue: [30, 44], sat: [35, 50], light: [62, 72], alpha: [0.12, 0.26], size: [16, 50], aspect: [0.2, 0.45] },
    ],
  },
  gold: {
    base: 'hsl(42, 78%, 56%)',
    layers: [
      { count: 80, hue: [26, 36], sat: [70, 85], light: [38, 48], alpha: [0.22, 0.45], size: [30, 90], aspect: [0.25, 0.55], soft: true },
      { count: 90, hue: [48, 58], sat: [85, 98], light: [72, 84], alpha: [0.22, 0.48], size: [14, 50], aspect: [0.15, 0.4] },
    ],
  },
  rock: {
    base: 'hsl(222, 24%, 58%)',
    layers: [
      { count: 90, hue: [235, 262], sat: [22, 36], light: [40, 52], alpha: [0.2, 0.42], size: [50, 130], aspect: [0.35, 0.7], soft: true },
      { count: 110, hue: [200, 220], sat: [22, 36], light: [66, 78], alpha: [0.2, 0.45], size: [26, 80], aspect: [0.3, 0.6] },
      { count: 50, hue: [30, 44], sat: [30, 45], light: [72, 82], alpha: [0.14, 0.3], size: [16, 50], aspect: [0.25, 0.5] },
    ],
  },
  ice: {
    base: 'hsl(198, 70%, 74%)',
    layers: [
      { count: 80, hue: [208, 226], sat: [60, 78], light: [52, 64], alpha: [0.2, 0.42], size: [36, 100], aspect: [0.2, 0.5], soft: true },
      { count: 110, hue: [185, 198], sat: [60, 80], light: [84, 95], alpha: [0.25, 0.5], size: [14, 56], aspect: [0.1, 0.3] },
    ],
  },
  /** Mid-grey brush noise. Used to wobble the edges of light bands. */
  noise: {
    base: 'hsl(0, 0%, 50%)',
    layers: [
      { count: 140, hue: [0, 0], sat: [0, 0], light: [22, 38], alpha: [0.25, 0.5], size: [40, 130], aspect: [0.25, 0.6] },
      { count: 140, hue: [0, 0], sat: [0, 0], light: [62, 80], alpha: [0.25, 0.5], size: [40, 130], aspect: [0.25, 0.6] },
      { count: 120, hue: [0, 0], sat: [0, 0], light: [30, 70], alpha: [0.2, 0.4], size: [14, 50], aspect: [0.2, 0.5] },
    ],
  },
} satisfies Record<string, PaintSpec>;

export type PaintName = Exclude<keyof typeof SPECS, 'noise'>;

const textures = new Map<string, THREE.CanvasTexture>();

export const paintTexture = (name: keyof typeof SPECS): THREE.CanvasTexture => {
  let tex = textures.get(name);
  if (!tex) {
    const seed = [...name].reduce((s, c) => s * 31 + c.charCodeAt(0), 7);
    tex = toTexture(paintCanvas(SPECS[name], seed), name !== 'noise');
    textures.set(name, tex);
  }
  return tex;
};

export interface PaintOptions {
  paint: PaintName;
  /** Tint multiplied over the paint. */
  color?: THREE.ColorRepresentation;
  /** Texture repeats per metre. Smaller means bigger brush strokes. */
  scale?: number;
  /** How far the edges of light bands wander. 0 gives clean cel bands. */
  wobble?: number;
  /** Project the paint in the object's own space, for things that move. */
  objectSpace?: boolean;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  side?: THREE.Side;
  vertexColors?: boolean;
  /** Sway in the wind, for cloth and leaves. Parts further from the pivot height move more. */
  sway?: number;
  /** Height that stays still when swaying: the ground for trees, the rod for banners. */
  swayPivot?: number;
  ground?: GroundBlend;
}

/** Blends a second paint (paving) over the first along a set of paths. */
export interface GroundBlend {
  paint: PaintName;
  /** Path segments as x1, z1, x2, z2. */
  segments: THREE.Vector4[];
  /** Half-width of each path segment in metres. */
  widths: number[];
  /** Repeats per metre of the second paint. */
  scale?: number;
}

/** Uniforms shared by every painted material, updated once a frame. */
export const paintGlobals = {
  time: { value: 0 },
  noiseMap: { value: null as THREE.Texture | null },
  /** Brightness of full sunlight on a white surface. Set from the sun light. */
  sunPeak: { value: 1 },
  /**
   * Share of sky light kept on sunlit surfaces. Shadows always get all of it,
   * so they stay cool and blue while sunlit paint stays warm.
   */
  ambientInLight: { value: 0.35 },
  /** Colour strength of the paint itself. Below 1 the surfaces turn toward grey and the light's colour takes over. */
  saturation: { value: 1 },
  /** How banded the light is: 1 is three flat tones like blocked-in paint, 0 is a smooth roll from light to shadow. */
  banding: { value: 1 },
  /** Softness of the joins between tones. 1 is brushed; near 0 is a crisp cel edge. */
  bandSoft: { value: 1 },
  /** How strongly the brush dabs show. 0 is flat colour, 1 is as painted, above 1 is punchier. */
  detail: { value: 1 },
  /** Fineness of the brushwork. Above 1 the dabs, and the cobbles, get smaller. */
  grain: { value: 1 },
};

const VERT_PARS = /* glsl */ `
varying vec3 vPaintPos;
varying vec3 vPaintNormal;
uniform float paintTime;
uniform float paintSway;
uniform float paintSwayPivot;
`;

const VERT_MAIN = /* glsl */ `
#ifdef PAINT_SWAY
  {
    // Wind: parts further from the pivot move more. Phase comes from world position.
    vec4 swayWorld = modelMatrix * vec4(transformed, 1.0);
    float swayAmount = paintSway * abs(position.y - paintSwayPivot);
    transformed.x += sin(paintTime * 1.7 + swayWorld.x * 0.6 + swayWorld.z * 0.4) * swayAmount * 0.06;
    transformed.z += cos(paintTime * 1.3 + swayWorld.x * 0.3 - swayWorld.z * 0.5) * swayAmount * 0.045;
  }
#endif
`;

const VERT_AFTER_PROJECT = /* glsl */ `
#ifdef PAINT_OBJECT_SPACE
  vPaintPos = position;
  vPaintNormal = normal;
#else
  vec4 paintWorld = vec4(transformed, 1.0);
  vec3 paintN = objectNormal;
  #ifdef USE_INSTANCING
    paintWorld = instanceMatrix * paintWorld;
    paintN = mat3(instanceMatrix) * paintN;
  #endif
  vPaintPos = (modelMatrix * paintWorld).xyz;
  vPaintNormal = mat3(modelMatrix) * paintN;
#endif
`;

const FRAG_PARS = /* glsl */ `
uniform sampler2D paintMap;
uniform sampler2D paintNoiseMap;
uniform float paintScale;
uniform float paintWobble;
uniform float paintSunPeak;
uniform float paintAmbientInLight;
uniform float paintSaturation;
uniform float paintBanding;
uniform float paintBandSoft;
uniform float paintDetail;
uniform float paintGrain;
varying vec3 vPaintPos;
varying vec3 vPaintNormal;
float gPaintNoise = 0.0;

vec4 paintTriplanar(sampler2D tex, vec3 p, vec3 n, float s) {
  vec3 w = pow(abs(n), vec3(6.0));
  w /= (w.x + w.y + w.z + 1e-5);
  return texture2D(tex, p.zy * s) * w.x + texture2D(tex, p.xz * s) * w.y + texture2D(tex, p.xy * s) * w.z;
}

#ifdef PAINT_GROUND
uniform sampler2D paintMap2;
uniform float groundScale2;
uniform vec4 groundSegments[GROUND_SEGMENTS];
uniform float groundWidths[GROUND_SEGMENTS];
float groundPathDistance(vec2 p) {
  float best = 1e5;
  for (int i = 0; i < GROUND_SEGMENTS; i++) {
    vec2 a = groundSegments[i].xy;
    vec2 b = groundSegments[i].zw;
    vec2 pa = p - a;
    vec2 ba = b - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
    best = min(best, length(pa - ba * h) - groundWidths[i]);
  }
  return best;
}
#endif
`;

// Replaces three's toon ramp. Three soft bands: shadow, half-light and full
// light. The band edges are pushed around by brush noise so they look painted.
const FRAG_GRADIENT = /* glsl */ `
vec3 getGradientIrradiance( vec3 normal, vec3 lightDirection ) {
  float d = dot( normal, lightDirection ) + gPaintNoise * paintWobble * paintBanding;
  float s = paintBandSoft;
  float banded = smoothstep( 0.02 - 0.08 * s, 0.02 + 0.08 * s, d ) * 0.6 + smoothstep( 0.44 - 0.1 * s, 0.44 + 0.1 * s, d ) * 0.4;
  float rolled = clamp( ( d + 0.12 ) / 1.02, 0.0, 1.0 );
  return vec3( mix( rolled, banded, paintBanding ) );
}
`;

const FRAG_COLOR = /* glsl */ `
{
  vec3 paintN = normalize(vPaintNormal);
  vec4 paintSample = paintTriplanar(paintMap, vPaintPos, paintN, paintScale * paintGrain);
  // The smallest copy of a paint is its average colour; mixing toward it flattens the brushwork.
  paintSample.rgb = max(mix(texture2D(paintMap, vec2(0.5), 20.0).rgb, paintSample.rgb, paintDetail), 0.0);
  gPaintNoise = paintTriplanar(paintNoiseMap, vPaintPos + 3.7, paintN, paintScale * 0.45).r * 2.0 - 1.0;
  #ifdef PAINT_GROUND
    float pathD = groundPathDistance(vPaintPos.xz) + gPaintNoise * 0.9;
    float paved = smoothstep(0.35, -0.25, pathD);
    float fringe = smoothstep(1.1, 0.2, pathD) * (1.0 - paved);
    vec3 paving = texture2D(paintMap2, vPaintPos.xz * groundScale2 * paintGrain).rgb;
    paving = max(mix(texture2D(paintMap2, vec2(0.5), 20.0).rgb, paving, paintDetail), 0.0);
    paintSample.rgb = mix(paintSample.rgb, paintSample.rgb * vec3(1.05, 0.86, 0.6), fringe * 0.75);
    paintSample.rgb = mix(paintSample.rgb, paving, paved);
  #endif
  diffuseColor.rgb *= paintSample.rgb;
  diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), diffuseColor.rgb, paintSaturation);
}
`;

// Sunlit paint keeps only part of the sky light; shadowed paint keeps all of it.
const FRAG_OUTGOING_FIND = 'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;';
const FRAG_OUTGOING = /* glsl */ `
float paintLit = clamp(
  dot(reflectedLight.directDiffuse, vec3(0.3333)) / max(dot(diffuseColor.rgb, vec3(0.3333)) * paintSunPeak, 1e-4),
  0.0, 1.0);
vec3 outgoingLight = reflectedLight.directDiffuse
  + reflectedLight.indirectDiffuse * mix(1.0, paintAmbientInLight, paintLit)
  + totalEmissiveRadiance;
`;

let materialCount = 0;

/** A painted, banded-light material. All world and prop surfaces use this. */
export const paintMaterial = (opts: PaintOptions): THREE.MeshToonMaterial => {
  paintGlobals.noiseMap.value ??= paintTexture('noise');
  const mat = new THREE.MeshToonMaterial({
    color: opts.color ?? 0xffffff,
    vertexColors: opts.vertexColors ?? true,
    side: opts.side ?? THREE.FrontSide,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 1,
  });
  const uniforms: Record<string, THREE.IUniform> = {
    paintMap: { value: paintTexture(opts.paint) },
    paintNoiseMap: paintGlobals.noiseMap,
    paintScale: { value: opts.scale ?? 0.22 },
    paintWobble: { value: opts.wobble ?? 0.22 },
    paintTime: paintGlobals.time,
    paintSunPeak: paintGlobals.sunPeak,
    paintAmbientInLight: paintGlobals.ambientInLight,
    paintSaturation: paintGlobals.saturation,
    paintBanding: paintGlobals.banding,
    paintBandSoft: paintGlobals.bandSoft,
    paintDetail: paintGlobals.detail,
    paintGrain: paintGlobals.grain,
    paintSway: { value: opts.sway ?? 0 },
    paintSwayPivot: { value: opts.swayPivot ?? 0 },
  };
  const defines: string[] = [];
  if (opts.objectSpace) defines.push('#define PAINT_OBJECT_SPACE');
  if (opts.sway) defines.push('#define PAINT_SWAY');
  if (opts.ground) {
    defines.push('#define PAINT_GROUND', `#define GROUND_SEGMENTS ${opts.ground.segments.length}`);
    uniforms.paintMap2 = { value: paintTexture(opts.ground.paint) };
    uniforms.groundScale2 = { value: opts.ground.scale ?? 0.42 };
    uniforms.groundSegments = { value: opts.ground.segments };
    uniforms.groundWidths = { value: opts.ground.widths };
  }
  const head = defines.join('\n') + '\n';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = head + shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_MAIN)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT_AFTER_PROJECT);
    shader.fragmentShader = head + shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <gradientmap_pars_fragment>', FRAG_GRADIENT)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_COLOR)
      .replace(FRAG_OUTGOING_FIND, FRAG_OUTGOING);
    if (!shader.fragmentShader.includes('paintLit')) throw new Error('Paint shader hook missing: three.js toon shader changed');
  };
  // Materials with different options must not share a compiled program.
  const key = `paint-${opts.paint}-${head.length}-${opts.ground ? 'g' : ''}${opts.sway ? 's' : ''}${opts.objectSpace ? 'o' : ''}`;
  mat.customProgramCacheKey = () => key;
  mat.name = `paint:${opts.paint}:${materialCount++}`;
  return mat;
};
