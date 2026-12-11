// Movable architectural components (data/white.json -> floors[f].doors / curtains / glassPartitions / headers, optional data.lift):
//   doors    : swing, double (pair of swing leaves), slide (bypass / multi-panel / overhead garage), pocket
//   curtains : pleated double layer — translucent sheer (window side) + warm-neutral blackout (room side);
//              `single: true` stacks one drape to the `a` end; `kind: 'roller'` = cassette + roller screen + weighted hem
//   glass    : frameless shower / WC partitions, 1.2 cm clear glass on slender 3 cm trims
//   headers  : solid white lintels with unbroken Klein-blue halftone section-cut caps
//   lift     : optional multi-storey elevator cab + landing doors (only built when data.lift is present)
import * as THREE from 'three';
import { box, bar, merge, extrude } from '../geo.js';
import { makeInWall, openingFrame } from './openings.js';

const easeIO = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const smooth = t => t * t * (3 - 2 * t);
const clamp01 = v => Math.max(0, Math.min(1, v));

function mk(geo, mat, { cast = true, recv = true, name = 'comp', edge = null, comp = null, stat = false } = {}) {
  if (!geo) return null;
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast; m.receiveShadow = recv; m.name = name;
  if (edge) m.userData.edge = edge;
  if (comp) m.userData.comp = comp;
  if (stat) m.userData.stat = true;
  return m;
}
// draw-call diet: fold every static (non-animated) component mesh of a floor into one mesh per name + material
function mergeStatic(g) {
  const byKey = new Map();
  for (const o of [...g.children]) {
    if (!o.isMesh || !o.userData.stat) continue;
    const key = o.name + '|' + o.material.uuid;
    (byKey.get(key) || byKey.set(key, []).get(key)).push(o);
  }
  for (const list of byKey.values()) {
    if (list.length < 2) continue;
    const geo = merge(list.map(o => { const q = o.geometry.clone(); q.applyMatrix4(o.matrix); return q; }));
    const m = mk(geo, list[0].material, { name: list[0].name, cast: list[0].castShadow, recv: list[0].receiveShadow, edge: list[0].userData.edge });
    for (const o of list) { g.remove(o); o.geometry.dispose(); }
    g.add(m);
  }
}

function leaf(L, h, M, kind, comp, { thick = 0.045, frameless = false, panels = 0, handleAt = 'end', noHandle = false } = {}) {
  const g = new THREE.Group();
  const hx = handleAt === 'end' ? Math.max(0.08, L - 0.085) : Math.min(L - 0.08, 0.085);
  if (kind === 'glass') {
    const fz = 0.017, r = frameless ? 0.022 : 0.04, s = frameless ? 0 : 0.035;
    g.add(mk(box(s + 0.002, r, -0.006, L - s - 0.002, h - r, 0.006), M.glass, { cast: false, recv: false, name: 'glass', edge: 'hard', comp }));
    const fr = [box(0, 0, -fz, L, r, fz), box(0, h - r, -fz, L, h, fz)];
    if (!frameless) fr.push(box(0, r, -fz, s, h - r, fz), box(L - s, r, -fz, L, h - r, fz));
    if (!noHandle) fr.push(box(hx - 0.011, 0.86, -0.052, hx + 0.011, 1.46, 0.052));
    g.add(mk(merge(fr), M.frame, { name: 'frames', edge: 'soft', comp }));
  } else if (panels) {
    const t = thick, parts = [box(0.02, 0.03, -t / 2 + 0.012, L - 0.02, h - 0.03, t / 2 - 0.012)];
    for (let i = 0; i < panels; i++) parts.push(box(0, i * h / panels + 0.012, -t / 2, L, (i + 1) * h / panels - 0.012, t / 2));
    g.add(mk(merge(parts), M.door, { name: 'door', edge: 'soft', comp }));
  } else {
    // Pure minimalist flush flat door slab (平板门) — zero surface trim lines
    g.add(mk(box(0.003, 0.008, -thick / 2, L - 0.003, h, thick / 2), M.door, { name: 'door', edge: 'soft', comp }));
    // Pocket doors (插入门) have NO protruding lever handles so they slide cleanly into the wall slot!
    if (noHandle) {
      const pulls = [];
      for (const sg of [1, -1]) pulls.push(box(hx - 0.007, 0.94, sg * (thick / 2) - 0.0015, hx + 0.007, 1.12, sg * (thick / 2) + 0.0015));
      g.add(mk(merge(pulls), M.metal || M.frame, { name: 'handles', comp }));
    } else {
      const hw = [];
      for (const sg of [1, -1]) {
        const rose = new THREE.CylinderGeometry(0.024, 0.024, 0.01, 18).rotateX(Math.PI / 2).translate(hx, 1.02, sg * (thick / 2 + 0.005));
        const neck = new THREE.CylinderGeometry(0.01, 0.01, 0.026, 12).rotateX(Math.PI / 2).translate(hx, 1.02, sg * (thick / 2 + 0.022));
        hw.push(rose, neck);
        const dir = handleAt === 'end' ? -1 : 1;
        const lever = new THREE.CylinderGeometry(0.009, 0.009, 0.125, 12).rotateZ(Math.PI / 2).translate(hx + dir * 0.0625, 1.02, sg * (thick / 2 + 0.034));
        hw.push(lever);
      }
      g.add(mk(merge(hw), M.metal || M.frame, { name: 'handles', comp }));
    }
  }
  return g;
}

