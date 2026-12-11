// White-model geometry: one white for architecture, one for furniture, Klein blue for the section cut.
// Everything is MeshStandard / MeshPhysical so the path tracer can render it as-is.
import * as THREE from 'three';
import { extrude, flat, bar, box, merge, shapeWithHoles } from '../geo.js';
import { flowLines, figures } from './graphics.js';
import { buildStairs } from '../stairs.js';
import { treeGeometry } from '../trees.js';
import { speckleTexture, halftoneTexture } from './env.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const KLEIN = '#002FA7';
export const DOT = 0.06;                                      // halftone dot pitch on the section cut (m)

export function materials() {
  const M = {
    // quiet-luxury clay family: gallery matte plaster, bone upholstery, honed stone, champagne-nickel hardware
    white: new THREE.MeshStandardMaterial({ color: '#f6f5f2', roughness: 0.88 }),
    floor: new THREE.MeshStandardMaterial({ color: '#e7e5e0', roughness: 0.42, emissive: '#ffb878', emissiveIntensity: 0 }),
    furn: new THREE.MeshStandardMaterial({ color: '#edeae4', roughness: 0.78 }),
    frame: new THREE.MeshStandardMaterial({ color: '#e5e2db', roughness: 0.5 }),
    metal: new THREE.MeshStandardMaterial({ color: '#b8b4ac', roughness: 0.38, metalness: 0.55 }),
    dark: new THREE.MeshStandardMaterial({ color: '#555552', roughness: 0.55, metalness: 0.25 }),
    stone: new THREE.MeshStandardMaterial({ color: '#e7e5e0', roughness: 0.55 }),
    linen: new THREE.MeshStandardMaterial({ color: '#edeae4', roughness: 0.94 }),
    plaster: new THREE.MeshStandardMaterial({ color: '#f6f5f2', roughness: 0.9 }),
    art: new THREE.MeshStandardMaterial({ color: '#eeece7', roughness: 0.95 }),
    mirror: new THREE.MeshPhysicalMaterial({ color: '#e9eaea', roughness: 0.06, metalness: 0.65, envMapIntensity: 1.4 }),
    shade: new THREE.MeshStandardMaterial({ color: '#f3eee5', roughness: 0.85, emissive: '#ffd7a8', emissiveIntensity: 0, side: THREE.DoubleSide }),
    cove: new THREE.MeshStandardMaterial({ color: '#fffaf2', roughness: 0.6, emissive: '#ffc98f', emissiveIntensity: 0 }),
    blue: new THREE.MeshStandardMaterial({ color: KLEIN, roughness: 0.55 }),
    cut: new THREE.MeshStandardMaterial({ color: '#ffffff', map: halftoneTexture({ cover: 0.34 }), roughness: 0.8 }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#dde4e6', transmission: 0, transparent: true, opacity: 0.14, depthWrite: false, roughness: 0.03, ior: 1.45, thickness: 0.02, envMapIntensity: 1.2, side: THREE.DoubleSide, emissive: '#ffb36b', emissiveIntensity: 0 }),
    ground: new THREE.MeshStandardMaterial({ color: '#ffffff', map: speckleTexture('#e5e5e4'), roughness: 0.95 }),
    tree: new THREE.MeshStandardMaterial({ color: '#e8e7e3', roughness: 0.8 }),      // pale warm armature under the foliage
    // art stair: refined matte architectural plaster for the soffit / ribbons, a slightly brighter honed stone for the
    // treads with a faint warm sheen, so the steps read crisp and spotless under sky light and step LEDs alike
    stair: new THREE.MeshStandardMaterial({ color: '#f7f6f4', roughness: 0.62 }),
    tread: new THREE.MeshPhysicalMaterial({ color: '#faf9f7', roughness: 0.52, sheen: 0.22, sheenRoughness: 0.55, sheenColor: '#fff3e4' }),
    // Step 5 · Craft #4: translucent pale celadon-grey mirror water over a recessed slate-grey stone basin
    water: new THREE.MeshPhysicalMaterial({ color: '#c7d6db', roughness: 0.04, envMapIntensity: 1.5, transparent: true, opacity: 0.72 }),
    pave: new THREE.MeshStandardMaterial({ color: '#f7f7f6', roughness: 0.55 }),
    earth: new THREE.MeshStandardMaterial({ color: '#e6e6e4', roughness: 0.95 }),
    shrub: new THREE.MeshStandardMaterial({ color: '#f6f6f5', roughness: 0.9 }),
  };
  M.cut.map.repeat.set(1 / (12 * DOT), 1 / (12 * DOT));
  M.ground.map.repeat.set(400, 400);
  return M;
}

const mesh = (geo, mat, { cast = true, recv = true, name } = {}) => { if (!geo) return null; const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = recv; if (name) m.name = name; return m; };

// ---------- Step 5 · Craft #4: warm-linen lounger pads (~4 cm, softly rounded) on the white lounger frames ----------
// same local frame as furnitureGeometry's 'lounger': seat box 0…0.30 over the full length, backrest block (0.55 long,
// 0.30…0.62) at the `back` end. The pad covers the seat up to the backrest, plus a slim pad on the backrest top.
export function loungerCushions(list, y0) {
  const parts = [], T = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1);
  const pad = (frame, u0, u1, ya, yb, hw) => { const g = new RoundedBoxGeometry(Math.abs(u1 - u0), yb - ya, hw * 2, 3, 0.014); g.translate((u0 + u1) / 2, (ya + yb) / 2, 0); g.applyMatrix4(frame); parts.push(g.index ? g.toNonIndexed() : g); };
  for (const [t, x, z, L, W, a, back] of list) {
    if (t !== 'lounger') continue;
    const frame = T.compose(P.set(x, y0, z), Q.setFromEuler(E.set(0, -a, 0)), S).clone();
    const hl = L / 2, hw = W / 2 - 0.025, k = (back || 1) > 0 ? 1 : -1, bk = k * hl - k * 0.55;   // backrest inner face
    pad(frame, -k * (hl - 0.025), bk - k * 0.006, 0.3, 0.342, hw);
    pad(frame, bk + k * 0.02, k * (hl - 0.025), 0.62, 0.648, hw);
  }
  if (!parts.length) return null;
  for (const g of parts) for (const key of Object.keys(g.attributes)) if (!['position', 'normal'].includes(key)) g.deleteAttribute(key);
  return merge(parts);
}

// =====================================================================================================
// Refined furniture: every CAD piece is rebuilt as a small set of sculpted, chamfered / fluted elements
// (rounded cushions, tapered legs, fluted drums, hollow vessels) strictly inside its [L, W] footprint.
// Local frame: u along L, v along W, y up from the floor pad.
// =====================================================================================================
// Polygon budget: straight joinery (r ≤ 2 cm) is a crisp 12-triangle box; only soft upholstery gets a light
// 2-segment rounding. SOFT_R is the threshold that also routes the piece into the edge-free 'soft' mesh.
const SOFT_R = 0.02;
function rboxGeo(w, h, d, r = 0) {
  w = Math.max(1e-3, w); h = Math.max(1e-3, h); d = Math.max(1e-3, d);
  if (r > SOFT_R) return new RoundedBoxGeometry(w, h, d, 2, Math.min(r, Math.min(w, h, d) * 0.49));
  return new THREE.BoxGeometry(w, h, d);
}

