#!/usr/bin/env node
// =====================================================================================================
// audit_white_model.mjs — Stage 1 White Model Quality Doctor & Spatial Inventory Extractor
// Catches "bizarre / irrational" beginner white-model defects BEFORE proposal setup or rendering,
// outputs `debug/space_inventory.json` (safe room centers, door IDs, suggested eye-level cameras),
// and generates a plain-Chinese repair prompt for `cad-to-3d` when defects are found.
//
// Usage: node scripts/audit_white_model.mjs <projectDirOrWhiteJson>
// =====================================================================================================
import fs from 'node:fs';
import path from 'node:path';

const arg = process.argv[2] || '.';
const whitePath = arg.endsWith('.json') ? path.resolve(arg) : path.resolve(arg, 'data/white.json');
const projectDir = arg.endsWith('.json') ? path.resolve(path.dirname(arg), '..') : path.resolve(arg);

if (!fs.existsSync(whitePath)) {
  console.error(`❌ 找不到白模数据文件：${whitePath}`);
  console.error('请确认用户是否已通过 Wangtielong/cad-to-3d 生成白模目录（内含 data/white.json）。');
  process.exit(2);
}

const data = JSON.parse(fs.readFileSync(whitePath, 'utf8'));
const floors = Object.keys(data.floors || {});
if (!floors.length) {
  console.error('❌ white.json 中没有任何楼层数据 (floors 为空)！');
  process.exit(2);
}

const ORDER = floors.sort((a, b) => (data.levels?.[a]?.floor ?? 0) - (data.levels?.[b]?.floor ?? 0));
const f0Key = ORDER[0];
const FL = data.floors[f0Key];
const LV = data.levels?.[f0Key] || { floor: 0, ceil: 3.0 };

const polyArea = p => {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s / 2);
};

function pointInPoly(px, pz, P) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, zi] = P[i], [xj, zj] = P[j];
    if ((zi > pz) !== (zj > pz) && px < (xj - xi) * (pz - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
}

function pointToSegDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  if (l2 < 1e-9) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

const blockers = [];
const warnings = [];
const repairTips = [];

// 1. Bounds & Slab Area & Ceiling Height
let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
for (const P of [...(FL.slab || []), ...(FL.walls || [])]) {
  for (const [x, z] of P) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z); }
}
const spanX = +(bx1 - bx0).toFixed(2), spanZ = +(bz1 - bz0).toFixed(2);
const slabArea = +((FL.slab || []).reduce((s, p) => s + polyArea(p), 0)).toFixed(1);
const wallArea = +((FL.walls || []).reduce((s, p) => s + polyArea(p), 0)).toFixed(1);
const clearH = +((LV.ceil ?? 3) - (LV.floor ?? 0)).toFixed(2);

if (!FL.slab || !FL.slab.length || slabArea < 12) {
  blockers.push(`楼板面积异常（当前 ${slabArea} m²）：可能 CAD 比例尺 s 标定错了（毫米没转成米，或框选漏了主体）。`);
  repairTips.push('核对 data/cal.json 的比例尺 s（世界坐标单位必须是米），重新生成楼板 slab。');
} else if (slabArea > 2500) {
  warnings.push(`单层楼板面积高达 ${slabArea} m²（外框 ${spanX}×${spanZ} m）：请跟业主确认是否为超大商业/展厅，还是 CAD 单位比例放大了 10 倍/1000 倍。`);
}

if (clearH < 2.25 || clearH > 5.2) {
  warnings.push(`层高不太合常理（当前 ${clearH} m）：常规住宅层高一般在 2.7m ~ 3.6m 之间，过矮会导致人视角镜头压顶穿模，过高会导致门洞和柜体比例失调。`);
  repairTips.push(`将 data/cal.json 中 ${f0Key} 的层高调整为真实层高（如 2.9m ~ 3.1m）。`);
}

