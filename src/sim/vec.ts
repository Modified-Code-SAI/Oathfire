// Tiny vector helpers for the game rules. Plain objects, no engine types, so
// the same code runs in the browser, in tests and on the match server.

export interface V3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
export const clone = (a: V3): V3 => ({ x: a.x, y: a.y, z: a.z });
export const add = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const scale = (a: V3, s: number): V3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const addScaled = (a: V3, b: V3, s: number): V3 => ({
  x: a.x + b.x * s,
  y: a.y + b.y * s,
  z: a.z + b.z * s,
});
export const dot = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: V3, b: V3): V3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
// Lengths are taken with Math.sqrt rather than Math.hypot, which is about ten times slower and takes memory from
// the collector at every call: the rules take hundreds of lengths a tick.
export const len = (a: V3): number => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
export const dist = (a: V3, b: V3): number => {
  const x = a.x - b.x, y = a.y - b.y, z = a.z - b.z;
  return Math.sqrt(x * x + y * y + z * z);
};
/** The length of a level (x, z), for the rules' hot loops: see `len`. */
export const flatLen = (x: number, z: number): number => Math.sqrt(x * x + z * z);
export const normalize = (a: V3): V3 => {
  const l = len(a);
  return l > 1e-9 ? { x: a.x / l, y: a.y / l, z: a.z / l } : { x: 0, y: 0, z: 0 };
};
export const lerp = (a: V3, b: V3, t: number): V3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Unit vector for a view direction. Yaw 0 looks down -Z, positive pitch looks up. */
export const aimDir = (yaw: number, pitch: number): V3 => {
  const cp = Math.cos(pitch);
  return { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp };
};

/** Rotation whose local X, Y and Z axes are the given orthonormal vectors. */
export const quatFromBasis = (xAxis: V3, yAxis: V3, zAxis: V3): Quat => {
  const m00 = xAxis.x, m01 = yAxis.x, m02 = zAxis.x;
  const m10 = xAxis.y, m11 = yAxis.y, m12 = zAxis.y;
  const m20 = xAxis.z, m21 = yAxis.z, m22 = zAxis.z;
  const trace = m00 + m11 + m22;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    return { w: 0.25 / s, x: (m21 - m12) * s, y: (m02 - m20) * s, z: (m10 - m01) * s };
  }
  if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    return { w: (m21 - m12) / s, x: 0.25 * s, y: (m01 + m10) / s, z: (m02 + m20) / s };
  }
  if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    return { w: (m02 - m20) / s, x: (m01 + m10) / s, y: 0.25 * s, z: (m12 + m21) / s };
  }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
  return { w: (m10 - m01) / s, x: (m02 + m20) / s, y: (m12 + m21) / s, z: 0.25 * s };
};

export const quatFromYaw = (yaw: number): Quat => ({
  x: 0,
  y: Math.sin(yaw / 2),
  z: 0,
  w: Math.cos(yaw / 2),
});

export const QUAT_IDENTITY: Quat = { x: 0, y: 0, z: 0, w: 1 };

/**
 * Distance along a ray to a capsule, or -1 when it misses. `dir` must be unit
 * length. A ray that starts inside the capsule reports 0.
 */
