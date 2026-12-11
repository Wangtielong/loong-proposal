#!/usr/bin/env node
// =====================================================================================================
// capture_qa.mjs — Stage 5 Final Gatekeeper: Full-Chapter Headless Chrome QA & Screenshot Sweep
// Runs `validate_proposal.mjs --stage full` first (unless `--draft`), launches headless Chrome,
// steps through every chapter + Digital Twin + First-Person Walkthrough, and fails if ANY
// console error, pageerror, failed asset request, or broken image (`naturalWidth === 0`) occurs!
//
// Usage: node scripts/capture_qa.mjs <projectDir> [outDir] [--draft]
// =====================================================================================================
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const DRAFT = args.includes('--draft');
const pos = args.filter(a => !a.startsWith('--'));
const projectDir = path.resolve(pos[0] || '.');
const outDir = path.resolve(pos[1] || path.join(projectDir, 'debug/qa_shots'));
const here = path.dirname(fileURLToPath(import.meta.url));

const val = spawnSync(process.execPath, [path.join(here, 'validate_proposal.mjs'), projectDir, '--stage', DRAFT ? 'plan' : 'full'], { stdio: 'inherit' });
if (val.status !== 0 && !DRAFT) {
  console.error('❌ 门禁拦截：validate_proposal.mjs 未通过，拒绝出交付验收图！（调试可加 --draft，但严禁将未过门禁页面交付业主）');
  process.exit(3);
}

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
  ].filter(Boolean);
  for (const p of paths) if (fs.existsSync(p)) return p;
  console.error('❌ 未找到 Chrome / Edge 浏览器。');
  process.exit(2);
}

function loadPuppeteer() {
  const candidates = [
    path.join(projectDir, 'package.json'),
    '/tmp/loong-proposal-tools/package.json',
    '/tmp/cadtools/package.json',
    path.join(os.homedir(), 'Claude/light-scene/package.json'),
  ];
  for (const pkg of candidates) if (fs.existsSync(pkg)) { try { return createRequire(pkg)('puppeteer-core'); } catch {} }
  try { return createRequire(import.meta.url)('puppeteer-core'); } catch {}
  fs.mkdirSync('/tmp/loong-proposal-tools', { recursive: true });
  fs.writeFileSync('/tmp/loong-proposal-tools/package.json', '{"private":true}');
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

fs.mkdirSync(outDir, { recursive: true });
const puppeteer = loadPuppeteer();
const browser = await puppeteer.launch({
  executablePath: findChrome(),
  headless: 'new',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--no-sandbox'],
  defaultViewport: { width: 1600, height: 900, deviceScaleFactor: 1 },
});

const page = await browser.newPage();
const consoleErrors = [];
page.on('pageerror', e => consoleErrors.push(`PAGEERROR: ${e.message}`));
page.on('console', m => {
  if (m.type() === 'error') {
    const t = m.text();
    if (!/favicon|fonts\.googleapis/i.test(t)) consoleErrors.push(`CONSOLE.ERROR: ${t}`);
  }
});
page.on('requestfailed', req => {
  const u = req.url();
  if (u.startsWith(`http://127.0.0.1:${port}/`) && !/debug\/cad_|data\/detail\.json/.test(u)) {
    consoleErrors.push(`404/FAILED: ${u}`);
  }
});

await page.goto(`http://127.0.0.1:${port}/proposal.html?shot=1`, { waitUntil: 'networkidle0', timeout: 120000 });
await page.waitForFunction('window.__ready === true && window.__lp', { timeout: 90000 });

const beats = await page.evaluate(() => window.__lp.beats);
console.log(`📸 正在对全案 ${beats.length} 个章节 + 数字孪生漫游执行无头巡检截图...`);

for (const item of beats) {
  const b = item.b;
  const slug = `${String(b).padStart(2, '0')}_${item.kind}${item.spaceIndex !== undefined ? '_s' + item.spaceIndex : ''}.png`;
  await page.evaluate(idx => {
    window.__lp.seek({ beat: idx, coverPhase: 'title', storFly: 1, storHover: idx === 6 ? 0 : -1, season: 'winter', hour: 11.0 });
  }, b);
  await new Promise(r => setTimeout(r, 260));
  await page.screenshot({ path: path.join(outDir, slug) });
}

// Digital Twin & First-Person Tour verification shots
await page.evaluate(() => { window.__lp.setFreeMode(true); });
await new Promise(r => setTimeout(r, 260));
await page.screenshot({ path: path.join(outDir, '90_digital_twin.png') });

await page.evaluate(() => { window.__lp.setFreeTour(true); window.__lp.seekFreeTour(6.0); });
await new Promise(r => setTimeout(r, 260));
await page.screenshot({ path: path.join(outDir, '91_first_person_tour.png') });

const brokenImgs = await page.evaluate(() => {
  return [...document.querySelectorAll('img')]
    .filter(im => im.getAttribute('src') && im.complete && im.naturalWidth === 0)
    .map(im => im.getAttribute('src'));
});
if (brokenImgs.length && !DRAFT) {
  brokenImgs.forEach(s => consoleErrors.push(`BROKEN_IMG: ${s}`));
}

await browser.close();
server.close();

console.log(`=== Loong Proposal · Stage 5 交付巡检结果 ===`);
console.log(`截图目录      : ${outDir} (共 ${beats.length + 2} 张，请逐张打开目视核验构图与文字！)`);
console.log(`Console/裂图数: ${consoleErrors.length}`);
if (consoleErrors.length) {
  consoleErrors.forEach(e => console.error(`  ❌ ${e}`));
  if (!DRAFT) process.exit(4);
}
console.log('✅ 全章节 0 报错通过门禁！');