// 2. Solid Wall Mass Check (classic beginner mistake: bathroom/kitchen fixtures merged into wall layer)
const giantWalls = (FL.walls || []).filter(p => polyArea(p) > Math.max(6.5, slabArea * 0.14));
if (giantWalls.length || (slabArea > 0 && wallArea / slabArea > 0.34)) {
  blockers.push(`检测到疑似「房间被填成实心墙块」（墙体总占面比高达 ${(wallArea / Math.max(1, slabArea) * 100).toFixed(1)}%，发现 ${giantWalls.length} 块超大实心体块）。这通常是因为卫生间洁具或厨房柜体和墙画在了同一图层，栅格闭运算把整间房糊死了。`);
  repairTips.push('在 cal.json 的 roles 中把洁具、柜体图层从墙体层分离出去，重新跑 build_data.mjs，消除实心死块。');
}

// 3. Room Labels Check
const labels = (data.labels || []).filter(l => (l.f || f0Key) === f0Key && Array.isArray(l.p));
if (!labels.length) {
  blockers.push('白模缺少房间名称标签 (data/white.json 的 labels[] 为空)：无法在平面分析页展示功能房间，也无法自动为收纳柜按房间归类。');
  repairTips.push('在 white.json 的 labels[] 中补齐所有功能房间名称与中心坐标 p:[x,z]（如门厅、客厅、餐厅、厨房、走廊、主卧、次卧、卫生间）。');
} else if (labels.length < 3) {
  warnings.push(`仅标记了 ${labels.length} 个房间名称（${labels.map(l => l.n).join('、')}），平面分析可能显得空洞，建议补齐全部房间标签。`);
}

// 4. Doors & Entry Door Check
const doors = FL.doors || [];
const doorSummary = [];
const entryCandidates = [];

if (!doors.length) {
  blockers.push('全屋没有任何门体数据 (doors[] 为空)！小人无法推门入户，房间之间也会是封死的实墙或空洞。');
  repairTips.push('运行 cad-to-3d 的 doors_from_cad.mjs 提取全部平开门、双开门与移门，确保每个房间门洞都有门。');
} else {
  const slabBoundarySegs = [];
  for (const P of FL.slab || []) for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length];
    slabBoundarySegs.push([a[0], a[1], b[0], b[1]]);
  }
  for (const d of doors) {
    let cx = 0, cz = 0, width = 0;
    if (d.kind === 'double' && d.hinge && d.other) {
      cx = (d.hinge[0] + d.other[0]) / 2; cz = (d.hinge[1] + d.other[1]) / 2;
      width = Math.hypot(d.other[0] - d.hinge[0], d.other[1] - d.hinge[1]);
    } else if (d.kind === 'swing' && d.hinge && d.jamb) {
      cx = (d.hinge[0] + d.jamb[0]) / 2; cz = (d.hinge[1] + d.jamb[1]) / 2;
      width = Math.hypot(d.jamb[0] - d.hinge[0], d.jamb[1] - d.hinge[1]);
    } else if (d.from && d.to) {
      cx = (d.from[0] + d.to[0]) / 2; cz = (d.from[1] + d.to[1]) / 2;
      width = Math.hypot(d.to[0] - d.from[0], d.to[1] - d.from[1]);
    }
    const dh = d.h ?? 2.2;
    if (width > 0 && (width < 0.55 || (d.kind === 'swing' && width > 1.48))) {
      warnings.push(`门 [${d.id || '未命名'}] (${d.kind}) 宽度为 ${width.toFixed(2)}m，不符合常规室内门尺度（单扇通常 0.70~1.10m），请确认是否把弧形家具误判成了门。`);
    }
    if (dh > clearH - 0.02) {
      warnings.push(`门 [${d.id || '未命名'}] 高度 ${dh}m 超过或贴死层高 ${clearH}m，顶面容易穿模。`);
    }
    let minBoundaryDist = Infinity;
    for (const [ax, az, bx, bz] of slabBoundarySegs) {
      minBoundaryDist = Math.min(minBoundaryDist, pointToSegDist(cx, cz, ax, az, bx, bz));
    }
    // Nearest room label
    let nearRoom = '', nearDist = Infinity;
    for (const l of labels) {
      const dist = Math.hypot(cx - l.p[0], cz - l.p[1]);
      if (dist < nearDist) { nearDist = dist; nearRoom = l.n; }
    }
    const isEntryCand = (minBoundaryDist < 0.85 || /门厅|玄关|入户/.test(nearRoom)) && (d.kind === 'swing' || d.kind === 'double');
    const info = { id: d.id || '', kind: d.kind, center: [+cx.toFixed(2), +cz.toFixed(2)], width: +width.toFixed(2), nearRoom, boundaryDist: +minBoundaryDist.toFixed(2) };
    doorSummary.push(info);
    if (isEntryCand) entryCandidates.push(info);
  }
  if (!entryCandidates.length) {
    warnings.push('未能自动在外墙边界或玄关附近识别出明确的入户门（swing/double），请在追问时与用户确认哪一扇是入户大门。');
  }
}