export const rayCapsule = (origin: V3, dir: V3, a: V3, b: V3, radius: number): number => {
  const bax = b.x - a.x, bay = b.y - a.y, baz = b.z - a.z;
  const oax = origin.x - a.x, oay = origin.y - a.y, oaz = origin.z - a.z;
  const baba = bax * bax + bay * bay + baz * baz;
  const bard = bax * dir.x + bay * dir.y + baz * dir.z;
  const baoa = bax * oax + bay * oay + baz * oaz;
  const rdoa = dir.x * oax + dir.y * oay + dir.z * oaz;
  const oaoa = oax * oax + oay * oay + oaz * oaz;

  // Start inside?
  const h0 = baba > 1e-12 ? clamp(baoa / baba, 0, 1) : 0;
  const cx = oax - bax * h0, cy = oay - bay * h0, cz = oaz - baz * h0;
  if (cx * cx + cy * cy + cz * cz <= radius * radius) return 0;

  const qa = baba - bard * bard;
  let qb = baba * rdoa - baoa * bard;
  let qc = baba * oaoa - baoa * baoa - radius * radius * baba;
  let h = qb * qb - qa * qc;
  if (qa > 1e-9 && h >= 0) {
    const t = (-qb - Math.sqrt(h)) / qa;
    const y = baoa + t * bard;
    if (y > 0 && y < baba) return t >= 0 ? t : -1;
    // End caps.
    const ocx = y <= 0 ? oax : origin.x - b.x;
    const ocy = y <= 0 ? oay : origin.y - b.y;
    const ocz = y <= 0 ? oaz : origin.z - b.z;
    qb = dir.x * ocx + dir.y * ocy + dir.z * ocz;
    qc = ocx * ocx + ocy * ocy + ocz * ocz - radius * radius;
    h = qb * qb - qc;
    if (h > 0) {
      const tc = -qb - Math.sqrt(h);
      return tc >= 0 ? tc : -1;
    }
    return -1;
  }
  if (qa <= 1e-9) {
    // Ray runs parallel to the capsule's axis: only the caps can be hit.
    let best = -1;
    for (const p of [a, b]) {
      const ocx = origin.x - p.x, ocy = origin.y - p.y, ocz = origin.z - p.z;
      const sb = dir.x * ocx + dir.y * ocy + dir.z * ocz;
      const sc = ocx * ocx + ocy * ocy + ocz * ocz - radius * radius;
      const sh = sb * sb - sc;
      if (sh > 0) {
        const tc = -sb - Math.sqrt(sh);
        if (tc >= 0 && (best < 0 || tc < best)) best = tc;
      }
    }
    return best;
  }
  return -1;
};

/** Shortest distance from a point to the segment a-b. */
export const pointSegmentDistance = (p: V3, a: V3, b: V3): number => {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
  const ab2 = abx * abx + aby * aby + abz * abz;
  const t = ab2 > 1e-12 ? clamp((apx * abx + apy * aby + apz * abz) / ab2, 0, 1) : 0;
  return Math.hypot(apx - abx * t, apy - aby * t, apz - abz * t);
};

/** Level unit vector for a facing. Yaw 0 points down -Z. */
export const levelDir = (yaw: number): V3 => ({ x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) });

/** The yaw that faces along a level direction. */
export const yawOf = (dx: number, dz: number): number => Math.atan2(-dx, -dz);

/** Turns a view direction left (positive) or right by `degrees`, keeping its pitch. */
export const turned = (yaw: number, pitch: number, degrees: number): V3 => aimDir(yaw + (degrees * Math.PI) / 180, pitch);

/**
 * Distance along a ray to an upright rectangle, or -1 when it misses. The
 * rectangle is centred on `center`, faces along `yaw`, and is hit from either
 * side. `dir` must be unit length.
 */
export const rayUprightRect = (
  origin: V3,
  dir: V3,
  center: V3,
  yaw: number,
  halfWidth: number,
  halfHeight: number,
): number => {
  const nx = -Math.sin(yaw), nz = -Math.cos(yaw);
  const facing = dir.x * nx + dir.z * nz;
  if (Math.abs(facing) < 1e-7) return -1;
  const t = ((center.x - origin.x) * nx + (center.z - origin.z) * nz) / facing;
  if (t < 0) return -1;
  const py = origin.y + dir.y * t;
  if (Math.abs(py - center.y) > halfHeight) return -1;
  const px = origin.x + dir.x * t - center.x, pz = origin.z + dir.z * t - center.z;
  // Along the rectangle's own left-to-right axis.
  const across = px * Math.cos(yaw) - pz * Math.sin(yaw);
  return Math.abs(across) <= halfWidth ? t : -1;
};

/** Shortest level (top-down) distance from a point to the segment a-b. */
export const pointSegmentDistance2D = (px: number, pz: number, ax: number, az: number, bx: number, bz: number): number => {
  const abx = bx - ax, abz = bz - az;
  const ab2 = abx * abx + abz * abz;
  const t = ab2 > 1e-12 ? clamp(((px - ax) * abx + (pz - az) * abz) / ab2, 0, 1) : 0;
  return Math.hypot(px - ax - abx * t, pz - az - abz * t);
};
