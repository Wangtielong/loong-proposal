// =====================================================================================================
// interior-detail.js — the architectural interior layer of a flat white model (Occam pass: 如无必要，勿增实体).
// Only true architecture lives here; surfaces, art, lighting fixtures and planting belong to the downstream renderer.
//   · ceiling        : one flat plaster plane over the real floor polygon (hidden in axonometric, shown at eye level)
//   · skirting       : flush 8 cm baseboard along every interior wall face (skips doors & full-height glass)
//   · curtain pelmets: recessed ceiling slots over the pleated-curtain tracks (roller blinds carry their own cassette)
// Legacy detail.json keys (walls / fixtures / plants / tracks / pendants / soffits) are deliberately ignored.
import * as THREE from 'three';
import { bar, merge, flat } from '../geo.js';
import { openings, subtractSpans } from './walls.js';

const mesh = (geo, mat, { cast = true, recv = true, name = '', edge = null } = {}) => {
  if (!geo) return null;
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast; m.receiveShadow = recv;
  if (name) m.name = name;
  if (edge) m.userData.edge = edge;
  return m;
};

// rounded slab along a plan segment, grown OUTWARD from its wall face by `d`
function slabSeg(a, b, n, d, y0, y1, inset = 0) {
  const ax = a[0] + n[0] * (inset + d / 2), az = a[1] + n[1] * (inset + d / 2);
  const bx = b[0] + n[0] * (inset + d / 2), bz = b[1] + n[1] * (inset + d / 2);
  return bar([ax, az], [bx, bz], y0, y1, d);
}
export function buildInteriorDetail({ data, detail, f, M, y0, yc }) {
  const group = new THREE.Group(); group.name = 'interior-' + f;
  const ceiling = new THREE.Group(); ceiling.name = 'ceiling-' + f;
  ceiling.visible = false;
  const F = data.floors[f];
  const walls = F.walls || [];
  const inner = F.inner || [];
  const D = detail || {};
  const parts = { panels: [], dark: [] };
  const add = (k, g) => { if (g) parts[k].push(g.index ? g.toNonIndexed() : g); };

  // ---------------------------------------------------------------- flush recessed skirting
  {
    const ops = openings(F);
    const P = [], SG = [], h = 0.08, d = 0.012;
    for (const L of walls) for (let i = 0; i < L.length; i++) {
      const p = L[i], q = L[(i + 1) % L.length];
      const ex = q[0] - p[0], ez = q[1] - p[1], EL = Math.hypot(ex, ez);
      if (EL < 0.25) continue;
      const ux = ex / EL, uz = ez / EL, nx = -uz, nz = ux;
      for (const sgn of [1, -1]) {
        const mx = (p[0] + q[0]) / 2 + nx * sgn * 0.055, mz = (p[1] + q[1]) / 2 + nz * sgn * 0.055;
        // face is interior when the probe point is inside the floor polygon but outside every wall solid
        let inFloor = false;
        for (let a = 0, b = inner.length - 1; a < inner.length; b = a++) {
          const [xa, za] = inner[a], [xb, zb] = inner[b];
          if ((za > mz) !== (zb > mz) && mx < (xb - xa) * (mz - za) / (zb - za) + xa) inFloor = !inFloor;
        }
        if (!inFloor) continue;
        let inWall = false;
        for (const W of walls) {
          let c = false;
          for (let a = 0, b = W.length - 1; a < W.length; b = a++) {
            const [xa, za] = W[a], [xb, zb] = W[b];
            if ((za > mz) !== (zb > mz) && mx < (xb - xa) * (mz - za) / (zb - za) + xa) c = !c;
          }
          if (c) { inWall = true; break; }
        }
        if (inWall) continue;
        // clip door / glazing openings
        const cuts = [];
        for (const [oax, oaz, obx, obz, half] of ops) {
          const dx = obx - oax, dz = obz - oaz, OL = Math.hypot(dx, dz) || 1;
          if (Math.abs(ux * dz / OL - uz * dx / OL) > 0.2) continue;
          const t0 = (oax - p[0]) * ux + (oaz - p[1]) * uz, t1 = (obx - p[0]) * ux + (obz - p[1]) * uz;
          const dist = Math.abs((oax - p[0]) * nx + (oaz - p[1]) * nz);
          if (dist > half + 0.06) continue;
          const lo = Math.max(0, Math.min(t0, t1) - half), hi = Math.min(EL, Math.max(t0, t1) + half);
          if (hi > lo) cuts.push([lo, hi]);
        }
        for (const [s0, s1] of subtractSpans(EL, cuts)) {
          const a0 = [p[0] + ux * s0, p[1] + uz * s0], a1 = [p[0] + ux * s1, p[1] + uz * s1];
          P.push(slabSeg(a0, a1, [nx * sgn, nz * sgn], d, y0 + 0.008, y0 + 0.008 + h, 0));
          SG.push(slabSeg(a0, a1, [nx * sgn, nz * sgn], 0.0035, y0 + 0.008 + h + 0.001, y0 + 0.008 + h + 0.007, 0));
        }
      }
    }
    add('panels', merge(P));
    add('dark', merge(SG));
  }

  // ---------------------------------------------------------------- curtain pelmet slots (attached to ceiling group so they never float in bird's-eye cutaway!)
  {
    const P = [];
    for (const c of F.curtains || []) {
      if (c.kind === 'roller') continue;
      const L0 = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]);
      if (L0 < 0.3) continue;
      const ux = (c.b[0] - c.a[0]) / L0, uz = (c.b[1] - c.a[1]) / L0;
      const n = c.n || [-uz, ux];
      const yTop = yc - 0.12, yBot = Math.min(yTop - 0.04, (c.y1 ?? 2.72));
      if (yTop - yBot > 0.015) {
        for (const off of [-0.055, 0.055]) {
          P.push(bar([c.a[0] + n[0] * off, c.a[1] + n[1] * off], [c.b[0] + n[0] * off, c.b[1] + n[1] * off], yBot, yTop, 0.024));
        }
        P.push(bar(c.a, c.b, yTop - 0.022, yTop, 0.12));
      }
    }
    const pg = merge(P);
    if (pg) ceiling.add(mesh(pg, M.ceiling || M.white, { cast: false, recv: true, name: 'pelmet' }));
  }

  // ---------------------------------------------------------------- flat interior ceiling (hidden by default)
  {
    const cy = yc - (D.ceiling?.drop ?? 0.12);
    const plane = flat([inner], cy, true);
    if (plane) ceiling.add(mesh(plane, M.ceiling || M.white, { cast: false, recv: true, name: 'ceiling' }));
  }

  // ---------------------------------------------------------------- assemble by material
  const put = (k, mat, opts = {}) => { const g = merge(parts[k]); if (g) group.add(mesh(g, mat, opts)); };
  put('panels', M.white, { name: 'skirting', edge: 'soft' });
  put('dark', M.dark, { cast: false, name: 'dark-trim' });

  return { group, ceiling };
}