// solid of revolution from a [radius, y] profile (elliptical via sx / sz), optional partial sweep.
// Analytic normals per profile segment: smooth around the sweep, smooth across gentle profile bends, but HARD across
// corners sharper than ~35° (no dark smeared rims on thin shells), and end caps wound to face outward.
function latheGeo(profile, seg = 20, sx = 1, sz = 1, phiStart = 0, phiLen = Math.PI * 2) {
  const P = profile.map(([r, y]) => [Math.max(0, r), y]);
  const N = Math.max(8, Math.min(seg, 24)), pos = [], nor = [];
  const segN = [];
  for (let i = 0; i < P.length - 1; i++) {
    const dr = P[i + 1][0] - P[i][0], dy = P[i + 1][1] - P[i][1], l = Math.hypot(dr, dy) || 1;
    segN.push([dy / l, -dr / l]);                                // outward profile normal (r, y)
  }
  const COS = Math.cos(35 * Math.PI / 180);
  const vN = (i, k) => {                                         // normal of segment k at its profile point i
    const own = segN[k], other = segN[i === k ? k - 1 : k + 1];
    if (!other || own[0] * other[0] + own[1] * other[1] < COS) return own;
    const a = own[0] + other[0], b = own[1] + other[1], l = Math.hypot(a, b) || 1;
    return [a / l, b / l];
  };
  const W = (r, y, ph) => [Math.cos(ph) * r * sx, y, Math.sin(ph) * r * sz];
  const Nw = ([nr, ny], ph) => { const x = nr * Math.cos(ph) / sx, z = nr * Math.sin(ph) / sz, l = Math.hypot(x, ny, z) || 1; return [x / l, ny / l, z / l]; };
  for (let k = 0; k < P.length - 1; k++) {
    if (P[k][0] < 1e-6 && P[k + 1][0] < 1e-6) continue;
    const n0 = vN(k, k), n1 = vN(k + 1, k);
    for (let j = 0; j < N; j++) {
      const p0 = phiStart + phiLen * j / N, p1 = phiStart + phiLen * (j + 1) / N;
      const A = W(...P[k], p0), B = W(...P[k], p1), C = W(...P[k + 1], p1), D = W(...P[k + 1], p0);
      const nA = Nw(n0, p0), nB = Nw(n0, p1), nC = Nw(n1, p1), nD = Nw(n1, p0);
      // winding (A, D, C) / (A, C, B) faces along +profile-normal for increasing φ
      pos.push(...A, ...D, ...C, ...A, ...C, ...B);
      nor.push(...nA, ...nD, ...nC, ...nA, ...nC, ...nB);
    }
  }
  if (phiLen < Math.PI * 2 - 1e-3) {
    // flat end caps (fan over the closed profile), wound and lit to face away from the sweep
    for (const [ph, sg] of [[phiStart, -1], [phiStart + phiLen, 1]]) {
      const pts = P.map(([r, y]) => W(r, y, ph));
      const c = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length, a[2] + p[2] / pts.length], [0, 0, 0]);
      let nx = -Math.sin(ph) * sz * sg, nz = Math.cos(ph) * sx * sg; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
      for (let i = 0; i < pts.length - 1; i++) {
        let t = [c, pts[i], pts[i + 1]];
        const ux = t[1][0] - t[0][0], uy = t[1][1] - t[0][1], uz = t[1][2] - t[0][2];
        const vx = t[2][0] - t[0][0], vy = t[2][1] - t[0][1], vz = t[2][2] - t[0][2];
        const cx = uy * vz - uz * vy, cz = ux * vy - uy * vx;
        if (cx * nx + cz * nz < 0) t = [c, pts[i + 1], pts[i]];
        for (const p of t) { pos.push(...p); nor.push(nx, 0, nz); }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  return g;
}

// fluted drum (vertical grooves): r(θ) = r · (1 + amp·cos(nθ))
function flutedGeo(r, h, flutes = 16, amp = 0.035, seg = flutes * 3) {
  const pos = [], nor = [], uv = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const a = i / seg * Math.PI * 2, m = 1 + amp * Math.cos(flutes * a);
    for (const [y, v] of [[0, 0], [h, 1]]) {
      pos.push(Math.cos(a) * r * m, y, Math.sin(a) * r * m);
      nor.push(Math.cos(a), 0, Math.sin(a));
      uv.push(i / seg, v);
    }
  }
  for (let i = 0; i < seg; i++) { const a0 = i * 2, a1 = a0 + 2, b0 = a0 + 1, b1 = a1 + 1; idx.push(a0, b1, a1, a0, b0, b1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function furnitureKit(parts, frame) {
  const push = g => { if (g) parts.push(g.index ? g.toNonIndexed() : g); };
  const xf = g => { if (frame) g.applyMatrix4(frame); return g; };
  return {
    bx(u0, y0_, v0, u1, y1_, v1, r = 0.012) {
      const w = Math.abs(u1 - u0), h = Math.abs(y1_ - y0_), d = Math.abs(v1 - v0);
      if (w < 1.5e-3 || h < 1.5e-3 || d < 1.5e-3) return;
      const g = rboxGeo(w, h, d, r);
      g.translate((u0 + u1) / 2, (y0_ + y1_) / 2, (v0 + v1) / 2);
      push(xf(g));
    },
    // rounded box by centre, size and Euler rotation (local axes)
    bxr(u, y, v, w, h, d, r = 0.01, rx = 0, ry = 0, rz = 0) {
      const g = rboxGeo(w, h, d, r);
      if (rz) g.rotateZ(rz); if (rx) g.rotateX(rx); if (ry) g.rotateY(ry);
      g.translate(u, y, v);
      push(xf(g));
    },
    cy(rTop, rBot, h, u, y0_, v, seg = 24) {
      const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1);
      g.translate(u, y0_ + h / 2, v);
      push(xf(g));
    },
    lat(profile, y0_, u = 0, v = 0, o = {}) {
      const g = latheGeo(profile, o.seg || 40, o.sx || 1, o.sz || 1, o.phiStart || 0, o.phiLen ?? Math.PI * 2);
      if (o.sx && o.sx !== 1) g.scale(1, 1, 1);
      g.translate(u, y0_, v);
      push(xf(g));
    },
    drum(r, h, u, y0_, v, flutes = 16, amp = 0.035) {
      const g = flutedGeo(r, h, flutes, amp);
      g.translate(u, y0_, v);
      push(xf(g));
    },
    geo(g) { push(xf(g)); },
  };
}

// band of the shell wrapping the back of a seat (k = back sign on v)
const seatShell = (k, r0, r1, y0_, y1_, sweep = 0.62) => [[r1, y0_], [r1, y1_], [r0, y1_], [r0, y0_], [r1, y0_]];
function shellLathe(k, r0, r1, y0_, y1_, seg = 18, sweep = 3.3) {
  // centred on the back direction (local +v when k > 0); profile is a closed rectangle → solid curved band
  const mid = k > 0 ? Math.PI / 2 : -Math.PI / 2;
  const g = latheGeo([[r1, y0_], [r1, y1_], [r0, y1_], [r0, y0_], [r1, y0_]], seg, 1, 1, mid - sweep / 2, sweep);
  return g;
}

// Returns the crisp straight-joinery geometry (gets hairline edges); geometry.userData carries the edge-free buckets:
//   .curved : lathes / cylinders / extrusions / rounded hard parts (ceramics, tables, lamps) → M.furn, no edges
//   .uphol  : sofas, beds, armchairs, poufs, loungers soft parts → M.uphol, no edges
const UPHOL = new Set(['sofa', 'sectional', 'armchair', 'bed', 'pouf', 'lounger', 'arcSofa']);
const CAP = (seg, r = 0.2) => Math.max(10, Math.min(seg || 18, r > 0.45 ? 28 : r > 0.12 ? 20 : 14));
export function furnitureGeometry(list, y0, { tallTop = null, nearWall = null } = {}) {
  const tallH = tallTop !== null ? Math.max(2.25, tallTop - 0.02 - y0) : 2.25;
  const B = { hard: [], curved: [], uphol: [] };
  let soft = B.curved;
  const T = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1);
  let frame = null;
  const put = (g, r = 1) => { if (frame) g.applyMatrix4(frame); (r <= SOFT_R ? B.hard : soft).push(g.index ? g.toNonIndexed() : g); };
  const k = {
    bx: (u0, ya, v0, u1, yb, v1, r = 0.012) => {
      const w = Math.abs(u1 - u0), h = Math.abs(yb - ya), d = Math.abs(v1 - v0);
      if (w < 1.5e-3 || h < 1.5e-3 || d < 1.5e-3) return;
      const g = rboxGeo(w, h, d, r);
      g.translate((u0 + u1) / 2, (ya + yb) / 2, (v0 + v1) / 2);
      put(g, r);
    },
    bxr: (u, y, v, w, h, d, r, rx, ry, rz) => { const g = rboxGeo(w, h, d, r); if (rz) g.rotateZ(rz); if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); g.translate(u, y, v); put(g, r); },
    cy: (rt, rb, h, u, yy, v, seg) => { const g = new THREE.CylinderGeometry(rt, rb, h, CAP(seg, Math.max(rt, rb)), 1); g.translate(u, yy + h / 2, v); put(g); },
    lat: (profile, yy, u, v, o = {}) => { const rr = Math.max(...profile.map(p => p[0])) * Math.max(o.sx || 1, o.sz || 1); const g = latheGeo(profile, CAP(o.seg, rr), o.sx || 1, o.sz || 1, o.phiStart || 0, o.phiLen ?? Math.PI * 2); g.translate(u || 0, yy || 0, v || 0); put(g); },
    drum: (r, h, u, yy, v, flutes, amp) => { const g = flutedGeo(r, h, flutes || 16, amp === undefined ? 0.035 : amp); g.translate(u, yy, v); put(g); },
    geo: (g) => put(g),
    shell: (kk, r0, r1, ya, yb, seg, sweep) => { const g = shellLathe(kk, r0, r1, ya, yb, CAP(seg, r1), sweep); put(g); },
  };

  // --- seating runs: suppress the arm where another sofa of the same run continues along u -----------
  const seatRuns = new Map();
  const sofaItems = list.filter(f => f[0] === 'sofa' || f[0] === 'sectional');
  const runKey = f => Math.round(f[5] * 20) / 20 + '|' + (f[6] || 1);
  for (const f of sofaItems) { const key = runKey(f); (seatRuns.get(key) || seatRuns.set(key, []).get(key)).push(f); }
  const armAt = f => {
    const ux = Math.cos(f[5] || 0), uz = Math.sin(f[5] || 0), hl = f[3] / 2;
    let endNeg = false, endPos = false;
    for (const g of seatRuns.get(runKey(f)) || []) {
      if (g === f) continue;
      const dg = (g[1] - f[1]) * ux + (g[2] - f[2]) * uz, gl = g[3] / 2;
      const lo = dg - gl, hi = dg + gl;
      if (lo < -hl + 0.14 && hi > -hl - 0.55) endNeg = true;
      if (hi > hl - 0.14 && lo < hl + 0.55) endPos = true;
    }
    return [!endNeg, !endPos];
  };

  // dining / lounge chairs face their nearest table (CAD block rotations are often 0 for every chair)
  const tables = list.filter(f => ['table', 'roundTable', 'roundDining', 'roundCoffee', 'coffee'].includes(f[0]));
  const orient = f => {
    if (f[0] !== 'chair' || Math.max(f[3], f[4]) > 0.95 || f[7]) return f;
    let best = null, bd = 1.45;
    for (const tb of tables) {
      const reach = Math.max(tb[3], tb[4]) / 2 + 0.55, d = Math.hypot(f[1] - tb[1], f[2] - tb[2]);
      if (d < reach && d < bd + Math.max(tb[3], tb[4]) / 2) { bd = d - Math.max(tb[3], tb[4]) / 2; best = tb; }
    }
    if (!best) return f;
    let dx = f[1] - best[1], dz = f[2] - best[2];
    if (best[0] === 'table') {                                  // rectangular table: push straight out of its nearest long side
      const ca = Math.cos(best[5] || 0), sa = Math.sin(best[5] || 0);
      const lu = dx * ca + dz * sa, lv = -dx * sa + dz * ca;
      if (Math.abs(lu) / best[3] > Math.abs(lv) / best[4]) { dx = ca * Math.sign(lu); dz = sa * Math.sign(lu); }
      else { dx = -sa * Math.sign(lv); dz = ca * Math.sign(lv); }
    }
    return [f[0], f[1], f[2], f[3], f[4], Math.atan2(-dx, dz), 1];
  };

  for (const item0 of list) {
    const item = orient(item0);
    const [t, x, z, L, W, a, back] = item;
    frame = T.compose(P.set(x, y0, z), Q.setFromEuler(E.set(0, -(a || 0), 0)), S).clone();
    soft = UPHOL.has(t) ? B.uphol : B.curved;
    const hl = L / 2, hw = W / 2, bv = (back || 1) > 0 ? hw : -hw, s = Math.sign(bv);
    const s0 = Math.min(-hw, hw), s1 = Math.max(-hw, hw);

    switch (t) {
      // ---------------------------------------------------------------- sofas / sectionals / armchairs
      case 'sofa': case 'sectional': {
        const [armL, armR] = armAt(item);
        const aw = 0.155, dep = 2 * hw;
        const bIn = s * (hw - Math.min(0.26, dep * 0.21));           // back frame inner face
        const u0 = -hl + (armL ? aw : 0.012), u1 = hl - (armR ? aw : 0.012);
        k.bx(-hl + 0.075, 0.0, s0 + 0.075, hl - 0.075, 0.048, s1 - 0.075, 0.02);                        // recessed plinth
        k.bx(-hl + 0.015, 0.045, s0 + 0.015, hl - 0.015, 0.30, s1 - 0.015, 0.06);                       // sculpted base frame
        const n = Math.max(1, Math.round((u1 - u0) / 0.84));
        for (let i = 0; i < n; i++) {
          const a0 = u0 + (u1 - u0) * i / n, a1 = u0 + (u1 - u0) * (i + 1) / n;
          k.bx(a0 + 0.007, 0.285, s0 + 0.02, a1 - 0.007, 0.425, s1 - 0.022, 0.062);                      // seat cushions
        }
        // back frame (runs the full length, behind the arms)
        k.bx(-hl + 0.015, 0.05, Math.min(bIn, s * hw), hl - 0.015, 0.76, Math.max(bIn, s * hw), 0.05);
        // leaning plush back cushions
        const nb = Math.max(1, Math.round((u1 - u0) / 0.9));
        for (let i = 0; i < nb; i++) {
          const a0 = u0 + (u1 - u0) * i / nb, a1 = u0 + (u1 - u0) * (i + 1) / nb;
          k.bxr((a0 + a1) / 2, 0.575, s * (hw - 0.135), Math.abs(a1 - a0) - 0.012, 0.30, 0.20, 0.055, s * 0.20, 0, 0);
        }
        // arms
        if (armL) { k.bx(-hl + 0.01, 0.05, s0 + 0.02, -hl + aw, 0.60, s1 - 0.02, 0.075); k.bx(-hl + 0.01, 0.58, s0 + 0.04, -hl + aw - 0.01, 0.625, s1 - 0.04, 0.04); }
        if (armR) { k.bx(hl - aw, 0.05, s0 + 0.02, hl - 0.01, 0.60, s1 - 0.02, 0.075); k.bx(hl - aw + 0.01, 0.58, s0 + 0.04, hl - 0.01, 0.625, s1 - 0.04, 0.04); }
        // throw pillows, angled against the back
        const pn = Math.max(2, Math.min(5, Math.round((u1 - u0) / 0.62)));
        for (let i = 0; i < pn; i++) {
          const pu = u0 + (u1 - u0) * (i + 0.5) / pn + (i % 2 ? 0.02 : -0.02);
          k.bxr(pu, 0.585, s * (hw - 0.30), 0.40, 0.34, 0.115, 0.055, s * 0.30, (i % 2 ? 1 : -1) * 0.10, 0);
        }
        break;
      }
      case 'armchair': {
        // tub chair: one sculpted elliptical wrap-around shell (body + arms + back), round seat drum + soft cushion
        const ex = hl - 0.004, ez = hw - 0.004, th = Math.min(0.095, Math.min(ex, ez) * 0.28);
        const mid = s > 0 ? Math.PI / 2 : -Math.PI / 2, sw = 3.8;
        k.lat([[0, 0], [1 - 0.12 / ez, 0], [1 - 0.12 / ez, 0.05], [0, 0.05]], 0, 0, 0, { seg: 48, sx: ex, sz: ez });   // recessed plinth
        k.lat([[1, 0.045], [1, 0.70], [1 - th / ez, 0.70], [1 - th / ez, 0.045], [1, 0.045]], 0, 0, 0, { seg: 48, sx: ex, sz: ez, phiStart: mid - sw / 2, phiLen: sw });
        const ix = ex - th * 0.75, iz = ez - th * 0.75;
        k.lat([[0, 0.045], [0.985, 0.045], [1, 0.07], [1, 0.285], [0.975, 0.30], [0, 0.30]], 0, 0, 0, { seg: 48, sx: ix, sz: iz });   // seat drum
        k.lat([[0, 0.295], [0.955, 0.295], [0.99, 0.325], [0.985, 0.40], [0.93, 0.428], [0, 0.432]], 0, 0, 0, { seg: 48, sx: ix - 0.006, sz: iz - 0.006 }); // cushion
        k.bxr(0, 0.55, s * (iz - 0.10), Math.min(2 * ix - 0.16, 0.40), 0.24, 0.12, 0.045, s * 0.18, 0, 0); // lumbar pillow
        break;
      }
      case 'lounger': {
        // lounge sling: shallow plinth frame, sloped seat pad, angled backrest, tapered legs
        const kk = s;
        for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]])
          k.cy(0.016, 0.010, 0.22, su * (hl - 0.09), 0, sv * (hw - 0.09), 10);
        k.bx(-hl + 0.02, 0.20, s0 + 0.03, hl - 0.02, 0.255, s1 - 0.03, 0.015);                            // frame deck
        k.bx(-hl + 0.03, 0.25, s0 + 0.035, hl - 0.03, 0.335, s1 - 0.035, 0.035);                       // seat pad
        // reclined backrest sling + lumbar pad at the `back` end (tilted in the u–y plane)
        k.bxr(kk * (hl - 0.25), 0.56, 0, 0.075, 0.64, hw * 2 - 0.06, 0.03, 0, 0, -kk * 0.62);
        k.bxr(kk * (hl - 0.33), 0.50, 0, 0.07, 0.34, hw * 2 - 0.14, 0.03, 0, 0, -kk * 0.62);
        k.cy(0.012, 0.012, 0.36, kk * (hl - 0.10), 0.20, s0 + 0.04, 8);
        k.cy(0.012, 0.012, 0.36, kk * (hl - 0.10), 0.20, s1 - 0.04, 8);
        break;
      }
      // ---------------------------------------------------------------- beds + bedside
      case 'bed': {
        const headU = s * hl, footU = -s * hl;
        const uSpan = (aFromHead, bFromHead) => {
          const ua = headU - s * aFromHead, ub = headU - s * bFromHead;
          return [Math.min(ua, ub), Math.max(ua, ub)];
        };
        const hd = 0.10;                                                              // clean smooth headboard thickness
        k.bx(-hl + 0.08, 0, s0 + 0.08, hl - 0.08, 0.075, s1 - 0.08, 0.015);           // recessed floating plinth
        k.bx(-hl + 0.015, 0.07, s0 + 0.015, hl - 0.015, 0.31, s1 - 0.015, 0.032);     // upholstered bed frame
        // smooth minimalist headboard — NO vertical channel lines (left to AI render model)
        const [hu0, hu1] = uSpan(0, hd);
        k.bx(hu0, 0.06, s0 + 0.008, hu1, 1.08, s1 - 0.008, 0.028);
        // full-length chamfered mattress (works identically for back = +1 and back = -1)
        const [mu0, mu1] = uSpan(hd + 0.008, 2 * hl - 0.035);
        k.bx(mu0, 0.30, s0 + 0.035, mu1, 0.50, s1 - 0.035, 0.048);
        // full-length layered duvet resting flush on mattress
        const [du0, du1] = uSpan(hd + 0.42, 2 * hl - 0.018);
        k.bx(du0, 0.485, s0 + 0.022, du1, 0.558, s1 - 0.022, 0.038);
        // clean flat folded sheet turn-back resting directly on top of duvet (zero floating)
        const [tu0, tu1] = uSpan(hd + 0.35, hd + 0.52);
        k.bx(tu0, 0.535, s0 + 0.026, tu1, 0.574, s1 - 0.026, 0.024);
        // plump pillows resting solidly ON the 0.50 m mattress (bottom ~0.48 m, top ~0.62 m — zero air gap!)
        const npl = (2 * hw) >= 1.35 ? 2 : 1;
        const pw = Math.min(0.68, (2 * hw - 0.18) / npl - 0.04);
        for (let i = 0; i < npl; i++) {
          const pv = npl === 1 ? 0 : (-hw + 0.12 + (2 * hw - 0.24) * (i + 0.5) / npl);
          k.bxr(headU - s * (hd + 0.19), 0.548, pv, 0.28, 0.135, pw, 0.055, 0, 0, s * 0.18);
        }
        break;
      }
      case 'night': {
        const h = 0.50, topSeam = h - 0.034;
        k.bx(-hl + 0.055, 0, s0 + 0.055, hl - 0.055, 0.16, s1 - 0.055, 0.015);          // floating shadow recess
        k.bx(-hl + 0.012, 0.155, s0 + 0.012, hl - 0.012, topSeam, s1 - 0.012, 0.02);    // cabinet body
        for (const sg of [1, -1]) {                                                      // two drawer fronts, both faces
          const vf = sg * (hw + 0.002);
          for (let i = 0; i < 2; i++) {
            const ya = 0.17 + i * (topSeam - 0.19) / 2, yb = ya + (topSeam - 0.19) / 2 - 0.005;
            k.bx(-hl + 0.03, ya, Math.min(vf, vf - sg * 0.012), hl - 0.03, yb, Math.max(vf, vf - sg * 0.012), 0.006);
          }
        }
        k.bx(-hl + 0.002, topSeam, s0 + 0.002, hl - 0.002, h, s1 - 0.002, 0.012);        // top slab
        break;
      }
      // ---------------------------------------------------------------- chairs / benches / poufs
      case 'chair': case 'seat': {
        const bench = Math.max(L, W) > 0.95;
        if (bench) {
          // upholstered bench on four tapered legs
          const hp = 0.40;
          for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]])
            k.cy(0.022, 0.014, hp, su * (hl - 0.10), 0, sv * (hw - 0.10), 12);
          k.bx(-hl + 0.02, hp - 0.03, s0 + 0.02, hl - 0.02, hp, s1 - 0.02, 0.012);      // apron
          k.bx(-hl + 0.01, hp, s0 + 0.01, hl - 0.01, hp + 0.13, s1 - 0.01, 0.05);       // plush pad
        } else if (Math.max(L, W) < 0.45) {
          const sp = 0.65;                                                              // counter stool paired with 0.92 m bar island
          k.cy(0.022, 0.026, sp, 0, 0, 0, 16);
          k.cy(0.17, 0.18, 0.016, 0, 0, 0, 24);
          k.lat([[0.13, 0], [0.135, 0.006], [0.13, 0.012], [0.125, 0.006], [0.13, 0]], 0.27, 0, 0, { seg: 20 });
          k.lat([[0, 0], [0.17, 0], [0.18, 0.03], [0.17, 0.065], [0, 0.07]], sp, 0, 0, { seg: 24 });
        } else {
          const sp = 0.43;
          for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]])
            k.cy(0.019, 0.011, sp, su * (hl - 0.075), 0, sv * (hw - 0.075), 12);
          k.bx(-hl + 0.045, sp - 0.035, s0 + 0.045, hl - 0.045, sp - 0.01, s1 - 0.045, 0.01);
          k.bx(-hl + 0.03, sp, s0 + 0.03, hl - 0.03, sp + 0.065, s1 - 0.03, 0.03);      // seat pad
          const r1 = Math.min(hl, hw) - 0.004;
          k.shell(s, r1 - 0.045, r1, sp + 0.03, sp + 0.36, 32, 2.9);                     // curved wrap-around back shell
        }
        break;
      }
      case 'pouf': {
        const r = Math.min(hl, hw) - 0.005;
        k.lat([[0, 0.0], [r * 0.92, 0], [r, 0.05], [r, 0.33], [r * 0.9, 0.40], [r * 0.42, 0.435], [0, 0.44]], 0, 0, 0, { seg: 40 });
        for (let i = 0; i < 16; i++) {                                                  // soft channel seams
          const aa = i / 16 * Math.PI * 2;
          k.bxr(Math.cos(aa) * (r - 0.004), 0.19, Math.sin(aa) * (r - 0.004), 0.012, 0.26, 0.014, 0.005, 0, -aa, 0);
        }
        break;
      }
      // ---------------------------------------------------------------- tables
      case 'table': {
        const th = 0.745;
        k.bx(-hl + 0.004, th - 0.042, s0 + 0.004, hl - 0.004, th, s1 - 0.004, 0.014);   // chamfered top
        k.bx(-hl + 0.06, th - 0.075, s0 + 0.06, hl - 0.06, th - 0.04, s1 - 0.06, 0.008); // slim apron
        for (const su of [-1, 1]) { k.drum(0.165, th - 0.075, su * (hl * 0.50), 0, 0, 22, 0.05); k.cy(0.20, 0.21, 0.018, su * hl * 0.5, 0, 0, 22); }
        break;
      }
      case 'roundDining': case 'roundTable': case 'roundCoffee': case 'roundCoffeeX': {
        const r = Math.min(hl, hw) - 0.004;
        const th = t === 'roundCoffee' ? 0.34 : 0.745;
        k.cy(r, r - 0.004, 0.032, 0, th - 0.032, 0, 64);                                // thin round top
        k.cy(r - 0.006, r - 0.02, 0.03, 0, th - 0.062, 0, 64);                          // chamfer shadow
        if (t === 'roundCoffee') {
          k.drum(r * 0.58, th - 0.07, 0, 0, 0, 20, 0.045);
        } else {
          k.drum(0.16, th - 0.065, 0, 0, 0, 20, 0.06);
          k.cy(0.30, 0.31, 0.024, 0, 0, 0, 32);                                          // weighted base plate
        }
        break;
      }
      case 'coffee': {
        const th = 0.40;
        k.bx(-hl + 0.004, th - 0.034, s0 + 0.004, hl - 0.004, th, s1 - 0.004, 0.012);
        for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]])
          k.cy(0.013, 0.008, th - 0.034, su * (hl - 0.055), 0, sv * (hw - 0.055), 8);
        k.bx(-hl + 0.06, th - 0.10, s0 + 0.06, hl - 0.06, th - 0.034, s1 - 0.06, 0.008);
        break;
      }
      // ---------------------------------------------------------------- case goods
      case 'tall': {
        const front = nearWall ? (nearWall(x, z, -Math.sin(a || 0), Math.cos(a || 0)) > nearWall(x, z, Math.sin(a || 0), -Math.cos(a || 0)) ? 1 : -1) : s;
        k.bx(-hl + 0.05, 0, s0 + 0.05, hl - 0.05, 0.10, s1 - 0.05, 0.012);               // recessed toe kick
        k.bx(-hl, 0.10, s0, hl, tallH - 0.022, s1, 0.012);                               // carcass, 2 cm top shadow gap
        const doors = Math.max(1, Math.round((2 * hl) / 0.55));
        const vf = front * (hw + 0.003);
        for (let i = 0; i < doors; i++) {                                                // crisp door reveals
          const u0 = -hl + 0.004 + (2 * hl - 0.008) * i / doors, u1 = -hl + 0.004 + (2 * hl - 0.008) * (i + 1) / doors;
          k.bx(u0 + 0.003, 0.10, Math.min(vf, vf - front * 0.017), u1 - 0.003, tallH - 0.026, Math.max(vf, vf - front * 0.017), 0.006);
        }
        break;
      }
      case 'displayCabinet': {
        // Architectural Wine / Gallery Display Cabinet (酒柜/展示柜):
        // Clean massing articulation (no fussy props): lower closed base (0..0.86 m) + recessed open display niche
        // (0.86..2.08 m, set back 0.34 m with 2 slim shelves) + upper closed valance (2.08..tallH) + full rear backing.
        const front = nearWall ? (nearWall(x, z, -Math.sin(a || 0), Math.cos(a || 0)) > nearWall(x, z, Math.sin(a || 0), -Math.cos(a || 0)) ? 1 : -1) : -s;
        const topY = tallH - 0.022, baseY = 0.86, upY = 2.08, nicheD = Math.min(0.36, 2 * hw * 0.42), sideW = 0.055;
        const vFront = front * hw, vBack = -front * hw, vNicheBack = vFront - front * nicheD;
        const vr0 = Math.min(vBack, vNicheBack), vr1 = Math.max(vBack, vNicheBack);
        const vf0 = Math.min(vFront, vNicheBack), vf1 = Math.max(vFront, vNicheBack);
        k.bx(-hl + 0.05, 0, s0 + 0.05, hl - 0.05, 0.09, s1 - 0.05, 0.01);                // recessed toe kick
        k.bx(-hl, 0.09, vr0, hl, topY, vr1, 0.01);                                       // full-height rear mass (fills niche!)
        k.bx(-hl, 0.09, vf0, hl, baseY - 0.028, vf1, 0.01);                              // lower closed cabinet body
        k.bx(-hl, baseY - 0.028, vf0, hl, baseY, vf1, 0.008);                            // lower counter deck
        k.bx(-hl, upY, vf0, hl, topY, vf1, 0.01);                                        // upper closed valance body
        // left & right side cheeks framing the recessed display niche
        k.bx(-hl, baseY, vf0, -hl + sideW, upY, vf1, 0.008);
        k.bx(hl - sideW, baseY, vf0, hl, upY, vf1, 0.008);
        // 2 slim horizontal display shelves recessed slightly behind the front plane
        const vs0 = Math.min(vNicheBack, vFront - front * 0.03), vs1 = Math.max(vNicheBack, vFront - front * 0.03);
        for (const sy of [baseY + (upY - baseY) * 0.34, baseY + (upY - baseY) * 0.68]) {
          k.bx(-hl + sideW, sy - 0.013, vs0, hl - sideW, sy + 0.013, vs1, 0.006);
        }
        // crisp door panel divisions on lower & upper bands
        const doors = Math.max(2, Math.round((2 * hl) / 0.52)), vf = front * (hw + 0.003);
        for (let i = 0; i < doors; i++) {
          const u0 = -hl + 0.004 + (2 * hl - 0.008) * i / doors, u1 = -hl + 0.004 + (2 * hl - 0.008) * (i + 1) / doors;
          const dv0 = Math.min(vf, vf - front * 0.015), dv1 = Math.max(vf, vf - front * 0.015);
          k.bx(u0 + 0.003, 0.10, dv0, u1 - 0.003, baseY - 0.034, dv1, 0.005);
          k.bx(u0 + 0.003, upY + 0.008, dv0, u1 - 0.003, topY - 0.006, dv1, 0.005);
        }
        break;
      }
      case 'console': case 'low': case 'media': {
        const h = t === 'media' ? 0.44 : t === 'low' ? 0.84 : 0.78;
        const plinthH = t === 'media' ? 0.08 : 0.09;
        const bodyTop = h - 0.034;
        const front = nearWall ? (nearWall(x, z, -Math.sin(a || 0), Math.cos(a || 0)) > nearWall(x, z, Math.sin(a || 0), -Math.cos(a || 0)) ? 1 : -1) : -s;
        k.bx(-hl + 0.035, 0, s0 + 0.035, hl - 0.035, plinthH + 0.01, s1 - 0.035, 0.008); // recessed toe-kick / plinth
        k.bx(-hl + 0.003, plinthH, s0 + 0.003, hl - 0.003, bodyTop, s1 - 0.003, 0.01);   // cabinet carcass
        const bands = h > 0.65 ? 2 : 1, cols = Math.max(1, Math.round((2 * hl) / 0.60));
        const vf = front * (hw + 0.003);
        for (let b = 0; b < bands; b++) for (let c = 0; c < cols; c++) {
          const y0b = plinthH + 0.015 + (bodyTop - 0.015 - (plinthH + 0.015)) * b / bands;
          const y1b = plinthH + 0.015 + (bodyTop - 0.015 - (plinthH + 0.015)) * (b + 1) / bands;
          const u0 = -hl + 0.008 + (2 * hl - 0.016) * c / cols, u1 = -hl + 0.008 + (2 * hl - 0.016) * (c + 1) / cols;
          k.bx(u0 + 0.003, y0b + 0.003, Math.min(vf, vf - front * 0.014), u1 - 0.003, y1b - 0.003, Math.max(vf, vf - front * 0.014), 0.005);
        }
        k.bx(-hl, bodyTop, s0, hl, h, s1, 0.01);                                        // continuous stone/wood top slab
        break;
      }
      case 'island': {
        // Architectural Western-Kitchen Island / Bar Counter (h = 0.92 m):
        // solid joinery base on the `s` (kitchen/wall) side + 0.25 m knee-space overhang on the `-s` (barstool) side.
        const h = 0.92, topT = 0.042, bodyTop = h - topT, over = Math.min(0.26, W * 0.30);
        const vBack = s * hw, vBodyFront = -s * (hw - over);
        const vb0 = Math.min(vBack, vBodyFront), vb1 = Math.max(vBack, vBodyFront);
        k.bx(-hl + 0.04, 0, vb0 + 0.04, hl - 0.04, 0.09, vb1 - 0.04, 0.008);            // recessed plinth
        k.bx(-hl + 0.004, 0.085, vb0, hl - 0.004, bodyTop, vb1, 0.01);                  // joinery base + waterfall side cheeks
        // full-depth waterfall end panels at u = ±hl supporting the cantilevered bar top
        k.bx(-hl, 0, s0, -hl + 0.042, h, s1, 0.008);
        k.bx(hl - 0.042, 0, s0, hl, h, s1, 0.008);
        // cabinet door divisions on the corridor/kitchen face
        const cols = Math.max(2, Math.round((2 * hl - 0.09) / 0.58));
        const vf = vBack + s * 0.003;
        for (let c = 0; c < cols; c++) {
          const u0 = -hl + 0.048 + (2 * hl - 0.096) * c / cols, u1 = -hl + 0.048 + (2 * hl - 0.096) * (c + 1) / cols;
          k.bx(u0 + 0.003, 0.10, Math.min(vf, vf - s * 0.014), u1 - 0.003, bodyTop - 0.012, Math.max(vf, vf - s * 0.014), 0.005);
        }
        k.bx(-hl, bodyTop, s0, hl, h, s1, 0.01);                                        // full-width cantilevered bar counter slab
        break;
      }
      case 'kitchenSink': case 'kitchenCooktop': case 'kitchenCounter': {
        // Architectural Kitchen Worktop (h = 0.86 m) flush to wall (`wsg`), with 4 cm stone counter + backsplash,
        // cabinet doors on room face, and recessed undermount sink + gooseneck tap OR flush induction cooktop.
        const h = 0.86, topT = 0.038, bodyTop = h - topT;
        const vx = -Math.sin(a || 0), vz = Math.cos(a || 0);
        const dP = nearWall ? nearWall(x, z, vx, vz) : 9, dN = nearWall ? nearWall(x, z, -vx, -vz) : 9;
        const wsg = dP <= dN ? 1 : -1;                                                  // wall side (+1 or -1 on local v)
        const rf = -wsg * hw, wf = wsg * hw;
        const vToe0 = Math.min(wf, rf + wsg * 0.055), vToe1 = Math.max(wf, rf + wsg * 0.055);
        k.bx(-hl + 0.02, 0, vToe0, hl - 0.02, 0.09, vToe1, 0.006);                      // recessed front toe-kick
        k.bx(-hl + 0.002, 0.085, s0 + 0.002, hl - 0.002, bodyTop, s1 - 0.002, 0.008);   // lower cabinet carcass
        // lower cabinet door panels on the room side
        const cols = Math.max(2, Math.round((2 * hl) / 0.55));
        for (let c = 0; c < cols; c++) {
          const u0 = -hl + 0.006 + (2 * hl - 0.012) * c / cols, u1 = -hl + 0.006 + (2 * hl - 0.012) * (c + 1) / cols;
          k.bx(u0 + 0.003, 0.10, Math.min(rf, rf + wsg * 0.014) - wsg * 0.003, u1 - 0.003, bodyTop - 0.014, Math.max(rf, rf + wsg * 0.014) - wsg * 0.003, 0.005);
        }
        // rear backsplash upstand against the wall
        k.bx(-hl, h, Math.min(wf, wf - wsg * 0.022), hl, h + 0.045, Math.max(wf, wf - wsg * 0.022), 0.005);
        if (t === 'kitchenSink') {
          // build countertop around a 0.68 × 0.38 m recessed undermount sink basin so the basin is genuinely hollow!
          const sw = Math.min(0.34, hl * 0.42), sd = Math.min(0.185, hw * 0.58), vc = -wsg * 0.02;
          const sv0 = vc - sd, sv1 = vc + sd, sinkBot = h - 0.19;
          k.bx(-hl, bodyTop, s0, -sw, h, s1, 0.008);                                    // left counter slab
          k.bx(sw, bodyTop, s0, hl, h, s1, 0.008);                                      // right counter slab
          k.bx(-sw, bodyTop, s0, sw, h, sv0, 0.008);                                    // front/back strip 1
          k.bx(-sw, bodyTop, sv1, sw, h, s1, 0.008);                                    // front/back strip 2
          // sink basin floor + walls
          k.bx(-sw - 0.015, sinkBot, sv0 - 0.015, sw + 0.015, sinkBot + 0.018, sv1 + 0.015, 0.006);
          // tall gooseneck kitchen faucet on wall side of sink
          const fv = vc + wsg * (sd + 0.045);
          k.cy(0.016, 0.02, 0.28, 0, h, fv, 12);
          k.bxr(0, h + 0.27, fv - wsg * 0.085, 0.016, 0.016, 0.17, 0.007);
          k.cy(0.011, 0.011, 0.06, 0, h + 0.215, fv - wsg * 0.16, 10);
        } else {
          k.bx(-hl, bodyTop, s0, hl, h, s1, 0.008);                                     // continuous stone worktop
          if (t === 'kitchenCooktop') {
            // recessed flush cooktop plate + two minimal hob rings
            const cw = Math.min(0.36, hl * 0.48), cd = Math.min(0.20, hw * 0.62);
            k.bx(-cw, h - 0.002, -cd, cw, h + 0.008, cd, 0.006);
            for (const su of [-cw * 0.48, cw * 0.48]) {
              k.lat([[0.075, 0], [0.098, 0], [0.098, 0.012], [0.075, 0.012], [0.075, 0]], h + 0.008, su, 0, { seg: 18 });
            }
          }
        }
        break;
      }
      case 'vanity': {
        const h = 0.82;
        const ux = Math.cos(a || 0), uz = Math.sin(a || 0), vx = -Math.sin(a || 0), vz = Math.cos(a || 0);
        const dP = nearWall ? nearWall(x, z, vx, vz) : 9, dN = nearWall ? nearWall(x, z, -vx, -vz) : 9;
        const wsg = dP <= dN ? 1 : -1;                                                   // wall side
        const wd = Math.min(dP, dN);
        k.bx(-hl + 0.01, 0.32, s0 + 0.012, hl - 0.01, 0.44, s1 - 0.012, 0.012);          // floating body
        k.bx(-hl + 0.004, 0.32, s0 + 0.004, hl - 0.004, h - 0.05, s1 - 0.004, 0.012);
        k.bx(-hl - 0.005, h - 0.05, s0 - 0.005, hl + 0.005, h, s1 + 0.005, 0.008);       // counter slab
        // drawer reveal on the room side
        const rf = -wsg * (hw + 0.003);
        k.bx(-hl + 0.03, 0.36, Math.min(rf, rf + wsg * 0.014), hl - 0.03, h - 0.075, Math.max(rf, rf + wsg * 0.014), 0.006);
        // vessel basin(s) + curved minimalist spout: double vanity (双台盆) from 1.65 m, symmetric at u = ±0.24 L
        const basins = L >= 1.65 ? [-L * 0.24, L * 0.24] : [Math.max(-hl + 0.24, Math.min(hl - 0.24, 0))];
        const bsx = L >= 1.65 ? 0.9 : Math.max(0.62, Math.min(1.25, hl / 0.40));
        for (const bx0 of basins) {
          k.lat([[0, 0], [0.20, 0.001], [0.215, 0.028], [0.206, 0.10], [0.176, 0.116], [0.166, 0.10], [0.171, 0.022], [0, 0.022]], h - 0.004, bx0, 0, { seg: 20, sx: bsx, sz: 0.74 });
          const fu = bx0, fv = wsg * (hw - 0.10);
          k.cy(0.015, 0.019, 0.26, fu, h, fv, 12);
          k.bxr(fu, h + 0.245, fv - wsg * 0.075, 0.015, 0.015, 0.15, 0.007);
          k.cy(0.012, 0.012, 0.045, fu, h + 0.205, fv - wsg * 0.145, 10);
        }
        // backlit mirror mounted flat on the backing wall
        if (wd < 0.55) {
          const mw = L >= 1.65 ? Math.min(2 * hl - 0.12, 2.3) : Math.min(2 * hl * 0.82, 1.5), mh = 0.98, my = 1.18;
          const wf = wsg * wd;                                                           // wall face (local v)
          k.bx(-mw / 2 + 0.03, my + 0.03, Math.min(wf, wf - wsg * 0.018), mw / 2 - 0.03, my + mh - 0.03, Math.max(wf, wf - wsg * 0.018), 0.004);   // recessed backlight plate
          k.bx(-mw / 2, my, Math.min(wf - wsg * 0.018, wf - wsg * 0.034), mw / 2, my + mh, Math.max(wf - wsg * 0.018, wf - wsg * 0.034), 0.02);   // floating mirror slab
        }
        break;
      }
      // ---------------------------------------------------------------- bathroom
      case 'ovalTub': {
        const rx = hw, rz = hl;   // local: L along u (long axis), W along v
        const profile = [
          [0, 0.0], [0.72, 0.0], [0.96, 0.02], [1.0, 0.10], [1.0, 0.44], [0.985, 0.50], [0.95, 0.535],
          [0.90, 0.545], [0.86, 0.50], [0.82, 0.16], [0.60, 0.10], [0.30, 0.095], [0, 0.095],
        ];
        const g = latheGeo(profile, 24, hl, hw);
        k.geo(g);
        // floor-standing tub filler
        const fu = hl * 0.62, fv = hw * 0.72;
        k.cy(0.017, 0.021, 1.02, fu, 0.0, fv, 14);
        k.bxr(fu - 0.13, 1.00, fv, 0.26, 0.02, 0.022, 0.009);
        k.cy(0.013, 0.013, 0.05, fu - 0.12, 0.955, fv, 10);
        break;
      }
      case 'toilet': {
        const tk = 0.17, bw = hw, u0 = -hl + tk + 0.005, u1 = hl;
        k.bx(-hl, 0, -bw * 0.92, -hl + tk, 0.78, bw * 0.92, 0.012);                      // cistern block
        k.bx(-hl - 0.002, 0.78, -bw * 0.96, -hl + tk + 0.012, 0.805, bw * 0.96, 0.008);  // lid
        const D = (ins, r0 = bw) => { const sh = new THREE.Shape(), r = r0 - ins, cu = u1 - ins - r;
          sh.moveTo(u0 + ins * 0.5, -r); sh.lineTo(cu, -r); sh.absarc(cu, 0, r, -Math.PI / 2, Math.PI / 2, false); sh.lineTo(u0 + ins * 0.5, r); sh.closePath(); return sh; };
        const prism = (sh, ya, yb, bev = 0) => { const g = new THREE.ExtrudeGeometry(sh, { depth: yb - ya - 2 * bev, bevelEnabled: bev > 0, bevelSize: bev, bevelThickness: bev, bevelSegments: 1, curveSegments: 12 });
          g.rotateX(Math.PI / 2); g.translate(0, yb - bev, 0); k.geo(g); };
        prism(D(0.085), 0, 0.30);
        prism(D(0.014), 0.30, 0.40, 0.014);
        prism(D(0.026), 0.405, 0.432, 0.007);
        break;
      }
      case 'shower': {
        k.bx(-hl, 0, s0, hl, 0.022, s1, 0.006);                                          // flush stone tray
        k.bx(-hl + 0.02, 0, -0.012, -hl + 0.05, 2.08, 0.012, 0.006);                     // riser
        k.bx(-hl + 0.02, 2.06, -0.012, -hl + 0.30, 2.08, 0.012, 0.006);                  // arm
        k.cy(0.13, 0.13, 0.02, -hl + 0.36, 2.045, 0, 20);                                // rain head
        break;
      }
      // ---------------------------------------------------------------- rugs
      case 'rug': {
        k.bx(-hl, 0, s0, hl, 0.014, s1, 0.006);
        k.bx(-hl + 0.07, 0.013, s0 + 0.07, hl - 0.07, 0.0175, s1 - 0.07, 0.004);         // woven border reveal
        break;
      }
      case 'roundRug': {
        const r = Math.min(hl, hw);
        k.cy(r, r, 0.014, 0, 0, 0, 72);
        k.cy(r - 0.07, r - 0.07, 0.0175, 0, 0.013, 0, 72);
        break;
      }
      // ---------------------------------------------------------------- fireplace + generic
      case 'fireplace': {
        const H = 2.30, fw = 2 * hl - 0.16, rec = 0.17;              // opening width, recess depth
        const fv = -s * hw, bk = fv + s * rec;                      // `back` flag marks the wall side → firebox faces −s
        k.bx(-hl + 0.012, 0, s0 + 0.012, hl - 0.012, 0.15, s1 - 0.012, 0.012);        // floating hearth bench
        k.bx(-hl, 0.15, s > 0 ? bk : s0, hl, H, s > 0 ? s1 : bk, 0.006);                 // chimney breast, back mass
        k.bx(-hl, 0.15, Math.min(fv, bk), -fw / 2, H, Math.max(fv, bk), 0.006);         // left pier
        k.bx(fw / 2, 0.15, Math.min(fv, bk), hl, H, Math.max(fv, bk), 0.006);           // right pier
        k.bx(-fw / 2, 0.15, Math.min(fv, bk), fw / 2, 0.28, Math.max(fv, bk), 0.006);   // hearth lip
        k.bx(-fw / 2, 0.96, Math.min(fv, bk), fw / 2, H, Math.max(fv, bk), 0.006);      // lintel
        // slim steel reveal frame around the opening
        for (const [a0, b0, a1, b1] of [[-fw / 2 - 0.02, 0.28, fw / 2 + 0.02, 0.30], [-fw / 2 - 0.02, 0.94, fw / 2 + 0.02, 0.96], [-fw / 2 - 0.02, 0.30, -fw / 2, 0.94], [fw / 2, 0.30, fw / 2 + 0.02, 0.94]])
          k.bx(a0, b0, fv - 0.004, a1, b1, fv + 0.004, 0.003);
        break;
      }
      case 'tank': k.cy(Math.min(hl, hw), Math.min(hl, hw), 1.65, 0, 0, 0, 40); break;
      case 'arcSofa': {
        const r0 = L - W / 2, r1 = L + W / 2, a0 = a, a1 = a + (back || 1.5);
        const seat = latheGeo([[r0, 0], [r1, 0], [r1, 0.4], [r0, 0.4], [r0, 0]], 40, 1, 1, a0, a1 - a0);
        k.geo(seat);
        const rest = latheGeo([[r1 - 0.24, 0.4], [r1, 0.4], [r1, 0.74], [r1 - 0.24, 0.74], [r1 - 0.24, 0.4]], 40, 1, 1, a0, a1 - a0);
        k.geo(rest);
        break;
      }
      case 'snooker': {
        k.bx(-hl, 0.74, s0, hl, 0.84, s1, 0.01);
        for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.cy(0.05, 0.06, 0.74, su * (hl - 0.12), 0, sv * (hw - 0.12), 12);
        break;
      }
      case 'car': {
        k.bx(-hl, 0.12, s0, hl, 0.74, s1, 0.09);
        k.bxr(-hl * 0.1, 0.95, 0, Math.abs(hl * 1.3) - 0.12, 0.44, Math.abs(2 * hw) - 0.06, 0.1);
        break;
      }
      case 'tub': case 'sanitary': k.bx(-hl, 0, s0, hl, 0.45, s1, 0.05); break;
      default: k.bx(-hl, 0, s0, hl, L * W > 3 ? 0.3 : 0.42, s1, 0.02);
    }
  }
  const strip = list => { for (const g of list) for (const key of Object.keys(g.attributes)) if (!['position', 'normal'].includes(key)) g.deleteAttribute(key); return list; };
  const hard = merge(strip(B.hard)) || new THREE.BufferGeometry();
  hard.userData.curved = merge(strip(B.curved));
  hard.userData.uphol = merge(strip(B.uphol));
  return hard;
}