function buildDoor(d, M, parent, floor, floorY = 0) {
  const comp = { type: 'door', id: d.id, floor };
  const ctl = { id: d.id, floor, t: 0, target: 0, label: d.label };
  const yBase = d.y ?? floorY;
  const h = d.h ?? 2.25;

  if (d.kind === 'swing') {
    const pivot = new THREE.Group(); pivot.name = 'door-' + d.id;
    pivot.position.set(d.hinge[0], yBase, d.hinge[1]);
    let w = d.width, aClosed = d.angleClosed, aOpen = d.angleOpen;
    if (d.jamb && (w === undefined || aClosed === undefined)) {
      const dx = d.jamb[0] - d.hinge[0], dz = d.jamb[1] - d.hinge[1];
      w = Math.hypot(dx, dz);
      aClosed = Math.atan2(dz, dx);
      aOpen = aClosed + THREE.MathUtils.degToRad(d.open ?? 95);
    }
    pivot.add(leaf(w, h, M, d.mat || 'white', comp, { frameless: d.mat === 'glass' && h < 2.3 }));
    parent.add(pivot);
    ctl.apply = e => { pivot.rotation.y = -(aClosed + (aOpen - aClosed) * e); };
  } else if (d.kind === 'double') {
    const mid = [(d.hinge[0] + d.other[0]) / 2, (d.hinge[1] + d.other[1]) / 2];
    const openRad = THREE.MathUtils.degToRad(d.open ?? 95);
    const pivots = [];
    for (const [hinge, sign] of [[d.hinge, 1], [d.other, -1]]) {
      const dx = mid[0] - hinge[0], dz = mid[1] - hinge[1], w = Math.hypot(dx, dz);
      const aClosed = Math.atan2(dz, dx), aOpen = aClosed + sign * openRad;
      const pv = new THREE.Group(); pv.name = 'door-' + d.id;
      pv.position.set(hinge[0], yBase, hinge[1]);
      pv.add(leaf(w, h, M, d.mat || 'white', comp));
      parent.add(pv);
      pivots.push({ pv, aClosed, aOpen });
    }
    ctl.apply = e => { for (const { pv, aClosed, aOpen } of pivots) pv.rotation.y = -(aClosed + (aOpen - aClosed) * e); };
  } else {
    const pA = d.from || d.a, pB = d.to || d.b;
    const [x0, z0] = pA, [x1, z1] = pB;
    const L = Math.hypot(x1 - x0, z1 - z0);
    const u = [(x1 - x0) / L, (z1 - z0) / L], n = [-u[1], u[0]];
    const rot = -Math.atan2(u[1], u[0]);
    const dir = d.dir || u;
    const leavesN = d.kind === 'pocket' ? 1 : (d.leaves || d.panels || 2);
    const travel = d.travel ?? (d.kind === 'pocket' ? L * 0.9 : (L / leavesN) * 0.85);
    const groups = [];
    const make = (s0, len, off, moving, mult = 1) => {
      const G = new THREE.Group(); G.rotation.y = rot;
      const base = new THREE.Vector3(x0 + u[0] * s0 + n[0] * off, yBase, z0 + u[1] * s0 + n[1] * off);
      G.position.copy(base);
      const glass = (d.mat ?? (d.kind === 'pocket' ? 'white' : 'glass')) === 'glass';
      G.add(leaf(len, h, M, glass ? 'glass' : 'white', comp, {
        thick: d.thick || (glass ? 0.035 : 0.042),
        panels: d.up ? 5 : 0,
        handleAt: Math.sign(dir[0] * u[0] + dir[1] * u[1]) > 0 ? 'start' : 'end',
        noHandle: d.kind === 'pocket' || d.noHandle === true,
      }));
      parent.add(G); groups.push({ G, base, moving, mult });
    };
    if (leavesN >= 2 && !d.up) {
      // leaves translate by −dir and stack behind the fixed leaf at that end of the opening, so they never leave it
      const pw = L / leavesN, toEnd = dir[0] * u[0] + dir[1] * u[1] < 0, last = leavesN - 1;
      for (let i = 0; i < leavesN; i++) {
        const k = toEnd ? last - i : i;                       // k = steps away from the fixed leaf
        const off = (k % 2 ? 0.048 : 0);
        make(i * pw - (i > 0 ? 0.015 : 0), pw + 0.015, off, k > 0, k / Math.max(1, last));
      }
    } else {
      make(0, L, 0, true, 1);
    }
    ctl.apply = e => {
      for (const { G, base, moving, mult } of groups) {
        if (!moving) continue;
        if (d.up) G.position.set(base.x, base.y + travel * e, base.z);
        else G.position.set(base.x - dir[0] * travel * mult * e, base.y, base.z - dir[1] * travel * mult * e);
      }
    };
  }
  ctl.apply(0);
  return ctl;
}

