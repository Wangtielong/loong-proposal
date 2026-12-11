// =====================================================================================================
// proposal-app.js — Loong Proposal Universal Data-Driven 3D Spatial Proposal Engine
// Frozen rendering shell: reads `data/white.json` + `data/proposal.json` (zero project hardcoding).
// Supports arbitrary floor plans, orientation, latitude, zoning axes, storage groups, and N spaces.
// =====================================================================================================
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { materials, cloneMats } from './build.js';
import { skyTexture, paintSky, lawnTexture, gravelTexture, poolFloorTexture } from './env.js';
import { bakeFloor, floorUniforms, injectNight, applyScene, SCENES, setRoomKelvin, setRoomChannels } from './nightlight.js';
import { buildGenericFloor, buildGenericSite } from './scene-builder.js';
import { buildComponents } from './components.js';
import { leafMaterial, mossMaterial } from './foliage.js';
import { createAvatarController, smoothPoly } from './avatars.js';
import { createLightWellGlass } from './lightwell_glass.js';

const Q = new URLSearchParams(location.search);
const $ = s => document.querySelector(s);
const C = h => new THREE.Color(h);
const D2R = THREE.MathUtils.degToRad;
const R2D = THREE.MathUtils.radToDeg;
const clamp01 = v => Math.max(0, Math.min(1, v));
const mix = (a, b, k) => a + (b - a) * k;
const sm = k => k * k * (3 - 2 * k);
const s5 = k => k * k * k * (k * (k * 6 - 15) + 10);
const damp = (a, b, tau, dt) => a + (b - a) * (1 - Math.exp(-dt / Math.max(1e-4, tau)));
const tanH = deg => Math.tan(D2R(deg) / 2);
const lerpAz = (a, b, k) => { let d = b - a; d = ((d + 540) % 360) - 180; return a + d * k; };

const RECORD = Q.get('record') === '1';
const SHOT = Q.has('shot');
const EXPORT_BASE = Q.get('exportBase') || '';

const ROOM_EN_DICT = [
  ['主卧', 'MASTER SUITE'], ['衣帽', 'CLOAKROOM'], ['主卫', 'MASTER BATH'],
  ['客厅', 'LIVING ROOM'], ['起居', 'LIVING ROOM'], ['餐厅', 'DINING'],
  ['厨房', 'KITCHEN'], ['中西厨', 'KITCHEN'], ['西厨', 'PANTRY'], ['中厨', 'WOK KITCHEN'],
  ['门厅', 'FOYER'], ['玄关', 'FOYER'], ['入户', 'ENTRY'],
  ['走廊', 'CORRIDOR'], ['过道', 'CORRIDOR'], ['书房', 'STUDY'], ['茶室', 'TEA ROOM'],
  ['次卧', 'BEDROOM'], ['客卧', 'GUEST BEDROOM'], ['长辈', 'ELDER SUITE'], ['儿童', 'KIDS ROOM'], ['女儿', 'BEDROOM'], ['男孩', 'BEDROOM'],
  ['公卫', 'BATHROOM'], ['客卫', 'POWDER ROOM'], ['卫生间', 'BATHROOM'], ['卫浴', 'BATHROOM'],
  ['洗衣', 'LAUNDRY'], ['家政', 'UTILITY'], ['储物', 'STORAGE'], ['设备', 'MEP'],
  ['阳台', 'BALCONY'], ['露台', 'TERRACE'], ['庭院', 'COURTYARD'],
];
function inferRoomEn(zh) {
  if (!zh) return '';
  for (const [k, en] of ROOM_EN_DICT) if (zh.includes(k)) return en;
  return '';
}

// =====================================================================================================
// 1. Load White Model + Proposal JSON
// =====================================================================================================
const proposalPath = Q.get('proposal') || 'data/proposal.json';
const [data, PROPOSAL] = await Promise.all([
  fetch('data/white.json?v=' + Date.now(), { cache: 'no-store' }).then(r => r.json()),
  fetch(proposalPath + '?v=' + Date.now(), { cache: 'no-store' }).then(r => r.json()),
]);
const DETAIL = PROPOSAL.detail || { ceiling: { drop: 0.12 } };

const ORDER = Object.keys(data.floors).sort((a, b) => data.levels[a].floor - data.levels[b].floor);
const f0Key = (PROPOSAL.meta?.floor && data.floors[PROPOSAL.meta.floor]) ? PROPOSAL.meta.floor : ORDER[0];
const FL0 = data.floors[f0Key];
const LV0 = data.levels[f0Key];

const CADRAW = await fetch(`debug/cad_${f0Key}.json`, { cache: 'force-cache' })
  .then(r => r.ok ? r.json() : null).catch(() => null);

let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
for (const L of [...(FL0.slab || []), ...(FL0.walls || [])]) {
  for (const [x, z] of L) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z); }
}
const CX = (bx0 + bx1) / 2, CZ = (bz0 + bz1) / 2, CY = (LV0.floor + LV0.ceil) / 2;
const SPAN = Math.max(bx1 - bx0, bz1 - bz0, 8);

const SITE_GEO = {
  city: PROPOSAL.geo?.city || '中国',
  cityEn: (PROPOSAL.geo?.cityEn || PROPOSAL.geo?.city || 'SOLAR').toUpperCase(),
  lat: Number.isFinite(PROPOSAL.geo?.lat) ? PROPOSAL.geo.lat : 31.23,
  lon: Number.isFinite(PROPOSAL.geo?.lon) ? PROPOSAL.geo.lon : 121.47,
  southDir: (PROPOSAL.geo?.southDir || '-Z').toUpperCase(), // '-Z' (top), '+Z' (bottom), '+X' (right), '-X' (left)
};

// Rotation offset from standard (-Z = South, +Z = North) to project's true South direction
const SOUTH_ROT_RAD = SITE_GEO.southDir === '+Z' ? Math.PI
  : SITE_GEO.southDir === '+X' ? -Math.PI / 2
  : SITE_GEO.southDir === '-X' ? Math.PI / 2
  : 0;

const SEASONS = {
  winter:  { name: '冬至 12.21', decl: -23.44 },
  equinox: { name: '春秋分 03.21', decl: 0.0 },
  summer:  { name: '夏至 06.21', decl: 23.44 },
};

// =====================================================================================================
// 2. Normalize Spaces, Dynamic Beat Table & DOM Plates / Dots
// =====================================================================================================
const DEFAULT_SWATCHES = [
  { key: 'plaster', weight: 50, color: '#d4cabb', caption: '50% 墙顶主基调 — 温润哑光肌理，统一空间静谧底色' },
  { key: 'oak',     weight: 22, color: '#a67c52', caption: '22% 自然木作 — 地板与柜体骨架，建立温暖尺度' },
  { key: 'linen',   weight: 15, color: '#c4b9a9', caption: '15% 织物软装 — 沙发、床品与手工地毯的松弛触感' },
  { key: 'stone',   weight: 9,  color: '#cbbda6', caption: '9% 天然石材 — 茶几与台面的体块锚点' },
  { key: 'art',     weight: 4,  color: '#5b7f44', caption: '4% 艺术点睛 — 挂画与器物色彩提亮视觉重心' },
];

const ENTRY_CFG = (() => {
  const e = PROPOSAL.entry || {};
  let door = (FL0.doors || []).find(d => d.id === e.doorId) || (FL0.doors || [])[0] || null;
  const hx = door ? (door.other ? (door.hinge[0] + door.other[0]) / 2 : (door.hinge?.[0] ?? CX)) : CX;
  const hz = door ? (door.other ? (door.hinge[1] + door.other[1]) / 2 : (door.hinge?.[1] ?? bz1)) : bz1;
  const outDirX = Math.abs(hx - CX) > Math.abs(hz - CZ) * 1.4 ? Math.sign(hx - CX) : 0;
  const outDirZ = outDirX === 0 ? (hz >= CZ ? 1 : -1) : 0;
  return {
    doorId: e.doorId || door?.id || '',
    outside: e.outside || [hx + outDirX * 1.4, hz + outDirZ * 1.4],
    threshold: e.threshold || [hx, hz],
    foyer: e.foyer || [hx - outDirX * 1.8, hz - outDirZ * 1.8],
  };
})();

const SPACES = (PROPOSAL.spaces || []).map((sp, idx) => {
  const eye = sp.camera?.eye || [CX, LV0.floor + 1.48, CZ + 2];
  const lookAt = sp.camera?.lookAt || [CX, LV0.floor + 1.45, CZ - 2];
  const baseFov = sp.camera?.fov || 45;
  const dx = lookAt[0] - eye[0], dy = lookAt[1] - eye[1], dz = lookAt[2] - eye[2];
  const dist3 = Math.hypot(dx, dy, dz) || 1;
  const dist2 = Math.hypot(dx, dz) || 1;
  const camAz = R2D(Math.atan2(-dx, -dz));
  const camEl = R2D(Math.asin(Math.max(-1, Math.min(1, -dy / dist3))));
  const uGaze = [dx / dist2, dz / dist2];
  const standOff = sp.standOffset ?? 0.25;
  const standPt = sp.standPt || [eye[0] - uGaze[0] * standOff, eye[2] - uGaze[1] * standOff];
  const heading = Math.atan2(dx, dz);
  const badgeDist = Math.min(3.6, dist2 * 0.55);
  const badgeAnchor = sp.visionFan?.badgeAnchor || [standPt[0] + uGaze[0] * badgeDist, standPt[1] + uGaze[1] * badgeDist];
  const swatches = (sp.swatches && sp.swatches.length) ? sp.swatches : DEFAULT_SWATCHES;
  const swatchSummary = sp.swatchSummary || swatches.map(s => `${s.weight}% ${s.label || s.key}`).join(' · ');

  const refs = (sp.refs || []).map((r, ri) => ({
    id: `${sp.id || idx}_${r.id ?? ri}`,
    src: r.src,
    asp: r.aspect || r.asp || 1.25,
    kw: r.kw || r.title || '',
    sw: r.sw || swatches[0]?.key || 'plaster',
    pt: r.pt || null,
    tag: r.tag || r.kw || '',
    mood: r.mood || { w: 0.30, dim: 0.03 },
  }));

  return {
    idx,
    id: sp.id || `space_${idx}`,
    name: sp.name || `空间 ${idx + 1}`,
    en: (sp.en || inferRoomEn(sp.name) || `SPACE ${idx + 1}`).toUpperCase(),
    openDoors: sp.openDoors || [],
    walkWaypoints: sp.walkWaypoints || [],
    eye, lookAt, baseFov, dist3, camAz, camEl, uGaze, standPt, heading,
    visionFan: {
      halfAngleDeg: sp.visionFan?.halfAngleDeg ?? 32,
      radius: sp.visionFan?.radius ?? 8.0,
      maxLateral: sp.visionFan?.maxLateral ?? 99.0,
      badgeAnchor,
    },
    heroPose: sp.heroPose || null,
    swatches,
    swatchSummary,
    refs,
    renders: sp.renders || {},
  };
});

// Precompute smooth walking paths for Homecoming + every Space transition
SPACES.forEach((sp, idx) => {
  const rawPts = idx === 0
    ? [ENTRY_CFG.outside, ENTRY_CFG.threshold, ENTRY_CFG.foyer, ...sp.walkWaypoints, sp.standPt]
    : [SPACES[idx - 1].standPt, ...sp.walkWaypoints, sp.standPt];
  const dedup = rawPts.filter((p, i) => i === 0 || Math.hypot(p[0] - rawPts[i - 1][0], p[1] - rawPts[i - 1][1]) > 0.05);
  const pts = smoothPoly(dedup, idx === 0 ? 0.28 : 0.42, 9);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = cum[cum.length - 1] || 1;
  sp.walkPts = pts;
  sp.walkCum = cum;
  sp.walkTotal = total;
  if (idx === 0) {
    // Find parameter u along walkPts closest to ENTRY_CFG.foyer
    let bestU = 0.45, bestD = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const d = Math.hypot(pts[i][0] - ENTRY_CFG.foyer[0], pts[i][1] - ENTRY_CFG.foyer[1]);
      if (d < bestD) { bestD = d; bestU = cum[i] / total; }
    }
    sp.foyerU = Math.max(0.18, Math.min(0.75, bestU));
  } else {
    sp.foyerU = 0;
  }
  sp.sampleWalk = u => {
    const s = clamp01(u) * total;
    let i = 0; while (i < cum.length - 2 && cum[i + 1] < s) i++;
    const f = (s - cum[i]) / Math.max(1e-5, cum[i + 1] - cum[i]);
    const x = mix(pts[i][0], pts[i + 1][0], f);
    const z = mix(pts[i][1], pts[i + 1][1], f);
    const moveH = Math.atan2(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    const turnK = s5(clamp01((u - 0.80) / 0.20));
    let dh = sp.heading - moveH; dh = ((dh + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    const trail = pts.slice(0, i + 1); trail.push([x, z]);
    return { x, z, h: moveH + dh * turnK, trail };
  };
});

// Build dynamic Beat list
const BEATS = [
  { b: 0, kind: 'cover',   title: PROPOSAL.meta?.name || '空间提案', sub: '' },
  { b: 1, kind: 'cad',     cadMode: 1, no: '01', title: '建筑框架', sub: 'STRUCTURE' },
  { b: 2, kind: 'cad',     cadMode: 2, no: '02', title: '墙体砌筑 · 动静分区', sub: 'PARTITION & ZONING' },
  { b: 3, kind: 'cad',     cadMode: 3, no: '03', title: '平面布置', sub: 'LAYOUT' },
  { b: 4, kind: 'cad',     cadMode: 4, no: '04', title: '空间动线', sub: 'CIRCULATION' },
  { b: 5, kind: 'solar',   no: '05', title: '日照分析', sub: `${Math.abs(SITE_GEO.lat).toFixed(2)}° ${SITE_GEO.lat >= 0 ? 'N' : 'S'} · ${SITE_GEO.cityEn}` },
  { b: 6, kind: 'storage', no: '06', title: '收纳系统', sub: 'STORAGE' },
  { b: 7, kind: 'home',    no: '07', title: '归家', sub: 'HOMECOMING' },
];

const plateWrap = $('#plateWrap');
const PLATES = {};

for (const sp of SPACES) {
  const splitB = BEATS.length;
  sp.splitBeat = splitB;
  BEATS.push({
    b: splitB, kind: 'space_split', spaceIndex: sp.idx,
    no: String(splitB).padStart(2, '0'), title: sp.name, sub: sp.en,
  });

  if (sp.renders?.day) {
    const dayKey = `${sp.id}_day`;
    const im = document.createElement('img');
    im.id = `plate_${dayKey}`; im.src = sp.renders.day; im.alt = '';
    plateWrap.appendChild(im);
    PLATES[dayKey] = im;
    im.decode?.().catch(() => {});

    const dayB = BEATS.length;
    sp.dayBeat = dayB;
    sp.dayPlateKey = dayKey;
    BEATS.push({
      b: dayB, kind: 'space_day', spaceIndex: sp.idx, plateKey: dayKey, dayPlateKey: dayKey,
      no: String(dayB).padStart(2, '0'),
      title: sp.renders.dayTitle || `${sp.name} · 日间`,
      sub: sp.renders.daySub || 'DAYLIGHT',
    });
  }

  if (sp.renders?.night) {
    const nightKey = `${sp.id}_night`;
    const im = document.createElement('img');
    im.id = `plate_${nightKey}`; im.src = sp.renders.night; im.alt = '';
    plateWrap.appendChild(im);
    PLATES[nightKey] = im;
    im.decode?.().catch(() => {});

    const nightB = BEATS.length;
    sp.nightBeat = nightB;
    sp.nightPlateKey = nightKey;
    BEATS.push({
      b: nightB, kind: 'space_night', spaceIndex: sp.idx, plateKey: nightKey, dayPlateKey: sp.dayPlateKey || null,
      no: String(nightB).padStart(2, '0'),
      title: sp.renders.nightTitle || `${sp.name} · 夜景`,
      sub: sp.renders.nightSub || 'NIGHT MOOD',
    });
  }
}

const END_BEAT = BEATS.length;
BEATS.push({ b: END_BEAT, kind: 'end', title: 'THE END', sub: '' });
const LAST = END_BEAT;

const BT = { COVER: 0, STRUCT: 1, ZONE: 2, LAYOUT: 3, CIRC: 4, SOLAR: 5, STOR: 6, HOME: 7, END: END_BEAT };
const isPlateBeat = b => BEATS[b]?.kind === 'space_day' || BEATS[b]?.kind === 'space_night';
const isSplitBeat = b => BEATS[b]?.kind === 'space_split';

// Populate navigation dots
const dotsNav = $('#dots');
BEATS.forEach(item => {
  const btn = document.createElement('button');
  btn.dataset.b = String(item.b);
  btn.title = item.title;
  if (item.b === 0) btn.className = 'on';
  dotsNav.appendChild(btn);
});
const dotBtns = [...dotsNav.querySelectorAll('button')];

// =====================================================================================================
// 3. Real CAD Metrics, Dynamic Zoning & Automatic Storage Grouping
// =====================================================================================================
const cadSvg = $('#cadSvg');
const f1 = n => (Math.round(n * 10) / 10).toString();
const mm = m => Math.round(m * 100) * 10;
const fmtMM = m => mm(m).toLocaleString('en-US');
const fmtL = v => Math.round(v / 10) * 10 === 0 ? '0' : (Math.round(v / 10) * 10).toLocaleString('en-US');

const WALL_SEGS = [];
for (const P of FL0.walls || []) for (let i = 0; i < P.length; i++) {
  const a = P[i], b = P[(i + 1) % P.length];
  WALL_SEGS.push([a[0], a[1], b[0], b[1]]);
}
function rayWall(x, z, dx, dz, max = 9) {
  let best = max;
  for (const [ax, az, bx, bz] of WALL_SEGS) {
    const ex = bx - ax, ez = bz - az, det = -dx * ez + ex * dz;
    if (Math.abs(det) < 1e-9) continue;
    const t = (-(ax - x) * ez + ex * (az - z)) / det, u = (dx * (az - z) - dz * (ax - x)) / det;
    if (t > 1e-4 && u >= 0 && u <= 1 && t < best) best = t;
  }
  return best;
}
const wallSide = (x, z, a) => (rayWall(x, z, -Math.sin(a), Math.cos(a)) <= rayWall(x, z, Math.sin(a), -Math.cos(a)) ? 1 : -1);
const polyArea = p => {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return Math.abs(s / 2);
};

// Half-plane clipper along X or Z axis
function clipHalfAxis(poly, axis, val, side) {
  const idx = axis === 'z' ? 1 : 0;
  const out = [], inside = p => (p[idx] - val) * side >= 0;
  for (let i = 0; i < poly.length; i++) {
    const A = poly[i], B = poly[(i + 1) % poly.length], ia = inside(A), ib = inside(B);
    if (ia) out.push(A);
    if (ia !== ib) {
      const t = (val - A[idx]) / (B[idx] - A[idx]);
      out.push(axis === 'z' ? [A[0] + (B[0] - A[0]) * t, val] : [val, A[1] + (B[1] - A[1]) * t]);
    }
  }
  return out;
}

const ZONE_CFG = (() => {
  const zc = PROPOSAL.plan?.zoneSplit || {};
  const defaultAxis = (bx1 - bx0) >= (bz1 - bz0) ? 'x' : 'z';
  const axis = (zc.axis || defaultAxis).toLowerCase() === 'z' ? 'z' : 'x';
  const at = Number.isFinite(zc.at) ? zc.at : (axis === 'z' ? CZ : CX);
  const publicSide = zc.publicSide === -1 ? -1 : 1;
  return {
    axis, at, publicSide,
    publicLabel: zc.publicLabel || '动区',
    privateLabel: zc.privateLabel || '静区',
  };
})();

const SLAB_AREA = (FL0.slab || []).reduce((s, p) => s + polyArea(p), 0) || 1;
const PUB_POLYS = (FL0.slab || []).map(p => clipHalfAxis(p, ZONE_CFG.axis, ZONE_CFG.at, ZONE_CFG.publicSide)).filter(p => p.length > 2);
const PRI_POLYS = (FL0.slab || []).map(p => clipHalfAxis(p, ZONE_CFG.axis, ZONE_CFG.at, -ZONE_CFG.publicSide)).filter(p => p.length > 2);
const PUB_AREA = PUB_POLYS.reduce((s, p) => s + polyArea(p), 0);

// Storage extraction & smart room-label classification
const STOR_TYPES = new Set(['tall', 'low', 'media', 'console', 'island', 'displayCabinet', 'vanity', 'kitchenCooktop', 'kitchenSink']);
const FLOOR_LABELS = (data.labels || []).filter(l => (l.f || f0Key) === f0Key);
function nearestRoomName(x, z) {
  let best = '', bd = Infinity;
  for (const l of FLOOR_LABELS) {
    if (!l.p) continue;
    const d = Math.hypot(x - l.p[0], z - l.p[1]);
    if (d < bd) { bd = d; best = l.n || ''; }
  }
  return best;
}

const STOR_GROUPS_CFG = (PROPOSAL.storage?.groups && PROPOSAL.storage.groups.length)
  ? PROPOSAL.storage.groups
  : [
      { id: 'masterSuite',  name: '主卧与衣帽', en: 'MASTER SUITE',    matchRooms: ['主卧', '衣帽', '主卫'] },
      { id: 'entryKitchen', name: '玄关与餐厨', en: 'FOYER · KITCHEN', matchRooms: ['玄关', '门厅', '入户', '餐', '厨', '家政', '储物', '洗衣'] },
      { id: 'livingStudy',  name: '客厅与起居', en: 'LIVING · STUDY',  matchRooms: ['客厅', '起居', '书房', '茶室', '阳台'] },
      { id: 'bedBathOther', name: '卧室与卫浴', en: 'BED · BATH',      fallback: true },
    ];

function classifyStorageUnit(f) {
  const [t, x, z] = f;
  if (!STOR_TYPES.has(t)) return null;
  const nearRoom = nearestRoomName(x, z);
  for (const g of STOR_GROUPS_CFG) {
    if (g.types && g.types.includes(t)) return g.id;
    if (g.box && x >= g.box[0] && z >= g.box[1] && x <= g.box[2] && z <= g.box[3]) return g.id;
    if (g.matchRooms && g.matchRooms.some(kw => nearRoom.includes(kw))) return g.id;
  }
  const fb = STOR_GROUPS_CFG.find(g => g.fallback) || STOR_GROUPS_CFG[STOR_GROUPS_CFG.length - 1];
  return fb ? fb.id : 'other';
}

const TALL_H = (LV0.ceil - LV0.floor) - 0.02;
const STOR_H = { tall: TALL_H, displayCabinet: TALL_H, island: 0.92, kitchenSink: 0.86, kitchenCooktop: 0.86, vanity: 0.82, console: 0.78, low: 0.84, media: 0.44 };
const STOR = { n: 0, len: 0, area: 0, vol: 0, zones: {}, units: [] };
for (const f of FL0.furniture || []) {
  const zk = classifyStorageUnit(f); if (!zk) continue;
  const [t, x, z, L, Wd, a = 0] = f, H = STOR_H[t] || 0.8, vol = L * Wd * H * 1000;
  STOR.n++; STOR.len += L; STOR.area += L * Wd; STOR.vol += vol;
  const Z = STOR.zones[zk] || (STOR.zones[zk] = { n: 0, len: 0, vol: 0 }); Z.n++; Z.len += L; Z.vol += vol;
  STOR.units.push({ t, x, z, L, W: Wd, a, H, zk, vol });
}

// Original structural walls (from raw CAD layer or exterior slab shell fallback)
const STRUCT_SEGS = (() => {
  const inBox = (x, z) => x >= bx0 - 0.08 && x <= bx1 + 0.08 && z >= bz0 - 0.08 && z <= bz1 + 0.08;
  const layers = CADRAW?.layers || {};
  const layerNames = PROPOSAL.plan?.structureLayers || Object.keys(layers).filter(k => /外墙|结构|承重|struct|orig/i.test(k));
  const segs = [];
  for (const ln of layerNames) {
    for (const g of layers[ln]?.s || []) if (inBox(g[0], g[1]) && inBox(g[2], g[3])) segs.push(g);
  }
  if (segs.length) return segs;
  const out = [];
  for (const P of FL0.slab || []) for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length];
    out.push([a[0], a[1], b[0], b[1]]);
  }
  return out;
})();