// ---------- glazing: clear pane + slender white frame ----------
export function glazing(segs, y0, y1) {
  const panes = [], frames = [];
  for (const [x0, z0, x1, z1] of segs) {
    const a = [x0, z0], c = [x1, z1], L = Math.hypot(x1 - x0, z1 - z0);
    panes.push(bar(a, c, y0 + 0.05, y1 - 0.05, 0.024));
    frames.push(bar(a, c, y0, y0 + 0.05, 0.07), bar(a, c, y1 - 0.05, y1, 0.07));
    const n = Math.max(1, Math.round(L / 2.4));
    for (let i = 0; i <= n; i++) {
      const t = i / n, px = x0 + (x1 - x0) * t, pz = z0 + (z1 - z0) * t, ux = (x1 - x0) / L * 0.02, uz = (z1 - z0) / L * 0.02;
      frames.push(bar([px - ux, pz - uz], [px + ux, pz + uz], y0, y1, 0.07));
    }
  }
  return { panes: merge(panes), frames: merge(frames) };
}

// ---------- section cut faces where walls meet the crop box ----------
function boxCuts(loops, crop, y0, y1) {
  if (!crop) return null;
  const [X0, Z0, X1, Z1] = crop, e = 0.012, parts = [];
  const on = (v, w) => Math.abs(v - w) < 0.03;
  for (const L of loops) for (let i = 0; i < L.length; i++) {
    const p = L[i], q = L[(i + 1) % L.length];
    for (const [k, v, sgn] of [[0, X0, -1], [0, X1, 1], [1, Z0, -1], [1, Z1, 1]]) {
      if (!on(p[k], v) || !on(q[k], v)) continue;
      const o = k === 0 ? [v + sgn * e, 0] : [0, v + sgn * e];
      const a = k === 0 ? [o[0], p[1]] : [p[0], o[1]], b2 = k === 0 ? [o[0], q[1]] : [q[0], o[1]];
      parts.push(bar(a, b2, y0, y1, 0.01));
    }
  }
  const g = merge(parts);
  if (g) { const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) + p.getZ(i), p.getY(i)); }
  return g;
}