// 5. Windows / Glazing & Daylight Check
const glassList = FL.glass || [];
const winList = FL.windows || [];
if (!glassList.length && !winList.length) {
  blockers.push('全屋没有任何窗户或落地玻璃 (windows[] 与 glass[] 均为空)！这会导致「05 日照分析」阳光根本照不进室内，且人视角全是封闭白墙。');
  repairTips.push('检查 CAD 窗层映射，补齐外墙窗户 windows[]（带窗台）与阳台落地玻璃 glass[]。');
} else if (glassList.length > 4 && winList.length === 0) {
  warnings.push(`全屋共 ${glassList.length} 处玻璃全部建成了通高落地玻璃 (glass[])、0 扇带窗台普通窗 (windows[])：请跟用户核对卧室/厨卫是否真为通高落地窗，避免丢了窗台导致生图比例失真。`);
}

// Fake floating curtains check
const allOpenSegs = [
  ...glassList.map(g => [g[0], g[1], g[2], g[3]]),
  ...winList.map(w => [w.a[0], w.a[1], w.b[0], w.b[1]]),
];
for (const c of FL.curtains || []) {
  if (!c.a || !c.b) continue;
  const mx = (c.a[0] + c.b[0]) / 2, mz = (c.a[1] + c.b[1]) / 2;
  let minD = Infinity;
  for (const [ax, az, bx, bz] of allOpenSegs) minD = Math.min(minD, pointToSegDist(mx, mz, ax, az, bx, bz));
  if (minD > 1.1) {
    warnings.push(`检测到悬空/贴实墙的「假窗帘」（中心 [${mx.toFixed(2)}, ${mz.toFixed(2)}]，距离最近的窗户超过 ${minD.toFixed(1)}m），人视角生图会出现实墙挂窗帘的怪象。`);
    repairTips.push('清理 curtains[] 中背后没有真窗的窗帘。');
  }
}

// 6. Furniture & Storage Sanity + Overlap / Wall-Penetration Check
const furn = FL.furniture || [];
const STOR_TYPES = new Set(['tall', 'low', 'media', 'console', 'island', 'displayCabinet', 'vanity', 'kitchenCooktop', 'kitchenSink']);
const storCount = furn.filter(f => STOR_TYPES.has(f[0])).length;

if (furn.length < 5) {
  warnings.push(`全屋家具仅有 ${furn.length} 件，近乎空壳毛坯房：人视角俯冲后缺少沙发、床、餐桌等体块锚点，Nano Banana 3 生图会自由发挥导致多机位软装对不上。`);
  repairTips.push('按 CAD 家具图层补齐核心家具与通顶高柜体块。');
}
if (storCount === 0) {
  warnings.push('全屋收纳柜体数量为 0（未识别到 tall/low/console/vanity/island 等类型）：「06 收纳系统」将没有蓝色柜体飞出！');
  repairTips.push('将 CAD 中画了交叉线 X 的衣柜/储物柜建成 tall，电视柜/餐边柜建成 low/media/console。');
}