// Primary glazing run (longest exterior glass or window segment)
const PRIMARY_GLASS = (() => {
  let best = null;
  const cands = [
    ...(FL0.glass || []).map(g => [g[0], g[1], g[2], g[3]]),
    ...(FL0.windows || []).map(w => [w.a[0], w.a[1], w.b[0], w.b[1]]),
  ];
  for (const [ax, az, bx, bz] of cands) {
    const L = Math.hypot(bx - ax, bz - az);
    if (!best || L > best.L) {
      const horiz = Math.abs(az - bz) <= Math.abs(ax - bx);
      best = { ax, az, bx, bz, L, horiz, x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz) };
    }
  }
  return best;
})();

const CIRC = {
  public: PROPOSAL.circulation?.public || [],
  private: PROPOSAL.circulation?.private || [],
  service: PROPOSAL.circulation?.service || [],
  nodes: PROPOSAL.circulation?.nodes || [],
};

// =====================================================================================================
// 4. 2D Architectural CAD Drawing (4-Step Onion Peeling)
// =====================================================================================================
function slabExtentAlong(axis, v, pick) {
  let best = null;
  for (const P of FL0.slab || []) for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length];
    const [ua, ub, wa, wb] = axis === 'x' ? [a[0], b[0], a[1], b[1]] : [a[1], b[1], a[0], b[0]];
    if ((ua - v) * (ub - v) > 0 || ua === ub) continue;
    const w = wa + (wb - wa) * (v - ua) / (ub - ua);
    best = best === null ? w : pick(best, w);
  }
  return best;
}

function cadMetrics() {
  const W = innerWidth, H = innerHeight;
  const wide = W / Math.max(1, H) >= 1.15;
  const boxX0 = wide ? W * 0.175 : W * 0.09, boxX1 = W * (wide ? 0.845 : 0.91);
  const boxY0 = H * 0.225, boxY1 = H * 0.785;
  const planW = Math.max(1, bx1 - bx0), planD = Math.max(1, bz1 - bz0);
  const scale = Math.min((boxX1 - boxX0) / planW, (boxY1 - boxY0) / planD);
  const cxPx = (boxX0 + boxX1) * 0.5, cyPx = (boxY0 + boxY1) * 0.5;
  return { W, H, scale, cxPx, cyPx, toX: x => cxPx + (x - CX) * scale, toY: z => cyPx + (z - CZ) * scale };
}

const n1 = v => v.toFixed(1);
const R = (x0, y0, x1, y1, c = 'f', rx = 0) => `<rect class="${c}" x="${n1(Math.min(x0, x1))}" y="${n1(Math.min(y0, y1))}" width="${n1(Math.abs(x1 - x0))}" height="${n1(Math.abs(y1 - y0))}"${rx ? ` rx="${n1(rx)}"` : ''}/>`;
const E = (cx, cy, rx, ry, c = 'f') => `<ellipse class="${c}" cx="${n1(cx)}" cy="${n1(cy)}" rx="${n1(Math.max(0.2, rx))}" ry="${n1(Math.max(0.2, ry))}"/>`;
const Ln = (x1, y1, x2, y2, c = 'f3') => `<line class="${c}" x1="${n1(x1)}" y1="${n1(y1)}" x2="${n1(x2)}" y2="${n1(y2)}"/>`;

const CAD_TABLES = (FL0.furniture || []).filter(f => ['table', 'roundTable', 'roundDining', 'roundCoffee', 'coffee'].includes(f[0]));
function orientChair(f) {
  if (f[0] !== 'chair' || Math.max(f[3], f[4]) > 0.95 || f[7]) return f;
  let best = null, bd = 1.45;
  for (const tb of CAD_TABLES) {
    const reach = Math.max(tb[3], tb[4]) / 2 + 0.55, d = Math.hypot(f[1] - tb[1], f[2] - tb[2]);
    if (d < reach && d < bd + Math.max(tb[3], tb[4]) / 2) { bd = d - Math.max(tb[3], tb[4]) / 2; best = tb; }
  }
  if (!best) return f;
  let dx = f[1] - best[1], dz = f[2] - best[2];
  if (best[0] === 'table') {
    const ca = Math.cos(best[5] || 0), sa = Math.sin(best[5] || 0);
    const lu = dx * ca + dz * sa, lv = -dx * sa + dz * ca;
    if (Math.abs(lu) / best[3] > Math.abs(lv) / best[4]) { dx = ca * Math.sign(lu); dz = sa * Math.sign(lu); }
    else { dx = -sa * Math.sign(lv); dz = ca * Math.sign(lv); }
  }
  return [f[0], f[1], f[2], f[3], f[4], Math.atan2(-dx, dz), 1];
}

function furnBlock(f0, k) {
  const f = orientChair(f0);
  const [t, x, z, L, Wd, a = 0, back = 1] = f;
  const hl = L / 2 * k, hw = Wd / 2 * k, s = (back || 1) > 0 ? 1 : -1, m = v => v * k;
  let o = '';
  switch (t) {
    case 'bed': {
      const headU = s * hl, hb = m(0.07);
      o += R(-hl, -hw, hl, hw, 'f') + R(headU, -hw, headU - s * hb, hw, 'fd');
      const npl = Wd >= 1.35 ? 2 : 1, pw = Math.min(m(0.64), (2 * hw - m(0.22)) / npl - m(0.06)), pu = headU - s * (hb + m(0.25));
      for (let i = 0; i < npl; i++) {
        const pv = npl === 1 ? 0 : (-hw + m(0.11) + (2 * hw - m(0.22)) * (i + 0.5) / npl);
        o += R(pu - m(0.17), pv - pw / 2, pu + m(0.17), pv + pw / 2, 'f2', m(0.06));
      }
      const du = headU - s * (hb + m(0.56)), fu = headU - s * (hb + m(0.74));
      o += Ln(du, -hw, du, hw, 'f2') + Ln(fu, -hw, fu, hw, 'f3');
      const c = m(0.46); o += `<path class="f2" d="M${n1(fu)},${n1(hw - c)} L${n1(fu - s * c)},${n1(hw)}"/>`;
      break;
    }
    case 'night': {
      o += R(-hl, -hw, hl, hw, 'f');
      const r = Math.min(hl, hw) * 0.5;
      o += `<circle class="f3" cx="0" cy="0" r="${n1(r)}"/>` + Ln(-r * 1.35, 0, r * 1.35, 0) + Ln(0, -r * 1.35, 0, r * 1.35);
      break;
    }
    case 'sofa': case 'sectional': {
      const bk = m(0.2), aw = m(0.16), bv = s * hw;
      o += R(-hl, -hw, hl, hw, 'f', m(0.05)) + R(-hl + aw, bv, hl - aw, bv - s * bk, 'f2');
      o += R(-hl, -hw, -hl + aw, hw, 'f2', m(0.04)) + R(hl - aw, -hw, hl, hw, 'f2', m(0.04));
      const n = Math.max(1, Math.round((L - 0.32) / 0.84));
      for (let i = 1; i < n; i++) { const u = -hl + aw + (2 * hl - 2 * aw) * i / n; o += Ln(u, -s * hw, u, bv - s * bk, 'f2'); }
      break;
    }
    case 'armchair': o += E(0, 0, hl, hw, 'f') + E(0, -s * hw * 0.16, hl * 0.68, hw * 0.6, 'f2'); break;
    case 'chair': case 'seat': {
      if (Math.max(L, Wd) > 0.95) o += R(-hl, -hw, hl, hw, 'f', m(0.03)) + R(-hl + m(0.05), -hw + m(0.05), hl - m(0.05), hw - m(0.05), 'f3', m(0.02));
      else if (Math.max(L, Wd) < 0.45) { const r = Math.min(hl, hw); o += `<circle class="f" cx="0" cy="0" r="${n1(r)}"/><circle class="f3" cx="0" cy="0" r="${n1(r * 0.62)}"/>`; }
      else o += R(-hl + m(0.02), -hw + m(0.02), hl - m(0.02), hw - m(0.02), 'f', m(0.07)) + R(-hl + m(0.02), s * hw, hl - m(0.02), s * (hw - m(0.08)), 'f2', m(0.03));
      break;
    }
    case 'lounger': {
      o += R(-hl, -hw, hl, hw, 'f', m(0.04));
      const bu = s * (hl - m(0.56));
      o += Ln(bu, -hw, bu, hw, 'f2') + R(-hl + m(0.05), -hw + m(0.05), hl - m(0.05), hw - m(0.05), 'f3', m(0.03));
      break;
    }
    case 'coffee': case 'table': o += R(-hl, -hw, hl, hw, 'f', m(0.02)) + R(-hl + m(0.04), -hw + m(0.04), hl - m(0.04), hw - m(0.04), 'f3'); break;
    case 'roundCoffee': case 'roundTable': case 'roundDining': o += E(0, 0, hl, hw, 'f') + E(0, 0, hl - m(0.035), hw - m(0.035), 'f3'); break;
    case 'rug': o += R(-hl, -hw, hl, hw, 'f3 dash') + R(-hl + m(0.07), -hw + m(0.07), hl - m(0.07), hw - m(0.07), 'f4'); break;
    case 'roundRug': { const r = Math.min(hl, hw); o += `<circle class="f3 dash" cx="0" cy="0" r="${n1(r)}"/>`; break; }
    case 'tall': {
      o += R(-hl, -hw, hl, hw, 'f');
      if (Wd >= 0.5) {
        o += Ln(-hl + m(0.06), 0, hl - m(0.06), 0, 'f3 dash');
        const hs = hw * 0.62, step = m(0.2);
        for (let u = -hl + m(0.16); u < hl - m(0.1); u += step) o += Ln(u - m(0.05), -hs, u + m(0.05), hs, 'f4');
      } else o += Ln(-hl, -hw, hl, hw, 'f4') + Ln(-hl, hw, hl, -hw, 'f4');
      break;
    }
    case 'console': case 'low': case 'media': {
      o += R(-hl, -hw, hl, hw, 'f');
      const fr = -wallSide(x, z, a) * (hw - m(0.035));
      o += Ln(-hl + m(0.03), fr, hl - m(0.03), fr, 'f3');
      break;
    }
    case 'displayCabinet': {
      o += R(-hl, -hw, hl, hw, 'f');
      const fs = -wallSide(x, z, a), nd = Math.min(m(0.36), 2 * hw * 0.42);
      o += R(-hl + m(0.06), fs * hw, hl - m(0.06), fs * (hw - nd), 'f3 dash');
      break;
    }
    case 'island': {
      o += R(-hl, -hw, hl, hw, 'f');
      const ov = -s * (hw - Math.min(m(0.26), 2 * hw * 0.3));
      o += Ln(-hl, ov, hl, ov, 'f3');
      break;
    }
    case 'kitchenSink': case 'kitchenCooktop': case 'kitchenCounter': {
      const ws = wallSide(x, z, a);
      o += R(-hl, -hw, hl, hw, 'f') + Ln(-hl, ws * (hw - m(0.03)), hl, ws * (hw - m(0.03)), 'f4');
      if (t === 'kitchenSink') {
        const sw = Math.min(m(0.34), hl * 0.42), sd = Math.min(m(0.185), hw * 0.58), vc = -ws * m(0.02);
        o += R(-sw, vc - sd, sw, vc + sd, 'f2', m(0.05)) + `<circle class="f3" cx="0" cy="${n1(vc)}" r="${n1(m(0.025))}"/>`;
      } else if (t === 'kitchenCooktop') {
        const cw = Math.min(m(0.38), hl * 0.6), cd = Math.min(m(0.25), hw * 0.8);
        o += R(-cw, -cd, cw, cd, 'f3', m(0.02));
        for (const [cu, cv, r] of [[-0.5, -0.45, 0.095], [0.5, -0.45, 0.075], [-0.5, 0.45, 0.075], [0.5, 0.45, 0.095]])
          o += `<circle class="f2" cx="${n1(cu * cw)}" cy="${n1(cv * cd)}" r="${n1(m(r))}"/>`;
      }
      break;
    }
    case 'vanity': {
      const ws = wallSide(x, z, a);
      o += R(-hl, -hw, hl, hw, 'f');
      const basins = L >= 1.65 ? [-hl * 0.48, hl * 0.48] : [0];
      for (const bu of basins) {
        o += E(bu, 0, m(0.19), m(0.14), 'f2') + `<circle class="f3" cx="${n1(bu)}" cy="${n1(ws * (hw - m(0.1)))}" r="${n1(m(0.022))}"/>`;
      }
      break;
    }
    case 'toilet': {
      const tk = m(0.17), u0 = -hl + tk + m(0.005);
      o += R(-hl, -hw * 0.92, -hl + tk, hw * 0.92, 'f', m(0.02));
      const D = ins => { const r = Math.max(0.5, hw - ins), cu = hl - ins - r; return `M${n1(u0 + ins * 0.5)},${n1(-r)} L${n1(cu)},${n1(-r)} A${n1(r)},${n1(r)} 0 0,1 ${n1(cu)},${n1(r)} L${n1(u0 + ins * 0.5)},${n1(r)} Z`; };
      o += `<path class="f" d="${D(m(0.01))}"/><path class="f3" d="${D(m(0.07))}"/>`;
      break;
    }
    case 'shower': o += R(-hl, -hw, hl, hw, 'f') + Ln(-hl, -hw, hl, hw, 'f4') + Ln(-hl, hw, hl, -hw, 'f4') + `<circle class="f2" cx="0" cy="0" r="${n1(m(0.045))}"/>`; break;
    case 'ovalTub': o += R(-hl, -hw, hl, hw, 'f', Math.min(hl, hw) * 0.95) + E(0, 0, hl - m(0.08), hw - m(0.08), 'f2'); break;
    default: o += R(-hl, -hw, hl, hw, 'f');
  }
  return `<g transform="translate(%X%,%Y%) rotate(${n1(R2D(a))})">${o}</g>`;
}

function doorCad(d, toX, toY, k) {
  const P = (x, z) => `${n1(toX(x))},${n1(toY(z))}`;
  const leaf = (hx, hz, jx, jz, openDeg) => {
    const r = Math.hypot(jx - hx, jz - hz), a0 = Math.atan2(jz - hz, jx - hx), a1 = a0 + D2R(openDeg);
    const lx = hx + Math.cos(a1) * r, lz = hz + Math.sin(a1) * r, th = 0.04;
    const nx = -Math.sin(a1) * th * Math.sign(openDeg || 1), nz = Math.cos(a1) * th * Math.sign(openDeg || 1);
    return `<polygon class="lf" points="${P(hx, hz)} ${P(lx, lz)} ${P(lx - nx, lz - nz)} ${P(hx - nx, hz - nz)}"/>` +
      `<path class="arc" d="M${P(jx, jz)} A${n1(r * k)},${n1(r * k)} 0 0,${openDeg > 0 ? 1 : 0} ${P(lx, lz)}"/>`;
  };
  if (d.kind === 'double' && d.hinge && d.other) {
    const mx = (d.hinge[0] + d.other[0]) / 2, mz = (d.hinge[1] + d.other[1]) / 2, op = d.open ?? 90;
    return leaf(d.hinge[0], d.hinge[1], mx, mz, op) + leaf(d.other[0], d.other[1], mx, mz, -op);
  }
  if (d.kind === 'swing' && d.hinge && d.jamb) return leaf(d.hinge[0], d.hinge[1], d.jamb[0], d.jamb[1], d.open ?? 90);
  if ((d.kind === 'slide' || d.kind === 'pocket') && d.from && d.to) {
    const [ax, az] = d.from, [bx, bz] = d.to, L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz, nz = ux;
    const strip = (x0, z0, x1, z1, off, th = 0.035) => `<polygon class="lf" points="${P(x0 + nx * off, z0 + nz * off)} ${P(x1 + nx * off, z1 + nz * off)} ${P(x1 + nx * (off + th), z1 + nz * (off + th))} ${P(x0 + nx * (off + th), z0 + nz * (off + th))}"/>`;
    if (d.kind === 'slide') {
      const h = L * 0.52;
      return strip(ax, az, ax + ux * h, az + uz * h, -0.045) + strip(bx - ux * h, bz - uz * h, bx, bz, 0.01);
    }
    return strip(ax, az, bx, bz, -0.0175);
  }
  return '';
}

function windowCad(w, toX, toY) {
  const [ax, az] = w.a, [bx, bz] = w.b, L = Math.hypot(bx - ax, bz - az); if (L < 0.05) return '';
  const ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz, nz = ux, t = (w.t || 0.2) / 2;
  const P = (x, z) => `${n1(toX(x))},${n1(toY(z))}`;
  const line = (o, c) => `<line class="${c}" x1="${n1(toX(ax + nx * o))}" y1="${n1(toY(az + nz * o))}" x2="${n1(toX(bx + nx * o))}" y2="${n1(toY(bz + nz * o))}"/>`;
  return `<polygon class="win" points="${P(ax + nx * t, az + nz * t)} ${P(bx + nx * t, bz + nz * t)} ${P(bx - nx * t, bz - nz * t)} ${P(ax - nx * t, az - nz * t)}"/>` +
    line(t * 0.22, 'gl') + line(-t * 0.22, 'gl');
}

function glassCad(g, toX, toY) {
  const [ax, az, bx, bz] = g, L = Math.hypot(bx - ax, bz - az); if (L < 0.05) return '';
  const ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz, nz = ux, t = 0.05;
  const P = (x, z) => `${n1(toX(x))},${n1(toY(z))}`;
  let o = `<polygon class="win" points="${P(ax + nx * t, az + nz * t)} ${P(bx + nx * t, bz + nz * t)} ${P(bx - nx * t, bz - nz * t)} ${P(ax - nx * t, az - nz * t)}"/>`;
  o += `<line class="gl" x1="${n1(toX(ax))}" y1="${n1(toY(az))}" x2="${n1(toX(bx))}" y2="${n1(toY(bz))}"/>`;
  const n = Math.max(1, Math.round(L / 1.35));
  for (let i = 0; i <= n; i++) {
    const px = ax + ux * L * i / n, pz = az + uz * L * i / n, h = 0.07;
    o += `<polygon class="mul" points="${P(px - ux * 0.025 + nx * h, pz - uz * 0.025 + nz * h)} ${P(px + ux * 0.025 + nx * h, pz + uz * 0.025 + nz * h)} ${P(px + ux * 0.025 - nx * h, pz + uz * 0.025 - nz * h)} ${P(px - ux * 0.025 - nx * h, pz - uz * 0.025 - nz * h)}"/>`;
  }
  return o;
}

function dimH(xa, xb, y, yObjA, yObjB, label) {
  const tk = 3.6, ov = 6;
  let o = '';
  for (const [x, yo] of [[xa, yObjA], [xb, yObjB]]) o += `<line class="ext" x1="${n1(x)}" y1="${n1(yo - 6)}" x2="${n1(x)}" y2="${n1(y - 5)}"/>`;
  o += `<line class="dl" x1="${n1(Math.min(xa, xb) - ov)}" y1="${n1(y)}" x2="${n1(Math.max(xa, xb) + ov)}" y2="${n1(y)}"/>`;
  for (const x of [xa, xb]) o += `<line class="tk" x1="${n1(x - tk)}" y1="${n1(y + tk)}" x2="${n1(x + tk)}" y2="${n1(y - tk)}"/>`;
  o += `<text class="dt" x="${n1((xa + xb) / 2)}" y="${n1(y - 6)}" text-anchor="middle">${label}</text>`;
  return o;
}
function dimV(ya, yb, x, xObjA, xObjB, label) {
  const tk = 3.6, ov = 6;
  let o = '';
  for (const [yy, xo] of [[ya, xObjA], [yb, xObjB]]) o += `<line class="ext" x1="${n1(xo + 6)}" y1="${n1(yy)}" x2="${n1(x + 5)}" y2="${n1(yy)}"/>`;
  o += `<line class="dl" x1="${n1(x)}" y1="${n1(Math.min(ya, yb) - ov)}" x2="${n1(x)}" y2="${n1(Math.max(ya, yb) + ov)}"/>`;
  for (const yy of [ya, yb]) o += `<line class="tk" x1="${n1(x - tk)}" y1="${n1(yy + tk)}" x2="${n1(x + tk)}" y2="${n1(yy - tk)}"/>`;
  const my = (ya + yb) / 2;
  o += `<text class="dt" x="${n1(x + 7)}" y="${n1(my)}" text-anchor="middle" transform="rotate(90 ${n1(x + 7)} ${n1(my)})">${label}</text>`;
  return o;
}

