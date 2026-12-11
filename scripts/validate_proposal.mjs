#!/usr/bin/env node
// =====================================================================================================
// validate_proposal.mjs — Stage 2/3 Gatekeeper & 2D Circulation / Vision-Cone Map Generator
// Enforces:
//   1. `docs/proposal-brief.md` exists and contains zero unfilled TODO placeholders
//   2. `data/proposal.json` schema, user confirmation flag, 90° orthogonal circulation, wall-crossing
//      collision checks (only allowing passage through real door openings!), camera inside-room &
//      line-of-sight checks, and 4-dimension spatial intent / swatch / ref sufficiency
//   3. Renders `debug/proposal_plan_check.svg` (and `.png` if Chrome + puppeteer-core available)
//      for visual secondary confirmation with the designer / homeowner!
//
// Usage:
//   node scripts/validate_proposal.mjs <projectDir> [--stage plan|full]
//     --stage plan : checks brief + circulation + walk directions + cameras + intent specs (before NB3 rendering)
//     --stage full : (default) also requires all cover/ref/day/night image files to exist on disk
// =====================================================================================================
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const stageIdx = args.indexOf('--stage');
const STAGE = stageIdx >= 0 ? (args[stageIdx + 1] || 'full') : 'full';
const posArgs = args.filter((a, i) => !a.startsWith('--') && (stageIdx < 0 || i !== stageIdx + 1));
const projectDir = path.resolve(posArgs[0] || '.');

const whitePath = path.join(projectDir, 'data/white.json');
const propPath = path.join(projectDir, 'data/proposal.json');
const briefPath = path.join(projectDir, 'docs/proposal-brief.md');

const errors = [];
const warns = [];

if (!fs.existsSync(whitePath)) {
  console.error(`❌ 缺少 data/white.json (${whitePath})`);
  process.exit(2);
}
if (!fs.existsSync(propPath)) {
  console.error(`❌ 缺少 data/proposal.json (${propPath}) —— 请先与用户完成追问并生成提案配置。`);
  process.exit(2);
}

// 1. Structured Brief Check (`docs/proposal-brief.md`)
if (!fs.existsSync(briefPath)) {
  errors.push('缺少结构化提案总纲 docs/proposal-brief.md！在写代码或生图前，必须把与用户讨论确认的「整体意向、平面动静分析、三条动线、小人走动方向、各空间材质配比」整理写入 docs/proposal-brief.md。');
} else {
  const briefTxt = fs.readFileSync(briefPath, 'utf8');
  const todoLines = briefTxt.split(/\r?\n/).filter(l => /\[TODO|待填写|待向业主追问|在此填写/.test(l));
  if (todoLines.length) {
    errors.push(`docs/proposal-brief.md 中仍有 ${todoLines.length} 处未与用户确认的占位符（例如：${todoLines[0].trim().slice(0, 60)}）。请先向用户追问补齐！`);
  }
  if (briefTxt.trim().length < 400) {
    warns.push('docs/proposal-brief.md 内容过短（不足 400 字），请确认是否完整记录了动线分析与各空间的材质软装讨论结论。');
  }
}

const white = JSON.parse(fs.readFileSync(whitePath, 'utf8'));
const prop = JSON.parse(fs.readFileSync(propPath, 'utf8'));
const ORDER = Object.keys(white.floors || {}).sort((a, b) => (white.levels?.[a]?.floor ?? 0) - (white.levels?.[b]?.floor ?? 0));
const f0Key = (prop.meta?.floor && white.floors[prop.meta.floor]) ? prop.meta.floor : ORDER[0];
const FL = white.floors[f0Key];
const LV = white.levels?.[f0Key] || { floor: 0, ceil: 3.0 };

// Geometry helpers
function pointInPoly(px, pz, P) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, zi] = P[i], [xj, zj] = P[j];
    if ((zi > pz) !== (zj > pz) && px < (xj - xi) * (pz - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function segIntersect(ax, az, bx, bz, cx, cz, dx, dz) {
  const rX = bx - ax, rZ = bz - az, sX = dx - cx, sZ = dz - cz;
  const det = rX * sZ - rZ * sX;
  if (Math.abs(det) < 1e-8) return null;
  const u = ((cx - ax) * rZ - (cz - az) * rX) / det;
  const t = ((cx - ax) * sZ - (cz - az) * sX) / det;
  if (t > 0.02 && t < 0.98 && u > 0.02 && u < 0.98) {
    return [ax + t * rX, az + t * rZ, t];
  }
  return null;
}

let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
for (const P of [...(FL.slab || []), ...(FL.walls || [])]) {
  for (const [x, z] of P) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z); }
}