export function buildFloor(data, f, M, { cut = 4.45 } = {}) {
  const F = data.floors[f], L = data.levels[f], crop = data.crop;
  const g = new THREE.Group(); g.name = 'white-' + f;
  const y0 = L.floor, yc = y0 + cut;
  const add = (o) => { if (o) g.add(o); return o; };
  add(mesh(extrude(F.slab, L.slab0, y0), M.white, { name: 'slab' }));
  add(mesh(flat(F.inner, y0 + 0.006), M.floor, { cast: false, name: 'floor' }));
  add(mesh(extrude(F.walls, y0, yc), M.white, { name: 'walls' }));
  add(mesh(flat(F.walls, yc + 0.003), M.cut, { cast: false, name: 'cut' }));
  add(mesh(boxCuts(F.walls, crop, y0, yc), M.cut, { cast: false, name: 'cut-side' }));
  if (F.low && F.low.length) add(mesh(extrude(F.low, y0, y0 + 1.1), M.white, { name: 'low' }));
  const gz = glazing(F.glass, y0, yc);
  add(mesh(gz.panes, M.glass, { cast: false, name: 'glass' }));
  add(mesh(gz.frames, M.frame, { name: 'frames' }));
  add(mesh(furnitureGeometry(F.furniture, y0 + 0.006), M.furn, { name: 'furniture' }));
  if (F.stairs && F.stairs.length) {
    add(buildStairs(F.stairs, y0, cut, { plaster: M.stair, tread: M.tread || M.stair }));   // shadow flags are set per mesh in stairs.js
  }
  return g;
}