const FURN_BOX = (FL0.furniture || []).filter(f => !/rug/i.test(f[0])).map(([, x, z, L, Wd, a = 0]) => {
  const c = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a)), ex = (L * c + Wd * sn) / 2, ez = (L * sn + Wd * c) / 2;
  return [x - ex, z - ez, x + ex, z + ez];
});
const CIRC_BOX = [CIRC.public, CIRC.private, CIRC.service].filter(v => v.length && Array.isArray(v[0]?.[0])).flat()
  .flatMap(r => r.slice(1).map((b, i) => { const a = r[i]; return [Math.min(a[0], b[0]) - 0.12, Math.min(a[1], b[1]) - 0.12, Math.max(a[0], b[0]) + 0.12, Math.max(a[1], b[1]) + 0.12]; }));

function freeLabelSpot(x, z, wM, hM) {
  const hit = (cx, cz) => {
    const b = [cx - wM / 2, cz - hM / 2, cx + wM / 2, cz + hM / 2];
    for (const f of CIRC_BOX) if (b[0] < f[2] && b[2] > f[0] && b[1] < f[3] && b[3] > f[1]) return true;
    for (const f of FURN_BOX) if (b[0] < f[2] && b[2] > f[0] && b[1] < f[3] && b[3] > f[1]) return true;
    for (const [ax, az, bx, bz] of WALL_SEGS) {
      const mx0 = Math.min(ax, bx), mx1 = Math.max(ax, bx), mz0 = Math.min(az, bz), mz1 = Math.max(az, bz);
      if (b[0] < mx1 && b[2] > mx0 && b[1] < mz1 && b[3] > mz0) return true;
    }
    return false;
  };
  const polys = (FL0.inner && FL0.inner.length ? (Array.isArray(FL0.inner[0]?.[0]) ? FL0.inner : [FL0.inner]) : (FL0.slab || []));
  const inPoly = (px, pz) => polys.some(P => {
    let c = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [xi, zi] = P[i], [xj, zj] = P[j];
      if ((zi > pz) !== (zj > pz) && px < (xj - xi) * (pz - zi) / (zj - zi) + xi) c = !c;
    }
    return c;
  });
  const inside = (cx, cz) => inPoly(cx - wM / 2, cz - hM / 2) && inPoly(cx + wM / 2, cz - hM / 2) && inPoly(cx - wM / 2, cz + hM / 2) && inPoly(cx + wM / 2, cz + hM / 2);
  for (let r = 0; r <= 1.6; r += 0.12) {
    const cands = r === 0 ? [[0, 0]] : [[0, r], [0, -r], [r, 0], [-r, 0], [r, r], [-r, r], [r, -r], [-r, -r]];
    for (const [dx, dz] of cands) if (inside(x + dx, z + dz) && !hit(x + dx, z + dz)) return [x + dx, z + dz];
  }
  return [x, z];
}

let cadMode = 0;
function setCadMode(m) {
  cadMode = m;
  cadSvg.setAttribute('class', 'm' + m);
}

function renderCadSvg() {
  const { W, H, scale: k, toX, toY } = cadMetrics();
  cadSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const P = (x, z) => `${n1(toX(x))},${n1(toY(z))}`;
  const ptsOf = poly => poly.map(([x, z]) => P(x, z)).join(' ');
  const INK = '#1c2026', KL = '#002FA7', SHEET = '#ffffff';
  const sweepD = (x, d0, span) => `--d:${(d0 + clamp01((x - bx0) / Math.max(1, bx1 - bx0)) * span).toFixed(2)}s`;
  const polyCx = p => p.reduce((a, q) => a + q[0], 0) / p.length;
  const structPath = STRUCT_SEGS.map(([ax, az, bx, bz]) => `M${P(ax, az)}L${P(bx, bz)}`).join('');
  const structW = n1(0.36 * k);
  let zAxis = '';

  let s = `<defs>
    <style>
      .f{fill:${SHEET};stroke:${INK};stroke-width:.6;stroke-linejoin:round}
      .fd{fill:#e6e8eb;stroke:${INK};stroke-width:.6}
      .f2{fill:none;stroke:${INK};stroke-width:.45;stroke-linejoin:round}
      .f3{fill:none;stroke:rgba(28,32,38,.6);stroke-width:.38}
      .f4{fill:none;stroke:rgba(28,32,38,.32);stroke-width:.32}
      .dash{stroke-dasharray:3 2.4}
      .lf{fill:${SHEET};stroke:${INK};stroke-width:.6}
      .arc{fill:none;stroke:rgba(28,32,38,.5);stroke-width:.4}
      .win{fill:${SHEET};stroke:${INK};stroke-width:.6}
      .gl{stroke:${INK};stroke-width:.38}
      .mul{fill:${INK}}
      .wall{fill:${INK}}
      .slab{fill:${SHEET}}
      .slabL{fill:none;stroke:rgba(28,32,38,.6);stroke-width:.6}
      .ext{stroke:rgba(28,32,38,.34);stroke-width:.45}
      .dl{stroke:${INK};stroke-width:.5}
      .tk{stroke:${INK};stroke-width:1.15}
      .dt{font:400 9.5px 'SF Mono',ui-monospace,Menlo,monospace;letter-spacing:.2px;fill:${INK}}
      .dtK{fill:${KL}}
      .rn{font:500 10px 'PingFang SC',-apple-system,sans-serif;letter-spacing:.4px;fill:rgba(28,32,38,.88);paint-order:stroke;stroke:${SHEET};stroke-width:3px;stroke-linejoin:round}
      .re{font:400 6.8px 'SF Mono',ui-monospace,Menlo,monospace;letter-spacing:.35px;fill:rgba(28,32,38,.48);paint-order:stroke;stroke:${SHEET};stroke-width:2.4px;stroke-linejoin:round}
      .zn{font:600 11.5px 'PingFang SC',-apple-system,sans-serif;letter-spacing:.5px}
      .sg{font:400 8px 'SF Mono',ui-monospace,Menlo,monospace;letter-spacing:.2px;fill:rgba(28,32,38,.6)}
      .lt{font:500 9px 'PingFang SC',-apple-system,sans-serif;letter-spacing:.5px;fill:${KL}}
      .np{fill:#757c87;stroke:${KL};stroke-width:1;stroke-linejoin:round}
    </style>
    <clipPath id="slabClip">${(FL0.slab || []).map(p => `<polygon points="${ptsOf(p)}"/>`).join('')}</clipPath>
    <mask id="mOrig" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}">
      <rect width="${W}" height="${H}" fill="#000"/><path d="${structPath}" fill="none" stroke="#fff" stroke-width="${structW}" stroke-linecap="square"/>
    </mask>
    <mask id="mNew" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}">
      <rect width="${W}" height="${H}" fill="#fff"/><path d="${structPath}" fill="none" stroke="#000" stroke-width="${structW}" stroke-linecap="square"/>
    </mask>
    <linearGradient id="gLightV" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${KL}" stop-opacity=".16"/><stop offset=".55" stop-color="${KL}" stop-opacity=".05"/><stop offset="1" stop-color="${KL}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="gLightVUp" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0" stop-color="${KL}" stop-opacity=".16"/><stop offset=".55" stop-color="${KL}" stop-opacity=".05"/><stop offset="1" stop-color="${KL}" stop-opacity="0"/>
    </linearGradient>
  </defs>`;

  s += `<g class="L-sheet">${(FL0.slab || []).map(p => `<polygon class="slab" points="${ptsOf(p)}"/>`).join('')}`;
  s += `${(FL0.slab || []).map(p => `<polygon class="slabL" pathLength="1" points="${ptsOf(p)}"/>`).join('')}</g>`;

  // Step B · Dynamic public/private zoning (supports X or Z axis)
  {
    const pubPct = Math.round(PUB_AREA / SLAB_AREA * 100);
    let z = '';
    z += PUB_POLYS.map(p => `<polygon points="${ptsOf(p)}" fill="rgba(0,47,167,.15)" stroke="rgba(0,47,167,.9)" stroke-width="1.1"/>`).join('');
    z += PRI_POLYS.map(p => `<polygon points="${ptsOf(p)}" fill="rgba(28,32,38,.095)" stroke="rgba(28,32,38,.55)" stroke-width=".8"/>`).join('');
    let ax = '';
    if (ZONE_CFG.axis === 'x') {
      const xs = toX(ZONE_CFG.at), yT = toY(bz0) - 10, yB = toY(bz1) + 14;
      ax += `<line x1="${n1(xs)}" y1="${n1(yT)}" x2="${n1(xs)}" y2="${n1(yB)}" stroke="${SHEET}" stroke-width="4.5" stroke-opacity=".92"/>`;
      ax += `<line x1="${n1(xs)}" y1="${n1(yT)}" x2="${n1(xs)}" y2="${n1(yB)}" stroke="${KL}" stroke-width="1.5" stroke-dasharray="14 4 2 4"/>`;
      for (const yy of [yT, yB]) ax += `<circle cx="${n1(xs)}" cy="${n1(yy)}" r="3.2" fill="${SHEET}" stroke="${KL}" stroke-width="1.1"/>`;
      const xLeft = (toX(bx0) + xs) * 0.5, xRight = (xs + toX(bx1)) * 0.5, ly = toY(bz1) + 48;
      const pubX = ZONE_CFG.publicSide > 0 ? xRight : xLeft;
      const priX = ZONE_CFG.publicSide > 0 ? xLeft : xRight;
      ax += `<text class="zn" x="${n1(priX)}" y="${n1(ly)}" text-anchor="middle" fill="${INK}">${ZONE_CFG.privateLabel}<tspan dx="6" font-family="'SF Mono',ui-monospace,Menlo,monospace" font-weight="400" font-size="10.5" fill="rgba(28,32,38,.52)">PRIVATE · ${100 - pubPct}%</tspan></text>`;
      ax += `<text class="zn" x="${n1(pubX)}" y="${n1(ly)}" text-anchor="middle" fill="${KL}">${ZONE_CFG.publicLabel}<tspan dx="6" font-family="'SF Mono',ui-monospace,Menlo,monospace" font-weight="400" font-size="10.5" fill="rgba(0,47,167,.66)">PUBLIC · ${pubPct}%</tspan></text>`;
    } else {
      const ys = toY(ZONE_CFG.at), xL = toX(bx0) - 12, xR = toX(bx1) + 12;
      ax += `<line x1="${n1(xL)}" y1="${n1(ys)}" x2="${n1(xR)}" y2="${n1(ys)}" stroke="${SHEET}" stroke-width="4.5" stroke-opacity=".92"/>`;
      ax += `<line x1="${n1(xL)}" y1="${n1(ys)}" x2="${n1(xR)}" y2="${n1(ys)}" stroke="${KL}" stroke-width="1.5" stroke-dasharray="14 4 2 4"/>`;
      for (const xx of [xL, xR]) ax += `<circle cx="${n1(xx)}" cy="${n1(ys)}" r="3.2" fill="${SHEET}" stroke="${KL}" stroke-width="1.1"/>`;
      const lx = (toX(bx0) + toX(bx1)) * 0.5, ly = toY(bz1) + 48;
      ax += `<text class="zn" x="${n1(lx - 110)}" y="${n1(ly)}" text-anchor="middle" fill="${KL}">${ZONE_CFG.publicLabel} PUBLIC · ${pubPct}%</text>`;
      ax += `<text class="zn" x="${n1(lx + 110)}" y="${n1(ly)}" text-anchor="middle" fill="${INK}">${ZONE_CFG.privateLabel} PRIVATE · ${100 - pubPct}%</text>`;
    }
    s += `<g class="lay L-zone"><g clip-path="url(#slabClip)">${z}</g></g>`;
    zAxis = `<g class="lay L-zax"><g class="zTag">${ax}</g></g>`;
  }

  // Step A · Primary daylight wash
  if (PRIMARY_GLASS && PRIMARY_GLASS.horiz) {
    const isTop = PRIMARY_GLASS.z0 <= CZ;
    const x0 = toX(PRIMARY_GLASS.x0), x1 = toX(PRIMARY_GLASS.x1);
    const y0 = toY(isTop ? PRIMARY_GLASS.z0 : PRIMARY_GLASS.z0 - 4.2);
    const y1 = toY(isTop ? PRIMARY_GLASS.z0 + 4.2 : PRIMARY_GLASS.z0);
    const grad = isTop ? 'gLightV' : 'gLightVUp';
    const ty = toY(isTop ? PRIMARY_GLASS.z0 + 1.25 : PRIMARY_GLASS.z0 - 1.0);
    s += `<g class="lay L-light"><g clip-path="url(#slabClip)"><rect x="${n1(x0)}" y="${n1(y0)}" width="${n1(x1 - x0)}" height="${n1(Math.abs(y1 - y0))}" fill="url(#${grad})"/></g>` +
      `<text class="lt" x="${n1((x0 + x1) / 2)}" y="${n1(ty)}" text-anchor="middle">主采光面 · NATURAL LIGHT</text></g>`;
  }

  // Step C · Furniture blocks
  {
    let fu = '';
    const list = [...(FL0.furniture || [])].sort((A, B) => (A[0].includes('ug') ? -1 : 0) - (B[0].includes('ug') ? -1 : 0));
    for (const f of list) fu += furnBlock(f, k).replace('%X%', n1(toX(f[1]))).replace('%Y%', n1(toY(f[2]))).replace('<g ', `<g style="${sweepD(f[1], 0.1, 1.2)}" `);
    s += `<g class="lay L-furn">${fu}</g>`;
  }

  // Walls & openings
  s += `<g class="lay L-orig"><g mask="url(#mOrig)">${(FL0.walls || []).map(p => `<polygon class="wall wp" style="${sweepD(polyCx(p), 0.35, 0.8)}" points="${ptsOf(p)}"/>`).join('')}</g></g>`;
  s += `<g class="lay L-new"><g mask="url(#mNew)">${(FL0.walls || []).map(p => `<polygon class="np" pathLength="1" style="${sweepD(polyCx(p), 0.15, 0.9)}" points="${ptsOf(p)}"/>`).join('')}</g></g>`;
  s += `<g class="lay L-open">${(FL0.windows || []).map(w => windowCad(w, toX, toY)).join('')}${(FL0.glass || []).map(g => glassCad(g, toX, toY)).join('')}` +
    `<g class="gHi">${(FL0.glass || []).map(([ax, az, bx, bz]) => `<line x1="${n1(toX(ax))}" y1="${n1(toY(az))}" x2="${n1(toX(bx))}" y2="${n1(toY(bz))}" stroke="${KL}" stroke-width="2.6" stroke-opacity=".85" stroke-linecap="square"/>`).join('')}</g></g>`;
  {
    let gp = '';
    for (const p of FL0.glassPartitions || []) {
      const [ax, az] = p.a, [bx, bz] = p.b, d0 = p.door?.[0] ?? 0, d1 = p.door?.[1] ?? 0;
      const seg = (u0, u1) => { if (u1 - u0 < 0.01) return ''; const X0 = ax + (bx - ax) * u0, Z0 = az + (bz - az) * u0, X1 = ax + (bx - ax) * u1, Z1 = az + (bz - az) * u1; return glassCad([X0, Z0, X1, Z1], toX, toY).replace(/<polygon class="mul"[^>]*>/g, ''); };
      gp += seg(0, d0) + seg(d1, 1);
    }
    s += `<g class="lay L-door">${gp}${(FL0.doors || []).map(d => doorCad(d, toX, toY, k)).join('')}</g>`;
  }

  // Room labels with optional overrides + automatic English subtitles
  {
    let rn = '';
    const overrides = PROPOSAL.plan?.labelOverrides || {};
    for (const Lb of FLOOR_LABELS) {
      if (!Lb.p) continue;
      const ov = overrides[Lb.n] || null;
      if (ov?.hidden) continue;
      const nameZh = ov?.zh || Lb.n;
      const nameEn = ov?.en ?? (Lb.e || inferRoomEn(nameZh));
      const wM = Math.max(nameZh.length * 10.5 + 2, nameEn.length * 4.8) / k, hM = 22 / k;
      const [lx, lz] = ov?.pos ? ov.pos : freeLabelSpot(Lb.p[0], Lb.p[1], wM, hM);
      const x = toX(lx), y = toY(lz) - 2;
      rn += `<text class="rn" x="${n1(x)}" y="${n1(y)}" text-anchor="middle">${nameZh}</text>`;
      if (nameEn) rn += `<text class="re" x="${n1(x)}" y="${n1(y + 10.5)}" text-anchor="middle">${nameEn}</text>`;
    }
    s += `<g class="lay L-label">${rn}</g>`;
  }
  s += zAxis;

  // Overall dimensions
  {
    const yT = toY(bz0), xR = toX(bx1);
    const rowA = yT - 36;
    const topAt = x => toY(slabExtentAlong('x', x, Math.min) ?? bz0);
    const rightAt = z => toX(slabExtentAlong('z', z, Math.max) ?? bx1);
    let d = dimH(toX(bx0), toX(bx1), rowA, topAt(bx0 + 0.02), topAt(bx1 - 0.02), fmtMM(bx1 - bx0));
    d += dimV(toY(bz0), toY(bz1), xR + 28, rightAt(bz0 + 0.02), rightAt(bz1 - 0.02), fmtMM(bz1 - bz0));
    s += `<g class="lay L-dim">${d}</g>`;
  }

  // Step D · Three orthogonal circulation lines
  {
    const path = pts => pts.map(([x, z], i) => `${i ? 'L' : 'M'}${P(x, z)}`).join(' ');
    const arrowTip = (pts, col, cls, sc = 1) => {
      if (!pts || pts.length < 2) return '';
      const [x1, z1] = pts[pts.length - 2], [x2, z2] = pts[pts.length - 1];
      const px1 = toX(x1), py1 = toY(z1), px2 = toX(x2), py2 = toY(z2);
      const deg = Math.atan2(py2 - py1, px2 - px1) * 180 / Math.PI;
      const L = 8.5 * sc, Wd = 3.8 * sc, B = 6.2 * sc;
      return `<path class="cArr ${cls}" d="M${(-L).toFixed(1)},${(-Wd).toFixed(1)} L0,0 L${(-L).toFixed(1)},${Wd.toFixed(1)} L${(-B).toFixed(1)},0 Z" transform="translate(${n1(px2)},${n1(py2)}) rotate(${deg.toFixed(1)})" fill="${col}"/>`;
    };
    const SRV = '#b56527', PRI = '#181c24';
    let c = '';
    for (const r of CIRC.service) c += `<path d="${path(r)}" class="srvL" fill="none" stroke="${SHEET}" stroke-width="5.2" stroke-linejoin="round" stroke-linecap="round" opacity=".92"/>`;
    for (const r of CIRC.private) c += `<path d="${path(r)}" pathLength="1" class="drw d2" fill="none" stroke="${SHEET}" stroke-width="5.6" stroke-linejoin="miter" opacity=".92"/>`;
    for (const r of CIRC.public)  c += `<path d="${path(r)}" pathLength="1" class="drw" fill="none" stroke="${SHEET}" stroke-width="7.0" stroke-linejoin="miter" opacity=".95"/>`;
    for (const r of CIRC.service) c += `<path d="${path(r)}" class="srvL" fill="none" stroke="${SRV}" stroke-width="2.2" stroke-dasharray="5 4" stroke-linecap="round" stroke-linejoin="round"/>`;
    for (const r of CIRC.private) c += `<path d="${path(r)}" pathLength="1" class="drw d2" fill="none" stroke="${PRI}" stroke-width="2.4" stroke-linejoin="miter"/>`;
    for (const r of CIRC.public)  c += `<path d="${path(r)}" pathLength="1" class="drw" fill="none" stroke="${KL}" stroke-width="3.2" stroke-linejoin="miter"/>`;
    for (const r of CIRC.service) c += arrowTip(r, SRV, 'aS', 0.92);
    for (const r of CIRC.private) c += arrowTip(r, PRI, 'a2', 0.96);
    for (const r of CIRC.public)  c += arrowTip(r, KL,  'a1', 1.12);
    if (CIRC.public[0]?.[0]) {
      const [ex, ez] = CIRC.public[0][0];
      c += `<circle class="cdot" cx="${n1(toX(ex))}" cy="${n1(toY(ez))}" r="6.2" fill="${SHEET}" stroke="${KL}" stroke-width="1.6"/>`;
      c += `<circle class="cdot" cx="${n1(toX(ex))}" cy="${n1(toY(ez))}" r="3.2" fill="${KL}"/>`;
    }
    for (const [nx, nz] of CIRC.nodes) c += `<circle class="cdot" cx="${n1(toX(nx))}" cy="${n1(toY(nz))}" r="4.2" fill="${SHEET}" stroke="${KL}" stroke-width="1.6"/>`;
    s += `<g class="lay L-circ">${c}</g>`;
  }

  // Scale bar & North arrow (rotated to match SITE_GEO.southDir)
  {
    const padR = Math.max(36, W * 0.036), padB = Math.max(38, H * 0.052);
    const ax = W - padR - 8, ay = H - padB - 6, L2 = 2 * k;
    const x1 = ax - 24, x0 = x1 - L2, y = ay - 1;
    // Standard north arrow points to +Z (down = 180°) when southDir === '-Z'
    const northDeg = SITE_GEO.southDir === '+Z' ? 0 : SITE_GEO.southDir === '+X' ? -90 : SITE_GEO.southDir === '-X' ? 90 : 180;
    let g = `<g opacity=".68">`;
    g += `<rect x="${n1(x0)}" y="${n1(y)}" width="${n1(k)}" height="2" fill="${INK}"/>`;
    g += `<rect x="${n1(x0 + k)}" y="${n1(y)}" width="${n1(k)}" height="2" fill="none" stroke="${INK}" stroke-width=".45"/>`;
    for (const v of [0, 1, 2]) g += `<text class="sg" style="font-size:8px" x="${n1(x0 + v * k)}" y="${n1(y + 10.5)}" text-anchor="middle">${v}${v === 2 ? ' m' : ''}</text>`;
    g += `<circle cx="${n1(ax)}" cy="${n1(ay)}" r="6" fill="none" stroke="${INK}" stroke-width=".45"/>`;
    g += `<path d="M${n1(ax)},${n1(ay - 8)} L${n1(ax + 2.4)},${n1(ay + 4)} L${n1(ax)},${n1(ay + 8)} Z" fill="${INK}" transform="rotate(${northDeg} ${n1(ax)} ${n1(ay)})"/>`;
    g += `<path d="M${n1(ax)},${n1(ay - 8)} L${n1(ax - 2.4)},${n1(ay + 4)} L${n1(ax)},${n1(ay + 8)} Z" fill="none" stroke="${INK}" stroke-width=".45" transform="rotate(${northDeg} ${n1(ax)} ${n1(ay)})"/>`;
    g += `<text class="sg" style="font-size:8px" x="${n1(ax)}" y="${n1(ay + 15.5)}" text-anchor="middle">N</text></g>`;
    s += `<g class="lay L-sign">${g}</g>`;
  }

  cadSvg.innerHTML = s;
  cadSvg.setAttribute('class', 'm' + cadMode);
}