// Irrational furniture dimensions
const SIZE_RULES = {
  bed: [1.1, 2.8, 0.9, 2.6, '床'],
  toilet: [0.45, 0.95, 0.30, 0.70, '马桶'],
  sofa: [1.1, 5.5, 0.65, 1.8, '沙发'],
  sectional: [1.6, 6.0, 0.8, 3.2, '转角沙发'],
};
const solidBoxes = [];
furn.forEach((f, idx) => {
  const [t, x, z, L, Wd, a = 0] = f;
  const rule = SIZE_RULES[t];
  if (rule) {
    const big = Math.max(L, Wd), small = Math.min(L, Wd);
    if (big < rule[0] || big > rule[1] || small < rule[2] || small > rule[3]) {
      warnings.push(`第 ${idx + 1} 号家具「${rule[4]} (${t})」尺寸异常 (${L.toFixed(2)}×${Wd.toFixed(2)}m，坐标 [${x.toFixed(2)}, ${z.toFixed(2)}])，可能框选错了图块。`);
    }
  }
  if (!/rug|coffee|night|chair|seat/i.test(t)) {
    const c = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a));
    const ex = (L * c + Wd * sn) / 2, ez = (L * sn + Wd * c) / 2;
    solidBoxes.push({ idx, t, x, z, box: [x - ex, z - ez, x + ex, z + ez] });
  }
  // Furniture center trapped deep inside solid wall polygon?
  for (const W of FL.walls || []) {
    if (pointInPoly(x, z, W)) {
      warnings.push(`家具 [${t}] (坐标 [${x.toFixed(2)}, ${z.toFixed(2)}]) 的中心点嵌在实心墙体内部，画面会出现严重穿墙！`);
      break;
    }
  }
});

// Major furniture heavy overlap check
let overlapCount = 0;
for (let i = 0; i < solidBoxes.length; i++) {
  for (let j = i + 1; j < solidBoxes.length; j++) {
    const A = solidBoxes[i], B = solidBoxes[j];
    const ox = Math.min(A.box[2], B.box[2]) - Math.max(A.box[0], B.box[0]);
    const oz = Math.min(A.box[3], B.box[3]) - Math.max(A.box[1], B.box[1]);
    if (ox > 0.32 && oz > 0.32) {
      const areaO = ox * oz;
      const minA = Math.min((A.box[2] - A.box[0]) * (A.box[3] - A.box[1]), (B.box[2] - B.box[0]) * (B.box[3] - B.box[1]));
      if (areaO / Math.max(0.1, minA) > 0.42 && overlapCount < 5) {
        overlapCount++;
        warnings.push(`大件家具穿模重叠：[${A.t}] 与 [${B.t}] 在坐标 [${((A.x + B.x) / 2).toFixed(2)}, ${((A.z + B.z) / 2).toFixed(2)}] 处重叠超过 40%。`);
      }
    }
  }
}

// 7. Build Space Inventory & Safe Suggested Camera Candidates for Weak Models!
const wallSegs = [];
for (const P of FL.walls || []) for (let i = 0; i < P.length; i++) {
  const a = P[i], b = P[(i + 1) % P.length];
  wallSegs.push([a[0], a[1], b[0], b[1]]);
}
function rayWallDist(x, z, dx, dz, max = 14) {
  let best = max;
  for (const [ax, az, bx, bz] of wallSegs) {
    const ex = bx - ax, ez = bz - az, det = -dx * ez + ex * dz;
    if (Math.abs(det) < 1e-9) continue;
    const t = (-(ax - x) * ez + ex * (az - z)) / det, u = (dx * (az - z) - dz * (ax - x)) / det;
    if (t > 0.05 && u >= 0 && u <= 1 && t < best) best = t;
  }
  return best;
}
function isClearSpot(px, pz) {
  const inSlab = (FL.slab || []).some(P => pointInPoly(px, pz, P));
  if (!inSlab) return false;
  if ((FL.walls || []).some(W => pointInPoly(px, pz, W))) return false;
  for (const [ax, az, bx, bz] of wallSegs) if (pointToSegDist(px, pz, ax, az, bx, bz) < 0.32) return false;
  for (const b of solidBoxes) {
    if (b.t === 'tall' && px > b.box[0] - 0.15 && px < b.box[2] + 0.15 && pz > b.box[1] - 0.15 && pz < b.box[3] + 0.15) return false;
  }
  return true;
}