export function buildGround(M, y = -0.15) {
  const geo = new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2);
  const m = mesh(geo, M.ground, { cast: false, name: 'ground' });
  m.position.y = y;
  return m;
}

export function buildTrees(list, M, y = -0.15) {
  const parts = [];
  const Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), P = new THREE.Vector3(), T = new THREE.Matrix4();
  list.forEach(([x, z, h, w], i) => {
    const g = treeGeometry(i + 3);
    g.applyMatrix4(T.compose(P.set(x, y, z), Q.setFromEuler(E.set(0, i * 1.7, 0)), S.set(w, h, w)));
    parts.push(g.index ? g.toNonIndexed() : g);
  });
  return mesh(merge(parts), M.tree, { name: 'trees' });
}

// =====================================================================================================
// Full model
// =====================================================================================================
export function cloneMats(P) { return Object.fromEntries(Object.entries(P).map(([k, m]) => { const c = m.clone(); c.userData = { base: m.opacity, baseT: m.transparent }; return [k, c]; })); }

export function floorMaterials(base) {
  const M = cloneMats({
    white: base.white, floor: base.floor, furn: base.furn, frame: base.frame, cut: base.cut, glass: base.glass, stair: base.stair, tread: base.tread,
    roof: base.white, flow: base.blue, fig: base.blue, water: base.water, tree: base.tree, shrub: base.shrub,
  });
  M.flow.side = THREE.DoubleSide;
  return M;
}