// =====================================================================================================
// 5. Three.js 3D White Model Scene
// =====================================================================================================
const PX_BUDGET = 2.8e6;
const DPR = Q.has('dpr') ? +Q.get('dpr') : Math.max(1, Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(PX_BUDGET / Math.max(1, innerWidth * innerHeight))));
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: SHOT || RECORD || !!EXPORT_BASE });
renderer.setPixelRatio(DPR);
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
let shadowDirty = 2;
let needs = true, idleUntil = 0;
const markShadows = () => { shadowDirty = 2; };
$('#stage').appendChild(renderer.domElement);

const scene = new THREE.Scene();
function neutralTM([r, g, b]) {
  const x = Math.min(r, g, b), off = x < 0.08 ? x - 6.25 * x * x : 0.04; r -= off; g -= off; b -= off;
  const peak = Math.max(r, g, b), S = 0.76; if (peak < S) return [r, g, b];
  const d = 1 - S, np = 1 - d * d / (peak + d - S), k = np / peak; r *= k; g *= k; b *= k;
  const q = 1 - 1 / (0.15 * (peak - np) + 1); return [mix(r, np, q), mix(g, np, q), mix(b, np, q)];
}
function invTone(hex, exp = 0.96) {
  const t = new THREE.Color(hex), T = [t.r, t.g, t.b], c = [...T];
  for (let i = 0; i < 240; i++) { const o = neutralTM(c); for (let k = 0; k < 3; k++) c[k] = Math.max(0, c[k] + (T[k] - o[k]) * 1.4); }
  return new THREE.Color(c[0] / exp, c[1] / exp, c[2] / exp);
}
const BG_PAPER = invTone('#F8F9FA');
const BG_NIGHT = invTone('#1d273b');
scene.background = BG_PAPER.clone();

const camera = new THREE.PerspectiveCamera(6, innerWidth / innerHeight, 10, 6000);

const sun = new THREE.DirectionalLight('#fffcf5', 3.0);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
const sr = Math.max(24, SPAN * 1.25);
Object.assign(sun.shadow.camera, { left: -sr, right: sr, top: sr, bottom: -sr, near: 1, far: 700 });
sun.shadow.intensity = 0.85; sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.038; sun.shadow.radius = 3.5; sun.shadow.blurSamples = 16;
sun.shadow.camera.updateProjectionMatrix();
const SUN_TGT = new THREE.Vector3(CX, CY, CZ);
scene.add(sun, sun.target);
let env = skyTexture();
scene.environment = env;

const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: DPR > 1.4 ? 2 : 4 }));
composer.addPass(new RenderPass(scene, camera));
const gtao = new GTAOPass(scene, camera, innerWidth, innerHeight);
const AO_AXO = { radius: 0.9, distanceExponent: 1.3, thickness: 0.8, scale: 1.3, samples: 8, distanceFallOff: 1 };
const AO_INT = { radius: 0.55, distanceExponent: 1.7, thickness: 0.55, scale: 1.0, samples: 10, distanceFallOff: 1 };
gtao.updateGtaoMaterial(AO_AXO);
gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 8 });
gtao.blendIntensity = 1;
{
  const origRender = gtao.render.bind(gtao);
  gtao.render = function (r, writeBuf, readBuf, dt, maskActive) {
    const hidden = [];
    scene.traverse(o => {
      if (o.visible && (o.isMesh || o.isLine || o.isLineSegments) && (
        o.name === 'glass' || o.name === 'stair-tread' || o.name === 'water' ||
        o.name === 'leaf-cards' || o.name === 'drape-sheer' || o.name === 'blind' ||
        o.name === 'flows' || o.name === 'solar-arc' ||
        o.parent?.name === 'avatar-ring' || o.isLine || o.isLineSegments ||
        (o.material && o.material.opacity < 0.65)
      )) {
        o.visible = false;
        hidden.push(o);
      }
    });
    try { return origRender(r, writeBuf, readBuf, dt, maskActive); }
    finally { for (const o of hidden) o.visible = true; }
  };
}
if (!Q.has('noao')) composer.addPass(gtao);
composer.addPass(new OutputPass());
composer.setSize(innerWidth, innerHeight);

const base = materials();
base.door = new THREE.MeshStandardMaterial({ color: '#f6f5f2', roughness: 0.6 });
base.drapeS = new THREE.MeshStandardMaterial({ color: '#f8f6f1', roughness: 0.92, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
base.drapeH = new THREE.MeshStandardMaterial({ color: '#d8d0c4', roughness: 0.95, side: THREE.DoubleSide });
base.blind = new THREE.MeshStandardMaterial({ color: '#edeae2', roughness: 0.9, side: THREE.DoubleSide, transparent: true, opacity: 0.94 });
base.hem = new THREE.MeshStandardMaterial({ color: '#454a56', roughness: 0.45, metalness: 0.25 });
base.uphol = new THREE.MeshStandardMaterial({ color: '#ebe6dd', roughness: 0.96 });
base.leaf = leafMaterial();
base.moss = mossMaterial();
base.tree.color.set('#c9c3ba'); base.tree.roughness = 0.88;
base.sill = new THREE.MeshStandardMaterial({ color: '#efeeea', roughness: 0.82 });
base.coping = new THREE.MeshStandardMaterial({ color: '#e0dfdb', roughness: 0.55 });
base.linen = new THREE.MeshStandardMaterial({ color: '#eeeae2', roughness: 0.92 });
base.lawn = new THREE.MeshStandardMaterial({ color: '#ffffff', map: lawnTexture(), roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
base.gravel = new THREE.MeshStandardMaterial({ color: '#ffffff', map: gravelTexture(), roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
base.poolFloor = new THREE.MeshStandardMaterial({ color: '#ffffff', map: poolFloorTexture(), roughness: 0.7 });
base.ceiling = new THREE.MeshStandardMaterial({ color: '#f4f3f0', roughness: 0.95, emissive: '#fff8ef', emissiveIntensity: 0.30, side: THREE.DoubleSide });
base.ground = new THREE.MeshStandardMaterial({ color: '#f6f7f8', roughness: 0.96 });
base.pave = new THREE.MeshStandardMaterial({ color: '#e9e8e4', roughness: 0.72 });

const floorMats = () => {
  const M = cloneMats({
    white: base.white, floor: base.floor, furn: base.furn, frame: base.frame, cut: base.cut, glass: base.glass,
    roof: base.white, stair: base.stair, tread: base.tread, water: base.water, tree: base.tree, shrub: base.shrub,
    pave: base.pave, door: base.door, drapeS: base.drapeS, drapeH: base.drapeH, leaf: base.leaf, moss: base.moss,
    sill: base.sill, coping: base.coping, linen: base.linen, flow: base.blue, fig: base.blue,
    metal: base.metal, dark: base.dark, stone: base.stone, plaster: base.plaster, art: base.art,
    mirror: base.mirror, shade: base.shade, cove: base.cove, ceiling: base.ceiling,
    blind: base.blind, hem: base.hem, uphol: base.uphol, accent: base.stone,
  });
  M.cut.map = base.cut.map;
  M.flow.side = THREE.DoubleSide;
  return M;
};
const siteM = cloneMats({
  ground: base.ground, pave: base.pave, water: base.water, white: base.white, frame: base.frame, furn: base.furn,
  tree: base.tree, shrub: base.shrub, gravel: base.gravel, lawn: base.lawn, leaf: base.leaf, moss: base.moss,
  door: base.door, glass: base.glass, coping: base.coping, poolFloor: base.poolFloor,
});
for (const k of ['lawn', 'gravel', 'poolFloor']) siteM[k].map = base[k].map;
siteM.lawn.map.repeat.set(0.5, 0.5);

const site = buildGenericSite(data, siteM);
scene.add(site.closed, site.pit, site.common, site.veg);
site.pit.visible = false;
const groundShadowMat = new THREE.ShadowMaterial({ color: '#202736', opacity: 0.30, depthWrite: false });
for (const g of [site.closed, site.pit, site.common]) g?.traverse(o => { if (o.isMesh && o.name === 'ground') { o.material = groundShadowMat; o.renderOrder = -1; } });

const floors = {};
const labelsByFloor = {};
for (const Lb of data.labels || []) {
  const fk = Lb.f || f0Key;
  (labelsByFloor[fk] = labelsByFloor[fk] || []).push(Lb);
}
const CAT_K = { public: 2850, private: 2700, leisure: 2750, service: 3300, other: 3000 };
const NL_MATS = ['white', 'floor', 'furn', 'uphol', 'frame', 'water', 'stair', 'tread', 'pave', 'door', 'drapeS', 'drapeH', 'blind', 'hem', 'sill', 'coping', 'linen',
  'metal', 'dark', 'stone', 'accent', 'plaster', 'ceiling', 'mirror'];

for (let i = 0; i < ORDER.length; i++) {
  const f = ORDER[i], M = floorMats();
  const nextFloor = i + 1 < ORDER.length ? data.levels[ORDER[i + 1]].floor : undefined;
  const built = buildGenericFloor(data, f, M, { nextFloor, detail: DETAIL || { ceiling: { drop: 0.12 } } });
  scene.add(built.group, built.roof);
  if (built.ceiling) { built.ceiling.visible = false; scene.add(built.ceiling); }
  const bake = bakeFloor(data.floors[f], labelsByFloor[f] || []);
  for (const r of bake.rooms) if (r.name) setRoomKelvin(bake, r.id, CAT_K[r.cat] || 2900);
  const Lv = data.levels[f];
  const U = floorUniforms(bake, Lv.floor - 0.1, Lv.ceil);
  for (const k of NL_MATS) if (M[k]) injectNight(M[k], U);
  floors[f] = { ...built, M, bake, U };
  built.roof.visible = false;
  built.cap.visible = f === f0Key;
  if (f !== f0Key) built.group.visible = false;
}
{
  const U0 = floorUniforms(floors[f0Key].bake, LV0.floor - 0.8, LV0.ceil + 0.5);
  for (const k of ['ground', 'pave', 'tree', 'shrub', 'gravel', 'lawn', 'water', 'white', 'frame', 'furn', 'leaf', 'moss', 'door', 'coping', 'poolFloor']) {
    if (siteM[k]) injectNight(siteM[k], U0);
  }
}

const comps = buildComponents({ data, floors, site, siteM, scene, order: ORDER });
comps.setCurtains(0.92, true);
comps.setDoors(0, true);

const POCHE = C('#d8dbe0'), CUT_INK = C('#1c2026');
for (const f of ORDER) {
  const m = floors[f].M.cut;
  m.map = null; m.color.copy(POCHE); m.roughness = 0.9;
  m.polygonOffset = true; m.polygonOffsetFactor = -4; m.polygonOffsetUnits = -12; m.needsUpdate = true;
}

const edgeMat = new THREE.LineBasicMaterial({ color: '#585e67', transparent: true, opacity: 0.40, depthWrite: false });
const edgeSoftMat = new THREE.LineBasicMaterial({ color: '#767c86', transparent: true, opacity: 0.20, depthWrite: false });
function addEdges(root) {
  const list = [];
  root.traverse(o => { if (o.isMesh && o.geometry && o.userData?.edge && o.geometry.attributes.position?.count) list.push(o); });
  for (const m of list) {
    const l = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 28), m.userData.edge === 'soft' ? edgeSoftMat : edgeMat);
    l.name = 'edges'; l.frustumCulled = false;
    m.add(l);
  }
}
for (const f of ORDER) addEdges(floors[f].group);
addEdges(site.common);

// =====================================================================================================
// 6. Real Latitude Astronomical Solar Engine (Orientation-Aware)
// =====================================================================================================
function calcSolarPos(latDeg, declDeg, hour) {
  const phi = D2R(latDeg), dec = D2R(declDeg);
  const H = D2R((hour - 12) * 15);
  const sinEl = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H);
  const el = Math.asin(Math.max(-0.99, Math.min(0.9999, sinEl)));
  const cosEl = Math.max(1e-4, Math.cos(el));
  const sinAz = -Math.cos(dec) * Math.sin(H) / cosEl;
  const cosAz = (Math.sin(dec) - Math.sin(phi) * sinEl) / (Math.cos(phi) * cosEl);
  // Base frame: -Z = South, +Z = North, -X = East, +X = West; rotate by SOUTH_ROT_RAD if project uses another South edge
  const vx0 = -sinAz * cosEl, vz0 = cosAz * cosEl;
  const c = Math.cos(SOUTH_ROT_RAD), s = Math.sin(SOUTH_ROT_RAD);
  const vx = vx0 * c - vz0 * s, vz = vx0 * s + vz0 * c;
  const dir = new THREE.Vector3(vx, Math.max(0.08, Math.sin(el)), vz).normalize();
  const azDeg = (R2D(Math.atan2(sinAz, cosAz)) + 360) % 360;
  return { elDeg: Math.max(4, R2D(el)), azDeg, dir };
}

function compassLabel(az) {
  if (az < 22.5 || az >= 337.5) return '正北';
  if (az < 67.5) return '东北';
  if (az < 112.5) return '正东';
  if (az < 157.5) return '东南';
  if (az < 202.5) return '正南';
  if (az < 247.5) return '西南';
  if (az < 292.5) return '正西';
  return '西北';
}

const solarArcGroup = new THREE.Group();
solarArcGroup.name = 'solar-arc';
solarArcGroup.visible = false;
scene.add(solarArcGroup);

const SOLAR_R = Math.max(11, SPAN * 0.55);
let solarArcLine = null;
const sunOrb = new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 20), new THREE.MeshBasicMaterial({ color: '#c8843e' }));
sunOrb.name = 'solar-arc';
solarArcGroup.add(sunOrb);

let solarSeason = 'winter', solarHour = 10.5, solarPlaying = true;
const AX_H0 = 8, AX_H1 = 17;

function rebuildSolarArc() {
  if (solarArcLine) { solarArcGroup.remove(solarArcLine); solarArcLine.geometry.dispose(); }
  const dec = SEASONS[solarSeason].decl, pts = [];
  for (let h = 6.8; h <= 17.25; h += 0.25) {
    const sp = calcSolarPos(SITE_GEO.lat, dec, h);
    if (sp.elDeg > 5) pts.push(new THREE.Vector3(CX + sp.dir.x * SOLAR_R, sp.dir.y * SOLAR_R, CZ + sp.dir.z * SOLAR_R));
  }
  if (pts.length < 2) return;
  const g = new THREE.BufferGeometry().setFromPoints(pts);
  const m = new THREE.LineDashedMaterial({ color: '#b07a44', dashSize: 0.32, gapSize: 0.26, transparent: true, opacity: 0.7, depthWrite: false });
  solarArcLine = new THREE.Line(g, m);
  solarArcLine.computeLineDistances();
  solarArcLine.name = 'solar-arc';
  solarArcGroup.add(solarArcLine);
}
rebuildSolarArc();

const fmtHour = h => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h - Math.floor(h)) * 60)).padStart(2, '0')}`;

function applySolarState() {
  const sp = calcSolarPos(SITE_GEO.lat, SEASONS[solarSeason].decl, solarHour);
  if (beat === BT.SOLAR && night < 0.1) {
    sun.position.copy(SUN_TGT).addScaledVector(sp.dir, 260);
    sun.target.position.copy(SUN_TGT);
    const warmK = clamp01(1 - (sp.elDeg - 12) / 36);
    sun.color.copy(C('#fffdf8')).lerp(C('#ffd8a6'), warmK * 0.65);
    sun.intensity = mix(3.15, 2.55, warmK);
    markShadows();
  }
  sunOrb.position.set(CX + sp.dir.x * SOLAR_R, sp.dir.y * SOLAR_R, CZ + sp.dir.z * SOLAR_R);
  const fr = clamp01((solarHour - AX_H0) / (AX_H1 - AX_H0));
  $('#axFill').style.width = `${(fr * 100).toFixed(2)}%`;
  $('#axKnob').style.left = `${(fr * 100).toFixed(2)}%`;
  $('#readout').textContent = `${SEASONS[solarSeason].name}　${fmtHour(solarHour)}　太阳高度 ${sp.elDeg.toFixed(1)}°　${compassLabel(sp.azDeg)}`;
  needs = true;
}

{
  const ax = $('#axis');
  for (let h = AX_H0; h <= AX_H1; h++) {
    const l = ((h - AX_H0) / (AX_H1 - AX_H0) * 100).toFixed(3) + '%';
    ax.insertAdjacentHTML('beforeend', `<i class="tk" style="left:${l}"></i>` + (h % 2 === 0 || h === AX_H1 ? `<span class="lb" style="left:${l}">${String(h).padStart(2, '0')}:00</span>` : ''));
  }
  let drag = false;
  const setFromX = cx => { const r = ax.getBoundingClientRect(); solarPlaying = false; solarHour = mix(AX_H0, AX_H1, clamp01((cx - r.left) / Math.max(1, r.width))); applySolarState(); };
  ax.addEventListener('pointerdown', e => { e.stopPropagation(); drag = true; ax.setPointerCapture(e.pointerId); setFromX(e.clientX); });
  ax.addEventListener('pointermove', e => { if (drag) setFromX(e.clientX); });
  ax.addEventListener('pointerup', () => { drag = false; });
  ax.addEventListener('click', e => e.stopPropagation());
}
document.querySelectorAll('.seasons button').forEach(b => b.addEventListener('click', e => {
  e.stopPropagation();
  solarSeason = b.dataset.season; solarPlaying = true;
  document.querySelectorAll('.seasons button').forEach(x => x.classList.toggle('on', x === b));
  rebuildSolarArc(); applySolarState();
}));

// =====================================================================================================
// 7. Day / Night 4-Channel Lighting
// =====================================================================================================
const LOOK = {
  day:   { sunAz: 146, sunEl: 44, sun: C('#fffefc'), sunI: 3.0,  zen: C('#e6e9ee'), hor: C('#f4f6f8'), gnd: C('#d9dbdf'), envK: 0.85, exp: 0.96, edge: C('#585e67') },
  night: { sunAz: 132, sunEl: 42, sun: C('#88aef2'), sunI: 0.24, zen: C('#2e4570'), hor: C('#223352'), gnd: C('#19243b'), envK: 1.32, exp: 1.02, edge: C('#7f98c7') },
};
let night = 0, look = 0, lookT = 0, lookFrom = 0, lookStart = 0;
let beat = 0, freeMode = false, freeReturnBeat = 0, freePanMode = false, spacePanHold = false, freeDoorsOpen = false;
const curScene = SCENES[0];
const allBakes = ORDER.map(f => floors[f].bake);
const allGlassMats = [...ORDER.map(f => floors[f].M.glass), siteM.glass];
const lightWellGlass = createLightWellGlass(floors, data, ORDER);

function focusRoomNight() {
  if (night < 0.20) return;
  for (const f of ORDER) {
    const bake = floors[f].bake;
    for (const r of bake.rooms) {
      const nm = r.name || '';
      const isHero = /客厅|起居|餐|门厅|玄关|阳台/.test(nm);
      const isWarm = /卧|衣帽|书房|茶|厨/.test(nm);
      if (freeMode) {
        setRoomKelvin(bake, r.id, isHero ? 2750 : 2650);
        setRoomChannels(bake, r.id, isHero ? 0.92 : 0.72, isHero ? 1.15 : 0.88, isHero ? 0.85 : 0.62, isHero ? 1.02 : 0.78);
      } else if (isHero) {
        setRoomKelvin(bake, r.id, 2750); setRoomChannels(bake, r.id, 0.95, 1.18, 0.90, 1.06);
      } else if (isWarm) {
        setRoomKelvin(bake, r.id, 2650); setRoomChannels(bake, r.id, 0.30, 0.38, 0.24, 0.30);
      } else {
        setRoomKelvin(bake, r.id, 2800); setRoomChannels(bake, r.id, 0.14, 0.16, 0.12, 0.14);
      }
    }
  }
}

function applyLook(k) {
  const a = LOOK.day, b = LOOK.night, L = (x, y) => x + (y - x) * k, CL = (x, y) => x.clone().lerp(y, k);
  if (beat !== BT.SOLAR || k > 0.1) {
    const az = D2R(L(a.sunAz, b.sunAz)), el = D2R(L(a.sunEl, b.sunEl));
    sun.position.copy(SUN_TGT).add(new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(260));
    sun.target.position.copy(SUN_TGT);
    sun.color.copy(CL(a.sun, b.sun)); sun.intensity = L(a.sunI, b.sunI);
  }
  const nextEnv = paintSky(skyTexture(), { zenith: CL(a.zen, b.zen), horizon: CL(a.hor, b.hor), ground: CL(a.gnd, b.gnd), k: L(a.envK, b.envK) });
  const oldEnv = env; env = nextEnv; scene.environment = env; if (oldEnv) oldEnv.dispose();
  night = k;
  scene.background.copy(BG_PAPER).lerp(BG_NIGHT, k);
  siteM.ground.color.copy(CL(C('#f8f9fa'), C('#657a9e')));
  siteM.ground.emissive.set('#18243d');
  siteM.ground.emissiveIntensity = k * 0.22;
  edgeMat.color.copy(CL(a.edge, b.edge));
  edgeMat.opacity = 0.40 * (1 - 0.5 * k);
  edgeSoftMat.opacity = 0.20 * (1 - 0.5 * k);
  renderer.toneMappingExposure = L(a.exp, b.exp);
  applyScene(curScene, allBakes, allGlassMats, night, comps.shading?.() ?? 0);
  focusRoomNight();
  lightWellGlass.update(0, night, curScene.k, comps.shading?.() ?? 0);
  comps.setNight(night);
  for (const f of ORDER) {
    const Mf = floors[f].M;
    if (Mf.ceiling) Mf.ceiling.emissiveIntensity = 0.30 * (1 - k) + k * 0.05;
  }
  document.body.classList.toggle('night', k > 0.5);
  $('#btnLook')?.classList.toggle('on', k > 0.5);
  $('#freeDay')?.classList.toggle('on', k <= 0.5);
  $('#freeNight')?.classList.toggle('on', k > 0.5);
  markShadows();
  needs = true;
}
function setNight(on, instant = false) {
  lookT = on ? 1 : 0;
  if (instant) { look = lookT; applyLook(look); return; }
  lookFrom = look; lookStart = performance.now();
}

// =====================================================================================================
// 8. 1:1 Klein-Blue Avatar + Floor FOV Vision Fan + Right-Half Waterfall Gallery
// =====================================================================================================
const y0 = LV0.floor + 0.004;
const avatar = createAvatarController(scene, { y0, nightUniforms: floors[f0Key].U, onDirty: () => { markShadows(); needs = true; } });
avatar.setTheme('klein-capsule');
avatar.setRouteVisible(false);

const rippleU = { uT: { value: 9 }, uLife: { value: 1.45 }, uMaxR: { value: 2.0 }, uCol: { value: C('#002FA7') } };
const rippleMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(4.8, 4.8).rotateX(-Math.PI / 2),
  new THREE.ShaderMaterial({
    uniforms: rippleU, transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uT; uniform float uLife; uniform float uMaxR; uniform vec3 uCol; varying vec2 vP;
    void main() {
      if (uT > uLife) discard;
      float ph = uT / uLife, r = length(vP), rr = 0.20 + ph * uMaxR;
      float ring = (1.0 - smoothstep(0.0, 0.075, abs(r - rr))) * (1.0 - ph) * 0.50;
      float fill = 0.065 * (1.0 - smoothstep(0.0, rr, r)) * (1.0 - ph);
      float a = ring + fill; if (a < 0.004) discard;
      gl_FragColor = vec4(uCol, a);
    }`,
  }),
);
rippleMesh.name = 'flows'; rippleMesh.renderOrder = 5;
scene.add(rippleMesh);

