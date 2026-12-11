// Plan-space wall helpers shared by the furniture, component and interior-detail builders:
//   wallProbe(walls)      → distance from a point to the first wall face along a direction (marching point-in-polygon)
//   snapFace(walls, a, b, roomPt) → project an authored face line onto the nearest parallel wall face, flush & clipped
//   openings(F)           → door / glazing openings as [ax, az, bx, bz, halfGap] spans for baseboard clipping
import { pip } from '../geo.js';

const EPS = 1e-6;
const norm = (x, z) => { const d = Math.hypot(x, z) || 1; return [x / d, z / d]; };

export function wallProbe(walls) {
  return (x, z, ux, uz) => {
    for (let d = 0.015; d <= 0.9; d += 0.02) {
      const px = x + ux * d, pz = z + uz * d;
      for (const P of walls) if (pip(P, px, pz)) return d;
    }
    return 9;
  };
}

// project the authored segment (a→b) onto the closest parallel wall-loop edge; returns { a, b, n, len, t }
export function snapFace(walls, a, b, roomPt) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
  const ux = dx / L, uz = dz / L;
  let best = null;
  for (const P of walls) for (let i = 0; i < P.length; i++) {
    const p = P[i], q = P[(i + 1) % P.length];
    const ex = q[0] - p[0], ez = q[1] - p[1], EL = Math.hypot(ex, ez);
    if (EL < 0.08) continue;
    const vx = ex / EL, vz = ez / EL;
    if (Math.abs(ux * vz - uz * vx) > 0.17) continue;                    // parallel within ~10°
    const dist = Math.abs((a[0] - p[0]) * vz - (a[1] - p[1]) * vx);
    if (dist > 0.30) continue;
    const t0 = (a[0] - p[0]) * vx + (a[1] - p[1]) * vz;
    const t1 = (b[0] - p[0]) * vx + (b[1] - p[1]) * vz;
    const lo = Math.max(0, Math.min(t0, t1)), hi = Math.min(EL, Math.max(t0, t1));
    if (hi - lo < Math.min(0.5, L * 0.55)) continue;
    if (!best || dist < best.dist) best = { p, vx, vz, lo, hi, dist, EL };
  }
  if (!best) {
    const n = norm(-uz, ux);
    const towards = (roomPt[0] - (a[0] + b[0]) / 2) * n[0] + (roomPt[1] - (a[1] + b[1]) / 2) * n[1];
    const nn = towards < 0 ? [-n[0], -n[1]] : n;
    return { a: [a[0], a[1]], b: [b[0], b[1]], n: nn, len: L };
  }
  const { p, vx, vz, lo, hi } = best;
  const P = t => [p[0] + vx * t, p[1] + vz * t];
  const sgn = ux * vx + uz * vz >= 0 ? 1 : -1;
  const aa = sgn > 0 ? P(lo) : P(hi), bb = sgn > 0 ? P(hi) : P(lo);
  const n0 = norm(-vz, vx);
  const mid = [(aa[0] + bb[0]) / 2, (aa[1] + bb[1]) / 2];
  const towards = (roomPt[0] - mid[0]) * n0[0] + (roomPt[1] - mid[1]) * n0[1];
  return { a: aa, b: bb, n: towards < 0 ? [-n0[0], -n0[1]] : n0, len: Math.hypot(bb[0] - aa[0], bb[1] - aa[1]) };
}

// door + full-height glazing openings expressed as a line with a clearance half-width
export function openings(F) {
  const out = [];
  for (const d of F.doors || []) {
    if (d.kind === 'double') out.push([d.hinge[0], d.hinge[1], d.other[0], d.other[1], 0.16]);
    else if (d.kind === 'swing') {
      if (d.jamb) out.push([d.hinge[0], d.hinge[1], d.jamb[0], d.jamb[1], 0.16]);
      else {
        const ax = Math.cos(d.angleClosed || 0), az = Math.sin(d.angleClosed || 0);
        out.push([d.hinge[0], d.hinge[1], d.hinge[0] + ax * (d.width || 0.9), d.hinge[1] + az * (d.width || 0.9), 0.16]);
      }
    } else if (d.from && d.to) out.push([d.from[0], d.from[1], d.to[0], d.to[1], 0.16]);
  }
  for (const g of F.glass || []) if (Array.isArray(g)) out.push([g[0], g[1], g[2], g[3], 0.12]);
  for (const w of F.windows || []) if ((w.sill ?? 9) < 0.08) out.push([w.a[0], w.a[1], w.b[0], w.b[1], 0.12]);
  return out;
}

// cut a 1-D span [0, L] by opening spans projected onto the edge line
export function subtractSpans(L, cuts) {
  let spans = [[0, L]];
  for (const [c0, c1] of cuts) {
    const next = [];
    for (const [s0, s1] of spans) {
      if (c1 <= s0 || c0 >= s1) { next.push([s0, s1]); continue; }
      if (c0 > s0) next.push([s0, c0]);
      if (c1 < s1) next.push([c1, s1]);
    }
    spans = next;
  }
  return spans.filter(([s0, s1]) => s1 - s0 > 0.07);
}
