#!/usr/bin/env node
// =====================================================================================================
// export_dive_bases.mjs — Stage 4 Pixel-Locked 16:9 White-Model Eye-Level Base Exporter
// 1. Renders exact 1:1 camera-locked 16:9 white-model base PNGs (`renders_nb3/<space>_base_16x9.png`)
//    using the SAME Three.js camera matrix as the web proposal's over-the-head dive landing!
// 2. Also renders `debug/proposal_plan_check.png` from `debug/proposal_plan_check.svg` so any chat UI
//    can display the 2D circulation & vision-cone map to the user.
// 3. Generates `renders_nb3/nb3_day_jobs.json`, `renders_nb3/nb3_night_jobs.json`,
//    `renders_nb3/nb3_cover_jobs.json`, and `docs/manual-nb3-prompts.md` (for zero-API manual fallback!).
//
// Usage: node scripts/export_dive_bases.mjs <projectDir>
// =====================================================================================================
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';

const projectDir = path.resolve(process.argv[2] || '.');
const propPath = path.join(projectDir, 'data/proposal.json');
if (!fs.existsSync(propPath)) {
  console.error(`❌ 找不到 ${propPath}`);
  process.exit(2);
}
const prop = JSON.parse(fs.readFileSync(propPath, 'utf8'));

function findChrome() {
  const paths = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  for (const p of paths) if (fs.existsSync(p)) return p;
  console.error('❌ 未找到 Chrome / Edge 浏览器，请安装 Google Chrome 或设置 CHROME_PATH 环境变量。');
  process.exit(2);
}

function loadPuppeteer() {
  const candidates = [
    path.join(projectDir, 'package.json'),
    path.join(process.cwd(), 'package.json'),
    '/tmp/loong-proposal-tools/package.json',
    '/tmp/cadtools/package.json',
    path.join(os.homedir(), 'Claude/light-scene/package.json'),
  ];
  for (const pkg of candidates) {
    if (fs.existsSync(pkg)) {
      try { return createRequire(pkg)('puppeteer-core'); } catch {}
    }
  }
  try { return createRequire(import.meta.url)('puppeteer-core'); } catch {}
  console.log('⏳ 正在临时目录初始化轻量截图驱动 puppeteer-core...');
  fs.mkdirSync('/tmp/loong-proposal-tools', { recursive: true });
  if (!fs.existsSync('/tmp/loong-proposal-tools/package.json')) {
    fs.writeFileSync('/tmp/loong-proposal-tools/package.json', '{"private":true}');
  }
  execSync('npm install --no-audit --no-fund puppeteer-core', { cwd: '/tmp/loong-proposal-tools', stdio: 'inherit' });
  return createRequire('/tmp/loong-proposal-tools/package.json')('puppeteer-core');
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
};