const pleated = (n, h) => {
  const g = new THREE.PlaneGeometry(1, h, n * 6, 1);
  g.translate(0.5, h / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    // crisp architectural wave amplitude (2.0 cm instead of 4.2 cm) so drapes hang straight and flush
    p.setZ(i, 0.020 * Math.sin(x * n * Math.PI * 2) * (0.65 + 0.35 * Math.min(1, x * 6)));
  }
  g.deleteAttribute('uv'); g.computeVertexNormals();
  return g;
};

// Architectural door casing (门套): jamb lining inside the opening + slim 4 cm architrave on both wall faces with a
// 6 mm shadow reveal, so every leaf sits inside a real architectural opening instead of a raw plaster cut.
function openingOf(d) {
  if (d.kind === 'double' && d.other) return [d.hinge, d.other];
  if (d.kind === 'swing') {
    if (d.jamb) return [d.hinge, d.jamb];
    const ax = Math.cos(d.angleClosed || 0), az = Math.sin(d.angleClosed || 0), w = d.width || 0.9;
    return [d.hinge, [d.hinge[0] + ax * w, d.hinge[1] + az * w]];
  }
  if (d.from && d.to) return [d.from, d.to];
  if (d.a && d.b) return [d.a, d.b];
  return null;
}

// per-jamb wall faces of an opening (falls back to the other jamb, then to the declared thickness)
function jambFaces(fr, t = 0.2) {
  const A = fr.jA || {}, B = fr.jB || {};
  const lo = v => v ?? null;
  const loA = lo(A.lo) ?? lo(B.lo) ?? -t / 2, hiA = lo(A.hi) ?? lo(B.hi) ?? t / 2;
  const loB = lo(B.lo) ?? lo(A.lo) ?? -t / 2, hiB = lo(B.hi) ?? lo(A.hi) ?? t / 2;
  // head members follow the shared (intersection) faces: never proud of the thinner jamb
  return { loA, hiA, loB, hiB, lo: Math.max(loA, loB), hi: Math.min(hiA, hiB) };
}
// vertical prism over a plan quad (any winding)
const quadPrism = (q, y0, y1) => extrude([q], y0, y1);

function buildCasing(d, M, parent, yBase, inW) {
  const op = openingOf(d);
  if (!op) return;
  const fr = openingFrame(inW, op[0], op[1], 0.2);
  if (!fr || fr.L < 0.3) return;
  const { loA, hiA, loB, hiB, lo, hi } = jambFaces(fr);
  const h = (d.h ?? 2.25), yb = yBase ?? 0, P = fr.at;
  const sA = fr.sA, sB = fr.sB, aw = 0.045, pr = 0.014, lin = 0.012, parts = [];
  // jamb + head lining: 12 mm boards covering the full wall depth, flush with both faces (no sliver at the faces)
  parts.push(quadPrism([P(sA, loA), P(sA + lin, loA), P(sA + lin, hiA), P(sA, hiA)], yb, yb + h));
  parts.push(quadPrism([P(sB - lin, loB), P(sB, loB), P(sB, hiB), P(sB - lin, hiB)], yb, yb + h));
  parts.push(quadPrism([P(sA, lo), P(sB, lo), P(sB, hi), P(sA, hi)], yb + h - lin, yb + h));
  // architrave: 4.5 cm casing, 1.4 cm proud, on each wall face of its own jamb (stops exactly on the jamb corner)
  for (const side of [1, -1]) {
    const fA = side > 0 ? hiA : loA, fB = side > 0 ? hiB : loB, fH = side > 0 ? hi : lo, o = side * (pr / 2 + 0.001);
    parts.push(bar(P(sA - aw, fA + o), P(sA, fA + o), yb, yb + h + aw, pr));
    parts.push(bar(P(sB, fB + o), P(sB + aw, fB + o), yb, yb + h + aw, pr));
    parts.push(bar(P(sA - aw, fH + o), P(sB + aw, fH + o), yb + h, yb + h + aw, pr));
  }
  parent.add(mk(merge(parts), M.white, { name: 'casing', edge: 'soft', stat: true }));
}