const fovU = {
  uVis: { value: 0 }, uDir: { value: new THREE.Vector2(0, -1) },
  uHalfAngle: { value: D2R(33) }, uRadius: { value: 8.4 }, uMaxLat: { value: 99.0 },
  uTime: { value: 0 }, uCol: { value: C('#002FA7') },
};
const fovMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(28, 28).rotateX(-Math.PI / 2),
  new THREE.ShaderMaterial({
    uniforms: fovU, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform float uVis, uHalfAngle, uRadius, uMaxLat, uTime;
      uniform vec2 uDir; uniform vec3 uCol; varying vec2 vP;
      void main() {
        if (uVis < 0.005) discard;
        float R = max(0.35, uRadius * uVis), r = length(vP);
        if (r < 0.24 || r > R + 0.08) discard;
        float fwd = dot(vP, uDir); if (fwd <= 0.0) discard;
        float lat = abs(vP.x * (-uDir.y) + vP.y * uDir.x);
        float ang = acos(clamp(fwd / max(r, 1e-4), -1.0, 1.0));
        float angEdge = 1.0 - smoothstep(uHalfAngle - 0.012, uHalfAngle + 0.006, ang);
        float latEdge = 1.0 - smoothstep(uMaxLat - 0.05, uMaxLat + 0.02, lat);
        float rInner = smoothstep(0.24, 0.42, r), rOuter = 1.0 - smoothstep(R - 0.06, R + 0.02, r);
        float mask = angEdge * latEdge * rInner * rOuter;
        if (mask < 0.002) discard;
        float rn = clamp(r / max(R, 0.01), 0.0, 1.0);
        float fill = mix(0.28, 0.085, pow(rn, 0.68)) * mask;
        float dAngDist = abs(ang - uHalfAngle) * r;
        float rayAng = (1.0 - smoothstep(0.0, 0.048, dAngDist)) * latEdge * rInner * rOuter;
        float rayLat = (uMaxLat < 50.0 ? (1.0 - smoothstep(0.0, 0.048, abs(lat - uMaxLat))) * angEdge * rInner * rOuter : 0.0);
        float rays = max(rayAng, rayLat) * 0.72 * mix(1.0, 0.50, rn);
        float dash = step(0.36, fract((ang * r) * 2.2 - uTime * 0.18));
        float outerArc = (1.0 - smoothstep(0.0, 0.052, abs(r - R))) * angEdge * latEdge * (0.60 * dash + 0.18);
        float ring1 = (1.0 - smoothstep(0.0, 0.036, abs(r - R * 0.42))) * mask * 0.18;
        float ring2 = (1.0 - smoothstep(0.0, 0.036, abs(r - R * 0.74))) * mask * 0.14;
        float a = (fill + rays + outerArc + ring1 + ring2) * smoothstep(0.0, 0.18, uVis);
        if (a < 0.004) discard;
        gl_FragColor = vec4(uCol, clamp(a, 0.0, 0.72));
      }
    `,
  }),
);
fovMesh.name = 'flows'; fovMesh.renderOrder = 4;
scene.add(fovMesh);

function configureVisionFan(sp) {
  if (!sp) return;
  fovMesh.position.set(sp.standPt[0], y0 + 0.020, sp.standPt[1]);
  fovU.uDir.value.set(sp.uGaze[0], sp.uGaze[1]);
  fovU.uHalfAngle.value = D2R(sp.visionFan.halfAngleDeg);
  fovU.uRadius.value = sp.visionFan.radius;
  fovU.uMaxLat.value = sp.visionFan.maxLateral;
  rippleMesh.position.set(sp.standPt[0], y0 + 0.022, sp.standPt[1]);
}

const wallEl = $('#wall'), tintEl = $('#tint'), swBar = $('#swBar'), swCap = $('#swCap');
let COLS = [], NCOL = 0, wallVis = 0, curSpaceIdx = 0;
const WALL = { flow: 1, vel: 0, active: null, hoverRef: null, forcedRef: null, px: -1, py: -1, inside: false };
const activeSpace = () => SPACES[curSpaceIdx] || SPACES[0] || null;

function renderSwatchBar(sp) {
  if (!swBar || !sp) return;
  swBar.innerHTML = sp.swatches.map(s => `<i data-sw="${s.key}" style="width:${s.weight}%;background:${s.color}"></i>`).join('');
  swBar.querySelectorAll('i').forEach(el => {
    el.addEventListener('pointerenter', () => syncSwatch(el.dataset.sw));
    el.addEventListener('pointerleave', () => syncSwatch(WALL.hoverRef?.sw || null));
  });
  syncSwatch(null);
}

function syncSwatch(swKey) {
  const sp = activeSpace();
  if (!swBar || !sp) return;
  const spans = [...swBar.querySelectorAll('i')];
  if (!swKey) {
    swBar.classList.remove('dim'); spans.forEach(s => s.classList.remove('on'));
    if (swCap) swCap.textContent = sp.swatchSummary;
  } else {
    swBar.classList.add('dim'); spans.forEach(s => s.classList.toggle('on', s.dataset.sw === swKey));
    const hit = sp.swatches.find(s => s.key === swKey);
    if (swCap) swCap.textContent = hit?.caption || sp.swatchSummary;
  }
}

function setActiveCard(it) {
  if (WALL.active === it) return;
  if (WALL.active) WALL.active.classList.remove('on');
  WALL.active = it;
  const sp = activeSpace();
  if (it && sp) {
    it.classList.add('on'); wallEl.classList.add('focus');
    WALL.hoverRef = sp.refs.find(r => r.id === it.dataset.id) || null;
  } else {
    wallEl.classList.remove('focus'); WALL.hoverRef = WALL.forcedRef || null;
  }
  syncSwatch(WALL.hoverRef?.sw || null);
  needs = true;
}

function setSpaceGallery(si) {
  if (curSpaceIdx === si && COLS.length) return;
  curSpaceIdx = si;
  WALL.forcedRef = null;
  buildWall(true);
  renderSwatchBar(activeSpace());
}

function buildWall(force = false) {
  const sp = activeSpace();
  const list = sp?.refs || [];
  if (!list.length) { wallEl.innerHTML = ''; COLS = []; return; }
  const maxCols = list.length <= 6 ? 2 : 3;
  const n = Math.min(maxCols, (wallEl.clientWidth || innerWidth * 0.46) < 560 ? 2 : 3);
  if (!force && n === NCOL) return;
  NCOL = n; wallEl.innerHTML = ''; COLS = []; setActiveCard(null);
  const hs = new Array(n).fill(0), lists = [...Array(n)].map(() => []);
  for (const r of list) { let c = 0; for (let i = 1; i < n; i++) if (hs[i] < hs[c] - 0.04) c = i; lists[c].push(r); hs[c] += r.asp + 0.02; }
  lists.forEach((items, c) => {
    if (!items.length) return;
    const col = document.createElement('div'); col.className = 'col';
    const rail = document.createElement('div'); rail.className = 'rail';
    for (let rep = 0; rep < 2; rep++) for (const r of items) {
      const it = document.createElement('div'); it.className = 'it'; it.dataset.id = r.id;
      it.innerHTML = `<img src="${r.src}" alt="" draggable="false" style="aspect-ratio:1/${r.asp}"><span class="kw">${r.kw}</span>`;
      if (rep) it.setAttribute('aria-hidden', 'true');
      rail.appendChild(it);
    }
    col.appendChild(rail); wallEl.appendChild(col);
    for (const im of rail.querySelectorAll('img')) im.decode?.().catch(() => {});
    COLS.push({ col, rail, off: c * 155.0, dir: c % 2 ? 1 : -1, speed: [12.0, 9.2, 10.8][c % 3], setH: 1 });
  });
  requestAnimationFrame(() => { for (const cl of COLS) cl.setH = Math.max(1, cl.rail.scrollHeight / 2); });
}
if (SPACES.length) { buildWall(true); renderSwatchBar(SPACES[0]); }

wallEl.addEventListener('pointermove', e => { WALL.px = e.clientX; WALL.py = e.clientY; WALL.inside = true; WALL.forcedRef = null; });
wallEl.addEventListener('pointerleave', () => { WALL.inside = false; if (!WALL.forcedRef) setActiveCard(null); });
addEventListener('wheel', e => { if (wallVis < 0.5) return; WALL.vel += e.deltaY * (e.deltaMode === 1 ? 16 : 1) * 2.4; }, { passive: true });

const TINT = { w: 0, dim: 0 };
function stepWall(dt, vis) {
  wallVis = vis;
  wallEl.style.visibility = vis > 0.002 ? 'visible' : 'hidden';
  wallEl.style.opacity = vis.toFixed(3);
  if (vis <= 0.002) { if (!WALL.forcedRef) setActiveCard(null); tintEl.style.opacity = '0'; return; }
  COLS.forEach((cl, c) => { const k = sm(clamp01(vis * 1.25 - c * 0.12)); cl.col.style.transform = `translateX(${((1 - k) * 5.5).toFixed(2)}vw)`; cl.col.style.opacity = k.toFixed(3); });
  if (!WALL.forcedRef) {
    let it = null;
    if (WALL.inside && vis > 0.65) { const e = document.elementFromPoint(WALL.px, WALL.py); it = e && e.closest ? e.closest('#wall .it') : null; }
    setActiveCard(it);
  }
  WALL.flow = damp(WALL.flow, WALL.active ? 0 : 1, WALL.active ? 0.45 : 1.2, dt);
  WALL.vel = damp(WALL.vel, 0, 0.42, dt);
  for (const cl of COLS) {
    if (cl.setH <= 1) cl.setH = Math.max(1, cl.rail.scrollHeight / 2);
    cl.off += (cl.dir * cl.speed * WALL.flow * (RECORD ? 0 : 1)) * dt + WALL.vel * dt;
    const y = ((cl.off % cl.setH) + cl.setH) % cl.setH;
    cl.rail.style.transform = `translate3d(0, ${(-y).toFixed(2)}px, 0)`;
  }
  const m = (WALL.hoverRef && vis > 0.5 && night < 0.3) ? WALL.hoverRef.mood : { w: 0, dim: 0 };
  TINT.w = damp(TINT.w, m.w ?? 0, 1.0, dt); TINT.dim = damp(TINT.dim, m.dim ?? 0, 1.2, dt);
  const a = (Math.abs(TINT.w) * 0.065 + TINT.dim * 0.025) * vis;
  if (a > 0.002) {
    const col = TINT.w >= 0 ? 'rgba(255,220,178,1)' : 'rgba(212,232,226,1)';
    tintEl.style.background = `radial-gradient(ellipse 58% 78% at 26% 52%, ${col} 0%, rgba(255,255,255,0) 72%)`;
    tintEl.style.opacity = a.toFixed(3);
  } else tintEl.style.opacity = '0';
}

// =====================================================================================================
// 9. Camera Poses (Auto-Aligned Hero Shots & Over-The-Head Dive)
// =====================================================================================================
function coverFov(baseFov = 44, baseAspect = 16 / 9) {
  const A = innerWidth / Math.max(1, innerHeight);
  if (A <= baseAspect) return baseFov;
  return R2D(2 * Math.atan(tanH(baseFov) * (baseAspect / A)));
}

const ST_EL = 64;
let ST_LAYOUT = { bands: [], z0: bz0, z1: bz1, x1: bx1 + 8 };

function getSpaceHeroPose(si) {
  const A = innerWidth / Math.max(1, innerHeight), wide = A >= 1.15;
  const sp = SPACES[si] || SPACES[0];
  if (!sp) return { T: [CX, 0.45, CZ], h: SPAN * 1.3, az: 12, el: 52, fov: 6, sx: wide ? 0.235 : 0, sy: 0.01 };
  // Auto-compute behind-the-avatar follow azimuth so over-the-head dive NEVER flips wildly!
  const az = sp.heroPose?.az ?? (si === 0 ? lerpAz(10, sp.camAz, 0.25) : sp.camAz);
  const el = sp.heroPose?.el ?? (si === 0 ? 52 : 54);
  const T = sp.heroPose?.target || (si === 0 ? [CX, 0.45, CZ] : [mix(CX, sp.standPt[0], 0.42), 0.45, mix(CZ, sp.standPt[1], 0.42)]);
  const baseSpan = Math.max(18, SPAN * 1.05);
  const h = sp.heroPose?.h || Math.max(baseSpan * 0.9, Math.min(baseSpan * 1.65, (baseSpan * 0.96) / (0.43 * Math.max(1.0, A))));
  return { T, h, az, el, fov: 6, sx: wide ? 0.235 : 0, sy: wide ? 0.01 : 0 };
}

function getSpaceInteriorPose(si) {
  const sp = SPACES[si] || SPACES[0];
  const fov = coverFov(sp?.baseFov || 45, 16 / 9);
  const d = sp?.dist3 || 5;
  return { T: [...(sp?.lookAt || [CX, 1.45, CZ])], h: 2 * d * tanH(fov), az: sp?.camAz || 0, el: sp?.camEl || 0, fov, sx: 0, sy: 0 };
}

function getPose(name, si = 0) {
  const A = innerWidth / Math.max(1, innerHeight);
  if (name === 'planTop') {
    const { H, scale, cxPx, cyPx } = cadMetrics();
    return {
      T: [CX, 0.2, CZ], h: H / scale, az: 0, el: 88.2, fov: 6,
      sx: (0.5 * innerWidth - cxPx) / innerWidth,
      sy: (0.5 * innerHeight - cyPx) / innerHeight,
    };
  }
  if (name === 'solar') {
    const h = Math.max(SPAN * 1.15, Math.min(SPAN * 1.85, (SPAN * 1.28) / (0.60 * Math.max(1.0, A))));
    return { T: [CX, 1.4, CZ], h, az: 16, el: 40, fov: 6, sx: 0, sy: 0.045 };
  }
  if (name === 'storage') {
    const el = ST_EL, x0 = bx0 - 0.8, x1 = ST_LAYOUT.x1 + 1.2;
    const z0 = Math.min(bz0, ST_LAYOUT.z0) - 0.8, z1 = Math.max(bz1, ST_LAYOUT.z1 + 1.6);
    const Wd = x1 - x0, Dp = (z1 - z0) * Math.sin(D2R(el)) + TALL_H * Math.cos(D2R(el));
    const h = Math.max(Wd * 1.14 / A, Dp * 1.36);
    return { T: [(x0 + x1) / 2, 0.6, (z0 + z1) / 2 + 0.2], h, az: 0, el, fov: 6, sx: 0, sy: -0.012 };
  }
  if (name === 'homeHero') {
    const tx = mix(CX, ENTRY_CFG.threshold[0], 0.35), tz = mix(CZ, ENTRY_CFG.threshold[1], 0.35);
    const h = Math.max(SPAN * 0.92, Math.min(SPAN * 1.35, (SPAN * 1.06) / Math.max(0.95, A * 0.62)));
    return { T: [tx, 0.55, tz], h, az: 12, el: 54, fov: 6, sx: 0, sy: 0.01 };
  }
  if (name === 'spaceHero') return getSpaceHeroPose(si);
  if (name === 'spaceInterior') return getSpaceInteriorPose(si);
  return getSpaceInteriorPose(0);
}

let ceilingOn = false, aoInterior = false;
function setCeilingState(on) {
  if (ceilingOn === on) return;
  ceilingOn = on;
  for (const f of ORDER) {
    if (floors[f].ceiling) floors[f].ceiling.visible = on && floors[f].group.visible;
    floors[f].cap.visible = !on && floors[f].group.visible;
  }
  markShadows();
}
function setAoInterior(on) {
  if (aoInterior === on) return;
  aoInterior = on;
  gtao.updateGtaoMaterial(on ? AO_INT : AO_AXO);
}

let growthK = 1;
function setGrowth(g) {
  growthK = clamp01(g);
  const sy = Math.max(0.008, s5(growthK));
  const fl = floors[f0Key];
  fl.group.scale.y = sy;
  fl.cap.position.y = (sy - 1) * (LV0.ceil - LV0.floor);
  fl.cap.visible = !ceilingOn && growthK > 0.15;
  const ck = sm(clamp01((growthK - 0.35) / 0.65));
  for (const f of ORDER) floors[f].M.cut.color.copy(CUT_INK).lerp(POCHE, ck);
  markShadows();
  needs = true;
}

function applyCameraPose(p, headBump = 0) {
  const az = D2R(p.az), el = D2R(p.el);
  const d = p.h / (2 * tanH(p.fov));
  const ex = p.T[0] + Math.sin(az) * Math.cos(el) * d;
  const ey = p.T[1] + Math.sin(el) * d + headBump;
  const ez = p.T[2] + Math.cos(az) * Math.cos(el) * d;
  camera.fov = p.fov;
  camera.aspect = innerWidth / Math.max(1, innerHeight);
  camera.near = p.fov > 20 ? 0.08 : Math.max(0.05, Math.min(10, d * 0.06));
  camera.far = Math.max(240, d * 8);
  if (Math.abs(p.sx || 0) > 1e-4 || Math.abs(p.sy || 0) > 1e-4) {
    camera.setViewOffset(innerWidth, innerHeight, (p.sx || 0) * innerWidth, (p.sy || 0) * innerHeight, innerWidth, innerHeight);
  } else camera.clearViewOffset();
  camera.updateProjectionMatrix();
  camera.up.set(0, 1, 0);
  camera.position.set(ex, ey, ez);
  camera.lookAt(p.T[0], p.T[1], p.T[2]);
  camera.updateMatrixWorld();
  return { ex, ey, ez };
}

function lerpPose(a, b, k) {
  const fov = R2D(2 * Math.atan(Math.exp(mix(Math.log(tanH(a.fov)), Math.log(tanH(b.fov)), k))));
  const h = Math.exp(mix(Math.log(a.h), Math.log(b.h), k));
  return {
    T: [mix(a.T[0], b.T[0], k), mix(a.T[1], b.T[1], k), mix(a.T[2], b.T[2], k)],
    h, az: lerpAz(a.az, b.az, k), el: mix(a.el, b.el, k), fov,
    sx: mix(a.sx || 0, b.sx || 0, k), sy: mix(a.sy || 0, b.sy || 0, k),
  };
}

function evalDivePose(p, si = 0) {
  const A = getSpaceHeroPose(si), B = getSpaceInteriorPose(si);
  const k = s5(clamp01(p)), sxK = s5(clamp01(p / 0.36));
  const fov = R2D(2 * Math.atan(Math.exp(mix(Math.log(tanH(A.fov)), Math.log(tanH(B.fov)), Math.pow(k, 0.72)))));
  const h = Math.exp(mix(Math.log(A.h), Math.log(B.h), Math.pow(k, 0.86)));
  const az = lerpAz(A.az, B.az, Math.pow(k, 0.92));
  const el = mix(A.el, B.el, Math.pow(k, 2.25));
  const kt = Math.pow(k, 1.15);
  const headArc = Math.sin(Math.PI * clamp01((p - 0.70) / 0.30));
  return {
    pose: {
      T: [mix(A.T[0], B.T[0], kt), mix(A.T[1], B.T[1], kt), mix(A.T[2], B.T[2], kt)],
      h, az, el, fov, sx: A.sx * (1 - sxK), sy: A.sy * (1 - sxK),
    },
    headBump: 0.20 * headArc * headArc,
  };
}

// =====================================================================================================
// 10. Storage Parabolic Flight Array + SVG Hairline Overlay
// =====================================================================================================
const KLEIN = C('#002FA7'), ST_WHITE = C('#f2f3f5'), ST_PALE = C('#cdd5ea');
const GROUND_Y = (LV0.slab0 ?? -0.15) + 0.002;
const FLOOR_Y = LV0.floor + 0.003;
const ST_GAP = 0.24, ST_ROWGAP = 0.34, ST_ROW_W = 8.4, ST_X0 = bx1 + 3.6;
const ST_FLY_T = 1.6, ST_SPREAD = 2.4;
const stRnd = (() => { let a = 20251211; return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296); })();
const SG = STOR_GROUPS_CFG.map((g, gi) => ({ ...g, gi, units: STOR.units.filter(u => u.zk === g.id) })).filter(g => g.units.length);
SG.forEach((g, gi) => { g.gi = gi; for (const u of g.units) u.gi = gi; });

ST_LAYOUT = (() => {
  if (!SG.length) return { bands: [], z0: bz0, z1: bz1, x1: bx1 + 4 };
  const cot = 1 / Math.tan(D2R(ST_EL));
  const bands = SG.map(g => {
    const items = [...g.units].sort((A, B) => (B.H - A.H) || (B.L - A.L));
    const rows = []; let row = null;
    for (const u of items) {
      if (!row || row.w + (row.items.length ? ST_GAP : 0) + u.L > ST_ROW_W) { row = { items: [], w: 0, d: 0, h: 0 }; rows.push(row); }
      row.w += (row.items.length ? ST_GAP : 0) + u.L; row.d = Math.max(row.d, u.W); row.h = Math.max(row.h, u.H); row.items.push(u);
    }
    const depth = rows.reduce((s, r) => s + r.d, 0) + ST_ROWGAP * Math.max(0, rows.length - 1);
    return { g, rows, depth, width: Math.max(...rows.map(r => r.w)), backH: rows[0].h };
  });
  const gapAfter = i => i + 1 < bands.length ? bands[i + 1].backH * cot + 2.2 : 0;
  const total = bands.reduce((s, b, i) => s + b.depth + gapAfter(i), 0);
  let z = CZ - total / 2;
  bands.forEach((b, i) => {
    b.x0 = ST_X0; b.x1 = ST_X0 + b.width; b.z0 = z; b.z1 = z + b.depth;
    let rz = z;
    for (const r of b.rows) {
      let x = ST_X0;
      for (const u of r.items) { u.tx = x + u.L / 2; u.tz = rz + u.W / 2; x += u.L + ST_GAP; }
      rz += r.d + ST_ROWGAP;
    }
    b.n = b.g.units.length; b.len = b.g.units.reduce((s, u) => s + u.L, 0); b.vol = b.g.units.reduce((s, u) => s + u.vol, 0);
    z = b.z1 + gapAfter(i);
  });
  return { bands, z0: bands[0].z0, z1: bands[bands.length - 1].z1, x1: Math.max(...bands.map(b => b.x1)) };
})();

const ST = { vis: 0, show: 0, showT: 0, showAt: 0, k: 0, kT: 1, autoAt: 0, hover: -1, hk: SG.map(() => 1), dirty: true, active: false };
const stGroup = new THREE.Group(); stGroup.name = 'storage'; stGroup.visible = false; scene.add(stGroup);
const stBoxGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
{
  const F = [0.78, 0.78, 1.34, 0.6, 1.0, 0.92], col = [];
  for (const f of F) for (let i = 0; i < 4; i++) col.push(f, f, f);
  stBoxGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
}
const stEdgeGeo = new THREE.EdgesGeometry(stBoxGeo);
const stMats = SG.map(() => new THREE.MeshStandardMaterial({ color: KLEIN.clone(), vertexColors: true, roughness: 0.6, metalness: 0.0, envMapIntensity: 0.55 }));
const stEdgeMats = SG.map(() => new THREE.LineBasicMaterial({ color: '#a9bbef', transparent: true, opacity: 0.62, depthWrite: false }));
const stShadowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); g.filter = 'blur(13px)'; g.fillStyle = '#000'; g.fillRect(30, 30, 68, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const stShadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const stMeshes = [];
for (const g of SG) g.units.forEach((u, ii) => {
  const m = new THREE.Mesh(stBoxGeo, stMats[g.gi]);
  m.castShadow = false; m.receiveShadow = false; m.userData.gi = g.gi;
  m.scale.set(u.L + 0.024, u.H + 0.008, u.W + 0.024);
  const e = new THREE.LineSegments(stEdgeGeo, stEdgeMats[g.gi]); e.name = 'edges'; m.add(e);
  const sh = new THREE.Mesh(stShadowGeo, new THREE.MeshBasicMaterial({ map: stShadowTex, color: '#0b1633', transparent: true, opacity: 0, depthWrite: false }));
  sh.name = 'flows'; sh.renderOrder = 2; sh.scale.set(u.L + 0.7, 1, u.W + 0.7);
  stGroup.add(m, sh);
  u.mesh = m; u.sh = sh;
  u.delay = g.gi * 0.46 + ii * 0.065 + stRnd() * 0.2;
  u.arc = 2.4 + stRnd() * 2.2 + u.H * 0.35;
  u.spin = (stRnd() - 0.5) * 1.3;
  u.ra = -u.a; u.rb = Math.round(u.ra / Math.PI) * Math.PI;
  stMeshes.push(m);
});
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const stU = u => ease(clamp01((ST.k * (ST_FLY_T + ST_SPREAD) - u.delay) / ST_FLY_T));

function placeStorage() {
  for (const g of SG) {
    const showK = sm(clamp01(ST.show * 1.5 - g.gi * 0.16));
    stMats[g.gi].color.copy(ST_WHITE).lerp(KLEIN, showK).lerp(ST_PALE, (1 - ST.hk[g.gi]) * 0.82);
    const tr = ST.vis < 0.999;
    if (stMats[g.gi].transparent !== tr) { stMats[g.gi].transparent = tr; stMats[g.gi].needsUpdate = true; }
    stMats[g.gi].opacity = ST.vis;
    stEdgeMats[g.gi].opacity = 0.62 * ST.vis * showK * (0.35 + 0.65 * ST.hk[g.gi]);
    for (const u of g.units) {
      const e = stU(u), lift = Math.sin(Math.PI * e) * u.arc;
      const x = mix(u.x, u.tx, e), z = mix(u.z, u.tz, e), y = mix(FLOOR_Y, GROUND_Y, e);
      u.mesh.position.set(x, y + lift, z);
      u.mesh.rotation.set(0, mix(u.ra, u.rb, e) + u.spin * Math.sin(Math.PI * e), 0);
      u.sh.position.set(x, y + 0.004, z);
      u.sh.rotation.y = u.mesh.rotation.y;
      u.sh.material.opacity = ST.vis * 0.40 * sm(clamp01(e * 3)) * (1 - clamp01(lift / 3.4)) * (0.45 + 0.55 * ST.hk[g.gi]);
    }
  }
  ST.dirty = false;
}
function storageEnter(instant, fly = 1) {
  if (!SG.length) return;
  ST.active = true; stGroup.visible = true;
  if (instant) { ST.vis = 1; ST.show = ST.showT = 1; ST.k = ST.kT = fly; ST.autoAt = 0; }
  else { ST.vis = 0; ST.show = 0; ST.showT = 0; ST.k = 0; ST.kT = 0; ST.showAt = performance.now() + 900; ST.autoAt = performance.now() + 2500; }
  syncStorButtons(); ST.dirty = true; placeStorage();
}
function storageLeave(instant) {
  ST.active = false; ST.autoAt = 0; setStorHover(-1);
  if (instant) { ST.vis = 0; stGroup.visible = false; }
}
function setStorFly(on) { ST.autoAt = 0; ST.kT = on ? 1 : 0; ST.show = ST.showT = 1; syncStorButtons(); needs = true; }
function syncStorButtons() { $('#btnInPlace')?.classList.toggle('on', ST.kT < 0.5); $('#btnArray')?.classList.toggle('on', ST.kT >= 0.5); }
function setStorHover(gi) { if (ST.hover !== gi) { ST.hover = gi; needs = true; } }

function stepStorage(dt) {
  if (!ST.active && ST.vis <= 0.001) { if (stGroup.visible) { stGroup.visible = false; ST.k = 0; } return false; }
  let moving = false;
  const now = performance.now(), vT = ST.active ? 1 : 0;
  if (Math.abs(ST.vis - vT) > 0.001) { ST.vis = vT > ST.vis ? Math.min(1, ST.vis + dt / 0.45) : Math.max(0, ST.vis - dt / 0.5); moving = true; }
  if (ST.showAt && now >= ST.showAt) { ST.showAt = 0; ST.showT = 1; }
  if (ST.show < ST.showT) { ST.show = Math.min(ST.showT, ST.show + dt / 1.1); moving = true; }
  if (ST.autoAt && now >= ST.autoAt) { ST.autoAt = 0; ST.kT = 1; syncStorButtons(); }
  if (Math.abs(ST.k - ST.kT) > 1e-4) {
    const dir = ST.kT > ST.k ? 1 : -1, sp = dir > 0 ? 1 : 1.3;
    ST.k = dir > 0 ? Math.min(ST.kT, ST.k + dt * sp / (ST_FLY_T + ST_SPREAD)) : Math.max(ST.kT, ST.k - dt * sp / (ST_FLY_T + ST_SPREAD));
    moving = true;
  }
  for (let i = 0; i < SG.length; i++) {
    const t = ST.hover < 0 || ST.hover === i ? 1 : 0.2;
    if (Math.abs(ST.hk[i] - t) > 0.002) { ST.hk[i] = damp(ST.hk[i], t, 0.16, dt); moving = true; } else ST.hk[i] = t;
  }
  if (moving || ST.dirty) placeStorage();
  return moving;
}

const stRay = new THREE.Raycaster(), stNdc = new THREE.Vector2(), stPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -GROUND_Y), stHit = new THREE.Vector3();
addEventListener('pointermove', e => {
  if (beat !== BT.STOR || ST.vis < 0.9 || ST.show < 0.9) return;
  if (e.target.closest?.('#stor, #dots')) { setStorHover(-1); return; }
  stNdc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  stRay.setFromCamera(stNdc, camera);
  const hit = stRay.intersectObjects(stMeshes, false)[0];
  let gi = hit ? hit.object.userData.gi : -1;
  if (gi < 0 && ST.k > 0.6 && stRay.ray.intersectPlane(stPlane, stHit)) {
    for (const b of ST_LAYOUT.bands) if (stHit.x > b.x0 - 0.6 && stHit.x < b.x1 + 0.6 && stHit.z > b.z0 - 0.6 && stHit.z < b.z1 + 1.4) gi = b.g.gi;
  }
  setStorHover(gi);
});

const hlEl = $('#hl');
const _pv = new THREE.Vector3();
function proj(x, y, z) {
  _pv.set(x, y, z).project(camera);
  if (_pv.z > 1) return null;
  return [(_pv.x + 1) * 0.5 * innerWidth, (1 - _pv.y) * 0.5 * innerHeight];
}

function storageOverlay() {
  const KL = '#002FA7', arr = sm(clamp01((ST.k - 0.72) / 0.28)) * ST.vis;
  const pt = (x, y, z) => { const p = proj(x, y, z); return p ? `${p[0].toFixed(1)},${p[1].toFixed(1)}` : null; };
  let o = '';
  if (ST.hover >= 0 && SG[ST.hover]) {
    const g = SG[ST.hover], out = clamp01((ST.k - 0.25) / 0.4);
    let cx = 0, cz = 0;
    for (const u of g.units) {
      const c = Math.cos(u.a), sn = Math.sin(u.a), hl = u.L / 2 + 0.03, hw = u.W / 2 + 0.03;
      const cs = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(([a, b]) => pt(u.x + a * c - b * sn, FLOOR_Y + 0.02, u.z + a * sn + b * c));
      if (cs.every(Boolean) && out > 0.01) o += `<polygon points="${cs.join(' ')}" fill="rgba(0,47,167,${(0.12 * out).toFixed(3)})" stroke="${KL}" stroke-width="1.1" stroke-dasharray="4 3" opacity="${(0.95 * out).toFixed(2)}"/>`;
      cx += u.x; cz += u.z;
    }
    cx /= g.units.length; cz /= g.units.length;
    const b = ST_LAYOUT.bands.find(B => B.g.gi === g.gi), a = b && proj(b.x0 - 0.45, GROUND_Y, (b.z0 + b.z1) / 2), c = proj(cx, FLOOR_Y + 0.02, cz);
    if (a && c && arr > 0.01) {
      const mx = (a[0] + c[0]) / 2, my = Math.min(a[1], c[1]) - 60;
      o += `<path d="M${a[0].toFixed(1)},${a[1].toFixed(1)} Q${mx.toFixed(1)},${my.toFixed(1)} ${c[0].toFixed(1)},${c[1].toFixed(1)}" fill="none" stroke="${KL}" stroke-width="1" stroke-dasharray="2 4" opacity="${(0.7 * arr).toFixed(2)}"/>`;
      o += `<circle cx="${c[0].toFixed(1)}" cy="${c[1].toFixed(1)}" r="3.2" fill="${KL}" opacity="${arr.toFixed(2)}"/>`;
      o += `<circle cx="${a[0].toFixed(1)}" cy="${a[1].toFixed(1)}" r="2.4" fill="#fff" stroke="${KL}" stroke-width="1" opacity="${arr.toFixed(2)}"/>`;
    }
  }
  if (arr < 0.01) return o;
  for (const b of ST_LAYOUT.bands) {
    const gi = b.g.gi, on = ST.hover < 0 || ST.hover === gi, pad = 0.32;
    const cs = [[b.x0 - pad, b.z0 - pad], [b.x1 + pad, b.z0 - pad], [b.x1 + pad, b.z1 + pad], [b.x0 - pad, b.z1 + pad]].map(([x, z]) => pt(x, GROUND_Y, z));
    if (!cs.every(Boolean)) continue;
    const op = arr * (on ? 1 : 0.28);
    o += `<polygon points="${cs.join(' ')}" fill="none" stroke="${KL}" stroke-width="${ST.hover === gi ? 1.4 : 0.75}" opacity="${(0.8 * op).toFixed(2)}"/>`;
    const lp = proj(b.x0 - pad, GROUND_Y, b.z1 + pad);
    if (!lp) continue;
    const x = lp[0], y = lp[1] + 17;
    o += `<g opacity="${op.toFixed(2)}">`;
    o += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" fill="${KL}" font-size="11.5" font-weight="600" letter-spacing="0.4">${b.g.name}<tspan dx="6" font-size="8.5" font-weight="400" letter-spacing="0.4" font-family="'SF Mono',ui-monospace,Menlo,monospace" fill="rgba(0,47,167,.62)">${b.g.en || ''}</tspan></text>`;
    o += `<text x="${x.toFixed(1)}" y="${(y + 14).toFixed(1)}" fill="rgba(28,32,38,.66)" font-size="9.5" letter-spacing="0.2" font-family="'SF Mono',ui-monospace,Menlo,monospace">${b.n}件 · ${f1(b.len)} m · ${fmtL(b.vol)} L</text>`;
    o += `</g>`;
  }
  return o;
}