const roomInventory = labels.map(Lb => {
  const [rx, rz] = Lb.p;
  const dN = rayWallDist(rx, rz, 0, -1), dS = rayWallDist(rx, rz, 0, 1);
  const dW = rayWallDist(rx, rz, -1, 0), dE = rayWallDist(rx, rz, 1, 0);
  const estSpan = [+(dW + dE).toFixed(2), +(dN + dS).toFixed(2)];
  const nearFurn = furn
    .map((f, fi) => ({ idx: fi, type: f[0], pos: [+f[1].toFixed(2), +f[2].toFixed(2)], size: [+f[3].toFixed(2), +f[4].toFixed(2)], d: Math.hypot(f[1] - rx, f[2] - rz) }))
    .filter(x => x.d < Math.max(4.5, Math.max(estSpan[0], estSpan[1]) * 0.65))
    .sort((a, b) => a.d - b.d)
    .slice(0, 12);
  const nearDoors = doorSummary
    .map(d => ({ ...d, dist: +Math.hypot(d.center[0] - rx, d.center[1] - rz).toFixed(2) }))
    .filter(d => d.dist < Math.max(5.5, Math.max(estSpan[0], estSpan[1]) * 0.75))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 4);

  // Compute a safe back-to-corner camera candidate looking across the longest clear diagonal / toward glazing!
  const cands = [];
  for (let ang = 0; ang < Math.PI * 2; ang += Math.PI / 8) {
    const ux = Math.cos(ang), uz = Math.sin(ang);
    const backD = Math.min(rayWallDist(rx, rz, -ux, -uz) - 0.55, 4.2);
    const fwdD = rayWallDist(rx, rz, ux, uz);
    if (backD < 0.3 || fwdD < 1.8) continue;
    const ex = rx - ux * backD, ez = rz - uz * backD;
    if (!isClearSpot(ex, ez)) continue;
    // Bonus if looking toward a glass/window segment
    const lx = rx + ux * Math.min(fwdD * 0.72, 4.8), lz = rz + uz * Math.min(fwdD * 0.72, 4.8);
    let glassBonus = 0;
    for (const [ax, az, bx, bz] of allOpenSegs) {
      if (pointToSegDist(rx + ux * fwdD, rz + uz * fwdD, ax, az, bx, bz) < 1.2) glassBonus = 2.5;
    }
    cands.push({
      score: backD + fwdD + glassBonus,
      eye: [+ex.toFixed(2), +(LV.floor + 1.48).toFixed(2), +ez.toFixed(2)],
      lookAt: [+lx.toFixed(2), +(LV.floor + 1.42).toFixed(2), +lz.toFixed(2)],
      fov: Math.min(estSpan[0], estSpan[1]) < 2.4 ? 48 : 44,
    });
  }
  cands.sort((a, b) => b.score - a.score);

  return {
    name: Lb.n,
    center: [+rx.toFixed(2), +rz.toFixed(2)],
    approxRoomSpanM: estSpan,
    nearbyDoors: nearDoors,
    nearbyFurniture: nearFurn.map(({ type, pos, size }) => ({ type, pos, size })),
    suggestedCamera: cands[0] ? { eye: cands[0].eye, lookAt: cands[0].lookAt, fov: cands[0].fov } : null,
  };
});

// Determine primary glazing orientation guess
let longestGlass = null;
for (const [ax, az, bx, bz] of allOpenSegs) {
  const L = Math.hypot(bx - ax, bz - az);
  if (!longestGlass || L > longestGlass.lengthM) {
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    const horiz = Math.abs(az - bz) <= Math.abs(ax - bx);
    const edge = horiz ? (mz < (bz0 + bz1) / 2 ? '-Z (图纸上方)' : '+Z (图纸下方)') : (mx < (bx0 + bx1) / 2 ? '-X (图纸左侧)' : '+X (图纸右侧)');
    longestGlass = { lengthM: +L.toFixed(2), edge, code: edge.slice(0, 2) };
  }
}