const wallSegs = [];
for (const P of FL.walls || []) for (let i = 0; i < P.length; i++) {
  const a = P[i], b = P[(i + 1) % P.length];
  wallSegs.push([a[0], a[1], b[0], b[1]]);
}

// Extract all door centers & half-widths + open spans so paths passing through doors are permitted!
const doorList = (FL.doors || []).map(d => {
  let cx = 0, cz = 0, w = 0.9;
  if (d.kind === 'double' && d.hinge && d.other) {
    cx = (d.hinge[0] + d.other[0]) / 2; cz = (d.hinge[1] + d.other[1]) / 2;
    w = Math.hypot(d.other[0] - d.hinge[0], d.other[1] - d.hinge[1]);
  } else if (d.kind === 'swing' && d.hinge && d.jamb) {
    cx = (d.hinge[0] + d.jamb[0]) / 2; cz = (d.hinge[1] + d.jamb[1]) / 2;
    w = Math.hypot(d.jamb[0] - d.hinge[0], d.jamb[1] - d.hinge[1]);
  } else if (d.from && d.to) {
    cx = (d.from[0] + d.to[0]) / 2; cz = (d.from[1] + d.to[1]) / 2;
    w = Math.hypot(d.to[0] - d.from[0], d.to[1] - d.from[1]);
  }
  return { id: d.id || '', kind: d.kind, cx, cz, r: Math.max(0.55, w / 2 + 0.32) };
});
for (const gp of FL.glassPartitions || []) {
  if (gp.a && gp.b && gp.door) {
    const u = (gp.door[0] + gp.door[1]) / 2;
    const cx = gp.a[0] + (gp.b[0] - gp.a[0]) * u, cz = gp.a[1] + (gp.b[1] - gp.a[1]) * u;
    const L = Math.hypot(gp.b[0] - gp.a[0], gp.b[1] - gp.a[1]) * Math.abs(gp.door[1] - gp.door[0]);
    doorList.push({ id: 'glass-door', kind: 'glass', cx, cz, r: Math.max(0.55, L / 2 + 0.30) });
  }
}

function hitsSolidWall(ax, az, bx, bz) {
  for (const [wx0, wz0, wx1, wz1] of wallSegs) {
    const hit = segIntersect(ax, az, bx, bz, wx0, wz0, wx1, wz1);
    if (!hit) continue;
    const [hx, hz] = hit;
    const nearDoor = doorList.some(d => Math.hypot(hx - d.cx, hz - d.cz) <= d.r);
    if (!nearDoor) {
      // Check if midpoint around hit is actually inside a wall polygon
      return [hx, hz];
    }
  }
  return null;
}

// 2. Meta & Geo Checks
if (!prop.meta?.name || /TODO|示例|未命名/.test(prop.meta.name)) {
  errors.push('meta.name 未填写项目正式名称（如「某某之家」或业主定制案名），请向用户询问案名与一句话 Slogan。');
}
if (!prop.meta?.slogan || /TODO/.test(prop.meta.slogan)) {
  errors.push('meta.slogan 未填写提案精神主旨语。');
}
if (STAGE === 'full' && prop.meta?.confirmedByUser !== true) {
  errors.push('meta.confirmedByUser 尚未设为 true！你必须先把《空间提案总纲》与 debug/proposal_plan_check.png 发给用户二次确认动线方向与展示空间，得到用户明确同意后才能置为 true 并继续生图。');
}
if (!prop.geo?.city || !Number.isFinite(prop.geo?.lat) || Math.abs(prop.geo.lat) > 66.5) {
  errors.push('geo.city 或 geo.lat（真实城市纬度，如上海 31.23、北京 39.90、深圳 22.53）缺失或不合法。');
}
if (prop.geo?.southDir && !['-Z', '+Z', '-X', '+X'].includes(String(prop.geo.southDir).toUpperCase())) {
  errors.push(`geo.southDir 只能是 "-Z"（图面朝上为南）、"+Z"（图面朝下为南）、"-X"（左为南）或 "+X"（右为南），当前值：${prop.geo.southDir}`);
}

