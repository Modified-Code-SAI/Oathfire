// Struck hard, the whole body rocks.
//
// A blow knocked the chest away from where it came from and the chest sprang back (rig.ts `Sway`), while the hips and
// legs stood as they were: a hero hit by a hammer or a fireball swayed from the waist up like a reed. Now a blow of
// some weight rocks the hips too. They are pushed away from it and dip, then swing back a little past where they stood
// before they settle: a slower, heavier swing than the chest's. The feet stay where they stand (footIk.ts
// `Feet.rock`), so the knees give. The harder the blow, the further, up to a most; a heavy hero rocks less than a
// light one. A light blow (a knife, an arrow's worth) rocks only the chest, as before.

/**
 * A blow below `from` of a full flinch (rig.ts `Biped.flinch`, a blow of 22% of the hero's health is full) rocks
 * none of the body; above it, more and more up to a full one. `most` is the furthest the hips go, in metres; they dip
 * `dip` of how far they go. The swing goes `hz` times a second, damped by `damping` (1 settles without swinging
 * back); `kick` is how hard a full blow pushes them, in metres a second. A hero of heft 1 (heft.ts) rocks as said; a
 * heavier one by `1 / heft`.
 */
export const STAGGER = { from: 0.1, most: 0.1, dip: 0.45, hz: 1.7, damping: 0.5, kick: 2 };

/** How far the hips are rocked this frame, in metres in the world: across the ground, and down. */
export interface Rock {
  x: number;
  z: number;
  down: number;
}

export class Stagger {
  readonly rock: Rock = { x: 0, z: 0, down: 0 };
  private vx = 0;
  private vz = 0;

  /**
   * A blow pushes the hips toward (dx, dz), a direction across the ground in the world, with `strength` of a full
   * flinch (0 to 1, more is held at 1), on a hero of `heft`.
   */
  kick(dx: number, dz: number, strength: number, heft = 1): void {
    const size = Math.hypot(dx, dz);
    if (size < 1e-6) return;
    const s = Math.min(1, Math.max(0, strength));
    if (s <= STAGGER.from) return;
    const push = (STAGGER.kick * (s - STAGGER.from)) / (1 - STAGGER.from) / Math.max(0.5, heft);
    this.vx += (dx / size) * push;
    this.vz += (dz / size) * push;
  }

  /** Lets go of it at once (the body falls, is thrown). */
  stop(): void {
    this.vx = this.vz = 0;
    Object.assign(this.rock, { x: 0, z: 0, down: 0 });
  }

  /** Moves on by `dt` seconds. */
  step(dt: number): Rock {
    const r = this.rock;
    if (r.x === 0 && r.z === 0 && this.vx === 0 && this.vz === 0) return r;
    const w = 2 * Math.PI * STAGGER.hz, k = w * w, c = 2 * STAGGER.damping * w;
    for (let left = dt; left > 0; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      this.vx += (-k * r.x - c * this.vx) * h;
      this.vz += (-k * r.z - c * this.vz) * h;
      r.x += this.vx * h;
      r.z += this.vz * h;
    }
    const size = Math.hypot(r.x, r.z);
    if (size > STAGGER.most) {
      // Held at the most: what pushed it further is spent.
      r.x *= STAGGER.most / size;
      r.z *= STAGGER.most / size;
      const out = (this.vx * r.x + this.vz * r.z) / STAGGER.most;
      if (out > 0) {
        this.vx -= (out * r.x) / STAGGER.most;
        this.vz -= (out * r.z) / STAGGER.most;
      }
    }
    if (Math.hypot(r.x, r.z) < 1e-4 && Math.hypot(this.vx, this.vz) < 1e-3) {
      this.stop();
      return r;
    }
    r.down = Math.hypot(r.x, r.z) * STAGGER.dip;
    return r;
  }
}