let svgTime = 0, fovVis = 0;
let dive = { on: false, si: 0, dir: 1, t: 0, dur: 2.25, hold: 0.38, plateKey: null, plateFired: false, thenWalkSi: -1 };

function renderHairlines() {
  const klein = night > 0.5 ? '#6b9aff' : '#002FA7';
  let out = '';
  if (beat === BT.SOLAR && growthK > 0.85) {
    const spOrb = proj(sunOrb.position.x, sunOrb.position.y, sunOrb.position.z);
    if (spOrb) {
      out += `<g opacity="0.92"><circle cx="${spOrb[0].toFixed(1)}" cy="${spOrb[1].toFixed(1)}" r="11" fill="none" stroke="#b07a44" stroke-width="0.6" opacity="0.6"/>`;
      out += `<text x="${(spOrb[0] + 15).toFixed(1)}" y="${(spOrb[1] + 3.5).toFixed(1)}" fill="#8a5c2e" font-size="10" font-family="'SF Mono',ui-monospace,Menlo,monospace" letter-spacing="0.3">${fmtHour(solarHour)}</text></g>`;
    }
  }
  if (isSplitBeat(beat) && fovVis > 0.25 && !dive.on) {
    const sp = activeSpace();
    if (sp) {
      const pt2 = proj(sp.visionFan.badgeAnchor[0], y0 + 0.06, sp.visionFan.badgeAnchor[1]);
      if (pt2) {
        const [bx, by] = pt2, cn = sp.name, en = `视野 · ${sp.en}`;
        const op = (sm(clamp01((fovVis - 0.25) / 0.55)) * (WALL.hoverRef ? 0.30 : 0.96)).toFixed(3);
        const bw = Math.max(96, en.length * 6.2 + 20), bh = 32, x0 = bx - bw / 2, yTop = by - bh / 2;
        out += `<g opacity="${op}"><rect x="${x0.toFixed(1)}" y="${yTop.toFixed(1)}" width="${bw}" height="${bh}" rx="2" fill="${night > 0.5 ? 'rgba(20,28,44,0.82)' : 'rgba(255,255,255,0.84)'}" stroke="${klein}" stroke-opacity="0.32" stroke-width="0.9"/>`;
        out += `<rect x="${x0.toFixed(1)}" y="${yTop.toFixed(1)}" width="2.5" height="${bh}" rx="1" fill="${klein}"/>`;
        out += `<text x="${(x0 + 9).toFixed(1)}" y="${(yTop + 14).toFixed(1)}" fill="${klein}" font-size="11.5" font-weight="700" letter-spacing="0.6">${cn}</text>`;
        out += `<text x="${(x0 + 9).toFixed(1)}" y="${(yTop + 25.5).toFixed(1)}" fill="${night > 0.5 ? 'rgba(218,228,248,0.78)' : 'rgba(0,47,167,0.72)'}" font-size="7.8" font-family="'SF Mono',ui-monospace,Menlo,monospace" letter-spacing="0.2">${en}</text></g>`;
      }
    }
  }
  if (isSplitBeat(beat) && wallVis > 0.5 && WALL.hoverRef?.pt) {
    const ref = WALL.hoverRef, sp = proj(...ref.pt);
    if (sp) {
      const [x, y] = sp, pulse = 9 + Math.sin(svgTime * 4.5) * 2.5, lx = x + 22, ly = y - 34;
      out += `<g><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${pulse.toFixed(1)}" fill="none" stroke="${klein}" stroke-width="1" opacity="0.48"/>`;
      out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2" fill="${klein}"/>`;
      out += `<line x1="${(x - 12).toFixed(1)}" y1="${y.toFixed(1)}" x2="${(x - 5).toFixed(1)}" y2="${y.toFixed(1)}" stroke="${klein}" stroke-width="1"/>`;
      out += `<line x1="${(x + 5).toFixed(1)}" y1="${y.toFixed(1)}" x2="${(x + 12).toFixed(1)}" y2="${y.toFixed(1)}" stroke="${klein}" stroke-width="1"/>`;
      out += `<line x1="${x.toFixed(1)}" y1="${(y - 12).toFixed(1)}" x2="${x.toFixed(1)}" y2="${(y - 5).toFixed(1)}" stroke="${klein}" stroke-width="1"/>`;
      out += `<line x1="${x.toFixed(1)}" y1="${(y + 5).toFixed(1)}" x2="${x.toFixed(1)}" y2="${(y + 12).toFixed(1)}" stroke="${klein}" stroke-width="1"/>`;
      out += `<polyline points="${x.toFixed(1)},${y.toFixed(1)} ${lx.toFixed(1)},${ly.toFixed(1)} ${(lx + 14).toFixed(1)},${ly.toFixed(1)}" fill="none" stroke="${klein}" stroke-width="1" opacity="0.82"/>`;
      out += `<text x="${(lx + 18).toFixed(1)}" y="${(ly + 3.5).toFixed(1)}" fill="${night > 0.5 ? '#eef2fa' : '#1f232b'}" font-size="10.5" letter-spacing="0.2">${ref.tag}</text></g>`;
    }
  }
  if (beat === BT.STOR && ST.vis > 0.02) out += storageOverlay();
  hlEl.innerHTML = out;
}

// =====================================================================================================
// 11. Cover Stream-of-Consciousness Reel
// =====================================================================================================
const FILM = (() => {
  const slides = PROPOSAL.cover?.slides || [];
  if (slides.length) return slides.map((s, i) => ({
    src: typeof s === 'string' ? s : s.src,
    m: s.pan || s.m || [i % 2 ? -0.75 : 0.85, i % 3 ? -0.35 : 0.35],
    o: s.pos || s.o || '50% 50%',
  }));
  // Graceful fallback to any available space renders or refs
  const fallback = [];
  for (const sp of SPACES) {
    if (sp.renders?.day) fallback.push({ src: sp.renders.day, m: [0.8, -0.3], o: '50% 50%' });
    for (const r of sp.refs.slice(0, 2)) fallback.push({ src: r.src, m: [-0.7, 0.3], o: '50% 50%' });
  }
  return fallback;
})();
const FILM_HOLD = 4.6, FILM_FADE = 2.0;
const filmPar = $('#filmPar'), coverTitleEl = $('#coverTitle'), coverSloganEl = $('#coverSlogan');
const filmFr = FILM.map(f => {
  const d = document.createElement('div'); d.className = 'fr';
  d.innerHTML = `<img src="${f.src}" alt="" draggable="false" style="object-position:${f.o}">`;
  filmPar.appendChild(d);
  const img = d.firstChild;
  img.decode?.().catch(() => {});
  return { ...f, el: d, img, t0: -1e9 };
});
const COV = { i: -1, tFilm: 0, px: 0, py: 0, tx: 0, ty: 0, on: true, offAt: 0, timers: [], phase: 'title' };
addEventListener('pointermove', e => { COV.tx = e.clientX / innerWidth * 2 - 1; COV.ty = e.clientY / innerHeight * 2 - 1; });

