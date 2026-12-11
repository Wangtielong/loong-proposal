#!/usr/bin/env node
// =====================================================================================================
// env_check.mjs — Stage 0 Pre-Flight Check (Node + Browser + Nano Banana 3 Image Generation Channel)
// Usage: node scripts/env_check.mjs [projectDir]
// =====================================================================================================
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const projectDir = path.resolve(process.argv[2] || '.');

function findEnvKey(name) {
  if (process.env[name]?.trim()) return { found: true, source: `环境变量 ${name}` };
  const files = [
    path.join(projectDir, '.env'),
    path.resolve('.env'),
    path.join(os.homedir(), '.config/loong-proposal/.env'),
  ];
  const re = new RegExp(`^\\s*${name}\\s*=\\s*(.+)\\s*$`, 'm');
  for (const f of files) {
    if (!fs.existsSync(f)) continue;
    const m = fs.readFileSync(f, 'utf8').match(re);
    if (m && m[1].trim().replace(/^['"]|['"]$/g, '').length > 6) {
      return { found: true, source: f.replace(os.homedir(), '~') };
    }
  }
  return { found: false, source: null };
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
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  for (const p of paths) if (fs.existsSync(p)) return p;
  return null;
}

function hasPuppeteer() {
  const candidates = [
    path.join(projectDir, 'package.json'),
    path.join(process.cwd(), 'package.json'),
    '/tmp/loong-proposal-tools/package.json',
    '/tmp/cadtools/package.json',
  ];
  for (const pkg of candidates) {
    if (fs.existsSync(pkg)) {
      try { createRequire(pkg)('puppeteer-core'); return pkg; } catch {}
    }
  }
  try { createRequire(import.meta.url)('puppeteer-core'); return 'local'; } catch {}
  try { createRequire(import.meta.url)('puppeteer'); return 'puppeteer'; } catch {}
  return null;
}

const nodeMajor = +process.versions.node.split('.')[0];
const chrome = findChrome();
const puppeteerSrc = hasPuppeteer();
const gemini = findEnvKey('GEMINI_API_KEY');
const customNb3 = findEnvKey('NB3_API_KEY');
const customBase = findEnvKey('GEMINI_BASE_URL').found || findEnvKey('NB3_BASE_URL').found;
const whiteJson = fs.existsSync(path.join(projectDir, 'data/white.json'));

const nb3Ready = gemini.found || customNb3.found;

const report = {
  nodeVersion: process.versions.node,
  nodeOk: nodeMajor >= 18,
  chromePath: chrome,
  puppeteerReady: !!puppeteerSrc,
  whiteModelFound: whiteJson,
  whiteModelPath: whiteJson ? path.join(projectDir, 'data/white.json') : null,
  nanoBanana3: {
    ready: nb3Ready,
    channels: {
      geminiApiKey: gemini,
      customNb3Key: customNb3,
      customBaseUrlConfigured: customBase,
    },
    recommendedMode: nb3Ready
      ? (customBase
        ? 'custom-gemini-relay (自定义兼容 Gemini 接口 · 支持本地高清白模底图 + 多参考图)'
        : 'google-official (直连 Google Gemini API · 支持本地高清白模底图 + 多参考图)')
      : 'MISSING (未检测到 API Key — 需引导用户配置或启用「网页端手动生图兜底模式」)',
  },
};

console.log('=== Loong Proposal · Stage 0 环境与生图通道预检 ===');
console.log(`1. Node.js 版本    : v${report.nodeVersion} ${report.nodeOk ? '✅' : '❌ (需 Node 18+)'}`);
console.log(`2. 本地浏览器内核  : ${chrome ? `✅ ${chrome}` : '❌ 未找到 Chrome / Edge（请安装 Chrome 或设置 CHROME_PATH）'}`);
console.log(`3. 截图驱动模块    : ${puppeteerSrc ? `✅ (${puppeteerSrc})` : '⚠️ 未安装 puppeteer-core（首次导出底图时会自动安装至临时目录或执行 npm i --no-save puppeteer-core）'}`);
console.log(`4. 前置 3D 白模    : ${whiteJson ? `✅ 已找到 data/white.json` : '⚠️ 当前目录未找到 data/white.json（请向用户确认白模文件夹路径，或先用 cad-to-3d 生成白模）'}`);
console.log(`5. Nano Banana 3   : ${nb3Ready ? `✅ 已就绪 -> ${report.nanoBanana3.recommendedMode}` : '❌ 未检测到生图 API Key'}`);
if (!nb3Ready) {
  console.log('\n[ACTION REQUIRED · 必须向用户说明并询问生图方式]');
  console.log('请阅读 docs/nano-banana-setup.md，用大白话向用户介绍获取 Nano Banana 3 (gemini-nano-banana-3) 的 3 种通用方式：');
  console.log('  方式 A（官方直连）：去 Google AI Studio (aistudio.google.com) 获取 GEMINI_API_KEY；');
  console.log('  方式 B（第三方兼容 API 中转）：自行选用支持 Gemini 原生格式的聚合/中转平台，将 GEMINI_BASE_URL 与 GEMINI_API_KEY 写入 ~/.config/loong-proposal/.env（或直接调用你 Agent 里已配好的生图 Skill/MCP）；');
  console.log('  方式 C（零代码手动网页兜底）：不配 API Key，由本 Skill 自动导出 16:9 白模底图 + 中文/英文生图提示词单，用户在 Google AI Studio / Gemini 网页版等支持 Nano Banana 3 的网页界面手动传图生成后放回文件夹。');
}
console.log('\nJSON_REPORT_START');
console.log(JSON.stringify(report, null, 2));
console.log('JSON_REPORT_END');