// Roller blind (卷帘): white headbox cassette + matte off-white screen + slim dark weighted hem bar.
// t = 1 → fully raised into the cassette, t = 0 → hem down at y0. The screen is a unit plane scaled in y.
const blindPlane = new THREE.PlaneGeometry(1, 1).translate(0, -0.5, 0);
function buildRoller(c, M, parent, floor, Lv) {
  const comp = { type: 'curtain', id: c.id, floor };
  const L = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]);
  if (L < 0.1) return null;
  const ux = (c.b[0] - c.a[0]) / L, uz = (c.b[1] - c.a[1]) / L;
  const n = c.n || [-uz, ux], rot = -Math.atan2(uz, ux);
  const top = Lv.floor + (c.top ?? (Lv.ceil - Lv.floor - 0.05)), CAS = 0.065, bot = Lv.floor + (c.y0 ?? 0.02);
  const yRoll = top - CAS, full = Math.max(0.2, yRoll - bot);
  const mx = (c.a[0] + c.b[0]) / 2, mz = (c.a[1] + c.b[1]) / 2;
  // cassette, screen and hem bar are strictly coplanar on c.a..c.b (zero protruding offset) so all blinds align razor-flush!
  const cas = bar([c.a[0], c.a[1]], [c.b[0], c.b[1]], yRoll, top, CAS);
  parent.add(mk(cas, M.frame, { name: 'blind-box', cast: false, edge: 'soft', stat: true }));
  const fabric = new THREE.Mesh(blindPlane, M.blind || M.drapeS);
  fabric.name = 'blind'; fabric.userData.comp = comp;
  fabric.position.set(mx, yRoll, mz); fabric.rotation.y = rot;
  fabric.castShadow = true; fabric.receiveShadow = true;
  const hem = new THREE.Mesh(new THREE.BoxGeometry(L - 0.008, 0.026, 0.024), M.hem || M.dark || M.frame);
  hem.name = 'blind-hem'; hem.userData.comp = comp; hem.rotation.y = rot; hem.castShadow = true;
  parent.add(fabric, hem);
  const ctl = { id: c.id, floor, t: 1, target: 1, kind: 'roller' };
  ctl.apply = e => {
    const h = full * (1 - e);
    fabric.scale.set(L - 0.006, Math.max(0.001, h), 1);
    fabric.visible = h > 0.004;
    hem.position.set(mx, yRoll - h - 0.011, mz);
    hem.visible = h > 0.004;
  };
  ctl.apply(1);
  return ctl;
}

function buildCurtain(c, M, parent, floor, Lv) {
  if (c.kind === 'roller') return buildRoller(c, M, parent, floor, Lv);
  const comp = { type: 'curtain', id: c.id, floor };
  const L0 = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]);
  if (L0 < 0.1) return null;
  const ux = (c.b[0] - c.a[0]) / L0, uz = (c.b[1] - c.a[1]) / L0;
  const n = c.n || [-uz, ux];
  const y0 = c.y0 ?? Lv.floor;
  const y1 = Math.min(c.y1 ?? 2.70, Lv.ceil - 0.06);
  const h = Math.max(0.4, y1 - y0 - 0.03);
  const single = !!c.single;
  const half = (single ? L0 : L0 / 2) + 0.01, drapes = [], track = [];
  for (const [kind, off, mat] of [['sheer', -0.022, M.drapeS], ['heavy', 0.028, M.drapeH]]) {
    const geo = pleated(Math.max(4, Math.round(half / 0.18)), h);
    for (const end of single ? [0] : [0, 1]) {
      const m = new THREE.Mesh(geo, mat); m.name = kind === 'sheer' ? 'drape-sheer' : 'drape';
      const [px, pz] = end ? c.b : c.a, dx = end ? -ux : ux, dz = end ? -uz : uz;
      m.position.set(px + n[0] * off, y0 + 0.015, pz + n[1] * off);
      m.rotation.y = -Math.atan2(dz, dx);
      m.castShadow = false; m.receiveShadow = true; m.userData.comp = comp;
      m.userData.half = half;
      m.userData.stack = Math.max(0.15, Math.min(single ? 0.44 : 0.36, half * (kind === 'heavy' ? 0.15 : 0.11)));
      parent.add(m); drapes.push(m);
    }
    track.push(bar(
      [c.a[0] + n[0] * off, c.a[1] + n[1] * off],
      [c.b[0] + n[0] * off, c.b[1] + n[1] * off],
      y1 - 0.024, y1, 0.018
    ));
  }
  parent.add(mk(merge(track), M.frame, { name: 'curtain-track', cast: false, stat: true }));
  const ctl = { id: c.id, floor, t: 1, target: 1 };
  ctl.apply = e => { for (const m of drapes) m.scale.x = THREE.MathUtils.lerp(m.userData.half, m.userData.stack, e); };
  ctl.apply(1);
  return ctl;
}