function clearCoverTimers() { for (const id of COV.timers) clearTimeout(id); COV.timers.length = 0; }
function setCoverPhase(phase, instant = false) {
  COV.phase = phase;
  if (instant) { coverTitleEl.style.transition = 'none'; coverSloganEl.style.transition = 'none'; }
  coverTitleEl.classList.remove('show', 'out'); coverSloganEl.classList.remove('show', 'out');
  if (phase === 'title') coverTitleEl.classList.add('show');
  else if (phase === 'slogan') { coverTitleEl.classList.add('out'); coverSloganEl.classList.add('show'); }
  else { coverTitleEl.classList.add('out'); coverSloganEl.classList.add('out'); }
  if (instant) { void coverTitleEl.offsetWidth; coverTitleEl.style.transition = ''; coverSloganEl.style.transition = ''; }
}
function showFilm(i, now, instant = false) {
  if (!filmFr.length) return;
  const idx = ((i % filmFr.length) + filmFr.length) % filmFr.length;
  const prev = filmFr[COV.i];
  if (instant && prev) prev.el.style.transition = 'none';
  if (prev) prev.el.classList.remove('on');
  COV.i = idx;
  const f = filmFr[idx]; f.t0 = now;
  if (instant) f.el.style.transition = 'none';
  f.el.classList.add('on');
  if (instant) { void f.el.offsetWidth; f.el.style.transition = ''; if (prev) prev.el.style.transition = ''; }
}
function enterCoverPhase(phase = 'title', instant = false) {
  clearCoverTimers();
  const now = performance.now() / 1000;
  if (COV.i < 0 && filmFr.length) { showFilm(0, now, true); COV.tFilm = now; }
  if (instant) { setCoverPhase(phase, true); return; }
  if (phase === 'slogan') {
    setCoverPhase('out'); COV.tFilm = now;
    if (filmFr.length) showFilm((COV.i + 1) % filmFr.length, now);
    COV.timers.push(setTimeout(() => { if (beat === BT.COVER) setCoverPhase('slogan'); }, 460));
  } else setCoverPhase('title');
}
function stepCover(dt) {
  const vis = beat === BT.COVER;
  if (!vis && !COV.on) return;
  const now = performance.now() / 1000;
  if (vis && !COV.on) COV.on = true;
  if (!vis) { if (now - COV.offAt > 1.5) COV.on = false; } else COV.offAt = now;
  if (filmFr.length) {
    if (COV.i < 0) { showFilm(0, now, true); COV.tFilm = now; }
    if (vis && !SHOT && now - COV.tFilm > FILM_HOLD) { COV.tFilm = now; showFilm((COV.i + 1) % filmFr.length, now); }
    const life = FILM_HOLD + FILM_FADE + 0.8;
    for (const f of filmFr) if (now - f.t0 < life + 0.2) {
      const u = clamp01((now - f.t0) / life);
      f.img.style.transform = `scale(${(1.03 + 0.065 * u).toFixed(4)}) translate3d(${(f.m[0] * 1.45 * u).toFixed(3)}%, ${(f.m[1] * 1.45 * u).toFixed(3)}%, 0)`;
    }
  }
  COV.px = damp(COV.px, COV.tx, 1.1, dt); COV.py = damp(COV.py, COV.ty, 1.1, dt);
  filmPar.style.transform = `translate3d(${(-COV.px * 6).toFixed(2)}px, ${(-COV.py * 4).toFixed(2)}px, 0)`;
}

// =====================================================================================================
// 12. Digital Twin Explorer + First-Person Auto-Linked Walkthrough
// =====================================================================================================
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enabled = false; orbit.enableDamping = true; orbit.dampingFactor = 0.08;
orbit.screenSpacePanning = true; orbit.minDistance = 2.5; orbit.maxDistance = Math.max(60, SPAN * 3.2);
orbit.maxPolarAngle = Math.PI * 0.488;
orbit.addEventListener('change', () => { if (freeMode) needs = true; });
let freeTour = { on: false, t: 0, phase: -1 };
let freeAnim = { on: false, t: 0, dur: 0.65, p0: new THREE.Vector3(), p1: new THREE.Vector3(), t0: new THREE.Vector3(), t1: new THREE.Vector3() };
orbit.addEventListener('start', () => {
  if (freeMode && freeTour.on) setFreeTour(false);
  if (freeMode && freeAnim.on) freeAnim.on = false;
});

function applyOrbitMouseMode() {
  const pan = freePanMode || spacePanHold;
  orbit.mouseButtons = { LEFT: pan ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  document.body.classList.toggle('pan-mode', pan);
  $('#freeRot')?.classList.toggle('on', !freePanMode);
  $('#freePan')?.classList.toggle('on', freePanMode);
}
const setPanMode = pan => { freePanMode = !!pan; applyOrbitMouseMode(); };
function setAllDoors(open, instant = false) {
  freeDoorsOpen = !!open; comps.setDoors(freeDoorsOpen ? 1 : 0, instant);
  $('#freeDoors')?.classList.toggle('on', freeDoorsOpen); needs = true;
}

// Build continuous collision-free First-Person Tour path (configured or auto-stitched from Entry + Spaces)
const FP_RAW = (PROPOSAL.freeTour?.waypoints && PROPOSAL.freeTour.waypoints.length >= 2)
  ? PROPOSAL.freeTour.waypoints
  : (() => {
      const pts = [ENTRY_CFG.outside, ENTRY_CFG.threshold, ENTRY_CFG.foyer];
      for (const sp of SPACES) { pts.push(...sp.walkWaypoints, sp.standPt); }
      if (pts.length < 2) pts.push([CX, CZ]);
      return pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.08);
    })();
const FP_PTS = smoothPoly(FP_RAW, 0.75, 14);
const FP_CUM = [0];
for (let i = 1; i < FP_PTS.length; i++) FP_CUM.push(FP_CUM[i - 1] + Math.hypot(FP_PTS[i][0] - FP_PTS[i - 1][0], FP_PTS[i][1] - FP_PTS[i - 1][1]));
const FP_TOTAL = FP_CUM[FP_CUM.length - 1] || 1;
const FP_DUR = PROPOSAL.freeTour?.durationSec || Math.max(20, Math.min(48, FP_TOTAL * 1.05));

function sampleFP(u) {
  const s = clamp01(u) * FP_TOTAL;
  let i = 0; while (i < FP_CUM.length - 2 && FP_CUM[i + 1] < s) i++;
  const f = (s - FP_CUM[i]) / Math.max(1e-5, FP_CUM[i + 1] - FP_CUM[i]);
  const x = mix(FP_PTS[i][0], FP_PTS[i + 1][0], f), z = mix(FP_PTS[i][1], FP_PTS[i + 1][1], f);
  const h = Math.atan2(FP_PTS[i + 1][0] - FP_PTS[i][0], FP_PTS[i + 1][1] - FP_PTS[i][1]);
  const trail = FP_PTS.slice(0, i + 1); trail.push([x, z]);
  return { x, z, h, trail };
}

const ALL_TOUR_DOORS = [...new Set([ENTRY_CFG.doorId, ...SPACES.flatMap(s => s.openDoors)].filter(Boolean))];
const FP_PHASES = (PROPOSAL.freeTour?.phases && PROPOSAL.freeTour.phases.length)
  ? PROPOSAL.freeTour.phases
  : [
      { untilSec: FP_DUR * 0.14, night: false, curtains: 0.92, openDoors: [ENTRY_CFG.doorId].filter(Boolean) },
      { untilSec: FP_DUR * 0.38, night: false, curtains: 0.92, openDoors: [] },
      { untilSec: FP_DUR * 0.80, night: true,  curtains: 0.14, openDoors: [...new Set(SPACES.flatMap(s => s.openDoors))] },
      { untilSec: FP_DUR * 1.01, night: false, curtains: 0.92, openDoors: [...new Set(SPACES.flatMap(s => s.openDoors))] },
    ];

function setFreeTour(on) {
  const next = !!on;
  if (freeTour.on === next) return;
  freeTour.on = next;
  $('#freeTour')?.classList.toggle('on', freeTour.on);
  if (freeTour.on) {
    freeAnim.on = false; freeTour.t = 0; freeTour.phase = -1; orbit.enabled = false;
    const sp = sampleFP(0.05);
    avatar.setPose(sp.x, sp.z, sp.h); avatar.setAlpha(1); avatar.setActiveTrail([]);
    camera.fov = 58; camera.aspect = innerWidth / Math.max(1, innerHeight);
    camera.near = 0.08; camera.far = 220; camera.clearViewOffset(); camera.updateProjectionMatrix();
    setCeilingState(true); setAoInterior(true);
    const cam0 = sampleFP(0), look0 = sampleFP(0.11);
    camera.position.set(cam0.x, LV0.floor + 1.82, cam0.z);
    orbit.target.set(mix(sp.x, look0.x, 0.52), LV0.floor + 1.28, mix(sp.z, look0.z, 0.52));
    camera.lookAt(orbit.target); camera.updateMatrixWorld();
  } else {
    setCeilingState(false); setAoInterior(false);
    avatar.setAlpha(0); avatar.setActiveTrail([]); avatar.setBob(0);
    orbit.enabled = freeMode;
    if (freeMode) resetFreeView(true);
  }
  needs = true;
}

function stepFreeTour(dt, snap = false) {
  freeTour.t = (freeTour.t + dt) % FP_DUR;
  const avU = clamp01(0.05 + (freeTour.t / FP_DUR) * 0.95);
  const av = sampleFP(avU), camP = sampleFP(Math.max(0, avU - 1.90 / FP_TOTAL)), lookP = sampleFP(Math.min(1, avU + 3.20 / FP_TOTAL));
  avatar.setPose(av.x, av.z, av.h); avatar.setAlpha(1);
  avatar.setBob(Math.abs(Math.sin(freeTour.t * 7.2)) * 0.022); avatar.setActiveTrail(av.trail);
  const bobCam = Math.sin(freeTour.t * 7.2) * 0.010;
  const desiredPos = new THREE.Vector3(camP.x, LV0.floor + 1.82 + bobCam, camP.z);
  const desiredTgt = new THREE.Vector3(mix(av.x, lookP.x, 0.52), LV0.floor + 1.28, mix(av.z, lookP.z, 0.52));
  if (snap) { camera.position.copy(desiredPos); orbit.target.copy(desiredTgt); }
  else { const k = 1 - Math.exp(-dt * 5.2); camera.position.lerp(desiredPos, k); orbit.target.lerp(desiredTgt, k); }
  camera.lookAt(orbit.target); camera.updateMatrixWorld();

  let ph = FP_PHASES.findIndex(p => freeTour.t <= p.untilSec);
  if (ph < 0) ph = FP_PHASES.length - 1;
  if (ph !== freeTour.phase || snap) {
    freeTour.phase = ph;
    const cfg = FP_PHASES[ph];
    setNight(!!cfg.night, snap);
    const cur = cfg.curtains ?? 0.92;
    comps.setCurtains(cur, snap);
    $('#freeCurtain')?.classList.toggle('on', cur < 0.5);
    const openSet = new Set(cfg.openDoors || []);
    for (const did of ALL_TOUR_DOORS) comps.setDoor(did, openSet.has(did) ? 1 : 0, snap);
  }
}

const compRay = new THREE.Raycaster(), compNdc = new THREE.Vector2();
let downPt = null;
renderer.domElement.addEventListener('pointerdown', e => { if (freeMode && e.button === 0) downPt = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', e => {
  if (!freeMode || !downPt || e.button !== 0) return;
  const dist = Math.hypot(e.clientX - downPt[0], e.clientY - downPt[1]); downPt = null;
  if (dist > 5) return;
  compNdc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  compRay.setFromCamera(compNdc, camera);
  for (const f of ORDER) {
    const root = floors[f]?.comps; if (!root || !floors[f].group.visible) continue;
    for (const h of compRay.intersectObjects(root.children, true)) {
      if (h.object?.userData?.comp) {
        if (freeTour.on) setFreeTour(false);
        comps.toggle(h.object.userData.comp); needs = true; return;
      }
    }
  }
});

function freeDefaultCam() {
  const az = D2R(18), el = D2R(48), dist = Math.max(SPAN * 1.65, 36);
  const tgt = new THREE.Vector3(CX, 0.45, CZ);
  return { pos: new THREE.Vector3(tgt.x + Math.sin(az) * Math.cos(el) * dist, tgt.y + Math.sin(el) * dist, tgt.z + Math.cos(az) * Math.cos(el) * dist), tgt };
}
function resetFreeView(instant = false) {
  if (freeTour.on) setFreeTour(false);
  const { pos, tgt } = freeDefaultCam();
  if (instant) {
    freeAnim.on = false; camera.fov = 26; camera.aspect = innerWidth / Math.max(1, innerHeight);
    camera.near = 0.12; camera.far = Math.max(260, SPAN * 10); camera.clearViewOffset(); camera.updateProjectionMatrix();
    camera.position.copy(pos); orbit.target.copy(tgt); orbit.update(); needs = true; return;
  }
  freeAnim = { on: true, t: 0, dur: 0.65, p0: camera.position.clone(), p1: pos, t0: orbit.target.clone(), t1: tgt }; needs = true;
}
function dollyFree(factor) {
  if (!freeMode) return;
  if (freeTour.on) setFreeTour(false);
  const off = camera.position.clone().sub(orbit.target);
  const nextLen = Math.max(orbit.minDistance, Math.min(orbit.maxDistance, off.length() * factor));
  const p1 = orbit.target.clone().add(off.multiplyScalar(nextLen / Math.max(1e-4, off.length())));
  freeAnim = { on: true, t: 0, dur: 0.34, p0: camera.position.clone(), p1, t0: orbit.target.clone(), t1: orbit.target.clone() }; needs = true;
}
function enterFreeMode() {
  if (freeMode) return;
  freeMode = true; freeReturnBeat = beat; freeTour.on = false;
  camTrans.on = false; dive.on = false; homeSeq.on = false;
  storageLeave(true); solarArcGroup.visible = false; setPlateMode(null, null, true);
  fovVis = 0; fovU.uVis.value = 0; avatar.setAlpha(0); avatar.setActiveTrail([]);
  for (const f of ORDER) { floors[f].group.visible = true; floors[f].cap.visible = true; }
  setAllDoors(true, true); setGrowth(1); setCeilingState(false); setAoInterior(false);
  document.body.classList.add('free-on', 'show-3d', 'hide-cad');
  $('#cover')?.classList.remove('on'); $('#chap').classList.add('on');
  $('#chapN').textContent = '3D'; $('#chapT').textContent = '数字孪生'; $('#chapS').textContent = 'DIGITAL TWIN';
  $('#freeBtnTxt').textContent = '返回提案';
  applyOrbitMouseMode(); orbit.enabled = true; resetFreeView(true); applyLook(look); needs = true;
}
function exitFreeMode() {
  if (!freeMode) return;
  if (freeTour.on) setFreeTour(false);
  freeMode = false; freeAnim.on = false; spacePanHold = false; orbit.enabled = false;
  for (const f of ORDER) if (f !== f0Key) { floors[f].group.visible = false; floors[f].cap.visible = false; if (floors[f].ceiling) floors[f].ceiling.visible = false; }
  document.body.classList.remove('free-on', 'pan-mode');
  $('#freeBtnTxt').textContent = '数字孪生'; $('#freeTour')?.classList.remove('on');
  if (lookT > 0.5 || look > 0.5) setNight(false, true);
  go(freeReturnBeat, { instant: true });
}

// =====================================================================================================
// 13. Universal Dynamic State Machine
// =====================================================================================================
let curPose = getPose('planTop');
let camTrans = { on: false, t: 0, dur: 1.8, from: null, to: null, grow: false };
let homeSeq = { on: false, t: 0, doorOpened: false };
let spaceWalk = { si: 0, p: 0, target: 0, rippleFired: false };
let plateOn = false;

function setPlateMode(activeKey, underKey = null, instant = false) {
  const on = !!activeKey;
  const imgs = Object.values(PLATES);
  if (instant) { plateWrap.style.transition = 'none'; for (const im of imgs) im.style.transition = 'none'; }
  plateOn = on;
  plateWrap.classList.toggle('on', on);
  document.body.classList.toggle('plate-on', on);
  for (const [k, im] of Object.entries(PLATES)) im.classList.toggle('on', k === activeKey || (underKey && k === underKey));
  if (instant) { void plateWrap.offsetWidth; plateWrap.style.transition = ''; for (const im of imgs) im.style.transition = ''; }
}

function setDoorsForSpace(si, openEntry = false, instant = false) {
  const openSet = new Set(si >= 0 && SPACES[si] ? SPACES[si].openDoors : []);
  if (openEntry && ENTRY_CFG.doorId) openSet.add(ENTRY_CFG.doorId);
  for (const did of ALL_TOUR_DOORS) comps.setDoor(did, openSet.has(did) ? 1 : 0, instant);
}

function syncUI(b) {
  const item = BEATS[b];
  dotBtns.forEach(btn => btn.classList.toggle('on', +btn.dataset.b === b));
  const cl = document.body.classList, split = isSplitBeat(b);
  cl.toggle('cover-on', b === BT.COVER);
  cl.toggle('end-on', b === BT.END);
  cl.toggle('split', split);
  cl.toggle('full', isPlateBeat(b));
  cl.toggle('show-3d', b >= BT.SOLAR && b !== BT.END);
  cl.toggle('hide-cad', b === BT.COVER || b >= BT.SOLAR);
  $('#cover').classList.toggle('on', b === BT.COVER);
  $('#ending')?.classList.toggle('on', b === BT.END);
  $('#chap').classList.toggle('on', b >= 1 && b !== BT.END);
  if (item && item.no) { $('#chapN').textContent = item.no; $('#chapT').textContent = item.title; $('#chapS').textContent = item.sub; }
  const lgOn = (b >= BT.STRUCT && b <= BT.CIRC) || b === BT.STOR;
  $('#legend').classList.toggle('on', lgOn);
  document.querySelectorAll('#legend .lg').forEach(el => el.classList.toggle('on', +el.dataset.b === b));
  $('#solar').classList.toggle('on', b === BT.SOLAR);
  $('#stor').classList.toggle('on', b === BT.STOR);
  $('#liv').classList.toggle('on', split);
  if (split) setSpaceGallery(item.spaceIndex);
}

function targetPoseForBeat(b) {
  const item = BEATS[b];
  if (!item || b <= BT.CIRC) return getPose('planTop');
  if (b === BT.SOLAR) return getPose('solar');
  if (b === BT.STOR) return getPose('storage');
  if (b === BT.HOME) return getPose('homeHero');
  if (item.kind === 'space_split') return getPose('spaceHero', item.spaceIndex);
  if (item.kind === 'space_day' || item.kind === 'space_night') return getPose('spaceInterior', item.spaceIndex);
  return getPose('spaceInterior', Math.max(0, SPACES.length - 1));
}

function go(nextBeat, { instant = false, storFly = 1, coverPhase = null } = {}) {
  const prevBeat = beat;
  const b = Math.max(0, Math.min(LAST, nextBeat));
  if (b === prevBeat && !instant && !coverPhase) return;
  beat = b;
  const item = BEATS[b], prevItem = BEATS[prevBeat];
  syncUI(b);
  setCadMode(b <= BT.CIRC ? b : 4);
  if (b === BT.COVER) enterCoverPhase(coverPhase || 'title', instant); else clearCoverTimers();

  dive.on = false; dive.thenWalkSi = -1; dive.plateFired = false; dive.plateKey = null;
  homeSeq.on = false;

  const isDiveIn = !instant && item.kind === 'space_day' && !(prevItem?.kind === 'space_night' && prevItem.spaceIndex === item.spaceIndex);
  const isPullOut = !instant && isPlateBeat(prevBeat) && isSplitBeat(b);

  if (isDiveIn) setPlateMode(null, null, false);
  else if (b !== BT.END) setPlateMode(item.plateKey || null, item.kind === 'space_night' ? item.dayPlateKey : null, instant);

  solarArcGroup.visible = b === BT.SOLAR;
  if (b === BT.STOR) { if (prevBeat !== BT.STOR || instant) storageEnter(instant, storFly); } else storageLeave(instant);
  if (lookT > 0.5 || look > 0.5) setNight(false, instant);
  if (b === BT.HOME || isSplitBeat(b)) { comps.setCurtains(0.92, instant); $('#btnCurtain')?.classList.remove('on'); }

  if (b === BT.END) {
    camTrans.on = false; avatar.setAlpha(0); avatar.setActiveTrail([]);
    fovVis = 0; fovU.uVis.value = 0; stepWall(0, 0); needs = true; return;
  }

  const sp0 = SPACES[0];
  if (b <= BT.STOR) {
    avatar.setAlpha(0); avatar.setActiveTrail([]); setDoorsForSpace(-1, false, instant);
  } else if (b === BT.HOME && sp0) {
    avatar.setAlpha(1); setDoorsForSpace(-1, false, instant);
    if (instant) {
      spaceWalk = { si: 0, p: sp0.foyerU, target: sp0.foyerU, rippleFired: false };
      if (ENTRY_CFG.doorId) comps.setDoor(ENTRY_CFG.doorId, 1, true);
      const s = sp0.sampleWalk(sp0.foyerU); avatar.setPose(s.x, s.z, s.h); avatar.setActiveTrail(s.trail);
    } else {
      spaceWalk = { si: 0, p: 0, target: sp0.foyerU, rippleFired: false };
      homeSeq = { on: true, t: 0, doorOpened: false };
      if (ENTRY_CFG.doorId) comps.setDoor(ENTRY_CFG.doorId, 0, true);
      const s = sp0.sampleWalk(0); avatar.setPose(s.x, s.z, s.h); avatar.setActiveTrail([]);
    }
  } else if (item.spaceIndex !== undefined) {
    const si = item.spaceIndex, sp = SPACES[si];
    configureVisionFan(sp);
    if (item.kind === 'space_split') {
      const walkFromHome = si === 0 && !instant && prevBeat === BT.HOME;
      const walkFromPrev = si > 0 && !instant && prevBeat < b && !isPullOut;
      const p0 = walkFromHome ? Math.max(0.02, Math.min(sp.foyerU, spaceWalk.p || sp.foyerU)) : (walkFromPrev ? 0 : 1);
      spaceWalk = { si, p: p0, target: isPullOut && prevItem.spaceIndex !== si ? 0 : 1, rippleFired: !(walkFromHome || walkFromPrev) };
      const s = sp.sampleWalk(p0);
      avatar.setPose(s.x, s.z, s.h);
      avatar.setActiveTrail(walkFromPrev ? [] : s.trail);
      avatar.setAlpha(isPullOut ? 0 : 1);
      setDoorsForSpace(si, walkFromHome, instant);
    } else {
      spaceWalk = { si, p: 1, target: 1, rippleFired: true };
      const s = sp.sampleWalk(1);
      avatar.setPose(s.x, s.z, s.h);
      avatar.setActiveTrail(isDiveIn ? s.trail : []);
      avatar.setAlpha(isDiveIn ? 1 : 0);
      setDoorsForSpace(si, false, true);
    }
  }

  if (b === BT.SOLAR) applySolarState(); else if (instant) applyLook(look);

  const toPose = targetPoseForBeat(b);
  if (instant) {
    camTrans.on = false; curPose = toPose;
    const inInt = isPlateBeat(b), split = isSplitBeat(b);
    setGrowth(b <= BT.CIRC ? 0.01 : 1);
    setCeilingState(inInt); setAoInterior(inInt); applyCameraPose(curPose, 0);
    stepWall(0, split ? 1 : 0); fovVis = split ? 1 : 0; fovU.uVis.value = fovVis;
  } else if (b <= BT.CIRC) {
    camTrans.on = false; curPose = getPose('planTop'); setGrowth(0.01); setCeilingState(false); setAoInterior(false); applyCameraPose(curPose, 0);
    fovVis = 0; fovU.uVis.value = 0;
  } else if (isDiveIn) {
    camTrans.on = false; setGrowth(1);
    dive = { on: true, si: item.spaceIndex, dir: 1, t: 0, dur: 2.25, hold: 0.38, plateKey: item.plateKey, plateFired: false, thenWalkSi: -1 };
    const { pose, headBump } = evalDivePose(0, item.spaceIndex);
    curPose = pose; setCeilingState(false); setAoInterior(false); applyCameraPose(curPose, headBump);
  } else if (isPullOut) {
    camTrans.on = false; setGrowth(1);
    const fromSi = prevItem.spaceIndex, toSi = item.spaceIndex;
    dive = { on: true, si: fromSi, dir: -1, t: 0, dur: 1.40, hold: 0, plateKey: null, plateFired: false, thenWalkSi: toSi !== fromSi ? toSi : -1 };
    const { pose, headBump } = evalDivePose(1, fromSi);
    curPose = pose; setCeilingState(true); setAoInterior(true); applyCameraPose(curPose, headBump);
  } else if (isPlateBeat(b)) {
    camTrans.on = false; curPose = toPose; setGrowth(1);
    setCeilingState(true); setAoInterior(true); applyCameraPose(curPose, 0);
    fovVis = 0; fovU.uVis.value = 0;
  } else {
    const doGrow = prevBeat <= BT.CIRC;
    if (doGrow) { curPose = getPose('planTop'); setGrowth(0.01); applyCameraPose(curPose, 0); } else setGrowth(1);
    camTrans = {
      on: true, t: 0, dur: doGrow ? 2.6 : (isSplitBeat(b) ? 2.25 : 1.5),
      from: { ...curPose, T: [...curPose.T] }, to: toPose, grow: doGrow,
    };
  }
  needs = true;
}