export function balustrade(polys, y) {
  const glass = [], cap = [];
  for (const P of polys) {
    const pts = P.filter((p, i) => !i || Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) > 0.05);
    // Step 6 · seamless corners: at every interior vertex the pane runs on by half its thickness and the cap by half its
    // width, so neighbouring runs overlap (no notch, no slit) while the free ends stop exactly on their wall faces
    const ext = (a, b, ea, eb) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L; return [[a[0] - ux * ea, a[1] - uz * ea], [b[0] + ux * eb, b[1] + uz * eb]]; };
    for (let i = 1; i < pts.length; i++) {
      const first = i === 1, last = i === pts.length - 1;
      glass.push(bar(...ext(pts[i - 1], pts[i], first ? 0 : 0.01, last ? 0 : 0.01), y + 0.05, y + 1.05, 0.02));
      cap.push(bar(...ext(pts[i - 1], pts[i], first ? 0 : 0.03, last ? 0 : 0.03), y + 1.05, y + 1.1, 0.06));
    }
  }
  return { glass: merge(glass), cap: merge(cap) };
}

// ---------- planting: white branching trees + soft white mounds ----------
const SPECIES = {
  canopy: { opt: { depth: 4, kids: [3, 3, 2, 2] }, h: [4.2, 7.4], k: 1.2, base: 1.6, w: 0.72 },
  columnar: { opt: { depth: 4, kids: [4, 2, 2, 2] }, h: [5.2, 8.8], k: 1.3, base: 2.0, w: 0.34 },
  maple: { opt: { depth: 4, kids: [3, 3, 2, 2] }, h: [2.8, 4.6], k: 1.1, base: 1.3, w: 0.86 },
  pine: { opt: { depth: 3, kids: [5, 2, 2] }, h: [3.6, 6.0], k: 1.0, base: 1.8, w: 0.78 },
};
const treeCache = {};
const treeGeo = (kind, v) => { const key = kind + v; if (!treeCache[key]) { const g = treeGeometry(v * 13 + kind.length * 5 + 1, SPECIES[kind].opt); treeCache[key] = g.index ? g.toNonIndexed() : g; } return treeCache[key]; };
let moundGeo = null;
export function buildPlanting(list, M, { hedges = [], hedgeY = 0 } = {}) {
  // list: [x, z, y, kind, size]
  const trees = [], mounds = [];
  const Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), P = new THREE.Vector3(), T = new THREE.Matrix4();
  let s = 17; const r = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  if (!moundGeo) { moundGeo = new THREE.IcosahedronGeometry(1, 1); moundGeo.deleteAttribute('uv'); if (moundGeo.index) moundGeo = moundGeo.toNonIndexed(); moundGeo.computeVertexNormals(); }
  for (const [x, z, y, kind, size] of list) {
    const sp = SPECIES[kind];
    if (sp) {
      const h = Math.min(sp.h[1], Math.max(sp.h[0], size * sp.k + sp.base)) * (0.9 + r() * 0.2), w = h * sp.w * (0.9 + r() * 0.2);
      const g = treeGeo(kind, Math.floor(r() * 4)).clone();
      g.applyMatrix4(T.compose(P.set(x, y, z), Q.setFromEuler(E.set(0, r() * 6.28, 0)), S.set(w, h, w)));
      trees.push(g);
    } else if (kind === 'shrub') {
      const n = 1 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        const a = r() * 6.28, d = i ? size * 0.45 : 0, rs = size * (i ? 0.55 : 0.7) * (0.85 + r() * 0.3);
        const g = moundGeo.clone(); g.applyMatrix4(T.compose(P.set(x + Math.cos(a) * d, y + rs * 0.42, z + Math.sin(a) * d), Q.identity(), S.set(rs, rs * 0.72, rs)));
        mounds.push(g);
      }
    }
  }
  const hedgeBoxes = hedges.map(([x0, z0, x1, z1]) => box(x0 + 0.1, hedgeY, z0 + 0.1, x1 - 0.1, hedgeY + 0.9, z1 - 0.1));
  const g = new THREE.Group(); g.name = 'planting';
  const t = mesh(merge(trees), M.tree, { name: 'trees' }); if (t) g.add(t);
  const m = mesh(merge([...mounds, ...hedgeBoxes]), M.shrub, { name: 'shrubs' }); if (m) g.add(m);
  return g;
}

