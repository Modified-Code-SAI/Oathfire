// A painted sky: a warm horizon rising to deep blue, with chunky brush-stroke
// clouds lit from the sun's side and a soft glow around the sun.

import * as THREE from 'three';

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
  col += cSun * (pow(sd, 5.0) * 0.16 + pow(sd, 40.0) * 0.35);

  if (h > 0.0) {
    vec2 uv = d.xz / (h + 0.2) * 0.75 + vec2(time * 0.0035, time * 0.0012);
    float n = cloudField(uv);
    float cover = smoothstep(0.47, 0.54, n);
    // Fake lighting: how quickly the cloud thins toward the sun.
    vec2 toSun = normalize(sunDir.xz + 1e-4) * 0.09;
    float lit = clamp((n - cloudField(uv + toSun)) * 7.0 + 0.55, 0.0, 1.0);
    lit += (smoothstep(0.54, 0.66, n) - 0.5) * 0.25;
    // Three flat tones with soft joins, like blocked-in paint.
    vec3 cc = mix(cCloudShade, cCloudMid, smoothstep(0.3, 0.42, lit));
    cc = mix(cc, cCloudLit, smoothstep(0.6, 0.72, lit));
    float fade = smoothstep(0.015, 0.2, h);
    col = mix(col, cc, cover * fade);
  }

  // The sun's disc goes over the clouds so it always reads.
  col = mix(col, cSun * 5.0, smoothstep(0.99925, 0.9996, sd));
  gl_FragColor = vec4(col, 1.0);
}
`;

export class Sky {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;

  constructor(sunDir: THREE.Vector3) {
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
        cZenith: { value: c(0x2f74dc) },
        cMid: { value: c(0x6fbcf2) },
        cHorizon: { value: c(0xffe6bd) },
        cGround: { value: c(0xb9d2c0) },
        cSun: { value: c(0xfff1c9) },
        cCloudLit: { value: c(0xfffaf0) },
        cCloudMid: { value: c(0xf3dccb) },
        cCloudShade: { value: c(0xa9aede) },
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
