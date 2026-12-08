// Weapons leave a streak through the air when they swing.
//
// A held weapon remembers where its blade has been for the last fraction of a second, and while its tip sweeps
// fast about the body (a blow, a throw, the big move of an ability) that path is drawn as a ribbon of light from
// part way up the haft to the tip, brightest at the tip and newest end, fading behind it. A body that only runs or
// turns leaves none: the speed is taken in the body's own frame, so only the arm's own sweep counts.

import * as THREE from 'three';

/** How long a streak lasts, in seconds, and how many places of the weapon it remembers. */
const LIFE = 0.16;
const KEEP = 14;
/** How fast the tip must sweep about the body to leave a streak, from a trace to its full strength, in metres a second. */
export const SWEEP = { from: 4.5, full: 10 };
/** Pieces drawn between two remembered places, so that even at a low frame rate a quick swing is a curve. */
const BETWEEN = 4;
const COLUMNS = (KEEP - 1) * BETWEEN + 1;

const VERT = /* glsl */ `
attribute float shade;
varying float vShade;
varying float vAcross;
attribute float across;
void main() {
	vShade = shade;
	vAcross = across;
	gl_Position = projectionMatrix * viewMatrix * vec4( position, 1.0 );
}`;

const FRAG = /* glsl */ `
uniform vec3 color;
varying float vShade;
varying float vAcross;
void main() {
	// Brightest along the tip's own path, soft toward the haft.
	float a = vShade * vAcross * vAcross;
	gl_FragColor = vec4( color, a );
}`;

interface Mark {
  base: THREE.Vector3;
  tip: THREE.Vector3;
  age: number;
  strength: number;
}

const at = new THREE.Vector3(), here = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3();

/** A point on the curve through b and c (a before them, d after) at t, 0 at b to 1 at c. */
export const curve = (out: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, t: number): THREE.Vector3 => {
  const t2 = t * t, t3 = t2 * t;
  const wa = -0.5 * t3 + t2 - 0.5 * t, wb = 1.5 * t3 - 2.5 * t2 + 1, wc = -1.5 * t3 + 2 * t2 + 0.5 * t, wd = 0.5 * t3 - 0.5 * t2;
  return out.set(
    a.x * wa + b.x * wb + c.x * wc + d.x * wd,
    a.y * wa + b.y * wb + c.y * wc + d.y * wd,
    a.z * wa + b.z * wb + c.z * wc + d.z * wd,
  );
};

/** The streak behind one held weapon. */
export class SwingTrail {
  readonly mesh: THREE.Mesh;
  private readonly marks: Mark[] = [];
  private readonly spare: Mark[] = [];
  private readonly position = new Float32Array(COLUMNS * 2 * 3);
  private readonly shade = new Float32Array(COLUMNS * 2);
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  /** Where the tip was last frame in the body's own frame, if it was seen. */
  private readonly lastTip = new THREE.Vector3();
  private seen = false;

  /**
   * `hand` holds the weapon and `tip` is its far end; the streak runs from `from` of the way out along the weapon
   * to its tip. `frame` is the body's own frame, which runs and turns with it.
   */
  constructor(
    private readonly hand: THREE.Object3D,
    private readonly tip: THREE.Object3D,
    private readonly frame: THREE.Object3D,
    color: THREE.Color,
    private readonly from = 0.45,
  ) {
    const across = new Float32Array(COLUMNS * 2);
    const index: number[] = [];
    for (let i = 0; i < COLUMNS; i++) {
      across[i * 2 + 1] = 1;
      if (i < COLUMNS - 1) {
        const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
        index.push(a, c, b, b, c, d);
      }
    }
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('shade', new THREE.BufferAttribute(this.shade, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('across', new THREE.BufferAttribute(across, 1));
    this.geometry.setIndex(index);
    this.geometry.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { color: { value: color.clone() } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 20;
    this.mesh.visible = false;
  }

  /** How many places the streak remembers now (for tests). */
  get length(): number {
    return this.marks.length;
  }

  /**
   * Moves the streak on by `dt` seconds, after the body has been posed. `on` false (the weapon put away, the body
   * hidden, down or in another shape) lets what is left fade without adding to it.
   */
  update(dt: number, on: boolean): void {
    for (const mark of this.marks) mark.age += dt;
    while (this.marks.length && this.marks[0]!.age >= LIFE) this.spare.push(this.marks.shift()!);
    if (on && dt > 0) {
      this.tip.getWorldPosition(at);
      here.copy(at);
      this.frame.worldToLocal(here);
      const speed = this.seen ? here.distanceTo(this.lastTip) / dt : 0;
      this.lastTip.copy(here);
      this.seen = true;
      const strength = Math.max(0, Math.min(1, (speed - SWEEP.from) / (SWEEP.full - SWEEP.from)));
      // A mark is kept while the weapon sweeps, and one more as it slows, so the streak ends at the weapon.
      const last = this.marks.at(-1);
      if (strength > 0 || (last && last.age < dt * 1.5 && last.strength > 0)) {
        const mark = this.spare.pop() ?? { base: new THREE.Vector3(), tip: new THREE.Vector3(), age: 0, strength: 0 };
        mark.tip.copy(at);
        mark.base.copy(this.hand.getWorldPosition(p)).lerp(at, this.from);
        mark.age = 0;
        mark.strength = strength;
        this.marks.push(mark);
        if (this.marks.length > KEEP) this.spare.push(this.marks.shift()!);
      }
    } else if (!on) {
      this.seen = false;
    }
    this.draw();
  }

  /** Lays the ribbon along the remembered places, oldest first. */
  private draw(): void {
    const marks = this.marks;
    const n = marks.length;
    if (n < 2) {
      this.mesh.visible = false;
      this.geometry.setDrawRange(0, 0);
      return;
    }
    let column = 0;
    for (let i = 0; i < n - 1; i++) {
      const a = marks[Math.max(0, i - 1)]!, b = marks[i]!, c = marks[i + 1]!, d = marks[Math.min(n - 1, i + 2)]!;
      const steps = i === n - 2 ? BETWEEN + 1 : BETWEEN;
      for (let s = 0; s < steps; s++) {
        const t = s / BETWEEN;
        curve(p, a.base, b.base, c.base, d.base, t);
        curve(q, a.tip, b.tip, c.tip, d.tip, t);
        const age = b.age + (c.age - b.age) * t, strength = b.strength + (c.strength - b.strength) * t;
        const fade = Math.max(0, 1 - age / LIFE);
        const shade = strength * fade * fade;
        this.position.set([p.x, p.y, p.z, q.x, q.y, q.z], column * 6);
        this.shade[column * 2] = shade;
        this.shade[column * 2 + 1] = shade;
        column++;
      }
    }
    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.shade as THREE.BufferAttribute).needsUpdate = true;
    this.geometry.setDrawRange(0, (column - 1) * 6);
    this.mesh.visible = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