// ---------- one floor of the full model ----------
// returns { group, roof, fadeMats } ; group holds everything that fades with the floor
export function buildFullFloor(data, f, M, { nextFloor, plants = [] } = {}) {
  const F = data.floors[f], L = data.levels[f];
  const g = new THREE.Group(); g.name = 'floor-' + f;
  const y0 = L.floor, yc = L.ceil;
  const add = (o) => { if (o) g.add(o); return o; };
  add(mesh(extrude(F.slab, L.slab0, y0), M.white, { name: 'slab' }));
  add(mesh(flat(F.inner, y0 + 0.006), M.floor, { cast: false, name: 'floor' }));
  add(mesh(extrude(F.walls, y0, yc), M.white, { name: 'walls' }));
  const cap = add(mesh(flat(F.walls, yc + 0.004), M.cut, { cast: false, name: 'cut' }));
  if (F.low && F.low.length) add(mesh(extrude(F.low, y0, y0 + 1.1), M.white, { name: 'low' }));
  const gz = glazing(F.glass, y0, yc);
  add(mesh(gz.panes, M.glass, { cast: false, name: 'glass' }));
  add(mesh(gz.frames, M.frame, { name: 'frames' }));
  if (F.rail && F.rail.length) { const b = balustrade(F.rail, y0); add(mesh(b.glass, M.glass, { cast: false, name: 'glass' })); add(mesh(b.cap, M.frame, { name: 'rail' })); }
  if (F.planters && F.planters.length) add(mesh(merge(F.planters.map(([x0, z0, x1, z1]) => box(x0, y0, z0, x1, y0 + 0.55, z1))), M.white, { name: 'planters' }));
  for (const [x0, z0, x1, z1] of F.pools || []) add(mesh(box(x0, y0 + 0.01, z0, x1, y0 + 0.05, z1), M.water, { cast: false, name: 'water' }));
  add(mesh(furnitureGeometry(F.furniture, y0 + 0.006), M.furn, { name: 'furniture' }));
  if (F.stairs && F.stairs.length && nextFloor !== undefined) {
    add(buildStairs(F.stairs, y0, nextFloor - y0, { plaster: M.stair, tread: M.tread || M.stair }));   // shadow flags are set per mesh in stairs.js
  }
  if (plants.length) add(buildPlanting(plants, M));
  // diagram layer (Klein blue): circulation + scale figures
  if (F.flows && F.flows.length) add(flowLines(F.flows, y0 + 0.022, M.flow, { width: 0.075, dash: 0.34, gap: 0.26, head: 0.5 }));
  if (F.figures && F.figures.length) add(figures(F.figures.map(([x, z, h]) => [x, z, h]), y0 + 0.006, M.fig));
  // roof: its own group so it can be lifted away in cut views
  const roof = new THREE.Group(); roof.name = 'roof-' + f;
  if (F.roof && F.roof.length) { const top = f === '3F' ? yc + 0.55 : yc + 0.5; const m = mesh(extrude(F.roof, yc, top), M.roof, { name: 'roof' }); if (m) roof.add(m); }
  return { group: g, roof, cap };
}