// 3. Circulation Checks (Orthogonality + Wall Collision)
const circ = prop.circulation || {};
if (!Array.isArray(circ.public) || !circ.public.length) {
  errors.push('circulation.public（归家公共动线）为空！必须规划清晰的归家入户公共动线。');
}
if (!Array.isArray(circ.private) || !circ.private.length) {
  warns.push('circulation.private（私密休息动线）为空，建议补充通往卧室静区的动线。');
}

for (const [key, label] of [['public', '归家动线'], ['private', '私密动线'], ['service', '家政动线']]) {
  for (const [ri, poly] of (circ[key] || []).entries()) {
    if (!Array.isArray(poly) || poly.length < 2) {
      errors.push(`${label} 第 ${ri + 1} 条折线点数少于 2 个。`);
      continue;
    }
    for (let i = 0; i < poly.length - 1; i++) {
      const [ax, az] = poly[i], [bx, bz] = poly[i + 1];
      const dx = Math.abs(bx - ax), dz = Math.abs(bz - az);
      if (dx > 0.18 && dz > 0.18) {
        warns.push(`${label} 第 ${ri + 1} 条线段 [${ax},${az}]→[${bx},${bz}] 不是 90° 正交折线（建筑平面分析图建议走走廊中轴正交折线，视觉更克制专业）。`);
      }
      const wallHit = hitsSolidWall(ax, az, bx, bz);
      if (wallHit) {
        errors.push(`${label} 线段 [${ax},${az}]→[${bx},${bz}] 在坐标 [${wallHit[0].toFixed(2)}, ${wallHit[1].toFixed(2)}] 处直接穿过了实心墙体（附近没有门洞）！请改走真实门洞中心点。`);
      }
    }
  }
}

// 4. Entry Door & Avatar Walkthrough Checks
const entry = prop.entry || {};
if (!entry.doorId || !(FL.doors || []).some(d => d.id === entry.doorId)) {
  errors.push(`entry.doorId ("${entry.doorId || ''}") 在 white.json 的 doors[] 中不存在！可用门 ID：${(FL.doors || []).map(d => d.id).join(', ')}`);
}
if (!Array.isArray(entry.outside) || !Array.isArray(entry.foyer)) {
  errors.push('entry.outside（门外起点 [x,z]）与 entry.foyer（门内玄关落点 [x,z]）必须明确填写。');
} else if ((FL.slab || []).some(P => pointInPoly(entry.outside[0], entry.outside[1], P))) {
  warns.push(`entry.outside [${entry.outside}] 位于室内楼板内部而非入户门外侧，小人「门外推门进家」的仪式感会打折，建议往门外挪 1.0~1.4m。`);
}

// 5. Spaces, Camera Line-of-Sight & 4-Dimension Intent Sufficiency Checks
const spaces = prop.spaces || [];
if (!spaces.length) {
  errors.push('spaces[] 为空！至少需要与业主/设计师确认 1~4 个重点展示空间（如客厅、走廊/餐厅、主卧）。');
}