const advanceStep = () => {
  if (beat === BT.COVER) { if (COV.phase === 'title') enterCoverPhase('slogan'); else go(BT.STRUCT); return; }
  if (beat < LAST) go(beat + 1);
};
const retreatStep = () => {
  if (beat === BT.COVER) { if (COV.phase === 'slogan') enterCoverPhase('title'); return; }
  if (beat === BT.STRUCT) { go(BT.COVER, { coverPhase: 'slogan' }); return; }
  if (beat > 0) go(beat - 1);
};

dotBtns.forEach(btn => btn.addEventListener('click', e => { e.stopPropagation(); go(+btn.dataset.b); }));
$('#btnLook')?.addEventListener('click', e => { e.stopPropagation(); setNight(lookT < 0.5); });
$('#btnCurtain')?.addEventListener('click', e => {
  e.stopPropagation();
  const next = comps.curtainsOpen > 0.5 ? 0.12 : 0.92;
  comps.setCurtains(next, false);
  $('#btnCurtain').classList.toggle('on', next < 0.5);
  $('#freeCurtain')?.classList.toggle('on', next < 0.5);
  needs = true;
});
$('#btnInPlace')?.addEventListener('click', e => { e.stopPropagation(); setStorFly(false); });
$('#btnArray')?.addEventListener('click', e => { e.stopPropagation(); setStorFly(true); });

$('#endRestart')?.addEventListener('click', e => { e.stopPropagation(); go(BT.COVER, { coverPhase: 'title' }); });
$('#endTwin')?.addEventListener('click', e => { e.stopPropagation(); enterFreeMode(); });
$('#freeBtn')?.addEventListener('click', e => { e.stopPropagation(); if (freeMode) exitFreeMode(); else enterFreeMode(); });
$('#freeRot')?.addEventListener('click', e => { e.stopPropagation(); setPanMode(false); });
$('#freePan')?.addEventListener('click', e => { e.stopPropagation(); setPanMode(true); });
$('#freeDay')?.addEventListener('click', e => { e.stopPropagation(); if (freeTour.on) setFreeTour(false); setNight(false); });
$('#freeNight')?.addEventListener('click', e => { e.stopPropagation(); if (freeTour.on) setFreeTour(false); setNight(true); });
$('#freeDoors')?.addEventListener('click', e => { e.stopPropagation(); if (freeTour.on) setFreeTour(false); setAllDoors(!freeDoorsOpen, false); });
$('#freeCurtain')?.addEventListener('click', e => {
  e.stopPropagation(); if (freeTour.on) setFreeTour(false);
  const next = comps.curtainsOpen > 0.5 ? 0.12 : 0.92;
  comps.setCurtains(next, false); $('#freeCurtain').classList.toggle('on', next < 0.5); $('#btnCurtain')?.classList.toggle('on', next < 0.5); needs = true;
});
$('#freeTour')?.addEventListener('click', e => { e.stopPropagation(); setFreeTour(!freeTour.on); });
$('#freeZoomIn')?.addEventListener('click', e => { e.stopPropagation(); dollyFree(0.74); });
$('#freeZoomOut')?.addEventListener('click', e => { e.stopPropagation(); dollyFree(1.35); });
$('#freeReset')?.addEventListener('click', e => { e.stopPropagation(); resetFreeView(false); });

addEventListener('keyup', e => { if (e.key === ' ' && spacePanHold) { spacePanHold = false; if (freeMode) applyOrbitMouseMode(); } });
addEventListener('click', e => {
  if (freeMode || beat === BT.END || EXPORT_BASE) return;
  if (e.target.closest('#dots, #solar, #liv, #wall, #stor, #freeBtn, #freeHud, #ending')) return;
  advanceStep();
});
let wheelAcc = 0, wheelLock = 0;
addEventListener('wheel', e => {
  if (freeMode || EXPORT_BASE) return;
  if (e.target.closest?.('#wall') && wallVis > 0.5) return;
  const now = performance.now(); if (now < wheelLock) return;
  wheelAcc += e.deltaY * (e.deltaMode === 1 ? 16 : 1);
  if (Math.abs(wheelAcc) > 90) { const dir = Math.sign(wheelAcc); wheelAcc = 0; wheelLock = now + 900; if (dir > 0) advanceStep(); else retreatStep(); }
}, { passive: true });

addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  const k = e.key;
  if (freeMode) {
    if (k === 'Escape') { e.preventDefault(); exitFreeMode(); }
    else if (k === ' ' && !spacePanHold) { e.preventDefault(); spacePanHold = true; applyOrbitMouseMode(); }
    else if (k === '+' || k === '=') { e.preventDefault(); dollyFree(0.78); }
    else if (k === '-' || k === '_') { e.preventDefault(); dollyFree(1.28); }
    else if (k.toLowerCase() === 'r') { e.preventDefault(); resetFreeView(false); }
    else if (k.toLowerCase() === 'n') { if (freeTour.on) setFreeTour(false); setNight(lookT < 0.5); }
    else if (k.toLowerCase() === 'c') $('#freeCurtain')?.click();
    else if (k.toLowerCase() === 'd') $('#freeDoors')?.click();
    else if (k.toLowerCase() === 'p') setFreeTour(!freeTour.on);
    return;
  }
  if (k === 'ArrowRight' || k === 'ArrowDown' || k === ' ' || k === 'Enter' || k === 'PageDown') { e.preventDefault(); advanceStep(); }
  else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'Backspace' || k === 'PageUp') { e.preventDefault(); retreatStep(); }
  else if (k === 'Home') go(0, { coverPhase: 'title' });
  else if (k === 'End') go(LAST);
  else if (k.toLowerCase() === 'n') setNight(lookT < 0.5);
  else if (k.toLowerCase() === 'c') $('#btnCurtain')?.click();
  else if (k.toLowerCase() === 'f' && beat === BT.STOR) setStorFly(ST.kT < 0.5);
});

// =====================================================================================================
// 14. Main Animation Loop
// =====================================================================================================
function step(dt) {
  let moving = false;
  svgTime += dt;
  stepCover(dt);

  if (Math.abs(look - lookT) > 0.001) {
    const t = clamp01((performance.now() - lookStart) / 1200);
    look = mix(lookFrom, lookT, sm(t)); if (t >= 1) look = lookT;
    applyLook(look); moving = true;
  }

  if (freeMode) {
    if (freeTour.on) { stepFreeTour(dt); if (avatar.step(dt)) moving = true; moving = true; }
    else {
      if (freeAnim.on) {
        freeAnim.t = Math.min(1, freeAnim.t + dt / freeAnim.dur);
        const k = s5(freeAnim.t);
        camera.position.lerpVectors(freeAnim.p0, freeAnim.p1, k);
        orbit.target.lerpVectors(freeAnim.t0, freeAnim.t1, k);
        if (freeAnim.t >= 1) freeAnim.on = false;
        moving = true;
      }
      orbit.update();
    }
    if (comps.step(dt)) { moving = true; shadowDirty = Math.max(shadowDirty, 2); if (night > 0.01) { applyScene(curScene, allBakes, allGlassMats, night, comps.shading()); focusRoomNight(); } }
    if (lightWellGlass.update(dt, night, curScene.k, comps.shading())) moving = true;
    if (shadowDirty > 0) { renderer.shadowMap.needsUpdate = true; shadowDirty--; needs = true; }
    if (moving) { needs = true; idleUntil = performance.now() + 350; }
    if (needs || performance.now() < idleUntil) { composer.render(); needs = false; }
    return;
  }

  if (dive.on) {
    dive.t += dt;
    const rawP = clamp01(dive.t / dive.dur), p = dive.dir > 0 ? rawP : (1 - rawP);
    const { pose, headBump } = evalDivePose(p, dive.si);
    curPose = pose;
    const { ey } = applyCameraPose(curPose, headBump);
    setCeilingState(ey < LV0.ceil - 0.08);
    setAoInterior(p > 0.65);
    avatar.setAlpha(1 - sm(clamp01((p - 0.44) / 0.34)));
    if (dive.dir > 0 && p > 0.78) avatar.setActiveTrail([]);
    if (dive.dir > 0) {
      if (!dive.plateFired && dive.t >= dive.dur + dive.hold) {
        dive.plateFired = true; dive.on = false;
        if (dive.plateKey) setPlateMode(dive.plateKey, null, false);
      }
    } else if (dive.t >= dive.dur) {
      dive.on = false; setCeilingState(false); setAoInterior(false); avatar.setAlpha(1);
      if (dive.thenWalkSi >= 0 && isSplitBeat(beat)) {
        const toSi = dive.thenWalkSi; dive.thenWalkSi = -1;
        spaceWalk = { si: toSi, p: 0, target: 1, rippleFired: false };
        setDoorsForSpace(toSi, false, false);
        camTrans = { on: true, t: 0, dur: 2.45, from: { ...curPose, T: [...curPose.T] }, to: getPose('spaceHero', toSi), grow: false };
      }
    }
    moving = true;
  } else if (camTrans.on) {
    camTrans.t = Math.min(1, camTrans.t + dt / camTrans.dur);
    const k = camTrans.grow ? s5(clamp01((camTrans.t - 0.26) / 0.74)) : s5(camTrans.t);
    curPose = lerpPose(camTrans.from, camTrans.to, k);
    if (camTrans.grow) setGrowth(clamp01(camTrans.t / 0.62));
    setCeilingState(false); setAoInterior(false); applyCameraPose(curPose, 0);
    if (camTrans.t >= 1) { camTrans.on = false; if (camTrans.grow) setGrowth(1); }
    moving = true;
  }

  if (stepStorage(dt)) moving = true;

  if (beat === BT.SOLAR && solarPlaying && !camTrans.on && !RECORD && night < 0.1) {
    solarHour += dt * 0.55; if (solarHour > 16.9) solarHour = AX_H0;
    applySolarState(); moving = true;
  }

  const sp0 = SPACES[0];
  if (beat === BT.HOME && homeSeq.on && sp0) {
    homeSeq.t += dt;
    if (!homeSeq.doorOpened && homeSeq.t >= 0.55) {
      homeSeq.doorOpened = true;
      if (ENTRY_CFG.doorId) comps.setDoor(ENTRY_CFG.doorId, 1, false);
    }
    if (homeSeq.t >= 1.15 && spaceWalk.p < sp0.foyerU) {
      const k = clamp01((homeSeq.t - 1.15) / 1.45);
      spaceWalk.p = sp0.foyerU * s5(k);
      const s = sp0.sampleWalk(spaceWalk.p);
      avatar.setPose(s.x, s.z, s.h);
      avatar.setBob(Math.abs(Math.sin(k * Math.PI * 6)) * 0.024 * (1 - clamp01((k - 0.85) / 0.15)));
      avatar.setActiveTrail(s.trail);
      if (k >= 1) { avatar.setBob(0); homeSeq.on = false; }
    }
    moving = true;
  }

  if (isSplitBeat(beat) && !dive.on && spaceWalk.p < spaceWalk.target) {
    const sp = SPACES[spaceWalk.si];
    if (sp) {
      spaceWalk.p = Math.min(spaceWalk.target, spaceWalk.p + dt / 2.35);
      const u = spaceWalk.si === 0 ? spaceWalk.p : s5(spaceWalk.p);
      const s = sp.sampleWalk(u);
      avatar.setPose(s.x, s.z, s.h);
      avatar.setBob(Math.abs(Math.sin(spaceWalk.p * Math.PI * 8)) * 0.024 * (1 - clamp01((spaceWalk.p - 0.86) / 0.14)));
      avatar.setActiveTrail(s.trail);
      if (spaceWalk.si === 0 && spaceWalk.p > sp.foyerU + 0.14 && ENTRY_CFG.doorId && !sp.openDoors.includes(ENTRY_CFG.doorId)) {
        comps.setDoor(ENTRY_CFG.doorId, 0, false);
      }
      if (spaceWalk.p >= 1) {
        avatar.setBob(0);
        if (!spaceWalk.rippleFired) { spaceWalk.rippleFired = true; rippleU.uT.value = 0; }
      }
      moving = true;
    }
  }

  const wTarget = dive.on ? 0 : (isSplitBeat(beat)
    ? (spaceWalk.p < 1 ? sm(clamp01((spaceWalk.p - 0.15) / 0.65)) : 1) : 0);
  const nextW = damp(wallVis, wTarget, 0.15, dt);
  stepWall(dt, Math.abs(nextW - wTarget) < 0.004 ? wTarget : nextW);

  const fovTarget = !dive.on && isSplitBeat(beat) && spaceWalk.p > 0.78 ? 1 : 0;
  const nextFov = damp(fovVis, fovTarget, 0.22, dt);
  fovVis = Math.abs(nextFov - fovTarget) < 0.004 ? fovTarget : nextFov;
  fovU.uVis.value = fovVis; fovU.uTime.value = svgTime;
  if (fovVis > 0.008) moving = true;

  if (rippleU.uT.value < rippleU.uLife.value) { rippleU.uT.value += dt; moving = true; }
  if (comps.step(dt)) { moving = true; shadowDirty = Math.max(shadowDirty, 2); if (night > 0.01) { applyScene(curScene, allBakes, allGlassMats, night, comps.shading()); focusRoomNight(); } }
  if (lightWellGlass.update(dt, night, curScene.k, comps.shading())) moving = true;
  if (avatar.step(dt)) moving = true;
  if (beat === BT.SOLAR || fovVis > 0.05 || (WALL.hoverRef && wallVis > 0.5)) renderHairlines();

  if (shadowDirty > 0) { renderer.shadowMap.needsUpdate = true; shadowDirty--; needs = true; }
  if (moving) { needs = true; idleUntil = performance.now() + 350; }
  if (beat === BT.COVER && !moving && !needs) return;
  if (needs || performance.now() < idleUntil) { composer.render(); renderHairlines(); needs = false; }
}

// =====================================================================================================
// 15. Boot, Populate Metadata & Expose Deterministic QA / Export API (`window.__lp`)
// =====================================================================================================
applyLook(Q.get('night') === '1' ? 1 : 0);
renderCadSvg();

const projName = PROPOSAL.meta?.name || '空间提案';
const projSlogan = PROPOSAL.meta?.slogan || '让光成为第一种材料，让秩序安放日常';
const areaSqm = PROPOSAL.meta?.areaSqm || Math.round(SLAB_AREA);
coverTitleEl.textContent = projName;
coverSloganEl.textContent = projSlogan;
$('#endName').textContent = projName;
$('#endMeta').textContent = `${SITE_GEO.city}　${areaSqm} m²　${Math.abs(SITE_GEO.lat).toFixed(2)}° ${SITE_GEO.lat >= 0 ? 'N' : 'S'}`;
document.title = `${projName} · ${SITE_GEO.city.replace(/\s*·\s*/g, '')}`;

{
  const pubPct = Math.round(PUB_AREA / SLAB_AREA * 100);
  $('#lgPubLabel').textContent = ZONE_CFG.publicLabel;
  $('#lgPriLabel').textContent = ZONE_CFG.privateLabel;
  $('#lgPub').textContent = `${pubPct}% · ${f1(PUB_AREA)}m²`;
  $('#lgPri').textContent = `${100 - pubPct}% · ${f1(SLAB_AREA - PUB_AREA)}m²`;
  if (PRIMARY_GLASS) $('#lgGlass').textContent = `${fmtMM(PRIMARY_GLASS.L)}mm`;
  else $('#lgGlassWrap').style.display = 'none';
  $('#lgSize').textContent = `${fmtMM(bx1 - bx0)}×${fmtMM(bz1 - bz0)}`;
  $('#lgFurn').textContent = `${(FL0.furniture || []).length}件`;
  $('#lgRooms').textContent = `${FLOOR_LABELS.length}间`;
  $('#lgStor').textContent = `${STOR.n}组 · ${f1(STOR.len)}m · ${f1(STOR.area)}m² · ${(STOR.area / SLAB_AREA * 100).toFixed(1)}%`;
  $('#lgVol').textContent = `${fmtL(STOR.vol)}L`;
}

// Lock exact 1:1 white-model eye-level base camera for Nano Banana 3 export (`?exportBase=<spaceId>`)
function lockExportBase(spaceId) {
  const sp = SPACES.find(s => s.id === spaceId) || SPACES[+spaceId] || SPACES[0];
  if (!sp) return false;
  document.body.className = 'show-3d hide-cad record ready';
  $('#chap').classList.remove('on'); $('#legend').classList.remove('on');
  $('#solar').classList.remove('on'); $('#stor').classList.remove('on');
  $('#liv').classList.remove('on'); $('#cover').classList.remove('on'); $('#ending').classList.remove('on');
  setPlateMode(null, null, true);
  stepWall(0, 0);
  avatar.setAlpha(0); avatar.setActiveTrail([]);
  fovVis = 0; fovU.uVis.value = 0;
  setNight(false, true);
  comps.setCurtains(0.92, true);
  setDoorsForSpace(sp.idx, false, true);
  setGrowth(1);
  setCeilingState(true);
  setAoInterior(true);
  curPose = getPose('spaceInterior', sp.idx);
  applyCameraPose(curPose, 0);
  hlEl.innerHTML = '';
  renderer.shadowMap.needsUpdate = true;
  composer.render();
  return true;
}

window.__lp = {
  beats: BEATS,
  spaces: SPACES,
  go, advanceStep, retreatStep, setNight,
  lockExportBase,
  setFreeMode(on) { if (on) enterFreeMode(); else exitFreeMode(); },
  setFreeTour,
  seekFreeTour(tSec) { if (freeTour.on) { freeTour.t = Math.max(0, tSec - 0.016); stepFreeTour(0.016, true); renderer.shadowMap.needsUpdate = true; composer.render(); } },
  setSolar(season = 'winter', hour = 11.5) {
    solarPlaying = false; solarSeason = season; solarHour = hour;
    document.querySelectorAll('.seasons button').forEach(x => x.classList.toggle('on', x.dataset.season === season));
    rebuildSolarArc(); applySolarState(); renderer.shadowMap.needsUpdate = true; composer.render(); renderHairlines();
  },
  storage({ fly = null, hover = null } = {}) {
    if (fly !== null) { ST.k = ST.kT = fly; ST.autoAt = 0; ST.show = ST.showT = 1; syncStorButtons(); }
    if (hover !== null) { setStorHover(hover); for (let i = 0; i < SG.length; i++) ST.hk[i] = hover < 0 || hover === i ? 1 : 0.2; }
    placeStorage(); composer.render(); renderHairlines();
  },
  seek({ beat: b = 0, coverPhase = 'title', storFly = 1, storHover = -1, season = null, hour = null, diveMid = null } = {}) {
    solarPlaying = false; clearCoverTimers();
    go(b, { instant: true, storFly, coverPhase });
    if (diveMid !== null && BEATS[b]?.kind === 'space_day') {
      const si = BEATS[b].spaceIndex;
      setPlateMode(null, null, true);
      const { pose, headBump } = evalDivePose(diveMid, si);
      curPose = pose;
      const { ey } = applyCameraPose(curPose, headBump);
      setCeilingState(ey < LV0.ceil - 0.08); setAoInterior(diveMid > 0.65);
      avatar.setAlpha(1 - sm(clamp01((diveMid - 0.44) / 0.34)));
    }
    if (season !== null || hour !== null) this.setSolar(season || solarSeason, hour ?? solarHour);
    if (b === BT.STOR) this.storage({ fly: storFly, hover: storHover });
    renderer.shadowMap.needsUpdate = true; composer.render(); renderHairlines();
  },
  getState: () => ({ beat, totalBeats: BEATS.length, coverPhase: COV.phase, solarSeason, solarHour, growthK, plateOn, night, freeMode }),
};

if (EXPORT_BASE) {
  lockExportBase(EXPORT_BASE);
  window.__ready = true;
} else {
  const initBeat = Q.has('beat') ? +Q.get('beat') : 0;
  go(initBeat, { instant: true, coverPhase: 'title' });
  if (initBeat === BT.COVER) { showFilm(0, performance.now() / 1000, true); setCoverPhase('title', true); }
  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); gtao.setSize(innerWidth, innerHeight);
    renderCadSvg(); buildWall(false);
    for (const cl of COLS) cl.setH = Math.max(1, cl.rail.scrollHeight / 2);
    if (freeMode) { camera.aspect = innerWidth / Math.max(1, innerHeight); camera.updateProjectionMatrix(); orbit.update(); }
    else { curPose = targetPoseForBeat(beat); applyCameraPose(curPose, 0); }
    renderHairlines(); needs = true;
  });
  document.body.classList.add('ready');
  window.__ready = true;
  let last = performance.now();
  function loop(now) { requestAnimationFrame(loop); step(Math.min(0.05, (now - last) / 1000)); last = now; }
  requestAnimationFrame(loop);
}
