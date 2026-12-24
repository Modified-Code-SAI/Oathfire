// Soft shade on the ground where a body meets it.
//
// The sun's shadow of a hero falls away from them, long at this hour, and in the shade of a wall there is none at all:
// so a hero stood on the ground looked laid over it rather than on it. Real ground darkens close under a foot or a
// body, where the sky is shut out. Each body puts a soft patch under each foot or paw and a broader, fainter one under
// its middle, darkest where they touch and fading as they lift. One instanced quad for all of them: a single draw.

import * as THREE from 'three';

/** The most patches drawn in a frame. */
const MOST = 192;
/** How far above the ground a patch is laid, metres: over the tops of cobbles and flagstones drawn standing proud of it. */
const LIFT = 0.05;

const vertex = /* glsl */ `
attribute float strength;
varying vec2 vAt;
varying float vStrength;
varying float vFar;
void main() {
  vAt = position.xz;
  vec4 at = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vFar = -at.z;
  vStrength = strength;
  gl_Position = projectionMatrix * at;
}`;

const fragment = /* glsl */ `
varying vec2 vAt;
varying float vStrength;
varying float vFar;
void main() {
  float r2 = dot(vAt, vAt);
  if (r2 >= 1.0) discard;
  // Soft all the way to the edge, brought to nothing at the rim.
  float shade = pow(max(0.0, 1.0 - r2), 1.6);
  shade *= vStrength * (1.0 - smoothstep(30.0, 55.0, vFar));
  gl_FragColor = vec4(0.0, 0.0, 0.0, shade);
}`;

const m = new THREE.Matrix4(), xAxis = new THREE.Vector3(), zAxis = new THREE.Vector3(), yAxis = new THREE.Vector3();

export class ContactShade {
  readonly mesh: THREE.InstancedMesh;
  private readonly strengths: THREE.InstancedBufferAttribute;
  private count = 0;

  constructor() {
    // A square from -1 to 1 lying flat, facing up.
    const square = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.strengths = new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1);
    this.strengths.setUsage(THREE.DynamicDrawUsage);
    square.setAttribute('strength', this.strengths);
    const material = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      // Drawn just above the ground it lies on, never through it.
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.InstancedMesh(square, material, MOST);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = false;
    this.mesh.name = 'contact shade';
  }

  /** Starts a frame's patches. */
  begin(): void {
    this.count = 0;
  }

  /**
   * A patch on the ground at `at`, lying on ground facing `up`, reaching `long` metres each way along `ahead` and
   * `wide` across it, `strength` 0 to 1 at its darkest. Patches past the most for a frame are left out.
   */
  put(at: THREE.Vector3, up: THREE.Vector3, ahead: THREE.Vector3, long: number, wide: number, strength: number): void {
    if (strength <= 0.005 || this.count >= MOST) return;
    yAxis.copy(up).normalize();
    zAxis.copy(ahead).addScaledVector(yAxis, -ahead.dot(yAxis));
    if (zAxis.lengthSq() < 1e-6) zAxis.set(0, 0, 1).addScaledVector(yAxis, -yAxis.z);
    zAxis.normalize();
    xAxis.crossVectors(yAxis, zAxis);
    m.makeBasis(xAxis.multiplyScalar(wide), yAxis, zAxis.multiplyScalar(long)).setPosition(at.x + up.x * LIFT, at.y + up.y * LIFT, at.z + up.z * LIFT);
    this.mesh.setMatrixAt(this.count, m);
    this.strengths.setX(this.count, Math.min(1, strength));
    this.count++;
  }

  /** Ends a frame's patches: only those put since `begin` are drawn. */
  end(): void {
    this.mesh.count = this.count;
    if (!this.count) return;
    this.mesh.instanceMatrix.clearUpdateRanges();
    this.mesh.instanceMatrix.addUpdateRange(0, this.count * 16);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.strengths.clearUpdateRanges();
    this.strengths.addUpdateRange(0, this.count);
    this.strengths.needsUpdate = true;
  }

  /** How many patches this frame (for tests). */
  get patches(): number {
    return this.count;
  }

  /** The darkness patch `i` was put with (for tests). */
  strengthOf(i: number): number {
    return this.strengths.getX(i);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