// Frameless shower enclosures: 10 mm clear glass, slim matte-grey floor channel + wall profiles + top stabiliser,
// an optional hinged door panel (`door: [t0, t1]` metres along a→b) set 2 cm proud with a slim pull bar.
function buildGlassPartitions(list, y0, M, parent) {
  if (!list || !list.length) return;
  const panes = [], trims = [];
  for (const item of list) {
    const it = Array.isArray(item) ? { a: [item[0], item[1]], b: [item[2], item[3]], h: item[4] } : item;
    const a = it.a, b = it.b, h = it.h || 2.1, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.05) continue;
    const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, nx = -uz, nz = ux;
    const P = (t, o = 0) => [a[0] + ux * t + nx * o, a[1] + uz * t + nz * o];
    const cuts = it.door ? [[0, it.door[0]], [it.door[1], L]] : [[0, L]];
    for (const [t0, t1] of cuts) if (t1 - t0 > 0.02) panes.push(bar(P(t0 + 0.002), P(t1 - 0.002), y0 + 0.012, y0 + h, 0.01));
    trims.push(bar(P(0), P(L), y0, y0 + 0.012, 0.03));                                       // floor channel
    trims.push(bar(P(0), P(L), y0 + h - 0.002, y0 + h + 0.02, 0.016));                       // top stabiliser
    for (const t of [0.012, L - 0.012]) trims.push(bar(P(t - 0.012), P(t + 0.012), y0, y0 + h, 0.026));  // wall profiles
    if (it.door) {
      const [d0, d1] = it.door, o = 0.022;
      panes.push(bar(P(d0 + 0.004, o), P(d1 - 0.004, o), y0 + 0.02, y0 + h - 0.01, 0.01));
      trims.push(bar(P(d0 + 0.004, o), P(d0 + 0.016, o), y0 + 0.02, y0 + h - 0.01, 0.014));   // hinge-side clamp line
      const hx = d1 - 0.06;
      trims.push(bar(P(hx - 0.008, o + 0.03), P(hx + 0.008, o + 0.03), y0 + 0.75, y0 + 1.35, 0.014));
      trims.push(bar(P(hx - 0.008, o - 0.03), P(hx + 0.008, o - 0.03), y0 + 0.75, y0 + 1.35, 0.014));
    }
  }
  parent.add(mk(merge(panes), M.glass, { cast: false, recv: false, name: 'glass', edge: 'hard' }));
  parent.add(mk(merge(trims), M.metal || M.frame, { name: 'frames', edge: 'soft' }));
}