// ---------- site: endless ground (closed / excavated), paving, water, sunken lounge, planting ----------
export const GROUND = -0.15;
export const PIT = [-47, -17, 84, 32];
const PIT_FLOOR = -10.62, SKIN0 = -0.45, EXT = 1600;
export function siteMaterials(base) {
  const M = cloneMats({ ground: base.ground, groundPit: base.ground, earth: base.earth, pave: base.pave, water: base.water, basin: base.white, tree: base.tree, shrub: base.shrub });
  return M;
}
const planarUV = (g, k) => { const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / k, p.getZ(i) / k); return g; };
export function buildSite(data, M) {
  const S = data.site;
  const closed = new THREE.Group(), pit = new THREE.Group(), common = new THREE.Group(), veg = new THREE.Group();
  closed.name = 'ground-closed'; pit.name = 'ground-pit'; common.name = 'site-common'; veg.name = 'site-veg';
  const big = [[-EXT, -EXT], [EXT, -EXT], [EXT, EXT], [-EXT, EXT]];
  const lawn = planarUV(extrude([shapeWithHoles(big, [S.court, S.pool, S.booth, S.pond])], SKIN0, GROUND), 1);
  closed.add(mesh(lawn, M.ground, { cast: false, name: 'ground' }));
  {
    const [a, b, c, d] = PIT, hole = [[a, b], [c, b], [c, d], [a, d]], t = 0.3;
    pit.add(mesh(planarUV(extrude([shapeWithHoles(big, [hole])], SKIN0, GROUND - 0.004), 1), M.groundPit, { cast: false, name: 'ground' }));
    pit.add(mesh(merge([box(a - t, PIT_FLOOR, b - t, c + t, GROUND - 0.004, b), box(a - t, PIT_FLOOR, d, c + t, GROUND - 0.004, d + t), box(a - t, PIT_FLOOR, b, a, GROUND - 0.004, d), box(c, PIT_FLOOR, b, c + t, GROUND - 0.004, d)]), M.earth, { name: 'earth' }));
    pit.add(mesh(box(a, PIT_FLOOR - 0.1, b, c, PIT_FLOOR, d), M.earth, { cast: false, name: 'pit-floor' }));
  }
  common.add(mesh(extrude(S.paving, GROUND, GROUND + 0.05), M.pave, { name: 'paving' }));
  common.add(mesh(merge([flat([S.pool], GROUND - 0.2), flat([S.pond], GROUND - 0.22)]), M.water, { cast: false, name: 'water' }));
  const rim = (loop, y) => merge(loop.map((p, i) => bar(p, loop[(i + 1) % loop.length], y, GROUND, 0.04)));
  common.add(mesh(merge([rim(S.pool, GROUND - 0.32), rim(S.pond, GROUND - 0.32)]), M.basin, { cast: false, name: 'rims' }));
  {
    const [[a, b], , [c, d]] = S.booth, y = GROUND - 0.9;
    common.add(mesh(merge([box(a, y, b, c, y + 0.05, d), rim(S.booth, y),
      box(a + 0.3, y, b + 0.3, a + 0.95, y + 0.45, d - 0.3), box(c - 0.95, y, b + 0.3, c - 0.3, y + 0.45, d - 0.3), box(a + 0.95, y, b + 0.3, c - 0.95, y + 0.45, b + 0.95),
      new THREE.CylinderGeometry(0.55, 0.55, 0.36, 40).translate((a + c) / 2, y + 0.18, (b + d) / 2 + 0.4)]), M.basin, { name: 'lounge' }));
  }
  const onGround = S.plants.filter(p => Math.abs(p[2]) < 0.01 && !['grass', 'bamboo'].includes(p[3])).map(p => [p[0], p[1], GROUND, p[3], p[4]]);
  veg.add(buildPlanting(onGround, M, { hedges: S.hedges, hedgeY: GROUND }));
  // planting rooted on floors (sunken garden, terraces) → handed back per floor
  const byFloor = {};
  for (const p of S.plants) if (Math.abs(p[2]) >= 0.01 && !['grass', 'bamboo'].includes(p[3])) {
    const f = Object.keys(data.levels).reduce((best, k) => Math.abs(data.levels[k].floor - p[2]) < Math.abs(data.levels[best].floor - p[2]) ? k : best, '1F');
    (byFloor[f] = byFloor[f] || []).push(p);
  }
  return { closed, pit, common, veg, byFloor };
}