const healthGrade = blockers.length ? 'BLOCKER (存在严重白模缺陷，必须先告知用户回炉优化！)'
  : warnings.length >= 4 ? 'WARN_HEAVY (白模存在多处不合常理细节，必须逐条请用户确认是否先修白模)'
  : warnings.length ? 'PASS_WITH_WARN (白模整体可用，有少量细节需顺口向用户核实)'
  : 'EXCELLENT (白模结构、门窗、家具与收纳体块非常扎实，可直接推进提案！)';

const inventory = {
  healthGrade,
  floorKey: f0Key,
  allFloors: ORDER,
  slabAreaSqm: slabArea,
  clearHeightM: clearH,
  bounds: { x0: +bx0.toFixed(2), x1: +bx1.toFixed(2), z0: +bz0.toFixed(2), z1: +bz1.toFixed(2), spanX, spanZ },
  counts: {
    rooms: labels.length,
    doors: doors.length,
    glassRuns: glassList.length,
    windows: winList.length,
    furnitureTotal: furn.length,
    storageCabinets: storCount,
  },
  primaryGlazingGuess: longestGlass,
  entryDoorCandidates: entryCandidates,
  allDoors: doorSummary,
  rooms: roomInventory,
  blockers,
  warnings,
  cadTo3dRepairPrompt: (blockers.length || repairTips.length)
    ? `请使用 cad-to-3d-white-model Skill 对当前白模做定向优化修复：\n${repairTips.map((t, i) => `${i + 1}. ${t}`).join('\n')}\n修完后请重新跑 validate_white.mjs、cad_check.mjs 与 capture.mjs 截图给我确认。`
    : null,
};

const debugDir = path.join(projectDir, 'debug');
fs.mkdirSync(debugDir, { recursive: true });
const outFile = path.join(debugDir, 'space_inventory.json');
fs.writeFileSync(outFile, JSON.stringify(inventory, null, 2));

console.log('=== Loong Proposal · Stage 1 白模质量体检与空间拓扑盘点 ===');
console.log(`体检评级 : ${healthGrade}`);
console.log(`主展示层 : ${f0Key}（面积约 ${slabArea} m² · 外框 ${spanX}×${spanZ} m · 净层高 ${clearH} m）`);
console.log(`构件统计 : 功能房间 ${labels.length} 间 | 门 ${doors.length} 扇 | 落地玻璃 ${glassList.length} 段 + 窗 ${winList.length} 扇 | 家具 ${furn.length} 件（含收纳柜 ${storCount} 组）`);
if (longestGlass) console.log(`主采光面 : 位于 ${longestGlass.edge}，最大连续窗长 ${longestGlass.lengthM} m`);
if (entryCandidates.length) console.log(`疑似入户门: ${entryCandidates.map(e => `${e.id} (${e.kind}, 靠近${e.nearRoom || '外边界'}, 坐标[${e.center}])`).join(' | ')}`);
console.log(`房间清单 : ${roomInventory.map(r => r.name).join(' · ') || '(无)'}`);

if (blockers.length) {
  console.log('\n🛑 [严重不合常理问题 · BLOCKER —— 必须停下并建议用户先优化白模！]');
  blockers.forEach((b, i) => console.log(`  ${i + 1}. ${b}`));
}
if (warnings.length) {
  console.log('\n⚠️ [白模细节隐患 · WARN —— 请用大白话告知用户并确认是否需要回炉微调]');
  warnings.forEach((w, i) => console.log(`  ${i + 1}. ${w}`));
}
if (inventory.cadTo3dRepairPrompt) {
  console.log('\n📋 [可提供给小白一键复制回 cad-to-3d 的白模修复指令]：\n----------------------------------------');
  console.log(inventory.cadTo3dRepairPrompt);
  console.log('----------------------------------------');
}
console.log(`\n✅ 空间安全坐标与候选机位清单已写入：${outFile}`);
console.log('（弱模型严禁手猜房间坐标、门 ID 和机位！编写 proposal.json 时必须直接引用 debug/space_inventory.json 中的真实数值！）');
if (blockers.length) process.exit(3);