export function capQuads(quads, y) {
  const pos = [], nor = [], uv = [];
  for (const q of quads) {
    let [A, B, C, D] = q;
    if ((B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) > 0) [B, D] = [D, B];
    for (const p of [A, B, C, A, C, D]) { pos.push(p[0], y, p[1]); nor.push(0, 1, 0); uv.push(p[0], -p[1]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

export function buildHeaders(list, M, parent, cap, defaultY1, inW = null) {
  if (!list || !list.length) return 0;
  const parts = [], caps = [];
  let capY = defaultY1;
  for (const h of list) {
    const y0 = h.y0;
    const y1 = h.y1 ?? defaultY1;
    capY = y1;
    let quad = null;
    if (h.n && h.s) {
      const P = (p, s) => [p[0] + h.n[0] * s, p[1] + h.n[1] * s];
      quad = [P(h.a, h.s[0]), P(h.b, h.s[0]), P(h.b, h.s[1]), P(h.a, h.s[1])];
    } else {
      const t = h.t || 0.2;
      const fr = !h.fixed && inW ? openingFrame(inW, h.a, h.b, t) : null;
      if (fr && (fr.jA || fr.jB)) {
        // closure pass: centred on the real wall, as deep as each adjoining jamb, running 6 cm into both jamb masses
        const { lo, hi } = jambFaces(fr, t), P = fr.at;
        const s0 = fr.sA - fr.extA, s1 = fr.sB + fr.extB;
        quad = [P(s0, lo), P(s1, lo), P(s1, hi), P(s0, hi)];
      } else {
        const dx = h.b[0] - h.a[0], dz = h.b[1] - h.a[1], L = Math.hypot(dx, dz) || 1, n = [-dz / L, dx / L];
        const P = (p, s) => [p[0] + n[0] * s, p[1] + n[1] * s];
        quad = [P(h.a, -t / 2), P(h.b, -t / 2), P(h.b, t / 2), P(h.a, t / 2)];
      }
    }
    parts.push(quadPrism(quad, y0, y1));
    caps.push(quad);
  }
  parent.add(mk(merge(parts), M.white, { name: 'walls', edge: 'hard' }));
  if (cap && caps.length) {
    const c = mk(capQuads(caps, capY + 0.004), M.cut, { cast: false, name: 'cut' });
    c.renderOrder = 0;
    cap.add(c);
  }
  return list.length;
}

// ---------- optional multi-storey lift ----------
function liftMaterials() {
  const shell = new THREE.MeshStandardMaterial({ color: '#ebe5da', metalness: 0.28, roughness: 0.42, emissive: '#ffdfb8', emissiveIntensity: 0 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#e3e8e8', transparent: true, opacity: 0.2, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide, emissive: '#ffdfb8', emissiveIntensity: 0 });
  const panel = new THREE.MeshStandardMaterial({ color: '#fff6ea', emissive: '#ffdfb8', emissiveIntensity: 0.55, roughness: 0.6, transparent: true, opacity: 0.82, side: THREE.DoubleSide, depthWrite: false });
  const inlay = new THREE.MeshStandardMaterial({ color: '#dcd5c9', roughness: 0.35, emissive: '#ffdfb8', emissiveIntensity: 0 });
  for (const m of [shell, glass, panel, inlay]) { m.userData.base = m.opacity; m.userData.baseT = m.transparent; }
  return { shell, glass, panel, inlay };
}

function buildCab(LM) {
  const g = new THREE.Group(); g.name = 'lift-cab';
  const X = 0.68, Z0 = -0.70, Z1 = 0.62, Hc = 2.36, comp = { type: 'lift' };
  const shell = [
    box(-X, -0.05, Z0, X, 0.03, Z1),
    box(-X, 0.03, Z0, X, Hc, Z0 + 0.04),
    box(-X, 0.03, Z1 - 0.04, -0.41, Hc, Z1), box(0.41, 0.03, Z1 - 0.04, X, Hc, Z1), box(-0.41, 2.2, Z1 - 0.04, 0.41, Hc, Z1),
    box(-X, Hc - 0.05, Z0, X, Hc, Z0 + 0.16), box(-X, Hc - 0.05, Z1 - 0.16, X, Hc, Z1), box(-X, Hc - 0.05, Z0, -X + 0.14, Hc, Z1), box(X - 0.14, Hc - 0.05, Z0, X, Hc, Z1),
  ];
  g.add(mk(merge(shell), LM.shell, { name: 'lift', edge: 'soft', comp }));
  g.add(mk(merge([box(-X + 0.035, 0.12, Z0 + 0.06, -X + 0.045, Hc - 0.05, Z1 - 0.06), box(X - 0.045, 0.12, Z0 + 0.06, X - 0.035, Hc - 0.05, Z1 - 0.06)]), LM.glass, { cast: false, recv: false, name: 'glass', comp }));
  g.add(mk(box(-X + 0.14, Hc - 0.035, Z0 + 0.16, X - 0.14, Hc - 0.02, Z1 - 0.16), LM.panel, { cast: false, recv: false, name: 'lift-panel', comp }));
  const doors = [-1, 1].map(s => {
    const G = new THREE.Group();
    G.add(mk(box(s < 0 ? -0.41 : -0.004, 0.03, -0.012, s < 0 ? 0.004 : 0.41, 2.2, 0.012), LM.shell, { name: 'lift', edge: 'soft', comp }));
    G.position.z = 0.645; g.add(G); return { G, s };
  });
  return { g, doors };
}

function buildLanding(f, L, LM, M, parent, cap, opening) {
  const y0 = L.floor, yc = L.ceil, z = 0.925, comp = { type: 'lift' };
  parent.add(mk(merge([box(-0.748, L.slab0, -0.035, -0.722, yc, 0.035), box(0.722, L.slab0, -0.035, 0.748, yc, 0.035)]), LM.shell, { name: 'lift', cast: false }));
  const [ox0, , ox1] = opening, oz1 = 1.055;
  parent.add(mk(merge([box(ox0 - 0.05, y0, oz1 - 0.01, ox0, y0 + 2.36, oz1 + 0.018), box(ox1, y0, oz1 - 0.01, ox1 + 0.05, y0 + 2.36, oz1 + 0.018), box(ox0 - 0.05, y0 + 2.31, oz1 - 0.01, ox1 + 0.05, y0 + 2.36, oz1 + 0.018)]), LM.shell, { name: 'lift', edge: 'soft' }));
  buildHeaders([{ a: [ox0 - 0.06, 0.8], b: [ox1 + 0.06, 0.8], n: [0, 1], s: [opening[1] - 0.8, opening[3] - 0.8], y0: y0 + 2.31, y1: yc }], M, parent, cap, yc);
  return [-1, 1].map(s => {
    const G = new THREE.Group();
    G.add(mk(box(s < 0 ? ox0 : -0.006, y0 + 0.004, z - 0.014, s < 0 ? 0.006 : ox1, y0 + 2.31, z + 0.014), LM.shell, { name: 'lift', edge: 'soft', comp }));
    parent.add(G); return { G, s };
  });
}

export function buildComponents({ data, floors, site, siteM, scene, order }) {
  const ORDER = order || Object.keys(data.floors).sort((a, b) => data.levels[a].floor - data.levels[b].floor);
  const doors = [], curtains = [], byId = new Map();
  let nHeaders = 0;

  for (const f of ORDER) {
    const F = floors[f], D = data.floors[f], Lv = data.levels[f];
    const g = new THREE.Group(); g.name = 'comps-' + f;
    const inW = makeInWall(D.walls || []);
    for (const d of D.doors || []) {
      const c = buildDoor(d, F.M, g, f, Lv.floor);
      buildCasing(d, F.M, g, d.y ?? Lv.floor, inW);
      doors.push(c); byId.set('door:' + d.id, c);
    }
    for (const c of D.curtains || []) {
      const k = buildCurtain(c, F.M, g, f, Lv);
      if (k) { curtains.push(k); byId.set('curtain:' + c.id, k); }
    }
    buildGlassPartitions(D.glassPartitions, Lv.floor, F.M, g);
    nHeaders += buildHeaders(D.headers, F.M, g, F.cap, Lv.ceil, inW);
    for (const o of g.children) o.updateMatrix();
    mergeStatic(g);
    F.group.add(g); F.comps = g;
  }

  if (data.site?.doors && site?.common) {
    const g = new THREE.Group(); g.name = 'comps-site';
    const grY = data.levels[ORDER[0]]?.ground ?? 0;
    for (const d of data.site.doors) {
      const c = buildDoor(d, siteM, g, 'site', grY);
      doors.push(c); byId.set('door:' + d.id, c);
    }
    site.common.add(g);
  }

  // Optional lift
  let lift = null, LM = null, cab = null, landings = null;
  if (data.lift && ORDER.length > 1) {
    LM = liftMaterials();
    cab = buildCab(LM);
    if (data.lift.rotY) cab.g.rotation.y = data.lift.rotY;
    scene.add(cab.g);
    landings = {};
    for (const f of ORDER) {
      const lg = new THREE.Group();
      if (data.lift.rotY) lg.rotation.y = data.lift.rotY;
      floors[f].comps.add(lg);
      landings[f] = buildLanding(f, data.levels[f], LM, floors[f].M, lg, floors[f].cap, data.lift.opening);
      nHeaders++;
    }
    const startIdx = Math.max(0, ORDER.indexOf('1F'));
    lift = { s: startIdx, from: startIdx, to: startIdx, phase: 'idle', t: 0, dur: 1, door: 1, queue: null };
  }

  const stopY = i => data.levels[ORDER[i]].floor + (floors[ORDER[i]].offset || 0);
  const yAt = s => { const k = Math.max(0, Math.min(ORDER.length - 2, Math.floor(s))), fr = s - k; return stopY(k) + (stopY(k + 1) - stopY(k)) * fr; };
  const aAt = s => { const k = Math.max(0, Math.min(ORDER.length - 2, Math.floor(s))), fr = s - k; return floors[ORDER[k]].a.floor + (floors[ORDER[k + 1]].a.floor - floors[ORDER[k]].a.floor) * fr; };

  function placeLift() {
    if (!lift || !cab) return;
    cab.g.position.y = yAt(lift.s);
    const e = smooth(clamp01(lift.door));
    for (const { G, s } of cab.doors) G.position.x = s * 0.395 * e;
    const at = Math.round(lift.s), parked = Math.abs(lift.s - at) < 1e-3 && lift.phase !== 'moving';
    ORDER.forEach((f, i) => { const o = parked && i === at ? e : 0; for (const { G, s } of landings[f]) G.position.x = s * 0.5 * o; });
    const a = aAt(lift.s);
    for (const m of Object.values(LM)) {
      const base = m.userData.base ?? 1, t = m.userData.baseT || a < 0.995;
      if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true; }
      m.opacity = base * a;
      if (!m.userData.baseT) m.depthWrite = a > 0.6;
    }
    cab.g.visible = a > 0.01;
  }

  function setLiftFloor(f, snap = false) {
    if (!lift) return;
    const i = ORDER.indexOf(f); if (i < 0) return;
    if (snap) { Object.assign(lift, { s: i, from: i, to: i, phase: 'idle', door: 1, queue: null }); placeLift(); return; }
    if (lift.phase === 'idle' && Math.abs(lift.s - i) < 1e-3) { if (lift.door < 1) lift.phase = 'opening'; return; }
    if (lift.phase === 'moving') { lift.queue = i; return; }
    lift.to = i; lift.phase = lift.door > 0 ? 'closing' : 'start';
  }

  function stepLift(dt) {
    if (!lift) return false;
    const ph = lift.phase;
    if (ph === 'closing') { lift.door -= dt / 0.75; if (lift.door <= 0) { lift.door = 0; lift.phase = 'start'; } }
    else if (ph === 'start') { lift.from = lift.s; lift.t = 0; lift.dur = 1.1 + Math.abs(data.levels[ORDER[lift.to]].floor - data.levels[ORDER[Math.round(lift.from)]].floor) * 0.32; lift.phase = 'moving'; }
    else if (ph === 'moving') {
      lift.t += dt / lift.dur; const k = Math.min(1, lift.t); lift.s = lift.from + (lift.to - lift.from) * easeIO(k);
      if (k >= 1) { lift.s = lift.to; if (lift.queue !== null && lift.queue !== lift.to) { lift.to = lift.queue; lift.queue = null; lift.phase = 'start'; } else { lift.queue = null; lift.phase = 'opening'; } }
    } else if (ph === 'opening') { lift.door += dt / 0.9; if (lift.door >= 1) { lift.door = 1; lift.phase = 'idle'; } }
    placeLift();
    return ph !== 'idle';
  }

  const setAll = (list, v) => { for (const c of list) c.target = clamp01(v); };
  function stepList(list, dur, dt) {
    let moving = false;
    for (const c of list) {
      if (c.t === c.target) continue;
      const d = Math.sign(c.target - c.t); c.t += d * dt / dur;
      if ((d > 0 && c.t > c.target) || (d < 0 && c.t < c.target)) c.t = c.target;
      c.apply(easeIO(c.t)); moving = true;
    }
    return moving;
  }
  const snapList = list => { for (const c of list) { c.t = c.target; c.apply(easeIO(c.t)); } };

  const api = {
    doors, curtains, lift, cab: cab?.g || null,
    hasLift: !!lift,
    setDoors(v, snap) { setAll(doors, v); if (snap) snapList(doors); },
    setDoor(id, v, snap) { const c = byId.get('door:' + id); if (!c) return false; c.target = clamp01(v); if (snap) snapList([c]); return true; },
    setCurtains(v, snap) { setAll(curtains, v); if (snap) snapList(curtains); },
    setCurtain(id, v, snap) { const c = byId.get('curtain:' + id); if (!c) return false; c.target = clamp01(v); if (snap) snapList([c]); return true; },
    toggle(comp) {
      if (comp.type === 'lift') { api.cycleLift(); return; }
      const c = byId.get(comp.type + ':' + comp.id); if (!c) return;
      c.target = c.target > 0.5 ? 0 : 1;
    },
    setLiftFloor,
    cycleLift() { if (!lift) return null; const i = (Math.round(lift.phase === 'moving' ? lift.to : lift.s) + 1) % ORDER.length; setLiftFloor(ORDER[i]); return ORDER[i]; },
    get liftFloor() { return lift ? ORDER[Math.round(lift.phase === 'idle' || lift.phase === 'opening' ? lift.s : lift.to)] : null; },
    get doorsOpen() { return doors.length ? doors.reduce((s, c) => s + c.target, 0) / doors.length : 0; },
    // share of window treatments currently drawn down (0 = all open), for night spill coupling
    shading() { return curtains.length ? curtains.reduce((s, c) => s + (1 - c.t), 0) / curtains.length : 0; },
    get curtainsOpen() { return curtains.length ? curtains.reduce((s, c) => s + c.target, 0) / curtains.length : 0; },
    get busy() { return (lift && lift.phase !== 'idle') || doors.some(c => c.t !== c.target) || curtains.some(c => c.t !== c.target); },
    setNight(k) {
      if (!LM) return;
      LM.panel.emissiveIntensity = 0.55 + k * 2.4;
      LM.shell.emissiveIntensity = k * 0.16;
      LM.inlay.emissiveIntensity = k * 0.22;
      LM.glass.emissiveIntensity = k * 0.35;
    },
    place: placeLift,
    step(dt) { const a = stepList(doors, 1.1, dt), b = stepList(curtains, 1.4, dt), c = stepLift(dt); return a || b || c; },
    counts() {
      const k = {};
      for (const f of ORDER) for (const d of data.floors[f].doors || []) k[d.kind] = (k[d.kind] || 0) + 1;
      return {
        doors: doors.length,
        headers: nHeaders,
        byKind: k,
        curtains: curtains.length,
        rollers: curtains.filter(c => c.kind === 'roller').length,
        glassPartitions: ORDER.reduce((s, f) => s + (data.floors[f].glassPartitions || []).length, 0),
      };
    },
  };
  placeLift();
  return api;
}