const server = http.createServer((req, res) => {
  const rel = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '') || 'proposal.html';
  const full = path.resolve(projectDir, rel);
  if (!full.startsWith(projectDir) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404); res.end('Not Found'); return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(full).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const puppeteer = loadPuppeteer();
const browser = await puppeteer.launch({
  executablePath: findChrome(),
  headless: 'new',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--no-sandbox'],
  defaultViewport: { width: 1920, height: 1080, deviceScaleFactor: 1 },
});

const outDir = path.join(projectDir, 'renders_nb3');
fs.mkdirSync(outDir, { recursive: true });

// Convert proposal_plan_check.svg -> proposal_plan_check.png if SVG exists
const svgCheck = path.join(projectDir, 'debug/proposal_plan_check.svg');
if (fs.existsSync(svgCheck)) {
  const p = await browser.newPage();
  await p.setViewport({ width: 1440, height: 960, deviceScaleFactor: 2 });
  await p.goto(`http://127.0.0.1:${port}/debug/proposal_plan_check.svg`, { waitUntil: 'networkidle0' });
  await p.screenshot({ path: path.join(projectDir, 'debug/proposal_plan_check.png') });
  await p.close();
  console.log(`✅ 已导出高清动线视野确认图: debug/proposal_plan_check.png`);
}

const dayJobs = [];
const nightJobs = [];
let manualMd = `# Nano Banana 3 手动网页生图清单（零 API 兜底指南）\n\n> 如果你没有配置 API Key，可直接打开 **Google AI Studio (aistudio.google.com)**、**Gemini 网页版** 或支持 **Nano Banana 3** 的生图平台，按下方顺序上传「白模底图 + 参考图」，复制对应提示词生成 **16:9 (2K)** 图片，并按指定文件名保存回项目文件夹。\n\n---\n\n`;

for (const sp of prop.spaces || []) {
  const baseRel = sp.renders?.base || `renders_nb3/${sp.id}_base_16x9.png`;
  const dayRel = sp.renders?.day || `renders_nb3/${sp.id}_day_2k.jpg`;
  const nightRel = sp.renders?.night || `renders_nb3/${sp.id}_night_2k.jpg`;
  const baseAbs = path.resolve(projectDir, baseRel);
  fs.mkdirSync(path.dirname(baseAbs), { recursive: true });

  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${port}/proposal.html?shot=1&record=1&dpr=1.5&exportBase=${encodeURIComponent(sp.id)}`, { waitUntil: 'networkidle0', timeout: 90000 });
  await page.waitForFunction('window.__ready === true', { timeout: 90000 });
  await new Promise(r => setTimeout(r, 350));
  await page.screenshot({ path: baseAbs });
  await page.close();
  console.log(`✅ 已导出「${sp.name}」1:1 人视角白模底图: ${baseRel}`);

  // Build structured 50/38/12 Geometry-Locked Prompt
  const swLines = (sp.swatches || []).map(s => `- ${s.weight}% [${s.key}]: ${s.caption}`).join('\n');
  const refFiles = (sp.refs || []).map(r => path.resolve(projectDir, r.src)).filter(f => fs.existsSync(f));
  const refDesc = (sp.refs || []).map((r, idx) => `- Reference Image ${idx + 2} (${r.kw}): ${r.tag}`).join('\n');
  const fov = sp.camera?.fov || 44;

  const dayPrompt = [
    `Photorealistic architectural interior photograph of ${sp.name} (${sp.en || 'INTERIOR SPACE'}), strictly pixel-locked to the exact 3D white-model geometry, perspective, ${fov}-degree focal length, ceiling height, doors, window mullions, and furniture footprints of Image 1.`,
    ``,
    `STRICT GEOMETRY & CAMERA LOCK (Image 1 is absolute ground truth):`,
    `- Keep the EXACT camera position, eye-level horizon, dead-vertical architectural lines, wall planes, openings, cabinetry volumes, and furniture positions of Image 1. Do NOT move, add, delete, or resize architectural walls, doors, windows, or primary furniture footprints.`,
    ``,
    `MATERIAL & SPATIAL WEIGHT HIERARCHY (agreed with designer/client):`,
    swLines,
    refDesc ? `\nCURATED FURNITURE & FINISH REFERENCES (map 1:1 onto Image 1 volumes):\n${refDesc}` : '',
    ``,
    `DAYLIGHT & ARCHITECTURAL PHOTOGRAPHY:`,
    sp.renders?.dayPromptNotes || `- Soft natural daylight entering through the real windows/glazing of Image 1, casting authentic soft contact shadows, subtle bounce light across matte architectural surfaces, tactile wood/fabric/stone grain.`,
    `- Shot on Hasselblad medium-format architectural camera with tilt-shift lens, dead-vertical walls, refined gallery aesthetic, zero CGI plastic gloss, zero clutter.`,
  ].filter(Boolean).join('\n');

  const nightPrompt = [
    `Photorealistic architectural evening / blue-hour interior photograph of ${sp.name}, strictly pixel-locked to the EXACT camera, architecture, furniture, materials, artwork, and styling of Image 1 (the daylight photograph) and Image 2 (the 3D white-model geometry).`,
    ``,
    `100% IDENTICAL SPACE & STYLING LOCK:`,
    `- Every wall surface, wood grain, sofa/bed/table, rug, artwork, and camera framing MUST remain 100% identical to Image 1 so a Day-to-Night crossfade has zero pixel shift.`,
    ``,
    `EVENING ATMOSPHERE & LAYERED 2700K LIGHTING:`,
    sp.renders?.nightPromptNotes || `- Deep serene blue-hour twilight visible outside the glazing; warm 2700K architectural interior lighting from concealed coves, pendants, and wall sconces gently washing the walls and textures with intimate residential warmth, balanced highlights, zero overexposure.`,
  ].join('\n');

  dayJobs.push({
    spaceId: sp.id,
    out: dayRel,
    model: 'nb3',
    size: '16:9',
    res: '2K',
    think: 'high',
    ref: [baseRel, ...(sp.refs || []).filter(r => fs.existsSync(path.resolve(projectDir, r.src))).map(r => r.src)],
    prompt: dayPrompt,
  });

  nightJobs.push({
    spaceId: sp.id,
    out: nightRel,
    model: 'nb3',
    size: '16:9',
    res: '2K',
    think: 'high',
    ref: [dayRel, baseRel],
    prompt: nightPrompt,
  });

  manualMd += `## 空间：${sp.name}（${sp.id}）\n\n`;
  manualMd += `### 1) 日间实景图 → 保存为 \`${dayRel}\`\n`;
  manualMd += `- **第 1 张必传底图（锁几何）**：\`${baseRel}\`\n`;
  if (sp.refs?.length) manualMd += `- **同传软装材质参考图（按顺序）**：${sp.refs.map(r => `\`${r.src}\``).join('、')}\n`;
  manualMd += `- **比例与分辨率**：\`16:9\` · \`2K\` · 思考强度 \`High\`\n`;
  manualMd += `- **复制提示词**：\n\`\`\`text\n${dayPrompt}\n\`\`\`\n\n`;

  manualMd += `### 2) 夜景氛围图（在日间图生成完成后再跑！） → 保存为 \`${nightRel}\`\n`;
  manualMd += `- **第 1 张必传参考（锁全屋软装材质）**：刚刚生成的日间图 \`${dayRel}\`\n`;
  manualMd += `- **第 2 张辅助底图**：\`${baseRel}\`\n`;
  manualMd += `- **比例与分辨率**：\`16:9\` · \`2K\` · 思考强度 \`High\`\n`;
  manualMd += `- **复制提示词**：\n\`\`\`text\n${nightPrompt}\n\`\`\`\n\n---\n\n`;
}

await browser.close();
server.close();

const dayJobFile = path.join(outDir, 'nb3_day_jobs.json');
const nightJobFile = path.join(outDir, 'nb3_night_jobs.json');
fs.writeFileSync(dayJobFile, JSON.stringify(dayJobs, null, 2));
fs.writeFileSync(nightJobFile, JSON.stringify(nightJobs, null, 2));

const manualPath = path.join(projectDir, 'docs/manual-nb3-prompts.md');
fs.mkdirSync(path.dirname(manualPath), { recursive: true });
fs.writeFileSync(manualPath, manualMd);

console.log(`\n🎉 底图与生图任务单全部就绪！`);
console.log(`   - 日间生图任务单 (先跑): ${dayJobFile}`);
console.log(`   - 夜景生图任务单 (后跑，严格锁日间软装防跳帧): ${nightJobFile}`);
console.log(`   - 手动网页端兜底提示词单: ${manualPath}`);
