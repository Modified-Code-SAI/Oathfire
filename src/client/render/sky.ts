// A painted sky: a warm horizon rising to deep blue, with chunky brush-stroke
// clouds lit from the sun's side and a soft glow around the sun.

import * as THREE from 'three';
import type { SkyColors } from './mood';

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
  gl_Position = p.xyww; // Always at the far plane.
}
`;

const FRAG = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 sunDir;
uniform vec3 cZenith;
uniform vec3 cMid;
uniform vec3 cHorizon;
uniform vec3 cGround;
uniform vec3 cSun;
uniform vec3 cCloudLit;
uniform vec3 cCloudMid;
uniform vec3 cCloudShade;
uniform float cover;
uniform float glow;
uniform float soft;
uniform float time;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * vnoise(p);
    p = p * 2.03 + vec2(17.3, 9.1);
    a *= 0.5;
  }
  return v;
}
float cloudField(vec2 uv) {
  vec2 warp = vec2(fbm(uv * 1.4 + 7.1), fbm(uv * 1.4 - 3.3)) - 0.5;
  return fbm(uv + warp * 0.9);
}

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(cHorizon, cMid, smoothstep(-0.02, 0.22, h));
  col = mix(col, cZenith, smoothstep(0.18, 0.85, h));
  col = mix(col, cGround, smoothstep(0.0, -0.12, h));

  float sd = max(dot(d, sunDir), 0.0);
  col += cSun * (pow(sd, 5.0) * 0.16 + pow(sd, 40.0) * 0.35) * glow;

  if (h > 0.0) {
    vec2 uv = d.xz / (h + 0.2) * 0.75 + vec2(time * 0.0035, time * 0.0012);
    float n = cloudField(uv);
    float edge = mix(0.6, 0.34, cover);
    float filled = smoothstep(edge, edge + mix(0.07, 0.2, soft), n);
    // Fake lighting: how quickly the cloud thins toward the sun.
    vec2 toSun = normalize(sunDir.xz + 1e-4) * 0.09;
    float lit = clamp((n - cloudField(uv + toSun)) * 7.0 + 0.55, 0.0, 1.0);
    lit += (smoothstep(edge + 0.07, edge + 0.19, n) - 0.5) * 0.25;
    // Three tones. With no softness they sit side by side like blocked-in paint; with more they melt together.
    float join = soft * 0.16;
    vec3 cc = mix(cCloudShade, cCloudMid, smoothstep(0.3 - join, 0.42 + join, lit));
    cc = mix(cc, cCloudLit, smoothstep(0.6 - join, 0.72 + join, lit));
    float fade = smoothstep(0.015, 0.2, h);
    col = mix(col, cc, filled * fade);
  }

  // The sun's disc goes over the clouds so it always reads.
  col = mix(col, cSun * 5.0, smoothstep(0.99925, 0.9996, sd) * clamp(glow, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}
`;

export class Sky {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;

  constructor(sunDir: THREE.Vector3, colors: SkyColors) {
    const c = (hex: number): THREE.Color => new THREE.Color(hex);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      fog: false,
      uniforms: {
        sunDir: { value: sunDir.clone().normalize() },
        cZenith: { value: c(colors.zenith) },
        cMid: { value: c(colors.mid) },
        cHorizon: { value: c(colors.horizon) },
        cGround: { value: c(colors.ground) },
        cSun: { value: c(colors.sun) },
        cCloudLit: { value: c(colors.cloudLit) },
        cCloudMid: { value: c(colors.cloudMid) },
        cCloudShade: { value: c(colors.cloudShade) },
        cover: { value: colors.cover },
        glow: { value: colors.glow },
        soft: { value: colors.soft },
        time: { value: 0 },
      },
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    this.mesh.name = 'sky';
  }

  update(time: number): void {
    this.material.uniforms.time!.value = time;
  }
}