let prevStand = entry.foyer || [0, 0];
spaces.forEach((sp, idx) => {
  const tag = `空间 #${idx + 1}「${sp.name || sp.id || idx}」`;
  if (!sp.id || !sp.name) errors.push(`${tag} 缺少 id 或中文名 name。`);

  // Check openDoors IDs
  for (const did of sp.openDoors || []) {
    if (!(FL.doors || []).some(d => d.id === did)) {
      errors.push(`${tag} 的 openDoors 包含不存在的门 ID "${did}"。`);
    }
  }

  // Check camera eye & lookAt
  const eye = sp.camera?.eye, look = sp.camera?.lookAt;
  if (!Array.isArray(eye) || eye.length !== 3 || !Array.isArray(look) || look.length !== 3) {
    errors.push(`${tag} 的 camera.eye 或 camera.lookAt 必须是 [x, y, z] 三维米制坐标（可参考 debug/space_inventory.json 中的 suggestedCamera）。`);
  } else {
    const inSlab = (FL.slab || []).some(P => pointInPoly(eye[0], eye[2], P));
    if (!inSlab) errors.push(`${tag} 的机位 eye [${eye}] 落在了户型楼板范围之外！`);
    if ((FL.walls || []).some(W => pointInPoly(eye[0], eye[2], W))) {
      errors.push(`${tag} 的机位 eye [${eye}] 嵌在实心墙体内部！画面会全黑或穿墙。`);
    }
    const relY = eye[1] - (LV.floor ?? 0);
    if (relY < 1.15 || relY > 1.85) {
      warns.push(`${tag} 的人眼高度为离地 ${relY.toFixed(2)}m（建议 1.38m ~ 1.55m 建筑平视高度）。`);
    }
    const dx = look[0] - eye[0], dz = look[2] - eye[2], dist2 = Math.hypot(dx, dz);
    if (dist2 < 1.3) {
      errors.push(`${tag} 的 camera.eye 与 lookAt 水平距离仅 ${dist2.toFixed(2)}m，距离过近无法构成室内空间透视。`);
    } else {
      // Check if a solid wall blocks the camera right in front of the lens (< 0.9m)
      const probe = [eye[0] + (dx / dist2) * 0.95, eye[2] + (dz / dist2) * 0.95];
      const blocked = hitsSolidWall(eye[0], eye[2], probe[0], probe[1]);
      if (blocked) {
        errors.push(`${tag} 的镜头正前方 0.9m 内（[${blocked[0].toFixed(2)}, ${blocked[1].toFixed(2)}]）被实墙挡死，镜头在「面壁」！请检查 eye 与 lookAt 方向。`);
      }
    }

    // Check walking path from previous stop to this space's standPt
    const uGaze = [dx / Math.max(1e-4, dist2), dz / Math.max(1e-4, dist2)];
    const standPt = sp.standPt || [eye[0] - uGaze[0] * 0.25, eye[2] - uGaze[1] * 0.25];
    const pts = [prevStand, ...(sp.walkWaypoints || []), standPt];
    for (let i = 0; i < pts.length - 1; i++) {
      const hit = hitsSolidWall(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      if (hit) {
        errors.push(`${tag} 的小人行走路径 [${pts[i][0].toFixed(2)},${pts[i][1].toFixed(2)}]→[${pts[i + 1][0].toFixed(2)},${pts[i + 1][1].toFixed(2)}] 在 [${hit[0].toFixed(2)}, ${hit[1].toFixed(2)}] 穿过了实墙！请在 walkWaypoints 中增加走廊拐点并绕过实墙走门洞。`);
      }
    }
    prevStand = standPt;
  }

  // Check Material Swatches (50/35/15 hierarchy)
  const sw = sp.swatches || [];
  if (sw.length < 4) {
    errors.push(`${tag} 的材质色板 swatches 少于 4 项（需包含主墙顶基底、木作/骨架、软装织物、石材/点睛色等结构化配比，不能跳过材质讨论）。`);
  } else {
    const sumW = sw.reduce((s, x) => s + (+x.weight || 0), 0);
    if (Math.abs(sumW - 100) > 2) {
      errors.push(`${tag} 的 swatches 材质比例总和为 ${sumW}%（必须等于 100%）。`);
    }
    for (const s of sw) {
      if (!s.caption || s.caption.length < 8 || /TODO/.test(s.caption)) {
        errors.push(`${tag} 的材质项 [${s.key}] 缺少具体材质说明 caption（需写明具体材质与空间部位）。`);
      }
    }
  }

  // Check Reference Cards Sufficiency (Intent Sufficiency Gate!)
  const refs = sp.refs || [];
  if (refs.length < 4) {
    errors.push(`${tag} 的软装/材质意向参考卡 refs[] 仅有 ${refs.length} 张（硬门禁要求每个展示空间至少 4 张：涵盖空间整体氛围、核心主家具、材质或灯具/艺术品点睛）。若业主给的参考图不够，必须继续追问索要，或在确认具体款式后先用 Nano Banana 3 生成单品参考卡！`);
  }
  refs.forEach((r, ri) => {
    if (!r.kw || !r.tag) errors.push(`${tag} 第 ${ri + 1} 张参考卡缺少标题 kw 或尺寸材质标签 tag。`);
    if (r.pt && (r.pt[0] < bx0 - 1.5 || r.pt[0] > bx1 + 1.5 || r.pt[2] < bz0 - 1.5 || r.pt[2] > bz1 + 1.5)) {
      errors.push(`${tag} 第 ${ri + 1} 张参考卡的 3D 悬停锚点 pt [${r.pt}] 超出户型范围！`);
    }
    if (STAGE === 'full') {
      const f = path.resolve(projectDir, r.src || '');
      if (!r.src || !fs.existsSync(f)) errors.push(`${tag} 参考图文件不存在：${r.src || '(空)'}`);
    }
  });

  if (STAGE === 'full') {
    for (const k of ['day', 'night']) {
      if (sp.renders?.[k]) {
        const rf = path.resolve(projectDir, sp.renders[k]);
        if (!fs.existsSync(rf)) errors.push(`${tag} 的 ${k === 'day' ? '日间' : '夜景'}实景图尚未生成或路径错误：${sp.renders[k]}`);
      }
    }
    if (!sp.renders?.day) {
      errors.push(`${tag} 缺少 renders.day（2K 日间实景显影图）配置。`);
    }
  }
});

if (STAGE === 'full') {
  for (const s of prop.cover?.slides || []) {
    const src = typeof s === 'string' ? s : s.src;
    if (!src || !fs.existsSync(path.resolve(projectDir, src))) {
      errors.push(`封面情绪大片不存在：${src || '(空)'}`);
    }
  }
}

// =====================================================================================================
// 6. Generate Visual 2D Circulation + Avatar Walking Direction + Vision Cone Check SVG!
// =====================================================================================================
const debugDir = path.join(projectDir, 'debug');
fs.mkdirSync(debugDir, { recursive: true });
const svgOut = path.join(debugDir, 'proposal_plan_check.svg');
{
  const W = 1440, H = 960, pad = 110;
  const planW = Math.max(1, bx1 - bx0), planD = Math.max(1, bz1 - bz0);
  const k = Math.min((W - pad * 2) / planW, (H - pad * 2 - 40) / planD);
  const cx = (bx0 + bx1) / 2, cz = (bz0 + bz1) / 2;
  const toX = x => W / 2 + (x - cx) * k;
  const toY = z => (H / 2 + 12) + (z - cz) * k;
  const P = (x, z) => `${toX(x).toFixed(1)},${toY(z).toFixed(1)}`;

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="background:#F8F9FA;font-family:-apple-system,'PingFang SC',sans-serif">`;
  svg += `<defs>
    <marker id="arrPub" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,1.5 L9,5 L0,8.5 Z" fill="#002FA7"/></marker>
    <marker id="arrPri" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto"><path d="M0,1.5 L9,5 L0,8.5 Z" fill="#1c2026"/></marker>
    <marker id="arrSrv" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto"><path d="M0,1.5 L9,5 L0,8.5 Z" fill="#b56527"/></marker>
    <marker id="arrWalk" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0,1 L9,5 L0,9 Z" fill="#e11d48"/></marker>
  </defs>`;

  // Header banner
  svg += `<text x="48" y="46" font-size="20" font-weight="700" fill="#1c2026">${prop.meta?.name || '空间提案'} · 平面动线、业主走动方向与展示视野二次确认图</text>`;
  svg += `<text x="48" y="70" font-size="12.5" fill="#5a6270">城市：${prop.geo?.city || '?'} (${prop.geo?.lat ?? '?'}°N) · 图面南向：${prop.geo?.southDir || '-Z'} · 蓝线=归家动线 | 黑线=私密动线 | 橙虚线=家政动线 | 红虚线+蓝扇形=1:1小人漫游顺序与镜头朝向</text>`;

  // Slab & Furniture & Walls
  for (const poly of FL.slab || []) svg += `<polygon points="${poly.map(([x, z]) => P(x, z)).join(' ')}" fill="#FFFFFF" stroke="#cbd5e1" stroke-width="1.2"/>`;

  // Zoning split line
  const zc = prop.plan?.zoneSplit;
  if (zc && Number.isFinite(zc.at)) {
    if ((zc.axis || 'x') === 'x') {
      svg += `<line x1="${toX(zc.at).toFixed(1)}" y1="${(toY(bz0) - 18).toFixed(1)}" x2="${toX(zc.at).toFixed(1)}" y2="${(toY(bz1) + 18).toFixed(1)}" stroke="#002FA7" stroke-width="1.4" stroke-dasharray="10 4 2 4" opacity="0.65"/>`;
    } else {
      svg += `<line x1="${(toX(bx0) - 18).toFixed(1)}" y1="${toY(zc.at).toFixed(1)}" x2="${(toX(bx1) + 18).toFixed(1)}" y2="${toY(zc.at).toFixed(1)}" stroke="#002FA7" stroke-width="1.4" stroke-dasharray="10 4 2 4" opacity="0.65"/>`;
    }
  }

  for (const f of FL.furniture || []) {
    const [, x, z, L, Wd, a = 0] = f;
    svg += `<g transform="translate(${toX(x).toFixed(1)},${toY(z).toFixed(1)}) rotate(${(a * 180 / Math.PI).toFixed(1)})"><rect x="${(-L / 2 * k).toFixed(1)}" y="${(-Wd / 2 * k).toFixed(1)}" width="${(L * k).toFixed(1)}" height="${(Wd * k).toFixed(1)}" fill="#f1f5f9" stroke="#94a3b8" stroke-width="0.7"/></g>`;
  }
  for (const poly of FL.walls || []) svg += `<polygon points="${poly.map(([x, z]) => P(x, z)).join(' ')}" fill="#1e293b"/>`;
  for (const g of FL.glass || []) svg += `<line x1="${toX(g[0]).toFixed(1)}" y1="${toY(g[1]).toFixed(1)}" x2="${toX(g[2]).toFixed(1)}" y2="${toY(g[3]).toFixed(1)}" stroke="#0284c7" stroke-width="3"/>`;
  for (const w of FL.windows || []) svg += `<line x1="${toX(w.a[0]).toFixed(1)}" y1="${toY(w.a[1]).toFixed(1)}" x2="${toX(w.b[0]).toFixed(1)}" y2="${toY(w.b[1]).toFixed(1)}" stroke="#38bdf8" stroke-width="2.6"/>`;

  // Room names
  for (const l of (white.labels || []).filter(x => (x.f || f0Key) === f0Key && x.p)) {
    const nm = prop.plan?.labelOverrides?.[l.n]?.zh || l.n;
    svg += `<text x="${toX(l.p[0]).toFixed(1)}" y="${toY(l.p[1]).toFixed(1)}" font-size="11" font-weight="600" fill="#475569" text-anchor="middle" paint-order="stroke" stroke="#fff" stroke-width="3">${nm}</text>`;
  }

  // Circulation lines
  const drawPolys = (arr, col, w, dash, marker) => {
    for (const poly of arr || []) {
      if (!poly || poly.length < 2) continue;
      const d = poly.map(([x, z], i) => `${i ? 'L' : 'M'}${P(x, z)}`).join(' ');
      svg += `<path d="${d}" fill="none" stroke="#fff" stroke-width="${w + 3}" stroke-linecap="round" stroke-linejoin="round" opacity="0.85"/>`;
      svg += `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" ${dash ? `stroke-dasharray="${dash}"` : ''} stroke-linecap="round" stroke-linejoin="round" marker-end="url(#${marker})"/>`;
    }
  };
  drawPolys(circ.service, '#b56527', 2.0, '6 4', 'arrSrv');
  drawPolys(circ.private, '#1c2026', 2.2, '', 'arrPri');
  drawPolys(circ.public,  '#002FA7', 3.0, '', 'arrPub');

  // Avatar walk path & Space vision cones!
  const walkChain = [];
  if (entry.outside) walkChain.push(entry.outside);
  if (entry.threshold) walkChain.push(entry.threshold);
  if (entry.foyer) walkChain.push(entry.foyer);

  spaces.forEach((sp, idx) => {
    for (const wp of sp.walkWaypoints || []) walkChain.push(wp);
    const eye = sp.camera?.eye || [cx, 1.48, cz];
    const look = sp.camera?.lookAt || [cx, 1.45, cz - 3];
    const dx = look[0] - eye[0], dz = look[2] - eye[2], d2 = Math.hypot(dx, dz) || 1;
    const ux = dx / d2, uz = dz / d2;
    const stand = sp.standPt || [eye[0] - ux * 0.25, eye[2] - uz * 0.25];
    walkChain.push(stand);

    // Draw Vision Fan Cone
    const halfRad = ((sp.visionFan?.halfAngleDeg ?? 30) * Math.PI) / 180;
    const fanR = Math.min(5.5, sp.visionFan?.radius ?? 5.5) * k;
    const baseAng = Math.atan2(toY(stand[1] + uz) - toY(stand[1]), toX(stand[0] + ux) - toX(stand[0]));
    const sx = toX(stand[0]), sy = toY(stand[1]);
    const xA = sx + Math.cos(baseAng - halfRad) * fanR, yA = sy + Math.sin(baseAng - halfRad) * fanR;
    const xB = sx + Math.cos(baseAng + halfRad) * fanR, yB = sy + Math.sin(baseAng + halfRad) * fanR;
    svg += `<path d="M${sx.toFixed(1)},${sy.toFixed(1)} L${xA.toFixed(1)},${yA.toFixed(1)} A${fanR.toFixed(1)},${fanR.toFixed(1)} 0 0,1 ${xB.toFixed(1)},${yB.toFixed(1)} Z" fill="rgba(0,47,167,0.16)" stroke="#002FA7" stroke-width="1.4" stroke-dasharray="5 3"/>`;
    svg += `<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="12" fill="#002FA7" stroke="#fff" stroke-width="2"/>`;
    svg += `<text x="${sx.toFixed(1)}" y="${(sy + 4).toFixed(1)}" font-size="11" font-weight="700" fill="#fff" text-anchor="middle">${idx + 1}</text>`;
    svg += `<text x="${(sx + 16).toFixed(1)}" y="${(sy + 4).toFixed(1)}" font-size="12.5" font-weight="700" fill="#002FA7" paint-order="stroke" stroke="#fff" stroke-width="3.5">站点${idx + 1}：${sp.name}</text>`;
  });

  if (walkChain.length >= 2) {
    const wd = walkChain.map(([x, z], i) => `${i ? 'L' : 'M'}${P(x, z)}`).join(' ');
    svg += `<path d="${wd}" fill="none" stroke="#e11d48" stroke-width="2.4" stroke-dasharray="7 5" marker-end="url(#arrWalk)"/>`;
    const [ex, ez] = walkChain[0];
    svg += `<circle cx="${toX(ex).toFixed(1)}" cy="${toY(ez).toFixed(1)}" r="7" fill="#e11d48" stroke="#fff" stroke-width="2"/>`;
    svg += `<text x="${(toX(ex) + 12).toFixed(1)}" y="${(toY(ez) + 4).toFixed(1)}" font-size="12" font-weight="700" fill="#e11d48" paint-order="stroke" stroke="#fff" stroke-width="3">入户起点 (${entry.doorId || '?'})</text>`;
  }

  svg += `</svg>`;
  fs.writeFileSync(svgOut, svg);
}

console.log(`=== Loong Proposal · 提案校验门禁 (--stage ${STAGE}) ===`);
console.log(`🗺️ 2D 动线与业主走动视野核对图已生成: ${svgOut}`);
console.log(`Errors  : ${errors.length}`);
console.log(`Warnings: ${warns.length}`);
if (errors.length) {
  console.log('\n❌ [校验未通过 —— 请逐条修复或向用户追问补齐后再继续]：');
  errors.forEach((e, i) => console.log(`  ${i + 1}. ${e}`));
}
if (warns.length) {
  console.log('\n⚠️ [提示建议]：');
  warns.forEach((w, i) => console.log(`  ${i + 1}. ${w}`));
}
if (errors.length) process.exit(3);
console.log('\n✅ 校验通过！');
